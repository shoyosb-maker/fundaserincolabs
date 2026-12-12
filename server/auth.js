'use strict';

/**
 * Sesiones del CRM: token firmado en cookie HttpOnly.
 * Las credenciales viven en la tabla `users` (ver users.js); aquí solo se
 * emiten y validan los tokens y se limita la fuerza bruta por IP.
 */

const crypto = require('node:crypto');

const SECRET = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
const TTL_HOURS = Math.max(1, Number(process.env.AUTH_TTL_HOURS) || 12);
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 5 * 60 * 1000;

const COOKIE_NAME = 'lg_session';

function digest(value) {
  return crypto.createHash('sha256').update(String(value === undefined || value === null ? '' : value)).digest();
}

function safeEqual(a, b) {
  return crypto.timingSafeEqual(digest(a), digest(b));
}

function sign(payload) {
  return crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
}

/** Acuña un token para el usuario indicado (id de la tabla users). */
function issueToken(user) {
  const payload = Buffer.from(JSON.stringify({
    u: String(user && user.id ? user.id : user),
    exp: Date.now() + TTL_HOURS * 3600 * 1000
  })).toString('base64url');
  return payload + '.' + sign(payload);
}

function verifyToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const payload = parts[0];
  if (!safeEqual(parts[1], sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.u || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (err) {
    return null;
  }
}

const attempts = new Map();

function rateLimited(ip) {
  const key = String(ip || 'desconocido');
  const now = Date.now();
  const slot = attempts.get(key);
  if (!slot || slot.reset < now) {
    attempts.set(key, { count: 1, reset: now + WINDOW_MS });
    return false;
  }
  slot.count += 1;
  return slot.count > MAX_ATTEMPTS;
}

function resetAttempts(ip) {
  attempts.delete(String(ip || 'desconocido'));
}

module.exports = {
  COOKIE_NAME,
  TTL_HOURS,
  issueToken,
  verifyToken,
  rateLimited,
  resetAttempts
};
