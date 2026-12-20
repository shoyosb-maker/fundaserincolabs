use std::sync::OnceLock;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, Row, types::ValueRef};
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::auth::{hash_password, verify_password};

pub const ALL_KEYS: [&str; 28] = [
    "dashboard", "pipeline", "clients", "account", "agenda", "sala", "projects", "marketing", "legal", "library", "demos", "characters",
    "quotes", "inbox", "chats", "automations", "analytics", "reports", "imports", "ia", "integrations",
    "settings", "edit", "assign", "ai", "email", "delete", "data",
];

pub(crate) const THEME_COLOR_KEYS: [&str; 11] = [
    "acento", "acento2", "acento3", "esfera", "riel", "fondo", "tarjeta", "texto", "chatSurface",
    "chatOutgoing", "chatIncoming",
];
pub(crate) const THEME_FONTS: [&str; 8] = [
    "instrument", "inter", "dmsans", "sora", "manrope", "plex", "grotesk", "system",
];
const FONDO_MODOS: [&str; 3] = ["video", "imagen", "ninguno"];

#[derive(Debug, Clone)]
pub struct UserRecord {
    pub id: String,
    pub usuario: String,
    pub nombre: String,
    pub rol: String,
    pub password_hash: String,
    pub activo: bool,
    pub permisos_raw: String,
    pub debe_cambiar: bool,
    pub tema_raw: String,
    pub avatar_raw: String,
    pub creado: String,
    pub actualizado: String,
    pub ultimo_acceso: String,
    pub email: String,
    pub acceso_hasta: String,
    pub reunion_id: String,
    pub pass_temporal: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PublicUser {
    pub id: String,
    pub usuario: String,
    pub nombre: String,
    pub email: String,
    pub rol: String,
    #[serde(rename = "rolLabel")]
    pub rol_label: String,
    #[serde(rename = "super")]
    pub is_super: bool,
    pub invitado: bool,
    #[serde(rename = "reunionId")]
    pub reunion_id: String,
    pub acceso_hasta: String,
    #[serde(rename = "accesoVencido")]
    pub acceso_vencido: bool,
    pub activo: bool,
    pub permisos: Map<String, Value>,
    pub debe_cambiar: bool,
    pub temporal: bool,
    pub tema: Value,
    pub creado: String,
    pub actualizado: String,
    pub ultimo_acceso: String,
    pub avatar: String,
}

pub enum AuthOutcome {
    Success(UserRecord),
    Invalid { motivo: &'static str, user: Option<UserRecord> },
    Expired { message: String, user: Option<UserRecord> },
}

fn column_index(row: &Row<'_>, name: &str) -> Option<usize> {
    row.as_ref().column_names().iter().position(|c| c.eq_ignore_ascii_case(name))
}

fn text_col(row: &Row<'_>, name: &str) -> String {
    let Some(idx) = column_index(row, name) else {
        return String::new();
    };
    match row.get_ref(idx) {
        Ok(ValueRef::Null) | Err(_) => String::new(),
        Ok(ValueRef::Integer(v)) => v.to_string(),
        Ok(ValueRef::Real(v)) => v.to_string(),
        Ok(ValueRef::Text(bytes)) => String::from_utf8_lossy(bytes).into_owned(),
        Ok(ValueRef::Blob(bytes)) => String::from_utf8_lossy(bytes).into_owned(),
    }
}

fn int_col(row: &Row<'_>, name: &str) -> i64 {
    let Some(idx) = column_index(row, name) else {
        return 0;
    };
    match row.get_ref(idx) {
        Ok(ValueRef::Integer(v)) => v,
        Ok(ValueRef::Real(v)) => v as i64,
        Ok(ValueRef::Text(bytes)) => String::from_utf8_lossy(bytes).trim().parse().unwrap_or(0),
        _ => 0,
    }
}

pub fn user_from_row(row: &Row<'_>) -> rusqlite::Result<UserRecord> {
    Ok(UserRecord {
        id: text_col(row, "id"),
        usuario: text_col(row, "usuario"),
        nombre: text_col(row, "nombre"),
        rol: text_col(row, "rol"),
        password_hash: text_col(row, "password_hash"),
        activo: int_col(row, "activo") != 0,
        permisos_raw: text_col(row, "permisos"),
        debe_cambiar: int_col(row, "debe_cambiar") != 0,
        tema_raw: text_col(row, "tema"),
        avatar_raw: text_col(row, "avatar"),
        creado: text_col(row, "creado"),
        actualizado: text_col(row, "actualizado"),
        ultimo_acceso: text_col(row, "ultimo_acceso"),
        email: text_col(row, "email"),
        acceso_hasta: text_col(row, "acceso_hasta"),
        reunion_id: text_col(row, "reunion_id"),
        pass_temporal: text_col(row, "pass_temporal"),
    })
}

pub fn find_by_id(conn: &Connection, id: &str) -> rusqlite::Result<Option<UserRecord>> {
    let mut stmt = conn.prepare("SELECT * FROM users WHERE id = ?")?;
    let mut rows = stmt.query_map([id], user_from_row)?;
    Ok(rows.next().transpose()?)
}

pub fn find_by_username(conn: &Connection, usuario: &str) -> rusqlite::Result<Option<UserRecord>> {
    let normalized = usuario.trim().to_lowercase();
    let mut stmt = conn.prepare("SELECT * FROM users WHERE usuario = ? COLLATE NOCASE")?;
    let mut rows = stmt.query_map([normalized], user_from_row)?;
    Ok(rows.next().transpose()?)
}

pub fn touch_last_access(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    conn.execute("UPDATE users SET ultimo_acceso = ? WHERE id = ?", rusqlite::params![now, id])?;
    Ok(())
}

pub fn role_label(key: &str) -> &'static str {
    match key {
        "super" => "Super usuario",
        "admin" => "Administrador",
        "gerente" => "Gerente comercial",
        "ventas" => "Ventas",
        "marketing" => "Marketing y Diseño",
        "legal" => "Jurídico",
        "operaciones" => "Operaciones",
        "lectura" => "Solo lectura",
        "invitado" => "Invitado de una reunión",
        _ => "Personalizado",
    }
}

pub fn list_users(conn: &Connection) -> rusqlite::Result<Vec<PublicUser>> {
    let mut stmt = conn.prepare(
        "SELECT * FROM users WHERE rol <> 'invitado' ORDER BY rol = 'super' DESC, nombre COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], user_from_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(to_public(&row?));
    }
    Ok(out)
}

pub fn has_perm(user: &PublicUser, key: &str) -> bool {
    if user.is_super {
        return true;
    }
    user.permisos.get(key).and_then(Value::as_bool).unwrap_or(false)
}

pub fn can_access_all(user: &PublicUser, keys: &[&str]) -> bool {
    keys.iter().all(|key| has_perm(user, key))
}

pub fn can_access_any(user: &PublicUser, keys: &[&str]) -> bool {
    keys.iter().any(|key| has_perm(user, key))
}

pub fn permissions_object_all() -> Map<String, Value> {
    let mut out = Map::new();
    for key in ALL_KEYS {
        out.insert(key.to_string(), Value::Bool(true));
    }
    out
}

fn permissions_from_value(value: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    match value {
        Value::Array(items) => {
            for key in ALL_KEYS {
                if items.iter().any(|item| matches!(item, Value::String(s) if s == key)) {
                    out.insert(key.to_string(), Value::Bool(true));
                }
            }
        }
        Value::Object(obj) => {
            for key in ALL_KEYS {
                if obj.get(key).and_then(Value::as_bool) == Some(true) {
                    out.insert(key.to_string(), Value::Bool(true));
                }
            }
        }
        _ => {}
    }
    out
}

pub fn parse_permissions(raw: &str) -> Map<String, Value> {
    let parsed = serde_json::from_str::<Value>(if raw.is_empty() { "{}" } else { raw }).unwrap_or(Value::Null);
    permissions_from_value(&parsed)
}

pub fn parse_permissions_payload(value: Option<&Value>) -> Map<String, Value> {
    let Some(value) = value else {
        return Map::new();
    };
    match value {
        Value::String(s) => parse_permissions(s),
        other => permissions_from_value(other),
    }
}

pub(crate) fn js_truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    }
}

pub(crate) fn js_to_string(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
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
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(items)) => items.iter().map(|i| if matches!(i, Value::Null) { String::new() } else { js_to_string(Some(i)) }).collect::<Vec<_>>().join(","),
        Some(Value::Object(_)) => "[object Object]".to_string(),
    }
}

fn js_number(value: &Value) -> f64 {
    match value {
        Value::Null => 0.0,
        Value::Bool(b) => if *b { 1.0 } else { 0.0 },
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() { 0.0 } else { t.parse::<f64>().unwrap_or(f64::NAN) }
        }
        Value::Array(items) => {
            if items.is_empty() { 0.0 }
            else if items.len() == 1 { js_number(&items[0]) }
            else { f64::NAN }
        }
        Value::Object(_) => f64::NAN,
    }
}

fn hex_color(value: Option<&Value>) -> String {
    let raw = js_to_string(value);
    let v = raw.trim();
    let bytes = v.as_bytes();
    if bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|b| b.is_ascii_hexdigit()) {
        v.to_ascii_uppercase()
    } else {
        String::new()
    }
}

pub(crate) fn normalize_theme(input: Option<&Value>, base: &Map<String, Value>) -> Map<String, Value> {
    let mut out = base.clone();
    let Some(obj) = input.and_then(Value::as_object) else {
        return out;
    };
    for key in THEME_COLOR_KEYS {
        let color = hex_color(obj.get(key));
        if !color.is_empty() {
            out.insert(key.to_string(), Value::String(color));
        }
    }
    let font_raw = if js_truthy(obj.get("tipografia")) { js_to_string(obj.get("tipografia")) } else { String::new() };
    if THEME_FONTS.contains(&font_raw.as_str()) {
        out.insert("tipografia".to_string(), Value::String(font_raw));
    }
    if let Some(radio_value) = obj.get("radio") {
        let radio = js_number(radio_value);
        if radio.is_finite() {
            let rounded = (radio + 0.5).floor();
            let clamped = rounded.min(28.0).max(0.0);
            let stored = if clamped == 0.0 { 0 } else { clamped as i64 };
            out.insert("radio".to_string(), Value::from(stored));
        }
    }
    let modo_raw = if js_truthy(obj.get("fondoModo")) { js_to_string(obj.get("fondoModo")) } else { String::new() };
    if FONDO_MODOS.contains(&modo_raw.as_str()) {
        out.insert("fondoModo".to_string(), Value::String(modo_raw));
    }
    out
}

pub(crate) fn parse_theme(raw: &str) -> Value {
    if raw.is_empty() {
        return Value::Object(Map::new());
    }
    let parsed: Value = match serde_json::from_str(raw) {
        Ok(v) => v,
        Err(_) => return Value::Object(Map::new()),
    };
    if !(parsed.is_object() || parsed.is_array()) {
        return Value::Object(Map::new());
    }
    Value::Object(normalize_theme(Some(&parsed), &Map::new()))
}

pub(crate) fn theme_default() -> Value {
    json!({
        "acento": "#91CDFF",
        "acento2": "#FFB598",
        "acento3": "#87CEFF",
        "esfera": "#BFE4FF",
        "riel": "#0F1019",
        "fondo": "#0B0E15",
        "tarjeta": "#151A24",
        "chatSurface": "#42494F",
        "chatOutgoing": "#2456D6",
        "chatIncoming": "#E1E5EA",
        "tipografia": "instrument",
        "radio": 18,
        "fondoModo": "imagen"
    })
}

fn encode_uri_component(value: &str) -> String {
    let mut out = String::new();
    for b in value.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => out.push(*b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn initials_of(name: &str) -> String {
    let parts: Vec<&str> = name.split_whitespace().filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return "LG".to_string();
    }
    if parts.len() == 1 {
        return parts[0].chars().take(2).collect::<String>().to_uppercase();
    }
    let first = parts[0].chars().next().unwrap_or('L');
    let last = parts[parts.len() - 1].chars().next().unwrap_or('G');
    format!("{first}{last}").to_uppercase()
}

pub fn acceso_vencido(row: &UserRecord) -> bool {
    if row.rol != "invitado" {
        return false;
    }
    let Ok(fin) = DateTime::parse_from_rfc3339(row.acceso_hasta.trim()) else {
        return false;
    };
    Utc::now().timestamp_millis() > fin.timestamp_millis()
}

pub fn to_public(row: &UserRecord) -> PublicUser {
    let super_user = row.rol == "super";
    let invitado = row.rol == "invitado";
    let permisos = if super_user { permissions_object_all() } else { parse_permissions(&row.permisos_raw) };
    let avatar = if row.avatar_raw.is_empty() {
        initials_of(&row.nombre)
    } else {
        format!("/api/avatars/{}?v={}", encode_uri_component(&row.id), encode_uri_component(&row.actualizado))
    };
    let tema = parse_theme(&row.tema_raw);
    PublicUser {
        id: row.id.clone(),
        usuario: row.usuario.clone(),
        nombre: row.nombre.clone(),
        email: row.email.clone(),
        rol: row.rol.clone(),
        rol_label: role_label(&row.rol).to_string(),
        is_super: super_user,
        invitado,
        reunion_id: row.reunion_id.clone(),
        acceso_hasta: row.acceso_hasta.clone(),
        acceso_vencido: if invitado { acceso_vencido(row) } else { false },
        activo: row.activo,
        permisos,
        debe_cambiar: row.debe_cambiar,
        temporal: !row.pass_temporal.is_empty() && row.debe_cambiar,
        tema,
        creado: row.creado.clone(),
        actualizado: row.actualizado.clone(),
        ultimo_acceso: row.ultimo_acceso.clone(),
        avatar,
    }
}

fn dummy_hash() -> &'static str {
    static DUMMY: OnceLock<String> = OnceLock::new();
    DUMMY.get_or_init(|| hash_password("fundaserinco-timing"))
}

pub fn authenticate(conn: &Connection, usuario: &str, password: &str) -> rusqlite::Result<AuthOutcome> {
    let Some(row) = find_by_username(conn, usuario)? else {
        let _ = verify_password(dummy_hash(), password);
        return Ok(AuthOutcome::Invalid { motivo: "usuario_no_existe", user: None });
    };
    if !verify_password(&row.password_hash, password) {
        return Ok(AuthOutcome::Invalid { motivo: "clave_incorrecta", user: Some(row) });
    }
    if !row.activo {
        return Ok(AuthOutcome::Invalid { motivo: "inactivo", user: Some(row) });
    }
    if row.rol == "invitado" && acceso_vencido(&row) {
        return Ok(AuthOutcome::Expired {
            message: "Tu acceso a la sala terminó. Pide al anfitrión que te invite de nuevo.".to_string(),
            user: Some(row),
        });
    }
    Ok(AuthOutcome::Success(row))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permissions_only_known_true_keys() {
        let out = parse_permissions(r#"{"clients":true,"characters":true,"edit":true,"delete":false,"foo":true}"#);
        assert_eq!(out.get("clients").and_then(Value::as_bool), Some(true));
        assert_eq!(out.get("characters").and_then(Value::as_bool), Some(true));
        assert_eq!(out.get("edit").and_then(Value::as_bool), Some(true));
        assert!(out.get("delete").is_none());
        assert!(out.get("foo").is_none());
    }

    #[test]
    fn initials_and_role_labels() {
        assert_eq!(initials_of("Ana Prueba"), "AP");
        assert_eq!(initials_of(""), "LG");
        assert_eq!(role_label("gerente"), "Gerente comercial");
        assert_eq!(role_label("x"), "Personalizado");
    }
}
