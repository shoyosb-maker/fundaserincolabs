use std::collections::HashMap;
use std::fs;
use std::path::Path;

use chrono::{SecondsFormat, Utc};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::users::PublicUser;

const AI_PROVIDERS: [(&str, &str); 5] = [
    ("deepseek", "ai_key_deepseek"),
    ("openai", "ai_key_openai"),
    ("anthropic", "ai_key_anthropic"),
    ("kimi", "ai_key_kimi"),
    ("qwen", "ai_key_qwen"),
];
const AI_TASKS: [&str; 5] = ["default", "fast", "smart", "vision", "audio"];

pub fn raw_settings(conn: &Connection) -> HashMap<String, String> {
    let mut out = HashMap::new();
    if let Ok(mut stmt) = conn.prepare("SELECT key, value FROM settings") {
        if let Ok(rows) = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1).unwrap_or_default()))
        }) {
            for row in rows.flatten() {
                out.insert(row.0, row.1);
            }
        }
    }
    out
}

fn s<'a>(map: &'a HashMap<String, String>, key: &str) -> &'a str {
    map.get(key).map(String::as_str).unwrap_or("")
}

fn bool_of(value: &str) -> bool {
    value.trim().eq_ignore_ascii_case("true")
}

fn num_of(value: &str) -> f64 {
    value.trim().parse::<f64>().ok().filter(|n| n.is_finite()).unwrap_or(0.0)
}

fn mask_key(value: &str) -> String {
    let s = value.trim();
    if s.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= 12 {
        let tail: String = chars.iter().rev().take(2).collect::<Vec<_>>().into_iter().rev().collect();
        return format!("••••{tail}");
    }
    let head: String = chars.iter().take(3).collect();
    let tail: String = chars.iter().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
    format!("{head}…{tail}")
}

fn ai_routes(raw: &HashMap<String, String>) -> Map<String, Value> {
    let saved: Value = serde_json::from_str(s(raw, "ai_routes")).unwrap_or_else(|_| json!({}));
    let saved = saved.as_object();
    let base_raw = s(raw, "ai_provider");
    let base = AI_PROVIDERS
        .iter()
        .map(|(name, _)| *name)
        .find(|name| *name == base_raw)
        .unwrap_or("deepseek");
    let mut out = Map::new();
    for task in AI_TASKS {
        let chosen = saved.and_then(|o| o.get(task)).and_then(Value::as_str).unwrap_or("");
        let valid = AI_PROVIDERS.iter().any(|(name, _)| *name == chosen);
        out.insert(task.to_string(), Value::String(if valid { chosen } else { base }.to_string()));
    }
    out
}

pub fn env_flag(raw: &HashMap<String, String>) -> i64 {
    if bool_of(s(raw, "dry_run")) { 1 } else { 0 }
}

pub fn today_iso() -> String {
    Utc::now().format("%Y-%m-%d").to_string()
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn wa_phone_id(value: &str) -> String {
    value.chars().filter(|c| c.is_ascii_digit()).collect()
}

pub fn public_settings(conn: &Connection) -> Value {
    let raw = raw_settings(conn);
    let wa_phone = wa_phone_id(s(&raw, "wa_phone_id"));
    let provider_raw = s(&raw, "ai_provider");
    let provider = if AI_PROVIDERS.iter().any(|(name, _)| *name == provider_raw) { provider_raw } else { "deepseek" };

    let mut ai_keys = Map::new();
    let mut ai_keys_masked = Map::new();
    let mut ai_keys_updated = Map::new();
    for (name, key_setting) in AI_PROVIDERS {
        let value = s(&raw, key_setting);
        ai_keys.insert(name.to_string(), Value::Bool(!value.trim().is_empty()));
        ai_keys_masked.insert(name.to_string(), Value::String(mask_key(value)));
        ai_keys_updated.insert(
            name.to_string(),
            Value::String(raw.get(&format!("ai_key_updated_{name}")).cloned().unwrap_or_default()),
        );
    }

    let email_pass = s(&raw, "email_pass");
    let email_from = s(&raw, "email_from");
    let sender_name = s(&raw, "sender_name");
    let mut out = Map::new();
    out.insert("brand_name".into(), json!(if s(&raw, "brand_name").is_empty() { "Fundaserinco" } else { s(&raw, "brand_name") }));
    out.insert("brand_monogram".into(), json!(if s(&raw, "brand_monogram").is_empty() { "LG" } else { s(&raw, "brand_monogram") }));
    out.insert("brand_tagline".into(), json!(if s(&raw, "brand_tagline").is_empty() { "CRM" } else { s(&raw, "brand_tagline") }));
    out.insert("allowed_emails".into(), json!(s(&raw, "allowed_emails")));
    out.insert("owner_email".into(), json!(if s(&raw, "owner_email").is_empty() { "owner@fundaserinco.test" } else { s(&raw, "owner_email") }));
    out.insert("dry_run".into(), json!(bool_of(s(&raw, "dry_run"))));
    let daily_cap = num_of(s(&raw, "daily_cap"));
    let batch_size = num_of(s(&raw, "batch_size"));
    let email_port = num_of(s(&raw, "email_port"));
    out.insert("daily_cap".into(), json!(if daily_cap == 0.0 { 80.0 } else { daily_cap }));
    out.insert("batch_size".into(), json!(if batch_size == 0.0 { 20.0 } else { batch_size }));
    out.insert("inbox_label".into(), json!(s(&raw, "inbox_label")));
    out.insert("sender_name".into(), json!(sender_name));
    out.insert("meta_q4".into(), json!(num_of(s(&raw, "meta_q4"))));
    out.insert("default_zip".into(), json!(s(&raw, "default_zip")));
    out.insert("meta_app_id".into(), json!(s(&raw, "meta_app_id")));
    out.insert("meta_verify_token".into(), json!(s(&raw, "meta_verify_token")));
    out.insert("meta_app_secret".into(), json!(s(&raw, "meta_app_secret")));
    out.insert("meta_page_id".into(), json!(s(&raw, "meta_page_id")));
    out.insert("meta_page_token".into(), json!(s(&raw, "meta_page_token")));
    out.insert("ig_account_id".into(), json!(s(&raw, "ig_account_id")));
    out.insert("ig_token".into(), json!(s(&raw, "ig_token")));
    out.insert("wa_phone_id".into(), json!(wa_phone));
    out.insert("wa_token".into(), json!(s(&raw, "wa_token")));
    out.insert("wa_waba_id".into(), json!(s(&raw, "wa_waba_id")));
    out.insert("wa_es_config_id".into(), json!(s(&raw, "wa_es_config_id")));
    out.insert("wa_coex_status".into(), json!(s(&raw, "wa_coex_status")));
    out.insert("wa_command_phones".into(), json!(s(&raw, "wa_command_phones")));
    out.insert("email_from".into(), json!(email_from));
    out.insert("email_from_name".into(), json!(if s(&raw, "email_from_name").is_empty() { sender_name } else { s(&raw, "email_from_name") }));
    out.insert("email_user".into(), json!(if s(&raw, "email_user").is_empty() { email_from } else { s(&raw, "email_user") }));
    out.insert("email_host".into(), json!(if s(&raw, "email_host").is_empty() { "smtp.gmail.com" } else { s(&raw, "email_host") }));
    out.insert("email_port".into(), json!(if email_port == 0.0 { 465.0 } else { email_port }));
    out.insert("email_reply_to".into(), json!(s(&raw, "email_reply_to")));
    out.insert("email_ready".into(), json!(!email_from.is_empty() && !email_pass.trim().is_empty()));
    out.insert("email_pass_masked".into(), json!(mask_key(email_pass)));
    out.insert("email_pass_set".into(), json!(!email_pass.trim().is_empty()));
    out.insert("email_updated".into(), json!(s(&raw, "email_updated")));
    out.insert("ai_provider".into(), json!(provider));
    out.insert("ai_api_key".into(), json!(s(&raw, &format!("ai_key_{provider}"))));
    out.insert("ai_keys".into(), Value::Object(ai_keys));
    out.insert("ai_keys_masked".into(), Value::Object(ai_keys_masked));
    out.insert("ai_keys_updated".into(), Value::Object(ai_keys_updated));
    out.insert("ai_routes".into(), Value::Object(ai_routes(&raw)));
    out.insert("qwen_audio_host".into(), json!(s(&raw, "qwen_audio_host")));
    out.insert("qwen_voice".into(), json!(if s(&raw, "qwen_voice").is_empty() { "longanhuan_v3.1" } else { s(&raw, "qwen_voice") }));
    out.insert("qwen_asr_model".into(), json!(if s(&raw, "qwen_asr_model").is_empty() { "qwen-audio-3.1-asr-flash" } else { s(&raw, "qwen_asr_model") }));
    out.insert("qwen_tts_model".into(), json!(if s(&raw, "qwen_tts_model").is_empty() { "qwen-audio-3.1-tts-flash" } else { s(&raw, "qwen_tts_model") }));
    out.insert("ai_model_fast".into(), json!(s(&raw, "ai_model_fast")));
    out.insert("ai_model_smart".into(), json!(s(&raw, "ai_model_smart")));
    Value::Object(out)
}

pub fn can_view_full_settings(user: &PublicUser) -> bool {
    if user.is_super {
        return true;
    }
    ["settings", "integrations"]
        .iter()
        .any(|k| user.permisos.get(*k).and_then(Value::as_bool).unwrap_or(false))
}

pub fn bootstrap_settings(user: &PublicUser, all: &Value) -> Value {
    if can_view_full_settings(user) {
        return all.clone();
    }
    let mut out = Map::new();
    for key in [
        "brand_name", "brand_monogram", "brand_tagline", "owner_email", "dry_run", "daily_cap",
        "batch_size", "inbox_label", "sender_name", "meta_q4", "default_zip", "email_from",
        "email_from_name", "email_user", "email_ready", "ai_provider", "ai_keys", "ai_routes",
        "qwen_voice",
    ] {
        if let Some(v) = all.get(key) {
            out.insert(key.to_string(), v.clone());
        }
    }
    Value::Object(out)
}

pub fn brand_seed(root: &Path) -> Value {
    let path = root.join("server").join("seed").join("brand.json");
    fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .unwrap_or_else(|| {
            json!({
                "brand": { "name": "Fundaserinco", "monogram": "FS", "tagline": "CRM", "version": "1.0.0" },
                "stages": [],
                "flows": [],
                "channels": []
            })
        })
}

pub fn emails_sent_today(conn: &Connection) -> i64 {
    let today = today_iso();
    conn.query_row(
        "SELECT COUNT(*) AS c FROM emails WHERE estado IN ('enviado', 'simulado')
         AND substr(CASE WHEN enviado_at <> '' THEN enviado_at ELSE creado END, 1, 10) = ?",
        [today],
        |row| row.get::<_, i64>(0),
    )
    .unwrap_or(0)
}
