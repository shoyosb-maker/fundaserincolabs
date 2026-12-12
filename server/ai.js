'use strict';

/**
 * Capa de IA: proveedores (OpenAI, DeepSeek, Anthropic), elección automática
 * de modelo y bucle de agente con herramientas.
 *
 * Las claves viven en la tabla settings de SQLite; nunca en el repositorio.
 */

const TIMEOUT_MS = 45000;
const MAX_STEPS = 5;

/**
 * Qwen (Model Studio) tiene un servidor por tipo de plan y la clave solo
 * funciona en el suyo: el plan de pago por uso (sk-…) en dashscope-intl y
 * los planes de suscripción (sk-sp-…) en token-plan o coding-intl.
 */
const QWEN_BASE = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
const QWEN_BASE_TOKEN = 'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1';
const QWEN_BASE_CODING = 'https://coding-intl.dashscope.aliyuncs.com/compatible-mode/v1';

/** Servidor de Qwen: el guardado en Ajustes manda; si no, se deduce de la clave. */
function qwenBase(apiKey, override) {
  const manual = String(override || '').trim().replace(/\/+$/, '');
  if (manual) return manual;
  if (/^sk-sp-/.test(String(apiKey || '').trim())) return QWEN_BASE_TOKEN;
  return QWEN_BASE;
}

const PROVIDERS = {
  deepseek: {
    label: 'DeepSeek',
    kind: 'openai',
    url: 'https://api.deepseek.com/chat/completions',
    keySetting: 'ai_key_deepseek',
    fast: 'deepseek-chat',
    smart: 'deepseek-chat',
    caps: { vision: false, pdf: false },
    note: 'deepseek-reasoner no admite herramientas; el agente usa deepseek-chat.'
  },
  openai: {
    label: 'OpenAI',
    kind: 'openai',
    url: 'https://api.openai.com/v1/chat/completions',
    keySetting: 'ai_key_openai',
    fast: 'gpt-4o-mini',
    smart: 'gpt-4o',
    caps: { vision: true, pdf: false },
    note: 'gpt-4o-mini para respuestas rápidas y gpt-4o para análisis.'
  },
  anthropic: {
    label: 'Anthropic',
    kind: 'anthropic',
    url: 'https://api.anthropic.com/v1/messages',
    keySetting: 'ai_key_anthropic',
    fast: 'claude-3-5-haiku-latest',
    smart: 'claude-3-5-sonnet-latest',
    caps: { vision: true, pdf: true },
    note: 'Haiku para lo rápido y Sonnet para análisis; además lee PDF.'
  },
  kimi: {
    label: 'Kimi (Moonshot)',
    kind: 'openai',
    url: 'https://api.moonshot.ai/v1/chat/completions',
    keySetting: 'ai_key_kimi',
    fast: 'kimi-k3.1-pro-highspeed',
    smart: 'kimi-k3.1-pro',
    caps: { vision: true, pdf: false },
    note: 'K3.1 Pro: 1M de contexto y visión nativa; highspeed para respuestas rápidas.'
  },
  qwen: {
    label: 'Qwen (Alibaba)',
    kind: 'openai',
    url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
    keySetting: 'ai_key_qwen',
    fast: 'qwen3.8-flash',
    smart: 'qwen4-max',
    caps: { vision: true, pdf: false },
    note: 'Clave sk-… = pago por uso (dashscope-intl); sk-sp-… = suscripción (token-plan). Probar ajusta el servidor solo.'
  }
};

/** Tareas que se pueden mandar a un proveedor distinto. */
const TASKS = [
  { id: 'default', label: 'Conversación general', hint: 'El chat y el agente del CRM' },
  { id: 'fast', label: 'Respuestas rápidas', hint: 'Consultas cortas y acciones simples' },
  { id: 'smart', label: 'Análisis y razonamiento', hint: 'Informes, comparaciones, planeación' },
  { id: 'vision', label: 'Imágenes y bocetos', hint: 'Cuando el mensaje trae una imagen' },
  { id: 'audio', label: 'Audios y transcripción', hint: 'Qwen escucha primero; Whisper solo si Qwen falla' }
];

function providerList() {
  return Object.keys(PROVIDERS).map((key) => ({
    key,
    label: PROVIDERS[key].label,
    kind: PROVIDERS[key].kind,
    fast: PROVIDERS[key].fast,
    smart: PROVIDERS[key].smart,
    caps: PROVIDERS[key].caps || { vision: false, pdf: false },
    note: PROVIDERS[key].note || ''
  }));
}

/**
 * Proveedor para una tarea: el de la tarea si tiene clave; si no, el general;
 * si tampoco, el primero con clave. Nunca devuelve uno sin clave mientras
 * haya alguna disponible.
 */
function resolveProvider(routes, keysSet, task) {
  const r = routes || {};
  const keys = keysSet || {};
  const intentos = [task, 'default'].filter(Boolean);
  for (const name of intentos) {
    if (r[name] && PROVIDERS[r[name]] && keys[r[name]]) return r[name];
  }
  const conClave = Object.keys(PROVIDERS).find((k) => keys[k]);
  return conClave || 'deepseek';
}

const SMART_HINTS = /analiz|análisis|informe|reporte|estrategia|plan\b|planea|compara|por ?qu[eé]|explica|recomienda|prioriza|optimiza|predice|escenario|presupuesto|diagn[oó]stico|audita|revisa todo|resume/i;

/** Elige el nivel de modelo según la tarea (consumo de API controlado). */
function pickTier(text) {
  const prompt = String(text || '');
  if (prompt.length > 220) return 'smart';
  if (SMART_HINTS.test(prompt)) return 'smart';
  if ((prompt.match(/\?/g) || []).length > 1) return 'smart';
  if (/y luego|despu[eé]s de eso|paso a paso|varios pasos/i.test(prompt)) return 'smart';
  return 'fast';
}

function providerInfo(provider) {
  return PROVIDERS[provider] || PROVIDERS.deepseek;
}

function modelFor(provider, tier, overrides) {
  const info = providerInfo(provider);
  const o = overrides || {};
  if (tier === 'smart' && o.smart) return o.smart;
  if (tier === 'fast' && o.fast) return o.fast;
  return tier === 'smart' ? info.smart : info.fast;
}

function endpoint(provider, apiKey, baseUrl) {
  if (provider === 'qwen') return qwenBase(apiKey, baseUrl) + '/chat/completions';
  return providerInfo(provider).url;
}

async function postJson(url, headers, body) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (/timeout|abort/i.test(msg)) throw new Error('La IA tardó demasiado en responder. Intenta de nuevo.');
    throw new Error('No se pudo conectar con el proveedor de IA: ' + msg);
  }

  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (err) { data = null; }

  if (!res.ok) {
    const detail = (data && (data.error && (data.error.message || data.error.type)))
      || (data && data.message) || raw.slice(0, 200);
    if (res.status === 401 || res.status === 403) {
      throw new Error('La API key de la IA no es válida o no tiene permisos (' + res.status + ')' +
        (detail ? ': ' + detail : '.'));
    }
    if (res.status === 402) throw new Error('La cuenta de IA no tiene saldo disponible (402).');
    if (res.status === 429) throw new Error('Límite de uso de la IA alcanzado (429). Espera un momento.');
    throw new Error('Error ' + res.status + ' del proveedor de IA: ' + detail);
  }
  if (!data) throw new Error('El proveedor de IA devolvió una respuesta no válida.');
  return data;
}

/* ------------------------------------------------------------------ */
/* Formatos por proveedor                                             */
/* ------------------------------------------------------------------ */

function toOpenAiTools(tools) {
  return (tools || []).map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters || { type: 'object', properties: {} } }
  }));
}

function toAnthropicTools(tools) {
  return (tools || []).map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters || { type: 'object', properties: {} }
  }));
}

/** Una llamada al modelo. Devuelve texto, herramientas pedidas y el mensaje nativo. */
async function callModel({ provider, apiKey, model, system, messages, tools, baseUrl }) {
  const info = providerInfo(provider);
  const apiTools = tools && tools.length ? tools : [];

  if (info.kind === 'anthropic') {
    const body = {
      model,
      max_tokens: 1200,
      system,
      messages,
      temperature: 0.3
    };
    if (apiTools.length) body.tools = toAnthropicTools(apiTools);
    const data = await postJson(info.url, {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    }, body);

    const blocks = Array.isArray(data.content) ? data.content : [];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    const toolCalls = blocks.filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: b.id, name: b.name, args: b.input || {} }));
    return {
      text,
      toolCalls,
      assistant: { role: 'assistant', content: blocks },
      usage: data.usage || null
    };
  }

  const body = { model, messages: [{ role: 'system', content: system }].concat(messages), temperature: 0.3 };
  if (apiTools.length) {
    body.tools = toOpenAiTools(apiTools);
    body.tool_choice = 'auto';
  }
  const data = await postJson(endpoint(provider, apiKey, baseUrl), {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + apiKey
  }, body);

  const choice = (data.choices && data.choices[0]) || {};
  const message = choice.message || {};
  const toolCalls = (message.tool_calls || []).map((c) => {
    let args = {};
    try { args = c.function && c.function.arguments ? JSON.parse(c.function.arguments) : {}; } catch (err) { args = {}; }
    return { id: c.id, name: c.function && c.function.name, args };
  });
  return {
    text: String(message.content || '').trim(),
    toolCalls,
    assistant: { role: 'assistant', content: message.content || '', tool_calls: message.tool_calls || undefined },
    usage: data.usage || null
  };
}

function toProviderMessages(provider, messages) {
  const info = providerInfo(provider);
  return (messages || []).map((m) => {
    if (!Array.isArray(m.content)) return { role: m.role, content: m.content };
    if (info.kind === 'anthropic') {
      const blocks = m.content.map((part) => {
        if (!part) return null;
        if (part.type === 'text') return { type: 'text', text: String(part.text || '') };
        if (part.type === 'image') return { type: 'image', source: { type: 'base64', media_type: part.mime, data: part.base64 } };
        if (part.type === 'document') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: part.base64 } };
        return null;
      }).filter(Boolean);
      return { role: m.role, content: blocks };
    }
    const parts = m.content.map((part) => {
      if (!part) return null;
      if (part.type === 'text') return { type: 'text', text: String(part.text || '') };
      if (part.type === 'image') return { type: 'image_url', image_url: { url: 'data:' + part.mime + ';base64,' + part.base64 } };
      return null;
    }).filter(Boolean);
    return { role: m.role, content: parts };
  });
}

/** Texto plano de un mensaje (para elegir el nivel de modelo). */
function messageText(content) {
  if (Array.isArray(content)) {
    return content.filter((p) => p && p.type === 'text').map((p) => p.text).join(' ');
  }
  return String(content || '');
}

/**
 * Bucle de agente: habla con el modelo y ejecuta las herramientas que pida.
 * `executeTool(name, args)` devuelve un objeto serializable.
 */
async function runAgent({ provider, apiKey, model, system, history, tools, executeTool, baseUrl }) {
  const info = providerInfo(provider);
  const steps = [];
  let messages = toProviderMessages(provider, history);
  let text = '';
  let usage = { prompt: 0, completion: 0 };

  for (let step = 0; step < MAX_STEPS; step++) {
    const result = await callModel({ provider, apiKey, model, system, messages, tools, baseUrl });
    if (result.usage) {
      usage.prompt += Number(result.usage.prompt_tokens || result.usage.input_tokens || 0);
      usage.completion += Number(result.usage.completion_tokens || result.usage.output_tokens || 0);
    }
    if (!result.toolCalls.length) {
      text = result.text;
      break;
    }

    if (info.kind === 'anthropic') {
      messages.push({ role: 'assistant', content: result.assistant.content });
      const toolResults = [];
      for (const call of result.toolCalls) {
        const output = await executeTool(call.name, call.args);
        steps.push({ name: call.name, args: call.args, result: output });
        toolResults.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: JSON.stringify(output).slice(0, 6000)
        });
      }
      messages.push({ role: 'user', content: toolResults });
    } else {
      messages.push(result.assistant);
      for (const call of result.toolCalls) {
        const output = await executeTool(call.name, call.args);
        steps.push({ name: call.name, args: call.args, result: output });
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(output).slice(0, 6000)
        });
      }
    }

    if (step === MAX_STEPS - 1) text = result.text || 'Ejecuté varias acciones, pero no alcancé a resumirlas.';
  }

  if (!text && steps.length) {
    text = 'Listo: ' + steps.map((s) => s.name).join(', ') + '.';
  }
  return { text: text || 'Sin respuesta del modelo.', steps, usage };
}

module.exports = {
  PROVIDERS,
  providerInfo,
  providerList,
  resolveProvider,
  TASKS,
  pickTier,
  modelFor,
  endpoint,
  qwenBase,
  QWEN_BASE,
  QWEN_BASE_TOKEN,
  QWEN_BASE_CODING,
  runAgent,
  callModel,
  messageText
};
