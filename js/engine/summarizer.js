import { CONFIG } from '../../config.js';
import { getTextProvider, withRetry } from '../providers/registry.js';
import { getApiKey } from '../settings.js';
import { buildSummaryMessages } from './promptBuilder.js';

/**
 * Returns true when enough new turns have accumulated since the last summary.
 * @param {import('../state.js').GameState} state
 * @param {typeof CONFIG} [settings]
 * @returns {boolean}
 */
export function shouldSummarize(state, settings = CONFIG) {
  const turns = state?.turns || [];
  if (!turns.length) return false;
  const lastIndex = turns[turns.length - 1]?.index ?? (turns.length - 1);
  const summarizedUpTo = typeof state?.summarizedUpTo === 'number' ? state.summarizedUpTo : -1;
  const summarizeEvery = Math.max(
    1,
    Number(settings?.memory?.summarizeEvery ?? CONFIG.memory.summarizeEvery ?? 4),
  );
  return (lastIndex - summarizedUpTo) >= summarizeEvery;
}

/**
 * Updates the running story summary via the active text provider.
 * Never throws: on any error or empty reply, logs a warning and returns previous values.
 * @param {import('../state.js').GameState} state
 * @param {typeof CONFIG} [settings]
 * @param {{signal?:AbortSignal}} [opts]
 * @returns {Promise<{summary:string, summarizedUpTo:number}>}
 */
export async function updateSummary(state, settings = CONFIG, { signal } = {}) {
  const prevSummary = String(state?.summary || '');
  const prevUpTo = typeof state?.summarizedUpTo === 'number' ? state.summarizedUpTo : -1;
  const turns = state?.turns || [];

  if (!turns.length) {
    return { summary: prevSummary, summarizedUpTo: prevUpTo };
  }
  const lastIndex = turns[turns.length - 1]?.index ?? (turns.length - 1);
  if (lastIndex <= prevUpTo) {
    return { summary: prevSummary, summarizedUpTo: prevUpTo };
  }

  try {
    const messages = buildSummaryMessages(state, settings);
    const provider = getTextProvider();
    const textCfg = settings?.text || CONFIG.text;
    const retryCfg = settings?.retry || CONFIG.retry;

    const reply = await withRetry(
      () => provider.generateText({
        messages,
        model: textCfg.model || CONFIG.text.model,
        temperature: 0.3,
        maxTokens: 500,
        jsonMode: false,
        apiKey: getApiKey('text'),
        baseUrl: textCfg.baseUrl || CONFIG.text.baseUrl,
        timeoutMs: textCfg.timeoutMs || CONFIG.text.timeoutMs,
        signal,
      }),
      {
        max: retryCfg.max ?? CONFIG.retry.max,
        baseDelayMs: retryCfg.baseDelayMs ?? CONFIG.retry.baseDelayMs,
        signal,
      },
    );

    const cleanSummary = String(reply || '').trim();
    if (!cleanSummary) {
      return { summary: prevSummary, summarizedUpTo: prevUpTo };
    }
    return { summary: cleanSummary, summarizedUpTo: lastIndex };
  } catch (err) {
    console.warn('Summary update failed, keeping previous summary:', err);
    return { summary: prevSummary, summarizedUpTo: prevUpTo };
  }
}
