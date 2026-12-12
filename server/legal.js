/**
 * Páginas legales públicas que Meta exige para publicar la app:
 *   /api/privacidad            → Política de privacidad
 *   /api/eliminacion-de-datos  → Instrucciones de eliminación de datos
 *
 * nginx solo manda /api/ al Node, por eso viven bajo /api/. Son públicas a
 * propósito: la app de Meta (y cualquier cliente) debe poder abrirlas sin sesión.
 */

const MARCA = 'Fundaserinco';
const RESPONSABLE = 'Fundaserinco';
const PAIS = 'Colombia';

function escapar(t) {
  return String(t == null ? '' : t)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function correoContacto() {
  try {
    // eslint-disable-next-line global-require
    const api = require('./api');
    const correo = api.correoContactoPublico();
    if (correo) return correo;
  } catch (e) { /* sigue el valor por defecto */ }
  return 'Fundaserinco@gmail.com';
}

function layout(titulo, cuerpo, correo) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapar(titulo)} · ${escapar(MARCA)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #150F11; color: #F3ECEE;
    font: 16px/1.65 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { max-width: 780px; margin: 0 auto; padding: 56px 22px 96px; }
  .marca { font-size: 13px; letter-spacing: .16em; text-transform: uppercase; color: #FFC174; }
  h1 { font-size: 30px; line-height: 1.2; margin: 10px 0 6px; }
  h2 { font-size: 19px; margin: 34px 0 8px; color: #FFC174; }
  p, li { color: #D9CFD2; }
  .fecha { color: #9C8E93; font-size: 14px; margin-bottom: 26px; }
  a { color: #FFB8AE; }
  code { background: #221A1D; padding: 1px 6px; border-radius: 6px; font-size: 14px; }
  .caja { background: #221A1D; border: 1px solid #33272B; border-radius: 14px; padding: 16px 18px; }
  ul { padding-left: 20px; }
  footer { margin-top: 46px; padding-top: 18px; border-top: 1px solid #33272B; color: #9C8E93; font-size: 14px; }
</style>
</head>
<body><main>
<div class="marca">${escapar(MARCA)}</div>
${cuerpo}
<footer>
  Responsable: ${escapar(RESPONSABLE)} · ${escapar(PAIS)} · Contacto:
  <a href="mailto:${escapar(correo)}">${escapar(correo)}</a>
</footer>
</main></body></html>`;
}

function privacidad() {
  const correo = correoContacto();
  const cuerpo = `
<h1>Política de privacidad</h1>
<div class="fecha">Última actualización: diciembre de 2026</div>

<p>Esta política explica qué datos personales trata <b>${escapar(MARCA)}</b> (en adelante “nosotros”)
cuando una persona conversa con nuestras páginas de Facebook e Instagram o con nuestro número de
WhatsApp Business, y cuando usamos nuestro sistema interno de gestión de clientes (CRM).</p>

<h2>1. Quién es el responsable</h2>
<p><b>${escapar(RESPONSABLE)}</b>, ${escapar(PAIS)}. Para cualquier consulta sobre tus datos
escribe a <a href="mailto:${escapar(correo)}">${escapar(correo)}</a>.</p>

<h2>2. Qué datos tratamos</h2>
<ul>
  <li><b>Identificación y contacto:</b> nombre, foto de perfil pública, nombre de usuario, correo
      electrónico y teléfono que nos entregues en la conversación o en un formulario.</li>
  <li><b>Mensajes:</b> el texto y los archivos que envías por Facebook Messenger, Instagram Direct
      o WhatsApp (por ejemplo fotos de referencia, logos o documentos de pedido).</li>
  <li><b>Datos comerciales:</b> productos cotizados, pedidos, direcciones de envío, estado del
      pedido y comprobantes de pago.</li>
  <li><b>Datos técnicos mínimos:</b> identificador de la conversación que asigna Meta, fecha y
      hora de los mensajes y estado de entrega.</li>
</ul>
<p>No pedimos datos sensibles (salud, origen étnico, opiniones políticas, datos biométricos) y
te pedimos no enviarlos por chat.</p>

<h2>3. Para qué los usamos</h2>
<ul>
  <li>Responder tus mensajes y darte atención comercial.</li>
  <li>Preparar cotizaciones, diseños personalizados, pedidos y envíos.</li>
  <li>Enviarte información sobre el estado de tu pedido y el soporte posterior.</li>
  <li>Llevar el registro contable y cumplir obligaciones legales y tributarias.</li>
</ul>

<h2>4. Con quién se comparten</h2>
<p>No vendemos ni alquilamos tus datos. Los compartimos solo con:</p>
<ul>
  <li><b>Meta Platforms</b> (Facebook, Instagram, WhatsApp), que transporta los mensajes y actúa
      como proveedor de la plataforma de mensajería.</li>
  <li><b>Proveedores de servicio</b> que nos ayudan a operar (servidor de alojamiento y proveedor
      de correo electrónico), bajo obligación de confidencialidad.</li>
  <li><b>Autoridades</b>, cuando exista una obligación legal.</li>
</ul>

<h2>5. Dónde se guardan y por cuánto tiempo</h2>
<p>Las conversaciones y los datos de pedido se guardan en un servidor propio con acceso restringido
al personal autorizado. Conservamos los mensajes mientras exista la relación comercial y hasta
<b>24 meses</b> después del último contacto; los documentos contables se conservan el plazo que
exige la ley tributaria.</p>

<h2>6. Tus derechos</h2>
<p>Puedes pedir en cualquier momento el <b>acceso</b>, la <b>corrección</b> o la <b>eliminación</b>
de tus datos, oponerte a su tratamiento o retirar tu consentimiento, escribiendo a
<a href="mailto:${escapar(correo)}">${escapar(correo)}</a>. Respondemos en un plazo máximo de
30 días. En la página <a href="/api/eliminacion-de-datos">Eliminación de datos</a> explicamos el
paso a paso.</p>

<h2>7. Seguridad</h2>
<p>El sitio funciona con HTTPS, las credenciales de las plataformas se guardan cifradas en el
servidor y el acceso al CRM requiere usuario y contraseña individuales con permisos por sección.</p>

<h2>8. Menores de edad</h2>
<p>Nuestros canales no están dirigidos a menores de 18 años y no recopilamos sus datos de forma
consciente. Si detectamos una conversación de un menor, la eliminamos.</p>

<h2>9. Cambios</h2>
<p>Si cambiamos esta política, publicaremos la nueva versión en esta misma dirección con su fecha
de actualización.</p>

<h2>English summary</h2>
<p>This policy explains how ${escapar(MARCA)} (${escapar(PAIS)}) processes the personal data you
send us through Facebook Messenger, Instagram Direct and WhatsApp Business: identifier and contact
details, message content and attachments, and commercial order data. We use it only to answer you,
prepare quotes and manage orders, and to comply with tax obligations. We do not sell your data; we
share it with Meta Platforms as the messaging provider and with our hosting and email providers.
Data is kept for up to 24 months after the last contact, except accounting records kept as required
by law. You may request access, correction or deletion at any time by writing to
<a href="mailto:${escapar(correo)}">${escapar(correo)}</a>; we answer within 30 days. See
<a href="/api/eliminacion-de-datos">Data deletion</a> for step-by-step instructions.</p>
`;
  return layout('Política de privacidad', cuerpo, correo);
}

function eliminacion() {
  const correo = correoContacto();
  const cuerpo = `
<h1>Eliminación de datos</h1>
<div class="fecha">Última actualización: diciembre de 2026</div>

<p>Puedes pedir que borremos los datos personales que tenemos sobre ti. Estos son los pasos y lo
que ocurre con tu información.</p>

<h2>Cómo pedirlo</h2>
<div class="caja">
  <p><b>Opción 1 · Por correo</b><br>
  Escribe a <a href="mailto:${escapar(correo)}?subject=Eliminar%20mis%20datos">${escapar(correo)}</a>
  con el asunto <code>Eliminar mis datos</code> e indica el nombre, el correo o el número de
  teléfono con el que hablaste con nosotros.</p>
  <p><b>Opción 2 · Por el chat</b><br>
  Responde en la misma conversación de Messenger, Instagram o WhatsApp con la palabra
  <code>ELIMINAR</code>.</p>
  <p><b>Opción 3 · Quitar el acceso de la app</b><br>
  En Facebook: <i>Configuración y privacidad → Configuración → Aplicaciones y sitios web</i>.
  En Instagram: <i>Configuración → Aplicaciones y sitios web</i>. Al quitar la app, Meta deja de
  enviarnos tus mensajes nuevos.</p>
</div>

<h2>Qué borramos</h2>
<ul>
  <li>Los mensajes intercambiados y los archivos que enviaste por chat.</li>
  <li>Tu nombre, foto de perfil pública, correo y teléfono.</li>
  <li>Las notas comerciales asociadas a la conversación que no tengan valor contable.</li>
</ul>

<h2>Qué debemos conservar</h2>
<p>Los registros de pedidos, facturas y pagos se conservan durante el plazo que exige la ley
tributaria, aunque eliminemos el resto de tus datos personales. En ese caso conservamos solo lo
mínimo legal (número de pedido, importe y fecha) y bloqueamos el resto.</p>

<h2>Plazo</h2>
<p>Confirmamos la solicitud en un máximo de <b>5 días hábiles</b> y completamos la eliminación en un
máximo de <b>30 días</b>. Te avisamos por el mismo canal por el que hiciste la solicitud.</p>

<h2>English summary</h2>
<p>To have your personal data deleted, email <a href="mailto:${escapar(correo)}">${escapar(correo)}</a>
with the subject “Delete my data”, reply <code>ELIMINAR</code> in the chat, or remove the app from
your Facebook/Instagram settings. We delete conversations, attachments and contact details. Order
and invoice records are kept only for the period required by tax law. We confirm within 5 business
days and complete the deletion within 30 days.</p>
`;
  return layout('Eliminación de datos', cuerpo, correo);
}

module.exports = { privacidad, eliminacion };
