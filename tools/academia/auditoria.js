'use strict';

/**
 * Modo de mejora continua de la Academia Comercial y de Marketing.
 *
 * Revisa los materiales, las rutas y los juegos, calcula un puntaje de calidad
 * y cobertura, guarda el resultado en server/media/academia-auditoria.json y
 * deja recomendaciones priorizadas. Se puede ejecutar una vez o en modo watch:
 *
 *   node tools/academia/auditoria.js
 *   node tools/academia/auditoria.js --watch
 *   node tools/academia/auditoria.js --check 80
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const DIR_MATERIALES = path.join(__dirname, 'materiales');
const OUT = path.join(ROOT, 'server', 'media', 'academia-auditoria.json');
const DATA_FILE = path.join(ROOT, 'server', 'media', 'academia-data.json');
const LIBRARY_FILE = path.join(ROOT, 'server', 'media', 'academia-library.json');
const CATEGORIAS = new Set(['Guía de ventas', 'Producto', 'Precios y cotizaciones', 'Objeciones',
  'Procesos internos', 'Plantillas', 'Capacitación', 'Marketing', 'Demos interactivas',
  'Portafolio y marca', 'Propuestas', 'Otro']);
const TIPOS = new Set(['guia', 'documento', 'video', 'enlace', 'plantilla']);

const COBERTURA = {
  comercial: {
    'Inducción y ADN': ['MAT-CAP-01', 'MAT-CAP-15'],
    'Portafolio y HMI': ['MAT-CAP-02', 'MAT-CAP-19', 'MAT-CAP-34'],
    'Descubrimiento y reunión': ['MAT-CAP-05', 'MAT-CAP-17', 'MAT-CAP-18'],
    'Objeciones': ['MAT-CAP-06'],
    'Propuesta, precio y cierre': ['MAT-CAP-11', 'MAT-CAP-12', 'MAT-CAP-20', 'MAT-CAP-24'],
    'Prospección y seguimiento': ['MAT-CAP-07', 'MAT-CAP-23'],
    'CRM y procesos': ['MAT-CAP-14', 'MAT-CAP-21', 'MAT-CAP-33'],
    'Ética, datos y normativa': ['MAT-CAP-16', 'MAT-CAP-22'],
    'Fichas sectoriales': ['MAT-CAP-18', 'MAT-CAP-27']
  },
  marketing: {
    'Marca y tono': ['MAT-CAP-25'],
    'Producto para comunicar': ['MAT-CAP-26'],
    'Buyer personas y recorrido': ['MAT-CAP-27'],
    'Contenidos y redes': ['MAT-CAP-28', 'MAT-CAP-35'],
    'Activos y plantillas': ['MAT-CAP-29', 'MAT-CAP-33'],
    'Campañas y leads': ['MAT-CAP-30'],
    'Casos y prueba social': ['MAT-CAP-31'],
    'Métricas y reporte': ['MAT-CAP-32']
  }
};

function parse(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`${path.basename(file)}: falta cabecera ---`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, contenido: m[2].trim() };
}

function audienciaDe(meta, contenido) {
  const cat = String(meta.categoria || '').toLowerCase();
  const tags = String(meta.etiquetas || '').toLowerCase();
  if (cat === 'marketing' || tags.includes('marketing')) return 'marketing';
  return 'comercial';
}

function evaluarMaterial(archivo, idsValidos) {
  const { meta, contenido } = parse(archivo);
  const id = String(meta.id || '').trim();
  const titulo = String(meta.titulo || '').trim();
  const resumen = String(meta.resumen || '').trim();
  const etiquetas = String(meta.etiquetas || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  const cabeceras = (contenido.match(/^#{2,3}\s+/gm) || []).length;
  const vinetas = (contenido.match(/^\s*[-*]\s+/gm) || []).length;
  const lineas = contenido.split('\n').filter((l) => l.trim()).length;
  const refs = [...new Set((contenido.match(/MAT-CAP-\d{2}/g) || []))];
  const refsMalas = refs.filter((r) => !idsValidos.has(r) || r === id);
  const practicas = ['checklist', 'plantilla', 'guion', 'paso a paso', 'paso', 'ejemplo', 'caso', 'estructura', 'fórmula', 'ejercicio', 'acta', 'pregunta', 'protocolo', 'formato']
    .filter((k) => contenido.toLowerCase().includes(k)).length;
  const limites = ['nunca', 'no prometas', 'regla de oro', 'regla', 'límite', 'ética', 'datos personales', 'ley 1581', 'no se debe', 'prohibido', 'evita']
    .filter((k) => contenido.toLowerCase().includes(k)).length;
  const placeholders = /\b(TODO|TBD|PENDIENTE POR ESCRIBIR|placeholder|lorem ipsum)\b/.test(contenido);
  const tablas = contenido.split('\n').some((l) => /^\s*\|.*\|\s*$/.test(l));

  const dim = {};
  dim.metadatos =
    (/^MAT-CAP-\d{2}$/.test(id) ? 3 : 0) +
    (titulo.length >= 3 && titulo.length <= 140 ? 2 : 0) +
    (CATEGORIAS.has(meta.categoria) ? 2 : 0) +
    (TIPOS.has(meta.tipo) ? 1 : 0) +
    (resumen.length >= 20 && resumen.length <= 300 ? 1 : 0) +
    (etiquetas.length >= 3 ? 1 : 0);
  dim.estructura =
    (cabeceras >= 8 ? 8 : cabeceras >= 5 ? 6 : cabeceras >= 3 ? 4 : 0) +
    (vinetas >= 25 ? 7 : vinetas >= 15 ? 5 : vinetas >= 8 ? 3 : 0);
  dim.profundidad = contenido.length >= 6000 ? 15 : contenido.length >= 3500 ? 12 : contenido.length >= 2000 ? 8 : contenido.length >= 1000 ? 4 : 0;
  dim.aplicabilidad = Math.min(20, practicas * 2);
  dim.limites = Math.min(15, limites * 3);
  dim.coherencia = refs.length ? (refsMalas.length ? 0 : (refs.length >= 2 ? 15 : 10)) : 5;
  dim.claridad = placeholders ? 2 : (tablas ? 7 : 10);
  const puntaje = Math.max(0, Math.min(100, Object.values(dim).reduce((n, v) => n + v, 0)));

  const fortalezas = [];
  const oportunidades = [];
  if (dim.metadatos >= 9) fortalezas.push('Metadatos completos y consistentes');
  else oportunidades.push('Completar metadatos (categoría, resumen, etiquetas o tipo)');
  if (cabeceras >= 4) fortalezas.push('Buena estructura de secciones');
  else oportunidades.push('Agregar más secciones con encabezados claros');
  if (practicas >= 4) fortalezas.push('Incluye elementos aplicables (checklist, guion o plantilla)');
  else oportunidades.push('Agregar checklist, ejemplo, guion o plantilla práctica');
  if (limites >= 2) fortalezas.push('Declara límites y reglas de honestidad');
  else oportunidades.push('Añadir límites explícitos y qué no se debe prometer');
  if (refs.length && !refsMalas.length) fortalezas.push('Referencias a otros materiales válidas');
  if (refsMalas.length) oportunidades.push('Corregir referencias rotas: ' + refsMalas.join(', '));
  if (tablas) oportunidades.push('Revisar tablas markdown: el lector de Academia no renderiza tablas');
  if (placeholders) oportunidades.push('Eliminar textos pendientes o placeholders');
  if (contenido.length < 2000) oportunidades.push('Ampliar el contenido con ejemplos y casos concretos');
  if (dim.aplicabilidad < 14) oportunidades.push('Sumar más checklist, guiones, plantillas o ejercicios aplicables');
  if (dim.coherencia < 10) oportunidades.push('Conectar el material con al menos dos guías relacionadas mediante su código MAT-CAP');
  if (dim.limites < 12) oportunidades.push('Reforzar los límites, reglas de honestidad y qué no se debe prometer');

  return {
    id, archivo: path.basename(archivo), titulo, categoria: meta.categoria || '', tipo: meta.tipo || '',
    audiencia: audienciaDe(meta, contenido), etiquetas, caracteres: contenido.length, lineas,
    puntaje, dimensiones: dim, fortalezas, oportunidades
  };
}

function auditarRuta(route, nombre, idsValidos) {
  const errores = [];
  const avisos = [];
  let puntaje = 100;
  if (!Array.isArray(route) || !route.length) {
    return { nombre, modulos: 0, puntaje: 0, errores: ['Ruta no cargada'], avisos: [], detalle: [] };
  }
  const ids = new Set();
  const detalle = [];
  route.forEach((m, i) => {
    const antes = errores.length;
    if (!m.id || ids.has(m.id)) errores.push(`${m.id || 'módulo ' + i}: id vacío o duplicado`);
    ids.add(m.id);
    if (m.n !== i + 1) errores.push(`${m.id}: n no coincide con orden`);
    if (!m.paginas || m.paginas.length < 3) errores.push(`${m.id}: menos de 3 páginas`);
    if (!m.claves || m.claves.length < 3) errores.push(`${m.id}: menos de 3 ideas clave`);
    if (!m.checklist || m.checklist.length < 3) errores.push(`${m.id}: menos de 3 ítems de checklist`);
    if (!m.reto || !Array.isArray(m.reto.opciones) || m.reto.correcta < 0 || m.reto.correcta >= m.reto.opciones.length) errores.push(`${m.id}: reto inválido`);
    if (m.guia && !idsValidos.has(m.guia)) errores.push(`${m.id}: guía inexistente ${m.guia}`);
    if (m.paginas && m.paginas.some((p) => !p.titulo || !p.texto || p.texto.length < 80)) avisos.push(`${m.id}: alguna página es muy corta`);
    detalle.push({ id: m.id, titulo: m.titulo, paginas: m.paginas ? m.paginas.length : 0, guia: m.guia || '', ok: errores.length === antes });
    puntaje -= (errores.length - antes) * 12;
  });
  puntaje -= avisos.length * 3;
  return { nombre, modulos: route.length, puntaje: Math.max(0, Math.min(100, puntaje)), errores, avisos, detalle };
}

function auditarJuegos(data) {
  const juegos = ['detective', 'match', 'objeciones', 'prometo', 'propuesta', 'crisis', 'chat'];
  const errores = [];
  for (const j of juegos) {
    if (!data || !data[j]) errores.push(`Falta el bloque de juego "${j}" en academia-data.json`);
  }
  if (data) {
    if (!data.millonario || !data.millonario.preguntas) errores.push('Falta banco del Millonario');
    if (!data.negociacion || !(data.negociacion.escenarios || []).length) errores.push('Falta escenarios de negociación');
    if (!data.rutaMarketing || !data.rutaMarketing.length) errores.push('Falta ruta de Marketing');
  }
  return { puntaje: errores.length ? Math.max(0, 100 - errores.length * 15) : 100, errores, juegos };
}

function puntajeTexto(n) {
  return n >= 85 ? 'saludable' : (n >= 70 ? 'atencion' : 'critico');
}

function auditar(opciones) {
  const opts = opciones || {};
  const archivos = fs.existsSync(DIR_MATERIALES) ? fs.readdirSync(DIR_MATERIALES).filter((f) => f.endsWith('.md')).sort() : [];
  const parseados = archivos.map((f) => ({ archivo: path.join(DIR_MATERIALES, f), meta: parse(path.join(DIR_MATERIALES, f)).meta }));
  const idsValidos = new Set(parseados.map((p) => String(p.meta.id || '').trim()).filter(Boolean));
  const materiales = parseados.map((p) => evaluarMaterial(p.archivo, idsValidos));
  const errores = [];
  const vistos = new Set();
  for (const m of materiales) {
    if (vistos.has(m.id)) errores.push(`ID duplicado: ${m.id}`);
    vistos.add(m.id);
    if (!/^MAT-CAP-\d{2}$/.test(m.id)) errores.push(`${m.archivo}: ID inválido ${m.id}`);
    if (m.categoria === 'Otro') errores.push(`${m.id}: categoría no reconocida`);
  }

  let data = null;
  try { data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (err) { errores.push('No se pudo leer academia-data.json: ' + err.message); }
  let library = [];
  try { library = JSON.parse(fs.readFileSync(LIBRARY_FILE, 'utf8')); } catch (err) { errores.push('No se pudo leer academia-library.json: ' + err.message); }

  const rutaComercial = auditarRuta(data && data.ruta, 'Ruta Comercial', idsValidos);
  const rutaMarketing = auditarRuta(data && data.rutaMarketing, 'Ruta de Marketing', idsValidos);
  const juegos = auditarJuegos(data);

  const cobertura = {};
  for (const [audiencia, temas] of Object.entries(COBERTURA)) {
    cobertura[audiencia] = {};
    for (const [tema, esperados] of Object.entries(temas)) {
      const presentes = esperados.filter((id) => idsValidos.has(id));
      const faltan = esperados.filter((id) => !idsValidos.has(id));
      cobertura[audiencia][tema] = {
        esperados, presentes, faltan,
        porcentaje: Math.round(presentes.length / esperados.length * 100)
      };
    }
  }

  const recomendaciones = [];
  const pushRec = (prioridad, area, texto, ref) => recomendaciones.push({ prioridad, area, texto, ref: ref || '' });
  for (const m of materiales) {
    if (m.puntaje < 85) pushRec(m.puntaje < 70 ? 'alta' : 'media', 'material', `${m.id} · ${m.titulo}: puntaje ${m.puntaje}/100. ${m.oportunidades[0] || 'Revisar profundidad y ejemplos.'}`, m.id);
    for (const o of m.oportunidades.slice(0, 1)) if (m.puntaje >= 85 && m.puntaje < 95) pushRec('baja', 'material', `${m.id}: ${o}`, m.id);
  }
  for (const [nombre, r] of [['Ruta Comercial', rutaComercial], ['Ruta de Marketing', rutaMarketing]]) {
    for (const e of r.errores) pushRec('alta', 'ruta', `${nombre}: ${e}`);
    for (const a of r.avisos) pushRec('baja', 'ruta', `${nombre}: ${a}`);
  }
  for (const e of juegos.errores) pushRec('alta', 'juegos', e);
  for (const e of errores) pushRec('alta', 'integridad', e);
  for (const [audiencia, temas] of Object.entries(cobertura)) {
    for (const [tema, c] of Object.entries(temas)) {
      if (c.porcentaje < 100) pushRec('media', 'cobertura', `${audiencia}: falta cubrir "${tema}" (${c.porcentaje}%). Faltan: ${c.faltan.join(', ')}`);
    }
  }
  if (library.length !== materiales.length) pushRec('media', 'publicacion', `La biblioteca publicada tiene ${library.length} materiales y hay ${materiales.length} archivos .md. Ejecuta build-library.js.`);
  if (!materiales.some((m) => m.audiencia === 'marketing')) pushRec('alta', 'cobertura', 'No hay materiales de Marketing detectados.');

  const promMateriales = materiales.length ? materiales.reduce((n, m) => n + m.puntaje, 0) / materiales.length : 0;
  const promCobertura = (() => {
    const vals = [];
    for (const temas of Object.values(cobertura)) for (const c of Object.values(temas)) vals.push(c.porcentaje);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  })();
  const puntajeGlobal = Math.round(promMateriales * 0.55 + ((rutaComercial.puntaje + rutaMarketing.puntaje) / 2) * 0.2 + juegos.puntaje * 0.1 + promCobertura * 0.15);

  const porAudiencia = { comercial: { materiales: 0, puntaje: 0 }, marketing: { materiales: 0, puntaje: 0 } };
  for (const aud of Object.keys(porAudiencia)) {
    const lista = materiales.filter((m) => m.audiencia === aud);
    porAudiencia[aud].materiales = lista.length;
    porAudiencia[aud].puntaje = lista.length ? Math.round(lista.reduce((n, m) => n + m.puntaje, 0) / lista.length) : 0;
  }

  const ahora = new Date().toISOString();
  let historial = [];
  try {
    const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    if (prev && Array.isArray(prev.historial)) historial = prev.historial.slice(-19);
  } catch (err) { /* primera corrida */ }
  const punto = {
    fecha: ahora, puntajeGlobal, estado: puntajeTexto(puntajeGlobal), materiales: materiales.length,
    rutas: [rutaComercial, rutaMarketing].map((r) => ({ nombre: r.nombre, modulos: r.modulos, puntaje: r.puntaje })),
    cobertura: Math.round(promCobertura)
  };
  historial.push(punto);

  const orden = { alta: 0, media: 1, baja: 2 };
  recomendaciones.sort((a, b) => orden[a.prioridad] - orden[b.prioridad] || a.texto.localeCompare(b.texto));

  const salida = {
    version: 1, actualizado: ahora, estado: puntajeTexto(puntajeGlobal), puntajeGlobal,
    resumen: {
      materiales: materiales.length,
      caracteres: materiales.reduce((n, m) => n + m.caracteres, 0),
      promedioMateriales: Math.round(promMateriales),
      cobertura: Math.round(promCobertura),
      rutas: [rutaComercial, rutaMarketing].map((r) => ({ nombre: r.nombre, modulos: r.modulos, puntaje: r.puntaje })),
      juegos: juegos.puntaje,
      recomendaciones: recomendaciones.length,
      altas: recomendaciones.filter((r) => r.prioridad === 'alta').length
    },
    porAudiencia,
    cobertura,
    rutas: { comercial: rutaComercial, marketing: rutaMarketing },
    juegos,
    materiales,
    recomendaciones,
    historial
  };
  fs.writeFileSync(OUT, JSON.stringify(salida, null, 2) + '\n', 'utf8');

  if (!opts.quiet) {
    console.log(`\nAcademia · auditoría de mejora continua`);
    console.log(`Global: ${puntajeGlobal}/100 (${salida.estado}) · materiales: ${materiales.length} · cobertura: ${Math.round(promCobertura)}% · rutas: comercial ${rutaComercial.puntaje}/100, marketing ${rutaMarketing.puntaje}/100`);
    console.log(`Por audiencia: comercial ${porAudiencia.comercial.materiales} materiales (${porAudiencia.comercial.puntaje}/100) · marketing ${porAudiencia.marketing.materiales} materiales (${porAudiencia.marketing.puntaje}/100)`);
    console.log(`Recomendaciones: ${recomendaciones.length} (altas: ${salida.resumen.altas})`);
    for (const r of recomendaciones.filter((x) => x.prioridad === 'alta').slice(0, 12)) console.log(`  [ALTA] ${r.area}: ${r.texto}`);
    console.log(`Reporte: ${path.relative(ROOT, OUT)}`);
  }
  return salida;
}

function watch(opciones) {
  let timer = null;
  const ejecutar = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try { auditar(opciones); } catch (err) { console.error('[auditoría] error:', err.message); }
    }, 350);
  };
  auditar(opciones);
  console.log('Modo persistente activo: observando tools/academia (Ctrl+C para salir)…');
  for (const dir of [DIR_MATERIALES, __dirname]) {
    try {
      fs.watch(dir, { persistent: true }, (event, file) => {
        if (!file || /\.(md|js)$/.test(String(file))) ejecutar();
      });
    } catch (err) {
      console.warn('No se pudo observar', dir, err.message);
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--watch')) {
    watch({ quiet: true });
  } else {
    const idx = args.indexOf('--check');
    const threshold = idx >= 0 ? Number(args[idx + 1]) || 80 : null;
    const res = auditar();
    if (threshold !== null && res.puntajeGlobal < threshold) {
      console.error(`Puntaje ${res.puntajeGlobal} por debajo del umbral ${threshold}`);
      process.exit(1);
    }
  }
}

module.exports = { auditar, evaluarMaterial, parse };
