use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};
use sha1::{Digest, Sha1};

use crate::accounts;
use crate::audit::log_audit;
use crate::chats::{js_full_string, js_or_empty};
use crate::error::{AppError, AppResult};
use crate::pipeline;
use crate::settings::{now_iso, raw_settings};
use crate::users::PublicUser;

const GRAPH: &str = "https://graph.facebook.com/v21.0";

fn raw<'a>(raw: &'a HashMap<String, String>, key: &str) -> &'a str {
    raw.get(key).map(String::as_str).unwrap_or("")
}

fn put(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", rusqlite::params![key, value])?;
    Ok(())
}

fn text(value: Option<&Value>, max: usize) -> String {
    let v = match value {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    };
    v.trim().chars().take(max).collect()
}

fn sql_value(value: rusqlite::types::Value) -> Value {
    match value {
        rusqlite::types::Value::Null => Value::Null,
        rusqlite::types::Value::Integer(n) => json!(n),
        rusqlite::types::Value::Real(n) => json!(n),
        rusqlite::types::Value::Text(s) => Value::String(s),
        rusqlite::types::Value::Blob(b) => Value::String(String::from_utf8_lossy(&b).to_string()),
    }
}

fn rows_json(conn: &Connection, sql: &str, limit: Option<i64>) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare(sql)?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut rows = if let Some(limit) = limit { stmt.query([limit])? } else { stmt.query([])? };
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        let mut obj = Map::new();
        for (i, name) in names.iter().enumerate() {
            obj.insert(name.clone(), sql_value(row.get(i)?));
        }
        out.push(Value::Object(obj));
    }
    Ok(out)
}

pub fn public_config(conn: &Connection) -> Value {
    let r = raw_settings(conn);
    json!({
        "ownerId": raw(&r, "meta_lead_owner"),
        "autoDeal": !raw(&r, "meta_lead_autodeal").eq_ignore_ascii_case("false"),
        "ownerMode": if raw(&r, "meta_lead_owner_mode") == "round" { "round" } else { "fixed" },
        "pageId": raw(&r, "meta_page_id"),
        "pageTokenSet": !raw(&r, "meta_page_token").is_empty(),
        "realMode": raw(&r, "dry_run").eq_ignore_ascii_case("false")
    })
}

pub fn save_config(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    if payload.get("ownerId").is_some() { put(conn, "meta_lead_owner", &text(payload.get("ownerId"), 60))?; }
    if let Some(v) = payload.get("autoDeal") {
        let off = v == &Value::Bool(false) || v.as_str() == Some("false");
        put(conn, "meta_lead_autodeal", if off { "false" } else { "true" })?;
    }
    if payload.get("ownerMode").is_some() {
        put(conn, "meta_lead_owner_mode", if payload.get("ownerMode").and_then(Value::as_str) == Some("round") { "round" } else { "fixed" })?;
    }
    let cfg = public_config(conn);
    log_audit(conn, actor, "configurar", "meta_leadads", "", &format!("owner {} · autoDeal {}", js_or_empty(cfg.get("ownerId")), js_or_empty(cfg.get("autoDeal"))));
    Ok(json!({ "ok": true, "config": cfg }))
}

fn groups(rows: &[Value], field: &str, fallback: &str) -> Vec<Value> {
    let mut counts: HashMap<String, i64> = HashMap::new();
    for row in rows {
        let key = js_or_empty(row.get(field));
        let label = if key.is_empty() { fallback.to_string() } else { key };
        *counts.entry(label).or_default() += 1;
    }
    let mut list: Vec<Value> = counts.into_iter().map(|(k, n)| json!({"nombre": k, "total": n})).collect();
    list.sort_by(|a, b| b["total"].as_i64().unwrap_or(0).cmp(&a["total"].as_i64().unwrap_or(0)).then(a["nombre"].as_str().unwrap_or("").cmp(b["nombre"].as_str().unwrap_or(""))));
    list
}

pub fn meta_data(conn: &Connection) -> AppResult<Value> {
    let rows = rows_json(conn, "SELECT * FROM meta_leads ORDER BY created_at DESC", None)?;
    let mut by_form = Vec::new();
    for r in &rows { if !js_or_empty(r.get("form_name")).is_empty() || !js_or_empty(r.get("form_id")).is_empty() { by_form.push(r.clone()); } }
    let report = json!({
        "byCampaign": groups(&rows, "campaign_name", "Sin campaña"),
        "byForm": groups(&rows, "form_name", "Sin formulario"),
        "byOwner": groups(&rows, "owner", "Sin asignar"),
        "byEstado": groups(&rows, "estado", "")
    });
    let leads: Vec<Value> = rows.iter().take(200).map(|r| json!({
        "id": r["id"], "leadgenId": r["leadgen_id"], "nombre": r["nombre"], "email": r["email"], "telefono": r["telefono"],
        "ciudad": r["ciudad"], "estadoGeo": r["estado_geo"], "zip": r["zip"], "form": r["form_name"], "campaign": r["campaign_name"],
        "ad": r["ad_name"], "owner": r["owner"], "dealId": r["deal_id"], "estado": r["estado"], "created_at": r["created_at"]
    })).collect();
    let templates: Vec<Value> = rows_json(conn, "SELECT * FROM wa_templates ORDER BY nombre", None)?;
    let outbox: Vec<Value> = rows_json(conn, "SELECT * FROM wa_outbox ORDER BY ts DESC LIMIT ?", Some(50))?;
    let r = raw_settings(conn);
    Ok(json!({
        "leads": { "config": public_config(conn), "total": rows.len(), "conDeal": rows.iter().filter(|r| !js_or_empty(r.get("deal_id")).is_empty()).count(), "report": report, "leads": leads },
        "templates": templates, "outbox": outbox, "waReady": !raw(&r, "wa_phone_id").is_empty() && !raw(&r, "wa_token").is_empty()
    }))
}

pub fn save_template(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let key = text(payload.get("key"), 200);
    let existing = {
        let mut stmt = conn.prepare("SELECT nombre, idioma, categoria, cuerpo, estado FROM wa_templates WHERE key = ?")?;
        stmt.query_row([&key], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?))).optional()?
    };
    let Some((nombre, idioma, categoria, cuerpo, estado)) = existing else { return Err(AppError::bad("Plantilla de WhatsApp no encontrada")); };
    let pick = |field: &str, old: String| -> String { payload.get(field).filter(|v| crate::users::js_truthy(Some(v))).map(|v| js_full_string(Some(v))).unwrap_or(old) };
    conn.execute("UPDATE wa_templates SET nombre = ?, idioma = ?, categoria = ?, cuerpo = ?, estado = ?, updated_at = ? WHERE key = ?", rusqlite::params![
        pick("nombre", nombre), pick("idioma", idioma), pick("categoria", categoria), pick("cuerpo", cuerpo), pick("estado", estado), now_iso(), key
    ])?;
    log_audit(conn, actor, "editar", "wa_template", &key, "");
    let templates = rows_json(conn, "SELECT * FROM wa_templates ORDER BY nombre", None)?;
    Ok(json!({"ok": true, "templates": templates}))
}

fn wa_ready(r: &HashMap<String, String>) -> bool { !raw(r, "wa_phone_id").is_empty() && !raw(r, "wa_token").is_empty() }

async fn post_json(url: &str, token: Option<&str>, body: &Value, timeout: u64) -> Result<(u16, Value, String), String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(timeout)).build().map_err(|e| e.to_string())?;
    let mut req = client.post(url).json(body);
    if let Some(t) = token { req = req.header("Authorization", format!("Bearer {t}")); }
    let res = req.send().await.map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let raw = res.text().await.unwrap_or_default();
    let data = serde_json::from_str(&raw).unwrap_or(Value::Null);
    Ok((status, data, raw))
}

pub async fn send_template(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let telefono: String = js_or_empty(payload.get("telefono")).chars().filter(|c| c.is_ascii_digit()).collect();
    if telefono.is_empty() { return Err(AppError::bad("Falta el teléfono destino")); }
    let key = if payload.get("key").map(|v| crate::users::js_truthy(Some(v))).unwrap_or(false) { js_full_string(payload.get("key")) } else { js_or_empty(payload.get("plantilla")) };
    let plantilla = js_or_empty(payload.get("plantilla"));
    let tpl: Option<(String, String)> = conn.query_row("SELECT key, idioma FROM wa_templates WHERE key = ? OR nombre = ?", rusqlite::params![&key, &plantilla], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    let Some((tpl_key, idioma)) = tpl else { return Err(AppError::bad("Plantilla de WhatsApp no encontrada")); };
    let nombre_raw = text(payload.get("templateName"), 200);
    let nombre = if nombre_raw.is_empty() { tpl_key } else { nombre_raw };
    let vars = payload.get("vars").and_then(Value::as_object).cloned().unwrap_or_default();
    let vars_json = Value::Object(vars.clone()).to_string();
    let mut hasher = Sha1::new(); hasher.update(vars_json.as_bytes()); let digest = format!("{:x}", hasher.finalize());
    let idem_raw = text(payload.get("idemKey"), 300);
    let idem = if idem_raw.is_empty() { format!("wa:{nombre}:{telefono}:{}", &digest[..10]) } else { idem_raw };
    if let Some((estado,)) = conn.query_row("SELECT estado FROM wa_outbox WHERE idem_key = ?", [&idem], |r| Ok((r.get::<_, String>(0)?,))).optional()? {
        if estado != "error" { return Ok(json!({"ok": true, "duplicado": true, "estado": estado})); }
    }
    conn.execute("INSERT INTO wa_outbox (idem_key, telefono, plantilla, vars, estado, intentos, mensaje, ts) VALUES (?, ?, ?, ?, 'pendiente', 0, '', ?) ON CONFLICT(idem_key) DO NOTHING", rusqlite::params![&idem, &telefono, &nombre, &vars_json, now_iso()])?;
    let r = raw_settings(conn);
    let (mut estado, mut mensaje) = ("simulado".to_string(), "WhatsApp no configurado".to_string());
    if wa_ready(&r) {
        let params: Vec<Value> = vars.values().map(|v| json!({"type": "text", "text": js_full_string(Some(v))})).collect();
        let components = if params.is_empty() { json!([]) } else { json!([{"type": "body", "parameters": params}]) };
        let body = json!({"messaging_product": "whatsapp", "to": telefono, "type": "template", "template": {"name": nombre, "language": {"code": if idioma.is_empty() { "es" } else { &idioma }}, "components": components}});
        let url = format!("{GRAPH}/{}/messages", raw(&r, "wa_phone_id"));
        match post_json(&url, Some(raw(&r, "wa_token")), &body, 10).await {
            Ok((status, data, _)) if (200..300).contains(&status) => { estado = "enviado".into(); mensaje = String::new(); let _ = data; }
            Ok((status, data, _)) => { estado = "error".into(); mensaje = format!("WhatsApp respondió {status}: {}", data.pointer("/error/message").and_then(Value::as_str).unwrap_or("sin detalle")); }
            Err(e) => { estado = "error".into(); mensaje = format!("No se pudo conectar con WhatsApp: {e}"); }
        }
    }
    conn.execute("UPDATE wa_outbox SET estado = ?, intentos = intentos + 1, mensaje = ? WHERE idem_key = ?", rusqlite::params![&estado, &mensaje, &idem])?;
    if estado == "error" { return Err(AppError::bad(&mensaje)); }
    log_audit(conn, actor, "enviar", "wa_template", &key, &estado);
    Ok(json!({"ok": true, "estado": estado, "duplicado": false, "idemKey": idem}))
}

pub fn lead_convert(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &Path) -> AppResult<Value> {
    let id = js_or_empty(payload.get("id"));
    let row: Option<(String, String, String, String, String, Option<String>, String, String, String, String, String)> = conn.query_row(
        "SELECT id, COALESCE(deal_id,''), COALESCE(nombre,''), COALESCE(email,''), COALESCE(telefono,''), NULL, COALESCE(ciudad,''), COALESCE(estado_geo,''), COALESCE(zip,''), COALESCE(nombre,''), COALESCE(email,'') FROM meta_leads WHERE id = ?", [&id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?, r.get(10)?))).optional()?;
    let Some((row_id, deal_id, nombre, email, telefono, _, ciudad, estado_geo, zip, contacto, _detalle)) = row else { return Err(AppError::bad("Lead no encontrado")); };
    if !deal_id.is_empty() {
        let res = pipeline::convert_prospect(conn, &json!({"id": deal_id}), actor, root)?;
        if res.get("accountId").map(|v| crate::users::js_truthy(Some(v))).unwrap_or(false) { conn.execute("UPDATE meta_leads SET estado = 'cliente' WHERE id = ?", [&row_id])?; }
        return Ok(res);
    }
    let acc = accounts::create_account(conn, &json!({"nombre": if nombre.is_empty() { "Lead Meta" } else { &nombre }, "email": email, "telefono": telefono, "ciudad": ciudad, "estado": estado_geo, "zip": zip, "contacto": contacto, "tipo": "persona"}), actor, 0)?;
    conn.execute("UPDATE meta_leads SET estado = 'cliente' WHERE id = ?", [&row_id])?;
    log_audit(conn, actor, "convertir", "meta_lead", &row_id, if email.is_empty() { &nombre } else { &email });
    Ok(json!({"ok": true, "accountId": acc.pointer("/account/id").cloned().unwrap_or(Value::Null)}))
}

fn dry_run(r: &HashMap<String, String>) -> bool { !raw(r, "dry_run").eq_ignore_ascii_case("false") }

async fn direct_send(url: &str, token: Option<&str>, body: Value, label: &str, window_code: Option<i64>) -> Value {
    match post_json(url, token, &body, 30).await {
        Err(e) => json!({"ok": false, "error": format!("No se pudo conectar con {label}: {e}")}),
        Ok((status, data, raw_text)) => {
            if !(200..300).contains(&status) {
                let e = data.get("error").cloned().unwrap_or(Value::Null);
                let locked = e.get("code").and_then(Value::as_i64) == window_code || e.get("error_subcode").and_then(Value::as_i64) == Some(2018278);
                return json!({"ok": false, "status": status, "code": e.get("code"), "error": format!("{label} rechazó el envío: {}{}", e.get("message").and_then(Value::as_str).unwrap_or(&raw_text.chars().take(200).collect::<String>()), if locked { " Fuera de la ventana de 24 h: Meta solo deja responder con una plantilla aprobada." } else { "" })});
            }
            let id = data.get("message_id").or_else(|| data.pointer("/messages/0/id")).map(|v| js_full_string(Some(v))).unwrap_or_default();
            json!({"ok": true, "canal": label.to_lowercase(), "mensaje_id": id})
        }
    }
}

pub async fn deliver_chat_message(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let r = raw_settings(conn);
    let canal = js_or_empty(payload.get("canal")).trim().to_lowercase();
    let destino = js_or_empty(payload.get("destino")).trim_start_matches("psid:").trim_start_matches("igsid:").trim_start_matches("wa:").to_string();
    let texto = js_or_empty(payload.get("texto"));
    if dry_run(&r) { return Ok(json!({"ok": true, "simulado": true, "canal": canal, "mensaje_id": "", "nota": "Modo simulación: el mensaje no salió de Meta."})); }
    if texto.trim().is_empty() { return Ok(json!({"ok": true, "simulado": true, "canal": canal, "mensaje_id": "", "nota": "Solo adjunto: no se envió texto a Meta."})); }
    if destino.is_empty() { return Ok(json!({"ok": false, "canal": canal, "error": format!("La conversación no tiene identificador de contacto para {}.", if canal.is_empty() { "ese canal" } else { &canal })})); }
    let result = match canal.as_str() {
        "whatsapp" => enviar_whatsapp(&r, &json!({"telefono": destino, "mensaje": texto})).await,
        "messenger" => {
            let token = raw(&r, "meta_page_token").to_string();
            if token.is_empty() { json!({"ok": false, "error": "Messenger no está configurado. Carga el Page Access Token en Ajustes → Mensajería Meta."}) }
            else {
                let body = json!({"recipient": {"id": destino}, "messaging_type": "RESPONSE", "message": {"text": texto.chars().take(2000).collect::<String>()}});
                direct_send(&format!("https://graph.facebook.com/v20.0/me/messages?access_token={token}"), None, body, "Messenger", None).await
            }
        }
        "instagram" => {
            let token = raw(&r, "ig_token").to_string(); let cuenta = raw(&r, "ig_account_id").to_string();
            if token.is_empty() || cuenta.is_empty() { json!({"ok": false, "error": "Instagram no está configurado. Carga el Account ID y el Access Token en Ajustes → Mensajería Meta."}) }
            else {
                let body = json!({"recipient": {"id": destino}, "message": {"text": texto.chars().take(1000).collect::<String>()}});
                direct_send(&format!("https://graph.facebook.com/v20.0/{cuenta}/messages"), Some(&token), body, "Instagram", None).await
            }
        }
        _ => return Ok(json!({"ok": false, "canal": canal, "error": format!("Canal no soportado: {}", if canal.is_empty() { "sin canal" } else { &canal })})),
    };
    let mut out = result.as_object().cloned().unwrap_or_default(); out.insert("canal".into(), json!(canal)); Ok(Value::Object(out))
}

async fn enviar_whatsapp(r: &HashMap<String, String>, args: &Value) -> Value {
    let phone = raw(r, "wa_phone_id").chars().filter(|c| c.is_ascii_digit()).collect::<String>();
    let token = raw(r, "wa_token");
    if phone.is_empty() || token.is_empty() { return json!({"ok": false, "error": "WhatsApp no está configurado. Carga el Phone Number ID y el Access Token en Ajustes → Mensajería Meta."}); }
    let to: String = js_or_empty(args.get("telefono")).chars().filter(|c| c.is_ascii_digit()).collect();
    if to.len() < 8 { return json!({"ok": false, "error": "Teléfono inválido: usa el número con código de país."}); }
    let mensaje = js_or_empty(args.get("mensaje")); let audio = js_or_empty(args.get("audio_url"));
    if mensaje.trim().is_empty() && audio.is_empty() { return json!({"ok": false, "error": "Falta el mensaje o el audio."}); }
    let body = if !audio.is_empty() { json!({"messaging_product": "whatsapp", "to": to, "type": "audio", "audio": {"link": audio}}) }
        else { json!({"messaging_product": "whatsapp", "to": to, "type": "text", "text": {"body": mensaje.chars().take(4000).collect::<String>()}}) };
    let url = format!("https://graph.facebook.com/v20.0/{phone}/messages");
    match post_json(&url, Some(token), &body, 30).await {
        Err(e) => json!({"ok": false, "error": format!("No se pudo conectar con WhatsApp: {e}")}),
        Ok((status, data, raw_text)) => {
            if !(200..300).contains(&status) {
                let code = data.pointer("/error/code").and_then(Value::as_i64);
                let detail = data.pointer("/error/message").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| raw_text.chars().take(200).collect());
                return json!({"ok": false, "status": status, "code": code, "error": format!("WhatsApp rechazó el envío: {detail}{}", if code == Some(131047) { " Fuera de la ventana de 24 h: Meta solo deja responder con una plantilla aprobada." } else { "" })});
            }
            json!({"ok": true, "tipo": if audio.is_empty() { "texto" } else { "audio" }, "telefono": to, "mensaje_id": data.pointer("/messages/0/id").and_then(Value::as_str).unwrap_or("")})
        }
    }
}

async fn graph_get(client: &reqwest::Client, path: &str, token: &str, query: &[(&str, String)]) -> Value {
    let mut q: Vec<(String, String)> = query.iter().map(|(k, v)| (k.to_string(), v.clone())).collect();
    if !token.is_empty() { q.push(("access_token".into(), token.to_string())); }
    match client.get(format!("{GRAPH}{path}")).query(&q).send().await {
        Err(e) => json!({"ok": false, "error": format!("No se pudo llegar a graph.facebook.com: {e}")}),
        Ok(res) => {
            let status = res.status(); let data: Value = res.json().await.unwrap_or(Value::Null);
            if !status.is_success() { json!({"ok": false, "status": status.as_u16(), "code": data.pointer("/error/code"), "error": format!("Meta respondió {}: {}", status.as_u16(), data.pointer("/error/message").and_then(Value::as_str).unwrap_or("sin detalle"))}) }
            else { json!({"ok": true, "data": data}) }
        }
    }
}

fn check(nombre: &str, ok: bool, detalle: impl Into<String>, aviso: bool) -> Value { json!({"nombre": nombre, "ok": ok, "detalle": detalle.into(), "aviso": aviso}) }
fn checks_ok(checks: &[Value]) -> bool { checks.iter().all(|c| c["ok"].as_bool().unwrap_or(false) || c["aviso"].as_bool().unwrap_or(false)) }

pub async fn test_connection(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let s = raw_settings(conn);
    let app_id = raw(&s, "meta_app_id").trim().to_string(); let app_secret = raw(&s, "meta_app_secret").trim().to_string();
    let origen = js_or_empty(payload.get("origen")).trim_end_matches('/').to_string();
    let expected = if origen.starts_with("http://") || origen.starts_with("https://") { format!("{origen}/api/webhooks/meta") } else { String::new() };
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(|e| AppError::internal(e.to_string()))?;
    let mut channels = Vec::new();
    // WhatsApp
    let phone = raw(&s, "wa_phone_id").chars().filter(|c| c.is_ascii_digit()).collect::<String>(); let wa_token = raw(&s, "wa_token").trim();
    let mut checks = Vec::new();
    if phone.is_empty() || wa_token.is_empty() {
        checks.push(check("Credenciales", false, if phone.is_empty() { "Falta el Phone Number ID en Ajustes → Mensajería Meta." } else { "Falta el WhatsApp Access Token." }, false));
    } else {
        let me = graph_get(&client, "/me", wa_token, &[("fields", "id,name".into())]).await;
        checks.push(check("Token", me["ok"] == true, if me["ok"] == true { format!("Válido: {}", me.pointer("/data/name").and_then(Value::as_str).unwrap_or("ok")) } else { js_or_empty(me.get("error")) }, false));
        let num = graph_get(&client, &format!("/{phone}"), wa_token, &[("fields", "display_phone_number,verified_name,quality_rating,platform_type,code_verification_status".into())]).await;
        checks.push(check("Número", num["ok"] == true, if num["ok"] == true { format!("{} · {}", num.pointer("/data/display_phone_number").and_then(Value::as_str).unwrap_or(&phone), num.pointer("/data/verified_name").and_then(Value::as_str).unwrap_or("sin nombre")) } else { js_or_empty(num.get("error")) }, false));
    }
    let ok = checks_ok(&checks); channels.push(json!({"key":"whatsapp","label":"WhatsApp","cuenta":phone,"configurado":!phone.is_empty() && !wa_token.is_empty(),"checks":checks,"ok":ok}));
    // Messenger e Instagram: validaciones básicas sin exponer tokens.
    for (key, label, id_key, token_key) in [("messenger", "Messenger", "meta_page_id", "meta_page_token"), ("instagram", "Instagram", "ig_account_id", "ig_token")] {
        let account = raw(&s, id_key).trim().to_string(); let token = raw(&s, token_key).trim().to_string(); let mut checks = Vec::new();
        if account.is_empty() || token.is_empty() { checks.push(check("Credenciales", false, if account.is_empty() { "Falta el identificador de la cuenta." } else { "Falta el Access Token." }, false)); }
        else { let me = graph_get(&client, "/me", &token, &[("fields", "id,name".into())]).await; checks.push(check("Token", me["ok"] == true, if me["ok"] == true { format!("Válido: {}", me.pointer("/data/name").and_then(Value::as_str).unwrap_or("ok")) } else { js_or_empty(me.get("error")) }, key == "instagram" && me["ok"] != true)); }
        let ok = checks_ok(&checks); channels.push(json!({"key":key,"label":label,"cuenta":account,"configurado":!account.is_empty() && !token.is_empty(),"checks":checks,"ok":ok}));
    }
    let verify = raw(&s, "meta_verify_token").trim(); let mut wh = vec![check("Verify Token", !verify.is_empty(), if verify.is_empty() { "Sin Verify Token Meta no acepta el webhook." } else { "Configurado" }, false), check("Firma HMAC (App Secret)", !app_secret.is_empty(), if app_secret.is_empty() { "Sin App Secret los eventos no se pueden validar; los mensajes entran igual." } else { "Configurada: los eventos se validan." }, app_secret.is_empty())];
    let mut subscriptions = Value::Null;
    if !app_id.is_empty() && !app_secret.is_empty() {
        let r = graph_get(&client, &format!("/{app_id}/subscriptions"), &format!("{app_id}|{app_secret}"), &[]).await;
        if r["ok"] == true { subscriptions = r.pointer("/data/data").cloned().unwrap_or(json!([])); } else { wh.push(check("Suscripciones de la app", false, js_or_empty(r.get("error")), false)); }
    } else { wh.push(check("Suscripciones de la app", false, "No verificable: faltan el App ID y el App Secret (Meta for Developers → Configuración → Básica).", true)); }
    let wh_ok = checks_ok(&wh); let any = channels.iter().any(|c| c["configurado"] == true);
    let ok = any && channels.iter().all(|c| c["configurado"] != true || c["ok"] == true) && wh_ok;
    Ok(json!({"ok": ok, "cuando": now_iso(), "modo": if dry_run(&s) { "simulacion" } else { "real" }, "esperado": expected, "webhook": {"ok": wh_ok, "checks": wh, "suscripciones": subscriptions}, "canales": channels}))
}

async fn graph_get_path(client: &reqwest::Client, path: &str, token: &str, query: &[(&str, String)]) -> Value { graph_get(client, path, token, query).await }

pub async fn embedded_signup(conn: &Connection, payload: &Value, actor: Option<&PublicUser>) -> AppResult<Value> {
    let s = raw_settings(conn); let app_id = raw(&s, "meta_app_id").trim().to_string(); let app_secret = raw(&s, "meta_app_secret").trim().to_string(); let code = js_or_empty(payload.get("code")).trim().to_string();
    if app_id.is_empty() || app_secret.is_empty() { return Ok(json!({"ok": false, "error": "Falta el App ID y el App Secret en Ajustes: el canje del código lo hace el servidor con esas credenciales."})); }
    if code.is_empty() { return Ok(json!({"ok": false, "error": "Meta no devolvió el código de autorización. Vuelve a abrir el flujo de conexión."})); }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(20)).build().map_err(|e| AppError::internal(e.to_string()))?;
    let short = graph_get_path(&client, "/oauth/access_token", "", &[("client_id", app_id.clone()), ("client_secret", app_secret.clone()), ("code", code)]).await;
    let Some(mut token) = short.pointer("/data/access_token").and_then(Value::as_str).map(str::to_string) else { return Ok(json!({"ok": false, "error": format!("No se pudo canjear el código: {}", if short["ok"] == true { "Meta no devolvió token.".to_string() } else { js_or_empty(short.get("error")) })})); };
    let mut expires = short.pointer("/data/expires_in").and_then(Value::as_i64).unwrap_or(0);
    let long = graph_get_path(&client, "/oauth/access_token", "", &[("grant_type", "fb_exchange_token".into()), ("client_id", app_id.clone()), ("client_secret", app_secret.clone()), ("fb_exchange_token", token.clone())]).await;
    if let Some(t) = long.pointer("/data/access_token").and_then(Value::as_str) { token = t.to_string(); expires = long.pointer("/data/expires_in").and_then(Value::as_i64).unwrap_or(expires); }
    let mut waba = js_or_empty(payload.get("waba_id")).trim().to_string();
    if waba.is_empty() { let list = graph_get_path(&client, "/me/assigned_whatsapp_business_accounts", &token, &[("fields", "id,name".into())]).await; if let Some(id) = list.pointer("/data/data/0/id") { waba = js_full_string(Some(id)); } }
    if waba.is_empty() { return Ok(json!({"ok": false, "error": "Se autorizó la app pero no se pudo identificar la cuenta de WhatsApp. Revisa en Meta → WhatsApp que la cuenta exista y esté compartida con la app."})); }
    let cuenta = graph_get_path(&client, &format!("/{waba}"), &token, &[("fields", "id,name,account_review_status,messaging_limit_tier,health_status".into())]).await;
    let nums = graph_get_path(&client, &format!("/{waba}/phone_numbers"), &token, &[("fields", "id,display_phone_number,verified_name,quality_rating,status,name_status".into())]).await;
    let list = nums.pointer("/data/data").and_then(Value::as_array).cloned().unwrap_or_default(); let requested = js_or_empty(payload.get("phone_number_id"));
    let chosen = list.iter().find(|n| js_or_empty(n.get("id")) == requested).or_else(|| list.first()).cloned().unwrap_or(Value::Null);
    let sub = post_json(&format!("{GRAPH}/{waba}/subscribed_apps?access_token={token}"), None, &json!({}), 15).await;
    let subscribed = sub.as_ref().map(|(s, _, _)| (200..300).contains(s)).unwrap_or(false);
    let health = cuenta.pointer("/data/health_status").cloned().unwrap_or(Value::Null);
    let blocks: Vec<Value> = health.get("entities").and_then(Value::as_array).map(|es| es.iter().filter(|e| e.get("can_send_message").and_then(Value::as_str).map(|v| v != "AVAILABLE").unwrap_or(false)).flat_map(|e| e.get("errors").and_then(Value::as_array).cloned().unwrap_or_default().into_iter().map(move |x| json!({"entidad": e["entity_type"], "codigo": x["error_code"], "detalle": x["error_description"], "solucion": if x["possible_solution"].is_null() { "" } else { x["possible_solution"].as_str().unwrap_or("") }}))).collect()).unwrap_or_default();
    let estado = json!({"cuando": now_iso(), "waba": waba, "nombre": if cuenta["ok"] == true { cuenta.pointer("/data/name").and_then(Value::as_str).unwrap_or("") } else { "" }, "numeros": list.len(), "telefono": chosen.get("display_phone_number").and_then(Value::as_str).unwrap_or(""), "suscrita": subscribed, "expira": expires, "salud": health.get("can_send_message").and_then(Value::as_str).unwrap_or(""), "bloqueos": blocks});
    put(conn, "wa_waba_id", &waba)?; put(conn, "wa_token", &token)?; put(conn, "wa_phone_id", chosen.get("id").and_then(Value::as_str).unwrap_or(raw(&s, "wa_phone_id")))?; put(conn, "wa_coex_status", &estado.to_string())?;
    log_audit(conn, actor, "conectar", "whatsapp_coex", "", &waba);
    let ok = !chosen.is_null() && subscribed;
    Ok(json!({"ok": ok, "waba": waba, "cuenta": cuenta.get("data").cloned().unwrap_or(Value::Null), "numeros": list, "telefono": if chosen.is_null() { Value::Null } else { chosen }, "suscrita": subscribed, "suscripcionError": if subscribed { String::new() } else { sub.err().map(|e| e.to_string()).unwrap_or_default() }, "expira": expires, "salud": health, "bloqueos": blocks, "nota": if blocks.is_empty() { "" } else { "La cuenta quedó conectada, pero Meta la marca con bloqueos para conversaciones iniciadas por el negocio." }}))
}
