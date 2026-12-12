'use strict';

/**
 * Cliente SMTP mínimo (sin dependencias externas).
 *
 * Sirve para Gmail con contraseña de aplicación (smtp.gmail.com:465) y para
 * cualquier otro servidor SMTP estándar (587 con STARTTLS o 25 sin cifrar).
 * Solo cubre lo que necesita el CRM: autenticación LOGIN, un destinatario por
 * mensaje (o varios en el mismo DATA), texto + HTML y adjuntos en base64.
 */

const net = require('node:net');
const tls = require('node:tls');
const crypto = require('node:crypto');

const DEFAULT_TIMEOUT = 25000;

/* ------------------------------------------------------------------ */
/* Protocolo                                                           */
/* ------------------------------------------------------------------ */

class SmtpSession {
  constructor(socket) {
    this.socket = socket;
    this.buffer = '';
    this.failure = null;
    this.lines = [];
    this.waiter = null;
    socket.setEncoding('latin1');
    socket.setTimeout(DEFAULT_TIMEOUT);
    socket.on('data', (chunk) => {
      this.buffer += chunk;
      this.pump();
    });
    socket.on('timeout', () => this.fail(new Error('El servidor SMTP no respondió a tiempo')));
    socket.on('error', (err) => this.fail(err));
    socket.on('close', () => this.fail(new Error('La conexión SMTP se cerró antes de terminar')));
  }

  fail(err) {
    if (this.failure) return;
    this.failure = err instanceof Error ? err : new Error(String(err));
    if (this.waiter) {
      const done = this.waiter;
      this.waiter = null;
      done.reject(this.failure);
    }
  }

  pump() {
    let idx;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      this.lines.push(line);
    }
    if (this.waiter) this.flush();
  }

  flush() {
    const last = this.lines[this.lines.length - 1];
    if (last === undefined) return;
    // Una respuesta termina en "NNN " (código + espacio); "NNN-" continúa.
    if (!/^\d{3}(?: |$)/.test(last)) return;
    const done = this.waiter;
    this.waiter = null;
    const lines = this.lines.splice(0, this.lines.length);
    const code = Number(lines[0].slice(0, 3));
    done.resolve({ code, lines, text: lines.join('\n') });
  }

  /** Espera la siguiente respuesta completa del servidor. */
  read() {
    return new Promise((resolve, reject) => {
      if (this.failure) return reject(this.failure);
      this.waiter = { resolve, reject };
      this.flush();
    });
  }

  write(line) {
    if (this.failure) throw this.failure;
    this.socket.write(line + '\r\n', 'latin1');
  }

  async command(line, okCodes) {
    this.write(line);
    const res = await this.read();
    const aceptados = Array.isArray(okCodes) ? okCodes : [okCodes || 250];
    if (!aceptados.includes(res.code)) {
      throw new Error(describe(res));
    }
    return res;
  }

  close() {
    try { this.socket.end(); } catch (err) { /* ya estaba cerrada */ }
  }
}

function describe(res) {
  const detalle = (res.lines || []).map((l) => l.slice(4)).join(' ').trim();
  const codigo = res.code;
  const pista = codigo === 535 || codigo === 534
    ? ' Revisa la contraseña de aplicación de Gmail (no sirve la contraseña normal).'
    : codigo === 550 || codigo === 553
      ? ' El servidor rechazó el remitente o el destinatario.'
      : '';
  return 'SMTP ' + codigo + ': ' + (detalle || 'respuesta inesperada') + pista;
}

function openSocket({ host, port, secure }) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      socket.destroy();
      reject(new Error('No se pudo conectar con ' + host + ':' + port + ' — ' + ((err && err.message) || err)));
    };
    const socket = secure
      ? tls.connect({ host, port, servername: host }, () => {
        socket.removeListener('error', onError);
        resolve(socket);
      })
      : net.connect({ host, port }, () => {
        socket.removeListener('error', onError);
        resolve(socket);
      });
    socket.setTimeout(DEFAULT_TIMEOUT);
    socket.once('error', onError);
  });
}

function upgradeToTls(socket, host) {
  return new Promise((resolve, reject) => {
    const secure = tls.connect({ socket, servername: host }, () => {
      secure.removeListener('error', reject);
      resolve(secure);
    });
    secure.once('error', (err) => reject(new Error('No se pudo cifrar la conexión (STARTTLS): ' + err.message)));
  });
}

/* ------------------------------------------------------------------ */
/* Codificación de mensajes                                            */
/* ------------------------------------------------------------------ */

function encodeWord(text) {
  const value = String(text == null ? '' : text);
  if (!value) return '';
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7E]*$/.test(value)) return value.replace(/(["\\])/g, '\\$1');
  return '=?UTF-8?B?' + Buffer.from(value, 'utf8').toString('base64') + '?=';
}

function headerValue(value) {
  // Evita inyección de cabeceras (saltos de línea en asunto o nombres).
  return String(value == null ? '' : value).replace(/[\r\n]+/g, ' ').trim();
}

const SAFE_MIN = 33;
const SAFE_MAX = 126;

function qpLine(text) {
  const bytes = Buffer.from(String(text == null ? '' : text), 'utf8');
  const tokens = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    const next = i + 1 < bytes.length ? bytes[i + 1] : null;
    if (b === 13) continue;
    if (b === 10) {
      tokens.push('\n');
    } else if (b === 32 || b === 9) {
      const finDeLinea = next === null || next === 10 || next === 13;
      tokens.push(finDeLinea ? '=' + b.toString(16).toUpperCase() : String.fromCharCode(b));
    } else if (b >= SAFE_MIN && b <= SAFE_MAX && b !== 61) {
      tokens.push(String.fromCharCode(b));
    } else {
      tokens.push('=' + (b < 16 ? '0' : '') + b.toString(16).toUpperCase());
    }
  }

  let out = '';
  let lineLen = 0;
  for (const token of tokens) {
    if (token === '\n') {
      out += '\r\n';
      lineLen = 0;
      continue;
    }
    // 76 caracteres por línea; el "=" final cuenta como parte del límite.
    if (lineLen + token.length > 75) {
      out += '=\r\n';
      lineLen = 0;
    }
    out += token;
    lineLen += token.length;
  }
  return out;
}

function base64Lines(buffer) {
  return Buffer.from(buffer).toString('base64').replace(/(.{76})/g, '$1\r\n');
}

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function textToHtml(text) {
  const blocks = String(text == null ? '' : text).split(/\r?\n\s*\r?\n/);
  return blocks
    .map((block) => '<p style="margin:0 0 12px">' + escapeHtml(block).replace(/\r?\n/g, '<br>') + '</p>')
    .join('') || '<p></p>';
}

function emailsOf(list) {
  return String(list || '')
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function isEmail(value) {
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/.test(String(value || '').trim());
}

/**
 * Arma el mensaje MIME completo (cabeceras + cuerpo).
 * attachments: [{ nombre, mime, base64 | buffer }]
 */
function buildMessage(opts) {
  const o = opts || {};
  const from = headerValue(o.from);
  const rawFromName = headerValue(o.fromName);
  // Un nombre igual al correo ("shoyosb@gmail.com") se ve como spam: en ese
  // caso se envía solo la dirección y el servidor pone el nombre del contacto.
  const fromName = rawFromName && !isEmail(rawFromName) ? rawFromName : '';
  const to = emailsOf(o.to).map(headerValue);
  const cc = emailsOf(o.cc).map(headerValue);
  const subject = headerValue(o.subject) || '(sin asunto)';
  const text = String(o.text == null ? '' : o.text);
  const html = String(o.html == null ? textToHtml(text) : o.html);
  const attachments = Array.isArray(o.attachments) ? o.attachments.filter((a) => a && (a.base64 || a.buffer)) : [];
  const domain = (from.split('@')[1] || '').replace(/[^A-Za-z0-9.-]/g, '');
  // Un Message-ID con dominio de un buzón público (gmail.com) desde un origen
  // que no es de ese proveedor es una señal clásica de spam: en ese caso se
  // omite y el propio servidor SMTP genera el suyo.
  const publicMailbox = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|aol|proton|protonmail|gmx|zoho)\./i.test(domain);
  const messageId = domain && !publicMailbox
    ? '<' + crypto.randomBytes(12).toString('hex') + '@' + domain + '>'
    : '';

  const head = [
    'Date: ' + new Date().toUTCString().replace('GMT', '+0000'),
    'From: ' + (fromName ? encodeWord(fromName) + ' <' + from + '>' : from),
    'To: ' + to.join(', '),
    cc.length ? 'Cc: ' + cc.join(', ') : '',
    o.replyTo ? 'Reply-To: ' + headerValue(o.replyTo) : '',
    'Subject: ' + encodeWord(subject),
    messageId ? 'Message-ID: ' + messageId : '',
    'MIME-Version: 1.0',
    'X-Mailer: Fundaserinco CRM'
  ].filter(Boolean);

  const altBoundary = 'lg-alt-' + crypto.randomBytes(8).toString('hex');
  const mixedBoundary = 'lg-mix-' + crypto.randomBytes(8).toString('hex');

  const alternative = [
    '--' + altBoundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    qpLine(text),
    '--' + altBoundary,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    qpLine(html),
    '--' + altBoundary + '--'
  ].join('\r\n');

  if (!attachments.length) {
    head.push('Content-Type: multipart/alternative; boundary="' + altBoundary + '"');
    return { messageId, headers: head.join('\r\n'), body: alternative };
  }

  const parts = attachments.map((a, i) => {
    const nombre = headerValue(a.nombre || 'adjunto-' + (i + 1));
    const base64 = a.base64 ? base64Lines(Buffer.from(a.base64, 'base64')) : base64Lines(a.buffer);
    return [
      '--' + mixedBoundary,
      'Content-Type: ' + headerValue(a.mime || 'application/octet-stream') + '; name="' + nombre.replace(/"/g, '') + '"',
      'Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment; filename="' + nombre.replace(/"/g, '') + '"',
      '',
      base64
    ].join('\r\n');
  });

  head.push('Content-Type: multipart/mixed; boundary="' + mixedBoundary + '"');
  const body = [
    '--' + mixedBoundary,
    'Content-Type: multipart/alternative; boundary="' + altBoundary + '"',
    '',
    alternative,
    parts.join('\r\n'),
    '--' + mixedBoundary + '--'
  ].join('\r\n');

  return { messageId, headers: head.join('\r\n'), body };
}

/** DATA: cada línea que empieza con punto se duplica (dot-stuffing). */
function dotStuff(body) {
  return String(body).replace(/(^|\r\n)\./g, '$1..');
}

/* ------------------------------------------------------------------ */
/* Envío                                                               */
/* ------------------------------------------------------------------ */

/**
 * Envía un correo.
 * opts: { host, port, secure, user, pass, from, fromName, to, cc, replyTo,
 *         subject, text, html, attachments, timeout }
 */
async function sendMail(opts) {
  const o = opts || {};
  const host = headerValue(o.host) || 'smtp.gmail.com';
  const port = Number(o.port) || (host.indexOf('smtp.gmail.com') >= 0 ? 465 : 587);
  const secure = o.secure === undefined ? port === 465 : Boolean(o.secure);
  const user = headerValue(o.user) || headerValue(o.from);
  const pass = String(o.pass == null ? '' : o.pass);
  const from = headerValue(o.from) || user;
  const recipients = emailsOf(o.to).concat(emailsOf(o.cc));

  if (!isEmail(from)) throw new Error('El correo del remitente no es válido: ' + (from || '(vacío)'));
  if (!recipients.length) throw new Error('Falta el destinatario del correo.');
  const malo = recipients.find((r) => !isEmail(r));
  if (malo) throw new Error('El destinatario no es un correo válido: ' + malo);
  if (!user || !pass) {
    throw new Error('Falta configurar el correo saliente (usuario y contraseña de aplicación) en Ajustes → Correo.');
  }

  const built = buildMessage({
    from, fromName: o.fromName, to: o.to, cc: o.cc, replyTo: o.replyTo,
    subject: o.subject, text: o.text, html: o.html, attachments: o.attachments
  });

  let socket;
  try {
    socket = await openSocket({ host, port, secure });
  } catch (err) {
    throw new Error(err.message || String(err));
  }

  let session = new SmtpSession(socket);
  try {
    const saludo = await session.read();
    if (saludo.code !== 220) throw new Error(describe(saludo));

    session.write('EHLO fundaserinco.local');
    let ehlo = await session.read();
    if (ehlo.code !== 250) throw new Error(describe(ehlo));

    if (!secure) {
      const tieneStartTls = /STARTTLS/i.test(ehlo.text);
      if (!tieneStartTls) throw new Error('El servidor SMTP no ofrece STARTTLS; usa el puerto 465 con cifrado directo.');
      await session.command('STARTTLS', 220);
      const secureSocket = await upgradeToTls(session.socket, host);
      session.socket.removeAllListeners('close');
      session.socket.removeAllListeners('error');
      session = new SmtpSession(secureSocket);
      session.write('EHLO fundaserinco.local');
      ehlo = await session.read();
      if (ehlo.code !== 250) throw new Error(describe(ehlo));
    }

    const authLogin = /AUTH[^\n]*\bLOGIN\b/i.test(ehlo.text);
    const authPlain = /AUTH[^\n]*\bPLAIN\b/i.test(ehlo.text);
    if (authLogin || authPlain) {
      if (authLogin) {
        session.write('AUTH LOGIN');
        const r1 = await session.read();
        if (r1.code !== 334) throw new Error(describe(r1));
        session.write(Buffer.from(user, 'utf8').toString('base64'));
        const r2 = await session.read();
        if (r2.code !== 334) throw new Error(describe(r2));
        session.write(Buffer.from(pass, 'utf8').toString('base64'));
        const r3 = await session.read();
        if (r3.code !== 235) throw new Error(describe(r3));
      } else {
        const token = Buffer.from('\u0000' + user + '\u0000' + pass, 'utf8').toString('base64');
        session.write('AUTH PLAIN ' + token);
        const r = await session.read();
        if (r.code !== 235) throw new Error(describe(r));
      }
    }

    await session.command('MAIL FROM:<' + from + '>', [250]);
    for (const rcpt of recipients) {
      await session.command('RCPT TO:<' + rcpt + '>', [250, 251]);
    }
    await session.command('DATA', 354);

    // El punto final del DATA no se "dot-stuffea": se agrega después.
    const cuerpo = (built.headers + '\r\n\r\n' + built.body).replace(/\r\n$/, '');
    session.socket.write(dotStuff(cuerpo) + '\r\n.\r\n', 'latin1');
    const fin = await session.read();
    if (fin.code !== 250) throw new Error(describe(fin));

    try {
      session.write('QUIT');
    } catch (err) { /* el servidor puede cerrar antes */ }

    return { ok: true, messageId: built.messageId, destinatarios: recipients };
  } catch (err) {
    const mensaje = (err && err.message) || String(err);
    throw new Error(mensaje.startsWith('SMTP') || /^No se pudo|^El servidor|^Falta|^El correo|^El destinatario/.test(mensaje)
      ? mensaje
      : 'Error al enviar el correo: ' + mensaje);
  } finally {
    try { session.close(); } catch (err) { /* nada */ }
  }
}

module.exports = { sendMail, buildMessage, isEmail, emailsOf, qpLine, textToHtml, escapeHtml };
