use std::collections::BTreeMap;

use chrono::{Datelike, Utc};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::accounts::row_to_map;
use crate::audit::log_audit;
use crate::chats::{format_number, js_or_empty, json_number, num};
use crate::error::{AppError, AppResult};
use crate::settings::{now_iso, raw_settings};
use crate::users::{PublicUser, js_truthy};

const DEFAULT_WEIGHTS: [(&str, f64); 4] = [("etapa", 0.4), ("valor", 0.25), ("probabilidad", 0.2), ("urgencia", 0.15)];

fn read_setting(conn: &Connection, key: &str) -> String {
    raw_settings(conn).get(key).cloned().unwrap_or_default()
}

fn put_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![key, value],
    )?;
    Ok(())
}

fn scoring_weights(conn: &Connection) -> BTreeMap<String, f64> {
    let mut w: BTreeMap<String, f64> = DEFAULT_WEIGHTS.iter().map(|(k, v)| ((*k).to_string(), *v)).collect();
    if let Ok(parsed) = serde_json::from_str::<Value>(&read_setting(conn, "ai_scoring_weights")) {
        if let Some(obj) = parsed.as_object() {
            for (k, v) in obj {
                w.insert(k.clone(), num(Some(v)));
            }
        }
    }
    let keys = ["etapa", "valor", "probabilidad", "urgencia"];
    let total: f64 = keys.iter().map(|k| w.get(*k).copied().unwrap_or(0.0)).sum();
    if !(total > 0.0) {
        return DEFAULT_WEIGHTS.iter().map(|(k, v)| ((*k).to_string(), *v)).collect();
    }
    let mut norm = BTreeMap::new();
    for (k, v) in w {
        norm.insert(k, crate::util::round2(v / total));
    }
    norm
}

fn weights_value(w: &BTreeMap<String, f64>) -> Value {
    let mut m = serde_json::Map::new();
    for (k, v) in w {
        m.insert(k.clone(), json_number(*v));
    }
    Value::Object(m)
}

pub fn save_scoring(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let w = [
        ("etapa", num(payload.get("etapa")).max(0.0)),
        ("valor", num(payload.get("valor")).max(0.0)),
        ("probabilidad", num(payload.get("probabilidad")).max(0.0)),
        ("urgencia", num(payload.get("urgencia")).max(0.0)),
    ];
    if !(w.iter().map(|x| x.1).sum::<f64>() > 0.0) {
        return Err(AppError::internal("Los pesos deben sumar más de cero"));
    }
    let serialized = format!(
        "{{\"etapa\":{},\"valor\":{},\"probabilidad\":{},\"urgencia\":{}}}",
        format_number(w[0].1), format_number(w[1].1), format_number(w[2].1), format_number(w[3].1)
    );
    put_setting(conn, "ai_scoring_weights", &serialized)?;
    Ok(json!({"ok": true, "weights": weights_value(&scoring_weights(conn))}))
}

fn deals(conn: &Connection) -> Vec<Value> {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = 'pipelineData'", [], |r| r.get(0)).optional().ok().flatten();
    let Some(data) = raw.and_then(|s| serde_json::from_str::<Value>(&s).ok()) else { return Vec::new() };
    let mut out = Vec::new();
    for stage in data.get("stages").and_then(Value::as_array).cloned().unwrap_or_default() {
        let etapa = js_or_empty(stage.get("id"));
        let etapa_nombre = js_or_empty(stage.get("name"));
        let conv = num(stage.get("conv"));
        for deal in stage.get("deals").and_then(Value::as_array).cloned().unwrap_or_default() {
            let mut map = deal.as_object().cloned().unwrap_or_default();
            map.insert("etapa".into(), Value::String(etapa.clone()));
            map.insert("etapaNombre".into(), Value::String(etapa_nombre.clone()));
            map.insert("conv".into(), json_number(conv));
            if map.get("estado").map(|v| js_truthy(Some(v))).unwrap_or(false) && map.get("estado").and_then(Value::as_str) != Some("abierto") {
                continue;
            }
            out.push(Value::Object(map));
        }
    }
    out
}

fn parse_date_ms(value: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(value).ok().map(|d| d.timestamp_millis())
}

fn urgency(cierre: &str) -> f64 {
    if cierre.is_empty() {
        return 30.0;
    }
    let Some(fin) = parse_date_ms(cierre) else { return 30.0 };
    let now = Utc::now().timestamp_millis();
    let diff = fin - now;
    let dias = (diff as f64 / 86_400_000.0).round();
    if dias < 0.0 || dias <= 3.0 { 100.0 } else if dias <= 7.0 { 80.0 } else if dias <= 14.0 { 60.0 } else if dias <= 30.0 { 40.0 } else { 20.0 }
}

fn score_deals(conn: &Connection) -> AppResult<Vec<Value>> {
    let weights = scoring_weights(conn);
    let deals = deals(conn);
    let max_valor = deals.iter().map(|d| num(d.get("valor"))).fold(0.0, f64::max);
    let max_valor = if max_valor == 0.0 { 1.0 } else { max_valor };
    let weight = |k: &str| weights.get(k).copied().unwrap_or(0.0);
    let mut out: Vec<Value> = deals.iter().map(|d| {
        let conv = num(d.get("conv"));
        let etapa = if conv != 0.0 { conv } else { num(d.get("probabilidad")) };
        let valor = num(d.get("valor"));
        let valor_score = valor / max_valor * 100.0;
        let prob = num(d.get("probabilidad"));
        let urg = urgency(&js_or_empty(d.get("cierre_estimado")));
        let score_raw = crate::util::round2(weight("etapa") * etapa + weight("valor") * valor_score + weight("probabilidad") * prob + weight("urgencia") * urg);
        let score = score_raw.clamp(0.0, 100.0);
        json!({
            "id": d.get("id").cloned().unwrap_or(Value::Null),
            "cuenta": js_or_empty(d.get("cuenta")), "contacto": js_or_empty(d.get("contacto")),
            "etapa": if !js_or_empty(d.get("etapaNombre")).is_empty() { js_or_empty(d.get("etapaNombre")) } else { js_or_empty(d.get("etapa")) },
            "valor": json_number(valor), "probabilidad": json_number(prob), "owner": js_or_empty(d.get("owner")),
            "siguienteAccion": js_or_empty(d.get("siguiente_accion")), "cierreEstimado": js_or_empty(d.get("cierre_estimado")),
            "score": json_number(score), "motivo": format!("etapa {} · valor {}% · probabilidad {}% · urgencia {}", format_number(etapa), format_number((valor_score + 0.5).floor()), format_number(prob), format_number(urg)),
        })
    }).collect();
    out.sort_by(|a, b| num(b.get("score")).partial_cmp(&num(a.get("score"))).unwrap_or(std::cmp::Ordering::Equal));
    Ok(out)
}

pub fn priority_panel(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let raw_limit = num(payload.get("limite"));
    let base = if raw_limit == 0.0 { 10.0 } else { raw_limit };
    let limite = ((base + 0.5).floor()).clamp(1.0, 50.0) as usize;
    let all = score_deals(conn)?;
    let promedio = if all.is_empty() { 0.0 } else { crate::util::round2(all.iter().map(|d| num(d.get("score"))).sum::<f64>() / all.len() as f64) };
    let alta = all.iter().filter(|d| num(d.get("score")) >= 70.0).count();
    Ok(json!({"weights": weights_value(&scoring_weights(conn)), "total": all.len(), "top": all.into_iter().take(limite).collect::<Vec<_>>(), "promedio": promedio, "altaPrioridad": alta}))
}

pub fn usage(conn: &Connection) -> Value {
    let now = Utc::now();
    let prefix = format!("{:04}-{:02}", now.year(), now.month());
    let row = conn.query_row("SELECT COALESCE(SUM(tokens),0), COUNT(*) FROM ai_audit WHERE substr(ts,1,7) = ?", [&prefix], |r| Ok((r.get::<_, f64>(0).unwrap_or(0.0), r.get::<_, i64>(1).unwrap_or(0)))).unwrap_or((0.0, 0));
    let limite = num(Some(&Value::String(read_setting(conn, "ai_monthly_token_limit")))).max(0.0);
    let tokens = row.0;
    let restante = if limite > 0.0 { Some(json_number((limite - tokens).max(0.0))) } else { None };
    json!({"mes": prefix, "tokens": json_number(tokens), "llamadas": row.1, "limite": json_number(limite), "restante": restante, "excedido": limite > 0.0 && tokens >= limite})
}

pub fn ai_ready(conn: &Connection) -> bool {
    let provider = read_setting(conn, "ai_provider");
    let provider = if provider.is_empty() { "deepseek".to_string() } else { provider };
    let slot = match provider.as_str() { "openai" => "ai_key_openai", "anthropic" => "ai_key_anthropic", "kimi" => "ai_key_kimi", "qwen" => "ai_key_qwen", _ => "ai_key_deepseek" };
    !read_setting(conn, slot).trim().is_empty()
}

pub fn audit_list(conn: &Connection, limit: i64) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM ai_audit ORDER BY ts DESC LIMIT ?")?;
    let rows = stmt.query_map([limit], row_to_map)?.filter_map(Result::ok).map(|m| Value::Object(m.into_iter().collect())).collect();
    Ok(rows)
}

pub fn usage_data(conn: &Connection) -> AppResult<Value> {
    Ok(json!({"usage": usage(conn), "ready": ai_ready(conn), "audit": audit_list(conn, 50)?}))
}

pub fn save_limit(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let n = num(payload.get("limite")).max(0.0);
    let limite = (n + 0.5).floor();
    let text = format_number(limite);
    put_setting(conn, "ai_monthly_token_limit", &text)?;
    log_audit(conn, actor, "configurar", "ia_limite", "", &text);
    Ok(json!({"ok": true, "usage": usage(conn)}))
}

pub fn market_study_data(conn: &Connection) -> AppResult<Value> {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = 'ai_market_study'", [], |r| r.get(0)).optional()?;
    let estudio = raw.and_then(|s| serde_json::from_str::<Value>(&s).ok()).unwrap_or(Value::Null);
    Ok(json!({"ok": true, "estudio": estudio, "listo": ai_ready(conn)}))
}

pub fn save_scoring_with_audit(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let res = save_scoring(conn, payload)?;
    let weights = res.get("weights").cloned().unwrap_or_else(|| json!({}));
    let detalle = serde_json::to_string(&weights).unwrap_or_default();
    log_audit(conn, actor, "configurar", "ia_scoring", "", &detalle);
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE ai_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, proposito TEXT, proveedor TEXT, modelo TEXT, ok INTEGER, tokens INTEGER, ms INTEGER, actor TEXT, detalle TEXT, ts TEXT); CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT, actor TEXT, accion TEXT, entidad TEXT, entidad_id TEXT, detalle TEXT, ts TEXT);").unwrap();
        c
    }
    #[test]
    fn pesos_normalizan_y_exigen_suma() {
        let c = db();
        assert!(save_scoring(&c, &json!({})).is_err());
        let r = save_scoring(&c, &json!({"etapa":2,"valor":1,"probabilidad":1,"urgencia":0})).unwrap();
        assert_eq!(r["weights"]["etapa"], 0.5);
        assert_eq!(r["weights"]["valor"], 0.25);
    }
    #[test]
    fn panel_prioriza_por_score_y_respeta_limite() {
        let c = db();
        c.execute("INSERT INTO settings VALUES ('ai_scoring_weights','{\"etapa\":0.4,\"valor\":0.25,\"probabilidad\":0.2,\"urgencia\":0.15}')", []).unwrap();
        c.execute("INSERT INTO app_state VALUES ('pipelineData','{\"stages\":[{\"id\":\"s1\",\"name\":\"Nuevo\",\"conv\":20,\"deals\":[{\"id\":\"d1\",\"cuenta\":\"Uno\",\"valor\":100,\"probabilidad\":80},{\"id\":\"d2\",\"cuenta\":\"Dos\",\"valor\":1000,\"probabilidad\":10}]}]}','')", []).unwrap();
        let r = priority_panel(&c, &json!({"limite":1})).unwrap();
        assert_eq!(r["total"], 2);
        assert_eq!(r["top"].as_array().unwrap().len(), 1);
    }
}
