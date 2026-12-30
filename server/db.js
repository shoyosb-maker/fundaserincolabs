'use strict';

/**
 * Capa de datos: SQLite nativo de Node (node:sqlite).
 * El archivo vive fuera del repositorio, en /var/lib/fundaserinco-crm/crm.db.
 */

const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'crm.db');
const SEED_DIR = path.join(__dirname, 'seed');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Usuarios del CRM: el super usuario y los colaboradores que crea.
-- La contraseña va cifrada con scrypt; los permisos como objeto JSON.
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  usuario       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre        TEXT NOT NULL DEFAULT '',
  rol           TEXT NOT NULL DEFAULT 'lectura',
  password_hash TEXT NOT NULL,
  activo        INTEGER NOT NULL DEFAULT 1,
  permisos      TEXT NOT NULL DEFAULT '{}',
  debe_cambiar  INTEGER NOT NULL DEFAULT 0,
  tema          TEXT NOT NULL DEFAULT '',
  avatar        TEXT NOT NULL DEFAULT '',
  creado        TEXT NOT NULL,
  actualizado   TEXT NOT NULL,
  ultimo_acceso TEXT NOT NULL DEFAULT ''
);

-- Permisos por rol: si hay fila aquí, manda sobre los valores por defecto del
-- código. Al asignar un rol, el usuario recibe estos permisos.
CREATE TABLE IF NOT EXISTS role_permissions (
  role       TEXT PRIMARY KEY,
  permisos   TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS accounts (
  id         TEXT PRIMARY KEY,
  nombre     TEXT NOT NULL,
  industria  TEXT DEFAULT '',
  tamano     TEXT DEFAULT '',
  direccion  TEXT DEFAULT '',
  ciudad     TEXT DEFAULT '',
  estado     TEXT DEFAULT '',
  zip        TEXT DEFAULT '',
  contacto   TEXT DEFAULT '',
  telefono   TEXT DEFAULT '',
  salud      INTEGER DEFAULT 0,
  arr        REAL DEFAULT 0,
  riesgo     TEXT DEFAULT '',
  owner      TEXT DEFAULT '',
  owner_id   TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotes (
  id         TEXT PRIMARY KEY,
  numero     TEXT NOT NULL,
  cuenta     TEXT NOT NULL,
  account_id TEXT DEFAULT '',
  estado     TEXT NOT NULL DEFAULT 'borrador',
  descuento  REAL NOT NULL DEFAULT 0,
  envio      REAL NOT NULL DEFAULT 0,
  moneda     TEXT NOT NULL DEFAULT 'USD',
  validez    TEXT DEFAULT '',
  firmante   TEXT DEFAULT '',
  email_cliente TEXT NOT NULL DEFAULT '',
  enviada_at    TEXT NOT NULL DEFAULT '',
  is_demo    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quote_items (
  id       TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  order_id TEXT DEFAULT '',
  concepto TEXT DEFAULT '',
  detalle  TEXT DEFAULT '',
  cantidad REAL NOT NULL DEFAULT 1,
  unidad   TEXT DEFAULT 'pieza',
  precio   REAL NOT NULL DEFAULT 0,
  orden    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_items_quote ON quote_items(quote_id);

-- Estado compartido de las pantallas que antes vivían solo en localStorage.
CREATE TABLE IF NOT EXISTS app_state (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Archivos adjuntos del chat de IA y de las conversaciones (audio, imagen,
-- documento). El binario vive en disco; aquí solo se guardan los metadatos.
CREATE TABLE IF NOT EXISTS attachments (
  id         TEXT PRIMARY KEY,
  scope      TEXT NOT NULL DEFAULT 'ai',
  ref_id     TEXT DEFAULT '',
  nombre     TEXT NOT NULL,
  mime       TEXT NOT NULL,
  ext        TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'documento',
  extracted   TEXT DEFAULT '',
  created_at  TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_attach_ref ON attachments(ref_id);

-- Eventos recibidos por los webhooks públicos (Meta). Se guardan para poder
-- revisarlos desde Ajustes y para saber si la firma HMAC era válida.
CREATE TABLE IF NOT EXISTS webhook_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  source       TEXT NOT NULL DEFAULT 'meta',
  object_type  TEXT NOT NULL DEFAULT '',
  kind         TEXT NOT NULL DEFAULT '',
  summary      TEXT NOT NULL DEFAULT '',
  payload      TEXT NOT NULL DEFAULT '',
  signature_ok INTEGER NOT NULL DEFAULT 0,
  simulado     INTEGER NOT NULL DEFAULT 0,
  remote_ip    TEXT NOT NULL DEFAULT '',
  received_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_received ON webhook_events(received_at);

-- Correos salientes: borradores de la IA, envíos manuales y su historial.
-- Los adjuntos se guardan como metadatos JSON; el binario vive en files/.
CREATE TABLE IF NOT EXISTS emails (
  id         TEXT PRIMARY KEY,
  para       TEXT NOT NULL DEFAULT '',
  cc         TEXT NOT NULL DEFAULT '',
  contacto   TEXT NOT NULL DEFAULT '',
  cuenta     TEXT NOT NULL DEFAULT '',
  account_id TEXT NOT NULL DEFAULT '',
  asunto     TEXT NOT NULL DEFAULT '',
  cuerpo     TEXT NOT NULL DEFAULT '',
  estado     TEXT NOT NULL DEFAULT 'borrador',
  origen     TEXT NOT NULL DEFAULT 'manual',
  secuencia  TEXT NOT NULL DEFAULT '',
  paso       TEXT NOT NULL DEFAULT '',
  adjuntos   TEXT NOT NULL DEFAULT '',
  error      TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  creado     TEXT NOT NULL,
  enviado_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_emails_creado ON emails(creado);
CREATE INDEX IF NOT EXISTS idx_emails_estado ON emails(estado);
`);

function readSeed(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(SEED_DIR, name), 'utf8'));
  } catch (err) {
    return fallback;
  }
}

/** Columna is_demo: separa las cuentas de ejemplo de las reales. */
function ensureDemoColumn() {
  const cols = db.prepare('PRAGMA table_info(accounts)').all();
  if (cols.some((c) => c.name === 'is_demo')) return;
  db.exec('ALTER TABLE accounts ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');
  // Las cuentas que ya existían vienen del seed: son de demostración.
  db.exec('UPDATE accounts SET is_demo = 1');
}

ensureDemoColumn();

/** Columnas nuevas para separar datos de prueba y asignar cuentas a usuarios. */
function ensureColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (cols.some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

ensureColumn('accounts', 'owner_id', "owner_id TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'tema', "tema TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'avatar', "avatar TEXT NOT NULL DEFAULT ''");
ensureColumn('quotes', 'is_demo', 'is_demo INTEGER NOT NULL DEFAULT 0');
ensureColumn('quotes', 'email_cliente', "email_cliente TEXT NOT NULL DEFAULT ''");
ensureColumn('quotes', 'enviada_at', "enviada_at TEXT NOT NULL DEFAULT ''");

/* ------------------------------------------------------------------ */
/* Fase 1: datos fiscales, direcciones y auditoría                     */
/* Todo es aditivo: ninguna columna ni tabla existente se renombra.    */
/* ------------------------------------------------------------------ */

ensureColumn('users', 'email', "email TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'tax_id', "tax_id TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'email', "email TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'tipo', "tipo TEXT NOT NULL DEFAULT 'empresa'");
ensureColumn('accounts', 'tags', "tags TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'notas', "notas TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'pass_temporal', "pass_temporal TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'gestion', "gestion TEXT NOT NULL DEFAULT 'frio'");
ensureColumn('accounts', 'notas_at', "notas_at TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'notas_por', "notas_por TEXT NOT NULL DEFAULT ''");
ensureColumn('attachments', 'uploaded_by', "uploaded_by TEXT NOT NULL DEFAULT ''");

db.exec(`
-- Bitácora de auditoría de cambios relevantes.
CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id   TEXT NOT NULL DEFAULT '',
  actor      TEXT NOT NULL DEFAULT '',
  accion     TEXT NOT NULL,
  entidad    TEXT NOT NULL,
  entidad_id TEXT NOT NULL DEFAULT '',
  detalle    TEXT NOT NULL DEFAULT '',
  ts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entidad);

-- Registro de intentos de inicio de sesión (solo lo consulta el super usuario).
CREATE TABLE IF NOT EXISTS login_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL DEFAULT '',
  usuario    TEXT NOT NULL DEFAULT '',
  nombre     TEXT NOT NULL DEFAULT '',
  rol        TEXT NOT NULL DEFAULT '',
  ok         INTEGER NOT NULL DEFAULT 1,
  motivo     TEXT NOT NULL DEFAULT '',
  ip         TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  ts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_log_ts ON login_log(ts);
CREATE INDEX IF NOT EXISTS idx_login_log_user ON login_log(usuario);

-- Plantillas bilingües de correo transaccional.
CREATE TABLE IF NOT EXISTS email_templates (
  key        TEXT PRIMARY KEY,
  nombre     TEXT NOT NULL,
  asunto_es  TEXT NOT NULL DEFAULT '',
  asunto_en  TEXT NOT NULL DEFAULT '',
  cuerpo_es  TEXT NOT NULL DEFAULT '',
  cuerpo_en  TEXT NOT NULL DEFAULT '',
  activo     INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

-- Correos transaccionales disparados (ref_key evita duplicados).
CREATE TABLE IF NOT EXISTS email_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  plantilla  TEXT NOT NULL,
  ref_id     TEXT NOT NULL DEFAULT '',
  ref_key    TEXT NOT NULL,
  para       TEXT NOT NULL DEFAULT '',
  estado     TEXT NOT NULL DEFAULT '',
  mensaje    TEXT NOT NULL DEFAULT '',
  ts         TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_event_key ON email_events(ref_key);
CREATE INDEX IF NOT EXISTS idx_email_event_ts ON email_events(ts);

-- Cargas CSV ejecutadas.
CREATE TABLE IF NOT EXISTS import_jobs (
  id         TEXT PRIMARY KEY,
  tipo       TEXT NOT NULL,
  total      INTEGER NOT NULL DEFAULT 0,
  creados    INTEGER NOT NULL DEFAULT 0,
  rechazados INTEGER NOT NULL DEFAULT 0,
  detalle    TEXT NOT NULL DEFAULT '',
  actor      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- Direcciones múltiples por cliente (envío, facturación, bodega).
CREATE TABLE IF NOT EXISTS account_addresses (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  tipo          TEXT NOT NULL DEFAULT 'envio',
  etiqueta      TEXT NOT NULL DEFAULT '',
  linea1        TEXT NOT NULL DEFAULT '',
  linea2        TEXT NOT NULL DEFAULT '',
  ciudad        TEXT NOT NULL DEFAULT '',
  estado        TEXT NOT NULL DEFAULT '',
  zip           TEXT NOT NULL DEFAULT '',
  pais          TEXT NOT NULL DEFAULT 'Colombia',
  predeterminada INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_addr_account ON account_addresses(account_id);

-- Tokens de recuperación de contraseña (autoservicio).
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  expira     TEXT NOT NULL,
  usado      INTEGER NOT NULL DEFAULT 0,
  creado     TEXT NOT NULL
);
-- Fase 3: leads de Meta Lead Ads (deduplicados por leadgen_id).
CREATE TABLE IF NOT EXISTS meta_leads (
  id            TEXT PRIMARY KEY,
  leadgen_id    TEXT NOT NULL,
  form_id       TEXT NOT NULL DEFAULT '',
  form_name     TEXT NOT NULL DEFAULT '',
  campaign_id   TEXT NOT NULL DEFAULT '',
  campaign_name TEXT NOT NULL DEFAULT '',
  ad_id         TEXT NOT NULL DEFAULT '',
  ad_name       TEXT NOT NULL DEFAULT '',
  nombre        TEXT NOT NULL DEFAULT '',
  email         TEXT NOT NULL DEFAULT '',
  telefono      TEXT NOT NULL DEFAULT '',
  ciudad        TEXT NOT NULL DEFAULT '',
  estado_geo    TEXT NOT NULL DEFAULT '',
  zip           TEXT NOT NULL DEFAULT '',
  owner         TEXT NOT NULL DEFAULT '',
  deal_id       TEXT NOT NULL DEFAULT '',
  estado        TEXT NOT NULL DEFAULT 'nuevo',
  raw           TEXT NOT NULL DEFAULT '',
  origen        TEXT NOT NULL DEFAULT 'lead_ads',
  is_demo       INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_meta_lead ON meta_leads(leadgen_id);
CREATE INDEX IF NOT EXISTS idx_meta_lead_campaign ON meta_leads(campaign_name);

-- Fase 3: plantillas de WhatsApp y cola idempotente con reintentos.
CREATE TABLE IF NOT EXISTS wa_templates (
  key        TEXT PRIMARY KEY,
  nombre     TEXT NOT NULL,
  idioma     TEXT NOT NULL DEFAULT 'es',
  categoria  TEXT NOT NULL DEFAULT 'UTILITY',
  cuerpo     TEXT NOT NULL DEFAULT '',
  estado     TEXT NOT NULL DEFAULT 'borrador',
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS wa_outbox (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  idem_key  TEXT NOT NULL,
  telefono  TEXT NOT NULL DEFAULT '',
  plantilla TEXT NOT NULL DEFAULT '',
  vars      TEXT NOT NULL DEFAULT '',
  estado    TEXT NOT NULL DEFAULT '',
  intentos  INTEGER NOT NULL DEFAULT 0,
  mensaje   TEXT NOT NULL DEFAULT '',
  ts        TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_outbox_key ON wa_outbox(idem_key);

-- Fase 4: trazabilidad y límites de uso de la IA.
CREATE TABLE IF NOT EXISTS ai_audit (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  proposito TEXT NOT NULL,
  proveedor TEXT NOT NULL DEFAULT '',
  modelo    TEXT NOT NULL DEFAULT '',
  ok        INTEGER NOT NULL DEFAULT 0,
  tokens    INTEGER NOT NULL DEFAULT 0,
  ms        INTEGER NOT NULL DEFAULT 0,
  actor     TEXT NOT NULL DEFAULT '',
  detalle   TEXT NOT NULL DEFAULT '',
  ts        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_audit_ts ON ai_audit(ts);

-- Cartera de clientes: qué comerciales atienden cada cliente.
-- Un cliente puede tener varios comerciales; al retirar uno la fila se conserva
-- con removed_at para que quede el historial de la asignación.
CREATE TABLE IF NOT EXISTS account_assignments (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL,
  user_nombre     TEXT NOT NULL DEFAULT '',
  asignado_por_id TEXT NOT NULL DEFAULT '',
  asignado_por    TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  removed_at      TEXT NOT NULL DEFAULT '',
  removed_por     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_assign_account ON account_assignments(account_id);
CREATE INDEX IF NOT EXISTS idx_assign_user ON account_assignments(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_assign_activa
  ON account_assignments(account_id, user_id) WHERE removed_at = '';

-- Agenda: reuniones con clientes (la videollamada se guarda como enlace).
-- Fecha y hora se guardan como texto local (YYYY-MM-DD y HH:mm) para que el
-- calendario no se desplace por zonas horarias.
CREATE TABLE IF NOT EXISTS meetings (
  id            TEXT PRIMARY KEY,
  titulo        TEXT NOT NULL,
  tipo          TEXT NOT NULL DEFAULT 'reunion',
  account_id    TEXT NOT NULL DEFAULT '',
  cuenta        TEXT NOT NULL DEFAULT '',
  fecha         TEXT NOT NULL,
  hora          TEXT NOT NULL,
  duracion      INTEGER NOT NULL DEFAULT 30,
  proveedor     TEXT NOT NULL DEFAULT '',
  enlace        TEXT NOT NULL DEFAULT '',
  descripcion   TEXT NOT NULL DEFAULT '',
  asistentes    TEXT NOT NULL DEFAULT '[]',
  estado        TEXT NOT NULL DEFAULT 'programada',
  creado_por_id TEXT NOT NULL DEFAULT '',
  creado_por    TEXT NOT NULL DEFAULT '',
  creado        TEXT NOT NULL,
  actualizado   TEXT NOT NULL,
  is_demo       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_meetings_fecha ON meetings(fecha);
CREATE INDEX IF NOT EXISTS idx_meetings_account ON meetings(account_id);

-- Proyectos realizados: casos de éxito que el equipo comercial muestra a los clientes.
CREATE TABLE IF NOT EXISTS projects (
  id            TEXT PRIMARY KEY,
  titulo        TEXT NOT NULL,
  cliente       TEXT NOT NULL DEFAULT '',
  account_id    TEXT NOT NULL DEFAULT '',
  sector        TEXT NOT NULL DEFAULT '',
  ciudad        TEXT NOT NULL DEFAULT '',
  departamento  TEXT NOT NULL DEFAULT '',
  fecha         TEXT NOT NULL DEFAULT '',
  estado        TEXT NOT NULL DEFAULT 'vigente',
  resumen       TEXT NOT NULL DEFAULT '',
  resultados    TEXT NOT NULL DEFAULT '',
  servicios     TEXT NOT NULL DEFAULT '',
  valor         INTEGER NOT NULL DEFAULT 0,
  enlace        TEXT NOT NULL DEFAULT '',
  destacado     INTEGER NOT NULL DEFAULT 0,
  creado_por_id TEXT NOT NULL DEFAULT '',
  creado_por    TEXT NOT NULL DEFAULT '',
  creado        TEXT NOT NULL,
  actualizado   TEXT NOT NULL,
  is_demo       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_projects_fecha ON projects(fecha);

-- Material de apoyo: guías, documentos y enlaces para los comerciales.
CREATE TABLE IF NOT EXISTS library_items (
  id            TEXT PRIMARY KEY,
  titulo        TEXT NOT NULL,
  categoria     TEXT NOT NULL DEFAULT 'Guía de ventas',
  tipo          TEXT NOT NULL DEFAULT 'guia',
  resumen       TEXT NOT NULL DEFAULT '',
  contenido     TEXT NOT NULL DEFAULT '',
  enlace        TEXT NOT NULL DEFAULT '',
  etiquetas     TEXT NOT NULL DEFAULT '',
  fijado        INTEGER NOT NULL DEFAULT 0,
  creado_por_id TEXT NOT NULL DEFAULT '',
  creado_por    TEXT NOT NULL DEFAULT '',
  creado        TEXT NOT NULL,
  actualizado   TEXT NOT NULL,
  is_demo       INTEGER NOT NULL DEFAULT 0
);
`);

/* Los proyectos que ya existían se registraron como realizados. */
ensureColumn('projects', 'estado', "estado TEXT NOT NULL DEFAULT 'finalizado'");

/* ------------------------------------------------------------------ */
/* Sala de reuniones: estado de la sala y asistencias                  */
/* ------------------------------------------------------------------ */

ensureColumn('meetings', 'sala_estado', "sala_estado TEXT NOT NULL DEFAULT ''");
ensureColumn('meetings', 'sala_abierta', "sala_abierta TEXT NOT NULL DEFAULT ''");
ensureColumn('meetings', 'sala_cerrada', "sala_cerrada TEXT NOT NULL DEFAULT ''");
ensureColumn('meetings', 'sala_por', "sala_por TEXT NOT NULL DEFAULT ''");

/* Invitados: cuentas atadas a una reunión que caducan al terminarla. */
ensureColumn('users', 'acceso_hasta', "acceso_hasta TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'reunion_id', "reunion_id TEXT NOT NULL DEFAULT ''");

db.exec(`
-- Quién entró a la sala de una reunión y cuánto estuvo.
CREATE TABLE IF NOT EXISTS meeting_attendance (
  id          TEXT PRIMARY KEY,
  meeting_id  TEXT NOT NULL,
  user_id     TEXT NOT NULL DEFAULT '',
  nombre      TEXT NOT NULL DEFAULT '',
  rol         TEXT NOT NULL DEFAULT 'asistente',
  entro       TEXT NOT NULL,
  salio       TEXT NOT NULL DEFAULT '',
  segundos    INTEGER NOT NULL DEFAULT 0,
  admitido    INTEGER NOT NULL DEFAULT 0,
  is_demo     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_attendance_meeting ON meeting_attendance(meeting_id);
`);

/**
 * El CRM dejó de usar la operación logística (pedidos, envíos, bodega y
 * tracking USPS): se eliminan esas tablas y sus archivos al arrancar.
 */
function dropLegacyLogistics() {
  const tables = [
    'shipment_events', 'shipment_history', 'tracking_events', 'tracking_queries',
    'shipment_counters', 'order_files', 'shipments', 'custom_orders',
    'warehouse_locations', 'warehouses'
  ];
  for (const table of tables) db.exec(`DROP TABLE IF EXISTS ${table}`);

  // Plantillas de correo y WhatsApp que hablaban de guías y envíos.
  try {
    db.prepare(`DELETE FROM email_templates WHERE key IN
      ('guia_generada','estado_envio','entrega_confirmada','novedad_registrada')`).run();
    db.prepare(`DELETE FROM wa_templates WHERE key IN
      ('wa_guia_generada','wa_estado_envio','wa_entrega')`).run();
  } catch (err) {
    /* Las tablas de plantillas se crean más abajo en instalaciones nuevas. */
  }

  const filesDir = process.env.FILES_DIR || path.join(__dirname, 'data', 'files');
  try {
    for (const entry of fs.readdirSync(filesDir)) {
      fs.rmSync(path.join(filesDir, entry), { force: true, recursive: true });
    }
  } catch (err) {
    /* La carpeta puede no existir en una instalación nueva. */
  }
}

dropLegacyLogistics();

/** Carga inicial: cuentas y ajustes solo si las tablas están vacías. */
function seedIfEmpty() {
  const accounts = db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n;
  if (Number(accounts) === 0) {
    const list = readSeed('accounts.json', []);
    const insert = db.prepare(`
      INSERT INTO accounts (id, nombre, industria, tamano, direccion, ciudad, estado, zip,
                            contacto, telefono, salud, arr, riesgo, owner, created_at, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`);
    const now = new Date().toISOString();
    for (const a of list) {
      insert.run(a.id, a.nombre, a.industria || '', a.tamano || '', a.direccion || '',
        a.ciudad || '', a.estado || '', a.zip || '', a.contacto || '', a.telefono || '',
        Number(a.salud) || 0, Number(a.arr) || 0, a.riesgo || '', a.owner || '', now);
    }
  }

  const settings = db.prepare('SELECT COUNT(*) AS n FROM settings').get().n;
  if (Number(settings) === 0) {
    const defaults = readSeed('settings.json', {});
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries(defaults)) {
      insert.run(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
  }
}

seedIfEmpty();

/**
 * Coherencia entre entornos: las cotizaciones heredan la bandera `is_demo` de
 * su cuenta, en ambos sentidos. Así el entorno real y el de simulación quedan
 * aislados: marcar o desmarcar una cuenta arrastra sus registros al mismo
 * entorno.
 */
function syncDemoLinks() {
  for (const table of ['quotes']) {
    db.exec(`
      UPDATE ${table} SET is_demo = (SELECT a.is_demo FROM accounts a WHERE a.id = ${table}.account_id)
       WHERE account_id <> '' AND account_id IN (SELECT id FROM accounts);
      UPDATE ${table} SET is_demo = (SELECT a.is_demo FROM accounts a WHERE a.nombre = ${table}.cuenta LIMIT 1)
       WHERE account_id = '' AND cuenta IN (SELECT nombre FROM accounts);
    `);
  }
}

syncDemoLinks();

/* ------------------------------------------------------------------ */
/* Base maestra de clientes (Excel histórico)                          */
/* Columnas y tablas aditivas: la ficha 360° y la cartera siguen igual. */
/* ------------------------------------------------------------------ */

ensureColumn('accounts', 'clasificacion', "clasificacion TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'tipo_relacion', "tipo_relacion TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'estado_cliente', "estado_cliente TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'sitio_web', "sitio_web TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'ciudades', "ciudades TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'departamentos', "departamentos TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'celulares', "celulares TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'correos', "correos TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'telefonos_originales', "telefonos_originales TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'responsable_historico', "responsable_historico TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'ultimo_contacto', "ultimo_contacto TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'variantes_nombre', "variantes_nombre TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'ids_origen', "ids_origen TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'datos_tecnicos', "datos_tecnicos TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'fuentes', "fuentes TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'num_origenes', 'num_origenes INTEGER NOT NULL DEFAULT 0');
ensureColumn('accounts', 'num_conversaciones', 'num_conversaciones INTEGER NOT NULL DEFAULT 0');
ensureColumn('accounts', 'criterio_consolidacion', "criterio_consolidacion TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'alertas', "alertas TEXT NOT NULL DEFAULT ''");

db.exec(`
-- Contactos de la base maestra: una fila por contacto asociado a un cliente.
CREATE TABLE IF NOT EXISTS account_contacts (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  nombre          TEXT NOT NULL DEFAULT '',
  cargo           TEXT NOT NULL DEFAULT '',
  celulares       TEXT NOT NULL DEFAULT '',
  correos         TEXT NOT NULL DEFAULT '',
  telefonos       TEXT NOT NULL DEFAULT '',
  ciudad          TEXT NOT NULL DEFAULT '',
  responsable     TEXT NOT NULL DEFAULT '',
  observaciones   TEXT NOT NULL DEFAULT '',
  calidad_celular TEXT NOT NULL DEFAULT '',
  fuentes         TEXT NOT NULL DEFAULT '',
  num_origenes    INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_account ON account_contacts(account_id);

-- Conversaciones y gestiones históricas consolidadas por cliente.
CREATE TABLE IF NOT EXISTS account_interactions (
  id                   TEXT PRIMARY KEY,
  account_id           TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contacto             TEXT NOT NULL DEFAULT '',
  fecha                TEXT NOT NULL DEFAULT '',
  fecha_original       TEXT NOT NULL DEFAULT '',
  tipo                 TEXT NOT NULL DEFAULT '',
  detalle              TEXT NOT NULL DEFAULT '',
  proximo_paso         TEXT NOT NULL DEFAULT '',
  prioridad            TEXT NOT NULL DEFAULT '',
  cuenta_conversacion  INTEGER NOT NULL DEFAULT 0,
  fuentes              TEXT NOT NULL DEFAULT '',
  created_at           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_interactions_account ON account_interactions(account_id);

-- Comentarios de trabajo por cliente: temas hablados, dolores, cosas por atender y avances.
CREATE TABLE IF NOT EXISTS account_comments (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  autor_id   TEXT NOT NULL DEFAULT '',
  autor      TEXT NOT NULL DEFAULT '',
  tipo       TEXT NOT NULL DEFAULT 'tema',
  texto      TEXT NOT NULL DEFAULT '',
  resuelto   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_account_comments_account ON account_comments(account_id, created_at DESC);

-- Pipeline de clientes actuales: cada cuenta de la base puede ir avanzando de
-- etapa comercial (sin gestión por defecto) con su siguiente acción y notas.
CREATE TABLE IF NOT EXISTS client_pipeline (
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  etapa            TEXT NOT NULL DEFAULT 'sin_gestion',
  siguiente_accion TEXT NOT NULL DEFAULT '',
  notas            TEXT NOT NULL DEFAULT '',
  valor            REAL NOT NULL DEFAULT 0,
  updated_at       TEXT NOT NULL,
  updated_by       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_client_pipeline_etapa ON client_pipeline(etapa);

-- Historial de análisis del demo VozIA (sección Demos), por usuario del CRM.
CREATE TABLE IF NOT EXISTS demo_vozia_historial (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL DEFAULT '',
  user_name  TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  source     TEXT NOT NULL DEFAULT 'call',
  agent_name TEXT NOT NULL DEFAULT '',
  duration   INTEGER NOT NULL DEFAULT 0,
  turns      INTEGER NOT NULL DEFAULT 0,
  transcript TEXT NOT NULL DEFAULT '[]',
  analysis   TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_vozia_hist_user ON demo_vozia_historial(user_id, created_at DESC);
`);

/* ------------------------------------------------------------------ */
/* Academia comercial: manual, guías y plantillas que se siembran en   */
/* Material de apoyo la primera vez y nunca pisan ediciones del equipo.*/
/* ------------------------------------------------------------------ */

function seedAcademiaLibrary() {
  try {
    const archivo = path.join(__dirname, 'media', 'academia-library.json');
    if (!fs.existsSync(archivo)) return;
    const items = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    if (!Array.isArray(items) || !items.length) return;
    const ahora = new Date().toISOString();
    const insertar = db.prepare(`INSERT OR IGNORE INTO library_items
      (id, titulo, categoria, tipo, resumen, contenido, enlace, etiquetas, fijado,
       creado_por_id, creado_por, creado, actualizado, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'Academia Fundaserinco', ?, ?, ?)`);
    let nuevos = 0;
    for (const it of items) {
      const base = String((it && it.id) || '').trim();
      if (!/^MAT-CAP-\d{2}$/.test(base) || !it.titulo || !it.contenido) continue;
      for (const flag of [0, 1]) {
        const id = flag ? base + '-SIM' : base;
        const res = insertar.run(
          id, String(it.titulo), String(it.categoria || 'Capacitación'), String(it.tipo || 'guia'),
          String(it.resumen || ''), String(it.contenido), String(it.enlace || ''),
          Array.isArray(it.etiquetas) ? it.etiquetas.join(', ') : String(it.etiquetas || ''),
          it.fijado === false ? 0 : 1, ahora, ahora, flag
        );
        if (res && res.changes) nuevos += Number(res.changes) || 0;
      }
    }
    if (nuevos) console.log(`Academia: ${nuevos} materiales de capacitación sembrados en Material de apoyo.`);
  } catch (err) {
    console.error('Academia: no se pudo sembrar la biblioteca: ' + err.message);
  }
}

seedAcademiaLibrary();

module.exports = { db, DB_PATH };
