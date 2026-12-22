use std::collections::{HashMap, HashSet};

use rand::Rng;
use rusqlite::{Connection, OptionalExtension, Row, types::ValueRef};
use serde_json::{Value, json};

use crate::audit::log_audit;
use crate::error::{AppError, AppResult};
use crate::portfolio::{add_assignment, assigned_account_ids, assignable_users_json, only_own_portfolio};
use crate::settings::now_iso;
use crate::users::{PublicUser, can_access_all, find_by_id, to_public};
use crate::util::{base36, norm_key, num_value, p_has, p_str, round2, text, text_value, value_string};

pub type RowMap = HashMap<String, Value>;

pub fn row_to_map(row: &Row<'_>) -> rusqlite::Result<RowMap> {
    let mut out = HashMap::new();
    for (idx, name) in row.as_ref().column_names().iter().enumerate() {
        let value = match row.get_ref(idx)? {
            ValueRef::Null => Value::Null,
            ValueRef::Integer(v) => json!(v),
            ValueRef::Real(v) => json!(v),
            ValueRef::Text(bytes) => Value::String(String::from_utf8_lossy(bytes).into_owned()),
            ValueRef::Blob(bytes) => Value::String(String::from_utf8_lossy(bytes).into_owned()),
        };
        out.insert((*name).to_string(), value);
    }
    Ok(out)
}

pub fn map_str(map: &RowMap, key: &str) -> String {
    value_string(map.get(key))
}

pub fn map_num(map: &RowMap, key: &str) -> f64 {
    num_value(map.get(key))
}

pub fn env_account_named(conn: &Connection, id: &str, flag: i64, label: &str) -> AppResult<RowMap> {
    let mut stmt = conn.prepare("SELECT * FROM accounts WHERE id = ?")?;
    let mut rows = stmt.query([id])?;
    let Some(row) = rows.next()? else {
        return Err(AppError::bad(format!("{label} no encontrado")));
    };
    let map = row_to_map(row)?;
    let is_demo = map_num(&map, "is_demo") as i64;
    if is_demo != flag {
        let env = if is_demo != 0 { "simulación" } else { "real" };
        return Err(AppError::bad(format!("{label} pertenece al otro entorno ({env})")));
    }
    Ok(map)
}

pub fn env_account(conn: &Connection, id: &str, flag: i64) -> AppResult<RowMap> {
    env_account_named(conn, id, flag, "Cliente")
}

pub fn visible_accounts(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Vec<RowMap>> {
    let mut stmt = conn.prepare("SELECT * FROM accounts WHERE is_demo = ? ORDER BY nombre COLLATE NOCASE")?;
    let mapped = stmt.query_map([flag], row_to_map)?;
    let mut rows: Vec<RowMap> = mapped.filter_map(Result::ok).collect();
    if let Some(user) = actor {
        if only_own_portfolio(user) {
            let mine: HashSet<String> = assigned_account_ids(conn, &user.id)?.into_iter().collect();
            rows.retain(|row| mine.contains(&map_str(row, "id")));
        }
    }
    Ok(rows)
}

fn can_see_account(conn: &Connection, actor: Option<&PublicUser>, account_id: &str) -> AppResult<bool> {
    let Some(user) = actor else { return Ok(true) };
    if !only_own_portfolio(user) {
        return Ok(true);
    }
    Ok(assigned_account_ids(conn, &user.id)?.iter().any(|id| id == account_id))
}

pub fn accounts_list(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let rows = visible_accounts(conn, actor, flag)?;
    let out: Vec<Value> = rows
        .iter()
        .map(|a| {
            json!({
                "id": map_str(a, "id"),
                "nombre": map_str(a, "nombre"),
                "industria": map_str(a, "industria"),
                "tamano": map_str(a, "tamano"),
                "direccion": map_str(a, "direccion"),
                "ciudad": map_str(a, "ciudad"),
                "estado": map_str(a, "estado"),
                "zip": map_str(a, "zip"),
                "contacto": map_str(a, "contacto"),
                "telefono": map_str(a, "telefono"),
                "salud": map_num(a, "salud"),
                "arr": map_num(a, "arr"),
                "riesgo": map_str(a, "riesgo"),
                "owner": map_str(a, "owner"),
                "ownerId": map_str(a, "owner_id"),
                "email": map_str(a, "email"),
                "taxId": map_str(a, "tax_id"),
                "tipo": if map_str(a, "tipo").is_empty() { "empresa".to_string() } else { map_str(a, "tipo") },
                "tags": map_str(a, "tags"),
                "notas": map_str(a, "notas"),
                "gestion": if map_str(a, "gestion") == "trabajado" { "trabajado" } else { "frio" },
                "clasificacion": map_str(a, "clasificacion"),
                "tipoRelacion": map_str(a, "tipo_relacion"),
                "estadoCliente": map_str(a, "estado_cliente")
            })
        })
        .collect();
    Ok(Value::Array(out))
}

pub fn addresses_for(conn: &Connection, account_id: &str) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare(
        "SELECT * FROM account_addresses WHERE account_id = ? ORDER BY predeterminada DESC, created_at",
    )?;
    let mapped = stmt.query_map([account_id], row_to_map)?;
    Ok(mapped
        .filter_map(Result::ok)
        .map(|r| {
            json!({
                "id": map_str(&r, "id"),
                "tipo": map_str(&r, "tipo"),
                "etiqueta": map_str(&r, "etiqueta"),
                "linea1": map_str(&r, "linea1"),
                "linea2": map_str(&r, "linea2"),
                "ciudad": map_str(&r, "ciudad"),
                "estado": map_str(&r, "estado"),
                "zip": map_str(&r, "zip"),
                "pais": map_str(&r, "pais"),
                "predeterminada": map_num(&r, "predeterminada") != 0.0
            })
        })
        .collect())
}

fn contacts_for(conn: &Connection, account_id: &str) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM account_contacts WHERE account_id = ? ORDER BY id")?;
    let mapped = stmt.query_map([account_id], row_to_map)?;
    let mut out = Vec::new();
    for row in mapped.filter_map(Result::ok) {
        let celulares_raw = map_str(&row, "celulares");
        let correos_raw = map_str(&row, "correos");
        let celulares: Vec<&str> = celulares_raw.split(';').map(str::trim).filter(|s| !s.is_empty()).collect();
        let correos: Vec<&str> = correos_raw.split(';').map(str::trim).filter(|s| !s.is_empty()).collect();
        let num_origenes = { let n = map_num(&row, "num_origenes"); if n == 0.0 { 1.0 } else { n } };
        out.push(json!({
            "id": map_str(&row, "id"),
            "nombre": map_str(&row, "nombre"),
            "cargo": map_str(&row, "cargo"),
            "rol_comite": "",
            "postura": "Neutral",
            "email": correos.first().copied().unwrap_or(""),
            "emails": correos_raw,
            "celular": celulares.first().copied().unwrap_or(""),
            "celulares": celulares_raw,
            "telefonos": map_str(&row, "telefonos"),
            "ciudad": map_str(&row, "ciudad"),
            "responsable": map_str(&row, "responsable"),
            "observaciones": map_str(&row, "observaciones"),
            "calidadCelular": map_str(&row, "calidad_celular"),
            "fuentes": map_str(&row, "fuentes"),
            "numOrigenes": num_origenes
        }));
    }
    Ok(out)
}

fn interactions_for(conn: &Connection, account_id: &str) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare(
        "SELECT * FROM account_interactions WHERE account_id = ?
         ORDER BY CASE WHEN fecha = '' THEN 1 ELSE 0 END, fecha DESC, id DESC",
    )?;
    let mapped = stmt.query_map([account_id], row_to_map)?;
    Ok(mapped
        .filter_map(Result::ok)
        .map(|r| {
            json!({
                "id": map_str(&r, "id"),
                "contacto": map_str(&r, "contacto"),
                "fecha": map_str(&r, "fecha"),
                "fechaOriginal": map_str(&r, "fecha_original"),
                "tipo": map_str(&r, "tipo"),
                "detalle": map_str(&r, "detalle"),
                "proximoPaso": map_str(&r, "proximo_paso"),
                "prioridad": map_str(&r, "prioridad"),
                "cuentaConversacion": map_num(&r, "cuenta_conversacion") != 0.0,
                "fuentes": map_str(&r, "fuentes")
            })
        })
        .collect())
}

fn quote_total(conn: &Connection, quote: &RowMap) -> AppResult<f64> {
    let quote_id = map_str(quote, "id");
    let mut stmt = conn.prepare("SELECT * FROM quote_items WHERE quote_id = ? ORDER BY orden, id")?;
    let mapped = stmt.query_map([quote_id], row_to_map)?;
    let mut subtotal = 0.0;
    for item in mapped.filter_map(Result::ok) {
        subtotal += round2(map_num(&item, "precio") * map_num(&item, "cantidad"));
    }
    subtotal = round2(subtotal);
    let descuento = map_num(quote, "descuento").clamp(0.0, 100.0);
    let descuento_importe = round2(subtotal * descuento / 100.0);
    let envio = map_num(quote, "envio").max(0.0);
    Ok(round2(subtotal - descuento_importe + envio))
}

pub fn account_detail(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let id = if p_str(payload, "id").is_empty() { p_str(payload, "accountId") } else { p_str(payload, "id") };
    let row = env_account_named(conn, &id, flag, "Cuenta")?;
    let account_id = map_str(&row, "id");
    if !can_see_account(conn, actor, &account_id)? {
        return Err(AppError::bad("No tienes acceso a este cliente: no está en tu cartera"));
    }
    let account_name = map_str(&row, "nombre");
    let params: Vec<String> = vec![account_id.clone(), account_name.clone()];
    let quote_filter = if flag == 0 { " AND is_demo = 0" } else { "" };
    let sql = format!(
        "SELECT * FROM quotes WHERE (account_id = ? OR cuenta = ?){quote_filter} ORDER BY created_at DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let mapped = stmt.query_map(rusqlite::params_from_iter(params), row_to_map)?;
    let mut quotes = Vec::new();
    for q in mapped.filter_map(Result::ok) {
        let total = quote_total(conn, &q)?;
        quotes.push(json!({
            "id": map_str(&q, "id"),
            "numero": map_str(&q, "numero"),
            "estado": map_str(&q, "estado"),
            "total": total
        }));
    }

    let mut contacts = contacts_for(conn, &account_id)?;
    if contacts.is_empty() && !map_str(&row, "contacto").is_empty() {
        contacts.push(json!({
            "id": "",
            "nombre": map_str(&row, "contacto"),
            "cargo": "",
            "rol_comite": "Principal",
            "postura": "Neutral",
            "email": map_str(&row, "email"),
            "emails": "",
            "celular": map_str(&row, "telefono"),
            "celulares": "",
            "telefonos": "",
            "ciudad": "",
            "responsable": "",
            "observaciones": "",
            "calidadCelular": "",
            "fuentes": "",
            "numOrigenes": 1
        }));
    }
    let interacciones = interactions_for(conn, &account_id)?;
    let direcciones = addresses_for(conn, &account_id)?;
    let tipo_relacion = map_str(&row, "tipo_relacion");
    let categorias: Vec<String> = tipo_relacion
        .split(';')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let contacto = map_str(&row, "contacto");
    let telefono = map_str(&row, "telefono");
    let summary = if contacto.is_empty() {
        String::new()
    } else {
        format!("Contacto principal: {contacto}{}", if telefono.is_empty() { String::new() } else { format!(" · {telefono}") })
    };
    let salud = map_num(&row, "salud");
    let arr = map_num(&row, "arr");

    Ok(json!({
        "ok": true,
        "account": {
            "id": account_id,
            "nombre": account_name,
            "dominio": "",
            "industria": map_str(&row, "industria"),
            "tamano": map_str(&row, "tamano"),
            "salud": salud,
            "arr": arr,
            "riesgo": if map_str(&row, "riesgo").is_empty() { "Medio".to_string() } else { map_str(&row, "riesgo") },
            "owner": map_str(&row, "owner"),
            "ownerId": map_str(&row, "owner_id"),
            "direccion": map_str(&row, "direccion"),
            "ciudad": map_str(&row, "ciudad"),
            "estado": map_str(&row, "estado"),
            "zip": map_str(&row, "zip"),
            "email": map_str(&row, "email"),
            "telefono": telefono,
            "contacto": contacto,
            "taxId": map_str(&row, "tax_id"),
            "tipo": if map_str(&row, "tipo").is_empty() { "empresa".to_string() } else { map_str(&row, "tipo") },
            "tags": map_str(&row, "tags"),
            "notas": map_str(&row, "notas"),
            "notasAt": map_str(&row, "notas_at"),
            "notasPor": map_str(&row, "notas_por"),
            "gestion": if map_str(&row, "gestion") == "trabajado" { "trabajado" } else { "frio" },
            "clasificacion": map_str(&row, "clasificacion"),
            "tipoRelacion": tipo_relacion,
            "categorias": categorias,
            "estadoCliente": map_str(&row, "estado_cliente"),
            "sitioWeb": map_str(&row, "sitio_web"),
            "ciudades": map_str(&row, "ciudades"),
            "departamentos": map_str(&row, "departamentos"),
            "celulares": map_str(&row, "celulares"),
            "correos": map_str(&row, "correos"),
            "telefonosOriginales": map_str(&row, "telefonos_originales"),
            "responsableHistorico": map_str(&row, "responsable_historico"),
            "ultimoContacto": map_str(&row, "ultimo_contacto"),
            "variantesNombre": map_str(&row, "variantes_nombre"),
            "idsOrigen": map_str(&row, "ids_origen"),
            "datosTecnicos": map_str(&row, "datos_tecnicos"),
            "fuentes": map_str(&row, "fuentes"),
            "numOrigenes": map_num(&row, "num_origenes"),
            "numConversaciones": map_num(&row, "num_conversaciones"),
            "criterioConsolidacion": map_str(&row, "criterio_consolidacion"),
            "alertas": map_str(&row, "alertas")
        },
        "direcciones": direcciones,
        "stats": { "arr": arr, "probability": 0, "sentiment": "Sin datos", "signatureDate": "", "score": salud },
        "deals": [],
        "contacts": contacts,
        "interacciones": interacciones,
        "comentarios": comments_for(conn, &account_id)?,
        "activities": [],
        "quotes": quotes,
        "copilot": "",
        "summary": summary
    }))
}

pub fn clients_repo(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let rows = visible_accounts(conn, actor, flag)?;
    let mut by_account: HashMap<String, Vec<Value>> = HashMap::new();
    let mut stmt = conn.prepare("SELECT * FROM account_assignments WHERE removed_at = '' ORDER BY created_at, id")?;
    let mapped = stmt.query_map([], row_to_map)?;
    for row in mapped.filter_map(Result::ok) {
        let acc_id = map_str(&row, "account_id");
        by_account.entry(acc_id).or_default().push(json!({
            "id": map_str(&row, "user_id"),
            "nombre": map_str(&row, "user_nombre"),
            "desde": map_str(&row, "created_at")
        }));
    }

    let mut clientes = Vec::new();
    for a in &rows {
        let id = map_str(a, "id");
        let mut owners = by_account.get(&id).cloned().unwrap_or_default();
        if owners.is_empty() && !map_str(a, "owner_id").is_empty() {
            owners.push(json!({
                "id": map_str(a, "owner_id"),
                "nombre": map_str(a, "owner"),
                "desde": map_str(a, "created_at"),
                "heredado": true
            }));
        }
        let tipo_relacion = map_str(a, "tipo_relacion");
        let categorias: Vec<String> = tipo_relacion.split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
        let sin_asignar = owners.is_empty();
        clientes.push(json!({
            "id": id,
            "nombre": map_str(a, "nombre"),
            "industria": map_str(a, "industria"),
            "ciudad": map_str(a, "ciudad"),
            "estado": map_str(a, "estado"),
            "contacto": map_str(a, "contacto"),
            "telefono": map_str(a, "telefono"),
            "email": map_str(a, "email"),
            "tipo": if map_str(a, "tipo").is_empty() { "empresa".to_string() } else { map_str(a, "tipo") },
            "salud": map_num(a, "salud"),
            "arr": map_num(a, "arr"),
            "riesgo": map_str(a, "riesgo"),
            "notas": map_str(a, "notas"),
            "notasAt": map_str(a, "notas_at"),
            "notasPor": map_str(a, "notas_por"),
            "gestion": if map_str(a, "gestion") == "trabajado" { "trabajado" } else { "frio" },
            "tags": map_str(a, "tags"),
            "created_at": map_str(a, "created_at"),
            "taxId": map_str(a, "tax_id"),
            "clasificacion": map_str(a, "clasificacion"),
            "tipoRelacion": tipo_relacion,
            "categorias": categorias,
            "estadoCliente": map_str(a, "estado_cliente"),
            "sitioWeb": map_str(a, "sitio_web"),
            "celulares": map_str(a, "celulares"),
            "correos": map_str(a, "correos"),
            "responsable": map_str(a, "responsable_historico"),
            "ultimoContacto": map_str(a, "ultimo_contacto"),
            "numConversaciones": map_num(a, "num_conversaciones"),
            "fuentes": map_str(a, "fuentes"),
            "alertas": map_str(a, "alertas"),
            "owners": owners,
            "sinAsignar": sin_asignar
        }));
    }

    let mut asignados = 0i64;
    let mut trabajados = 0i64;
    let mut order: Vec<String> = Vec::new();
    let mut counts: HashMap<String, (Value, i64)> = HashMap::new();
    for c in &clientes {
        let owners = c.get("owners").and_then(Value::as_array).cloned().unwrap_or_default();
        if !owners.is_empty() {
            asignados += 1;
        }
        if c.get("gestion").and_then(Value::as_str) == Some("trabajado") {
            trabajados += 1;
        }
        for o in owners {
            let oid = o.get("id").and_then(Value::as_str).unwrap_or("").to_string();
            let oname = o.get("nombre").and_then(Value::as_str).unwrap_or("").to_string();
            let key = if !oid.is_empty() { oid.clone() } else { oname.clone() };
            if key.is_empty() {
                continue;
            }
            if !counts.contains_key(&key) {
                order.push(key.clone());
                counts.insert(key.clone(), (json!({ "id": oid, "nombre": oname, "clientes": 0 }), 0));
            }
            if let Some(entry) = counts.get_mut(&key) {
                entry.1 += 1;
            }
        }
    }
    let mut por_comercial: Vec<Value> = order
        .iter()
        .filter_map(|key| counts.get(key).map(|(base, n)| {
            let mut obj = base.clone();
            if let Some(map) = obj.as_object_mut() {
                map.insert("clientes".into(), json!(n));
            }
            obj
        }))
        .collect();
    por_comercial.sort_by(|a, b| {
        let ca = a.get("clientes").and_then(Value::as_i64).unwrap_or(0);
        let cb = b.get("clientes").and_then(Value::as_i64).unwrap_or(0);
        cb.cmp(&ca)
    });
    let total = clientes.len() as i64;
    let stats = json!({
        "total": total,
        "asignados": asignados,
        "sinAsignar": total - asignados,
        "trabajados": trabajados,
        "frios": total - trabajados,
        "porComercial": por_comercial
    });

    Ok(json!({
        "ok": true,
        "yo": actor.map(|u| u.id.clone()).unwrap_or_default(),
        "clientes": clientes,
        "equipo": assignable_users_json(conn)?,
        "stats": stats,
        "puedeAsignar": actor.map(|u| can_access_all(u, &["clients", "assign"])).unwrap_or(false),
        "soloMiCartera": actor.map(only_own_portfolio).unwrap_or(false)
    }))
}

fn new_account_id() -> String {
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let suffix: u32 = rand::thread_rng().gen_range(10..100);
    format!("CTE-{}{}", base36(millis).to_uppercase(), suffix)
}

fn resolve_owner(conn: &Connection, owner_id: &str, session: Option<&PublicUser>) -> AppResult<(String, String)> {
    let mut chosen = if owner_id.is_empty() { None } else { find_by_id(conn, owner_id)?.filter(|r| r.activo) };
    if chosen.is_none() {
        if let Some(user) = session {
            chosen = find_by_id(conn, &user.id)?.filter(|r| r.activo);
        }
    }
    match chosen {
        Some(rec) => {
            let p = to_public(&rec);
            Ok((p.id.clone(), if p.nombre.is_empty() { p.usuario } else { p.nombre }))
        }
        None => Ok((String::new(), "Sin asignar".to_string())),
    }
}

fn with_tx<T>(conn: &Connection, f: impl FnOnce() -> AppResult<T>) -> AppResult<T> {
    conn.execute_batch("BEGIN")?;
    match f() {
        Ok(value) => {
            conn.execute_batch("COMMIT")?;
            Ok(value)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(err)
        }
    }
}

pub fn create_account(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let raw_name = p_str(p, "nombre");
    let nombre_src = if raw_name.trim().is_empty() { p_str(p, "cuenta") } else { raw_name };
    let nombre = text(&nombre_src, 0);
    if nombre.chars().count() < 2 {
        return Err(AppError::bad("Escribe el nombre de la cuenta"));
    }
    let zip: String = p_str(p, "zip").chars().filter(|c| c.is_ascii_digit()).take(6).collect();
    let id = new_account_id();
    let puede_asignar = actor.map(|u| crate::users::has_perm(u, "assign")).unwrap_or(false);
    let owner_hint = if puede_asignar { p_str(p, "ownerId") } else { String::new() };
    let (owner_id, owner_name) = resolve_owner(conn, &owner_hint, actor)?;
    let email = text_value(p.get("email").or_else(|| p.get("correo")), 160);
    let tipo = if p_str(p, "tipo").to_lowercase() == "persona" { "persona" } else { "empresa" };
    let gestion = if p_str(p, "gestion").to_lowercase() == "trabajado" { "trabajado" } else { "frio" };
    let notas = text_value(p.get("notas"), 4000);
    let autor = actor.map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() }).unwrap_or_default();
    let industria = text_value(p.get("industria"), 80);
    let tamano = text_value(p.get("tamano"), 40);
    let direccion = text_value(p.get("direccion"), 160);
    let ciudad = text_value(p.get("ciudad"), 80);
    let estado = text_value(p.get("estado"), 40);
    let contacto = text_value(p.get("contacto"), 120);
    let telefono = text_value(p.get("telefono"), 40);
    let salud_raw = num_value(p.get("salud"));
    let salud = if salud_raw == 0.0 { 60.0 } else { salud_raw.clamp(0.0, 100.0) };
    let riesgo = if p_str(p, "riesgo").trim().is_empty() { "Medio".to_string() } else { text_value(p.get("riesgo"), 40) };
    let tax_id = text_value(p.get("taxId").or_else(|| p.get("tax_id")), 40);
    let tags = text_value(p.get("tags"), 200);
    let created = now_iso();

    with_tx(conn, || {
        conn.execute(
            "INSERT INTO accounts (id, nombre, industria, tamano, direccion, ciudad, estado, zip, contacto, telefono,
                salud, arr, riesgo, owner, owner_id, created_at, is_demo, tax_id, email, tipo, tags, notas,
                gestion, notas_at, notas_por)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                id, nombre, industria, tamano, direccion, ciudad, estado, zip, contacto, telefono,
                salud, riesgo, owner_name, owner_id, created, flag, tax_id, email, tipo, tags, notas,
                gestion, if notas.is_empty() { String::new() } else { now_iso() }, if notas.is_empty() { String::new() } else { autor.clone() }
            ],
        )?;
        if !direccion.is_empty() || !ciudad.is_empty() {
            let addr_id = format!("ADR-{}", base36(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)).to_uppercase());
            conn.execute(
                "INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, ciudad, estado, zip, pais, predeterminada, created_at)
                 VALUES (?, ?, 'envio', 'Principal', ?, ?, ?, ?, 'Colombia', 1, ?)",
                rusqlite::params![addr_id, id, direccion, ciudad, estado, zip, created],
            )?;
        }
        log_audit(conn, actor, "crear", "cuenta", &id, &nombre);
        if !owner_id.is_empty() {
            add_assignment(conn, &id, &owner_id, &owner_name, actor)?;
        }
        Ok(())
    })?;

    Ok(json!({
        "ok": true,
        "account": {
            "id": id,
            "nombre": nombre,
            "industria": industria,
            "tamano": tamano,
            "direccion": direccion,
            "ciudad": ciudad,
            "estado": estado,
            "zip": zip,
            "contacto": contacto,
            "telefono": telefono,
            "email": email,
            "taxId": tax_id,
            "tipo": tipo,
            "salud": salud,
            "arr": 0,
            "riesgo": riesgo,
            "owner": owner_name,
            "ownerId": owner_id,
            "gestion": gestion,
            "notas": notas
        }
    }))
}

fn sync_list(actual: &str, previous: &str, next: &str) -> String {
    let mut items: Vec<String> = actual.split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let old = previous.trim();
    let new = next.trim();
    if items.is_empty() {
        return new.to_string();
    }
    if let Some(i) = items.iter().position(|item| item == old) {
        if new.is_empty() {
            items.remove(i);
        } else {
            items[i] = new.to_string();
        }
        return items.join("; ");
    }
    if new.is_empty() {
        return items.join("; ");
    }
    if items.iter().any(|item| item == new) {
        return items.join("; ");
    }
    if items.len() == 1 {
        return new.to_string();
    }
    let mut out = vec![new.to_string()];
    out.extend(items);
    out.join("; ")
}

fn put_update(row: &RowMap, upd: &mut Vec<(String, String)>, col: &str, value: String) {
    let before = map_str(row, col);
    if before != value {
        if let Some(existing) = upd.iter_mut().find(|(c, _)| c == col) {
            existing.1 = value;
        } else {
            upd.push((col.to_string(), value));
        }
    }
}

pub fn update_account(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let id = if p_str(p, "id").is_empty() { p_str(p, "accountId") } else { p_str(p, "id") };
    let row = env_account(conn, &id, flag)?;
    let account_id = map_str(&row, "id");
    if !can_see_account(conn, actor, &account_id)? {
        return Err(AppError::bad("No tienes acceso a este cliente: no está en tu cartera"));
    }
    let tiene = |camel: &str, snake: &str| p_has(p, camel) || (!snake.is_empty() && p_has(p, snake));
    let leer = |camel: &str, snake: &str| -> String {
        if p_has(p, camel) { p_str(p, camel) } else if !snake.is_empty() && p_has(p, snake) { p_str(p, snake) } else { String::new() }
    };
    let mut upd: Vec<(String, String)> = Vec::new();


    if tiene("nombre", "") {
        let nombre = text(&p_str(p, "nombre"), 200);
        if nombre.chars().count() < 2 {
            return Err(AppError::bad("Escribe el nombre del cliente"));
        }
        put_update(&row, &mut upd, "nombre", nombre);
    }
    if tiene("tipo", "") {
        put_update(&row, &mut upd, "tipo", if p_str(p, "tipo").to_lowercase() == "persona" { "persona".into() } else { "empresa".into() });
    }
    if tiene("taxId", "tax_id") { put_update(&row, &mut upd, "tax_id", text(&leer("taxId", "tax_id"), 60)); }
    if tiene("industria", "") { put_update(&row, &mut upd, "industria", text(&p_str(p, "industria"), 120)); }
    if tiene("sitioWeb", "sitio_web") { put_update(&row, &mut upd, "sitio_web", text(&leer("sitioWeb", "sitio_web"), 300)); }
    if tiene("estadoCliente", "estado_cliente") { put_update(&row, &mut upd, "estado_cliente", text(&leer("estadoCliente", "estado_cliente"), 60)); }
    if tiene("clasificacion", "") {
        let class = text(&p_str(p, "clasificacion"), 1).to_uppercase();
        if !class.is_empty() && !["A", "B", "C", "D"].contains(&class.as_str()) {
            return Err(AppError::bad("La clasificación debe ser A, B, C o D"));
        }
        put_update(&row, &mut upd, "clasificacion", class);
    }
    if tiene("tipoRelacion", "tipo_relacion") {
        let relacion = leer("tipoRelacion", "tipo_relacion");
        let relacion = relacion.split(';').map(|s| s.trim()).filter(|s| !s.is_empty()).collect::<Vec<_>>().join("; ");
        put_update(&row, &mut upd, "tipo_relacion", text(&relacion, 300));
    }
    if tiene("contacto", "") { put_update(&row, &mut upd, "contacto", text(&p_str(p, "contacto"), 160)); }
    if tiene("tags", "") {
        let tags = p_str(p, "tags").split(',').map(|s| s.trim()).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
        put_update(&row, &mut upd, "tags", text(&tags, 300));
    }
    if tiene("direccion", "") { put_update(&row, &mut upd, "direccion", text(&p_str(p, "direccion"), 400)); }
    let new_direccion = upd.iter().find(|(c, _)| c == "direccion").map(|(_, v)| v.clone());

    if tiene("telefono", "") {
        let old = map_str(&row, "telefono");
        let nuevo = text(&p_str(p, "telefono"), 40);
        put_update(&row, &mut upd, "telefono", nuevo.clone());
        if upd.iter().any(|(c, _)| c == "telefono") {
            let celulares = sync_list(&map_str(&row, "celulares"), &old, &nuevo);
            if celulares != map_str(&row, "celulares") {
                put_update(&row, &mut upd, "celulares", celulares);
            }
        }
    }
    if tiene("email", "") {
        let old = map_str(&row, "email");
        let nuevo = text(&p_str(p, "email"), 160);
        put_update(&row, &mut upd, "email", nuevo.clone());
        if upd.iter().any(|(c, _)| c == "email") {
            let correos = sync_list(&map_str(&row, "correos"), &old, &nuevo);
            if correos != map_str(&row, "correos") {
                put_update(&row, &mut upd, "correos", correos);
            }
        }
    }
    if tiene("ciudad", "") {
        let nueva = text(&p_str(p, "ciudad"), 120);
        put_update(&row, &mut upd, "ciudad", nueva.clone());
        if upd.iter().any(|(c, _)| c == "ciudad") {
            let lista: Vec<String> = map_str(&row, "ciudades").split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
            if lista.len() <= 1 {
                put_update(&row, &mut upd, "ciudades", nueva);
            }
        }
    }
    if tiene("estado", "") {
        let nuevo = text(&p_str(p, "estado"), 60);
        put_update(&row, &mut upd, "estado", nuevo.clone());
        if upd.iter().any(|(c, _)| c == "estado") {
            let lista: Vec<String> = map_str(&row, "departamentos").split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
            if lista.len() <= 1 {
                put_update(&row, &mut upd, "departamentos", nuevo);
            }
        }
    }

    let mut cambios: Vec<String> = upd.iter().map(|(c, _)| c.clone()).collect();
    if upd.is_empty() && new_direccion.is_none() {
        return Ok(json!({ "ok": true, "id": account_id, "cambios": [] }));
    }
    let cambia_dir = new_direccion.clone();

    with_tx(conn, || {
        if !upd.is_empty() {
            let sets: Vec<String> = upd.iter().map(|(c, _)| format!("{c} = ?")).collect();
            let mut params: Vec<&dyn rusqlite::ToSql> = Vec::new();
            for (_, v) in &upd {
                params.push(v);
            }
            params.push(&account_id);
            let sql = format!("UPDATE accounts SET {} WHERE id = ?", sets.join(", "));
            conn.execute(&sql, params.as_slice())?;
        }
        if let Some(ref direccion_nueva) = cambia_dir {
            let principal: Option<String> = conn
                .query_row(
                    "SELECT id FROM account_addresses WHERE account_id = ? ORDER BY predeterminada DESC, created_at, id LIMIT 1",
                    [&account_id],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(pid) = principal {
                conn.execute("UPDATE account_addresses SET linea1 = ? WHERE id = ?", rusqlite::params![direccion_nueva, pid])?;
            } else if !direccion_nueva.is_empty() {
                let ciudad = upd.iter().find(|(c, _)| c == "ciudad").map(|(_, v)| v.clone()).unwrap_or_else(|| map_str(&row, "ciudad"));
                let estado = upd.iter().find(|(c, _)| c == "estado").map(|(_, v)| v.clone()).unwrap_or_else(|| map_str(&row, "estado"));
                let addr_id = format!("ADR-{}{}", base36(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)).to_uppercase(), rand::thread_rng().gen_range(10..100));
                conn.execute(
                    "INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, linea2, ciudad, estado, zip, pais, predeterminada, created_at)
                     VALUES (?, ?, 'envio', 'Principal', ?, '', ?, ?, ?, 'Colombia', 1, ?)",
                    rusqlite::params![addr_id, account_id, direccion_nueva, ciudad, estado, map_str(&row, "zip"), now_iso()],
                )?;
            }
            if !cambios.iter().any(|c| c == "direccion") {
                cambios.push("direccion".to_string());
            }
        }
        Ok(())
    })?;

    log_audit(conn, actor, "editar", "cuenta", &account_id, &format!("Datos actualizados: {}", cambios.join(", ")));
    Ok(json!({ "ok": true, "id": account_id, "cambios": cambios }))
}

fn read_state_section(conn: &Connection, key: &str) -> AppResult<Option<Value>> {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = ?", [key], |r| r.get(0)).optional()?;
    Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
}

fn write_state_section(conn: &Connection, key: &str, value: &Value) -> AppResult<()> {
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, serde_json::to_string(value).unwrap_or_else(|_| "null".to_string()), now_iso()],
    )?;
    Ok(())
}

pub fn delete_account(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    ensure_comments_schema(conn)?;
    let p = payload;
    let id = if p_str(p, "id").is_empty() { p_str(p, "accountId") } else { p_str(p, "id") };
    let row = env_account(conn, &id, flag)?;
    let account_id = map_str(&row, "id");
    if !can_see_account(conn, actor, &account_id)? {
        return Err(AppError::bad("No tienes acceso a este cliente: no está en tu cartera"));
    }
    let nombre = map_str(&row, "nombre");
    let nombre_key = norm_key(&nombre);

    let mut stmt = conn.prepare("SELECT id FROM quotes WHERE is_demo = ? AND (account_id = ? OR (account_id = '' AND cuenta = ?))")?;
    let quotes: Vec<String> = stmt.query_map(rusqlite::params![flag, account_id, nombre], |r| r.get(0))?.filter_map(Result::ok).collect();
    let mut stmt = conn.prepare("SELECT id, COALESCE(sala_estado,'') FROM meetings WHERE is_demo = ? AND account_id = ?")?;
    let meetings: Vec<(String, String)> = stmt
        .query_map(rusqlite::params![flag, account_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .filter_map(Result::ok)
        .collect();
    let mut stmt = conn.prepare("SELECT id FROM projects WHERE is_demo = ? AND account_id = ?")?;
    let projects: Vec<String> = stmt.query_map(rusqlite::params![flag, account_id], |r| r.get(0))?.filter_map(Result::ok).collect();
    let mut stmt = conn.prepare("SELECT id FROM emails WHERE account_id = ?")?;
    let emails: Vec<String> = stmt.query_map([&account_id], |r| r.get(0))?.filter_map(Result::ok).collect();

    let mut invitados_revocados = 0i64;
    for (meeting_id, _) in &meetings {
        let now = now_iso();
        let changes = conn.execute(
            "UPDATE users SET acceso_hasta = ?, actualizado = ? WHERE rol = 'invitado' AND reunion_id = ?",
            rusqlite::params![now, now, meeting_id],
        )?;
        invitados_revocados += changes as i64;
    }

    let mut pipeline = read_state_section(conn, "pipelineData")?;
    let mut deals_eliminados = 0i64;
    if let Some(ref mut pdata) = pipeline {
        if let Some(stages) = pdata.get_mut("stages").and_then(Value::as_array_mut) {
            for stage in stages {
                if let Some(deals) = stage.get_mut("deals").and_then(Value::as_array_mut) {
                    let antes = deals.len();
                    deals.retain(|deal| {
                        if !deal.is_object() {
                            return true;
                        }
                        let same_id = deal.get("accountId").and_then(Value::as_str).unwrap_or("") == account_id;
                        let no_id = deal.get("accountId").and_then(Value::as_str).unwrap_or("").is_empty();
                        let same_name = no_id && !nombre_key.is_empty() && norm_key(deal.get("cuenta").and_then(Value::as_str).unwrap_or("")) == nombre_key;
                        !(same_id || same_name)
                    });
                    deals_eliminados += (antes - deals.len()) as i64;
                }
            }
        }
    }

    with_tx(conn, || {
        if deals_eliminados > 0 {
            if let Some(ref pdata) = pipeline {
                write_state_section(conn, "pipelineData", pdata)?;
            }
        }
        for q in &quotes {
            conn.execute("DELETE FROM quote_items WHERE quote_id = ?", [q])?;
        }
        conn.execute("DELETE FROM quotes WHERE is_demo = ? AND (account_id = ? OR (account_id = '' AND cuenta = ?))", rusqlite::params![flag, account_id, nombre])?;
        for (meeting_id, _) in &meetings {
            conn.execute("DELETE FROM meeting_attendance WHERE meeting_id = ?", [meeting_id])?;
        }
        conn.execute("DELETE FROM meetings WHERE is_demo = ? AND account_id = ?", rusqlite::params![flag, account_id])?;
        conn.execute("DELETE FROM projects WHERE is_demo = ? AND account_id = ?", rusqlite::params![flag, account_id])?;
        conn.execute("DELETE FROM emails WHERE account_id = ?", [&account_id])?;
        conn.execute("DELETE FROM account_addresses WHERE account_id = ?", [&account_id])?;
        conn.execute("DELETE FROM account_assignments WHERE account_id = ?", [&account_id])?;
        conn.execute("DELETE FROM account_contacts WHERE account_id = ?", [&account_id])?;
        conn.execute("DELETE FROM account_interactions WHERE account_id = ?", [&account_id])?;
        conn.execute("DELETE FROM account_comments WHERE account_id = ?", [&account_id])?;
        conn.execute("DELETE FROM client_pipeline WHERE account_id = ?", [&account_id])?;
        conn.execute("DELETE FROM accounts WHERE id = ?", [&account_id])?;
        Ok(())
    })?;

    let resumen = format!(
        "{nombre} · contactos, direcciones y cartera eliminados · reuniones: {} · cotizaciones: {} · proyectos: {} · correos: {} · oportunidades: {}{}",
        meetings.len(), quotes.len(), projects.len(), emails.len(), deals_eliminados,
        if invitados_revocados > 0 { format!(" · invitados revocados: {invitados_revocados}") } else { String::new() }
    );
    log_audit(conn, actor, "eliminar", "cuenta", &account_id, &resumen);
    Ok(json!({
        "ok": true,
        "id": account_id,
        "eliminados": {
            "reuniones": meetings.len(),
            "cotizaciones": quotes.len(),
            "proyectos": projects.len(),
            "correos": emails.len(),
            "oportunidades": deals_eliminados
        }
    }))
}

pub fn save_account_address(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let account_id_raw = if p_str(p, "accountId").is_empty() { p_str(p, "account_id") } else { p_str(p, "accountId") };
    let account = env_account_named(conn, &account_id_raw, flag, "Cuenta")?;
    let account_id = map_str(&account, "id");
    let tipo_raw = p_str(p, "tipo");
    let tipo = if ["envio", "facturacion", "bodega"].contains(&tipo_raw.as_str()) { tipo_raw } else { "envio".to_string() };
    let linea_src = if p_str(p, "linea1").trim().is_empty() { p_str(p, "direccion") } else { p_str(p, "linea1") };
    let linea1 = text(&linea_src, 300);
    if linea1.is_empty() {
        return Err(AppError::bad("Escribe la dirección"));
    }
    let id_raw = text_value(p.get("id"), 60);
    let id = if id_raw.is_empty() { format!("ADR-{}", base36(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)).to_uppercase()) } else { id_raw };
    let pred_value = p.get("predeterminada");
    let predet = matches!(pred_value, Some(Value::Bool(true))) || p_str(p, "predeterminada") == "true";
    if predet {
        conn.execute("UPDATE account_addresses SET predeterminada = 0 WHERE account_id = ?", [&account_id])?;
    }
    let exists: Option<String> = conn.query_row("SELECT id FROM account_addresses WHERE id = ?", [&id], |r| r.get(0)).optional()?;
    let etiqueta = text_value(p.get("etiqueta"), 80);
    let linea2 = text_value(p.get("linea2"), 200);
    let ciudad = text_value(p.get("ciudad"), 120);
    let estado = text_value(p.get("estado"), 40);
    let zip = text_value(p.get("zip"), 12);
    let pais_raw = text_value(p.get("pais"), 80);
    let pais = if pais_raw.is_empty() { "Colombia".to_string() } else { pais_raw };
    if exists.is_some() {
        conn.execute(
            "UPDATE account_addresses SET tipo = ?, etiqueta = ?, linea1 = ?, linea2 = ?, ciudad = ?, estado = ?, zip = ?, pais = ?, predeterminada = ? WHERE id = ?",
            rusqlite::params![tipo, etiqueta, linea1, linea2, ciudad, estado, zip, pais, if predet { 1 } else { 0 }, id],
        )?;
    } else {
        conn.execute(
            "INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, linea2, ciudad, estado, zip, pais, predeterminada, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![id, account_id, tipo, etiqueta, linea1, linea2, ciudad, estado, zip, pais, if predet { 1 } else { 0 }, now_iso()],
        )?;
    }
    log_audit(conn, actor, if exists.is_some() { "editar" } else { "crear" }, "direccion", &account_id, &format!("{tipo} · {linea1}"));
    Ok(json!({ "ok": true, "id": id, "addresses": addresses_for(conn, &account_id)? }))
}

pub fn delete_account_address(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let account_id_raw = if p_str(p, "accountId").is_empty() { p_str(p, "account_id") } else { p_str(p, "accountId") };
    let account = env_account_named(conn, &account_id_raw, flag, "Cuenta")?;
    let account_id = map_str(&account, "id");
    let id = text_value(p.get("id"), 60);
    conn.execute("DELETE FROM account_addresses WHERE id = ? AND account_id = ?", rusqlite::params![id, account_id])?;
    log_audit(conn, actor, "eliminar", "direccion", &account_id, &id);
    Ok(json!({ "ok": true, "addresses": addresses_for(conn, &account_id)? }))
}

/* ------------------------------------------------------------------ */
/* Comentarios de trabajo por cliente                                  */
/* ------------------------------------------------------------------ */

const COMMENT_TYPES: [&str; 4] = ["tema", "dolor", "atencion", "avance"];

pub fn ensure_comments_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS account_comments (
            id         TEXT PRIMARY KEY,
            account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            autor_id   TEXT NOT NULL DEFAULT '',
            autor      TEXT NOT NULL DEFAULT '',
            tipo       TEXT NOT NULL DEFAULT 'tema',
            texto      TEXT NOT NULL DEFAULT '',
            resuelto   INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_account_comments_account ON account_comments(account_id, created_at DESC);",
    )
}

fn comments_for(conn: &Connection, account_id: &str) -> AppResult<Vec<Value>> {
    ensure_comments_schema(conn)?;
    let mut stmt = conn.prepare(
        "SELECT * FROM account_comments WHERE account_id = ? ORDER BY created_at DESC, id DESC",
    )?;
    let mapped = stmt.query_map([account_id], row_to_map)?;
    Ok(mapped
        .filter_map(Result::ok)
        .map(|r| {
            let tipo = map_str(&r, "tipo");
            json!({
                "id": map_str(&r, "id"),
                "accountId": map_str(&r, "account_id"),
                "autorId": map_str(&r, "autor_id"),
                "autor": map_str(&r, "autor"),
                "tipo": if COMMENT_TYPES.contains(&tipo.as_str()) { tipo } else { "tema".to_string() },
                "texto": map_str(&r, "texto"),
                "resuelto": map_num(&r, "resuelto") != 0.0,
                "createdAt": map_str(&r, "created_at"),
                "updatedAt": map_str(&r, "updated_at"),
            })
        })
        .collect())
}

fn comment_by_id(conn: &Connection, id: &str, account_id: &str) -> AppResult<Option<RowMap>> {
    let mut stmt = conn.prepare("SELECT * FROM account_comments WHERE id = ? AND account_id = ?")?;
    let mut rows = stmt.query_map(rusqlite::params![id, account_id], row_to_map)?;
    Ok(rows.next().transpose()?)
}

fn bool_value(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Some(Value::String(s)) => s == "true" || s == "1",
        _ => false,
    }
}

pub fn save_account_comment(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    ensure_comments_schema(conn)?;
    let p = payload;
    let account_id_raw = if p_str(p, "accountId").is_empty() { p_str(p, "account_id") } else { p_str(p, "accountId") };
    let account = env_account_named(conn, &account_id_raw, flag, "Cuenta")?;
    let account_id = map_str(&account, "id");
    if !can_see_account(conn, actor, &account_id)? {
        return Err(AppError::bad("No tienes acceso a este cliente: no estÃ¡ en tu cartera"));
    }
    let now = now_iso();
    let mut id = text_value(p.get("id"), 80);
    let tipo_raw = text_value(p.get("tipo"), 20).to_lowercase();
    let tipo_val = if COMMENT_TYPES.contains(&tipo_raw.as_str()) { tipo_raw } else { "tema".to_string() };
    if id.is_empty() {
        let texto = text_value(p.get("texto"), 4000);
        if texto.chars().count() < 2 {
            return Err(AppError::bad("Escribe el comentario"));
        }
        let resuelto = bool_value(p.get("resuelto"));
        let millis = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        id = format!("CMT-{}{}", base36(millis).to_uppercase(), rand::thread_rng().gen_range(10..100));
        let autor_id = actor.map(|u| u.id.clone()).unwrap_or_default();
        let autor = actor
            .map(|u| if u.nombre.trim().is_empty() { u.usuario.clone() } else { u.nombre.clone() })
            .unwrap_or_default();
        conn.execute(
            "INSERT INTO account_comments (id, account_id, autor_id, autor, tipo, texto, resuelto, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![id, account_id, autor_id, autor, tipo_val, texto, if resuelto { 1 } else { 0 }, now, now],
        )?;
        log_audit(conn, actor, "crear", "comentario", &account_id, &format!("{tipo_val} Â· {}", text(&texto, 120)));
    } else {
        let Some(row) = comment_by_id(conn, &id, &account_id)? else {
            return Err(AppError::bad("Comentario no encontrado"));
        };
        let mut texto = map_str(&row, "texto");
        if p_has(p, "texto") {
            texto = text_value(p.get("texto"), 4000);
            if texto.chars().count() < 2 {
                return Err(AppError::bad("Escribe el comentario"));
            }
        }
        let tipo_final = if p_has(p, "tipo") { tipo_val } else { map_str(&row, "tipo") };
        let resuelto = if p_has(p, "resuelto") { bool_value(p.get("resuelto")) } else { map_num(&row, "resuelto") != 0.0 };
        conn.execute(
            "UPDATE account_comments SET tipo = ?, texto = ?, resuelto = ?, updated_at = ? WHERE id = ? AND account_id = ?",
            rusqlite::params![tipo_final, texto, if resuelto { 1 } else { 0 }, now, id, account_id],
        )?;
        log_audit(conn, actor, "editar", "comentario", &account_id, &format!("{tipo_final} Â· {}", text(&texto, 120)));
    }
    let comentarios = comments_for(conn, &account_id)?;
    let comentario = comentarios.iter().find(|c| c.get("id").and_then(Value::as_str) == Some(id.as_str())).cloned();
    Ok(json!({ "ok": true, "comentario": comentario, "comentarios": comentarios }))
}

pub fn delete_account_comment(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    ensure_comments_schema(conn)?;
    let p = payload;
    let account_id_raw = if p_str(p, "accountId").is_empty() { p_str(p, "account_id") } else { p_str(p, "accountId") };
    let account = env_account_named(conn, &account_id_raw, flag, "Cuenta")?;
    let account_id = map_str(&account, "id");
    if !can_see_account(conn, actor, &account_id)? {
        return Err(AppError::bad("No tienes acceso a este cliente: no estÃ¡ en tu cartera"));
    }
    let id = text_value(p.get("id"), 80);
    let Some(row) = comment_by_id(conn, &id, &account_id)? else {
        return Err(AppError::bad("Comentario no encontrado"));
    };
    conn.execute("DELETE FROM account_comments WHERE id = ? AND account_id = ?", rusqlite::params![id, account_id])?;
    log_audit(conn, actor, "eliminar", "comentario", &account_id, &text(&map_str(&row, "texto"), 120));
    Ok(json!({ "ok": true, "comentarios": comments_for(conn, &account_id)? }))
}

#[cfg(test)]
mod comment_tests {
    use super::*;
    use rusqlite::Connection;

    fn setup() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE accounts (id TEXT PRIMARY KEY, nombre TEXT, is_demo INTEGER DEFAULT 0);
             INSERT INTO accounts (id, nombre, is_demo) VALUES ('CTE-TEST', 'Empresa Prueba', 0);",
        )
        .unwrap();
        ensure_comments_schema(&conn).unwrap();
        conn
    }

    #[test]
    fn comentarios_crear_listar_actualizar_y_eliminar() {
        let conn = setup();
        let a = save_account_comment(&conn, &json!({"accountId":"CTE-TEST","tipo":"dolor","texto":"Pierden tiempo registrando pedidos a mano."}), None, 0).unwrap();
        assert_eq!(a["comentarios"].as_array().unwrap().len(), 1);
        let id = a["comentario"]["id"].as_str().unwrap().to_string();
        assert_eq!(a["comentario"]["tipo"], json!("dolor"));
        assert_eq!(a["comentario"]["resuelto"], json!(false));
        let b = save_account_comment(&conn, &json!({"accountId":"CTE-TEST","tipo":"atencion","texto":"Enviar propuesta el lunes."}), None, 0).unwrap();
        assert_eq!(b["comentarios"].as_array().unwrap().len(), 2);
        let c = save_account_comment(&conn, &json!({"accountId":"CTE-TEST","id":id,"resuelto":true}), None, 0).unwrap();
        assert_eq!(c["comentario"]["resuelto"], json!(true));
        assert_eq!(c["comentario"]["texto"], json!("Pierden tiempo registrando pedidos a mano."));
        let d = save_account_comment(&conn, &json!({"accountId":"CTE-TEST","id":id,"texto":"Dolor validado con gerencia."}), None, 0).unwrap();
        assert_eq!(d["comentario"]["texto"], json!("Dolor validado con gerencia."));
        let e = delete_account_comment(&conn, &json!({"accountId":"CTE-TEST","id":id}), None, 0).unwrap();
        assert_eq!(e["comentarios"].as_array().unwrap().len(), 1);
        assert!(save_account_comment(&conn, &json!({"accountId":"CTE-TEST","texto":" "}), None, 0).is_err());
    }
}
