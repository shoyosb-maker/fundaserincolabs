'use strict';

/**
 * Correos transaccionales de Fase 1 (§3.7).
 *
 * Seis plantillas bilingües editables, disparadas por eventos del CRM y con
 * deduplicación por `ref_key` para que un mismo evento no genere dos correos.
 * Si el proveedor SMTP no está configurado, el envío queda registrado como
 * "simulado" y la operación del CRM no se ve afectada.
 */

const { db } = require('./db');
const emailer = require('./email');

function nowIso() {
  return new Date().toISOString();
}

function readSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : '';
}

const SEEDS = [
  {
    key: 'bienvenida',
    nombre: 'Bienvenida al cliente',
    asunto_es: 'Bienvenido a {{marca}}',
    asunto_en: 'Welcome to {{marca}}',
    cuerpo_es: 'Hola {{contacto}},\n\nTe damos la bienvenida a {{marca}}. Tu cuenta {{cliente}} quedó registrada y tu asesor es {{asesor}}.\n\nQuedamos atentos a tus pedidos personalizados.\n\n{{marca}}',
    cuerpo_en: 'Hi {{contacto}},\n\nWelcome to {{marca}}. Your account {{cliente}} is registered and your advisor is {{asesor}}.\n\nWe are ready for your custom orders.\n\n{{marca}}'
  },
  {
    key: 'prospecto_asignado',
    nombre: 'Asignación de prospecto',
    asunto_es: 'Te asignaron el prospecto {{cliente}}',
    asunto_en: 'A prospect was assigned to you: {{cliente}}',
    cuerpo_es: 'Hola {{asesor}},\n\nSe te asignó el prospecto {{cliente}}.\nSiguiente acción: {{accion}}\n\n{{marca}}',
    cuerpo_en: 'Hi {{asesor}},\n\nThe prospect {{cliente}} was assigned to you.\nNext action: {{accion}}\n\n{{marca}}'
  },
  {
    key: 'guia_generada',
    nombre: 'Guía generada',
    asunto_es: 'Tu guía {{serie}} está lista',
    asunto_en: 'Your waybill {{serie}} is ready',
    cuerpo_es: 'Hola {{contacto}},\n\nGeneramos la guía {{serie}} (tracking {{guia}}) para {{destino}}.\nTransportista: {{transportista}}.\n\nPuedes seguirla aquí: {{tracking}}\n\n{{marca}}',
    cuerpo_en: 'Hi {{contacto}},\n\nWe created waybill {{serie}} (tracking {{guia}}) to {{destino}}.\nCarrier: {{transportista}}.\n\nTrack it here: {{tracking}}\n\n{{marca}}'
  },
  {
    key: 'estado_envio',
    nombre: 'Cambio de estado del envío',
    asunto_es: 'Tu envío {{serie}} cambió a {{estado}}',
    asunto_en: 'Your shipment {{serie}} is now {{estado}}',
    cuerpo_es: 'Hola {{contacto}},\n\nEl envío {{serie}} pasó al estado: {{estado}}.\n{{detalle}}\n\nSigue tu envío: {{tracking}}\n\n{{marca}}',
    cuerpo_en: 'Hi {{contacto}},\n\nShipment {{serie}} is now: {{estado}}.\n{{detalle}}\n\nTrack it: {{tracking}}\n\n{{marca}}'
  },
  {
    key: 'entrega_confirmada',
    nombre: 'Confirmación de entrega',
    asunto_es: 'Entregamos tu envío {{serie}}',
    asunto_en: 'Shipment {{serie}} was delivered',
    cuerpo_es: 'Hola {{contacto}},\n\nConfirmamos la entrega del envío {{serie}} en {{destino}}.\nGracias por confiar en {{marca}}.',
    cuerpo_en: 'Hi {{contacto}},\n\nShipment {{serie}} was delivered to {{destino}}.\nThanks for trusting {{marca}}.'
  },
  {
    key: 'novedad_registrada',
    nombre: 'Registro de novedad',
    asunto_es: 'Novedad en tu envío {{serie}}',
    asunto_en: 'An exception was reported for shipment {{serie}}',
    cuerpo_es: 'Hola {{contacto}},\n\nRegistramos una novedad en el envío {{serie}}: {{detalle}}.\nNuestro equipo te contactará para resolverla.\n\n{{marca}}',
    cuerpo_en: 'Hi {{contacto}},\n\nWe registered an exception on shipment {{serie}}: {{detalle}}.\nOur team will contact you to solve it.\n\n{{marca}}'
  }
];

function seedTemplates() {
  const insert = db.prepare(`INSERT INTO email_templates (key, nombre, asunto_es, asunto_en, cuerpo_es, cuerpo_en, activo, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?) ON CONFLICT(key) DO NOTHING`);
  for (const t of SEEDS) insert.run(t.key, t.nombre, t.asunto_es, t.asunto_en, t.cuerpo_es, t.cuerpo_en, nowIso());
}

seedTemplates();

function listTemplates() {
  return db.prepare('SELECT * FROM email_templates ORDER BY nombre').all().map((r) => ({
    key: r.key, nombre: r.nombre, asunto_es: r.asunto_es, asunto_en: r.asunto_en,
    cuerpo_es: r.cuerpo_es, cuerpo_en: r.cuerpo_en, activo: Boolean(r.activo), updated_at: r.updated_at
  }));
}

function saveTemplate(payload) {
  const p = payload || {};
  const key = String(p.key || '').trim();
  const row = db.prepare('SELECT key FROM email_templates WHERE key = ?').get(key);
  if (!row) throw new Error('Plantilla no encontrada');
  db.prepare(`UPDATE email_templates SET nombre = ?, asunto_es = ?, asunto_en = ?, cuerpo_es = ?,
              cuerpo_en = ?, activo = ?, updated_at = ? WHERE key = ?`).run(
    String(p.nombre || row.nombre || key), String(p.asunto_es || ''), String(p.asunto_en || ''),
    String(p.cuerpo_es || ''), String(p.cuerpo_en || ''), p.activo === false ? 0 : 1, nowIso(), key);
  return { ok: true };
}

function render(template, vars) {
  return String(template || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, key) => {
    const value = vars[key];
    return value === undefined || value === null ? '' : String(value);
  });
}

/** Registro de un envío; el índice único sobre ref_key impide duplicados. */
function recordEvent(row) {
  const info = db.prepare(`INSERT INTO email_events (plantilla, ref_id, ref_key, para, estado, mensaje, ts)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(ref_key) DO NOTHING`).run(
    row.plantilla, row.ref_id || '', row.ref_key, row.para || '', row.estado || '', row.mensaje || '', nowIso());
  return Number(info.changes) > 0;
}

function emailReady() {
  return Boolean(String(readSetting('email_from') || '').trim() && String(readSetting('email_pass') || '').trim());
}

/**
 * Dispara un correo transaccional. Nunca lanza: el CRM no debe fallar porque
 * el proveedor de correo no esté configurado o esté caído.
 */
async function dispatch(key, options) {
  const o = options || {};
  try {
    const tpl = db.prepare('SELECT * FROM email_templates WHERE key = ?').get(String(key));
    if (!tpl || !tpl.activo) return { skipped: 'plantilla inactiva' };

    const vars = Object.assign({ marca: readSetting('brand_name') || 'Fundaserinco' }, o.vars || {});
    const lang = String(o.lang || 'es').toLowerCase() === 'en' ? 'en' : 'es';
    const asunto = render(lang === 'en' ? tpl.asunto_en : tpl.asunto_es, vars) || render(tpl.asunto_es, vars);
    const cuerpo = render(lang === 'en' ? tpl.cuerpo_en : tpl.cuerpo_es, vars) || render(tpl.cuerpo_es, vars);

    const para = String(o.para || '').trim();
    if (!para || !emailer.isEmail(para)) {
      recordEvent({ plantilla: key, ref_id: o.refId, ref_key: o.refKey, para, estado: 'sin destinatario', mensaje: 'Correo destino inválido' });
      return { ok: false, error: 'Destinatario no válido' };
    }

    if (!emailReady()) {
      const nuevo = recordEvent({ plantilla: key, ref_id: o.refId, ref_key: o.refKey, para, estado: 'simulado', mensaje: 'SMTP no configurado' });
      return { ok: true, simulada: true, duplicado: !nuevo };
    }

    await emailer.sendMail({
      from: readSetting('email_from'),
      fromName: readSetting('email_from_name') || readSetting('sender_name') || readSetting('brand_name'),
      to: para,
      replyTo: readSetting('email_reply_to'),
      subject: asunto,
      text: cuerpo,
      host: readSetting('email_host') || 'smtp.gmail.com',
      port: Number(readSetting('email_port')) || 465,
      user: readSetting('email_user') || readSetting('email_from'),
      pass: readSetting('email_pass')
    });
    const nuevo = recordEvent({ plantilla: key, ref_id: o.refId, ref_key: o.refKey, para, estado: 'enviado', mensaje: '' });
    return { ok: true, duplicado: !nuevo };
  } catch (err) {
    try {
      recordEvent({
        plantilla: String(key), ref_id: (o && o.refId) || '', ref_key: (o && o.refKey) || (key + ':' + Date.now()),
        para: (o && o.para) || '', estado: 'error', mensaje: err.message
      });
    } catch (e2) { /* nada */ }
    return { ok: false, error: err.message };
  }
}

function eventsList(limit) {
  return db.prepare('SELECT * FROM email_events ORDER BY ts DESC LIMIT ?').all(Math.min(300, Number(limit) || 100));
}

module.exports = { listTemplates, saveTemplate, dispatch, eventsList, emailReady };
