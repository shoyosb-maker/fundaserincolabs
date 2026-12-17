use rusqlite::Connection;

use crate::settings::now_iso;
use crate::users::PublicUser;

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

pub fn log_audit(conn: &Connection, actor: Option<&PublicUser>, accion: &str, entidad: &str, entidad_id: &str, detalle: &str) {
    let actor_id = actor.map(|u| u.id.as_str()).unwrap_or("");
    let result = conn.execute(
        "INSERT INTO audit_log (actor_id, actor, accion, entidad, entidad_id, detalle, ts) VALUES (?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![actor_id, actor_label(actor), accion, entidad, entidad_id, detalle, now_iso()],
    );
    if let Err(err) = result {
        eprintln!("auditoria: no se pudo registrar: {err}");
    }
}
