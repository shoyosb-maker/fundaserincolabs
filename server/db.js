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

CREATE TABLE IF NOT EXISTS custom_orders (
  id               TEXT PRIMARY KEY,
  numero           TEXT NOT NULL,
  account_id       TEXT DEFAULT '',
  cuenta           TEXT NOT NULL,
  contacto         TEXT DEFAULT '',
  telefono         TEXT DEFAULT '',
  producto         TEXT NOT NULL,
  material         TEXT NOT NULL,
  detalle          TEXT DEFAULT '',
  cantidad         INTEGER NOT NULL DEFAULT 1,
  precio           REAL NOT NULL DEFAULT 0,
  anticipo         REAL NOT NULL DEFAULT 0,
  estado           TEXT NOT NULL DEFAULT 'Recibido',
  prioridad        TEXT NOT NULL DEFAULT 'Normal',
  fecha_compromiso TEXT DEFAULT '',
  imagen           TEXT DEFAULT '',
  boceto           TEXT DEFAULT '',
  notas            TEXT DEFAULT '',
  origen           TEXT DEFAULT 'Manual',
  is_demo          INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_estado ON custom_orders(estado);

CREATE TABLE IF NOT EXISTS shipments (
  id            TEXT PRIMARY KEY,
  numero        TEXT NOT NULL,
  account_id    TEXT DEFAULT '',
  cuenta        TEXT DEFAULT '',
  contacto      TEXT DEFAULT '',
  direccion     TEXT DEFAULT '',
  ciudad        TEXT DEFAULT '',
  estado_geo    TEXT DEFAULT '',
  zip           TEXT DEFAULT '',
  transportista TEXT DEFAULT '',
  servicio      TEXT DEFAULT '',
  guia          TEXT DEFAULT '',
  estado        TEXT DEFAULT 'En tránsito',
  items         TEXT DEFAULT '',
  peso          TEXT DEFAULT '',
  destino       TEXT DEFAULT '',
  eta           TEXT DEFAULT '',
  valor         REAL DEFAULT 0,
  is_demo       INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shipment_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  titulo      TEXT DEFAULT '',
  detalle     TEXT DEFAULT '',
  fecha       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_shipment ON shipment_events(shipment_id);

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

-- Archivos originales de diseño (vectoriales, PDF, imágenes). El binario vive
-- en disco; aquí solo se guardan los metadatos.
CREATE TABLE IF NOT EXISTS order_files (
  id         TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL REFERENCES custom_orders(id) ON DELETE CASCADE,
  nombre     TEXT NOT NULL,
  mime       TEXT NOT NULL,
  ext        TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_order ON order_files(order_id);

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
  kind       TEXT NOT NULL DEFAULT 'documento',
  extracted  TEXT DEFAULT '',
  created_at TEXT NOT NULL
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
ensureColumn('custom_orders', 'is_demo', 'is_demo INTEGER NOT NULL DEFAULT 0');
ensureColumn('shipments', 'is_demo', 'is_demo INTEGER NOT NULL DEFAULT 0');
ensureColumn('quotes', 'is_demo', 'is_demo INTEGER NOT NULL DEFAULT 0');
ensureColumn('quotes', 'email_cliente', "email_cliente TEXT NOT NULL DEFAULT ''");
ensureColumn('quotes', 'enviada_at', "enviada_at TEXT NOT NULL DEFAULT ''");

/* ------------------------------------------------------------------ */
/* Fase 1: datos fiscales, direcciones, bodega, guías y auditoría      */
/* Todo es aditivo: ninguna columna ni tabla existente se renombra.    */
/* ------------------------------------------------------------------ */

ensureColumn('users', 'email', "email TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'tax_id', "tax_id TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'email', "email TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'tipo', "tipo TEXT NOT NULL DEFAULT 'empresa'");
ensureColumn('accounts', 'tags', "tags TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'notas', "notas TEXT NOT NULL DEFAULT ''");

ensureColumn('shipments', 'serie', "serie TEXT NOT NULL DEFAULT ''");
ensureColumn('shipments', 'bodega_id', "bodega_id TEXT NOT NULL DEFAULT ''");
ensureColumn('shipments', 'bultos', 'bultos INTEGER NOT NULL DEFAULT 1');
ensureColumn('shipments', 'valor_declarado', 'valor_declarado REAL NOT NULL DEFAULT 0');
ensureColumn('shipments', 'costo', 'costo REAL NOT NULL DEFAULT 0');
ensureColumn('shipments', 'notas', "notas TEXT NOT NULL DEFAULT ''");
ensureColumn('shipments', 'anulada', 'anulada INTEGER NOT NULL DEFAULT 0');
ensureColumn('shipments', 'reimpresiones', 'reimpresiones INTEGER NOT NULL DEFAULT 0');
ensureColumn('shipments', 'tracking_estado', "tracking_estado TEXT NOT NULL DEFAULT ''");
ensureColumn('shipments', 'tracking_actualizado', "tracking_actualizado TEXT NOT NULL DEFAULT ''");
ensureColumn('shipments', 'tracking_error', "tracking_error TEXT NOT NULL DEFAULT ''");

db.exec(`
-- Sede(s) de bodega. La operación usa una sola sede.
CREATE TABLE IF NOT EXISTS warehouses (
  id          TEXT PRIMARY KEY,
  nombre      TEXT NOT NULL,
  prefijo     TEXT NOT NULL DEFAULT 'LG',
  direccion   TEXT NOT NULL DEFAULT '',
  ciudad      TEXT NOT NULL DEFAULT '',
  estado      TEXT NOT NULL DEFAULT '',
  zip         TEXT NOT NULL DEFAULT '',
  telefono    TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',
  contacto    TEXT NOT NULL DEFAULT '',
  horario     TEXT NOT NULL DEFAULT '',
  capacidad   INTEGER NOT NULL DEFAULT 0,
  activa      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Ubicaciones internas (zona / rack / nivel) para custodia.
CREATE TABLE IF NOT EXISTS warehouse_locations (
  id           TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  zona         TEXT NOT NULL DEFAULT '',
  rack         TEXT NOT NULL DEFAULT '',
  nivel        TEXT NOT NULL DEFAULT '',
  etiqueta     TEXT NOT NULL DEFAULT '',
  capacidad    INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loc_warehouse ON warehouse_locations(warehouse_id);

-- Consecutivo de guías por prefijo de bodega.
CREATE TABLE IF NOT EXISTS shipment_counters (
  prefijo TEXT PRIMARY KEY,
  ultimo  INTEGER NOT NULL DEFAULT 0
);

-- Historial de custodia y de estados de cada envío.
CREATE TABLE IF NOT EXISTS shipment_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  estado      TEXT NOT NULL DEFAULT '',
  anterior    TEXT NOT NULL DEFAULT '',
  nota        TEXT NOT NULL DEFAULT '',
  actor       TEXT NOT NULL DEFAULT '',
  ts          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_shipment ON shipment_history(shipment_id);

-- Eventos de tracking normalizados (se deduplican por hash).
CREATE TABLE IF NOT EXISTS tracking_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  hash        TEXT NOT NULL,
  estado      TEXT NOT NULL DEFAULT '',
  descripcion TEXT NOT NULL DEFAULT '',
  ubicacion   TEXT NOT NULL DEFAULT '',
  ocurrido    TEXT NOT NULL DEFAULT '',
  fuente      TEXT NOT NULL DEFAULT 'usps',
  created_at  TEXT NOT NULL,
  UNIQUE(shipment_id, hash)
);
CREATE INDEX IF NOT EXISTS idx_tracking_shipment ON tracking_events(shipment_id);

-- Bitácora de consultas de tracking, incluidos los errores.
CREATE TABLE IF NOT EXISTS tracking_queries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id TEXT NOT NULL DEFAULT '',
  guia        TEXT NOT NULL DEFAULT '',
  ok          INTEGER NOT NULL DEFAULT 0,
  modo        TEXT NOT NULL DEFAULT '',
  mensaje     TEXT NOT NULL DEFAULT '',
  ts          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tracking_queries_ts ON tracking_queries(ts);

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
`);

/** Sede única por defecto (la operación actual solo tiene Hub Central). */
function seedWarehouse() {
  const total = Number(db.prepare('SELECT COUNT(*) AS n FROM warehouses').get().n);
  if (total > 0) return;
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO warehouses (id, nombre, prefijo, direccion, ciudad, estado, zip,
              telefono, email, contacto, horario, capacidad, activa, created_at, updated_at)
              VALUES ('WH-CENTRAL', 'Hub Central', 'FS', '', '', '', '', '', '', '', '', 0, 1, ?, ?)`)
    .run(now, now);
}

seedWarehouse();

/** Normaliza estados heredados de envíos a la escala de 9 estados. */
function migrateShipmentStates() {
  const cambios = [
    ['Retraso 24h', 'Con novedad'],
    ['En tránsito ', 'En tránsito'],
    ['Entregado ', 'Entregado']
  ];
  for (const [viejo, nuevo] of cambios) {
    if (viejo === nuevo) continue;
    db.prepare('UPDATE shipments SET estado = ? WHERE estado = ?').run(nuevo, viejo);
  }
  db.prepare(`UPDATE shipments SET bodega_id = 'WH-CENTRAL' WHERE bodega_id = ''`).run();
}

migrateShipmentStates();

/** Alinea el consecutivo de cada prefijo con la serie más alta ya emitida. */
function syncCounters() {
  const rows = db.prepare("SELECT serie FROM shipments WHERE serie <> ''").all();
  const upsert = db.prepare(`INSERT INTO shipment_counters (prefijo, ultimo) VALUES (?, ?)
    ON CONFLICT(prefijo) DO UPDATE SET ultimo = MAX(ultimo, excluded.ultimo)`);
  for (const row of rows) {
    const m = String(row.serie || '').match(/^([A-Za-z0-9]+)-(\d+)$/);
    if (m) upsert.run(m[1], parseInt(m[2], 10));
  }
}

syncCounters();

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
 * Coherencia entre entornos: pedidos, envíos y cotizaciones heredan la bandera
 * `is_demo` de su cuenta, en ambos sentidos. Así el entorno real y el de
 * simulación quedan aislados: marcar o desmarcar una cuenta arrastra sus
 * registros al mismo entorno.
 */
function syncDemoLinks() {
  const tables = ['custom_orders', 'shipments', 'quotes'];
  for (const table of tables) {
    db.exec(`
      UPDATE ${table} SET is_demo = (SELECT a.is_demo FROM accounts a WHERE a.id = ${table}.account_id)
       WHERE account_id <> '' AND account_id IN (SELECT id FROM accounts);
      UPDATE ${table} SET is_demo = (SELECT a.is_demo FROM accounts a WHERE a.nombre = ${table}.cuenta LIMIT 1)
       WHERE account_id = '' AND cuenta IN (SELECT nombre FROM accounts);
    `);
  }
}

syncDemoLinks();

module.exports = { db, DB_PATH };
