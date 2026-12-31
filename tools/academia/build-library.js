'use strict';

/**
 * Genera server/media/academia-library.json a partir de los materiales en
 * tools/academia/materiales/*.md. Cada archivo lleva una cabecera simple:
 *
 *   ---
 *   id: MAT-CAP-01
 *   orden: 1
 *   titulo: ...
 *   categoria: Capacitación
 *   tipo: guia
 *   resumen: ...
 *   etiquetas: inducción, ventas
 *   fijado: true
 *   ---
 *   ## Contenido en el formato que entiende lbTexto()
 */

const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, 'materiales');
const OUT = path.join(__dirname, '..', '..', 'server', 'media', 'academia-library.json');

const CATEGORIAS = ['Guía de ventas', 'Producto', 'Precios y cotizaciones', 'Objeciones',
  'Procesos internos', 'Plantillas', 'Capacitación', 'Marketing', 'Demos interactivas',
  'Portafolio y marca', 'Propuestas', 'Otro'];
const TIPOS = ['guia', 'documento', 'video', 'enlace', 'plantilla'];

function parse(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`${path.basename(file)}: falta la cabecera ---`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, contenido: m[2].trim() };
}

function main() {
  const archivos = fs.readdirSync(DIR).filter((f) => f.endsWith('.md')).sort();
  const items = [];
  const errores = [];
  for (const archivo of archivos) {
    const { meta, contenido } = parse(path.join(DIR, archivo));
    const item = {
      id: String(meta.id || '').trim(),
      titulo: String(meta.titulo || '').trim(),
      categoria: CATEGORIAS.includes(meta.categoria) ? meta.categoria : 'Otro',
      tipo: TIPOS.includes(meta.tipo) ? meta.tipo : 'guia',
      resumen: String(meta.resumen || '').trim(),
      contenido,
      enlace: String(meta.enlace || '').trim(),
      etiquetas: String(meta.etiquetas || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean).slice(0, 12),
      fijado: String(meta.fijado || '').toLowerCase() !== 'false',
      orden: Number(meta.orden) || 99
    };
    if (!/^MAT-CAP-\d{2}$/.test(item.id)) errores.push(`${archivo}: id inválido (${item.id})`);
    if (item.titulo.length < 3 || item.titulo.length > 140) errores.push(`${archivo}: título fuera de rango (${item.titulo.length})`);
    if (item.resumen.length > 300) errores.push(`${archivo}: resumen > 300 (${item.resumen.length})`);
    if (item.contenido.length > 19500) errores.push(`${archivo}: contenido > 19500 (${item.contenido.length})`);
    if (!item.contenido) errores.push(`${archivo}: contenido vacío`);
    items.push(item);
  }
  const ids = new Set();
  for (const it of items) {
    if (ids.has(it.id)) errores.push(`id duplicado: ${it.id}`);
    ids.add(it.id);
  }
  if (errores.length) {
    console.error('Errores:\n - ' + errores.join('\n - '));
    process.exit(1);
  }
  items.sort((a, b) => a.orden - b.orden || a.id.localeCompare(b.id));
  const salida = items.map(({ orden, ...rest }) => rest);
  fs.writeFileSync(OUT, JSON.stringify(salida, null, 2) + '\n', 'utf8');
  const total = salida.reduce((n, i) => n + i.contenido.length, 0);
  console.log(`${salida.length} materiales escritos en ${path.relative(process.cwd(), OUT)} (${(total / 1000).toFixed(1)} mil caracteres).`);
  for (const it of salida) console.log(` ${it.id}  ${String(it.contenido.length).padStart(5)}  ${it.categoria.padEnd(24)} ${it.titulo}`);
}

main();
