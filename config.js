/**
 * Default application configuration (no secrets).
 * Runtime user overrides are merged from localStorage by js/settings.js.
 */
export const PROVIDER_DEFAULTS = {
  text: {
    aihorde: {
      label: 'AI Horde (100% gratis, no crediti, no key)',
      baseUrl: 'https://aihorde.net/api/v2',
      model: 'auto',
      maxTokens: 512,
      timeoutMs: 180000,
    },
    openaiCompat: {
      label: 'OpenRouter / OpenAI-compatibile (modelli :free)',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openrouter/free',
      maxTokens: 1200,
      timeoutMs: 60000,
    },
    pollinations: {
      label: 'Pollinations (usa crediti Quest/Pollen)',
      baseUrl: 'https://gen.pollinations.ai/v1',
      model: 'deepseek/deepseek-v4.1-flash',
      maxTokens: 1200,
      timeoutMs: 60000,
    },
  },
  image: {
    aihorde: {
      label: 'AI Horde (100% gratis, no crediti, no key)',
      baseUrl: 'https://aihorde.net/api/v2',
      model: 'auto',
      timeoutMs: 180000,
    },
    pollinations: {
      label: 'Pollinations (usa crediti Quest/Pollen)',
      baseUrl: 'https://gen.pollinations.ai/image/',
      model: 'tongyi-mai/z-image-turbo',
      timeoutMs: 120000,
    },
  },
};

export const CONFIG = {
  app: {
    name: 'Story Engine',
    version: '1.0.0',
  },
  text: {
    provider: 'aihorde', // 'aihorde' | 'openaiCompat' | 'pollinations'
    baseUrl: 'https://aihorde.net/api/v2',
    model: 'auto',
    temperature: 0.9,
    maxTokens: 512,
    jsonMode: true,
    timeoutMs: 180000,
  },
  image: {
    provider: 'aihorde', // 'aihorde' | 'pollinations'
    baseUrl: 'https://aihorde.net/api/v2',
    model: 'auto',
    aspect: 'landscape', // 'landscape' | 'portrait' | 'square'
    variants: 3,
    frequency: 'everyTurn', // 'everyTurn' | 'onDemand'
    timeoutMs: 180000,
  },
  memory: {
    recentTurns: 3,
    summarizeEvery: 4,
    summaryMaxWords: 200,
  },
  narrative: {
    targetWords: [120, 240],
    suggestedActions: true,
  },
  retry: {
    max: 2,
    baseDelayMs: 1500,
  },
  backup: {
    remindAfterDays: 3,
    remindAfterTurns: 15,
  },
  styles: {
    photorealistic: {
      label: 'Photorealistic',
      prefix: 'RAW photo, photorealistic,',
      suffix: ', 35mm lens, natural lighting, sharp focus, highly detailed skin texture, realistic proportions',
    },
    fantasyRealistic: {
      label: 'Fantasy Realistic',
      prefix: 'realistic fantasy artwork,',
      suffix: ', detailed painterly realism, epic atmospheric lighting, intricate costume details, high detail',
    },
    fantasy: {
      label: 'Fantasy',
      prefix: 'vibrant high fantasy illustration,',
      suffix: ', magical atmosphere, rich colors, detailed concept art',
    },
    darkFantasy: {
      label: 'Dark Fantasy',
      prefix: 'dark fantasy artwork,',
      suffix: ', grim gothic mood, chiaroscuro, desaturated palette, ominous atmosphere, highly detailed',
    },
    cinematic: {
      label: 'Cinematic',
      prefix: 'cinematic film still,',
      suffix: ', anamorphic lens, dramatic lighting, shallow depth of field, film grain, color graded',
    },
  },
  defaultStyle: 'cinematic',
};

export const ASPECT_DIMENSIONS = {
  landscape: { width: 768, height: 512, label: 'Orizzontale (3:2)' },
  portrait: { width: 512, height: 768, label: 'Verticale (2:3)' },
  square: { width: 640, height: 640, label: 'Quadrata (1:1)' },
};
