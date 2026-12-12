/**
 * Administración de Google y de los datos del CRM.
 * Estas funciones se ejecutan manualmente desde el editor de Apps Script:
 * Editor → seleccionar la función → Ejecutar.
 */

/** Abre (o devuelve) la hoja de datos del CRM. */
function abrirHojaDatos() {
  var ss = db_();
  var url = ss.getUrl();
  Logger.log('Hoja de datos: ' + url);
  return url;
}

/** Muestra la hoja, sus pestañas y cuántas filas tiene cada una. */
function estadoDatos() {
  var ss = db_();
  var lines = ['Hoja de datos: ' + ss.getUrl(), ''];
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    var filas = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
    lines.push(name + ': ' + filas + ' fila' + (filas === 1 ? '' : 's'));
  });
  var out = lines.join('\n');
  Logger.log(out);
  return out;
}

/** Crea una copia de seguridad de la hoja en Google Drive. */
function respaldarDatos() {
  var ss = db_();
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HH-mm');
  var copy = DriveApp.getFileById(ss.getId()).makeCopy(APP.name + ' · Respaldo ' + stamp);
  var out = 'Respaldo creado: ' + copy.getUrl();
  Logger.log(out);
  return out;
}

/** Exporta todas las pestañas a un JSON en Google Drive. */
function exportarDatosJSON() {
  var ss = db_();
  var data = { exportado: new Date().toISOString(), hoja: ss.getUrl(), sheets: {} };
  Object.keys(SHEETS).forEach(function (name) {
    data.sheets[name] = rows_(name);
  });
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HH-mm');
  var file = DriveApp.createFile(
    'luxe-grip-datos-' + stamp + '.json',
    JSON.stringify(data, null, 2),
    'application/json'
  );
  var out = 'JSON creado: ' + file.getUrl();
  Logger.log(out);
  return out;
}

/** Vuelve a sincronizar las hojas con el esquema actual (agrega columnas nuevas). */
function repararHojas() {
  ensureAllSheets_();
  return estadoDatos();
}

/** Muestra la URL y el verify token del webhook propio del CRM. */
function verWebhook() {
  var info = chatsWebhook_();
  Logger.log(JSON.stringify(info, null, 2));
  return info;
}

/** Define el verify token del webhook del CRM. */
function definirTokenWebhook(token) {
  var value = String(token || '').trim();
  if (!value) throw new Error('El token no puede quedar vacío');
  setSetting('meta_verify_token', value);
  return verWebhook();
}
