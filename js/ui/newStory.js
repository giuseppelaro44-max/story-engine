/**
 * New Story setup screen: title, setting, characters, protagonist, and visual style.
 */
import { CONFIG } from '../../config.js';
import { navigate } from '../app.js';
import { I18N } from '../i18n.js';
import { getSettings } from '../settings.js';
import { characters, stories } from '../storage.js';
import { createStory } from '../state.js';
import { toast } from './components.js';

/**
 * Mounts the New Story form screen inside `container`.
 * @param {HTMLElement} container
 * @returns {Promise<() => void>}
 */
export async function mountNewStory(container) {
  let unmounted = false;

  const screen = document.createElement('div');
  screen.className = 'screen';

  const header = document.createElement('header');
  header.className = 'app-header';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'icon-btn';
  backBtn.setAttribute('aria-label', I18N.common.back);
  backBtn.textContent = '←';
  backBtn.addEventListener('click', () => navigate('#/'));

  const titleEl = document.createElement('h1');
  titleEl.className = 'app-header-title';
  titleEl.textContent = I18N.newStory.title;

  header.append(backBtn, titleEl);

  const body = document.createElement('main');
  body.className = 'screen-body';
  screen.append(header, body);
  container.appendChild(screen);

  const charList = await characters.list();
  if (unmounted) return () => {};

  const settings = getSettings();
  let selectedStyle = CONFIG.styles[settings.defaultStyle] ? settings.defaultStyle : CONFIG.defaultStyle;
  const selectedIds = new Set();

  const form = document.createElement('form');
  form.className = 'new-story-form';
  form.noValidate = true;

  // 1. Optional title
  const titleField = document.createElement('label');
  titleField.className = 'field';
  const titleLabel = document.createElement('span');
  titleLabel.className = 'field-label';
  titleLabel.textContent = I18N.newStory.storyTitleLabel;
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.maxLength = 100;
  titleInput.placeholder = I18N.newStory.storyTitlePlaceholder;
  titleField.append(titleLabel, titleInput);

  // 2. Required setting
  const settingField = document.createElement('label');
  settingField.className = 'field';
  const settingLabel = document.createElement('span');
  settingLabel.className = 'field-label';
  settingLabel.textContent = I18N.newStory.settingLabel;
  const settingInput = document.createElement('textarea');
  settingInput.rows = 4;
  settingInput.required = true;
  settingInput.placeholder = I18N.newStory.settingPlaceholder;
  settingField.append(settingLabel, settingInput);

  // 3. Characters multi-select
  const charsField = document.createElement('div');
  charsField.className = 'field';
  const charsLabel = document.createElement('span');
  charsLabel.className = 'field-label';
  charsLabel.textContent = I18N.newStory.charactersLabel;
  charsField.appendChild(charsLabel);

  // 4. Protagonist select (declared before syncProtagonist)
  const protagField = document.createElement('label');
  protagField.className = 'field';
  const protagLabel = document.createElement('span');
  protagLabel.className = 'field-label';
  protagLabel.textContent = I18N.newStory.protagonistLabel;
  const protagSelect = document.createElement('select');
  protagField.append(protagLabel, protagSelect);

  function syncProtagonistOptions() {
    const prevValue = protagSelect.value;
    protagSelect.innerHTML = '';

    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = I18N.newStory.protagonistNone;
    protagSelect.appendChild(noneOpt);

    for (const c of charList) {
      if (!selectedIds.has(c.id)) continue;
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      protagSelect.appendChild(opt);
    }

    if (prevValue && selectedIds.has(prevValue)) {
      protagSelect.value = prevValue;
    } else {
      protagSelect.value = '';
    }
  }

  if (!charList.length) {
    const notice = document.createElement('div');
    notice.className = 'banner banner-info';
    const msg = document.createElement('div');
    msg.textContent = I18N.newStory.noCharactersHint;
    const acts = document.createElement('div');
    acts.className = 'banner-actions';
    const linkBtn = document.createElement('button');
    linkBtn.type = 'button';
    linkBtn.className = 'btn btn-sm btn-gold';
    linkBtn.textContent = I18N.newStory.createCharLink;
    linkBtn.addEventListener('click', () => navigate('#/characters/new'));
    acts.appendChild(linkBtn);
    notice.append(msg, acts);
    charsField.appendChild(notice);
  } else {
    const grid = document.createElement('div');
    grid.className = 'char-select-grid';

    for (const char of charList) {
      const card = document.createElement('label');
      card.className = 'card char-select-card';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'char-select-check';
      cb.value = char.id;

      const textWrap = document.createElement('div');
      textWrap.className = 'char-select-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'char-select-name';
      nameEl.textContent = char.name;

      const descEl = document.createElement('div');
      descEl.className = 'char-select-desc';
      descEl.textContent = char.description;

      textWrap.append(nameEl, descEl);
      card.append(cb, textWrap);

      cb.addEventListener('change', () => {
        if (cb.checked) {
          selectedIds.add(char.id);
        } else {
          selectedIds.delete(char.id);
        }
        card.classList.toggle('selected', cb.checked);
        syncProtagonistOptions();
      });

      grid.appendChild(card);
    }
    charsField.appendChild(grid);
  }

  syncProtagonistOptions();

  // 5. Visual style chips
  const styleField = document.createElement('div');
  styleField.className = 'field';
  const styleLabel = document.createElement('span');
  styleLabel.className = 'field-label';
  styleLabel.textContent = I18N.newStory.styleLabel;

  const chipsWrap = document.createElement('div');
  chipsWrap.className = 'chip-group';

  const chipButtons = [];
  for (const [key, styleObj] of Object.entries(CONFIG.styles)) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `chip${key === selectedStyle ? ' active' : ''}`;
    chip.textContent = styleObj.label;
    chip.setAttribute('aria-pressed', key === selectedStyle ? 'true' : 'false');
    chip.addEventListener('click', () => {
      selectedStyle = key;
      for (const b of chipButtons) {
        const isActive = b === chip;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    });
    chipButtons.push(chip);
    chipsWrap.appendChild(chip);
  }

  styleField.append(styleLabel, chipsWrap);

  // 6. Start button
  const startBtn = document.createElement('button');
  startBtn.type = 'submit';
  startBtn.className = 'btn btn-gold btn-block';
  startBtn.textContent = I18N.newStory.startBtn;

  form.append(titleField, settingField, charsField, protagField, styleField, startBtn);
  body.appendChild(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const setting = settingInput.value.trim();
    if (!setting) {
      toast(I18N.newStory.settingRequired, { type: 'warn' });
      settingInput.focus();
      return;
    }

    const pickedChars = charList.filter((c) => selectedIds.has(c.id));
    if (!pickedChars.length) {
      toast(I18N.newStory.characterRequired, { type: 'warn' });
      return;
    }

    startBtn.disabled = true;
    try {
      const story = createStory({
        title: titleInput.value.trim(),
        setting,
        characters: pickedChars,
        protagonistId: protagSelect.value || null,
        style: selectedStyle,
      });
      await stories.put(story);
      if (unmounted) return;
      navigate(`#/play/${story.storyId}?start=1`);
    } catch (err) {
      toast(err?.message || I18N.errors.unknown, { type: 'error' });
    } finally {
      if (!unmounted && startBtn.isConnected) startBtn.disabled = false;
    }
  });

  return () => {
    unmounted = true;
  };
}
