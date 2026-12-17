use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Number, Value, json};

use crate::error::{AppError, AppResult};
use crate::settings::{now_iso, raw_settings};
use crate::users::js_truthy;
use crate::util::norm_key;

fn js_full_string(value: Option<&Value>) -> String {
    match value {
        None => "undefined".to_string(),
        Some(Value::Null) => "null".to_string(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => number_to_string(n),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| if matches!(item, Value::Null) { String::new() } else { js_full_string(Some(item)) })
            .collect::<Vec<_>>()
            .join(","),
        Some(Value::Object(_)) => "[object Object]".to_string(),
    }
}

fn number_to_string(n: &Number) -> String {
    if let Some(i) = n.as_i64() {
        return i.to_string();
    }
    if let Some(u) = n.as_u64() {
        return u.to_string();
    }
    let f = n.as_f64().unwrap_or(0.0);
    format_number(f)
}

fn format_number(n: f64) -> String {
    if n == 0.0 {
        return "0".to_string();
    }
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 1e21 {
        return format!("{n:.0}");
    }
    n.to_string()
}

fn js_or_empty(value: Option<&Value>) -> String {
    if js_truthy(value) {
        js_full_string(value)
    } else {
        String::new()
    }
}

fn or_empty_value(value: Option<&Value>) -> Value {
    if js_truthy(value) {
        value.cloned().unwrap_or_else(|| Value::String(String::new()))
    } else {
        Value::String(String::new())
    }
}

fn parse_js_number(value: &str) -> f64 {
    let t = value.trim();
    if t.is_empty() {
        return 0.0;
    }
    let lower = t.to_ascii_lowercase();
    match lower.as_str() {
        "infinity" | "+infinity" => return f64::INFINITY,
        "-infinity" => return f64::NEG_INFINITY,
        "inf" | "+inf" | "-inf" | "nan" => return f64::NAN,
        _ => {}
    }
    if let Some(hex) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        return u128::from_str_radix(hex, 16).map(|v| v as f64).unwrap_or(f64::NAN);
    }
    if let Some(bin) = t.strip_prefix("0b").or_else(|| t.strip_prefix("0B")) {
        return u128::from_str_radix(bin, 2).map(|v| v as f64).unwrap_or(f64::NAN);
    }
    if let Some(oct) = t.strip_prefix("0o").or_else(|| t.strip_prefix("0O")) {
        return u128::from_str_radix(oct, 8).map(|v| v as f64).unwrap_or(f64::NAN);
    }
    t.parse::<f64>().unwrap_or(f64::NAN)
}

fn js_number(value: Option<&Value>) -> f64 {
    match value {
        None => f64::NAN,
        Some(Value::Null) => 0.0,
        Some(Value::Bool(b)) => if *b { 1.0 } else { 0.0 },
        Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(Value::String(s)) => parse_js_number(s),
        Some(Value::Array(items)) => {
            if items.is_empty() {
                0.0
            } else if items.len() == 1 {
                js_number(items.first())
            } else {
                f64::NAN
            }
        }
        Some(Value::Object(_)) => f64::NAN,
    }
}

fn num(value: Option<&Value>) -> f64 {
    let n = js_number(value);
    if !n.is_finite() || n == 0.0 {
        0.0
    } else {
        n
    }
}

fn json_number(value: f64) -> Value {
    if !value.is_finite() {
        return Value::Null;
    }
    if value == 0.0 {
        return json!(0);
    }
    if value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_992.0 {
        return json!(value as i64);
    }
    Number::from_f64(value).map(Value::Number).unwrap_or(Value::Null)
}

fn slice_utf16(value: &str, max: usize) -> String {
    let mut used = 0;
    let mut out = String::new();
    for ch in value.chars() {
        let units = ch.len_utf16();
        if used + units > max {
            break;
        }
        used += units;
        out.push(ch);
    }
    out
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

fn read_state_section(conn: &Connection, key: &str) -> Value {
    let raw: Option<String> = conn
        .query_row("SELECT value FROM app_state WHERE key = ?", [key], |row| row.get(0))
        .optional()
        .ok()
        .flatten();
    raw.and_then(|s| serde_json::from_str::<Value>(&s).ok()).unwrap_or(Value::Null)
}

fn section_of(value: Value) -> Value {
    if value.is_object() || value.is_array() {
        value
    } else {
        json!({})
    }
}

fn write_state_section(conn: &Connection, key: &str, value: &Value) -> AppResult<()> {
    let serialized = serde_json::to_string(value).map_err(|_| AppError::internal("No se pudo guardar la sección"))?;
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, serialized, now_iso()],
    )?;
    Ok(())
}

struct ChatsState {
    data: Map<String, Value>,
    threads: Vec<Value>,
    chat_threads: Map<String, Value>,
}

fn chats_state(conn: &Connection) -> ChatsState {
    let data_section = section_of(read_state_section(conn, "chatsData"));
    let threads = match data_section.get("threads") {
        Some(Value::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    let data = match data_section {
        Value::Object(map) => map,
        Value::Array(items) => items
            .into_iter()
            .enumerate()
            .map(|(index, item)| (index.to_string(), item))
            .collect(),
        _ => Map::new(),
    };
    let chat_threads = match section_of(read_state_section(conn, "chatThreads")) {
        Value::Object(map) => map,
        _ => Map::new(),
    };
    ChatsState { data, threads, chat_threads }
}

fn conversation_index(threads: &[Value], id: Option<&Value>) -> Option<usize> {
    let key = js_or_empty(id).trim().to_uppercase();
    threads.iter().position(|thread| js_or_empty(thread.get("id")).to_uppercase() == key)
}

fn conversation_snapshot(thread: &Value) -> Value {
    json!({
        "id": or_empty_value(thread.get("id")),
        "canal": or_empty_value(thread.get("canal")),
        "participante": or_empty_value(thread.get("participante")),
        "telefono": or_empty_value(thread.get("telefono")),
        "cuenta": or_empty_value(thread.get("cuenta")),
        "estado": or_empty_value(thread.get("estado")),
        "asignado": or_empty_value(thread.get("asignado")),
        "no_leidos": json_number(num(thread.get("no_leidos"))),
        "ultimo": or_empty_value(thread.get("ultimo")),
        "ultima_fecha": or_empty_value(thread.get("ultima_fecha")),
    })
}

fn wa_recompute_counts(threads: &[Value]) -> Value {
    let mut no_leidos = 0.0;
    for thread in threads {
        no_leidos += num(thread.get("no_leidos"));
    }
    let count = |estado: &str| threads.iter().filter(|t| t.get("estado").and_then(Value::as_str) == Some(estado)).count();
    json!({
        "todos": threads.len(),
        "noLeidos": json_number(no_leidos),
        "abiertos": count("abierto"),
        "pendientes": count("pendiente"),
        "cerrados": count("cerrado"),
        "archivados": count("archivado"),
        "total": threads.len(),
        "sin_leer": json_number(no_leidos),
    })
}

fn chats_write(conn: &Connection, state: &ChatsState) -> AppResult<()> {
    let mut data = state.data.clone();
    data.insert("threads".to_string(), Value::Array(state.threads.clone()));
    data.insert("counts".to_string(), wa_recompute_counts(&state.threads));
    write_state_section(conn, "chatsData", &Value::Object(data))?;
    write_state_section(conn, "chatThreads", &Value::Object(state.chat_threads.clone()))?;
    Ok(())
}

pub fn chats_webhook_info(conn: &Connection) -> AppResult<Value> {
    let raw = raw_settings(conn);
    let s = |key: &str| raw.get(key).map(String::as_str).unwrap_or("");
    let messenger_ok = !s("meta_page_token").is_empty() && !s("meta_page_id").is_empty();
    let instagram_ok = !s("ig_token").is_empty() && !s("ig_account_id").is_empty();
    let whatsapp_ok = !s("wa_token").is_empty() && !s("wa_phone_id").is_empty();
    let phone_id: String = s("wa_phone_id").chars().filter(|c| c.is_ascii_digit()).collect();
    let dry_run = s("dry_run").to_lowercase() == "true";
    Ok(json!({
        "url": "/api/webhooks/meta",
        "verifyToken": s("meta_verify_token"),
        "firmaActiva": !s("meta_app_secret").is_empty(),
        "appId": s("meta_app_id"),
        "mode": if dry_run { "simulacion" } else { "real" },
        "canales": [
            { "key": "messenger", "label": "Messenger", "conectado": messenger_ok, "token": messenger_ok, "cuenta": s("meta_page_id") },
            { "key": "instagram", "label": "Instagram", "conectado": instagram_ok, "token": instagram_ok, "cuenta": s("ig_account_id") },
            { "key": "whatsapp", "label": "WhatsApp", "conectado": whatsapp_ok, "token": whatsapp_ok, "cuenta": phone_id },
        ],
    }))
}

pub fn chat_archive(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let mut chats = chats_state(conn);
    let Some(index) = conversation_index(&chats.threads, payload.get("id")) else {
        return Err(AppError::bad("Conversación no encontrada."));
    };
    let archivada = match payload.get("archivada") {
        Some(value) => js_truthy(Some(value)),
        None => norm_key(&js_or_empty(chats.threads[index].get("estado"))) != "archivado",
    };
    let estado = if archivada { "archivado" } else { "abierto" };
    if let Some(thread) = chats.threads[index].as_object_mut() {
        thread.insert("estado".to_string(), json!(estado));
    }
    let key = js_full_string(chats.threads[index].get("id"));
    if let Some(Value::Object(slot)) = chats.chat_threads.get_mut(&key) {
        if let Some(thread_slot) = slot.get_mut("thread") {
            if js_truthy(Some(thread_slot)) {
                if let Some(obj) = thread_slot.as_object_mut() {
                    obj.insert("estado".to_string(), json!(estado));
                }
            }
        }
    }
    let snapshot = conversation_snapshot(&chats.threads[index]);
    chats_write(conn, &chats)?;
    Ok(json!({ "ok": true, "archivada": archivada, "conversacion": snapshot }))
}

pub fn chat_delete(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let mut chats = chats_state(conn);
    let Some(index) = conversation_index(&chats.threads, payload.get("id")) else {
        return Err(AppError::bad("Conversación no encontrada."));
    };
    let removed = chats.threads.remove(index);
    let key = js_full_string(removed.get("id"));
    chats.chat_threads.remove(&key);
    chats_write(conn, &chats)?;
    let mut out = Map::new();
    out.insert("ok".to_string(), json!(true));
    if let Some(id) = removed.get("id") {
        out.insert("eliminada".to_string(), id.clone());
    }
    out.insert("total".to_string(), json!(chats.threads.len()));
    Ok(Value::Object(out))
}

enum FechaUpdate {
    Keep,
    Set(Option<Value>),
}

pub fn chat_delete_message(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let mut chats = chats_state(conn);
    let found = conversation_index(&chats.threads, payload.get("id"));
    let key = match found {
        Some(index) => js_full_string(chats.threads[index].get("id")),
        None => js_or_empty(payload.get("id")),
    };
    let Some(slot_value) = chats.chat_threads.get(&key) else {
        return Err(AppError::bad("Conversación no encontrada."));
    };
    if !js_truthy(Some(slot_value)) {
        return Err(AppError::bad("Conversación no encontrada."));
    }
    let messages = slot_value
        .get("messages")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mensaje_id = payload.get("mensajeId").filter(|v| js_truthy(Some(v)));
    let message_id = payload.get("messageId").filter(|v| js_truthy(Some(v)));
    let buscado = match mensaje_id.or(message_id) {
        Some(value) => js_full_string(Some(value)),
        None => String::new(),
    };
    let Some(index) = messages.iter().position(|message| !message.is_null() && js_full_string(message.get("id")) == buscado) else {
        return Err(AppError::bad("Mensaje no encontrado en el historial."));
    };
    let mut messages = messages;
    messages.remove(index);

    let last = messages.last().cloned();
    let (nuevo_ultimo, fecha_update) = match last.as_ref().filter(|v| js_truthy(Some(v))) {
        Some(ultimo) => (slice_utf16(&js_or_empty(ultimo.get("texto")), 120), FechaUpdate::Set(ultimo.get("fecha").cloned())),
        None => (String::new(), FechaUpdate::Keep),
    };

    if let Some(index) = found {
        if let Some(thread) = chats.threads[index].as_object_mut() {
            thread.insert("ultimo".to_string(), Value::String(nuevo_ultimo.clone()));
            match &fecha_update {
                FechaUpdate::Set(Some(value)) => {
                    thread.insert("ultima_fecha".to_string(), value.clone());
                }
                FechaUpdate::Set(None) => {
                    thread.remove("ultima_fecha");
                }
                FechaUpdate::Keep => {}
            }
        }
    }

    if let Some(Value::Object(slot)) = chats.chat_threads.get_mut(&key) {
        slot.insert("messages".to_string(), Value::Array(messages.clone()));
        if let Some(index) = found {
            if let Some(thread) = chats.threads[index].as_object() {
                if let Some(thread_slot) = slot.get_mut("thread") {
                    if js_truthy(Some(thread_slot)) {
                        if let Some(obj) = thread_slot.as_object_mut() {
                            obj.insert("ultimo".to_string(), Value::String(nuevo_ultimo.clone()));
                            match thread.get("ultima_fecha") {
                                Some(value) => {
                                    obj.insert("ultima_fecha".to_string(), value.clone());
                                }
                                None => {
                                    obj.remove("ultima_fecha");
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    chats_write(conn, &chats)?;
    Ok(json!({ "ok": true, "borrado": buscado, "quedan": messages.len() }))
}

pub fn notificaciones_data(conn: &Connection, payload: &Value, rol: &str) -> AppResult<Value> {
    if rol == "invitado" {
        return Ok(json!({ "ok": true, "items": [], "total": 0 }));
    }
    let raw_limit = num(payload.get("limite"));
    let base_limit = if raw_limit != 0.0 { raw_limit } else { 20.0 };
    let limit = base_limit.max(5.0).min(40.0).trunc() as usize;
    let chats = chats_state(conn);
    let mut items: Vec<Value> = Vec::new();
    for thread in &chats.threads {
        let sin_leer = num(thread.get("no_leidos"));
        if sin_leer == 0.0 {
            continue;
        }
        let cantidad = format_number(sin_leer);
        let participante = thread.get("participante");
        let sufijo = if js_truthy(participante) {
            format!(" de {}", js_full_string(participante))
        } else {
            String::new()
        };
        let titulo = format!(
            "{cantidad}{}{sufijo}",
            if sin_leer == 1.0 { " mensaje nuevo" } else { " mensajes nuevos" }
        );
        let ultimo = match thread.get("ultimo") {
            Some(v) if js_truthy(Some(v)) => js_full_string(Some(v)),
            _ => "Mensaje entrante".to_string(),
        };
        let id_value = thread.get("id");
        let item_id = format!("msg:{}:{cantidad}", js_full_string(id_value));
        let ruta = format!("#/chats/{}", encode_uri_component(&js_full_string(id_value)));
        items.push(json!({
            "id": item_id,
            "tipo": "mensaje",
            "canal": or_empty_value(thread.get("canal")),
            "titulo": titulo,
            "detalle": slice_utf16(&ultimo, 120),
            "cuando": or_empty_value(thread.get("ultima_fecha")),
            "ruta": ruta,
        }));
    }
    items.sort_by(|a, b| {
        let left = js_full_string(b.get("cuando"));
        let right = js_full_string(a.get("cuando"));
        left.cmp(&right)
    });
    let total = items.len();
    items.truncate(limit);
    Ok(json!({ "ok": true, "cuando": now_iso(), "total": total, "items": items }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )
        .unwrap();
        conn.execute(
            "INSERT INTO app_state (key, value, updated_at) VALUES ('chatsData', ?, ''), ('chatThreads', ?, '')",
            rusqlite::params![
                json!({
                    "threads": [
                        { "id": "CNV-4001", "canal": "whatsapp", "participante": "Ana", "estado": "abierto", "no_leidos": 2, "ultimo": "Hola", "ultima_fecha": "2026-01-02T10:00:00.000Z" },
                        { "id": "CNV-4002", "canal": "messenger", "participante": "", "estado": "archivado", "no_leidos": "1", "ultimo": "", "ultima_fecha": "2026-01-03T10:00:00.000Z" }
                    ]
                })
                .to_string(),
                json!({
                    "CNV-4001": { "thread": { "id": "CNV-4001", "estado": "abierto" }, "messages": [
                        { "id": "M1", "texto": "Hola", "fecha": "2026-01-02T10:00:00.000Z" },
                        { "id": "M2", "texto": "Adiós", "fecha": "2026-01-02T11:00:00.000Z" }
                    ] },
                    "CNV-4002": { "thread": { "id": "CNV-4002", "estado": "archivado" }, "messages": [] }
                })
                .to_string()
            ],
        )
        .unwrap();
        conn
    }

    fn read_json(conn: &Connection, key: &str) -> Value {
        let raw: String = conn.query_row("SELECT value FROM app_state WHERE key = ?", [key], |row| row.get(0)).unwrap();
        serde_json::from_str(&raw).unwrap()
    }

    #[test]
    fn webhook_info_reflects_channels_mode_and_digits() {
        let conn = setup_db();
        conn.execute_batch(
            "INSERT INTO settings VALUES ('dry_run', 'true'), ('meta_page_token', 'tok'), ('meta_page_id', 'P1'),
             ('ig_token', 'ig'), ('ig_account_id', ''), ('wa_token', 'wa'), ('wa_phone_id', '+57 300-123'),
             ('meta_verify_token', 'verify'), ('meta_app_secret', 'sec'), ('meta_app_id', 'APP');",
        )
        .unwrap();
        let info = chats_webhook_info(&conn).unwrap();
        assert_eq!(info["mode"], "simulacion");
        assert_eq!(info["verifyToken"], "verify");
        assert_eq!(info["firmaActiva"], true);
        assert_eq!(info["canales"][0]["conectado"], true);
        assert_eq!(info["canales"][1]["conectado"], false);
        assert_eq!(info["canales"][2]["conectado"], true);
        assert_eq!(info["canales"][2]["cuenta"], "57300123");
    }

    #[test]
    fn archivar_alterna_estado_y_recalcula_contadores() {
        let conn = setup_db();
        let res = chat_archive(&conn, &json!({ "id": " cnv-4001 " })).unwrap();
        assert_eq!(res["archivada"], true);
        assert_eq!(res["conversacion"]["estado"], "archivado");
        let data = read_json(&conn, "chatsData");
        assert_eq!(data["counts"]["abiertos"], 0);
        assert_eq!(data["counts"]["archivados"], 2);
        assert_eq!(data["counts"]["noLeidos"], 3);
        assert_eq!(read_json(&conn, "chatThreads")["CNV-4001"]["thread"]["estado"], "archivado");
        let res = chat_archive(&conn, &json!({ "id": "CNV-4001", "archivada": 0 })).unwrap();
        assert_eq!(res["archivada"], false);
        assert_eq!(res["conversacion"]["estado"], "abierto");
        let res = chat_archive(&conn, &json!({ "id": "CNV-4001" })).unwrap();
        assert_eq!(res["conversacion"]["estado"], "archivado");
        assert_eq!(chat_archive(&conn, &json!({ "id": "otra" })).unwrap_err().status, axum::http::StatusCode::BAD_REQUEST);
    }

    #[test]
    fn eliminar_conversacion_borra_hilo_y_recalcula() {
        let conn = setup_db();
        let res = chat_delete(&conn, &json!({ "id": "cnv-4002" })).unwrap();
        assert_eq!(res, json!({ "ok": true, "eliminada": "CNV-4002", "total": 1 }));
        let data = read_json(&conn, "chatsData");
        assert_eq!(data["threads"].as_array().unwrap().len(), 1);
        assert_eq!(data["counts"]["todos"], 1);
        assert_eq!(data["counts"]["noLeidos"], 2);
        let threads = read_json(&conn, "chatThreads");
        assert!(threads.get("CNV-4002").is_none());
        assert!(threads.get("CNV-4001").is_some());
    }

    #[test]
    fn borrar_mensaje_actualiza_ultimo_y_conteos() {
        let conn = setup_db();
        let res = chat_delete_message(&conn, &json!({ "id": "CNV-4001", "mensajeId": "M2" })).unwrap();
        assert_eq!(res, json!({ "ok": true, "borrado": "M2", "quedan": 1 }));
        let data = read_json(&conn, "chatsData");
        assert_eq!(data["threads"][0]["ultimo"], "Hola");
        assert_eq!(data["threads"][0]["ultima_fecha"], "2026-01-02T10:00:00.000Z");
        let slot = &read_json(&conn, "chatThreads")["CNV-4001"];
        assert_eq!(slot["messages"].as_array().unwrap().len(), 1);
        assert_eq!(slot["thread"]["ultimo"], "Hola");
        let res = chat_delete_message(&conn, &json!({ "id": "CNV-4001", "messageId": "M1" })).unwrap();
        assert_eq!(res["quedan"], 0);
        let data = read_json(&conn, "chatsData");
        assert_eq!(data["threads"][0]["ultimo"], "");
        assert_eq!(data["threads"][0]["ultima_fecha"], "2026-01-02T10:00:00.000Z");
        assert_eq!(chat_delete_message(&conn, &json!({ "id": "CNV-4001", "mensajeId": "M1" })).unwrap_err().message, "Mensaje no encontrado en el historial.");
        assert_eq!(chat_delete_message(&conn, &json!({ "id": "otra", "mensajeId": "M1" })).unwrap_err().message, "Conversación no encontrada.");
    }

    #[test]
    fn notificaciones_ordenan_limitan_y_excluyen_invitados() {
        let conn = setup_db();
        let out = notificaciones_data(&conn, &json!({ "limite": 1 }), "super").unwrap();
        assert_eq!(out["total"], 2);
        assert_eq!(out["items"].as_array().unwrap().len(), 2);
        assert_eq!(out["items"][0]["id"], "msg:CNV-4002:1");
        assert_eq!(out["items"][0]["titulo"], "1 mensaje nuevo");
        assert_eq!(out["items"][1]["titulo"], "2 mensajes nuevos de Ana");
        assert_eq!(out["items"][1]["ruta"], "#/chats/CNV-4001");
        let out = notificaciones_data(&conn, &json!({ "limite": 5.9 }), "super").unwrap();
        assert_eq!(out["items"].as_array().unwrap().len(), 2);
        let inv = notificaciones_data(&conn, &json!({}), "invitado").unwrap();
        assert_eq!(inv, json!({ "ok": true, "items": [], "total": 0 }));
    }
}
