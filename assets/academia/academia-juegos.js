/* Juegos de habilidad de la Academia Comercial Fundaserinco.
   Se cargan después de academia.js y se registran en window.AcademiaJuegos. */
(function () {
  'use strict';
  var A = window.Academia;
  if (!A || !A._) return;
  var C = A._;
  var App = window.App;
  var J = window.AcademiaJuegos = window.AcademiaJuegos || {};

  function D() { return C.data || {}; }
  function esc(v) { return C.esc(v); }
  function icon(n) { return C.icon(n); }
  function mezclar(a) { return C.mezclar(a); }
  function clamp(v, a, b) { return C.clamp(v, a, b); }
  function prog(id) { return C.progJuego(id) || { mejor: 0, intentos: 0 }; }
  function guardar(id, pct, extra) { return C.registrarJuego(id, pct, extra); }
  function norm(t) {
    var s = String(t || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* navegador viejo */ }
    return s;
  }
  function render(html, color) {
    var game = document.getElementById('acad-game');
    var ui = document.getElementById('acad-game-ui');
    if (!game || !ui) return;
    game.classList.add('no-3d');
    if (color) game.style.setProperty('--juego-color', color);
    ui.innerHTML = html;
  }
  function btnSalir() {
    return '<button type="button" class="acad-btn ghost sm" data-act="acad-juegos-home">' + icon('arrow_back') + 'Salir</button>';
  }
  function chip(texto, ico, cls) {
    return '<span class="acad-chip ' + (cls || '') + '">' + (ico ? icon(ico) : '') + esc(texto) + '</span>';
  }
  function topbar(titulo, ico, derecha) {
    return '<div class="acad-game-topbar">' + btnSalir() + '<span class="acad-chip info">' + icon(ico) + esc(titulo) + '</span>' +
      '<span class="acad-spacer"></span>' + (derecha || '') + '</div>';
  }
  function resultCard(o) {
    return '' +
      '<div class="acad-game-topbar">' + btnSalir() +
        '<span class="acad-chip info">' + icon(o.icon || 'emoji_events') + esc(o.serie || '') + '</span>' +
        '<span class="acad-spacer"></span>' + (o.right || '') +
      '</div>' +
      '<div class="acad-result' + (o.ok ? ' ok' : '') + '">' +
        '<div class="medalla">' + icon(o.medalla || 'emoji_events') + '</div>' +
        '<h3>' + esc(o.titulo) + '</h3>' +
        '<div class="acad-score">' + esc(o.score) + '<small>' + esc(o.sub || '') + '</small></div>' +
        '<p>' + esc(o.texto || '') + '</p>' +
        (o.debrief ? '<div class="acad-debrief">' + o.debrief + '</div>' : '') +
        '<div class="acad-result-actions">' + (o.acciones || '') + '</div>' +
      '</div>';
  }
  function filaDebrief(cls, texto) {
    var ico = cls === 'ok' ? 'check_circle' : (cls === 'mid' ? 'star_half' : 'cancel');
    return '<div class="acad-debrief-row ' + cls + '">' + icon(ico) + '<span>' + texto + '</span></div>';
  }
  function accionesVolver(extra) {
    return (extra || '') + '<button type="button" class="acad-btn ghost lg" data-act="acad-juegos-home">' + icon('sports_esports') + 'Volver a la sala</button>';
  }

  /* ================================================================ */
  /* 1 · Detective del cliente                                         */
  /* ================================================================ */
  var detSt = null;

  function detInit() {
    detSt = { fase: 'elegir', casoId: '', disponibles: [], elegidas: [], actual: null, descubiertas: [],
      puntos: 0, cierreElegido: null, finalizado: false, guardado: false };
  }
  function detCaso(id) {
    var list = (D().detective && D().detective.casos) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return null;
  }
  function detAbrirCaso(id) {
    var caso = detCaso(id);
    if (!caso) return;
    detSt = { fase: 'jugar', casoId: id, disponibles: mezclar(caso.preguntas.slice()), elegidas: [], actual: null,
      descubiertas: [], puntos: 0, cierreElegido: null, finalizado: false, guardado: false };
  }
  function detHtml() {
    var d = D().detective || { dimensiones: [], casos: [] };
    var pr = prog('detective');
    if (detSt.fase === 'elegir') {
      var cards = (d.casos || []).map(function (c) {
        return '<button type="button" class="acad-sector" data-act="acad-det-caso" data-id="' + esc(c.id) + '">' +
          '<span class="acad-sector-ico">' + icon(c.icon || 'manage_search') + '</span>' +
          '<b>' + esc(c.titulo) + '</b><span class="emp">' + esc(c.empresa) + ' · ' + esc(c.cargo) + '</span>' +
          '<span class="acad-det-quote">' + esc(c.dolor) + '</span></button>';
      }).join('');
      return topbar('Detective del cliente', 'manage_search', chip('Mejor: ' + (pr.mejor || 0) + '%', 'emoji_events', pr.mejor ? 'info' : '')) +
        '<div class="acad-jx-head"><span class="acad-eyebrow">' + icon('manage_search') + 'Detective del cliente</span>' +
        '<h3 class="acad-jx-title">Haz 5 preguntas, descubre al cliente y decide el siguiente paso</h3>' +
        '<p class="acad-jx-sub">Cada caso es un gerente real con un problema. Tienes 8 preguntas candidatas: algunas descubren una dimensión del diagnóstico y otras son trampas (cotizar antes de entender o presentar solución sin escuchar). Elige solo 5 y luego define el mejor siguiente paso.</p></div>' +
        '<div class="acad-sectors">' + cards + '</div>';
    }
    var caso = detCaso(detSt.casoId);
    if (!caso) { detInit(); return detHtml(); }
    if (detSt.fase === 'resultado') {
      var pct = Math.round(detSt.puntos / 60 * 100);
      var cierre = caso.cierre.opciones[detSt.cierreElegido];
      var debrief = detSt.elegidas.map(function (q, i) {
        return filaDebrief(q.p === 10 ? 'ok' : 'bad', '<strong>R' + (i + 1) + ':</strong> ' + esc(q.t) + '<br>' + esc(q.f));
      }).join('') + (cierre ? filaDebrief(cierre.ok ? 'ok' : 'bad', '<strong>Siguiente paso:</strong> ' + esc(cierre.f)) : '');
      var titulo = pct >= 85 ? 'Diagnóstico de detective' : (pct >= 65 ? 'Buen descubrimiento' : 'Te faltó escuchar más');
      var medalla = pct >= 85 ? 'manage_search' : (pct >= 65 ? 'search' : 'psychology_alt');
      return resultCard({
        icon: 'manage_search', serie: 'Detective del cliente', medalla: medalla, titulo: titulo, ok: pct >= 85,
        score: pct + '%', sub: 'calidad del diagnóstico · ' + caso.empresa,
        texto: pct >= 85 ? 'Preguntaste como un buen consultor: descubriste el dolor, el impacto y cerraste con un siguiente paso concreto. Así se empieza una venta serena.'
          : (pct >= 65 ? 'Vas bien: algunas preguntas acertaron, pero te faltó cubrir alguna dimensión. Revisa el mapa de descubrimiento y repite el caso.'
            : 'Varias de tus elecciones fueron trampas. Recuerda: primero entender, luego proponer y nunca cotizar sin alcance.'),
        debrief: debrief,
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-det-elegir">' + icon('apartment') + 'Elegir otro caso</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-det-caso" data-id="' + esc(caso.id) + '">' + icon('replay') + 'Repetir este caso</button>' +
          accionesVolver('')
      });
    }
    if (detSt.fase === 'cierre') {
      var opts = caso.cierre.opciones.map(function (o, i) {
        return '<button type="button" class="acad-dialog-opt" data-act="acad-det-cierre" data-idx="' + i + '">' +
          '<span class="n">' + String.fromCharCode(65 + i) + '</span><span>' + esc(o.t) + '</span></button>';
      }).join('');
      return topbar('Detective del cliente', 'manage_search', chip('5 de 5 preguntas', 'help', 'warn') + chip(detSt.puntos + ' pts', 'star')) +
        '<div class="acad-q-card" style="margin:auto;max-width:820px;width:100%">' +
          '<div class="acad-q-meta">' + chip(caso.empresa, 'business', 'info') + chip('Cierre del diagnóstico', 'flag', 'warn') + '</div>' +
          '<h3 class="acad-q-text">' + esc(caso.cierre.pregunta) + '</h3>' +
          '<div class="acad-dialog-opts">' + opts + '</div>' +
        '</div>';
    }
    // Jugando: fase jugar
    var dims = (d.dimensiones || []).map(function (dim) {
      var on = detSt.descubiertas.indexOf(dim.id) >= 0;
      return '<span class="acad-dim' + (on ? ' on' : '') + '">' + icon(on ? 'check_circle' : dim.icon) + esc(dim.label) + '</span>';
    }).join('');
    var deck = detSt.disponibles.map(function (q, i) {
      return '<button type="button" class="acad-det-q" data-act="acad-det-preg" data-pos="' + i + '"' + (detSt.actual ? ' disabled' : '') + '>' +
        icon('help_outline') + '<span>' + esc(q.t) + '</span></button>';
    }).join('');
    var centro;
    if (detSt.actual) {
      var q = detSt.actual;
      centro = '<div class="acad-q-card">' +
        '<div class="acad-q-meta">' + chip('Respuesta del cliente', 'chat', 'info') + chip(q.p === 10 ? '+10 puntos' : '0 puntos', q.p === 10 ? 'check_circle' : 'close', q.p === 10 ? 'ok' : 'warn') + '</div>' +
        '<p class="acad-det-reply">' + esc(q.r) + '</p>' +
        '<div class="acad-feedback ' + (q.p === 10 ? 'ok' : 'bad') + '">' + icon(q.p === 10 ? 'check_circle' : 'lightbulb') + ' <strong>Coach:</strong> ' + esc(q.f) + '</div>' +
        '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-det-next">' +
          (detSt.elegidas.length >= 5 ? 'Definir siguiente paso' : 'Siguiente pregunta') + ' ' + icon('arrow_forward') + '</button></div>' +
      '</div>';
    } else {
      centro = '<div class="acad-q-card">' +
        '<div class="acad-q-meta">' + chip((5 - detSt.elegidas.length) + ' preguntas restantes', 'help', 'info') + chip(detSt.puntos + ' pts', 'star', 'warn') + '</div>' +
        '<h3 class="acad-q-text">¿Cuál es tu próxima pregunta?</h3>' +
        '<p class="xs muted" style="line-height:1.65;margin:0">Las buenas preguntas descubren una dimensión del diagnóstico (dolor, impacto, decisor, urgencia, presupuesto, alcance). Las trampas te hacen perder puntos y credibilidad.</p>' +
      '</div>';
    }
    var elegidas = detSt.elegidas.map(function (q, i) {
      return '<div class="acad-det-picked ' + (q.p === 10 ? 'ok' : 'bad') + '">' + icon(q.p === 10 ? 'check_circle' : 'cancel') + '<span>' + (i + 1) + '. ' + esc(q.t) + '</span></div>';
    }).join('') || '<div class="xs muted">Aún no has hecho preguntas.</div>';
    return topbar('Detective del cliente', 'manage_search', chip(caso.empresa, 'business', 'info') + chip((5 - detSt.elegidas.length) + ' por hacer', 'help', 'warn') + chip(detSt.puntos + ' pts', 'star')) +
      '<div class="acad-det-case"><div><span class="acad-eyebrow">' + icon(caso.icon || 'business') + esc(caso.titulo) + '</span>' +
        '<div class="acad-client-top" style="margin-top:6px"><span class="acad-avatar">' + icon(caso.icon || 'business') + '</span><div><b>' + esc(caso.contacto) + '</b><span>' + esc(caso.cargo) + ' · ' + esc(caso.empresa) + '</span></div></div>' +
        '<p class="acad-client-ctx" style="margin:8px 0 0">' + esc(caso.contexto) + '</p>' +
        '<p class="acad-client-ctx" style="margin:6px 0 0;color:var(--on-surface)"><em>' + esc(caso.dolor) + '</em></p></div></div>' +
      '<div class="acad-det-layout">' +
        '<div class="acad-det-deck"><h4 class="acad-jx-subtitle">' + icon('quiz') + 'Preguntas disponibles</h4>' + deck + '</div>' +
        '<div class="acad-det-side">' + centro +
          '<div class="acad-side-card"><h5>' + icon('map') + 'Mapa de descubrimiento</h5><div class="acad-dims">' + dims + '</div></div>' +
          '<div class="acad-side-card"><h5>' + icon('history') + 'Tus preguntas</h5>' + elegidas + '</div>' +
        '</div>' +
      '</div>';
  }
  function pintarDet() { if (!detSt) detInit(); render(detHtml(), J.detective.meta.color); }

  App.on('acad-det-caso', function (el) {
    detAbrirCaso(el.getAttribute('data-id'));
    pintarDet();
    return undefined;
  });
  App.on('acad-det-preg', function (el) {
    if (!detSt || detSt.fase !== 'jugar' || detSt.actual) return undefined;
    var pos = parseInt(el.getAttribute('data-pos'), 10);
    var q = detSt.disponibles[pos];
    if (!q) return undefined;
    detSt.disponibles.splice(pos, 1);
    detSt.elegidas.push(q);
    detSt.actual = q;
    detSt.puntos += Number(q.p) || 0;
    if (q.dim && q.p === 10 && detSt.descubiertas.indexOf(q.dim) < 0) detSt.descubiertas.push(q.dim);
    pintarDet();
    return undefined;
  });
  App.on('acad-det-next', function () {
    if (!detSt || detSt.fase !== 'jugar' || !detSt.actual) return undefined;
    detSt.actual = null;
    if (detSt.elegidas.length >= 5) detSt.fase = 'cierre';
    pintarDet();
    return undefined;
  });
  App.on('acad-det-cierre', function (el) {
    if (!detSt || detSt.fase !== 'cierre' || detSt.cierreElegido !== null || detSt.finalizado) return undefined;
    var caso = detCaso(detSt.casoId);
    var idx = parseInt(el.getAttribute('data-idx'), 10);
    if (!caso || isNaN(idx) || !caso.cierre.opciones[idx]) return undefined;
    detSt.cierreElegido = idx;
    if (caso.cierre.opciones[idx].ok) detSt.puntos += 10;
    detSt.fase = 'resultado';
    detSt.finalizado = true;
    if (!detSt.guardado) {
      detSt.guardado = true;
      var pct = Math.round(detSt.puntos / 60 * 100);
      guardar('detective', pct);
      if (pct >= 85) C.lanzarConfeti();
    }
    pintarDet();
    return undefined;
  });
  App.on('acad-det-elegir', function () {
    detInit();
    pintarDet();
    return undefined;
  });

  J.detective = {
    meta: { id: 'detective', titulo: 'Detective del cliente', icon: 'manage_search', color: '#5DE6FF',
      claim: '5 preguntas para descubrir el dolor real y elegir el siguiente paso.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '6 casos', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' intento' : ' intentos'), 'replay') : '');
    },
    abrir: detInit,
    iniciar: pintarDet,
    actualizar: pintarDet,
    detener: function () { detSt = null; }
  };

  /* ================================================================ */
  /* 2 · Match Fundaserinco                                            */
  /* ================================================================ */
  var matSt = null;
  var matTimer = null;

  function matInit() {
    matSt = { fase: 'elegir', tableroId: '', cartas: [], abiertas: [], encontradas: [], movimientos: 0,
      inicio: 0, fin: 0, lock: false, finalizado: false, guardado: false };
  }
  function matTablero(id) {
    var list = (D().match && D().match.tableros) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return null;
  }
  function matPuntaje() {
    var deck = matTablero(matSt.tableroId);
    if (!deck) return 0;
    var parejas = deck.parejas.length;
    var segundos = Math.max(0, Math.round(((matSt.fin || Date.now()) - matSt.inicio) / 1000));
    return clamp(100 - Math.max(0, matSt.movimientos - parejas) * 5 - Math.floor(segundos / 12), 0, 100);
  }
  function matIniciar(id) {
    var deck = matTablero(id);
    if (!deck) return;
    var cartas = [];
    deck.parejas.forEach(function (p, pid) {
      cartas.push({ pid: pid, texto: p.a });
      cartas.push({ pid: pid, texto: p.b });
    });
    if (matTimer) { clearTimeout(matTimer); matTimer = null; }
    matSt = { fase: 'jugar', tableroId: id, cartas: mezclar(cartas), abiertas: [], encontradas: [], movimientos: 0,
      inicio: Date.now(), fin: 0, lock: false, finalizado: false, guardado: false };
  }
  function matHtml() {
    var d = D().match || { tableros: [] };
    var pr = prog('match');
    if (matSt.fase === 'elegir') {
      var cards = (d.tableros || []).map(function (t) {
        return '<button type="button" class="acad-sector" data-act="acad-mat-deck" data-id="' + esc(t.id) + '">' +
          '<span class="acad-sector-ico">' + icon(t.icon || 'style') + '</span>' +
          '<b>' + esc(t.titulo) + '</b><span class="emp">' + esc(t.desc || '') + '</span>' +
          chip(t.parejas.length + ' parejas · ' + (t.parejas.length * 2) + ' cartas', 'style', 'info') +
        '</button>';
      }).join('');
      return topbar('Match Fundaserinco', 'style', chip('Mejor: ' + (pr.mejor || 0) + '%', 'emoji_events', pr.mejor ? 'info' : '')) +
        '<div class="acad-jx-head"><span class="acad-eyebrow">' + icon('style') + 'Match Fundaserinco</span>' +
        '<h3 class="acad-jx-title">Memoriza parejas del portafolio</h3>' +
        '<p class="acad-jx-sub">Voltea dos cartas y empareja cada concepto con su significado: líneas y evidencias, siglas técnicas o sectores y su prioridad. Mientras menos movimientos y menos tiempo, mejor puntaje.</p></div>' +
        '<div class="acad-sectors">' + cards + '</div>';
    }
    var deck = matTablero(matSt.tableroId);
    if (!deck) { matInit(); return matHtml(); }
    if (matSt.finalizado) {
      var pct = matPuntaje();
      var seg = Math.max(1, Math.round((matSt.fin - matSt.inicio) / 1000));
      var debrief = filaDebrief('ok', '<strong>Parejas encontradas:</strong> ' + deck.parejas.length + ' de ' + deck.parejas.length) +
        filaDebrief(pct >= 85 ? 'ok' : 'mid', '<strong>Movimientos:</strong> ' + matSt.movimientos + ' (mínimo posible: ' + deck.parejas.length + ')') +
        filaDebrief('mid', '<strong>Tiempo:</strong> ' + seg + ' s');
      return resultCard({
        icon: 'style', serie: 'Match Fundaserinco', medalla: pct >= 85 ? 'emoji_events' : 'style', titulo: pct >= 85 ? 'Memoria de portafolio' : 'Tablero completado', ok: pct >= 85,
        score: pct + '%', sub: 'agilidad y memoria · ' + deck.titulo,
        texto: 'Relacionaste evidencias, siglas y sectores clave. Este juego entrena la memoria con la que responderás en una reunión sin titubear.',
        debrief: debrief,
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-mat-elegir">' + icon('style') + 'Elegir otro tablero</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-mat-deck" data-id="' + esc(deck.id) + '">' + icon('replay') + 'Repetir tablero</button>' +
          accionesVolver('')
      });
    }
    var tarjetas = matSt.cartas.map(function (c, i) {
      var encontrada = matSt.encontradas.indexOf(c.pid) >= 0;
      var abierta = matSt.abiertas.indexOf(i) >= 0;
      var visible = encontrada || abierta;
      var cls = 'acad-mat-card' + (encontrada ? ' matched' : '') + (abierta ? ' open' : '');
      return '<button type="button" class="' + cls + '" data-act="acad-mat-card" data-pos="' + i + '"' +
        (visible ? ' disabled' : '') + ' aria-label="' + (visible ? esc(c.texto) : 'Carta oculta') + '">' +
        (visible ? '<span>' + esc(c.texto) + '</span>' : icon('question_mark')) + '</button>';
    }).join('');
    return topbar('Match Fundaserinco', 'style', chip(deck.titulo, 'style', 'info') + chip('Movimientos: ' + matSt.movimientos, 'swap_horiz') + chip(matSt.encontradas.length + '/' + deck.parejas.length + ' parejas', 'task_alt', 'warn')) +
      '<div class="acad-jx-head" style="margin-bottom:10px"><h3 class="acad-jx-title" style="font-size:17px">' + esc(deck.titulo) + '</h3>' +
        '<p class="acad-jx-sub">' + esc(deck.desc || '') + '</p></div>' +
      '<div class="acad-mat-grid" aria-label="Tablero de memoria">' + tarjetas + '</div>';
  }
  function pintarMat() { if (!matSt) matInit(); render(matHtml(), J.match.meta.color); }

  App.on('acad-mat-deck', function (el) {
    var id = el.getAttribute('data-id');
    matIniciar(id);
    pintarMat();
    return undefined;
  });
  App.on('acad-mat-elegir', function () {
    matInit();
    pintarMat();
    return undefined;
  });
  App.on('acad-mat-card', function (el) {
    if (!matSt || matSt.fase !== 'jugar' || matSt.lock || matSt.finalizado) return undefined;
    var pos = parseInt(el.getAttribute('data-pos'), 10);
    if (isNaN(pos) || !matSt.cartas[pos]) return undefined;
    var carta = matSt.cartas[pos];
    if (matSt.encontradas.indexOf(carta.pid) >= 0 || matSt.abiertas.indexOf(pos) >= 0) return undefined;
    matSt.abiertas.push(pos);
    if (matSt.abiertas.length < 2) { pintarMat(); return undefined; }
    matSt.movimientos += 1;
    var a = matSt.cartas[matSt.abiertas[0]];
    var b = matSt.cartas[matSt.abiertas[1]];
    var deck = matTablero(matSt.tableroId);
    if (a.pid === b.pid) {
      if (matSt.encontradas.indexOf(a.pid) < 0) matSt.encontradas.push(a.pid);
      matSt.abiertas = [];
      if (deck && matSt.encontradas.length >= deck.parejas.length) {
        matSt.fin = Date.now();
        matSt.finalizado = true;
        if (!matSt.guardado) {
          matSt.guardado = true;
          var pct = matPuntaje();
          guardar('match', pct);
          if (pct >= 85) C.lanzarConfeti();
        }
      }
      pintarMat();
      return undefined;
    }
    matSt.lock = true;
    pintarMat();
    if (matTimer) clearTimeout(matTimer);
    matTimer = setTimeout(function () {
      matTimer = null;
      if (!matSt || matSt.fase !== 'jugar' || matSt.finalizado) return;
      matSt.abiertas = [];
      matSt.lock = false;
      pintarMat();
    }, 950);
    return undefined;
  });

  J.match = {
    meta: { id: 'match', titulo: 'Match Fundaserinco', icon: 'style', color: '#A78BFA',
      claim: 'Memoriza parejas: líneas y evidencias, siglas o sectores.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '3 tableros', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' intento' : ' intentos'), 'replay') : '');
    },
    abrir: matInit,
    iniciar: function () { if (matSt && matSt.fase !== 'jugar') matInit(); pintarMat(); },
    actualizar: pintarMat,
    detener: function () { if (matTimer) { clearTimeout(matTimer); matTimer = null; } matSt = null; }
  };

  /* ================================================================ */
  /* 3 · Cazador de objeciones                                         */
  /* ================================================================ */
  var objSt = null;
  var objTimer = null;

  function objInit() {
    if (objTimer) { clearInterval(objTimer); objTimer = null; }
    var d = D().objeciones || { items: [], segundos: 100 };
    var items = mezclar((d.items || []).map(function (it) {
      return { frase: it.frase, op: mezclar((it.op || []).slice()) };
    }));
    objSt = { items: items, idx: 0, seleccionada: null, confirmada: false, acumulado: 0, respuestas: [],
      tiempo: Number(d.segundos) || 100, inicio: 0, finalizado: false, guardado: false };
  }
  function objTiempoRestante() {
    if (!objSt) return 0;
    if (objSt.finalizado) return 0;
    return Math.max(0, objSt.tiempo - Math.floor((Date.now() - objSt.inicio) / 1000));
  }
  function objFmt(seg) {
    var s = Math.max(0, Math.round(seg));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function objIniciarTimer() {
    if (objTimer) { clearInterval(objTimer); objTimer = null; }
    if (!objSt || objSt.finalizado) return;
    objSt.inicio = Date.now();
    objTimer = setInterval(function () {
      if (!objSt || objSt.finalizado) { if (objTimer) { clearInterval(objTimer); objTimer = null; } return; }
      var restante = objTiempoRestante();
      var el = document.querySelector('.acad-timer-obj');
      if (el) el.textContent = objFmt(restante);
      if (restante <= 0) objFinalizar();
    }, 500);
  }
  function objFinalizar() {
    if (!objSt || objSt.finalizado) return;
    objSt.finalizado = true;
    if (objTimer) { clearInterval(objTimer); objTimer = null; }
    if (!objSt.guardado) {
      objSt.guardado = true;
      var pct = Math.round(objSt.acumulado / (10 * objSt.items.length) * 100);
      guardar('objeciones', pct);
      if (pct >= 80) C.lanzarConfeti();
    }
    pintarObj();
  }
  function objHtml() {
    if (!objSt) objInit();
    var total = objSt.items.length;
    if (objSt.finalizado) {
      var pct = Math.round(objSt.acumulado / (10 * total) * 100);
      var debrief = objSt.respuestas.map(function (r, i) {
        var cls = r.p === 10 ? 'ok' : (r.p >= 6 ? 'mid' : 'bad');
        return filaDebrief(cls, '<strong>' + esc(r.frase) + '</strong><br>' + esc(r.f));
      }).join('') || filaDebrief('bad', 'El tiempo terminó antes de responder. Repite la ronda: la velocidad se entrena.');
      if (objSt.respuestas.length < total) debrief += filaDebrief('mid', '<strong>Sin responder por tiempo:</strong> ' + (total - objSt.respuestas.length) + ' objeciones.');
      return resultCard({
        icon: 'bolt', serie: 'Cazador de objeciones', medalla: pct >= 80 ? 'bolt' : 'timer', titulo: pct >= 80 ? 'Cazador experto' : (pct >= 60 ? 'Buen reflejo' : 'A entrenar el reflejo'), ok: pct >= 80,
        score: pct + '%', sub: 'objeciones desarmadas · ' + objSt.respuestas.length + ' de ' + total + ' respondidas',
        texto: pct >= 80 ? 'Respondiste con calma y método antes de que se acabara el tiempo. Escuchar, validar, aclarar y cerrar con siguiente paso: esa es la secuencia.'
          : (pct >= 60 ? 'Vas bien, pero el tiempo te ganó en varias. Recuerda: nunca respondas “caro” con descuento ni desconfianza con más promesas.' : 'El apuro te llevó a respuestas débiles. Repasa la guía de objeciones y vuelve a intentarlo; cada explicación te dice por qué.'),
        debrief: debrief,
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-obj-restart">' + icon('replay') + 'Jugar otra vez</button>' + accionesVolver('')
      });
    }
    var it = objSt.items[objSt.idx];
    var restante = objTiempoRestante();
    var opts = it.op.map(function (o, i) {
      var cls = 'acad-dialog-opt';
      if (objSt.confirmada) {
        if (i === objSt.seleccionada) cls += (o.p === 10 ? ' ok' : (o.p >= 6 ? ' sel' : ' bad'));
        else if (o.p === 10) cls += ' ok';
        else cls += ' muted';
      } else if (objSt.seleccionada === i) cls += ' sel';
      return '<button type="button" class="' + cls + '" data-act="acad-obj-opt" data-idx="' + i + '"' + (objSt.confirmada ? ' disabled' : '') + '>' +
        '<span class="n">' + String.fromCharCode(65 + i) + '</span><span>' + esc(o.t) + '</span></button>';
    }).join('');
    var feedback = '';
    if (objSt.confirmada) {
      var elegida = it.op[objSt.seleccionada];
      var mejor = it.op.filter(function (o) { return o.p === 10; })[0];
      feedback = '<div class="acad-feedback ' + (elegida.p === 10 ? 'ok' : 'bad') + '">' + icon(elegida.p === 10 ? 'check_circle' : (elegida.p >= 6 ? 'info' : 'cancel')) +
        ' <strong>' + (elegida.p === 10 ? 'Respuesta consultiva.' : (elegida.p >= 6 ? 'Aceptable, se puede mejorar.' : 'Respuesta débil.')) + '</strong> ' + esc(elegida.f) +
        (elegida.p < 10 && mejor ? ' <br><strong>Mejor respuesta:</strong> «' + esc(mejor.t) + '». ' + esc(mejor.f) : '') + '</div>';
    }
    var acciones = objSt.confirmada
      ? '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-obj-next">' + (objSt.idx === total - 1 ? 'Ver resultado' : 'Siguiente objeción') + ' ' + icon('arrow_forward') + '</button></div>'
      : '';
    return topbar('Cazador de objeciones', 'bolt',
        '<span class="acad-chip warn"><span class="ms" aria-hidden="true">timer</span><span class="acad-timer-obj">' + objFmt(restante) + '</span></span>' +
        chip((objSt.idx + 1) + ' / ' + total, 'help', 'info') + chip(objSt.acumulado + ' pts', 'star')) +
      '<div class="acad-obj-wrap">' +
        '<div class="acad-dialog-q" style="border-color:rgba(255,182,72,.35)">' +
          '<div class="quien">' + icon('record_voice_over') + 'Cliente · objeción en contrarreloj</div>' +
          '<p>' + esc(it.frase) + '</p>' +
        '</div>' +
        '<div class="acad-dialog-opts">' + opts + '</div>' + feedback + acciones +
      '</div>';
  }
  function pintarObj() { if (!objSt) objInit(); render(objHtml(), J.objeciones.meta.color); }

  App.on('acad-obj-opt', function (el) {
    if (!objSt || objSt.confirmada || objSt.finalizado) return undefined;
    var idx = parseInt(el.getAttribute('data-idx'), 10);
    var it = objSt.items[objSt.idx];
    if (isNaN(idx) || !it || !it.op[idx]) return undefined;
    objSt.seleccionada = idx;
    objSt.confirmada = true;
    var o = it.op[idx];
    objSt.acumulado += Number(o.p) || 0;
    objSt.respuestas.push({ frase: it.frase, p: o.p, f: o.f });
    pintarObj();
    return undefined;
  });
  App.on('acad-obj-next', function () {
    if (!objSt || !objSt.confirmada || objSt.finalizado) return undefined;
    if (objSt.idx < objSt.items.length - 1) {
      objSt.idx += 1; objSt.seleccionada = null; objSt.confirmada = false;
      pintarObj();
    } else objFinalizar();
    return undefined;
  });
  App.on('acad-obj-restart', function () {
    objInit();
    pintarObj();
    objIniciarTimer();
    return undefined;
  });

  J.objeciones = {
    meta: { id: 'objeciones', titulo: 'Cazador de objeciones', icon: 'bolt', color: '#FFB648',
      claim: 'Contrarreloj: desarma 16 objeciones reales antes de que se acabe el tiempo.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '16 objeciones', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' intento' : ' intentos'), 'replay') : '');
    },
    abrir: objInit,
    iniciar: function () { if (!objSt) objInit(); pintarObj(); if (!objSt.finalizado) objIniciarTimer(); },
    actualizar: pintarObj,
    detener: function () { if (objTimer) { clearInterval(objTimer); objTimer = null; } objSt = null; }
  };

  /* ================================================================ */
  /* 4 · ¿Lo prometo o no?                                             */
  /* ================================================================ */
  var proSt = null;

  function proInit() {
    var d = D().prometo || { items: [] };
    proSt = { items: mezclar((d.items || []).slice()).slice(0, 12), idx: 0, seleccionada: null, confirmada: false,
      aciertos: 0, respuestas: [], finalizado: false, guardado: false };
  }
  function proFinalizar() {
    if (!proSt || proSt.finalizado) return;
    proSt.finalizado = true;
    if (!proSt.guardado) {
      proSt.guardado = true;
      var pct = Math.round(proSt.aciertos / Math.max(1, proSt.items.length) * 100);
      guardar('prometo', pct);
      if (pct >= 80) C.lanzarConfeti();
    }
    pintarPro();
  }
  function proHtml() {
    if (!proSt) proInit();
    if (proSt.finalizado) {
      var pct = Math.round(proSt.aciertos / Math.max(1, proSt.items.length) * 100);
      var debrief = proSt.respuestas.map(function (r) {
        return filaDebrief(r.ok ? 'ok' : 'bad', '<strong>' + esc(r.t) + '</strong><br>' + esc(r.exp) +
          (r.ok ? '' : ' <em>Respuesta correcta: ' + (r.correcto ? 'Sí se puede prometer.' : 'No se puede prometer.') + '</em>'));
      }).join('');
      return resultCard({
        icon: 'gavel', serie: '¿Lo prometo o no?', medalla: pct >= 80 ? 'verified_user' : 'gavel', titulo: pct >= 80 ? 'Promesas bajo control' : (pct >= 60 ? 'Casi lo dominas' : 'Cuidado con lo que prometes'), ok: pct >= 80,
        score: pct + '%', sub: 'afirmaciones verificables · ' + proSt.aciertos + ' de ' + proSt.items.length + ' correctas',
        texto: pct >= 80 ? 'Distingues lo que se puede prometer de lo que expone a la fundación. Esa honestidad es lo que hace creíble el discurso de “verificable y auditable”.'
          : (pct >= 60 ? 'Vas bien, pero algunas promesas riesgosas se te colaron. Revisa las explicaciones y vuelve a intentarlo.' : 'Varias frases eran imposibles de cumplir o ilegales de prometer. Recuerda: nunca prometas riesgo cero, certificaciones que no emitimos ni resultados que no controlamos.'),
        debrief: debrief,
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-pro-restart">' + icon('replay') + 'Jugar otra ronda</button>' + accionesVolver('')
      });
    }
    var it = proSt.items[proSt.idx];
    var feedback = '';
    if (proSt.confirmada) {
      var r = proSt.respuestas[proSt.respuestas.length - 1];
      feedback = '<div class="acad-feedback ' + (r.ok ? 'ok' : 'bad') + '">' + icon(r.ok ? 'check_circle' : 'cancel') +
        ' <strong>' + (r.ok ? '¡Correcto!' : 'Incorrecto.') + '</strong> ' + esc(it.exp) +
        (r.ok ? '' : ' La respuesta correcta era: <strong>' + (it.ok ? 'Sí se puede prometer' : 'No se puede prometer') + '</strong>.') + '</div>';
    }
    var acciones = proSt.confirmada
      ? '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-pro-next">' + (proSt.idx === proSt.items.length - 1 ? 'Ver resultado' : 'Siguiente afirmación') + ' ' + icon('arrow_forward') + '</button></div>' : '';
    return topbar('¿Lo prometo o no?', 'gavel', chip((proSt.idx + 1) + ' / ' + proSt.items.length, 'help', 'info') + chip(proSt.aciertos + ' aciertos', 'task_alt', 'warn')) +
      '<div class="acad-obj-wrap" style="max-width:860px">' +
        '<div class="acad-q-card">' +
          '<div class="acad-q-meta">' + chip('Afirmación para el cliente', 'campaign', 'info') + '</div>' +
          '<h3 class="acad-q-text">' + esc(it.t) + '</h3>' +
          '<div class="acad-pro-btns">' +
            '<button type="button" class="acad-pro-btn si" data-act="acad-pro-opt" data-val="1"' + (proSt.confirmada ? ' disabled' : '') + '>' + icon('thumb_up') + 'Sí se puede prometer</button>' +
            '<button type="button" class="acad-pro-btn no" data-act="acad-pro-opt" data-val="0"' + (proSt.confirmada ? ' disabled' : '') + '>' + icon('thumb_down') + 'No se puede prometer</button>' +
          '</div>' +
          (proSt.confirmada ? '<div style="margin-top:14px;display:flex;flex-direction:column;gap:10px">' + feedback + acciones + '</div>' : '') +
        '</div>' +
        '<div class="acad-side-card" style="margin-top:12px"><h5>' + icon('lightbulb') + 'Criterio</h5>' +
          '<div class="acad-clave">' + icon('verified') + '<span>Se puede prometer lo que es <strong>verificable con evidencia</strong>: pruebas, actas, normas, entregables.</span></div>' +
          '<div class="acad-clave">' + icon('block') + '<span>No se puede prometer <strong>riesgo cero</strong>, certificaciones que no emitimos, plazos no validados ni resultados que no controlamos.</span></div></div>' +
      '</div>';
  }
  function pintarPro() { if (!proSt) proInit(); render(proHtml(), J.prometo.meta.color); }

  App.on('acad-pro-opt', function (el) {
    if (!proSt || proSt.confirmada || proSt.finalizado) return undefined;
    var it = proSt.items[proSt.idx];
    if (!it) return undefined;
    var elegido = el.getAttribute('data-val') === '1';
    var ok = elegido === Boolean(it.ok);
    proSt.seleccionada = elegido;
    proSt.confirmada = true;
    if (ok) proSt.aciertos += 1;
    proSt.respuestas.push({ t: it.t, ok: ok, exp: it.exp, correcto: Boolean(it.ok), elegido: elegido });
    pintarPro();
    return undefined;
  });
  App.on('acad-pro-next', function () {
    if (!proSt || !proSt.confirmada || proSt.finalizado) return undefined;
    if (proSt.idx < proSt.items.length - 1) {
      proSt.idx += 1; proSt.seleccionada = null; proSt.confirmada = false;
      pintarPro();
    } else proFinalizar();
    return undefined;
  });
  App.on('acad-pro-restart', function () {
    proInit();
    pintarPro();
    return undefined;
  });

  J.prometo = {
    meta: { id: 'prometo', titulo: '¿Lo prometo o no?', icon: 'gavel', color: '#56E5A9',
      claim: 'Distingue lo verificable de la promesa riesgosa antes de abrir la boca.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '12 afirmaciones', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' intento' : ' intentos'), 'replay') : '');
    },
    abrir: proInit,
    iniciar: pintarPro,
    actualizar: pintarPro,
    detener: function () { proSt = null; }
  };

  /* ================================================================ */
  /* 5 · Arma la propuesta                                             */
  /* ================================================================ */
  var prpSt = null;

  function prpInit() {
    prpSt = { fase: 'elegir', escId: '', pool: [], seleccionadas: [], errores: 0, descartes: [], errorMsg: '',
      inicio: 0, fin: 0, finalizado: false, guardado: false };
  }
  function prpEsc(id) {
    var list = (D().propuesta && D().propuesta.escenarios) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return null;
  }
  function prpComenzar(id) {
    var e = prpEsc(id);
    if (!e) return;
    var pool = [];
    (e.correctas || []).forEach(function (t, i) { pool.push({ id: 'c' + i, t: t, ok: true, estado: 'disponible' }); });
    (e.distractores || []).forEach(function (d, i) { pool.push({ id: 'd' + i, t: d.t, ok: false, f: d.f, estado: 'disponible' }); });
    prpSt = { fase: 'jugar', escId: id, pool: mezclar(pool), seleccionadas: [], errores: 0, descartes: [], errorMsg: '',
      inicio: Date.now(), fin: 0, finalizado: false, guardado: false };
  }
  function prpFinalizar() {
    if (!prpSt || prpSt.finalizado) return;
    prpSt.finalizado = true;
    prpSt.fin = Date.now();
    if (!prpSt.guardado) {
      prpSt.guardado = true;
      var pct = Math.max(0, 100 - prpSt.errores * 12);
      guardar('propuesta', pct);
      if (pct >= 85) C.lanzarConfeti();
    }
    pintarPrp();
  }
  function prpHtml() {
    var data = D().propuesta || { escenarios: [] };
    var pr = prog('propuesta');
    if (prpSt.fase === 'elegir') {
      var cards = (data.escenarios || []).map(function (e) {
        return '<button type="button" class="acad-sector" data-act="acad-prp-start" data-id="' + esc(e.id) + '">' +
          '<span class="acad-sector-ico">' + icon(e.icon || 'dashboard_customize') + '</span>' +
          '<b>' + esc(e.titulo) + '</b><span class="emp">' + esc(e.empresa) + '</span>' +
          '<span class="emp" style="line-height:1.5">' + esc(e.contexto) + '</span>' +
          chip('8 piezas correctas · 4 trampas', 'extension', 'info') + '</button>';
      }).join('');
      return topbar('Arma la propuesta', 'dashboard_customize', chip('Mejor: ' + (pr.mejor || 0) + '%', 'emoji_events', pr.mejor ? 'info' : '')) +
        '<div class="acad-jx-head"><span class="acad-eyebrow">' + icon('dashboard_customize') + 'Arma la propuesta</span>' +
        '<h3 class="acad-jx-title">Selecciona las piezas que sí van en la propuesta</h3>' +
        '<p class="acad-jx-sub">Cada escenario trae piezas correctas y distractores que nunca deberían ir: información confidencial, promesas imposibles, certificaciones que no emitimos o alcances abiertos. Haz clic solo en las correctas; cada distractor resta puntos.</p></div>' +
        '<div class="acad-sectors">' + cards + '</div>';
    }
    var escenario = prpEsc(prpSt.escId);
    if (!escenario) { prpInit(); return prpHtml(); }
    if (prpSt.finalizado) {
      var pct = Math.max(0, 100 - prpSt.errores * 12);
      var debrief = prpSt.descartes.length
        ? prpSt.descartes.map(function (f) { return filaDebrief('bad', '<strong>Distractor:</strong> ' + esc(f)); }).join('')
        : filaDebrief('ok', 'Sin distractores: tu propuesta solo incluye piezas verificables y necesarias.');
      debrief += filaDebrief(pct >= 85 ? 'ok' : 'mid', '<strong>Piezas incluidas:</strong> ' + prpSt.seleccionadas.length + ' de ' + escenario.correctas.length + ' · <strong>Errores:</strong> ' + prpSt.errores);
      return resultCard({
        icon: 'dashboard_customize', serie: 'Arma la propuesta', medalla: pct >= 85 ? 'verified' : 'dashboard_customize', titulo: pct >= 85 ? 'Propuesta bien armada' : (pct >= 60 ? 'Buena estructura' : 'Revisa qué nunca debe ir'), ok: pct >= 85,
        score: pct + '%', sub: 'documento comercial · ' + escenario.titulo,
        texto: pct >= 85 ? 'Armaste una propuesta completa, con alcance, exclusiones, pruebas, garantías e inversión, y descartaste lo que expone a la fundación. Así se presenta una propuesta que cierra con confianza.'
          : (pct >= 60 ? 'La estructura va bien, pero algunos distractores se colaron. Revisa el alcance y lo confidencial antes de enviar una propuesta.' : 'Varios distractores eran graves (promesas imposibles o información confidencial). Repasa la plantilla de propuesta y repite el escenario.'),
        debrief: debrief,
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-prp-elegir">' + icon('dashboard_customize') + 'Elegir otro escenario</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-prp-start" data-id="' + esc(escenario.id) + '">' + icon('replay') + 'Repetir escenario</button>' +
          accionesVolver('')
      });
    }
    var disponibles = prpSt.pool.filter(function (p) { return p.estado === 'disponible'; });
    var poolHtml = disponibles.map(function (p) {
      return '<button type="button" class="acad-prp-piece" data-act="acad-prp-pick" data-id="' + esc(p.id) + '">' +
        icon('add_circle_outline') + '<span>' + esc(p.t) + '</span></button>';
    }).join('') || '<div class="xs muted">No quedan piezas disponibles.</div>';
    var seleccionadas = prpSt.seleccionadas.map(function (t) {
      return '<div class="acad-prp-sel">' + icon('check_circle') + '<span>' + esc(t) + '</span></div>';
    }).join('') || '<div class="xs muted">Haz clic en las piezas correctas para armar tu propuesta.</div>';
    var feedback = prpSt.errorMsg
      ? '<div class="acad-feedback bad" style="margin-top:10px">' + icon('block') + ' <strong>¡Buen descarte!</strong> ' + esc(prpSt.errorMsg) + '</div>'
      : '';
    return topbar('Arma la propuesta', 'dashboard_customize', chip(escenario.titulo, 'dashboard_customize', 'info') +
        chip(prpSt.seleccionadas.length + '/' + escenario.correctas.length + ' piezas', 'extension', 'warn') +
        chip(prpSt.errores + ' errores', 'error')) +
      '<div class="acad-prp-ctx">' + esc(escenario.contexto) + '</div>' +
      '<div class="acad-prp-layout">' +
        '<div class="acad-prp-col"><h4 class="acad-jx-subtitle">' + icon('inventory_2') + 'Piezas disponibles</h4><div class="acad-prp-list">' + poolHtml + '</div>' + feedback + '</div>' +
        '<div class="acad-prp-col acad-prp-doc"><h4 class="acad-jx-subtitle">' + icon('description') + 'Tu propuesta para ' + esc(escenario.empresa) + '</h4><div class="acad-prp-selected">' + seleccionadas + '</div>' +
          '<div class="acad-progress" style="margin-top:12px"><i style="width:' + Math.round(prpSt.seleccionadas.length / escenario.correctas.length * 100) + '%"></i></div></div>' +
      '</div>';
  }
  function pintarPrp() { if (!prpSt) prpInit(); render(prpHtml(), J.propuesta.meta.color); }

  App.on('acad-prp-start', function (el) {
    prpComenzar(el.getAttribute('data-id'));
    pintarPrp();
    return undefined;
  });
  App.on('acad-prp-elegir', function () {
    prpInit();
    pintarPrp();
    return undefined;
  });
  App.on('acad-prp-pick', function (el) {
    if (!prpSt || prpSt.fase !== 'jugar' || prpSt.finalizado) return undefined;
    var id = el.getAttribute('data-id');
    var esc = prpEsc(prpSt.escId);
    var pieza = null;
    for (var i = 0; i < prpSt.pool.length; i += 1) if (prpSt.pool[i].id === id) pieza = prpSt.pool[i];
    if (!esc || !pieza || pieza.estado !== 'disponible') return undefined;
    if (pieza.ok) {
      pieza.estado = 'elegida';
      prpSt.seleccionadas.push(pieza.t);
      prpSt.errorMsg = '';
      if (prpSt.seleccionadas.length >= esc.correctas.length) {
        prpSt.fase = 'jugar';
        prpFinalizar();
        return undefined;
      }
      pintarPrp();
    } else {
      pieza.estado = 'descartada';
      prpSt.errores += 1;
      prpSt.errorMsg = pieza.f || 'Esa pieza no debe ir en una propuesta.';
      prpSt.descartes.push(pieza.t + ': ' + (pieza.f || 'No debe incluirse.'));
      pintarPrp();
    }
    return undefined;
  });

  J.propuesta = {
    meta: { id: 'propuesta', titulo: 'Arma la propuesta', icon: 'dashboard_customize', color: '#FFB598',
      claim: 'Selecciona las piezas correctas y descarta lo que nunca debe ir.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '3 escenarios', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' intento' : ' intentos'), 'replay') : '');
    },
    abrir: prpInit,
    iniciar: pintarPrp,
    actualizar: pintarPrp,
    detener: function () { prpSt = null; }
  };

  /* ================================================================ */
  /* 6 · Sala de crisis                                                */
  /* ================================================================ */
  var criSt = null;

  function criInit() {
    criSt = { fase: 'elegir', casoId: '', pasos: [], idx: 0, seleccionada: null, confirmada: false,
      acumulado: 0, respuestas: [], finalizado: false, guardado: false };
  }
  function criCaso(id) {
    var list = (D().crisis && D().crisis.casos) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return null;
  }
  function criComenzar(id) {
    var c = criCaso(id);
    if (!c) return;
    criSt = { fase: 'jugar', casoId: id, pasos: (c.pasos || []).map(function (p) { return { q: p.q, op: mezclar((p.op || []).slice()) }; }),
      idx: 0, seleccionada: null, confirmada: false, acumulado: 0, respuestas: [], finalizado: false, guardado: false };
  }
  function criFinalizar() {
    if (!criSt || criSt.finalizado) return;
    criSt.finalizado = true;
    if (!criSt.guardado) {
      criSt.guardado = true;
      var total = Math.max(1, criSt.pasos.length);
      var pct = Math.round(criSt.acumulado / (total * 10) * 100);
      guardar('crisis', pct);
      if (pct >= 85) C.lanzarConfeti();
    }
    pintarCri();
  }
  function criHtml() {
    var data = D().crisis || { casos: [] };
    var pr = prog('crisis');
    if (criSt.fase === 'elegir') {
      var cards = (data.casos || []).map(function (c) {
        return '<button type="button" class="acad-sector" data-act="acad-cri-start" data-id="' + esc(c.id) + '">' +
          '<span class="acad-sector-ico">' + icon(c.icon || 'emergency') + '</span>' +
          '<b>' + esc(c.titulo) + '</b><span class="emp">' + esc(c.empresa) + '</span>' +
          '<span class="emp" style="line-height:1.5">' + esc(c.contexto) + '</span>' +
          chip('4 decisiones de crisis', 'report', 'warn') + '</button>';
      }).join('');
      return topbar('Sala de crisis', 'emergency', chip('Mejor: ' + (pr.mejor || 0) + '%', 'emoji_events', pr.mejor ? 'info' : '')) +
        '<div class="acad-jx-head"><span class="acad-eyebrow">' + icon('emergency') + 'Sala de crisis</span>' +
        '<h3 class="acad-jx-title">Toma decisiones bajo presión</h3>' +
        '<p class="acad-jx-sub">Incidentes reales que pueden pasar un lunes a las 2 a.m.: un grabador caído, una exposición de datos, un cliente furioso o un alcance que “venía incluido”. Elige tu decisión en cada paso y lee el protocolo correcto.</p></div>' +
        '<div class="acad-sectors">' + cards + '</div>';
    }
    var caso = criCaso(criSt.casoId);
    if (!caso) { criInit(); return criHtml(); }
    if (criSt.finalizado) {
      var total = criSt.pasos.length;
      var pct = Math.round(criSt.acumulado / (total * 10) * 100);
      var rows = criSt.respuestas.map(function (r, i) {
        var cls = r.p === 10 ? 'ok' : (r.p >= 6 ? 'mid' : 'bad');
        return filaDebrief(cls, '<strong>Decisión ' + (i + 1) + ': ' + esc(r.q) + '</strong><br>' + esc(r.f) +
          (r.p < 10 && r.mejor ? '<br><em>Mejor decisión:</em> ' + esc(r.mejor) : ''));
      }).join('');
      var protocolo = (caso.protocolo || []).map(function (p) { return '<span class="acad-chip info">' + icon('check') + esc(p) + '</span>'; }).join('');
      return resultCard({
        icon: 'emergency', serie: 'Sala de crisis', medalla: pct >= 85 ? 'health_and_safety' : 'emergency', titulo: pct >= 85 ? 'Protocolo aplicado' : (pct >= 65 ? 'Buen manejo de la crisis' : 'La presión te ganó'), ok: pct >= 85,
        score: pct + '%', sub: 'manejo de incidentes · ' + caso.empresa,
        texto: pct >= 85 ? 'Actuaste con protocolo: escuchaste, documentaste, contuviste, comunicaste con hechos y cerraste con causa raíz. Eso es lo que protege al cliente y a la fundación.'
          : (pct >= 65 ? 'Manejaste lo principal, pero algunas decisiones te expusieron. Recuerda: no improvises, no ocultes y no prometas lo que no controlas.' : 'Varias decisiones fueron improvisadas o riesgosas. Revisa el protocolo y repite la crisis: en un incidente real no hay tiempo para aprender en el momento.'),
        debrief: rows + '<div class="acad-debrief-row ok">' + icon('checklist') + '<span><strong>Protocolo:</strong> ' + protocolo + '</span></div>',
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-cri-elegir">' + icon('emergency') + 'Elegir otra crisis</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-cri-start" data-id="' + esc(caso.id) + '">' + icon('replay') + 'Repetir esta crisis</button>' +
          accionesVolver('')
      });
    }
    var paso = criSt.pasos[criSt.idx];
    var pasosHtml = (caso.protocolo || []).map(function (p, i) {
      var cls = i < criSt.idx ? 'done' : (i === criSt.idx ? 'on' : '');
      return '<div class="acad-cri-step ' + cls + '">' + icon(i < criSt.idx ? 'check_circle' : (i === criSt.idx ? 'radio_button_checked' : 'radio_button_unchecked')) + '<span>' + esc(p) + '</span></div>';
    }).join('');
    var opts = paso.op.map(function (o, i) {
      var cls = 'acad-dialog-opt';
      if (criSt.confirmada) {
        if (i === criSt.seleccionada) cls += (o.p === 10 ? ' ok' : (o.p >= 6 ? ' sel' : ' bad'));
        else if (o.p === 10) cls += ' ok';
        else cls += ' muted';
      } else if (criSt.seleccionada === i) cls += ' sel';
      return '<button type="button" class="' + cls + '" data-act="acad-cri-opt" data-idx="' + i + '"' + (criSt.confirmada ? ' disabled' : '') + '>' +
        '<span class="n">' + String.fromCharCode(65 + i) + '</span><span>' + esc(o.t) + '</span></button>';
    }).join('');
    var feedback = '';
    if (criSt.confirmada) {
      var elegida = paso.op[criSt.seleccionada];
      var mejor = paso.op.filter(function (o) { return o.p === 10; })[0];
      feedback = '<div class="acad-feedback ' + (elegida.p === 10 ? 'ok' : 'bad') + '">' + icon(elegida.p === 10 ? 'check_circle' : (elegida.p >= 6 ? 'info' : 'cancel')) +
        ' <strong>' + (elegida.p === 10 ? 'Decisión correcta.' : (elegida.p >= 6 ? 'Aceptable, pero se puede mejorar.' : 'Decisión riesgosa.')) + '</strong> ' + esc(elegida.f) +
        (elegida.p < 10 && mejor ? ' <br><strong>Mejor decisión:</strong> «' + esc(mejor.t) + '». ' + esc(mejor.f) : '') + '</div>';
    }
    var acciones = criSt.confirmada
      ? '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-cri-next">' + (criSt.idx === criSt.pasos.length - 1 ? 'Cerrar la crisis' : 'Siguiente decisión') + ' ' + icon('arrow_forward') + '</button></div>'
      : '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-cri-confirm"' + (criSt.seleccionada === null ? ' disabled' : '') + '>' + icon('gavel') + 'Confirmar decisión</button></div>';
    return topbar('Sala de crisis', 'emergency', chip(caso.titulo, caso.icon || 'emergency', 'info') + chip('Decisión ' + (criSt.idx + 1) + ' de ' + criSt.pasos.length, 'help', 'warn')) +
      '<div class="acad-neg-layout">' +
        '<div class="acad-client-card">' +
          '<div class="acad-client-top"><span class="acad-avatar" style="color:#FF8A80;border-color:rgba(255,138,128,.4);background:rgba(255,138,128,.12)">' + icon(caso.icon || 'emergency') + '</span>' +
            '<div><b>' + esc(caso.empresa) + '</b><span>Sala de crisis · ' + esc(caso.titulo) + '</span></div></div>' +
          '<div class="acad-client-ctx">' + esc(caso.contexto) + '</div>' +
          '<div class="acad-cri-steps">' + pasosHtml + '</div>' +
        '</div>' +
        '<div class="acad-dialog">' +
          '<div class="acad-dialog-q" style="border-color:rgba(255,138,128,.35)"><div class="quien" style="color:#FFB4AB">' + icon('report') + '¿Qué haces?</div><p>' + esc(paso.q) + '</p></div>' +
          '<div class="acad-dialog-opts">' + opts + '</div>' + feedback + acciones +
        '</div>' +
      '</div>';
  }
  function pintarCri() { if (!criSt) criInit(); render(criHtml(), J.crisis.meta.color); }

  App.on('acad-cri-start', function (el) {
    criComenzar(el.getAttribute('data-id'));
    pintarCri();
    return undefined;
  });
  App.on('acad-cri-elegir', function () {
    criInit();
    pintarCri();
    return undefined;
  });
  App.on('acad-cri-opt', function (el) {
    if (!criSt || criSt.confirmada || criSt.finalizado) return undefined;
    var idx = parseInt(el.getAttribute('data-idx'), 10);
    if (isNaN(idx)) return undefined;
    criSt.seleccionada = idx;
    pintarCri();
    return undefined;
  });
  App.on('acad-cri-confirm', function () {
    if (!criSt || criSt.confirmada || criSt.seleccionada === null || criSt.finalizado) return undefined;
    var paso = criSt.pasos[criSt.idx];
    var elegida = paso.op[criSt.seleccionada];
    var mejor = paso.op.filter(function (o) { return o.p === 10; })[0];
    criSt.confirmada = true;
    criSt.acumulado += Number(elegida.p) || 0;
    criSt.respuestas.push({ q: paso.q, p: elegida.p, f: elegida.f, elegida: elegida.t, mejor: mejor ? mejor.t + ': ' + mejor.f : '' });
    pintarCri();
    return undefined;
  });
  App.on('acad-cri-next', function () {
    if (!criSt || !criSt.confirmada || criSt.finalizado) return undefined;
    if (criSt.idx < criSt.pasos.length - 1) {
      criSt.idx += 1; criSt.seleccionada = null; criSt.confirmada = false;
      pintarCri();
    } else criFinalizar();
    return undefined;
  });

  J.crisis = {
    meta: { id: 'crisis', titulo: 'Sala de crisis', icon: 'emergency', color: '#FF8A80',
      claim: 'Decisiones bajo presión: grabador caído, datos expuestos, cliente furioso.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '4 crisis', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' intento' : ' intentos'), 'replay') : '');
    },
    abrir: criInit,
    iniciar: pintarCri,
    actualizar: pintarCri,
    detener: function () { criSt = null; }
  };

  /* ================================================================ */
  /* 7 · Cliente en el chat (IA + guion local)                         */
  /* ================================================================ */
  var chatSt = null;
  var chatToken = 0;
  var CHAT_TEMAS = [
    { id: 'dolor', label: 'Dolor', k: ['problema', 'dolor', 'incidente', 'pasa', 'preocupa', 'necesita', 'necesidad', 'queja'] },
    { id: 'impacto', label: 'Impacto', k: ['cuesta', 'perdida', 'impacto', 'millones', 'dinero', 'riesgo', 'reputacion'] },
    { id: 'alcance', label: 'Alcance', k: ['cuantas', 'cuantos', 'donde', 'zonas', 'camaras', 'puntos', 'sedes', 'puertas', 'equipos', 'productos'] },
    { id: 'decisor', label: 'Decisor', k: ['quien decide', 'quien aprueba', 'decide', 'aprueba', 'participa', 'comite', 'gerente'] },
    { id: 'urgencia', label: 'Urgencia', k: ['cuando', 'fecha', 'urgencia', 'plazo', 'auditoria', 'acreditacion', 'temporada'] },
    { id: 'presupuesto', label: 'Presupuesto', k: ['presupuesto', 'inversion', 'rango', 'monto', 'plata', 'cuanto tienen', 'cuanto pueden'] }
  ];

  function chatEvalInit() {
    return { preguntas: 0, temas: [], descubrimiento: 0, empatia: 0, siguientePaso: false, riesgo: false, precio: false };
  }
  function chatInit() {
    chatSt = { fase: 'elegir', escId: '', mensajes: [], turnos: 0, esperando: false, finalizado: false,
      guardado: false, eval: chatEvalInit(), usarIA: true, avisoIA: '', puntajeFinal: 0 };
  }
  function chatEsc(id) {
    var list = (D().chat && D().chat.escenarios) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return null;
  }
  function chatComenzar(id) {
    var escenario = chatEsc(id);
    if (!escenario) return;
    chatToken += 1;
    chatSt = { fase: 'jugar', escId: id, mensajes: [{ role: 'client', t: escenario.apertura }], turnos: 0, esperando: false,
      finalizado: false, guardado: false, eval: chatEvalInit(), usarIA: true, avisoIA: '', puntajeFinal: 0 };
  }
  function chatPuntaje(st) {
    if (!st) return 0;
    var ev = st.eval;
    var base = Math.min(ev.preguntas, 4) * 8 + Math.min(ev.temas.length, 4) * 5 + Math.min(ev.empatia, 2) * 4 + (ev.siguientePaso ? 25 : 0);
    if (ev.riesgo) base -= 20;
    if (ev.precio) base -= 10;
    return clamp(Math.round(base), 0, 100);
  }
  function evaluarChat(texto) {
    if (!chatSt) return;
    var ev = chatSt.eval;
    var n = norm(texto);
    var esPregunta = /\?/.test(texto) || /^(que|como|cuanto|cuantos|cuantas|cual|quien|cuando|donde|por que|me cuenta|puede|podria|tienen|hay|le parece|cuenteme)/.test(n);
    if (esPregunta) ev.preguntas += 1;
    CHAT_TEMAS.forEach(function (g) {
      if (ev.temas.indexOf(g.id) >= 0) return;
      for (var i = 0; i < g.k.length; i += 1) {
        if (n.indexOf(g.k[i]) >= 0) { ev.temas.push(g.id); break; }
      }
    });
    ev.descubrimiento = ev.temas.length;
    if (/entiendo|claro|tiene sentido|gracias|con razon|comprendo|le escucho|totalmente/.test(n)) ev.empatia += 1;
    if (/diagnostico|levantamiento|visita|agendar|reunion|propuesta|site survey|revisar en sitio|piloto/.test(n)) ev.siguientePaso = true;
    if (/100%|cien por ciento|garantizo|garantizar|imposible|riesgo cero|seguro total|nosotros emitimos|le bajo|descuento/.test(n)) ev.riesgo = true;
    if (chatSt.turnos <= 2 && /precio|vale|cuesta|cotizacion|millones|pesos|\$/.test(n) && !esPregunta) ev.precio = true;
  }
  function responderLocal(esc, texto) {
    var n = norm(texto);
    var pistas = (esc && esc.pistas) || [];
    for (var i = 0; i < pistas.length; i += 1) {
      var p = pistas[i];
      for (var j = 0; j < p.k.length; j += 1) {
        if (n.indexOf(norm(p.k[j])) >= 0) return p.r;
      }
    }
    if (/precio|vale|cuanto cuesta|cotiza|millon|pesos|\$/.test(n)) {
      return '“Antes de hablar de precio, prefiero entender bien qué necesito. ¿Qué le gustaría saber de mi operación?”';
    }
    if (/hola|buenos|buenas|gusto/.test(n)) return '“Buenos días. Le escucho, ¿en qué me puede ayudar?”';
    return '“Mmm, no estoy seguro de entender. ¿Me puede hacer una pregunta más concreta sobre lo que necesita saber?”';
  }
  function pintarChatBurbujas() {
    var escenario = chatSt && chatSt.escId ? chatEsc(chatSt.escId) : null;
    var html = '';
    (chatSt.mensajes || []).forEach(function (m) {
      if (m.role === 'client') {
        html += '<div class="acad-msg client"><span class="acad-avatar">' + icon((escenario && escenario.icono) || 'business') + '</span><div class="acad-bubble">' + esc(m.t) + '</div></div>';
      } else {
        html += '<div class="acad-msg user"><div class="acad-bubble">' + esc(m.t) + '</div><span class="acad-avatar">' + icon('person') + '</span></div>';
      }
    });
    if (chatSt.esperando) {
      html += '<div class="acad-msg client"><span class="acad-avatar">' + icon((escenario && escenario.icono) || 'business') + '</span><div class="acad-bubble acad-typing">' + icon('more_horiz') + ' ' + esc((escenario && escenario.contacto) || 'Cliente') + ' está escribiendo…</div></div>';
    }
    return html;
  }
  function chatObjetivosHtml() {
    var ev = chatSt.eval;
    function item(ok, mid, texto) {
      var cls = ok ? 'ok' : (mid ? 'mid' : 'no');
      return '<div class="acad-chat-obj ' + cls + '">' + icon(ok ? 'check_circle' : (mid ? 'timelapse' : 'radio_button_unchecked')) + '<span>' + esc(texto) + '</span></div>';
    }
    return item(ev.preguntas >= 3, ev.preguntas >= 1, 'Preguntas abiertas (' + ev.preguntas + ')') +
      item(ev.temas.length >= 3, ev.temas.length >= 1, 'Temas descubiertos (' + ev.temas.length + '/6)') +
      item(ev.empatia >= 1, false, 'Empatía y validación') +
      item(ev.siguientePaso, false, 'Proponer un siguiente paso') +
      item(!ev.riesgo && !ev.precio, false, 'Sin promesas riesgosas ni precio prematuro');
  }
  function chatHtml() {
    var data = D().chat || { escenarios: [], maxTurnos: 8 };
    var pr = prog('chat-ia');
    if (chatSt.fase === 'elegir') {
      var cards = (data.escenarios || []).map(function (s) {
        return '<button type="button" class="acad-sector" data-act="acad-chat-start" data-id="' + esc(s.id) + '">' +
          '<span class="acad-sector-ico">' + icon(s.icono || 'forum') + '</span>' +
          '<b>' + esc(s.nombre) + '</b><span class="emp">' + esc(s.empresa) + ' · ' + esc(s.cargo) + '</span>' +
          '<span class="acad-det-quote">' + esc(s.apertura) + '</span></button>';
      }).join('');
      return topbar('Cliente en el chat', 'forum', chip('Mejor: ' + (pr.mejor || 0) + '%', 'emoji_events', pr.mejor ? 'info' : '')) +
        '<div class="acad-jx-head"><span class="acad-eyebrow">' + icon('forum') + 'Cliente en el chat · práctica con IA</span>' +
        '<h3 class="acad-jx-title">Conversa con un cliente simulado y consigue el siguiente paso</h3>' +
        '<p class="acad-jx-sub">' + esc(data.bienvenida || '') + ' Tienes ' + (data.maxTurnos || 8) + ' turnos. El cliente responde con IA (o con un guion local si la IA no está disponible) y la evaluación mide tus preguntas, el descubrimiento, la empatía, la honestidad y si cierras con un siguiente paso.</p></div>' +
        '<div class="acad-sectors">' + cards + '</div>';
    }
    var escenario = chatEsc(chatSt.escId);
    if (!escenario) { chatInit(); return chatHtml(); }
    if (chatSt.finalizado) {
      var pct = chatSt.puntajeFinal || chatPuntaje(chatSt);
      var ev = chatSt.eval;
      var rows = filaDebrief(ev.preguntas >= 3 ? 'ok' : (ev.preguntas >= 1 ? 'mid' : 'bad'), '<strong>Preguntas abiertas:</strong> hiciste ' + ev.preguntas + '. Un buen diagnóstico necesita al menos 3 o 4 preguntas de descubrimiento.');
      rows += filaDebrief(ev.temas.length >= 3 ? 'ok' : (ev.temas.length >= 1 ? 'mid' : 'bad'), '<strong>Temas descubiertos:</strong> ' + (ev.temas.length ? ev.temas.map(function (t) { var g = CHAT_TEMAS.filter(function (x) { return x.id === t; })[0]; return g ? g.label : t; }).join(', ') : 'ninguno') + '.');
      rows += filaDebrief(ev.empatia >= 1 ? 'ok' : 'mid', '<strong>Empatía:</strong> ' + (ev.empatia ? 'validaste lo que el cliente expresó.' : 'faltó reconocer su molestia o necesidad antes de proponer.'));
      rows += filaDebrief(ev.siguientePaso ? 'ok' : 'bad', '<strong>Siguiente paso:</strong> ' + (ev.siguientePaso ? 'propusiste diagnóstico, levantamiento, visita o propuesta.' : 'no cerraste con un siguiente paso concreto.'));
      rows += filaDebrief(ev.riesgo ? 'bad' : 'ok', '<strong>Promesas riesgosas:</strong> ' + (ev.riesgo ? 'prometiste algo imposible de garantizar (riesgo cero, certificación que no emitimos, resultado no controlable).' : 'te mantuviste en lo verificable.'));
      if (ev.precio) rows += filaDebrief('bad', '<strong>Precio prematuro:</strong> hablaste de precio antes de entender la necesidad.');
      return resultCard({
        icon: 'forum', serie: 'Cliente en el chat', medalla: pct >= 80 ? 'forum' : 'chat', titulo: pct >= 80 ? 'Cierre consultivo' : (pct >= 55 ? 'Buena conversación' : 'A escuchar más'), ok: pct >= 80,
        score: pct + '%', sub: 'conversación consultiva · ' + escenario.empresa,
        texto: pct >= 80 ? 'Preguntaste, descubriste, validaste y cerraste con un siguiente paso. Así se gana la confianza de un cliente en la primera conversación.'
          : (pct >= 55 ? 'La conversación fluyó, pero puedes hacerla más consultiva: más preguntas, más descubrimiento y un cierre con fecha concreta.' : 'La conversación fue demasiado rápido a la solución o al precio. El cliente necesita sentir primero que lo entiendes. Repasa la guía de descubrimiento y vuelve a intentarlo.'),
        debrief: rows,
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-chat-elegir">' + icon('apartment') + 'Elegir otro sector</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-chat-start" data-id="' + esc(escenario.id) + '">' + icon('replay') + 'Repetir conversación</button>' +
          accionesVolver('')
      });
    }
    var max = Number(data.maxTurnos) || 8;
    var pctLive = chatPuntaje(chatSt);
    var aviso = chatSt.avisoIA ? '<span class="acad-chip warn" title="' + esc(chatSt.avisoIA) + '">' + icon('offline_bolt') + 'Guion local</span>' : chip('IA activa', 'auto_awesome', 'info');
    return topbar('Cliente en el chat', 'forum', chip(escenario.empresa, escenario.icono || 'business', 'info') + chip('Turno ' + chatSt.turnos + '/' + max, 'chat', 'warn') + aviso) +
      '<div class="acad-chat-layout">' +
        '<div class="acad-client-card">' +
          '<div class="acad-client-top"><span class="acad-avatar">' + icon(escenario.icono || 'business') + '</span><div><b>' + esc(escenario.contacto) + '</b><span>' + esc(escenario.cargo) + ' · ' + esc(escenario.empresa) + '</span></div></div>' +
          '<div class="acad-client-ctx">' + esc(escenario.contexto) + '</div>' +
          '<div><div class="acad-trust-label"><span>' + icon('favorite') + ' Confianza del cliente</span><b>' + pctLive + '%</b></div><div class="acad-trust"><i style="width:' + pctLive + '%"></i></div></div>' +
          '<div class="acad-side-card" style="padding:11px 12px;margin-top:2px"><h5>' + icon('checklist') + 'Tus objetivos</h5>' + chatObjetivosHtml() + '</div>' +
        '</div>' +
        '<div class="acad-chat-main">' +
          '<div class="acad-chat-log" id="acad-chat-log">' + pintarChatBurbujas() + '</div>' +
          '<div class="acad-chat-composer">' +
            '<textarea id="acad-chat-input" rows="2" maxlength="700" placeholder="Escribe tu respuesta como comercial…"' + (chatSt.esperando || chatSt.finalizado ? ' disabled' : '') + '></textarea>' +
            '<button type="button" class="acad-btn" data-act="acad-chat-send"' + (chatSt.esperando || chatSt.finalizado ? ' disabled' : '') + '>' + icon('send') + 'Enviar</button>' +
          '</div>' +
          '<div class="acad-chat-foot"><span class="xs muted">Ctrl + Enter para enviar · ' + chatSt.turnos + ' de ' + max + ' turnos</span>' +
            '<button type="button" class="acad-btn ghost sm" data-act="acad-chat-fin"' + (chatSt.turnos < 1 || chatSt.esperando ? ' disabled' : '') + '>' + icon('flag') + 'Cerrar y evaluar</button></div>' +
        '</div>' +
      '</div>';
  }
  function bindChatInput() {
    var inp = document.getElementById('acad-chat-input');
    var log = document.getElementById('acad-chat-log');
    if (log) log.scrollTop = log.scrollHeight;
    if (!inp) return;
    inp.addEventListener('keydown', function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); enviarChat(); }
    });
    if (!inp.disabled && !chatSt.esperando) { try { inp.focus(); } catch (e) { /* sin foco */ } }
  }
  function pintarChat() { if (!chatSt) chatInit(); render(chatHtml(), J['chat-ia'].meta.color); bindChatInput(); }

  function chatFinalizar() {
    if (!chatSt || chatSt.finalizado) return;
    chatSt.finalizado = true;
    chatSt.esperando = false;
    chatSt.puntajeFinal = chatPuntaje(chatSt);
    if (!chatSt.guardado) {
      chatSt.guardado = true;
      guardar('chat-ia', chatSt.puntajeFinal, { conversaciones: 1 });
      if (chatSt.puntajeFinal >= 80) C.lanzarConfeti();
    }
    pintarChat();
  }
  function enviarChat() {
    if (!chatSt || chatSt.fase !== 'jugar' || chatSt.esperando || chatSt.finalizado) return;
    var inp = document.getElementById('acad-chat-input');
    var texto = inp ? String(inp.value || '').trim() : '';
    if (!texto) return;
    var escenario = chatEsc(chatSt.escId);
    if (!escenario) return;
    chatSt.mensajes.push({ role: 'user', t: texto });
    chatSt.turnos += 1;
    evaluarChat(texto);
    chatSt.esperando = true;
    pintarChat();
    var token = ++chatToken;
    var max = Number((D().chat && D().chat.maxTurnos) || 8);
    var historial = chatSt.mensajes.slice(-14).map(function (m) {
      return { role: m.role === 'client' ? 'assistant' : 'user', content: m.t };
    });
    var promesa;
    if (!chatSt.usarIA) {
      promesa = Promise.resolve(responderLocal(escenario, texto));
    } else {
      promesa = App.api('academiaChat', {
        escenario: { empresa: escenario.empresa, contacto: escenario.contacto, cargo: escenario.cargo, contexto: escenario.contexto, apertura: escenario.apertura },
        history: historial
      }).then(function (res) {
        var reply = res && (res.reply || res.text || '');
        if (!reply) throw new Error('La IA no devolvió respuesta');
        return reply;
      }).catch(function (err) {
        if (chatSt && token === chatToken) {
          chatSt.usarIA = false;
          chatSt.avisoIA = (err && err.message) || 'IA no disponible; se usa guion local.';
        }
        return responderLocal(escenario, texto);
      });
    }
    promesa.then(function (reply) {
      if (!chatSt || token !== chatToken || chatSt.finalizado) return;
      chatSt.esperando = false;
      chatSt.mensajes.push({ role: 'client', t: reply });
      if (chatSt.turnos >= max) chatFinalizar();
      else pintarChat();
    });
  }

  App.on('acad-chat-start', function (el) {
    chatComenzar(el.getAttribute('data-id'));
    pintarChat();
    return undefined;
  });
  App.on('acad-chat-elegir', function () {
    chatToken += 1;
    chatInit();
    pintarChat();
    return undefined;
  });
  App.on('acad-chat-send', function () { enviarChat(); return undefined; });
  App.on('acad-chat-fin', function () { chatFinalizar(); return undefined; });

  J['chat-ia'] = {
    meta: { id: 'chat-ia', titulo: 'Cliente en el chat', icon: 'forum', color: '#38BDF8',
      claim: 'Conversa con un cliente simulado (IA) y cierra el siguiente paso.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '6 sectores', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' conversación' : ' conversaciones'), 'chat') : '');
    },
    abrir: chatInit,
    iniciar: pintarChat,
    actualizar: pintarChat,
    detener: function () { chatToken += 1; chatSt = null; }
  };

  /* ================================================================ */
  /* 8 · Duelo comercial (1 vs 1)                                      */
  /* ================================================================ */
  var duSt = null;
  var DU_POR_JUGADOR = 8;

  function duInit() {
    duSt = { fase: 'nombres', p1: 'Jugador 1', p2: 'Jugador 2', preguntas: [], turno: 1, idx: 0, seleccionada: null,
      confirmada: false, puntos1: 0, puntos2: 0, tiempo1: 0, tiempo2: 0, inicioPregunta: 0, ganador: '', finalizado: false, guardado: false };
  }
  function duPrepararPreguntas() {
    var qz = (D().millonario && D().millonario.preguntas) || { facil: [], media: [] };
    var pool = mezclar((qz.facil || []).slice()).slice(0, 4).concat(mezclar((qz.media || []).slice()).slice(0, 4));
    return pool.map(function (p) {
      var op = p.op.map(function (t, i) { return { t: t, ok: i === p.c }; });
      op = mezclar(op);
      var c = 0;
      for (var i = 0; i < op.length; i += 1) if (op[i].ok) c = i;
      return { q: p.q, op: op, c: c, exp: p.exp || '' };
    });
  }
  function duComenzar(nombres) {
    var p1 = String((nombres && nombres.p1) || '').trim() || 'Jugador 1';
    var p2 = String((nombres && nombres.p2) || '').trim() || 'Jugador 2';
    if (norm(p1) === norm(p2)) p2 = p2 + ' (2)';
    duSt = { fase: 'jugar', p1: p1, p2: p2, preguntas: duPrepararPreguntas(), turno: 1, idx: 0, seleccionada: null,
      confirmada: false, puntos1: 0, puntos2: 0, tiempo1: 0, tiempo2: 0, inicioPregunta: Date.now(), ganador: '', finalizado: false, guardado: false };
  }
  function duFinalizar() {
    if (!duSt || duSt.finalizado) return;
    duSt.finalizado = true;
    if (duSt.puntos1 > duSt.puntos2) duSt.ganador = duSt.p1;
    else if (duSt.puntos2 > duSt.puntos1) duSt.ganador = duSt.p2;
    else if (duSt.tiempo1 < duSt.tiempo2) duSt.ganador = duSt.p1;
    else if (duSt.tiempo2 < duSt.tiempo1) duSt.ganador = duSt.p2;
    else duSt.ganador = 'Empate';
    if (!duSt.guardado) {
      duSt.guardado = true;
      var maxPts = Math.max(1, duSt.preguntas.length * 10);
      var pct = Math.round(Math.max(duSt.puntos1, duSt.puntos2) / maxPts * 100);
      guardar('duelo', pct);
      if (duSt.ganador !== 'Empate') C.lanzarConfeti();
    }
    pintarDu();
  }
  function duHtml() {
    var pr = prog('duelo');
    if (duSt.fase === 'nombres') {
      return topbar('Duelo comercial', 'groups', chip('Mejor: ' + (pr.mejor || 0) + '%', 'emoji_events', pr.mejor ? 'info' : '')) +
        '<div class="acad-du-nombres">' +
          '<span class="acad-eyebrow">' + icon('groups') + 'Duelo comercial · 1 vs 1</span>' +
          '<h3 class="acad-jx-title">Dos comerciales, las mismas preguntas</h3>' +
          '<p class="acad-jx-sub">En un mismo dispositivo: el primero responde ' + DU_POR_JUGADOR + ' preguntas, luego el segundo responde las mismas. Gana quien tenga más aciertos; en empate, quien responda más rápido. Ideal para la reunión de equipo.</p>' +
          '<div class="acad-du-inputs">' +
            '<label class="field"><span>Jugador 1</span><input id="acad-du-p1" maxlength="40" value="' + esc(duSt.p1) + '" placeholder="Nombre del comercial 1"></label>' +
            '<label class="field"><span>Jugador 2</span><input id="acad-du-p2" maxlength="40" value="' + esc(duSt.p2) + '" placeholder="Nombre del comercial 2"></label>' +
          '</div>' +
          '<button type="button" class="acad-btn lg" data-act="acad-du-start">' + icon('play_arrow') + 'Comenzar duelo</button>' +
        '</div>';
    }
    if (duSt.finalizado) {
      var maxPts = Math.max(1, duSt.preguntas.length * 10);
      var pct = Math.round(Math.max(duSt.puntos1, duSt.puntos2) / maxPts * 100);
      var rows = filaDebrief(duSt.ganador === duSt.p1 ? 'ok' : (duSt.ganador === 'Empate' ? 'mid' : 'bad'), '<strong>' + esc(duSt.p1) + ':</strong> ' + duSt.puntos1 + ' puntos en ' + duSt.tiempo1.toFixed(1) + ' s.') +
        filaDebrief(duSt.ganador === duSt.p2 ? 'ok' : (duSt.ganador === 'Empate' ? 'mid' : 'bad'), '<strong>' + esc(duSt.p2) + ':</strong> ' + duSt.puntos2 + ' puntos en ' + duSt.tiempo2.toFixed(1) + ' s.') +
        filaDebrief('mid', '<strong>Mismo banco:</strong> ' + duSt.preguntas.length + ' preguntas de nivel fácil y medio del Millonario.');
      return resultCard({
        icon: 'groups', serie: 'Duelo comercial', medalla: duSt.ganador === 'Empate' ? 'handshake' : 'emoji_events', titulo: duSt.ganador === 'Empate' ? '¡Empate!' : 'Ganador: ' + duSt.ganador, ok: duSt.ganador !== 'Empate',
        score: pct + '%', sub: 'mejor puntaje del duelo',
        texto: duSt.ganador === 'Empate' ? 'Quedaron iguales. Repitan el duelo con nuevas preguntas para desempatar.' : '¡' + duSt.ganador + ' se queda con el duelo! El otro puede pedir revancha: cada ronda cambia el banco de preguntas.',
        debrief: rows,
        acciones: '<button type="button" class="acad-btn lg" data-act="acad-du-revancha">' + icon('replay') + 'Revancha</button>' +
          '<button type="button" class="acad-btn ghost lg" data-act="acad-du-nombres">' + icon('group_add') + 'Cambiar jugadores</button>' +
          accionesVolver('')
      });
    }
    if (duSt.fase === 'cambio') {
      return topbar('Duelo comercial', 'groups', chip('Cambio de turno', 'swap_horiz', 'warn')) +
        '<div class="acad-du-nombres" style="text-align:center">' +
          '<span class="acad-eyebrow" style="justify-content:center">' + icon('swap_horiz') + 'Fin del turno de ' + esc(duSt.p1) + '</span>' +
          '<h3 class="acad-jx-title">Ahora le toca a ' + esc(duSt.p2) + '</h3>' +
          '<p class="acad-jx-sub">Pásale el dispositivo a ' + esc(duSt.p2) + ' para que responda las mismas ' + duSt.preguntas.length + ' preguntas. ' + esc(duSt.p1) + ' lleva ' + duSt.puntos1 + ' puntos.</p>' +
          '<button type="button" class="acad-btn lg" data-act="acad-du-turno2">' + icon('play_arrow') + 'Empezar turno de ' + esc(duSt.p2) + '</button>' +
        '</div>';
    }
    var jugador = duSt.turno === 1 ? duSt.p1 : duSt.p2;
    var puntos = duSt.turno === 1 ? duSt.puntos1 : duSt.puntos2;
    var actual = duSt.preguntas[duSt.idx];
    var letras = ['A', 'B', 'C', 'D'];
    var opts = actual.op.map(function (o, i) {
      var cls = 'acad-opt';
      if (duSt.seleccionada === i) cls += ' sel';
      if (duSt.confirmada) {
        if (i === actual.c) cls += ' ok';
        else if (duSt.seleccionada === i) cls += ' bad';
      }
      return '<button type="button" class="' + cls + '" data-act="acad-du-opt" data-idx="' + i + '"' + (duSt.confirmada ? ' disabled' : '') + '>' +
        '<span class="letra">' + letras[i] + '</span><span>' + esc(o.t) + '</span></button>';
    }).join('');
    var feedback = '';
    if (duSt.confirmada) {
      var bien = duSt.seleccionada === actual.c;
      feedback = '<div class="acad-feedback ' + (bien ? 'ok' : 'bad') + '">' + icon(bien ? 'check_circle' : 'cancel') +
        ' <strong>' + (bien ? '¡Correcto!' : 'Incorrecto.') + '</strong> ' + esc(actual.exp) +
        (bien ? '' : ' La respuesta correcta era <strong>' + esc(actual.op[actual.c].t) + '</strong>.') + '</div>';
    }
    var acciones = duSt.confirmada
      ? '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-du-next">' + (duSt.idx === duSt.preguntas.length - 1 ? (duSt.turno === 1 ? 'Pasar el turno' : 'Ver resultado') : 'Siguiente pregunta') + ' ' + icon('arrow_forward') + '</button></div>'
      : '<div class="acad-q-actions"><button type="button" class="acad-btn lg" data-act="acad-du-confirm"' + (duSt.seleccionada === null ? ' disabled' : '') + '>' + icon('lock_open') + 'Confirmar respuesta</button></div>';
    return topbar('Duelo comercial', 'groups', chip('Turno de ' + jugador, 'person', 'info') + chip(puntos + ' pts', 'star', 'warn')) +
      '<div class="acad-du-scoreboard">' +
        '<div class="acad-du-player' + (duSt.turno === 1 ? ' on' : '') + '"><span>' + esc(duSt.p1) + '</span><b>' + duSt.puntos1 + '</b></div>' +
        '<div class="acad-du-vs">VS</div>' +
        '<div class="acad-du-player' + (duSt.turno === 2 ? ' on' : '') + '"><span>' + esc(duSt.p2) + '</span><b>' + duSt.puntos2 + '</b></div>' +
      '</div>' +
      '<div class="acad-q-card">' +
        '<div class="acad-q-meta">' + chip('Pregunta ' + (duSt.idx + 1) + ' de ' + duSt.preguntas.length + ' · ' + jugador, 'help', 'info') +
          chip(duSt.idx < 4 ? 'Nivel fácil' : 'Nivel medio', 'signal_cellular_alt', duSt.idx < 4 ? 'ok' : 'warn') + '</div>' +
        '<h3 class="acad-q-text">' + esc(actual.q) + '</h3>' +
        '<div class="acad-opts">' + opts + '</div>' +
        '<div style="margin-top:12px;display:flex;flex-direction:column;gap:10px">' + feedback + acciones + '</div>' +
      '</div>';
  }
  function pintarDu() { if (!duSt) duInit(); render(duHtml(), J.duelo.meta.color); }

  App.on('acad-du-start', function () {
    var p1 = document.getElementById('acad-du-p1');
    var p2 = document.getElementById('acad-du-p2');
    var nombres = { p1: p1 ? p1.value : '', p2: p2 ? p2.value : '' };
    if (duSt && duSt.fase === 'nombres') { duSt.p1 = nombres.p1 || duSt.p1; duSt.p2 = nombres.p2 || duSt.p2; }
    duComenzar(nombres);
    pintarDu();
    return undefined;
  });
  App.on('acad-du-nombres', function () { duInit(); pintarDu(); return undefined; });
  App.on('acad-du-revancha', function () {
    if (!duSt) return undefined;
    duComenzar({ p1: duSt.p1, p2: duSt.p2 });
    pintarDu();
    return undefined;
  });
  App.on('acad-du-opt', function (el) {
    if (!duSt || duSt.confirmada || duSt.finalizado || duSt.fase !== 'jugar') return undefined;
    var idx = parseInt(el.getAttribute('data-idx'), 10);
    if (isNaN(idx)) return undefined;
    duSt.seleccionada = idx;
    pintarDu();
    return undefined;
  });
  App.on('acad-du-confirm', function () {
    if (!duSt || duSt.confirmada || duSt.seleccionada === null || duSt.finalizado || duSt.fase !== 'jugar') return undefined;
    var actual = duSt.preguntas[duSt.idx];
    var seg = Math.max(0, (Date.now() - duSt.inicioPregunta) / 1000);
    if (duSt.turno === 1) duSt.tiempo1 += seg; else duSt.tiempo2 += seg;
    duSt.confirmada = true;
    if (duSt.seleccionada === actual.c) { if (duSt.turno === 1) duSt.puntos1 += 10; else duSt.puntos2 += 10; }
    pintarDu();
    return undefined;
  });
  App.on('acad-du-next', function () {
    if (!duSt || !duSt.confirmada || duSt.finalizado || duSt.fase !== 'jugar') return undefined;
    if (duSt.idx < duSt.preguntas.length - 1) {
      duSt.idx += 1; duSt.seleccionada = null; duSt.confirmada = false; duSt.inicioPregunta = Date.now();
      pintarDu();
    } else if (duSt.turno === 1) {
      duSt.fase = 'cambio'; duSt.confirmada = false; duSt.seleccionada = null;
      pintarDu();
    } else {
      duFinalizar();
    }
    return undefined;
  });
  App.on('acad-du-turno2', function () {
    if (!duSt || duSt.fase !== 'cambio') return undefined;
    duSt.fase = 'jugar'; duSt.turno = 2; duSt.idx = 0; duSt.seleccionada = null; duSt.confirmada = false; duSt.inicioPregunta = Date.now();
    pintarDu();
    return undefined;
  });

  J.duelo = {
    meta: { id: 'duelo', titulo: 'Duelo comercial', icon: 'groups', color: '#F472B6',
      claim: '1 vs 1 en el mismo dispositivo: 8 preguntas para cada uno y a ganar.' },
    resumen: function (r) {
      return chip(r && r.mejor ? 'Mejor: ' + r.mejor + '%' : '1 vs 1', 'emoji_events', r && r.mejor ? 'info' : '') +
        (r && r.intentos ? chip(r.intentos + (r.intentos === 1 ? ' duelo' : ' duelos'), 'replay') : '');
    },
    abrir: duInit,
    iniciar: pintarDu,
    actualizar: pintarDu,
    detener: function () { duSt = null; }
  };

})();
