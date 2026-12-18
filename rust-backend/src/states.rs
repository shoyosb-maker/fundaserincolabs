use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::error::{AppError, AppResult};
use crate::portfolio::{PortfolioScope, portfolio_scope};
use crate::settings::now_iso;
use crate::users::{PublicUser, has_perm};
use crate::util::{norm_key, value_string};

const STATE_KEYS: [&str; 16] = [
    "pipelineData", "dashboardData", "chatsData", "inboxData", "automationsData",
    "analyticsData", "teamData", "memberProfiles", "audienceData", "citySales",
    "globalSearch", "integrationsData", "catalog", "chatThreads", "marketingWorkspace", "legalWorkspace",
];
const MAX_STATE_BYTES: usize = 2 * 1024 * 1024;

fn state_permission(key: &str) -> Option<&'static str> {
    match key {
        "pipelineData" => Some("pipeline"),
        "dashboardData" => Some("dashboard"),
        "chatsData" | "chatThreads" | "audienceData" => Some("chats"),
        "inboxData" => Some("inbox"),
        "automationsData" => Some("automations"),
        "analyticsData" | "teamData" | "memberProfiles" | "citySales" => Some("analytics"),
        "integrationsData" => Some("integrations"),
        "ai_market_study" => Some("ai"),
        "marketingWorkspace" => Some("marketing"),
        "legalWorkspace" => Some("legal"),
        _ => None,
    }
}

fn can_state_key(user: &PublicUser, key: &str) -> bool {
    match state_permission(key) {
        Some(permission) => has_perm(user, permission),
        None => true,
    }
}

fn can_edit_state_key(user: &PublicUser, key: &str) -> bool {
    if key == "marketingWorkspace" || key == "legalWorkspace" {
        return can_state_key(user, key);
    }
    can_state_key(user, key) && has_perm(user, "edit")
}

fn deal_en_alcance(deal: &Value, scope: &PortfolioScope) -> bool {
    let account_id = value_string(deal.get("accountId"));
    if !account_id.is_empty() && scope.ids.contains(&account_id) {
        return true;
    }
    let nombre = norm_key(&value_string(deal.get("cuenta")));
    !nombre.is_empty() && scope.names.contains(&nombre)
}

fn pipeline_filtrado(data: &Value, scope: Option<&PortfolioScope>) -> Value {
    let Some(scope) = scope else { return data.clone() };
    if !(data.is_object() || data.is_array()) {
        return data.clone();
    }
    let mut copia = data.clone();
    if let Some(stages) = copia.get_mut("stages").and_then(Value::as_array_mut) {
        for stage in stages {
            if let Some(stage_obj) = stage.as_object_mut() {
                if let Some(Value::Array(deals)) = stage_obj.get_mut("deals") {
                    deals.retain(|deal| deal_en_alcance(deal, scope));
                }
            }
        }
    }
    copia
}

struct Bucket {
    ajenas: Vec<Value>,
    propias: Vec<Value>,
}

struct EtapaNueva {
    deal: Value,
    etapa: String,
}

fn string_id(value: Option<&Value>) -> String {
    match value {
        None => "undefined".to_string(),
        Some(Value::Null) => "null".to_string(),
        Some(v) => value_string(Some(v)),
    }
}

fn bucket_index(por_etapa: &mut Vec<(String, Bucket)>, id: &str) -> usize {
    if let Some(idx) = por_etapa.iter().position(|(key, _)| key == id) {
        return idx;
    }
    por_etapa.push((id.to_string(), Bucket { ajenas: Vec::new(), propias: Vec::new() }));
    por_etapa.len() - 1
}

fn map_get<'a, V>(map: &'a [(String, V)], key: &str) -> Option<&'a V> {
    map.iter().find(|(k, _)| k == key).map(|(_, v)| v)
}

fn map_set<V>(map: &mut Vec<(String, V)>, key: String, value: V) {
    if let Some((_, existing)) = map.iter_mut().find(|(k, _)| *k == key) {
        *existing = value;
    } else {
        map.push((key, value));
    }
}

fn pipeline_fusionado(guardado: &Value, entrante: Option<&Value>, scope: &PortfolioScope) -> Value {
    let mut base = if guardado.is_object() { guardado.clone() } else { json!({}) };
    let nuevo: Value = match entrante {
        Some(v) if v.is_object() => v.clone(),
        _ => json!({}),
    };

    let mut etapa_base: Vec<(String, String)> = Vec::new();
    if let Some(stages) = base.get("stages").and_then(Value::as_array) {
        for stage in stages {
            let stage_id = string_id(stage.get("id"));
            if let Some(deals) = stage.get("deals").and_then(Value::as_array) {
                for deal in deals {
                    map_set(&mut etapa_base, string_id(deal.get("id")), stage_id.clone());
                }
            }
        }
    }
    let mut etapa_nueva: Vec<(String, EtapaNueva)> = Vec::new();
    if let Some(stages) = nuevo.get("stages").and_then(Value::as_array) {
        for stage in stages {
            let stage_id = string_id(stage.get("id"));
            if let Some(deals) = stage.get("deals").and_then(Value::as_array) {
                for deal in deals {
                    map_set(&mut etapa_nueva, string_id(deal.get("id")), EtapaNueva { deal: deal.clone(), etapa: stage_id.clone() });
                }
            }
        }
    }

    let mut por_etapa: Vec<(String, Bucket)> = Vec::new();
    let mut base_stages = base.get("stages").and_then(Value::as_array).cloned().unwrap_or_default();
    for stage in &base_stages {
        let stage_id = string_id(stage.get("id"));
        let b_idx = bucket_index(&mut por_etapa, &stage_id);
        if let Some(deals) = stage.get("deals").and_then(Value::as_array) {
            for deal in deals {
                let id = string_id(deal.get("id"));
                if !deal_en_alcance(deal, scope) {
                    por_etapa[b_idx].1.ajenas.push(deal.clone());
                    continue;
                }
                let Some(entrada) = map_get(&etapa_nueva, &id) else { continue };
                if entrada.etapa != stage_id {
                    continue;
                }
                por_etapa[b_idx].1.propias.push(entrada.deal.clone());
            }
        }
    }

    for (id, entrada) in &etapa_nueva {
        match map_get(&etapa_base, id) {
            None => {
                let idx = bucket_index(&mut por_etapa, &entrada.etapa);
                por_etapa[idx].1.propias.push(entrada.deal.clone());
            }
            Some(etapa_anterior) if *etapa_anterior != entrada.etapa => {
                let idx = bucket_index(&mut por_etapa, &entrada.etapa);
                por_etapa[idx].1.propias.push(entrada.deal.clone());
            }
            _ => {}
        }
    }

    for stage in base_stages.iter_mut() {
        let stage_id = string_id(stage.get("id"));
        let mut deals: Vec<Value> = Vec::new();
        if let Some((_, bucket)) = por_etapa.iter().find(|(k, _)| *k == stage_id) {
            deals.extend(bucket.ajenas.iter().cloned());
            deals.extend(bucket.propias.iter().cloned());
        }
        if let Some(obj) = stage.as_object_mut() {
            obj.insert("deals".to_string(), Value::Array(deals));
        }
    }

    let base_stage_ids: Vec<String> = base_stages.iter().map(|s| string_id(s.get("id"))).collect();
    let mut stages_finales: Vec<Value> = base_stages.clone();
    if let Some(nuevas) = nuevo.get("stages").and_then(Value::as_array) {
        for stage in nuevas {
            let id = string_id(stage.get("id"));
            if !base_stage_ids.contains(&id) {
                stages_finales.push(stage.clone());
            }
        }
    }
    if let Some(obj) = base.as_object_mut() {
        if obj.contains_key("stages") || !stages_finales.is_empty() {
            obj.insert("stages".to_string(), Value::Array(stages_finales));
        }
    }
    base
}

fn read_state_section(conn: &Connection, key: &str) -> Option<Value> {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = ?", [key], |r| r.get(0)).optional().ok().flatten();
    let raw = raw?;
    serde_json::from_str::<Value>(&raw).ok()
}

pub fn states_data(conn: &Connection, actor: &PublicUser, flag: i64) -> AppResult<Value> {
    let scope = portfolio_scope(conn, Some(actor), flag)?;
    let mut stmt = conn.prepare("SELECT key, value FROM app_state")?;
    let rows: Vec<(String, String)> = stmt
        .query_map([], |row| Ok((row.get::<_, String>(0).unwrap_or_default(), row.get::<_, String>(1).unwrap_or_default())))?
        .filter_map(Result::ok)
        .collect();
    let mut sections = Map::new();
    for (key, raw) in rows {
        if !can_state_key(actor, &key) {
            continue;
        }
        let Ok(valor) = serde_json::from_str::<Value>(&raw) else { continue };
        let out = if key == "pipelineData" { pipeline_filtrado(&valor, scope.as_ref()) } else { valor };
        sections.insert(key, out);
    }
    Ok(json!({ "sections": Value::Object(sections) }))
}

fn key_string(value: Option<&Value>) -> String {
    match value {
        Some(v) if crate::users::js_truthy(Some(v)) => crate::users::js_to_string(Some(v)),
        _ => String::new(),
    }
}

pub fn save_state(conn: &Connection, payload: &Value, actor: &PublicUser, flag: i64) -> AppResult<Value> {
    let p = payload.as_object();
    let key = key_string(p.and_then(|m| m.get("key")));
    if !STATE_KEYS.contains(&key.as_str()) {
        return Err(AppError::bad("Sección no válida"));
    }
    if !can_edit_state_key(actor, &key) {
        return Err(AppError { status: StatusCode::FORBIDDEN, message: "No tienes permiso para guardar esta sección".to_string() });
    }
    let mut valor: Option<Value> = p.and_then(|m| m.get("value")).cloned();
    if key == "pipelineData" {
        let scope = portfolio_scope(conn, Some(actor), flag)?;
        if let Some(scope) = scope {
            let guardado = match read_state_section(conn, "pipelineData") {
                Some(v) if v.is_object() || v.is_array() => v,
                _ => json!({}),
            };
            valor = Some(pipeline_fusionado(&guardado, valor.as_ref(), &scope));
        }
    }
    let Some(valor) = valor else {
        return Err(AppError::internal("La sección está vacía"));
    };
    let json_text = serde_json::to_string(&valor).map_err(|_| AppError::internal("No se pudo serializar la sección"))?;
    if json_text.is_empty() || json_text == "null" {
        return Err(AppError::internal("La sección está vacía"));
    }
    let bytes_len = json_text.encode_utf16().count();
    if bytes_len > MAX_STATE_BYTES {
        return Err(AppError::bad("La sección supera el tamaño permitido"));
    }
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, json_text, now_iso()],
    )?;
    Ok(json!({ "ok": true, "key": key, "bytes": bytes_len }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn scope(ids: &[&str], names: &[&str]) -> PortfolioScope {
        PortfolioScope {
            ids: ids.iter().map(|s| s.to_string()).collect::<HashSet<_>>(),
            names: names.iter().map(|s| norm_key(s)).collect::<HashSet<_>>(),
        }
    }

    #[test]
    fn filtrado_pipeline_deja_solo_oportunidades_de_cartera() {
        let data = json!({ "stages": [{ "id": "s1", "deals": [
            { "id": "d1", "accountId": "A1", "cuenta": "Otra" },
            { "id": "d2", "cuenta": "  Cliente  Ñandú " },
            { "id": "d3", "accountId": "A9", "cuenta": "Ajeno" }
        ] }] });
        let out = pipeline_filtrado(&data, Some(&scope(&["A1"], &["cliente nandu"])));
        let deals = out["stages"][0]["deals"].as_array().unwrap();
        assert_eq!(deals.len(), 2);
        assert_eq!(deals[0]["id"], "d1");
        assert_eq!(deals[1]["id"], "d2");
        assert_eq!(pipeline_filtrado(&data, None), data);
    }

    #[test]
    fn fusion_pipeline_respeta_ajenas_y_cambios_propios() {
        let guardado = json!({ "stages": [
            { "id": "s1", "deals": [ { "id": "propia", "cuenta": "Cliente Uno", "v": 1 }, { "id": "ajena", "cuenta": "Otro", "v": 2 } ] },
            { "id": "s2", "deals": [ { "id": "mover", "accountId": "A1", "v": 3 } ] }
        ] });
        let entrante = json!({ "stages": [
            { "id": "s1", "deals": [ { "id": "propia", "cuenta": "Cliente Uno", "v": 10 }, { "id": "nueva", "accountId": "A1", "v": 4 } ] },
            { "id": "s2", "deals": [ { "id": "mover", "accountId": "A1", "v": 30 } ] },
            { "id": "s3", "deals": [ { "id": "otra-nueva", "cuenta": "Cliente Uno", "v": 5 } ] }
        ] });
        let out = pipeline_fusionado(&guardado, Some(&entrante), &scope(&["A1"], &["cliente uno"]));
        let s1 = out["stages"][0]["deals"].as_array().unwrap();
        let ids1: Vec<&str> = s1.iter().map(|d| d["id"].as_str().unwrap()).collect();
        assert_eq!(ids1, vec!["ajena", "propia", "nueva"]);
        assert_eq!(s1[1]["v"], 10);
        let s2 = out["stages"][1]["deals"].as_array().unwrap();
        assert_eq!(s2.len(), 1);
        assert_eq!(s2[0]["id"], "mover");
        assert_eq!(out["stages"][2]["id"], "s3");
    }
}
