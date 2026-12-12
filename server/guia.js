'use strict';

/**
 * Guía de envío en PDF (102 x 152 mm / 4 x 6 in), generada en el servidor
 * sin dependencias. Replica la etiqueta de la app (Equipo y metas → Ver guía):
 * fondo crema con degradado, doble marco dorado, logos de Fundaserinco y del
 * transportista, bloques de origen y destino, código de barras Code128-B
 * vectorial y QR del rastreo.
 *
 * buildGuidePdf({ numero, guia, codigo, transportista, servicio, estado,
 *                 peso, items, valor, eta, creado, destino, origen, trackingUrl })
 *   -> Buffer con el PDF listo para guardar o enviar.
 */

const path = require('node:path');
const qrcode = require('./qr');
const png = require('./png');

/** Logos de la etiqueta (uno a cada lado de la cabecera). */
const LOGOS = {
  crest: path.join(__dirname, 'assets', 'logo-fundaserinco.png'),
  usps: path.join(__dirname, 'assets', 'logo-usps.png')
};

const LOGO_CACHE = new Map();

function logo(nombre) {
  if (LOGO_CACHE.has(nombre)) return LOGO_CACHE.get(nombre);
  let img = null;
  try {
    img = png.loadImage(LOGOS[nombre]);
  } catch (err) {
    img = null;
  }
  LOGO_CACHE.set(nombre, img);
  return img;
}

// Anchos de cada símbolo Code128 (6 elementos alternando barra/espacio).
const CODE128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112'
];

/** Codewords Code128-B con checksum y símbolo de parada. */
function code128Codes(value) {
  const clean = String(value || '').replace(/[^\x20-\x7E]/g, '');
  if (!clean) return [];
  const codes = [104];
  let sum = 104;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i) - 32;
    codes.push(code);
    sum += code * (i + 1);
  }
  codes.push(sum % 103);
  codes.push(106);
  return codes;
}

/* Colores de la etiqueta (equivalentes a los del CSS .guia-sheet). */
const INK = [0.122, 0.106, 0.078];
const BODY = [0.231, 0.204, 0.165];
const GOLD = [0.776, 0.631, 0.357];
const GOLD_TEXT = [0.541, 0.42, 0.18];
const GOLD_LIGHT = [0.663, 0.561, 0.353];
const MUTED = [0.478, 0.416, 0.298];
const SIGN = [0.431, 0.373, 0.267];
const CREAM_TOP = [0.988, 0.973, 0.933];
const CREAM_MID = [0.961, 0.929, 0.867];
const CREAM_BOTTOM = [0.933, 0.886, 0.792];

/** WinAnsi: se descartan los caracteres que la fuente estándar no imprime. */
function latin(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A1-\u00FF]/g, '');
}

function pdfEscape(value) {
  return latin(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

const NARROW = 'ijlrtfI.,;:!|()[]{}\'"`';
const WIDE_LOWER = 'mw';
const WIDE_UPPER = 'MW';
const DIGITS = '0123456789';

/** Ancho aproximado del texto en puntos (fuentes estándar). */
function measure(value, size, opts) {
  const o = opts || {};
  const txt = latin(value);
  let unidades = 0;
  for (const ch of txt) {
    let w;
    if (ch === ' ') w = 0.25;
    else if (DIGITS.indexOf(ch) >= 0) w = 0.5;
    else if (NARROW.indexOf(ch) >= 0) w = 0.3;
    else if (WIDE_LOWER.indexOf(ch) >= 0) w = 0.75;
    else if (WIDE_UPPER.indexOf(ch) >= 0) w = 0.86;
    else if (/[A-ZÁÉÍÓÚÑÜ]/.test(ch)) w = 0.66;
    else if (/[a-záéíóúñü]/.test(ch)) w = 0.48;
    else w = 0.5;
    unidades += w;
  }
  let ancho = unidades * size;
  if (o.bold) ancho *= 1.06;
  if (o.mono) ancho = txt.length * size * 0.6;
  if (o.spacing) ancho += txt.length * o.spacing * size;
  return ancho;
}

/** Corta el texto en líneas que quepan en `width` puntos. */
function wrap(value, width, size, opts) {
  const o = opts || {};
  const words = latin(value).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (measure(next, size, o) > width && line) {
      lines.push(line);
      line = word;
      if (o.maxLines && lines.length >= o.maxLines) break;
    } else {
      line = next;
    }
  }
  if (line && (!o.maxLines || lines.length < o.maxLines)) lines.push(line);
  if (o.maxLines && lines.length > o.maxLines) lines.length = o.maxLines;
  return lines.length ? lines : [''];
}

/** Recorta el texto con ".." para que quepa en `width` puntos. */
function fitText(value, width, size, opts) {
  let txt = latin(value);
  if (measure(txt, size, opts) <= width) return txt;
  while (txt.length > 4 && measure(txt + '..', size, opts) > width) txt = txt.slice(0, -1);
  return txt + '..';
}

function fecha(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return dd + '/' + mm + '/' + d.getFullYear();
}

function money(value) {
  const n = Number(value) || 0;
  return n ? '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—';
}

function buildGuidePdf(guide) {
  const g = guide || {};
  const destino = g.destino || {};
  const origen = g.origen || {};
  const codigo = String(g.codigo || g.guia || '').replace(/[^A-Za-z0-9]/g, '');
  const W = 289.13;   // 102 mm
  const H = 430.87;   // 152 mm
  const PAD = { l: 18.43, t: 17.01, b: 14.17 };
  const x0 = PAD.l;
  const x1 = W - PAD.l;
  const inner = x1 - x0;
  const centerX = W / 2;
  const ops = [];

  const fill = (rgb) => rgb.map((v) => v.toFixed(3)).join(' ') + ' rg';
  const stroke = (rgb) => rgb.map((v) => v.toFixed(3)).join(' ') + ' RG';
  const rect = (x, y, w, h, rgb) => ops.push(fill(rgb) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' ' + w.toFixed(2) + ' ' + h.toFixed(2) + ' re f');
  const line = (ax, ay, bx, by, width, rgb) => ops.push(stroke(rgb) + ' ' + width + ' w ' + ax.toFixed(2) + ' ' + ay.toFixed(2) + ' m ' + bx.toFixed(2) + ' ' + by.toFixed(2) + ' l S');

  const text = (x, y, size, font, color, value, opts) => {
    const o = opts || {};
    const tc = o.spacing ? o.spacing * size : 0;
    let px = x;
    if (o.align === 'center') px = x - measure(value, size, o) / 2;
    if (o.align === 'right') px = x - measure(value, size, o);
    // Tc forma parte del estado gráfico: se fija siempre para no heredar espaciados.
    ops.push('BT ' + fill(color) + ' /' + font + ' ' + size + ' Tf ' + tc.toFixed(3) + ' Tc ' +
      '1 0 0 1 ' + px.toFixed(2) + ' ' + y.toFixed(2) + ' Tm (' + pdfEscape(value) + ') Tj ET');
  };

  // Fondo crema: degradado vertical que imita el radial de la app.
  const bandas = 90;
  for (let i = 0; i < bandas; i++) {
    const t = i / (bandas - 1);
    const from = t < 0.52 ? CREAM_TOP : CREAM_MID;
    const to = t < 0.52 ? CREAM_MID : CREAM_BOTTOM;
    const k = t < 0.52 ? t / 0.52 : (t - 0.52) / 0.48;
    const rgb = from.map((v, n) => v + (to[n] - v) * k);
    rect(0, H - (H / bandas) * (i + 1), W, H / bandas + 0.6, rgb);
  }

  // Doble marco dorado.
  ops.push(stroke(GOLD) + ' 1.42 w ' + (7.37) + ' ' + (7.37) + ' ' + (W - 14.74) + ' ' + (H - 14.74) + ' re S');
  ops.push(stroke(GOLD) + ' 0.43 w ' + (10.2) + ' ' + (10.2) + ' ' + (W - 20.4) + ' ' + (H - 20.4) + ' re S');

  let top = H - PAD.t;

  // Logos: Fundaserinco a la izquierda y el del transportista a la derecha.
  const imagenes = [];
  const addImage = (img) => {
    if (!img) return null;
    const ref = { width: img.width, height: img.height, rgb: img.rgb, alpha: img.alpha, name: 'Im' + (imagenes.length + 1) };
    imagenes.push(ref);
    return ref;
  };
  const drawImage = (img, x, y, w, h) => {
    if (!img) return;
    ops.push('q ' + w.toFixed(2) + ' 0 0 ' + h.toFixed(2) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' cm /' + img.name + ' Do Q');
  };

  const crest = addImage(logo('crest'));
  const carrierLogo = /^USPS/i.test(String(g.transportista || '')) ? addImage(logo('usps')) : null;
  const crestH = 31;
  if (crest) {
    const crestW = crestH * (crest.width / crest.height);
    drawImage(crest, x0, top - crestH, crestW, crestH);
  }
  const carrierH = 33;
  if (carrierLogo) {
    const carrierW = carrierH * (carrierLogo.width / carrierLogo.height);
    drawImage(carrierLogo, x1 - carrierW, top - carrierH, carrierW, carrierH);
  } else if (g.transportista) {
    // Sin logo del transportista: etiqueta con su nombre para no dejar el hueco.
    const nombre = String(g.transportista).toUpperCase();
    const cajaH = 22;
    const cajaW = measure(nombre, 10, { bold: true }) + 16;
    const cajaY = top - cajaH - 6;
    ops.push(stroke(GOLD) + ' 0.86 w ' + (x1 - cajaW).toFixed(2) + ' ' + cajaY.toFixed(2) + ' ' + cajaW.toFixed(2) + ' ' + cajaH + ' re S');
    text(x1 - 8, cajaY + 7.5, 10, 'F2', BODY, nombre, { align: 'right', bold: true, spacing: 0.06 });
  }
  top -= 38;

  // Marca y título.
  text(centerX, top - 5.2, 6.6, 'F1', GOLD_TEXT, 'FUNDASERINCO', { align: 'center', spacing: 0.34 });
  top -= 5.2 + 4.4;
  text(centerX, top - 6.4, 8.2, 'F2', INK, 'INGENIERÍA Y TECNOLOGÍA', { align: 'center', spacing: 0.24 });
  top -= 6.4 + 8.6;
  text(centerX, top - 9.4, 12.5, 'F2', INK, 'GUÍA DE ENVÍO', { align: 'center', spacing: 0.09 });
  top -= 9.4 + 6;
  text(centerX, top - 4.6, 5.6, 'F1', GOLD_TEXT, 'SHIPPING MANIFEST', { align: 'center', spacing: 0.3 });
  top -= 4.6 + 7;

  // Regla doble.
  line(x0, top, x1, top, 0.99, GOLD);
  line(x0, top - 2.5, x1, top - 2.5, 0.34, GOLD_LIGHT);
  top -= 9;

  // Origen y destino.
  const gapCol = 8.5;
  const colW = (inner - gapCol) / 2;
  const cx2 = x0 + colW + gapCol;
  const partyTop = top;
  const parte = (px, titulo, tituloEn, lineas) => {
    let y = partyTop - 4.8;
    text(px, y, 6.2, 'F2', GOLD_TEXT, titulo, { spacing: 0.2 });
    const tw = measure(titulo, 6.2, { bold: true, spacing: 0.2 });
    text(px + tw + 2.4, y, 6.1, 'F1', GOLD_LIGHT, tituloEn, { spacing: 0.1 });
    y -= 9;
    lineas.forEach((item, idx) => {
      const esNombre = idx === 0;
      const fuente = item.mono ? 'F4' : esNombre ? 'F2' : 'F1';
      const tam = esNombre ? 7.4 : item.mono ? 6.2 : 6.4;
      const color = esNombre ? INK : BODY;
      const trozos = wrap(item.texto, colW - 2, tam, { bold: esNombre, mono: item.mono, maxLines: 2 });
      trozos.forEach((t) => {
        text(px, y, tam, fuente, color, t, { mono: item.mono });
        y -= esNombre ? 9 : 8.6;
      });
    });
    return y;
  };

  const origenLineas = [{ texto: origen.nombre || '' }];
  if (origen.linea1) origenLineas.push({ texto: origen.linea1 });
  if (origen.ciudad) origenLineas.push({ texto: origen.ciudad });
  if (origen.telefono) origenLineas.push({ texto: origen.telefono, mono: true });

  const destinoLineas = [{ texto: destino.cuenta || '—' }];
  if (destino.contacto) destinoLineas.push({ texto: destino.contacto });
  if (destino.linea1) destinoLineas.push({ texto: destino.linea1 });
  if (destino.ciudad) destinoLineas.push({ texto: destino.ciudad });
  if (destino.telefono) destinoLineas.push({ texto: destino.telefono, mono: true });

  const finOrigen = parte(x0, 'ORIGEN', 'SENDER', origenLineas);
  const finDestino = parte(cx2, 'DESTINO', 'RECIPIENT', destinoLineas);
  const partiesBottom = Math.min(finOrigen, finDestino) - 1;
  line(cx2 - gapCol / 2, partyTop + 1, cx2 - gapCol / 2, partiesBottom, 0.43, GOLD_LIGHT);
  top = partiesBottom - 9;

  // Número de guía.
  text(x0, top - 4.4, 5.8, 'F2', GOLD_TEXT, 'Nº DE GUÍA · TRACKING NO.', { spacing: 0.18 });
  const carrier = [g.transportista, g.servicio].filter(Boolean).join(' · ');
  text(x1, top - 4.4, 5.8, 'F2', BODY, carrier, { align: 'right', spacing: 0.06 });
  top -= 4.4 + 14;
  const guiaTxt = fitText(String(g.guia || '—'), inner, 15, { mono: true, spacing: 0.06 });
  text(x0, top - 11, 15, 'F3', INK, guiaTxt, { spacing: 0.06, mono: true });
  top -= 11 + 7;

  // Código de barras + QR.
  const barH = 42.5;
  const qrSize = 56.7;
  const qrGap = 8.5;
  const barW = inner - qrSize - qrGap;
  const barTop = top;

  const codes = code128Codes(codigo);
  if (codes.length) {
    let modules = 0;
    for (const code of codes) {
      const pattern = CODE128[code] || '';
      for (let i = 0; i < pattern.length; i++) modules += Number(pattern.charAt(i));
    }
    const quiet = 6;
    const total = modules + quiet * 2;
    const moduleW = Math.min(1.6, barW / total);
    const barBase = barTop - barH;
    let bx = x0 + (barW - total * moduleW) / 2 + quiet * moduleW;
    for (const code of codes) {
      const pattern = CODE128[code] || '';
      for (let i = 0; i < pattern.length; i++) {
        const w = Number(pattern.charAt(i)) * moduleW;
        if (i % 2 === 0) rect(bx, barBase, w, barH, INK);
        bx += w;
      }
    }
  }

  const qrX = x1 - qrSize;
  rect(qrX, barTop - qrSize, qrSize, qrSize, [1, 1, 1]);
  ops.push(stroke(GOLD) + ' 0.43 w ' + qrX.toFixed(2) + ' ' + (barTop - qrSize).toFixed(2) + ' ' + qrSize + ' ' + qrSize + ' re S');
  try {
    const qrTexto = String(g.trackingUrl || codigo || '');
    if (qrTexto) {
      const qr = qrcode(0, 'M');
      qr.addData(qrTexto);
      qr.make();
      const n = qr.getModuleCount();
      const quiet = 2;
      const cell = qrSize / (n + quiet * 2);
      for (let row = 0; row < n; row++) {
        for (let col = 0; col < n; col++) {
          if (qr.isDark(row, col)) {
            rect(qrX + (col + quiet) * cell, barTop - (row + quiet + 1) * cell, cell * 1.02, cell * 1.02, INK);
          }
        }
      }
    }
  } catch (err) {
    // Si el QR falla, la etiqueta sigue sirviendo con el número de guía.
  }

  top = barTop - qrSize - 4;
  text(x1, top - 3.6, 5.4, 'F1', MUTED, 'Escanea el QR para rastrear el envío', { align: 'right', spacing: 0.08 });
  top -= 3.6 + 9;

  // Datos del envío (dos columnas, etiqueta a la izquierda y valor a la derecha).
  const meta = [
    ['Fecha', fecha(g.creado)],
    ['Entrega estimada', fecha(g.eta)],
    ['Peso / medidas', g.peso || '—'],
    ['Contenido', g.items || '—'],
    ['Valor declarado', money(g.valor)],
    ['Estado', g.estado || '—']
  ];
  const filaAlto = 11.5;
  meta.forEach((par, idx) => {
    const fila = Math.floor(idx / 2);
    const px = idx % 2 === 0 ? x0 : cx2;
    const y = top - fila * filaAlto - 4.4;
    const [etiqueta, valor] = par;
    const etiquetaTxt = etiqueta.toUpperCase();
    text(px, y, 5.6, 'F1', GOLD_TEXT, etiquetaTxt, { spacing: 0.12 });
    const libre = Math.max(24, colW - measure(etiquetaTxt, 5.6, { spacing: 0.12 }) - 6);
    // Si el valor no cabe, se reduce un poco la letra en vez de cortarlo.
    let tam = 6.2;
    let valorTxt = latin(valor);
    while (tam > 4.8 && measure(valorTxt, tam, { bold: true }) > libre) tam -= 0.2;
    if (measure(valorTxt, tam, { bold: true }) > libre) valorTxt = fitText(valorTxt, libre, tam, { bold: true });
    text(px + colW, y, tam, 'F2', INK, valorTxt, { align: 'right', bold: true });
    line(px, y - 3, px + colW, y - 3, 0.34, GOLD_LIGHT);
  });
  top -= Math.ceil(meta.length / 2) * filaAlto;

  // Firmas y pie (anclados al borde inferior).
  const footY = PAD.b;
  text(x0, footY, 5.2, 'F1', MUTED, latin(g.numero || '').toUpperCase(), { spacing: 0.12 });
  const pie = 'fundaserinco.com · ' + (origen.email || '');
  text(x1, footY, 5.2, 'F1', MUTED, fitText(pie, inner - 40, 5.2, { spacing: 0.12 }), { align: 'right', spacing: 0.12 });

  const signY = footY + 18;
  const halfW = (inner - 20) / 2;
  [[x0, 'FIRMA ORIGEN'], [cx2, 'RECIBIDO POR']].forEach(([px, etiqueta]) => {
    line(px, signY, px + halfW, signY, 0.57, SIGN);
    text(px, signY - 6.5, 5.6, 'F1', SIGN, etiqueta, { spacing: 0.14 });
  });

  const content = Buffer.from(ops.join('\n'), 'latin1');

  // Objetos de imagen (RGB + máscara de transparencia) para los logos.
  const imageObjects = [];
  let siguiente = 9;
  const referencias = imagenes.map((img) => {
    const numero = siguiente;
    siguiente += img.alpha ? 2 : 1;
    imageObjects.push({ numero, img, smask: img.alpha ? numero + 1 : 0 });
    return { name: img.name, numero };
  });
  const xobjectDict = referencias.length
    ? ' /XObject << ' + referencias.map((r) => '/' + r.name + ' ' + r.numero + ' 0 R').join(' ') + ' >>'
    : '';
  const fontsDict = ' /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R /F4 8 0 R >>';

  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources <<' + fontsDict + xobjectDict + ' >> /Contents 4 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'
  ];

  const chunks = [];
  let offset = 0;
  const push = (buf) => { chunks.push(buf); offset += buf.length; };
  push(Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1'));

  const offsets = [];
  const pushObject = (numero, cuerpo) => {
    offsets.push({ numero, offset });
    push(Buffer.from(numero + ' 0 obj\n', 'latin1'));
    push(cuerpo);
    push(Buffer.from('\nendobj\n', 'latin1'));
  };

  objs.forEach((obj, idx) => {
    if (idx === 3) {
      pushObject(idx + 1, Buffer.concat([
        Buffer.from('<< /Length ' + content.length + ' >>\nstream\n', 'latin1'),
        content,
        Buffer.from('\nendstream', 'latin1')
      ]));
    } else {
      pushObject(idx + 1, Buffer.from(obj, 'latin1'));
    }
  });

  imageObjects.forEach((item) => {
    const { numero, img, smask } = item;
    const smaskRef = smask ? ' /SMask ' + smask + ' 0 R' : '';
    pushObject(numero, Buffer.concat([
      Buffer.from('<< /Type /XObject /Subtype /Image /Width ' + img.width + ' /Height ' + img.height +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode' + smaskRef +
        ' /Length ' + img.rgb.length + ' >>\nstream\n', 'latin1'),
      img.rgb,
      Buffer.from('\nendstream', 'latin1')
    ]));
    if (smask && img.alpha) {
      pushObject(smask, Buffer.concat([
        Buffer.from('<< /Type /XObject /Subtype /Image /Width ' + img.width + ' /Height ' + img.height +
          ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ' + img.alpha.length +
          ' >>\nstream\n', 'latin1'),
        img.alpha,
        Buffer.from('\nendstream', 'latin1')
      ]));
    }
  });

  const totalObjetos = objs.length + imageObjects.reduce((n, item) => n + (item.smask ? 2 : 1), 0);
  const xrefStart = offset;
  let xref = 'xref\n0 ' + (totalObjetos + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= totalObjetos; i++) {
    const found = offsets.find((o) => o.numero === i);
    xref += String(found ? found.offset : 0).padStart(10, '0') + ' 00000 n \n';
  }
  push(Buffer.from(xref, 'latin1'));
  push(Buffer.from('trailer\n<< /Size ' + (totalObjetos + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefStart + '\n%%EOF\n', 'latin1'));

  return Buffer.concat(chunks);
}

module.exports = { buildGuidePdf, code128Codes };
