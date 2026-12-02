/**
 * Shared utility helpers (no external dependencies).
 */

export function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely formats LLM narrative prose into <p> tags.
 * Escapes HTML FIRST, then converts **bold** and *italic*.
 * @param {string} text
 * @returns {string}
 */
export function formatNarrativeHtml(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  const blocks = normalized.split(/\n{2,}/);
  return blocks
    .map((block) => {
      let safe = escapeHtml(block.trim());
      safe = safe.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
      safe = safe.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
      safe = safe.replace(/\n/g, '<br>');
      return `<p>${safe}</p>`;
    })
    .join('');
}

export function formatRelativeDate(ts) {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'adesso';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} min fa`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'ora' : 'ore'} fa`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? 'giorno' : 'giorni'} fa`;
  return formatDateShort(ts);
}

export function formatDateShort(ts) {
  const d = new Date(ts || Date.now());
  return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatDateStamp(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export function debounce(fn, ms = 250) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Fetch wrapper combining an optional caller AbortSignal with a timeout.
 */
export async function fetchWithTimeout(url, opts = {}, timeoutMs = 60000) {
  const controller = new AbortController();
  const callerSignal = opts.signal;
  let timedOut = false;

  if (callerSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const onCallerAbort = () => controller.abort(callerSignal.reason);
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Timeout', 'TimeoutError'));
  }, timeoutMs);

  try {
    return await fetch(url, { ...opts, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      const e = new Error('Request timed out');
      e.name = 'TimeoutError';
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

export function deepMerge(base, over) {
  if (!isPlainObject(base)) return cloneValue(over === undefined ? base : over);
  const out = {};
  for (const k of Object.keys(base)) {
    out[k] = cloneValue(base[k]);
  }
  if (!isPlainObject(over)) return out;
  for (const k of Object.keys(over)) {
    const val = over[k];
    if (isPlainObject(val) && isPlainObject(out[k])) {
      out[k] = deepMerge(out[k], val);
    } else if (val !== undefined) {
      out[k] = cloneValue(val);
    }
  }
  return out;
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Blob);
}

function cloneValue(v) {
  if (Array.isArray(v)) return v.map(cloneValue);
  if (isPlainObject(v)) return deepMerge({}, v);
  return v;
}

export function cloneData(v) {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(v);
    } catch {
      // fall through to JSON clone
    }
  }
  return JSON.parse(JSON.stringify(v));
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(b64, type = 'image/png') {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type });
}

/**
 * Truncates text so encodeURIComponent(result).length <= maxEncodedBytes,
 * breaking cleanly on word boundaries when possible.
 */
export function truncateEncoded(str, maxEncodedBytes = 1800) {
  const clean = String(str ?? '').trim().replace(/\s+/g, ' ');
  if (encodeURIComponent(clean).length <= maxEncodedBytes) return clean;
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (encodeURIComponent(clean.slice(0, mid)).length <= maxEncodedBytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  let cut = clean.slice(0, lo);
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > cut.length * 0.6) {
    cut = cut.slice(0, lastSpace);
  }
  return cut.trim();
}
