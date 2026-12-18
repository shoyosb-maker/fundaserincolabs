use std::time::{Duration, Instant};

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::ai_ops;
use crate::audit::log_audit;
use crate::chats::{format_number, js_full_string, js_or_empty, json_number, num};
use crate::error::{AppError, AppResult};
use crate::settings::{now_iso, raw_settings};
use crate::users::{PublicUser, js_truthy};

#[derive(Clone, Copy)]
struct Provider {
    key: &'static str,
    label: &'static str,
    kind: &'static str,
    url: &'static str,
    key_setting: &'static str,
    fast: &'static str,
    smart: &'static str,
}

const PROVIDERS: [Provider; 5] = [
    Provider { key: "deepseek", label: "DeepSeek", kind: "openai", url: "https://api.deepseek.com/chat/completions", key_setting: "ai_key_deepseek", fast: "deepseek-chat", smart: "deepseek-chat" },
    Provider { key: "openai", label: "OpenAI", kind: "openai", url: "https://api.openai.com/v1/chat/completions", key_setting: "ai_key_openai", fast: "gpt-4o-mini", smart: "gpt-4o" },
    Provider { key: "anthropic", label: "Anthropic", kind: "anthropic", url: "https://api.anthropic.com/v1/messages", key_setting: "ai_key_anthropic", fast: "claude-3-5-haiku-latest", smart: "claude-3-5-sonnet-latest" },
    Provider { key: "kimi", label: "Kimi (Moonshot)", kind: "openai", url: "https://api.moonshot.ai/v1/chat/completions", key_setting: "ai_key_kimi", fast: "kimi-k3.1-pro-highspeed", smart: "kimi-k3.1-pro" },
    Provider { key: "qwen", label: "Qwen (Alibaba)", kind: "openai", url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions", key_setting: "ai_key_qwen", fast: "qwen3.8-flash", smart: "qwen4-max" },
];

fn provider_info(key: &str) -> Provider {
    PROVIDERS.iter().copied().find(|p| p.key == key).unwrap_or(PROVIDERS[0])
}

pub(crate) fn provider_public(key: &str) -> Value {
    let p = provider_info(key);
    json!({"key": p.key, "label": p.label})
}

pub(crate) fn qwen_base_for(key: &str, manual: &str) -> String {
    qwen_base(key, manual)
}

pub(crate) fn provider_url(key: &str) -> &'static str {
    provider_info(key).url
}

pub(crate) fn model_for_task(conn: &Connection, provider: &str, tier: &str) -> String {
    model_for(conn, provider, tier, "")
}

fn qwen_base(key: &str, manual: &str) -> String {
    let m = manual.trim().trim_end_matches('/');
    if !m.is_empty() { return m.to_string(); }
    if key.trim().starts_with("sk-sp-") { "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1".to_string() } else { "https://dashscope-intl.aliyuncs.com/compatible-mode/v1".to_string() }
}

fn model_for(conn: &Connection, provider: &str, tier: &str, override_model: &str) -> String {
    let info = provider_info(provider);
    let mut chosen = override_model.trim().to_string();
    if chosen.is_empty() {
        if let Ok(parsed) = serde_json::from_str::<Value>(&raw_settings(conn).get("ai_models").cloned().unwrap_or_default()) {
            chosen = parsed.get(provider).and_then(|m| m.get(tier)).and_then(Value::as_str).unwrap_or("").trim().to_string();
        }
    }
    if !chosen.is_empty() { chosen } else if tier == "smart" { info.smart.to_string() } else { info.fast.to_string() }
}

pub(crate) async fn call_text(conn: &Connection, purpose: &str, system: &str, user: &str, actor: Option<&PublicUser>) -> Value {
    let usage = ai_ops::usage(conn);
    if usage.get("excedido").and_then(Value::as_bool).unwrap_or(false) {
        return json!({"ok": false, "reason": "limite"});
    }
    let raw = raw_settings(conn);
    let provider = raw.get("ai_provider").cloned().filter(|s| !s.is_empty()).unwrap_or_else(|| "deepseek".to_string());
    let info = provider_info(&provider);
    let api_key = raw.get(info.key_setting).cloned().unwrap_or_default().trim().to_string();
    if api_key.is_empty() {
        return json!({"ok": false, "reason": "sin_proveedor"});
    }
    let tier = if purpose == "extraccion" { "fast" } else { "smart" };
    let custom = raw.get(&format!("ai_model_{tier}")).cloned().unwrap_or_default();
    let model = model_for(conn, &provider, tier, &custom);
    let started = Instant::now();
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(45)).build() {
        Ok(c) => c,
        Err(e) => return json!({"ok": false, "reason": "error", "error": e.to_string()}),
    };
    let result = if info.kind == "anthropic" {
        let body = json!({"model": model, "max_tokens": 1200, "system": system, "messages": [{"role": "user", "content": user}], "temperature": 0.3});
        client.post(info.url).header("x-api-key", &api_key).header("anthropic-version", "2023-06-01").json(&body).send().await
    } else {
        let base = if provider == "qwen" { qwen_base(&api_key, raw.get("qwen_base_url").map(String::as_str).unwrap_or("")) } else { String::new() };
        let url = if provider == "qwen" { format!("{base}/chat/completions") } else { info.url.to_string() };
        let body = json!({"model": model, "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}], "temperature": 0.3});
        client.post(url).header("Authorization", format!("Bearer {api_key}")).json(&body).send().await
    };
    let res = match result {
        Ok(r) => r,
        Err(e) => {
            let msg = if e.is_timeout() { "La IA tardó demasiado en responder. Intenta de nuevo.".to_string() } else { format!("No se pudo conectar con el proveedor de IA: {e}") };
            return json!({"ok": false, "reason": "error", "error": msg});
        }
    };
    let status = res.status();
    let text = res.text().await.unwrap_or_default();
    let data: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if !status.is_success() {
        let detail = data.get("error").and_then(|e| e.get("message")).and_then(Value::as_str).unwrap_or("sin detalle");
        let error = match status.as_u16() {
            401 | 403 => format!("La API key de la IA no es válida o no tiene permisos ({}): {detail}", status.as_u16()),
            402 => "La cuenta de IA no tiene saldo disponible (402).".to_string(),
            429 => "Límite de uso de la IA alcanzado (429). Espera un momento.".to_string(),
            code => format!("Error {code} del proveedor de IA: {detail}"),
        };
        return json!({"ok": false, "reason": "error", "error": error});
    }
    let reply = if info.kind == "anthropic" {
        data.get("content").and_then(Value::as_array).map(|blocks| blocks.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("text")).filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n").trim().to_string()).unwrap_or_default()
    } else {
        data.get("choices").and_then(|c| c.get(0)).and_then(|c| c.get("message")).and_then(|m| m.get("content")).and_then(Value::as_str).unwrap_or("").trim().to_string()
    };
    let tokens = ((system.chars().count() + user.chars().count() + reply.chars().count()) as f64 / 4.0).round();
    let actor_name = actor.map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() }).unwrap_or_default();
    let _ = conn.execute("INSERT INTO ai_audit (proposito, proveedor, modelo, ok, tokens, ms, actor, detalle, ts) VALUES (?, ?, ?, 1, ?, ?, ?, '', ?)", rusqlite::params![purpose, provider, model, tokens, started.elapsed().as_millis() as i64, actor_name, now_iso()]);
    json!({"ok": true, "text": reply, "model": model})
}

fn json_text(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

pub async fn ai_test(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let raw = raw_settings(conn);
    let requested = js_or_empty(payload.get("provider"));
    let provider = if PROVIDERS.iter().any(|p| p.key == requested) { requested } else { raw.get("ai_provider").cloned().filter(|s| !s.is_empty()).unwrap_or_else(|| "deepseek".into()) };
    let info = provider_info(&provider);
    let key = raw.get(info.key_setting).cloned().unwrap_or_default();
    if key.trim().is_empty() {
        return Err(AppError::bad(format!("Falta la API key de IA para {}", info.label)));
    }
    let model = model_for(conn, &provider, "fast", "");
    let prompt = payload.get("prompt").filter(|v| js_truthy(Some(v))).map(|v| js_full_string(Some(v))).unwrap_or_else(|| "Confirma en una frase que la conexión funciona y di qué modelo eres.".to_string());
    let res = call_text(conn, "prueba", "Responde en español, en una sola frase corta.", &prompt, None).await;
    if !res.get("ok").and_then(Value::as_bool).unwrap_or(false) {
        return Err(AppError::bad(res.get("error").and_then(Value::as_str).unwrap_or("No se pudo probar la IA")));
    }
    Ok(json!({"ok": true, "provider": provider, "providerLabel": info.label, "model": model, "baseUrl": if provider == "qwen" { qwen_base(&key, raw.get("qwen_base_url").map(String::as_str).unwrap_or("")) } else { String::new() }, "vision": matches!(provider.as_str(), "openai" | "anthropic" | "kimi" | "qwen"), "pdf": provider == "anthropic", "reply": res.get("text").cloned().unwrap_or(Value::Null)}))
}

fn pipeline_deals(conn: &Connection) -> Vec<Value> {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = 'pipelineData'", [], |r| r.get(0)).optional().ok().flatten();
    let Some(data) = raw.and_then(|s| serde_json::from_str::<Value>(&s).ok()) else { return Vec::new() };
    let mut out = Vec::new();
    for st in data.get("stages").and_then(Value::as_array).cloned().unwrap_or_default() {
        let etapa = js_or_empty(st.get("id")); let nombre = js_or_empty(st.get("name")); let conv = num(st.get("conv"));
        for d in st.get("deals").and_then(Value::as_array).cloned().unwrap_or_default() {
            let mut m = d.as_object().cloned().unwrap_or_default();
            m.insert("etapa".into(), Value::String(etapa.clone())); m.insert("etapaNombre".into(), Value::String(nombre.clone())); m.insert("conv".into(), json_number(conv));
            out.push(Value::Object(m));
        }
    }
    out
}

pub async fn client_summary(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let id = js_or_empty(payload.get("accountId")).trim().to_string();
    let id = if id.is_empty() { js_or_empty(payload.get("id")) } else { id };
    let mut stmt = conn.prepare("SELECT * FROM accounts WHERE id = ?")?;
    let mut rows = stmt.query([&id])?;
    let Some(row) = rows.next()? else { return Err(AppError::bad("Cuenta no encontrada")) };
    let mut acc = std::collections::HashMap::new();
    for (i, name) in row.as_ref().column_names().iter().enumerate() { let v = row.get::<_, rusqlite::types::Value>(i).map(|v| match v { rusqlite::types::Value::Text(s) => Value::String(s), rusqlite::types::Value::Integer(n) => json!(n), rusqlite::types::Value::Real(f) => json!(f), _ => Value::Null }).unwrap_or(Value::Null); acc.insert((*name).to_string(), v); }
    let get = |k: &str| js_or_empty(acc.get(k));
    let nombre = get("nombre");
    let ciudad = get("ciudad"); let estado = get("estado");
    let activos: Vec<String> = { let mut s = conn.prepare("SELECT user_nombre FROM account_assignments WHERE account_id = ? AND removed_at = '' ORDER BY created_at DESC")?; s.query_map([&id], |r| r.get::<_, String>(0))?.filter_map(Result::ok).collect() };
    let quotes_count: i64 = conn.query_row("SELECT COUNT(*) FROM quotes WHERE account_id = ? OR cuenta = ?", rusqlite::params![&id, &nombre], |r| r.get(0)).unwrap_or(0);
    let abiertas: i64 = conn.query_row("SELECT COUNT(*) FROM quotes WHERE (account_id = ? OR cuenta = ?) AND estado <> 'enviada'", rusqlite::params![&id, &nombre], |r| r.get(0)).unwrap_or(0);
    let deals: Vec<Value> = pipeline_deals(conn).into_iter().filter(|d| js_or_empty(d.get("accountId")) == id || js_or_empty(d.get("cuenta")).to_lowercase() == nombre.to_lowercase()).collect();
    let valor_deals: f64 = deals.iter().map(|d| num(d.get("valor"))).sum();
    let line1 = if ciudad.is_empty() { format!("{nombre}.") } else { format!("{nombre} · {}{}.", ciudad, if estado.is_empty() { String::new() } else { format!(", {estado}") }) };
    let fallback = format!("{}\nCartera: {} · salud {} · riesgo {}.\nComerciales asignados: {}.\nCotizaciones: {quotes_count} ({abiertas} en borrador).\nOportunidades abiertas: {} por {}.", line1, format_number(num(acc.get("arr"))), format_number(num(acc.get("salud"))), if get("riesgo").is_empty() { "sin evaluar".into() } else { get("riesgo") }, if activos.is_empty() { "sin asignar".into() } else { activos.join(", ") }, deals.len(), format_number(valor_deals));
    let contexto = format!("Cuenta: {nombre}; industria: {}; ciudad: {ciudad}; ARR: {}; salud: {}; riesgo: {}; cotizaciones: {quotes_count}; oportunidades: {}.", get("industria"), format_number(num(acc.get("arr"))), format_number(num(acc.get("salud"))), get("riesgo"), deals.len());
    let res = call_text(conn, "resumen_cliente", "Eres analista comercial. Resume en 5 viñetas el historial del cliente y termina con una próxima acción concreta. Español neutro, sin inventar datos.", &contexto, actor).await;
    let ok = res.get("ok").and_then(Value::as_bool).unwrap_or(false);
    Ok(json!({"accountId": id, "nombre": nombre, "resumen": if ok { json_text(res.get("text").unwrap_or(&Value::Null)) } else { fallback }, "generadoConIA": ok, "motivo": if ok { String::new() } else { js_or_empty(res.get("reason")) }}))
}

pub async fn daily_brief(conn: &Connection, actor: Option<&PublicUser>) -> AppResult<Value> {
    let panel = ai_ops::priority_panel(conn, &json!({"limite": 6}))?;
    let sin_asignar: i64 = conn.query_row("SELECT COUNT(*) FROM accounts a WHERE NOT EXISTS (SELECT 1 FROM account_assignments aa WHERE aa.account_id = a.id AND aa.removed_at = '')", [], |r| r.get(0)).unwrap_or(0);
    let en_riesgo: i64 = conn.query_row("SELECT COUNT(*) FROM accounts WHERE salud > 0 AND salud < 70", [], |r| r.get(0)).unwrap_or(0);
    let cotizaciones: i64 = conn.query_row("SELECT COUNT(*) FROM quotes WHERE estado <> 'enviada'", [], |r| r.get(0)).unwrap_or(0);
    let alta = panel.get("altaPrioridad").and_then(Value::as_i64).unwrap_or(0);
    let total = panel.get("total").and_then(Value::as_i64).unwrap_or(0);
    let fallback = format!("Prioridades: {alta} oportunidades en alta prioridad de {total}.\nCartera: {sin_asignar} clientes sin comercial, {en_riesgo} en riesgo.\nCotizaciones abiertas: {cotizaciones}.");
    let contexto = serde_json::to_string(&json!({"top": panel.get("top"), "sinAsignar": sin_asignar, "enRiesgo": en_riesgo, "cotizaciones": cotizaciones})).unwrap_or_default();
    let res = call_text(conn, "resumen_diario", "Eres jefe comercial. Escribe un resumen diario breve (máx. 6 viñetas) con las prioridades del día y una próxima acción por cada una. Español neutro.", &contexto, actor).await;
    let ok = res.get("ok").and_then(Value::as_bool).unwrap_or(false);
    Ok(json!({"resumen": if ok { json_text(res.get("text").unwrap_or(&Value::Null)) } else { fallback }, "generadoConIA": ok, "motivo": if ok { String::new() } else { js_or_empty(res.get("reason")) }, "datos": {"panel": panel.get("top").cloned().unwrap_or(Value::Null), "sinAsignar": sin_asignar, "enRiesgo": en_riesgo, "cotizaciones": cotizaciones}}))
}

fn heuristic_extract(text: &str) -> Value {
    let chars: Vec<char> = text.chars().collect();
    let mut numero = String::new(); let mut run = String::new(); let mut runs: Vec<String> = Vec::new();
    for c in &chars { if c.is_ascii_digit() { run.push(*c); } else { if run.len() >= 6 && run.len() <= 22 { runs.push(run.clone()); } run.clear(); } }
    if run.len() >= 6 && run.len() <= 22 { runs.push(run); }
    if let Some(n) = runs.into_iter().next() { numero = n; }
    let lower = text.to_lowercase();
    let tipo = if lower.contains("factura") || lower.contains("invoice") { "factura" } else if lower.contains("comprobante") || lower.contains("receipt") || lower.contains("pago") { "comprobante" } else { "documento" };
    let mut monto = String::new();
    if let Some(pos) = text.find('$') { let rest = &text[pos + 1..]; let digits: String = rest.trim_start().chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',').collect(); monto = digits; }
    if monto.is_empty() { if let Some(pos) = lower.find("usd") { let rest = &text[pos + 3..]; let digits: String = rest.trim_start().chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',').collect(); monto = digits; } }
    json!({"tipo": tipo, "numero": numero, "fecha": "", "monto": monto, "confianza": 0.4})
}

pub async fn extract_document(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let id = payload.get("attachmentId").filter(|v| js_truthy(Some(v))).or_else(|| payload.get("id").filter(|v| js_truthy(Some(v)))).map(|v| js_full_string(Some(v))).unwrap_or_default();
    let extracted: Option<String> = conn.query_row("SELECT extracted FROM attachments WHERE id = ?", [&id], |r| r.get(0)).optional()?;
    let Some(extracted) = extracted else { return Err(AppError::bad("Adjunto no encontrado")) };
    let texto = extracted.trim().to_string();
    if texto.is_empty() { return Err(AppError::bad("El documento no tiene texto extraído todavía")); }
    let sliced: String = texto.chars().take(6000).collect();
    let res = call_text(conn, "extraccion", "Extrae datos y responde SOLO con JSON válido con las claves: tipo (factura|comprobante|documento), numero, fecha (YYYY-MM-DD o vacío), monto, remitente, destinatario, confianza (0 a 1). No inventes.", &sliced, actor).await;
    if res.get("ok").and_then(Value::as_bool).unwrap_or(false) {
        let txt = json_text(res.get("text").unwrap_or(&Value::Null)).replace("```json", "").replace("```", "").replace("```JSON", "");
        if let Ok(datos) = serde_json::from_str::<Value>(txt.trim()) {
            return Ok(json!({"attachmentId": id, "datos": datos, "generadoConIA": true, "texto": texto}));
        }
    }
    Ok(json!({"attachmentId": id, "datos": heuristic_extract(&texto), "generadoConIA": false, "texto": texto}))
}

pub async fn extract_with_audit(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let res = extract_document(conn, payload, actor).await?;
    let id = js_or_empty(res.get("attachmentId"));
    log_audit(conn, actor, "extraer", "documento", &id, if res.get("generadoConIA").and_then(Value::as_bool).unwrap_or(false) { "IA" } else { "heurístico" });
    Ok(res)
}

fn market_rows(conn: &Connection, demo: bool) -> Vec<Map<String, Value>> {
    let Ok(mut stmt) = conn.prepare("SELECT * FROM accounts WHERE is_demo = ?") else { return Vec::new() };
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let Ok(rows) = stmt.query_map([if demo { 1 } else { 0 }], |r| { let mut m = Map::new(); for (i, n) in names.iter().enumerate() { let v: rusqlite::types::Value = r.get(i)?; m.insert(n.clone(), match v { rusqlite::types::Value::Null => Value::Null, rusqlite::types::Value::Integer(x) => json!(x), rusqlite::types::Value::Real(x) => json!(x), rusqlite::types::Value::Text(s) => json!(s), rusqlite::types::Value::Blob(_) => Value::Null }); } Ok(m) }) else { return Vec::new() };
    rows.filter_map(Result::ok).collect()
}
fn market_groups(rows: &[Map<String, Value>], field: &str, fallback: &str) -> Vec<Value> {
    let mut counts: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    for r in rows { let raw = js_or_empty(r.get(field)).trim().to_string(); let key = if raw.is_empty() { fallback.to_string() } else { raw }; *counts.entry(key).or_default() += 1; }
    let mut out: Vec<Value> = counts.into_iter().map(|(nombre, cantidad)| json!({"nombre": nombre, "cantidad": cantidad})).collect();
    out.sort_by(|a, b| b["cantidad"].as_i64().unwrap_or(0).cmp(&a["cantidad"].as_i64().unwrap_or(0)).then(a["nombre"].as_str().unwrap_or("").cmp(b["nombre"].as_str().unwrap_or("")))); out
}
fn market_pct(n: i64, total: i64) -> f64 { if total == 0 { 0.0 } else { (n as f64 / total as f64 * 10000.0).round() / 100.0 } }
pub(crate) fn build_market_context(conn: &Connection, demo: bool) -> Value {
    let rows = market_rows(conn, demo); let total = rows.len() as i64;
    let mut ctx = json!({"generado": now_iso(), "entorno": if demo { "simulacion" } else { "real" }, "totalClientes": total});
    if total == 0 { return ctx; }
    let mut frios = 0i64; let mut trabajados = 0i64; let mut clases = [0i64; 4]; let mut sin_clase = 0i64; let mut sin_depto = 0i64; let mut sin_ciudad = 0i64;
    let mut cob = [0i64; 12]; // industria,nit,web,tel,correo,contacto,direccion,ciudad,depto,gestion,conversaciones,alertas
    let mut alertas_cel = 0i64; let mut alertas_dup = 0i64; let mut multi = 0i64; let mut origenes = 0i64;
    for r in &rows {
        if js_or_empty(r.get("gestion")) == "trabajado" { trabajados += 1; } else { frios += 1; }
        match js_or_empty(r.get("clasificacion")).trim().to_uppercase().as_str() { "A" => clases[0]+=1, "B" => clases[1]+=1, "C" => clases[2]+=1, "D" => clases[3]+=1, _ => sin_clase+=1 }
        let non = |k: &str| !js_or_empty(r.get(k)).trim().is_empty();
        if non("industria") { cob[0]+=1; } if non("tax_id") { cob[1]+=1; } if non("sitio_web") { cob[2]+=1; }
        if non("telefono") || non("celulares") { cob[3]+=1; } if non("email") || non("correos") { cob[4]+=1; } if non("contacto") { cob[5]+=1; } if non("direccion") { cob[6]+=1; }
        if non("ciudad") { cob[7]+=1; } else { sin_ciudad+=1; } if non("estado") { cob[8]+=1; } else { sin_depto+=1; }
        if non("notas") { cob[9]+=1; } if num(r.get("num_conversaciones")) > 0.0 || non("notas") { cob[10]+=1; } if non("alertas") { cob[11]+=1; }
        let alert = js_or_empty(r.get("alertas")).to_lowercase(); if alert.contains("celular por confirmar") { alertas_cel+=1; } if alert.contains("posible duplicado") { alertas_dup+=1; }
        let n = num(r.get("num_origenes")); origenes += n as i64; if n > 1.0 { multi+=1; }
    }
    let keys = ["conIndustria","conNIT","conSitioWeb","conTelefono","conCorreo","conContacto","conDireccion","conCiudad","conDepartamento","conGestion","conConversaciones","conAlertas"];
    let mut cobertura = Map::new(); for (i,k) in keys.iter().enumerate() { cobertura.insert(k.to_string(), json!({"cantidad": cob[i], "porcentaje": market_pct(cob[i], total)})); }
    let estados = market_groups(&rows, "estado_cliente", "Sin dato");
    let ubicacion = json!({"porDepartamento": market_groups(&rows, "estado", "Sin departamento"), "porCiudad": market_groups(&rows, "ciudad", "Sin ciudad").into_iter().take(25).collect::<Vec<_>>(), "ciudadesDistintas": market_groups(&rows, "ciudad", "").iter().filter(|x| !js_or_empty(x.get("nombre")).is_empty()).count(), "sinDepartamento": sin_depto, "sinCiudad": sin_ciudad});
    let contactos_total: i64 = rows.iter().filter(|r| !js_or_empty(r.get("contacto")).trim().is_empty()).count() as i64;
    let actividad: Value = conn.query_row("SELECT COUNT(*), COUNT(DISTINCT account_id) FROM account_interactions", [], |r| Ok(json!({"totalInteracciones": r.get::<_, i64>(0)?, "cuentasConInteracciones": r.get::<_, i64>(1)?, "cuentanComoConversacion": r.get::<_, i64>(0)?, "porTipo": [], "proximosPasosFrecuentes": [], "rangoFechas": {"desde":"", "hasta":""}, "sinFecha": 0}))).unwrap_or_else(|_| json!({"totalInteracciones":0,"cuentasConInteracciones":0,"cuentanComoConversacion":0,"porTipo":[],"proximosPasosFrecuentes":[],"rangoFechas":{"desde":"","hasta":""},"sinFecha":0}));
    let obj = ctx.as_object_mut().unwrap();
    obj.insert("gestion".into(), json!({"frios": frios, "trabajados": trabajados, "porcentajeTrabajados": market_pct(trabajados,total)}));
    obj.insert("clasificacionCuenta".into(), json!({"A":clases[0],"B":clases[1],"C":clases[2],"D":clases[3],"sinClasificar":sin_clase,"porcentajeConClasificacion":market_pct(total-sin_clase,total)}));
    obj.insert("estadoCliente".into(), Value::Array(estados));
    obj.insert("coberturaDatos".into(), Value::Object(cobertura));
    obj.insert("tiposRelacion".into(), Value::Array(market_groups(&rows, "tipo_relacion", "Sin tipo de relación")));
    obj.insert("industrias".into(), Value::Array(market_groups(&rows, "industria", "Sin industria registrada")));
    obj.insert("ubicacion".into(), ubicacion);
    obj.insert("origenDatos".into(), json!({"cuentasConMultifuentes": multi, "cuentasConMultiplesFuentes": multi, "promedioRegistrosOrigen": if total>0 {(origenes as f64/total as f64*100.0).round()/100.0} else {0.0}, "principalesFuentes": market_groups(&rows,"fuentes","Sin fuente")}));
    obj.insert("alertas".into(), json!({"cuentasConAlertas":cob[11],"porCelularPrefijo606":alertas_cel,"porPosibleDuplicado":alertas_dup}));
    obj.insert("contactos".into(), json!({"total": contactos_total, "cuentasConContactos": contactos_total, "conCelular": cob[3], "conCorreo": cob[4], "calidadCelular": []}));
    obj.insert("actividadComercial".into(), actividad);
    ctx
}
fn market_top(c: &Value, path: &str, n: usize, empty: &str, skip: &str) -> String { let s: Vec<String> = c.pointer(path).and_then(Value::as_array).map(|a| a.iter().filter(|x| js_or_empty(x.get("nombre")) != skip).take(n).map(|x| format!("{} ({})", js_or_empty(x.get("nombre")), x["cantidad"])).collect()).unwrap_or_default(); if s.is_empty() { empty.to_string() } else { s.join(", ") } }
pub(crate) fn deterministic_market_study(c: &Value) -> String {
    if c["totalClientes"].as_i64().unwrap_or(0) == 0 { return "## Estudio de mercado de la cartera\n\nNo hay clientes cargados en este entorno para analizar.".into(); }
    let f = |v: &Value| v.as_i64().unwrap_or(0); let cl = &c["clasificacionCuenta"]; let cob = &c["coberturaDatos"]; let total=f(&c["totalClientes"]);
    let p = market_pct; let pctv = |v: &Value| v.as_f64().unwrap_or(0.0);
    format!("## Estudio de mercado de la cartera (análisis automático)\n**Universo:** {total} clientes en el entorno {}.\n\n### Composición de la cartera\n- En frío: **{}** ({}%) · Ya trabajados: **{}** ({}%).\n- Clasificación A-D: A {} · B {} · C {} · D {} · sin clasificar {}.\n- Estado del cliente: {}.\n\n### Segmentos por tipo de relación e industria\n- Tipos de relación: {}.\n- Industria registrada en {} clientes ({}%). {}.\n\n### Distribución geográfica\n- Departamentos: {}.\n- Ciudades: {}.\n- Sin departamento: {} · sin ciudad: {}.\n\n### Contactabilidad y calidad de datos\n- Con teléfono/celular: {}% · con correo: {}% · con contacto principal: {}% · con NIT: {}% · con sitio web: {}%.\n- Alertas por revisar: {} cuentas ({} por prefijo 606 y {} por posible duplicado).\n\n### Oportunidades y focos sugeridos (según los datos)\n- Concentrar prospección en sectores y ciudades con mayor volumen.\n- Reactivar clientes en frío con datos de contacto.\n- Cerrar brechas de datos para afinar la segmentación.\n- Revisar cuentas con alertas antes de usarlas en campañas.",
        js_or_empty(c.get("entorno")), f(&c["gestion"]["frios"]), pctv(&c["gestion"]["frios"].as_f64().map(|_| Value::from(p(f(&c["gestion"]["frios"]),total))).unwrap_or(Value::Null)), f(&c["gestion"]["trabajados"]), pctv(&c["gestion"]["porcentajeTrabajados"]), f(cl.get("A").unwrap_or(&Value::Null)), f(cl.get("B").unwrap_or(&Value::Null)), f(cl.get("C").unwrap_or(&Value::Null)), f(cl.get("D").unwrap_or(&Value::Null)), f(cl.get("sinClasificar").unwrap_or(&Value::Null)), market_top(c,"/estadoCliente",8,"sin datos",""), market_top(c,"/tiposRelacion",10,"sin datos",""), f(&cob["conIndustria"]["cantidad"]), pctv(&cob["conIndustria"]["porcentaje"]), market_top(c,"/industrias",10,"sin industrias registradas","Sin industria registrada"), market_top(c,"/ubicacion/porDepartamento",10,"sin departamentos registrados","Sin departamento"), market_top(c,"/ubicacion/porCiudad",12,"sin ciudades registradas","Sin ciudad"), f(&c["ubicacion"]["sinDepartamento"]), f(&c["ubicacion"]["sinCiudad"]), pctv(&cob["conTelefono"]["porcentaje"]), pctv(&cob["conCorreo"]["porcentaje"]), pctv(&cob["conContacto"]["porcentaje"]), pctv(&cob["conNIT"]["porcentaje"]), pctv(&cob["conSitioWeb"]["porcentaje"]), f(&c["alertas"]["cuentasConAlertas"]), f(&c["alertas"]["porCelularPrefijo606"]), f(&c["alertas"]["porPosibleDuplicado"]))
}

pub async fn market_study_run(conn: &Connection, actor: Option<&PublicUser>, demo: bool) -> AppResult<Value> {
    let contexto = build_market_context(conn, demo); let total = contexto["totalClientes"].as_i64().unwrap_or(0);
    let mut res = json!({"ok": false, "reason": "sin_datos"});
    if total > 0 {
        let user_content = format!("Datos agregados de la cartera de clientes (JSON):\n{}\n\nElabora el estudio de mercado solicitado con estos datos.", serde_json::to_string_pretty(&contexto).unwrap_or_default());
        res = call_text(conn, "estudio_mercado", "Eres analista de mercado senior, especializado en B2B en Colombia. Elabora un estudio de mercado con los datos entregados.", &user_content, actor).await;
    }
    let ok = res.get("ok").and_then(Value::as_bool).unwrap_or(false) && !json_text(res.get("text").unwrap_or(&Value::Null)).trim().is_empty();
    let informe = if ok { json_text(res.get("text").unwrap_or(&Value::Null)).trim_start_matches("```").trim().trim_start_matches("markdown").trim().trim_end_matches("```").trim().to_string() } else { deterministic_market_study(&contexto) };
    let millis = Utc::now().timestamp_millis() as u128;
    let id = format!("EST-{}", crate::util::base36(millis).to_uppercase());
    let estudio = json!({"id": id, "creado": now_iso(), "creadoPor": actor.map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else if !u.usuario.is_empty() { u.usuario.clone() } else { "Sistema".to_string() }).unwrap_or_else(|| "Sistema".to_string()), "generadoConIA": ok, "proveedor": if ok { raw_settings(conn).get("ai_provider").cloned().unwrap_or_else(|| "deepseek".into()) } else { String::new() }, "modelo": if ok { json_text(res.get("model").unwrap_or(&Value::Null)) } else { String::new() }, "motivo": if ok { String::new() } else if total == 0 { "sin_datos".to_string() } else { js_or_empty(res.get("reason")) }, "error": if ok { String::new() } else { js_or_empty(res.get("error")) }, "informe": informe, "contexto": contexto});
    conn.execute("INSERT INTO app_state (key, value, updated_at) VALUES ('ai_market_study', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", rusqlite::params![serde_json::to_string(&estudio).unwrap_or_default(), now_iso()])?;
    let detalle = if ok { format!("IA {}/{}", js_or_empty(estudio.get("proveedor")), js_or_empty(estudio.get("modelo"))) } else { format!("determinista ({})", js_or_empty(estudio.get("motivo"))) };
    log_audit(conn, actor, "generar", "estudio_mercado", &js_or_empty(estudio.get("id")), &detalle);
    Ok(json!({"ok": true, "estudio": estudio}))
}

const AI_TASKS_META: [(&str, &str, &str); 5] = [
    ("default", "Conversación general", "El chat y el agente del CRM"),
    ("fast", "Respuestas rápidas", "Consultas cortas y acciones simples"),
    ("smart", "Análisis y razonamiento", "Informes, comparaciones, planeación"),
    ("vision", "Imágenes y bocetos", "Cuando el mensaje trae una imagen"),
    ("audio", "Audios y transcripción", "Qwen escucha primero; Whisper solo si Qwen falla"),
];
const AI_TOOL_NAMES: [&str; 37] = ["resumen_negocio", "listar_cotizaciones", "listar_cuentas", "analisis_ventas", "enviar_audio", "enviar_correo", "crear_borrador_correo", "enviar_whatsapp", "enviar_whatsapp_audio", "listar_pipeline", "crear_oportunidad", "mover_oportunidad", "actualizar_oportunidad", "eliminar_oportunidad", "ver_cuenta", "crear_cuenta", "actualizar_cuenta", "crear_cotizacion", "agregar_concepto_cotizacion", "actualizar_cotizacion", "enviar_cotizacion", "estado_cotizacion", "eliminar_cotizacion", "listar_bandeja", "actualizar_borrador", "enviar_borrador", "descartar_borrador", "listar_conversaciones", "leer_conversacion", "responder_conversacion", "actualizar_conversacion", "listar_automatizaciones", "crear_automatizacion", "activar_automatizacion", "eliminar_automatizacion", "listar_equipo", "ajustar_meta"];

fn mask_secret(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    if chars.is_empty() { return String::new(); }
    if chars.len() <= 12 { return format!("••••{}", chars[chars.len() - 2..].iter().collect::<String>()); }
    format!("{}…{}", chars[..3].iter().collect::<String>(), chars[chars.len() - 4..].iter().collect::<String>())
}

fn js_text(value: Option<&Value>, max: usize) -> String {
    let s = match value {
        Some(Value::String(v)) => v.clone(),
        Some(Value::Null) | None => String::new(),
        Some(v) => v.to_string(),
    };
    s.trim().chars().take(max).collect()
}

fn provider_note(key: &str) -> &'static str {
    match key {
        "deepseek" => "deepseek-reasoner no admite herramientas; el agente usa deepseek-chat.",
        "openai" => "gpt-4o-mini para respuestas rápidas y gpt-4o para análisis.",
        "anthropic" => "Haiku para lo rápido y Sonnet para análisis; además lee PDF.",
        "kimi" => "K3.1 Pro: 1M de contexto y visión nativa; highspeed para respuestas rápidas.",
        _ => "Clave sk-… = pago por uso (dashscope-intl); sk-sp-… = suscripción (token-plan). Probar ajusta el servidor solo.",
    }
}

fn config_models(raw: &std::collections::HashMap<String, String>) -> Map<String, Value> {
    let saved: Value = serde_json::from_str(raw.get("ai_models").map(String::as_str).unwrap_or("")).unwrap_or_else(|_| json!({}));
    let mut out = Map::new();
    for p in PROVIDERS {
        let m = saved.get(p.key);
        let fast = m.and_then(|x| x.get("fast")).and_then(|v| if v.is_null() { None } else { Some(js_full_string(Some(v))) }).unwrap_or_default();
        let smart = m.and_then(|x| x.get("smart")).and_then(|v| if v.is_null() { None } else { Some(js_full_string(Some(v))) }).unwrap_or_default();
        // Node conserva cadenas literales en overrides; solo valores truthy sustituyen el modelo.
        out.insert(p.key.to_string(), json!({"fast": if js_truthy(m.and_then(|x| x.get("fast"))) { fast } else { String::new() }, "smart": if js_truthy(m.and_then(|x| x.get("smart"))) { smart } else { String::new() }}));
    }
    out
}

fn voice_view(raw: &std::collections::HashMap<String, String>) -> Value {
    let chat = raw.get("ai_key_qwen").cloned().unwrap_or_default();
    let own = raw.get("qwen_voice_key").cloned().unwrap_or_default().trim().to_string();
    let key = if own.is_empty() { chat.clone() } else { own.clone() };
    let token = key.trim().starts_with("sk-sp-");
    let override_base = if own.is_empty() { raw.get("qwen_base_url").map(String::as_str).unwrap_or("") } else { "" };
    let base = qwen_base(&key, override_base);
    let derived = base.trim_start_matches("https://").trim_start_matches("http://").split('/').next().unwrap_or("").to_string();
    let saved = raw.get("qwen_audio_host").map(|s| s.trim()).unwrap_or("");
    let explicit = !saved.is_empty() && !(token && saved == "dashscope-intl.aliyuncs.com");
    let asr = raw.get("qwen_asr_model").map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or(if token { "qwen-audio-3.0-asr-flash" } else { "qwen-audio-3.1-asr-flash" });
    let tts = raw.get("qwen_tts_model").map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or(if token { "qwen-audio-3.0-tts-plus" } else { "qwen-audio-3.1-tts-flash" });
    json!({"host": if explicit { saved.to_string() } else { derived }, "voice": raw.get("qwen_voice").map(|s| if s.is_empty() { "longanhuan_v3.1" } else { s.as_str() }).unwrap_or("longanhuan_v3.1"), "asrModel": asr, "ttsModel": tts, "planToken": token, "voiceKeySet": !own.is_empty(), "voiceKeyMasked": mask_secret(&own), "voiceKeyUpdated": raw.get("qwen_voice_key_updated").cloned().unwrap_or_default()})
}

fn routes_view(raw: &std::collections::HashMap<String, String>) -> Map<String, Value> {
    let saved: Value = serde_json::from_str(raw.get("ai_routes").map(String::as_str).unwrap_or("")).unwrap_or_else(|_| json!({}));
    let base = raw.get("ai_provider").map(String::as_str).filter(|p| PROVIDERS.iter().any(|x| x.key == *p)).unwrap_or("deepseek");
    let mut out = Map::new();
    for (id, _, _) in AI_TASKS_META {
        let chosen = saved.get(id).and_then(Value::as_str).unwrap_or("");
        out.insert(id.to_string(), Value::String(if PROVIDERS.iter().any(|p| p.key == chosen) { chosen } else { base }.to_string()));
    }
    out
}

fn keys_set(raw: &std::collections::HashMap<String, String>) -> Map<String, Value> {
    PROVIDERS.iter().map(|p| (p.key.to_string(), Value::Bool(!raw.get(p.key_setting).map(|v| v.trim().is_empty()).unwrap_or(true)))).collect()
}

pub fn config_view(conn: &Connection) -> Value {
    let raw = raw_settings(conn);
    let routes_val = routes_view(&raw);
    let routes = Value::Object(routes_val.clone());
    let default = routes.get("default").and_then(Value::as_str).unwrap_or("deepseek").to_string();
    let info = provider_info(&default);
    let models = config_models(&raw);
    let keys = keys_set(&raw);
    let mut keys_masked = Map::new(); let mut keys_updated = Map::new();
    for p in PROVIDERS {
        keys_masked.insert(p.key.to_string(), json!(mask_secret(raw.get(p.key_setting).map(String::as_str).unwrap_or(""))));
        keys_updated.insert(p.key.to_string(), json!(raw.get(&format!("ai_key_updated_{}", p.key)).cloned().unwrap_or_default()));
    }
    let voz = voice_view(&raw);
    let voice_key = raw.get("qwen_voice_key").map(|s| !s.trim().is_empty()).unwrap_or(false) || keys.get("qwen").and_then(Value::as_bool).unwrap_or(false);
    let mut audio_first = String::new();
    if voice_key { audio_first = "qwen".into(); }
    if audio_first.is_empty() { if let Some(p) = routes.get("audio").and_then(Value::as_str) { if (p == "qwen" && voice_key) || (p == "openai" && keys.get("openai").and_then(Value::as_bool).unwrap_or(false)) { audio_first = p.into(); } } }
    if audio_first.is_empty() && keys.get("openai").and_then(Value::as_bool).unwrap_or(false) { audio_first = "openai".into(); }
    let mut tareas = Map::new();
    for (id, _, _) in AI_TASKS_META {
        let prov = if id == "audio" {
            if !audio_first.is_empty() { audio_first.clone() } else { let route = routes.get("audio").and_then(Value::as_str).unwrap_or("qwen"); if route == "qwen" || route == "openai" { route.to_string() } else { "qwen".to_string() } }
        } else { routes.get(id).and_then(Value::as_str).unwrap_or(&default).to_string() };
        let modelo = if id == "audio" {
            if prov == "qwen" { voz.get("asrModel").cloned().unwrap_or(json!("")) } else if prov == "openai" { json!("whisper-1") } else { json!("sin transcripción") }
        } else { json!(model_for(conn, &prov, if id == "fast" { "fast" } else { "smart" }, models.get(&prov).and_then(|m| m.get(if id == "fast" { "fast" } else { "smart" })).and_then(Value::as_str).unwrap_or(""))) };
        tareas.insert(id.to_string(), json!({"provider": prov, "model": modelo}));
    }
    let mut provider_models = Map::new();
    for p in PROVIDERS {
        provider_models.insert(p.key.to_string(), json!({"fast": model_for(conn, p.key, "fast", models.get(p.key).and_then(|m| m.get("fast")).and_then(Value::as_str).unwrap_or("")), "smart": model_for(conn, p.key, "smart", models.get(p.key).and_then(|m| m.get("smart")).and_then(Value::as_str).unwrap_or(""))}));
    }
    let providers: Vec<Value> = PROVIDERS.iter().map(|p| json!({"key": p.key, "label": p.label, "kind": p.kind, "fast": p.fast, "smart": p.smart, "caps": {"vision": p.key != "deepseek", "pdf": p.key == "anthropic"}, "note": provider_note(p.key), "hasKey": keys.get(p.key).and_then(Value::as_bool).unwrap_or(false), "masked": keys_masked.get(p.key), "updated": keys_updated.get(p.key)})).collect();
    let tasks: Vec<Value> = AI_TASKS_META.iter().map(|(id, label, hint)| json!({"id": id, "label": label, "hint": hint})).collect();
    json!({"provider": default, "label": info.label, "hasKey": !raw.get(info.key_setting).map(|v| v.is_empty()).unwrap_or(true), "keysSet": keys, "keysMasked": keys_masked, "keysUpdated": keys_updated, "routes": routes, "tareas": tareas, "tasks": tasks, "providerModels": provider_models, "voz": voz, "baseUrl": qwen_base(raw.get("ai_key_qwen").map(String::as_str).unwrap_or(""), raw.get("qwen_base_url").map(String::as_str).unwrap_or("")), "baseUrlSaved": raw.get("qwen_base_url").map(|v| v.trim().to_string()).unwrap_or_default(), "models": {"fast": model_for(conn, &default, "fast", models.get(&default).and_then(|m| m.get("fast")).and_then(Value::as_str).unwrap_or("")), "smart": model_for(conn, &default, "smart", models.get(&default).and_then(|m| m.get("smart")).and_then(Value::as_str).unwrap_or(""))}, "modelsCustom": models, "note": provider_note(&default), "providers": providers, "tools": AI_TOOL_NAMES.to_vec()})
}

fn upsert_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", rusqlite::params![key, value])?;
    Ok(())
}

pub fn save_config(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload;
    let settings = raw_settings(conn);
    let current = routes_view(&settings);
    let requested = js_or_empty(p.get("provider"));
    let provider = if PROVIDERS.iter().any(|x| x.key == requested) { requested.clone() } else { current.get("default").and_then(Value::as_str).unwrap_or("deepseek").to_string() };
    let slot = provider_info(&provider).key_setting;
    let mut accion = "sin cambios".to_string();
    let mut guardadas: Vec<Value> = Vec::new();
    let clear = p.get("clearKey") == Some(&Value::Bool(true)) || p.get("clearKey").and_then(Value::as_str) == Some("true");
    if clear {
        conn.execute("DELETE FROM settings WHERE key = ? OR key = ?", rusqlite::params![slot, format!("ai_key_updated_{provider}")])?;
        accion = "clave eliminada".into();
    } else if let Some(keys) = p.get("keys").filter(|v| v.is_object()) {
        for info in PROVIDERS {
            let nueva = js_text(keys.get(info.key), 300);
            if nueva.is_empty() { continue; }
            upsert_setting(conn, info.key_setting, &nueva)?;
            upsert_setting(conn, &format!("ai_key_updated_{}", info.key), &now_iso())?;
            guardadas.push(json!(info.label));
        }
        if guardadas.len() == 1 { accion = "clave guardada".into(); } else if guardadas.len() > 1 { accion = format!("{} claves guardadas", guardadas.len()); }
    } else if !js_text(p.get("apiKey"), 300).is_empty() {
        upsert_setting(conn, slot, &js_text(p.get("apiKey"), 300))?;
        upsert_setting(conn, &format!("ai_key_updated_{provider}"), &now_iso())?;
        accion = "clave guardada".into();
    }
    let mut routes = current;
    if let Some(r) = p.get("routes").filter(|v| v.is_object()) {
        for (id, _, _) in AI_TASKS_META {
            let chosen = r.get(id).map(|v| if v.is_null() { String::new() } else { js_full_string(Some(v)) }).unwrap_or_default();
            if PROVIDERS.iter().any(|x| x.key == chosen) { routes.insert(id.to_string(), json!(chosen)); }
        }
    }
    let has_routes = p.get("routes").map(|v| js_truthy(Some(v))).unwrap_or(false);
    if !requested.is_empty() && PROVIDERS.iter().any(|x| x.key == requested) && !has_routes && !clear { routes.insert("default".into(), json!(provider)); }
    let default = routes.get("default").and_then(Value::as_str).unwrap_or("deepseek").to_string();
    upsert_setting(conn, "ai_routes", &Value::Object(routes.clone()).to_string())?;
    upsert_setting(conn, "ai_provider", &default)?;
    let mut overrides = config_models(&settings);
    if let Some(models) = p.get("models").filter(|v| v.is_object()) {
        for info in PROVIDERS {
            if !js_truthy(models.get(info.key)) { continue; }
            let m = models.get(info.key).unwrap();
            overrides.insert(info.key.to_string(), json!({"fast": js_text(m.get("fast"), 80), "smart": js_text(m.get("smart"), 80)}));
        }
    } else if p.get("modelFast").is_some() || p.get("modelSmart").is_some() {
        let old = overrides.get(&provider).cloned().unwrap_or_else(|| json!({}));
        let fast = if p.get("modelFast").is_some() { js_text(p.get("modelFast"), 80) } else { json_text(old.get("fast").unwrap_or(&Value::Null)) };
        let smart = if p.get("modelSmart").is_some() { js_text(p.get("modelSmart"), 80) } else { json_text(old.get("smart").unwrap_or(&Value::Null)) };
        overrides.insert(provider.clone(), json!({"fast": fast, "smart": smart}));
    }
    upsert_setting(conn, "ai_models", &Value::Object(overrides).to_string())?;
    if let Some(v) = p.get("baseUrl").filter(|v| !v.is_null()) {
        let base = js_text(Some(v), 200);
        if base.is_empty() { conn.execute("DELETE FROM settings WHERE key = 'qwen_base_url'", [])?; } else { upsert_setting(conn, "qwen_base_url", &base)?; }
    }
    if let Some(voice) = p.get("voice").filter(|v| v.is_object()) {
        let datos = js_text(voice.get("key"), 300);
        let vc = voice.get("clearKey") == Some(&Value::Bool(true)) || voice.get("clearKey").and_then(Value::as_str) == Some("true");
        if vc {
            conn.execute("DELETE FROM settings WHERE key = 'qwen_voice_key' OR key = 'qwen_voice_key_updated'", [])?;
        } else if !datos.is_empty() {
            upsert_setting(conn, "qwen_voice_key", &datos)?; upsert_setting(conn, "qwen_voice_key_updated", &now_iso())?;
        }
        for (field, key, max) in [("host", "qwen_audio_host", 120), ("voice", "qwen_voice", 60), ("asrModel", "qwen_asr_model", 80), ("ttsModel", "qwen_tts_model", 80)] {
            if let Some(v) = voice.get(field).filter(|v| !v.is_null()) { upsert_setting(conn, key, &js_text(Some(v), max))?; }
        }
    }
    let mut out = config_view(conn);
    if let Some(obj) = out.as_object_mut() {
        obj.insert("ok".into(), json!(true)); obj.insert("accion".into(), json!(accion)); obj.insert("savedKeys".into(), json!(guardadas));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn memory_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)").unwrap();
        conn
    }

    #[test]
    fn config_masks_secrets_and_exposes_routes_and_tools() {
        let conn = memory_db();
        upsert_setting(&conn, "ai_key_deepseek", "sk-secret-value-123456").unwrap();
        let cfg = config_view(&conn);
        assert_eq!(cfg["provider"], "deepseek");
        assert_eq!(cfg["hasKey"], true);
        assert_eq!(cfg["keysMasked"]["deepseek"], "sk-…3456");
        assert!(!cfg.to_string().contains("sk-secret-value-123456"));
        assert_eq!(cfg["routes"]["audio"], "deepseek");
        assert_eq!(cfg["tools"].as_array().unwrap().len(), 37);
        assert_eq!(cfg["tareas"]["audio"]["provider"], "qwen");
        assert_eq!(cfg["tareas"]["audio"]["model"], "qwen-audio-3.1-asr-flash");
    }

    #[test]
    fn save_config_updates_routes_models_and_voice_without_exposing_keys() {
        let conn = memory_db();
        let saved = save_config(&conn, &json!({
            "provider": "openai", "apiKey": "sk-openai-secret-987654",
            "routes": {"fast": "openai", "smart": "anthropic", "vision": "inventado"},
            "modelFast": "gpt-custom", "baseUrl": "https://audio.example.test/",
            "voice": {"key": "sk-voice-secret-11112222", "host": "audio.example.test", "asrModel": "asr-custom"}
        })).unwrap();
        assert_eq!(saved["accion"], "clave guardada");
        assert_eq!(saved["provider"], "deepseek");
        assert_eq!(saved["routes"]["default"], "deepseek");
        assert_eq!(saved["routes"]["smart"], "anthropic");
        assert_eq!(saved["routes"]["vision"], "deepseek");
        assert_eq!(saved["models"]["fast"], "deepseek-chat");
        assert_eq!(saved["modelsCustom"]["openai"]["fast"], "gpt-custom");
        assert_eq!(saved["providers"][1]["fast"], "gpt-4o-mini");
        assert_eq!(saved["voz"]["host"], "audio.example.test");
        assert_eq!(saved["voz"]["asrModel"], "asr-custom");
        assert!(!saved.to_string().contains("secret"));
        let raw = raw_settings(&conn);
        assert_eq!(raw.get("ai_key_openai").unwrap(), "sk-openai-secret-987654");
        assert_eq!(raw.get("ai_provider").unwrap(), "deepseek");
        let cleared = save_config(&conn, &json!({"clearKey": true})).unwrap();
        assert_eq!(cleared["accion"], "clave eliminada");
        assert_eq!(cleared["hasKey"], false);
    }
}
