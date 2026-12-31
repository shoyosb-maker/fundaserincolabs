use std::time::Duration;

use base64::Engine;
use rusqlite::Connection;
use serde_json::{Value, json};

use crate::ai_core;
use crate::chats::{js_or_empty, js_full_string};
use crate::error::{AppError, AppResult};
use crate::settings::{now_iso, raw_settings};
use crate::users::PublicUser;

const SYSTEM: &str = "Eres el asistente del CRM Fundaserinco. Responde en español, con precisión y sin inventar datos.";

fn last_user(payload: &Value) -> String {
    let history = payload.get("history").and_then(Value::as_array).cloned().unwrap_or_default();
    let clean: Vec<&Value> = history.iter().filter(|m| (m.get("role").and_then(Value::as_str) == Some("user") || m.get("role").and_then(Value::as_str) == Some("assistant")) && m.get("content").map(|c| crate::users::js_truthy(Some(c))).unwrap_or(false)).collect();
    let tail = if clean.len() > 16 { &clean[clean.len() - 16..] } else { &clean[..] };
    tail.iter().map(|m| format!("{}: {}", js_or_empty(m.get("role")), js_full_string(m.get("content")).chars().take(4000).collect::<String>())).collect::<Vec<_>>().join("\n")
}

fn pick_tier(text: &str) -> &'static str {
    let lower = text.to_lowercase();
    if text.chars().count() > 220 || ["analiza", "análisis", "informe", "reporte", "estrategia", "planea", "compara", "explica", "recomienda", "prioriza", "optimiza", "diagnóstico", "resume"].iter().any(|h| lower.contains(h)) || text.matches('?').count() > 1 { "smart" } else { "fast" }
}

/// Conversación con el proveedor configurado. El bucle de herramientas del
/// agente Node aún no está portado; se devuelve la lista de pasos vacía.
pub async fn agent(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &std::path::Path) -> AppResult<Value> {
    let prompt = last_user(payload);
    if prompt.trim().is_empty() { return Err(AppError::bad("Escribe un mensaje para la IA")); }
    let requested_env = js_or_empty(payload.get("entorno")).to_lowercase();
    let entorno = if requested_env == "real" || requested_env == "simulacion" { requested_env } else { String::new() };
    let ask_env = entorno.is_empty();
    let tier = pick_tier(js_full_string(payload.pointer("/history/-1/content")).as_str());
    let raw = raw_settings(conn);
    let provider = raw.get("ai_provider").map(String::as_str).filter(|p| !p.is_empty()).unwrap_or("deepseek").to_string();
    let info = ai_core::provider_public(&provider);
    let label = info["label"].as_str().unwrap_or("DeepSeek");
    let key_name = format!("ai_key_{provider}");
    if raw.get(&key_name).map(|k| k.trim().is_empty()).unwrap_or(true) {
        return Err(AppError::bad(format!("Falta la API key de IA. Cárgala en Ajustes → Inteligencia artificial (proveedor: {label}).")));
    }
    let note = if entorno.is_empty() { " [Entorno de datos sin definir: pregunta al usuario si quiere trabajar con datos reales o de simulación.]" } else { "" };
    if !ask_env {
        let sys = format!("{SYSTEM}{note} Entorno activo: {}. Usa las herramientas disponibles cuando necesites datos reales del CRM.", if entorno == "real" { "DATOS REALES" } else { "DATOS DE SIMULACIÓN" });
        let result = crate::ai_tools::run(conn, &sys, payload.get("history").unwrap_or(&json!([])), actor, root, tier).await?;
        let steps = result.get("steps").cloned().unwrap_or(json!([]));
        let input = result.get("inputTokens").and_then(Value::as_i64).unwrap_or(0); let output = result.get("outputTokens").and_then(Value::as_i64).unwrap_or(0);
        let usage = json!({"prompt": input, "completion": output});
        return Ok(json!({"ok": true, "reply": result.get("reply").cloned().unwrap_or(json!("")), "adjuntos": [], "provider": provider, "providerLabel": label, "model": ai_core::model_for_task(conn, &provider, tier), "tier": tier, "tarea": if ask_env { "fast" } else { tier }, "entorno": entorno, "askEnv": false, "steps": steps, "changed": result.get("changed").cloned().unwrap_or(json!(false)), "usage": usage}));
    }
    let res = ai_core::call_text(conn, "agente", &format!("{SYSTEM}{note}"), &prompt, actor).await;
    if !res.get("ok").and_then(Value::as_bool).unwrap_or(false) { return Err(AppError::bad(js_or_empty(res.get("error")))); }
    let model = res.get("model").cloned().unwrap_or(Value::Null);
    let reply = js_or_empty(res.get("text"));
    let tokens = ((prompt.chars().count() + reply.chars().count()) as f64 / 4.0).round() as i64;
    Ok(json!({"ok": true, "reply": reply, "adjuntos": [], "provider": provider, "providerLabel": label, "model": model, "tier": tier, "tarea": tier, "entorno": entorno, "askEnv": ask_env, "steps": [], "changed": false, "usage": {"inputTokens": (prompt.chars().count() as f64 / 4.0).round() as i64, "outputTokens": (reply.chars().count() as f64 / 4.0).round() as i64, "totalTokens": tokens}}))
}

/// Cliente simulado de la Academia: conversación de rol para practicar ventas.
pub async fn academia_chat(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let esc = payload.get("escenario").cloned().unwrap_or(Value::Null);
    let field = |key: &str, max: usize| -> String {
        js_or_empty(esc.get(key)).trim().chars().take(max).collect::<String>()
    };
    let empresa = {
        let v = field("empresa", 160);
        if v.is_empty() { "una empresa colombiana".to_string() } else { v }
    };
    let contacto = {
        let v = field("contacto", 120);
        if v.is_empty() { "el gerente".to_string() } else { v }
    };
    let cargo = {
        let v = field("cargo", 120);
        if v.is_empty() { "gerente".to_string() } else { v }
    };
    let contexto = field("contexto", 1600);
    let apertura = field("apertura", 600);
    let history = payload.get("history").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut lines: Vec<String> = Vec::new();
    let mut hay_usuario = false;
    for m in history.iter().rev().take(14).rev() {
        let role = m.get("role").and_then(Value::as_str).unwrap_or("");
        if role != "user" && role != "assistant" && role != "client" { continue; }
        let content = js_full_string(m.get("content"));
        let content = content.trim();
        if content.is_empty() { continue; }
        let recorte: String = content.chars().take(1200).collect();
        if role == "user" { hay_usuario = true; lines.push(format!("COMERCIAL: {recorte}")); }
        else { lines.push(format!("CLIENTE: {recorte}")); }
    }
    if lines.is_empty() || !hay_usuario { return Err(AppError::bad("Escribe un mensaje para el cliente")); }
    let transcript = lines.join("\n\n");
    let mut system = String::from(
        "Eres un cliente simulado en un juego de rol de capacitación comercial de Fundaserinco (seguridad electrónica, CCTV, control de acceso, redes y soluciones tecnológicas en Colombia).\n\
         Nunca digas que eres una IA, un modelo o un asistente. Responde siempre en primera persona y en español, como el contacto indicado.\n"
    );
    system.push_str(&format!("Tu personaje: {contacto}, {cargo} de {empresa}.\n"));
    if !contexto.is_empty() { system.push_str(&format!("Contexto y situación real de tu empresa: {contexto}\n")); }
    if !apertura.is_empty() { system.push_str(&format!("Tu primer mensaje al comercial fue: {apertura}\n")); }
    system.push_str(
        "Reglas del personaje:\n\
         - Eres un comprador ocupado, escéptico pero abierto si el comercial genera confianza. No des toda la información de una vez: entrega un dato o una preocupación por respuesta y espera la siguiente pregunta.\n\
         - Si el comercial pregunta por dolor, impacto, alcance, decisor, urgencia o presupuesto, responde con información concreta y coherente con tu contexto (puedes inventar detalles realistas del sector).\n\
         - Si el comercial salta directo a precio, promete resultados imposibles, presiona o no escucha, reacciona con cautela o desconfianza, sin ser irrespetuoso.\n\
         - Si el comercial hace preguntas abiertas, valida lo que dijiste y propone un siguiente paso concreto (diagnóstico, levantamiento, visita, reunión con fecha o propuesta), muéstrate cada vez más dispuesto a avanzar.\n\
         - No ofrezcas precios ni cierres el negocio tú mismo; eres el cliente. No prometas nada en nombre de Fundaserinco.\n\
         - Responde en 1 a 3 frases naturales (máximo 65 palabras), sin listas ni viñetas, salvo que sea imprescindible. Mantén el hilo de la conversación."
    );
    let res = ai_core::call_text(conn, "academia", &system, &transcript, actor).await;
    if !res.get("ok").and_then(Value::as_bool).unwrap_or(false) {
        let msg = js_or_empty(res.get("error"));
        return Err(AppError::bad(if msg.trim().is_empty() { "La IA no está disponible en este momento".to_string() } else { msg }));
    }
    let reply = js_or_empty(res.get("text")).trim().to_string();
    if reply.is_empty() { return Err(AppError::bad("La IA no devolvió respuesta")); }
    let model = res.get("model").cloned().unwrap_or(Value::Null);
    Ok(json!({"ok": true, "reply": reply, "model": model}))
}

fn audio_format(mime: &str, ext: &str) -> &'static str {
    let m = mime.to_lowercase(); let e = ext.to_lowercase();
    if m.contains("webm") || e == "webm" || e == "weba" { "webm" } else if m.contains("ogg") || e == "ogg" || e == "oga" { "ogg" } else if m.contains("opus") || e == "opus" { "opus" } else if m.contains("mpeg") || m.contains("mp3") || e == "mp3" { "mp3" } else if m.contains("wav") || e == "wav" { "wav" } else if m.contains("flac") || e == "flac" { "flac" } else if m.contains("mp4") || m.contains("m4a") || m.contains("aac") || e == "m4a" { "m4a" } else if m.contains("amr") || e == "amr" { "amr" } else { "mp3" }
}

fn qwen_text(data: &Value) -> String {
    if let Some(t) = data.pointer("/output/text").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) { return t.trim().to_string(); }
    if let Some(choices) = data.pointer("/output/choices").and_then(Value::as_array) {
        for c in choices {
            if let Some(t) = c.pointer("/message/content").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) { return t.trim().to_string(); }
            if let Some(parts) = c.pointer("/message/content").and_then(Value::as_array) {
                let t = parts.iter().filter_map(|p| p.get("text").or_else(|| p.get("text_content")).and_then(Value::as_str)).collect::<Vec<_>>().join(" ");
                if !t.trim().is_empty() { return t.trim().to_string(); }
            }
        }
    }
    data.get("text").and_then(Value::as_str).unwrap_or("").trim().to_string()
}

pub async fn transcribe_buffer(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let encoded = {
        let a = js_or_empty(payload.get("audioBase64")); if a.is_empty() { js_or_empty(payload.get("base64")) } else { a }
    };
    let buffer = match base64::engine::general_purpose::STANDARD.decode(encoded.split_once(',').map(|(_, b)| b).unwrap_or(&encoded)) { Ok(b) => b, Err(_) => Vec::new() };
    if buffer.is_empty() { return Ok(json!({"ok": false, "error": "El audio está vacío."})); }
    let mime = js_or_empty(payload.get("mime")); let ext = js_or_empty(payload.get("ext")); let nombre = js_or_empty(payload.get("nombre"));
    let r = raw_settings(conn);
    let qkey = r.get("qwen_voice_key").map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).or_else(|| r.get("ai_key_qwen").map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    let okey = r.get("ai_key_openai").map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    if qkey.is_none() && okey.is_none() { return Ok(json!({"ok": false, "error": "Para entender audios carga una clave de Qwen (ASR) o de OpenAI (Whisper) en Ajustes → Inteligencia artificial."})); }
    let mut failures = Vec::new();
    if let Some(key) = qkey {
        let chat = r.get("ai_key_qwen").map(String::as_str).unwrap_or(""); let own = r.get("qwen_voice_key").cloned().unwrap_or_default().trim().to_string();
        let effective_key = if own.is_empty() { chat } else { &own }; let token = key.starts_with("sk-sp-");
        let base = crate::ai_core::qwen_base_for(effective_key, if own.is_empty() { r.get("qwen_base_url").map(String::as_str).unwrap_or("") } else { "" });
        let derived = base.trim_start_matches("https://").trim_start_matches("http://").split('/').next().unwrap_or("dashscope-intl.aliyuncs.com");
        let saved = r.get("qwen_audio_host").map(|s| s.trim()).unwrap_or(""); let host = if !saved.is_empty() && !(token && saved == "dashscope-intl.aliyuncs.com") { saved } else { derived };
        let model = r.get("qwen_asr_model").map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or(if token { "qwen-audio-3.0-asr-flash" } else { "qwen-audio-3.1-asr-flash" });
        let format = audio_format(&mime, &ext); let m = if mime.is_empty() { "audio/mpeg" } else { &mime };
        let body = json!({"model": model, "input": {"messages": [{"role": "user", "content": [{"type": "input_audio", "input_audio": {"data": format!("data:{m};base64,{}", base64::engine::general_purpose::STANDARD.encode(&buffer))}}]}]}, "parameters": {"format": format}});
        let client = reqwest::Client::builder().timeout(Duration::from_secs(60)).build().map_err(|e| AppError::internal(e.to_string()))?;
        match client.post(format!("https://{host}/api/v1/services/aigc/multimodal-generation/generation")).bearer_auth(&key).json(&body).send().await {
            Ok(res) => { let status = res.status(); let data: Value = res.json().await.unwrap_or(Value::Null); if status.is_success() { let t = qwen_text(&data); if !t.is_empty() { return Ok(json!({"ok": true, "texto": t, "provider": "qwen", "providerLabel": "Qwen ASR", "modelo": model})); } failures.push("Qwen: Qwen no devolvió texto para ese audio.".to_string()); } else { failures.push(format!("Qwen: Qwen respondió {}.", status.as_u16())); } }
            Err(e) => failures.push(format!("Qwen: No se pudo conectar con Qwen: {e}")),
        }
    }
    if let Some(key) = okey {
        let part = reqwest::multipart::Part::bytes(buffer).file_name(if nombre.is_empty() { format!("audio.{ext}") } else { nombre }).mime_str(if mime.is_empty() { "audio/ogg" } else { &mime }).unwrap_or_else(|_| reqwest::multipart::Part::bytes(Vec::new()));
        let form = reqwest::multipart::Form::new().text("model", "whisper-1").text("language", "es").part("file", part);
        let client = reqwest::Client::builder().timeout(Duration::from_secs(60)).build().map_err(|e| AppError::internal(e.to_string()))?;
        match client.post("https://api.openai.com/v1/audio/transcriptions").bearer_auth(key).multipart(form).send().await {
            Ok(res) => { let status = res.status(); let raw = res.text().await.unwrap_or_default(); let data: Value = serde_json::from_str(&raw).unwrap_or(Value::Null); if status.is_success() { let t = data.get("text").and_then(Value::as_str).unwrap_or("").trim().to_string(); if !t.is_empty() { return Ok(json!({"ok": true, "texto": t, "provider": "openai", "providerLabel": "Whisper", "modelo": "whisper-1"})); } failures.push("Whisper: Whisper no devolvió texto.".into()); } else { failures.push(format!("Whisper: Whisper rechazó el audio: {}", data.pointer("/error/message").and_then(Value::as_str).unwrap_or(&raw.chars().take(160).collect::<String>()))); } }
            Err(e) => failures.push(format!("Whisper: No se pudo transcribir con Whisper: {e}")),
        }
    }
    Ok(json!({"ok": false, "error": failures.join(" · "), "_cuando": now_iso()}))
}
