use axum::http::StatusCode;
use hmac::{Hmac, Mac};
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::Sha256;
use subtle::ConstantTimeEq;

use crate::chats::{js_full_string, slice_utf16, webhook_ingest};
use crate::error::AppResult;
use crate::settings::{now_iso, raw_settings};
use crate::users::js_truthy;

const MAX_WEBHOOK_BYTES: usize = 256 * 1024;
const WEBHOOK_PATH: &str = "/api/webhooks/meta";
const SELF_TEST_BODY: &str = r#"{"object":"page","entry":[{"messaging":[{"sender":{"id":"test"},"message":{"text":"ping"}}]}]}"#;

pub struct VerifyResult {
    pub status: StatusCode,
    pub text: String,
}

pub struct ReceiveResult {
    pub status: StatusCode,
    pub body: Value,
    pub pending_leads: Vec<crate::meta_ads::LeadItem>,
}

fn prop<'a>(value: Option<&'a Value>, key: &str) -> Option<&'a Value> {
    match value {
        Some(Value::Object(map)) => map.get(key),
        _ => None,
    }
}

fn hex_lower(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hmac_header(body: &str, secret: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("clave HMAC válida");
    mac.update(body.as_bytes());
    format!("sha256={}", hex_lower(&mac.finalize().into_bytes()))
}

fn simulation_mode(conn: &Connection) -> bool {
    raw_settings(conn).get("dry_run").map(|v| v.to_lowercase() == "true").unwrap_or(false)
}

fn signature_valid(conn: &Connection, raw_body: &str, header: Option<&str>) -> Option<bool> {
    let secret = raw_settings(conn).get("meta_app_secret").cloned().unwrap_or_default();
    if secret.is_empty() {
        return None;
    }
    let given = header.unwrap_or("").trim();
    if given.is_empty() {
        return Some(false);
    }
    let expected = hmac_header(raw_body, &secret);
    if given.len() != expected.len() || given.as_bytes().len() != expected.as_bytes().len() {
        return Some(false);
    }
    Some(bool::from(expected.as_bytes().ct_eq(given.as_bytes())))
}

fn record_event(conn: &Connection, object_type: &str, kind: &str, summary: &str, payload: &str, signature_ok: bool, ip: &str) {
    let summary = slice_utf16(summary, 300);
    let payload = slice_utf16(payload, 8000);
    let _ = conn.execute(
        "INSERT INTO webhook_events
         (source, object_type, kind, summary, payload, signature_ok, simulado, remote_ip, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![
            "meta",
            object_type,
            kind,
            summary,
            payload,
            if signature_ok { 1 } else { 0 },
            if simulation_mode(conn) { 1 } else { 0 },
            ip,
            now_iso()
        ],
    );
    let _ = conn.execute(
        "DELETE FROM webhook_events WHERE id NOT IN (SELECT id FROM webhook_events ORDER BY id DESC LIMIT 500)",
        [],
    );
}

pub fn webhook_verify(conn: &Connection, mode: &str, given: &str, challenge: &str) -> AppResult<VerifyResult> {
    let token = raw_settings(conn).get("meta_verify_token").cloned().unwrap_or_default();
    if token.is_empty() {
        record_event(conn, "", "verify", "Verificación rechazada: falta el Verify Token en Ajustes", "", false, "");
        return Ok(VerifyResult { status: StatusCode::BAD_REQUEST, text: "Falta el verify token en Ajustes".to_string() });
    }
    if mode != "subscribe" || given != token {
        record_event(conn, "", "verify", "Verificación rechazada: el token no coincide", "", false, "");
        return Ok(VerifyResult { status: StatusCode::FORBIDDEN, text: "Verificación rechazada".to_string() });
    }
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params!["meta_verified_at", now_iso()],
    )?;
    let challenge_corto = slice_utf16(challenge, 120);
    let payload = format!(
        "{{\"mode\":{},\"challenge\":{}}}",
        serde_json::to_string(mode).unwrap_or_else(|_| "\"\"".to_string()),
        serde_json::to_string(&challenge_corto).unwrap_or_else(|_| "\"\"".to_string())
    );
    record_event(conn, "", "verify", "Meta verificó la Callback URL", &payload, true, "");
    Ok(VerifyResult { status: StatusCode::OK, text: challenge.to_string() })
}

struct MetaEvent {
    object_type: String,
    kind: String,
    summary: String,
}

fn summarize_meta_event(data: &Value) -> MetaEvent {
    let object_type = match data.get("object").filter(|v| js_truthy(Some(v))) {
        Some(value) => js_full_string(Some(value)),
        None => String::new(),
    };
    let mut parts: Vec<String> = Vec::new();
    let mut messages = 0usize;
    let entries = data.get("entry").and_then(Value::as_array).cloned().unwrap_or_default();
    for entry in &entries {
        let messaging = prop(Some(entry), "messaging").and_then(Value::as_array).cloned().unwrap_or_default();
        for m in &messaging {
            messages += 1;
            let message = prop(Some(m), "message").filter(|v| js_truthy(Some(v)));
            let attachments = prop(message, "attachments").filter(|v| js_truthy(Some(v)));
            let has_attachment = match attachments {
                Some(Value::Array(items)) => !items.is_empty(),
                Some(Value::String(s)) => !s.is_empty(),
                _ => false,
            };
            let text = match prop(message, "text").filter(|v| js_truthy(Some(v))) {
                Some(value) => Some(js_full_string(Some(value))),
                None if has_attachment => Some("[adjunto]".to_string()),
                None => None,
            };
            if let Some(text) = text {
                parts.push(slice_utf16(&text, 70));
            } else if let Some(postback) = prop(Some(m), "postback").filter(|v| js_truthy(Some(v))) {
                let chosen = [prop(Some(postback), "title"), prop(Some(postback), "payload")]
                    .into_iter()
                    .flatten()
                    .find(|v| js_truthy(Some(*v)));
                let text = chosen.map(|v| js_full_string(Some(v))).unwrap_or_default();
                parts.push(format!("postback: {}", slice_utf16(&text, 50)));
            } else if prop(Some(m), "read").map(|v| js_truthy(Some(v))).unwrap_or(false) {
                parts.push("leído".to_string());
            } else if prop(Some(m), "delivery").map(|v| js_truthy(Some(v))).unwrap_or(false) {
                parts.push("entregado".to_string());
            }
        }
        let changes = prop(Some(entry), "changes").and_then(Value::as_array).cloned().unwrap_or_default();
        for change in &changes {
            let field = prop(Some(change), "field").filter(|v| js_truthy(Some(v))).map(|v| js_full_string(Some(v))).unwrap_or_else(|| "cambio".to_string());
            parts.push(format!("campo: {field}"));
        }
    }
    let resumen_partes = || parts.iter().take(2).cloned().collect::<Vec<_>>().join(" · ");
    let summary = if messages > 0 {
        let base = format!("{messages} {}", if messages == 1 { "mensaje" } else { "mensajes" });
        if parts.is_empty() { base } else { format!("{base}: {}", resumen_partes()) }
    } else if !parts.is_empty() {
        resumen_partes()
    } else {
        format!("Evento {}", if object_type.is_empty() { "de Meta" } else { &object_type })
    };
    MetaEvent {
        kind: if object_type.is_empty() { "evento".to_string() } else { object_type.clone() },
        object_type,
        summary,
    }
}

pub fn webhook_receive(conn: &Connection, raw_body: &str, signature_header: Option<&str>, ip: &str) -> AppResult<ReceiveResult> {
    if raw_body.encode_utf16().count() > MAX_WEBHOOK_BYTES {
        return Ok(ReceiveResult { status: StatusCode::PAYLOAD_TOO_LARGE, body: json!({ "error": "Payload demasiado grande" }), pending_leads: Vec::new() });
    }
    let sig = signature_valid(conn, raw_body, signature_header);
    if sig == Some(false) {
        record_event(conn, "", "firma", "Evento rechazado: firma HMAC inválida", raw_body, false, ip);
        return Ok(ReceiveResult { status: StatusCode::FORBIDDEN, body: json!({ "error": "Firma inválida" }), pending_leads: Vec::new() });
    }
    let data: Value = if raw_body.is_empty() {
        json!({})
    } else {
        match serde_json::from_str(raw_body) {
            Ok(value) => value,
            Err(_) => {
                record_event(conn, "", "json", "Evento rechazado: JSON inválido", raw_body, sig == Some(true), ip);
                return Ok(ReceiveResult { status: StatusCode::BAD_REQUEST, body: json!({ "error": "JSON inválido" }), pending_leads: Vec::new() });
            }
        }
    };
    let info = summarize_meta_event(&data);
    record_event(conn, &info.object_type, &info.kind, &info.summary, raw_body, sig == Some(true), ip);
    let ingeridos = match info.object_type.as_str() {
        "whatsapp_business_account" | "page" | "instagram" => webhook_ingest(conn, &info.object_type, &data).unwrap_or(0),
        _ => 0,
    };
    let leads = data
        .get("entry")
        .and_then(Value::as_array)
        .map(|entries| {
            entries
                .iter()
                .map(|entry| {
                    entry
                        .get("changes")
                        .and_then(Value::as_array)
                        .map(|changes| changes.iter().filter(|c| c.get("field").and_then(Value::as_str) == Some("leadgen")).count())
                        .unwrap_or(0)
                })
                .sum::<usize>()
        })
        .unwrap_or(0);
    let mut pending_leads = Vec::new();
    if leads > 0 {
        if let Ok(items) = crate::meta_ads::ingest_lead_ads(conn, &data) {
            if !items.is_empty() {
                let token = raw_settings(conn).get("meta_page_token").cloned().unwrap_or_default();
                if token.is_empty() {
                    let _ = crate::meta_ads::enrich_local(conn, &items);
                } else {
                    pending_leads = items;
                }
            }
        }
    }
    let mode = if simulation_mode(conn) { "simulacion" } else { "real" };
    Ok(ReceiveResult {
        status: StatusCode::OK,
        body: json!({
            "received": true,
            "mode": mode,
            "signed": sig == Some(true),
            "object": info.object_type,
            "mensajes": ingeridos,
            "leads": leads,
        }),
        pending_leads,
    })
}

pub fn webhook_info(conn: &Connection) -> AppResult<Value> {
    let raw = raw_settings(conn);
    let s = |key: &str| raw.get(key).map(String::as_str).unwrap_or("");
    let mut stmt = conn.prepare(
        "SELECT id, kind, object_type, summary, payload, signature_ok, simulado, remote_ip, received_at
         FROM webhook_events ORDER BY id DESC LIMIT 10",
    )?;
    let rows: Vec<(i64, String, String, String, String, i64, i64, String, String)> = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0).unwrap_or(0),
                r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                r.get::<_, Option<String>>(3)?.unwrap_or_default(),
                r.get::<_, Option<String>>(4)?.unwrap_or_default(),
                r.get::<_, i64>(5).unwrap_or(0),
                r.get::<_, i64>(6).unwrap_or(0),
                r.get::<_, Option<String>>(7)?.unwrap_or_default(),
                r.get::<_, Option<String>>(8)?.unwrap_or_default(),
            ))
        })?
        .filter_map(Result::ok)
        .collect();
    let total: i64 = conn.query_row("SELECT COUNT(*) FROM webhook_events", [], |r| r.get(0)).unwrap_or(0);
    let last_verify: String = conn
        .query_row(
            "SELECT received_at FROM webhook_events WHERE kind = 'verify' AND signature_ok = 1 ORDER BY id DESC LIMIT 1",
            [],
            |r| r.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten()
        .unwrap_or_default();
    let events: Vec<Value> = rows
        .into_iter()
        .map(|(id, kind, object, summary, payload, signature_ok, simulado, ip, at)| {
            json!({
                "id": id,
                "kind": kind,
                "object": object,
                "summary": summary,
                "signatureOk": signature_ok != 0,
                "simulado": simulado != 0,
                "at": at,
                "ip": ip,
                "payload": slice_utf16(&payload, 1500),
            })
        })
        .collect();
    let dry_run = s("dry_run").to_lowercase() == "true";
    Ok(json!({
        "mode": if dry_run { "simulacion" } else { "real" },
        "url": WEBHOOK_PATH,
        "verifyToken": s("meta_verify_token"),
        "appId": s("meta_app_id"),
        "firmaActiva": !s("meta_app_secret").is_empty(),
        "verificadoAt": last_verify,
        "total": total,
        "events": events,
    }))
}

pub fn webhook_self_test(conn: &Connection) -> AppResult<Value> {
    let raw = raw_settings(conn);
    let s = |key: &str| raw.get(key).map(String::as_str).unwrap_or("");
    let verify_token = s("meta_verify_token");
    let secret = s("meta_app_secret");
    let dry_run = s("dry_run").to_lowercase() == "true";
    let firma_ok = if !secret.is_empty() {
        let header = hmac_header(SELF_TEST_BODY, secret);
        signature_valid(conn, SELF_TEST_BODY, Some(&header)) == Some(true)
    } else {
        false
    };
    let checks = json!([
        {
            "name": "Verify token",
            "ok": !verify_token.is_empty(),
            "detail": if verify_token.is_empty() { "Pégalo en el bloque Webhooks" } else { "Configurado" },
        },
        {
            "name": "App secret (firma HMAC)",
            "ok": !secret.is_empty(),
            "detail": if secret.is_empty() { "Sin el App Secret no se puede validar la firma" } else { "Configurado" },
        },
        {
            "name": "Firma de prueba",
            "ok": firma_ok,
            "detail": if firma_ok { "El servidor valida la firma correctamente" } else { "Configura el App Secret para validarla" },
        },
        {
            "name": "Modo de operación",
            "ok": true,
            "detail": if dry_run { "Simulación: los eventos se guardan marcados como simulados" } else { "Real: los eventos se procesan en vivo" },
        },
    ]);
    Ok(json!({
        "mode": if dry_run { "simulacion" } else { "real" },
        "ok": !verify_token.is_empty() && !secret.is_empty(),
        "checks": checks,
        "url": WEBHOOK_PATH,
        "verifyToken": verify_token,
    }))
}

pub fn clear_webhook_events(conn: &Connection) -> AppResult<Value> {
    conn.execute("DELETE FROM webhook_events", [])?;
    Ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE webhook_events (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL DEFAULT 'meta', object_type TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', payload TEXT NOT NULL DEFAULT '', signature_ok INTEGER NOT NULL DEFAULT 0, simulado INTEGER NOT NULL DEFAULT 0, remote_ip TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL);
             CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);",
        )
        .unwrap();
        conn.execute_batch(
            "INSERT INTO settings VALUES ('meta_verify_token', 'verify-123'), ('meta_app_secret', 'secreto'), ('dry_run', 'true');",
        )
        .unwrap();
        conn
    }

    #[test]
    fn verificar_valida_token_registra_evento_y_configura_fecha() {
        let conn = setup_db();
        let bad = webhook_verify(&conn, "subscribe", "otro", "abc").unwrap();
        assert_eq!(bad.status, StatusCode::FORBIDDEN);
        assert_eq!(bad.text, "Verificación rechazada");
        let ok = webhook_verify(&conn, "subscribe", "verify-123", "desafio").unwrap();
        assert_eq!(ok.status, StatusCode::OK);
        assert_eq!(ok.text, "desafio");
        let payload: String = conn.query_row("SELECT payload FROM webhook_events ORDER BY id DESC LIMIT 1", [], |r| r.get(0)).unwrap();
        assert_eq!(payload, "{\"mode\":\"subscribe\",\"challenge\":\"desafio\"}");
        let verified: String = conn.query_row("SELECT value FROM settings WHERE key = 'meta_verified_at'", [], |r| r.get(0)).unwrap();
        assert!(!verified.is_empty());
        let info = webhook_info(&conn).unwrap();
        assert_eq!(info["total"], 2);
        assert!(!info["verificadoAt"].as_str().unwrap_or("").is_empty());
    }

    #[test]
    fn recibir_valida_firma_json_y_resume_evento() {
        let conn = setup_db();
        let body = r#"{"object":"page","entry":[{"messaging":[{"sender":{"id":"u1"},"message":{"text":"hola"}}]}]}"#;
        let bad = webhook_receive(&conn, body, Some("sha256=malo"), "1.2.3.4").unwrap();
        assert_eq!(bad.status, StatusCode::FORBIDDEN);
        assert_eq!(bad.body["error"], "Firma inválida");
        let header = hmac_header(body, "secreto");
        let invalid_json = webhook_receive(&conn, "{malo", Some(&hmac_header("{malo", "secreto")), "1.2.3.4").unwrap();
        assert_eq!(invalid_json.status, StatusCode::BAD_REQUEST);
        let ok = webhook_receive(&conn, body, Some(&header), "1.2.3.4").unwrap();
        assert_eq!(ok.status, StatusCode::OK);
        assert_eq!(ok.body["signed"], true);
        assert_eq!(ok.body["mensajes"], 1);
        let summary: String = conn.query_row("SELECT summary FROM webhook_events ORDER BY id DESC LIMIT 1", [], |r| r.get(0)).unwrap();
        assert_eq!(summary, "1 mensaje: hola");
    }

    #[test]
    fn autorreporte_exige_token_secreto_y_limpia_eventos() {
        let conn = setup_db();
        let ok = webhook_self_test(&conn).unwrap();
        assert_eq!(ok["ok"], true);
        assert_eq!(ok["checks"][2]["ok"], true);
        conn.execute("DELETE FROM settings WHERE key = 'meta_app_secret'", []).unwrap();
        let incomplete = webhook_self_test(&conn).unwrap();
        assert_eq!(incomplete["ok"], false);
        assert_eq!(incomplete["checks"][2]["detail"], "Configura el App Secret para validarla");
        webhook_verify(&conn, "subscribe", "verify-123", "x").unwrap();
        assert_eq!(webhook_info(&conn).unwrap()["total"], 1);
        assert_eq!(clear_webhook_events(&conn).unwrap(), json!({ "ok": true }));
        assert_eq!(webhook_info(&conn).unwrap()["total"], 0);
    }
}
