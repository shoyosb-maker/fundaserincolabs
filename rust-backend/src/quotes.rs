use axum::http::StatusCode;
use chrono::{Datelike, Local};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::accounts::{RowMap, env_account_named, map_num, map_str, row_to_map};
use crate::error::{AppError, AppResult};
use crate::portfolio::{PortfolioScope, portfolio_scope};
use crate::settings::{now_iso, public_settings};
use crate::smtp::{emails_of, escape_html};
use crate::state::AppState;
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

fn js_num(value: f64) -> String {
    if !value.is_finite() {
        return "0".to_string();
    }
    if value.fract() == 0.0 {
        format!("{}", value as i64)
    } else {
        format!("{value}")
    }
}

fn money_full(value: f64) -> String {
    let value = if value.is_finite() { value } else { 0.0 };
    let negative = value < 0.0;
    let fixed = format!("{:.2}", value.abs());
    let (integer, decimals) = fixed.split_once('.').unwrap_or((fixed.as_str(), "00"));
    let mut grouped = String::new();
    let chars: Vec<char> = integer.chars().collect();
    for (i, ch) in chars.iter().enumerate() {
        if i > 0 && (chars.len() - i) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(*ch);
    }
    format!("${}{}.{}", if negative { "-" } else { "" }, grouped, decimals)
}

fn fecha_corta(iso: &str) -> String {
    match chrono::DateTime::parse_from_rfc3339(iso) {
        Ok(parsed) => {
            let local = parsed.with_timezone(&Local);
            format!("{:02}/{:02}/{}", local.day(), local.month(), local.year())
        }
        Err(_) => iso.to_string(),
    }
}

fn view_text(view: &Value, key: &str) -> String {
    view.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

pub async fn send_quote(state: &AppState, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let (quote_id, view, marca) = state.db.with_conn_app(|conn| {
        let quote = quote_row(conn, &p_str(p, "id"), flag)?;
        quote_visible(&quote, &portfolio_scope(conn, actor, flag)?)?;
        let view = quote_view(conn, &quote)?;
        let settings = public_settings(conn);
        let brand = settings.get("brand_name").and_then(Value::as_str).unwrap_or("");
        let marca = if brand.is_empty() { "Fundaserinco".to_string() } else { brand.to_string() };
        Ok((map_str(&quote, "id"), view, marca))
    })?;

    let destino_raw = {
        let mut chosen = String::new();
        for candidate in [
            p_str(p, "email"),
            p_str(p, "para"),
            view_text(&view, "email_cliente"),
            view.get("account").map(|a| view_text(a, "email")).unwrap_or_default(),
        ] {
            if !candidate.is_empty() {
                chosen = candidate;
                break;
            }
        }
        chosen
    };
    let destino = emails_of(&destino_raw).into_iter().next().unwrap_or_default();
    if destino.is_empty() {
        return Err(AppError::bad("Escribe el correo del cliente para enviar la cotización"));
    }
    let items = view.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
    if items.is_empty() {
        return Err(AppError::bad("La cotización no tiene partidas: agrega al menos un pedido antes de enviarla"));
    }

    let numero = view_text(&view, "numero");
    let cuenta = view_text(&view, "cuenta");
    let firmante = view_text(&view, "firmante");
    let asunto = {
        let value = text(&p_str(p, "asunto"), 200);
        if value.is_empty() {
            format!("Propuesta {numero} · {marca}")
        } else {
            value
        }
    };
    let nota = {
        let raw = {
            let a = p_str(p, "mensaje");
            if !a.is_empty() { a } else { p_str(p, "cuerpo") }
        };
        text(&raw, 2000)
    };
    let subtotal = num_value(view.get("subtotal"));
    let descuento = num_value(view.get("descuento"));
    let descuento_importe = num_value(view.get("descuentoImporte"));
    let envio = num_value(view.get("envio"));
    let total = num_value(view.get("total"));
    let validez = view_text(&view, "validez");

    let filas = items
        .iter()
        .map(|it| {
            let concepto = escape_html(&value_string(it.get("concepto")));
            let detalle = value_string(it.get("detalle"));
            let detalle_html = if !detalle.is_empty() {
                format!("<div style=\"font-size:11px;color:#777\">{}</div>", escape_html(&detalle))
            } else {
                String::new()
            };
            let cantidad = js_num(num_value(it.get("cantidad")));
            let unidad = escape_html(&value_string(it.get("unidad")));
            let precio = money_full(num_value(it.get("precio")));
            let subtotal_item = money_full(num_value(it.get("subtotal")));
            format!(
                "<tr><td style=\"padding:7px 0;border-bottom:1px solid #eee\">{concepto}{detalle_html}</td><td style=\"padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap\">{cantidad} {unidad}</td><td style=\"padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap\">{precio}</td><td style=\"padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap\">{subtotal_item}</td></tr>"
            )
        })
        .collect::<Vec<_>>()
        .join("");

    let lineas_texto = items
        .iter()
        .map(|it| {
            let concepto = value_string(it.get("concepto"));
            let cantidad = js_num(num_value(it.get("cantidad")));
            let unidad = value_string(it.get("unidad"));
            let precio = money_full(num_value(it.get("precio")));
            let subtotal_item = money_full(num_value(it.get("subtotal")));
            format!("- {concepto} · {cantidad} {unidad} × {precio} = {subtotal_item}")
        })
        .collect::<Vec<_>>()
        .join("\n");

    let saludo = if firmante.is_empty() { cuenta.clone() } else { firmante.clone() };
    let nota_default = format!("Te compartimos la propuesta {numero} con el detalle de tu pedido.");
    let nota_final = if nota.is_empty() { nota_default.clone() } else { nota.clone() };
    let texto = [
        format!("Hola {saludo},"),
        String::new(),
        nota_final.clone(),
        String::new(),
        lineas_texto,
        String::new(),
        format!("Subtotal: {}", money_full(subtotal)),
        format!("Descuento ({}%): -{}", js_num(descuento), money_full(descuento_importe)),
        format!("Envío: {}", money_full(envio)),
        format!("Total: {}", money_full(total)),
        String::new(),
        format!("Oferta válida hasta el {}.", fecha_corta(&validez)),
        String::new(),
        "Quedamos atentos a tu confirmación.".to_string(),
        marca.clone(),
    ]
    .join("\n");

    let html = format!(
        "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#1a1a1a;max-width:640px\"><div style=\"border-bottom:2px solid #C6A15B;padding-bottom:10px;margin-bottom:18px\"><div style=\"font-size:19px;font-weight:700\">{marca_html}</div><div style=\"font-size:11px;color:#777\">Propuesta {numero_html}</div></div><p style=\"margin:0 0 10px\">Hola {saludo_html},</p><p style=\"margin:0 0 16px;line-height:1.55\">{nota_html}</p><table style=\"width:100%;border-collapse:collapse;font-size:12px\"><thead><tr style=\"text-align:left;color:#777;font-size:11px\"><th style=\"padding-bottom:6px\">Concepto</th><th style=\"padding-bottom:6px;text-align:right\">Cantidad</th><th style=\"padding-bottom:6px;text-align:right\">Precio</th><th style=\"padding-bottom:6px;text-align:right\">Subtotal</th></tr></thead><tbody>{filas}</tbody></table><table style=\"width:100%;border-collapse:collapse;margin-top:16px;font-size:12px\"><tr><td style=\"padding:2px 0\">Subtotal</td><td style=\"padding:2px 0;text-align:right\">{subtotal_html}</td></tr><tr><td style=\"padding:2px 0\">Descuento ({descuento_html}%)</td><td style=\"padding:2px 0;text-align:right\">-{descuento_importe_html}</td></tr><tr><td style=\"padding:2px 0\">Envío</td><td style=\"padding:2px 0;text-align:right\">{envio_html}</td></tr><tr><td style=\"padding:8px 0;border-top:1px solid #ddd;font-size:15px;font-weight:700\">Total</td><td style=\"padding:8px 0;border-top:1px solid #ddd;text-align:right;font-size:15px;font-weight:700\">{total_html}</td></tr></table><p style=\"margin:16px 0 0;font-size:11px;color:#777\">Oferta válida hasta el {validez_html} · Pago Neto 30 días.</p><p style=\"margin:10px 0 0\">Quedamos atentos a tu confirmación.<br>{marca_html}</p></div>",
        marca_html = escape_html(&marca),
        numero_html = escape_html(&numero),
        saludo_html = escape_html(&saludo),
        nota_html = escape_html(&nota_final),
        subtotal_html = money_full(subtotal),
        descuento_html = js_num(descuento),
        descuento_importe_html = money_full(descuento_importe),
        envio_html = money_full(envio),
        total_html = money_full(total),
        validez_html = fecha_corta(&validez),
    );

    let correo_args = json!({
        "para": destino,
        "asunto": asunto,
        "cuerpo": texto,
        "html": html,
        "cuenta": cuenta,
        "contacto": firmante,
        "accountId": view_text(&view, "accountId"),
        "origen": "cotizacion"
    });
    let correo = crate::email::enviar_correo(state, &correo_args).await?;
    let correo_id = correo.get("id").and_then(Value::as_str).unwrap_or("").to_string();
    let aviso = correo.get("aviso").cloned().unwrap_or(Value::Null);

    state.db.with_conn_app(|conn| {
        let ahora = now_iso();
        conn.execute(
            "UPDATE quotes SET estado = 'enviada', email_cliente = ?, enviada_at = ?, updated_at = ? WHERE id = ?",
            rusqlite::params![destino, ahora, ahora, quote_id],
        )?;
        crate::audit::log_audit(conn, actor, "enviar", "cotizacion", &quote_id, &format!("{numero} · {destino}"));
        let row = quote_row(conn, &quote_id, flag)?;
        Ok(json!({
            "ok": true,
            "enviada": true,
            "para": destino,
            "correo_id": correo_id,
            "aviso": aviso,
            "quote": quote_view(conn, &row)?
        }))
    })
}
