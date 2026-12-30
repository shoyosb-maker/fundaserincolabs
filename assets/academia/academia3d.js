/* Escenas 3D de la Academia Comercial: estudio del concurso y sala de negociación.
   Usa los GLB creados con Blender (server/media/academia-*.glb) y los ingenieros del CRM como personajes. */

let THREE = null;
let GLTFLoader = null;
let active = null;

const AVATARES = {
  constructor: '/api/media/ingeniero.glb?v=1',
  trazador: '/api/media/ingeniero-trazador.glb?v=1',
  nucleo: '/api/media/ingeniero-nucleo.glb?v=1',
  estratega: '/api/media/ingeniero-estratega.glb?v=1'
};
const ESCENAS = {
  estudio: '/api/media/academia-estudio.glb?v=3',
  sala: '/api/media/academia-sala.glb?v=3'
};

async function cargarMotor() {
  if (THREE && GLTFLoader) return;
  THREE = await import('three');
  GLTFLoader = (await import('/api/media/GLTFLoader.js')).GLTFLoader;
}

function entorno(renderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 32;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 32);
  grad.addColorStop(0, '#2a3d66');
  grad.addColorStop(0.45, '#101a30');
  grad.addColorStop(0.8, '#1c130a');
  grad.addColorStop(1, '#05070d');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  let env = null;
  try { env = pmrem.fromEquirectangular(tex).texture; } catch (e) { env = null; }
  tex.dispose();
  pmrem.dispose();
  return env;
}

function prepararAvatar(gltf, alturaDeseada) {
  const modelo = gltf.scene;
  modelo.updateMatrixWorld(true);
  const caja = new THREE.Box3().setFromObject(modelo);
  const tam = caja.getSize(new THREE.Vector3());
  const centro = caja.getCenter(new THREE.Vector3());
  const escala = alturaDeseada / (tam.y || 1);
  modelo.scale.setScalar(escala);
  modelo.position.set(-centro.x * escala, -caja.min.y * escala, -centro.z * escala);
  modelo.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => {
      if (!m) return;
      if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 0.9;
      m.side = THREE.DoubleSide;
    });
  });
  const grupo = new THREE.Group();
  grupo.add(modelo);
  let mixer = null;
  if (gltf.animations && gltf.animations.length) {
    mixer = new THREE.AnimationMixer(modelo);
    const clip = gltf.animations.find((c) => /idle/i.test(c.name)) || gltf.animations[0];
    if (clip) {
      const accion = mixer.clipAction(clip);
      accion.setLoop(THREE.LoopRepeat, Infinity);
      accion.play();
    }
  }
  return { grupo, mixer };
}

function WebGLDisponible() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) { return false; }
}

async function show(kind, canvas, opts) {
  opts = opts || {};
  stop();
  if (!canvas || !canvas.isConnected) throw new Error('Canvas 3D no disponible');
  if (!WebGLDisponible()) throw new Error('WebGL no disponible');
  await cargarMotor();

  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x050912, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.38;

  const self = { kind, canvas, renderer, stopped: false, raf: 0, t: 0, mixer: null, camera: null, scene: null, look: new THREE.Vector3(), baseY: 0 };
  active = self;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050912);
  scene.fog = new THREE.FogExp2(0x050912, kind === 'estudio' ? 0.007 : 0.017);
  const env = entorno(renderer);
  if (env) scene.environment = env;
  self.scene = scene;

  const ancho = Math.max(canvas.clientWidth || canvas.parentNode.clientWidth || 800, 1);
  const alto = Math.max(canvas.clientHeight || canvas.parentNode.clientHeight || 600, 1);
  const aspect = ancho / alto;

  if (kind === 'estudio') {
    const cam = new THREE.PerspectiveCamera(36, aspect, 0.1, 120);
    cam.position.set(0, 3.1, aspect < 1.15 ? 12.8 : 10.2);
    cam.lookAt(0, 1.9, -0.9);
    self.camera = cam;
    self.baseY = cam.position.y;
    self.look.set(0, 1.9, -0.9);

    scene.add(new THREE.HemisphereLight(0xbcd8ff, 0x0a0f1e, 1.45));
    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(4.5, 8, 7);
    scene.add(key);
    const relleno = new THREE.DirectionalLight(0x7fdcff, 1.35);
    relleno.position.set(-5, 4, 5);
    scene.add(relleno);
    const luzTarima = new THREE.PointLight(0x9fdcff, 90, 24, 1.5);
    luzTarima.position.set(0, 3.8, 1.5);
    scene.add(luzTarima);
    const luzHost = new THREE.PointLight(0xffe8c8, 52, 11, 1.6);
    luzHost.position.set(-2.2, 2.5, 1.4);
    scene.add(luzHost);
  } else {
    const cam = new THREE.PerspectiveCamera(42, aspect, 0.1, 60);
    cam.position.set(0, 1.72, aspect < 1.15 ? 5.7 : 4.55);
    cam.lookAt(0, 1.12, -0.65);
    self.camera = cam;
    self.baseY = cam.position.y;
    self.look.set(0, 1.12, -0.65);

    scene.add(new THREE.HemisphereLight(0xfff1dc, 0x1a2238, 1.05));
    const ventana = new THREE.DirectionalLight(0x9fd8ff, 1.75);
    ventana.position.set(0, 3.2, -3.4);
    scene.add(ventana);
    const clave = new THREE.DirectionalLight(0xffe9cf, 1.7);
    clave.position.set(1.8, 4.2, 3.8);
    scene.add(clave);
    [-1.15, 0, 1.15].forEach((x) => {
      const p = new THREE.PointLight(0xffe4bc, 30, 9, 1.6);
      p.position.set(x, 2.45, -0.1);
      scene.add(p);
    });
    const luzAvatar = new THREE.PointLight(0xcfe8ff, 26, 8, 1.7);
    luzAvatar.position.set(0, 2.1, -1.6);
    scene.add(luzAvatar);
  }

  const loader = new GLTFLoader();
  const urlAvatar = AVATARES[opts.avatar || (kind === 'estudio' ? 'constructor' : 'estratega')] || AVATARES.estratega;

  const [escenaGltf, avatarGltf] = await Promise.all([
    loader.loadAsync(ESCENAS[kind]),
    loader.loadAsync(urlAvatar)
  ]);
  if (self.stopped || active !== self) return;

  scene.add(escenaGltf.scene);

  const altura = kind === 'estudio' ? 2.25 : 1.86;
  const { grupo, mixer } = prepararAvatar(avatarGltf, altura);
  if (kind === 'estudio') {
    grupo.position.set(-2.55, 0.27, 0.25);
    grupo.rotation.y = 0.45;
  } else {
    grupo.position.set(0, 0, -1.6);
    grupo.rotation.y = 0;
  }
  scene.add(grupo);
  self.mixer = mixer;

  function resize() {
    if (self.stopped) return;
    const w = Math.max(canvas.clientWidth || 800, 1);
    const h = Math.max(canvas.clientHeight || 600, 1);
    const a = w / h;
    self.renderer.setSize(w, h, false);
    if (!self.camera) return;
    self.camera.aspect = a;
    self.camera.updateProjectionMatrix();
  }
  self.onResize = resize;
  window.addEventListener('resize', resize);
  if (window.ResizeObserver) {
    self.ro = new ResizeObserver(resize);
    if (canvas.parentNode) self.ro.observe(canvas.parentNode);
  }
  resize();

  const clock = new THREE.Clock();
  function frame() {
    if (self.stopped) return;
    self.raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    self.t += dt;
    if (self.mixer) self.mixer.update(dt);
    if (!reduce && self.camera) {
      if (kind === 'estudio') {
        self.camera.position.x = Math.sin(self.t * 0.22) * 0.45;
        self.camera.position.y = self.baseY + Math.sin(self.t * 0.17) * 0.08;
      } else {
        self.camera.position.x = Math.sin(self.t * 0.18) * 0.24;
        self.camera.position.y = self.baseY + Math.sin(self.t * 0.14) * 0.03;
      }
      self.camera.lookAt(self.look);
    }
    self.renderer.render(scene, self.camera);
  }
  frame();
}

function stop() {
  if (!active) return;
  const self = active;
  self.stopped = true;
  active = null;
  if (self.raf) cancelAnimationFrame(self.raf);
  if (self.onResize) window.removeEventListener('resize', self.onResize);
  if (self.ro) { try { self.ro.disconnect(); } catch (e) {} }
  if (self.mixer) { try { self.mixer.stopAllAction(); } catch (e) {} }
  if (self.scene) {
    self.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if (!m) return;
        Object.keys(m).forEach((k) => { if (m[k] && m[k].isTexture) { try { m[k].dispose(); } catch (e) {} } });
        try { m.dispose(); } catch (e) {}
      });
    });
  }
  try { self.renderer.dispose(); } catch (e) {}
}

window.Academia3D = { show, stop };
