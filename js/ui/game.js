/**
 * Main interactive Game screen: sticky header, collapsible image panel,
 * scrollable turn history, sticky composer with suggestions and optional director note,
 * directives drawer, and story menu modal/actions.
 */
import { navigate } from '../app.js';
import { exportStory, exportStoryHtml, saveOrShare } from '../backup.js';
import {
  branchFrom,
  changeStoryStyle,
  editTurn,
  generateImageForTurn,
  playTurn,
  regenerateLastTurn,
  rewindTo,
  startStory,
  undoLastTurn,
  updateStorySummary,
} from '../engine/turnManager.js';
import { I18N } from '../i18n.js';
import { keepAboveKeyboard } from '../platform.js';
import { ProviderError } from '../providers/registry.js';
import { getSettings } from '../settings.js';
import { stories } from '../storage.js';
import { escapeHtml, formatDateStamp } from '../utils.js';
import { confirmDialog, modal, sheet, spinner, toast } from './components.js';
import { createDirectivesDrawer } from './directivesDrawer.js';
import { createImagePanel } from './imagePanel.js';
import { renderTurnList } from './turnView.js';

const IMAGE_COLLAPSED_KEY = 'se.ui.imageCollapsed';
let sessionLongContextWarned = false;

function readImageCollapsed() {
  try {
    return localStorage.getItem(IMAGE_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeImageCollapsed(collapsed) {
  try {
    localStorage.setItem(IMAGE_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function safeFilename(title, ext) {
  const base = String(title || 'storia')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'storia';
  return `${base}-${formatDateStamp()}.${ext}`;
}

function autoGrowTextarea(el, maxHeight = 140) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
}

/**
 * Mounts the Game screen inside `container`.
 * @param {HTMLElement} container
 * @param {{storyId:string}} params
 * @param {URLSearchParams} [_query]
 * @returns {Promise<() => void>}
 */
export async function mountGame(container, { storyId }, _query) {
  let unmounted = false;
  let state = await stories.get(storyId);

  if (unmounted) return () => {};
  if (!state) {
    toast('Storia non trovata.', { type: 'error' });
    navigate('#/');
    return () => {};
  }

  let isGenerating = false;
  let isImageBusy = false;
  let activeTurnController = null;
  let activeImageController = null;
  let imageCollapsed = readImageCollapsed();

  // --- Root layout ---
  const screen = document.createElement('div');
  screen.className = 'screen game-screen';

  // --- Sticky Header ---
  const header = document.createElement('header');
  header.className = 'app-header game-header';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'icon-btn';
  backBtn.setAttribute('aria-label', I18N.common.back);
  backBtn.textContent = '←';
  backBtn.addEventListener('click', () => navigate('#/'));

  const titleEl = document.createElement('h1');
  titleEl.className = 'app-header-title game-header-title';

  const directivesBtn = document.createElement('button');
  directivesBtn.type = 'button';
  directivesBtn.className = 'icon-btn';
  directivesBtn.setAttribute('aria-label', I18N.directives.title);
  directivesBtn.textContent = '📜';

  const directivesBadge = document.createElement('span');
  directivesBadge.className = 'badge-count';
  directivesBadge.hidden = true;
  directivesBtn.appendChild(directivesBadge);

  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'icon-btn';
  menuBtn.setAttribute('aria-label', 'Menu storia');
  menuBtn.textContent = '⋮';

  header.append(backBtn, titleEl, directivesBtn, menuBtn);

  // --- Collapsible Image Panel ---
  const imageSection = document.createElement('section');
  imageSection.className = 'game-image-section';

  const imageCollapseBtn = document.createElement('button');
  imageCollapseBtn.type = 'button';
  imageCollapseBtn.className = 'game-image-toggle';

  const imagePanelHost = document.createElement('div');
  imagePanelHost.className = 'game-image-host';

  function syncImageCollapseUi() {
    imagePanelHost.hidden = imageCollapsed;
    imageCollapseBtn.setAttribute('aria-expanded', imageCollapsed ? 'false' : 'true');
    imageCollapseBtn.textContent = imageCollapsed
      ? `▼ ${I18N.game.imageCollapsed}`
      : `▲ ${I18N.game.imageExpanded}`;
  }

  imageCollapseBtn.addEventListener('click', () => {
    imageCollapsed = !imageCollapsed;
    writeImageCollapsed(imageCollapsed);
    syncImageCollapseUi();
  });

  syncImageCollapseUi();
  imageSection.append(imageCollapseBtn, imagePanelHost);

  // --- Narration Stream ---
  const stream = document.createElement('main');
  stream.className = 'game-stream';

  const turnListEl = document.createElement('div');
  turnListEl.className = 'turn-list';
  stream.appendChild(turnListEl);

  // --- Bottom Sticky Composer ---
  const composer = document.createElement('footer');
  composer.className = 'game-composer';

  const suggestionsRow = document.createElement('div');
  suggestionsRow.className = 'suggestions-row';
  suggestionsRow.hidden = true;

  const phaseBar = document.createElement('div');
  phaseBar.className = 'composer-phase-bar';
  phaseBar.hidden = true;

  const phaseLeft = document.createElement('div');
  phaseLeft.className = 'composer-phase-left';
  const phaseSpinner = spinner();
  const phaseText = document.createElement('span');
  phaseText.className = 'composer-phase-text';
  phaseLeft.append(phaseSpinner, phaseText);

  const abortBtn = document.createElement('button');
  abortBtn.type = 'button';
  abortBtn.className = 'btn btn-sm btn-danger';
  abortBtn.textContent = I18N.common.cancel;
  abortBtn.addEventListener('click', () => {
    activeTurnController?.abort();
  });
  phaseBar.append(phaseLeft, abortBtn);

  const inputRow = document.createElement('div');
  inputRow.className = 'composer-input-row';

  const actionInput = document.createElement('textarea');
  actionInput.className = 'composer-textarea';
  actionInput.rows = 1;
  actionInput.placeholder = I18N.game.actionPlaceholder;
  actionInput.setAttribute('aria-label', I18N.game.actionPlaceholder);

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'btn btn-gold composer-send-btn';
  sendBtn.setAttribute('aria-label', I18N.game.sendAria);
  sendBtn.textContent = '➤';

  inputRow.append(actionInput, sendBtn);

  // Optional Director Note ("Regia")
  const directorToggle = document.createElement('button');
  directorToggle.type = 'button';
  directorToggle.className = 'director-toggle-btn';
  directorToggle.setAttribute('aria-expanded', 'false');
  directorToggle.textContent = `${I18N.game.directorToggle} ▾`;

  const directorBox = document.createElement('div');
  directorBox.className = 'director-box';
  directorBox.hidden = true;

  const directorInput = document.createElement('textarea');
  directorInput.className = 'director-textarea';
  directorInput.rows = 2;
  directorInput.placeholder = I18N.game.directorPlaceholder;
  directorInput.setAttribute('aria-label', I18N.game.directorPlaceholder);
  directorBox.appendChild(directorInput);

  directorToggle.addEventListener('click', () => {
    const opening = directorBox.hidden;
    directorBox.hidden = !opening;
    directorToggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
    directorToggle.textContent = opening
      ? `${I18N.game.directorToggle} ▴`
      : `${I18N.game.directorToggle} ▾`;
    if (opening) {
      directorInput.focus();
    }
  });

  composer.append(suggestionsRow, phaseBar, inputRow, directorToggle, directorBox);

  screen.append(header, imageSection, stream, composer);
  container.appendChild(screen);

  const cleanupKeyboard = keepAboveKeyboard(composer);

  // --- Helpers ---
  function showProviderError(err) {
    if (!err || err.name === 'AbortError') return;
    if (err instanceof ProviderError) {
      const msg = I18N.errors[err.kind] || I18N.errors.unknown;
      const action = err.kind === 'auth'
        ? { label: I18N.home.goToSettings, onClick: () => navigate('#/settings') }
        : null;
      toast(msg, { type: 'error', duration: 6000, action });
      return;
    }
    toast(err?.message || I18N.errors.unknown, { type: 'error', duration: 5000 });
  }

  function updateHeader() {
    const turnNum = state?.turns?.length || 0;
    titleEl.textContent = `${state?.title || 'Storia'} · ${I18N.game.turnLabel(turnNum)}`;
  }

  function updateDirectivesBadge() {
    const count = state?.activeDirectives?.length || 0;
    directivesBadge.textContent = String(count);
    directivesBadge.hidden = count === 0;
  }

  function renderSuggestions() {
    suggestionsRow.innerHTML = '';
    const settings = getSettings();
    const showSuggestions = settings.narrative?.suggestedActions !== false;
    const lastTurn = state?.turns?.length ? state.turns[state.turns.length - 1] : null;
    const actions = Array.isArray(lastTurn?.suggestedActions) ? lastTurn.suggestedActions : [];

    if (!showSuggestions || isGenerating || !actions.length) {
      suggestionsRow.hidden = true;
      return;
    }

    for (const text of actions) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip suggestion-chip';
      chip.textContent = `→ ${text}`;
      chip.addEventListener('click', () => {
        actionInput.value = text;
        autoGrowTextarea(actionInput);
        actionInput.focus();
      });
      suggestionsRow.appendChild(chip);
    }
    suggestionsRow.hidden = false;
  }

  function setBusyUi(busy, phase = 'thinking') {
    isGenerating = busy;
    actionInput.disabled = busy;
    directorInput.disabled = busy;
    sendBtn.disabled = busy;
    phaseBar.hidden = !busy;
    if (busy) {
      phaseText.textContent = I18N.phases[phase] || I18N.common.loading;
    }
    turnListHandle.setDisabled(busy);
    renderSuggestions();
  }

  function scrollToTurn(turnIndex, behavior = 'smooth') {
    const el = turnListHandle.getTurnElement(turnIndex);
    if (el) {
      el.scrollIntoView({ behavior, block: 'start' });
    }
  }

  // --- Panels ---
  const directivesDrawer = createDirectivesDrawer({
    storyId,
    getState: () => state,
    onChange: (updatedState) => {
      if (unmounted || !updatedState) return;
      state = updatedState;
      updateDirectivesBadge();
    },
  });
  directivesBtn.addEventListener('click', () => directivesDrawer.open());

  async function handleRequestImage(opts = {}) {
    if (unmounted || !state?.turns?.length) return;
    if (isImageBusy) return;

    const lastTurn = state.turns[state.turns.length - 1];
    const targetIndex = typeof opts.turnIndex === 'number' ? opts.turnIndex : lastTurn.index;
    const variants = typeof opts.variants === 'number' ? opts.variants : 1;
    const isLastTurn = targetIndex === lastTurn.index;

    isImageBusy = true;
    const ctrl = new AbortController();
    activeImageController = ctrl;

    if (isLastTurn) {
      if (variants > 1) {
        imagePanel.showVariantsLoading(variants);
      } else {
        imagePanel.setLoading(true);
      }
    }

    try {
      const result = await generateImageForTurn(storyId, targetIndex, {
        seed: opts.seed,
        variants,
        promptOverride: opts.promptOverride,
        signal: ctrl.signal,
        onRetry: () => {
          if (!unmounted) toast(I18N.errors.rateRetrying, { type: 'warn', duration: 3000 });
        },
        onVariant: (_id, updatedState) => {
          if (unmounted) return;
          state = updatedState;
          imagePanel.render(state);
        },
      });
      if (unmounted) return result;
      state = result.state;
      imagePanel.render(state);
      renderTurns({ scrollToLast: false });
      return result;
    } catch (err) {
      if (!unmounted) {
        showProviderError(err);
        imagePanel.render(state);
      }
    } finally {
      if (activeImageController === ctrl) activeImageController = null;
      isImageBusy = false;
      if (!unmounted && isLastTurn) {
        imagePanel.setLoading(false);
      }
    }
  }

  const imagePanel = createImagePanel(imagePanelHost, {
    storyId,
    getState: () => state,
    onStyleChange: async (styleKey) => {
      if (unmounted) return;
      state = await changeStoryStyle(storyId, styleKey);
      imagePanel.render(state);
    },
    onRequestImage: handleRequestImage,
  });

  // --- Turn actions & list ---
  function openEditTurnModal(turn) {
    const form = document.createElement('div');
    form.className = 'edit-turn-form';

    let userTextarea = null;
    if (turn.userInput && turn.userInput !== '[BEGIN]') {
      const userField = document.createElement('label');
      userField.className = 'field';
      const lbl = document.createElement('span');
      lbl.className = 'field-label';
      lbl.textContent = 'Azione';
      userTextarea = document.createElement('textarea');
      userTextarea.rows = 2;
      userTextarea.value = turn.userInput;
      userField.append(lbl, userTextarea);
      form.appendChild(userField);
    }

    const narField = document.createElement('label');
    narField.className = 'field';
    const narLbl = document.createElement('span');
    narLbl.className = 'field-label';
    narLbl.textContent = 'Narrativa';
    const narTextarea = document.createElement('textarea');
    narTextarea.rows = 8;
    narTextarea.value = turn.narrative || '';
    narField.append(narLbl, narTextarea);
    form.appendChild(narField);

    modal({
      title: `Modifica turno ${Number(turn.index) + 1}`,
      content: form,
      actions: [
        { label: I18N.common.cancel, className: 'btn' },
        {
          label: I18N.common.save,
          className: 'btn btn-gold',
          onClick: async (close) => {
            const patch = {
              narrative: narTextarea.value,
            };
            if (userTextarea) {
              patch.userInput = userTextarea.value;
            }
            try {
              state = await editTurn(storyId, turn.index, patch);
              close();
              if (!unmounted) {
                renderTurns({ scrollToLast: false });
                toast('Turno aggiornato.', { type: 'ok' });
              }
            } catch (err) {
              toast(err?.message || I18N.errors.unknown, { type: 'error' });
            }
          },
        },
      ],
    });
  }

  async function handleRewind(turn) {
    if (isGenerating) return;
    const confirmed = await confirmDialog({
      title: I18N.game.rewindConfirmTitle,
      message: I18N.game.rewindConfirmMsg(Number(turn.index) + 1),
      confirmText: I18N.common.confirm,
      danger: true,
    });
    if (!confirmed || unmounted) return;
    try {
      state = await rewindTo(storyId, turn.index);
      if (unmounted) return;
      updateHeader();
      updateDirectivesBadge();
      imagePanel.render(state);
      renderTurns({ scrollToLast: true });
    } catch (err) {
      toast(err?.message || I18N.errors.unknown, { type: 'error' });
    }
  }

  async function handleBranch(turn) {
    if (isGenerating) return;
    try {
      const newStoryId = await branchFrom(storyId, turn.index);
      if (unmounted) return;
      toast(I18N.game.branchCreated, { type: 'ok' });
      navigate(`#/play/${newStoryId}`);
    } catch (err) {
      toast(err?.message || I18N.errors.unknown, { type: 'error' });
    }
  }

  async function handleUndo() {
    if (isGenerating || !state?.turns?.length) return;
    const lastTurn = state.turns[state.turns.length - 1];
    try {
      state = await undoLastTurn(storyId);
      if (unmounted) return;
      if (lastTurn?.userInput && lastTurn.userInput !== '[BEGIN]' && !actionInput.value.trim()) {
        actionInput.value = lastTurn.userInput;
        autoGrowTextarea(actionInput);
      }
      updateHeader();
      updateDirectivesBadge();
      imagePanel.render(state);
      renderTurns({ scrollToLast: false });
    } catch (err) {
      toast(err?.message || I18N.errors.unknown, { type: 'error' });
    }
  }

  async function runTurnTask(taskFn, { clearInputsOnSuccess = false } = {}) {
    if (isGenerating || unmounted) return;

    const ctrl = new AbortController();
    activeTurnController = ctrl;
    setBusyUi(true, 'thinking');

    let scrolledDuringImage = false;
    try {
      const res = await taskFn({
        signal: ctrl.signal,
        onRetry: () => {
          if (!unmounted) {
            toast(I18N.errors.rateRetrying, { type: 'warn', duration: 3000 });
          }
        },
        onPhase: (phase) => {
          if (unmounted) return;
          phaseText.textContent = I18N.phases[phase] || I18N.common.loading;
          if (phase === 'image') {
            imagePanel.setLoading(true);
            stories.get(storyId).then((saved) => {
              if (unmounted || !saved) return;
              state = saved;
              updateHeader();
              updateDirectivesBadge();
              renderTurns({ scrollToLast: true });
              scrolledDuringImage = true;
              imagePanel.render(state);
            }).catch(() => {});
          }
        },
      });

      if (unmounted) return;
      state = res.state;
      if (clearInputsOnSuccess) {
        actionInput.value = '';
        autoGrowTextarea(actionInput);
        directorInput.value = '';
      }

      updateHeader();
      updateDirectivesBadge();
      imagePanel.setLoading(false);
      imagePanel.render(state);
      renderTurns({ scrollToLast: !scrolledDuringImage });

      if (res.jsonFallback) {
        toast(I18N.errors.bad_json, { type: 'warn', duration: 5000 });
      }
      if (res.imageError) {
        showProviderError(res.imageError);
      }
      if (res.longContext && !sessionLongContextWarned) {
        sessionLongContextWarned = true;
        toast(I18N.game.longContextWarn, { type: 'warn', duration: 6000 });
      }
    } catch (err) {
      if (!unmounted) {
        imagePanel.setLoading(false);
        showProviderError(err);
      }
    } finally {
      if (activeTurnController === ctrl) activeTurnController = null;
      if (!unmounted) {
        setBusyUi(false);
      }
    }
  }

  const turnListHandle = renderTurnList(turnListEl, state.turns, {
    disabled: isGenerating,
    onEdit: openEditTurnModal,
    onRewind: handleRewind,
    onBranch: handleBranch,
    onGenerateImage: (turn) => handleRequestImage({ turnIndex: turn.index, variants: 1 }),
    onRegenerate: () => runTurnTask((opts) => regenerateLastTurn(storyId, opts)),
    onUndo: handleUndo,
  });

  function renderTurns({ scrollToLast = false } = {}) {
    turnListHandle.render(state?.turns || [], { disabled: isGenerating });
    renderSuggestions();
    if (scrollToLast && state?.turns?.length) {
      const last = state.turns[state.turns.length - 1];
      if (last) {
        requestAnimationFrame(() => scrollToTurn(last.index, 'smooth'));
      }
    }
  }

  // --- Composer Submit ---
  function submitAction() {
    if (isGenerating) return;
    const text = actionInput.value.trim();
    if (!text) {
      actionInput.focus();
      return;
    }
    const note = directorInput.value.trim();
    runTurnTask(
      (opts) => playTurn(storyId, text, { storytellerNote: note, ...opts }),
      { clearInputsOnSuccess: true },
    );
  }

  sendBtn.addEventListener('click', submitAction);
  actionInput.addEventListener('input', () => autoGrowTextarea(actionInput));
  actionInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submitAction();
    }
  });
  directorInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submitAction();
    }
  });

  // --- Story Menu (⋮) ---
  function openSummaryModal() {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const ta = document.createElement('textarea');
    ta.rows = 8;
    ta.value = state.summary || '';
    ta.placeholder = I18N.game.summaryEmpty;
    wrap.appendChild(ta);

    modal({
      title: I18N.game.storyMenuSummary,
      content: wrap,
      actions: [
        { label: I18N.common.cancel, className: 'btn' },
        {
          label: I18N.common.save,
          className: 'btn btn-gold',
          onClick: async (close) => {
            try {
              state = await updateStorySummary(storyId, ta.value);
              close();
              if (!unmounted) toast('Riassunto salvato.', { type: 'ok' });
            } catch (err) {
              toast(err?.message || I18N.errors.unknown, { type: 'error' });
            }
          },
        },
      ],
    });
  }

  function openCharactersModal() {
    const parts = [];
    parts.push(`<div class="info-kv"><strong>Setting</strong><div class="muted" style="white-space:pre-wrap">${escapeHtml(state.setting || '')}</div></div>`);
    for (const c of state.selectedCharacters || []) {
      const isProtag = state.protagonistId && c.id === state.protagonistId;
      parts.push(`
        <div class="info-kv">
          <strong>${escapeHtml(c.name)}${isProtag ? ' (Protagonista)' : ''}</strong>
          <div class="muted" style="white-space:pre-wrap">${escapeHtml(c.description || '')}</div>
        </div>
      `);
    }
    modal({
      title: I18N.game.storyMenuCharacters,
      content: parts.join(''),
      actions: [{ label: I18N.common.close, className: 'btn btn-gold' }],
    });
  }

  menuBtn.addEventListener('click', () => {
    const items = [
      {
        label: I18N.game.storyMenuSummary,
        onClick: openSummaryModal,
      },
      {
        label: I18N.game.storyMenuCharacters,
        onClick: openCharactersModal,
      },
      {
        label: I18N.game.storyMenuExportHtml,
        onClick: async () => {
          try {
            const blob = await exportStoryHtml(storyId);
            await saveOrShare(blob, safeFilename(state.title, 'html'), 'text/html');
          } catch (err) {
            toast(err?.message || I18N.errors.unknown, { type: 'error' });
          }
        },
      },
      {
        label: I18N.game.storyMenuExportJson,
        onClick: async () => {
          try {
            const blob = await exportStory(storyId);
            await saveOrShare(blob, safeFilename(state.title, 'json'), 'application/json');
          } catch (err) {
            toast(err?.message || I18N.errors.unknown, { type: 'error' });
          }
        },
      },
    ];

    if (state?.turns?.length) {
      const lastTurn = state.turns[state.turns.length - 1];
      items.push({
        label: I18N.game.storyMenuRegenImage,
        onClick: () => handleRequestImage({
          turnIndex: lastTurn.index,
          variants: 1,
          seed: Math.floor(Math.random() * 1_000_000) + 1,
        }),
      });
    }

    sheet({
      title: state?.title || 'Storia',
      items,
    });
  });

  // --- Initial Render & T2.6 Auto-Start ---
  updateHeader();
  updateDirectivesBadge();
  imagePanel.render(state);
  renderSuggestions();

  if (state.turns.length === 0) {
    runTurnTask((opts) => startStory(storyId, opts));
  } else {
    const last = state.turns[state.turns.length - 1];
    requestAnimationFrame(() => scrollToTurn(last.index, 'auto'));
  }

  return () => {
    unmounted = true;
    activeTurnController?.abort();
    activeImageController?.abort();
    cleanupKeyboard?.();
    imagePanel?.destroy?.();
    directivesDrawer?.destroy?.();
    turnListHandle?.disconnect?.();
  };
}
