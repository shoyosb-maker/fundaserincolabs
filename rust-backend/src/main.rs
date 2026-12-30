#![recursion_limit = "512"]

mod accounts;
mod activity_log;
mod admin_ops;
mod agenda;
mod ai_async;
mod ai_core;
mod ai_extra;
mod ai_ops;
mod ai_tools;
mod analytics;
mod api;
mod attachments;
mod audit;
mod chats;
mod auth;
mod config;
mod content;
mod db;
mod demos;
mod email;
mod error;
mod legal;
mod login_log;
mod meta_ads;
mod meta_ops;
mod password_reset;
mod pipeline;
mod portfolio;
mod quotes;
mod reports;
mod rpc;
mod settings;
mod smtp;
mod state;
mod states;
mod user_admin;
mod users;
mod util;
mod webhooks;

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE, COOKIE, SET_COOKIE, USER_AGENT, X_CONTENT_TYPE_OPTIONS};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri};
use axum::response::Response;
use axum::routing::{any, get, post};
use serde_json::{Value, json};
use tower_http::compression::CompressionLayer;

use crate::api::{VERSION, health};
use crate::auth::{COOKIE_NAME, session_cookie};
use crate::config::Config;
use crate::db::Db;
use crate::state::AppState;
use crate::users::{AuthOutcome, PublicUser, UserRecord, acceso_vencido, authenticate, find_by_id, has_perm, to_public, touch_last_access};

pub(crate) fn json_response(status: StatusCode, body: Value) -> Response {
    let bytes = serde_json::to_vec(&body).unwrap_or_else(|_| b"{\"error\":\"Error interno\"}".to_vec());
    let mut res = Response::new(Body::from(bytes));
    *res.status_mut() = status;
    let headers = res.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json; charset=utf-8"));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    res
}

fn json_with_cookie(status: StatusCode, body: Value, cookie: String) -> Response {
    let mut res = json_response(status, body);
    if let Ok(value) = HeaderValue::from_str(&cookie) {
        res.headers_mut().insert(SET_COOKIE, value);
    }
    res
}

fn parse_cookies(header: Option<&str>) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for pair in header.unwrap_or("").split(';') {
        let Some((key, value)) = pair.split_once('=') else { continue };
        out.insert(key.trim().to_string(), value.trim().to_string());
    }
    out
}

fn is_https(headers: &HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|v| v.trim().eq_ignore_ascii_case("https"))
        .unwrap_or(false)
}

fn client_ip(headers: &HeaderMap, addr: &SocketAddr) -> String {
    if let Some(v) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(first) = v.split(',').next().map(str::trim).filter(|s| !s.is_empty()) {
            return first.to_string();
        }
    }
    addr.ip().to_string()
}

fn session_from(state: &AppState, headers: &HeaderMap) -> Option<PublicUser> {
    let cookie = headers.get(COOKIE).and_then(|v| v.to_str().ok());
    let token = parse_cookies(cookie).get(COOKIE_NAME).cloned()?;
    let claim = state.auth.verify_token(&token)?;
    let row = state.db.with_conn(|conn| find_by_id(conn, &claim.u)).ok()??;
    if !row.activo || acceso_vencido(&row) {
        return None;
    }
    Some(to_public(&row))
}

async fn health_handler(State(state): State<AppState>) -> Response {
    json_response(StatusCode::OK, health(&state))
}

async fn session_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    match session_from(&state, &headers) {
        Some(user) => json_response(StatusCode::OK, json!({ "authenticated": true, "user": user })),
        None => json_response(StatusCode::OK, json!({ "authenticated": false })),
    }
}

fn record_login_attempt(state: &AppState, user: Option<&UserRecord>, usuario: &str, ok: bool, motivo: &str, ip: &str, user_agent: &str) {
    let (user_id, nombre, rol, cuenta) = match user {
        Some(row) => (row.id.as_str(), row.nombre.as_str(), row.rol.as_str(), row.usuario.as_str()),
        None => ("", "", "", usuario),
    };
    let attempt = login_log::Attempt { user_id, usuario: cuenta, nombre, rol, ok, motivo, ip, user_agent };
    if let Err(err) = state.db.with_conn(|conn| login_log::record(conn, &attempt)) {
        eprintln!("login_log: no se pudo registrar el intento: {err}");
    }
}

async fn login_handler(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let ip = client_ip(&headers, &addr);
    let user_agent = headers.get(USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if state.auth.rate_limited(&ip) {
        record_login_attempt(&state, None, "", false, "bloqueado", &ip, &user_agent);
        return json_response(StatusCode::TOO_MANY_REQUESTS, json!({ "error": "Demasiados intentos. Espera 5 minutos." }));
    }
    if body.len() > 8192 {
        return json_response(StatusCode::PAYLOAD_TOO_LARGE, json!({ "error": "Solicitud demasiado grande" }));
    }
    let raw = String::from_utf8_lossy(&body);
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(&raw);
    let payload: Value = if raw.trim().is_empty() {
        json!({})
    } else {
        match serde_json::from_str(raw) {
            Ok(v) => v,
            Err(_) => return json_response(StatusCode::BAD_REQUEST, json!({ "error": "JSON inválido" })),
        }
    };
    let usuario = payload
        .get("usuario")
        .or_else(|| payload.get("user"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let password = payload.get("password").and_then(Value::as_str).unwrap_or("").to_string();

    let outcome = match state.db.with_conn(|conn| authenticate(conn, &usuario, &password)) {
        Ok(v) => v,
        Err(err) => return json_response(StatusCode::INTERNAL_SERVER_ERROR, json!({ "error": err.to_string() })),
    };
    match outcome {
        AuthOutcome::Expired { message, user } => {
            record_login_attempt(&state, user.as_ref(), &usuario, false, "vencido", &ip, &user_agent);
            json_response(StatusCode::UNAUTHORIZED, json!({ "error": message, "vencido": true }))
        }
        AuthOutcome::Invalid { motivo, user } => {
            record_login_attempt(&state, user.as_ref(), &usuario, false, motivo, &ip, &user_agent);
            json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Usuario o contraseña incorrectos" }))
        }
        AuthOutcome::Success(row) => {
            state.auth.reset_attempts(&ip);
            let _ = state.db.with_conn(|conn| touch_last_access(conn, &row.id));
            record_login_attempt(&state, Some(&row), &usuario, true, "", &ip, &user_agent);
            let token = state.auth.issue_token(&row.id);
            let max_age = state.auth.ttl_hours * 3600;
            let cookie = session_cookie(is_https(&headers), &token, max_age);
            let user = to_public(&row);
            json_with_cookie(StatusCode::OK, json!({ "ok": true, "user": user }), cookie)
        }
    }
}

async fn logout_handler(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    let ip = client_ip(&headers, &addr);
    let ua = headers.get(USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if let Some(user) = session_from(&state, &headers) {
        let _ = state.db.with_conn(|conn| -> rusqlite::Result<()> {
            activity_log::record_logout(conn, &user, &ip, &ua);
            Ok(())
        });
    }
    let cookie = session_cookie(is_https(&headers), "", 0);
    json_with_cookie(StatusCode::OK, json!({ "ok": true }), cookie)
}

fn record_activity_denied(state: &AppState, user: &PublicUser, method: &str, reason: &str, ip: &str, ua: &str) {
    let _ = state.db.with_conn(|conn| -> rusqlite::Result<()> {
        activity_log::record_denied(conn, user, method, reason, ip, ua);
        Ok(())
    });
}

async fn rpc_handler(
    State(state): State<AppState>,
    Path(method): Path<String>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(user) = session_from(&state, &headers) else {
        return json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Sesión expirada. Vuelve a iniciar sesión." }));
    };
    let ip = client_ip(&headers, &addr);
    let ua = headers.get(USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if !rpc::is_implemented(&method) {
        return json_response(StatusCode::NOT_FOUND, json!({ "error": format!("Método no disponible: {method}") }));
    }
    if rpc::is_super_method(&method) && !user.is_super {
        record_activity_denied(&state, &user, &method, "Solo super usuario", &ip, &ua);
        return json_response(StatusCode::FORBIDDEN, json!({ "error": "Solo el super usuario puede administrar usuarios" }));
    }
    if !rpc::allowed(&user, &method) {
        record_activity_denied(&state, &user, &method, "Sin permiso para esta acción", &ip, &ua);
        return json_response(StatusCode::FORBIDDEN, json!({ "error": "No tienes permiso para esta acción" }));
    }
    let raw = String::from_utf8_lossy(&body);
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(&raw);
    let payload: Value = if raw.trim().is_empty() {
        json!({})
    } else {
        match serde_json::from_str(raw) {
            Ok(v) => v,
            Err(_) => return json_response(StatusCode::BAD_REQUEST, json!({ "error": "JSON inválido" })),
        }
    };
    match rpc::dispatch(&state, &method, &payload, &user, &ip, &ua).await {
        Ok(result) => json_response(StatusCode::OK, json!({ "result": result })),
        Err(err) => json_response(err.status, json!({ "error": err.message })),
    }
}

fn mime_for(path: &std::path::Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js") => "application/javascript; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("glb") => "model/gltf-binary",
        _ => "application/octet-stream",
    }
}

fn static_response(body: Vec<u8>, mime: &'static str, cache: &'static str) -> Response {
    let len = body.len();
    let mut res = Response::new(Body::from(body));
    *res.status_mut() = StatusCode::OK;
    let headers = res.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static(mime));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static(cache));
    headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert("content-length", HeaderValue::from_str(&len.to_string()).unwrap_or(HeaderValue::from_static("0")));
    res
}

async fn password_reset_request_handler(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if method != Method::POST {
        return json_response(StatusCode::METHOD_NOT_ALLOWED, json!({ "error": "Usa POST" }));
    }
    let ip = client_ip(&headers, &addr);
    if password_reset::reset_rate_limited(&ip) {
        return json_response(StatusCode::TOO_MANY_REQUESTS, json!({ "error": "Demasiadas solicitudes. Espera unos minutos." }));
    }
    let payload = match password_reset::parse_public_payload(&body) {
        Ok(v) => v,
        Err(err) => return json_response(err.status, json!({ "error": err.message })),
    };
    let result = state.db.with_conn_app(|conn| password_reset::request_password_reset(conn, &payload));
    match result {
        Ok((value, mail)) => {
            if let Some(opts) = mail {
                tokio::spawn(async move {
                    let _ = crate::smtp::send_mail(&opts).await;
                });
            }
            json_response(StatusCode::OK, json!({ "result": value }))
        }
        Err(err) => json_response(err.status, json!({ "error": err.message })),
    }
}

async fn password_reset_handler(
    State(state): State<AppState>,
    method: Method,
    body: Bytes,
) -> Response {
    if method != Method::POST {
        return json_response(StatusCode::METHOD_NOT_ALLOWED, json!({ "error": "Usa POST" }));
    }
    let payload = match password_reset::parse_public_payload(&body) {
        Ok(v) => v,
        Err(err) => return json_response(err.status, json!({ "error": err.message })),
    };
    match state.db.with_conn_app(|conn| password_reset::reset_password(conn, &payload)) {
        Ok(value) => json_response(StatusCode::OK, json!({ "result": value })),
        Err(err) => json_response(err.status, json!({ "error": err.message })),
    }
}

async fn webhook_meta_handler(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if method == Method::GET {
        let mode = query_value(&uri, "hub.mode").unwrap_or_default();
        let given = query_value(&uri, "hub.verify_token").unwrap_or_default();
        let challenge = query_value(&uri, "hub.challenge").unwrap_or_default();
        return match state.db.with_conn_app(|conn| webhooks::webhook_verify(conn, &mode, &given, &challenge)) {
            Ok(result) => {
                let mut res = Response::new(Body::from(result.text));
                *res.status_mut() = result.status;
                let h = res.headers_mut();
                h.insert(CONTENT_TYPE, HeaderValue::from_static("text/plain; charset=utf-8"));
                h.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
                h.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
                res
            }
            Err(err) => json_response(err.status, json!({ "error": err.message })),
        };
    }
    if method == Method::POST {
        let raw = String::from_utf8_lossy(&body).into_owned();
        let signature = headers.get("x-hub-signature-256").and_then(|v| v.to_str().ok());
        let ip = client_ip(&headers, &addr);
        return match state.db.with_conn_app(|conn| webhooks::webhook_receive(conn, &raw, signature, &ip)) {
            Ok(result) => {
                if result.status == StatusCode::OK {
                    if let Ok(data) = serde_json::from_str::<Value>(&raw) {
                        let task_state = state.clone();
                        tokio::spawn(async move {
                            ai_async::process_webhook(task_state, data).await;
                        });
                    }
                }
                if !result.pending_leads.is_empty() {
                    let task_state = state.clone();
                    let pending = result.pending_leads;
                    tokio::spawn(async move {
                        meta_ads::enrich_async(task_state, pending).await;
                    });
                    return json_response(result.status, result.body);
                }
                json_response(result.status, result.body)
            }
            Err(err) => json_response(err.status, json!({ "error": err.message })),
        };
    }
    json_response(StatusCode::METHOD_NOT_ALLOWED, json!({ "error": "Método no permitido" }))
}

async fn demos_handler(State(state): State<AppState>, req: axum::extract::Request) -> Response {
    let (parts, body) = req.into_parts();
    let Some(user) = session_from(&state, &parts.headers) else {
        return json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Sesión expirada. Vuelve a iniciar sesión." }));
    };
    demos::handle(&state, &user, &parts.method, &parts.uri, &parts.headers, body).await
}

fn public_html_response(body: String, cache: &'static str) -> Response {
    static_response(body.into_bytes(), "text/html; charset=utf-8", cache)
}

async fn legal_handler(State(state): State<AppState>, method: Method, uri: Uri, headers: HeaderMap) -> Response {
    if method != Method::GET {
        if session_from(&state, &headers).is_none() {
            return json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Sesión expirada. Vuelve a iniciar sesión." }));
        }
        return json_response(StatusCode::NOT_FOUND, json!({ "error": "Ruta no encontrada" }));
    }
    let es_privacidad = uri.path() == "/api/privacidad";
    let html = state.db.with_conn(|conn| {
        Ok(if es_privacidad { legal::privacidad(conn) } else { legal::eliminacion(conn) })
    });
    match html {
        Ok(body) => public_html_response(body, "public, max-age=3600"),
        Err(err) => json_response(StatusCode::INTERNAL_SERVER_ERROR, json!({ "error": err.to_string() })),
    }
}

async fn guia_handler(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Response {
    if method != Method::GET {
        if session_from(&state, &headers).is_none() {
            return json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Sesión expirada. Vuelve a iniciar sesión." }));
        }
        return json_response(StatusCode::NOT_FOUND, json!({ "error": "Ruta no encontrada" }));
    }
    let file = state.config.root_dir.join("server").join("guia-publicacion.html");
    match tokio::fs::read(&file).await {
        Ok(bytes) => static_response(bytes, "text/html; charset=utf-8", "no-cache"),
        Err(_) => json_response(StatusCode::NOT_FOUND, json!({ "error": "Guía no encontrada" })),
    }
}

async fn avatar_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    let Some(user) = session_from(&state, &headers) else {
        return json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Sesión expirada. Vuelve a iniciar sesión." }));
    };
    let id_valido = !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if method != Method::GET || !id_valido {
        return json_response(StatusCode::NOT_FOUND, json!({ "error": "Ruta no encontrada" }));
    }
    let target = match state.db.with_conn(|conn| Ok(find_by_id(conn, &id)?)) {
        Ok(Some(row)) => row,
        Ok(None) => return json_response(StatusCode::NOT_FOUND, json!({ "error": "Foto de perfil no encontrada" })),
        Err(err) => return json_response(StatusCode::INTERNAL_SERVER_ERROR, json!({ "error": err.to_string() })),
    };
    if !target.activo && !user.is_super {
        return json_response(StatusCode::NOT_FOUND, json!({ "error": "Foto de perfil no encontrada" }));
    }
    let image = match state.db.with_conn_app(|conn| user_admin::get_avatar(conn, &id)) {
        Ok(Some(bytes)) => bytes,
        Ok(None) => return json_response(StatusCode::NOT_FOUND, json!({ "error": "Foto de perfil no encontrada" })),
        Err(err) => return json_response(err.status, json!({ "error": err.message })),
    };
    let len = image.len();
    let mut res = Response::new(Body::from(image));
    *res.status_mut() = StatusCode::OK;
    let h = res.headers_mut();
    h.insert(CONTENT_TYPE, HeaderValue::from_static("image/jpeg"));
    h.insert(CACHE_CONTROL, HeaderValue::from_static("private, max-age=300"));
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    h.insert("content-length", HeaderValue::from_str(&len.to_string()).unwrap_or(HeaderValue::from_static("0")));
    res
}

fn query_value(uri: &Uri, key: &str) -> Option<String> {
    let query = uri.query().unwrap_or("");
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (raw_key, raw_val) = pair.split_once('=').unwrap_or((pair, ""));
        let decode = |raw: &str| -> String {
            let plus = raw.replace('+', " ");
            let bytes = plus.as_bytes();
            let mut out = Vec::with_capacity(bytes.len());
            let mut i = 0;
            while i < bytes.len() {
                if bytes[i] == b'%' && i + 2 < bytes.len() {
                    let hex = |b: u8| -> Option<u8> {
                        match b {
                            b'0'..=b'9' => Some(b - b'0'),
                            b'a'..=b'f' => Some(b - b'a' + 10),
                            b'A'..=b'F' => Some(b - b'A' + 10),
                            _ => None,
                        }
                    };
                    if let (Some(hi), Some(lo)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                        out.push(hi * 16 + lo);
                        i += 3;
                        continue;
                    }
                }
                out.push(bytes[i]);
                i += 1;
            }
            String::from_utf8_lossy(&out).into_owned()
        };
        if decode(raw_key) == key {
            return Some(decode(raw_val));
        }
    }
    None
}

fn ascii_name(name: &str) -> String {
    let source = if name.is_empty() { "archivo" } else { name };
    let mut out = String::new();
    for unit in source.encode_utf16() {
        if (0x20..=0x7e).contains(&unit) && unit != b'"' as u16 && unit != b'\\' as u16 {
            out.push(char::from_u32(unit as u32).unwrap_or('_'));
        } else {
            out.push('_');
        }
    }
    out
}

async fn files_handler(State(state): State<AppState>, method: Method, uri: Uri, headers: HeaderMap) -> Response {
    let Some(user) = session_from(&state, &headers) else {
        return json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Sesión expirada. Vuelve a iniciar sesión." }));
    };
    if method != Method::GET {
        return json_response(StatusCode::NOT_FOUND, json!({ "error": "Ruta no encontrada" }));
    }
    let path = uri.path();
    let Some(rest) = path.strip_prefix("/api/files/") else {
        return json_response(StatusCode::NOT_FOUND, json!({ "error": "Ruta no encontrada" }));
    };
    let valido = !rest.is_empty() && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !valido {
        return json_response(StatusCode::NOT_FOUND, json!({ "error": "Archivo no encontrado" }));
    }
    let meta = match state.db.with_conn_app(|conn| attachments::file_meta(conn, &state.config.files_dir, rest)) {
        Ok(Some(meta)) => meta,
        Ok(None) => return json_response(StatusCode::NOT_FOUND, json!({ "error": "Archivo no encontrado" })),
        Err(err) => return json_response(err.status, json!({ "error": err.message })),
    };
    if meta.scope == "legal" && !has_perm(&user, "legal") {
        return json_response(StatusCode::FORBIDDEN, json!({ "error": "No tienes permiso para este documento" }));
    }
    let bytes = match tokio::fs::read(&meta.path).await {
        Ok(bytes) => bytes,
        Err(_) => return json_response(StatusCode::NOT_FOUND, json!({ "error": "Archivo no encontrado" })),
    };
    let legal_previsualizable = matches!(meta.ext.as_str(), "pdf" | "png" | "jpg" | "jpeg" | "webp" | "gif" | "txt" | "md" | "csv");
    let download = query_value(&uri, "download").as_deref() == Some("1")
        || (query_value(&uri, "inline").as_deref() != Some("1") && meta.kind == "vector")
        || (meta.scope == "legal" && !legal_previsualizable);
    let size = bytes.len();
    let mut res = Response::new(Body::from(bytes));
    *res.status_mut() = StatusCode::OK;
    let h = res.headers_mut();
    h.insert(CONTENT_TYPE, HeaderValue::from_str(&meta.mime).unwrap_or(HeaderValue::from_static("application/octet-stream")));
    h.insert(CACHE_CONTROL, HeaderValue::from_static("private, max-age=60"));
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    h.insert("content-length", HeaderValue::from_str(&size.to_string()).unwrap_or(HeaderValue::from_static("0")));
    let disposition = format!(
        "{}; filename=\"{}\"; filename*=UTF-8''{}",
        if download { "attachment" } else { "inline" },
        ascii_name(&meta.nombre),
        attachments::encode_uri_component(&meta.nombre)
    );
    if let Ok(value) = HeaderValue::from_str(&disposition) {
        h.insert("content-disposition", value);
    }
    if meta.ext == "svg" {
        h.insert("content-security-policy", HeaderValue::from_static("default-src 'none'; style-src 'unsafe-inline'; sandbox"));
    }
    res
}

fn media_mime(path: &std::path::Path) -> Option<&'static str> {
    let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "html" => Some("text/html; charset=utf-8"),
        "css" => Some("text/css; charset=utf-8"),
        "js" => Some("application/javascript; charset=utf-8"),
        "json" => Some("application/json; charset=utf-8"),
        "png" => Some("image/png"),
        "ico" => Some("image/x-icon"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "mp4" => Some("video/mp4"),
        "webm" => Some("video/webm"),
        "glb" => Some("model/gltf-binary"),
        _ => None,
    }
}

async fn media_handler(State(state): State<AppState>, method: Method, uri: Uri, headers: HeaderMap) -> Response {
    let path = uri.path();
    if method == Method::GET {
        if let Some(rest) = path.strip_prefix("/api/media/") {
            let valid_name = !rest.is_empty()
                && rest != "."
                && rest != ".."
                && rest.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
            if valid_name {
                let root = state.config.root_dir.join("server").join("media");
                let file = root.join(rest);
                let allowed = media_mime(&file);
                let exists = allowed.is_some() && file.starts_with(root.join(""));
                if !exists {
                    return json_response(StatusCode::NOT_FOUND, json!({ "error": "Archivo no encontrado" }));
                }
                if let Ok(bytes) = tokio::fs::read(&file).await {
                    let mime = allowed.unwrap_or("application/octet-stream");
                    let len = bytes.len();
                    let mut res = Response::new(Body::from(bytes));
                    *res.status_mut() = StatusCode::OK;
                    let h = res.headers_mut();
                    h.insert(CONTENT_TYPE, HeaderValue::from_static(mime));
                    h.insert(CACHE_CONTROL, HeaderValue::from_static("public, max-age=86400"));
                    h.insert("accept-ranges", HeaderValue::from_static("none"));
                    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
                    h.insert("content-length", HeaderValue::from_str(&len.to_string()).unwrap_or(HeaderValue::from_static("0")));
                    return res;
                }
                return json_response(StatusCode::NOT_FOUND, json!({ "error": "Archivo no encontrado" }));
            }
        }
    }
    if session_from(&state, &headers).is_none() {
        return json_response(StatusCode::UNAUTHORIZED, json!({ "error": "Sesión expirada. Vuelve a iniciar sesión." }));
    }
    json_response(StatusCode::NOT_FOUND, json!({ "error": "Ruta no encontrada" }))
}

async fn fallback(State(state): State<AppState>, method: Method, uri: Uri) -> Response {
    let path = uri.path();
    if method == Method::GET && state.config.serve_static {
        if path == "/" || path == "/index.html" {
            return match tokio::fs::read(state.config.index_file()).await {
                Ok(bytes) => static_response(bytes, "text/html; charset=utf-8", "no-store"),
                Err(_) => json_response(StatusCode::NOT_FOUND, json!({ "error": "index.html no encontrado" })),
            };
        }
        if let Some(rest) = path.strip_prefix("/assets/") {
            let safe = !rest.split('/').any(|p| p.is_empty() || p == "." || p == ".." || p.contains('\\'));
            if safe {
                let file = state.config.root_dir.join("assets").join(rest);
                if let Ok(bytes) = tokio::fs::read(&file).await {
                    return static_response(bytes, mime_for(&file), "public, max-age=3600");
                }
            }
            return json_response(StatusCode::NOT_FOUND, json!({ "error": "Archivo no encontrado" }));
        }
    }
    if let Some(rest) = path.strip_prefix("/api/rpc/") {
        let method_name = rest.trim_matches('/');
        return json_response(StatusCode::NOT_FOUND, json!({ "error": format!("Método no disponible: {method_name}") }));
    }
    json_response(StatusCode::NOT_FOUND, json!({ "error": "Ruta no encontrada" }))
}

#[tokio::main]
async fn main() {
    let config = Arc::new(Config::from_env());
    let _ = std::fs::create_dir_all(&config.files_dir);
    let db = Arc::new(Db::open(&config.db_path).expect("no se pudo abrir la base de datos"));
    let _ = db.with_conn(login_log::ensure_schema);
    let _ = db.with_conn(activity_log::ensure_schema);
    let _ = db.with_conn(attachments::ensure_schema);
    let _ = db.with_conn(accounts::ensure_comments_schema);
    {
        let root = config.root_dir.clone();
        let _ = db.with_conn(|conn| {
            content::seed_academia_library(conn, &root);
            Ok(())
        });
    }
    let auth = Arc::new(auth::Auth::new(&config.auth_secret, config.auth_ttl_hours));
    let state = AppState { config: config.clone(), db, auth, demos: Arc::new(demos::DemosState::new()) };

    let app = Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/session", get(session_handler))
        .route("/api/login", post(login_handler))
        .route("/api/logout", post(logout_handler))
        .route("/api/webhooks/meta", any(webhook_meta_handler))
        .route("/api/rpc/requestPasswordReset", any(password_reset_request_handler))
        .route("/api/rpc/resetPassword", any(password_reset_handler))
        .route("/api/rpc/{method}", post(rpc_handler))
        .route("/api/privacidad", any(legal_handler))
        .route("/api/eliminacion-de-datos", any(legal_handler))
        .route("/api/guia-publicacion", any(guia_handler))
        .route("/api/demos", any(demos_handler))
        .route("/api/demos/", any(demos_handler))
        .route("/api/demos/{*rest}", any(demos_handler))
        .route("/api/avatars/{id}", any(avatar_handler))
        .route("/api/files", any(files_handler))
        .route("/api/files/", any(files_handler))
        .route("/api/files/{*rest}", any(files_handler))
        .route("/api/media", any(media_handler))
        .route("/api/media/", any(media_handler))
        .route("/api/media/{*rest}", any(media_handler))
        .fallback(fallback)
        .layer(DefaultBodyLimit::max(20 * 1024 * 1024))
        .layer(CompressionLayer::new())
        .with_state(state);

    let addr = format!("{}:{}", config.host, config.port);
    let listener = tokio::net::TcpListener::bind(&addr).await.expect("no se pudo abrir el puerto");
    println!("API Fundaserinco Rust {VERSION} escuchando en http://{addr}");
    let _ = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await;
}
