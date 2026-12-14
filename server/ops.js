'use strict';

/**
 * Servicios de apoyo del CRM: utilidades, auditoria y el informe de cartera.
 * La operacion logistica (bodega, guias y envios) ya no forma parte del CRM.
 */

const { db } = require('./db');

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

function csvCell(value) {
  const s = String(value === undefined || value === null ? '' : value);
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return lines.join('\r\n');
}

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
    console.error('auditoria: no se pudo registrar', err.message);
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

/**
 * Informe de clientes por departamento, ciudad, comercial y riesgo, con el
 * valor de la cartera (ARR) y la exportacion en CSV.
 */
function clientsReport(payload, realMode) {
  const p = payload || {};
  const where = ['is_demo = ?'];
  const args = [realMode ? 0 : 1];
  if (p.estado) { where.push('estado = ?'); args.push(String(p.estado)); }
  if (p.ciudad) { where.push('ciudad = ?'); args.push(String(p.ciudad)); }
  if (p.owner) { where.push('(owner LIKE ? OR owner_id = ?)'); args.push('%' + p.owner + '%', String(p.owner)); }
  if (p.cliente) { where.push('(nombre LIKE ? OR id = ?)'); args.push('%' + p.cliente + '%', String(p.cliente)); }
  if (Array.isArray(p.cuentaIds)) {
    if (!p.cuentaIds.length) {
      where.push('1 = 0');
    } else {
      where.push('id IN (' + p.cuentaIds.map(() => '?').join(', ') + ')');
      p.cuentaIds.forEach((id) => args.push(String(id)));
    }
  }
  const desde = dateOnly(p.desde);
  const hasta = dateOnly(p.hasta);
  if (desde) { where.push('substr(created_at,1,10) >= ?'); args.push(desde); }
  if (hasta) { where.push('substr(created_at,1,10) <= ?'); args.push(hasta); }

  const rows = db.prepare('SELECT * FROM accounts WHERE ' + where.join(' AND ') + ' ORDER BY nombre COLLATE NOCASE')
    .all(...args);

  const porEstado = {};
  const porCiudad = {};
  const porOwner = {};
  const porRiesgo = {};
  let cartera = 0;
  for (const r of rows) {
    const dep = String(r.estado || '').trim() || 'Sin departamento';
    porEstado[dep] = (porEstado[dep] || 0) + 1;
    const ciu = String(r.ciudad || '').trim() || 'Sin ciudad';
    porCiudad[ciu] = (porCiudad[ciu] || 0) + 1;
    const own = String(r.owner || '').trim() || 'Sin asignar';
    porOwner[own] = (porOwner[own] || 0) + 1;
    const riesgo = String(r.riesgo || '').trim() || 'Sin dato';
    porRiesgo[riesgo] = (porRiesgo[riesgo] || 0) + 1;
    cartera = round2(cartera + num(r.arr));
  }

  const ordenar = (map, limite) => Object.keys(map)
    .map((k) => ({ nombre: k, total: map[k] }))
    .sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre))
    .slice(0, limite || 50);

  const items = rows.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    contacto: r.contacto || '',
    telefono: r.telefono || '',
    email: r.email || '',
    ciudad: r.ciudad || '',
    estado: r.estado || '',
    owner: r.owner || '',
    salud: num(r.salud),
    cartera: num(r.arr),
    riesgo: r.riesgo || '',
    created_at: r.created_at || ''
  }));

  const csv = toCsv(
    ['Cliente', 'Contacto', 'Telefono', 'Correo', 'Ciudad', 'Departamento', 'Comercial', 'Salud', 'Cartera', 'Riesgo', 'Alta'],
    items.map((i) => [i.nombre, i.contacto, i.telefono, i.email, i.ciudad, i.estado, i.owner,
      i.salud, i.cartera, i.riesgo, String(i.created_at).slice(0, 10)])
  );

  return {
    resumen: {
      total: items.length,
      cartera,
      sinAsignar: rows.filter((r) => !r.owner_id && !String(r.owner || '').trim()).length,
      enRiesgo: rows.filter((r) => num(r.salud) > 0 && num(r.salud) < 50).length,
      porEstado: ordenar(porEstado),
      porCiudad: ordenar(porCiudad, 20),
      porOwner: ordenar(porOwner),
      porRiesgo: ordenar(porRiesgo)
    },
    items,
    csv,
    generatedAt: nowIso()
  };
}

module.exports = {
  nowIso,
  text,
  num,
  round2,
  dateOnly,
  toCsv,
  actorLabel,
  logAudit,
  auditList,
  clientsReport
};