/**
 * API que consume el frontend vía google.script.run.
 * Todas las funciones devuelven objetos planos serializables.
 */

function startOfQuarter_(date) {
  var d = date || new Date();
  var q = Math.floor(d.getMonth() / 3) * 3;
  return new Date(d.getFullYear(), q, 1).getTime();
}

function monthKey_(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
}

function monthLabel_(date) {
  var months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return months[date.getMonth()] + ' ' + String(date.getFullYear()).slice(-2);
}

function publicSettings_(map) {
  return {
    brand_name: map.brand_name,
    brand_monogram: map.brand_monogram,
    brand_tagline: map.brand_tagline,
    allowed_emails: map.allowed_emails,
    owner_email: map.owner_email,
    dry_run: String(map.dry_run).toLowerCase() !== 'false',
    daily_cap: num_(map.daily_cap) || APP.safeDailyCap,
    batch_size: num_(map.batch_size) || APP.batchSize,
    inbox_label: map.inbox_label,
    sender_name: map.sender_name,
    meta_q4: num_(map.meta_q4),
    default_zip: map.default_zip,
    usps_api_key: map.usps_api_key,
    meta_app_id: map.meta_app_id,
    meta_verify_token: map.meta_verify_token,
    meta_app_secret: map.meta_app_secret,
    meta_page_id: map.meta_page_id,
    meta_page_token: map.meta_page_token,
    ig_account_id: map.ig_account_id,
    ig_token: map.ig_token,
    wa_phone_id: map.wa_phone_id,
    wa_token: map.wa_token,
    ship_from_name: map.ship_from_name,
    ship_from_line1: map.ship_from_line1,
    ship_from_city: map.ship_from_city,
    ship_from_phone: map.ship_from_phone,
    ship_from_email: map.ship_from_email
  };
}

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

function bootstrap() {
  ensureReady_();
  var email = currentUserEmail();
  if (!hasAccess_(email)) return { ok: false, reason: 'forbidden', email: email };
  var user = resolveUser_(email);
  var settings = getSettingsMap();
  var emails = rows_('Emails');
  var deals = rows_('Deals');
  return {
    ok: true,
    user: { email: user.email, nombre: user.nombre, rol: user.rol, avatar: user.avatar },
    brand: {
      name: settings.brand_name || APP.brand,
      monogram: settings.brand_monogram || APP.monogram,
      tagline: settings.brand_tagline || APP.tagline,
      version: APP.version
    },
    stages: STAGES,
    flows: FLOWS,
    channels: CHANNELS,
    settings: publicSettings_(settings),
    quota: quotaStatus(),
    triggers: triggersStatus_(),
    counts: {
      drafts: emails.filter(function (e) { return e.estado === 'borrador'; }).length,
      queue: emails.filter(function (e) { return e.estado === 'aprobado'; }).length,
      openDeals: deals.filter(function (d) { return d.estado === 'abierto'; }).length,
      accounts: rows_('Accounts').length,
      chats: rows_('Conversations').reduce(function (sum, c) { return sum + num_(c.no_leidos); }, 0)
    }
  };
}

/* ------------------------------------------------------------------ */
/* Centro de mando                                                     */
/* ------------------------------------------------------------------ */

function dashboardData() {
  guard_();
  var deals = rows_('Deals');
  var accounts = rows_('Accounts');
  var activities = rows_('Activities');
  var emails = rows_('Emails');
  var settings = getSettingsMap();

  var open = deals.filter(function (d) { return d.estado === 'abierto'; });
  var won = deals.filter(function (d) { return d.estado === 'ganado'; });
  var qStart = startOfQuarter_(new Date());

  var closedQ4 = won.reduce(function (s, d) {
    var when = d.cerrado_en ? new Date(d.cerrado_en).getTime() : 0;
    return s + (when >= qStart ? num_(d.valor) : 0);
  }, 0);

  var weighted = open.reduce(function (s, d) { return s + num_(d.valor) * num_(d.probabilidad) / 100; }, 0);
  var openTotal = open.reduce(function (s, d) { return s + num_(d.valor); }, 0);
  var meta = num_(settings.meta_q4) || 1;
  var conversion = deals.length ? Math.round((won.length / deals.length) * 1000) / 10 : 0;

  var cycleDays = 0;
  if (won.length) {
    var sum = won.reduce(function (s, d) {
      return s + Math.max(0, daysBetween_(d.created_at, d.cerrado_en || nowIso_()));
    }, 0);
    cycleDays = Math.round(sum / won.length);
  }

  var riskAccounts = accounts.filter(function (a) { return a.riesgo === 'alto'; });
  var riskValue = riskAccounts.reduce(function (s, a) { return s + num_(a.arr); }, 0);

  /* Pronóstico: 3 meses atrás + mes actual + 4 hacia adelante */
  var labels = [];
  var actual = [];
  var forecast = [];
  var base = new Date();
  base.setDate(1);
  for (var i = -3; i <= 4; i++) {
    var m = new Date(base.getFullYear(), base.getMonth() + i, 1);
    labels.push(monthLabel_(m));
    var key = m.getFullYear() + '-' + ('0' + (m.getMonth() + 1)).slice(-2);
    var sumActual = won.reduce(function (s, d) {
      return s + (d.cerrado_en && monthKey_(d.cerrado_en) === key ? num_(d.valor) : 0);
    }, 0);
    var sumForecast = open.reduce(function (s, d) {
      return s + (d.cierre_estimado && monthKey_(d.cierre_estimado) === key
        ? num_(d.valor) * num_(d.probabilidad) / 100 : 0);
    }, 0);
    if (i <= 0) {
      actual.push(Math.round(sumActual));
      forecast.push(i === 0 ? Math.round(sumActual) : null);
    } else {
      actual.push(null);
      forecast.push(Math.round(sumForecast || sumActual * 0.98));
    }
  }

  var high = 0, mid = 0, low = 0;
  open.forEach(function (d) {
    var p = num_(d.probabilidad);
    if (p >= 70) high += num_(d.valor);
    else if (p >= 40) mid += num_(d.valor);
    else low += num_(d.valor);
  });

  var priority = open.slice().sort(function (a, b) { return num_(b.score) - num_(a.score); }).slice(0, 6)
    .map(function (d) {
      return {
        id: d.id, cuenta: d.cuenta, accountId: d.accountId, etapa: d.etapa,
        etapaNombre: (stageById(d.etapa) || {}).name || d.etapa,
        valor: num_(d.valor), score: num_(d.score), owner: d.owner
      };
    });

  var riskAccount = riskAccounts[0] || null;
  var riskDeal = null;
  var riskDraft = null;
  if (riskAccount) {
    var accDeals = open.filter(function (d) { return d.accountId === riskAccount.id; });
    accDeals.sort(function (a, b) { return num_(b.valor) - num_(a.valor); });
    riskDeal = accDeals[0] || null;
    var drafts = emails.filter(function (e) {
      return e.estado === 'borrador' && e.accountId === riskAccount.id;
    });
    riskDraft = drafts[0] || null;
  }

  var daysSilent = 0;
  if (riskDeal) {
    daysSilent = Math.max(0, daysBetween_(riskDeal.updated_at || riskDeal.created_at, nowIso_()));
  } else if (riskAccount) {
    var lastAct = activities.filter(function (a) { return a.accountId === riskAccount.id; })
      .sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); })[0];
    if (lastAct) daysSilent = Math.max(0, daysBetween_(lastAct.fecha, nowIso_()));
  }

  return {
    kpis: {
      closedQ4: Math.round(closedQ4),
      closedMetaPct: Math.round((closedQ4 / meta) * 1000) / 10,
      pipelineWeighted: Math.round(weighted),
      pipelineCount: open.length,
      conversion: conversion,
      cycleDays: cycleDays,
      riskAccounts: riskAccounts.length,
      riskValue: Math.round(riskValue)
    },
    forecast: { labels: labels, actual: actual, forecast: forecast },
    health: {
      score: openTotal ? Math.round((weighted / openTotal) * 100) : 0,
      high: Math.round(high),
      mid: Math.round(mid),
      low: Math.round(low),
      total: Math.round(openTotal)
    },
    priority: priority,
    risk: riskAccount ? {
      accountId: riskAccount.id,
      cuenta: riskAccount.nombre,
      contacto: riskDeal ? riskDeal.contacto : '',
      valor: riskDeal ? num_(riskDeal.valor) : num_(riskAccount.arr),
      dias: daysSilent,
      detalle: riskDeal ? riskDeal.siguiente_accion : 'Revisar la cuenta.',
      draftId: riskDraft ? riskDraft.id : ''
    } : null
  };
}

/* ------------------------------------------------------------------ */
/* Pipeline                                                            */
/* ------------------------------------------------------------------ */

function pipelineData() {
  guard_();
  var open = rows_('Deals').filter(function (d) { return d.estado === 'abierto'; });
  var stages = STAGES.map(function (s) {
    var list = open.filter(function (d) { return d.etapa === s.id; })
      .sort(function (a, b) { return num_(b.score) - num_(a.score); })
      .map(function (d) {
        return {
          id: d.id, cuenta: d.cuenta, accountId: d.accountId, contacto: d.contacto,
          valor: num_(d.valor), score: num_(d.score), probabilidad: num_(d.probabilidad),
          flujo: d.flujo, owner: d.owner, etapa: d.etapa,
          siguiente_accion: d.siguiente_accion,
          cierre_estimado: d.cierre_estimado,
          dias: Math.max(0, daysBetween_(d.updated_at || d.created_at, nowIso_())),
          origen: d.origen
        };
      });
    return {
      id: s.id, name: s.name, conv: s.conv, color: s.color,
      deals: list,
      total: list.reduce(function (sum, d) { return sum + d.valor; }, 0),
      weighted: list.reduce(function (sum, d) { return sum + d.valor * d.probabilidad / 100; }, 0)
    };
  });
  return {
    stages: stages,
    totalWeighted: stages.reduce(function (s, st) { return s + st.weighted; }, 0),
    total: stages.reduce(function (s, st) { return s + st.total; }, 0),
    count: open.length
  };
}

function accountsList() {
  guard_();
  // Contacto de envío por defecto: el primero del comité (o el decisor).
  var porCuenta = {};
  rows_('Contacts').forEach(function (c) {
    var prev = porCuenta[c.accountId];
    var peso = String(c.rol_comite || '').toLowerCase() === 'decisor' ? 1 : 0;
    if (!prev || (peso && !prev.peso)) porCuenta[c.accountId] = { nombre: c.nombre, peso: peso };
  });
  return rows_('Accounts').map(function (a) {
    var c = porCuenta[a.id];
    return {
      id: a.id, nombre: a.nombre, industria: a.industria, tamano: a.tamano,
      direccion: a.direccion || '', ciudad: a.ciudad, estado: a.estado, zip: a.zip || '',
      contacto: c ? c.nombre : '',
      salud: num_(a.salud),
      arr: num_(a.arr), riesgo: a.riesgo, owner: a.owner
    };
  }).sort(function (a, b) { return b.arr - a.arr; });
}

/* ------------------------------------------------------------------ */
/* Audiencias publicitarias (Meta Ads / Google Ads)                    */
/* ------------------------------------------------------------------ */

// Devuelve una fila por contacto con su cuenta y el resumen de sus envíos.
// El frontend filtra y arma el CSV de cada plataforma.
function audienceData() {
  guard_();

  var accounts = {};
  rows_('Accounts').forEach(function (a) { accounts[a.id] = a; });

  var envios = {};
  rows_('Shipments').forEach(function (s) {
    var key = String(s.accountId || '');
    if (!key) return;
    var e = envios[key] || (envios[key] = {
      pedidos: 0, valor: 0, primera: '', ultima: '',
      estados: {}, zips: {}, ciudades: {}, productos: {}
    });
    e.pedidos++;
    e.valor += num_(s.valor);
    var fecha = String(s.created_at || '');
    if (fecha) {
      if (!e.primera || fecha < e.primera) e.primera = fecha;
      if (!e.ultima || fecha > e.ultima) e.ultima = fecha;
    }
    var code = String(s.estado_geo || '').toUpperCase();
    if (code) e.estados[code] = (e.estados[code] || 0) + 1;
    var zip = zipFromDestino_(s.destino);
    if (zip) e.zips[zip] = (e.zips[zip] || 0) + 1;
    var ciudad = cityFromDestino_(s.destino);
    if (ciudad && ciudad !== 'Sin ciudad') e.ciudades[ciudad] = (e.ciudades[ciudad] || 0) + 1;
    String(s.items || '').split(/\s*\+\s*/).forEach(function (chunk) {
      var nombre = String(chunk || '').replace(/^\d+\s*/, '').trim();
      if (nombre) e.productos[nombre] = (e.productos[nombre] || 0) + 1;
    });
  });

  var rows = rows_('Contacts').map(function (c) {
    var a = accounts[c.accountId] || {};
    var e = envios[c.accountId] || { pedidos: 0, valor: 0, primera: '', ultima: '', estados: {}, zips: {}, ciudades: {}, productos: {} };
    var productos = Object.keys(e.productos);
    return {
      id: c.id,
      nombre: String(c.nombre || '').trim(),
      email: String(c.email || '').trim(),
      telefono: String(c.telefono || '').trim(),
      cargo: c.cargo || '',
      rol: c.rol_comite || '',
      postura: c.postura || '',
      accountId: c.accountId || '',
      cuenta: c.cuenta || a.nombre || '',
      industria: a.industria || '',
      dominio: a.dominio || '',
      owner: a.owner || '',
      ciudad: a.ciudad || '',
      estado: String(a.estado || '').toUpperCase(),
      zip: String(a.zip || ''),
      ciudadEnvio: modeKey_(e.ciudades),
      estadoEnvio: modeKey_(e.estados),
      zipEnvio: modeKey_(e.zips),
      pedidos: e.pedidos,
      valor: e.valor,
      primera: e.primera,
      ultima: e.ultima,
      productos: productos.join(' | ')
    };
  }).sort(function (a, b) { return b.valor - a.valor; });

  var estados = {};
  var productos = {};
  rows.forEach(function (r) {
    var code = r.estadoEnvio || r.estado;
    if (code) estados[code] = (estados[code] || 0) + 1;
    if (r.productos) {
      r.productos.split(' | ').forEach(function (p) { if (p) productos[p] = (productos[p] || 0) + 1; });
    }
  });

  return {
    rows: rows,
    generatedAt: nowIso_(),
    estados: Object.keys(estados).sort(),
    productos: Object.keys(productos).sort(),
    totals: {
      contactos: rows.length,
      conEmail: rows.filter(function (r) { return r.email; }).length,
      conTelefono: rows.filter(function (r) { return r.telefono; }).length,
      conCompras: rows.filter(function (r) { return r.pedidos > 0; }).length,
      valor: rows.reduce(function (sum, r) { return sum + r.valor; }, 0)
    }
  };
}

// Valor más repetido de un mapa { clave: veces }.
function modeKey_(map) {
  var best = '';
  var bestN = 0;
  Object.keys(map || {}).forEach(function (k) {
    if (map[k] > bestN) { bestN = map[k]; best = k; }
  });
  return best;
}

function zipFromDestino_(destino) {
  var parts = String(destino || '').replace(/\s+/g, ' ').trim().split(' ');
  var last = parts.length ? parts[parts.length - 1] : '';
  return /^\d{5}(-\d{4})?$/.test(last) ? last : '';
}

function saveDeal(payload) {
  guard_();
  return withLock_(function () {
    var cuenta = String(payload.cuenta || '').trim();
    if (!cuenta) throw new Error('La cuenta es obligatoria');
    var valor = num_(payload.valor);
    if (valor <= 0) throw new Error('El valor debe ser mayor que cero');
    var etapa = payload.etapa && stageById(payload.etapa) ? payload.etapa : 'calificacion';
    var account = null;
    var accounts = rows_('Accounts');
    for (var i = 0; i < accounts.length; i++) {
      if (String(accounts[i].nombre).toLowerCase() === cuenta.toLowerCase()) { account = accounts[i]; break; }
    }
    if (!account) {
      account = {
        id: nextId_('Accounts', 'ACC'),
        nombre: cuenta,
        dominio: '',
        industria: 'Sin clasificar',
        tamano: 'Mid-Market',
        salud: 70,
        arr: 0,
        riesgo: 'medio',
        owner: payload.owner || '',
        ciudad: '',
        estado: '',
        zip: getSetting('default_zip') || '',
        created_at: nowIso_()
      };
      append_('Accounts', account);
    }
    var stageProb = { calificacion: 30, descubrimiento: 45, propuesta: 65, negociacion: 85 };
    var deal = {
      id: nextId_('Deals', 'OPP'),
      accountId: account.id,
      cuenta: cuenta,
      etapa: etapa,
      estado: 'abierto',
      valor: valor,
      score: payload.score ? num_(payload.score) : 60,
      flujo: payload.flujo || FLOWS[0],
      probabilidad: stageProb[etapa] || 30,
      cierre_estimado: isoDaysFromNow_(30),
      contacto: payload.contacto || '',
      siguiente_accion: 'Definir siguiente paso con el cliente.',
      origen: payload.origen || 'Cotizador Web Directo',
      owner: payload.owner || (resolveUser_(currentUserEmail()) || {}).nombre || '',
      created_at: nowIso_(),
      updated_at: nowIso_(),
      cerrado_en: ''
    };
    append_('Deals', deal);
    append_('Activities', {
      id: nextId_('Activities', 'ACT'),
      dealId: deal.id, accountId: deal.accountId, cuenta: deal.cuenta,
      tipo: 'hito', titulo: 'Oportunidad creada',
      detalle: 'Creada desde ' + deal.origen + ' por ' + deal.owner + '.',
      actor: deal.owner, canal: 'CRM', estado: 'completado', fecha: nowIso_()
    });
    return { ok: true, deal: deal };
  });
}

function moveDeal(payload) {
  guard_();
  return withLock_(function () {
    var row = findById_('Deals', payload.id);
    if (!row) throw new Error('Oportunidad no encontrada');
    var etapa = payload.etapa;
    if (!stageById(etapa)) throw new Error('Etapa inválida');
    var probs = { calificacion: 30, descubrimiento: 45, propuesta: 65, negociacion: 85 };
    update_('Deals', payload.id, {
      etapa: etapa,
      probabilidad: probs[etapa],
      updated_at: nowIso_()
    });
    append_('Activities', {
      id: nextId_('Activities', 'ACT'),
      dealId: row.id, accountId: row.accountId, cuenta: row.cuenta,
      tipo: 'hito', titulo: 'Etapa actualizada · ' + stageById(etapa).name,
      detalle: 'Movida desde ' + ((stageById(row.etapa) || {}).name || row.etapa) + '.',
      actor: (resolveUser_(currentUserEmail()) || {}).nombre || 'Sistema',
      canal: 'CRM', estado: 'completado', fecha: nowIso_()
    });
    return { ok: true, etapa: etapa, etapaNombre: stageById(etapa).name };
  });
}

/* ------------------------------------------------------------------ */
/* Cuenta 360                                                          */
/* ------------------------------------------------------------------ */

function accountData(accountId) {
  guard_();
  var account = findById_('Accounts', accountId);
  if (!account) throw new Error('Cuenta no encontrada');
  var contacts = rows_('Contacts').filter(function (c) { return c.accountId === accountId; });
  var deals = rows_('Deals').filter(function (d) { return d.accountId === accountId; })
    .sort(function (a, b) { return new Date(b.updated_at) - new Date(a.updated_at); });
  var activities = rows_('Activities').filter(function (a) { return a.accountId === accountId; })
    .sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
  var quotes = rows_('Quotes').filter(function (q) { return q.accountId === accountId; });
  var open = deals.filter(function (d) { return d.estado === 'abierto'; })
    .sort(function (a, b) { return num_(b.score) - num_(a.score); });
  var main = open[0] || deals[0] || null;
  var sentiment = 'Neutro';
  if (contacts.some(function (c) { return c.postura === 'A favor'; })) sentiment = 'Positivo';
  if (contacts.some(function (c) { return c.postura === 'En contra'; })) sentiment = 'Negativo';

  return {
    account: {
      id: account.id, nombre: account.nombre, dominio: account.dominio,
      industria: account.industria, tamano: account.tamano, salud: num_(account.salud),
      arr: num_(account.arr), riesgo: account.riesgo, owner: account.owner,
      ciudad: account.ciudad, estado: account.estado, zip: account.zip
    },
    stats: {
      arr: num_(account.arr),
      probability: main ? num_(main.probabilidad) : 0,
      sentiment: sentiment,
      signatureDate: main ? main.cierre_estimado : '',
      score: main ? num_(main.score) : 0
    },
    deals: deals.map(function (d) {
      return {
        id: d.id, etapa: d.etapa, etapaNombre: (stageById(d.etapa) || {}).name || d.etapa,
        estado: d.estado, valor: num_(d.valor), score: num_(d.score),
        probabilidad: num_(d.probabilidad), cierre_estimado: d.cierre_estimado
      };
    }),
    contacts: contacts.map(function (c) {
      return {
        id: c.id, nombre: c.nombre, email: c.email, telefono: c.telefono,
        cargo: c.cargo, rol_comite: c.rol_comite, postura: c.postura,
        canal_pref: c.canal_pref, notas: c.notas,
        iniciales: initials_(c.nombre)
      };
    }),
    activities: activities.map(function (a) {
      return {
        id: a.id, tipo: a.tipo, titulo: a.titulo, detalle: a.detalle,
        actor: a.actor, canal: a.canal, estado: a.estado, fecha: a.fecha
      };
    }),
    quotes: quotes.map(function (q) {
      return { id: q.id, numero: q.numero, estado: q.estado, total: num_(q.total), validez: q.validez };
    }),
    copilot: main ? main.siguiente_accion : 'Sin oportunidad abierta. Crear una propuesta para iniciar el seguimiento.',
    summary: activities.length ? activities[0].detalle : 'Sin actividad reciente registrada.'
  };
}

function logActivity(payload) {
  guard_();
  return withLock_(function () {
    var tipo = payload.tipo || 'nota';
    var accountId = payload.accountId || '';
    var account = accountId ? findById_('Accounts', accountId) : null;
    var deal = payload.dealId ? findById_('Deals', payload.dealId) : null;
    var activity = {
      id: nextId_('Activities', 'ACT'),
      dealId: payload.dealId || '',
      accountId: accountId,
      cuenta: account ? account.nombre : (deal ? deal.cuenta : ''),
      tipo: tipo,
      titulo: payload.titulo || 'Actividad',
      detalle: payload.detalle || '',
      actor: (resolveUser_(currentUserEmail()) || {}).nombre || 'Sistema',
      canal: payload.canal || 'CRM',
      estado: payload.estado || 'completado',
      fecha: payload.fecha || nowIso_()
    };
    append_('Activities', activity);
    if (payload.dealId) update_('Deals', payload.dealId, { updated_at: nowIso_() });
    return { ok: true, activity: activity };
  });
}

/* ------------------------------------------------------------------ */
/* Bandeja                                                             */
/* ------------------------------------------------------------------ */

function inboxData() {
  guard_();
  var emails = rows_('Emails');
  var activities = rows_('Activities');
  var quotes = rows_('Quotes');
  var deals = rows_('Deals');
  var list = emails.slice().sort(function (a, b) {
    var order = { borrador: 0, aprobado: 1, error: 2, simulado: 3, enviado: 4, descartado: 5 };
    var diff = (order[a.estado] === undefined ? 9 : order[a.estado]) -
      (order[b.estado] === undefined ? 9 : order[b.estado]);
    if (diff !== 0) return diff;
    return new Date(b.creado) - new Date(a.creado);
  }).map(function (e) {
    var last = activities.filter(function (a) { return a.accountId === e.accountId; })
      .sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); })[0];
    var quote = quotes.filter(function (q) { return q.accountId === e.accountId; })[0];
    var accountDeals = deals.filter(function (d) {
      return d.accountId === e.accountId && d.estado === 'abierto';
    }).sort(function (a, b) { return num_(b.valor) - num_(a.valor); });
    var mainDeal = accountDeals[0] || null;
    return {
      id: e.id, contacto: e.contacto, email: e.email, cuenta: e.cuenta,
      accountId: e.accountId, asunto: e.asunto, cuerpo: e.cuerpo, tono: e.tono,
      estado: e.estado, secuencia: e.secuencia, paso: e.paso,
      programado: e.programado, enviado: e.enviado, error: e.error, creado: e.creado,
      contexto: mainDeal ? mainDeal.siguiente_accion : (last ? last.detalle : 'Sin actividad previa registrada.'),
      ultimaActividad: last ? last.fecha : '',
      quoteNumero: quote ? quote.numero : ''
    };
  });
  var today = nowIso_().slice(0, 10);
  return {
    emails: list,
    stats: {
      pending: list.filter(function (e) { return e.estado === 'borrador'; }).length,
      queued: list.filter(function (e) { return e.estado === 'aprobado'; }).length,
      sentToday: list.filter(function (e) {
        return (e.estado === 'enviado' || e.estado === 'simulado') && String(e.enviado).slice(0, 10) === today;
      }).length,
      errors: list.filter(function (e) { return e.estado === 'error'; }).length
    },
    quota: quotaStatus()
  };
}

function approveDraft(id) { guard_(); return approveDraft_(id); }
function approveAllDrafts() { guard_(); return approveAllDrafts_(); }
function discardDraft(id) { guard_(); return discardDraft_(id); }
function saveDraft(payload) { guard_(); return saveDraftBody_(payload); }
function sendDraft(payload) { guard_(); return sendDraftNow_(payload); }

/* ------------------------------------------------------------------ */
/* Automatizaciones                                                    */
/* ------------------------------------------------------------------ */

function automationsData() {
  guard_();
  var list = rows_('Automations');
  var activities = rows_('Activities');
  var deals = rows_('Deals');
  var runs = list.reduce(function (s, a) { return s + num_(a.ejecuciones); }, 0);
  var executed = list.filter(function (a) { return String(a.activa) === 'true'; });
  var sent = activities.filter(function (a) { return a.tipo === 'email' && a.estado === 'enviado'; }).length;
  var received = activities.filter(function (a) { return a.tipo === 'email' && a.estado === 'recibido'; }).length;
  var influenced = deals.filter(function (d) {
    return d.estado === 'abierto' && CHANNELS.indexOf(d.origen) !== -1;
  }).reduce(function (s, d) { return s + num_(d.valor); }, 0);

  return {
    automations: list.map(function (a) {
      return {
        id: a.id, nombre: a.nombre, flujo: a.flujo, disparador: a.disparador,
        condicion: a.condicion, accion: a.accion,
        activa: String(a.activa) === 'true',
        cuentas: num_(a.cuentas), ejecuciones: num_(a.ejecuciones), metrica: a.metrica
      };
    }),
    kpis: {
      active: executed.length,
      timeSaved: Math.round((runs * 2.2 / 60) * 10) / 10,
      responseRate: sent ? Math.round((received / (sent + received)) * 1000) / 10 : 0,
      influenced: Math.round(influenced),
      influencedDeals: deals.filter(function (d) {
        return d.estado === 'abierto' && CHANNELS.indexOf(d.origen) !== -1;
      }).length
    },
    options: {
      triggers: [
        'Propuesta abierta 3+ veces sin respuesta',
        'Nuevo lead corporativo entrante',
        'Caída de Score IA > 15 puntos',
        'Contrato firmado',
        'SLA de respuesta vencido'
      ],
      tones: [
        'Ejecutivo directo con resumen ROI',
        'Técnico consultivo con caso de éxito',
        'Ágil de alto volumen'
      ],
      actions: [
        'Enviar a Bandeja IA para aprobación',
        'Auto-enviar dentro de horario laboral',
        'Crear tarea para el ejecutivo'
      ]
    }
  };
}

function saveAutomation(payload) {
  guard_();
  return withLock_(function () {
    if (!payload.nombre) throw new Error('El nombre es obligatorio');
    var auto = {
      id: nextId_('Automations', 'AUT'),
      nombre: payload.nombre,
      flujo: payload.flujo || FLOWS[0],
      disparador: payload.disparador || 'Nuevo lead corporativo entrante',
      condicion: payload.condicion || 'Ejecutivo directo con resumen ROI',
      accion: payload.accion || 'Enviar a Bandeja IA para aprobación',
      activa: payload.activa === false ? 'false' : 'true',
      cuentas: 0,
      ejecuciones: 0,
      metrica: 'Sin ejecuciones',
      created_at: nowIso_()
    };
    append_('Automations', auto);
    return { ok: true, automation: auto };
  });
}

function toggleAutomation(payload) {
  guard_();
  return withLock_(function () {
    var row = findById_('Automations', payload.id);
    if (!row) throw new Error('Automatización no encontrada');
    var next = String(row.activa) === 'true' ? 'false' : 'true';
    update_('Automations', payload.id, { activa: next });
    return { ok: true, activa: next === 'true' };
  });
}

/* ------------------------------------------------------------------ */
/* Analítica                                                           */
/* ------------------------------------------------------------------ */

function analyticsData() {
  guard_();
  var deals = rows_('Deals');
  var users = rows_('Users');
  var accounts = rows_('Accounts');
  var activities = rows_('Activities');
  var shipments = rows_('Shipments');
  var orders = rows_('CustomOrders');
  var settings = getSettingsMap();

  var meta = num_(settings.meta_q4) || 1;
  var qStart = startOfQuarter_(new Date());
  var won = deals.filter(function (d) { return d.estado === 'ganado'; });
  var open = deals.filter(function (d) { return d.estado === 'abierto'; });
  var closedQ4 = won.reduce(function (s, d) {
    return s + (d.cerrado_en && new Date(d.cerrado_en).getTime() >= qStart ? num_(d.valor) : 0);
  }, 0);
  var weighted = open.reduce(function (s, d) { return s + num_(d.valor) * num_(d.probabilidad) / 100; }, 0);

  var cycle = 0;
  if (won.length) {
    cycle = Math.round(won.reduce(function (s, d) {
      return s + Math.max(0, daysBetween_(d.created_at, d.cerrado_en || nowIso_()));
    }, 0) / won.length);
  }

  var outreachAccounts = {};
  var respondedAccounts = {};
  activities.forEach(function (a) {
    if (a.tipo !== 'email' || !a.accountId) return;
    if (a.estado === 'enviado') outreachAccounts[a.accountId] = true;
    if (a.estado === 'recibido') respondedAccounts[a.accountId] = true;
  });
  var outreachCount = Object.keys(outreachAccounts).length;
  var respondedCount = Object.keys(respondedAccounts).filter(function (id) {
    return outreachAccounts[id];
  }).length;
  var responseRate = outreachCount ? Math.round((respondedCount / outreachCount) * 1000) / 10 : 0;

  var sellers = users.filter(function (u) { return num_(u.meta_q4) > 0; }).map(function (u) {
    var achieved = won.reduce(function (s, d) {
      var when = d.cerrado_en ? new Date(d.cerrado_en).getTime() : 0;
      return s + (d.owner === u.nombre && when >= qStart ? num_(d.valor) : 0);
    }, 0);
    return {
      id: u.id, nombre: u.nombre, rol: u.rol, avatar: u.avatar,
      meta: num_(u.meta_q4), logrado: achieved,
      pct: Math.round((achieved / num_(u.meta_q4)) * 1000) / 10
    };
  }).sort(function (a, b) { return b.pct - a.pct; });

  var coaching = [];
  if (sellers.length) {
    var top = sellers[0];
    var low = sellers[sellers.length - 1];
    coaching.push({
      titulo: 'Impulso en ' + top.nombre,
      detalle: 'Va al ' + top.pct + '% de su meta. Si cierra ' +
        (open.filter(function (d) { return d.owner === top.nombre; })[0] || { cuenta: 'su próxima oportunidad' }).cuenta +
        ', superará su objetivo trimestral.',
      tono: 'positivo'
    });
    if (low.nombre !== top.nombre) {
      var lowOpen = open.filter(function (d) { return d.owner === low.nombre; }).length;
      coaching.push({
        titulo: 'Oportunidad en ' + low.nombre,
        detalle: 'Está al ' + low.pct + '% de su meta con ' + lowOpen +
          (lowOpen === 1 ? ' oportunidad abierta' : ' oportunidades abiertas') +
          '. Activar una secuencia de apoyo eleva su cierre proyectado.',
        tono: 'atencion'
      });
    }
    var noNext = open.filter(function (d) { return !d.siguiente_accion; }).length;
    coaching.push({
      titulo: 'Higiene del pipeline',
      detalle: noNext
        ? noNext + (noNext === 1 ? ' oportunidad abierta no tiene' : ' oportunidades abiertas no tienen') +
          ' siguiente acción definida. Completarlas mejora el pronóstico.'
        : 'Todas las oportunidades abiertas tienen una siguiente acción definida.',
      tono: noNext ? 'atencion' : 'positivo'
    });
  }

  var zones = {};
  shipments.forEach(function (s) {
    var key = s.estado_geo || 'N/D';
    if (!zones[key]) zones[key] = { estado: key, pedidos: 0, valor: 0 };
    zones[key].pedidos++;
    zones[key].valor += num_(s.valor);
  });
  var zoneTotal = Object.keys(zones).reduce(function (s, k) { return s + zones[k].valor; }, 0) || 1;
  var zoneList = Object.keys(zones).map(function (k) {
    return {
      estado: k, pedidos: zones[k].pedidos, valor: Math.round(zones[k].valor),
      pct: Math.round((zones[k].valor / zoneTotal) * 1000) / 10
    };
  }).sort(function (a, b) { return b.valor - a.valor; });

  var channels = {};
  deals.forEach(function (d) {
    var key = d.origen || 'Sin canal';
    channels[key] = (channels[key] || 0) + 1;
  });
  var channelTotal = deals.length || 1;
  var channelList = Object.keys(channels).map(function (k) {
    return { canal: k, deals: channels[k], pct: Math.round((channels[k] / channelTotal) * 1000) / 10 };
  }).sort(function (a, b) { return b.deals - a.deals; });

  var openOrders = orders.filter(function (o) {
    return o.estado !== 'Enviado' && o.estado !== 'Cancelado';
  });
  var materials = customOrderMaterials_(openOrders);

  return {
    kpis: {
      meta: Math.round(meta),
      achievedPct: Math.round((closedQ4 / meta) * 1000) / 10,
      closed: Math.round(closedQ4),
      projectionPct: Math.round(((closedQ4 + weighted) / meta) * 1000) / 10,
      projectionAmount: Math.round(closedQ4 + weighted),
      velocity: cycle,
      responseRate: responseRate,
      riskAccounts: accounts.filter(function (a) { return a.riesgo === 'alto'; }).length
    },
    sellers: sellers,
    coaching: coaching,
    zones: zoneList,
    channels: channelList,
    materials: materials
  };
}

/* ------------------------------------------------------------------ */
/* Equipo y perfiles                                                   */
/* ------------------------------------------------------------------ */

var TEAM_AREAS = { ventas: 'Ventas', bodega: 'Bodega', trafico: 'Tráfico', publicidad: 'Publicidad', direccion: 'Dirección' };

/** Deduce el área de trabajo a partir del rol del usuario. */
function areaOfRole_(rol) {
  var r = String(rol || '').toLowerCase();
  if (r.indexOf('administrador') >= 0 || r.indexOf('owner') >= 0 || r.indexOf('direc') >= 0 ||
      r.indexOf('gerente general') >= 0 || /\bvp\b/.test(r) || r.indexOf('presidencia') >= 0) return 'direccion';
  if (r.indexOf('bodega') >= 0 || r.indexOf('almac') >= 0 || r.indexOf('despacho') >= 0) return 'bodega';
  if (r.indexOf('tráfico') >= 0 || r.indexOf('trafico') >= 0 || r.indexOf('logíst') >= 0 ||
      r.indexOf('logist') >= 0 || r.indexOf('transporte') >= 0) return 'trafico';
  if (r.indexOf('public') >= 0 || r.indexOf('marketing') >= 0 || r.indexOf('comunic') >= 0 ||
      r.indexOf('marca') >= 0) return 'publicidad';
  return 'ventas';
}

/** Comercial asignado a cada cuenta (deal ganado más reciente, o su owner). */
function sellersByAccount_() {
  var latest = {};
  rows_('Deals').forEach(function (d) {
    if (String(d.estado) !== 'ganado' || !d.accountId) return;
    var when = String(d.cerrado_en || d.updated_at || '');
    if (!latest[d.accountId] || when > latest[d.accountId].when) {
      latest[d.accountId] = { when: when, owner: d.owner };
    }
  });
  var map = {};
  rows_('Accounts').forEach(function (a) { if (a.id && a.owner) map[a.id] = a.owner; });
  Object.keys(latest).forEach(function (accId) { map[accId] = latest[accId].owner; });
  return map;
}

function unitsFromItems_(items) {
  var total = 0;
  String(items || '').replace(/(\d+)\s*([^+;,]*)/g, function (all, n) {
    total += Number(n) || 0;
    return all;
  });
  return total;
}

function teamData() {
  guard_();
  var users = rows_('Users').filter(function (u) { return String(u.activo) !== 'false'; });
  var deals = rows_('Deals');
  var shipments = rows_('Shipments');
  var orders = rows_('CustomOrders');
  var qStart = startOfQuarter_(new Date());
  var won = deals.filter(function (d) { return d.estado === 'ganado'; });
  var open = deals.filter(function (d) { return d.estado === 'abierto'; });
  var sellerOf = sellersByAccount_();

  var members = users.map(function (u) {
    var area = areaOfRole_(u.rol);
    var m = {
      id: u.id,
      nombre: u.nombre,
      rol: u.rol,
      avatar: u.avatar || initials_(u.nombre),
      email: u.email || '',
      area: area,
      areaLabel: TEAM_AREAS[area],
      meta: num_(u.meta_q4)
    };

    if (area === 'ventas') {
      var achieved = won.reduce(function (s, d) {
        var when = d.cerrado_en ? new Date(d.cerrado_en).getTime() : 0;
        return s + (d.owner === u.nombre && when >= qStart ? num_(d.valor) : 0);
      }, 0);
      var mine = shipments.filter(function (s) { return sellerOf[s.accountId] === u.nombre; });
      var cities = {};
      mine.forEach(function (s) { cities[cityFromDestino_(s.destino)] = 1; });
      m.logrado = Math.round(achieved);
      m.pct = num_(u.meta_q4) ? Math.round((achieved / num_(u.meta_q4)) * 1000) / 10 : 0;
      m.pedidos = mine.length;
      m.ciudades = Object.keys(cities).length;
      m.abiertas = open.filter(function (d) { return d.owner === u.nombre; }).length;
    } else if (area === 'bodega') {
      var unidades = shipments.reduce(function (s, x) { return s + unitsFromItems_(x.items); }, 0);
      var activos = orders.filter(function (o) { return o.estado !== 'Enviado' && o.estado !== 'Cancelado'; });
      m.despachos = shipments.length;
      m.unidades = unidades;
      m.pedidos = activos.length;
      m.materiales = customOrderMaterials_(activos).length;
    } else if (area === 'trafico') {
      var enTransito = shipments.filter(function (s) { return /transito|tránsito/i.test(s.estado || ''); }).length;
      var retrasos = shipments.filter(function (s) { return /retraso/i.test(s.estado || ''); }).length;
      var entregados = shipments.filter(function (s) { return /entregado/i.test(s.estado || ''); }).length;
      var carriers = {};
      shipments.forEach(function (s) { if (s.transportista) carriers[s.transportista] = 1; });
      m.envios = shipments.length;
      m.transito = enTransito;
      m.entregados = entregados;
      m.retrasos = retrasos;
      m.carriers = Object.keys(carriers).length;
    } else if (area === 'direccion') {
      var totalQ = won.reduce(function (s, d) {
        var when = d.cerrado_en ? new Date(d.cerrado_en).getTime() : 0;
        return s + (when >= qStart ? num_(d.valor) : 0);
      }, 0);
      m.logrado = Math.round(totalQ);
      m.equipo = users.length;
      m.pedidos = shipments.length;
      m.abiertas = open.length;
    } else {
      var canales = {};
      deals.forEach(function (d) { if (d.origen) canales[d.origen] = 1; });
      var ganados = won.filter(function (d) { return d.origen; }).length;
      m.oportunidades = deals.length;
      m.canales = Object.keys(canales).length;
      m.ganados = ganados;
      m.conversion = deals.length ? Math.round((ganados / deals.length) * 1000) / 10 : 0;
    }
    return m;
  }).sort(function (a, b) {
    var order = { ventas: 0, bodega: 1, trafico: 2, publicidad: 3, direccion: 4 };
    if (order[a.area] !== order[b.area]) return order[a.area] - order[b.area];
    return (b.logrado || b.unidades || b.envios || b.oportunidades || 0) -
      (a.logrado || a.unidades || a.envios || a.oportunidades || 0);
  });

  var areas = ['ventas', 'bodega', 'trafico', 'publicidad', 'direccion'].map(function (key) {
    var list = members.filter(function (m) { return m.area === key; });
    return { key: key, label: TEAM_AREAS[key], total: list.length };
  }).filter(function (a) { return a.total > 0; });

  return { ok: true, areas: areas, members: members, total: members.length };
}

/** Perfil detallado de un miembro del equipo. */
function memberProfile(payload) {
  guard_();
  var id = String((payload && payload.id) || '');
  var user = findById_('Users', id);
  if (!user) throw new Error('Miembro del equipo no encontrado');

  var area = areaOfRole_(user.rol);
  var deals = rows_('Deals');
  var shipments = rows_('Shipments');
  var orders = rows_('CustomOrders');
  var activities = rows_('Activities');
  var automations = rows_('Automations');
  var catalogBy = orderCatalogBy_();
  var qStart = startOfQuarter_(new Date());
  var won = deals.filter(function (d) { return d.estado === 'ganado'; });
  var open = deals.filter(function (d) { return d.estado === 'abierto'; });
  var sellerOf = sellersByAccount_();

  var member = {
    id: user.id,
    nombre: user.nombre,
    rol: user.rol,
    avatar: user.avatar || initials_(user.nombre),
    email: user.email || '',
    area: area,
    areaLabel: TEAM_AREAS[area],
    meta: num_(user.meta_q4)
  };

  var kpis = [];
  var sections = [];
  var timeline = [];

  if (area === 'ventas') {
    var mine = shipments.filter(function (s) { return sellerOf[s.accountId] === user.nombre; });
    var achieved = won.reduce(function (s, d) {
      var when = d.cerrado_en ? new Date(d.cerrado_en).getTime() : 0;
      return s + (d.owner === user.nombre && when >= qStart ? num_(d.valor) : 0);
    }, 0);
    var totalMine = mine.reduce(function (s, x) { return s + num_(x.valor); }, 0);
    var cities = {};
    var prods = {};
    mine.forEach(function (s) {
      cities[cityFromDestino_(s.destino)] = (cities[cityFromDestino_(s.destino)] || 0) + num_(s.valor);
      parseShipmentItems_(s.items, catalogBy).forEach(function (p) {
        var key = p.nombre || 'Sin detalle';
        var row = prods[key] || (prods[key] = { nombre: key, unidades: 0, valor: 0 });
        row.unidades += num_(p.cantidad);
        row.valor += num_(p.precio) * num_(p.cantidad);
      });
    });
    kpis = [
      { k: 'Logrado Q4', v: Math.round(achieved), money: true, hint: num_(user.meta_q4) ? Math.round((achieved / num_(user.meta_q4)) * 1000) / 10 + '% de la meta' : 'Sin meta' },
      { k: 'Meta Q4', v: num_(user.meta_q4), money: true, hint: 'objetivo trimestral' },
      { k: 'Pedidos', v: mine.length, hint: Object.keys(cities).length + ' ciudades' },
      { k: 'Ticket promedio', v: mine.length ? Math.round(totalMine / mine.length) : 0, money: true, hint: 'por envío' }
    ];
    sections.push({
      title: 'Ventas por ciudad',
      rows: Object.keys(cities).map(function (c) { return { label: c, value: Math.round(cities[c]), money: true }; })
        .sort(function (a, b) { return b.value - a.value; }).slice(0, 6)
    });
    sections.push({
      title: 'Productos vendidos',
      rows: Object.keys(prods).map(function (p) {
        return { label: prods[p].nombre, extra: prods[p].unidades + ' uds', value: Math.round(prods[p].valor), money: true };
      }).sort(function (a, b) { return b.value - a.value; }).slice(0, 6)
    });
    sections.push({
      title: 'Oportunidades abiertas',
      rows: open.filter(function (d) { return d.owner === user.nombre; }).map(function (d) {
        return { label: d.cuenta, extra: d.etapa, value: num_(d.valor), money: true };
      }).sort(function (a, b) { return b.value - a.value; }).slice(0, 6)
    });
    mine.slice(0, 6).forEach(function (s) {
      timeline.push({ fecha: s.created_at, titulo: 'Envío ' + s.numero + ' · ' + s.cuenta, detalle: s.destino + ' · ' + (s.estado || '') });
    });
  } else if (area === 'bodega') {
    var unidades = shipments.reduce(function (s, x) { return s + unitsFromItems_(x.items); }, 0);
    var activos = orders.filter(function (o) { return o.estado !== 'Enviado' && o.estado !== 'Cancelado'; });
    var piezas = activos.reduce(function (s, o) { return s + Math.max(1, num_(o.cantidad) || 1); }, 0);
    var materiales = customOrderMaterials_(activos);
    kpis = [
      { k: 'Pedidos activos', v: activos.length, hint: 'en diseño o taller' },
      { k: 'Piezas por hacer', v: piezas, hint: 'según las peticiones' },
      { k: 'Materiales', v: materiales.length, hint: 'por comprar o preparar' },
      { k: 'Envíos preparados', v: shipments.length, hint: 'desde el hub' }
    ];
    sections.push({
      title: 'Pedidos por material',
      rows: materiales.slice(0, 6).map(function (m) {
        return { label: m.nombre, extra: m.pedidos + (m.pedidos === 1 ? ' pedido' : ' pedidos'), value: m.piezas };
      })
    });
    sections.push({
      title: 'Pedidos en producción',
      rows: activos.slice(0, 6).map(function (o) {
        return { label: o.producto, extra: (o.material || 'Sin material') + ' · ' + (o.estado || ''), value: num_(o.cantidad) };
      })
    });
    sections.push({
      title: 'Bodega',
      rows: [{ label: APP.warehouse || 'Hub Central', value: unidades, extra: 'unidades despachadas' }]
    });
    shipments.slice(0, 6).forEach(function (s) {
      timeline.push({ fecha: s.created_at, titulo: 'Despacho ' + s.numero, detalle: s.cuenta + ' · ' + s.items });
    });
  } else if (area === 'trafico') {
    var transito = shipments.filter(function (s) { return /transito|tránsito/i.test(s.estado || ''); });
    var retrasos = shipments.filter(function (s) { return /retraso/i.test(s.estado || ''); });
    var entregados = shipments.filter(function (s) { return /entregado/i.test(s.estado || ''); });
    kpis = [
      { k: 'Envíos gestionados', v: shipments.length, hint: 'guías activas' },
      { k: 'En tránsito', v: transito.length, hint: 'en camino' },
      { k: 'Entregados', v: entregados.length, hint: 'cerrados ok' },
      { k: 'Con retraso', v: retrasos.length, hint: 'requieren aviso' }
    ];
    var carriers = shipments.reduce(function (acc, s) {
      if (!s.transportista) return acc;
      var key = s.transportista;
      acc[key] = acc[key] || { n: 0, valor: 0 };
      acc[key].n++;
      acc[key].valor += num_(s.valor);
      return acc;
    }, {});
    sections.push({
      title: 'Por transportista',
      rows: Object.keys(carriers).map(function (c) {
        return { label: c, extra: carriers[c].n + ' envíos', value: Math.round(carriers[c].valor), money: true };
      }).sort(function (a, b) { return b.value - a.value; })
    });
    sections.push({
      title: 'Envíos con retraso',
      rows: retrasos.map(function (s) {
        return { label: s.numero + ' · ' + s.cuenta, extra: s.destino, value: num_(s.valor), money: true, warn: true };
      }).slice(0, 6)
    });
    shipments.slice(0, 8).forEach(function (s) {
      timeline.push({ fecha: s.eta || s.created_at, titulo: s.numero + ' · ' + (s.estado || 'En tránsito'), detalle: (s.transportista || '') + ' · ' + s.destino });
    });
  } else if (area === 'direccion') {
    var totalQ = won.reduce(function (s, d) {
      var when = d.cerrado_en ? new Date(d.cerrado_en).getTime() : 0;
      return s + (when >= qStart ? num_(d.valor) : 0);
    }, 0);
    var pipeline = open.reduce(function (s, d) { return s + num_(d.valor); }, 0);
    var users = rows_('Users').filter(function (u) { return String(u.activo) !== 'false'; });
    var byOwner = won.reduce(function (acc, d) {
      var when = d.cerrado_en ? new Date(d.cerrado_en).getTime() : 0;
      if (when < qStart) return acc;
      acc[d.owner] = (acc[d.owner] || 0) + num_(d.valor);
      return acc;
    }, {});
    var byArea = users.reduce(function (acc, u) {
      var a = areaOfRole_(u.rol);
      acc[a] = (acc[a] || 0) + 1;
      return acc;
    }, {});
    kpis = [
      { k: 'Ventas Q4', v: Math.round(totalQ), money: true, hint: 'cerrado del trimestre' },
      { k: 'Pipeline abierto', v: Math.round(pipeline), money: true, hint: open.length + ' oportunidades' },
      { k: 'Equipo', v: users.length, hint: 'personas activas' },
      { k: 'Pedidos enviados', v: shipments.length, hint: 'operación logística' }
    ];
    sections.push({
      title: 'Ventas por comercial',
      rows: Object.keys(byOwner).map(function (o) {
        return { label: o || 'Sin asignar', value: Math.round(byOwner[o]), money: true };
      }).sort(function (a, b) { return b.value - a.value; }).slice(0, 8)
    });
    sections.push({
      title: 'Equipo por área',
      rows: Object.keys(byArea).map(function (a) {
        return { label: TEAM_AREAS[a] || a, value: byArea[a], extra: 'personas' };
      }).sort(function (a, b) { return b.value - a.value; })
    });
    deals.slice(0, 8).forEach(function (d) {
      timeline.push({ fecha: d.updated_at || d.created_at, titulo: d.cuenta + ' · ' + (d.etapa || d.estado), detalle: (d.owner || 'sin owner') + ' · $' + num_(d.valor).toLocaleString('en-US') });
    });
  } else {
    var porCanal = deals.reduce(function (acc, d) {
      var key = d.origen || 'Sin canal';
      acc[key] = acc[key] || { n: 0, valor: 0 };
      acc[key].n++;
      acc[key].valor += num_(d.valor);
      return acc;
    }, {});
    var ganados = won.filter(function (d) { return d.origen; }).length;
    kpis = [
      { k: 'Oportunidades', v: deals.length, hint: 'originadas o atribuidas' },
      { k: 'Canales activos', v: Object.keys(porCanal).length, hint: 'orígenes distintos' },
      { k: 'Ganadas', v: ganados, hint: 'con canal registrado' },
      { k: 'Conversión', v: deals.length ? Math.round((ganados / deals.length) * 1000) / 10 : 0, pct: true, hint: 'sobre el total' }
    ];
    sections.push({
      title: 'Oportunidades por canal',
      rows: Object.keys(porCanal).map(function (c) {
        return { label: c, extra: porCanal[c].n + ' deals', value: Math.round(porCanal[c].valor), money: true };
      }).sort(function (a, b) { return b.value - a.value; })
    });
    sections.push({
      title: 'Automatizaciones de captación',
      rows: automations.map(function (a) {
        return { label: a.nombre, extra: String(a.activa) === 'true' ? 'activa' : 'pausada', value: num_(a.ejecuciones), extra2: a.metrica };
      }).slice(0, 6)
    });
    deals.slice(0, 8).forEach(function (d) {
      timeline.push({ fecha: d.updated_at || d.created_at, titulo: d.cuenta + ' · ' + d.etapa, detalle: (d.origen || 'Sin canal') + ' · ' + d.estado });
    });
  }

  var own = activities.filter(function (a) { return a.actor === user.nombre; })
    .sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); })
    .slice(0, 8)
    .map(function (a) { return { fecha: a.fecha, titulo: a.titulo, detalle: a.detalle }; });
  if (own.length) timeline = own;

  return {
    ok: true,
    member: member,
    kpis: kpis,
    sections: sections.filter(function (s) { return s.rows && s.rows.length; }),
    timeline: timeline.slice(0, 8)
  };
}

/* ------------------------------------------------------------------ */
/* Ventas por ciudad (mapa)                                            */
/* ------------------------------------------------------------------ */
function citySales() {
  guard_();

  var catalogBy = orderCatalogBy_();

  var accountOwner = {};
  rows_('Accounts').forEach(function (a) {
    if (a.id && a.owner) accountOwner[a.id] = a.owner;
  });

  var sellerOf = sellersByAccount_();

  var byState = {};
  var eventsByShipment = {};
  rows_('ShipmentEvents').forEach(function (e) {
    if (!e.shipmentId) return;
    var list = eventsByShipment[e.shipmentId] || (eventsByShipment[e.shipmentId] = []);
    list.push({ fecha: e.fecha, titulo: e.titulo, detalle: e.detalle });
  });
  Object.keys(eventsByShipment).forEach(function (id) {
    eventsByShipment[id].sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
  });

  rows_('Shipments').forEach(function (s) {
    var code = String(s.estado_geo || '').toUpperCase();
    if (!code) return;
    var city = cityFromDestino_(s.destino);
    var value = num_(s.valor);
    var comercial = sellerOf[s.accountId] || accountOwner[s.accountId] || 'Sin asignar';

    var bucket = byState[code] || (byState[code] = { total: 0, pedidos: 0, ciudades: {}, vendedores: {} });
    bucket.total += value;
    bucket.pedidos++;
    addSeller_(bucket.vendedores, comercial, value);

    var c = bucket.ciudades[city] || (bucket.ciudades[city] = { ciudad: city, valor: 0, pedidos: 0, vendedores: {}, envios: [] });
    c.valor += value;
    c.pedidos++;
    addSeller_(c.vendedores, comercial, value);
    c.envios.push({
      id: s.id,
      numero: s.numero,
      cliente: s.cuenta,
      comercial: comercial,
      transportista: s.transportista,
      servicio: s.servicio,
      guia: s.guia,
      estado: s.estado,
      fecha: s.created_at,
      eta: s.eta,
      valor: value,
      peso: s.peso,
      destino: s.destino,
      productos: parseShipmentItems_(s.items, catalogBy),
      eventos: eventsByShipment[s.id] || []
    });
  });

  var out = {};
  Object.keys(byState).forEach(function (code) {
    var bucket = byState[code];
    out[code] = {
      total: Math.round(bucket.total),
      pedidos: bucket.pedidos,
      vendedores: sellerList_(bucket.vendedores),
      ciudades: Object.keys(bucket.ciudades).map(function (key) {
        var c = bucket.ciudades[key];
        c.envios.sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
        return {
          ciudad: c.ciudad,
          valor: Math.round(c.valor),
          pedidos: c.pedidos,
          pct: bucket.total ? Math.round((c.valor / bucket.total) * 1000) / 10 : 0,
          vendedores: sellerList_(c.vendedores),
          envios: c.envios
        };
      }).sort(function (a, b) { return b.valor - a.valor; })
    };
  });
  return out;
}

/** Texto normalizado para cruzar nombres (sin acentos ni signos). */
function slug_(text) {
  return String(text === undefined || text === null ? '' : text)
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function addSeller_(map, name, value) {
  var key = name || 'Sin asignar';
  var entry = map[key] || (map[key] = { nombre: key, valor: 0, pedidos: 0 });
  entry.valor += value;
  entry.pedidos++;
}

function sellerList_(map) {
  return Object.keys(map).map(function (k) {
    var s = map[k];
    return { nombre: s.nombre, valor: Math.round(s.valor), pedidos: s.pedidos };
  }).sort(function (a, b) { return b.valor - a.valor; });
}

/**
 * Índice de pedidos por nombre de producto. Sirve para cruzar el texto de los
 * envíos ("15 Funda vaquera") con el pedido del que salió.
 */
function orderCatalogBy_() {
  var map = {};
  rows_('CustomOrders').forEach(function (o) {
    var key = slug_(o.producto);
    if (!key || map[key]) return;
    map[key] = {
      sku: o.id,
      nombre: o.producto,
      categoria: o.material || '',
      precio: num_(o.precio),
      precio_max: num_(o.precio),
      variantes: '',
      imagen: o.imagen || ''
    };
  });
  return map;
}

/** "15 Funda vaquera" -> [{ nombre: 'Funda vaquera', cantidad: 15, ... }] */
function parseShipmentItems_(items, catalogBy) {
  var text = String(items || '').trim();
  if (!text) return [];
  return text.split(/\s*\+\s*|\s*;\s*|\s*,\s*/).filter(Boolean).map(function (chunk) {
    var match = chunk.match(/^(\d+)\s*(.*)$/);
    var cantidad = match ? Number(match[1]) : 1;
    var nombre = String(match ? match[2] : chunk).trim();
    var product = catalogBy[slug_(nombre)] || null;
    return {
      nombre: nombre,
      cantidad: cantidad,
      sku: product ? product.sku : '',
      categoria: product ? product.categoria : '',
      subcategoria: product ? product.subcategoria : '',
      precio: product ? num_(product.precio) : 0,
      precio_max: product ? num_(product.precio_max) : 0,
      variantes: product ? String(product.variantes || '') : '',
      imagen: product ? String(product.imagen || '') : '',
      descripcion: product ? String(product.descripcion || '') : ''
    };
  });
}

function cityFromDestino_(destino) {
  var city = String(destino || '').split(',')[0].trim();
  if (!city) return 'Sin ciudad';
  return city.replace(/\s+/g, ' ');
}

function saveUserQuotas(payload) {
  guard_();
  return withLock_(function () {
    var quotas = (payload && payload.quotas) || [];
    quotas.forEach(function (q) {
      if (q.id) update_('Users', q.id, { meta_q4: num_(q.meta) });
    });
    var total = rows_('Users').reduce(function (s, u) { return s + num_(u.meta_q4); }, 0);
    setSetting('meta_q4', String(total));
    return { ok: true, meta: total };
  });
}

/* ------------------------------------------------------------------ */
/* Cotizaciones                                                        */
/* ------------------------------------------------------------------ */

function quoteDetail_(id) {
  var quote = findById_('Quotes', id);
  if (!quote) throw new Error('Cotización no encontrada');
  var items = rows_('QuoteItems').filter(function (i) { return i.quoteId === id; });
  var discount = num_(quote.descuento);
  var subtotal = num_(quote.subtotal);
  var discountAmount = subtotal * discount / 100;
  var shipping = num_(quote.envio);
  var total = subtotal - discountAmount + shipping;
  if (round2_(total) !== round2_(num_(quote.total))) {
    update_('Quotes', id, { total: round2_(total) });
  }
  var account = quote.accountId ? findById_('Accounts', quote.accountId) : null;
  return {
    id: quote.id,
    numero: quote.numero,
    cuenta: quote.cuenta,
    accountId: quote.accountId,
    estado: quote.estado,
    descuento: discount,
    subtotal: Math.round(subtotal),
    descuentoImporte: Math.round(discountAmount),
    envio: Math.round(shipping),
    total: Math.round(total),
    moneda: quote.moneda || 'USD',
    validez: quote.validez,
    firmante: quote.firmante,
    // Coste estándar del 25.8% sobre lista; sustituir si se carga el costo real.
    margen: Math.round((100 - 25.8 - discount) * 10) / 10,
    items: items.map(function (i) {
      return {
        id: i.id, concepto: i.concepto, detalle: i.detalle,
        cantidad: num_(i.cantidad), unidad: i.unidad,
        precio: num_(i.precio_unitario), subtotal: num_(i.subtotal)
      };
    }),
    account: account ? {
      nombre: account.nombre, ciudad: account.ciudad, estado: account.estado, zip: account.zip
    } : null
  };
}

function quotesData() {
  guard_();
  var quotes = rows_('Quotes');
  var list = quotes.map(function (q) {
    return {
      id: q.id, numero: q.numero, cuenta: q.cuenta, accountId: q.accountId,
      estado: q.estado, total: num_(q.total), validez: q.validez
    };
  });
  return {
    quotes: list,
    selected: list.length ? quoteDetail_(list[0].id) : null,
    shippingOptions: [
      { id: 'ground', nombre: 'USPS Ground', precio: 180, detalle: '3-5 días' },
      { id: 'priority', nombre: 'USPS Priority', precio: 420, detalle: '1-2 días' },
      { id: 'express', nombre: 'Express', precio: 890, detalle: '24 h' }
    ]
  };
}

function quoteDetail(id) { guard_(); return quoteDetail_(id); }

function saveQuote(payload) {
  guard_();
  return withLock_(function () {
    var row = findById_('Quotes', payload.id);
    if (!row) throw new Error('Cotización no encontrada');
    var descuento = payload.descuento === undefined ? num_(row.descuento) : num_(payload.descuento);
    var envio = payload.envio === undefined ? num_(row.envio) : num_(payload.envio);
    var total = num_(row.subtotal) * (1 - descuento / 100) + envio;
    update_('Quotes', payload.id, {
      descuento: descuento,
      envio: envio,
      total: round2_(total)
    });
    return quoteDetail_(payload.id);
  });
}

function sendQuote(payload) {
  guard_();
  return withLock_(function () {
    var row = findById_('Quotes', payload.id);
    if (!row) throw new Error('Cotización no encontrada');
    update_('Quotes', payload.id, { estado: 'enviada_firma' });
    append_('Activities', {
      id: nextId_('Activities', 'ACT'),
      dealId: '', accountId: row.accountId, cuenta: row.cuenta,
      tipo: 'hito', titulo: 'Propuesta enviada a firma · ' + row.numero,
      detalle: 'Firmante: ' + row.firmante + '. Total: ' + row.total + ' ' + (row.moneda || 'USD') + '.',
      actor: (resolveUser_(currentUserEmail()) || {}).nombre || 'Sistema',
      canal: 'Firma electrónica', estado: 'pendiente', fecha: nowIso_()
    });
    return { ok: true, estado: 'enviada_firma' };
  });
}

/* ------------------------------------------------------------------ */
/* Inventario y despachos                                              */
/* ------------------------------------------------------------------ */

function inventoryData() {
  guard_();
  var accountById = {};
  rows_('Accounts').forEach(function (a) { if (a.id) accountById[a.id] = a; });
  var contactByAccount = {};
  rows_('Contacts').forEach(function (c) {
    if (c.accountId && !contactByAccount[c.accountId]) contactByAccount[c.accountId] = c;
  });
  var shipments = rows_('Shipments').map(function (s) {
    var account = accountById[s.accountId] || null;
    var contact = contactByAccount[s.accountId] || null;
    return {
      id: s.id, numero: s.numero, cuenta: s.cuenta, accountId: s.accountId,
      contacto: s.contacto || (contact ? contact.nombre : ''),
      direccion: s.direccion || (account ? (account.direccion || '') : ''),
      transportista: s.transportista, servicio: s.servicio, guia: s.guia,
      estado: s.estado, items: s.items, peso: s.peso, destino: s.destino,
      estado_geo: s.estado_geo, eta: s.eta, valor: num_(s.valor), created_at: s.created_at
    };
  }).sort(function (a, b) {
    var order = { 'En tránsito': 0, 'Retraso 24h': 1, 'Entregado': 2 };
    var diff = (order[a.estado] === undefined ? 9 : order[a.estado]) - (order[b.estado] === undefined ? 9 : order[b.estado]);
    return diff !== 0 ? diff : new Date(b.created_at) - new Date(a.created_at);
  });
  var custom = inventoryCustomOrders_();
  return {
    shipments: shipments,
    customOrders: custom.orders,
    customSummary: custom.summary,
    customStates: custom.states,
    customPriorities: custom.priorities,
    customMaterials: custom.materials,
    suggestedMaterials: CUSTOM_ORDER_MATERIALS,
    warehouse: APP.warehouse,
    summary: {
      transitShipments: shipments.filter(function (s) { return s.estado !== 'Entregado'; }).length,
      onTime: 98.2
    }
  };
}

/** URL pública de rastreo según el transportista. */
function trackingUrl_(carrier, guia) {
  var code = String(guia || '').replace(/[^A-Za-z0-9]/g, '');
  if (!code) return '';
  var c = String(carrier || '').toUpperCase();
  if (c.indexOf('USPS') >= 0) return 'https://tools.usps.com/go/TrackConfirmAction?tLabels=' + encodeURIComponent(code);
  if (c.indexOf('FEDEX') >= 0) return 'https://www.fedex.com/fedextrack/?trknbr=' + encodeURIComponent(code);
  if (c.indexOf('UPS') >= 0) return 'https://www.ups.com/track?tracknum=' + encodeURIComponent(code);
  if (c.indexOf('DHL') >= 0) return 'https://www.dhl.com/us-en/home/tracking.html?tracking-id=' + encodeURIComponent(code);
  return '';
}

/** Datos del remitente que se imprimen en la guía. */
function shipFrom_() {
  return {
    nombre: getSetting('ship_from_name') || 'Luxe Grip and Cattle Brand',
    linea1: getSetting('ship_from_line1') || '1234 Sendero Drive',
    ciudad: getSetting('ship_from_city') || 'Austin, TX 78701',
    telefono: getSetting('ship_from_phone') || '+1 512 555 0100',
    email: getSetting('ship_from_email') || 'envios@luxegrip.com'
  };
}

function shipmentData(id) {
  guard_();
  var s = findById_('Shipments', id);
  if (!s) throw new Error('Envío no encontrado');
  var events = rows_('ShipmentEvents').filter(function (e) { return e.shipmentId === id; })
    .sort(function (a, b) { return new Date(a.fecha) - new Date(b.fecha); });
  var account = s.accountId ? findById_('Accounts', s.accountId) : null;
  var contact = rows_('Contacts').filter(function (c) { return c.accountId === s.accountId; })[0] || null;
  var destinatario = String(s.contacto || '').trim() || (contact ? contact.nombre : '');
  var calle = String(s.direccion || '').trim() || (account ? (account.direccion || '') : '');
  var carrier = String(s.transportista || '');
  var trackingUrl = trackingUrl_(carrier, s.guia);
  var trackingCode = String(s.guia || '').replace(/[^A-Za-z0-9]/g, '');
  return {
    shipment: {
      id: s.id, numero: s.numero, cuenta: s.cuenta, contacto: destinatario, transportista: s.transportista,
      servicio: s.servicio, guia: s.guia, estado: s.estado, items: s.items,
      peso: s.peso, destino: s.destino, direccion: calle, estado_geo: s.estado_geo, eta: s.eta,
      valor: num_(s.valor), created_at: s.created_at
    },
    guide: {
      numero: s.numero,
      guia: s.guia,
      codigo: trackingCode,
      transportista: carrier,
      servicio: s.servicio,
      estado: s.estado,
      peso: s.peso,
      items: s.items,
      valor: num_(s.valor),
      eta: s.eta,
      creado: s.created_at,
      destino: {
        cuenta: s.cuenta,
        contacto: destinatario,
        telefono: contact ? contact.telefono : '',
        linea1: calle,
        ciudad: s.destino || (account ? [account.ciudad, account.estado].filter(Boolean).join(', ') + ' ' + (account.zip || '') : ''),
        pais: 'Estados Unidos'
      },
      origen: shipFrom_(),
      trackingUrl: trackingUrl
    },
    events: events.map(function (e) {
      return { titulo: e.titulo, detalle: e.detalle, fecha: e.fecha };
    }),
    trackingUrl: trackingUrl
  };
}

/** Número de guía con el formato de cada transportista. */
function newGuideNumber_(carrier) {
  var c = String(carrier || '').toUpperCase();
  function digits(n) {
    var out = '';
    for (var i = 0; i < n; i++) out += Math.floor(Math.random() * 10);
    return out;
  }
  function groups(text, size) {
    return String(text).replace(new RegExp('(.{' + size + '})(?=.)', 'g'), '$1 ').trim();
  }
  if (c.indexOf('UPS') >= 0) {
    // Formato de etiqueta UPS: 1Z XXX XXX XX XXXX XXXX
    var letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var shipper = '';
    for (var i = 0; i < 6; i++) shipper += letters.charAt(Math.floor(Math.random() * 26));
    return '1Z ' + shipper.slice(0, 3) + ' ' + shipper.slice(3) + ' ' + digits(2) + ' ' +
      digits(4) + ' ' + digits(4);
  }
  if (c.indexOf('FEDEX') >= 0) return groups(digits(12), 4);
  if (c.indexOf('DHL') >= 0) return 'JD' + digits(14);
  return groups('9400' + digits(16), 4);
}

/**
 * Normaliza la lista de pedidos personalizados de una orden: [{sku, cantidad}]
 * con el formato CUSTOM:<id>. El inventario es sobre pedido, así que solo se
 * despachan pedidos en estado Listo; al crear la guía pasan a Enviado.
 */
function parseOrderItems_(payload, customOrders) {
  var raw = payload && payload.items;
  var list = [];
  if (raw) {
    if (typeof raw === 'string') {
      try { list = JSON.parse(raw) || []; } catch (err) { list = []; }
    } else if (raw.length) {
      list = raw;
    }
  }
  var byCustom = {};
  (customOrders || []).forEach(function (co) { byCustom[String(co.id)] = co; });

  var merged = {};
  var order = [];
  list.forEach(function (row) {
    var sku = String((row && row.sku) || '').trim();
    var cantidad = num_(row && row.cantidad);
    if (!sku || cantidad <= 0) return;
    if (!merged[sku]) { merged[sku] = { sku: sku, cantidad: 0 }; order.push(sku); }
    merged[sku].cantidad += cantidad;
  });

  var items = order.map(function (sku) {
    var cantidad = merged[sku].cantidad;
    var customId = sku.indexOf('CUSTOM:') === 0 ? sku.slice(7) : '';
    if (!customId) throw new Error('Selecciona un pedido personalizado del inventario');
    var co = byCustom[customId];
    if (!co) throw new Error('Pedido personalizado no encontrado: ' + customId);
    if (co.estado === 'Enviado') throw new Error('El pedido ' + co.numero + ' ya fue enviado');
    if (co.estado !== 'Listo') throw new Error('El pedido ' + co.numero + ' aún no está listo para enviar');
    var piezas = num_(co.cantidad) || 0;
    if (cantidad > piezas) {
      throw new Error('El pedido ' + co.numero + ' tiene ' + piezas + ' piezas');
    }
    return {
      sku: sku,
      nombre: co.producto,
      material: co.material || '',
      cantidad: cantidad,
      precio: num_(co.precio),
      bodega: APP.warehouse,
      customOrder: co
    };
  });
  if (!items.length) throw new Error('Agrega al menos un pedido a la orden');
  return items;
}

function createShipment(payload) {
  guard_();
  return withLock_(function () {
    var account = findById_('Accounts', payload.accountId);
    if (!account) throw new Error('Selecciona el cliente');

    var customOrders = rows_('CustomOrders');
    var items = parseOrderItems_(payload, customOrders);

    var cliente = String(payload.cliente || account.nombre).trim() || account.nombre;
    var contacto = String(payload.contacto || '').trim();
    var direccion = String(payload.direccion || account.direccion || '').trim();
    var ciudad = String(payload.ciudad || account.ciudad || '').trim();
    var estadoGeo = String(payload.estadoGeo || account.estado || '').trim().toUpperCase();
    var zip = String(payload.zip || account.zip || '').trim();
    if (!direccion) throw new Error('Escribe la dirección de entrega');
    if (!ciudad) throw new Error('Escribe la ciudad de entrega');
    if (!estadoGeo) throw new Error('Selecciona el estado de entrega');
    if (!zip) throw new Error('Escribe el ZIP de entrega');

    var peso = String(payload.peso || '').trim();
    var pesoNum = parseFloat(String(peso).replace(',', '.'));
    if (!(pesoNum > 0)) throw new Error('Escribe el peso del paquete en kg');
    var pesoTexto = (Math.round(pesoNum * 100) / 100) + ' kg';
    var medidas = String(payload.medidas || '').trim();
    if (medidas) pesoTexto += ' · ' + medidas;

    var carrier = payload.transportista || 'USPS';
    var service = payload.servicio || 'Priority Mail';
    var guia = newGuideNumber_(carrier);
    var today = new Date();
    var eta = new Date(today.getTime());
    eta.setDate(eta.getDate() + (carrier === 'USPS' ? 2 : 1));
    eta.setHours(16, 30, 0, 0);

    var itemsTexto = items.map(function (it) { return it.cantidad + ' ' + it.nombre; }).join(' + ');
    var unidades = items.reduce(function (sum, it) { return sum + it.cantidad; }, 0);
    var valor = items.reduce(function (sum, it) { return sum + it.precio * it.cantidad; }, 0);

    var shipment = {
      id: nextId_('Shipments', 'SHP'),
      numero: '',
      accountId: account.id,
      cuenta: cliente,
      contacto: contacto,
      direccion: direccion,
      transportista: carrier,
      servicio: service,
      guia: guia,
      estado: 'En tránsito',
      items: itemsTexto,
      peso: pesoTexto,
      destino: ciudad + ', ' + estadoGeo + ' ' + zip,
      estado_geo: estadoGeo,
      eta: eta.toISOString(),
      valor: valor,
      created_at: nowIso_()
    };
    shipment.numero = '#' + shipment.id;
    append_('Shipments', shipment);
    append_('ShipmentEvents', {
      id: nextId_('ShipmentEvents', 'SHV'),
      shipmentId: shipment.id,
      fecha: nowIso_(),
      titulo: 'Etiqueta creada · ' + (APP.warehouse || 'Hub Central'),
      detalle: 'Guía ' + guia + ' por ' + unidades + ' unidades (' + items.length +
        (items.length === 1 ? ' producto' : ' productos') + ').'
    });

    items.forEach(function (it) {
      update_('CustomOrders', it.customOrder.id, { estado: 'Enviado', updated_at: nowIso_() });
      var updated = findById_('CustomOrders', it.customOrder.id);
      if (updated) {
        logCustomOrderActivity_(
          customOrderView_(updated),
          'Pedido ' + updated.numero + ' · Enviado',
          'Guía ' + guia + ' · ' + carrier + ' ' + service
        );
      }
    });

    return { ok: true, shipment: shipment, unidades: unidades };
  });
}

/* ------------------------------------------------------------------ */
/* Integraciones                                                       */
/* ------------------------------------------------------------------ */

function integrationsData() {
  guard_();
  var settings = getSettingsMap();
  return {
    integrations: rows_('Integrations').map(function (i) {
      return {
        id: i.id, nombre: i.nombre, tipo: i.tipo,
        activo: String(i.activo) === 'true',
        salud: i.salud, ultima_sync: i.ultima_sync,
        eventos: num_(i.eventos_7d), detalle: i.detalle,
        configurado: i.tipo === 'meta' ? !!settings.meta_app_id
          : i.tipo === 'usps' ? !!settings.usps_api_key
          : i.tipo === 'gmail' || i.tipo === 'sheets' ? true : false
      };
    }),
    events: rows_('IntegrationEvents').map(function (e) {
      return {
        id: e.id, integracion: e.integracion, evento: e.evento,
        accion: e.accion, ejecuciones: num_(e.ejecuciones), salud: e.salud
      };
    }),
    flows: rows_('IntegrationEvents').map(function (e) { return e.integracion; })
      .filter(function (v, i, arr) { return arr.indexOf(v) === i; })
  };
}

function toggleIntegration(payload) {
  guard_();
  return withLock_(function () {
    var row = findById_('Integrations', payload.id);
    if (!row) throw new Error('Integración no encontrada');
    var next = String(row.activo) === 'true' ? 'false' : 'true';
    update_('Integrations', payload.id, {
      activo: next,
      salud: next === 'true' ? '100% OK' : '—',
      ultima_sync: next === 'true' ? nowIso_() : row.ultima_sync
    });
    return { ok: true, activo: next === 'true' };
  });
}

/**
 * Simula la recepción de webhooks. No hace llamadas externas todavía:
 * deja registrado el resultado y actualiza la salud de cada integración.
 */
function runWebhookTest() {
  guard_();
  return withLock_(function () {
    var integrations = rows_('Integrations').filter(function (i) { return String(i.activo) === 'true'; });
    var results = [];
    integrations.forEach(function (i) {
      var ok = true;
      var message = 'Evento recibido';
      if (i.tipo === 'usps') {
        var zip = String(getSetting('default_zip') || '');
        ok = /^\d{5}$/.test(zip);
        message = ok ? 'ZIP+4 validado (' + zip + ')' : 'ZIP inválido en Ajustes';
      } else if (i.tipo === 'meta') {
        message = 'Lead de prueba aceptado (WhatsApp / Lead Ads)';
      } else if (i.tipo === 'gmail') {
        message = 'Etiqueta "' + getSetting('inbox_label') + '" disponible';
      } else if (i.tipo === 'sheets') {
        message = 'Hoja de datos accesible';
      }
      update_('Integrations', i.id, {
        ultima_sync: nowIso_(),
        salud: ok ? '100% OK' : 'Revisar',
        eventos_7d: num_(i.eventos_7d) + (ok ? 1 : 0)
      });
      results.push({ nombre: i.nombre, ok: ok, message: message });
    });
    return { ok: true, results: results };
  });
}

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */

function settingsData() {
  guard_();
  var settings = getSettingsMap();
  var ss = db_();
  return {
    settings: publicSettings_(settings),
    quota: quotaStatus(),
    triggers: triggersStatus_(),
    faviconUrl: cachedFaviconUrl_(),
    spreadsheetUrl: ss.getUrl(),
    spreadsheetId: ss.getId(),
    version: APP.version
  };
}

function saveSettings(payload) {
  guard_();
  return withLock_(function () {
    var map = payload || {};
    if (map.allowed_emails !== undefined) {
      var list = String(map.allowed_emails).split(/[,;\s]+/)
        .map(function (s) { return s.trim().toLowerCase(); })
        .filter(function (s) { return s && /.+@.+\..+/.test(s); });
      setSetting('allowed_emails', list.join(','));
    }
    if (map.dry_run !== undefined) setSetting('dry_run', map.dry_run ? 'true' : 'false');
    if (map.daily_cap !== undefined) {
      var cap = Math.max(1, Math.min(APP.dailyRecipientLimit, num_(map.daily_cap)));
      setSetting('daily_cap', String(cap));
    }
    if (map.batch_size !== undefined) {
      var batch = Math.max(1, Math.min(APP.batchSize, num_(map.batch_size)));
      setSetting('batch_size', String(batch));
    }
    if (map.inbox_label !== undefined) setSetting('inbox_label', String(map.inbox_label).trim());
    if (map.sender_name !== undefined) setSetting('sender_name', String(map.sender_name).trim());
    if (map.brand_name !== undefined) setSetting('brand_name', String(map.brand_name).trim());
    if (map.brand_monogram !== undefined) setSetting('brand_monogram', String(map.brand_monogram).trim().slice(0, 3).toUpperCase());
    if (map.brand_tagline !== undefined) setSetting('brand_tagline', String(map.brand_tagline).trim());
    if (map.meta_q4 !== undefined) setSetting('meta_q4', String(num_(map.meta_q4)));
    if (map.default_zip !== undefined) setSetting('default_zip', String(map.default_zip).trim());
    if (map.usps_api_key !== undefined) setSetting('usps_api_key', String(map.usps_api_key).trim());
    if (map.meta_app_id !== undefined) setSetting('meta_app_id', String(map.meta_app_id).trim());
    if (map.meta_verify_token !== undefined) setSetting('meta_verify_token', String(map.meta_verify_token).trim());
    ['meta_app_secret', 'meta_page_id', 'meta_page_token', 'ig_account_id', 'ig_token', 'wa_phone_id', 'wa_token']
      .forEach(function (key) {
        if (map[key] !== undefined) setSetting(key, String(map[key]).trim());
      });
    if (map.ship_from_name !== undefined) setSetting('ship_from_name', String(map.ship_from_name).trim());
    if (map.ship_from_line1 !== undefined) setSetting('ship_from_line1', String(map.ship_from_line1).trim());
    if (map.ship_from_city !== undefined) setSetting('ship_from_city', String(map.ship_from_city).trim());
    if (map.ship_from_phone !== undefined) setSetting('ship_from_phone', String(map.ship_from_phone).trim());
    if (map.ship_from_email !== undefined) setSetting('ship_from_email', String(map.ship_from_email).trim());
    return { ok: true, settings: publicSettings_(getSettingsMap()) };
  });
}

function resetDemo() {
  guard_();
  return withLock_(function () {
    seedDemoData_();
    return { ok: true };
  });
}

function clearData() {
  guard_();
  return withLock_(function () {
    ['Accounts', 'Contacts', 'Deals', 'Activities', 'Emails', 'Automations',
      'Quotes', 'QuoteItems', 'CustomOrders', 'Shipments', 'ShipmentEvents',
      'IntegrationEvents', 'SyncedMessages', 'Conversations', 'ChatMessages'].forEach(clearSheet_);
    setSetting('initialized', 'true');
    return { ok: true };
  });
}

function installTriggers() {
  guard_();
  return installTriggers_();
}

function removeTriggers() {
  guard_();
  deleteTriggers_();
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Búsqueda global                                                     */
/* ------------------------------------------------------------------ */

function globalSearch(query) {
  guard_();
  var q = String(query || '').trim().toLowerCase();
  if (q.length < 2) return { accounts: [], deals: [], contacts: [], quotes: [] };
  function has(value) { return String(value || '').toLowerCase().indexOf(q) !== -1; }
  return {
    accounts: rows_('Accounts').filter(function (a) {
      return has(a.nombre) || has(a.dominio) || has(a.ciudad);
    }).slice(0, 6).map(function (a) {
      return { id: a.id, nombre: a.nombre, meta: a.industria + ' · ' + a.ciudad + ', ' + a.estado };
    }),
    deals: rows_('Deals').filter(function (d) {
      return has(d.cuenta) || has(d.contacto) || has(d.id);
    }).slice(0, 6).map(function (d) {
      return {
        id: d.id, nombre: d.cuenta,
        meta: (stageById(d.etapa) || {}).name + ' · $' + num_(d.valor).toLocaleString('en-US')
      };
    }),
    contacts: rows_('Contacts').filter(function (c) {
      return has(c.nombre) || has(c.email) || has(c.cuenta);
    }).slice(0, 6).map(function (c) {
      return { id: c.accountId, nombre: c.nombre, meta: c.cargo + ' · ' + c.cuenta };
    }),
    quotes: rows_('Quotes').filter(function (qt) {
      return has(qt.numero) || has(qt.cuenta);
    }).slice(0, 6).map(function (qt) {
      return { id: qt.accountId, nombre: qt.numero, meta: qt.cuenta + ' · $' + num_(qt.total).toLocaleString('en-US') };
    })
  };
}
