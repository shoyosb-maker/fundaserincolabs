'use strict';

/**
 * Importación/exportación CSV de Fase 1. Aquí solo vive el análisis puro
 * (lectura del archivo, plantillas y validación de campos); la escritura en
 * base de datos la hace api.js con sus propios helpers.
 */

const MAX_ROWS = 2000;

const TEMPLATES = {
  clientes: {
    label: 'Clientes y direcciones',
    columns: ['client_name', 'tipo', 'tax_id', 'email', 'phone', 'address_line', 'city', 'state', 'zip', 'warehouse', 'notes'],
    required: ['client_name', 'email', 'address_line', 'city', 'state', 'zip'],
    example: [
      'client_name,tipo,tax_id,email,phone,address_line,city,state,zip,warehouse,notes',
      'Rancho El Roble,empresa,900123456,compras@ranchoelroble.com,+1 305 555 0101,1200 NW 21st St,Miami,FL,33142,Hub Central,Cliente mayorista'
    ]
  },
  envios: {
    label: 'Envíos',
    columns: ['client_name', 'email', 'phone', 'address_line', 'city', 'state', 'zip', 'warehouse', 'reference', 'packages', 'weight', 'valor', 'notes'],
    required: ['client_name', 'address_line', 'city', 'state', 'zip'],
    example: [
      'client_name,email,phone,address_line,city,state,zip,warehouse,reference,packages,weight,valor,notes',
      'Rancho El Roble,compras@ranchoelroble.com,+1 305 555 0101,1200 NW 21st St,Miami,FL,33142,Hub Central,REF-1001,2,4.5,320,Entrega en recepción'
    ]
  },
  prospectos: {
    label: 'Prospectos',
    columns: ['client_name', 'contacto', 'email', 'phone', 'city', 'state', 'origen', 'valor', 'etapa', 'owner', 'notes'],
    required: ['client_name'],
    example: [
      'client_name,contacto,email,phone,city,state,origen,valor,etapa,owner,notes',
      'Hacienda La Esperanza,María Gómez,maria@laesperanza.com,+1 512 555 0177,Austin,TX,Formulario web,1500,Nuevo,,Interesada en 50 hebillas'
    ]
  }
};

function template(tipo) {
  const t = TEMPLATES[tipo];
  if (!t) throw new Error('Tipo de importación no válido');
  return { tipo, label: t.label, columns: t.columns, required: t.required, csv: t.example.join('\r\n') + '\r\n' };
}

function detectDelimiter(line) {
  const commas = (line.match(/,/g) || []).length;
  const semis = (line.match(/;/g) || []).length;
  const tabs = (line.match(/\t/g) || []).length;
  if (tabs > commas && tabs > semis) return '\t';
  return semis > commas ? ';' : ',';
}

/** Parser CSV con comillas, saltos de línea internos y BOM. */
function parseCsv(input) {
  let raw = String(input === undefined || input === null ? '' : input);
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
  if (!raw.trim()) return { headers: [], rows: [] };

  const firstLine = raw.split(/\r?\n/)[0] || '';
  const delim = detectDelimiter(firstLine);

  const records = [];
  let field = '';
  let row = [];
  let inQuotes = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === delim) { row.push(field); field = ''; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') { row.push(field); records.push(row); row = []; field = ''; continue; }
    field += ch;
  }
  if (field.length || row.length) { row.push(field); records.push(row); }

  const clean = records.filter((r) => r.some((c) => String(c).trim() !== ''));
  if (!clean.length) return { headers: [], rows: [] };
  const headers = clean[0].map((h) => String(h).trim().toLowerCase());
  const rows = clean.slice(1).map((cells, index) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = String(cells[i] === undefined ? '' : cells[i]).trim(); });
    obj.__fila = index + 2; // 1 = encabezado
    return obj;
  });
  return { headers, rows };
}

function validate(tipo, parsed) {
  const t = TEMPLATES[tipo];
  if (!t) throw new Error('Tipo de importación no válido');
  if (!parsed.headers.length) throw new Error('El archivo está vacío o no tiene encabezados');
  const faltantes = t.required.filter((col) => parsed.headers.indexOf(col) === -1);
  if (faltantes.length) {
    throw new Error('Faltan columnas obligatorias: ' + faltantes.join(', '));
  }
  if (parsed.rows.length > MAX_ROWS) {
    throw new Error(`El archivo supera el límite de ${MAX_ROWS} filas por carga`);
  }
  return t;
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function toCsv(headers, rows) {
  const cell = (v) => {
    const s = String(v === undefined || v === null ? '' : v);
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [headers.map(cell).join(',')];
  for (const row of rows) lines.push(row.map(cell).join(','));
  return lines.join('\r\n');
}

module.exports = { MAX_ROWS, TEMPLATES, template, parseCsv, validate, isEmail, toCsv };
