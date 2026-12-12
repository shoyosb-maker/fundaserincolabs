/**
 * Mensajería de Meta: Facebook Messenger, Instagram DM y WhatsApp Cloud API.
 *
 * Entrada: webhook (doGet para el challenge y doPost para los eventos).
 * Salida:  Graph API con el token de cada canal.
 * Sin token o con el modo simulación activo, el mensaje queda como "simulado".
 */

var CHAT_CHANNELS = {
  messenger: { label: 'Messenger', icon: 'chat', tokenKey: 'meta_page_token', idKey: 'meta_page_id', color: '#4C8BF5' },
  instagram: { label: 'Instagram', icon: 'photo_camera', tokenKey: 'ig_token', idKey: 'ig_account_id', color: '#E1648C' },
  whatsapp: { label: 'WhatsApp', icon: 'forum', tokenKey: 'wa_token', idKey: 'wa_phone_id', color: '#3FBF6B' }
};

var CHAT_ESTADOS = { abierto: 'Abierto', pendiente: 'Pendiente', cerrado: 'Cerrado' };

/* ------------------------------------------------------------------ */
/* Webhook                                                             */
/* ------------------------------------------------------------------ */

// Responde el challenge de Meta (GET). Devuelve null si no es un webhook.
function chatVerifyRequest_(params) {
  params = params || {};
  var challenge = params['hub.challenge'];
  if (challenge === undefined || challenge === null) return null;
  var expected = String(getSetting('meta_verify_token') || '');
  var received = String(params['hub.verify_token'] || '');
  var tokenParam = String(params.token || '');
  var ok = (expected && received === expected) || (expected && tokenParam === expected);
  return { ok: !!ok, body: ok ? String(challenge) : 'forbidden' };
}

// Procesa un POST de Meta. Devuelve { ok, recibidos, mensajes, error }.
function chatHandleWebhook_(bodyText, params) {
  params = params || {};
  var expected = String(getSetting('meta_verify_token') || '');
  if (expected) {
    var tokenParam = String(params.token || '');
    if (tokenParam && tokenParam !== expected) {
      return { ok: false, error: 'token inválido', recibidos: 0, mensajes: 0 };
    }
  }
  var secret = String(getSetting('meta_app_secret') || '');
  if (secret && params.sig) {
    var expectedSig = hmacHex_(bodyText, secret);
    if (String(params.sig).toLowerCase() !== expectedSig) {
      return { ok: false, error: 'firma inválida', recibidos: 0, mensajes: 0 };
    }
  }

  var payload;
  try {
    payload = JSON.parse(String(bodyText || '{}'));
  } catch (err) {
    return { ok: false, error: 'JSON inválido', recibidos: 0, mensajes: 0 };
  }

  var events = parseMetaEvents_(payload);
  var applied = applyChatEvents_(events);
  return { ok: true, recibidos: events.length, mensajes: applied.mensajes, nuevas: applied.nuevas };
}

function hmacHex_(text, secret) {
  var bytes = Utilities.computeHmacSha256Signature(String(text), String(secret));
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] < 0 ? bytes[i] + 256 : bytes[i]).toString(16);
    hex += b.length === 1 ? '0' + b : b;
  }
  return hex;
}

/* ------------------------------------------------------------------ */
/* Parseo de eventos                                                   */
/* ------------------------------------------------------------------ */

function parseMetaEvents_(payload) {
  var events = [];
  var object = String((payload && payload.object) || '');
  var entries = (payload && payload.entry) || [];

  entries.forEach(function (entry) {
    if (object === 'whatsapp_business_account') {
      (entry.changes || []).forEach(function (change) {
        var value = (change && change.value) || {};
        if (change && change.field && change.field !== 'messages') return;

        var names = {};
        (value.contacts || []).forEach(function (c) {
          names[String(c.wa_id)] = String((c.profile || {}).name || '');
        });

        (value.messages || []).forEach(function (msg) {
          var from = String(msg.from || '');
          events.push({
            canal: 'whatsapp',
            externoId: from,
            nombre: names[from] || '',
            telefono: from,
            texto: whatsappText_(msg),
            adjunto: whatsappAttachment_(msg),
            mid: String(msg.id || ''),
            direccion: 'entrante',
            fecha: chatFecha_(msg.timestamp)
          });
        });

        (value.statuses || []).forEach(function (st) {
          events.push({
            canal: 'whatsapp',
            soloEstado: true,
            mid: String(st.id || ''),
            estado: String(st.status || ''),
            fecha: chatFecha_(st.timestamp)
          });
        });
      });
      return;
    }

    var canal = object === 'instagram' ? 'instagram' : 'messenger';
    (entry.messaging || entry.standby || []).forEach(function (item) {
      var msg = item.message || {};
      var postback = item.postback || null;
      if (!msg.mid && !postback) return;
      var saliente = !!msg.is_echo;
      var externoId = saliente
        ? String((item.recipient || {}).id || '')
        : String((item.sender || {}).id || '');
      var texto = String(msg.text || '');
      if (!texto && postback) texto = '[Botón] ' + String(postback.title || postback.payload || '');
      if (!texto) texto = attachmentLabel_(msg.attachments);
      events.push({
        canal: canal,
        externoId: externoId,
        nombre: '',
        telefono: '',
        texto: texto,
        adjunto: attachmentUrl_(msg.attachments),
        mid: String(msg.mid || ''),
        direccion: saliente ? 'saliente' : 'entrante',
        fecha: chatFecha_(item.timestamp)
      });
    });
  });

  return events;
}

function chatFecha_(timestamp) {
  var n = Number(timestamp || 0);
  if (!n || isNaN(n)) return nowIso_();
  // Meta manda milisegundos; WhatsApp a veces segundos.
  if (n < 100000000000) n = n * 1000;
  return new Date(n).toISOString();
}

function whatsappText_(msg) {
  if (!msg) return '';
  if (msg.text && msg.text.body) return String(msg.text.body);
  if (msg.button && msg.button.text) return '[Botón] ' + msg.button.text;
  if (msg.interactive) {
    var inter = msg.interactive;
    var reply = inter.button_reply || inter.list_reply || null;
    if (reply) return '[Botón] ' + String(reply.title || reply.id || '');
  }
  if (msg.image) return '[Imagen]' + (msg.image.caption ? ' ' + msg.image.caption : '');
  if (msg.video) return '[Video]' + (msg.video.caption ? ' ' + msg.video.caption : '');
  if (msg.document) return '[Documento] ' + String(msg.document.filename || '');
  if (msg.audio) return '[Audio]';
  if (msg.sticker) return '[Sticker]';
  if (msg.location) return '[Ubicación]';
  if (msg.contacts) return '[Contacto]';
  return '[' + String(msg.type || 'mensaje') + ']';
}

function whatsappAttachment_(msg) {
  if (!msg) return '';
  var keys = ['image', 'video', 'document', 'audio', 'sticker'];
  for (var i = 0; i < keys.length; i++) {
    if (msg[keys[i]] && msg[keys[i]].id) return keys[i] + ':' + msg[keys[i]].id;
  }
  return '';
}

function attachmentLabel_(list) {
  if (!list || !list.length) return '[Adjunto]';
  var type = String(list[0].type || 'archivo');
  var labels = { image: '[Imagen]', video: '[Video]', audio: '[Audio]', file: '[Archivo]' };
  return labels[type] || '[Adjunto]';
}

function attachmentUrl_(list) {
  if (!list || !list.length) return '';
  var payload = list[0].payload || {};
  return String(payload.url || '');
}

/* ------------------------------------------------------------------ */
/* Guardado                                                           */
/* ------------------------------------------------------------------ */

function applyChatEvents_(events) {
  var mensajes = 0;
  var nuevas = 0;
  (events || []).forEach(function (ev) {
    if (ev.soloEstado) {
      updateChatMessageStatus_(ev.mid, ev.estado);
      return;
    }
    var conv = findOrCreateConversation_(ev);
    if (!conv) return;
    if (conv.__nueva) { nuevas++; delete conv.__nueva; }
    if (ev.mid && chatMessageExists_(ev.mid)) return;
    appendChatMessage_(conv, ev);
    mensajes++;
  });
  return { mensajes: mensajes, nuevas: nuevas };
}

function findOrCreateConversation_(ev) {
  var canal = String(ev.canal || '').toLowerCase();
  if (!CHAT_CHANNELS[canal] || !ev.externoId) return null;
  var externoId = String(ev.externoId);

  var list = rows_('Conversations');
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].canal) === canal && String(list[i].externo_id) === externoId) return list[i];
  }

  var nombre = String(ev.nombre || '').trim();
  if (!nombre) nombre = canal === 'whatsapp' ? '+' + externoId : 'Cliente ' + CHAT_CHANNELS[canal].label;
  var telefono = String(ev.telefono || '');

  var match = matchChatAccount_(telefono, nombre);
  var conv = {
    id: nextId_('Conversations', 'CNV'),
    canal: canal,
    externo_id: externoId,
    participante: nombre,
    handle: telefono ? chatPhoneText_(telefono) : externoId,
    telefono: telefono,
    accountId: match ? match.id : '',
    cuenta: match ? match.nombre : '',
    contacto: match ? match.contacto : '',
    estado: 'abierto',
    asignado: match && match.owner ? match.owner : '',
    no_leidos: 0,
    ultimo: '',
    ultima_fecha: '',
    created_at: nowIso_(),
    updated_at: nowIso_()
  };
  append_('Conversations', conv);
  conv.__nueva = true;
  return conv;
}

function matchChatAccount_(telefono, nombre) {
  var digits = String(telefono || '').replace(/\D/g, '');
  var accounts = rows_('Accounts');
  var contacts = rows_('Contacts');

  if (digits) {
    for (var i = 0; i < contacts.length; i++) {
      var phone = String(contacts[i].telefono || '').replace(/\D/g, '');
      if (phone && (phone === digits || phone.slice(-10) === digits.slice(-10))) {
        var owner = chatAccountById_(accounts, contacts[i].accountId);
        return owner ? { id: owner.id, nombre: owner.nombre, contacto: contacts[i].nombre, owner: owner.owner } : null;
      }
    }
  }

  var target = chatNorm_(nombre);
  if (target && target.length > 3) {
    for (var c = 0; c < contacts.length; c++) {
      if (chatNorm_(contacts[c].nombre).indexOf(target) === 0) {
        var acc = chatAccountById_(accounts, contacts[c].accountId);
        if (acc) return { id: acc.id, nombre: acc.nombre, contacto: contacts[c].nombre, owner: acc.owner };
      }
    }
    for (var a = 0; a < accounts.length; a++) {
      var name = chatNorm_(accounts[a].nombre);
      if (name && (name.indexOf(target) === 0 || target.indexOf(name) === 0)) {
        return { id: accounts[a].id, nombre: accounts[a].nombre, contacto: '', owner: accounts[a].owner };
      }
    }
  }
  return null;
}

function chatAccountById_(accounts, id) {
  for (var i = 0; i < accounts.length; i++) {
    if (String(accounts[i].id) === String(id)) return accounts[i];
  }
  return null;
}

function chatNorm_(value) {
  return String(value || '').toLowerCase()
    .replace(/[áàäâ]/g, 'a').replace(/[éèëê]/g, 'e').replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o').replace(/[úùüû]/g, 'u').replace(/ñ/g, 'n')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function chatPhoneText_(value) {
  var digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.charAt(0) === '1') {
    return '+1 (' + digits.slice(1, 4) + ') ' + digits.slice(4, 7) + '-' + digits.slice(7);
  }
  return digits.length > 10
    ? '+' + digits.slice(0, digits.length - 10) + ' ' + digits.slice(-10)
    : '+' + digits;
}

function chatMessageExists_(mid) {
  if (!mid) return false;
  var list = rows_('ChatMessages');
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].externo_msg_id) === String(mid)) return true;
  }
  return false;
}

function appendChatMessage_(conv, ev) {
  var fecha = ev.fecha || nowIso_();
  var entrante = String(ev.direccion) !== 'saliente';
  var message = {
    id: nextId_('ChatMessages', 'MSG'),
    conversationId: conv.id,
    canal: conv.canal,
    direccion: entrante ? 'entrante' : 'saliente',
    autor: entrante ? conv.participante : (getSetting('sender_name') || APP.brand),
    texto: String(ev.texto || '').slice(0, 4000),
    adjunto: String(ev.adjunto || ''),
    externo_msg_id: String(ev.mid || ''),
    estado: entrante ? 'recibido' : 'enviado',
    fecha: fecha,
    meta: ''
  };
  append_('ChatMessages', message);
  update_('Conversations', conv.id, {
    ultimo: message.texto.slice(0, 120),
    ultima_fecha: fecha,
    estado: conv.estado === 'cerrado' ? 'abierto' : conv.estado,
    no_leidos: entrante ? num_(conv.no_leidos) + 1 : num_(conv.no_leidos),
    updated_at: nowIso_()
  });
  if (entrante) conv.no_leidos = num_(conv.no_leidos) + 1;
  conv.ultimo = message.texto.slice(0, 120);
  conv.ultima_fecha = fecha;
  return message;
}

function updateChatMessageStatus_(mid, estado) {
  if (!mid) return;
  var map = { sent: 'enviado', delivered: 'entregado', read: 'leido', failed: 'error', deleted: 'borrado' };
  var nuevo = map[String(estado || '').toLowerCase()] || String(estado || '');
  var list = rows_('ChatMessages');
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].externo_msg_id) === String(mid)) {
      update_('ChatMessages', list[i].id, { estado: nuevo });
      return;
    }
  }
}

/* ------------------------------------------------------------------ */
/* API para la vista                                                   */
/* ------------------------------------------------------------------ */

function chatsData() {
  guard_();
  var threads = rows_('Conversations').map(function (c) {
    return {
      id: c.id,
      canal: c.canal,
      participante: c.participante || 'Sin nombre',
      handle: c.handle || c.externo_id || '',
      telefono: c.telefono || '',
      accountId: c.accountId || '',
      cuenta: c.cuenta || '',
      contacto: c.contacto || '',
      estado: c.estado || 'abierto',
      asignado: c.asignado || '',
      no_leidos: num_(c.no_leidos),
      ultimo: c.ultimo || '',
      ultima_fecha: c.ultima_fecha || c.created_at || ''
    };
  }).sort(function (a, b) { return String(b.ultima_fecha).localeCompare(String(a.ultima_fecha)); });

  var counts = { todos: threads.length, abiertos: 0, pendientes: 0, cerrados: 0, noLeidos: 0 };
  var porCanal = {};
  threads.forEach(function (t) {
    if (t.estado === 'abierto') counts.abiertos++;
    else if (t.estado === 'pendiente') counts.pendientes++;
    else if (t.estado === 'cerrado') counts.cerrados++;
    counts.noLeidos += t.no_leidos;
    porCanal[t.canal] = (porCanal[t.canal] || 0) + 1;
  });

  var canales = Object.keys(CHAT_CHANNELS).map(function (key) {
    var meta = CHAT_CHANNELS[key];
    var token = String(getSetting(meta.tokenKey) || '');
    var id = String(getSetting(meta.idKey) || '');
    return {
      key: key,
      label: meta.label,
      color: meta.color,
      conectado: !!(token && id),
      hilos: porCanal[key] || 0
    };
  });

  return {
    threads: threads,
    counts: counts,
    canales: canales,
    dryRun: String(getSetting('dry_run')).toLowerCase() !== 'false',
    webhook: chatsWebhook_()
  };
}

function chatThread(payload) {
  guard_();
  var id = String((payload && payload.id) || '');
  var conv = findById_('Conversations', id);
  if (!conv) throw new Error('Conversación no encontrada');

  var messages = rows_('ChatMessages')
    .filter(function (m) { return String(m.conversationId) === conv.id; })
    .sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)); });

  if (num_(conv.no_leidos) > 0) {
    update_('Conversations', conv.id, { no_leidos: 0 });
    conv.no_leidos = 0;
  }

  var lastIncoming = '';
  messages.forEach(function (m) {
    if (m.direccion === 'entrante') lastIncoming = m.fecha;
  });
  var horas = lastIncoming ? Math.max(0, (Date.now() - new Date(lastIncoming).getTime()) / 3600000) : null;

  return {
    thread: conv,
    messages: messages,
    horasDesdeEntrante: horas === null ? null : Math.round(horas * 10) / 10,
    ventanaAbierta: horas === null ? false : horas <= 24,
    cuentas: rows_('Accounts').map(function (a) { return { id: a.id, nombre: a.nombre }; })
  };
}

function sendChatMessage(payload) {
  guard_();
  return withLock_(function () {
    var conv = findById_('Conversations', String((payload && payload.conversationId) || ''));
    if (!conv) throw new Error('Conversación no encontrada');
    var texto = String((payload && payload.texto) || '').trim();
    if (!texto) throw new Error('Escribe un mensaje antes de enviar');
    if (texto.length > 2000) throw new Error('El mensaje no puede pasar de 2000 caracteres');

    var canal = String(conv.canal || '');
    var meta = CHAT_CHANNELS[canal];
    if (!meta) throw new Error('Canal no soportado');

    var token = String(getSetting(meta.tokenKey) || '');
    var target = String(getSetting(meta.idKey) || '');
    var dry = String(getSetting('dry_run')).toLowerCase() !== 'false';
    var estado = 'simulado';
    var nota = '';

    if (!token || !target) {
      nota = 'Sin credenciales de ' + meta.label + ': el mensaje quedó registrado.';
    } else if (dry) {
      nota = 'Modo simulación activo: no salió de Meta.';
    } else {
      try {
        sendChatViaGraph_(canal, conv, texto);
        estado = 'enviado';
      } catch (err) {
        estado = 'error';
        nota = String((err && err.message) || err).slice(0, 300);
      }
    }

    var message = {
      id: nextId_('ChatMessages', 'MSG'),
      conversationId: conv.id,
      canal: canal,
      direccion: 'saliente',
      autor: getSetting('sender_name') || APP.brand,
      texto: texto,
      adjunto: '',
      externo_msg_id: '',
      estado: estado,
      fecha: nowIso_(),
      meta: nota
    };
    append_('ChatMessages', message);
    update_('Conversations', conv.id, {
      ultimo: texto.slice(0, 120),
      ultima_fecha: message.fecha,
      estado: 'abierto',
      updated_at: message.fecha
    });

    return { message: message, nota: nota, ok: estado !== 'error' };
  });
}

function sendChatViaGraph_(canal, conv, texto) {
  var base = 'https://graph.facebook.com/v21.0/';
  var token = '';
  var url = '';
  var body = null;

  if (canal === 'whatsapp') {
    token = getSetting('wa_token');
    url = base + getSetting('wa_phone_id') + '/messages';
    body = { messaging_product: 'whatsapp', to: String(conv.externo_id), type: 'text', text: { body: texto } };
  } else if (canal === 'instagram') {
    token = getSetting('ig_token');
    url = base + getSetting('ig_account_id') + '/messages';
    body = { recipient: { id: String(conv.externo_id) }, message: { text: texto } };
  } else {
    token = getSetting('meta_page_token');
    url = base + 'me/messages';
    body = { recipient: { id: String(conv.externo_id) }, messaging_type: 'RESPONSE', message: { text: texto } };
  }

  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var text = res.getContentText() || '';
  if (code < 200 || code >= 300) {
    var detail = text;
    try { detail = JSON.parse(text).error.message || text; } catch (e) {}
    throw new Error('Graph ' + code + ': ' + detail);
  }
  return text;
}

function updateChat(payload) {
  guard_();
  return withLock_(function () {
    var conv = findById_('Conversations', String((payload && payload.id) || ''));
    if (!conv) throw new Error('Conversación no encontrada');
    var patch = { updated_at: nowIso_() };

    if (payload.estado !== undefined) {
      var estado = String(payload.estado);
      if (!CHAT_ESTADOS[estado]) throw new Error('Estado inválido');
      patch.estado = estado;
    }
    if (payload.asignado !== undefined) patch.asignado = String(payload.asignado || '').trim();
    if (payload.accountId !== undefined) {
      var id = String(payload.accountId || '').trim();
      if (!id) {
        patch.accountId = '';
        patch.cuenta = '';
      } else {
        var account = findById_('Accounts', id);
        if (!account) throw new Error('Cuenta no encontrada');
        patch.accountId = account.id;
        patch.cuenta = account.nombre;
        if (!conv.contacto) {
          var contacto = rows_('Contacts').filter(function (c) { return String(c.accountId) === String(account.id); })[0];
          patch.contacto = contacto ? contacto.nombre : '';
        }
      }
    }
    if (payload.no_leidos !== undefined) patch.no_leidos = Math.max(0, num_(payload.no_leidos));

    update_('Conversations', conv.id, patch);
    return { ok: true, thread: findById_('Conversations', conv.id) };
  });
}

function chatsWebhook_() {
  var base = scriptUrl_();
  var token = String(getSetting('meta_verify_token') || '');
  var url = base ? base + (token ? '?token=' + encodeURIComponent(token) : '') : '';
  return {
    url: url,
    verifyToken: token,
    firmaActiva: !!String(getSetting('meta_app_secret') || ''),
    appId: String(getSetting('meta_app_id') || '')
  };
}

function chatsWebhookInfo() {
  guard_();
  var info = chatsWebhook_();
  info.canales = Object.keys(CHAT_CHANNELS).map(function (key) {
    var meta = CHAT_CHANNELS[key];
    return {
      key: key,
      label: meta.label,
      token: !!String(getSetting(meta.tokenKey) || ''),
      cuenta: String(getSetting(meta.idKey) || '')
    };
  });
  return info;
}

/**
 * Simula un mensaje entrante de Meta por el mismo camino que el webhook.
 * Sirve para la demo y para el botón "Probar webhook" de Integraciones.
 */
function simulateChatWebhook(payload) {
  guard_();
  var canal = String((payload && payload.canal) || 'messenger');
  if (!CHAT_CHANNELS[canal]) throw new Error('Canal inválido');
  var stamp = Date.now();

  var nombre = String((payload && payload.nombre) || '').trim();
  var texto = String((payload && payload.texto) || '').trim();
  var externo = String((payload && payload.externoId) || '').trim();

  var events;
  if (canal === 'whatsapp') {
    var wa = externo || '15125550142';
    events = parseMetaEvents_({
      object: 'whatsapp_business_account',
      entry: [{
        id: 'WABA_TEST',
        changes: [{
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { display_phone_number: '15555550100', phone_number_id: 'TEST' },
            contacts: [{ profile: { name: nombre || 'Cliente WhatsApp' }, wa_id: wa }],
            messages: [{
              from: wa,
              id: 'wamid.test.' + stamp,
              timestamp: String(Math.floor(stamp / 1000)),
              type: 'text',
              text: { body: texto || 'Hola, ¿tienen la funda vaquera en cobre?' }
            }]
          }
        }]
      }]
    });
  } else {
    events = parseMetaEvents_({
      object: canal === 'instagram' ? 'instagram' : 'page',
      entry: [{
        id: 'PAGE_TEST',
        time: stamp,
        messaging: [{
          sender: { id: externo || (canal === 'instagram' ? 'IGSID_TEST' : 'PSID_TEST') },
          recipient: { id: 'PAGE_TEST' },
          timestamp: stamp,
          message: { mid: 'mid.test.' + stamp, text: texto || 'Hola, vi el anuncio de las cachas grabadas.' }
        }]
      }]
    });
    if (nombre) {
      // El nombre no viene en el payload real de Messenger/Instagram.
      var idx = 0;
      events.forEach(function (ev) { ev.nombre = nombre; });
    }
  }

  var applied = applyChatEvents_(events);
  return { ok: true, canal: canal, mensajes: applied.mensajes, nuevas: applied.nuevas };
}
