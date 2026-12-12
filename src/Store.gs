/**
 * Capa de datos. Es el único sitio que habla con Google Sheets.
 * Las hojas se crean solas a partir del esquema de Config.gs.
 */

function db_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      props.deleteProperty('SPREADSHEET_ID');
    }
  }
  var active = SpreadsheetApp.getActive();
  if (active) {
    props.setProperty('SPREADSHEET_ID', active.getId());
    return active;
  }
  var created = SpreadsheetApp.create(APP.name + ' · Datos');
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function sheet_(name) {
  var ss = db_();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = createSheet_(ss, name);
  return sh;
}

function createSheet_(ss, name) {
  var headers = SHEETS[name];
  if (!headers) throw new Error('Hoja desconocida: ' + name);
  var sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length)
    .setValues([headers])
    .setFontWeight('bold')
    .setBackground('#1D2026')
    .setFontColor('#E1E2EB');
  sh.setFrozenRows(1);
  return sh;
}

function ensureAllSheets_() {
  var ss = db_();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) { createSheet_(ss, name); return; }
    syncSheetHeaders_(sh, name);
  });
  removeLegacyInventorySheets_(ss);
  removeSeededInventoryOrders_(ss);
}

/**
 * Limpieza única: borra los pedidos de demostración que sembraba la versión
 * anterior. El inventario debe arrancar vacío y llenarse con las peticiones
 * reales. Se marca con una propiedad para no volver a tocar la hoja.
 */
function removeSeededInventoryOrders_(ss) {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('INVENTORY_DEMO_CLEARED') === 'true') return;
  try {
    var sh = (ss || db_()).getSheetByName('CustomOrders');
    if (sh && sh.getLastRow() > 1) {
      var demo = { 'PED-9001': true, 'PED-9002': true, 'PED-9003': true, 'PED-9004': true };
      var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
      for (var i = ids.length - 1; i >= 0; i--) {
        if (demo[String(ids[i][0]).trim()]) sh.deleteRow(i + 2);
      }
    }
    props.setProperty('INVENTORY_DEMO_CLEARED', 'true');
  } catch (err) {
    // Si la hoja aún no existe, se reintenta en la siguiente apertura.
  }
}

/**
 * Migración: el inventario ya no usa el catálogo scrapeado. Si la hoja vieja
 * sigue ahí, se borra (solo cuando su primera columna es 'sku', para no tocar
 * una hoja propia que se llame igual).
 */
function removeLegacyInventorySheets_(ss) {
  ['Catalog', 'Products'].forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) return;
    var first = String(sh.getRange(1, 1).getValue() || '').trim();
    if (first !== 'sku') return;
    try { ss.deleteSheet(sh); } catch (err) {}
  });
}

/**
 * Reordena la cabecera de una hoja al esquema actual y conserva los datos.
 * Sirve para agregar columnas nuevas (p. ej. 'direccion' en Accounts) sin
 * romper instalaciones que ya tenían la hoja creada.
 */
function syncSheetHeaders_(sh, name) {
  var headers = SHEETS[name];
  var lastCol = sh.getLastColumn();
  var lastRow = sh.getLastRow();
  if (!lastCol || lastRow < 1) return;
  var current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
  var same = current.length === headers.length && headers.every(function (h, i) { return current[i] === h; });
  if (same) return;

  var body = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
  var index = {};
  current.forEach(function (h, i) { if (h) index[h] = i; });
  var reordered = body.map(function (row) {
    return headers.map(function (h) {
      var at = index[h];
      return at === undefined ? '' : row[at];
    });
  });
  sh.getRange(1, 1, 1, headers.length)
    .setValues([headers])
    .setFontWeight('bold')
    .setBackground('#1D2026')
    .setFontColor('#E1E2EB');
  if (reordered.length) sh.getRange(2, 1, reordered.length, headers.length).setValues(reordered);
  if (lastCol > headers.length) sh.getRange(1, headers.length + 1, lastRow, lastCol - headers.length).clearContent();
  sh.setFrozenRows(1);
}

function normalize_(value) {
  if (value instanceof Date) return value.toISOString();
  return value;
}

/** Devuelve todas las filas de una hoja como objetos. */
function rows_(name) {
  var sh = sheet_(name);
  var lastRow = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var values = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var out = [];
  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    if (row[0] === '' || row[0] === null) continue;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      obj[headers[c]] = normalize_(row[c]);
    }
    out.push(obj);
  }
  return out;
}

function findById_(name, id) {
  var list = rows_(name);
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].id) === String(id)) return list[i];
  }
  return null;
}

function append_(name, obj) {
  var sh = sheet_(name);
  var headers = SHEETS[name];
  var row = headers.map(function (h) {
    var v = obj[h];
    return v === undefined || v === null ? '' : v;
  });
  sh.appendRow(row);
  return obj;
}

function appendMany_(name, list) {
  if (!list || !list.length) return 0;
  var sh = sheet_(name);
  var headers = SHEETS[name];
  var values = list.map(function (obj) {
    return headers.map(function (h) {
      var v = obj[h];
      return v === undefined || v === null ? '' : v;
    });
  });
  sh.getRange(sh.getLastRow() + 1, 1, values.length, headers.length).setValues(values);
  return values.length;
}

function update_(name, id, patch) {
  var sh = sheet_(name);
  var headers = SHEETS[name];
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return null;
  var ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      var rowIndex = i + 2;
      var current = sh.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
      for (var c = 0; c < headers.length; c++) {
        if (patch[headers[c]] !== undefined) {
          current[c] = patch[headers[c]] === null ? '' : patch[headers[c]];
        }
      }
      sh.getRange(rowIndex, 1, 1, headers.length).setValues([current]);
      return true;
    }
  }
  return null;
}

function remove_(name, id) {
  var sh = sheet_(name);
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return false;
  var ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      sh.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function clearSheet_(name) {
  var sh = sheet_(name);
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
  }
}

function nextId_(name, prefix) {
  var list = rows_(name);
  var max = 0;
  for (var i = 0; i < list.length; i++) {
    var m = String(list[i].id || '').match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return prefix + '-' + (max + 1);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('El sistema está ocupado, intenta de nuevo.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */

function getSetting(key) {
  var list = rows_('Settings');
  for (var i = 0; i < list.length; i++) {
    if (list[i].clave === key) return list[i].valor;
  }
  return DEFAULT_SETTINGS[key] !== undefined ? DEFAULT_SETTINGS[key] : '';
}

function setSetting(key, value) {
  var sh = sheet_('Settings');
  var lastRow = sh.getLastRow();
  var keys = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, 1).getValues() : [];
  for (var i = 0; i < keys.length; i++) {
    if (String(keys[i][0]) === key) {
      sh.getRange(i + 2, 2).setValue(value);
      return;
    }
  }
  sh.appendRow([key, value]);
}

function getSettingsMap() {
  var map = {};
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) { map[k] = DEFAULT_SETTINGS[k]; });
  rows_('Settings').forEach(function (row) { map[row.clave] = row.valor; });
  return map;
}

/* ------------------------------------------------------------------ */
/* Utilidades numéricas y de fecha                                     */
/* ------------------------------------------------------------------ */

function num_(v) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return 0;
  var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

function round2_(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function daysBetween_(fromIso, toIso) {
  var a = new Date(fromIso).getTime();
  var b = new Date(toIso).getTime();
  if (isNaN(a) || isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

function nowIso_() {
  return new Date().toISOString();
}

function isoDaysFromNow_(days) {
  var d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function isoMonthsFromNow_(months) {
  var d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}
