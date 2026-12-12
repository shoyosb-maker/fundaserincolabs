'use strict';

/**
 * Voz con Qwen (Alibaba Model Studio): transcripción (ASR) y síntesis (TTS).
 *
 * Ambas APIs viven bajo /api/v1/services y usan la misma clave que el resto
 * de Qwen. El host se puede cambiar en Ajustes por si la cuenta usa un
 * workspace propio (algo.ap-southeast-1.maas.aliyuncs.com).
 */

const DEFAULT_HOST = 'dashscope-intl.aliyuncs.com';
const DEFAULT_ASR = 'qwen-audio-3.1-asr-flash';
const DEFAULT_TTS = 'qwen-audio-3.1-tts-flash';
const DEFAULT_VOICE = 'longanhuan_v3.1';

function hostOf(host) {
  return String(host || DEFAULT_HOST).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

function apiBase(host) {
  return 'https://' + hostOf(host) + '/api/v1';
}

function formatOf(mime, ext) {
  const m = String(mime || '').toLowerCase();
  if (m.indexOf('webm') >= 0) return 'webm';
  if (m.indexOf('ogg') >= 0) return 'ogg';
  if (m.indexOf('opus') >= 0) return 'opus';
  if (m.indexOf('mpeg') >= 0 || m.indexOf('mp3') >= 0) return 'mp3';
  if (m.indexOf('wav') >= 0) return 'wav';
  if (m.indexOf('flac') >= 0) return 'flac';
  if (m.indexOf('mp4') >= 0 || m.indexOf('m4a') >= 0 || m.indexOf('aac') >= 0) return 'm4a';
  if (m.indexOf('amr') >= 0) return 'amr';
  const e = String(ext || '').toLowerCase();
  if (['webm', 'weba'].includes(e)) return 'webm';
  if (['ogg', 'oga'].includes(e)) return 'ogg';
  if (e === 'opus') return 'opus';
  if (['mp3', 'mpeg'].includes(e)) return 'mp3';
  if (e === 'wav') return 'wav';
  if (e === 'flac') return 'flac';
  if (['m4a', 'mp4', 'aac'].includes(e)) return 'm4a';
  if (e === 'amr') return 'amr';
  return '';
}

function mimeFor(format) {
  if (format === 'mp3') return 'audio/mpeg';
  if (format === 'ogg') return 'audio/ogg';
  if (format === 'm4a') return 'audio/mp4';
  if (format === 'amr') return 'audio/amr';
  return 'audio/wav';
}

async function postJson(url, apiKey, body, timeout) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout || 60000)
    });
  } catch (err) {
    const msg = String((err && err.message) || err);
    throw new Error(/timeout|abort/i.test(msg)
      ? 'Qwen tardó demasiado en responder.'
      : 'No se pudo conectar con Qwen: ' + msg);
  }
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (err) { data = null; }
  if (!res.ok) {
    const detalle = (data && (data.message || (data.error && data.error.message))) || raw.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error('La clave de Qwen no es válida o no tiene permisos (' + res.status + ').');
    if (res.status === 429) throw new Error('Límite de uso de Qwen alcanzado (429). Espera un momento.');
    throw new Error('Qwen respondió ' + res.status + ': ' + detalle);
  }
  if (!data) throw new Error('Qwen devolvió una respuesta no válida.');
  return data;
}

/** Texto de la respuesta multimodal (cambia de forma según el modelo). */
function extractText(data) {
  const out = (data && data.output) || {};
  if (typeof out.text === 'string' && out.text.trim()) return out.text.trim();
  const choices = Array.isArray(out.choices) ? out.choices : [];
  for (const c of choices) {
    const content = c && c.message && c.message.content;
    if (typeof content === 'string' && content.trim()) return content.trim();
    if (Array.isArray(content)) {
      const texto = content.map((p) => (p && (p.text || (p.text_content))) || '').join(' ').trim();
      if (texto) return texto;
    }
  }
  if (typeof data.text === 'string' && data.text.trim()) return data.text.trim();
  return '';
}

/**
 * Transcribe un audio con Qwen ASR.
 * Devuelve { ok, texto } o lanza un error con el motivo.
 */
async function transcribe(opts) {
  const o = opts || {};
  if (!o.apiKey) throw new Error('Falta la clave de Qwen para transcribir audios.');
  if (!o.buffer || !o.buffer.length) throw new Error('El audio está vacío.');

  // Qwen exige parameters.format; si no reconocemos el formato se manda mp3,
  // que el servicio acepta porque detecta el contenido real del archivo.
  const format = formatOf(o.mime, o.ext) || 'mp3';
  const input = {
    messages: [{
      role: 'user',
      content: [{
        type: 'input_audio',
        input_audio: {
          data: 'data:' + (o.mime || mimeFor(format)) + ';base64,' + Buffer.from(o.buffer).toString('base64')
        }
      }]
    }]
  };
  const body = { model: o.model || DEFAULT_ASR, input, parameters: { format } };

  const data = await postJson(apiBase(o.host) + '/services/aigc/multimodal-generation/generation', o.apiKey, body, o.timeout);
  const texto = extractText(data);
  if (!texto) throw new Error('Qwen no devolvió texto para ese audio.');
  return { ok: true, texto };
}

/**
 * Convierte texto en voz con Qwen TTS y devuelve el audio en memoria.
 * Devuelve { ok, buffer, mime, format }.
 */
async function synthesize(opts) {
  const o = opts || {};
  if (!o.apiKey) throw new Error('Falta la clave de Qwen para generar voz.');
  const texto = String(o.text || '').trim();
  if (!texto) throw new Error('Falta el texto para el audio.');
  const format = ['wav', 'mp3', 'ogg'].includes(String(o.format)) ? String(o.format) : 'wav';

  const body = {
    model: o.model || DEFAULT_TTS,
    input: {
      text: texto.slice(0, 2000),
      voice: o.voice || DEFAULT_VOICE,
      format,
      sample_rate: 24000
    }
  };
  const data = await postJson(apiBase(o.host) + '/services/audio/tts/SpeechSynthesizer', o.apiKey, body, o.timeout);
  const audio = (data && data.output && data.output.audio) || {};
  const url = audio.url || '';
  const base64 = audio.data || audio.base64 || '';

  let buffer = null;
  if (base64) {
    buffer = Buffer.from(String(base64).replace(/^data:[^,]+,/, ''), 'base64');
  } else if (url) {
    let res;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    } catch (err) {
      throw new Error('No se pudo descargar el audio generado: ' + ((err && err.message) || err));
    }
    if (!res.ok) throw new Error('No se pudo descargar el audio generado (' + res.status + ').');
    buffer = Buffer.from(await res.arrayBuffer());
  }
  if (!buffer || !buffer.length) throw new Error('Qwen no devolvió audio.');

  return { ok: true, buffer, mime: mimeFor(format), format };
}

module.exports = { transcribe, synthesize, hostOf, apiBase, formatOf, DEFAULT_ASR, DEFAULT_TTS, DEFAULT_VOICE };
