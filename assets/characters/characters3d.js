/* Visor 3D de la selección de personaje: ingeniero.glb, paletas, poses y esqueleto */
const MODEL_URLS = {
  constructor: '/api/media/ingeniero.glb?v=1',
  trazador: '/api/media/ingeniero-trazador.glb?v=1',
  nucleo: '/api/media/ingeniero-nucleo.glb?v=1',
  estratega: '/api/media/ingeniero-estratega.glb?v=1'
};
let active = null;

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

function softDotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

async function mountViewer() {
  const App = window.App;
  const Library = window.CSCharacters;
  const canvas = document.getElementById('cs-canvas');
  const stage = document.getElementById('cs-stage');
  const root = document.getElementById('cs-root');
  if (!canvas || !stage || !root || !App || !Library) return;
  if (active) active.stop();
  if (!App.state || App.state.route !== 'characters') return;

  const loading = document.getElementById('cs-loading');
  const loadText = document.getElementById('cs-load-text');
  const loadFill = document.getElementById('cs-load-fill');
  const fallback = document.getElementById('cs-fallback');
  const selectedId = (Library.state && Library.state.selected) || 'constructor';
  if (loading) { loading.classList.remove('is-done'); }
  if (loadFill) loadFill.style.width = '0%';
  if (loadText) loadText.textContent = 'SINCRONIZANDO MOLDE 3D…';
  if (root) root.classList.remove('is-3d-ready');
  if (fallback) fallback.hidden = true;
  canvas.classList.remove('is-hidden');

  function showFallback(text) {
    if (loading) loading.classList.add('is-done');
    if (canvas) canvas.classList.add('is-hidden');
    if (fallback) fallback.hidden = false;
    if (root) root.classList.add('is-no3d');
    if (text && loadText) loadText.textContent = text;
  }

  let webgl = false;
  try {
    const test = document.createElement('canvas');
    webgl = !!(test.getContext('webgl2') || test.getContext('webgl'));
  } catch (e) { webgl = false; }
  if (!webgl) { showFallback('VISOR 3D NO DISPONIBLE'); return; }

  let THREE, GLTFLoader;
  try {
    THREE = await import('three');
    GLTFLoader = (await import('/api/media/GLTFLoader.js')).GLTFLoader;
  } catch (e) {
    console.warn('[characters] no se pudo cargar three.js', e);
    showFallback('NO SE PUDO CARGAR EL MOTOR 3D');
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    console.warn('[characters] WebGL no disponible', e);
    showFallback('VISOR 3D NO DISPONIBLE');
    return;
  }
  renderer.setClearAlpha(0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 0.8, 0.05, 40);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Luces: se recolorean con la paleta de energía elegida.
  const hemi = new THREE.HemisphereLight(0xbcd6ff, 0x1a0a18, 0.95);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffd6e8, 2.6);
  key.position.set(-1.45, 2.05, 1.9);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xff2d8f, 2.3);
  rim.position.set(1.6, 1.0, -1.35);
  scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x27e5ff, 1.5);
  rim2.position.set(-1.3, 0.75, -1.5);
  scene.add(rim2);
  const front = new THREE.DirectionalLight(0xfff2e6, 0.8);
  front.position.set(0.35, 0.95, 2.3);
  scene.add(front);

  // Entorno mínimo para reflejos del casco, el chaleco y las botas.
  const envCanvas = document.createElement('canvas');
  envCanvas.width = 64; envCanvas.height = 32;
  const ec = envCanvas.getContext('2d');
  const eg = ec.createLinearGradient(0, 0, 0, 32);
  eg.addColorStop(0, '#3a1b46');
  eg.addColorStop(0.5, '#120918');
  eg.addColorStop(0.78, '#102c3d');
  eg.addColorStop(1, '#06030a');
  ec.fillStyle = eg;
  ec.fillRect(0, 0, 64, 32);
  const envTex = new THREE.CanvasTexture(envCanvas);
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.colorSpace = THREE.SRGBColorSpace;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(envTex).texture;
  } catch (e) {}
  envTex.dispose();

  // Sombra suave bajo las botas.
  const sc = document.createElement('canvas');
  sc.width = sc.height = 128;
  const sg = sc.getContext('2d');
  const sh = sg.createRadialGradient(64, 64, 4, 64, 64, 62);
  sh.addColorStop(0, 'rgba(0,0,0,.72)');
  sh.addColorStop(0.55, 'rgba(0,0,0,.3)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = sh; sg.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.95),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.0015;
  scene.add(shadow);

  // Anillos de energía del pedestal.
  const ringMatA = new THREE.MeshBasicMaterial({ color: 0xff2d8f, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  const ringMatB = new THREE.MeshBasicMaterial({ color: 0x27e5ff, transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  const ringA = new THREE.Mesh(new THREE.RingGeometry(0.332, 0.34, 96), ringMatA);
  ringA.rotation.x = -Math.PI / 2; ringA.position.y = 0.003; scene.add(ringA);
  const ringB = new THREE.Mesh(new THREE.RingGeometry(0.395, 0.399, 96, 1, 0, Math.PI * 1.1), ringMatB);
  ringB.rotation.x = -Math.PI / 2; ringB.position.y = 0.004; scene.add(ringB);
  const ringC = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.463, 96, 1, Math.PI, Math.PI * 0.82), ringMatB);
  ringC.rotation.x = -Math.PI / 2; ringC.position.y = 0.004; scene.add(ringC);
  const ringInner = new THREE.Mesh(new THREE.RingGeometry(0.275, 0.278, 80, 1, 0.3, Math.PI * 0.55), ringMatA);
  ringInner.rotation.x = -Math.PI / 2; ringInner.position.y = 0.003; scene.add(ringInner);

  // Polvo holográfico alrededor del personaje.
  const dotMap = new THREE.CanvasTexture(softDotTexture());
  const dust = new THREE.Group();
  scene.add(dust);
  const dustLayers = [];
  function addDust(count, color, size, spread, height) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const seed = [];
    for (let i = 0; i < count; i += 1) {
      const r = 0.32 + Math.random() * spread;
      const a = Math.random() * Math.PI * 2;
      const y = Math.random() * height;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(a) * r;
      seed.push({ y, phase: Math.random() * Math.PI * 2, speed: 0.25 + Math.random() * 0.5 });
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color, size, map: dotMap, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    const pts = new THREE.Points(geo, mat);
    dust.add(pts);
    dustLayers.push({ pts, geo, mat, seed, base: pos.slice() });
    return mat;
  }
  const dustA = addDust(90, 0xff68b0, 0.015, 0.72, 1.22);
  const dustB = addDust(55, 0x52e9ff, 0.012, 0.82, 1.32);

  const grupo = new THREE.Group();
  grupo.rotation.y = -0.3;
  scene.add(grupo);

  let model = null;
  let mixer = null;
  const actions = {};
  let currentAction = null;
  let animPose = 'idle';
  let skeleton = null;
  let skeletonVisible = false;
  let bodyMats = [];
  let baseYaw = -0.3;
  let targetYaw = 0;
  let yaw = 0;
  let targetPitch = 0;
  let pitch = 0;
  let autoMode = true;
  let dragging = false;
  let lastX = 0, lastY = 0;
  let centerY = 0.5;
  let ready = false;
  let currentState = Library.state || { palette: 'magenta', pose: 'idle', skeleton: false, auto: true };
  let activeSelection = selectedId;
  let hasRig = false;

  function applyPalette(paletteId) {
    const p = Library.getPalette(paletteId);
    const a = new THREE.Color(p.color);
    const b = new THREE.Color(p.second);
    const white = new THREE.Color(0xffffff);
    hemi.color.copy(a.clone().lerp(white, 0.45)).multiplyScalar(0.85);
    hemi.groundColor.copy(b.clone().multiplyScalar(0.22));
    key.color.copy(a.clone().lerp(white, 0.72));
    rim.color.copy(a);
    rim2.color.copy(b);
    rim2.intensity = 1.85;
    front.color.set(0xfff2e6);
    ringMatA.color.copy(a);
    ringMatB.color.copy(b);
    dustA.color.copy(a.clone().lerp(white, 0.25));
    dustB.color.copy(b.clone().lerp(white, 0.2));
    if (skeleton && skeleton.material && skeleton.material.color) skeleton.material.color.copy(a.clone().lerp(white, 0.35));
    shadow.material.opacity = 0.92;
  }

  function mixColorAttr(geo, a, b, seed) {
    const count = geo.getAttribute('position').count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const t = seed[i];
      arr[i * 3] = a.r * (1 - t) + b.r * t;
      arr[i * 3 + 1] = a.g * (1 - t) + b.g * t;
      arr[i * 3 + 2] = a.b * (1 - t) + b.b * t;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }

  function applySkeleton(show) {
    if (!skeleton || !hasRig) return;
    skeletonVisible = !!show;
    skeleton.visible = skeletonVisible;
    bodyMats.forEach(function (item) {
      const m = item.mat;
      if (skeletonVisible) {
        m.transparent = true;
        m.opacity = item.opacity * 0.16;
        m.depthWrite = false;
      } else {
        m.transparent = item.transparent;
        m.opacity = item.opacity;
        m.depthWrite = item.depthWrite;
      }
      m.needsUpdate = true;
    });
    if (skeleton && skeleton.material && skeleton.material.color) {
      const p = Library.getPalette(currentState.palette);
      skeleton.material.color.set(p.color).lerp(new THREE.Color(0xffffff), 0.35);
    }
  }

  function applyPose(pose, replay) {
    if (!mixer) return;
    const map = { idle: 'Idle', salute: 'Saludar', walk: 'Caminar' };
    const wanted = map[pose] ? pose : 'idle';
    const clipName = map[wanted];
    let sig = actions[clipName] || actions.Idle;
    if (!sig) return;
    const already = sig === currentAction && animPose === wanted;
    if (already && !replay) return;
    const once = wanted === 'salute';
    sig.reset();
    sig.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    sig.clampWhenFinished = once;
    sig.enabled = true;
    sig.setEffectiveWeight(1);
    sig.setEffectiveTimeScale(wanted === 'walk' ? 0.92 : 1);
    if (currentAction && currentAction !== sig) sig.crossFadeFrom(currentAction, 0.28, false);
    sig.play();
    currentAction = sig;
    animPose = wanted;
  }

  function applyState(state, replay) {
    currentState = state || currentState;
    applyPalette(currentState.palette || 'magenta');
    autoMode = currentState.auto !== false;
    if (ready) {
      applySkeleton(!!currentState.skeleton);
      applyPose(currentState.pose || 'idle', replay);
      if (replay && currentState.pose === 'salute') {
        // reinicia el saludo aunque el marcador siga en la misma pose
        const sig = actions.Saludar;
        if (sig) {
          sig.reset(); sig.setLoop(THREE.LoopOnce, 1); sig.clampWhenFinished = true; sig.enabled = true; sig.setEffectiveWeight(1);
          if (currentAction && currentAction !== sig) sig.crossFadeFrom(currentAction, 0.18, false);
          sig.play(); currentAction = sig; animPose = 'salute';
        }
      }
    } else {
      autoMode = currentState.auto !== false;
    }
  }

  function resize() {
    if (!canvas || !stage || !renderer) return;
    const w = Math.max(1, Math.round(stage.clientWidth));
    const h = Math.max(1, Math.round(stage.clientHeight));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function onPointerDown(ev) {
    if (!ready) return;
    dragging = true; lastX = ev.clientX; lastY = ev.clientY;
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    canvas.style.cursor = 'grabbing';
  }
  function onPointerMove(ev) {
    if (!dragging) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX; lastY = ev.clientY;
    targetYaw += dx * 0.0095;
    targetPitch = clamp(targetPitch + dy * 0.0045, -0.24, 0.24);
  }
  function onPointerUp(ev) {
    dragging = false;
    try { canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
    canvas.style.cursor = '';
  }
  function onDoubleClick() {
    targetYaw = 0; targetPitch = 0;
  }
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('dblclick', onDoubleClick);

  let ro = null;
  if (window.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(stage); }
  resize();

  let stopped = false;
  let raf = 0;
  let lastT = performance.now();
  let clockStart = performance.now();

  function frame(now) {
    if (stopped) return;
    if (!canvas.isConnected) { stop(); return; }
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const t = now - clockStart;

    if (ready) {
      if (mixer && !reduced) mixer.update(dt);
      const ease = 1 - Math.exp(-dt * 8.5);
      yaw += (targetYaw - yaw) * ease;
      pitch += (targetPitch - pitch) * ease;
      const sway = autoMode && !reduced && !dragging ? Math.sin(t * 0.00048) * 0.24 : 0;
      grupo.rotation.y = baseYaw + yaw + sway;
      grupo.rotation.x = pitch * 0.28;
      dust.rotation.y += dt * 0.04;
      dust.position.y = Math.sin(t * 0.0006) * 0.012;
      // partículas flotando muy suave
      for (let l = 0; l < dustLayers.length; l += 1) {
        const layer = dustLayers[l];
        const arr = layer.geo.getAttribute('position');
        if (arr && !reduced) {
          for (let i = 0; i < layer.seed.length; i += 1) {
            const s = layer.seed[i];
            arr.setY(i, layer.base[i * 3 + 1] + Math.sin(t * 0.001 * s.speed + s.phase) * 0.025);
          }
          arr.needsUpdate = true;
        }
      }
      ringA.rotation.z += dt * 0.14;
      ringB.rotation.z -= dt * 0.2;
      ringC.rotation.z += dt * 0.13;
      ringInner.rotation.z -= dt * 0.3;
      const pulse = 1 + Math.sin(t * 0.0022) * 0.025;
      ringMatA.opacity = 0.78 + Math.sin(t * 0.0022) * 0.16;
      ringB.scale.setScalar(pulse); ringC.scale.setScalar(2 - pulse * 0.25);
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  function onUpdate(ev) {
    if (!ev || !ev.detail || !ev.detail.state) return;
    if (ev.detail.state.selected !== activeSelection) {
      activeSelection = ev.detail.state.selected;
      if (active) active.stop();
      mountViewer().catch(function (e) { console.warn('[characters] cambio de modelo', e); });
      return;
    }
    applyState(ev.detail.state, ev.detail.replay);
  }
  window.addEventListener('cs:update', onUpdate);

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('cs:update', onUpdate);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('dblclick', onDoubleClick);
    if (ro) ro.disconnect();
    try { renderer.setAnimationLoop(null); } catch (e) {}
    try { renderer.dispose(); } catch (e) {}
    if (active && active.stop === stop) active = null;
  }

  active = {
    stop,
    currentState: function () { return currentState; },
    resetView: function () { targetYaw = 0; targetPitch = 0; },
    resize
  };

  // Carga del GLB con progreso visible.
  const loader = new GLTFLoader();
  const modelUrl = MODEL_URLS[currentState.selected] || MODEL_URLS.constructor;
  loader.load(modelUrl, function (gltf) {
    if (stopped) return;
    try {
      model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= box.min.y;
      centerY = size.y * 0.5;

      model.traverse(function (o) {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        if (selectedId !== 'constructor') {
          // Moldes nuevos de Tripo: material base con su textura para que el color sea estable bajo la luz neón.
          if (Array.isArray(o.material)) {
            o.material = o.material.map(function (old) { return new THREE.MeshBasicMaterial({ map: old && old.map ? old.map : null, color: 0xffffff, side: THREE.DoubleSide }); });
          } else {
            const old = o.material;
            o.material = new THREE.MeshBasicMaterial({ map: old && old.map ? old.map : null, color: 0xffffff, side: THREE.DoubleSide });
          }
        }
        const list = Array.isArray(o.material) ? o.material : [o.material];
        list.forEach(function (m) {
          if (!m) return;
          if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 0.9;
          m.side = THREE.DoubleSide;
          if (bodyMats.some(function (x) { return x.mat === m; })) return;
          bodyMats.push({ mat: m, opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite });
        });
      });
      grupo.add(model);

      hasRig = !!(gltf.animations && gltf.animations.length);
      if (hasRig) {
        skeleton = new THREE.SkeletonHelper(model);
        const skMat = new THREE.LineBasicMaterial({ color: 0xff7fc0, transparent: true, opacity: 0.95, depthTest: false, blending: THREE.AdditiveBlending });
        try { skeleton.material = skMat; } catch (e) { if (skeleton.material) skeleton.material.depthTest = false; }
        skeleton.visible = false;
        skeleton.renderOrder = 60;
        scene.add(skeleton);

        mixer = new THREE.AnimationMixer(model);
        gltf.animations.forEach(function (clip) { actions[clip.name] = mixer.clipAction(clip); });
        if (actions.Saludar && !actions.Saludo) actions.Saludo = actions.Saludar;
        mixer.addEventListener('finished', function (ev) {
          if (!ev || !ev.action) return;
          if (ev.action === actions.Saludar && animPose === 'salute' && !stopped) {
            const idle = actions.Idle;
            if (idle) {
              idle.reset(); idle.setLoop(THREE.LoopRepeat, Infinity); idle.enabled = true; idle.setEffectiveWeight(1);
              idle.play();
              try { ev.action.crossFadeTo(idle, 0.35, false); } catch (e) {}
              currentAction = idle; animPose = 'idle';
            }
          }
        });
      }

      // encuadre calculado con la altura real del modelo
      const dist = Math.max(2.0, (size.y / 0.74) / (2 * Math.tan(THREE.MathUtils.degToRad(15))));
      camera.position.set(0.07, centerY + 0.1, dist);
      camera.lookAt(0, centerY - 0.01, 0);
      shadow.position.y = 0.0015;
      shadow.scale.setScalar(Math.max(0.75, Math.min(1.25, size.x * 1.55)));

      ready = true;
      if (root) root.classList.add('is-3d-ready');
      if (loading) loading.classList.add('is-done');
      applyState(currentState, false);
      if (window.ResizeObserver && App.after && App.after.characters) { /* el layout ya está medido */ }
      resize();
      lastT = performance.now();
      raf = requestAnimationFrame(frame);
    } catch (err) {
      console.warn('[characters] no se pudo preparar el modelo', err);
      showFallback('NO SE PUDO PREPARAR EL MODELO 3D');
    }
  }, function (ev) {
    if (stopped) return;
    if (ev && ev.total) {
      const pct = Math.min(100, Math.round(ev.loaded / ev.total * 100));
      if (loadFill) loadFill.style.width = pct + '%';
      if (loadText) loadText.textContent = pct >= 100 ? 'CALIBRANDO LUCES…' : 'SINCRONIZANDO MOLDE 3D… ' + pct + '%';
    } else if (loadText) {
      loadText.textContent = 'DESCARGANDO MOLDE 3D…';
    }
  }, function (err) {
    if (stopped) return;
    console.warn('[characters] no se pudo cargar ingeniero.glb', err);
    showFallback('NO SE PUDO CARGAR EL MODELO 3D');
  });
}

window.CSCharacters3D = {
  mount: function () { mountViewer().catch(function (e) { console.warn('[characters] mount', e); }); },
  resize: function () { if (active && active.resize) active.resize(); },
  resetView: function () {
    if (active && active.resetView) { active.resetView(); return; }
    window.dispatchEvent(new CustomEvent('cs:reset-view'));
  }
};

if (window.App && window.App.state && window.App.state.route === 'characters' && document.getElementById('cs-canvas')) {
  window.CSCharacters3D.mount();
}
