use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::accounts::env_account;
use crate::audit::log_audit;
use crate::error::{AppError, AppResult};
use crate::settings::now_iso;
use crate::users::{PublicUser, has_perm, list_users, to_public};
use crate::util::{assignment_id, num_value, p_has, p_str, text};

#[derive(Debug, Clone)]
pub struct Assignment {
    pub id: String,
    pub account_id: String,
    pub user_id: String,
    pub user_nombre: String,
    pub asignado_por: String,
    pub created_at: String,
    pub removed_at: String,
    pub removed_por: String,
}

fn row_assignment(row: &rusqlite::Row<'_>) -> rusqlite::Result<Assignment> {
    Ok(Assignment {
        id: row.get("id").unwrap_or_default(),
        account_id: row.get("account_id").unwrap_or_default(),
        user_id: row.get("user_id").unwrap_or_default(),
        user_nombre: row.get("user_nombre").unwrap_or_default(),
        asignado_por: row.get("asignado_por").unwrap_or_default(),
        created_at: row.get("created_at").unwrap_or_default(),
        removed_at: row.get("removed_at").unwrap_or_default(),
        removed_por: row.get("removed_por").unwrap_or_default(),
    })
}

pub fn only_own_portfolio(user: &PublicUser) -> bool {
    if user.is_super {
        return false;
    }
    if !has_perm(user, "clients") {
        return false;
    }
    !has_perm(user, "assign")
}

pub fn assigned_account_ids(conn: &Connection, user_id: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT DISTINCT account_id FROM account_assignments WHERE user_id = ? AND removed_at = ''")?;
    let rows = stmt.query_map([user_id], |row| row.get::<_, String>(0))?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub struct PortfolioScope {
    pub ids: HashSet<String>,
    pub names: HashSet<String>,
}

impl PortfolioScope {
    pub fn contains(&self, account_id: &str, cuenta: &str) -> bool {
        if !account_id.is_empty() && self.ids.contains(account_id) {
            return true;
        }
        self.names.contains(&crate::util::norm_key(cuenta))
    }
}

pub fn portfolio_scope(conn: &Connection, actor: Option<&PublicUser>, flag: i64) -> AppResult<Option<PortfolioScope>> {
    let Some(user) = actor else { return Ok(None) };
    if !only_own_portfolio(user) {
        return Ok(None);
    }
    let ids: HashSet<String> = assigned_account_ids(conn, &user.id)?.into_iter().collect();
    let mut names = HashSet::new();
    let mut stmt = conn.prepare("SELECT id, nombre FROM accounts WHERE is_demo = ?")?;
    let rows = stmt.query_map([flag], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1).unwrap_or_default())))?;
    for (id, nombre) in rows.filter_map(Result::ok) {
        if ids.contains(&id) {
            names.insert(crate::util::norm_key(&nombre));
        }
    }
    Ok(Some(PortfolioScope { ids, names }))
}

pub fn assignable_users_json(conn: &Connection) -> AppResult<Value> {
    let users = list_users(conn)?;
    let mut out = Vec::new();
    for user in users.into_iter().filter(|u| u.activo) {
        out.push(json!({
            "id": user.id,
            "nombre": user.nombre,
            "rol": user.rol,
            "rolLabel": user.rol_label,
            "avatar": user.avatar
        }));
    }
    Ok(Value::Array(out))
}

pub fn active_assignments(conn: &Connection, account_id: &str) -> AppResult<Vec<Assignment>> {
    let mut stmt = conn.prepare(
        "SELECT * FROM account_assignments WHERE account_id = ? AND removed_at = '' ORDER BY created_at, id",
    )?;
    let rows = stmt.query_map([account_id], row_assignment)?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub fn ensure_assignment_rows(conn: &Connection, account_id: &str) -> AppResult<()> {
    let total: i64 = conn.query_row(
        "SELECT COUNT(*) AS n FROM account_assignments WHERE account_id = ?",
        [account_id],
        |row| row.get(0),
    )?;
    if total > 0 {
        return Ok(());
    }
    let acc: Option<(String, String, String)> = conn
        .query_row(
            "SELECT COALESCE(owner,''), COALESCE(owner_id,''), COALESCE(created_at,'') FROM accounts WHERE id = ?",
            [account_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    let Some((owner, owner_id, created_at)) = acc else { return Ok(()) };
    if owner_id.is_empty() {
        return Ok(());
    }
    conn.execute(
        "INSERT INTO account_assignments (id, account_id, user_id, user_nombre, asignado_por_id, asignado_por, created_at, removed_at, removed_por)
         VALUES (?, ?, ?, ?, '', 'cartera anterior', ?, '', '')",
        rusqlite::params![assignment_id(), account_id, owner_id, owner, if created_at.is_empty() { now_iso() } else { created_at }],
    )?;
    Ok(())
}

pub fn sync_primary_owner(conn: &Connection, account_id: &str) -> AppResult<()> {
    let first = active_assignments(conn, account_id)?.into_iter().next();
    match first {
        Some(row) => {
            conn.execute(
                "UPDATE accounts SET owner = ?, owner_id = ? WHERE id = ?",
                rusqlite::params![row.user_nombre, row.user_id, account_id],
            )?;
        }
        None => {
            conn.execute("UPDATE accounts SET owner = '', owner_id = '' WHERE id = ?", [account_id])?;
        }
    }
    Ok(())
}

pub fn add_assignment(conn: &Connection, account_id: &str, member_id: &str, member_name: &str, actor: Option<&PublicUser>) -> AppResult<bool> {
    let exists: Option<String> = conn
        .query_row(
            "SELECT id FROM account_assignments WHERE account_id = ? AND user_id = ? AND removed_at = ''",
            rusqlite::params![account_id, member_id],
            |row| row.get(0),
        )
        .optional()?;
    if exists.is_some() {
        return Ok(false);
    }
    let actor_id = actor.map(|u| u.id.as_str()).unwrap_or("");
    let actor_name = actor
        .map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() })
        .unwrap_or_default();
    conn.execute(
        "INSERT INTO account_assignments (id, account_id, user_id, user_nombre, asignado_por_id, asignado_por, created_at, removed_at, removed_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, '', '')",
        rusqlite::params![assignment_id(), account_id, member_id, member_name, actor_id, actor_name, now_iso()],
    )?;
    Ok(true)
}

pub fn remove_assignment(conn: &Connection, account_id: &str, user_id: &str, actor: Option<&PublicUser>) -> AppResult<bool> {
    let actor_name = actor
        .map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() })
        .unwrap_or_default();
    let changes = conn.execute(
        "UPDATE account_assignments SET removed_at = ?, removed_por = ? WHERE account_id = ? AND user_id = ? AND removed_at = ''",
        rusqlite::params![now_iso(), actor_name, account_id, user_id],
    )?;
    Ok(changes > 0)
}

pub fn set_portfolio(conn: &Connection, account_id: &str, members: &[(String, String)], actor: Option<&PublicUser>) -> AppResult<()> {
    ensure_assignment_rows(conn, account_id)?;
    let wanted: HashSet<String> = members.iter().map(|(id, _)| id.clone()).collect();
    for row in active_assignments(conn, account_id)? {
        if !wanted.contains(&row.user_id) {
            remove_assignment(conn, account_id, &row.user_id, actor)?;
        }
    }
    for (id, name) in members {
        add_assignment(conn, account_id, id, name, actor)?;
    }
    sync_primary_owner(conn, account_id)?;
    Ok(())
}

fn string_list(payload: &Value, array_key: &str, single_key: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut add = |v: &Value| {
        let s = crate::util::value_string(Some(v));
        if !s.is_empty() && seen.insert(s.clone()) {
            out.push(s);
        }
    };
    if let Some(arr) = payload.get(array_key).and_then(Value::as_array) {
        for v in arr {
            add(v);
        }
    } else if let Some(v) = payload.get(single_key) {
        if !v.is_null() {
            add(v);
        }
    }
    out
}

pub fn client_assign(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let accion_raw = p_str(p, "accion");
    let accion = if ["asignar", "quitar", "reemplazar", "mover"].contains(&accion_raw.as_str()) {
        accion_raw
    } else if accion_raw.is_empty() {
        "asignar".to_string()
    } else {
        "asignar".to_string()
    };
    let account_ids = string_list(p, "accountIds", "accountId");
    let user_ids = string_list(p, "userIds", "userId");
    let quitar_ids = string_list(p, "quitarIds", "quitarId");
    if account_ids.is_empty() {
        return Err(AppError::bad("Selecciona al menos un cliente"));
    }
    if (accion == "asignar" || accion == "mover") && user_ids.is_empty() {
        return Err(AppError::bad("Selecciona al menos un comercial"));
    }

    let mut team: HashMap<String, String> = HashMap::new();
    for user in list_users(conn)? {
        if user.activo {
            team.insert(user.id.clone(), user.nombre.clone());
        }
    }
    for id in &user_ids {
        if !team.contains_key(id) {
            return Err(AppError::bad("El comercial seleccionado no está activo"));
        }
    }
    for id in &account_ids {
        env_account(conn, id, flag)?;
    }

    let mut asignados = 0i64;
    let mut retirados = 0i64;
    let mut sin_cambios = 0i64;
    conn.execute_batch("BEGIN")?;
    let result = (|| -> AppResult<()> {
        for account_id in &account_ids {
            ensure_assignment_rows(conn, account_id)?;
            if accion == "reemplazar" {
                for row in active_assignments(conn, account_id)? {
                    if remove_assignment(conn, account_id, &row.user_id, actor)? {
                        retirados += 1;
                    }
                }
            }
            if accion == "quitar" {
                let targets: Vec<String> = if !user_ids.is_empty() {
                    user_ids.clone()
                } else {
                    active_assignments(conn, account_id)?.into_iter().map(|r| r.user_id).collect()
                };
                for user_id in targets {
                    if remove_assignment(conn, account_id, &user_id, actor)? {
                        retirados += 1;
                    } else {
                        sin_cambios += 1;
                    }
                }
            } else {
                for user_id in &user_ids {
                    let name = team.get(user_id).cloned().unwrap_or_default();
                    if add_assignment(conn, account_id, user_id, &name, actor)? {
                        asignados += 1;
                    } else {
                        sin_cambios += 1;
                    }
                }
                if accion == "mover" {
                    for user_id in &quitar_ids {
                        if user_ids.contains(user_id) {
                            continue;
                        }
                        if remove_assignment(conn, account_id, user_id, actor)? {
                            retirados += 1;
                        }
                    }
                }
            }
            sync_primary_owner(conn, account_id)?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => conn.execute_batch("COMMIT")?,
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK");
            return Err(err);
        }
    }

    let verbo = if accion == "quitar" { "retirar" } else if accion == "mover" { "mover" } else { "asignar" };
    let entidad_id = if account_ids.len() == 1 { account_ids[0].clone() } else { format!("{} clientes", account_ids.len()) };
    log_audit(conn, actor, verbo, "cartera", &entidad_id, &format!("{asignados} asignados · {retirados} retirados"));
    Ok(json!({
        "ok": true,
        "accion": accion,
        "asignados": asignados,
        "retirados": retirados,
        "sinCambios": sin_cambios,
        "clientes": account_ids.len(),
        "comerciales": user_ids.len()
    }))
}

pub fn client_gestion(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let p = payload;
    let mut ids: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    if let Some(arr) = p.get("accountIds").and_then(Value::as_array) {
        for v in arr {
            let s = crate::util::value_string(Some(v));
            if !s.is_empty() && seen.insert(s.clone()) {
                ids.push(s);
            }
        }
    } else if let Some(v) = p.get("accountId") {
        let s = crate::util::value_string(Some(v));
        if !s.is_empty() {
            ids.push(s);
        }
    }
    if ids.is_empty() {
        return Err(AppError::bad("Falta el cliente al que le vas a cambiar la gestión"));
    }
    let toca_notas = p_has(p, "notas") && !p.get("notas").map(Value::is_null).unwrap_or(true);
    let gestion_pedida = p_str(p, "gestion").trim().to_lowercase();
    if !gestion_pedida.is_empty() && gestion_pedida != "frio" && gestion_pedida != "trabajado" {
        return Err(AppError::bad("Estado de gestión no válido"));
    }
    if !toca_notas && gestion_pedida.is_empty() {
        return Err(AppError::bad("Escribe el estado o la descripción de la gestión"));
    }
    let notas: Option<String> = if toca_notas { Some(text(&p_str(p, "notas"), 4000)) } else { None };
    let quien = actor.map(|u| if !u.nombre.is_empty() { u.nombre.clone() } else { u.usuario.clone() }).unwrap_or_default();
    let visibles: HashSet<String> = crate::accounts::visible_accounts(conn, actor, flag)?.iter().map(|a| crate::accounts::map_str(a, "id")).collect();
    let mut actualizados = Vec::new();
    conn.execute_batch("BEGIN")?;
    let result = (|| -> AppResult<()> {
        for id in &ids {
            if !visibles.contains(id) {
                return Err(AppError::bad("Ese cliente no está en tu cartera"));
            }
            let row = conn
                .query_row("SELECT id, COALESCE(gestion,'') FROM accounts WHERE id = ?", [id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .optional()?;
            let Some((_, current)) = row else { return Err(AppError::bad("Cliente no encontrado")) };
            let mut gestion = if !gestion_pedida.is_empty() {
                gestion_pedida.clone()
            } else if current == "trabajado" {
                "trabajado".to_string()
            } else {
                "frio".to_string()
            };
            if toca_notas && gestion_pedida.is_empty() && notas.as_deref().map(|n| !n.is_empty()).unwrap_or(false) {
                gestion = "trabajado".to_string();
            }
            conn.execute("UPDATE accounts SET gestion = ? WHERE id = ?", rusqlite::params![gestion, id])?;
            if let Some(ref notes) = notas {
                conn.execute(
                    "UPDATE accounts SET notas = ?, notas_at = ?, notas_por = ? WHERE id = ?",
                    rusqlite::params![notes, now_iso(), quien, id],
                )?;
            }
            let mut item = Map::new();
            item.insert("id".into(), json!(id));
            item.insert("gestion".into(), json!(gestion));
            if let Some(ref notes) = notas {
                item.insert("notas".into(), json!(notes));
            }
            actualizados.push(Value::Object(item));
        }
        Ok(())
    })();
    match result {
        Ok(()) => conn.execute_batch("COMMIT")?,
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK");
            return Err(err);
        }
    }
    let entidad_id = if ids.len() == 1 { ids[0].clone() } else { format!("{} clientes", ids.len()) };
    let detalle = if toca_notas {
        "descripción de gestión actualizada"
    } else if gestion_pedida == "trabajado" {
        "marcado como ya trabajado"
    } else {
        "marcado en frío"
    };
    log_audit(conn, actor, "gestion", "cartera", &entidad_id, detalle);
    Ok(json!({ "ok": true, "actualizados": actualizados.len(), "clientes": actualizados }))
}

pub fn clients_history(conn: &Connection, payload: &Value) -> AppResult<Value> {
    let account_id = if p_str(payload, "accountId").is_empty() { p_str(payload, "id") } else { p_str(payload, "accountId") };
    let limite_raw = num_value(payload.get("limite"));
    let limite = if limite_raw <= 0.0 { 80 } else { (limite_raw as i64).clamp(1, 300) };
    let rows: Vec<Assignment> = if !account_id.is_empty() {
        let mut stmt = conn.prepare("SELECT * FROM account_assignments WHERE account_id = ? ORDER BY created_at DESC, id DESC")?;
        let mapped = stmt.query_map([&account_id], row_assignment)?;
        mapped.filter_map(Result::ok).collect()
    } else {
        let mut stmt = conn.prepare("SELECT * FROM account_assignments ORDER BY created_at DESC, id DESC LIMIT ?")?;
        let mapped = stmt.query_map([limite], row_assignment)?;
        mapped.filter_map(Result::ok).collect()
    };
    let mut movimientos = Vec::new();
    let mut names: HashMap<String, String> = HashMap::new();
    for row in rows {
        if !names.contains_key(&row.account_id) {
            let name: Option<String> = conn
                .query_row("SELECT nombre FROM accounts WHERE id = ?", [&row.account_id], |r| r.get(0))
                .optional()?;
            names.insert(row.account_id.clone(), name.unwrap_or_default());
        }
        let activo = row.removed_at.is_empty();
        movimientos.push(json!({
            "id": row.id,
            "clienteId": row.account_id,
            "cliente": names.get(&row.account_id).cloned().unwrap_or_default(),
            "comercialId": row.user_id,
            "comercial": row.user_nombre,
            "asignadoPor": row.asignado_por,
            "desde": row.created_at,
            "hasta": row.removed_at,
            "retiradoPor": row.removed_por,
            "activo": activo
        }));
    }
    Ok(json!({ "ok": true, "movimientos": movimientos }))
}

pub fn update_account_owner(conn: &Connection, payload: &Value, actor: Option<&PublicUser>, flag: i64) -> AppResult<Value> {
    let id = if p_str(payload, "accountId").is_empty() { p_str(payload, "id") } else { p_str(payload, "accountId") };
    let account = crate::accounts::env_account_named(conn, &id, flag, "Cuenta")?;
    let requested = p_str(payload, "ownerId");
    let rec = crate::users::find_by_id(conn, &requested)?.filter(|r| r.activo);
    let Some(rec) = rec else {
        return Err(AppError::bad("Selecciona un usuario activo"));
    };
    let pub_user = to_public(&rec);
    let owner_id = pub_user.id.clone();
    let owner_name = if !pub_user.nombre.is_empty() { pub_user.nombre.clone() } else { pub_user.usuario.clone() };
    set_portfolio(conn, &id, &[(owner_id.clone(), owner_name.clone())], actor)?;
    Ok(json!({
        "ok": true,
        "account": {
            "id": crate::accounts::map_str(&account, "id"),
            "nombre": crate::accounts::map_str(&account, "nombre"),
            "owner": owner_name,
            "ownerId": owner_id
        }
    }))
}
