use rusqlite::Connection;
use serde_json::{Value, json};

use crate::error::{AppError, AppResult};
use crate::login_log::device_label;
use crate::settings::now_iso;
use crate::users::{PublicUser, js_to_string};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS activity_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL DEFAULT '',
  usuario    TEXT NOT NULL DEFAULT '',
  nombre     TEXT NOT NULL DEFAULT '',
  rol        TEXT NOT NULL DEFAULT '',
  tipo       TEXT NOT NULL DEFAULT 'nav',
  ruta       TEXT NOT NULL DEFAULT '',
  titulo     TEXT NOT NULL DEFAULT '',
  detalle    TEXT NOT NULL DEFAULT '',
  ip         TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  ts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user_ts ON activity_log(usuario, ts);
CREATE INDEX IF NOT EXISTS idx_activity_ts ON activity_log(ts);
";

pub fn ensure_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(SCHEMA)
}

fn clip(value: &str, max: usize) -> String {
    value
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(max)
        .collect::<String>()
        .trim()
        .to_string()
}

fn route_label(key: &str) -> &'static str {
    match key {
        "dashboard" => "Centro de mando",
        "pipeline" => "Pipeline",
        "clients" => "Clientes",
        "account" => "Cuentas 360°",
        "agenda" => "Agenda",
        "sala" => "Sala de reuniones",
        "projects" => "Proyectos",
        "marketing" => "Marketing y Diseño",
        "legal" => "Jurídico",
        "library" => "Material de apoyo",
        "demos" => "Demos",
        "characters" => "Selección de personaje",
        "inbox" => "Bandeja IA",
        "chats" => "Conversaciones",
        "automations" => "Automatizaciones",
        "analytics" => "Ventas y alcances",
        "quotes" => "Cotizaciones",
        "reports" => "Informes",
        "imports" => "Importar",
        "ia" => "IA",
        "integrations" => "Integraciones",
        "users" => "Usuarios",
        "settings" => "Ajustes",
        _ => "",
    }
}

pub struct Entry<'a> {
    pub user_id: &'a str,
    pub usuario: &'a str,
    pub nombre: &'a str,
    pub rol: &'a str,
    pub tipo: &'a str,
    pub ruta: &'a str,
    pub titulo: &'a str,
    pub detalle: &'a str,
    pub ip: &'a str,
    pub user_agent: &'a str,
}

pub fn record(conn: &Connection, entry: &Entry<'_>) -> rusqlite::Result<()> {
    ensure_schema(conn)?;
    conn.execute(
        "INSERT INTO activity_log (user_id, usuario, nombre, rol, tipo, ruta, titulo, detalle, ip, user_agent, ts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![
            clip(entry.user_id, 80),
            clip(entry.usuario, 80).to_lowercase(),
            clip(entry.nombre, 120),
            clip(entry.rol, 40),
            clip(entry.tipo, 30),
            clip(entry.ruta, 80),
            clip(entry.titulo, 120),
            clip(entry.detalle, 220),
            clip(entry.ip, 80),
            clip(entry.user_agent, 300),
            now_iso()
        ],
    )?;
    Ok(())
}

fn actor_entry<'a>(user: &'a PublicUser, tipo: &'a str, ruta: &'a str, titulo: &'a str, detalle: &'a str, ip: &'a str, ua: &'a str) -> Entry<'a> {
    Entry {
        user_id: &user.id,
        usuario: &user.usuario,
        nombre: &user.nombre,
        rol: &user.rol,
        tipo,
        ruta,
        titulo,
        detalle,
        ip,
        user_agent: ua,
    }
}

pub fn record_denied(conn: &Connection, user: &PublicUser, method: &str, reason: &str, ip: &str, ua: &str) {
    let detail = format!("Método: {} · {}", clip(method, 80), clip(reason, 160));
    let entry = actor_entry(user, "denied", method, "Acceso bloqueado", &detail, ip, ua);
    if let Err(err) = record(conn, &entry) {
        eprintln!("activity_log: no se pudo registrar el bloqueo: {err}");
    }
}

pub fn record_logout(conn: &Connection, user: &PublicUser, ip: &str, ua: &str) {
    let entry = actor_entry(user, "logout", "", "Cerró sesión", "", ip, ua);
    if let Err(err) = record(conn, &entry) {
        eprintln!("activity_log: no se pudo registrar el cierre de sesión: {err}");
    }
}

pub fn track(conn: &Connection, payload: &Value, user: &PublicUser, ip: &str, ua: &str) -> AppResult<Value> {
    ensure_schema(conn)?;
    let p = payload.as_object();
    let requested = p.and_then(|m| m.get("tipo")).map(|v| js_to_string(Some(v))).unwrap_or_default();
    let tipo = if requested.trim().eq_ignore_ascii_case("denied") { "denied" } else { "nav" };
    let ruta = p
        .and_then(|m| m.get("ruta"))
        .map(|v| js_to_string(Some(v)))
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    let detalle_raw = p
        .and_then(|m| m.get("detalle"))
        .map(|v| js_to_string(Some(v)))
        .unwrap_or_default();
    let detalle = clip(&detalle_raw, 160);
    if tipo == "denied" {
        let titulo = "Acceso bloqueado";
        let det = if ruta.is_empty() {
            "Intento de abrir una sección no permitida".to_string()
        } else if detalle.is_empty() {
            format!("Sección no permitida: {ruta}")
        } else {
            format!("Sección no permitida: {ruta} · {detalle}")
        };
        let entry = actor_entry(user, tipo, &ruta, titulo, &det, ip, ua);
        record(conn, &entry)?;
        return Ok(json!({ "ok": true }));
    }
    let titulo = route_label(&ruta);
    if titulo.is_empty() {
        return Err(AppError::bad("Ruta de actividad no válida"));
    }
    let entry = actor_entry(user, tipo, &ruta, titulo, &detalle, ip, ua);
    record(conn, &entry)?;
    Ok(json!({ "ok": true }))
}

fn text_value(value: Option<&Value>) -> String {
    value.map(|v| js_to_string(Some(v))).unwrap_or_default().trim().to_string()
}

fn add_time_filters(sql: &mut String, args: &mut Vec<String>, desde: &str, hasta: &str) {
    if !desde.is_empty() {
        sql.push_str(" AND ts >= ?");
        args.push(desde.to_string());
    }
    if !hasta.is_empty() {
        sql.push_str(" AND ts < ?");
        args.push(hasta.to_string());
    }
}

pub fn activity_log_data(conn: &Connection, payload: &Value) -> AppResult<Value> {
    ensure_schema(conn)?;
    let p = payload.as_object();
    let usuario = text_value(p.and_then(|m| m.get("usuario"))).to_lowercase();
    let ip = text_value(p.and_then(|m| m.get("ip")));
    let desde = text_value(p.and_then(|m| m.get("desde")));
    let hasta = text_value(p.and_then(|m| m.get("hasta")));
    if usuario.is_empty() && ip.is_empty() {
        return Err(AppError::bad("Indica el usuario para consultar su recorrido"));
    }

    let mut combined: Vec<(String, u8, i64, Value)> = Vec::new();

    if !usuario.is_empty() {
        let mut sql = String::from(
            "SELECT id, user_id, usuario, nombre, rol, tipo, ruta, titulo, detalle, ip, user_agent, ts
             FROM activity_log WHERE usuario = ? COLLATE NOCASE",
        );
        let mut args = vec![usuario.clone()];
        add_time_filters(&mut sql, &mut args, &desde, &hasta);
        sql.push_str(" ORDER BY ts ASC, id ASC LIMIT 2000");
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args.iter()), |row| {
            let ts: String = row.get(11).unwrap_or_default();
            let id: i64 = row.get(0).unwrap_or(0);
            let ua: String = row.get(10).unwrap_or_default();
            let tipo: String = row.get(5).unwrap_or_default();
            Ok((ts.clone(), id, json!({
                "id": format!("a{id}"),
                "fuente": "actividad",
                "userId": row.get::<_, String>(1).unwrap_or_default(),
                "usuario": row.get::<_, String>(2).unwrap_or_default(),
                "nombre": row.get::<_, String>(3).unwrap_or_default(),
                "rol": row.get::<_, String>(4).unwrap_or_default(),
                "tipo": tipo,
                "ruta": row.get::<_, String>(6).unwrap_or_default(),
                "titulo": row.get::<_, String>(7).unwrap_or_default(),
                "detalle": row.get::<_, String>(8).unwrap_or_default(),
                "ip": row.get::<_, String>(9).unwrap_or_default(),
                "dispositivo": device_label(&ua),
                "userAgent": ua,
                "ts": ts
            })))
        })?;
        for (ts, id, value) in rows.filter_map(Result::ok) {
            combined.push((ts, 1, id, value));
        }
    }

    let mut login_sql = String::from(
        "SELECT id, user_id, usuario, nombre, rol, ok, motivo, ip, user_agent, ts FROM login_log WHERE ",
    );
    let mut login_args: Vec<String> = Vec::new();
    let mut conditions: Vec<&str> = Vec::new();
    if !usuario.is_empty() {
        conditions.push("usuario = ? COLLATE NOCASE");
        login_args.push(usuario.clone());
    }
    if !ip.is_empty() {
        conditions.push("ip = ?");
        login_args.push(ip.clone());
    }
    login_sql.push_str(&conditions.join(" OR "));
    add_time_filters(&mut login_sql, &mut login_args, &desde, &hasta);
    login_sql.push_str(" ORDER BY ts ASC, id ASC LIMIT 2000");
    let mut stmt = conn.prepare(&login_sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(login_args.iter()), |row| {
        let ts: String = row.get(9).unwrap_or_default();
        let id: i64 = row.get(0).unwrap_or(0);
        let ok_int: i64 = row.get(5).unwrap_or(0);
        let ok = ok_int != 0;
        let ua: String = row.get(8).unwrap_or_default();
        let motivo: String = row.get(6).unwrap_or_default();
        Ok((ts.clone(), id, json!({
            "id": format!("l{id}"),
            "fuente": "login",
            "userId": row.get::<_, String>(1).unwrap_or_default(),
            "usuario": row.get::<_, String>(2).unwrap_or_default(),
            "nombre": row.get::<_, String>(3).unwrap_or_default(),
            "rol": row.get::<_, String>(4).unwrap_or_default(),
            "tipo": if ok { "login" } else { "login_fail" },
            "ruta": "",
            "titulo": if ok { "Inició sesión" } else { "Intento de acceso fallido" },
            "detalle": if ok { String::new() } else { motivo.clone() },
            "motivo": motivo,
            "ip": row.get::<_, String>(7).unwrap_or_default(),
            "dispositivo": device_label(&ua),
            "userAgent": ua,
            "ts": ts
        })))
    })?;
    for (ts, id, value) in rows.filter_map(Result::ok) {
        combined.push((ts, 0, id, value));
    }

    combined.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    let items: Vec<Value> = combined.into_iter().map(|(_, _, _, v)| v).collect();
    let navegaciones = items.iter().filter(|v| v["tipo"] == "nav").count();
    let bloqueos = items.iter().filter(|v| v["tipo"] == "denied" || v["tipo"] == "login_fail").count();

    Ok(json!({
        "ok": true,
        "usuario": usuario,
        "items": items,
        "resumen": {
            "total": items.len(),
            "navegaciones": navegaciones,
            "bloqueos": bloqueos
        }
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Map;

    fn actor() -> PublicUser {
        PublicUser {
            id: "USR-1".into(),
            usuario: "ana".into(),
            nombre: "Ana Prueba".into(),
            email: "ana@test.co".into(),
            rol: "ventas".into(),
            rol_label: "Ventas".into(),
            is_super: false,
            invitado: false,
            reunion_id: String::new(),
            acceso_hasta: String::new(),
            acceso_vencido: false,
            activo: true,
            permisos: Map::new(),
            debe_cambiar: false,
            temporal: false,
            tema: json!({}),
            creado: String::new(),
            actualizado: String::new(),
            ultimo_acceso: String::new(),
            avatar: String::new(),
        }
    }

    #[test]
    fn registra_recorrido_y_rechaza_rutas_desconocidas() {
        let conn = Connection::open_in_memory().unwrap();
        ensure_schema(&conn).unwrap();
        crate::login_log::ensure_schema(&conn).unwrap();
        let user = actor();
        assert_eq!(track(&conn, &json!({"tipo":"nav","ruta":"clients"}), &user, "10.0.0.2", "Mozilla/5.0").unwrap()["ok"], true);
        assert_eq!(track(&conn, &json!({"tipo":"nav","ruta":"legal","detalle":"ACC-7"}), &user, "10.0.0.2", "Mozilla/5.0").unwrap()["ok"], true);
        assert!(track(&conn, &json!({"tipo":"nav","ruta":"<script>"}), &user, "10.0.0.2", "Mozilla/5.0").is_err());
        record_denied(&conn, &user, "usersData", "Solo super usuario", "10.0.0.2", "Mozilla/5.0");
        record_logout(&conn, &user, "10.0.0.2", "Mozilla/5.0");
        let data = activity_log_data(&conn, &json!({"usuario":"ANA"})).unwrap();
        assert_eq!(data["resumen"]["total"], 4);
        assert_eq!(data["resumen"]["navegaciones"], 2);
        assert_eq!(data["resumen"]["bloqueos"], 1);
        let tipos: Vec<&str> = data["items"].as_array().unwrap().iter().map(|v| v["tipo"].as_str().unwrap()).collect();
        assert_eq!(tipos, vec!["nav", "nav", "denied", "logout"]);
        assert_eq!(data["items"][1]["titulo"], "Jurídico");
        assert_eq!(data["items"][1]["detalle"], "ACC-7");
    }
}
