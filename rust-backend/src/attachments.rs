use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD};
use rand::RngCore;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::accounts::{RowMap, map_num, map_str, row_to_map};
use crate::error::{AppError, AppResult};
use crate::settings::now_iso;
use crate::users::{js_to_string, js_truthy};
use crate::util::text;

const MAX_IMAGE_BYTES: usize = 3 * 1024 * 1024;
const MAX_FILE_BYTES: usize = 12 * 1024 * 1024;
const ATTACH_TEXT_MAX: usize = 400_000;

const ATTACHMENTS_SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS attachments (
  id          TEXT PRIMARY KEY,
  scope       TEXT NOT NULL DEFAULT 'ai',
  ref_id      TEXT DEFAULT '',
  nombre      TEXT NOT NULL,
  mime        TEXT NOT NULL,
  ext         TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'documento',
  extracted   TEXT DEFAULT '',
  created_at  TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_attach_ref ON attachments(ref_id);
";

pub fn ensure_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(ATTACHMENTS_SCHEMA)?;
    let mut stmt = conn.prepare("PRAGMA table_info(attachments)")?;
    let mut rows = stmt.query([])?;
    let mut has_uploaded_by = false;
    while let Some(row) = rows.next()? {
        let name: String = row.get(1)?;
        if name == "uploaded_by" {
            has_uploaded_by = true;
            break;
        }
    }
    drop(rows);
    drop(stmt);
    if !has_uploaded_by {
        conn.execute("ALTER TABLE attachments ADD COLUMN uploaded_by TEXT NOT NULL DEFAULT ''", [])?;
    }
    Ok(())
}

fn legal_mime(ext: &str) -> Option<&'static str> {
    match ext {
        "pdf" => Some("application/pdf"),
        "doc" => Some("application/msword"),
        "docx" => Some("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        "xls" => Some("application/vnd.ms-excel"),
        "xlsx" => Some("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        "ppt" => Some("application/vnd.ms-powerpoint"),
        "pptx" => Some("application/vnd.openxmlformats-officedocument.presentationml.presentation"),
        "odt" => Some("application/vnd.oasis.opendocument.text"),
        "ods" => Some("application/vnd.oasis.opendocument.spreadsheet"),
        "odp" => Some("application/vnd.oasis.opendocument.presentation"),
        "rtf" => Some("application/rtf"),
        "txt" => Some("text/plain"),
        "csv" => Some("text/csv"),
        "tsv" => Some("text/tab-separated-values"),
        "md" => Some("text/markdown"),
        "json" => Some("application/json"),
        "xml" => Some("application/xml"),
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "tif" | "tiff" => Some("image/tiff"),
        "zip" => Some("application/zip"),
        _ => None,
    }
}

fn valid_legal_ref(value: &str) -> bool {
    let Some(rest) = value.strip_prefix("legal:") else { return false };
    let Some((tipo, id)) = rest.split_once(':') else { return false };
    if !matches!(tipo, "asunto" | "contrato" | "poliza" | "tarea") || id.is_empty() || id.len() > 64 {
        return false;
    }
    id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn attachment_mime(ext: &str) -> Option<&'static str> {
    match ext {
        "txt" => Some("text/plain"), "md" => Some("text/markdown"), "csv" => Some("text/csv"),
        "tsv" => Some("text/tab-separated-values"), "json" => Some("application/json"), "log" => Some("text/plain"),
        "xml" => Some("application/xml"), "html" => Some("text/html"), "pdf" => Some("application/pdf"),
        "png" => Some("image/png"), "jpg" | "jpeg" => Some("image/jpeg"), "webp" => Some("image/webp"), "gif" => Some("image/gif"),
        "mp3" => Some("audio/mpeg"), "m4a" | "mp4" => Some("audio/mp4"), "ogg" | "oga" => Some("audio/ogg"),
        "opus" => Some("audio/opus"), "wav" => Some("audio/wav"), "webm" => Some("audio/webm"),
        "aac" => Some("audio/aac"), "amr" => Some("audio/amr"),
        _ => None,
    }
}

fn ext_by_mime(mime: &str) -> Option<&'static str> {
    match mime {
        "text/plain" => Some("txt"), "text/markdown" => Some("md"), "text/csv" => Some("csv"),
        "text/tab-separated-values" => Some("tsv"), "application/json" => Some("json"),
        "application/xml" | "text/xml" => Some("xml"), "text/html" => Some("html"), "application/pdf" => Some("pdf"),
        "image/png" => Some("png"), "image/jpeg" => Some("jpg"), "image/webp" => Some("webp"), "image/gif" => Some("gif"),
        "audio/mpeg" => Some("mp3"), "audio/mp4" => Some("m4a"), "audio/ogg" => Some("ogg"),
        "audio/opus" => Some("opus"), "audio/wav" => Some("wav"), "audio/webm" => Some("webm"),
        "audio/aac" => Some("aac"), "audio/amr" => Some("amr"),
        _ => None,
    }
}

fn attachment_kind(mime: &str) -> &'static str {
    let m = mime.to_lowercase();
    if m.starts_with("image/") {
        "imagen"
    } else if m.starts_with("audio/") {
        "audio"
    } else {
        "documento"
    }
}

fn js_full_string(value: Option<&Value>) -> String {
    match value {
        None => "undefined".to_string(),
        Some(Value::Null) => "null".to_string(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => {
            if let Some(i) = n.as_i64() { i.to_string() }
            else if let Some(u) = n.as_u64() { u.to_string() }
            else {
                let f = n.as_f64().unwrap_or(0.0);
                if f == 0.0 { "0".to_string() }
                else if f.fract() == 0.0 && f.abs() < 1e21 { format!("{f:.0}") }
                else { n.to_string() }
            }
        }
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| if matches!(item, Value::Null) { String::new() } else { js_full_string(Some(item)) })
            .collect::<Vec<_>>()
            .join(","),
        Some(Value::Object(_)) => "[object Object]".to_string(),
    }
}

fn value_or_empty(value: Option<&Value>) -> String {
    if js_truthy(value) { js_to_string(value) } else { String::new() }
}

fn txt_value(value: Option<&Value>, max: usize) -> String {
    let raw = match value {
        None | Some(Value::Null) => String::new(),
        Some(v) => js_full_string(Some(v)),
    };
    text(&raw, max)
}

fn first_truthy<'a>(p: Option<&'a serde_json::Map<String, Value>>, keys: &[&str]) -> Option<&'a Value> {
    let map = p?;
    for key in keys {
        if let Some(value) = map.get(*key) {
            if js_truthy(Some(value)) {
                return Some(value);
            }
        }
    }
    None
}

pub(crate) fn encode_uri_component(value: &str) -> String {
    let mut out = String::new();
    for b in value.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => out.push(*b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn clean_file_name(value: Option<&Value>) -> String {
    let raw = value_or_empty(value);
    let replaced = raw.replace('\\', "/");
    let mut trimmed = replaced.as_str();
    while trimmed.ends_with('/') {
        trimmed = &trimmed[..trimmed.len() - 1];
    }
    let base = trimmed.rsplit('/').next().unwrap_or("");
    let clean: String = base
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' ) && (*c as u32) > 0x1F)
        .collect();
    let trimmed = clean.trim();
    let truncated: String = trimmed.chars().take(140).collect();
    if truncated.is_empty() { "archivo".to_string() } else { truncated }
}

fn extension_of(name: &str) -> String {
    let lower = name.to_lowercase();
    if let Some(idx) = lower.rfind('.') {
        let ext = &lower[idx + 1..];
        if !ext.is_empty() && ext.len() <= 8 && ext.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()) {
            return ext.to_string();
        }
    }
    String::new()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn decode_uri_component_strict(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = hex_val(bytes[i + 1])?;
            let lo = hex_val(bytes[i + 2])?;
            out.push(hi * 16 + lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn decode_base64_lenient(payload: &str) -> Vec<u8> {
    if let Ok(bytes) = STANDARD.decode(payload) {
        return bytes;
    }
    let cleaned: Vec<u8> = payload.bytes().filter(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'-' | b'_' | b'=')).collect();
    if let Ok(bytes) = STANDARD.decode(&cleaned) {
        return bytes;
    }
    let unpadded: Vec<u8> = cleaned.into_iter().filter(|b| *b != b'=').collect();
    STANDARD_NO_PAD.decode(&unpadded).unwrap_or_default()
}

fn parse_file_data(value: Option<&Value>) -> AppResult<Vec<u8>> {
    let s = value_or_empty(value);
    let Some(comma) = s.find(',') else {
        return Err(AppError::internal("El archivo no llegó completo"));
    };
    let header = &s[..comma];
    let payload = &s[comma + 1..];
    let is_base64 = header.to_lowercase().contains(";base64");
    let buffer = if is_base64 {
        decode_base64_lenient(payload)
    } else {
        match decode_uri_component_strict(payload) {
            Some(decoded) => decoded.into_bytes(),
            None => return Err(AppError::internal("El archivo no llegó completo")),
        }
    };
    if buffer.is_empty() {
        return Err(AppError::bad("El archivo está vacío"));
    }
    if buffer.len() > MAX_IMAGE_BYTES {
        return Err(AppError::bad("El archivo supera el límite de 3 MB"));
    }
    Ok(buffer)
}

fn attachment_view(row: &RowMap) -> Value {
    let id = map_str(row, "id");
    let url = format!("/api/files/{}", encode_uri_component(&id));
    let mime = map_str(row, "mime");
    let bytes = map_num(row, "bytes");
    let bytes_value = if bytes == 0.0 || !bytes.is_finite() { json!(0) } else { json!(bytes as i64) };
    let kind = {
        let k = map_str(row, "kind");
        if k.is_empty() { attachment_kind(&mime).to_string() } else { k }
    };
    json!({
        "id": id,
        "scope": map_str(row, "scope"),
        "refId": map_str(row, "ref_id"),
        "nombre": map_str(row, "nombre"),
        "mime": mime,
        "ext": map_str(row, "ext"),
        "bytes": bytes_value,
        "kind": kind,
        "url": url,
        "inlineUrl": format!("{url}?inline=1"),
        "downloadUrl": format!("{url}?download=1"),
        "uploadedBy": map_str(row, "uploaded_by"),
        "created_at": map_str(row, "created_at")
    })
}

pub fn attachment_row(conn: &Connection, id: &str) -> AppResult<Option<RowMap>> {
    Ok(conn
        .query_row("SELECT * FROM attachments WHERE id = ?", [id], row_to_map)
        .optional()?)
}

pub struct FileMeta {
    pub path: PathBuf,
    pub mime: String,
    pub ext: String,
    pub nombre: String,
    pub kind: String,
    pub scope: String,
}

pub fn file_meta(conn: &Connection, files_dir: &Path, id: &str) -> AppResult<Option<FileMeta>> {
    let Some(row) = attachment_row(conn, id)? else { return Ok(None) };
    let att_id = map_str(&row, "id");
    let ext = map_str(&row, "ext");
    let mime = map_str(&row, "mime");
    let kind = {
        let k = map_str(&row, "kind");
        if k.is_empty() { attachment_kind(&mime).to_string() } else { k }
    };
    Ok(Some(FileMeta {
        path: files_dir.join(format!("{att_id}.{ext}")),
        mime,
        ext,
        nombre: map_str(&row, "nombre"),
        kind,
        scope: map_str(&row, "scope"),
    }))
}

fn truncated_utf8_lossy(bytes: &[u8], max_units: usize) -> String {
    let text = String::from_utf8_lossy(bytes);
    let units: Vec<u16> = text.encode_utf16().take(max_units).collect();
    String::from_utf16_lossy(&units)
}

pub fn create_attachment(conn: &Connection, files_dir: &Path, payload: &Value) -> AppResult<Value> {
    let p = payload.as_object();
    let name_raw = first_truthy(p, &["nombre", "name"]);
    let nombre = if name_raw.is_some() { clean_file_name(name_raw) } else { "adjunto".to_string() };
    let mut ext = extension_of(&nombre);
    if attachment_mime(&ext).is_none() {
        let mime_raw = match p.and_then(|m| m.get("mime")) {
            Some(v) if js_truthy(Some(v)) => js_full_string(Some(v)).to_lowercase(),
            _ => String::new(),
        };
        let base_mime = mime_raw.split(';').next().unwrap_or("");
        let Some(guessed) = ext_by_mime(base_mime) else {
            return Err(AppError::bad("Formato no permitido. Usa imágenes, audio, PDF o texto (txt, csv, json, md)."));
        };
        ext = guessed.to_string();
    }
    let mime = attachment_mime(&ext).unwrap_or("application/octet-stream");
    let data_val = first_truthy(p, &["data", "dataUrl", "archivo"]);
    let buffer = parse_file_data(data_val)?;
    if buffer.len() > MAX_FILE_BYTES {
        return Err(AppError::bad("El archivo supera el límite de 12 MB"));
    }

    let mut random = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut random);
    let hex: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let id = format!("ATT-{hex}");
    let path = files_dir.join(format!("{id}.{ext}"));
    let _ = std::fs::create_dir_all(files_dir);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o640);
    }
    let mut file = options.open(&path).map_err(|e| AppError::internal(e.to_string()))?;
    file.write_all(&buffer).map_err(|e| AppError::internal(e.to_string()))?;
    drop(file);

    let kind = attachment_kind(mime);
    let extracted = if kind == "documento" && ext != "pdf" { truncated_utf8_lossy(&buffer, ATTACH_TEXT_MAX) } else { String::new() };
    let scope = match p.and_then(|m| m.get("scope")) {
        Some(v) if js_truthy(Some(v)) => {
            if js_full_string(Some(v)) == "chat" { "chat" } else { "ai" }
        }
        _ => "ai",
    };
    let ref_id = {
        let raw = p.and_then(|m| m.get("refId")).filter(|v| js_truthy(Some(v)))
            .or_else(|| p.and_then(|m| m.get("ref_id")).filter(|v| js_truthy(Some(v))));
        txt_value(raw, 80)
    };
    let created_at = now_iso();
    conn.execute(
        "INSERT INTO attachments (id, scope, ref_id, nombre, mime, ext, bytes, kind, extracted, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![id, scope, ref_id, nombre, mime, ext, buffer.len() as i64, kind, extracted, created_at],
    )?;
    let row = attachment_row(conn, &id)?.ok_or_else(|| AppError::internal("Adjunto no encontrado"))?;
    Ok(json!({ "ok": true, "attachment": attachment_view(&row) }))
}

fn parse_legal_file_data(value: Option<&Value>) -> AppResult<Vec<u8>> {
    let s = value_or_empty(value);
    let Some(comma) = s.find(',') else {
        return Err(AppError::bad("El archivo no llegó completo"));
    };
    let header = &s[..comma];
    let payload = &s[comma + 1..];
    let buffer = if header.to_lowercase().contains(";base64") {
        decode_base64_lenient(payload)
    } else {
        match decode_uri_component_strict(payload) {
            Some(decoded) => decoded.into_bytes(),
            None => return Err(AppError::bad("El archivo no llegó completo")),
        }
    };
    if buffer.is_empty() {
        return Err(AppError::bad("El archivo está vacío"));
    }
    if buffer.len() > MAX_FILE_BYTES {
        return Err(AppError::bad("El archivo supera el límite de 12 MB"));
    }
    Ok(buffer)
}

fn remove_stored_file(files_dir: &Path, row: &RowMap) {
    let row_id = map_str(row, "id");
    let ext = map_str(row, "ext");
    let path = files_dir.join(format!("{row_id}.{ext}"));
    if let Err(err) = std::fs::remove_file(&path) {
        if err.kind() != std::io::ErrorKind::NotFound {
            eprintln!("No se pudo borrar {}: {err}", path.display());
        }
    }
}

pub fn create_legal_document(conn: &Connection, files_dir: &Path, payload: &Value, uploaded_by: &str) -> AppResult<Value> {
    let p = payload.as_object();
    let ref_id = p
        .and_then(|m| m.get("refId"))
        .filter(|v| js_truthy(Some(v)))
        .map(|v| js_full_string(Some(v)))
        .unwrap_or_default();
    if !valid_legal_ref(&ref_id) {
        return Err(AppError::bad("Referencia legal no válida"));
    }
    let nombre = clean_file_name(first_truthy(p, &["nombre", "name"]));
    let ext = extension_of(&nombre);
    let Some(mime) = legal_mime(&ext) else {
        return Err(AppError::bad("Formato no permitido. Usa PDF, Word, Excel, PowerPoint, OpenDocument, RTF, imágenes, texto o ZIP."));
    };
    let buffer = parse_legal_file_data(first_truthy(p, &["data", "dataUrl", "archivo"]))?;

    let mut random = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut random);
    let hex: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let id = format!("ATT-{hex}");
    let path = files_dir.join(format!("{id}.{ext}"));
    let _ = std::fs::create_dir_all(files_dir);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o640);
    }
    let mut file = options.open(&path).map_err(|e| AppError::internal(e.to_string()))?;
    file.write_all(&buffer).map_err(|e| AppError::internal(e.to_string()))?;
    drop(file);

    let kind = attachment_kind(mime);
    let created_at = now_iso();
    let uploader = uploaded_by.trim();
    conn.execute(
        "INSERT INTO attachments (id, scope, ref_id, nombre, mime, ext, bytes, kind, extracted, created_at, uploaded_by)
         VALUES (?, 'legal', ?, ?, ?, ?, ?, ?, '', ?, ?)",
        rusqlite::params![id, ref_id, nombre, mime, ext, buffer.len() as i64, kind, created_at, uploader],
    )?;
    let row = attachment_row(conn, &id)?.ok_or_else(|| AppError::internal("Documento no encontrado"))?;
    Ok(json!({ "ok": true, "attachment": attachment_view(&row) }))
}

pub fn legal_documents(conn: &Connection) -> AppResult<Value> {
    let mut stmt = conn.prepare("SELECT * FROM attachments WHERE scope = 'legal' ORDER BY created_at DESC")?;
    let rows: Vec<RowMap> = stmt.query_map([], row_to_map)?.filter_map(Result::ok).collect();
    Ok(Value::Array(rows.iter().map(attachment_view).collect()))
}

pub fn delete_legal_document(conn: &Connection, files_dir: &Path, payload: &Value) -> AppResult<Value> {
    let p = payload.as_object();
    let id = first_truthy(p, &["id", "attachmentId"]).map(|v| js_full_string(Some(v))).unwrap_or_default();
    let Some(row) = attachment_row(conn, &id)? else {
        return Err(AppError::bad("Documento legal no encontrado"));
    };
    if map_str(&row, "scope") != "legal" {
        return Err(AppError::bad("Documento legal no encontrado"));
    }
    remove_stored_file(files_dir, &row);
    let row_id = map_str(&row, "id");
    conn.execute("DELETE FROM attachments WHERE id = ?", [&row_id])?;
    Ok(json!({ "ok": true, "eliminado": row_id }))
}

pub fn delete_attachment(conn: &Connection, files_dir: &Path, payload: &Value) -> AppResult<Value> {
    let p = payload.as_object();
    let id_raw = first_truthy(p, &["id", "attachmentId"]);
    let id = if id_raw.is_some() { js_full_string(id_raw) } else { String::new() };
    let Some(row) = attachment_row(conn, &id)? else {
        return Err(AppError::bad("Adjunto no encontrado"));
    };
    if map_str(&row, "scope") == "legal" {
        return Err(AppError::bad("No permitido: este documento debe eliminarse desde el área Jurídico"));
    }
    remove_stored_file(files_dir, &row);
    let row_id = map_str(&row, "id");
    conn.execute("DELETE FROM attachments WHERE id = ?", [&row_id])?;
    Ok(json!({ "ok": true, "eliminado": row_id }))
}

pub fn attachments_for(conn: &Connection, raw_ref: &Value) -> AppResult<Value> {
    let ref_id = if js_truthy(Some(raw_ref)) { js_full_string(Some(raw_ref)) } else { String::new() };
    let mut stmt = conn.prepare("SELECT * FROM attachments WHERE ref_id = ? AND scope <> 'legal' ORDER BY created_at")?;
    let rows: Vec<RowMap> = stmt.query_map([&ref_id], row_to_map)?.filter_map(Result::ok).collect();
    Ok(Value::Array(rows.iter().map(attachment_view).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;

    #[test]
    fn limpia_nombres_y_extensiones_como_node() {
        assert_eq!(clean_file_name(Some(&json!("../../etc/passwd.txt"))), "passwd.txt");
        assert_eq!(clean_file_name(Some(&json!("  mi<archivo>: \"malo\".txt  "))), "miarchivo malo.txt");
        assert_eq!(clean_file_name(Some(&json!("   "))), "archivo");
        assert_eq!(clean_file_name(None), "archivo");
        assert_eq!(clean_file_name(Some(&json!("carpeta/"))), "carpeta");
        assert_eq!(extension_of("Informe.PDF"), "pdf");
        assert_eq!(extension_of("sin-extension"), "");
        assert_eq!(extension_of("archivo.toolongextension"), "");
        assert_eq!(attachment_mime("jpeg"), Some("image/jpeg"));
        assert_eq!(ext_by_mime("text/xml"), Some("xml"));
        assert_eq!(attachment_kind("IMAGE/PNG"), "imagen");
        assert_eq!(attachment_kind("audio/mpeg"), "audio");
        assert_eq!(attachment_kind("application/pdf"), "documento");
    }

    #[test]
    fn parsea_data_uri_base64_y_porcentual() {
        let b64 = STANDARD.encode("Hola ñandú".as_bytes());
        let uri = format!("data:text/plain;base64,{b64}");
        assert_eq!(parse_file_data(Some(&json!(uri))).unwrap(), "Hola ñandú".as_bytes());
        assert_eq!(parse_file_data(Some(&json!("data:text/plain;charset=utf-8,Hola%20%26%20%C3%B1"))).unwrap(), "Hola & ñ".as_bytes());
        assert_eq!(parse_file_data(Some(&json!("data:text/plain,abc"))).unwrap(), b"abc");
        assert_eq!(parse_file_data(Some(&json!("sin-coma"))).unwrap_err().status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(parse_file_data(Some(&json!("data:text/plain;base64,"))).unwrap_err().status, StatusCode::BAD_REQUEST);
        assert_eq!(parse_file_data(Some(&json!("data:text/plain,%E0%A4%A"))).unwrap_err().status, StatusCode::INTERNAL_SERVER_ERROR);
    }

    #[test]
    fn rechaza_archivos_mayores_a_tres_megas() {
        let raw = vec![b'A'; MAX_IMAGE_BYTES + 1];
        let uri = format!("data:text/plain;base64,{}", STANDARD.encode(&raw));
        let err = parse_file_data(Some(&json!(uri))).unwrap_err();
        assert_eq!(err.status, StatusCode::BAD_REQUEST);
        assert_eq!(err.message, "El archivo supera el límite de 3 MB");
    }

    #[test]
    fn valida_formatos_y_referencias_legales() {
        assert_eq!(legal_mime("pdf"), Some("application/pdf"));
        assert_eq!(legal_mime("docx"), Some("application/vnd.openxmlformats-officedocument.wordprocessingml.document"));
        assert!(legal_mime("exe").is_none());
        assert!(legal_mime("html").is_none());
        assert!(valid_legal_ref("legal:contrato:c-abc_123"));
        assert!(valid_legal_ref("legal:tarea:j1"));
        assert!(!valid_legal_ref("legal:otro:abc"));
        assert!(!valid_legal_ref("legal:contrato:../privado"));
        assert!(!valid_legal_ref("chat:legal:contrato:abc"));
    }

    #[test]
    fn guarda_lista_y_elimina_documentos_legales_con_su_archivo() {
        let conn = Connection::open_in_memory().unwrap();
        ensure_schema(&conn).unwrap();
        let dir = std::env::temp_dir().join(format!("fundaserinco-attach-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let data = format!("data:application/pdf;base64,{}", STANDARD.encode(b"%PDF-1.4 prueba"));
        let res = create_legal_document(&conn, &dir, &json!({
            "refId": "legal:contrato:c1", "nombre": "Contrato firmado.pdf", "data": data
        }), "Carlos Rueda").unwrap();
        let att = &res["attachment"];
        assert_eq!(att["scope"], "legal");
        assert_eq!(att["uploadedBy"], "Carlos Rueda");
        assert_eq!(att["mime"], "application/pdf");
        assert_eq!(att["kind"], "documento");
        let id = att["id"].as_str().unwrap().to_string();
        assert!(dir.join(format!("{id}.pdf")).exists());

        let list = legal_documents(&conn).unwrap();
        assert_eq!(list.as_array().unwrap().len(), 1);
        assert_eq!(list[0]["id"], id.as_str());

        let generic = attachments_for(&conn, &json!("legal:contrato:c1")).unwrap();
        assert_eq!(generic.as_array().unwrap().len(), 0);
        assert!(delete_attachment(&conn, &dir, &json!({ "id": id })).is_err());
        assert!(dir.join(format!("{id}.pdf")).exists());

        delete_legal_document(&conn, &dir, &json!({ "id": id })).unwrap();
        assert!(!dir.join(format!("{id}.pdf")).exists());
        assert_eq!(legal_documents(&conn).unwrap().as_array().unwrap().len(), 0);

        let bad = create_legal_document(&conn, &dir, &json!({
            "refId": "legal:contrato:c1", "nombre": "script.exe", "data": "data:text/plain;base64,QQ=="
        }), "Carlos").unwrap_err();
        assert_eq!(bad.message, "Formato no permitido. Usa PDF, Word, Excel, PowerPoint, OpenDocument, RTF, imágenes, texto o ZIP.");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
