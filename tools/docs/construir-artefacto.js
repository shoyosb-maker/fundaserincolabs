#!/usr/bin/env node
'use strict';

/**
 * Compila el artefacto interactivo de documentación (docs/export/documentacion-interactiva.html)
 * a partir de los documentos canónicos de /docs, /kit-documentacion y el árbol real del repositorio.
 *
 * Uso:
 *   node tools/docs/construir-artefacto.js
 *   node tools/docs/construir-artefacto.js --check   (no escribe; falla si faltan fuentes o hay datos sospechosos)
 *
 * Reglas (Anexo 05):
 *  - Un solo archivo HTML5 + CSS3 + Vanilla JS, sin frameworks ni build.
 *  - Objetos ARCHIVOS y ESTRUCTURA construidos desde el árbol real.
 *  - Figuras con fallback y modal ampliable.
 *  - Anti-humo: no inventa datos; marca [Pendiente / No verificado] / [Revisión jurídica pendiente].
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'docs', 'export');
const OUT = path.join(OUT_DIR, 'documentacion-interactiva.html');
const CHECK_ONLY = process.argv.includes('--check');

const errores = [];

function read(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) { errores.push('Falta archivo fuente: ' + rel); return ''; }
  return fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

/* ------------------------------------------------------------------ */
/* Markdown -> HTML básico                                             */
/* ------------------------------------------------------------------ */
function escHtml(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function inlineMd(text) {
  let out = escHtml(text);
  const codes = [];
  out = out.replace(/`([^`]+)`/g, (_, c) => { codes.push('<code>' + c + '</code>'); return '\u0001' + (codes.length - 1) + '\u0001'; });
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, txt, href) => {
    const decoded = href.replace(/&amp;/g, '&');
    if (/^https?:\/\//.test(decoded) || decoded.startsWith('#')) {
      return '<a href="' + href + '" target="_blank" rel="noopener">' + txt + '</a>';
    }
    return '<span class="ref" title="' + href + '">' + txt + '</span>';
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/\u0001(\d+)\u0001/g, (_, i) => codes[Number(i)]);
  return out;
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function mdToHtml(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const buf = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) { buf.push(lines[i]); i += 1; }
      i += 1;
      out.push('<pre><code>' + escHtml(buf.join('\n')) + '</code></pre>');
      continue;
    }
    if (/^\s*$/.test(line)) { i += 1; continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const lv = h[1].length;
      out.push('<h' + lv + '>' + inlineMd(h[2]) + '</h' + lv + '>');
      i += 1;
      continue;
    }
    if (/^\s*---+\s*$/.test(line)) { out.push('<hr>'); i += 1; continue; }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i += 1; }
      out.push('<blockquote>' + buf.map((b) => inlineMd(b)).join('<br>') + '</blockquote>');
      continue;
    }
    // Tabla markdown
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(splitRow(lines[i])); i += 1; }
      out.push('<div class="tabla-wrap"><table><thead><tr>' + head.map((c) => '<th>' + inlineMd(c) + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + head.map((_, idx) => '<td>' + inlineMd(r[idx] || '') + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>');
      continue;
    }
    // Listas
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*[-*]\s+/, '');
        let prefix = '';
        if (/^\[ \]\s+/.test(item)) { prefix = '<span class="chk">☐</span> '; item = item.replace(/^\[ \]\s+/, ''); }
        else if (/^\[[xX]\]\s+/.test(item)) { prefix = '<span class="chk done">☑</span> '; item = item.replace(/^\[[xX]\]\s+/, ''); }
        items.push('<li>' + prefix + inlineMd(item) + '</li>');
        i += 1;
      }
      out.push('<ul>' + items.join('') + '</ul>');
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push('<li>' + inlineMd(lines[i].replace(/^\s*\d+\.\s+/, '')) + '</li>');
        i += 1;
      }
      out.push('<ol>' + items.join('') + '</ol>');
      continue;
    }
    // Párrafo
    const par = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6})\s+/.test(lines[i]) && !/^\s*[-*]\s+/.test(lines[i]) && !/^\s*\d+\.\s+/.test(lines[i]) && !/^\s*\|/.test(lines[i]) && !/^\s*>/.test(lines[i]) && !lines[i].startsWith('```') && !/^\s*---+\s*$/.test(lines[i])) {
      par.push(lines[i].trim());
      i += 1;
    }
    if (par.length) out.push('<p>' + inlineMd(par.join(' ')) + '</p>');
    else { out.push('<p>' + inlineMd(lines[i] || '') + '</p>'); i += 1; }
  }
  return out.join('\n');
}

/* ------------------------------------------------------------------ */
/* Inventario real de archivos: ARCHIVOS y ESTRUCTURA                  */
/* ------------------------------------------------------------------ */
function listFiles() {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean);
  const all = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean);
  const trackedSet = new Set(tracked);
  const allowUntracked = /^(docs|tools|deploy|server|assets|kit-documentacion|\.github)\//;
  const seen = new Set();
  const out = [];
  for (const rel of all) {
    if (seen.has(rel)) continue;
    if (rel.startsWith('docs/export/')) continue;
    if (!trackedSet.has(rel) && !allowUntracked.test(rel)) continue;
    if (rel.startsWith('node_modules/') || rel.startsWith('rust-backend/target/') || rel.startsWith('.work/')) continue;
    if (!fs.existsSync(path.join(ROOT, rel))) continue;
    seen.add(rel);
    out.push(rel);
  }
  return out.sort((a, b) => a.localeCompare(b, 'es'));
}

const TIPO_POR_EXT = {
  '.js': 'Código JS', '.mjs': 'Código JS', '.ts': 'Código TS', '.css': 'Estilos', '.html': 'HTML', '.rs': 'Código Rust',
  '.py': 'Script Python', '.sh': 'Script shell', '.ps1': 'Script PowerShell', '.yml': 'YAML', '.yaml': 'YAML',
  '.json': 'Datos JSON', '.md': 'Documento Markdown', '.txt': 'Documento texto', '.toml': 'Config TOML',
  '.glb': 'Activo 3D', '.blend': 'Escena Blender', '.mp4': 'Video', '.webm': 'Video', '.jpg': 'Imagen', '.jpeg': 'Imagen',
  '.png': 'Imagen', '.webp': 'Imagen', '.ico': 'Icono', '.gs': 'Legado Apps Script', '.db': 'Base SQLite', '.lock': 'Lockfile'
};

const EXACT = {
  'index.html': ['Planta Baja / Torres', 'SPA monolítica', 'Aplicación SPA completa: HTML, CSS y JS con router, vistas, modales, shim de RPC y carga de assets.', ['/api/rpc/*', '/api/media/*', 'assets/academia/*', 'assets/characters/*']],
  'README.md': ['Documentación', 'Documento Markdown', 'Descripción operativa del CRM, arranque, estructura, despliegue, Academia y kit de documentación.', ['docs/README.md']],
  'package.json': ['Configuración', 'Datos JSON', 'Manifiesto Node y scripts npm (start, academia:build, academia:auditar, academia:watch).', ['server/server.js', 'tools/academia/*']],
  '.env.example': ['Configuración', 'Variables de entorno', 'Plantilla de variables para /etc/fundaserinco.env (HOST, PORT, DB_PATH, AUTH_SECRET, etc.); sin secretos reales.', ['server/server-node.js', 'rust-backend/src/config.rs']],
  '.gitignore': ['Configuración', 'Git', 'Reglas de archivos ignorados por Git.', ['Git']],
  '.gitattributes': ['Configuración', 'Git', 'Atributos de línea y archivos del repositorio.', ['Git']],
  '.nojekyll': ['Configuración', 'GitHub Pages', 'Marcador para publicar archivos estáticos sin procesamiento Jekyll.', ['Despliegue']],
  '.clasp.example.json': ['Legado Apps Script', 'Configuración', 'Ejemplo de configuración de clasp para el proyecto histórico de Apps Script.', ['src/*']],
  '.claspignore': ['Legado Apps Script', 'Configuración', 'Reglas de exclusión para clasp del proyecto histórico.', ['src/*']],

  'server/server.js': ['Infraestructura / Arranque', 'Código JS', 'Lanzador reversible: si existe rust-bin/fundaserinco-rust ejecuta Rust; si no o FUNDASERINCO_ENGINE=node, ejecuta server-node.js. Reenvía SIGTERM/SIGINT.', ['rust-bin/fundaserinco-rust', 'server/server-node.js', 'systemd fundaserinco.service']],
  'server/server-node.js': ['Portería / Sótano (Node)', 'Código JS', 'Servidor HTTP Node: salud, sesión, login/logout, webhooks, estáticos, /api/files, /api/media, /api/demos y gate /api/rpc con permisos.', ['server/api.js', 'server/db.js', 'server/auth.js', 'server/users.js']],
  'server/api.js': ['Sótano (Node)', 'Código JS', 'Métodos RPC del CRM y lógica de dominio del motor Node (≈351 funciones incluidas auxiliares): clientes, cartera, pipeline, cotizaciones, agenda, IA, demos, informes, legal, biblioteca, etc.', ['server/db.js', 'server/ai.js', 'server/demos.js', 'server/insights.js', 'server/users.js']],
  'server/db.js': ['Sótano / Persistencia', 'Código JS', 'Esquema SQLite (node:sqlite), seeds, migraciones, dropLegacyLogistics y seedAcademiaLibrary.', ['SQLite crm.db', 'server/media/academia-library.json']],
  'server/users.js': ['Portería / Permisos', 'Código JS', 'Usuarios, roles, permisos por rol y usuario, hash scrypt, contraseñas provisionales AES-256-GCM, METHOD_RULES y sembrado de super usuario.', ['SQLite users/role_permissions', 'server/auth.js', 'server/server-node.js']],
  'server/auth.js': ['Portería', 'Código JS', 'Firma y verificación HMAC-SHA256 del token lg_session y rate limit de intentos de login.', ['server/server-node.js', 'server/users.js']],
  'server/ai.js': ['Integración IA', 'Código JS', 'Proveedores de IA configurables (DeepSeek, OpenAI, Anthropic, Kimi, Qwen), selección por tarea, modelos y bucle runAgent.', ['APIs de IA', 'server/api.js']],
  'server/demos.js': ['Torre Demos / VozIA', 'Código JS', 'Catálogo de demos, proxy VozIA/ElevenLabs/DeepSeek, integración ElevenLabs Agents/Twilio y configuración del demo.', ['server/demos/vozia/index.html', 'APIs externas', 'server/api.js']],
  'server/insights.js': ['Integración IA', 'Código JS', 'Construye el contexto agregado de la cartera para el estudio de mercado con IA (sin datos personales directos).', ['server/api.js', 'server/ai.js']],
  'server/legal.js': ['Torre Jurídico', 'Código JS', 'Textos legales de privacidad y eliminación de datos.', ['/api/privacidad', '/api/eliminacion-de-datos']],
  'server/meta.js': ['Integración Meta', 'Código JS', 'Integración Meta / WhatsApp: configuración, plantillas, mensajes y webhooks.', ['APIs Meta', 'server/api.js']],
  'server/email.js': ['Comunicaciones', 'Código JS', 'Correo SMTP: configuración, bandeja, plantillas, eventos y envíos.', ['SMTP', 'server/api.js']],
  'server/transaccional.js': ['Comunicaciones', 'Código JS', 'Plantillas transaccionales para correos y mensajes.', ['server/email.js']],
  'server/activitylog.js': ['Auditoría', 'Código JS', 'Registro de navegación/actividad y acciones; consulta para el super usuario.', ['SQLite activity_log', 'server/server-node.js']],
  'server/loginlog.js': ['Auditoría', 'Código JS', 'Registro y clasificación de intentos de login con nivel de riesgo.', ['SQLite login_log', 'server/server-node.js']],
  'server/csvimport.js': ['Torre Importar', 'Código JS', 'Parseo y previsualización de CSV para importación.', ['server/api.js']],
  'server/png.js': ['Soporte', 'Código JS', 'Procesamiento de imágenes/avatares PNG.', ['server/api.js']],
  'server/voice.js': ['Integración IA / Voz', 'Código JS', 'Utilidades de configuraciones de voz y transcripción.', ['APIs de voz', 'server/api.js']],
  'server/ops.js': ['Operación', 'Código JS', 'Utilidades de operación/administración usadas por la API.', ['server/api.js']],
  'server/guia-publicacion.html': ['Documentación', 'HTML', 'Guía de publicación servida en /api/guia-publicacion.', ['server/server-node.js']],
  'server/demos/vozia/index.html': ['Torre Demos / VozIA', 'HTML', 'Interfaz del demo VozIA integrado (llamada real, transcripción, análisis e historial).', ['server/demos.js', 'APIs externas']],
  'server/seed/brand.json': ['Datos iniciales', 'Datos JSON', 'Semilla de marca/etapas de pipeline; solo se aplica con base vacía.', ['server/db.js']],
  'server/seed/settings.json': ['Datos iniciales', 'Datos JSON', 'Ajustes iniciales de marca y cuotas; solo con base vacía.', ['server/db.js']],
  'server/seed/accounts.json': ['Datos iniciales', 'Datos JSON', 'Cuentas iniciales vacías a propósito.', ['server/db.js']],
  'server/ops/fundaserinco-crm-backup.sh': ['Operación / Respaldos', 'Script shell', 'Respaldo diario local de SQLite con .backup, integrity_check, compresión gzip, SHA-256 y retención de 14 días en /var/lib/fundaserinco/backups.', ['/var/lib/fundaserinco/crm.db', 'systemd timer fundaserinco-crm-backup.timer']],
  'server/ops/fundaserinco-crm-backup.service': ['Operación / Respaldos', 'Unidad systemd', 'Unidad oneshot que ejecuta el script de respaldo local como usuario fundaserinco.', ['server/ops/fundaserinco-crm-backup.sh']],
  'server/ops/fundaserinco-crm-backup.timer': ['Operación / Respaldos', 'Timer systemd', 'Timer diario 04:00 UTC del respaldo local (persistente).', ['server/ops/fundaserinco-crm-backup.service']],
  'server/ops/fundaserinco-crm-backup-offsite.sh': ['Operación / Respaldos', 'Script shell', 'Copia los respaldos locales a un destino externo con rclone; configuración en /etc/fundaserinco/offsite.env.', ['rclone', 'server/ops/fundaserinco-crm-backup.sh']],
  'server/ops/fundaserinco-crm-backup-offsite.service': ['Operación / Respaldos', 'Unidad systemd', 'Unidad oneshot de copia externa de respaldos.', ['server/ops/fundaserinco-crm-backup-offsite.sh']],
  'server/ops/fundaserinco-crm-backup-offsite.timer': ['Operación / Respaldos', 'Timer systemd', 'Timer diario 04:15 UTC de copia externa de respaldos.', ['server/ops/fundaserinco-crm-backup-offsite.service']],

  'assets/academia/academia.js': ['Torre Material de apoyo / Academia', 'Código JS', 'Núcleo de la Academia: carga de datos, biblioteca, rutas comercial y Marketing, progreso en localStorage, contenedor de juegos y 3D.', ['App', '/api/media/academia-data.json', '/api/media/academia-library.json', 'assets/academia/academia-juegos.js']],
  'assets/academia/academia-juegos.js': ['Torre Academia / Juegos', 'Código JS', 'Implementa los 8 juegos de habilidad y el chat con cliente IA (academiaChat) con respaldo local.', ['academia.js', 'App.api("academiaChat")', 'localStorage']],
  'assets/academia/academia3d.js': ['Torre Academia / 3D', 'Código JS', 'Escenas 3D del estudio y la sala con Three.js y GLB propios.', ['server/media/academia-estudio.glb', 'server/media/academia-sala.glb', 'Three.js']],
  'assets/academia/academia.css': ['Torre Academia / UI', 'Estilos', 'Estilos base de la Academia y sus pestañas/vistas.', ['index.html']],
  'assets/academia/academia-juegos.css': ['Torre Academia / UI', 'Estilos', 'Estilos de los juegos de habilidad, selector de ruta y responsive.', ['index.html']],
  'assets/characters/characters.js': ['Torre Ingenieros 3D', 'Código JS', 'Catálogo, vista y estado de selección/personalización de ingenieros 3D.', ['localStorage', 'assets/characters/characters3d.js']],
  'assets/characters/characters3d.js': ['Torre Ingenieros 3D', 'Código JS', 'Escena Three.js de ingenieros 3D con luces, animaciones y SkeletonHelper.', ['server/media/ingeniero*.glb']],
  'assets/characters/characters.css': ['Torre Ingenieros 3D', 'Estilos', 'Estilos de la pantalla de personajes.', ['index.html']],

  'tools/academia/build-library.js': ['Academia / Producción', 'Código JS', 'Compila tools/academia/materiales/*.md en server/media/academia-library.json y valida metadatos.', ['server/media/academia-library.json']],
  'tools/academia/build-data.js': ['Academia / Producción', 'Código JS', 'Valida y compila rutas, quiz, negociación y juegos en server/media/academia-data.json.', ['server/media/academia-data.json']],
  'tools/academia/auditoria.js': ['Academia / Mejora continua', 'Código JS', 'Auditor automático de materiales, cobertura, rutas y juegos; genera reporte e historial y soporta --watch.', ['server/media/academia-auditoria.json', '.github/workflows/academia-audit.yml']],
  'tools/academia/ruta-content.js': ['Academia / Datos', 'Código JS', 'Define los 7 módulos de la Ruta Comercial.', ['assets/academia/academia.js']],
  'tools/academia/ruta-marketing-content.js': ['Academia / Datos', 'Código JS', 'Define los 5 módulos de la Ruta de Marketing.', ['assets/academia/academia.js']],
  'tools/academia/quiz-content.js': ['Academia / Datos', 'Código JS', 'Banco de 60 preguntas del juego ¿Quién quiere ser millonario?', ['assets/academia/academia.js']],
  'tools/academia/negociacion-content.js': ['Academia / Datos', 'Código JS', 'Escenarios de los 8 sectores de la Sala de negociación.', ['assets/academia/academia.js']],
  'tools/academia/detective-match-content.js': ['Academia / Datos', 'Código JS', 'Casos de Detective del cliente y tableros de Match Fundaserinco.', ['assets/academia/academia-juegos.js']],
  'tools/academia/objeciones-prometo-propuesta-content.js': ['Academia / Datos', 'Código JS', 'Objeciones, afirmaciones de promesas y escenarios de propuesta.', ['assets/academia/academia-juegos.js']],
  'tools/academia/crisis-chat-content.js': ['Academia / Datos', 'Código JS', 'Casos de Sala de crisis y escenarios/pistas del chat con cliente.', ['assets/academia/academia-juegos.js']],
  'tools/parity_node_rust.py': ['Calidad / Migración', 'Script Python', 'Arnés de paridad funcional Node/Rust documentado en el plan de migración.', ['server/server-node.js', 'rust-backend']],
  'tools/importar-base-maestra.js': ['Importación', 'Código JS', 'Importador de la base maestra de clientes.', ['server/data', 'tools/leer-xlsx.py']],
  'tools/leer-xlsx.py': ['Importación', 'Script Python', 'Lectura del Excel histórico de la base maestra.', ['tools/importar-base-maestra.js']],
  'tools/check-meta-token.js': ['Integración Meta', 'Código JS', 'Utilidad de verificación de token de Meta.', ['server/meta.js']],
  'tools/seed-manual-shots.js': ['Documentación / Manual', 'Código JS', 'Utilidad para sembrar capturas del manual de usuario.', ['docs/manual-usuario']],
  'tools/build_city_limits.py': ['Herramientas / 3D', 'Script Python', 'Genera límites de ciudades para el mapa 3D.', ['src/UsCityLimits.html', 'blender']],
  'tools/build_city_towers.py': ['Herramientas / 3D', 'Script Python', 'Genera torres/edificios de ciudades para el mapa 3D.', ['blender/city-towers.glb']],
  'tools/embed_city_towers.py': ['Herramientas / 3D', 'Script Python', 'Incrusta datos de torres de ciudades en el HTML del mapa.', ['src/CityTowersModel.html']],
  'tools/docs/construir-artefacto.js': ['Documentación / Exportación', 'Código JS', 'Genera docs/export/documentacion-interactiva.html con ARCHIVOS y ESTRUCTURA reales, figuras y modal.', ['docs/export/documentacion-interactiva.html', 'docs/01..06']],
  'tools/blender/academia/build_escenas.py': ['Herramientas / 3D', 'Script Python', 'Script Blender 5.3 que genera las escenas GLB academia-estudio y academia-sala.', ['server/media/academia-estudio.glb', 'server/media/academia-sala.glb']],

  'deploy/deploy.sh': ['Infraestructura / Despliegue', 'Script shell', 'Despliegue en el servidor: git fetch, reset --hard origin/main y reinicio de systemd solo si cambió el commit.', ['systemd fundaserinco.service', 'GitHub origin/main']],
  'deploy/build-rust-musl.sh': ['Infraestructura / Despliegue', 'Script shell', 'Compilación reproducible del binario Linux musl con cargo-zigbuild y verificación SHA-256.', ['rust-backend/Cargo.toml', 'rust-bin/fundaserinco-rust']],
  'deploy/fundaserinco.service': ['Infraestructura / Despliegue', 'Unidad systemd', 'Unidad de producción: node /opt/fundaserinco/server/server.js con EnvironmentFile /etc/fundaserinco.env.', ['server/server.js']],
  'deploy/fundaserinco-rust.service': ['Infraestructura / Despliegue', 'Unidad systemd', 'Unidad de referencia para ejecutar Rust como servicio independiente (runbook).', ['rust-bin/fundaserinco-rust']],
  'deploy/fundaserinco-deploy.service': ['Infraestructura / Despliegue', 'Unidad systemd', 'Unidad oneshot del timer de auto-despliegue.', ['deploy/deploy.sh']],
  'deploy/fundaserinco-deploy.timer': ['Infraestructura / Despliegue', 'Timer systemd', 'Timer que revisa origin/main cada 2 minutos.', ['deploy/deploy.sh']],
  'deploy/nginx-fundaserinco.conf': ['Infraestructura / Despliegue', 'Configuración Nginx', 'Proxy HTTPS a 127.0.0.1:8787 y estáticos.', ['Nginx', 'server/server.js']],
  'deploy/enable-tls.sh': ['Infraestructura / Despliegue', 'Script shell', 'Habilitación de HTTPS con Let\'s Encrypt.', ['Nginx']],
  'deploy/setup-hetzner.sh': ['Infraestructura / Despliegue', 'Script shell', 'Preparación inicial del servidor Hetzner.', ['VPS Hetzner']],
  'deploy/README.md': ['Infraestructura / Despliegue', 'Documento Markdown', 'Pasos de DNS, primer push, secrets, preparación del servidor y HTTPS.', ['deploy/*']],

  '.github/workflows/deploy.yml': ['CI/CD', 'YAML', 'Workflow opcional de despliegue a Hetzner si existen secrets.', ['deploy/deploy.sh']],
  '.github/workflows/academia-audit.yml': ['CI/CD', 'YAML', 'Auditoría de Academia en push/semanal con umbral 80/100 y artefacto JSON.', ['tools/academia/auditoria.js']]
};

const RUST_DESC = {
  accounts: ['Clientes y cuentas: lista, detalle, alta, edición, eliminación, direcciones y comentarios.'],
  activity_log: ['Registro de navegación/actividad y consulta de logs para el super usuario.'],
  admin_ops: ['Operación administrativa: ajustes, modo de operación, datos demo y auditoría.'],
  agenda: ['Agenda de reuniones, sala LiveKit, invitados, asistencia y configuración.'],
  ai_async: ['Procesamiento asíncrono de tareas de IA/audio.'],
  ai_core: ['Núcleo de IA: proveedores, modelos, llamadas de texto, test y extracción.'],
  ai_extra: ['Extensión de IA: agente, academiaChat, transcripción y utilidades.'],
  ai_ops: ['Cuotas, límites y operación de IA.'],
  ai_tools: ['Herramientas que el agente IA puede ejecutar sobre el CRM.'],
  analytics: ['Analítica, dashboards, ventas y alcances.'],
  api: ['Salud, versión y bootstrap de la API.'],
  attachments: ['Adjuntos: subida, descarga, metadatos y autorización.'],
  audit: ['Registro de auditoría de acciones.'],
  auth: ['Autenticación: cookie lg_session, tokens y rate limit.'],
  chats: ['Conversaciones, notificaciones y utilidades de chat.'],
  config: ['Configuración de entorno: HOST, PORT, DB_PATH, FILES_DIR, AUTH_SECRET, CRM_ROOT.'],
  content: ['Proyectos y biblioteca (Material de apoyo); incluye siembra de Academia.'],
  db: ['Conexión SQLite (Mutex) y PRAGMAs WAL, foreign_keys y busy_timeout.'],
  demos: ['Catálogo de Demos y proxy VozIA/ElevenLabs/DeepSeek.'],
  email: ['Correo: configuración, bandeja, plantillas, eventos y envíos.'],
  error: ['Tipo de error de aplicación y respuestas de error.'],
  legal: ['Documentos legales, privacidad y eliminación de datos.'],
  login_log: ['Registro de intentos de inicio de sesión.'],
  main: ['Servidor Axum: rutas HTTP, sesión, login/logout, estáticos, media, files y arranque.'],
  meta_ads: ['Meta Ads y datos asociados.'],
  meta_ops: ['Meta/WhatsApp: configuración, plantillas, mensajes y webhooks.'],
  password_reset: ['Solicitud y proceso de recuperación de contraseña.'],
  pipeline: ['Pipeline: oportunidades Redes y seguimiento de clientes.'],
  portfolio: ['Cartera: asignaciones, alcance y gestión de clientes.'],
  quotes: ['Cotizaciones: listado, creación, ítems, borradores y envío.'],
  reports: ['Informes y exportaciones.'],
  rpc: ['Registro IMPLEMENTED (144 métodos), allowed() y despacho RPC.'],
  settings: ['Lectura/escritura de ajustes y utilidades de configuración.'],
  smtp: ['Cliente SMTP para envío de correo.'],
  state: ['Estado compartido de la aplicación (AppState).'],
  states: ['Estados compartidos de UI (app_state) con control de permisos.'],
  user_admin: ['Administración de usuarios, roles, avatares, temas y contraseñas.'],
  users: ['Modelo de usuarios, permisos, scrypt, perfiles públicos y sesión.'],
  util: ['Utilidades comunes (fechas, conversiones, helpers).'],
  webhooks: ['Recepción y verificación de webhooks Meta/WhatsApp.']
};

const MEDIA_EXACT = {
  'server/media/academia-data.json': ['Academia / Datos', 'Datos JSON', 'Datos compilados de rutas, quiz, negociación y juegos de Academia.', ['assets/academia/academia.js', 'assets/academia/academia-juegos.js']],
  'server/media/academia-library.json': ['Academia / Datos', 'Datos JSON', '36 materiales de biblioteca de Academia compilados desde tools/academia/materiales/*.md.', ['assets/academia/academia.js', 'server/db.js', 'rust-backend/src/content.rs']],
  'server/media/academia-auditoria.json': ['Academia / Calidad', 'Datos JSON', 'Último reporte e historial de auditoría de Academia (generado por tools/academia/auditoria.js).', ['tools/academia/auditoria.js', '.github/workflows/academia-audit.yml']],
  'server/media/academia-estudio.glb': ['Medios / Academia 3D', 'Activo 3D', 'Escena 3D del estudio de Academia generada con Blender.', ['assets/academia/academia3d.js']],
  'server/media/academia-sala.glb': ['Medios / Academia 3D', 'Activo 3D', 'Escena 3D de la sala de Academia generada con Blender.', ['assets/academia/academia3d.js']],
  'server/media/mapa-colombia.glb': ['Medios / Mapa', 'Activo 3D', 'Mapa 3D de Colombia para Ventas y alcances.', ['index.html', 'src/ColombiaMap.html']],
  'server/media/ingeniero.glb': ['Medios / Personajes 3D', 'Activo 3D', 'Modelo del ingeniero El Constructor con rig y clips.', ['assets/characters/characters3d.js']],
  'server/media/ingeniero-trazador.glb': ['Medios / Personajes 3D', 'Activo 3D', 'Modelo 3D del ingeniero El Trazador.', ['assets/characters/characters3d.js']],
  'server/media/ingeniero-nucleo.glb': ['Medios / Personajes 3D', 'Activo 3D', 'Modelo 3D del ingeniero El Núcleo.', ['assets/characters/characters3d.js']],
  'server/media/ingeniero-estratega.glb': ['Medios / Personajes 3D', 'Activo 3D', 'Modelo 3D del ingeniero El Estratega.', ['assets/characters/characters3d.js']],
  'server/media/rail-glass-orb.glb': ['Medios / 3D', 'Activo 3D', 'Modelo decorativo de orbe de vidrio.', ['index.html']],
  'server/media/soldador.glb': ['Medios / 3D', 'Activo 3D', 'Modelo 3D de soldador.', ['index.html']],
  'server/media/fondo-app.mp4': ['Medios / Fondos', 'Video', 'Video de fondo opcional del CRM (finca).', ['index.html', 'server/server-node.js']],
  'server/media/fondo-app.jpg': ['Medios / Fondos', 'Imagen', 'Imagen de fondo opcional del CRM.', ['index.html']],
  'server/media/login-panel-fondo.jpg': ['Medios / Login', 'Imagen', 'Fotografía de la finca cafetera para el panel de acceso.', ['index.html']],
  'server/media/casa-finca.webp': ['Medios / Login', 'Imagen', 'Recorte de la casa de la finca para el acceso.', ['index.html']],
  'server/media/ingeniero-liana.webp': ['Medios / Login', 'Imagen', 'Recorte del ingeniero colgado de una liana para el acceso.', ['index.html']],
  'server/media/vozia-fondo-bonsai.webp': ['Medios / Demos', 'Imagen', 'Fondo visual del demo VozIA.', ['server/demos/vozia/index.html']],
  'server/media/vozia-logo-transparente.webp': ['Medios / Demos', 'Imagen', 'Logo del demo VozIA.', ['server/demos/vozia/index.html']]
};

function tituloMarkdown(rel) {
  try {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').slice(0, 4000);
    const m = /^#\s+(.+)$/m.exec(raw);
    return m ? m[1].trim() : path.basename(rel, path.extname(rel));
  } catch (err) { return path.basename(rel); }
}

function describe(rel) {
  if (EXACT[rel]) {
    const [torre, tipo, explica, conecta] = EXACT[rel];
    return { torre, tipo, explica, conecta };
  }
  if (MEDIA_EXACT[rel]) {
    const [torre, tipo, explica, conecta] = MEDIA_EXACT[rel];
    return { torre, tipo, explica, conecta };
  }
  const ext = path.extname(rel).toLowerCase();
  const base = path.basename(rel);

  if (rel.startsWith('docs/export/imagenes/')) {
    return { torre: 'Documentación / Exportación', tipo: 'Figura SVG', explica: 'Figura vectorial usada por documentacion-interactiva.html: ' + base + '.', conecta: ['docs/export/documentacion-interactiva.html'] };
  }
  if (rel.startsWith('docs/postas/')) {
    return { torre: 'Documentación / Postas', tipo: 'Posta Markdown', explica: 'Posta inmutable del hito: ' + tituloMarkdown(rel) + '.', conecta: ['docs/06-scrum-y-trazabilidad.md'] };
  }
  if (rel.startsWith('docs/manual-usuario/')) {
    return { torre: 'Documentación histórica', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Recurso del manual de usuario histórico (referencia, no documentación canónica nueva).', conecta: ['docs/manual-usuario/MANUAL-USUARIO.html'] };
  }
  if (rel.startsWith('docs/') && (ext === '.md' || ext === '.txt')) {
    const canonica = /^docs\/0[1-6]-/.test(rel) || rel === 'docs/README.md';
    return {
      torre: canonica ? 'Documentación canónica' : 'Documentación histórica',
      tipo: ext === '.md' ? 'Documento Markdown' : 'Documento texto',
      explica: (canonica ? 'Documento canónico: ' : 'Documento histórico de referencia: ') + tituloMarkdown(rel) + '.',
      conecta: ['docs/README.md', 'docs/06-scrum-y-trazabilidad.md']
    };
  }
  if (rel.startsWith('docs/preview.html')) {
    return { torre: 'Documentación histórica', tipo: 'HTML', explica: 'Visor HTML histórico del proyecto original (referencia).', conecta: ['docs/'] };
  }
  if (rel.startsWith('kit-documentacion/')) {
    const reconstruido = /anexo-02|anexo-03/.test(rel);
    return { torre: 'Kit de documentación', tipo: 'Documento Markdown', explica: tituloMarkdown(rel) + (reconstruido ? ' (reconstrucción de trabajo; original no recibido).' : '.'), conecta: ['docs/README.md', 'docs/01..06'] };
  }
  if (rel.startsWith('tools/academia/materiales/')) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const idm = /^id:\s*(MAT-CAP-\d{2})\s*$/m.exec(raw);
    const tm = /^titulo:\s*(.+)\s*$/m.exec(raw);
    return { torre: 'Academia / Materiales', tipo: 'Material Markdown', explica: (idm ? idm[1] + ' · ' : '') + (tm ? tm[1].trim() : base), conecta: ['tools/academia/build-library.js', 'server/media/academia-library.json', 'assets/academia/academia.js'] };
  }
  if (rel.startsWith('tools/academia/')) {
    return { torre: 'Academia / Producción', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Herramienta o dato de Academia: ' + base + '.', conecta: ['server/media/academia-*.json', 'assets/academia/*'] };
  }
  if (rel.startsWith('tools/blender/') || rel.startsWith('tools/blender/constructor/')) {
    return { torre: 'Herramientas / 3D', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Script o recurso de Blender para activos 3D: ' + base + '.', conecta: ['server/media/*.glb', 'blender/'] };
  }
  if (rel.startsWith('tools/')) {
    return { torre: 'Herramientas', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Utilidad del proyecto: ' + base + '.', conecta: ['tools/'] };
  }
  if (rel.startsWith('rust-backend/src/legal/')) {
    return { torre: 'Torre Jurídico', tipo: 'HTML', explica: 'Plantilla legal servida por el motor Rust: ' + base + '.', conecta: ['rust-backend/src/legal.rs'] };
  }
  if (rel.startsWith('rust-backend/src/') && ext === '.rs') {
    const name = base.replace(/\.rs$/, '');
    const d = RUST_DESC[name];
    return { torre: 'Sótano (Rust)', tipo: 'Código Rust', explica: d ? d[0] : 'Módulo Rust del backend: ' + base + '.', conecta: ['rust-backend/src/rpc.rs', 'rust-backend/src/db.rs'] };
  }
  if (rel.startsWith('rust-backend/')) {
    return { torre: 'Sótano (Rust)', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Configuración/lockfile del backend Rust: ' + base + '.', conecta: ['rust-backend/src/main.rs'] };
  }
  if (rel.startsWith('server/demos/')) {
    return { torre: 'Torre Demos / VozIA', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Recurso del demo VozIA: ' + base + '.', conecta: ['server/demos.js'] };
  }
  if (rel.startsWith('server/ops/')) {
    return { torre: 'Operación / Respaldos', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Script/unidad de operación y respaldo: ' + base + '.', conecta: ['/var/lib/fundaserinco/backups', 'systemd'] };
  }
  if (rel.startsWith('server/seed/')) {
    return { torre: 'Datos iniciales', tipo: 'Datos JSON', explica: 'Semilla de datos iniciales: ' + base + '.', conecta: ['server/db.js'] };
  }
  if (rel.startsWith('server/assets/')) {
    return { torre: 'Medios / Servidor', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Activo estático servido por el servidor: ' + base + '.', conecta: ['server/server-node.js'] };
  }
  if (rel.startsWith('server/media/')) {
    const torre = ext === '.glb' ? 'Medios / 3D' : (ext === '.mp4' ? 'Medios / Video' : (ext === '.json' ? 'Medios / Datos estáticos' : 'Medios / Imágenes'));
    const expl = ext === '.glb' ? 'Modelo 3D GLB servido en /api/media: ' + base + '.'
      : ext === '.mp4' ? 'Video de medios servido en /api/media: ' + base + '.'
      : ext === '.json' ? 'Datos estáticos servidos en /api/media: ' + base + '.'
      : 'Imagen de medios servida en /api/media: ' + base + '.';
    return { torre, tipo: TIPO_POR_EXT[ext] || 'Activo', explica: expl, conecta: ['/api/media/' + base] };
  }
  if (rel.startsWith('server/') && ext === '.js') {
    return { torre: 'Sótano (Node)', tipo: 'Código JS', explica: 'Módulo Node de apoyo: ' + base + '.', conecta: ['server/api.js', 'server/server-node.js'] };
  }
  if (rel.startsWith('assets/academia/')) {
    return { torre: 'Torre Material de apoyo / Academia', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Activo de Academia: ' + base + '.', conecta: ['index.html', 'assets/academia/academia.js'] };
  }
  if (rel.startsWith('assets/characters/')) {
    return { torre: 'Torre Ingenieros 3D', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Activo de la torre de personajes 3D: ' + base + '.', conecta: ['assets/characters/characters.js'] };
  }
  if (rel.startsWith('assets/brand/') || rel.startsWith('assets/logo ')) {
    return { torre: 'Identidad / Marca', tipo: TIPO_POR_EXT[ext] || 'Activo', explica: 'Activo de marca Fundaserinco: ' + base + '.', conecta: ['index.html', 'assets/brand/*'] };
  }
  if (rel.startsWith('src/')) {
    return { torre: 'Legado Apps Script', tipo: TIPO_POR_EXT[ext] || 'Legado', explica: 'Código histórico de Google Apps Script: ' + base + '; no se usa en producción.', conecta: ['Ninguna (legado)'] };
  }
  if (rel.startsWith('blender/')) {
    return { torre: 'Medios / 3D', tipo: TIPO_POR_EXT[ext] || 'Activo', explica: 'Recurso 3D/Blender: ' + base + '.', conecta: ['tools/blender', 'server/media/*.glb'] };
  }
  if (rel.startsWith('docs/export/imagenes/')) {
    return { torre: 'Documentación / Exportación', tipo: 'Figura', explica: 'Figura del artefacto interactivo: ' + base + '.', conecta: ['docs/export/documentacion-interactiva.html'] };
  }
  if (!rel.includes('/') && /\.(glb|blend)$/i.test(rel)) {
    return { torre: 'Medios / 3D', tipo: TIPO_POR_EXT[ext] || 'Activo', explica: 'Activo 3D/escena editable en la raíz del repositorio: ' + base + '.', conecta: ['server/media', 'blender/'] };
  }
  return { torre: 'Sin clasificar', tipo: TIPO_POR_EXT[ext] || 'Archivo', explica: 'Archivo del repositorio: ' + base + '. Descripción detallada: [Pendiente / No verificado].', conecta: [] };
}

function buildTree(paths) {
  const root = { tipo: 'dir', hijos: Object.create(null) };
  for (const p of paths) {
    const parts = p.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const name = parts[i];
      if (!Object.prototype.hasOwnProperty.call(node.hijos, name)) node.hijos[name] = { tipo: 'dir', hijos: Object.create(null) };
      node = node.hijos[name];
    }
    node.hijos[parts[parts.length - 1]] = { tipo: 'archivo', ruta: p };
  }
  return root;
}

/* ------------------------------------------------------------------ */
/* Fichas por Torre                                                    */
/* ------------------------------------------------------------------ */
const TORRES = [
  {
    nombre: 'Planta Baja · App SPA', clase: 'b-planta',
    proposito: 'Enrutar entre las 22 vistas del CRM, renderizar la interfaz y centralizar la llamada a la API.',
    archivos: ['index.html', 'assets/brand/*'],
    ciclo: 'App.boot() al cargar; App.render()/vistas y App.after por vista; delegación App.on(data-act).',
    depende: ['Sótano vía App.api()/fetch → /api/rpc/{método}', 'Portería: sesión /api/session'],
    deudas: ['[Deuda técnica: acoplamiento lateral] index.html (~1,57 MB) concentra Planta Baja y Torres.', 'Sin destroy global de vistas.']
  },
  {
    nombre: 'Torre Material de apoyo · Academia', clase: 'b-torre',
    proposito: 'Biblioteca de 36 materiales, ruta comercial (7 cartillas), ruta de Marketing (5), sala de 10 juegos y progreso del equipo.',
    archivos: ['assets/academia/academia.js', 'assets/academia/academia.css', 'server/media/academia-library.json', 'server/media/academia-data.json', 'tools/academia/*'],
    ciclo: 'window.Academia · alListo() al abrir Material de apoyo; carga JSON; render de pestañas y contenedores de juego.',
    depende: ['App (runtime global)', '/api/media/academia-*.json', 'localStorage por usuario', 'RPC libraryData (biblioteca CRM)'],
    deudas: ['Progreso en localStorage (no viaja entre dispositivos).', 'Contenido requiere rebuild JSON y siembra en DB.']
  },
  {
    nombre: 'Torre Juegos de Academia', clase: 'b-torre',
    proposito: '8 juegos de habilidad y chat con cliente IA con retroalimentación y evaluación; refuerzan el aprendizaje comercial y de Marketing.',
    archivos: ['assets/academia/academia-juegos.js', 'assets/academia/academia-juegos.css', 'tools/academia/*-content.js'],
    ciclo: 'g.abrir() → g.iniciar() → g.actualizar()/html() → g.detener(); timers y tokens de chat se limpian al salir.',
    depende: ['academia.js (window.Academia._)', 'App.api("academiaChat") con fallback local', 'localStorage'],
    deudas: ['Acoplamiento al runtime global App.', 'Heurística de evaluación del chat es local y aproximada.']
  },
  {
    nombre: 'Torre Academia 3D', clase: 'b-torre',
    proposito: 'Escenas 3D propias del estudio y la sala de negociación con Three.js.',
    archivos: ['assets/academia/academia3d.js', 'server/media/academia-estudio.glb', 'server/media/academia-sala.glb', 'tools/blender/academia/build_escenas.py'],
    ciclo: 'Módulo Three.js; activar3D() cuando el juego lo requiere; parar3D() libera.',
    depende: ['App / eventos de juego', 'Three.js', 'GLB servidos por /api/media'],
    deudas: ['Dependencia de WebGL/Three.js; fallback CSS cubre la interfaz.']
  },
  {
    nombre: 'Torre Ingenieros 3D', clase: 'b-torre',
    proposito: 'Selección y personalización del ingeniero 3D del CRM.',
    archivos: ['assets/characters/characters.js', 'assets/characters/characters3d.js', 'assets/characters/characters.css', 'server/media/ingeniero*.glb'],
    ciclo: 'Carga de catálogo y GLB; render de tarjetas y escena; guarda selección en localStorage.',
    depende: ['App', 'Three.js', 'server/media/ingeniero*.glb', 'localStorage'],
    deudas: ['Limpieza de render 3D al salir: [Pendiente / No verificado].']
  },
  {
    nombre: 'Sótano principal · Rust', clase: 'b-sotano',
    proposito: 'Motor principal en producción: 144 métodos RPC, permisos por método, lógica de dominio y persistencia SQLite.',
    archivos: ['rust-backend/src/main.rs', 'rust-backend/src/rpc.rs', 'rust-backend/src/*.rs', 'rust-bin/fundaserinco-rust'],
    ciclo: 'Arranque por systemd/lanzador; abre SQLite con Mutex; ejecuta siembra de Academia; atiende rutas HTTP.',
    depende: ['SQLite crm.db', 'Servicios externos configurables', 'Variables de entorno /etc/fundaserinco.env'],
    deudas: ['Binario se compila y sube aparte del repo (deploy/build-rust-musl.sh ayuda, pero no está integrado en CI).', 'Paridad Node/Rust depende de arnés manual.']
  },
  {
    nombre: 'Sótano de respaldo · Node.js', clase: 'b-sotano',
    proposito: 'Motor original preservado para reversa inmediata si falla Rust.',
    archivos: ['server/server-node.js', 'server/api.js', 'server/db.js', 'server/users.js', 'server/auth.js'],
    ciclo: 'Se ejecuta solo si falta el binario Rust o FUNDASERINCO_ENGINE=node.',
    depende: ['SQLite crm.db', 'node:sqlite (Node >= 22)'],
    deudas: ['Doble implementación que mantener en paridad.', 'server/api.js concentra cientos de funciones.']
  },
  {
    nombre: 'Portería · autenticación y permisos', clase: 'b-porteria',
    proposito: 'Autenticar, firmar sesión, aplicar roles/permisos y proteger secretos.',
    archivos: ['server/auth.js', 'server/users.js', 'rust-backend/src/auth.rs', 'rust-backend/src/users.rs', 'rust-backend/src/rpc.rs'],
    ciclo: 'Login → cookie lg_session → verificación por petición → allowed()/METHOD_RULES.',
    depende: ['SQLite users/role_permissions/login_log', 'Variables AUTH_SECRET'],
    deudas: ['Revisión de atributos de cookie y MFA: [Pendiente / No verificado].', 'Revisión jurídica de privacidad: [Revisión jurídica pendiente].']
  },
  {
    nombre: 'Persistencia · SQLite y archivos', clase: 'b-datos',
    proposito: 'Fuente única de verdad del CRM: 32 tablas en producción, adjuntos y medios.',
    archivos: ['server/db.js', 'rust-backend/src/db.rs', 'rust-backend/src/config.rs'],
    ciclo: 'Apertura con WAL/foreign keys/busy_timeout; respaldos con .backup + integrity_check.',
    depende: ['/var/lib/fundaserinco/crm.db', 'FILES_DIR /var/lib/fundaserinco/files', 'server/media'],
    deudas: ['Respaldo local y externo requieren instalar timers (no activos al 2026-12-31). [Pendiente / No verificado]', 'Sin RTO/RPO definidos.']
  },
  {
    nombre: 'Integraciones · IA', clase: 'b-integracion',
    proposito: 'Proveedores de IA configurables, agente, herramientas, estudio de mercado y academiaChat.',
    archivos: ['server/ai.js', 'server/insights.js', 'rust-backend/src/ai_core.rs', 'rust-backend/src/ai_extra.rs', 'rust-backend/src/ai_tools.rs', 'rust-backend/src/ai_ops.rs', 'rust-backend/src/ai_async.rs'],
    ciclo: 'Selección de proveedor/modelo por tarea; llamada con timeout; auditoría en ai_audit; fallback donde existe.',
    depende: ['APIs externas de IA', 'Settings ai_key_* / ai_provider', 'ai_audit'],
    deudas: ['Estado real de claves/proveedor activo: [Pendiente / No verificado] (no se consultaron secretos).']
  },
  {
    nombre: 'Torre Agenda y Sala de reuniones', clase: 'b-torre',
    proposito: 'Calendario de reuniones, sala LiveKit con moderadores, invitados temporales, asistencia y chat.',
    archivos: ['rust-backend/src/agenda.rs', 'server/api.js (agenda/sala)', 'server/users.js (rol invitado)'],
    ciclo: 'iniciarSala → token firmado por persona/reunión → asistencia → terminarSala revoca invitados.',
    depende: ['LiveKit (LIVEKIT_* env)', 'Tablas meetings/meeting_attendance', 'users invitado/acceso_hasta'],
    deudas: ['Credenciales reales de LiveKit: [Pendiente / No verificado].']
  },
  {
    nombre: 'Torre Demos / VozIA', clase: 'b-torre',
    proposito: 'Sección de demos y llamadas reales con voz IA: transcripción, análisis e historial.',
    archivos: ['server/demos.js', 'server/demos/vozia/index.html', 'rust-backend/src/demos.rs'],
    ciclo: 'Llamada real vía ElevenLabs Agents/Twilio; al colgar consulta transcripción y análisis; historial por usuario.',
    depende: ['ElevenLabs Agents', 'Twilio', 'DeepSeek', 'demo_vozia_historial'],
    deudas: ['Consentimiento y retención de grabaciones: [Revisión jurídica pendiente].', 'Activación real: [Pendiente / No verificado].']
  },
  {
    nombre: 'Operación · despliegue y respaldos', clase: 'b-infra',
    proposito: 'Mantener el sistema disponible, actualizado y respaldado.',
    archivos: ['deploy/deploy.sh', 'deploy/build-rust-musl.sh', 'deploy/fundaserinco.service', 'server/ops/fundaserinco-crm-backup*', '.github/workflows/*'],
    ciclo: 'deploy.sh (git reset + reinicio si cambia commit); respaldo local diario + copia externa rclone (timers por instalar).',
    depende: ['systemd', 'Nginx', 'GitHub origin/main', 'rclone para offsite'],
    deudas: ['Timers de respaldo no instalados en producción al 2026-12-31. [Pendiente / No verificado]', 'Despliegue del binario Rust no es automático.']
  },
  {
    nombre: 'Documentación viva', clase: 'b-doc',
    proposito: 'Registrar la verdad verificable del sistema, su evolución y decisiones, y exportarla a un artefacto interactivo.',
    archivos: ['docs/01..06', 'docs/postas/*', 'docs/export/documentacion-interactiva.html', 'kit-documentacion/*', 'tools/docs/construir-artefacto.js'],
    ciclo: 'Cada cambio relevante actualiza docs afectados y eventualmente una posta; el artefacto se regenera manualmente.',
    depende: ['Código y evidencia real del repositorio', 'Git'],
    deudas: ['Anexos originales 02/03 no recibidos (versiones de trabajo reconstruidas).', 'Artefacto se regenera manualmente, no en CI.']
  },
  {
    nombre: 'Legado · Apps Script', clase: 'b-legado',
    proposito: 'Historial técnico del proyecto original; no participa en la ejecución actual.',
    archivos: ['src/*'],
    ciclo: 'Sin ciclo activo en producción.',
    depende: ['Ninguna'],
    deudas: ['Se conserva como referencia; no debe confundirse con la documentación canónica.']
  }
];

/* ------------------------------------------------------------------ */
/* Render de vistas                                                    */
/* ------------------------------------------------------------------ */
function figure(file, caption) {
  return '<figure class="fig" data-img="' + escHtml(file) + '" data-caption="' + escHtml(caption) + '">' +
    '<img src="imagenes/' + escHtml(file) + '" alt="' + escHtml(caption) + '" loading="lazy">' +
    '<figcaption>' + escHtml(caption) + ' <span class="zoom">· clic para ampliar</span></figcaption>' +
    '<div class="falta">Imagen no disponible: ' + escHtml(file) + '<br><small>[Pendiente / No verificado]</small></div>' +
    '</figure>';
}

function torresCards() {
  return '<div class="torres-grid">' + TORRES.map((t) => {
    const arch = t.archivos.map((a) => '<code>' + escHtml(a) + '</code>').join(' ');
    return '<article class="torre-card ' + t.clase + '">' +
      '<span class="badge ' + t.clase + '">' + escHtml(t.nombre.split(' · ')[0]) + '</span>' +
      '<h3>' + escHtml(t.nombre) + '</h3>' +
      '<p><strong>Propósito de negocio:</strong> ' + escHtml(t.proposito) + '</p>' +
      '<div class="campo"><span>Archivos asociados</span><div>' + arch + '</div></div>' +
      '<div class="campo"><span>Ciclo de vida</span><div>' + escHtml(t.ciclo) + '</div></div>' +
      '<div class="campo"><span>Dependencias (Sótano / Portería / Router)</span><div>' + t.depende.map((d) => '<span class="chip">' + escHtml(d) + '</span>').join(' ') + '</div></div>' +
      '<div class="campo deuda"><span>Deudas / acoplamientos</span><div>' + t.deudas.map((d) => '<div>⚠ ' + escHtml(d) + '</div>').join('') + '</div></div>' +
      '</article>';
  }).join('') + '</div>';
}

function buildHtml() {
  const docs = {
    d01: read('docs/01-radiografia-sistema.md'),
    d02: read('docs/02-roadmap-dual.md'),
    d03: read('docs/03-arquitectura-torres.md'),
    d04: read('docs/04-componentes-estructurales.md'),
    d05: read('docs/05-atributos-transversales.md'),
    d06: read('docs/06-scrum-y-trazabilidad.md'),
    readme: read('docs/README.md'),
    postas: [
      ['POSTA-2026-12-18-corte-motor-rust.md', read('docs/postas/POSTA-2026-12-18-corte-motor-rust.md')],
      ['POSTA-2026-12-30-academia-comercial-marketing.md', read('docs/postas/POSTA-2026-12-30-academia-comercial-marketing.md')],
      ['POSTA-2026-12-31-linea-base.md', read('docs/postas/POSTA-2026-12-31-linea-base.md')]
    ],
    anexo02: read('kit-documentacion/anexos/anexo-02-checklist-colombia-iso.md'),
    anexo03: read('kit-documentacion/anexos/anexo-03-ficha-tecnica-conectividad.md')
  };

  const fileList = listFiles();
  const ARCHIVOS = {};
  for (const rel of fileList) ARCHIVOS[rel] = describe(rel);
  const ESTRUCTURA = buildTree(fileList);
  const total = fileList.length;
  const fecha = new Date().toISOString().slice(0, 10);
  let commit = 'sin-dato';
  try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (err) { errores.push('No se pudo leer HEAD de git'); }
  function grupoTorre(torre) {
    const t = String(torre || '').toLowerCase();
    if (t.indexOf('sótano') >= 0 || t.indexOf('sotano') >= 0 || t.indexOf('rust') >= 0 || t.indexOf('node') >= 0 || t.indexOf('persistencia') >= 0) return 'Sótano / Motor y persistencia';
    if (t.indexOf('porter') >= 0 || t.indexOf('permiso') >= 0) return 'Portería / Seguridad';
    if (t.indexOf('planta') >= 0 || t.indexOf('spa') >= 0) return 'Planta Baja / App SPA';
    if (t.indexOf('torre') >= 0 || t.indexOf('academia') >= 0 || t.indexOf('demos') >= 0 || t.indexOf('jurídico') >= 0 || t.indexOf('importar') >= 0) return 'Torres de negocio (vistas y módulos)';
    if (t.indexOf('integra') >= 0 || t.indexOf('comunicaciones') >= 0 || t.indexOf('auditoría') >= 0 || t.indexOf('auditoria') >= 0 || t.indexOf('operación') >= 0 || t.indexOf('operacion') >= 0 || t.indexOf('infraestructura') >= 0 || t.indexOf('ci/cd') >= 0 || t.indexOf('configuración') >= 0 || t.indexOf('datos iniciales') >= 0 || t.indexOf('soporte') >= 0) return 'Servicios transversales / Operación';
    if (t.indexOf('document') >= 0 || t.indexOf('kit') >= 0) return 'Documentación y kit';
    if (t.indexOf('medios') >= 0 || t.indexOf('identidad') >= 0) return 'Medios y activos';
    if (t.indexOf('legado') >= 0 || t.indexOf('apps script') >= 0) return 'Legado Apps Script';
    if (t.indexOf('herramienta') >= 0 || t.indexOf('calidad') >= 0 || t.indexOf('importación') >= 0) return 'Herramientas y calidad';
    return 'Sin clasificar';
  }
  const porTorre = {};
  for (const rel of fileList) { const t = grupoTorre(ARCHIVOS[rel].torre); porTorre[t] = (porTorre[t] || 0) + 1; }
  const torresResumen = Object.keys(porTorre).sort((a, b) => porTorre[b] - porTorre[a] || a.localeCompare(b, 'es'));

  const kitFiles = [
    ['kit-documentacion/a01_HANDOFF_DOC_SOFTWARE_NUEVO.md', 'Handoff app nueva (referencia)', 'Original recibido'],
    ['kit-documentacion/a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md', 'Handoff app existente (aplicado)', 'Original recibido'],
    ['kit-documentacion/GUIA-UBICACION-Y-USO.md', 'Guía de ubicación y uso', 'Original recibido'],
    ['kit-documentacion/anexos/anexo-01-analisis-objeto-si.md', 'Anexo 01 · Análisis objeto tecnológico', 'Original recibido'],
    ['kit-documentacion/anexos/anexo-02-checklist-colombia-iso.md', 'Anexo 02 · Checklist Colombia/ISO/MinTIC/DNP', 'Reconstrucción de trabajo (original no recibido)'],
    ['kit-documentacion/anexos/anexo-03-ficha-tecnica-conectividad.md', 'Anexo 03 · Ficha DB / interoperabilidad / IoT', 'Reconstrucción de trabajo (original no recibido)'],
    ['kit-documentacion/anexos/anexo-04-plantilla-posta-y-torres.md', 'Anexo 04 · Metodología de Torres y posta', 'Original recibido'],
    ['kit-documentacion/anexos/anexo-05-prompt-artefacto-html.md', 'Anexo 05 · Prompt del artefacto HTML', 'Original recibido'],
    ['kit-documentacion/plantillas/06-scrum-y-trazabilidad.md', 'Plantilla 06 · Scrum y trazabilidad', 'Original recibido']
  ];

  const nav = [
    { grupo: 'Visión', items: [
      ['concepto', 'Concepto', '01'],
      ['fundamentos-a', 'Fundamentos [a] · HTML/CSS/JS', '02'],
      ['fundamentos-b', 'Fundamentos [b] · Artefactos', '03'],
      ['planos', 'Planos', '04']
    ] },
    { grupo: 'Arquitectura', items: [
      ['torres', 'Torres', '05'],
      ['mapa', 'Mapa de archivos', '06']
    ] },
    { grupo: 'Técnico y calidad', items: [
      ['tecnico', 'Características técnicas', '07'],
      ['transversales', 'Atributos transversales', '08'],
      ['conectividad', 'Conectividad · DB · IoT · Seguridad', '09']
    ] },
    { grupo: 'Gestión', items: [
      ['roadmap', 'Roadmap Dual / Postas', '10'],
      ['cobertura', 'Cobertura y vacíos', '11']
    ] }
  ];

  const navHtml = nav.map((g) => '<div class="nav-grupo"><div class="nav-titulo">' + escHtml(g.grupo) + '</div>' +
    g.items.map((it) => '<button type="button" class="nav-btn" data-vista="' + it[0] + '"><span class="nav-num">' + it[2] + '</span>' + escHtml(it[1]) + '</button>').join('') + '</div>').join('');

  const kitRows = kitFiles.map((k) => {
    const ok = k[2] === 'Original recibido';
    return '<tr><td><code>' + escHtml(k[0]) + '</code></td><td>' + escHtml(k[1]) + '</td><td><span class="tag ' + (ok ? 'tag-ok' : 'tag-warn') + '">' + escHtml(k[2]) + '</span></td></tr>';
  }).join('');

  const artefactosHtml = '' +
    '<div class="callout"><strong>Documentación canónica y kit de referencia.</strong> Esta vista describe los artefactos documentales que existen en el repo, su estado y su relación con el código. El artefacto HTML se regenera con <code>node tools/docs/construir-artefacto.js</code>.</div>' +
    '<h2>Documentos canónicos</h2>' +
    '<div class="cards3">' +
      '<div class="mini-card"><span class="badge b-doc">Canónico</span><h3>docs/01 · Radiografía</h3><p>Los 6 análisis del sistema: técnico, anatómico, funcional, materiales, sistémico e histórico.</p></div>' +
      '<div class="mini-card"><span class="badge b-doc">Canónico</span><h3>docs/02 · Roadmap dual</h3><p>Baseline propuesto vs ruta ejecutada real, desvíos y próximos destinos.</p></div>' +
      '<div class="mini-card"><span class="badge b-doc">Canónico</span><h3>docs/03 · Arquitectura de Torres</h3><p>Sótano, Portería, Planta Baja, Torres, Caché, ciclo de vida y deudas.</p></div>' +
      '<div class="mini-card"><span class="badge b-doc">Canónico</span><h3>docs/04 · Componentes estructurales</h3><p>Stack, SQLite (32 tablas en producción), RPC, interoperabilidad, IoT y escalabilidad.</p></div>' +
      '<div class="mini-card"><span class="badge b-doc">Canónico</span><h3>docs/05 · Atributos transversales</h3><p>Seguridad, privacidad y checklist Colombia/ISO/DNP de trabajo.</p></div>' +
      '<div class="mini-card"><span class="badge b-doc">Canónico</span><h3>docs/06 · Scrum y trazabilidad</h3><p>Épicas, decisiones DEC-001…DEC-009, backlog BCK y postas.</p></div>' +
    '</div>' +
    '<h2>Kit de documentación (<code>kit-documentacion/</code>)</h2>' +
    '<div class="tabla-wrap"><table><thead><tr><th>Ruta</th><th>Documento</th><th>Estado</th></tr></thead><tbody>' + kitRows + '</tbody></table></div>' +
    '<h2>Postas (historial inmutable)</h2>' +
    '<ul><li><code>docs/postas/POSTA-2026-12-18-corte-motor-rust.md</code> — reconstrucción documental del corte a Rust (evidencia en plan y runbook).</li>' +
    '<li><code>docs/postas/POSTA-2026-12-30-academia-comercial-marketing.md</code> — Academia Comercial y de Marketing.</li>' +
    '<li><code>docs/postas/POSTA-2026-12-31-linea-base.md</code> — línea base documental.</li></ul>' +
    '<h2>Exportación</h2>' +
    '<ul><li><code>docs/export/documentacion-interactiva.html</code> — este artefacto monolítico.</li>' +
    '<li><code>docs/export/documentacion-sistema-2026-12-31.pdf</code> — informe formal imprimible generado desde este HTML.</li>' +
    '<li><code>docs/export/imagenes/*.svg</code> — figuras vectoriales del artefacto.</li></ul>';

  const fundamentosAHtml = '' +
    '<div class="callout"><strong>Fundamentos [a] · HTML/CSS/JS.</strong> El CRM es una SPA sin framework de frontend: HTML5 + CSS3 + JavaScript vanilla en un solo archivo <code>index.html</code>, más módulos de assets para Academia, personajes 3D y marca. No hay bundler ni paso de compilación.</div>' +
    '<h2>Piezas del frontend</h2>' +
    '<div class="tabla-wrap"><table><thead><tr><th>Pieza</th><th>Ruta</th><th>Responsabilidad</th></tr></thead><tbody>' +
      '<tr><td>Contenedor SPA</td><td><code>index.html</code></td><td>HTML, CSS y JS (~1,57 MB): estructura, router de vistas, modales, estilos y <code>App</code>.</td></tr>' +
      '<tr><td>Academia</td><td><code>assets/academia/</code></td><td>Biblioteca, rutas, 10 juegos, progreso y 3D (módulos JS/CSS cargados por index).</td></tr>' +
      '<tr><td>Ingenieros 3D</td><td><code>assets/characters/</code></td><td>Selector y personalización de personajes con Three.js.</td></tr>' +
      '<tr><td>Marca</td><td><code>assets/brand/</code></td><td>Logos, símbolo y favicons oficiales.</td></tr>' +
      '<tr><td>Puente RPC</td><td><code>index.html · serverCall / makeRunner</code></td><td>Shim compatible con <code>google.script.run</code> que llama a <code>/api/rpc/{método}</code> con credenciales same-origin.</td></tr>' +
      '<tr><td>3D y medios</td><td><code>server/media/*.glb</code>, video, imágenes</td><td>Recursos servidos por <code>/api/media/*</code>; Three.js los carga en el navegador.</td></tr>' +
    '</tbody></table></div>' +
    '<h2>Flujo de una acción del usuario</h2>' +
    '<ol><li>Un clic captura el evento delegado <code>App.on(\'acción\', ...)</code>.</li><li>La vista actualiza su estado/HTML o llama a <code>App.api(nombre, payload)</code>.</li><li><code>App.api</code> usa el shim <code>google.script.run</code>, que hace <code>fetch(\'/api/rpc/\' + nombre, {method:\'POST\'})</code>.</li><li>El servidor valida sesión y permiso, despacha al módulo del dominio y responde JSON; el cliente resuelve la promesa y repinta.</li></ol>' +
    '<h2>Ciclo de vida de una Torre de UI</h2>' +
    '<div class="tabla-wrap"><table><thead><tr><th>Fase</th><th>En la SPA</th><th>En Academia / Juegos</th></tr></thead><tbody>' +
      '<tr><td>Inicializar</td><td><code>App.boot()</code>, sesión y <code>bootstrap</code>; <code>App.after[vista]</code> al abrir.</td><td><code>window.Academia.alListo()</code>; juego: <code>g.abrir()</code> / <code>g.iniciar()</code>.</td></tr>' +
      '<tr><td>Render</td><td><code>App.render()</code> / <code>Views.{vista}</code>.</td><td><code>vistaRuta</code>, <code>vistaProgreso</code>, <code>g.actualizar()</code>.</td></tr>' +
      '<tr><td>Eventos</td><td>Delegación <code>data-act</code> → <code>App.on</code>.</td><td>Acciones <code>acad-*</code>, listeners de input/teclado en chat.</td></tr>' +
      '<tr><td>Limpiar</td><td>Sin destroy global: <span class="tag tag-warn">[Pendiente / No verificado]</span>.</td><td><code>cerrarJuegoActual</code>, <code>g.detener()</code>, <code>parar3D()</code>; invalida timers y tokens de chat.</td></tr>' +
    '</tbody></table></div>' +
    '<h2>Deudas del frontend</h2>' +
    '<ul><li><strong>[Deuda técnica: acoplamiento lateral]</strong> <code>index.html</code> mezcla Planta Baja y Torres en un solo archivo.</li>' +
    '<li><strong>[Deuda técnica: acoplamiento lateral]</strong> Academia depende del runtime global <code>window.App</code> y de <code>window.Academia._</code>.</li>' +
    '<li>Sin build ni módulos ES para el CRM principal; caché por query string (<code>?v=3</code>).</li></ul>';

  const coberturaHtml = '' +
    '<div class="callout ok"><strong>Cobertura y vacíos (anti-humo).</strong> Todo dato incluido proviene de <code>/docs</code>, del código del repositorio o de consulta directa a producción. Lo no confirmado se marca explícitamente.</div>' +
    '<div class="cov-grid">' +
      '<div class="cov-card"><h3>Verificado en código</h3><ul><li>Rutas HTTP en <code>rust-backend/src/main.rs</code> y <code>server/server-node.js</code>.</li><li>144 métodos RPC en <code>rust-backend/src/rpc.rs</code> (<code>IMPLEMENTED</code>).</li><li>Roles/permisos en <code>server/users.js</code> y <code>rust-backend/src/users.rs</code>.</li><li>Esquema SQLite en <code>server/db.js</code>.</li><li>Assets y Academia en <code>assets/academia</code>, <code>tools/academia</code>, <code>assets/characters</code>.</li></ul></div>' +
      '<div class="cov-card"><h3>Verificado en producción (2026-12-31)</h3><ul><li>Commit <code>4005d4b</code>; servicio <code>fundaserinco</code> activo con Rust.</li><li>32 tablas en <code>sqlite_master</code>.</li><li>Conteos: 13 usuarios, 13.463 cuentas, 87 <code>library_items</code>.</li><li>Assets y datos de Academia servidos por HTTP 200.</li></ul></div>' +
      '<div class="cov-card"><h3>Tomado de /docs y kit</h3><ul><li><code>docs/01</code> a <code>docs/06</code> y postas.</li><li><code>docs/PLAN-CIERRE-MIGRACION-RUST.md</code> y <code>RUNBOOK-CORTE-RUST.md</code>.</li><li><code>README.md</code> y guía de despliegue.</li><li>Kit: a01, a02, anexos 01/04/05, plantilla 06 recibidos.</li></ul></div>' +
      '<div class="cov-card"><h3>Pendiente / No verificado</h3><ul><li>Anexos originales 02 y 03 (se usan reconstrucciones de trabajo).</li><li>Estado real de credenciales e integraciones activas (no se consultaron secretos).</li><li>Licencias de dependencias y activos de terceros.</li><li>Pentest / OWASP ASVS / accesibilidad formal.</li><li>Timers de respaldo instalados en producción (al 2026-12-31 no había respaldos en el VPS).</li><li>Ejecución actual del arnés de paridad Node/Rust y pruebas de carga.</li></ul></div>' +
      '<div class="cov-card"><h3>Revisión jurídica pendiente</h3><ul><li>Comprensión y tratamiento de datos personales (Ley 1581).</li><li>Consentimiento y retención de grabaciones/transcripciones VozIA.</li><li>Términos, privacidad y eliminación de datos publicados.</li><li>Contratos con encargados de tratamiento.</li></ul></div>' +
      '<div class="cov-card"><h3>Cómo se generó</h3><ul><li>Script: <code>node tools/docs/construir-artefacto.js</code></li><li>Fecha de generación: <strong>' + escHtml(fecha) + '</strong></li><li>Commit base: <code>' + escHtml(commit) + '</code></li><li>Archivos mapeados: <strong>' + total + '</strong> en <strong>' + torresResumen.length + '</strong> torres/capas.</li></ul></div>' +
    '</div>' +
    '<h2>Inventario por torre / capa</h2>' +
    '<div class="tabla-wrap"><table><thead><tr><th>Capa / Torre</th><th>Archivos</th></tr></thead><tbody>' + torresResumen.map((t) => '<tr><td><span class="badge ' + badgeClass(t) + '">' + escHtml(t) + '</span></td><td>' + porTorre[t] + '</td></tr>').join('') + '</tbody></table></div>';

  const views = [
    { id: 'concepto', titulo: 'Concepto', eyebrow: 'Radiografía del sistema', html: '<div class="doc">' + mdToHtml(docs.d01) + '</div>' },
    { id: 'fundamentos-a', titulo: 'Fundamentos [a] · HTML/CSS/JS', eyebrow: 'Cómo está construido el frontend', html: fundamentosAHtml },
    { id: 'fundamentos-b', titulo: 'Fundamentos [b] · Artefactos', eyebrow: 'Documentos, kit y exportación', html: artefactosHtml },
    { id: 'planos', titulo: 'Planos', eyebrow: 'Arquitectura y flujo RPC', html: '<div class="callout">Planos vectoriales generados para este artefacto a partir de <code>docs/03-arquitectura-torres.md</code> y <code>docs/04-componentes-estructurales.md</code>. Cada figura tiene respaldo si la imagen no carga y se amplía con clic, X, clic fuera o Escape.</div><div class="figs">' + figure('arquitectura-torres.svg', 'Arquitectura de Torres: navegador, Nginx, lanzador reversible, Sótano Rust/Node, SQLite y servicios externos.') + figure('flujo-rpc.svg', 'Flujo de una llamada RPC: App.api → Nginx → sesión/permisos → módulo del dominio → respuesta JSON.') + '</div>' },
    { id: 'torres', titulo: 'Torres', eyebrow: 'Fichas por torre y capa', html: '<div class="callout">Fichas por torre con propósito de negocio, archivos, ciclo de vida, dependencias con Sótano/Portería/Router y deudas detectadas. Debajo, el detalle completo de <code>docs/03-arquitectura-torres.md</code>.</div>' + torresCards() + '<details class="doc-fold" open><summary>Ver detalle completo de docs/03-arquitectura-torres.md</summary><div class="doc">' + mdToHtml(docs.d03) + '</div></details>' },
    { id: 'mapa', titulo: 'Mapa de archivos', eyebrow: 'ARCHIVOS y ESTRUCTURA reales', html: '<div class="callout">Árbol real del repositorio (' + total + ' archivos) y panel de detalle. Objetos <code>ARCHIVOS</code> y <code>ESTRUCTURA</code> construidos en el script desde <code>git ls-files</code> y el sistema de archivos. Selecciona un archivo para ver su torre, tipo, explicación y conexiones.</div><div class="mapa-layout"><div class="mapa-panel"><div class="mapa-tools"><input id="mapa-buscar" type="search" placeholder="Filtrar por ruta, torre o descripción…" aria-label="Filtrar archivos"><button type="button" id="mapa-limpiar" class="btn-mini">Limpiar</button></div><div id="arbol" class="arbol" role="tree" aria-label="Árbol de archivos"></div></div><aside id="detalle-archivo" class="detalle-archivo" aria-live="polite"><div class="detalle-vacio">Selecciona un archivo del árbol para ver su ficha.</div></aside></div>' },
    { id: 'tecnico', titulo: 'Características técnicas', eyebrow: 'Stack, DB, interoperabilidad y escalabilidad', html: '<div class="doc">' + mdToHtml(docs.d04) + '</div>' },
    { id: 'transversales', titulo: 'Atributos transversales', eyebrow: 'Seguridad, privacidad y cumplimiento', html: '<div class="doc">' + mdToHtml(docs.d05) + '</div>' },
    { id: 'conectividad', titulo: 'Conectividad · DB · IoT · Seguridad', eyebrow: 'Ficha técnica de conectividad (reconstruida)', html: '<div class="callout">Esta vista reúne la ficha de conectividad, bases de datos, interoperabilidad, IoT y escalabilidad. El Anexo 03 original no llegó; su contenido es una <strong>reconstrucción de trabajo</strong> con evidencia del código y de producción. La seguridad y privacidad detalladas están en <button type="button" class="link-btn" data-vista="transversales">Atributos transversales</button> y la lista de verificación en el Anexo 02 reconstruido.</div><div class="doc">' + mdToHtml(docs.anexo03) + '</div><details class="doc-fold"><summary>Ver checklist Colombia / ISO / MinTIC / DNP (Anexo 02 · reconstrucción de trabajo)</summary><div class="doc">' + mdToHtml(docs.anexo02) + '</div></details>' },
    { id: 'roadmap', titulo: 'Roadmap Dual / Postas', eyebrow: 'Planeado vs ejecutado y trazabilidad Scrum', html: '<div class="doc">' + mdToHtml(docs.d02) + '</div><details class="doc-fold" open><summary>docs/06-scrum-y-trazabilidad.md</summary><div class="doc">' + mdToHtml(docs.d06) + '</div></details>' + docs.postas.map((p) => '<details class="doc-fold"><summary>Posta · ' + escHtml(p[0]) + '</summary><div class="doc">' + mdToHtml(p[1]) + '</div></details>').join('') },
    { id: 'cobertura', titulo: 'Cobertura y vacíos', eyebrow: 'Anti-humo y trazabilidad de fuentes', html: coberturaHtml }
  ];

  if (errores.length) {
    console.error('Errores de fuentes:\n - ' + errores.join('\n - '));
    process.exit(1);
  }
  if (CHECK_ONLY) {
    console.log('Check OK: ' + total + ' archivos mapeados, ' + views.length + ' vistas, ' + torresResumen.length + ' torres/capas.');
    return;
  }

  const safeJson = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

  const css = `
:root{--bg:#060a16;--panel:#0b1428;--panel2:#0f1b36;--line:#1e2b4a;--text:#e8eefc;--muted:#a9b6d6;--accent:#38bdf8;--accent2:#56e5a9;--warn:#fbbf24;--pink:#f472b6;--red:#f87171;}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:linear-gradient(160deg,#060a16,#0b1428 55%,#060a16);color:var(--text);font-family:'Segoe UI',system-ui,-apple-system,Roboto,Arial,sans-serif;font-size:15px;line-height:1.62}
a{color:var(--accent)}
code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.86em;background:rgba(56,189,248,.1);color:#cfe9ff;padding:2px 6px;border-radius:6px;border:1px solid rgba(56,189,248,.16);overflow-wrap:anywhere}
pre{background:#081122;border:1px solid var(--line);border-radius:12px;padding:14px 16px;overflow:auto}
pre code{background:none;border:0;padding:0;color:#c7dcff}
.layout{display:grid;grid-template-columns:270px minmax(0,1fr);min-height:100vh}
.sidebar{position:sticky;top:0;height:100vh;overflow-y:auto;padding:22px 16px 28px;background:rgba(8,14,28,.96);border-right:1px solid var(--line);backdrop-filter:blur(8px)}
.brand{display:flex;align-items:center;gap:10px;margin-bottom:8px}
.brand-dot{width:34px;height:34px;border-radius:10px;background:linear-gradient(145deg,#38bdf8,#2563eb);display:grid;place-items:center;font-weight:800;color:#041326;flex:none}
.brand b{font-size:15px;display:block;line-height:1.2}
.brand span{font-size:11px;color:var(--muted);display:block}
.side-meta{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin:12px 0 18px;background:rgba(15,27,54,.7)}
.nav-grupo{margin-bottom:16px}
.nav-titulo{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#6f82a8;font-weight:700;margin:0 8px 6px}
.nav-btn{display:flex;align-items:center;gap:9px;width:100%;text-align:left;background:transparent;border:1px solid transparent;color:var(--muted);padding:8px 10px;border-radius:10px;font:inherit;font-size:13px;cursor:pointer;margin-bottom:3px;transition:.15s}
.nav-btn:hover{color:#fff;background:rgba(56,189,248,.08)}
.nav-btn.activo{color:#fff;background:linear-gradient(180deg,rgba(56,189,248,.2),rgba(56,189,248,.06));border-color:rgba(56,189,248,.35)}
.nav-num{font-size:10px;font-weight:700;color:#7dd3fc;background:rgba(56,189,248,.12);border-radius:6px;padding:2px 5px;flex:none}
.main{padding:26px 34px 60px;min-width:0}
.topbar{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:18px}
.topbar h1{margin:0;font-size:24px;letter-spacing:-.02em}
.topbar p{margin:4px 0 0;color:var(--muted);font-size:12px}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid var(--line);color:var(--muted);background:rgba(15,27,54,.6)}
.pill.ok{color:#8af5cb;border-color:rgba(86,229,169,.35);background:rgba(86,229,169,.08)}
.vista{display:none;animation:fade .18s ease}
.vista.activa{display:block}
@keyframes fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.eyebrow{font-size:10.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);display:block;margin-bottom:4px}
.vista>h2:first-child{margin-top:0}
h2{font-size:20px;margin:26px 0 10px;letter-spacing:-.01em;color:#fff}
h3{font-size:16px;margin:18px 0 8px}
h4{font-size:14px;margin:14px 0 6px}
p{margin:8px 0}
hr{border:0;border-top:1px solid var(--line);margin:22px 0}
blockquote{margin:12px 0;padding:10px 14px;border-left:3px solid var(--accent);background:rgba(56,189,248,.06);border-radius:0 10px 10px 0;color:#cfe0ff}
ul,ol{padding-left:22px;margin:8px 0}
li{margin:4px 0}
.doc{max-width:1200px}
.doc table{width:100%}
.tabla-wrap{overflow-x:auto;margin:12px 0;border:1px solid var(--line);border-radius:12px}
table{border-collapse:collapse;width:100%;font-size:13px}
th,td{padding:9px 11px;border-bottom:1px solid rgba(30,43,74,.75);vertical-align:top;text-align:left}
th{background:rgba(56,189,248,.08);color:#bfe6ff;font-size:11.5px;letter-spacing:.03em;text-transform:uppercase}
tr:last-child td{border-bottom:0}
tr:hover td{background:rgba(255,255,255,.018)}
.callout{border:1px solid rgba(56,189,248,.28);background:linear-gradient(180deg,rgba(56,189,248,.1),rgba(56,189,248,.04));border-radius:14px;padding:13px 16px;margin:0 0 16px;font-size:13.5px;color:#d9e9ff}
.callout.ok{border-color:rgba(86,229,169,.35);background:linear-gradient(180deg,rgba(86,229,169,.1),rgba(86,229,169,.04))}
details.doc-fold{border:1px solid var(--line);border-radius:14px;margin:14px 0;background:rgba(11,20,40,.7);overflow:hidden}
details.doc-fold>summary{cursor:pointer;padding:12px 16px;font-weight:700;color:#cfe9ff;background:rgba(56,189,248,.06);list-style:none}
details.doc-fold>summary::-webkit-details-marker{display:none}
details.doc-fold>summary::before{content:'▸ ';color:var(--accent)}
details.doc-fold[open]>summary::before{content:'▾ '}
details.doc-fold>.doc{padding:6px 18px 16px}
.tag{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid var(--line);white-space:nowrap}
.tag-ok{color:#8af5cb;border-color:rgba(86,229,169,.4);background:rgba(86,229,169,.1)}
.tag-warn{color:#fde68a;border-color:rgba(251,191,36,.4);background:rgba(251,191,36,.1)}
.badge{display:inline-flex;align-items:center;font-size:10.5px;font-weight:800;letter-spacing:.03em;padding:3px 9px;border-radius:999px;border:1px solid var(--line);color:#dbeafe;background:rgba(255,255,255,.04);white-space:nowrap}
.b-planta{color:#7dd3fc;border-color:rgba(56,189,248,.4);background:rgba(56,189,248,.1)}
.b-torre{color:#c4b5fd;border-color:rgba(167,139,250,.4);background:rgba(167,139,250,.1)}
.b-sotano{color:#8af5cb;border-color:rgba(86,229,169,.4);background:rgba(86,229,169,.1)}
.b-porteria{color:#ffb598;border-color:rgba(244,138,86,.45);background:rgba(244,138,86,.1)}
.b-datos{color:#fde68a;border-color:rgba(250,204,21,.4);background:rgba(250,204,21,.08)}
.b-integracion{color:#f9a8d4;border-color:rgba(244,114,182,.4);background:rgba(244,114,182,.1)}
.b-infra{color:#fdba74;border-color:rgba(251,146,60,.4);background:rgba(251,146,60,.1)}
.b-doc{color:#93c5fd;border-color:rgba(147,197,253,.4);background:rgba(147,197,253,.1)}
.b-legado{color:#94a3b8;border-color:rgba(148,163,184,.35);background:rgba(148,163,184,.08)}
.cards3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:12px 0 20px}
.mini-card{border:1px solid var(--line);border-radius:14px;padding:14px 16px;background:linear-gradient(180deg,rgba(255,255,255,.035),rgba(255,255,255,.012))}
.mini-card h3{margin:8px 0 4px;font-size:14px}
.mini-card p{margin:0;color:var(--muted);font-size:12.5px}
.torres-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:14px 0 22px}
.torre-card{border:1px solid var(--line);border-radius:16px;padding:16px 18px;background:linear-gradient(180deg,rgba(15,27,54,.86),rgba(8,14,28,.92))}
.torre-card h3{margin:10px 0 8px;font-size:16px}
.torre-card p{margin:0 0 10px;font-size:13px;color:#d8e2f7}
.campo{margin-top:9px;font-size:12.5px}
.campo>span{display:block;font-size:10.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#7f92b8;margin-bottom:3px}
.campo.deuda{color:#fde68a;border-top:1px dashed rgba(251,191,36,.25);padding-top:7px}
.campo code{font-size:11.5px}
.chip{display:inline-block;padding:2px 8px;border-radius:999px;border:1px solid var(--line);font-size:11px;color:#cfe0ff;background:rgba(56,189,248,.06);margin:2px 3px 2px 0}
.figs{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
figure.fig{margin:0;border:1px solid var(--line);border-radius:16px;overflow:hidden;background:#081122;cursor:zoom-in;position:relative}
figure.fig img{display:block;width:100%;height:auto}
figure.fig figcaption{padding:10px 14px;font-size:12.5px;color:var(--muted);border-top:1px solid var(--line)}
figure.fig .zoom{color:#7dd3fc;font-size:11px}
figure.fig .falta{display:none;padding:38px 18px;text-align:center;color:#fde68a;background:rgba(251,191,36,.05);font-size:13px}
figure.fig.sin{cursor:default;border-color:rgba(251,191,36,.35)}
figure.fig.sin img{display:none}
figure.fig.sin .falta{display:block}
.mapa-layout{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:14px;align-items:start}
.mapa-panel{border:1px solid var(--line);border-radius:16px;background:rgba(8,14,28,.75);overflow:hidden}
.mapa-tools{display:flex;gap:8px;padding:10px;border-bottom:1px solid var(--line)}
.mapa-tools input{flex:1;min-width:0;background:#081122;border:1px solid var(--line);border-radius:10px;color:var(--text);padding:8px 11px;font:inherit;font-size:12.5px}
.mapa-tools input:focus{outline:none;border-color:var(--accent)}
.btn-mini{background:rgba(56,189,248,.1);border:1px solid rgba(56,189,248,.35);color:#bfe6ff;border-radius:10px;padding:7px 12px;font:inherit;font-size:12px;cursor:pointer}
.arbol{max-height:70vh;overflow:auto;padding:10px 12px 16px;font-size:12.8px}
.arbol details{margin:2px 0}
.arbol summary{cursor:pointer;padding:2px 4px;border-radius:6px;color:#cfe0ff;font-weight:600;user-select:none}
.arbol summary:hover{background:rgba(56,189,248,.08)}
.arbol .cuenta{color:#7f92b8;font-size:11px;font-weight:400;margin-left:4px}
.arbol .archivo-btn{display:block;width:100%;text-align:left;background:transparent;border:0;color:#c8d6f3;padding:2px 6px 2px 22px;font:inherit;font-size:12.3px;cursor:pointer;border-radius:6px;overflow-wrap:anywhere}
.arbol .archivo-btn:hover{background:rgba(56,189,248,.1);color:#fff}
.arbol .archivo-btn.sel{background:rgba(56,189,248,.18);color:#fff}
.arbol .archivo-btn.oculto{display:none}
.detalle-archivo{position:sticky;top:16px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(180deg,rgba(15,27,54,.9),rgba(8,14,28,.92));padding:16px 18px;min-height:220px}
.detalle-vacio{color:var(--muted);font-size:13px;padding:20px 0;text-align:center}
.detalle-archivo h3{margin:8px 0 4px;font-size:16px;overflow-wrap:anywhere}
.detalle-archivo .ruta{font-size:12px;color:#7dd3fc;overflow-wrap:anywhere;font-family:ui-monospace,Consolas,monospace}
.detalle-archivo .linea{margin:10px 0;font-size:13px}
.detalle-archivo .linea b{display:block;font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;color:#7f92b8;margin-bottom:2px}
.cov-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:14px 0 22px}
.cov-card{border:1px solid var(--line);border-radius:14px;padding:14px 16px;background:rgba(15,27,54,.62)}
.cov-card h3{margin:0 0 8px;font-size:14px;color:#bfe6ff}
.cov-card ul{margin:0;padding-left:18px;font-size:12.6px;color:#d5e0f5}
.link-btn{background:none;border:0;padding:0;color:var(--accent);font:inherit;text-decoration:underline;cursor:pointer}
/* Modal */
.modal{display:none;position:fixed;inset:0;z-index:100;background:rgba(3,7,18,.94);align-items:center;justify-content:center;padding:24px}
.modal.on{display:flex}
.modal-body{max-width:96vw;max-height:92vh;display:flex;flex-direction:column;align-items:center;gap:10px}
.modal-body img{max-width:96vw;max-height:82vh;width:auto;height:auto;border:1px solid var(--line);border-radius:12px;background:#081122}
.modal-body p{margin:0;color:var(--muted);font-size:13px;text-align:center;max-width:900px}
.modal-close{position:fixed;top:14px;right:18px;width:42px;height:42px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(15,27,54,.9);color:#fff;font-size:24px;line-height:1;cursor:pointer}
@media (max-width:980px){
  .layout{grid-template-columns:minmax(0,1fr)}
  .sidebar{position:static;height:auto;border-right:0;border-bottom:1px solid var(--line);padding:14px}
  .nav-grupo{margin-bottom:8px}
  .nav-grupo .nav-btn{display:inline-flex;width:auto;margin:2px}
  .nav-titulo{margin-top:8px}
  .main{padding:18px 16px 46px}
  .cards3,.torres-grid,.cov-grid,.mapa-layout{grid-template-columns:minmax(0,1fr)}
  .detalle-archivo{position:static}
}
@media print{
  body{background:#fff!important;color:#111!important;font-size:11pt}
  .sidebar,.topbar,.no-print,.modal{display:none!important}
  .layout{display:block}
  .main{padding:0}
  .vista{display:block!important;page-break-before:always}
  .vista:first-of-type{page-break-before:avoid}
  h2,h3,.topbar h1{color:#0b1f3a!important}
  p,li,td,th,blockquote{color:#1f2937!important}
  code{background:#eef4ff!important;color:#0b3a66!important;border-color:#c7d9f0!important}
  pre{background:#f3f6fb!important;border-color:#c7d9f0!important}
  pre code{color:#0b3a66!important}
  .callout,.mini-card,.torre-card,.cov-card,.detalle-archivo,.mapa-panel,details.doc-fold{background:#f8fafc!important;border-color:#cbd5e1!important;color:#111!important}
  .callout{break-inside:avoid}
  .torre-card,.mini-card,.cov-card,figure.fig,tr{break-inside:avoid}
  a{color:#0b5cad!important}
  .tabla-wrap{border-color:#cbd5e1!important}
  th{background:#e8eef8!important;color:#0b1f3a!important}
  td{border-color:#dbe3ef!important}
  .tag,.badge,.chip{color:#0b3a66!important;background:#eef4ff!important;border-color:#b9cfea!important}
  details.doc-fold>summary{background:#eef4ff!important;color:#0b1f3a!important}
  .figs{display:block}
  figure.fig{margin-bottom:14px;border-color:#cbd5e1!important;background:#fff!important}
  .doc-fold{display:block}
  .detalle-vacio{color:#475569!important}
}
`;
  const js = `
const META_DOC = ${safeJson({ fecha, commit, total, torres: torresResumen })};
(function(){
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  function activarVista(id) {
    const vistas = $$('.vista');
    const existe = vistas.some(v => v.id === 'vista-' + id);
    const final = existe ? id : 'concepto';
    vistas.forEach(v => v.classList.toggle('activa', v.id === 'vista-' + final));
    $$('.nav-btn').forEach(b => b.classList.toggle('activo', b.dataset.vista === final));
    try { history.replaceState(null, '', '#' + final); } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }
  document.addEventListener('click', function(ev) {
    const nav = ev.target.closest('[data-vista]');
    if (nav) { activarVista(nav.dataset.vista); return; }
    const fig = ev.target.closest('figure.fig');
    if (fig) { if (fig.classList.contains('sin')) return; abrirModal(fig.dataset.img, fig.dataset.caption || ''); return; }
    if (ev.target.closest('.modal-close') || ev.target.classList.contains('modal')) cerrarModal();
  });
  document.addEventListener('keydown', function(ev) { if (ev.key === 'Escape') cerrarModal(); });
  const modal = document.getElementById('modal');
  const modalImg = document.getElementById('modal-img');
  const modalCap = document.getElementById('modal-cap');
  let overflowPrevio = '';
  function abrirModal(file, caption) {
    modalImg.src = 'imagenes/' + file;
    modalImg.alt = caption || file;
    modalCap.textContent = caption || file;
    overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modal.classList.add('on');
  }
  function cerrarModal() {
    if (!modal.classList.contains('on')) return;
    modal.classList.remove('on');
    modalImg.removeAttribute('src');
    document.body.style.overflow = overflowPrevio;
  }
  $$('figure.fig').forEach(function(fig) {
    const img = fig.querySelector('img');
    const falta = fig.querySelector('.falta');
    if (!img) return;
    img.addEventListener('load', function() { fig.classList.remove('sin'); if (falta) falta.style.display = 'none'; });
    img.addEventListener('error', function() { fig.classList.add('sin'); img.style.display = 'none'; if (falta) falta.style.display = 'block'; });
    if (img.complete && img.naturalWidth === 0) { fig.classList.add('sin'); img.style.display = 'none'; if (falta) falta.style.display = 'block'; }
  });

  /* ---------- Mapa de archivos: ARCHIVOS y ESTRUCTURA ---------- */
  function badgeClass(torre) {
    const t = String(torre || '').toLowerCase();
    if (t.indexOf('planta') >= 0 || t.indexOf('spa') >= 0) return 'b-planta';
    if (t.indexOf('porter') >= 0 || t.indexOf('permiso') >= 0 || t.indexOf('auth') >= 0) return 'b-porteria';
    if (t.indexOf('sótano') >= 0 || t.indexOf('sotano') >= 0 || t.indexOf('rust') >= 0 || t.indexOf('node') >= 0) return 'b-sotano';
    if (t.indexOf('integra') >= 0 || t.indexOf('meta') >= 0 || t.indexOf('voz') >= 0 || t.indexOf('demos') >= 0) return 'b-integracion';
    if (t.indexOf('datos') >= 0 || t.indexOf('persist') >= 0) return 'b-datos';
    if (t.indexOf('torre') >= 0 || t.indexOf('academia') >= 0 || t.indexOf('dem') >= 0) return 'b-torre';
    if (t.indexOf('infra') >= 0 || t.indexOf('operaci') >= 0 || t.indexOf('ci/cd') >= 0 || t.indexOf('config') >= 0) return 'b-infra';
    if (t.indexOf('legado') >= 0 || t.indexOf('apps script') >= 0) return 'b-legado';
    if (t.indexOf('document') >= 0 || t.indexOf('kit') >= 0) return 'b-doc';
    return 'b-planta';
  }
  window.badgeClass = badgeClass;
  const arbolEl = document.getElementById('arbol');
  const detalleEl = document.getElementById('detalle-archivo');
  const buscador = document.getElementById('mapa-buscar');
  const btnLimpiar = document.getElementById('mapa-limpiar');
  let seleccionado = '';
  function contar(nodo) { if (nodo.tipo === 'archivo') return 1; return Object.values(nodo.hijos || {}).reduce((n, h) => n + contar(h), 0); }
  function crearNodo(nombre, nodo, profundidad) {
    if (nodo.tipo === 'dir') {
      const d = document.createElement('details');
      if (profundidad < 2) d.open = true;
      const s = document.createElement('summary');
      s.innerHTML = '📁 ' + nombre + ' <span class="cuenta">(' + contar(nodo) + ')</span>';
      d.appendChild(s);
      const hijos = Object.keys(nodo.hijos || {}).sort(function(a, b) { return a.localeCompare(b, 'es'); });
      hijos.forEach(function(h) { d.appendChild(crearNodo(h, nodo.hijos[h], profundidad + 1)); });
      return d;
    }
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'archivo-btn'; b.dataset.ruta = nodo.ruta;
    b.textContent = '📄 ' + nombre;
    b.addEventListener('click', function() { seleccionar(nodo.ruta, b); });
    return b;
  }
  function renderArbol() {
    if (!arbolEl) return;
    arbolEl.innerHTML = '';
    Object.keys(ESTRUCTURA.hijos || {}).sort(function(a, b) { return a.localeCompare(b, 'es'); }).forEach(function(nombre) {
      arbolEl.appendChild(crearNodo(nombre, ESTRUCTURA.hijos[nombre], 0));
    });
  }
  function seleccionar(ruta, boton) {
    seleccionado = ruta;
    $$('.archivo-btn').forEach(b => b.classList.toggle('sel', b === boton));
    pintarDetalle(ruta);
  }
  function pintarDetalle(ruta) {
    if (!detalleEl) return;
    const info = ARCHIVOS[ruta];
    if (!info) {
      detalleEl.innerHTML = '<div class="detalle-vacio">Sin datos para <code>' + escapeHtml(ruta) + '</code>. <br><span class="tag tag-warn">[Pendiente / No verificado]</span></div>';
      return;
    }
    const conecta = Array.isArray(info.conecta) ? info.conecta : (info.conecta ? [info.conecta] : []);
    detalleEl.innerHTML = '<span class="badge ' + badgeClass(info.torre) + '">' + escapeHtml(info.torre) + '</span>' +
      '<h3>' + escapeHtml(ruta.split('/').pop()) + '</h3>' +
      '<div class="ruta">' + escapeHtml(ruta) + '</div>' +
      '<div class="linea"><b>Tipo</b>' + escapeHtml(info.tipo) + '</div>' +
      '<div class="linea"><b>Qué hace</b>' + escapeHtml(info.explica) + '</div>' +
      '<div class="linea"><b>Con qué se conecta</b>' + (conecta.length ? conecta.map(c => '<span class="chip">' + escapeHtml(c) + '</span>').join(' ') : '<span class="tag tag-warn">[Pendiente / No verificado]</span>') + '</div>' +
      '<div class="linea"><b>Capa / Torre</b>' + escapeHtml(info.torre) + '</div>';
  }
  function escapeHtml(v) { return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function filtrar() {
    const q = (buscador && buscador.value || '').trim().toLowerCase();
    $$('.archivo-btn').forEach(function(b) {
      const ruta = b.dataset.ruta || '';
      const info = ARCHIVOS[ruta] || {};
      const texto = (ruta + ' ' + (info.torre || '') + ' ' + (info.tipo || '') + ' ' + (info.explica || '')).toLowerCase();
      b.classList.toggle('oculto', q !== '' && texto.indexOf(q) < 0);
    });
    $$('#arbol details').forEach(function(d) { if (q) d.open = true; });
  }
  if (buscador) buscador.addEventListener('input', filtrar);
  if (btnLimpiar) btnLimpiar.addEventListener('click', function() { if (buscador) { buscador.value = ''; filtrar(); } });
  renderArbol();
  // Selección inicial: primer archivo conocido
  const primero = Object.keys(ARCHIVOS).find(r => r === 'index.html') || Object.keys(ARCHIVOS)[0];
  if (primero) { pintarDetalle(primero); const b = $$('.archivo-btn').find(x => x.dataset.ruta === primero); if (b) b.classList.add('sel'); }
  // Exponer utilidades para verificación
  window.__DOC_CHECK__ = { archivos: Object.keys(ARCHIVOS).length, vistas: $$('.vista').length, figuras: $$('figure.fig').length };
  // Vista inicial por hash
  const hash = (location.hash || '').replace('#', '');
  activarVista(hash && $$('#vista-' + hash).length ? hash : 'concepto');
})();
`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Documentación interactiva · Fundaserinco CRM</title>
<style>${css}</style>
</head>
<body>
<div class="layout">
  <aside class="sidebar" aria-label="Navegación de documentación">
    <div class="brand"><div class="brand-dot">F</div><div><b>Fundaserinco CRM</b><span>Documentación viva · software existente</span></div></div>
    <div class="side-meta">Generado: <b>${escHtml(fecha)}</b><br>Commit: <code>${escHtml(commit)}</code><br>${total} archivos · ${views.length} vistas</div>
    <nav>${navHtml}</nav>
    <div class="side-meta" style="margin-top:18px">Regla anti-humo: lo no verificado aparece como <span class="tag tag-warn">[Pendiente / No verificado]</span> o <span class="tag tag-warn">[Revisión jurídica pendiente]</span>.</div>
  </aside>
  <main class="main">
    <div class="topbar">
      <div><span class="eyebrow">Documentación orientadora fundacional y viva</span><h1>Fundaserinco CRM · Software existente</h1><p>Fuente: docs/01–06, postas, kit-documentacion y árbol real del repositorio. HTML5 + CSS3 + Vanilla JS, sin dependencias externas.</p></div>
      <div><span class="pill ok">● ${total} archivos mapeados</span></div>
    </div>
    ${views.map((v) => '<section class="vista" id="vista-' + v.id + '" aria-label="' + escHtml(v.titulo) + '"><span class="eyebrow">' + escHtml(v.eyebrow) + '</span><h2>' + escHtml(v.titulo) + '</h2>' + v.html + '</section>').join('\n')}
  </main>
</div>
<div class="modal" id="modal" role="dialog" aria-modal="true" aria-label="Ampliar figura">
  <button type="button" class="modal-close" aria-label="Cerrar">×</button>
  <div class="modal-body"><img id="modal-img" alt=""><p id="modal-cap"></p></div>
</div>
<script>
const ARCHIVOS = ${safeJson(ARCHIVOS)};
const ESTRUCTURA = ${safeJson(ESTRUCTURA)};
</script>
<script>${js}</script>
</body>
</html>
`;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT, html, 'utf8');
  console.log('Artefacto generado: ' + path.relative(ROOT, OUT));
  console.log('  ' + total + ' archivos mapeados · ' + views.length + ' vistas · ' + torresResumen.length + ' torres/capas · ' + (html.length / 1024).toFixed(0) + ' KB');
  return { total, views: views.length, torres: torresResumen.length };
}

function badgeClass(torre) {
  const t = String(torre || '').toLowerCase();
  if (t.indexOf('planta') >= 0 || t.indexOf('spa') >= 0) return 'b-planta';
  if (t.indexOf('porter') >= 0 || t.indexOf('permiso') >= 0 || t.indexOf('auth') >= 0) return 'b-porteria';
  if (t.indexOf('sótano') >= 0 || t.indexOf('sotano') >= 0 || t.indexOf('rust') >= 0 || t.indexOf('node') >= 0) return 'b-sotano';
  if (t.indexOf('integra') >= 0 || t.indexOf('meta') >= 0 || t.indexOf('voz') >= 0 || t.indexOf('demos') >= 0) return 'b-integracion';
  if (t.indexOf('datos') >= 0 || t.indexOf('persist') >= 0) return 'b-datos';
  if (t.indexOf('torre') >= 0 || t.indexOf('academia') >= 0 || t.indexOf('dem') >= 0) return 'b-torre';
  if (t.indexOf('infra') >= 0 || t.indexOf('operaci') >= 0 || t.indexOf('ci/cd') >= 0 || t.indexOf('config') >= 0) return 'b-infra';
  if (t.indexOf('legado') >= 0 || t.indexOf('apps script') >= 0) return 'b-legado';
  if (t.indexOf('document') >= 0 || t.indexOf('kit') >= 0) return 'b-doc';
  return 'b-planta';
}

buildHtml();
