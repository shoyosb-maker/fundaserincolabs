use std::collections::HashMap;

use rusqlite::Connection;

use crate::settings::raw_settings;

const PRIVACIDAD: &str = include_str!("legal/privacidad.html");
const ELIMINACION: &str = include_str!("legal/eliminacion.html");
const CORREO_DEFECTO: &str = "shoyosb@gmail.com";
const TOKEN: &str = "@@CORREO@@";

fn escapar(texto: &str) -> String {
    let mut out = String::with_capacity(texto.len());
    for c in texto.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
    }
    out
}

fn correo_valido(correo: &str) -> bool {
    let mut partes = correo.split('@');
    let Some(izquierda) = partes.next() else { return false };
    let Some(derecha) = partes.next() else { return false };
    if partes.next().is_some() || izquierda.is_empty() || derecha.is_empty() {
        return false;
    }
    if correo.chars().any(char::is_whitespace) {
        return false;
    }
    let chars: Vec<char> = derecha.chars().collect();
    chars.len() >= 3 && chars.iter().enumerate().any(|(i, c)| *c == '.' && i > 0 && i + 1 < chars.len())
}

pub fn correo_contacto(raw: &HashMap<String, String>) -> String {
    let elegido = raw
        .get("email_from")
        .filter(|v| !v.is_empty())
        .or_else(|| raw.get("owner_email").filter(|v| !v.is_empty()))
        .map(String::as_str)
        .unwrap_or("");
    let correo = elegido.trim();
    if correo_valido(correo) { correo.to_string() } else { CORREO_DEFECTO.to_string() }
}

fn renderizar(plantilla: &str, conn: &Connection) -> String {
    let raw = raw_settings(conn);
    let correo = escapar(&correo_contacto(&raw));
    plantilla.replace(TOKEN, &correo)
}

pub fn privacidad(conn: &Connection) -> String {
    renderizar(PRIVACIDAD, conn)
}

pub fn eliminacion(conn: &Connection) -> String {
    renderizar(ELIMINACION, conn)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(pares: &[(&str, &str)]) -> HashMap<String, String> {
        pares.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn correo_contacto_prioriza_email_from_y_valida_formato() {
        assert_eq!(correo_contacto(&raw(&[("email_from", "ventas@empresa.co"), ("owner_email", "dueno@empresa.co")])), "ventas@empresa.co");
        assert_eq!(correo_contacto(&raw(&[("email_from", "  "), ("owner_email", "dueno@empresa.co")])), CORREO_DEFECTO);
        assert_eq!(correo_contacto(&raw(&[("owner_email", " dueno@empresa.co ")])), "dueno@empresa.co");
        assert_eq!(correo_contacto(&raw(&[("email_from", "sin-arroba.test")])), CORREO_DEFECTO);
        assert_eq!(correo_contacto(&raw(&[("email_from", "a@b.c")])), "a@b.c");
        assert_eq!(correo_contacto(&raw(&[("email_from", "a@b")])), CORREO_DEFECTO);
        assert_eq!(correo_contacto(&raw(&[("email_from", "a@.b")])), CORREO_DEFECTO);
        assert_eq!(correo_contacto(&raw(&[("email_from", "a@b.")])), CORREO_DEFECTO);
        assert_eq!(correo_contacto(&raw(&[("email_from", "a@@b.co")])), CORREO_DEFECTO);
        assert_eq!(correo_contacto(&raw(&[("email_from", "a b@c.co")])), CORREO_DEFECTO);
    }

    #[test]
    fn plantillas_escapan_correo_y_conservan_marcadores() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO settings VALUES ('email_from', 'x\"<&@empresa.co');").unwrap();
        let html = privacidad(&conn);
        assert!(html.contains("x&quot;&lt;&amp;@empresa.co"));
        assert!(!html.contains(TOKEN));
        assert!(html.contains("Política de privacidad"));
        assert!(eliminacion(&conn).contains("Eliminación de datos"));
    }
}
