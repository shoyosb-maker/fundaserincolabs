/* Academia Comercial Fundaserinco · capa de interfaz sobre Material de apoyo.
   Pestañas: Biblioteca (la del CRM) · Ruta de inducción · Sala de juegos · Mi progreso. */
(function () {
  'use strict';
  var App = window.App;
  if (!App) return;

  var DATA_URL = '/api/media/academia-data.json?v=20261231b';
  var LIB_URL = '/api/media/academia-library.json?v=20261230a';
  var STORE = 'lgcrm.academia.v1.';

  var DATA = null;
  var DATA_P = null;
  var LIBDATA = null;
  var LIB_P = null;
  var progCache = null;
  var progCacheKey = '';
  var state = { tab: 'biblioteca', rutaAbierta: null, rutaTipo: 'comercial', pagina: 0, juego: null, quiz: null, neg: null, juegoExterno: null };
  var ORDEN_JUEGOS = ['detective', 'match', 'objeciones', 'prometo', 'propuesta', 'crisis', 'chat-ia', 'duelo'];
  function juegoExterno(id) {
    var reg = window.AcademiaJuegos || {};
    return (id && reg[id]) ? reg[id] : null;
  }

  function esc(v) { return App.esc(v === undefined || v === null ? '' : String(v)); }
  function icon(n, extra) { return '<span class="ms' + (extra ? ' ' + extra : '') + '" aria-hidden="true">' + n + '</span>'; }
  function mezclar(arr) {
    var a = (arr || []).slice();
    for (var i = a.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function puntosFmt(n) { return '$' + Number(n || 0).toLocaleString('es-CO'); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  /* ---------------- Datos estáticos (media) y biblioteca de guías ---------------- */
  function cargarDatos() {
    if (DATA) return Promise.resolve(DATA);
    if (DATA_P) return DATA_P;
    DATA_P = fetch(DATA_URL, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) { DATA = d; return d; }).catch(function (err) { DATA_P = null; throw err; });
    return DATA_P;
  }
  function cargarLib() {
    if (LIBDATA) return Promise.resolve(LIBDATA);
    if (LIB_P) return LIB_P;
    LIB_P = fetch(LIB_URL, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) { LIBDATA = Array.isArray(d) ? d : []; return LIBDATA; }).catch(function (err) { LIB_P = null; throw err; });
    return LIB_P;
  }

  /* ---------------- Progreso del usuario (localStorage por navegador) ---------------- */
  function usuarioId() {
    var u = App.state && App.state.boot && App.state.boot.user;
    return String((u && (u.id || u.usuario)) || 'anon');
  }
  function progKey() { return STORE + usuarioId(); }
  function getProg() {
    var k = progKey();
    if (!progCache || progCacheKey !== k) {
      progCacheKey = k;
      progCache = { ruta: {}, millonario: { mejor: 0, nivel: 0, partidas: 0 }, negociacion: {}, juegos: {} };
      try {
        var raw = JSON.parse(localStorage.getItem(k) || 'null');
        if (raw && typeof raw === 'object') {
          if (raw.ruta && typeof raw.ruta === 'object') progCache.ruta = raw.ruta;
          if (raw.millonario && typeof raw.millonario === 'object') {
            progCache.millonario = {
              mejor: Number(raw.millonario.mejor) || 0,
              nivel: Number(raw.millonario.nivel) || 0,
              partidas: Number(raw.millonario.partidas) || 0
            };
          }
          if (raw.negociacion && typeof raw.negociacion === 'object') progCache.negociacion = raw.negociacion;
          if (raw.juegos && typeof raw.juegos === 'object') progCache.juegos = raw.juegos;
        }
      } catch (e) { /* almacenamiento no disponible: se trabaja en memoria */ }
    }
    if (!progCache.juegos) progCache.juegos = {};
    return progCache;
  }
  function saveProg() {
    if (!progCache) return;
    try { localStorage.setItem(progCacheKey || progKey(), JSON.stringify(progCache)); } catch (e) { /* cuota o modo privado */ }
  }
  function progJuego(id) {
    var p = getProg();
    var r = p.juegos[id];
    return r && typeof r === 'object' ? r : { mejor: 0, intentos: 0 };
  }
  /** Guarda el resultado de un juego de habilidad (porcentaje 0-100) y suma metadatos numéricos. */
  function registrarJuego(id, pct, extra) {
    var p = getProg();
    var r = p.juegos[id] && typeof p.juegos[id] === 'object' ? p.juegos[id] : { mejor: 0, intentos: 0 };
    r.intentos = (Number(r.intentos) || 0) + 1;
    r.mejor = Math.max(Number(r.mejor) || 0, Math.round(Number(pct) || 0));
    if (extra && typeof extra === 'object') {
      Object.keys(extra).forEach(function (k) {
        if (typeof extra[k] === 'number') r[k] = (Number(r[k]) || 0) + extra[k];
        else r[k] = extra[k];
      });
    }
    p.juegos[id] = r;
    saveProg();
    return r;
  }

  /* ---------------- Renderizador de texto con marcado sencillo ---------------- */
  function inline(t) {
    var s = esc(t);
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    return s;
  }
  function acadTexto(texto) {
    var lineas = String(texto || '').split(/\r?\n/);
    var out = [];
    var lista = '';
    function cerrar() { if (lista) { out.push('</' + lista + '>'); lista = ''; } }
    for (var i = 0; i < lineas.length; i += 1) {
      var t = lineas[i].trim();
      if (!t) { cerrar(); continue; }
      var h = /^(#{1,4})\s+(.*)$/.exec(t);
      if (h) { cerrar(); var lv = h[1].length; out.push('<h' + lv + '>' + inline(h[2]) + '</h' + lv + '>'); continue; }
      var b = /^[-•]\s+(.*)$/.exec(t);
      if (b) { if (lista !== 'ul') { cerrar(); out.push('<ul>'); lista = 'ul'; } out.push('<li>' + inline(b[1]) + '</li>'); continue; }
      var n = /^(\d{1,2})[.)]\s+(.*)$/.exec(t);
      if (n) { if (lista !== 'ol') { cerrar(); out.push('<ol>'); lista = 'ol'; } out.push('<li>' + inline(n[2]) + '</li>'); continue; }
      cerrar();
      out.push('<p>' + inline(t) + '</p>');
    }
    cerrar();
    return out.join('');
  }

  /* ---------------- Ruta de inducción: datos y progreso por módulo ---------------- */
  function modPorId(id) {
    if (!DATA) return null;
    var listas = [DATA.ruta || [], DATA.rutaMarketing || []];
    for (var j = 0; j < listas.length; j += 1) {
      for (var i = 0; i < listas[j].length; i += 1) if (listas[j][i].id === id) return listas[j][i];
    }
    return null;
  }
  function rutaLista(tipo) {
    if (!DATA) return [];
    var t = tipo || state.rutaTipo;
    return t === 'marketing' ? (DATA.rutaMarketing || []) : (DATA.ruta || []);
  }
  function rutaDeModulo(m) {
    if (!DATA || !m) return [];
    var listas = [DATA.ruta || [], DATA.rutaMarketing || []];
    for (var j = 0; j < listas.length; j += 1) {
      for (var i = 0; i < listas[j].length; i += 1) if (listas[j][i].id === m.id) return listas[j];
    }
    return [];
  }
  function esRutaMarketing(m) {
    if (!DATA || !m) return false;
    return (DATA.rutaMarketing || []).some(function (x) { return x.id === m.id; });
  }
  function rutaReg(id) {
    var p = getProg();
    if (!p.ruta[id]) p.ruta[id] = { vistas: [], checks: [], retoOk: false, retoElegido: null };
    var r = p.ruta[id];
    if (!Array.isArray(r.vistas)) r.vistas = [];
    if (!Array.isArray(r.checks)) r.checks = [];
    return r;
  }
  function rutaCompletada(m) { var r = getProg().ruta[m.id]; return Boolean(r && r.retoOk); }
  function rutaPct(m) {
    var r = getProg().ruta[m.id];
    if (!r) return 0;
    var vistas = Math.min((r.vistas || []).length, m.paginas.length);
    var checks = Math.min((r.checks || []).filter(Boolean).length, m.checklist.length);
    var total = m.paginas.length + m.checklist.length + 1;
    return Math.round((vistas + checks + (r.retoOk ? 1 : 0)) / total * 100);
  }
  function rutaHechos(lista) { return (lista || (DATA && DATA.ruta) || []).filter(rutaCompletada).length; }
  function mejorNeg() {
    var p = getProg(); var max = 0;
    Object.keys(p.negociacion || {}).forEach(function (k) { var v = p.negociacion[k]; if (v && Number(v.mejor) > max) max = Number(v.mejor); });
    return max;
  }
  function sectoresPracticados() {
    var p = getProg();
    return Object.keys(p.negociacion || {}).filter(function (k) { return p.negociacion[k] && p.negociacion[k].intentos > 0; }).length;
  }
  function reqCertificado() {
    var pr = getProg();
    var rutaCert = DATA && DATA.ruta ? DATA.ruta : [];
    var comp = rutaHechos(rutaCert);
    var total = rutaCert.length || 7;
    var rutaOk = comp === total;
    var millOk = (pr.millonario.nivel || 0) >= 12;
    var negOk = mejorNeg() >= 80;
    return { comp: comp, total: total, rutaOk: rutaOk, millOk: millOk, negOk: negOk, listo: rutaOk && millOk && negOk };
  }

  /* ---------------- Vista: Ruta de inducción ---------------- */
  function vistaRuta() {
    var esMk = state.rutaTipo === 'marketing';
    var mods = rutaLista();
    if (!mods.length) { state.rutaTipo = 'comercial'; esMk = false; mods = rutaLista('comercial'); }
    if (state.rutaAbierta) {
      var m = modPorId(state.rutaAbierta);
      if (m) return vistaCartilla(m);
      state.rutaAbierta = null;
    }
    var hechos = rutaHechos(mods);
    var pct = Math.round(hechos / Math.max(1, mods.length) * 100);
    var r = 56; var c = 2 * Math.PI * r; var off = c * (1 - pct / 100);
    var siguiente = mods.filter(function (x) { return !rutaCompletada(x); })[0] || mods[0];
    var hCom = rutaHechos(DATA.ruta || []);
    var tCom = (DATA.ruta || []).length || 7;
    var hMk = rutaHechos(DATA.rutaMarketing || []);
    var tMk = (DATA.rutaMarketing || []).length || 5;
    var selector = '<div class="acad-route-switch" role="tablist" aria-label="Rutas de inducción">' +
      '<button type="button" role="tab" aria-selected="' + (!esMk ? 'true' : 'false') + '" class="acad-route-btn' + (!esMk ? ' on' : '') + '" data-act="acad-ruta-tipo" data-tipo="comercial">' + icon('storefront') + '<span>Ruta Comercial</span><small>' + hCom + '/' + tCom + '</small></button>' +
      '<button type="button" role="tab" aria-selected="' + (esMk ? 'true' : 'false') + '" class="acad-route-btn' + (esMk ? ' on' : '') + '" data-act="acad-ruta-tipo" data-tipo="marketing">' + icon('campaign') + '<span>Ruta de Marketing</span><small>' + hMk + '/' + tMk + '</small></button>' +
    '</div>';
    var heroEyebrow = esMk ? 'Ruta de inducción de Marketing' : 'Ruta de inducción comercial';
    var heroTitle = esMk ? 'Cinco cartillas para comunicar con criterio' : 'Siete cartillas para vender con criterio';
    var heroCopy = esMk
      ? 'De la promesa de marca al contenido que genera confianza y leads. Cada módulo tiene páginas breves, ideas clave, checklist de dominio y reto final; aplícalo en tus piezas y campañas.'
      : 'De los conceptos de la casa a una conversación de negociación completa. Cada módulo tiene páginas breves, ideas clave, un checklist de dominio y un reto final. Avanza a tu ritmo y entrena en la Sala de juegos.';
    var nextLabel = hechos >= mods.length ? 'Repasar: Módulo ' + siguiente.n : (hechos ? 'Continuar: Módulo ' + siguiente.n : 'Empezar el Módulo ' + siguiente.n);
    var nextIcon = hechos >= mods.length ? 'replay' : (hechos ? 'play_arrow' : 'rocket_launch');
    var cards = mods.map(function (m) {
      var hecho = rutaCompletada(m);
      var p = rutaPct(m);
      var enCurso = !hecho && p > 0;
      var chip = hecho ? '<span class="acad-chip ok">' + icon('verified') + 'Completado</span>'
        : (enCurso ? '<span class="acad-chip warn">' + icon('autorenew') + 'En curso</span>'
          : '<span class="acad-chip off">' + icon('radio_button_unchecked') + 'Sin empezar</span>');
      return '<button type="button" class="acad-mod' + (hecho ? ' done' : '') + '" data-act="acad-abrir-mod" data-mod="' + esc(m.id) + '">' +
        '<span class="acad-mod-top">' +
          '<span class="acad-mod-ico">' + icon(m.icon || 'menu_book') + '</span>' +
          '<span><span class="acad-mod-num">Módulo ' + m.n + ' de ' + mods.length + '</span><br><span style="display:block;font-family:var(--font-display);font-size:15px;font-weight:700;margin-top:2px">' + esc(m.titulo) + '</span></span>' +
        '</span>' +
        '<span class="acad-mod-claim">' + esc(m.claim || '') + '</span>' +
        '<span class="acad-mod-meta">' + chip + '<span class="acad-chip">' + icon('schedule') + m.min + ' min</span></span>' +
        '<span class="acad-progress"><i style="width:' + p + '%"></i></span>' +
      '</button>';
    }).join('');
    return selector +
      '<div class="acad-hero">' +
        '<div>' +
          '<span class="acad-eyebrow">' + icon(esMk ? 'campaign' : 'school') + heroEyebrow + '</span>' +
          '<h3>' + heroTitle + '</h3>' +
          '<p>' + heroCopy + '</p>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">' +
            '<button type="button" class="acad-btn lg" data-act="acad-abrir-mod" data-mod="' + esc(siguiente.id) + '">' + icon(nextIcon) + nextLabel + '</button>' +
            '<button type="button" class="acad-btn ghost lg" data-act="acad-tab" data-tab="juegos">' + icon('sports_esports') + 'Ir a la Sala de juegos</button>' +
          '</div>' +
        '</div>' +
        '<div class="acad-ring" aria-label="' + hechos + ' de ' + mods.length + ' módulos completados">' +
          '<svg viewBox="0 0 132 132"><defs><linearGradient id="acad-ring-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#56E5A9"/><stop offset="100%" stop-color="#39D5FF"/></linearGradient></defs>' +
          '<circle class="bg" cx="66" cy="66" r="' + r + '"></circle>' +
          '<circle class="fg" cx="66" cy="66" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"></circle></svg>' +
          '<div class="acad-ring-txt"><b>' + hechos + '/' + mods.length + '</b><span>completados</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="acad-mods">' + cards + '</div>' +
      '<div class="acad-mini-grid">' +
        '<div class="acad-side-card"><h5>' + icon('tips_and_updates') + 'Cómo aprovecharla</h5>' +
          '<div class="acad-clave">' + icon('looks_one') + '<span>Lee la cartilla y luego abre la <strong>guía completa</strong> si quieres profundizar.</span></div>' +
          '<div class="acad-clave">' + icon('looks_two') + '<span>Marca el checklist solo cuando puedas explicarlo sin leer.</span></div>' +
          '<div class="acad-clave">' + icon('looks_3') + '<span>Responde el reto final: con eso el módulo queda completado.</span></div>' +
        '</div>' +
        '<div class="acad-side-card"><h5>' + icon('sports_esports') + 'Refuerza jugando</h5>' +
          '<div class="acad-clave">' + icon('quiz') + '<span><strong>¿Quién quiere ser millonario?</strong> repasa el portafolio, el método, la IA y la ciberseguridad.</span></div>' +
          '<div class="acad-clave">' + icon('meeting_room') + '<span><strong>Sala de negociación</strong> te pone frente a 8 empresas con preguntas reales.</span></div>' +
        '</div>' +
      '</div>';
  }

  function vistaCartilla(m) {
    var reg = rutaReg(m.id);
    var esMk = esRutaMarketing(m);
    var listaRuta = rutaDeModulo(m);
    var totalRuta = listaRuta.length || (DATA.ruta ? DATA.ruta.length : 7);
    var idxPag = clamp(state.pagina || 0, 0, m.paginas.length - 1);
    var page = m.paginas[idxPag] || { titulo: '', texto: '' };
    var done = Boolean(reg.retoOk);
    var dots = m.paginas.map(function (_, i) { return '<span class="acad-dot' + (i === idxPag ? ' on' : '') + '"></span>'; }).join('');
    var claves = (m.claves || []).map(function (c) { return '<div class="acad-clave">' + icon('stars') + '<span>' + esc(c) + '</span></div>'; }).join('');
    var checks = (m.checklist || []).map(function (c, i) {
      return '<label class="acad-check"><input type="checkbox" data-act="acad-check" data-mod="' + esc(m.id) + '" data-idx="' + i + '"' + (reg.checks[i] ? ' checked' : '') + '>' +
        '<span class="box">' + icon('check') + '</span><span>' + esc(c) + '</span></label>';
    }).join('');
    var reto = m.reto || { pregunta: '', opciones: [], correcta: -1, explica: '' };
    var opciones = reto.opciones.map(function (op, i) {
      var cls = 'acad-reto-opt';
      if (done && i === reto.correcta) cls += ' ok';
      else if (!done && reg.retoElegido === i) cls += ' bad';
      return '<button type="button" class="' + cls + '" data-act="acad-reto" data-mod="' + esc(m.id) + '" data-idx="' + i + '"' + (done ? ' disabled' : '') + '>' + esc(op) + '</button>';
    }).join('');
    var exp = '';
    if (done) exp = '<div class="acad-reto-exp ok">' + icon('check_circle') + ' <strong>¡Reto superado!</strong> ' + esc(reto.explica) + '</div>';
    else if (reg.retoElegido !== null && reg.retoElegido !== undefined) exp = '<div class="acad-reto-exp warn">' + icon('lightbulb') + ' ' + esc(reto.explica) + ' <strong>Inténtalo de nuevo.</strong></div>';
    var nextMod = null;
    for (var i = 0; i < listaRuta.length; i += 1) { if (listaRuta[i].n === m.n + 1) { nextMod = listaRuta[i]; break; } }
    return '' +
      '<div class="acad-reader">' +
        '<div class="flex" style="gap:8px;flex-wrap:wrap;align-items:center">' +
          '<button type="button" class="acad-btn ghost sm" data-act="acad-ruta">' + icon('arrow_back') + 'Volver a la ruta</button>' +
          (done ? '<span class="acad-chip ok">' + icon('verified') + 'Módulo completado</span>' : '<span class="acad-chip warn">' + icon('autorenew') + 'En curso · ' + rutaPct(m) + '%</span>') +
          '<span class="acad-spacer" style="flex:1"></span>' +
          '<button type="button" class="acad-btn sm" data-act="acad-leer-guia" data-guia="' + esc(m.guia || '') + '">' + icon('menu_book') + 'Leer guía completa</button>' +
        '</div>' +
        '<div class="acad-reader-head">' +
          '<span class="acad-reader-ico">' + icon(m.icon || 'menu_book') + '</span>' +
          '<div class="grow"><span class="acad-eyebrow">' + icon('school') + 'Cartilla ' + m.n + ' de ' + totalRuta + ' · ' + m.min + ' min</span>' +
            '<h3>' + esc(m.titulo) + '</h3><p>' + esc(m.objetivo || '') + '</p></div>' +
        '</div>' +
        '<div class="acad-reader-body">' +
          '<div class="acad-page-card">' +
            '<h3>' + esc(page.titulo) + '</h3>' +
            '<div class="acad-doc">' + acadTexto(page.texto) + '</div>' +
            '<div class="acad-page-foot">' +
              '<button type="button" class="acad-btn ghost sm" data-act="acad-pag" data-dir="-1"' + (idxPag === 0 ? ' disabled' : '') + '>' + icon('chevron_left') + 'Anterior</button>' +
              '<div class="acad-dots">' + dots + '</div>' +
              '<button type="button" class="acad-btn sm" data-act="acad-pag" data-dir="1"' + (idxPag === m.paginas.length - 1 ? ' disabled' : '') + '>' + icon('chevron_right') + 'Siguiente</button>' +
            '</div>' +
          '</div>' +
          '<div class="acad-side">' +
            '<div class="acad-side-card"><h5>' + icon('stars') + 'Ideas clave</h5>' + claves + '</div>' +
            '<div class="acad-side-card"><h5>' + icon('checklist') + 'Checklist de dominio</h5>' + checks + '</div>' +
            '<div class="acad-side-card"><h5>' + icon('emoji_objects') + 'Reto final</h5>' +
              '<div class="acad-clave" style="color:var(--on-surface);margin-bottom:10px"><span>' + esc(reto.pregunta) + '</span></div>' +
              '<div class="acad-reto-opts">' + opciones + '</div>' + exp +
            '</div>' +
          '</div>' +
        '</div>' +
        (done
          ? '<div class="acad-side-card" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:space-between">' +
              '<div><b style="font-family:var(--font-display)">' + (nextMod ? 'Sigue con el Módulo ' + nextMod.n + ': ' + esc(nextMod.titulo) : (esMk ? '¡Terminaste la ruta de Marketing!' : '¡Terminaste las 7 cartillas!')) + '</b>' +
                            '<div class="xs muted" style="margin-top:3px">' + (nextMod ? 'Continúa tu ruta de inducción.' : (esMk ? 'Ahora aplica lo aprendido en tus piezas, campañas y contenidos.' : 'Ahora demuestra lo aprendido en la Sala de juegos y revisa tu certificado.')) + '</div></div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
                (nextMod
                  ? '<button type="button" class="acad-btn" data-act="acad-abrir-mod" data-mod="' + esc(nextMod.id) + '">' + icon('arrow_forward') + 'Siguiente módulo</button>'
                  : '<button type="button" class="acad-btn" data-act="acad-tab" data-tab="juegos">' + icon('sports_esports') + 'Ir a la Sala de juegos</button>' +
                    '<button type="button" class="acad-btn" data-act="acad-tab" data-tab="progreso">' + icon('military_tech') + 'Mi progreso</button>') +
                '<button type="button" class="acad-btn ghost" data-act="acad-ruta">' + icon('route') + 'Volver a la ruta</button>' +
              '</div>' +
            '</div>'
          : '') +
      '</div>';
  }

  function leerGuia(id) {
    if (!id) return;
    cargarLib().then(function (items) {
      var it = null;
      for (var i = 0; i < items.length; i += 1) if (items[i].id === id) it = items[i];
      if (!it) { App.toast('La guía no está disponible', 'warn'); return; }
      App.modal({
        title: it.titulo,
        size: 'lg',
        body: '<div class="flex-col" style="gap:12px">' +
          '<div class="flex" style="gap:6px;flex-wrap:wrap"><span class="acad-chip info">' + esc(it.categoria) + '</span><span class="acad-chip">' + esc(it.id) + '</span>' +
            (it.resumen ? '<span class="xs muted">' + esc(it.resumen) + '</span>' : '') + '</div>' +
          '<div class="acad-doc">' + acadTexto(it.contenido) + '</div></div>',
        footer: '<button type="button" class="btn btn-primary" data-act="close-modal">Cerrar</button>'
      });
    }).catch(function () { App.toast('No se pudo cargar la guía', 'err'); });
  }

  /* ---------------- Acciones de la Ruta ---------------- */
  App.on('acad-abrir-mod', function (el) {
    var id = el.getAttribute('data-mod');
    var m = modPorId(id);
    if (!m) return undefined;
    state.rutaAbierta = id;
    state.pagina = 0;
    var reg = rutaReg(id);
    if (reg.vistas.indexOf(0) < 0) { reg.vistas.push(0); saveProg(); }
    repintarPanel();
    return undefined;
  });
  App.on('acad-ruta-tipo', function (el) {
    state.rutaTipo = el.getAttribute('data-tipo') === 'marketing' ? 'marketing' : 'comercial';
    state.rutaAbierta = null;
    state.pagina = 0;
    repintarPanel();
    return undefined;
  });
  App.on('acad-ruta', function () {
    state.rutaAbierta = null;
    state.pagina = 0;
    repintarPanel();
    return undefined;
  });
  App.on('acad-pag', function (el) {
    var m = modPorId(state.rutaAbierta);
    if (!m) return undefined;
    var dir = parseInt(el.getAttribute('data-dir'), 10) || 0;
    var next = clamp((state.pagina || 0) + dir, 0, m.paginas.length - 1);
    state.pagina = next;
    var reg = rutaReg(m.id);
    if (reg.vistas.indexOf(next) < 0) { reg.vistas.push(next); saveProg(); }
    repintarPanel();
    return undefined;
  });
  App.on('acad-check', function (el) {
    var id = el.getAttribute('data-mod');
    var idx = parseInt(el.getAttribute('data-idx'), 10);
    var m = modPorId(id);
    if (!m || isNaN(idx)) return undefined;
    var reg = rutaReg(id);
    reg.checks[idx] = Boolean(el.checked);
    saveProg();
    repintarPanel();
    return undefined;
  });
  App.on('acad-reto', function (el) {
    var id = el.getAttribute('data-mod');
    var idx = parseInt(el.getAttribute('data-idx'), 10);
    var m = modPorId(id);
    if (!m || !m.reto || isNaN(idx)) return undefined;
    var reg = rutaReg(id);
    if (reg.retoOk) return undefined;
    reg.retoElegido = idx;
    if (idx === m.reto.correcta) {
      reg.retoOk = true;
      saveProg();
      App.toast('¡Módulo completado! ' + m.titulo, 'ok');
      repintarPanel();
      var listaRuta = rutaDeModulo(m);
      if (listaRuta.length && rutaHechos(listaRuta) === listaRuta.length) {
        App.toast(esRutaMarketing(m) ? '¡Completaste la ruta de Marketing!' : '¡Completaste las 7 cartillas de la ruta!', 'ok', 6000);
        lanzarConfeti();
      }
    } else {
      saveProg();
      repintarPanel();
    }
    return undefined;
  });
  App.on('acad-leer-guia', function (el) {
    leerGuia(el.getAttribute('data-guia'));
    return undefined;
  });

  /* ---------------- Sala de juegos: contenedor y menú ---------------- */
  function contenedorJuego() {
    return '<div class="acad-game" id="acad-game">' +
      '<canvas class="acad-game-canvas" id="acad-canvas" aria-hidden="true"></canvas>' +
      '<div class="acad-game-shade"></div>' +
      '<div class="acad-game-ui" id="acad-game-ui"></div>' +
      '<div class="acad-confetti" id="acad-confetti"></div>' +
    '</div>';
  }
  function vistaJuegos() {
    if (state.juego === 'millonario' && state.quiz) return contenedorJuego();
    if (state.juego === 'neg-sector') return vistaSectores();
    if (state.juego === 'neg' && state.neg) return contenedorJuego();
    if (state.juegoExterno && juegoExterno(state.juegoExterno)) return contenedorJuego();
    return vistaMenuJuegos();
  }
  function tarjetaJuegoExterno(id, pr) {
    var g = juegoExterno(id);
    if (!g || !g.meta) return '';
    var m = g.meta;
    var r = pr.juegos && pr.juegos[id] ? pr.juegos[id] : null;
    var resumen = (typeof g.resumen === 'function') ? g.resumen(r) : '';
    if (!resumen) {
      resumen = '<span class="acad-chip ' + (r && r.mejor ? 'info' : '') + '">' + icon('emoji_events') + (r && r.mejor ? 'Mejor: ' + r.mejor + '%' : 'Sin practicar') + '</span>' +
        (r && r.intentos ? '<span class="acad-chip">' + icon('replay') + r.intentos + (r.intentos === 1 ? ' intento' : ' intentos') + '</span>' : '');
    }
    return '<div class="acad-game-card acad-card-sm" style="--juego-color:' + esc(m.color || '#91CDFF') + '">' +
      '<span class="acad-game-ico">' + icon(m.icon || 'sports_esports') + '</span>' +
      '<h4>' + esc(m.titulo) + '</h4>' +
      '<p>' + esc(m.claim || '') + '</p>' +
      '<div class="acad-game-stats">' + resumen + '</div>' +
      '<button type="button" class="acad-btn sm" data-act="acad-juego-open" data-juego="' + esc(id) + '">' + icon('play_arrow') + 'Jugar</button>' +
    '</div>';
  }
  function vistaMenuJuegos() {
    var pr = getProg();
    var m = pr.millonario;
    var nSect = sectoresPracticados();
    var totalSect = DATA.negociacion.escenarios.length;
    var mn = mejorNeg();
    return '' +
      '<div class="acad-games-head">' +
        '<div><span class="acad-eyebrow">' + icon('sports_esports') + 'Sala de juegos</span>' +
          '<h3>Entrena antes de entrar a la reunión</h3>' +
          '<p>Diez juegos para comerciales: conocimiento del portafolio, descubrimiento, objeciones, ética, propuestas, crisis, negociación con clientes y duelo entre compañeros. Cada respuesta te explica el porqué.</p></div>' +
      '</div>' +
      '<div class="acad-games">' +
        '<div class="acad-game-card">' +
          '<span class="acad-game-ico">' + icon('quiz') + '</span>' +
          '<h4>¿Quién quiere ser millonario?</h4>' +
          '<p>15 preguntas: 5 fáciles, 5 medias y 5 difíciles. Zonas seguras en las preguntas 5 y 10, tres comodines (50:50, Mentor y Equipo) y la explicación de cada respuesta. Sube por la escalera hasta el millón de puntos.</p>' +
          '<div class="acad-game-stats">' +
            '<span class="acad-chip info">' + icon('emoji_events') + 'Mejor: ' + puntosFmt(m.mejor) + '</span>' +
            '<span class="acad-chip">' + icon('leaderboard') + 'Nivel ' + m.nivel + '/15</span>' +
            '<span class="acad-chip">' + icon('replay') + m.partidas + (m.partidas === 1 ? ' partida' : ' partidas') + '</span>' +
          '</div>' +
          '<button type="button" class="acad-btn lg" data-act="acad-millonario-start">' + icon('play_arrow') + 'Jugar ahora</button>' +
        '</div>' +
        '<div class="acad-game-card neg">' +
          '<span class="acad-game-ico">' + icon('meeting_room') + '</span>' +
          '<h4>Sala de negociación</h4>' +
          '<p>Entra a la reunión con una empresa de un sector distinto: bodega, clínica, colegio, industria, alcaldía, retail, finca cafetera o club deportivo. Te hará 5 preguntas: elige tu respuesta y mira cómo sube o cae su confianza en ti.</p>' +
          '<div class="acad-game-stats">' +
            '<span class="acad-chip info">' + icon('apartment') + 'Sectores practicados: ' + nSect + '/' + totalSect + '</span>' +
            '<span class="acad-chip">' + icon('handshake') + 'Mejor negociación: ' + (mn ? mn + '%' : '—') + '</span>' +
          '</div>' +
          '<button type="button" class="acad-btn lg" data-act="acad-neg-picker">' + icon('meeting_room') + 'Entrar a la sala</button>' +
        '</div>' +
      '</div>' +
      '<div class="acad-games-head" style="margin-top:20px">' +
        '<div><span class="acad-eyebrow">' + icon('auto_awesome') + 'Juegos de habilidad</span>' +
          '<h3 style="font-size:18px">Ocho retos para cada momento de la venta</h3>' +
          '<p>Preguntas de descubrimiento, memoria del portafolio, objeciones en contrarreloj, promesas que no se deben hacer, propuestas armadas, crisis, conversación con un cliente simulado y duelo entre compañeros.</p></div>' +
      '</div>' +
      '<div class="acad-games acad-games-multi">' +
        ORDEN_JUEGOS.map(function (id) { return tarjetaJuegoExterno(id, pr); }).join('') +
      '</div>' +
      '<div class="acad-mini-grid">' +
        '<div class="acad-side-card"><h5>' + icon('tips_and_updates') + 'Cómo se juega</h5>' +
          '<div class="acad-clave">' + icon('touch_app') + '<span><strong>Millonario:</strong> elige una opción, confirma y lee la explicación. Si fallas, conservas la última zona segura.</span></div>' +
          '<div class="acad-clave">' + icon('record_voice_over') + '<span><strong>Negociación:</strong> no hay una sola respuesta correcta, pero sí una más consultiva y honesta que las demás.</span></div>' +
        '</div>' +
        '<div class="acad-side-card"><h5>' + icon('insights') + 'Tu avance</h5>' +
          '<div class="acad-clave">' + icon('save') + '<span>El progreso y los mejores puntajes se guardan en este navegador, por usuario del CRM.</span></div>' +
          '<div class="acad-clave">' + icon('military_tech') + '<span>Completa la ruta, llega al nivel 12 y logra 80 % o más en negociación para habilitar tu certificado.</span></div>' +
        '</div>' +
      '</div>';
  }

  /* ---------------- 3D y confeti ---------------- */
  function activar3D() {
    var game = document.getElementById('acad-game');
    var canvas = document.getElementById('acad-canvas');
    if (!game || !canvas) return;
    var intentos = 0;
    function intentar() {
      if (!document.getElementById('acad-canvas')) return;
      if (!window.Academia3D) {
        if (intentos < 30) { intentos += 1; setTimeout(intentar, 120); return; }
        game.classList.add('no-3d'); return;
      }
      var tipo = state.juego === 'millonario' ? 'estudio' : 'sala';
      var opts = {};
      if (tipo === 'sala' && state.neg && state.neg.escenario) opts.avatar = state.neg.escenario.avatar;
      Promise.resolve().then(function () { return window.Academia3D.show(tipo, canvas, opts); })
        .catch(function (err) { console.warn('[academia] 3D no disponible', err); game.classList.add('no-3d'); });
    }
    intentar();
  }
  function parar3D() {
    if (window.Academia3D && typeof window.Academia3D.stop === 'function') {
      try { window.Academia3D.stop(); } catch (e) { /* sin 3D */ }
    }
  }
  function lanzarConfeti() {
    var host = document.getElementById('acad-confetti');
    if (!host) return;
    var colores = ['#FFB648', '#39D5FF', '#56E5A9', '#FF7BA9', '#FFE7A3', '#8A7DFF'];
    var html = '';
    for (var i = 0; i < 70; i += 1) {
      html += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;background:' + colores[i % colores.length] +
        ';animation-duration:' + (1.8 + Math.random() * 1.6).toFixed(2) + 's;animation-delay:' + (Math.random() * 0.45).toFixed(2) + 's"></i>';
    }
    host.innerHTML = html;
    setTimeout(function () { if (host) host.innerHTML = ''; }, 4300);
  }

  /* ---------------- ¿Quién quiere ser millonario? ---------------- */
  function prepararQuiz() {
    var pools = DATA.millonario.preguntas;
    var faciles = mezclar(pools.facil).slice(0, 5);
    var medias = mezclar(pools.media).slice(0, 5);
    var dificiles = mezclar(pools.dificil).slice(0, 5);
    var preguntas = faciles.concat(medias, dificiles).map(function (p) {
      var opts = p.op.map(function (t, i) { return { t: t, ok: i === p.c }; });
      opts = mezclar(opts);
      var correcta = 0;
      for (var i = 0; i < opts.length; i += 1) if (opts[i].ok) correcta = i;
      return { q: p.q, op: opts, c: correcta, exp: p.exp };
    });
    return {
      preguntas: preguntas, idx: 0, seleccionada: null, confirmada: false, fallo: false,
      bloqueadas: [], comodines: { cincuenta: false, mentor: false, equipo: false }, pista: '',
      aciertos: 0, finalizado: false, gano: false, puntajeFinal: 0, guardado: false
    };
  }
  function guardarMillonario(q) {
    if (q.guardado) return;
    q.guardado = true;
    var m = getProg().millonario;
    m.partidas = (m.partidas || 0) + 1;
    if ((q.puntajeFinal || 0) > (m.mejor || 0)) m.mejor = q.puntajeFinal || 0;
    var nivel = q.gano ? 15 : q.aciertos;
    if (nivel > (m.nivel || 0)) m.nivel = nivel;
    saveProg();
  }
  function audiencia(actual, letras) {
    var n = actual.op.length;
    var pct = [];
    for (var i = 0; i < n; i += 1) pct.push(0);
    var acierta = Math.random() < 0.78;
    var otros = [];
    for (var j = 0; j < n; j += 1) if (j !== actual.c) otros.push(j);
    var top = acierta ? actual.c : otros[Math.floor(Math.random() * otros.length)];
    var topPct = acierta ? (58 + Math.floor(Math.random() * 18)) : (50 + Math.floor(Math.random() * 14));
    pct[top] = topPct;
    var resto = 100 - topPct;
    var restantes = [];
    for (var k = 0; k < n; k += 1) if (k !== top) restantes.push(k);
    for (var r = 0; r < restantes.length; r += 1) {
      var val = r === restantes.length - 1 ? resto : Math.max(2, Math.floor(resto / (restantes.length - r)) + (Math.random() < 0.5 ? -4 : 4));
      if (val > resto) val = resto;
      pct[restantes[r]] = val;
      resto -= val;
    }
    var partes = [];
    for (var x = 0; x < n; x += 1) partes.push(letras[x] + ' ' + Math.max(0, pct[x]) + '%');
    return 'El equipo de la sala opina: ' + partes.join(' · ') + '. La opción más votada es la ' + letras[top] + '.';
  }
  function ladderHtml(q) {
    var niveles = DATA.millonario.niveles;
    var items = niveles.map(function (n, i) {
      var cls = '';
      if (i === q.idx && !q.finalizado) cls = 'on';
      if (i < q.idx || (i === q.idx && q.confirmada && q.seleccionada === q.preguntas[q.idx].c)) cls += ' done';
      if (n.seguro) cls += ' safe';
      return '<li class="' + cls.trim() + '"><span class="n">' + n.n + '</span><b>' + puntosFmt(n.premio) + '</b></li>';
    }).join('');
    return '<aside class="acad-ladder"><div class="acad-ladder-title">Escalera de premios · zonas seguras ★</div><ol>' + items + '</ol></aside>';
  }
  function uiQuiz() {
    var q = state.quiz;
    if (!q) return '';
    if (q.finalizado) return uiResultadoQuiz(q);
    var niveles = DATA.millonario.niveles;
    var actual = q.preguntas[q.idx];
    var letras = ['A', 'B', 'C', 'D'];
    var tier = q.idx < 5 ? 'Nivel fácil' : (q.idx < 10 ? 'Nivel medio' : 'Nivel difícil');
    var premioActual = niveles[q.idx].premio;
    var zip = '';
    q.preguntas.forEach(function (p) { zip += p.q + p.exp; });
    if (typeof window.btoa === 'function') { try { zip = window.btoa(unescape(encodeURIComponent(zip))).slice(0, 6); } catch (e) { zip = ''; } }
    var bloqueada = function (i) { return q.bloqueadas.indexOf(i) >= 0; };
    var opts = actual.op.map(function (o, i) {
      var cls = 'acad-opt';
      if (bloqueada(i)) cls += ' out';
      if (q.seleccionada === i) cls += ' sel';
      if (q.confirmada) {
        if (i === actual.c) cls += ' ok';
        else if (q.seleccionada === i) cls += ' bad';
      }
      return '<button type="button" class="' + cls + '" data-act="acad-quiz-opt" data-idx="' + i + '"' + (q.confirmada ? ' disabled' : '') + '>' +
        '<span class="letra">' + letras[i] + '</span><span>' + esc(o.t) + '</span></button>';
    }).join('');
    var feedback = '';
    if (q.confirmada) {
      var bien = q.seleccionada === actual.c;
      feedback = '<div class="acad-feedback ' + (bien ? 'ok' : 'bad') + '">' + icon(bien ? 'check_circle' : 'cancel') +
        ' <strong>' + (bien ? '¡Correcto!' : 'Respuesta incorrecta.') + '</strong> ' + esc(actual.exp) +
        (bien ? '' : ' La respuesta correcta era <strong>' + esc(actual.op[actual.c].t) + '</strong>.') + '</div>';
    }
    var pista = q.pista ? '<div class="acad-pista">' + icon('lightbulb') + ' ' + esc(q.pista) + '</div>' : '';
    var acciones = '';
    if (!q.confirmada) {
      acciones = '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-quiz-confirm"' + (q.seleccionada === null ? ' disabled' : '') + '>' + icon('lock_open') + 'Confirmar respuesta</button></div>';
    } else if (q.seleccionada === actual.c) {
      acciones = '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-quiz-next">' + (q.idx === 14 ? 'Ver resultado' : 'Siguiente pregunta') + ' ' + icon('arrow_forward') + '</button></div>';
    } else {
      acciones = '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-quiz-next">' + icon('flag') + 'Ver resultado</button></div>';
    }
    var vidas = [
      { k: 'cincuenta', ico: 'remove_circle_outline', label: '50 : 50', title: 'Quita una respuesta incorrecta (quedan dos opciones)' },
      { k: 'mentor', ico: 'school', label: 'Mentor', title: 'Tu mentor te recuerda el concepto' },
      { k: 'equipo', ico: 'groups', label: 'Equipo', title: 'El equipo de la sala vota' }
    ];
    var vidasHtml = vidas.map(function (v) {
      var usada = q.comodines[v.k];
      return '<button type="button" class="acad-life" data-act="acad-quiz-life" data-life="' + v.k + '" title="' + esc(v.title) + '"' + (usada || q.confirmada ? ' disabled' : '') + '>' + icon(usada ? 'check' : v.ico) + (usada ? v.label + ' ✓' : v.label) + '</button>';
    }).join('');
    return '' +
      '<div class="acad-game-topbar">' +
        '<button type="button" class="acad-btn ghost sm" data-act="acad-juegos-home">' + icon('arrow_back') + 'Salir</button>' +
        '<span class="acad-chip info">' + icon('quiz') + '¿Quién quiere ser millonario?</span>' +
        '<span class="acad-spacer"></span>' +
        '<span class="acad-chip">' + icon('help') + 'Pregunta ' + (q.idx + 1) + ' de 15</span>' +
        '<span class="acad-chip warn">' + icon('workspace_premium') + 'En juego: ' + puntosFmt(premioActual) + '</span>' +
      '</div>' +
      '<div class="acad-quiz-layout">' +
        '<div class="acad-quiz-main">' +
          '<div class="acad-lifelines">' + vidasHtml + '</div>' + pista +
          '<div class="acad-q-card">' +
            '<div class="acad-q-meta">' +
              '<span class="acad-host"><img src="assets/characters/constructor-retrato.webp" alt="" width="24" height="24"><span>Presentador · El Constructor</span></span>' +
              '<span class="acad-chip ' + (q.idx < 5 ? 'ok' : (q.idx < 10 ? 'warn' : 'info')) + '">' + icon('signal_cellular_alt') + tier + '</span>' +
              '<span class="acad-chip">' + icon('fact_check') + 'Aciertos: ' + q.aciertos + '</span>' +
              (q.idx >= 1 ? '<span class="acad-chip">' + icon('savings') + 'Zona segura: ' + puntosFmt(q.aciertos >= 10 ? 32000 : (q.aciertos >= 5 ? 1000 : 0)) + '</span>' : '') +
            '</div>' +
            '<h3 class="acad-q-text">' + esc(actual.q) + '</h3>' +
            '<div class="acad-opts">' + opts + '</div>' +
            '<div style="margin-top:12px;display:flex;flex-direction:column;gap:10px">' + feedback + acciones + '</div>' +
          '</div>' +
        '</div>' +
        ladderHtml(q) +
      '</div>';
  }
  function uiResultadoQuiz(q) {
    var gano = q.gano;
    var pts = q.puntajeFinal || 0;
    var medalla = gano ? 'emoji_events' : (pts > 0 ? 'savings' : 'psychology_alt');
    return '' +
      '<div class="acad-game-topbar">' +
        '<button type="button" class="acad-btn ghost sm" data-act="acad-juegos-home">' + icon('arrow_back') + 'Salir</button>' +
        '<span class="acad-chip info">' + icon('quiz') + '¿Quién quiere ser millonario?</span>' +
      '</div>' +
      '<div class="acad-result' + (gano ? ' ok' : '') + '">' +
        '<div class="medalla">' + icon(medalla) + '</div>' +
        '<h3>' + (gano ? '¡Millonario del conocimiento!' : 'Fin del juego') + '</h3>' +
        '<div class="acad-score">' + puntosFmt(pts) + '<small>puntos asegurados</small></div>' +
        '<p>' + (gano
          ? 'Respondiste correctamente las 15 preguntas. Dominas el portafolio, el método, el lenguaje técnico y las reglas de oro de Fundaserinco.'
          : 'Respondiste correctamente ' + q.aciertos + ' de 15 preguntas. ' + (pts > 0 ? 'Te llevas ' + puntosFmt(pts) + ' de la última zona segura alcanzada.' : 'Aún no alcanzas zona segura: repasa las guías y vuelve a intentarlo.')) + '</p>' +
        '<div class="acad-result-actions">' +
          '<button type="button" class="acad-btn lg" data-act="acad-quiz-restart">' + icon('replay') + 'Jugar otra vez</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-juegos-home">' + icon('sports_esports') + 'Volver a la sala</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-tab" data-tab="progreso">' + icon('military_tech') + 'Mi progreso</button>' +
        '</div>' +
      '</div>';
  }
  function pintarUiJuego() {
    var ui = document.getElementById('acad-game-ui');
    if (!ui) return;
    if (state.juego === 'millonario' && state.quiz) ui.innerHTML = uiQuiz();
    else if (state.juego === 'neg' && state.neg) ui.innerHTML = uiNeg();
  }
  function juegoExternoActual() { return juegoExterno(state.juegoExterno); }
  function detenerJuegoExterno() {
    var g = juegoExternoActual();
    if (g && typeof g.detener === 'function') { try { g.detener(); } catch (e) { /* sin temporizadores */ } }
  }
  function refrescarJuegoExterno() {
    var g = juegoExternoActual();
    var game = document.getElementById('acad-game');
    var ui = document.getElementById('acad-game-ui');
    if (!g || !game || !ui) return;
    try {
      if (typeof g.actualizar === 'function') g.actualizar(game, ui);
      else if (typeof g.html === 'function') ui.innerHTML = g.html();
    } catch (err) { console.warn('[academia] juego', err); }
  }
  function cerrarJuegoActual() {
    detenerJuegoExterno();
    parar3D();
    state.juego = null; state.quiz = null; state.neg = null; state.juegoExterno = null;
  }

  /* ---------------- Acciones del millonario ---------------- */
  App.on('acad-millonario-start', function () {
    cerrarJuegoActual();
    state.juego = 'millonario';
    state.quiz = prepararQuiz();
    state.neg = null;
    montarPanel();
    return undefined;
  });
  App.on('acad-juegos-home', function () {
    cerrarJuegoActual();
    montarPanel();
    return undefined;
  });
  App.on('acad-juego-open', function (el) {
    var id = el.getAttribute('data-juego');
    var g = juegoExterno(id);
    if (!g) { App.toast('Juego no disponible', 'warn'); return undefined; }
    cerrarJuegoActual();
    state.juegoExterno = id;
    state.juego = id;
    if (typeof g.abrir === 'function') g.abrir();
    montarPanel();
    return undefined;
  });
  App.on('acad-quiz-opt', function (el) {
    var q = state.quiz;
    if (!q || q.confirmada || q.finalizado) return undefined;
    var i = parseInt(el.getAttribute('data-idx'), 10);
    if (isNaN(i) || q.bloqueadas.indexOf(i) >= 0) return undefined;
    q.seleccionada = i;
    pintarUiJuego();
    return undefined;
  });
  App.on('acad-quiz-confirm', function () {
    var q = state.quiz;
    if (!q || q.confirmada || q.seleccionada === null || q.finalizado) return undefined;
    var actual = q.preguntas[q.idx];
    q.confirmada = true;
    if (q.seleccionada === actual.c) {
      q.fallo = false;
      q.aciertos += 1;
      if (q.idx === q.preguntas.length - 1) {
        q.gano = true;
        q.finalizado = true;
        q.puntajeFinal = DATA.millonario.niveles[q.idx].premio;
        guardarMillonario(q);
        pintarUiJuego();
        lanzarConfeti();
        return undefined;
      }
    } else {
      q.fallo = true;
    }
    pintarUiJuego();
    return undefined;
  });
  App.on('acad-quiz-next', function () {
    var q = state.quiz;
    if (!q || !q.confirmada) return undefined;
    if (q.fallo) {
      q.finalizado = true;
      q.gano = false;
      q.puntajeFinal = q.aciertos >= 10 ? 32000 : (q.aciertos >= 5 ? 1000 : 0);
      guardarMillonario(q);
      pintarUiJuego();
      return undefined;
    }
    if (q.idx < q.preguntas.length - 1) {
      q.idx += 1;
      q.seleccionada = null;
      q.confirmada = false;
      q.fallo = false;
      q.bloqueadas = [];
      q.pista = '';
      pintarUiJuego();
    }
    return undefined;
  });
  App.on('acad-quiz-life', function (el) {
    var q = state.quiz;
    if (!q || q.confirmada || q.finalizado) return undefined;
    var k = el.getAttribute('data-life');
    if (!k || q.comodines[k]) return undefined;
    var actual = q.preguntas[q.idx];
    var letras = ['A', 'B', 'C', 'D'];
    if (k === 'cincuenta') {
      var malas = [];
      for (var i = 0; i < actual.op.length; i += 1) if (i !== actual.c && q.bloqueadas.indexOf(i) < 0) malas.push(i);
      if (!malas.length) return undefined;
      var quitar = malas[Math.floor(Math.random() * malas.length)];
      q.bloqueadas.push(quitar);
      if (q.seleccionada === quitar) q.seleccionada = null;
      q.comodines.cincuenta = true;
      q.pista = '50 : 50 — se eliminó una respuesta incorrecta. Quedan dos opciones.';
    } else if (k === 'mentor') {
      q.comodines.mentor = true;
      q.pista = 'Tu mentor te recuerda: ' + actual.exp;
    } else if (k === 'equipo') {
      q.comodines.equipo = true;
      q.pista = audiencia(actual, letras);
    }
    pintarUiJuego();
    return undefined;
  });
  App.on('acad-quiz-restart', function () {
    state.juego = 'millonario';
    state.quiz = prepararQuiz();
    montarPanel();
    return undefined;
  });

  /* ---------------- Sala de negociación ---------------- */
  function vistaSectores() {
    var escs = DATA.negociacion.escenarios;
    var pr = getProg();
    var cards = escs.map(function (s) {
      var reg = pr.negociacion[s.id];
      var best = reg && reg.mejor ? Number(reg.mejor) : 0;
      return '<button type="button" class="acad-sector" data-act="acad-neg-start" data-id="' + esc(s.id) + '">' +
        '<span class="acad-sector-ico">' + icon(s.icono || 'business') + '</span>' +
        '<b>' + esc(s.nombre) + '</b>' +
        '<span class="emp">' + esc(s.empresa) + ' · ' + esc(s.cargo) + '</span>' +
        '<span class="acad-chip ' + (best >= 80 ? 'ok' : (best > 0 ? 'warn' : '')) + '">' + icon('handshake') + (best ? 'Mejor: ' + best + '%' : 'Sin practicar') + '</span>' +
        '<span class="acad-progress"><i style="width:' + best + '%"></i></span>' +
      '</button>';
    }).join('');
    return '' +
      '<div class="acad-games-head">' +
        '<div><span class="acad-eyebrow">' + icon('meeting_room') + 'Sala de negociación</span>' +
          '<h3>Elige tu cliente de hoy</h3>' +
          '<p>Cada empresa pertenece a un sector distinto y trae una necesidad real. Te hará 5 preguntas como las que haría un gerente, un jefe de planta o un rector. Responde como un comercial consultivo: escucha, aclara, evita prometer de más y propón el siguiente paso. Fíjate en cómo se mueve la confianza del cliente.</p></div>' +
        '<button type="button" class="acad-btn ghost" data-act="acad-juegos-home">' + icon('arrow_back') + 'Volver a la sala</button>' +
      '</div>' +
      '<div class="acad-sectors">' + cards + '</div>';
  }
  function prepararNeg(escenario) {
    var preguntas = (escenario.preguntas || []).map(function (p) {
      var ops = (p.opciones || []).map(function (o) { return { t: o.t, p: o.p, f: o.f }; });
      return { q: p.q, opciones: mezclar(ops) };
    });
    return {
      escenario: escenario, preguntas: preguntas, idx: 0, seleccionada: null, confirmada: false,
      confianza: 50, acumulado: 0, respuestas: [], finalizado: false, guardado: false
    };
  }
  function guardarNeg(n) {
    if (n.guardado) return;
    n.guardado = true;
    var pct = Math.round(n.acumulado / (n.preguntas.length * 10) * 100);
    var pr = getProg();
    var reg = pr.negociacion[n.escenario.id] || { mejor: 0, intentos: 0 };
    reg.intentos = (Number(reg.intentos) || 0) + 1;
    if (pct > (Number(reg.mejor) || 0)) reg.mejor = pct;
    pr.negociacion[n.escenario.id] = reg;
    saveProg();
  }
  function uiNeg() {
    var n = state.neg;
    if (!n) return '';
    if (n.finalizado) return uiResultadoNeg(n);
    var s = n.escenario;
    var p = n.preguntas[n.idx];
    var letras = ['A', 'B', 'C', 'D'];
    var conf = n.confianza;
    var estado = conf >= 75 ? 'Muy receptivo' : (conf >= 50 ? 'Escuchando' : 'En duda');
    var ops = p.opciones.map(function (o, i) {
      var cls = 'acad-dialog-opt';
      if (n.confirmada) {
        if (i === n.seleccionada) cls += (o.p === 10 ? ' ok' : (o.p >= 6 ? ' sel' : ' bad'));
        else if (o.p === 10) cls += ' ok';
        else cls += ' muted';
      } else if (n.seleccionada === i) cls += ' sel';
      return '<button type="button" class="' + cls + '" data-act="acad-neg-opt" data-idx="' + i + '"' + (n.confirmada ? ' disabled' : '') + '>' +
        '<span class="n">' + letras[i] + '</span><span>' + esc(o.t) + '</span></button>';
    }).join('');
    var feedback = '';
    if (n.confirmada) {
      var elegida = p.opciones[n.seleccionada];
      var mejor = p.opciones.filter(function (o) { return o.p === 10; })[0];
      feedback = '<div class="acad-feedback ' + (elegida.p === 10 ? 'ok' : 'bad') + '">' +
        icon(elegida.p === 10 ? 'check_circle' : (elegida.p >= 6 ? 'info' : 'cancel')) +
        ' <strong>' + (elegida.p === 10 ? 'Respuesta consultiva.' : (elegida.p >= 6 ? 'Aceptable, se puede mejorar.' : 'Respuesta débil.')) + '</strong> ' +
        esc(elegida.f) + (elegida.p < 10 && mejor ? ' <br><strong>Mejor respuesta:</strong> «' + esc(mejor.t) + '». ' + esc(mejor.f) : '') + '</div>';
    }
    var acciones = '';
    if (!n.confirmada) {
      acciones = '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-neg-confirm"' + (n.seleccionada === null ? ' disabled' : '') + '>' + icon('send') + 'Responder al cliente</button></div>';
    } else {
      acciones = '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-neg-next">' + (n.idx === n.preguntas.length - 1 ? 'Ver cierre de la negociación' : 'Siguiente pregunta') + ' ' + icon('arrow_forward') + '</button></div>';
    }
    return '' +
      '<div class="acad-game-topbar">' +
        '<button type="button" class="acad-btn ghost sm" data-act="acad-juegos-home">' + icon('arrow_back') + 'Salir</button>' +
        '<span class="acad-chip info">' + icon('meeting_room') + 'Sala de negociación</span>' +
        '<span class="acad-spacer"></span>' +
        '<span class="acad-chip">' + icon(s.icono || 'business') + esc(s.nombre) + '</span>' +
        '<span class="acad-chip warn">' + icon('record_voice_over') + 'Ronda ' + (n.idx + 1) + ' de ' + n.preguntas.length + '</span>' +
      '</div>' +
      '<div class="acad-neg-layout">' +
        '<div class="acad-client-card">' +
          '<div class="acad-client-top"><span class="acad-avatar">' + icon(s.icono || 'business') + '</span>' +
            '<div><b>' + esc(s.contacto) + '</b><span>' + esc(s.cargo) + ' · ' + esc(s.empresa) + '</span></div></div>' +
          '<div class="acad-client-ctx">' + esc(s.contexto) + '</div>' +
          '<div class="acad-client-ctx" style="color:var(--on-surface)"><em>“' + esc(String(s.dolor || '').replace(/^“|”$/g, '')) + '”</em></div>' +
          '<div><div class="acad-trust-label"><span>' + icon('favorite') + ' Confianza del cliente</span><b>' + conf + '% · ' + estado + '</b></div>' +
            '<div class="acad-trust"><i style="width:' + conf + '%"></i></div></div>' +
        '</div>' +
        '<div class="acad-dialog">' +
          '<div class="acad-dialog-q"><div class="quien">' + icon('record_voice_over') + esc(s.contacto) + ' pregunta</div>' +
            '<p>' + esc(p.q) + '</p></div>' +
          '<div class="acad-dialog-opts">' + ops + '</div>' +
          feedback + acciones +
        '</div>' +
      '</div>';
  }
  function uiResultadoNeg(n) {
    var pct = Math.round(n.acumulado / (n.preguntas.length * 10) * 100);
    var s = n.escenario;
    var titulo = pct >= 85 ? 'Cierre consultivo' : (pct >= 65 ? 'Buen manejo de la reunión' : 'Sigue entrenando');
    var texto = pct >= 85
      ? 'Escuchaste, aclaraste antes de responder y propusiste el siguiente paso sin prometer de más. Estás listo para una reunión real con este tipo de cliente.'
      : (pct >= 65 ? 'Vas por buen camino: mejoraste la confianza del cliente, aunque algunas respuestas se pueden hacer más consultivas. Revisa el detalle y repite la sala.'
        : 'Varias respuestas fueron demasiado rápido a la solución, a la promesa o al precio. El cliente necesita sentir que primero lo entendemos. Repasa las guías y vuelve a intentarlo.');
    var rows = n.respuestas.map(function (r, i) {
      var cls = r.p === 10 ? 'ok' : (r.p >= 6 ? 'mid' : 'bad');
      var ico = r.p === 10 ? 'check_circle' : (r.p >= 6 ? 'star_half' : 'cancel');
      return '<div class="acad-debrief-row ' + cls + '">' + icon(ico) + '<span><strong>R' + (i + 1) + ' · ' + esc(r.q) + '</strong><br>' + esc(r.f) + '</span></div>';
    }).join('');
    return '' +
      '<div class="acad-game-topbar">' +
        '<button type="button" class="acad-btn ghost sm" data-act="acad-juegos-home">' + icon('arrow_back') + 'Salir</button>' +
        '<span class="acad-chip info">' + icon('meeting_room') + 'Sala de negociación</span>' +
        '<span class="acad-spacer"></span>' +
        '<span class="acad-chip">' + icon(s.icono || 'business') + esc(s.empresa) + '</span>' +
      '</div>' +
      '<div class="acad-result' + (pct >= 85 ? ' ok' : '') + '">' +
        '<div class="medalla">' + icon(pct >= 85 ? 'handshake' : (pct >= 65 ? 'trending_up' : 'school')) + '</div>' +
        '<h3>' + titulo + '</h3>' +
        '<div class="acad-score">' + pct + '%<small>nivel consultivo · ' + esc(s.nombre) + '</small></div>' +
        '<p>' + texto + '</p>' +
        '<div class="acad-debrief">' + rows + '</div>' +
        '<div class="acad-result-actions">' +
          '<button type="button" class="acad-btn lg" data-act="acad-neg-restart" data-id="' + esc(s.id) + '">' + icon('replay') + 'Repetir este sector</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-neg-sectores">' + icon('apartment') + 'Elegir otro sector</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-juegos-home">' + icon('sports_esports') + 'Volver a la sala</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-tab" data-tab="progreso">' + icon('military_tech') + 'Mi progreso</button>' +
        '</div>' +
      '</div>';
  }

  /* ---------------- Acciones de la Sala de negociación ---------------- */
  App.on('acad-neg-picker', function () {
    state.juego = 'neg-sector';
    state.neg = null;
    parar3D();
    montarPanel();
    return undefined;
  });
  App.on('acad-neg-sectores', function () {
    state.juego = 'neg-sector';
    state.neg = null;
    parar3D();
    montarPanel();
    return undefined;
  });
  App.on('acad-neg-start', function (el) {
    var id = el.getAttribute('data-id');
    var escs = DATA.negociacion.escenarios;
    var s = null;
    for (var i = 0; i < escs.length; i += 1) if (escs[i].id === id) s = escs[i];
    if (!s) return undefined;
    state.juego = 'neg';
    state.neg = prepararNeg(s);
    montarPanel();
    return undefined;
  });
  App.on('acad-neg-opt', function (el) {
    var n = state.neg;
    if (!n || n.confirmada || n.finalizado) return undefined;
    var i = parseInt(el.getAttribute('data-idx'), 10);
    if (isNaN(i)) return undefined;
    n.seleccionada = i;
    pintarUiJuego();
    return undefined;
  });
  App.on('acad-neg-confirm', function () {
    var n = state.neg;
    if (!n || n.confirmada || n.seleccionada === null || n.finalizado) return undefined;
    var p = n.preguntas[n.idx];
    var elegida = p.opciones[n.seleccionada];
    var mejor = p.opciones.filter(function (o) { return o.p === 10; })[0];
    n.confirmada = true;
    n.acumulado += Number(elegida.p) || 0;
    n.confianza = clamp(n.confianza + (elegida.p === 10 ? 4 : (elegida.p >= 6 ? 0 : -8)), 0, 100);
    n.respuestas.push({ q: p.q, p: elegida.p, f: elegida.f, elegida: elegida.t, mejor: mejor ? mejor.t : '' });
    pintarUiJuego();
    return undefined;
  });
  App.on('acad-neg-next', function () {
    var n = state.neg;
    if (!n || !n.confirmada || n.finalizado) return undefined;
    if (n.idx < n.preguntas.length - 1) {
      n.idx += 1;
      n.seleccionada = null;
      n.confirmada = false;
      pintarUiJuego();
    } else {
      n.finalizado = true;
      guardarNeg(n);
      pintarUiJuego();
      var pct = Math.round(n.acumulado / (n.preguntas.length * 10) * 100);
      if (pct >= 85) lanzarConfeti();
    }
    return undefined;
  });
  App.on('acad-neg-restart', function (el) {
    var id = el.getAttribute('data-id');
    var escs = DATA.negociacion.escenarios;
    var s = null;
    for (var i = 0; i < escs.length; i += 1) if (escs[i].id === id) s = escs[i];
    if (!s) return undefined;
    state.juego = 'neg';
    state.neg = prepararNeg(s);
    montarPanel();
    return undefined;
  });

  /* ---------------- Vista: Mi progreso ---------------- */
  function reqRow(ok, texto) {
    return '<div class="acad-req-row ' + (ok ? 'ok' : 'no') + '">' + icon(ok ? 'check_circle' : 'radio_button_unchecked') + '<span>' + esc(texto) + '</span></div>';
  }
  function vistaProgreso() {
    var pr = getProg();
    var req = reqCertificado();
    var mods = DATA.ruta;
    var rows = mods.map(function (m) {
      var hecho = rutaCompletada(m);
      var pct = rutaPct(m);
      return '<div class="acad-prog-row"><span class="t">' + m.n + '. ' + esc(m.titulo) + '</span><span class="m">' + (hecho ? 'Completado' : pct + '%') + '</span>' +
        '<span class="acad-progress"><i style="width:' + pct + '%"></i></span></div>';
    }).join('');
    var modsMk = DATA.rutaMarketing || [];
    var rowsMk = modsMk.map(function (m) {
      var hecho = rutaCompletada(m);
      var pct = rutaPct(m);
      return '<div class="acad-prog-row"><span class="t">' + m.n + '. ' + esc(m.titulo) + '</span><span class="m">' + (hecho ? 'Completado' : pct + '%') + '</span>' +
        '<span class="acad-progress"><i style="width:' + pct + '%"></i></span></div>';
    }).join('') || '<div class="xs muted">La ruta de Marketing aún no está cargada.</div>';
    var negRows = DATA.negociacion.escenarios.map(function (s) {
      var reg = pr.negociacion[s.id];
      var best = reg && reg.mejor ? Number(reg.mejor) : 0;
      return '<div class="acad-prog-row"><span class="t">' + esc(s.nombre) + '</span><span class="m">' + (best ? best + '% · ' + (Number(reg.intentos) || 0) + ' intento(s)' : 'Sin practicar') + '</span>' +
        '<span class="acad-progress"><i style="width:' + best + '%"></i></span></div>';
    }).join('');
    var juegosRows = ORDEN_JUEGOS.map(function (id) {
      var g = juegoExterno(id);
      if (!g || !g.meta) return '';
      var r = pr.juegos[id] || {};
      var best = Number(r.mejor) || 0;
      var intentos = Number(r.intentos) || 0;
      return '<div class="acad-prog-row"><span class="t">' + icon(g.meta.icon || 'sports_esports') + ' ' + esc(g.meta.titulo) + '</span><span class="m">' +
        (best ? best + '% · ' + intentos + ' intento(s)' : 'Sin practicar') + '</span>' +
        '<span class="acad-progress"><i style="width:' + best + '%"></i></span></div>';
    }).join('');
    var certTxt = req.listo ? 'Cumpliste los tres requisitos. Puedes ver e imprimir tu certificado.' : 'Completa los requisitos para desbloquear tu certificado de inducción.';
    return '' +
      '<div class="acad-games-head">' +
        '<div><span class="acad-eyebrow">' + icon('military_tech') + 'Mi progreso</span>' +
          '<h3>Tu avance en la Academia</h3>' +
          '<p>Tu avance se guarda en este navegador para tu usuario del CRM. Úsalo en tu reunión de seguimiento con el líder comercial para conversar sobre brechas y próximos retos.</p></div>' +
      '</div>' +
      '<div class="acad-stats">' +
        '<div class="acad-stat"><div class="k">' + icon('route') + 'Ruta de inducción</div><div class="v">' + req.comp + '<small>/' + req.total + '</small></div><div class="s">cartillas completadas</div></div>' +
        '<div class="acad-stat"><div class="k">' + icon('quiz') + 'Millonario</div><div class="v">' + puntosFmt(pr.millonario.mejor) + '</div><div class="s">nivel ' + pr.millonario.nivel + '/15 · ' + pr.millonario.partidas + ' partida(s)</div></div>' +
        '<div class="acad-stat"><div class="k">' + icon('handshake') + 'Negociación</div><div class="v">' + (mejorNeg() ? mejorNeg() + '<small>%</small>' : '—') + '</div><div class="s">' + sectoresPracticados() + ' de ' + DATA.negociacion.escenarios.length + ' sectores practicados</div></div>' +
        '<div class="acad-stat"><div class="k">' + icon('workspace_premium') + 'Certificación</div><div class="v" style="font-size:22px">' + (req.listo ? 'Disponible' : 'En proceso') + '</div><div class="s">' + (req.listo ? '¡Felicidades!' : 'sigue la ruta y los juegos') + '</div></div>' +
      '</div>' +
      '<div class="acad-prog-grid">' +
        '<div class="acad-prog-card"><h4>' + icon('route') + 'Ruta de inducción · detalle por módulo</h4>' + rows + '</div>' +
        '<div class="acad-prog-card"><h4>' + icon('meeting_room') + 'Sala de negociación · mejor puntaje por sector</h4>' + negRows + '</div>' +
      '</div>' +
      '<div class="acad-prog-grid" style="margin-top:14px">' +
        '<div class="acad-prog-card"><h4>' + icon('emoji_events') + '¿Quién quiere ser millonario?</h4>' +
          '<div class="acad-prog-row"><span class="t">Mejor puntaje asegurado</span><span class="m">' + puntosFmt(pr.millonario.mejor) + '</span><span class="acad-progress"><i style="width:' + Math.round((pr.millonario.mejor || 0) / 1000000 * 100) + '%"></i></span></div>' +
          '<div class="acad-prog-row"><span class="t">Mejor nivel alcanzado</span><span class="m">' + pr.millonario.nivel + ' / 15</span><span class="acad-progress"><i style="width:' + Math.round((pr.millonario.nivel || 0) / 15 * 100) + '%"></i></span></div>' +
          '<div class="acad-prog-row"><span class="t">Partidas jugadas</span><span class="m">' + pr.millonario.partidas + '</span></div>' +
          '<p class="xs muted" style="margin:8px 0 0;line-height:1.6">Cada partida sortea 5 preguntas fáciles, 5 medias y 5 difíciles del banco. Las zonas seguras están en las preguntas 5 y 10.</p>' +
        '</div>' +
        '<div class="acad-prog-card"><h4>' + icon('workspace_premium') + 'Certificado de inducción comercial</h4>' +
          '<div class="acad-cert' + (req.listo ? '' : ' off') + '">' + icon(req.listo ? 'workspace_premium' : 'lock') +
            '<div class="grow"><b>' + (req.listo ? 'Certificado disponible' : 'Certificado en proceso') + '</b><span>' + esc(certTxt) + '</span></div></div>' +
          '<div class="acad-req">' +
            reqRow(req.rutaOk, 'Completar las 7 cartillas (' + req.comp + '/' + req.total + ')') +
            reqRow(req.millOk, 'Llegar al nivel 12 en “¿Quién quiere ser millonario?” (nivel ' + (pr.millonario.nivel || 0) + ')') +
            reqRow(req.negOk, 'Lograr 80 % o más en una sala de negociación (' + mejorNeg() + '%)') +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">' +
            '<button type="button" class="acad-btn" data-act="acad-cert"' + (req.listo ? '' : ' disabled') + '>' + icon('workspace_premium') + 'Ver mi certificado</button>' +
            '<button type="button" class="acad-btn ghost danger" data-act="acad-reset">' + icon('restart_alt') + 'Reiniciar mi progreso</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="acad-prog-card" style="margin-top:14px"><h4>' + icon('campaign') + 'Ruta de inducción de Marketing · ' + rutaHechos(modsMk) + '/' + modsMk.length + ' módulos</h4>' +
        '<div class="acad-prog-2col">' + rowsMk + '</div>' +
        '<p class="xs muted" style="margin:10px 0 0;line-height:1.6">Ruta independiente para el equipo de Marketing: se guarda en este navegador y no bloquea el certificado de inducción comercial.</p>' +
      '</div>' +
      '<div class="acad-prog-card" style="margin-top:14px"><h4>' + icon('sports_esports') + 'Juegos de habilidad · mejor puntaje por juego</h4>' +
        '<div class="acad-prog-2col">' + (juegosRows || '<div class="xs muted">Aún no hay juegos de habilidad cargados.</div>') + '</div>' +
      '</div>';
  }

  function nombreUsuario() {
    var u = App.state && App.state.boot && App.state.boot.user;
    return (u && (u.nombre || u.usuario)) || 'Comercial Fundaserinco';
  }
  function abrirCertificado() {
    var req = reqCertificado();
    if (!req.listo) { App.toast('Completa los requisitos para obtener tu certificado', 'warn'); return; }
    var pr = getProg();
    var fecha = new Date().toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
    var body = '<div class="acad-cert-doc"><div class="acad-cert-paper" id="acad-cert-paper">' +
      '<div class="marca">Fundaserinco · Academia Comercial</div>' +
      '<h2>Certificado de Inducción Comercial</h2>' +
      '<div class="sub">Ruta de inducción · Evaluación de conocimiento y negociación</div>' +
      '<div class="linea"></div>' +
      '<p>Se certifica que</p>' +
      '<div class="nombre">' + esc(nombreUsuario()) + '</div>' +
      '<div class="linea"></div>' +
      '<p>completó satisfactoriamente la <strong>Ruta de Inducción Comercial Fundaserinco</strong> y las evaluaciones de la Academia: conocimiento del portafolio, método de trabajo, lenguaje técnico, ética y negociación consultiva.</p>' +
      '<p style="font-size:12px;color:#A9B6D6">7 de 7 cartillas · Mejor nivel en el millonario: ' + (pr.millonario.nivel || 0) + '/15 · Mejor negociación: ' + mejorNeg() + '%</p>' +
      '<div class="sello">' + icon('workspace_premium') + '</div>' +
      '<div class="firmas"><div><b>Dirección Comercial</b>Fundaserinco</div><div><b>Academia Fundaserinco</b>Pereira, Risaralda</div></div>' +
      '<p style="font-size:11px;color:#8FA0C2;margin-top:14px">Expedido el ' + esc(fecha) + '. Ingeniería que se puede verificar. Tecnología que se puede auditar.</p>' +
      '</div></div>';
    App.modal({
      title: 'Certificado de inducción comercial',
      size: 'lg',
      body: body,
      footer: '<button type="button" class="acad-btn ghost" data-act="close-modal">Cerrar</button>' +
        '<button type="button" class="acad-btn" data-act="acad-cert-print">' + icon('print') + 'Imprimir / Guardar PDF</button>'
    });
  }
  function imprimirCertificado() {
    var paper = document.getElementById('acad-cert-paper');
    if (!paper) return;
    var doc = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Certificado de inducción comercial</title><style>' +
      '@page{margin:12mm}body{margin:0;background:#fff;font-family:Segoe UI,Arial,sans-serif}' +
      '.acad-cert-paper{max-width:760px;margin:0 auto;padding:40px 34px;text-align:center;background:#0a162c;border:3px solid #c9a55a;color:#f2f5ff;border-radius:14px;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.acad-cert-paper .marca{font-size:12px;letter-spacing:.32em;color:#ffcf82;text-transform:uppercase}' +
      '.acad-cert-paper h2{margin:16px 0 4px;font-size:30px}.acad-cert-paper .sub{font-size:12px;color:#a9b6d6;letter-spacing:.06em;text-transform:uppercase}' +
      '.acad-cert-paper .nombre{margin:18px 0 4px;font-size:28px;color:#fff;font-weight:700}' +
      '.acad-cert-paper .linea{width:200px;height:1px;margin:10px auto 16px;background:#c9a55a}' +
      '.acad-cert-paper p{margin:6px 0;font-size:13px;line-height:1.65;color:#d7ddf0}' +
      '.acad-cert-paper .sello{width:62px;height:62px;margin:18px auto 8px;border-radius:50%;border:2px solid #c9a55a;display:flex;align-items:center;justify-content:center;color:#ffcf82;font-size:30px}' +
      '.acad-cert-paper .firmas{display:flex;justify-content:space-around;gap:20px;margin-top:22px;font-size:11px;color:#a9b6d6}' +
      '.acad-cert-paper .firmas b{display:block;color:#fff;font-size:12px;border-top:1px solid #c9a55a;padding-top:6px;margin-top:26px}' +
      '</style></head><body>' + paper.outerHTML + '</body></html>';
    var iframe = document.createElement('iframe');
    iframe.style.position = 'fixed'; iframe.style.right = '0'; iframe.style.bottom = '0';
    iframe.style.width = '0'; iframe.style.height = '0'; iframe.style.border = '0';
    document.body.appendChild(iframe);
    try {
      var d = iframe.contentWindow.document;
      d.open(); d.write(doc); d.close();
      setTimeout(function () {
        try { iframe.contentWindow.focus(); iframe.contentWindow.print(); }
        catch (e) { App.toast('No se pudo abrir la impresión; usa la captura del certificado', 'warn'); }
        setTimeout(function () { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); }, 60000);
      }, 350);
    } catch (e) { App.toast('No se pudo preparar la impresión', 'warn'); if (iframe.parentNode) iframe.parentNode.removeChild(iframe); }
  }

  /* ---------------- Pestañas e integración con Material de apoyo ---------------- */
  function aplicarTabs() {
    var bib = document.getElementById('lb-biblioteca');
    var panel = document.getElementById('acad-panel');
    var btns = document.querySelectorAll('#acad-tabs .acad-tab');
    Array.prototype.forEach.call(btns, function (b) {
      var on = b.getAttribute('data-tab') === state.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (bib) bib.classList.toggle('on', state.tab === 'biblioteca');
    if (panel) panel.classList.toggle('on', state.tab !== 'biblioteca');
    var nuevo = document.querySelector('.lb-solo-biblioteca');
    if (nuevo) nuevo.style.display = state.tab === 'biblioteca' ? '' : 'none';
  }
  function repintarPanel() {
    var panel = document.getElementById('acad-panel');
    if (!panel || !DATA) return;
    if (state.tab === 'ruta') panel.innerHTML = vistaRuta();
    else if (state.tab === 'progreso') panel.innerHTML = vistaProgreso();
    else if (state.tab === 'juegos' && !state.juego && !state.juegoExterno) panel.innerHTML = vistaJuegos();
  }
  function montarPanel() {
    var panel = document.getElementById('acad-panel');
    if (!panel) return;
    var tab = state.tab;
    if (tab === 'biblioteca') { panel.innerHTML = ''; detenerJuegoExterno(); parar3D(); return; }
    panel.innerHTML = '<div class="empty" style="padding:34px 10px">' + icon('progress_activity') +
      '<div class="small muted" style="margin-top:8px">Preparando la Academia…</div></div>';
    cargarDatos().then(function () {
      if (state.tab !== tab) return;
      if (tab === 'ruta') { panel.innerHTML = vistaRuta(); }
      else if (tab === 'juegos') {
        panel.innerHTML = vistaJuegos();
        if (state.juego === 'millonario' || state.juego === 'neg') { pintarUiJuego(); activar3D(); }
        else if (state.juegoExterno) {
          var g = juegoExternoActual();
          if (g && typeof g.iniciar === 'function') {
            try { g.iniciar(); } catch (err) { console.warn('[academia] iniciar juego', err); }
          }
        }
      } else if (tab === 'progreso') { panel.innerHTML = vistaProgreso(); }
    }).catch(function (err) {
      if (state.tab !== tab) return;
      panel.innerHTML = '<div class="empty" style="padding:34px 10px">' + icon('error') +
        '<div>No se pudo cargar la Academia</div><div class="xs muted" style="margin-top:6px">' + esc((err && err.message) || err) +
        '</div><div class="xs muted" style="margin-top:4px">Verifica que el archivo /api/media/academia-data.json esté publicado.</div></div>';
    });
  }
  function alListo() {
    if (!document.getElementById('acad-panel')) return;
    aplicarTabs();
    if (state.tab === 'biblioteca') { detenerJuegoExterno(); parar3D(); return; }
    montarPanel();
  }
  App.on('acad-tab', function (el) {
    var t = el.getAttribute('data-tab') || 'biblioteca';
    state.tab = t;
    if (t !== 'juegos') cerrarJuegoActual();
    aplicarTabs();
    montarPanel();
    return undefined;
  });
  App.on('acad-cert', function () { abrirCertificado(); return undefined; });
  App.on('acad-cert-print', function () { imprimirCertificado(); return undefined; });
  App.on('acad-reset', function () {
    App.confirm('Reiniciar mi progreso', 'Se borrarán tu avance de la ruta, tus mejores puntajes y tu certificado en este navegador. No se puede deshacer.', 'Reiniciar', function () {
      try { localStorage.removeItem(progKey()); } catch (e) { /* sin almacenamiento */ }
      progCache = null; progCacheKey = '';
      App.toast('Progreso reiniciado', 'ok');
      montarPanel();
      return Promise.resolve();
    }, true);
    return undefined;
  });

  window.addEventListener('hashchange', function () {
    if (!/^#\/?library(\/|$)/.test(location.hash || '')) { detenerJuegoExterno(); parar3D(); }
  });

  window.Academia = {
    tabActual: function () { return state.tab; },
    alListo: alListo,
    montar: montarPanel,
    abrirGuia: leerGuia,
    _: {
      get data() { return DATA; },
      get state() { return state; },
      getProg: getProg,
      saveProg: saveProg,
      progJuego: progJuego,
      registrarJuego: registrarJuego,
      mezclar: mezclar,
      clamp: clamp,
      esc: esc,
      icon: icon,
      acadTexto: acadTexto,
      puntosFmt: puntosFmt,
      contenedorJuego: contenedorJuego,
      activar3D: activar3D,
      parar3D: parar3D,
      lanzarConfeti: lanzarConfeti,
      refrescarJuego: refrescarJuegoExterno,
      juegoExternoActual: juegoExternoActual,
      cerrarJuegoActual: cerrarJuegoActual,
      volverSala: function () { cerrarJuegoActual(); montarPanel(); }
    }
  };
})();
