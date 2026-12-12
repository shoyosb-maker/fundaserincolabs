'use strict';

/**
 * Fase 2 — integración con USPS.
 *
 * El cliente entrega las credenciales (cuenta de desarrollador USPS:
 * client_id + client_secret). Mientras no existan, el módulo trabaja en modo
 * simulación para poder probar el flujo completo (normalización de estados,
 * historial, deduplicación y alertas) sin llamar a USPS.
 */

const crypto = require('node:crypto');
const { db } = require('./db');

const PROD_BASE = 'https://api.usps.com';
const TEST_BASE = 'https://apis-tem.usps.com';
const DEFAULT_TIMEOUT = 12000;

function readSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row && row.value !== undefined && row.value !== null ? row.value : (fallback || '');
}

function boolOf(value) {
  return String(value).toLowerCase() === 'true';
}

function config() {
  const env = String(readSetting('usps_env', 'test')).toLowerCase() === 'production' ? 'production' : 'test';
  const mode = String(readSetting('usps_mode', 'simulado')).toLowerCase() === 'real' ? 'real' : 'simulado';
  const baseUrl = String(readSetting('usps_base_url', '')).trim() || (env === 'production' ? PROD_BASE : TEST_BASE);
  return {
    env,
    mode,
    baseUrl,
    clientId: String(readSetting('usps_client_id', '')).trim(),
    clientSecret: String(readSetting('usps_client_secret', '')).trim(),
    apiKey: String(readSetting('usps_api_key', '')).trim(),
    intervalMin: Math.max(5, Number(readSetting('usps_interval_min', '30')) || 30),
    enabled: boolOf(readSetting('usps_enabled', 'false'))
  };
}

function isConfigured() {
  const c = config();
  return Boolean((c.clientId && c.clientSecret) || c.apiKey);
}

/** Vista segura para la interfaz: nunca devuelve el secreto completo. */
function publicConfig() {
  const c = config();
  const mask = (v) => (v ? '••••' + String(v).slice(-4) : '');
  return {
    env: c.env,
    mode: c.mode,
    baseUrl: c.baseUrl,
    intervalMin: c.intervalMin,
    enabled: c.enabled,
    clientId: c.clientId,
    clientSecretSet: Boolean(c.clientSecret),
    clientSecretMasked: mask(c.clientSecret),
    apiKeySet: Boolean(c.apiKey),
    apiKeyMasked: mask(c.apiKey),
    configured: isConfigured(),
    ready: c.mode === 'real' && isConfigured()
  };
}

function saveConfig(payload) {
  const p = payload || {};
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const set = (key, value) => upsert.run(key, String(value === undefined || value === null ? '' : value));
  if (p.env !== undefined) set('usps_env', String(p.env).toLowerCase() === 'production' ? 'production' : 'test');
  if (p.mode !== undefined) set('usps_mode', String(p.mode).toLowerCase() === 'real' ? 'real' : 'simulado');
  if (p.baseUrl !== undefined && String(p.baseUrl).trim()) set('usps_base_url', String(p.baseUrl).trim());
  if (p.clientId !== undefined) set('usps_client_id', String(p.clientId).trim());
  if (p.clientSecret !== undefined && String(p.clientSecret).trim()) set('usps_client_secret', String(p.clientSecret).trim());
  if (p.clearSecret === true) set('usps_client_secret', '');
  if (p.apiKey !== undefined && String(p.apiKey).trim()) set('usps_api_key', String(p.apiKey).trim());
  if (p.intervalMin !== undefined) set('usps_interval_min', String(Math.max(5, Number(p.intervalMin) || 30)));
  if (p.enabled !== undefined) set('usps_enabled', p.enabled === true || String(p.enabled) === 'true' ? 'true' : 'false');
  return publicConfig();
}

/* ------------------------------------------------------------------ */
/* Normalización de estados USPS → estados internos                    */
/* ------------------------------------------------------------------ */

const RULES = [
  { estado: 'Devuelto', re: /return(ed)? to sender|devol|refused|rechaz/i },
  { estado: 'Entregado', re: /delivered|entregad|delivery complete|signed for/i },
  { estado: 'Con novedad', re: /exception|alert|delay|no such number|held|attempted|notice left|insufficient|novedad|retras/i },
  { estado: 'En reparto', re: /out for delivery|en reparto|on its way to|arriving at destination/i },
  { estado: 'Despachado', re: /dispatch|departed|salida|shipped/i },
  { estado: 'Alistado', re: /prepared|ready|alistad|accepted at/i },
  { estado: 'Registrado', re: /label created|pre-shipment|electronic information|registrad/i },
  { estado: 'En tránsito', re: /in transit|arrived|processed|in route|en transito|transit|origin post/i }
];

/** Deduce el estado interno a partir del texto/código que entrega USPS. */
function normalizeStatus(input) {
  const raw = String(input && (input.description || input.status || input.statusSummary || input.eventDescription || input.code) || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const rule of RULES) {
    if (rule.re.test(raw)) return rule.estado;
  }
  return '';
}

/** Hash estable de un evento para deduplicar sin importar el orden. */
function eventHash(evt) {
  const base = [evt.ocurrido || '', evt.descripcion || '', evt.ubicacion || ''].join('|').toLowerCase();
  return crypto.createHash('sha1').update(base).digest('hex');
}

/* ------------------------------------------------------------------ */
/* Cliente HTTP                                                        */
/* ------------------------------------------------------------------ */

async function fetchWithTimeout(url, options, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout || DEFAULT_TIMEOUT);
  try {
    return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function getToken(cfg) {
  if (cfg.apiKey && !cfg.clientId) return cfg.apiKey;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret
  });
  const res = await fetchWithTimeout(cfg.baseUrl + '/oauth2/v3/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString()
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error('USPS no autorizó la consulta (revisa client_id/client_secret): ' +
      (data.error_description || data.error || res.status));
  }
  return data.access_token;
}

function pickEvents(data) {
  const list = []
    .concat(Array.isArray(data.trackingEvents) ? data.trackingEvents : [])
    .concat(Array.isArray(data.TrackingEvents) ? data.TrackingEvents : [])
    .concat(Array.isArray(data.events) ? data.events : []);
  return list.map((e) => ({
    descripcion: String(e.eventDescription || e.description || e.Event || e.statusSummary || '').trim(),
    ubicacion: [e.eventCity || e.city, e.eventState || e.state, e.eventZIP || e.zip].filter(Boolean).join(', '),
    ocurrido: String(e.eventTimestamp || e.eventDate || e.date || '').trim(),
    codigo: String(e.eventCode || e.code || '').trim()
  })).filter((e) => e.descripcion || e.ocurrido);
}

/** Consulta real contra USPS. */
async function trackReal(cfg, guia) {
  const token = await getToken(cfg);
  const url = cfg.baseUrl + '/tracking/v3/tracking/' + encodeURIComponent(guia) + '?expand=DETAIL';
  const res = await fetchWithTimeout(url, {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error('USPS respondió ' + res.status + ': ' + (data.error?.message || data.message || 'sin detalle'));
  }
  const eventos = pickEvents(data);
  const estadoTexto = [data.statusSummary, data.statusCategory, data.status].filter(Boolean).join(' ');
  const estado = normalizeStatus({ description: estadoTexto }) || (eventos[0] ? normalizeStatus(eventos[0]) : '');
  return { eventos, estado };
}

/**
 * Consulta simulada: genera un avance coherente y determinista a partir del
 * número de guía, útil para probar la Fase 2 antes de tener credenciales.
 */
function trackSimulated(guia) {
  const seed = crypto.createHash('sha1').update(String(guia || 'X')).digest();
  const dias = seed[0] % 4;
  // Fecha base fija del día (09:00 UTC) para que dos consultas el mismo día
  // generen los mismos eventos y la deduplicación por hash funcione.
  const base = new Date();
  base.setUTCHours(9, 0, 0, 0);
  const hoy = base.getTime();
  const hitos = [
    { estado: 'Registrado', descripcion: 'USPS en posesión del artículo', dias: 3 },
    { estado: 'Despachado', descripcion: 'Salida del centro de distribución', dias: 2 },
    { estado: 'En tránsito', descripcion: 'En tránsito al destino', dias: 1 },
    { estado: 'En reparto', descripcion: 'Fuera para entrega', dias: 0 }
  ];
  const eventos = hitos
    .filter((h) => h.dias >= dias)
    .map((h) => ({
      descripcion: h.descripcion + ' (simulado)',
      ubicacion: 'Miami, FL',
      ocurrido: new Date(hoy - h.dias * 86400000).toISOString(),
      codigo: h.estado,
      estado: h.estado
    }));
  const ultimo = eventos[eventos.length - 1];
  return { eventos, estado: ultimo ? ultimo.estado : 'Registrado' };
}

/** Punto de entrada único: respeta modo real/simulado y registra errores. */
async function track(guia) {
  const cfg = config();
  if (!guia) throw new Error('El envío no tiene número de guía para consultar');
  if (cfg.mode !== 'real' || !isConfigured()) {
    return Object.assign({ modo: 'simulado' }, trackSimulated(guia));
  }
  const result = await trackReal(cfg, guia);
  return Object.assign({ modo: 'real' }, result);
}

module.exports = {
  config,
  publicConfig,
  saveConfig,
  isConfigured,
  normalizeStatus,
  eventHash,
  track,
  trackSimulated
};
