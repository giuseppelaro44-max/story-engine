import { CONFIG } from '../../config.js';
import { getSettings } from '../settings.js';
import { escapeHtml, fetchWithTimeout, sleep } from '../utils.js';
import { aiHordeImageProvider, fetchHordeImageModels } from './image/aihorde.js';
import { pollinationsImageProvider } from './image/pollinations.js';
import { aiHordeTextProvider, fetchHordeTextModels } from './text/aihorde.js';
import { mapHttpError, openaiCompatTextProvider } from './text/openaiCompat.js';
import { pollinationsTextProvider } from './text/pollinations.js';

const POLLINATIONS_MODELS_ENDPOINT = 'https://gen.pollinations.ai/v1/models';

const RETRYABLE_KINDS = new Set(['rate', 'server', 'timeout']);

/** @type {Map<string, { text?: Array<object>, image?: Array<object> }>} */
const modelsCache = new Map();

export class ProviderError extends Error {
  /**
   * @param {'auth'|'quota'|'rate'|'server'|'timeout'|'network'|'offline'|'bad_response'} kind
   * @param {string|{status?:number, detail?:string, message?:string}} [messageOrOpts]
   * @param {{status?:number, detail?:string}} [opts]
   */
  constructor(kind, messageOrOpts, opts = {}) {
    const isObj = messageOrOpts && typeof messageOrOpts === 'object';
    const resolvedOpts = isObj ? messageOrOpts : opts;
    const message = isObj
      ? (messageOrOpts.message || `ProviderError: ${kind}`)
      : (messageOrOpts || `ProviderError: ${kind}`);
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.status = resolvedOpts?.status ?? 0;
    this.detail = resolvedOpts?.detail ?? '';
  }
}

/**
 * Returns true when running in deterministic mock mode (`?mock=1` or `settings.mockMode === true`).
 * @returns {boolean}
 */
export function isMockMode() {
  if (typeof location !== 'undefined') {
    try {
      if (new URLSearchParams(location.search).get('mock') === '1') {
        return true;
      }
    } catch {
      // Ignore malformed location.search
    }
  }
  return getSettings().mockMode === true;
}

/**
 * Retries an async operation only on transient ProviderErrors ('rate' | 'server' | 'timeout'),
 * using exponential backoff with jitter and honoring AbortSignal.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{max?:number, baseDelayMs?:number, signal?:AbortSignal, onRetry?:Function}} [opts]
 * @returns {Promise<T>}
 */
export async function withRetry(fn, { max = 2, baseDelayMs = 1500, signal, onRetry } = {}) {
  for (let attempt = 0; attempt <= max; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fn();
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw err;
      }
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const isRetryable = err instanceof ProviderError && RETRYABLE_KINDS.has(err.kind);
      if (!isRetryable || attempt >= max) {
        throw err;
      }
      const exp = baseDelayMs * Math.pow(2, attempt);
      const delayMs = Math.max(1, Math.round(exp * (0.8 + Math.random() * 0.4)));
      onRetry?.({ attempt: attempt + 1, max, delayMs, error: err });
      await sleep(delayMs, signal);
    }
  }
}

function isImageModel(raw) {
  if (raw?.type === 'image') return true;
  if (raw?.type === 'text' || raw?.type === 'chat') return false;

  const outMods = raw?.output_modalities || raw?.modalities?.output;
  if (Array.isArray(outMods)) {
    return outMods.includes('image') && !outMods.includes('text');
  }

  const id = String(raw?.id || raw?.name || '');
  return /\b(flux|imagen|seedream|kontext|gptimage|nanobanana|zimage|sdxl|dall-e)\b/i.test(id);
}

function normalizeModelRecord(raw) {
  const id = String(raw?.id || raw?.name || '').trim();
  const title = String(raw?.title || raw?.description || raw?.name || id).trim();
  const health = (raw?.health && typeof raw.health === 'object')
    ? (raw.health.status ?? 'unknown')
    : (raw?.health ?? 'unknown');
  return {
    id,
    title,
    aliases: Array.isArray(raw?.aliases) ? [...raw.aliases] : [],
    paid_only: Boolean(raw?.paid_only ?? raw?.pricing?.paid_only),
    community: Boolean(raw?.community),
    health,
    supported_parameters: Array.isArray(raw?.supported_parameters)
      ? [...raw.supported_parameters]
      : [],
  };
}

function modelSortScore(m) {
  const paidScore = m.paid_only ? 4 : 0;
  const communityScore = m.community ? 2 : 0;
  const isHealthy = m.health === 'healthy' || m.health === true;
  const isUnhealthy = m.health === 'unhealthy' || m.health === 'down' || m.health === false;
  const healthScore = isHealthy ? 0 : (isUnhealthy ? 2 : 1);
  return paidScore + communityScore + healthScore;
}

function sortModels(list) {
  return [...list].sort((a, b) => {
    const diff = modelSortScore(a) - modelSortScore(b);
    if (diff !== 0) return diff;
    return a.title.localeCompare(b.title);
  });
}

function buildMockModels() {
  return {
    text: sortModels([
      {
        id: 'auto',
        title: 'Auto (migliori modelli RP online — 100% gratis, Mock)',
        aliases: [],
        paid_only: false,
        community: false,
        health: 'healthy',
        supported_parameters: ['temperature', 'max_tokens', 'response_format'],
      },
      {
        id: 'koboldcpp/G4-MeroMero-26B-A4B-it-uncensored-heretic',
        title: 'G4 MeroMero 26B Uncensored (Mock)',
        aliases: [],
        paid_only: false,
        community: false,
        health: 'healthy',
        supported_parameters: ['temperature', 'max_tokens'],
      },
    ]),
    image: sortModels([
      {
        id: 'auto',
        title: 'Auto (migliori modelli immagini online — 100% gratis, Mock)',
        aliases: [],
        paid_only: false,
        community: false,
        health: 'healthy',
        supported_parameters: ['width', 'height', 'seed'],
      },
      {
        id: 'Deliberate',
        title: 'Deliberate (Mock)',
        aliases: [],
        paid_only: false,
        community: false,
        health: 'healthy',
        supported_parameters: ['width', 'height', 'seed'],
      },
    ]),
  };
}

export function clearModelsCache() {
  modelsCache.clear();
}

async function fetchJsonModelsEndpoint(url, signal) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ProviderError('offline', 'Device is offline');
  }
  let res;
  try {
    res = await fetchWithTimeout(url, { method: 'GET', signal }, 15000);
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    if (err?.name === 'TimeoutError') {
      throw new ProviderError('timeout', 'Model list request timed out', { detail: err.message });
    }
    throw new ProviderError('network', err?.message || 'Network error', { detail: String(err) });
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw mapHttpError(res.status, errText);
  }
  try {
    return await res.json();
  } catch (err) {
    throw new ProviderError('bad_response', 'Invalid JSON from models endpoint', {
      status: res.status,
      detail: err?.message || '',
    });
  }
}

async function fetchPollinationsCatalog({ forceRefresh = false, signal } = {}) {
  const key = 'pollinations';
  if (modelsCache.has(key) && !forceRefresh) {
    return modelsCache.get(key);
  }
  const rawJson = await fetchJsonModelsEndpoint(POLLINATIONS_MODELS_ENDPOINT, signal);
  const rawList = Array.isArray(rawJson)
    ? rawJson
    : (Array.isArray(rawJson?.data) ? rawJson.data : []);
  const text = [];
  const image = [];
  for (const item of rawList) {
    const normalized = normalizeModelRecord(item);
    if (!normalized.id) continue;
    if (isImageModel(item)) image.push(normalized);
    else text.push(normalized);
  }
  const res = { text: sortModels(text), image: sortModels(image) };
  modelsCache.set(key, res);
  return res;
}

async function fetchOpenAiCompatTextCatalog({ baseUrl, forceRefresh = false, signal } = {}) {
  const root = String(baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const key = `openaiCompat:${root}`;
  if (modelsCache.has(key) && !forceRefresh) {
    return modelsCache.get(key);
  }
  const rawJson = await fetchJsonModelsEndpoint(`${root}/models`, signal);
  const rawList = Array.isArray(rawJson)
    ? rawJson
    : (Array.isArray(rawJson?.data) ? rawJson.data : []);
  const text = [];
  for (const item of rawList) {
    const id = String(item?.id || '').trim();
    if (!id) continue;
    const pricing = item?.pricing;
    const hasPricing = pricing && (pricing.prompt !== undefined || pricing.completion !== undefined);
    const isFree = hasPricing
      ? (String(pricing.prompt) === '0' && String(pricing.completion) === '0')
      : id.endsWith(':free');
    text.push({
      id,
      title: String(item?.name || id).trim(),
      aliases: [],
      paid_only: hasPricing ? !isFree : false,
      community: false,
      health: 'healthy',
      supported_parameters: Array.isArray(item?.supported_parameters) ? [...item.supported_parameters] : [],
    });
  }
  const sorted = sortModels(text);
  modelsCache.set(key, sorted);
  return sorted;
}

/**
 * Fetches and caches available text and image models for the active (or specified) providers.
 * @param {{forceRefresh?:boolean, textProvider?:string, imageProvider?:string, baseUrl?:string, signal?:AbortSignal}} [opts]
 * @returns {Promise<{text:Array<object>, image:Array<object>}>}
 */
export async function listModels({
  forceRefresh = false,
  textProvider,
  imageProvider,
  baseUrl,
  signal,
} = {}) {
  if (isMockMode()) {
    return buildMockModels();
  }
  const settings = getSettings();
  const txtProv = textProvider || settings.text?.provider || CONFIG.text.provider;
  const imgProv = imageProvider || settings.image?.provider || CONFIG.image.provider;
  const txtBaseUrl = baseUrl || settings.text?.baseUrl || CONFIG.text.baseUrl;

  let polCatalog = null;
  const needPollinations = txtProv === 'pollinations' || imgProv === 'pollinations';
  if (needPollinations) {
    polCatalog = await fetchPollinationsCatalog({ forceRefresh, signal });
  }

  let textList = [];
  if (txtProv === 'aihorde') {
    const hordeModels = await fetchHordeTextModels({ forceRefresh, baseUrl: txtBaseUrl, signal });
    textList = [
      {
        id: 'auto',
        title: 'Auto (migliori modelli RP online — 100% gratis)',
        aliases: [],
        paid_only: false,
        community: false,
        health: 'healthy',
        supported_parameters: ['temperature', 'max_tokens'],
      },
      ...hordeModels,
    ];
  } else if (txtProv === 'openaiCompat') {
    textList = await fetchOpenAiCompatTextCatalog({ baseUrl: txtBaseUrl, forceRefresh, signal });
  } else {
    textList = polCatalog?.text || [];
  }

  let imageList = [];
  if (imgProv === 'aihorde') {
    const hordeImgs = await fetchHordeImageModels({
      forceRefresh,
      baseUrl: settings.image?.baseUrl || CONFIG.image.baseUrl,
      signal,
    });
    imageList = [
      {
        id: 'auto',
        title: 'Auto (migliori modelli immagini online — 100% gratis)',
        aliases: [],
        paid_only: false,
        community: false,
        health: 'healthy',
        supported_parameters: ['width', 'height', 'seed'],
      },
      ...hordeImgs,
    ];
  } else {
    imageList = polCatalog?.image || [];
  }

  return { text: textList, image: imageList };
}

function extractSection(userText, headerPrefix) {
  const regex = new RegExp(`=== ${headerPrefix}[^\\n]*===\\n([\\s\\S]*?)(?=\\n=== |$)`);
  const m = String(userText || '').match(regex);
  return m ? m[1].trim() : '';
}

function detectStyleLabel(prompt, explicitStyle) {
  if (explicitStyle && CONFIG.styles[explicitStyle]) {
    return CONFIG.styles[explicitStyle].label;
  }
  const lower = String(prompt || '').toLowerCase();
  for (const [, cfg] of Object.entries(CONFIG.styles)) {
    if (cfg.prefix && lower.includes(cfg.prefix.toLowerCase())) {
      return cfg.label;
    }
  }
  return explicitStyle || 'Standard';
}

function createMockTextProvider() {
  return {
    id: 'mock',
    async generateText({ messages = [], signal } = {}) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const sys = String(messages.find((m) => m.role === 'system')?.content || '');
      const user = String([...messages].reverse().find((m) => m.role === 'user')?.content || '');

      if (sys.toLowerCase().includes('running summary')) {
        const eventsMatch = user.match(/NEW EVENTS:\n([\s\S]*?)(?:\n\nWrite the UPDATED summary|$)/);
        const eventsText = (eventsMatch ? eventsMatch[1] : user).trim();
        const snippet = eventsText.replace(/\s+/g, ' ').slice(0, 180);
        return `Running summary incorporating recent events: ${snippet}`;
      }

      const action = extractSection(user, 'PLAYER ACTION') || 'look around carefully';
      const directives = extractSection(user, 'ACTIVE DIRECTIVES');
      const note = extractSection(user, 'STORYTELLER NOTE');

      const p1 = `Responding to "${action}", the atmosphere shifts with quiet tension as shadows lengthen across the stone floor.`;
      const details = [];
      if (directives && directives !== 'None') {
        details.push(`Guided by directives (${directives.replace(/\s+/g, ' ')})`);
      }
      if (note) {
        details.push(`the requested event unfolds: ${note}`);
      }
      const p2 = details.length
        ? `${details.join(', ')}, leaving a clear choice ahead.`
        : 'Dust motes drift in the lantern light while a distant door creaks ajar, inviting the next move.';

      return JSON.stringify({
        narrative: `${p1}\n\n${p2}`,
        image_prompt:
          `Medium shot in a dimly lit stone chamber at dusk, warm lantern light casting long shadows after "${action.slice(0, 60)}", tense atmospheric framing, dust in the air.`,
        suggested_actions: [
          'Inspect the doorway cautiously for traps',
          'Step forward and call out into the dark',
          'Examine the carvings along the nearest pillar',
        ],
      });
    },
  };
}

function createMockImageProvider() {
  return {
    id: 'mock',
    async generateImage({ prompt = '', width = 1024, height = 768, seed = 1, style, signal } = {}) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const w = Number(width) || 1024;
      const h = Number(height) || 768;
      const numSeed = Number(seed) || 1;
      const styleLabel = detectStyleLabel(prompt, style);
      const snippet = String(prompt || '').replace(/\s+/g, ' ').trim().slice(0, 110);

      const hue = (numSeed * 137) % 360;
      const cx = Math.round(w * (0.25 + ((numSeed * 31) % 50) / 100));
      const cy = Math.round(h * (0.25 + ((numSeed * 17) % 45) / 100));

      const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
        `  <defs>`,
        `    <radialGradient id="g" cx="50%" cy="35%" r="70%">`,
        `      <stop offset="0%" stop-color="hsl(${hue}, 38%, 20%)"/>`,
        `      <stop offset="100%" stop-color="#07070a"/>`,
        `    </radialGradient>`,
        `  </defs>`,
        `  <rect width="${w}" height="${h}" fill="url(#g)"/>`,
        `  <circle cx="${cx}" cy="${cy}" r="${Math.round(Math.min(w, h) * 0.16)}" fill="hsla(${hue}, 70%, 60%, 0.18)" stroke="#f0b43e" stroke-width="2"/>`,
        `  <rect x="14" y="14" width="${w - 28}" height="${h - 28}" rx="18" fill="none" stroke="#f0b43e" stroke-width="3"/>`,
        `  <text x="40" y="${Math.round(h * 0.44)}" fill="#d0bcff" font-family="monospace" font-size="28" font-weight="bold">STORY ENGINE · MOCK IMAGE</text>`,
        `  <text x="40" y="${Math.round(h * 0.52)}" fill="#f0b43e" font-family="monospace" font-size="22">Seed: ${escapeHtml(String(numSeed))} · Style: ${escapeHtml(styleLabel)}</text>`,
        `  <text x="40" y="${Math.round(h * 0.60)}" fill="#e6e1f5" font-family="sans-serif" font-size="18">${escapeHtml(snippet)}</text>`,
        `</svg>`,
      ].join('\n');

      return new Blob([svg], { type: 'image/svg+xml' });
    },
  };
}

/**
 * Returns the active text provider (or mock provider when in mock mode).
 */
export function getTextProvider() {
  if (isMockMode()) {
    return createMockTextProvider();
  }
  const providerId = getSettings().text?.provider || CONFIG.text.provider;
  if (providerId === 'openaiCompat') {
    return openaiCompatTextProvider;
  }
  if (providerId === 'pollinations') {
    return pollinationsTextProvider;
  }
  return aiHordeTextProvider;
}

/**
 * Returns the active image provider (or mock provider when in mock mode).
 */
export function getImageProvider() {
  if (isMockMode()) {
    return createMockImageProvider();
  }
  const providerId = getSettings().image?.provider || CONFIG.image.provider;
  if (providerId === 'pollinations') {
    return pollinationsImageProvider;
  }
  return aiHordeImageProvider;
}
