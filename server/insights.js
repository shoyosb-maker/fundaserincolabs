'use strict';

/**
 * Fase 4 — Inteligencia artificial aplicada al CRM.
 *
 * Prioriza oportunidades con un scoring configurable, resume historiales,
 * arma el resumen diario, extrae datos de documentos y deja trazabilidad y
 * límites de uso. Si no hay proveedor de IA configurado, entrega resultados
 * deterministas para que el módulo siga siendo útil.
 */

const { db } = require('./db');
const ai = require('./ai');

function nowIso() {
  return new Date().toISOString();
}

function readSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row && row.value !== undefined && row.value !== null ? row.value : (fallback || '');
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function daysBetween(fromIso, toIso) {
  const a = new Date(fromIso);
  const b = new Date(toIso);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/* ------------------------------------------------------------------ */
/* Scoring configurable de oportunidades                              */
/* ------------------------------------------------------------------ */

const DEFAULT_WEIGHTS = { etapa: 0.4, valor: 0.25, probabilidad: 0.2, urgencia: 0.15 };

function scoringWeights() {
  try {
    const parsed = JSON.parse(readSetting('ai_scoring_weights', ''));
    const w = Object.assign({}, DEFAULT_WEIGHTS, parsed || {});
    const total = w.etapa + w.valor + w.probabilidad + w.urgencia;
    if (!(total > 0)) return Object.assign({}, DEFAULT_WEIGHTS);
    const norm = {};
    Object.keys(w).forEach((k) => { norm[k] = round2(w[k] / total); });
    return norm;
  } catch (err) {
    return Object.assign({}, DEFAULT_WEIGHTS);
  }
}

function saveScoring(payload) {
  const p = payload || {};
  const w = {
    etapa: Math.max(0, num(p.etapa)),
    valor: Math.max(0, num(p.valor)),
    probabilidad: Math.max(0, num(p.probabilidad)),
    urgencia: Math.max(0, num(p.urgencia))
  };
  if (!(w.etapa + w.valor + w.probabilidad + w.urgencia > 0)) throw new Error('Los pesos deben sumar más de cero');
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('ai_scoring_weights', JSON.stringify(w));
  return { ok: true, weights: scoringWeights() };
}

function pipelineDeals() {
  const row = db.prepare("SELECT value FROM app_state WHERE key = 'pipelineData'").get();
  if (!row) return [];
  let data;
  try { data = JSON.parse(row.value); } catch (err) { return []; }
  const out = [];
  (data.stages || []).forEach((st) => (st.deals || []).forEach((d) => {
    out.push(Object.assign({}, d, { etapa: st.id, etapaNombre: st.name, conv: num(st.conv) }));
  }));
  return out.filter((d) => !d.estado || d.estado === 'abierto');
}

function urgencyScore(cierre) {
  if (!cierre) return 30;
  const dias = daysBetween(nowIso(), cierre);
  if (dias === null) return 30;
  if (dias < 0) return 100;
  if (dias <= 3) return 100;
  if (dias <= 7) return 80;
  if (dias <= 14) return 60;
  if (dias <= 30) return 40;
  return 20;
}

function scoreDeals() {
  const weights = scoringWeights();
  const deals = pipelineDeals();
  const maxValor = deals.reduce((m, d) => Math.max(m, num(d.valor)), 0) || 1;
  return deals.map((d) => {
    const etapa = num(d.conv) || num(d.probabilidad);
    const valor = (num(d.valor) / maxValor) * 100;
    const prob = num(d.probabilidad);
    const urg = urgencyScore(d.cierre_estimado);
    const score = round2(weights.etapa * etapa + weights.valor * valor + weights.probabilidad * prob + weights.urgencia * urg);
    return {
      id: d.id,
      cuenta: d.cuenta || '',
      contacto: d.contacto || '',
      etapa: d.etapaNombre || d.etapa || '',
      valor: num(d.valor),
      probabilidad: prob,
      owner: d.owner || '',
      siguienteAccion: d.siguiente_accion || '',
      cierreEstimado: d.cierre_estimado || '',
      score: Math.max(0, Math.min(100, score)),
      motivo: 'etapa ' + etapa + ' · valor ' + Math.round(valor) + '% · probabilidad ' + prob + '% · urgencia ' + urg
    };
  }).sort((a, b) => b.score - a.score);
}

function priorityPanel(payload) {
  const limite = Math.min(50, Math.max(1, Math.round(num(payload && payload.limite) || 10)));
  const all = scoreDeals();
  return {
    weights: scoringWeights(),
    total: all.length,
    top: all.slice(0, limite),
    promedio: all.length ? round2(all.reduce((s, d) => s + d.score, 0) / all.length) : 0,
    altaPrioridad: all.filter((d) => d.score >= 70).length
  };
}

/* ------------------------------------------------------------------ */
/* Llamadas a IA con límites y trazabilidad                           */
/* ------------------------------------------------------------------ */

function monthPrefix() {
  return new Date().toISOString().slice(0, 7);
}

function usage() {
  const prefix = monthPrefix();
  const row = db.prepare("SELECT COALESCE(SUM(tokens),0) AS tokens, COUNT(*) AS llamadas FROM ai_audit WHERE substr(ts,1,7) = ?").get(prefix);
  const limite = Math.max(0, num(readSetting('ai_monthly_token_limit', '0')));
  const tokens = Number(row.tokens) || 0;
  return {
    mes: prefix,
    tokens,
    llamadas: Number(row.llamadas) || 0,
    limite,
    restante: limite > 0 ? Math.max(0, limite - tokens) : null,
    excedido: limite > 0 && tokens >= limite
  };
}

function aiReady() {
  const s = readSetting('ai_provider', 'deepseek') || 'deepseek';
  const info = ai.providerInfo(s);
  return Boolean(String(readSetting(info.keySetting, '')).trim());
}

function audit(entry) {
  try {
    db.prepare(`INSERT INTO ai_audit (proposito, proveedor, modelo, ok, tokens, ms, actor, detalle, ts)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      String(entry.proposito || ''), String(entry.proveedor || ''), String(entry.modelo || ''),
      entry.ok ? 1 : 0, Math.round(num(entry.tokens)), Math.round(num(entry.ms)),
      String(entry.actor || ''), String(entry.detalle || '').slice(0, 500), nowIso());
  } catch (err) {
    console.error('ai_audit:', err.message);
  }
}

/**
 * Ejecuta una consulta a la IA respetando el límite mensual de tokens.
 * Devuelve { ok, text } o { ok:false, reason } sin lanzar nunca.
 */
async function aiCall(purpose, system, userContent, actor) {
  const u = usage();
  if (u.excedido) return { ok: false, reason: 'limite' };
  if (!aiReady()) return { ok: false, reason: 'sin_proveedor' };

  const provider = readSetting('ai_provider', 'deepseek') || 'deepseek';
  const info = ai.providerInfo(provider);
  const apiKey = String(readSetting(info.keySetting, '')).trim();
  const tier = purpose === 'extraccion' ? 'fast' : 'smart';
  const model = ai.modelFor(provider, tier, {
    fast: readSetting('ai_model_fast', ''),
    smart: readSetting('ai_model_smart', '')
  });
  const baseUrl = provider === 'qwen' ? ai.qwenBase(apiKey, readSetting('qwen_base_url', '')) : '';
  const started = Date.now();
  try {
    const res = await ai.callModel({
      provider,
      apiKey,
      model,
      baseUrl,
      system,
      messages: [{ role: 'user', content: String(userContent) }]
    });
    const texto = ai.messageText(res) || '';
    const tokens = Math.round((String(system).length + String(userContent).length + texto.length) / 4);
    audit({ proposito: purpose, proveedor: provider, modelo: model, ok: true, tokens, ms: Date.now() - started, actor: actor && (actor.nombre || actor.usuario), detalle: '' });
    return { ok: true, text: texto, model };
  } catch (err) {
    audit({ proposito: purpose, proveedor: provider, modelo: model, ok: false, tokens: 0, ms: Date.now() - started, actor: actor && (actor.nombre || actor.usuario), detalle: err.message });
    return { ok: false, reason: 'error', error: err.message };
  }
}

/* ------------------------------------------------------------------ */
/* Resumen de cliente y resumen diario                                */
/* ------------------------------------------------------------------ */

function accountContext(accountId) {
  const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(String(accountId || ''));
  if (!acc) throw new Error('Cuenta no encontrada');
  const orders = db.prepare('SELECT estado, producto, cantidad, precio, fecha_compromiso, created_at FROM custom_orders WHERE account_id = ? OR cuenta = ? ORDER BY created_at DESC LIMIT 20')
    .all(acc.id, acc.nombre);
  const shipments = db.prepare('SELECT serie, estado, destino, transportista, created_at FROM shipments WHERE account_id = ? OR cuenta = ? ORDER BY created_at DESC LIMIT 20')
    .all(acc.id, acc.nombre);
  const quotes = db.prepare('SELECT numero, estado, descuento, envio, created_at FROM quotes WHERE account_id = ? OR cuenta = ? ORDER BY created_at DESC LIMIT 10')
    .all(acc.id, acc.nombre);
  const emails = db.prepare('SELECT asunto, estado, creado FROM emails WHERE account_id = ? OR cuenta = ? ORDER BY creado DESC LIMIT 10')
    .all(acc.id, acc.nombre);
  const deals = pipelineDeals().filter((d) => d.accountId === acc.id || (d.cuenta || '').toLowerCase() === acc.nombre.toLowerCase());
  return { acc, orders, shipments, quotes, emails, deals };
}

function deterministicClientSummary(ctx) {
  const { acc, orders, shipments, quotes, deals } = ctx;
  const abiertos = orders.filter((o) => o.estado !== 'Enviado' && o.estado !== 'Cancelado');
  const entregados = shipments.filter((s) => s.estado === 'Entregado').length;
  const enCurso = shipments.filter((s) => ['Registrado', 'Alistado', 'Despachado', 'En tránsito', 'En reparto'].includes(s.estado)).length;
  const valorDeals = deals.reduce((s, d) => s + num(d.valor), 0);
  const lineas = [
    `${acc.nombre}${acc.ciudad ? ' · ' + acc.ciudad + (acc.estado ? ', ' + acc.estado : '') : ''}.`,
    `Pedidos: ${orders.length} (${abiertos.length} abiertos).`,
    `Envíos: ${shipments.length} (${entregados} entregados, ${enCurso} en curso).`,
    `Cotizaciones: ${quotes.length}. Oportunidades abiertas: ${deals.length} por ${valorDeals.toFixed(2)}.`
  ];
  return lineas.join('\n');
}

async function clientSummary(payload, session) {
  const ctx = accountContext(payload && (payload.accountId || payload.id));
  const fallback = deterministicClientSummary(ctx);
  const contexto = JSON.stringify({
    cuenta: ctx.acc.nombre, industria: ctx.acc.industria, ciudad: ctx.acc.ciudad,
    pedidos: ctx.orders, envios: ctx.shipments, cotizaciones: ctx.quotes, correos: ctx.emails,
    oportunidades: ctx.deals.map((d) => ({ cuenta: d.cuenta, etapa: d.etapaNombre, valor: d.valor, probabilidad: d.probabilidad, siguiente: d.siguiente_accion }))
  });
  const res = await aiCall('resumen_cliente',
    'Eres analista comercial. Resume en 5 viñetas el historial del cliente y termina con una próxima acción concreta. Español neutro, sin inventar datos.',
    contexto, session && session.user);
  return {
    accountId: ctx.acc.id,
    nombre: ctx.acc.nombre,
    resumen: res.ok ? res.text : fallback,
    generadoConIA: res.ok,
    motivo: res.ok ? '' : (res.reason || 'fallback')
  };
}

async function dailyBrief(payload, session) {
  const panel = priorityPanel({ limite: 6 });
  const pendientes = db.prepare("SELECT COUNT(*) AS n FROM shipments WHERE estado IN ('Registrado','Alistado','Despachado')").get().n;
  const novedad = db.prepare("SELECT COUNT(*) AS n FROM shipments WHERE estado = 'Con novedad'").get().n;
  const atrasados = db.prepare("SELECT COUNT(*) AS n FROM custom_orders WHERE estado NOT IN ('Enviado','Cancelado') AND fecha_compromiso <> '' AND fecha_compromiso < ?").get(nowIso().slice(0, 10)).n;
  const fallback = [
    `Prioridades: ${panel.altaPrioridad} oportunidades en alta prioridad de ${panel.total}.`,
    `Bodega: ${pendientes} paquetes en custodia, ${novedad} con novedad.`,
    `Pedidos atrasados: ${atrasados}.`
  ].join('\n');
  const contexto = JSON.stringify({ top: panel.top, pendientes, novedad, atrasados });
  const res = await aiCall('resumen_diario',
    'Eres jefe de operaciones. Escribe un resumen diario breve (máx. 6 viñetas) con las prioridades del día y una próxima acción por cada una. Español neutro.',
    contexto, session && session.user);
  return {
    resumen: res.ok ? res.text : fallback,
    generadoConIA: res.ok,
    motivo: res.ok ? '' : (res.reason || 'fallback'),
    datos: { panel: panel.top, pendientes, novedad, atrasados }
  };
}

/* ------------------------------------------------------------------ */
/* Extracción estructurada de documentos                              */
/* ------------------------------------------------------------------ */

function heuristicExtract(texto) {
  const t = String(texto || '');
  const tracking = (t.match(/\b\d{20,22}\b/) || t.match(/1Z[0-9A-Z]{16}/) || [''])[0];
  const monto = (t.match(/(?:\$|USD)\s?([\d.,]+)/) || t.match(/\b([\d]{1,3}(?:[.,]\d{3})*(?:[.,]\d{2}))\b/) || ['', ''])[1];
  const fecha = (t.match(/\b(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})\b/) || [''])[0];
  let tipo = 'documento';
  if (/gu[ií]a|tracking|waybill/i.test(t)) tipo = 'guia';
  else if (/factura|invoice/i.test(t)) tipo = 'factura';
  else if (/comprobante|receipt|pago/i.test(t)) tipo = 'comprobante';
  return { tipo, numero: tracking || '', fecha, monto: monto || '', transportista: /usps/i.test(t) ? 'USPS' : (/ups/i.test(t) ? 'UPS' : ''), confianza: 0.4 };
}

async function extractDocument(payload, session) {
  const id = String((payload && (payload.attachmentId || payload.id)) || '');
  const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
  if (!row) throw new Error('Adjunto no encontrado');
  const texto = String(row.extracted || '').trim();
  if (!texto) throw new Error('El documento no tiene texto extraído todavía');
  const res = await aiCall('extraccion',
    'Extrae datos y responde SOLO con JSON válido con las claves: tipo (guia|factura|comprobante|documento), numero, fecha (YYYY-MM-DD o vacío), monto, transportista, remitente, destinatario, confianza (0 a 1). No inventes.',
    texto.slice(0, 6000), session && session.user);
  if (res.ok) {
    try {
      const limpio = res.text.replace(/```json/gi, '').replace(/```/g, '').trim();
      const json = JSON.parse(limpio);
      return { attachmentId: id, datos: json, generadoConIA: true, texto };
    } catch (err) { /* cae al heurístico */ }
  }
  return { attachmentId: id, datos: heuristicExtract(texto), generadoConIA: false, texto };
}

function auditList(limit) {
  return db.prepare('SELECT * FROM ai_audit ORDER BY ts DESC LIMIT ?').all(Math.min(200, Number(limit) || 50));
}

module.exports = {
  scoringWeights,
  saveScoring,
  scoreDeals,
  priorityPanel,
  usage,
  clientSummary,
  dailyBrief,
  extractDocument,
  auditList,
  aiReady
};
