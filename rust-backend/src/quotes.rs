use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::accounts::{RowMap, env_account_named, map_num, map_str, row_to_map};
use crate::error::{AppError, AppResult};
use crate::portfolio::{PortfolioScope, portfolio_scope};
use crate::settings::now_iso;
use crate::users::PublicUser;
use crate::util::{next_id, norm_key, now_plus_days_iso, num_value, p_has, p_str, round2, text, value_string};

fn forbidden(message: &str) -> AppError {
    AppError { status: StatusCode::FORBIDDEN, message: message.to_string() }
}

fn quote_row(conn: &Connection, id: &str, flag: i64) -> AppResult<RowMap> {
    let mut stmt = conn.prepare("SELECT * FROM quotes WHERE id = ?")?;
    let mut rows = stmt.query([id])?;
    let Some(row) = rows.next()? else {
        return Err(AppError::bad("Cotización no encontrado"));
    };
    let map = row_to_map(row)?;
    if map_num(&map, "is_demo") as i64 != flag {
        let env = if map_num(&map, "is_demo") as i64 != 0 { "simulación" } else { "real" };
        return Err(AppError::bad(format!("Cotización pertenece al otro entorno ({env})")));
    }
    Ok(map)
}

fn quote_for_detail(conn: &Connection, id: &str, flag: i64) -> AppResult<RowMap> {
    let mut stmt = conn.prepare("SELECT * FROM quotes WHERE id = ?")?;
    let mut rows = stmt.query([id])?;
    let Some(row) = rows.next()? else {
        return Err(AppError::bad("Cotización no encontrada"));
    };
    let map = row_to_map(row)?;
    if map_num(&map, "is_demo") as i64 != flag {
        return Err(AppError::bad("Cotización no encontrada"));
    }
    Ok(map)
}

fn quote_visible(quote: &RowMap, scope: &Option<PortfolioScope>) -> AppResult<()> {
    let Some(scope) = scope else { return Ok(()) };
    let account_id = map_str(quote, "account_id");
    if !account_id.is_empty() && scope.ids.contains(&account_id) {
        return Ok(());
    }
    if scope.names.contains(&norm_key(&map_str(quote, "cuenta"))) {
        return Ok(());
    }
    Err(forbidden("Esa cotización no pertenece a tus clientes"))
}

fn account_email_for(conn: &Connection, quote: &RowMap) -> AppResult<String> {
    let account_id = map_str(quote, "account_id");
    let email: Option<String> = if !account_id.is_empty() {
        conn.query_row("SELECT email FROM accounts WHERE id = ?", [&account_id], |r| r.get::<_, Option<String>>(0)).optional()?.flatten()
    } else {
        let is_demo = if map_num(quote, "is_demo") != 0.0 { 1 } else { 0 };
        conn.query_row(
            "SELECT email FROM accounts WHERE lower(nombre) = lower(?) AND is_demo = ?",
            rusqlite::params![map_str(quote, "cuenta"), is_demo],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten()
    };
    Ok(email.unwrap_or_default().trim().to_string())
}

fn quote_items_for(conn: &Connection, quote_id: &str) -> AppResult<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM quote_items WHERE quote_id = ? ORDER BY orden, id")?;
    let mapped = stmt.query_map([quote_id], row_to_map)?;
    let mut out = Vec::new();
    for it in mapped.filter_map(Result::ok) {
        let cantidad = map_num(&it, "cantidad");
        let precio = map_num(&it, "precio");
        out.push(json!({
            "id": map_str(&it, "id"),
            "concepto": map_str(&it, "concepto"),
            "detalle": map_str(&it, "detalle"),
            "cantidad": cantidad,
            "unidad": map_str(&it, "unidad"),
            "precio": precio,
            "subtotal": round2(precio * cantidad),
            "orderId": map_str(&it, "order_id")
        }));
    }
    Ok(out)
}

pub fn quote_view(conn: &Connection, quote: &RowMap) -> AppResult<Value> {
    let items = quote_items_for(conn, &map_str(quote, "id"))?;
    let subtotal = round2(items.iter().map(|it| it.get("subtotal").and_then(Value::as_f64).unwrap_or(0.0)).sum());
    let descuento = map_num(quote, "descuento").clamp(0.0, 100.0);
    let descuento_importe = round2(subtotal * descuento / 100.0);
    let envio = map_num(quote, "envio").max(0.0);
    let total = round2(subtotal - descuento_importe + envio);
    let margen = if subtotal > 0.0 { round2(((subtotal - descuento_importe) / subtotal) * 100.0) } else { 0.0 };
    let cuenta = map_str(quote, "cuenta");
    let email = account_email_for(conn, quote)?;
    Ok(json!({
        "id": map_str(quote, "id"),
        "numero": map_str(quote, "numero"),
        "cuenta": cuenta,
        "accountId": map_str(quote, "account_id"),
        "estado": map_str(quote, "estado"),
        "descuento": descuento,
        "subtotal": subtotal,
        "descuentoImporte": descuento_importe,
        "envio": envio,
        "total": total,
        "moneda": map_str(quote, "moneda"),
        "validez": map_str(quote, "validez"),
        "firmante": map_str(quote, "firmante"),
        "email_cliente": map_str(quote, "email_cliente"),
        "enviada_at": map_str(quote, "enviada_at"),
        "margen": margen,
        "items": items,
        "account": {
            "nombre": cuenta,
            "email": email,
            "ciudad": "",
            "estado": "",
            "zip": ""
        },
        "created_at": map_str(quote, "created_at"),
        "updated_at": map_str(quote, "updated_at")
    }))
}

pub fn quotes_data(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let scope = portfolio_scope(conn, actor, flag)?;
    let mut stmt = conn.prepare("SELECT * FROM quotes WHERE is_demo = ? ORDER BY created_at DESC")?;
    let mapped = stmt.query_map([flag], row_to_map)?;
    let mut rows: Vec<RowMap> = mapped.filter_map(Result::ok).collect();
    if let Some(ref sc) = scope {
        rows.retain(|q| sc.contains(&map_str(q, "account_id"), &map_str(q, "cuenta")));
    }
    let mut quotes = Vec::new();
    let mut selected = Value::Null;
    for (idx, q) in rows.iter().enumerate() {
        let view = quote_view(conn, q)?;
        quotes.push(json!({
            "id": view["id"],
            "numero": view["numero"],
            "cuenta": view["cuenta"],
            "accountId": view["accountId"],
            "estado": view["estado"],
            "total": view["total"],
            "validez": view["validez"]
        }));
        if idx == 0 {
            selected = view;
        }
    }
    Ok(json!({ "quotes": quotes, "selected": selected }))
}

pub fn quote_detail(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let id = match payload {
        Value::String(s) => s.clone(),
        _ => {
            let v = p_str(payload, "id");
            if v.is_empty() { value_string(Some(payload)) } else { v }
        }
    };
    let quote = quote_for_detail(conn, &id, flag)?;
    quote_visible(&quote, &portfolio_scope(conn, actor, flag)?)?;
    quote_view(conn, &quote)
}

pub fn create_quote(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let account_id_req = p_str(p, "accountId");
    let account = if account_id_req.is_empty() {
        None
    } else {
        let acc = env_account_named(conn, &account_id_req, flag, "Cuenta")?;
        if let Some(scope) = portfolio_scope(conn, actor, flag)? {
            if !scope.ids.contains(&map_str(&acc, "id")) {
                return Err(forbidden("Ese cliente no está en tu cartera"));
            }
        }
        Some(acc)
    };
    let cuenta_raw = {
        let v = p_str(p, "cuenta");
        if v.is_empty() { account.as_ref().map(|a| map_str(a, "nombre")).unwrap_or_default() } else { v }
    };
    let cuenta = text(&cuenta_raw, 200);
    if cuenta.is_empty() {
        return Err(AppError::bad("Selecciona o escribe el cliente de la cotización"));
    }
    let id = next_id(conn, "quotes", "QTE", 1001)?;
    let numero = format!("#QT-{}", &id[4..]);
    let created = now_iso();
    let validez = now_plus_days_iso(30);
    let firmante_raw = {
        let v = p_str(p, "firmante");
        if v.is_empty() { account.as_ref().map(|a| map_str(a, "contacto")).unwrap_or_default() } else { v }
    };
    let firmante = text(&firmante_raw, 0);
    let email_raw = {
        let a = p_str(p, "email");
        let b = p_str(p, "email_cliente");
        if !a.is_empty() { a } else if !b.is_empty() { b } else { account.as_ref().map(|acc| map_str(acc, "email")).unwrap_or_default() }
    };
    let email = text(&email_raw, 200);
    let account_id = account.as_ref().map(|a| map_str(a, "id")).unwrap_or_default();
    conn.execute(
        "INSERT INTO quotes (id, numero, cuenta, account_id, estado, descuento, envio, moneda, validez, firmante, email_cliente, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'borrador', 0, 0, 'USD', ?, ?, ?, ?, ?, ?)",
        rusqlite::params![id, numero, cuenta, account_id, validez, firmante, email, flag, created, created],
    )?;
    let row = quote_row(conn, &id, flag)?;
    Ok(json!({ "ok": true, "quote": quote_view(conn, &row)? }))
}

pub fn add_quote_item(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let quote = quote_row(conn, &p_str(p, "quoteId"), flag)?;
    quote_visible(&quote, &portfolio_scope(conn, actor, flag)?)?;
    let concepto_raw = {
        let a = p_str(p, "concepto");
        let b = p_str(p, "descripcion");
        let c = p_str(p, "detalle");
        if !a.is_empty() { a } else if !b.is_empty() { b } else { c }
    };
    let concepto = text(&concepto_raw, 200);
    if concepto.is_empty() {
        return Err(AppError::bad("Escribe el concepto de la línea"));
    }
    let quote_id = map_str(&quote, "id");
    let count: i64 = conn.query_row("SELECT COUNT(*) AS n FROM quote_items WHERE quote_id = ?", [&quote_id], |r| r.get(0))?;
    let id = next_id(conn, "quote_items", "QIT", 5001)?;
    let cantidad = num_value(p.get("cantidad")).max(1.0);
    let unidad_raw = text(&p_str(p, "unidad"), 40);
    let unidad = if unidad_raw.is_empty() { "unidad".to_string() } else { unidad_raw };
    let precio = num_value(p.get("precio")).max(0.0);
    conn.execute(
        "INSERT INTO quote_items (id, quote_id, order_id, concepto, detalle, cantidad, unidad, precio, orden) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?)",
        rusqlite::params![id, quote_id, concepto, text(&p_str(p, "detalle"), 300), cantidad, unidad, precio, count + 1],
    )?;
    conn.execute("UPDATE quotes SET updated_at = ? WHERE id = ?", rusqlite::params![now_iso(), quote_id])?;
    let row = quote_row(conn, &quote_id, flag)?;
    Ok(json!({ "ok": true, "quote": quote_view(conn, &row)? }))
}

fn put_sql(sets: &mut Vec<String>, values: &mut Vec<rusqlite::types::Value>, column: &str, value: rusqlite::types::Value) {
    sets.push(format!("{column} = ?"));
    values.push(value);
}

pub fn save_quote(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let quote = quote_row(conn, &p_str(p, "id"), flag)?;
    quote_visible(&quote, &portfolio_scope(conn, actor, flag)?)?;
    let quote_id = map_str(&quote, "id");
    let mut sets: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();
    if p_has(p, "descuento") {
        put_sql(&mut sets, &mut values, "descuento", rusqlite::types::Value::Real(num_value(p.get("descuento")).clamp(0.0, 100.0)));
    }
    if p_has(p, "envio") {
        put_sql(&mut sets, &mut values, "envio", rusqlite::types::Value::Real(num_value(p.get("envio")).max(0.0)));
    }
    if p_has(p, "cuenta") {
        let t = text(&p_str(p, "cuenta"), 200);
        if !t.is_empty() {
            put_sql(&mut sets, &mut values, "cuenta", rusqlite::types::Value::Text(t));
        }
    }
    if p_has(p, "firmante") {
        put_sql(&mut sets, &mut values, "firmante", rusqlite::types::Value::Text(text(&p_str(p, "firmante"), 200)));
    }
    if p_has(p, "email") || p_has(p, "email_cliente") {
        let raw = if p_has(p, "email") { p_str(p, "email") } else { p_str(p, "email_cliente") };
        put_sql(&mut sets, &mut values, "email_cliente", rusqlite::types::Value::Text(text(&raw, 200)));
    }
    if p_has(p, "validez") {
        let validez = match p.get("validez") {
            Some(Value::Null) => "null".to_string(),
            Some(Value::String(s)) => s.clone(),
            Some(v) => value_string(Some(v)),
            None => String::new(),
        };
        put_sql(&mut sets, &mut values, "validez", rusqlite::types::Value::Text(validez));
    }
    if p_has(p, "moneda") {
        let m = text(&p_str(p, "moneda"), 8);
        put_sql(&mut sets, &mut values, "moneda", rusqlite::types::Value::Text(if m.is_empty() { "USD".to_string() } else { m }));
    }
    if sets.is_empty() {
        return Err(AppError::bad("No hay cambios que guardar"));
    }
    put_sql(&mut sets, &mut values, "updated_at", rusqlite::types::Value::Text(now_iso()));
    values.push(rusqlite::types::Value::Text(quote_id.clone()));
    let sql = format!("UPDATE quotes SET {} WHERE id = ?", sets.join(", "));
    conn.execute(&sql, rusqlite::params_from_iter(values.iter().map(|v| v as &dyn rusqlite::ToSql)))?;
    let row = quote_row(conn, &quote_id, flag)?;
    Ok(json!({ "ok": true, "quote": quote_view(conn, &row)? }))
}

pub fn quote_draft(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let quote = quote_row(conn, &p_str(payload, "id"), flag)?;
    quote_visible(&quote, &portfolio_scope(conn, actor, flag)?)?;
    let quote_id = map_str(&quote, "id");
    conn.execute("UPDATE quotes SET estado = 'borrador', updated_at = ? WHERE id = ?", rusqlite::params![now_iso(), quote_id])?;
    let row = quote_row(conn, &quote_id, flag)?;
    Ok(json!({ "ok": true, "quote": quote_view(conn, &row)? }))
}

pub fn delete_quote(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let id = {
        let a = p_str(p, "id");
        if a.is_empty() { p_str(p, "quoteId") } else { a }
    };
    let quote = quote_row(conn, &id, flag)?;
    quote_visible(&quote, &portfolio_scope(conn, actor, flag)?)?;
    let quote_id = map_str(&quote, "id");
    conn.execute("DELETE FROM quote_items WHERE quote_id = ?", [&quote_id])?;
    conn.execute("DELETE FROM quotes WHERE id = ?", [&quote_id])?;
    Ok(json!({ "ok": true, "eliminada": quote_id, "numero": map_str(&quote, "numero"), "cuenta": map_str(&quote, "cuenta") }))
}
