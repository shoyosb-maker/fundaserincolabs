use std::time::UNIX_EPOCH;

use serde_json::{Map, Value, json};

use crate::settings::{
    bootstrap_settings, brand_seed, emails_sent_today, env_flag, now_iso, public_settings, raw_settings, today_iso,
};
use crate::state::AppState;
use crate::users::PublicUser;

pub const VERSION: &str = "1.0.0";

fn build_stamp(state: &AppState) -> String {
    state
        .config
        .index_file()
        .metadata()
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis().to_string())
        .unwrap_or_else(|| VERSION.to_string())
}

fn count(conn: &rusqlite::Connection, sql: &str, arg: Option<i64>) -> i64 {
    match arg {
        Some(flag) => conn.query_row(sql, [flag], |row| row.get::<_, i64>(0)).unwrap_or(0),
        None => conn.query_row(sql, [], |row| row.get::<_, i64>(0)).unwrap_or(0),
    }
}

pub fn health(state: &AppState) -> Value {
    let (accounts, quotes) = state
        .db
        .with_conn(|conn| {
            Ok((
                count(conn, "SELECT COUNT(*) FROM accounts", None),
                count(conn, "SELECT COUNT(*) FROM quotes", None),
            ))
        })
        .unwrap_or((0, 0));
    json!({
        "ok": true,
        "version": VERSION,
        "build": build_stamp(state),
        "time": now_iso(),
        "counts": { "accounts": accounts, "quotes": quotes }
    })
}

pub fn bootstrap(state: &AppState, user: &PublicUser) -> Value {
    let raw = state.db.with_conn(|conn| Ok(raw_settings(conn))).unwrap_or_default();
    let all_settings = state.db.with_conn(|conn| Ok(public_settings(conn))).unwrap_or_else(|_| json!({}));
    let settings = bootstrap_settings(user, &all_settings);
    let seed = brand_seed(&state.config.root_dir);

    let flag = env_flag(&raw);
    let dry_run = flag == 1;
    let (accounts, quotes, used) = state
        .db
        .with_conn(|conn| {
            Ok((
                count(conn, "SELECT COUNT(*) FROM accounts WHERE is_demo = ?", Some(flag)),
                count(conn, "SELECT COUNT(*) FROM quotes WHERE is_demo = ?", Some(flag)),
                emails_sent_today(conn),
            ))
        })
        .unwrap_or((0, 0, 0));

    let cap = all_settings.get("daily_cap").and_then(Value::as_f64).unwrap_or(80.0) as i64;
    let owner_email = settings.get("owner_email").cloned().unwrap_or_else(|| json!(user.email));
    let brand_name = all_settings.get("brand_name").cloned().unwrap_or_else(|| json!("Fundaserinco"));
    let brand_monogram = all_settings.get("brand_monogram").cloned().unwrap_or_else(|| json!("LG"));
    let brand_tagline = all_settings.get("brand_tagline").cloned().unwrap_or_else(|| json!("CRM"));

    let mut bootstrap_user = Map::new();
    bootstrap_user.insert("id".into(), json!(user.id));
    bootstrap_user.insert("usuario".into(), json!(user.usuario));
    bootstrap_user.insert("email".into(), owner_email);
    bootstrap_user.insert("nombre".into(), json!(if user.nombre.is_empty() { &user.usuario } else { &user.nombre }));
    bootstrap_user.insert("rol".into(), json!(user.rol_label));
    bootstrap_user.insert("rolKey".into(), json!(user.rol));
    bootstrap_user.insert("super".into(), json!(user.is_super));
    bootstrap_user.insert("invitado".into(), json!(user.invitado));
    bootstrap_user.insert("reunionId".into(), json!(user.reunion_id));
    bootstrap_user.insert("acceso_hasta".into(), json!(user.acceso_hasta));
    bootstrap_user.insert("permisos".into(), Value::Object(user.permisos.clone()));
    bootstrap_user.insert("debe_cambiar".into(), json!(user.debe_cambiar));
    bootstrap_user.insert("pass_provisional".into(), json!(user.temporal));
    bootstrap_user.insert("tema".into(), user.tema.clone());
    bootstrap_user.insert("avatar".into(), json!(user.avatar));

    json!({
        "ok": true,
        "user": Value::Object(bootstrap_user),
        "brand": {
            "name": brand_name,
            "monogram": brand_monogram,
            "tagline": brand_tagline,
            "version": VERSION
        },
        "stages": seed.get("stages").cloned().unwrap_or_else(|| json!([])),
        "flows": seed.get("flows").cloned().unwrap_or_else(|| json!([])),
        "channels": seed.get("channels").cloned().unwrap_or_else(|| json!([])),
        "settings": settings,
        "quota": {
            "limit": 100,
            "cap": cap,
            "used": used,
            "remaining": (cap - used).max(0),
            "date": today_iso(),
            "perMessage": 50,
            "dryRun": dry_run
        },
        "triggers": { "queue": 0, "sync": 0 },
        "counts": { "drafts": 0, "queue": 0, "openDeals": 0, "accounts": accounts, "chats": 0 },
        "server": { "accounts": accounts, "quotes": quotes, "version": VERSION }
    })
}
