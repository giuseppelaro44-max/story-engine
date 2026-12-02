import { I18N } from '../i18n.js';
import { addDirective, removeDirective } from '../state.js';
import { stories } from '../storage.js';

const DURATIONS = [
  { value: '', label: I18N.directives.durationPermanent },
  { value: '1', label: I18N.directives.durationTurns(1) },
  { value: '2', label: I18N.directives.durationTurns(2) },
  { value: '3', label: I18N.directives.durationTurns(3) },
  { value: '5', label: I18N.directives.durationTurns(5) },
  { value: '10', label: I18N.directives.durationTurns(10) },
];

function getOverlayRoot() {
  return document.getElementById('overlay-root') || document.body;
}

/**
 * Right-side slide-over drawer for managing active LLM directives.
 * Supports iOS swipe-right-to-close (ignoring left-edge back swipes) and browser history back.
 * @param {{ storyId: string, getState?: () => any, onChange?: (updatedState: any) => void }} opts
 */
export function createDirectivesDrawer({ storyId, getState, onChange } = {}) {
  let destroyed = false;
  let isOpen = false;
  let pushedHistory = false;

  let backdrop = null;
  let panel = null;
  let listEl = null;
  let textareaEl = null;
  let durationSelectEl = null;
  let addBtnEl = null;

  // Swipe tracking state
  let touchStartX = 0;
  let touchStartY = 0;
  let swipeActive = false;
  let currentDx = 0;

  async function resolveLatestState() {
    const local = getState?.();
    if (local && (!storyId || local.storyId === storyId)) {
      return local;
    }
    if (storyId) {
      return stories.get(storyId);
    }
    return local || null;
  }

  function renderList(state) {
    if (!listEl) return;
    listEl.innerHTML = '';

    const directives = state?.activeDirectives || [];
    if (!directives.length) {
      const empty = document.createElement('p');
      empty.className = 'directives-empty muted';
      empty.textContent = I18N.directives.empty;
      listEl.appendChild(empty);
      return;
    }

    for (const d of directives) {
      const item = document.createElement('div');
      item.className = 'directive-item';

      const main = document.createElement('div');
      main.className = 'directive-item-main';

      const textEl = document.createElement('span');
      textEl.className = 'directive-text';
      textEl.textContent = d.text;

      const badge = document.createElement('span');
      const isPerm = d.turnsLeft === null || d.turnsLeft === undefined;
      badge.className = `directive-badge${isPerm ? ' permanent' : ''}`;
      badge.textContent = isPerm ? I18N.directives.permanent : I18N.directives.turnsLeft(d.turnsLeft);

      main.append(textEl, badge);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn directive-delete-btn';
      delBtn.textContent = '🗑';
      delBtn.setAttribute('aria-label', `${I18N.common.delete}: ${d.text}`);
      delBtn.addEventListener('click', async () => {
        const latest = await resolveLatestState();
        if (!latest || destroyed) return;
        const updated = removeDirective(latest, d.id);
        await stories.put(updated);
        if (destroyed) return;
        onChange?.(updated);
        renderList(updated);
      });

      item.append(main, delBtn);
      listEl.appendChild(item);
    }
  }

  async function handleAddSubmit(e) {
    e?.preventDefault();
    if (!textareaEl || !durationSelectEl) return;
    const text = textareaEl.value.trim();
    if (!text) {
      textareaEl.focus();
      return;
    }
    const rawDuration = durationSelectEl.value;
    const turnsLeft = rawDuration === '' ? null : Number(rawDuration);

    addBtnEl.disabled = true;
    try {
      const latest = await resolveLatestState();
      if (!latest || destroyed) return;
      const updated = addDirective(latest, text, turnsLeft);
      await stories.put(updated);
      if (destroyed) return;
      textareaEl.value = '';
      onChange?.(updated);
      renderList(updated);
    } finally {
      if (addBtnEl) addBtnEl.disabled = false;
    }
  }

  function buildDom(initialState) {
    backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop';

    panel = document.createElement('aside');
    panel.className = 'drawer-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'se-drawer-title');

    // Header
    const header = document.createElement('div');
    header.className = 'drawer-header';

    const title = document.createElement('h2');
    title.id = 'se-drawer-title';
    title.className = 'modal-title';
    title.textContent = I18N.directives.title;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', I18N.common.close);
    closeBtn.addEventListener('click', () => close());

    header.append(title, closeBtn);

    // Body
    const body = document.createElement('div');
    body.className = 'drawer-body';

    listEl = document.createElement('div');
    listEl.className = 'directives-list';
    renderList(initialState);

    // Add form
    const form = document.createElement('form');
    form.className = 'directives-form';
    form.addEventListener('submit', handleAddSubmit);

    const textField = document.createElement('div');
    textField.className = 'field';
    textareaEl = document.createElement('textarea');
    textareaEl.rows = 3;
    textareaEl.placeholder = I18N.directives.placeholder;
    textareaEl.setAttribute('aria-label', I18N.directives.title);
    textField.appendChild(textareaEl);

    const durRow = document.createElement('div');
    durRow.className = 'field-row directive-duration-row';
    const durLabel = document.createElement('label');
    durLabel.className = 'field-label';
    durLabel.htmlFor = 'se-directive-duration';
    durLabel.textContent = I18N.directives.durationLabel;

    durationSelectEl = document.createElement('select');
    durationSelectEl.id = 'se-directive-duration';
    for (const optDef of DURATIONS) {
      const opt = document.createElement('option');
      opt.value = optDef.value;
      opt.textContent = optDef.label;
      durationSelectEl.appendChild(opt);
    }
    durRow.append(durLabel, durationSelectEl);

    addBtnEl = document.createElement('button');
    addBtnEl.type = 'submit';
    addBtnEl.className = 'btn btn-gold btn-block';
    addBtnEl.textContent = I18N.directives.addBtn;

    form.append(textField, durRow, addBtnEl);

    // Quick chips
    const quickWrap = document.createElement('div');
    quickWrap.className = 'directives-quick';
    const quickLabel = document.createElement('span');
    quickLabel.className = 'field-label';
    quickLabel.textContent = I18N.directives.quickLabel;

    const chipGroup = document.createElement('div');
    chipGroup.className = 'chip-group';
    for (const chipText of I18N.directives.quickChips) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = chipText;
      chip.addEventListener('click', () => {
        if (!textareaEl) return;
        textareaEl.value = chipText;
        textareaEl.focus();
      });
      chipGroup.appendChild(chip);
    }
    quickWrap.append(quickLabel, chipGroup);

    body.append(listEl, form, quickWrap);
    panel.append(header, body);
    backdrop.appendChild(panel);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    // Swipe-right-to-close gesture (never intercept left-edge back swipes)
    panel.addEventListener('touchstart', onTouchStart, { passive: true });
    panel.addEventListener('touchmove', onTouchMove, { passive: true });
    panel.addEventListener('touchend', onTouchEnd, { passive: true });
    panel.addEventListener('touchcancel', resetSwipe, { passive: true });
  }

  function onTouchStart(e) {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    // Never intercept iOS/Brave left-edge back swipe
    if (t.clientX <= 28) {
      swipeActive = false;
      return;
    }
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    swipeActive = true;
    currentDx = 0;
  }

  function onTouchMove(e) {
    if (!swipeActive || !panel || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    if (dx > 12 && dx > Math.abs(dy) * 1.5) {
      currentDx = dx;
      panel.style.transition = 'none';
      panel.style.transform = `translateX(${Math.round(dx)}px)`;
    } else if (Math.abs(dy) > 20 && currentDx === 0) {
      // Vertical scroll intent: abort swipe tracking
      swipeActive = false;
    }
  }

  function onTouchEnd(e) {
    if (!swipeActive || !panel) return;
    const t = e.changedTouches[0];
    const dx = t ? t.clientX - touchStartX : currentDx;
    const dy = t ? t.clientY - touchStartY : 0;
    swipeActive = false;
    panel.style.transition = '';

    if (dx > 60 && dx > Math.abs(dy) * 1.5) {
      close();
    } else {
      panel.style.transform = '';
      currentDx = 0;
    }
  }

  function resetSwipe() {
    swipeActive = false;
    currentDx = 0;
    if (panel) {
      panel.style.transition = '';
      panel.style.transform = '';
    }
  }

  function onPopState() {
    if (!isOpen) return;
    pushedHistory = false;
    closeInternal({ fromPopstate: true });
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && isOpen) {
      close();
    }
  }

  function cleanupListenersAndDom() {
    window.removeEventListener('popstate', onPopState);
    document.removeEventListener('keydown', onKeyDown);
    if (panel) {
      panel.removeEventListener('touchstart', onTouchStart);
      panel.removeEventListener('touchmove', onTouchMove);
      panel.removeEventListener('touchend', onTouchEnd);
      panel.removeEventListener('touchcancel', resetSwipe);
    }
    backdrop?.remove();
    backdrop = null;
    panel = null;
    listEl = null;
    textareaEl = null;
    durationSelectEl = null;
    addBtnEl = null;
  }

  function closeInternal({ fromPopstate = false } = {}) {
    if (!isOpen) return;
    isOpen = false;
    const shouldGoBack = !fromPopstate && pushedHistory && history.state?.seDrawer === true;
    pushedHistory = false;
    cleanupListenersAndDom();
    if (shouldGoBack) {
      history.back();
    }
  }

  async function open() {
    if (destroyed) return;
    const state = await resolveLatestState();
    if (destroyed) return;

    if (isOpen) {
      renderList(state);
      return;
    }

    isOpen = true;
    buildDom(state);
    getOverlayRoot().appendChild(backdrop);

    // Trigger slide-in transition on next frame
    requestAnimationFrame(() => {
      if (isOpen && backdrop) {
        backdrop.classList.add('is-open');
        panel?.querySelector('.icon-btn')?.focus?.({ preventScroll: true });
      }
    });

    if (!history.state?.seDrawer) {
      history.pushState({ seDrawer: true }, '');
      pushedHistory = true;
    } else {
      pushedHistory = false;
    }

    window.addEventListener('popstate', onPopState);
    document.addEventListener('keydown', onKeyDown);
  }

  function close() {
    closeInternal({ fromPopstate: false });
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    isOpen = false;
    pushedHistory = false;
    cleanupListenersAndDom();
  }

  return {
    open,
    close,
    destroy,
  };
}
