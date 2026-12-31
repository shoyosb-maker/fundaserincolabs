'use strict';

/**
 * Lógica de negocio del CRM. Cada función recibe el payload del cliente
 * y devuelve objetos planos serializables a JSON.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const { db, DB_PATH } = require('./db');
const users = require('./users');
const loginlog = require('./loginlog');
const activitylog = require('./activitylog');
const ai = require('./ai');
const emailer = require('./email');
const voice = require('./voice');
const ops = require('./ops');
const csvimport = require('./csvimport');
const transaccional = require('./transaccional');
const meta = require('./meta');
const insights = require('./insights');
const demos = require('./demos');

const VERSION = '1.0.0';

/** Marca de la build actual (mtime de index.html) para avisar de versiones nuevas. */
const BUILD = (function () {
  const candidates = [
    path.join(__dirname, '..', 'repo', 'index.html'),
    path.join(__dirname, '..', 'index.html'),
    '/var/www/crm-fundaserinco/index.html',
    __filename
  ];
  let marca = 0;
  for (const archivo of candidates) {
    try { marca = Math.max(marca, Math.round(fs.statSync(archivo).mtimeMs)); } catch (err) { /* ruta no presente */ }
  }
  return marca ? String(marca) : VERSION;
})();

/* ------------------------------------------------------------------ */
/* Archivos adjuntos (chat de IA y conversaciones)                     */
/* ------------------------------------------------------------------ */

const FILES_DIR = process.env.FILES_DIR || path.join(path.dirname(DB_PATH), 'files');

fs.mkdirSync(FILES_DIR, { recursive: true });

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_FILE_BYTES = 12 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function nowIso() {
  return new Date().toISOString();
}

function todayIso() {
  return nowIso().slice(0, 10);
}

function text(value, max) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  return max && s.length > max ? s.slice(0, max) : s;
}

/** Error de validación: la API responde 400 con el mensaje tal cual. */
function errorValidacion(mensaje) {
  const err = new Error(mensaje);
  err.status = 400;
  throw err;
}

function dateOnly(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const d = new Date(s.length === 10 ? s + 'T12:00:00' : s);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  const a = new Date(fromIso);
  const b = new Date(toIso);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** Siguiente id numérico de una tabla: PED-1, PED-2, ... */
function nextId(table, prefix, startAt) {
  const rows = db.prepare(`SELECT id FROM ${table}`).all();
  let max = startAt ? startAt - 1 : 0;
  for (const row of rows) {
    const match = String(row.id || '').match(/(\d+)$/);
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `${prefix}-${max + 1}`;
}

/* ------------------------------------------------------------------ */
/* Archivos en disco                                                   */
/* ------------------------------------------------------------------ */

function cleanFileName(value) {
  const base = path.basename(String(value || '').replace(/\\/g, '/'));
  const clean = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim();
  return clean.slice(0, 140) || 'archivo';
}

function extensionOf(name) {
  const match = String(name || '').toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  return match ? match[1] : '';
}

/** Los adjuntos del chat se sirven por /api/files/<id>. */
function fileMeta(id) {
  const att = attachmentRow(String(id || ''));
  if (!att) return null;
  return {
    row: att,
    view: attachmentView(att),
    filePath: path.join(FILES_DIR, att.id + '.' + att.ext)
  };
}

function unlinkQuiet(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') console.error('No se pudo borrar ' + filePath + ': ' + err.message);
  }
}

function parseFileData(value) {
  const s = String(value || '');
  const comma = s.indexOf(',');
  if (comma < 0) throw new Error('El archivo no llegó completo');
  const header = s.slice(0, comma);
  const payload = s.slice(comma + 1);
  const isBase64 = /;base64/i.test(header);
  let buffer;
  try {
    buffer = isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
  } catch (err) {
    throw new Error('El archivo no llegó completo');
  }
  if (!buffer.length) throw new Error('El archivo está vacío');
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error('El archivo supera el límite de 3 MB');
  return { buffer, mime: (header.match(/^data:([^;,]+)/i) || [])[1] || '' };
}

/* ------------------------------------------------------------------ */
/* Adjuntos del chat (IA y conversaciones): audio, imagen y documentos  */
/* ------------------------------------------------------------------ */

const ATTACH_MIME = {
  // documentos con texto que el agente puede leer
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values',
  json: 'application/json', log: 'text/plain', xml: 'application/xml', html: 'text/html',
  // documentos que se envían completos al modelo
  pdf: 'application/pdf',
  // imágenes
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  // audio
  mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/opus', wav: 'audio/wav', webm: 'audio/webm', aac: 'audio/aac', amr: 'audio/amr'
};
const ATTACH_EXT_BY_MIME = {
  'text/plain': 'txt', 'text/markdown': 'md', 'text/csv': 'csv', 'text/tab-separated-values': 'tsv',
  'application/json': 'json', 'application/xml': 'xml', 'text/xml': 'xml', 'text/html': 'html',
  'application/pdf': 'pdf',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
  'audio/wav': 'wav', 'audio/webm': 'webm', 'audio/aac': 'aac', 'audio/amr': 'amr'
};
const ATTACH_TEXT_MAX = 400000;
const ATTACH_PROMPT_MAX = 14000;

function attachmentKind(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.indexOf('image/') === 0) return 'imagen';
  if (m.indexOf('audio/') === 0) return 'audio';
  return 'documento';
}

function attachmentView(row) {
  const url = '/api/files/' + encodeURIComponent(row.id);
  return {
    id: row.id,
    scope: row.scope,
    refId: row.ref_id || '',
    nombre: row.nombre,
    mime: row.mime,
    ext: row.ext,
    bytes: Number(row.bytes) || 0,
    kind: row.kind || attachmentKind(row.mime),
    url,
    inlineUrl: url + '?inline=1',
    downloadUrl: url + '?download=1',
    uploadedBy: row.uploaded_by || '',
    created_at: row.created_at
  };
}

function attachmentRow(id) {
  return db.prepare('SELECT * FROM attachments WHERE id = ?').get(String(id || '')) || null;
}

function attachmentText(row) {
  if (!row) return '';
  if (row.extracted) return String(row.extracted);
  if (row.ext === 'pdf') return '';
  try {
    return fs.readFileSync(path.join(FILES_DIR, row.id + '.' + row.ext), 'utf8').slice(0, ATTACH_TEXT_MAX);
  } catch (err) {
    return '';
  }
}

function createAttachment(payload) {
  const p = payload || {};
  const nombre = cleanFileName(p.nombre || p.name || 'adjunto');
  let ext = extensionOf(nombre);
  if (!ATTACH_MIME[ext]) {
    const guessed = ATTACH_EXT_BY_MIME[String(p.mime || '').toLowerCase().split(';')[0]];
    if (!guessed) {
      throw new Error('Formato no permitido. Usa imágenes, audio, PDF o texto (txt, csv, json, md).');
    }
    ext = guessed;
  }
  const mime = ATTACH_MIME[ext];
  const { buffer } = parseFileData(p.data || p.dataUrl || p.archivo);
  if (buffer.length > MAX_FILE_BYTES) throw new Error('El archivo supera el límite de 12 MB');

  const id = 'ATT-' + crypto.randomBytes(8).toString('hex');
  fs.writeFileSync(path.join(FILES_DIR, id + '.' + ext), buffer, { mode: 0o640, flag: 'wx' });

  const kind = attachmentKind(mime);
  // Los documentos de texto se guardan ya extraídos: el agente los lee al vuelo.
  const extracted = (kind === 'documento' && ext !== 'pdf')
    ? buffer.toString('utf8').slice(0, ATTACH_TEXT_MAX)
    : '';

  const row = {
    id,
    scope: String(p.scope || 'ai') === 'chat' ? 'chat' : 'ai',
    ref_id: text(p.refId || p.ref_id, 80),
    nombre,
    mime,
    ext,
    bytes: buffer.length,
    kind,
    extracted,
    created_at: nowIso()
  };
  db.prepare(`INSERT INTO attachments (id, scope, ref_id, nombre, mime, ext, bytes, kind, extracted, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.scope, row.ref_id, row.nombre, row.mime, row.ext, row.bytes, row.kind, row.extracted, row.created_at);

  return { ok: true, attachment: attachmentView(row) };
}

function deleteAttachment(payload) {
  const row = attachmentRow(payload && (payload.id || payload.attachmentId));
  if (!row) throw new Error('Adjunto no encontrado');
  if (row.scope === 'legal') throw new Error('No permitido: este documento debe eliminarse desde el área Jurídico');
  unlinkQuiet(path.join(FILES_DIR, row.id + '.' + row.ext));
  db.prepare('DELETE FROM attachments WHERE id = ?').run(row.id);
  return { ok: true, eliminado: row.id };
}

function attachmentsFor(refId) {
  return db.prepare("SELECT * FROM attachments WHERE ref_id = ? AND scope <> 'legal' ORDER BY created_at").all(String(refId || ''))
    .map(attachmentView);
}

/* ------------------------------------------------------------------ */
/* Documentos de soporte del área Jurídico                             */
/* ------------------------------------------------------------------ */

const LEGAL_ATTACH_MIME = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown',
  json: 'application/json', xml: 'application/xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', tif: 'image/tiff', tiff: 'image/tiff',
  zip: 'application/zip'
};

function validLegalRef(value) {
  const match = /^legal:(asunto|contrato|poliza|tarea):([A-Za-z0-9_-]{1,64})$/.exec(String(value || ''));
  return match ? match[0] : '';
}

function parseLegalFileData(value) {
  const s = String(value || '');
  const comma = s.indexOf(',');
  if (comma < 0) throw new Error('El archivo no llegó completo');
  const header = s.slice(0, comma);
  const payload = s.slice(comma + 1);
  let buffer;
  try {
    buffer = /;base64/i.test(header) ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
  } catch (err) {
    throw new Error('El archivo no llegó completo');
  }
  if (!buffer.length) throw new Error('El archivo está vacío');
  if (buffer.length > MAX_FILE_BYTES) throw new Error('El archivo supera el límite de 12 MB');
  return buffer;
}

function uploadLegalDoc(payload, session) {
  const p = payload || {};
  const refId = validLegalRef(p.refId);
  if (!refId) throw new Error('Referencia legal no válida');
  const nombre = cleanFileName(p.nombre || p.name || 'documento');
  const ext = extensionOf(nombre);
  const mime = LEGAL_ATTACH_MIME[ext];
  if (!mime) throw new Error('Formato no permitido. Usa PDF, Word, Excel, PowerPoint, OpenDocument, RTF, imágenes, texto o ZIP.');
  const buffer = parseLegalFileData(p.data || p.dataUrl || p.archivo);
  const id = 'ATT-' + crypto.randomBytes(8).toString('hex');
  fs.writeFileSync(path.join(FILES_DIR, id + '.' + ext), buffer, { mode: 0o640, flag: 'wx' });
  const actor = (session && session.user) || {};
  const row = {
    id,
    scope: 'legal',
    ref_id: refId,
    nombre,
    mime,
    ext,
    bytes: buffer.length,
    kind: attachmentKind(mime),
    extracted: '',
    created_at: nowIso(),
    uploaded_by: String(actor.nombre || actor.usuario || '').trim()
  };
  db.prepare(`INSERT INTO attachments (id, scope, ref_id, nombre, mime, ext, bytes, kind, extracted, created_at, uploaded_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.scope, row.ref_id, row.nombre, row.mime, row.ext, row.bytes, row.kind, row.extracted, row.created_at, row.uploaded_by);
  return { ok: true, attachment: attachmentView(row) };
}

function legalDocsData() {
  return db.prepare("SELECT * FROM attachments WHERE scope = 'legal' ORDER BY created_at DESC").all().map(attachmentView);
}

function deleteLegalDoc(payload) {
  const row = attachmentRow(payload && (payload.id || payload.attachmentId));
  if (!row || row.scope !== 'legal') throw new Error('Documento legal no encontrado');
  unlinkQuiet(path.join(FILES_DIR, row.id + '.' + row.ext));
  db.prepare('DELETE FROM attachments WHERE id = ?').run(row.id);
  return { ok: true, eliminado: row.id };
}

/** Ajustes de voz (Qwen ASR/TTS). */
/**
 * Ajustes de voz. Si no hay servidor guardado se usa el mismo de Qwen
 * (plan de pago por uso o de suscripción) y los modelos de audio que
 * corresponden a ese plan.
 */
function voiceSettings() {
  const s = publicSettings();
  const r = rawSettings();
  const claveChat = String(r.ai_key_qwen || '');
  const claveVoz = String(r.qwen_voice_key || '').trim() || claveChat;
  const planToken = /^sk-sp-/.test(claveVoz);
  // Con clave de voz propia se deduce su servidor; si no, se usa el de Qwen.
  const base = ai.qwenBase(claveVoz, String(r.qwen_voice_key || '').trim() ? '' : r.qwen_base_url);
  const hostDerivado = String(base).replace(/^https?:\/\//i, '').split('/')[0];
  // El host guardado manda, salvo que sea el de pago por uso y la clave sea
  // de suscripción (en ese caso la clave solo vale en el servidor del plan).
  const guardado = String(s.qwen_audio_host || '').trim();
  const explicito = guardado && !(planToken && guardado === voice.hostOf(''));
  return {
    host: explicito ? guardado : hostDerivado,
    voice: s.qwen_voice,
    asrModel: String(r.qwen_asr_model || '').trim() || (planToken ? 'qwen-audio-3.0-asr-flash' : voice.DEFAULT_ASR),
    ttsModel: String(r.qwen_tts_model || '').trim() || (planToken ? 'qwen-audio-3.0-tts-plus' : voice.DEFAULT_TTS),
    planToken,
    voiceKeySet: Boolean(String(r.qwen_voice_key || '').trim()),
    voiceKeyMasked: maskKey(r.qwen_voice_key),
    voiceKeyUpdated: String(r.qwen_voice_key_updated || '')
  };
}

/** Clave con la que se paga la voz: la de voz si existe, si no la de Qwen. */
function qwenVoiceKey() {
  const r = rawSettings();
  return String(r.qwen_voice_key || '').trim() || String(r.ai_key_qwen || '').trim();
}

/**
 * Proveedores que saben transcribir. Qwen escucha siempre primero (es el que
 * el CRM usa para los audios de cualquier canal); después el elegido para la
 * tarea "audio" y, como último recurso, Whisper de OpenAI.
 */
function audioProviders() {
  const cfg = aiConfigRaw();
  const keys = Object.assign({}, cfg.keysSet, { qwen: Boolean(qwenVoiceKey()) });
  const orden = ['qwen'];
  if (cfg.routes && cfg.routes.audio) orden.push(cfg.routes.audio);
  orden.push('openai');
  const validos = [];
  for (const p of orden) {
    if (validos.includes(p)) continue;
    if (!keys[p]) continue;
    if (p === 'qwen' || p === 'openai') validos.push(p);
  }
  return validos;
}

/** Transcribe con un proveedor concreto. */
async function transcribeWith(provider, buffer, mime, ext, nombre) {
  const s = rawSettings();
  if (provider === 'qwen') {
    const cfg = voiceSettings();
    const res = await voice.transcribe({
      host: cfg.host,
      apiKey: qwenVoiceKey(),
      model: cfg.asrModel,
      buffer,
      mime,
      ext
    });
    return { ok: true, texto: res.texto, provider: 'qwen', providerLabel: 'Qwen ASR', modelo: cfg.asrModel };
  }
  if (provider === 'openai') {
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mime || 'audio/ogg' }), nombre || ('audio.' + (ext || 'ogg')));
    form.append('model', 'whisper-1');
    form.append('language', 'es');
    let res;
    try {
      res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + s.ai_key_openai },
        body: form,
        signal: AbortSignal.timeout(60000)
      });
    } catch (err) {
      throw new Error('No se pudo transcribir con Whisper: ' + String((err && err.message) || err));
    }
    const raw = await res.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (err) { data = null; }
    if (!res.ok) {
      const detalle = (data && data.error && data.error.message) || raw.slice(0, 160);
      throw new Error('Whisper rechazó el audio: ' + detalle);
    }
    const texto = String((data && data.text) || '').trim();
    if (!texto) throw new Error('Whisper no devolvió texto.');
    return { ok: true, texto, provider: 'openai', providerLabel: 'Whisper', modelo: 'whisper-1' };
  }
  throw new Error('Ese proveedor no transcribe audio.');
}

/**
 * Transcribe un audio probando los proveedores disponibles (Qwen ASR o
 * Whisper). Si todo falla devuelve { ok:false, error } con el detalle.
 */
async function transcribeBuffer(buffer, mime, ext, nombre) {
  if (!buffer || !buffer.length) return { ok: false, error: 'El audio está vacío.' };
  const candidatos = audioProviders();
  if (!candidatos.length) {
    return {
      ok: false,
      error: 'Para entender audios carga una clave de Qwen (ASR) o de OpenAI (Whisper) en Ajustes → Inteligencia artificial.'
    };
  }
  const fallos = [];
  for (const provider of candidatos) {
    try {
      return await transcribeWith(provider, buffer, mime, ext, nombre);
    } catch (err) {
      fallos.push((provider === 'qwen' ? 'Qwen' : 'Whisper') + ': ' + ((err && err.message) || err));
    }
  }
  return { ok: false, error: fallos.join(' · ') };
}

/** Transcripción de un adjunto de audio guardado en el CRM. */
async function transcribeAudio(row) {
  let buffer;
  try {
    buffer = fs.readFileSync(path.join(FILES_DIR, row.id + '.' + row.ext));
  } catch (err) {
    return { ok: false, error: 'No se pudo leer el audio adjunto.' };
  }
  return transcribeBuffer(buffer, row.mime, row.ext, row.nombre);
}

/* ------------------------------------------------------------------ */
/* Estado compartido (pantallas que antes usaban solo localStorage)     */
/* ------------------------------------------------------------------ */

const STATE_KEYS = new Set([
  'pipelineData', 'dashboardData', 'chatsData', 'inboxData', 'automationsData',
  'analyticsData', 'teamData', 'memberProfiles', 'audienceData', 'citySales',
  'globalSearch', 'integrationsData', 'catalog', 'chatThreads', 'marketingWorkspace', 'legalWorkspace'
]);
const MAX_STATE_BYTES = 2 * 1024 * 1024;

function statesData(payload, session) {
  const actor = session && session.user;
  const alcance = alcanceCartera(session);
  const sections = {};
  for (const row of db.prepare('SELECT key, value FROM app_state').all()) {
    if (!users.canStateKey(actor, row.key)) continue;
    try {
      const valor = JSON.parse(row.value);
      // El tablero de pipeline se entrega recortado a la cartera del comercial.
      sections[row.key] = row.key === 'pipelineData' ? pipelineFiltrado(valor, alcance) : valor;
    } catch (err) {
      console.error('Estado inválido en ' + row.key + ': ' + err.message);
    }
  }
  return { sections };
}

function saveState(payload, session) {
  const p = payload || {};
  const key = String(p.key || '');
  if (!STATE_KEYS.has(key)) throw new Error('Sección no válida');
  if (!users.canEditStateKey(session && session.user, key)) {
    const denied = new Error('No tienes permiso para guardar esta sección');
    denied.status = 403;
    throw denied;
  }
  let valor = p.value;
  if (key === 'pipelineData') {
    const alcance = alcanceCartera(session);
    if (alcance) valor = pipelineFusionado(sectionOf('pipelineData'), p.value, alcance);
  }
  let json;
  try {
    json = JSON.stringify(valor);
  } catch (err) {
    throw new Error('No se pudo serializar la sección');
  }
  if (!json || json === 'null') throw new Error('La sección está vacía');
  if (json.length > MAX_STATE_BYTES) throw new Error('La sección supera el tamaño permitido');

  db.prepare(`INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(key, json, nowIso());
  return { ok: true, key, bytes: json.length };
}

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */

function rawSettings() {
  const out = {};
  for (const row of db.prepare('SELECT key, value FROM settings').all()) out[row.key] = row.value;
  return out;
}

function boolOf(value) {
  return String(value).toLowerCase() === 'true';
}

function publicSettings() {
  const s = rawSettings();
  return {
    brand_name: s.brand_name || 'Fundaserinco',
    brand_monogram: s.brand_monogram || 'LG',
    brand_tagline: s.brand_tagline || 'CRM',
    allowed_emails: s.allowed_emails || '',
    owner_email: s.owner_email || 'owner@fundaserinco.test',
    dry_run: boolOf(s.dry_run),
    daily_cap: num(s.daily_cap) || 80,
    batch_size: num(s.batch_size) || 20,
    inbox_label: s.inbox_label || '',
    sender_name: s.sender_name || '',
    meta_q4: num(s.meta_q4),
    default_zip: s.default_zip || '',
    meta_app_id: s.meta_app_id || '',
    meta_verify_token: s.meta_verify_token || '',
    meta_app_secret: s.meta_app_secret || '',
    meta_page_id: s.meta_page_id || '',
    meta_page_token: s.meta_page_token || '',
    ig_account_id: s.ig_account_id || '',
    ig_token: s.ig_token || '',
    wa_phone_id: waPhoneId(s),
    wa_token: s.wa_token || '',
    wa_waba_id: s.wa_waba_id || '',
    wa_es_config_id: s.wa_es_config_id || '',
    wa_coex_status: s.wa_coex_status || '',
    wa_command_phones: s.wa_command_phones || '',
    email_from: s.email_from || '',
    email_from_name: s.email_from_name || s.sender_name || '',
    email_user: s.email_user || s.email_from || '',
    email_host: s.email_host || 'smtp.gmail.com',
    email_port: num(s.email_port) || 465,
    email_reply_to: s.email_reply_to || '',
    email_ready: Boolean(s.email_from && (s.email_pass || '').trim()),
    email_pass_masked: maskKey(s.email_pass),
    email_pass_set: Boolean((s.email_pass || '').trim()),
    email_updated: s.email_updated || '',
    ai_provider: s.ai_provider || 'deepseek',
    ai_api_key: s['ai_key_' + (s.ai_provider || 'deepseek')] || '',
    ai_keys: Object.keys(ai.PROVIDERS).reduce(function (acc, key) {
      acc[key] = Boolean(s[ai.PROVIDERS[key].keySetting]);
      return acc;
    }, {}),
    ai_keys_masked: Object.keys(ai.PROVIDERS).reduce(function (acc, key) {
      acc[key] = maskKey(s[ai.PROVIDERS[key].keySetting]);
      return acc;
    }, {}),
    ai_keys_updated: Object.keys(ai.PROVIDERS).reduce(function (acc, key) {
      acc[key] = String(s['ai_key_updated_' + key] || '');
      return acc;
    }, {}),
    ai_routes: aiRoutes(s),
    qwen_audio_host: s.qwen_audio_host || '',
    qwen_voice: s.qwen_voice || voice.DEFAULT_VOICE,
    qwen_asr_model: s.qwen_asr_model || voice.DEFAULT_ASR,
    qwen_tts_model: s.qwen_tts_model || voice.DEFAULT_TTS,
    ai_model_fast: s.ai_model_fast || '',
    ai_model_smart: s.ai_model_smart || ''
  };
}

/**
 * true en modo real. El agente de IA puede fijar el entorno por conversación
 * (real o simulación) sin afectar a las demás peticiones del servidor.
 */
const envStore = new AsyncLocalStorage();

function realMode() {
  const scoped = envStore.getStore();
  if (scoped === 'real' || scoped === 'simulacion') return scoped === 'real';
  return publicSettings().dry_run === false;
}

/**
 * Entorno activo como bandera de `is_demo`: 0 = datos reales, 1 = datos de
 * simulación. Cada entorno ve y modifica solo sus propios registros.
 */
function envFlag() {
  return realMode() ? 0 : 1;
}

/** Sufijo SQL que limita la consulta al entorno activo (real o simulación). */
function realOnly(column) {
  return ` WHERE ${column || ''}is_demo = ${envFlag()}`;
}

/** Registro del entorno activo o error: nunca se toca lo del otro entorno. */
function envRow(table, id, label) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(String(id || ''));
  const name = label || 'Registro';
  if (!row) throw new Error(name + ' no encontrado');
  if (Boolean(row.is_demo) !== !realMode()) {
    throw new Error(name + ' pertenece al otro entorno (' + (row.is_demo ? 'simulación' : 'real') + ')');
  }
  return row;
}

function quotaStatus() {
  const s = publicSettings();
  const cap = s.daily_cap;
  return { limit: 100, cap, used: emailsSentToday(), remaining: Math.max(0, cap - emailsSentToday()), date: todayIso(), perMessage: 50, dryRun: s.dry_run };
}

function brandSeed() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'brand.json'), 'utf8'));
  } catch (err) {
    return { brand: { name: 'Fundaserinco', monogram: 'FS', tagline: 'CRM', version: VERSION }, stages: [], flows: [], channels: [] };
  }
}

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

/* Ajustes visibles en el arranque: los colaboradores sin permiso de Ajustes
   o Integraciones no reciben tokens, claves ni contraseñas. */
function bootstrapSettings(actor) {
  const all = publicSettings();
  if (users.canAccess(actor, { any: ['settings', 'integrations'] })) return all;
  return {
    brand_name: all.brand_name,
    brand_monogram: all.brand_monogram,
    brand_tagline: all.brand_tagline,
    owner_email: all.owner_email,
    dry_run: all.dry_run,
    daily_cap: all.daily_cap,
    batch_size: all.batch_size,
    inbox_label: all.inbox_label,
    sender_name: all.sender_name,
    meta_q4: all.meta_q4,
    default_zip: all.default_zip,
    email_from: all.email_from,
    email_from_name: all.email_from_name,
    email_user: all.email_user,
    email_ready: all.email_ready,
    ai_provider: all.ai_provider,
    ai_keys: all.ai_keys,
    ai_routes: all.ai_routes,
    qwen_voice: all.qwen_voice
  };
}

function bootstrap(payload, session) {
  const actor = session && session.user;
  const settings = bootstrapSettings(actor);
  const seed = brandSeed();
  const accounts = Number(db.prepare('SELECT COUNT(*) AS n FROM accounts' + realOnly()).get().n);
  const quotes = Number(db.prepare('SELECT COUNT(*) AS n FROM quotes' + realOnly()).get().n);
  const publicUser = actor || { usuario: 'Invitado', nombre: 'Invitado', rol: 'lectura', permisos: {} };
  return {
    ok: true,
    user: {
      id: publicUser.id || '',
      usuario: publicUser.usuario || '',
      email: settings.owner_email,
      nombre: publicUser.nombre || publicUser.usuario || 'Usuario',
      rol: publicUser.rolLabel || 'Colaborador',
      rolKey: publicUser.rol || 'lectura',
      super: Boolean(publicUser.super),
      invitado: Boolean(publicUser.invitado),
      reunionId: publicUser.reunionId || '',
      acceso_hasta: publicUser.acceso_hasta || '',
      permisos: publicUser.permisos || {},
      debe_cambiar: Boolean(publicUser.debe_cambiar),
      pass_provisional: Boolean(publicUser.temporal),
      tema: publicUser.tema || {},
      avatar: publicUser.avatar || 'LG'
    },
    brand: {
      name: settings.brand_name,
      monogram: settings.brand_monogram,
      tagline: settings.brand_tagline,
      version: VERSION
    },
    stages: seed.stages || [],
    flows: seed.flows || [],
    channels: seed.channels || [],
    settings,
    quota: quotaStatus(),
    triggers: { queue: 0, sync: 0 },
    counts: { drafts: 0, queue: 0, openDeals: 0, accounts, chats: 0 },
    server: { accounts, quotes, version: VERSION }
  };
}

/* ------------------------------------------------------------------ */
/* Cuentas                                                             */
/* ------------------------------------------------------------------ */

/** Contactos de la base maestra asociados a una cuenta. */
function contactosDeCuenta(accountId) {
  return db.prepare('SELECT * FROM account_contacts WHERE account_id = ? ORDER BY id').all(String(accountId))
    .map((r) => {
      const celulares = String(r.celulares || '').split(';').map((s) => s.trim()).filter(Boolean);
      const correos = String(r.correos || '').split(';').map((s) => s.trim()).filter(Boolean);
      return {
        id: r.id, nombre: r.nombre || '', cargo: r.cargo || '', rol_comite: '', postura: 'Neutral',
        email: correos[0] || '', emails: r.correos || '', celular: celulares[0] || '', celulares: r.celulares || '',
        telefonos: r.telefonos || '', ciudad: r.ciudad || '', responsable: r.responsable || '',
        observaciones: r.observaciones || '', calidadCelular: r.calidad_celular || '', fuentes: r.fuentes || '',
        numOrigenes: Number(r.num_origenes) || 1
      };
    });
}

/** Conversaciones y gestiones históricas de una cuenta (más recientes primero). */
function interaccionesDeCuenta(accountId) {
  return db.prepare(`SELECT * FROM account_interactions WHERE account_id = ?
      ORDER BY CASE WHEN fecha = '' THEN 1 ELSE 0 END, fecha DESC, id DESC`).all(String(accountId))
    .map((r) => ({
      id: r.id, contacto: r.contacto || '', fecha: r.fecha || '', fechaOriginal: r.fecha_original || '',
      tipo: r.tipo || '', detalle: r.detalle || '', proximoPaso: r.proximo_paso || '', prioridad: r.prioridad || '',
      cuentaConversacion: Boolean(r.cuenta_conversacion), fuentes: r.fuentes || ''
    }));
}

/* Ficha 360° de una cuenta real (sin datos de ejemplo). */
function accountDetail(payload, session) {
  const p = payload || {};
  const id = String(p.id || p.accountId || '');
  const row = envRow('accounts', id, 'Cuenta');
  if (onlyOwnPortfolio(session) && assignedAccountIds(session.user.id).indexOf(String(row.id)) === -1) {
    throw new Error('No tienes acceso a este cliente: no está en tu cartera');
  }

  const quotes = db.prepare('SELECT * FROM quotes WHERE (account_id = ? OR cuenta = ?)' +
    (realMode() ? ' AND is_demo = 0' : '') + ' ORDER BY created_at DESC')
    .all(row.id, row.nombre)
    .map((q) => {
      const view = quoteView(q);
      return { id: view.id, numero: view.numero, estado: view.estado, total: view.total };
    });

  const filaContactos = contactosDeCuenta(row.id);
  const interacciones = interaccionesDeCuenta(row.id);
  const contacts = filaContactos.length
    ? filaContactos
    : (row.contacto ? [{
        id: '', nombre: row.contacto, cargo: '', rol_comite: 'Principal', postura: 'Neutral',
        email: row.email || '', emails: '', celular: row.telefono || '', celulares: '', telefonos: '',
        ciudad: '', responsable: '', observaciones: '', calidadCelular: '', fuentes: '', numOrigenes: 1
      }] : []);

  return {
    ok: true,
    account: {
      id: row.id,
      nombre: row.nombre,
      dominio: '',
      industria: row.industria || '',
      tamano: row.tamano || '',
      salud: Number(row.salud) || 0,
      arr: Number(row.arr) || 0,
      riesgo: row.riesgo || 'Medio',
      owner: row.owner || '',
      ownerId: row.owner_id || '',
      direccion: row.direccion || '',
      ciudad: row.ciudad || '',
      estado: row.estado || '',
      zip: row.zip || '',
      email: row.email || '',
      telefono: row.telefono || '',
      contacto: row.contacto || '',
      taxId: row.tax_id || '',
      tipo: row.tipo || 'empresa',
      tags: row.tags || '',
      notas: row.notas || '',
      notasAt: row.notas_at || '',
      notasPor: row.notas_por || '',
      gestion: row.gestion === 'trabajado' ? 'trabajado' : 'frio',
      clasificacion: row.clasificacion || '',
      tipoRelacion: row.tipo_relacion || '',
      categorias: String(row.tipo_relacion || '').split(';').map((s) => s.trim()).filter(Boolean),
      estadoCliente: row.estado_cliente || '',
      sitioWeb: row.sitio_web || '',
      ciudades: row.ciudades || '',
      departamentos: row.departamentos || '',
      celulares: row.celulares || '',
      correos: row.correos || '',
      telefonosOriginales: row.telefonos_originales || '',
      responsableHistorico: row.responsable_historico || '',
      ultimoContacto: row.ultimo_contacto || '',
      variantesNombre: row.variantes_nombre || '',
      idsOrigen: row.ids_origen || '',
      datosTecnicos: row.datos_tecnicos || '',
      fuentes: row.fuentes || '',
      numOrigenes: Number(row.num_origenes) || 0,
      numConversaciones: Number(row.num_conversaciones) || 0,
      criterioConsolidacion: row.criterio_consolidacion || '',
      alertas: row.alertas || ''
    },
    direcciones: addressesFor(row.id),
    stats: {
      arr: Number(row.arr) || 0,
      probability: 0,
      sentiment: 'Sin datos',
      signatureDate: '',
      score: Number(row.salud) || 0
    },
    deals: [],
    contacts,
    interacciones,
    comentarios: comentariosDeCuenta(row.id),
    activities: [],
    quotes,
    copilot: '',
    summary: row.contacto ? 'Contacto principal: ' + row.contacto + (row.telefono ? ' · ' + row.telefono : '') : ''
  };
}

function accountsList(payload, session) {
  // Cada entorno ve solo sus propias cuentas: real las reales, simulación las de prueba.
  const rows = visibleAccountRows(session);
  return rows
    .map((a) => ({
      id: a.id,
      nombre: a.nombre,
      industria: a.industria,
      tamano: a.tamano,
      direccion: a.direccion,
      ciudad: a.ciudad,
      estado: a.estado,
      zip: a.zip,
      contacto: a.contacto,
      telefono: a.telefono,
      salud: Number(a.salud) || 0,
      arr: Number(a.arr) || 0,
      riesgo: a.riesgo,
      owner: a.owner,
      ownerId: a.owner_id || '',
      email: a.email || '',
      taxId: a.tax_id || '',
      tipo: a.tipo || 'empresa',
      tags: a.tags || '',
      notas: a.notas || '',
      gestion: a.gestion === 'trabajado' ? 'trabajado' : 'frio',
      clasificacion: a.clasificacion || '',
      tipoRelacion: a.tipo_relacion || '',
      estadoCliente: a.estado_cliente || ''
    }));
}

/** Usuarios activos que pueden recibir cuentas y ventas. */
function assignableUsers() {
  return users.listUsers()
    .filter((u) => u.activo)
    .map((u) => ({ id: u.id, nombre: u.nombre, rol: u.rol, rolLabel: u.rolLabel, avatar: u.avatar }));
}

/** Cambia el comercial asignado a una cuenta (y por tanto a sus ventas). */
function updateAccountOwner(payload, session) {
  const p = payload || {};
  const account = envRow('accounts', p.accountId || p.id, 'Cuenta');
  const owner = resolveOwner(p.ownerId, null);
  if (!owner.id) throw new Error('Selecciona un usuario activo');
  setPortfolio(account.id, [{ id: owner.id, nombre: owner.nombre }], session && session.user);
  return { ok: true, account: { id: account.id, nombre: account.nombre, owner: owner.nombre, ownerId: owner.id } };
}

/* ------------------------------------------------------------------ */
/* Cartera de clientes: repositorio y asignación a comerciales         */
/* ------------------------------------------------------------------ */

/**
 * Un comercial (entra a Clientes pero no puede asignar) solo ve su cartera.
 * Quien tiene el permiso de asignar —o no usa el repositorio— ve todo.
 */
function onlyOwnPortfolio(session) {
  const user = session && session.user;
  if (!user) return false;
  if (user.super) return false;
  if (!users.canAccess(user, ['clients'])) return false;
  return !users.canAccess(user, ['assign']);
}

/** Cuentas que el usuario tiene asignadas hoy. */
function assignedAccountIds(userId) {
  if (!userId) return [];
  return db.prepare("SELECT DISTINCT account_id FROM account_assignments WHERE user_id = ? AND removed_at = ''")
    .all(String(userId))
    .map((row) => String(row.account_id));
}

/** Filas de cuentas visibles para la sesión actual. */
function visibleAccountRows(session) {
  const rows = db.prepare('SELECT * FROM accounts' + realOnly() + ' ORDER BY nombre COLLATE NOCASE').all();
  if (!onlyOwnPortfolio(session)) return rows;
  const mine = new Set(assignedAccountIds(session.user.id));
  return rows.filter((row) => mine.has(String(row.id)));
}

/**
 * Alcance de cartera de la sesión. Devuelve null cuando la persona ve todo
 * (gerente comercial, comerciales con permiso de asignar y administradores) y un objeto con los ids y nombres de
 * sus clientes cuando es un comercial que solo trabaja su cartera.
 */
function alcanceCartera(session) {
  if (!onlyOwnPortfolio(session)) return null;
  const ids = new Set(assignedAccountIds(session.user.id));
  const nombres = new Set();
  for (const row of db.prepare('SELECT id, nombre FROM accounts' + realOnly()).all()) {
    if (ids.has(String(row.id))) nombres.add(normKey(row.nombre));
  }
  return { ids, nombres, userId: String(session.user.id) };
}

/** ¿La oportunidad pertenece a un cliente que la persona puede ver? */
function dealEnAlcance(deal, alcance) {
  if (!alcance) return true;
  if (!deal) return false;
  const id = String(deal.accountId || '');
  if (id && alcance.ids.has(id)) return true;
  const nombre = normKey(deal.cuenta || '');
  return Boolean(nombre) && alcance.nombres.has(nombre);
}

/** Copia del tablero de pipeline solo con las oportunidades de la cartera. */
function pipelineFiltrado(data, alcance) {
  if (!alcance || !data || typeof data !== 'object') return data;
  const copia = JSON.parse(JSON.stringify(data));
  if (Array.isArray(copia.stages)) {
    copia.stages.forEach((stage) => {
      if (Array.isArray(stage.deals)) stage.deals = stage.deals.filter((d) => dealEnAlcance(d, alcance));
    });
  }
  return copia;
}

/**
 * Al guardar el tablero desde la vista filtrada, se mezcla con lo guardado:
 * el comercial solo puede cambiar, mover, agregar o quitar sus propias
 * oportunidades; las de los demás quedan intactas.
 */
function pipelineFusionado(guardado, entrante, alcance) {
  const base = JSON.parse(JSON.stringify(guardado && typeof guardado === 'object' ? guardado : {}));
  const nuevo = entrante && typeof entrante === 'object' ? entrante : {};

  const etapaBase = new Map();
  (base.stages || []).forEach((s) => (s.deals || []).forEach((d) => etapaBase.set(String(d.id), String(s.id))));
  const etapaNueva = new Map();
  (nuevo.stages || []).forEach((s) => (s.deals || []).forEach((d) => {
    etapaNueva.set(String(d.id), { deal: d, etapa: String(s.id) });
  }));

  const porEtapa = new Map();
  const bucket = (id) => {
    const key = String(id);
    if (!porEtapa.has(key)) porEtapa.set(key, { ajenas: [], propias: [] });
    return porEtapa.get(key);
  };

  (base.stages || []).forEach((stage) => {
    const b = bucket(stage.id);
    (stage.deals || []).forEach((deal) => {
      const id = String(deal.id);
      if (!dealEnAlcance(deal, alcance)) { b.ajenas.push(deal); return; }
      const entrada = etapaNueva.get(id);
      if (!entrada) return; // el comercial la quitó
      if (String(entrada.etapa) !== String(stage.id)) return; // se movió: la pone el pase siguiente
      b.propias.push(entrada.deal);
    });
  });

  etapaNueva.forEach((entrada, id) => {
    if (!etapaBase.has(id)) { bucket(entrada.etapa).propias.push(entrada.deal); return; } // nueva
    if (String(etapaBase.get(id)) !== entrada.etapa) bucket(entrada.etapa).propias.push(entrada.deal); // movida
  });

  (base.stages || []).forEach((stage) => {
    const b = bucket(stage.id);
    stage.deals = b.ajenas.concat(b.propias);
  });

  (nuevo.stages || []).forEach((stage) => {
    if ((base.stages || []).some((s) => String(s.id) === String(stage.id))) return;
    base.stages = base.stages || [];
    base.stages.push(stage);
  });

  return base;
}

function assignmentId() {
  return 'ASG-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
}

/** Asignaciones activas de una cuenta: comerciales que hoy la atienden. */
function activeAssignments(accountId) {
  return db.prepare("SELECT * FROM account_assignments WHERE account_id = ? AND removed_at = '' ORDER BY created_at, id")
    .all(String(accountId));
}

/**
 * Las cuentas antiguas guardaban el comercial solo en `accounts.owner_id`.
 * Se convierte en una fila de cartera la primera vez que hace falta, así el
 * historial arranca con el responsable que ya tenían.
 */
function ensureAssignmentRows(accountId) {
  const id = String(accountId);
  const total = Number(db.prepare('SELECT COUNT(*) AS n FROM account_assignments WHERE account_id = ?').get(id).n);
  if (total > 0) return;
  const acc = db.prepare('SELECT owner, owner_id, created_at FROM accounts WHERE id = ?').get(id);
  if (!acc || !acc.owner_id) return;
  db.prepare(`INSERT INTO account_assignments
      (id, account_id, user_id, user_nombre, asignado_por_id, asignado_por, created_at, removed_at, removed_por)
      VALUES (?, ?, ?, ?, '', 'cartera anterior', ?, '', '')`)
    .run(assignmentId(), id, String(acc.owner_id), acc.owner || '', acc.created_at || nowIso());
}

/** El dueño de la cuenta sigue a la primera asignación activa (ventas y metas). */
function syncPrimaryOwner(accountId) {
  const id = String(accountId);
  const first = activeAssignments(id)[0];
  if (first) {
    db.prepare('UPDATE accounts SET owner = ?, owner_id = ? WHERE id = ?')
      .run(first.user_nombre || '', String(first.user_id || ''), id);
  } else {
    db.prepare("UPDATE accounts SET owner = '', owner_id = '' WHERE id = ?").run(id);
  }
}

/** Alta de una asignación. `desde` permite conservar la fecha heredada. */
function addAssignment(accountId, member, actor) {
  const exists = db.prepare("SELECT id FROM account_assignments WHERE account_id = ? AND user_id = ? AND removed_at = ''")
    .get(String(accountId), String(member.id));
  if (exists) return false;
  db.prepare(`INSERT INTO account_assignments
      (id, account_id, user_id, user_nombre, asignado_por_id, asignado_por, created_at, removed_at, removed_por)
      VALUES (?, ?, ?, ?, ?, ?, ?, '', '')`)
    .run(assignmentId(), String(accountId), String(member.id), member.nombre || '',
      String((actor && actor.id) || ''), String((actor && (actor.nombre || actor.usuario)) || ''), nowIso());
  return true;
}

/** Retira a un comercial de la cartera del cliente (deja historial). */
function removeAssignment(accountId, userId, actor) {
  const res = db.prepare("UPDATE account_assignments SET removed_at = ?, removed_por = ? WHERE account_id = ? AND user_id = ? AND removed_at = ''")
    .run(nowIso(), String((actor && (actor.nombre || actor.usuario)) || ''), String(accountId), String(userId));
  return Number(res.changes) > 0;
}

/** Deja la cartera del cliente exactamente con los comerciales indicados. */
function setPortfolio(accountId, members, actor) {
  const id = String(accountId);
  ensureAssignmentRows(id);
  const wanted = new Set(members.map((m) => String(m.id)));
  for (const row of activeAssignments(id)) {
    if (!wanted.has(String(row.user_id))) removeAssignment(id, row.user_id, actor);
  }
  for (const member of members) addAssignment(id, member, actor);
  syncPrimaryOwner(id);
}

function portfolioStats(clientes) {
  const porComercial = {};
  let asignados = 0;
  let trabajados = 0;
  for (const c of clientes) {
    if (c.owners.length) asignados += 1;
    if (c.gestion === 'trabajado') trabajados += 1;
    for (const o of c.owners) {
      const key = String(o.id || o.nombre || '');
      if (!key) continue;
      porComercial[key] = porComercial[key] || { id: String(o.id || ''), nombre: o.nombre || '', clientes: 0 };
      porComercial[key].clientes += 1;
    }
  }
  return {
    total: clientes.length,
    asignados,
    sinAsignar: clientes.length - asignados,
    trabajados,
    frios: clientes.length - trabajados,
    porComercial: Object.keys(porComercial).map((k) => porComercial[k]).sort((a, b) => b.clientes - a.clientes)
  };
}

/** Repositorio de clientes: toda la base con su cartera actual. */
function clientsRepo(payload, session) {
  const actor = (session && session.user) || null;
  const rows = visibleAccountRows(session);
  const byAccount = new Map();
  for (const row of db.prepare("SELECT * FROM account_assignments WHERE removed_at = '' ORDER BY created_at, id").all()) {
    const key = String(row.account_id);
    if (!byAccount.has(key)) byAccount.set(key, []);
    byAccount.get(key).push({ id: String(row.user_id), nombre: row.user_nombre || '', desde: row.created_at || '' });
  }

  const clientes = rows.map((a) => {
    let owners = byAccount.get(String(a.id)) || [];
    if (!owners.length && a.owner_id) {
      owners = [{ id: String(a.owner_id), nombre: a.owner || '', desde: a.created_at || '', heredado: true }];
    }
    return {
      id: a.id,
      nombre: a.nombre,
      industria: a.industria || '',
      ciudad: a.ciudad || '',
      estado: a.estado || '',
      contacto: a.contacto || '',
      telefono: a.telefono || '',
      email: a.email || '',
      tipo: a.tipo || 'empresa',
      salud: Number(a.salud) || 0,
      arr: Number(a.arr) || 0,
      riesgo: a.riesgo || '',
      notas: a.notas || '',
      notasAt: a.notas_at || '',
      notasPor: a.notas_por || '',
      gestion: a.gestion === 'trabajado' ? 'trabajado' : 'frio',
      tags: a.tags || '',
      created_at: a.created_at || '',
      // Datos de clasificación de la base maestra (vacíos en cuentas creadas a mano).
      taxId: a.tax_id || '',
      clasificacion: a.clasificacion || '',
      tipoRelacion: a.tipo_relacion || '',
      categorias: String(a.tipo_relacion || '').split(';').map((s) => s.trim()).filter(Boolean),
      estadoCliente: a.estado_cliente || '',
      sitioWeb: a.sitio_web || '',
      celulares: a.celulares || '',
      correos: a.correos || '',
      responsable: a.responsable_historico || '',
      ultimoContacto: a.ultimo_contacto || '',
      numConversaciones: Number(a.num_conversaciones) || 0,
      fuentes: a.fuentes || '',
      alertas: a.alertas || '',
      owners,
      sinAsignar: owners.length === 0
    };
  });

  return {
    ok: true,
    yo: (actor && actor.id) || '',
    clientes,
    equipo: assignableUsers(),
    stats: portfolioStats(clientes),
    puedeAsignar: users.canAccess(actor, ['clients', 'assign']),
    soloMiCartera: onlyOwnPortfolio(session)
  };
}

/** Asigna, mueve o retira clientes de la cartera de uno o varios comerciales. */
function clientAssign(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const acciones = ['asignar', 'quitar', 'reemplazar', 'mover'];
  const accion = acciones.indexOf(String(p.accion || 'asignar')) >= 0
    ? String(p.accion || 'asignar')
    : 'asignar';
  const accountIds = [...new Set(
    (Array.isArray(p.accountIds) ? p.accountIds : (p.accountId ? [p.accountId] : [])).map((v) => String(v || '')).filter(Boolean)
  )];
  const userIds = [...new Set(
    (Array.isArray(p.userIds) ? p.userIds : (p.userId ? [p.userId] : [])).map((v) => String(v || '')).filter(Boolean)
  )];
  // En "mover" se indica de qué comercial se retira el cliente.
  const quitarIds = [...new Set(
    (Array.isArray(p.quitarIds) ? p.quitarIds : (p.quitarId ? [p.quitarId] : [])).map((v) => String(v || '')).filter(Boolean)
  )];
  if (!accountIds.length) throw new Error('Selecciona al menos un cliente');
  // "reemplazar" sin comerciales equivale a dejar el cliente sin cartera.
  if ((accion === 'asignar' || accion === 'mover') && !userIds.length) throw new Error('Selecciona al menos un comercial');

  const team = new Map(assignableUsers().map((u) => [String(u.id), u]));
  for (const id of userIds) {
    if (!team.has(id)) throw new Error('El comercial seleccionado no está activo');
  }
  for (const id of accountIds) envRow('accounts', id, 'Cliente');

  let asignados = 0;
  let retirados = 0;
  let sinCambios = 0;
  db.exec('BEGIN');
  try {
    for (const accountId of accountIds) {
      ensureAssignmentRows(accountId);
      if (accion === 'reemplazar') {
        for (const row of activeAssignments(accountId)) {
          if (removeAssignment(accountId, row.user_id, actor)) retirados += 1;
        }
      }
      if (accion === 'quitar') {
        const targets = userIds.length ? userIds : activeAssignments(accountId).map((row) => String(row.user_id));
        for (const userId of targets) {
          if (removeAssignment(accountId, userId, actor)) retirados += 1;
          else sinCambios += 1;
        }
      } else {
        for (const userId of userIds) {
          if (addAssignment(accountId, team.get(userId), actor)) asignados += 1;
          else sinCambios += 1;
        }
        if (accion === 'mover') {
          for (const userId of quitarIds) {
            if (userIds.indexOf(userId) >= 0) continue;
            if (removeAssignment(accountId, userId, actor)) retirados += 1;
          }
        }
      }
      syncPrimaryOwner(accountId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const verbo = accion === 'quitar' ? 'retirar' : accion === 'mover' ? 'mover' : 'asignar';
  ops.logAudit(actor, verbo, 'cartera',
    accountIds.length === 1 ? accountIds[0] : `${accountIds.length} clientes`,
    `${asignados} asignados · ${retirados} retirados`);

  return { ok: true, accion, asignados, retirados, sinCambios, clientes: accountIds.length, comerciales: userIds.length };
}

/** Estados de gestión comercial de un cliente. */
const GESTION_ESTADOS = new Set(['frio', 'trabajado']);
/**
 * Marca el cliente como "en frío" o "ya trabajado" y guarda la descripción de
 * lo que se ha hablado con él. Escribir la descripción lo pasa a trabajado,
 * salvo que se indique explícitamente el estado.
 */
function clientGestion(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const ids = [...new Set(
    (Array.isArray(p.accountIds) ? p.accountIds : (p.accountId ? [p.accountId] : []))
      .map((v) => String(v || '')).filter(Boolean)
  )];
  if (!ids.length) throw new Error('Falta el cliente al que le vas a cambiar la gestión');

  const tocaNotas = p.notas !== undefined && p.notas !== null;
  const gestionPedida = String(p.gestion || '').trim().toLowerCase();
  if (gestionPedida && !GESTION_ESTADOS.has(gestionPedida)) throw new Error('Estado de gestión no válido');
  if (!tocaNotas && !gestionPedida) throw new Error('Escribe el estado o la descripción de la gestión');

  const notas = tocaNotas ? String(p.notas || '').trim().slice(0, 4000) : null;
  const quien = String((actor && (actor.nombre || actor.usuario)) || '');
  const visibles = new Set(visibleAccountRows(session).map((a) => String(a.id)));
  const actualizados = [];

  db.exec('BEGIN');
  try {
    for (const id of ids) {
      if (!visibles.has(id)) throw new Error('Ese cliente no está en tu cartera');
      const row = db.prepare('SELECT id, gestion FROM accounts WHERE id = ?').get(id);
      if (!row) throw new Error('Cliente no encontrado');
      let gestion = gestionPedida || (row.gestion === 'trabajado' ? 'trabajado' : 'frio');
      if (tocaNotas && !gestionPedida && notas) gestion = 'trabajado';
      db.prepare('UPDATE accounts SET gestion = ? WHERE id = ?').run(gestion, id);
      if (tocaNotas) {
        db.prepare('UPDATE accounts SET notas = ?, notas_at = ?, notas_por = ? WHERE id = ?')
          .run(notas, nowIso(), quien, id);
      }
      actualizados.push({ id, gestion, notas: tocaNotas ? notas : undefined });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  ops.logAudit(actor, 'gestion', 'cartera',
    ids.length === 1 ? ids[0] : `${ids.length} clientes`,
    tocaNotas ? 'descripción de gestión actualizada' :
      (gestionPedida === 'trabajado' ? 'marcado como ya trabajado' : 'marcado en frío'));

  return { ok: true, actualizados: actualizados.length, clientes: actualizados };
}

/** Historial de la cartera: por cliente o los últimos movimientos del equipo. */
function clientsHistory(payload, session) {
  const p = payload || {};
  const accountId = String(p.accountId || p.id || '');
  const limite = Math.min(300, Math.max(1, num(p.limite) || 80));
  const rows = accountId
    ? db.prepare('SELECT * FROM account_assignments WHERE account_id = ? ORDER BY created_at DESC, id DESC').all(accountId)
    : db.prepare('SELECT * FROM account_assignments ORDER BY created_at DESC, id DESC LIMIT ?').all(limite);

  const names = new Map();
  for (const row of rows) {
    if (names.has(row.account_id)) continue;
    const acc = db.prepare('SELECT nombre FROM accounts WHERE id = ?').get(String(row.account_id));
    names.set(row.account_id, acc ? acc.nombre : '');
  }

  return {
    ok: true,
    movimientos: rows.map((row) => ({
      id: row.id,
      clienteId: row.account_id,
      cliente: names.get(row.account_id) || '',
      comercialId: row.user_id,
      comercial: row.user_nombre || '',
      asignadoPor: row.asignado_por || '',
      desde: row.created_at || '',
      hasta: row.removed_at || '',
      retiradoPor: row.removed_por || '',
      activo: !row.removed_at
    }))
  };
}

/* ------------------------------------------------------------------ */
/* Agenda: reuniones con clientes                                      */
/* ------------------------------------------------------------------ */

const MEETING_TIPOS = new Set(['reunion', 'llamada', 'visita', 'demo', 'seguimiento']);
const MEETING_PROVEEDORES = new Set(['meet', 'teams', 'zoom', 'telefono', 'presencial', 'otro']);
const MEETING_ESTADOS = new Set(['programada', 'realizada', 'cancelada']);

/** Fecha local `YYYY-MM-DD` real (descarta 2026-02-31 y similares). */
function fechaISOValida(valor) {
  const f = String(valor || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return '';
  const partes = f.split('-').map(Number);
  const dt = new Date(partes[0], partes[1] - 1, partes[2]);
  if (dt.getFullYear() !== partes[0] || dt.getMonth() !== partes[1] - 1 || dt.getDate() !== partes[2]) return '';
  return f;
}

/** Hora local `HH:mm`, acepta 9:00 y la deja como 09:00. */
function horaValida(valor) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(valor || '').trim());
  if (!m) return '';
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return '';
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}

function hoyLocalISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function finDeReunion(hora, duracion) {
  const partes = String(hora || '09:00').split(':').map(Number);
  const total = (partes[0] * 60 + partes[1] + (Number(duracion) || 0)) % (24 * 60);
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

function asistentesDe(texto) {
  try {
    const lista = JSON.parse(String(texto || '[]'));
    return Array.isArray(lista) ? lista.filter((a) => a && (a.id || a.email)) : [];
  } catch (err) {
    return [];
  }
}

/**
 * Asistentes normalizados: usuarios activos del CRM por id y correos externos.
 * Se guardan con nombre y correo para que la invitación se pueda copiar.
 */
function normalizarAsistentes(lista) {
  const salida = [];
  const vistos = new Set();
  for (const bruto of (Array.isArray(lista) ? lista : [])) {
    // Acepta también un id o un correo sueltos, no solo el objeto completo.
    const a = typeof bruto === 'string'
      ? (bruto.indexOf('@') >= 0 ? { email: bruto } : { id: bruto })
      : (bruto || {});
    const id = String(a.id || '').trim();
    if (id) {
      if (vistos.has('u:' + id)) continue;
      const row = db.prepare('SELECT id, nombre, email FROM users WHERE id = ?').get(id);
      if (!row) continue;
      vistos.add('u:' + id);
      salida.push({ tipo: 'usuario', id: row.id, nombre: row.nombre || '', email: row.email || '' });
      continue;
    }
    const email = String(a.email || '').trim().toLowerCase().slice(0, 160);
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
    if (vistos.has('e:' + email)) continue;
    vistos.add('e:' + email);
    salida.push({ tipo: 'externo', id: '', nombre: String(a.nombre || '').trim().slice(0, 80), email });
  }
  return salida.slice(0, 40);
}

/** Quien tiene permiso de asignar (gerente y comerciales) ve toda la agenda. */
function verTodaLaAgenda(actor) {
  if (!actor) return false;
  if (actor.super) return true;
  return users.canAccess(actor, ['assign']);
}

/** Usuarios activos que se pueden invitar a una reunión. */
function equipoAgenda() {
  return db.prepare("SELECT id, nombre, email FROM users WHERE activo = 1 AND rol <> 'invitado' ORDER BY nombre COLLATE NOCASE")
    .all()
    .map((u) => ({ id: u.id, nombre: u.nombre || '', email: u.email || '' }));
}

function meetingPublic(row, actor) {
  const asistentes = asistentesDe(row.asistentes);
  const duracion = Number(row.duracion) || 30;
  const yoId = String((actor && actor.id) || '');
  return {
    id: row.id,
    titulo: row.titulo,
    tipo: row.tipo,
    cuentaId: row.account_id || '',
    cuenta: row.cuenta || '',
    fecha: row.fecha,
    hora: row.hora,
    duracion,
    fin: finDeReunion(row.hora, duracion),
    proveedor: row.proveedor || '',
    enlace: row.enlace || '',
    descripcion: row.descripcion || '',
    asistentes,
    estado: row.estado || 'programada',
    salaEstado: row.sala_estado || '',
    salaAbierta: row.sala_abierta || '',
    salaCerrada: row.sala_cerrada || '',
    salaPor: row.sala_por || '',
    creadoPor: row.creado_por || '',
    creadoPorId: row.creado_por_id || '',
    creado: row.creado || '',
    actualizado: row.actualizado || '',
    puedeBorrar: puedeEliminar(actor, row, 'agenda'),
    mia: Boolean(yoId) && (String(row.creado_por_id) === yoId || asistentes.some((a) => String(a.id) === yoId))
  };
}

/** Reuniones del rango pedido, con el equipo y los clientes para el formulario. */
function agendaData(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const hoy = hoyLocalISO();
  const desde = fechaISOValida(p.desde) || hoy;
  const hasta = fechaISOValida(p.hasta) || desde;
  const verTodo = verTodaLaAgenda(actor);
  const miCartera = onlyOwnPortfolio(session) ? new Set(assignedAccountIds(actor && actor.id)) : null;
  const yoId = String((actor && actor.id) || '');

  const rows = db.prepare('SELECT * FROM meetings WHERE fecha >= ? AND fecha <= ? AND is_demo = ? ORDER BY fecha, hora, id')
    .all(desde, hasta, envFlag());

  const reuniones = rows.filter((row) => {
    if (verTodo) return true;
    if (String(row.creado_por_id) === yoId) return true;
    if (asistentesDe(row.asistentes).some((a) => String(a.id) === yoId)) return true;
    return Boolean(miCartera && row.account_id && miCartera.has(String(row.account_id)));
  }).map((row) => meetingPublic(row, actor));

  return {
    ok: true,
    hoy,
    desde,
    hasta,
    yo: yoId,
    verTodo,
    reuniones,
    equipo: equipoAgenda(),
    clientes: visibleAccountRows(session).map((a) => ({ id: a.id, nombre: a.nombre, ciudad: a.ciudad || '' })),
    puedeEditar: users.canAccess(actor, ['agenda', 'edit']),
    puedeBorrar: users.canAccess(actor, ['agenda', 'delete'])
  };
}

/** Crea o actualiza una reunión de la agenda. */
function saveMeeting(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const idPedido = String(p.id || '').trim();
  const previa = idPedido
    ? db.prepare('SELECT * FROM meetings WHERE id = ? AND is_demo = ?').get(idPedido, envFlag())
    : null;
  if (idPedido && !previa) errorValidacion('Reunión no encontrada');

  const titulo = String(p.titulo || '').trim().slice(0, 140);
  if (titulo.length < 3) errorValidacion('Escribe sobre qué va a ser la reunión');
  const fecha = fechaISOValida(p.fecha);
  if (!fecha) errorValidacion('Elige una fecha válida para la reunión');
  const hora = horaValida(p.hora);
  if (!hora) errorValidacion('Elige la hora en la que empieza la reunión');
  const duracion = Math.min(600, Math.max(5, num(p.duracion) || 30));
  const tipo = MEETING_TIPOS.has(String(p.tipo)) ? String(p.tipo) : 'reunion';
  const proveedor = MEETING_PROVEEDORES.has(String(p.proveedor)) ? String(p.proveedor) : '';
  const enlace = String(p.enlace || '').trim().slice(0, 500);
  if (enlace && !/^https?:\/\/\S+$/i.test(enlace)) {
    errorValidacion('El enlace de la reunión debe empezar por http:// o https://');
  }
  const descripcion = String(p.descripcion || '').trim().slice(0, 4000);
  const asistentes = normalizarAsistentes(p.asistentes);
  const estado = MEETING_ESTADOS.has(String(p.estado)) ? String(p.estado) : 'programada';

  const accountId = String(p.accountId || p.account_id || '').trim();
  let cuenta = '';
  if (accountId) {
    const visibles = new Set(visibleAccountRows(session).map((a) => String(a.id)));
    if (!visibles.has(accountId)) errorValidacion('Ese cliente no está en tu cartera');
    const acc = db.prepare('SELECT nombre FROM accounts WHERE id = ?').get(accountId);
    if (!acc) errorValidacion('Cliente no encontrado');
    cuenta = acc.nombre || '';
  }

  const now = nowIso();
  const id = previa ? previa.id : 'MTG-' + Date.now().toString(36).toUpperCase() +
    Math.random().toString(36).slice(2, 6).toUpperCase();
  const quien = String((actor && (actor.nombre || actor.usuario)) || '');

  if (previa) {
    db.prepare(`UPDATE meetings SET titulo = ?, tipo = ?, account_id = ?, cuenta = ?, fecha = ?, hora = ?,
                  duracion = ?, proveedor = ?, enlace = ?, descripcion = ?, asistentes = ?, estado = ?, actualizado = ?
                WHERE id = ?`)
      .run(titulo, tipo, accountId, cuenta, fecha, hora, duracion, proveedor, enlace, descripcion,
        JSON.stringify(asistentes), estado, now, previa.id);
  } else {
    db.prepare(`INSERT INTO meetings (id, titulo, tipo, account_id, cuenta, fecha, hora, duracion,
                  proveedor, enlace, descripcion, asistentes, estado, creado_por_id, creado_por,
                  creado, actualizado, is_demo)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, titulo, tipo, accountId, cuenta, fecha, hora, duracion, proveedor, enlace, descripcion,
        JSON.stringify(asistentes), estado, String((actor && actor.id) || ''), quien, now, now, envFlag());
  }

  ops.logAudit(actor, previa ? 'editar' : 'crear', 'reunion', id, `${fecha} ${hora} · ${titulo}`);
  const row = db.prepare('SELECT * FROM meetings WHERE id = ?').get(id);
  return { ok: true, id, reunion: meetingPublic(row, actor) };
}

async function deleteMeeting(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = db.prepare('SELECT * FROM meetings WHERE id = ? AND is_demo = ?').get(String(p.id || ''), envFlag());
  if (!row) errorValidacion('Reunión no encontrada');
  if (!puedeEliminar(actor, row, 'agenda')) {
    const err = new Error('Solo quien creó la reunión o un administrador puede eliminarla');
    err.status = 403;
    throw err;
  }
  // Si la sala seguía abierta se cierra también en el servidor de video.
  if (String(row.sala_estado || '') === 'abierta' && livekitConfig().listo) {
    try {
      await livekitCall('DeleteRoom', { room: salaDeReunion(row) });
    } catch (err) {
      /* la sala pudo estar vacía: no impide borrar la reunión */
    }
  }
  const revocados = users.revocarInvitadosDeReunion(row.id);
  db.prepare('DELETE FROM meeting_attendance WHERE meeting_id = ?').run(row.id);
  db.prepare('DELETE FROM meetings WHERE id = ?').run(row.id);
  ops.logAudit(actor, 'eliminar', 'reunion', row.id,
    `${row.fecha} ${row.hora} · ${row.titulo}` + (revocados ? ` · invitados revocados: ${revocados}` : ''));
  return { ok: true, id: row.id, revocados };
}

/** Próximas reuniones de un cliente, para la ficha de Cuentas 360°. */
function accountMeetings(payload, session) {
  const p = payload || {};
  const accountId = String(p.accountId || p.id || '');
  if (!accountId) errorValidacion('Falta el cliente');
  const visible = visibleAccountRows(session).some((a) => String(a.id) === accountId);
  if (!visible) errorValidacion('Ese cliente no está en tu cartera');
  const hoy = hoyLocalISO();
  const reuniones = db.prepare('SELECT * FROM meetings WHERE account_id = ? AND is_demo = ? ORDER BY fecha DESC, hora DESC')
    .all(accountId, envFlag())
    .map((row) => meetingPublic(row, session && session.user));
  const proximas = reuniones
    .filter((m) => m.fecha >= hoy && m.estado === 'programada')
    .sort((a, b) => String(a.fecha + a.hora).localeCompare(String(b.fecha + b.hora)));
  return {
    ok: true,
    proximas: proximas.slice(0, 6),
    total: reuniones.length,
    ultima: reuniones.filter((m) => m.fecha < hoy || m.estado === 'realizada')[0] || null
  };
}

/* ------------------------------------------------------------------ */
/* Sala de reuniones (LiveKit)                                         */
/* ------------------------------------------------------------------ */

/**
 * Configuración del motor de video. Las variables de entorno mandan; si no
 * existen se usan los valores guardados desde Ajustes. El secreto nunca sale
 * de aquí: al navegador solo viaja un token firmado por reunión.
 */
function livekitConfig() {
  const s = rawSettings();
  const url = String(process.env.LIVEKIT_URL || s.livekit_url || '').trim();
  const key = String(process.env.LIVEKIT_API_KEY || s.livekit_key || '').trim();
  const secret = String(process.env.LIVEKIT_API_SECRET || s.livekit_secret || '').trim();
  return {
    url, key, secret,
    listo: Boolean(url && key && secret),
    origen: process.env.LIVEKIT_API_SECRET ? 'entorno' : (s.livekit_secret ? 'crm' : '')
  };
}

function maskSecret(value) {
  const v = String(value || '');
  if (!v) return '';
  if (v.length <= 4) return '••••';
  return '••••••' + v.slice(-4);
}

function salaConfigData() {
  const cfg = livekitConfig();
  return {
    ok: true,
    url: cfg.url,
    key: cfg.key,
    keyMasked: maskSecret(cfg.key),
    secretSet: Boolean(cfg.secret),
    secretMasked: maskSecret(cfg.secret),
    listo: cfg.listo,
    origen: cfg.origen
  };
}

function saveSalaConfig(payload) {
  const p = payload || {};
  const url = String(p.url || '').trim();
  if (url && !/^wss?:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(url)) {
    errorValidacion('La URL de la sala debe empezar por wss:// (por ejemplo wss://tu-proyecto.livekit.cloud)');
  }
  const key = String(p.key || '').trim();
  if (key && !/^[A-Za-z0-9]{8,64}$/.test(key)) errorValidacion('La API Key de LiveKit no tiene un formato válido');
  const secret = String(p.secret || '').trim();
  if (secret && secret.length < 24) errorValidacion('El secreto de LiveKit parece incompleto');
  const borrar = p.clear === true || String(p.clear) === 'true';

  if (borrar) {
    for (const k of ['livekit_url', 'livekit_key', 'livekit_secret']) {
      db.prepare('DELETE FROM settings WHERE key = ?').run(k);
    }
    return salaConfigData();
  }
  if (url) putSetting('livekit_url', url.replace(/\/+$/, ''));
  if (key) putSetting('livekit_key', key);
  // Igual que la contraseña de Gmail: vacío nunca borra el secreto guardado.
  if (secret) putSetting('livekit_secret', secret);
  putSetting('livekit_updated', nowIso());
  return salaConfigData();
}

function base64urlJson(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

/** Firma un JWT HS256 como los que espera LiveKit. */
function jwtLiveKit(claims) {
  const cfg = livekitConfig();
  const head = base64urlJson({ alg: 'HS256', typ: 'JWT' });
  const body = base64urlJson(claims);
  const datos = head + '.' + body;
  const firma = crypto.createHmac('sha256', cfg.secret).update(datos).digest('base64url');
  return datos + '.' + firma;
}

function tokenServidorSala(room) {
  const cfg = livekitConfig();
  const ahora = Math.floor(Date.now() / 1000);
  return jwtLiveKit({
    iss: cfg.key,
    sub: 'crm-sala',
    jti: crypto.randomUUID(),
    nbf: ahora - 10,
    exp: ahora + 300,
    // Las operaciones sobre participantes exigen el permiso ligado a la sala.
    video: room
      ? { room, roomAdmin: true, roomList: true, roomCreate: true }
      : { roomAdmin: true, roomList: true, roomCreate: true }
  });
}

/** Token de una persona para entrar a una sala concreta. */
function tokenDeSala(actor, row, puedeEntrar, moderador) {
  const cfg = livekitConfig();
  const ahora = Math.floor(Date.now() / 1000);
  const invitado = String(actor.rol) === 'invitado';
  const permite = Boolean(puedeEntrar);
  return jwtLiveKit({
    iss: cfg.key,
    sub: identidadSala(actor),
    jti: crypto.randomUUID(),
    nbf: ahora - 10,
    exp: ahora + 6 * 60 * 60,
    name: String(actor.nombre || actor.usuario || 'Invitado').slice(0, 60),
    metadata: JSON.stringify({ rol: actor.rol || '', reunion: row.id, moderador: Boolean(moderador) }),
    video: {
      roomJoin: true,
      room: salaDeReunion(row),
      canPublish: permite,
      canSubscribe: permite,
      canPublishData: true,
      roomAdmin: Boolean(moderador),
      roomRecord: false
    }
  });
}

function identidadSala(actor) {
  return 'u-' + String((actor && actor.id) || '');
}

function salaDeReunion(row) {
  return 'crm-' + String(row.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
}

function livekitHttp() {
  return String(livekitConfig().url || '').replace(/^ws/, 'http').replace(/\/+$/, '');
}

/** Llamada a la API de administración de LiveKit (Twirp). */
async function livekitCall(metodo, cuerpo) {
  const cfg = livekitConfig();
  if (!cfg.listo) {
    const err = new Error('La sala de reuniones no está configurada: faltan la URL o las llaves de LiveKit');
    err.status = 400;
    throw err;
  }
  const sala = cuerpo && cuerpo.room ? String(cuerpo.room) : '';
  let res;
  try {
    res = await fetch(livekitHttp() + '/twirp/livekit.RoomService/' + metodo, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenServidorSala(sala) },
      body: JSON.stringify(cuerpo || {})
    });
  } catch (err) {
    const e = new Error('No se pudo hablar con el servidor de video: ' + err.message);
    e.status = 502;
    throw e;
  }
  const texto = await res.text();
  if (!res.ok) {
    let detalle = texto;
    try {
      const j = JSON.parse(texto);
      detalle = j.msg || j.message || texto;
    } catch (e) { /* respuesta no JSON */ }
    const err = new Error(String(detalle || 'error de LiveKit').slice(0, 220));
    err.status = 502;
    err.livekit = true;
    throw err;
  }
  try {
    return texto ? JSON.parse(texto) : {};
  } catch (e) {
    return {};
  }
}

function reunionPorId(id) {
  return db.prepare('SELECT * FROM meetings WHERE id = ? AND is_demo = ?').get(String(id || ''), envFlag()) || null;
}

/** Quién puede entrar a la sala de una reunión. */
function puedeEntrarSala(row, actor) {
  if (!actor) return false;
  if (actor.super || verTodaLaAgenda(actor)) return true;
  const yo = String(actor.id || '');
  if (String(row.creado_por_id) === yo) return true;
  if (asistentesDe(row.asistentes).some((a) => String(a.id) === yo)) return true;
  if (String(actor.rol) === 'invitado') return String(actor.reunionId || '') === String(row.id);
  // Una sala abierta está a disposición de todo el equipo con permiso de sala.
  if (String(row.sala_estado || '') === 'abierta') return users.canAccess(actor, ['sala']);
  if (row.account_id) return assignedAccountIds(yo).map(String).indexOf(String(row.account_id)) >= 0;
  return false;
}

/**
 * Salas abiertas del equipo: las ve cualquiera con permiso de sala aunque no
 * esté invitado a la reunión (una sala abierta es una puerta abierta).
 */
function salasAbiertas(payload, session) {
  const actor = session && session.user;
  const hoy = hoyLocalISO();
  const rows = db.prepare(
    "SELECT * FROM meetings WHERE sala_estado = 'abierta' AND fecha >= ? AND is_demo = ? ORDER BY hora DESC LIMIT 20"
  ).all(hoy, envFlag());
  return {
    ok: true,
    salas: rows.map((row) => {
      const pub = meetingPublic(row, actor);
      pub.organizador = row.creado_por || '';
      pub.soyModerador = esModeradorSala(row, actor);
      pub.propia = String(row.creado_por_id) === String((actor && actor.id) || '');
      return pub;
    })
  };
}

/** Quién puede iniciar, terminar, admitir y expulsar. */
function esModeradorSala(row, actor) {
  if (!actor) return false;
  if (actor.super || verTodaLaAgenda(actor)) return true;
  return String(row.creado_por_id) === String((actor && actor.id) || '');
}

/** Fecha/hora local de la reunión (fin + margen) en ISO para la caducidad. */
function finDeReunionISO(row, margenMinutos) {
  const partes = String(row.hora || '00:00').split(':');
  const base = new Date(`${row.fecha}T${String(partes[0] || '00').padStart(2, '0')}:${String(partes[1] || '00').padStart(2, '0')}:00`);
  if (Number.isNaN(base.getTime())) return '';
  const fin = base.getTime() + ((Number(row.duracion) || 30) + (margenMinutos === undefined ? 120 : margenMinutos)) * 60000;
  return new Date(fin).toISOString();
}

function asistenciaAbierta(meetingId, userId) {
  return db.prepare(
    "SELECT * FROM meeting_attendance WHERE meeting_id = ? AND user_id = ? AND salio = '' ORDER BY entro DESC LIMIT 1"
  ).get(String(meetingId), String(userId)) || null;
}

/** Lo que necesita la sala en el navegador para entrar. */
async function salaData(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!puedeEntrarSala(row, actor)) {
    const err = new Error('No tienes acceso a la sala de esta reunión');
    err.status = 403;
    throw err;
  }

  const invitado = String(actor.rol) === 'invitado';
  const moderador = esModeradorSala(row, actor);
  const estado = String(row.sala_estado || '');
  const reunion = meetingPublic(row, actor);

  if (estado !== 'abierta') {
    return {
      ok: true,
      reunion,
      sala: { id: salaDeReunion(row), estado },
      esperando: true,
      moderador,
      invitado,
      motivo: estado === 'cerrada'
        ? 'Esta reunión ya terminó.'
        : (invitado ? 'La sala todavía no está abierta. Espera a que el anfitrión la inicie.' : 'La sala está cerrada. Pulsa Iniciar sala para abrirla.')
    };
  }

  const cfg = livekitConfig();
  if (!cfg.listo) errorValidacion('La sala de reuniones no está configurada en Ajustes');

  // El invitado entra en modo espera: sin ver ni oír hasta que lo admitan.
  const yaAdmitido = invitado
    ? Boolean((db.prepare(
      "SELECT admitido FROM meeting_attendance WHERE meeting_id = ? AND user_id = ? AND salio = '' ORDER BY entro DESC LIMIT 1"
    ).get(String(row.id), String(actor.id)) || {}).admitido)
    : true;

  return {
    ok: true,
    reunion,
    sala: { id: salaDeReunion(row), estado, abierta: row.sala_abierta || '' },
    esperando: false,
    url: cfg.url,
    token: tokenDeSala(actor, row, yaAdmitido, moderador),
    identidad: identidadSala(actor),
    nombre: actor.nombre || actor.usuario || 'Invitado',
    moderador,
    invitado,
    admitido: yaAdmitido,
    yo: String(actor.id || '')
  };
}

/** Abre la sala de una reunión (solo moderadores). */
async function iniciarSala(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!esModeradorSala(row, actor)) {
    const err = new Error('Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede abrir la sala');
    err.status = 403;
    throw err;
  }
  // Valida credenciales y conexión antes de abrir la sala.
  await livekitCall('ListRooms', {});

  const now = nowIso();
  const quien = String(actor.nombre || actor.usuario || '');
  db.prepare('UPDATE meetings SET sala_estado = ?, sala_abierta = ?, sala_cerrada = ?, sala_por = ?, actualizado = ? WHERE id = ?')
    .run('abierta', now, '', quien, now, row.id);
  ops.logAudit(actor, 'abrir_sala', 'reunion', row.id, row.titulo);
  return salaData({ meetingId: row.id }, session);
}

/** Termina la reunión: cierra la sala para todos y revoca a los invitados. */
async function terminarSala(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!esModeradorSala(row, actor)) {
    const err = new Error('Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede terminarla');
    err.status = 403;
    throw err;
  }

  let desconectados = false;
  let avisoCierre = '';
  if (livekitConfig().listo) {
    try {
      await livekitCall('DeleteRoom', { room: salaDeReunion(row) });
      desconectados = true;
    } catch (err) {
      // Si la sala no existía (nadie llegó a entrar) no es un error real.
      if (!/not ?found|no existe|does not exist|no encontrad|empty/i.test(err.message || '')) {
        avisoCierre = 'No se pudo desconectar a los participantes del servidor de video: ' + err.message;
      } else {
        desconectados = true;
      }
    }
  }

  const now = nowIso();
  const fin = String(actor.nombre || actor.usuario || '');
  db.prepare('UPDATE meetings SET sala_estado = ?, sala_cerrada = ?, sala_por = ?, actualizado = ? WHERE id = ?')
    .run('cerrada', now, fin, now, row.id);
  // Cierra la asistencia de quienes seguían dentro.
  db.prepare(`UPDATE meeting_attendance SET salio = ?,
                segundos = CAST((julianday(?) - julianday(entro)) * 86400 AS INTEGER)
              WHERE meeting_id = ? AND salio = ''`).run(now, now, row.id);
  // Y corta el acceso de los invitados de esta reunión en el acto.
  const revocados = users.revocarInvitadosDeReunion(row.id);

  ops.logAudit(actor, 'terminar_sala', 'reunion', row.id, `invitados revocados: ${revocados}`);
  return {
    ok: true,
    estado: 'cerrada',
    revocados,
    desconectados,
    advertencia: avisoCierre,
    mensaje: 'Reunión terminada. La sala quedó cerrada y los invitados ya no pueden entrar.' +
      (avisoCierre ? ' (Aviso: no se pudo cerrar la conexión de video de quienes estaban dentro.)' : '')
  };
}

/** Crea la cuenta temporal de un invitado externo para esta reunión. */
function invitarExterno(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!esModeradorSala(row, actor)) {
    const err = new Error('Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede invitar externos');
    err.status = 403;
    throw err;
  }
  const limite = String(row.sala_estado || '') === 'cerrada'
    ? finDeReunionISO(row, 0)
    : finDeReunionISO(row, 120);
  const res = users.crearInvitadoDeReunion({
    nombre: p.nombre,
    email: p.email,
    reunionId: row.id,
    accesoHasta: limite,
    usuario: p.usuario
  });
  ops.logAudit(actor, 'invitar', 'reunion', row.id, (p.nombre || '') + ' · ' + (p.email || 'sin correo'));
  return Object.assign({ ok: true, reunion: meetingPublic(row, actor) }, res);
}

/** Equipo del CRM al que un moderador puede invitar a la reunión. */
function invitablesReunion(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!esModeradorSala(row, actor)) {
    const err = new Error('Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede invitar');
    err.status = 403;
    throw err;
  }
  const ya = new Set(asistentesDe(row.asistentes).map((a) => String(a.id || '')).filter(Boolean));
  // El organizador ya está dentro de la reunión: no hace falta invitarlo.
  const excluidos = new Set([String(actor.id || ''), String(row.creado_por_id || '')]);
  const equipo = db.prepare(
    "SELECT id, nombre, usuario, rol, email FROM users WHERE activo = 1 AND rol <> 'invitado' ORDER BY nombre COLLATE NOCASE"
  ).all()
    .filter((u) => !excluidos.has(String(u.id)))
    .map((u) => ({
      id: u.id,
      nombre: u.nombre || u.usuario,
      rol: u.rol,
      rolLabel: users.roleLabel(u.rol),
      yaInvitado: ya.has(String(u.id))
    }));
  return { ok: true, equipo };
}

/**
 * Invita a un compañero del CRM a la reunión: queda como asistente y entra
 * con su propio usuario (no necesita credenciales temporales).
 */
function invitarColaborador(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!esModeradorSala(row, actor)) {
    const err = new Error('Solo quien organiza la reunión o tiene permiso para ver toda la agenda puede invitar');
    err.status = 403;
    throw err;
  }
  const u = db.prepare('SELECT id, nombre, usuario, email, rol, activo FROM users WHERE id = ?').get(String(p.userId || ''));
  if (!u || !u.activo || String(u.rol) === 'invitado') {
    errorValidacion('Ese usuario del CRM no está disponible para invitar');
  }
  const asistentes = asistentesDe(row.asistentes);
  const yaEstaba = asistentes.some((a) => String(a.id) === String(u.id));
  if (!yaEstaba) {
    asistentes.push({ tipo: 'usuario', id: u.id, nombre: u.nombre || '', email: u.email || '' });
    db.prepare('UPDATE meetings SET asistentes = ?, actualizado = ? WHERE id = ?')
      .run(JSON.stringify(asistentes), nowIso(), row.id);
    ops.logAudit(actor, 'invitar', 'reunion', row.id, 'colaborador · ' + (u.nombre || u.usuario));
  }
  const fresca = db.prepare('SELECT * FROM meetings WHERE id = ?').get(row.id);
  return { ok: true, yaEstaba, invitado: { id: u.id, nombre: u.nombre || u.usuario }, reunion: meetingPublic(fresca, actor) };
}

/** Invitados, asistencia y estado de la sala (se consulta en vivo). */
async function salaEstado(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!puedeEntrarSala(row, actor)) {
    const err = new Error('No tienes acceso a esta sala');
    err.status = 403;
    throw err;
  }
  const moderador = esModeradorSala(row, actor);
  const invitado = String(actor.rol) === 'invitado';

  let conectados = [];
  // La lista de conectados solo la necesita el moderador (para la sala de espera).
  if (moderador && livekitConfig().listo && String(row.sala_estado || '') === 'abierta') {
    try {
      const res = await livekitCall('ListParticipants', { room: salaDeReunion(row) });
      conectados = (res && res.participants) || [];
    } catch (err) {
      conectados = [];
    }
  }
  const dentro = new Map(conectados.map((x) => [String(x.identity || ''), x]));

  const asistencia = db.prepare('SELECT * FROM meeting_attendance WHERE meeting_id = ? ORDER BY entro DESC LIMIT 60')
    .all(row.id)
    .map((a) => ({
      id: a.id,
      userId: a.user_id,
      nombre: a.nombre,
      rol: a.rol,
      entro: a.entro,
      salio: a.salio,
      segundos: Number(a.segundos) || 0,
      admitido: Boolean(a.admitido),
      dentro: Boolean(a.user_id && dentro.has(identidadSala({ id: a.user_id })))
    }));

  const invitados = users.invitadosDeReunion(row.id).map((inv) => {
    const fila = asistencia.find((a) => String(a.userId) === String(inv.id) && !a.salio) ||
      asistencia.find((a) => String(a.userId) === String(inv.id));
    return {
      id: inv.id,
      nombre: inv.nombre,
      usuario: inv.usuario,
      email: inv.email,
      estado: inv.estado,
      acceso_hasta: inv.acceso_hasta,
      admitido: Boolean(fila && fila.admitido),
      dentro: Boolean(fila && fila.dentro)
    };
  });

  const miFila = asistencia.find((a) => String(a.userId) === String(actor.id) && !a.salio);

  // Compañeros del CRM invitados a la reunión (los que no son invitados externos).
  const idsEquipo = asistentesDe(row.asistentes).map((a) => String(a.id || '')).filter(Boolean);
  const filasEquipo = idsEquipo.length
    ? db.prepare(`SELECT id, nombre, rol FROM users WHERE id IN (${idsEquipo.map(() => '?').join(',')})`).all(...idsEquipo)
    : [];
  const porIdEquipo = new Map(filasEquipo.map((u) => [String(u.id), u]));
  const equipo = idsEquipo.map((id) => {
    const u = porIdEquipo.get(id) || {};
    return {
      id,
      nombre: u.nombre || '',
      rol: u.rol || '',
      rolLabel: u.rol ? users.roleLabel(u.rol) : '',
      dentro: Boolean(dentro.has(identidadSala({ id: id })))
    };
  });

  return {
    ok: true,
    reunion: meetingPublic(row, actor),
    estado: String(row.sala_estado || ''),
    abierta: row.sala_abierta || '',
    cerrada: row.sala_cerrada || '',
    moderador,
    invitado,
    admitido: invitado ? Boolean(miFila && miFila.admitido) : true,
    dentro: conectados.map((x) => ({ identidad: x.identity, nombre: x.name || x.identity })),
    invitados,
    equipo,
    asistencia
  };
}

/** El invitado (o el equipo) avisa que entró o salió de la sala. */
function registrarAsistencia(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!puedeEntrarSala(row, actor)) {
    const err = new Error('No tienes acceso a esta sala');
    err.status = 403;
    throw err;
  }
  const now = nowIso();
  const invitado = String(actor.rol) === 'invitado';
  if (String(p.accion || 'entrar') === 'salir') {
    const abierta = asistenciaAbierta(row.id, actor.id);
    if (abierta) {
      db.prepare(`UPDATE meeting_attendance SET salio = ?,
                    segundos = CAST((julianday(?) - julianday(entro)) * 86400 AS INTEGER) WHERE id = ?`)
        .run(now, now, abierta.id);
    }
    return { ok: true, dentro: false };
  }
  if (asistenciaAbierta(row.id, actor.id)) return { ok: true, dentro: true };
  const id = 'ATT-' + Date.now().toString(36).toUpperCase() + crypto.randomInt(10, 99);
  db.prepare(`INSERT INTO meeting_attendance (id, meeting_id, user_id, nombre, rol, entro, salio, segundos, admitido, is_demo)
              VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?)`)
    .run(id, row.id, String(actor.id || ''), String(actor.nombre || actor.usuario || ''),
      String(actor.rol || ''), now, invitado ? 0 : 1, envFlag());
  return { ok: true, dentro: true, admitido: !invitado };
}

/** El moderador deja entrar a un invitado que está esperando. */
async function admitirInvitado(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!esModeradorSala(row, actor)) {
    const err = new Error('Solo el moderador puede admitir invitados');
    err.status = 403;
    throw err;
  }
  const objetivo = db.prepare('SELECT * FROM users WHERE id = ?').get(String(p.userId || p.identity || '').replace(/^u-/, ''));
  if (!objetivo) errorValidacion('Invitado no encontrado');
  const identity = identidadSala(objetivo);
  await livekitCall('UpdateParticipant', {
    room: salaDeReunion(row),
    identity,
    permission: { canSubscribe: true, canPublish: true, canPublishData: true }
  });
  db.prepare(`UPDATE meeting_attendance SET admitido = 1
              WHERE meeting_id = ? AND user_id = ? AND salio = ''`).run(row.id, objetivo.id);
  ops.logAudit(actor, 'admitir', 'reunion', row.id, objetivo.nombre || objetivo.usuario);
  return { ok: true, admitido: identity };
}

/** El moderador saca a alguien de la sala. */
async function expulsarParticipante(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const row = reunionPorId(p.meetingId || p.id);
  if (!row) errorValidacion('Reunión no encontrada');
  if (!esModeradorSala(row, actor)) {
    const err = new Error('Solo el moderador puede sacar a alguien de la sala');
    err.status = 403;
    throw err;
  }
  const identity = String(p.identity || p.userId || '');
  if (!identity) errorValidacion('Falta la persona a sacar');
  try {
    await livekitCall('RemoveParticipant', { room: salaDeReunion(row), identity });
  } catch (err) {
    if (!/not ?found|no existe|does not exist|no encontrad/i.test(err.message || '')) throw err;
  }
  const now = nowIso();
  db.prepare(`UPDATE meeting_attendance SET salio = ?,
                segundos = CAST((julianday(?) - julianday(entro)) * 86400 AS INTEGER)
              WHERE meeting_id = ? AND user_id = ? AND salio = ''`)
    .run(now, now, row.id, identity.replace(/^u-/, ''));
  ops.logAudit(actor, 'expulsar', 'reunion', row.id, identity);
  return { ok: true };
}

/** Prueba de conexión con LiveKit desde Ajustes. */
async function probarSala() {
  const cfg = livekitConfig();
  if (!cfg.listo) errorValidacion('Faltan la URL, la API Key o el secreto de LiveKit');
  const res = await livekitCall('ListRooms', {});
  const salas = (res && res.rooms) || [];
  return {
    ok: true,
    url: cfg.url,
    salas: salas.length,
    mensaje: salas.length
      ? 'Conexión correcta. Ahora mismo hay ' + salas.length + ' sala(s) abierta(s).'
      : 'Conexión correcta con LiveKit. Todavía no hay salas abiertas.'
  };
}



/* ------------------------------------------------------------------ */
/* Proyectos realizados y material de apoyo                            */
/* ------------------------------------------------------------------ */

const LIBRARY_CATEGORIAS = [
  'Guía de ventas', 'Producto', 'Precios y cotizaciones', 'Objeciones',
  'Procesos internos', 'Plantillas', 'Capacitación', 'Marketing',
  'Demos interactivas', 'Portafolio y marca', 'Propuestas', 'Otro'
];
const LIBRARY_TIPOS = new Set(['guia', 'documento', 'video', 'enlace', 'plantilla']);
/* Estados del proyecto: por hacer, vigente (en curso) o finalizado. */
const PROJECT_ESTADOS = new Set(['pendiente', 'vigente', 'finalizado']);

/** Etiquetas y servicios: lista separada por comas, punto y coma o líneas. */
function listaEtiquetas(valor) {
  return String(valor || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function projectPublic(row) {
  return {
    id: row.id,
    titulo: row.titulo,
    cliente: row.cliente || '',
    cuentaId: row.account_id || '',
    sector: row.sector || '',
    ciudad: row.ciudad || '',
    departamento: row.departamento || '',
    fecha: row.fecha || '',
    estado: PROJECT_ESTADOS.has(String(row.estado)) ? String(row.estado) : 'vigente',
    resumen: row.resumen || '',
    resultados: String(row.resultados || '').split('\n').map((s) => s.trim()).filter(Boolean),
    servicios: listaEtiquetas(row.servicios),
    valor: Number(row.valor) || 0,
    enlace: row.enlace || '',
    destacado: Boolean(row.destacado),
    creadoPor: row.creado_por || '',
    creadoPorId: row.creado_por_id || '',
    creado: row.creado || '',
    actualizado: row.actualizado || ''
  };
}

function libraryPublic(row) {
  return {
    id: row.id,
    titulo: row.titulo,
    categoria: row.categoria || 'Otro',
    tipo: row.tipo || 'guia',
    resumen: row.resumen || '',
    contenido: row.contenido || '',
    enlace: row.enlace || '',
    etiquetas: listaEtiquetas(row.etiquetas),
    fijado: Boolean(row.fijado),
    creadoPor: row.creado_por || '',
    creadoPorId: row.creado_por_id || '',
    creado: row.creado || '',
    actualizado: row.actualizado || ''
  };
}

/** Solo quien creó el registro o quien tiene permiso de borrar puede eliminarlo. */
function puedeEliminar(actor, row, seccion) {
  if (!actor) return false;
  if (actor.super) return true;
  if (String(row.creado_por_id || '') === String(actor.id || '')) return true;
  return users.canAccess(actor, [seccion, 'delete']);
}

/** Proyectos: por hacer, vigentes y realizados (portafolio compartido). */
function projectsData(payload, session) {
  const actor = session && session.user;
  const filas = db.prepare("SELECT * FROM projects" + realOnly() +
    " ORDER BY CASE estado WHEN 'vigente' THEN 0 WHEN 'pendiente' THEN 1 ELSE 2 END," +
    ' destacado DESC, fecha DESC, titulo COLLATE NOCASE').all();
  const proyectos = filas.map(projectPublic);
  const sectores = [...new Set(proyectos.map((p) => p.sector).filter(Boolean))].sort();
  const porEstado = (estado) => proyectos.filter((p) => p.estado === estado).length;
  return {
    ok: true,
    proyectos,
    sectores,
    stats: {
      total: proyectos.length,
      vigentes: porEstado('vigente'),
      pendientes: porEstado('pendiente'),
      finalizados: porEstado('finalizado'),
      sectores: sectores.length,
      destacados: proyectos.filter((p) => p.destacado).length,
      valor: proyectos.reduce((suma, p) => suma + (Number(p.valor) || 0), 0)
    },
    clientes: visibleAccountRows(session).map((a) => ({ id: a.id, nombre: a.nombre, ciudad: a.ciudad || '', estado: a.estado || '' })),
    yo: String((actor && actor.id) || ''),
    puedeEditar: users.canAccess(actor, ['projects', 'edit']),
    puedeBorrar: users.canAccess(actor, ['projects', 'delete'])
  };
}

function saveProject(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const idPedido = String(p.id || '').trim();
  const previa = idPedido
    ? db.prepare('SELECT * FROM projects WHERE id = ? AND is_demo = ?').get(idPedido, envFlag())
    : null;
  if (idPedido && !previa) errorValidacion('Proyecto no encontrado');

  const titulo = text(p.titulo, 140);
  if (titulo.length < 3) errorValidacion('Escribe el nombre del proyecto');
  const resumen = text(p.resumen, 2000);
  if (resumen.length < 10) errorValidacion('Escribe un resumen de lo que se hizo en el proyecto');

  const accountId = String(p.accountId || '').trim();
  let cliente = text(p.cliente, 140);
  let ciudad = text(p.ciudad, 80);
  let departamento = text(p.departamento, 60);
  if (accountId) {
    const visibles = new Set(visibleAccountRows(session).map((a) => String(a.id)));
    if (!visibles.has(accountId)) errorValidacion('Ese cliente no está en tu cartera');
    const acc = db.prepare('SELECT nombre, ciudad, estado FROM accounts WHERE id = ?').get(accountId);
    if (acc) {
      cliente = acc.nombre || cliente;
      ciudad = ciudad || acc.ciudad || '';
      departamento = departamento || acc.estado || '';
    }
  }

  const fecha = p.fecha === '' || p.fecha === undefined ? (previa ? previa.fecha : '') : fechaISOValida(p.fecha);
  if (p.fecha && !fecha) errorValidacion('Elige una fecha válida para el proyecto');
  const enlace = text(p.enlace, 500);
  if (enlace && !/^https?:\/\/\S+$/i.test(enlace)) {
    errorValidacion('El enlace del proyecto debe empezar por http:// o https://');
  }
  const valor = Math.max(0, Math.min(999999999, Math.round(num(p.valor))));
  const destacado = !(p.destacado === false || String(p.destacado) === 'false');
  const estadoPedido = String(p.estado || '');
  const estado = PROJECT_ESTADOS.has(estadoPedido)
    ? estadoPedido
    : (previa && PROJECT_ESTADOS.has(String(previa.estado)) ? String(previa.estado) : 'vigente');

  const now = nowIso();
  const id = previa ? previa.id : 'PRY-' + Date.now().toString(36).toUpperCase() +
    Math.random().toString(36).slice(2, 6).toUpperCase();
  const valores = [
    titulo, cliente, accountId, text(p.sector, 80), ciudad, departamento, fecha, estado, resumen,
    text(p.resultados, 4000), listaEtiquetas(p.servicios).join(', '), valor, enlace, destacado ? 1 : 0
  ];
  if (previa) {
    db.prepare(`UPDATE projects SET titulo = ?, cliente = ?, account_id = ?, sector = ?, ciudad = ?,
                  departamento = ?, fecha = ?, estado = ?, resumen = ?, resultados = ?, servicios = ?,
                  valor = ?, enlace = ?, destacado = ?, actualizado = ? WHERE id = ?`)
      .run(...valores, now, previa.id);
  } else {
    db.prepare(`INSERT INTO projects (id, titulo, cliente, account_id, sector, ciudad, departamento,
                  fecha, estado, resumen, resultados, servicios, valor, enlace, destacado, creado_por_id,
                  creado_por, creado, actualizado, is_demo)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, ...valores, String((actor && actor.id) || ''),
        String((actor && (actor.nombre || actor.usuario)) || ''), now, now, envFlag());
  }
  ops.logAudit(actor, previa ? 'editar' : 'crear', 'proyecto', id, titulo);
  return { ok: true, id, proyecto: projectPublic(db.prepare('SELECT * FROM projects WHERE id = ?').get(id)) };
}

function deleteProject(payload, session) {
  const actor = session && session.user;
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND is_demo = ?')
    .get(String((payload && payload.id) || ''), envFlag());
  if (!row) errorValidacion('Proyecto no encontrado');
  if (!puedeEliminar(actor, row, 'projects')) {
    const err = new Error('Solo quien creó el proyecto o un administrador puede eliminarlo');
    err.status = 403;
    throw err;
  }
  db.prepare('DELETE FROM projects WHERE id = ?').run(row.id);
  ops.logAudit(actor, 'eliminar', 'proyecto', row.id, row.titulo);
  return { ok: true, id: row.id };
}

/** Material de apoyo: guías y documentos que consulta el equipo comercial. */
function libraryData(payload, session) {
  const actor = session && session.user;
  const items = db.prepare('SELECT * FROM library_items' + realOnly() +
    ' ORDER BY fijado DESC, categoria COLLATE NOCASE, titulo COLLATE NOCASE').all().map(libraryPublic);
  const categorias = [...new Set(items.map((i) => i.categoria).filter(Boolean))].sort();
  return {
    ok: true,
    items,
    categorias,
    stats: {
      total: items.length,
      categorias: categorias.length,
      fijados: items.filter((i) => i.fijado).length,
      documentos: items.filter((i) => i.contenido).length
    },
    yo: String((actor && actor.id) || ''),
    puedeEditar: users.canAccess(actor, ['library', 'edit']),
    puedeBorrar: users.canAccess(actor, ['library', 'delete'])
  };
}

function saveLibraryItem(payload, session) {
  const actor = session && session.user;
  const p = payload || {};
  const idPedido = String(p.id || '').trim();
  const previo = idPedido
    ? db.prepare('SELECT * FROM library_items WHERE id = ? AND is_demo = ?').get(idPedido, envFlag())
    : null;
  if (idPedido && !previo) errorValidacion('Material no encontrado');

  const titulo = text(p.titulo, 140);
  if (titulo.length < 3) errorValidacion('Escribe el título del material');
  const categoria = LIBRARY_CATEGORIAS.indexOf(String(p.categoria || '')) >= 0 ? String(p.categoria) : 'Otro';
  const tipo = LIBRARY_TIPOS.has(String(p.tipo)) ? String(p.tipo) : 'guia';
  const contenido = text(p.contenido, 20000);
  const enlace = text(p.enlace, 500);
  if (enlace && !/^https?:\/\/\S+$/i.test(enlace)) {
    errorValidacion('El enlace debe empezar por http:// o https://');
  }
  if (!contenido && !enlace) errorValidacion('Escribe el contenido o agrega un enlace para consultarlo');
  const resumen = text(p.resumen, 300);
  const fijado = !(p.fijado === false || String(p.fijado) === 'false');

  const now = nowIso();
  const id = previo ? previo.id : 'MAT-' + Date.now().toString(36).toUpperCase() +
    Math.random().toString(36).slice(2, 6).toUpperCase();
  const valores = [titulo, categoria, tipo, resumen, contenido, enlace, listaEtiquetas(p.etiquetas).join(', '), fijado ? 1 : 0];
  if (previo) {
    db.prepare(`UPDATE library_items SET titulo = ?, categoria = ?, tipo = ?, resumen = ?, contenido = ?,
                  enlace = ?, etiquetas = ?, fijado = ?, actualizado = ? WHERE id = ?`)
      .run(...valores, now, previo.id);
  } else {
    db.prepare(`INSERT INTO library_items (id, titulo, categoria, tipo, resumen, contenido, enlace,
                  etiquetas, fijado, creado_por_id, creado_por, creado, actualizado, is_demo)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, ...valores, String((actor && actor.id) || ''),
        String((actor && (actor.nombre || actor.usuario)) || ''), now, now, envFlag());
  }
  ops.logAudit(actor, previo ? 'editar' : 'crear', 'material', id, titulo);
  return { ok: true, id, item: libraryPublic(db.prepare('SELECT * FROM library_items WHERE id = ?').get(id)) };
}

function deleteLibraryItem(payload, session) {
  const actor = session && session.user;
  const row = db.prepare('SELECT * FROM library_items WHERE id = ? AND is_demo = ?')
    .get(String((payload && payload.id) || ''), envFlag());
  if (!row) errorValidacion('Material no encontrado');
  if (!puedeEliminar(actor, row, 'library')) {
    const err = new Error('Solo quien creó el material o un administrador puede eliminarlo');
    err.status = 403;
    throw err;
  }
  db.prepare('DELETE FROM library_items WHERE id = ?').run(row.id);
  ops.logAudit(actor, 'eliminar', 'material', row.id, row.titulo);
  return { ok: true, id: row.id };
}

/** Demos: catálogo de proyectos con demos de prueba (VozIA, etc.). */
function demosData(payload, session) {
  return demos.catalog(session);
}

/* ------------------------------------------------------------------ */
/* Datos de prueba: se ocultan en modo real y siguen en simulación     */
/* ------------------------------------------------------------------ */

function demoCounts() {
  return {
    accounts: Number(db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE is_demo = 1').get().n),
    quotes: Number(db.prepare('SELECT COUNT(*) AS n FROM quotes WHERE is_demo = 1').get().n)
  };
}

function demoData() {
  const rows = db.prepare('SELECT id, nombre, owner, owner_id, is_demo, created_at FROM accounts ORDER BY is_demo DESC, nombre COLLATE NOCASE').all();
  return {
    ok: true,
    accounts: rows.map((a) => ({
      id: a.id,
      nombre: a.nombre,
      owner: a.owner || '',
      ownerId: a.owner_id || '',
      demo: Boolean(a.is_demo),
      created_at: a.created_at || ''
    })),
    counts: demoCounts(),
    real: realMode()
  };
}

/** Marca o desmarca cuentas (y sus cotizaciones) como prueba. */
function setAccountsDemo(payload) {
  const p = payload || {};
  const ids = Array.isArray(p.ids) ? p.ids.map(String).filter(Boolean) : [];
  if (!ids.length) throw new Error('Selecciona al menos una cuenta');
  const demo = Boolean(p.demo);
  const flag = demo ? 1 : 0;
  let updated = 0;
  const names = [];
  for (const id of ids) {
    const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    if (!acc) continue;
    db.prepare('UPDATE accounts SET is_demo = ? WHERE id = ?').run(flag, acc.id);
    db.prepare('UPDATE quotes SET is_demo = ? WHERE account_id = ? OR cuenta = ?').run(flag, acc.id, acc.nombre);
    updated += 1;
    names.push(acc.nombre);
  }
  return { ok: true, updated, names, demo, counts: demoCounts() };
}

/** Usuario activo para asignar una cuenta o una venta. */
function resolveOwner(ownerId, session) {
  let id = String(ownerId || '');
  let row = id ? users.findById(id) : null;
  if ((!row || !row.activo) && session && session.user) {
    row = users.findById(session.user.id);
  }
  if (!row || !row.activo) return { id: '', nombre: 'Sin asignar', avatar: '—' };
  return { id: row.id, nombre: row.nombre || row.usuario, avatar: initialsOf(row.nombre || row.usuario) };
}

/* Alta manual de una cuenta. En simulación nace como dato de prueba. */
function createAccount(payload, session) {
  const p = payload || {};
  const nombre = String(p.nombre || p.cuenta || '').trim();
  if (nombre.length < 2) throw new Error('Escribe el nombre de la cuenta');

  const zip = String(p.zip || '').replace(/[^0-9]/g, '').slice(0, 6);
  const id = `CTE-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
  // Solo quien reparte cartera puede asignar el cliente a otra persona; el
  // resto queda como responsable del cliente que acaba de crear.
  const puedeAsignar = users.canAccess(session && session.user, ['assign']);
  const owner = puedeAsignar ? resolveOwner(p.ownerId, session) : resolveOwner('', session);
  const demo = envFlag();
  const email = text(p.email || p.correo, 160);
  const tipo = String(p.tipo || 'empresa').toLowerCase() === 'persona' ? 'persona' : 'empresa';
  const gestion = String(p.gestion || 'frio').toLowerCase() === 'trabajado' ? 'trabajado' : 'frio';
  const notas = text(p.notas, 4000);
  const autor = String((session && session.user && (session.user.nombre || session.user.usuario)) || '');
  db.prepare(`INSERT INTO accounts
      (id, nombre, industria, tamano, direccion, ciudad, estado, zip, contacto, telefono,
       salud, arr, riesgo, owner, owner_id, created_at, is_demo, tax_id, email, tipo, tags, notas,
       gestion, notas_at, notas_por)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      id, nombre,
      text(p.industria, 80), text(p.tamano, 40), text(p.direccion, 160),
      text(p.ciudad, 80), text(p.estado, 40), zip,
      text(p.contacto, 120), text(p.telefono, 40),
      Math.min(100, Math.max(0, num(p.salud) || 60)),
      text(p.riesgo, 40) || 'Medio', owner.nombre, owner.id, nowIso(), demo,
      text(p.taxId || p.tax_id, 40), email, tipo, text(p.tags, 200), notas,
      gestion, notas ? nowIso() : '', notas ? autor : ''
    );

  if (text(p.direccion, 160) || text(p.ciudad, 80)) {
    db.prepare(`INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, ciudad, estado, zip, pais, predeterminada, created_at)
      VALUES (?, ?, 'envio', 'Principal', ?, ?, ?, ?, 'Colombia', 1, ?)`)
      .run('ADR-' + Date.now().toString(36).toUpperCase(), id, text(p.direccion, 160),
        text(p.ciudad, 80), text(p.estado, 40), zip, nowIso());
  }

  ops.logAudit(session && session.user, 'crear', 'cuenta', id, nombre);
  if (owner.id) addAssignment(id, { id: owner.id, nombre: owner.nombre }, session && session.user);
  if (emailer.isEmail(email)) {
    transaccional.dispatch('bienvenida', {
      refId: id, refKey: 'bienvenida:' + id, para: email,
      vars: { contacto: text(p.contacto, 120) || nombre, cliente: nombre, asesor: owner.nombre }
    }).catch(() => {});
  }

  return {
    ok: true,
    account: {
      id,
      nombre,
      industria: text(p.industria, 80),
      tamano: text(p.tamano, 40),
      direccion: text(p.direccion, 160),
      ciudad: text(p.ciudad, 80),
      estado: text(p.estado, 40),
      zip,
      contacto: text(p.contacto, 120),
      telefono: text(p.telefono, 40),
      email,
      taxId: text(p.taxId || p.tax_id, 40),
      tipo,
      salud: Math.min(100, Math.max(0, num(p.salud) || 60)),
      arr: 0,
      riesgo: text(p.riesgo, 40) || 'Medio',
      owner: owner.nombre,
      ownerId: owner.id,
      gestion,
      notas
    }
  };
}

/** Reemplaza un valor dentro de una lista separada por «; » conservando los demás. */
function sincronizarLista(actual, valorAnterior, valorNuevo) {
  const items = String(actual || '').split(';').map((s) => s.trim()).filter(Boolean);
  const viejo = String(valorAnterior || '').trim();
  const nuevo = String(valorNuevo || '').trim();
  if (!items.length) return nuevo;
  const i = viejo ? items.indexOf(viejo) : -1;
  if (i >= 0) {
    if (nuevo) items[i] = nuevo; else items.splice(i, 1);
    return items.join('; ');
  }
  if (!nuevo) return items.join('; ');
  if (items.indexOf(nuevo) >= 0) return items.join('; ');
  if (items.length === 1) return nuevo;
  return [nuevo].concat(items).join('; ');
}

/**
 * Edita los datos del cliente desde el CRM. Solo toca los campos enviados;
 * mantiene sincronizadas las listas de la base maestra (celulares, correos,
 * ciudades, departamentos) y la dirección principal.
 */
function updateAccount(payload, session) {
  const p = payload || {};
  const row = envRow('accounts', p.id || p.accountId, 'Cliente');
  if (onlyOwnPortfolio(session) && assignedAccountIds(session.user.id).indexOf(String(row.id)) === -1) {
    throw new Error('No tienes acceso a este cliente: no está en tu cartera');
  }
  const tiene = (camel, snake) => p[camel] !== undefined || (snake && p[snake] !== undefined);
  const leer = (camel, snake) => (p[camel] !== undefined ? p[camel] : p[snake]);

  const upd = {};
  const poner = (col, valor) => {
    const antes = row[col] === undefined || row[col] === null ? '' : String(row[col]);
    const despues = valor === undefined || valor === null ? '' : String(valor);
    if (antes !== despues) upd[col] = despues;
  };

  if (tiene('nombre')) {
    const nombre = text(p.nombre, 200);
    if (nombre.length < 2) throw new Error('Escribe el nombre del cliente');
    poner('nombre', nombre);
  }
  if (tiene('tipo')) poner('tipo', String(p.tipo).toLowerCase() === 'persona' ? 'persona' : 'empresa');
  if (tiene('taxId', 'tax_id')) poner('tax_id', text(leer('taxId', 'tax_id'), 60));
  if (tiene('industria')) poner('industria', text(p.industria, 120));
  if (tiene('sitioWeb', 'sitio_web')) poner('sitio_web', text(leer('sitioWeb', 'sitio_web'), 300));
  if (tiene('estadoCliente', 'estado_cliente')) poner('estado_cliente', text(leer('estadoCliente', 'estado_cliente'), 60));
  if (tiene('clasificacion')) {
    const clase = text(p.clasificacion, 1).toUpperCase();
    if (clase && 'ABCD'.indexOf(clase) < 0) throw new Error('La clasificación debe ser A, B, C o D');
    poner('clasificacion', clase);
  }
  if (tiene('tipoRelacion', 'tipo_relacion')) {
    const relacion = String(leer('tipoRelacion', 'tipo_relacion') || '').split(';').map((s) => s.trim()).filter(Boolean).join('; ');
    poner('tipo_relacion', text(relacion, 300));
  }
  if (tiene('contacto')) poner('contacto', text(p.contacto, 160));
  if (tiene('tags')) {
    const tags = String(p.tags || '').split(',').map((s) => s.trim()).filter(Boolean).join(', ');
    poner('tags', text(tags, 300));
  }
  if (tiene('direccion')) poner('direccion', text(p.direccion, 400));

  let cambiarDireccion = null;
  if (tiene('direccion') && upd.direccion !== undefined) cambiarDireccion = upd.direccion;

  if (tiene('telefono')) {
    const nuevo = text(p.telefono, 40);
    poner('telefono', nuevo);
    if (upd.telefono !== undefined) {
      const celulares = sincronizarLista(row.celulares, row.telefono, nuevo);
      if (celulares !== String(row.celulares || '')) upd.celulares = celulares;
    }
  }
  if (tiene('email')) {
    const nuevo = text(p.email, 160);
    poner('email', nuevo);
    if (upd.email !== undefined) {
      const correos = sincronizarLista(row.correos, row.email, nuevo);
      if (correos !== String(row.correos || '')) upd.correos = correos;
    }
  }
  if (tiene('ciudad')) {
    const nueva = text(p.ciudad, 120);
    poner('ciudad', nueva);
    if (upd.ciudad !== undefined) {
      const lista = String(row.ciudades || '').split(';').map((s) => s.trim()).filter(Boolean);
      if (lista.length <= 1) poner('ciudades', nueva);
    }
  }
  if (tiene('estado')) {
    const nuevo = text(p.estado, 60);
    poner('estado', nuevo);
    if (upd.estado !== undefined) {
      const lista = String(row.departamentos || '').split(';').map((s) => s.trim()).filter(Boolean);
      if (lista.length <= 1) poner('departamentos', nuevo);
    }
  }

  const cambios = Object.keys(upd);
  if (!cambios.length && cambiarDireccion === null) {
    return { ok: true, id: row.id, cambios: [] };
  }

  db.exec('BEGIN');
  try {
    if (cambios.length) {
      db.prepare(`UPDATE accounts SET ${cambios.map((c) => c + ' = ?').join(', ')} WHERE id = ?`)
        .run(...cambios.map((c) => upd[c]), row.id);
    }
    if (cambiarDireccion !== null) {
      const principal = db.prepare('SELECT id FROM account_addresses WHERE account_id = ? ORDER BY predeterminada DESC, created_at, id LIMIT 1').get(row.id);
      if (principal) {
        db.prepare('UPDATE account_addresses SET linea1 = ? WHERE id = ?').run(cambiarDireccion, principal.id);
      } else if (cambiarDireccion) {
        db.prepare(`INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, linea2, ciudad, estado, zip, pais, predeterminada, created_at)
          VALUES (?, ?, 'envio', 'Principal', ?, '', ?, ?, ?, 'Colombia', 1, ?)`)
          .run('ADR-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10), row.id,
            cambiarDireccion, upd.ciudad !== undefined ? upd.ciudad : (row.ciudad || ''),
            upd.estado !== undefined ? upd.estado : (row.estado || ''), row.zip || '', nowIso());
      }
      if (cambios.indexOf('direccion') < 0) cambios.push('direccion');
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  ops.logAudit(session && session.user, 'editar', 'cuenta', row.id, 'Datos actualizados: ' + cambios.join(', '));
  return { ok: true, id: row.id, cambios };
}

/** Elimina un cliente y todo lo que quede vinculado a él en su entorno. */
async function deleteAccount(payload, session) {
  const p = payload || {};
  const row = envRow('accounts', p.id || p.accountId, 'Cliente');
  if (onlyOwnPortfolio(session) && assignedAccountIds(session.user.id).indexOf(String(row.id)) === -1) {
    throw new Error('No tienes acceso a este cliente: no está en tu cartera');
  }

  const demo = envFlag();
  const actor = session && session.user;
  const nombreKey = normKey(row.nombre);
  const quotes = db.prepare(
    "SELECT id FROM quotes WHERE is_demo = ? AND (account_id = ? OR (account_id = '' AND cuenta = ?))"
  ).all(demo, row.id, row.nombre);
  const meetings = db.prepare('SELECT id, sala_estado FROM meetings WHERE is_demo = ? AND account_id = ?').all(demo, row.id);
  const projects = db.prepare('SELECT id FROM projects WHERE is_demo = ? AND account_id = ?').all(demo, row.id);
  const emails = db.prepare('SELECT id FROM emails WHERE account_id = ?').all(row.id);

  let invitadosRevocados = 0;
  for (const meeting of meetings) {
    if (String(meeting.sala_estado || '') === 'abierta' && livekitConfig().listo) {
      try {
        await livekitCall('DeleteRoom', { room: salaDeReunion(meeting) });
      } catch (err) {
        /* La sala pudo estar vacía: no impide eliminar al cliente. */
      }
    }
    invitadosRevocados += users.revocarInvitadosDeReunion(meeting.id);
  }

  const pipeline = readStateSection('pipelineData');
  let dealsEliminados = 0;
  if (pipeline && Array.isArray(pipeline.stages)) {
    for (const stage of pipeline.stages) {
      if (!Array.isArray(stage.deals)) continue;
      const antes = stage.deals.length;
      stage.deals = stage.deals.filter((deal) => {
        if (!deal || typeof deal !== 'object') return true;
        const mismoId = String(deal.accountId || '') === String(row.id);
        const mismoNombre = !deal.accountId && nombreKey && normKey(deal.cuenta || '') === nombreKey;
        return !(mismoId || mismoNombre);
      });
      dealsEliminados += antes - stage.deals.length;
    }
  }

  db.exec('BEGIN');
  try {
    if (dealsEliminados) writeStateSection('pipelineData', pipeline);
    for (const quote of quotes) db.prepare('DELETE FROM quote_items WHERE quote_id = ?').run(quote.id);
    db.prepare("DELETE FROM quotes WHERE is_demo = ? AND (account_id = ? OR (account_id = '' AND cuenta = ?))")
      .run(demo, row.id, row.nombre);
    for (const meeting of meetings) db.prepare('DELETE FROM meeting_attendance WHERE meeting_id = ?').run(meeting.id);
    db.prepare('DELETE FROM meetings WHERE is_demo = ? AND account_id = ?').run(demo, row.id);
    db.prepare('DELETE FROM projects WHERE is_demo = ? AND account_id = ?').run(demo, row.id);
    db.prepare('DELETE FROM emails WHERE account_id = ?').run(row.id);
    db.prepare('DELETE FROM account_addresses WHERE account_id = ?').run(row.id);
    db.prepare('DELETE FROM account_assignments WHERE account_id = ?').run(row.id);
    db.prepare('DELETE FROM account_contacts WHERE account_id = ?').run(row.id);
    db.prepare('DELETE FROM account_interactions WHERE account_id = ?').run(row.id);
    db.prepare('DELETE FROM account_comments WHERE account_id = ?').run(row.id);
    db.prepare('DELETE FROM client_pipeline WHERE account_id = ?').run(row.id);
    db.prepare('DELETE FROM accounts WHERE id = ?').run(row.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const resumen = `${row.nombre} · contactos, direcciones y cartera eliminados` +
    ` · reuniones: ${meetings.length} · cotizaciones: ${quotes.length}` +
    ` · proyectos: ${projects.length} · correos: ${emails.length}` +
    ` · oportunidades: ${dealsEliminados}` +
    (invitadosRevocados ? ` · invitados revocados: ${invitadosRevocados}` : '');
  ops.logAudit(actor, 'eliminar', 'cuenta', row.id, resumen);
  return {
    ok: true,
    id: row.id,
    eliminados: {
      reuniones: meetings.length,
      cotizaciones: quotes.length,
      proyectos: projects.length,
      correos: emails.length,
      oportunidades: dealsEliminados
    }
  };
}

/* Direcciones múltiples del cliente (envío, facturación, bodega). */
function addressesFor(accountId) {
  return db.prepare('SELECT * FROM account_addresses WHERE account_id = ? ORDER BY predeterminada DESC, created_at')
    .all(String(accountId)).map((r) => ({
      id: r.id, tipo: r.tipo, etiqueta: r.etiqueta, linea1: r.linea1, linea2: r.linea2,
      ciudad: r.ciudad, estado: r.estado, zip: r.zip, pais: r.pais, predeterminada: Boolean(r.predeterminada)
    }));
}

function saveAccountAddress(payload, session) {
  const p = payload || {};
  const account = envRow('accounts', p.accountId || p.account_id, 'Cuenta');
  const tipo = ['envio', 'facturacion', 'bodega'].includes(String(p.tipo)) ? String(p.tipo) : 'envio';
  const linea1 = text(p.linea1 || p.direccion, 300);
  if (!linea1) throw new Error('Escribe la dirección');
  const id = text(p.id, 60) || 'ADR-' + Date.now().toString(36).toUpperCase();
  const predet = p.predeterminada === true || String(p.predeterminada) === 'true' ? 1 : 0;
  if (predet) db.prepare('UPDATE account_addresses SET predeterminada = 0 WHERE account_id = ?').run(account.id);
  const exists = db.prepare('SELECT id FROM account_addresses WHERE id = ?').get(id);
  if (exists) {
    db.prepare(`UPDATE account_addresses SET tipo = ?, etiqueta = ?, linea1 = ?, linea2 = ?, ciudad = ?,
                estado = ?, zip = ?, pais = ?, predeterminada = ? WHERE id = ?`).run(
      tipo, text(p.etiqueta, 80), linea1, text(p.linea2, 200), text(p.ciudad, 120),
      text(p.estado, 40), text(p.zip, 12), text(p.pais, 80) || 'Colombia', predet, id);
  } else {
    db.prepare(`INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, linea2, ciudad, estado, zip, pais, predeterminada, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, account.id, tipo, text(p.etiqueta, 80), linea1, text(p.linea2, 200), text(p.ciudad, 120),
      text(p.estado, 40), text(p.zip, 12), text(p.pais, 80) || 'Colombia', predet, nowIso());
  }
  ops.logAudit(session && session.user, exists ? 'editar' : 'crear', 'direccion', account.id, `${tipo} · ${linea1}`);
  return { ok: true, id, addresses: addressesFor(account.id) };
}

function deleteAccountAddress(payload, session) {
  const p = payload || {};
  const account = envRow('accounts', p.accountId || p.account_id, 'Cuenta');
  db.prepare('DELETE FROM account_addresses WHERE id = ? AND account_id = ?').run(text(p.id, 60), account.id);
  ops.logAudit(session && session.user, 'eliminar', 'direccion', account.id, text(p.id, 60));
  return { ok: true, addresses: addressesFor(account.id) };
}

function comentarioView(r) {
  const tipo = ['tema', 'dolor', 'atencion', 'avance'].includes(r.tipo) ? r.tipo : 'tema';
  return {
    id: r.id, accountId: r.account_id, autorId: r.autor_id || '', autor: r.autor || '',
    tipo, texto: r.texto || '', resuelto: Boolean(r.resuelto),
    createdAt: r.created_at || '', updatedAt: r.updated_at || ''
  };
}

function comentariosDeCuenta(accountId) {
  return db.prepare('SELECT * FROM account_comments WHERE account_id = ? ORDER BY created_at DESC, id DESC')
    .all(String(accountId)).map(comentarioView);
}

function saveAccountComment(payload, session) {
  const p = payload || {};
  const account = envRow('accounts', p.accountId || p.account_id, 'Cuenta');
  if (onlyOwnPortfolio(session) && assignedAccountIds(session.user.id).indexOf(String(account.id)) === -1) {
    throw new Error('No tienes acceso a este cliente: no está en tu cartera');
  }
  const actor = (session && session.user) || {};
  const autor = String(actor.nombre || actor.usuario || '').trim();
  const now = nowIso();
  let id = text(p.id, 80);
  const tipoRaw = text(p.tipo, 20).toLowerCase();
  const tipo = ['tema', 'dolor', 'atencion', 'avance'].includes(tipoRaw) ? tipoRaw : 'tema';
  const flagResuelto = (v) => (v === true || String(v) === 'true' || v === 1) ? 1 : 0;
  if (id) {
    const row = db.prepare('SELECT * FROM account_comments WHERE id = ? AND account_id = ?').get(id, account.id);
    if (!row) throw new Error('Comentario no encontrado');
    let texto = row.texto;
    if (Object.prototype.hasOwnProperty.call(p, 'texto')) {
      texto = text(p.texto, 4000);
      if (texto.length < 2) throw new Error('Escribe el comentario');
    }
    const tipoFinal = Object.prototype.hasOwnProperty.call(p, 'tipo') ? tipo : row.tipo;
    const resuelto = Object.prototype.hasOwnProperty.call(p, 'resuelto') ? flagResuelto(p.resuelto) : row.resuelto;
    db.prepare('UPDATE account_comments SET tipo = ?, texto = ?, resuelto = ?, updated_at = ? WHERE id = ? AND account_id = ?')
      .run(tipoFinal, texto, resuelto, now, id, account.id);
    ops.logAudit(actor, 'editar', 'comentario', account.id, `${tipoFinal} · ${texto.slice(0, 120)}`);
  } else {
    const texto = text(p.texto, 4000);
    if (texto.length < 2) throw new Error('Escribe el comentario');
    id = 'CMT-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10);
    db.prepare(`INSERT INTO account_comments (id, account_id, autor_id, autor, tipo, texto, resuelto, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, account.id, String(actor.id || ''), autor, tipo, texto, flagResuelto(p.resuelto), now, now);
    ops.logAudit(actor, 'crear', 'comentario', account.id, `${tipo} · ${texto.slice(0, 120)}`);
  }
  const comentarios = comentariosDeCuenta(account.id);
  return { ok: true, comentario: comentarios.find((c) => c.id === id) || null, comentarios };
}

function deleteAccountComment(payload, session) {
  const p = payload || {};
  const account = envRow('accounts', p.accountId || p.account_id, 'Cuenta');
  if (onlyOwnPortfolio(session) && assignedAccountIds(session.user.id).indexOf(String(account.id)) === -1) {
    throw new Error('No tienes acceso a este cliente: no está en tu cartera');
  }
  const id = text(p.id, 80);
  const row = db.prepare('SELECT * FROM account_comments WHERE id = ? AND account_id = ?').get(id, account.id);
  if (!row) throw new Error('Comentario no encontrado');
  db.prepare('DELETE FROM account_comments WHERE id = ? AND account_id = ?').run(id, account.id);
  ops.logAudit(session && session.user, 'eliminar', 'comentario', account.id, text(row.texto, 120));
  return { ok: true, comentarios: comentariosDeCuenta(account.id) };
}

/* ------------------------------------------------------------------ */
/* Pedidos personalizados                                              */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Cotizaciones                                                        */
/* ------------------------------------------------------------------ */

function quoteItems(quoteId) {
  return db.prepare('SELECT * FROM quote_items WHERE quote_id = ? ORDER BY orden, id').all(quoteId)
    .map((it) => ({
      id: it.id,
      concepto: it.concepto,
      detalle: it.detalle,
      cantidad: num(it.cantidad),
      unidad: it.unidad,
      precio: num(it.precio),
      subtotal: round2(num(it.precio) * num(it.cantidad)),
      orderId: it.order_id || ''
    }));
}

/** Una cotizaci?n solo se puede ver o tocar si el cliente est? en la cartera. */
function exigirCotizacionVisible(quote, session) {
  const alcance = alcanceCartera(session);
  if (!alcance || !quote) return;
  const id = String(quote.account_id || '');
  if (id && alcance.ids.has(id)) return;
  if (alcance.nombres.has(normKey(quote.cuenta || ''))) return;
  const err = new Error('Esa cotizaci?n no pertenece a tus clientes');
  err.status = 403;
  throw err;
}

function quoteView(row) {
  const items = quoteItems(row.id);
  const subtotal = round2(items.reduce((sum, it) => sum + it.subtotal, 0));
  const descuento = Math.max(0, Math.min(100, num(row.descuento)));
  const descuentoImporte = round2(subtotal * descuento / 100);
  const envio = Math.max(0, num(row.envio));
  const total = round2(subtotal - descuentoImporte + envio);
  const margen = subtotal > 0 ? round2(((subtotal - descuentoImporte) / subtotal) * 100) : 0;
  return {
    id: row.id,
    numero: row.numero,
    cuenta: row.cuenta,
    accountId: row.account_id,
    estado: row.estado,
    descuento,
    subtotal,
    descuentoImporte,
    envio,
    total,
    moneda: row.moneda,
    validez: row.validez,
    firmante: row.firmante,
    email_cliente: row.email_cliente || '',
    enviada_at: row.enviada_at || '',
    margen,
    items,
    account: {
      nombre: row.cuenta,
      email: accountEmailFor(row),
      ciudad: '',
      estado: '',
      zip: ''
    },
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

/* Correo del cliente: el guardado en la cuenta, para prellenar el envío. */
function accountEmailFor(row) {
  if (!row) return '';
  const acc = row.account_id
    ? db.prepare('SELECT email FROM accounts WHERE id = ?').get(String(row.account_id))
    : db.prepare('SELECT email FROM accounts WHERE lower(nombre) = lower(?) AND is_demo = ?')
      .get(String(row.cuenta || ''), row.is_demo ? 1 : 0);
  return (acc && String(acc.email || '').trim()) || '';
}

function quotesData(payload, session) {
  const alcance = alcanceCartera(session);
  const rows = db.prepare('SELECT * FROM quotes' + realOnly() + ' ORDER BY created_at DESC').all()
    .filter((row) => !alcance || alcance.ids.has(String(row.account_id || '')) || alcance.nombres.has(normKey(row.cuenta || '')));
  return {
    quotes: rows.map((q) => {
      const view = quoteView(q);
      return {
        id: view.id,
        numero: view.numero,
        cuenta: view.cuenta,
        accountId: view.accountId,
        estado: view.estado,
        total: view.total,
        validez: view.validez
      };
    }),
    selected: rows.length ? quoteView(rows[0]) : null
  };
}

function findQuote(id) {
  const row = db.prepare('SELECT * FROM quotes WHERE id = ?').get(String(id || ''));
  if (!row) return null;
  if (Boolean(row.is_demo) !== !realMode()) return null;
  return row;
}

function quoteDetail(payload, session) {
  const id = String((payload && payload.id) || payload || '');
  const row = findQuote(id);
  if (!row) throw new Error('Cotización no encontrada');
  exigirCotizacionVisible(row, session);
  return quoteView(row);
}

function createQuote(payload, session) {
  const p = payload || {};
  const account = p.accountId ? envRow('accounts', p.accountId, 'Cuenta') : null;
  if (account) {
    const alcance = alcanceCartera(session);
    if (alcance && !alcance.ids.has(String(account.id))) {
      const err = new Error('Ese cliente no est? en tu cartera');
      err.status = 403;
      throw err;
    }
  }
  const cuenta = text(p.cuenta || (account ? account.nombre : ''), 200);
  if (!cuenta) throw new Error('Selecciona o escribe el cliente de la cotización');

  const id = nextId('quotes', 'QTE', 1001);
  const numero = `#QT-${id.slice(4)}`;
  const now = nowIso();
  const validez = new Date(Date.now() + 30 * 86400000).toISOString();
  const demo = envFlag();

  db.prepare(`
    INSERT INTO quotes (id, numero, cuenta, account_id, estado, descuento, envio, moneda, validez, firmante,
      email_cliente, is_demo, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'borrador', 0, 0, 'USD', ?, ?, ?, ?, ?, ?)`
  ).run(id, numero, cuenta, account ? account.id : '', validez,
    text(p.firmante || (account ? account.contacto : '')),
    text(p.email || p.email_cliente || (account ? account.email : ''), 200), demo, now, now);

  return { ok: true, quote: quoteView(db.prepare('SELECT * FROM quotes WHERE id = ?').get(id)) };
}

function addQuoteItem(payload, session) {
  const p = payload || {};
  const quote = envRow('quotes', p.quoteId, 'Cotización');
  exigirCotizacionVisible(quote, session);
  const concepto = text(p.concepto || p.descripcion || p.detalle, 200);
  if (!concepto) throw new Error('Escribe el concepto de la línea');
  const count = Number(db.prepare('SELECT COUNT(*) AS n FROM quote_items WHERE quote_id = ?').get(quote.id).n);
  const id = nextId('quote_items', 'QIT', 5001);

  db.prepare(`
    INSERT INTO quote_items (id, quote_id, order_id, concepto, detalle, cantidad, unidad, precio, orden)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, quote.id, '',
    concepto,
    text(p.detalle, 300),
    Math.max(1, num(p.cantidad) || 1), text(p.unidad, 40) || 'unidad',
    Math.max(0, num(p.precio)), count + 1);

  db.prepare('UPDATE quotes SET updated_at = ? WHERE id = ?').run(nowIso(), quote.id);
  return { ok: true, quote: quoteView(db.prepare('SELECT * FROM quotes WHERE id = ?').get(quote.id)) };
}

function saveQuote(payload, session) {
  const p = payload || {};
  const quote = envRow('quotes', p.id, 'Cotización');
  exigirCotizacionVisible(quote, session);

  const sets = [];
  const values = [];
  const put = (column, value) => { sets.push(`${column} = ?`); values.push(value); };

  if (p.descuento !== undefined) put('descuento', Math.max(0, Math.min(100, num(p.descuento))));
  if (p.envio !== undefined) put('envio', Math.max(0, num(p.envio)));
  if (p.cuenta !== undefined && text(p.cuenta)) put('cuenta', text(p.cuenta, 200));
  if (p.firmante !== undefined) put('firmante', text(p.firmante, 200));
  if (p.email !== undefined || p.email_cliente !== undefined) {
    put('email_cliente', text(p.email !== undefined ? p.email : p.email_cliente, 200));
  }
  if (p.validez !== undefined) put('validez', String(p.validez));
  if (p.moneda !== undefined) put('moneda', text(p.moneda, 8) || 'USD');

  if (!sets.length) throw new Error('No hay cambios que guardar');
  put('updated_at', nowIso());
  values.push(quote.id);
  db.prepare(`UPDATE quotes SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return { ok: true, quote: quoteView(db.prepare('SELECT * FROM quotes WHERE id = ?').get(quote.id)) };
}

/* Importes y fechas con el mismo formato que usa la propuesta impresa. */
function moneyFull(value) {
  return '$' + (num(value)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fechaCorta(iso) {
  const d = new Date(String(iso || ''));
  if (isNaN(d.getTime())) return String(iso || '');
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Envía la propuesta por correo al cliente y la deja marcada como enviada.
 * Usa el correo saliente de Ajustes → Correo (misma cuota diaria que el resto).
 */
async function sendQuote(payload, session) {
  const p = payload || {};
  const quote = envRow('quotes', p.id, 'Cotización');
  exigirCotizacionVisible(quote, session);
  const view = quoteView(db.prepare('SELECT * FROM quotes WHERE id = ?').get(quote.id));
  const destino = emailer.emailsOf(p.email || p.para || view.email_cliente || view.account.email)[0] || '';
  if (!destino) throw new Error('Escribe el correo del cliente para enviar la cotización');
  if (!view.items.length) {
    throw new Error('La cotización no tiene partidas: agrega al menos un pedido antes de enviarla');
  }

  const marca = publicSettings().brand_name || 'Fundaserinco';
  const asunto = text(p.asunto, 200) || ('Propuesta ' + view.numero + ' · ' + marca);
  const nota = text(p.mensaje || p.cuerpo, 2000);

  const filas = view.items.map((it) => (
    '<tr>' +
      '<td style="padding:7px 0;border-bottom:1px solid #eee">' + escapeHtml(it.concepto) +
        (it.detalle ? '<div style="font-size:11px;color:#777">' + escapeHtml(it.detalle) + '</div>' : '') + '</td>' +
      '<td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">' +
        it.cantidad + ' ' + escapeHtml(it.unidad) + '</td>' +
      '<td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">' + moneyFull(it.precio) + '</td>' +
      '<td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">' + moneyFull(it.subtotal) + '</td>' +
    '</tr>'
  )).join('');

  const lineasTexto = view.items.map((it) => (
    '- ' + it.concepto + ' · ' + it.cantidad + ' ' + it.unidad + ' × ' + moneyFull(it.precio) + ' = ' + moneyFull(it.subtotal)
  )).join('\n');

  const texto = [
    'Hola ' + (view.firmante || view.cuenta) + ',',
    '',
    nota || ('Te compartimos la propuesta ' + view.numero + ' con el detalle de tu pedido.'),
    '',
    lineasTexto,
    '',
    'Subtotal: ' + moneyFull(view.subtotal),
    'Descuento (' + view.descuento + '%): -' + moneyFull(view.descuentoImporte),
    'Envío: ' + moneyFull(view.envio),
    'Total: ' + moneyFull(view.total),
    '',
    'Oferta válida hasta el ' + fechaCorta(view.validez) + '.',
    '',
    'Quedamos atentos a tu confirmación.',
    marca
  ].join('\n');

  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#1a1a1a;max-width:640px">' +
      '<div style="border-bottom:2px solid #C6A15B;padding-bottom:10px;margin-bottom:18px">' +
        '<div style="font-size:19px;font-weight:700">' + escapeHtml(marca) + '</div>' +
        '<div style="font-size:11px;color:#777">Propuesta ' + escapeHtml(view.numero) + '</div>' +
      '</div>' +
      '<p style="margin:0 0 10px">Hola ' + escapeHtml(view.firmante || view.cuenta) + ',</p>' +
      '<p style="margin:0 0 16px;line-height:1.55">' +
        escapeHtml(nota || ('Te compartimos la propuesta ' + view.numero + ' con el detalle de tu pedido.')) + '</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:12px">' +
        '<thead><tr style="text-align:left;color:#777;font-size:11px">' +
          '<th style="padding-bottom:6px">Concepto</th>' +
          '<th style="padding-bottom:6px;text-align:right">Cantidad</th>' +
          '<th style="padding-bottom:6px;text-align:right">Precio</th>' +
          '<th style="padding-bottom:6px;text-align:right">Subtotal</th>' +
        '</tr></thead><tbody>' + filas + '</tbody></table>' +
      '<table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:12px">' +
        '<tr><td style="padding:2px 0">Subtotal</td><td style="padding:2px 0;text-align:right">' + moneyFull(view.subtotal) + '</td></tr>' +
        '<tr><td style="padding:2px 0">Descuento (' + view.descuento + '%)</td><td style="padding:2px 0;text-align:right">-' + moneyFull(view.descuentoImporte) + '</td></tr>' +
        '<tr><td style="padding:2px 0">Envío</td><td style="padding:2px 0;text-align:right">' + moneyFull(view.envio) + '</td></tr>' +
        '<tr>' +
          '<td style="padding:8px 0;border-top:1px solid #ddd;font-size:15px;font-weight:700">Total</td>' +
          '<td style="padding:8px 0;border-top:1px solid #ddd;text-align:right;font-size:15px;font-weight:700">' + moneyFull(view.total) + '</td>' +
        '</tr>' +
      '</table>' +
      '<p style="margin:16px 0 0;font-size:11px;color:#777">Oferta válida hasta el ' + fechaCorta(view.validez) +
        ' · Pago Neto 30 días.</p>' +
      '<p style="margin:10px 0 0">Quedamos atentos a tu confirmación.<br>' + escapeHtml(marca) + '</p>' +
    '</div>';

  const res = await enviarCorreo({
    para: destino,
    asunto,
    cuerpo: texto,
    html,
    cuenta: view.cuenta,
    contacto: view.firmante,
    accountId: view.accountId,
    origen: 'cotizacion'
  });

  const ahora = nowIso();
  db.prepare('UPDATE quotes SET estado = ?, email_cliente = ?, enviada_at = ?, updated_at = ? WHERE id = ?')
    .run('enviada', destino, ahora, ahora, quote.id);
  ops.logAudit((session && session.user) || session || null, 'enviar', 'cotizacion', quote.id, view.numero + ' · ' + destino);

  return {
    ok: true,
    enviada: true,
    para: destino,
    correo_id: res.id,
    aviso: res.aviso,
    quote: quoteView(db.prepare('SELECT * FROM quotes WHERE id = ?').get(quote.id))
  };
}

/** Devuelve una cotización enviada a borrador (por si se envió a quien no era). */
function quoteDraft(payload, session) {
  const p = payload || {};
  const quote = envRow('quotes', p.id, 'Cotización');
  exigirCotizacionVisible(quote, session);
  db.prepare("UPDATE quotes SET estado = 'borrador', updated_at = ? WHERE id = ?").run(nowIso(), quote.id);
  return { ok: true, quote: quoteView(db.prepare('SELECT * FROM quotes WHERE id = ?').get(quote.id)) };
}

/* Borra la cotización y sus conceptos (quote_items tiene ON DELETE CASCADE y
   además se limpian a mano por si la base viene de una versión anterior). */
function deleteQuote(payload, session) {
  const p = payload || {};
  const id = String(p.id || p.quoteId || '');
  const quote = envRow('quotes', id, 'Cotización');
  exigirCotizacionVisible(quote, session);
  db.prepare('DELETE FROM quote_items WHERE quote_id = ?').run(quote.id);
  db.prepare('DELETE FROM quotes WHERE id = ?').run(quote.id);
  return { ok: true, eliminada: quote.id, numero: quote.numero, cuenta: quote.cuenta };
}

/* ------------------------------------------------------------------ */
/* Ventas y alcances con datos del inventario                             */
/* ------------------------------------------------------------------ */

function initialsOf(nombre) {
  const parts = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '—';
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

const AREA_LABELS = { ventas: 'Ventas', trafico: 'Tráfico', publicidad: 'Publicidad', direccion: 'Dirección' };
const ROLE_AREA = { super: 'direccion', admin: 'direccion', gerente: 'ventas', ventas: 'ventas', operaciones: 'trafico', lectura: 'ventas' };

function areaForRole(rol) {
  return ROLE_AREA[String(rol || '')] || 'ventas';
}

/**
 * El equipo son los usuarios activos del CRM. Las cuotas se guardan en
 * teamData por id de usuario; también se conservan comerciales externos
 * (cuentas antiguas) que tengan meta o ventas.
 */
function sellerRoster() {
  const team = sectionOf('teamData');
  const members = Array.isArray(team.members) ? team.members : [];
  const quotaById = {};
  const quotaByName = {};
  members.forEach((m) => {
    if (!m) return;
    if (m.id) quotaById[String(m.id)] = m;
    if (m.nombre) quotaByName[normKey(m.nombre)] = m;
  });
  const map = {};
  users.listUsers().filter((u) => u.activo).forEach((u) => {
    const quota = quotaById[u.id] || quotaByName[normKey(u.nombre)];
    const area = areaForRole(u.rol);
    map[u.id] = {
      id: u.id,
      nombre: u.nombre,
      rol: u.rolLabel,
      avatar: u.avatar,
      meta: quota ? num(quota.meta) : 0,
      area,
      areaLabel: AREA_LABELS[area] || 'Ventas',
      sales: true,
      vendedor: u.rol === 'ventas',
      user: true
    };
  });
  // En modo real el equipo son solo los usuarios del CRM: no se arrastran
  // comerciales del roster de ejemplo guardado en teamData.
  if (realMode()) return map;
  members.forEach((m) => {
    if (!m || !m.nombre) return;
    if (m.id && map[m.id]) return;
    const nameKey = normKey(m.nombre);
    if (Object.keys(map).some((k) => normKey(map[k].nombre) === nameKey)) return;
    const areaKey = normKey(m.areaLabel || m.area);
    const area = ['bodega', 'trafico', 'publicidad', 'direccion'].indexOf(areaKey) >= 0 ? areaKey : 'ventas';
    const id = m.id || 'OWN-' + nameKey.replace(/[^a-z0-9]+/g, '-');
    map[id] = {
      id,
      nombre: m.nombre,
      rol: m.rol || 'Comercial',
      avatar: m.avatar || initialsOf(m.nombre),
      meta: num(m.meta),
      area,
      areaLabel: m.areaLabel || AREA_LABELS[area] || 'Ventas',
      sales: true,
      vendedor: area === 'ventas'
    };
  });
  return map;
}

/**
 * Las metricas del equipo salen de la cartera: cada cliente suma su ARR al
 * comercial asignado, y el pipeline abierto alimenta la proyeccion. Las metas
 * vienen de Ventas y alcances (teamData) y el responsable de accounts.owner_id.
 */
function buildAnalytics(session) {
  const alcance = alcanceCartera(session);
  const accounts = visibleAccountRows(session);

  // El equipo sale de Usuarios; la cuenta asignada resuelve el comercial.
  const roster = sellerRoster();
  if (alcance) {
    const yo = String((session && session.user && (session.user.nombre || session.user.usuario)) || '');
    for (const key of Object.keys(roster)) {
      const coincide = String(roster[key].id || '') === alcance.userId ||
        (yo && normKey(roster[key].nombre) === normKey(yo));
      if (!coincide) delete roster[key];
    }
  }
  const userByName = {};
  Object.keys(roster).forEach((key) => {
    if (roster[key].user) userByName[normKey(roster[key].nombre)] = roster[key];
  });

  const ownerOf = (account) => {
    if (account.owner_id) {
      const u = users.findById(account.owner_id);
      if (u && u.activo) return { id: u.id, nombre: u.nombre || u.usuario };
    }
    const byName = userByName[normKey(account.owner)];
    if (byName) return { id: byName.id, nombre: byName.nombre };
    return { id: '', nombre: account.owner || '' };
  };

  const sellers = {};
  const sellerKey = (nombre) => normKey(nombre) || 'sin asignar';
  const touchSeller = (nombre, ownerId) => {
    let key = ownerId ? String(ownerId) : sellerKey(nombre);
    let known = ownerId ? roster[key] : null;
    if (!known && nombre) {
      const byName = Object.keys(roster).find((k) => normKey(roster[k].nombre) === normKey(nombre));
      if (byName) { key = byName; known = roster[byName]; }
    }
    if (sellers[key]) return sellers[key];
    const label = nombre || 'Sin asignar';
    sellers[key] = {
      id: known ? known.id : 'OWN-' + key.replace(/[^a-z0-9]+/g, '-'),
      nombre: known ? known.nombre : label,
      rol: known ? known.rol : '',
      avatar: known ? known.avatar : initialsOf(label),
      meta: known ? known.meta : 0,
      // Solo los usuarios con rol de ventas cuentan como vendedores; el resto
      // (super usuario, operaciones, lectura) aparece en su propia area.
      vendedor: known ? Boolean(known.vendedor) : true,
      logrado: 0,
      pedidos: 0,
      ciudades: {}
    };
    return sellers[key];
  };
  // Todo usuario activo aparece aunque todavia no tenga cartera.
  Object.keys(roster).forEach((key) => { if (roster[key].sales) touchSeller(roster[key].nombre, roster[key].id); });

  const deals = pipelineDeals(session);
  const openDeals = deals.filter((d) => !d.won && !d.lost);
  const openByAccount = {};
  openDeals.forEach((d) => {
    const key = d.accountId || normKey(d.cuenta);
    if (!key) return;
    openByAccount[key] = round2((openByAccount[key] || 0) + num(d.valor) * probabilityOf(d) / 100);
  });

  const zonesMap = {};
  const citiesMap = {};
  let total = 0;

  accounts.forEach((a) => {
    const owner = ownerOf(a);
    const seller = touchSeller(owner.nombre, owner.id);
    const valor = round2(num(a.arr));
    seller.logrado = round2(seller.logrado + valor);
    seller.pedidos += 1;
    total = round2(total + valor);

    const city = String(a.ciudad || '').trim() || 'Sin ciudad';
    const estado = String(a.estado || '').trim().toUpperCase() || 'Sin estado';
    seller.ciudades[estado + '|' + city] = 1;

    const sellerNamed = seller.nombre || 'Sin asignar';
    const cityKey = estado + '|' + city;
    const cityRow = citiesMap[cityKey] || (citiesMap[cityKey] = {
      estado, ciudad: city, valor: 0, pedidos: 0, vendedores: {}, envios: []
    });
    cityRow.valor = round2(cityRow.valor + valor);
    cityRow.pedidos += 1;
    const cSeller = cityRow.vendedores[sellerKey(sellerNamed)] ||
      (cityRow.vendedores[sellerKey(sellerNamed)] = { nombre: sellerNamed, valor: 0, pedidos: 0 });
    cSeller.valor = round2(cSeller.valor + valor);
    cSeller.pedidos += 1;

    cityRow.envios.push({
      id: a.id,
      numero: '',
      cliente: a.nombre || 'Cliente',
      contacto: a.contacto || '',
      comercial: sellerNamed,
      transportista: '',
      servicio: '',
      guia: '',
      estado: Number(a.salud) >= 85 ? 'Activo' : Number(a.salud) >= 70 ? 'En seguimiento' : 'En riesgo',
      fecha: a.created_at || '',
      eta: '',
      valor,
      peso: '',
      destino: [a.ciudad, a.estado].filter(Boolean).join(', '),
      productos: [],
      eventos: []
    });

    const zoneRow = zonesMap[estado] || (zonesMap[estado] = { estado, valor: 0, pedidos: 0, ciudades: {} });
    zoneRow.valor = round2(zoneRow.valor + valor);
    zoneRow.pedidos += 1;
    zoneRow.ciudades[city] = 1;
  });

  const citySales = {};
  Object.keys(citiesMap).forEach((key) => {
    const row = citiesMap[key];
    const stateBucket = citySales[row.estado] || (citySales[row.estado] = {
      total: 0, pedidos: 0, vendedores: [], ciudades: []
    });
    stateBucket.total = round2(stateBucket.total + row.valor);
    stateBucket.pedidos += row.pedidos;
    stateBucket.ciudades.push({
      ciudad: row.ciudad,
      valor: row.valor,
      pedidos: row.pedidos,
      pct: 0,
      vendedores: Object.keys(row.vendedores).map((k) => row.vendedores[k]).sort((a, b) => b.valor - a.valor),
      envios: row.envios.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
    });
    Object.keys(row.vendedores).forEach((k) => {
      const seller = row.vendedores[k];
      const agg = stateBucket.vendedores.find((x) => x.nombre === seller.nombre);
      if (agg) {
        agg.valor = round2(agg.valor + seller.valor);
        agg.pedidos += seller.pedidos;
      } else {
        stateBucket.vendedores.push({ nombre: seller.nombre, valor: seller.valor, pedidos: seller.pedidos });
      }
    });
  });
  Object.keys(citySales).forEach((estado) => {
    const bucket = citySales[estado];
    bucket.vendedores.sort((a, b) => b.valor - a.valor);
    bucket.ciudades.sort((a, b) => b.valor - a.valor);
    bucket.ciudades.forEach((c) => {
      c.pct = bucket.total > 0 ? round2((c.valor / bucket.total) * 100) : 0;
    });
  });

  const zones = Object.keys(zonesMap)
    .map((estado) => ({
      estado,
      pedidos: zonesMap[estado].pedidos,
      valor: zonesMap[estado].valor,
      pct: total > 0 ? round2((zonesMap[estado].valor / total) * 100) : 0,
      ciudades: Object.keys(zonesMap[estado].ciudades).length
    }))
    .sort((a, b) => b.valor - a.valor);

  const openValue = round2(openDeals.reduce((sum, d) => sum + num(d.valor) * probabilityOf(d) / 100, 0));

  const sellerList = Object.keys(sellers).map((key) => {
    const s = sellers[key];
    return {
      id: s.id,
      nombre: s.nombre,
      rol: s.rol,
      avatar: s.avatar,
      meta: s.meta,
      logrado: s.logrado,
      pct: s.meta > 0 ? round2((s.logrado / s.meta) * 100) : 0,
      pedidos: s.pedidos,
      ciudades: Object.keys(s.ciudades).length,
      esVendedor: Boolean(s.vendedor)
    };
  }).sort((a, b) => b.logrado - a.logrado || a.nombre.localeCompare(b.nombre));

  const meta = round2(sellerList.reduce((sum, s) => sum + s.meta, 0));
  const projectionAmount = round2(total + openValue);

  const chatThreads = sectionOf('chatThreads');
  const threads = Object.keys(chatThreads).map((k) => chatThreads[k]).filter((slot) => slot && slot.thread);
  const answered = threads.filter((slot) => (slot.messages || []).some((m) => m.direccion === 'saliente')).length;
  const responseRate = threads.length ? round2((answered / threads.length) * 100) : 0;

  // Canales = conversaciones reales agrupadas por canal (WhatsApp, Instagram, Messenger).
  const CHANNEL_LABEL = { whatsapp: 'WhatsApp Business', instagram: 'Instagram DM & Reels', messenger: 'Messenger' };
  const channelCount = {};
  threads.forEach((slot) => {
    const canal = normKey(slot.thread.canal) || 'sin canal';
    channelCount[canal] = (channelCount[canal] || 0) + 1;
  });
  const channels = Object.keys(channelCount)
    .map((canal) => ({
      canal: CHANNEL_LABEL[canal] || canal,
      deals: channelCount[canal],
      pct: threads.length ? round2((channelCount[canal] / threads.length) * 100) : 0
    }))
    .sort((a, b) => b.deals - a.deals);

  const coaching = [];
  const best = sellerList.filter((s) => s.meta > 0)[0];
  if (best) {
    coaching.push(best.pct >= 100
      ? { titulo: 'Impulso en ' + best.nombre, detalle: 'Va al ' + round2(best.pct) + '% de su meta con ' + best.pedidos + ' clientes en cartera. Sostén el ritmo para cerrar el trimestre arriba.', tono: 'positivo' }
      : { titulo: 'Oportunidad en ' + best.nombre, detalle: 'Está al ' + round2(best.pct) + '% de su meta. Es quien más cartera aporta: conviene apoyarlo con el pipeline abierto.', tono: 'alerta' });
  }
  const lowest = total > 0 ? sellerList.filter((s) => s.meta > 0 && s.pct < 60).pop() : null;
  if (lowest) {
    coaching.push({ titulo: 'Meta en riesgo: ' + lowest.nombre, detalle: 'Solo lleva ' + round2(lowest.pct) + '% de ' + moneyShort(lowest.meta) + '. Revisa su cartera de clientes con el equipo.', tono: 'alerta' });
  }
  if (!coaching.length) {
    coaching.push({ titulo: 'Sin cartera registrada', detalle: 'Cuando asignes clientes con ARR en Clientes, aquí aparecerán las metas y el avance real del equipo.', tono: 'alerta' });
  }

  return {
    analytics: {
      ok: true,
      source: 'cartera',
      kpis: {
        meta,
        closed: total,
        achievedPct: meta > 0 ? round2((total / meta) * 100) : 0,
        projectionAmount,
        projectionPct: meta > 0 ? round2((projectionAmount / meta) * 100) : 0,
        velocity: 0,
        responseRate,
        riskAccounts: accounts.filter((a) => Number(a.salud) > 0 && Number(a.salud) < 50).length,
        openOrders: openDeals.length,
        openValue
      },
      sellers: sellerList,
      coaching,
      zones,
      channels,
      lowStock: [],
      materials: []
    },
    citySales
  };
}
function moneyShort(value) {
  const n = num(value);
  if (n >= 1000000) return '$' + round2(n / 1000000) + 'M';
  if (n >= 1000) return '$' + Math.round(n / 1000) + 'k';
  return '$' + round2(n);
}

function analyticsData(payload, session) {
  return buildAnalytics(session).analytics;
}

/* ------------------------------------------------------------------ */
/* Centro de mando en modo real                                        */
/* ------------------------------------------------------------------ */

const STAGE_NAMES = {
  calificacion: 'Calificación IA',
  descubrimiento: 'Descubrimiento',
  propuesta: 'Propuesta',
  negociacion: 'Negociación',
  ganado: 'Ganada',
  cerrado: 'Cerrada',
  perdido: 'Perdida'
};

function pipelineDeals(session) {
  const alcance = alcanceCartera(session);
  const data = sectionOf('pipelineData');
  const stages = Array.isArray(data.stages) ? data.stages : [];
  const out = [];
  stages.forEach((stage) => {
    const name = String(stage.nombre || STAGE_NAMES[stage.id] || stage.id);
    const key = normKey(name + ' ' + stage.id);
    const won = /ganad|cerrad|won|exito|exitosa/.test(key);
    const lost = /perdid|lost|cancel/.test(key);
    (stage.deals || []).forEach((deal) => {
      if (!dealEnAlcance(deal, alcance)) return;
      out.push(Object.assign({}, deal, {
        etapa: stage.id,
        etapaNombre: name,
        conv: num(stage.conv),
        won,
        lost
      }));
    });
  });
  return out;
}

function probabilityOf(deal) {
  const value = deal.probabilidad !== undefined ? deal.probabilidad : deal.conv;
  return Math.max(0, Math.min(100, num(value)));
}

function dashboardCartera(accounts) {
  const byAccount = new Map();
  for (const row of db.prepare("SELECT account_id, user_id, user_nombre FROM account_assignments WHERE removed_at = '' ORDER BY created_at, id").all()) {
    const key = String(row.account_id);
    if (!byAccount.has(key)) byAccount.set(key, []);
    byAccount.get(key).push({ id: String(row.user_id), nombre: row.user_nombre || '' });
  }
  const porComercial = new Map();
  let asignados = 0;
  let trabajados = 0;
  const sinAsignarMuestra = [];
  for (const a of accounts) {
    let owners = byAccount.get(String(a.id)) || [];
    if (!owners.length && a.owner_id) owners = [{ id: String(a.owner_id), nombre: a.owner || '' }];
    if (owners.length) asignados += 1;
    else if (sinAsignarMuestra.length < 6) {
      sinAsignarMuestra.push({ id: a.id, nombre: a.nombre || '', ciudad: a.ciudad || '', estado: a.estado || '', sinAsignar: true });
    }
    if (a.gestion === 'trabajado') trabajados += 1;
    for (const o of owners) {
      const key = String(o.id || o.nombre || '');
      if (!key) continue;
      if (!porComercial.has(key)) porComercial.set(key, { id: String(o.id || ''), nombre: o.nombre || '', clientes: 0 });
      porComercial.get(key).clientes += 1;
    }
  }
  return {
    stats: {
      total: accounts.length,
      asignados,
      sinAsignar: accounts.length - asignados,
      trabajados,
      frios: accounts.length - trabajados,
      porComercial: Array.from(porComercial.values()).sort((a, b) => b.clientes - a.clientes)
    },
    sinAsignarMuestra
  };
}

function realDashboardData(payload, session) {
  const analytics = buildAnalytics(session).analytics;
  const accounts = visibleAccountRows(session);
  const allDeals = pipelineDeals(session);
  const openDeals = allDeals.filter((d) => !d.won && !d.lost);
  const closedDeals = allDeals.filter((d) => d.won || d.lost);
  const wonDeals = closedDeals.filter((d) => d.won);

  const pipelineWeighted = round2(openDeals.reduce((sum, d) => sum + num(d.valor) * probabilityOf(d) / 100, 0));
  const conversion = closedDeals.length ? round2((wonDeals.length / closedDeals.length) * 100) : 0;
  const dias = wonDeals.map((d) => num(d.dias)).filter((d) => d > 0);
  const cycleDays = dias.length
    ? Math.max(1, Math.round(dias.reduce((a, b) => a + b, 0) / dias.length))
    : analytics.kpis.velocity;

  const now = new Date();
  const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
  const qStart = Date.UTC(now.getFullYear(), qStartMonth, 1);
  const qEnd = Date.UTC(now.getFullYear(), qStartMonth + 3, 1);
  const closedQ4 = round2(wonDeals.reduce((sum, d) => {
    const t = new Date(d.cierre_estimado || d.actualizado || d.creado || '').getTime();
    return t >= qStart && t < qEnd ? sum + num(d.valor) : sum;
  }, 0));
  const closedMetaPct = analytics.kpis.meta > 0 ? round2((closedQ4 / analytics.kpis.meta) * 100) : 0;

  const riskAccounts = accounts.filter((a) => Number(a.salud) > 0 && Number(a.salud) < 50);
  const riskValue = round2(riskAccounts.reduce((sum, a) => sum + num(a.arr), 0));

  const buckets = { high: 0, mid: 0, low: 0 };
  openDeals.forEach((d) => {
    const p = probabilityOf(d);
    const value = num(d.valor);
    if (p >= 70) buckets.high = round2(buckets.high + value);
    else if (p >= 40) buckets.mid = round2(buckets.mid + value);
    else buckets.low = round2(buckets.low + value);
  });
  const healthTotal = round2(buckets.high + buckets.mid + buckets.low);
  const healthScore = healthTotal > 0
    ? round2(((buckets.high * 0.92 + buckets.mid * 0.55 + buckets.low * 0.18) / healthTotal) * 100)
    : 0;

  const priority = openDeals.slice()
    .sort((a, b) => num(b.score) - num(a.score) || num(b.valor) - num(a.valor))
    .slice(0, 6)
    .map((d) => ({
      id: d.id,
      cuenta: d.cuenta || '',
      accountId: d.accountId || '',
      etapa: d.etapa,
      etapaNombre: d.etapaNombre,
      valor: num(d.valor),
      score: Math.max(0, Math.min(100, num(d.score))),
      owner: d.owner || ''
    }));

  const risky = openDeals
    .filter((d) => num(d.valor) > 0 && probabilityOf(d) < 50)
    .sort((a, b) => probabilityOf(a) - probabilityOf(b) || num(b.valor) - num(a.valor))[0];
  let risk = null;
  if (risky) {
    const acc = accounts.find((a) => a.id === risky.accountId) || accounts.find((a) => normKey(a.nombre) === normKey(risky.cuenta));
    const contact = acc ? acc.contacto : '';
    risk = {
      cuenta: risky.cuenta || (acc ? acc.nombre : 'Oportunidad'),
      valor: num(risky.valor),
      detalle: 'Probabilidad ' + probabilityOf(risky) + '% en ' + risky.etapaNombre +
        (contact ? ' · Contacto: ' + contact : '') + '. Conviene revisar el siguiente paso.',
      dias: num(risky.dias) || 0,
      contacto: contact,
      draftId: ''
    };
  }

  const months = [];
  for (let i = -3; i <= 4; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    months.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      index: d.getFullYear() * 12 + d.getMonth(),
      label: d.toLocaleDateString('es-MX', { month: 'short', year: '2-digit' })
    });
  }
  const shipmentByMonth = {};
  wonDeals.forEach((d) => {
    const fecha = d.cierre_estimado || d.actualizado || d.creado || '';
    const dt = new Date(fecha);
    if (Number.isNaN(dt.getTime())) return;
    const key = dt.getFullYear() + '-' + dt.getMonth();
    shipmentByMonth[key] = round2((shipmentByMonth[key] || 0) + num(d.valor));
  });
  const openByMonth = {};
  openDeals.forEach((d) => {
    if (!d.cierre_estimado) return;
    const date = new Date(d.cierre_estimado);
    if (Number.isNaN(date.getTime())) return;
    const key = date.getFullYear() + '-' + date.getMonth();
    openByMonth[key] = round2((openByMonth[key] || 0) + num(d.valor) * probabilityOf(d) / 100);
  });
  const currentIndex = now.getFullYear() * 12 + now.getMonth();
  const forecast = {
    labels: months.map((m) => m.label),
    actual: months.map((m) => {
      const key = m.year + '-' + m.month;
      return m.index > currentIndex ? null : round2(shipmentByMonth[key] || 0);
    }),
    forecast: months.map((m) => {
      const key = m.year + '-' + m.month;
      return m.index < currentIndex ? null : round2(openByMonth[key] || 0);
    })
  };

  return {
    ok: true,
    source: 'cartera+pipeline',
    kpis: {
      closedQ4,
      closedMetaPct,
      pipelineWeighted,
      pipelineCount: openDeals.length,
      conversion,
      cycleDays,
      riskAccounts: riskAccounts.length,
      riskValue
    },
    forecast,
    health: {
      score: healthScore,
      high: buckets.high,
      mid: buckets.mid,
      low: buckets.low,
      total: healthTotal
    },
    priority,
    risk,
    cartera: dashboardCartera(accounts)
  };
}

function citySalesData(payload, session) {
  return buildAnalytics(session).citySales;
}

/* Buscador global en modo real: cuentas, oportunidades y cotizaciones. */
function realGlobalSearch(payload, session) {
  const raw = typeof payload === 'string' ? payload : String((payload && (payload.q || payload.query)) || '');
  const needle = normKey(raw);
  const empty = { accounts: [], deals: [], contacts: [], quotes: [] };
  if (!needle) return empty;
  const actor = session && session.user;
  const sesion = session;
  const matches = function (value) { return normKey(value).indexOf(needle) !== -1; };
  const accountsOut = [];
  const dealsOut = [];
  const contactsOut = [];
  const quotesOut = [];

  if (users.canAccess(actor, ['account'])) {
    const accounts = visibleAccountRows(session);
    accounts.forEach((a) => {
      if (matches([a.nombre, a.industria, a.ciudad, a.estado, a.contacto, a.email, a.tax_id, a.telefono].join(' '))) {
        accountsOut.push({
          id: a.id,
          nombre: a.nombre,
          meta: [a.industria, a.ciudad, a.estado, a.tax_id, a.telefono].filter(Boolean).join(' · ')
        });
      }
      if (a.contacto && matches(a.contacto + ' ' + a.nombre)) {
        contactsOut.push({ id: a.id, nombre: a.contacto, meta: 'Contacto · ' + a.nombre + (a.email ? ' · ' + a.email : '') });
      }
    });
  }

  if (users.canAccess(actor, ['pipeline'])) {
    pipelineDeals(sesion).forEach((d) => {
      if (!d.accountId) return;
      if (matches([d.cuenta, d.owner].join(' '))) {
        dealsOut.push({ id: d.accountId, nombre: d.cuenta || 'Oportunidad', meta: d.etapaNombre + ' · ' + moneyShort(d.valor) });
      }
    });
  }

  if (users.canAccess(actor, ['quotes'])) {
    const alcance = alcanceCartera(session);
    db.prepare('SELECT * FROM quotes' + realOnly() + ' ORDER BY created_at DESC').all()
      .filter((row) => !alcance || alcance.ids.has(String(row.account_id || '')) || alcance.nombres.has(normKey(row.cuenta || '')))
      .forEach((row) => {
      const v = quoteView(row);
      if (matches(v.numero + ' ' + v.cuenta)) {
        quotesOut.push({ id: v.id, nombre: v.numero, meta: v.cuenta + ' · ' + moneyShort(v.total) });
      }
    });
  }

  return {
    accounts: accountsOut.slice(0, 8),
    deals: dealsOut.slice(0, 8),
    contacts: contactsOut.slice(0, 8),
    quotes: quotesOut.slice(0, 8)
  };
}

/* Audiencias reales para exportar la cartera de clientes. */
function realAudienceData(payload, session) {
  const accounts = visibleAccountRows(session);
  const rows = accounts.map((a) => {
    const owner = ownerIdentity(a);
    return {
      id: 'CON-' + a.id,
      accountId: a.id,
      nombre: a.contacto || a.nombre || 'Contacto',
      email: a.email || '',
      telefono: a.telefono || '',
      cargo: '',
      cuenta: a.nombre || '',
      industria: a.industria || '',
      owner: owner.nombre || '',
      departamento: String(a.estado || '').trim(),
      ciudad: String(a.ciudad || '').trim(),
      zip: a.zip || '',
      valor: round2(num(a.arr)),
      salud: Number(a.salud) || 0,
      riesgo: a.riesgo || '',
      etiquetas: a.tags || '',
      desde: a.created_at || '',
      postura: 'Neutral'
    };
  });
  const uniq = (list) => Array.from(new Set(list.filter(Boolean))).sort((x, y) => String(x).localeCompare(String(y), 'es'));
  return {
    rows,
    generatedAt: nowIso(),
    departamentos: uniq(rows.map((r) => r.departamento)),
    comerciales: uniq(rows.map((r) => r.owner)),
    totals: {
      contactos: rows.length,
      conEmail: rows.filter((r) => r.email).length,
      conTelefono: rows.filter((r) => r.telefono).length,
      conCartera: rows.filter((r) => r.valor > 0).length,
      enRiesgo: rows.filter((r) => r.salud > 0 && r.salud < 70).length,
      valor: round2(rows.reduce((sum, r) => sum + r.valor, 0))
    }
  };
}

/* ------------------------------------------------------------------ */
/* Cronograma: entregas y pedidos por fecha                            */
/* ------------------------------------------------------------------ */

function dayNumber(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

/* Las cuotas del equipo viven en teamData (app_state) porque alimentan la
   meta grupal de Ventas y alcances y la herramienta ajustar_meta del agente. */
function saveUserQuotas(payload) {
  const quotas = Array.isArray(payload && payload.quotas) ? payload.quotas : [];
  const team = sectionOf('teamData');
  const members = Array.isArray(team.members) ? team.members : [];
  quotas.forEach((q) => {
    const id = String((q && q.id) || '').trim();
    if (!id) return;
    const meta = Math.max(0, num(q.meta));
    let member = members.find((m) => String(m.id) === id);
    if (!member) {
      const user = users.findById(id);
      const nombre = user ? user.nombre : text(q.nombre, 120);
      if (!nombre) return;
      const area = user ? areaForRole(user.rol) : 'ventas';
      member = {
        id, nombre, rol: user ? user.rolLabel : 'Comercial',
        avatar: user ? user.avatar : initialsOf(nombre), email: '',
        area, areaLabel: AREA_LABELS[area] || 'Ventas', meta: 0, logrado: 0, pct: 0,
        pedidos: 0, ciudades: 0, abiertas: 0
      };
      members.push(member);
    }
    member.meta = meta;
    member.pct = meta > 0 ? round2((num(member.logrado) / meta) * 100) : 0;
  });
  const next = Object.assign({}, team, { members, total: members.length });
  if (!Array.isArray(next.areas) || !next.areas.length) {
    next.areas = [{ key: 'ventas', label: 'Ventas', total: members.length }];
  }
  writeStateSection('teamData', next);
  return { ok: true, meta: round2(members.reduce((sum, m) => sum + num(m.meta), 0)), members: members.length };
}

/* Equipo real: usuarios activos del CRM con su cartera y pipeline. */
function realTeamData(payload, session) {
  const analytics = buildAnalytics(session).analytics;
  const usersById = {};
  users.listUsers().forEach((u) => { usersById[u.id] = u; });
  const openDeals = pipelineDeals(session).filter((d) => !d.won && !d.lost);
  const openByOwner = {};
  openDeals.forEach((d) => {
    const key = normKey(d.owner || '');
    if (key) openByOwner[key] = (openByOwner[key] || 0) + 1;
  });

  const areas = {};
  const members = analytics.sellers.map((s) => {
    const u = usersById[s.id];
    const area = u ? areaForRole(u.rol) : 'ventas';
    const bucket = areas[area] || (areas[area] = { key: area, label: AREA_LABELS[area] || 'Ventas', total: 0 });
    bucket.total += 1;
    return {
      id: s.id,
      nombre: s.nombre,
      rol: s.rol || (u ? u.rolLabel : 'Comercial'),
      avatar: u ? u.avatar : initialsOf(s.nombre),
      email: '',
      area,
      areaLabel: AREA_LABELS[area] || 'Ventas',
      vendedor: Boolean(s.esVendedor),
      meta: s.meta,
      logrado: s.logrado,
      pct: s.pct,
      pedidos: s.pedidos,
      ciudades: s.ciudades,
      abiertas: openByOwner[s.id] || openByOwner[normKey(s.nombre)] || 0,
      unidades: 0,
      despachos: 0,
      envios: 0,
      retrasos: 0,
      oportunidades: openByOwner[s.id] || openByOwner[normKey(s.nombre)] || 0,
      conversion: 0,
      equipo: area === 'direccion' ? analytics.sellers.filter((x) => x.esVendedor).length : 0,
      logrado: area === 'direccion' ? analytics.kpis.closed : s.logrado
    };
  });
  const vendedores = members.filter((m) => m.area === 'ventas' && m.vendedor).length;
  return { ok: true, areas: Object.values(areas), members, total: members.length, vendedores, source: 'usuarios' };
}

/** Propietario de una cuenta: usuario asignado o nombre histórico. */
function ownerIdentity(account) {
  if (!account) return { id: '', nombre: '' };
  if (account.owner_id) {
    const u = users.findById(account.owner_id);
    if (u && u.activo) return { id: u.id, nombre: u.nombre || u.usuario };
  }
  const byName = users.findByUsername(account.owner || '');
  if (byName && byName.activo) return { id: byName.id, nombre: byName.nombre || byName.usuario };
  const list = users.listUsers();
  const match = list.find((u) => normKey(u.nombre) === normKey(account.owner));
  if (match) return { id: match.id, nombre: match.nombre };
  return { id: '', nombre: account.owner || '' };
}

function realMemberProfile(payload, session) {
  const p = payload || {};
  const targetId = String(p.id || '');
  const targetName = normKey(p.nombre || '');
  if (!targetId && !targetName) throw new Error('Falta el comercial');

  const alcance = alcanceCartera(session);
  const accounts = visibleAccountRows(session);
  if (alcance) {
    const propio = (targetId && targetId === alcance.userId) || (!targetId && normKey(p.nombre || '') === normKey(session.user.nombre || ''));
    if (!propio) {
      const err = new Error('Solo puedes ver tu propia ficha de equipo');
      err.status = 403;
      throw err;
    }
  }
  const mineAccounts = accounts.filter((a) => {
    const owner = ownerIdentity(a);
    return (targetId && owner.id === targetId) || (!targetId && targetName && normKey(owner.nombre) === targetName);
  });
  const accountIds = new Set(mineAccounts.map((a) => a.id));
  const accountNames = new Set(mineAccounts.map((a) => normKey(a.nombre)));
  const memberName = normKey(p.nombre || '');
  const mineDeals = pipelineDeals(session).filter((d) => {
    const byOwner = targetId ? false : memberName && normKey(d.owner) === memberName;
    return byOwner || (d.accountId && accountIds.has(d.accountId)) || accountNames.has(normKey(d.cuenta));
  });
  const openDeals = mineDeals.filter((d) => !d.won && !d.lost);

  const team = realTeamData(payload, session);
  const member = team.members.find((m) => (targetId && m.id === targetId) || (!targetId && normKey(m.nombre) === targetName))
    || { id: targetId, nombre: p.nombre || 'Comercial', rol: '', avatar: '—', area: 'ventas', areaLabel: 'Ventas', meta: 0, logrado: 0, pct: 0, pedidos: 0, ciudades: 0, abiertas: 0 };

  const ventas = round2(mineAccounts.reduce((sum, a) => sum + num(a.arr), 0));
  const zonas = {};
  mineAccounts.forEach((a) => {
    const key = String(a.estado || '').trim().toUpperCase() || 'Sin estado';
    const row = zonas[key] || (zonas[key] = { estado: key, valor: 0, pedidos: 0 });
    row.valor = round2(row.valor + num(a.arr));
    row.pedidos += 1;
  });
  const zoneRows = Object.values(zonas).sort((a, b) => b.valor - a.valor).slice(0, 6)
    .map((z) => ({ label: z.estado, value: z.valor, money: true, extra: z.pedidos + (z.pedidos === 1 ? ' cliente' : ' clientes') }));
  const orderRows = openDeals.slice(0, 6).map((d) => ({
    label: (d.cuenta || 'Oportunidad') + ' · ' + d.etapaNombre,
    value: num(d.valor),
    money: true,
    extra: probabilityOf(d) + '% probabilidad',
    warn: false
  }));
  const accountRows = mineAccounts.slice(0, 6).map((a) => ({
    label: a.nombre,
    value: round2(Number(a.arr) || 0),
    money: true,
    extra: a.ciudad || a.estado || ''
  }));

  const timeline = [];
  mineAccounts.slice(0, 8).forEach((a) => timeline.push({
    titulo: 'Cliente ' + a.nombre,
    detalle: [a.ciudad, a.estado, a.contacto].filter(Boolean).join(' · '),
    fecha: a.created_at
  }));
  mineDeals.slice(0, 8).forEach((d) => timeline.push({
    titulo: (d.won ? 'Ganada · ' : d.lost ? 'Perdida · ' : 'Oportunidad · ') + (d.cuenta || ''),
    detalle: d.etapaNombre + ' · ' + moneyShort(d.valor),
    fecha: d.actualizado || d.creado || ''
  }));
  timeline.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));

  return {
    ok: true,
    member,
    kpis: [
      { k: 'Cartera (ARR)', v: ventas, money: true, hint: mineAccounts.length + (mineAccounts.length === 1 ? ' cliente' : ' clientes') },
      { k: 'Meta del trimestre', v: member.meta, money: true, hint: member.pct + '% cumplido' },
      { k: 'Oportunidades abiertas', v: openDeals.length, hint: 'en el pipeline' },
      { k: 'Cuentas asignadas', v: mineAccounts.length, hint: 'cartera actual' }
    ],
    sections: [
      { title: 'Cartera por departamento', rows: zoneRows },
      { title: 'Oportunidades abiertas', rows: orderRows },
      { title: 'Cuentas asignadas', rows: accountRows }
    ].filter((s) => s.rows.length),
    timeline: timeline.slice(0, 10)
  };
}

/* ------------------------------------------------------------------ */
/* Ajustes y administración                                            */
/* ------------------------------------------------------------------ */

function settingsData() {
  return {
    settings: publicSettings(),
    quota: quotaStatus(),
    triggers: { queue: 0, sync: 0 },
    catalogCount: 0,
    faviconUrl: '',
    spreadsheetUrl: '',
    spreadsheetId: '',
    version: VERSION
  };
}

const SETTING_KEYS = new Set([
  'brand_name', 'brand_monogram', 'brand_tagline', 'allowed_emails', 'owner_email', 'dry_run',
  'daily_cap', 'batch_size', 'inbox_label', 'sender_name', 'meta_q4', 'default_zip',
  'meta_app_id', 'meta_verify_token', 'meta_app_secret', 'meta_page_id', 'meta_page_token',
  'ig_account_id', 'ig_token', 'wa_phone_id', 'wa_token', 'wa_command_phones',
  'wa_waba_id', 'wa_es_config_id', 'wa_coex_status',
  'email_from', 'email_from_name', 'email_user', 'email_host', 'email_port', 'email_reply_to',
  'ai_provider', 'ai_api_key', 'ai_key_deepseek', 'ai_key_openai', 'ai_key_anthropic', 'ai_key_kimi', 'ai_key_qwen',
  'qwen_base_url', 'qwen_voice_key', 'qwen_audio_host', 'qwen_voice', 'qwen_asr_model', 'qwen_tts_model',
  'ai_model_fast', 'ai_model_smart'
]);

function saveSettings(payload) {
  const p = payload || {};
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  let saved = 0;

  // La clave de IA se guarda en la ranura del proveedor elegido.
  if (p.ai_api_key !== undefined && p.ai_provider) {
    const provider = ['deepseek', 'openai', 'anthropic'].includes(String(p.ai_provider))
      ? String(p.ai_provider) : 'deepseek';
    const slot = ai.providerInfo(provider).keySetting;
    upsert.run(slot, text(p.ai_api_key, 300));
    saved += 1;
  }

  // La contraseña de aplicación de Gmail también se guarda desde "Guardar
  // cambios": vacía nunca borra la que ya está; para quitarla va email_pass_clear.
  const emailPass = p.email_pass === undefined || p.email_pass === null
    ? '' : String(p.email_pass).replace(/\s+/g, '');
  if (emailPass) {
    upsert.run('email_pass', text(emailPass, 300));
    upsert.run('email_updated', nowIso());
    saved += 1;
  } else if (p.email_pass_clear === true || String(p.email_pass_clear) === 'true') {
    db.prepare('DELETE FROM settings WHERE key = ?').run('email_pass');
    upsert.run('email_updated', nowIso());
    saved += 1;
  }

  for (const [key, value] of Object.entries(p)) {
    if (!SETTING_KEYS.has(key) || key === 'ai_api_key') continue;
    // El modo de operación solo cambia con setOperationMode (que además limpia
    // el estado de ejemplo); guardar Ajustes nunca debe alternarlo.
    if (key === 'dry_run') continue;
    // Una clave de IA vacía nunca borra la que ya está guardada.
    if (/^ai_key_/.test(key) || key === 'qwen_voice_key') {
      const nueva = text(value, 300);
      if (!nueva) continue;
      upsert.run(key, nueva);
      if (key === 'qwen_voice_key') upsert.run('qwen_voice_key_updated', nowIso());
      else upsert.run('ai_key_updated_' + key.slice('ai_key_'.length), nowIso());
      saved += 1;
      continue;
    }
    let stored;
    if (key === 'daily_cap' || key === 'batch_size' || key === 'meta_q4') stored = String(num(value));
    else if (key === 'wa_phone_id') stored = String(text(value, 500)).replace(/[^0-9]/g, '');
    else stored = text(value, 500);
    upsert.run(key, stored);
    saved += 1;
  }
  return { ok: true, saved, settings: publicSettings() };
}

/* ------------------------------------------------------------------ */
/* Webhooks públicos de Meta (modo simulación / tiempo real)           */
/* ------------------------------------------------------------------ */

const MAX_WEBHOOK_BYTES = 256 * 1024;
const WEBHOOK_PATH = '/api/webhooks/meta';

function webhookMode() {
  return publicSettings().dry_run ? 'simulacion' : 'real';
}

function putSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

function hmacOf(body, secret) {
  return 'sha256=' + crypto.createHmac('sha256', String(secret)).update(String(body), 'utf8').digest('hex');
}

/** null = no hay App Secret configurado; true/false = resultado de la firma. */
function signatureValid(rawBody, header) {
  const secret = String(rawSettings().meta_app_secret || '');
  if (!secret) return null;
  const given = String(header || '').trim();
  if (!given) return false;
  const expected = hmacOf(rawBody, secret);
  if (given.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  } catch (err) {
    return false;
  }
}

function recordWebhookEvent(evt) {
  try {
    db.prepare(`INSERT INTO webhook_events
      (source, object_type, kind, summary, payload, signature_ok, simulado, remote_ip, received_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('meta', evt.objectType || '', evt.kind || '', String(evt.summary || '').slice(0, 300),
        String(evt.payload || '').slice(0, 8000), evt.signatureOk ? 1 : 0,
        webhookMode() === 'simulacion' ? 1 : 0, evt.ip || '', nowIso());
  } catch (err) {
    console.error('No se pudo guardar el evento del webhook: ' + err.message);
  }
  // La tabla no debe crecer sin límite: se conservan los 500 más recientes.
  try {
    db.exec('DELETE FROM webhook_events WHERE id NOT IN (SELECT id FROM webhook_events ORDER BY id DESC LIMIT 500)');
  } catch (err) {
    console.error('No se pudo limpiar el historial de webhooks: ' + err.message);
  }
}

function summarizeMetaEvent(data) {
  const objectType = String((data && data.object) || '');
  const parts = [];
  let messages = 0;
  const entries = Array.isArray(data && data.entry) ? data.entry : [];
  for (const entry of entries) {
    const messaging = Array.isArray(entry.messaging) ? entry.messaging : [];
    for (const m of messaging) {
      messages += 1;
      const message = m.message || {};
      const text = message.text || (message.attachments && message.attachments.length ? '[adjunto]' : '');
      if (text) parts.push(String(text).slice(0, 70));
      else if (m.postback) parts.push('postback: ' + String(m.postback.title || m.postback.payload || '').slice(0, 50));
      else if (m.read) parts.push('leído');
      else if (m.delivery) parts.push('entregado');
    }
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const ch of changes) parts.push('campo: ' + String(ch.field || 'cambio'));
  }
  let summary;
  if (messages) summary = messages + (messages === 1 ? ' mensaje' : ' mensajes') + (parts.length ? ': ' + parts.slice(0, 2).join(' · ') : '');
  else if (parts.length) summary = parts.slice(0, 2).join(' · ');
  else summary = 'Evento ' + (objectType || 'de Meta');
  return { objectType, kind: objectType || 'evento', summary };
}

/* --- WhatsApp: mensajes entrantes y órdenes para la IA ---------------- */

function waDigits(value) {
  return String(value || '').replace(/[^0-9]/g, '');
}

/** Texto legible de un mensaje de WhatsApp Cloud API. */
function waMessageText(msg) {
  const m = msg || {};
  if (m.text && m.text.body) return String(m.text.body);
  if (m.button && m.button.text) return String(m.button.text);
  if (m.interactive) {
    const i = m.interactive;
    if (i.button_reply && i.button_reply.title) return String(i.button_reply.title);
    if (i.list_reply && i.list_reply.title) return String(i.list_reply.title);
  }
  if (m.document) return '[documento: ' + String(m.document.filename || 'archivo') + ']' + (m.document.caption ? ' · ' + m.document.caption : '');
  if (m.image) return '[imagen]' + (m.image.caption ? ' · ' + m.image.caption : '');
  if (m.audio || m.voice) return '[audio de voz]';
  if (m.video) return '[video]' + (m.video.caption ? ' · ' + m.video.caption : '');
  if (m.sticker) return '[sticker]';
  if (m.location) return '[ubicación]';
  return '[' + String(m.type || 'mensaje') + ']';
}

function waNextThreadId(threads) {
  let max = 4000;
  (threads || []).forEach((t) => {
    const n = Number(String(t.id || '').replace(/[^0-9]/g, ''));
    if (Number.isFinite(n) && n > max) max = n;
  });
  return 'CNV-' + (max + 1);
}

/** Descarga un audio (o cualquier archivo) recibido por WhatsApp. */
async function descargarMediaWhatsApp(mediaId) {
  const s = publicSettings();
  const token = String(s.wa_token || '');
  if (!token) throw new Error('Falta el Access Token de WhatsApp en Ajustes.');
  let info;
  try {
    info = await fetch('https://graph.facebook.com/v20.0/' + encodeURIComponent(mediaId), {
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(30000)
    });
  } catch (err) {
    throw new Error('No se pudo consultar el audio en Meta: ' + String((err && err.message) || err));
  }
  const metaRaw = await info.text();
  let meta = null;
  try { meta = metaRaw ? JSON.parse(metaRaw) : null; } catch (err) { meta = null; }
  if (!info.ok || !meta || !meta.url) {
    const detalle = (meta && meta.error && meta.error.message) || metaRaw.slice(0, 160);
    throw new Error('Meta no entregó el audio: ' + detalle);
  }
  let bin;
  try {
    bin = await fetch(meta.url, {
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(60000)
    });
  } catch (err) {
    throw new Error('No se pudo descargar el audio de Meta: ' + String((err && err.message) || err));
  }
  if (!bin.ok) throw new Error('Meta rechazó la descarga del audio (' + bin.status + ').');
  const buffer = Buffer.from(await bin.arrayBuffer());
  return { buffer, mime: String(meta.mime_type || 'audio/ogg') };
}

/**
 * Transcribe en segundo plano las notas de voz que llegan por WhatsApp:
 * descarga el audio, lo transcribe (Qwen ASR o Whisper), guarda el archivo
 * como adjunto y deja el texto en el mensaje.
 */
function scheduleAudioTranscriptions(lista) {
  if (!Array.isArray(lista) || !lista.length) return;
  setTimeout(async () => {
    for (const item of lista) {
      let media = null;
      let tr = null;
      let error = '';
      try {
        media = await descargarMediaWhatsApp(item.mediaId);
        const ext = voice.formatOf(media.mime, 'ogg') || 'ogg';
        tr = await transcribeBuffer(media.buffer, media.mime, ext, 'audio-' + item.msgId);
        if (!tr || !tr.ok) error = (tr && tr.error) || 'sin texto';
      } catch (err) {
        error = String((err && err.message) || err);
      }

      try {
        const chats = chatsState();
        const slot = chats.chatThreads[item.threadId];
        const msg = slot && Array.isArray(slot.messages)
          ? slot.messages.find((m) => m && m.id === item.msgId) : null;
        if (!msg) continue;

        if (tr && tr.ok && media) {
          const ext = voice.formatOf(media.mime, 'ogg') || 'ogg';
          try {
            msg.adjunto = createAttachment({
              scope: 'chat',
              refId: item.threadId,
              nombre: 'audio-' + item.msgId + '.' + ext,
              mime: media.mime,
              data: 'data:' + media.mime + ';base64,' + media.buffer.toString('base64')
            }).attachment;
          } catch (err) {
            console.error('Audio no guardado como adjunto: ' + err.message);
          }
          msg.texto = tr.texto;
          msg.meta = 'Transcrito con ' + tr.providerLabel;
        } else {
          msg.texto = '[audio de voz]';
          msg.meta = 'No se pudo transcribir: ' + (error || 'sin detalle');
        }

        const thread = chats.threads.find((t) => t.id === item.threadId);
        if (thread) {
          thread.ultimo = msg.texto.slice(0, 120);
          if (slot.thread) slot.thread.ultimo = thread.ultimo;
        }
        chatsPersist(chats.data, chats.threads, chats.chatThreads);
        console.log('Audio ' + item.msgId + (tr && tr.ok ? ' transcrito con ' + tr.providerLabel : ' sin transcribir: ' + error));
      } catch (err) {
        console.error('No se pudo guardar la transcripción (' + item.msgId + '): ' + ((err && err.message) || err));
      }
    }
  }, 1200);
}

function waRecomputeCounts(threads) {
  const noLeidos = threads.reduce((n, t) => n + (Number(t.no_leidos) || 0), 0);
  return {
    todos: threads.length,
    noLeidos,
    abiertos: threads.filter((t) => t.estado === 'abierto').length,
    pendientes: threads.filter((t) => t.estado === 'pendiente').length,
    cerrados: threads.filter((t) => t.estado === 'cerrado').length,
    archivados: threads.filter((t) => t.estado === 'archivado').length,
    total: threads.length,
    sin_leer: noLeidos
  };
}

/**
 * Guarda en Conversaciones los mensajes que llegan por el webhook de WhatsApp.
 * Devuelve la lista de mensajes nuevos para poder pasarlos al agente.
 */
/**
 * Busca el hilo de un contacto por canal. WhatsApp se reconoce por el teléfono;
 * Messenger e Instagram por el id de la persona (PSID / IGSID).
 */
function findChatThread(threads, canal, opts) {
  const lista = Array.isArray(threads) ? threads : [];
  if (canal === 'whatsapp') {
    const tel = waDigits(opts.telefono);
    return lista.find((t) => normKey(t.canal) === 'whatsapp' && waDigits(t.telefono) === tel) || null;
  }
  const id = String(opts.externoId || '');
  return lista.find((t) => normKey(t.canal) === canal && String(t.externo_id || '') === id) || null;
}

/** Crea el hilo y su conversación para un contacto nuevo de cualquier canal. */
function crearChatThread(chats, opts) {
  const canal = opts.canal;
  const thread = {
    id: waNextThreadId(chats.threads),
    canal,
    participante: opts.participante,
    handle: opts.handle,
    telefono: opts.telefono || '',
    externo_id: opts.externoId || '',
    accountId: opts.accountId || '',
    cuenta: opts.cuenta || '',
    contacto: opts.participante,
    estado: 'abierto',
    asignado: '',
    no_leidos: 0,
    ultimo: '',
    ultima_fecha: ''
  };
  chats.threads.push(thread);
  chats.chatThreads[thread.id] = {
    thread: Object.assign({}, thread),
    messages: [],
    horasDesdeEntrante: 0,
    ventanaAbierta: true,
    cuentas: []
  };
  return thread;
}

/**
 * Mensajes entrantes de Messenger (object "page") e Instagram (object
 * "instagram"). Facebook e Instagram entregan la misma forma: entry[].messaging[].
 */
function ingestDirectMessages(data, canal) {
  const cuerpo = data || {};
  const esperado = canal === 'messenger' ? 'page' : 'instagram';
  if (String(cuerpo.object || '') !== esperado) return [];

  const chats = chatsState();
  const nuevos = [];
  let cambio = false;

  for (const entrada of Array.isArray(cuerpo.entry) ? cuerpo.entry : []) {
    for (const ev of Array.isArray(entrada.messaging) ? entrada.messaging : []) {
      // Los ecos son nuestras propias respuestas y los read/delivery no son texto.
      if (!ev || !ev.message || ev.message.is_echo) continue;
      if (ev.read || ev.delivery || ev.reaction) continue;
      const externoId = String((ev.sender && ev.sender.id) || '');
      if (!externoId) continue;

      const texto = waDirectMessageText(ev);
      if (!texto) continue;

      let thread = findChatThread(chats.threads, canal, { externoId });
      if (!thread) {
        thread = crearChatThread(chats, {
          canal,
          externoId,
          participante: (canal === 'messenger' ? 'Messenger' : 'Instagram') + ' · ' + externoId.slice(-6),
          handle: externoId
        });
        cambio = true;
        refrescarPerfilDirecto(canal, externoId);
      }

      const slot = chats.chatThreads[thread.id];
      slot.messages = Array.isArray(slot.messages) ? slot.messages : [];
      const mid = String(ev.message.mid || '');
      if (mid && slot.messages.some((m) => m && m.externo_msg_id === mid)) continue;

      const cuando = ev.timestamp ? new Date(Number(ev.timestamp)).toISOString() : nowIso();
      const registro = {
        id: 'MSG-' + Date.now().toString(36).toUpperCase() + '-' + String(slot.messages.length + 1),
        conversationId: thread.id,
        canal,
        direccion: 'entrante',
        autor: thread.participante,
        texto,
        adjunto: '',
        externo_msg_id: mid,
        estado: 'recibido',
        fecha: cuando,
        meta: ''
      };
      slot.messages.push(registro);
      slot.thread = slot.thread || {};
      slot.thread.ultimo = texto;
      slot.thread.ultima_fecha = cuando;
      slot.thread.estado = 'abierto';
      slot.thread.no_leidos = (Number(slot.thread.no_leidos) || 0) + 1;
      slot.horasDesdeEntrante = 0;
      slot.ventanaAbierta = true;

      thread.ultimo = texto;
      thread.ultima_fecha = cuando;
      thread.estado = 'abierto';
      thread.no_leidos = (Number(thread.no_leidos) || 0) + 1;
      nuevos.push({ threadId: thread.id, externoId, autor: thread.participante, texto, fecha: cuando });
      cambio = true;
    }
  }

  if (cambio) chatsPersist(chats.data, chats.threads, chats.chatThreads);
  return nuevos;
}

/** Texto legible de un mensaje de Messenger o Instagram. */
function waDirectMessageText(ev) {
  const m = (ev && ev.message) || {};
  if (m.text) return String(m.text).slice(0, 4000);
  if (m.quick_reply && m.quick_reply.payload) return String(m.quick_reply.payload).slice(0, 400);
  if (m.attachments && m.attachments.length) {
    const tipo = String(m.attachments[0].type || 'archivo');
    return '[adjunto: ' + tipo + ']';
  }
  if (ev && ev.postback) return String(ev.postback.title || ev.postback.payload || 'postback').slice(0, 400);
  return '';
}

function ingestWhatsAppMessages(data) {
  const cuerpo = data || {};
  if (String(cuerpo.object || '') !== 'whatsapp_business_account') return [];
  const entradas = Array.isArray(cuerpo.entry) ? cuerpo.entry : [];
  const nuevos = [];
  const pendientesAudio = [];
  let cambio = false;
  const chats = chatsState();

  for (const entrada of entradas) {
    const cambios = Array.isArray(entrada.changes) ? entrada.changes : [];
    for (const ch of cambios) {
      const valor = ch && ch.value ? ch.value : null;
      if (!valor || !Array.isArray(valor.messages) || !valor.messages.length) continue;
      const contactos = Array.isArray(valor.contacts) ? valor.contacts : [];
      for (const msg of valor.messages) {
        const tel = waDigits(msg.from || (contactos[0] && contactos[0].wa_id));
        if (!tel) continue;
        const perfil = (contactos.find((c) => waDigits(c.wa_id) === tel) || contactos[0] || {}).profile || {};
        const nombre = String(perfil.name || '').trim() || ('+' + tel);
        let thread = chats.threads.find((t) => waDigits(t.telefono) === tel) || null;
        if (!thread) {
          const cuenta = db.prepare("SELECT * FROM accounts WHERE REPLACE(REPLACE(REPLACE(telefono, ' ', ''), '-', ''), '+', '') = ?").get(tel);
          thread = {
            id: waNextThreadId(chats.threads),
            canal: 'whatsapp',
            participante: nombre,
            handle: '+' + tel,
            telefono: tel,
            accountId: cuenta ? cuenta.id : '',
            cuenta: cuenta ? cuenta.nombre : '',
            contacto: nombre,
            estado: 'abierto',
            asignado: '',
            no_leidos: 0,
            ultimo: '',
            ultima_fecha: ''
          };
          chats.threads.push(thread);
          chats.chatThreads[thread.id] = { thread: Object.assign({}, thread), messages: [], horasDesdeEntrante: 0, ventanaAbierta: true, cuentas: [] };
          cambio = true;
        }
        const slot = chats.chatThreads[thread.id] || (chats.chatThreads[thread.id] = { thread: Object.assign({}, thread), messages: [] });
        slot.messages = Array.isArray(slot.messages) ? slot.messages : [];
        if (slot.messages.some((m) => m && m.externo_msg_id === msg.id)) continue;

        const texto = waMessageText(msg);
        const cuando = msg.timestamp ? new Date(Number(msg.timestamp) * 1000).toISOString() : nowIso();
        const audioMeta = msg.audio || msg.voice || null;
        const registro = {
          id: 'MSG-' + Date.now().toString(36).toUpperCase() + '-' + String(slot.messages.length + 1),
          conversationId: thread.id,
          canal: 'whatsapp',
          direccion: 'entrante',
          autor: nombre,
          texto,
          adjunto: '',
          externo_msg_id: String(msg.id || ''),
          estado: 'recibido',
          fecha: cuando,
          meta: ''
        };
        if (audioMeta && audioMeta.id) {
          registro.meta = 'Audio de voz · transcribiendo…';
          pendientesAudio.push({
            threadId: thread.id,
            msgId: registro.id,
            mediaId: String(audioMeta.id),
            mime: String(audioMeta.mime_type || '')
          });
        }
        slot.messages.push(registro);
        slot.thread = slot.thread || {};
        slot.thread.ultimo = texto;
        slot.thread.ultima_fecha = cuando;
        slot.thread.estado = 'abierto';
        slot.thread.no_leidos = (Number(slot.thread.no_leidos) || 0) + 1;
        thread.ultimo = texto;
        thread.ultima_fecha = cuando;
        thread.estado = 'abierto';
        thread.no_leidos = (Number(thread.no_leidos) || 0) + 1;
        nuevos.push({ threadId: thread.id, telefono: tel, autor: nombre, texto, fecha: cuando });
        cambio = true;
      }
    }
  }

  if (cambio) {
    chats.data.counts = waRecomputeCounts(chats.threads);
    if (Array.isArray(chats.data.canales)) {
      chats.data.canales = chats.data.canales.map((c) => Object.assign({}, c, {
        hilos: chats.threads.filter((t) => t.canal === c.key).length
      }));
    }
    chatsPersist(chats.data, chats.threads, chats.chatThreads);
  }
  scheduleAudioTranscriptions(pendientesAudio);
  return nuevos;
}

/** Números autorizados para darle órdenes al agente por WhatsApp. */
function waCommandPhones() {
  return String(rawSettings().wa_command_phones || '')
    .split(/[,;\n]+/)
    .map(waDigits)
    .filter((n) => n.length >= 8);
}

/** Presupuesto simple para no encadenar órdenes sin control. */
const WA_COMMAND_BUDGET = new Map();
function waCommandAllowed(tel) {
  const ahora = Date.now();
  const usos = (WA_COMMAND_BUDGET.get(tel) || []).filter((t) => ahora - t < 3600000);
  if (usos.length >= 30) return false;
  usos.push(ahora);
  WA_COMMAND_BUDGET.set(tel, usos);
  return true;
}

/** Añade la respuesta del agente al hilo (aunque el envío falle). */
function waAppendOutgoing(threadId, texto, estado, meta, externo) {
  const chats = chatsState();
  const thread = conversationRow(chats.threads, threadId);
  const slot = chats.chatThreads[threadId];
  if (!slot) return;
  const msg = {
    id: 'MSG-' + Date.now().toString(36).toUpperCase(),
    conversationId: threadId,
    canal: 'whatsapp',
    direccion: 'saliente',
    autor: 'Agente IA',
    texto,
    adjunto: '',
    externo_msg_id: externo || '',
    estado,
    fecha: nowIso(),
    meta: meta || ''
  };
  slot.messages = Array.isArray(slot.messages) ? slot.messages : [];
  slot.messages.push(msg);
  slot.thread = slot.thread || {};
  slot.thread.ultimo = texto.slice(0, 120);
  slot.thread.ultima_fecha = msg.fecha;
  slot.thread.no_leidos = 0;
  if (thread) {
    thread.ultimo = msg.texto.slice(0, 120);
    thread.ultima_fecha = msg.fecha;
    thread.no_leidos = 0;
  }
  chats.data.counts = waRecomputeCounts(chats.threads);
  chatsPersist(chats.data, chats.threads, chats.chatThreads);
}

/** Ejecuta una orden recibida por WhatsApp y contesta por el mismo canal. */
async function runWhatsAppCommand(item) {
  const autorizados = waCommandPhones();
  if (!autorizados.includes(item.telefono)) return;
  if (!waCommandAllowed(item.telefono)) {
    waAppendOutgoing(item.threadId, 'Demasiadas órdenes seguidas. Espera unos minutos.', 'error', 'Límite de 30 órdenes por hora');
    return;
  }

  let respuesta;
  try {
    const entornoWa = realMode() ? 'real' : 'simulacion';
    const res = await aiAgent({ history: [{ role: 'user', content: item.texto }], attachments: [], entorno: entornoWa });
    respuesta = String((res && res.reply) || 'Sin respuesta del agente.').slice(0, 3900);
  } catch (err) {
    respuesta = 'No pude procesar la orden: ' + String((err && err.message) || err);
  }

  let estado = 'error';
  let meta = '';
  let externo = '';
  if (publicSettings().dry_run !== false) {
    // En simulación la respuesta se guarda en el hilo, pero no sale a Meta.
    waAppendOutgoing(item.threadId, respuesta, 'simulado', 'Modo simulación: la respuesta no salió de Meta.');
    return;
  }
  try {
    const envio = await enviarWhatsApp({ telefono: item.telefono, mensaje: respuesta });
    if (envio.ok) {
      estado = 'enviado';
      externo = envio.mensaje_id || '';
    } else {
      meta = envio.error || 'No se pudo enviar la respuesta';
    }
  } catch (err) {
    meta = String((err && err.message) || err);
  }
  waAppendOutgoing(item.threadId, respuesta, estado, meta, externo);
}

/** Se lanza sin await: el webhook debe responder 200 a Meta en seguida. */
function scheduleWhatsAppCommands(items) {
  if (!items || !items.length) return;
  const autorizados = waCommandPhones();
  if (!autorizados.length) return;
  setTimeout(() => {
    items.forEach((item) => {
      if (!autorizados.includes(item.telefono)) return;
      runWhatsAppCommand(item).catch((err) => console.error('Orden por WhatsApp: ' + String((err && err.message) || err)));
    });
  }, 0);
}


/** GET de verificación que Meta usa al guardar la Callback URL. */
function webhookVerify(params) {
  const token = String(rawSettings().meta_verify_token || '');
  const mode = String(params.get('hub.mode') || '');
  const given = String(params.get('hub.verify_token') || '');
  const challenge = String(params.get('hub.challenge') || '');

  if (!token) {
    recordWebhookEvent({ kind: 'verify', summary: 'Verificación rechazada: falta el Verify Token en Ajustes', signatureOk: false });
    return { ok: false, status: 400, text: 'Falta el verify token en Ajustes' };
  }
  if (mode !== 'subscribe' || given !== token) {
    recordWebhookEvent({ kind: 'verify', summary: 'Verificación rechazada: el token no coincide', signatureOk: false });
    return { ok: false, status: 403, text: 'Verificación rechazada' };
  }

  putSetting('meta_verified_at', nowIso());
  recordWebhookEvent({
    kind: 'verify',
    summary: 'Meta verificó la Callback URL',
    payload: JSON.stringify({ mode: mode, challenge: challenge.slice(0, 120) }),
    signatureOk: true
  });
  return { ok: true, status: 200, text: challenge };
}

/** POST con los eventos reales. Devuelve 200 rápido para que Meta no reintente. */
function webhookReceive(rawBody, headers, ip) {
  const body = String(rawBody || '');
  if (body.length > MAX_WEBHOOK_BYTES) {
    return { ok: false, status: 413, body: { error: 'Payload demasiado grande' } };
  }
  const header = (headers && (headers['x-hub-signature-256'] || headers['X-Hub-Signature-256'])) || '';
  const sig = signatureValid(body, header);
  if (sig === false) {
    recordWebhookEvent({ kind: 'firma', summary: 'Evento rechazado: firma HMAC inválida', payload: body, signatureOk: false, ip: ip });
    return { ok: false, status: 403, body: { error: 'Firma inválida' } };
  }

  let data = {};
  try {
    data = body ? JSON.parse(body) : {};
  } catch (err) {
    recordWebhookEvent({ kind: 'json', summary: 'Evento rechazado: JSON inválido', payload: body, signatureOk: sig === true, ip: ip });
    return { ok: false, status: 400, body: { error: 'JSON inválido' } };
  }

  const info = summarizeMetaEvent(data);
  recordWebhookEvent({
    objectType: info.objectType,
    kind: info.kind,
    summary: info.summary,
    payload: body,
    signatureOk: sig === true,
    ip: ip
  });

  // Los mensajes entrantes se guardan en Conversaciones y, si vienen de un
  // número autorizado, se pasan al agente (sin bloquear la respuesta a Meta).
  let ingeridos = [];
  try {
    if (info.objectType === 'whatsapp_business_account') {
      ingeridos = ingestWhatsAppMessages(data);
      if (ingeridos.length) scheduleWhatsAppCommands(ingeridos);
    } else if (info.objectType === 'page') {
      ingeridos = ingestDirectMessages(data, 'messenger');
    } else if (info.objectType === 'instagram') {
      ingeridos = ingestDirectMessages(data, 'instagram');
    }
  } catch (err) {
    console.error('No se pudieron guardar los mensajes entrantes: ' + String((err && err.message) || err));
  }

  // Fase 3: captación de Lead Ads. Se procesa sin bloquear la respuesta a Meta.
  let leads = 0;
  try {
    const entries = Array.isArray(data.entry) ? data.entry : [];
    leads = entries.reduce((n, e) => n + (Array.isArray(e.changes) ? e.changes.filter((c) => c.field === 'leadgen').length : 0), 0);
    if (leads) meta.processWebhook(data).catch((err) => console.error('Lead Ads: ' + err.message));
  } catch (err) {
    console.error('Lead Ads: ' + err.message);
  }

  return {
    ok: true,
    status: 200,
    body: { received: true, mode: webhookMode(), signed: sig === true, object: info.objectType, mensajes: ingeridos.length, leads }
  };
}

/** Resumen para la pantalla de Ajustes. */
function webhookInfo() {
  const s = publicSettings();
  const rows = db.prepare('SELECT * FROM webhook_events ORDER BY id DESC LIMIT 10').all();
  const total = Number(db.prepare('SELECT COUNT(*) AS n FROM webhook_events').get().n);
  const lastVerify = db.prepare("SELECT received_at FROM webhook_events WHERE kind = 'verify' AND signature_ok = 1 ORDER BY id DESC LIMIT 1").get();
  return {
    mode: s.dry_run ? 'simulacion' : 'real',
    url: WEBHOOK_PATH,
    verifyToken: s.meta_verify_token || '',
    appId: s.meta_app_id || '',
    firmaActiva: Boolean(s.meta_app_secret),
    verificadoAt: (lastVerify && lastVerify.received_at) || '',
    total,
    events: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      object: r.object_type,
      summary: r.summary,
      signatureOk: Boolean(r.signature_ok),
      simulado: Boolean(r.simulado),
      at: r.received_at,
      ip: r.remote_ip,
      // Cuerpo recibido (recortado): sirve para diagnosticar por qué un evento no produjo conversación.
      payload: String(r.payload || '').slice(0, 1500)
    }))
  };
}

/** Prueba local: valida token, secreto y firma sin depender de Meta. */
function webhookSelfTest() {
  const s = publicSettings();
  const checks = [];
  checks.push({
    name: 'Verify token',
    ok: Boolean(s.meta_verify_token),
    detail: s.meta_verify_token ? 'Configurado' : 'Pégalo en el bloque Webhooks'
  });
  checks.push({
    name: 'App secret (firma HMAC)',
    ok: Boolean(s.meta_app_secret),
    detail: s.meta_app_secret ? 'Configurado' : 'Sin el App Secret no se puede validar la firma'
  });

  let firmaOk = false;
  if (s.meta_app_secret) {
    const body = JSON.stringify({ object: 'page', entry: [{ messaging: [{ sender: { id: 'test' }, message: { text: 'ping' } }] }] });
    firmaOk = signatureValid(body, hmacOf(body, s.meta_app_secret)) === true;
  }
  checks.push({
    name: 'Firma de prueba',
    ok: firmaOk,
    detail: firmaOk ? 'El servidor valida la firma correctamente' : 'Configura el App Secret para validarla'
  });
  checks.push({
    name: 'Modo de operación',
    ok: true,
    detail: s.dry_run ? 'Simulación: los eventos se guardan marcados como simulados' : 'Real: los eventos se procesan en vivo'
  });

  return {
    mode: s.dry_run ? 'simulacion' : 'real',
    ok: checks.every((c) => c.ok),
    checks,
    url: WEBHOOK_PATH,
    verifyToken: s.meta_verify_token || ''
  };
}

function clearWebhookEvents() {
  db.exec('DELETE FROM webhook_events');
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Modo de operación: simulación (datos de ejemplo) / real (limpio)    */
/* ------------------------------------------------------------------ */

// Secciones de app_state que nacen de los datos de ejemplo. Al pasar a modo
// real se vacían para que no queden oportunidades, chats ni equipo de demo.
const DEMO_STATE_KEYS = [
  'pipelineData', 'dashboardData', 'chatsData', 'inboxData', 'automationsData',
  'analyticsData', 'teamData', 'memberProfiles', 'audienceData', 'citySales',
  'globalSearch', 'integrationsData', 'catalog', 'chatThreads'
];

function setOperationMode(payload) {
  const p = payload || {};
  const mode = String(p.mode || '').trim();
  if (mode !== 'real' && mode !== 'simulacion') throw new Error('Modo no válido');
  const real = mode === 'real';

  putSetting('dry_run', real ? 'false' : 'true');

  let purged = 0;
  if (real) {
    const del = db.prepare('DELETE FROM app_state WHERE key = ?');
    for (const key of DEMO_STATE_KEYS) purged += del.run(key).changes;
  }

  return { ok: true, mode, purged, settings: publicSettings() };
}

/* ------------------------------------------------------------------ */
/* Agente de IA (OpenAI, DeepSeek, Anthropic)                          */
/* ------------------------------------------------------------------ */

const AI_TOOLS = [
  {
    name: 'resumen_negocio',
    description: 'Resumen real del CRM: clientes en cartera, cotizaciones, pipeline y avance de metas.',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'listar_cotizaciones',
    description: 'Lista las cotizaciones con cliente, estado y total.',
    parameters: {
      type: 'object',
      properties: {
        estado: { type: 'string', description: 'borrador o enviada' },
        cuenta: { type: 'string' },
        limite: { type: 'number', description: 'Por defecto 20' }
      }
    }
  },
  {
    name: 'listar_cuentas',
    description: 'Lista las cuentas (clientes) con industria, ciudad, estado y salud.',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Busca por nombre, industria o ciudad' },
        limite: { type: 'number', description: 'Por defecto 30' }
      }
    }
  },
  {
    name: 'analisis_ventas',
    description: 'Analiza las ventas agrupadas por estado (zona) o por mes.',
    parameters: {
      type: 'object',
      properties: { agrupar_por: { type: 'string', enum: ['estado', 'mes'] } }
    }
  },
  {
    name: 'enviar_audio',
    description: 'Genera un audio con la voz del asistente (Qwen TTS) y lo deja en el chat para escucharlo. ' +
      'Úsalo cuando el usuario pida "mándame un audio", "dime esto en voz" o similar.',
    parameters: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'Lo que debe decir el audio (máx. 1200 caracteres)' },
        voz: { type: 'string', description: 'Nombre de la voz; si se omite se usa la configurada' }
      },
      required: ['texto']
    }
  },
  {
    name: 'enviar_correo',
    description: 'Envía un correo real desde el Gmail configurado, también en modo simulación (el entorno de datos no bloquea el envío). ' +
      'Úsalo cuando el usuario pida mandar un correo a alguien.',
    parameters: {
      type: 'object',
      properties: {
        para: { type: 'string', description: 'Correo del destinatario' },
        cc: { type: 'string', description: 'Copia (opcional)' },
        asunto: { type: 'string' },
        cuerpo: { type: 'string', description: 'Mensaje en texto plano' },
        contacto: { type: 'string', description: 'Nombre de la persona' },
        cuenta: { type: 'string', description: 'Cuenta o empresa' }
      },
      required: ['para', 'asunto', 'cuerpo']
    }
  },
  {
    name: 'crear_borrador_correo',
    description: 'Crea un borrador de correo en la Bandeja IA (no lo envía).',
    parameters: {
      type: 'object',
      properties: {
        para: { type: 'string', description: 'Correo del destinatario' },
        contacto: { type: 'string', description: 'Nombre del destinatario' },
        asunto: { type: 'string' },
        cuerpo: { type: 'string' }
      },
      required: ['para', 'asunto', 'cuerpo']
    }
  },
  {
    name: 'enviar_whatsapp',
    description: 'Envía un mensaje de texto por WhatsApp Cloud API al número indicado (con código de país).',
    parameters: {
      type: 'object',
      properties: {
        telefono: { type: 'string', description: 'Número con código de país, por ejemplo 15125550161' },
        mensaje: { type: 'string' }
      },
      required: ['telefono', 'mensaje']
    }
  },
  {
    name: 'enviar_whatsapp_audio',
    description: 'Envía una nota de voz por WhatsApp Cloud API usando un enlace público al audio (mp3/ogg).',
    parameters: {
      type: 'object',
      properties: {
        telefono: { type: 'string' },
        audio_url: { type: 'string', description: 'URL pública del archivo de audio' }
      },
      required: ['telefono', 'audio_url']
    }
  },

  /* --------------------------- Pipeline --------------------------- */
  {
    name: 'listar_pipeline',
    description: 'Lista las oportunidades del pipeline (etapa, valor, probabilidad y total ponderado).',
    parameters: {
      type: 'object',
      properties: {
        etapa: { type: 'string', description: 'calificacion, descubrimiento, propuesta o negociacion' },
        cuenta: { type: 'string', description: 'Filtra por nombre de cuenta' },
        owner: { type: 'string', description: 'Filtra por ejecutivo' },
        limite: { type: 'number', description: 'Máximo de oportunidades (por defecto 20)' }
      }
    }
  },
  {
    name: 'crear_oportunidad',
    description: 'Crea una oportunidad en el pipeline. La etapa por defecto es calificacion.',
    parameters: {
      type: 'object',
      properties: {
        cuenta: { type: 'string' },
        valor: { type: 'number' },
        etapa: { type: 'string', description: 'calificacion, descubrimiento, propuesta o negociacion' },
        flujo: { type: 'string', description: 'B2B Ciclo Largo o Alto Volumen' },
        contacto: { type: 'string' },
        account_id: { type: 'string', description: 'Id de la cuenta (CTE-...) si ya existe' },
        siguiente_accion: { type: 'string' },
        cierre_estimado: { type: 'string', description: 'Fecha YYYY-MM-DD' },
        probabilidad: { type: 'number', description: '0 a 100; si se omite se usa la de la etapa' }
      },
      required: ['cuenta', 'valor']
    }
  },
  {
    name: 'mover_oportunidad',
    description: 'Mueve una oportunidad a otra etapa del pipeline.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id de la oportunidad (OPP-...)' },
        etapa: { type: 'string', description: 'calificacion, descubrimiento, propuesta o negociacion' }
      },
      required: ['id', 'etapa']
    }
  },
  {
    name: 'actualizar_oportunidad',
    description: 'Actualiza valor, probabilidad, siguiente acción u otros campos de una oportunidad.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        cuenta: { type: 'string' },
        contacto: { type: 'string' },
        valor: { type: 'number' },
        probabilidad: { type: 'number' },
        siguiente_accion: { type: 'string' },
        owner: { type: 'string' },
        flujo: { type: 'string' },
        cierre_estimado: { type: 'string' }
      },
      required: ['id']
    }
  },
  {
    name: 'eliminar_oportunidad',
    description: 'Quita una oportunidad del tablero (cierre perdido o registro duplicado).',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },

  /* -------------------------- Cuentas 360° ------------------------ */
  {
    name: 'ver_cuenta',
    description: 'Ficha 360° de una cuenta: datos, cotizaciones y pedidos relacionados.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id de la cuenta (CTE-...)' },
        nombre: { type: 'string', description: 'Nombre exacto o parcial de la cuenta' }
      }
    }
  },
  {
    name: 'crear_cuenta',
    description: 'Crea una cuenta (cliente) nueva.',
    parameters: {
      type: 'object',
      properties: {
        nombre: { type: 'string' },
        industria: { type: 'string' },
        tamano: { type: 'string' },
        direccion: { type: 'string' },
        ciudad: { type: 'string' },
        estado: { type: 'string', description: 'Código de estado de EE. UU. (TX, FL...)' },
        zip: { type: 'string' },
        contacto: { type: 'string' },
        telefono: { type: 'string' },
        salud: { type: 'number', description: '0 a 100' },
        riesgo: { type: 'string', description: 'Bajo, Medio o Alto' },
        owner: { type: 'string' }
      },
      required: ['nombre']
    }
  },
  {
    name: 'actualizar_cuenta',
    description: 'Actualiza los datos de una cuenta existente.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        nombre: { type: 'string' },
        industria: { type: 'string' },
        tamano: { type: 'string' },
        direccion: { type: 'string' },
        ciudad: { type: 'string' },
        estado: { type: 'string' },
        zip: { type: 'string' },
        contacto: { type: 'string' },
        telefono: { type: 'string' },
        salud: { type: 'number' },
        arr: { type: 'number' },
        riesgo: { type: 'string' },
        owner: { type: 'string' }
      },
      required: ['id']
    }
  },

  /* -------------------------- Cotizaciones ------------------------ */
  {
    name: 'crear_cotizacion',
    description: 'Crea una cotización en borrador para una cuenta.',
    parameters: {
      type: 'object',
      properties: {
        cuenta: { type: 'string' },
        account_id: { type: 'string' },
        firmante: { type: 'string' },
        descuento: { type: 'number', description: 'Porcentaje 0-100' },
        envio: { type: 'number' },
        moneda: { type: 'string', description: 'USD por defecto' }
      }
    }
  },
  {
    name: 'agregar_concepto_cotizacion',
    description: 'Agrega una línea a la cotización desde un pedido o con concepto y precio libres.',
    parameters: {
      type: 'object',
      properties: {
        cotizacion_id: { type: 'string' },
        pedido_id: { type: 'string', description: 'Pedido que se convierte en línea' },
        concepto: { type: 'string' },
        detalle: { type: 'string' },
        cantidad: { type: 'number' },
        precio: { type: 'number' },
        unidad: { type: 'string' }
      },
      required: ['cotizacion_id']
    }
  },
  {
    name: 'actualizar_cotizacion',
    description: 'Cambia descuento, envío, moneda, validez o firmante de una cotización.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        descuento: { type: 'number' },
        envio: { type: 'number' },
        moneda: { type: 'string' },
        validez: { type: 'string', description: 'Fecha YYYY-MM-DD' },
        firmante: { type: 'string' },
        cuenta: { type: 'string' }
      },
      required: ['id']
    }
  },
  {
    name: 'enviar_cotizacion',
    description: 'Envía la cotización por correo al cliente y la marca como enviada. Pide confirmación al usuario antes de usarla.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        email: { type: 'string', description: 'Correo del cliente; si se omite se usa el guardado en la cotización o en la cuenta' },
        mensaje: { type: 'string', description: 'Nota breve que se agrega al correo' }
      },
      required: ['id']
    }
  },
  {
    name: 'estado_cotizacion',
    description: 'Regresa una cotización a borrador o la envía por correo (estado enviada).',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        estado: { type: 'string', enum: ['borrador', 'enviada'] },
        email: { type: 'string' }
      },
      required: ['id', 'estado']
    }
  },
  {
    name: 'eliminar_cotizacion',
    description: 'Borra una cotización y sus conceptos. Solo si el usuario lo pide de forma explícita.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },

  /* --------------------------- Bandeja IA ------------------------- */
  {
    name: 'listar_bandeja',
    description: 'Lista los correos de la Bandeja IA con estado y asunto.',
    parameters: {
      type: 'object',
      properties: {
        estado: { type: 'string', description: 'borrador, aprobado, enviado, simulado o error' },
        limite: { type: 'number' }
      }
    }
  },
  {
    name: 'actualizar_borrador',
    description: 'Edita un correo de la Bandeja IA que todavía no se ha enviado.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        para: { type: 'string' },
        contacto: { type: 'string' },
        asunto: { type: 'string' },
        cuerpo: { type: 'string' }
      },
      required: ['id']
    }
  },
  {
    name: 'enviar_borrador',
    description: 'Envía un borrador de la Bandeja IA por correo real (sale aunque el CRM esté en modo simulación).',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },
  {
    name: 'descartar_borrador',
    description: 'Descarta un correo de la Bandeja IA.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },

  /* ------------------------- Conversaciones ----------------------- */
  {
    name: 'listar_conversaciones',
    description: 'Lista las conversaciones (WhatsApp, Instagram, Messenger) con último mensaje y estado.',
    parameters: {
      type: 'object',
      properties: {
        canal: { type: 'string', description: 'whatsapp, instagram o messenger' },
        estado: { type: 'string', description: 'abierto, pendiente o cerrado' },
        limite: { type: 'number' }
      }
    }
  },
  {
    name: 'leer_conversacion',
    description: 'Lee los mensajes de una conversación.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id de la conversación (CNV-...)' },
        limite: { type: 'number', description: 'Últimos N mensajes (por defecto 20)' }
      },
      required: ['id']
    }
  },
  {
    name: 'responder_conversacion',
    description: 'Envía una respuesta dentro de una conversación. En modo real por WhatsApp sale al cliente; en simulación queda registrada como simulada.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        texto: { type: 'string' }
      },
      required: ['id', 'texto']
    }
  },
  {
    name: 'actualizar_conversacion',
    description: 'Cambia el estado, el responsable o la cuenta vinculada de una conversación.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        estado: { type: 'string', description: 'abierto, pendiente o cerrado' },
        asignado: { type: 'string' },
        account_id: { type: 'string' }
      },
      required: ['id']
    }
  },

  /* ------------------------ Automatizaciones ---------------------- */
  {
    name: 'listar_automatizaciones',
    description: 'Lista las secuencias de automatización con su estado y métricas.',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'crear_automatizacion',
    description: 'Crea una secuencia de automatización (disparador, condición y acción).',
    parameters: {
      type: 'object',
      properties: {
        nombre: { type: 'string' },
        flujo: { type: 'string', description: 'B2B Ciclo Largo o Alto Volumen' },
        disparador: { type: 'string' },
        condicion: { type: 'string' },
        accion: { type: 'string' },
        activa: { type: 'boolean' }
      },
      required: ['nombre']
    }
  },
  {
    name: 'activar_automatizacion',
    description: 'Activa o pausa una automatización.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        activa: { type: 'boolean' }
      },
      required: ['id', 'activa']
    }
  },
  {
    name: 'eliminar_automatizacion',
    description: 'Elimina una automatización.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },

  /* --------------------------- Ventas y alcances --------------------- */
  {
    name: 'listar_equipo',
    description: 'Lista al equipo con meta, logrado y porcentaje de avance.',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'ajustar_meta',
    description: 'Cambia la meta de ventas de una persona del equipo.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        nombre: { type: 'string', description: 'Si no hay id, se busca por nombre' },
        meta: { type: 'number' }
      },
      required: ['meta']
    }
  }
];

/* Herramientas que solo leen: si el agente usa otra, la interfaz recarga datos. */
const AI_READONLY_TOOLS = new Set([
  'resumen_negocio', 'listar_pedidos', 'listar_cotizaciones', 'listar_cuentas', 'analisis_ventas',
  'listar_pipeline', 'ver_cuenta', 'listar_envios', 'listar_productos', 'listar_bandeja',
  'listar_conversaciones', 'leer_conversacion', 'listar_automatizaciones', 'listar_equipo'
]);

const AI_SYSTEM = [
  'Eres el agente de Fundaserinco CRM (empresa colombiana de soluciones integrales de ingeniería y tecnología: energía, telecomunicaciones, seguridad electrónica, instalaciones y software).',
  'Respondes en español, breve y directo, con datos del CRM.',
  'Puedes administrar todo el CRM con herramientas: pipeline (oportunidades), cartera de clientes y su asignación a los comerciales, cuentas 360°, cotizaciones, Bandeja IA (correos), conversaciones de WhatsApp/Instagram/Messenger, automatizaciones y metas del equipo.',
  'Reglas:',
  '1) Nunca inventes datos: si falta información, usa una herramienta o dilo. Antes de modificar algo, busca el registro real (por id o nombre) con una herramienta de lectura.',
  '2) Antes de enviar un WhatsApp, responder una conversación o marcar un correo como enviado, confirma el destinatario y el texto, salvo que el usuario ya lo haya pedido de forma explícita.',
  '3) Los borradores de correo no se envían solos; avísalo. Para enviar un correo de verdad usa enviar_correo.',
  '4) Eliminar oportunidades, cuentas o automatizaciones solo si el usuario lo pide de forma explícita.',
  '5) El modo simulación afecta a los datos de trabajo y a los mensajes de Meta, pero los correos sí salen de verdad por Gmail en los dos modos: avisa al usuario antes de enviar si el destinatario parece de prueba.',
  '6) Para asignar clientes a un comercial usa la herramienta de cartera y confirma al final qué clientes quedaron con cada asesor.',
  '7) Si una herramienta devuelve error (por ejemplo WhatsApp sin configurar), explica qué falta y cómo resolverlo.',
  '8) Al terminar, resume en 1-3 líneas qué hiciste, en qué módulo quedó el cambio y qué datos usaste.',
  '9) Si la orden llega por WhatsApp, contesta en texto plano y muy breve (máximo 6 líneas), sin tablas ni markdown.',
  '10) Los audios que llegan se transcriben solos y el texto aparece en la conversación: si la transcripción falla, pide que lo repitan por escrito.',
  '11) Si el usuario pide un audio ("mándame un audio", "dime esto en voz"), usa enviar_audio con el texto exacto que debe decirse; el audio queda en el chat.',
  '12) El CRM tiene dos entornos de datos separados: REAL (clientes y ventas de verdad) y SIMULACIÓN (datos de prueba). Trabaja solo con el entorno que se te indique y nunca mezcles registros de uno con el otro; si no se indicó el entorno, pregunta antes de llamar cualquier herramienta.'
].join(' ');

function readStateSection(key) {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch (err) { return null; }
}

function writeStateSection(key, value) {
  db.prepare(`INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(key, JSON.stringify(value), nowIso());
}

function aiKeysSet(s) {
  const out = {};
  for (const key of Object.keys(ai.PROVIDERS)) out[key] = Boolean(s[ai.PROVIDERS[key].keySetting]);
  return out;
}

/** Servidor de Qwen guardado en Ajustes (vacío = se deduce de la clave). */
function aiBaseUrl(s) {
  const raw = s || rawSettings();
  return String(raw.qwen_base_url || '').trim();
}

/** Reparto por tarea: qué proveedor atiende cada tipo de trabajo. */
function aiRoutes(s) {
  const raw = s || rawSettings();
  let saved = {};
  try { saved = JSON.parse(raw.ai_routes || '{}') || {}; } catch (err) { saved = {}; }
  const base = ai.PROVIDERS[raw.ai_provider] ? String(raw.ai_provider) : 'deepseek';
  const out = {};
  for (const task of ai.TASKS) {
    const elegido = saved[task.id];
    out[task.id] = ai.PROVIDERS[elegido] ? elegido : base;
  }
  return out;
}

/** Modelos por proveedor: { proveedor: { fast, smart } } (vacío = automático). */
function aiModelOverrides(s) {
  const raw = s || rawSettings();
  let saved = {};
  try { saved = JSON.parse(raw.ai_models || '{}') || {}; } catch (err) { saved = {}; }
  const out = {};
  for (const key of Object.keys(ai.PROVIDERS)) {
    const m = saved[key] || {};
    out[key] = { fast: String(m.fast || ''), smart: String(m.smart || '') };
  }
  return out;
}

function aiConfigRaw() {
  const s = rawSettings();
  const routes = aiRoutes(s);
  const provider = routes.default;
  const info = ai.providerInfo(provider);
  const models = aiModelOverrides(s);
  return {
    provider,
    info,
    routes,
    apiKey: String(s[info.keySetting] || ''),
    keysSet: aiKeysSet(s),
    models
  };
}

/** Vista parcial de una clave: sk-…f347fd */
function maskKey(value) {
  const s = String(value || '');
  if (!s) return '';
  if (s.length <= 12) return '••••' + s.slice(-2);
  return s.slice(0, 3) + '…' + s.slice(-4);
}

function aiConfig() {
  const s = rawSettings();
  const cfg = aiConfigRaw();
  const keysMasked = {};
  const keysUpdated = {};
  const keysSet = {};
  for (const key of Object.keys(ai.PROVIDERS)) {
    const info = ai.PROVIDERS[key];
    keysSet[key] = Boolean(s[info.keySetting]);
    keysMasked[key] = maskKey(s[info.keySetting]);
    keysUpdated[key] = String(s['ai_key_updated_' + key] || '');
  }
  const routes = cfg.routes;
  const voz = voiceSettings();
  const porTarea = {};
  const capacesAudio = ['qwen', 'openai'];
  for (const task of ai.TASKS) {
    const prov = routes[task.id];
    let modelo;
    let efectivo = prov;
    if (task.id === 'audio') {
      // Qwen escucha siempre primero; si no tiene clave, el de la ruta.
      efectivo = audioProviders()[0] || (capacesAudio.indexOf(prov) >= 0 ? prov : 'qwen');
      modelo = efectivo === 'qwen' ? voz.asrModel : efectivo === 'openai' ? 'whisper-1' : 'sin transcripción';
    } else {
      modelo = ai.modelFor(prov, task.id === 'fast' ? 'fast' : 'smart', cfg.models[prov]);
    }
    porTarea[task.id] = { provider: efectivo, model: modelo };
  }
  const providerModels = {};
  for (const key of Object.keys(ai.PROVIDERS)) {
    providerModels[key] = {
      fast: ai.modelFor(key, 'fast', cfg.models[key]),
      smart: ai.modelFor(key, 'smart', cfg.models[key])
    };
  }
  return {
    provider: cfg.provider,
    label: cfg.info.label,
    hasKey: Boolean(cfg.apiKey),
    keysSet,
    keysMasked,
    keysUpdated,
    routes,
    tareas: porTarea,
    tasks: ai.TASKS,
    providerModels,
    voz,
    baseUrl: ai.qwenBase(String(s.ai_key_qwen || ''), aiBaseUrl(s)),
    baseUrlSaved: aiBaseUrl(s),
    models: {
      fast: ai.modelFor(cfg.provider, 'fast', cfg.models[cfg.provider]),
      smart: ai.modelFor(cfg.provider, 'smart', cfg.models[cfg.provider])
    },
    modelsCustom: cfg.models,
    note: cfg.info.note,
    providers: ai.providerList().map((p) => Object.assign({}, p, {
      hasKey: keysSet[p.key],
      masked: keysMasked[p.key],
      updated: keysUpdated[p.key]
    })),
    tools: AI_TOOLS.map((t) => t.name)
  };
}

/**
 * Guarda la configuración de IA desde su propia tarjeta: claves por
 * proveedor, reparto por tarea y modelos opcionales.
 */
function aiSaveConfig(payload) {
  const p = payload || {};
  const settings = rawSettings();
  const actual = aiRoutes(settings);
  const provider = ai.PROVIDERS[p.provider]
    ? String(p.provider)
    : actual.default;
  const slot = ai.providerInfo(provider).keySetting;
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const del = db.prepare('DELETE FROM settings WHERE key = ?');

  let accion = 'sin cambios';
  const guardadas = [];
  const clear = p.clearKey === true || String(p.clearKey) === 'true';
  if (clear) {
    del.run(slot);
    del.run('ai_key_updated_' + provider);
    accion = 'clave eliminada';
  } else if (p.keys && typeof p.keys === 'object') {
    // Varias claves a la vez: una ranura por proveedor.
    for (const key of Object.keys(ai.PROVIDERS)) {
      const info = ai.PROVIDERS[key];
      const nueva = text(p.keys[key] === undefined || p.keys[key] === null ? '' : p.keys[key], 300);
      if (!nueva) continue;
      upsert.run(info.keySetting, nueva);
      upsert.run('ai_key_updated_' + key, nowIso());
      guardadas.push(info.label);
    }
    if (guardadas.length) {
      accion = guardadas.length === 1 ? 'clave guardada' : guardadas.length + ' claves guardadas';
    }
  } else if (p.apiKey !== undefined && String(p.apiKey).trim()) {
    upsert.run(slot, text(p.apiKey, 300));
    upsert.run('ai_key_updated_' + provider, nowIso());
    accion = 'clave guardada';
  }

  // Reparto por tarea: solo se aceptan proveedores conocidos.
  const routes = Object.assign({}, actual);
  if (p.routes && typeof p.routes === 'object') {
    for (const task of ai.TASKS) {
      const elegido = String(p.routes[task.id] || '');
      if (ai.PROVIDERS[elegido]) routes[task.id] = elegido;
    }
  }
  if (p.provider && !p.routes && !clear) routes.default = provider;
  upsert.run('ai_routes', JSON.stringify(routes));
  upsert.run('ai_provider', routes.default);

  // Modelos por proveedor (opcional): { deepseek: { fast, smart } }
  const overrides = aiModelOverrides(settings);
  if (p.models && typeof p.models === 'object') {
    for (const key of Object.keys(ai.PROVIDERS)) {
      if (!p.models[key]) continue;
      overrides[key] = {
        fast: text(p.models[key].fast, 80),
        smart: text(p.models[key].smart, 80)
      };
    }
  } else if (p.modelFast !== undefined || p.modelSmart !== undefined) {
    overrides[provider] = {
      fast: p.modelFast === undefined ? overrides[provider].fast : text(p.modelFast, 80),
      smart: p.modelSmart === undefined ? overrides[provider].smart : text(p.modelSmart, 80)
    };
  }
  upsert.run('ai_models', JSON.stringify(overrides));

  // Voz de Qwen (ASR/TTS): host, voz y modelos.
  if (p.baseUrl !== undefined) {
    const base = text(p.baseUrl, 200);
    if (base) upsert.run('qwen_base_url', base);
    else del.run('qwen_base_url');
  }
  if (p.voice && typeof p.voice === 'object') {
    // Clave solo para audio (por ejemplo un plan de pago por uso distinto al
    // del chat). Vacía = se conserva; clearKey la quita.
    const datosVoz = String(p.voice.key === undefined || p.voice.key === null ? '' : p.voice.key).trim();
    if (p.voice.clearKey === true || String(p.voice.clearKey) === 'true') {
      del.run('qwen_voice_key');
      del.run('qwen_voice_key_updated');
    } else if (datosVoz) {
      upsert.run('qwen_voice_key', text(datosVoz, 300));
      upsert.run('qwen_voice_key_updated', nowIso());
    }
    if (p.voice.host !== undefined) upsert.run('qwen_audio_host', text(p.voice.host, 120));
    if (p.voice.voice !== undefined) upsert.run('qwen_voice', text(p.voice.voice, 60));
    if (p.voice.asrModel !== undefined) upsert.run('qwen_asr_model', text(p.voice.asrModel, 80));
    if (p.voice.ttsModel !== undefined) upsert.run('qwen_tts_model', text(p.voice.ttsModel, 80));
  }

  return Object.assign({ ok: true, accion, provider, savedKeys: guardadas }, aiConfig());
}

/** Sube un archivo a los servidores de Meta y devuelve su media id. */
async function subirMediaWhatsApp(buffer, nombre, mime) {
  const s = publicSettings();
  const phoneId = waPhoneId(s);
  const token = String(s.wa_token || '');
  if (!phoneId || !token) {
    return { ok: false, error: 'WhatsApp no está configurado: faltan el Phone Number ID y el Access Token.' };
  }
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mime || 'application/pdf');
  form.append('file', new Blob([buffer], { type: mime || 'application/pdf' }), nombre || 'documento.pdf');
  let res;
  try {
    res = await fetch('https://graph.facebook.com/v20.0/' + encodeURIComponent(phoneId) + '/media', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: form,
      signal: AbortSignal.timeout(60000)
    });
  } catch (err) {
    return { ok: false, error: 'No se pudo subir el archivo a WhatsApp: ' + String((err && err.message) || err) };
  }
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (err) { data = null; }
  if (!res.ok || !data || !data.id) {
    const detalle = (data && data.error && data.error.message) || raw.slice(0, 200);
    return { ok: false, status: res.status, error: 'WhatsApp rechazó el archivo: ' + detalle };
  }
  return { ok: true, id: String(data.id) };
}

/** Nombre público del contacto en Messenger/Instagram (mejor esfuerzo, sin bloquear). */
function refrescarPerfilDirecto(canal, externoId) {
  const s = rawSettings();
  const token = canal === 'instagram' ? String(s.ig_token || '') : String(s.meta_page_token || '');
  if (!token || !externoId) return;
  const url = 'https://graph.facebook.com/v20.0/' + encodeURIComponent(externoId) +
    '?fields=name,username&access_token=' + encodeURIComponent(token);
  fetch(url, { signal: AbortSignal.timeout(8000) })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const nombre = String((data && (data.name || data.username)) || '').trim();
      if (!nombre) return;
      const chats = chatsState();
      const thread = findChatThread(chats.threads, canal, { externoId });
      if (!thread) return;
      thread.participante = nombre.slice(0, 120);
      thread.contacto = thread.participante;
      const slot = chats.chatThreads[thread.id];
      if (slot) {
        slot.thread = slot.thread || {};
        slot.thread.participante = thread.participante;
        slot.thread.contacto = thread.participante;
      }
      chatsPersist(chats.data, chats.threads, chats.chatThreads);
    })
    .catch(() => {});
}

/** Envía texto por Messenger usando el Page Access Token. */
async function enviarMessenger(args) {
  const s = rawSettings();
  const token = String(s.meta_page_token || '');
  if (!token) {
    return { ok: false, error: 'Messenger no está configurado. Carga el Page Access Token en Ajustes → Mensajería Meta.' };
  }
  const id = String((args && (args.id || args.destino)) || '').trim();
  const mensaje = String((args && args.mensaje) || '');
  if (!id) return { ok: false, error: 'Falta el identificador de la persona en Messenger (PSID).' };
  if (!mensaje.trim()) return { ok: false, error: 'Falta el mensaje.' };

  let res;
  try {
    res = await fetch('https://graph.facebook.com/v20.0/me/messages?access_token=' + encodeURIComponent(token), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id },
        messaging_type: 'RESPONSE',
        message: { text: mensaje.slice(0, 2000) }
      }),
      signal: AbortSignal.timeout(30000)
    });
  } catch (err) {
    return { ok: false, error: 'No se pudo conectar con Messenger: ' + String((err && err.message) || err) };
  }
  return respuestaEnvioDirecto(res, 'Messenger');
}

/** Envía texto por Instagram DM usando el token de la cuenta profesional. */
async function enviarInstagram(args) {
  const s = rawSettings();
  const cuenta = String(s.ig_account_id || '');
  const token = String(s.ig_token || '');
  if (!token || !cuenta) {
    return { ok: false, error: 'Instagram no está configurado. Carga el Account ID y el Access Token en Ajustes → Mensajería Meta.' };
  }
  const id = String((args && (args.id || args.destino)) || '').trim();
  const mensaje = String((args && args.mensaje) || '');
  if (!id) return { ok: false, error: 'Falta el identificador de la persona en Instagram (IGSID).' };
  if (!mensaje.trim()) return { ok: false, error: 'Falta el mensaje.' };

  let res;
  try {
    res = await fetch('https://graph.facebook.com/v20.0/' + encodeURIComponent(cuenta) + '/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ recipient: { id }, message: { text: mensaje.slice(0, 1000) } }),
      signal: AbortSignal.timeout(30000)
    });
  } catch (err) {
    return { ok: false, error: 'No se pudo conectar con Instagram: ' + String((err && err.message) || err) };
  }
  return respuestaEnvioDirecto(res, 'Instagram');
}

/** Interpreta la respuesta de la Graph API de Messenger/Instagram. */
async function respuestaEnvioDirecto(res, etiqueta) {
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (err) { data = null; }
  if (!res.ok) {
    const error = (data && data.error) || {};
    const fueraDeVentana = error.code === 10 || error.error_subcode === 2018278;
    return {
      ok: false,
      status: res.status,
      code: error.code,
      error: etiqueta + ' rechazó el envío: ' + (error.message || raw.slice(0, 200)) +
        (fueraDeVentana ? ' Fuera de la ventana de 24 h: Meta solo deja responder con una plantilla aprobada.' : '')
    };
  }
  return {
    ok: true,
    canal: etiqueta.toLowerCase(),
    mensaje_id: String((data && (data.message_id || (data.messages && data.messages[0] && data.messages[0].id))) || '')
  };
}

/** Entrega un mensaje del chat por el canal del hilo (WhatsApp, Messenger o Instagram). */
async function deliverChatMessage(payload) {
  const s = publicSettings();
  const canal = normKey(payload && payload.canal);
  const destino = String((payload && payload.destino) || '').replace(/^(psid|igsid|wa):/i, '');
  const texto = String((payload && payload.texto) || '');

  if (s.dry_run) {
    return { ok: true, simulado: true, canal, mensaje_id: '', nota: 'Modo simulación: el mensaje no salió de Meta.' };
  }
  if (!texto.trim()) {
    return { ok: true, simulado: true, canal, mensaje_id: '', nota: 'Solo adjunto: no se envió texto a Meta.' };
  }
  if (!destino) {
    return { ok: false, canal, error: 'La conversación no tiene identificador de contacto para ' + (canal || 'ese canal') + '.' };
  }
  if (canal === 'whatsapp') {
    const envio = await enviarWhatsApp({ telefono: destino, mensaje: texto });
    return Object.assign({ canal }, envio);
  }
  if (canal === 'messenger') {
    const envio = await enviarMessenger({ id: destino, mensaje: texto });
    return Object.assign({ canal }, envio);
  }
  if (canal === 'instagram') {
    const envio = await enviarInstagram({ id: destino, mensaje: texto });
    return Object.assign({ canal }, envio);
  }
  return { ok: false, canal, error: 'Canal no soportado: ' + (canal || 'sin canal') };
}

/** Estado de cada canal para la pantalla de Conversaciones. */
function chatsWebhookInfo() {
  const s = rawSettings();
  const messengerOk = Boolean(s.meta_page_token && s.meta_page_id);
  const instagramOk = Boolean(s.ig_token && s.ig_account_id);
  const whatsappOk = Boolean(s.wa_token && s.wa_phone_id);
  return {
    url: WEBHOOK_PATH,
    verifyToken: s.meta_verify_token || '',
    firmaActiva: Boolean(s.meta_app_secret),
    appId: s.meta_app_id || '',
    mode: webhookMode(),
    canales: [
      { key: 'messenger', label: 'Messenger', conectado: messengerOk, token: messengerOk, cuenta: s.meta_page_id || '' },
      { key: 'instagram', label: 'Instagram', conectado: instagramOk, token: instagramOk, cuenta: s.ig_account_id || '' },
      { key: 'whatsapp', label: 'WhatsApp', conectado: whatsappOk, token: whatsappOk, cuenta: waPhoneId(s) }
    ]
  };
}

/* ------------------------------------------------------------------ */
/* Prueba REAL de la conexión con Meta (Graph API)                     */
/* Consulta a Meta con las credenciales guardadas: no simula nada.     */
/* ------------------------------------------------------------------ */

const META_GRAPH = 'https://graph.facebook.com/v21.0';

/** Traduce los códigos de error de Meta a algo que se pueda corregir. */
function metaErrorText(e, status) {
  const code = Number(e && e.code) || 0;
  const sub = Number(e && e.error_subcode) || 0;
  const base = (e && e.message) || ('HTTP ' + status);
  if (code === 190) {
    if (sub === 463) return 'El token expiró. Genera uno nuevo y guárdalo aquí.';
    if (sub === 460) return 'El token fue invalidado (cambio de contraseña o sesión). Genera uno nuevo.';
    if (sub === 467) return 'El token no es válido para esta cuenta: revisa que corresponda a la página/cuenta configurada.';
    return 'Token inválido o expirado. ' + base;
  }
  if (code === 100) return 'Meta rechazó el identificador configurado. ' + base;
  if (code === 10 || code === 200) return 'Al token le faltan permisos para esta consulta. ' + base;
  if (code === 803) return 'Ese objeto no existe en Meta: el ID no corresponde a la cuenta. ' + base;
  if (status === 401 || status === 403) return 'Sin autorización. ' + base;
  return base;
}

async function graphGet(path, token, params) {
  const url = new URL(META_GRAPH + path);
  Object.keys(params || {}).forEach((k) => {
    if (params[k]) url.searchParams.set(k, String(params[k]));
  });
  if (token) url.searchParams.set('access_token', token);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  } catch (err) {
    return { ok: false, error: 'No se pudo llegar a graph.facebook.com: ' + String((err && err.message) || err) };
  }
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
  if (!res.ok) {
    const e = (data && data.error) || {};
    return {
      ok: false,
      status: res.status,
      code: Number(e.code) || 0,
      subcode: Number(e.error_subcode) || 0,
      error: metaErrorText(e, res.status)
    };
  }
  return { ok: true, data: data || {} };
}

function metaCheck(nombre, ok, detalle, aviso) {
  return { nombre, ok: Boolean(ok), detalle: detalle || '', aviso: Boolean(aviso) };
}

function checksOk(checks) {
  const reales = (checks || []).filter((c) => !c.aviso);
  return reales.length > 0 && reales.every((c) => c.ok);
}

/**
 * El Phone Number ID se pega desde Meta con caracteres invisibles (marcas
 * direccionales) que hacen que Graph responda "object does not exist".
 */
function waPhoneId(settings) {
  return String((settings && settings.wa_phone_id) || '').replace(/[^0-9]/g, '');
}

/** Meta devuelve los campos suscritos como { name, version }: me quedo con el nombre. */
function metaFieldNames(fields) {
  return (Array.isArray(fields) ? fields : [])
    .map((f) => (typeof f === 'string' ? f : (f && f.name) || ''))
    .filter(Boolean);
}

/** Errores que solo significan "este token no puede leer eso", no "está roto". */
function metaSinPermisoLectura(r) {
  const code = Number(r && r.code) || 0;
  if (code === 10 || code === 200) return true;
  if (code !== 100) return false;
  const detalle = String((r && r.error) || '');
  return /pages_read_engagement|pages_manage_metadata|Public Content Access|Public Metadata Access/i.test(detalle);
}

/** ¿La app está suscrita a este objeto? Miro el app_id y los campos suscritos. */
function suscripcionDe(data, appId) {
  const lista = (data && Array.isArray(data.data)) ? data.data : [];
  if (!lista.length) return { ok: false, detalle: 'La app no aparece suscrita a esta cuenta.' };
  const propia = appId
    ? lista.find((x) => String(x.app_id || x.id || '') === String(appId))
    : lista.find((x) => (x.subscribed_fields || []).indexOf('messages') !== -1) || lista[0];
  if (!propia) {
    return {
      ok: false,
      detalle: 'Hay ' + lista.length + ' app(s) suscritas pero ninguna es la del CRM (App ID ' + appId + ').'
    };
  }
  const campos = propia.subscribed_fields || [];
  const mensajes = campos.length ? campos.indexOf('messages') !== -1 : true;
  return {
    ok: mensajes,
    detalle: mensajes
      ? 'Suscrita' + (campos.length ? ': ' + campos.join(', ') : '.')
      : 'Suscrita pero sin el campo “messages”: actívalo en Meta.'
  };
}

/**
 * Prueba real de la conexión: pide a Meta los datos de cada cuenta con las
 * credenciales guardadas y revisa la suscripción del webhook.
 */
async function metaTestConnection(payload) {
  const p = payload || {};
  const s = rawSettings();
  const appId = String(s.meta_app_id || '').trim();
  const appSecret = String(s.meta_app_secret || '').trim();
  const verificador = String(p.origen || '').replace(/\/+$/, '');
  const esperado = /^https?:\/\/[^/]+/i.test(verificador) ? verificador + WEBHOOK_PATH : '';
  const canales = [];

  /* --- WhatsApp Cloud API --- */
  {
    const phoneId = waPhoneId(s);
    const token = String(s.wa_token || '').trim();
    const checks = [];
    if (!phoneId || !token) {
      checks.push(metaCheck('Credenciales', false,
        !phoneId ? 'Falta el Phone Number ID en Ajustes → Mensajería Meta.' : 'Falta el WhatsApp Access Token.'));
    } else {
      const yo = await graphGet('/me', token, { fields: 'id,name' });
      checks.push(metaCheck('Token', yo.ok,
        yo.ok ? 'Válido: ' + (yo.data.name || yo.data.id || 'ok') : yo.error));
      const num = await graphGet('/' + encodeURIComponent(phoneId), token, {
        fields: 'display_phone_number,verified_name,quality_rating,platform_type,code_verification_status'
      });
      if (num.ok) {
        checks.push(metaCheck('Número', true,
          (num.data.display_phone_number || phoneId) +
          ' · ' + (num.data.verified_name || 'sin nombre') +
          (num.data.quality_rating ? ' · calidad ' + num.data.quality_rating : '') +
          (num.data.platform_type ? ' · ' + num.data.platform_type : '')));
      } else {
        checks.push(metaCheck('Número', false, num.error));
      }
      // Salud de la cuenta (WABA): es lo que dice si Meta deja enviar o no.
      const wabaId = String(s.wa_waba_id || '').trim();
      if (wabaId) {
        const waba = await graphGet('/' + encodeURIComponent(wabaId), token, {
          fields: 'id,name,account_review_status,messaging_limit_tier,health_status'
        });
        if (waba.ok) {
          const salud = waba.data.health_status || {};
          const entidades = Array.isArray(salud.entities) ? salud.entities : [];
          const bloqueadas = entidades.filter((e) => e.can_send_message && e.can_send_message !== 'AVAILABLE');
          const errores = bloqueadas.flatMap((e) => (e.errors || []).map((x) =>
            (e.entity_type || '') + ' · ' + (x.error_description || x.error_code)));
          checks.push(metaCheck('Cuenta de WhatsApp', bloqueadas.length === 0,
            bloqueadas.length
              ? 'Meta marca bloqueos: ' + errores.slice(0, 3).join(' | ')
              : 'Sin bloqueos' +
                (waba.data.messaging_limit_tier ? ' · límite ' + waba.data.messaging_limit_tier : '') +
                (waba.data.account_review_status ? ' · revisión ' + waba.data.account_review_status : ''),
            false));
        } else {
          checks.push(metaCheck('Cuenta de WhatsApp', false, waba.error, true));
        }
      }
    }
    canales.push({
      key: 'whatsapp', label: 'WhatsApp', cuenta: phoneId,
      configurado: Boolean(phoneId && token),
      checks,
      ok: checksOk(checks)
    });
  }

  /* --- Messenger (página de Facebook) --- */
  {
    const pageId = String(s.meta_page_id || '').trim();
    const token = String(s.meta_page_token || '').trim();
    const checks = [];
    if (!pageId || !token) {
      checks.push(metaCheck('Credenciales', false,
        !pageId ? 'Falta el Facebook Page ID en Ajustes → Mensajería Meta.' : 'Falta el Page Access Token (Messenger).'));
    } else {
      // El token de página que genera Meta para Messenger solo trae pages_messaging,
      // así que se valida con debug_token (no necesita permisos de lectura de la página).
      if (appId && appSecret) {
        const dbg = await graphGet('/debug_token', appId + '|' + appSecret, { input_token: token });
        const info = (dbg.ok && dbg.data && dbg.data.data) || null;
        if (info) {
          const scopes = Array.isArray(info.scopes) ? info.scopes : [];
          const deLaApp = !info.app_id || String(info.app_id) === String(appId);
          const deLaPagina = !info.profile_id || String(info.profile_id) === String(pageId);
          const vigente = info.is_valid !== false;
          checks.push(metaCheck('Token', vigente && deLaApp && deLaPagina,
            !vigente
              ? 'Meta dice que el token no es válido: genera uno nuevo.'
              : !deLaApp
                ? 'El token pertenece a otra app (App ID ' + info.app_id + ').'
                : !deLaPagina
                  ? 'El token es de otra página (' + info.profile_id + ') y no de ' + pageId + '.'
                  : 'Válido para la página ' + (info.profile_id || pageId) +
                    (scopes.length ? ' · permisos: ' + scopes.join(', ') : '') +
                    (info.expires_at ? '' : ' · no expira')));
        } else {
          checks.push(metaCheck('Token', false, dbg.ok ? 'Meta no devolvió datos del token.' : dbg.error));
        }
      } else {
        checks.push(metaCheck('Token', Boolean(token),
          'Token guardado. Agrega App ID y App Secret para validarlo contra Meta.', true));
      }
      const yo = await graphGet('/me', token, { fields: 'id,name' });
      if (yo.ok) {
        checks.push(metaCheck('Página', true, yo.data.name || yo.data.id || pageId));
      } else if (metaSinPermisoLectura(yo)) {
        checks.push(metaCheck('Página', false,
          'El token no puede leer los datos de la página (falta pages_read_engagement). No afecta a enviar ni recibir mensajes.', true));
      } else {
        checks.push(metaCheck('Página', false, yo.error));
      }
      const subs = await graphGet('/' + encodeURIComponent(pageId) + '/subscribed_apps', token);
      if (subs.ok) {
        const r = suscripcionDe(subs.data, appId);
        checks.push(metaCheck('Webhook de la página', r.ok, r.detalle));
      } else if (metaSinPermisoLectura(subs)) {
        checks.push(metaCheck('Webhook de la página', false,
          'No verificable con este token (falta pages_manage_metadata). Confirma en Meta → Configuración de la API de Messenger que la página tenga campos suscritos.', true));
      } else {
        checks.push(metaCheck('Webhook de la página', false, subs.error));
      }
    }
    canales.push({
      key: 'messenger', label: 'Messenger', cuenta: pageId,
      configurado: Boolean(pageId && token),
      checks,
      ok: checksOk(checks)
    });
  }

  /* --- Instagram profesional --- */
  {
    const igId = String(s.ig_account_id || '').trim();
    const token = String(s.ig_token || '').trim();
    const checks = [];
    if (!igId || !token) {
      checks.push(metaCheck('Credenciales', false,
        !igId ? 'Falta el Instagram Business Account ID.' : 'Falta el Instagram Access Token.'));
    } else {
      // El token de Instagram es el de la página vinculada: se valida con debug_token
      // porque /me?fields=name exige pages_read_engagement, que no hace falta para mensajería.
      if (appId && appSecret) {
        const dbg = await graphGet('/debug_token', appId + '|' + appSecret, { input_token: token });
        const info = (dbg.ok && dbg.data && dbg.data.data) || null;
        if (info) {
          const scopes = Array.isArray(info.scopes) ? info.scopes : [];
          const deLaApp = !info.app_id || String(info.app_id) === String(appId);
          const vigente = info.is_valid !== false;
          const puedeMensajeria = !scopes.length || scopes.indexOf('instagram_manage_messages') !== -1;
          checks.push(metaCheck('Token', vigente && deLaApp && puedeMensajeria,
            !vigente
              ? 'Meta dice que el token no es válido: genera uno nuevo.'
              : !deLaApp
                ? 'El token pertenece a otra app (App ID ' + info.app_id + ').'
                : !puedeMensajeria
                  ? 'Al token le falta el permiso instagram_manage_messages.'
                  : 'Válido para la página ' + (info.profile_id || '—') +
                    (scopes.length ? ' · permisos: ' + scopes.join(', ') : '') +
                    (info.expires_at ? '' : ' · no expira')));
        } else {
          checks.push(metaCheck('Token', false, dbg.ok ? 'Meta no devolvió datos del token.' : dbg.error));
        }
      } else {
        const yo = await graphGet('/me', token, { fields: 'id,name' });
        checks.push(metaCheck('Token', yo.ok,
          yo.ok ? 'Válido: ' + (yo.data.name || yo.data.id || 'ok') : yo.error,
          metaSinPermisoLectura(yo)));
      }
      const cuenta = await graphGet('/' + encodeURIComponent(igId), token, {
        fields: 'id,username,followers_count,media_count'
      });
      if (cuenta.ok) {
        checks.push(metaCheck('Cuenta', true,
          '@' + (cuenta.data.username || igId) +
          (cuenta.data.followers_count !== undefined ? ' · ' + cuenta.data.followers_count + ' seguidores' : '')));
      } else {
        checks.push(metaCheck('Cuenta', false,
          metaSinPermisoLectura(cuenta)
            ? 'La cuenta no se puede leer con este token (falta pages_read_engagement). Los mensajes igual funcionan.'
            : cuenta.error,
          metaSinPermisoLectura(cuenta)));
      }
      const subs = await graphGet('/' + encodeURIComponent(igId) + '/subscribed_apps', token);
      if (subs.ok) {
        const r = suscripcionDe(subs.data, appId);
        checks.push(metaCheck('Webhook de Instagram', r.ok, r.detalle));
      } else if (subs.code === 100 || subs.code === 803) {
        // Meta no expone esta consulta para todos los tipos de cuenta: se avisa, no se falla.
        checks.push(metaCheck('Webhook de Instagram', false,
          'No se pudo comprobar desde aquí; confirma en Meta que la cuenta esté suscrita a la app.', true));
      } else {
        checks.push(metaCheck('Webhook de Instagram', false, subs.error));
      }
    }
    canales.push({
      key: 'instagram', label: 'Instagram', cuenta: igId,
      configurado: Boolean(igId && token),
      checks,
      ok: checksOk(checks)
    });
  }

  /* --- Webhook a nivel de app: es lo que decide si Meta nos llama --- */
  const webhookChecks = [];
  const verifyToken = String(s.meta_verify_token || '').trim();
  webhookChecks.push(metaCheck('Verify Token', Boolean(verifyToken),
    verifyToken ? 'Configurado' : 'Sin Verify Token Meta no acepta el webhook.'));
  webhookChecks.push(metaCheck('Firma HMAC (App Secret)', Boolean(appSecret),
    appSecret ? 'Configurada: los eventos se validan.' : 'Sin App Secret los eventos no se pueden validar; los mensajes entran igual.',
    !appSecret));

  let suscripciones = null;
  if (appId && appSecret) {
    const r = await graphGet('/' + encodeURIComponent(appId) + '/subscriptions', appId + '|' + appSecret);
    if (!r.ok) {
      webhookChecks.push(metaCheck('Suscripciones de la app', false,
        (r.code === 190 ? 'El App ID o el App Secret no son válidos para Meta. ' : '') + r.error));
    } else {
      const objetos = (r.data && Array.isArray(r.data.data)) ? r.data.data : [];
      suscripciones = objetos.map((o) => ({
        objeto: o.object,
        callback: o.callback_url || '',
        campos: metaFieldNames(o.fields),
        activo: o.active !== false
      }));
      const conCallback = objetos.filter((o) => o.callback_url);
      if (!conCallback.length) {
        webhookChecks.push(metaCheck('Callback URL', false,
          'La app no tiene webhook suscrito: pégalo en Meta for Developers → Webhooks.'));
      } else {
        const distinta = esperado
          ? conCallback.find((o) => String(o.callback_url).replace(/\/+$/, '') !== esperado)
          : null;
        webhookChecks.push(metaCheck('Callback URL', esperado ? !distinta : true,
          esperado
            ? (distinta
                ? 'Meta está llamando a ' + distinta.callback_url + ' y debería llamar a ' + esperado
                : 'Apunta a ' + esperado)
            : 'Suscrita a ' + conCallback[0].callback_url));
        const mensajes = conCallback.filter((o) => metaFieldNames(o.fields).indexOf('messages') !== -1);
        webhookChecks.push(metaCheck('Campo “messages”', mensajes.length > 0,
          mensajes.length
            ? 'Suscrito en ' + mensajes.map((o) => o.object).join(', ')
            : 'Ningún objeto tiene suscrito el campo “messages”.'));
      }
    }
  } else {
    webhookChecks.push(metaCheck('Suscripciones de la app', false,
      'No verificable: faltan el App ID y el App Secret (Meta for Developers → Configuración → Básica).', true));
  }

  const webhookOk = checksOk(webhookChecks);
  const algunCanal = canales.some((c) => c.configurado);
  return {
    ok: algunCanal && canales.every((c) => !c.configurado || c.ok) && webhookOk,
    cuando: nowIso(),
    modo: s.dry_run === 'false' ? 'real' : 'simulacion',
    esperado,
    webhook: { ok: webhookOk, checks: webhookChecks, suscripciones },
    canales
  };
}

/** POST a Graph con cuerpo JSON (el CRM solo necesitaba GET hasta ahora). */
async function graphPost(path, token, body) {
  const url = new URL(META_GRAPH + path);
  if (token) url.searchParams.set('access_token', token);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(15000)
    });
  } catch (err) {
    return { ok: false, error: 'No se pudo llegar a graph.facebook.com: ' + String((err && err.message) || err) };
  }
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
  if (!res.ok) {
    const e = (data && data.error) || {};
    return { ok: false, status: res.status, code: Number(e.code) || 0, subcode: Number(e.error_subcode) || 0, error: metaErrorText(e, res.status) };
  }
  return { ok: true, data: data || {} };
}

/**
 * Conexión de WhatsApp Business con coexistencia (Embedded Signup v4).
 * El navegador hace el flujo y devuelve un `code`; aquí se canjea por token,
 * se suscribe la cuenta a la app y se guardan los identificadores.
 */
async function waEmbeddedSignup(payload, session) {
  const p = payload || {};
  const s = rawSettings();
  const appId = String(s.meta_app_id || '').trim();
  const appSecret = String(s.meta_app_secret || '').trim();
  const code = String(p.code || '').trim();

  if (!appId || !appSecret) {
    return {
      ok: false,
      error: 'Falta el App ID y el App Secret en Ajustes: el canje del código lo hace el servidor con esas credenciales.'
    };
  }
  if (!code) {
    return { ok: false, error: 'Meta no devolvió el código de autorización. Vuelve a abrir el flujo de conexión.' };
  }

  const canje = await graphGet('/oauth/access_token', '', {
    client_id: appId,
    client_secret: appSecret,
    code
  });
  if (!canje.ok || !canje.data.access_token) {
    return { ok: false, error: 'No se pudo canjear el código: ' + (canje.error || 'Meta no devolvió token.') };
  }
  let token = String(canje.data.access_token);
  let expira = Number(canje.data.expires_in) || 0;

  // Si Meta permite extenderlo, se guarda el de mayor duración.
  const largo = await graphGet('/oauth/access_token', '', {
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: token
  });
  if (largo.ok && largo.data.access_token) {
    token = String(largo.data.access_token);
    expira = Number(largo.data.expires_in) || expira;
  }

  // Cuenta de WhatsApp: la que devolvió el flujo o la primera que vea el token.
  let wabaId = String(p.waba_id || '').trim();
  if (!wabaId) {
    const lista = await graphGet('/me/assigned_whatsapp_business_accounts', token, { fields: 'id,name' });
    const primera = (lista.ok && Array.isArray(lista.data.data) && lista.data.data[0]) || null;
    if (primera) wabaId = String(primera.id || '');
  }
  if (!wabaId) {
    return {
      ok: false,
      error: 'Se autorizó la app pero no se pudo identificar la cuenta de WhatsApp. Revisa en Meta → WhatsApp que la cuenta exista y esté compartida con la app.'
    };
  }

  const cuenta = await graphGet('/' + encodeURIComponent(wabaId), token, {
    fields: 'id,name,account_review_status,messaging_limit_tier,health_status'
  });
  const numeros = await graphGet('/' + encodeURIComponent(wabaId) + '/phone_numbers', token, {
    fields: 'id,display_phone_number,verified_name,quality_rating,status,name_status'
  });
  const listaNumeros = (numeros.ok && Array.isArray(numeros.data.data)) ? numeros.data.data : [];
  const pedido = String(p.phone_number_id || '').trim();
  const elegido = listaNumeros.find((n) => String(n.id) === pedido) || listaNumeros[0] || null;

  const suscripcion = await graphPost('/' + encodeURIComponent(wabaId) + '/subscribed_apps', token, {});
  const salud = (cuenta.ok && cuenta.data.health_status) || null;
  const bloqueos = salud && Array.isArray(salud.entities)
    ? salud.entities
      .filter((e) => e.can_send_message && e.can_send_message !== 'AVAILABLE')
      .flatMap((e) => (e.errors || []).map((x) => ({
        entidad: e.entity_type,
        codigo: x.error_code,
        detalle: x.error_description,
        solucion: x.possible_solution || ''
      })))
    : [];

  const estado = {
    cuando: nowIso(),
    waba: wabaId,
    nombre: cuenta.ok ? (cuenta.data.name || '') : '',
    numeros: listaNumeros.length,
    telefono: elegido ? (elegido.display_phone_number || '') : '',
    suscrita: suscripcion.ok,
    expira,
    salud: salud ? String(salud.can_send_message || '') : '',
    bloqueos
  };

  saveSettings({
    wa_waba_id: wabaId,
    wa_token: token,
    wa_phone_id: elegido ? String(elegido.id) : String(s.wa_phone_id || ''),
    wa_coex_status: JSON.stringify(estado)
  });
  ops.logAudit(session && session.user, 'conectar', 'whatsapp_coex', '', wabaId);

  return {
    ok: Boolean(elegido) && suscripcion.ok,
    waba: wabaId,
    cuenta: cuenta.ok ? cuenta.data : null,
    numeros: listaNumeros,
    telefono: elegido,
    suscrita: suscripcion.ok,
    suscripcionError: suscripcion.ok ? '' : suscripcion.error,
    expira,
    salud,
    bloqueos,
    nota: bloqueos.length
      ? 'La cuenta quedó conectada, pero Meta la marca con bloqueos para conversaciones iniciadas por el negocio.'
      : ''
  };
}

async function enviarWhatsApp(args) {
  const s = publicSettings();
  const phoneId = waPhoneId(s);
  const token = String(s.wa_token || '');
  if (!phoneId || !token) {
    return {
      ok: false,
      error: 'WhatsApp no está configurado. Carga el Phone Number ID y el Access Token en Ajustes → Mensajería Meta.'
    };
  }
  const to = String((args && args.telefono) || '').replace(/[^0-9]/g, '');
  if (to.length < 8) return { ok: false, error: 'Teléfono inválido: usa el número con código de país.' };

  const audioUrl = args && args.audio_url ? String(args.audio_url) : '';
  const mensaje = args && args.mensaje ? String(args.mensaje) : '';
  const documento = args && args.documento && args.documento.buffer ? args.documento : null;
  if (!audioUrl && !documento && !mensaje.trim()) return { ok: false, error: 'Falta el mensaje o el audio.' };

  // Con documento el PDF viaja como archivo de WhatsApp: se sube primero a Meta.
  let mediaId = '';
  if (documento) {
    const subida = await subirMediaWhatsApp(documento.buffer, documento.nombre || 'documento.pdf', documento.mime || 'application/pdf');
    if (!subida.ok) return subida;
    mediaId = subida.id;
  }

  const body = mediaId
    ? {
        messaging_product: 'whatsapp',
        to,
        type: 'document',
        document: {
          id: mediaId,
          filename: String((documento && documento.nombre) || 'documento.pdf').slice(0, 240),
          caption: mensaje.slice(0, 1024)
        }
      }
    : audioUrl
      ? { messaging_product: 'whatsapp', to, type: 'audio', audio: { link: audioUrl } }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: mensaje.slice(0, 4000) } };

  let res;
  try {
    res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000)
    });
  } catch (err) {
    return { ok: false, error: 'No se pudo conectar con WhatsApp: ' + String((err && err.message) || err) };
  }
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (err) { data = null; }
  if (!res.ok) {
    const code = data && data.error && data.error.code;
    const detalle = (data && data.error && data.error.message) || raw.slice(0, 200);
    const extra = code === 131047
      ? ' Fuera de la ventana de 24 h: Meta solo deja responder con una plantilla aprobada.'
      : '';
    return { ok: false, status: res.status, code, error: 'WhatsApp rechazó el envío: ' + detalle + extra };
  }
  return {
    ok: true,
    tipo: mediaId ? 'documento' : audioUrl ? 'audio' : 'texto',
    telefono: to,
    mensaje_id: data && data.messages && data.messages[0] ? data.messages[0].id : ''
  };
}

/* ------------------------------------------------------------------ */
/* Correo saliente (Gmail con contraseña de aplicación o SMTP propio)   */
/* ------------------------------------------------------------------ */

const EMAIL_MAX_ATTACH = 20 * 1024 * 1024;

const GMAIL_HINT = 'Gmail no acepta la contraseña normal por SMTP: activa la verificación en 2 pasos ' +
  'y crea una contraseña de aplicación de 16 caracteres en myaccount.google.com/apppasswords.';

function emailSettingsView() {
  const s = publicSettings();
  const host = String(s.email_host || 'smtp.gmail.com');
  const nombreGuardado = String(s.email_from_name || '').trim();
  // Un "nombre" que en realidad es un correo se ignora: la marca es mejor remitente.
  const fromName = nombreGuardado && !emailer.isEmail(nombreGuardado)
    ? nombreGuardado
    : (s.brand_name || 'Fundaserinco');
  return {
    from: s.email_from || '',
    fromName,
    user: s.email_user || s.email_from || '',
    host,
    port: s.email_port || 465,
    replyTo: s.email_reply_to || '',
    hasPass: Boolean(s.email_pass_set),
    passMasked: s.email_pass_masked || '',
    ready: Boolean(s.email_ready),
    updated: String(s.email_updated || ''),
    dryRun: s.dry_run !== false,
    gmail: /gmail\.com$/i.test(host),
    hint: GMAIL_HINT
  };
}

function emailSaveConfig(payload) {
  const p = payload || {};
  const s = publicSettings();
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const del = db.prepare('DELETE FROM settings WHERE key = ?');

  if (p.from !== undefined) {
    const from = text(p.from, 200).toLowerCase();
    if (from && !emailer.isEmail(from)) throw new Error('El correo del remitente no es válido.');
    upsert.run('email_from', from);
  }
  if (p.fromName !== undefined) {
    const nombre = text(p.fromName, 120);
    // Un nombre igual al correo se ve como spam: se guarda la marca.
    upsert.run('email_from_name', emailer.isEmail(nombre) ? (s.brand_name || 'Fundaserinco') : nombre);
  }
  if (p.user !== undefined) {
    const user = text(p.user, 200).toLowerCase();
    if (user && !emailer.isEmail(user)) throw new Error('El usuario SMTP debe ser un correo válido.');
    upsert.run('email_user', user);
  }
  if (p.host !== undefined) upsert.run('email_host', text(p.host, 120) || 'smtp.gmail.com');
  if (p.port !== undefined) {
    const port = num(p.port) || 465;
    if (port < 1 || port > 65535) throw new Error('El puerto SMTP no es válido.');
    upsert.run('email_port', String(port));
  }
  if (p.replyTo !== undefined) {
    const reply = text(p.replyTo, 200).toLowerCase();
    if (reply && !emailer.isEmail(reply)) throw new Error('El correo de respuesta no es válido.');
    upsert.run('email_reply_to', reply);
  }

  const clear = p.clearPass === true || String(p.clearPass) === 'true';
  if (clear) {
    del.run('email_pass');
    upsert.run('email_updated', nowIso());
  } else if (p.pass !== undefined && String(p.pass).trim()) {
    // Gmail muestra la contraseña de aplicación con espacios: se guardan sin ellos.
    upsert.run('email_pass', String(p.pass).replace(/\s+/g, ''));
    upsert.run('email_updated', nowIso());
  }

  const guardado = rawSettings();
  if (guardado.email_from && !guardado.email_user) upsert.run('email_user', guardado.email_from);
  return { ok: true, config: emailSettingsView() };
}

function nextEmailId() {
  return 'EMA-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 100).toString().padStart(2, '0');
}

const EMAIL_VIEW_FIELDS = `id, para, cc, contacto, cuenta, account_id, asunto, cuerpo, estado,
  origen, secuencia, paso, adjuntos, error, message_id, creado, enviado_at`;

function emailJson(value) {
  try {
    const parsed = JSON.parse(String(value || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function emailView(row) {
  const adjuntos = emailJson(row.adjuntos);
  return {
    id: row.id,
    contacto: row.contacto || row.para || '',
    email: row.para || '',
    para: row.para || '',
    cc: row.cc || '',
    cuenta: row.cuenta || '',
    accountId: row.account_id || '',
    asunto: row.asunto || '',
    cuerpo: row.cuerpo || '',
    estado: row.estado || 'borrador',
    origen: row.origen || 'manual',
    secuencia: row.secuencia || (row.origen === 'ia' ? 'Agente IA' : row.origen === 'prueba' ? 'Prueba' : 'Manual'),
    paso: row.paso || '',
    tono: row.origen === 'ia' ? 'IA' : 'Humano',
    adjuntos,
    adjuntos_count: adjuntos.length,
    error: row.error || '',
    message_id: row.message_id || '',
    creado: row.creado,
    enviado: row.enviado_at || ''
  };
}

function emailRow(id) {
  return db.prepare('SELECT ' + EMAIL_VIEW_FIELDS + ' FROM emails WHERE id = ?').get(String(id || '')) || null;
}

function emailInsert(record) {
  db.prepare(`INSERT INTO emails (id, para, cc, contacto, cuenta, account_id, asunto, cuerpo, estado,
              origen, secuencia, paso, adjuntos, error, message_id, creado, enviado_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      record.id, record.para || '', record.cc || '', record.contacto || '', record.cuenta || '',
      record.account_id || '', record.asunto || '', record.cuerpo || '', record.estado || 'borrador',
      record.origen || 'manual', record.secuencia || '', record.paso || '', record.adjuntos || '[]',
      record.error || '', record.message_id || '', record.creado || nowIso(), record.enviado_at || ''
    );
  return emailRow(record.id);
}

function emailUpdate(id, fields) {
  const keys = Object.keys(fields || {});
  if (!keys.length) return emailRow(id);
  const sets = keys.map((k) => k + ' = ?').join(', ');
  const values = keys.map((k) => fields[k]);
  db.prepare('UPDATE emails SET ' + sets + ' WHERE id = ?').run(...values, String(id));
  return emailRow(id);
}

function emailDelete(id) {
  db.prepare('DELETE FROM emails WHERE id = ?').run(String(id));
}

function emailsSentToday() {
  const today = todayIso();
  const row = db.prepare(`SELECT COUNT(*) AS c FROM emails
    WHERE estado IN ('enviado', 'simulado')
      AND substr(CASE WHEN enviado_at <> '' THEN enviado_at ELSE creado END, 1, 10) = ?`).get(today);
  return Number(row && row.c) || 0;
}

function emailStats() {
  const rows = db.prepare(`SELECT estado, origen, creado, enviado_at FROM emails
    WHERE substr(CASE WHEN enviado_at <> '' THEN enviado_at ELSE creado END, 1, 10) >= ?
       OR estado IN ('borrador', 'aprobado', 'error')`).all(todayIso());
  const stats = { pending: 0, queued: 0, sentToday: 0, errors: 0, total: 0, enviados: 0, simulados: 0 };
  for (const r of rows) {
    stats.total += 1;
    if (r.estado === 'borrador') stats.pending += 1;
    else if (r.estado === 'aprobado') { stats.pending += 1; stats.queued += 1; }
    else if (r.estado === 'error') stats.errors += 1;
    else if (r.estado === 'enviado' || r.estado === 'simulado') {
      const fecha = String(r.enviado_at || r.creado || '').slice(0, 10);
      if (fecha === todayIso()) stats.sentToday += 1;
      if (r.estado === 'enviado') stats.enviados += 1;
      else stats.simulados += 1;
    }
  }
  return stats;
}

function attachmentEmailPart(id) {
  const row = attachmentRow(String(id || ''));
  if (!row) return null;
  const filePath = path.join(FILES_DIR, row.id + '.' + row.ext);
  if (!fs.existsSync(filePath)) return null;
  const buffer = fs.readFileSync(filePath);
  if (buffer.length > EMAIL_MAX_ATTACH) throw new Error('El adjunto ' + row.nombre + ' es demasiado grande para correo.');
  return {
    nombre: row.nombre || 'adjunto.' + row.ext,
    mime: row.mime || 'application/octet-stream',
    base64: buffer.toString('base64'),
    ref: { tipo: 'archivo', attachment_id: row.id, nombre: row.nombre || 'adjunto.' + row.ext }
  };
}

/**
 * Resuelve los adjuntos pedidos: archivos ya subidos al CRM.
 * Devuelve { partes, refs } (refs se guardan en la fila).
 */
function emailAttachments(args) {
  const a = args || {};
  const partes = [];

  const ids = [];
  if (Array.isArray(a.attachmentIds)) ids.push(...a.attachmentIds.filter(Boolean));
  if (Array.isArray(a.adjuntos)) {
    a.adjuntos.forEach((x) => {
      if (typeof x === 'string') ids.push(x);
      else if (x && x.tipo === 'archivo' && (x.attachment_id || x.id)) ids.push(x.attachment_id || x.id);
    });
  }
  ids.forEach((id) => {
    const part = attachmentEmailPart(id);
    if (part) partes.push(part);
  });

  const bytes = partes.reduce((sum, p) => sum + Math.floor(p.base64.length * 0.75), 0);
  if (bytes > EMAIL_MAX_ATTACH) throw new Error('Los adjuntos superan los 20 MB permitidos por correo.');

  return { partes, refs: partes.map((p) => p.ref) };
}

/** Reconstruye los adjuntos guardados en una fila (para reenviar un borrador). */
function emailStoredAttachments(refs) {
  const list = Array.isArray(refs) ? refs : emailJson(refs);
  const partes = [];
  for (const ref of list) {
    if (!ref || typeof ref !== 'object') continue;
    if (ref.tipo === 'archivo' && ref.attachment_id) {
      const part = attachmentEmailPart(ref.attachment_id);
      if (part) partes.push(part);
    }
  }
  return partes;
}

/**
 * Dominios reservados para documentación o pruebas: el correo nunca llega.
 * Se usan para avisar en vez de generar un rebote del servidor SMTP.
 */
const DOMINIOS_NO_ENTREGABLES = new Set([
  'test', 'invalid', 'example', 'localhost', 'local', 'localdomain',
  'example.com', 'example.net', 'example.org'
]);

function esCorreoNoEntregable(direccion) {
  const dominio = String(direccion || '').split('@').pop().toLowerCase();
  if (!dominio) return true;
  if (DOMINIOS_NO_ENTREGABLES.has(dominio)) return true;
  return /\.(test|invalid|example|local|localhost)$/.test(dominio);
}

/**
 * Envía un correo y devuelve el registro. Sale siempre, esté el CRM en modo
 * real o de simulación: el entorno de datos no bloquea el envío.
 * args: { para, cc, asunto, cuerpo, html, cuenta, contacto, accountId,
 *         attachmentIds, origen, id }
 */
async function enviarCorreo(args) {
  const a = args || {};
  const s = publicSettings();
  const destinos = emailer.emailsOf(a.para || a.to || a.email || a.destinatario);
  if (!destinos.length) throw new Error('Falta el correo del destinatario.');
  const malo = destinos.find((d) => !emailer.isEmail(d));
  if (malo) throw new Error('El destinatario no es un correo válido: ' + malo);
  const cc = emailer.emailsOf(a.cc).join(', ');
  const maloCC = emailer.emailsOf(a.cc).find((d) => !emailer.isEmail(d));
  if (maloCC) throw new Error('El destinatario en copia no es válido: ' + maloCC);

  const asunto = text(a.asunto || a.subject, 200);
  if (!asunto) throw new Error('Falta el asunto del correo.');
  const cuerpo = String(a.cuerpo || a.text || a.mensaje || '').trim();
  const html = String(a.html || '').trim();
  if (!cuerpo && !html) throw new Error('Falta el mensaje del correo.');

  const adjuntos = a.id
    ? { partes: emailStoredAttachments(emailRow(a.id) ? emailRow(a.id).adjuntos : '[]'), refs: [] }
    : emailAttachments(a);

  const id = a.id || nextEmailId();
  const existente = a.id ? emailRow(a.id) : null;
  const record = {
    id,
    para: destinos.join(', '),
    cc,
    contacto: text(a.contacto, 120) || (existente ? existente.contacto : ''),
    cuenta: text(a.cuenta, 120) || (existente ? existente.cuenta : ''),
    account_id: String(a.accountId || a.account_id || (existente ? existente.account_id : '')),
    asunto,
    cuerpo: cuerpo || html,
    origen: a.origen || (existente ? existente.origen : 'manual'),
    secuencia: text(a.secuencia, 60) || (existente ? existente.secuencia : ''),
    paso: text(a.paso, 40) || (existente ? existente.paso : ''),
    adjuntos: JSON.stringify(adjuntos.refs || (existente ? emailJson(existente.adjuntos) : [])),
    estado: 'borrador',
    error: '',
    message_id: '',
    creado: existente ? existente.creado : nowIso(),
    enviado_at: ''
  };

  if (existente) {
    emailUpdate(id, {
      para: record.para, cc: record.cc, contacto: record.contacto, cuenta: record.cuenta,
      account_id: record.account_id, asunto: record.asunto, cuerpo: record.cuerpo,
      origen: record.origen, secuencia: record.secuencia, paso: record.paso,
      adjuntos: record.adjuntos, estado: 'borrador', error: '', message_id: '', enviado_at: ''
    });
  } else {
    emailInsert(record);
  }

  const reservado = destinos.find((d) => esCorreoNoEntregable(d));
  if (reservado) {
    const msg = 'Ese contacto es de demostración y su correo (' + reservado +
      ') no existe: escribe una dirección real para enviar.';
    emailUpdate(id, { estado: 'error', error: msg });
    throw new Error(msg);
  }

  if (emailsSentToday() >= s.daily_cap) {
    const msg = 'Límite diario de correos alcanzado (' + s.daily_cap + '). Súbelo en Ajustes → Envío y cuotas.';
    emailUpdate(id, { estado: 'error', error: msg });
    throw new Error(msg);
  }

  if (!s.email_from || !String(rawSettings().email_pass || '').trim()) {
    const msg = 'El correo saliente no está configurado. Carga el correo y la contraseña de aplicación en Ajustes → Correo.';
    emailUpdate(id, { estado: 'error', error: msg });
    throw new Error(msg);
  }

  try {
    const res = await emailer.sendMail({
      host: s.email_host,
      port: s.email_port,
      user: s.email_user || s.email_from,
      pass: rawSettings().email_pass,
      from: s.email_from,
      fromName: s.email_from_name || s.sender_name || s.brand_name,
      to: record.para,
      cc: record.cc,
      replyTo: s.email_reply_to || s.email_from,
      subject: record.asunto,
      text: record.cuerpo,
      html: html || '',
      attachments: adjuntos.partes
    });
    emailUpdate(id, {
      estado: 'enviado',
      enviado_at: nowIso(),
      message_id: res.messageId,
      error: '',
      adjuntos: JSON.stringify(adjuntos.refs || emailJson(emailRow(id).adjuntos))
    });
    return {
      ok: true,
      id,
      enviado: true,
      simulado: false,
      message_id: res.messageId,
      destinatarios: res.destinatarios,
      adjuntos: adjuntos.partes.length,
      correo: emailView(emailRow(id)),
      aviso: 'Correo enviado desde ' + s.email_from +
        (adjuntos.partes.length ? ' con ' + adjuntos.partes.length + ' adjunto(s).' : '.')
    };
  } catch (err) {
    emailUpdate(id, { estado: 'error', error: String((err && err.message) || err) });
    throw err;
  }
}

/** Guarda un correo como borrador (sin enviarlo) para revisarlo después. */
function emailDraft(payload) {
  const a = payload || {};
  const destinos = emailer.emailsOf(a.para || a.to || a.email);
  if (!destinos.length) throw new Error('Falta el correo del destinatario.');
  const malo = destinos.find((d) => !emailer.isEmail(d));
  if (malo) throw new Error('El destinatario no es un correo válido: ' + malo);
  const asunto = text(a.asunto || a.subject, 200);
  if (!asunto) throw new Error('Falta el asunto del correo.');
  const cuerpo = String(a.cuerpo || a.text || a.mensaje || '').trim();
  if (!cuerpo) throw new Error('Falta el mensaje del correo.');

  const nuevos = a.attachmentIds || a.adjuntos ? emailAttachments(a) : { partes: [], refs: [] };
  const refs = (nuevos.refs || []).length
    ? nuevos.refs
    : (emailRow(a.id) ? emailJson(emailRow(a.id).adjuntos) : []);

  const id = a.id || nextEmailId();
  const existente = a.id ? emailRow(a.id) : null;
  const record = {
    id,
    para: destinos.join(', '),
    cc: emailer.emailsOf(a.cc).join(', '),
    contacto: text(a.contacto, 120) || (existente ? existente.contacto : '') || destinos[0],
    cuenta: text(a.cuenta, 120) || (existente ? existente.cuenta : ''),
    account_id: String(a.accountId || a.account_id || (existente ? existente.account_id : '')),
    asunto,
    cuerpo,
    origen: a.origen || (existente ? existente.origen : 'manual'),
    secuencia: text(a.secuencia, 60) || (existente ? existente.secuencia : ''),
    paso: '',
    adjuntos: JSON.stringify(refs),
    estado: 'borrador',
    error: '',
    message_id: '',
    creado: existente ? existente.creado : nowIso(),
    enviado_at: ''
  };
  if (existente) {
    emailUpdate(id, {
      para: record.para, cc: record.cc, contacto: record.contacto, cuenta: record.cuenta,
      account_id: record.account_id, asunto: record.asunto, cuerpo: record.cuerpo,
      origen: record.origen, adjuntos: record.adjuntos, estado: 'borrador', error: '',
      message_id: '', enviado_at: ''
    });
  } else {
    emailInsert(record);
  }
  return { ok: true, id, correo: emailView(emailRow(id)), aviso: 'Guardado como borrador en la Bandeja IA.' };
}

/** Correo de prueba: siempre intenta salir de verdad, aunque esté el modo simulación. */
async function emailTest(payload) {
  const p = payload || {};
  const s = publicSettings();
  const to = emailer.emailsOf(p.to || p.para || s.email_from)[0];
  if (!emailer.isEmail(to)) throw new Error('Indica un correo de destino válido para la prueba.');
  if (!s.email_from) throw new Error('Primero guarda el correo del remitente.');
  if (!String(rawSettings().email_pass || '').trim()) {
    throw new Error('Primero guarda la contraseña de aplicación de Gmail.');
  }

  const id = nextEmailId();
  const asunto = 'Prueba de correo · ' + (s.brand_name || 'Fundaserinco CRM');
  const cuerpo = 'Hola,\n\nEste correo confirma que ' + (s.brand_name || 'el CRM') +
    ' ya puede enviar correos desde ' + s.email_from + '.\n\n' +
    'Servidor: ' + s.email_host + ':' + s.email_port + '\n' +
    'Enviado: ' + nowIso() + '\n\n— Fundaserinco CRM';

  emailInsert({
    id, para: to, cc: '', contacto: 'Prueba', cuenta: '', account_id: '',
    asunto, cuerpo, estado: 'borrador', origen: 'prueba', secuencia: 'Prueba', paso: '',
    adjuntos: '[]', error: '', message_id: '', creado: nowIso(), enviado_at: ''
  });

  try {
    const res = await emailer.sendMail({
      host: s.email_host,
      port: s.email_port,
      user: s.email_user || s.email_from,
      pass: rawSettings().email_pass,
      from: s.email_from,
      fromName: s.email_from_name || s.sender_name || s.brand_name,
      to,
      replyTo: s.email_reply_to || s.email_from,
      subject: asunto,
      text: cuerpo
    });
    emailUpdate(id, { estado: 'enviado', enviado_at: nowIso(), message_id: res.messageId, error: '' });
    return { ok: true, to, message_id: res.messageId, aviso: 'Correo de prueba enviado a ' + to + '.' };
  } catch (err) {
    emailUpdate(id, { estado: 'error', error: String((err && err.message) || err) });
    throw err;
  }
}

function emailData() {
  const rows = db.prepare('SELECT ' + EMAIL_VIEW_FIELDS + ' FROM emails ORDER BY creado DESC LIMIT 200').all();
  return {
    config: emailSettingsView(),
    emails: rows.map(emailView),
    stats: emailStats(),
    quota: quotaStatus()
  };
}

/* --- Bandeja IA (misma tabla emails) -------------------------------- */

function inboxState() {
  const rows = db.prepare('SELECT ' + EMAIL_VIEW_FIELDS + ' FROM emails ORDER BY creado DESC LIMIT 200').all();
  return { emails: rows.map(emailView), stats: emailStats(), quota: quotaStatus() };
}

function inboxFind(id) {
  const key = String(id || '').trim().toUpperCase();
  if (!key) return null;
  const row = db.prepare('SELECT ' + EMAIL_VIEW_FIELDS + ' FROM emails WHERE UPPER(id) = ?').get(key);
  return row ? emailView(row) : null;
}

function inboxData() {
  return inboxState();
}

function saveDraft(payload) {
  const p = payload || {};
  const id = String(p.id || '');
  if (!id) throw new Error('Falta el correo que se va a guardar');
  const row = emailRow(id);
  if (!row) throw new Error('Correo no encontrado en la Bandeja IA');
  if (!['borrador', 'aprobado', 'error'].includes(String(row.estado))) {
    throw new Error('Ese correo ya se procesó y no se puede editar');
  }
  const para = emailer.emailsOf(p.para || p.email || row.para).join(', ');
  const malo = emailer.emailsOf(para).find((d) => !emailer.isEmail(d));
  if (malo) throw new Error('El destinatario no es un correo válido: ' + malo);
  const updated = emailUpdate(id, {
    para,
    asunto: text(p.asunto, 200) || row.asunto,
    cuerpo: p.cuerpo === undefined ? row.cuerpo : String(p.cuerpo),
    contacto: text(p.contacto, 120) || row.contacto,
    estado: 'borrador',
    error: ''
  });
  return { ok: true, correo: emailView(updated) };
}

async function sendDraft(payload) {
  const id = String((payload && (payload.id || payload)) || '');
  const row = emailRow(id);
  if (!row) throw new Error('Correo no encontrado en la Bandeja IA');
  if (!['borrador', 'aprobado', 'error'].includes(String(row.estado))) {
    throw new Error('Ese correo ya se envió o se descartó');
  }
  const res = await enviarCorreo({
    id: row.id,
    para: emailer.emailsOf(payload && payload.para).join(', ') || row.para,
    cc: row.cc,
    asunto: text(payload && payload.asunto, 200) || row.asunto,
    cuerpo: payload && payload.cuerpo !== undefined ? String(payload.cuerpo) : row.cuerpo,
    contacto: row.contacto,
    cuenta: row.cuenta,
    accountId: row.account_id,
    origen: row.origen,
    secuencia: row.secuencia,
    paso: row.paso
  });
  return {
    ok: true,
    id: res.id,
    correo: res.correo,
    simulated: Boolean(res.simulado),
    aviso: res.aviso
  };
}

function discardDraft(payload) {
  const id = String((payload && (payload.id || payload)) || '');
  const row = emailRow(id);
  if (!row) throw new Error('Correo no encontrado en la Bandeja IA');
  emailDelete(id);
  return { ok: true, descartado: row.id };
}

function approveAllDrafts() {
  const pendientes = db.prepare("SELECT id FROM emails WHERE estado = 'borrador' ORDER BY creado LIMIT 20").all();
  for (const row of pendientes) emailUpdate(row.id, { estado: 'aprobado' });
  const left = db.prepare("SELECT COUNT(*) AS c FROM emails WHERE estado = 'borrador'").get();
  const waiting = db.prepare("SELECT COUNT(*) AS c FROM emails WHERE estado = 'aprobado'").get();
  return { approved: pendientes.length, pending: Number(left && left.c) || 0, queued: Number(waiting && waiting.c) || 0 };
}

/** Envía la cola de aprobados respetando el tope diario y el tamaño de lote. */
async function processEmailQueue() {
  const s = publicSettings();
  const lote = Math.max(1, Math.min(20, s.batch_size || 20));
  const rows = db.prepare("SELECT id FROM emails WHERE estado = 'aprobado' ORDER BY creado LIMIT ?").all(lote);
  const summary = { processed: 0, sent: 0, simulated: 0, errors: 0, detalle: [] };

  for (const row of rows) {
    summary.processed += 1;
    try {
      const res = await sendDraft({ id: row.id });
      if (res.simulated) summary.simulated += 1;
      else summary.sent += 1;
      summary.detalle.push({ id: row.id, estado: res.correo ? res.correo.estado : '', error: '' });
    } catch (err) {
      summary.errors += 1;
      summary.detalle.push({ id: row.id, estado: 'error', error: String((err && err.message) || err) });
    }
    if (emailsSentToday() >= s.daily_cap) break;
  }
  return summary;
}

/**
 * Migra los borradores que versiones anteriores guardaban en app_state
 * (inboxData) a la tabla emails. Solo corre cuando la tabla está vacía.
 */
function migrateInboxState() {
  try {
    const count = db.prepare('SELECT COUNT(*) AS c FROM emails').get();
    if (Number(count && count.c) > 0) return;
    const state = readStateSection('inboxData');
    const list = state && Array.isArray(state.emails) ? state.emails : [];
    if (!list.length) return;
    let migrados = 0;
    for (const e of list) {
      const estado = ['borrador', 'aprobado', 'enviado', 'simulado', 'error'].includes(String(e.estado))
        ? String(e.estado) : 'borrador';
      try {
        emailInsert({
          id: String(e.id || nextEmailId()).toUpperCase(),
          para: e.email || e.para || '',
          cc: '',
          contacto: e.contacto || '',
          cuenta: e.cuenta || '',
          account_id: e.accountId || '',
          asunto: e.asunto || '',
          cuerpo: e.cuerpo || '',
          estado,
          origen: e.tono === 'IA' || /IA/i.test(String(e.secuencia || '')) ? 'ia' : 'manual',
          secuencia: e.secuencia || '',
          paso: e.paso || '',
          adjuntos: '[]',
          error: '',
          message_id: '',
          creado: e.creado || e.fecha || nowIso(),
          enviado_at: estado === 'enviado' || estado === 'simulado' ? (e.enviado || e.fecha || nowIso()) : ''
        });
        migrados += 1;
      } catch (err) {
        console.error('Correo no migrado (' + (e.id || 'sin id') + '): ' + err.message);
      }
    }
    if (migrados) console.log('Bandeja IA: ' + migrados + ' correos migrados desde app_state.');
  } catch (err) {
    console.error('No se pudo migrar la bandeja anterior: ' + err.message);
  }
}

migrateInboxState();

/* ------------------------------------------------------------------ */
/* Módulos del CRM que el agente puede leer y modificar                */
/* ------------------------------------------------------------------ */

function normKey(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sectionOf(key) {
  const value = readStateSection(key);
  return value && typeof value === 'object' ? value : {};
}

/* --- Pipeline ------------------------------------------------------ */

function pipelineState() {
  const saved = sectionOf('pipelineData');
  const stages = Array.isArray(saved.stages) && saved.stages.length
    ? saved.stages
    : (brandSeed().stages || []).map((s) => ({ id: s.id, name: s.name, conv: s.conv, color: s.color, deals: [] }));
  return { saved, stages };
}

function pipelineStageFind(stages, value) {
  const key = normKey(value);
  if (!key) return null;
  return stages.find((s) => normKey(s.id) === key)
    || stages.find((s) => normKey(s.name) === key)
    || null;
}

function pipelinePersist(stages) {
  const deals = [];
  stages.forEach((st) => (Array.isArray(st.deals) ? st.deals : []).forEach((d) => deals.push(d)));
  const total = round2(deals.reduce((sum, d) => sum + num(d.valor), 0));
  const weighted = round2(deals.reduce((sum, d) => sum + num(d.valor) * num(d.probabilidad) / 100, 0));
  const data = { stages, total, totalWeighted: weighted, count: deals.length };
  writeStateSection('pipelineData', data);
  return data;
}

function pipelineDealOut(deal, stage) {
  return {
    id: deal.id,
    cuenta: deal.cuenta || '',
    contacto: deal.contacto || '',
    valor: round2(num(deal.valor)),
    etapa: stage ? stage.id : (deal.etapa || ''),
    etapa_nombre: stage ? stage.name : '',
    probabilidad: num(deal.probabilidad),
    owner: deal.owner || '',
    siguiente_accion: deal.siguiente_accion || '',
    cierre_estimado: deal.cierre_estimado || '',
    origen: deal.origen || ''
  };
}

function pipelineNextDealId(stages) {
  let max = 2000;
  stages.forEach((st) => (st.deals || []).forEach((d) => {
    const match = String(d.id || '').match(/(\d+)$/);
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }));
  return 'OPP-' + (max + 1);
}

function pipelineLocate(stages, id) {
  const key = String(id || '').trim().toUpperCase();
  for (const stage of stages) {
    const deals = Array.isArray(stage.deals) ? stage.deals : [];
    const index = deals.findIndex((d) => String(d.id || '').toUpperCase() === key);
    if (index >= 0) return { stage, index, deal: deals[index] };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Pipeline de clientes actuales (cuentas reales de la base)           */
/* ------------------------------------------------------------------ */

const CLIENT_PIPELINE_STAGES = [
  { id: 'sin_gestion', name: 'Sin gestión', color: '#8E9099', conv: 0, hint: 'Clientes de la base sin seguimiento en este pipeline' },
  { id: 'contactado', name: 'Contactado', color: '#5DE6FF', conv: 20, hint: 'Se logró contacto con el cliente' },
  { id: 'interesado', name: 'Interesado', color: '#56E5A9', conv: 40, hint: 'El cliente muestra interés en una solución' },
  { id: 'propuesta', name: 'Propuesta / Cotización', color: '#FFB598', conv: 60, hint: 'Se presentó propuesta o cotización' },
  { id: 'negociacion', name: 'Negociación', color: '#91CDFF', conv: 80, hint: 'Se revisan condiciones y cierre' },
  { id: 'ganado', name: 'Ganado', color: '#56E5A9', conv: 100, hint: 'Oportunidad ganada' },
  { id: 'perdido', name: 'Perdido', color: '#FFB4AB', conv: 0, hint: 'Oportunidad perdida o sin interés' }
];

function clientPipelineStage(id) {
  const key = String(id || '').trim();
  return CLIENT_PIPELINE_STAGES.find((s) => s.id === key) || null;
}

/** Clientes visibles para la sesión con su etapa y seguimiento del pipeline. */
function clientPipelineRows(session) {
  const rows = visibleAccountRows(session);
  let cpRows = [];
  try { cpRows = db.prepare('SELECT * FROM client_pipeline').all(); } catch (err) { cpRows = []; }
  const cpMap = new Map(cpRows.map((r) => [String(r.account_id), r]));
  return rows.map((a) => {
    const cp = cpMap.get(String(a.id)) || {};
    const etapa = clientPipelineStage(cp.etapa) ? cp.etapa : 'sin_gestion';
    return {
      id: a.id,
      nombre: a.nombre || '',
      taxId: a.tax_id || '',
      industria: a.industria || '',
      clasificacion: a.clasificacion || '',
      tipoRelacion: a.tipo_relacion || '',
      estadoCliente: a.estado_cliente || '',
      ciudad: a.ciudad || '',
      estado: a.estado || '',
      contacto: a.contacto || '',
      telefono: a.telefono || '',
      email: a.email || '',
      owner: a.owner || '',
      ownerId: a.owner_id || '',
      gestion: a.gestion === 'trabajado' ? 'trabajado' : 'frio',
      etapa,
      siguienteAccion: cp.siguiente_accion || '',
      notas: cp.notas || '',
      valor: Number(cp.valor) || 0,
      actualizado: cp.updated_at || '',
      actualizadoPor: cp.updated_by || ''
    };
  });
}

/** Lista detallada paginada del pipeline de clientes (sin tarjetas Kanban). */
function clientPipelineData(payload, session) {
  const p = payload || {};
  const todos = clientPipelineRows(session);
  const counts = {};
  CLIENT_PIPELINE_STAGES.forEach((s) => { counts[s.id] = 0; });
  todos.forEach((c) => { counts[c.etapa] = (counts[c.etapa] || 0) + 1; });
  const etapas = CLIENT_PIPELINE_STAGES.map((s) => Object.assign({}, s, { cantidad: counts[s.id] || 0 }));

  const etapaFiltro = String(p.etapa || '').trim();
  const q = normKey(p.q || '');
  const filtrados = todos.filter((c) => {
    if (etapaFiltro && etapaFiltro !== 'todas' && c.etapa !== etapaFiltro) return false;
    if (!q) return true;
    const blob = normKey([c.nombre, c.taxId, c.contacto, c.telefono, c.email, c.ciudad, c.estado,
      c.industria, c.clasificacion, c.tipoRelacion, c.estadoCliente, c.owner, c.siguienteAccion, c.notas,
      c.gestion === 'trabajado' ? 'trabajado' : 'frio'].join(' '));
    return blob.indexOf(q) >= 0;
  });
  filtrados.sort((a, b) => {
    const ua = a.actualizado || '';
    const ub = b.actualizado || '';
    if (ua !== ub) return ub.localeCompare(ua);
    return String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es');
  });

  const limite = Math.min(100, Math.max(10, Math.round(num(p.limite) || 50)));
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / limite));
  const pagina = Math.min(totalPaginas, Math.max(1, Math.round(num(p.pagina) || 1)));
  const inicio = (pagina - 1) * limite;
  const clientes = filtrados.slice(inicio, inicio + limite);
  return {
    ok: true,
    etapas,
    stats: {
      total: todos.length,
      conSeguimiento: todos.filter((c) => Boolean(c.actualizado)).length,
      ganados: counts.ganado || 0,
      sinGestion: counts.sin_gestion || 0
    },
    clientes,
    totalFiltrado: filtrados.length,
    pagina,
    limite,
    totalPaginas,
    filtros: { etapa: etapaFiltro || 'todas', q: String(p.q || '') }
  };
}

/** Mueve un cliente de etapa y/o guarda su seguimiento (siguiente acción, notas, valor). */
function clientPipelineMove(payload, session) {
  const p = payload || {};
  const id = String(p.accountId || p.id || '').trim();
  if (!id) throw new Error('Falta el cliente');
  const account = envRow('accounts', id, 'Cliente');
  if (onlyOwnPortfolio(session) && assignedAccountIds(session.user.id).indexOf(String(account.id)) === -1) {
    throw new Error('No tienes acceso a este cliente: no está en tu cartera');
  }
  const prev = db.prepare('SELECT * FROM client_pipeline WHERE account_id = ?').get(account.id) || {};
  let etapa = prev.etapa && clientPipelineStage(prev.etapa) ? prev.etapa : 'sin_gestion';
  if (p.etapa !== undefined) {
    const stage = clientPipelineStage(p.etapa);
    if (!stage) throw new Error('Etapa del pipeline no válida');
    etapa = stage.id;
  }
  const leer = (camel, snake) => (p[camel] !== undefined ? p[camel] : p[snake]);
  const siguienteAccion = (p.siguienteAccion !== undefined || p.siguiente_accion !== undefined)
    ? text(leer('siguienteAccion', 'siguiente_accion'), 300)
    : String(prev.siguiente_accion || '');
  const notas = p.notas !== undefined ? text(p.notas, 4000) : String(prev.notas || '');
  const valor = p.valor !== undefined ? Math.max(0, num(p.valor)) : (Number(prev.valor) || 0);
  const quien = ops.actorLabel(session && session.user) || 'Sistema';
  const now = nowIso();
  db.prepare(`INSERT INTO client_pipeline (account_id, etapa, siguiente_accion, notas, valor, updated_at, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET etapa = excluded.etapa, siguiente_accion = excluded.siguiente_accion,
        notas = excluded.notas, valor = excluded.valor, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(account.id, etapa, siguienteAccion, notas, valor, now, quien);
  const stage = clientPipelineStage(etapa);
  const cambio = Boolean(prev.etapa) && prev.etapa !== etapa;
  ops.logAudit(session && session.user, cambio ? 'mover' : 'editar', 'pipeline_clientes', account.id,
    `${account.nombre} → ${stage.name}`);
  return { ok: true, accountId: account.id, etapa, etapaNombre: stage.name, actualizado: now, actualizadoPor: quien };
}

/* ---------- Pipeline de redes / nuevas oportunidades (servidor) ---------- */

function pipelineBoard(session) {
  const { stages } = pipelineState();
  const outStages = stages.map((st) => ({
    id: st.id,
    name: st.name || STAGE_NAMES[st.id] || st.id,
    conv: num(st.conv),
    color: st.color || '#91CDFF',
    deals: (Array.isArray(st.deals) ? st.deals : []).map((d) => {
      const prob = d.probabilidad !== undefined ? num(d.probabilidad) : num(st.conv);
      return Object.assign({}, d, {
        valor: num(d.valor),
        probabilidad: prob,
        score: d.score !== undefined ? num(d.score) : Math.min(100, Math.max(0, prob)),
        flujo: d.flujo || '',
        etapa: st.id,
        accountId: d.accountId || ''
      });
    })
  }));
  const deals = [];
  outStages.forEach((s) => s.deals.forEach((d) => deals.push(d)));
  const alcance = alcanceCartera(session);
  let board = { stages: outStages };
  if (alcance) board = pipelineFiltrado(board, alcance);
  const visibles = [];
  (board.stages || []).forEach((s) => (s.deals || []).forEach((d) => visibles.push(d)));
  board.total = round2(visibles.reduce((sum, d) => sum + num(d.valor), 0));
  board.totalWeighted = round2(visibles.reduce((sum, d) => sum + num(d.valor) * num(d.probabilidad) / 100, 0));
  board.count = visibles.length;
  return board;
}

function pipelineDataRpc(payload, session) {
  return pipelineBoard(session);
}

function saveDeal(payload, session) {
  const p = payload || {};
  const cuenta = text(p.cuenta, 200);
  if (cuenta.length < 2) throw new Error('Escribe la cuenta del prospecto');
  const valor = Math.max(0, num(p.valor));
  if (!(valor > 0)) throw new Error('Escribe el valor estimado');
  const { stages } = pipelineState();
  const stage = (p.etapa && pipelineStageFind(stages, p.etapa)) || stages[0];
  if (!stage) throw new Error('No hay etapas configuradas en el pipeline');
  if (!Array.isArray(stage.deals)) stage.deals = [];
  const actor = session && session.user;
  const deal = {
    id: pipelineNextDealId(stages),
    cuenta,
    accountId: String(p.accountId || ''),
    contacto: text(p.contacto, 160),
    valor: round2(valor),
    score: Math.max(0, Math.min(100, num(stage.conv) || 60)),
    probabilidad: num(stage.conv),
    flujo: text(p.flujo, 80),
    owner: text(p.owner, 120) || String((actor && (actor.nombre || actor.usuario)) || ''),
    etapa: stage.id,
    siguiente_accion: text(p.siguiente_accion, 300),
    cierre_estimado: text(p.cierre_estimado, 40) || new Date(Date.now() + 30 * 86400000).toISOString(),
    dias: 1,
    origen: text(p.origen, 80) || 'Manual'
  };
  stage.deals.unshift(deal);
  pipelinePersist(stages);
  ops.logAudit(actor, 'crear', 'oportunidad', deal.id, `${cuenta} · ${stage.name}`);
  return { ok: true, deal };
}

function moveDeal(payload, session) {
  const p = payload || {};
  const { stages } = pipelineState();
  const found = pipelineLocate(stages, p.id);
  if (!found) throw new Error('Oportunidad no encontrada');
  const target = pipelineStageFind(stages, p.etapa);
  if (!target) throw new Error('Etapa no válida');
  if (String(found.stage.id) !== String(target.id)) {
    found.stage.deals.splice(found.index, 1);
    if (!Array.isArray(target.deals)) target.deals = [];
    target.deals.unshift(found.deal);
  }
  found.deal.etapa = target.id;
  found.deal.probabilidad = num(target.conv) || num(found.deal.probabilidad);
  pipelinePersist(stages);
  ops.logAudit(session && session.user, 'mover', 'oportunidad', String(found.deal.id), `${found.deal.cuenta || ''} → ${target.name}`);
  return { ok: true, etapaNombre: target.name, deal: found.deal };
}

function pipelineToolList(args) {
  const { stages } = pipelineState();
  const limite = Math.min(100, Math.max(1, num(args.limite) || 20));
  const etapa = args.etapa ? pipelineStageFind(stages, args.etapa) : null;
  const filtroCuenta = normKey(args.cuenta);
  const filtroOwner = normKey(args.owner);
  const rows = [];
  stages.forEach((stage) => {
    if (etapa && stage.id !== etapa.id) return;
    (stage.deals || []).forEach((deal) => {
      if (filtroCuenta && normKey(deal.cuenta).indexOf(filtroCuenta) === -1) return;
      if (filtroOwner && normKey(deal.owner).indexOf(filtroOwner) === -1) return;
      rows.push(pipelineDealOut(deal, stage));
    });
  });
  rows.sort((x, y) => y.valor - x.valor);
  const total = round2(rows.reduce((sum, d) => sum + d.valor, 0));
  const weighted = round2(rows.reduce((sum, d) => sum + d.valor * d.probabilidad / 100, 0));
  return {
    ok: true,
    total: rows.length,
    valor_total: total,
    valor_ponderado: weighted,
    etapas: stages.map((s) => ({ id: s.id, nombre: s.name, oportunidades: (s.deals || []).length })),
    oportunidades: rows.slice(0, limite)
  };
}

function pipelineToolCreate(args) {
  const { stages } = pipelineState();
  const cuenta = text(args.cuenta, 160);
  if (cuenta.length < 2) return { ok: false, error: 'Escribe el nombre de la cuenta de la oportunidad' };
  const etapa = args.etapa ? pipelineStageFind(stages, args.etapa) : stages[0];
  if (!etapa) return { ok: false, error: 'Etapa no válida. Usa calificacion, descubrimiento, propuesta o negociacion.' };
  const account = args.account_id
    ? db.prepare('SELECT * FROM accounts WHERE id = ?').get(String(args.account_id))
    : null;
  const cierre = dateOnly(args.cierre_estimado) || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const deal = {
    id: pipelineNextDealId(stages),
    cuenta,
    accountId: account ? account.id : '',
    contacto: text(args.contacto || (account ? account.contacto : ''), 160),
    valor: Math.max(0, num(args.valor)),
    score: 60,
    probabilidad: Math.min(100, Math.max(0, args.probabilidad === undefined ? num(etapa.conv) : num(args.probabilidad))),
    flujo: text(args.flujo, 60) || 'Alto Volumen',
    owner: text(args.owner || (account ? account.owner : ''), 120),
    etapa: etapa.id,
    siguiente_accion: text(args.siguiente_accion, 400),
    cierre_estimado: cierre,
    dias: 1,
    origen: 'Agente IA'
  };
  etapa.deals = Array.isArray(etapa.deals) ? etapa.deals : [];
  etapa.deals.unshift(deal);
  const saved = pipelinePersist(stages);
  return { ok: true, oportunidad: pipelineDealOut(deal, etapa), valor_total: saved.total };
}

function pipelineToolMove(args) {
  const { stages } = pipelineState();
  const found = pipelineLocate(stages, args.id);
  if (!found) return { ok: false, error: 'Oportunidad no encontrada: ' + String(args.id || '') };
  const target = pipelineStageFind(stages, args.etapa);
  if (!target) return { ok: false, error: 'Etapa no válida. Usa calificacion, descubrimiento, propuesta o negociacion.' };
  if (found.stage.id !== target.id) {
    found.stage.deals.splice(found.index, 1);
    target.deals = Array.isArray(target.deals) ? target.deals : [];
    target.deals.unshift(found.deal);
    found.deal.etapa = target.id;
    found.deal.probabilidad = num(target.conv) || found.deal.probabilidad;
  }
  pipelinePersist(stages);
  return { ok: true, oportunidad: pipelineDealOut(found.deal, target), aviso: 'Movida a ' + target.name };
}

function pipelineToolUpdate(args) {
  const { stages } = pipelineState();
  const found = pipelineLocate(stages, args.id);
  if (!found) return { ok: false, error: 'Oportunidad no encontrada: ' + String(args.id || '') };
  const deal = found.deal;
  if (args.cuenta !== undefined && text(args.cuenta)) deal.cuenta = text(args.cuenta, 160);
  if (args.contacto !== undefined) deal.contacto = text(args.contacto, 160);
  if (args.valor !== undefined) deal.valor = Math.max(0, num(args.valor));
  if (args.probabilidad !== undefined) deal.probabilidad = Math.min(100, Math.max(0, num(args.probabilidad)));
  if (args.siguiente_accion !== undefined) deal.siguiente_accion = text(args.siguiente_accion, 400);
  if (args.owner !== undefined) deal.owner = text(args.owner, 120);
  if (args.flujo !== undefined) deal.flujo = text(args.flujo, 60);
  if (args.cierre_estimado !== undefined) deal.cierre_estimado = dateOnly(args.cierre_estimado) || deal.cierre_estimado;
  let stage = found.stage;
  if (args.etapa !== undefined) {
    const target = pipelineStageFind(stages, args.etapa);
    if (!target) return { ok: false, error: 'Etapa no válida' };
    if (target.id !== found.stage.id) {
      found.stage.deals.splice(found.index, 1);
      target.deals = Array.isArray(target.deals) ? target.deals : [];
      target.deals.unshift(deal);
      deal.etapa = target.id;
    }
    stage = target;
  }
  pipelinePersist(stages);
  return { ok: true, oportunidad: pipelineDealOut(deal, stage) };
}

function pipelineToolDelete(args) {
  const { stages } = pipelineState();
  const found = pipelineLocate(stages, args.id);
  if (!found) return { ok: false, error: 'Oportunidad no encontrada: ' + String(args.id || '') };
  found.stage.deals.splice(found.index, 1);
  const saved = pipelinePersist(stages);
  return { ok: true, eliminada: found.deal.id, cuenta: found.deal.cuenta, valor_total: saved.total };
}

/* --- Cuentas 360° -------------------------------------------------- */

function accountFind(args) {
  if (args.id) {
    const byId = db.prepare('SELECT * FROM accounts WHERE id = ?').get(String(args.id));
    return byId && Boolean(byId.is_demo) === !realMode() ? byId : null;
  }
  const key = normKey(args.nombre);
  if (!key) return null;
  const rows = db.prepare('SELECT * FROM accounts' + realOnly() + ' ORDER BY nombre COLLATE NOCASE').all();
  return rows.find((r) => normKey(r.nombre) === key)
    || rows.find((r) => normKey(r.nombre).indexOf(key) !== -1)
    || null;
}

function accountToolDetail(args) {
  const row = accountFind(args);
  if (!row) return { ok: false, error: 'Cuenta no encontrada' };
  const detail = accountDetail({ id: row.id });
  const { stages } = pipelineState();
  const deals = [];
  stages.forEach((stage) => (stage.deals || []).forEach((deal) => {
    if (String(deal.accountId || '') === row.id || normKey(deal.cuenta) === normKey(row.nombre)) {
      deals.push(pipelineDealOut(deal, stage));
    }
  }));
  return {
    ok: true,
    cuenta: detail.account,
    resumen: detail.summary,
    cotizaciones: detail.quotes,
    oportunidades: deals,
    contacto: row.contacto ? { nombre: row.contacto, telefono: row.telefono || '' } : null
  };
}

const ACCOUNT_FIELDS = {
  nombre: (v) => text(v, 160),
  industria: (v) => text(v, 80),
  tamano: (v) => text(v, 40),
  direccion: (v) => text(v, 160),
  ciudad: (v) => text(v, 80),
  estado: (v) => text(v, 40),
  zip: (v) => String(v || '').replace(/[^0-9]/g, '').slice(0, 6),
  contacto: (v) => text(v, 120),
  telefono: (v) => text(v, 40),
  salud: (v) => Math.min(100, Math.max(0, num(v))),
  arr: (v) => Math.max(0, num(v)),
  riesgo: (v) => text(v, 40),
  owner: (v) => text(v, 80)
};

function accountToolUpdate(args) {
  const row = accountFind(args);
  if (!row) return { ok: false, error: 'Cuenta no encontrada' };
  const sets = [];
  const values = [];
  Object.keys(ACCOUNT_FIELDS).forEach((field) => {
    if (args[field] === undefined) return;
    const value = ACCOUNT_FIELDS[field](args[field]);
    if (field === 'nombre' && !value) return;
    sets.push(field + ' = ?');
    values.push(value);
  });
  if (!sets.length) return { ok: false, error: 'No hay cambios que guardar' };
  values.push(row.id);
  db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  const saved = db.prepare('SELECT * FROM accounts WHERE id = ?').get(row.id);
  return { ok: true, cuenta: { id: saved.id, nombre: saved.nombre, industria: saved.industria, ciudad: saved.ciudad, estado: saved.estado, contacto: saved.contacto, telefono: saved.telefono, salud: num(saved.salud), arr: num(saved.arr), riesgo: saved.riesgo, owner: saved.owner } };
}

/* --- Cotizaciones --------------------------------------------------- */

function quoteSnapshot(row) {
  const view = quoteView(row);
  return {
    id: view.id,
    numero: view.numero,
    cuenta: view.cuenta,
    estado: view.estado,
    subtotal: view.subtotal,
    descuento: view.descuento,
    envio: view.envio,
    total: view.total,
    validez: row.validez || ''
  };
}

function quoteToolCreate(args, sesion) {
  const res = createQuote({
    cuenta: args.cuenta,
    accountId: args.account_id,
    firmante: args.firmante,
    email: args.email
  }, sesion);
  const id = res.quote.id;
  const patch = {};
  ['descuento', 'envio', 'moneda'].forEach((field) => {
    if (args[field] !== undefined && args[field] !== '') patch[field] = args[field];
  });
  if (Object.keys(patch).length) saveQuote(Object.assign({ id }, patch), sesion);
  const row = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
  return { ok: true, cotizacion: quoteSnapshot(row), aviso: 'La cotización se crea sin líneas: agrega conceptos con agregar_concepto_cotizacion.' };
}

function quoteToolAddItem(args, sesion) {
  const quote = db.prepare('SELECT * FROM quotes WHERE id = ?').get(String(args.cotizacion_id || ''));
  if (!quote) return { ok: false, error: 'Cotización no encontrada' };
  exigirCotizacionVisible(quote, sesion);
  if (args.pedido_id) {
    addQuoteItem({ quoteId: quote.id, orderId: args.pedido_id });
  } else {
    const concepto = text(args.concepto, 200);
    if (!concepto) return { ok: false, error: 'Indica el pedido o el concepto de la línea' };
    const count = Number(db.prepare('SELECT COUNT(*) AS n FROM quote_items WHERE quote_id = ?').get(quote.id).n);
    const id = nextId('quote_items', 'QIT', 5001);
    db.prepare(`INSERT INTO quote_items (id, quote_id, order_id, concepto, detalle, cantidad, unidad, precio, orden)
                VALUES (?, ?, '', ?, ?, ?, ?, ?, ?)`)
      .run(id, quote.id, concepto, text(args.detalle, 400), Math.max(1, num(args.cantidad) || 1),
        text(args.unidad, 20) || 'pieza', Math.max(0, num(args.precio)), count + 1);
    db.prepare('UPDATE quotes SET updated_at = ? WHERE id = ?').run(nowIso(), quote.id);
  }
  return { ok: true, cotizacion: quoteSnapshot(db.prepare('SELECT * FROM quotes WHERE id = ?').get(quote.id)) };
}

function quoteToolState(args, actor) {
  const estado = String(args.estado || '');
  if (!['borrador', 'enviada'].includes(estado)) {
    return { ok: false, error: 'Estado no válido: usa borrador o enviada' };
  }
  const quote = db.prepare('SELECT * FROM quotes WHERE id = ?').get(String(args.id || ''));
  if (!quote) return { ok: false, error: 'Cotización no encontrada' };
  exigirCotizacionVisible(quote, { user: actor });
  if (estado === 'enviada') {
    return sendQuote({ id: quote.id, email: args.email }, { user: actor })
      .then((res) => ({ ok: true, cotizacion: quoteSnapshot(db.prepare('SELECT * FROM quotes WHERE id = ?').get(res.quote.id)), aviso: res.aviso }))
      .catch((err) => ({ ok: false, error: String((err && err.message) || err) }));
  }
  return quoteDraft({ id: quote.id }, { user: actor }).then((res) => ({
    ok: true,
    cotizacion: quoteSnapshot(db.prepare('SELECT * FROM quotes WHERE id = ?').get(res.quote.id))
  }));
}

/* --- Conversaciones ------------------------------------------------- */

function chatsState() {
  const data = sectionOf('chatsData');
  const threads = Array.isArray(data.threads) ? data.threads : [];
  const chatThreads = sectionOf('chatThreads');
  return { data, threads, chatThreads };
}

function chatsPersist(data, threads, chatThreads) {
  const next = Object.assign({}, data, { threads });
  writeStateSection('chatsData', next);
  if (chatThreads && Object.keys(chatThreads).length) writeStateSection('chatThreads', chatThreads);
  return next;
}

function conversationRow(threads, id) {
  const key = String(id || '').trim().toUpperCase();
  return threads.find((t) => String(t.id || '').toUpperCase() === key) || null;
}

function conversationSnapshot(thread) {
  return {
    id: thread.id,
    canal: thread.canal || '',
    participante: thread.participante || '',
    telefono: thread.telefono || '',
    cuenta: thread.cuenta || '',
    estado: thread.estado || '',
    asignado: thread.asignado || '',
    no_leidos: num(thread.no_leidos),
    ultimo: thread.ultimo || '',
    ultima_fecha: thread.ultima_fecha || ''
  };
}

/**
 * Guarda las dos secciones de conversaciones recalculando los contadores.
 * Se escribe explícitamente `chatThreads` para que las conversaciones
 * eliminadas no vuelvan a aparecer con el siguiente guardado.
 */
function chatsWrite(threads, chatThreads) {
  const data = Object.assign({}, chatsState().data, { threads, counts: waRecomputeCounts(threads) });
  writeStateSection('chatsData', data);
  writeStateSection('chatThreads', chatThreads || {});
  return data;
}

/** Archiva o devuelve a la bandeja una conversación. No borra nada. */
function chatArchive(payload) {
  const a = payload || {};
  const chats = chatsState();
  const thread = conversationRow(chats.threads, a.id);
  if (!thread) throw new Error('Conversación no encontrada.');
  const archivada = a.archivada === undefined
    ? normKey(thread.estado) !== 'archivado'
    : Boolean(a.archivada);
  thread.estado = archivada ? 'archivado' : 'abierto';
  const slot = chats.chatThreads[thread.id];
  if (slot && slot.thread) slot.thread.estado = thread.estado;
  chatsWrite(chats.threads, chats.chatThreads);
  return { ok: true, archivada, conversacion: conversationSnapshot(thread) };
}

/** Elimina una conversación con todo su historial del CRM. */
function chatDelete(payload) {
  const a = payload || {};
  const chats = chatsState();
  const thread = conversationRow(chats.threads, a.id);
  if (!thread) throw new Error('Conversación no encontrada.');
  const threads = chats.threads.filter((t) => t !== thread);
  delete chats.chatThreads[thread.id];
  chatsWrite(threads, chats.chatThreads);
  return { ok: true, eliminada: thread.id, total: threads.length };
}

/**
 * Borra un mensaje del historial del CRM. No lo borra del teléfono del
 * cliente: las APIs de Meta no permiten eliminar mensajes ya entregados.
 */
function chatDeleteMessage(payload) {
  const a = payload || {};
  const chats = chatsState();
  const thread = conversationRow(chats.threads, a.id);
  const key = thread ? thread.id : String(a.id || '');
  const slot = chats.chatThreads[key];
  if (!slot) throw new Error('Conversación no encontrada.');
  const messages = Array.isArray(slot.messages) ? slot.messages : [];
  const buscado = String(a.mensajeId || a.messageId || '');
  const idx = messages.findIndex((m) => String(m.id) === buscado);
  if (idx === -1) throw new Error('Mensaje no encontrado en el historial.');
  messages.splice(idx, 1);
  slot.messages = messages;
  const ultimo = messages[messages.length - 1];
  if (thread) {
    thread.ultimo = ultimo ? String(ultimo.texto || '').slice(0, 120) : '';
    thread.ultima_fecha = ultimo ? ultimo.fecha : thread.ultima_fecha;
    if (slot.thread) {
      slot.thread.ultimo = thread.ultimo;
      slot.thread.ultima_fecha = thread.ultima_fecha;
    }
  }
  chatsWrite(chats.threads, chats.chatThreads);
  return { ok: true, borrado: buscado, quedan: messages.length };
}

/**
 * Avisos de la campanita: mensajes sin leer por conversación y avisos de
 * la cartera de clientes.
 * Es solo lectura y se consulta en sondeo desde la barra superior.
 */
function notificacionesData(payload, session) {
  const actor = session && session.user;
  // Los invitados de una reunión solo ven la sala: no tienen avisos del CRM.
  if (actor && String(actor.rol) === 'invitado') return { ok: true, items: [], total: 0 };
  const a = payload || {};
  const limite = Math.min(40, Math.max(5, num(a.limite) || 20));
  const items = [];

  const chats = chatsState();
  for (const t of chats.threads) {
    const sinLeer = num(t.no_leidos);
    if (!sinLeer) continue;
    items.push({
      id: 'msg:' + t.id + ':' + sinLeer,
      tipo: 'mensaje',
      canal: t.canal || '',
      titulo: sinLeer + (sinLeer === 1 ? ' mensaje nuevo' : ' mensajes nuevos') +
        (t.participante ? ' de ' + t.participante : ''),
      detalle: String(t.ultimo || 'Mensaje entrante').slice(0, 120),
      cuando: t.ultima_fecha || '',
      ruta: '#/chats/' + encodeURIComponent(t.id)
    });
  }

  items.sort((x, y) => String(y.cuando).localeCompare(String(x.cuando)));
  return { ok: true, cuando: nowIso(), total: items.length, items: items.slice(0, limite) };
}

/* --- Automatizaciones ----------------------------------------------- */

function automationState() {
  const data = sectionOf('automationsData');
  return {
    raw: data,
    list: Array.isArray(data.automations) ? data.automations : [],
    kpis: data.kpis || {},
    options: data.options || {}
  };
}

function automationSave(state, list) {
  const next = Object.assign({}, state.raw, { automations: list });
  next.kpis = Object.assign({}, state.kpis, { activas: list.filter((x) => x.activa).length, total: list.length });
  writeStateSection('automationsData', next);
  return next;
}

/* --- Ventas y alcances -------------------------------------------------- */

function teamState() {
  const data = sectionOf('teamData');
  return { raw: data, members: Array.isArray(data.members) ? data.members : [] };
}

/* Permisos que exige cada herramienta del agente: además de poder usar la IA,
   el usuario necesita la sección (y "editar" o "eliminar" cuando aplica). */
const AI_TOOL_RULES = {
  resumen_negocio: null,
  enviar_audio: null,

  listar_cotizaciones: ['quotes'],
  estado_cotizacion: ['quotes'],
  crear_cotizacion: ['quotes', 'edit'],
  actualizar_cotizacion: ['quotes', 'edit'],
  agregar_concepto_cotizacion: ['quotes', 'edit'],
  enviar_cotizacion: ['quotes', 'edit'],
  eliminar_cotizacion: ['quotes', 'delete'],

  listar_cuentas: ['account'],
  ver_cuenta: ['account'],
  crear_cuenta: ['account', 'edit'],
  actualizar_cuenta: ['account', 'edit'],

  analisis_ventas: ['analytics'],
  listar_equipo: ['analytics'],
  ajustar_meta: ['analytics', 'edit'],

  listar_pipeline: ['pipeline'],
  crear_oportunidad: ['pipeline', 'edit'],
  actualizar_oportunidad: ['pipeline', 'edit'],
  mover_oportunidad: ['pipeline', 'edit'],
  eliminar_oportunidad: ['pipeline', 'delete'],

  listar_conversaciones: ['chats'],
  leer_conversacion: ['chats'],
  responder_conversacion: ['chats', 'edit'],
  actualizar_conversacion: ['chats', 'edit'],
  enviar_whatsapp: ['chats', 'edit'],
  enviar_whatsapp_audio: ['chats', 'edit'],

  listar_bandeja: ['inbox'],

  crear_borrador_correo: ['email'],
  actualizar_borrador: ['email'],
  descartar_borrador: ['email'],
  enviar_borrador: ['email'],
  enviar_correo: ['email'],

  listar_automatizaciones: ['automations'],
  crear_automatizacion: ['automations', 'edit'],
  activar_automatizacion: ['automations', 'edit'],
  eliminar_automatizacion: ['automations', 'delete']
};

async function executeAiTool(name, args, actor) {
  const a = args || {};
  const rule = AI_TOOL_RULES[name];
  if (rule !== undefined && !users.canAccess(actor, rule)) {
    return { ok: false, error: 'Tu usuario no tiene permiso para esa acción' };
  }
  const sesion = actor ? { user: actor } : undefined;
  switch (name) {
    case 'resumen_negocio': {
      const alcance = alcanceCartera(sesion);
      const quotes = db.prepare('SELECT * FROM quotes' + realOnly()).all().map(quoteView)
        .filter((q) => !alcance || alcance.ids.has(String(q.accountId || '')) || alcance.nombres.has(normKey(q.cuenta || '')));
      const accounts = accountsList(a, sesion);
      const analytics = buildAnalytics(sesion).analytics;
      const deals = pipelineDeals(sesion);
      return {
        ok: true,
        clientes: {
          total: accounts.length,
          cartera: round2(analytics.kpis.closed),
          sin_asignar: accounts.filter((c) => !c.ownerId && !c.owner).length,
          en_riesgo: analytics.kpis.riskAccounts
        },
        cotizaciones: { total: quotes.length, valor: round2(quotes.reduce((s, q) => s + q.total, 0)) },
        pipeline: {
          abiertas: deals.filter((d) => !d.won && !d.lost).length,
          ponderado: analytics.kpis.openValue,
          meta: analytics.kpis.meta,
          avance: analytics.kpis.achievedPct
        },
        modo: publicSettings().dry_run ? 'simulacion' : 'real'
      };
    }
    case 'listar_cotizaciones': {
      const limite = Math.min(60, Math.max(1, num(a.limite) || 20));
      const cuentas = normKey(a.cuenta);
      const estado = normKey(a.estado);
      const alcance = alcanceCartera(sesion);
      const rows = db.prepare('SELECT * FROM quotes' + realOnly() + ' ORDER BY created_at DESC').all()
        .filter((q) => !alcance || alcance.ids.has(String(q.account_id || '')) || alcance.nombres.has(normKey(q.cuenta || '')))
        .filter((q) => !cuentas || normKey(q.cuenta).indexOf(cuentas) !== -1)
        .filter((q) => !estado || normKey(q.estado) === estado)
        .slice(0, limite)
        .map((q) => {
          const v = quoteView(q);
          return { id: v.id, numero: v.numero, cuenta: v.cuenta, estado: v.estado, total: v.total };
        });
      return { ok: true, total: rows.length, cotizaciones: rows };
    }
    case 'listar_cuentas': {
      const limite = Math.min(200, Math.max(1, num(a.limite) || 30));
      const q = normKey(a.q);
      const rows = accountsList(a, sesion)
        .filter((c) => !q || normKey([c.nombre, c.industria, c.ciudad, c.contacto].join(' ')).indexOf(q) !== -1)
        .slice(0, limite)
        .map((c) => ({
          id: c.id, nombre: c.nombre, industria: c.industria, ciudad: c.ciudad,
          estado: c.estado, salud: c.salud, contacto: c.contacto
        }));
      return { ok: true, total: rows.length, cuentas: rows };
    }
    case 'analisis_ventas': {
      const por = String(a.agrupar_por || 'estado');
      const accounts = db.prepare('SELECT * FROM accounts' + realOnly()).all();
      const groups = {};
      accounts.forEach((s) => {
        const key = por === 'mes'
          ? String(s.created_at || '').slice(0, 7)
          : (s.estado || 'Sin estado');
        if (!groups[key]) groups[key] = { grupo: key, clientes: 0, valor: 0 };
        groups[key].clientes += 1;
        groups[key].valor = round2(groups[key].valor + (num(s.arr) || 0));
      });
      const list = Object.keys(groups).map((k) => groups[k]).sort((x, y) => y.valor - x.valor);
      return {
        ok: true,
        agrupado_por: por,
        total_clientes: accounts.length,
        total_valor: round2(list.reduce((s2, g) => s2 + g.valor, 0)),
        grupos: list
      };
    }
    case 'crear_borrador_correo': {
      const para = emailer.emailsOf(a.para || a.email).join(', ');
      if (!para) return { ok: false, error: 'Falta el correo del destinatario.' };
      const malo = emailer.emailsOf(para).find((d) => !emailer.isEmail(d));
      if (malo) return { ok: false, error: 'El destinatario no es un correo válido: ' + malo };
      const id = nextEmailId();
      emailInsert({
        id,
        para,
        cc: '',
        contacto: text(a.contacto, 120) || para,
        cuenta: text(a.cuenta, 120),
        account_id: String(a.accountId || a.account_id || ''),
        asunto: text(a.asunto, 200) || '(sin asunto)',
        cuerpo: text(a.cuerpo, 6000),
        estado: 'borrador',
        origen: 'ia',
        secuencia: 'Agente IA',
        paso: '',
        adjuntos: '[]',
        error: '',
        message_id: '',
        creado: nowIso(),
        enviado_at: ''
      });
      return {
        ok: true,
        borrador: id,
        para,
        asunto: text(a.asunto, 200),
        aviso: 'Es un borrador de la Bandeja IA: no se ha enviado. Revísalo y envíalo con enviar_borrador.'
      };
    }
    case 'enviar_audio': {
      const dicho = text(a.texto, 1200);
      if (!dicho) return { ok: false, error: 'Falta el texto del audio.' };
      const keyQwen = qwenVoiceKey();
      if (!keyQwen) {
        return { ok: false, error: 'Para generar audio se necesita la clave de Qwen en Ajustes → Inteligencia artificial.' };
      }
      const cfgVoz = voiceSettings();
      try {
        const audio = await voice.synthesize({
          host: cfgVoz.host,
          apiKey: keyQwen,
          model: cfgVoz.ttsModel,
          voice: text(a.voz, 60) || cfgVoz.voice,
          text: dicho,
          format: 'wav'
        });
        const adjunto = createAttachment({
          scope: 'ai',
          refId: '',
          nombre: 'voz-' + Date.now() + '.wav',
          mime: audio.mime,
          data: 'data:' + audio.mime + ';base64,' + audio.buffer.toString('base64')
        }).attachment;
        return {
          ok: true,
          adjunto,
          aviso: 'Audio generado (' + Math.round(audio.buffer.length / 1024) + ' KB). Ya se puede escuchar en el chat.'
        };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
      }
    }
    case 'enviar_correo': {
      try {
        const res = await enviarCorreo({
          para: a.para || a.email,
          cc: a.cc,
          asunto: a.asunto,
          cuerpo: a.cuerpo,
          cuenta: a.cuenta,
          contacto: a.contacto,
          accountId: a.accountId || a.account_id,
          origen: 'ia'
        });
        return {
          ok: true,
          correo: res.correo,
          simulado: Boolean(res.simulado),
          aviso: res.aviso
        };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
      }
    }
    case 'enviar_whatsapp':
      return enviarWhatsApp({ telefono: a.telefono, mensaje: a.mensaje });
    case 'enviar_whatsapp_audio':
      return enviarWhatsApp({ telefono: a.telefono, audio_url: a.audio_url });

    case 'listar_pipeline':
      return pipelineToolList(a);
    case 'crear_oportunidad':
      return pipelineToolCreate(a);
    case 'mover_oportunidad':
      return pipelineToolMove(a);
    case 'actualizar_oportunidad':
      return pipelineToolUpdate(a);
    case 'eliminar_oportunidad':
      return pipelineToolDelete(a);

    case 'ver_cuenta':
      return accountToolDetail(a);
    case 'crear_cuenta': {
      const res = createAccount(a);
      return { ok: true, cuenta: res.account };
    }
    case 'actualizar_cuenta':
      return accountToolUpdate(a);

    case 'crear_cotizacion':
      return quoteToolCreate(a, sesion);
    case 'agregar_concepto_cotizacion':
      return quoteToolAddItem(a, sesion);
    case 'actualizar_cotizacion': {
      const patch = { id: a.id };
      ['descuento', 'envio', 'moneda', 'validez', 'firmante', 'cuenta'].forEach((field) => {
        if (a[field] !== undefined && a[field] !== '') patch[field] = a[field];
      });
      if (Object.keys(patch).length === 1) return { ok: false, error: 'No hay cambios que guardar' };
      const res = saveQuote(patch);
      return { ok: true, cotizacion: quoteSnapshot(db.prepare('SELECT * FROM quotes WHERE id = ?').get(res.quote.id)) };
    }
    case 'enviar_cotizacion': {
      const res = await sendQuote({ id: a.id, email: a.email, asunto: a.asunto, mensaje: a.mensaje }, actor);
      return { ok: true, cotizacion: quoteSnapshot(db.prepare('SELECT * FROM quotes WHERE id = ?').get(res.quote.id)), para: res.para, aviso: res.aviso };
    }
    case 'estado_cotizacion':
      return quoteToolState(a, actor);
    case 'eliminar_cotizacion': {
      const res = deleteQuote({ id: a.id });
      return { ok: true, eliminada: res.eliminada, numero: res.numero, cuenta: res.cuenta };
    }

    case 'listar_bandeja': {
      const inbox = inboxState();
      const estado = normKey(a.estado);
      const limite = Math.min(60, Math.max(1, num(a.limite) || 20));
      const rows = inbox.emails
        .filter((e) => !estado || normKey(e.estado) === estado)
        .slice(0, limite)
        .map((e) => ({
          id: e.id, contacto: e.contacto, email: e.email, cuenta: e.cuenta,
          asunto: e.asunto, estado: e.estado, creado: e.creado, adjuntos: e.adjuntos_count, error: e.error
        }));
      return { ok: true, total: inbox.emails.length, pendientes: inbox.stats.pending || 0, correos: rows };
    }
    case 'actualizar_borrador': {
      const email = inboxFind(a.id);
      if (!email) return { ok: false, error: 'Correo no encontrado en la Bandeja IA' };
      if (!['borrador', 'aprobado', 'error'].includes(String(email.estado))) {
        return { ok: false, error: 'Solo se pueden editar correos que aún no se han enviado' };
      }
      const fields = {};
      if (a.para !== undefined) {
        const para = emailer.emailsOf(a.para).join(', ');
        const malo = emailer.emailsOf(para).find((d) => !emailer.isEmail(d));
        if (malo) return { ok: false, error: 'El destinatario no es un correo válido: ' + malo };
        fields.para = para;
      }
      if (a.contacto !== undefined) fields.contacto = text(a.contacto, 120);
      if (a.asunto !== undefined) fields.asunto = text(a.asunto, 200);
      if (a.cuerpo !== undefined) fields.cuerpo = text(a.cuerpo, 6000);
      fields.estado = 'borrador';
      fields.error = '';
      const row = emailUpdate(email.id, fields);
      return { ok: true, correo: { id: row.id, para: row.para, asunto: row.asunto, estado: row.estado } };
    }
    case 'enviar_borrador': {
      try {
        const res = await sendDraft({ id: a.id });
        return { ok: true, correo: res.correo, simulado: res.simulated, aviso: res.aviso };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
      }
    }
    case 'descartar_borrador': {
      const email = inboxFind(a.id);
      if (!email) return { ok: false, error: 'Correo no encontrado en la Bandeja IA' };
      emailDelete(email.id);
      return { ok: true, descartado: email.id };
    }

    case 'listar_conversaciones': {
      const chats = chatsState();
      const canal = normKey(a.canal);
      const estado = normKey(a.estado);
      const limite = Math.min(60, Math.max(1, num(a.limite) || 20));
      const rows = chats.threads
        .filter((t) => !canal || normKey(t.canal) === canal)
        .filter((t) => !estado || normKey(t.estado) === estado)
        .slice(0, limite)
        .map(conversationSnapshot);
      return { ok: true, total: chats.threads.length, conversaciones: rows };
    }
    case 'leer_conversacion': {
      const chats = chatsState();
      const thread = conversationRow(chats.threads, a.id);
      const slot = chats.chatThreads[thread ? thread.id : String(a.id || '')];
      if (!thread && !slot) return { ok: false, error: 'Conversación no encontrada' };
      const limite = Math.min(60, Math.max(1, num(a.limite) || 20));
      const messages = ((slot && slot.messages) || []).slice(-limite).map((m) => ({
        fecha: m.fecha, direccion: m.direccion, autor: m.autor, texto: m.texto, estado: m.estado || ''
      }));
      return { ok: true, conversacion: thread ? conversationSnapshot(thread) : null, mensajes: messages };
    }
    case 'responder_conversacion': {
      const chats = chatsState();
      const id = String(a.id || '');
      const thread = conversationRow(chats.threads, id);
      const slot = chats.chatThreads[thread ? thread.id : id];
      if (!slot || !slot.thread) return { ok: false, error: 'Conversación no encontrada' };
      const texto = text(a.texto, 4000);
      if (!texto) return { ok: false, error: 'Escribe el texto de la respuesta' };

      const simulado = publicSettings().dry_run !== false;
      const canal = normKey(slot.thread.canal);
      const destino = canal === 'whatsapp'
        ? String(slot.thread.telefono || '').replace(/[^0-9]/g, '')
        : String(slot.thread.externo_id || slot.thread.handle || '');
      let envio = null;
      if (!simulado) {
        envio = await deliverChatMessage({ canal, destino, texto });
        if (!envio.ok) return { ok: false, error: envio.error };
      }

      const msg = {
        id: 'MSG-' + Date.now().toString(36).toUpperCase(),
        conversationId: slot.thread.id,
        canal: slot.thread.canal,
        direccion: 'saliente',
        autor: 'Agente IA',
        texto,
        adjunto: '',
        externo_msg_id: envio && envio.mensaje_id ? envio.mensaje_id : '',
        estado: simulado ? 'simulado' : 'enviado',
        fecha: nowIso(),
        meta: simulado ? 'Modo simulación: no salió de Meta.' : ''
      };
      slot.messages = Array.isArray(slot.messages) ? slot.messages : [];
      slot.messages.push(msg);
      slot.thread.ultimo = texto.slice(0, 120);
      slot.thread.ultima_fecha = msg.fecha;
      slot.thread.estado = 'abierto';
      slot.thread.no_leidos = 0;
      if (thread) {
        thread.ultimo = msg.texto;
        thread.ultima_fecha = msg.fecha;
        thread.estado = 'abierto';
        thread.no_leidos = 0;
      }
      chatsPersist(chats.data, chats.threads, chats.chatThreads);
      return { ok: true, mensaje: { id: msg.id, estado: msg.estado, canal: msg.canal }, aviso: msg.meta || 'Mensaje enviado.' };
    }
    case 'actualizar_conversacion': {
      const chats = chatsState();
      const thread = conversationRow(chats.threads, a.id);
      if (!thread) return { ok: false, error: 'Conversación no encontrada' };
      const slot = chats.chatThreads[thread.id];
      if (a.estado !== undefined && text(a.estado)) {
        thread.estado = text(a.estado, 30);
        if (slot && slot.thread) slot.thread.estado = thread.estado;
      }
      if (a.asignado !== undefined) {
        thread.asignado = text(a.asignado, 120);
        if (slot && slot.thread) slot.thread.asignado = thread.asignado;
      }
      if (a.account_id !== undefined) {
        const account = a.account_id ? db.prepare('SELECT * FROM accounts WHERE id = ?').get(String(a.account_id)) : null;
        thread.accountId = account ? account.id : '';
        thread.cuenta = account ? account.nombre : '';
        if (slot && slot.thread) {
          slot.thread.accountId = thread.accountId;
          slot.thread.cuenta = thread.cuenta;
        }
      }
      chatsPersist(chats.data, chats.threads, chats.chatThreads);
      return { ok: true, conversacion: conversationSnapshot(thread) };
    }

    case 'listar_automatizaciones': {
      const state = automationState();
      return {
        ok: true,
        total: state.list.length,
        activas: state.list.filter((x) => x.activa).length,
        automatizaciones: state.list.map((x) => ({
          id: x.id, nombre: x.nombre, flujo: x.flujo || '', disparador: x.disparador || '',
          condicion: x.condicion || '', accion: x.accion || '', activa: Boolean(x.activa),
          ejecuciones: num(x.ejecuciones), metrica: x.metrica || ''
        })),
        opciones: state.options
      };
    }
    case 'crear_automatizacion': {
      const state = automationState();
      const nombre = text(a.nombre, 160);
      if (!nombre) return { ok: false, error: 'Escribe el nombre de la secuencia' };
      const next = state.list.length
        ? 'AUT-' + (Math.max(...state.list.map((x) => parseInt(String(x.id).replace(/[^0-9]/g, ''), 10) || 0)) + 1)
        : 'AUT-4001';
      const record = {
        id: next,
        nombre,
        flujo: text(a.flujo, 60) || (Array.isArray(brandSeed().flows) ? brandSeed().flows[0] : '') || 'B2B Ciclo Largo',
        disparador: text(a.disparador, 200) || (state.options.triggers || [])[0] || '',
        condicion: text(a.condicion, 200) || (state.options.tones || [])[0] || '',
        accion: text(a.accion, 200) || (state.options.actions || [])[0] || '',
        activa: a.activa === undefined ? true : Boolean(a.activa),
        cuentas: 0,
        ejecuciones: 0,
        metrica: 'Sin ejecuciones'
      };
      state.list.unshift(record);
      automationSave(state, state.list);
      return { ok: true, automatizacion: record };
    }
    case 'activar_automatizacion': {
      const state = automationState();
      const key = String(a.id || '').toUpperCase();
      const item = state.list.find((x) => String(x.id || '').toUpperCase() === key);
      if (!item) return { ok: false, error: 'Automatización no encontrada' };
      item.activa = Boolean(a.activa);
      automationSave(state, state.list);
      return { ok: true, automatizacion: { id: item.id, nombre: item.nombre, activa: item.activa } };
    }
    case 'eliminar_automatizacion': {
      const state = automationState();
      const key = String(a.id || '').toUpperCase();
      const item = state.list.find((x) => String(x.id || '').toUpperCase() === key);
      if (!item) return { ok: false, error: 'Automatización no encontrada' };
      const rest = state.list.filter((x) => x.id !== item.id);
      automationSave(state, rest);
      return { ok: true, eliminada: item.id, nombre: item.nombre };
    }

    case 'listar_equipo': {
      const board = buildAnalytics(sesion).analytics;
      return {
        ok: true,
        fuente: 'inventario',
        meta_grupal: board.kpis.meta,
        cerrado: board.kpis.closed,
        avance_pct: board.kpis.achievedPct,
        total: board.sellers.length,
        miembros: board.sellers.map((m) => ({
          id: m.id, nombre: m.nombre, rol: m.rol,
          meta: m.meta, logrado: m.logrado, pct: m.pct, envios: m.pedidos
        }))
      };
    }
    case 'ajustar_meta': {
      const team = teamState();
      const meta = Math.max(0, num(a.meta));
      if (!meta) return { ok: false, error: 'Indica la nueva meta (mayor a cero)' };
      const key = String(a.id || '').toUpperCase();
      const nombre = normKey(a.nombre);
      const board = buildAnalytics(sesion).analytics;
      const target = board.sellers.find((m) => String(m.id || '').toUpperCase() === key)
        || (nombre ? board.sellers.find((m) => normKey(m.nombre).indexOf(nombre) !== -1) : null);
      if (!target) return { ok: false, error: 'No encontré a esa persona en el equipo' };
      let member = team.members.find((m) => String(m.id || '').toUpperCase() === String(target.id).toUpperCase())
        || team.members.find((m) => normKey(m.nombre) === normKey(target.nombre));
      if (!member) {
        member = {
          id: target.id, nombre: target.nombre, rol: target.rol || 'Comercial',
          avatar: target.avatar || initialsOf(target.nombre), email: '',
          area: 'ventas', areaLabel: 'Ventas', meta: 0, logrado: 0, pct: 0,
          pedidos: 0, ciudades: 0, abiertas: 0
        };
        team.members.push(member);
      }
      member.meta = meta;
      member.pct = meta > 0 ? round2((num(member.logrado) / meta) * 100) : 0;
      writeStateSection('teamData', Object.assign({}, team.raw, { members: team.members, total: team.members.length }));
      return {
        ok: true,
        miembro: { id: member.id, nombre: member.nombre, meta, logrado: num(member.logrado), pct: member.pct },
        meta_grupal: round2(team.members.reduce((sum, m) => sum + num(m.meta), 0))
      };
    }

    default:
      return { ok: false, error: 'Herramienta desconocida: ' + name };
  }
}

async function aiAgent(payload, session) {
  const p = payload || {};
  const actor = session && session.user;
  const history = Array.isArray(p.history) ? p.history : [];
  const limpio = history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
    .slice(-16)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
  if (!limpio.length) throw new Error('Escribe un mensaje para la IA');

  const cfg = aiConfigRaw();

  // Reparto por tarea: si el mensaje trae una imagen va al proveedor de
  // visión; el resto al rápido o al de análisis según lo que se pida.
  const ids = Array.isArray(p.attachments) ? p.attachments.slice(0, 6) : [];
  const adjuntos = ids.map(attachmentRow).filter(Boolean);
  const hayImagen = adjuntos.some((row) => row.kind === 'imagen');
  const ultimo = ai.messageText(limpio[limpio.length - 1].content);
  const tier = ai.pickTier(ultimo);
  const tarea = hayImagen ? 'vision' : tier;
  const provider = ai.resolveProvider(cfg.routes, cfg.keysSet, tarea);
  const info = ai.providerInfo(provider);
  const apiKey = String(rawSettings()[info.keySetting] || '');
  if (!apiKey) {
    throw new Error('Falta la API key de IA. Cárgala en Ajustes → Inteligencia artificial (proveedor: ' +
      info.label + ').');
  }

  // Adjuntos del chat: documentos, imágenes y audio.
  const notas = [];
  const partes = [];
  const caps = info.caps || {};
  const puedeVer = Boolean(caps.vision);
  const puedePdf = Boolean(caps.pdf);

  for (const row of adjuntos) {
    if (row.kind === 'documento') {
      if (row.ext === 'pdf') {
        if (puedePdf) {
          partes.push({ type: 'document', mime: row.mime, base64: fs.readFileSync(path.join(FILES_DIR, row.id + '.' + row.ext)).toString('base64') });
          notas.push('PDF adjunto: "' + row.nombre + '".');
        } else {
          notas.push('PDF adjunto: "' + row.nombre + '" (el proveedor actual no lee PDF; pide el texto o usa Anthropic).');
        }
      } else {
        const texto = attachmentText(row).slice(0, ATTACH_PROMPT_MAX);
        notas.push('Documento adjunto "' + row.nombre + '":\n' + (texto || '(vacío)'));
      }
    } else if (row.kind === 'imagen') {
      if (puedeVer) {
        partes.push({ type: 'image', mime: row.mime, base64: fs.readFileSync(path.join(FILES_DIR, row.id + '.' + row.ext)).toString('base64') });
        notas.push('Imagen adjunta: "' + row.nombre + '".');
      } else {
        notas.push('Imagen adjunta: "' + row.nombre + '" (el proveedor actual no ve imágenes; asigna esa tarea a OpenAI, Anthropic, Kimi o Qwen).');
      }
    } else if (row.kind === 'audio') {
      const tr = await transcribeAudio(row);
      if (tr.ok && tr.texto) {
        notas.push('Audio adjunto "' + row.nombre + '" (transcripción):\n' + tr.texto.slice(0, ATTACH_PROMPT_MAX));
      } else {
        notas.push('Audio adjunto "' + row.nombre + '": ' + (tr.error || 'no se pudo transcribir.'));
      }
    }
  }

  if (notas.length) {
    const bloque = '\n\n[Adjuntos]\n' + notas.join('\n\n');
    const last = limpio[limpio.length - 1];
    last.content = last.content + bloque;
    if (partes.length) {
      limpio[limpio.length - 1] = {
        role: 'user',
        content: [{ type: 'text', text: last.content }].concat(partes)
      };
    }
  }

  const model = ai.modelFor(provider, tier, cfg.models[provider]);

  // Entorno de datos elegido en el chat: real, simulación o preguntar.
  const entornoPedido = String(p.entorno || '').toLowerCase();
  const entorno = entornoPedido === 'real' || entornoPedido === 'simulacion' ? entornoPedido : '';
  const preguntarEntorno = !entorno;
  const entornoNota = entorno
    ? ' [Entorno de datos activo: ' + (entorno === 'real' ? 'DATOS REALES' : 'DATOS DE SIMULACIÓN') +
      '. Todas las herramientas trabajan solo sobre ese entorno; no menciones el otro.]'
    : ' [Entorno de datos sin definir: en este turno no tienes herramientas. Pregunta al usuario si quiere trabajar con los datos reales o con los de simulación y espera su respuesta.]';

  // Solo se ofrecen al modelo las herramientas que el usuario puede usar.
  const herramientas = preguntarEntorno
    ? []
    : AI_TOOLS.filter((tool) => users.canAccess(actor, AI_TOOL_RULES[tool.name]));

  // El entorno elegido viaja en el contexto asíncrono de esta conversación,
  // así ninguna otra petición del servidor queda afectada.
  const runOpts = {
    provider,
    apiKey,
    model,
    system: AI_SYSTEM + entornoNota,
    history: limpio,
    tools: herramientas,
    executeTool: (name, args) => (entorno
      ? envStore.run(entorno, () => executeAiTool(name, args, actor))
      : executeAiTool(name, args, actor)),
    baseUrl: aiBaseUrl()
  };
  const result = entorno
    ? await envStore.run(entorno, () => ai.runAgent(runOpts))
    : await ai.runAgent(runOpts);

  const steps = result.steps.map((s) => ({
    name: s.name,
    ok: !(s.result && s.result.ok === false),
    detalle: s.result && s.result.error ? s.result.error : ''
  }));
  // Audios generados por la herramienta enviar_audio: el chat los reproduce.
  const audiosGenerados = result.steps
    .map((s) => (s.result && s.result.adjunto) || null)
    .filter(Boolean)
    .slice(0, 3);
  return {
    ok: true,
    reply: result.text,
    adjuntos: audiosGenerados,
    provider,
    providerLabel: info.label,
    model,
    tier,
    tarea,
    entorno: entorno || '',
    askEnv: preguntarEntorno,
    steps,
    // La interfaz recarga los módulos cuando el agente cambió algo.
    changed: steps.some((s) => s.ok && !AI_READONLY_TOOLS.has(s.name)),
    usage: result.usage
  };
}

/** Cliente simulado de la Academia: conversación de rol para practicar ventas. */
async function academiaChat(payload) {
  const p = payload || {};
  const esc = p.escenario && typeof p.escenario === 'object' ? p.escenario : {};
  const campo = (v, max) => String(v || '').trim().slice(0, max);
  const empresa = campo(esc.empresa, 160) || 'una empresa colombiana';
  const contacto = campo(esc.contacto, 120) || 'el gerente';
  const cargo = campo(esc.cargo, 120) || 'gerente';
  const contexto = campo(esc.contexto, 1600);
  const apertura = campo(esc.apertura, 600);
  const history = (Array.isArray(p.history) ? p.history : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
    .slice(-14)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, 1200) }));
  if (!history.length || !history.some((m) => m.role === 'user')) throw new Error('Escribe un mensaje para el cliente');

  const cfg = aiConfigRaw();
  const provider = ai.resolveProvider(cfg.routes, cfg.keysSet, 'fast');
  const info = ai.providerInfo(provider);
  const apiKey = String(rawSettings()[info.keySetting] || '');
  if (!apiKey) throw new Error('Falta la API key de IA. Cárgala en Ajustes → Inteligencia artificial (proveedor: ' + info.label + ').');
  const model = ai.modelFor(provider, 'fast', cfg.models[provider]);

  const system = [
    'Eres un cliente simulado en un juego de rol de capacitación comercial de Fundaserinco (seguridad electrónica, CCTV, control de acceso, redes y soluciones tecnológicas en Colombia).',
    'Nunca digas que eres una IA, un modelo o un asistente. Responde siempre en primera persona y en español, como el contacto indicado.',
    'Tu personaje: ' + contacto + ', ' + cargo + ' de ' + empresa + '.',
    contexto ? 'Contexto y situación real de tu empresa: ' + contexto : '',
    apertura ? 'Tu primer mensaje al comercial fue: ' + apertura : '',
    'Reglas del personaje:',
    '- Eres un comprador ocupado, escéptico pero abierto si el comercial genera confianza. No des toda la información de una vez: entrega un dato o una preocupación por respuesta y espera la siguiente pregunta.',
    '- Si el comercial pregunta por dolor, impacto, alcance, decisor, urgencia o presupuesto, responde con información concreta y coherente con tu contexto (puedes inventar detalles realistas del sector).',
    '- Si el comercial salta directo a precio, promete resultados imposibles, presiona o no escucha, reacciona con cautela o desconfianza, sin ser irrespetuoso.',
    '- Si el comercial hace preguntas abiertas, valida lo que dijiste y propone un siguiente paso concreto (diagnóstico, levantamiento, visita, reunión con fecha o propuesta), muéstrate cada vez más dispuesto a avanzar.',
    '- No ofrezcas precios ni cierres el negocio tú mismo; eres el cliente. No prometas nada en nombre de Fundaserinco.',
    '- Responde en 1 a 3 frases naturales (máximo 65 palabras), sin listas ni viñetas, salvo que sea imprescindible. Mantén el hilo de la conversación.'
  ].filter(Boolean).join('\n');

  const result = await ai.runAgent({ provider, apiKey, model, system, history, tools: [], executeTool: async () => ({ ok: false, error: 'Sin herramientas en este juego' }), baseUrl: aiBaseUrl() });
  const reply = String(result.text || '').trim();
  if (!reply) throw new Error('La IA no devolvió respuesta');
  return { ok: true, reply, provider, model };
}

async function aiTest(payload) {
  const p = payload || {};
  const cfg = aiConfigRaw();
  // Prueba el proveedor elegido para "Conversación general" (o el indicado).
  const provider = ai.PROVIDERS[p.provider] ? String(p.provider) : cfg.provider;
  const info = ai.providerInfo(provider);
  const settings = rawSettings();
  const apiKey = String(settings[info.keySetting] || '');
  if (!apiKey) throw new Error('Falta la API key de IA para ' + info.label);

  const caps = info.caps || {};
  const model = ai.modelFor(provider, 'fast', cfg.models[provider]);
  const prompt = String(p.prompt || 'Confirma en una frase que la conexión funciona y di qué modelo eres.');

  // Qwen tiene un servidor por tipo de plan (pago por uso o suscripción) y la
  // clave solo vale en el suyo, así que se prueban los candidatos y se guarda
  // el que responde.
  const bases = provider === 'qwen'
    ? [aiBaseUrl(settings), ai.QWEN_BASE_TOKEN, ai.QWEN_BASE, ai.QWEN_BASE_CODING].filter(Boolean)
    : [''];
  const probados = [];
  let ultimoError = null;
  let errorClave = null;
  for (const base of bases) {
    if (probados.includes(base)) continue;
    probados.push(base);
    try {
      const res = await ai.callModel({
        provider,
        apiKey,
        model,
        system: 'Responde en español, en una sola frase corta.',
        messages: [{ role: 'user', content: prompt }],
        tools: [],
        baseUrl: base
      });
      if (provider === 'qwen') {
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
          .run('qwen_base_url', base);
      }
      return {
        ok: true,
        provider,
        providerLabel: info.label,
        model,
        baseUrl: base,
        vision: Boolean(caps.vision),
        pdf: Boolean(caps.pdf),
        reply: res.text
      };
    } catch (err) {
      const msg = String((err && err.message) || '');
      ultimoError = err;
      // Se prueban otros servidores solo si el fallo es de credenciales o de
      // ruta; los errores reales del modelo se devuelven tal cual.
      if (!/\b(401|403|404)\b/.test(msg)) throw err;
      if (/\b(401|403)\b/.test(msg) && !errorClave) errorClave = err;
    }
  }
  throw errorClave || ultimoError || new Error('No se pudo probar la IA');
}



/* ------------------------------------------------------------------ */
/* Usuarios (solo super usuario)                                       */
/* ------------------------------------------------------------------ */

function loginLogData(payload, session) {
  if (!session || !session.user || !session.user.super) {
    const err = new Error('Solo el super usuario puede ver el registro de inicios de sesión');
    err.status = 403;
    throw err;
  }
  return loginlog.loginLogData(payload || {});
}

function activityLogData(payload, session) {
  if (!session || !session.user || !session.user.super) {
    const err = new Error('Solo el super usuario puede ver el recorrido de actividad');
    err.status = 403;
    throw err;
  }
  return activitylog.activityLogData(payload || {});
}

function activityTrack(payload, session, meta) {
  return activitylog.track(payload || {}, session && session.user, meta || {});
}

function usersData(payload, session) {
  const list = users.listUsers();
  return {
    ok: true,
    me: session && session.user ? session.user.id : '',
    users: list,
    roles: users.rolesCatalog(),
    sections: users.SECTIONS,
    actions: users.ACTIONS,
    total: list.length,
    activos: list.filter((u) => u.activo).length
  };
}

function createUser(payload) {
  return users.createUser(payload || {});
}

function updateUser(payload, session) {
  const p = Object.assign({}, payload || {});
  p.actorId = session && session.user ? session.user.id : '';
  return users.updateUser(p);
}

function deleteUser(payload, session) {
  const p = Object.assign({}, payload || {});
  p.actorId = session && session.user ? session.user.id : '';
  return users.deleteUser(p);
}

function resetUserPassword(payload) {
  return users.resetUserPassword(payload || {});
}

function saveRole(payload, session) {
  return users.saveRole(payload || {}, session && session.user);
}

function resetRole(payload, session) {
  return users.resetRole(payload || {}, session && session.user);
}

function provisionalPassword(payload) {
  return users.provisionalPassword(payload || {});
}

function changePassword(payload, session) {
  return users.changePassword(payload || {}, session && session.user);
}

/** Cada usuario cambia su propia foto; el super usuario puede editar otras. */
function saveUserAvatar(payload, session) {
  const actor = session && session.user;
  if (!actor) throw new Error('Sesión no válida');
  const p = payload || {};
  const targetId = String(p.userId || actor.id);
  if (targetId !== String(actor.id) && !actor.super) {
    const err = new Error('Solo puedes cambiar tu propia foto de perfil');
    err.status = 403;
    throw err;
  }
  return { ok: true, user: users.saveAvatar(targetId, p.avatar) };
}

/** Apariencia del usuario: se lee del usuario autenticado. */
function userTheme(payload, session) {
  const actor = session && session.user;
  if (!actor) throw new Error('Sesión no válida');
  return { ok: true, tema: actor.tema || {}, fuentes: Object.keys(users.THEME_FONTS), porDefecto: users.THEME_DEFAULT };
}

/** Cualquier usuario puede cambiar su propia apariencia (no requiere permisos). */
function saveUserTheme(payload, session) {
  const actor = session && session.user;
  if (!actor) throw new Error('Sesión no válida');
  const res = users.saveTheme(actor.id, payload && (payload.tema || payload));
  return { ok: true, tema: res.tema };
}

function clearData() {
  db.exec('DELETE FROM account_assignments');
  db.exec('DELETE FROM account_comments');
  db.exec('DELETE FROM client_pipeline');
  db.exec('DELETE FROM account_interactions');
  db.exec('DELETE FROM account_contacts');
  db.exec('DELETE FROM quote_items');
  db.exec('DELETE FROM quotes');
  db.exec('DELETE FROM account_addresses');
  db.exec('DELETE FROM accounts');
  return { ok: true };
}

function health() {
  return {
    ok: true,
    version: VERSION,
    build: BUILD,
    time: nowIso(),
    counts: {
      accounts: Number(db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n),
      quotes: Number(db.prepare('SELECT COUNT(*) AS n FROM quotes').get().n)
    }
  };
}

/* ------------------------------------------------------------------ */
/* Informes, auditoría, CSV, plantillas y recuperación                 */
/* ------------------------------------------------------------------ */

function reportsData(payload, session) {
  const alcance = alcanceCartera(session);
  const extra = alcance ? Object.assign({}, payload || {}, { cuentaIds: [...alcance.ids] }) : payload;
  return ops.clientsReport(extra, realMode());
}

function auditData(payload) {
  return ops.auditList(payload);
}

/* --------------------------- CSV -------------------------------- */

function rowProblems(tipo, row) {
  const t = csvimport.TEMPLATES[tipo];
  const problemas = [];
  for (const col of t.required) {
    if (!String(row[col] || '').trim()) problemas.push('falta ' + col);
  }
  if (row.email && !csvimport.isEmail(row.email)) problemas.push('email inválido');
  if (row.zip && !/^\d{1,6}$/.test(String(row.zip).trim())) problemas.push('código postal inválido');
  return problemas;
}

function accountDuplicate(row) {
  const taxId = String(row.tax_id || '').trim();
  if (taxId) {
    const hit = db.prepare('SELECT id FROM accounts WHERE tax_id = ? AND is_demo = ?').get(taxId, envFlag());
    if (hit) return 'cliente ya existe (tax_id)';
  }
  const hit2 = db.prepare('SELECT id FROM accounts WHERE lower(nombre) = lower(?) AND lower(ciudad) = lower(?) AND is_demo = ?')
    .get(String(row.client_name || '').trim(), String(row.city || '').trim(), envFlag());
  if (hit2) return 'cliente ya existe (nombre + ciudad)';
  return '';
}

function csvPreview(payload) {
  const p = payload || {};
  const tipo = String(p.tipo || '');
  const parsed = csvimport.parseCsv(p.csv);
  csvimport.validate(tipo, parsed);
  const vistos = {};
  const rejects = [];
  const validos = [];
  for (const row of parsed.rows) {
    const problemas = rowProblems(tipo, row);
    if (tipo === 'clientes') {
      const dup = accountDuplicate(row);
      if (dup) problemas.push(dup);
    }
    const llave = tipo === 'clientes'
      ? [row.client_name, row.tax_id, row.city].join('|').toLowerCase()
      : [row.client_name, row.email].join('|').toLowerCase();
    if (vistos[llave]) problemas.push('fila repetida en el archivo');
    vistos[llave] = true;
    if (problemas.length) rejects.push({ fila: row.__fila, motivo: problemas.join('; ') });
    else validos.push(row);
  }
  const rechazosCsv = csvimport.toCsv(['fila', 'motivo'], rejects.map((r) => [r.fila, r.motivo]));
  return {
    tipo,
    total: parsed.rows.length,
    validos: validos.length,
    rechazados: rejects.length,
    rejects,
    rechazosCsv,
    preview: validos.slice(0, 50),
    columns: csvimport.TEMPLATES[tipo].columns
  };
}

let importSeq = 0;
function importAccountRow(row, session) {
  const nombre = text(row.client_name, 200);
  const taxId = text(row.tax_id, 40);
  const email = text(row.email, 160);
  const ciudad = text(row.city, 120);
  const estado = text(row.state, 40).toUpperCase();
  const zip = text(row.zip, 12);
  const direccion = text(row.address_line, 300);
  const existente = taxId
    ? db.prepare('SELECT id FROM accounts WHERE tax_id = ? AND is_demo = ?').get(taxId, envFlag())
    : db.prepare('SELECT id FROM accounts WHERE lower(nombre) = lower(?) AND lower(ciudad) = lower(?) AND is_demo = ?')
      .get(nombre, ciudad, envFlag());
  if (existente) {
    db.prepare('UPDATE accounts SET email = COALESCE(NULLIF(?, \'\'), email), telefono = COALESCE(NULLIF(?, \'\'), telefono) WHERE id = ?')
      .run(email, text(row.phone, 40), existente.id);
    return { actualizado: true, id: existente.id };
  }
  importSeq += 1;
  const id = 'CTE-' + Date.now().toString(36).toUpperCase() + importSeq;
  const tipo = String(row.tipo || 'empresa').toLowerCase() === 'persona' ? 'persona' : 'empresa';
  db.prepare(`INSERT INTO accounts (id, nombre, industria, tamano, direccion, ciudad, estado, zip, contacto,
      telefono, salud, arr, riesgo, owner, owner_id, created_at, is_demo, tax_id, email, tipo, tags, notas)
      VALUES (?, ?, '', '', ?, ?, ?, ?, ?, ?, 60, 0, 'Medio', '', '', ?, ?, ?, ?, ?, '', ?)`).run(
    id, nombre, direccion, ciudad, estado, zip, nombre, text(row.phone, 40), nowIso(), envFlag(),
    taxId, email, tipo, text(row.notes, 500));
  if (direccion) {
    db.prepare(`INSERT INTO account_addresses (id, account_id, tipo, etiqueta, linea1, ciudad, estado, zip, pais, predeterminada, created_at)
      VALUES (?, ?, 'envio', 'Principal', ?, ?, ?, ?, 'Colombia', 1, ?)`)
      .run(id + '-A1', id, direccion, ciudad, estado, zip, nowIso());
  }
  return { creado: true, id };
}

function importProspectRow(row) {
  const { stages } = pipelineState();
  const etapa = pipelineStageFind(stages, row.etapa) || stages[0];
  if (!etapa) throw new Error('No hay etapas de pipeline configuradas');
  if (!Array.isArray(etapa.deals)) etapa.deals = [];
  const deal = {
    id: pipelineNextDealId(stages),
    cuenta: text(row.client_name, 200),
    contacto: text(row.contacto, 160),
    valor: Math.max(0, num(row.valor)),
    etapa: etapa.id,
    probabilidad: num(etapa.conv),
    owner: text(row.owner, 120),
    siguiente_accion: '',
    cierre_estimado: '',
    origen: text(row.origen, 80) || 'Importación CSV',
    notas: text(row.notes, 500)
  };
  etapa.deals.push(deal);
  pipelinePersist(stages);
  return { creado: true, id: deal.id };
}

function csvCommit(payload, session) {
  const p = payload || {};
  const tipo = String(p.tipo || '');
  const preview = csvPreview(p);
  const parsed = csvimport.parseCsv(p.csv);
  const rejects = preview.rejects.slice();
  let creados = 0;
  const keepRows = parsed.rows.filter((row) => !preview.rejects.some((r) => r.fila === row.__fila));
  for (const row of keepRows) {
    try {
      if (tipo === 'clientes') importAccountRow(row, session);
      else if (tipo === 'prospectos') importProspectRow(row);
      else throw new Error('Tipo no soportado');
      creados += 1;
    } catch (err) {
      rejects.push({ fila: row.__fila, motivo: err.message });
    }
  }
  const jobId = 'IMP-' + Date.now().toString(36).toUpperCase();
  db.prepare(`INSERT INTO import_jobs (id, tipo, total, creados, rechazados, detalle, actor, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    jobId, tipo, parsed.rows.length, creados, rejects.length,
    rejects.slice(0, 50).map((r) => `fila ${r.fila}: ${r.motivo}`).join(' | '),
    ops.actorLabel(session && session.user), nowIso());
  ops.logAudit(session && session.user, 'importar', 'csv', jobId, `${tipo}: ${creados} creados, ${rejects.length} rechazados`);
  const rechazosCsv = csvimport.toCsv(['fila', 'motivo'], rejects.map((r) => [r.fila, r.motivo]));
  return { ok: true, jobId, tipo, total: parsed.rows.length, creados, rechazados: rejects.length, rejects, rechazosCsv };
}

function csvTemplateData(payload) {
  return csvimport.template(String((payload && payload.tipo) || 'clientes'));
}

/* ------------------- Plantillas de correo ----------------------- */

function emailTemplatesData() {
  return { templates: transaccional.listTemplates(), ready: transaccional.emailReady(), events: transaccional.eventsList(50) };
}

function saveEmailTemplate(payload, session) {
  const res = transaccional.saveTemplate(payload);
  ops.logAudit(session && session.user, 'editar', 'plantilla', String((payload && payload.key) || ''), '');
  return { ok: true, templates: transaccional.listTemplates() };
}

function emailEventsData(payload) {
  return { events: transaccional.eventsList((payload && payload.limit) || 100) };
}

/* ------------------- Recuperación de contraseña ----------------- */

function requestPasswordReset(payload) {
  const usuario = String((payload && payload.usuario) || '').trim();
  const row = usuario ? users.findByUsername(usuario) : null;
  // Respuesta uniforme para no revelar si el usuario existe.
  if (!row || !row.activo || !row.email || !emailer.isEmail(row.email)) return { ok: true };
  const token = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const expira = new Date(Date.now() + 30 * 60000).toISOString();
  db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(row.id);
  db.prepare('INSERT INTO password_resets (token_hash, user_id, expira, usado, creado) VALUES (?, ?, ?, 0, ?)')
    .run(hash, row.id, expira, nowIso());
  const s = rawSettings();
  if (s.email_from && s.email_pass) {
    const host = s.email_host || 'smtp.gmail.com';
    const portRaw = Number(String(s.email_port || '').trim());
    const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535
      ? portRaw
      : (host.indexOf('smtp.gmail.com') >= 0 ? 465 : 587);
    emailer.sendMail({
      host,
      port,
      user: s.email_user || s.email_from,
      pass: s.email_pass,
      from: s.email_from,
      fromName: s.email_from_name || s.sender_name || s.brand_name || 'Fundaserinco',
      to: row.email,
      subject: 'Recupera tu contraseña · ' + (s.brand_name || 'Fundaserinco CRM'),
      text: `Hola ${row.nombre || row.usuario},\n\nTu código para restablecer la contraseña es:\n\n${token}\n\nVence en 30 minutos. Si no lo solicitaste, ignora este mensaje.`
    }).catch(() => {});
  }
  return { ok: true };
}

function resetPassword(payload) {
  const p = payload || {};
  const token = String(p.token || '').trim();
  const password = String(p.password || '');
  if (password.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres');
  if (!token) throw new Error('Escribe el código recibido');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const row = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(hash);
  if (!row || row.usado || new Date(row.expira).getTime() < Date.now()) {
    throw new Error('El código no es válido o expiró');
  }
  db.prepare('UPDATE users SET password_hash = ?, debe_cambiar = 0, actualizado = ? WHERE id = ?')
    .run(users.hashPassword(password), nowIso(), row.user_id);
  db.prepare('UPDATE password_resets SET usado = 1 WHERE token_hash = ?').run(hash);
  ops.logAudit(null, 'recuperar', 'usuario', row.user_id, 'Restablecimiento con código');
  return { ok: true };
}

/* ------------------- Prospectos: conversión y pérdida -------------- */

function convertProspect(payload, session) {
  const p = payload || {};
  const { stages } = pipelineState();
  const loc = pipelineLocate(stages, p.id);
  if (!loc) throw new Error('Oportunidad no encontrada');
  const deal = loc.deal;
  if (deal.accountId) {
    const existing = db.prepare('SELECT id FROM accounts WHERE id = ?').get(String(deal.accountId));
    if (existing) return { ok: true, accountId: existing.id, yaCliente: true };
  }

  const nombre = text(deal.cuenta, 200);
  if (!nombre) throw new Error('La oportunidad no tiene nombre de cliente');
  let account = db.prepare('SELECT * FROM accounts WHERE lower(nombre) = lower(?) AND is_demo = ?').get(nombre, envFlag());
  let accountId;
  if (account) {
    accountId = account.id;
    if (deal.contacto && !account.contacto) {
      db.prepare('UPDATE accounts SET contacto = ? WHERE id = ?').run(text(deal.contacto, 160), accountId);
    }
  } else {
    accountId = 'CTE-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10);
    db.prepare(`INSERT INTO accounts (id, nombre, industria, tamano, direccion, ciudad, estado, zip, contacto,
        telefono, salud, arr, riesgo, owner, owner_id, created_at, is_demo, tax_id, email, tipo, tags, notas)
        VALUES (?, ?, '', '', '', '', '', '', ?, '', 60, 0, 'Medio', ?, '', ?, ?, '', '', 'empresa', '', ?)`).run(
      accountId, nombre, text(deal.contacto, 160), text(deal.owner, 160), nowIso(), envFlag(),
      'Convertido desde oportunidad ' + String(deal.id || ''));
  }

  deal.accountId = accountId;
  deal.estado = 'ganado';
  deal.convertido_at = nowIso();
  const ganado = pipelineStageFind(stages, 'ganado');
  if (ganado && ganado.id !== loc.stage.id) {
    loc.stage.deals.splice(loc.index, 1);
    if (!Array.isArray(ganado.deals)) ganado.deals = [];
    ganado.deals.push(deal);
    deal.etapa = ganado.id;
  }
  pipelinePersist(stages);
  ops.logAudit(session && session.user, 'convertir', 'oportunidad', String(deal.id || ''), `${nombre} → cliente ${accountId}`);
  return { ok: true, accountId, dealId: deal.id, etapa: deal.etapa };
}

function loseProspect(payload, session) {
  const p = payload || {};
  const motivo = text(p.motivo, 300);
  if (!motivo) throw new Error('Escribe el motivo de la pérdida');
  const { stages } = pipelineState();
  const loc = pipelineLocate(stages, p.id);
  if (!loc) throw new Error('Oportunidad no encontrada');
  const deal = loc.deal;
  deal.estado = 'perdido';
  deal.motivo_perdida = motivo;
  deal.perdido_at = nowIso();
  const perdido = pipelineStageFind(stages, 'perdido');
  if (perdido && perdido.id !== loc.stage.id) {
    loc.stage.deals.splice(loc.index, 1);
    if (!Array.isArray(perdido.deals)) perdido.deals = [];
    perdido.deals.push(deal);
    deal.etapa = perdido.id;
  }
  pipelinePersist(stages);
  ops.logAudit(session && session.user, 'perder', 'oportunidad', String(deal.id || ''), motivo);
  return { ok: true, dealId: deal.id, motivo };
}

/* ------------------- Fase 3: Meta Lead Ads y WhatsApp ------------- */

function metaDataRpc() {
  return meta.metaData();
}

function metaSaveConfig(payload, session) {
  const config = meta.saveConfig(payload);
  ops.logAudit(session && session.user, 'configurar', 'meta_leadads', '', 'owner ' + config.ownerId + ' · autoDeal ' + config.autoDeal);
  return { ok: true, config };
}

async function metaSendTemplate(payload, session) {
  const res = await meta.sendTemplate(payload);
  ops.logAudit(session && session.user, 'enviar', 'wa_template', String(payload && (payload.key || payload.plantilla) || ''), res.estado || '');
  return res;
}

function metaSaveTemplate(payload, session) {
  meta.saveTemplate(payload || {});
  ops.logAudit(session && session.user, 'editar', 'wa_template', String((payload && payload.key) || ''), '');
  return { ok: true, templates: meta.templatesList() };
}

function metaLeadConvert(payload, session) {
  const row = db.prepare('SELECT * FROM meta_leads WHERE id = ?').get(String((payload && payload.id) || ''));
  if (!row) throw new Error('Lead no encontrado');
  if (row.deal_id) {
    const res = convertProspect({ id: row.deal_id }, session);
    if (res && res.accountId) db.prepare("UPDATE meta_leads SET estado = 'cliente' WHERE id = ?").run(row.id);
    return res;
  }
  const acc = createAccount({
    nombre: row.nombre || 'Lead Meta', email: row.email, telefono: row.telefono,
    ciudad: row.ciudad, estado: row.estado_geo, zip: row.zip, contacto: row.nombre, tipo: 'persona'
  }, session);
  db.prepare("UPDATE meta_leads SET estado = 'cliente' WHERE id = ?").run(row.id);
  ops.logAudit(session && session.user, 'convertir', 'meta_lead', row.id, row.email || row.nombre);
  return { ok: true, accountId: acc.account.id };
}

/* ------------------- Fase 4: inteligencia artificial -------------- */

function aiPriorityPanel(payload) {
  return insights.priorityPanel(payload);
}

function aiSaveScoring(payload, session) {
  const res = insights.saveScoring(payload);
  ops.logAudit(session && session.user, 'configurar', 'ia_scoring', '', JSON.stringify(res.weights));
  return res;
}

async function aiClientSummary(payload, session) {
  return insights.clientSummary(payload, session);
}

async function aiDailyBrief(payload, session) {
  return insights.dailyBrief(payload, session);
}

async function aiExtractDocument(payload, session) {
  const res = await insights.extractDocument(payload, session);
  ops.logAudit(session && session.user, 'extraer', 'documento', res.attachmentId, res.generadoConIA ? 'IA' : 'heurístico');
  return res;
}

function aiUsageData() {
  return { usage: insights.usage(), ready: insights.aiReady(), audit: insights.auditList(50) };
}

function aiMarketStudyData() {
  return insights.marketStudyData();
}

/** Genera (con la API de IA configurada) el estudio de mercado de la cartera actual. */
async function aiMarketStudyRun(payload, session) {
  const res = await insights.marketStudy(payload, session, { demo: !realMode() });
  const e = (res && res.estudio) || {};
  ops.logAudit(session && session.user, 'generar', 'estudio_mercado', e.id || '',
    e.generadoConIA ? 'IA ' + (e.proveedor || '') + '/' + (e.modelo || '') : 'determinista (' + (e.motivo || '') + ')');
  return res;
}

function aiSaveLimit(payload, session) {
  const limite = Math.max(0, Math.round(num(payload && payload.limite)));
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('ai_monthly_token_limit', String(limite));
  ops.logAudit(session && session.user, 'configurar', 'ia_limite', '', String(limite));
  return { ok: true, usage: insights.usage() };
}

/** Correo de contacto público para las páginas legales (privacidad y borrado). */
function correoContactoPublico() {
  const s = rawSettings();
  const correo = String(s.email_from || s.owner_email || '').trim();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo) ? correo : 'shoyosb@gmail.com';
}

module.exports = {
  health,
  correoContactoPublico,
  bootstrap,
  accountsList,
  quotesData,
  quoteDetail,
  createQuote,
  addQuoteItem,
  saveQuote,
  sendQuote,
  quoteDraft,
  deleteQuote,
  reportsData,
  auditData,
  csvTemplate: csvTemplateData,
  csvPreview,
  csvCommit,
  emailTemplatesData,
  saveEmailTemplate,
  emailEventsData,
  saveAccountAddress,
  deleteAccountAddress,
  requestPasswordReset,
  resetPassword,
  convertProspect,
  loseProspect,
  metaData: metaDataRpc,
  metaSaveConfig,
  metaSendTemplate,
  metaSaveTemplate,
  metaLeadConvert,
  aiPriorityPanel,
  aiSaveScoring,
  aiClientSummary,
  aiDailyBrief,
  aiExtractDocument,
  aiUsageData,
  aiSaveLimit,
  aiMarketStudyData,
  aiMarketStudyRun,
  pipelineData: pipelineDataRpc,
  saveDeal,
  moveDeal,
  clientPipelineData,
  clientPipelineMove,
  analyticsData,
  citySales: citySalesData,
  saveUserQuotas,
  settingsData,
  saveSettings,
  clearData,
  fileMeta,
  statesData,
  saveState,
  createAccount,
  updateAccount,
  deleteAccount,
  accountDetail,
  saveAccountComment,
  deleteAccountComment,
  assignableUsers,
  updateAccountOwner,
  clientsRepo,
  clientAssign,
  clientGestion,
  clientsHistory,
  agendaData,
  saveMeeting,
  deleteMeeting,
  accountMeetings,
  salaConfigData,
  saveSalaConfig,
  probarSala,
  salaData,
  salaEstado,
  salasAbiertas,
  iniciarSala,
  terminarSala,
  invitarExterno,
  invitablesReunion,
  invitarColaborador,
  admitirInvitado,
  expulsarParticipante,
  registrarAsistencia,
  projectsData,
  saveProject,
  deleteProject,
  libraryData,
  saveLibraryItem,
  deleteLibraryItem,
  demosData,
  realDashboardData,
  realTeamData,
  realMemberProfile,
  realAudienceData,
  realGlobalSearch,
  demoData,
  setAccountsDemo,
  setOperationMode,
  aiConfig,
  aiSaveConfig,
  aiAgent,
  academiaChat,
  aiTest,
  transcribeBuffer,
  emailData,
  emailConfig: emailSettingsView,
  emailSaveConfig,
  emailTest,
  emailSend: enviarCorreo,
  emailDraft,
  inboxData,
  saveDraft,
  sendDraft,
  discardDraft,
  approveAllDrafts,
  processEmailQueue,
  createAttachment,
  deleteAttachment,
  attachmentsFor,
  legalDocsData,
  uploadLegalDoc,
  deleteLegalDoc,
  webhookVerify,
  webhookReceive,
  webhookInfo,
  webhookSelfTest,
  clearWebhookEvents,
  chatsWebhookInfo,
  chatArchive,
  chatDelete,
  chatDeleteMessage,
  notificacionesData,
  metaTestConnection,
  waEmbeddedSignup,
  deliverChatMessage,
  usersData,
  loginLogData,
  activityLogData,
  activityTrack,
  createUser,
  updateUser,
  deleteUser,
  resetUserPassword,
  saveRole,
  resetRole,
  provisionalPassword,
  changePassword,
  saveUserAvatar,
  userTheme,
  saveUserTheme
};
