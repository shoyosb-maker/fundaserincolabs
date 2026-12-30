'use strict';

/* Valida y compila los datos de la Academia (ruta, quiz y negociación) en server/media/academia-data.json. */
const fs = require('node:fs');
const path = require('node:path');

const ruta = require('./ruta-content.js');
const quiz = require('./quiz-content.js');
const negociacion = require('./negociacion-content.js');

const OUT = path.join(__dirname, '..', '..', 'server', 'media', 'academia-data.json');
const errores = [];

/* Ruta */
if (ruta.length !== 7) errores.push(`La ruta debe tener 7 módulos (hoy ${ruta.length}).`);
ruta.forEach((m, i) => {
  if (m.n !== i + 1) errores.push(`${m.id}: n no coincide con el orden`);
  if (!m.paginas || m.paginas.length < 3) errores.push(`${m.id}: faltan páginas`);
  if (!m.claves || m.claves.length < 3) errores.push(`${m.id}: faltan claves`);
  if (!m.checklist || m.checklist.length < 3) errores.push(`${m.id}: falta checklist`);
  if (!m.reto || !Array.isArray(m.reto.opciones) || m.reto.correcta < 0 || m.reto.correcta >= m.reto.opciones.length) {
    errores.push(`${m.id}: reto inválido`);
  }
});

/* Millonario */
const niveles = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000];
const millonario = { niveles: niveles.map((premio, i) => ({ n: i + 1, premio, seguro: i === 4 || i === 9 })) };
for (const tier of ['facil', 'media', 'dificil']) {
  const lista = quiz[tier] || [];
  if (lista.length < 15) errores.push(`Quiz ${tier}: se necesitan al menos 15 preguntas (hoy ${lista.length})`);
  const vistas = new Set();
  lista.forEach((p, i) => {
    if (!p.q || vistas.has(p.q)) errores.push(`Quiz ${tier}[${i}]: pregunta vacía o duplicada`);
    vistas.add(p.q);
    if (!Array.isArray(p.op) || p.op.length < 3 || p.op.length > 4) errores.push(`Quiz ${tier}[${i}]: opciones inválidas`);
    if (!(p.c >= 0 && p.c < p.op.length)) errores.push(`Quiz ${tier}[${i}]: índice correcto fuera de rango`);
    if (!p.exp) errores.push(`Quiz ${tier}[${i}]: falta explicación`);
  });
}
millonario.preguntas = quiz;

/* Negociación */
const escenarios = negociacion.map((s) => ({
  id: s.id, nombre: s.nombre, icono: s.icono, color: s.color, avatar: s.avatar,
  empresa: s.empresa, contacto: s.contacto, cargo: s.cargo, contexto: s.contexto, dolor: s.dolor,
  preguntas: (s.preguntas || []).map((p) => ({
    q: p.q,
    opciones: (p.opciones || []).map((o) => ({ t: o[0], p: o[1], f: o[2] }))
  }))
}));
if (escenarios.length < 8) errores.push(`Negociación: se esperaban 8 sectores (hoy ${escenarios.length})`);
const ids = new Set();
escenarios.forEach((s) => {
  if (ids.has(s.id)) errores.push(`Negociación: id duplicado ${s.id}`);
  ids.add(s.id);
  if (s.preguntas.length < 5) errores.push(`Negociación ${s.id}: se esperaban 5 preguntas (hoy ${s.preguntas.length})`);
  s.preguntas.forEach((p, qi) => {
    if (p.opciones.length !== 3) errores.push(`Negociación ${s.id}[${qi}]: se esperaban 3 opciones`);
    const pts = p.opciones.map((o) => o.p);
    if (!pts.includes(10) || !pts.includes(0)) errores.push(`Negociación ${s.id}[${qi}]: debe tener una opción de 10 y una de 0`);
    p.opciones.forEach((o, oi) => {
      if (!o.t || !o.f) errores.push(`Negociación ${s.id}[${qi}].opcion[${oi}]: texto o feedback vacío`);
      if (![0, 6, 10].includes(o.p)) errores.push(`Negociación ${s.id}[${qi}].opcion[${oi}]: puntaje no permitido (${o.p})`);
    });
  });
});

if (errores.length) {
  console.error('Errores:\n - ' + errores.join('\n - '));
  process.exit(1);
}

const data = {
  version: 1,
  actualizado: new Date().toISOString().slice(0, 10),
  ruta,
  millonario,
  negociacion: { escenarios }
};
fs.writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n', 'utf8');
const totalQuiz = ['facil', 'media', 'dificil'].reduce((n, t) => n + quiz[t].length, 0);
console.log(`academia-data.json: ${ruta.length} cartillas · ${totalQuiz} preguntas (${quiz.facil.length}/${quiz.media.length}/${quiz.dificil.length}) · ${escenarios.length} sectores · ${escenarios.reduce((n, s) => n + s.preguntas.length, 0)} preguntas de negociación.`);
