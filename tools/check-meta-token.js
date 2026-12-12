// Valida credenciales de Meta sin mostrarlas. Uso:
//   $env:PAGE_TOKEN='...'; $env:PAGE_ID='...'; node tools\check-meta-token.js
// Opcional: $env:APP_ID y $env:APP_SECRET para revisar el webhook de la app.
'use strict';

const GRAPH = 'https://graph.facebook.com/v21.0';

async function get(path, params) {
  const url = new URL(GRAPH + path);
  Object.entries(params || {}).forEach(([k, v]) => { if (v) url.searchParams.set(k, String(v)); });
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
  return { ok: res.ok, status: res.status, data };
}

function errText(r) {
  const e = (r.data && r.data.error) || {};
  return (e.code ? '[' + e.code + '/' + (e.error_subcode || 0) + '] ' : '') + (e.message || 'HTTP ' + r.status);
}

function mask(v) {
  const s = String(v || '');
  if (s.length <= 10) return s ? '***' : '(vacío)';
  return s.slice(0, 6) + '…' + s.slice(-4) + ' (' + s.length + ' caracteres)';
}

(async () => {
  const token = String(process.env.PAGE_TOKEN || '').trim();
  const pageId = String(process.env.PAGE_ID || '').trim();
  const appId = String(process.env.APP_ID || '').trim();
  const appSecret = String(process.env.APP_SECRET || '').trim();

  if (!token) {
    console.log('Falta PAGE_TOKEN');
    process.exit(1);
  }

  console.log('Token recibido:', mask(token));
  console.log('Page ID recibido:', pageId || '(vacío)');
  console.log('');

  const me = await get('/me', { fields: 'id,name', access_token: token });
  if (me.ok) {
    console.log('1) El token funciona. Identidad del token:', me.data.name + ' (ID ' + me.data.id + ')');
    if (pageId && String(me.data.id) !== pageId) {
      console.log('   AVISO: el Page ID configurado (' + pageId + ') no coincide con la identidad del token (' + me.data.id + ').');
    }
  } else {
    console.log('1) El token NO sirve:', errText(me));
  }

  const target = pageId || (me.ok ? me.data.id : '');
  if (target) {
    const page = await get('/' + encodeURIComponent(target), { fields: 'id,name,category,link', access_token: token });
    console.log(page.ok
      ? '2) Página: ' + page.data.name + ' · ' + (page.data.category || 'sin categoría')
      : '2) Página: ' + errText(page));

    const subs = await get('/' + encodeURIComponent(target) + '/subscribed_apps', { access_token: token });
    if (subs.ok) {
      const lista = (subs.data && subs.data.data) || [];
      if (!lista.length) {
        console.log('3) La página NO tiene ninguna app suscrita: el webhook no llegará todavía.');
      } else {
        lista.forEach((s) => {
          const campos = s.subscribed_fields || [];
          const mia = appId ? String(s.app_id || s.id) === appId : null;
          console.log('3) App suscrita: ' + (s.app_id || s.id) + (mia === null ? '' : mia ? ' (es la tuya)' : ' (NO es la tuya)') +
            ' · campos: ' + (campos.join(', ') || 'ninguno') +
            ' · messages: ' + (campos.indexOf('messages') !== -1 ? 'sí' : 'NO'));
        });
      }
    } else {
      console.log('3) Suscripción: ' + errText(subs));
    }

    const perms = await get('/me/permissions', { access_token: token });
    if (perms.ok) {
      const otorgados = (perms.data && perms.data.data || []).filter((p) => p.status === 'granted').map((p) => p.permission);
      console.log('4) Permisos del token: ' + (otorgados.join(', ') || 'ninguno'));
      ['pages_messaging', 'pages_show_list', 'pages_read_engagement'].forEach((p) => {
        console.log('   ' + p + ': ' + (otorgados.indexOf(p) !== -1 ? 'OK' : 'FALTA'));
      });
    } else {
      console.log('4) Permisos: ' + errText(perms));
    }
  }

  if (appId && appSecret) {
    const appToken = appId + '|' + appSecret;
    const dbg = await get('/debug_token', { input_token: token, access_token: appToken });
    if (dbg.ok) {
      const d = dbg.data.data || {};
      console.log('5) El token pertenece a la app ' + d.app_id + (String(d.app_id) === appId ? ' (coincide)' : ' (NO coincide con tu App ID)') +
        ' · válido: ' + d.is_valid + (d.expires_at ? ' · expira: ' + (d.expires_at === 0 ? 'nunca' : new Date(d.expires_at * 1000).toISOString()) : ''));
      if (d.scopes) console.log('   Alcances: ' + d.scopes.join(', '));
    } else {
      console.log('5) debug_token: ' + errText(dbg));
    }

    const subsApp = await get('/' + encodeURIComponent(appId) + '/subscriptions', { access_token: appToken });
    if (subsApp.ok) {
      const objetos = (subsApp.data && subsApp.data.data) || [];
      if (!objetos.length) console.log('6) La app no tiene webhook suscrito.');
      objetos.forEach((o) => {
        console.log('6) Webhook de la app · objeto ' + o.object + ' → ' + (o.callback_url || 'sin URL') +
          ' · campos: ' + ((o.fields || []).join(', ') || 'ninguno') + ' · activo: ' + (o.active !== false));
      });
    } else {
      console.log('6) Webhook de la app: ' + errText(subsApp));
    }
  } else {
    console.log('5-6) Sin APP_ID/APP_SECRET no puedo revisar el webhook de la app.');
  }
})();
