import { CONFIG } from '../../../config.js';
import { fetchWithTimeout, truncateEncoded } from '../../utils.js';
import { ProviderError } from '../registry.js';
import { mapHttpError } from '../text/openaiCompat.js';

/**
 * Generates an image Blob from Pollinations `/image/{prompt}` endpoint.
 * Attempts Bearer auth first and falls back to `?key=` query parameter if a TypeError
 * (e.g. CORS preflight or Brave Shields block) occurs when an apiKey is provided.
 * @param {{
 *   prompt: string,
 *   model?: string,
 *   width?: number,
 *   height?: number,
 *   seed?: number,
 *   apiKey?: string,
 *   baseUrl?: string,
 *   timeoutMs?: number,
 *   signal?: AbortSignal,
 * }} opts
 * @returns {Promise<Blob>}
 */
export async function generateImage({
  prompt,
  model = CONFIG.image.model,
  width = 1024,
  height = 768,
  seed,
  apiKey = '',
  baseUrl = CONFIG.image.baseUrl,
  timeoutMs = CONFIG.image.timeoutMs,
  signal,
}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ProviderError('offline', 'Device is offline');
  }
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const cleanBase = String(baseUrl || CONFIG.image.baseUrl).replace(/\/+$/, '');
  const safePrompt = truncateEncoded(prompt, 1800) || 'fantasy scene';

  const params = new URLSearchParams();
  if (model) params.set('model', model);
  if (width) params.set('width', String(width));
  if (height) params.set('height', String(height));
  if (seed !== undefined && seed !== null) params.set('seed', String(seed));
  params.set('nologo', 'true');

  const baseUrlWithQuery = `${cleanBase}/${encodeURIComponent(safePrompt)}?${params.toString()}`;

  let res;
  try {
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    res = await fetchWithTimeout(baseUrlWithQuery, { method: 'GET', headers, signal }, timeoutMs);
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    if (err?.name === 'TimeoutError') {
      throw new ProviderError('timeout', 'Image request timed out', { detail: err.message });
    }
    if (err instanceof TypeError && apiKey) {
      const fallbackUrl = `${baseUrlWithQuery}&key=${encodeURIComponent(apiKey)}`;
      try {
        res = await fetchWithTimeout(fallbackUrl, { method: 'GET', signal }, timeoutMs);
      } catch (fallbackErr) {
        if (fallbackErr?.name === 'AbortError' || signal?.aborted) {
          throw fallbackErr;
        }
        if (fallbackErr?.name === 'TimeoutError') {
          throw new ProviderError('timeout', 'Image request timed out', { detail: fallbackErr.message });
        }
        throw new ProviderError('network', fallbackErr?.message || 'Network error', {
          detail: fallbackErr?.message || '',
        });
      }
    } else if (err instanceof TypeError) {
      throw new ProviderError('network', err.message || 'Network error', { detail: err.message });
    } else {
      throw new ProviderError('network', err?.message || 'Network error', { detail: String(err) });
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw mapHttpError(res.status, errText);
  }

  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/')) {
    throw new ProviderError('bad_response', `Unexpected content-type: ${contentType || 'none'}`, {
      status: res.status,
      detail: contentType,
    });
  }

  return res.blob();
}

export const pollinationsImageProvider = {
  id: 'pollinations',
  generateImage,
};
