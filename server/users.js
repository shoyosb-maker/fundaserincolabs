'use strict';

/**
 * Usuarios del CRM: super usuario y colaboradores.
 * Las contraseñas se guardan con scrypt (sal aleatoria por usuario) y los
 * permisos como un objeto JSON de claves conocidas.
 *
 * Cuando el super usuario asigna una contraseña provisional, se guarda
 * cifrada con AES-256-GCM (clave en el servidor) para poder mostrársela
 * hasta que la persona elija la suya; en ese momento se borra.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db, DB_PATH } = require('./db');

/* ------------------------------------------------------------------ */
/* Contraseñas provisionales (cifrado reversible, solo el super usuario) */
/* ------------------------------------------------------------------ */

let CLAVE_TEMPORALES = null;

function claveTemporales() {
  if (CLAVE_TEMPORALES) return CLAVE_TEMPORALES;
  const archivo = path.join(path.dirname(DB_PATH), '.passkey');
  try {
    const guardada = fs.readFileSync(archivo);
    if (guardada.length === 32) {
      CLAVE_TEMPORALES = guardada;
      return CLAVE_TEMPORALES;
    }
  } catch (err) {
    /* Primera vez: se genera abajo. */
  }
  const clave = crypto.randomBytes(32);
  try {
    fs.writeFileSync(archivo, clave, { mode: 0o600 });
  } catch (err) {
    console.error('Aviso: no se pudo guardar la clave de contraseñas provisionales: ' + err.message);
  }
  CLAVE_TEMPORALES = clave;
  return CLAVE_TEMPORALES;
}

/** Cifra la contraseña provisional para poder mostrarla mientras esté pendiente. */
function cifrarProvisional(texto) {
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', claveTemporales(), iv);
    const datos = Buffer.concat([cipher.update(String(texto), 'utf8'), cipher.final()]);
    return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), datos.toString('base64url')].join('.');
  } catch (err) {
    return '';
  }
}

function descifrarProvisional(valor) {
  try {
    const [iv, tag, datos] = String(valor || '').split('.');
    if (!iv || !tag || !datos) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', claveTemporales(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(datos, 'base64url')), decipher.final()]).toString('utf8');
  } catch (err) {
    return '';
  }
}

/* Catálogo de permisos: secciones visibles y acciones sensibles. */
const SECTIONS = [
  { key: 'dashboard', label: 'Centro de mando', icon: 'space_dashboard' },
  { key: 'pipeline', label: 'Pipeline', icon: 'view_kanban' },
  { key: 'clients', label: 'Clientes', icon: 'groups' },
  { key: 'account', label: 'Cuentas 360°', icon: 'domain' },
  { key: 'agenda', label: 'Agenda', icon: 'calendar_month' },
  { key: 'sala', label: 'Sala de reuniones', icon: 'videocam' },
  { key: 'projects', label: 'Proyectos', icon: 'workspaces' },
  { key: 'marketing', label: 'Marketing y Diseño', icon: 'campaign' },
  { key: 'legal', label: 'Jurídico', icon: 'gavel' },
  { key: 'library', label: 'Material de apoyo', icon: 'library_books' },
  { key: 'demos', label: 'Demos', icon: 'smart_display' },
  { key: 'characters', label: 'Ingenieros', icon: 'engineering' },
  { key: 'quotes', label: 'Cotizaciones', icon: 'receipt_long' },
  { key: 'inbox', label: 'Bandeja IA', icon: 'mark_email_unread' },
  { key: 'chats', label: 'Conversaciones', icon: 'forum' },
  { key: 'automations', label: 'Automatizaciones', icon: 'bolt' },
  { key: 'analytics', label: 'Ventas y alcances', icon: 'leaderboard' },
  { key: 'reports', label: 'Informes', icon: 'summarize' },
  { key: 'imports', label: 'Importar', icon: 'upload_file' },
  { key: 'ia', label: 'IA', icon: 'auto_awesome' },
  { key: 'integrations', label: 'Integraciones', icon: 'hub' },
  { key: 'settings', label: 'Ajustes', icon: 'settings' }
];

const ACTIONS = [
  { key: 'edit', label: 'Crear y editar registros', icon: 'edit' },
  { key: 'assign', label: 'Asignar clientes y ver toda la cartera', icon: 'switch_account' },
  { key: 'ai', label: 'Usar el asistente de IA', icon: 'auto_awesome' },
  { key: 'email', label: 'Enviar correos', icon: 'mail' },
  { key: 'delete', label: 'Eliminar registros', icon: 'delete' },
  { key: 'data', label: 'Exportar, limpiar datos y cambiar modo', icon: 'database' }
];

const ALL_KEYS = SECTIONS.map((s) => s.key).concat(ACTIONS.map((a) => a.key));

/**
 * Apariencia por usuario: colores de menú, tarjetas y tipografía.
 * Se guarda como JSON en `users.tema` y se valida contra estas listas.
 */
const THEME_FONTS = {
  instrument: "'Instrument Sans', system-ui, sans-serif",
  inter: "'Inter', system-ui, sans-serif",
  dmsans: "'DM Sans', system-ui, sans-serif",
  sora: "'Sora', system-ui, sans-serif",
  manrope: "'Manrope', system-ui, sans-serif",
  plex: "'IBM Plex Sans', system-ui, sans-serif",
  grotesk: "'Space Grotesk', system-ui, sans-serif",
  system: 'system-ui, -apple-system, Segoe UI, sans-serif'
};

const THEME_COLOR_KEYS = [
  'acento', 'acento2', 'acento3', 'esfera', 'riel', 'fondo', 'tarjeta', 'texto',
  'chatSurface', 'chatOutgoing', 'chatIncoming'
];

const THEME_DEFAULT = {
  acento: '#91CDFF',
  acento2: '#FFB598',
  acento3: '#87CEFF',
  esfera: '#BFE4FF',
  riel: '#0F1019',
  fondo: '#0B0E15',
  tarjeta: '#151A24',
  chatSurface: '#42494F',
  chatOutgoing: '#2456D6',
  chatIncoming: '#E1E5EA',
  tipografia: 'instrument',
  radio: 18,
  fondoModo: 'imagen'
};

const FONDO_MODOS = ['video', 'imagen', 'ninguno'];

const GERENTE_PERMISSIONS = ['dashboard', 'pipeline', 'clients', 'account', 'agenda', 'sala', 'projects', 'marketing', 'legal', 'library', 'demos', 'characters',
  'quotes', 'chats', 'inbox', 'analytics', 'reports', 'imports', 'automations', 'ia',
  'edit', 'assign', 'ai', 'email', 'delete'];
const VENTAS_PERMISSIONS = ['dashboard', 'pipeline', 'clients', 'account', 'agenda', 'sala', 'projects', 'library', 'demos',
  'quotes', 'chats', 'inbox', 'analytics', 'reports', 'imports', 'automations', 'ia',
  'edit', 'assign', 'ai', 'email', 'delete'];
const MARKETING_PERMISSIONS = ['marketing'];
const LEGAL_PERMISSIONS = ['legal'];

const ROLES = [
  {
    key: 'super',
    label: 'Super usuario',
    description: 'Acceso total, incluida la gestión de usuarios.',
    permissions: ALL_KEYS
  },
  {
    key: 'admin',
    label: 'Administrador',
    description: 'Todo el CRM salvo la gestión de usuarios.',
    permissions: ALL_KEYS
  },
  {
    key: 'gerente',
    label: 'Gerente comercial',
    description: 'Administra toda la base de clientes: reparte cartera, ve todos los clientes, informes, importación y la sala de reuniones.',
    permissions: GERENTE_PERMISSIONS.slice()
  },
  {
    key: 'ventas',
    label: 'Ventas',
    description: 'Mismas funciones que el Gerente comercial: toda la base de clientes, reparto de cartera, informes, importación, automatizaciones y sala de reuniones.',
    permissions: VENTAS_PERMISSIONS.slice()
  },
  {
    key: 'marketing',
    label: 'Marketing y Diseño',
    description: 'Diseño y redes sociales: plan de trabajo, entregables, checklist y métricas. Solo accede a esta sección.',
    permissions: MARKETING_PERMISSIONS.slice()
  },
  {
    key: 'legal',
    label: 'Jurídico',
    description: 'Contratos, pólizas y seguros, observaciones legales y asuntos jurídicos. Solo accede a esta sección.',
    permissions: LEGAL_PERMISSIONS.slice()
  },
  {
    key: 'operaciones',
    label: 'Operaciones',
    description: 'Clientes, agenda, proyectos, material, cotizaciones, importación e informes.',
    permissions: ['dashboard', 'clients', 'agenda', 'projects', 'library', 'demos', 'quotes', 'analytics',
      'reports', 'imports', 'automations', 'ia', 'edit', 'delete']
  },
  {
    key: 'lectura',
    label: 'Solo lectura',
    description: 'Consulta de las pantallas principales, proyectos y material, sin cambios ni envíos.',
    permissions: ['dashboard', 'pipeline', 'account', 'agenda', 'projects', 'library', 'quotes',
      'analytics', 'reports']
  },
  {
    key: 'invitado',
    label: 'Invitado de una reunión',
    description: 'Cuenta temporal para un externo: solo entra a la sala de la reunión y caduca al terminarla.',
    permissions: ['sala'],
    asignable: false
  }
];

const ROLE_BY_KEY = new Map(ROLES.map((r) => [r.key, r]));

function roleLabel(key) {
  const role = ROLE_BY_KEY.get(String(key || ''));
  return role ? role.label : 'Personalizado';
}

/** Fila de permisos guardados para un rol (null si usa los del código). */
function roleOverride(key) {
  const k = String(key || '');
  if (!ROLE_BY_KEY.has(k)) return null;
  try {
    return db.prepare('SELECT * FROM role_permissions WHERE role = ?').get(k) || null;
  } catch (err) {
    return null;
  }
}

function rolePermissions(key) {
  const role = ROLE_BY_KEY.get(String(key || ''));
  if (!role) return [];
  const row = roleOverride(key);
  if (!row) return role.permissions.slice();
  const saved = parsePermissions(row.permisos);
  return ALL_KEYS.filter((k) => saved[k] === true);
}

function rolesCatalog() {
  return ROLES.map((role) => {
    const row = roleOverride(role.key);
    const usuarios = Number(db.prepare('SELECT COUNT(*) AS n FROM users WHERE rol = ?').get(role.key).n);
    return {
      key: role.key,
      label: role.label,
      description: role.description,
      asignable: role.asignable !== false,
      permisos: permissionsObject(rolePermissions(role.key)),
      predeterminado: permissionsObject(role.permissions),
      usuarios,
      personalizado: Boolean(row),
      updated_at: row ? row.updated_at : '',
      updated_by: row ? row.updated_by : ''
    };
  });
}

function permissionsObject(keys) {
  const out = {};
  for (const key of ALL_KEYS) {
    if (keys && (Array.isArray(keys) ? keys.indexOf(key) >= 0 : keys[key] === true)) out[key] = true;
  }
  return out;
}

function parsePermissions(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value || '{}');
    } catch (err) {
      value = {};
    }
  }
  return permissionsObject(value);
}

/* ------------------------------------------------------------------ */
/* Contraseñas                                                         */
/* ------------------------------------------------------------------ */

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return 's1$' + salt.toString('base64url') + '$' + hash.toString('base64url');
}

function verifyPassword(stored, password) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 's1') return false;
  try {
    const salt = Buffer.from(parts[1], 'base64url');
    const expected = Buffer.from(parts[2], 'base64url');
    const actual = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (err) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Validación                                                          */
/* ------------------------------------------------------------------ */

function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase();
}

function assertUsername(value) {
  const usuario = normalizeUsername(value);
  if (usuario.length < 3) throw new Error('El usuario debe tener al menos 3 caracteres');
  if (usuario.length > 64) throw new Error('El usuario no puede superar 64 caracteres');
  if (!/^[a-z0-9][a-z0-9._@-]*$/.test(usuario)) {
    throw new Error('El usuario solo admite letras, números, punto, guion y guion bajo (no válido)');
  }
  return usuario;
}

function assertPassword(value) {
  const password = String(value || '');
  if (password.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres');
  if (password.length > 200) throw new Error('La contraseña es demasiado larga');
  return password;
}

function assertName(value) {
  const nombre = String(value || '').trim();
  if (nombre.length < 2) throw new Error('Escribe el nombre de la persona');
  if (nombre.length > 80) throw new Error('El nombre no puede superar 80 caracteres');
  return nombre;
}

/* ------------------------------------------------------------------ */
/* Consultas                                                           */
/* ------------------------------------------------------------------ */

function rowById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(String(id || '')) || null;
}

function rowByUsername(usuario) {
  return db.prepare('SELECT * FROM users WHERE usuario = ? COLLATE NOCASE')
    .get(normalizeUsername(usuario)) || null;
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'LG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const MAX_AVATAR_BYTES = 350 * 1024;

function validateAvatar(value) {
  if (value === '' || value === null || value === undefined) return '';
  if (typeof value !== 'string') {
    const err = new Error('La foto de perfil no tiene un formato válido');
    err.status = 400;
    throw err;
  }
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) {
    const err = new Error('La foto de perfil debe ser una imagen JPG válida');
    err.status = 400;
    throw err;
  }
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.toString('base64') !== match[1] ||
      bytes.length < 4 || bytes.length > MAX_AVATAR_BYTES ||
      bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
    const err = new Error('La foto JPG está dañada o supera el límite de 350 KB');
    err.status = 400;
    throw err;
  }
  return value;
}

function toPublic(row) {
  if (!row) return null;
  const rol = String(row.rol || 'lectura');
  const superUser = rol === 'super';
  const invitado = rol === 'invitado';
  return {
    id: row.id,
    usuario: row.usuario,
    nombre: row.nombre,
    email: row.email || '',
    rol,
    rolLabel: roleLabel(rol),
    super: superUser,
    invitado,
    reunionId: row.reunion_id || '',
    acceso_hasta: row.acceso_hasta || '',
    accesoVencido: invitado ? accesoVencido(row) : false,
    activo: Boolean(row.activo),
    permisos: superUser ? permissionsObject(ALL_KEYS) : parsePermissions(row.permisos),
    debe_cambiar: Boolean(row.debe_cambiar),
    temporal: Boolean(row.pass_temporal && row.debe_cambiar),
    tema: parseTheme(row.tema),
    creado: row.creado || '',
    actualizado: row.actualizado || '',
    ultimo_acceso: row.ultimo_acceso || '',
    avatar: row.avatar
      ? '/api/avatars/' + encodeURIComponent(row.id) + '?v=' + encodeURIComponent(row.actualizado || '')
      : initialsOf(row.nombre || row.usuario)
  };
}

/** Una cuenta de invitado deja de servir en cuanto pasa su fecha de acceso. */
function accesoVencido(row) {
  if (!row || String(row.rol) !== 'invitado') return false;
  const hasta = String(row.acceso_hasta || '');
  if (!hasta) return false;
  const fin = Date.parse(hasta);
  if (!Number.isFinite(fin)) return false;
  return Date.now() > fin;
}

/** Tema guardado del usuario (JSON tolerante a datos viejos). */
function parseTheme(value) {
  if (!value) return {};
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed && typeof parsed === 'object' ? normalizeTheme(parsed, {}) : {};
  } catch (err) {
    return {};
  }
}

function hexColor(value) {
  const v = String(value == null ? '' : value).trim();
  if (!/^#[0-9A-Fa-f]{6}$/.test(v)) return '';
  return v.toUpperCase();
}

/** Tema válido y completo: ignora claves desconocidas y limita los valores. */
function normalizeTheme(input, base) {
  const out = Object.assign({}, base || {});
  const p = input || {};
  THEME_COLOR_KEYS.forEach((key) => {
    const color = hexColor(p[key]);
    if (color) out[key] = color;
  });
  const font = String(p.tipografia || '');
  if (THEME_FONTS[font]) out.tipografia = font;
  if (p.radio !== undefined) {
    const radio = Number(p.radio);
    if (Number.isFinite(radio)) out.radio = Math.min(28, Math.max(0, Math.round(radio)));
  }
  const fondoModo = String(p.fondoModo || '');
  if (FONDO_MODOS.indexOf(fondoModo) >= 0) out.fondoModo = fondoModo;
  return out;
}

/** Guarda la apariencia del propio usuario (sin permisos especiales). */
function saveTheme(userId, payload) {
  const row = rowById(userId);
  if (!row) throw new Error('Usuario no encontrado');
  const actual = parseTheme(row.tema);
  const next = normalizeTheme(payload, actual);
  db.prepare('UPDATE users SET tema = ?, actualizado = ? WHERE id = ?')
    .run(JSON.stringify(next), new Date().toISOString(), row.id);
  return { ok: true, tema: next };
}

function listRows() {
  return db.prepare('SELECT * FROM users WHERE rol <> \'invitado\' ORDER BY rol = \'super\' DESC, nombre COLLATE NOCASE').all();
}

function listUsers() {
  return listRows().map(toPublic);
}

function findById(id) {
  return rowById(id);
}

function findByUsername(usuario) {
  return rowByUsername(usuario);
}

function saveAvatar(userId, value) {
  const row = rowById(userId);
  if (!row) throw new Error('Usuario no encontrado');
  const avatar = validateAvatar(value);
  db.prepare('UPDATE users SET avatar = ?, actualizado = ? WHERE id = ?')
    .run(avatar, new Date().toISOString(), row.id);
  return toPublic(rowById(row.id));
}

function getAvatar(userId) {
  const row = rowById(userId);
  if (!row || !row.avatar) return null;
  const avatar = validateAvatar(row.avatar);
  return Buffer.from(avatar.slice(avatar.indexOf(',') + 1), 'base64');
}

/* Hash de relleno para que un usuario inexistente tarde lo mismo que uno real. */
const DUMMY_HASH = hashPassword('fundaserinco-timing');

function authenticateDetailed(usuario, password) {
  const row = rowByUsername(usuario);
  if (!row) {
    verifyPassword(DUMMY_HASH, password);
    return { ok: false, motivo: 'usuario_no_existe', row: null };
  }
  if (!verifyPassword(row.password_hash, password)) {
    return { ok: false, motivo: 'clave_incorrecta', row };
  }
  if (!row.activo) return { ok: false, motivo: 'inactivo', row };
  if (String(row.rol) === 'invitado' && accesoVencido(row)) {
    return {
      ok: false, motivo: 'vencido', vencido: true, row,
      message: 'Tu acceso a la sala terminó. Pide al anfitrión que te invite de nuevo.'
    };
  }
  return { ok: true, row };
}

function authenticate(usuario, password) {
  const res = authenticateDetailed(usuario, password);
  if (res.ok) return res.row;
  if (res.vencido) {
    const err = new Error(res.message);
    err.status = 401;
    err.vencido = true;
    throw err;
  }
  return null;
}

function touchLastAccess(id) {
  db.prepare('UPDATE users SET ultimo_acceso = ? WHERE id = ?').run(new Date().toISOString(), String(id));
}

/** true mientras el super usuario de la semilla siga con la contraseña inicial. */
function usingDefaultPassword() {
  if (process.env.ADMIN_PASSWORD) return false;
  const row = rowByUsername(process.env.ADMIN_USER || 'admin');
  return Boolean(row && row.debe_cambiar);
}

function countActiveSupers(excludingId) {
  return Number(db.prepare(
    "SELECT COUNT(*) AS n FROM users WHERE rol = 'super' AND activo = 1" +
    (excludingId ? ' AND id <> ?' : '')
  ).get(...(excludingId ? [String(excludingId)] : [])).n);
}

function assertCanLoseSuper(row, nextRol, nextActivo) {
  const staysSuper = String(nextRol) === 'super' && nextActivo;
  if (row.rol === 'super' && !staysSuper && countActiveSupers(row.id) === 0) {
    throw new Error('Debe quedar al menos un super usuario activo');
  }
}

/* ------------------------------------------------------------------ */
/* Altas y cambios                                                     */
/* ------------------------------------------------------------------ */

function createUser(payload) {
  const p = payload || {};
  const usuario = assertUsername(p.usuario || p.username);
  const nombre = assertName(p.nombre || p.name);
  const password = assertPassword(p.password);
  const rol = ROLE_BY_KEY.has(String(p.rol)) ? String(p.rol) : 'lectura';
  if (rol === 'invitado') {
    throw new Error('Los invitados se crean desde la reunión, no desde Usuarios');
  }
  const permisos = p.permisos === undefined ? permissionsObject(rolePermissions(rol)) : parsePermissions(p.permisos);
  // Por defecto la contraseña que pone el super usuario es provisional.
  const debeCambiar = !(p.debe_cambiar === false || String(p.debe_cambiar) === 'false');

  if (rowByUsername(usuario)) throw new Error('Ya existe ese usuario');

  const now = new Date().toISOString();
  const id = 'USR-' + Date.now().toString(36).toUpperCase() + crypto.randomInt(10, 99);
  db.prepare(`INSERT INTO users (id, usuario, nombre, email, rol, password_hash, activo, permisos,
                                 debe_cambiar, creado, actualizado, ultimo_acceso, pass_temporal)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)`)
    .run(id, usuario, nombre, String(p.email || '').trim().slice(0, 160), rol, hashPassword(password),
      p.activo === false || String(p.activo) === 'false' ? 0 : 1,
      JSON.stringify(permisos), debeCambiar ? 1 : 0, now, now,
      debeCambiar ? cifrarProvisional(password) : '');

  return { ok: true, user: toPublic(rowById(id)) };
}

function updateUser(payload) {
  const p = payload || {};
  const row = rowById(p.id);
  if (!row) throw new Error('Usuario no encontrado');

  const usuario = p.usuario === undefined ? row.usuario : assertUsername(p.usuario);
  const nombre = p.nombre === undefined ? row.nombre : assertName(p.nombre);
  const rol = p.rol === undefined || !ROLE_BY_KEY.has(String(p.rol)) ? row.rol : String(p.rol);
  const activo = p.activo === undefined
    ? Boolean(row.activo)
    : !(p.activo === false || String(p.activo) === 'false');

  if (row.rol === 'super' && rol !== 'super' && String(p.id) === String(p.actorId)) {
    throw new Error('No puedes quitarte el rol de super usuario');
  }
  assertCanLoseSuper(row, rol, activo);

  if (usuario !== row.usuario) {
    const other = rowByUsername(usuario);
    if (other && other.id !== row.id) throw new Error('Ya existe ese usuario');
  }

  let permisos;
  if (p.permisos !== undefined) {
    permisos = parsePermissions(p.permisos);
  } else if (rol !== row.rol) {
    permisos = permissionsObject(rolePermissions(rol));
  } else {
    permisos = parsePermissions(row.permisos);
  }

  db.prepare(`UPDATE users SET usuario = ?, nombre = ?, email = ?, rol = ?, activo = ?, permisos = ?,
                              actualizado = ? WHERE id = ?`)
    .run(usuario, nombre,
      p.email === undefined ? (row.email || '') : String(p.email || '').trim().slice(0, 160),
      rol, activo ? 1 : 0, JSON.stringify(permisos), new Date().toISOString(), row.id);

  return { ok: true, user: toPublic(rowById(row.id)) };
}

/** Guarda los permisos de un rol y, si se pide, los aplica a sus usuarios. */
function saveRole(payload, actor) {
  const p = payload || {};
  const key = String(p.rol || p.key || '');
  const role = ROLE_BY_KEY.get(key);
  if (!role) throw new Error('Rol no encontrado');
  if (role.key === 'super') throw new Error('El super usuario siempre tiene acceso total');

  const permisos = parsePermissions(p.permisos);
  const ahora = new Date().toISOString();
  const quien = String((actor && (actor.nombre || actor.usuario)) || '');
  db.prepare(`INSERT INTO role_permissions (role, permisos, updated_at, updated_by)
              VALUES (?, ?, ?, ?)
              ON CONFLICT(role) DO UPDATE SET permisos = excluded.permisos,
                updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(key, JSON.stringify(permisos), ahora, quien);

  const aplicar = !(p.aplicar === false || String(p.aplicar) === 'false');
  let usuariosActualizados = 0;
  if (aplicar) {
    usuariosActualizados = Number(db.prepare(
      'UPDATE users SET permisos = ?, actualizado = ? WHERE rol = ?').run(JSON.stringify(permisos), ahora, key).changes) || 0;
  }

  return {
    ok: true, rol: key, usuariosActualizados,
    roles: rolesCatalog(), users: listUsers()
  };
}

/** Devuelve un rol a los permisos que trae el CRM de fábrica. */
function resetRole(payload, actor) {
  const p = payload || {};
  const key = String(p.rol || p.key || '');
  const role = ROLE_BY_KEY.get(key);
  if (!role) throw new Error('Rol no encontrado');
  if (role.key === 'super') throw new Error('El super usuario siempre tiene acceso total');

  db.prepare('DELETE FROM role_permissions WHERE role = ?').run(key);
  const permisos = permissionsObject(role.permissions);
  const aplicar = !(p.aplicar === false || String(p.aplicar) === 'false');
  let usuariosActualizados = 0;
  if (aplicar) {
    usuariosActualizados = Number(db.prepare(
      'UPDATE users SET permisos = ?, actualizado = ? WHERE rol = ?')
      .run(JSON.stringify(permisos), new Date().toISOString(), key).changes) || 0;
  }

  return {
    ok: true, rol: key, usuariosActualizados,
    roles: rolesCatalog(), users: listUsers()
  };
}

function deleteUser(payload) {
  const p = payload || {};
  const row = rowById(p.id);
  if (!row) throw new Error('Usuario no encontrado');
  if (String(row.id) === String(p.actorId)) throw new Error('No puedes eliminar tu propio usuario');
  if (row.rol === 'super' && countActiveSupers(row.id) === 0) {
    throw new Error('Debe quedar al menos un super usuario activo');
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(row.id);
  return { ok: true, eliminado: row.usuario };
}

function resetUserPassword(payload) {
  const p = payload || {};
  const row = rowById(p.id);
  if (!row) throw new Error('Usuario no encontrado');
  const password = assertPassword(p.password);
  db.prepare('UPDATE users SET password_hash = ?, debe_cambiar = 1, pass_temporal = ?, actualizado = ? WHERE id = ?')
    .run(hashPassword(password), cifrarProvisional(password), new Date().toISOString(), row.id);
  return { ok: true, user: toPublic(rowById(row.id)) };
}

function changePassword(payload, actor) {
  const p = payload || {};
  const row = rowById(actor && actor.id);
  if (!row) throw new Error('Usuario no encontrado');
  if (!verifyPassword(row.password_hash, p.currentPassword || p.actual)) {
    throw new Error('La contraseña actual no es correcta');
  }
  const password = assertPassword(p.password || p.nueva);
  if (String(password) === String(p.currentPassword || p.actual || '')) {
    throw new Error('La contraseña nueva debe ser distinta a la actual');
  }
  db.prepare('UPDATE users SET password_hash = ?, debe_cambiar = 0, pass_temporal = \'\', actualizado = ? WHERE id = ?')
    .run(hashPassword(password), new Date().toISOString(), row.id);
  return { ok: true, user: toPublic(rowById(row.id)) };
}

/**
 * Contraseña provisional pendiente de una persona (solo super usuario).
 * Deja de existir en cuanto la persona elige su propia contraseña.
 */
function provisionalPassword(payload) {
  const p = payload || {};
  const row = rowById(p.id || p.userId);
  if (!row) throw new Error('Usuario no encontrado');
  if (!row.debe_cambiar || !row.pass_temporal) {
    throw new Error('Ese usuario ya tiene su propia contraseña: no hay provisional que mostrar');
  }
  const password = descifrarProvisional(row.pass_temporal);
  if (!password) throw new Error('No se pudo leer la contraseña provisional');
  return { ok: true, usuario: row.usuario, nombre: row.nombre, password };
}

/* ------------------------------------------------------------------ */
/* Invitados de una reunión (cuentas temporales)                       */
/* ------------------------------------------------------------------ */

/** Contraseña fácil de dictar por teléfono: AbCd-1234-e5F. */
function passwordLegible() {
  const mayus = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const minus = 'abcdefghijkmnopqrstuvwxyz';
  const nums = '23456789';
  const pick = (abc) => abc[crypto.randomInt(0, abc.length)];
  return pick(mayus) + pick(minus) + pick(mayus) + pick(minus) + '-' +
    String(crypto.randomInt(1000, 9999)) + '-' + pick(minus) + pick(nums) + pick(mayus);
}

function usuarioLibre(base) {
  let candidato = String(base || 'invitado');
  let n = 1;
  while (rowByUsername(candidato)) {
    n += 1;
    candidato = base + String(n);
  }
  return candidato;
}

/**
 * Crea la cuenta temporal de un invitado externo, atada a una reunión.
 * Vale solo hasta que el moderador termine la reunión (o hasta `accesoHasta`).
 */
function crearInvitadoDeReunion(opts) {
  const o = opts || {};
  const nombre = assertName(o.nombre);
  const reunionId = String(o.reunionId || '').trim();
  if (!reunionId) throw new Error('Falta la reunión del invitado');
  const email = String(o.email || '').trim().slice(0, 160);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('El correo del invitado no es válido');

  const base = String(o.usuario || nombre)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 40) || 'invitado';
  const usuario = usuarioLibre(email ? base + '.' + email.split('@')[0].slice(0, 20) : base);
  assertUsername(usuario);

  const password = passwordLegible();
  const now = new Date().toISOString();
  const id = 'INV-' + Date.now().toString(36).toUpperCase() + crypto.randomInt(10, 99);
  const permisos = permissionsObject(rolePermissions('invitado'));

  db.prepare(`INSERT INTO users (id, usuario, nombre, email, rol, password_hash, activo, permisos,
                                 debe_cambiar, creado, actualizado, ultimo_acceso, pass_temporal,
                                 acceso_hasta, reunion_id)
              VALUES (?, ?, ?, ?, 'invitado', ?, 1, ?, 0, ?, ?, '', '', ?, ?)`)
    .run(id, usuario, nombre, email, hashPassword(password), JSON.stringify(permisos),
      now, now, String(o.accesoHasta || ''), reunionId);

  return {
    ok: true,
    invitado: toPublic(rowById(id)),
    credenciales: { usuario, password, nombre }
  };
}

/** Corta el acceso de todos los invitados de una reunión (al terminarla). */
function revocarInvitadosDeReunion(reunionId) {
  const now = new Date().toISOString();
  const cambios = db.prepare(
    "UPDATE users SET acceso_hasta = ?, actualizado = ? WHERE rol = 'invitado' AND reunion_id = ?"
  ).run(now, now, String(reunionId || '')).changes;
  return Number(cambios) || 0;
}

/** Invitados (activos o no) de una reunión. */
function invitadosDeReunion(reunionId) {
  return db.prepare(
    "SELECT * FROM users WHERE rol = 'invitado' AND reunion_id = ? ORDER BY creado"
  ).all(String(reunionId || '')).map((row) => {
    const pub = toPublic(row);
    pub.estado = accesoVencido(row) ? 'revocado' : 'vigente';
    return pub;
  });
}

/* ------------------------------------------------------------------ */
/* Autorización                                                        */
/* ------------------------------------------------------------------ */

function canAccess(actor, rule) {
  if (!actor) return false;
  if (actor.super) return true;
  if (!rule) return true;
  const permisos = actor.permisos || {};
  if (Array.isArray(rule)) return rule.every((key) => Boolean(permisos[key]));
  if (rule && Array.isArray(rule.any)) return rule.any.some((key) => Boolean(permisos[key]));
  return true;
}

/* Métodos del API y los permisos que exigen. Array = todos; { any } = alguno. */
const METHOD_RULES = {


  reportsData: { any: ['reports', 'analytics'] },
  auditData: { any: ['settings', 'reports'] },

  csvTemplate: ['imports'],
  csvPreview: ['imports'],
  csvCommit: ['imports', 'edit'],

  emailTemplatesData: { any: ['settings', 'integrations'] },
  saveEmailTemplate: { any: ['settings', 'integrations', 'edit'] },
  emailEventsData: { any: ['settings', 'integrations'] },


  saveAccountAddress: ['account', 'edit'],
  deleteAccountAddress: ['account', 'delete'],

  requestPasswordReset: null,
  resetPassword: null,

  convertProspect: ['pipeline', 'edit'],
  loseProspect: ['pipeline', 'edit'],

  metaData: { any: ['integrations', 'chats', 'pipeline'] },
  metaSaveConfig: { any: ['integrations', 'settings', 'edit'] },
  metaSendTemplate: { any: ['chats', 'edit'] },
  metaSaveTemplate: { any: ['integrations', 'edit'] },
  metaLeadConvert: ['pipeline', 'edit'],

  aiPriorityPanel: { any: ['ia', 'analytics', 'pipeline'] },
  aiSaveScoring: { any: ['ia', 'edit'] },
  aiClientSummary: { any: ['ia', 'account', 'analytics'] },
  aiDailyBrief: { any: ['ia', 'analytics', 'dashboard'] },
  aiExtractDocument: ['ia'],
  aiUsageData: { any: ['ia', 'settings', 'analytics'] },
  aiSaveLimit: { any: ['ia', 'settings', 'edit'] },
  aiMarketStudyData: { any: ['ia', 'analytics'] },
  aiMarketStudyRun: ['ia', 'edit'],
  saveDeal: ['pipeline', 'edit'],
  moveDeal: ['pipeline', 'edit'],
  clientPipelineData: ['pipeline'],
  clientPipelineMove: ['pipeline', 'edit'],

  quotesData: ['quotes'],
  quoteDetail: ['quotes'],
  createQuote: ['quotes', 'edit'],
  addQuoteItem: ['quotes', 'edit'],
  saveQuote: ['quotes', 'edit'],
  sendQuote: ['quotes', 'edit'],
  quoteDraft: ['quotes', 'edit'],
  deleteQuote: ['quotes', 'delete'],


  analyticsData: ['analytics'],
  citySales: ['analytics'],
  saveUserQuotas: ['analytics', 'edit'],


  settingsData: { any: ['settings', 'integrations'] },
  saveSettings: ['settings', 'edit'],
  clearData: ['data'],
  setOperationMode: ['data'],

  createAccount: ['account', 'edit'],
  updateAccount: ['clients', 'edit'],
  deleteAccount: ['clients', 'delete'],
  saveAccountComment: ['clients', 'edit'],
  deleteAccountComment: ['clients', 'delete'],
  accountDetail: ['account'],
  assignableUsers: { any: ['account', 'analytics', 'clients'] },
  clientsRepo: ['clients'],
  clientAssign: ['clients', 'assign'],
  clientGestion: ['clients', 'edit'],
  clientsHistory: ['clients'],
  agendaData: ['agenda'],
  saveMeeting: ['agenda', 'edit'],
  deleteMeeting: ['agenda'],
  accountMeetings: { any: ['account', 'agenda'] },
  salaConfigData: ['settings'],
  saveSalaConfig: ['settings'],
  probarSala: ['settings'],
  salaData: { any: ['sala', 'agenda'] },
  salasAbiertas: ['sala'],
  salaEstado: { any: ['sala', 'agenda'] },
  iniciarSala: { any: ['sala', 'agenda'] },
  terminarSala: { any: ['sala', 'agenda'] },
  invitarExterno: { any: ['sala', 'agenda'] },
  invitablesReunion: { any: ['sala', 'agenda'] },
  invitarColaborador: { any: ['sala', 'agenda'] },
  admitirInvitado: { any: ['sala', 'agenda'] },
  expulsarParticipante: { any: ['sala', 'agenda'] },
  registrarAsistencia: { any: ['sala', 'agenda'] },
  projectsData: ['projects'],
  saveProject: ['projects', 'edit'],
  deleteProject: ['projects'],
  libraryData: ['library'],
  saveLibraryItem: ['library', 'edit'],
  deleteLibraryItem: ['library'],
  academiaChat: ['library'],
  demosData: ['demos'],
  updateAccountOwner: ['account', 'assign'],

  realDashboardData: ['dashboard'],
  realTeamData: ['analytics'],
  realMemberProfile: ['analytics'],
  realAudienceData: { any: ['account', 'clients', 'chats'] },
  realGlobalSearch: null,
  demoData: ['settings'],
  setAccountsDemo: ['settings', 'edit'],

  aiConfig: { any: ['ai', 'settings'] },
  aiSaveConfig: { any: ['ai', 'settings', 'edit'] },
  aiAgent: ['ai'],
  aiTest: ['ai'],
  transcribeBuffer: ['ai'],

  emailData: { any: ['email', 'settings'] },
  emailConfig: { any: ['email', 'settings'] },
  emailSaveConfig: { any: ['email', 'edit'] },
  emailTest: { any: ['email', 'settings'] },
  emailSend: ['email'],
  emailDraft: ['email'],

  inboxData: ['inbox'],
  saveDraft: ['inbox', 'edit'],
  sendDraft: ['inbox', 'email'],
  discardDraft: ['inbox', 'edit'],
  approveAllDrafts: ['inbox', 'email'],
  processEmailQueue: ['inbox', 'email'],

  webhookInfo: { any: ['integrations', 'settings'] },
  webhookSelfTest: { any: ['integrations', 'settings'] },
  clearWebhookEvents: { any: ['integrations', 'settings'] },

  chatsWebhookInfo: ['chats'],
  notificacionesData: { any: ['chats', 'dashboard', 'sala'] },
  chatArchive: ['chats', 'edit'],
  chatDelete: ['chats', 'delete'],
  chatDeleteMessage: ['chats', 'delete'],
  metaTestConnection: { any: ['integrations', 'settings'] },
  waEmbeddedSignup: { any: ['integrations', 'settings'] },
  deliverChatMessage: ['chats', 'edit'],

  legalDocsData: ['legal'],
  uploadLegalDoc: ['legal'],
  deleteLegalDoc: ['legal'],

  activityTrack: null
};

/* Solo el super usuario; se valida aparte en server.js. */
const SUPER_METHODS = new Set([
  'usersData', 'loginLogData', 'activityLogData', 'createUser', 'updateUser', 'deleteUser', 'resetUserPassword', 'saveRole', 'resetRole',
  'provisionalPassword'
]);

/* Secciones de app_state y el permiso que exigen para leer o escribir. */
const STATE_RULES = {
  pipelineData: ['pipeline'],
  dashboardData: ['dashboard'],
  chatsData: ['chats'],
  chatThreads: ['chats'],
  audienceData: ['chats'],
  inboxData: ['inbox'],
  automationsData: ['automations'],
  analyticsData: ['analytics'],
  teamData: ['analytics'],
  memberProfiles: ['analytics'],
  citySales: ['analytics'],
  integrationsData: ['integrations'],
  ai_market_study: ['ai'],
  marketingWorkspace: ['marketing'],
  legalWorkspace: ['legal'],
};

function canStateKey(actor, key) {
  return canAccess(actor, STATE_RULES[key] || null);
}

/** Escribir una sección requiere el permiso de la sección y "Crear y editar". */
function canEditStateKey(actor, key) {
  if (key === 'marketingWorkspace' || key === 'legalWorkspace') return canStateKey(actor, key);
  return canAccess(actor, STATE_RULES[key] || null) && canAccess(actor, ['edit']);
}

/* ------------------------------------------------------------------ */
/* Semilla del super usuario                                           */
/* ------------------------------------------------------------------ */

function ensureSeedUser() {
  const total = Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n);
  if (total === 0) {
    const usuario = normalizeUsername(process.env.ADMIN_USER || 'admin');
    const password = String(process.env.ADMIN_PASSWORD || '123');
    const now = new Date().toISOString();
    const id = 'USR-' + Date.now().toString(36).toUpperCase() + '01';
    db.prepare(`INSERT INTO users (id, usuario, nombre, rol, password_hash, activo, permisos,
                                   debe_cambiar, creado, actualizado, ultimo_acceso)
                VALUES (?, ?, 'Administrador', 'super', ?, 1, ?, ?, ?, ?, '')`)
      .run(id, usuario, hashPassword(password), JSON.stringify(permissionsObject(ALL_KEYS)),
        process.env.ADMIN_PASSWORD ? 0 : 1, now, now);
    console.log('Usuario super creado: ' + usuario);
  }

  // Recuperación: ADMIN_RESET=1 reescribe la contraseña del super indicado.
  if (String(process.env.ADMIN_RESET || '') === '1' && process.env.ADMIN_PASSWORD) {
    const usuario = normalizeUsername(process.env.ADMIN_USER || 'admin');
    const row = rowByUsername(usuario);
    const now = new Date().toISOString();
    if (row) {
      db.prepare('UPDATE users SET password_hash = ?, debe_cambiar = 0, activo = 1, actualizado = ? WHERE id = ?')
        .run(hashPassword(process.env.ADMIN_PASSWORD), now, row.id);
      console.log('Contraseña del super usuario restablecida por ADMIN_RESET');
    } else {
      db.prepare(`INSERT INTO users (id, usuario, nombre, rol, password_hash, activo, permisos,
                                     debe_cambiar, creado, actualizado, ultimo_acceso)
                  VALUES (?, ?, 'Administrador', 'super', ?, 1, ?, 0, ?, ?, '')`)
        .run('USR-' + Date.now().toString(36).toUpperCase() + '02', usuario,
          hashPassword(process.env.ADMIN_PASSWORD), JSON.stringify(permissionsObject(ALL_KEYS)), now, now);
      console.log('Super usuario creado por ADMIN_RESET: ' + usuario);
    }
  }
}

ensureSeedUser();

/**
 * El repositorio de clientes estrenó la sección "clientes". Los comerciales
 * creados antes de esa pantalla no la tienen en su JSON de permisos, así que
 * se les agrega (nunca se quita nada).
 */
function ensureClientsSection() {
  const rows = db.prepare("SELECT id, permisos FROM users WHERE rol IN ('ventas', 'gerente')").all();
  for (const row of rows) {
    const permisos = parsePermissions(row.permisos);
    if (permisos.clients) continue;
    permisos.clients = true;
    db.prepare('UPDATE users SET permisos = ? WHERE id = ?').run(JSON.stringify(permisos), row.id);
  }
}

ensureClientsSection();

/**
 * La agenda de reuniones llegó después. Quien ya trabaja la base de clientes
 * recibe la sección nueva (solo se agrega; nunca se quita nada) y los permisos
 * de rol guardados se actualizan igual.
 */
function ensureAgendaSection() {
  const rows = db.prepare('SELECT id, permisos FROM users').all();
  for (const row of rows) {
    const permisos = parsePermissions(row.permisos);
    if (permisos.agenda || !permisos.clients) continue;
    permisos.agenda = true;
    db.prepare('UPDATE users SET permisos = ? WHERE id = ?').run(JSON.stringify(permisos), row.id);
  }
  try {
    for (const row of db.prepare('SELECT role, permisos FROM role_permissions').all()) {
      const permisos = parsePermissions(row.permisos);
      if (permisos.agenda || !permisos.clients) continue;
      permisos.agenda = true;
      db.prepare('UPDATE role_permissions SET permisos = ? WHERE role = ?').run(JSON.stringify(permisos), row.role);
    }
  } catch (err) {
    /* La tabla de permisos por rol puede no existir en bases antiguas. */
  }
}

ensureAgendaSection();

/**
 * Proyectos realizados y material de apoyo llegaron después de la agenda.
 * Quien ya la tiene recibe ambas secciones (solo se agrega, nunca se quita).
 */
function ensureProjectsLibrarySections() {
  const nuevas = ['projects', 'library'];
  for (const row of db.prepare('SELECT id, permisos FROM users').all()) {
    const permisos = parsePermissions(row.permisos);
    if (!permisos.agenda) continue;
    let cambia = false;
    for (const clave of nuevas) {
      if (permisos[clave]) continue;
      permisos[clave] = true;
      cambia = true;
    }
    if (cambia) db.prepare('UPDATE users SET permisos = ? WHERE id = ?').run(JSON.stringify(permisos), row.id);
  }
  try {
    for (const row of db.prepare('SELECT role, permisos FROM role_permissions').all()) {
      const permisos = parsePermissions(row.permisos);
      if (!permisos.agenda) continue;
      let cambia = false;
      for (const clave of nuevas) {
        if (permisos[clave]) continue;
        permisos[clave] = true;
        cambia = true;
      }
      if (cambia) db.prepare('UPDATE role_permissions SET permisos = ? WHERE role = ?').run(JSON.stringify(permisos), row.role);
    }
  } catch (err) {
    /* La tabla de permisos por rol puede no existir en bases antiguas. */
  }
}

ensureProjectsLibrarySections();

/**
 * La sala de reuniones llegó después de la agenda: los gerentes y comerciales
 * que ya tenían agenda reciben la sección (solo se agrega, nunca se quita) y
 * los permisos guardados del rol se actualizan igual.
 */
function ensureSalaSection() {
  const roles = ['gerente', 'ventas'];
  for (const row of db.prepare(
    "SELECT id, permisos FROM users WHERE rol IN ('gerente', 'ventas')"
  ).all()) {
    const permisos = parsePermissions(row.permisos);
    if (permisos.sala) continue;
    permisos.sala = true;
    db.prepare('UPDATE users SET permisos = ? WHERE id = ?').run(JSON.stringify(permisos), row.id);
  }
  try {
    for (const row of db.prepare('SELECT role, permisos FROM role_permissions').all()) {
      if (roles.indexOf(String(row.role)) < 0) continue;
      const permisos = parsePermissions(row.permisos);
      if (permisos.sala) continue;
      permisos.sala = true;
      db.prepare('UPDATE role_permissions SET permisos = ? WHERE role = ?').run(JSON.stringify(permisos), row.role);
    }
  } catch (err) {
    /* La tabla de permisos por rol puede no existir en bases antiguas. */
  }
}

ensureSalaSection();

/**
 * La sección Demos llegó después de la sala: los roles que pueden mostrar
 * demos al equipo (super, admin, gerente, ventas y operaciones) la reciben.
 * Solo se agrega; Solo lectura e invitado no cambian.
 */
function ensureDemosSection() {
  const roles = ['super', 'admin', 'gerente', 'ventas', 'operaciones'];
  for (const row of db.prepare('SELECT id, rol, permisos FROM users').all()) {
    if (roles.indexOf(String(row.rol)) < 0) continue;
    const permisos = parsePermissions(row.permisos);
    if (permisos.demos) continue;
    permisos.demos = true;
    db.prepare('UPDATE users SET permisos = ? WHERE id = ?').run(JSON.stringify(permisos), row.id);
  }
  try {
    for (const row of db.prepare('SELECT role, permisos FROM role_permissions').all()) {
      if (roles.indexOf(String(row.role)) < 0) continue;
      const permisos = parsePermissions(row.permisos);
      if (permisos.demos) continue;
      permisos.demos = true;
      db.prepare('UPDATE role_permissions SET permisos = ? WHERE role = ?').run(JSON.stringify(permisos), row.role);
    }
  } catch (err) {
    /* La tabla de permisos por rol puede no existir en bases antiguas. */
  }
}

ensureDemosSection();

/**
 * Los comerciales (rol Ventas) pasan a tener las mismas funciones que el
 * Gerente comercial. Se aplica una sola vez a los usuarios existentes y a la
 * posible personalización guardada del rol; los nuevos usan el catálogo actualizado.
 */
function ensureVentasSameAsGerente() {
  const MARK = 'migracion_ventas_gerente_20261217';
  const done = db.prepare('SELECT value FROM settings WHERE key = ?').get(MARK);
  if (done) return;
  const target = permissionsObject(rolePermissions('gerente'));
  const targetJson = JSON.stringify(target);
  try {
    if (roleOverride('ventas')) {
      db.prepare('UPDATE role_permissions SET permisos = ?, updated_at = ?, updated_by = ? WHERE role = ?')
        .run(targetJson, new Date().toISOString(), 'migracion', 'ventas');
    }
    for (const row of db.prepare("SELECT id, permisos FROM users WHERE rol = 'ventas'").all()) {
      if (row.permisos === targetJson) continue;
      db.prepare('UPDATE users SET permisos = ? WHERE id = ?').run(targetJson, row.id);
    }
  } catch (err) {
    /* La tabla de permisos por rol puede no existir en bases antiguas. */
  }
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(MARK, '1');
}

ensureVentasSameAsGerente();

/**
 * Los invitados de reuniones viejas se borran solos: la asistencia queda en
 * meeting_attendance, así que el usuario temporal ya no hace falta.
 */
function limpiarInvitadosVencidos() {
  try {
    const limite = new Date(Date.now() - 30 * 86400000).toISOString();
    const borrados = db.prepare(
      "DELETE FROM users WHERE rol = 'invitado' AND acceso_hasta <> '' AND acceso_hasta < ?"
    ).run(limite).changes;
    if (borrados) console.log('Invitados vencidos eliminados: ' + borrados);
  } catch (err) {
    /* base antigua sin la columna: se ignora */
  }
}

limpiarInvitadosVencidos();

module.exports = {
  SECTIONS,
  ACTIONS,
  ROLES,
  rolesCatalog,
  SUPER_METHODS,
  METHOD_RULES,
  toPublic,
  listUsers,
  findById,
  findByUsername,
  authenticate,
  authenticateDetailed,
  touchLastAccess,
  usingDefaultPassword,
  createUser,
  updateUser,
  deleteUser,
  resetUserPassword,
  saveRole,
  resetRole,
  provisionalPassword,
  changePassword,
  crearInvitadoDeReunion,
  revocarInvitadosDeReunion,
  invitadosDeReunion,
  accesoVencido,
  canAccess,
  canStateKey,
  canEditStateKey,
  roleLabel,
  hashPassword,
  verifyPassword,
  THEME_FONTS,
  THEME_DEFAULT,
  parseTheme,
  normalizeTheme,
  saveTheme,
  saveAvatar,
  getAvatar
};
