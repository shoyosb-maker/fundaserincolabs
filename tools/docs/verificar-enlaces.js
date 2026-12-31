'use strict';

/**
 * Verifica enlaces relativos y artefactos documentales mínimos.
 * Uso: node tools/docs/verificar-enlaces.js
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const errores = [];

function walk(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'manual-usuario' && e.name !== 'imagenes') walk(p, out); }
    else if (e.name.endsWith('.md')) out.push(p);
  }
}

const archivos = [];
walk(path.join(ROOT, 'docs'), archivos);
walk(path.join(ROOT, 'kit-documentacion'), archivos);

let enlaces = 0;
for (const file of archivos) {
  const raw = fs.readFileSync(file, 'utf8');
  for (const m of raw.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const link = m[1].trim();
    if (/^(https?:|#|mailto:)/.test(link)) continue;
    // Los templates del kit usan marcadores como POSTA-YYYY-MM-DD-<hito>.md
    if (/YYYY|<[^>]+>/.test(link)) continue;
    const target = path.resolve(path.dirname(file), link.split('#')[0]);
    enlaces += 1;
    if (!fs.existsSync(target)) errores.push(`Enlace roto en ${path.relative(ROOT, file)} -> ${link}`);
  }
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (/^docs\/(0[1-6]-|postas\/|README\.md)/.test(rel)) {
    if (/\[Ej\./.test(raw)) errores.push(`Placeholder de ejemplo sin reemplazar en ${rel}`);
  }
}

const requeridos = [
  'docs/README.md',
  'docs/01-radiografia-sistema.md',
  'docs/02-roadmap-dual.md',
  'docs/03-arquitectura-torres.md',
  'docs/04-componentes-estructurales.md',
  'docs/05-atributos-transversales.md',
  'docs/06-scrum-y-trazabilidad.md',
  'docs/export/documentacion-interactiva.html',
  'docs/export/documentacion-sistema-2026-12-31.pdf',
  'docs/export/imagenes/arquitectura-torres.svg',
  'docs/export/imagenes/flujo-rpc.svg',
  'kit-documentacion/a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md',
  'kit-documentacion/anexos/anexo-01-analisis-objeto-si.md',
  'kit-documentacion/anexos/anexo-04-plantilla-posta-y-torres.md',
  'kit-documentacion/anexos/anexo-05-prompt-artefacto-html.md',
  'kit-documentacion/plantillas/06-scrum-y-trazabilidad.md'
];
for (const rel of requeridos) {
  if (!fs.existsSync(path.join(ROOT, rel))) errores.push(`Falta artefacto requerido: ${rel}`);
}

const postas = fs.existsSync(path.join(ROOT, 'docs', 'postas')) ? fs.readdirSync(path.join(ROOT, 'docs', 'postas')).filter((f) => f.endsWith('.md')) : [];
if (!postas.length) errores.push('No hay postas en docs/postas');

if (errores.length) {
  console.error('Errores de documentación:\n - ' + errores.join('\n - '));
  process.exit(1);
}
console.log(`Documentación OK: ${archivos.length} archivos .md, ${enlaces} enlaces relativos válidos, ${postas.length} postas, ${requeridos.length} artefactos requeridos.`);
