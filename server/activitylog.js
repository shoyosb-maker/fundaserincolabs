'use strict';

/**
 * Bitácora de actividad del CRM: recorrido por secciones, accesos bloqueados
 * y cierres de sesión. Solo el super usuario puede consultarla.
 */

const { db } = require('./db');
const { deviceLabel } = require('./loginlog');

db.exec(`
CREATE TABLE IF NOT EXISTS activity_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL DEFAULT '',
  usuario    TEXT NOT NULL DEFAULT '',
  nombre     TEXT NOT NULL DEFAULT '',
  rol        TEXT NOT NULL DEFAULT '',
  tipo       TEXT NOT NULL DEFAULT 'nav',
  ruta       TEXT NOT NULL DEFAULT '',
  titulo     TEXT NOT NULL DEFAULT '',
  detalle    TEXT NOT NULL DEFAULT '',
  ip         TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  ts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user_ts ON activity_log(usuario, ts);
CREATE INDEX IF NOT EXISTS idx_activity_ts ON activity_log(ts);
`);

function nowIso() {
  return new Date().toISOString();
}

function clip(value, max) {
  return Array.from(String(value === undefined || value === null ? '' : value))
    .map((c) => (/[\u0000-\u001f\u007f-\u009f]/.test(c) ? ' ' : c))
    .slice(0, max)
    .join('')
    .trim();
}

const ROUTE_LABELS = {
  dashboard: 'Centro de mando',
  pipeline: 'Pipeline',
  clients: 'Clientes',
  account: 'Cuentas 360°',
  agenda: 'Agenda',
  sala: 'Sala de reuniones',
  projects: 'Proyectos',
  marketing: 'Marketing y Diseño',
  legal: 'Jurídico',
  library: 'Material de apoyo',
  demos: 'Demos',
  characters: 'Selección de personaje',
  inbox: 'Bandeja IA',
  chats: 'Conversaciones',
  automations: 'Automatizaciones',
  analytics: 'Ventas y alcances',
  quotes: 'Cotizaciones',
  reports: 'Informes',
  imports: 'Importar',
  ia: 'IA',
  integrations: 'Integraciones',
  users: 'Usuarios',
  settings: 'Ajustes'
};

function record(entry) {
  try {
    const e = entry || {};
    db.prepare(`INSERT INTO activity_log
      (user_id, usuario, nombre, rol, tipo, ruta, titulo, detalle, ip, user_agent, ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      clip(e.userId, 80),
      clip(e.usuario, 80).toLowerCase(),
      clip(e.nombre, 120),
      clip(e.rol, 40),
      clip(e.tipo || 'nav', 30),
      clip(e.ruta, 80),
      clip(e.titulo, 120),
      clip(e.detalle, 220),
      clip(e.ip, 80),
      clip(e.userAgent, 300),
      nowIso()
    );
  } catch (err) {
    console.error('activity_log: no se pudo registrar la actividad:', err.message);
  }
}

function actorEntry(user, tipo, ruta, titulo, detalle, ip, userAgent) {
  const u = user || {};
  return {
    userId: u.id || '',
    usuario: u.usuario || '',
    nombre: u.nombre || '',
    rol: u.rol || '',
    tipo, ruta, titulo, detalle, ip, userAgent
  };
}

function recordDenied(user, method, reason, ip, userAgent) {
  const detail = 'Método: ' + clip(method || '', 80) + ' · ' + clip(reason || '', 160);
  record(actorEntry(user, 'denied', method || '', 'Acceso bloqueado', detail, ip, userAgent));
}

function recordLogout(user, ip, userAgent) {
  record(actorEntry(user, 'logout', '', 'Cerró sesión', '', ip, userAgent));
}

function track(payload, user, meta) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const m = meta || {};
  const tipo = String(p.tipo || '').trim().toLowerCase() === 'denied' ? 'denied' : 'nav';
  const ruta = String(p.ruta || '').trim().toLowerCase();
  const detalle = clip(p.detalle, 160);
  if (tipo === 'denied') {
    let det = 'Intento de abrir una sección no permitida';
    if (ruta) det = 'Sección no permitida: ' + ruta + (detalle ? ' · ' + detalle : '');
    record(actorEntry(user, tipo, ruta, 'Acceso bloqueado', det, m.ip || '', m.userAgent || ''));
    return { ok: true };
  }
  const titulo = ROUTE_LABELS[ruta];
  if (!titulo) {
    const err = new Error('Ruta de actividad no válida');
    err.status = 400;
    throw err;
  }
  record(actorEntry(user, tipo, ruta, titulo, detalle, m.ip || '', m.userAgent || ''));
  return { ok: true };
}

function textValue(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function activityLogData(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const usuario = textValue(p.usuario).toLowerCase();
  const ip = textValue(p.ip);
  const desde = textValue(p.desde);
  const hasta = textValue(p.hasta);
  if (!usuario && !ip) {
    const err = new Error('Indica el usuario para consultar su recorrido');
    err.status = 400;
    throw err;
  }

  const combined = [];
  if (usuario) {
    const where = ['usuario = ? COLLATE NOCASE'];
    const args = [usuario];
    if (desde) { where.push('ts >= ?'); args.push(desde); }
    if (hasta) { where.push('ts < ?'); args.push(hasta); }
    const rows = db.prepare(`SELECT id, user_id, usuario, nombre, rol, tipo, ruta, titulo, detalle, ip, user_agent, ts
      FROM activity_log WHERE ${where.join(' AND ')} ORDER BY ts ASC, id ASC LIMIT 2000`).all(...args);
    for (const r of rows) {
      const ts = r.ts || '';
      combined.push({ ts, source: 1, id: Number(r.id) || 0, value: {
        id: 'a' + (Number(r.id) || 0),
        fuente: 'actividad',
        userId: r.user_id || '',
        usuario: r.usuario || '',
        nombre: r.nombre || '',
        rol: r.rol || '',
        tipo: r.tipo || 'nav',
        ruta: r.ruta || '',
        titulo: r.titulo || '',
        detalle: r.detalle || '',
        ip: r.ip || '',
        dispositivo: deviceLabel(r.user_agent || ''),
        userAgent: r.user_agent || '',
        ts
      } });
    }
  }

  const baseWhere = [];
  const baseArgs = [];
  if (usuario) { baseWhere.push('usuario = ? COLLATE NOCASE'); baseArgs.push(usuario); }
  if (ip) { baseWhere.push('ip = ?'); baseArgs.push(ip); }
  const fullWhere = ['(' + baseWhere.join(' OR ') + ')'];
  if (desde) { fullWhere.push('ts >= ?'); baseArgs.push(desde); }
  if (hasta) { fullWhere.push('ts < ?'); baseArgs.push(hasta); }
  const mergedLoginRows = db.prepare(`SELECT id, user_id, usuario, nombre, rol, ok, motivo, ip, user_agent, ts
    FROM login_log WHERE ${fullWhere.join(' AND ')} ORDER BY ts ASC, id ASC LIMIT 2000`).all(...baseArgs);
  for (const r of mergedLoginRows) {
    const ts = r.ts || '';
    const ok = Number(r.ok) !== 0;
    const motivo = r.motivo || '';
    combined.push({ ts, source: 0, id: Number(r.id) || 0, value: {
      id: 'l' + (Number(r.id) || 0),
      fuente: 'login',
      userId: r.user_id || '',
      usuario: r.usuario || '',
      nombre: r.nombre || '',
      rol: r.rol || '',
      tipo: ok ? 'login' : 'login_fail',
      ruta: '',
      titulo: ok ? 'Inició sesión' : 'Intento de acceso fallido',
      detalle: ok ? '' : motivo,
      motivo,
      ip: r.ip || '',
      dispositivo: deviceLabel(r.user_agent || ''),
      userAgent: r.user_agent || '',
      ts
    } });
  }
  combined.sort((a, b) => a.ts.localeCompare(b.ts) || a.source - b.source || a.id - b.id);
  const items = combined.map((x) => x.value);
  return {
    ok: true,
    usuario,
    items,
    resumen: {
      total: items.length,
      navegaciones: items.filter((v) => v.tipo === 'nav').length,
      bloqueos: items.filter((v) => v.tipo === 'denied' || v.tipo === 'login_fail').length
    }
  };
}

module.exports = { track, activityLogData, recordDenied, recordLogout, ROUTE_LABELS };
