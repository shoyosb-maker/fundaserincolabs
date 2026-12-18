use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{SecondsFormat, TimeZone, Utc};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Number, Value, json};

use crate::error::{AppError, AppResult};
use crate::settings::{now_iso, raw_settings};
use crate::users::js_truthy;
use crate::util::{base36, norm_key};

pub(crate) fn js_full_string(value: Option<&Value>) -> String {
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

pub(crate) fn format_number(n: f64) -> String {
    if n == 0.0 {
        return "0".to_string();
    }
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 1e21 {
        return format!("{n:.0}");
    }
    n.to_string()
}

pub(crate) fn js_or_empty(value: Option<&Value>) -> String {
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

pub(crate) fn js_number(value: Option<&Value>) -> f64 {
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

pub(crate) fn num(value: Option<&Value>) -> f64 {
    let n = js_number(value);
    if !n.is_finite() || n == 0.0 {
        0.0
    } else {
        n
    }
}

pub(crate) fn json_number(value: f64) -> Value {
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

pub(crate) fn slice_utf16(value: &str, max: usize) -> String {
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

fn prop<'a>(value: Option<&'a Value>, key: &str) -> Option<&'a Value> {
    match value {
        Some(Value::Object(map)) => map.get(key),
        _ => None,
    }
}

fn wa_digits(value: Option<&Value>) -> String {
    js_or_empty(value).chars().filter(|c| c.is_ascii_digit()).collect()
}

fn last_utf16(value: &str, max: usize) -> String {
    let units: Vec<u16> = value.encode_utf16().collect();
    if units.len() <= max {
        value.to_string()
    } else {
        String::from_utf16_lossy(&units[units.len() - max..])
    }
}

fn iso_from_millis(ms: f64) -> AppResult<String> {
    if !ms.is_finite() || ms.abs() > 8_640_000_000_000_000.0 {
        return Err(AppError::internal("Invalid time value"));
    }
    let dt = Utc.timestamp_millis_opt(ms.trunc() as i64).single().ok_or_else(|| AppError::internal("Invalid time value"))?;
    Ok(dt.to_rfc3339_opts(SecondsFormat::Millis, true))
}

fn generated_message_id(sequence: usize) -> String {
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    format!("MSG-{}-{sequence}", base36(millis).to_uppercase())
}

fn has_nonempty_length(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Array(items)) => !items.is_empty(),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Object(map)) => map.get("length").map(|v| js_truthy(Some(v))).unwrap_or(false),
        _ => false,
    }
}

fn direct_message_text(ev: &Value, message: &Value) -> String {
    if let Some(text) = prop(Some(message), "text").filter(|v| js_truthy(Some(v))) {
        return slice_utf16(&js_full_string(Some(text)), 4000);
    }
    if let Some(quick) = prop(Some(message), "quick_reply").filter(|v| js_truthy(Some(v))) {
        if let Some(payload) = prop(Some(quick), "payload").filter(|v| js_truthy(Some(v))) {
            return slice_utf16(&js_full_string(Some(payload)), 400);
        }
    }
    if let Some(attachments) = prop(Some(message), "attachments").filter(|v| js_truthy(Some(v))) {
        if has_nonempty_length(Some(attachments)) {
            let first = attachments.as_array().and_then(|items| items.first());
            let tipo = prop(first, "type").filter(|v| js_truthy(Some(v))).map(|v| js_full_string(Some(v))).unwrap_or_else(|| "archivo".to_string());
            return format!("[adjunto: {tipo}]");
        }
    }
    if let Some(postback) = prop(Some(ev), "postback").filter(|v| js_truthy(Some(v))) {
        let chosen = [prop(Some(postback), "title"), prop(Some(postback), "payload")]
            .into_iter()
            .flatten()
            .find(|v| js_truthy(Some(*v)));
        let text = chosen.map(|v| js_full_string(Some(v))).unwrap_or_else(|| "postback".to_string());
        return slice_utf16(&text, 400);
    }
    String::new()
}

fn whatsapp_message_text(message: &Value) -> String {
    if let Some(text) = prop(Some(message), "text") {
        if let Some(body) = prop(Some(text), "body").filter(|v| js_truthy(Some(v))) {
            return js_full_string(Some(body));
        }
    }
    if let Some(button) = prop(Some(message), "button").filter(|v| js_truthy(Some(v))) {
        if let Some(text) = prop(Some(button), "text").filter(|v| js_truthy(Some(v))) {
            return js_full_string(Some(text));
        }
    }
    if let Some(interactive) = prop(Some(message), "interactive").filter(|v| js_truthy(Some(v))) {
        if let Some(reply) = prop(Some(interactive), "button_reply").filter(|v| js_truthy(Some(v))) {
            if let Some(title) = prop(Some(reply), "title").filter(|v| js_truthy(Some(v))) {
                return js_full_string(Some(title));
            }
        }
        if let Some(reply) = prop(Some(interactive), "list_reply").filter(|v| js_truthy(Some(v))) {
            if let Some(title) = prop(Some(reply), "title").filter(|v| js_truthy(Some(v))) {
                return js_full_string(Some(title));
            }
        }
    }
    if let Some(document) = prop(Some(message), "document").filter(|v| js_truthy(Some(v))) {
        let filename = prop(Some(document), "filename").filter(|v| js_truthy(Some(v))).map(|v| js_full_string(Some(v))).unwrap_or_else(|| "archivo".to_string());
        let caption = prop(Some(document), "caption").filter(|v| js_truthy(Some(v))).map(|v| format!(" · {}", js_full_string(Some(v)))).unwrap_or_default();
        return format!("[documento: {filename}]{caption}");
    }
    if let Some(image) = prop(Some(message), "image").filter(|v| js_truthy(Some(v))) {
        let caption = prop(Some(image), "caption").filter(|v| js_truthy(Some(v))).map(|v| format!(" · {}", js_full_string(Some(v)))).unwrap_or_default();
        return format!("[imagen]{caption}");
    }
    if prop(Some(message), "audio").map(|v| js_truthy(Some(v))).unwrap_or(false) || prop(Some(message), "voice").map(|v| js_truthy(Some(v))).unwrap_or(false) {
        return "[audio de voz]".to_string();
    }
    if let Some(video) = prop(Some(message), "video").filter(|v| js_truthy(Some(v))) {
        let caption = prop(Some(video), "caption").filter(|v| js_truthy(Some(v))).map(|v| format!(" · {}", js_full_string(Some(v)))).unwrap_or_default();
        return format!("[video]{caption}");
    }
    if prop(Some(message), "sticker").map(|v| js_truthy(Some(v))).unwrap_or(false) {
        return "[sticker]".to_string();
    }
    if prop(Some(message), "location").map(|v| js_truthy(Some(v))).unwrap_or(false) {
        return "[ubicación]".to_string();
    }
    let tipo = prop(Some(message), "type").filter(|v| js_truthy(Some(v))).map(|v| js_full_string(Some(v))).unwrap_or_else(|| "mensaje".to_string());
    format!("[{tipo}]")
}

fn js_strict_eq(left: Option<&Value>, right: Option<&Value>) -> bool {
    match (left, right) {
        (None, None) => true,
        (Some(Value::Null), Some(Value::Null)) => true,
        (Some(Value::Bool(a)), Some(Value::Bool(b))) => a == b,
        (Some(Value::Number(a)), Some(Value::Number(b))) => a.as_f64() == b.as_f64(),
        (Some(Value::String(a)), Some(Value::String(b))) => a == b,
        _ => false,
    }
}

fn wa_next_thread_id(threads: &[Value]) -> String {
    let mut max = 4000.0f64;
    for thread in threads {
        let digits: String = js_or_empty(thread.get("id")).chars().filter(|c| c.is_ascii_digit()).collect();
        if let Ok(n) = digits.parse::<f64>() {
            if n.is_finite() && n > max {
                max = n;
            }
        }
    }
    format!("CNV-{}", format_number(max + 1.0))
}

fn chats_persist_light(conn: &Connection, state: &ChatsState) -> AppResult<()> {
    let mut data = state.data.clone();
    data.insert("threads".to_string(), Value::Array(state.threads.clone()));
    write_state_section(conn, "chatsData", &Value::Object(data))?;
    if !state.chat_threads.is_empty() {
        write_state_section(conn, "chatThreads", &Value::Object(state.chat_threads.clone()))?;
    }
    Ok(())
}

fn find_direct_thread(threads: &[Value], canal: &str, externo_id: &str) -> Option<usize> {
    threads.iter().position(|thread| {
        norm_key(&js_or_empty(thread.get("canal"))) == canal && js_or_empty(thread.get("externo_id")) == externo_id
    })
}

fn ingest_error(message: &str) -> AppError {
    AppError::internal(message.to_string())
}

fn ingest_direct_messages(conn: &Connection, data: &Value, canal: &str) -> AppResult<usize> {
    let expected = if canal == "messenger" { "page" } else { "instagram" };
    if js_or_empty(data.get("object")) != expected {
        return Ok(0);
    }
    let mut chats = chats_state(conn);
    let mut nuevos = 0usize;
    let mut cambio = false;
    let entries = data.get("entry").and_then(Value::as_array).cloned().unwrap_or_default();
    for entrada in &entries {
        let messaging = prop(Some(entrada), "messaging").and_then(Value::as_array).cloned().unwrap_or_default();
        for ev in &messaging {
            if !js_truthy(Some(ev)) {
                continue;
            }
            let Some(message) = prop(Some(ev), "message").filter(|v| js_truthy(Some(v))) else { continue };
            if prop(Some(message), "is_echo").map(|v| js_truthy(Some(v))).unwrap_or(false) {
                continue;
            }
            if ["read", "delivery", "reaction"].iter().any(|key| prop(Some(ev), key).map(|v| js_truthy(Some(v))).unwrap_or(false)) {
                continue;
            }
            let externo_id = js_or_empty(prop(prop(Some(ev), "sender"), "id"));
            if externo_id.is_empty() {
                continue;
            }
            let texto = direct_message_text(ev, message);
            if texto.is_empty() {
                continue;
            }
            let index = match find_direct_thread(&chats.threads, canal, &externo_id) {
                Some(index) => index,
                None => {
                    let id = wa_next_thread_id(&chats.threads);
                    let etiqueta = if canal == "messenger" { "Messenger" } else { "Instagram" };
                    let participante = format!("{etiqueta} · {}", last_utf16(&externo_id, 6));
                    let thread = json!({
                        "id": id,
                        "canal": canal,
                        "participante": participante,
                        "handle": externo_id,
                        "telefono": "",
                        "externo_id": externo_id,
                        "accountId": "",
                        "cuenta": "",
                        "contacto": participante,
                        "estado": "abierto",
                        "asignado": "",
                        "no_leidos": 0,
                        "ultimo": "",
                        "ultima_fecha": "",
                    });
                    chats.threads.push(thread.clone());
                    chats.chat_threads.insert(id, json!({
                        "thread": thread,
                        "messages": [],
                        "horasDesdeEntrante": 0,
                        "ventanaAbierta": true,
                        "cuentas": [],
                    }));
                    chats.threads.len() - 1
                }
            };
            let thread_id = js_full_string(chats.threads[index].get("id"));
            let autor = chats.threads[index].get("participante").cloned().unwrap_or(Value::String(String::new()));
            let mid = js_or_empty(message.get("mid"));
            let cuando = if prop(Some(ev), "timestamp").map(|v| js_truthy(Some(v))).unwrap_or(false) {
                iso_from_millis(js_number(prop(Some(ev), "timestamp")))?
            } else {
                now_iso()
            };
            let slot = chats.chat_threads.get_mut(&thread_id).ok_or_else(|| ingest_error("No se pudo leer la conversación"))?;
            let slot_obj = slot.as_object_mut().ok_or_else(|| ingest_error("No se pudo leer la conversación"))?;
            let mut messages = slot_obj.get("messages").and_then(Value::as_array).cloned().unwrap_or_default();
            if !mid.is_empty() && messages.iter().any(|m| js_truthy(Some(m)) && m.get("externo_msg_id").and_then(Value::as_str) == Some(mid.as_str())) {
                continue;
            }
            let registro = json!({
                "id": generated_message_id(messages.len() + 1),
                "conversationId": thread_id,
                "canal": canal,
                "direccion": "entrante",
                "autor": autor,
                "texto": texto,
                "adjunto": "",
                "externo_msg_id": mid,
                "estado": "recibido",
                "fecha": cuando,
                "meta": "",
            });
            messages.push(registro);
            slot_obj.insert("messages".to_string(), Value::Array(messages));
            if !slot_obj.get("thread").map(|v| js_truthy(Some(v))).unwrap_or(false) {
                slot_obj.insert("thread".to_string(), json!({}));
            }
            if let Some(Value::Object(slot_thread)) = slot_obj.get_mut("thread") {
                let no_leidos = num(slot_thread.get("no_leidos")) + 1.0;
                slot_thread.insert("ultimo".to_string(), Value::String(texto.clone()));
                slot_thread.insert("ultima_fecha".to_string(), Value::String(cuando.clone()));
                slot_thread.insert("estado".to_string(), json!("abierto"));
                slot_thread.insert("no_leidos".to_string(), json_number(no_leidos));
            }
            slot_obj.insert("horasDesdeEntrante".to_string(), json!(0));
            slot_obj.insert("ventanaAbierta".to_string(), json!(true));
            if let Some(thread_obj) = chats.threads[index].as_object_mut() {
                let no_leidos = num(thread_obj.get("no_leidos")) + 1.0;
                thread_obj.insert("ultimo".to_string(), Value::String(texto));
                thread_obj.insert("ultima_fecha".to_string(), Value::String(cuando));
                thread_obj.insert("estado".to_string(), json!("abierto"));
                thread_obj.insert("no_leidos".to_string(), json_number(no_leidos));
            }
            nuevos += 1;
            cambio = true;
        }
    }
    if cambio {
        chats_persist_light(conn, &chats)?;
    }
    Ok(nuevos)
}

fn ingest_whatsapp_messages(conn: &Connection, data: &Value) -> AppResult<usize> {
    if js_or_empty(data.get("object")) != "whatsapp_business_account" {
        return Ok(0);
    }
    let mut chats = chats_state(conn);
    let mut nuevos = 0usize;
    let mut cambio = false;
    let entries = data.get("entry").and_then(Value::as_array).cloned().unwrap_or_default();
    for entrada in &entries {
        let changes = prop(Some(entrada), "changes").and_then(Value::as_array).cloned().unwrap_or_default();
        for change in &changes {
            let Some(valor) = prop(Some(change), "value").filter(|v| js_truthy(Some(v))) else { continue };
            let Some(messages) = prop(Some(valor), "messages").and_then(Value::as_array).cloned() else { continue };
            if messages.is_empty() {
                continue;
            }
            let contactos = prop(Some(valor), "contacts").and_then(Value::as_array).cloned().unwrap_or_default();
            for msg in &messages {
                let from = prop(Some(msg), "from").filter(|v| js_truthy(Some(v)));
                let fallback = prop(contactos.first(), "wa_id");
                let tel = wa_digits(from.or(fallback));
                if tel.is_empty() {
                    continue;
                }
                let chosen = contactos
                    .iter()
                    .find(|c| wa_digits(prop(Some(c), "wa_id")) == tel)
                    .or_else(|| contactos.first());
                let perfil = prop(chosen, "profile").filter(|v| js_truthy(Some(v)));
                let nombre_raw = prop(perfil, "name").map(|v| js_or_empty(Some(v))).unwrap_or_default();
                let nombre_trim = nombre_raw.trim();
                let nombre = if nombre_trim.is_empty() { format!("+{tel}") } else { nombre_trim.to_string() };
                let index = match chats.threads.iter().position(|t| wa_digits(t.get("telefono")) == tel) {
                    Some(index) => index,
                    None => {
                        let id = wa_next_thread_id(&chats.threads);
                        let cuenta: Option<(String, String)> = conn
                            .query_row(
                                "SELECT id, nombre FROM accounts WHERE REPLACE(REPLACE(REPLACE(telefono, ' ', ''), '-', ''), '+', '') = ?",
                                [&tel],
                                |row| {
                                    Ok((
                                        row.get::<_, Option<String>>(0)?.unwrap_or_default(),
                                        row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                                    ))
                                },
                            )
                            .optional()?;
                        let account_id = cuenta.as_ref().map(|c| c.0.clone()).unwrap_or_default();
                        let cuenta_nombre = cuenta.as_ref().map(|c| c.1.clone()).unwrap_or_default();
                        let thread = json!({
                            "id": id,
                            "canal": "whatsapp",
                            "participante": nombre,
                            "handle": format!("+{tel}"),
                            "telefono": tel,
                            "accountId": account_id,
                            "cuenta": cuenta_nombre,
                            "contacto": nombre,
                            "estado": "abierto",
                            "asignado": "",
                            "no_leidos": 0,
                            "ultimo": "",
                            "ultima_fecha": "",
                        });
                        chats.threads.push(thread.clone());
                        chats.chat_threads.insert(id, json!({
                            "thread": thread,
                            "messages": [],
                            "horasDesdeEntrante": 0,
                            "ventanaAbierta": true,
                            "cuentas": [],
                        }));
                        chats.threads.len() - 1
                    }
                };
                let thread_id = js_full_string(chats.threads[index].get("id"));
                if !chats.chat_threads.get(&thread_id).map(|v| js_truthy(Some(v))).unwrap_or(false) {
                    chats.chat_threads.insert(thread_id.clone(), json!({
                        "thread": chats.threads[index].clone(),
                        "messages": [],
                    }));
                }
                let slot = chats.chat_threads.get_mut(&thread_id).ok_or_else(|| ingest_error("No se pudo leer la conversación"))?;
                let slot_obj = slot.as_object_mut().ok_or_else(|| ingest_error("No se pudo leer la conversación"))?;
                let mut messages = slot_obj.get("messages").and_then(Value::as_array).cloned().unwrap_or_default();
                if messages.iter().any(|m| js_truthy(Some(m)) && js_strict_eq(m.get("externo_msg_id"), msg.get("id"))) {
                    continue;
                }
                let texto = whatsapp_message_text(msg);
                let cuando = if prop(Some(msg), "timestamp").map(|v| js_truthy(Some(v))).unwrap_or(false) {
                    iso_from_millis(js_number(prop(Some(msg), "timestamp")) * 1000.0)?
                } else {
                    now_iso()
                };
                let audio_meta = prop(Some(msg), "audio").filter(|v| js_truthy(Some(v))).or_else(|| prop(Some(msg), "voice").filter(|v| js_truthy(Some(v))));
                let audio_id = prop(audio_meta, "id").map(|v| js_truthy(Some(v))).unwrap_or(false);
                let meta = if audio_id { "Audio de voz · transcribiendo…" } else { "" };
                let registro = json!({
                    "id": generated_message_id(messages.len() + 1),
                    "conversationId": thread_id,
                    "canal": "whatsapp",
                    "direccion": "entrante",
                    "autor": nombre,
                    "texto": texto,
                    "adjunto": "",
                    "externo_msg_id": js_or_empty(prop(Some(msg), "id")),
                    "estado": "recibido",
                    "fecha": cuando,
                    "meta": meta,
                });
                messages.push(registro);
                slot_obj.insert("messages".to_string(), Value::Array(messages));
                if !slot_obj.get("thread").map(|v| js_truthy(Some(v))).unwrap_or(false) {
                    slot_obj.insert("thread".to_string(), json!({}));
                }
                if let Some(Value::Object(slot_thread)) = slot_obj.get_mut("thread") {
                    let no_leidos = num(slot_thread.get("no_leidos")) + 1.0;
                    slot_thread.insert("ultimo".to_string(), Value::String(texto.clone()));
                    slot_thread.insert("ultima_fecha".to_string(), Value::String(cuando.clone()));
                    slot_thread.insert("estado".to_string(), json!("abierto"));
                    slot_thread.insert("no_leidos".to_string(), json_number(no_leidos));
                }
                if let Some(thread_obj) = chats.threads[index].as_object_mut() {
                    let no_leidos = num(thread_obj.get("no_leidos")) + 1.0;
                    thread_obj.insert("ultimo".to_string(), Value::String(texto));
                    thread_obj.insert("ultima_fecha".to_string(), Value::String(cuando));
                    thread_obj.insert("estado".to_string(), json!("abierto"));
                    thread_obj.insert("no_leidos".to_string(), json_number(no_leidos));
                }
                nuevos += 1;
                cambio = true;
            }
        }
    }
    if cambio {
        let counts = wa_recompute_counts(&chats.threads);
        chats.data.insert("counts".to_string(), counts);
        if let Some(Value::Array(canales)) = chats.data.get("canales").cloned() {
            let actualizados: Vec<Value> = canales
                .into_iter()
                .map(|canal| {
                    let mut obj = match canal {
                        Value::Object(map) => map,
                        _ => Map::new(),
                    };
                    let hilos = chats
                        .threads
                        .iter()
                        .filter(|t| js_strict_eq(t.get("canal"), obj.get("key")))
                        .count();
                    obj.insert("hilos".to_string(), json!(hilos));
                    Value::Object(obj)
                })
                .collect();
            chats.data.insert("canales".to_string(), Value::Array(actualizados));
        }
        chats_persist_light(conn, &chats)?;
    }
    Ok(nuevos)
}

pub(crate) fn webhook_ingest(conn: &Connection, object_type: &str, data: &Value) -> AppResult<usize> {
    match object_type {
        "whatsapp_business_account" => ingest_whatsapp_messages(conn, data),
        "page" => ingest_direct_messages(conn, data, "messenger"),
        "instagram" => ingest_direct_messages(conn, data, "instagram"),
        _ => Ok(0),
    }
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
