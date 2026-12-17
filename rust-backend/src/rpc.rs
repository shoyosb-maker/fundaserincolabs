use rusqlite::Connection;
use serde_json::Value;

use crate::accounts;
use crate::api;
use crate::error::{AppError, AppResult};
use crate::portfolio;
use crate::settings::{env_flag, raw_settings};
use crate::state::AppState;
use crate::users::{PublicUser, can_access_all, can_access_any, has_perm};

pub const IMPLEMENTED: [&str; 14] = [
    "bootstrap",
    "accountsList",
    "assignableUsers",
    "accountDetail",
    "clientsRepo",
    "clientAssign",
    "clientGestion",
    "clientsHistory",
    "createAccount",
    "updateAccount",
    "deleteAccount",
    "updateAccountOwner",
    "saveAccountAddress",
    "deleteAccountAddress",
];

pub fn is_implemented(method: &str) -> bool {
    IMPLEMENTED.contains(&method)
}

pub fn allowed(user: &PublicUser, method: &str) -> bool {
    match method {
        "bootstrap" | "accountsList" => true,
        "assignableUsers" => can_access_any(user, &["account", "analytics", "clients"]),
        "accountDetail" => has_perm(user, "account"),
        "clientsRepo" => has_perm(user, "clients"),
        "clientAssign" => can_access_all(user, &["clients", "assign"]),
        "clientGestion" => can_access_all(user, &["clients", "edit"]),
        "clientsHistory" => has_perm(user, "clients"),
        "createAccount" => can_access_all(user, &["account", "edit"]),
        "updateAccount" => can_access_all(user, &["clients", "edit"]),
        "deleteAccount" => can_access_all(user, &["clients", "delete"]),
        "updateAccountOwner" => can_access_all(user, &["account", "assign"]),
        "saveAccountAddress" => can_access_all(user, &["account", "edit"]),
        "deleteAccountAddress" => can_access_all(user, &["account", "delete"]),
        _ => false,
    }
}

fn flag_of(conn: &Connection) -> i64 {
    env_flag(&raw_settings(conn))
}

pub fn dispatch(state: &AppState, method: &str, payload: &Value, user: &PublicUser) -> AppResult<Value> {
    if method == "bootstrap" {
        return Ok(api::bootstrap(state, user));
    }
    state.db.with_conn_app(|conn| {
        let flag = flag_of(conn);
        let actor = Some(user);
        match method {
            "accountsList" => accounts::accounts_list(conn, actor, flag),
            "assignableUsers" => portfolio::assignable_users_json(conn),
            "accountDetail" => accounts::account_detail(conn, payload, actor, flag),
            "clientsRepo" => accounts::clients_repo(conn, actor, flag),
            "clientAssign" => portfolio::client_assign(conn, payload, actor, flag),
            "clientGestion" => portfolio::client_gestion(conn, payload, actor, flag),
            "clientsHistory" => portfolio::clients_history(conn, payload),
            "createAccount" => accounts::create_account(conn, payload, actor, flag),
            "updateAccount" => accounts::update_account(conn, payload, actor, flag),
            "deleteAccount" => accounts::delete_account(conn, payload, actor, flag),
            "updateAccountOwner" => portfolio::update_account_owner(conn, payload, actor, flag),
            "saveAccountAddress" => accounts::save_account_address(conn, payload, actor, flag),
            "deleteAccountAddress" => accounts::delete_account_address(conn, payload, actor, flag),
            _ => Err(AppError::bad(format!("Método no disponible: {method}"))),
        }
    })
}
