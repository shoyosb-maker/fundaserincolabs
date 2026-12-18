'use strict';

/**
 * Registro de intentos de inicio de sesión. Solo el super usuario puede
 * consultarlo (Método RPC loginLogData); aquí se guarda quién, cuándo,
 * desde qué IP y dispositivo, y si el ingreso fue exitoso o falló.
 */

const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS login_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL DEFAULT '',
  usuario    TEXT NOT NULL DEFAULT '',
  nombre     TEXT NOT NULL DEFAULT '',
  rol        TEXT NOT NULL DEFAULT '',
  ok         INTEGER NOT NULL DEFAULT 1,
  motivo     TEXT NOT NULL DEFAULT '',
  ip         TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  ts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_log_ts ON login_log(ts);
CREATE INDEX IF NOT EXISTS idx_login_log_user ON login_log(usuario);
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

function deviceLabel(userAgent) {
  const ua = String(userAgent || '').trim();
  if (!ua) return 'Desconocido';
  const lower = ua.toLowerCase();
  let navegador = '';
  if (lower.includes('edg/') || lower.includes('edge/')) navegador = 'Microsoft Edge';
  else if (lower.includes('opr/') || lower.includes('opera')) navegador = 'Opera';
  else if (lower.includes('brave')) navegador = 'Brave';
  else if (lower.includes('firefox/') || lower.includes('fxios/')) navegador = 'Firefox';
  else if (lower.includes('chrome/') || lower.includes('crios/')) navegador = 'Chrome';
  else if (lower.includes('safari/')) navegador = 'Safari';
  else if (lower.includes('curl/')) navegador = 'curl';
  else if (lower.includes('python')) navegador = 'Python';
  let sistema = '';
  if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ipod')) sistema = 'iOS';
  else if (lower.includes('android')) sistema = 'Android';
  else if (lower.includes('windows')) sistema = 'Windows';
  else if (lower.includes('cros')) sistema = 'ChromeOS';
  else if (lower.includes('mac os x') || lower.includes('macintosh')) sistema = 'macOS';
  else if (lower.includes('linux')) sistema = 'Linux';
  if (navegador && sistema) return `${navegador} · ${sistema}`;
  if (navegador) return navegador;
  if (sistema) return `Navegador · ${sistema}`;
  return 'Otro';
}

function dateOnly(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const d = new Date(s.length === 10 ? s + 'T12:00:00' : s);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function limitOf(value) {
  let n = Number(value);
  if (!Number.isFinite(n)) n = 0;
  const base = n === 0 ? 300 : Math.floor(n + 0.5);
  return Math.min(5000, Math.max(1, base));
}

function record(attempt) {
  try {
    const a = attempt || {};
    db.prepare(`INSERT INTO login_log (user_id, usuario, nombre, rol, ok, motivo, ip, user_agent, ts)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      clip(a.userId, 80),
      clip(a.usuario, 80).toLowerCase(),
      clip(a.nombre, 120),
      clip(a.rol, 40),
      a.ok ? 1 : 0,
      clip(a.motivo, 60),
      clip(a.ip, 80),
      clip(a.userAgent, 300),
      nowIso()
    );
  } catch (err) {
    console.error('login_log: no se pudo registrar el intento:', err.message);
  }
}

function riskAlerts(ok, motivo, ip, ipKnown, deviceKnown, failsIp, failsUser, hasHistory) {
  const alerts = [];
  if (ok) {
    if (!hasHistory) return alerts;
    if (ip && !ipKnown) alerts.push('IP nueva para este usuario');
    if (!deviceKnown) alerts.push('Dispositivo nuevo');
    return alerts;
  }
  const maxFails = Math.max(failsIp, failsUser);
  if (motivo === 'bloqueado') alerts.push('Origen bloqueado por demasiados intentos');
  else if (maxFails >= 5) alerts.push(maxFails + ' intentos fallidos en 15 minutos');
  else if (maxFails >= 3) alerts.push(maxFails + ' intentos fallidos en 15 minutos');
  if (motivo === 'usuario_no_existe') alerts.push('Usuario no registrado');
  if (ip && !ipKnown) alerts.push('Origen desconocido');
  if (!ip) alerts.push('Sin IP registrada');
  if (!alerts.length) alerts.push('Intento fallido');
  return alerts;
}

function riskLevel(ok, motivo, ip, ipKnown, deviceKnown, failsIp, failsUser, hasHistory) {
  if (ok) {
    if (!hasHistory) return 'bajo';
    const nuevas = (ip && !ipKnown ? 1 : 0) + (!deviceKnown ? 1 : 0);
    return nuevas >= 2 ? 'alto' : nuevas === 1 ? 'medio' : 'bajo';
  }
  const maxFails = Math.max(failsIp, failsUser);
  if (motivo === 'bloqueado' || maxFails >= 5) return 'critico';
  if (maxFails >= 3 || motivo === 'usuario_no_existe' || (ip && !ipKnown)) return 'alto';
  return 'medio';
}

function loginLogData(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const where = [];
  const args = [];
  const resultado = String(p.resultado === undefined || p.resultado === null ? '' : p.resultado).trim().toLowerCase();
  if (['ok', 'exitoso', 'exitosos', '1', 'true'].includes(resultado)) where.push('ok = 1');
  else if (['fallo', 'fallido', 'fallidos', 'error', '0', 'false'].includes(resultado)) where.push('ok = 0');
  if (p.usuario && String(p.usuario).trim()) {
    where.push('usuario = ? COLLATE NOCASE');
    args.push(String(p.usuario).trim());
  }
  if (p.q && String(p.q).trim()) {
    const pattern = '%' + String(p.q).trim() + '%';
    where.push('(usuario LIKE ? OR nombre LIKE ? OR rol LIKE ? OR ip LIKE ? OR motivo LIKE ? OR user_agent LIKE ?)');
    for (let i = 0; i < 6; i++) args.push(pattern);
  }
  const desde = dateOnly(p.desde);
  if (desde) { where.push('substr(ts,1,10) >= ?'); args.push(desde); }
  const hasta = dateOnly(p.hasta);
  if (hasta) { where.push('substr(ts,1,10) <= ?'); args.push(hasta); }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const limit = limitOf(p.limit);

  const total = Number(db.prepare('SELECT COUNT(*) AS n FROM login_log' + whereSql).get(...args).n) || 0;
  const rows = db.prepare(
    `SELECT l.id, l.user_id, l.usuario, l.nombre, l.rol, l.ok, l.motivo, l.ip, l.user_agent, l.ts,
       CASE WHEN l.ip <> '' AND EXISTS (
         SELECT 1 FROM login_log k WHERE k.ok = 1 AND k.ip = l.ip AND k.usuario = l.usuario COLLATE NOCASE AND k.id < l.id
       ) THEN 1 ELSE 0 END AS ip_conocida,
       CASE WHEN l.user_agent <> '' AND EXISTS (
         SELECT 1 FROM login_log k WHERE k.ok = 1 AND k.user_agent = l.user_agent AND k.usuario = l.usuario COLLATE NOCASE AND k.id < l.id
       ) THEN 1 ELSE 0 END AS equipo_conocido,
       (SELECT COUNT(*) FROM login_log f WHERE f.ok = 0 AND f.ip <> '' AND f.ip = l.ip
          AND julianday(f.ts) >= julianday(l.ts) - (15.0 / 1440.0) AND julianday(f.ts) <= julianday(l.ts)) AS fallas_ip,
       (SELECT COUNT(*) FROM login_log f WHERE f.ok = 0 AND f.usuario <> '' AND f.usuario = l.usuario COLLATE NOCASE
          AND julianday(f.ts) >= julianday(l.ts) - (15.0 / 1440.0) AND julianday(f.ts) <= julianday(l.ts)) AS fallas_usuario,
       CASE WHEN EXISTS (
         SELECT 1 FROM login_log k WHERE k.ok = 1 AND k.usuario = l.usuario COLLATE NOCASE AND k.id < l.id
       ) THEN 1 ELSE 0 END AS usuario_con_historial
     FROM login_log l${whereSql} ORDER BY l.ts DESC, l.id DESC LIMIT ` + limit
  ).all(...args);
  const items = rows.map((r) => {
    const ok = Number(r.ok) !== 0;
    const motivo = r.motivo || '';
    const ip = r.ip || '';
    const ipKnown = Number(r.ip_conocida) !== 0;
    const deviceKnown = Number(r.equipo_conocido) !== 0;
    const failsIp = Number(r.fallas_ip) || 0;
    const failsUser = Number(r.fallas_usuario) || 0;
    const hasHistory = Number(r.usuario_con_historial) !== 0;
    return {
      id: Number(r.id) || 0,
      userId: r.user_id || '',
      usuario: r.usuario || '',
      nombre: r.nombre || '',
      rol: r.rol || '',
      ok,
      motivo,
      ip,
      dispositivo: deviceLabel(r.user_agent || ''),
      userAgent: r.user_agent || '',
      ts: r.ts || '',
      ipConocida: ipKnown,
      equipoConocido: deviceKnown,
      fallasIp15m: failsIp,
      fallasUsuario15m: failsUser,
      riesgo: riskLevel(ok, motivo, ip, ipKnown, deviceKnown, failsIp, failsUser, hasHistory),
      alertas: riskAlerts(ok, motivo, ip, ipKnown, deviceKnown, failsIp, failsUser, hasHistory),
      origen: !ip ? 'sin_ip' : ipKnown ? 'conocido' : 'nuevo'
    };
  });

  const resumenRow = db.prepare(`SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END), 0) AS exitosos,
      COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END), 0) AS fallidos,
      COUNT(DISTINCT CASE WHEN usuario <> '' THEN usuario END) AS usuarios
    FROM login_log`).get() || {};
  const ultimo = (db.prepare("SELECT COALESCE(MAX(ts), '') AS ts FROM login_log").get() || {}).ts || '';
  const ultimoExitoso = (db.prepare("SELECT COALESCE(MAX(ts), '') AS ts FROM login_log WHERE ok = 1").get() || {}).ts || '';
  const porUsuario = db.prepare(`SELECT usuario, MAX(nombre) AS nombre, MAX(rol) AS rol, MAX(user_id) AS user_id,
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END), 0) AS exitosos,
      COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END), 0) AS fallidos,
      MAX(ts) AS ultimo,
      COALESCE(MAX(CASE WHEN ok = 1 THEN ts ELSE '' END), '') AS ultimo_exitoso
    FROM login_log WHERE usuario <> '' GROUP BY usuario ORDER BY MAX(ts) DESC LIMIT 200`).all().map((r) => ({
    usuario: r.usuario || '',
    nombre: r.nombre || '',
    rol: r.rol || '',
    userId: r.user_id || '',
    total: Number(r.total) || 0,
    exitosos: Number(r.exitosos) || 0,
    fallidos: Number(r.fallidos) || 0,
    ultimo: r.ultimo || '',
    ultimoExitoso: r.ultimo_exitoso || ''
  }));

  return {
    ok: true,
    items,
    total,
    mostrados: items.length,
    limite: limit,
    resumen: {
      total: Number(resumenRow.total) || 0,
      exitosos: Number(resumenRow.exitosos) || 0,
      fallidos: Number(resumenRow.fallidos) || 0,
      usuarios: Number(resumenRow.usuarios) || 0,
      ultimo,
      ultimoExitoso,
      alertas: items.filter((it) => it.riesgo === 'alto' || it.riesgo === 'critico').length,
      origenesNuevos: items.filter((it) => it.origen === 'nuevo').length
    },
    porUsuario
  };
}

module.exports = { record, deviceLabel, loginLogData };
