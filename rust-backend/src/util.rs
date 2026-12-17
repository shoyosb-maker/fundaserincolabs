use chrono::{SecondsFormat, Utc};
use rand::Rng;
use rusqlite::Connection;
use serde_json::Value;

pub fn value_string(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => String::new(),
    }
}

pub fn p_str(payload: &Value, key: &str) -> String {
    value_string(payload.get(key))
}

pub fn p_has(payload: &Value, key: &str) -> bool {
    payload.get(key).is_some()
}

pub fn text(value: &str, max: usize) -> String {
    let trimmed = value.trim();
    if max > 0 && trimmed.chars().count() > max {
        trimmed.chars().take(max).collect()
    } else {
        trimmed.to_string()
    }
}

pub fn text_value(value: Option<&Value>, max: usize) -> String {
    text(&value_string(value), max)
}

pub fn num_value(value: Option<&Value>) -> f64 {
    match value {
        None | Some(Value::Null) => 0.0,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::Bool(b)) => if *b { 1.0 } else { 0.0 },
        Some(Value::String(s)) => s.trim().parse::<f64>().ok().filter(|n| n.is_finite()).unwrap_or(0.0),
        _ => 0.0,
    }
}

pub fn round2(value: f64) -> f64 {
    let out = (value * 100.0).round() / 100.0;
    if out == 0.0 { 0.0 } else { out }
}

pub fn base36(mut value: u128) -> String {
    if value == 0 {
        return "0".to_string();
    }
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = Vec::new();
    while value > 0 {
        out.push(DIGITS[(value % 36) as usize] as char);
        value /= 36;
    }
    out.iter().rev().collect()
}

pub fn assignment_id() -> String {
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let suffix: u32 = rand::thread_rng().gen_range(0..1_679_616);
    let tail = base36(suffix as u128);
    let tail: String = tail.chars().take(4).collect();
    format!("ASG-{}{}", base36(millis).to_uppercase(), tail.to_uppercase())
}

pub fn strip_accents(input: &str) -> String {
    input
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' | 'ã' | 'å' => 'a',
            'Á' | 'À' | 'Ä' | 'Â' | 'Ã' | 'Å' => 'A',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'É' | 'È' | 'Ë' | 'Ê' => 'E',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'Í' | 'Ì' | 'Ï' | 'Î' => 'I',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
            'Ó' | 'Ò' | 'Ö' | 'Ô' | 'Õ' => 'O',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'Ú' | 'Ù' | 'Ü' | 'Û' => 'U',
            'ñ' => 'n',
            'Ñ' => 'N',
            'ç' => 'c',
            'Ç' => 'C',
            other => other,
        })
        .collect()
}

pub fn norm_key(input: &str) -> String {
    strip_accents(&input.to_lowercase())
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_string()
}

pub fn next_id(conn: &Connection, table: &str, prefix: &str, start_at: i64) -> rusqlite::Result<String> {
    let sql = format!("SELECT id FROM {table}");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    let mut max = start_at - 1;
    for row in rows.flatten() {
        let digits: String = row.chars().rev().take_while(|c| c.is_ascii_digit()).collect::<String>().chars().rev().collect();
        if let Ok(n) = digits.parse::<i64>() {
            if n > max {
                max = n;
            }
        }
    }
    Ok(format!("{prefix}-{}", max + 1))
}

pub fn now_plus_days_iso(days: i64) -> String {
    (Utc::now() + chrono::Duration::days(days)).to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round2_normalizes_negative_zero() {
        let empty_sum: f64 = std::iter::empty::<f64>().sum();
        assert_eq!(round2(empty_sum).to_bits(), 0.0f64.to_bits());
        assert_eq!(round2(-0.0).to_bits(), 0.0f64.to_bits());
    }
}

