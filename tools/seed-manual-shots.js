// Siembra datos de demostración para capturar el manual de usuario.
const path = require('path');
process.env.DB_PATH = process.env.TEMP + '\\lg-manual-shots.sqlite3';
const api = require(path.join(__dirname, '..', 'server', 'api'));

const S = { user: { super: true } };

(async () => {
  const cuentas = [
    { nombre: 'Rancho del Valle', contacto: 'María Ortega', telefono: '+1 512 555 0110', ciudad: 'Austin', estado: 'TX', zip: '78701' },
    { nombre: 'Sierra Leather Works', contacto: 'John Hale', telefono: '+1 915 555 0142', ciudad: 'El Paso', estado: 'TX', zip: '79901' },
    { nombre: 'Gulf Coast Marine', contacto: 'Luis Paredes', telefono: '+1 713 555 0188', ciudad: 'Houston', estado: 'TX', zip: '77002' }
  ];
  const ids = [];
  for (const c of cuentas) {
    const r = await api.createAccount(Object.assign({ direccion: '1200 Ranch Rd', pais: 'US' }, c));
    ids.push(r.account ? r.account.id : r.id);
  }

  const pedidos = [
    { cuenta: 'Rancho del Valle', producto: 'Cinturón grabado a mano', material: 'Piel vacuno', cantidad: 12, precio: 145, estado: 'En producción', prioridad: 'Alta' },
    { cuenta: 'Sierra Leather Works', producto: 'Hebilla de plata 925', material: 'Plata esterlina', cantidad: 6, precio: 380, estado: 'Listo', prioridad: 'Normal' },
    { cuenta: 'Gulf Coast Marine', producto: 'Billetera personalizada', material: 'Piel de avestruz', cantidad: 25, precio: 95, estado: 'Aprobado', prioridad: 'Normal' },
    { cuenta: 'Rancho del Valle', producto: 'Funda de cuchillo', material: 'Piel curtida', cantidad: 8, precio: 120, estado: 'Listo', prioridad: 'Alta' }
  ];
  const pedidoIds = [];
  for (const p of pedidos) {
    const r = await api.createCustomOrder(Object.assign({
      detalle: 'Grabado con iniciales, acabado mate',
      anticipo: 0,
      fecha_compromiso: new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10)
    }, p));
    pedidoIds.push(r.order ? r.order.id : r.id);
  }

  const listos = api.inventoryData().customOrders
    .filter((o) => o.estado === 'Listo')
    .slice(0, 2)
    .map((o) => ({ sku: 'CUSTOM:' + o.id, cantidad: 1 }));

  const envio = await api.createShipment({
    items: listos,
    peso: 2.4,
    medidas: '40×30×25 cm',
    accountId: ids[0],
    direccion: '1200 Ranch Rd',
    ciudad: 'Austin',
    estadoGeo: 'TX',
    zip: '78701',
    transportista: 'USPS',
    servicio: 'Priority Mail',
    costo: 38.5,
    valorDeclarado: 500,
    notas: 'Fragil'
  });
  const envioId = envio.shipment ? envio.shipment.id : envio.id;

  for (const estado of ['Alistado', 'Despachado', 'En tránsito']) {
    await api.updateShipmentState({ id: envioId, estado });
  }
  await api.saveLocation({ warehouseId: 'WH-CENTRAL', zona: 'A', rack: 'R3', nivel: '2', capacidad: 120 });
  await api.saveLocation({ warehouseId: 'WH-CENTRAL', zona: 'B', rack: 'R1', nivel: '1', capacidad: 80 });

  const board = api.reportsData({});
  console.log('cuentas:', ids.length, '· pedidos:', pedidoIds.length);
  console.log('envio:', envioId);
  console.log('informe:', JSON.stringify(board.resumen || Object.keys(board)));
})().catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
