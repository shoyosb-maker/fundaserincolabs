use std::cmp::Ordering;
use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::types::Value as SqlValue;
use rusqlite::{Connection, OptionalExtension, params_from_iter};
use serde_json::{Map, Value, json};

use crate::admin_ops::date_only;
use crate::audit::log_audit;
use crate::chats::{js_full_string, js_or_empty, json_number, num};
use crate::error::{AppError, AppResult};
use crate::pipeline;
use crate::portfolio::portfolio_scope;
use crate::settings::now_iso;
use crate::users::{PublicUser, js_truthy};
use crate::util::{base36, round2, strip_accents, text};

const MAX_ROWS: usize = 2000;
static IMPORT_SEQ: AtomicUsize = AtomicUsize::new(0);

struct CsvTemplate {
    label: &'static str,
    columns: &'static [&'static str],
    required: &'static [&'static str],
    example: &'static [&'static str],
}

const TPL_CLIENTES: CsvTemplate = CsvTemplate {
    label: "Clientes y direcciones",
    columns: &["client_name", "tipo", "tax_id", "email", "phone", "address_line", "city", "state", "zip", "notes"],
    required: &["client_name", "city", "state"],
    example: &[
        "client_name,tipo,tax_id,email,phone,address_line,city,state,zip,notes",
        "Finca La Esperanza,empresa,900123456,compras@laesperanza.co,+57 300 123 4567,Calle 10 #5-20,Manizales,Caldas,170001,Cliente mayorista",
    ],
};

const TPL_PROSPECTOS: CsvTemplate = CsvTemplate {
    label: "Prospectos",
    columns: &["client_name", "contacto", "email", "phone", "city", "state", "origen", "valor", "etapa", "owner", "notes"],
    required: &["client_name"],
    example: &[
        "client_name,contacto,email,phone,city,state,origen,valor,etapa,owner,notes",
        "Hacienda El Roble,María Gómez,maria@elroble.co,+57 310 555 0177,Pereira,Risaralda,Formulario web,1500,Calificación IA,,Interesada en 50 unidades",
    ],
};

fn get_template(tipo: &str) -> Option<&'static CsvTemplate> {
    match tipo {
        "clientes" => Some(&TPL_CLIENTES),
        "prospectos" => Some(&TPL_PROSPECTOS),
        _ => None,
    }
}

fn template_value(tipo: &str) -> AppResult<Value> {
    let t = get_template(tipo).ok_or_else(|| AppError::bad("Tipo de importación no válido"))?;
    let ejemplo = format!("{}\r\n", t.example.join("\r\n"));
    Ok(json!({
        "tipo": tipo,
        "label": t.label,
        "columns": t.columns,
        "required": t.required,
        "csv": ejemplo,
    }))
}

pub fn csv_template(payload: &Value) -> AppResult<Value> {
    let tipo = match payload.get("tipo").filter(|v| js_truthy(Some(v))) {
        Some(value) => js_full_string(Some(value)),
        None => "clientes".to_string(),
    };
    template_value(&tipo)
}

struct ParsedCsv {
    headers: Vec<String>,
    rows: Vec<Map<String, Value>>,
}

fn input_string(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(v) => js_full_string(Some(v)),
    }
}

fn detect_delimiter(line: &str) -> char {
    let commas = line.matches(',').count();
    let semis = line.matches(';').count();
    let tabs = line.matches('\t').count();
    if tabs > commas && tabs > semis {
        '\t'
    } else if semis > commas {
        ';'
    } else {
        ','
    }
}

fn parse_csv(input: &str) -> ParsedCsv {
    let raw = input.strip_prefix('\u{feff}').unwrap_or(input);
    if raw.trim().is_empty() {
        return ParsedCsv { headers: Vec::new(), rows: Vec::new() };
    }
    let first_line = raw.split('\n').next().unwrap_or("").trim_end_matches('\r');
    let delim = detect_delimiter(first_line);
    let chars: Vec<char> = raw.chars().collect();
    let mut records: Vec<Vec<String>> = Vec::new();
    let mut field = String::new();
    let mut row: Vec<String> = Vec::new();
    let mut in_quotes = false;
    let mut i = 0usize;
    while i < chars.len() {
        let ch = chars[i];
        if in_quotes {
            if ch == '"' {
                if chars.get(i + 1) == Some(&'"') {
                    field.push('"');
                    i += 2;
                    continue;
                }
                in_quotes = false;
            } else {
                field.push(ch);
            }
            i += 1;
            continue;
        }
        if ch == '"' {
            in_quotes = true;
            i += 1;
            continue;
        }
        if ch == delim {
            row.push(std::mem::take(&mut field));
            i += 1;
            continue;
        }
        if ch == '\r' {
            i += 1;
            continue;
        }
        if ch == '\n' {
            row.push(std::mem::take(&mut field));
            records.push(std::mem::take(&mut row));
            i += 1;
            continue;
        }
        field.push(ch);
        i += 1;
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        records.push(row);
    }
    let clean: Vec<Vec<String>> = records
        .into_iter()
        .filter(|r| r.iter().any(|c| !c.trim().is_empty()))
        .collect();
    if clean.is_empty() {
        return ParsedCsv { headers: Vec::new(), rows: Vec::new() };
    }
    let headers: Vec<String> = clean[0].iter().map(|h| h.trim().to_lowercase()).collect();
    let rows = clean
        .iter()
        .skip(1)
        .enumerate()
        .map(|(index, cells)| {
            let mut obj = Map::new();
            for (col_index, header) in headers.iter().enumerate() {
                let value = cells.get(col_index).map(|s| s.trim().to_string()).unwrap_or_default();
                obj.insert(header.clone(), Value::String(value));
            }
            obj.insert("__fila".to_string(), json!(index + 2));
            obj
        })
        .collect();
    ParsedCsv { headers, rows }
}

fn validate_csv(tipo: &str, parsed: &ParsedCsv) -> AppResult<&'static CsvTemplate> {
    let t = get_template(tipo).ok_or_else(|| AppError::bad("Tipo de importación no válido"))?;
    if parsed.headers.is_empty() {
        return Err(AppError::bad("El archivo está vacío o no tiene encabezados"));
    }
    let faltantes: Vec<&str> = t.required.iter().copied().filter(|col| !parsed.headers.iter().any(|h| h == col)).collect();
    if !faltantes.is_empty() {
        return Err(AppError::internal(format!("Faltan columnas obligatorias: {}", faltantes.join(", "))));
    }
    if parsed.rows.len() > MAX_ROWS {
        return Err(AppError::bad(format!("El archivo supera el límite de {MAX_ROWS} filas por carga")));
    }
    Ok(t)
}

fn is_email(value: &str) -> bool {
    let s = value.trim();
    let Some((local, domain)) = s.split_once('@') else { return false };
    let invalid = |part: &str| part.is_empty() || part.chars().any(|c| c.is_whitespace() || c == '@');
    if invalid(local) || invalid(domain) {
        return false;
    }
    match domain.find('.') {
        Some(dot) => dot > 0 && dot < domain.len() - 1,
        None => false,
    }
}

fn csv_cell(value: &str) -> String {
    if value.contains([',', '"', '\n', ';']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn to_csv(headers: &[&str], rows: &[Vec<String>]) -> String {
    let mut lines: Vec<String> = Vec::new();
    lines.push(headers.iter().map(|h| csv_cell(h)).collect::<Vec<_>>().join(","));
    for row in rows {
        lines.push(row.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(","));
    }
    lines.join("\r\n")
}

fn row_value<'a>(row: &'a Map<String, Value>, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

fn row_problems(tipo: &str, row: &Map<String, Value>) -> Vec<String> {
    let mut problems = Vec::new();
    let Some(t) = get_template(tipo) else { return problems };
    for col in t.required {
        if row_value(row, col).trim().is_empty() {
            problems.push(format!("falta {col}"));
        }
    }
    let email = row_value(row, "email");
    if !email.is_empty() && !is_email(email) {
        problems.push("email inválido".to_string());
    }
    let zip = row_value(row, "zip");
    if !zip.is_empty() {
        let z = zip.trim();
        if z.is_empty() || z.len() > 6 || !z.chars().all(|c| c.is_ascii_digit()) {
            problems.push("código postal inválido".to_string());
        }
    }
    problems
}

fn account_duplicate(conn: &Connection, row: &Map<String, Value>, flag: i64) -> AppResult<Option<&'static str>> {
    let tax_id = row_value(row, "tax_id").trim();
    if !tax_id.is_empty() {
        let hit: Option<String> = conn
            .query_row("SELECT id FROM accounts WHERE tax_id = ? AND is_demo = ?", rusqlite::params![tax_id, flag], |r| r.get(0))
            .optional()?;
        if hit.is_some() {
            return Ok(Some("cliente ya existe (tax_id)"));
        }
    }
    let hit2: Option<String> = conn
        .query_row(
            "SELECT id FROM accounts WHERE lower(nombre) = lower(?) AND lower(ciudad) = lower(?) AND is_demo = ?",
            rusqlite::params![row_value(row, "client_name").trim(), row_value(row, "city").trim(), flag],
            |r| r.get(0),
        )
        .optional()?;
    if hit2.is_some() {
        return Ok(Some("cliente ya existe (nombre + ciudad)"));
    }
    Ok(None)
}

struct Reject {
    fila: i64,
    motivo: String,
}

fn rejects_csv(rejects: &[Reject]) -> String {
    let rows: Vec<Vec<String>> = rejects.iter().map(|r| vec![r.fila.to_string(), r.motivo.clone()]).collect();
    to_csv(&["fila", "motivo"], &rows)
}

fn preview_report(conn: &Connection, payload: &Value, flag: i64) -> AppResult<(Value, Vec<Reject>)> {
    let tipo = js_or_empty(payload.get("tipo"));
    let parsed = parse_csv(&input_string(payload.get("csv")));
    let template = validate_csv(&tipo, &parsed)?;
    let mut vistos: HashSet<String> = HashSet::new();
    let mut rejects: Vec<Reject> = Vec::new();
    let mut validos: Vec<Map<String, Value>> = Vec::new();
    for row in &parsed.rows {
        let mut problems = row_problems(&tipo, row);
        if tipo == "clientes" {
            if let Some(dup) = account_duplicate(conn, row, flag)? {
                problems.push(dup.to_string());
            }
        }
        let llave = if tipo == "clientes" {
            format!("{}|{}|{}", row_value(row, "client_name"), row_value(row, "tax_id"), row_value(row, "city")).to_lowercase()
        } else {
            format!("{}|{}", row_value(row, "client_name"), row_value(row, "email")).to_lowercase()
        };
        if !vistos.insert(llave) {
            problems.push("fila repetida en el archivo".to_string());
        }
        if !problems.is_empty() {
            let fila = row.get("__fila").and_then(Value::as_i64).unwrap_or(0);
            rejects.push(Reject { fila, motivo: problems.join("; ") });
        } else {
            validos.push(row.clone());
        }
    }
    let rechazos_csv = rejects_csv(&rejects);
    let preview: Vec<Value> = validos.iter().take(50).cloned().map(Value::Object).collect();
    let value = json!({
        "tipo": tipo,
        "total": parsed.rows.len(),
        "validos": validos.len(),
        "rechazados": rejects.len(),
        "rejects": rejects.iter().map(|r| json!({ "fila": r.fila, "motivo": r.motivo })).collect::<Vec<_>>(),
        "rechazosCsv": rechazos_csv,
        "preview": preview,
        "columns": template.columns,
    });
    Ok((value, rejects))
}

pub fn csv_preview(conn: &Connection, payload: &Value, flag: i64) -> AppResult<Value> {
    Ok(preview_report(conn, payload, flag)?.0)
}

fn account_email_query(conn: &Connection, sql: &str, args: &[&str], flag: i64) -> AppResult<Option<String>> {
    let mut values: Vec<SqlValue> = args.iter().map(|s| SqlValue::Text((*s).to_string())).collect();
    values.push(SqlValue::Integer(flag));
    let hit: Option<String> = conn
        .query_row(sql, params_from_iter(values.iter()), |r| r.get(0))
        .optional()?;
    Ok(hit)
}

fn import_account_row(conn: &Connection, row: &Map<String, Value>, flag: i64) -> AppResult<()> {
    let nombre = text(row_value(row, "client_name"), 200);
    let tax_id = text(row_value(row, "tax_id"), 40);
    let email = text(row_value(row, "email"), 160);
    let ciudad = text(row_value(row, "city"), 120);
    let estado = text(row_value(row, "state"), 40).to_uppercase();
    let zip = text(row_value(row, "zip"), 12);
    let direccion = text(row_value(row, "address_line"), 300);
    let telefono = text(row_value(row, "phone"), 40);
    let existente = if !tax_id.is_empty() {
        account_email_query(conn, "SELECT id FROM accounts WHERE tax_id = ? AND is_demo = ?", &[&tax_id], flag)?
    } else {
        account_email_query(
            conn,
            "SELECT id FROM accounts WHERE lower(nombre) = lower(?) AND lower(ciudad) = lower(?) AND is_demo = ?",
            &[&nombre, &ciudad],
            flag,
        )?
    };
    if let Some(id) = existente {
        conn.execute(
            "UPDATE accounts SET email = COALESCE(NULLIF(?, ''), email), telefono = COALESCE(NULLIF(?, ''), telefono) WHERE id = ?",
            rusqlite::params![email, telefono, id],
        )?;
        return Ok(());
    }
    let seq = IMPORT_SEQ.fetch_add(1, AtomicOrdering::SeqCst) + 1;
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let id = format!("CTE-{}{seq}", base36(millis).to_uppercase());
    let tipo = if row_value(row, "tipo").to_lowercase() == "persona" { "persona" } else { "empresa" };
    let now = now_iso();
    conn.execute(
        "INSERT INTO accounts (id, nombre, industria, tamano, direccion, ciudad, estado, zip, contacto,
         telefono, salud, arr, riesgo, owner, owner_id, created_at, is_demo, tax_id, email, tipo, tags, notas)
         VALUES (?, ?, '', '', ?, ?, ?, ?, ?, ?, 60, 0, 'Medio', '', '', ?, ?, ?, ?, ?, '', ?)",
        rusqlite::params![
            id,
            nombre,
            direccion,
            ciudad,
            estado,
            zip,
            nombre,
            telefono,
            now,
            flag,
            tax_id,
            email,
            tipo,
            text(row_value(row, "notes"), 500)
        ],
    )?;
    if !direccion.is_empty() {
        conn.execute(
            "INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, ciudad, estado, zip, pais, predeterminada, created_at)
             VALUES (?, ?, 'envio', 'Principal', ?, ?, ?, ?, 'Colombia', 1, ?)",
            rusqlite::params![format!("{id}-A1"), id, direccion, ciudad, estado, zip, now_iso()],
        )?;
    }
    Ok(())
}

fn import_prospect_row(conn: &Connection, row: &Map<String, Value>, root: &Path) -> AppResult<String> {
    let mut stages = pipeline::pipeline_state(conn, root)?;
    let etapa_solicitada = row_value(row, "etapa");
    let target = pipeline::stage_find_index(&stages, etapa_solicitada).or_else(|| if stages.is_empty() { None } else { Some(0) });
    let Some(target) = target else {
        return Err(AppError::bad("No hay etapas de pipeline configuradas"));
    };
    let deal_id = pipeline::next_deal_id(&stages);
    let stage = stages.get_mut(target).and_then(Value::as_object_mut).ok_or_else(|| AppError::bad("No hay etapas de pipeline configuradas"))?;
    let etapa_id = stage.get("id").cloned().unwrap_or(Value::Null);
    let probabilidad = num(stage.get("conv"));
    let valor = num(Some(&Value::String(row_value(row, "valor").to_string()))).max(0.0);
    let origen_txt = text(row_value(row, "origen"), 80);
    let origen = if origen_txt.is_empty() { "Importación CSV".to_string() } else { origen_txt };
    let deal = json!({
        "id": deal_id,
        "cuenta": text(row_value(row, "client_name"), 200),
        "contacto": text(row_value(row, "contacto"), 160),
        "valor": json_number(valor),
        "etapa": etapa_id,
        "probabilidad": json_number(probabilidad),
        "owner": text(row_value(row, "owner"), 120),
        "siguiente_accion": "",
        "cierre_estimado": "",
        "origen": origen,
        "notas": text(row_value(row, "notes"), 500),
    });
    let mut deals = stage.get("deals").and_then(Value::as_array).cloned().unwrap_or_default();
    deals.push(deal);
    stage.insert("deals".to_string(), Value::Array(deals));
    pipeline::pipeline_persist(conn, &stages)?;
    Ok(deal_id)
}

fn actor_label(actor: Option<&PublicUser>) -> String {
    match actor {
        None => "sistema".to_string(),
        Some(user) => {
            if !user.nombre.is_empty() {
                user.nombre.clone()
            } else if !user.usuario.is_empty() {
                user.usuario.clone()
            } else if !user.id.is_empty() {
                user.id.clone()
            } else {
                "sistema".to_string()
            }
        }
    }
}

pub fn csv_commit(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<Value> {
    let tipo = js_or_empty(payload.get("tipo"));
    let (_preview, mut rejects) = preview_report(conn, payload, flag)?;
    let parsed = parse_csv(&input_string(payload.get("csv")));
    let keep_rows: Vec<&Map<String, Value>> = parsed
        .rows
        .iter()
        .filter(|row| {
            let fila = row.get("__fila").and_then(Value::as_i64).unwrap_or(0);
            !rejects.iter().any(|r| r.fila == fila)
        })
        .collect();
    let mut creados = 0usize;
    for row in keep_rows {
        let fila = row.get("__fila").and_then(Value::as_i64).unwrap_or(0);
        let result = if tipo == "clientes" {
            import_account_row(conn, row, flag)
        } else if tipo == "prospectos" {
            import_prospect_row(conn, row, root).map(|_| ())
        } else {
            Err(AppError::bad("Tipo no soportado"))
        };
        match result {
            Ok(()) => creados += 1,
            Err(err) => rejects.push(Reject { fila, motivo: err.message }),
        }
    }
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let job_id = format!("IMP-{}", base36(millis).to_uppercase());
    let detalle = rejects.iter().take(50).map(|r| format!("fila {}: {}", r.fila, r.motivo)).collect::<Vec<_>>().join(" | ");
    conn.execute(
        "INSERT INTO import_jobs (id, tipo, total, creados, rechazados, detalle, actor, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![job_id, tipo, parsed.rows.len() as i64, creados as i64, rejects.len() as i64, detalle, actor_label(actor), now_iso()],
    )?;
    log_audit(conn, actor, "importar", "csv", &job_id, &format!("{tipo}: {creados} creados, {} rechazados", rejects.len()));
    let rechazos_csv = rejects_csv(&rejects);
    Ok(json!({
        "ok": true,
        "jobId": job_id,
        "tipo": tipo,
        "total": parsed.rows.len(),
        "creados": creados,
        "rechazados": rejects.len(),
        "rejects": rejects.iter().map(|r| json!({ "fila": r.fila, "motivo": r.motivo })).collect::<Vec<_>>(),
        "rechazosCsv": rechazos_csv,
    }))
}

fn collation_key(value: &str) -> (Vec<char>, Vec<u8>, Vec<u8>) {
    let mut primary = Vec::new(); let mut accent = Vec::new(); let mut case = Vec::new();
    for original in value.chars() {
        let case_rank = if original.is_uppercase() { 1 } else { 0 };
        for lower in original.to_lowercase() {
            let stripped = strip_accents(&lower.to_string());
            let base = stripped.chars().next().unwrap_or(lower);
            primary.push(base); accent.push(if base == lower { 0 } else { 1 }); case.push(case_rank);
        }
    }
    (primary, accent, case)
}

pub(crate) fn locale_compare(left: &str, right: &str) -> Ordering {
    let a = collation_key(left);
    let b = collation_key(right);
    a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)).then_with(|| a.2.cmp(&b.2)).then_with(|| left.cmp(right))
}

fn sorted_groups(map: BTreeMap<String, i64>, limit: usize) -> Vec<Value> {
    let mut entries: Vec<(String, i64)> = map.into_iter().collect();
    entries.sort_by(|(an, at), (bn, bt)| bt.cmp(at).then_with(|| locale_compare(an, bn)));
    entries
        .into_iter()
        .take(limit)
        .map(|(nombre, total)| json!({ "nombre": nombre, "total": total }))
        .collect()
}

struct ReportRow {
    id: String,
    nombre: String,
    contacto: String,
    telefono: String,
    email: String,
    ciudad: String,
    estado: String,
    owner: String,
    owner_id: String,
    salud: f64,
    arr: f64,
    riesgo: String,
    created_at: String,
}

pub fn reports_data(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let scope = portfolio_scope(conn, actor, flag)?;
    let p = payload.as_object();
    let mut where_parts: Vec<String> = vec!["is_demo = ?".to_string()];
    let mut args: Vec<SqlValue> = vec![SqlValue::Integer(flag)];
    let text_filter = |key: &str| -> Option<String> {
        p.and_then(|m| m.get(key)).filter(|v| js_truthy(Some(v))).map(|v| js_full_string(Some(v)))
    };
    if let Some(estado) = text_filter("estado") {
        where_parts.push("estado = ?".to_string());
        args.push(SqlValue::Text(estado));
    }
    if let Some(ciudad) = text_filter("ciudad") {
        where_parts.push("ciudad = ?".to_string());
        args.push(SqlValue::Text(ciudad));
    }
    if let Some(owner) = text_filter("owner") {
        where_parts.push("(owner LIKE ? OR owner_id = ?)".to_string());
        args.push(SqlValue::Text(format!("%{owner}%")));
        args.push(SqlValue::Text(owner));
    }
    if let Some(cliente) = text_filter("cliente") {
        where_parts.push("(nombre LIKE ? OR id = ?)".to_string());
        args.push(SqlValue::Text(format!("%{cliente}%")));
        args.push(SqlValue::Text(cliente));
    }
    let cuenta_ids: Option<Vec<String>> = if let Some(scope) = scope {
        let mut ids: Vec<String> = scope.ids.into_iter().collect();
        ids.sort();
        Some(ids)
    } else {
        match payload.get("cuentaIds") {
            Some(Value::Array(items)) => Some(items.iter().map(|v| js_full_string(Some(v))).collect()),
            _ => None,
        }
    };
    if let Some(ids) = cuenta_ids {
        if ids.is_empty() {
            where_parts.push("1 = 0".to_string());
        } else {
            where_parts.push(format!("id IN ({})", vec!["?"; ids.len()].join(", ")));
            for id in ids {
                args.push(SqlValue::Text(id));
            }
        }
    }
    let desde = date_only(payload.get("desde"));
    let hasta = date_only(payload.get("hasta"));
    if !desde.is_empty() {
        where_parts.push("substr(created_at,1,10) >= ?".to_string());
        args.push(SqlValue::Text(desde));
    }
    if !hasta.is_empty() {
        where_parts.push("substr(created_at,1,10) <= ?".to_string());
        args.push(SqlValue::Text(hasta));
    }
    let sql = format!(
        "SELECT id, nombre, contacto, telefono, email, ciudad, estado, owner, owner_id, salud, arr, riesgo, created_at
         FROM accounts WHERE {} ORDER BY nombre COLLATE NOCASE",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<ReportRow> = stmt
        .query_map(params_from_iter(args.iter()), |r| {
            Ok(ReportRow {
                id: r.get::<_, Option<String>>(0)?.unwrap_or_default(),
                nombre: r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                contacto: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                telefono: r.get::<_, Option<String>>(3)?.unwrap_or_default(),
                email: r.get::<_, Option<String>>(4)?.unwrap_or_default(),
                ciudad: r.get::<_, Option<String>>(5)?.unwrap_or_default(),
                estado: r.get::<_, Option<String>>(6)?.unwrap_or_default(),
                owner: r.get::<_, Option<String>>(7)?.unwrap_or_default(),
                owner_id: r.get::<_, Option<String>>(8)?.unwrap_or_default(),
                salud: r.get::<_, Option<f64>>(9)?.unwrap_or(0.0),
                arr: r.get::<_, Option<f64>>(10)?.unwrap_or(0.0),
                riesgo: r.get::<_, Option<String>>(11)?.unwrap_or_default(),
                created_at: r.get::<_, Option<String>>(12)?.unwrap_or_default(),
            })
        })?
        .filter_map(Result::ok)
        .collect();
    let mut por_estado: BTreeMap<String, i64> = BTreeMap::new();
    let mut por_ciudad: BTreeMap<String, i64> = BTreeMap::new();
    let mut por_owner: BTreeMap<String, i64> = BTreeMap::new();
    let mut por_riesgo: BTreeMap<String, i64> = BTreeMap::new();
    let mut cartera = 0.0;
    for row in &rows {
        let dep = if row.estado.trim().is_empty() { "Sin departamento".to_string() } else { row.estado.trim().to_string() };
        *por_estado.entry(dep).or_insert(0) += 1;
        let ciu = if row.ciudad.trim().is_empty() { "Sin ciudad".to_string() } else { row.ciudad.trim().to_string() };
        *por_ciudad.entry(ciu).or_insert(0) += 1;
        let own = if row.owner.trim().is_empty() { "Sin asignar".to_string() } else { row.owner.trim().to_string() };
        *por_owner.entry(own).or_insert(0) += 1;
        let riesgo = if row.riesgo.trim().is_empty() { "Sin dato".to_string() } else { row.riesgo.trim().to_string() };
        *por_riesgo.entry(riesgo).or_insert(0) += 1;
        cartera = round2(cartera + if row.arr.is_finite() { row.arr } else { 0.0 });
    }
    let sin_asignar = rows.iter().filter(|r| r.owner_id.is_empty() && r.owner.trim().is_empty()).count();
    let en_riesgo = rows.iter().filter(|r| { let s = if r.salud.is_finite() { r.salud } else { 0.0 }; s > 0.0 && s < 50.0 }).count();
    let items: Vec<Value> = rows
        .iter()
        .map(|r| {
            json!({
                "id": r.id,
                "nombre": r.nombre,
                "contacto": r.contacto,
                "telefono": r.telefono,
                "email": r.email,
                "ciudad": r.ciudad,
                "estado": r.estado,
                "owner": r.owner,
                "salud": json_number(if r.salud.is_finite() { r.salud } else { 0.0 }),
                "cartera": json_number(if r.arr.is_finite() { r.arr } else { 0.0 }),
                "riesgo": r.riesgo,
                "created_at": r.created_at,
            })
        })
        .collect();
    let csv_rows: Vec<Vec<String>> = rows
        .iter()
        .map(|r| {
            vec![
                r.nombre.clone(),
                r.contacto.clone(),
                r.telefono.clone(),
                r.email.clone(),
                r.ciudad.clone(),
                r.estado.clone(),
                r.owner.clone(),
                crate::chats::format_number(if r.salud.is_finite() { r.salud } else { 0.0 }),
                crate::chats::format_number(if r.arr.is_finite() { r.arr } else { 0.0 }),
                r.riesgo.clone(),
                crate::chats::slice_utf16(&r.created_at, 10),
            ]
        })
        .collect();
    let csv = to_csv(
        &["Cliente", "Contacto", "Telefono", "Correo", "Ciudad", "Departamento", "Comercial", "Salud", "Cartera", "Riesgo", "Alta"],
        &csv_rows,
    );
    Ok(json!({
        "resumen": {
            "total": items.len(),
            "cartera": json_number(cartera),
            "sinAsignar": sin_asignar,
            "enRiesgo": en_riesgo,
            "porEstado": sorted_groups(por_estado, 50),
            "porCiudad": sorted_groups(por_ciudad, 20),
            "porOwner": sorted_groups(por_owner, 50),
            "porRiesgo": sorted_groups(por_riesgo, 50),
        },
        "items": items,
        "csv": csv,
        "generatedAt": now_iso(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parsea_csv_con_bom_comillas_y_delimitador() {
        let parsed = parse_csv("\u{feff}nombre;ciudad;notas\r\n\"Finca \"\"La Paz\"\"\";Manizales;\"linea 1\nlinea 2\"\r\n\r\nOtra;Pereira;ok\r\n");
        assert_eq!(parsed.headers, vec!["nombre", "ciudad", "notas"]);
        assert_eq!(parsed.rows.len(), 2);
        assert_eq!(parsed.rows[0]["nombre"], "Finca \"La Paz\"");
        assert_eq!(parsed.rows[0]["notas"], "linea 1\nlinea 2");
        assert_eq!(parsed.rows[0]["__fila"], 2);
        assert_eq!(parsed.rows[1]["__fila"], 3);
    }

    #[test]
    fn valida_columnas_email_postal_y_plantilla() {
        assert!(is_email("ana@example.com"));
        assert!(!is_email("ana@sinpunto"));
        assert!(!is_email("ana @example.com"));
        let t = template_value("prospectos").unwrap();
        assert_eq!(t["tipo"], "prospectos");
        assert!(t["csv"].as_str().unwrap().ends_with("\r\n"));
        assert!(template_value("otro").is_err());
        let parsed = parse_csv("client_name,email,zip\nAna,mal,1234567\n");
        let t = get_template("clientes").unwrap();
        assert!(!parsed.headers.iter().any(|h| h == "state"));
        assert_eq!(t.required, &["client_name", "city", "state"]);
    }

    #[test]
    fn csv_cell_escapa_comillas_y_separadores() {
        assert_eq!(csv_cell("simple"), "simple");
        assert_eq!(csv_cell("a,b"), "\"a,b\"");
        assert_eq!(csv_cell("dice \"hola\""), "\"dice \"\"hola\"\"\"");
        assert_eq!(to_csv(&["a", "b"], &[vec!["1".into(), "2".into()]]), "a,b\r\n1,2");
    }
}
