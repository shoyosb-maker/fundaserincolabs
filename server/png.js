'use strict';

/**
 * Lector mínimo de PNG (8 bits, sin entrelazado) para incrustar logos en el
 * PDF de la guía sin dependencias externas. Devuelve los píxeles ya separados
 * en RGB y alfa, comprimidos con Flate para usarlos como XObject de PDF.
 */

const fs = require('node:fs');
const zlib = require('node:zlib');

const CACHE = new Map();

function unfilter(raw, width, height, channels) {
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const line = raw.subarray(pos, pos + stride);
    pos += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= channels ? prev[i - channels] : 0;
      let v = line[i];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        v = (v + pr) & 255;
      }
      cur[i] = v;
    }
  }
  return out;
}

function readPng(buffer) {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('No es un PNG');
  let pos = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  const idat = [];
  while (pos + 8 <= buffer.length) {
    const len = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  if (!width || !height) throw new Error('PNG sin cabecera');
  if (depth !== 8) throw new Error('PNG con profundidad no soportada');
  if (interlace !== 0) throw new Error('PNG entrelazado no soportado');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error('PNG con color no soportado');
  if (colorType === 3 && !palette) throw new Error('PNG con paleta vacía');
  return { width, height, channels, colorType, palette, data: unfilter(zlib.inflateSync(Buffer.concat(idat)), width, height, channels) };
}

/** Deja RGB + alfa listos como XObject de PDF (Flate). */
function loadImage(file) {
  const st = fs.statSync(file);
  const key = file + ':' + st.mtimeMs;
  if (CACHE.has(key)) return CACHE.get(key);
  const png = readPng(fs.readFileSync(file));
  const { width, height, channels, colorType, palette, data } = png;
  const rgb = Buffer.alloc(width * height * 3);
  const alpha = colorType === 6 || colorType === 4 ? Buffer.alloc(width * height, 255) : null;
  for (let i = 0, p = 0; i < width * height; i++) {
    let r;
    let g;
    let b;
    if (colorType === 6) { r = data[i * 4]; g = data[i * 4 + 1]; b = data[i * 4 + 2]; alpha[i] = data[i * 4 + 3]; }
    else if (colorType === 4) { r = g = b = data[i * 2]; alpha[i] = data[i * 2 + 1]; }
    else if (colorType === 2) { r = data[i * 3]; g = data[i * 3 + 1]; b = data[i * 3 + 2]; }
    else if (colorType === 0) { r = g = b = data[i]; }
    else { const idx = data[i] * 3; r = palette[idx]; g = palette[idx + 1]; b = palette[idx + 2]; }
    rgb[p++] = r; rgb[p++] = g; rgb[p++] = b;
  }
  const img = {
    width,
    height,
    rgb: zlib.deflateSync(rgb, { level: 9 }),
    alpha: alpha ? zlib.deflateSync(alpha, { level: 9 }) : null
  };
  CACHE.set(key, img);
  return img;
}

module.exports = { loadImage, readPng };
