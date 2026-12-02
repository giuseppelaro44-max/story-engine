/**
 * Turn list & card renderer with lazy thumbnails, lightbox preview,
 * per-turn bottom sheet menu, and inline Regenerate/Undo controls on the last turn.
 */
import { I18N } from '../i18n.js';
import { shareFile } from '../platform.js';
import { images } from '../storage.js';
import { formatDateStamp, formatNarrativeHtml } from '../utils.js';
import { sheet, toast } from './components.js';

async function openImageLightbox(imageId, turnIndex) {
  const url = await images.getUrl(imageId);
  if (!url) {
    toast(I18N.game.imageUnavailable, { type: 'warn' });
    return;
  }

  const root = document.getElementById('overlay-root') || document.body;
  const backdrop = document.createElement('div');
  backdrop.className = 'overlay-backdrop lightbox-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `Immagine turno ${Number(turnIndex) + 1}`);

  const topBar = document.createElement('div');
  topBar.className = 'lightbox-topbar';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-sm btn-gold';
  saveBtn.textContent = `⬇ ${I18N.game.saveImageBtn}`;
  saveBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      const rec = await images.get(imageId);
      if (!rec?.blob) throw new Error('Missing image');
      const ext = (rec.blob.type || '').includes('svg') ? 'svg' : 'png';
      await shareFile(rec.blob, `story-turn-${Number(turnIndex) + 1}-${formatDateStamp()}.${ext}`, rec.blob.type);
    } catch {
      toast(I18N.game.saveError, { type: 'error' });
    }
  });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn lightbox-close';
  closeBtn.setAttribute('aria-label', I18N.common.close);
  closeBtn.textContent = '✕';

  topBar.append(saveBtn, closeBtn);

  const imgWrap = document.createElement('div');
  imgWrap.className = 'lightbox-img-wrap';

  const img = document.createElement('img');
  img.className = 'lightbox-img';
  img.src = url;
  img.alt = `Illustrazione turno ${Number(turnIndex) + 1}`;
  imgWrap.appendChild(img);

  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  };

  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target === imgWrap) {
      close();
    }
  });
  document.addEventListener('keydown', onKey);

  backdrop.append(topBar, imgWrap);
  root.appendChild(backdrop);
}

function loadThumbInto(thumbBtn, imageId, turnIndex) {
  if (!imageId || thumbBtn.dataset.loaded === '1') return;
  thumbBtn.dataset.loaded = '1';
  images.getUrl(imageId).then((url) => {
    if (!url || !thumbBtn.isConnected) return;
    thumbBtn.innerHTML = '';
    const img = document.createElement('img');
    img.src = url;
    img.alt = `Illustrazione turno ${Number(turnIndex) + 1}`;
    img.loading = 'lazy';
    thumbBtn.appendChild(img);
    thumbBtn.classList.remove('skeleton');
  }).catch(() => {
    thumbBtn.classList.remove('skeleton');
  });
}

/**
 * Builds a single Turn DOM element.
 */
export function createTurnElement(turn, {
  isLast = false,
  disabled = false,
  onEdit,
  onRewind,
  onBranch,
  onGenerateImage,
  onRegenerate,
  onUndo,
} = {}) {
  const article = document.createElement('article');
  article.className = 'turn-card';
  article.dataset.turnIndex = String(turn.index);

  // Player action header
  const actionEl = document.createElement('div');
  if (!turn.userInput || turn.userInput === '[BEGIN]') {
    actionEl.className = 'turn-action turn-action-begin';
    actionEl.textContent = 'Inizio storia';
  } else {
    actionEl.className = 'turn-action';
    actionEl.textContent = `${I18N.game.youPrefix} ${turn.userInput}`;
  }
  article.appendChild(actionEl);

  // Optional storyteller director note
  if (turn.storytellerNote) {
    const noteEl = document.createElement('div');
    noteEl.className = 'turn-note';
    noteEl.textContent = `${I18N.game.directorPrefix} ${turn.storytellerNote}`;
    article.appendChild(noteEl);
  }

  // Narrative prose (safe HTML escaped via formatNarrativeHtml)
  const narrativeEl = document.createElement('div');
  narrativeEl.className = 'turn-narrative';
  narrativeEl.innerHTML = formatNarrativeHtml(turn.narrative || '');
  article.appendChild(narrativeEl);

  if (turn.edited) {
    const editedBadge = document.createElement('div');
    editedBadge.className = 'turn-edited-badge';
    editedBadge.textContent = '(modificato)';
    article.appendChild(editedBadge);
  }

  // Lazy-loaded clickable thumbnail for past turns with a selected image
  if (!isLast && turn.selectedImageId) {
    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'turn-thumb-wrap';

    const thumbBtn = document.createElement('button');
    thumbBtn.type = 'button';
    thumbBtn.className = 'turn-thumb skeleton';
    thumbBtn.dataset.imageId = turn.selectedImageId;
    thumbBtn.dataset.turnIndex = String(turn.index);
    thumbBtn.setAttribute('aria-label', `Apri immagine turno ${Number(turn.index) + 1}`);
    thumbBtn.addEventListener('click', () => {
      openImageLightbox(turn.selectedImageId, turn.index);
    });

    thumbWrap.appendChild(thumbBtn);
    article.appendChild(thumbWrap);
  }

  // Footer controls: inline Regenerate/Undo on last turn + ··· sheet button on every turn
  const footer = document.createElement('div');
  footer.className = 'turn-footer';

  const leftActions = document.createElement('div');
  leftActions.className = 'turn-last-actions';

  if (isLast) {
    const regenBtn = document.createElement('button');
    regenBtn.type = 'button';
    regenBtn.className = 'btn btn-sm turn-action-btn';
    regenBtn.textContent = I18N.game.regenerate;
    regenBtn.disabled = disabled;
    regenBtn.addEventListener('click', () => onRegenerate?.(turn));

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'btn btn-sm turn-action-btn';
    undoBtn.textContent = I18N.game.undo;
    undoBtn.disabled = disabled;
    undoBtn.addEventListener('click', () => onUndo?.(turn));

    leftActions.append(regenBtn, undoBtn);
  }

  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'icon-btn turn-menu-btn';
  menuBtn.setAttribute('aria-label', I18N.game.turnMenuAria);
  menuBtn.textContent = '···';
  menuBtn.disabled = disabled;
  menuBtn.addEventListener('click', () => {
    const items = [
      {
        label: I18N.game.turnEdit,
        onClick: () => onEdit?.(turn),
      },
    ];
    if (!isLast) {
      items.push({
        label: I18N.game.turnRewind,
        danger: true,
        onClick: () => onRewind?.(turn),
      });
    }
    items.push({
      label: I18N.game.turnBranch,
      onClick: () => onBranch?.(turn),
    });
    if (!turn.selectedImageId || turn.imagePrompt) {
      items.push({
        label: I18N.game.turnGenImage,
        onClick: () => onGenerateImage?.(turn),
      });
    }
    sheet({
      title: `Turno ${Number(turn.index) + 1}`,
      items,
    });
  });

  footer.append(leftActions, menuBtn);
  article.appendChild(footer);

  return article;
}

/**
 * Renders all turns into `container` and sets up lazy thumbnail loading via IntersectionObserver.
 * @param {HTMLElement} container
 * @param {Array} turns
 * @param {object} handlers
 */
export function renderTurnList(container, turns = [], handlers = {}) {
  let observer = null;

  function render(nextTurns = [], { disabled = false } = {}) {
    if (observer) {
      observer.disconnect();
      observer = null;
    }

    container.innerHTML = '';
    const list = Array.isArray(nextTurns) ? nextTurns : [];
    const lastIdx = list.length - 1;

    for (let i = 0; i < list.length; i += 1) {
      const el = createTurnElement(list[i], {
        ...handlers,
        isLast: i === lastIdx,
        disabled,
      });
      container.appendChild(el);
    }

    const thumbs = container.querySelectorAll('.turn-thumb[data-image-id]');
    if (!thumbs.length) return;

    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const btn = entry.target;
          observer?.unobserve(btn);
          loadThumbInto(btn, btn.dataset.imageId, btn.dataset.turnIndex);
        }
      }, { rootMargin: '200px 0px' });

      thumbs.forEach((btn) => observer.observe(btn));
    } else {
      thumbs.forEach((btn) => loadThumbInto(btn, btn.dataset.imageId, btn.dataset.turnIndex));
    }
  }

  function getTurnElement(turnIndex) {
    return container.querySelector(`.turn-card[data-turn-index="${turnIndex}"]`);
  }

  function setDisabled(disabled) {
    container.querySelectorAll('.turn-action-btn, .turn-menu-btn').forEach((btn) => {
      btn.disabled = Boolean(disabled);
    });
  }

  function disconnect() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  render(turns, { disabled: Boolean(handlers.disabled) });
  return { render, getTurnElement, setDisabled, disconnect };
}
