use std::sync::Arc;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use chrono::Utc;
use rand::RngCore;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_rustls::TlsConnector;
use tokio_rustls::rustls::pki_types::ServerName;
use tokio_rustls::rustls::{ClientConfig, RootCertStore};

const SMTP_TIMEOUT: Duration = Duration::from_secs(25);

#[derive(Clone, Debug)]
pub struct Attachment {
    pub nombre: String,
    pub mime: String,
    pub base64: String,
}

pub struct SendOptions {
    pub host: String,
    pub port: u16,
    pub secure: Option<bool>,
    pub user: String,
    pub pass: String,
    pub from: String,
    pub from_name: String,
    pub to: String,
    pub cc: String,
    pub reply_to: String,
    pub subject: String,
    pub text: String,
    pub html: Option<String>,
    pub attachments: Vec<Attachment>,
}

pub struct SendResult {
    pub message_id: String,
    pub destinatarios: Vec<String>,
}

pub fn emails_of(list: &str) -> Vec<String> {
    list.split([',', ';'])
        .map(|part| part.trim().to_string())
        .filter(|part| !part.is_empty())
        .collect()
}

pub fn is_email(value: &str) -> bool {
    let value = value.trim();
    let forbidden = |c: char| c.is_whitespace() || matches!(c, '@' | '<' | '>' | '(' | ')' | '[' | ']' | '\\' | ',' | ';' | ':' | '"');
    let mut parts = value.split('@');
    let Some(local) = parts.next() else { return false };
    let Some(domain) = parts.next() else { return false };
    if parts.next().is_some() || local.is_empty() || domain.is_empty() {
        return false;
    }
    if local.chars().any(forbidden) || domain.chars().any(forbidden) {
        return false;
    }
    let Some(dot) = domain.rfind('.') else { return false };
    let host = &domain[..dot];
    let tld = &domain[dot + 1..];
    !host.is_empty() && tld.len() >= 2 && tld.chars().all(|c| c.is_ascii_alphabetic())
}

pub fn header_value(value: &str) -> String {
    let mut out = String::new();
    let mut pending_break = false;
    for ch in value.chars() {
        if ch == '\r' || ch == '\n' {
            if !pending_break {
                out.push(' ');
                pending_break = true;
            }
        } else {
            pending_break = false;
            out.push(ch);
        }
    }
    out.trim().to_string()
}

fn encode_word(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    if value.chars().all(|c| (0x20..=0x7E).contains(&(c as u32))) {
        return value.replace('\\', "\\\\").replace('"', "\\\"");
    }
    format!("=?UTF-8?B?{}?=", STANDARD.encode(value.as_bytes()))
}

pub fn qp_line(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut tokens: Vec<String> = Vec::new();
    for (i, &b) in bytes.iter().enumerate() {
        let next = bytes.get(i + 1).copied();
        if b == 13 {
            continue;
        }
        if b == 10 {
            tokens.push("\n".to_string());
        } else if b == 32 || b == 9 {
            let end_of_line = next.is_none() || next == Some(10) || next == Some(13);
            if end_of_line {
                tokens.push(format!("={:02X}", b));
            } else {
                tokens.push((b as char).to_string());
            }
        } else if (33..=126).contains(&b) && b != 61 {
            tokens.push((b as char).to_string());
        } else {
            tokens.push(format!("={:02X}", b));
        }
    }
    let mut out = String::new();
    let mut line_len = 0usize;
    for token in tokens {
        if token == "\n" {
            out.push_str("\r\n");
            line_len = 0;
            continue;
        }
        if line_len + token.len() > 75 {
            out.push_str("=\r\n");
            line_len = 0;
        }
        out.push_str(&token);
        line_len += token.len();
    }
    out
}

pub fn escape_html(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn text_to_html(value: &str) -> String {
    let replaced = value.replace("\r\n", "\n").replace('\r', "\n");
    let mut blocks: Vec<String> = Vec::new();
    let mut current = String::new();
    let lines: Vec<&str> = replaced.split('\n').collect();
    let mut i = 0usize;
    while i < lines.len() {
        let line = lines[i];
        if line.trim().is_empty() {
            if !current.is_empty() || !blocks.is_empty() || i > 0 {
                blocks.push(std::mem::take(&mut current));
            }
            while i < lines.len() && lines[i].trim().is_empty() {
                i += 1;
            }
            continue;
        }
        if !current.is_empty() {
            current.push('\n');
        }
        current.push_str(line);
        i += 1;
    }
    if !current.is_empty() {
        blocks.push(current);
    }
    if blocks.is_empty() {
        return "<p></p>".to_string();
    }
    blocks
        .into_iter()
        .map(|block| format!("<p style=\"margin:0 0 12px\">{}</p>", escape_html(&block).replace('\n', "<br>")))
        .collect::<Vec<_>>()
        .join("")
}

fn random_hex(bytes: usize) -> String {
    let mut data = vec![0u8; bytes];
    rand::thread_rng().fill_bytes(&mut data);
    data.iter().map(|b| format!("{b:02x}")).collect()
}

fn is_public_mailbox(domain: &str) -> bool {
    let lower = domain.to_lowercase();
    const PROVIDERS: [&str; 15] = [
        "gmail", "googlemail", "outlook", "hotmail", "live", "msn", "yahoo", "ymail", "icloud",
        "me", "aol", "proton", "protonmail", "gmx", "zoho",
    ];
    PROVIDERS.iter().any(|p| lower.starts_with(&format!("{p}.")))
}

fn base64_lines(base64: &str) -> String {
    let bytes = base64.as_bytes();
    let mut out = String::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let end = (i + 76).min(bytes.len());
        out.push_str(&base64[i..end]);
        if end - i == 76 {
            out.push_str("\r\n");
        }
        i = end;
    }
    out
}

pub struct BuiltMessage {
    pub message_id: String,
    pub headers: String,
    pub body: String,
}

pub fn build_message(o: &SendOptions) -> BuiltMessage {
    let from = header_value(&o.from);
    let raw_from_name = header_value(&o.from_name);
    let from_name = if !raw_from_name.is_empty() && !is_email(&raw_from_name) { raw_from_name } else { String::new() };
    let to: Vec<String> = emails_of(&o.to).iter().map(|v| header_value(v)).collect();
    let cc: Vec<String> = emails_of(&o.cc).iter().map(|v| header_value(v)).collect();
    let subject_raw = header_value(&o.subject);
    let subject = if subject_raw.is_empty() { "(sin asunto)".to_string() } else { subject_raw };
    let text = o.text.clone();
    let html = match &o.html {
        Some(value) => value.clone(),
        None => text_to_html(&text),
    };
    let domain: String = from
        .split('@')
        .nth(1)
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
        .collect();
    let message_id = if !domain.is_empty() && !is_public_mailbox(&domain) {
        format!("<{}@{}>", random_hex(12), domain)
    } else {
        String::new()
    };

    let mut head: Vec<String> = vec![
        format!("Date: {}", Utc::now().format("%a, %d %b %Y %H:%M:%S +0000")),
        format!("From: {}", if from_name.is_empty() { from.clone() } else { format!("{} <{}>", encode_word(&from_name), from) }),
        format!("To: {}", to.join(", ")),
    ];
    if !cc.is_empty() {
        head.push(format!("Cc: {}", cc.join(", ")));
    }
    if !o.reply_to.is_empty() {
        let reply = header_value(&o.reply_to);
        if !reply.is_empty() {
            head.push(format!("Reply-To: {reply}"));
        }
    }
    head.push(format!("Subject: {}", encode_word(&subject)));
    if !message_id.is_empty() {
        head.push(format!("Message-ID: {message_id}"));
    }
    head.push("MIME-Version: 1.0".to_string());
    head.push("X-Mailer: Fundaserinco CRM".to_string());

    let alt_boundary = format!("lg-alt-{}", random_hex(8));
    let mixed_boundary = format!("lg-mix-{}", random_hex(8));
    let alternative = [
        format!("--{alt_boundary}"),
        "Content-Type: text/plain; charset=UTF-8".to_string(),
        "Content-Transfer-Encoding: quoted-printable".to_string(),
        String::new(),
        qp_line(&text),
        format!("--{alt_boundary}"),
        "Content-Type: text/html; charset=UTF-8".to_string(),
        "Content-Transfer-Encoding: quoted-printable".to_string(),
        String::new(),
        qp_line(&html),
        format!("--{alt_boundary}--"),
    ]
    .join("\r\n");

    if o.attachments.is_empty() {
        head.push(format!("Content-Type: multipart/alternative; boundary=\"{alt_boundary}\""));
        return BuiltMessage { message_id, headers: head.join("\r\n"), body: alternative };
    }

    let parts: Vec<String> = o
        .attachments
        .iter()
        .enumerate()
        .map(|(i, a)| {
            let raw_name = if a.nombre.is_empty() { format!("adjunto-{}", i + 1) } else { a.nombre.clone() };
            let nombre = header_value(&raw_name);
            let mime = header_value(if a.mime.is_empty() { "application/octet-stream" } else { a.mime.as_str() });
            let safe_name = nombre.replace('"', "");
            [
                format!("--{mixed_boundary}"),
                format!("Content-Type: {mime}; name=\"{safe_name}\""),
                "Content-Transfer-Encoding: base64".to_string(),
                format!("Content-Disposition: attachment; filename=\"{safe_name}\""),
                String::new(),
                base64_lines(&a.base64),
            ]
            .join("\r\n")
        })
        .collect();

    head.push(format!("Content-Type: multipart/mixed; boundary=\"{mixed_boundary}\""));
    let body = [
        format!("--{mixed_boundary}"),
        format!("Content-Type: multipart/alternative; boundary=\"{alt_boundary}\""),
        String::new(),
        alternative,
        parts.join("\r\n"),
        format!("--{mixed_boundary}--"),
    ]
    .join("\r\n");
    BuiltMessage { message_id, headers: head.join("\r\n"), body }
}

fn dot_stuff(body: &str) -> String {
    let bytes = body.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len() + 16);
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'.' && (i == 0 || (i >= 2 && bytes[i - 2] == b'\r' && bytes[i - 1] == b'\n')) {
            out.push(b'.');
        }
        out.push(b);
    }
    String::from_utf8_lossy(&out).into_owned()
}

enum SmtpStream {
    Plain(TcpStream),
    Tls(tokio_rustls::client::TlsStream<TcpStream>),
}

impl SmtpStream {
    async fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            SmtpStream::Plain(stream) => stream.read(buf).await,
            SmtpStream::Tls(stream) => stream.read(buf).await,
        }
    }

    async fn write_all(&mut self, data: &[u8]) -> std::io::Result<()> {
        match self {
            SmtpStream::Plain(stream) => stream.write_all(data).await,
            SmtpStream::Tls(stream) => stream.write_all(data).await,
        }
    }

    async fn flush(&mut self) -> std::io::Result<()> {
        match self {
            SmtpStream::Plain(stream) => stream.flush().await,
            SmtpStream::Tls(stream) => stream.flush().await,
        }
    }

    fn into_plain(self) -> Option<TcpStream> {
        match self {
            SmtpStream::Plain(stream) => Some(stream),
            SmtpStream::Tls(_) => None,
        }
    }
}

struct SmtpResponse {
    code: u16,
    lines: Vec<String>,
    text: String,
}

fn describe(res: &SmtpResponse) -> String {
    let detalle = res
        .lines
        .iter()
        .map(|line| if line.len() > 4 { &line[4..] } else { "" })
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_string();
    let pista = match res.code {
        535 | 534 => " Revisa la contraseña de aplicación de Gmail (no sirve la contraseña normal).",
        550 | 553 => " El servidor rechazó el remitente o el destinatario.",
        _ => "",
    };
    format!("SMTP {}: {}{}", res.code, if detalle.is_empty() { "respuesta inesperada" } else { &detalle }, pista)
}

struct SmtpSession {
    stream: SmtpStream,
    buffer: Vec<u8>,
    lines: Vec<String>,
}

impl SmtpSession {
    fn new(stream: SmtpStream) -> Self {
        Self { stream, buffer: Vec::new(), lines: Vec::new() }
    }

    fn extract_lines(&mut self) {
        while let Some(pos) = self.buffer.iter().position(|b| *b == b'\n') {
            let mut line = self.buffer[..pos].to_vec();
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            self.lines.push(String::from_utf8_lossy(&line).into_owned());
            self.buffer.drain(..=pos);
        }
    }

    fn take_response(&mut self) -> Option<SmtpResponse> {
        let last = self.lines.last()?;
        let bytes = last.as_bytes();
        let complete = bytes.len() >= 3
            && bytes[0].is_ascii_digit()
            && bytes[1].is_ascii_digit()
            && bytes[2].is_ascii_digit()
            && (bytes.len() == 3 || bytes[3] == b' ');
        if !complete {
            return None;
        }
        let lines = std::mem::take(&mut self.lines);
        let code = lines[0][..3].parse::<u16>().unwrap_or(0);
        let text = lines.join("\n");
        Some(SmtpResponse { code, lines, text })
    }

    async fn read_response(&mut self) -> Result<SmtpResponse, String> {
        loop {
            self.extract_lines();
            if let Some(resp) = self.take_response() {
                return Ok(resp);
            }
            let mut buf = [0u8; 4096];
            let read = timeout(SMTP_TIMEOUT, self.stream.read(&mut buf))
                .await
                .map_err(|_| "El servidor SMTP no respondió a tiempo".to_string())?
                .map_err(|err| err.to_string())?;
            if read == 0 {
                return Err("La conexión SMTP se cerró antes de terminar".to_string());
            }
            self.buffer.extend_from_slice(&buf[..read]);
        }
    }

    async fn write_line(&mut self, line: &str) -> Result<(), String> {
        let data = format!("{line}\r\n");
        timeout(SMTP_TIMEOUT, self.stream.write_all(data.as_bytes()))
            .await
            .map_err(|_| "El servidor SMTP no respondió a tiempo".to_string())?
            .map_err(|err| err.to_string())?;
        timeout(SMTP_TIMEOUT, self.stream.flush())
            .await
            .map_err(|_| "El servidor SMTP no respondió a tiempo".to_string())?
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    async fn write_raw(&mut self, data: &[u8]) -> Result<(), String> {
        timeout(SMTP_TIMEOUT, self.stream.write_all(data))
            .await
            .map_err(|_| "El servidor SMTP no respondió a tiempo".to_string())?
            .map_err(|err| err.to_string())?;
        timeout(SMTP_TIMEOUT, self.stream.flush())
            .await
            .map_err(|_| "El servidor SMTP no respondió a tiempo".to_string())?
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    async fn command(&mut self, line: &str, accepted: &[u16]) -> Result<SmtpResponse, String> {
        self.write_line(line).await?;
        let res = self.read_response().await?;
        if !accepted.contains(&res.code) {
            return Err(describe(&res));
        }
        Ok(res)
    }
}

fn wrap_error(message: String) -> String {
    let keep = message.starts_with("SMTP")
        || message.starts_with("No se pudo")
        || message.starts_with("El servidor")
        || message.starts_with("Falta")
        || message.starts_with("El correo")
        || message.starts_with("El destinatario");
    if keep { message } else { format!("Error al enviar el correo: {message}") }
}

async fn connect_tcp(host: &str, port: u16) -> Result<TcpStream, String> {
    match timeout(SMTP_TIMEOUT, TcpStream::connect((host, port))).await {
        Ok(Ok(stream)) => Ok(stream),
        Ok(Err(err)) => Err(format!("No se pudo conectar con {host}:{port} — {err}")),
        Err(_) => Err(format!("No se pudo conectar con {host}:{port} — tiempo agotado")),
    }
}

#[allow(deprecated)]
async fn tls_connect(host: &str, stream: TcpStream) -> Result<SmtpStream, String> {
    let mut roots = RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    if let Ok(path) = std::env::var("SMTP_CA_FILE") {
        if let Ok(bytes) = std::fs::read(path) {
            let _ = roots.add(tokio_rustls::rustls::pki_types::CertificateDer::from(bytes));
        }
    }
    let provider = Arc::new(tokio_rustls::rustls::crypto::ring::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|err| err.to_string())?
        .with_root_certificates(roots)
        .with_no_client_auth();
    let connector = TlsConnector::from(Arc::new(config));
    let server_name = ServerName::try_from(host.to_string()).map_err(|err| err.to_string())?;
    let tls = tokio::time::timeout(SMTP_TIMEOUT, connector.connect(server_name, stream))
        .await
        .map_err(|_| "tiempo agotado".to_string())?
        .map_err(|err| err.to_string())?;
    Ok(SmtpStream::Tls(tls))
}

fn has_auth_mechanism(ehlo_text: &str, mechanism: &str) -> bool {
    for line in ehlo_text.split('\n') {
        let upper = line.to_uppercase();
        if let Some(pos) = upper.find("AUTH") {
            let rest = &upper[pos + 4..];
            if rest.split(|c: char| !c.is_ascii_alphanumeric()).any(|word| word == mechanism) {
                return true;
            }
        }
    }
    false
}

pub async fn send_mail(opts: &SendOptions) -> Result<SendResult, String> {
    let host = {
        let value = header_value(&opts.host);
        if value.is_empty() { "smtp.gmail.com".to_string() } else { value }
    };
    let port = if opts.port == 0 {
        if host.contains("smtp.gmail.com") { 465 } else { 587 }
    } else {
        opts.port
    };
    let secure = opts.secure.unwrap_or(port == 465);
    let user = {
        let value = header_value(&opts.user);
        if value.is_empty() { header_value(&opts.from) } else { value }
    };
    let pass = opts.pass.clone();
    let from = {
        let value = header_value(&opts.from);
        if value.is_empty() { user.clone() } else { value }
    };
    let mut recipients = emails_of(&opts.to);
    recipients.extend(emails_of(&opts.cc));

    if !is_email(&from) {
        return Err(format!("El correo del remitente no es válido: {}", if from.is_empty() { "(vacío)" } else { &from }));
    }
    if recipients.is_empty() {
        return Err("Falta el destinatario del correo.".to_string());
    }
    if let Some(malo) = recipients.iter().find(|r| !is_email(r)) {
        return Err(format!("El destinatario no es un correo válido: {malo}"));
    }
    if user.is_empty() || pass.is_empty() {
        return Err("Falta configurar el correo saliente (usuario y contraseña de aplicación) en Ajustes → Correo.".to_string());
    }

    let built = build_message(opts);
    let mut session = match connect_tcp(&host, port).await {
        Ok(stream) => {
            if secure {
                match tls_connect(&host, stream).await {
                    Ok(tls) => SmtpSession::new(tls),
                    Err(err) => return Err(format!("No se pudo conectar con {host}:{port} — {err}")),
                }
            } else {
                SmtpSession::new(SmtpStream::Plain(stream))
            }
        }
        Err(err) => return Err(err),
    };

    let result: Result<SendResult, String> = async {
        let greeting = session.read_response().await.map_err(wrap_error)?;
        if greeting.code != 220 {
            return Err(wrap_error(describe(&greeting)));
        }
        session.write_line("EHLO fundaserinco.local").await.map_err(wrap_error)?;
        let mut ehlo = session.read_response().await.map_err(wrap_error)?;
        if ehlo.code != 250 {
            return Err(wrap_error(describe(&ehlo)));
        }

        if !secure {
            if !ehlo.text.to_uppercase().contains("STARTTLS") {
                return Err("El servidor SMTP no ofrece STARTTLS; usa el puerto 465 con cifrado directo.".to_string());
            }
            session.command("STARTTLS", &[220]).await.map_err(wrap_error)?;
            let plain = session.stream.into_plain().ok_or_else(|| "No se pudo cifrar la conexión (STARTTLS): flujo no cifrado".to_string())?;
            let tls = tls_connect(&host, plain).await.map_err(|err| format!("No se pudo cifrar la conexión (STARTTLS): {err}"))?;
            session = SmtpSession::new(tls);
            session.write_line("EHLO fundaserinco.local").await.map_err(wrap_error)?;
            ehlo = session.read_response().await.map_err(wrap_error)?;
            if ehlo.code != 250 {
                return Err(wrap_error(describe(&ehlo)));
            }
        }

        let auth_login = has_auth_mechanism(&ehlo.text, "LOGIN");
        let auth_plain = has_auth_mechanism(&ehlo.text, "PLAIN");
        if auth_login || auth_plain {
            if auth_login {
                session.write_line("AUTH LOGIN").await.map_err(wrap_error)?;
                let r1 = session.read_response().await.map_err(wrap_error)?;
                if r1.code != 334 {
                    return Err(wrap_error(describe(&r1)));
                }
                session.write_line(&STANDARD.encode(user.as_bytes())).await.map_err(wrap_error)?;
                let r2 = session.read_response().await.map_err(wrap_error)?;
                if r2.code != 334 {
                    return Err(wrap_error(describe(&r2)));
                }
                session.write_line(&STANDARD.encode(pass.as_bytes())).await.map_err(wrap_error)?;
                let r3 = session.read_response().await.map_err(wrap_error)?;
                if r3.code != 235 {
                    return Err(wrap_error(describe(&r3)));
                }
            } else {
                let token = STANDARD.encode(format!("\0{user}\0{pass}").as_bytes());
                session.write_line(&format!("AUTH PLAIN {token}")).await.map_err(wrap_error)?;
                let response = session.read_response().await.map_err(wrap_error)?;
                if response.code != 235 {
                    return Err(wrap_error(describe(&response)));
                }
            }
        }

        session.command(&format!("MAIL FROM:<{from}>"), &[250]).await.map_err(wrap_error)?;
        for rcpt in &recipients {
            session.command(&format!("RCPT TO:<{rcpt}>"), &[250, 251]).await.map_err(wrap_error)?;
        }
        session.command("DATA", &[354]).await.map_err(wrap_error)?;

        let raw_full = format!("{}\r\n\r\n{}", built.headers, built.body);
        let raw = raw_full.strip_suffix("\r\n").unwrap_or(&raw_full);
        let stuffed = dot_stuff(raw);
        session.write_raw(format!("{stuffed}\r\n.\r\n").as_bytes()).await.map_err(wrap_error)?;
        let end = session.read_response().await.map_err(wrap_error)?;
        if end.code != 250 {
            return Err(wrap_error(describe(&end)));
        }
        let _ = session.write_line("QUIT").await;
        Ok(SendResult { message_id: built.message_id, destinatarios: recipients.clone() })
    }
    .await;

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_emails_and_splits_recipients() {
        assert!(is_email("cliente@fundaserinco.co"));
        assert!(is_email("  usuario+tag@sub.dominio.com "));
        assert!(!is_email("malo"));
        assert!(!is_email("a@b"));
        assert!(!is_email("a b@c.co"));
        assert_eq!(emails_of("uno@a.co, dos@b.co; tres@c.co"), vec!["uno@a.co", "dos@b.co", "tres@c.co"]);
    }

    #[test]
    fn quoted_printable_encodes_utf8_and_trailing_space() {
        assert_eq!(qp_line("Hola ñ "), "Hola =C3=B1=20");
    }

    #[test]
    fn text_to_html_creates_paragraphs_and_line_breaks() {
        let html = text_to_html("Hola,\n\nLinea 1\nLinea 2\n\nAdios & fin");
        assert_eq!(
            html,
            "<p style=\"margin:0 0 12px\">Hola,</p><p style=\"margin:0 0 12px\">Linea 1<br>Linea 2</p><p style=\"margin:0 0 12px\">Adios &amp; fin</p>"
        );
    }

    #[test]
    fn build_message_sets_headers_and_multipart_body() {
        let opts = SendOptions {
            host: "localhost".into(),
            port: 465,
            secure: Some(true),
            user: "smtp@fundaserinco.co".into(),
            pass: "x".into(),
            from: "smtp@fundaserinco.co".into(),
            from_name: "Equipo Comercial".into(),
            to: "cliente@fundaserinco.co".into(),
            cc: String::new(),
            reply_to: "smtp@fundaserinco.co".into(),
            subject: "Propuesta".into(),
            text: "Hola".into(),
            html: Some("<p>Hola</p>".into()),
            attachments: Vec::new(),
        };
        let built = build_message(&opts);
        assert!(built.message_id.starts_with('<') && built.message_id.ends_with("@fundaserinco.co>"));
        assert!(built.headers.contains("Subject: Propuesta"));
        assert!(built.headers.contains("Content-Type: multipart/alternative; boundary=\"lg-alt-"));
        assert!(built.body.contains("Content-Type: text/plain; charset=UTF-8"));
        assert!(built.body.contains("<p>Hola</p>"));
    }
}
