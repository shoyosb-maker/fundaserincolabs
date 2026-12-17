use std::sync::OnceLock;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, Row, types::ValueRef};
use serde::Serialize;
use serde_json::{Map, Value};

use crate::auth::{hash_password, verify_password};

pub const ALL_KEYS: [&str; 25] = [
    "dashboard", "pipeline", "clients", "account", "agenda", "sala", "projects", "library", "demos",
    "quotes", "inbox", "chats", "automations", "analytics", "reports", "imports", "ia", "integrations",
    "settings", "edit", "assign", "ai", "email", "delete", "data",
];

const THEME_COLOR_KEYS: [&str; 12] = [
    "acento", "acento2", "acento3", "esfera", "riel", "fondo", "tarjeta", "texto", "chatSurface",
    "chatOutgoing", "chatIncoming", "fondoModo",
];
const THEME_FONTS: [&str; 8] = [
    "instrument", "inter", "dmsans", "sora", "manrope", "plex", "grotesk", "system",
];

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
    Invalid,
    Expired(String),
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

pub fn parse_permissions(raw: &str) -> Map<String, Value> {
    let mut out = Map::new();
    let Ok(value) = serde_json::from_str::<Value>(raw) else {
        return out;
    };
    let Some(obj) = value.as_object() else {
        return out;
    };
    for key in ALL_KEYS {
        if obj.get(key).and_then(Value::as_bool) == Some(true) {
            out.insert(key.to_string(), Value::Bool(true));
        }
    }
    out
}

fn parse_theme(raw: &str) -> Value {
    let parsed: Value = match serde_json::from_str(raw) {
        Ok(v) => v,
        Err(_) => return Value::Object(Map::new()),
    };
    let Some(input) = parsed.as_object() else {
        return Value::Object(Map::new());
    };
    let mut out = Map::new();
    for key in THEME_COLOR_KEYS {
        if key == "fondoModo" {
            continue;
        }
        if let Some(s) = input.get(key).and_then(Value::as_str) {
            let v = s.trim();
            if v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit()) {
                out.insert(key.to_string(), Value::String(v.to_uppercase()));
            }
        }
    }
    if let Some(font) = input.get("tipografia").and_then(Value::as_str) {
        let normalized = font.trim().to_lowercase();
        let valid = THEME_FONTS.contains(&normalized.as_str()) || matches!(font, "Instrument Sans" | "DM Sans" | "IBM Plex Sans" | "Space Grotesk");
        if valid {
            out.insert("tipografia".to_string(), Value::String(font.to_string()));
        }
    }
    if let Some(radio) = input.get("radio").and_then(Value::as_f64) {
        let clamped = radio.clamp(0.0, 28.0).round() as i64;
        out.insert("radio".to_string(), Value::from(clamped));
    }
    if let Some(modo) = input.get("fondoModo").and_then(Value::as_str) {
        if ["video", "imagen", "ninguno"].contains(&modo) {
            out.insert("fondoModo".to_string(), Value::String(modo.to_string()));
        }
    }
    Value::Object(out)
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
        format!("/api/avatars/{}?v={}", row.id, row.actualizado)
    };
    let tema = if row.tema_raw.is_empty() { Value::Object(Map::new()) } else { parse_theme(&row.tema_raw) };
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
        return Ok(AuthOutcome::Invalid);
    };
    if !verify_password(&row.password_hash, password) {
        return Ok(AuthOutcome::Invalid);
    }
    if !row.activo {
        return Ok(AuthOutcome::Invalid);
    }
    if row.rol == "invitado" && acceso_vencido(&row) {
        return Ok(AuthOutcome::Expired(
            "Tu acceso a la sala terminó. Pide al anfitrión que te invite de nuevo.".to_string(),
        ));
    }
    Ok(AuthOutcome::Success(row))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permissions_only_known_true_keys() {
        let out = parse_permissions(r#"{"clients":true,"edit":true,"delete":false,"foo":true}"#);
        assert_eq!(out.get("clients").and_then(Value::as_bool), Some(true));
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
