use std::env;
use std::path::{Path, PathBuf};

use rand::RngCore;

#[derive(Clone, Debug)]
pub struct Config {
    pub host: String,
    pub port: u16,
    pub db_path: PathBuf,
    pub files_dir: PathBuf,
    pub root_dir: PathBuf,
    pub auth_secret: String,
    pub auth_ttl_hours: i64,
    pub serve_static: bool,
}

impl Config {
    pub fn from_env() -> Self {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let root_dir = env::var("CRM_ROOT")
            .map(PathBuf::from)
            .unwrap_or_else(|_| manifest_dir.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from(".")));

        let db_path = env::var("DB_PATH")
            .map(PathBuf::from)
            .unwrap_or_else(|_| root_dir.join("server").join("data").join("crm.db"));
        let files_dir = env::var("FILES_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| db_path.parent().map(|p| p.join("files")).unwrap_or_else(|| PathBuf::from("files")));
        let auth_secret = env::var("AUTH_SECRET").unwrap_or_else(|_| {
            let mut bytes = [0u8; 32];
            rand::thread_rng().fill_bytes(&mut bytes);
            bytes.iter().map(|b| format!("{b:02x}")).collect()
        });
        let ttl_raw = env::var("AUTH_TTL_HOURS").ok().and_then(|v| v.trim().parse::<f64>().ok());
        let auth_ttl_hours = match ttl_raw {
            Some(v) if v.is_finite() && v != 0.0 => v.max(1.0).trunc() as i64,
            _ => 12,
        };

        Self {
            host: env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_string()),
            port: env::var("PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(8790),
            db_path,
            files_dir,
            root_dir,
            auth_secret,
            auth_ttl_hours,
            serve_static: env::var("SERVE_STATIC").map(|v| v == "1").unwrap_or(false),
        }
    }

    pub fn index_file(&self) -> PathBuf {
        self.root_dir.join("index.html")
    }
}
