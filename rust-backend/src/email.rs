use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::StatusCode;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use rand::Rng;
use rusqlite::{Connection, OptionalExtension, params_from_iter};
use serde_json::{Value, json};

use crate::accounts::{RowMap, map_str, row_to_map};
use crate::audit::log_audit;
use crate::error::{AppError, AppResult};
use crate::settings::{emails_sent_today, now_iso, public_settings, raw_settings, today_iso};
use crate::smtp::{self, Attachment, SendOptions};
use crate::state::AppState;
use crate::users::PublicUser;
use crate::util::{base36, num_value, p_has, p_str, text};

const EMAIL_MAX_ATTACH: usize = 20 * 1024 * 1024;
const GMAIL_HINT: &str = "Gmail no acepta la contraseña normal por SMTP: activa la verificación en 2 pasos y crea una contraseña de aplicación de 16 caracteres en myaccount.google.com/apppasswords.";

#[derive(Clone)]
struct EmailRecord {
    id: String,
    para: String,
    cc: String,
    contacto: String,
    cuenta: String,
    account_id: String,
    asunto: String,
    cuerpo: String,
    estado: String,
    origen: String,
    secuencia: String,
    paso: String,
    adjuntos: String,
    error: String,
    message_id: String,
    creado: String,
    enviado_at: String,
}

fn js_string_value(value: Option<&Value>) -> String {
    match value {
        None => String::new(),
        Some(Value::Null) => "null".to_string(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Array(items)) => items.iter().map(|v| js_string_value(Some(v))).collect::<Vec<_>>().join(","),
        Some(Value::Object(_)) => "[object Object]".to_string(),
    }
}

fn is_truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|v| v != 0.0).unwrap_or(true),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    }
}

fn text_js(value: Option<&Value>, max: usize) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        other => text(&js_string_value(other), max),
    }
}

fn first_truthy_raw(payload: &Value, keys: &[&str]) -> String {
    for key in keys {
        let value = payload.get(*key);
        if is_truthy(value) {
            return js_string_value(value);
        }
    }
    String::new()
}

fn first_truthy_text(payload: &Value, keys: &[&str], max: usize) -> String {
    for key in keys {
        let value = payload.get(*key);
        if is_truthy(value) {
            return text_js(value, max);
        }
    }
    String::new()
}

fn email_json(raw: &str) -> Vec<Value> {
    serde_json::from_str::<Value>(raw)
        .ok()
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

fn email_row(conn: &Connection, id: &str) -> AppResult<Option<RowMap>> {
    let row = conn.query_row("SELECT * FROM emails WHERE id = ?", [id], row_to_map).optional()?;
    Ok(row)
}

fn email_view(row: &RowMap) -> Value {
    let para = map_str(row, "para");
    let raw_contacto = map_str(row, "contacto");
    let contacto = if raw_contacto.is_empty() { para.clone() } else { raw_contacto };
    let estado = {
        let v = map_str(row, "estado");
        if v.is_empty() { "borrador".to_string() } else { v }
    };
    let origen = {
        let v = map_str(row, "origen");
        if v.is_empty() { "manual".to_string() } else { v }
    };
    let secuencia = {
        let v = map_str(row, "secuencia");
        if !v.is_empty() {
            v
        } else if origen == "ia" {
            "Agente IA".to_string()
        } else if origen == "prueba" {
            "Prueba".to_string()
        } else {
            "Manual".to_string()
        }
    };
    let adjuntos = email_json(&map_str(row, "adjuntos"));
    let adjuntos_count = adjuntos.len();
    json!({
        "id": map_str(row, "id"),
        "contacto": contacto,
        "email": para,
        "para": para,
        "cc": map_str(row, "cc"),
        "cuenta": map_str(row, "cuenta"),
        "accountId": map_str(row, "account_id"),
        "asunto": map_str(row, "asunto"),
        "cuerpo": map_str(row, "cuerpo"),
        "estado": estado,
        "origen": origen,
        "secuencia": secuencia,
        "paso": map_str(row, "paso"),
        "tono": if origen == "ia" { "IA" } else { "Humano" },
        "adjuntos": adjuntos,
        "adjuntos_count": adjuntos_count,
        "error": map_str(row, "error"),
        "message_id": map_str(row, "message_id"),
        "creado": map_str(row, "creado"),
        "enviado": map_str(row, "enviado_at")
    })
}

fn insert_email(conn: &Connection, r: &EmailRecord) -> AppResult<()> {
    conn.execute(
        "INSERT INTO emails (id, para, cc, contacto, cuenta, account_id, asunto, cuerpo, estado,
         origen, secuencia, paso, adjuntos, error, message_id, creado, enviado_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![
            r.id, r.para, r.cc, r.contacto, r.cuenta, r.account_id, r.asunto, r.cuerpo, r.estado,
            r.origen, r.secuencia, r.paso, r.adjuntos, r.error, r.message_id, r.creado, r.enviado_at
        ],
    )?;
    Ok(())
}

fn update_email(conn: &Connection, id: &str, fields: &[(&str, String)]) -> AppResult<()> {
    if fields.is_empty() {
        return Ok(());
    }
    let sets = fields.iter().map(|(key, _)| format!("{key} = ?")).collect::<Vec<_>>().join(", ");
    let mut values: Vec<rusqlite::types::Value> = fields
        .iter()
        .map(|(_, value)| rusqlite::types::Value::Text(value.clone()))
        .collect();
    values.push(rusqlite::types::Value::Text(id.to_string()));
    conn.execute(
        &format!("UPDATE emails SET {sets} WHERE id = ?"),
        params_from_iter(values.iter().map(|v| v as &dyn rusqlite::ToSql)),
    )?;
    Ok(())
}

fn upsert_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![key, value],
    )?;
    Ok(())
}

fn delete_setting(conn: &Connection, key: &str) -> AppResult<()> {
    conn.execute("DELETE FROM settings WHERE key = ?", [key])?;
    Ok(())
}

fn setting_str(s: &Value, key: &str) -> String {
    s.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

fn setting_bool(s: &Value, key: &str) -> bool {
    s.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn setting_num(s: &Value, key: &str) -> f64 {
    s.get(key).and_then(Value::as_f64).unwrap_or(0.0)
}

fn email_stats(conn: &Connection) -> AppResult<Value> {
    let today = today_iso();
    let mut stmt = conn.prepare(
        "SELECT estado, origen, creado, enviado_at FROM emails
         WHERE substr(CASE WHEN enviado_at <> '' THEN enviado_at ELSE creado END, 1, 10) >= ?
            OR estado IN ('borrador', 'aprobado', 'error')",
    )?;
    let mut rows = stmt.query([today.as_str()])?;
    let mut pending = 0i64;
    let mut queued = 0i64;
    let mut sent_today = 0i64;
    let mut errors = 0i64;
    let mut total = 0i64;
    let mut enviados = 0i64;
    let mut simulados = 0i64;
    while let Some(row) = rows.next()? {
        let estado: String = row.get(0).unwrap_or_default();
        let creado: String = row.get(2).unwrap_or_default();
        let enviado_at: String = row.get(3).unwrap_or_default();
        total += 1;
        match estado.as_str() {
            "borrador" => pending += 1,
            "aprobado" => {
                pending += 1;
                queued += 1;
            }
            "error" => errors += 1,
            "enviado" | "simulado" => {
                let fecha_origen = if enviado_at.is_empty() { creado } else { enviado_at };
                let fecha: String = fecha_origen.chars().take(10).collect();
                if fecha == today {
                    sent_today += 1;
                }
                if estado == "enviado" {
                    enviados += 1;
                } else {
                    simulados += 1;
                }
            }
            _ => {}
        }
    }
    Ok(json!({
        "pending": pending,
        "queued": queued,
        "sentToday": sent_today,
        "errors": errors,
        "total": total,
        "enviados": enviados,
        "simulados": simulados
    }))
}

fn quota_status(conn: &Connection) -> AppResult<Value> {
    let s = public_settings(conn);
    let cap = setting_num(&s, "daily_cap");
    let used = emails_sent_today(conn);
    Ok(json!({
        "limit": 100,
        "cap": cap,
        "used": used,
        "remaining": (cap - used as f64).max(0.0),
        "date": today_iso(),
        "perMessage": 50,
        "dryRun": setting_bool(&s, "dry_run")
    }))
}

pub fn email_settings_view(conn: &Connection) -> AppResult<Value> {
    let s = public_settings(conn);
    let host = {
        let value = setting_str(&s, "email_host");
        if value.is_empty() { "smtp.gmail.com".to_string() } else { value }
    };
    let nombre_guardado = setting_str(&s, "email_from_name").trim().to_string();
    let from_name = if !nombre_guardado.is_empty() && !smtp::is_email(&nombre_guardado) {
        nombre_guardado
    } else {
        let brand = setting_str(&s, "brand_name");
        if brand.is_empty() { "Fundaserinco".to_string() } else { brand }
    };
    let port = {
        let p = setting_num(&s, "email_port");
        if p == 0.0 { 465.0 } else { p }
    };
    Ok(json!({
        "from": setting_str(&s, "email_from"),
        "fromName": from_name,
        "user": setting_str(&s, "email_user"),
        "host": host,
        "port": port,
        "replyTo": setting_str(&s, "email_reply_to"),
        "hasPass": setting_bool(&s, "email_pass_set"),
        "passMasked": setting_str(&s, "email_pass_masked"),
        "ready": setting_bool(&s, "email_ready"),
        "updated": setting_str(&s, "email_updated"),
        "dryRun": setting_bool(&s, "dry_run"),
        "gmail": host.to_lowercase().ends_with("gmail.com"),
        "hint": GMAIL_HINT
    }))
}

pub fn email_save_config(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload;
    let s = public_settings(conn);
    if p_has(p, "from") {
        let from = text_js(p.get("from"), 200).to_lowercase();
        if !from.is_empty() && !smtp::is_email(&from) {
            return Err(AppError::bad("El correo del remitente no es válido."));
        }
        upsert_setting(conn, "email_from", &from)?;
    }
    if p_has(p, "fromName") {
        let nombre = text_js(p.get("fromName"), 120);
        let brand = setting_str(&s, "brand_name");
        let value = if smtp::is_email(&nombre) {
            if brand.is_empty() { "Fundaserinco".to_string() } else { brand }
        } else {
            nombre
        };
        upsert_setting(conn, "email_from_name", &value)?;
    }
    if p_has(p, "user") {
        let user = text_js(p.get("user"), 200).to_lowercase();
        if !user.is_empty() && !smtp::is_email(&user) {
            return Err(AppError::bad("El usuario SMTP debe ser un correo válido."));
        }
        upsert_setting(conn, "email_user", &user)?;
    }
    if p_has(p, "host") {
        let host = text_js(p.get("host"), 120);
        upsert_setting(conn, "email_host", if host.is_empty() { "smtp.gmail.com" } else { &host })?;
    }
    if p_has(p, "port") {
        let port = {
            let n = num_value(p.get("port"));
            if n == 0.0 { 465.0 } else { n }
        };
        if port < 1.0 || port > 65535.0 {
            return Err(AppError::bad("El puerto SMTP no es válido."));
        }
        let port_text = if port.fract() == 0.0 { format!("{}", port as i64) } else { format!("{port}") };
        upsert_setting(conn, "email_port", &port_text)?;
    }
    if p_has(p, "replyTo") {
        let reply = text_js(p.get("replyTo"), 200).to_lowercase();
        if !reply.is_empty() && !smtp::is_email(&reply) {
            return Err(AppError::bad("El correo de respuesta no es válido."));
        }
        upsert_setting(conn, "email_reply_to", &reply)?;
    }
    let clear = match p.get("clearPass") {
        Some(Value::Bool(true)) => true,
        Some(Value::String(s)) if s == "true" => true,
        _ => false,
    };
    if clear {
        delete_setting(conn, "email_pass")?;
        let now = now_iso();
        upsert_setting(conn, "email_updated", &now)?;
    } else if p_has(p, "pass") && !js_string_value(p.get("pass")).trim().is_empty() {
        let pass: String = js_string_value(p.get("pass")).chars().filter(|c| !c.is_whitespace()).collect();
        upsert_setting(conn, "email_pass", &pass)?;
        let now = now_iso();
        upsert_setting(conn, "email_updated", &now)?;
    }
    let guardado = raw_settings(conn);
    let saved_from = guardado.get("email_from").map(String::as_str).unwrap_or("");
    let saved_user = guardado.get("email_user").map(String::as_str).unwrap_or("");
    if !saved_from.is_empty() && saved_user.is_empty() {
        upsert_setting(conn, "email_user", saved_from)?;
    }
    Ok(json!({ "ok": true, "config": email_settings_view(conn)? }))
}

fn next_email_id() -> String {
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let n: u32 = rand::thread_rng().gen_range(0..100);
    format!("EMA-{}{:02}", base36(millis).to_uppercase(), n)
}

fn es_correo_no_entregable(direccion: &str) -> bool {
    let dominio = direccion.rsplit('@').next().unwrap_or("").to_lowercase();
    if dominio.is_empty() {
        return true;
    }
    const RESERVADOS: [&str; 9] = [
        "test", "invalid", "example", "localhost", "local", "localdomain",
        "example.com", "example.net", "example.org",
    ];
    if RESERVADOS.contains(&dominio.as_str()) {
        return true;
    }
    [".test", ".invalid", ".example", ".local", ".localhost"]
        .iter()
        .any(|suffix| dominio.ends_with(suffix))
}

fn attachment_email_part(conn: &Connection, files_dir: &Path, id: &str) -> AppResult<Option<(Attachment, Value)>> {
    let row = conn
        .query_row(
            "SELECT id, COALESCE(nombre, ''), COALESCE(mime, ''), COALESCE(ext, '') FROM attachments WHERE id = ?",
            [id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)),
        )
        .optional()?;
    let Some((row_id, nombre, mime, ext)) = row else { return Ok(None) };
    let file_path = files_dir.join(format!("{row_id}.{ext}"));
    if !file_path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(&file_path).map_err(|err| AppError::internal(err.to_string()))?;
    if bytes.len() > EMAIL_MAX_ATTACH {
        return Err(AppError::bad(format!("El adjunto {nombre} es demasiado grande para correo.")));
    }
    let nombre_final = if nombre.is_empty() { format!("adjunto.{ext}") } else { nombre };
    let mime_final = if mime.is_empty() { "application/octet-stream".to_string() } else { mime };
    let part = Attachment {
        nombre: nombre_final.clone(),
        mime: mime_final,
        base64: STANDARD.encode(&bytes),
    };
    let reference = json!({ "tipo": "archivo", "attachment_id": row_id, "nombre": nombre_final });
    Ok(Some((part, reference)))
}

struct AttachmentSet {
    parts: Vec<Attachment>,
    refs: Vec<Value>,
    refs_json: String,
}

fn resolve_attachments(conn: &Connection, files_dir: &Path, args: &Value) -> AppResult<AttachmentSet> {
    let mut ids: Vec<String> = Vec::new();
    if let Some(Value::Array(items)) = args.get("attachmentIds") {
        for item in items {
            if is_truthy(Some(item)) {
                ids.push(js_string_value(Some(item)));
            }
        }
    }
    if let Some(Value::Array(items)) = args.get("adjuntos") {
        for item in items {
            match item {
                Value::String(s) => ids.push(s.clone()),
                Value::Object(obj) => {
                    let tipo = obj.get("tipo").and_then(Value::as_str).unwrap_or("");
                    if tipo == "archivo" {
                        let id_value = if is_truthy(obj.get("attachment_id")) { obj.get("attachment_id") } else { obj.get("id") };
                        if is_truthy(id_value) {
                            ids.push(js_string_value(id_value));
                        }
                    }
                }
                _ => {}
            }
        }
    }
    let mut parts = Vec::new();
    let mut refs = Vec::new();
    let mut refs_json_parts: Vec<String> = Vec::new();
    for id in ids {
        if let Some((part, reference)) = attachment_email_part(conn, files_dir, &id)? {
            let ref_id = reference.get("attachment_id").cloned().unwrap_or(Value::Null);
            let ref_name = reference.get("nombre").cloned().unwrap_or(Value::Null);
            refs_json_parts.push(format!(
                "{{\"tipo\":\"archivo\",\"attachment_id\":{},\"nombre\":{}}}",
                serde_json::to_string(&ref_id).unwrap_or_else(|_| "\"\"".to_string()),
                serde_json::to_string(&ref_name).unwrap_or_else(|_| "\"\"".to_string())
            ));
            parts.push(part);
            refs.push(reference);
        }
    }
    let approximate_bytes: usize = parts.iter().map(|p| ((p.base64.len() as f64) * 0.75).floor() as usize).sum();
    if approximate_bytes > EMAIL_MAX_ATTACH {
        return Err(AppError::bad("Los adjuntos superan los 20 MB permitidos por correo."));
    }
    let refs_json = format!("[{}]", refs_json_parts.join(","));
    Ok(AttachmentSet { parts, refs, refs_json })
}

fn stored_attachments(conn: &Connection, files_dir: &Path, refs_raw: &str) -> AppResult<Vec<Attachment>> {
    let list = email_json(refs_raw);
    let mut parts = Vec::new();
    for item in list {
        let Some(obj) = item.as_object() else { continue };
        if obj.get("tipo").and_then(Value::as_str) != Some("archivo") {
            continue;
        }
        let Some(id_value) = obj.get("attachment_id") else { continue };
        if !is_truthy(Some(id_value)) {
            continue;
        }
        let id = js_string_value(Some(id_value));
        if let Some((part, _)) = attachment_email_part(conn, files_dir, &id)? {
            parts.push(part);
        }
    }
    Ok(parts)
}

pub fn email_data(conn: &Connection) -> AppResult<Value> {
    let mut stmt = conn.prepare("SELECT * FROM emails ORDER BY creado DESC LIMIT 200")?;
    let rows: Vec<RowMap> = stmt.query_map([], row_to_map)?.filter_map(Result::ok).collect();
    let emails: Vec<Value> = rows.iter().map(email_view).collect();
    Ok(json!({
        "config": email_settings_view(conn)?,
        "emails": emails,
        "stats": email_stats(conn)?,
        "quota": quota_status(conn)?
    }))
}

pub fn inbox_data(conn: &Connection) -> AppResult<Value> {
    let mut stmt = conn.prepare("SELECT * FROM emails ORDER BY creado DESC LIMIT 200")?;
    let rows: Vec<RowMap> = stmt.query_map([], row_to_map)?.filter_map(Result::ok).collect();
    let emails: Vec<Value> = rows.iter().map(email_view).collect();
    Ok(json!({
        "emails": emails,
        "stats": email_stats(conn)?,
        "quota": quota_status(conn)?
    }))
}

pub fn email_draft(conn: &Connection, payload: &Value, files_dir: &Path) -> AppResult<Value> {
    let a = payload;
    let para_raw = first_truthy_raw(a, &["para", "to", "email"]);
    let destinos = smtp::emails_of(&para_raw);
    if destinos.is_empty() {
        return Err(AppError::bad("Falta el correo del destinatario."));
    }
    if let Some(malo) = destinos.iter().find(|d| !smtp::is_email(d)) {
        return Err(AppError::bad(format!("El destinatario no es un correo válido: {malo}")));
    }
    let asunto = first_truthy_text(a, &["asunto", "subject"], 200);
    if asunto.is_empty() {
        return Err(AppError::bad("Falta el asunto del correo."));
    }
    let cuerpo_raw = first_truthy_raw(a, &["cuerpo", "text", "mensaje"]);
    let cuerpo = cuerpo_raw.trim().to_string();
    if cuerpo.is_empty() {
        return Err(AppError::bad("Falta el mensaje del correo."));
    }
    let wants_attachments = is_truthy(a.get("attachmentIds")) || is_truthy(a.get("adjuntos"));
    let nuevos = if wants_attachments {
        Some(resolve_attachments(conn, files_dir, a)?)
    } else {
        None
    };
    let id_present = is_truthy(a.get("id"));
    let existing = if id_present { email_row(conn, &js_string_value(a.get("id")))? } else { None };
    let refs_json = match &nuevos {
        Some(set) if !set.refs.is_empty() => set.refs_json.clone(),
        _ => existing.as_ref().map(|r| map_str(r, "adjuntos")).unwrap_or_else(|| "[]".to_string()),
    };
    let id = if id_present { js_string_value(a.get("id")) } else { next_email_id() };
    let existente = existing;
    let contacto = {
        let v = text_js(a.get("contacto"), 120);
        if !v.is_empty() {
            v
        } else if let Some(row) = &existente {
            let old = map_str(row, "contacto");
            if !old.is_empty() { old } else { destinos[0].clone() }
        } else {
            destinos[0].clone()
        }
    };
    let cuenta = {
        let v = text_js(a.get("cuenta"), 120);
        if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "cuenta") } else { String::new() }
    };
    let account_id = {
        let v = first_truthy_raw(a, &["accountId", "account_id"]);
        if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "account_id") } else { String::new() }
    };
    let origen = {
        let v = first_truthy_raw(a, &["origen"]);
        if !v.is_empty() { v } else if let Some(row) = &existente {
            let old = map_str(row, "origen");
            if old.is_empty() { "manual".to_string() } else { old }
        } else { "manual".to_string() }
    };
    let record = EmailRecord {
        id: id.clone(),
        para: destinos.join(", "),
        cc: smtp::emails_of(&js_string_value(a.get("cc"))).join(", "),
        contacto,
        cuenta,
        account_id,
        asunto: asunto.clone(),
        cuerpo: cuerpo.clone(),
        estado: "borrador".to_string(),
        origen: origen.clone(),
        secuencia: {
            let v = text_js(a.get("secuencia"), 60);
            if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "secuencia") } else { String::new() }
        },
        paso: String::new(),
        adjuntos: refs_json.clone(),
        error: String::new(),
        message_id: String::new(),
        creado: existente.as_ref().map(|r| map_str(r, "creado")).unwrap_or_else(now_iso),
        enviado_at: String::new(),
    };
    if existente.is_some() {
        update_email(conn, &id, &[
            ("para", record.para.clone()),
            ("cc", record.cc.clone()),
            ("contacto", record.contacto.clone()),
            ("cuenta", record.cuenta.clone()),
            ("account_id", record.account_id.clone()),
            ("asunto", record.asunto.clone()),
            ("cuerpo", record.cuerpo.clone()),
            ("origen", record.origen.clone()),
            ("adjuntos", record.adjuntos.clone()),
            ("estado", "borrador".to_string()),
            ("error", String::new()),
            ("message_id", String::new()),
            ("enviado_at", String::new()),
        ])?;
    } else {
        insert_email(conn, &record)?;
    }
    let row = email_row(conn, &id)?.ok_or_else(|| AppError::internal("Correo no encontrado tras guardar"))?;
    Ok(json!({
        "ok": true,
        "id": id,
        "correo": email_view(&row),
        "aviso": "Guardado como borrador en la Bandeja IA."
    }))
}

pub fn save_draft(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload;
    let id = js_string_value(p.get("id"));
    if id.is_empty() {
        return Err(AppError::bad("Falta el correo que se va a guardar"));
    }
    let Some(row) = email_row(conn, &id)? else {
        return Err(AppError::bad("Correo no encontrado en la Bandeja IA"));
    };
    let estado = map_str(&row, "estado");
    if !["borrador", "aprobado", "error"].contains(&estado.as_str()) {
        return Err(AppError::bad("Ese correo ya se procesó y no se puede editar"));
    }
    let para_source = if is_truthy(p.get("para")) || is_truthy(p.get("email")) {
        first_truthy_raw(p, &["para", "email"])
    } else {
        map_str(&row, "para")
    };
    let para = smtp::emails_of(&para_source).join(", ");
    if let Some(malo) = smtp::emails_of(&para).iter().find(|d| !smtp::is_email(d)) {
        return Err(AppError::bad(format!("El destinatario no es un correo válido: {malo}")));
    }
    let asunto = {
        let v = text_js(p.get("asunto"), 200);
        if v.is_empty() { map_str(&row, "asunto") } else { v }
    };
    let cuerpo = if p_has(p, "cuerpo") {
        js_string_value(p.get("cuerpo"))
    } else {
        map_str(&row, "cuerpo")
    };
    let contacto = {
        let v = text_js(p.get("contacto"), 120);
        if v.is_empty() { map_str(&row, "contacto") } else { v }
    };
    update_email(conn, &id, &[
        ("para", para),
        ("asunto", asunto),
        ("cuerpo", cuerpo),
        ("contacto", contacto),
        ("estado", "borrador".to_string()),
        ("error", String::new()),
    ])?;
    let updated = email_row(conn, &id)?.ok_or_else(|| AppError::internal("Correo no encontrado"))?;
    Ok(json!({ "ok": true, "correo": email_view(&updated) }))
}

fn payload_id(payload: &Value) -> String {
    match payload {
        Value::String(s) => s.clone(),
        _ => {
            let v = p_str(payload, "id");
            if v.is_empty() { String::new() } else { v }
        }
    }
}

pub fn discard_draft(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let id = match payload {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        other => payload_id(other),
    };
    let Some(row) = email_row(conn, &id)? else {
        return Err(AppError::bad("Correo no encontrado en la Bandeja IA"));
    };
    conn.execute("DELETE FROM emails WHERE id = ?", [&id])?;
    Ok(json!({ "ok": true, "descartado": map_str(&row, "id") }))
}

pub fn approve_all_drafts(conn: &Connection) -> AppResult<Value> {
    let mut stmt = conn.prepare("SELECT id FROM emails WHERE estado = 'borrador' ORDER BY creado LIMIT 20")?;
    let ids: Vec<String> = stmt.query_map([], |r| r.get(0))?.filter_map(Result::ok).collect();
    for id in &ids {
        update_email(conn, id, &[("estado", "aprobado".to_string())])?;
    }
    let left: i64 = conn.query_row("SELECT COUNT(*) FROM emails WHERE estado = 'borrador'", [], |r| r.get(0))?;
    let waiting: i64 = conn.query_row("SELECT COUNT(*) FROM emails WHERE estado = 'aprobado'", [], |r| r.get(0))?;
    Ok(json!({ "approved": ids.len(), "pending": left, "queued": waiting }))
}

struct PreparedSend {
    id: String,
    opts: SendOptions,
    adjuntos_json: String,
    parts_count: usize,
    email_from: String,
}

fn node_error_status(message: &str) -> StatusCode {
    let lower = message.to_lowercase();
    const KEYS: [&str; 20] = [
        "no encontrad", "no válid", "inválid", "no es un correo", "escribe", "falta ", "completa",
        "agrega", "no disponible", "supera", "permitid", "vacío", "ya se envi", "ya existe", "permiso",
        "contraseña", "usuario", "super usuario", "correcta", "no es válido",
    ];
    if KEYS.iter().any(|key| lower.contains(key)) {
        StatusCode::BAD_REQUEST
    } else {
        StatusCode::INTERNAL_SERVER_ERROR
    }
}

fn error_for_message(message: String) -> AppError {
    AppError { status: node_error_status(&message), message }
}

fn prepare_send(conn: &Connection, files_dir: &Path, payload: &Value) -> AppResult<PreparedSend> {
    let a = payload;
    let s = public_settings(conn);
    let destinos = smtp::emails_of(&first_truthy_raw(a, &["para", "to", "email", "destinatario"]));
    if destinos.is_empty() {
        return Err(AppError::bad("Falta el correo del destinatario."));
    }
    if let Some(malo) = destinos.iter().find(|d| !smtp::is_email(d)) {
        return Err(AppError::bad(format!("El destinatario no es un correo válido: {malo}")));
    }
    let cc_list = smtp::emails_of(&js_string_value(a.get("cc")));
    let cc = cc_list.join(", ");
    if let Some(malo) = cc_list.iter().find(|d| !smtp::is_email(d)) {
        return Err(AppError::bad(format!("El destinatario en copia no es válido: {malo}")));
    }
    let asunto = first_truthy_text(a, &["asunto", "subject"], 200);
    if asunto.is_empty() {
        return Err(AppError::bad("Falta el asunto del correo."));
    }
    let cuerpo = first_truthy_raw(a, &["cuerpo", "text", "mensaje"]).trim().to_string();
    let html = js_string_value(a.get("html")).trim().to_string();
    if cuerpo.is_empty() && html.is_empty() {
        return Err(AppError::bad("Falta el mensaje del correo."));
    }
    let id_present = is_truthy(a.get("id"));
    let requested_id = js_string_value(a.get("id"));
    let existente = if id_present { email_row(conn, &requested_id)? } else { None };

    let (parts, refs_json) = if id_present {
        let stored_raw = existente.as_ref().map(|r| map_str(r, "adjuntos")).unwrap_or_else(|| "[]".to_string());
        (stored_attachments(conn, files_dir, &stored_raw)?, "[]".to_string())
    } else {
        let set = resolve_attachments(conn, files_dir, a)?;
        (set.parts, set.refs_json)
    };

    let id = if id_present { requested_id } else { next_email_id() };
    let contacto = {
        let v = text_js(a.get("contacto"), 120);
        if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "contacto") } else { String::new() }
    };
    let cuenta = {
        let v = text_js(a.get("cuenta"), 120);
        if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "cuenta") } else { String::new() }
    };
    let account_id = {
        let v = first_truthy_raw(a, &["accountId", "account_id"]);
        if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "account_id") } else { String::new() }
    };
    let origen = {
        let v = first_truthy_raw(a, &["origen"]);
        if !v.is_empty() {
            v
        } else if let Some(row) = &existente {
            let old = map_str(row, "origen");
            if old.is_empty() { "manual".to_string() } else { old }
        } else {
            "manual".to_string()
        }
    };
    let secuencia = {
        let v = text_js(a.get("secuencia"), 60);
        if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "secuencia") } else { String::new() }
    };
    let paso = {
        let v = text_js(a.get("paso"), 40);
        if !v.is_empty() { v } else if let Some(row) = &existente { map_str(row, "paso") } else { String::new() }
    };
    let record = EmailRecord {
        id: id.clone(),
        para: destinos.join(", "),
        cc: cc.clone(),
        contacto,
        cuenta,
        account_id,
        asunto: asunto.clone(),
        cuerpo: if cuerpo.is_empty() { html.clone() } else { cuerpo.clone() },
        estado: "borrador".to_string(),
        origen: origen.clone(),
        secuencia,
        paso,
        adjuntos: refs_json.clone(),
        error: String::new(),
        message_id: String::new(),
        creado: existente.as_ref().map(|r| map_str(r, "creado")).unwrap_or_else(now_iso),
        enviado_at: String::new(),
    };
    if existente.is_some() {
        update_email(conn, &id, &[
            ("para", record.para.clone()),
            ("cc", record.cc.clone()),
            ("contacto", record.contacto.clone()),
            ("cuenta", record.cuenta.clone()),
            ("account_id", record.account_id.clone()),
            ("asunto", record.asunto.clone()),
            ("cuerpo", record.cuerpo.clone()),
            ("origen", record.origen.clone()),
            ("secuencia", record.secuencia.clone()),
            ("paso", record.paso.clone()),
            ("adjuntos", record.adjuntos.clone()),
            ("estado", "borrador".to_string()),
            ("error", String::new()),
            ("message_id", String::new()),
            ("enviado_at", String::new()),
        ])?;
    } else {
        insert_email(conn, &record)?;
    }

    if let Some(reservado) = destinos.iter().find(|d| es_correo_no_entregable(d)) {
        let msg = format!("Ese contacto es de demostración y su correo ({reservado}) no existe: escribe una dirección real para enviar.");
        update_email(conn, &id, &[("estado", "error".to_string()), ("error", msg.clone())])?;
        return Err(AppError::bad(msg));
    }
    let cap = setting_num(&s, "daily_cap");
    if emails_sent_today(conn) as f64 >= cap {
        let msg = format!("Límite diario de correos alcanzado ({cap}). Súbelo en Ajustes → Envío y cuotas.");
        update_email(conn, &id, &[("estado", "error".to_string()), ("error", msg.clone())])?;
        return Err(AppError::bad(msg));
    }
    let raw = raw_settings(conn);
    let email_from = setting_str(&s, "email_from");
    let email_pass = raw.get("email_pass").map(String::as_str).unwrap_or("");
    if email_from.is_empty() || email_pass.trim().is_empty() {
        let msg = "El correo saliente no está configurado. Carga el correo y la contraseña de aplicación en Ajustes → Correo.".to_string();
        update_email(conn, &id, &[("estado", "error".to_string()), ("error", msg.clone())])?;
        return Err(AppError::bad(msg));
    }

    let host = setting_str(&s, "email_host");
    let port = {
        let p = setting_num(&s, "email_port");
        if p <= 0.0 || p > 65535.0 { 465u16 } else { p as u16 }
    };
    let user = {
        let value = setting_str(&s, "email_user");
        if value.is_empty() { email_from.clone() } else { value }
    };
    let from_name = [
        setting_str(&s, "email_from_name"),
        setting_str(&s, "sender_name"),
        setting_str(&s, "brand_name"),
    ]
    .into_iter()
    .find(|v| !v.trim().is_empty())
    .unwrap_or_default();
    let reply_to = {
        let value = setting_str(&s, "email_reply_to");
        if value.is_empty() { email_from.clone() } else { value }
    };
    let opts = SendOptions {
        host: if host.is_empty() { "smtp.gmail.com".to_string() } else { host },
        port,
        secure: None,
        user,
        pass: email_pass.to_string(),
        from: email_from.clone(),
        from_name,
        to: record.para.clone(),
        cc: record.cc.clone(),
        reply_to,
        subject: record.asunto.clone(),
        text: record.cuerpo.clone(),
        html: Some(html.clone()),
        attachments: parts.clone(),
    };
    let adjuntos_json = record.adjuntos.clone();
    Ok(PreparedSend {
        id,
        opts,
        adjuntos_json,
        parts_count: parts.len(),
        email_from,
    })
}

pub async fn enviar_correo(state: &AppState, payload: &Value) -> AppResult<Value> {
    let prepared = state.db.with_conn_app(|conn| prepare_send(conn, &state.config.files_dir, payload))?;
    match smtp::send_mail(&prepared.opts).await {
        Ok(result) => state.db.with_conn_app(|conn| {
            update_email(conn, &prepared.id, &[
                ("estado", "enviado".to_string()),
                ("enviado_at", now_iso()),
                ("message_id", result.message_id.clone()),
                ("error", String::new()),
                ("adjuntos", prepared.adjuntos_json.clone()),
            ])?;
            let row = email_row(conn, &prepared.id)?.ok_or_else(|| AppError::internal("Correo no encontrado tras enviar"))?;
            let aviso = format!(
                "Correo enviado desde {}{}",
                prepared.email_from,
                if prepared.parts_count > 0 { format!(" con {} adjunto(s).", prepared.parts_count) } else { ".".to_string() }
            );
            Ok(json!({
                "ok": true,
                "id": prepared.id,
                "enviado": true,
                "simulado": false,
                "message_id": result.message_id,
                "destinatarios": result.destinatarios,
                "adjuntos": prepared.parts_count,
                "correo": email_view(&row),
                "aviso": aviso
            }))
        }),
        Err(message) => {
            let error = error_for_message(message.clone());
            let _ = state.db.with_conn_app(|conn| {
                update_email(conn, &prepared.id, &[("estado", "error".to_string()), ("error", message.clone())])?;
                Ok(())
            });
            Err(error)
        }
    }
}

pub async fn email_send(state: &AppState, payload: &Value) -> AppResult<Value> {
    enviar_correo(state, payload).await
}

pub async fn email_test(state: &AppState, payload: &Value) -> AppResult<Value> {
    let p = payload;
    let s = state.db.with_conn_app(|conn| Ok(public_settings(conn)))?;
    let source = first_truthy_raw(p, &["to", "para"]);
    let source = if source.is_empty() { setting_str(&s, "email_from") } else { source };
    let to = smtp::emails_of(&source).into_iter().next().unwrap_or_default();
    if !smtp::is_email(&to) {
        return Err(AppError::bad("Indica un correo de destino válido para la prueba."));
    }
    let email_from = setting_str(&s, "email_from");
    if email_from.is_empty() {
        return Err(AppError::bad("Primero guarda el correo del remitente."));
    }
    let raw = state.db.with_conn_app(|conn| Ok(raw_settings(conn)))?;
    let email_pass = raw.get("email_pass").map(String::as_str).unwrap_or("").to_string();
    if email_pass.trim().is_empty() {
        return Err(AppError::bad("Primero guarda la contraseña de aplicación de Gmail."));
    }
    let brand = setting_str(&s, "brand_name");
    let brand_display = if brand.is_empty() { "Fundaserinco CRM".to_string() } else { brand.clone() };
    let brand_body = if brand.is_empty() { "el CRM".to_string() } else { brand.clone() };
    let id = next_email_id();
    let asunto = format!("Prueba de correo · {brand_display}");
    let host = setting_str(&s, "email_host");
    let port = {
        let p = setting_num(&s, "email_port");
        if p <= 0.0 || p > 65535.0 { 465.0 } else { p }
    };
    let host_show = if host.is_empty() { "smtp.gmail.com".to_string() } else { host.clone() };
    let port_show = if port.fract() == 0.0 { format!("{}", port as i64) } else { format!("{port}") };
    let cuerpo = format!(
        "Hola,\n\nEste correo confirma que {brand_body} ya puede enviar correos desde {email_from}.\n\nServidor: {host_show}:{port_show}\nEnviado: {}\n\n— Fundaserinco CRM",
        now_iso()
    );
    let record = EmailRecord {
        id: id.clone(),
        para: to.clone(),
        cc: String::new(),
        contacto: "Prueba".to_string(),
        cuenta: String::new(),
        account_id: String::new(),
        asunto: asunto.clone(),
        cuerpo: cuerpo.clone(),
        estado: "borrador".to_string(),
        origen: "prueba".to_string(),
        secuencia: "Prueba".to_string(),
        paso: String::new(),
        adjuntos: "[]".to_string(),
        error: String::new(),
        message_id: String::new(),
        creado: now_iso(),
        enviado_at: String::new(),
    };
    state.db.with_conn_app(|conn| insert_email(conn, &record))?;
    let from_name = [
        setting_str(&s, "email_from_name"),
        setting_str(&s, "sender_name"),
        setting_str(&s, "brand_name"),
    ]
    .into_iter()
    .find(|v| !v.trim().is_empty())
    .unwrap_or_default();
    let reply_to = {
        let value = setting_str(&s, "email_reply_to");
        if value.is_empty() { email_from.clone() } else { value }
    };
    let user = {
        let value = setting_str(&s, "email_user");
        if value.is_empty() { email_from.clone() } else { value }
    };
    let opts = SendOptions {
        host: if host.is_empty() { "smtp.gmail.com".to_string() } else { host },
        port: port as u16,
        secure: None,
        user,
        pass: email_pass,
        from: email_from,
        from_name,
        to: to.clone(),
        cc: String::new(),
        reply_to,
        subject: asunto,
        text: cuerpo,
        html: None,
        attachments: Vec::new(),
    };
    match smtp::send_mail(&opts).await {
        Ok(result) => {
            let message_id = result.message_id.clone();
            state.db.with_conn_app(|conn| {
                update_email(conn, &id, &[
                    ("estado", "enviado".to_string()),
                    ("enviado_at", now_iso()),
                    ("message_id", message_id.clone()),
                    ("error", String::new()),
                ])
            })?;
            Ok(json!({
                "ok": true,
                "to": to,
                "message_id": result.message_id,
                "aviso": format!("Correo de prueba enviado a {to}.")
            }))
        }
        Err(message) => {
            let error = error_for_message(message.clone());
            let _ = state.db.with_conn_app(|conn| {
                update_email(conn, &id, &[("estado", "error".to_string()), ("error", message.clone())])?;
                Ok(())
            });
            Err(error)
        }
    }
}

pub async fn send_draft(state: &AppState, payload: &Value) -> AppResult<Value> {
    let id = match payload {
        Value::String(s) => s.clone(),
        _ => p_str(payload, "id"),
    };
    let row = state.db.with_conn_app(|conn| {
        let Some(row) = email_row(conn, &id)? else {
            return Err(AppError::bad("Correo no encontrado en la Bandeja IA"));
        };
        let estado = map_str(&row, "estado");
        if !["borrador", "aprobado", "error"].contains(&estado.as_str()) {
            return Err(AppError::bad("Ese correo ya se envió o se descartó"));
        }
        Ok(row)
    })?;
    let obj = if payload.is_object() { Some(payload) } else { None };
    let payload_para = obj.map(|p| p_str(p, "para")).unwrap_or_default();
    let para = {
        let list = smtp::emails_of(&payload_para).join(", ");
        if list.is_empty() { map_str(&row, "para") } else { list }
    };
    let payload_asunto = obj.map(|p| text_js(p.get("asunto"), 200)).unwrap_or_default();
    let asunto = if payload_asunto.is_empty() { map_str(&row, "asunto") } else { payload_asunto };
    let cuerpo = match obj.and_then(|p| if p_has(p, "cuerpo") { Some(js_string_value(p.get("cuerpo"))) } else { None }) {
        Some(value) => value,
        None => map_str(&row, "cuerpo"),
    };
    let args = json!({
        "id": map_str(&row, "id"),
        "para": para,
        "cc": map_str(&row, "cc"),
        "asunto": asunto,
        "cuerpo": cuerpo,
        "contacto": map_str(&row, "contacto"),
        "cuenta": map_str(&row, "cuenta"),
        "accountId": map_str(&row, "account_id"),
        "origen": map_str(&row, "origen"),
        "secuencia": map_str(&row, "secuencia"),
        "paso": map_str(&row, "paso")
    });
    let res = enviar_correo(state, &args).await?;
    Ok(json!({
        "ok": true,
        "id": res.get("id").cloned().unwrap_or(Value::Null),
        "correo": res.get("correo").cloned().unwrap_or(Value::Null),
        "simulated": false,
        "aviso": res.get("aviso").cloned().unwrap_or(Value::Null)
    }))
}

pub async fn process_email_queue(state: &AppState) -> AppResult<Value> {
    let s = state.db.with_conn_app(|conn| Ok(public_settings(conn)))?;
    let batch = {
        let raw = setting_num(&s, "batch_size");
        let n = if raw == 0.0 { 20.0 } else { raw };
        n.max(1.0).min(20.0) as i64
    };
    let ids = state.db.with_conn_app(|conn| {
        let mut stmt = conn.prepare("SELECT id FROM emails WHERE estado = 'aprobado' ORDER BY creado LIMIT ?")?;
        let rows = stmt.query_map([batch], |r| r.get::<_, String>(0))?;
        Ok(rows.filter_map(Result::ok).collect::<Vec<_>>())
    })?;
    let mut processed = 0i64;
    let mut sent = 0i64;
    let simulated = 0i64;
    let mut errors = 0i64;
    let mut detalle: Vec<Value> = Vec::new();
    let cap = setting_num(&s, "daily_cap");
    for id in ids {
        processed += 1;
        match send_draft(state, &json!({ "id": id })).await {
            Ok(res) => {
                sent += 1;
                let estado = res.get("correo").and_then(|c| c.get("estado")).and_then(Value::as_str).unwrap_or("").to_string();
                detalle.push(json!({ "id": id, "estado": estado, "error": "" }));
            }
            Err(err) => {
                errors += 1;
                detalle.push(json!({ "id": id, "estado": "error", "error": err.message }));
            }
        }
        let used = state.db.with_conn_app(|conn| Ok(emails_sent_today(conn)))?;
        if used as f64 >= cap {
            break;
        }
    }
    Ok(json!({
        "processed": processed,
        "sent": sent,
        "simulated": simulated,
        "errors": errors,
        "detalle": detalle
    }))
}

const TEMPLATE_SEEDS: [(&str, &str, &str, &str, &str, &str); 3] = [
    (
        "bienvenida",
        "Bienvenida al cliente",
        "Bienvenido a {{marca}}",
        "Welcome to {{marca}}",
        "Hola {{contacto}},\n\nTe damos la bienvenida a {{marca}}. Tu cuenta {{cliente}} quedó registrada y tu asesor es {{asesor}}.\n\nQuedamos atentos a tus pedidos personalizados.\n\n{{marca}}",
        "Hi {{contacto}},\n\nWelcome to {{marca}}. Your account {{cliente}} is registered and your advisor is {{asesor}}.\n\nWe are ready for your custom orders.\n\n{{marca}}",
    ),
    (
        "prospecto_asignado",
        "Asignación de prospecto",
        "Te asignaron el prospecto {{cliente}}",
        "A prospect was assigned to you: {{cliente}}",
        "Hola {{asesor}},\n\nSe te asignó el prospecto {{cliente}}.\nSiguiente acción: {{accion}}\n\n{{marca}}",
        "Hi {{asesor}},\n\nThe prospect {{cliente}} was assigned to you.\nNext action: {{accion}}\n\n{{marca}}",
    ),
    (
        "cartera_asignada",
        "Cartera asignada al comercial",
        "Te asignaron {{total}} clientes a tu cartera",
        "{{total}} clients were assigned to your portfolio",
        "Hola {{asesor}},\n\nSe te asignaron {{total}} clientes nuevos a tu cartera: {{clientes}}.\n\n{{marca}}",
        "Hi {{asesor}},\n\n{{total}} new clients were added to your portfolio: {{clientes}}.\n\n{{marca}}",
    ),
];

fn seed_templates(conn: &Connection) -> AppResult<()> {
    for (key, nombre, asunto_es, asunto_en, cuerpo_es, cuerpo_en) in TEMPLATE_SEEDS {
        conn.execute(
            "INSERT INTO email_templates (key, nombre, asunto_es, asunto_en, cuerpo_es, cuerpo_en, activo, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?) ON CONFLICT(key) DO NOTHING",
            rusqlite::params![key, nombre, asunto_es, asunto_en, cuerpo_es, cuerpo_en, now_iso()],
        )?;
    }
    Ok(())
}

fn email_ready(conn: &Connection) -> bool {
    let raw = raw_settings(conn);
    let from = raw.get("email_from").map(|v| v.trim()).unwrap_or("");
    let pass = raw.get("email_pass").map(|v| v.trim()).unwrap_or("");
    !from.is_empty() && !pass.is_empty()
}

fn events_list(conn: &Connection, limit: i64) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM email_events ORDER BY ts DESC LIMIT ?")?;
    let rows: Vec<RowMap> = stmt.query_map([limit], row_to_map)?.filter_map(Result::ok).collect();
    Ok(rows.into_iter().map(|row| Value::Object(row.into_iter().collect())).collect())
}

fn list_templates(conn: &Connection) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM email_templates ORDER BY nombre")?;
    let rows: Vec<RowMap> = stmt.query_map([], row_to_map)?.filter_map(Result::ok).collect();
    Ok(rows
        .iter()
        .map(|r| {
            json!({
                "key": map_str(r, "key"),
                "nombre": map_str(r, "nombre"),
                "asunto_es": map_str(r, "asunto_es"),
                "asunto_en": map_str(r, "asunto_en"),
                "cuerpo_es": map_str(r, "cuerpo_es"),
                "cuerpo_en": map_str(r, "cuerpo_en"),
                "activo": r.get("activo").and_then(Value::as_i64).unwrap_or(0) != 0,
                "updated_at": map_str(r, "updated_at")
            })
        })
        .collect())
}

pub fn email_templates_data(conn: &Connection) -> AppResult<Value> {
    seed_templates(conn)?;
    Ok(json!({
        "templates": list_templates(conn)?,
        "ready": email_ready(conn),
        "events": events_list(conn, 50)?
    }))
}

pub fn save_email_template(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let p = payload;
    let key = p_str(p, "key").trim().to_string();
    let Some(row) = conn.query_row("SELECT key, nombre FROM email_templates WHERE key = ?", [&key], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1).unwrap_or_default()))).optional()? else {
        return Err(AppError::bad("Plantilla no encontrada"));
    };
    let nombre = {
        let v = js_string_value(p.get("nombre"));
        if v.is_empty() { if row.1.is_empty() { key.clone() } else { row.1 } } else { v }
    };
    let activo = if matches!(p.get("activo"), Some(Value::Bool(false))) { 0 } else { 1 };
    conn.execute(
        "UPDATE email_templates SET nombre = ?, asunto_es = ?, asunto_en = ?, cuerpo_es = ?, cuerpo_en = ?, activo = ?, updated_at = ? WHERE key = ?",
        rusqlite::params![
            nombre,
            js_string_value(p.get("asunto_es")),
            js_string_value(p.get("asunto_en")),
            js_string_value(p.get("cuerpo_es")),
            js_string_value(p.get("cuerpo_en")),
            activo,
            now_iso(),
            key
        ],
    )?;
    log_audit(conn, actor, "editar", "plantilla", &key, "");
    Ok(json!({ "ok": true, "templates": list_templates(conn)? }))
}

pub fn email_events_data(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let raw = num_value(payload.get("limit"));
    let limit = if raw == 0.0 { 100.0 } else { raw };
    let limit = limit.min(300.0).max(0.0) as i64;
    Ok(json!({ "events": events_list(conn, limit)? }))
}
