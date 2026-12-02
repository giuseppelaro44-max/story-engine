/**
 * Characters library CRUD screen (list view and create/edit view).
 */
import { navigate } from '../app.js';
import { I18N } from '../i18n.js';
import { characters } from '../storage.js';
import { createCharacter } from '../state.js';
import { toast, emptyState, confirmDialog } from './components.js';

function createHeader({ title, onBack, rightAction = null }) {
  const header = document.createElement('header');
  header.className = 'app-header';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'icon-btn';
  backBtn.setAttribute('aria-label', I18N.common.back);
  backBtn.textContent = '←';
  backBtn.addEventListener('click', onBack);

  const titleEl = document.createElement('h1');
  titleEl.className = 'app-header-title';
  titleEl.textContent = title;

  header.append(backBtn, titleEl);

  if (rightAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn';
    btn.setAttribute('aria-label', rightAction.ariaLabel);
    btn.textContent = rightAction.icon;
    btn.addEventListener('click', rightAction.onClick);
    header.appendChild(btn);
  }

  return header;
}

/**
 * Mounts either the character list (`id === undefined`) or create/edit form (`id === null` or string).
 * @param {HTMLElement} container
 * @param {{id?:string|null}} [params]
 * @returns {Promise<() => void>}
 */
export async function mountCharacters(container, { id } = {}) {
  let unmounted = false;
  const screen = document.createElement('div');
  screen.className = 'screen';
  container.appendChild(screen);

  if (id === undefined) {
    await renderListView();
  } else {
    await renderFormView(id);
  }

  async function renderListView() {
    screen.innerHTML = '';
    const header = createHeader({
      title: I18N.characters.title,
      onBack: () => navigate('#/'),
      rightAction: {
        icon: '＋',
        ariaLabel: I18N.characters.newBtn,
        onClick: () => navigate('#/characters/new'),
      },
    });

    const body = document.createElement('main');
    body.className = 'screen-body';
    screen.append(header, body);

    const list = await characters.list();
    if (unmounted) return;

    if (!list.length) {
      body.appendChild(emptyState({
        icon: '👥',
        title: I18N.characters.emptyTitle,
        text: I18N.characters.emptyText,
        actionLabel: I18N.characters.newBtn,
        onAction: () => navigate('#/characters/new'),
      }));
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'char-list';

    for (const char of list) {
      const card = document.createElement('article');
      card.className = 'card char-card';

      const nameEl = document.createElement('h2');
      nameEl.className = 'char-card-name';
      nameEl.textContent = char.name;

      const descEl = document.createElement('p');
      descEl.className = 'char-card-desc';
      descEl.textContent = char.description;

      const actions = document.createElement('div');
      actions.className = 'char-card-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-sm';
      editBtn.textContent = `✏️ ${I18N.common.edit}`;
      editBtn.addEventListener('click', () => navigate(`#/characters/${char.id}`));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm btn-danger';
      delBtn.textContent = `🗑 ${I18N.common.delete}`;
      delBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: I18N.characters.deleteConfirmTitle,
          message: I18N.characters.deleteConfirmMsg(char.name),
          confirmText: I18N.common.delete,
          danger: true,
        });
        if (!ok || unmounted) return;
        await characters.remove(char.id);
        toast('Personaggio eliminato.', { type: 'ok' });
        if (!unmounted) await renderListView();
      });

      actions.append(editBtn, delBtn);
      card.append(nameEl, descEl, actions);
      wrap.appendChild(card);
    }

    body.appendChild(wrap);
  }

  async function renderFormView(charId) {
    let existing = null;
    if (typeof charId === 'string') {
      existing = await characters.get(charId);
      if (unmounted) return;
      if (!existing) {
        toast('Personaggio non trovato.', { type: 'warn' });
        navigate('#/characters');
        return;
      }
    }

    const initialName = existing?.name || '';
    const initialDesc = existing?.description || '';

    screen.innerHTML = '';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 60;
    nameInput.required = true;
    nameInput.placeholder = I18N.characters.namePlaceholder;
    nameInput.value = initialName;

    const descTextarea = document.createElement('textarea');
    descTextarea.className = 'char-textarea';
    descTextarea.required = true;
    descTextarea.placeholder = I18N.characters.descPlaceholder;
    descTextarea.value = initialDesc;

    const isDirty = () => (
      nameInput.value.trim() !== initialName.trim() ||
      descTextarea.value.trim() !== initialDesc.trim()
    );

    const header = createHeader({
      title: existing ? I18N.characters.editTitle : I18N.characters.newTitle,
      onBack: async () => {
        if (isDirty()) {
          const discard = await confirmDialog({
            title: I18N.characters.unsavedTitle,
            message: I18N.characters.unsavedMsg,
            confirmText: 'Esci',
            cancelText: I18N.common.cancel,
            danger: true,
          });
          if (!discard) return;
        }
        navigate('#/characters');
      },
    });

    const body = document.createElement('main');
    body.className = 'screen-body';

    const form = document.createElement('form');
    form.className = 'char-form';
    form.noValidate = true;

    const nameField = document.createElement('label');
    nameField.className = 'field';
    const nameLabel = document.createElement('span');
    nameLabel.className = 'field-label';
    nameLabel.textContent = I18N.characters.nameLabel;
    nameField.append(nameLabel, nameInput);

    const descField = document.createElement('div');
    descField.className = 'field';

    const descHeader = document.createElement('div');
    descHeader.className = 'field-row';

    const descLabel = document.createElement('label');
    descLabel.className = 'field-label';
    descLabel.textContent = I18N.characters.descLabel;
    const descId = 'char-desc-input';
    descTextarea.id = descId;
    descLabel.setAttribute('for', descId);

    const charCount = document.createElement('span');
    charCount.className = 'muted char-count';

    descHeader.append(descLabel, charCount);

    const pasteRow = document.createElement('div');
    pasteRow.className = 'char-paste-row';

    const pasteBtn = document.createElement('button');
    pasteBtn.type = 'button';
    pasteBtn.className = 'btn btn-sm';
    pasteBtn.textContent = `📋 ${I18N.characters.pasteBtn}`;

    pasteRow.appendChild(pasteBtn);
    descField.append(descHeader, descTextarea, pasteRow);

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'btn btn-gold btn-block';
    saveBtn.textContent = I18N.common.save;

    form.append(nameField, descField, saveBtn);
    body.appendChild(form);
    screen.append(header, body);

    const syncTextarea = () => {
      charCount.textContent = `${descTextarea.value.length} caratteri`;
      descTextarea.style.height = 'auto';
      descTextarea.style.height = `${Math.max(140, descTextarea.scrollHeight)}px`;
    };

    descTextarea.addEventListener('input', syncTextarea);
    requestAnimationFrame(() => {
      if (!unmounted) syncTextarea();
    });

    pasteBtn.addEventListener('click', async () => {
      if (!navigator.clipboard?.readText) {
        toast(I18N.characters.pasteManualHint, { type: 'info', duration: 5000 });
        descTextarea.focus();
        return;
      }
      try {
        const text = await navigator.clipboard.readText();
        if (unmounted) return;
        if (!text || !text.trim()) {
          toast('Gli appunti sono vuoti.', { type: 'info' });
          return;
        }
        const current = descTextarea.value;
        descTextarea.value = current.trim() ? `${current.trimEnd()}\n${text.trim()}` : text.trim();
        syncTextarea();
        descTextarea.focus();
      } catch {
        toast(I18N.characters.pasteManualHint, { type: 'info', duration: 5000 });
        descTextarea.focus();
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cleanName = nameInput.value.trim();
      const cleanDesc = descTextarea.value.trim();

      if (!cleanName) {
        toast(I18N.characters.nameRequired, { type: 'warn' });
        nameInput.focus();
        return;
      }
      if (!cleanDesc) {
        toast(I18N.characters.descRequired, { type: 'warn' });
        descTextarea.focus();
        return;
      }

      saveBtn.disabled = true;
      try {
        const record = existing
          ? { ...existing, name: cleanName, description: cleanDesc, updatedAt: Date.now() }
          : createCharacter({ name: cleanName, description: cleanDesc });
        await characters.put(record);
        if (unmounted) return;
        toast(I18N.characters.savedToast, { type: 'ok' });
        navigate('#/characters');
      } catch (err) {
        toast(err?.message || I18N.errors.unknown, { type: 'error' });
      } finally {
        if (!unmounted && saveBtn.isConnected) saveBtn.disabled = false;
      }
    });
  }

  return () => {
    unmounted = true;
  };
}
