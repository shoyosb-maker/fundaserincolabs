'use strict';

/**
 * API HTTP del CRM.
 * Escucha solo en 127.0.0.1; nginx publica /api/ en HTTPS.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const api = require('./api');
const auth = require('./auth');
const users = require('./users');
const loginlog = require('./loginlog');
const activitylog = require('./activitylog');
const legal = require('./legal');
const demos = require('./demos');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 20 * 1024 * 1024;
const PUBLIC_API = new Set(['/api/health', '/api/session', '/api/login', '/api/logout']);
const INTERNAL_METHODS = new Set(['health', 'fileMeta', 'webhookVerify', 'webhookReceive']);

function json(res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extraHeaders || {}));
  res.end(body);
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const err = new Error('El cuerpo de la petición es demasiado grande');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return readRaw(req, MAX_BODY).then((buffer) => buffer.toString('utf8'));
}

function parseCookies(header) {
  const out = {};
  for (const pair of String(header || '').split(';')) {
    const index = pair.indexOf('=');
    if (index < 0) continue;
    const key = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    try {
      out[key] = decodeURIComponent(value);
    } catch (err) {
      out[key] = value;
    }
  }
  return out;
}

function isHttps(req) {
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || (req.socket && req.socket.remoteAddress) || '';
}

/** Límite simple para la recuperación de contraseña (evita abuso de correo). */
const resetAttempts = new Map();
function resetLimited(ip) {
  const now = Date.now();
  const prev = (resetAttempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  prev.push(now);
  resetAttempts.set(ip, prev);
  return prev.length > 5;
}

/**
 * Devuelve la sesión con el usuario actual cargado desde la base. Si el
 * usuario fue desactivado o borrado, la sesión deja de ser válida al momento.
 */
function sessionFrom(req) {
  const token = auth.verifyToken(parseCookies(req.headers.cookie)[auth.COOKIE_NAME]);
  if (!token) return null;
  const row = users.findById(token.u);
  if (!row || !row.activo) return null;
  // Los invitados de una reunión pierden la sesión en cuanto termina.
  if (users.accesoVencido(row)) return null;
  return { u: token.u, exp: token.exp, user: users.toPublic(row) };
}

function sessionCookie(req, token, maxAge) {
  return `${auth.COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}` +
    (isHttps(req) ? '; Secure' : '');
}

function asciiName(name) {
  return String(name || 'archivo').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
}

function serveFile(req, res, url, session) {
  const match = url.pathname.match(/^\/api\/files\/([A-Za-z0-9-]+)$/);
  if (!match) {
    console.error('files: pathname sin match: ' + url.pathname);
    return json(res, 404, { error: 'Archivo no encontrado' });
  }
  const meta = api.fileMeta(match[1]);
  if (!meta) {
    console.error('files: metadatos no encontrados para ' + match[1]);
    return json(res, 404, { error: 'Archivo no encontrado' });
  }
  if (meta.view.scope === 'legal' && !users.canAccess(session && session.user, ['legal'])) {
    return json(res, 403, { error: 'No tienes permiso para este documento' });
  }

  let size;
  try {
    size = fs.statSync(meta.filePath).size;
  } catch (err) {
    console.error('Archivo sin binario: ' + meta.filePath);
    return json(res, 404, { error: 'Archivo no encontrado' });
  }

  const legalPreview = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'txt', 'md', 'csv'].includes(meta.view.ext);
  const download = url.searchParams.get('download') === '1' ||
    (url.searchParams.get('inline') !== '1' && meta.view.kind === 'vector') ||
    (meta.view.scope === 'legal' && !legalPreview);
  const headers = {
    'Content-Type': meta.view.mime,
    'Content-Length': size,
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${asciiName(meta.view.nombre)}"; ` +
      `filename*=UTF-8''${encodeURIComponent(meta.view.nombre)}`,
    'Cache-Control': 'private, max-age=60',
    'X-Content-Type-Options': 'nosniff'
  };
  if (meta.view.ext === 'svg') {
    headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  }

  res.writeHead(200, headers);
  const stream = fs.createReadStream(meta.filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

const MIME_STATIC = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.glb': 'model/gltf-binary'
};

function serveStatic(req, res, pathname) {
  if (process.env.SERVE_STATIC !== '1' || req.method !== 'GET') return false;
  const esIndex = pathname === '/' || pathname === '/index.html';
  // En local también se sirven los archivos de assets (video de fondo, imágenes).
  const assetsMatch = pathname.match(/^\/assets\/(.+)$/);
  if (!esIndex && !assetsMatch) return false;

  const raiz = path.join(__dirname, '..');
  const file = esIndex ? path.join(raiz, 'index.html') : path.join(raiz, 'assets', assetsMatch[1]);
  if (esIndex ? !fs.existsSync(file) : !file.startsWith(path.join(raiz, 'assets') + path.sep) || !fs.existsSync(file)) {
    json(res, 404, { error: esIndex ? 'index.html no encontrado' : 'Archivo no encontrado' });
    return true;
  }
  const ext = path.extname(file).toLowerCase();
  const stat = fs.statSync(file);
  res.writeHead(200, {
    'Content-Type': MIME_STATIC[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': esIndex ? 'no-store' : 'public, max-age=3600'
  });
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  try {
    // Medios públicos (video de fondo, imágenes): viven en server/media porque
    // el despliegue copia el servidor completo. nginx manda /api/ al Node.
    const assetMatch = pathname.match(/^\/api\/media\/([A-Za-z0-9._-]+)$/);
    if (assetMatch && req.method === 'GET') {
      const raizMedia = path.join(__dirname, 'media');
      const file = path.join(raizMedia, assetMatch[1]);
      const ext = path.extname(file).toLowerCase();
      if (!file.startsWith(raizMedia + path.sep) || !MIME_STATIC[ext] || !fs.existsSync(file)) {
        return json(res, 404, { error: 'Archivo no encontrado' });
      }
      const stat = fs.statSync(file);
      res.writeHead(200, {
        'Content-Type': MIME_STATIC[ext],
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=86400',
        'Accept-Ranges': 'none',
        'X-Content-Type-Options': 'nosniff'
      });
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      return stream.pipe(res);
    }
    if (serveStatic(req, res, pathname)) return;

    if (pathname === '/api/health' && req.method === 'GET') {
      return json(res, 200, api.health());
    }

    // Guía genérica de publicación de la app en Meta (documento reutilizable).
    if (pathname === '/api/guia-publicacion' && req.method === 'GET') {
      const guiaFile = path.join(__dirname, 'guia-publicacion.html');
      if (!fs.existsSync(guiaFile)) return json(res, 404, { error: 'Guía no encontrada' });
      const statGuia = fs.statSync(guiaFile);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': statGuia.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff'
      });
      return fs.createReadStream(guiaFile).pipe(res);
    }

    // Páginas legales públicas: Meta las exige para publicar la app.
    if ((pathname === '/api/privacidad' || pathname === '/api/eliminacion-de-datos') && req.method === 'GET') {
      const cuerpo = pathname === '/api/privacidad' ? legal.privacidad() : legal.eliminacion();
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(cuerpo),
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(cuerpo);
    }

    if (pathname === '/api/session' && req.method === 'GET') {
      const session = sessionFrom(req);
      return json(res, 200, session
        ? { authenticated: true, user: session.user }
        : { authenticated: false });
    }

    if (pathname === '/api/login' && req.method === 'POST') {
      const ip = clientIp(req);
      const userAgent = String(req.headers['user-agent'] || '');
      if (auth.rateLimited(ip)) {
        loginlog.record({ usuario: '', ok: false, motivo: 'bloqueado', ip, userAgent });
        return json(res, 429, { error: 'Demasiados intentos. Espera 5 minutos.' });
      }
      const raw = await readBody(req);
      if (raw.length > 8192) return json(res, 413, { error: 'Solicitud demasiado grande' });
      let payload = {};
      try {
        payload = raw ? JSON.parse(raw.replace(/^\uFEFF/, '')) : {};
      } catch (err) {
        return json(res, 400, { error: 'JSON inválido' });
      }
      const usuario = String((payload && (payload.usuario || payload.user)) || '').trim();
      const password = String((payload && payload.password) || '');
      const intento = users.authenticateDetailed(usuario, password);
      if (!intento.ok) {
        const row = intento.row || null;
        loginlog.record({
          userId: row ? row.id : '',
          usuario: row ? row.usuario : usuario,
          nombre: row ? row.nombre : '',
          rol: row ? row.rol : '',
          ok: false, motivo: intento.motivo, ip, userAgent
        });
        if (intento.vencido) {
          console.warn(`Login de invitado vencido desde ${ip} (${usuario || 'sin usuario'})`);
          return json(res, 401, { error: intento.message, vencido: true });
        }
        console.warn(`Login fallido desde ${ip} (${usuario || 'sin usuario'})`);
        return json(res, 401, { error: 'Usuario o contraseña incorrectos' });
      }
      const row = intento.row;
      auth.resetAttempts(ip);
      users.touchLastAccess(row.id);
      loginlog.record({
        userId: row.id, usuario: row.usuario, nombre: row.nombre || '', rol: row.rol || '',
        ok: true, motivo: '', ip, userAgent
      });
      const token = auth.issueToken(row);
      return json(res, 200, { ok: true, user: users.toPublic(row) }, {
        'Set-Cookie': sessionCookie(req, token, Math.round(auth.TTL_HOURS * 3600))
      });
    }

    if (pathname === '/api/logout' && req.method === 'POST') {
      const current = sessionFrom(req);
      if (current && current.user) {
        activitylog.recordLogout(current.user, clientIp(req), String(req.headers['user-agent'] || ''));
      }
      return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
    }

    // Webhook público de Meta: Meta no manda sesión, se valida con el verify
    // token (GET) y con la firma HMAC del App Secret (POST).
    if (pathname === '/api/webhooks/meta') {
      if (req.method === 'GET') {
        const result = api.webhookVerify(url.searchParams);
        res.writeHead(result.status, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        return res.end(result.text || '');
      }
      if (req.method === 'POST') {
        const raw = await readBody(req);
        const result = api.webhookReceive(raw, req.headers, clientIp(req));
        return json(res, result.status, result.body || {});
      }
      return json(res, 405, { error: 'Método no permitido' });
    }

    if (!pathname.startsWith('/api/')) {
      return json(res, 404, { error: 'Ruta no encontrada' });
    }

    // Recuperación de contraseña: pública por diseño (usuario olvidó su clave).
    const publicRpc = pathname.match(/^\/api\/rpc\/(requestPasswordReset|resetPassword)$/);
    if (publicRpc) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Usa POST' });
      const ip = clientIp(req);
      if (publicRpc[1] === 'requestPasswordReset' && resetLimited(ip)) {
        return json(res, 429, { error: 'Demasiadas solicitudes. Espera unos minutos.' });
      }
      const raw = await readBody(req);
      let payload = {};
      try {
        payload = raw ? JSON.parse(raw.replace(/^\uFEFF/, '')) : {};
      } catch (err) {
        return json(res, 400, { error: 'JSON inválido' });
      }
      const result = await api[publicRpc[1]](payload, null);
      return json(res, 200, { result });
    }

    const session = sessionFrom(req);
    if (!session) {
      return json(res, 401, { error: 'Sesión expirada. Vuelve a iniciar sesión.' });
    }

    // Demos integrados: página del demo, configuración, proxy de APIs e historial.
    if (pathname === '/api/demos' || pathname.startsWith('/api/demos/')) {
      return await demos.handle(req, res, url, session, { json, readRaw });
    }

    const avatarMatch = pathname.match(/^\/api\/avatars\/([A-Za-z0-9-]+)$/);
    if (avatarMatch && req.method === 'GET') {
      const target = users.findById(avatarMatch[1]);
      if (!target || (!target.activo && !session.user.super)) {
        return json(res, 404, { error: 'Foto de perfil no encontrada' });
      }
      const image = users.getAvatar(avatarMatch[1]);
      if (!image) return json(res, 404, { error: 'Foto de perfil no encontrada' });
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': image.length,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(image);
    }

    if (pathname.startsWith('/api/files/') && req.method === 'GET') {
      return serveFile(req, res, url, session);
    }

    if (!pathname.startsWith('/api/rpc/')) {
      return json(res, 404, { error: 'Ruta no encontrada' });
    }

    if (req.method !== 'POST') {
      return json(res, 405, { error: 'Usa POST' });
    }

    const method = decodeURIComponent(pathname.slice('/api/rpc/'.length));
    const fn = api[method];
    if (typeof fn !== 'function' || INTERNAL_METHODS.has(method) || PUBLIC_API.has('/api/' + method)) {
      return json(res, 404, { error: `Método no disponible: ${method}` });
    }

    // Permisos: el super usuario pasa siempre; los colaboradores se limitan a
    // las secciones y acciones que les haya habilitado el administrador.
    const reqIp = clientIp(req);
    const reqUa = String(req.headers['user-agent'] || '');
    if (users.SUPER_METHODS.has(method) && !session.user.super) {
      activitylog.recordDenied(session.user, method, 'Solo super usuario', reqIp, reqUa);
      return json(res, 403, { error: 'Solo el super usuario puede administrar usuarios' });
    }
    if (!users.canAccess(session.user, users.METHOD_RULES[method])) {
      activitylog.recordDenied(session.user, method, 'Sin permiso para esta acción', reqIp, reqUa);
      return json(res, 403, { error: 'No tienes permiso para esta acción' });
    }

    const raw = await readBody(req);
    let payload = null;
    if (raw) {
      try {
        payload = JSON.parse(raw.replace(/^\uFEFF/, ''));
      } catch (err) {
        return json(res, 400, { error: 'JSON inválido' });
      }
    }

    const result = await fn(payload, session, { ip: reqIp, userAgent: reqUa });
    console.log(`${method} ok ${Date.now() - started}ms`);
    return json(res, 200, { result });
  } catch (err) {
    const message = (err && err.message) || 'Error interno';
    const status = (err && err.status) ||
      (/no encontrad|no válid|inválid|no es un correo|escribe|falta |completa|agrega|no disponible|supera|permitid|vacío|ya se envi|ya existe|permiso|contraseña|usuario|super usuario|correcta/i.test(message) ? 400 : 500);
    console.error(`${req.method} ${req.url} -> ${status}: ${message}`);
    try {
      return json(res, status, { error: message });
    } catch (writeErr) {
      try { res.destroy(); } catch (destroyErr) {}
      return undefined;
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`API Fundaserinco escuchando en http://${HOST}:${PORT}`);
  if (users.usingDefaultPassword()) {
    console.warn('Aviso: el super usuario sigue con la contraseña por defecto (123). Cámbiala en el CRM.');
  }
  if (!process.env.AUTH_SECRET) {
    console.warn('Aviso: AUTH_SECRET no está definido; las sesiones se invalidan al reiniciar.');
  }
});

function shutdown(signal) {
  console.log(`Cerrando por ${signal}`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
