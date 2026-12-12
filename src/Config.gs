/**
 * Luxe Grip CRM — configuración central.
 * Todo lo que se puede ajustar sin tocar la lógica vive aquí.
 */

const APP = {
  name: 'Luxe Grip CRM',
  brand: 'Luxe Grip',
  monogram: 'LG',
  tagline: 'CRM IA',
  version: '1.0.0',
  currency: 'USD',
  locale: 'es-419',
  // Límites de envío con cuenta personal @gmail.com.
  // Ver viabilidad-crm-appscript.txt para el detalle.
  dailyRecipientLimit: 100,
  safeDailyCap: 80,
  batchSize: 20,
  maxRecipientsPerMessage: 50,
  // Una sola bodega: todo se despacha desde el hub central a cualquier estado.
  warehouse: 'Hub Central',
  warehouseAddress: '1234 Sendero Drive · Austin, TX 78701'
};

const STAGES = [
  { id: 'calificacion',   name: 'Calificación IA', conv: 62, color: '#5DE6FF' },
  { id: 'descubrimiento', name: 'Descubrimiento',  conv: 54, color: '#56E5A9' },
  { id: 'propuesta',      name: 'Propuesta',       conv: 71, color: '#FFC174' },
  { id: 'negociacion',    name: 'Negociación',     conv: 88, color: '#C4B5FD' }
];

const FLOWS = ['B2B Ciclo Largo', 'Alto Volumen'];

const CHANNELS = ['WhatsApp Business', 'Instagram DM & Reels', 'Facebook Lead Ads', 'Cotizador Web Directo'];

/**
 * Pedidos personalizados: el inventario de Luxe Grip es sobre pedido.
 * Cada petición entra con su boceto y el material con el que se va a hacer,
 * así el inventario se arma solo con lo que los clientes van pidiendo.
 * El orden del arreglo es el avance de producción.
 */
const CUSTOM_ORDER_STATES = ['Recibido', 'Diseño', 'Aprobado', 'En producción', 'Listo', 'Enviado', 'Cancelado'];
const CUSTOM_ORDER_PROGRESS = {
  'Recibido': 10, 'Diseño': 30, 'Aprobado': 45, 'En producción': 70, 'Listo': 90, 'Enviado': 100, 'Cancelado': 0
};
const CUSTOM_ORDER_PRIORITIES = ['Normal', 'Alta', 'Urgente'];
/** Sugerencias para el campo Material (se puede escribir cualquier otro). */
const CUSTOM_ORDER_MATERIALS = [
  'Acero inoxidable', 'Cobre', 'Latón', 'Alpaca', 'Plata .925',
  'Cuero vacuno', 'Cuero vegano', 'Nogal', 'Encino', 'Resina epóxica',
  'Acrílico', 'Cerámica', 'Vidrio', 'Textil'
];

/**
 * Esquema de las hojas. El orden importa: es el orden de las columnas.
 * La primera columna siempre es el identificador.
 */
const SHEETS = {
  Settings:        ['clave', 'valor'],
  Users:           ['id', 'email', 'nombre', 'rol', 'activo', 'meta_q4', 'avatar'],
  Accounts:        ['id', 'nombre', 'dominio', 'industria', 'tamano', 'salud', 'arr', 'riesgo', 'owner', 'direccion', 'ciudad', 'estado', 'zip', 'created_at'],
  Contacts:        ['id', 'nombre', 'email', 'telefono', 'accountId', 'cuenta', 'cargo', 'rol_comite', 'postura', 'canal_pref', 'notas', 'created_at'],
  Deals:           ['id', 'accountId', 'cuenta', 'etapa', 'estado', 'valor', 'score', 'flujo', 'probabilidad', 'cierre_estimado', 'contacto', 'siguiente_accion', 'origen', 'owner', 'created_at', 'updated_at', 'cerrado_en'],
  Activities:      ['id', 'dealId', 'accountId', 'cuenta', 'tipo', 'titulo', 'detalle', 'actor', 'canal', 'estado', 'fecha'],
  Emails:          ['id', 'contacto', 'email', 'cuenta', 'accountId', 'asunto', 'cuerpo', 'tono', 'estado', 'secuencia', 'paso', 'programado', 'enviado', 'threadId', 'error', 'creado'],
  Automations:     ['id', 'nombre', 'flujo', 'disparador', 'condicion', 'accion', 'activa', 'cuentas', 'ejecuciones', 'metrica', 'created_at'],
  Quotes:          ['id', 'numero', 'accountId', 'cuenta', 'estado', 'descuento', 'subtotal', 'envio', 'total', 'moneda', 'validez', 'firmante', 'created_at'],
  QuoteItems:      ['id', 'quoteId', 'concepto', 'detalle', 'cantidad', 'unidad', 'precio_unitario', 'subtotal'],
  CustomOrders:    ['id', 'numero', 'accountId', 'cuenta', 'contacto', 'telefono', 'producto', 'material', 'detalle', 'cantidad', 'precio', 'anticipo', 'estado', 'prioridad', 'fecha_compromiso', 'imagen', 'boceto', 'notas', 'origen', 'created_at', 'updated_at'],
  Shipments:       ['id', 'numero', 'accountId', 'cuenta', 'contacto', 'direccion', 'transportista', 'servicio', 'guia', 'estado', 'items', 'peso', 'destino', 'estado_geo', 'eta', 'valor', 'created_at'],
  ShipmentEvents:  ['id', 'shipmentId', 'fecha', 'titulo', 'detalle'],
  Integrations:    ['id', 'nombre', 'tipo', 'activo', 'salud', 'ultima_sync', 'eventos_7d', 'detalle'],
  IntegrationEvents: ['id', 'integracion', 'evento', 'accion', 'ejecuciones', 'salud'],
  SyncedMessages:  ['id', 'messageId', 'threadId', 'from', 'subject', 'fecha'],
  Conversations:   ['id', 'canal', 'externo_id', 'participante', 'handle', 'telefono', 'accountId', 'cuenta', 'contacto', 'estado', 'asignado', 'no_leidos', 'ultimo', 'ultima_fecha', 'created_at', 'updated_at'],
  ChatMessages:    ['id', 'conversationId', 'canal', 'direccion', 'autor', 'texto', 'adjunto', 'externo_msg_id', 'estado', 'fecha', 'meta']
};

const DEFAULT_SETTINGS = {
  initialized: 'false',
  brand_name: 'Luxe Grip',
  brand_monogram: 'LG',
  brand_tagline: 'CRM IA',
  allowed_emails: '',
  owner_email: '',
  dry_run: 'true',
  daily_cap: '80',
  batch_size: '20',
  inbox_label: 'LuxeGrip/CRM',
  sender_name: 'Luxe Grip',
  meta_q4: '1500000',
  default_zip: '78701',
  ship_from_name: 'Luxe Grip and Cattle Brand',
  ship_from_line1: '1234 Sendero Drive',
  ship_from_city: 'Austin, TX 78701',
  ship_from_phone: '+1 512 555 0100',
  ship_from_email: 'envios@luxegrip.com',
  usps_api_key: '',
  meta_app_id: '',
  meta_verify_token: '',
  meta_app_secret: '',
  meta_page_id: '',
  meta_page_token: '',
  ig_account_id: '',
  ig_token: '',
  wa_phone_id: '',
  wa_token: ''
};

/** Etapas visibles en el kanban, en orden. */
function stageById(id) {
  for (var i = 0; i < STAGES.length; i++) {
    if (STAGES[i].id === id) return STAGES[i];
  }
  return null;
}
