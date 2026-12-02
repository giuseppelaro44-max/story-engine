import { CONFIG } from '../config.js';
import { cloneData, formatDateShort, uuid } from './utils.js';

/** @typedef {{ id:string, name:string, description:string, createdAt:number, updatedAt:number }} Character */
/** @typedef {{ id:string, text:string, turnsLeft:number|null, createdAt:number }} Directive */
/** @typedef {{
 *   index:number,
 *   userInput:string,
 *   storytellerNote:string,
 *   narrative:string,
 *   imagePrompt:string,
 *   suggestedActions:string[],
 *   imageIds:string[],
 *   selectedImageId:string|null,
 *   summaryAfter:string,
 *   summarizedUpToAfter?:number,
 *   directivesBefore:Directive[],
 *   edited:boolean,
 *   createdAt:number,
 *   rawResponse?:string,
 * }} Turn */
/** @typedef {{
 *   storyId:string,
 *   title:string,
 *   setting:string,
 *   selectedCharacters:Character[],
 *   protagonistId:string|null,
 *   activeDirectives:Directive[],
 *   summary:string,
 *   summarizedUpTo:number,
 *   currentImagePrompt:string,
 *   selectedStyle:string,
 *   imageSeed:number,
 *   turns:Turn[],
 *   parentStoryId:string|null,
 *   parentTitle?:string|null,
 *   createdAt:number,
 *   updatedAt:number,
 *   schemaVersion:1,
 * }} GameState */

/**
 * @param {{name:string, description:string, id?:string}} input
 * @returns {Character}
 */
export function createCharacter({ name, description, id = uuid() }) {
  const now = Date.now();
  return {
    id,
    name: String(name || '').trim(),
    description: String(description || '').trim(),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * @param {{title?:string, setting:string, characters:Character[], protagonistId?:string|null, style?:string}} input
 * @returns {GameState}
 */
export function createStory({ title, setting, characters, protagonistId = null, style = CONFIG.defaultStyle }) {
  const now = Date.now();
  const cleanTitle = String(title || '').trim() || `Storia del ${formatDateShort(now)}`;
  const validProtagonist = characters.some((c) => c.id === protagonistId) ? protagonistId : null;
  return {
    storyId: uuid(),
    title: cleanTitle,
    setting: String(setting || '').trim(),
    selectedCharacters: cloneData(characters),
    protagonistId: validProtagonist,
    activeDirectives: [],
    summary: '',
    summarizedUpTo: -1,
    currentImagePrompt: '',
    selectedStyle: CONFIG.styles[style] ? style : CONFIG.defaultStyle,
    imageSeed: Math.floor(Math.random() * 1_000_000) + 1,
    turns: [],
    parentStoryId: null,
    parentTitle: null,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

/**
 * @param {GameState} state
 * @param {string} text
 * @param {number|null} turnsLeft
 * @returns {GameState}
 */
export function addDirective(state, text, turnsLeft = null) {
  const clean = String(text || '').trim();
  if (!clean) return state;
  const parsedTurns = turnsLeft === null || turnsLeft === '' ? null : Math.max(1, Number(turnsLeft) || 1);
  const next = cloneData(state);
  next.activeDirectives.push({
    id: uuid(),
    text: clean,
    turnsLeft: parsedTurns,
    createdAt: Date.now(),
  });
  next.updatedAt = Date.now();
  return next;
}

/**
 * @param {GameState} state
 * @param {string} id
 * @returns {GameState}
 */
export function removeDirective(state, id) {
  const next = cloneData(state);
  next.activeDirectives = next.activeDirectives.filter((d) => d.id !== id);
  next.updatedAt = Date.now();
  return next;
}

/**
 * Decrements finite-duration directives and removes those reaching 0.
 * @param {GameState} state
 * @returns {GameState}
 */
export function tickDirectives(state) {
  const next = cloneData(state);
  next.activeDirectives = next.activeDirectives
    .map((d) => (d.turnsLeft === null ? d : { ...d, turnsLeft: d.turnsLeft - 1 }))
    .filter((d) => d.turnsLeft === null || d.turnsLeft > 0);
  next.updatedAt = Date.now();
  return next;
}

/**
 * Appends a turn to the story state.
 * @param {GameState} state
 * @param {Turn} turn
 * @returns {GameState}
 */
export function appendTurn(state, turn) {
  const next = cloneData(state);
  next.turns.push(cloneData(turn));
  if (turn.imagePrompt) {
    next.currentImagePrompt = turn.imagePrompt;
  }
  next.updatedAt = Date.now();
  return next;
}

/**
 * Removes the last turn and restores summary, summarizedUpTo, and activeDirectives.
 * @param {GameState} state
 * @returns {{state:GameState, poppedTurn:Turn|null}}
 */
export function popTurn(state) {
  if (!state.turns.length) return { state, poppedTurn: null };
  const next = cloneData(state);
  const poppedTurn = next.turns.pop();
  const prevTurn = next.turns.length ? next.turns[next.turns.length - 1] : null;

  next.summary = prevTurn ? prevTurn.summaryAfter : '';
  next.summarizedUpTo = prevTurn && typeof prevTurn.summarizedUpToAfter === 'number'
    ? prevTurn.summarizedUpToAfter
    : -1;
  next.activeDirectives = cloneData(poppedTurn.directivesBefore || []);
  next.currentImagePrompt = prevTurn?.imagePrompt || '';
  next.updatedAt = Date.now();

  return { state: next, poppedTurn };
}

/**
 * Keeps turns 0..targetIndex, restoring summary and directives consistently.
 * @param {GameState} state
 * @param {number} targetIndex
 * @returns {{state:GameState, removedImageIds:string[]}}
 */
export function rewindTo(state, targetIndex) {
  if (targetIndex < 0 || targetIndex >= state.turns.length - 1) {
    return { state, removedImageIds: [] };
  }
  const next = cloneData(state);
  const removed = next.turns.slice(targetIndex + 1);
  next.turns = next.turns.slice(0, targetIndex + 1);

  const last = next.turns[next.turns.length - 1];
  const firstRemoved = removed[0];

  next.summary = last ? last.summaryAfter : '';
  next.summarizedUpTo = last && typeof last.summarizedUpToAfter === 'number'
    ? last.summarizedUpToAfter
    : -1;
  next.activeDirectives = cloneData(firstRemoved?.directivesBefore || []);
  next.currentImagePrompt = last?.imagePrompt || '';
  next.updatedAt = Date.now();

  const removedImageIds = removed.flatMap((t) => t.imageIds || []);
  return { state: next, removedImageIds };
}

/**
 * Creates a branched copy of the story up to targetIndex (inclusive).
 * Produces an imageIdMap (oldId -> newId) so the caller can duplicate image blobs.
 * @param {GameState} state
 * @param {number} targetIndex
 * @returns {{state:GameState, imageIdMap:Array<{oldId:string, newId:string, turnIndex:number}>}}
 */
export function branchFrom(state, targetIndex) {
  const now = Date.now();
  const next = cloneData(state);
  const clamped = Math.max(0, Math.min(targetIndex, next.turns.length - 1));
  const kept = next.turns.slice(0, clamped + 1);
  const firstDiscarded = next.turns[clamped + 1];
  const lastKept = kept[kept.length - 1];
  const imageIdMap = [];

  next.storyId = uuid();
  next.parentStoryId = state.storyId;
  next.parentTitle = state.title;
  next.title = `${state.title} (ramo)`;
  next.createdAt = now;
  next.updatedAt = now;

  next.turns = kept.map((t) => {
    const oldToNew = new Map();
    const newIds = (t.imageIds || []).map((oldId) => {
      const newId = uuid();
      oldToNew.set(oldId, newId);
      imageIdMap.push({ oldId, newId, turnIndex: t.index });
      return newId;
    });
    return {
      ...t,
      imageIds: newIds,
      selectedImageId: t.selectedImageId ? (oldToNew.get(t.selectedImageId) || null) : null,
    };
  });

  next.summary = lastKept ? lastKept.summaryAfter : '';
  next.summarizedUpTo = lastKept && typeof lastKept.summarizedUpToAfter === 'number'
    ? lastKept.summarizedUpToAfter
    : -1;
  if (firstDiscarded?.directivesBefore) {
    next.activeDirectives = cloneData(firstDiscarded.directivesBefore);
  }
  next.currentImagePrompt = lastKept?.imagePrompt || '';

  return { state: next, imageIdMap };
}

/**
 * Updates userInput, narrative, or imagePrompt on a specific turn.
 * @param {GameState} state
 * @param {number} turnIndex
 * @param {{userInput?:string, narrative?:string, imagePrompt?:string}} patch
 * @returns {GameState}
 */
export function editTurn(state, turnIndex, patch) {
  const next = cloneData(state);
  const turn = next.turns.find((t) => t.index === turnIndex);
  if (!turn) return state;
  if (typeof patch.userInput === 'string') turn.userInput = patch.userInput.trim();
  if (typeof patch.narrative === 'string') turn.narrative = patch.narrative.trim();
  if (typeof patch.imagePrompt === 'string') turn.imagePrompt = patch.imagePrompt.trim();
  turn.edited = true;
  if (turnIndex === next.turns[next.turns.length - 1]?.index && typeof patch.imagePrompt === 'string') {
    next.currentImagePrompt = turn.imagePrompt;
  }
  next.updatedAt = Date.now();
  return next;
}

export function setStyle(state, styleKey) {
  if (!CONFIG.styles[styleKey]) return state;
  const next = cloneData(state);
  next.selectedStyle = styleKey;
  next.updatedAt = Date.now();
  return next;
}

export function attachTurnImage(state, turnIndex, imageId, select = true) {
  const next = cloneData(state);
  const turn = next.turns.find((t) => t.index === turnIndex);
  if (!turn) return state;
  if (!turn.imageIds.includes(imageId)) turn.imageIds.push(imageId);
  if (select || !turn.selectedImageId) turn.selectedImageId = imageId;
  next.updatedAt = Date.now();
  return next;
}

export function selectTurnImage(state, turnIndex, imageId) {
  const next = cloneData(state);
  const turn = next.turns.find((t) => t.index === turnIndex);
  if (!turn || !turn.imageIds.includes(imageId)) return state;
  turn.selectedImageId = imageId;
  next.updatedAt = Date.now();
  return next;
}
