'use strict';

/* Valida y compila los datos de la Academia (ruta, quiz y negociación) en server/media/academia-data.json. */
const fs = require('node:fs');
const path = require('node:path');

const ruta = require('./ruta-content.js');
const rutaMarketing = require('./ruta-marketing-content.js');
const quiz = require('./quiz-content.js');
const negociacion = require('./negociacion-content.js');
const { detective, match } = require('./detective-match-content.js');
const { objeciones, prometo, propuesta } = require('./objeciones-prometo-propuesta-content.js');
const { crisis, chat } = require('./crisis-chat-content.js');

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

/* Ruta de Marketing */
if (!Array.isArray(rutaMarketing) || rutaMarketing.length < 5) errores.push(`La ruta de Marketing debe tener al menos 5 módulos (hoy ${Array.isArray(rutaMarketing) ? rutaMarketing.length : 0}).`);
(rutaMarketing || []).forEach((m, i) => {
  if (m.n !== i + 1) errores.push(`${m.id}: n no coincide con el orden en ruta de Marketing`);
  if (!m.paginas || m.paginas.length < 3) errores.push(`${m.id}: faltan páginas en ruta de Marketing`);
  if (!m.claves || m.claves.length < 3) errores.push(`${m.id}: faltan claves en ruta de Marketing`);
  if (!m.checklist || m.checklist.length < 3) errores.push(`${m.id}: falta checklist en ruta de Marketing`);
  if (!m.reto || !Array.isArray(m.reto.opciones) || m.reto.correcta < 0 || m.reto.correcta >= m.reto.opciones.length) {
    errores.push(`${m.id}: reto inválido en ruta de Marketing`);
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

/* Detective del cliente */
if (!detective || detective.casos.length < 6) errores.push('Detective: se esperaban al menos 6 casos');
const dims = new Set((detective.dimensiones || []).map((d) => d.id));
(detective.casos || []).forEach((c) => {
  if (!c.id || !c.contexto || !c.dolor) errores.push(`Detective ${c.id || '?'}: faltan datos base`);
  if (!c.preguntas || c.preguntas.length !== 8) errores.push(`Detective ${c.id}: se esperaban 8 preguntas (hoy ${c.preguntas ? c.preguntas.length : 0})`);
  const cubiertas = new Set();
  (c.preguntas || []).forEach((p, i) => {
    if (!p.t || !p.r || !p.f) errores.push(`Detective ${c.id}[${i}]: falta texto, respuesta o feedback`);
    if (p.p === 10) { if (!dims.has(p.dim)) errores.push(`Detective ${c.id}[${i}]: dimensión inválida`); else cubiertas.add(p.dim); }
    else if (p.p !== 0) errores.push(`Detective ${c.id}[${i}]: puntaje no permitido (${p.p})`);
  });
  dims.forEach((d) => { if (!cubiertas.has(d)) errores.push(`Detective ${c.id}: falta pregunta de dimensión ${d}`); });
  const cierre = c.cierre || {};
  if (!cierre.pregunta || !Array.isArray(cierre.opciones) || cierre.opciones.length !== 3 || cierre.opciones.filter((o) => o.ok).length !== 1) {
    errores.push(`Detective ${c.id}: cierre inválido`);
  }
});

/* Match */
if (!match || match.tableros.length < 3) errores.push('Match: se esperaban 3 tableros');
(match.tableros || []).forEach((b) => {
  if (!b.id || !Array.isArray(b.parejas) || b.parejas.length < 7) errores.push(`Match ${b.id || '?'}: parejas insuficientes`);
  const vistos = new Set();
  (b.parejas || []).forEach((p, i) => {
    if (!p.a || !p.b) errores.push(`Match ${b.id}[${i}]: pareja incompleta`);
    if (vistos.has(p.a) || vistos.has(p.b)) errores.push(`Match ${b.id}[${i}]: texto duplicado`);
    vistos.add(p.a); vistos.add(p.b);
  });
});

/* Objeciones */
if (!objeciones || objeciones.items.length < 15) errores.push('Objeciones: se esperaban al menos 15');
(objeciones.items || []).forEach((it, i) => {
  if (!it.frase || !Array.isArray(it.op) || it.op.length !== 3) errores.push(`Objeciones[${i}]: estructura inválida`);
  const pts = (it.op || []).map((o) => o.p);
  if (!pts.includes(10) || !pts.includes(0)) errores.push(`Objeciones[${i}]: debe tener 10 y 0`);
  (it.op || []).forEach((o, oi) => {
    if (!o.t || !o.f) errores.push(`Objeciones[${i}][${oi}]: texto o feedback vacío`);
    if (![0, 6, 10].includes(o.p)) errores.push(`Objeciones[${i}][${oi}]: puntaje no permitido`);
  });
});

/* Prometo */
if (!prometo || prometo.items.length < 15) errores.push('Prometo: se esperaban al menos 15 afirmaciones');
(prometo.items || []).forEach((it, i) => {
  if (!it.t || typeof it.ok !== 'boolean' || !it.exp) errores.push(`Prometo[${i}]: estructura inválida`);
});
if ((prometo.items || []).every((it) => it.ok)) errores.push('Prometo: todas verdaderas');
if ((prometo.items || []).filter((it) => it.ok).length < 5 || (prometo.items || []).filter((it) => !it.ok).length < 5) errores.push('Prometo: debe haber al menos 5 de cada lado');

/* Propuesta */
if (!propuesta || propuesta.escenarios.length < 3) errores.push('Propuesta: se esperaban 3 escenarios');
(propuesta.escenarios || []).forEach((e) => {
  if (!e.id || e.correctas.length !== 8 || e.distractores.length !== 4) errores.push(`Propuesta ${e.id || '?'}: se esperaban 8 correctas y 4 distractores`);
  (e.distractores || []).forEach((d, i) => { if (!d.t || !d.f) errores.push(`Propuesta ${e.id}[${i}]: distractor incompleto`); });
});

/* Crisis */
if (!crisis || crisis.casos.length < 4) errores.push('Crisis: se esperaban al menos 4 casos');
(crisis.casos || []).forEach((c) => {
  if (!c.id || !c.contexto || !Array.isArray(c.pasos) || c.pasos.length !== 4) errores.push(`Crisis ${c.id || '?'}: estructura inválida`);
  (c.pasos || []).forEach((p, i) => {
    if (!p.q || !Array.isArray(p.op) || p.op.length !== 3) errores.push(`Crisis ${c.id}[${i}]: paso inválido`);
    const pts = (p.op || []).map((o) => o.p);
    if (!pts.includes(10) || !pts.includes(0)) errores.push(`Crisis ${c.id}[${i}]: debe tener 10 y 0`);
    (p.op || []).forEach((o, oi) => {
      if (!o.t || !o.f) errores.push(`Crisis ${c.id}[${i}][${oi}]: texto o feedback vacío`);
      if (![0, 6, 10].includes(o.p)) errores.push(`Crisis ${c.id}[${i}][${oi}]: puntaje no permitido`);
    });
  });
});

/* Chat IA */
if (!chat || chat.escenarios.length < 6) errores.push('Chat IA: se esperaban al menos 6 sectores');
(chat.escenarios || []).forEach((s) => {
  if (!s.id || !s.apertura || !Array.isArray(s.pistas) || s.pistas.length < 6) errores.push(`Chat ${s.id || '?'}: estructura inválida`);
  (s.pistas || []).forEach((p, i) => { if (!Array.isArray(p.k) || !p.k.length || !p.r) errores.push(`Chat ${s.id}[${i}]: pista inválida`); });
});

if (errores.length) {
  console.error('Errores:\n - ' + errores.join('\n - '));
  process.exit(1);
}

const data = {
  version: 1,
  actualizado: new Date().toISOString().slice(0, 10),
  ruta,
  rutaMarketing,
  millonario,
  negociacion: { escenarios },
  detective,
  match,
  objeciones,
  prometo,
  propuesta,
  crisis,
  chat
};
fs.writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n', 'utf8');
const totalQuiz = ['facil', 'media', 'dificil'].reduce((n, t) => n + quiz[t].length, 0);
console.log(`academia-data.json: ${ruta.length} cartillas comerciales · ${rutaMarketing.length} cartillas de Marketing · ${totalQuiz} preguntas (${quiz.facil.length}/${quiz.media.length}/${quiz.dificil.length}) · ${escenarios.length} sectores · ${escenarios.reduce((n, s) => n + s.preguntas.length, 0)} preguntas de negociación · ${detective.casos.length} casos de detective · ${match.tableros.length} tableros de match · ${objeciones.items.length} objeciones · ${prometo.items.length} afirmaciones · ${propuesta.escenarios.length} propuestas · ${crisis.casos.length} crisis · ${chat.escenarios.length} chats.`);
