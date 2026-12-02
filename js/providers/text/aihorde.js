import { fetchWithTimeout, sleep } from '../../utils.js';
import { ProviderError } from '../registry.js';

const DEFAULT_BASE_URL = 'https://aihorde.net/api/v2';
const CLIENT_AGENT = 'StoryEngine:1.0:giuseppelaro44-max';
const POLL_INTERVAL_MS = 2500;
const MODELS_CACHE_TTL_MS = 120000;

const FALLBACK_TEXT_MODELS = [
  'koboldcpp/G4-MeroMero-26B-A4B-it-uncensored-heretic',
  'aphrodite/TheDrummer/Skyfall-31B-v4.2',
  'Qwen/Qwen3.8-Flash-Next',
  'koboldcpp/L3-8B-Stheno-v3.2',
  'koboldcpp/Pantheon-Proto-RP-1.8-30B-A3B',
  'koboldcpp/mini-magnum-12b-v1.1',
];

const PREFERRED_TEXT_PATTERNS = [
  /meromero/i,
  /skyfall/i,
  /stheno/i,
  /pantheon/i,
  /magnum/i,
  /rocinante/i,
  /uncensored|heretic|dark|erotica|rp/i,
  /qwen3\.8|qwen/i,
  /llama-3\.3|mistral|gemma-4-26b|gemma-4-31b/i,
];

let cachedModels = null;
let cachedAt = 0;

/**
 * Resolves an AI Horde API key; uses the public anonymous key ('0000000000')
 * when blank or when a Pollinations/OpenAI key is accidentally present.
 * @param {string} rawKey
 * @returns {string}
 */
export function resolveHordeKey(rawKey) {
  const clean = String(rawKey || '').trim();
  if (!clean || /^(pk_|sk_|sk-)/.test(clean)) {
    return '0000000000';
  }
  return clean;
}

function isTinyTextModel(name) {
  return /\b(0\.5b|0\.8b|1b|1\.5b|1\.7b|2b|3b|e4b)\b/i.test(name);
}

function scoreTextModel(m) {
  const online = (m.count || 0) > 0;
  if (!online) return 1000;
  const name = m.name || '';
  if (/guard|judge|moderation/i.test(name)) return 900;
  if (isTinyTextModel(name)) return 500 + (m.eta || 0);
  const prefIdx = PREFERRED_TEXT_PATTERNS.findIndex((re) => re.test(name));
  const prefScore = prefIdx >= 0 ? prefIdx * 15 : 220;
  const etaPenalty = Math.min(200, Number(m.eta) || 0);
  return prefScore + etaPenalty - Math.min(20, (m.count || 0) * 3);
}

function normalizeHordeTextModel(raw) {
  const id = String(raw?.name || '').trim();
  const count = Number(raw?.count || 0);
  const eta = Number(raw?.eta || 0);
  const maxCtx = Number(raw?.max_context_length || 4096);
  const statusTag = count > 0 ? `${count} worker · ~${eta}s` : 'offline';
  return {
    id,
    title: `${id} (${statusTag})`,
    paid_only: false,
    community: false,
    health: count > 0 ? 'healthy' : 'down',
    count,
    eta,
    max_context_length: maxCtx,
    supported_parameters: ['temperature', 'max_tokens'],
  };
}

/**
 * Fetches online text models from AI Horde (free, uncensored community workers).
 */
export async function fetchHordeTextModels({ forceRefresh = false, baseUrl = DEFAULT_BASE_URL, signal } = {}) {
  if (cachedModels && !forceRefresh && (Date.now() - cachedAt) < MODELS_CACHE_TTL_MS) {
    return cachedModels;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ProviderError('offline', 'Device is offline');
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/status/models?type=text&model_state=known`;
  let res;
  try {
    res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { 'Client-Agent': CLIENT_AGENT },
      signal,
    }, 15000);
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    if (err?.name === 'TimeoutError') throw new ProviderError('timeout', 'AI Horde models timeout');
    throw new ProviderError('network', err?.message || 'Network error');
  }

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new ProviderError(res.status === 429 ? 'rate' : 'server', `HTTP ${res.status}`, { status: res.status, detail: txt });
  }

  const rawList = await res.json();
  const sorted = (Array.isArray(rawList) ? rawList : [])
    .filter((m) => m?.name)
    .sort((a, b) => scoreTextModel(a) - scoreTextModel(b))
    .map(normalizeHordeTextModel);

  cachedModels = sorted;
  cachedAt = Date.now();
  return sorted;
}

function formatChatMlPrompt(messages, jsonPrefill) {
  const parts = [];
  for (const m of messages || []) {
    const role = m.role === 'system' || m.role === 'assistant' ? m.role : 'user';
    parts.push(`<|im_start|>${role}\n${String(m.content || '')}<|im_end|>`);
  }
  parts.push(`<|im_start|>assistant\n${jsonPrefill ? '{' : ''}`);
  return parts.join('\n');
}

function mapHordeHttpError(status, rawText) {
  let msg = rawText;
  let rc = '';
  try {
    const parsed = JSON.parse(rawText);
    msg = parsed?.message || rawText;
    rc = parsed?.rc || '';
  } catch {
    // ignore
  }
  if (status === 401) return new ProviderError('auth', msg || 'Invalid AI Horde API key', { status, detail: msg });
  if (status === 402 || status === 403) {
    if (/kudos/i.test(msg) || /kudos/i.test(rc)) {
      return new ProviderError('quota', msg || 'Kudos limit reached', { status, detail: msg });
    }
    return new ProviderError('auth', msg || 'Access denied', { status, detail: msg });
  }
  if (status === 429) return new ProviderError('rate', msg || 'Rate limited', { status, detail: msg });
  if (status >= 500) return new ProviderError('server', msg || `Server error (${status})`, { status, detail: msg });
  return new ProviderError('bad_response', msg || `HTTP ${status}`, { status, detail: msg });
}

function cancelJob(statusUrl, headers) {
  fetch(statusUrl, { method: 'DELETE', headers }).catch(() => {});
}

function stripTrailingStopTokens(text) {
  return String(text || '')
    .replace(/(<\|im_end\|>|<\|eot_id\|>|<\|end\|>|<\/s>)\s*$/g, '')
    .trim();
}

export async function generateText({
  messages,
  model = 'auto',
  temperature = 0.9,
  maxTokens = 512,
  jsonMode = true,
  apiKey = '',
  baseUrl = DEFAULT_BASE_URL,
  timeoutMs = 180000,
  signal,
} = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ProviderError('offline', 'Device is offline');
  }

  const root = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const hordeKey = resolveHordeKey(apiKey);
  const headers = {
    'Content-Type': 'application/json',
    'Client-Agent': CLIENT_AGENT,
    apikey: hordeKey,
  };

  let modelsList;
  if (!model || model === 'auto') {
    try {
      const available = await fetchHordeTextModels({ baseUrl: root, signal });
      modelsList = available
        .filter((m) => m.health === 'healthy' && !isTinyTextModel(m.id) && !/guard/i.test(m.id))
        .slice(0, 6)
        .map((m) => m.id);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      modelsList = [];
    }
    if (!modelsList.length) modelsList = [...FALLBACK_TEXT_MODELS];
  } else {
    modelsList = [model];
  }

  const useJsonPrefill = Boolean(jsonMode);
  const safeMaxLen = Math.min(Math.max(Number(maxTokens) || 512, 64), 512);
  const body = {
    prompt: formatChatMlPrompt(messages, useJsonPrefill),
    params: {
      max_length: safeMaxLen,
      max_context_length: 4096,
      temperature: Number.isFinite(Number(temperature)) ? Number(temperature) : 0.9,
      rep_pen: 1.08,
      stop_sequence: ['<|im_end|>', '<|eot_id|>', '</s>'],
    },
    models: modelsList,
    trusted_workers: false,
    slow_workers: true,
  };

  let submitRes;
  try {
    submitRes = await fetchWithTimeout(`${root}/generate/text/async`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    }, 25000);
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    if (err?.name === 'TimeoutError') throw new ProviderError('timeout', 'AI Horde submit timed out');
    throw new ProviderError('network', err?.message || 'Network error', { detail: String(err) });
  }

  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    throw mapHordeHttpError(submitRes.status, errText);
  }

  const submitData = await submitRes.json();
  const jobId = submitData?.id;
  if (!jobId) {
    throw new ProviderError('bad_response', 'Missing AI Horde job ID');
  }

  const statusUrl = `${root}/generate/text/status/${jobId}`;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      await sleep(POLL_INTERVAL_MS, signal);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        cancelJob(statusUrl, headers);
      }
      throw err;
    }

    let pollRes;
    try {
      pollRes = await fetchWithTimeout(statusUrl, { method: 'GET', headers, signal }, 15000);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        cancelJob(statusUrl, headers);
        throw err;
      }
      if (err?.name === 'TimeoutError') continue;
      throw new ProviderError('network', err?.message || 'Network error');
    }

    if (!pollRes.ok) {
      const errText = await pollRes.text().catch(() => '');
      if (pollRes.status >= 500) continue;
      throw mapHordeHttpError(pollRes.status, errText);
    }

    const status = await pollRes.json();
    if (status?.faulted) {
      throw new ProviderError('server', 'AI Horde worker failed during text generation');
    }
    if (status?.done) {
      const genText = stripTrailingStopTokens(status?.generations?.[0]?.text || '');
      if (!genText) {
        throw new ProviderError('bad_response', 'AI Horde returned empty text');
      }
      if (useJsonPrefill && !genText.startsWith('{')) {
        return `{${genText}`;
      }
      return genText;
    }
  }

  cancelJob(statusUrl, headers);
  throw new ProviderError('timeout', 'AI Horde text generation timed out');
}

export const aiHordeTextProvider = {
  id: 'aihorde',
  generateText,
};
