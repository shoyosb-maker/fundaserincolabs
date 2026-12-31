use std::collections::BTreeSet;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::StatusCode;
use rand::Rng;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::accounts::{RowMap, map_num, map_str, row_to_map, visible_accounts};
use crate::agenda::{fecha_iso_valida, puede_eliminar, url_valida};
use crate::audit::log_audit;
use crate::error::{AppError, AppResult};
use crate::settings::now_iso;
use crate::users::{PublicUser, can_access_all};
use crate::util::{base36, num_value, p_has, p_str, text};

const LIBRARY_CATEGORIAS: [&str; 12] = [
    "Guía de ventas", "Producto", "Precios y cotizaciones", "Objeciones",
    "Procesos internos", "Plantillas", "Capacitación", "Marketing",
    "Demos interactivas", "Portafolio y marca", "Propuestas", "Otro",
];
const LIBRARY_TIPOS: [&str; 5] = ["guia", "documento", "video", "enlace", "plantilla"];
const PROJECT_ESTADOS: [&str; 3] = ["pendiente", "vigente", "finalizado"];

fn forbidden(message: &str) -> AppError {
    AppError { status: StatusCode::FORBIDDEN, message: message.to_string() }
}

fn lista_etiquetas(raw: &str) -> Vec<String> {
    let mut out: Vec<String> = raw
        .split([',', ';', '\n'])
        .map(|part| part.trim().to_string())
        .filter(|part| !part.is_empty())
        .collect();
    out.truncate(12);
    out
}

fn valor_js(payload: &Value, key: &str) -> String {
    match payload.get(key) {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => String::new(),
    }
}

fn bandera_por_defecto_verdadera(payload: &Value, key: &str) -> bool {
    !(matches!(payload.get(key), Some(Value::Bool(false)))
        || matches!(payload.get(key), Some(Value::String(s)) if s == "false"))
}

fn random_tail4() -> String {
    let n: u32 = rand::thread_rng().gen_range(0..1_679_616);
    let raw = base36(n as u128).to_uppercase();
    if raw.len() >= 4 { raw.chars().take(4).collect() } else { format!("{raw:0>4}") }
}

fn nuevo_id(prefijo: &str) -> String {
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    format!("{prefijo}-{}{}", base36(millis).to_uppercase(), random_tail4())
}

fn actor_label(actor: Option<&PublicUser>) -> String {
    match actor {
        Some(u) if !u.nombre.is_empty() => u.nombre.clone(),
        Some(u) => u.usuario.clone(),
        None => String::new(),
    }
}

fn project_public(row: &RowMap) -> Value {
    let estado_raw = map_str(row, "estado");
    let estado = if PROJECT_ESTADOS.contains(&estado_raw.as_str()) { estado_raw } else { "vigente".to_string() };
    let resultados: Vec<String> = map_str(row, "resultados")
        .split('\n')
        .map(|line| line.trim().to_string())
        .filter(|line| !line.is_empty())
        .collect();
    let valor = map_num(row, "valor");
    json!({
        "id": map_str(row, "id"),
        "titulo": map_str(row, "titulo"),
        "cliente": map_str(row, "cliente"),
        "cuentaId": map_str(row, "account_id"),
        "sector": map_str(row, "sector"),
        "ciudad": map_str(row, "ciudad"),
        "departamento": map_str(row, "departamento"),
        "fecha": map_str(row, "fecha"),
        "estado": estado,
        "resumen": map_str(row, "resumen"),
        "resultados": resultados,
        "servicios": lista_etiquetas(&map_str(row, "servicios")),
        "valor": if valor == 0.0 { 0.0 } else { valor },
        "enlace": map_str(row, "enlace"),
        "destacado": map_num(row, "destacado") != 0.0,
        "creadoPor": map_str(row, "creado_por"),
        "creadoPorId": map_str(row, "creado_por_id"),
        "creado": map_str(row, "creado"),
        "actualizado": map_str(row, "actualizado")
    })
}

fn total_valor(proyectos: &[Value]) -> f64 {
    let total: f64 = proyectos.iter().map(|p| p.get("valor").and_then(Value::as_f64).unwrap_or(0.0)).sum();
    if total == 0.0 { 0.0 } else { total }
}

pub fn projects_data(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let mut stmt = conn.prepare(
        "SELECT * FROM projects WHERE is_demo = ?
         ORDER BY CASE estado WHEN 'vigente' THEN 0 WHEN 'pendiente' THEN 1 ELSE 2 END,
         destacado DESC, fecha DESC, titulo COLLATE NOCASE",
    )?;
    let rows: Vec<RowMap> = stmt.query_map([flag], row_to_map)?.filter_map(Result::ok).collect();
    let proyectos: Vec<Value> = rows.iter().map(project_public).collect();
    let mut sectores_set: BTreeSet<String> = BTreeSet::new();
    for p in &proyectos {
        if let Some(s) = p.get("sector").and_then(Value::as_str) {
            if !s.is_empty() {
                sectores_set.insert(s.to_string());
            }
        }
    }
    let sectores: Vec<String> = sectores_set.into_iter().collect();
    let count_estado = |estado: &str| -> usize {
        proyectos.iter().filter(|p| p.get("estado").and_then(Value::as_str) == Some(estado)).count()
    };
    let destacados = proyectos.iter().filter(|p| p.get("destacado").and_then(Value::as_bool).unwrap_or(false)).count();
    let valor_total = total_valor(&proyectos);
    let clientes: Vec<Value> = visible_accounts(conn, actor, flag)?
        .iter()
        .map(|a| {
            json!({
                "id": map_str(a, "id"),
                "nombre": map_str(a, "nombre"),
                "ciudad": map_str(a, "ciudad"),
                "estado": map_str(a, "estado")
            })
        })
        .collect();
    Ok(json!({
        "ok": true,
        "proyectos": proyectos,
        "sectores": sectores,
        "stats": {
            "total": proyectos.len(),
            "vigentes": count_estado("vigente"),
            "pendientes": count_estado("pendiente"),
            "finalizados": count_estado("finalizado"),
            "sectores": sectores.len(),
            "destacados": destacados,
            "valor": valor_total
        },
        "clientes": clientes,
        "yo": actor.map(|u| u.id.clone()).unwrap_or_default(),
        "puedeEditar": actor.map(|u| can_access_all(u, &["projects", "edit"])).unwrap_or(false),
        "puedeBorrar": actor.map(|u| can_access_all(u, &["projects", "delete"])).unwrap_or(false)
    }))
}

pub fn save_project(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let id_pedido = p_str(p, "id").trim().to_string();
    let previa: Option<RowMap> = if !id_pedido.is_empty() {
        conn.query_row("SELECT * FROM projects WHERE id = ? AND is_demo = ?", rusqlite::params![id_pedido, flag], row_to_map).optional()?
    } else {
        None
    };
    if !id_pedido.is_empty() && previa.is_none() {
        return Err(AppError::bad("Proyecto no encontrado"));
    }
    let titulo = text(&p_str(p, "titulo"), 140);
    if titulo.chars().count() < 3 {
        return Err(AppError::bad("Escribe el nombre del proyecto"));
    }
    let resumen = text(&p_str(p, "resumen"), 2000);
    if resumen.chars().count() < 10 {
        return Err(AppError::bad("Escribe un resumen de lo que se hizo en el proyecto"));
    }
    let account_id = p_str(p, "accountId").trim().to_string();
    let mut cliente = text(&p_str(p, "cliente"), 140);
    let mut ciudad = text(&p_str(p, "ciudad"), 80);
    let mut departamento = text(&p_str(p, "departamento"), 60);
    if !account_id.is_empty() {
        let visibles: std::collections::HashSet<String> = visible_accounts(conn, actor, flag)?.iter().map(|a| map_str(a, "id")).collect();
        if !visibles.contains(&account_id) {
            return Err(AppError::bad("Ese cliente no está en tu cartera"));
        }
        let row: Option<(String, String, String)> = conn
            .query_row(
                "SELECT COALESCE(nombre,''), COALESCE(ciudad,''), COALESCE(estado,'') FROM accounts WHERE id = ?",
                [&account_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        if let Some((nombre, ciudad_acc, estado_acc)) = row {
            if !nombre.is_empty() {
                cliente = nombre;
            }
            if ciudad.is_empty() {
                ciudad = ciudad_acc;
            }
            if departamento.is_empty() {
                departamento = estado_acc;
            }
        }
    }
    let fecha_presente = p_has(p, "fecha");
    let fecha_valor = p.get("fecha");
    let fecha_es_vacia_o_ausente = !fecha_presente || matches!(fecha_valor, Some(Value::String(s)) if s.is_empty()) || matches!(fecha_valor, Some(Value::Null));
    let fecha = if fecha_es_vacia_o_ausente {
        previa.as_ref().map(|r| map_str(r, "fecha")).unwrap_or_default()
    } else {
        fecha_iso_valida(&p_str(p, "fecha"))
    };
    let fecha_truthy = match fecha_valor {
        None | Some(Value::Null) => false,
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) != 0.0,
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    };
    if fecha_truthy && fecha.is_empty() {
        return Err(AppError::bad("Elige una fecha válida para el proyecto"));
    }
    let enlace = text(&p_str(p, "enlace"), 500);
    if !enlace.is_empty() && !url_valida(&enlace) {
        return Err(AppError::bad("El enlace del proyecto debe empezar por http:// o https://"));
    }
    let valor_num = num_value(p.get("valor")).round().clamp(0.0, 999_999_999.0) as i64;
    let destacado = bandera_por_defecto_verdadera(p, "destacado");
    let estado_pedido = p_str(p, "estado");
    let estado = if PROJECT_ESTADOS.contains(&estado_pedido.as_str()) {
        estado_pedido
    } else if let Some(prev) = &previa {
        let old = map_str(prev, "estado");
        if PROJECT_ESTADOS.contains(&old.as_str()) { old } else { "vigente".to_string() }
    } else {
        "vigente".to_string()
    };
    let now = now_iso();
    let id = match &previa {
        Some(row) => map_str(row, "id"),
        None => nuevo_id("PRY"),
    };
    let servicios = lista_etiquetas(&p_str(p, "servicios")).join(", ");
    let resultados = text(&p_str(p, "resultados"), 4000);
    let sector = text(&p_str(p, "sector"), 80);
    if previa.is_some() {
        conn.execute(
            "UPDATE projects SET titulo = ?, cliente = ?, account_id = ?, sector = ?, ciudad = ?,
             departamento = ?, fecha = ?, estado = ?, resumen = ?, resultados = ?, servicios = ?,
             valor = ?, enlace = ?, destacado = ?, actualizado = ? WHERE id = ?",
            rusqlite::params![
                titulo, cliente, account_id, sector, ciudad, departamento, fecha, estado, resumen,
                resultados, servicios, valor_num, enlace, if destacado { 1 } else { 0 }, now, id
            ],
        )?;
    } else {
        conn.execute(
            "INSERT INTO projects (id, titulo, cliente, account_id, sector, ciudad, departamento,
             fecha, estado, resumen, resultados, servicios, valor, enlace, destacado, creado_por_id,
             creado_por, creado, actualizado, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                id, titulo, cliente, account_id, sector, ciudad, departamento, fecha, estado, resumen,
                resultados, servicios, valor_num, enlace, if destacado { 1 } else { 0 },
                actor.map(|u| u.id.clone()).unwrap_or_default(), actor_label(actor), now, now, flag
            ],
        )?;
    }
    let accion = if previa.is_some() { "editar" } else { "crear" };
    log_audit(conn, actor, accion, "proyecto", &id, &titulo);
    let row = conn.query_row("SELECT * FROM projects WHERE id = ?", [&id], row_to_map)?;
    Ok(json!({ "ok": true, "id": id, "proyecto": project_public(&row) }))
}

pub fn delete_project(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let id = p_str(payload, "id");
    let row: Option<RowMap> = conn
        .query_row("SELECT * FROM projects WHERE id = ? AND is_demo = ?", rusqlite::params![id, flag], row_to_map)
        .optional()?;
    let Some(row) = row else {
        return Err(AppError::bad("Proyecto no encontrado"));
    };
    if !puede_eliminar(actor, &row, "projects") {
        return Err(forbidden("Solo quien creó el proyecto o un administrador puede eliminarlo"));
    }
    let row_id = map_str(&row, "id");
    conn.execute("DELETE FROM projects WHERE id = ?", [&row_id])?;
    log_audit(conn, actor, "eliminar", "proyecto", &row_id, &map_str(&row, "titulo"));
    Ok(json!({ "ok": true, "id": row_id }))
}

fn library_public(row: &RowMap) -> Value {
    let categoria = {
        let v = map_str(row, "categoria");
        if v.is_empty() { "Otro".to_string() } else { v }
    };
    let tipo = {
        let v = map_str(row, "tipo");
        if v.is_empty() { "guia".to_string() } else { v }
    };
    json!({
        "id": map_str(row, "id"),
        "titulo": map_str(row, "titulo"),
        "categoria": categoria,
        "tipo": tipo,
        "resumen": map_str(row, "resumen"),
        "contenido": map_str(row, "contenido"),
        "enlace": map_str(row, "enlace"),
        "etiquetas": lista_etiquetas(&map_str(row, "etiquetas")),
        "fijado": map_num(row, "fijado") != 0.0,
        "creadoPor": map_str(row, "creado_por"),
        "creadoPorId": map_str(row, "creado_por_id"),
        "creado": map_str(row, "creado"),
        "actualizado": map_str(row, "actualizado")
    })
}

pub fn library_data(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let mut stmt = conn.prepare(
        "SELECT * FROM library_items WHERE is_demo = ? ORDER BY fijado DESC, categoria COLLATE NOCASE, titulo COLLATE NOCASE",
    )?;
    let rows: Vec<RowMap> = stmt.query_map([flag], row_to_map)?.filter_map(Result::ok).collect();
    let items: Vec<Value> = rows.iter().map(library_public).collect();
    let mut categorias_set: BTreeSet<String> = BTreeSet::new();
    for item in &items {
        if let Some(cat) = item.get("categoria").and_then(Value::as_str) {
            if !cat.is_empty() {
                categorias_set.insert(cat.to_string());
            }
        }
    }
    let categorias: Vec<String> = categorias_set.into_iter().collect();
    let fijados = items.iter().filter(|i| i.get("fijado").and_then(Value::as_bool).unwrap_or(false)).count();
    let documentos = items
        .iter()
        .filter(|i| !i.get("contenido").and_then(Value::as_str).unwrap_or("").is_empty())
        .count();
    Ok(json!({
        "ok": true,
        "items": items,
        "categorias": categorias,
        "stats": {
            "total": rows.len(),
            "categorias": categorias.len(),
            "fijados": fijados,
            "documentos": documentos
        },
        "yo": actor.map(|u| u.id.clone()).unwrap_or_default(),
        "puedeEditar": actor.map(|u| can_access_all(u, &["library", "edit"])).unwrap_or(false),
        "puedeBorrar": actor.map(|u| can_access_all(u, &["library", "delete"])).unwrap_or(false)
    }))
}

pub fn save_library_item(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let id_pedido = p_str(p, "id").trim().to_string();
    let previo: Option<RowMap> = if !id_pedido.is_empty() {
        conn.query_row("SELECT * FROM library_items WHERE id = ? AND is_demo = ?", rusqlite::params![id_pedido, flag], row_to_map).optional()?
    } else {
        None
    };
    if !id_pedido.is_empty() && previo.is_none() {
        return Err(AppError::bad("Material no encontrado"));
    }
    let titulo = text(&p_str(p, "titulo"), 140);
    if titulo.chars().count() < 3 {
        return Err(AppError::bad("Escribe el título del material"));
    }
    let categoria_raw = valor_js(p, "categoria");
    let categoria = if LIBRARY_CATEGORIAS.contains(&categoria_raw.as_str()) { categoria_raw } else { "Otro".to_string() };
    let tipo_raw = valor_js(p, "tipo");
    let tipo = if LIBRARY_TIPOS.contains(&tipo_raw.as_str()) { tipo_raw } else { "guia".to_string() };
    let contenido = text(&p_str(p, "contenido"), 20000);
    let enlace = text(&p_str(p, "enlace"), 500);
    if !enlace.is_empty() && !url_valida(&enlace) {
        return Err(AppError::bad("El enlace debe empezar por http:// o https://"));
    }
    if contenido.is_empty() && enlace.is_empty() {
        return Err(AppError::bad("Escribe el contenido o agrega un enlace para consultarlo"));
    }
    let resumen = text(&p_str(p, "resumen"), 300);
    let fijado = bandera_por_defecto_verdadera(p, "fijado");
    let now = now_iso();
    let id = match &previo {
        Some(row) => map_str(row, "id"),
        None => nuevo_id("MAT"),
    };
    let etiquetas = lista_etiquetas(&p_str(p, "etiquetas")).join(", ");
    if previo.is_some() {
        conn.execute(
            "UPDATE library_items SET titulo = ?, categoria = ?, tipo = ?, resumen = ?, contenido = ?,
             enlace = ?, etiquetas = ?, fijado = ?, actualizado = ? WHERE id = ?",
            rusqlite::params![titulo, categoria, tipo, resumen, contenido, enlace, etiquetas, if fijado { 1 } else { 0 }, now, id],
        )?;
    } else {
        conn.execute(
            "INSERT INTO library_items (id, titulo, categoria, tipo, resumen, contenido, enlace,
             etiquetas, fijado, creado_por_id, creado_por, creado, actualizado, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                id, titulo, categoria, tipo, resumen, contenido, enlace, etiquetas, if fijado { 1 } else { 0 },
                actor.map(|u| u.id.clone()).unwrap_or_default(), actor_label(actor), now, now, flag
            ],
        )?;
    }
    let accion = if previo.is_some() { "editar" } else { "crear" };
    log_audit(conn, actor, accion, "material", &id, &titulo);
    let row = conn.query_row("SELECT * FROM library_items WHERE id = ?", [&id], row_to_map)?;
    Ok(json!({ "ok": true, "id": id, "item": library_public(&row) }))
}

pub fn delete_library_item(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let id = p_str(payload, "id");
    let row: Option<RowMap> = conn
        .query_row("SELECT * FROM library_items WHERE id = ? AND is_demo = ?", rusqlite::params![id, flag], row_to_map)
        .optional()?;
    let Some(row) = row else {
        return Err(AppError::bad("Material no encontrado"));
    };
    if !puede_eliminar(actor, &row, "library") {
        return Err(forbidden("Solo quien creó el material o un administrador puede eliminarlo"));
    }
    let row_id = map_str(&row, "id");
    conn.execute("DELETE FROM library_items WHERE id = ?", [&row_id])?;
    log_audit(conn, actor, "eliminar", "material", &row_id, &map_str(&row, "titulo"));
    Ok(json!({ "ok": true, "id": row_id }))
}

/// Siembra en `library_items` el manual y las guías de la Academia Comercial.
/// Inserta una copia real (`is_demo = 0`) y una de simulación (`-SIM`, `is_demo = 1`).
/// Usa INSERT OR IGNORE: nunca pisa ediciones que el equipo haya hecho en el CRM.
pub fn seed_academia_library(conn: &Connection, root: &std::path::Path) {
    let archivo = root.join("server").join("media").join("academia-library.json");
    let Ok(texto) = std::fs::read_to_string(&archivo) else { return; };
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(&texto) else { return; };
    if items.is_empty() {
        return;
    }
    let _ = conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS library_items (
          id            TEXT PRIMARY KEY,
          titulo        TEXT NOT NULL,
          categoria     TEXT NOT NULL DEFAULT 'Guía de ventas',
          tipo          TEXT NOT NULL DEFAULT 'guia',
          resumen       TEXT NOT NULL DEFAULT '',
          contenido     TEXT NOT NULL DEFAULT '',
          enlace        TEXT NOT NULL DEFAULT '',
          etiquetas     TEXT NOT NULL DEFAULT '',
          fijado        INTEGER NOT NULL DEFAULT 0,
          creado_por_id TEXT NOT NULL DEFAULT '',
          creado_por    TEXT NOT NULL DEFAULT '',
          creado        TEXT NOT NULL,
          actualizado   TEXT NOT NULL,
          is_demo       INTEGER NOT NULL DEFAULT 0
        );",
    );
    let ahora = now_iso();
    let mut insertados = 0i64;
    for it in &items {
        let base = it.get("id").and_then(Value::as_str).unwrap_or("").trim().to_string();
        if base.len() != 10 || !base.starts_with("MAT-CAP-") {
            continue;
        }
        let titulo = it.get("titulo").and_then(Value::as_str).unwrap_or("");
        let contenido = it.get("contenido").and_then(Value::as_str).unwrap_or("");
        if titulo.is_empty() || contenido.is_empty() {
            continue;
        }
        let categoria = it.get("categoria").and_then(Value::as_str).unwrap_or("Capacitación");
        let tipo = it.get("tipo").and_then(Value::as_str).unwrap_or("guia");
        let resumen = it.get("resumen").and_then(Value::as_str).unwrap_or("");
        let enlace = it.get("enlace").and_then(Value::as_str).unwrap_or("");
        let etiquetas = it
            .get("etiquetas")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", "))
            .unwrap_or_default();
        let fijado: i64 = if it.get("fijado").and_then(Value::as_bool).unwrap_or(true) { 1 } else { 0 };
        for flag in [0i64, 1i64] {
            let id = if flag == 1 { format!("{base}-SIM") } else { base.clone() };
            if let Ok(cambios) = conn.execute(
                "INSERT OR IGNORE INTO library_items
                 (id, titulo, categoria, tipo, resumen, contenido, enlace, etiquetas, fijado,
                  creado_por_id, creado_por, creado, actualizado, is_demo)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, '', 'Academia Fundaserinco', ?10, ?11, ?12)",
                rusqlite::params![id, titulo, categoria, tipo, resumen, contenido, enlace, etiquetas, fijado, ahora, ahora, flag],
            ) {
                insertados += cambios as i64;
            }
        }
    }
    if insertados > 0 {
        println!("Academia: {insertados} materiales de capacitación sembrados en Material de apoyo.");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fila(pares: &[(&str, Value)]) -> RowMap {
        pares.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
    }

    #[test]
    fn etiquetas_separan_por_coma_punto_y_coma_y_salto_y_limitan_a_doce() {
        assert_eq!(lista_etiquetas(" uno, dos;tres\n cuatro ,, "), vec!["uno", "dos", "tres", "cuatro"]);
        assert!(lista_etiquetas(" , ; \n ").is_empty());
        let muchos = (1..=20).map(|n| format!("t{n}")).collect::<Vec<_>>().join(",");
        let resultado = lista_etiquetas(&muchos);
        assert_eq!(resultado.len(), 12);
        assert_eq!(resultado[0], "t1");
        assert_eq!(resultado[11], "t12");
        assert_eq!(lista_etiquetas("ventas,ventas"), vec!["ventas", "ventas"]);
    }

    #[test]
    fn banderas_por_defecto_solo_se_desactivan_con_false_explicito() {
        let p = json!({});
        assert!(bandera_por_defecto_verdadera(&p, "destacado"));
        assert!(bandera_por_defecto_verdadera(&json!({ "destacado": true }), "destacado"));
        assert!(!bandera_por_defecto_verdadera(&json!({ "destacado": false }), "destacado"));
        assert!(!bandera_por_defecto_verdadera(&json!({ "destacado": "false" }), "destacado"));
        assert!(bandera_por_defecto_verdadera(&json!({ "destacado": "0" }), "destacado"));
        assert!(bandera_por_defecto_verdadera(&json!({ "destacado": null }), "destacado"));
    }

    #[test]
    fn project_public_normaliza_estado_cero_negativo_y_listas() {
        let neg_zero = Value::Number(serde_json::Number::from_f64(-0.0).unwrap());
        let row = fila(&[
            ("id", json!("PRY-1")),
            ("estado", json!("desconocido")),
            ("resultados", json!(" Linea uno \n\n  Linea dos  \n")),
            ("servicios", json!("A, B; C")),
            ("valor", neg_zero),
            ("destacado", json!(1)),
        ]);
        let out = project_public(&row);
        assert_eq!(out["estado"], "vigente");
        assert_eq!(out["resultados"], json!(["Linea uno", "Linea dos"]));
        assert_eq!(out["servicios"], json!(["A", "B", "C"]));
        assert_eq!(out["valor"].as_f64().unwrap().to_bits(), 0.0f64.to_bits());
        assert_eq!(out["destacado"], true);
        assert_eq!(out["creadoPor"], "");
    }

    #[test]
    fn total_valor_devuelve_cero_positivo_si_no_hay_proyectos_o_solo_no_numericos() {
        assert_eq!(total_valor(&[]).to_bits(), 0.0f64.to_bits());
        let mixtos = [json!({ "valor": 10.5 }), json!({ "valor": "texto" }), json!({}), json!({ "valor": 2.25 })];
        assert_eq!(total_valor(&mixtos), 12.75);
        let ceros = [json!({ "valor": -0.0 }), json!({ "valor": 0.0 })];
        assert_eq!(total_valor(&ceros).to_bits(), 0.0f64.to_bits());
    }

    #[test]
    fn library_public_aplica_defaults_de_categoria_tipo_y_fijado() {
        let row = fila(&[("id", json!("MAT-1")), ("titulo", json!("Material")), ("etiquetas", json!("uno, dos"))]);
        let out = library_public(&row);
        assert_eq!(out["categoria"], "Otro");
        assert_eq!(out["tipo"], "guia");
        assert_eq!(out["fijado"], false);
        assert_eq!(out["etiquetas"], json!(["uno", "dos"]));
        assert_eq!(out["contenido"], "");
    }

    #[test]
    fn seed_academia_inserta_real_y_simulacion_sin_duplicar() {
        let conn = Connection::open_in_memory().unwrap();
        let raiz = std::env::temp_dir().join(format!("academia-seed-{}", std::process::id()));
        let media = raiz.join("server").join("media");
        std::fs::create_dir_all(&media).unwrap();
        let datos = json!([
            { "id": "MAT-CAP-01", "titulo": "Manual", "categoria": "Capacitación", "tipo": "documento", "resumen": "r", "contenido": "## Hola\n- uno", "etiquetas": ["inducción", "ventas"], "fijado": true },
            { "id": "MAL-1", "titulo": "No válido", "contenido": "x" }
        ]);
        std::fs::write(media.join("academia-library.json"), datos.to_string()).unwrap();
        seed_academia_library(&conn, &raiz);
        seed_academia_library(&conn, &raiz);
        let total: i64 = conn.query_row("SELECT COUNT(*) FROM library_items", [], |r| r.get(0)).unwrap();
        assert_eq!(total, 2);
        let real: i64 = conn.query_row("SELECT COUNT(*) FROM library_items WHERE is_demo = 0 AND id = 'MAT-CAP-01' AND fijado = 1", [], |r| r.get(0)).unwrap();
        let simulada: i64 = conn.query_row("SELECT COUNT(*) FROM library_items WHERE is_demo = 1 AND id = 'MAT-CAP-01-SIM'", [], |r| r.get(0)).unwrap();
        assert_eq!(real, 1);
        assert_eq!(simulada, 1);
        let etiquetas: String = conn.query_row("SELECT etiquetas FROM library_items WHERE id = 'MAT-CAP-01'", [], |r| r.get(0)).unwrap();
        assert_eq!(etiquetas, "inducción, ventas");
        let _ = std::fs::remove_dir_all(&raiz);
    }
}
