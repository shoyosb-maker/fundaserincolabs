use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use chrono::{Datelike, Local, TimeZone, Utc};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::accounts::{RowMap, map_num, map_str, row_to_map, visible_accounts};
use crate::chats::{format_number, js_full_string, js_or_empty, json_number, num};
use crate::error::{AppError, AppResult};
use crate::portfolio::{assigned_account_ids, only_own_portfolio, portfolio_scope, PortfolioScope};
use crate::settings::{now_iso, raw_settings};
use crate::users::{PublicUser, find_by_id, find_by_username, js_truthy, list_users};
use crate::util::{norm_key, round2, text};

const AREA_LABELS: [(&str, &str); 4] = [("ventas", "Ventas"), ("trafico", "Tráfico"), ("publicidad", "Publicidad"), ("direccion", "Dirección")];

fn area_label(area: &str) -> &'static str {
    AREA_LABELS.iter().find(|(k, _)| *k == area).map(|(_, v)| *v).unwrap_or("Ventas")
}

fn area_for_role(rol: &str) -> &'static str {
    match rol {
        "super" | "admin" => "direccion",
        "operaciones" => "trafico",
        _ => "ventas",
    }
}

fn initials_of(nombre: &str) -> String {
    let parts: Vec<&str> = nombre.split_whitespace().collect();
    if parts.is_empty() {
        return "—".to_string();
    }
    let first = parts[0].chars().next().unwrap_or('—');
    let mut out = first.to_string();
    if let Some(second) = parts.get(1).and_then(|p| p.chars().next()) {
        out.push(second);
    }
    out.to_uppercase()
}

fn money_short(value: f64) -> String {
    if value >= 1_000_000.0 {
        format!("${}M", format_number(round2(value / 1_000_000.0)))
    } else if value >= 1000.0 {
        format!("${}k", (value / 1000.0).round())
    } else {
        format!("${}", format_number(round2(value)))
    }
}

fn section_object(conn: &Connection, key: &str) -> Map<String, Value> {
    let raw: Option<String> = conn.query_row("SELECT value FROM app_state WHERE key = ?", [key], |r| r.get(0)).optional().ok().flatten();
    raw.and_then(|s| serde_json::from_str::<Value>(&s).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

fn write_state(conn: &Connection, key: &str, value: &Value) -> AppResult<()> {
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, serde_json::to_string(value).unwrap_or_else(|_| "null".to_string()), now_iso()],
    )?;
    Ok(())
}

fn deal_in_scope(deal: &Value, scope: Option<&PortfolioScope>) -> bool {
    let Some(scope) = scope else { return true };
    if !js_truthy(Some(deal)) {
        return false;
    }
    let id = js_or_empty(deal.get("accountId"));
    if !id.is_empty() && scope.ids.contains(&id) {
        return true;
    }
    let name = norm_key(&js_or_empty(deal.get("cuenta")));
    !name.is_empty() && scope.names.contains(&name)
}

fn pipeline_deals(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Vec<Value>> {
    let scope = portfolio_scope(conn, actor, flag)?;
    let data = section_object(conn, "pipelineData");
    let stages = data.get("stages").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut out = Vec::new();
    for stage in &stages {
        let st_id = js_or_empty(stage.get("id"));
        let name = if js_truthy(stage.get("nombre")) {
            js_full_string(stage.get("nombre"))
        } else {
            match st_id.as_str() {
                "calificacion" => "Calificación IA".to_string(),
                "descubrimiento" => "Descubrimiento".to_string(),
                "propuesta" => "Propuesta".to_string(),
                "negociacion" => "Negociación".to_string(),
                "ganado" => "Ganada".to_string(),
                "cerrado" => "Cerrada".to_string(),
                "perdido" => "Perdida".to_string(),
                _ => st_id.clone(),
            }
        };
        let key = norm_key(&format!("{name} {st_id}"));
        let won = ["ganad", "cerrad", "won", "exito", "exitosa"].iter().any(|p| key.contains(p));
        let lost = ["perdid", "lost", "cancel"].iter().any(|p| key.contains(p));
        let conv = num(stage.get("conv"));
        for deal in stage.get("deals").and_then(Value::as_array).cloned().unwrap_or_default() {
            if !deal_in_scope(&deal, scope.as_ref()) {
                continue;
            }
            let mut map = deal.as_object().cloned().unwrap_or_default();
            map.insert("etapa".to_string(), Value::String(st_id.clone()));
            map.insert("etapaNombre".to_string(), Value::String(name.clone()));
            map.insert("conv".to_string(), json_number(conv));
            map.insert("won".to_string(), json!(won));
            map.insert("lost".to_string(), json!(lost));
            out.push(Value::Object(map));
        }
    }
    Ok(out)
}

fn probability_of(deal: &Value) -> f64 {
    let value = if deal.get("probabilidad").is_some() { deal.get("probabilidad") } else { deal.get("conv") };
    num(value).clamp(0.0, 100.0)
}

struct Roster {
    id: String,
    nombre: String,
    rol: String,
    avatar: String,
    meta: f64,
    area: String,
    vendedor: bool,
    user: bool,
}

fn seller_roster(conn: &Connection, flag: i64) -> AppResult<Vec<Roster>> {
    let team = section_object(conn, "teamData");
    let members = team.get("members").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut out: Vec<Roster> = Vec::new();
    for user in list_users(conn)?.into_iter().filter(|u| u.activo) {
        let quota = members.iter().find(|m| {
            let mid = js_or_empty(m.get("id"));
            let mname = js_or_empty(m.get("nombre"));
            (!mid.is_empty() && mid == user.id) || (!mname.is_empty() && norm_key(&mname) == norm_key(&user.nombre))
        });
        let meta = quota.map(|q| num(q.get("meta"))).unwrap_or(0.0);
        let area = area_for_role(&user.rol).to_string();
        out.push(Roster {
            id: user.id, nombre: user.nombre, rol: user.rol_label, avatar: user.avatar,
            meta, area, vendedor: user.rol == "ventas", user: true,
        });
    }
    if flag == 1 {
        for m in &members {
            let nombre = js_or_empty(m.get("nombre"));
            if nombre.is_empty() {
                continue;
            }
            let mid = js_or_empty(m.get("id"));
            if !mid.is_empty() && out.iter().any(|r| r.id == mid) {
                continue;
            }
            let name_key = norm_key(&nombre);
            if out.iter().any(|r| norm_key(&r.nombre) == name_key) {
                continue;
            }
            let area_raw = norm_key(&js_full_string(m.get("areaLabel").or(m.get("area"))));
            let area = if ["bodega", "trafico", "publicidad", "direccion"].contains(&area_raw.as_str()) { area_raw } else { "ventas".to_string() };
            let rol = if js_truthy(m.get("rol")) { js_full_string(m.get("rol")) } else { "Comercial".to_string() };
            let avatar_raw = js_or_empty(m.get("avatar"));
            let avatar = if avatar_raw.is_empty() { initials_of(&nombre) } else { avatar_raw };
            let area_label_raw = js_or_empty(m.get("areaLabel"));
            let _ = if area_label_raw.is_empty() { area_label(&area).to_string() } else { area_label_raw };
            out.push(Roster { id: if mid.is_empty() { owner_slug(&norm_key(&nombre)) } else { mid }, nombre, rol, avatar, meta: num(m.get("meta")), vendedor: area == "ventas", area, user: false });
        }
    }
    Ok(out)
}

struct Seller {
    id: String,
    nombre: String,
    rol: String,
    avatar: String,
    meta: f64,
    vendedor: bool,
    logrado: f64,
    pedidos: i64,
    ciudades: HashSet<String>,
}

fn owner_of(conn: &Connection, account: &RowMap, roster: &[Roster]) -> (String, String) {
    let owner_id = map_str(account, "owner_id");
    if !owner_id.is_empty() {
        if let Ok(Some(row)) = find_by_id(conn, &owner_id) {
            if row.activo {
                let nombre = if row.nombre.is_empty() { row.usuario } else { row.nombre };
                return (row.id, nombre);
            }
        }
    }
    let owner = map_str(account, "owner");
    let key = norm_key(&owner);
    if let Some(k) = roster.iter().find(|r| r.user && norm_key(&r.nombre) == key) {
        return (k.id.clone(), k.nombre.clone());
    }
    (String::new(), owner)
}

fn owner_slug(key: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in key.chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            out.push(c);
            dash = false;
        } else if !dash {
            out.push('-');
            dash = true;
        }
    }
    format!("OWN-{out}")
}

fn city_seller_key(name: &str) -> String {
    let k = norm_key(name);
    if k.is_empty() { "sin asignar".to_string() } else { k }
}

fn analytics_build(conn: &Connection, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<(Value, Value)> {
    let scope = portfolio_scope(conn, actor, flag)?;
    let accounts = visible_accounts(conn, actor, flag)?;
    let mut roster = seller_roster(conn, flag)?;
    if let Some(sc) = scope.as_ref() {
        if let Some(user) = actor {
            let yo = if !user.nombre.is_empty() { user.nombre.clone() } else { user.usuario.clone() };
            roster.retain(|r| r.id == user.id || (!yo.is_empty() && norm_key(&r.nombre) == norm_key(&yo)));
        }
    }
    let mut sellers: Vec<Seller> = Vec::new();
    let touch = |sellers: &mut Vec<Seller>, roster: &[Roster], nombre: &str, owner_id: &str| -> usize {
        let mut key = if !owner_id.is_empty() { owner_id.to_string() } else { city_seller_key(nombre) };
        let mut known: Option<&Roster> = if !owner_id.is_empty() { roster.iter().find(|r| r.id == key) } else { None };
        if known.is_none() && !nombre.is_empty() {
            if let Some(found) = roster.iter().find(|r| norm_key(&r.nombre) == norm_key(nombre)) {
                key = found.id.clone();
                known = Some(found);
            }
        }
        if let Some(index) = sellers.iter().position(|s| s.id == if known.is_some() { key.clone() } else { owner_slug(&key) }) {
            return index;
        }
        let label = if nombre.is_empty() { "Sin asignar" } else { nombre };
        sellers.push(Seller {
            id: known.map(|k| k.id.clone()).unwrap_or_else(|| owner_slug(&key)),
            nombre: known.map(|k| k.nombre.clone()).unwrap_or_else(|| label.to_string()),
            rol: known.map(|k| k.rol.clone()).unwrap_or_default(),
            avatar: known.map(|k| k.avatar.clone()).unwrap_or_else(|| initials_of(label)),
            meta: known.map(|k| k.meta).unwrap_or(0.0),
            vendedor: known.map(|k| k.vendedor).unwrap_or(true),
            logrado: 0.0, pedidos: 0, ciudades: HashSet::new(),
        });
        sellers.len() - 1
    };
    for r in roster.iter().filter(|r| r.user) {
        let nombre = r.nombre.clone();
        let id = r.id.clone();
        touch(&mut sellers, &roster, &nombre, &id);
    }
    let deals = pipeline_deals(conn, actor, flag)?;
    let open_deals: Vec<&Value> = deals.iter().filter(|d| !d.get("won").and_then(Value::as_bool).unwrap_or(false) && !d.get("lost").and_then(Value::as_bool).unwrap_or(false)).collect();
    let mut open_by_account: HashMap<String, f64> = HashMap::new();
    for d in &open_deals {
        let id = js_or_empty(d.get("accountId"));
        let key = if !id.is_empty() { id } else { norm_key(&js_or_empty(d.get("cuenta"))) };
        if key.is_empty() { continue; }
        let entry = open_by_account.entry(key).or_insert(0.0);
        *entry = round2(*entry + num(d.get("valor")) * probability_of(d) / 100.0);
    }
    struct CityRow { estado: String, ciudad: String, valor: f64, pedidos: i64, vendedores: Vec<(String, String, f64, i64)>, envios: Vec<Value> }
    struct ZoneRow { estado: String, valor: f64, pedidos: i64, ciudades: HashSet<String> }
    let mut zones: Vec<ZoneRow> = Vec::new();
    let mut cities: Vec<CityRow> = Vec::new();
    let mut total = 0.0;
    for a in &accounts {
        let (oid, onombre) = owner_of(conn, a, &roster);
        let idx = touch(&mut sellers, &roster, &onombre, &oid);
        let valor = round2(map_num(a, "arr"));
        sellers[idx].logrado = round2(sellers[idx].logrado + valor);
        sellers[idx].pedidos += 1;
        total = round2(total + valor);
        let city = if map_str(a, "ciudad").trim().is_empty() { "Sin ciudad".to_string() } else { map_str(a, "ciudad").trim().to_string() };
        let estado = if map_str(a, "estado").trim().is_empty() { "Sin estado".to_string() } else { map_str(a, "estado").trim().to_uppercase() };
        sellers[idx].ciudades.insert(format!("{estado}|{city}"));
        let seller_named = if sellers[idx].nombre.is_empty() { "Sin asignar".to_string() } else { sellers[idx].nombre.clone() };
        let cidx = match cities.iter().position(|c| c.estado == estado && c.ciudad == city) {
            Some(i) => i,
            None => {
                cities.push(CityRow { estado: estado.clone(), ciudad: city.clone(), valor: 0.0, pedidos: 0, vendedores: Vec::new(), envios: Vec::new() });
                cities.len() - 1
            }
        };
        cities[cidx].valor = round2(cities[cidx].valor + valor);
        cities[cidx].pedidos += 1;
        let skey = city_seller_key(&seller_named);
        if let Some(v) = cities[cidx].vendedores.iter_mut().find(|(k, _, _, _)| *k == skey) {
            v.2 = round2(v.2 + valor);
            v.3 += 1;
        } else {
            cities[cidx].vendedores.push((skey, seller_named.clone(), valor, 1));
        }
        let salud = map_num(a, "salud");
        let estado_cliente = if salud >= 85.0 { "Activo" } else if salud >= 70.0 { "En seguimiento" } else { "En riesgo" };
        let destino = [map_str(a, "ciudad"), map_str(a, "estado")].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
        cities[cidx].envios.push(json!({
            "id": map_str(a, "id"), "numero": "", "cliente": if map_str(a, "nombre").is_empty() { "Cliente".to_string() } else { map_str(a, "nombre") },
            "contacto": map_str(a, "contacto"), "comercial": seller_named, "transportista": "", "servicio": "", "guia": "",
            "estado": estado_cliente, "fecha": map_str(a, "created_at"), "eta": "", "valor": valor, "peso": "", "destino": destino,
            "productos": [], "eventos": [],
        }));
        let zidx = match zones.iter().position(|z| z.estado == estado) {
            Some(i) => i,
            None => { zones.push(ZoneRow { estado: estado.clone(), valor: 0.0, pedidos: 0, ciudades: HashSet::new() }); zones.len() - 1 }
        };
        zones[zidx].valor = round2(zones[zidx].valor + valor);
        zones[zidx].pedidos += 1;
        zones[zidx].ciudades.insert(city);
    }
    // citySales agrupado por estado
    let mut city_sales: BTreeMap<String, Value> = BTreeMap::new();
    for row in &cities {
        let entry = city_sales.entry(row.estado.clone()).or_insert_with(|| json!({"total":0,"pedidos":0,"vendedores":[],"ciudades":[]}));
        let obj = entry.as_object_mut().unwrap();
        let new_total = round2(num(obj.get("total")) + row.valor);
        obj.insert("total".into(), json_number(new_total));
        obj.insert("pedidos".into(), json!(obj.get("pedidos").and_then(Value::as_i64).unwrap_or(0) + row.pedidos));
        let mut vendedores = row.vendedores.iter().map(|(_, nombre, valor, pedidos)| json!({"nombre": nombre, "valor": valor, "pedidos": pedidos})).collect::<Vec<_>>();
        vendedores.sort_by(|a, b| num(b.get("valor")).partial_cmp(&num(a.get("valor"))).unwrap_or(std::cmp::Ordering::Equal));
        let mut envios = row.envios.clone();
        envios.sort_by(|a, b| js_or_empty(b.get("fecha")).cmp(&js_or_empty(a.get("fecha"))));
        obj.get_mut("ciudades").unwrap().as_array_mut().unwrap().push(json!({"ciudad": row.ciudad, "valor": row.valor, "pedidos": row.pedidos, "pct": 0, "vendedores": vendedores, "envios": envios}));
        let agg_v = obj.get_mut("vendedores").unwrap().as_array_mut().unwrap();
        for (_, nombre, valor, pedidos) in &row.vendedores {
            if let Some(existing) = agg_v.iter_mut().find(|x| js_or_empty(x.get("nombre")) == *nombre) {
                let eo = existing.as_object_mut().unwrap();
                let v = round2(num(eo.get("valor")) + *valor);
                eo.insert("valor".into(), json_number(v));
                eo.insert("pedidos".into(), json!(eo.get("pedidos").and_then(Value::as_i64).unwrap_or(0) + *pedidos));
            } else {
                agg_v.push(json!({"nombre": nombre, "valor": valor, "pedidos": pedidos}));
            }
        }
    }
    for bucket in city_sales.values_mut() {
        let obj = bucket.as_object_mut().unwrap();
        let mut vendedores = obj.get("vendedores").and_then(Value::as_array).cloned().unwrap_or_default();
        vendedores.sort_by(|a, b| num(b.get("valor")).partial_cmp(&num(a.get("valor"))).unwrap_or(std::cmp::Ordering::Equal));
        obj.insert("vendedores".into(), Value::Array(vendedores));
        let mut ciudades = obj.get("ciudades").and_then(Value::as_array).cloned().unwrap_or_default();
        ciudades.sort_by(|a, b| num(b.get("valor")).partial_cmp(&num(a.get("valor"))).unwrap_or(std::cmp::Ordering::Equal));
        let total_state = num(obj.get("total"));
        for ciudad in ciudades.iter_mut() {
            let pct = if total_state > 0.0 { round2(num(ciudad.get("valor")) / total_state * 100.0) } else { 0.0 };
            ciudad.as_object_mut().unwrap().insert("pct".into(), json_number(pct));
        }
        obj.insert("ciudades".into(), Value::Array(ciudades));
    }
    let city_sales_value = Value::Object(city_sales.into_iter().collect());
    let mut zone_values: Vec<Value> = zones.iter().map(|z| json!({"estado": z.estado, "pedidos": z.pedidos, "valor": z.valor, "pct": if total > 0.0 { round2(z.valor / total * 100.0) } else { 0.0 }, "ciudades": z.ciudades.len()})).collect();
    zone_values.sort_by(|a, b| num(b.get("valor")).partial_cmp(&num(a.get("valor"))).unwrap_or(std::cmp::Ordering::Equal));
    let open_value = round2(open_deals.iter().map(|d| num(d.get("valor")) * probability_of(d) / 100.0).sum::<f64>());
    let mut seller_values: Vec<Value> = sellers.iter().map(|s| json!({
        "id": s.id, "nombre": s.nombre, "rol": s.rol, "avatar": s.avatar, "meta": s.meta, "logrado": s.logrado,
        "pct": if s.meta > 0.0 { round2(s.logrado / s.meta * 100.0) } else { 0.0 }, "pedidos": s.pedidos,
        "ciudades": s.ciudades.len(), "esVendedor": s.vendedor,
    })).collect();
    seller_values.sort_by(|a, b| num(b.get("logrado")).partial_cmp(&num(a.get("logrado"))).unwrap_or(std::cmp::Ordering::Equal).then_with(|| js_or_empty(a.get("nombre")).cmp(&js_or_empty(b.get("nombre")))));
    let meta = round2(seller_values.iter().map(|s| num(s.get("meta"))).sum::<f64>());
    let projection = round2(total + open_value);
    let chat_threads = section_object(conn, "chatThreads");
    let threads: Vec<Value> = chat_threads.values().filter(|slot| slot.get("thread").map(|t| js_truthy(Some(t))).unwrap_or(false)).cloned().collect();
    let answered = threads.iter().filter(|slot| slot.get("messages").and_then(Value::as_array).map(|ms| ms.iter().any(|m| m.get("direccion").and_then(Value::as_str) == Some("saliente"))).unwrap_or(false)).count();
    let response_rate = if threads.is_empty() { 0.0 } else { round2(answered as f64 / threads.len() as f64 * 100.0) };
    let mut channel_count: BTreeMap<String, i64> = BTreeMap::new();
    for slot in &threads {
        let canal_raw = slot.get("thread").and_then(|t| t.get("canal")).map(|v| norm_key(&js_full_string(Some(v)))).unwrap_or_default();
        let canal = if canal_raw.is_empty() { "sin canal".to_string() } else { canal_raw };
        *channel_count.entry(canal).or_insert(0) += 1;
    }
    let mut channels: Vec<Value> = channel_count.iter().map(|(canal, count)| {
        let label = match canal.as_str() { "whatsapp" => "WhatsApp Business", "instagram" => "Instagram DM & Reels", "messenger" => "Messenger", other => other };
        json!({"canal": label, "deals": count, "pct": if threads.is_empty() { 0.0 } else { round2(*count as f64 / threads.len() as f64 * 100.0) }})
    }).collect();
    channels.sort_by(|a, b| b.get("deals").and_then(Value::as_i64).cmp(&a.get("deals").and_then(Value::as_i64)));
    let mut coaching = Vec::new();
    if let Some(best) = seller_values.iter().find(|s| num(s.get("meta")) > 0.0) {
        let pct = num(best.get("pct"));
        let pedidos = best.get("pedidos").and_then(Value::as_i64).unwrap_or(0);
        let nombre = js_or_empty(best.get("nombre"));
        coaching.push(if pct >= 100.0 { json!({"titulo": format!("Impulso en {nombre}"), "detalle": format!("Va al {}% de su meta con {pedidos} clientes en cartera. Sostén el ritmo para cerrar el trimestre arriba.", format_number(round2(pct))), "tono": "positivo"}) } else { json!({"titulo": format!("Oportunidad en {nombre}"), "detalle": format!("Está al {}% de su meta. Es quien más cartera aporta: conviene apoyarlo con el pipeline abierto.", format_number(round2(pct))), "tono": "alerta"}) });
    }
    let lowest = if total > 0.0 { seller_values.iter().rev().find(|s| num(s.get("meta")) > 0.0 && num(s.get("pct")) < 60.0) } else { None };
    if let Some(low) = lowest {
        let nombre = js_or_empty(low.get("nombre"));
        coaching.push(json!({"titulo": format!("Meta en riesgo: {nombre}"), "detalle": format!("Solo lleva {}% de {}. Revisa su cartera de clientes con el equipo.", format_number(round2(num(low.get("pct")))), money_short(num(low.get("meta")))), "tono": "alerta"}));
    }
    if coaching.is_empty() {
        coaching.push(json!({"titulo": "Sin cartera registrada", "detalle": "Cuando asignes clientes con ARR en Clientes, aquí aparecerán las metas y el avance real del equipo.", "tono": "alerta"}));
    }
    let risk_accounts = accounts.iter().filter(|a| { let s = map_num(a, "salud"); s > 0.0 && s < 50.0 }).count();
    let analytics = json!({
        "ok": true, "source": "cartera",
        "kpis": {"meta": meta, "closed": total, "achievedPct": if meta > 0.0 { round2(total / meta * 100.0) } else { 0.0 },
            "projectionAmount": projection, "projectionPct": if meta > 0.0 { round2(projection / meta * 100.0) } else { 0.0 },
            "velocity": 0, "responseRate": response_rate, "riskAccounts": risk_accounts, "openOrders": open_deals.len(), "openValue": open_value},
        "sellers": seller_values, "coaching": coaching, "zones": zone_values, "channels": channels, "lowStock": [], "materials": []
    });
    let _ = root;
    Ok((analytics, city_sales_value))
}

pub fn analytics_data(conn: &Connection, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<Value> {
    Ok(analytics_build(conn, actor, flag, root)?.0)
}

pub fn city_sales(conn: &Connection, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<Value> {
    Ok(analytics_build(conn, actor, flag, root)?.1)
}

pub fn real_audience_data(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let accounts = visible_accounts(conn, actor, flag)?;
    let users = list_users(conn)?;
    let mut rows = Vec::new();
    for a in &accounts {
        let owner = owner_identity(conn, a, &users);
        let valor = round2(map_num(a, "arr"));
        rows.push(json!({
            "id": format!("CON-{}", map_str(a, "id")), "accountId": map_str(a, "id"),
            "nombre": if map_str(a, "contacto").is_empty() { if map_str(a, "nombre").is_empty() { "Contacto".to_string() } else { map_str(a, "nombre") } } else { map_str(a, "contacto") },
            "email": map_str(a, "email"), "telefono": map_str(a, "telefono"), "cargo": "", "cuenta": map_str(a, "nombre"),
            "industria": map_str(a, "industria"), "owner": owner.1, "departamento": map_str(a, "estado").trim().to_string(),
            "ciudad": map_str(a, "ciudad").trim().to_string(), "zip": map_str(a, "zip"), "valor": valor, "salud": map_num(a, "salud"),
            "riesgo": map_str(a, "riesgo"), "etiquetas": map_str(a, "tags"), "desde": map_str(a, "created_at"), "postura": "Neutral",
        }));
    }
    let uniq = |field: &str| -> Vec<String> {
        let mut list: Vec<String> = rows.iter().filter_map(|r| r.get(field).and_then(Value::as_str).map(str::to_string)).filter(|s| !s.is_empty()).collect::<HashSet<_>>().into_iter().collect();
        list.sort_by(|a, b| crate::reports::locale_compare(a, b));
        list
    };
    let contactos = rows.len();
    let con_email = rows.iter().filter(|r| !js_or_empty(r.get("email")).is_empty()).count();
    let con_telefono = rows.iter().filter(|r| !js_or_empty(r.get("telefono")).is_empty()).count();
    let con_cartera = rows.iter().filter(|r| num(r.get("valor")) > 0.0).count();
    let en_riesgo = rows.iter().filter(|r| { let s = num(r.get("salud")); s > 0.0 && s < 70.0 }).count();
    let valor = round2(rows.iter().map(|r| num(r.get("valor"))).sum());
    Ok(json!({"rows": rows, "generatedAt": now_iso(), "departamentos": uniq("departamento"), "comerciales": uniq("owner"),
        "totals": {"contactos": contactos, "conEmail": con_email, "conTelefono": con_telefono, "conCartera": con_cartera, "enRiesgo": en_riesgo, "valor": valor}}))
}

fn owner_identity(conn: &Connection, account: &RowMap, users: &[PublicUser]) -> (String, String) {
    let owner_id = map_str(account, "owner_id");
    if !owner_id.is_empty() {
        if let Ok(Some(r)) = find_by_id(conn, &owner_id) {
            if r.activo {
                return (r.id, if r.nombre.is_empty() { r.usuario } else { r.nombre });
            }
        }
    }
    let owner = map_str(account, "owner");
    if !owner.is_empty() {
        if let Ok(Some(r)) = find_by_username(conn, &owner) {
            if r.activo {
                return (r.id, if r.nombre.is_empty() { r.usuario } else { r.nombre });
            }
        }
    }
    let key = norm_key(&owner);
    if let Some(u) = users.iter().find(|u| norm_key(&u.nombre) == key) {
        return (u.id.clone(), u.nombre.clone());
    }
    (String::new(), owner)
}

pub fn real_global_search(conn: &Connection, payload: &Value, actor: &PublicUser, flag: i64) -> AppResult<Value> {
    let raw = match payload {
        Value::String(s) => s.clone(),
        Value::Object(m) => {
            let q = m.get("q").filter(|v| js_truthy(Some(v))).or_else(|| m.get("query").filter(|v| js_truthy(Some(v))));
            q.map(|v| js_full_string(Some(v))).unwrap_or_default()
        }
        _ => String::new(),
    };
    let needle = norm_key(&raw);
    if needle.is_empty() {
        return Ok(json!({"accounts": [], "deals": [], "contacts": [], "quotes": []}));
    }
    let matches = |v: &str| norm_key(v).contains(&needle);
    let mut accounts_out = Vec::new();
    let mut contacts_out = Vec::new();
    let accounts = visible_accounts(conn, Some(actor), flag)?;
    if crate::users::has_perm(actor, "account") {
        for a in &accounts {
            let search = [map_str(a, "nombre"), map_str(a, "industria"), map_str(a, "ciudad"), map_str(a, "estado"), map_str(a, "contacto"), map_str(a, "email"), map_str(a, "tax_id"), map_str(a, "telefono")].join(" ");
            if matches(&search) {
                let meta = [map_str(a, "industria"), map_str(a, "ciudad"), map_str(a, "estado"), map_str(a, "tax_id"), map_str(a, "telefono")].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
                accounts_out.push(json!({"id": map_str(a, "id"), "nombre": map_str(a, "nombre"), "meta": meta}));
            }
            let contacto = map_str(a, "contacto");
            if !contacto.is_empty() && matches(&format!("{contacto} {}", map_str(a, "nombre"))) {
                let email = map_str(a, "email");
                contacts_out.push(json!({"id": map_str(a, "id"), "nombre": contacto, "meta": format!("Contacto · {}{}", map_str(a, "nombre"), if email.is_empty() { String::new() } else { format!(" · {email}") })}));
            }
        }
    }
    let mut deals_out = Vec::new();
    if crate::users::has_perm(actor, "pipeline") {
        for d in pipeline_deals(conn, Some(actor), flag)? {
            if js_or_empty(d.get("accountId")).is_empty() { continue; }
            if matches(&format!("{} {}", js_or_empty(d.get("cuenta")), js_or_empty(d.get("owner")))) {
                deals_out.push(json!({"id": js_or_empty(d.get("accountId")), "nombre": if js_or_empty(d.get("cuenta")).is_empty() { "Oportunidad".to_string() } else { js_or_empty(d.get("cuenta")) }, "meta": format!("{} · {}", js_or_empty(d.get("etapaNombre")), money_short(num(d.get("valor"))))}));
            }
        }
    }
    let mut quotes_out = Vec::new();
    if crate::users::has_perm(actor, "quotes") {
        let scope = portfolio_scope(conn, Some(actor), flag)?;
        let mut stmt = conn.prepare("SELECT id, numero, cuenta, account_id, estado, descuento, envio, moneda FROM quotes WHERE is_demo = ? ORDER BY created_at DESC")?;
        let rows: Vec<(String, String, String, String, String, f64, f64)> = stmt.query_map([flag], |r| Ok((r.get::<_, Option<String>>(0)?.unwrap_or_default(), r.get::<_, Option<String>>(1)?.unwrap_or_default(), r.get::<_, Option<String>>(2)?.unwrap_or_default(), r.get::<_, Option<String>>(3)?.unwrap_or_default(), r.get::<_, Option<String>>(4)?.unwrap_or_default(), r.get::<_, Option<f64>>(5)?.unwrap_or(0.0), r.get::<_, Option<f64>>(6)?.unwrap_or(0.0))))?.filter_map(Result::ok).collect();
        for (id, numero, cuenta, account_id, _estado, _desc, _env) in rows {
            if let Some(sc) = scope.as_ref() {
                if !sc.ids.contains(&account_id) && !sc.names.contains(&norm_key(&cuenta)) { continue; }
            }
            if matches(&format!("{numero} {cuenta}")) {
                let total: f64 = conn.query_row("SELECT COALESCE(SUM(cantidad * precio),0) FROM quote_items WHERE quote_id = ?", [&id], |r| r.get(0)).unwrap_or(0.0);
                quotes_out.push(json!({"id": id, "nombre": numero, "meta": format!("{cuenta} · {}", money_short(total))}));
            }
        }
    }
    Ok(json!({"accounts": accounts_out.into_iter().take(8).collect::<Vec<_>>(), "deals": deals_out.into_iter().take(8).collect::<Vec<_>>(), "contacts": contacts_out.into_iter().take(8).collect::<Vec<_>>(), "quotes": quotes_out.into_iter().take(8).collect::<Vec<_>>()}))
}

pub fn save_user_quotas(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let quotas = payload.get("quotas").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut team = section_object(conn, "teamData");
    let mut members = team.get("members").and_then(Value::as_array).cloned().unwrap_or_default();
    for q in &quotas {
        let id = js_or_empty(q.get("id")).trim().to_string();
        if id.is_empty() { continue; }
        let meta = num(q.get("meta")).max(0.0);
        let index = members.iter().position(|m| js_or_empty(m.get("id")) == id);
        let idx = if let Some(i) = index { i } else {
            let user = find_by_id(conn, &id).ok().flatten();
            let nombre = if let Some(u) = user.as_ref() { u.nombre.clone() } else { text(&js_or_empty(q.get("nombre")), 120) };
            if nombre.is_empty() { continue; }
            let area = if let Some(u) = user.as_ref() { area_for_role(&u.rol) } else { "ventas" };
            let rol = user.as_ref().map(|u| crate::users::role_label(&u.rol).to_string()).unwrap_or_else(|| "Comercial".to_string());
            let avatar = user.as_ref().map(|u| crate::users::to_public(u).avatar).unwrap_or_else(|| initials_of(&nombre));
            members.push(json!({"id": id, "nombre": nombre, "rol": rol, "avatar": avatar, "email": "", "area": area, "areaLabel": area_label(area), "meta": 0, "logrado": 0, "pct": 0, "pedidos": 0, "ciudades": 0, "abiertas": 0}));
            members.len() - 1
        };
        let member = members[idx].as_object_mut().ok_or_else(|| AppError::internal("Miembro inválido"))?;
        let logrado = num(member.get("logrado"));
        member.insert("meta".into(), json_number(meta));
        member.insert("pct".into(), json_number(if meta > 0.0 { round2(logrado / meta * 100.0) } else { 0.0 }));
    }
    team.insert("members".into(), Value::Array(members.clone()));
    team.insert("total".into(), json!(members.len()));
    let need_areas = !team.get("areas").and_then(Value::as_array).map(|a| !a.is_empty()).unwrap_or(false);
    if need_areas {
        team.insert("areas".into(), json!([{"key": "ventas", "label": "Ventas", "total": members.len()}]));
    }
    write_state(conn, "teamData", &Value::Object(team))?;
    let meta_total = round2(members.iter().map(|m| num(m.get("meta"))).sum());
    Ok(json!({"ok": true, "meta": meta_total, "members": members.len()}))
}

fn real_team_data(conn: &Connection, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<Value> {
    let (analytics, _) = analytics_build(conn, actor, flag, root)?;
    let users = list_users(conn)?;
    let open_deals = pipeline_deals(conn, actor, flag)?.into_iter().filter(|d| !d.get("won").and_then(Value::as_bool).unwrap_or(false) && !d.get("lost").and_then(Value::as_bool).unwrap_or(false)).collect::<Vec<_>>();
    let mut open_by_owner: HashMap<String, i64> = HashMap::new();
    for d in &open_deals {
        let key = norm_key(&js_or_empty(d.get("owner")));
        if !key.is_empty() { *open_by_owner.entry(key).or_insert(0) += 1; }
    }
    let sellers = analytics.get("sellers").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut areas: Vec<Value> = Vec::new();
    let mut members = Vec::new();
    for s in &sellers {
        let sid = js_or_empty(s.get("id"));
        let user = users.iter().find(|u| u.id == sid);
        let area = user.map(|u| area_for_role(&u.rol)).unwrap_or("ventas");
        let label = area_label(area);
        if let Some(bucket) = areas.iter_mut().find(|a| js_or_empty(a.get("key")) == area) {
            let total = bucket.get("total").and_then(Value::as_i64).unwrap_or(0) + 1;
            bucket.as_object_mut().unwrap().insert("total".into(), json!(total));
        } else {
            areas.push(json!({"key": area, "label": label, "total": 1}));
        }
        let nombre = js_or_empty(s.get("nombre"));
        let abiertas = *open_by_owner.get(&sid).or_else(|| open_by_owner.get(&norm_key(&nombre))).unwrap_or(&0);
        let logrado = if area == "direccion" { num(analytics.get("kpis").and_then(|k| k.get("closed"))) } else { num(s.get("logrado")) };
        let rol = if !js_or_empty(s.get("rol")).is_empty() {
            js_or_empty(s.get("rol"))
        } else if let Some(u) = user {
            u.rol_label.clone()
        } else {
            "Comercial".to_string()
        };
        members.push(json!({"id": sid, "nombre": nombre, "rol": rol, "avatar": user.map(|u| u.avatar.clone()).unwrap_or_else(|| initials_of(&nombre)),
            "email": "", "area": area, "areaLabel": label, "vendedor": s.get("esVendedor").and_then(Value::as_bool).unwrap_or(false),
            "meta": num(s.get("meta")), "logrado": logrado, "pct": num(s.get("pct")), "pedidos": num(s.get("pedidos")), "ciudades": num(s.get("ciudades")),
            "abiertas": abiertas, "unidades": 0, "despachos": 0, "envios": 0, "retrasos": 0, "oportunidades": abiertas, "conversion": 0,
            "equipo": if area == "direccion" { sellers.iter().filter(|x| x.get("esVendedor").and_then(Value::as_bool).unwrap_or(false)).count() } else { 0 }, "logradoFinal": logrado}));
    }
    let vendedores = members.iter().filter(|m| js_or_empty(m.get("area")) == "ventas" && m.get("vendedor").and_then(Value::as_bool).unwrap_or(false)).count();
    let total = members.len();
    for m in members.iter_mut() {
        if let Some(obj) = m.as_object_mut() { obj.remove("logradoFinal"); }
    }
    Ok(json!({"ok": true, "areas": areas, "members": members, "total": total, "vendedores": vendedores, "source": "usuarios"}))
}

fn month_key(year: i32, month: u32) -> String { format!("{year}-{}", month - 1) }

fn dashboard_accounts(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Vec<RowMap>> {
    let mut stmt = conn.prepare(
        "SELECT id, nombre, contacto, ciudad, estado, gestion, salud, arr, owner, owner_id, created_at
         FROM accounts WHERE is_demo = ? ORDER BY nombre COLLATE NOCASE",
    )?;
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

fn dashboard_cartera(conn: &Connection, accounts: &[RowMap]) -> AppResult<Value> {
    let mut by_account: HashMap<String, Vec<(String, String)>> = HashMap::new();
    let mut stmt = conn.prepare(
        "SELECT account_id, user_id, user_nombre FROM account_assignments WHERE removed_at = '' ORDER BY created_at, id",
    )?;
    let mapped = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0).unwrap_or_default(),
            row.get::<_, String>(1).unwrap_or_default(),
            row.get::<_, String>(2).unwrap_or_default(),
        ))
    })?;
    for (account_id, user_id, user_nombre) in mapped.filter_map(Result::ok) {
        by_account.entry(account_id).or_default().push((user_id, user_nombre));
    }
    let mut asignados = 0i64;
    let mut trabajados = 0i64;
    let mut sin_asignar_muestra: Vec<Value> = Vec::new();
    let mut order: Vec<String> = Vec::new();
    let mut counts: HashMap<String, (String, String, i64)> = HashMap::new();
    for a in accounts {
        let id = map_str(a, "id");
        let mut owners = by_account.get(&id).cloned().unwrap_or_default();
        if owners.is_empty() && !map_str(a, "owner_id").is_empty() {
            owners.push((map_str(a, "owner_id"), map_str(a, "owner")));
        }
        if owners.is_empty() {
            if sin_asignar_muestra.len() < 6 {
                sin_asignar_muestra.push(json!({
                    "id": id,
                    "nombre": map_str(a, "nombre"),
                    "ciudad": map_str(a, "ciudad"),
                    "estado": map_str(a, "estado"),
                    "sinAsignar": true
                }));
            }
        } else {
            asignados += 1;
        }
        if map_str(a, "gestion") == "trabajado" {
            trabajados += 1;
        }
        for (oid, onombre) in owners {
            let key = if !oid.is_empty() { oid.clone() } else { onombre.clone() };
            if key.is_empty() {
                continue;
            }
            if let Some(entry) = counts.get_mut(&key) {
                entry.2 += 1;
            } else {
                order.push(key.clone());
                counts.insert(key, (oid, onombre, 1));
            }
        }
    }
    let mut por_comercial: Vec<Value> = order
        .iter()
        .filter_map(|key| counts.get(key).map(|(id, nombre, clientes)| json!({"id": id, "nombre": nombre, "clientes": clientes})))
        .collect();
    por_comercial.sort_by(|a, b| {
        let ca = a.get("clientes").and_then(Value::as_i64).unwrap_or(0);
        let cb = b.get("clientes").and_then(Value::as_i64).unwrap_or(0);
        cb.cmp(&ca)
    });
    let total = accounts.len() as i64;
    let stats = json!({
        "total": total,
        "asignados": asignados,
        "sinAsignar": total - asignados,
        "trabajados": trabajados,
        "frios": total - trabajados,
        "porComercial": por_comercial
    });
    Ok(json!({"stats": stats, "sinAsignarMuestra": sin_asignar_muestra}))
}

pub fn real_dashboard_data(conn: &Connection, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<Value> {
    let _ = root;
    let scope = portfolio_scope(conn, actor, flag)?;
    let mut roster = seller_roster(conn, flag)?;
    if scope.is_some() {
        if let Some(user) = actor {
            let yo = if !user.nombre.is_empty() { user.nombre.clone() } else { user.usuario.clone() };
            roster.retain(|r| r.id == user.id || (!yo.is_empty() && norm_key(&r.nombre) == norm_key(&yo)));
        }
    }
    let meta = round2(roster.iter().filter(|r| r.user).map(|r| r.meta).sum::<f64>());
    let accounts = dashboard_accounts(conn, actor, flag)?;
    let cartera = dashboard_cartera(conn, &accounts)?;
    let all_deals = pipeline_deals(conn, actor, flag)?;
    let open: Vec<&Value> = all_deals.iter().filter(|d| !d.get("won").and_then(Value::as_bool).unwrap_or(false) && !d.get("lost").and_then(Value::as_bool).unwrap_or(false)).collect();
    let closed: Vec<&Value> = all_deals.iter().filter(|d| d.get("won").and_then(Value::as_bool).unwrap_or(false) || d.get("lost").and_then(Value::as_bool).unwrap_or(false)).collect();
    let won: Vec<&Value> = closed.iter().copied().filter(|d| d.get("won").and_then(Value::as_bool).unwrap_or(false)).collect();
    let weighted = round2(open.iter().map(|d| num(d.get("valor")) * probability_of(d) / 100.0).sum());
    let conversion = if closed.is_empty() { 0.0 } else { round2(won.len() as f64 / closed.len() as f64 * 100.0) };
    let dias: Vec<f64> = won.iter().map(|d| num(d.get("dias"))).filter(|d| *d > 0.0).collect();
    let cycle = if dias.is_empty() { 0.0 } else { (dias.iter().sum::<f64>() / dias.len() as f64).round().max(1.0) };
    let now = Local::now();
    let year = now.year();
    let month0 = now.month0() as i32;
    let qmonth = (month0 / 3) * 3;
    let qstart = Utc.with_ymd_and_hms(year, (qmonth + 1) as u32, 1, 0, 0, 0).single().map(|d| d.timestamp_millis()).unwrap_or(0) as f64;
    let qend_year = year + (qmonth + 3) / 12;
    let qend_month = ((qmonth + 3) % 12 + 1) as u32;
    let qend = Utc.with_ymd_and_hms(qend_year, qend_month, 1, 0, 0, 0).single().map(|d| d.timestamp_millis()).unwrap_or(0) as f64;
    let parse_ms = |s: &str| -> Option<f64> {
        if s.is_empty() { return None; }
        if let Ok(d) = chrono::DateTime::parse_from_rfc3339(s) { return Some(d.timestamp_millis() as f64); }
        if let Ok(d) = chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d") { return Some(Utc.from_utc_datetime(&d.and_hms_opt(0,0,0).unwrap()).timestamp_millis() as f64); }
        None
    };
    let closed_q4 = round2(won.iter().map(|d| {
        let fecha = [js_or_empty(d.get("cierre_estimado")), js_or_empty(d.get("actualizado")), js_or_empty(d.get("creado"))].into_iter().find(|s| !s.is_empty()).unwrap_or_default();
        match parse_ms(&fecha) { Some(t) if t >= qstart && t < qend => num(d.get("valor")), _ => 0.0 }
    }).sum());
    let closed_meta_pct = if meta > 0.0 { round2(closed_q4 / meta * 100.0) } else { 0.0 };
    let risk_accounts: Vec<&RowMap> = accounts.iter().filter(|a| { let s = map_num(a, "salud"); s > 0.0 && s < 50.0 }).collect();
    let risk_value = round2(risk_accounts.iter().map(|a| map_num(a, "arr")).sum());
    let mut high = 0.0; let mut mid = 0.0; let mut low = 0.0;
    for d in &open {
        let p = probability_of(d); let v = num(d.get("valor"));
        if p >= 70.0 { high = round2(high + v); } else if p >= 40.0 { mid = round2(mid + v); } else { low = round2(low + v); }
    }
    let health_total = round2(high + mid + low);
    let health_score = if health_total > 0.0 { round2((high * 0.92 + mid * 0.55 + low * 0.18) / health_total * 100.0) } else { 0.0 };
    let mut priority_deals: Vec<&Value> = open.clone();
    priority_deals.sort_by(|a, b| num(b.get("score")).partial_cmp(&num(a.get("score"))).unwrap_or(std::cmp::Ordering::Equal).then_with(|| num(b.get("valor")).partial_cmp(&num(a.get("valor"))).unwrap_or(std::cmp::Ordering::Equal)));
    let priority: Vec<Value> = priority_deals.into_iter().take(6).map(|d| json!({"id": d.get("id").cloned().unwrap_or(Value::Null), "cuenta": js_or_empty(d.get("cuenta")), "accountId": js_or_empty(d.get("accountId")), "etapa": d.get("etapa").cloned().unwrap_or(Value::Null), "etapaNombre": js_or_empty(d.get("etapaNombre")), "valor": num(d.get("valor")), "score": num(d.get("score")).clamp(0.0,100.0), "owner": js_or_empty(d.get("owner"))})).collect();
    let mut risky: Vec<&Value> = open.iter().copied().filter(|d| num(d.get("valor")) > 0.0 && probability_of(d) < 50.0).collect();
    risky.sort_by(|a,b| probability_of(a).partial_cmp(&probability_of(b)).unwrap_or(std::cmp::Ordering::Equal).then_with(|| num(b.get("valor")).partial_cmp(&num(a.get("valor"))).unwrap_or(std::cmp::Ordering::Equal)));
    let risk = risky.first().map(|d| {
        let acc = accounts.iter().find(|a| map_str(a, "id") == js_or_empty(d.get("accountId"))).or_else(|| accounts.iter().find(|a| norm_key(&map_str(a, "nombre")) == norm_key(&js_or_empty(d.get("cuenta")))));
        let contacto = acc.map(|a| map_str(a, "contacto")).unwrap_or_default();
        let cuenta = if js_or_empty(d.get("cuenta")).is_empty() { acc.map(|a| map_str(a, "nombre")).unwrap_or_else(|| "Oportunidad".to_string()) } else { js_or_empty(d.get("cuenta")) };
        json!({"cuenta": cuenta, "valor": num(d.get("valor")), "detalle": format!("Probabilidad {}% en {}{}. Conviene revisar el siguiente paso.", format_number(probability_of(d)), js_or_empty(d.get("etapaNombre")), if contacto.is_empty() { String::new() } else { format!(" · Contacto: {contacto}") }), "dias": num(d.get("dias")), "contacto": contacto, "draftId": ""})
    });
    let abbrev = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
    let mut months = Vec::new();
    let current_index = year * 12 + month0;
    for offset in -3..=4 {
        let total_m = year * 12 + month0 + offset;
        let y = total_m.div_euclid(12); let m0 = total_m.rem_euclid(12);
        let label = format!("{} {:02}", abbrev[m0 as usize], y.rem_euclid(100));
        months.push((y, (m0 + 1) as u32, total_m, label));
    }
    let mut shipment_by_month: HashMap<String, f64> = HashMap::new();
    for d in &won {
        let fecha = [js_or_empty(d.get("cierre_estimado")), js_or_empty(d.get("actualizado")), js_or_empty(d.get("creado"))].into_iter().find(|s| !s.is_empty()).unwrap_or_default();
        if let Some(dt) = chrono::DateTime::parse_from_rfc3339(&fecha).ok() { let l = dt.with_timezone(&Local); let key = month_key(l.year(), l.month()); *shipment_by_month.entry(key).or_insert(0.0) = round2(*shipment_by_month.get(&month_key(l.year(), l.month())).unwrap_or(&0.0) + num(d.get("valor"))); }
        else if let Ok(nd) = chrono::NaiveDateTime::parse_from_str(&fecha, "%Y-%m-%dT%H:%M:%S%.fZ") { let key = month_key(nd.year(), nd.month()); let cur = *shipment_by_month.get(&key).unwrap_or(&0.0); shipment_by_month.insert(key, round2(cur + num(d.get("valor")))); }
        else if let Ok(nd) = chrono::NaiveDate::parse_from_str(&fecha, "%Y-%m-%d") { let key = month_key(nd.year(), nd.month()); let cur = *shipment_by_month.get(&key).unwrap_or(&0.0); shipment_by_month.insert(key, round2(cur + num(d.get("valor")))); }
    }
    let mut open_by_month: HashMap<String, f64> = HashMap::new();
    for d in &open {
        let fecha = js_or_empty(d.get("cierre_estimado"));
        if fecha.is_empty() { continue; }
        let ym = chrono::DateTime::parse_from_rfc3339(&fecha).ok().map(|dt| { let l = dt.with_timezone(&Local); (l.year(), l.month()) }).or_else(|| chrono::NaiveDateTime::parse_from_str(&fecha, "%Y-%m-%dT%H:%M:%S%.fZ").ok().map(|d| (d.year(), d.month()))).or_else(|| chrono::NaiveDate::parse_from_str(&fecha, "%Y-%m-%d").ok().map(|d| (d.year(), d.month())));
        if let Some((y,m)) = ym { let key = month_key(y,m); let cur = *open_by_month.get(&key).unwrap_or(&0.0); open_by_month.insert(key, round2(cur + num(d.get("valor")) * probability_of(d) / 100.0)); }
    }
    let forecast = json!({
        "labels": months.iter().map(|m| m.3.clone()).collect::<Vec<_>>(),
        "actual": months.iter().map(|m| if m.2 > current_index { Value::Null } else { json_number(round2(*shipment_by_month.get(&month_key(m.0,m.1)).unwrap_or(&0.0))) }).collect::<Vec<_>>(),
        "forecast": months.iter().map(|m| if m.2 < current_index { Value::Null } else { json_number(round2(*open_by_month.get(&month_key(m.0,m.1)).unwrap_or(&0.0))) }).collect::<Vec<_>>(),
    });
    Ok(json!({"ok": true, "source": "cartera+pipeline", "kpis": {"closedQ4": closed_q4, "closedMetaPct": closed_meta_pct, "pipelineWeighted": weighted, "pipelineCount": open.len(), "conversion": conversion, "cycleDays": cycle, "riskAccounts": risk_accounts.len(), "riskValue": risk_value}, "forecast": forecast, "health": {"score": health_score, "high": high, "mid": mid, "low": low, "total": health_total}, "priority": priority, "risk": risk, "cartera": cartera}))
}

pub fn real_team(conn: &Connection, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<Value> { real_team_data(conn, actor, flag, root) }

pub fn real_member_profile(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64, root: &Path) -> AppResult<Value> {
    let target_id = js_or_empty(payload.get("id"));
    let target_name_raw = js_or_empty(payload.get("nombre"));
    let target_name = norm_key(&target_name_raw);
    if target_id.is_empty() && target_name.is_empty() { return Err(AppError::bad("Falta el comercial")); }
    let scope = portfolio_scope(conn, actor, flag)?;
    let accounts = visible_accounts(conn, actor, flag)?;
    if scope.is_some() {
        let user = actor.ok_or_else(|| AppError::internal("Sesión no válida"))?;
        let propio = (!target_id.is_empty() && target_id == user.id) || (target_id.is_empty() && target_name == norm_key(&user.nombre));
        if !propio { return Err(AppError { status: axum::http::StatusCode::FORBIDDEN, message: "Solo puedes ver tu propia ficha de equipo".to_string() }); }
    }
    let users = list_users(conn)?;
    let mine_accounts: Vec<&RowMap> = accounts.iter().filter(|a| { let owner = owner_identity(conn, a, &users); (!target_id.is_empty() && owner.0 == target_id) || (target_id.is_empty() && !target_name.is_empty() && norm_key(&owner.1) == target_name) }).collect();
    let ids: HashSet<String> = mine_accounts.iter().map(|a| map_str(a, "id")).collect();
    let names: HashSet<String> = mine_accounts.iter().map(|a| norm_key(&map_str(a, "nombre"))).collect();
    let member_name = norm_key(&target_name_raw);
    let mine_deals: Vec<Value> = pipeline_deals(conn, actor, flag)?.into_iter().filter(|d| {
        let by_owner = target_id.is_empty() && !member_name.is_empty() && norm_key(&js_or_empty(d.get("owner"))) == member_name;
        by_owner || (!js_or_empty(d.get("accountId")).is_empty() && ids.contains(&js_or_empty(d.get("accountId")))) || names.contains(&norm_key(&js_or_empty(d.get("cuenta"))))
    }).collect();
    let open_deals: Vec<&Value> = mine_deals.iter().filter(|d| !d.get("won").and_then(Value::as_bool).unwrap_or(false) && !d.get("lost").and_then(Value::as_bool).unwrap_or(false)).collect();
    let team = real_team_data(conn, actor, flag, root)?;
    let team_members = team.get("members").and_then(Value::as_array).cloned().unwrap_or_default();
    let member = team_members.iter().find(|m| (!target_id.is_empty() && js_or_empty(m.get("id")) == target_id) || (target_id.is_empty() && norm_key(&js_or_empty(m.get("nombre"))) == target_name)).cloned().unwrap_or_else(|| json!({"id": target_id, "nombre": if target_name_raw.is_empty() { "Comercial".to_string() } else { target_name_raw.clone() }, "rol": "", "avatar": "—", "area": "ventas", "areaLabel": "Ventas", "meta": 0, "logrado": 0, "pct": 0, "pedidos": 0, "ciudades": 0, "abiertas": 0}));
    let ventas = round2(mine_accounts.iter().map(|a| map_num(a, "arr")).sum());
    let mut zonas: Vec<(String, f64, i64)> = Vec::new();
    for a in &mine_accounts {
        let key = if map_str(a, "estado").trim().is_empty() { "Sin estado".to_string() } else { map_str(a, "estado").trim().to_uppercase() };
        if let Some(z) = zonas.iter_mut().find(|z| z.0 == key) { z.1 = round2(z.1 + map_num(a, "arr")); z.2 += 1; } else { zonas.push((key, round2(map_num(a, "arr")), 1)); }
    }
    zonas.sort_by(|a,b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let zone_rows: Vec<Value> = zonas.into_iter().take(6).map(|(estado, valor, pedidos)| json!({"label": estado, "value": valor, "money": true, "extra": format!("{pedidos} {}", if pedidos == 1 { "cliente" } else { "clientes" })})).collect();
    let order_rows: Vec<Value> = open_deals.iter().take(6).map(|d| json!({"label": format!("{} · {}", if js_or_empty(d.get("cuenta")).is_empty() { "Oportunidad".to_string() } else { js_or_empty(d.get("cuenta")) }, js_or_empty(d.get("etapaNombre"))), "value": num(d.get("valor")), "money": true, "extra": format!("{}% probabilidad", format_number(probability_of(d))), "warn": false})).collect();
    let account_rows: Vec<Value> = mine_accounts.iter().take(6).map(|a| { let extra = if !map_str(a, "ciudad").is_empty() { map_str(a, "ciudad") } else { map_str(a, "estado") }; json!({"label": map_str(a, "nombre"), "value": round2(map_num(a, "arr")), "money": true, "extra": extra}) }).collect();
    let mut timeline: Vec<Value> = Vec::new();
    for a in mine_accounts.iter().take(8) {
        let detalle = [map_str(a, "ciudad"), map_str(a, "estado"), map_str(a, "contacto")].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
        timeline.push(json!({"titulo": format!("Cliente {}", map_str(a, "nombre")), "detalle": detalle, "fecha": map_str(a, "created_at")}));
    }
    for d in mine_deals.iter().take(8) {
        let prefix = if d.get("won").and_then(Value::as_bool).unwrap_or(false) { "Ganada · " } else if d.get("lost").and_then(Value::as_bool).unwrap_or(false) { "Perdida · " } else { "Oportunidad · " };
        let fecha = if !js_or_empty(d.get("actualizado")).is_empty() { js_or_empty(d.get("actualizado")) } else { js_or_empty(d.get("creado")) };
        timeline.push(json!({"titulo": format!("{prefix}{}", js_or_empty(d.get("cuenta"))), "detalle": format!("{} · {}", js_or_empty(d.get("etapaNombre")), money_short(num(d.get("valor")))), "fecha": fecha}));
    }
    timeline.sort_by(|a,b| js_or_empty(b.get("fecha")).cmp(&js_or_empty(a.get("fecha"))));
    let meta = num(member.get("meta"));
    let kpis = json!([
        {"k": "Cartera (ARR)", "v": ventas, "money": true, "hint": format!("{} {}", mine_accounts.len(), if mine_accounts.len() == 1 { "cliente" } else { "clientes" })},
        {"k": "Meta del trimestre", "v": meta, "money": true, "hint": format!("{}% cumplido", format_number(num(member.get("pct"))))},
        {"k": "Oportunidades abiertas", "v": open_deals.len(), "hint": "en el pipeline"},
        {"k": "Cuentas asignadas", "v": mine_accounts.len(), "hint": "cartera actual"},
    ]);
    let mut sections = Vec::new();
    if !zone_rows.is_empty() { sections.push(json!({"title": "Cartera por departamento", "rows": zone_rows})); }
    if !order_rows.is_empty() { sections.push(json!({"title": "Oportunidades abiertas", "rows": order_rows})); }
    if !account_rows.is_empty() { sections.push(json!({"title": "Cuentas asignadas", "rows": account_rows})); }
    Ok(json!({"ok": true, "member": member, "kpis": kpis, "sections": sections, "timeline": timeline.into_iter().take(10).collect::<Vec<_>>()}))
}

#[allow(dead_code)]
fn real_mode(conn: &Connection) -> bool {
    raw_settings(conn).get("dry_run").map(|v| v.to_lowercase() != "true").unwrap_or(true)
}
