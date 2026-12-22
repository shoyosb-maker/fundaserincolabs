use std::fs;
use std::path::Path;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use aes_gcm::aead::Aead;
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use axum::http::StatusCode;
use base64::Engine as _;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use rand::{Rng, RngCore};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::auth::{hash_password, verify_password};
use crate::error::{AppError, AppResult};
use crate::settings::now_iso;
use crate::users::{
    ALL_KEYS, PublicUser, find_by_id, find_by_username, js_to_string, js_truthy, list_users, normalize_theme,
    parse_permissions, parse_permissions_payload, parse_theme, theme_default, to_public,
};
use crate::util::base36;

const MAX_AVATAR_BYTES: usize = 350 * 1024;

const SECTIONS: [(&str, &str, &str); 22] = [
    ("dashboard", "Centro de mando", "space_dashboard"),
    ("pipeline", "Pipeline", "view_kanban"),
    ("clients", "Clientes", "groups"),
    ("account", "Cuentas 360°", "domain"),
    ("agenda", "Agenda", "calendar_month"),
    ("sala", "Sala de reuniones", "videocam"),
    ("projects", "Proyectos", "workspaces"),
    ("marketing", "Marketing y Diseño", "campaign"),
    ("legal", "Jurídico", "gavel"),
    ("library", "Material de apoyo", "library_books"),
    ("demos", "Demos", "smart_display"),
    ("characters", "Ingenieros", "engineering"),
    ("quotes", "Cotizaciones", "receipt_long"),
    ("inbox", "Bandeja IA", "mark_email_unread"),
    ("chats", "Conversaciones", "forum"),
    ("automations", "Automatizaciones", "bolt"),
    ("analytics", "Ventas y alcances", "leaderboard"),
    ("reports", "Informes", "summarize"),
    ("imports", "Importar", "upload_file"),
    ("ia", "IA", "auto_awesome"),
    ("integrations", "Integraciones", "hub"),
    ("settings", "Ajustes", "settings"),
];

const ACTIONS: [(&str, &str, &str); 6] = [
    ("edit", "Crear y editar registros", "edit"),
    ("assign", "Asignar clientes y ver toda la cartera", "switch_account"),
    ("ai", "Usar el asistente de IA", "auto_awesome"),
    ("email", "Enviar correos", "mail"),
    ("delete", "Eliminar registros", "delete"),
    ("data", "Exportar, limpiar datos y cambiar modo", "database"),
];

const GERENTE_PERMISSIONS: [&str; 25] = [
    "dashboard", "pipeline", "clients", "account", "agenda", "sala", "projects", "marketing", "legal", "library", "demos", "characters",
    "quotes", "chats", "inbox", "analytics", "reports", "imports", "automations", "ia", "edit", "assign", "ai", "email", "delete",
];
const VENTAS_PERMISSIONS: [&str; 22] = [
    "dashboard", "pipeline", "clients", "account", "agenda", "sala", "projects", "library", "demos",
    "quotes", "chats", "inbox", "analytics", "reports", "imports", "automations", "ia", "edit", "assign", "ai", "email", "delete",
];
const MARKETING_PERMISSIONS: [&str; 1] = ["marketing"];
const LEGAL_PERMISSIONS: [&str; 1] = ["legal"];
const OPERACIONES_PERMISSIONS: [&str; 14] = [
    "dashboard", "clients", "agenda", "projects", "library", "demos", "quotes", "analytics",
    "reports", "imports", "automations", "ia", "edit", "delete",
];
const LECTURA_PERMISSIONS: [&str; 9] = [
    "dashboard", "pipeline", "account", "agenda", "projects", "library", "quotes", "analytics", "reports",
];
const INVITADO_PERMISSIONS: [&str; 1] = ["sala"];

struct RoleDef {
    key: &'static str,
    label: &'static str,
    description: &'static str,
    asignable: bool,
}

const ROLES: [RoleDef; 9] = [
    RoleDef { key: "super", label: "Super usuario", description: "Acceso total, incluida la gestión de usuarios.", asignable: true },
    RoleDef { key: "admin", label: "Administrador", description: "Todo el CRM salvo la gestión de usuarios.", asignable: true },
    RoleDef { key: "gerente", label: "Gerente comercial", description: "Administra toda la base de clientes: reparte cartera, ve todos los clientes, informes, importación y la sala de reuniones.", asignable: true },
    RoleDef { key: "ventas", label: "Ventas", description: "Mismas funciones que el Gerente comercial: toda la base de clientes, reparto de cartera, informes, importación, automatizaciones y sala de reuniones.", asignable: true },
    RoleDef { key: "marketing", label: "Marketing y Diseño", description: "Diseño y redes sociales: plan de trabajo, entregables, checklist y métricas. Solo accede a esta sección.", asignable: true },
    RoleDef { key: "legal", label: "Jurídico", description: "Contratos, pólizas y seguros, observaciones legales y asuntos jurídicos. Solo accede a esta sección.", asignable: true },
    RoleDef { key: "operaciones", label: "Operaciones", description: "Clientes, agenda, proyectos, material, cotizaciones, importación e informes.", asignable: true },
    RoleDef { key: "lectura", label: "Solo lectura", description: "Consulta de las pantallas principales, proyectos y material, sin cambios ni envíos.", asignable: true },
    RoleDef { key: "invitado", label: "Invitado de una reunión", description: "Cuenta temporal para un externo: solo entra a la sala de la reunión y caduca al terminarla.", asignable: false },
];

fn role_def(key: &str) -> Option<&'static RoleDef> {
    ROLES.iter().find(|r| r.key == key)
}

fn default_role_keys(key: &str) -> Vec<&'static str> {
    match key {
        "super" | "admin" => ALL_KEYS.to_vec(),
        "gerente" => GERENTE_PERMISSIONS.to_vec(),
        "ventas" => VENTAS_PERMISSIONS.to_vec(),
        "marketing" => MARKETING_PERMISSIONS.to_vec(),
        "legal" => LEGAL_PERMISSIONS.to_vec(),
        "operaciones" => OPERACIONES_PERMISSIONS.to_vec(),
        "lectura" => LECTURA_PERMISSIONS.to_vec(),
        "invitado" => INVITADO_PERMISSIONS.to_vec(),
        _ => Vec::new(),
    }
}

fn permissions_from_keys(keys: &[&str]) -> Map<String, Value> {
    let mut out = Map::new();
    for key in ALL_KEYS {
        if keys.contains(&key) {
            out.insert(key.to_string(), Value::Bool(true));
        }
    }
    out
}

fn bad(message: impl Into<String>) -> AppError {
    AppError::bad(message)
}

fn forbidden(message: impl Into<String>) -> AppError {
    AppError { status: StatusCode::FORBIDDEN, message: message.into() }
}

fn obj(payload: &Value) -> Option<&Map<String, Value>> {
    payload.as_object()
}

fn first_truthy<'a>(p: Option<&'a Map<String, Value>>, keys: &[&str]) -> Option<&'a Value> {
    let p = p?;
    for key in keys {
        if let Some(value) = p.get(*key) {
            if js_truthy(Some(value)) {
                return Some(value);
            }
        }
    }
    None
}

fn falsy_false_flag(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::Bool(false))) || matches!(value, Some(Value::String(s)) if s == "false")
}

fn role_known(value: Option<&Value>) -> Option<String> {
    let Some(Value::String(s)) = value else { return None };
    if role_def(s).is_some() { Some(s.clone()) } else { None }
}

struct RoleOverride {
    permissions_raw: String,
    updated_at: String,
    updated_by: String,
}

fn role_override(conn: &Connection, key: &str) -> Option<RoleOverride> {
    conn.query_row(
        "SELECT permisos, updated_at, updated_by FROM role_permissions WHERE role = ?",
        [key],
        |row| {
            Ok(RoleOverride {
                permissions_raw: row.get::<_, String>(0).unwrap_or_default(),
                updated_at: row.get::<_, String>(1).unwrap_or_default(),
                updated_by: row.get::<_, String>(2).unwrap_or_default(),
            })
        },
    )
    .optional()
    .ok()
    .flatten()
}

fn effective_role_permissions(conn: &Connection, key: &str) -> Map<String, Value> {
    if role_def(key).is_none() {
        return Map::new();
    }
    match role_override(conn, key) {
        Some(row) => parse_permissions(&row.permissions_raw),
        None => permissions_from_keys(&default_role_keys(key)),
    }
}

pub(crate) fn roles_catalog(conn: &Connection) -> Vec<Value> {
    ROLES
        .iter()
        .map(|role| {
            let override_row = role_override(conn, role.key);
            let usuarios: i64 = conn
                .query_row("SELECT COUNT(*) AS n FROM users WHERE rol = ?", [role.key], |row| row.get(0))
                .unwrap_or(0);
            let permisos = match &override_row {
                Some(row) => Value::Object(parse_permissions(&row.permissions_raw)),
                None => Value::Object(permissions_from_keys(&default_role_keys(role.key))),
            };
            let predeterminado = Value::Object(permissions_from_keys(&default_role_keys(role.key)));
            json!({
                "key": role.key,
                "label": role.label,
                "description": role.description,
                "asignable": role.asignable,
                "permisos": permisos,
                "predeterminado": predeterminado,
                "usuarios": usuarios,
                "personalizado": override_row.is_some(),
                "updated_at": override_row.as_ref().map(|r| r.updated_at.clone()).unwrap_or_default(),
                "updated_by": override_row.as_ref().map(|r| r.updated_by.clone()).unwrap_or_default()
            })
        })
        .collect()
}

pub fn users_data(conn: &Connection, actor: &PublicUser) -> AppResult<Value> {
    let list = list_users(conn)?;
    let total = list.len();
    let activos = list.iter().filter(|u| u.activo).count();
    let users_value = serde_json::to_value(&list).map_err(|e| AppError::internal(e.to_string()))?;
    let sections: Vec<Value> = SECTIONS.iter().map(|(k, l, i)| json!({ "key": k, "label": l, "icon": i })).collect();
    let actions: Vec<Value> = ACTIONS.iter().map(|(k, l, i)| json!({ "key": k, "label": l, "icon": i })).collect();
    Ok(json!({
        "ok": true,
        "me": actor.id,
        "users": users_value,
        "roles": roles_catalog(conn),
        "sections": sections,
        "actions": actions,
        "total": total,
        "activos": activos
    }))
}

/* ------------------------------------------------------------------ */
/* Contrasenas provisionales cifradas (AES-256-GCM)                    */
/* ------------------------------------------------------------------ */

static CLAVE_TEMPORALES: OnceLock<Vec<u8>> = OnceLock::new();

fn clave_temporales(db_path: &Path) -> &'static [u8] {
    CLAVE_TEMPORALES.get_or_init(|| {
        let dir = db_path.parent().unwrap_or_else(|| Path::new("."));
        let archivo = dir.join(".passkey");
        if let Ok(guardada) = fs::read(&archivo) {
            if guardada.len() == 32 {
                return guardada;
            }
        }
        let mut clave = vec![0u8; 32];
        rand::thread_rng().fill_bytes(&mut clave);
        if fs::write(&archivo, &clave).is_ok() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&archivo, fs::Permissions::from_mode(0o600));
            }
        }
        clave
    })
}

fn cifrar_provisional(db_path: &Path, texto: &str) -> String {
    let Ok(cipher) = Aes256Gcm::new_from_slice(clave_temporales(db_path)) else { return String::new() };
    let mut iv = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut iv);
    let Ok(mut combined) = cipher.encrypt(Nonce::from_slice(&iv), texto.as_bytes()) else { return String::new() };
    if combined.len() < 16 {
        return String::new();
    }
    let tag = combined.split_off(combined.len() - 16);
    format!("{}.{}.{}", URL_SAFE_NO_PAD.encode(iv), URL_SAFE_NO_PAD.encode(tag), URL_SAFE_NO_PAD.encode(combined))
}

fn descifrar_provisional(db_path: &Path, valor: &str) -> String {
    let parts: Vec<&str> = valor.split('.').collect();
    if parts.len() < 3 || parts[0].is_empty() || parts[1].is_empty() || parts[2].is_empty() {
        return String::new();
    }
    let Ok(cipher) = Aes256Gcm::new_from_slice(clave_temporales(db_path)) else { return String::new() };
    let (Ok(iv), Ok(tag), Ok(datos)) = (
        URL_SAFE_NO_PAD.decode(parts[0]),
        URL_SAFE_NO_PAD.decode(parts[1]),
        URL_SAFE_NO_PAD.decode(parts[2]),
    ) else {
        return String::new();
    };
    if iv.len() != 12 {
        return String::new();
    }
    let mut combined = datos;
    combined.extend_from_slice(&tag);
    match cipher.decrypt(Nonce::from_slice(&iv), combined.as_ref()) {
        Ok(plain) => String::from_utf8(plain).unwrap_or_default(),
        Err(_) => String::new(),
    }
}

/* ------------------------------------------------------------------ */
/* Validacion                                                          */
/* ------------------------------------------------------------------ */

fn normalize_username(value: &str) -> String {
    value.trim().to_lowercase()
}

fn assert_username(value: &str) -> AppResult<String> {
    let usuario = normalize_username(value);
    let len = usuario.encode_utf16().count();
    if len < 3 {
        return Err(bad("El usuario debe tener al menos 3 caracteres"));
    }
    if len > 64 {
        return Err(bad("El usuario no puede superar 64 caracteres"));
    }
    let mut chars = usuario.chars();
    let first_ok = chars.next().map(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).unwrap_or(false);
    let rest_ok = usuario.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '@' | '-'));
    if !first_ok || !rest_ok {
        return Err(bad("El usuario solo admite letras, números, punto, guion y guion bajo (no válido)"));
    }
    Ok(usuario)
}

fn assert_password(value: &str) -> AppResult<String> {
    let len = value.encode_utf16().count();
    if len < 6 {
        return Err(bad("La contraseña debe tener al menos 6 caracteres"));
    }
    if len > 200 {
        return Err(bad("La contraseña es demasiado larga"));
    }
    Ok(value.to_string())
}

fn assert_name(value: &str) -> AppResult<String> {
    let nombre = value.trim().to_string();
    let len = nombre.encode_utf16().count();
    if len < 2 {
        return Err(bad("Escribe el nombre de la persona"));
    }
    if len > 80 {
        return Err(bad("El nombre no puede superar 80 caracteres"));
    }
    Ok(nombre)
}

fn value_or_empty(value: Option<&Value>) -> String {
    if js_truthy(value) { js_to_string(value) } else { String::new() }
}

fn email_clean(value: Option<&Value>) -> String {
    let raw = value_or_empty(value);
    let trimmed = raw.trim();
    let units: Vec<u16> = trimmed.encode_utf16().take(160).collect();
    String::from_utf16_lossy(&units)
}

fn count_active_supers(conn: &Connection, excluding_id: &str) -> i64 {
    if excluding_id.is_empty() {
        conn.query_row("SELECT COUNT(*) AS n FROM users WHERE rol = 'super' AND activo = 1", [], |r| r.get(0)).unwrap_or(0)
    } else {
        conn.query_row(
            "SELECT COUNT(*) AS n FROM users WHERE rol = 'super' AND activo = 1 AND id <> ?",
            [excluding_id],
            |r| r.get(0),
        )
        .unwrap_or(0)
    }
}

fn assert_can_lose_super(conn: &Connection, row_rol: &str, row_id: &str, next_rol: &str, next_activo: bool) -> AppResult<()> {
    let stays_super = next_rol == "super" && next_activo;
    if row_rol == "super" && !stays_super && count_active_supers(conn, row_id) == 0 {
        return Err(bad("Debe quedar al menos un super usuario activo"));
    }
    Ok(())
}

fn generate_user_id(prefix: &str) -> String {
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let suffix: i64 = rand::thread_rng().gen_range(10..99);
    format!("{prefix}-{}{}", base36(millis).to_uppercase(), suffix)
}

/* ------------------------------------------------------------------ */
/* Altas, cambios y bajas                                              */
/* ------------------------------------------------------------------ */

pub fn create_user(conn: &Connection, db_path: &Path, payload: &Value) -> AppResult<Value> {
    let p = obj(payload);
    let usuario = assert_username(&js_to_string(first_truthy(p, &["usuario", "username"])))?;
    let nombre = assert_name(&js_to_string(first_truthy(p, &["nombre", "name"])))?;
    let password = assert_password(&js_to_string(first_truthy(p, &["password"])))?;
    let rol = role_known(p.and_then(|m| m.get("rol"))).unwrap_or_else(|| "lectura".to_string());
    if rol == "invitado" {
        return Err(bad("Los invitados se crean desde la reunión, no desde Usuarios"));
    }
    let permisos = match p.and_then(|m| m.get("permisos")) {
        None => Value::Object(effective_role_permissions(conn, &rol)),
        Some(value) => Value::Object(parse_permissions_payload(Some(value))),
    };
    let debe_cambiar = !falsy_false_flag(p.and_then(|m| m.get("debe_cambiar")));
    if let Some(existing) = find_by_username(conn, &usuario)? {
        let _ = existing;
        return Err(bad("Ya existe ese usuario"));
    }
    let now = now_iso();
    let id = generate_user_id("USR");
    let email_val = p.and_then(|m| m.get("email"));
    let email = email_clean(email_val);
    let activo = !falsy_false_flag(p.and_then(|m| m.get("activo")));
    let permisos_json = serde_json::to_string(&permisos).map_err(|e| AppError::internal(e.to_string()))?;
    let temporal = if debe_cambiar { cifrar_provisional(db_path, &password) } else { String::new() };
    conn.execute(
        "INSERT INTO users (id, usuario, nombre, email, rol, password_hash, activo, permisos,
                            debe_cambiar, creado, actualizado, ultimo_acceso, pass_temporal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)",
        rusqlite::params![id, usuario, nombre, email, rol, hash_password(&password), if activo { 1 } else { 0 }, permisos_json, if debe_cambiar { 1 } else { 0 }, now, now, temporal],
    )?;
    let row = find_by_id(conn, &id)?.ok_or_else(|| AppError::internal("Usuario no encontrado"))?;
    Ok(json!({ "ok": true, "user": to_public(&row) }))
}

pub fn update_user(conn: &Connection, payload: &Value, actor: &PublicUser) -> AppResult<Value> {
    let p = obj(payload);
    let id = js_to_string(first_truthy(p, &["id"]));
    let row = find_by_id(conn, &id)?.ok_or_else(|| bad("Usuario no encontrado"))?;
    let usuario = match p.and_then(|m| m.get("usuario")) {
        None => row.usuario.clone(),
        Some(value) => assert_username(&value_or_empty(Some(value)))?,
    };
    let nombre = match p.and_then(|m| m.get("nombre")) {
        None => row.nombre.clone(),
        Some(value) => assert_name(&value_or_empty(Some(value)))?,
    };
    let rol = match p.and_then(|m| m.get("rol")) {
        None => row.rol.clone(),
        Some(value) => role_known(Some(value)).unwrap_or_else(|| row.rol.clone()),
    };
    let activo = match p.and_then(|m| m.get("activo")) {
        None => row.activo,
        Some(value) => !falsy_false_flag(Some(value)),
    };
    if row.rol == "super" && rol != "super" && id == actor.id {
        return Err(bad("No puedes quitarte el rol de super usuario"));
    }
    assert_can_lose_super(conn, &row.rol, &row.id, &rol, activo)?;
    if usuario != row.usuario {
        if let Some(other) = find_by_username(conn, &usuario)? {
            if other.id != row.id {
                return Err(bad("Ya existe ese usuario"));
            }
        }
    }
    let permisos = match p.and_then(|m| m.get("permisos")) {
        Some(value) => parse_permissions_payload(Some(value)),
        None if rol != row.rol => effective_role_permissions(conn, &rol),
        None => parse_permissions(&row.permisos_raw),
    };
    let email = match p.and_then(|m| m.get("email")) {
        None => row.email.clone(),
        Some(value) => email_clean(Some(value)),
    };
    let permisos_json = serde_json::to_string(&permisos).map_err(|e| AppError::internal(e.to_string()))?;
    conn.execute(
        "UPDATE users SET usuario = ?, nombre = ?, email = ?, rol = ?, activo = ?, permisos = ?,
                          actualizado = ? WHERE id = ?",
        rusqlite::params![usuario, nombre, email, rol, if activo { 1 } else { 0 }, permisos_json, now_iso(), row.id],
    )?;
    let updated = find_by_id(conn, &row.id)?.ok_or_else(|| AppError::internal("Usuario no encontrado"))?;
    Ok(json!({ "ok": true, "user": to_public(&updated) }))
}

pub fn delete_user(conn: &Connection, payload: &Value, actor: &PublicUser) -> AppResult<Value> {
    let p = obj(payload);
    let id = js_to_string(first_truthy(p, &["id"]));
    let row = find_by_id(conn, &id)?.ok_or_else(|| bad("Usuario no encontrado"))?;
    if row.id == actor.id {
        return Err(bad("No puedes eliminar tu propio usuario"));
    }
    if row.rol == "super" && count_active_supers(conn, &row.id) == 0 {
        return Err(bad("Debe quedar al menos un super usuario activo"));
    }
    conn.execute("DELETE FROM users WHERE id = ?", [&row.id])?;
    Ok(json!({ "ok": true, "eliminado": row.usuario }))
}

pub fn reset_user_password(conn: &Connection, db_path: &Path, payload: &Value) -> AppResult<Value> {
    let p = obj(payload);
    let id = js_to_string(first_truthy(p, &["id"]));
    let row = find_by_id(conn, &id)?.ok_or_else(|| bad("Usuario no encontrado"))?;
    let password = assert_password(&js_to_string(first_truthy(p, &["password"])))?;
    conn.execute(
        "UPDATE users SET password_hash = ?, debe_cambiar = 1, pass_temporal = ?, actualizado = ? WHERE id = ?",
        rusqlite::params![hash_password(&password), cifrar_provisional(db_path, &password), now_iso(), row.id],
    )?;
    let updated = find_by_id(conn, &row.id)?.ok_or_else(|| AppError::internal("Usuario no encontrado"))?;
    Ok(json!({ "ok": true, "user": to_public(&updated) }))
}

pub fn change_password(conn: &Connection, payload: &Value, actor: &PublicUser) -> AppResult<Value> {
    let p = obj(payload);
    let row = find_by_id(conn, &actor.id)?.ok_or_else(|| bad("Usuario no encontrado"))?;
    let current_raw = first_truthy(p, &["currentPassword", "actual"]);
    let current_for_verify = match current_raw {
        Some(Value::String(s)) => s.clone(),
        Some(value) => js_to_string(Some(value)),
        None => "undefined".to_string(),
    };
    if !verify_password(&row.password_hash, &current_for_verify) {
        return Err(bad("La contraseña actual no es correcta"));
    }
    let password = assert_password(&js_to_string(first_truthy(p, &["password", "nueva"])))?;
    let current_for_compare = match current_raw {
        Some(value) => js_to_string(Some(value)),
        None => String::new(),
    };
    if password == current_for_compare {
        return Err(bad("La contraseña nueva debe ser distinta a la actual"));
    }
    conn.execute(
        "UPDATE users SET password_hash = ?, debe_cambiar = 0, pass_temporal = '', actualizado = ? WHERE id = ?",
        rusqlite::params![hash_password(&password), now_iso(), row.id],
    )?;
    let updated = find_by_id(conn, &row.id)?.ok_or_else(|| AppError::internal("Usuario no encontrado"))?;
    Ok(json!({ "ok": true, "user": to_public(&updated) }))
}

pub fn provisional_password(conn: &Connection, db_path: &Path, payload: &Value) -> AppResult<Value> {
    let p = obj(payload);
    let id = js_to_string(first_truthy(p, &["id", "userId"]));
    let row = find_by_id(conn, &id)?.ok_or_else(|| bad("Usuario no encontrado"))?;
    if !row.debe_cambiar || row.pass_temporal.is_empty() {
        return Err(bad("Ese usuario ya tiene su propia contraseña: no hay provisional que mostrar"));
    }
    let password = descifrar_provisional(db_path, &row.pass_temporal);
    if password.is_empty() {
        return Err(bad("No se pudo leer la contraseña provisional"));
    }
    Ok(json!({ "ok": true, "usuario": row.usuario, "nombre": row.nombre, "password": password }))
}

/* ------------------------------------------------------------------ */
/* Roles y permisos                                                    */
/* ------------------------------------------------------------------ */

fn save_role_common(conn: &Connection, payload: &Value, actor: &PublicUser, reset: bool) -> AppResult<Value> {
    let p = obj(payload);
    let key = js_to_string(first_truthy(p, &["rol", "key"]));
    let Some(role) = role_def(&key) else { return Err(bad("Rol no encontrado")) };
    if role.key == "super" {
        return Err(bad("El super usuario siempre tiene acceso total"));
    }
    let now = now_iso();
    let permisos = if reset {
        conn.execute("DELETE FROM role_permissions WHERE role = ?", [&key])?;
        permissions_from_keys(&default_role_keys(&key))
    } else {
        let parsed = parse_permissions_payload(p.and_then(|m| m.get("permisos")));
        let raw = serde_json::to_string(&parsed).map_err(|e| AppError::internal(e.to_string()))?;
        let quien = if !actor.nombre.is_empty() { actor.nombre.clone() } else { actor.usuario.clone() };
        conn.execute(
            "INSERT INTO role_permissions (role, permisos, updated_at, updated_by)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(role) DO UPDATE SET permisos = excluded.permisos,
               updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            rusqlite::params![key, raw, now, quien],
        )?;
        parsed
    };
    let aplicar = !falsy_false_flag(p.and_then(|m| m.get("aplicar")));
    let mut usuarios_actualizados: i64 = 0;
    if aplicar {
        let raw = serde_json::to_string(&permisos).map_err(|e| AppError::internal(e.to_string()))?;
        usuarios_actualizados = conn.execute(
            "UPDATE users SET permisos = ?, actualizado = ? WHERE rol = ?",
            rusqlite::params![raw, now, key],
        )? as i64;
    }
    let list = list_users(conn)?;
    let users_value = serde_json::to_value(&list).map_err(|e| AppError::internal(e.to_string()))?;
    Ok(json!({
        "ok": true,
        "rol": key,
        "usuariosActualizados": usuarios_actualizados,
        "roles": roles_catalog(conn),
        "users": users_value
    }))
}

pub fn save_role(conn: &Connection, payload: &Value, actor: &PublicUser) -> AppResult<Value> {
    save_role_common(conn, payload, actor, false)
}

pub fn reset_role(conn: &Connection, payload: &Value, actor: &PublicUser) -> AppResult<Value> {
    save_role_common(conn, payload, actor, true)
}

/* ------------------------------------------------------------------ */
/* Avatar y apariencia                                                 */
/* ------------------------------------------------------------------ */

fn validar_avatar(value: Option<&Value>) -> AppResult<String> {
    let Some(value) = value else { return Ok(String::new()) };
    match value {
        Value::Null => Ok(String::new()),
        Value::String(s) => {
            if s.is_empty() {
                return Ok(String::new());
            }
            let Some(group) = s.strip_prefix("data:image/jpeg;base64,") else {
                return Err(bad("La foto de perfil debe ser una imagen JPG válida"));
            };
            let bytes = group.as_bytes();
            let mut end = bytes.len();
            while end > 0 && bytes[end - 1] == b'=' {
                end -= 1;
            }
            let padding = bytes.len() - end;
            let valid_group = !group.is_empty()
                && padding <= 2
                && end > 0
                && bytes[..end].iter().all(|b| b.is_ascii_alphanumeric() || *b == b'+' || *b == b'/');
            if !valid_group {
                return Err(bad("La foto de perfil debe ser una imagen JPG válida"));
            }
            let bytes = STANDARD.decode(group).unwrap_or_default();
            let canonical = !bytes.is_empty() && STANDARD.encode(&bytes) == group;
            let jpeg = bytes.len() >= 4
                && bytes.len() <= MAX_AVATAR_BYTES
                && bytes[0] == 0xFF
                && bytes[1] == 0xD8
                && bytes[bytes.len() - 2] == 0xFF
                && bytes[bytes.len() - 1] == 0xD9;
            if !canonical || !jpeg {
                return Err(bad("La foto JPG está dañada o supera el límite de 350 KB"));
            }
            Ok(s.clone())
        }
        _ => Err(bad("La foto de perfil no tiene un formato válido")),
    }
}

fn save_avatar(conn: &Connection, user_id: &str, avatar_value: Option<&Value>) -> AppResult<Value> {
    let row = find_by_id(conn, user_id)?.ok_or_else(|| bad("Usuario no encontrado"))?;
    let avatar = validar_avatar(avatar_value)?;
    conn.execute(
        "UPDATE users SET avatar = ?, actualizado = ? WHERE id = ?",
        rusqlite::params![avatar, now_iso(), row.id],
    )?;
    let updated = find_by_id(conn, &row.id)?.ok_or_else(|| AppError::internal("Usuario no encontrado"))?;
    serde_json::to_value(to_public(&updated)).map_err(|e| AppError::internal(e.to_string()))
}

pub fn save_user_avatar(conn: &Connection, payload: &Value, actor: &PublicUser) -> AppResult<Value> {
    let p = obj(payload);
    let target_id = match first_truthy(p, &["userId"]) {
        Some(value) => js_to_string(Some(value)),
        None => actor.id.clone(),
    };
    if target_id != actor.id && !actor.is_super {
        return Err(forbidden("Solo puedes cambiar tu propia foto de perfil"));
    }
    let avatar_value = p.and_then(|m| m.get("avatar"));
    let user = save_avatar(conn, &target_id, avatar_value)?;
    Ok(json!({ "ok": true, "user": user }))
}

pub fn get_avatar(conn: &Connection, user_id: &str) -> AppResult<Option<Vec<u8>>> {
    let Some(row) = find_by_id(conn, user_id)? else { return Ok(None) };
    if row.avatar_raw.is_empty() {
        return Ok(None);
    }
    let avatar = validar_avatar(Some(&Value::String(row.avatar_raw)))?;
    if avatar.is_empty() {
        return Ok(None);
    }
    let encoded = avatar.split_once(',').map(|(_, b)| b).unwrap_or("");
    Ok(STANDARD.decode(encoded).ok())
}

pub fn user_theme(actor: &PublicUser) -> Value {
    let fuentes: Vec<&str> = THEME_FONT_KEYS.to_vec();
    json!({ "ok": true, "tema": actor.tema, "fuentes": fuentes, "porDefecto": theme_default() })
}

const THEME_FONT_KEYS: [&str; 8] = ["instrument", "inter", "dmsans", "sora", "manrope", "plex", "grotesk", "system"];

pub fn save_user_theme(conn: &Connection, payload: &Value, actor: &PublicUser) -> AppResult<Value> {
    let row = find_by_id(conn, &actor.id)?.ok_or_else(|| bad("Usuario no encontrado"))?;
    let actual = match parse_theme(&row.tema_raw) {
        Value::Object(map) => map,
        _ => Map::new(),
    };
    let input: Option<&Value> = if payload.is_object() && js_truthy(payload.get("tema")) {
        payload.get("tema")
    } else {
        Some(payload)
    };
    let next = normalize_theme(input, &actual);
    let tema_json = serde_json::to_string(&Value::Object(next.clone())).map_err(|e| AppError::internal(e.to_string()))?;
    conn.execute(
        "UPDATE users SET tema = ?, actualizado = ? WHERE id = ?",
        rusqlite::params![tema_json, now_iso(), row.id],
    )?;
    Ok(json!({ "ok": true, "tema": Value::Object(next) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normaliza_tema_con_colores_fuente_radio_y_modo() {
        let out = normalize_theme(
            Some(&json!({
                "acento": "#aabbcc",
                "fondo": "#fff",
                "chatSurface": " #00ff00 ",
                "tipografia": "sora",
                "radio": "24.6",
                "fondoModo": "video",
                "desconocido": "x"
            })),
            &Map::new(),
        );
        assert_eq!(out.get("acento"), Some(&json!("#AABBCC")));
        assert_eq!(out.get("chatSurface"), Some(&json!("#00FF00")));
        assert!(!out.contains_key("fondo"));
        assert_eq!(out.get("tipografia"), Some(&json!("sora")));
        assert_eq!(out.get("radio"), Some(&json!(25)));
        assert_eq!(out.get("fondoModo"), Some(&json!("video")));
        assert!(!out.contains_key("desconocido"));

        let merge = normalize_theme(Some(&json!({ "radio": 30, "tipografia": "Sora", "fondoModo": "ninguno", "fondo": "#010203" })), &out);
        assert_eq!(merge.get("radio"), Some(&json!(28)));
        assert_eq!(merge.get("tipografia"), Some(&json!("sora")));
        assert_eq!(merge.get("fondoModo"), Some(&json!("ninguno")));
        assert_eq!(merge.get("fondo"), Some(&json!("#010203")));
        assert_eq!(merge.get("acento"), Some(&json!("#AABBCC")));

        assert_eq!(normalize_theme(Some(&json!({ "radio": -0.5 })), &Map::new()).get("radio"), Some(&json!(0)));
        assert_eq!(normalize_theme(Some(&json!({ "radio": null })), &merge).get("radio"), Some(&json!(0)));
        assert_eq!(normalize_theme(Some(&json!({ "radio": "abc" })), &merge).get("radio"), Some(&json!(28)));
        assert_eq!(normalize_theme(Some(&json!("hola")), &merge), merge);
    }

    #[test]
    fn tema_guardado_invalido_o_viejo_se_normaliza_o_queda_vacio() {
        assert_eq!(parse_theme(""), json!({}));
        assert_eq!(parse_theme("null"), json!({}));
        assert_eq!(parse_theme("texto"), json!({}));
        assert_eq!(parse_theme(r##"{"acento":"#abcdef","radio":"12.5","fondoModo":"invalido"}"##), json!({ "acento": "#ABCDEF", "radio": 13 }));
    }

    #[test]
    fn avatar_jpg_valida_firma_tamano_y_base64_canonico() {
        let tiny = vec![0xFFu8, 0xD8, 0xFF, 0xD9];
        let tiny_uri = format!("data:image/jpeg;base64,{}", STANDARD.encode(&tiny));
        assert_eq!(validar_avatar(Some(&json!(tiny_uri))).unwrap(), tiny_uri);
        assert_eq!(validar_avatar(Some(&Value::Null)).unwrap(), "");
        assert_eq!(validar_avatar(Some(&json!(""))).unwrap(), "");
        assert!(validar_avatar(Some(&json!(123))).is_err());
        assert!(validar_avatar(Some(&json!("hola"))).is_err());
        assert!(validar_avatar(Some(&json!("data:image/jpeg;base64,@@@@"))).is_err());
        assert!(validar_avatar(Some(&json!("data:image/jpeg;base64,/9j/2Q"))).is_err());
        let no_jpeg = format!("data:image/jpeg;base64,{}", STANDARD.encode([1u8, 2, 3, 4]));
        assert!(validar_avatar(Some(&json!(no_jpeg))).is_err());
        let mut big = vec![0x11u8; MAX_AVATAR_BYTES + 1];
        let last = big.len() - 1;
        big[0] = 0xFF; big[1] = 0xD8; big[last - 1] = 0xFF; big[last] = 0xD9;
        let big_uri = format!("data:image/jpeg;base64,{}", STANDARD.encode(&big));
        assert!(validar_avatar(Some(&json!(big_uri))).is_err());
    }

    #[test]
    fn gerente_incluye_ingenieros_y_eliminar_registros() {
        let keys = default_role_keys("gerente");
        assert!(keys.contains(&"characters"));
        assert!(keys.contains(&"delete"));
        let permisos = permissions_from_keys(&keys);
        assert_eq!(permisos.get("characters"), Some(&json!(true)));
        assert_eq!(permisos.get("delete"), Some(&json!(true)));
        assert!(SECTIONS.iter().any(|(key, label, icon)| *key == "characters" && *label == "Ingenieros" && *icon == "engineering"));
        let ventas = default_role_keys("ventas");
        assert!(ventas.contains(&"delete"));
        assert!(ventas.contains(&"edit"));
        assert!(ventas.contains(&"clients"));
        assert!(ventas.contains(&"assign"));
    }

    #[test]
    fn ventas_puede_editar_y_eliminar_clientes() {
        let keys = default_role_keys("ventas");
        let permisos = permissions_from_keys(&keys);
        assert_eq!(permisos.get("clients"), Some(&json!(true)));
        assert_eq!(permisos.get("edit"), Some(&json!(true)));
        assert_eq!(permisos.get("delete"), Some(&json!(true)));
        assert_eq!(permisos.get("assign"), Some(&json!(true)));
    }

    #[test]
    fn permisos_aceptan_objeto_o_lista_y_solo_claves_conocidas() {
        let objeto = parse_permissions_payload(Some(&json!({ "dashboard": true, "edit": true, "clients": false, "foo": true })));
        assert_eq!(objeto.get("dashboard"), Some(&json!(true)));
        assert_eq!(objeto.get("edit"), Some(&json!(true)));
        assert!(!objeto.contains_key("clients"));
        assert!(!objeto.contains_key("foo"));
        let lista = parse_permissions_payload(Some(&json!(["dashboard", "projects", "desconocido"])));
        assert_eq!(lista.len(), 2);
        assert_eq!(lista.get("projects"), Some(&json!(true)));
        assert!(parse_permissions_payload(Some(&Value::Null)).is_empty());
        assert!(parse_permissions_payload(None).is_empty());
    }

    #[test]
    fn contrasena_provisional_cifra_y_descifra_con_aes_gcm() {
        let dir = std::env::temp_dir().join(format!("fs-user-admin-test-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let db_path = dir.join("crm.db");
        let cifrado = cifrar_provisional(&db_path, "ClaveProvisional123!");
        assert_eq!(cifrado.split('.').count(), 3);
        assert_ne!(cifrado, "ClaveProvisional123!");
        assert_eq!(descifrar_provisional(&db_path, &cifrado), "ClaveProvisional123!");
        let mut altered = cifrado.clone();
        altered.push('x');
        assert_eq!(descifrar_provisional(&db_path, &altered), "");
        assert_eq!(descifrar_provisional(&db_path, "formato-malo"), "");
        let _ = fs::remove_dir_all(&dir);
    }
}
