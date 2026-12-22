use chrono::{DateTime, Local, NaiveDate, NaiveDateTime, TimeZone, Utc};
use rusqlite::Connection;
use serde_json::{Value, json};

use crate::api::VERSION;
use crate::error::{AppError, AppResult};
use crate::settings::{emails_sent_today, env_flag, now_iso, public_settings, raw_settings, today_iso};
use crate::users::{js_to_string, js_truthy};

const SETTING_KEYS: &[&str] = &[
    "brand_name", "brand_monogram", "brand_tagline", "allowed_emails", "owner_email", "dry_run",
    "daily_cap", "batch_size", "inbox_label", "sender_name", "meta_q4", "default_zip",
    "meta_app_id", "meta_verify_token", "meta_app_secret", "meta_page_id", "meta_page_token",
    "ig_account_id", "ig_token", "wa_phone_id", "wa_token", "wa_command_phones",
    "wa_waba_id", "wa_es_config_id", "wa_coex_status",
    "email_from", "email_from_name", "email_user", "email_host", "email_port", "email_reply_to",
    "ai_provider", "ai_api_key", "ai_key_deepseek", "ai_key_openai", "ai_key_anthropic", "ai_key_kimi", "ai_key_qwen",
    "qwen_base_url", "qwen_voice_key", "qwen_audio_host", "qwen_voice", "qwen_asr_model", "qwen_tts_model",
    "ai_model_fast", "ai_model_smart",
];

const DEMO_STATE_KEYS: [&str; 14] = [
    "pipelineData", "dashboardData", "chatsData", "inboxData", "automationsData",
    "analyticsData", "teamData", "memberProfiles", "audienceData", "citySales",
    "globalSearch", "integrationsData", "catalog", "chatThreads",
];

fn js_full_string(value: Option<&Value>) -> String {
    match value {
        None => "undefined".to_string(),
        Some(Value::Null) => "null".to_string(),
        Some(Value::String(s)) => s.clone(),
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
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| if matches!(item, Value::Null) { String::new() } else { js_full_string(Some(item)) })
            .collect::<Vec<_>>()
            .join(","),
        Some(Value::Object(_)) => "[object Object]".to_string(),
    }
}

fn value_or_empty(value: Option<&Value>) -> String {
    if js_truthy(value) { js_to_string(value) } else { String::new() }
}

fn txt_value(value: Option<&Value>, max: usize) -> String {
    let raw = match value {
        None | Some(Value::Null) => String::new(),
        Some(v) => js_full_string(Some(v)),
    };
    let trimmed = raw.trim();
    if max > 0 && trimmed.chars().count() > max {
        trimmed.chars().take(max).collect()
    } else {
        trimmed.to_string()
    }
}

fn parse_js_number(raw: &str) -> f64 {
    let t = raw.trim();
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
            if items.is_empty() { 0.0 }
            else if items.len() == 1 { js_number(Some(&items[0])) }
            else { f64::NAN }
        }
        Some(Value::Object(_)) => f64::NAN,
    }
}

fn num_or_zero(value: Option<&Value>) -> f64 {
    let n = js_number(value);
    if n.is_finite() { n } else { 0.0 }
}

fn format_js_number(n: f64) -> String {
    if n == 0.0 {
        return "0".to_string();
    }
    if n.fract() == 0.0 && n.abs() < 1e21 {
        format!("{n:.0}")
    } else {
        n.to_string()
    }
}

fn upsert(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<usize> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![key, value],
    )
}

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */

pub fn settings_data(conn: &Connection) -> AppResult<Value> {
    let settings = public_settings(conn);
    let cap = settings.get("daily_cap").and_then(Value::as_f64).unwrap_or(80.0);
    let used = emails_sent_today(conn) as f64;
    let dry_run = settings.get("dry_run").and_then(Value::as_bool).unwrap_or(false);
    Ok(json!({
        "settings": settings,
        "quota": {
            "limit": 100,
            "cap": cap,
            "used": used,
            "remaining": (cap - used).max(0.0),
            "date": today_iso(),
            "perMessage": 50,
            "dryRun": dry_run
        },
        "triggers": { "queue": 0, "sync": 0 },
        "catalogCount": 0,
        "faviconUrl": "",
        "spreadsheetUrl": "",
        "spreadsheetId": "",
        "version": VERSION
    }))
}

fn clear_flag_true(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::Bool(true))) || matches!(value, Some(Value::String(s)) if s == "true")
}

pub fn save_settings(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload.as_object();
    let get = |key: &str| p.and_then(|m| m.get(key));
    let mut saved: i64 = 0;

    if get("ai_api_key").is_some() && js_truthy(get("ai_provider")) {
        let provider_raw = js_full_string(get("ai_provider"));
        let provider = if ["deepseek", "openai", "anthropic"].contains(&provider_raw.as_str()) { provider_raw.as_str() } else { "deepseek" };
        let slot = format!("ai_key_{provider}");
        let key_value = txt_value(get("ai_api_key"), 300);
        upsert(conn, &slot, &key_value)?;
        saved += 1;
    }

    let email_pass = match get("email_pass") {
        None | Some(Value::Null) => String::new(),
        Some(value) => js_full_string(Some(value)).chars().filter(|c| !c.is_whitespace()).collect::<String>(),
    };
    if !email_pass.is_empty() {
        upsert(conn, "email_pass", &txt_value(Some(&Value::String(email_pass)), 300))?;
        upsert(conn, "email_updated", &now_iso())?;
        saved += 1;
    } else if clear_flag_true(get("email_pass_clear")) {
        conn.execute("DELETE FROM settings WHERE key = 'email_pass'", [])?;
        upsert(conn, "email_updated", &now_iso())?;
        saved += 1;
    }

    if let Some(map) = p {
        for (key, value) in map.iter() {
            if !SETTING_KEYS.contains(&key.as_str()) || key == "ai_api_key" {
                continue;
            }
            if key == "dry_run" {
                continue;
            }
            if key.starts_with("ai_key_") || key == "qwen_voice_key" {
                let nueva = txt_value(Some(value), 300);
                if nueva.is_empty() {
                    continue;
                }
                upsert(conn, key, &nueva)?;
                if key == "qwen_voice_key" {
                    upsert(conn, "qwen_voice_key_updated", &now_iso())?;
                } else {
                    upsert(conn, &format!("ai_key_updated_{}", &key["ai_key_".len()..]), &now_iso())?;
                }
                saved += 1;
                continue;
            }
            let stored = if ["daily_cap", "batch_size", "meta_q4"].contains(&key.as_str()) {
                format_js_number(num_or_zero(Some(value)))
            } else if key == "wa_phone_id" {
                txt_value(Some(value), 500).chars().filter(|c| c.is_ascii_digit()).collect::<String>()
            } else {
                txt_value(Some(value), 500)
            };
            upsert(conn, key, &stored)?;
            saved += 1;
        }
    }
    Ok(json!({ "ok": true, "saved": saved, "settings": public_settings(conn) }))
}

/* ------------------------------------------------------------------ */
/* Limpieza y modo de operacion                                        */
/* ------------------------------------------------------------------ */

pub fn clear_data(conn: &Connection) -> AppResult<Value> {
    for table in [
        "account_assignments", "account_comments", "client_pipeline", "account_interactions", "account_contacts",
        "quote_items", "quotes", "account_addresses", "accounts",
    ] {
        conn.execute(&format!("DELETE FROM {table}"), [])?;
    }
    Ok(json!({ "ok": true }))
}

pub fn set_operation_mode(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload.as_object();
    let mode = value_or_empty(p.and_then(|m| m.get("mode"))).trim().to_string();
    if mode != "real" && mode != "simulacion" {
        return Err(AppError::bad("Modo no válido"));
    }
    let real = mode == "real";
    upsert(conn, "dry_run", if real { "false" } else { "true" })?;
    let mut purged: i64 = 0;
    if real {
        for key in DEMO_STATE_KEYS {
            purged += conn.execute("DELETE FROM app_state WHERE key = ?", [key])? as i64;
        }
    }
    Ok(json!({ "ok": true, "mode": mode, "purged": purged, "settings": public_settings(conn) }))
}

/* ------------------------------------------------------------------ */
/* Datos de prueba                                                     */
/* ------------------------------------------------------------------ */

fn demo_counts(conn: &Connection) -> (i64, i64) {
    let accounts: i64 = conn.query_row("SELECT COUNT(*) AS n FROM accounts WHERE is_demo = 1", [], |r| r.get(0)).unwrap_or(0);
    let quotes: i64 = conn.query_row("SELECT COUNT(*) AS n FROM quotes WHERE is_demo = 1", [], |r| r.get(0)).unwrap_or(0);
    (accounts, quotes)
}

fn is_real_mode(conn: &Connection) -> bool {
    env_flag(&raw_settings(conn)) == 0
}

pub fn demo_data(conn: &Connection) -> AppResult<Value> {
    let mut stmt = conn.prepare(
        "SELECT id, nombre, COALESCE(owner, ''), COALESCE(owner_id, ''), is_demo, COALESCE(created_at, '')
         FROM accounts ORDER BY is_demo DESC, nombre COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(json!({
            "id": row.get::<_, String>(0)?,
            "nombre": row.get::<_, String>(1)?,
            "owner": row.get::<_, String>(2)?,
            "ownerId": row.get::<_, String>(3)?,
            "demo": row.get::<_, i64>(4)? != 0,
            "created_at": row.get::<_, String>(5)?
        }))
    })?;
    let accounts: Vec<Value> = rows.filter_map(Result::ok).collect();
    let (demo_accounts, demo_quotes) = demo_counts(conn);
    Ok(json!({
        "ok": true,
        "accounts": accounts,
        "counts": { "accounts": demo_accounts, "quotes": demo_quotes },
        "real": is_real_mode(conn)
    }))
}

pub fn set_accounts_demo(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload.as_object();
    let ids: Vec<String> = match p.and_then(|m| m.get("ids")) {
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| js_full_string(Some(item)))
            .filter(|s| !s.is_empty())
            .collect(),
        _ => Vec::new(),
    };
    if ids.is_empty() {
        return Err(AppError::internal("Selecciona al menos una cuenta"));
    }
    let demo = js_truthy(p.and_then(|m| m.get("demo")));
    let flag: i64 = if demo { 1 } else { 0 };
    let mut updated: i64 = 0;
    let mut names: Vec<String> = Vec::new();
    for id in ids {
        let acc: Option<(String, String)> = conn
            .query_row("SELECT id, nombre FROM accounts WHERE id = ?", [&id], |row| Ok((row.get(0)?, row.get(1)?)))
            .ok();
        let Some((acc_id, nombre)) = acc else { continue };
        conn.execute("UPDATE accounts SET is_demo = ? WHERE id = ?", rusqlite::params![flag, acc_id])?;
        conn.execute(
            "UPDATE quotes SET is_demo = ? WHERE account_id = ? OR cuenta = ?",
            rusqlite::params![flag, acc_id, nombre],
        )?;
        updated += 1;
        names.push(nombre);
    }
    let (demo_accounts, demo_quotes) = demo_counts(conn);
    Ok(json!({
        "ok": true,
        "updated": updated,
        "names": names,
        "demo": demo,
        "counts": { "accounts": demo_accounts, "quotes": demo_quotes }
    }))
}

/* ------------------------------------------------------------------ */
/* Auditoria                                                           */
/* ------------------------------------------------------------------ */

pub(crate) fn date_only(value: Option<&Value>) -> String {
    let raw = value_or_empty(value);
    let s = raw.trim();
    if s.is_empty() {
        return String::new();
    }
    if s.len() == 10 {
        if let Ok(date) = NaiveDate::parse_from_str(s, "%Y-%m-%d") {
            return date.format("%Y-%m-%d").to_string();
        }
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return dt.with_timezone(&Utc).format("%Y-%m-%d").to_string();
    }
    for fmt in ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%d %H:%M:%S%.f"] {
        if let Ok(ndt) = NaiveDateTime::parse_from_str(s, fmt) {
            if let Some(local) = Local.from_local_datetime(&ndt).single() {
                return local.with_timezone(&Utc).format("%Y-%m-%d").to_string();
            }
        }
    }
    String::new()
}

fn audit_limit(value: Option<&Value>) -> i64 {
    let n = num_or_zero(value);
    let base = if n == 0.0 { 200.0 } else { n };
    let rounded = if base.is_finite() { (base + 0.5).floor() } else { base };
    rounded.min(500.0).max(1.0) as i64
}

pub fn audit_data(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload.as_object();
    let get = |key: &str| p.and_then(|m| m.get(key));
    let mut where_parts: Vec<&str> = Vec::new();
    let mut args: Vec<String> = Vec::new();
    if js_truthy(get("entidad")) {
        where_parts.push("entidad = ?");
        args.push(js_to_string(get("entidad")));
    }
    if js_truthy(get("entidadId")) {
        where_parts.push("entidad_id = ?");
        args.push(js_to_string(get("entidadId")));
    }
    if js_truthy(get("actor")) {
        where_parts.push("actor LIKE ?");
        args.push(format!("%{}%", js_to_string(get("actor"))));
    }
    if js_truthy(get("q")) {
        where_parts.push("(accion LIKE ? OR detalle LIKE ? OR entidad_id LIKE ?)");
        let pattern = format!("%{}%", js_to_string(get("q")));
        args.push(pattern.clone());
        args.push(pattern.clone());
        args.push(pattern);
    }
    let desde = date_only(get("desde"));
    let hasta = date_only(get("hasta"));
    if !desde.is_empty() {
        where_parts.push("substr(ts,1,10) >= ?");
        args.push(desde);
    }
    if !hasta.is_empty() {
        where_parts.push("substr(ts,1,10) <= ?");
        args.push(hasta);
    }
    let sql = format!(
        "SELECT id, actor, actor_id, accion, entidad, entidad_id, detalle, ts FROM audit_log{} ORDER BY ts DESC LIMIT {}",
        if where_parts.is_empty() { String::new() } else { format!(" WHERE {}", where_parts.join(" AND ")) },
        audit_limit(get("limit"))
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args.iter()), |row| {
        Ok(json!({
            "id": row.get::<_, i64>(0).unwrap_or(0),
            "actor": row.get::<_, String>(1).unwrap_or_default(),
            "actorId": row.get::<_, String>(2).unwrap_or_default(),
            "accion": row.get::<_, String>(3).unwrap_or_default(),
            "entidad": row.get::<_, String>(4).unwrap_or_default(),
            "entidadId": row.get::<_, String>(5).unwrap_or_default(),
            "detalle": row.get::<_, String>(6).unwrap_or_default(),
            "ts": row.get::<_, String>(7).unwrap_or_default()
        }))
    })?;
    let items: Vec<Value> = rows.filter_map(Result::ok).collect();
    let total = items.len();
    Ok(json!({ "items": items, "total": total }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fechas_de_auditoria_se_normalizan_a_dia_utc() {
        assert_eq!(date_only(Some(&json!("2026-12-11"))), "2026-12-11");
        assert_eq!(date_only(Some(&json!("2026-12-12T23:00:00-05:00"))), "2026-12-13");
        assert_eq!(date_only(Some(&json!("2026-12-12T01:00:00.000Z"))), "2026-12-12");
        assert_eq!(date_only(Some(&json!("no-fecha"))), "");
        assert_eq!(date_only(Some(&Value::Null)), "");
        assert_eq!(date_only(None), "");
    }

    #[test]
    fn limite_de_auditoria_replica_redondeo_y_default() {
        assert_eq!(audit_limit(None), 200);
        assert_eq!(audit_limit(Some(&Value::Null)), 200);
        assert_eq!(audit_limit(Some(&json!(0))), 200);
        assert_eq!(audit_limit(Some(&json!("abc"))), 200);
        assert_eq!(audit_limit(Some(&json!(true))), 1);
        assert_eq!(audit_limit(Some(&json!(-5))), 1);
        assert_eq!(audit_limit(Some(&json!(2.6))), 3);
        assert_eq!(audit_limit(Some(&json!(0.4))), 1);
        assert_eq!(audit_limit(Some(&json!(1000))), 500);
    }

    #[test]
    fn numeros_y_texto_js_se_formatean_para_ajustes() {
        assert_eq!(format_js_number(num_or_zero(Some(&json!(" 150.5 ")))), "150.5");
        assert_eq!(format_js_number(num_or_zero(Some(&json!("abc")))), "0");
        assert_eq!(format_js_number(num_or_zero(Some(&json!(true)))), "1");
        assert_eq!(txt_value(Some(&json!("  hola  ")), 3), "hol");
        assert_eq!(txt_value(Some(&Value::Null), 10), "");
        assert_eq!(txt_value(Some(&json!(123)), 10), "123");
        assert_eq!(js_full_string(Some(&Value::Null)), "null");
        assert_eq!(js_full_string(Some(&json!(["a", null, 2]))), "a,,2");
    }

    #[test]
    fn save_settings_aplica_ranuras_reglas_y_omisiones() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);").unwrap();
        let out = save_settings(
            &conn,
            &json!({
                "brand_name": "  Marca Nueva  ",
                "daily_cap": "150.5",
                "batch_size": "abc",
                "wa_phone_id": "+57 (300) 111-2233",
                "ai_provider": "openai",
                "ai_api_key": "  sk-openai-prueba  ",
                "email_pass": "  ab cd\t ef  ",
                "dry_run": "true",
                "desconocido": "x"
            }),
        )
        .unwrap();
        assert_eq!(out["ok"], true);
        assert_eq!(out["saved"], 7);
        let val = |key: &str| -> Option<String> {
            conn.query_row("SELECT value FROM settings WHERE key = ?", [key], |r| r.get(0)).ok()
        };
        assert_eq!(val("brand_name").as_deref(), Some("Marca Nueva"));
        assert_eq!(val("daily_cap").as_deref(), Some("150.5"));
        assert_eq!(val("batch_size").as_deref(), Some("0"));
        assert_eq!(val("wa_phone_id").as_deref(), Some("573001112233"));
        assert_eq!(val("ai_key_openai").as_deref(), Some("sk-openai-prueba"));
        assert_eq!(val("ai_provider").as_deref(), Some("openai"));
        assert_eq!(val("email_pass").as_deref(), Some("abcdef"));
        assert_eq!(val("dry_run"), None);
        assert_eq!(val("desconocido"), None);
    }
}
