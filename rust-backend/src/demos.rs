use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::body::{Body, Bytes};
use axum::http::header::{CACHE_CONTROL, CONTENT_LENGTH, CONTENT_TYPE, HeaderValue};
use axum::http::{HeaderMap, Method, StatusCode, Uri};
use axum::response::Response;
use rand::RngCore;
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::accounts::{RowMap, map_num, map_str, row_to_map};
use crate::audit::log_audit;
use crate::error::AppResult;
use crate::settings::raw_settings;
use crate::state::AppState;
use crate::users::{PublicUser, can_access_all, has_perm};
use crate::util::{base36, text};

const SETTING_EL: &str = "vozia_elevenlabs_key";
const SETTING_DS: &str = "vozia_deepseek_key";
const SETTING_DS_CRM: &str = "ai_key_deepseek";
const SETTING_AGENT: &str = "vozia_agents_agent_id";
const SETTING_AGENT_PHONE: &str = "vozia_agents_phone_number";
const SETTING_AGENT_PHONE_ID: &str = "vozia_agents_phone_number_id";
const SETTING_AGENT_VOICE: &str = "vozia_agents_voice_id";
const SETTING_AGENT_VOICE_NAME: &str = "vozia_agents_voice_name";
const EL_DEFAULT: &str = "https://api.elevenlabs.io";
const DS_DEFAULT: &str = "https://api.deepseek.com/v1";
const AGENT_DEFAULT_NAME: &str = "Sofía";
const VOICE_DEFAULT_NAME: &str = "Estefania · Colombia";
const OUTBOUND_COOLDOWN_MS: i64 = 15000;
const HISTORY_LIMIT: i64 = 20;
const VOZIA_MAX_BODY: usize = 24 * 1024 * 1024;
const BODY_TOO_LARGE: &str = "El cuerpo de la petición es demasiado grande";

pub struct DemosState {
    outbound: Mutex<HashMap<String, i64>>,
}

impl DemosState {
    pub fn new() -> Self {
        Self { outbound: Mutex::new(HashMap::new()) }
    }
}

fn now_millis() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn json_status(status: StatusCode, body: Value) -> Response {
    crate::json_response(status, body)
}

fn error_response(status: StatusCode, message: impl Into<String>) -> Response {
    json_status(status, json!({ "error": message.into() }))
}

async fn read_raw(body: Body, limit: usize) -> Result<Bytes, Response> {
    match axum::body::to_bytes(body, limit).await {
        Ok(bytes) if bytes.len() <= limit => Ok(bytes),
        _ => Err(error_response(StatusCode::PAYLOAD_TOO_LARGE, BODY_TOO_LARGE)),
    }
}

fn load_raw(state: &AppState) -> HashMap<String, String> {
    state.db.with_conn(|conn| Ok(raw_settings(conn))).unwrap_or_default()
}

fn get_trim(raw: &HashMap<String, String>, key: &str) -> String {
    raw.get(key).map(|v| v.trim().to_string()).unwrap_or_default()
}

fn mask_key(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = value.chars().collect();
    if chars.len() <= 12 {
        let tail: String = chars[chars.len().saturating_sub(2)..].iter().collect();
        return format!("••••{tail}");
    }
    let head: String = chars[..3].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}…{tail}")
}

/* ------------------------------------------------------------------ */
/* Configuracion, estado de proveedores y catalogo                     */
/* ------------------------------------------------------------------ */

fn agent_state(raw: &HashMap<String, String>) -> AgentState {
    let key = get_trim(raw, SETTING_EL);
    let agent_id = get_trim(raw, SETTING_AGENT);
    let phone_number = get_trim(raw, SETTING_AGENT_PHONE);
    let phone_number_id = get_trim(raw, SETTING_AGENT_PHONE_ID);
    let voice_name = get_trim(raw, SETTING_AGENT_VOICE_NAME);
    let has_key = !key.is_empty();
    let has_agent = !agent_id.is_empty();
    let has_phone = !phone_number.is_empty();
    AgentState {
        has_key,
        has_agent,
        has_phone,
        configured: has_key && has_agent && has_phone,
        agent_id,
        phone_number,
        phone_number_id,
        voice_name,
    }
}

struct AgentState {
    has_key: bool,
    has_agent: bool,
    has_phone: bool,
    configured: bool,
    agent_id: String,
    phone_number: String,
    phone_number_id: String,
    voice_name: String,
}

fn telephony_public(cfg: &AgentState) -> Value {
    json!({
        "configured": cfg.configured,
        "agentConfigured": cfg.has_agent,
        "phoneConfigured": cfg.has_phone,
        "agentName": AGENT_DEFAULT_NAME,
        "phoneNumber": cfg.phone_number,
        "voiceName": if cfg.voice_name.is_empty() { VOICE_DEFAULT_NAME } else { cfg.voice_name.as_str() },
        "provider": "Telefonía + Modelo de voz IA"
    })
}

fn provider_state(raw: &HashMap<String, String>, cfg: &AgentState) -> Value {
    let el = get_trim(raw, SETTING_EL);
    let ds_demo = get_trim(raw, SETTING_DS);
    let ds_crm = get_trim(raw, SETTING_DS_CRM);
    let ds = if !ds_demo.is_empty() { ds_demo.clone() } else { ds_crm.clone() };
    let source = if !ds_demo.is_empty() { "demo" } else if !ds_crm.is_empty() { "crm" } else { "" };
    json!({
        "elevenlabs": { "configured": !el.is_empty(), "masked": mask_key(&el) },
        "deepseek": { "configured": !ds.is_empty(), "masked": mask_key(&ds), "source": source },
        "agents": telephony_public(cfg)
    })
}

fn can_use(user: &PublicUser) -> bool {
    has_perm(user, "demos")
}

fn can_configure(user: &PublicUser) -> bool {
    can_access_all(user, &["demos", "edit"])
}

fn config_view(raw: &HashMap<String, String>, cfg: &AgentState, user: &PublicUser) -> Value {
    let mut out = Map::new();
    out.insert("ok".into(), json!(true));
    out.insert("canConfigure".into(), json!(can_configure(user)));
    out.insert("model".into(), json!("deepseek-chat"));
    if let Value::Object(state) = provider_state(raw, cfg) {
        for (k, v) in state {
            out.insert(k, v);
        }
    }
    Value::Object(out)
}

pub fn catalog_data(conn: &Connection, actor: Option<&PublicUser>) -> AppResult<Value> {
    let raw = raw_settings(conn);
    let cfg = agent_state(&raw);
    let estado = provider_state(&raw, &cfg);
    let proveedores = vec![
        json!({
            "key": "elevenlabs",
            "label": "Modelo de voz IA",
            "funcion": "Voz y síntesis de voz",
            "configurado": estado["elevenlabs"]["configured"],
            "enmascarado": estado["elevenlabs"]["masked"]
        }),
        json!({
            "key": "deepseek",
            "label": "Modelo neural",
            "funcion": "Conversación y estudio de mercado",
            "configurado": estado["deepseek"]["configured"],
            "enmascarado": estado["deepseek"]["masked"],
            "origen": estado["deepseek"]["source"]
        }),
        json!({
            "key": "telefonia",
            "label": "Teléfono",
            "funcion": "Llamadas reales, transcripción y voz IA",
            "configurado": estado["agents"]["configured"],
            "enmascarado": if cfg.phone_number.is_empty() { "Pendiente importar número".to_string() } else { format!("Número {}", cfg.phone_number) }
        }),
    ];
    let lista = proveedores.iter().all(|p| p["configurado"].as_bool().unwrap_or(false));
    let proyectos = vec![json!({
        "id": "vozia",
        "nombre": "VozIA",
        "categoria": "IA y voz",
        "icono": "record_voice_over",
        "estado": "disponible",
        "descripcion": "Agente telefónico con inteligencia artificial y voz femenina colombiana. Atiende llamadas reales por teléfono, transcribe cada conversación y la convierte en insights de mercado.",
        "etiquetas": ["Voz clonada", "Llamadas reales", "Teléfono", "Estudio de mercado"],
        "proveedores": proveedores,
        "preparacion": { "lista": lista, "proveedores": proveedores.clone() },
        "demos": [{
            "id": "llamadas-voz-clonada",
            "nombre": "Llamadas con clon de voz IA",
            "icono": "call",
            "descripcion": "Recibe llamadas reales en el número de demostración o deja que Sofía te llame por teléfono. Obtén la transcripción de cada llamada y analízala con el modelo neural.",
            "capacidades": [
                "Llamadas telefónicas reales con IA",
                "Voz femenina colombiana natural",
                "Llamadas salientes de prueba desde el CRM",
                "Transcripción automática y análisis con IA"
            ],
            "pasos": [
                "Llama al número de demostración que aparece en la tarjeta de llamada real o escribe tu número y pulsa «Llamar».",
                "Habla con Sofía; la IA atiende la llamada y transcribe la conversación.",
                "Vuelve al CRM y pulsa «Actualizar llamadas» para ver la transcripción.",
                "Analiza la llamada con el modelo neural y revisa el historial guardado en tu usuario."
            ],
            "proveedores": ["elevenlabs", "telefonia", "deepseek"],
            "ruta": "/api/demos/vozia/"
        }]
    })];
    let total_demos: usize = proyectos.iter().map(|p| p["demos"].as_array().map(Vec::len).unwrap_or(0)).sum();
    let listos: usize = proyectos.iter().filter(|p| p["preparacion"]["lista"].as_bool().unwrap_or(false)).count();
    Ok(json!({
        "ok": true,
        "proyectos": proyectos,
        "stats": {
            "proyectos": proyectos.len(),
            "demos": total_demos,
            "listos": listos,
            "pendientes": proyectos.len() - listos
        },
        "puedeConfigurar": actor.map(can_configure).unwrap_or(false)
    }))
}

/* ------------------------------------------------------------------ */
/* Utilidades con semantica JavaScript                                 */
/* ------------------------------------------------------------------ */

fn js_number_string(n: &serde_json::Number) -> String {
    if let Some(i) = n.as_i64() {
        return i.to_string();
    }
    if let Some(u) = n.as_u64() {
        return u.to_string();
    }
    let f = n.as_f64().unwrap_or(0.0);
    if f == 0.0 {
        "0".to_string()
    } else if f.fract() == 0.0 && f.abs() < 1e21 {
        format!("{f:.0}")
    } else {
        n.to_string()
    }
}

fn js_string(v: &Value) -> String {
    match v {
        Value::Null => "null".to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => js_number_string(n),
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .map(|item| if matches!(item, Value::Null) { String::new() } else { js_string(item) })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".to_string(),
    }
}

fn txt_opt(value: Option<&Value>, max: usize) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(v) => text(&js_string(v), max),
    }
}

fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    }
}

fn js_number(value: Option<&Value>) -> f64 {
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
                match &items[0] {
                    Value::String(s) => parse_js_number(s),
                    Value::Null => 0.0,
                    Value::Bool(b) => if *b { 1.0 } else { 0.0 },
                    _ => f64::NAN,
                }
            } else {
                f64::NAN
            }
        }
        Some(Value::Object(_)) => f64::NAN,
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

fn js_round(value: f64) -> f64 {
    if !value.is_finite() {
        return value;
    }
    (value + 0.5).floor()
}

fn clamp_int(value: Option<&Value>, min: i64, max: i64, fallback: i64) -> i64 {
    let n = js_round(js_number(value));
    if !n.is_finite() {
        return fallback;
    }
    let clamped = n.min(max as f64).max(min as f64);
    if clamped == 0.0 { 0 } else { clamped as i64 }
}

fn js_number_value(value: f64) -> Value {
    if !value.is_finite() {
        return Value::Null;
    }
    if value == 0.0 {
        return json!(0);
    }
    if value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_992.0 {
        return json!(value as i64);
    }
    serde_json::Number::from_f64(value).map(Value::Number).unwrap_or(Value::Null)
}

fn list_txt(value: Option<&Value>, max_items: usize, max_len: usize) -> Vec<String> {
    let Some(Value::Array(items)) = value else { return Vec::new() };
    items.iter().take(max_items).map(|item| txt_opt(Some(item), max_len)).filter(|s| !s.is_empty()).collect()
}

fn get_defined<'a>(obj: Option<&'a Map<String, Value>>, keys: &[&str]) -> Option<&'a Value> {
    let obj = obj?;
    for key in keys {
        if let Some(value) = obj.get(*key) {
            return Some(value);
        }
    }
    None
}

fn sanitize_datos_persona(raw: Option<&Value>) -> Value {
    let p = raw.and_then(Value::as_object);
    let pick = |keys: &[&str], max: usize| txt_opt(get_defined(p, keys), max);
    json!({
        "nombre_completo": pick(&["nombre_completo", "nombre"], 200),
        "cedula": pick(&["cedula", "documento", "documento_cedula"], 80),
        "telefono": pick(&["telefono", "telefonos"], 120),
        "correo": pick(&["correo", "email", "correo_electronico"], 200),
        "empresa": pick(&["empresa", "negocio"], 200),
        "cargo": pick(&["cargo", "rol"], 120),
        "ciudad": pick(&["ciudad", "municipio"], 120),
        "direccion": pick(&["direccion"], 300),
        "lugar_residencia": pick(&["lugar_residencia", "sitio_vive", "sitio_donde_vive"], 300),
        "estrato_socioeconomico": pick(&["estrato_socioeconomico", "estrato"], 150),
        "sector_socioeconomico": pick(&["sector_socioeconomico", "sector"], 200)
    })
}

fn sanitize_analysis(raw: Option<&Value>) -> Value {
    let a = raw.and_then(Value::as_object);
    let get = |key: &str| a.and_then(|m| m.get(key));
    let sentimiento = match get("sentimiento") {
        Some(Value::String(s)) if ["positivo", "neutro", "negativo"].contains(&s.as_str()) => s.clone(),
        _ => "neutro".to_string(),
    };
    let urgencia = match get("urgencia") {
        Some(Value::String(s)) if ["alta", "media", "baja"].contains(&s.as_str()) => s.clone(),
        _ => "media".to_string(),
    };
    json!({
        "resumen": txt_opt(get("resumen"), 2000),
        "sentimiento": sentimiento,
        "sentimiento_score": clamp_int(get("sentimiento_score"), -100, 100, 0),
        "interes": clamp_int(get("interes"), 0, 100, 0),
        "intencion": txt_opt(get("intencion"), 500),
        "temas": list_txt(get("temas"), 10, 300),
        "objeciones": list_txt(get("objeciones"), 10, 300),
        "oportunidades": list_txt(get("oportunidades"), 10, 300),
        "palabras_clave": list_txt(get("palabras_clave"), 10, 300),
        "presupuesto": txt_opt(get("presupuesto"), 300),
        "urgencia": urgencia,
        "proxima_accion": txt_opt(get("proxima_accion"), 500),
        "datos_persona": sanitize_datos_persona(get("datos_persona")),
        "analisis_persona": txt_opt(get_defined(a, &["analisis_persona", "analisis_de_persona", "perfil_persona"]), 4000),
        "datos_a_tener_en_cuenta": list_txt(get_defined(a, &["datos_a_tener_en_cuenta", "datos_tener_en_cuenta", "observaciones"]), 20, 500),
        "datos_faltantes": list_txt(get_defined(a, &["datos_faltantes", "datos_no_mencionados"]), 20, 300)
    })
}

fn sanitize_transcript(raw: Option<&Value>) -> Vec<Value> {
    let Some(Value::Array(items)) = raw else { return Vec::new() };
    let mut out = Vec::new();
    for item in items.iter().take(200) {
        let role = match item.get("role") {
            Some(Value::String(s)) if s == "agent" => "agent",
            _ => "caller",
        };
        let body = match item.get("text") {
            Some(Value::Null) | None => String::new(),
            Some(v) => txt_opt(Some(v), 4000),
        };
        if !body.is_empty() {
            out.push(json!({ "role": role, "text": body }));
        }
    }
    out
}

/* ------------------------------------------------------------------ */
/* Historial de analisis del demo VozIA (por usuario)                  */
/* ------------------------------------------------------------------ */

fn parse_json_fallback(raw: &str, fallback: Value) -> Value {
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Null) | Err(_) => fallback,
        Ok(value) => value,
    }
}

fn history_item(row: &RowMap) -> Value {
    let num = |key: &str| -> Value {
        let n = map_num(row, key);
        if n == 0.0 || !n.is_finite() { json!(0) } else { js_number_value(n) }
    };
    let source_raw = map_str(row, "source");
    let source = if source_raw == "sample" || source_raw == "real" { source_raw } else { "call".to_string() };
    json!({
        "id": map_str(row, "id"),
        "createdAt": num("created_at"),
        "agentName": map_str(row, "agent_name"),
        "duration": num("duration"),
        "turns": num("turns"),
        "source": source,
        "transcript": parse_json_fallback(&map_str(row, "transcript"), json!([])),
        "analysis": parse_json_fallback(&map_str(row, "analysis"), json!({}))
    })
}

fn history_for(conn: &Connection, user_id: &str) -> rusqlite::Result<Vec<Value>> {
    let mut stmt = conn.prepare(
        "SELECT * FROM demo_vozia_historial WHERE user_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT 20",
    )?;
    let rows: Vec<RowMap> = stmt.query_map([user_id], row_to_map)?.filter_map(Result::ok).collect();
    Ok(rows.iter().map(history_item).collect())
}

fn actor_user_id(user: &PublicUser) -> String {
    if !user.id.is_empty() {
        user.id.clone()
    } else if !user.usuario.is_empty() {
        user.usuario.clone()
    } else {
        String::new()
    }
}

async fn history_handler(state: &AppState, user: &PublicUser, method: &Method, body: Body) -> Response {
    let user_id = actor_user_id(user);
    if method == Method::GET {
        return match state.db.with_conn(|conn| history_for(conn, &user_id)) {
            Ok(items) => json_status(StatusCode::OK, json!({ "ok": true, "items": items })),
            Err(err) => error_response(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        };
    }
    if method == Method::DELETE {
        let result = state.db.with_conn(|conn| conn.execute("DELETE FROM demo_vozia_historial WHERE user_id = ?", [&user_id]));
        return match result {
            Ok(deleted) => json_status(StatusCode::OK, json!({ "ok": true, "deleted": deleted as i64 })),
            Err(err) => error_response(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        };
    }
    if method == Method::POST {
        let raw = match read_raw(body, 2 * 1024 * 1024).await {
            Ok(bytes) => bytes,
            Err(resp) => return resp,
        };
        let raw_text = String::from_utf8_lossy(&raw);
        let source_text = if raw_text.is_empty() { "{}" } else { raw_text.as_ref() };
        let payload: Value = match serde_json::from_str(source_text) {
            Ok(v) => v,
            Err(_) => return error_response(StatusCode::BAD_REQUEST, "JSON inválido"),
        };
        let analysis_ok = payload.get("analysis").map(|a| a.is_object()).unwrap_or(false);
        if !payload.is_object() || !analysis_ok {
            return error_response(StatusCode::BAD_REQUEST, "Falta el análisis de la llamada");
        }
        let now = now_millis();
        let created_num = js_number(payload.get("createdAt"));
        let created_at = if created_num.is_finite() && created_num > 0.0 { js_round(created_num) as i64 } else { now };
        let mut suffix = [0u8; 4];
        rand::thread_rng().fill_bytes(&mut suffix);
        let hex: String = suffix.iter().map(|b| format!("{b:02X}")).collect();
        let id = format!("VZ-{}-{hex}", base36(now.max(0) as u128).to_uppercase());
        let transcript = sanitize_transcript(payload.get("transcript"));
        let analysis = sanitize_analysis(payload.get("analysis"));
        let source = match payload.get("source") {
            Some(Value::String(s)) if s == "sample" || s == "real" => s.clone(),
            _ => "call".to_string(),
        };
        let agent_name = txt_opt(payload.get("agentName"), 80);
        let duration = clamp_int(payload.get("duration"), 0, 86400, 0);
        let turns = clamp_int(payload.get("turns"), 0, 500, transcript.len() as i64);
        let user_name_raw = if !user.nombre.is_empty() { user.nombre.clone() } else { user.usuario.clone() };
        let user_name = text(&user_name_raw, 120);
        let transcript_json = serde_json::to_string(&transcript).unwrap_or_else(|_| "[]".to_string());
        let analysis_json = serde_json::to_string(&analysis).unwrap_or_else(|_| "{}".to_string());
        let result = state.db.with_conn_app(|conn| {
            conn.execute(
                "INSERT INTO demo_vozia_historial
                 (id, user_id, user_name, created_at, source, agent_name, duration, turns, transcript, analysis)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                rusqlite::params![id, user_id, user_name, created_at, source, agent_name, duration, turns, transcript_json, analysis_json],
            )?;
            conn.execute(
                "DELETE FROM demo_vozia_historial WHERE user_id = ? AND id NOT IN
                 (SELECT id FROM demo_vozia_historial WHERE user_id = ?
                  ORDER BY created_at DESC, rowid DESC LIMIT ?)",
                rusqlite::params![user_id, user_id, HISTORY_LIMIT],
            )?;
            let row = conn.query_row("SELECT * FROM demo_vozia_historial WHERE id = ?", [&id], row_to_map)?;
            Ok(history_item(&row))
        });
        return match result {
            Ok(item) => json_status(StatusCode::OK, json!({ "ok": true, "item": item })),
            Err(err) => error_response(err.status, err.message),
        };
    }
    error_response(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido")
}

/* ------------------------------------------------------------------ */
/* Configuracion de claves del demo                                    */
/* ------------------------------------------------------------------ */

fn set_setting(state: &AppState, key: &str, value: &str) -> Result<(), Response> {
    state
        .db
        .with_conn(|conn| {
            Ok(conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                rusqlite::params![key, value],
            )?)
        })
        .map(|_| ())
        .map_err(|err| error_response(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()))
}

fn delete_setting(state: &AppState, key: &str) -> Result<(), Response> {
    state
        .db
        .with_conn(|conn| Ok(conn.execute("DELETE FROM settings WHERE key = ?", [key])?))
        .map(|_| ())
        .map_err(|err| error_response(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()))
}

fn ascii_token(value: &str, min: usize, max: usize) -> bool {
    let len = value.chars().count();
    len >= min && len <= max && value.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn valid_agent_id(value: &str) -> bool {
    value.strip_prefix("agent_").map(|rest| ascii_token(rest, 6, 120)).unwrap_or(false)
}

fn valid_phone(value: &str) -> bool {
    let mut chars = value.chars();
    if chars.next() != Some('+') {
        return false;
    }
    let rest: Vec<char> = chars.collect();
    rest.len() >= 7 && rest.len() <= 16 && matches!(rest[0], '1'..='9') && rest.iter().all(|c| c.is_ascii_digit())
}

fn valid_voice_name(value: &str) -> bool {
    value.chars().count() <= 80 && !value.chars().any(|c| (c as u32) <= 0x1F)
}

fn save_config(state: &AppState, user: &PublicUser, payload: &Value) -> Result<Value, Response> {
    if !can_configure(user) {
        return Err(error_response(StatusCode::FORBIDDEN, "No tienes permiso para configurar las APIs del demo"));
    }
    let mut cambios: Vec<String> = Vec::new();
    for (field, setting, label) in [("elevenlabsKey", SETTING_EL, "ElevenLabs"), ("deepseekKey", SETTING_DS, "DeepSeek")] {
        let Some(value) = payload.get(field) else { continue };
        let Value::String(raw_value) = value else {
            return Err(error_response(StatusCode::BAD_REQUEST, format!("La clave de {label} no es válida")));
        };
        let value = raw_value.trim();
        if value.is_empty() {
            continue;
        }
        if value.chars().count() > 300 || value.chars().any(char::is_whitespace) {
            return Err(error_response(StatusCode::BAD_REQUEST, format!("La clave de {label} no es válida")));
        }
        set_setting(state, setting, value)?;
        cambios.push(format!("clave de {label} actualizada"));
    }
    let agent_fields: [(&str, &str, &str, u8); 5] = [
        ("agentId", SETTING_AGENT, "ID del agente de ElevenLabs", 1),
        ("agentPhoneNumber", SETTING_AGENT_PHONE, "número de teléfono", 2),
        ("agentPhoneNumberId", SETTING_AGENT_PHONE_ID, "ID del número de ElevenLabs", 3),
        ("agentVoiceId", SETTING_AGENT_VOICE, "ID de la voz del agente", 5),
        ("agentVoiceName", SETTING_AGENT_VOICE_NAME, "nombre de la voz del agente", 4),
    ];
    for (field, setting, label, kind) in agent_fields {
        let Some(value) = payload.get(field) else { continue };
        let Value::String(raw_value) = value else {
            return Err(error_response(StatusCode::BAD_REQUEST, format!("El {label} no es válido")));
        };
        let value = raw_value.trim();
        if value.is_empty() {
            continue;
        }
        let ok = match kind {
            1 => valid_agent_id(value),
            2 => valid_phone(value),
            3 => ascii_token(value, 6, 120),
            4 => valid_voice_name(value),
            5 => ascii_token(value, 6, 80),
            _ => false,
        };
        if !ok {
            return Err(error_response(StatusCode::BAD_REQUEST, format!("El {label} no es válido")));
        }
        set_setting(state, setting, value)?;
        cambios.push(format!("{label} actualizado"));
    }
    if matches!(payload.get("clearElevenlabs"), Some(Value::Bool(true))) {
        delete_setting(state, SETTING_EL)?;
        cambios.push("clave de ElevenLabs borrada".to_string());
    }
    if matches!(payload.get("clearDeepseek"), Some(Value::Bool(true))) {
        delete_setting(state, SETTING_DS)?;
        cambios.push("clave de DeepSeek borrada".to_string());
    }
    if matches!(payload.get("clearTelephony"), Some(Value::Bool(true))) {
        for setting in [SETTING_AGENT, SETTING_AGENT_PHONE, SETTING_AGENT_PHONE_ID, SETTING_AGENT_VOICE, SETTING_AGENT_VOICE_NAME] {
            delete_setting(state, setting)?;
        }
        cambios.push("configuración telefónica borrada".to_string());
    }
    if !cambios.is_empty() {
        let detalle = cambios.join(", ");
        let _ = state.db.with_conn(|conn| {
            log_audit(conn, Some(user), "configurar", "demo_vozia", "vozia", &detalle);
            Ok(())
        });
    }
    let raw = load_raw(state);
    let cfg = agent_state(&raw);
    Ok(config_view(&raw, &cfg, user))
}

/* ------------------------------------------------------------------ */
/* Rutas, cuerpos y respuestas HTML                                    */
/* ------------------------------------------------------------------ */

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_strict(value: &str) -> Result<String, ()> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err(());
            }
            let hi = hex_val(bytes[i + 1]).ok_or(())?;
            let lo = hex_val(bytes[i + 2]).ok_or(())?;
            out.push(hi * 16 + lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| ())
}

fn percent_decode_lenient(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push(hi * 16 + lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn decode_form(value: &str) -> String {
    percent_decode_lenient(&value.replace('+', " "))
}

fn query_param(uri: &Uri, key: &str) -> Option<String> {
    let query = uri.query().unwrap_or("");
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (raw_key, raw_value) = pair.split_once('=').unwrap_or((pair, ""));
        if decode_form(raw_key) == key {
            return Some(decode_form(raw_value));
        }
    }
    None
}

fn encode_form_component(value: &str) -> String {
    let mut out = String::new();
    for b in value.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'*' | b'-' | b'.' | b'_' => out.push(*b as char),
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn encode_uri_component(value: &str) -> String {
    let mut out = String::new();
    for b in value.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => out.push(*b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn html_response(body: &[u8], cache: &'static str, extra: &[(&'static str, &'static str)], head: bool) -> Response {
    let len = body.len();
    let payload = if head { Vec::new() } else { body.to_vec() };
    let mut res = Response::new(Body::from(payload));
    *res.status_mut() = StatusCode::OK;
    let headers = res.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8"));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static(cache));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    headers.insert(CONTENT_LENGTH, HeaderValue::from_str(&len.to_string()).unwrap_or(HeaderValue::from_static("0")));
    for (name, value) in extra {
        headers.insert(*name, HeaderValue::from_static(value));
    }
    res
}

pub async fn handle(state: &AppState, user: &PublicUser, method: &Method, uri: &Uri, headers: &HeaderMap, body: Body) -> Response {
    if !can_use(user) {
        return error_response(StatusCode::FORBIDDEN, "No tienes permiso para abrir la sección Demos");
    }
    let path = uri.path();
    if path == "/api/demos/vozia" || path == "/api/demos/vozia/" || path == "/api/demos/vozia/index.html" {
        if method != Method::GET && method != Method::HEAD {
            return error_response(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido");
        }
        let file = state.config.root_dir.join("server").join("demos").join("vozia").join("index.html");
        return match tokio::fs::read(&file).await {
            Ok(html) => html_response(&html, "no-store", &[("referrer-policy", "same-origin")], method == Method::HEAD),
            Err(_) => error_response(StatusCode::NOT_FOUND, "El demo VozIA no está instalado en el servidor"),
        };
    }
    if path == "/api/demos/vozia/config" {
        if method == Method::GET {
            let raw = load_raw(state);
            let cfg = agent_state(&raw);
            return json_status(StatusCode::OK, config_view(&raw, &cfg, user));
        }
        if method == Method::POST {
            let raw = match read_raw(body, 32 * 1024).await {
                Ok(bytes) => bytes,
                Err(resp) => return resp,
            };
            let raw_text = String::from_utf8_lossy(&raw);
            let source_text = if raw_text.is_empty() { "{}" } else { raw_text.as_ref() };
            let payload: Value = match serde_json::from_str(source_text) {
                Ok(Value::Null) => json!({}),
                Ok(value) => value,
                Err(_) => return error_response(StatusCode::BAD_REQUEST, "JSON inválido"),
            };
            return match save_config(state, user, &payload) {
                Ok(view) => json_status(StatusCode::OK, view),
                Err(resp) => resp,
            };
        }
        return error_response(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido");
    }
    if path == "/api/demos/vozia/history" {
        return history_handler(state, user, method, body).await;
    }
    if path == "/api/demos/vozia/agents" {
        if method != Method::GET && method != Method::HEAD {
            return error_response(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido");
        }
        let raw = load_raw(state);
        let cfg = agent_state(&raw);
        return json_status(StatusCode::OK, json!({ "ok": true, "telephony": telephony_public(&cfg) }));
    }
    if path == "/api/demos/vozia/agents/call" {
        if method != Method::POST {
            return error_response(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido");
        }
        return agent_outbound_call(state, user, body).await;
    }
    if path == "/api/demos/vozia/agents/calls" {
        if method != Method::GET {
            return error_response(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido");
        }
        return agent_calls_list(state, uri).await;
    }
    let call_prefix = "/api/demos/vozia/agents/calls/";
    if let Some(raw_id) = path.strip_prefix(call_prefix) {
        if method != Method::GET && method != Method::DELETE {
            return error_response(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido");
        }
        let conversation_id = match percent_decode_strict(raw_id) {
            Ok(id) => id,
            Err(_) => return error_response(StatusCode::BAD_REQUEST, "Identificador de llamada inválido"),
        };
        if method == Method::DELETE {
            return agent_call_delete(state, user, &conversation_id).await;
        }
        return agent_call_detail(state, &conversation_id).await;
    }
    if path.starts_with("/api/demos/vozia/elevenlabs/") {
        return elevenlabs_proxy(state, method, uri, headers, body).await;
    }
    if path.starts_with("/api/demos/vozia/deepseek/") {
        return deepseek_proxy(state, method, uri, headers, body).await;
    }
    error_response(StatusCode::NOT_FOUND, "Ruta de demo no encontrada")
}

/* ------------------------------------------------------------------ */
/* Cliente HTTP hacia proveedores                                      */
/* ------------------------------------------------------------------ */

static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn http_client() -> &'static reqwest::Client {
    HTTP_CLIENT.get_or_init(|| reqwest::Client::builder().build().expect("cliente HTTP"))
}

fn provider_base(env_name: &str, default: &str) -> String {
    let value = std::env::var(env_name).unwrap_or_default();
    let base = if value.is_empty() { default.to_string() } else { value };
    base.trim_end_matches('/').to_string()
}

struct UpstreamResponse {
    status: u16,
    content_type: String,
    body: Vec<u8>,
}

enum UpstreamError {
    Timeout,
    Network,
}

fn map_reqwest_error(err: &reqwest::Error) -> UpstreamError {
    if err.is_timeout() { UpstreamError::Timeout } else { UpstreamError::Network }
}

async fn send_upstream(
    method: &str,
    url: &str,
    headers: Vec<(&'static str, String)>,
    body: Option<Vec<u8>>,
    timeout_ms: u64,
) -> Result<UpstreamResponse, UpstreamError> {
    let req_method = reqwest::Method::from_bytes(method.as_bytes()).map_err(|_| UpstreamError::Network)?;
    let mut request = http_client().request(req_method, url).timeout(Duration::from_millis(timeout_ms));
    for (name, value) in headers {
        request = request.header(name, value);
    }
    if let Some(bytes) = body {
        request = request.body(bytes);
    }
    let response = request.send().await.map_err(|e| map_reqwest_error(&e))?;
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| "application/octet-stream".to_string());
    let bytes = response.bytes().await.map_err(|e| map_reqwest_error(&e))?;
    Ok(UpstreamResponse { status, content_type, body: bytes.to_vec() })
}

fn forward_response(up: UpstreamResponse) -> Response {
    let status = StatusCode::from_u16(up.status).unwrap_or(StatusCode::BAD_GATEWAY);
    let len = up.body.len();
    let mut res = Response::new(Body::from(up.body));
    *res.status_mut() = status;
    let headers = res.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_str(&up.content_type).unwrap_or(HeaderValue::from_static("application/octet-stream")));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    headers.insert(CONTENT_LENGTH, HeaderValue::from_str(&len.to_string()).unwrap_or(HeaderValue::from_static("0")));
    res
}

fn forward_error_response(err: UpstreamError) -> Response {
    match err {
        UpstreamError::Timeout => {
            let msg = "El servicio de IA tardó demasiado en responder. Intenta de nuevo.";
            json_status(StatusCode::GATEWAY_TIMEOUT, json!({ "error": msg, "detail": msg }))
        }
        UpstreamError::Network => {
            let msg = "No se pudo conectar con el servicio de IA: fetch failed";
            json_status(StatusCode::BAD_GATEWAY, json!({ "error": msg, "detail": msg }))
        }
    }
}

fn incoming_header(headers: &HeaderMap, name: &str) -> Option<String> {
    headers.get(name).and_then(|v| v.to_str().ok()).filter(|s| !s.is_empty()).map(str::to_string)
}

fn no_key_response(provider: &str, detail: &str) -> Response {
    json_status(
        StatusCode::BAD_REQUEST,
        json!({ "error": format!("Falta configurar la API key de {provider} en el demo"), "detail": detail }),
    )
}

fn tts_voice_id(sub: &str) -> Option<&str> {
    let rest = sub.strip_prefix("v1/text-to-speech/")?;
    if rest.is_empty() || rest.chars().count() > 80 || !rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return None;
    }
    Some(rest)
}

fn safe_output_format(raw: Option<String>) -> String {
    let value = raw.unwrap_or_default();
    let candidate = if value.is_empty() { "mp3_44100_128".to_string() } else { value };
    let bytes = candidate.as_bytes();
    let valid = bytes.len() == 12
        && candidate.starts_with("mp3_")
        && bytes[4].is_ascii_digit()
        && bytes[5].is_ascii_digit()
        && bytes[6] == b'_'
        && bytes[7..12].iter().all(|b| b.is_ascii_digit());
    if valid { candidate } else { "mp3_44100_128".to_string() }
}

async fn elevenlabs_proxy(state: &AppState, method: &Method, uri: &Uri, headers: &HeaderMap, body: Body) -> Response {
    let path = uri.path();
    let sub = match percent_decode_strict(path.trim_start_matches("/api/demos/vozia/elevenlabs/")) {
        Ok(s) => s,
        Err(_) => return error_response(StatusCode::BAD_REQUEST, "Ruta inválida"),
    };
    let method_str = method.as_str();
    let tts = tts_voice_id(&sub);
    let es_suscripcion = method == Method::GET && sub == "v1/user/subscription";
    let es_voces = method == Method::GET && sub == "v1/voices";
    let es_clonar = method == Method::POST && sub == "v1/voices/add";
    let es_tts = method == Method::POST && tts.is_some();
    if !es_suscripcion && !es_voces && !es_clonar && !es_tts {
        return error_response(StatusCode::NOT_FOUND, "Ruta del modelo de voz IA no permitida para el demo");
    }
    let raw = load_raw(state);
    let key = get_trim(&raw, SETTING_EL);
    if key.is_empty() {
        return no_key_response("modelo de voz IA", "Falta configurar el modelo de voz IA en el servidor del CRM.");
    }
    let accept = incoming_header(headers, "accept").unwrap_or_else(|| "*/*".to_string());
    let mut upstream_headers: Vec<(&'static str, String)> = vec![("xi-api-key", key), ("Accept", accept)];
    let el_base = provider_base("VOZIA_ELEVENLABS_BASE", EL_DEFAULT);
    let target;
    let mut upstream_body: Option<Vec<u8>> = None;
    let mut timeout_ms: u64 = 60000;
    if es_suscripcion {
        target = format!("{el_base}/v1/user/subscription");
    } else if es_voces {
        target = format!("{el_base}/v1/voices");
    } else if es_clonar {
        target = format!("{el_base}/v1/voices/add");
        let bytes = match read_raw(body, VOZIA_MAX_BODY).await {
            Ok(b) => b,
            Err(resp) => return resp,
        };
        upstream_body = Some(bytes.to_vec());
        if let Some(ct) = incoming_header(headers, "content-type") {
            upstream_headers.push(("Content-Type", ct));
        }
        timeout_ms = 240000;
    } else {
        let format = safe_output_format(query_param(uri, "output_format"));
        target = format!("{el_base}/v1/text-to-speech/{}?output_format={format}", encode_uri_component(tts.unwrap_or("")));
        let bytes = match read_raw(body, 1024 * 1024).await {
            Ok(b) => b,
            Err(resp) => return resp,
        };
        upstream_body = Some(bytes.to_vec());
        upstream_headers.push(("Content-Type", incoming_header(headers, "content-type").unwrap_or_else(|| "application/json".to_string())));
        timeout_ms = 90000;
    }
    match send_upstream(method_str, &target, upstream_headers, upstream_body, timeout_ms).await {
        Ok(up) => forward_response(up),
        Err(err) => forward_error_response(err),
    }
}

async fn deepseek_proxy(state: &AppState, method: &Method, uri: &Uri, headers: &HeaderMap, body: Body) -> Response {
    let path = uri.path();
    let sub = match percent_decode_strict(path.trim_start_matches("/api/demos/vozia/deepseek/")) {
        Ok(s) => s,
        Err(_) => return error_response(StatusCode::BAD_REQUEST, "Ruta inválida"),
    };
    if method != Method::POST || sub != "chat/completions" {
        return error_response(StatusCode::NOT_FOUND, "Ruta del modelo neural no permitida para el demo");
    }
    let raw = load_raw(state);
    let key_demo = get_trim(&raw, SETTING_DS);
    let key = if !key_demo.is_empty() { key_demo } else { get_trim(&raw, SETTING_DS_CRM) };
    if key.is_empty() {
        return no_key_response("modelo neural", "Falta configurar el modelo neural en el servidor del CRM.");
    }
    let bytes = match read_raw(body, 1024 * 1024).await {
        Ok(b) => b,
        Err(resp) => return resp,
    };
    let _ = headers;
    let ds_base = provider_base("VOZIA_DEEPSEEK_BASE", DS_DEFAULT);
    let target = format!("{ds_base}/chat/completions");
    let upstream_headers = vec![
        ("Authorization", format!("Bearer {key}")),
        ("Content-Type", "application/json".to_string()),
        ("Accept", "application/json".to_string()),
    ];
    match send_upstream("POST", &target, upstream_headers, Some(bytes.to_vec()), 150000).await {
        Ok(up) => forward_response(up),
        Err(err) => forward_error_response(err),
    }
}

/* ------------------------------------------------------------------ */
/* Modelo de voz IA: llamadas reales y transcripciones                 */
/* ------------------------------------------------------------------ */

#[derive(PartialEq)]
enum AgentErrKind {
    NoKey,
    Timeout,
    Unavailable,
    Upstream,
}

struct AgentErr {
    kind: AgentErrKind,
    message: String,
    status: Option<u16>,
}

fn detail_from_upstream(raw: &str, parsed: &Value) -> String {
    let mut detail = String::new();
    if let Some(obj) = parsed.as_object() {
        if let Some(d) = obj.get("detail") {
            if let Some(s) = d.as_str() {
                detail = s.to_string();
            } else if d.is_object() || d.is_array() {
                if let Some(inner) = d.as_object() {
                    if let Some(v) = inner.get("message").filter(|v| truthy(Some(v))) {
                        detail = js_string(v);
                    } else if let Some(v) = inner.get("type").filter(|v| truthy(Some(v))) {
                        detail = js_string(v);
                    }
                }
            } else if let Some(v) = obj.get("message").filter(|v| truthy(Some(v))) {
                detail = js_string(v);
            }
        } else if let Some(v) = obj.get("message").filter(|v| truthy(Some(v))) {
            detail = js_string(v);
        }
    }
    if detail.is_empty() {
        detail = raw.chars().take(300).collect();
    }
    detail
}

async fn eleven_json(state: &AppState, method: &str, api_path: &str, body: Option<Value>, timeout_ms: u64) -> Result<Value, AgentErr> {
    let raw = load_raw(state);
    let key = get_trim(&raw, SETTING_EL);
    if key.is_empty() {
        return Err(AgentErr {
            kind: AgentErrKind::NoKey,
            message: "Falta configurar el modelo de voz IA en el servidor del CRM.".to_string(),
            status: None,
        });
    }
    let mut upstream_headers = vec![("xi-api-key", key), ("Accept", "application/json".to_string())];
    let body_bytes = match body {
        Some(value) => {
            upstream_headers.push(("Content-Type", "application/json".to_string()));
            Some(serde_json::to_vec(&value).unwrap_or_else(|_| b"{}".to_vec()))
        }
        None => None,
    };
    let target = format!("{}{api_path}", provider_base("VOZIA_ELEVENLABS_BASE", EL_DEFAULT));
    let up = match send_upstream(method, &target, upstream_headers, body_bytes, timeout_ms).await {
        Ok(up) => up,
        Err(UpstreamError::Timeout) => {
            return Err(AgentErr {
                kind: AgentErrKind::Timeout,
                message: "El modelo de voz IA tardó demasiado en responder. Intenta de nuevo.".to_string(),
                status: None,
            });
        }
        Err(UpstreamError::Network) => {
            return Err(AgentErr {
                kind: AgentErrKind::Unavailable,
                message: "No se pudo conectar con el modelo de voz IA: fetch failed".to_string(),
                status: None,
            });
        }
    };
    let raw_text = String::from_utf8_lossy(&up.body).into_owned();
    let parsed = serde_json::from_str::<Value>(&raw_text).unwrap_or(Value::Null);
    if !(200..300).contains(&up.status) {
        let detail = detail_from_upstream(&raw_text, &parsed);
        let message = if detail.is_empty() {
            format!("El modelo de voz IA respondió con error {}", up.status)
        } else {
            detail
        };
        return Err(AgentErr { kind: AgentErrKind::Upstream, message, status: Some(up.status) });
    }
    Ok(match parsed {
        Value::Object(_) | Value::Array(_) => parsed,
        _ => json!({}),
    })
}

fn agent_error_response(err: AgentErr, fallback: &str) -> Response {
    let status = match err.kind {
        AgentErrKind::NoKey => StatusCode::BAD_REQUEST,
        AgentErrKind::Timeout => StatusCode::GATEWAY_TIMEOUT,
        AgentErrKind::Upstream if err.status == Some(404) => StatusCode::NOT_FOUND,
        _ => StatusCode::BAD_GATEWAY,
    };
    let message = if err.message.is_empty() { fallback.to_string() } else { err.message };
    json_status(status, json!({ "error": message, "detail": message }))
}

fn allowed_enum(value: Option<&Value>, allowed: &[&str]) -> Option<String> {
    match value {
        Some(Value::String(s)) if allowed.contains(&s.as_str()) => Some(s.clone()),
        _ => None,
    }
}

fn created_at_ms(start_secs: Option<&Value>) -> Value {
    let secs = js_number(start_secs);
    let secs = if secs.is_nan() || secs == 0.0 { 0.0 } else { secs };
    js_number_value(secs * 1000.0)
}

fn conversation_channel(source: &str, user_phone: &str, agent_phone: &str) -> &'static str {
    let src = source.to_lowercase();
    if ["twilio", "sip_trunk", "exotel", "genesys", "avaya", "audiocodes"].contains(&src.as_str()) {
        return "phone";
    }
    if src == "widget" || src.ends_with("_sdk") {
        return "web";
    }
    if !user_phone.is_empty() || !agent_phone.is_empty() { "phone" } else { "web" }
}

fn pick_truthy<'a>(values: &[Option<&'a Value>]) -> Option<&'a Value> {
    values.iter().find(|v| truthy(**v)).copied().flatten()
}

fn map_conversation_summary(c: &Value) -> Value {
    let source = txt_opt(c.get("conversation_initiation_source"), 40);
    let user_phone = txt_opt(c.get("user_phone_number"), 40);
    let agent_phone = txt_opt(c.get("agent_phone_number"), 40);
    let agent_name = {
        let name = txt_opt(c.get("agent_name"), 120);
        if name.is_empty() { AGENT_DEFAULT_NAME.to_string() } else { name }
    };
    let status = {
        let s = txt_opt(c.get("status"), 30);
        if s.is_empty() { "unknown".to_string() } else { s }
    };
    let channel = conversation_channel(&source, &user_phone, &agent_phone);
    json!({
        "id": txt_opt(c.get("conversation_id"), 120),
        "agentId": txt_opt(c.get("agent_id"), 120),
        "agentName": agent_name,
        "createdAt": created_at_ms(c.get("start_time_unix_secs")),
        "duration": clamp_int(c.get("call_duration_secs"), 0, 86400, 0),
        "turns": clamp_int(c.get("message_count"), 0, 500, 0),
        "status": status,
        "successful": allowed_enum(c.get("call_successful"), &["success", "failure", "unknown"]).unwrap_or_else(|| "unknown".to_string()),
        "direction": if c.get("direction").and_then(Value::as_str) == Some("outbound") { "outbound" } else { "inbound" },
        "source": source,
        "channel": channel,
        "userPhoneNumber": user_phone,
        "agentPhoneNumber": agent_phone,
        "summary": txt_opt(c.get("transcript_summary"), 1200),
        "title": txt_opt(c.get("call_summary_title"), 200),
        "language": txt_opt(c.get("main_language"), 20)
    })
}

fn map_conversation_detail(raw: &Value, cfg: &AgentState) -> Value {
    let meta = raw.get("metadata");
    let phone_call = meta.and_then(|m| m.get("phone_call"));
    let analysis = raw.get("analysis");
    let source = txt_opt(meta.and_then(|m| m.get("conversation_initiation_source")), 40);
    let user_phone = txt_opt(
        pick_truthy(&[
            phone_call.and_then(|p| p.get("external_number")),
            phone_call.and_then(|p| p.get("user_phone_number")),
            phone_call.and_then(|p| p.get("from")),
            raw.get("user_phone_number"),
        ]),
        40,
    );
    let agent_phone_picked = pick_truthy(&[
        phone_call.and_then(|p| p.get("called_number")),
        phone_call.and_then(|p| p.get("agent_phone_number")),
        phone_call.and_then(|p| p.get("to")),
        raw.get("agent_phone_number"),
    ]);
    let agent_phone = match agent_phone_picked {
        Some(v) => txt_opt(Some(v), 40),
        None => text(&cfg.phone_number, 40),
    };
    let mut transcript: Vec<Value> = Vec::new();
    if let Some(Value::Array(items)) = raw.get("transcript") {
        for item in items.iter().take(200) {
            let role = match item.get("role").and_then(Value::as_str) {
                Some("agent") => "agent",
                _ => "caller",
            };
            let body_value = pick_truthy(&[item.get("message"), item.get("original_message")]);
            let body = body_value.map(|v| txt_opt(Some(v), 4000)).unwrap_or_default();
            if !body.is_empty() {
                transcript.push(json!({ "role": role, "text": body }));
            }
        }
    }
    let agent_name = {
        let name = txt_opt(raw.get("agent_name"), 120);
        if name.is_empty() { AGENT_DEFAULT_NAME.to_string() } else { name }
    };
    let status = {
        let s = txt_opt(raw.get("status"), 30);
        if s.is_empty() { "unknown".to_string() } else { s }
    };
    let outbound = meta.and_then(|m| m.get("direction")).and_then(Value::as_str) == Some("outbound")
        || phone_call.and_then(|p| p.get("direction")).and_then(Value::as_str) == Some("outbound");
    let summary = txt_opt(
        pick_truthy(&[analysis.and_then(|a| a.get("transcript_summary")), raw.get("transcript_summary")]),
        1200,
    );
    let title = txt_opt(
        pick_truthy(&[analysis.and_then(|a| a.get("call_summary_title")), raw.get("call_summary_title")]),
        200,
    );
    let channel = conversation_channel(&source, &user_phone, &agent_phone);
    json!({
        "id": txt_opt(raw.get("conversation_id"), 120),
        "agentId": txt_opt(raw.get("agent_id"), 120),
        "agentName": agent_name,
        "createdAt": created_at_ms(meta.and_then(|m| m.get("start_time_unix_secs"))),
        "duration": clamp_int(meta.and_then(|m| m.get("call_duration_secs")), 0, 86400, 0),
        "turns": transcript.len(),
        "status": status,
        "successful": allowed_enum(analysis.and_then(|a| a.get("call_successful")), &["success", "failure", "unknown"]).unwrap_or_else(|| "unknown".to_string()),
        "direction": if outbound { "outbound" } else { "inbound" },
        "source": source,
        "channel": channel,
        "userPhoneNumber": user_phone,
        "agentPhoneNumber": agent_phone,
        "summary": summary,
        "title": title,
        "language": txt_opt(meta.and_then(|m| m.get("main_language")), 20),
        "transcript": transcript
    })
}

fn conversation_id_valid(id: &str) -> bool {
    let len = id.chars().count();
    len >= 6 && len <= 120 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn clamp_limit(raw: Option<&str>) -> i64 {
    let number = match raw {
        None => 0.0,
        Some(value) => parse_js_number(value),
    };
    let rounded = js_round(number);
    if !rounded.is_finite() {
        return 30;
    }
    rounded.min(50.0).max(1.0) as i64
}

async fn agent_calls_list(state: &AppState, uri: &Uri) -> Response {
    let raw = load_raw(state);
    let cfg = agent_state(&raw);
    if !cfg.has_key {
        return json_status(
            StatusCode::BAD_REQUEST,
            json!({ "error": "Falta configurar el modelo de voz IA en el servidor del CRM.", "code": "missing_key" }),
        );
    }
    if !cfg.has_agent {
        return json_status(
            StatusCode::BAD_REQUEST,
            json!({ "error": "Falta configurar el agente de llamadas reales en el servidor del CRM.", "code": "missing_agent" }),
        );
    }
    let limit_param = query_param(uri, "limit");
    let limit = clamp_limit(limit_param.as_deref());
    let api_path = format!(
        "/v1/convai/conversations?agent_id={}&page_size={}&summary_mode=include",
        encode_form_component(&cfg.agent_id),
        limit
    );
    match eleven_json(state, "GET", &api_path, None, 60000).await {
        Ok(data) => {
            let mut items = Vec::new();
            if let Some(conversations) = data.get("conversations").and_then(Value::as_array) {
                for c in conversations {
                    let item = map_conversation_summary(c);
                    let valid = item.get("id").and_then(Value::as_str).map(conversation_id_valid).unwrap_or(false);
                    if valid {
                        items.push(item);
                    }
                }
            }
            let has_more = truthy(data.get("has_more"));
            let next_cursor = match data.get("next_cursor") {
                Some(v) if truthy(Some(v)) => v.clone(),
                _ => Value::Null,
            };
            json_status(
                StatusCode::OK,
                json!({
                    "ok": true,
                    "items": items,
                    "telephony": telephony_public(&cfg),
                    "hasMore": has_more,
                    "nextCursor": next_cursor
                }),
            )
        }
        Err(err) => agent_error_response(err, "No se pudieron cargar las llamadas reales."),
    }
}

async fn agent_call_detail(state: &AppState, conversation_id: &str) -> Response {
    if !conversation_id_valid(conversation_id) {
        return error_response(StatusCode::BAD_REQUEST, "Identificador de llamada inválido");
    }
    let raw = load_raw(state);
    let cfg = agent_state(&raw);
    if !cfg.has_key {
        return error_response(StatusCode::BAD_REQUEST, "Falta configurar el modelo de voz IA en el servidor del CRM.");
    }
    if !cfg.has_agent {
        return error_response(StatusCode::BAD_REQUEST, "Falta configurar el agente de llamadas reales en el servidor del CRM.");
    }
    let api_path = format!("/v1/convai/conversations/{}", encode_uri_component(conversation_id));
    match eleven_json(state, "GET", &api_path, None, 60000).await {
        Ok(data) => {
            if truthy(data.get("agent_id")) && !cfg.agent_id.is_empty() {
                let same = matches!(data.get("agent_id"), Some(Value::String(s)) if s == &cfg.agent_id);
                if !same {
                    return error_response(StatusCode::NOT_FOUND, "La llamada no pertenece al agente configurado en el CRM");
                }
            }
            json_status(
                StatusCode::OK,
                json!({ "ok": true, "call": map_conversation_detail(&data, &cfg), "telephony": telephony_public(&cfg) }),
            )
        }
        Err(err) => agent_error_response(err, "No se pudo cargar la transcripción de la llamada."),
    }
}

async fn agent_call_delete(state: &AppState, user: &PublicUser, conversation_id: &str) -> Response {
    if !can_configure(user) {
        return error_response(StatusCode::FORBIDDEN, "No tienes permiso para eliminar llamadas desde el demo");
    }
    if !conversation_id_valid(conversation_id) {
        return error_response(StatusCode::BAD_REQUEST, "Identificador de llamada inválido");
    }
    let raw = load_raw(state);
    let cfg = agent_state(&raw);
    if !cfg.has_key {
        return error_response(StatusCode::BAD_REQUEST, "Falta configurar el modelo de voz IA en el servidor del CRM.");
    }
    if !cfg.has_agent {
        return error_response(StatusCode::BAD_REQUEST, "Falta configurar el agente de llamadas reales en el servidor del CRM.");
    }
    let api_path = format!("/v1/convai/conversations/{}", encode_uri_component(conversation_id));
    match eleven_json(state, "GET", &api_path, None, 60000).await {
        Ok(data) => {
            if truthy(data.get("agent_id")) && !cfg.agent_id.is_empty() {
                let same = matches!(data.get("agent_id"), Some(Value::String(s)) if s == &cfg.agent_id);
                if !same {
                    return error_response(StatusCode::NOT_FOUND, "La llamada no pertenece al agente configurado en el CRM");
                }
            }
        }
        Err(err) => return agent_error_response(err, "No se pudo verificar la llamada antes de eliminarla."),
    }
    match eleven_json(state, "DELETE", &api_path, None, 60000).await {
        Ok(_) => json_status(
            StatusCode::OK,
            json!({ "ok": true, "eliminada": conversation_id, "deletedId": conversation_id }),
        ),
        Err(err) => agent_error_response(err, "No se pudo eliminar la llamada."),
    }
}

fn normalize_dial_number(value: Option<&Value>) -> String {
    if !truthy(value) {
        return String::new();
    }
    let raw = js_string(value.unwrap());
    let trimmed = raw.trim();
    let s: String = trimmed.chars().filter(|c| !(c.is_whitespace() || matches!(c, '(' | ')' | '.' | '-'))).collect();
    if s.is_empty() || s.chars().any(|c| !(c.is_ascii_digit() || c == '+')) {
        return String::new();
    }
    let candidate = if let Some(rest) = s.strip_prefix("00") {
        format!("+{rest}")
    } else if !s.starts_with('+') {
        format!("+{s}")
    } else {
        s
    };
    let Some(rest) = candidate.strip_prefix('+') else { return String::new() };
    let chars: Vec<char> = rest.chars().collect();
    if chars.len() < 7 || chars.len() > 15 || !matches!(chars[0], '1'..='9') || !chars.iter().all(|c| c.is_ascii_digit()) {
        return String::new();
    }
    candidate
}

fn remove_outbound(state: &AppState, actor_id: &str) {
    if let Ok(mut map) = state.demos.outbound.lock() {
        map.remove(actor_id);
    }
}

async fn agent_outbound_call(state: &AppState, user: &PublicUser, body: Body) -> Response {
    if !can_configure(user) {
        return error_response(StatusCode::FORBIDDEN, "No tienes permiso para lanzar llamadas desde el demo");
    }
    let raw_cfg = load_raw(state);
    let cfg = agent_state(&raw_cfg);
    if !cfg.has_key {
        return error_response(StatusCode::BAD_REQUEST, "Falta configurar el modelo de voz IA en el servidor del CRM.");
    }
    if !cfg.has_agent || cfg.phone_number_id.is_empty() {
        return error_response(StatusCode::BAD_REQUEST, "Falta configurar el agente y el número de prueba en el servidor del CRM.");
    }
    let bytes = match read_raw(body, 8 * 1024).await {
        Ok(b) => b,
        Err(resp) => return resp,
    };
    let raw_text = String::from_utf8_lossy(&bytes);
    let source_text = if raw_text.is_empty() { "{}" } else { raw_text.as_ref() };
    let parsed: Value = match serde_json::from_str(source_text) {
        Ok(v) => v,
        Err(_) => return error_response(StatusCode::BAD_REQUEST, "JSON inválido"),
    };
    let payload = if parsed.is_null() { json!({}) } else { parsed };
    let to_value = match payload.get("toNumber") {
        Some(v) => Some(v),
        None => payload.get("phoneNumber"),
    };
    let to_number = normalize_dial_number(to_value);
    if to_number.is_empty() {
        return error_response(StatusCode::BAD_REQUEST, "Escribe un número destino válido en formato internacional. Ejemplo: +573001234567.");
    }
    if !cfg.phone_number.is_empty() {
        let normalized_cfg = normalize_dial_number(Some(&Value::String(cfg.phone_number.clone())));
        if to_number == normalized_cfg {
            return error_response(StatusCode::BAD_REQUEST, "El número destino no puede ser el mismo número de prueba.");
        }
    }
    let actor_id = if !user.id.is_empty() {
        user.id.clone()
    } else if !user.usuario.is_empty() {
        user.usuario.clone()
    } else {
        "demo".to_string()
    };
    let now = now_millis();
    {
        let mut map = state.demos.outbound.lock().unwrap_or_else(|e| e.into_inner());
        let last = map.get(&actor_id).copied().unwrap_or(0);
        if now - last < OUTBOUND_COOLDOWN_MS {
            let wait = ((OUTBOUND_COOLDOWN_MS - (now - last)) as f64 / 1000.0).ceil() as i64;
            let suffix = if wait == 1 { "" } else { "s" };
            return error_response(
                StatusCode::TOO_MANY_REQUESTS,
                format!("Espera {wait} segundo{suffix} antes de lanzar otra llamada."),
            );
        }
        map.insert(actor_id.clone(), now);
    }
    let call_body = json!({
        "agent_id": cfg.agent_id,
        "agent_phone_number_id": cfg.phone_number_id,
        "to_number": to_number,
        "telephony_call_config": { "ringing_timeout_secs": 45 }
    });
    match eleven_json(state, "POST", "/v1/convai/twilio/outbound-call", Some(call_body), 30000).await {
        Ok(data) => {
            if matches!(data.get("success"), Some(Value::Bool(false))) {
                remove_outbound(state, &actor_id);
                let message = match data.get("message") {
                    Some(v) if truthy(Some(v)) => js_string(v),
                    _ => "El modelo de voz IA no pudo iniciar la llamada".to_string(),
                };
                return json_status(StatusCode::BAD_GATEWAY, json!({ "error": message, "detail": message }));
            }
            let _ = state.db.with_conn(|conn| {
                log_audit(conn, Some(user), "llamar", "demo_vozia", "vozia", "llamada saliente de prueba lanzada");
                Ok(())
            });
            let message = match data.get("message") {
                Some(v) if truthy(Some(v)) => v.clone(),
                _ => json!("Llamada iniciada"),
            };
            json_status(
                StatusCode::OK,
                json!({
                    "ok": true,
                    "success": true,
                    "message": message,
                    "conversationId": txt_opt(data.get("conversation_id"), 120),
                    "callSid": txt_opt(data.get("callSid"), 120),
                    "toNumber": to_number,
                    "fromNumber": cfg.phone_number,
                    "telephony": telephony_public(&cfg)
                }),
            )
        }
        Err(err) => {
            remove_outbound(state, &actor_id);
            agent_error_response(err, "No se pudo iniciar la llamada de prueba.")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg_prueba() -> AgentState {
        AgentState {
            has_key: true,
            has_agent: true,
            has_phone: true,
            configured: true,
            agent_id: "agent_demo123".to_string(),
            phone_number: "+573009998877".to_string(),
            phone_number_id: "phone_id_12345".to_string(),
            voice_name: "Sofía Demo".to_string(),
        }
    }

    #[test]
    fn mask_key_coincide_con_formato_publico() {
        assert_eq!(mask_key(""), "");
        assert_eq!(mask_key("shortkey12"), "••••12");
        assert_eq!(mask_key("sk-vozia-demo-key-1234567890"), "sk-…7890");
        assert_eq!(mask_key("123456789012"), "••••12");
        assert_eq!(mask_key("1234567890123"), "123…0123");
    }

    #[test]
    fn output_format_solo_acepta_formato_mp3_permitido() {
        assert_eq!(safe_output_format(None), "mp3_44100_128");
        assert_eq!(safe_output_format(Some(String::new())), "mp3_44100_128");
        assert_eq!(safe_output_format(Some("mp3_22_00032".into())), "mp3_22_00032");
        assert_eq!(safe_output_format(Some("wav_44100_128".into())), "mp3_44100_128");
        assert_eq!(safe_output_format(Some("mp3_44100_1280".into())), "mp3_44100_128");
        assert_eq!(safe_output_format(Some("mp3_44a00_128".into())), "mp3_44100_128");
    }

    #[test]
    fn telefono_saliente_normaliza_y_rechaza_formato_invalido() {
        assert_eq!(normalize_dial_number(Some(&json!("+57 (300) 123-4567"))), "+573001234567");
        assert_eq!(normalize_dial_number(Some(&json!("0057 300.123.4567"))), "+573001234567");
        assert_eq!(normalize_dial_number(Some(&json!("573001234567"))), "+573001234567");
        assert_eq!(normalize_dial_number(Some(&json!(573001234567i64))), "+573001234567");
        assert_eq!(normalize_dial_number(Some(&json!("+123"))), "");
        assert_eq!(normalize_dial_number(Some(&json!("+073001234567"))), "");
        assert_eq!(normalize_dial_number(Some(&json!("++573001234567"))), "");
        assert_eq!(normalize_dial_number(Some(&json!("abc"))), "");
        assert_eq!(normalize_dial_number(Some(&json!(true))), "");
        assert_eq!(normalize_dial_number(Some(&Value::Null)), "");
        assert_eq!(normalize_dial_number(None), "");
    }

    #[test]
    fn limite_de_llamadas_replica_conversion_y_redondeo_js() {
        assert_eq!(clamp_limit(None), 1);
        assert_eq!(clamp_limit(Some("")), 1);
        assert_eq!(clamp_limit(Some("2.5")), 3);
        assert_eq!(clamp_limit(Some("0")), 1);
        assert_eq!(clamp_limit(Some("-3")), 1);
        assert_eq!(clamp_limit(Some("51")), 50);
        assert_eq!(clamp_limit(Some("abc")), 30);
        assert_eq!(clamp_limit(Some("Infinity")), 30);
        assert_eq!(clamp_int(Some(&json!(150.4)), -100, 100, 0), 100);
        assert_eq!(clamp_int(Some(&json!(-5.5)), -100, 100, 0), -5);
        assert_eq!(clamp_int(Some(&json!("12.5")), 0, 100, 0), 13);
        assert_eq!(clamp_int(None, 0, 100, 7), 7);
        assert_eq!(clamp_int(Some(&json!(null)), 0, 100, 7), 0);
    }

    #[test]
    fn analisis_sanea_alias_defaults_y_limites() {
        let raw = json!({
            "resumen": "  Resumen  ",
            "sentimiento": "raro",
            "sentimiento_score": 150,
            "interes": "42.6",
            "urgencia": "alta",
            "temas": ["uno", null, "  ", 123, "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "once"],
            "datos_persona": { "nombre": "Alias", "nombre_completo": "  Ana  ", "estrato": "2", "telefonos": "+57111", "documento_cedula": "CC9" },
            "perfil_persona": "  Perfil alias  ",
            "datos_a_tener_en_cuenta": ["A", null, " "],
            "datos_faltantes": ["B"],
            "datos_no_mencionados": ["ignorado"]
        });
        let out = sanitize_analysis(Some(&raw));
        assert_eq!(out["resumen"], "Resumen");
        assert_eq!(out["sentimiento"], "neutro");
        assert_eq!(out["sentimiento_score"], 100);
        assert_eq!(out["interes"], 43);
        assert_eq!(out["urgencia"], "alta");
        assert_eq!(out["temas"], json!(["uno", "123", "dos", "tres", "cuatro", "cinco", "seis", "siete"]));
        assert_eq!(out["datos_persona"]["nombre_completo"], "Ana");
        assert_eq!(out["datos_persona"]["estrato_socioeconomico"], "2");
        assert_eq!(out["datos_persona"]["telefono"], "+57111");
        assert_eq!(out["datos_persona"]["cedula"], "CC9");
        assert_eq!(out["analisis_persona"], "Perfil alias");
        assert_eq!(out["datos_a_tener_en_cuenta"], json!(["A"]));
        assert_eq!(out["datos_faltantes"], json!(["B"]));
        assert_eq!(out["presupuesto"], "");
    }

    #[test]
    fn detalle_conversacion_mapea_telefono_transcripcion_y_analisis() {
        let raw = json!({
            "conversation_id": "conv_valid_001",
            "agent_id": "agent_demo123",
            "agent_name": "",
            "status": "done",
            "transcript": [
                { "role": "agent", "message": "  Hola  ", "original_message": "otro" },
                { "role": "user", "message": "", "original_message": "Buenas tardes" },
                { "role": "user", "message": 0, "original_message": "cero" },
                { "role": "agent", "message": 123 },
                null,
                { "role": "user", "message": "x".repeat(5000) }
            ],
            "metadata": {
                "conversation_initiation_source": "Twilio",
                "start_time_unix_secs": "1730000300.5",
                "call_duration_secs": 65.5,
                "direction": "inbound",
                "main_language": "es-CO",
                "phone_call": { "external_number": "+573001234567", "called_number": "+573009876543", "direction": "outbound" }
            },
            "analysis": { "call_successful": "success", "transcript_summary": "", "call_summary_title": "Titulo analisis" },
            "transcript_summary": "Resumen raiz",
            "call_summary_title": "Titulo raiz"
        });
        let out = map_conversation_detail(&raw, &cfg_prueba());
        assert_eq!(out["id"], "conv_valid_001");
        assert_eq!(out["agentName"], "Sofía");
        assert_eq!(out["createdAt"].as_f64(), Some(1730000300500.0));
        assert_eq!(out["duration"], 66);
        assert_eq!(out["turns"], 5);
        assert_eq!(out["status"], "done");
        assert_eq!(out["successful"], "success");
        assert_eq!(out["direction"], "outbound");
        assert_eq!(out["source"], "Twilio");
        assert_eq!(out["channel"], "phone");
        assert_eq!(out["userPhoneNumber"], "+573001234567");
        assert_eq!(out["agentPhoneNumber"], "+573009876543");
        assert_eq!(out["summary"], "Resumen raiz");
        assert_eq!(out["title"], "Titulo analisis");
        assert_eq!(out["language"], "es-CO");
        let transcript = out["transcript"].as_array().unwrap();
        assert_eq!(transcript[0], json!({ "role": "agent", "text": "Hola" }));
        assert_eq!(transcript[1], json!({ "role": "caller", "text": "Buenas tardes" }));
        assert_eq!(transcript[2], json!({ "role": "caller", "text": "cero" }));
        assert_eq!(transcript[3], json!({ "role": "agent", "text": "123" }));
        assert_eq!(transcript[4]["text"].as_str().unwrap().chars().count(), 4000);
    }

    #[test]
    fn canal_conversacion_clasifica_fuentes_y_telefonos() {
        assert_eq!(conversation_channel("TWILIO", "", ""), "phone");
        assert_eq!(conversation_channel("widget", "+571", ""), "web");
        assert_eq!(conversation_channel("react_sdk", "+571", "+572"), "web");
        assert_eq!(conversation_channel("otra", "+571", ""), "phone");
        assert_eq!(conversation_channel("otra", "", "+572"), "phone");
        assert_eq!(conversation_channel("otra", "", ""), "web");
    }

    struct TempDbGuard(std::path::PathBuf);

    impl Drop for TempDbGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
            let _ = std::fs::remove_file(format!("{}-wal", self.0.display()));
            let _ = std::fs::remove_file(format!("{}-shm", self.0.display()));
        }
    }

    fn isolated_state() -> (TempDbGuard, AppState) {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let db_path = std::env::temp_dir().join(format!("fundaserinco-vozia-delete-{}-{nanos}.db", std::process::id()));
        let guard = TempDbGuard(db_path.clone());
        let db = std::sync::Arc::new(crate::db::Db::open(&db_path).expect("base de datos de prueba"));
        db.with_conn(|conn| {
            conn.execute_batch(
                "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);\
                 INSERT INTO settings(key, value) VALUES ('vozia_elevenlabs_key', 'sk-test-delete-key-12345');\
                 INSERT INTO settings(key, value) VALUES ('vozia_agents_agent_id', 'agent_demo123');",
            )
        })
        .expect("ajustes de prueba");
        let root = db_path.parent().map(std::path::Path::to_path_buf).unwrap_or_else(std::env::temp_dir);
        let config = crate::config::Config {
            host: "127.0.0.1".to_string(),
            port: 0,
            db_path,
            files_dir: root.join("files"),
            root_dir: root,
            auth_secret: "test-secret".to_string(),
            auth_ttl_hours: 12,
            serve_static: false,
        };
        let state = AppState {
            config: std::sync::Arc::new(config),
            db,
            auth: std::sync::Arc::new(crate::auth::Auth::new("test-secret", 12)),
            demos: std::sync::Arc::new(DemosState::new()),
        };
        (guard, state)
    }

    fn public_user(edit: bool) -> PublicUser {
        let mut permisos = Map::new();
        permisos.insert("demos".to_string(), Value::Bool(true));
        if edit {
            permisos.insert("edit".to_string(), Value::Bool(true));
        }
        PublicUser {
            id: "user-test".to_string(),
            usuario: "tester".to_string(),
            nombre: "Tester".to_string(),
            email: "tester@example.com".to_string(),
            rol: "admin".to_string(),
            rol_label: "Administrador".to_string(),
            is_super: false,
            invitado: false,
            reunion_id: String::new(),
            acceso_hasta: String::new(),
            acceso_vencido: false,
            activo: true,
            permisos,
            debe_cambiar: false,
            temporal: false,
            tema: json!({}),
            creado: String::new(),
            actualizado: String::new(),
            ultimo_acceso: String::new(),
            avatar: String::new(),
        }
    }

    struct MockEleven {
        base: String,
        handle: Option<std::thread::JoinHandle<Vec<(String, String)>>>,
    }

    impl MockEleven {
        fn start(responses: Vec<(u16, &'static str)>) -> Self {
            use std::io::{Read, Write};
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("mock upstream");
            listener.set_nonblocking(true).expect("listener no bloqueante");
            let port = listener.local_addr().expect("dirección mock").port();
            let handle = std::thread::spawn(move || {
                let deadline = std::time::Instant::now() + Duration::from_secs(5);
                let mut seen = Vec::new();
                let mut index = 0;
                while index < responses.len() && std::time::Instant::now() < deadline {
                    match listener.accept() {
                        Ok((mut stream, _)) => {
                            let _ = stream.set_nonblocking(false);
                            let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                            let mut raw = Vec::new();
                            let mut buf = [0u8; 2048];
                            loop {
                                match stream.read(&mut buf) {
                                    Ok(0) => break,
                                    Ok(n) => {
                                        raw.extend_from_slice(&buf[..n]);
                                        if raw.windows(4).any(|w| w == b"\r\n\r\n") {
                                            break;
                                        }
                                    }
                                    Err(_) => break,
                                }
                            }
                            let text = String::from_utf8_lossy(&raw);
                            let first = text.lines().next().unwrap_or("");
                            let mut parts = first.split_whitespace();
                            let method = parts.next().unwrap_or("").to_string();
                            let path = parts.next().unwrap_or("").to_string();
                            seen.push((method, path));
                            let (status, body) = responses[index];
                            index += 1;
                            let bytes = body.as_bytes();
                            let _ = write!(
                                stream,
                                "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                                bytes.len()
                            );
                            let _ = stream.write_all(bytes);
                            let _ = stream.flush();
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(5));
                        }
                        Err(_) => break,
                    }
                }
                seen
            });
            Self { base: format!("http://127.0.0.1:{port}"), handle: Some(handle) }
        }

        fn finish(mut self) -> Vec<(String, String)> {
            self.handle.take().map(|handle| handle.join().unwrap_or_default()).unwrap_or_default()
        }
    }

    async fn delete_call(state: &AppState, user: &PublicUser, id: &str) -> (StatusCode, Value) {
        let uri: Uri = format!("/api/demos/vozia/agents/calls/{id}").parse().expect("uri de prueba");
        let response = handle(state, user, &Method::DELETE, &uri, &HeaderMap::new(), Body::empty()).await;
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), 1024 * 1024).await.expect("cuerpo de respuesta");
        let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, body)
    }

    #[tokio::test]
    async fn eliminar_llamada_verifica_agente_y_usa_delete_en_elevenlabs() {
        let (_guard, state) = isolated_state();
        let admin = public_user(true);
        let detail = r#"{"conversation_id":"conv_abc123","agent_id":"agent_demo123"}"#;

        let mock = MockEleven::start(vec![(200, detail), (200, "{}")]);
        unsafe { std::env::set_var("VOZIA_ELEVENLABS_BASE", &mock.base); }
        let (status, body) = delete_call(&state, &admin, "conv_abc123").await;
        assert_eq!(status, StatusCode::OK, "respuesta inesperada: {body}");
        assert_eq!(body["ok"], true);
        assert_eq!(body["eliminada"], "conv_abc123");
        let expected = vec![
            ("GET".to_string(), "/v1/convai/conversations/conv_abc123".to_string()),
            ("DELETE".to_string(), "/v1/convai/conversations/conv_abc123".to_string()),
        ];
        assert_eq!(mock.finish(), expected);

        let mock = MockEleven::start(vec![(200, r#"{"conversation_id":"conv_ajeno123","agent_id":"agent_otro999"}"#)]);
        unsafe { std::env::set_var("VOZIA_ELEVENLABS_BASE", &mock.base); }
        let (status, _) = delete_call(&state, &admin, "conv_ajeno123").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(mock.finish(), vec![("GET".to_string(), "/v1/convai/conversations/conv_ajeno123".to_string())]);

        let mock = MockEleven::start(vec![(200, detail), (403, r#"{"detail":"missing permission"}"#)]);
        unsafe { std::env::set_var("VOZIA_ELEVENLABS_BASE", &mock.base); }
        let (status, body) = delete_call(&state, &admin, "conv_abc123").await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        assert_eq!(body["error"], "missing permission");
        assert_eq!(mock.finish().len(), 2);

        let viewer = public_user(false);
        let (status, _) = delete_call(&state, &viewer, "conv_abc123").await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        let (status, _) = delete_call(&state, &admin, "bad").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        unsafe { std::env::remove_var("VOZIA_ELEVENLABS_BASE"); }
    }

    #[test]
    fn validaciones_de_agente_configurable() {
        assert!(valid_agent_id("agent_demo123"));
        assert!(!valid_agent_id("agent_abc"));
        assert!(!valid_agent_id("agente_demo123"));
        assert!(valid_phone("+573009998877"));
        assert!(!valid_phone("+573001"));
        assert!(!valid_phone("+073001234567"));
        assert!(ascii_token("phone_id_12345", 6, 120));
        assert!(!ascii_token("phone.id.123", 6, 120));
        assert!(valid_voice_name("Sofía Demo"));
        assert!(!valid_voice_name("Sofía\u{0001}Demo"));
        assert!(!valid_voice_name(&"x".repeat(81)));
    }
}
