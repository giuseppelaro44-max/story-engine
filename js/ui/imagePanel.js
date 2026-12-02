import { CONFIG } from '../../config.js';
import { I18N } from '../i18n.js';
import { getSettings } from '../settings.js';
import { images, stories } from '../storage.js';
import { shareFile } from '../platform.js';
import { formatDateStamp } from '../utils.js';
import { buildStylePrompt } from '../engine/promptBuilder.js';
import { editTurn, generateImageForTurn, selectImage } from '../engine/turnManager.js';
import { modal, spinner, toast } from './components.js';

const COLLAPSED_STORAGE_KEY = 'se.ui.imageCollapsed';

function readCollapsedPref() {
  try {
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsedPref(collapsed) {
  try {
    localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage restriction errors in private browsing
  }
}

function getOverlayRoot() {
  return document.getElementById('overlay-root') || document.body;
}

function makeFilename(prefix, ext = 'png') {
  const safePrefix = String(prefix || 'story-engine')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'story-engine';
  return `${safePrefix}-${formatDateStamp()}.` + ext;
}

function extFromMime(mime) {
  if (!mime) return 'png';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('svg')) return 'svg';
  return 'png';
}

async function saveImageRecord(imageId, filenamePrefix = 'story-engine') {
  if (!imageId) {
    toast(I18N.game.saveError, { type: 'error' });
    return;
  }
  try {
    const rec = await images.get(imageId);
    if (!rec?.blob) {
      toast(I18N.game.saveError, { type: 'error' });
      return;
    }
    const mime = rec.mime || rec.blob.type || 'image/png';
    const filename = makeFilename(filenamePrefix, extFromMime(mime));
    await shareFile(rec.blob, filename, mime);
  } catch {
    toast(I18N.game.saveError, { type: 'error' });
  }
}

/**
 * Opens a fullscreen pinch-zoom friendly lightbox inside #overlay-root.
 * @param {string} imageId
 * @param {string} [filenamePrefix]
 */
export function openImageLightbox(imageId, filenamePrefix = 'story-engine') {
  if (!imageId) return null;
  const root = getOverlayRoot();

  const backdrop = document.createElement('div');
  backdrop.className = 'lightbox-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Anteprima immagine');

  const topbar = document.createElement('div');
  topbar.className = 'lightbox-topbar';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-gold lightbox-save-btn';
  saveBtn.textContent = `⬇ ${I18N.game.saveImageBtn}`;
  saveBtn.setAttribute('aria-label', I18N.game.saveImageBtn);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn lightbox-close-btn';
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', I18N.common.close);

  topbar.append(saveBtn, closeBtn);

  const stage = document.createElement('div');
  stage.className = 'lightbox-stage';

  const loadingEl = document.createElement('div');
  loadingEl.className = 'lightbox-loading';
  loadingEl.appendChild(spinner());
  stage.appendChild(loadingEl);

  backdrop.append(topbar, stage);
  root.appendChild(backdrop);

  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };

  document.addEventListener('keydown', onKeyDown);
  closeBtn.addEventListener('click', close);
  saveBtn.addEventListener('click', () => saveImageRecord(imageId, filenamePrefix));
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target === stage) close();
  });

  images.getUrl(imageId).then((url) => {
    if (closed) return;
    stage.innerHTML = '';
    if (!url) {
      const msg = document.createElement('p');
      msg.className = 'muted';
      msg.textContent = I18N.game.imageUnavailable;
      stage.appendChild(msg);
      return;
    }
    const img = document.createElement('img');
    img.className = 'lightbox-img';
    img.src = url;
    img.alt = 'Scena del turno';
    stage.appendChild(img);
  }).catch(() => {
    if (closed) return;
    stage.innerHTML = '';
    const msg = document.createElement('p');
    msg.className = 'muted';
    msg.textContent = I18N.game.imageUnavailable;
    stage.appendChild(msg);
  });

  return { close };
}

/**
 * Creates the collapsible scene image panel for the game screen.
 * @param {HTMLElement} container
 * @param {{
 *   storyId: string,
 *   getState?: () => any,
 *   onStyleChange?: (styleKey: string) => (void|Promise<void>),
 *   onRequestImage?: (opts: {mode:'single'|'variants', turnIndex?:number, seed?:number, variants?:number, promptOverride?:string, onVariant?:(imageId:string, idx:number)=>void}) => Promise<any>,
 * }} opts
 */
export function createImagePanel(container, { storyId, getState, onStyleChange, onRequestImage } = {}) {
  let destroyed = false;
  let collapsed = readCollapsedPref();
  let currentState = getState?.() || null;
  let isLoading = false;
  let variantsLoadingTotal = 0;
  let variantProgressIds = [];
  let stageRenderToken = 0;
  let stripRenderToken = 0;
  let activeModal = null;

  const panel = document.createElement('section');
  panel.className = 'image-panel card';
  panel.setAttribute('aria-label', 'Immagine della scena');

  // Header (always visible, preserves collapse toggle across loading updates)
  const header = document.createElement('div');
  header.className = 'image-panel-header';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'image-collapse-toggle';

  const headerLeft = document.createElement('span');
  headerLeft.className = 'image-panel-header-left';

  const titleLabel = document.createElement('span');
  titleLabel.className = 'image-panel-title';
  titleLabel.textContent = 'Scena';

  const styleBadge = document.createElement('span');
  styleBadge.className = 'image-style-badge';

  headerLeft.append(titleLabel, styleBadge);

  const collapseChevron = document.createElement('span');
  collapseChevron.className = 'image-collapse-chevron';
  collapseChevron.setAttribute('aria-hidden', 'true');

  toggleBtn.append(headerLeft, collapseChevron);
  header.appendChild(toggleBtn);

  // Collapsible body
  const body = document.createElement('div');
  body.className = 'image-panel-body';

  const stage = document.createElement('div');
  stage.className = 'image-stage';

  const controls = document.createElement('div');
  controls.className = 'image-controls';

  const styleSelect = document.createElement('select');
  styleSelect.className = 'image-style-select';
  styleSelect.setAttribute('aria-label', I18N.newStory.styleLabel);
  for (const [key, cfg] of Object.entries(CONFIG.styles)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = cfg.label;
    styleSelect.appendChild(opt);
  }

  const variantsBtn = document.createElement('button');
  variantsBtn.type = 'button';
  variantsBtn.className = 'btn image-ctrl-btn';
  variantsBtn.textContent = `🎲 ${I18N.game.variantsBtn}`;

  const promptBtn = document.createElement('button');
  promptBtn.type = 'button';
  promptBtn.className = 'btn image-ctrl-btn';
  promptBtn.textContent = `🔧 ${I18N.game.promptBtn}`;

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'icon-btn image-save-btn';
  saveBtn.textContent = '⬇';
  saveBtn.setAttribute('aria-label', I18N.game.saveImageBtn);

  controls.append(styleSelect, variantsBtn, promptBtn, saveBtn);

  const variantsStrip = document.createElement('div');
  variantsStrip.className = 'variants-strip';
  variantsStrip.hidden = true;

  body.append(stage, controls, variantsStrip);
  panel.append(header, body);

  container.innerHTML = '';
  container.appendChild(panel);

  function latestState() {
    return getState?.() || currentState;
  }

  function getLastTurn(state) {
    const turns = state?.turns;
    return turns?.length ? turns[turns.length - 1] : null;
  }

  function applyCollapseState() {
    panel.classList.toggle('is-collapsed', collapsed);
    body.hidden = collapsed;
    collapseChevron.textContent = collapsed ? '▼' : '▲';
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
    toggleBtn.setAttribute('aria-label', collapsed ? I18N.game.imageCollapsed : I18N.game.imageExpanded);
  }

  function applyAspectClass() {
    const aspect = getSettings().image?.aspect || CONFIG.image.aspect || 'landscape';
    stage.classList.remove('aspect-landscape', 'aspect-portrait', 'aspect-square');
    stage.classList.add(`aspect-${aspect}`);
  }

  function updateHeaderBadge(state) {
    const styleKey = state?.selectedStyle || CONFIG.defaultStyle;
    const styleLabel = CONFIG.styles[styleKey]?.label || styleKey;
    styleBadge.textContent = styleLabel;
  }

  function updateControls(state) {
    const lastTurn = getLastTurn(state);
    const styleKey = state?.selectedStyle || CONFIG.defaultStyle;
    if (CONFIG.styles[styleKey]) {
      styleSelect.value = styleKey;
    }
    const busy = isLoading || variantsLoadingTotal > 0;
    const hasTurn = Boolean(lastTurn);
    const hasPrompt = Boolean(lastTurn?.imagePrompt);
    const hasImage = Boolean(lastTurn?.selectedImageId);

    styleSelect.disabled = busy;
    variantsBtn.disabled = busy || !hasPrompt;
    promptBtn.disabled = busy || !hasTurn;
    saveBtn.disabled = busy || !hasImage;
  }

  function renderStageLoading() {
    stageRenderToken += 1;
    stage.innerHTML = '';
    const skel = document.createElement('div');
    skel.className = 'image-stage-loading skeleton';
    const overlay = document.createElement('div');
    overlay.className = 'image-loading-overlay';
    overlay.appendChild(spinner(I18N.phases.image));
    skel.appendChild(overlay);
    stage.appendChild(skel);
  }

  function renderStagePlaceholder({ showGenerate = false, showRetry = false }) {
    stageRenderToken += 1;
    stage.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'image-stage-placeholder';

    if (showGenerate) {
      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = 'btn btn-gold';
      genBtn.textContent = I18N.game.generateImageBtn;
      genBtn.addEventListener('click', () => triggerSingleRegen());
      box.appendChild(genBtn);
    } else {
      const msg = document.createElement('span');
      msg.className = 'muted';
      msg.textContent = I18N.game.imageUnavailable;
      box.appendChild(msg);
      if (showRetry) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn btn-sm btn-primary';
        retryBtn.textContent = I18N.common.retry;
        retryBtn.addEventListener('click', () => triggerSingleRegen());
        box.appendChild(retryBtn);
      }
    }

    stage.appendChild(box);
  }

  function renderStageImage(imageId, state) {
    const token = ++stageRenderToken;
    if (!imageId) {
      renderStagePlaceholder({ showRetry: Boolean(getLastTurn(state)?.imagePrompt) });
      return;
    }

    stage.innerHTML = '';
    const skel = document.createElement('div');
    skel.className = 'image-stage-loading skeleton';
    stage.appendChild(skel);

    images.getUrl(imageId).then((url) => {
      if (destroyed || token !== stageRenderToken) return;
      if (!url) {
        renderStagePlaceholder({ showRetry: Boolean(getLastTurn(state)?.imagePrompt) });
        return;
      }
      stage.innerHTML = '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'image-stage-btn';
      btn.setAttribute('aria-label', 'Apri immagine a schermo intero');

      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Scena del turno';
      img.className = 'image-stage-img';
      btn.appendChild(img);

      btn.addEventListener('click', () => {
        const prefix = state?.title || 'story-engine';
        openImageLightbox(imageId, prefix);
      });

      stage.appendChild(btn);
    }).catch(() => {
      if (destroyed || token !== stageRenderToken) return;
      renderStagePlaceholder({ showRetry: Boolean(getLastTurn(state)?.imagePrompt) });
    });
  }

  function renderStage(state) {
    applyAspectClass();
    if (isLoading) {
      renderStageLoading();
      return;
    }

    const lastTurn = getLastTurn(state);
    if (variantsLoadingTotal > 0 && !lastTurn?.selectedImageId) {
      renderStageLoading();
      return;
    }

    if (lastTurn?.selectedImageId) {
      renderStageImage(lastTurn.selectedImageId, state);
      return;
    }

    const freq = getSettings().image?.frequency || CONFIG.image.frequency;
    if (lastTurn?.imagePrompt && freq === 'onDemand') {
      renderStagePlaceholder({ showGenerate: true });
      return;
    }

    if (lastTurn?.imagePrompt) {
      renderStagePlaceholder({ showRetry: true });
      return;
    }

    renderStagePlaceholder({ showGenerate: false, showRetry: false });
  }

  function renderVariantsStrip(state) {
    const token = ++stripRenderToken;
    const lastTurn = getLastTurn(state);

    if (variantsLoadingTotal > 0) {
      variantsStrip.hidden = false;
      variantsStrip.innerHTML = '';
      for (let i = 0; i < variantsLoadingTotal; i += 1) {
        const receivedId = variantProgressIds[i] || null;
        if (receivedId) {
          const thumbBtn = createThumbButton(receivedId, i, lastTurn?.selectedImageId === receivedId, state, token);
          variantsStrip.appendChild(thumbBtn);
        } else {
          const slot = document.createElement('div');
          slot.className = 'variant-thumb variant-thumb-loading skeleton';
          slot.setAttribute('aria-label', `Generazione variante ${i + 1}`);
          slot.appendChild(spinner());
          variantsStrip.appendChild(slot);
        }
      }
      return;
    }

    const ids = lastTurn?.imageIds || [];
    if (ids.length <= 1) {
      variantsStrip.hidden = true;
      variantsStrip.innerHTML = '';
      return;
    }

    variantsStrip.hidden = false;
    variantsStrip.innerHTML = '';
    ids.forEach((id, idx) => {
      const btn = createThumbButton(id, idx, id === lastTurn.selectedImageId, state, token);
      variantsStrip.appendChild(btn);
    });
  }

  function createThumbButton(imageId, idx, isActive, state, token) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `variant-thumb${isActive ? ' active' : ''}`;
    btn.setAttribute('aria-label', `Variante ${idx + 1}`);
    btn.setAttribute('aria-pressed', String(isActive));

    const skel = document.createElement('span');
    skel.className = 'variant-thumb-placeholder skeleton';
    btn.appendChild(skel);

    images.getUrl(imageId).then((url) => {
      if (destroyed || token !== stripRenderToken) return;
      if (!url) return;
      btn.innerHTML = '';
      const img = document.createElement('img');
      img.src = url;
      img.alt = `Variante ${idx + 1}`;
      btn.appendChild(img);
    }).catch(() => {});

    btn.addEventListener('click', async () => {
      const live = latestState();
      const lastTurn = getLastTurn(live);
      if (!lastTurn) return;
      try {
        const updated = await selectImage(storyId, lastTurn.index, imageId);
        if (destroyed) return;
        const nextState = updated || {
          ...live,
          turns: live.turns.map((t) => (t.index === lastTurn.index ? { ...t, selectedImageId: imageId } : t)),
        };
        render(nextState);
      } catch {
        toast(I18N.errors.unknown, { type: 'error' });
      }
    });

    return btn;
  }

  async function refreshFromStorage() {
    const fresh = await stories.get(storyId);
    if (!destroyed && fresh) {
      render(fresh);
    }
  }

  async function triggerSingleRegen({ seed, promptOverride } = {}) {
    const state = latestState();
    const lastTurn = getLastTurn(state);
    if (!lastTurn) return;

    setLoading(true);
    try {
      if (onRequestImage) {
        await onRequestImage({
          mode: 'single',
          turnIndex: lastTurn.index,
          seed,
          promptOverride,
        });
        if (!destroyed) render(latestState());
        return;
      }

      await generateImageForTurn(storyId, lastTurn.index, {
        seed,
        variants: 1,
        promptOverride,
      });
      await refreshFromStorage();
    } catch (err) {
      const msg = I18N.errors[err?.kind] || err?.message || I18N.errors.unknown;
      toast(msg, { type: 'error' });
    } finally {
      if (!destroyed) setLoading(false);
    }
  }

  async function triggerVariants() {
    const state = latestState();
    const lastTurn = getLastTurn(state);
    if (!lastTurn?.imagePrompt) return;

    const count = Math.max(1, Math.min(4, Number(getSettings().image?.variants ?? CONFIG.image.variants ?? 3)));
    showVariantsLoading(count);

    const handleVariant = (arg, idxArg) => {
      if (destroyed) return;
      const imageId = typeof arg === 'string' ? arg : arg?.imageId;
      if (!imageId) return;
      const idx = typeof idxArg === 'number'
        ? idxArg
        : (typeof arg?.index === 'number' ? arg.index : variantProgressIds.findIndex((x) => !x));
      if (idx >= 0 && idx < variantsLoadingTotal) {
        variantProgressIds[idx] = imageId;
      } else {
        variantProgressIds.push(imageId);
      }
      renderVariantsStrip(latestState());
      if (idx === 0 && !getLastTurn(latestState())?.selectedImageId) {
        renderStageImage(imageId, latestState());
      }
    };

    try {
      if (onRequestImage) {
        await onRequestImage({
          mode: 'variants',
          turnIndex: lastTurn.index,
          variants: count,
          onVariant: handleVariant,
        });
        return;
      }

      await generateImageForTurn(storyId, lastTurn.index, {
        variants: count,
        onVariant: handleVariant,
      });
      await refreshFromStorage();
    } catch (err) {
      const msg = I18N.errors[err?.kind] || err?.message || I18N.errors.unknown;
      toast(msg, { type: 'error' });
    } finally {
      if (!destroyed) {
        variantsLoadingTotal = 0;
        variantProgressIds = [];
        render(latestState());
      }
    }
  }

  function openPromptModal() {
    const state = latestState();
    const lastTurn = getLastTurn(state);
    if (!lastTurn) return;

    const currentStyle = state?.selectedStyle || CONFIG.defaultStyle;
    const defaultSeed = (Number(state?.imageSeed) || 1) + (Number(lastTurn.index) || 0);

    const wrap = document.createElement('div');
    wrap.className = 'prompt-modal-form';

    const promptField = document.createElement('label');
    promptField.className = 'field';
    const promptLabel = document.createElement('span');
    promptLabel.className = 'field-label';
    promptLabel.textContent = I18N.game.promptLabel;
    const promptTextarea = document.createElement('textarea');
    promptTextarea.rows = 4;
    promptTextarea.value = lastTurn.imagePrompt || '';
    promptTextarea.setAttribute('aria-label', I18N.game.promptLabel);
    promptField.append(promptLabel, promptTextarea);

    const previewField = document.createElement('div');
    previewField.className = 'field';
    const previewLabel = document.createElement('span');
    previewLabel.className = 'field-label';
    previewLabel.textContent = I18N.game.promptPreviewLabel;
    const previewBox = document.createElement('div');
    previewBox.className = 'prompt-preview-box';
    previewBox.setAttribute('aria-readonly', 'true');
    const updatePreview = () => {
      const full = buildStylePrompt(promptTextarea.value, currentStyle, getSettings());
      previewBox.textContent = full || '—';
    };
    updatePreview();
    previewField.append(previewLabel, previewBox);

    const seedField = document.createElement('div');
    seedField.className = 'field';
    const seedLabel = document.createElement('label');
    seedLabel.className = 'field-label';
    seedLabel.textContent = I18N.game.seedLabel;
    const seedRow = document.createElement('div');
    seedRow.className = 'prompt-seed-row';

    const seedInput = document.createElement('input');
    seedInput.type = 'number';
    seedInput.inputMode = 'numeric';
    seedInput.value = String(defaultSeed);
    seedInput.setAttribute('aria-label', I18N.game.seedLabel);
    seedLabel.htmlFor = 'se-prompt-seed-input';
    seedInput.id = 'se-prompt-seed-input';

    const randSeedBtn = document.createElement('button');
    randSeedBtn.type = 'button';
    randSeedBtn.className = 'btn prompt-seed-btn';
    randSeedBtn.textContent = '🎲';
    randSeedBtn.setAttribute('aria-label', 'Seed casuale');
    randSeedBtn.addEventListener('click', () => {
      seedInput.value = String(Math.floor(Math.random() * 999_999_999) + 1);
    });

    seedRow.append(seedInput, randSeedBtn);
    seedField.append(seedLabel, seedRow);

    promptTextarea.addEventListener('input', updatePreview);
    wrap.append(promptField, previewField, seedField);

    activeModal = modal({
      title: I18N.game.promptModalTitle,
      content: wrap,
      actions: [
        { label: I18N.common.cancel, className: 'btn' },
        {
          label: I18N.game.saveAndRegen,
          className: 'btn btn-gold',
          onClick: async (close) => {
            const editedPrompt = promptTextarea.value.trim();
            const parsedSeed = parseInt(seedInput.value, 10);
            const chosenSeed = Number.isFinite(parsedSeed) ? parsedSeed : defaultSeed;
            close();
            try {
              const updated = await editTurn(storyId, lastTurn.index, { imagePrompt: editedPrompt });
              if (updated && currentState) {
                currentState = updated;
              } else if (currentState?.turns) {
                currentState = {
                  ...currentState,
                  currentImagePrompt: editedPrompt,
                  turns: currentState.turns.map((t) =>
                    t.index === lastTurn.index ? { ...t, imagePrompt: editedPrompt, edited: true } : t
                  ),
                };
              }
              await triggerSingleRegen({ seed: chosenSeed, promptOverride: editedPrompt });
            } catch (err) {
              const msg = I18N.errors[err?.kind] || err?.message || I18N.errors.unknown;
              toast(msg, { type: 'error' });
            }
          },
        },
      ],
      onClose: () => {
        activeModal = null;
      },
    });
  }

  // Event wiring
  const onToggleClick = () => {
    collapsed = !collapsed;
    writeCollapsedPref(collapsed);
    applyCollapseState();
  };

  const onStyleSelectChange = async () => {
    const newStyle = styleSelect.value;
    if (!CONFIG.styles[newStyle]) return;
    if (currentState) {
      currentState = { ...currentState, selectedStyle: newStyle };
    }
    updateHeaderBadge(latestState());
    try {
      await onStyleChange?.(newStyle);
    } catch {
      // Caller handles errors if any
    }
    toast(I18N.game.styleChangedToast, {
      action: {
        label: I18N.game.regenAction,
        onClick: () => triggerSingleRegen(),
      },
    });
  };

  const onVariantsClick = () => triggerVariants();
  const onPromptClick = () => openPromptModal();
  const onSaveClick = () => {
    const state = latestState();
    const lastTurn = getLastTurn(state);
    saveImageRecord(lastTurn?.selectedImageId, state?.title || 'story-engine');
  };

  toggleBtn.addEventListener('click', onToggleClick);
  styleSelect.addEventListener('change', onStyleSelectChange);
  variantsBtn.addEventListener('click', onVariantsClick);
  promptBtn.addEventListener('click', onPromptClick);
  saveBtn.addEventListener('click', onSaveClick);

  function render(state) {
    if (destroyed) return;
    if (state) currentState = state;
    const effective = latestState();
    applyCollapseState();
    updateHeaderBadge(effective);
    updateControls(effective);
    renderStage(effective);
    renderVariantsStrip(effective);
  }

  function setLoading(bool) {
    if (destroyed) return;
    isLoading = Boolean(bool);
    if (!isLoading) {
      variantsLoadingTotal = 0;
      variantProgressIds = [];
    }
    const effective = latestState();
    updateControls(effective);
    renderStage(effective);
    renderVariantsStrip(effective);
  }

  function showVariantsLoading(n) {
    if (destroyed) return;
    const count = Math.max(0, Number(n) || 0);
    isLoading = false;
    variantsLoadingTotal = count;
    variantProgressIds = new Array(count).fill(null);
    const effective = latestState();
    updateControls(effective);
    renderStage(effective);
    renderVariantsStrip(effective);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stageRenderToken += 1;
    stripRenderToken += 1;
    activeModal?.close?.();
    activeModal = null;
    toggleBtn.removeEventListener('click', onToggleClick);
    styleSelect.removeEventListener('change', onStyleSelectChange);
    variantsBtn.removeEventListener('click', onVariantsClick);
    promptBtn.removeEventListener('click', onPromptClick);
    saveBtn.removeEventListener('click', onSaveClick);
    panel.remove();
  }

  applyCollapseState();
  if (currentState) {
    render(currentState);
  }

  return {
    render,
    setLoading,
    showVariantsLoading,
    destroy,
  };
}
