/**
 * Luxe Grip · endpoint de webhook para Google Sheets.
 *
 * Instalación:
 *   1. Hoja de cálculo → Extensiones → Apps Script.
 *   2. Pega este archivo en Code.gs.
 *   3. Pega appsscript.json en el manifiesto.
 *   4. Ejecuta setupWebhook y autoriza.
 *   5. Implementar → Nueva implementación → Aplicación web.
 *
 * Al abrir la URL /exec muestra la URL del webhook y el verify token.
 */

const WEBHOOK_TOKEN_KEY = 'WEBHOOK_TOKEN';
const WEBHOOK_LOG_SHEET = 'WebhookLog';

/** Ejecuta una vez para generar el token y ver la URL en el registro. */
function setupWebhook() {
  var token = getWebhookToken_();
  var info = { webhookUrl: webhookUrl_(token), verifyToken: token };
  Logger.log(JSON.stringify(info, null, 2));
  return info;
}

/** Opcional: fija un token propio en lugar del generado. */
function setWebhookToken(token) {
  var value = String(token || '').trim();
  if (!value) throw new Error('El token no puede quedar vacío');
  PropertiesService.getScriptProperties().setProperty(WEBHOOK_TOKEN_KEY, value);
  return setupWebhook();
}

function getWebhookToken_() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty(WEBHOOK_TOKEN_KEY);
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    props.setProperty(WEBHOOK_TOKEN_KEY, token);
  }
  return token;
}

function webhookUrl_(token) {
  var base = '';
  try { base = ScriptApp.getService().getUrl() || ''; } catch (err) {}
  if (!base) return '';
  return base + '?token=' + encodeURIComponent(token);
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  var token = getWebhookToken_();

  // Verificación de Meta: hub.mode=subscribe + hub.verify_token + hub.challenge
  if (params['hub.mode'] === 'subscribe' || params['hub.challenge'] !== undefined) {
    if (String(params['hub.verify_token']) !== token) {
      return ContentService.createTextOutput('Token inválido')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    return ContentService.createTextOutput(String(params['hub.challenge'] || ''))
      .setMimeType(ContentService.MimeType.TEXT);
  }

  var info = {
    ok: true,
    webhookUrl: webhookUrl_(token),
    verifyToken: token,
    nota: 'Pega esta URL y este token en la configuración del CRM. La URL ya incluye el token.'
  };

  if (params.format === 'json') {
    return ContentService.createTextOutput(JSON.stringify(info, null, 2))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createHtmlOutput(renderInfoPage_(info));
}

function doPost(e) {
  var params = (e && e.parameter) || {};
  var token = getWebhookToken_();
  if (params.token && String(params.token) !== token) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'token inválido' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var body = (e && e.postData && e.postData.contents) || '';
  logWebhook_(body);
  return ContentService.createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}

function logWebhook_(body) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return;
    var sh = ss.getSheetByName(WEBHOOK_LOG_SHEET);
    if (!sh) {
      sh = ss.insertSheet(WEBHOOK_LOG_SHEET);
      sh.appendRow(['fecha', 'payload']);
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date(), body]);
  } catch (err) {
    // El log no debe tumbar la respuesta al webhook.
  }
}

function renderInfoPage_(info) {
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  return '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Luxe Grip · Webhook</title>' +
    '<style>' +
    'body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#101318;color:#e8eaf0;margin:0;padding:32px}' +
    '.card{max-width:840px;margin:0 auto;background:#1a1e25;border:1px solid #2e3037;border-radius:14px;padding:26px}' +
    'h1{font-size:22px;margin:0 0 6px}p{color:#a9afbd;margin:0 0 18px}' +
    'label{display:block;font-size:11px;color:#a9afbd;margin:18px 0 6px;text-transform:uppercase;letter-spacing:.09em}' +
    'code{display:block;background:#0d1015;border:1px solid #2e3037;border-radius:8px;padding:12px;word-break:break-all;color:#5de6ff;font-size:13px}' +
    'button{margin-top:8px;background:#5de6ff;color:#06121a;border:0;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer}' +
    '.note{margin-top:24px;padding:14px;border-radius:8px;background:#20252e;color:#c9cfdb;font-size:13px;line-height:1.55}' +
    '</style></head><body><div class="card">' +
    '<h1>Luxe Grip · Webhook</h1>' +
    '<p>Copia estos datos en la configuración del CRM.</p>' +
    '<label>URL del webhook</label><code id="url">' + esc(info.webhookUrl) + '</code>' +
    '<button onclick="copyValue(\'url\', this)">Copiar URL</button>' +
    '<label>Verify token</label><code id="token">' + esc(info.verifyToken) + '</code>' +
    '<button onclick="copyValue(\'token\', this)">Copiar token</button>' +
    '<div class="note">' + esc(info.nota) +
    '<br>Si Meta pide verificación, usa el mismo token en el campo <b>Verify token</b>.</div>' +
    '</div><script>' +
    'function copyValue(id, btn){' +
    'var text=document.getElementById(id).textContent;' +
    'navigator.clipboard.writeText(text).then(function(){' +
    'var old=btn.textContent;btn.textContent="Copiado";setTimeout(function(){btn.textContent=old;},1500);' +
    '});' +
    '}' +
    '</script></body></html>';
}
