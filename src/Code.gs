/**
 * Punto de entrada del web app.
 */

function doGet(e) {
  var params = (e && e.parameter) || {};
  // Verificación del webhook de Meta (hub.challenge). No pasa por el login.
  if (params['hub.challenge'] !== undefined) {
    try { ensureAllSheets_(); } catch (err) {}
    var verify = chatVerifyRequest_(params);
    return ContentService.createTextOutput(verify.body).setMimeType(ContentService.MimeType.TEXT);
  }

  var email = currentUserEmail();
  try {
    ensureAllSheets_();
  } catch (err) {
    // La hoja se crea en el primer acceso con permisos completos.
  }
  if (email && !hasAccess_(email)) {
    var denied = HtmlService.createHtmlOutput(accessDeniedHtml_(email))
      .setTitle('Acceso restringido')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
    try {
      var deniedIcon = faviconUrl_();
      if (deniedIcon) denied = denied.setFaviconUrl(deniedIcon);
    } catch (err) {}
    return denied;
  }
  var template = HtmlService.createTemplateFromFile('Index');
  template.logoDataUri = logoDataUri_();
  var output = template.evaluate()
    .setTitle(APP.name)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  try {
    var favicon = faviconUrl_();
    if (favicon) output = output.setFaviconUrl(favicon);
  } catch (err) {
    // Sin favicon disponible: la app funciona igual.
  }
  return output;
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * Webhook de Meta: mensajes de Messenger, Instagram y WhatsApp.
 * Responde 200 con EVENT_RECEIVED para que Meta no reintente.
 */
function doPost(e) {
  var params = (e && e.parameter) || {};
  var body = (e && e.postData && e.postData.contents) || '';
  var result;
  try {
    ensureAllSheets_();
    result = chatHandleWebhook_(body, params);
  } catch (err) {
    result = { ok: false, error: String((err && err.message) || err), recibidos: 0, mensajes: 0 };
  }
  try {
    Logger.log('Webhook Meta: ' + JSON.stringify(result));
  } catch (err) {}
  return ContentService
    .createTextOutput(JSON.stringify(result.ok ? { status: 'EVENT_RECEIVED', mensajes: result.mensajes } : result))
    .setMimeType(ContentService.MimeType.JSON);
}

function scriptUrl_() {
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (err) {
    return '';
  }
}

/** Menú de la hoja de cálculo (cuando el proyecto está vinculado). */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('Luxe Grip CRM')
      .addItem('Abrir CRM', 'openCrm')
      .addSeparator()
      .addItem('Recargar datos demo', 'resetDemo')
      .addItem('Activar automatizaciones', 'installTriggers')
      .addItem('Desactivar automatizaciones', 'removeTriggers')
      .addToUi();
  } catch (err) {
    // Sin interfaz de hoja disponible (proyecto independiente).
  }
}

function openCrm() {
  var url = scriptUrl_();
  if (!url) {
    SpreadsheetApp.getUi().alert('Publica el web app primero (Implementar → Nueva implementación).');
    return;
  }
  var html = HtmlService.createHtmlOutput(
    '<script>window.open("' + url + '", "_blank");google.script.host.close();</script>'
  ).setWidth(10).setHeight(10);
  SpreadsheetApp.getUi().showModalDialog(html, 'Abriendo Luxe Grip CRM…');
}

/** Inicializa hojas y carga datos demo solo si es la primera vez. */
function setupProject() {
  ensureAllSheets_();
  if (getSetting('initialized') !== 'true') {
    seedDemoData_();
  }
  return { ok: true, message: 'Proyecto inicializado.' };
}

/** Primer despliegue desde el editor: crea todo y deja la hoja lista. */
function firstRun() {
  var result = setupProject();
  var url = scriptUrl_();
  Logger.log('Luxe Grip CRM listo. Web app: ' + (url || 'publica el web app'));
  return result;
}
