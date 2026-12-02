/**
 * Turn orchestration engine: turn execution, JSON repair/fallback, summary updates,
 * image generation, undo, rewind, branching, and turn editing.
 */
import { ASPECT_DIMENSIONS, CONFIG } from '../../config.js';
import { getApiKey, getSettings } from '../settings.js';
import {
  appendTurn,
  attachTurnImage,
  branchFrom as stateBranchFrom,
  editTurn as stateEditTurn,
  popTurn,
  rewindTo as stateRewindTo,
  selectTurnImage,
  setStyle,
  tickDirectives,
} from '../state.js';
import { images, meta, stories } from '../storage.js';
import { getImageProvider, getTextProvider, ProviderError, withRetry } from '../providers/registry.js';
import { cloneData, uuid } from '../utils.js';
import { parseLlmJson } from './jsonParser.js';
import {
  buildRepairMessages,
  buildStylePrompt,
  buildTurnMessages,
  estimateChars,
} from './promptBuilder.js';
import { shouldSummarize, updateSummary } from './summarizer.js';

const LONG_CONTEXT_CHARS = 24000;

/** @type {Map<string, boolean>} */
const storyLocks = new Map();

export function isStoryLocked(storyId) {
  return storyLocks.get(storyId) === true;
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

async function generateImageInternal(initialState, turnIndex, {
  seed,
  variants = 1,
  promptOverride,
  signal,
  onVariant,
  onRetry,
} = {}) {
  let state = cloneData(initialState);
  const turn = state.turns.find((t) => t.index === turnIndex);
  if (!turn) {
    throw new Error('Turno non trovato.');
  }

  const settings = getSettings();
  const hasOverride = typeof promptOverride === 'string';
  const rawPrompt = (hasOverride ? promptOverride : turn.imagePrompt || '').trim();
  if (hasOverride && rawPrompt && rawPrompt !== turn.imagePrompt) {
    turn.imagePrompt = rawPrompt;
    const lastTurn = state.turns[state.turns.length - 1];
    if (lastTurn && lastTurn.index === turnIndex) {
      state.currentImagePrompt = rawPrompt;
    }
    state.updatedAt = Date.now();
  }

  const fullPrompt = buildStylePrompt(rawPrompt, state.selectedStyle, settings);
  if (!fullPrompt) {
    throw new ProviderError('bad_response', 'Prompt immagine vuoto.');
  }

  const imgCfg = settings.image || CONFIG.image;
  const retryCfg = settings.retry || CONFIG.retry;
  const dims = ASPECT_DIMENSIONS[imgCfg.aspect] || ASPECT_DIMENSIONS.landscape;
  const imgProvider = getImageProvider();
  const apiKey = getApiKey('image');
  const count = Math.max(1, Math.min(4, Number(variants) || 1));

  const imageIds = [];
  for (let k = 1; k <= count; k += 1) {
    throwIfAborted(signal);
    const usedSeed = (count === 1 && seed !== undefined && seed !== null)
      ? Number(seed)
      : (state.imageSeed + turnIndex * 1000 + k);

    const blob = await withRetry(
      () => imgProvider.generateImage({
        prompt: fullPrompt,
        model: imgCfg.model || CONFIG.image.model,
        width: dims.width,
        height: dims.height,
        seed: usedSeed,
        style: state.selectedStyle,
        apiKey,
        baseUrl: imgCfg.baseUrl || CONFIG.image.baseUrl,
        timeoutMs: imgCfg.timeoutMs || CONFIG.image.timeoutMs,
        signal,
      }),
      {
        max: retryCfg.max ?? CONFIG.retry.max,
        baseDelayMs: retryCfg.baseDelayMs ?? CONFIG.retry.baseDelayMs,
        signal,
        onRetry,
      },
    );

    const id = uuid();
    await images.put({
      id,
      storyId: state.storyId,
      turnIndex,
      seed: usedSeed,
      style: state.selectedStyle,
      prompt: fullPrompt,
      model: imgCfg.model || CONFIG.image.model,
      blob,
      createdAt: Date.now(),
    });

    state = attachTurnImage(state, turnIndex, id, k === 1);
    await stories.put(state);
    imageIds.push(id);
    onVariant?.(id, state);
  }

  return { state, imageIds };
}

/**
 * Plays a single turn for `storyId` with per-story locking, JSON repair/fallback,
 * immediate persistence, optional summary update, and non-blocking image generation.
 * @param {string} storyId
 * @param {string} userInput
 * @param {{storytellerNote?:string, onPhase?:(phase:string)=>void, onRetry?:Function, signal?:AbortSignal}} [opts]
 */
export async function playTurn(storyId, userInput, {
  storytellerNote = '',
  onPhase,
  onRetry,
  signal,
} = {}) {
  if (storyLocks.get(storyId)) {
    throw new Error('LOCKED');
  }
  storyLocks.set(storyId, true);

  try {
    throwIfAborted(signal);

    const state = await stories.get(storyId);
    if (!state) {
      throw new Error('Storia non trovata.');
    }

    const directivesBefore = cloneData(state.activeDirectives || []);
    const settings = getSettings();
    const textCfg = settings.text || CONFIG.text;
    const retryCfg = settings.retry || CONFIG.retry;
    const textProvider = getTextProvider();
    const apiKey = getApiKey('text');

    const messages = buildTurnMessages(state, userInput, storytellerNote, settings);
    const longContext = estimateChars(messages) > LONG_CONTEXT_CHARS;

    const callText = (msgs) => withRetry(
      () => textProvider.generateText({
        messages: msgs,
        model: textCfg.model || CONFIG.text.model,
        temperature: textCfg.temperature ?? CONFIG.text.temperature,
        maxTokens: textCfg.maxTokens ?? CONFIG.text.maxTokens,
        jsonMode: textCfg.jsonMode !== false,
        apiKey,
        baseUrl: textCfg.baseUrl || CONFIG.text.baseUrl,
        timeoutMs: textCfg.timeoutMs || CONFIG.text.timeoutMs,
        signal,
      }),
      {
        max: retryCfg.max ?? CONFIG.retry.max,
        baseDelayMs: retryCfg.baseDelayMs ?? CONFIG.retry.baseDelayMs,
        signal,
        onRetry,
      },
    );

    onPhase?.('thinking');
    const raw = await callText(messages);

    onPhase?.('parsing');
    let parsed = parseLlmJson(raw);
    let rawResponse;
    let jsonFallback = false;

    if (!parsed.ok) {
      onPhase?.('repairing');
      const repairMessages = buildRepairMessages(messages, raw, settings);
      let repairedRaw = '';
      try {
        repairedRaw = await callText(repairMessages);
      } catch (repairErr) {
        if (repairErr?.name === 'AbortError' || signal?.aborted) {
          throw repairErr;
        }
        repairedRaw = '';
      }

      const repairedParsed = repairedRaw ? parseLlmJson(repairedRaw) : { ok: false };
      if (repairedParsed.ok) {
        parsed = repairedParsed;
      } else {
        rawResponse = String(raw ?? '');
        jsonFallback = true;
        parsed = {
          ok: true,
          data: {
            narrative: rawResponse.trim() || String(raw ?? ''),
            image_prompt: '',
            suggested_actions: [],
          },
        };
      }
    }

    const turn = {
      index: state.turns.length,
      userInput: String(userInput ?? '').trim(),
      storytellerNote: String(storytellerNote ?? '').trim(),
      narrative: parsed.data.narrative,
      imagePrompt: parsed.data.image_prompt || '',
      suggestedActions: Array.isArray(parsed.data.suggested_actions)
        ? parsed.data.suggested_actions
        : [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: state.summary || '',
      summarizedUpToAfter: typeof state.summarizedUpTo === 'number' ? state.summarizedUpTo : -1,
      directivesBefore,
      edited: false,
      createdAt: Date.now(),
    };
    if (rawResponse !== undefined) {
      turn.rawResponse = rawResponse;
    }

    let nextState = appendTurn(state, turn);
    nextState = tickDirectives(nextState);

    onPhase?.('saving');
    await stories.put(nextState);

    const turnsSinceBackup = Number(await meta.get('turnsSinceBackup', 0)) || 0;
    await meta.set('turnsSinceBackup', turnsSinceBackup + 1);

    if (shouldSummarize(nextState, settings) && !signal?.aborted) {
      onPhase?.('summarizing');
      const sumResult = await updateSummary(nextState, settings, { signal });
      if (
        sumResult.summary !== nextState.summary ||
        sumResult.summarizedUpTo !== nextState.summarizedUpTo
      ) {
        nextState = cloneData(nextState);
        nextState.summary = sumResult.summary;
        nextState.summarizedUpTo = sumResult.summarizedUpTo;
        const lastTurn = nextState.turns[nextState.turns.length - 1];
        if (lastTurn) {
          lastTurn.summaryAfter = sumResult.summary;
          lastTurn.summarizedUpToAfter = sumResult.summarizedUpTo;
        }
        nextState.updatedAt = Date.now();
        await stories.put(nextState);
      }
    }

    let imageError = null;
    const freq = settings.image?.frequency ?? CONFIG.image.frequency;
    if (freq === 'everyTurn' && turn.imagePrompt && !signal?.aborted) {
      onPhase?.('image');
      try {
        const imgRes = await generateImageInternal(nextState, turn.index, {
          seed: nextState.imageSeed + turn.index,
          variants: 1,
          signal,
        });
        nextState = imgRes.state;
      } catch (err) {
        if (err?.name !== 'AbortError') {
          imageError = err;
        }
      }
    }

    onPhase?.('done');
    const finalTurn = nextState.turns[nextState.turns.length - 1];
    return { state: nextState, turn: finalTurn, imageError, longContext, jsonFallback };
  } finally {
    storyLocks.delete(storyId);
  }
}

/**
 * Generates the opening scene of a newly created story.
 */
export function startStory(storyId, { onPhase, onRetry, signal } = {}) {
  return playTurn(storyId, '[BEGIN]', { onPhase, onRetry, signal });
}

/**
 * Generates one or more image variants for an existing turn.
 */
export async function generateImageForTurn(storyId, turnIndex, {
  seed,
  variants = 1,
  promptOverride,
  signal,
  onVariant,
  onRetry,
} = {}) {
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  return generateImageInternal(state, turnIndex, {
    seed,
    variants,
    promptOverride,
    signal,
    onVariant,
    onRetry,
  });
}

/**
 * Pops the last turn and replays it (optionally overriding input/note).
 * Restores the previous turn if generation fails or is aborted before saving.
 */
export async function regenerateLastTurn(storyId, {
  userInput,
  storytellerNote,
  onPhase,
  onRetry,
  signal,
} = {}) {
  if (storyLocks.get(storyId)) {
    throw new Error('LOCKED');
  }

  const originalState = await stories.get(storyId);
  if (!originalState) {
    throw new Error('Storia non trovata.');
  }
  if (!originalState.turns.length) {
    throw new Error('Nessun turno da rigenerare.');
  }

  const { state: poppedState, poppedTurn } = popTurn(originalState);
  await stories.put(poppedState);

  try {
    const result = await playTurn(
      storyId,
      userInput ?? poppedTurn.userInput,
      {
        storytellerNote: storytellerNote ?? poppedTurn.storytellerNote ?? '',
        onPhase,
        onRetry,
        signal,
      },
    );
    if (poppedTurn?.imageIds?.length) {
      await images.removeMany(poppedTurn.imageIds);
    }
    return result;
  } catch (err) {
    // Restore original turn & images if regeneration failed before saving the new turn
    await stories.put(originalState);
    throw err;
  }
}

/**
 * Removes the last turn and its images, returning the restored state.
 */
export async function undoLastTurn(storyId) {
  if (storyLocks.get(storyId)) {
    throw new Error('LOCKED');
  }
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  if (!state.turns.length) return state;

  const { state: next, poppedTurn } = popTurn(state);
  if (poppedTurn?.imageIds?.length) {
    await images.removeMany(poppedTurn.imageIds);
  }
  await stories.put(next);
  return next;
}

/**
 * Rewinds the story to `index` (inclusive), deleting images from removed turns.
 */
export async function rewindTo(storyId, index) {
  if (storyLocks.get(storyId)) {
    throw new Error('LOCKED');
  }
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  const { state: next, removedImageIds } = stateRewindTo(state, index);
  if (removedImageIds.length) {
    await images.removeMany(removedImageIds);
  }
  await stories.put(next);
  return next;
}

/**
 * Branches the story from `index` (inclusive), duplicating image blobs into a new story.
 * @returns {Promise<string>} new branched storyId
 */
export async function branchFrom(storyId, index) {
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  const { state: branchedState, imageIdMap } = stateBranchFrom(state, index);

  for (const { oldId, newId } of imageIdMap) {
    const rec = await images.get(oldId);
    if (rec?.blob) {
      await images.put({
        ...rec,
        id: newId,
        storyId: branchedState.storyId,
      });
    }
  }

  await stories.put(branchedState);
  return branchedState.storyId;
}

/**
 * Edits userInput, narrative, or imagePrompt on a turn and persists.
 */
export async function editTurn(storyId, index, patch) {
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  const next = stateEditTurn(state, index, patch);
  await stories.put(next);
  return next;
}

/**
 * Selects one of the generated images for a turn and persists.
 */
export async function selectImage(storyId, turnIndex, imageId) {
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  const next = selectTurnImage(state, turnIndex, imageId);
  await stories.put(next);
  return next;
}

/**
 * Updates the story's running summary manually from the story menu modal.
 */
export async function updateStorySummary(storyId, summaryText) {
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  const next = cloneData(state);
  next.summary = String(summaryText ?? '').trim();
  if (next.turns.length) {
    next.turns[next.turns.length - 1].summaryAfter = next.summary;
  }
  next.updatedAt = Date.now();
  await stories.put(next);
  return next;
}

/**
 * Changes the visual style for the story and persists.
 */
export async function changeStoryStyle(storyId, styleKey) {
  const state = await stories.get(storyId);
  if (!state) {
    throw new Error('Storia non trovata.');
  }
  const next = setStyle(state, styleKey);
  await stories.put(next);
  return next;
}
