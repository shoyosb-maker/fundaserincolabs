use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::StatusCode;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{Datelike, Local, NaiveDate, NaiveDateTime, NaiveTime, SecondsFormat, TimeZone, Utc};
use hmac::{Hmac, Mac};
use rand::Rng;
use rusqlite::{Connection, OptionalExtension, params_from_iter};
use serde_json::{Value, json};
use sha2::Sha256;

use crate::accounts::{RowMap, map_num, map_str, row_to_map, visible_accounts};
use crate::audit::log_audit;
use crate::auth::hash_password;
use crate::error::{AppError, AppResult};
use crate::portfolio::{assigned_account_ids, only_own_portfolio};
use crate::settings::{now_iso, raw_settings};
use crate::state::AppState;
use crate::users::{ALL_KEYS, PublicUser, acceso_vencido, can_access_all, can_access_any, find_by_id, has_perm, role_label, to_public, user_from_row};
use crate::util::{base36, num_value, p_str, strip_accents, text};

const MEETING_TIPOS: [&str; 5] = ["reunion", "llamada", "visita", "demo", "seguimiento"];
const MEETING_PROVEEDORES: [&str; 6] = ["meet", "teams", "zoom", "telefono", "presencial", "otro"];
const MEETING_ESTADOS: [&str; 3] = ["programada", "realizada", "cancelada"];

fn forbidden(message: &str) -> AppError {
    AppError { status: StatusCode::FORBIDDEN, message: message.to_string() }
}

fn js_value_string(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => String::new(),
    }
}

fn first_truthy_string(payload: &Value, keys: &[&str]) -> String {
    for key in keys {
        match payload.get(*key) {
            None | Some(Value::Null) => continue,
            Some(Value::Bool(false)) => continue,
            Some(Value::Number(n)) if n.as_f64().unwrap_or(0.0) == 0.0 => continue,
            Some(Value::String(s)) if s.is_empty() => continue,
            Some(value) => return js_value_string(Some(value)),
        }
    }
    String::new()
}

fn today_local_iso() -> String {
    let now = Local::now();
    format!("{:04}-{:02}-{:02}", now.year(), now.month(), now.day())
}

pub(crate) fn fecha_iso_valida(value: &str) -> String {
    let f = value.trim();
    let bytes = f.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return String::new();
    }
    if !bytes.iter().enumerate().all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit()) {
        return String::new();
    }
    let year: i32 = f[0..4].parse().unwrap_or(0);
    let month: u32 = f[5..7].parse().unwrap_or(0);
    let day: u32 = f[8..10].parse().unwrap_or(0);
    if NaiveDate::from_ymd_opt(year, month, day).is_some() {
        f.to_string()
    } else {
        String::new()
    }
}

fn hora_valida(value: &str) -> String {
    let s = value.trim();
    let Some((h, m)) = s.split_once(':') else { return String::new() };
    if h.is_empty() || h.len() > 2 || m.len() != 2 || !h.chars().all(|c| c.is_ascii_digit()) || !m.chars().all(|c| c.is_ascii_digit()) {
        return String::new();
    }
    let hour: u32 = h.parse().unwrap_or(99);
    let minute: u32 = m.parse().unwrap_or(99);
    if hour > 23 || minute > 59 {
        return String::new();
    }
    format!("{hour:02}:{minute:02}")
}

fn fin_de_reunion(hora: &str, duracion: f64) -> String {
    let mut parts = hora.split(':');
    let hour: i64 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let minute: i64 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let dur = if duracion.is_finite() { duracion } else { 0.0 };
    let total = ((hour * 60 + minute) as f64 + dur).rem_euclid(24.0 * 60.0) as i64 % (24 * 60);
    format!("{:02}:{:02}", total / 60, total % 60)
}

fn asistentes_de(raw: &str) -> Vec<Value> {
    let Ok(parsed) = serde_json::from_str::<Value>(raw) else { return Vec::new() };
    let Some(list) = parsed.as_array() else { return Vec::new() };
    list.iter()
        .filter(|item| {
            let Some(obj) = item.as_object() else { return false };
            let id_ok = obj.get("id").map(|v| matches!(v, Value::String(s) if !s.is_empty()) || matches!(v, Value::Number(_))).unwrap_or(false);
            let email_ok = obj.get("email").map(|v| matches!(v, Value::String(s) if !s.is_empty())).unwrap_or(false);
            id_ok || email_ok
        })
        .cloned()
        .collect()
}

struct Asistente {
    tipo: String,
    id: String,
    nombre: String,
    email: String,
}

fn asistentes_json(list: &[Asistente]) -> String {
    let items: Vec<String> = list
        .iter()
        .map(|a| {
            format!(
                "{{\"tipo\":{},\"id\":{},\"nombre\":{},\"email\":{}}}",
                serde_json::to_string(&a.tipo).unwrap_or_else(|_| "\"\"".into()),
                serde_json::to_string(&a.id).unwrap_or_else(|_| "\"\"".into()),
                serde_json::to_string(&a.nombre).unwrap_or_else(|_| "\"\"".into()),
                serde_json::to_string(&a.email).unwrap_or_else(|_| "\"\"".into()),
            )
        })
        .collect();
    format!("[{}]", items.join(","))
}

fn email_simple_valido(email: &str) -> bool {
    if email.is_empty() || email.chars().any(|c| c.is_whitespace()) {
        return false;
    }
    let mut parts = email.split('@');
    let Some(local) = parts.next() else { return false };
    let Some(domain) = parts.next() else { return false };
    if parts.next().is_some() || local.is_empty() {
        return false;
    }
    let Some((host, tld)) = domain.rsplit_once('.') else { return false };
    !host.is_empty() && !tld.is_empty()
}

fn normalizar_asistentes(conn: &Connection, lista: Option<&Value>) -> AppResult<Vec<Asistente>> {
    let Some(items) = lista.and_then(Value::as_array) else { return Ok(Vec::new()) };
    let mut salida: Vec<Asistente> = Vec::new();
    let mut vistos: HashSet<String> = HashSet::new();
    for bruto in items {
        let obj = match bruto {
            Value::String(s) => {
                if s.contains('@') {
                    json!({ "email": s })
                } else {
                    json!({ "id": s })
                }
            }
            Value::Object(_) => bruto.clone(),
            _ => json!({}),
        };
        let id = text(&js_value_string(obj.get("id")), 0);
        if !id.is_empty() {
            let key = format!("u:{id}");
            if vistos.contains(&key) {
                continue;
            }
            let row: Option<(String, String, String)> = conn
                .query_row("SELECT id, COALESCE(nombre,''), COALESCE(email,'') FROM users WHERE id = ?", [&id], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })
                .optional()?;
            let Some((uid, nombre, email)) = row else { continue };
            vistos.insert(key);
            salida.push(Asistente { tipo: "usuario".into(), id: uid, nombre, email });
            continue;
        }
        let email_raw = js_value_string(obj.get("email")).trim().to_lowercase();
        let email: String = email_raw.chars().take(160).collect();
        if email.is_empty() || !email_simple_valido(&email) {
            continue;
        }
        let key = format!("e:{email}");
        if vistos.contains(&key) {
            continue;
        }
        vistos.insert(key);
        let nombre: String = js_value_string(obj.get("nombre")).trim().chars().take(80).collect();
        salida.push(Asistente { tipo: "externo".into(), id: String::new(), nombre, email });
    }
    salida.truncate(40);
    Ok(salida)
}

fn ver_toda_la_agenda(actor: Option<&PublicUser>) -> bool {
    let Some(actor) = actor else { return false };
    if actor.is_super {
        return true;
    }
    has_perm(actor, "assign")
}

pub(crate) fn puede_eliminar(actor: Option<&PublicUser>, row: &RowMap, seccion: &str) -> bool {
    let Some(actor) = actor else { return false };
    if actor.is_super {
        return true;
    }
    if map_str(row, "creado_por_id") == actor.id {
        return true;
    }
    can_access_all(actor, &[seccion, "delete"])
}

fn equipo_agenda(conn: &Connection) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare(
        "SELECT id, COALESCE(nombre,''), COALESCE(email,'') FROM users WHERE activo = 1 AND rol <> 'invitado' ORDER BY nombre COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?;
    Ok(rows
        .filter_map(Result::ok)
        .map(|(id, nombre, email)| json!({ "id": id, "nombre": nombre, "email": email }))
        .collect())
}

fn meeting_public(row: &RowMap, actor: Option<&PublicUser>) -> Value {
    let asistentes = asistentes_de(&map_str(row, "asistentes"));
    let duracion_raw = map_num(row, "duracion");
    let duracion = if duracion_raw == 0.0 { 30.0 } else { duracion_raw };
    let yo_id = actor.map(|a| a.id.clone()).unwrap_or_default();
    let creado_por_id = map_str(row, "creado_por_id");
    let mia = !yo_id.is_empty()
        && (creado_por_id == yo_id
            || asistentes.iter().any(|a| a.get("id").and_then(Value::as_str).map(|v| v == yo_id).unwrap_or(false)));
    json!({
        "id": map_str(row, "id"),
        "titulo": map_str(row, "titulo"),
        "tipo": map_str(row, "tipo"),
        "cuentaId": map_str(row, "account_id"),
        "cuenta": map_str(row, "cuenta"),
        "fecha": map_str(row, "fecha"),
        "hora": map_str(row, "hora"),
        "duracion": duracion,
        "fin": fin_de_reunion(&map_str(row, "hora"), duracion),
        "proveedor": map_str(row, "proveedor"),
        "enlace": map_str(row, "enlace"),
        "descripcion": map_str(row, "descripcion"),
        "asistentes": asistentes,
        "estado": if map_str(row, "estado").is_empty() { "programada".to_string() } else { map_str(row, "estado") },
        "salaEstado": map_str(row, "sala_estado"),
        "salaAbierta": map_str(row, "sala_abierta"),
        "salaCerrada": map_str(row, "sala_cerrada"),
        "salaPor": map_str(row, "sala_por"),
        "creadoPor": map_str(row, "creado_por"),
        "creadoPorId": creado_por_id,
        "creado": map_str(row, "creado"),
        "actualizado": map_str(row, "actualizado"),
        "puedeBorrar": puede_eliminar(actor, row, "agenda"),
        "mia": mia
    })
}

pub fn agenda_data(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let hoy = today_local_iso();
    let desde = {
        let parsed = fecha_iso_valida(&p_str(p, "desde"));
        if parsed.is_empty() { hoy.clone() } else { parsed }
    };
    let hasta = {
        let parsed = fecha_iso_valida(&p_str(p, "hasta"));
        if parsed.is_empty() { desde.clone() } else { parsed }
    };
    let ver_todo = ver_toda_la_agenda(actor);
    let mi_cartera: Option<HashSet<String>> = match actor {
        Some(user) if only_own_portfolio(user) => Some(assigned_account_ids(conn, &user.id)?.into_iter().collect()),
        _ => None,
    };
    let yo_id = actor.map(|a| a.id.clone()).unwrap_or_default();
    let mut stmt = conn.prepare("SELECT * FROM meetings WHERE fecha >= ? AND fecha <= ? AND is_demo = ? ORDER BY fecha, hora, id")?;
    let rows: Vec<RowMap> = stmt
        .query_map(rusqlite::params![desde, hasta, flag], row_to_map)?
        .filter_map(Result::ok)
        .collect();
    let mut reuniones = Vec::new();
    for row in &rows {
        let visible = if ver_todo {
            true
        } else if map_str(row, "creado_por_id") == yo_id {
            true
        } else if asistentes_de(&map_str(row, "asistentes"))
            .iter()
            .any(|a| a.get("id").and_then(Value::as_str).map(|v| v == yo_id).unwrap_or(false))
        {
            true
        } else {
            let account_id = map_str(row, "account_id");
            !account_id.is_empty() && mi_cartera.as_ref().map(|set| set.contains(&account_id)).unwrap_or(false)
        };
        if visible {
            reuniones.push(meeting_public(row, actor));
        }
    }
    let clientes: Vec<Value> = visible_accounts(conn, actor, flag)?
        .iter()
        .map(|a| json!({ "id": map_str(a, "id"), "nombre": map_str(a, "nombre"), "ciudad": map_str(a, "ciudad") }))
        .collect();
    Ok(json!({
        "ok": true,
        "hoy": hoy,
        "desde": desde,
        "hasta": hasta,
        "yo": yo_id,
        "verTodo": ver_todo,
        "reuniones": reuniones,
        "equipo": equipo_agenda(conn)?,
        "clientes": clientes,
        "puedeEditar": actor.map(|u| can_access_all(u, &["agenda", "edit"])).unwrap_or(false),
        "puedeBorrar": actor.map(|u| can_access_all(u, &["agenda", "delete"])).unwrap_or(false)
    }))
}

pub(crate) fn url_valida(value: &str) -> bool {
    let lower = value.to_lowercase();
    let rest = if let Some(rest) = lower.strip_prefix("http://") {
        rest
    } else if let Some(rest) = lower.strip_prefix("https://") {
        rest
    } else {
        return false;
    };
    !rest.is_empty() && rest.chars().all(|c| !c.is_whitespace())
}

fn nuevo_meeting_id() -> String {
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let mut rng = rand::thread_rng();
    let random: u32 = rng.gen_range(0..1_679_616);
    let tail = base36(random as u128);
    let tail: String = tail.chars().take(4).collect();
    format!("MTG-{}{}", base36(millis).to_uppercase(), tail.to_uppercase())
}

pub fn save_meeting(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let id_pedido = text(&p_str(p, "id"), 0);
    let previa: Option<RowMap> = if !id_pedido.is_empty() {
        conn.query_row("SELECT * FROM meetings WHERE id = ? AND is_demo = ?", rusqlite::params![id_pedido, flag], row_to_map).optional()?
    } else {
        None
    };
    if !id_pedido.is_empty() && previa.is_none() {
        return Err(AppError::bad("Reunión no encontrada"));
    }
    let titulo: String = p_str(p, "titulo").trim().chars().take(140).collect();
    if titulo.chars().count() < 3 {
        return Err(AppError::bad("Escribe sobre qué va a ser la reunión"));
    }
    let fecha = fecha_iso_valida(&p_str(p, "fecha"));
    if fecha.is_empty() {
        return Err(AppError::bad("Elige una fecha válida para la reunión"));
    }
    let hora = hora_valida(&p_str(p, "hora"));
    if hora.is_empty() {
        return Err(AppError::bad("Elige la hora en la que empieza la reunión"));
    }
    let duracion = {
        let n = num_value(p.get("duracion"));
        let base = if n == 0.0 { 30.0 } else { n };
        base.clamp(5.0, 600.0)
    };
    let tipo_raw = p_str(p, "tipo");
    let tipo = if MEETING_TIPOS.contains(&tipo_raw.as_str()) { tipo_raw } else { "reunion".to_string() };
    let prov_raw = p_str(p, "proveedor");
    let proveedor = if MEETING_PROVEEDORES.contains(&prov_raw.as_str()) { prov_raw } else { String::new() };
    let enlace: String = p_str(p, "enlace").trim().chars().take(500).collect();
    if !enlace.is_empty() && !url_valida(&enlace) {
        return Err(AppError::bad("El enlace de la reunión debe empezar por http:// o https://"));
    }
    let descripcion: String = p_str(p, "descripcion").trim().chars().take(4000).collect();
    let asistentes = normalizar_asistentes(conn, p.get("asistentes"))?;
    let asistentes_text = asistentes_json(&asistentes);
    let estado_raw = p_str(p, "estado");
    let estado = if MEETING_ESTADOS.contains(&estado_raw.as_str()) { estado_raw } else { "programada".to_string() };
    let account_id = first_truthy_string(p, &["accountId", "account_id"]).trim().to_string();
    let mut cuenta = String::new();
    if !account_id.is_empty() {
        let visibles: HashSet<String> = visible_accounts(conn, actor, flag)?.iter().map(|a| map_str(a, "id")).collect();
        if !visibles.contains(&account_id) {
            return Err(AppError::bad("Ese cliente no está en tu cartera"));
        }
        let row: Option<(String,)> = conn
            .query_row("SELECT COALESCE(nombre,'') FROM accounts WHERE id = ?", [&account_id], |r| Ok((r.get(0)?,)))
            .optional()?;
        let Some((nombre,)) = row else {
            return Err(AppError::bad("Cliente no encontrado"));
        };
        cuenta = nombre;
    }
    let now = now_iso();
    let id = match &previa {
        Some(row) => map_str(row, "id"),
        None => nuevo_meeting_id(),
    };
    let quien = actor
        .map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() })
        .unwrap_or_default();
    if previa.is_some() {
        conn.execute(
            "UPDATE meetings SET titulo = ?, tipo = ?, account_id = ?, cuenta = ?, fecha = ?, hora = ?, duracion = ?,
             proveedor = ?, enlace = ?, descripcion = ?, asistentes = ?, estado = ?, actualizado = ? WHERE id = ?",
            rusqlite::params![titulo, tipo, account_id, cuenta, fecha, hora, duracion, proveedor, enlace, descripcion, asistentes_text, estado, now, id],
        )?;
    } else {
        conn.execute(
            "INSERT INTO meetings (id, titulo, tipo, account_id, cuenta, fecha, hora, duracion,
             proveedor, enlace, descripcion, asistentes, estado, creado_por_id, creado_por, creado, actualizado, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                id, titulo, tipo, account_id, cuenta, fecha, hora, duracion, proveedor, enlace, descripcion,
                asistentes_text, estado, actor.map(|u| u.id.clone()).unwrap_or_default(), quien, now, now, flag
            ],
        )?;
    }
    let accion = if previa.is_some() { "editar" } else { "crear" };
    log_audit(conn, actor, accion, "reunion", &id, &format!("{fecha} {hora} · {titulo}"));
    let row = conn.query_row("SELECT * FROM meetings WHERE id = ?", [&id], row_to_map)?;
    Ok(json!({ "ok": true, "id": id, "reunion": meeting_public(&row, actor) }))
}

pub fn revocar_invitados(conn: &Connection, reunion_id: &str) -> AppResult<i64> {
    let now = now_iso();
    let changes = conn.execute(
        "UPDATE users SET acceso_hasta = ?, actualizado = ? WHERE rol = 'invitado' AND reunion_id = ?",
        rusqlite::params![now, now, reunion_id],
    )?;
    Ok(changes as i64)
}

pub async fn delete_meeting(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let id = p_str(payload, "id");
    let row: Option<RowMap> = state.db.with_conn_app(|conn| {
        Ok(conn
            .query_row("SELECT * FROM meetings WHERE id = ? AND is_demo = ?", rusqlite::params![id, flag], row_to_map)
            .optional()?)
    })?;
    let Some(row) = row else {
        return Err(AppError::bad("Reunión no encontrada"));
    };
    if !puede_eliminar(actor, &row, "agenda") {
        return Err(forbidden("Solo quien creó la reunión o un administrador puede eliminarla"));
    }
    if map_str(&row, "sala_estado") == "abierta" {
        let cfg = state.db.with_conn_app(|conn| Ok(livekit_config(conn)))?;
        if livekit_ready(&cfg) {
            let _ = livekit_call(&cfg, "DeleteRoom", &json!({ "room": sala_de_reunion(&row) })).await;
        }
    }
    let row_id = map_str(&row, "id");
    state.db.with_conn_app(|conn| {
        let revocados = revocar_invitados(conn, &row_id)?;
        conn.execute("DELETE FROM meeting_attendance WHERE meeting_id = ?", [&row_id])?;
        conn.execute("DELETE FROM meetings WHERE id = ?", [&row_id])?;
        let detalle = format!(
            "{} {} · {}{}",
            map_str(&row, "fecha"),
            map_str(&row, "hora"),
            map_str(&row, "titulo"),
            if revocados > 0 { format!(" · invitados revocados: {revocados}") } else { String::new() }
        );
        log_audit(conn, actor, "eliminar", "reunion", &row_id, &detalle);
        Ok(json!({ "ok": true, "id": row_id, "revocados": revocados }))
    })
}

pub fn account_meetings(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let account_id = first_truthy_string(p, &["accountId", "id"]);
    if account_id.is_empty() {
        return Err(AppError::bad("Falta el cliente"));
    }
    let visible = visible_accounts(conn, actor, flag)?.iter().any(|a| map_str(a, "id") == account_id);
    if !visible {
        return Err(AppError::bad("Ese cliente no está en tu cartera"));
    }
    let hoy = today_local_iso();
    let mut stmt = conn.prepare("SELECT * FROM meetings WHERE account_id = ? AND is_demo = ? ORDER BY fecha DESC, hora DESC")?;
    let rows: Vec<RowMap> = stmt
        .query_map(rusqlite::params![account_id, flag], row_to_map)?
        .filter_map(Result::ok)
        .collect();
    let reuniones: Vec<Value> = rows.iter().map(|r| meeting_public(r, actor)).collect();
    let mut proximas: Vec<Value> = reuniones
        .iter()
        .filter(|m| {
            m.get("fecha").and_then(Value::as_str).map(|f| f >= hoy.as_str()).unwrap_or(false)
                && m.get("estado").and_then(Value::as_str).map(|e| e == "programada").unwrap_or(false)
        })
        .cloned()
        .collect();
    proximas.sort_by(|a, b| {
        let ka = format!("{}{}", a.get("fecha").and_then(Value::as_str).unwrap_or(""), a.get("hora").and_then(Value::as_str).unwrap_or(""));
        let kb = format!("{}{}", b.get("fecha").and_then(Value::as_str).unwrap_or(""), b.get("hora").and_then(Value::as_str).unwrap_or(""));
        ka.cmp(&kb)
    });
    proximas.truncate(6);
    let ultima = reuniones
        .iter()
        .find(|m| {
            m.get("fecha").and_then(Value::as_str).map(|f| f < hoy.as_str()).unwrap_or(false)
                || m.get("estado").and_then(Value::as_str).map(|e| e == "realizada").unwrap_or(false)
        })
        .cloned()
        .unwrap_or(Value::Null);
    Ok(json!({
        "ok": true,
        "proximas": proximas,
        "total": reuniones.len(),
        "ultima": ultima
    }))
}

struct LivekitConfig {
    url: String,
    key: String,
    secret: String,
}

fn livekit_config(conn: &Connection) -> LivekitConfig {
    let s = raw_settings(conn);
    let pick = |env_key: &str, setting_key: &str| -> String {
        let env = std::env::var(env_key).unwrap_or_default();
        if !env.is_empty() {
            env.trim().to_string()
        } else {
            s.get(setting_key).map(|v| v.trim().to_string()).unwrap_or_default()
        }
    };
    LivekitConfig {
        url: pick("LIVEKIT_URL", "livekit_url"),
        key: pick("LIVEKIT_API_KEY", "livekit_key"),
        secret: pick("LIVEKIT_API_SECRET", "livekit_secret"),
    }
}

fn mask_secret(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = value.chars().collect();
    if chars.len() <= 4 {
        return "••••".to_string();
    }
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("••••••{tail}")
}

fn sala_config_value(conn: &Connection) -> Value {
    let cfg = livekit_config(conn);
    let origen = if std::env::var("LIVEKIT_API_SECRET").map(|v| !v.is_empty()).unwrap_or(false) {
        "entorno"
    } else if raw_settings(conn).get("livekit_secret").map(|v| !v.is_empty()).unwrap_or(false) {
        "crm"
    } else {
        ""
    };
    json!({
        "ok": true,
        "url": cfg.url,
        "key": cfg.key,
        "keyMasked": mask_secret(&cfg.key),
        "secretSet": !cfg.secret.is_empty(),
        "secretMasked": mask_secret(&cfg.secret),
        "listo": !cfg.url.is_empty() && !cfg.key.is_empty() && !cfg.secret.is_empty(),
        "origen": origen
    })
}

pub fn sala_config_data(conn: &Connection) -> AppResult<Value> {
    Ok(sala_config_value(conn))
}

fn sala_url_valida(value: &str) -> bool {
    let lower = value.to_lowercase();
    let rest = if let Some(rest) = lower.strip_prefix("wss://") {
        rest
    } else if let Some(rest) = lower.strip_prefix("ws://") {
        rest
    } else {
        return false;
    };
    let rest = rest.strip_suffix('/').unwrap_or(rest);
    if rest.is_empty() {
        return false;
    }
    let (host, port) = match rest.rsplit_once(':') {
        Some((h, p)) if !h.contains(':') && !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()) => (h, Some(p)),
        _ => (rest, None),
    };
    !host.is_empty()
        && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && port.is_some() == rest.contains(':')
}

fn put_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![key, value],
    )?;
    Ok(())
}

pub fn save_sala_config(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let p = payload;
    let url = first_truthy_string(p, &["url"]).trim().to_string();
    if !url.is_empty() && !sala_url_valida(&url) {
        return Err(AppError::bad("La URL de la sala debe empezar por wss:// (por ejemplo wss://tu-proyecto.livekit.cloud)"));
    }
    let key = first_truthy_string(p, &["key"]).trim().to_string();
    if !key.is_empty() && !(key.len() >= 8 && key.len() <= 64 && key.chars().all(|c| c.is_ascii_alphanumeric())) {
        return Err(AppError::bad("La API Key de LiveKit no tiene un formato válido"));
    }
    let secret = first_truthy_string(p, &["secret"]).trim().to_string();
    if !secret.is_empty() && secret.chars().count() < 24 {
        return Err(AppError::bad("El secreto de LiveKit parece incompleto"));
    }
    let borrar = match p.get("clear") {
        Some(Value::Bool(true)) => true,
        Some(Value::String(s)) if s == "true" => true,
        _ => false,
    };
    if borrar {
        for k in ["livekit_url", "livekit_key", "livekit_secret"] {
            conn.execute("DELETE FROM settings WHERE key = ?", [k])?;
        }
        return sala_config_data(conn);
    }
    if !url.is_empty() {
        put_setting(conn, "livekit_url", url.trim_end_matches('/'))?;
    }
    if !key.is_empty() {
        put_setting(conn, "livekit_key", &key)?;
    }
    if !secret.is_empty() {
        put_setting(conn, "livekit_secret", &secret)?;
    }
    let now = now_iso();
    put_setting(conn, "livekit_updated", &now)?;
    sala_config_data(conn)
}

fn livekit_ready(cfg: &LivekitConfig) -> bool {
    !cfg.url.is_empty() && !cfg.key.is_empty() && !cfg.secret.is_empty()
}

fn sala_de_reunion(row: &RowMap) -> String {
    let filtered: String = map_str(row, "id")
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '-')
        .collect();
    format!("crm-{filtered}")
}

fn reunion_por_id(conn: &Connection, id: &str, flag: i64) -> AppResult<Option<RowMap>> {
    Ok(conn
        .query_row("SELECT * FROM meetings WHERE id = ? AND is_demo = ?", rusqlite::params![id, flag], row_to_map)
        .optional()?)
}

fn es_moderador_sala(row: &RowMap, actor: &PublicUser) -> bool {
    actor.is_super || ver_toda_la_agenda(Some(actor)) || map_str(row, "creado_por_id") == actor.id
}

fn puede_entrar_sala(conn: &Connection, row: &RowMap, actor: &PublicUser) -> AppResult<bool> {
    if actor.is_super || ver_toda_la_agenda(Some(actor)) {
        return Ok(true);
    }
    let yo = actor.id.clone();
    if map_str(row, "creado_por_id") == yo {
        return Ok(true);
    }
    if asistentes_de(&map_str(row, "asistentes"))
        .iter()
        .any(|a| a.get("id").and_then(Value::as_str).map(|v| v == yo).unwrap_or(false))
    {
        return Ok(true);
    }
    if actor.rol == "invitado" {
        return Ok(actor.reunion_id == map_str(row, "id"));
    }
    if map_str(row, "sala_estado") == "abierta" {
        return Ok(can_access_any(actor, &["sala"]));
    }
    let account_id = map_str(row, "account_id");
    if !account_id.is_empty() {
        return Ok(assigned_account_ids(conn, &yo)?.iter().any(|id| id == &account_id));
    }
    Ok(false)
}

fn asistencia_abierta(conn: &Connection, meeting_id: &str, user_id: &str) -> AppResult<Option<RowMap>> {
    Ok(conn
        .query_row(
            "SELECT * FROM meeting_attendance WHERE meeting_id = ? AND user_id = ? AND salio = '' ORDER BY entro DESC LIMIT 1",
            rusqlite::params![meeting_id, user_id],
            row_to_map,
        )
        .optional()?)
}

fn uuid_v4() -> String {
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill(&mut bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: Vec<String> = bytes.iter().map(|b| format!("{b:02x}")).collect();
    format!("{}-{}-{}-{}-{}", hex[0..4].join(""), hex[4..6].join(""), hex[6..8].join(""), hex[8..10].join(""), hex[10..16].join(""))
}

fn base64url_json(value: &Value) -> String {
    URL_SAFE_NO_PAD.encode(serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec()))
}

fn jwt_livekit(cfg: &LivekitConfig, claims: &Value) -> String {
    let head = base64url_json(&json!({ "alg": "HS256", "typ": "JWT" }));
    let body = base64url_json(claims);
    let datos = format!("{head}.{body}");
    let mut mac = Hmac::<Sha256>::new_from_slice(cfg.secret.as_bytes()).expect("hmac");
    mac.update(datos.as_bytes());
    let firma = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    format!("{datos}.{firma}")
}

fn token_servidor_sala(cfg: &LivekitConfig, room: &str) -> String {
    let ahora = Utc::now().timestamp();
    let video = if !room.is_empty() {
        json!({ "room": room, "roomAdmin": true, "roomList": true, "roomCreate": true })
    } else {
        json!({ "roomAdmin": true, "roomList": true, "roomCreate": true })
    };
    jwt_livekit(
        cfg,
        &json!({
            "iss": cfg.key,
            "sub": "crm-sala",
            "jti": uuid_v4(),
            "nbf": ahora - 10,
            "exp": ahora + 300,
            "video": video
        }),
    )
}

fn token_de_sala(cfg: &LivekitConfig, actor: &PublicUser, row: &RowMap, puede_entrar: bool, moderador: bool) -> String {
    let ahora = Utc::now().timestamp();
    let nombre_base = if !actor.nombre.is_empty() {
        actor.nombre.clone()
    } else if !actor.usuario.is_empty() {
        actor.usuario.clone()
    } else {
        "Invitado".to_string()
    };
    let nombre: String = nombre_base.chars().take(60).collect();
    let metadata = format!(
        "{{\"rol\":{},\"reunion\":{},\"moderador\":{}}}",
        serde_json::to_string(&actor.rol).unwrap_or_else(|_| "\"\"".to_string()),
        serde_json::to_string(&map_str(row, "id")).unwrap_or_else(|_| "\"\"".to_string()),
        moderador
    );
    jwt_livekit(
        cfg,
        &json!({
            "iss": cfg.key,
            "sub": format!("u-{}", actor.id),
            "jti": uuid_v4(),
            "nbf": ahora - 10,
            "exp": ahora + 6 * 60 * 60,
            "name": nombre,
            "metadata": metadata,
            "video": {
                "roomJoin": true,
                "room": sala_de_reunion(row),
                "canPublish": puede_entrar,
                "canSubscribe": puede_entrar,
                "canPublishData": true,
                "roomAdmin": moderador,
                "roomRecord": false
            }
        }),
    )
}

fn fin_de_reunion_iso(row: &RowMap, margen_minutos: f64) -> String {
    let fecha = map_str(row, "fecha");
    let hora = map_str(row, "hora");
    let mut parts = hora.split(':');
    let hour: u32 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let minute: u32 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let Some(date) = NaiveDate::parse_from_str(&fecha, "%Y-%m-%d").ok() else { return String::new() };
    let Some(time) = NaiveTime::from_hms_opt(hour, minute, 0) else { return String::new() };
    let naive = NaiveDateTime::new(date, time);
    let Some(local) = Local.from_local_datetime(&naive).earliest() else { return String::new() };
    let duracion = {
        let d = map_num(row, "duracion");
        if d == 0.0 { 30.0 } else { d }
    };
    let millis = local.timestamp_millis() + (((duracion + margen_minutos) * 60000.0) as i64);
    match Utc.timestamp_millis_opt(millis).single() {
        Some(dt) => dt.to_rfc3339_opts(SecondsFormat::Millis, true),
        None => String::new(),
    }
}

async fn livekit_call(cfg: &LivekitConfig, method: &str, body: &Value) -> AppResult<Value> {
    if !livekit_ready(cfg) {
        return Err(AppError::bad("La sala de reuniones no está configurada: faltan la URL o las llaves de LiveKit"));
    }
    let room = body.get("room").and_then(Value::as_str).unwrap_or("");
    let base = if let Some(rest) = cfg.url.strip_prefix("wss://") {
        format!("https://{rest}")
    } else if let Some(rest) = cfg.url.strip_prefix("ws://") {
        format!("http://{rest}")
    } else {
        cfg.url.clone()
    };
    let url = format!("{}/twirp/livekit.RoomService/{method}", base.trim_end_matches('/'));
    let token = token_servidor_sala(cfg, room);
    let client = reqwest::Client::builder().no_proxy().build().map_err(|err| AppError::internal(err.to_string()))?;
    let payload = serde_json::to_string(body).unwrap_or_else(|_| "{}".to_string());
    let res = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {token}"))
        .body(payload)
        .send()
        .await
        .map_err(|err| AppError { status: StatusCode::BAD_GATEWAY, message: format!("No se pudo hablar con el servidor de video: {err}") })?;
    let status = res.status();
    let texto = res.text().await.map_err(|err| AppError { status: StatusCode::BAD_GATEWAY, message: format!("No se pudo hablar con el servidor de video: {err}") })?;
    if !status.is_success() {
        let mut detalle = texto.clone();
        if let Ok(parsed) = serde_json::from_str::<Value>(&texto) {
            if let Some(msg) = parsed.get("msg").and_then(Value::as_str).filter(|v| !v.is_empty()) {
                detalle = msg.to_string();
            } else if let Some(msg) = parsed.get("message").and_then(Value::as_str).filter(|v| !v.is_empty()) {
                detalle = msg.to_string();
            }
        }
        if detalle.is_empty() {
            detalle = "error de LiveKit".to_string();
        }
        let detalle: String = detalle.chars().take(220).collect();
        return Err(AppError { status: StatusCode::BAD_GATEWAY, message: detalle });
    }
    if texto.is_empty() {
        return Ok(json!({}));
    }
    Ok(serde_json::from_str::<Value>(&texto).unwrap_or_else(|_| json!({})))
}

fn invite_permissions_json(conn: &Connection) -> String {
    let mut keys: Vec<&str> = vec!["sala"];
    if let Ok(mut stmt) = conn.prepare("SELECT permisos FROM role_permissions WHERE role = 'invitado'") {
        if let Ok(Some(raw)) = stmt.query_row([], |r| r.get::<_, String>(0)).optional() {
            if let Ok(obj) = serde_json::from_str::<Value>(&raw) {
                if let Some(map) = obj.as_object() {
                    keys = ALL_KEYS.iter().copied().filter(|k| map.get(*k).and_then(Value::as_bool).unwrap_or(false)).collect();
                }
            }
        }
    }
    let body: Vec<String> = keys.iter().map(|k| format!("\"{k}\":true")).collect();
    format!("{{{}}}", body.join(","))
}

fn password_legible() -> String {
    const MAYUS: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ";
    const MINUS: &[u8] = b"abcdefghijkmnopqrstuvwxyz";
    const NUMS: &[u8] = b"23456789";
    let mut rng = rand::thread_rng();
    let pick = |abc: &[u8], rng: &mut rand::rngs::ThreadRng| abc[rng.gen_range(0..abc.len())] as char;
    let mayus1 = pick(MAYUS, &mut rng);
    let minus1 = pick(MINUS, &mut rng);
    let mayus2 = pick(MAYUS, &mut rng);
    let minus2 = pick(MINUS, &mut rng);
    let numero = rng.gen_range(1000..9999);
    let minus3 = pick(MINUS, &mut rng);
    let num2 = pick(NUMS, &mut rng);
    let mayus3 = pick(MAYUS, &mut rng);
    format!("{mayus1}{minus1}{mayus2}{minus2}-{numero}-{minus3}{num2}{mayus3}")
}

fn usuario_libre(conn: &Connection, base: &str) -> AppResult<String> {
    let mut candidato = base.to_string();
    let mut n = 1;
    loop {
        let exists: Option<i64> = conn
            .query_row("SELECT 1 FROM users WHERE usuario = ? COLLATE NOCASE", [&candidato], |r| r.get(0))
            .optional()?;
        if exists.is_none() {
            return Ok(candidato);
        }
        n += 1;
        candidato = format!("{base}{n}");
    }
}

fn crear_invitado_de_reunion(conn: &Connection, nombre_raw: &str, email_raw: &str, reunion_id: &str, acceso_hasta: &str, usuario_raw: &str) -> AppResult<Value> {
    let nombre = nombre_raw.trim().to_string();
    if nombre.chars().count() < 2 {
        return Err(AppError::bad("Escribe el nombre de la persona"));
    }
    if nombre.chars().count() > 80 {
        return Err(AppError::bad("El nombre no puede superar 80 caracteres"));
    }
    if reunion_id.is_empty() {
        return Err(AppError::bad("Falta la reunión del invitado"));
    }
    let email: String = email_raw.trim().chars().take(160).collect();
    if !email.is_empty() && !email_simple_valido(&email) {
        return Err(AppError::bad("El correo del invitado no es válido"));
    }
    let source = if !usuario_raw.is_empty() { usuario_raw } else { &nombre };
    let sin_acentos = strip_accents(source).to_lowercase();
    let mut base = String::new();
    let mut prev_dot = false;
    for ch in sin_acentos.chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '.' {
            if ch == '.' {
                if !prev_dot {
                    base.push('.');
                }
                prev_dot = true;
            } else {
                base.push(ch);
                prev_dot = false;
            }
        } else if !prev_dot && !base.is_empty() {
            base.push('.');
            prev_dot = true;
        }
    }
    let base: String = base.trim_matches('.').chars().take(40).collect();
    let base = if base.is_empty() { "invitado".to_string() } else { base };
    let local = email.split('@').next().unwrap_or("").chars().take(20).collect::<String>();
    let semilla = if !email.is_empty() { format!("{base}.{local}") } else { base };
    let usuario = usuario_libre(conn, &semilla)?;
    let usuario_norm = usuario.trim().to_lowercase();
    if usuario_norm.chars().count() < 3 {
        return Err(AppError::bad("El usuario debe tener al menos 3 caracteres"));
    }
    if usuario_norm.chars().count() > 64 {
        return Err(AppError::bad("El usuario no puede superar 64 caracteres"));
    }
    let first_ok = usuario_norm.chars().next().map(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).unwrap_or(false);
    let rest_ok = usuario_norm.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '@' | '-'));
    if !first_ok || !rest_ok {
        return Err(AppError::bad("El usuario solo admite letras, números, punto, guion y guion bajo (no válido)"));
    }
    let password = password_legible();
    let now = now_iso();
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let random: u32 = rand::thread_rng().gen_range(10..99);
    let id = format!("INV-{}{:02}", base36(millis).to_uppercase(), random);
    let permisos = invite_permissions_json(conn);
    conn.execute(
        "INSERT INTO users (id, usuario, nombre, email, rol, password_hash, activo, permisos, debe_cambiar,
         creado, actualizado, ultimo_acceso, pass_temporal, acceso_hasta, reunion_id)
         VALUES (?, ?, ?, ?, 'invitado', ?, 1, ?, 0, ?, ?, '', '', ?, ?)",
        rusqlite::params![id, usuario, nombre, email, hash_password(&password), permisos, now, now, acceso_hasta, reunion_id],
    )?;
    let row = find_by_id(conn, &id)?.ok_or_else(|| AppError::internal("Invitado no encontrado tras crear"))?;
    let public = serde_json::to_value(to_public(&row)).unwrap_or(Value::Null);
    Ok(json!({
        "ok": true,
        "invitado": public,
        "credenciales": { "usuario": usuario, "password": password, "nombre": nombre }
    }))
}

fn invitados_de_reunion(conn: &Connection, reunion_id: &str) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM users WHERE rol = 'invitado' AND reunion_id = ? ORDER BY creado")?;
    let rows: Vec<crate::users::UserRecord> = stmt.query_map([reunion_id], user_from_row)?.filter_map(Result::ok).collect();
    let mut out = Vec::new();
    for row in rows {
        let mut public = serde_json::to_value(to_public(&row)).unwrap_or(Value::Null);
        if let Some(obj) = public.as_object_mut() {
            obj.insert("estado".into(), json!(if acceso_vencido(&row) { "revocado" } else { "vigente" }));
        }
        out.push(public);
    }
    Ok(out)
}

pub fn registrar_asistencia(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let p = payload;
    let id = first_truthy_string(p, &["meetingId", "id"]);
    let Some(row) = reunion_por_id(conn, &id, flag)? else {
        return Err(AppError::bad("Reunión no encontrada"));
    };
    if !puede_entrar_sala(conn, &row, actor)? {
        return Err(forbidden("No tienes acceso a esta sala"));
    }
    let now = now_iso();
    let invitado = actor.rol == "invitado";
    let accion = first_truthy_string(p, &["accion"]);
    let accion = if accion.is_empty() { "entrar".to_string() } else { accion };
    let meeting_id = map_str(&row, "id");
    if accion == "salir" {
        if let Some(abierta) = asistencia_abierta(conn, &meeting_id, &actor.id)? {
            conn.execute(
                "UPDATE meeting_attendance SET salio = ?, segundos = CAST((julianday(?) - julianday(entro)) * 86400 AS INTEGER) WHERE id = ?",
                rusqlite::params![now, now, map_str(&abierta, "id")],
            )?;
        }
        return Ok(json!({ "ok": true, "dentro": false }));
    }
    if asistencia_abierta(conn, &meeting_id, &actor.id)?.is_some() {
        return Ok(json!({ "ok": true, "dentro": true }));
    }
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let random: u32 = rand::thread_rng().gen_range(10..99);
    let att_id = format!("ATT-{}{:02}", base36(millis).to_uppercase(), random);
    let nombre = if !actor.nombre.is_empty() { actor.nombre.clone() } else if !actor.usuario.is_empty() { actor.usuario.clone() } else { String::new() };
    conn.execute(
        "INSERT INTO meeting_attendance (id, meeting_id, user_id, nombre, rol, entro, salio, segundos, admitido, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?)",
        rusqlite::params![att_id, meeting_id, actor.id, nombre, actor.rol, now, if invitado { 0 } else { 1 }, flag],
    )?;
    Ok(json!({ "ok": true, "dentro": true, "admitido": !invitado }))
}

pub fn salas_abiertas(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let hoy = today_local_iso();
    let mut stmt = conn.prepare("SELECT * FROM meetings WHERE sala_estado = 'abierta' AND fecha >= ? AND is_demo = ? ORDER BY hora DESC LIMIT 20")?;
    let rows: Vec<RowMap> = stmt.query_map(rusqlite::params![hoy, flag], row_to_map)?.filter_map(Result::ok).collect();
    let mut salas = Vec::new();
    for row in &rows {
        let mut pub_value = meeting_public(row, actor);
        if let (Some(obj), Some(actor)) = (pub_value.as_object_mut(), actor) {
            obj.insert("organizador".into(), json!(map_str(row, "creado_por")));
            obj.insert("soyModerador".into(), json!(es_moderador_sala(row, actor)));
            obj.insert("propia".into(), json!(map_str(row, "creado_por_id") == actor.id));
        }
        salas.push(pub_value);
    }
    Ok(json!({ "ok": true, "salas": salas }))
}

pub async fn sala_data(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    state.db.with_conn_app(|conn| {
        let id = first_truthy_string(payload, &["meetingId", "id"]);
        let Some(row) = reunion_por_id(conn, &id, flag)? else {
            return Err(AppError::bad("Reunión no encontrada"));
        };
        if !puede_entrar_sala(conn, &row, actor)? {
            return Err(forbidden("No tienes acceso a la sala de esta reunión"));
        }
        let invitado = actor.rol == "invitado";
        let moderador = es_moderador_sala(&row, actor);
        let estado = map_str(&row, "sala_estado");
        let reunion = meeting_public(&row, Some(actor));
        if estado != "abierta" {
            let motivo = if estado == "cerrada" {
                "Esta reunión ya terminó.".to_string()
            } else if invitado {
                "La sala todavía no está abierta. Espera a que el anfitrión la inicie.".to_string()
            } else {
                "La sala está cerrada. Pulsa Iniciar sala para abrirla.".to_string()
            };
            return Ok(json!({
                "ok": true,
                "reunion": reunion,
                "sala": { "id": sala_de_reunion(&row), "estado": estado },
                "esperando": true,
                "moderador": moderador,
                "invitado": invitado,
                "motivo": motivo
            }));
        }
        let cfg = livekit_config(conn);
        if !livekit_ready(&cfg) {
            return Err(AppError::bad("La sala de reuniones no está configurada en Ajustes"));
        }
        let ya_admitido = if invitado {
            let admitido: Option<i64> = conn
                .query_row(
                    "SELECT admitido FROM meeting_attendance WHERE meeting_id = ? AND user_id = ? AND salio = '' ORDER BY entro DESC LIMIT 1",
                    rusqlite::params![map_str(&row, "id"), actor.id],
                    |r| r.get(0),
                )
                .optional()?;
            admitido.unwrap_or(0) != 0
        } else {
            true
        };
        let token = token_de_sala(&cfg, actor, &row, ya_admitido, moderador);
        let nombre = if !actor.nombre.is_empty() { actor.nombre.clone() } else if !actor.usuario.is_empty() { actor.usuario.clone() } else { "Invitado".to_string() };
        Ok(json!({
            "ok": true,
            "reunion": reunion,
            "sala": { "id": sala_de_reunion(&row), "estado": estado, "abierta": map_str(&row, "sala_abierta") },
            "esperando": false,
            "url": cfg.url,
            "token": token,
            "identidad": format!("u-{}", actor.id),
            "nombre": nombre,
            "moderador": moderador,
            "invitado": invitado,
            "admitido": ya_admitido,
            "yo": actor.id
        }))
    })
}

pub async fn iniciar_sala(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let (row, cfg) = state.db.with_conn_app(|conn| {
        let id = first_truthy_string(payload, &["meetingId", "id"]);
        let Some(row) = reunion_por_id(conn, &id, flag)? else {
            return Err(AppError::bad("Reunión no encontrada"));
        };
        if !es_moderador_sala(&row, actor) {
            return Err(forbidden("Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede abrir la sala"));
        }
        let cfg = livekit_config(conn);
        Ok((row, cfg))
    })?;
    livekit_call(&cfg, "ListRooms", &json!({})).await?;
    let row_id = map_str(&row, "id");
    state.db.with_conn_app(|conn| {
        let now = now_iso();
        let quien = if !actor.nombre.is_empty() { actor.nombre.clone() } else { actor.usuario.clone() };
        conn.execute(
            "UPDATE meetings SET sala_estado = ?, sala_abierta = ?, sala_cerrada = ?, sala_por = ?, actualizado = ? WHERE id = ?",
            rusqlite::params!["abierta", now, "", quien, now, row_id],
        )?;
        log_audit(conn, Some(actor), "abrir_sala", "reunion", &row_id, &map_str(&row, "titulo"));
        Ok(())
    })?;
    sala_data(state, &json!({ "meetingId": row_id }), Some(actor), flag).await
}

fn mensaje_sala_ausente(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("not found")
        || lower.contains("notfound")
        || lower.contains("no existe")
        || lower.contains("does not exist")
        || lower.contains("no encontrad")
        || lower.contains("empty")
}

pub async fn terminar_sala(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let (row, cfg) = state.db.with_conn_app(|conn| {
        let id = first_truthy_string(payload, &["meetingId", "id"]);
        let Some(row) = reunion_por_id(conn, &id, flag)? else {
            return Err(AppError::bad("Reunión no encontrada"));
        };
        if !es_moderador_sala(&row, actor) {
            return Err(forbidden("Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede terminarla"));
        }
        let cfg = livekit_config(conn);
        Ok((row, cfg))
    })?;
    let mut desconectados = false;
    let mut aviso_cierre = String::new();
    if livekit_ready(&cfg) {
        match livekit_call(&cfg, "DeleteRoom", &json!({ "room": sala_de_reunion(&row) })).await {
            Ok(_) => desconectados = true,
            Err(err) => {
                if mensaje_sala_ausente(&err.message) {
                    desconectados = true;
                } else {
                    aviso_cierre = format!("No se pudo desconectar a los participantes del servidor de video: {}", err.message);
                }
            }
        }
    }
    let row_id = map_str(&row, "id");
    let aviso_para_mensaje = aviso_cierre.clone();
    state.db.with_conn_app(|conn| {
        let now = now_iso();
        let fin = if !actor.nombre.is_empty() { actor.nombre.clone() } else { actor.usuario.clone() };
        conn.execute(
            "UPDATE meetings SET sala_estado = ?, sala_cerrada = ?, sala_por = ?, actualizado = ? WHERE id = ?",
            rusqlite::params!["cerrada", now, fin, now, row_id],
        )?;
        conn.execute(
            "UPDATE meeting_attendance SET salio = ?, segundos = CAST((julianday(?) - julianday(entro)) * 86400 AS INTEGER) WHERE meeting_id = ? AND salio = ''",
            rusqlite::params![now, now, row_id],
        )?;
        let revocados = revocar_invitados(conn, &row_id)?;
        log_audit(conn, Some(actor), "terminar_sala", "reunion", &row_id, &format!("invitados revocados: {revocados}"));
        let mensaje = format!(
            "Reunión terminada. La sala quedó cerrada y los invitados ya no pueden entrar.{}",
            if aviso_para_mensaje.is_empty() { "" } else { " (Aviso: no se pudo cerrar la conexión de video de quienes estaban dentro.)" }
        );
        Ok(json!({
            "ok": true,
            "estado": "cerrada",
            "revocados": revocados,
            "desconectados": desconectados,
            "advertencia": aviso_para_mensaje,
            "mensaje": mensaje
        }))
    })
}

pub fn invitar_externo(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let p = payload;
    let id = first_truthy_string(p, &["meetingId", "id"]);
    let Some(row) = reunion_por_id(conn, &id, flag)? else {
        return Err(AppError::bad("Reunión no encontrada"));
    };
    if !es_moderador_sala(&row, actor) {
        return Err(forbidden("Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede invitar externos"));
    }
    let margen = if map_str(&row, "sala_estado") == "cerrada" { 0.0 } else { 120.0 };
    let limite = fin_de_reunion_iso(&row, margen);
    let row_id = map_str(&row, "id");
    let nombre_raw = js_value_string(p.get("nombre"));
    let email_raw = js_value_string(p.get("email"));
    let usuario_raw = js_value_string(p.get("usuario"));
    let res = crear_invitado_de_reunion(conn, &nombre_raw, &email_raw, &row_id, &limite, &usuario_raw)?;
    let reunion = meeting_public(&row, Some(actor));
    let email_detalle = if email_raw.is_empty() { "sin correo".to_string() } else { email_raw.clone() };
    log_audit(conn, Some(actor), "invitar", "reunion", &row_id, &format!("{nombre_raw} · {email_detalle}"));
    Ok(json!({
        "ok": true,
        "reunion": reunion,
        "invitado": res.get("invitado").cloned().unwrap_or(Value::Null),
        "credenciales": res.get("credenciales").cloned().unwrap_or(Value::Null)
    }))
}

pub fn invitables_reunion(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let id = first_truthy_string(payload, &["meetingId", "id"]);
    let Some(row) = reunion_por_id(conn, &id, flag)? else {
        return Err(AppError::bad("Reunión no encontrada"));
    };
    if !es_moderador_sala(&row, actor) {
        return Err(forbidden("Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede invitar"));
    }
    let ya: HashSet<String> = asistentes_de(&map_str(&row, "asistentes"))
        .iter()
        .map(|a| js_value_string(a.get("id")))
        .filter(|v| !v.is_empty())
        .collect();
    let excluidos: HashSet<String> = [actor.id.clone(), map_str(&row, "creado_por_id")].into_iter().collect();
    let mut stmt = conn.prepare("SELECT id, COALESCE(nombre,''), COALESCE(usuario,''), COALESCE(rol,''), COALESCE(email,'') FROM users WHERE activo = 1 AND rol <> 'invitado' ORDER BY nombre COLLATE NOCASE")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?)))?;
    let mut equipo = Vec::new();
    for row in rows.filter_map(Result::ok) {
        let (id, nombre, usuario, rol, _email) = row;
        if excluidos.contains(&id) {
            continue;
        }
        equipo.push(json!({
            "id": id,
            "nombre": if nombre.is_empty() { usuario } else { nombre },
            "rol": rol,
            "rolLabel": role_label(&rol),
            "yaInvitado": ya.contains(&id)
        }));
    }
    Ok(json!({ "ok": true, "equipo": equipo }))
}

pub fn invitar_colaborador(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let p = payload;
    let id = first_truthy_string(p, &["meetingId", "id"]);
    let Some(row) = reunion_por_id(conn, &id, flag)? else {
        return Err(AppError::bad("Reunión no encontrada"));
    };
    if !es_moderador_sala(&row, actor) {
        return Err(forbidden("Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede invitar"));
    }
    let user_id = p_str(p, "userId");
    let u: Option<(String, String, String, String, String, i64)> = conn
        .query_row(
            "SELECT id, COALESCE(nombre,''), COALESCE(usuario,''), COALESCE(email,''), COALESCE(rol,''), COALESCE(activo,0) FROM users WHERE id = ?",
            [&user_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .optional()?;
    let Some((uid, nombre, usuario, email, rol, activo)) = u else {
        return Err(AppError::bad("Ese usuario del CRM no está disponible para invitar"));
    };
    if activo == 0 || rol == "invitado" {
        return Err(AppError::bad("Ese usuario del CRM no está disponible para invitar"));
    }
    let mut asistentes: Vec<Asistente> = asistentes_de(&map_str(&row, "asistentes"))
        .iter()
        .map(|a| Asistente {
            tipo: js_value_string(a.get("tipo")),
            id: js_value_string(a.get("id")),
            nombre: js_value_string(a.get("nombre")),
            email: js_value_string(a.get("email")),
        })
        .collect();
    let ya_estaba = asistentes.iter().any(|a| a.id == uid);
    let row_id = map_str(&row, "id");
    if !ya_estaba {
        asistentes.push(Asistente { tipo: "usuario".into(), id: uid.clone(), nombre: nombre.clone(), email: email.clone() });
        let stored = asistentes_json(&asistentes);
        let now = now_iso();
        conn.execute("UPDATE meetings SET asistentes = ?, actualizado = ? WHERE id = ?", rusqlite::params![stored, now, row_id])?;
        let etiqueta = if nombre.is_empty() { usuario.clone() } else { nombre.clone() };
        log_audit(conn, Some(actor), "invitar", "reunion", &row_id, &format!("colaborador · {etiqueta}"));
    }
    let fresca = conn.query_row("SELECT * FROM meetings WHERE id = ?", [&row_id], row_to_map)?;
    let invitado_nombre = if nombre.is_empty() { usuario } else { nombre };
    Ok(json!({
        "ok": true,
        "yaEstaba": ya_estaba,
        "invitado": { "id": uid, "nombre": invitado_nombre },
        "reunion": meeting_public(&fresca, Some(actor))
    }))
}

pub async fn sala_estado(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let (row, moderador, invitado, cfg, need_call) = state.db.with_conn_app(|conn| {
        let id = first_truthy_string(payload, &["meetingId", "id"]);
        let Some(row) = reunion_por_id(conn, &id, flag)? else {
            return Err(AppError::bad("Reunión no encontrada"));
        };
        if !puede_entrar_sala(conn, &row, actor)? {
            return Err(forbidden("No tienes acceso a esta sala"));
        }
        let moderador = es_moderador_sala(&row, actor);
        let invitado = actor.rol == "invitado";
        let cfg = livekit_config(conn);
        let need_call = moderador && livekit_ready(&cfg) && map_str(&row, "sala_estado") == "abierta";
        Ok((row, moderador, invitado, cfg, need_call))
    })?;
    let mut conectados: Vec<Value> = Vec::new();
    if need_call {
        if let Ok(res) = livekit_call(&cfg, "ListParticipants", &json!({ "room": sala_de_reunion(&row) })).await {
            conectados = res.get("participants").and_then(Value::as_array).cloned().unwrap_or_default();
        }
    }
    let row_id = map_str(&row, "id");
    state.db.with_conn_app(|conn| {
        let dentro_ids: HashSet<String> = conectados
            .iter()
            .map(|x| js_value_string(x.get("identity")))
            .collect();
        let mut stmt = conn.prepare("SELECT * FROM meeting_attendance WHERE meeting_id = ? ORDER BY entro DESC LIMIT 60")?;
        let att_rows: Vec<RowMap> = stmt.query_map([&row_id], row_to_map)?.filter_map(Result::ok).collect();
        let asistencia: Vec<Value> = att_rows
            .iter()
            .map(|a| {
                let user_id = map_str(a, "user_id");
                let dentro = !user_id.is_empty() && dentro_ids.contains(&format!("u-{user_id}"));
                json!({
                    "id": map_str(a, "id"),
                    "userId": user_id,
                    "nombre": map_str(a, "nombre"),
                    "rol": map_str(a, "rol"),
                    "entro": map_str(a, "entro"),
                    "salio": map_str(a, "salio"),
                    "segundos": map_num(a, "segundos"),
                    "admitido": map_num(a, "admitido") != 0.0,
                    "dentro": dentro
                })
            })
            .collect();
        let invitados_raw = invitados_de_reunion(conn, &row_id)?;
        let invitados: Vec<Value> = invitados_raw
            .iter()
            .map(|inv| {
                let uid = js_value_string(inv.get("id"));
                let fila = asistencia
                    .iter()
                    .find(|a| {
                        a.get("userId").and_then(Value::as_str).unwrap_or("") == uid
                            && a.get("salio").and_then(Value::as_str).unwrap_or("").is_empty()
                    })
                    .or_else(|| asistencia.iter().find(|a| a.get("userId").and_then(Value::as_str).unwrap_or("") == uid));
                let admitido = fila.and_then(|f| f.get("admitido")).and_then(Value::as_bool).unwrap_or(false);
                let dentro = fila.and_then(|f| f.get("dentro")).and_then(Value::as_bool).unwrap_or(false);
                json!({
                    "id": uid,
                    "nombre": js_value_string(inv.get("nombre")),
                    "usuario": js_value_string(inv.get("usuario")),
                    "email": js_value_string(inv.get("email")),
                    "estado": js_value_string(inv.get("estado")),
                    "acceso_hasta": js_value_string(inv.get("acceso_hasta")),
                    "admitido": admitido,
                    "dentro": dentro
                })
            })
            .collect();
        let mi_fila = asistencia
            .iter()
            .find(|a| a.get("userId").and_then(Value::as_str).unwrap_or("") == actor.id && a.get("salio").and_then(Value::as_str).unwrap_or("").is_empty());
        let ids_equipo: Vec<String> = asistentes_de(&map_str(&row, "asistentes"))
            .iter()
            .map(|a| js_value_string(a.get("id")))
            .filter(|v| !v.is_empty())
            .collect();
        let mut equipo_map: HashMap<String, (String, String)> = HashMap::new();
        if !ids_equipo.is_empty() {
            let placeholders = vec!["?"; ids_equipo.len()].join(",");
            let sql = format!("SELECT id, COALESCE(nombre,''), COALESCE(rol,'') FROM users WHERE id IN ({placeholders})");
            let mut ustmt = conn.prepare(&sql)?;
            let rows = ustmt.query_map(params_from_iter(ids_equipo.iter()), |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
            })?;
            for row in rows.filter_map(Result::ok) {
                equipo_map.insert(row.0, (row.1, row.2));
            }
        }
        let equipo: Vec<Value> = ids_equipo
            .iter()
            .map(|id| {
                let (nombre, rol) = equipo_map.get(id).cloned().unwrap_or_default();
                json!({
                    "id": id,
                    "nombre": nombre,
                    "rol": rol,
                    "rolLabel": if rol.is_empty() { String::new() } else { role_label(&rol).to_string() },
                    "dentro": dentro_ids.contains(&format!("u-{id}"))
                })
            })
            .collect();
        let dentro_out: Vec<Value> = conectados
            .iter()
            .map(|x| {
                let identidad = js_value_string(x.get("identity"));
                let nombre_raw = js_value_string(x.get("name"));
                json!({ "identidad": identidad, "nombre": if nombre_raw.is_empty() { identidad.clone() } else { nombre_raw } })
            })
            .collect();
        let admitido = if invitado {
            mi_fila.and_then(|f| f.get("admitido")).and_then(Value::as_bool).unwrap_or(false)
        } else {
            true
        };
        Ok(json!({
            "ok": true,
            "reunion": meeting_public(&row, Some(actor)),
            "estado": map_str(&row, "sala_estado"),
            "abierta": map_str(&row, "sala_abierta"),
            "cerrada": map_str(&row, "sala_cerrada"),
            "moderador": moderador,
            "invitado": invitado,
            "admitido": admitido,
            "dentro": dentro_out,
            "invitados": invitados,
            "equipo": equipo,
            "asistencia": asistencia
        }))
    })
}

pub async fn admitir_invitado(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let (row, cfg, objetivo) = state.db.with_conn_app(|conn| {
        let id = first_truthy_string(payload, &["meetingId", "id"]);
        let Some(row) = reunion_por_id(conn, &id, flag)? else {
            return Err(AppError::bad("Reunión no encontrada"));
        };
        if !es_moderador_sala(&row, actor) {
            return Err(forbidden("Solo el moderador puede admitir invitados"));
        }
        let raw = first_truthy_string(payload, &["userId", "identity"]);
        let target_id = raw.strip_prefix("u-").unwrap_or(&raw);
        let Some(objetivo) = find_by_id(conn, target_id)? else {
            return Err(AppError::bad("Invitado no encontrado"));
        };
        let cfg = livekit_config(conn);
        Ok((row, cfg, objetivo))
    })?;
    let identity = format!("u-{}", objetivo.id);
    livekit_call(
        &cfg,
        "UpdateParticipant",
        &json!({
            "room": sala_de_reunion(&row),
            "identity": identity,
            "permission": { "canSubscribe": true, "canPublish": true, "canPublishData": true }
        }),
    )
    .await?;
    let row_id = map_str(&row, "id");
    let objetivo_id = objetivo.id.clone();
    let detalle = if !objetivo.nombre.is_empty() { objetivo.nombre.clone() } else { objetivo.usuario.clone() };
    state.db.with_conn_app(|conn| {
        conn.execute(
            "UPDATE meeting_attendance SET admitido = 1 WHERE meeting_id = ? AND user_id = ? AND salio = ''",
            rusqlite::params![row_id, objetivo_id],
        )?;
        log_audit(conn, Some(actor), "admitir", "reunion", &row_id, &detalle);
        Ok(())
    })?;
    Ok(json!({ "ok": true, "admitido": identity }))
}

pub async fn expulsar_participante(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let actor = actor.ok_or_else(|| AppError::internal("Sesión requerida"))?;
    let (row, cfg) = state.db.with_conn_app(|conn| {
        let id = first_truthy_string(payload, &["meetingId", "id"]);
        let Some(row) = reunion_por_id(conn, &id, flag)? else {
            return Err(AppError::bad("Reunión no encontrada"));
        };
        if !es_moderador_sala(&row, actor) {
            return Err(forbidden("Solo el moderador puede sacar a alguien de la sala"));
        }
        let cfg = livekit_config(conn);
        Ok((row, cfg))
    })?;
    let identity = first_truthy_string(payload, &["identity", "userId"]);
    if identity.is_empty() {
        return Err(AppError::bad("Falta la persona a sacar"));
    }
    let call_result = livekit_call(&cfg, "RemoveParticipant", &json!({ "room": sala_de_reunion(&row), "identity": identity })).await;
    if let Err(err) = call_result {
        if !mensaje_sala_ausente(&err.message) {
            return Err(err);
        }
    }
    let row_id = map_str(&row, "id");
    let user_id = identity.strip_prefix("u-").unwrap_or(&identity).to_string();
    let identity_detalle = identity.clone();
    state.db.with_conn_app(|conn| {
        let now = now_iso();
        conn.execute(
            "UPDATE meeting_attendance SET salio = ?, segundos = CAST((julianday(?) - julianday(entro)) * 86400 AS INTEGER) WHERE meeting_id = ? AND user_id = ? AND salio = ''",
            rusqlite::params![now, now, row_id, user_id],
        )?;
        log_audit(conn, Some(actor), "expulsar", "reunion", &row_id, &identity_detalle);
        Ok(())
    })?;
    Ok(json!({ "ok": true }))
}

pub async fn probar_sala(state: &AppState) -> AppResult<Value> {
    let cfg = state.db.with_conn_app(|conn| Ok(livekit_config(conn)))?;
    if !livekit_ready(&cfg) {
        return Err(AppError::bad("Faltan la URL, la API Key o el secreto de LiveKit"));
    }
    let res = livekit_call(&cfg, "ListRooms", &json!({})).await?;
    let count = res.get("rooms").and_then(Value::as_array).map(|v| v.len()).unwrap_or(0);
    let mensaje = if count > 0 {
        format!("Conexión correcta. Ahora mismo hay {count} sala(s) abierta(s).")
    } else {
        "Conexión correcta con LiveKit. Todavía no hay salas abiertas.".to_string()
    };
    Ok(json!({ "ok": true, "url": cfg.url, "salas": count, "mensaje": mensaje }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_dates_and_times() {
        assert_eq!(fecha_iso_valida("2026-12-17"), "2026-12-17");
        assert_eq!(fecha_iso_valida("2024-02-29"), "2024-02-29");
        assert_eq!(fecha_iso_valida("2026-02-31"), "");
        assert_eq!(fecha_iso_valida("17/12/2026"), "");
        assert_eq!(hora_valida("9:05"), "09:05");
        assert_eq!(hora_valida("23:59"), "23:59");
        assert_eq!(hora_valida("24:00"), "");
        assert_eq!(hora_valida("9:5"), "");
    }

    #[test]
    fn meeting_end_wraps_midnight_and_clamps_defaults() {
        assert_eq!(fin_de_reunion("09:00", 45.0), "09:45");
        assert_eq!(fin_de_reunion("23:50", 600.0), "09:50");
        assert_eq!(fin_de_reunion("23:30", 60.0), "00:30");
    }

    #[test]
    fn validates_room_url_and_masks_secret() {
        assert!(sala_url_valida("wss://mi-sala.livekit.cloud/"));
        assert!(sala_url_valida("ws://localhost:7880"));
        assert!(!sala_url_valida("https://mi-sala.livekit.cloud"));
        assert!(!sala_url_valida("wss://mi sala"));
        assert_eq!(mask_secret(""), "");
        assert_eq!(mask_secret("abcd"), "••••");
        assert_eq!(mask_secret("1234567890"), "••••••7890");
    }

    #[test]
    fn livekit_server_token_signs_expected_claims() {
        use base64::Engine as _;
        use hmac::{Hmac, Mac};
        let cfg = LivekitConfig { url: "ws://localhost:7880".into(), key: "LKPARITY12345678".into(), secret: "parity-secret-1234567890abcdef".into() };
        let token = token_servidor_sala(&cfg, "crm-mtg-abc");
        let parts: Vec<&str> = token.split('.').collect();
        assert_eq!(parts.len(), 3);
        let mut mac = Hmac::<Sha256>::new_from_slice(cfg.secret.as_bytes()).unwrap();
        mac.update(format!("{}.{}", parts[0], parts[1]).as_bytes());
        assert_eq!(URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes()), parts[2]);
        let payload: Value = serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[1]).unwrap()).unwrap();
        assert_eq!(payload["iss"], "LKPARITY12345678");
        assert_eq!(payload["sub"], "crm-sala");
        assert_eq!(payload["video"]["room"], "crm-mtg-abc");
        assert_eq!(payload["video"]["roomAdmin"], true);
        assert_eq!(payload["video"]["roomList"], true);
    }

    #[test]
    fn room_name_filters_non_alphanumeric_chars() {
        let mut row: RowMap = std::collections::HashMap::new();
        row.insert("id".into(), json!("MTG-AbC_12"));
        assert_eq!(sala_de_reunion(&row), "crm-mtg-abc12");
    }
}
