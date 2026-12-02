/**
 * Backup export/import (JSON & self-contained HTML), native share/save, and backup reminders.
 */
import { characters, stories, images, meta, clearAllStores } from './storage.js';
import { getSettings } from './settings.js';
import { shareFile } from './platform.js';
import {
  blobToBase64,
  base64ToBlob,
  escapeHtml,
  formatNarrativeHtml,
  formatDateShort,
} from './utils.js';

const SNOOZE_KEY = 'se.backupRemindSnoozeUntil';

function sanitizeImageMime(mime) {
  return /^image\/[a-z0-9.+-]+$/i.test(mime || '') ? mime : 'image/png';
}

/**
 * Serializes backup data into a Blob via string chunks to avoid large contiguous strings on iOS.
 * @param {{characters:any[], stories:any[], imageRecords:any[]}} payload
 * @returns {Promise<Blob>}
 */
async function buildBackupBlob({ characters: chars, stories: storyList, imageRecords }) {
  const chunks = [
    `{"format":"story-engine-backup","version":1,"exportedAt":${Date.now()},`,
    `"characters":${JSON.stringify(chars)},`,
    `"stories":${JSON.stringify(storyList)},`,
    '"images":[',
  ];

  let firstImg = true;
  for (const rec of imageRecords) {
    if (!rec?.blob) continue;
    const b64 = await blobToBase64(rec.blob);
    const serialized = JSON.stringify({
      ...rec,
      blob: b64,
      type: rec.blob.type || 'image/png',
    });
    if (!firstImg) chunks.push(',');
    firstImg = false;
    chunks.push(serialized);
  }

  chunks.push(']}');
  return new Blob(chunks, { type: 'application/json' });
}

/**
 * Exports all characters, stories, and optionally all images as a JSON backup Blob.
 * @param {{includeImages?:boolean}} [opts]
 * @returns {Promise<Blob>}
 */
export async function exportAll({ includeImages = true } = {}) {
  const [chars, storyList] = await Promise.all([characters.list(), stories.listFull()]);
  const imageRecords = includeImages ? await images.listAll() : [];
  return buildBackupBlob({ characters: chars, stories: storyList, imageRecords });
}

/**
 * Exports a single story, its character snapshots, and its images as a JSON backup Blob.
 * @param {string} storyId
 * @returns {Promise<Blob>}
 */
export async function exportStory(storyId) {
  const story = await stories.get(storyId);
  if (!story) throw new Error('Storia non trovata.');
  const imageRecords = await images.listByStory(storyId);
  return buildBackupBlob({
    characters: story.selectedCharacters || [],
    stories: [story],
    imageRecords,
  });
}

/**
 * Exports a single story as a self-contained HTML file with embedded images and print-friendly PDF styling.
 * @param {string} storyId
 * @returns {Promise<Blob>}
 */
export async function exportStoryHtml(storyId) {
  const story = await stories.get(storyId);
  if (!story) throw new Error('Storia non trovata.');

  const imageRecords = await images.listByStory(storyId);
  const imageMap = new Map(imageRecords.map((r) => [r.id, r]));

  const chunks = [];
  const safeTitle = escapeHtml(story.title || 'Storia');
  const createdLabel = escapeHtml(formatDateShort(story.createdAt));

  chunks.push(`<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle} — Story Engine</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px 18px 48px;
    background: #07070a;
    color: #e6e1f5;
    font-family: -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
    line-height: 1.6;
  }
  main { max-width: 720px; margin: 0 auto; }
  header { border-bottom: 1px solid #2b2838; padding-bottom: 16px; margin-bottom: 24px; }
  h1 {
    margin: 0 0 6px;
    font-family: "American Typewriter", "Courier New", monospace;
    color: #d0bcff;
    font-size: 26px;
    line-height: 1.25;
  }
  .meta { color: #938f99; font-size: 14px; }
  .box {
    background: #111118;
    border: 1px solid #2b2838;
    border-radius: 12px;
    padding: 14px 16px;
    margin-bottom: 18px;
  }
  .box h2 { margin: 0 0 8px; font-size: 15px; color: #d0bcff; text-transform: uppercase; letter-spacing: 0.04em; }
  .char-item { margin-bottom: 10px; }
  .char-item:last-child { margin-bottom: 0; }
  .char-name { font-weight: 600; color: #f0b43e; }
  .char-desc { margin: 2px 0 0; font-size: 14px; color: #c8c3d6; white-space: pre-wrap; }
  .turn { margin-bottom: 28px; padding-bottom: 22px; border-bottom: 1px solid #1e1b29; }
  .turn-num { font-size: 12px; color: #938f99; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 8px; }
  .turn-action { color: #c2b87c; font-style: italic; margin-bottom: 8px; }
  .turn-note { color: #d0bcff; font-size: 13px; margin-bottom: 8px; }
  .turn-narrative { font-family: "Iowan Old Style", Georgia, "Times New Roman", serif; font-size: 17px; line-height: 1.68; }
  .turn-narrative p { margin: 0 0 12px; }
  .turn-narrative p:last-child { margin-bottom: 0; }
  .turn-image { margin: 14px 0 0; }
  .turn-image img { display: block; width: 100%; height: auto; border-radius: 12px; border: 1px solid #2b2838; }
  @media print {
    :root { color-scheme: light; }
    body { background: #ffffff; color: #16161a; padding: 0; }
    header { border-bottom-color: #cccccc; }
    h1, .box h2 { color: #3d2775; }
    .meta, .turn-num { color: #555555; }
    .box { background: #f7f7fa; border-color: #dddddd; page-break-inside: avoid; }
    .char-name { color: #7a5200; }
    .char-desc { color: #222222; }
    .turn { border-bottom-color: #dddddd; }
    .turn-action { color: #5c4a00; }
    .turn-note { color: #3d2775; }
    .turn-image { page-break-inside: avoid; }
    .turn-image img { border-color: #cccccc; }
  }
</style>
</head>
<body>
<main>
  <header>
    <h1>${safeTitle}</h1>
    <div class="meta">Creata il ${createdLabel} · ${(story.turns || []).length} turni</div>
  </header>
  <section class="box">
    <h2>Setting</h2>
    <div>${formatNarrativeHtml(story.setting)}</div>
  </section>
`);

  if (Array.isArray(story.selectedCharacters) && story.selectedCharacters.length) {
    chunks.push('  <section class="box">\n    <h2>Personaggi</h2>\n');
    for (const c of story.selectedCharacters) {
      const isProtag = story.protagonistId && c.id === story.protagonistId;
      chunks.push(`    <div class="char-item">
      <div class="char-name">${escapeHtml(c.name)}${isProtag ? ' (Protagonista)' : ''}</div>
      <p class="char-desc">${escapeHtml(c.description)}</p>
    </div>\n`);
    }
    chunks.push('  </section>\n');
  }

  for (const turn of story.turns || []) {
    chunks.push(`  <article class="turn">
    <div class="turn-num">Turno ${Number(turn.index) + 1}</div>\n`);
    if (turn.userInput && turn.userInput !== '[BEGIN]') {
      chunks.push(`    <div class="turn-action">Tu: ${escapeHtml(turn.userInput)}</div>\n`);
    }
    if (turn.storytellerNote) {
      chunks.push(`    <div class="turn-note">🎬 ${escapeHtml(turn.storytellerNote)}</div>\n`);
    }
    chunks.push(`    <div class="turn-narrative">${formatNarrativeHtml(turn.narrative)}</div>\n`);

    if (turn.selectedImageId && imageMap.has(turn.selectedImageId)) {
      const imgRec = imageMap.get(turn.selectedImageId);
      if (imgRec?.blob) {
        const b64 = await blobToBase64(imgRec.blob);
        const mime = sanitizeImageMime(imgRec.blob.type);
        chunks.push(`    <figure class="turn-image"><img src="data:${mime};base64,${b64}" alt="Illustrazione turno ${Number(turn.index) + 1}"></figure>\n`);
      }
    }
    chunks.push('  </article>\n');
  }

  chunks.push('</main>\n</body>\n</html>');
  return new Blob(chunks, { type: 'text/html;charset=utf-8' });
}

/**
 * Imports a JSON backup File/Blob or raw JSON string.
 * @param {File|Blob|string} fileOrText
 * @param {{mode?:'merge'|'replace'}} [opts]
 * @returns {Promise<{characters:number, stories:number, images:number}>}
 */
export async function importBackup(fileOrText, { mode = 'merge' } = {}) {
  const raw = typeof fileOrText === 'string'
    ? fileOrText
    : await fileOrText.text();

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('File di backup non valido (JSON non leggibile).');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.format !== 'story-engine-backup' ||
    !Array.isArray(parsed.characters) ||
    !Array.isArray(parsed.stories)
  ) {
    throw new Error('Formato backup non riconosciuto.');
  }

  if (mode === 'replace') {
    await clearAllStores();
  }

  let charCount = 0;
  for (const char of parsed.characters) {
    if (!char?.id) continue;
    if (mode === 'merge') {
      const existing = await characters.get(char.id);
      if (existing && (existing.updatedAt || 0) >= (char.updatedAt || 0)) continue;
    }
    await characters.put(char);
    charCount += 1;
  }

  let storyCount = 0;
  for (const story of parsed.stories) {
    if (!story?.storyId) continue;
    if (mode === 'merge') {
      const existing = await stories.get(story.storyId);
      if (existing && (existing.updatedAt || 0) >= (story.updatedAt || 0)) continue;
    }
    await stories.put(story);
    storyCount += 1;
  }

  let imageCount = 0;
  for (const imgRec of parsed.images || []) {
    if (!imgRec?.id || typeof imgRec.blob !== 'string') continue;
    if (mode === 'merge') {
      const existing = await images.get(imgRec.id);
      if (existing) continue;
    }
    const { type, blob: b64, ...rest } = imgRec;
    const blob = base64ToBlob(b64, sanitizeImageMime(type));
    await images.put({ ...rest, blob });
    imageCount += 1;
  }

  return { characters: charCount, stories: storyCount, images: imageCount };
}

/**
 * Shares or downloads a backup Blob using platform integration.
 * @param {Blob} blob
 * @param {string} filename
 * @param {string} [mime]
 */
export function saveOrShare(blob, filename, mime) {
  return shareFile(blob, filename, mime);
}

/**
 * Evaluates whether the home screen should display a backup reminder banner.
 * @returns {Promise<{remind:boolean, reason:'days'|'turns'|null, value:number}>}
 */
export async function shouldRemindBackup() {
  try {
    const snoozeUntil = Number(localStorage.getItem(SNOOZE_KEY) || 0);
    if (snoozeUntil && Date.now() < snoozeUntil) {
      return { remind: false, reason: null, value: 0 };
    }
  } catch {
    // ignore localStorage access errors
  }

  const settings = getSettings();
  const remindAfterDays = settings.backup?.remindAfterDays ?? 3;
  const remindAfterTurns = settings.backup?.remindAfterTurns ?? 15;

  const [lastBackupAt, turnsSinceBackup] = await Promise.all([
    meta.get('lastBackupAt', null),
    meta.get('turnsSinceBackup', 0),
  ]);

  if (typeof lastBackupAt === 'number' && lastBackupAt > 0) {
    const days = Math.floor((Date.now() - lastBackupAt) / 86400000);
    if (days >= remindAfterDays) {
      return { remind: true, reason: 'days', value: days };
    }
  }

  const turns = Number(turnsSinceBackup) || 0;
  if (turns >= remindAfterTurns) {
    return { remind: true, reason: 'turns', value: turns };
  }

  return { remind: false, reason: null, value: 0 };
}

/**
 * Hides backup reminder banner for the given number of hours.
 * @param {number} [hours]
 */
export function snoozeBackupReminder(hours = 24) {
  const until = Date.now() + hours * 3600 * 1000;
  localStorage.setItem(SNOOZE_KEY, String(until));
}

/**
 * Updates backup metadata timestamps and resets turnsSinceBackup counter.
 */
export async function markBackupDone() {
  await Promise.all([
    meta.set('lastBackupAt', Date.now()),
    meta.set('turnsSinceBackup', 0),
  ]);
  try {
    localStorage.removeItem(SNOOZE_KEY);
  } catch {
    // ignore
  }
}
