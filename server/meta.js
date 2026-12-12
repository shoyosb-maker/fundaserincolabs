'use strict';

/**
 * Fase 3 — Meta.
 *
 * Captación automática de leads de Lead Ads (Facebook/Instagram) y envío de
 * plantillas de WhatsApp Business con control de duplicados y reintentos.
 * El cliente aporta Meta Business verificada, permisos y plantillas aprobadas.
 */

const crypto = require('node:crypto');
const { db } = require('./db');
const users = require('./users');

const GRAPH = 'https://graph.facebook.com/v21.0';

function nowIso() {
  return new Date().toISOString();
}

function readSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row && row.value !== undefined && row.value !== null ? row.value : (fallback || '');
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(String(key), String(value === undefined || value === null ? '' : value));
}

function text(value, max) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  return max && s.length > max ? s.slice(0, max) : s;
}

function publicConfig() {
  return {
    ownerId: readSetting('meta_lead_owner', ''),
    autoDeal: String(readSetting('meta_lead_autodeal', 'true')).toLowerCase() !== 'false',
    ownerMode: readSetting('meta_lead_owner_mode', 'fixed') === 'round' ? 'round' : 'fixed',
    pageId: readSetting('meta_page_id', ''),
    pageTokenSet: Boolean(readSetting('meta_page_token', '')),
    realMode: String(readSetting('dry_run', 'true')).toLowerCase() === 'false'
  };
}

function saveConfig(payload) {
  const p = payload || {};
  if (p.ownerId !== undefined) setSetting('meta_lead_owner', text(p.ownerId, 60));
  if (p.autoDeal !== undefined) setSetting('meta_lead_autodeal', p.autoDeal === false || String(p.autoDeal) === 'false' ? 'false' : 'true');
  if (p.ownerMode !== undefined) setSetting('meta_lead_owner_mode', String(p.ownerMode) === 'round' ? 'round' : 'fixed');
  return publicConfig();
}

/* ------------------------------------------------------------------ */
/* Lead Ads                                                            */
/* ------------------------------------------------------------------ */

function parseFieldData(fieldData) {
  const out = { nombre: '', email: '', telefono: '', ciudad: '', estado: '', zip: '' };
  const list = Array.isArray(fieldData) ? fieldData : [];
  for (const item of list) {
    const key = String(item.name || '').toLowerCase();
    const value = Array.isArray(item.values) ? item.values[0] : item.value;
    if (value === undefined || value === null) continue;
    const v = String(value).trim();
    if (/full_name|^name$|nombre/.test(key)) out.nombre = out.nombre || v;
    else if (/email|correo/.test(key)) out.email = out.email || v;
    else if (/phone|tel[eé]fono|whatsapp/.test(key)) out.telefono = out.telefono || v;
    else if (/^city$|ciudad/.test(key)) out.ciudad = out.ciudad || v;
    else if (/^state$|estado/.test(key)) out.estado = out.estado || v;
    else if (/zip|postal/.test(key)) out.zip = out.zip || v;
  }
  return out;
}

async function fetchLead(leadgenId) {
  const token = readSetting('meta_page_token', '');
  if (!token) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const url = `${GRAPH}/${encodeURIComponent(leadgenId)}?fields=field_data,form_id,form_name,ad_id,ad_name,campaign_id,campaign_name&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url, { signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('Graph respondió ' + res.status + ': ' + (data.error && data.error.message || 'sin detalle'));
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function ownerForLead() {
  const cfg = publicConfig();
  if (cfg.ownerId) {
    const row = users.findById(cfg.ownerId);
    if (row && row.activo) return { id: row.id, nombre: row.nombre || row.usuario };
  }
  const activos = users.listUsers().filter((u) => u.activo && u.rol !== 'lectura');
  if (!activos.length) return { id: '', nombre: 'Sin asignar' };
  if (cfg.ownerMode === 'round') {
    const total = Number(db.prepare('SELECT COUNT(*) AS n FROM meta_leads').get().n);
    const pick = activos[total % activos.length];
    return { id: pick.id, nombre: pick.nombre || pick.usuario };
  }
  return { id: activos[0].id, nombre: activos[0].nombre || activos[0].usuario };
}

function pipelineData() {
  const row = db.prepare("SELECT value FROM app_state WHERE key = 'pipelineData'").get();
  if (!row) return null;
  try { return JSON.parse(row.value); } catch (err) { return null; }
}

function persistPipeline(data) {
  const deals = [];
  (data.stages || []).forEach((st) => (Array.isArray(st.deals) ? st.deals : []).forEach((d) => deals.push(d)));
  const total = Math.round(deals.reduce((sum, d) => sum + (Number(d.valor) || 0), 0) * 100) / 100;
  const dataOut = { stages: data.stages, total, count: deals.length, totalWeighted: (data.stages || []).reduce((s, st) =>
    s + ((st.deals || []).reduce((x, d) => x + (Number(d.valor) || 0) * (Number(d.probabilidad) || 0) / 100, 0)), 0) };
  db.prepare(`INSERT INTO app_state (key, value, updated_at) VALUES ('pipelineData', ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(JSON.stringify(dataOut), nowIso());
}

function nextDealId(stages) {
  let max = 2000;
  (stages || []).forEach((st) => (st.deals || []).forEach((d) => {
    const m = String(d.id || '').match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }));
  return 'OPP-' + (max + 1);
}

function createDealForLead(lead, owner) {
  const data = pipelineData();
  if (!data || !Array.isArray(data.stages) || !data.stages.length) return '';
  const first = data.stages[0];
  if (!Array.isArray(first.deals)) first.deals = [];
  const deal = {
    id: nextDealId(data.stages),
    cuenta: lead.nombre || 'Lead Meta',
    contacto: lead.nombre || '',
    valor: 0,
    etapa: first.id,
    probabilidad: Number(first.conv) || 0,
    owner: owner.nombre || '',
    siguiente_accion: 'Contactar lead de Meta',
    cierre_estimado: '',
    origen: 'Meta Lead Ads' + (lead.campaign_name ? ' · ' + lead.campaign_name : ''),
    meta_lead_id: lead.leadgen_id,
    form_name: lead.form_name,
    campaign_name: lead.campaign_name
  };
  first.deals.push(deal);
  persistPipeline(data);
  return deal.id;
}

/** Procesa el payload de webhook de Meta y guarda los leads nuevos. */
function ingestLeadAds(data) {
  const entries = Array.isArray(data && data.entry) ? data.entry : [];
  const nuevos = [];
  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const ch of changes) {
      if (String(ch.field || '') !== 'leadgen') continue;
      const v = ch.value || {};
      const leadgenId = String(v.leadgen_id || '');
      if (!leadgenId) continue;
      if (db.prepare('SELECT id FROM meta_leads WHERE leadgen_id = ?').get(leadgenId)) continue;

      const base = {
        leadgen_id: leadgenId,
        form_id: String(v.form_id || ''),
        form_name: String(v.form_name || ''),
        campaign_id: String(v.campaign_id || ''),
        campaign_name: String(v.campaign_name || ''),
        ad_id: String(v.ad_id || ''),
        ad_name: String(v.ad_name || '')
      };
      const campos = parseFieldData(v.field_data);
      const id = 'LEAD-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10);
      db.prepare(`INSERT INTO meta_leads (id, leadgen_id, form_id, form_name, campaign_id, campaign_name, ad_id, ad_name,
          nombre, email, telefono, ciudad, estado_geo, zip, owner, deal_id, estado, raw, origen, is_demo, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 'nuevo', ?, 'lead_ads', ?, ?)`).run(
        id, leadgenId, base.form_id, base.form_name, base.campaign_id, base.campaign_name, base.ad_id, base.ad_name,
        campos.nombre, campos.email, campos.telefono, campos.ciudad, campos.estado, campos.zip,
        JSON.stringify(v), 0, nowIso());
      nuevos.push({ id, leadgenId, base, campos, fetchReal: true });
    }
  }
  return nuevos;
}

/**
 * En modo real y con Page Token, completa cada lead con la Graph API y crea
 * la oportunidad. Sin token (modo simulación) deja el lead guardado para
 * procesarlo al configurar las credenciales.
 */
async function enrichAndAssign(nuevos) {
  const out = [];
  const autoDeal = publicConfig().autoDeal;
  for (const item of nuevos) {
    let campos = item.campos;
    let base = item.base;
    let error = '';
    if (readSetting('meta_page_token', '')) {
      try {
        const full = await fetchLead(item.leadgenId);
        if (full) {
          campos = Object.assign({}, parseFieldData(full.field_data), campos);
          base = Object.assign(base, {
            form_id: full.form_id || base.form_id, form_name: full.form_name || base.form_name,
            ad_id: full.ad_id || base.ad_id, ad_name: full.ad_name || base.ad_name,
            campaign_id: full.campaign_id || base.campaign_id, campaign_name: full.campaign_name || base.campaign_name
          });
        }
      } catch (err) {
        error = err.message;
      }
    }
    const owner = ownerForLead();
    db.prepare(`UPDATE meta_leads SET form_id = ?, form_name = ?, campaign_id = ?, campaign_name = ?, ad_id = ?,
        ad_name = ?, nombre = ?, email = ?, telefono = ?, ciudad = ?, estado_geo = ?, zip = ?, owner = ? WHERE id = ?`).run(
      base.form_id, base.form_name, base.campaign_id, base.campaign_name, base.ad_id, base.ad_name,
      campos.nombre, campos.email, campos.telefono, campos.ciudad, campos.estado, campos.zip, owner.nombre, item.id);
    let dealId = '';
    if (autoDeal) {
      dealId = createDealForLead(Object.assign({ leadgen_id: item.leadgenId }, base, campos), owner);
      if (dealId) db.prepare('UPDATE meta_leads SET deal_id = ? WHERE id = ?').run(dealId, item.id);
    }
    out.push({ id: item.id, leadgenId: item.leadgenId, dealId, owner: owner.nombre, error });
  }
  return out;
}

async function processWebhook(data) {
  const nuevos = ingestLeadAds(data);
  if (!nuevos.length) return [];
  return enrichAndAssign(nuevos);
}

function leadsData() {
  const rows = db.prepare('SELECT * FROM meta_leads ORDER BY created_at DESC').all();
  const byCampaign = {};
  const byForm = {};
  const byOwner = {};
  const byEstado = {};
  for (const r of rows) {
    const c = r.campaign_name || 'Sin campaña';
    byCampaign[c] = (byCampaign[c] || 0) + 1;
    const f = r.form_name || r.form_id || 'Sin formulario';
    byForm[f] = (byForm[f] || 0) + 1;
    const o = r.owner || 'Sin asignar';
    byOwner[o] = (byOwner[o] || 0) + 1;
    byEstado[r.estado] = (byEstado[r.estado] || 0) + 1;
  }
  const group = (obj) => Object.keys(obj).map((k) => ({ nombre: k, total: obj[k] })).sort((a, b) => b.total - a.total);
  return {
    config: publicConfig(),
    total: rows.length,
    conDeal: rows.filter((r) => r.deal_id).length,
    report: { byCampaign: group(byCampaign), byForm: group(byForm), byOwner: group(byOwner), byEstado: group(byEstado) },
    leads: rows.slice(0, 200).map((r) => ({
      id: r.id, leadgenId: r.leadgen_id, nombre: r.nombre, email: r.email, telefono: r.telefono,
      ciudad: r.ciudad, estadoGeo: r.estado_geo, zip: r.zip, form: r.form_name, campaign: r.campaign_name,
      ad: r.ad_name, owner: r.owner, dealId: r.deal_id, estado: r.estado, created_at: r.created_at
    }))
  };
}

/* ------------------------------------------------------------------ */
/* WhatsApp: plantillas, idempotencia y reintentos                     */
/* ------------------------------------------------------------------ */

const TEMPLATE_SEEDS = [
  { key: 'wa_bienvenida', nombre: 'Bienvenida', cuerpo: 'Hola {{cliente}}, bienvenido a {{marca}}. Tu asesor es {{asesor}}.' },
  { key: 'wa_guia_generada', nombre: 'Guía generada', cuerpo: 'Hola {{cliente}}, tu guía {{serie}} está lista. Tracking: {{guia}}.' },
  { key: 'wa_estado_envio', nombre: 'Cambio de estado', cuerpo: 'Hola {{cliente}}, tu envío {{serie}} cambió a {{estado}}.' },
  { key: 'wa_entrega', nombre: 'Entrega confirmada', cuerpo: 'Hola {{cliente}}, confirmamos la entrega de {{serie}} en {{destino}}. ¡Gracias!' }
];

function seedTemplates() {
  const insert = db.prepare(`INSERT INTO wa_templates (key, nombre, idioma, categoria, cuerpo, estado, updated_at)
    VALUES (?, ?, 'es', 'UTILITY', ?, 'borrador', ?) ON CONFLICT(key) DO NOTHING`);
  for (const t of TEMPLATE_SEEDS) insert.run(t.key, t.nombre, t.cuerpo, nowIso());
}
seedTemplates();

function templatesList() {
  return db.prepare('SELECT * FROM wa_templates ORDER BY nombre').all();
}

function saveTemplate(payload) {
  const p = payload || {};
  const key = String(p.key || '').trim();
  const row = db.prepare('SELECT * FROM wa_templates WHERE key = ?').get(key);
  if (!row) throw new Error('Plantilla de WhatsApp no encontrada');
  db.prepare('UPDATE wa_templates SET nombre = ?, idioma = ?, categoria = ?, cuerpo = ?, estado = ?, updated_at = ? WHERE key = ?')
    .run(String(p.nombre || row.nombre), String(p.idioma || row.idioma), String(p.categoria || row.categoria),
      String(p.cuerpo || row.cuerpo), String(p.estado || row.estado), nowIso(), key);
  return { ok: true };
}

function waReady() {
  return Boolean(readSetting('wa_phone_id', '') && readSetting('wa_token', ''));
}

function renderVars(body, vars) {
  return String(body || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => (vars && vars[k] !== undefined ? String(vars[k]) : ''));
}

function hashOf(value) {
  return crypto.createHash('sha1').update(String(value)).digest('hex');
}

async function postTemplate(telefono, nombrePlantilla, idioma, params) {
  const phoneId = readSetting('wa_phone_id', '');
  const token = readSetting('wa_token', '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const body = {
      messaging_product: 'whatsapp',
      to: telefono,
      type: 'template',
      template: {
        name: nombrePlantilla,
        language: { code: idioma || 'es' },
        components: params.length ? [{ type: 'body', parameters: params.map((v) => ({ type: 'text', text: String(v) })) }] : []
      }
    };
    const res = await fetch(`${GRAPH}/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('WhatsApp respondió ' + res.status + ': ' + (data.error && data.error.message || 'sin detalle'));
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** Envía una plantilla con idempotencia; nunca duplica el mismo aviso. */
async function sendTemplate(payload) {
  const p = payload || {};
  const telefono = String(p.telefono || '').replace(/[^0-9]/g, '');
  if (!telefono) throw new Error('Falta el teléfono destino');
  const key = String(p.key || p.plantilla || '');
  const tpl = db.prepare('SELECT * FROM wa_templates WHERE key = ? OR nombre = ?').get(key, String(p.plantilla || ''));
  const nombre = String(p.templateName || (tpl && tpl.estado === 'aprobada' ? tpl.key : tpl && tpl.key) || '').trim();
  if (!nombre) throw new Error('Plantilla de WhatsApp no encontrada');
  const vars = p.vars || {};
  const idem = String(p.idemKey || ('wa:' + nombre + ':' + telefono + ':' + hashOf(JSON.stringify(vars)).slice(0, 10)));
  const prev = db.prepare('SELECT * FROM wa_outbox WHERE idem_key = ?').get(idem);
  if (prev && prev.estado !== 'error') return { ok: true, duplicado: true, estado: prev.estado };

  db.prepare(`INSERT INTO wa_outbox (idem_key, telefono, plantilla, vars, estado, intentos, mensaje, ts)
    VALUES (?, ?, ?, ?, ?, 0, '', ?) ON CONFLICT(idem_key) DO NOTHING`)
    .run(idem, telefono, nombre, JSON.stringify(vars), 'pendiente', nowIso());

  const params = Object.keys(vars).map((k) => vars[k]);
  let estado = 'simulado';
  let mensaje = 'WhatsApp no configurado';
  if (waReady()) {
    try {
      await postTemplate(telefono, nombre, (tpl && tpl.idioma) || 'es', params);
      estado = 'enviado';
      mensaje = '';
    } catch (err) {
      estado = 'error';
      mensaje = err.message;
    }
  }
  db.prepare('UPDATE wa_outbox SET estado = ?, intentos = intentos + 1, mensaje = ? WHERE idem_key = ?')
    .run(estado, mensaje, idem);
  if (estado === 'error') throw new Error(mensaje);
  return { ok: true, estado, duplicado: false, idemKey: idem };
}

function outboxList(limit) {
  return db.prepare('SELECT * FROM wa_outbox ORDER BY ts DESC LIMIT ?').all(Math.min(200, Number(limit) || 50));
}

function metaData() {
  return {
    leads: leadsData(),
    templates: templatesList(),
    outbox: outboxList(50),
    waReady: waReady()
  };
}

module.exports = {
  publicConfig,
  saveConfig,
  processWebhook,
  leadsData,
  metaData,
  templatesList,
  saveTemplate,
  sendTemplate,
  renderVars,
  outboxList
};
