/**
 * Default application configuration (no secrets).
 * Runtime user overrides are merged from localStorage by js/settings.js.
 */
export const CONFIG = {
  app: {
    name: 'Story Engine',
    version: '1.0.0',
  },
  text: {
    provider: 'pollinations', // 'pollinations' | 'openaiCompat'
    baseUrl: 'https://gen.pollinations.ai/v1',
    model: 'deepseek/deepseek-v4.1-flash',
    temperature: 0.9,
    maxTokens: 1400,
    jsonMode: true,
    timeoutMs: 60000,
  },
  image: {
    provider: 'pollinations',
    baseUrl: 'https://gen.pollinations.ai/image/',
    model: 'tongyi-mai/z-image-turbo',
    aspect: 'landscape', // 'landscape' (1024x768) | 'portrait' (768x1024) | 'square' (1024x1024)
    variants: 3,
    frequency: 'everyTurn', // 'everyTurn' | 'onDemand'
    timeoutMs: 120000,
  },
  memory: {
    recentTurns: 3,
    summarizeEvery: 4,
    summaryMaxWords: 250,
  },
  narrative: {
    targetWords: [150, 300],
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
  landscape: { width: 1024, height: 768, label: 'Orizzontale (4:3)' },
  portrait: { width: 768, height: 1024, label: 'Verticale (3:4)' },
  square: { width: 1024, height: 1024, label: 'Quadrata (1:1)' },
};
