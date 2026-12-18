use std::cmp::Ordering;
use std::collections::HashMap;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rand::Rng;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::accounts::{RowMap, env_account, map_num, map_str, row_to_map, visible_accounts};
use crate::audit::log_audit;
use crate::error::{AppError, AppResult};
use crate::portfolio::{assigned_account_ids, only_own_portfolio, portfolio_scope};
use crate::settings::{brand_seed, now_iso};
use crate::users::{PublicUser, js_truthy};
use crate::util::{base36, norm_key, now_plus_days_iso, num_value, p_has, p_str, round2, text, value_string};

fn read_state(conn: &Connection, key: &str) -> AppResult<Option<Value>> {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = ?", [key], |r| r.get(0)).optional()?;
    Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
}

fn write_state(conn: &Connection, key: &str, value: &Value) -> AppResult<()> {
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, serde_json::to_string(value).unwrap_or_else(|_| "null".to_string()), now_iso()],
    )?;
    Ok(())
}

fn stage_name_fallback(id: &str) -> &str {
    match id {
        "calificacion" => "Calificación IA",
        "descubrimiento" => "Descubrimiento",
        "propuesta" => "Propuesta",
        "negociacion" => "Negociación",
        "ganado" => "Ganada",
        "cerrado" => "Cerrada",
        "perdido" => "Perdida",
        _ => "",
    }
}

pub(crate) fn pipeline_state(conn: &Connection, root: &Path) -> AppResult<Vec<Value>> {
    let saved = read_state(conn, "pipelineData")?;
    if let Some(stages) = saved.as_ref().and_then(|v| v.get("stages")).and_then(Value::as_array) {
        if !stages.is_empty() {
            return Ok(stages.clone());
        }
    }
    let seed = brand_seed(root);
    let mut out = Vec::new();
    if let Some(stages) = seed.get("stages").and_then(Value::as_array) {
        for s in stages {
            let mut stage = serde_json::Map::new();
            if let Some(v) = s.get("id") {
                stage.insert("id".into(), v.clone());
            }
            if let Some(v) = s.get("name") {
                stage.insert("name".into(), v.clone());
            }
            if let Some(v) = s.get("conv") {
                stage.insert("conv".into(), v.clone());
            }
            if let Some(v) = s.get("color") {
                stage.insert("color".into(), v.clone());
            }
            stage.insert("deals".into(), json!([]));
            out.push(Value::Object(stage));
        }
    }
    Ok(out)
}

pub(crate) fn stage_find_index(stages: &[Value], value: &str) -> Option<usize> {
    let key = norm_key(value);
    if key.is_empty() {
        return None;
    }
    stages
        .iter()
        .position(|s| norm_key(s.get("id").and_then(Value::as_str).unwrap_or("")) == key)
        .or_else(|| stages.iter().position(|s| norm_key(s.get("name").and_then(Value::as_str).unwrap_or("")) == key))
}

pub(crate) fn pipeline_persist(conn: &Connection, stages: &[Value]) -> AppResult<Value> {
    let mut total = 0.0;
    let mut weighted = 0.0;
    let mut count = 0i64;
    for stage in stages {
        if let Some(deals) = stage.get("deals").and_then(Value::as_array) {
            for deal in deals {
                let valor = num_value(deal.get("valor"));
                let prob = num_value(deal.get("probabilidad"));
                total += valor;
                weighted += valor * prob / 100.0;
                count += 1;
            }
        }
    }
    let data = json!({
        "stages": stages,
        "total": round2(total),
        "totalWeighted": round2(weighted),
        "count": count
    });
    write_state(conn, "pipelineData", &data)?;
    Ok(data)
}

pub(crate) fn next_deal_id(stages: &[Value]) -> String {
    let mut max = 2000i64;
    for stage in stages {
        if let Some(deals) = stage.get("deals").and_then(Value::as_array) {
            for deal in deals {
                let id = value_string(deal.get("id"));
                let digits: String = id.chars().rev().take_while(|c| c.is_ascii_digit()).collect::<String>().chars().rev().collect();
                if let Ok(n) = digits.parse::<i64>() {
                    if n > max {
                        max = n;
                    }
                }
            }
        }
    }
    format!("OPP-{}", max + 1)
}

fn deal_matches_scope(deal: &Value, scope: &crate::portfolio::PortfolioScope) -> bool {
    let account_id = value_string(deal.get("accountId"));
    if !account_id.is_empty() && scope.ids.contains(&account_id) {
        return true;
    }
    let nombre = norm_key(&value_string(deal.get("cuenta")));
    !nombre.is_empty() && scope.names.contains(&nombre)
}

pub fn pipeline_data(conn: &Connection, root: &Path, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let stages = pipeline_state(conn, root)?;
    let scope = portfolio_scope(conn, actor, flag)?;
    let mut out_stages = Vec::new();
    for st in &stages {
        let st_obj = st.as_object().cloned().unwrap_or_default();
        let st_id = value_string(st_obj.get("id"));
        let st_name = {
            let name = value_string(st_obj.get("name"));
            if !name.is_empty() {
                name
            } else {
                let fallback = stage_name_fallback(&st_id);
                if fallback.is_empty() { st_id.clone() } else { fallback.to_string() }
            }
        };
        let conv = num_value(st_obj.get("conv"));
        let color = {
            let c = value_string(st_obj.get("color"));
            if c.is_empty() { "#91CDFF".to_string() } else { c }
        };
        let mut deals_out = Vec::new();
        if let Some(deals) = st_obj.get("deals").and_then(Value::as_array) {
            for d in deals {
                if let Some(ref sc) = scope {
                    if !deal_matches_scope(d, sc) {
                        continue;
                    }
                }
                let mut map = d.as_object().cloned().unwrap_or_default();
                let valor = num_value(map.get("valor"));
                let prob = if map.get("probabilidad").is_some() { num_value(map.get("probabilidad")) } else { conv };
                let score = if map.get("score").is_some() { num_value(map.get("score")) } else { prob.clamp(0.0, 100.0) };
                let flujo = value_string(map.get("flujo"));
                let account_id = value_string(map.get("accountId"));
                map.insert("valor".into(), json!(valor));
                map.insert("probabilidad".into(), json!(prob));
                map.insert("score".into(), json!(score));
                map.insert("flujo".into(), json!(flujo));
                map.insert("etapa".into(), json!(st_id));
                map.insert("accountId".into(), json!(account_id));
                deals_out.push(Value::Object(map));
            }
        }
        out_stages.push(json!({
            "id": st_id,
            "name": st_name,
            "conv": conv,
            "color": color,
            "deals": deals_out
        }));
    }
    let mut total = 0.0;
    let mut weighted = 0.0;
    let mut count = 0i64;
    for st in &out_stages {
        if let Some(deals) = st.get("deals").and_then(Value::as_array) {
            for d in deals {
                let valor = num_value(d.get("valor"));
                let prob = num_value(d.get("probabilidad"));
                total += valor;
                weighted += valor * prob / 100.0;
                count += 1;
            }
        }
    }
    Ok(json!({
        "stages": out_stages,
        "total": round2(total),
        "totalWeighted": round2(weighted),
        "count": count
    }))
}

pub fn save_deal(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &Path) -> AppResult<Value> {
    let p = payload;
    let cuenta = text(&p_str(p, "cuenta"), 200);
    if cuenta.chars().count() < 2 {
        return Err(AppError::bad("Escribe la cuenta del prospecto"));
    }
    let valor = num_value(p.get("valor")).max(0.0);
    if !(valor > 0.0) {
        return Err(AppError::bad("Escribe el valor estimado"));
    }
    let mut stages = pipeline_state(conn, root)?;
    let etapa_req = p_str(p, "etapa");
    let idx = if !etapa_req.is_empty() { stage_find_index(&stages, &etapa_req) } else { Some(0) }.filter(|i| *i < stages.len()).or_else(|| if stages.is_empty() { None } else { Some(0) });
    let Some(idx) = idx else {
        return Err(AppError::bad("No hay etapas configuradas en el pipeline"));
    };
    let id = next_deal_id(&stages);
    let stage = stages[idx].as_object_mut().ok_or_else(|| AppError::internal("Etapa inválida"))?;
    let stage_id = value_string(stage.get("id"));
    let stage_name = value_string(stage.get("name"));
    let conv = num_value(stage.get("conv"));
    let owner = {
        let o = text(&p_str(p, "owner"), 120);
        if !o.is_empty() {
            o
        } else {
            actor.map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() }).unwrap_or_default()
        }
    };
    let cierre = {
        let c = text(&p_str(p, "cierre_estimado"), 40);
        if c.is_empty() { now_plus_days_iso(30) } else { c }
    };
    let origen = {
        let o = text(&p_str(p, "origen"), 80);
        if o.is_empty() { "Manual".to_string() } else { o }
    };
    let deal = json!({
        "id": id,
        "cuenta": cuenta,
        "accountId": p_str(p, "accountId"),
        "contacto": text(&p_str(p, "contacto"), 160),
        "valor": round2(valor),
        "score": (if conv == 0.0 { 60.0 } else { conv }).clamp(0.0, 100.0),
        "probabilidad": conv,
        "flujo": text(&p_str(p, "flujo"), 80),
        "owner": owner,
        "etapa": stage_id,
        "siguiente_accion": text(&p_str(p, "siguiente_accion"), 300),
        "cierre_estimado": cierre,
        "dias": 1,
        "origen": origen
    });
    if !stage.get("deals").map(Value::is_array).unwrap_or(false) {
        stage.insert("deals".into(), json!([]));
    }
    if let Some(deals) = stage.get_mut("deals").and_then(Value::as_array_mut) {
        deals.insert(0, deal.clone());
    }
    pipeline_persist(conn, &stages)?;
    log_audit(conn, actor, "crear", "oportunidad", &id, &format!("{cuenta} · {stage_name}"));
    Ok(json!({ "ok": true, "deal": deal }))
}

pub fn move_deal(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &Path) -> AppResult<Value> {
    let p = payload;
    let mut stages = pipeline_state(conn, root)?;
    let id_key = p_str(p, "id").trim().to_uppercase();
    let mut found: Option<(usize, usize)> = None;
    'outer: for (si, stage) in stages.iter().enumerate() {
        if let Some(deals) = stage.get("deals").and_then(Value::as_array) {
            for (di, deal) in deals.iter().enumerate() {
                if value_string(deal.get("id")).to_uppercase() == id_key {
                    found = Some((si, di));
                    break 'outer;
                }
            }
        }
    }
    let Some((src_idx, deal_idx)) = found else {
        return Err(AppError::bad("Oportunidad no encontrada"));
    };
    let etapa_req = p_str(p, "etapa");
    let Some(target_idx) = stage_find_index(&stages, &etapa_req) else {
        return Err(AppError::bad("Etapa no válida"));
    };
    let target_id = value_string(stages[target_idx].get("id"));
    let target_name = value_string(stages[target_idx].get("name"));
    let target_conv = num_value(stages[target_idx].get("conv"));

    let mut deal = if src_idx != target_idx {
        let removed = {
            let src_deals = stages[src_idx].as_object_mut().and_then(|o| o.get_mut("deals")).and_then(Value::as_array_mut);
            src_deals.and_then(|deals| if deal_idx < deals.len() { Some(deals.remove(deal_idx)) } else { None })
        };
        let Some(mut moved) = removed else { return Err(AppError::bad("Oportunidad no encontrada")) };
        if let Some(map) = moved.as_object_mut() {
            let old_prob = num_value(map.get("probabilidad"));
            map.insert("etapa".into(), json!(target_id));
            map.insert("probabilidad".into(), json!(if target_conv != 0.0 { target_conv } else { old_prob }));
        }
        let target = stages[target_idx].as_object_mut().ok_or_else(|| AppError::internal("Etapa inválida"))?;
        if !target.get("deals").map(Value::is_array).unwrap_or(false) {
            target.insert("deals".into(), json!([]));
        }
        if let Some(deals) = target.get_mut("deals").and_then(Value::as_array_mut) {
            deals.insert(0, moved.clone());
        }
        moved
    } else {
        let deal_ref = stages[src_idx]
            .as_object_mut()
            .and_then(|o| o.get_mut("deals"))
            .and_then(Value::as_array_mut)
            .and_then(|deals| deals.get_mut(deal_idx))
            .ok_or_else(|| AppError::bad("Oportunidad no encontrada"))?;
        if let Some(map) = deal_ref.as_object_mut() {
            let old_prob = num_value(map.get("probabilidad"));
            map.insert("etapa".into(), json!(target_id));
            map.insert("probabilidad".into(), json!(if target_conv != 0.0 { target_conv } else { old_prob }));
        }
        deal_ref.clone()
    };
    if let Some(map) = deal.as_object_mut() {
        map.insert("etapa".into(), json!(target_id));
    }
    pipeline_persist(conn, &stages)?;
    let cuenta = value_string(deal.get("cuenta"));
    log_audit(conn, actor, "mover", "oportunidad", &value_string(deal.get("id")), &format!("{cuenta} → {target_name}"));
    Ok(json!({ "ok": true, "etapaNombre": target_name, "deal": deal }))
}

const CLIENT_STAGES: [(&str, &str, &str, f64, &str); 7] = [
    ("sin_gestion", "Sin gestión", "#8E9099", 0.0, "Clientes de la base sin seguimiento en este pipeline"),
    ("contactado", "Contactado", "#5DE6FF", 20.0, "Se logró contacto con el cliente"),
    ("interesado", "Interesado", "#56E5A9", 40.0, "El cliente muestra interés en una solución"),
    ("propuesta", "Propuesta / Cotización", "#FFB598", 60.0, "Se presentó propuesta o cotización"),
    ("negociacion", "Negociación", "#91CDFF", 80.0, "Se revisan condiciones y cierre"),
    ("ganado", "Ganado", "#56E5A9", 100.0, "Oportunidad ganada"),
    ("perdido", "Perdido", "#FFB4AB", 0.0, "Oportunidad perdida o sin interés"),
];

fn client_stage(id: &str) -> Option<(&'static str, &'static str, &'static str, f64, &'static str)> {
    let key = id.trim();
    CLIENT_STAGES.iter().copied().find(|(sid, _, _, _, _)| *sid == key)
}

fn client_pipeline_rows(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Vec<Value>> {
    let rows = visible_accounts(conn, actor, flag)?;
    let mut cp: HashMap<String, RowMap> = HashMap::new();
    if let Ok(mut stmt) = conn.prepare("SELECT * FROM client_pipeline") {
        if let Ok(mapped) = stmt.query_map([], row_to_map) {
            for row in mapped.filter_map(Result::ok) {
                cp.insert(map_str(&row, "account_id"), row);
            }
        }
    }
    let mut out = Vec::new();
    for a in &rows {
        let id = map_str(a, "id");
        let empty = RowMap::new();
        let c = cp.get(&id).unwrap_or(&empty);
        let etapa_raw = map_str(c, "etapa");
        let etapa = if client_stage(&etapa_raw).is_some() { etapa_raw } else { "sin_gestion".to_string() };
        out.push(json!({
            "id": id,
            "nombre": map_str(a, "nombre"),
            "taxId": map_str(a, "tax_id"),
            "industria": map_str(a, "industria"),
            "clasificacion": map_str(a, "clasificacion"),
            "tipoRelacion": map_str(a, "tipo_relacion"),
            "estadoCliente": map_str(a, "estado_cliente"),
            "ciudad": map_str(a, "ciudad"),
            "estado": map_str(a, "estado"),
            "contacto": map_str(a, "contacto"),
            "telefono": map_str(a, "telefono"),
            "email": map_str(a, "email"),
            "owner": map_str(a, "owner"),
            "ownerId": map_str(a, "owner_id"),
            "gestion": if map_str(a, "gestion") == "trabajado" { "trabajado" } else { "frio" },
            "etapa": etapa,
            "siguienteAccion": map_str(c, "siguiente_accion"),
            "notas": map_str(c, "notas"),
            "valor": map_num(c, "valor"),
            "actualizado": map_str(c, "updated_at"),
            "actualizadoPor": map_str(c, "updated_by")
        }));
    }
    Ok(out)
}

pub fn client_pipeline_data(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let todos = client_pipeline_rows(conn, actor, flag)?;
    let mut counts: HashMap<String, i64> = HashMap::new();
    for (id, _, _, _, _) in CLIENT_STAGES {
        counts.insert(id.to_string(), 0);
    }
    for c in &todos {
        let etapa = c.get("etapa").and_then(Value::as_str).unwrap_or("sin_gestion").to_string();
        *counts.entry(etapa).or_insert(0) += 1;
    }
    let etapas: Vec<Value> = CLIENT_STAGES
        .iter()
        .map(|(id, name, color, conv, hint)| {
            json!({
                "id": id, "name": name, "color": color, "conv": conv, "hint": hint,
                "cantidad": counts.get(*id).copied().unwrap_or(0)
            })
        })
        .collect();
    let etapa_filtro = p_str(p, "etapa").trim().to_string();
    let q_raw = p_str(p, "q");
    let q = norm_key(&q_raw);
    let mut filtrados: Vec<Value> = todos
        .into_iter()
        .filter(|c| {
            let etapa = c.get("etapa").and_then(Value::as_str).unwrap_or("");
            if !etapa_filtro.is_empty() && etapa_filtro != "todas" && etapa != etapa_filtro {
                return false;
            }
            if q.is_empty() {
                return true;
            }
            let blob_src = [
                "nombre", "taxId", "contacto", "telefono", "email", "ciudad", "estado", "industria",
                "clasificacion", "tipoRelacion", "estadoCliente", "owner", "siguienteAccion", "notas",
            ]
            .iter()
            .map(|k| c.get(*k).and_then(Value::as_str).unwrap_or("").to_string())
            .chain(std::iter::once(c.get("gestion").and_then(Value::as_str).unwrap_or("frio").to_string()))
            .collect::<Vec<_>>()
            .join(" ");
            norm_key(&blob_src).contains(&q)
        })
        .collect();
    filtrados.sort_by(|a, b| {
        let ua = a.get("actualizado").and_then(Value::as_str).unwrap_or("");
        let ub = b.get("actualizado").and_then(Value::as_str).unwrap_or("");
        let by_date = ub.cmp(ua);
        if by_date != Ordering::Equal {
            return by_date;
        }
        let na = norm_key(a.get("nombre").and_then(Value::as_str).unwrap_or(""));
        let nb = norm_key(b.get("nombre").and_then(Value::as_str).unwrap_or(""));
        na.cmp(&nb)
    });
    let limite_raw = num_value(p.get("limite"));
    let limite = if limite_raw == 0.0 { 50 } else { (limite_raw.round() as i64).clamp(10, 100) };
    let total_filtrado = filtrados.len() as i64;
    let total_paginas = ((total_filtrado as f64) / (limite as f64)).ceil().max(1.0) as i64;
    let pagina_raw = num_value(p.get("pagina"));
    let pagina = if pagina_raw == 0.0 { 1 } else { (pagina_raw.round() as i64).clamp(1, total_paginas) };
    let inicio = ((pagina - 1) * limite) as usize;
    let clientes: Vec<Value> = filtrados.into_iter().skip(inicio).take(limite as usize).collect();
    let con_seguimiento = clientes_con_seguimiento(conn, actor, flag)?;
    // conSeguimiento se calcula sobre todos los clientes visibles, no solo la página.
    let (total_all, con_seguimiento_all) = con_seguimiento;
    Ok(json!({
        "ok": true,
        "etapas": etapas,
        "stats": {
            "total": total_all,
            "conSeguimiento": con_seguimiento_all,
            "ganados": counts.get("ganado").copied().unwrap_or(0),
            "sinGestion": counts.get("sin_gestion").copied().unwrap_or(0)
        },
        "clientes": clientes,
        "totalFiltrado": total_filtrado,
        "pagina": pagina,
        "limite": limite,
        "totalPaginas": total_paginas,
        "filtros": { "etapa": if etapa_filtro.is_empty() { "todas".to_string() } else { etapa_filtro }, "q": q_raw }
    }))
}

fn clientes_con_seguimiento(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<(i64, i64)> {
    let rows = client_pipeline_rows(conn, actor, flag)?;
    let total = rows.len() as i64;
    let con = rows.iter().filter(|r| !r.get("actualizado").and_then(Value::as_str).unwrap_or("").is_empty()).count() as i64;
    Ok((total, con))
}

pub fn client_pipeline_move(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let id = {
        let a = p_str(p, "accountId");
        if a.is_empty() { p_str(p, "id") } else { a }
    };
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err(AppError::bad("Falta el cliente"));
    }
    let account = env_account(conn, &id, flag)?;
    let account_id = map_str(&account, "id");
    if let Some(user) = actor {
        if only_own_portfolio(user) && !assigned_account_ids(conn, &user.id)?.contains(&account_id) {
            return Err(AppError::bad("No tienes acceso a este cliente: no está en tu cartera"));
        }
    }
    let prev: Option<RowMap> = conn
        .query_row("SELECT * FROM client_pipeline WHERE account_id = ?", [&account_id], row_to_map)
        .optional()?;
    let prev_etapa = prev.as_ref().map(|r| map_str(r, "etapa")).unwrap_or_default();
    let mut etapa = if client_stage(&prev_etapa).is_some() { prev_etapa.clone() } else { "sin_gestion".to_string() };
    if p_has(p, "etapa") {
        let req = p_str(p, "etapa");
        let Some(stage) = client_stage(&req) else {
            return Err(AppError::bad("Etapa del pipeline no válida"));
        };
        etapa = stage.0.to_string();
    }
    let leer = |camel: &str, snake: &str| -> String {
        if p_has(p, camel) { p_str(p, camel) } else { p_str(p, snake) }
    };
    let siguiente = if p_has(p, "siguienteAccion") || p_has(p, "siguiente_accion") {
        text(&leer("siguienteAccion", "siguiente_accion"), 300)
    } else {
        prev.as_ref().map(|r| map_str(r, "siguiente_accion")).unwrap_or_default()
    };
    let notas = if p_has(p, "notas") {
        text(&p_str(p, "notas"), 4000)
    } else {
        prev.as_ref().map(|r| map_str(r, "notas")).unwrap_or_default()
    };
    let valor = if p_has(p, "valor") {
        num_value(p.get("valor")).max(0.0)
    } else {
        prev.as_ref().map(|r| map_num(r, "valor")).unwrap_or(0.0)
    };
    let quien = actor
        .map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Sistema".to_string());
    let now = now_iso();
    conn.execute(
        "INSERT INTO client_pipeline (account_id, etapa, siguiente_accion, notas, valor, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET etapa = excluded.etapa, siguiente_accion = excluded.siguiente_accion,
           notas = excluded.notas, valor = excluded.valor, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
        rusqlite::params![account_id, etapa, siguiente, notas, valor, now, quien],
    )?;
    let stage = client_stage(&etapa).ok_or_else(|| AppError::internal("Etapa inválida"))?;
    let cambio = !prev_etapa.is_empty() && prev_etapa != etapa;
    let accion = if cambio { "mover" } else { "editar" };
    log_audit(conn, actor, accion, "pipeline_clientes", &account_id, &format!("{} → {}", map_str(&account, "nombre"), stage.1));
    Ok(json!({
        "ok": true,
        "accountId": account_id,
        "etapa": etapa,
        "etapaNombre": stage.1,
        "actualizado": now,
        "actualizadoPor": quien
    }))
}

pub fn update_deal(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &Path) -> AppResult<Value> {
    let mut stages = pipeline_state(conn, root)?;
    let id = p_str(payload, "id");
    let Some((si, di)) = locate_deal(&stages, &id) else { return Err(AppError::bad("Oportunidad no encontrada")); };
    let map = stages[si].get_mut("deals").and_then(Value::as_array_mut).and_then(|d| d.get_mut(di)).and_then(Value::as_object_mut).ok_or_else(|| AppError::internal("Oportunidad inválida"))?;
    for field in ["cuenta", "contacto", "siguiente_accion", "cierre_estimado", "owner", "origen", "notas"] {
        if payload.get(field).is_some() { map.insert(field.to_string(), json!(p_str(payload, field))); }
    }
    if payload.get("valor").is_some() { map.insert("valor".into(), json!(num_value(payload.get("valor")).max(0.0))); }
    if payload.get("probabilidad").is_some() { map.insert("probabilidad".into(), json!(num_value(payload.get("probabilidad")).clamp(0.0, 100.0))); }
    let deal = Value::Object(map.clone());
    pipeline_persist(conn, &stages)?;
    log_audit(conn, actor, "editar", "oportunidad", &p_str(&deal, "id"), &value_string(deal.get("cuenta")));
    Ok(json!({"ok": true, "deal": deal}))
}

pub fn delete_deal(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &Path) -> AppResult<Value> {
    let mut stages = pipeline_state(conn, root)?;
    let id = p_str(payload, "id");
    let Some((si, di)) = locate_deal(&stages, &id) else { return Err(AppError::bad("Oportunidad no encontrada")); };
    let removed = stages[si].get_mut("deals").and_then(Value::as_array_mut).and_then(|d| if di < d.len() { Some(d.remove(di)) } else { None }).ok_or_else(|| AppError::internal("Oportunidad inválida"))?;
    pipeline_persist(conn, &stages)?;
    let deal_id = value_string(removed.get("id")); let cuenta = value_string(removed.get("cuenta"));
    log_audit(conn, actor, "eliminar", "oportunidad", &deal_id, &cuenta);
    Ok(json!({"ok": true, "eliminada": deal_id, "cuenta": cuenta}))
}

fn locate_deal(stages: &[Value], id: &str) -> Option<(usize, usize)> {
    let key = id.trim().to_uppercase();
    for (stage_index, stage) in stages.iter().enumerate() {
        if let Some(deals) = stage.get("deals").and_then(Value::as_array) {
            for (deal_index, deal) in deals.iter().enumerate() {
                if crate::chats::js_or_empty(deal.get("id")).to_uppercase() == key {
                    return Some((stage_index, deal_index));
                }
            }
        }
    }
    None
}

fn account_contact_empty(contacto: Option<&str>) -> bool {
    contacto.map(|s| s.is_empty()).unwrap_or(true)
}

pub fn convert_prospect(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &Path) -> AppResult<Value> {
    let flag = crate::settings::env_flag(&crate::settings::raw_settings(conn));
    let mut stages = pipeline_state(conn, root)?;
    let requested = crate::chats::js_or_empty(payload.get("id"));
    let Some((stage_index, deal_index)) = locate_deal(&stages, &requested) else {
        return Err(AppError::bad("Oportunidad no encontrada"));
    };
    let deal = stages[stage_index].get("deals").and_then(Value::as_array).and_then(|d| d.get(deal_index)).cloned().unwrap_or(Value::Null);
    if let Some(account_value) = deal.get("accountId").filter(|v| js_truthy(Some(v))) {
        let account_id = crate::chats::js_full_string(Some(account_value));
        let existing: Option<String> = conn.query_row("SELECT id FROM accounts WHERE id = ?", [&account_id], |r| r.get(0)).optional()?;
        if let Some(existing_id) = existing {
            return Ok(json!({ "ok": true, "accountId": existing_id, "yaCliente": true }));
        }
    }
    let nombre = text(&value_string(deal.get("cuenta")), 200);
    if nombre.is_empty() {
        return Err(AppError::internal("La oportunidad no tiene nombre de cliente"));
    }
    let account: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT id, contacto FROM accounts WHERE lower(nombre) = lower(?) AND is_demo = ?",
            rusqlite::params![&nombre, flag],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)),
        )
        .optional()?;
    let contacto = text(&value_string(deal.get("contacto")), 160);
    let owner = text(&value_string(deal.get("owner")), 160);
    let account_id = if let Some((id, contact)) = account {
        if js_truthy(deal.get("contacto")) && account_contact_empty(contact.as_deref()) {
            conn.execute("UPDATE accounts SET contacto = ? WHERE id = ?", rusqlite::params![contacto, id])?;
        }
        id
    } else {
        let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let suffix: u32 = rand::thread_rng().gen_range(0..90) + 10;
        let id = format!("CTE-{}{suffix}", base36(millis).to_uppercase());
        let notas = format!("Convertido desde oportunidad {}", crate::chats::js_or_empty(deal.get("id")));
        conn.execute(
            "INSERT INTO accounts (id, nombre, industria, tamano, direccion, ciudad, estado, zip, contacto,
             telefono, salud, arr, riesgo, owner, owner_id, created_at, is_demo, tax_id, email, tipo, tags, notas)
             VALUES (?, ?, '', '', '', '', '', '', ?, '', 60, 0, 'Medio', ?, '', ?, ?, '', '', 'empresa', '', ?)",
            rusqlite::params![id, nombre, contacto, owner, now_iso(), flag, notas],
        )?;
        id
    };

    let convertido = now_iso();
    let updated = {
        let deal_value = stages[stage_index].get_mut("deals").and_then(Value::as_array_mut).and_then(|d| d.get_mut(deal_index)).ok_or_else(|| AppError::internal("Oportunidad no encontrada"))?;
        let obj = deal_value.as_object_mut().ok_or_else(|| AppError::internal("Oportunidad inválida"))?;
        obj.insert("accountId".to_string(), Value::String(account_id.clone()));
        obj.insert("estado".to_string(), json!("ganado"));
        obj.insert("convertido_at".to_string(), Value::String(convertido));
        deal_value.clone()
    };
    let mut moved = updated.clone();
    if let Some(target_index) = stage_find_index(&stages, "ganado") {
        let same_id = stages[target_index].get("id") == stages[stage_index].get("id");
        if !same_id {
            if let Some(deals) = stages[stage_index].get_mut("deals").and_then(Value::as_array_mut) {
                if deal_index < deals.len() {
                    deals.remove(deal_index);
                }
            }
            let target_id = stages[target_index].get("id").cloned().unwrap_or(Value::Null);
            if let Some(obj) = moved.as_object_mut() {
                obj.insert("etapa".to_string(), target_id);
            }
            let target = stages[target_index].as_object_mut().ok_or_else(|| AppError::internal("Etapa inválida"))?;
            let mut deals = target.get("deals").and_then(Value::as_array).cloned().unwrap_or_default();
            deals.push(moved.clone());
            target.insert("deals".to_string(), Value::Array(deals));
        }
    }
    pipeline_persist(conn, &stages)?;
    let deal_id_text = crate::chats::js_or_empty(moved.get("id"));
    log_audit(conn, actor, "convertir", "oportunidad", &deal_id_text, &format!("{nombre} → cliente {account_id}"));
    let mut out = Map::new();
    out.insert("ok".to_string(), json!(true));
    out.insert("accountId".to_string(), Value::String(account_id));
    if let Some(id) = moved.get("id") {
        out.insert("dealId".to_string(), id.clone());
    }
    if let Some(etapa) = moved.get("etapa") {
        out.insert("etapa".to_string(), etapa.clone());
    }
    Ok(Value::Object(out))
}

pub fn lose_prospect(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, root: &Path) -> AppResult<Value> {
    let motivo = text(&value_string(payload.get("motivo")), 300);
    if motivo.is_empty() {
        return Err(AppError::bad("Escribe el motivo de la pérdida"));
    }
    let mut stages = pipeline_state(conn, root)?;
    let requested = crate::chats::js_or_empty(payload.get("id"));
    let Some((stage_index, deal_index)) = locate_deal(&stages, &requested) else {
        return Err(AppError::bad("Oportunidad no encontrada"));
    };
    let perdido = now_iso();
    let updated = {
        let deal_value = stages[stage_index].get_mut("deals").and_then(Value::as_array_mut).and_then(|d| d.get_mut(deal_index)).ok_or_else(|| AppError::internal("Oportunidad no encontrada"))?;
        let obj = deal_value.as_object_mut().ok_or_else(|| AppError::internal("Oportunidad inválida"))?;
        obj.insert("estado".to_string(), json!("perdido"));
        obj.insert("motivo_perdida".to_string(), Value::String(motivo.clone()));
        obj.insert("perdido_at".to_string(), Value::String(perdido));
        deal_value.clone()
    };
    let mut moved = updated.clone();
    if let Some(target_index) = stage_find_index(&stages, "perdido") {
        let same_id = stages[target_index].get("id") == stages[stage_index].get("id");
        if !same_id {
            if let Some(deals) = stages[stage_index].get_mut("deals").and_then(Value::as_array_mut) {
                if deal_index < deals.len() {
                    deals.remove(deal_index);
                }
            }
            let target_id = stages[target_index].get("id").cloned().unwrap_or(Value::Null);
            if let Some(obj) = moved.as_object_mut() {
                obj.insert("etapa".to_string(), target_id);
            }
            let target = stages[target_index].as_object_mut().ok_or_else(|| AppError::internal("Etapa inválida"))?;
            let mut deals = target.get("deals").and_then(Value::as_array).cloned().unwrap_or_default();
            deals.push(moved.clone());
            target.insert("deals".to_string(), Value::Array(deals));
        }
    }
    pipeline_persist(conn, &stages)?;
    let deal_id_text = crate::chats::js_or_empty(moved.get("id"));
    log_audit(conn, actor, "perder", "oportunidad", &deal_id_text, &motivo);
    let mut out = Map::new();
    out.insert("ok".to_string(), json!(true));
    if let Some(id) = moved.get("id") {
        out.insert("dealId".to_string(), id.clone());
    }
    out.insert("motivo".to_string(), Value::String(motivo));
    Ok(Value::Object(out))
}
