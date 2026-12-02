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

/**
 * Returns the API key for 'text' or 'image'.
 * Image falls back to text key when empty.
 * @param {'text'|'image'} kind
 * @returns {string}
 */
export function getApiKey(kind = 'text') {
  const s = getSettings();
  const textKey = (s.text?.apiKey || '').trim();
  const imageKey = (s.image?.apiKey || '').trim();
  if (kind === 'image') return imageKey || textKey;
  return textKey;
}

/**
 * Persists an API key for 'text' or 'image'.
 * @param {'text'|'image'} kind
 * @param {string} key
 */
export function setApiKey(kind, key) {
  const clean = String(key || '').trim();
  if (kind === 'image') {
    return saveSettings({ image: { apiKey: clean } });
  }
  return saveSettings({ text: { apiKey: clean } });
}

/**
 * Clears all localStorage settings overrides, restoring CONFIG defaults.
 */
export function resetSettings() {
  localStorage.removeItem(STORAGE_KEY);
  return getSettings();
}
