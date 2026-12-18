use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::chats::{js_or_empty, js_full_string, num};
use crate::error::{AppError, AppResult};
use crate::settings::raw_settings;
use crate::users::{PublicUser, can_access_all, has_perm};

const READONLY: [&str; 9] = ["resumen_negocio", "listar_cotizaciones", "listar_cuentas", "analisis_ventas", "listar_pipeline", "listar_conversaciones", "listar_equipo", "listar_automatizaciones", "listar_bandeja"];

fn rule(name: &str) -> Option<&'static [&'static str]> {
    match name {
        "listar_cotizaciones" => Some(&["quotes"]),
        "listar_cuentas" => Some(&["account"]),
        "analisis_ventas" | "listar_equipo" => Some(&["analytics"]),
        "listar_pipeline" => Some(&["pipeline"]),
        "listar_conversaciones" => Some(&["chats"]),
        "listar_automatizaciones" => Some(&["automations"]),
        "listar_bandeja" => Some(&["email"]),
        _ => None,
    }
}

fn allowed(actor: Option<&PublicUser>, name: &str) -> bool {
    let Some(user) = actor else { return false };
    match rule(name) {
        None => has_perm(user, "ia"),
        Some(keys) if keys.len() == 1 => has_perm(user, keys[0]),
        Some(keys) => can_access_all(user, keys),
    }
}

fn definition(name: &str, description: &str, properties: Value) -> Value {
    json!({"type": "function", "function": {"name": name, "description": description, "parameters": {"type": "object", "properties": properties}}})
}

pub fn offered(actor: Option<&PublicUser>) -> Vec<Value> {
    let all = vec![
        definition("resumen_negocio", "Resumen real del CRM: cartera, cotizaciones, pipeline y metas.", json!({})),
        definition("listar_cotizaciones", "Lista cotizaciones con cliente, estado y total.", json!({"estado": {"type": "string"}, "cuenta": {"type": "string"}, "limite": {"type": "number"}})),
        definition("listar_cuentas", "Lista cuentas con industria, ciudad, estado y salud.", json!({"q": {"type": "string"}, "limite": {"type": "number"}})),
        definition("analisis_ventas", "Analiza clientes agrupados por estado o por mes.", json!({"agrupar_por": {"type": "string", "enum": ["estado", "mes"]}})),
        definition("listar_pipeline", "Lista oportunidades del pipeline.", json!({})),
        definition("listar_conversaciones", "Lista conversaciones de clientes.", json!({"limite": {"type": "number"}})),
        definition("listar_equipo", "Lista el equipo comercial y sus métricas.", json!({})),
        definition("listar_automatizaciones", "Lista automatizaciones configuradas.", json!({})),
        definition("listar_bandeja", "Lista correos de la bandeja.", json!({"limite": {"type": "number"}})),
    ];
    all.into_iter().filter(|t| allowed(actor, t["function"]["name"].as_str().unwrap_or(""))).collect()
}

fn query_json(conn: &Connection, sql: &str, limit: Option<i64>) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare(sql)?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut rows = if let Some(n) = limit { stmt.query([n])? } else { stmt.query([])? };
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        let mut o = Map::new();
        for (i, name) in names.iter().enumerate() {
            let v: rusqlite::types::Value = row.get(i)?;
            o.insert(name.clone(), match v { rusqlite::types::Value::Null => Value::Null, rusqlite::types::Value::Integer(n) => json!(n), rusqlite::types::Value::Real(n) => json!(n), rusqlite::types::Value::Text(s) => Value::String(s), rusqlite::types::Value::Blob(_) => Value::Null });
        }
        out.push(Value::Object(o));
    }
    Ok(out)
}

fn state_value(conn: &Connection, key: &str) -> Value {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = ?", [key], |r| r.get(0)).ok();
    raw.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_else(|| json!({}))
}

fn norm(v: Option<&Value>) -> String { js_or_empty(v).to_lowercase() }

pub fn execute(conn: &Connection, name: &str, args: &Value, actor: Option<&PublicUser>) -> Value {
    if !READONLY.contains(&name) { return json!({"ok": false, "error": "Herramienta no disponible en el agente Rust"}); }
    if !allowed(actor, name) { return json!({"ok": false, "error": "Tu usuario no tiene permiso para esa acción"}); }
    let result: AppResult<Value> = (|| {
        let r = raw_settings(conn);
        let demo_only = r.get("dry_run").map(|v| v == "false").unwrap_or(false);
        match name {
            "resumen_negocio" => {
                let accounts = query_json(conn, "SELECT COALESCE(owner_id,'') ownerId, COALESCE(owner,'') owner, COALESCE(arr,0) arr, COALESCE(salud,0) salud FROM accounts", None)?;
                                let quotes = query_json(conn, "SELECT COALESCE((SELECT SUM(COALESCE(cantidad,0)*COALESCE(precio,0)) FROM quote_items WHERE quote_id=quotes.id),0) total FROM quotes", None)?;
                let pipeline = state_value(conn, "pipelineData");
                let mut deals = Vec::new();
                for st in pipeline.get("stages").and_then(Value::as_array).cloned().unwrap_or_default() { deals.extend(st.get("deals").and_then(Value::as_array).cloned().unwrap_or_default()); }
                let open: Vec<&Value> = deals.iter().filter(|d| !d.get("won").map(|v| crate::users::js_truthy(Some(v))).unwrap_or(false) && !d.get("lost").map(|v| crate::users::js_truthy(Some(v))).unwrap_or(false)).collect();
                let weighted: f64 = open.iter().map(|d| num(d.get("valor")) * num(d.get("probabilidad")) / 100.0).sum();
                Ok(json!({"ok": true, "clientes": {"total": accounts.len(), "sin_asignar": accounts.iter().filter(|a| norm(a.get("ownerId")).is_empty() && norm(a.get("owner")).is_empty()).count()}, "cotizaciones": {"total": quotes.len(), "valor": quotes.iter().map(|q| num(q.get("total"))).sum::<f64>().round()}, "pipeline": {"abiertas": open.len(), "ponderado": weighted.round()}, "modo": if r.get("dry_run").map(|v| v != "false").unwrap_or(true) { "simulacion" } else { "real" }}))
            }
            "listar_cotizaciones" => {
                let limit = (num(args.get("limite")) as i64).clamp(1, 60).max(if args.get("limite").is_some() { 1 } else { 20 });
                let estado = norm(args.get("estado")); let cuenta = norm(args.get("cuenta"));
                let rows = query_json(conn, "SELECT *, COALESCE((SELECT SUM(COALESCE(cantidad,0)*COALESCE(precio,0)) FROM quote_items WHERE quote_id=quotes.id),0) AS total FROM quotes ORDER BY created_at DESC", None)?;
                let list: Vec<Value> = rows.into_iter().filter(|q| cuenta.is_empty() || norm(q.get("cuenta")).contains(&cuenta)).filter(|q| estado.is_empty() || norm(q.get("estado")) == estado).take(limit as usize).map(|q| json!({"id": q.get("id"), "numero": q.get("numero"), "cuenta": q.get("cuenta"), "estado": q.get("estado"), "total": q.get("total")})).collect();
                Ok(json!({"ok": true, "total": list.len(), "cotizaciones": list}))
            }
            "listar_cuentas" => {
                let raw_limit = args.get("limite").map(|v| num(Some(v)) as i64).unwrap_or(30); let limit = raw_limit.clamp(1, 200) as usize;
                let q = norm(args.get("q")); let rows = query_json(conn, "SELECT * FROM accounts", None)?;
                let list: Vec<Value> = rows.into_iter().filter(|c| q.is_empty() || format!("{} {} {} {}", norm(c.get("nombre")), norm(c.get("industria")), norm(c.get("ciudad")), norm(c.get("contacto"))).to_lowercase().contains(&q)).take(limit).map(|c| json!({"id": c.get("id"), "nombre": c.get("nombre"), "industria": c.get("industria"), "ciudad": c.get("ciudad"), "estado": c.get("estado"), "salud": c.get("salud"), "contacto": c.get("contacto")})).collect();
                Ok(json!({"ok": true, "total": list.len(), "cuentas": list}))
            }
            "analisis_ventas" => {
                let by = if args.get("agrupar_por").and_then(Value::as_str) == Some("mes") { "mes" } else { "estado" };
                let rows = query_json(conn, "SELECT * FROM accounts", None)?; let mut groups: Map<String, Value> = Map::new();
                for row in &rows {
                    let key = if by == "mes" { js_or_empty(row.get("created_at")).chars().take(7).collect::<String>() } else { let s = js_or_empty(row.get("estado")); if s.is_empty() { "Sin estado".into() } else { s } };
                    let e = groups.entry(key.clone()).or_insert_with(|| json!({"grupo": key, "clientes": 0, "valor": 0.0}));
                    let clientes = num(e.get("clientes")) + 1.0; let valor = num(e.get("valor")) + num(row.get("arr"));
                    if let Some(o) = e.as_object_mut() { o.insert("clientes".into(), json!(clientes)); o.insert("valor".into(), json!(valor)); }
                }
                let mut list: Vec<Value> = groups.into_values().collect(); list.sort_by(|a, b| num(b.get("valor")).partial_cmp(&num(a.get("valor"))).unwrap_or(std::cmp::Ordering::Equal));
                let total: f64 = list.iter().map(|g| num(g.get("valor"))).sum();
                Ok(json!({"ok": true, "agrupado_por": by, "total_clientes": rows.len(), "total_valor": total, "grupos": list}))
            }
            "listar_pipeline" => {
                let pipeline = state_value(conn, "pipelineData"); let mut list = Vec::new();
                for st in pipeline.get("stages").and_then(Value::as_array).cloned().unwrap_or_default() { for d in st.get("deals").and_then(Value::as_array).cloned().unwrap_or_default() { list.push(json!({"id": d.get("id"), "cuenta": d.get("cuenta"), "contacto": d.get("contacto"), "valor": d.get("valor"), "etapa": st.get("id"), "etapaNombre": st.get("name"), "probabilidad": d.get("probabilidad"), "owner": d.get("owner"), "siguiente_accion": d.get("siguiente_accion")})); } }
                Ok(json!({"ok": true, "total": list.len(), "oportunidades": list}))
            }
            "listar_conversaciones" => {
                let data = state_value(conn, "chatsData"); let limit = args.get("limite").map(|v| num(Some(v)) as usize).unwrap_or(30).clamp(1, 100);
                let list: Vec<Value> = data.get("threads").and_then(Value::as_array).cloned().unwrap_or_default().into_iter().take(limit).map(|t| json!({"id": t.get("id"), "canal": t.get("canal"), "participante": t.get("participante"), "estado": t.get("estado"), "no_leidos": t.get("no_leidos"), "ultimo": t.get("ultimo"), "ultima_fecha": t.get("ultima_fecha")})).collect();
                Ok(json!({"ok": true, "total": list.len(), "conversaciones": list}))
            }
            "listar_equipo" => {
                let raw = state_value(conn, "teamData"); let members = raw.get("members").and_then(Value::as_array).cloned().unwrap_or_default(); let list: Vec<Value> = members.into_iter().map(|m| json!({"id": m.get("id"), "nombre": m.get("nombre"), "rol": m.get("rol"), "email": m.get("email")})).collect();
                Ok(json!({"ok": true, "total": list.len(), "equipo": list}))
            }
            "listar_automatizaciones" => {
                let raw = state_value(conn, "automationsData"); let list = raw.get("automations").and_then(Value::as_array).cloned().unwrap_or_default();
                let activas = list.iter().filter(|x| x.get("activa").map(|v| crate::users::js_truthy(Some(v))).unwrap_or(false)).count();
                let items: Vec<Value> = list.iter().map(|x| json!({"id": x.get("id"), "nombre": x.get("nombre"), "flujo": x.get("flujo"), "disparador": x.get("disparador"), "condicion": x.get("condicion"), "accion": x.get("accion"), "activa": x.get("activa"), "ejecuciones": x.get("ejecuciones"), "metrica": x.get("metrica")})).collect();
                Ok(json!({"ok": true, "total": items.len(), "activas": activas, "automatizaciones": items, "opciones": raw.get("options").cloned().unwrap_or(json!({}))}))
            }
            "listar_bandeja" => {
                let limit = args.get("limite").map(|v| num(Some(v)) as usize).unwrap_or(20).clamp(1, 100); let rows = query_json(conn, "SELECT * FROM emails ORDER BY creado DESC LIMIT ?", Some(limit as i64)).unwrap_or_default();
                let list: Vec<Value> = rows.into_iter().map(|e| json!({"id": e.get("id"), "para": e.get("para"), "asunto": e.get("asunto"), "estado": e.get("estado"), "cuenta": e.get("cuenta"), "creado": e.get("creado")})).collect();
                Ok(json!({"ok": true, "total": list.len(), "correos": list, "modo": if demo_only { "real" } else { "simulacion" }}))
            }
            _ => Ok(json!({"ok": false, "error": "Herramienta no disponible"})),
        }
    })();
    result.unwrap_or_else(|e| json!({"ok": false, "error": e.message}))
}

async fn post(client: &reqwest::Client, url: &str, key: &str, body: &Value) -> Result<Value, String> {
    let res = client.post(url).bearer_auth(key).json(body).send().await.map_err(|e| if e.is_timeout() { "La IA tardó demasiado en responder. Intenta de nuevo.".to_string() } else { format!("No se pudo conectar con el proveedor de IA: {e}") })?;
    let status = res.status(); let raw = res.text().await.unwrap_or_default(); let data: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
    if !status.is_success() {
        let detail = data.pointer("/error/message").and_then(Value::as_str).unwrap_or("sin detalle");
        return Err(match status.as_u16() { 401 | 403 => format!("La API key de la IA no es válida o no tiene permisos ({}): {detail}", status.as_u16()), 402 => "La cuenta de IA no tiene saldo disponible (402).".into(), 429 => "Límite de uso de la IA alcanzado (429). Espera un momento.".into(), c => format!("Error {c} del proveedor de IA: {detail}") });
    }
    if data.is_null() { return Err("El proveedor de IA devolvió una respuesta no válida.".into()); }
    Ok(data)
}

pub async fn run(conn: &Connection, system: &str, history: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let raw = raw_settings(conn); let provider = raw.get("ai_provider").map(String::as_str).filter(|s| !s.is_empty()).unwrap_or("deepseek");
    let key_name = format!("ai_key_{provider}"); let key = raw.get(&key_name).cloned().unwrap_or_default();
    let url = if provider == "qwen" { format!("{}/chat/completions", crate::ai_core::qwen_base_for(&key, raw.get("qwen_base_url").map(String::as_str).unwrap_or(""))) } else { crate::ai_core::provider_url(provider).to_string() };
    let model = crate::ai_core::model_for_task(conn, provider, "smart");
    let tools = offered(actor);
    let mut messages: Vec<Value> = vec![json!({"role": "system", "content": system})];
    for m in history.as_array().cloned().unwrap_or_default() {
        let role = js_or_empty(m.get("role")); let content = js_full_string(m.get("content")).chars().take(4000).collect::<String>();
        if (role == "user" || role == "assistant") && !content.is_empty() { messages.push(json!({"role": role, "content": content})); }
    }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(45)).build().map_err(|e| AppError::internal(e.to_string()))?;
    let started = Instant::now(); let mut steps: Vec<Value> = Vec::new(); let mut input_tokens = 0i64; let mut output_tokens = 0i64;
    for _ in 0..5 {
        let mut body = json!({"model": model, "messages": messages, "temperature": 0.3});
        if !tools.is_empty() { body["tools"] = Value::Array(tools.clone()); }
        let data = post(&client, &url, &key, &body).await.map_err(AppError::bad)?;
        input_tokens += data.pointer("/usage/prompt_tokens").and_then(Value::as_i64).unwrap_or(0);
        output_tokens += data.pointer("/usage/completion_tokens").and_then(Value::as_i64).unwrap_or(0);
        let message = data.pointer("/choices/0/message").cloned().unwrap_or(Value::Null);
        let calls = message.get("tool_calls").and_then(Value::as_array).cloned().unwrap_or_default();
        if calls.is_empty() {
            let reply = js_or_empty(message.get("content"));
            if input_tokens == 0 { input_tokens = (messages.iter().map(|m| js_or_empty(m.get("content")).chars().count()).sum::<usize>() + reply.chars().count()) as i64 / 4; }
            if output_tokens == 0 { output_tokens = (reply.chars().count() / 4) as i64; }
            let _ = conn.execute("INSERT INTO ai_audit (proposito, proveedor, modelo, ok, tokens, ms, actor, detalle, ts) VALUES ('agente', ?, ?, 1, ?, ?, ?, ?, ?)", rusqlite::params![provider, model, input_tokens + output_tokens, started.elapsed().as_millis() as i64, actor.map(|u| if u.nombre.is_empty() { u.usuario.clone() } else { u.nombre.clone() }).unwrap_or_default(), if steps.is_empty() { "sin herramientas" } else { "con herramientas" }, crate::settings::now_iso()]);
            return Ok(json!({"reply": reply, "steps": steps, "changed": steps.iter().any(|s| s["readonly"] == false), "inputTokens": input_tokens, "outputTokens": output_tokens}));
        }
        messages.push(message);
        for call in calls {
            let name = js_or_empty(call.pointer("/function/name")); let raw_args = js_or_empty(call.pointer("/function/arguments"));
            let args: Value = serde_json::from_str(&raw_args).unwrap_or_else(|_| json!({}));
            let result = execute(conn, &name, &args, actor);
            steps.push(json!({"name": name, "ok": result.get("ok") == Some(&Value::Bool(true)), "detalle": if result.get("ok") == Some(&Value::Bool(true)) { String::new() } else { js_or_empty(result.get("error")) }, "readonly": READONLY.contains(&name.as_str())}));
            messages.push(json!({"role": "tool", "tool_call_id": call.get("id"), "name": name, "content": result.to_string()}));
        }
    }
    Err(AppError::bad("La IA superó el máximo de pasos permitido."))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(perms: Value) -> PublicUser {
        let mut u = PublicUser { id: "U1".into(), usuario: "u".into(), nombre: "U".into(), email: "u@test.co".into(), rol: "ventas".into(), rol_label: "Ventas".into(), is_super: false, invitado: false, reunion_id: "".into(), acceso_hasta: "".into(), acceso_vencido: false, activo: true, permisos: Map::new(), debe_cambiar: false, temporal: false, tema: json!({}), creado: "".into(), actualizado: "".into(), ultimo_acceso: "".into(), avatar: "".into() };
        u.permisos = perms.as_object().cloned().unwrap_or_default();
        u
    }

    #[test]
    fn tools_require_their_section_and_mutating_tools_are_not_exposed() {
        let conn = Connection::open_in_memory().unwrap();
        let u = user(json!({"ia": true, "clients": true}));
        let offered_names: Vec<String> = offered(Some(&u)).iter().filter_map(|t| t.pointer("/function/name").and_then(Value::as_str).map(str::to_string)).collect();
        assert_eq!(offered_names, vec!["resumen_negocio"]);
        let denied = execute(&conn, "listar_cuentas", &json!({}), Some(&u));
        assert_eq!(denied["ok"], false);
        let unavailable = execute(&conn, "crear_automatizacion", &json!({"nombre": "x"}), Some(&user(json!({"ia": true, "automations": true, "edit": true}))));
        assert_eq!(unavailable["ok"], false);
        assert!(READONLY.iter().all(|n| execute(&conn, n, &json!({}), None)["error"] == "Tu usuario no tiene permiso para esa acción"));
    }
}
