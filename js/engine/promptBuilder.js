import { CONFIG } from '../../config.js';
import {
  REPAIR_PROMPT,
  REPAIR_PROMPT_NO_SUGGESTIONS,
  TURN_BEGIN_ACTION,
  buildSummarySystemPrompt,
  buildSummaryUserPrompt,
  buildTurnSystemPrompt,
} from './prompts.js';

/**
 * Formats turns into [Player] / [Narrator] blocks.
 * @param {Array<{userInput:string, narrative:string}>} turns
 * @returns {string}
 */
function formatTurnsBlock(turns) {
  if (!turns?.length) return 'None';
  return turns
    .map((t) => `[Player]: ${t.userInput}\n[Narrator]: ${t.narrative}`)
    .join('\n\n');
}

/**
 * Builds the chat messages array for a story turn.
 * @param {import('../state.js').GameState} state
 * @param {string} userInput
 * @param {string} storytellerNote
 * @param {typeof CONFIG} [settings]
 * @returns {Array<{role:'system'|'user'|'assistant', content:string}>}
 */
export function buildTurnMessages(state, userInput, storytellerNote = '', settings = CONFIG) {
  const narrativeCfg = settings?.narrative || CONFIG.narrative;
  const memoryCfg = settings?.memory || CONFIG.memory;

  const targetWords = Array.isArray(narrativeCfg.targetWords) && narrativeCfg.targetWords.length === 2
    ? narrativeCfg.targetWords
    : CONFIG.narrative.targetWords;
  const suggestedActions = narrativeCfg.suggestedActions !== false;

  const characters = state?.selectedCharacters || [];
  const protagonist = state?.protagonistId
    ? characters.find((c) => c.id === state.protagonistId) || null
    : null;

  const systemContent = buildTurnSystemPrompt({
    targetWords,
    protagonistName: protagonist ? protagonist.name : null,
    suggestedActions,
  });

  const charLines = characters.length
    ? characters
        .map((c) => {
          const tag = c.id === state?.protagonistId ? ' (PROTAGONIST)' : '';
          return `--- ${c.name}${tag} ---\n${c.description || ''}`;
        })
        .join('\n\n')
    : 'None';

  const directives = state?.activeDirectives || [];
  const directiveLines = directives.length
    ? directives
        .map((d) => {
          const ttl = d.turnsLeft !== null && d.turnsLeft !== undefined
            ? ` (${d.turnsLeft} turns left)`
            : '';
          return `- ${d.text}${ttl}`;
        })
        .join('\n')
    : 'None';

  const summaryText = String(state?.summary || '').trim() || 'The story has not started yet.';

  const recentCount = Math.max(1, Number(memoryCfg.recentTurns ?? CONFIG.memory.recentTurns));
  const recentTurns = (state?.turns || []).slice(-recentCount);
  const recentText = formatTurnsBlock(recentTurns);

  const isOpening = (!state?.turns || state.turns.length === 0)
    && (!userInput || String(userInput).trim() === '[BEGIN]');
  const actionText = isOpening ? TURN_BEGIN_ACTION : String(userInput || '').trim();

  const sections = [
    `=== SETTING ===\n${String(state?.setting || '').trim()}`,
    `=== CHARACTERS ===\n${charLines}`,
    `=== ACTIVE DIRECTIVES ===\n${directiveLines}`,
    `=== STORY SO FAR (summary) ===\n${summaryText}`,
    `=== RECENT TURNS ===\n${recentText}`,
  ];

  const cleanNote = String(storytellerNote || '').trim();
  if (cleanNote) {
    sections.push(`=== STORYTELLER NOTE (make this happen this turn) ===\n${cleanNote}`);
  }

  sections.push(`=== PLAYER ACTION ===\n${actionText}`);

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: sections.join('\n\n') },
  ];
}

/**
 * Appends the bad assistant reply and a JSON repair instruction.
 * @param {Array<{role:string, content:string}>} messages
 * @param {string} badReply
 * @param {typeof CONFIG} [settings]
 * @returns {Array<{role:string, content:string}>}
 */
export function buildRepairMessages(messages, badReply, settings = CONFIG) {
  const suggestedActions = settings?.narrative?.suggestedActions !== false;
  return [
    ...messages,
    { role: 'assistant', content: String(badReply || '') },
    {
      role: 'user',
      content: suggestedActions ? REPAIR_PROMPT : REPAIR_PROMPT_NO_SUGGESTIONS,
    },
  ];
}

/**
 * Builds messages for updating the running story summary.
 * @param {import('../state.js').GameState} state
 * @param {typeof CONFIG} [settings]
 * @returns {Array<{role:'system'|'user', content:string}>}
 */
export function buildSummaryMessages(state, settings = CONFIG) {
  const maxWords = Number(settings?.memory?.summaryMaxWords ?? CONFIG.memory.summaryMaxWords ?? 250);
  const fromIdx = (typeof state?.summarizedUpTo === 'number' ? state.summarizedUpTo : -1) + 1;
  const newTurns = (state?.turns || []).slice(Math.max(0, fromIdx));

  return [
    { role: 'system', content: buildSummarySystemPrompt(maxWords) },
    {
      role: 'user',
      content: buildSummaryUserPrompt({
        summary: String(state?.summary || '').trim(),
        eventsText: formatTurnsBlock(newTurns),
      }),
    },
  ];
}

/**
 * Wraps a raw image prompt with the selected visual style's prefix and suffix.
 * @param {string} imagePrompt
 * @param {string} [styleKey]
 * @param {typeof CONFIG} [settings]
 * @returns {string}
 */
export function buildStylePrompt(imagePrompt, styleKey, settings = CONFIG) {
  const clean = String(imagePrompt || '').trim();
  if (!clean) return '';
  const styles = settings?.styles || CONFIG.styles;
  const defaultKey = settings?.defaultStyle || CONFIG.defaultStyle;
  const style = styles[styleKey] || styles[defaultKey] || CONFIG.styles.cinematic;
  const prefix = style?.prefix ? `${style.prefix.trim()} ` : '';
  const suffix = style?.suffix ? style.suffix : '';
  return `${prefix}${clean.replace(/,+$/, '')}${suffix}`.trim();
}

/**
 * Estimates total character count across chat messages.
 * @param {Array<{content:string}>} messages
 * @returns {number}
 */
export function estimateChars(messages) {
  if (!Array.isArray(messages)) return 0;
  return messages.reduce((sum, m) => sum + String(m?.content || '').length, 0);
}
