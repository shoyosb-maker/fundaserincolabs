/**
 * Pedidos personalizados (inventario sobre pedido).
 * El inventario se arma con las peticiones que llegan: cada pedido guarda su
 * boceto o imagen y el material con el que se va a fabricar, y queda agendado
 * en producción hasta que se marca listo y enviado.
 */

/** Normaliza una fecha de compromiso a ISO (el input date llega como YYYY-MM-DD). */
function customOrderDate_(value) {
  var raw = String(value || '').trim();
  if (!raw) return '';
  var m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    return d.toISOString();
  }
  var parsed = new Date(raw);
  return isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

/** Carpeta de Drive donde viven los bocetos de los pedidos. */
function customOrderFolder_() {
  var props = PropertiesService.getScriptProperties();
  var cached = props.getProperty('CUSTOM_ORDERS_FOLDER_ID');
  if (cached) {
    try { return DriveApp.getFolderById(cached); } catch (err) {}
  }
  var name = 'Luxe Grip CRM · Pedidos personalizados';
  var found = DriveApp.getFoldersByName(name);
  var folder = found.hasNext() ? found.next() : DriveApp.createFolder(name);
  props.setProperty('CUSTOM_ORDERS_FOLDER_ID', folder.getId());
  return folder;
}

/**
 * Guarda una imagen (data URL del navegador) en Drive y devuelve su URL pública.
 * El navegador ya la comprime, así que solo validamos el tamaño máximo.
 */
function saveCustomOrderImage_(dataUrl, numero) {
  var raw = String(dataUrl || '').trim();
  var match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (!match) throw new Error('La imagen no tiene un formato válido');
  var mime = match[1].toLowerCase();
  if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].indexOf(mime) < 0) {
    throw new Error('Formato no soportado. Usa JPG, PNG, WEBP o GIF.');
  }
  var bytes = Utilities.base64Decode(match[2].replace(/\s+/g, ''));
  if (bytes.length > 6 * 1024 * 1024) throw new Error('La imagen supera 6 MB. Usa una más ligera.');

  var ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg';
  var base = String(numero || 'pedido').replace(/[^A-Za-z0-9-]/g, '') || 'pedido';
  var blob = Utilities.newBlob(bytes, mime, 'boceto-' + base + '-' + Date.now() + '.' + ext);
  var file = customOrderFolder_().createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    // Si el dominio bloquea compartir por enlace, la URL puede requerir sesión.
  }
  return 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w1000';
}

/** Envía a la papelera el archivo de una imagen de pedido (si se puede). */
function trashCustomOrderImage_(url) {
  var m = String(url || '').match(/\/d\/([^=/]+)/);
  if (!m) return;
  try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (err) {}
}

function customOrderProgress_(estado) {
  return CUSTOM_ORDER_PROGRESS[estado] === undefined ? 10 : CUSTOM_ORDER_PROGRESS[estado];
}

/**
 * Agrupa los pedidos activos por material: es la lista de compra del taller.
 * Devuelve [{ nombre, pedidos, piezas }] ordenado por piezas.
 */
function customOrderMaterials_(orders) {
  var map = {};
  (orders || []).forEach(function (o) {
    var nombre = String(o.material || '').trim() || 'Sin material definido';
    var row = map[nombre] || (map[nombre] = { nombre: nombre, pedidos: 0, piezas: 0 });
    row.pedidos++;
    row.piezas += Math.max(1, Number(o.cantidad) || 1);
  });
  return Object.keys(map).map(function (k) { return map[k]; })
    .sort(function (a, b) {
      if (b.piezas !== a.piezas) return b.piezas - a.piezas;
      return a.nombre.localeCompare(b.nombre);
    });
}

/** Convierte una fila de CustomOrders en el objeto que consume el frontend. */
function customOrderView_(row) {
  var cantidad = num_(row.cantidad) || 1;
  var precio = Math.max(0, num_(row.precio));
  var anticipo = Math.max(0, num_(row.anticipo));
  var total = round2_(precio * cantidad);
  var fecha = row.fecha_compromiso || '';
  var dias = fecha ? daysBetween_(nowIso_(), fecha) : null;
  var cerrado = row.estado === 'Enviado' || row.estado === 'Cancelado';
  return {
    id: row.id,
    numero: row.numero || ('#' + row.id),
    accountId: row.accountId || '',
    cuenta: row.cuenta || '',
    contacto: row.contacto || '',
    telefono: row.telefono || '',
    producto: row.producto || '',
    material: row.material || '',
    detalle: row.detalle || '',
    cantidad: cantidad,
    precio: precio,
    anticipo: anticipo,
    total: total,
    saldo: round2_(total - anticipo),
    estado: row.estado || 'Recibido',
    prioridad: row.prioridad || 'Normal',
    fecha_compromiso: fecha,
    dias_para_entrega: dias,
    atrasado: !cerrado && dias !== null && dias < 0,
    progreso: cerrado ? (row.estado === 'Enviado' ? 100 : 0) : customOrderProgress_(row.estado),
    imagen: row.imagen || '',
    boceto: row.boceto || '',
    notas: row.notas || '',
    origen: row.origen || 'Manual',
    created_at: row.created_at || '',
    updated_at: row.updated_at || ''
  };
}

function customOrderSort_(a, b) {
  var cerradoA = a.estado === 'Enviado' || a.estado === 'Cancelado';
  var cerradoB = b.estado === 'Enviado' || b.estado === 'Cancelado';
  if (cerradoA !== cerradoB) return cerradoA ? 1 : -1;
  var ta = a.fecha_compromiso ? new Date(a.fecha_compromiso).getTime() : Infinity;
  var tb = b.fecha_compromiso ? new Date(b.fecha_compromiso).getTime() : Infinity;
  if (ta !== tb) return ta - tb;
  return new Date(b.created_at || 0) - new Date(a.created_at || 0);
}

/** Pedidos + resumen para la vista de inventario. */
function inventoryCustomOrders_() {
  var orders = rows_('CustomOrders').map(customOrderView_).sort(customOrderSort_);
  var abiertos = orders.filter(function (o) {
    return o.estado !== 'Enviado' && o.estado !== 'Cancelado';
  });
  var materiales = customOrderMaterials_(abiertos);
  return {
    orders: orders,
    states: CUSTOM_ORDER_STATES,
    priorities: CUSTOM_ORDER_PRIORITIES,
    materials: materiales,
    summary: {
      total: orders.length,
      activos: abiertos.length,
      conBoceto: orders.filter(function (o) { return !!o.imagen; }).length,
      materiales: materiales.length,
      enProduccion: orders.filter(function (o) {
        return o.estado === 'Diseño' || o.estado === 'Aprobado' || o.estado === 'En producción';
      }).length,
      listos: orders.filter(function (o) { return o.estado === 'Listo'; }).length,
      entregas7: abiertos.filter(function (o) {
        return o.dias_para_entrega !== null && o.dias_para_entrega >= 0 && o.dias_para_entrega <= 7;
      }).length,
      atrasados: abiertos.filter(function (o) { return o.atrasado; }).length,
      valor: round2_(abiertos.reduce(function (s, o) { return s + o.total; }, 0))
    }
  };
}

function logCustomOrderActivity_(order, titulo, detalle) {
  if (!order || !order.accountId) return;
  try {
    append_('Activities', {
      id: nextId_('Activities', 'ACT'),
      dealId: '',
      accountId: order.accountId,
      cuenta: order.cuenta,
      tipo: 'pedido',
      titulo: titulo,
      detalle: detalle,
      actor: (resolveUser_(currentUserEmail()) || {}).nombre || 'Sistema',
      canal: 'Inventario',
      estado: 'registrado',
      fecha: nowIso_()
    });
  } catch (err) {
    // La actividad es informativa: nunca bloquea el pedido.
  }
}

/** API: ficha completa de un pedido personalizado. */
function customOrderDetail(payload) {
  guard_();
  var row = findById_('CustomOrders', payload && payload.id);
  if (!row) throw new Error('Pedido no encontrado');
  return { order: customOrderView_(row) };
}

/** API: registra un pedido nuevo en el inventario. */
function createCustomOrder(payload) {
  guard_();
  var p = payload || {};
  return withLock_(function () {
    var producto = String(p.producto || '').trim();
    if (!producto) throw new Error('Escribe qué producto se va a crear');

    var material = String(p.material || '').trim();
    if (!material) throw new Error('Escribe en qué material se va a hacer');

    var account = p.accountId ? findById_('Accounts', p.accountId) : null;
    var cuenta = String(p.cuenta || (account ? account.nombre : '')).trim();
    if (!cuenta) throw new Error('Escribe el nombre del cliente');

    var contacto = String(p.contacto || '').trim();
    var telefono = String(p.telefono || '').trim();
    if (!telefono && account) {
      var contact = rows_('Contacts').filter(function (c) { return c.accountId === account.id; })[0];
      if (contact) {
        if (!contacto) contacto = contact.nombre || '';
        telefono = contact.telefono || '';
      }
    }

    var estado = String(p.estado || 'Recibido');
    if (CUSTOM_ORDER_STATES.indexOf(estado) < 0) estado = 'Recibido';
    var prioridad = String(p.prioridad || 'Normal');
    if (CUSTOM_ORDER_PRIORITIES.indexOf(prioridad) < 0) prioridad = 'Normal';

    var id = nextId_('CustomOrders', 'PED');
    var numero = '#' + id;
    var imagen = '';
    var aviso = '';
    if (p.imagenData) {
      try {
        imagen = saveCustomOrderImage_(p.imagenData, numero);
      } catch (err) {
        aviso = err.message;
      }
    }

    var order = {
      id: id,
      numero: numero,
      accountId: account ? account.id : '',
      cuenta: cuenta,
      contacto: contacto,
      telefono: telefono,
      producto: producto,
      material: material,
      detalle: String(p.detalle || '').trim(),
      cantidad: Math.max(1, num_(p.cantidad) || 1),
      precio: Math.max(0, num_(p.precio)),
      anticipo: Math.max(0, num_(p.anticipo)),
      estado: estado,
      prioridad: prioridad,
      fecha_compromiso: customOrderDate_(p.fecha_compromiso),
      imagen: imagen,
      boceto: String(p.boceto || '').trim(),
      notas: String(p.notas || '').trim(),
      origen: String(p.origen || 'Manual').trim(),
      created_at: nowIso_(),
      updated_at: nowIso_()
    };
    append_('CustomOrders', order);

    var view = customOrderView_(order);
    var fechaTxt = view.fecha_compromiso
      ? new Date(view.fecha_compromiso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
      : '';
    logCustomOrderActivity_(
      view,
      'Pedido registrado · ' + numero,
      producto + ' · ' + view.cantidad + (view.cantidad === 1 ? ' pieza' : ' piezas') +
        (fechaTxt ? ' · entrega ' + fechaTxt : '')
    );

    return { ok: true, order: view, warning: aviso };
  });
}

/** API: actualiza estado, agenda, datos o boceto de un pedido. */
function updateCustomOrder(payload) {
  guard_();
  var p = payload || {};
  return withLock_(function () {
    var row = findById_('CustomOrders', p.id);
    if (!row) throw new Error('Pedido no encontrado');
    var before = customOrderView_(row);
    var patch = { updated_at: nowIso_() };

    if (p.estado !== undefined) {
      var estado = String(p.estado);
      if (CUSTOM_ORDER_STATES.indexOf(estado) < 0) throw new Error('Estado de pedido no válido');
      patch.estado = estado;
    }
    if (p.prioridad !== undefined) {
      var prioridad = String(p.prioridad);
      if (CUSTOM_ORDER_PRIORITIES.indexOf(prioridad) < 0) throw new Error('Prioridad no válida');
      patch.prioridad = prioridad;
    }
    if (p.fecha_compromiso !== undefined) patch.fecha_compromiso = customOrderDate_(p.fecha_compromiso);
    if (p.cuenta !== undefined) patch.cuenta = String(p.cuenta).trim();
    if (p.contacto !== undefined) patch.contacto = String(p.contacto).trim();
    if (p.telefono !== undefined) patch.telefono = String(p.telefono).trim();
    if (p.producto !== undefined) {
      var producto = String(p.producto).trim();
      if (!producto) throw new Error('El producto no puede quedar vacío');
      patch.producto = producto;
    }
    if (p.material !== undefined) {
      var material = String(p.material).trim();
      if (!material) throw new Error('Escribe en qué material se va a hacer');
      patch.material = material;
    }
    if (p.detalle !== undefined) patch.detalle = String(p.detalle).trim();
    if (p.boceto !== undefined) patch.boceto = String(p.boceto).trim();
    if (p.notas !== undefined) patch.notas = String(p.notas).trim();
    if (p.cantidad !== undefined) patch.cantidad = Math.max(1, num_(p.cantidad) || 1);
    if (p.precio !== undefined) patch.precio = Math.max(0, num_(p.precio));
    if (p.anticipo !== undefined) patch.anticipo = Math.max(0, num_(p.anticipo));

    var aviso = '';
    if (p.imagenData) {
      patch.imagen = saveCustomOrderImage_(p.imagenData, row.numero);
      if (row.imagen) trashCustomOrderImage_(row.imagen);
    } else if (p.quitarImagen) {
      patch.imagen = '';
      if (row.imagen) trashCustomOrderImage_(row.imagen);
    }

    update_('CustomOrders', p.id, patch);
    var updated = customOrderView_(findById_('CustomOrders', p.id));

    if (patch.estado && patch.estado !== before.estado) {
      logCustomOrderActivity_(
        updated,
        'Pedido ' + updated.numero + ' · ' + patch.estado,
        before.estado + ' → ' + patch.estado + ' · ' + updated.producto
      );
    }

    return { ok: true, order: updated, warning: aviso };
  });
}

/** API: elimina un pedido del inventario. */
function deleteCustomOrder(payload) {
  guard_();
  return withLock_(function () {
    var row = findById_('CustomOrders', payload && payload.id);
    if (!row) throw new Error('Pedido no encontrado');
    if (row.imagen) trashCustomOrderImage_(row.imagen);
    remove_('CustomOrders', row.id);
    return { ok: true };
  });
}

/**
 * API: pedidos disponibles para armar una cotización.
 * Se busca por número, producto, material, cliente o contacto.
 */
function customOrderOptions(payload) {
  guard_();
  var p = payload || {};
  var q = String(p.q || '').trim().toLowerCase();
  var items = rows_('CustomOrders').map(customOrderView_)
    .filter(function (o) { return o.estado !== 'Cancelado'; })
    .sort(customOrderSort_);
  if (q) {
    items = items.filter(function (o) {
      return [o.numero, o.producto, o.material, o.cuenta, o.contacto]
        .join(' ').toLowerCase().indexOf(q) !== -1;
    });
  }
  return { items: items, total: items.length };
}

/** API: agrega un pedido personalizado como partida de la cotización. */
function addQuoteItem(payload) {
  guard_();
  return withLock_(function () {
    var p = payload || {};
    var quote = findById_('Quotes', p.quoteId);
    if (!quote) throw new Error('Cotización no encontrada');
    var order = findById_('CustomOrders', p.orderId);
    if (!order) throw new Error('Pedido no encontrado');

    var view = customOrderView_(order);
    if (!(view.precio > 0)) throw new Error('El pedido ' + view.numero + ' no tiene precio definido');

    var cantidad = Math.max(1, num_(p.cantidad) || view.cantidad);
    var detalle = [view.material, view.detalle].filter(Boolean).join(' · ');
    var subtotal = round2_(view.precio * cantidad);
    append_('QuoteItems', {
      id: nextId_('QuoteItems', 'QIT'),
      quoteId: quote.id,
      concepto: view.producto,
      detalle: detalle,
      cantidad: cantidad,
      unidad: 'pieza',
      precio_unitario: view.precio,
      subtotal: subtotal
    });

    var items = rows_('QuoteItems').filter(function (x) { return x.quoteId === quote.id; });
    var newSubtotal = items.reduce(function (s, x) { return s + num_(x.subtotal); }, 0);
    var total = newSubtotal * (1 - num_(quote.descuento) / 100) + num_(quote.envio);
    update_('Quotes', quote.id, { subtotal: round2_(newSubtotal), total: round2_(total) });
    return quoteDetail_(quote.id);
  });
}
