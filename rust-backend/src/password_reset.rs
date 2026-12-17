use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::StatusCode;
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use rand::RngCore;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::audit::log_audit;
use crate::auth::hash_password;
use crate::error::{AppError, AppResult};
use crate::settings::{now_iso, raw_settings};
use crate::smtp::{self, SendOptions};
use crate::users::{find_by_username, js_to_string, js_truthy};

const RESET_TTL_MINUTES: i64 = 30;
const RESET_WINDOW_MS: i64 = 10 * 60 * 1000;
const RESET_MAX_ATTEMPTS: usize = 5;

static RESET_ATTEMPTS: OnceLock<Mutex<HashMap<String, Vec<i64>>>> = OnceLock::new();

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

pub fn reset_rate_limited(ip: &str) -> bool {
    let now = now_ms();
    let key = if ip.is_empty() { "desconocido" } else { ip };
    let map = RESET_ATTEMPTS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = map.lock().unwrap_or_else(|e| e.into_inner());
    let list = guard.entry(key.to_string()).or_default();
    list.retain(|t| now - *t < RESET_WINDOW_MS);
    list.push(now);
    list.len() > RESET_MAX_ATTEMPTS
}

fn hex_lower(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex_lower(&hasher.finalize())
}

fn value_or_empty(value: Option<&Value>) -> String {
    if js_truthy(value) { js_to_string(value) } else { String::new() }
}

fn raw_value<'a>(raw: &'a HashMap<String, String>, key: &str) -> &'a str {
    raw.get(key).map(String::as_str).unwrap_or("")
}

fn reset_sender_name(raw: &HashMap<String, String>) -> String {
    for key in ["email_from_name", "sender_name", "brand_name"] {
        if !raw_value(raw, key).is_empty() {
            return raw_value(raw, key).to_string();
        }
    }
    "Fundaserinco".to_string()
}

fn reset_mail_options(raw: &HashMap<String, String>, to: &str, nombre: &str, usuario: &str, token: &str) -> Option<SendOptions> {
    let email_from = raw_value(raw, "email_from");
    let email_pass = raw_value(raw, "email_pass");
    if email_from.is_empty() || email_pass.is_empty() {
        return None;
    }
    let host_raw = raw_value(raw, "email_host");
    let host = if host_raw.is_empty() { "smtp.gmail.com".to_string() } else { host_raw.to_string() };
    let port_setting = raw_value(raw, "email_port").trim().parse::<f64>().ok().filter(|n| n.is_finite()).unwrap_or(0.0);
    let port = if port_setting > 0.0 && port_setting <= 65535.0 {
        port_setting as u16
    } else if host.contains("smtp.gmail.com") {
        465
    } else {
        587
    };
    let user_raw = raw_value(raw, "email_user");
    let user = if user_raw.is_empty() { email_from.to_string() } else { user_raw.to_string() };
    let nombre_saludo = if nombre.is_empty() { usuario } else { nombre };
    let brand_subject = if raw_value(raw, "brand_name").is_empty() { "Fundaserinco CRM" } else { raw_value(raw, "brand_name") };
    let subject = format!("Recupera tu contraseña · {brand_subject}");
    let text = format!(
        "Hola {nombre_saludo},\n\nTu código para restablecer la contraseña es:\n\n{token}\n\nVence en 30 minutos. Si no lo solicitaste, ignora este mensaje."
    );
    Some(SendOptions {
        host,
        port,
        secure: None,
        user,
        pass: email_pass.to_string(),
        from: email_from.to_string(),
        from_name: reset_sender_name(raw),
        to: to.to_string(),
        cc: String::new(),
        reply_to: String::new(),
        subject,
        text,
        html: None,
        attachments: Vec::new(),
    })
}

/// Devuelve la respuesta publica y, si el correo saliente esta configurado,
/// las opciones para enviar el codigo en segundo plano (equivalente al
/// sendMail(...).catch(() => {}) de Node).
pub fn request_password_reset(conn: &Connection, payload: &Value) -> AppResult<(Value, Option<SendOptions>)> {
    let usuario = value_or_empty(payload.get("usuario")).trim().to_string();
    let row = if usuario.is_empty() { None } else { find_by_username(conn, &usuario)? };
    let Some(row) = row else { return Ok((json!({ "ok": true }), None)) };
    if !row.activo || row.email.is_empty() || !smtp::is_email(&row.email) {
        return Ok((json!({ "ok": true }), None));
    }
    let mut token_bytes = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut token_bytes);
    let token = hex_lower(&token_bytes);
    let hash = hash_token(&token);
    let expira = (Utc::now() + Duration::minutes(RESET_TTL_MINUTES)).to_rfc3339_opts(SecondsFormat::Millis, true);
    conn.execute("DELETE FROM password_resets WHERE user_id = ?", [&row.id])?;
    conn.execute(
        "INSERT INTO password_resets (token_hash, user_id, expira, usado, creado) VALUES (?, ?, ?, 0, ?)",
        rusqlite::params![hash, row.id, expira, now_iso()],
    )?;
    let raw = raw_settings(conn);
    let mail = reset_mail_options(&raw, &row.email, &row.nombre, &row.usuario, &token);
    Ok((json!({ "ok": true }), mail))
}

pub fn reset_password(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let token = value_or_empty(payload.get("token")).trim().to_string();
    let password = value_or_empty(payload.get("password"));
    if password.encode_utf16().count() < 6 {
        return Err(AppError::bad("La contraseña debe tener al menos 6 caracteres"));
    }
    if token.is_empty() {
        return Err(AppError::bad("Escribe el código recibido"));
    }
    let hash = hash_token(&token);
    let row: Option<(String, i64, String)> = conn
        .query_row(
            "SELECT user_id, usado, expira FROM password_resets WHERE token_hash = ?",
            [&hash],
            |r| Ok((r.get::<_, String>(0).unwrap_or_default(), r.get::<_, i64>(1).unwrap_or(0), r.get::<_, String>(2).unwrap_or_default())),
        )
        .optional()?;
    let invalid = || AppError { status: StatusCode::INTERNAL_SERVER_ERROR, message: "El código no es válido o expiró".to_string() };
    let Some((user_id, usado, expira)) = row else { return Err(invalid()) };
    if usado != 0 {
        return Err(invalid());
    }
    if let Ok(fin) = DateTime::parse_from_rfc3339(expira.trim()) {
        if fin.timestamp_millis() < now_ms() {
            return Err(invalid());
        }
    }
    conn.execute(
        "UPDATE users SET password_hash = ?, debe_cambiar = 0, actualizado = ? WHERE id = ?",
        rusqlite::params![hash_password(&password), now_iso(), user_id],
    )?;
    conn.execute("UPDATE password_resets SET usado = 1 WHERE token_hash = ?", [&hash])?;
    log_audit(conn, None, "recuperar", "usuario", &user_id, "Restablecimiento con código");
    Ok(json!({ "ok": true }))
}

pub fn parse_public_payload(body: &[u8]) -> AppResult<Value> {
    let raw = String::from_utf8_lossy(body);
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(&raw);
    if raw.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_str::<Value>(raw).map_err(|_| AppError::bad("JSON inválido"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE users (id TEXT PRIMARY KEY, usuario TEXT, nombre TEXT, email TEXT, rol TEXT, password_hash TEXT, activo INTEGER, permisos TEXT, debe_cambiar INTEGER, tema TEXT, avatar TEXT, creado TEXT, actualizado TEXT, ultimo_acceso TEXT, acceso_hasta TEXT, reunion_id TEXT, pass_temporal TEXT);
             CREATE TABLE password_resets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expira TEXT NOT NULL, usado INTEGER NOT NULL DEFAULT 0, creado TEXT NOT NULL);
             CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT, actor TEXT, accion TEXT, entidad TEXT, entidad_id TEXT, detalle TEXT, ts TEXT);
             CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO users VALUES ('U1','ana','Ana','ana@example.com','lectura','',1,'{}',0,'','','','','','','','');
             INSERT INTO settings VALUES ('brand_name','Marca Prueba');
             INSERT INTO settings VALUES ('email_from','ventas@example.com');
             INSERT INTO settings VALUES ('email_pass','secreto');",
        ).unwrap();
        conn
    }

    #[test]
    fn solicitud_genera_token_cifrado_y_correo() {
        let conn = setup_db();
        let (result, mail) = request_password_reset(&conn, &json!({ "usuario": " ANA " })).unwrap();
        assert_eq!(result, json!({ "ok": true }));
        let row: (String, String, i64) = conn.query_row("SELECT token_hash, user_id, usado FROM password_resets", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap();
        assert_eq!(row.0.len(), 64);
        assert_eq!(row.1, "U1");
        assert_eq!(row.2, 0);
        let opts = mail.unwrap();
        assert_eq!(opts.from, "ventas@example.com");
        assert_eq!(opts.to, "ana@example.com");
        assert_eq!(opts.subject, "Recupera tu contraseña · Marca Prueba");
        assert!(opts.text.contains("Hola Ana"));
        assert_eq!(opts.port, 465);
        let _ = request_password_reset(&conn, &json!({ "usuario": "ana" })).unwrap();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM password_resets WHERE user_id = 'U1'", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn solicitud_es_uniforme_para_usuarios_invalidos() {
        let conn = setup_db();
        for payload in [json!({}), json!({ "usuario": "no-existe" }), json!({ "usuario": "ana" })] {
            let (result, mail) = request_password_reset(&conn, &payload).unwrap();
            assert_eq!(result, json!({ "ok": true }));
            let _ = mail;
        }
        conn.execute("UPDATE users SET activo = 0 WHERE id = 'U1'", []).unwrap();
        let (_, mail) = request_password_reset(&conn, &json!({ "usuario": "ana" })).unwrap();
        assert!(mail.is_none());
    }

    #[test]
    fn restablecimiento_valida_codigo_y_actualiza_contrasena() {
        let conn = setup_db();
        let token = "abc123token";
        let expira = (Utc::now() + Duration::minutes(10)).to_rfc3339_opts(SecondsFormat::Millis, true);
        conn.execute("INSERT INTO password_resets (token_hash, user_id, expira, usado, creado) VALUES (?, 'U1', ?, 0, ?)", rusqlite::params![hash_token(token), expira, now_iso()]).unwrap();
        assert_eq!(reset_password(&conn, &json!({ "token": token, "password": "12345" })).unwrap_err().status, StatusCode::BAD_REQUEST);
        assert_eq!(reset_password(&conn, &json!({ "token": "", "password": "Nueva123!" })).unwrap_err().status, StatusCode::BAD_REQUEST);
        assert_eq!(reset_password(&conn, &json!({ "token": "otro", "password": "Nueva123!" })).unwrap_err().status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(reset_password(&conn, &json!({ "token": token, "password": "Nueva123!" })).unwrap(), json!({ "ok": true }));
        let usado: i64 = conn.query_row("SELECT usado FROM password_resets WHERE token_hash = ?", [hash_token(token)], |r| r.get(0)).unwrap();
        assert_eq!(usado, 1);
        let (hash, debe): (String, i64) = conn.query_row("SELECT password_hash, debe_cambiar FROM users WHERE id = 'U1'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert!(crate::auth::verify_password(&hash, "Nueva123!"));
        assert_eq!(debe, 0);
        let audit: i64 = conn.query_row("SELECT COUNT(*) FROM audit_log WHERE accion = 'recuperar' AND entidad = 'usuario'", [], |r| r.get(0)).unwrap();
        assert_eq!(audit, 1);
        assert_eq!(reset_password(&conn, &json!({ "token": token, "password": "OtraClave123!" })).unwrap_err().status, StatusCode::INTERNAL_SERVER_ERROR);
    }
}
