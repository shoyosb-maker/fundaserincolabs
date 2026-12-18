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
const SETTING_AGENT = 'vozia_agents_agent_id';
const SETTING_AGENT_PHONE = 'vozia_agents_phone_number';
const SETTING_AGENT_PHONE_ID = 'vozia_agents_phone_number_id';
const SETTING_AGENT_VOICE = 'vozia_agents_voice_id';
const SETTING_AGENT_VOICE_NAME = 'vozia_agents_voice_name';
const AGENT_DEFAULT_NAME = 'Sofía';
const CONVERSATION_ID_RE = /^[A-Za-z0-9_-]{6,120}$/;
const OUTBOUND_COOLDOWN_MS = 15000;
const VOZIA_MAX_BODY = 24 * 1024 * 1024;
const HISTORY_LIMIT = 20;
const SENTIMIENTOS = new Set(['positivo', 'neutro', 'negativo']);
const URGENCIAS = new Set(['alta', 'media', 'baja']);
const outboundLastCall = new Map();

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

function agentState() {
  const key = getSetting(SETTING_EL);
  const agentId = getSetting(SETTING_AGENT);
  const phoneNumber = getSetting(SETTING_AGENT_PHONE);
  const phoneNumberId = getSetting(SETTING_AGENT_PHONE_ID);
  const voiceId = getSetting(SETTING_AGENT_VOICE);
  const voiceName = getSetting(SETTING_AGENT_VOICE_NAME);
  return {
    hasKey: Boolean(key),
    hasAgent: Boolean(agentId),
    hasPhoneNumber: Boolean(phoneNumber),
    configured: Boolean(key && agentId && phoneNumber),
    agentId,
    phoneNumber,
    phoneNumberId,
    voiceId,
    voiceName
  };
}

function telephonyPublic() {
  const a = agentState();
  return {
    configured: a.configured,
    agentConfigured: a.hasAgent,
    phoneConfigured: a.hasPhoneNumber,
    agentName: AGENT_DEFAULT_NAME,
    phoneNumber: a.phoneNumber,
    voiceName: a.voiceName || 'Estefania · Colombia',
    provider: 'Telefonía + Modelo de voz IA'
  };
}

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
    },
    agents: telephonyPublic()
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
      label: 'Modelo de voz IA',
      funcion: 'Voz y síntesis de voz',
      configurado: estado.elevenlabs.configured,
      enmascarado: estado.elevenlabs.masked
    },
    {
      key: 'deepseek',
      label: 'Modelo neural',
      funcion: 'Conversación y estudio de mercado',
      configurado: estado.deepseek.configured,
      enmascarado: estado.deepseek.masked,
      origen: estado.deepseek.source
    },
    {
      key: 'telefonia',
      label: 'Teléfono',
      funcion: 'Llamadas reales, transcripción y voz IA',
      configurado: estado.agents.configured,
      enmascarado: estado.agents.phoneNumber ? 'Número ' + estado.agents.phoneNumber : 'Pendiente importar número'
    }
  ];
  const proyectos = [{
    id: 'vozia',
    nombre: 'VozIA',
    categoria: 'IA y voz',
    icono: 'record_voice_over',
    estado: 'disponible',
    descripcion: 'Agente telefónico con inteligencia artificial y voz femenina colombiana. Atiende llamadas reales por teléfono, transcribe cada conversación y la convierte en insights de mercado.',
    etiquetas: ['Voz clonada', 'Llamadas reales', 'Teléfono', 'Estudio de mercado'],
    proveedores,
    preparacion: {
      lista: proveedores.every((p) => p.configurado),
      proveedores
    },
    demos: [{
      id: 'llamadas-voz-clonada',
      nombre: 'Llamadas con clon de voz IA',
      icono: 'call',
      descripcion: 'Recibe llamadas reales en el número de demostración o deja que Sofía te llame por teléfono. Obtén la transcripción de cada llamada y analízala con el modelo neural.',
      capacidades: ['Llamadas telefónicas reales con IA', 'Voz femenina colombiana natural', 'Llamadas salientes de prueba desde el CRM', 'Transcripción automática y análisis con IA'],
      pasos: [
        'Llama al número de demostración que aparece en la tarjeta de llamada real o escribe tu número y pulsa «Llamar».',
        'Habla con Sofía; la IA atiende la llamada y transcribe la conversación.',
        'Vuelve al CRM y pulsa «Actualizar llamadas» para ver la transcripción.',
        'Analiza la llamada con el modelo neural y revisa el historial guardado en tu usuario.'
      ],
      proveedores: ['elevenlabs', 'telefonia', 'deepseek'],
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

function sanitizeDatosPersona(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const val = (v, max) => txt(v, max);
  return {
    nombre_completo: val(p.nombre_completo !== undefined ? p.nombre_completo : p.nombre, 200),
    cedula: val(p.cedula !== undefined ? p.cedula : (p.documento !== undefined ? p.documento : p.documento_cedula), 80),
    telefono: val(p.telefono !== undefined ? p.telefono : p.telefonos, 120),
    correo: val(p.correo !== undefined ? p.correo : (p.email !== undefined ? p.email : p.correo_electronico), 200),
    empresa: val(p.empresa !== undefined ? p.empresa : p.negocio, 200),
    cargo: val(p.cargo !== undefined ? p.cargo : p.rol, 120),
    ciudad: val(p.ciudad !== undefined ? p.ciudad : p.municipio, 120),
    direccion: val(p.direccion, 300),
    lugar_residencia: val(p.lugar_residencia !== undefined ? p.lugar_residencia : (p.sitio_vive !== undefined ? p.sitio_vive : p.sitio_donde_vive), 300),
    estrato_socioeconomico: val(p.estrato_socioeconomico !== undefined ? p.estrato_socioeconomico : p.estrato, 150),
    sector_socioeconomico: val(p.sector_socioeconomico !== undefined ? p.sector_socioeconomico : p.sector, 200)
  };
}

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
    proxima_accion: txt(a.proxima_accion, 500),
    datos_persona: sanitizeDatosPersona(a.datos_persona),
    analisis_persona: txt(a.analisis_persona !== undefined ? a.analisis_persona : (a.analisis_de_persona !== undefined ? a.analisis_de_persona : a.perfil_persona), 4000),
    datos_a_tener_en_cuenta: listTxt(a.datos_a_tener_en_cuenta !== undefined ? a.datos_a_tener_en_cuenta : (a.datos_tener_en_cuenta !== undefined ? a.datos_tener_en_cuenta : a.observaciones), 20, 500),
    datos_faltantes: listTxt(a.datos_faltantes !== undefined ? a.datos_faltantes : a.datos_no_mencionados, 20, 300)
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
    source: row.source === 'sample' ? 'sample' : (row.source === 'real' ? 'real' : 'call'),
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
    const source = p.source === 'sample' ? 'sample' : (p.source === 'real' ? 'real' : 'call');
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
      const msg = 'El servicio de IA tardó demasiado en responder. Intenta de nuevo.';
      return json(res, 504, { error: msg, detail: msg });
    }
    const msg = `No se pudo conectar con el servicio de IA: ${(err && err.message) || err}`;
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
    return json(res, 404, { error: 'Ruta del modelo de voz IA no permitida para el demo' });
  }

  const key = getSetting(SETTING_EL);
  if (!key) {
    return noKey(res, json, 'modelo de voz IA',
      'Falta configurar el modelo de voz IA en el servidor del CRM.');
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
  return forward(res, json, { url: target, method, headers, body, timeoutMs, provider: 'Modelo de voz IA' });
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
    return json(res, 404, { error: 'Ruta del modelo neural no permitida para el demo' });
  }
  const key = getSetting(SETTING_DS) || getSetting(SETTING_DS_CRM);
  if (!key) {
    return noKey(res, json, 'modelo neural',
      'Falta configurar el modelo neural en el servidor del CRM.');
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
    provider: 'Modelo neural'
  });
}

/* ------------------------------------------------------------------ */
/* ElevenLabs Agents: llamadas reales y transcripciones                */
/* ------------------------------------------------------------------ */

function agentRequestError(message, code, status) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  return err;
}

async function elevenJson(method, apiPath, { body, timeoutMs = 60000 } = {}) {
  const key = getSetting(SETTING_EL);
  if (!key) {
    throw agentRequestError('Falta configurar el modelo de voz IA en el servidor del CRM.', 'NO_KEY', 400);
  }
  let upstream;
  let raw;
  try {
    upstream = await fetch(EL_BASE + apiPath, {
      method,
      headers: Object.assign(
        { 'xi-api-key': key, Accept: 'application/json' },
        body !== undefined ? { 'Content-Type': 'application/json' } : {}
      ),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs)
    });
    raw = await upstream.text();
  } catch (err) {
    const text = String((err && (err.name + ' ' + err.message)) || err);
    if (/timeout|abort/i.test(text)) {
      throw agentRequestError('El modelo de voz IA tardó demasiado en responder. Intenta de nuevo.', 'TIMEOUT', 504);
    }
    throw agentRequestError('No se pudo conectar con el modelo de voz IA: ' + ((err && err.message) || err), 'UNAVAILABLE', 502);
  }
  let data = null;
  if (raw) {
    try { data = JSON.parse(raw); } catch (err) { data = null; }
  }
  if (!upstream.ok) {
    let detail = '';
    if (data && typeof data === 'object') {
      if (typeof data.detail === 'string') detail = data.detail;
      else if (data.detail && typeof data.detail === 'object') detail = data.detail.message || data.detail.type || '';
      else detail = data.message || '';
    }
    if (!detail) detail = raw ? raw.slice(0, 300) : '';
    throw agentRequestError(detail || `El modelo de voz IA respondió con error ${upstream.status}`, 'ELEVENLABS_ERROR', upstream.status);
  }
  return data && typeof data === 'object' ? data : {};
}

function agentError(res, json, err, fallback) {
  const code = err && err.code;
  let status = 502;
  if (code === 'NO_KEY') status = 400;
  else if (code === 'TIMEOUT') status = 504;
  else if (code === 'ELEVENLABS_ERROR' && err.status === 404) status = 404;
  else if (code === 'ELEVENLABS_ERROR' && (err.status === 401 || err.status === 403)) status = 502;
  const message = (err && err.message) || fallback || 'No se pudo completar la consulta al modelo de voz IA.';
  return json(res, status, { error: message, detail: message });
}

function conversationChannel(source, userPhone, agentPhone) {
  const src = String(source || '').toLowerCase();
  if (['twilio', 'sip_trunk', 'exotel', 'genesys', 'avaya', 'audiocodes'].includes(src)) return 'phone';
  if (src === 'widget' || /_sdk$/.test(src)) return 'web';
  return (userPhone || agentPhone) ? 'phone' : 'web';
}

function mapConversationSummary(c) {
  const raw = c && typeof c === 'object' ? c : {};
  const source = txt(raw.conversation_initiation_source, 40);
  const userPhone = txt(raw.user_phone_number, 40);
  const agentPhone = txt(raw.agent_phone_number, 40);
  return {
    id: txt(raw.conversation_id, 120),
    agentId: txt(raw.agent_id, 120),
    agentName: txt(raw.agent_name, 120) || AGENT_DEFAULT_NAME,
    createdAt: (Number(raw.start_time_unix_secs) || 0) * 1000,
    duration: clampInt(raw.call_duration_secs, 0, 86400, 0),
    turns: clampInt(raw.message_count, 0, 500, 0),
    status: txt(raw.status, 30) || 'unknown',
    successful: ['success', 'failure', 'unknown'].includes(raw.call_successful) ? raw.call_successful : 'unknown',
    direction: raw.direction === 'outbound' ? 'outbound' : 'inbound',
    source,
    channel: conversationChannel(source, userPhone, agentPhone),
    userPhoneNumber: userPhone,
    agentPhoneNumber: agentPhone,
    summary: txt(raw.transcript_summary, 1200),
    title: txt(raw.call_summary_title, 200),
    language: txt(raw.main_language, 20)
  };
}

function mapConversationDetail(data, cfg) {
  const raw = data && typeof data === 'object' ? data : {};
  const meta = raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {};
  const phoneCall = meta.phone_call && typeof meta.phone_call === 'object' ? meta.phone_call : {};
  const analysis = raw.analysis && typeof raw.analysis === 'object' ? raw.analysis : {};
  const source = txt(meta.conversation_initiation_source, 40);
  const userPhone = txt(phoneCall.external_number || phoneCall.user_phone_number || phoneCall.from || raw.user_phone_number || '', 40);
  const agentPhone = txt(phoneCall.called_number || phoneCall.agent_phone_number || phoneCall.to || raw.agent_phone_number || cfg.phoneNumber || '', 40);
  const transcript = sanitizeTranscript((Array.isArray(raw.transcript) ? raw.transcript : []).map((m) => ({
    role: m && m.role === 'agent' ? 'agent' : 'caller',
    text: m && (m.message || m.original_message || '')
  })));
  return {
    id: txt(raw.conversation_id, 120),
    agentId: txt(raw.agent_id, 120),
    agentName: txt(raw.agent_name, 120) || AGENT_DEFAULT_NAME,
    createdAt: (Number(meta.start_time_unix_secs) || 0) * 1000,
    duration: clampInt(meta.call_duration_secs, 0, 86400, 0),
    turns: transcript.length,
    status: txt(raw.status, 30) || 'unknown',
    successful: ['success', 'failure', 'unknown'].includes(analysis.call_successful) ? analysis.call_successful : 'unknown',
    direction: meta.direction === 'outbound' || phoneCall.direction === 'outbound' ? 'outbound' : 'inbound',
    source,
    channel: conversationChannel(source, userPhone, agentPhone),
    userPhoneNumber: userPhone,
    agentPhoneNumber: agentPhone,
    summary: txt(analysis.transcript_summary || raw.transcript_summary || '', 1200),
    title: txt(analysis.call_summary_title || raw.call_summary_title || '', 200),
    language: txt(meta.main_language, 20),
    transcript
  };
}

async function agentCallsList(req, res, url, session, helpers) {
  const { json } = helpers;
  const cfg = agentState();
  if (!cfg.hasKey) {
    return json(res, 400, {
      error: 'Falta configurar el modelo de voz IA en el servidor del CRM.',
      code: 'missing_key'
    });
  }
  if (!cfg.hasAgent) {
    return json(res, 400, {
      error: 'Falta configurar el agente de llamadas reales en el servidor del CRM.',
      code: 'missing_agent'
    });
  }
  const limit = clampInt(url.searchParams.get('limit'), 1, 50, 30);
  const params = new URLSearchParams({
    agent_id: cfg.agentId,
    page_size: String(limit),
    summary_mode: 'include'
  });
  try {
    const data = await elevenJson('GET', '/v1/convai/conversations?' + params.toString());
    const items = (Array.isArray(data.conversations) ? data.conversations : [])
      .map(mapConversationSummary)
      .filter((item) => item.id && CONVERSATION_ID_RE.test(item.id));
    return json(res, 200, {
      ok: true,
      items,
      telephony: telephonyPublic(),
      hasMore: Boolean(data.has_more),
      nextCursor: data.next_cursor || null
    });
  } catch (err) {
    return agentError(res, json, err, 'No se pudieron cargar las llamadas reales.');
  }
}

async function agentCallDetail(req, res, conversationId, session, helpers) {
  const { json } = helpers;
  if (!CONVERSATION_ID_RE.test(conversationId)) {
    return json(res, 400, { error: 'Identificador de llamada inválido' });
  }
  const cfg = agentState();
  if (!cfg.hasKey) {
    return json(res, 400, { error: 'Falta configurar el modelo de voz IA en el servidor del CRM.' });
  }
  if (!cfg.hasAgent) {
    return json(res, 400, { error: 'Falta configurar el agente de llamadas reales en el servidor del CRM.' });
  }
  try {
    const data = await elevenJson('GET', '/v1/convai/conversations/' + encodeURIComponent(conversationId));
    if (data.agent_id && cfg.agentId && data.agent_id !== cfg.agentId) {
      return json(res, 404, { error: 'La llamada no pertenece al agente configurado en el CRM' });
    }
    return json(res, 200, { ok: true, call: mapConversationDetail(data, cfg), telephony: telephonyPublic() });
  } catch (err) {
    return agentError(res, json, err, 'No se pudo cargar la transcripción de la llamada.');
  }
}

async function agentCallDelete(req, res, conversationId, session, helpers) {
  const { json } = helpers;
  if (!canConfigure(session)) {
    return json(res, 403, { error: 'No tienes permiso para eliminar llamadas desde el demo' });
  }
  if (!CONVERSATION_ID_RE.test(conversationId)) {
    return json(res, 400, { error: 'Identificador de llamada inválido' });
  }
  const cfg = agentState();
  if (!cfg.hasKey) {
    return json(res, 400, { error: 'Falta configurar el modelo de voz IA en el servidor del CRM.' });
  }
  if (!cfg.hasAgent) {
    return json(res, 400, { error: 'Falta configurar el agente de llamadas reales en el servidor del CRM.' });
  }
  const apiPath = '/v1/convai/conversations/' + encodeURIComponent(conversationId);
  try {
    const data = await elevenJson('GET', apiPath);
    if (data.agent_id && cfg.agentId && data.agent_id !== cfg.agentId) {
      return json(res, 404, { error: 'La llamada no pertenece al agente configurado en el CRM' });
    }
  } catch (err) {
    return agentError(res, json, err, 'No se pudo verificar la llamada antes de eliminarla.');
  }
  try {
    await elevenJson('DELETE', apiPath);
    return json(res, 200, { ok: true, eliminada: conversationId, deletedId: conversationId });
  } catch (err) {
    return agentError(res, json, err, 'No se pudo eliminar la llamada.');
  }
}

function normalizeDialNumber(value) {
  let s = String(value || '').trim().replace(/[\s().-]/g, '');
  if (!s || /[^\d+]/.test(s)) return '';
  if (s.startsWith('00')) s = '+' + s.slice(2);
  else if (!s.startsWith('+')) s = '+' + s;
  return /^\+[1-9]\d{6,14}$/.test(s) ? s : '';
}

async function agentOutboundCall(req, res, session, helpers) {
  const { json, readRaw } = helpers;
  if (!canConfigure(session)) {
    return json(res, 403, { error: 'No tienes permiso para lanzar llamadas desde el demo' });
  }
  const cfg = agentState();
  if (!cfg.hasKey) {
    return json(res, 400, { error: 'Falta configurar el modelo de voz IA en el servidor del CRM.' });
  }
  if (!cfg.hasAgent || !cfg.phoneNumberId) {
    return json(res, 400, { error: 'Falta configurar el agente y el número de prueba en el servidor del CRM.' });
  }
  const raw = await readRaw(req, 8 * 1024);
  let payload;
  try {
    payload = JSON.parse(raw.toString('utf8') || '{}') || {};
  } catch (err) {
    return json(res, 400, { error: 'JSON inválido' });
  }
  const toNumber = normalizeDialNumber(payload.toNumber !== undefined ? payload.toNumber : payload.phoneNumber);
  if (!toNumber) {
    return json(res, 400, { error: 'Escribe un número destino válido en formato internacional. Ejemplo: +573001234567.' });
  }
  if (cfg.phoneNumber && toNumber === normalizeDialNumber(cfg.phoneNumber)) {
    return json(res, 400, { error: 'El número destino no puede ser el mismo número de prueba.' });
  }
  const actorId = String((session.user && (session.user.id || session.user.usuario)) || 'demo');
  const now = Date.now();
  const last = outboundLastCall.get(actorId) || 0;
  if (now - last < OUTBOUND_COOLDOWN_MS) {
    const wait = Math.ceil((OUTBOUND_COOLDOWN_MS - (now - last)) / 1000);
    return json(res, 429, { error: `Espera ${wait} segundo${wait === 1 ? '' : 's'} antes de lanzar otra llamada.` });
  }
  outboundLastCall.set(actorId, now);
  try {
    const data = await elevenJson('POST', '/v1/convai/twilio/outbound-call', {
      body: {
        agent_id: cfg.agentId,
        agent_phone_number_id: cfg.phoneNumberId,
        to_number: toNumber,
        telephony_call_config: { ringing_timeout_secs: 45 }
      },
      timeoutMs: 30000
    });
    if (data.success === false) {
      outboundLastCall.delete(actorId);
      const message = data.message || 'El modelo de voz IA no pudo iniciar la llamada';
      return json(res, 502, { error: message, detail: message });
    }
    if (ops && typeof ops.logAudit === 'function') {
      ops.logAudit(session.user, 'llamar', 'demo_vozia', 'vozia', 'llamada saliente de prueba lanzada');
    }
    return json(res, 200, {
      ok: true,
      success: true,
      message: data.message || 'Llamada iniciada',
      conversationId: txt(data.conversation_id, 120),
      callSid: txt(data.callSid, 120),
      toNumber,
      fromNumber: cfg.phoneNumber || '',
      telephony: telephonyPublic()
    });
  } catch (err) {
    outboundLastCall.delete(actorId);
    return agentError(res, json, err, 'No se pudo iniciar la llamada de prueba.');
  }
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
  for (const [field, setting, label, validate] of [
    ['agentId', SETTING_AGENT, 'ID del agente de ElevenLabs', (v) => /^agent_[A-Za-z0-9_-]{6,120}$/.test(v)],
    ['agentPhoneNumber', SETTING_AGENT_PHONE, 'número de teléfono', (v) => /^\+[1-9]\d{6,15}$/.test(v)],
    ['agentPhoneNumberId', SETTING_AGENT_PHONE_ID, 'ID del número de ElevenLabs', (v) => /^[A-Za-z0-9_-]{6,120}$/.test(v)],
    ['agentVoiceId', SETTING_AGENT_VOICE, 'ID de la voz del agente', (v) => /^[A-Za-z0-9_-]{6,80}$/.test(v)],
    ['agentVoiceName', SETTING_AGENT_VOICE_NAME, 'nombre de la voz del agente', (v) => v.length <= 80 && !/[\u0000-\u001f]/.test(v)]
  ]) {
    if (p[field] === undefined) continue;
    if (typeof p[field] !== 'string') return json(res, 400, { error: `El ${label} no es válido` });
    const value = p[field].trim();
    if (!value) continue;
    if (!validate(value)) return json(res, 400, { error: `El ${label} no es válido` });
    setSetting(setting, value);
    cambios.push(`${label} actualizado`);
  }
  if (p.clearElevenlabs === true) {
    deleteSetting(SETTING_EL);
    cambios.push('clave de ElevenLabs borrada');
  }
  if (p.clearDeepseek === true) {
    deleteSetting(SETTING_DS);
    cambios.push('clave de DeepSeek borrada');
  }
  if (p.clearTelephony === true) {
    for (const setting of [SETTING_AGENT, SETTING_AGENT_PHONE, SETTING_AGENT_PHONE_ID, SETTING_AGENT_VOICE, SETTING_AGENT_VOICE_NAME]) {
      deleteSetting(setting);
    }
    cambios.push('configuración telefónica borrada');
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

  if (pathname === '/api/demos/vozia/agents') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Método no permitido' });
    return json(res, 200, { ok: true, telephony: telephonyPublic() });
  }

  if (pathname === '/api/demos/vozia/agents/call') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    return agentOutboundCall(req, res, session, helpers);
  }

  if (pathname === '/api/demos/vozia/agents/calls') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Método no permitido' });
    return agentCallsList(req, res, url, session, helpers);
  }

  const callPrefix = '/api/demos/vozia/agents/calls/';
  if (pathname.startsWith(callPrefix)) {
    if (req.method !== 'GET' && req.method !== 'DELETE') return json(res, 405, { error: 'Método no permitido' });
    let conversationId;
    try {
      conversationId = decodeURIComponent(pathname.slice(callPrefix.length));
    } catch (err) {
      return json(res, 400, { error: 'Identificador de llamada inválido' });
    }
    if (req.method === 'DELETE') return agentCallDelete(req, res, conversationId, session, helpers);
    return agentCallDetail(req, res, conversationId, session, helpers);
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
