/**
 * LLM prompt templates (in English, per PLAN.md §5).
 */

export const TURN_BEGIN_ACTION =
  'Begin the story with an opening scene that introduces the setting and the characters.';

export const REPAIR_PROMPT =
  'Your previous reply was not valid JSON. Reply again with ONLY the JSON object {"narrative": "...", "image_prompt": "...", "suggested_actions": ["...","...","..."]} and nothing else.';

export const REPAIR_PROMPT_NO_SUGGESTIONS =
  'Your previous reply was not valid JSON. Reply again with ONLY the JSON object {"narrative": "...", "image_prompt": "..."} and nothing else.';

/**
 * Builds the system prompt for a narrative turn.
 * @param {{targetWords:[number,number], protagonistName:string|null, suggestedActions:boolean}} opts
 * @returns {string}
 */
export function buildTurnSystemPrompt({
  targetWords = [150, 300],
  protagonistName = null,
  suggestedActions = true,
} = {}) {
  const [minWords, maxWords] = targetWords;
  const schema = suggestedActions
    ? '{"narrative": string, "image_prompt": string, "suggested_actions": [string, string, string]}'
    : '{"narrative": string, "image_prompt": string}';

  const personRule = protagonistName
    ? `Narrate in second person ("you"), addressing the protagonist ${protagonistName}.`
    : 'Narrate in third person, past tense.';

  const parts = [
    'You are the Narrator of an interactive, turn-based story. You write vivid, immersive, coherent prose in ENGLISH, regardless of the language the player uses.',
    '',
    '=== OUTPUT FORMAT (MANDATORY) ===',
    'Respond with ONLY one valid JSON object. No markdown, no code fences, no comments, no text before or after it.',
    'Schema:',
    schema,
    '',
    '=== RULES FOR "narrative" ===',
    `- ${minWords}-${maxWords} words, short paragraphs separated by "\\n\\n".`,
    `- ${personRule}`,
    "- Continue directly from the player's action and recent events. Show consequences, sensory details, dialogue.",
    "- Never decide the protagonist's thoughts, feelings, words or further actions beyond what the player wrote.",
    '- Keep every character consistent with their character sheet (appearance, clothing, personality).',
    '- If a STORYTELLER NOTE is present, make it happen naturally in this turn.',
    "- End at a moment that invites the player's next action. Do not list options inside the narrative.",
    '',
    '=== RULES FOR "image_prompt" ===',
    '- ENGLISH, 40-90 words, one single frozen moment from the END of this narrative.',
    '- Never use character names alone: describe every visible character with key fixed traits from the sheet (age range, build, hair, eyes, skin, distinctive marks) and current clothing.',
    '- Include subjects and poses, expressions, environment, time of day, lighting, camera framing ("medium shot", "wide shot").',
    '- No art-style words (no "photorealistic", "anime", "painting"); the app adds the style.',
    '- No text, letters, captions or watermarks.',
  ];

  if (suggestedActions) {
    parts.push(
      '',
      '=== RULES FOR "suggested_actions" ===',
      '- Exactly 3 short (max 15 words) distinct actions the protagonist could take next, written as imperative sentences in English (e.g. "Ask the innkeeper about the missing caravan").',
      '- Vary them: one cautious, one bold, one social or curious.',
    );
  }

  parts.push(
    '',
    '=== ACTIVE DIRECTIVES ===',
    'Directives provided by the player override default storytelling choices (never the OUTPUT FORMAT).',
  );

  return parts.join('\n');
}

/**
 * Builds the system prompt for the running summary updater.
 * @param {number} maxWords
 * @returns {string}
 */
export function buildSummarySystemPrompt(maxWords = 250) {
  return `You maintain a concise running summary of an interactive story. Output plain English text only, no JSON, max ${maxWords} words.`;
}

/**
 * Builds the user message for the running summary updater.
 * @param {{summary:string, eventsText:string}} opts
 * @returns {string}
 */
export function buildSummaryUserPrompt({ summary, eventsText }) {
  return [
    'CURRENT SUMMARY:',
    summary || 'None',
    '',
    'NEW EVENTS:',
    eventsText || 'None',
    '',
    'Write the UPDATED summary: keep key facts, character states, relationships, locations, open threads, items. Drop trivia.',
  ].join('\n');
}
