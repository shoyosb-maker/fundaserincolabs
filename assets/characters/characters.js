/* Selección de personaje · catálogo, estado y acciones de la vista */
(function () {
  'use strict';
  var App = window.App;
  var Views = window.Views = window.Views || {};
  if (!App || !Views) return;

  var STORE = 'lgcrm.characters.v1.';
  var DEFAULT_STATE = { selected: 'constructor', active: '', palette: 'magenta', pose: 'idle', skeleton: false, auto: true };

  var CATALOG = [
    {
      id: 'constructor', code: 'ING-01', name: 'El Constructor', watermark: 'CONSTRUCTOR', role: 'Ingeniero de Campo',
      tagline: 'Casco firme, solución a pie de obra.', status: 'ready', icon: 'engineering', rigged: true, model: '/api/media/ingeniero.glb?v=1',
      portrait: 'assets/characters/constructor-retrato.webp', level: 1, rarity: 'ORIGEN VERIFICADO',
      desc: 'El que llega a la obra con el plan claro. Chaleco reflectivo, logo de Fundaserinco en la espalda y criterio para resolver antes de que el problemita crezca.',
      stats: [['ING', 16], ['DEX', 12], ['RES', 15], ['INT', 14], ['AUT', 10], ['CAR', 13]],
      traits: [
        { icon: 'architecture', title: 'Lectura de planos', desc: 'Detecta cruces imposibles antes de mover una sola varilla.' },
        { icon: 'health_and_safety', title: 'Cero accidentes', desc: 'Su ojo no negocia el casco, las botas ni el arnés.' },
        { icon: 'groups', title: 'Lidera cuadrilla', desc: 'Explica fácil lo técnico y mantiene el ánimo arriba.' }
      ],
      equipment: [['construction', 'Casco de seguridad'], ['checkroom', 'Chaleco Fundaserinco'], ['bolt', 'Botas de campo'], ['architecture', 'Planos de obra']]
    },
    {
      id: 'trazador', code: 'ING-02', name: 'El Trazador', watermark: 'TRAZADOR', role: 'Ingeniero de Diseño',
      tagline: 'Convierte una idea en planos.', status: 'ready', icon: 'architecture', rigged: true, bones: 65, clips: 1, poses: ['idle'], sizeLabel: '11,3', model: '/api/media/ingeniero-trazador.glb?v=2',
      portrait: 'assets/characters/trazador-retrato.webp', level: 1, rarity: 'ORIGEN VERIFICADO',
      desc: 'Casco blanco impecable, camisa azul remangada y el plano siempre a la mano. Diseña la solución antes de que alguien pise la obra.',
      stats: [['ING', 15], ['DEX', 16], ['RES', 11], ['INT', 15], ['AUT', 9], ['CAR', 14]],
      traits: [
        { icon: 'straighten', title: 'Planos maestros', desc: 'Cada milímetro cuenta y él lo sabe antes de construir.' },
        { icon: 'architecture', title: 'Visión de diseño', desc: 'Convierte un requerimiento suelto en un plano claro.' },
        { icon: 'calculate', title: 'Precisión de cálculo', desc: 'Revisa cotas y materiales antes de que la obra avance.' }
      ],
      equipment: [['construction', 'Casco blanco'], ['checkroom', 'Camisa azul de diseño'], ['architecture', 'Planos enrollados'], ['build', 'Cinturón de herramientas']]
    },
    {
      id: 'nucleo', code: 'ING-03', name: 'El Núcleo', watermark: 'NÚCLEO', role: 'Ingeniero de Sistemas',
      tagline: 'Redes, código y un PC bajo el brazo.', status: 'ready', icon: 'computer', rigged: true, bones: 65, clips: 1, poses: ['idle'], sizeLabel: '11,8', model: '/api/media/ingeniero-nucleo.glb?v=2',
      portrait: 'assets/characters/nucleo-retrato.webp', level: 1, rarity: 'ORIGEN VERIFICADO',
      desc: 'Gafas inteligentes, buzo técnico gris grafito con líneas cian y un portátil siempre listo. Domador de redes, automatizaciones y datos.',
      stats: [['ING', 13], ['DEX', 14], ['RES', 11], ['INT', 18], ['AUT', 17], ['CAR', 10]],
      traits: [
        { icon: 'terminal', title: 'Automatización total', desc: 'Si lo haces dos veces, lo scriptea para siempre.' },
        { icon: 'dns', title: 'Arquitecto de redes', desc: 'Conecta sistemas, sensores y servidores sin caídas.' },
        { icon: 'password', title: 'Criptoguardián', desc: 'Protege credenciales, accesos y datos sensibles.' }
      ],
      equipment: [['computer', 'Portátil robusto'], ['visibility', 'Gafas inteligentes'], ['checkroom', 'Buzo técnico grafito'], ['category', 'Zapatillas técnicas']]
    },
    {
      id: 'estratega', code: 'ING-04', name: 'El Estratega', watermark: 'ESTRATEGA', role: 'Ingeniero de Proyectos',
      tagline: 'Traje pulcro, mente de tablero.', status: 'ready', icon: 'business_center', rigged: true, bones: 65, clips: 1, poses: ['idle'], sizeLabel: '6,7', model: '/api/media/ingeniero-estratega.glb?v=2',
      portrait: 'assets/characters/estratega-retrato.webp', level: 1, rarity: 'ORIGEN VERIFICADO',
      desc: 'Chaqueta sastre gris carbón con sutiles acentos cian, camisa clara y tablet en mano. Alinea clientes, cronograma y presupuesto.',
      stats: [['ING', 14], ['DEX', 11], ['RES', 13], ['INT', 16], ['AUT', 12], ['CAR', 18]],
      traits: [
        { icon: 'workspace_premium', title: 'Visión de cierre', desc: 'Alinea clientes, cronograma y presupuesto en una ruta.' },
        { icon: 'handshake', title: 'Negociador nato', desc: 'Convierte una reunión tensa en un sí firmado.' },
        { icon: 'leaderboard', title: 'Timón de proyecto', desc: 'Anticipa riesgos y mantiene el plan en curso.' }
      ],
      equipment: [['business_center', 'Tablet ejecutiva'], ['checkroom', 'Chaqueta sastre técnica'], ['badge', 'Camisa clara'], ['description', 'Hoja de ruta']]
    }
  ];

  var PALETTES = {
    magenta: { label: 'Magenta neón', sub: 'PROTOCOLO REBELDE', color: '#ff2d8f', rgb: '255,45,143', soft: '#ff7bbf', second: '#27e5ff', secondRgb: '39,229,255', dot: 'linear-gradient(135deg,#ff2d8f 0%,#ff7bbf 48%,#27e5ff 100%)' },
    cyan: { label: 'Cian criogénico', sub: 'MODO CRIO', color: '#1fe4ff', rgb: '31,228,255', soft: '#7ef3ff', second: '#8a7dff', secondRgb: '138,125,255', dot: 'linear-gradient(135deg,#1fe4ff 0%,#7ef3ff 48%,#8a7dff 100%)' },
    foundry: { label: 'Ámbar de fundición', sub: 'FORJA 1.200 °C', color: '#ff9a3d', rgb: '255,154,61', soft: '#ffc45c', second: '#ffd166', secondRgb: '255,209,102', dot: 'linear-gradient(135deg,#ff7a1a 0%,#ffb23d 48%,#ffe07d 100%)' },
    gold: { label: 'Oro Fundaserinco', sub: 'EDICIÓN INSIGNIA', color: '#ffcf5c', rgb: '255,207,92', soft: '#ffe7a3', second: '#4cc9f0', secondRgb: '76,201,240', dot: 'linear-gradient(135deg,#ffcf5c 0%,#ffe7a3 48%,#4cc9f0 100%)' }
  };

  var POSES = {
    idle: { label: 'En guardia', hint: 'Respira y se balancea', icon: 'accessibility_new' },
    salute: { label: 'Saludo', hint: 'Saluda con la mano', icon: 'waving_hand' },
    walk: { label: 'Patrulla', hint: 'Marcha en el sitio', icon: 'directions_walk' }
  };

  function icon(name, extra) {
    return '<span class="ms' + (extra ? ' ' + extra : '') + '" aria-hidden="true">' + name + '</span>';
  }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function byId(id) { for (var i = 0; i < CATALOG.length; i += 1) if (CATALOG[i].id === id) return CATALOG[i]; return null; }
  function storeKey() {
    var u = App.state && App.state.boot && App.state.boot.user;
    return STORE + String((u && (u.id || u.usuario)) || 'anon');
  }
  function normalize(raw) {
    var out = clone(DEFAULT_STATE);
    if (!raw || typeof raw !== 'object') return out;
    if (byId(raw.selected)) out.selected = raw.selected;
    if (byId(raw.active) && byId(raw.active).status === 'ready') out.active = raw.active;
    if (PALETTES[raw.palette]) out.palette = raw.palette;
    if (POSES[raw.pose]) out.pose = raw.pose;
    out.skeleton = raw.skeleton === true;
    out.auto = raw.auto !== false;
    return out;
  }
  function loadState() {
    try { return normalize(JSON.parse(localStorage.getItem(storeKey()) || 'null')); }
    catch (e) { return clone(DEFAULT_STATE); }
  }
  function saveState() {
    try { localStorage.setItem(storeKey(), JSON.stringify(CS.state)); } catch (e) {}
  }

  var CS = window.CSCharacters = {
    catalog: CATALOG, palettes: PALETTES, poses: POSES,
    state: clone(DEFAULT_STATE), draft: null,
    getPalette: function (id) { return PALETTES[id] || PALETTES.magenta; }
  };

  function displayState() { return CS.draft || CS.state; }
  function current() { return byId(displayState().selected) || CATALOG[0]; }

  function originHtml(c) {
    var ready = c.status === 'ready';
    return '<button type="button" class="cs-origin' + (ready ? ' is-ready' : ' is-soon') + (c.id === CS.state.selected ? ' is-selected' : '') + (c.id === CS.state.active ? ' is-active' : '') + '" data-act="cs-pick" data-id="' + c.id + '" aria-pressed="' + (c.id === CS.state.selected ? 'true' : 'false') + '">' +
      (ready && c.portrait ? '<img class="cs-origin-art" src="' + c.portrait + '?v=1" alt="" draggable="false">' : icon(c.icon, 'cs-origin-glyph')) +
      '<span class="cs-origin-code">' + c.code + '</span>' +
      '<span class="cs-origin-info">' +
        '<span class="cs-origin-role">' + c.role + '</span>' +
        '<span class="cs-origin-name">' + c.name + '</span>' +
        (ready ? '<span class="cs-origin-state"><i></i> DISPONIBLE</span>' : '<span class="cs-origin-state">' + icon('lock') + ' EN PRODUCCIÓN</span>') +
      '</span>' +
      '<span class="cs-origin-active">' + icon('verified') + ' ACTIVO</span>' +
    '</button>';
  }

  function dossierHtml(c) {
    var stats = c.stats.map(function (s) {
      return '<div class="cs-attr"><small>' + s[0] + '</small><strong>' + s[1] + '</strong><i style="--v:' + Math.round(s[1] / 20 * 100) + '%"></i></div>';
    }).join('');
    var traits = c.traits.map(function (t) {
      return '<div class="cs-trait"><span class="cs-trait-icon">' + icon(t.icon) + '</span><div><strong>' + t.title + '</strong><p>' + t.desc + '</p></div></div>';
    }).join('');
    var equip = c.equipment.map(function (e) {
      return '<span class="cs-chip">' + icon(e[0]) + e[1] + '</span>';
    }).join('');
    return '<div class="cs-dos-head"><span class="cs-level">NIVEL ' + String(c.level).padStart(2, '0') + '</span><span class="cs-rarity">' + c.rarity + '</span></div>' +
      '<h3 class="cs-dos-name">' + c.name + '</h3>' +
      '<div class="cs-dos-role">' + c.role + ' · ' + c.tagline + '</div>' +
      '<p class="cs-dos-desc">' + c.desc + '</p>' +
      '<div class="cs-attr-grid" aria-label="Atributos del ingeniero">' + stats + '</div>' +
      '<div class="cs-rule">Habilidades de origen</div><div class="cs-traits">' + traits + '</div>' +
      '<div class="cs-rule">Equipo insignia</div><div class="cs-equip">' + equip + '</div>' +
      '<div class="cs-rigline">' + icon(c.rigged ? 'accessibility_new' : 'view_in_ar') +
        (c.rigged ? '<b>' + (c.bones || 30) + ' HUESOS</b><i></i><b>' + (c.clips || 3) + (c.clips === 1 ? ' CLIP' : ' CLIPS') + '</b><i></i><b>GLB ' + (c.sizeLabel || '4,7') + ' MB</b>' : '<b>MODELO TRIPO</b><i></i><b>GLB 5,3 MB</b><i></i><b>RIG EN PREPARACIÓN</b>') +
        '<i></i><span>THREE.JS</span></div>';
  }

  function swatchesHtml() {
    return Object.keys(PALETTES).map(function (id) {
      var p = PALETTES[id];
      return '<button type="button" class="cs-swatch" data-act="cs-palette" data-id="' + id + '" aria-pressed="false">' +
        '<span class="cs-swatch-dot" style="background:' + p.dot + '"></span>' +
        '<span class="cs-swatch-text"><strong>' + p.label + '</strong><small>' + p.sub + '</small></span>' +
      '</button>';
    }).join('');
  }
  function posesHtml() {
    return Object.keys(POSES).map(function (id) {
      var p = POSES[id];
      return '<button type="button" class="cs-pose-btn" data-act="cs-pose" data-id="' + id + '" aria-pressed="false">' +
        icon(p.icon) + '<strong>' + p.label + '</strong><small>' + p.hint + '</small></button>';
    }).join('');
  }
  function customCardHtml() {
    return '<div class="cs-cc-top"><span class="cs-cc-tag">Fundaserinco // Ingeniería de personajes</span><button type="button" class="cs-cc-close" data-act="cs-cancel" aria-label="Cerrar personalización">' + icon('close') + '</button></div>' +
      '<div class="cs-cc-kicker"><i></i> Protocolo de personalización · v1.0</div>' +
      '<h3>Forja tu <em>Ingeniero</em></h3>' +
      '<p class="cs-cc-sub">Ajusta su energía, postura y esqueleto en tiempo real. Todo se previsualiza sobre el modelo 3D antes de aplicar el diseño.</p>' +
      '<div class="cs-cc-sec"><div class="cs-cc-label"><span>01</span> Paleta de energía</div><div class="cs-swatches">' + swatchesHtml() + '</div></div>' +
      '<div class="cs-cc-sec"><div class="cs-cc-label"><span>02</span> Postura y acción</div><div class="cs-poses">' + posesHtml() + '</div></div>' +
      '<div class="cs-cc-sec"><div class="cs-cc-label"><span>03</span> Rig y visualización</div><div class="cs-toggles">' +
        '<button type="button" class="cs-toggle" data-act="cs-skeleton" aria-pressed="false">' + icon('accessibility_new') + '<span class="cs-toggle-text"><strong>Ver esqueleto</strong><small id="cs-skeleton-help">Rayos X del rig: 30 huesos en vivo</small></span><i class="cs-switch"></i></button>' +
        '<button type="button" class="cs-toggle" data-act="cs-auto" aria-pressed="true">' + icon('3d_rotation') + '<span class="cs-toggle-text"><strong>Giro automático</strong><small>Balanceo suave del modelo en escena</small></span><i class="cs-switch"></i></button>' +
      '</div></div>' +
      '<div class="cs-cc-actions"><button type="button" class="cs-btn cs-btn-ghost" data-act="cs-reset-custom">' + icon('restart_alt') + 'Restablecer</button><button type="button" class="cs-btn cs-btn-primary" data-act="cs-apply">' + icon('auto_awesome') + 'Aplicar diseño</button></div>' +
      '<div class="cs-cc-foot">TRIPO AI · BLENDER 5.3 · THREE.JS</div>';
  }

  function pageHtml() {
    return '<div class="cs-root" id="cs-root" data-palette="magenta">' +
      '<div class="cs-bg" aria-hidden="true"><div class="cs-bg-grid"></div><div class="cs-bg-orb cs-orb-1"></div><div class="cs-bg-orb cs-orb-2"></div><div class="cs-bg-orb cs-orb-3"></div><div class="cs-scan"></div></div>' +
      '<header class="cs-head"><div class="cs-head-title"><span class="cs-kicker"><i></i> Fundaserinco · Laboratorio de ingeniería</span><h2>Elige a tu <em>ingeniero</em></h2></div>' +
        '<div class="cs-head-meta"><a class="cs-exit" href="#/dashboard"><span class="ms" aria-hidden="true">grid_view</span>Ir al CRM</a><span class="cs-signal"><i></i> RENDER 3D EN VIVO</span><span class="cs-version">BUILD 01.26</span></div></header>' +
      '<div class="cs-main">' +
        '<aside class="cs-roster" aria-label="Estilos de ingeniero">' +
          '<div class="cs-roster-head"><span><i></i> Orígenes disponibles</span><span class="cs-roster-count" id="cs-roster-count">01 / 04</span></div>' +
          '<div class="cs-roster-list">' + CATALOG.map(originHtml).join('') + '</div>' +
          '<div class="cs-roster-foot">' + icon('bolt') + '<p><strong>4 estilos en escena.</strong> Los tres nuevos nacieron en Tripo a partir de conceptos Gemini en T-pose y ya tienen esqueleto de 65 huesos y su clip Idle.</p></div>' +
        '</aside>' +
        '<section class="cs-stage" id="cs-stage" aria-label="Vista 3D del ingeniero">' +
          '<div class="cs-aura" aria-hidden="true"></div><div class="cs-halo" aria-hidden="true"></div><div class="cs-halo-b" aria-hidden="true"></div>' +
          '<div class="cs-stage-word" id="cs-stage-word" aria-hidden="true">' + current().watermark + '</div>' +
          '<div class="cs-stage-code" aria-hidden="true" id="cs-stage-code">ING // 01 · FUNDASERINCO LABS</div>' +
          '<canvas class="cs-canvas" id="cs-canvas" aria-label="Modelo 3D interactivo del ingeniero. Arrastra para girar."></canvas>' +
          '<div class="cs-loading" id="cs-loading"><div class="cs-loader-ring"></div><span id="cs-load-text">SINCRONIZANDO MOLDE 3D…</span><div class="cs-load-bar"><i id="cs-load-fill"></i></div></div>' +
          '<div class="cs-fallback" id="cs-fallback" hidden><img src="assets/characters/constructor-retrato.webp?v=1" alt="Retrato del ingeniero Fundaserinco"><p><strong>Modo retrato activo</strong>El visor 3D no está disponible en este navegador, pero puedes personalizar la energía, la postura y la ficha del ingeniero.</p></div>' +
          '<div class="cs-hero-tag"><span id="cs-hero-code">ING-01 // EL CONSTRUCTOR</span><strong id="cs-hero-name">' + current().name + '</strong><small id="cs-hero-role">' + current().role + '</small></div>' +
          '<div class="cs-stage-tools"><button type="button" class="cs-tool" data-act="cs-reset-view" title="Centrar cámara" aria-label="Centrar cámara del modelo">' + icon('center_focus_strong') + '</button></div>' +
          '<div class="cs-stage-hint">' + icon('3d_rotation') + ' ARRASTRA PARA GIRAR</div>' +
          '<div class="cs-dock"><button type="button" class="cs-btn cs-btn-ghost" data-act="cs-open-custom">' + icon('tune') + 'Personalizar apariencia</button><button type="button" class="cs-btn cs-btn-primary" data-act="cs-confirm">' + icon('verified') + 'Confirmar ingeniero</button></div>' +
        '</section>' +
        '<aside class="cs-side"><div class="cs-dossier" id="cs-dossier">' + dossierHtml(current()) + '</div></aside>' +
      '</div>' +
      '<aside class="cs-custom-card" id="cs-custom-card" role="dialog" aria-labelledby="cs-custom-title" aria-label="Personaliza tu ingeniero">' + customCardHtml() + '</aside>' +
      '<div class="cs-toast" id="cs-toast" role="status" aria-live="polite"></div>' +
    '</div>';
  }

  function emit(replay) {
    window.dispatchEvent(new CustomEvent('cs:update', { detail: { state: clone(displayState()), replay: !!replay, open: !!CS.draft } }));
  }

  function sync() {
    var root = document.getElementById('cs-root');
    if (!root) return;
    var st = CS.state, disp = displayState(), pal = CS.getPalette(disp.palette), c = current();
    root.style.setProperty('--cs-accent', pal.color);
    root.style.setProperty('--cs-accent-rgb', pal.rgb);
    root.style.setProperty('--cs-accent-soft', pal.soft || pal.color);
    root.style.setProperty('--cs-accent-2', pal.second);
    root.style.setProperty('--cs-accent-2-rgb', pal.secondRgb);
    root.dataset.palette = disp.palette;
    root.classList.toggle('custom-open', !!CS.draft);
    var count = CATALOG.filter(function (x) { return x.status === 'ready'; }).length;
    var rc = document.getElementById('cs-roster-count');
    if (rc) rc.textContent = String(count).padStart(2, '0') + ' / ' + String(CATALOG.length).padStart(2, '0');
    root.querySelectorAll('.cs-origin').forEach(function (el) {
      var id = el.getAttribute('data-id');
      el.classList.toggle('is-selected', id === st.selected);
      el.classList.toggle('is-active', id === st.active);
      el.setAttribute('aria-pressed', id === st.selected ? 'true' : 'false');
    });
    root.querySelectorAll('.cs-swatch').forEach(function (el) {
      var on = el.getAttribute('data-id') === disp.palette;
      el.classList.toggle('is-on', on); el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var canPose = c.rigged !== false;
    root.querySelectorAll('.cs-pose-btn').forEach(function (el) {
      var id = el.getAttribute('data-id');
      var available = canPose && (!c.poses || c.poses.indexOf(id) !== -1);
      var on = id === disp.pose && available;
      el.classList.toggle('is-on', on); el.setAttribute('aria-pressed', on ? 'true' : 'false');
      el.disabled = !available;
      el.classList.toggle('is-disabled', !available);
      el.title = available ? '' : 'Este origen por ahora solo tiene el clip Idle';
    });
    var sk = root.querySelector('[data-act="cs-skeleton"]');
    var canRig = c.rigged !== false;
    if (sk) {
      sk.setAttribute('aria-pressed', disp.skeleton && canRig ? 'true' : 'false');
      sk.disabled = !canRig;
      sk.classList.toggle('is-disabled', !canRig);
      sk.setAttribute('aria-disabled', canRig ? 'false' : 'true');
    }
    var skHelp = document.getElementById('cs-skeleton-help');
    if (skHelp) skHelp.textContent = canRig ? ('Rayos X del rig: ' + (c.bones || 30) + ' huesos en vivo') : 'Rig en preparación para este origen';
    var au = root.querySelector('[data-act="cs-auto"]');
    if (au) au.setAttribute('aria-pressed', disp.auto ? 'true' : 'false');
    var primary = root.querySelector('.cs-btn-primary .ms');
    if (primary) primary.textContent = st.active ? 'verified' : 'verified';
    var confirmBtn = root.querySelector('[data-act="cs-confirm"]');
    if (confirmBtn) confirmBtn.lastChild.textContent = st.active === st.selected ? ' Ingeniero confirmado' : ' Confirmar ingeniero';
  }

  function renderSelected() {
    var root = document.getElementById('cs-root');
    if (!root) return;
    var c = current();
    root.querySelectorAll('.cs-origin').forEach(function (el) {
      var id = el.getAttribute('data-id');
      el.classList.toggle('is-selected', id === CS.state.selected);
      el.classList.toggle('is-active', id === CS.state.active);
    });
    var w = document.getElementById('cs-stage-word'); if (w) w.textContent = c.watermark;
    var hc = document.getElementById('cs-hero-code'); if (hc) hc.textContent = c.code + ' // ' + c.name.toUpperCase();
    var hn = document.getElementById('cs-hero-name'); if (hn) hn.textContent = c.name;
    var hr = document.getElementById('cs-hero-role'); if (hr) hr.textContent = c.role;
    var sc = document.getElementById('cs-stage-code'); if (sc) sc.textContent = c.code + ' · FUNDASERINCO LABS';
    var dos = document.getElementById('cs-dossier'); if (dos) dos.innerHTML = dossierHtml(c);
  }

  var toastTimer = null;
  CS.toast = function (msg, tone) {
    var t = document.getElementById('cs-toast');
    if (!t) { if (App.toast) App.toast(msg, tone || 'ok'); return; }
    t.textContent = msg;
    t.className = 'cs-toast show' + (tone ? ' ' + tone : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  };

  CS.sync = sync;
  CS.relayout = function () { if (window.CSCharacters3D && window.CSCharacters3D.resize) window.CSCharacters3D.resize(); };

  App.on('cs-pick', function (el) {
    var id = el.getAttribute('data-id');
    var c = byId(id);
    if (!c) return;
    if (c.status !== 'ready') {
      el.classList.remove('is-shake');
      void el.offsetWidth;
      el.classList.add('is-shake');
      CS.toast(c.name + ' está en producción: lo generaremos en Tripo y lo riguearemos en Blender 5.3.', 'warn');
      return;
    }
    if (CS.draft) return;
    CS.state.selected = id;
    saveState();
    renderSelected();
    sync();
    emit(false);
  });

  App.on('cs-open-custom', function () {
    if (CS.draft) return;
    CS.draft = clone(CS.state);
    sync();
    emit(false);
    window.dispatchEvent(new CustomEvent('cs:open'));
    var closeBtn = document.querySelector('.cs-cc-close');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  });

  App.on('cs-cancel', function () {
    if (!CS.draft) return;
    CS.draft = null;
    sync();
    emit(false);
    var btn = document.querySelector('[data-act="cs-open-custom"]');
    if (btn) btn.focus({ preventScroll: true });
  });

  App.on('cs-palette', function (el) {
    if (!CS.draft) return;
    var id = el.getAttribute('data-id');
    if (!PALETTES[id]) return;
    CS.draft.palette = id;
    sync();
    emit(false);
  });

  App.on('cs-pose', function (el) {
    if (!CS.draft) return;
    if (current().rigged === false) {
      CS.toast('Las poses de ' + current().name + ' se activarán cuando terminemos su rig en Blender 5.3.', 'warn');
      return;
    }
    var id = el.getAttribute('data-id');
    if (!POSES[id]) return;
    var origin = current();
    if (origin.poses && origin.poses.indexOf(id) === -1) {
      CS.toast(origin.name + ' ya tiene esqueleto y clip Idle; los clips de patrulla y saludo están en preparación.', 'warn');
      return;
    }
    var same = CS.draft.pose === id;
    CS.draft.pose = id;
    CS.draft.auto = id === 'idle' ? CS.draft.auto : CS.draft.auto;
    sync();
    emit(same || id !== 'idle');
  });

  App.on('cs-skeleton', function () {
    if (!CS.draft) return;
    var c = current();
    if (c.rigged === false) {
      CS.toast('El esqueleto de ' + c.name + ' estará disponible cuando terminemos su rig en Blender 5.3.', 'warn');
      return;
    }
    CS.draft.skeleton = !CS.draft.skeleton;
    sync();
    emit(false);
  });

  App.on('cs-auto', function () {
    if (!CS.draft) return;
    CS.draft.auto = !CS.draft.auto;
    sync();
    emit(false);
  });

  App.on('cs-reset-custom', function () {
    if (!CS.draft) return;
    var base = CS.draft;
    CS.draft = clone(DEFAULT_STATE);
    CS.draft.selected = base.selected;
    CS.draft.active = base.active;
    sync();
    emit(true);
    CS.toast('Diseño restablecido al protocolo original.', '');
  });

  App.on('cs-apply', function () {
    if (!CS.draft) return;
    CS.state = clone(CS.draft);
    CS.draft = null;
    saveState();
    sync();
    emit(false);
    window.dispatchEvent(new CustomEvent('cs:applied'));
    CS.toast('Diseño aplicado a ' + current().name + '. Ya quedó guardado en este navegador.', 'ok');
  });

  App.on('cs-confirm', function () {
    if (CS.draft) return;
    var c = current();
    if (!c || c.status !== 'ready') return;
    CS.state.active = c.id;
    saveState();
    renderSelected();
    sync();
    var root = document.getElementById('cs-root');
    if (root) { root.classList.add('cs-just-confirmed'); setTimeout(function () { root.classList.remove('cs-just-confirmed'); }, 800); }
    CS.toast('Ingeniero confirmado: ' + c.name + '. Tu selección quedó guardada.', 'ok');
    emit(false);
  });

  App.on('cs-reset-view', function () {
    if (window.CSCharacters3D && window.CSCharacters3D.resetView) window.CSCharacters3D.resetView();
  });

  document.addEventListener('keydown', function (event) {
    if (!App.state || App.state.route !== 'characters') return;
    var root = document.getElementById('cs-root');
    if (!root) return;
    if (event.key === 'Escape' && CS.draft) { event.preventDefault(); App.actions['cs-cancel'](); }
  });

  Views.characters = function () {
    CS.draft = null;
    CS.state = loadState();
    return pageHtml();
  };

  App.after.characters = function () {
    CS.state = CS.state || loadState();
    sync();
    CS.relayout();
    requestAnimationFrame(function () {
      sync();
      if (window.CSCharacters3D && window.CSCharacters3D.mount) window.CSCharacters3D.mount();
    });
  };

  window.addEventListener('resize', function () {
    if (App.state && App.state.route === 'characters') CS.relayout();
  });
})();
