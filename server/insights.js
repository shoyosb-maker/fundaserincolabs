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
    // callModel devuelve { text }, no el contenido crudo del mensaje.
    const texto = String((res && res.text) || '').trim();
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
  const cartera = db.prepare(`SELECT user_nombre, created_at, removed_at FROM account_assignments
      WHERE account_id = ? ORDER BY created_at DESC`).all(acc.id);
  const quotes = db.prepare('SELECT numero, estado, descuento, envio, created_at FROM quotes WHERE account_id = ? OR cuenta = ? ORDER BY created_at DESC LIMIT 10')
    .all(acc.id, acc.nombre);
  const emails = db.prepare('SELECT asunto, estado, creado FROM emails WHERE account_id = ? OR cuenta = ? ORDER BY creado DESC LIMIT 10')
    .all(acc.id, acc.nombre);
  const deals = pipelineDeals().filter((d) => d.accountId === acc.id || (d.cuenta || '').toLowerCase() === acc.nombre.toLowerCase());
  return { acc, cartera, quotes, emails, deals };
}

function deterministicClientSummary(ctx) {
  const { acc, cartera, quotes, deals } = ctx;
  const activos = cartera.filter((c) => !c.removed_at).map((c) => c.user_nombre);
  const abiertas = quotes.filter((q) => q.estado !== 'enviada').length;
  const valorDeals = deals.reduce((s, d) => s + num(d.valor), 0);
  const lineas = [
    `${acc.nombre}${acc.ciudad ? ' · ' + acc.ciudad + (acc.estado ? ', ' + acc.estado : '') : ''}.`,
    `Cartera: ${num(acc.arr).toFixed(2)} · salud ${num(acc.salud)} · riesgo ${acc.riesgo || 'sin evaluar'}.`,
    `Comerciales asignados: ${activos.length ? activos.join(', ') : 'sin asignar'}.`,
    `Cotizaciones: ${quotes.length} (${abiertas} en borrador).`,
    `Oportunidades abiertas: ${deals.length} por ${valorDeals.toFixed(2)}.`
  ];
  return lineas.join('\n');
}

async function clientSummary(payload, session) {
  const ctx = accountContext(payload && (payload.accountId || payload.id));
  const fallback = deterministicClientSummary(ctx);
  const contexto = JSON.stringify({
    cuenta: ctx.acc.nombre, industria: ctx.acc.industria, ciudad: ctx.acc.ciudad,
    arr: num(ctx.acc.arr), salud: num(ctx.acc.salud), riesgo: ctx.acc.riesgo,
    cartera: ctx.cartera.map((c) => ({ comercial: c.user_nombre, desde: c.created_at, hasta: c.removed_at || '' })),
    cotizaciones: ctx.quotes, correos: ctx.emails,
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
  const sinAsignar = db.prepare(`SELECT COUNT(*) AS n FROM accounts a
      WHERE NOT EXISTS (SELECT 1 FROM account_assignments aa WHERE aa.account_id = a.id AND aa.removed_at = '')`)
    .get().n;
  const enRiesgo = db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE salud > 0 AND salud < 70').get().n;
  const cotizaciones = db.prepare("SELECT COUNT(*) AS n FROM quotes WHERE estado <> 'enviada'").get().n;
  const fallback = [
    `Prioridades: ${panel.altaPrioridad} oportunidades en alta prioridad de ${panel.total}.`,
    `Cartera: ${sinAsignar} clientes sin comercial, ${enRiesgo} en riesgo.`,
    `Cotizaciones abiertas: ${cotizaciones}.`
  ].join('\n');
  const contexto = JSON.stringify({ top: panel.top, sinAsignar, enRiesgo, cotizaciones });
  const res = await aiCall('resumen_diario',
    'Eres jefe comercial. Escribe un resumen diario breve (máx. 6 viñetas) con las prioridades del día y una próxima acción por cada una. Español neutro.',
    contexto, session && session.user);
  return {
    resumen: res.ok ? res.text : fallback,
    generadoConIA: res.ok,
    motivo: res.ok ? '' : (res.reason || 'fallback'),
    datos: { panel: panel.top, sinAsignar, enRiesgo, cotizaciones }
  };
}

/* ------------------------------------------------------------------ */
/* Extracción estructurada de documentos                              */
/* ------------------------------------------------------------------ */

function heuristicExtract(texto) {
  const t = String(texto || '');
  const numero = (t.match(/\b\d{6,22}\b/) || t.match(/1Z[0-9A-Z]{16}/) || [''])[0];
  const monto = (t.match(/(?:\$|USD)\s?([\d.,]+)/) || t.match(/\b([\d]{1,3}(?:[.,]\d{3})*(?:[.,]\d{2}))\b/) || ['', ''])[1];
  const fecha = (t.match(/\b(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})\b/) || [''])[0];
  let tipo = 'documento';
  if (/factura|invoice/i.test(t)) tipo = 'factura';
  else if (/comprobante|receipt|pago/i.test(t)) tipo = 'comprobante';
  return { tipo, numero, fecha, monto: monto || '', confianza: 0.4 };
}

async function extractDocument(payload, session) {
  const id = String((payload && (payload.attachmentId || payload.id)) || '');
  const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
  if (!row) throw new Error('Adjunto no encontrado');
  const texto = String(row.extracted || '').trim();
  if (!texto) throw new Error('El documento no tiene texto extraído todavía');
  const res = await aiCall('extraccion',
    'Extrae datos y responde SOLO con JSON válido con las claves: tipo (factura|comprobante|documento), numero, fecha (YYYY-MM-DD o vacío), monto, remitente, destinatario, confianza (0 a 1). No inventes.',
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

/* ------------------------------------------------------------------ */
/* Estudio de mercado de la cartera de clientes                       */
/* ------------------------------------------------------------------ */

const MARKET_STATE_KEY = 'ai_market_study';

const MARKET_STUDY_PROMPT = [
  'Eres analista de mercado senior, especializado en B2B en Colombia.',
  'Contexto de la empresa: Fundaserinco, soluciones integrales de ingeniería y tecnología con sede en Pereira, Colombia.',
  'Elabora un ESTUDIO DE MERCADO de la cartera actual de clientes de la empresa usando EXCLUSIVAMENTE los datos agregados que recibes en JSON.',
  'Reglas obligatorias:',
  '1) No inventes cifras, empresas, competidores, tamaños de mercado externos ni fuentes que no aparezcan en los datos. Si falta información, dilo explícitamente.',
  '2) Distingue hechos (cifras del JSON) de hipótesis o recomendaciones; marca las hipótesis como tales.',
  '3) Usa Markdown simple: títulos con ## y ###, viñetas con -, negritas con **texto**. No uses tablas.',
  '4) Español neutro, claro y profesional; máximo 900 palabras.',
  'Estructura obligatoria:',
  '## Resumen ejecutivo (de 3 a 5 viñetas con los hallazgos clave)',
  '## Tamaño y composición de la cartera',
  '## Segmentos por tipo de relación e industria',
  '## Distribución geográfica',
  '## Calidad de los datos y contactabilidad',
  '## Actividad comercial histórica',
  '## Oportunidades de mercado y focos comerciales',
  '## Riesgos y limitaciones del análisis',
  '## Recomendaciones accionables (de 5 a 7 viñetas concretas)'
].join(' ');

function listaSemi(valor) {
  return String(valor || '').split(';').map((s) => s.trim()).filter(Boolean);
}

function sumar(mapa, clave, cantidad) {
  const k = String(clave === undefined || clave === null ? '' : clave).trim();
  if (!k) return;
  mapa[k] = (mapa[k] || 0) + (cantidad === undefined ? 1 : cantidad);
}

function topLista(mapa, limite) {
  const arr = Object.keys(mapa).map((k) => ({ nombre: k, cantidad: mapa[k] }));
  arr.sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es'));
  return limite ? arr.slice(0, limite) : arr;
}

function porcentaje(parte, total) {
  return total ? Math.round((parte / total) * 1000) / 10 : 0;
}

/** Agrupa ubicaciones ignorando mayúsculas y tildes (BOGOTA / Bogotá / Bogotá). */
function normalizarUbicacion(valor) {
  return String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function sumarGrupo(mapa, valor) {
  const raw = String(valor || '').trim();
  const key = normalizarUbicacion(raw);
  if (!key) return;
  if (!mapa[key]) mapa[key] = { total: 0, variantes: {} };
  mapa[key].total += 1;
  mapa[key].variantes[raw] = (mapa[key].variantes[raw] || 0) + 1;
}

function topGrupo(mapa, limite) {
  const arr = Object.keys(mapa).map((k) => {
    const g = mapa[k];
    const mejor = Object.keys(g.variantes).sort((a, b) => g.variantes[b] - g.variantes[a] || a.localeCompare(b, 'es'))[0];
    return { nombre: mejor, cantidad: g.total };
  });
  arr.sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es'));
  return limite ? arr.slice(0, limite) : arr;
}

function fmtNum(n) {
  return Math.round(Number(n) || 0).toLocaleString('es-CO');
}

/** Agregados de la cartera para el estudio de mercado (sin datos personales). */
function buildMarketContext(demo) {
  const flag = demo ? 1 : 0;
  const cuentas = db.prepare(`SELECT industria, ciudad, estado, estado_cliente, clasificacion, tipo_relacion,
      tags, gestion, sitio_web, tax_id, celulares, correos, telefono, email, contacto, direccion,
      num_origenes, num_conversaciones, notas, fuentes, alertas FROM accounts WHERE is_demo = ?`).all(flag);
  const total = cuentas.length;
  const ctx = { generado: nowIso(), entorno: demo ? 'simulacion' : 'real', totalClientes: total };
  if (!total) return ctx;

  const clases = { A: 0, B: 0, C: 0, D: 0, sinClasificar: 0 };
  const estados = {};
  const tipos = {};
  const industrias = {};
  const deptos = {};
  const ciudades = {};
  const fuentes = {};
  let sinDepartamento = 0;
  let sinCiudad = 0;
  const cob = {
    conIndustria: 0, conNIT: 0, conSitioWeb: 0, conTelefono: 0, conCorreo: 0, conContacto: 0,
    conDireccion: 0, conCiudad: 0, conDepartamento: 0, conGestion: 0, conConversaciones: 0, conAlertas: 0
  };
  let frios = 0;
  let trabajados = 0;
  let conMultiplesFuentes = 0;
  let totalOrigenes = 0;
  let enDirectorioEje2020 = 0;
  let prospectosDirectorio = 0;
  let alertasCelular = 0;
  let alertasDuplicado = 0;

  for (const a of cuentas) {
    if (String(a.gestion || '') === 'trabajado') trabajados += 1; else frios += 1;

    const clase = String(a.clasificacion || '').trim().toUpperCase();
    if (clases[clase] !== undefined && clase !== 'sinClasificar') clases[clase] += 1; else clases.sinClasificar += 1;

    const estado = String(a.estado_cliente || '').trim();
    if (!estado) sumar(estados, 'Sin dato');
    else listaSemi(estado).forEach((e) => sumar(estados, e));

    const cats = listaSemi(a.tipo_relacion);
    if (cats.length) cats.forEach((c) => sumar(tipos, c)); else sumar(tipos, 'Sin tipo de relación');
    const inds = listaSemi(a.industria);
    if (inds.length) inds.forEach((i) => sumar(industrias, i)); else sumar(industrias, 'Sin industria registrada');
    const deps = listaSemi(a.estado);
    if (deps.length) deps.forEach((d) => sumarGrupo(deptos, d)); else sinDepartamento += 1;
    const cius = listaSemi(a.ciudad);
    if (cius.length) cius.forEach((c) => sumarGrupo(ciudades, c)); else sinCiudad += 1;
    listaSemi(a.fuentes).forEach((f) => sumar(fuentes, f));

    const tieneIndustria = inds.length > 0;
    const tieneNIT = Boolean(String(a.tax_id || '').trim());
    const tieneWeb = Boolean(String(a.sitio_web || '').trim());
    const tieneTel = Boolean(String(a.telefono || a.celulares || '').trim());
    const tieneCorreo = Boolean(String(a.email || a.correos || '').trim());
    const tieneContacto = Boolean(String(a.contacto || '').trim());
    const tieneDireccion = Boolean(String(a.direccion || '').trim());
    const tieneCiudad = cius.length > 0;
    const tieneDep = deps.length > 0;
    const tieneNotas = Boolean(String(a.notas || '').trim());
    const numConv = num(a.num_conversaciones);
    const tieneAlertas = Boolean(String(a.alertas || '').trim());

    if (tieneIndustria) cob.conIndustria += 1;
    if (tieneNIT) cob.conNIT += 1;
    if (tieneWeb) cob.conSitioWeb += 1;
    if (tieneTel) cob.conTelefono += 1;
    if (tieneCorreo) cob.conCorreo += 1;
    if (tieneContacto) cob.conContacto += 1;
    if (tieneDireccion) cob.conDireccion += 1;
    if (tieneCiudad) cob.conCiudad += 1;
    if (tieneDep) cob.conDepartamento += 1;
    if (tieneNotas) cob.conGestion += 1;
    if (numConv > 0 || tieneNotas) cob.conConversaciones += 1;
    if (tieneAlertas) cob.conAlertas += 1;

    const origenes = num(a.num_origenes);
    totalOrigenes += origenes;
    if (origenes > 1) conMultiplesFuentes += 1;

    const texto = String(a.alertas || '');
    if (/celular por confirmar/i.test(texto)) alertasCelular += 1;
    if (/posible duplicado/i.test(texto)) alertasDuplicado += 1;
    const etiquetas = String(a.tags || '');
    if (/Directorio Eje Cafetero 2020/i.test(etiquetas)) enDirectorioEje2020 += 1;
    if (cats.some((c) => /Prospecto de directorio empresarial/i.test(c))) prospectosDirectorio += 1;
  }

  const cobertura = {};
  Object.keys(cob).forEach((k) => { cobertura[k] = { cantidad: cob[k], porcentaje: porcentaje(cob[k], total) }; });

  ctx.gestion = { frios, trabajados, porcentajeTrabajados: porcentaje(trabajados, total) };
  ctx.clasificacionCuenta = Object.assign({}, clases, { porcentajeConClasificacion: porcentaje(total - clases.sinClasificar, total) });
  ctx.estadoCliente = topLista(estados);
  ctx.coberturaDatos = cobertura;
  ctx.tiposRelacion = topLista(tipos);
  ctx.industrias = topLista(industrias);
  ctx.ubicacion = {
    porDepartamento: topGrupo(deptos),
    porCiudad: topGrupo(ciudades, 25),
    ciudadesDistintas: Object.keys(ciudades).length,
    sinDepartamento,
    sinCiudad
  };
  ctx.origenDatos = {
    cuentasConMultiplesFuentes: conMultiplesFuentes,
    promedioRegistrosOrigen: total ? Math.round((totalOrigenes / total) * 100) / 100 : 0,
    principalesFuentes: topLista(fuentes, 12)
  };
  ctx.alertas = { cuentasConAlertas: cob.conAlertas, porCelularPrefijo606: alertasCelular, porPosibleDuplicado: alertasDuplicado };
  ctx.directorioEje2020 = { prospectosDirectorio, cuentasEtiquetadasDirectorio: enDirectorioEje2020 };

  /* Contactos */
  const contactos = db.prepare(`SELECT c.calidad_celular, c.celulares, c.correos, c.cargo, c.observaciones, c.responsable, c.account_id
      FROM account_contacts c JOIN accounts a ON a.id = c.account_id WHERE a.is_demo = ?`).all(flag);
  const calidad = {};
  const cuentasConContactos = new Set();
  let conCelular = 0, conCorreo = 0, conCargo = 0, conObservaciones = 0, conResponsable = 0;
  for (const c of contactos) {
    cuentasConContactos.add(c.account_id);
    if (String(c.celulares || '').trim()) conCelular += 1;
    if (String(c.correos || '').trim()) conCorreo += 1;
    if (String(c.cargo || '').trim()) conCargo += 1;
    if (String(c.observaciones || '').trim()) conObservaciones += 1;
    if (String(c.responsable || '').trim()) conResponsable += 1;
    sumar(calidad, String(c.calidad_celular || '').trim() || 'Sin dato');
  }
  ctx.contactos = {
    total: contactos.length, cuentasConContactos: cuentasConContactos.size,
    conCelular, conCorreo, conCargo, conObservaciones, conResponsable,
    calidadCelular: topLista(calidad)
  };

  /* Interacciones / conversaciones históricas */
  const interacciones = db.prepare(`SELECT i.fecha, i.tipo, i.prioridad, i.proximo_paso, i.cuenta_conversacion, i.fuentes, i.account_id
      FROM account_interactions i JOIN accounts a ON a.id = i.account_id WHERE a.is_demo = ?`).all(flag);
  const porTipo = {};
  const porPrioridad = {};
  const proximos = {};
  const porAnio = {};
  const porFuenteInt = {};
  const cuentasConInt = new Set();
  let comoConversacion = 0;
  let sinFecha = 0;
  let fechaMin = '';
  let fechaMax = '';
  for (const it of interacciones) {
    cuentasConInt.add(it.account_id);
    sumar(porTipo, String(it.tipo || '').trim() || 'Sin tipo');
    sumar(porPrioridad, String(it.prioridad || '').trim() || 'Sin prioridad');
    if (String(it.proximo_paso || '').trim()) sumar(proximos, String(it.proximo_paso).trim());
    listaSemi(it.fuentes).forEach((f) => sumar(porFuenteInt, f));
    if (it.cuenta_conversacion) comoConversacion += 1;
    const fecha = String(it.fecha || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(fecha)) {
      const anio = fecha.slice(0, 4);
      sumar(porAnio, anio);
      if (!fechaMin || fecha < fechaMin) fechaMin = fecha;
      if (!fechaMax || fecha > fechaMax) fechaMax = fecha;
    } else {
      sinFecha += 1;
    }
  }
  ctx.actividadComercial = {
    totalInteracciones: interacciones.length,
    cuentasConInteracciones: cuentasConInt.size,
    cuentanComoConversacion: comoConversacion,
    porTipo: topLista(porTipo),
    porPrioridad: topLista(porPrioridad),
    proximosPasosFrecuentes: topLista(proximos, 12),
    porAnio: topLista(porAnio),
    rangoFechas: { desde: fechaMin || null, hasta: fechaMax || null },
    sinFecha,
    fuentesPrincipales: topLista(porFuenteInt, 8)
  };

  /* Oportunidades y cotizaciones abiertas */
  const deals = pipelineDeals();
  const valorAbierto = round2(deals.reduce((s, d) => s + num(d.valor), 0));
  let cotizacionesAbiertas = 0;
  try {
    cotizacionesAbiertas = Number(db.prepare("SELECT COUNT(*) AS n FROM quotes WHERE estado <> 'enviada' AND is_demo = ?").get(flag).n) || 0;
  } catch (err) { cotizacionesAbiertas = 0; }
  ctx.pipeline = { oportunidadesAbiertas: deals.length, valorAbierto, cotizacionesAbiertas };

  return ctx;
}

/** Informe legible sin IA: siempre disponible, basado solo en los agregados. */
function deterministicMarketStudy(c) {
  if (!c || !c.totalClientes) {
    return '## Estudio de mercado de la cartera\n\nNo hay clientes cargados en este entorno para analizar.';
  }
  const p = (n) => String(n).replace('.', ',') + '%';
  const top = (arr, n, vacio) => (arr || []).slice(0, n).map((x) => x.nombre + ' (' + fmtNum(x.cantidad) + ')').join(', ') || (vacio || 'sin datos');
  const cob = c.coberturaDatos || {};
  const cl = c.clasificacionCuenta || {};
  const l = [];
  l.push('## Estudio de mercado de la cartera (análisis automático)');
  l.push('**Universo:** ' + fmtNum(c.totalClientes) + ' clientes en el entorno ' + (c.entorno || 'real') + '.');
  l.push('');
  l.push('### Composición de la cartera');
  l.push('- En frío: **' + fmtNum(c.gestion.frios) + '** (' + p(100 - c.gestion.porcentajeTrabajados) + ') · Ya trabajados: **' + fmtNum(c.gestion.trabajados) + '** (' + p(c.gestion.porcentajeTrabajados) + ').');
  l.push('- Clasificación A-D: A ' + fmtNum(cl.A) + ' · B ' + fmtNum(cl.B) + ' · C ' + fmtNum(cl.C) + ' · D ' + fmtNum(cl.D) + ' · sin clasificar ' + fmtNum(cl.sinClasificar) + '.');
  l.push('- Estado del cliente: ' + top(c.estadoCliente, 8) + '.');
  l.push('');
  l.push('### Segmentos por tipo de relación e industria');
  l.push('- Tipos de relación: ' + top(c.tiposRelacion, 10) + '.');
  l.push('- Industria registrada en ' + fmtNum(cob.conIndustria.cantidad) + ' clientes (' + p(cob.conIndustria.porcentaje) + '). ' +
    top(c.industrias.filter((x) => x.nombre !== 'Sin industria registrada'), 10, 'sin industrias registradas') + '.');
  l.push('');
  l.push('### Distribución geográfica');
  l.push('- Departamentos: ' + top(c.ubicacion.porDepartamento.filter((x) => x.nombre !== 'Sin departamento'), 10, 'sin departamentos registrados') + '.');
  l.push('- Ciudades: ' + top(c.ubicacion.porCiudad.filter((x) => x.nombre !== 'Sin ciudad'), 12, 'sin ciudades registradas') + '.');
  l.push('- Sin departamento: ' + fmtNum(c.ubicacion.sinDepartamento) + ' · sin ciudad: ' + fmtNum(c.ubicacion.sinCiudad) + '.');
  l.push('');
  l.push('### Contactabilidad y calidad de datos');
  l.push('- Con teléfono/celular: ' + p(cob.conTelefono.porcentaje) + ' · con correo: ' + p(cob.conCorreo.porcentaje) + ' · con contacto principal: ' + p(cob.conContacto.porcentaje) + ' · con NIT: ' + p(cob.conNIT.porcentaje) + ' · con sitio web: ' + p(cob.conSitioWeb.porcentaje) + '.');
  l.push('- Contactos: ' + fmtNum(c.contactos.total) + ' en ' + fmtNum(c.contactos.cuentasConContactos) + ' cuentas; con celular ' + fmtNum(c.contactos.conCelular) + ', con correo ' + fmtNum(c.contactos.conCorreo) + '. Calidad del celular: ' + top(c.contactos.calidadCelular, 6) + '.');
  l.push('- Alertas por revisar: ' + fmtNum(c.alertas.cuentasConAlertas) + ' cuentas (' + fmtNum(c.alertas.porCelularPrefijo606) + ' por prefijo 606 y ' + fmtNum(c.alertas.porPosibleDuplicado) + ' por posible duplicado).');
  l.push('');
  l.push('### Actividad comercial histórica');
  l.push('- ' + fmtNum(c.actividadComercial.totalInteracciones) + ' interacciones en ' + fmtNum(c.actividadComercial.cuentasConInteracciones) + ' cuentas; ' + fmtNum(c.actividadComercial.cuentanComoConversacion) + ' cuentan como conversación.');
  l.push('- Tipos: ' + top(c.actividadComercial.porTipo, 8) + '.');
  l.push('- Próximos pasos frecuentes: ' + top(c.actividadComercial.proximosPasosFrecuentes, 8) + '.');
  l.push('- Fechas de la fuente: ' + (c.actividadComercial.rangoFechas.desde || 'sin fecha') + ' a ' + (c.actividadComercial.rangoFechas.hasta || 'sin fecha') + ' · sin fecha: ' + fmtNum(c.actividadComercial.sinFecha) + '.');
  l.push('');
  l.push('### Oportunidades y focos sugeridos (según los datos)');
  l.push('- Concentrar la prospección en los sectores y ciudades con mayor volumen de clientes: ' + top(c.industrias.filter((x) => x.nombre !== 'Sin industria registrada'), 4, 'sin industria registrada') + '; ' + top(c.ubicacion.porCiudad.filter((x) => x.nombre !== 'Sin ciudad'), 4, 'sin ciudad') + '.');
  l.push('- Reactivar clientes en frío con datos de contacto: hay ' + fmtNum(c.gestion.frios) + ' en frío y el ' + p(cob.conTelefono.porcentaje) + ' del total tiene teléfono/celular.');
  l.push('- Cerrar las brechas de datos (industria ' + p(100 - cob.conIndustria.porcentaje) + ' sin registrar, departamento ' + p(100 - cob.conDepartamento.porcentaje) + ' sin registrar) para afinar la segmentación.');
  l.push('- Revisar las ' + fmtNum(c.alertas.cuentasConAlertas) + ' cuentas con alertas antes de usarlas en campañas.');
  return l.join('\n');
}

function readMarketStudy() {
  const row = db.prepare('SELECT value, updated_at FROM app_state WHERE key = ?').get(MARKET_STATE_KEY);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch (err) { return null; }
}

function saveMarketStudy(estudio) {
  db.prepare(`INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(MARKET_STATE_KEY, JSON.stringify(estudio), nowIso());
}

function marketStudyData() {
  return { ok: true, estudio: readMarketStudy(), listo: aiReady() };
}

async function marketStudy(payload, session, opts) {
  const demo = Boolean(opts && opts.demo);
  const contexto = buildMarketContext(demo);
  const actor = session && session.user;
  let res = { ok: false, reason: 'sin_datos' };
  if (contexto.totalClientes > 0) {
    const userContent = 'Datos agregados de la cartera de clientes (JSON):\n' +
      JSON.stringify(contexto, null, 1) + '\n\nElabora el estudio de mercado solicitado con estos datos.';
    res = await aiCall('estudio_mercado', MARKET_STUDY_PROMPT, userContent, actor);
  }
  const textoIA = res.ok
    ? String(res.text || '').replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '').trim()
    : '';
  const generadoConIA = Boolean(textoIA);
  const informe = generadoConIA ? textoIA : deterministicMarketStudy(contexto);
  const estudio = {
    id: 'EST-' + Date.now().toString(36).toUpperCase(),
    creado: nowIso(),
    creadoPor: String((actor && (actor.nombre || actor.usuario)) || 'Sistema'),
    generadoConIA,
    proveedor: generadoConIA ? String(readSetting('ai_provider', 'deepseek') || 'deepseek') : '',
    modelo: generadoConIA ? String(res.model || '') : '',
    motivo: generadoConIA ? '' : (res.ok ? 'respuesta_vacia' : String(res.reason || 'sin_datos')),
    error: generadoConIA ? '' : String(res.error || ''),
    informe: String(informe || ''),
    contexto
  };
  saveMarketStudy(estudio);
  return { ok: true, estudio };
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
  aiReady,
  buildMarketContext,
  deterministicMarketStudy,
  marketStudyData,
  marketStudy
};
