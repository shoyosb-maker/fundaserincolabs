use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Connection, OpenFlags};

pub struct Db {
    conn: Mutex<Connection>,
}

impl Db {
    pub fn open(path: &Path) -> Result<Self, rusqlite::Error> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE | OpenFlags::SQLITE_OPEN_URI,
        )?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
        )?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    pub fn with_conn<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> rusqlite::Result<T> {
        let guard = self.conn.lock().expect("base de datos bloqueada");
        f(&guard)
    }

    pub fn with_conn_app<T>(&self, f: impl FnOnce(&Connection) -> crate::error::AppResult<T>) -> crate::error::AppResult<T> {
        let guard = self.conn.lock().map_err(|_| crate::error::AppError::internal("Base de datos bloqueada"))?;
        f(&guard)
    }
}
