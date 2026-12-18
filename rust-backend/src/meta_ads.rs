use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rand::Rng;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::chats::{encode_uri_component, js_full_string, js_or_empty, json_number, num};
use crate::error::{AppError, AppResult};
use crate::settings::{now_iso, raw_settings};
use crate::state::AppState;
use crate::users::js_truthy;
use crate::util::base36;

#[derive(Clone, Debug, Default)]
pub struct LeadFields {
    pub nombre: String,
    pub email: String,
    pub telefono: String,
    pub ciudad: String,
    pub estado: String,
    pub zip: String,
}

#[derive(Clone, Debug)]
pub struct LeadItem {
    pub id: String,
    pub leadgen_id: String,
    pub form_id: String,
    pub form_name: String,
    pub campaign_id: String,
    pub campaign_name: String,
    pub ad_id: String,
    pub ad_name: String,
    pub campos: LeadFields,
}

fn prop<'a>(value: Option<&'a Value>, key: &str) -> Option<&'a Value> {
    match value {
        Some(Value::Object(map)) => map.get(key),
        _ => None,
    }
}

fn parse_field_data(field_data: Option<&Value>) -> LeadFields {
    let mut out = LeadFields::default();
    let list = field_data.and_then(Value::as_array).cloned().unwrap_or_default();
    for item in &list {
        let key = js_or_empty(prop(Some(item), "name")).to_lowercase();
        let value = match prop(Some(item), "values") {
            Some(Value::Array(values)) => values.first(),
            _ => prop(Some(item), "value"),
        };
        let Some(value) = value else { continue };
        if value.is_null() {
            continue;
        }
        let v = js_full_string(Some(value)).trim().to_string();
        if key.contains("full_name") || key == "name" || key.contains("nombre") {
            if out.nombre.is_empty() {
                out.nombre = v;
            }
        } else if key.contains("email") || key.contains("correo") {
            if out.email.is_empty() {
                out.email = v;
            }
        } else if key.contains("phone") || key.contains("telefono") || key.contains("teléfono") || key.contains("whatsapp") {
            if out.telefono.is_empty() {
                out.telefono = v;
            }
        } else if key == "city" || key.contains("ciudad") {
            if out.ciudad.is_empty() {
                out.ciudad = v;
            }
        } else if key == "state" || key.contains("estado") {
            if out.estado.is_empty() {
                out.estado = v;
            }
        } else if key.contains("zip") || key.contains("postal") {
            if out.zip.is_empty() {
                out.zip = v;
            }
        }
    }
    out
}

fn new_lead_id() -> String {
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let suffix: u32 = rand::thread_rng().gen_range(0..90) + 10;
    format!("LEAD-{}{suffix}", base36(millis).to_uppercase())
}

pub fn ingest_lead_ads(conn: &Connection, data: &Value) -> AppResult<Vec<LeadItem>> {
    let mut nuevos = Vec::new();
    let entries = prop(Some(data), "entry").and_then(Value::as_array).cloned().unwrap_or_default();
    for entry in &entries {
        let changes = prop(Some(entry), "changes").and_then(Value::as_array).cloned().unwrap_or_default();
        for change in &changes {
            if js_or_empty(prop(Some(change), "field")) != "leadgen" {
                continue;
            }
            let value = prop(Some(change), "value").filter(|v| js_truthy(Some(v)));
            let leadgen_id = js_or_empty(prop(value, "leadgen_id"));
            if leadgen_id.is_empty() {
                continue;
            }
            let exists: Option<String> = conn
                .query_row("SELECT id FROM meta_leads WHERE leadgen_id = ?", [&leadgen_id], |r| r.get(0))
                .optional()?;
            if exists.is_some() {
                continue;
            }
            let base = |key: &str| js_or_empty(prop(value, key));
            let campos = parse_field_data(prop(value, "field_data"));
            let id = new_lead_id();
            let raw = serde_json::to_string(value.unwrap_or(&json!({}))).unwrap_or_else(|_| "{}".to_string());
            conn.execute(
                "INSERT INTO meta_leads (id, leadgen_id, form_id, form_name, campaign_id, campaign_name, ad_id, ad_name,
                 nombre, email, telefono, ciudad, estado_geo, zip, owner, deal_id, estado, raw, origen, is_demo, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 'nuevo', ?, 'lead_ads', 0, ?)",
                rusqlite::params![
                    id,
                    leadgen_id,
                    base("form_id"),
                    base("form_name"),
                    base("campaign_id"),
                    base("campaign_name"),
                    base("ad_id"),
                    base("ad_name"),
                    campos.nombre,
                    campos.email,
                    campos.telefono,
                    campos.ciudad,
                    campos.estado,
                    campos.zip,
                    raw,
                    now_iso()
                ],
            )?;
            nuevos.push(LeadItem {
                id,
                leadgen_id,
                form_id: base("form_id"),
                form_name: base("form_name"),
                campaign_id: base("campaign_id"),
                campaign_name: base("campaign_name"),
                ad_id: base("ad_id"),
                ad_name: base("ad_name"),
                campos,
            });
        }
    }
    Ok(nuevos)
}

fn auto_deal(conn: &Connection) -> bool {
    raw_settings(conn)
        .get("meta_lead_autodeal")
        .map(|v| v.to_lowercase() != "false")
        .unwrap_or(true)
}

struct Owner {
    nombre: String,
}

fn owner_name(nombre: String, usuario: String) -> String {
    if nombre.is_empty() { usuario } else { nombre }
}

fn owner_for_lead(conn: &Connection) -> AppResult<Owner> {
    let raw = raw_settings(conn);
    let owner_id = raw.get("meta_lead_owner").cloned().unwrap_or_default();
    if !owner_id.is_empty() {
        if let Ok(Some(row)) = crate::users::find_by_id(conn, &owner_id) {
            if row.activo {
                return Ok(Owner { nombre: owner_name(row.nombre, row.usuario) });
            }
        }
    }
    let mut stmt = conn.prepare(
        "SELECT nombre, usuario, rol, activo FROM users WHERE rol <> 'invitado'
         ORDER BY rol = 'super' DESC, nombre COLLATE NOCASE",
    )?;
    let rows: Vec<(String, String, String, i64)> = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?.unwrap_or_default(),
                r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                r.get::<_, i64>(3).unwrap_or(0),
            ))
        })?
        .filter_map(Result::ok)
        .collect();
    let activos: Vec<(String, String)> = rows
        .into_iter()
        .filter(|(_, _, rol, activo)| *activo != 0 && rol != "lectura")
        .map(|(nombre, usuario, _, _)| (nombre, usuario))
        .collect();
    if activos.is_empty() {
        return Ok(Owner { nombre: "Sin asignar".to_string() });
    }
    let mode_round = raw.get("meta_lead_owner_mode").map(|v| v == "round").unwrap_or(false);
    if mode_round {
        let total: i64 = conn.query_row("SELECT COUNT(*) FROM meta_leads", [], |r| r.get(0)).unwrap_or(0);
        let pick = &activos[(total.max(0) as usize) % activos.len()];
        return Ok(Owner { nombre: owner_name(pick.0.clone(), pick.1.clone()) });
    }
    let pick = &activos[0];
    Ok(Owner { nombre: owner_name(pick.0.clone(), pick.1.clone()) })
}

fn next_deal_id(stages: &[Value]) -> String {
    let mut max = 2000i64;
    for stage in stages {
        if let Some(deals) = prop(Some(stage), "deals").and_then(Value::as_array) {
            for deal in deals {
                let id = js_or_empty(prop(Some(deal), "id"));
                let digits: String = id.chars().rev().take_while(|c| c.is_ascii_digit()).collect::<String>().chars().rev().collect();
                if !digits.is_empty() {
                    if let Ok(n) = digits.parse::<i64>() {
                        if n > max {
                            max = n;
                        }
                    }
                }
            }
        }
    }
    format!("OPP-{}", max + 1)
}

fn js_math_round(value: f64) -> f64 {
    if !value.is_finite() {
        return value;
    }
    (value + 0.5).floor()
}

fn create_deal_for_lead(conn: &Connection, item: &LeadItem, owner: &Owner) -> AppResult<String> {
    let raw: Option<String> = conn
        .query_row("SELECT value FROM app_state WHERE key = 'pipelineData'", [], |r| r.get(0))
        .optional()?;
    let Some(raw) = raw else { return Ok(String::new()) };
    let Ok(mut data) = serde_json::from_str::<Value>(&raw) else { return Ok(String::new()) };
    let Some(stages) = data.get("stages").and_then(Value::as_array).cloned() else { return Ok(String::new()) };
    if stages.is_empty() {
        return Ok(String::new());
    }
    let deal_id = next_deal_id(&stages);
    let mut stages = stages;
    let Some(first) = stages.first_mut().and_then(Value::as_object_mut) else { return Ok(String::new()) };
    let mut deals = first.get("deals").and_then(Value::as_array).cloned().unwrap_or_default();
    let etapa = first.get("id").cloned().unwrap_or(Value::Null);
    let probabilidad = num(first.get("conv"));
    let nombre = if item.campos.nombre.is_empty() { "Lead Meta" } else { item.campos.nombre.as_str() };
    let origen = if item.campaign_name.is_empty() {
        "Meta Lead Ads".to_string()
    } else {
        format!("Meta Lead Ads · {}", item.campaign_name)
    };
    let deal = json!({
        "id": deal_id,
        "cuenta": nombre,
        "contacto": item.campos.nombre,
        "valor": 0,
        "etapa": etapa,
        "probabilidad": json_number(probabilidad),
        "owner": owner.nombre,
        "siguiente_accion": "Contactar lead de Meta",
        "cierre_estimado": "",
        "origen": origen,
        "meta_lead_id": item.leadgen_id,
        "form_name": item.form_name,
        "campaign_name": item.campaign_name,
    });
    deals.push(deal);
    first.insert("deals".to_string(), Value::Array(deals));
    if let Some(obj) = data.as_object_mut() {
        obj.insert("stages".to_string(), Value::Array(stages.clone()));
    }

    let mut total = 0.0;
    let mut count = 0usize;
    let mut weighted = 0.0;
    for stage in &stages {
        if let Some(deals) = prop(Some(stage), "deals").and_then(Value::as_array) {
            for deal in deals {
                let valor = num(prop(Some(deal), "valor"));
                total += valor;
                weighted += valor * num(prop(Some(deal), "probabilidad")) / 100.0;
                count += 1;
            }
        }
    }
    let total = js_math_round(total * 100.0) / 100.0;
    let data_out = json!({
        "stages": stages,
        "total": json_number(total),
        "count": count,
        "totalWeighted": json_number(weighted),
    });
    let serialized = serde_json::to_string(&data_out).map_err(|_| AppError::internal("No se pudo guardar pipeline"))?;
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES ('pipelineData', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![serialized, now_iso()],
    )?;
    Ok(deal_id)
}

fn apply_enrichment(conn: &Connection, item: &LeadItem, full: Option<Value>, auto_deal: bool) -> AppResult<()> {
    let mut form_id = item.form_id.clone();
    let mut form_name = item.form_name.clone();
    let mut campaign_id = item.campaign_id.clone();
    let mut campaign_name = item.campaign_name.clone();
    let mut ad_id = item.ad_id.clone();
    let mut ad_name = item.ad_name.clone();
    if let Some(full) = full.filter(|v| js_truthy(Some(v))) {
        let pick = |key: &str, current: &mut String| {
            if let Some(value) = prop(Some(&full), key).filter(|v| js_truthy(Some(v))) {
                *current = js_full_string(Some(value));
            }
        };
        pick("form_id", &mut form_id);
        pick("form_name", &mut form_name);
        pick("campaign_id", &mut campaign_id);
        pick("campaign_name", &mut campaign_name);
        pick("ad_id", &mut ad_id);
        pick("ad_name", &mut ad_name);
    }
    let owner = owner_for_lead(conn)?;
    conn.execute(
        "UPDATE meta_leads SET form_id = ?, form_name = ?, campaign_id = ?, campaign_name = ?, ad_id = ?,
         ad_name = ?, nombre = ?, email = ?, telefono = ?, ciudad = ?, estado_geo = ?, zip = ?, owner = ? WHERE id = ?",
        rusqlite::params![
            form_id,
            form_name,
            campaign_id,
            campaign_name,
            ad_id,
            ad_name,
            item.campos.nombre,
            item.campos.email,
            item.campos.telefono,
            item.campos.ciudad,
            item.campos.estado,
            item.campos.zip,
            owner.nombre,
            item.id
        ],
    )?;
    if auto_deal {
        let enriched = LeadItem {
            form_id,
            form_name,
            campaign_id,
            campaign_name,
            ad_id,
            ad_name,
            ..item.clone()
        };
        let deal_id = create_deal_for_lead(conn, &enriched, &owner)?;
        if !deal_id.is_empty() {
            conn.execute("UPDATE meta_leads SET deal_id = ? WHERE id = ?", rusqlite::params![deal_id, item.id])?;
        }
    }
    Ok(())
}

pub fn enrich_local(conn: &Connection, items: &[LeadItem]) -> AppResult<()> {
    let auto = auto_deal(conn);
    for item in items {
        apply_enrichment(conn, item, None, auto)?;
    }
    Ok(())
}

async fn fetch_lead(token: &str, leadgen_id: &str) -> Result<Value, String> {
    let url = format!(
        "https://graph.facebook.com/v21.0/{}?fields=field_data,form_id,form_name,ad_id,ad_name,campaign_id,campaign_name&access_token={}",
        encode_uri_component(leadgen_id),
        encode_uri_component(token)
    );
    let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).build().map_err(|e| e.to_string())?;
    let res = client.get(url).send().await.map_err(|e| e.to_string())?;
    let status = res.status();
    let raw = res.text().await.unwrap_or_default();
    let data: Value = serde_json::from_str(&raw).unwrap_or_else(|_| json!({}));
    if !status.is_success() {
        let detail = data.get("error").and_then(|e| e.get("message")).and_then(Value::as_str).unwrap_or("sin detalle");
        return Err(format!("Graph respondió {}: {detail}", status.as_u16()));
    }
    Ok(data)
}

pub async fn enrich_async(state: AppState, items: Vec<LeadItem>) {
    let auto = state.db.with_conn_app(|conn| Ok(auto_deal(conn))).unwrap_or(true);
    for item in items {
        let token = state
            .db
            .with_conn_app(|conn| Ok(raw_settings(conn).get("meta_page_token").cloned().unwrap_or_default()))
            .unwrap_or_default();
        let full = if token.is_empty() {
            None
        } else {
            fetch_lead(&token, &item.leadgen_id).await.ok()
        };
        let _ = state.db.with_conn_app(|conn| apply_enrichment(conn, &item, full, auto));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE meta_leads (id TEXT PRIMARY KEY, leadgen_id TEXT NOT NULL, form_id TEXT NOT NULL DEFAULT '', form_name TEXT NOT NULL DEFAULT '', campaign_id TEXT NOT NULL DEFAULT '', campaign_name TEXT NOT NULL DEFAULT '', ad_id TEXT NOT NULL DEFAULT '', ad_name TEXT NOT NULL DEFAULT '', nombre TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', telefono TEXT NOT NULL DEFAULT '', ciudad TEXT NOT NULL DEFAULT '', estado_geo TEXT NOT NULL DEFAULT '', zip TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', deal_id TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT 'nuevo', raw TEXT NOT NULL DEFAULT '', origen TEXT NOT NULL DEFAULT 'lead_ads', is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
             CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE users (id TEXT PRIMARY KEY, usuario TEXT, nombre TEXT, rol TEXT, activo INTEGER, password_hash TEXT, permisos TEXT, creado TEXT, actualizado TEXT, tema TEXT, avatar TEXT, debe_cambiar INTEGER, ultimo_acceso TEXT, email TEXT, pass_temporal TEXT, acceso_hasta TEXT, reunion_id TEXT);
             CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);",
        )
        .unwrap();
        conn.execute_batch(
            "INSERT INTO users (id, usuario, nombre, rol, activo, password_hash, permisos, creado, actualizado) VALUES ('U1','ana','Ana Uno','ventas',1,'','{}','',''), ('U2','luis','Luis Dos','gerente',1,'','{}','',''), ('U3','lector','Solo Lee','lectura',1,'','{}','','');
             INSERT INTO settings VALUES ('meta_lead_autodeal','true');
             INSERT INTO app_state VALUES ('pipelineData', '{\"stages\":[{\"id\":\"s1\",\"conv\":20,\"deals\":[{\"id\":\"OPP-2005\",\"valor\":100,\"probabilidad\":50}]}]}', '');",
        )
        .unwrap();
        conn
    }

    fn payload() -> Value {
        json!({ "entry": [{ "changes": [{ "field": "leadgen", "value": {
            "leadgen_id": "LG-1", "form_id": "F1", "form_name": "Formulario", "campaign_name": "Campaña",
            "field_data": [
                { "name": "full_name", "values": ["Juan Pérez"] },
                { "name": "email", "values": ["juan@example.com"] },
                { "name": "phone_number", "values": ["+57 300"] },
                { "name": "city", "values": ["Bogotá"] }
            ]
        } }] }] })
    }

    #[test]
    fn ingesta_crea_lead_y_asigna_primer_activo_sin_duplicar() {
        let conn = setup_db();
        let nuevos = ingest_lead_ads(&conn, &payload()).unwrap();
        assert_eq!(nuevos.len(), 1);
        assert_eq!(nuevos[0].campos.nombre, "Juan Pérez");
        assert_eq!(nuevos[0].campos.email, "juan@example.com");
        assert!(ingest_lead_ads(&conn, &payload()).unwrap().is_empty());
        enrich_local(&conn, &nuevos).unwrap();
        let row: (String, String, String, String) = conn
            .query_row("SELECT nombre, email, owner, deal_id FROM meta_leads", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap();
        assert_eq!(row.0, "Juan Pérez");
        assert_eq!(row.1, "juan@example.com");
        assert_eq!(row.2, "Ana Uno");
        assert_eq!(row.3, "OPP-2006");
        let pipeline: String = conn.query_row("SELECT value FROM app_state WHERE key = 'pipelineData'", [], |r| r.get(0)).unwrap();
        let value: Value = serde_json::from_str(&pipeline).unwrap();
        assert_eq!(value["stages"][0]["deals"].as_array().unwrap().len(), 2);
        assert_eq!(value["stages"][0]["deals"][1]["cuenta"], "Juan Pérez");
        assert_eq!(value["stages"][0]["deals"][1]["meta_lead_id"], "LG-1");
    }

    #[test]
    fn propietario_fijo_round_y_sin_auto_deal() {
        let conn = setup_db();
        conn.execute("UPDATE settings SET value = 'false' WHERE key = 'meta_lead_autodeal'", []).unwrap();
        conn.execute("INSERT INTO settings VALUES ('meta_lead_owner_mode', 'round')", []).unwrap();
        let nuevos = ingest_lead_ads(&conn, &payload()).unwrap();
        enrich_local(&conn, &nuevos).unwrap();
        let row: (String, String) = conn.query_row("SELECT owner, deal_id FROM meta_leads", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!(row.0, "Luis Dos");
        assert_eq!(row.1, "");
        conn.execute("INSERT INTO settings VALUES ('meta_lead_owner', 'U1')", []).unwrap();
        let mut data = payload();
        data["entry"][0]["changes"][0]["value"]["leadgen_id"] = json!("LG-2");
        let nuevos = ingest_lead_ads(&conn, &data).unwrap();
        enrich_local(&conn, &nuevos).unwrap();
        let owner: String = conn.query_row("SELECT owner FROM meta_leads WHERE leadgen_id = 'LG-2'", [], |r| r.get(0)).unwrap();
        assert_eq!(owner, "Ana Uno");
    }
}
