'use strict';

/**
 * Carga la Base Maestra de clientes y contactos (Excel consolidado) en el CRM.
 *
 * Uso:
 *   node tools/importar-base-maestra.js "Base_Maestra_Clientes_Consolidada_FINAL.xlsx"
 *   node tools/importar-base-maestra.js libro.json   (JSON de tools/leer-xlsx.py)
 *
 * Lee el libro con tools/leer-xlsx.py (requiere Python + openpyxl) y escribe en
 * la misma base SQLite del servidor (DB_PATH o server/data/crm.db):
 *   - accounts               una cuenta por cliente (id = ID cliente de la maestra)
 *   - account_addresses      una fila por dirección consolidada
 *   - account_contacts       hoja Contactos (CON-...)
 *   - account_interactions   hoja Conversaciones (INT-...)
 *   - Prospectos_Eje_2020    se agregan como prospectos de directorio (PRO-EJE-...)
 *
 * Es idempotente: si se vuelve a ejecutar actualiza los datos de la maestra sin
 * tocar la gestión comercial (estado frío/trabajado, notas, cartera) que ya se
 * haya hecho en el CRM. No envía correos ni registra actividad de usuario.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const XLSX = path.resolve(process.argv[2] || path.join(RAIZ, 'Base_Maestra_Clientes_Consolidada_FINAL.xlsx'));

const { db } = require('../server/db.js');

const S = (v) => (v === undefined || v === null ? '' : String(v).trim());
const splitList = (v) => (S(v) ? S(v).split(';').map((p) => p.trim()).filter(Boolean) : []);
const intVal = (v) => {
  const n = parseInt(String(v === undefined || v === null ? '' : v).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
};

function norm(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function primeraCiudad(raw) {
  for (const parte of splitList(raw)) {
    const c = parte.replace(/^\d{3,6}\s*[-–]\s*/, '').trim();
    if (!c || /^\d+$/.test(c) || c === '#' || c === '-' || c === 'CO') continue;
    return c;
  }
  return '';
}

function primerDepartamento(raw) {
  for (const parte of splitList(raw)) {
    const d = parte.trim();
    if (!d || /sin asignar/i.test(d) || d === '#' || d === 'CO') continue;
    return d;
  }
  return '';
}

function primerCorreo(raw) {
  const lista = splitList(raw);
  return lista.find((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) || lista[0] || '';
}

function primerCelular(raw) {
  const lista = splitList(raw);
  return lista.find((v) => /^\d{10}$/.test(v)) || lista[0] || '';
}

function fechaValida(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(S(raw));
  if (!m) return '';
  const y = Number(m[1]);
  if (y < 1900 || y > 2100) return '';
  const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function leerLibro(archivo) {
  if (!fs.existsSync(archivo)) throw new Error('No se encontró el archivo: ' + archivo);
  // También acepta el JSON que produce tools/leer-xlsx.py, útil cuando el
  // servidor no tiene openpyxl: se extrae en local, se sube el JSON y se importa.
  if (/\.json$/i.test(archivo)) {
    const buf = fs.readFileSync(archivo);
    // Acepta UTF-8 (con o sin BOM) y UTF-16LE, que es lo que escribe `>` en PowerShell 5.
    const texto = (buf[0] === 0xFF && buf[1] === 0xFE)
      ? buf.slice(2).toString('utf16le')
      : buf.toString('utf8').replace(/^\uFEFF/, '');
    return JSON.parse(texto);
  }
  const extractor = path.join(__dirname, 'leer-xlsx.py');
  let salida = spawnSync('python', [extractor, archivo], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (salida.error && salida.error.code === 'ENOENT') {
    salida = spawnSync('python3', [extractor, archivo], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  }
  if (salida.error) throw new Error('No se pudo ejecutar Python para leer el Excel: ' + salida.error.message);
  if (salida.status !== 0) throw new Error('No se pudo leer el Excel: ' + String(salida.stderr || '').trim());
  return JSON.parse(salida.stdout);
}

/** Filas de datos de una hoja (sin la fila de encabezados ni filas vacías). */
function filas(libro, hoja) {
  const matriz = libro[hoja];
  if (!Array.isArray(matriz)) throw new Error('El libro no trae la hoja esperada: ' + hoja);
  const encabezado = matriz[0] || [];
  const datos = matriz.slice(1).filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''));
  return { encabezado, datos };
}

/** Inserta una fila a partir de un objeto columna -> valor. */
function insertar(tabla, obj) {
  const cols = Object.keys(obj);
  const sql = `INSERT INTO ${tabla} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  return db.prepare(sql).run(...cols.map((c) => obj[c]));
}

const CAMPOS_MAESTROS_ACTUALIZABLES = [
  'nombre', 'industria', 'direccion', 'ciudad', 'estado', 'contacto', 'telefono', 'tax_id', 'email',
  'clasificacion', 'tipo_relacion', 'estado_cliente', 'sitio_web', 'ciudades', 'departamentos',
  'celulares', 'correos', 'telefonos_originales', 'responsable_historico', 'ultimo_contacto',
  'variantes_nombre', 'ids_origen', 'datos_tecnicos', 'fuentes', 'num_origenes', 'num_conversaciones',
  'criterio_consolidacion', 'alertas'
];

function main() {
  const t0 = Date.now();
  const libro = leerLibro(XLSX);
  const now = new Date().toISOString();

  const base = filas(libro, 'Base_maestra');
  if (!base.encabezado.some((h) => S(h) === 'ID cliente')) throw new Error('La hoja Base_maestra no tiene el formato esperado');

  const contactosHoja = filas(libro, 'Contactos').datos;
  const convHoja = filas(libro, 'Conversaciones').datos;
  const prospectosHoja = filas(libro, 'Prospectos_Eje_2020').datos;
  const consolidaciones = filas(libro, 'Consolidaciones').datos;
  const revisionCel = filas(libro, 'Revision_celulares').datos;
  const revisionCli = filas(libro, 'Revision_clientes').datos;
  const fuentesHoja = filas(libro, 'Fuentes').datos;

  const idPorNombre = new Map();
  const nombrePorId = new Map();
  for (const r of base.datos) {
    const id = S(r[0]);
    const nombre = S(r[1]);
    if (!id || !nombre) continue;
    idPorNombre.set(nombre, id);
    nombrePorId.set(id, nombre);
  }

  const criterioPorId = new Map(consolidaciones.map((r) => [S(r[0]), S(r[8])]));
  const duplicadoPorId = new Map(revisionCli.map((r) => [S(r[0]), { nit: S(r[2]), motivo: S(r[4]) }]));
  const celularesPorNombre = new Map();
  for (const r of revisionCel) {
    const nombre = S(r[0]);
    if (!nombre) continue;
    if (!celularesPorNombre.has(nombre)) celularesPorNombre.set(nombre, []);
    const candidato = S(r[3]);
    if (candidato && celularesPorNombre.get(nombre).indexOf(candidato) < 0) celularesPorNombre.get(nombre).push(candidato);
  }
  const prospectoPorNorm = new Map(prospectosHoja.map((r) => [norm(S(r[1])), { rank: S(r[0]), razon: S(r[1]), tipo: S(r[2]), year: S(r[3]), fuente: S(r[4]), obs: S(r[5]) }]));

  /* Contactos: se agrupan por cliente para deducir el contacto principal. */
  const contactos = [];
  const contactosPorCuenta = new Map();
  let contactosSinCuenta = 0;
  for (const r of contactosHoja) {
    const accountId = idPorNombre.get(S(r[1]));
    if (!accountId) { contactosSinCuenta += 1; continue; }
    const fila = {
      id: S(r[0]) || `CON-${accountId}-${contactos.length + 1}`,
      account_id: accountId,
      nombre: S(r[2]),
      cargo: S(r[3]),
      celulares: S(r[4]),
      correos: S(r[5]),
      telefonos: S(r[6]),
      ciudad: primeraCiudad(r[7]) || S(r[7]),
      responsable: S(r[8]),
      observaciones: S(r[10]),
      calidad_celular: S(r[11]),
      fuentes: S(r[12]),
      num_origenes: Math.max(1, intVal(r[13])),
      created_at: now
    };
    contactos.push(fila);
    if (!contactosPorCuenta.has(accountId)) contactosPorCuenta.set(accountId, []);
    contactosPorCuenta.get(accountId).push(fila);
  }

  /* Conversaciones históricas. */
  const interacciones = [];
  const interaccionesPorCuenta = new Map();
  let interaccionesSinCuenta = 0;
  for (const r of convHoja) {
    const accountId = idPorNombre.get(S(r[1]));
    if (!accountId) { interaccionesSinCuenta += 1; continue; }
    const original = S(r[4]) || S(r[3]);
    const fila = {
      id: S(r[0]) || `INT-${accountId}-${interacciones.length + 1}`,
      account_id: accountId,
      contacto: S(r[2]),
      fecha: fechaValida(r[3]),
      fecha_original: original,
      tipo: S(r[5]),
      detalle: S(r[6]),
      proximo_paso: S(r[7]),
      prioridad: S(r[8]),
      cuenta_conversacion: S(r[9]) === 'Sí' ? 1 : 0,
      fuentes: S(r[10]),
      created_at: now
    };
    interacciones.push(fila);
    if (!interaccionesPorCuenta.has(accountId)) interaccionesPorCuenta.set(accountId, []);
    interaccionesPorCuenta.get(accountId).push(fila);
  }

  /* Cuentas de la maestra. */
  const cuentas = [];
  let conDirectorio = 0;
  for (const r of base.datos) {
    const id = S(r[0]);
    const nombre = S(r[1]);
    if (!id || !nombre) continue;

    const alertas = [];
    const revision = celularesPorNombre.get(nombre) || [];
    if (revision.length) {
      alertas.push('Celular por confirmar: la fuente traía prefijo 606 en ' + revision.length +
        ' número(s); candidato(s) normalizado(s): ' + revision.slice(0, 12).join(', ') +
        (revision.length > 12 ? ' y ' + (revision.length - 12) + ' más' : '') +
        '. Verificar con la fuente antes de usarlo.');
    }
    const duplicado = duplicadoPorId.get(id);
    if (duplicado) {
      alertas.push('Posible duplicado' + (duplicado.nit ? ' (NIT base ' + duplicado.nit + ')' : '') + ': ' + duplicado.motivo);
    }

    const delDirectorio = prospectoPorNorm.get(norm(nombre));
    if (delDirectorio) conDirectorio += 1;
    const filaContactos = contactosPorCuenta.get(id) || [];
    const principal = filaContactos.find((c) => c.nombre && c.nombre !== 'Contacto sin nombre');

    const resumen = S(r[20]);
    const notas = resumen; // texto completo de la gestión histórica; el CRM solo recorta al editar

    cuentas.push({
      id,
      nombre,
      industria: splitList(S(r[11]))[0] || '',
      tamano: '',
      direccion: S(r[8]),
      ciudad: primeraCiudad(r[6]),
      estado: primerDepartamento(r[7]),
      zip: '',
      contacto: principal ? principal.nombre : '',
      telefono: primerCelular(r[14]),
      salud: 60,
      arr: 0,
      riesgo: 'Medio',
      owner: '',
      owner_id: '',
      created_at: now,
      is_demo: 0,
      tax_id: S(r[4]),
      email: primerCorreo(r[15]),
      tipo: 'empresa',
      tags: delDirectorio ? 'Directorio Eje Cafetero 2020' : '',
      notas,
      gestion: notas ? 'trabajado' : 'frio',
      notas_at: '',
      notas_por: notas ? 'Base maestra' : '',
      clasificacion: S(r[13]),
      tipo_relacion: S(r[3]),
      estado_cliente: S(r[10]),
      sitio_web: S(r[9]),
      ciudades: S(r[6]),
      departamentos: S(r[7]),
      celulares: S(r[14]),
      correos: S(r[15]),
      telefonos_originales: S(r[21]),
      responsable_historico: S(r[12]),
      ultimo_contacto: fechaValida(r[19]) || S(r[19]),
      variantes_nombre: S(r[2]),
      ids_origen: S(r[5]),
      datos_tecnicos: S(r[22]),
      fuentes: S(r[23]),
      num_origenes: intVal(r[24]),
      num_conversaciones: intVal(r[18]),
      criterio_consolidacion: criterioPorId.get(id) || '',
      alertas: alertas.join(' | ')
    });
  }

  /* Prospectos del directorio Eje Cafetero 2020 que no están en la base. */
  const idsBase = new Set(cuentas.map((c) => c.id));
  const nombresBaseNorm = new Set(cuentas.map((c) => norm(c.nombre)));
  const prospectosNuevos = [];
  let prospectosYaEnBase = 0;
  for (const p of prospectoPorNorm.values()) {
    if (nombresBaseNorm.has(norm(p.razon))) { prospectosYaEnBase += 1; continue; }
    const id = 'PRO-EJE-' + String(p.rank).padStart(3, '0');
    if (idsBase.has(id)) continue;
    prospectosNuevos.push({
      id,
      nombre: p.razon,
      industria: '',
      tamano: '',
      direccion: '',
      ciudad: '',
      estado: '',
      zip: '',
      contacto: '',
      telefono: '',
      salud: 60,
      arr: 0,
      riesgo: 'Medio',
      owner: '',
      owner_id: '',
      created_at: now,
      is_demo: 0,
      tax_id: '',
      email: '',
      tipo: 'empresa',
      tags: 'Prospecto Eje Cafetero 2020',
      notas: '',
      gestion: 'frio',
      notas_at: '',
      notas_por: '',
      clasificacion: '',
      tipo_relacion: 'Prospecto de directorio empresarial',
      estado_cliente: '',
      sitio_web: '',
      ciudades: '',
      departamentos: '',
      celulares: '',
      correos: '',
      telefonos_originales: '',
      responsable_historico: '',
      ultimo_contacto: '',
      variantes_nombre: '',
      ids_origen: '',
      datos_tecnicos: `Ranking N.º ${p.rank} · Resultados financieros ${p.year} · ${p.tipo}`,
      fuentes: `${p.fuente} | Prospectos_Eje_2020`,
      num_origenes: 1,
      num_conversaciones: 0,
      criterio_consolidacion: '',
      alertas: ''
    });
  }

  const resumen = {
    clientes: cuentas.length,
    creados: 0,
    actualizados: 0,
    contactos: contactos.length,
    interacciones: interacciones.length,
    prospectos_nuevos: prospectosNuevos.length,
    prospectos_ya_en_base: prospectosYaEnBase,
    direcciones: 0,
    sin_cuenta_contactos: contactosSinCuenta,
    sin_cuenta_interacciones: interaccionesSinCuenta,
    fuentes_historicas: fuentesHoja.length
  };

  const existeCuenta = db.prepare('SELECT id, tags FROM accounts WHERE id = ?');
  const actualizarCuenta = db.prepare(`UPDATE accounts SET ${CAMPOS_MAESTROS_ACTUALIZABLES.map((c) => c + ' = ?').join(', ')} WHERE id = ?`);
  const borrarDirecciones = db.prepare("DELETE FROM account_addresses WHERE account_id = ? AND id LIKE ?");
  const addrStmt = db.prepare(`INSERT OR REPLACE INTO account_addresses
      (id, account_id, tipo, etiqueta, linea1, linea2, ciudad, estado, zip, pais, predeterminada, created_at)
      VALUES (?, ?, 'envio', ?, ?, '', '', '', '', 'Colombia', ?, ?)`);
  const contactoStmt = db.prepare(`INSERT OR REPLACE INTO account_contacts
      (id, account_id, nombre, cargo, celulares, correos, telefonos, ciudad, responsable, observaciones,
       calidad_celular, fuentes, num_origenes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const interaccionStmt = db.prepare(`INSERT OR REPLACE INTO account_interactions
      (id, account_id, contacto, fecha, fecha_original, tipo, detalle, proximo_paso, prioridad,
       cuenta_conversacion, fuentes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  db.exec('BEGIN');
  try {
    for (const c of cuentas.concat(prospectosNuevos)) {
      const previa = existeCuenta.get(c.id);
      if (previa) {
        // En cuentas ya existentes solo se refrescan los campos de la maestra;
        // la gestión comercial (notas, frío/trabajado, cartera, etiquetas) no se toca.
        actualizarCuenta.run(
          c.nombre, c.industria, c.direccion, c.ciudad, c.estado, c.contacto, c.telefono, c.tax_id, c.email,
          c.clasificacion, c.tipo_relacion, c.estado_cliente, c.sitio_web, c.ciudades, c.departamentos,
          c.celulares, c.correos, c.telefonos_originales, c.responsable_historico, c.ultimo_contacto,
          c.variantes_nombre, c.ids_origen, c.datos_tecnicos, c.fuentes, c.num_origenes, c.num_conversaciones,
          c.criterio_consolidacion, c.alertas, c.id
        );
        const tagsActuales = String(previa.tags || '');
        const tagsQueFaltan = splitList(c.tags).filter((t) => tagsActuales.indexOf(t) < 0);
        if (tagsQueFaltan.length) {
          db.prepare('UPDATE accounts SET tags = ? WHERE id = ?').run([tagsActuales].concat(tagsQueFaltan).filter(Boolean).join(', '), c.id);
        }
        resumen.actualizados += 1;
      } else {
        insertar('accounts', c);
        resumen.creados += 1;
      }

      /* Direcciones: una fila por dirección consolidada, solo de la maestra. */
      if (!c.id.startsWith('PRO-EJE-')) {
        borrarDirecciones.run(c.id, c.id + '-A%');
        const direcciones = splitList(c.direccion).filter((d) => d && d !== 'CO' && d !== 'No aplica' && d !== '#');
        direcciones.forEach((d, i) => {
          addrStmt.run(c.id + '-A' + (i + 1), c.id, i === 0 ? 'Principal' : 'Dirección ' + (i + 1), d.slice(0, 400), i === 0 ? 1 : 0, now);
          resumen.direcciones += 1;
        });
      }
    }

    for (const k of contactos) {
      contactoStmt.run(k.id, k.account_id, k.nombre, k.cargo, k.celulares, k.correos, k.telefonos, k.ciudad,
        k.responsable, k.observaciones, k.calidad_celular, k.fuentes, k.num_origenes, k.created_at);
    }
    for (const it of interacciones) {
      interaccionStmt.run(it.id, it.account_id, it.contacto, it.fecha, it.fecha_original, it.tipo, it.detalle,
        it.proximo_paso, it.prioridad, it.cuenta_conversacion, it.fuentes, it.created_at);
    }

    const jobId = 'IMP-BASE-MAESTRA';
    resumen.duracion_ms = Date.now() - t0;
    const detalle = JSON.stringify(resumen);
    db.prepare(`INSERT OR REPLACE INTO import_jobs (id, tipo, total, creados, rechazados, detalle, actor, created_at)
                VALUES (?, 'base_maestra', ?, ?, ?, ?, 'Sistema (base maestra)', ?)`)
      .run(jobId, cuentas.length + prospectosNuevos.length, resumen.creados + resumen.actualizados,
        contactosSinCuenta + interaccionesSinCuenta, detalle, now);
    db.prepare(`INSERT INTO audit_log (actor_id, actor, accion, entidad, entidad_id, detalle, ts)
                VALUES ('', 'Sistema', 'importar', 'base_maestra', ?, ?, ?)`)
      .run(jobId, `Base maestra: ${resumen.creados} cuentas nuevas, ${resumen.actualizados} actualizadas, ` +
        `${resumen.contactos} contactos, ${resumen.interacciones} interacciones, ${resumen.prospectos_nuevos} prospectos`, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  console.log('Base maestra importada en ' + path.relative(RAIZ, XLSX));
  console.log(JSON.stringify(resumen, null, 2));
  if (contactosSinCuenta || interaccionesSinCuenta) {
    console.warn('Aviso: ' + contactosSinCuenta + ' contactos y ' + interaccionesSinCuenta + ' interacciones sin cliente asociado.');
  }
}

try {
  main();
} catch (err) {
  console.error('Error importando la base maestra: ' + (err && err.message ? err.message : err));
  process.exitCode = 1;
}
