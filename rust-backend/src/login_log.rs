use rusqlite::Connection;
use serde_json::{Value, json};

use crate::admin_ops::date_only;
use crate::error::AppResult;
use crate::settings::now_iso;
use crate::users::{js_to_string, js_truthy};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS login_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL DEFAULT '',
  usuario    TEXT NOT NULL DEFAULT '',
  nombre     TEXT NOT NULL DEFAULT '',
  rol        TEXT NOT NULL DEFAULT '',
  ok         INTEGER NOT NULL DEFAULT 1,
  motivo     TEXT NOT NULL DEFAULT '',
  ip         TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  ts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_log_ts ON login_log(ts);
CREATE INDEX IF NOT EXISTS idx_login_log_user ON login_log(usuario);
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

pub struct Attempt<'a> {
    pub user_id: &'a str,
    pub usuario: &'a str,
    pub nombre: &'a str,
    pub rol: &'a str,
    pub ok: bool,
    pub motivo: &'a str,
    pub ip: &'a str,
    pub user_agent: &'a str,
}

pub fn record(conn: &Connection, attempt: &Attempt<'_>) -> rusqlite::Result<()> {
    ensure_schema(conn)?;
    let usuario = clip(attempt.usuario, 80).to_lowercase();
    conn.execute(
        "INSERT INTO login_log (user_id, usuario, nombre, rol, ok, motivo, ip, user_agent, ts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![
            clip(attempt.user_id, 80),
            usuario,
            clip(attempt.nombre, 120),
            clip(attempt.rol, 40),
            if attempt.ok { 1 } else { 0 },
            clip(attempt.motivo, 60),
            clip(attempt.ip, 80),
            clip(attempt.user_agent, 300),
            now_iso()
        ],
    )?;
    Ok(())
}

pub fn device_label(user_agent: &str) -> String {
    let ua = user_agent.trim();
    if ua.is_empty() {
        return "Desconocido".to_string();
    }
    let lower = ua.to_lowercase();
    let navegador = if lower.contains("edg/") || lower.contains("edge/") {
        Some("Microsoft Edge")
    } else if lower.contains("opr/") || lower.contains("opera") {
        Some("Opera")
    } else if lower.contains("brave") {
        Some("Brave")
    } else if lower.contains("firefox/") || lower.contains("fxios/") {
        Some("Firefox")
    } else if lower.contains("chrome/") || lower.contains("crios/") {
        Some("Chrome")
    } else if lower.contains("safari/") {
        Some("Safari")
    } else if lower.contains("curl/") {
        Some("curl")
    } else if lower.contains("python") {
        Some("Python")
    } else {
        None
    };
    let sistema = if lower.contains("iphone") || lower.contains("ipad") || lower.contains("ipod") {
        Some("iOS")
    } else if lower.contains("android") {
        Some("Android")
    } else if lower.contains("windows") {
        Some("Windows")
    } else if lower.contains("cros") {
        Some("ChromeOS")
    } else if lower.contains("mac os x") || lower.contains("macintosh") {
        Some("macOS")
    } else if lower.contains("linux") {
        Some("Linux")
    } else {
        None
    };
    match (navegador, sistema) {
        (Some(n), Some(s)) => format!("{n} · {s}"),
        (Some(n), None) => n.to_string(),
        (None, Some(s)) => format!("Navegador · {s}"),
        (None, None) => "Otro".to_string(),
    }
}

fn limit_of(value: Option<&Value>) -> i64 {
    let n = match value {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(0.0),
        Some(Value::Bool(_)) => 1.0,
        _ => 0.0,
    };
    let base = if n == 0.0 || !n.is_finite() { 300.0 } else { (n + 0.5).floor() };
    base.min(5000.0).max(1.0) as i64
}

fn riesgo_alertas(ok: bool, motivo: &str, ip: &str, ip_conocida: bool, equipo_conocido: bool, fallas_ip: i64, fallas_usuario: i64, historial: bool) -> Vec<String> {
    let mut alertas: Vec<String> = Vec::new();
    if ok {
        if !historial {
            return alertas;
        }
        if !ip.is_empty() && !ip_conocida {
            alertas.push("IP nueva para este usuario".to_string());
        }
        if !equipo_conocido {
            alertas.push("Dispositivo nuevo".to_string());
        }
        return alertas;
    }
    let max_fallas = fallas_ip.max(fallas_usuario);
    if motivo == "bloqueado" {
        alertas.push("Origen bloqueado por demasiados intentos".to_string());
    } else if max_fallas >= 5 {
        alertas.push(format!("{max_fallas} intentos fallidos en 15 minutos"));
    } else if max_fallas >= 3 {
        alertas.push(format!("{max_fallas} intentos fallidos en 15 minutos"));
    }
    if motivo == "usuario_no_existe" {
        alertas.push("Usuario no registrado".to_string());
    }
    if !ip.is_empty() && !ip_conocida {
        alertas.push("Origen desconocido".to_string());
    }
    if ip.is_empty() {
        alertas.push("Sin IP registrada".to_string());
    }
    if alertas.is_empty() {
        alertas.push("Intento fallido".to_string());
    }
    alertas
}

fn riesgo_nivel(ok: bool, motivo: &str, ip: &str, ip_conocida: bool, equipo_conocido: bool, fallas_ip: i64, fallas_usuario: i64, historial: bool) -> &'static str {
    if ok {
        if !historial {
            return "bajo";
        }
        let nuevas = usize::from(!ip.is_empty() && !ip_conocida) + usize::from(!equipo_conocido);
        return if nuevas >= 2 { "alto" } else if nuevas == 1 { "medio" } else { "bajo" };
    }
    let max_fallas = fallas_ip.max(fallas_usuario);
    if motivo == "bloqueado" || max_fallas >= 5 {
        "critico"
    } else if max_fallas >= 3 || motivo == "usuario_no_existe" || (!ip.is_empty() && !ip_conocida) {
        "alto"
    } else {
        "medio"
    }
}

pub fn login_log_data(conn: &Connection, payload: &Value) -> AppResult<Value> {
    ensure_schema(conn)?;
    let p = payload.as_object();
    let get = |key: &str| p.and_then(|m| m.get(key));
    let mut where_parts: Vec<&str> = Vec::new();
    let mut args: Vec<String> = Vec::new();

    let resultado = if js_truthy(get("resultado")) { js_to_string(get("resultado")).trim().to_lowercase() } else { String::new() };
    match resultado.as_str() {
        "ok" | "exitoso" | "exitosos" | "1" | "true" => where_parts.push("ok = 1"),
        "fallo" | "fallido" | "fallidos" | "error" | "0" | "false" => where_parts.push("ok = 0"),
        _ => {}
    }
    if js_truthy(get("usuario")) {
        where_parts.push("l.usuario = ? COLLATE NOCASE");
        args.push(js_to_string(get("usuario")).trim().to_string());
    }
    if js_truthy(get("q")) {
        let pattern = format!("%{}%", js_to_string(get("q")).trim());
        where_parts.push("(l.usuario LIKE ? OR l.nombre LIKE ? OR l.rol LIKE ? OR l.ip LIKE ? OR l.motivo LIKE ? OR l.user_agent LIKE ?)");
        for _ in 0..6 {
            args.push(pattern.clone());
        }
    }
    let desde = date_only(get("desde"));
    if !desde.is_empty() {
        where_parts.push("substr(l.ts,1,10) >= ?");
        args.push(desde);
    }
    let hasta = date_only(get("hasta"));
    if !hasta.is_empty() {
        where_parts.push("substr(l.ts,1,10) <= ?");
        args.push(hasta);
    }
    let where_sql = if where_parts.is_empty() { String::new() } else { format!(" WHERE {}", where_parts.join(" AND ")) };
    let limit = limit_of(get("limit"));

    let total: i64 = conn
        .query_row(&format!("SELECT COUNT(*) FROM login_log l{where_sql}"), rusqlite::params_from_iter(args.iter()), |row| row.get(0))
        .unwrap_or(0);

    let sql = format!(
        "SELECT l.id, l.user_id, l.usuario, l.nombre, l.rol, l.ok, l.motivo, l.ip, l.user_agent, l.ts,
                CASE WHEN l.ip <> '' AND EXISTS (
                    SELECT 1 FROM login_log k WHERE k.ok = 1 AND k.ip = l.ip AND k.usuario = l.usuario COLLATE NOCASE AND k.id < l.id
                ) THEN 1 ELSE 0 END AS ip_conocida,
                CASE WHEN l.user_agent <> '' AND EXISTS (
                    SELECT 1 FROM login_log k WHERE k.ok = 1 AND k.user_agent = l.user_agent AND k.usuario = l.usuario COLLATE NOCASE AND k.id < l.id
                ) THEN 1 ELSE 0 END AS equipo_conocido,
                (SELECT COUNT(*) FROM login_log f WHERE f.ok = 0 AND f.ip <> '' AND f.ip = l.ip
                    AND julianday(f.ts) >= julianday(l.ts) - (15.0 / 1440.0) AND julianday(f.ts) <= julianday(l.ts)) AS fallas_ip,
                (SELECT COUNT(*) FROM login_log f WHERE f.ok = 0 AND f.usuario <> '' AND f.usuario = l.usuario COLLATE NOCASE
                    AND julianday(f.ts) >= julianday(l.ts) - (15.0 / 1440.0) AND julianday(f.ts) <= julianday(l.ts)) AS fallas_usuario,
                CASE WHEN EXISTS (
                    SELECT 1 FROM login_log k WHERE k.ok = 1 AND k.usuario = l.usuario COLLATE NOCASE AND k.id < l.id
                ) THEN 1 ELSE 0 END AS usuario_con_historial
         FROM login_log l{where_sql} ORDER BY l.ts DESC, l.id DESC LIMIT {limit}"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args.iter()), |row| {
        let user_agent: String = row.get(8).unwrap_or_default();
        let ok_int: i64 = row.get(5).unwrap_or(0);
        let motivo: String = row.get(6).unwrap_or_default();
        let ip: String = row.get(7).unwrap_or_default();
        let ip_conocida = row.get::<_, i64>(10).unwrap_or(0) != 0;
        let equipo_conocido = row.get::<_, i64>(11).unwrap_or(0) != 0;
        let fallas_ip = row.get::<_, i64>(12).unwrap_or(0);
        let fallas_usuario = row.get::<_, i64>(13).unwrap_or(0);
        let historial = row.get::<_, i64>(14).unwrap_or(0) != 0;
        Ok(json!({
            "id": row.get::<_, i64>(0).unwrap_or(0),
            "userId": row.get::<_, String>(1).unwrap_or_default(),
            "usuario": row.get::<_, String>(2).unwrap_or_default(),
            "nombre": row.get::<_, String>(3).unwrap_or_default(),
            "rol": row.get::<_, String>(4).unwrap_or_default(),
            "ok": ok_int != 0,
            "motivo": motivo,
            "ip": ip,
            "dispositivo": device_label(&user_agent),
            "userAgent": user_agent,
            "ts": row.get::<_, String>(9).unwrap_or_default(),
            "ipConocida": ip_conocida,
            "equipoConocido": equipo_conocido,
            "fallasIp15m": fallas_ip,
            "fallasUsuario15m": fallas_usuario,
            "riesgo": riesgo_nivel(ok_int != 0, &motivo, &ip, ip_conocida, equipo_conocido, fallas_ip, fallas_usuario, historial),
            "alertas": riesgo_alertas(ok_int != 0, &motivo, &ip, ip_conocida, equipo_conocido, fallas_ip, fallas_usuario, historial),
            "origen": if ip.is_empty() { "sin_ip" } else if ip_conocida { "conocido" } else { "nuevo" }
        }))
    })?;
    let items: Vec<Value> = rows.filter_map(Result::ok).collect();
    let mostrados = items.len();

    let resumen: (i64, i64, i64, i64) = conn
        .query_row(
            "SELECT COUNT(*),
                    COALESCE(SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END), 0),
                    COUNT(DISTINCT CASE WHEN usuario <> '' THEN usuario END)
             FROM login_log",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .unwrap_or((0, 0, 0, 0));
    let ultimo: String = conn.query_row("SELECT COALESCE(MAX(ts), '') FROM login_log", [], |row| row.get(0)).unwrap_or_default();
    let ultimo_exitoso: String = conn
        .query_row("SELECT COALESCE(MAX(ts), '') FROM login_log WHERE ok = 1", [], |row| row.get(0))
        .unwrap_or_default();

    let mut user_stmt = conn.prepare(
        "SELECT usuario, MAX(nombre), MAX(rol), MAX(user_id), COUNT(*),
                COALESCE(SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END), 0),
                MAX(ts), COALESCE(MAX(CASE WHEN ok = 1 THEN ts ELSE '' END), '')
         FROM login_log WHERE usuario <> '' GROUP BY usuario ORDER BY MAX(ts) DESC LIMIT 200",
    )?;
    let por_usuario: Vec<Value> = user_stmt
        .query_map([], |row| {
            Ok(json!({
                "usuario": row.get::<_, String>(0).unwrap_or_default(),
                "nombre": row.get::<_, String>(1).unwrap_or_default(),
                "rol": row.get::<_, String>(2).unwrap_or_default(),
                "userId": row.get::<_, String>(3).unwrap_or_default(),
                "total": row.get::<_, i64>(4).unwrap_or(0),
                "exitosos": row.get::<_, i64>(5).unwrap_or(0),
                "fallidos": row.get::<_, i64>(6).unwrap_or(0),
                "ultimo": row.get::<_, String>(7).unwrap_or_default(),
                "ultimoExitoso": row.get::<_, String>(8).unwrap_or_default()
            }))
        })?
        .filter_map(Result::ok)
        .collect();

    let alertas = items.iter().filter(|v| matches!(v["riesgo"].as_str(), Some("alto" | "critico"))).count() as i64;
    let origenes_nuevos = items.iter().filter(|v| v["origen"] == "nuevo").count() as i64;

    Ok(json!({
        "ok": true,
        "items": items,
        "total": total,
        "mostrados": mostrados,
        "limite": limit,
        "resumen": {
            "total": resumen.0,
            "exitosos": resumen.1,
            "fallidos": resumen.2,
            "usuarios": resumen.3,
            "ultimo": ultimo,
            "ultimoExitoso": ultimo_exitoso,
            "alertas": alertas,
            "origenesNuevos": origenes_nuevos
        },
        "porUsuario": por_usuario
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn attempt<'a>(usuario: &'a str, ok: bool, motivo: &'a str, ua: &'a str) -> Attempt<'a> {
        Attempt {
            user_id: if ok { "USR-1" } else { "" },
            usuario,
            nombre: if ok { "Ana Prueba" } else { "" },
            rol: if ok { "ventas" } else { "" },
            ok,
            motivo,
            ip: "10.0.0.7",
            user_agent: ua,
        }
    }

    #[test]
    fn registra_y_filtra_intentos_de_sesion() {
        let conn = Connection::open_in_memory().unwrap();
        ensure_schema(&conn).unwrap();
        record(&conn, &attempt("Ana", true, "", "Mozilla/5.0 (Windows NT 10.0) Chrome/143.0 Safari/537.36")).unwrap();
        record(&conn, &attempt("ana", false, "clave_incorrecta", "Mozilla/5.0 (Linux; Android 15) Firefox/140.0")).unwrap();
        record(&conn, &attempt("intruso", false, "usuario_no_existe", "")).unwrap();

        let todo = login_log_data(&conn, &json!({})).unwrap();
        assert_eq!(todo["resumen"]["total"], 3);
        assert_eq!(todo["resumen"]["exitosos"], 1);
        assert_eq!(todo["resumen"]["fallidos"], 2);
        assert_eq!(todo["resumen"]["usuarios"], 2);
        assert_eq!(todo["items"].as_array().unwrap().len(), 3);
        assert_eq!(todo["items"][0]["usuario"], "intruso");
        assert_eq!(todo["items"][0]["motivo"], "usuario_no_existe");
        assert_eq!(todo["items"][1]["usuario"], "ana");
        assert_eq!(todo["items"][1]["motivo"], "clave_incorrecta");
        assert_eq!(todo["items"][2]["usuario"], "ana");
        assert_eq!(todo["items"][2]["ok"], true);
        assert_eq!(todo["items"][0]["riesgo"], "alto");
        assert_eq!(todo["items"][0]["origen"], "nuevo");
        assert_eq!(todo["items"][1]["riesgo"], "medio");
        assert_eq!(todo["items"][2]["riesgo"], "bajo");
        assert!(todo["resumen"]["alertas"].as_i64().unwrap_or(0) >= 1);

        let fallos = login_log_data(&conn, &json!({"resultado": "fallidos", "usuario": "ANA"})).unwrap();
        assert_eq!(fallos["total"], 1);
        assert_eq!(fallos["items"][0]["ok"], false);
        assert_eq!(fallos["items"][0]["motivo"], "clave_incorrecta");

        let busqueda = login_log_data(&conn, &json!({"q": "Android"})).unwrap();
        assert_eq!(busqueda["total"], 1);
        assert_eq!(busqueda["items"][0]["dispositivo"], "Firefox · Android");
        assert_eq!(busqueda["porUsuario"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn etiquetas_de_dispositivo_legibles() {
        assert_eq!(device_label(""), "Desconocido");
        assert_eq!(device_label("Mozilla/5.0 (Windows NT 10.0) Chrome/143.0 Safari/537.36"), "Chrome · Windows");
        assert_eq!(device_label("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1"), "Safari · macOS");
        assert_eq!(device_label("Mozilla/5.0 (Linux; Android 15) Chrome/143.0 Mobile Safari/537.36"), "Chrome · Android");
        assert_eq!(device_label("Mozilla/5.0 (X11; CrOS x86_64) Chrome/143.0 Safari/537.36"), "Chrome · ChromeOS");
        assert_eq!(device_label("curl/8.5.0"), "curl");
    }
}
