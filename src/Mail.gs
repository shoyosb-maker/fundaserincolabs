/**
 * Correo: cola de envío, cuotas y sincronización con Gmail.
 * Reglas de la cuenta personal: 100 destinatarios/día (Apps Script)
 * y 50 por mensaje. Operamos con un tope prudente configurable.
 */

function quotaKey_() {
  var tz = Session.getScriptTimeZone() || 'America/New_York';
  return 'quota:' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
}

function quotaUsed_() {
  var raw = PropertiesService.getScriptProperties().getProperty(quotaKey_());
  return raw ? Number(raw) : 0;
}

function bumpQuota_(count) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty(quotaKey_(), String(quotaUsed_() + (Number(count) || 0)));
}

function dailyCap_() {
  var cap = num_(getSetting('daily_cap'));
  if (!cap) cap = APP.safeDailyCap;
  return Math.min(cap, APP.dailyRecipientLimit);
}

function quotaStatus() {
  var used = quotaUsed_();
  var cap = dailyCap_();
  return {
    limit: APP.dailyRecipientLimit,
    cap: cap,
    used: used,
    remaining: Math.max(0, cap - used),
    date: quotaKey_().replace('quota:', ''),
    perMessage: APP.maxRecipientsPerMessage,
    dryRun: isDryRun_()
  };
}

function isDryRun_() {
  return String(getSetting('dry_run')).toLowerCase() !== 'false';
}

function isValidEmail_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

function textToHtml_(text) {
  var safe = String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#222">' +
    safe.replace(/\n/g, '<br>') + '</div>';
}

/**
 * Envía un correo individual respetando la cuota.
 * Devuelve { ok, simulated, threadId, error }.
 */
function sendOne_(to, subject, body, opts) {
  opts = opts || {};
  if (!isValidEmail_(to)) return { ok: false, error: 'Correo destino inválido: ' + to };
  if (!isDryRun_()) {
    var quota = quotaStatus();
    if (quota.remaining <= 0) {
      return { ok: false, error: 'Cuota diaria agotada (' + quota.cap + ' destinatarios). Intenta mañana.' };
    }
  }
  if (isDryRun_()) {
    return { ok: true, simulated: true, threadId: '' };
  }
  try {
    var options = {
      htmlBody: textToHtml_(body),
      name: getSetting('sender_name') || APP.brand
    };
    if (opts.replyTo) options.replyTo = opts.replyTo;
    GmailApp.sendEmail(to, subject, String(body || '').replace(/<[^>]+>/g, ''), options);
    bumpQuota_(1);
    return { ok: true, simulated: false, threadId: '' };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

function logEmailActivity_(email, estado, detalle) {
  append_('Activities', {
    id: nextId_('Activities', 'ACT'),
    dealId: '',
    accountId: email.accountId || '',
    cuenta: email.cuenta || '',
    tipo: 'email',
    titulo: 'Correo · ' + (email.asunto || '(sin asunto)'),
    detalle: detalle || '',
    actor: getSetting('sender_name') || APP.brand,
    canal: 'Correo',
    estado: estado,
    fecha: nowIso_()
  });
}

/* ------------------------------------------------------------------ */
/* Acciones de la bandeja                                              */
/* ------------------------------------------------------------------ */

function approveDraft_(id) {
  return withLock_(function () {
    var row = findById_('Emails', id);
    if (!row) throw new Error('Borrador no encontrado');
    if (row.estado !== 'borrador') throw new Error('Ese correo ya fue procesado');
    update_('Emails', id, { estado: 'aprobado', programado: nowIso_(), error: '' });
    return findById_('Emails', id);
  });
}

function approveAllDrafts_() {
  return withLock_(function () {
    var drafts = rows_('Emails').filter(function (e) { return e.estado === 'borrador'; });
    var limit = Math.min(drafts.length, num_(getSetting('batch_size')) || APP.batchSize);
    var approved = 0;
    for (var i = 0; i < limit; i++) {
      update_('Emails', drafts[i].id, { estado: 'aprobado', programado: nowIso_(), error: '' });
      approved++;
    }
    return { approved: approved, pending: drafts.length - approved };
  });
}

function discardDraft_(id) {
  return withLock_(function () {
    var row = findById_('Emails', id);
    if (!row) throw new Error('Borrador no encontrado');
    update_('Emails', id, { estado: 'descartado' });
    return { ok: true };
  });
}

function saveDraftBody_(payload) {
  return withLock_(function () {
    var row = findById_('Emails', payload.id);
    if (!row) throw new Error('Borrador no encontrado');
    update_('Emails', payload.id, {
      asunto: payload.asunto || row.asunto,
      cuerpo: payload.cuerpo === undefined ? row.cuerpo : payload.cuerpo
    });
    return findById_('Emails', payload.id);
  });
}

/** Envía ya, sin pasar por el trigger. Respeta cuota y modo seguro. */
function sendDraftNow_(payload) {
  return withLock_(function () {
    var row = findById_('Emails', payload.id);
    if (!row) throw new Error('Borrador no encontrado');
    var subject = payload.asunto || row.asunto;
    var body = payload.cuerpo === undefined ? row.cuerpo : payload.cuerpo;
    var result = sendOne_(row.email, subject, body);
    if (!result.ok) {
      update_('Emails', payload.id, { estado: 'error', error: result.error });
      return { ok: false, simulated: false, error: result.error };
    }
    update_('Emails', payload.id, {
      asunto: subject,
      cuerpo: body,
      estado: result.simulated ? 'simulado' : 'enviado',
      enviado: nowIso_(),
      programado: nowIso_(),
      threadId: result.threadId || '',
      error: ''
    });
    logEmailActivity_(row, result.simulated ? 'simulado' : 'enviado',
      result.simulated ? 'Envío simulado (modo seguro activo).' : 'Enviado desde Luxe Grip CRM.');
    return { ok: true, simulated: !!result.simulated };
  });
}

/**
 * Trigger: procesa la cola de aprobados por lotes pequeños.
 * En modo seguro no envía nada: marca los correos como simulados.
 */
function processEmailQueue() {
  return withLock_(function () {
    var batch = num_(getSetting('batch_size')) || APP.batchSize;
    batch = Math.min(batch, APP.batchSize);
    var queue = rows_('Emails').filter(function (e) { return e.estado === 'aprobado'; });
    var summary = { processed: 0, sent: 0, simulated: 0, errors: 0, remaining: Math.max(0, queue.length - batch) };
    for (var i = 0; i < Math.min(batch, queue.length); i++) {
      var row = queue[i];
      var result = sendOne_(row.email, row.asunto, row.cuerpo);
      if (!result.ok) {
        update_('Emails', row.id, { estado: 'error', error: result.error });
        summary.errors++;
      } else if (result.simulated) {
        update_('Emails', row.id, { estado: 'simulado', enviado: nowIso_(), error: '' });
        logEmailActivity_(row, 'simulado', 'Envío simulado por el proceso automático (modo seguro).');
        summary.simulated++;
      } else {
        update_('Emails', row.id, { estado: 'enviado', enviado: nowIso_(), error: '' });
        logEmailActivity_(row, 'enviado', 'Enviado por el proceso automático.');
        summary.sent++;
      }
      summary.processed++;
    }
    return summary;
  });
}

/**
 * Trigger: busca respuestas en Gmail con la etiqueta configurada y las
 * registra como actividad. No responde ni modifica el correo.
 */
function syncInbox() {
  return withLock_(function () {
    var label = getSetting('inbox_label');
    if (!label) return { scanned: 0, matched: 0, skipped: 0 };
    var query = 'label:"' + label + '" newer_than:3d -from:me';
    var threads = GmailApp.search(query, 0, 40);
    var seen = {};
    rows_('SyncedMessages').forEach(function (r) { seen[r.messageId] = true; });
    var contacts = rows_('Contacts');
    var byEmail = {};
    contacts.forEach(function (c) { byEmail[String(c.email).toLowerCase()] = c; });

    var matched = 0;
    var skipped = 0;
    for (var t = 0; t < threads.length; t++) {
      var messages = threads[t].getMessages();
      var last = messages[messages.length - 1];
      var messageId = last.getId();
      if (seen[messageId]) { skipped++; continue; }
      var from = last.getFrom();
      var match = String(from).match(/[\w.+-]+@[\w.-]+\.\w+/);
      var fromEmail = match ? match[0].toLowerCase() : '';
      append_('SyncedMessages', {
        id: nextId_('SyncedMessages', 'SYN'),
        messageId: messageId,
        threadId: threads[t].getId(),
        from: fromEmail,
        subject: last.getSubject(),
        fecha: nowIso_()
      });
      var contact = byEmail[fromEmail];
      if (contact) {
        append_('Activities', {
          id: nextId_('Activities', 'ACT'),
          dealId: '',
          accountId: contact.accountId,
          cuenta: contact.cuenta,
          tipo: 'email',
          titulo: 'Correo recibido · ' + last.getSubject(),
          detalle: String(last.getPlainBody() || '').slice(0, 280),
          actor: contact.nombre,
          canal: 'Correo',
          estado: 'recibido',
          fecha: (last.getDate() || new Date()).toISOString()
        });
        matched++;
      } else {
        skipped++;
      }
    }
    return { scanned: threads.length, matched: matched, skipped: skipped };
  });
}

/* ------------------------------------------------------------------ */
/* Triggers                                                            */
/* ------------------------------------------------------------------ */

function deleteTriggers_() {
  var all = ScriptApp.getProjectTriggers();
  for (var i = 0; i < all.length; i++) {
    var handler = all[i].getHandlerFunction();
    if (handler === 'processEmailQueue' || handler === 'syncInbox') {
      ScriptApp.deleteTrigger(all[i]);
    }
  }
}

function installTriggers_() {
  deleteTriggers_();
  ScriptApp.newTrigger('processEmailQueue').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('syncInbox').timeBased().everyMinutes(15).create();
  return { ok: true, triggers: 2 };
}

function triggersStatus_() {
  var all = ScriptApp.getProjectTriggers();
  var queue = 0, sync = 0;
  for (var i = 0; i < all.length; i++) {
    var h = all[i].getHandlerFunction();
    if (h === 'processEmailQueue') queue++;
    if (h === 'syncInbox') sync++;
  }
  return { queue: queue, sync: sync };
}
