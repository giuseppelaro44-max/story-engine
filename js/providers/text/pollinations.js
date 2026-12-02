import { CONFIG } from '../../../config.js';
import { generateText as generateOpenAiCompatText } from './openaiCompat.js';

/**
 * Pollinations text provider (OpenAI-compatible endpoint with Pollinations baseUrl default).
 * @param {Parameters<typeof generateOpenAiCompatText>[0]} opts
 * @returns {Promise<string>}
 */
export function generateText(opts) {
  return generateOpenAiCompatText({
    ...opts,
    baseUrl: opts?.baseUrl || CONFIG.text.baseUrl,
  });
}

export const pollinationsTextProvider = {
  id: 'pollinations',
  generateText,
};
