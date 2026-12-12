/**
 * Control de acceso. El web app se despliega como "yo" y accesible a
 * cualquier cuenta Google; aquí filtramos por lista blanca.
 */

function currentUserEmail() {
  try {
    return (Session.getActiveUser().getEmail() || '').toLowerCase();
  } catch (err) {
    return '';
  }
}

function ownerEmail() {
  try {
    return (Session.getEffectiveUser().getEmail() || '').toLowerCase();
  } catch (err) {
    return '';
  }
}

function allowedEmails_() {
  var raw = getSetting('allowed_emails') || '';
  return String(raw)
    .split(/[,;\s]+/)
    .map(function (s) { return s.trim().toLowerCase(); })
    .filter(function (s) { return s.length > 0; });
}

function hasAccess_(email) {
  var who = String(email || '').toLowerCase();
  if (!who) return false;
  if (who === ownerEmail()) return true;
  var list = allowedEmails_();
  if (!list.length) return false;
  return list.indexOf(who) !== -1;
}

/** Corta la ejecución si quien llama no está autorizado. */
function guard_() {
  var email = currentUserEmail();
  if (!hasAccess_(email)) {
    throw new Error('Acceso no autorizado (' + (email || 'sin identificar') + ')');
  }
  return email;
}

/** Crea o devuelve el usuario de la hoja Users para el correo actual. */
function resolveUser_(email) {
  var who = String(email || '').toLowerCase();
  if (!who) return null;
  var users = rows_('Users');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].email).toLowerCase() === who) return users[i];
  }
  var name = who.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  var user = {
    id: nextId_('Users', 'USR'),
    email: who,
    nombre: name,
    rol: 'Administrador',
    activo: 'true',
    meta_q4: 0,
    avatar: initials_(name)
  };
  append_('Users', user);
  return user;
}

function initials_(name) {
  var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'LG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function accessDeniedHtml_(email) {
  return '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Acceso restringido</title>' +
    '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
    'background:#10131A;color:#E1E2EB;font-family:system-ui,-apple-system,Segoe UI,sans-serif}' +
    '.card{max-width:440px;padding:40px;border:1px solid #2E3037;border-radius:16px;background:#191C22}' +
    'h1{font-size:20px;margin:0 0 12px}p{color:#A9ABB3;line-height:1.6;margin:0 0 12px;font-size:14px}' +
    'code{background:#10131A;padding:2px 6px;border-radius:6px;color:#FFC174;font-size:13px}' +
    '.badge{display:inline-block;margin-top:8px;padding:4px 10px;border-radius:999px;background:#272A31;font-size:12px}' +
    '.logo{width:76px;height:auto;display:block;margin:0 0 16px}' +
    '</style></head><body><div class="card">' +
    '<img class="logo" src="' + logoDataUri_() + '" alt="Luxe Grip">' +
    '<h1>Acceso restringido</h1>' +
    '<p>Luxe Grip CRM solo está disponible para correos autorizados.</p>' +
    '<p>Tu cuenta: <code>' + (email || 'sin identificar') + '</code></p>' +
    '<p>Pide al administrador que agregue tu correo en <strong>Ajustes → Correos autorizados</strong>.</p>' +
    '<span class="badge">Luxe Grip CRM</span></div></body></html>';
}
