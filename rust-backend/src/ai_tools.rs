use std::path::Path;
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::chats::{js_or_empty, js_full_string, num};
use crate::error::{AppError, AppResult};
use crate::quotes;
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
        "crear_automatizacion" | "activar_automatizacion" => Some(&["automations", "edit"]),
        "eliminar_automatizacion" => Some(&["automations", "delete"]),
        "crear_cuenta" | "actualizar_cuenta" => Some(&["account", "edit"]),
        "crear_oportunidad" | "mover_oportunidad" | "actualizar_oportunidad" => Some(&["pipeline", "edit"]),
        "eliminar_oportunidad" => Some(&["pipeline", "delete"]),
        "ver_cuenta" => Some(&["account"]),
        "crear_cotizacion" | "agregar_concepto_cotizacion" | "actualizar_cotizacion" => Some(&["quotes", "edit"]),
        "eliminar_cotizacion" => Some(&["quotes", "delete"]),
        "actualizar_conversacion" | "responder_conversacion" => Some(&["chats", "edit"]),
        "eliminar_conversacion" => Some(&["chats", "delete"]),
        "leer_conversacion" => Some(&["chats"]),
        "enviar_whatsapp" => Some(&["chats", "edit"]),
        "estado_cotizacion" => Some(&["quotes"]),
        "ajustar_meta" => Some(&["analytics", "edit"]),
        "crear_borrador_correo" | "actualizar_borrador" | "descartar_borrador" | "enviar_borrador" | "enviar_correo" => Some(&["email"]),
        "enviar_cotizacion" => Some(&["quotes", "edit"]),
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

const IMPLEMENTED: [&str; 35] = ["resumen_negocio", "listar_cotizaciones", "listar_cuentas", "analisis_ventas", "listar_pipeline", "listar_conversaciones", "listar_equipo", "listar_automatizaciones", "listar_bandeja", "crear_cuenta", "actualizar_cuenta", "crear_oportunidad", "mover_oportunidad", "crear_automatizacion", "ver_cuenta", "crear_cotizacion", "agregar_concepto_cotizacion", "actualizar_cotizacion", "eliminar_cotizacion", "actualizar_conversacion", "responder_conversacion", "eliminar_conversacion", "leer_conversacion", "enviar_whatsapp", "estado_cotizacion", "crear_borrador_correo", "actualizar_borrador", "descartar_borrador", "actualizar_oportunidad", "eliminar_oportunidad", "ajustar_meta", "enviar_audio", "enviar_borrador", "enviar_correo", "enviar_cotizacion"];
const AUTOMATION_OPS: [&str; 2] = ["activar_automatizacion", "eliminar_automatizacion"];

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
        definition("crear_cuenta", "Crea una cuenta o cliente del CRM.", json!({"nombre": {"type": "string"}, "email": {"type": "string"}, "telefono": {"type": "string"}, "ciudad": {"type": "string"}, "estado": {"type": "string"}, "contacto": {"type": "string"}, "industria": {"type": "string"}})),
        definition("actualizar_cuenta", "Actualiza campos de una cuenta existente.", json!({"id": {"type": "string"}, "nombre": {"type": "string"}, "email": {"type": "string"}, "telefono": {"type": "string"}, "ciudad": {"type": "string"}, "estado": {"type": "string"}, "contacto": {"type": "string"}})),
        definition("crear_oportunidad", "Crea una oportunidad en el pipeline.", json!({"cuenta": {"type": "string"}, "contacto": {"type": "string"}, "valor": {"type": "number"}, "etapa": {"type": "string"}, "siguiente_accion": {"type": "string"}})),
        definition("mover_oportunidad", "Mueve una oportunidad a otra etapa.", json!({"id": {"type": "string"}, "etapa": {"type": "string"}})),
        definition("actualizar_oportunidad", "Actualiza cuenta, contacto, valor, probabilidad, siguiente acción, cierre, owner u origen de una oportunidad.", json!({"id": {"type": "string"}, "cuenta": {"type": "string"}, "contacto": {"type": "string"}, "valor": {"type": "number"}, "probabilidad": {"type": "number"}, "siguiente_accion": {"type": "string"}})),
        definition("eliminar_oportunidad", "Elimina una oportunidad del pipeline.", json!({"id": {"type": "string"}})),
        definition("crear_automatizacion", "Crea una automatización o secuencia.", json!({"nombre": {"type": "string"}, "flujo": {"type": "string"}, "disparador": {"type": "string"}, "condicion": {"type": "string"}, "accion": {"type": "string"}, "activa": {"type": "boolean"}})),
        definition("activar_automatizacion", "Activa o desactiva una automatización.", json!({"id": {"type": "string"}, "activa": {"type": "boolean"}})),
        definition("eliminar_automatizacion", "Elimina una automatización por ID.", json!({"id": {"type": "string"}})),
        definition("ajustar_meta", "Fija la meta comercial de un integrante del equipo por id o nombre.", json!({"id": {"type": "string"}, "nombre": {"type": "string"}, "meta": {"type": "number"}})),
        definition("enviar_audio", "Genera un audio con la voz TTS de Qwen y lo deja como adjunto para escucharlo en el chat.", json!({"texto": {"type": "string"}, "voz": {"type": "string"}})),
        definition("ver_cuenta", "Consulta el detalle de una cuenta por id.", json!({"id": {"type": "string"}})),
        definition("crear_cotizacion", "Crea una cotización para una cuenta o cliente.", json!({"cuenta": {"type": "string"}, "accountId": {"type": "string"}, "email": {"type": "string"}, "firmante": {"type": "string"}})),
        definition("agregar_concepto_cotizacion", "Agrega un concepto o línea a una cotización.", json!({"quoteId": {"type": "string"}, "concepto": {"type": "string"}, "detalle": {"type": "string"}, "cantidad": {"type": "number"}, "precio": {"type": "number"}})),
        definition("actualizar_cotizacion", "Actualiza descuento, envío, moneda, validez, firmante o cuenta de una cotización.", json!({"id": {"type": "string"}, "descuento": {"type": "number"}, "envio": {"type": "number"}, "moneda": {"type": "string"}, "validez": {"type": "string"}, "firmante": {"type": "string"}, "cuenta": {"type": "string"}})),
        definition("eliminar_cotizacion", "Elimina una cotización por id.", json!({"id": {"type": "string"}})),
        definition("responder_conversacion", "Envía una respuesta de texto por el canal de una conversación.", json!({"id": {"type": "string"}, "texto": {"type": "string"}})),
        definition("actualizar_conversacion", "Actualiza estado o asignación de una conversación.", json!({"id": {"type": "string"}, "estado": {"type": "string"}, "asignado": {"type": "string"}, "cuenta": {"type": "string"}})),
        definition("eliminar_conversacion", "Elimina una conversación por id.", json!({"id": {"type": "string"}})),
        definition("leer_conversacion", "Lee los mensajes de una conversación.", json!({"id": {"type": "string"}})),
        definition("enviar_whatsapp", "Envía un mensaje de WhatsApp a un teléfono.", json!({"telefono": {"type": "string"}, "mensaje": {"type": "string"}})),
        definition("estado_cotizacion", "Consulta el detalle y estado de una cotización.", json!({"id": {"type": "string"}})),
        definition("crear_borrador_correo", "Crea un borrador de correo sin enviarlo.", json!({"para": {"type": "string"}, "asunto": {"type": "string"}, "cuerpo": {"type": "string"}, "contacto": {"type": "string"}, "cuenta": {"type": "string"}, "accountId": {"type": "string"}})),
        definition("actualizar_borrador", "Actualiza un borrador de correo existente.", json!({"id": {"type": "string"}, "para": {"type": "string"}, "asunto": {"type": "string"}, "cuerpo": {"type": "string"}})),
        definition("descartar_borrador", "Descarta un borrador de correo.", json!({"id": {"type": "string"}})),
        definition("enviar_borrador", "Envía un borrador existente de la Bandeja IA.", json!({"id": {"type": "string"}, "para": {"type": "string"}, "asunto": {"type": "string"}, "cuerpo": {"type": "string"}})),
        definition("enviar_correo", "Envía un correo real o simulado según configuración SMTP y dry_run.", json!({"para": {"type": "string"}, "cc": {"type": "string"}, "asunto": {"type": "string"}, "cuerpo": {"type": "string"}, "contacto": {"type": "string"}, "cuenta": {"type": "string"}, "accountId": {"type": "string"}})),
        definition("enviar_cotizacion", "Envía una cotización por correo.", json!({"id": {"type": "string"}, "email": {"type": "string"}, "asunto": {"type": "string"}, "mensaje": {"type": "string"}})),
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

fn save_chat_state(conn: &Connection, data: &Value, slots: &Value) -> AppResult<()> {
    for (key, value) in [("chatsData", data), ("chatThreads", slots)] {
        conn.execute("INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", rusqlite::params![key, value.to_string(), crate::settings::now_iso()])?;
    }
    Ok(())
}

fn conversation_target(conn: &Connection, id: &str) -> Option<(String, String, String)> {
    let data = state_value(conn, "chatsData");
    let thread = data.get("threads").and_then(Value::as_array)?.iter().find(|t| js_or_empty(t.get("id")).eq_ignore_ascii_case(id))?.clone();
    let canal = js_or_empty(thread.get("canal")); let tid = js_or_empty(thread.get("id"));
    let destino = if canal == "whatsapp" { js_or_empty(thread.get("telefono")).chars().filter(|c| c.is_ascii_digit()).collect() } else { js_or_empty(thread.get("externo_id")) };
    Some((canal, destino, tid))
}

fn conversation_append(conn: &Connection, thread_id: &str, canal: &str, texto: &str, envio: &Value) {
    let mut data = state_value(conn, "chatsData"); let mut slots = state_value(conn, "chatThreads"); let stamp = crate::settings::now_iso();
    let ok = envio.get("ok") == Some(&Value::Bool(true)); let simulated = envio.get("simulado") == Some(&Value::Bool(true));
    let estado = if ok && simulated { "simulado" } else if ok { "enviado" } else { "error" };
    let meta = if ok { if simulated { js_or_empty(envio.get("nota")) } else { String::new() } } else { js_or_empty(envio.get("error")) };
    let id = format!("MSG-{}", crate::util::base36(chrono::Utc::now().timestamp_millis() as u128).to_uppercase());
    if let Some(slot) = slots.get_mut(thread_id).and_then(Value::as_object_mut) {
        if let Some(msgs) = slot.get_mut("messages").and_then(Value::as_array_mut) { msgs.push(json!({"id": id, "conversationId": thread_id, "canal": canal, "direccion": "saliente", "autor": "Agente IA", "texto": texto, "adjunto": "", "externo_msg_id": js_or_empty(envio.get("mensaje_id")), "estado": estado, "fecha": stamp, "meta": meta})); }
        if let Some(th) = slot.get_mut("thread").and_then(Value::as_object_mut) { th.insert("ultimo".into(), json!(texto.chars().take(120).collect::<String>())); th.insert("ultima_fecha".into(), json!(stamp)); }
    }
    if let Some(th) = data.get_mut("threads").and_then(Value::as_array_mut).and_then(|ts| ts.iter_mut().find(|t| js_or_empty(t.get("id")) == thread_id)).and_then(Value::as_object_mut) { th.insert("ultimo".into(), json!(texto.chars().take(120).collect::<String>())); th.insert("ultima_fecha".into(), json!(stamp)); }
    let _ = save_chat_state(conn, &data, &slots);
}

fn conversation_update(conn: &Connection, args: &Value) -> AppResult<Value> {
    let id = arg_text(args, "id"); let mut data = state_value(conn, "chatsData"); let mut slots = state_value(conn, "chatThreads");
    let Some(index) = data.get("threads").and_then(Value::as_array).and_then(|ts| ts.iter().position(|t| js_or_empty(t.get("id")).eq_ignore_ascii_case(&id))) else { return Ok(json!({"ok": false, "error": "Conversación no encontrada"})); };
    let tid = js_or_empty(data.pointer(&format!("/threads/{index}/id")));
    let mut patch = Map::new();
    if let Some(v) = args.get("estado").filter(|v| !v.is_null()) { patch.insert("estado".into(), json!(arg_text(args, "estado"))); }
    if let Some(v) = args.get("asignado").filter(|v| !v.is_null()) { patch.insert("asignado".into(), json!(arg_text(args, "asignado"))); }
    if let Some(v) = args.get("account_id").or_else(|| args.get("cuenta")).filter(|v| !v.is_null()) {
        let key = js_full_string(Some(v));
        let acc = conn.query_row("SELECT id, nombre FROM accounts WHERE id = ?", [&key], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).ok().or_else(|| conn.query_row("SELECT id, nombre FROM accounts WHERE nombre = ?", [&key], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).ok());
        let (aid, anombre) = acc.unwrap_or((String::new(), String::new()));
        patch.insert("accountId".into(), json!(aid)); patch.insert("cuenta".into(), json!(anombre));
    }
    if let Some(t) = data.get_mut("threads").and_then(Value::as_array_mut).and_then(|ts| ts.get_mut(index)).and_then(Value::as_object_mut) { for (k, v) in &patch { t.insert(k.clone(), v.clone()); } }
    if let Some(t) = slots.get_mut(&tid).and_then(|s| s.get_mut("thread")).and_then(Value::as_object_mut) { for (k, v) in &patch { t.insert(k.clone(), v.clone()); } }
    save_chat_state(conn, &data, &slots)?;
    Ok(json!({"ok": true, "id": tid, "cambios": patch}))
}

fn arg_text(args: &Value, key: &str) -> String { js_full_string(args.get(key)).trim().chars().take(200).collect() }

fn save_automations(conn: &Connection, raw: &Value, list: Vec<Value>) -> AppResult<()> {
    let mut next = raw.as_object().cloned().unwrap_or_default();
    let activas = list.iter().filter(|x| x.get("activa").map(|v| crate::users::js_truthy(Some(v))).unwrap_or(false)).count();
    let mut kpis = raw.get("kpis").and_then(Value::as_object).cloned().unwrap_or_default();
    kpis.insert("activas".into(), json!(activas)); kpis.insert("total".into(), json!(list.len()));
    next.insert("automations".into(), Value::Array(list)); next.insert("kpis".into(), Value::Object(kpis));
    conn.execute("INSERT INTO app_state (key, value, updated_at) VALUES ('automationsData', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", rusqlite::params![Value::Object(next).to_string(), crate::settings::now_iso()])?;
    Ok(())
}

fn automations(conn: &Connection) -> (Value, Vec<Value>) {
    let raw = state_value(conn, "automationsData");
    let list = raw.get("automations").and_then(Value::as_array).cloned().unwrap_or_default();
    (raw, list)
}

pub fn execute(conn: &Connection, name: &str, args: &Value, actor: Option<&PublicUser>, root: &Path) -> Value {
    if !IMPLEMENTED.contains(&name) && !AUTOMATION_OPS.contains(&name) { return json!({"ok": false, "error": "Herramienta no disponible en el agente Rust"}); }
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
            "crear_cuenta" => {
                let res = crate::accounts::create_account(conn, args, actor, if demo_only { 0 } else { 1 })?;
                Ok(json!({"ok": true, "cuenta": res.get("account").cloned().unwrap_or(res)}))
            }
            "actualizar_cuenta" => {
                if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la cuenta"})); }
                let res = crate::accounts::update_account(conn, args, actor, if demo_only { 0 } else { 1 })?;
                Ok(json!({"ok": true, "cuenta": res.get("account").cloned().unwrap_or(res)}))
            }
            "crear_oportunidad" => {
                if arg_text(args, "cuenta").is_empty() { return Ok(json!({"ok": false, "error": "Falta el nombre de la cuenta"})); }
                let res = crate::pipeline::save_deal(conn, args, actor, root)?;
                Ok(json!({"ok": true, "oportunidad": res.get("deal").cloned().unwrap_or(res)}))
            }
            "mover_oportunidad" => {
                let id = arg_text(args, "id"); let etapa = arg_text(args, "etapa");
                if id.is_empty() || etapa.is_empty() { return Ok(json!({"ok": false, "error": "Faltan id y etapa"})); }
                let res = crate::pipeline::move_deal(conn, &json!({"id": id, "etapa": etapa}), actor, root)?;
                Ok(json!({"ok": true, "oportunidad": res.get("deal").cloned().unwrap_or(res)}))
            }
            "actualizar_oportunidad" => {
                if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la oportunidad"})); }
                let res = crate::pipeline::update_deal(conn, args, actor, root)?;
                Ok(json!({"ok": true, "oportunidad": res.get("deal").cloned().unwrap_or(res)}))
            }
            "eliminar_oportunidad" => {
                if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la oportunidad"})); }
                crate::pipeline::delete_deal(conn, args, actor, root)
            }
            "enviar_borrador" | "enviar_correo" | "enviar_cotizacion" => {
                let config = std::sync::Arc::new(crate::config::Config::from_env());
                let db = std::sync::Arc::new(crate::db::Db::open(&config.db_path).map_err(|e| AppError::internal(e.to_string()))?);
                let auth = std::sync::Arc::new(crate::auth::Auth::new(&config.auth_secret, config.auth_ttl_hours));
                let isolated = crate::state::AppState { config, db, auth, demos: std::sync::Arc::new(crate::demos::DemosState::new()) };
                if name == "enviar_borrador" {
                    if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id del correo"})); }
                    match tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(crate::email::send_draft(&isolated, args))) {
                        Ok(res) => Ok(json!({"ok": true, "correo": res.get("correo").cloned().unwrap_or(res.clone()), "simulado": res.get("simulated").cloned().unwrap_or(json!(false)), "aviso": res.get("aviso").cloned().unwrap_or(json!(""))})),
                        Err(e) => Ok(json!({"ok": false, "error": e.message})),
                    }
                } else if name == "enviar_correo" {
                    let mut p = args.clone(); if let Some(o) = p.as_object_mut() { o.insert("origen".into(), json!("ia")); }
                    match tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(crate::email::enviar_correo(&isolated, &p))) {
                        Ok(res) => Ok(json!({"ok": true, "correo": res.get("correo").cloned().unwrap_or(Value::Null), "simulado": res.get("simulado").cloned().unwrap_or(json!(false)), "aviso": res.get("aviso").cloned().unwrap_or(json!(""))})),
                        Err(e) => Ok(json!({"ok": false, "error": e.message})),
                    }
                } else {
                    if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la cotización"})); }
                    match tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(crate::quotes::send_quote(&isolated, args, actor, if demo_only { 0 } else { 1 }))) {
                        Ok(res) => Ok(json!({"ok": true, "correo": res.get("correo").cloned().unwrap_or(Value::Null), "simulado": res.get("simulado").cloned().unwrap_or(json!(false)), "aviso": res.get("aviso").cloned().unwrap_or(json!("")), "cotizacion": res.get("quote").cloned().unwrap_or(Value::Null)})),
                        Err(e) => Ok(json!({"ok": false, "error": e.message})),
                    }
                }
            }
            "enviar_audio" => {
                use base64::Engine;
                let dicho = js_full_string(args.get("texto")).trim().chars().take(1200).collect::<String>();
                if dicho.is_empty() { return Ok(json!({"ok": false, "error": "Falta el texto del audio."})); }
                let chat_key = r.get("ai_key_qwen").cloned().unwrap_or_default(); let own = r.get("qwen_voice_key").cloned().unwrap_or_default().trim().to_string();
                let key = if own.is_empty() { chat_key.clone() } else { own.clone() };
                if key.trim().is_empty() { return Ok(json!({"ok": false, "error": "Para generar audio se necesita la clave de Qwen en Ajustes → Inteligencia artificial."})); }
                let token = key.trim().starts_with("sk-sp-");
                let base = crate::ai_core::qwen_base_for(&key, if own.is_empty() { r.get("qwen_base_url").map(String::as_str).unwrap_or("") } else { "" });
                let derived = base.trim_start_matches("https://").trim_start_matches("http://").split('/').next().unwrap_or("dashscope-intl.aliyuncs.com");
                let saved = r.get("qwen_audio_host").map(|s| s.trim()).unwrap_or("");
                let host = if !saved.is_empty() && !(token && saved == "dashscope-intl.aliyuncs.com") { saved } else { derived };
                let tts_model = r.get("qwen_tts_model").map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or(if token { "qwen-audio-3.0-tts-plus" } else { "qwen-audio-3.1-tts-flash" });
                let voice = { let v = arg_text(args, "voz"); if v.is_empty() { r.get("qwen_voice").map(String::as_str).filter(|s| !s.is_empty()).unwrap_or("longanhuan_v3.1").to_string() } else { v } };
                let url = format!("https://{host}/api/v1/services/audio/tts/SpeechSynthesizer");
                let body = json!({"model": tts_model, "input": {"text": dicho, "voice": voice, "format": "wav", "sample_rate": 24000}});
                let data = tokio::task::block_in_place(|| {
                    let handle = tokio::runtime::Handle::current();
                    handle.block_on(async {
                        let client = reqwest::Client::builder().timeout(Duration::from_secs(60)).build().map_err(|e| e.to_string())?;
                        let res = client.post(&url).bearer_auth(&key).json(&body).send().await.map_err(|e| if e.is_timeout() { "Qwen tardó demasiado en responder.".to_string() } else { format!("No se pudo conectar con Qwen: {e}") })?;
                        let status = res.status(); let raw = res.text().await.unwrap_or_default(); let data: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
                        if !status.is_success() { return Err(format!("Qwen respondió {}: {}", status.as_u16(), data.get("message").or_else(|| data.pointer("/error/message")).and_then(Value::as_str).unwrap_or("sin detalle"))); }
                        let audio = data.pointer("/output/audio").cloned().unwrap_or(Value::Null);
                        let b64 = audio.get("data").or_else(|| audio.get("base64")).and_then(Value::as_str).unwrap_or("");
                        if !b64.is_empty() { return base64::engine::general_purpose::STANDARD.decode(b64.split_once(',').map(|(_, b)| b).unwrap_or(b64)).map_err(|_| "Qwen devolvió audio inválido.".to_string()); }
                        let link = audio.get("url").and_then(Value::as_str).unwrap_or(""); if link.is_empty() { return Err("Qwen no devolvió audio.".into()); }
                        let bin = client.get(link).send().await.map_err(|e| format!("No se pudo descargar el audio generado: {e}"))?;
                        if !bin.status().is_success() { return Err(format!("No se pudo descargar el audio generado ({}).", bin.status().as_u16())); }
                        bin.bytes().await.map(|b| b.to_vec()).map_err(|e| format!("No se pudo descargar el audio generado: {e}"))
                    })
                });
                let bytes = match data { Ok(b) if !b.is_empty() => b, Ok(_) => return Ok(json!({"ok": false, "error": "Qwen no devolvió audio."})), Err(e) => return Ok(json!({"ok": false, "error": e})) };
                let kb = ((bytes.len() as f64) / 1024.0).round() as i64;
                let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes); let stamp = chrono::Utc::now().timestamp_millis();
                let files_dir = std::env::var("FILES_DIR").map(std::path::PathBuf::from).unwrap_or_else(|_| root.join("server").join("files"));
                let created = crate::attachments::create_attachment(conn, &files_dir, &json!({"scope": "ai", "refId": "", "nombre": format!("voz-{stamp}.wav"), "mime": "audio/wav", "data": format!("data:audio/wav;base64,{encoded}")}))?;
                let adjunto = created.get("attachment").cloned().unwrap_or(created);
                Ok(json!({"ok": true, "adjunto": adjunto, "aviso": format!("Audio generado ({kb} KB). Ya se puede escuchar en el chat.")}))
            }
            "ajustar_meta" => {
                let meta = num(Some(args.get("meta").unwrap_or(&Value::Null))).max(0.0);
                if meta == 0.0 { return Ok(json!({"ok": false, "error": "Indica la nueva meta (mayor a cero)"})); }
                let board = crate::analytics::analytics_data(conn, actor, if demo_only { 0 } else { 1 }, root)?;
                let sellers = board.get("sellers").and_then(Value::as_array).cloned().unwrap_or_default();
                let key = arg_text(args, "id").to_uppercase(); let name = arg_text(args, "nombre").to_lowercase();
                let Some(target) = sellers.iter().find(|m| !key.is_empty() && js_or_empty(m.get("id")).to_uppercase() == key).or_else(|| if name.is_empty() { None } else { sellers.iter().find(|m| js_or_empty(m.get("nombre")).to_lowercase().contains(&name)) }) else { return Ok(json!({"ok": false, "error": "No encontré a esa persona en el equipo"})); };
                let mut team = state_value(conn, "teamData"); let mut members = team.get("members").and_then(Value::as_array).cloned().unwrap_or_default();
                let tid = js_or_empty(target.get("id")); let tnombre = js_or_empty(target.get("nombre"));
                let index = members.iter().position(|m| js_or_empty(m.get("id")).eq_ignore_ascii_case(&tid)).or_else(|| members.iter().position(|m| js_or_empty(m.get("nombre")).to_lowercase() == tnombre.to_lowercase()));
                if let Some(i) = index {
                    let member = members[i].as_object_mut().ok_or_else(|| AppError::internal("Integrante inválido"))?;
                    let logrado = num(member.get("logrado")); member.insert("meta".into(), json!(meta)); member.insert("pct".into(), json!((logrado / meta * 100.0 * 100.0).round() / 100.0));
                } else {
                    let mut member = Map::new(); member.insert("id".into(), json!(tid)); member.insert("nombre".into(), json!(tnombre)); member.insert("rol".into(), target.get("rol").cloned().unwrap_or(json!("Comercial"))); member.insert("avatar".into(), json!(target.get("avatar").cloned().unwrap_or(json!("")))); member.insert("email".into(), json!("")); member.insert("area".into(), json!("ventas")); member.insert("areaLabel".into(), json!("Ventas")); member.insert("meta".into(), json!(meta)); member.insert("logrado".into(), json!(0)); member.insert("pct".into(), json!(0)); member.insert("pedidos".into(), json!(0)); member.insert("ciudades".into(), json!(0)); member.insert("abiertas".into(), json!(0)); members.push(Value::Object(member));
                }
                team.as_object_mut().ok_or_else(|| AppError::internal("teamData inválido"))?.insert("members".into(), Value::Array(members.clone())); if let Some(o) = team.as_object_mut() { o.insert("total".into(), json!(members.len())); }
                conn.execute("INSERT INTO app_state (key, value, updated_at) VALUES ('teamData', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", rusqlite::params![team.to_string(), crate::settings::now_iso()])?;
                let member = members.iter().find(|m| js_or_empty(m.get("id")) == tid || js_or_empty(m.get("nombre")) == tnombre).cloned().unwrap_or(Value::Null);
                let total: f64 = members.iter().map(|m| num(m.get("meta"))).sum();
                Ok(json!({"ok": true, "miembro": {"id": member.get("id"), "nombre": member.get("nombre"), "meta": meta, "logrado": num(member.get("logrado")), "pct": member.get("pct")}, "meta_grupal": (total * 100.0).round() / 100.0}))
            }
            "crear_automatizacion" => {
                let nombre = arg_text(args, "nombre"); if nombre.is_empty() { return Ok(json!({"ok": false, "error": "Escribe el nombre de la secuencia"})); }
                let (raw, mut list) = automations(conn);
                let max = list.iter().filter_map(|x| js_or_empty(x.get("id")).chars().filter(|c| c.is_ascii_digit()).collect::<String>().parse::<i64>().ok()).max().unwrap_or(4000);
                let id = if list.is_empty() { "AUT-4001".to_string() } else { format!("AUT-{}", max + 1) };
                let options = raw.get("options").cloned().unwrap_or(json!({}));
                let first = |key: &str| options.get(key).and_then(Value::as_array).and_then(|a| a.first()).cloned().unwrap_or_else(|| json!(""));
                let field = |key: &str, fallback: String| { let v = arg_text(args, key); if v.is_empty() { fallback } else { v } };
                let defaults = crate::settings::brand_seed(root);
                let flow_default = defaults.get("flows").and_then(Value::as_array).and_then(|a| a.first()).and_then(Value::as_str).unwrap_or("B2B Ciclo Largo").to_string();
                let activa = args.get("activa").map(|v| if v.is_null() { true } else { crate::users::js_truthy(Some(v)) }).unwrap_or(true);
                let record = json!({"id": id, "nombre": nombre, "flujo": field("flujo", flow_default), "disparador": field("disparador", first("triggers").as_str().unwrap_or("").to_string()), "condicion": field("condicion", first("tones").as_str().unwrap_or("").to_string()), "accion": field("accion", first("actions").as_str().unwrap_or("").to_string()), "activa": activa, "cuentas": 0, "ejecuciones": 0, "metrica": "Sin ejecuciones"});
                list.insert(0, record.clone()); save_automations(conn, &raw, list)?;
                Ok(json!({"ok": true, "automatizacion": record}))
            }
            "activar_automatizacion" => {
                let key = arg_text(args, "id").to_uppercase(); let (raw, mut list) = automations(conn);
                let Some(item) = list.iter_mut().find(|x| js_or_empty(x.get("id")).to_uppercase() == key) else { return Ok(json!({"ok": false, "error": "Automatización no encontrada"})); };
                let activa = args.get("activa").map(|v| crate::users::js_truthy(Some(v))).unwrap_or(false);
                if let Some(o) = item.as_object_mut() { o.insert("activa".into(), json!(activa)); }
                let out = json!({"id": item.get("id"), "nombre": item.get("nombre"), "activa": activa});
                save_automations(conn, &raw, list)?;
                Ok(json!({"ok": true, "automatizacion": out}))
            }
            "eliminar_automatizacion" => {
                let key = arg_text(args, "id").to_uppercase(); let (raw, list) = automations(conn);
                let Some(item) = list.iter().find(|x| js_or_empty(x.get("id")).to_uppercase() == key).cloned() else { return Ok(json!({"ok": false, "error": "Automatización no encontrada"})); };
                let rest: Vec<Value> = list.into_iter().filter(|x| js_or_empty(x.get("id")).to_uppercase() != key).collect(); save_automations(conn, &raw, rest)?;
                Ok(json!({"ok": true, "eliminada": item.get("id"), "nombre": item.get("nombre")}))
            }
            "ver_cuenta" => {
                if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la cuenta"})); }
                crate::accounts::account_detail(conn, args, actor, if demo_only { 0 } else { 1 })
            }
            "crear_cotizacion" => quotes::create_quote(conn, args, actor, if demo_only { 0 } else { 1 }),
            "agregar_concepto_cotizacion" => {
                let mut p = args.clone();
                if p.get("quoteId").is_none() { if let Some(id) = p.get("id").cloned() { if let Some(o) = p.as_object_mut() { o.insert("quoteId".into(), id); } } }
                quotes::add_quote_item(conn, &p, actor, if demo_only { 0 } else { 1 })
            }
            "actualizar_cotizacion" => {
                if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la cotización"})); }
                quotes::save_quote(conn, args, actor, if demo_only { 0 } else { 1 })
            }
            "eliminar_cotizacion" => {
                if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la cotización"})); }
                let res = quotes::delete_quote(conn, args, actor, if demo_only { 0 } else { 1 })?;
                Ok(json!({"ok": true, "eliminada": res.get("eliminada").cloned().unwrap_or(Value::Null), "numero": res.get("numero").cloned().unwrap_or(Value::Null), "cuenta": res.get("cuenta").cloned().unwrap_or(Value::Null)}))
            }
            "responder_conversacion" => {
                let id = arg_text(args, "id"); let texto = js_full_string(args.get("texto")); if id.is_empty() || texto.trim().is_empty() { return Ok(json!({"ok": false, "error": "Faltan id y texto"})); }
                let target = conversation_target(conn, &id);
                let Some((canal, destino, thread_id)) = target else { return Ok(json!({"ok": false, "error": "Conversación no encontrada"})); };
                let envio = match canal.as_str() {
                    "whatsapp" | "messenger" | "instagram" => { let p = json!({"canal": canal, "destino": destino, "texto": texto}); tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(crate::meta_ops::deliver_chat_message(conn, &p)))? }
                    _ => json!({"ok": false, "error": "Canal no soportado"}),
                };
                conversation_append(conn, &thread_id, &canal, &texto, &envio);
                Ok(envio)
            }
            "actualizar_conversacion" => conversation_update(conn, args),
            "eliminar_conversacion" => crate::chats::chat_delete(conn, args),
            "leer_conversacion" => {
                let id = arg_text(args, "id"); let slots = state_value(conn, "chatThreads"); let Some(slot) = slots.get(&id) else { return Ok(json!({"ok": false, "error": "Conversación no encontrada"})); };
                Ok(json!({"ok": true, "id": id, "conversacion": slot.get("thread").cloned().unwrap_or(Value::Null), "mensajes": slot.get("messages").cloned().unwrap_or(json!([]))}))
            }
            "enviar_whatsapp" => {
                let p = json!({"canal": "whatsapp", "destino": js_or_empty(args.get("telefono")), "texto": js_full_string(args.get("mensaje"))});
                Ok(tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(crate::meta_ops::deliver_chat_message(conn, &p)))?)
            }
            "estado_cotizacion" => {
                if arg_text(args, "id").is_empty() { return Ok(json!({"ok": false, "error": "Falta el id de la cotización"})); }
                crate::quotes::quote_detail(conn, args, actor, if demo_only { 0 } else { 1 })
            }
            "crear_borrador_correo" => {
                let para_raw = if js_or_empty(args.get("para")).is_empty() { js_or_empty(args.get("email")) } else { js_or_empty(args.get("para")) };
                let para: Vec<String> = para_raw.split(|c| c == ',' || c == ';').map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).collect();
                if para.is_empty() { return Ok(json!({"ok": false, "error": "Falta el correo del destinatario."})); }
                if para.iter().any(|e| !e.contains('@') || e.starts_with('@') || e.ends_with('@')) { return Ok(json!({"ok": false, "error": "El destinatario no es un correo válido."})); }
                let para = para.join(", "); let asunto = { let a = arg_text(args, "asunto"); if a.is_empty() { "(sin asunto)".to_string() } else { a } }; let cuerpo = js_full_string(args.get("cuerpo")).chars().take(6000).collect::<String>();
                let contacto = { let c = arg_text(args, "contacto"); if c.is_empty() { para.clone() } else { c } };
                let stamp = crate::settings::now_iso(); let seq = conn.query_row("SELECT COALESCE(MAX(CAST(SUBSTR(id,5) AS INTEGER)),0)+1 FROM emails WHERE id LIKE 'EMA-%'", [], |r| r.get::<_, i64>(0)).unwrap_or(1);
                let id = format!("EMA-{}", crate::util::base36((chrono::Utc::now().timestamp_millis() as u128) * 100 + seq as u128).to_uppercase());
                conn.execute("INSERT INTO emails (id, para, cc, contacto, cuenta, account_id, asunto, cuerpo, estado, origen, secuencia, paso, adjuntos, error, message_id, creado, enviado_at) VALUES (?, ?, '', ?, ?, ?, ?, ?, 'borrador', 'ia', 'Agente IA', '', '[]', '', '', ?, '')", rusqlite::params![id, para, contacto, arg_text(args, "cuenta"), js_or_empty(args.get("accountId").or_else(|| args.get("account_id"))), asunto, cuerpo, stamp])?;
                Ok(json!({"ok": true, "borrador": id, "para": para, "asunto": asunto, "aviso": "Es un borrador de la Bandeja IA: no se ha enviado. Revísalo y envíalo con enviar_borrador."}))
            }
            "actualizar_borrador" => {
                let id = arg_text(args, "id"); let existing: Option<String> = conn.query_row("SELECT estado FROM emails WHERE id = ?", [&id], |r| r.get(0)).ok();
                let Some(estado) = existing else { return Ok(json!({"ok": false, "error": "Correo no encontrado en la Bandeja IA"})); };
                if !["borrador", "aprobado", "error"].contains(&estado.as_str()) { return Ok(json!({"ok": false, "error": "Solo se pueden editar correos que aún no se han enviado"})); }
                let para = { let p = if js_or_empty(args.get("para")).is_empty() { js_or_empty(args.get("email")) } else { js_or_empty(args.get("para")) }; if p.is_empty() { String::new() } else { p.split(|c| c == ',' || c == ';').map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ") } };
                if !para.is_empty() && para.split(", ").any(|e| !e.contains('@') || e.starts_with('@') || e.ends_with('@')) { return Ok(json!({"ok": false, "error": "El destinatario no es un correo válido."})); }
                let asunto = arg_text(args, "asunto"); let cuerpo = js_full_string(args.get("cuerpo")).chars().take(6000).collect::<String>();
                conn.execute("UPDATE emails SET para = CASE WHEN ?='' THEN para ELSE ? END, asunto = CASE WHEN ?='' THEN asunto ELSE ? END, cuerpo = CASE WHEN ?='' THEN cuerpo ELSE ? END, contacto = CASE WHEN ?='' THEN contacto ELSE ? END, estado='borrador', error='' WHERE id = ?", rusqlite::params![para, para, asunto, asunto, cuerpo, cuerpo, arg_text(args,"contacto"), arg_text(args,"contacto"), id])?;
                let asunto_out: String = conn.query_row("SELECT asunto FROM emails WHERE id = ?", [&id], |r| r.get(0)).unwrap_or_default();
                Ok(json!({"ok": true, "correo": {"id": id, "para": if para.is_empty() { conn.query_row("SELECT para FROM emails WHERE id = ?", [&arg_text(args,"id")], |r| r.get(0)).unwrap_or_default() } else { para }, "asunto": asunto_out, "estado": "borrador"}}))
            }
            "descartar_borrador" => {
                let id = arg_text(args, "id"); let changed = conn.execute("DELETE FROM emails WHERE id = ?", [&id])?;
                if changed == 0 { return Ok(json!({"ok": false, "error": "Correo no encontrado en la Bandeja IA"})); }
                Ok(json!({"ok": true, "descartado": id}))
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

pub async fn run(conn: &Connection, system: &str, history: &Value, actor: Option<&PublicUser>, root: &Path, tier: &str) -> AppResult<Value> {
    let raw = raw_settings(conn); let provider = raw.get("ai_provider").map(String::as_str).filter(|s| !s.is_empty()).unwrap_or("deepseek");
    if provider == "anthropic" { return run_anthropic(conn, system, history, actor, root, &raw, tier).await; }
    let key_name = format!("ai_key_{provider}"); let key = raw.get(&key_name).cloned().unwrap_or_default();
    let url = if provider == "qwen" { format!("{}/chat/completions", crate::ai_core::qwen_base_for(&key, raw.get("qwen_base_url").map(String::as_str).unwrap_or(""))) } else { crate::ai_core::provider_url(provider).to_string() };
    let model = crate::ai_core::model_for_task(conn, provider, tier);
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
            let result = execute(conn, &name, &args, actor, root);
            steps.push(json!({"name": name, "ok": result.get("ok") == Some(&Value::Bool(true)), "detalle": if result.get("ok") == Some(&Value::Bool(true)) { String::new() } else { js_or_empty(result.get("error")) }, "readonly": READONLY.contains(&name.as_str())}));
            messages.push(json!({"role": "tool", "tool_call_id": call.get("id"), "name": name, "content": result.to_string()}));
        }
    }
    Err(AppError::bad("La IA superó el máximo de pasos permitido."))
}

async fn run_anthropic(conn: &Connection, system: &str, history: &Value, actor: Option<&PublicUser>, root: &Path, raw: &std::collections::HashMap<String, String>, tier: &str) -> AppResult<Value> {
    let key = raw.get("ai_key_anthropic").cloned().unwrap_or_default(); let model = crate::ai_core::model_for_task(conn, "anthropic", tier);
    let anthropic_tools: Vec<Value> = offered(actor).into_iter().filter_map(|t| { let f = t.get("function")?; Some(json!({"name": f.get("name")?, "description": f.get("description")?, "input_schema": f.get("parameters")?})) }).collect();
    let mut messages: Vec<Value> = history.as_array().cloned().unwrap_or_default().into_iter().filter_map(|m| { let role = js_or_empty(m.get("role")); let content = js_full_string(m.get("content")).chars().take(4000).collect::<String>(); if (role == "user" || role == "assistant") && !content.is_empty() { Some(json!({"role": role, "content": content})) } else { None } }).collect();
    if messages.is_empty() { return Err(AppError::bad("Escribe un mensaje para la IA")); }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(45)).build().map_err(|e| AppError::internal(e.to_string()))?;
    let started = Instant::now(); let mut steps: Vec<Value> = Vec::new(); let mut input_tokens = 0i64; let mut output_tokens = 0i64;
    for _ in 0..5 {
        let mut body = json!({"model": model, "max_tokens": 2000, "system": system, "messages": messages, "temperature": 0.3}); if !anthropic_tools.is_empty() { body["tools"] = Value::Array(anthropic_tools.clone()); }
        let res = client.post(crate::ai_core::provider_url("anthropic")).header("x-api-key", &key).header("anthropic-version", "2023-06-01").json(&body).send().await.map_err(|e| { let msg = if e.is_timeout() { "La IA tardó demasiado en responder. Intenta de nuevo.".to_string() } else { format!("No se pudo conectar con el proveedor de IA: {e}") }; AppError::bad(msg) })?;
        let status = res.status(); let text = res.text().await.unwrap_or_default(); let data: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        if !status.is_success() { let detail = data.pointer("/error/message").and_then(Value::as_str).unwrap_or("sin detalle"); return Err(AppError::bad(match status.as_u16() { 401 | 403 => format!("La API key de la IA no es válida o no tiene permisos ({}): {detail}", status.as_u16()), 402 => "La cuenta de IA no tiene saldo disponible (402).".into(), 429 => "Límite de uso de la IA alcanzado (429). Espera un momento.".into(), c => format!("Error {c} del proveedor de IA: {detail}") })); }
        input_tokens += data.pointer("/usage/input_tokens").and_then(Value::as_i64).unwrap_or(0); output_tokens += data.pointer("/usage/output_tokens").and_then(Value::as_i64).unwrap_or(0);
        let blocks = data.get("content").and_then(Value::as_array).cloned().unwrap_or_default(); let calls: Vec<Value> = blocks.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("tool_use")).cloned().collect();
        if calls.is_empty() {
            let reply = blocks.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("text")).filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n").trim().to_string();
            let _ = conn.execute("INSERT INTO ai_audit (proposito, proveedor, modelo, ok, tokens, ms, actor, detalle, ts) VALUES ('agente', 'anthropic', ?, 1, ?, ?, ?, ?, ?)", rusqlite::params![model, input_tokens + output_tokens, started.elapsed().as_millis() as i64, actor.map(|u| if u.nombre.is_empty() { u.usuario.clone() } else { u.nombre.clone() }).unwrap_or_default(), if steps.is_empty() { "sin herramientas" } else { "con herramientas" }, crate::settings::now_iso()]);
            return Ok(json!({"reply": reply, "steps": steps, "changed": steps.iter().any(|s| s["readonly"] == false), "inputTokens": input_tokens, "outputTokens": output_tokens}));
        }
        messages.push(json!({"role": "assistant", "content": blocks}));
        let mut results = Vec::new();
        for call in calls {
            let name = js_or_empty(call.get("name")); let args = call.get("input").cloned().unwrap_or_else(|| json!({})); let result = execute(conn, &name, &args, actor, root); let ok = result.get("ok") == Some(&Value::Bool(true));
            steps.push(json!({"name": name, "ok": ok, "detalle": if ok { String::new() } else { js_or_empty(result.get("error")) }, "readonly": READONLY.contains(&name.as_str())}));
            results.push(json!({"type": "tool_result", "tool_use_id": call.get("id"), "content": result.to_string(), "is_error": !ok}));
        }
        messages.push(json!({"role": "user", "content": results}));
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
        assert_eq!(offered_names, vec!["resumen_negocio", "enviar_audio"]);
        let root = std::path::Path::new(".");
        let denied = execute(&conn, "listar_cuentas", &json!({}), Some(&u), root);
        assert_eq!(denied["ok"], false);
        let unavailable = execute(&conn, "eliminar_oportunidad", &json!({"id": "x"}), Some(&user(json!({"ia": true, "pipeline": true, "delete": true}))), root);
        assert_eq!(unavailable["ok"], false);
        assert!(READONLY.iter().all(|n| execute(&conn, n, &json!({}), None, root)["error"] == "Tu usuario no tiene permiso para esa acción"));
    }

    #[test]
    fn automation_tools_create_toggle_and_delete_state() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);").unwrap();
        let u = user(json!({"automations": true, "edit": true, "delete": true}));
        let root = std::path::Path::new(".");
        let created = execute(&conn, "crear_automatizacion", &json!({"nombre": "Seguimiento", "activa": false}), Some(&u), root);
        assert_eq!(created["ok"], true);
        assert_eq!(created["automatizacion"]["id"], "AUT-4001");
        assert_eq!(created["automatizacion"]["activa"], false);
        let active = execute(&conn, "activar_automatizacion", &json!({"id": "aut-4001", "activa": true}), Some(&u), root);
        assert_eq!(active["automatizacion"]["activa"], true);
        let removed = execute(&conn, "eliminar_automatizacion", &json!({"id": "AUT-4001"}), Some(&u), root);
        assert_eq!(removed["eliminada"], "AUT-4001");
        let (_, list) = automations(&conn);
        assert!(list.is_empty());
    }

    #[test]
    fn email_draft_tools_create_update_and_discard_without_sending() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE emails (id TEXT PRIMARY KEY, para TEXT, cc TEXT, contacto TEXT, cuenta TEXT, account_id TEXT, asunto TEXT, cuerpo TEXT, estado TEXT, origen TEXT, secuencia TEXT, paso TEXT, adjuntos TEXT, error TEXT, message_id TEXT, creado TEXT, enviado_at TEXT); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);").unwrap();
        let u = user(json!({"email": true})); let root = std::path::Path::new(".");
        let created = execute(&conn, "crear_borrador_correo", &json!({"para": "ANA@EXAMPLE.COM", "asunto": "Hola", "cuerpo": "Texto"}), Some(&u), root);
        assert_eq!(created["ok"], true); let id = created["borrador"].as_str().unwrap().to_string();
        let updated = execute(&conn, "actualizar_borrador", &json!({"id": id, "asunto": "Propuesta"}), Some(&u), root);
        assert_eq!(updated["correo"]["asunto"], "Propuesta");
        let estado: String = conn.query_row("SELECT estado FROM emails WHERE id = ?", [&id], |r| r.get(0)).unwrap(); assert_eq!(estado, "borrador");
        let discarded = execute(&conn, "descartar_borrador", &json!({"id": id}), Some(&u), root);
        assert_eq!(discarded["descartado"], id.as_str());
        let left: i64 = conn.query_row("SELECT COUNT(*) FROM emails", [], |r| r.get(0)).unwrap(); assert_eq!(left, 0);
    }
}
