'use strict';

/**
 * Operación logística de Fase 1: bodega, consecutivos de guía, estados de
 * envío con transiciones controladas, historial de custodia, auditoría e
 * informes. Todo se apoya en columnas y tablas nuevas: no altera el flujo
 * comercial existente.
 */

const { db } = require('./db');

/* ------------------------------------------------------------------ */
/* Estados del envío (los 9 de la propuesta)                           */
/* ------------------------------------------------------------------ */

const SHIPMENT_STATES = [
  'Registrado', 'Alistado', 'Despachado', 'En tránsito', 'En reparto',
  'Entregado', 'Con novedad', 'Devuelto', 'Cancelado'
];

/* Transiciones permitidas: { estado: [siguientes válidos] }. */
const SHIPMENT_TRANSITIONS = {
  'Registrado': ['Alistado', 'Despachado', 'Cancelado'],
  'Alistado': ['Despachado', 'Cancelado'],
  'Despachado': ['En tránsito', 'Con novedad', 'Cancelado'],
  'En tránsito': ['En reparto', 'Con novedad', 'Devuelto'],
  'En reparto': ['Entregado', 'Con novedad'],
  'Entregado': ['Devuelto'],
  'Con novedad': ['En tránsito', 'En reparto', 'Devuelto', 'Entregado'],
  'Devuelto': [],
  'Cancelado': []
};

const FINAL_STATES = new Set(['Entregado', 'Devuelto', 'Cancelado']);

function isShipmentState(value) {
  return SHIPMENT_STATES.includes(String(value || ''));
}

function allowedTransitions(estado) {
  const key = String(estado || '');
  return (SHIPMENT_TRANSITIONS[key] || []).slice();
}

function canTransition(from, to) {
  return allowedTransitions(from).includes(String(to || ''));
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function nowIso() {
  return new Date().toISOString();
}

function text(value, max) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  return max && s.length > max ? s.slice(0, max) : s;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function dateOnly(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const d = new Date(s.length === 10 ? s + 'T12:00:00' : s);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Bodega (una sede) y ubicaciones internas                            */
/* ------------------------------------------------------------------ */

function warehouseRow(id) {
  const row = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(String(id || ''));
  if (!row) throw new Error('Bodega no encontrada');
  return row;
}

function warehouseView(row) {
  return {
    id: row.id,
    nombre: row.nombre,
    prefijo: row.prefijo || 'LG',
    direccion: row.direccion || '',
    ciudad: row.ciudad || '',
    estado: row.estado || '',
    zip: row.zip || '',
    telefono: row.telefono || '',
    email: row.email || '',
    contacto: row.contacto || '',
    horario: row.horario || '',
    capacidad: num(row.capacidad),
    activa: Boolean(row.activa),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function warehouseList() {
  const rows = db.prepare('SELECT * FROM warehouses ORDER BY activa DESC, nombre').all();
  const ubicaciones = db.prepare('SELECT * FROM warehouse_locations ORDER BY zona, rack, nivel').all();
  return rows.map((row) => Object.assign(warehouseView(row), {
    ubicaciones: ubicaciones.filter((u) => u.warehouse_id === row.id).map((u) => ({
      id: u.id, zona: u.zona, rack: u.rack, nivel: u.nivel, etiqueta: u.etiqueta, capacidad: num(u.capacidad)
    }))
  }));
}

function defaultWarehouse() {
  const row = db.prepare('SELECT * FROM warehouses WHERE activa = 1 ORDER BY created_at LIMIT 1').get();
  return row ? warehouseView(row) : { id: 'WH-CENTRAL', nombre: 'Hub Central', prefijo: 'LG' };
}

function warehouseSave(payload) {
  const p = payload || {};
  const id = text(p.id, 60) || 'WH-CENTRAL';
  const nombre = text(p.nombre, 120);
  if (!nombre) throw new Error('Escribe el nombre de la bodega');
  const prefijo = text(p.prefijo, 10).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'LG';
  const now = nowIso();
  const existe = db.prepare('SELECT id FROM warehouses WHERE id = ?').get(id);
  if (existe) {
    db.prepare(`UPDATE warehouses SET nombre = ?, prefijo = ?, direccion = ?, ciudad = ?, estado = ?,
                zip = ?, telefono = ?, email = ?, contacto = ?, horario = ?, capacidad = ?, activa = ?, updated_at = ?
                WHERE id = ?`).run(
      nombre, prefijo, text(p.direccion, 300), text(p.ciudad, 120), text(p.estado, 4).toUpperCase(),
      text(p.zip, 12), text(p.telefono, 40), text(p.email, 160), text(p.contacto, 160),
      text(p.horario, 160), Math.max(0, Math.round(num(p.capacidad))), p.activa === false ? 0 : 1, now, id);
  } else {
    db.prepare(`INSERT INTO warehouses (id, nombre, prefijo, direccion, ciudad, estado, zip, telefono,
                email, contacto, horario, capacidad, activa, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, nombre, prefijo, text(p.direccion, 300), text(p.ciudad, 120), text(p.estado, 4).toUpperCase(),
      text(p.zip, 12), text(p.telefono, 40), text(p.email, 160), text(p.contacto, 160),
      text(p.horario, 160), Math.max(0, Math.round(num(p.capacidad))), p.activa === false ? 0 : 1, now, now);
  }
  return warehouseView(warehouseRow(id));
}

function locationSave(payload) {
  const p = payload || {};
  const warehouseId = text(p.warehouseId || p.warehouse_id, 60);
  warehouseRow(warehouseId);
  const zona = text(p.zona, 40);
  if (!zona) throw new Error('Escribe la zona de la ubicación');
  const id = text(p.id, 60) || 'LOC-' + Date.now().toString(36).toUpperCase();
  const etiqueta = text(p.etiqueta, 80) || [zona, text(p.rack, 40), text(p.nivel, 40)].filter(Boolean).join('-');
  const existe = db.prepare('SELECT id FROM warehouse_locations WHERE id = ?').get(id);
  if (existe) {
    db.prepare('UPDATE warehouse_locations SET zona = ?, rack = ?, nivel = ?, etiqueta = ?, capacidad = ? WHERE id = ?')
      .run(zona, text(p.rack, 40), text(p.nivel, 40), etiqueta, Math.max(0, Math.round(num(p.capacidad))), id);
  } else {
    db.prepare(`INSERT INTO warehouse_locations (id, warehouse_id, zona, rack, nivel, etiqueta, capacidad, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, warehouseId, zona, text(p.rack, 40), text(p.nivel, 40), etiqueta,
        Math.max(0, Math.round(num(p.capacidad))), nowIso());
  }
  return { ok: true, id };
}

function locationDelete(payload) {
  const id = text(payload && payload.id, 60);
  db.prepare('DELETE FROM warehouse_locations WHERE id = ?').run(id);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Consecutivo de guía por prefijo (con anti-duplicados)               */
/* ------------------------------------------------------------------ */

/**
 * Reserva el siguiente número consecutivo del prefijo y devuelve la serie
 * legible, p. ej. LG-000123. Se ejecuta en transacción para que dos guías
 * simultáneas nunca repitan número.
 */
function nextSerie(prefijo) {
  const p = String(prefijo || 'LG').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'LG';
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('INSERT INTO shipment_counters (prefijo, ultimo) VALUES (?, 0) ON CONFLICT(prefijo) DO NOTHING').run(p);
    db.prepare('UPDATE shipment_counters SET ultimo = ultimo + 1 WHERE prefijo = ?').run(p);
    const ultimo = Number(db.prepare('SELECT ultimo FROM shipment_counters WHERE prefijo = ?').get(p).ultimo);
    db.exec('COMMIT');
    return { serie: `${p}-${String(ultimo).padStart(6, '0')}`, prefijo: p, consecutivo: ultimo };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* Historial de custodia / estados                                     */
/* ------------------------------------------------------------------ */

function logHistory(shipmentId, estado, anterior, nota, actor, ts) {
  db.prepare('INSERT INTO shipment_history (shipment_id, estado, anterior, nota, actor, ts) VALUES (?, ?, ?, ?, ?, ?)')
    .run(String(shipmentId), String(estado || ''), String(anterior || ''), String(nota || ''),
      String(actor || ''), ts || nowIso());
}

function historyFor(shipmentId) {
  return db.prepare('SELECT estado, anterior, nota, actor, ts FROM shipment_history WHERE shipment_id = ? ORDER BY ts, id')
    .all(String(shipmentId));
}

/* ------------------------------------------------------------------ */
/* Auditoría                                                           */
/* ------------------------------------------------------------------ */

function actorLabel(actor) {
  if (!actor) return 'sistema';
  return String(actor.nombre || actor.usuario || actor.id || 'sistema');
}

function logAudit(actor, accion, entidad, entidadId, detalle) {
  try {
    db.prepare(`INSERT INTO audit_log (actor_id, actor, accion, entidad, entidad_id, detalle, ts)
                VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      String((actor && actor.id) || ''), actorLabel(actor), String(accion || ''),
      String(entidad || ''), String(entidadId || ''), String(detalle || ''), nowIso());
  } catch (err) {
    console.error('auditoría: no se pudo registrar', err.message);
  }
}

function auditList(payload) {
  const p = payload || {};
  const where = [];
  const args = [];
  if (p.entidad) { where.push('entidad = ?'); args.push(String(p.entidad)); }
  if (p.entidadId) { where.push('entidad_id = ?'); args.push(String(p.entidadId)); }
  if (p.actor) { where.push('actor LIKE ?'); args.push('%' + String(p.actor) + '%'); }
  if (p.q) {
    where.push('(accion LIKE ? OR detalle LIKE ? OR entidad_id LIKE ?)');
    args.push('%' + p.q + '%', '%' + p.q + '%', '%' + p.q + '%');
  }
  const desde = dateOnly(p.desde);
  const hasta = dateOnly(p.hasta);
  if (desde) { where.push('substr(ts,1,10) >= ?'); args.push(desde); }
  if (hasta) { where.push('substr(ts,1,10) <= ?'); args.push(hasta); }
  const sql = 'SELECT * FROM audit_log' + (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY ts DESC LIMIT ' + Math.min(500, Math.max(1, Math.round(num(p.limit) || 200)));
  const rows = db.prepare(sql).all(...args);
  return {
    items: rows.map((r) => ({
      id: r.id, actor: r.actor, actorId: r.actor_id, accion: r.accion,
      entidad: r.entidad, entidadId: r.entidad_id, detalle: r.detalle, ts: r.ts
    })),
    total: rows.length
  };
}

/* ------------------------------------------------------------------ */
/* Informes logísticos y balances                                      */
/* ------------------------------------------------------------------ */

const PENDIENTES = new Set(['Registrado', 'Alistado', 'Despachado', 'En tránsito', 'En reparto']);

function csvCell(value) {
  const s = String(value === undefined || value === null ? '' : value);
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return lines.join('\r\n');
}

/**
 * Informe por estado, bodega, cliente, transportista y período, con balance
 * de ingresos/costos/margen. `realMode` aísla los datos reales de la demo.
 */
function logisticsReport(payload, realMode) {
  const p = payload || {};
  const where = ['is_demo = ?'];
  const args = [realMode ? 0 : 1];
  if (p.bodegaId) { where.push('bodega_id = ?'); args.push(String(p.bodegaId)); }
  if (p.estado) { where.push('estado = ?'); args.push(String(p.estado)); }
  if (p.transportista) { where.push('transportista LIKE ?'); args.push('%' + String(p.transportista) + '%'); }
  if (p.cliente) { where.push('(cuenta LIKE ? OR account_id = ?)'); args.push('%' + p.cliente + '%', String(p.cliente)); }
  const desde = dateOnly(p.desde);
  const hasta = dateOnly(p.hasta);
  if (desde) { where.push('substr(created_at,1,10) >= ?'); args.push(desde); }
  if (hasta) { where.push('substr(created_at,1,10) <= ?'); args.push(hasta); }

  const rows = db.prepare('SELECT * FROM shipments WHERE ' + where.join(' AND ') + ' ORDER BY created_at DESC')
    .all(...args);

  const porEstado = {};
  const porBodega = {};
  const porTransportista = {};
  const porCliente = {};
  let ingresos = 0;
  let costos = 0;
  let declarado = 0;
  let entregadas = 0;
  let conNovedad = 0;
  let pendientes = 0;
  let anuladas = 0;

  for (const r of rows) {
    const anulada = Boolean(r.anulada) || r.estado === 'Cancelado';
    porEstado[r.estado] = (porEstado[r.estado] || 0) + 1;
    const bod = r.bodega_id || 'WH-CENTRAL';
    porBodega[bod] = (porBodega[bod] || 0) + 1;
    const tr = r.transportista || 'Sin transportista';
    porTransportista[tr] = (porTransportista[tr] || 0) + 1;
    const cl = r.cuenta || r.account_id || 'Sin cliente';
    porCliente[cl] = (porCliente[cl] || 0) + 1;
    if (anulada) { anuladas += 1; continue; }
    ingresos += num(r.valor);
    costos += num(r.costo);
    declarado += num(r.valor_declarado);
    if (r.estado === 'Entregado') entregadas += 1;
    else if (r.estado === 'Con novedad') conNovedad += 1;
    else if (PENDIENTES.has(r.estado)) pendientes += 1;
  }

  const bodegaNombre = {};
  for (const w of db.prepare('SELECT id, nombre FROM warehouses').all()) bodegaNombre[w.id] = w.nombre;

  const balance = {
    ingresos: round2(ingresos),
    costos: round2(costos),
    margen: round2(ingresos - costos),
    valorDeclarado: round2(declarado),
    moneda: p.moneda || 'USD'
  };

  const resumen = {
    total: rows.length,
    emitidas: rows.length - anuladas,
    pendientes,
    entregadas,
    conNovedad,
    anuladas,
    porEstado,
    porBodega: Object.keys(porBodega).map((k) => ({ id: k, nombre: bodegaNombre[k] || k, total: porBodega[k] }))
      .sort((a, b) => b.total - a.total),
    porTransportista: Object.keys(porTransportista).map((k) => ({ nombre: k, total: porTransportista[k] }))
      .sort((a, b) => b.total - a.total),
    porCliente: Object.keys(porCliente).map((k) => ({ nombre: k, total: porCliente[k] }))
      .sort((a, b) => b.total - a.total).slice(0, 20),
    balance
  };

  const items = rows.map((r) => ({
    id: r.id,
    serie: r.serie || r.numero,
    guia: r.guia,
    cliente: r.cuenta,
    destino: r.destino,
    bodega: bodegaNombre[r.bodega_id] || 'Hub Central',
    transportista: r.transportista,
    estado: r.estado,
    bultos: num(r.bultos) || 1,
    valor: num(r.valor),
    costo: num(r.costo),
    margen: round2(num(r.valor) - num(r.costo)),
    anulada: Boolean(r.anulada),
    created_at: r.created_at
  }));

  const csv = toCsv(
    ['Serie', 'Guía', 'Cliente', 'Destino', 'Bodega', 'Transportista', 'Estado', 'Bultos', 'Valor', 'Costo', 'Margen', 'Anulada', 'Fecha'],
    items.map((i) => [i.serie, i.guia, i.cliente, i.destino, i.bodega, i.transportista, i.estado,
      i.bultos, i.valor, i.costo, i.margen, i.anulada ? 'Sí' : 'No', String(i.created_at).slice(0, 10)])
  );

  return { resumen, items, csv, generatedAt: nowIso() };
}

/* ------------------------------------------------------------------ */
/* Custodia por bodega                                                 */
/* ------------------------------------------------------------------ */

function warehouseCustody(warehouseId, realMode) {
  const args = [realMode ? 0 : 1];
  let filter = 'is_demo = ?';
  if (warehouseId) { filter += ' AND bodega_id = ?'; args.push(String(warehouseId)); }
  const rows = db.prepare('SELECT estado, COUNT(*) AS n FROM shipments WHERE ' + filter + ' GROUP BY estado').all(...args);
  const porEstado = {};
  for (const r of rows) porEstado[r.estado] = Number(r.n);
  const enCustodia = ['Registrado', 'Alistado', 'Despachado'].reduce((s, e) => s + (porEstado[e] || 0), 0);
  return { porEstado, enCustodia };
}

module.exports = {
  SHIPMENT_STATES,
  SHIPMENT_TRANSITIONS,
  FINAL_STATES,
  isShipmentState,
  allowedTransitions,
  canTransition,
  warehouseList,
  warehouseView,
  warehouseRow,
  warehouseSave,
  warehouseCustody,
  defaultWarehouse,
  locationSave,
  locationDelete,
  nextSerie,
  logHistory,
  historyFor,
  logAudit,
  actorLabel,
  auditList,
  logisticsReport,
  toCsv
};
