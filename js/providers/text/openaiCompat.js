import { CONFIG } from '../../../config.js';
import { fetchWithTimeout } from '../../utils.js';
import { ProviderError } from '../registry.js';

/**
 * Session cache of unsupported request parameters keyed by `${baseUrl}::${model}`.
 * @type {Map<string, {noResponseFormat?:boolean, noTemperature?:boolean, useMaxCompletionTokens?:boolean}>}
 */
const unsupportedParams = new Map();

export function clearUnsupportedParamsCache() {
  unsupportedParams.clear();
}

/**
 * Maps an HTTP response status and body text into a typed ProviderError.
 * @param {number} status
 * @param {string} bodyText
 * @returns {ProviderError}
 */
export function mapHttpError(status, bodyText) {
  const detail = String(bodyText || '').slice(0, 500);
  const hasQuotaTerms = /\b(pollen|balance|quota)\b/i.test(detail);

  if (status === 402 || (status >= 400 && status < 500 && status !== 401 && hasQuotaTerms)) {
    return new ProviderError('quota', `Quota exceeded (${status})`, { status, detail });
  }
  if (status === 401 || status === 403) {
    return new ProviderError('auth', `Authentication failed (${status})`, { status, detail });
  }
  if (status === 429) {
    return new ProviderError('rate', `Rate limited (${status})`, { status, detail });
  }
  if (status >= 500) {
    return new ProviderError('server', `Server error (${status})`, { status, detail });
  }
  return new ProviderError('bad_response', `HTTP ${status}`, { status, detail });
}

/**
 * Inspects a 400 response body to update session parameter capabilities for a model.
 * @param {{noResponseFormat?:boolean, noTemperature?:boolean, useMaxCompletionTokens?:boolean}} caps
 * @param {string} errText
 * @returns {boolean} true if any capability flag changed
 */
function adaptCapabilitiesFrom400(caps, errText) {
  const lower = String(errText || '').toLowerCase();
  let changed = false;

  if (!caps.noResponseFormat && (lower.includes('response_format') || lower.includes('json_object'))) {
    caps.noResponseFormat = true;
    changed = true;
  }
  if (!caps.noTemperature && lower.includes('temperature')) {
    caps.noTemperature = true;
    changed = true;
  }
  if (
    !caps.useMaxCompletionTokens
    && lower.includes('max_tokens')
    && lower.includes('max_completion_tokens')
  ) {
    caps.useMaxCompletionTokens = true;
    changed = true;
  }
  return changed;
}

/**
 * Generates text using an OpenAI-compatible `/chat/completions` endpoint.
 * @param {{
 *   messages: Array<{role:string, content:string}>,
 *   model?: string,
 *   temperature?: number,
 *   maxTokens?: number,
 *   jsonMode?: boolean,
 *   apiKey?: string,
 *   baseUrl?: string,
 *   timeoutMs?: number,
 *   signal?: AbortSignal,
 * }} opts
 * @returns {Promise<string>}
 */
export async function generateText({
  messages,
  model = CONFIG.text.model,
  temperature = CONFIG.text.temperature,
  maxTokens = CONFIG.text.maxTokens,
  jsonMode = CONFIG.text.jsonMode,
  apiKey = '',
  baseUrl = CONFIG.text.baseUrl,
  timeoutMs = CONFIG.text.timeoutMs,
  signal,
}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ProviderError('offline', 'Device is offline');
  }
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const cleanBase = String(baseUrl || CONFIG.text.baseUrl).replace(/\/+$/, '');
  const endpoint = `${cleanBase}/chat/completions`;
  const cacheKey = `${cleanBase}::${model}`;
  const caps = unsupportedParams.get(cacheKey) || {};

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const maxParamRetries = 3;
  for (let attempt = 0; attempt <= maxParamRetries; attempt += 1) {
    const payload = {
      model,
      messages,
    };

    if (typeof maxTokens === 'number') {
      if (caps.useMaxCompletionTokens) {
        payload.max_completion_tokens = maxTokens;
      } else {
        payload.max_tokens = maxTokens;
      }
    }
    if (!caps.noTemperature && typeof temperature === 'number') {
      payload.temperature = temperature;
    }
    if (jsonMode && !caps.noResponseFormat) {
      payload.response_format = { type: 'json_object' };
    }

    let res;
    try {
      res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal,
        },
        timeoutMs,
      );
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      if (err?.name === 'TimeoutError') {
        throw new ProviderError('timeout', 'Request timed out', { detail: err.message });
      }
      if (err instanceof TypeError) {
        throw new ProviderError('network', err.message || 'Network error', { detail: err.message });
      }
      throw new ProviderError('network', err?.message || 'Network error', { detail: String(err) });
    }

    if (res.ok) {
      let data;
      try {
        data = await res.json();
      } catch (err) {
        throw new ProviderError('bad_response', 'Invalid JSON response from text API', {
          status: res.status,
          detail: err?.message || '',
        });
      }
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.length) {
        throw new ProviderError('bad_response', 'Missing assistant content in response', {
          status: res.status,
          detail: JSON.stringify(data || {}).slice(0, 300),
        });
      }
      return content;
    }

    const errText = await res.text().catch(() => '');
    if (res.status === 400 && attempt < maxParamRetries) {
      const updated = adaptCapabilitiesFrom400(caps, errText);
      if (updated) {
        unsupportedParams.set(cacheKey, caps);
        continue;
      }
    }

    throw mapHttpError(res.status, errText);
  }

  throw new ProviderError('bad_response', 'Exhausted parameter adaptation retries', { status: 400 });
}

export const openaiCompatTextProvider = {
  id: 'openaiCompat',
  generateText,
};
