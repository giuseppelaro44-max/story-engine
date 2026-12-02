import { CONFIG } from '../config.js';
import { deepMerge } from './utils.js';

const STORAGE_KEY = 'se.settings';

function readOverrides() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOverrides(obj) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
}

/**
 * Returns CONFIG deep-merged with localStorage overrides.
 */
export function getSettings() {
  const overrides = readOverrides();
  return deepMerge(CONFIG, overrides);
}

/**
 * Merges a partial settings object into localStorage overrides.
 * @param {Record<string, any>} partial
 */
export function saveSettings(partial) {
  const current = readOverrides();
  const next = deepMerge(current, partial);
  writeOverrides(next);
  return getSettings();
}

function resolveProvider(s, kind, providerOverride) {
  if (providerOverride) return providerOverride;
  return s[kind]?.provider || CONFIG[kind]?.provider || 'aihorde';
}

function looksLikePollinationsKey(k) {
  return /^(pk_|sk_)/.test(k);
}

/**
 * Returns the API key for 'text' or 'image' scoped by active provider.
 * Prevents leaking a Pollinations pk_/sk_ key to AI Horde or OpenRouter.
 * @param {'text'|'image'} [kind]
 * @param {string} [providerOverride]
 * @returns {string}
 */
export function getApiKey(kind = 'text', providerOverride = '') {
  const s = getSettings();
  const provider = resolveProvider(s, kind, providerOverride);
  const perProvider = String(s.apiKeys?.[provider] || '').trim();
  if (perProvider) return perProvider;

  // Legacy fallback (keys saved directly under text.apiKey / image.apiKey before per-provider keys)
  const legacyText = String(s.text?.apiKey || '').trim();
  const legacyImage = String(s.image?.apiKey || '').trim();
  const legacy = kind === 'image' ? (legacyImage || legacyText) : legacyText;

  if (!legacy) return '';
  if (provider === 'pollinations') return legacy;
  if (provider === 'aihorde') return looksLikePollinationsKey(legacy) || legacy.startsWith('sk-') ? '' : legacy;
  if (provider === 'openaiCompat') return looksLikePollinationsKey(legacy) ? '' : legacy;
  return legacy;
}

/**
 * Persists an API key for the active (or specified) provider.
 * @param {'text'|'image'} kind
 * @param {string} key
 * @param {string} [providerOverride]
 */
export function setApiKey(kind, key, providerOverride = '') {
  const clean = String(key || '').trim();
  const s = getSettings();
  const provider = resolveProvider(s, kind, providerOverride);
  return saveSettings({ apiKeys: { [provider]: clean } });
}

/**
 * Clears all localStorage settings overrides, restoring CONFIG defaults.
 */
export function resetSettings() {
  localStorage.removeItem(STORAGE_KEY);
  return getSettings();
}
