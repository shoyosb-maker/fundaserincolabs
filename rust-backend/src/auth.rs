use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hmac::{Hmac, Mac};
use rand::RngCore;
use scrypt::{Params as ScryptParams, scrypt};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use subtle::ConstantTimeEq;

pub const COOKIE_NAME: &str = "lg_session";
const MAX_ATTEMPTS: usize = 8;
const ATTEMPT_WINDOW_MS: i64 = 5 * 60 * 1000;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claim {
    pub u: String,
    pub exp: i64,
}

struct AttemptSlot {
    count: usize,
    reset: i64,
}

pub struct Auth {
    secret: Vec<u8>,
    pub ttl_hours: i64,
    attempts: Mutex<HashMap<String, AttemptSlot>>,
}

impl Auth {
    pub fn new(secret: &str, ttl_hours: i64) -> Self {
        Self {
            secret: secret.as_bytes().to_vec(),
            ttl_hours,
            attempts: Mutex::new(HashMap::new()),
        }
    }

    fn sign(&self, payload: &str) -> String {
        let mut mac = HmacSha256::new_from_slice(&self.secret).expect("clave HMAC válida");
        mac.update(payload.as_bytes());
        URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
    }

    pub fn issue_token(&self, user_id: &str) -> String {
        let now = now_ms();
        let claim = Claim {
            u: user_id.to_string(),
            exp: now + self.ttl_hours * 3600 * 1000,
        };
        let payload = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&claim).expect("claim serializable"));
        let signature = self.sign(&payload);
        format!("{payload}.{signature}")
    }

    pub fn verify_token(&self, token: &str) -> Option<Claim> {
        let mut parts = token.split('.');
        let payload = parts.next()?;
        let signature = parts.next()?;
        if parts.next().is_some() || payload.is_empty() || signature.is_empty() {
            return None;
        }
        let expected = self.sign(payload);
        if expected.as_bytes().ct_eq(signature.as_bytes()).unwrap_u8() != 1 {
            return None;
        }
        let decoded = URL_SAFE_NO_PAD.decode(payload).ok()?;
        let claim: Claim = serde_json::from_slice(&decoded).ok()?;
        if claim.u.is_empty() || claim.exp < now_ms() {
            return None;
        }
        Some(claim)
    }

    pub fn rate_limited(&self, ip: &str) -> bool {
        let key = if ip.is_empty() { "desconocido" } else { ip }.to_string();
        let now = now_ms();
        let mut map = self.attempts.lock().expect("intentos bloqueados");
        match map.get_mut(&key) {
            Some(slot) if slot.reset >= now => {
                slot.count += 1;
                slot.count > MAX_ATTEMPTS
            }
            _ => {
                map.insert(key, AttemptSlot { count: 1, reset: now + ATTEMPT_WINDOW_MS });
                false
            }
        }
    }

    pub fn reset_attempts(&self, ip: &str) {
        let key = if ip.is_empty() { "desconocido" } else { ip };
        self.attempts.lock().expect("intentos bloqueados").remove(key);
    }
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn verify_password(stored: &str, password: &str) -> bool {
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 3 || parts[0] != "s1" {
        return false;
    }
    let salt = match URL_SAFE_NO_PAD.decode(parts[1]) {
        Ok(v) => v,
        Err(_) => return false,
    };
    let expected = match URL_SAFE_NO_PAD.decode(parts[2]) {
        Ok(v) => v,
        Err(_) => return false,
    };
    let params = match ScryptParams::new(14, 8, 1, expected.len()) {
        Ok(p) => p,
        Err(_) => return false,
    };
    let mut actual = vec![0u8; expected.len()];
    if scrypt(password.as_bytes(), &salt, &params, &mut actual).is_err() {
        return false;
    }
    actual.len() == expected.len() && bool::from(actual.ct_eq(&expected))
}

pub fn hash_password(password: &str) -> String {
    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let mut out = vec![0u8; 64];
    let params = ScryptParams::new(14, 8, 1, 64).expect("parámetros scrypt");
    scrypt(password.as_bytes(), &salt, &params, &mut out).expect("scrypt");
    format!("s1${}${}", URL_SAFE_NO_PAD.encode(salt), URL_SAFE_NO_PAD.encode(out))
}

pub fn session_cookie(is_https: bool, token: &str, max_age_seconds: i64) -> String {
    let mut value = format!(
        "{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age_seconds}"
    );
    if is_https {
        value.push_str("; Secure");
    }
    value
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_roundtrip_and_tamper() {
        let auth = Auth::new("secreto-de-prueba", 12);
        let token = auth.issue_token("USR-1");
        let claim = auth.verify_token(&token).expect("token válido");
        assert_eq!(claim.u, "USR-1");
        assert!(claim.exp > now_ms());
        assert!(auth.verify_token(&format!("{token}x")).is_none());
    }

    #[test]
    fn password_hash_roundtrip_and_wrong_password() {
        let hash = hash_password("Clave123!");
        assert!(hash.starts_with("s1$"));
        assert!(verify_password(&hash, "Clave123!"));
        assert!(!verify_password(&hash, "otra"));
        assert!(!verify_password("basura", "Clave123!"));
    }
}
