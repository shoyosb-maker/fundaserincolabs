use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use rusqlite::OptionalExtension;
use serde_json::{Map, Value, json};

use crate::ai_extra;
use crate::meta_ops;
use crate::settings::{now_iso, raw_settings};
use crate::state::AppState;

static COMMAND_BUDGET: LazyLock<Mutex<HashMap<String, Vec<Instant>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn state_json(conn: &rusqlite::Connection, key: &str) -> Value {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = ?", [key], |r| r.get(0)).optional().ok().flatten();
    raw.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_else(|| if key == "chatThreads" { json!({}) } else { json!({"threads": []}) })
}

fn save_chats(conn: &rusqlite::Connection, data: &Value, threads: &Value) {
    let stamp = now_iso();
    for (key, value) in [("chatsData", data), ("chatThreads", threads)] {
        let _ = conn.execute("INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", rusqlite::params![key, value.to_string(), stamp]);
    }
}

fn value_text(v: Option<&Value>) -> String {
    match v { Some(Value::String(s)) => s.clone(), Some(Value::Null) | None => String::new(), Some(x) => x.to_string() }
}

fn digits(v: &str) -> String { v.chars().filter(|c| c.is_ascii_digit()).collect() }

struct AudioTask { thread_id: String, msg_id: String, media_id: String, mime: String }
struct DirectTask { canal: String, externo_id: String }
struct CommandTask { thread_id: String, telefono: String, texto: String }

fn collect(conn: &rusqlite::Connection, data: &Value) -> (Vec<AudioTask>, Vec<DirectTask>, Vec<CommandTask>) {
    let chats = state_json(conn, "chatsData"); let slots = state_json(conn, "chatThreads"); let r = raw_settings(conn);
    let threads = chats.get("threads").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut audios = Vec::new(); let mut directs = Vec::new(); let mut commands = Vec::new();
    let authorized: Vec<String> = r.get("wa_command_phones").map(|s| s.split(|c| c == ',' || c == ';' || c == '\n').map(digits).filter(|d| d.len() >= 8).collect()).unwrap_or_default();
    for entry in data.get("entry").and_then(Value::as_array).cloned().unwrap_or_default() {
        for msg in entry.pointer("/changes/0/value/messages").and_then(Value::as_array).cloned().unwrap_or_default() {
            let tel = digits(&value_text(msg.get("from"))); let external = value_text(msg.get("id"));
            let Some(thread) = threads.iter().find(|t| digits(&value_text(t.get("telefono"))) == tel && !tel.is_empty()) else { continue };
            let tid = value_text(thread.get("id"));
            let Some(slot) = slots.get(&tid) else { continue };
            let Some(record) = slot.get("messages").and_then(Value::as_array).and_then(|m| m.iter().find(|m| value_text(m.get("externo_msg_id")) == external)) else { continue };
            let msg_id = value_text(record.get("id"));
            if let Some(media_id) = msg.pointer("/audio/id").or_else(|| msg.pointer("/voice/id")).and_then(Value::as_str).filter(|s| !s.is_empty()) {
                audios.push(AudioTask { thread_id: tid.clone(), msg_id, media_id: media_id.to_string(), mime: msg.pointer("/audio/mime_type").or_else(|| msg.pointer("/voice/mime_type")).and_then(Value::as_str).unwrap_or("audio/ogg").to_string() });
            }
            if let Some(texto) = msg.pointer("/text/body").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                if authorized.contains(&tel) { commands.push(CommandTask { thread_id: tid.clone(), telefono: tel.clone(), texto: texto.to_string() }); }
            }
        }
        let mut seen = Vec::new();
        for ev in entry.get("messaging").and_then(Value::as_array).cloned().unwrap_or_default() {
            if ev.pointer("/message/is_echo").and_then(Value::as_bool) == Some(true) || ev.get("read").is_some() || ev.get("delivery").is_some() || ev.get("reaction").is_some() { continue; }
            let id = value_text(ev.pointer("/sender/id")); if id.is_empty() || seen.contains(&id) { continue; }
            let canal = if value_text(data.get("object")) == "instagram" { "instagram" } else { "messenger" };
            seen.push(id.clone()); directs.push(DirectTask { canal: canal.to_string(), externo_id: id });
        }
    }
    (audios, directs, commands)
}

async fn download_audio(token: &str, media_id: &str) -> Result<(Vec<u8>, String), String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(60)).build().map_err(|e| e.to_string())?;
    let info = client.get(format!("https://graph.facebook.com/v20.0/{media_id}")).bearer_auth(token).send().await.map_err(|e| format!("No se pudo consultar el audio en Meta: {e}"))?;
    let status = info.status(); let data: Value = info.json().await.unwrap_or(Value::Null);
    let url = data.get("url").and_then(Value::as_str).ok_or_else(|| format!("Meta no entregó el audio: {}", data.pointer("/error/message").and_then(Value::as_str).unwrap_or("sin detalle")))?;
    if !status.is_success() { return Err(format!("Meta no entregó el audio: {}", data.pointer("/error/message").and_then(Value::as_str).unwrap_or("sin detalle"))); }
    let bin = client.get(url).bearer_auth(token).send().await.map_err(|e| format!("No se pudo descargar el audio de Meta: {e}"))?;
    let st = bin.status(); let mime = data.get("mime_type").and_then(Value::as_str).unwrap_or("audio/ogg").to_string();
    if !st.is_success() { return Err(format!("Meta rechazó la descarga del audio ({}).", st.as_u16())); }
    bin.bytes().await.map(|b| (b.to_vec(), mime)).map_err(|e| format!("No se pudo descargar el audio de Meta: {e}"))
}

fn extension(mime: &str) -> &'static str {
    let m = mime.to_lowercase(); if m.contains("webm") { "webm" } else if m.contains("mpeg") || m.contains("mp3") { "mp3" } else if m.contains("wav") { "wav" } else if m.contains("mp4") || m.contains("m4a") { "m4a" } else if m.contains("amr") { "amr" } else if m.contains("opus") { "opus" } else { "ogg" }
}

async fn transcribe_task(state: &AppState, task: AudioTask) {
    use base64::Engine;
    let token = state.db.with_conn_app(|c| Ok(raw_settings(c).get("wa_token").cloned().unwrap_or_default())).unwrap_or_default();
    let result = if token.is_empty() { Err("Falta el Access Token de WhatsApp en Ajustes.".to_string()) } else { download_audio(&token, &task.media_id).await };
    let (texto, meta, existing) = match result {
        Err(err) => ("[audio de voz]".to_string(), format!("No se pudo transcribir: {err}"), String::new()),
        Ok((bytes, mime)) => {
            let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
            let ext = extension(&mime);
            let tr = state.db.with_conn_app(|conn| {
                let payload = json!({"audioBase64": encoded, "mime": mime, "ext": ext, "nombre": format!("audio-{}.{}", task.msg_id, ext)});
                tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(ai_extra::transcribe_buffer(conn, &payload)))
            });
            let tr = match tr { Ok(v) => v, Err(e) => return record_failure(state, &task, &e.message) };
            if tr.get("ok") == Some(&Value::Bool(true)) {
                let provider = value_text(tr.get("providerLabel")); let text = value_text(tr.get("texto"));
                let _ = state.db.with_conn_app(|conn| {
                    let _ = crate::attachments::create_attachment(conn, &state.config.files_dir, &json!({"scope": "chat", "refId": task.thread_id, "nombre": format!("audio-{}.{}", task.msg_id, ext), "mime": mime, "data": format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes))}));
                    Ok(())
                });
                (text, format!("Transcrito con {provider}"), String::new())
            } else { ("[audio de voz]".to_string(), format!("No se pudo transcribir: {}", value_text(tr.get("error"))), String::new()) }
        }
    };
    let _ = state.db.with_conn_app(|conn| {
        let mut data = state_json(conn, "chatsData"); let mut slots = state_json(conn, "chatThreads");
        if let Some(msg) = slots.get_mut(&task.thread_id).and_then(|s| s.get_mut("messages")).and_then(Value::as_array_mut).and_then(|m| m.iter_mut().find(|m| value_text(m.get("id")) == task.msg_id)) {
            if let Some(o) = msg.as_object_mut() { let _ = existing; o.insert("texto".into(), json!(texto.chars().take(4000).collect::<String>())); o.insert("meta".into(), json!(meta)); }
            if let Some(thread) = data.get_mut("threads").and_then(Value::as_array_mut).and_then(|t| t.iter_mut().find(|t| value_text(t.get("id")) == task.thread_id)).and_then(Value::as_object_mut) { thread.insert("ultimo".into(), json!(texto.chars().take(120).collect::<String>())); }
            if let Some(st) = slots.get_mut(&task.thread_id).and_then(|s| s.get_mut("thread")).and_then(Value::as_object_mut) { st.insert("ultimo".into(), json!(texto.chars().take(120).collect::<String>())); }
            save_chats(conn, &data, &slots);
        }
        Ok(())
    });
}

fn record_failure(state: &AppState, task: &AudioTask, error: &str) {
    let _ = state.db.with_conn_app(|conn| {
        let data = state_json(conn, "chatsData"); let mut slots = state_json(conn, "chatThreads");
        if let Some(msg) = slots.get_mut(&task.thread_id).and_then(|s| s.get_mut("messages")).and_then(Value::as_array_mut).and_then(|m| m.iter_mut().find(|m| value_text(m.get("id")) == task.msg_id)).and_then(Value::as_object_mut) { msg.insert("texto".into(), json!("[audio de voz]")); msg.insert("meta".into(), json!(format!("No se pudo transcribir: {error}"))); }
        save_chats(conn, &data, &slots); Ok(())
    });
}

async fn refresh_profile(state: &AppState, task: DirectTask) {
    let token = state.db.with_conn_app(|c| { let r = raw_settings(c); Ok(r.get(if task.canal == "instagram" { "ig_token" } else { "meta_page_token" }).cloned().unwrap_or_default()) }).unwrap_or_default();
    if token.trim().is_empty() { return; }
    let Ok(client) = reqwest::Client::builder().timeout(Duration::from_secs(8)).build() else { return };
    let Ok(res) = client.get(format!("https://graph.facebook.com/v20.0/{}", task.externo_id)).query(&[("fields", "name,username"), ("access_token", token.as_str())]).send().await else { return };
    if !res.status().is_success() { return; }
    let data: Value = res.json().await.unwrap_or(Value::Null);
    let name = data.get("name").or_else(|| data.get("username")).and_then(Value::as_str).unwrap_or("").trim().chars().take(120).collect::<String>();
    if name.is_empty() { return; }
    let _ = state.db.with_conn_app(|conn| {
        let mut chats = state_json(conn, "chatsData"); let mut slots = state_json(conn, "chatThreads");
        if let Some(thread) = chats.get_mut("threads").and_then(Value::as_array_mut).and_then(|ts| ts.iter_mut().find(|t| value_text(t.get("canal")) == task.canal && value_text(t.get("externo_id")) == task.externo_id)).and_then(Value::as_object_mut) {
            let id = value_text(thread.get("id"));
            thread.insert("participante".into(), json!(name)); thread.insert("contacto".into(), json!(name));
            if let Some(t) = slots.get_mut(&id).and_then(|s| s.get_mut("thread")).and_then(Value::as_object_mut) { t.insert("participante".into(), json!(name)); t.insert("contacto".into(), json!(name)); }
            save_chats(conn, &chats, &slots);
        }
        Ok(())
    });
}

async fn run_command(state: &AppState, task: CommandTask, actor: Option<&crate::users::PublicUser>) {
    let allowed = { let mut budget = COMMAND_BUDGET.lock().unwrap(); let list = budget.entry(task.telefono.clone()).or_default(); list.retain(|t| t.elapsed() < Duration::from_secs(3600)); if list.len() >= 30 { false } else { list.push(Instant::now()); true } };
    let (reply, simulated_note, dry) = if !allowed {
        ("Demasiadas órdenes seguidas. Espera unos minutos.".to_string(), "Límite de 30 órdenes por hora".to_string(), true)
    } else {
        let dry = state.db.with_conn_app(|c| Ok(raw_settings(c).get("dry_run").map(|v| v != "false").unwrap_or(true))).unwrap_or(true);
        let res = state.db.with_conn_app(|conn| {
            let payload = json!({"history": [{"role": "user", "content": task.texto}], "attachments": [], "entorno": if dry { "simulacion" } else { "real" }});
            tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(ai_extra::agent(conn, &payload, actor, &state.config.root_dir)))
        });
        let reply = match res { Ok(v) => value_text(v.get("reply")).chars().take(3900).collect::<String>(), Err(e) => format!("No pude procesar la orden: {}", e.message) };
        (reply, if dry { "Modo simulación: la respuesta no salió de Meta.".to_string() } else { String::new() }, dry)
    };
    let mut estado = if dry { "simulado".to_string() } else { "error".to_string() }; let mut msg_meta = simulated_note; let mut external = String::new();
    if !dry && allowed {
        let envio = state.db.with_conn_app(|conn| { let payload = json!({"canal": "whatsapp", "destino": task.telefono, "texto": reply}); tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(meta_ops::deliver_chat_message(conn, &payload))) }).unwrap_or_else(|e| json!({"ok": false, "error": e.message}));
        if envio.get("ok") == Some(&Value::Bool(true)) { estado = "enviado".into(); external = value_text(envio.get("mensaje_id")); } else { msg_meta = value_text(envio.get("error")); if msg_meta.is_empty() { msg_meta = "No se pudo enviar la respuesta".into(); } }
    }
    let _ = state.db.with_conn_app(|conn| {
        let mut chats = state_json(conn, "chatsData"); let mut slots = state_json(conn, "chatThreads"); let stamp = now_iso();
        if let Some(slot) = slots.get_mut(&task.thread_id).and_then(Value::as_object_mut) {
            let id = format!("MSG-{}", crate::util::base36(chrono::Utc::now().timestamp_millis() as u128).to_uppercase());
            if let Some(messages) = slot.get_mut("messages").and_then(Value::as_array_mut) {
                messages.push(json!({"id": id, "conversationId": task.thread_id, "canal": "whatsapp", "direccion": "saliente", "autor": "Agente IA", "texto": reply, "adjunto": "", "externo_msg_id": external, "estado": estado, "fecha": stamp, "meta": msg_meta}));
            }
            if let Some(th) = slot.get_mut("thread").and_then(Value::as_object_mut) { th.insert("ultimo".into(), json!(reply.chars().take(120).collect::<String>())); th.insert("ultima_fecha".into(), json!(stamp)); th.insert("no_leidos".into(), json!(0)); }
            if let Some(th) = chats.get_mut("threads").and_then(Value::as_array_mut).and_then(|ts| ts.iter_mut().find(|t| value_text(t.get("id")) == task.thread_id)).and_then(Value::as_object_mut) { th.insert("ultimo".into(), json!(reply.chars().take(120).collect::<String>())); th.insert("ultima_fecha".into(), json!(stamp)); th.insert("no_leidos".into(), json!(0)); }
            let mut data_obj: Map<String, Value> = chats.as_object().cloned().unwrap_or_default();
            if let Some(counts) = data_obj.get_mut("counts").and_then(Value::as_object_mut) { counts.insert("noLeidos".into(), json!(0)); counts.insert("sin_leer".into(), json!(0)); }
            save_chats(conn, &Value::Object(data_obj), &slots);
        }
        Ok(())
    });
}

/// Trabajo en segundo plano posterior al 200 del webhook de Meta.
pub async fn process_webhook(state: AppState, raw_data: Value) {
    let collected = state.db.with_conn_app(|conn| Ok(collect(conn, &raw_data))).unwrap_or((Vec::new(), Vec::new(), Vec::new()));
    let (audios, directs, commands) = collected;
    for audio in audios { transcribe_task(&state, audio).await; }
    for direct in directs { refresh_profile(&state, direct).await; }
    for command in commands {
        let pid = command.thread_id.clone(); let _ = pid;
        run_command(&state, command, None).await;
    }
}
