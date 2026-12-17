'use strict';

/**
 * Sección Demos del CRM y backend del demo VozIA (llamadas con IA y voz
 * clonada). Todo corre en el mismo servidor Node del CRM: las claves viven en
 * la tabla settings y nunca se devuelven al navegador; las peticiones a
 * ElevenLabs y DeepSeek se proxyan desde aquí y el historial de análisis se
 * guarda por usuario en SQLite.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db } = require('./db');
const users = require('./users');
const ops = require('./ops');

const VOZIA_HTML = path.join(__dirname, 'demos', 'vozia', 'index.html');
const EL_BASE = String(process.env.VOZIA_ELEVENLABS_BASE || 'https://api.elevenlabs.io').replace(/\/+$/, '');
const DS_BASE = String(process.env.VOZIA_DEEPSEEK_BASE || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
const SETTING_EL = 'vozia_elevenlabs_key';
const SETTING_DS = 'vozia_deepseek_key';
const SETTING_DS_CRM = 'ai_key_deepseek';
const VOZIA_MAX_BODY = 24 * 1024 * 1024;
const HISTORY_LIMIT = 20;
const SENTIMIENTOS = new Set(['positivo', 'neutro', 'negativo']);
const URGENCIAS = new Set(['alta', 'media', 'baja']);

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? String(row.value || '').trim() : '';
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

function deleteSetting(key) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}

function maskKey(value) {
  const s = String(value || '');
  if (!s) return '';
  if (s.length <= 12) return '••••' + s.slice(-2);
  return s.slice(0, 3) + '…' + s.slice(-4);
}

function parseJson(raw, fallback) {
  try {
    const value = JSON.parse(raw);
    return value === null || value === undefined ? fallback : value;
  } catch (err) {
    return fallback;
  }
}

function txt(value, max) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  return s.length > max ? s.slice(0, max) : s;
}

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function listTxt(value, maxItems, maxLen) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxItems).map((item) => txt(item, maxLen)).filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Catálogo de proyectos y demos                                       */
/* ------------------------------------------------------------------ */

/** Estado de las claves que necesita VozIA (nunca devuelve la clave completa). */
function providerState() {
  const el = getSetting(SETTING_EL);
  const dsDemo = getSetting(SETTING_DS);
  const dsCrm = getSetting(SETTING_DS_CRM);
  const ds = dsDemo || dsCrm;
  return {
    elevenlabs: { configured: Boolean(el), masked: maskKey(el) },
    deepseek: {
      configured: Boolean(ds),
      masked: maskKey(ds),
      source: dsDemo ? 'demo' : (dsCrm ? 'crm' : '')
    }
  };
}

function canUse(session) {
  return Boolean(session && users.canAccess(session.user, ['demos']));
}

function canConfigure(session) {
  return Boolean(session && users.canAccess(session.user, ['demos', 'edit']));
}

function configView(session) {
  return Object.assign({
    ok: true,
    canConfigure: canConfigure(session),
    model: 'deepseek-chat'
  }, providerState());
}

function catalog(session) {
  const estado = providerState();
  const proveedores = [
    {
      key: 'elevenlabs',
      label: 'ElevenLabs',
      funcion: 'Voz clonada y síntesis de voz',
      configurado: estado.elevenlabs.configured,
      enmascarado: estado.elevenlabs.masked
    },
    {
      key: 'deepseek',
      label: 'DeepSeek',
      funcion: 'Conversación y estudio de mercado',
      configurado: estado.deepseek.configured,
      enmascarado: estado.deepseek.masked,
      origen: estado.deepseek.source
    }
  ];
  const proyectos = [{
    id: 'vozia',
    nombre: 'VozIA',
    categoria: 'IA y voz',
    icono: 'record_voice_over',
    estado: 'disponible',
    descripcion: 'Agente telefónico con inteligencia artificial y voz clonada autorizada. Atiende llamadas simuladas, responde con la voz elegida y convierte cada conversación en insights de mercado.',
    etiquetas: ['Voz clonada', 'Llamadas con IA', 'Estudio de mercado'],
    proveedores,
    preparacion: {
      lista: proveedores.every((p) => p.configurado),
      proveedores
    },
    demos: [{
      id: 'llamadas-voz-clonada',
      nombre: 'Llamadas con clon de voz IA',
      icono: 'call',
      descripcion: 'Simula una llamada entrante o deja que la IA haga de cliente. Escucha las respuestas con tu voz clonada, conversa por micrófono o texto y analiza la conversación al colgar.',
      capacidades: ['Voz clonada con ElevenLabs', 'Agente y cliente simulado con DeepSeek', 'Dictado por micrófono o texto', 'Estudio de mercado e historial'],
      pasos: [
        'Configura las claves de ElevenLabs y DeepSeek en el paso 1 del demo.',
        'Elige una voz de la cuenta o clona una con muestras autorizadas.',
        'Inicia la llamada y escribe, habla o usa la simulación automática.',
        'Analiza la conversación y revisa el historial guardado en tu usuario.'
      ],
      proveedores: ['elevenlabs', 'deepseek'],
      ruta: '/api/demos/vozia/'
    }]
  }];
  const totalDemos = proyectos.reduce((sum, p) => sum + p.demos.length, 0);
  const listos = proyectos.filter((p) => p.preparacion.lista).length;
  return {
    ok: true,
    proyectos,
    stats: {
      proyectos: proyectos.length,
      demos: totalDemos,
      listos,
      pendientes: proyectos.length - listos
    },
    puedeConfigurar: canConfigure(session)
  };
}

/* ------------------------------------------------------------------ */
/* Historial de análisis del demo VozIA (por usuario)                  */
/* ------------------------------------------------------------------ */

function sanitizeAnalysis(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  return {
    resumen: txt(a.resumen, 2000),
    sentimiento: SENTIMIENTOS.has(String(a.sentimiento)) ? String(a.sentimiento) : 'neutro',
    sentimiento_score: clampInt(a.sentimiento_score, -100, 100, 0),
    interes: clampInt(a.interes, 0, 100, 0),
    intencion: txt(a.intencion, 500),
    temas: listTxt(a.temas, 10, 300),
    objeciones: listTxt(a.objeciones, 10, 300),
    oportunidades: listTxt(a.oportunidades, 10, 300),
    palabras_clave: listTxt(a.palabras_clave, 10, 300),
    presupuesto: txt(a.presupuesto, 300),
    urgencia: URGENCIAS.has(String(a.urgencia)) ? String(a.urgencia) : 'media',
    proxima_accion: txt(a.proxima_accion, 500)
  };
}

function sanitizeTranscript(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).map((m) => ({
    role: m && m.role === 'agent' ? 'agent' : 'caller',
    text: txt(m && m.text, 4000)
  })).filter((m) => m.text);
}

function historyItem(row) {
  return {
    id: row.id,
    createdAt: Number(row.created_at) || 0,
    agentName: row.agent_name || '',
    duration: Number(row.duration) || 0,
    turns: Number(row.turns) || 0,
    source: row.source === 'sample' ? 'sample' : 'call',
    transcript: parseJson(row.transcript, []),
    analysis: parseJson(row.analysis, {})
  };
}

function historyFor(userId) {
  return db.prepare(
    `SELECT * FROM demo_vozia_historial WHERE user_id = ?
     ORDER BY created_at DESC, rowid DESC LIMIT ${HISTORY_LIMIT}`
  ).all(String(userId || '')).map(historyItem);
}

async function historyHandler(req, res, session, helpers) {
  const { json, readRaw } = helpers;
  const actor = session.user;
  const userId = String(actor.id || actor.usuario || '');
  if (req.method === 'GET') {
    return json(res, 200, { ok: true, items: historyFor(userId) });
  }
  if (req.method === 'DELETE') {
    const deleted = Number(db.prepare('DELETE FROM demo_vozia_historial WHERE user_id = ?').run(userId).changes) || 0;
    return json(res, 200, { ok: true, deleted });
  }
  if (req.method === 'POST') {
    const raw = await readRaw(req, 2 * 1024 * 1024);
    let p;
    try {
      p = JSON.parse(raw.toString('utf8') || '{}');
    } catch (err) {
      return json(res, 400, { error: 'JSON inválido' });
    }
    if (!p || typeof p !== 'object' || !p.analysis || typeof p.analysis !== 'object' || Array.isArray(p.analysis)) {
      return json(res, 400, { error: 'Falta el análisis de la llamada' });
    }
    const now = Date.now();
    const createdAt = Number.isFinite(Number(p.createdAt)) && Number(p.createdAt) > 0
      ? Math.round(Number(p.createdAt)) : now;
    const id = 'VZ-' + now.toString(36).toUpperCase() + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const transcript = sanitizeTranscript(p.transcript);
    const analysis = sanitizeAnalysis(p.analysis);
    const source = p.source === 'sample' ? 'sample' : 'call';
    const agentName = txt(p.agentName, 80);
    const duration = clampInt(p.duration, 0, 86400, 0);
    const turns = clampInt(p.turns, 0, 500, transcript.length);
    db.prepare(`INSERT INTO demo_vozia_historial
                  (id, user_id, user_name, created_at, source, agent_name, duration, turns, transcript, analysis)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, userId, txt(actor.nombre || actor.usuario, 120), createdAt, source, agentName, duration,
        turns, JSON.stringify(transcript), JSON.stringify(analysis));
    db.prepare(`DELETE FROM demo_vozia_historial WHERE user_id = ? AND id NOT IN
                (SELECT id FROM demo_vozia_historial WHERE user_id = ?
                 ORDER BY created_at DESC, rowid DESC LIMIT ${HISTORY_LIMIT})`).run(userId, userId);
    const row = db.prepare('SELECT * FROM demo_vozia_historial WHERE id = ?').get(id);
    return json(res, 200, { ok: true, item: historyItem(row) });
  }
  return json(res, 405, { error: 'Método no permitido' });
}

/* ------------------------------------------------------------------ */
/* Proxy hacia ElevenLabs y DeepSeek                                   */
/* ------------------------------------------------------------------ */

function noKey(res, json, provider, detail) {
  return json(res, 400, {
    error: `Falta configurar la API key de ${provider} en el demo`,
    detail
  });
}

async function forward(res, json, opts) {
  let upstream;
  let body;
  try {
    upstream = await fetch(opts.url, {
      method: opts.method,
      headers: opts.headers,
      body: opts.body,
      signal: AbortSignal.timeout(opts.timeoutMs)
    });
    body = Buffer.from(await upstream.arrayBuffer());
  } catch (err) {
    const text = String((err && (err.name + ' ' + err.message)) || err);
    if (/timeout|abort/i.test(text)) {
      const msg = `${opts.provider} tardó demasiado en responder. Intenta de nuevo.`;
      return json(res, 504, { error: msg, detail: msg });
    }
    const msg = `No se pudo conectar con ${opts.provider}: ${(err && err.message) || err}`;
    return json(res, 502, { error: msg, detail: msg });
  }
  const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
  res.writeHead(upstream.status, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  return res.end(body);
}

async function elevenLabsProxy(req, res, url, session, helpers) {
  const { json, readRaw } = helpers;
  let sub;
  try {
    sub = decodeURIComponent(url.pathname.slice('/api/demos/vozia/elevenlabs/'.length));
  } catch (err) {
    return json(res, 400, { error: 'Ruta inválida' });
  }
  const method = req.method;
  const ttsMatch = sub.match(/^v1\/text-to-speech\/([A-Za-z0-9_-]{1,80})$/);
  const esSuscripcion = method === 'GET' && sub === 'v1/user/subscription';
  const esVoces = method === 'GET' && sub === 'v1/voices';
  const esClonar = method === 'POST' && sub === 'v1/voices/add';
  const esTts = method === 'POST' && Boolean(ttsMatch);
  if (!esSuscripcion && !esVoces && !esClonar && !esTts) {
    return json(res, 404, { error: 'Ruta de ElevenLabs no permitida para el demo' });
  }

  const key = getSetting(SETTING_EL);
  if (!key) {
    return noKey(res, json, 'ElevenLabs',
      'Falta configurar la API key de ElevenLabs. Escríbela en el paso 1 del demo y pulsa «Probar».');
  }

  const headers = { 'xi-api-key': key, Accept: req.headers.accept || '*/*' };
  let target = '';
  let body = null;
  let timeoutMs = 60000;

  if (esSuscripcion) {
    target = EL_BASE + '/v1/user/subscription';
  } else if (esVoces) {
    target = EL_BASE + '/v1/voices';
  } else if (esClonar) {
    target = EL_BASE + '/v1/voices/add';
    body = await readRaw(req, VOZIA_MAX_BODY);
    if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];
    timeoutMs = 240000;
  } else {
    const format = String(url.searchParams.get('output_format') || 'mp3_44100_128');
    const safeFormat = /^mp3_\d{2}_\d{5}$/.test(format) ? format : 'mp3_44100_128';
    target = EL_BASE + '/v1/text-to-speech/' + encodeURIComponent(ttsMatch[1]) + '?output_format=' + safeFormat;
    body = await readRaw(req, 1024 * 1024);
    headers['Content-Type'] = req.headers['content-type'] || 'application/json';
    timeoutMs = 90000;
  }
  return forward(res, json, { url: target, method, headers, body, timeoutMs, provider: 'ElevenLabs' });
}

async function deepseekProxy(req, res, url, session, helpers) {
  const { json, readRaw } = helpers;
  let sub;
  try {
    sub = decodeURIComponent(url.pathname.slice('/api/demos/vozia/deepseek/'.length));
  } catch (err) {
    return json(res, 400, { error: 'Ruta inválida' });
  }
  if (req.method !== 'POST' || sub !== 'chat/completions') {
    return json(res, 404, { error: 'Ruta de DeepSeek no permitida para el demo' });
  }
  const key = getSetting(SETTING_DS) || getSetting(SETTING_DS_CRM);
  if (!key) {
    return noKey(res, json, 'DeepSeek',
      'Falta configurar la API key de DeepSeek. Escríbela en el paso 1 del demo y pulsa «Probar».');
  }
  const body = await readRaw(req, 1024 * 1024);
  const headers = {
    Authorization: 'Bearer ' + key,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };
  return forward(res, json, {
    url: DS_BASE + '/chat/completions',
    method: 'POST',
    headers,
    body,
    timeoutMs: 150000,
    provider: 'DeepSeek'
  });
}

/* ------------------------------------------------------------------ */
/* Configuración de claves del demo                                    */
/* ------------------------------------------------------------------ */

async function saveConfig(req, res, session, helpers) {
  const { json, readRaw } = helpers;
  if (!canConfigure(session)) {
    return json(res, 403, { error: 'No tienes permiso para configurar las APIs del demo' });
  }
  const raw = await readRaw(req, 32 * 1024);
  let p;
  try {
    p = JSON.parse(raw.toString('utf8') || '{}') || {};
  } catch (err) {
    return json(res, 400, { error: 'JSON inválido' });
  }
  const cambios = [];
  for (const [field, setting, label] of [
    ['elevenlabsKey', SETTING_EL, 'ElevenLabs'],
    ['deepseekKey', SETTING_DS, 'DeepSeek']
  ]) {
    if (p[field] === undefined) continue;
    if (typeof p[field] !== 'string') return json(res, 400, { error: `La clave de ${label} no es válida` });
    const value = p[field].trim();
    if (!value) continue;
    if (value.length > 300 || /\s/.test(value)) {
      return json(res, 400, { error: `La clave de ${label} no es válida` });
    }
    setSetting(setting, value);
    cambios.push(`clave de ${label} actualizada`);
  }
  if (p.clearElevenlabs === true) {
    deleteSetting(SETTING_EL);
    cambios.push('clave de ElevenLabs borrada');
  }
  if (p.clearDeepseek === true) {
    deleteSetting(SETTING_DS);
    cambios.push('clave de DeepSeek borrada');
  }
  if (cambios.length) ops.logAudit(session.user, 'configurar', 'demo_vozia', 'vozia', cambios.join(', '));
  return json(res, 200, configView(session));
}

/* ------------------------------------------------------------------ */
/* Punto de entrada HTTP (/api/demos/...)                              */
/* ------------------------------------------------------------------ */

async function handle(req, res, url, session, helpers) {
  const { json } = helpers;
  const pathname = url.pathname;

  if (!session || !session.user) return json(res, 400, { error: 'Sesión no válida' });
  if (!canUse(session)) return json(res, 403, { error: 'No tienes permiso para abrir la sección Demos' });

  if (pathname === '/api/demos/vozia' || pathname === '/api/demos/vozia/' || pathname === '/api/demos/vozia/index.html') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Método no permitido' });
    let html;
    try {
      html = fs.readFileSync(VOZIA_HTML);
    } catch (err) {
      return json(res, 404, { error: 'El demo VozIA no está instalado en el servidor' });
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': html.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin'
    });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }

  if (pathname === '/api/demos/vozia/config') {
    if (req.method === 'GET') return json(res, 200, configView(session));
    if (req.method === 'POST') return saveConfig(req, res, session, helpers);
    return json(res, 405, { error: 'Método no permitido' });
  }

  if (pathname === '/api/demos/vozia/history') {
    return historyHandler(req, res, session, helpers);
  }

  if (pathname.startsWith('/api/demos/vozia/elevenlabs/')) {
    return elevenLabsProxy(req, res, url, session, helpers);
  }

  if (pathname.startsWith('/api/demos/vozia/deepseek/')) {
    return deepseekProxy(req, res, url, session, helpers);
  }

  return json(res, 404, { error: 'Ruta de demo no encontrada' });
}

module.exports = {
  handle,
  catalog,
  configView,
  providerState
};
