use std::collections::HashSet;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::StatusCode;
use chrono::{Datelike, Local, NaiveDate};
use rand::Rng;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::accounts::{RowMap, map_num, map_str, row_to_map, visible_accounts};
use crate::audit::log_audit;
use crate::error::{AppError, AppResult};
use crate::portfolio::{assigned_account_ids, only_own_portfolio};
use crate::settings::{now_iso, raw_settings};
use crate::users::{PublicUser, can_access_all, has_perm};
use crate::util::{base36, num_value, p_str, text};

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

fn fecha_iso_valida(value: &str) -> String {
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

fn puede_eliminar(actor: Option<&PublicUser>, row: &RowMap, seccion: &str) -> bool {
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

fn url_valida(value: &str) -> bool {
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

pub fn delete_meeting(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let id = p_str(payload, "id");
    let row: Option<RowMap> = conn
        .query_row("SELECT * FROM meetings WHERE id = ? AND is_demo = ?", rusqlite::params![id, flag], row_to_map)
        .optional()?;
    let Some(row) = row else {
        return Err(AppError::bad("Reunión no encontrada"));
    };
    if !puede_eliminar(actor, &row, "agenda") {
        return Err(forbidden("Solo quien creó la reunión o un administrador puede eliminarla"));
    }
    let row_id = map_str(&row, "id");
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
}
