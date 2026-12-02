import { base64ToBlob, fetchWithTimeout, sleep } from '../../utils.js';
import { ProviderError } from '../registry.js';
import { resolveHordeKey } from '../text/aihorde.js';

const DEFAULT_BASE_URL = 'https://aihorde.net/api/v2';
const CLIENT_AGENT = 'StoryEngine:1.0:giuseppelaro44-max';
const POLL_INTERVAL_MS = 2500;
const MODELS_CACHE_TTL_MS = 120000;

const PREFERRED_IMAGE_MODELS = [
  'Deliberate',
  'Dreamshaper',
  "ICBINP - I Can't Believe It's Not Photography",
  'AbsoluteReality',
  'Realistic Vision',
  'AlbedoBase XL 3.1',
  'Juggernaut XL',
];

let cachedModels = null;
let cachedAt = 0;

/**
 * Maps requested dimensions to AI Horde's free anonymous pixel budget (<= 704x704, multiples of 64).
 */
export function clampHordeDimensions(width = 768, height = 512) {
  const w = Number(width) || 768;
  const h = Number(height) || 512;
  if (w <= 512 && h <= 512) return { width: 512, height: 512 };
  if (w > h) return { width: 768, height: 512 };
  if (h > w) return { width: 512, height: 768 };
  return { width: 640, height: 640 };
}

function scoreImageModel(m) {
  const online = (m.count || 0) > 0;
  if (!online) return 1000;
  const prefIdx = PREFERRED_IMAGE_MODELS.indexOf(m.name);
  const prefScore = prefIdx >= 0 ? prefIdx * 10 : 120;
  const etaPenalty = Math.min(200, Number(m.eta) || 0);
  return prefScore + etaPenalty - Math.min(20, (m.count || 0) * 2);
}

function normalizeHordeImageModel(raw) {
  const id = String(raw?.name || '').trim();
  const count = Number(raw?.count || 0);
  const eta = Number(raw?.eta || 0);
  const statusTag = count > 0 ? `${count} worker · ~${eta}s` : 'offline';
  return {
    id,
    title: `${id} (${statusTag})`,
    paid_only: false,
    community: false,
    health: count > 0 ? 'healthy' : 'down',
    count,
    eta,
    supported_parameters: ['width', 'height', 'seed'],
  };
}

export async function fetchHordeImageModels({ forceRefresh = false, baseUrl = DEFAULT_BASE_URL, signal } = {}) {
  if (cachedModels && !forceRefresh && (Date.now() - cachedAt) < MODELS_CACHE_TTL_MS) {
    return cachedModels;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ProviderError('offline', 'Device is offline');
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/status/models?type=image&model_state=known`;
  let res;
  try {
    res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { 'Client-Agent': CLIENT_AGENT },
      signal,
    }, 15000);
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    if (err?.name === 'TimeoutError') throw new ProviderError('timeout', 'AI Horde image models timeout');
    throw new ProviderError('network', err?.message || 'Network error');
  }

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new ProviderError(res.status === 429 ? 'rate' : 'server', `HTTP ${res.status}`, { status: res.status, detail: txt });
  }

  const rawList = await res.json();
  const sorted = (Array.isArray(rawList) ? rawList : [])
    .filter((m) => m?.name)
    .sort((a, b) => scoreImageModel(a) - scoreImageModel(b))
    .map(normalizeHordeImageModel);

  cachedModels = sorted;
  cachedAt = Date.now();
  return sorted;
}

function mapHordeImageError(status, rawText) {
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
      return new ProviderError('quota', msg || 'Kudos budget exceeded', { status, detail: msg });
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

export async function generateImage({
  prompt,
  model = 'auto',
  width = 768,
  height = 512,
  seed,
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
      const available = await fetchHordeImageModels({ baseUrl: root, signal });
      const onlinePreferred = PREFERRED_IMAGE_MODELS.filter((name) =>
        available.some((m) => m.id === name && m.health === 'healthy'),
      );
      if (onlinePreferred.length) {
        modelsList = onlinePreferred.slice(0, 5);
      } else {
        modelsList = available.filter((m) => m.health === 'healthy').slice(0, 5).map((m) => m.id);
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      modelsList = [];
    }
    if (!modelsList.length) modelsList = PREFERRED_IMAGE_MODELS.slice(0, 4);
  } else {
    modelsList = [model];
  }

  const dims = clampHordeDimensions(width, height);
  const buildBody = (w, h, steps) => ({
    prompt: `${String(prompt || '').trim()} ### deformed, blurry, watermark, signature, text, bad anatomy`,
    params: {
      width: w,
      height: h,
      steps,
      cfg_scale: 7,
      n: 1,
      ...(seed !== undefined && seed !== null ? { seed: String(seed) } : {}),
    },
    nsfw: true,
    censor_nsfw: false,
    r2: false,
    models: modelsList,
  });

  const submitJob = async (body) => {
    try {
      return await fetchWithTimeout(`${root}/generate/async`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      }, 25000);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      if (err?.name === 'TimeoutError') throw new ProviderError('timeout', 'AI Horde image submit timed out');
      throw new ProviderError('network', err?.message || 'Network error', { detail: String(err) });
    }
  };

  let submitRes = await submitJob(buildBody(dims.width, dims.height, 25));
  if (!submitRes.ok && submitRes.status === 403) {
    const txt = await submitRes.text().catch(() => '');
    if (/KudosUpfront/i.test(txt)) {
      submitRes = await submitJob(buildBody(512, 512, 20));
    } else {
      throw mapHordeImageError(submitRes.status, txt);
    }
  }

  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    throw mapHordeImageError(submitRes.status, errText);
  }

  const submitData = await submitRes.json();
  const jobId = submitData?.id;
  if (!jobId) {
    throw new ProviderError('bad_response', 'Missing AI Horde image job ID');
  }

  const checkUrl = `${root}/generate/check/${jobId}`;
  const statusUrl = `${root}/generate/status/${jobId}`;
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

    let checkRes;
    try {
      checkRes = await fetchWithTimeout(checkUrl, { method: 'GET', headers, signal }, 15000);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        cancelJob(statusUrl, headers);
        throw err;
      }
      if (err?.name === 'TimeoutError') continue;
      throw new ProviderError('network', err?.message || 'Network error');
    }

    if (!checkRes.ok) {
      const errText = await checkRes.text().catch(() => '');
      if (checkRes.status >= 500) continue;
      throw mapHordeImageError(checkRes.status, errText);
    }

    const chk = await checkRes.json();
    if (chk?.faulted) {
      throw new ProviderError('server', 'AI Horde worker failed during image generation');
    }
    if (chk?.done) {
      let statusRes;
      try {
        statusRes = await fetchWithTimeout(statusUrl, { method: 'GET', headers, signal }, 20000);
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) throw err;
        throw new ProviderError('network', err?.message || 'Failed fetching image result');
      }
      if (!statusRes.ok) {
        const errText = await statusRes.text().catch(() => '');
        throw mapHordeImageError(statusRes.status, errText);
      }
      const statusData = await statusRes.json();
      const imgPayload = statusData?.generations?.[0]?.img;
      if (!imgPayload) {
        throw new ProviderError('bad_response', 'AI Horde returned empty image');
      }
      if (/^https?:\/\//i.test(imgPayload)) {
        const imgRes = await fetchWithTimeout(imgPayload, { method: 'GET', signal }, 30000);
        if (!imgRes.ok) throw new ProviderError('bad_response', 'Failed downloading generated image');
        return await imgRes.blob();
      }
      return base64ToBlob(imgPayload, 'image/webp');
    }
  }

  cancelJob(statusUrl, headers);
  throw new ProviderError('timeout', 'AI Horde image generation timed out');
}

export const aiHordeImageProvider = {
  id: 'aihorde',
  generateImage,
};
