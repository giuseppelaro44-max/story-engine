/**
 * Home screen: banners, primary actions, and saved stories list.
 */
import { navigate } from '../app.js';
import { I18N } from '../i18n.js';
import { getApiKey, getSettings } from '../settings.js';
import { stories, images } from '../storage.js';
import { isIOS, isStandalone } from '../platform.js';
import {
  exportAll,
  exportStory,
  exportStoryHtml,
  saveOrShare,
  shouldRemindBackup,
  snoozeBackupReminder,
  markBackupDone,
} from '../backup.js';
import {
  escapeHtml,
  formatRelativeDate,
  formatDateStamp,
  cloneData,
  uuid,
} from '../utils.js';
import { toast, emptyState, modal, confirmDialog, sheet } from './components.js';

const IOS_TIP_KEY = 'se.iosTipDismissed';

async function checkMockMode() {
  try {
    const reg = await import('../providers/registry.js');
    if (typeof reg.isMockMode === 'function') return Boolean(reg.isMockMode());
  } catch {
    // fallback if registry is unavailable
  }
  return new URLSearchParams(location.search).get('mock') === '1';
}

function safeFilename(title, ext) {
  const base = String(title || 'storia')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'storia';
  return `${base}-${formatDateStamp()}.${ext}`;
}

function openIosGuideModal() {
  const html = I18N.iosGuide.body.map((p) => `<p style="margin:0">${p}</p>`).join('');
  modal({
    title: I18N.iosGuide.title,
    content: html,
    actions: [{ label: I18N.common.close, className: 'btn btn-gold' }],
  });
}

function createBanner({ type = 'info', text, title = '', actions = [] }) {
  const el = document.createElement('div');
  el.className = `banner banner-${type}`;
  if (title) {
    const strong = document.createElement('strong');
    strong.textContent = title;
    el.appendChild(strong);
  }
  const p = document.createElement('div');
  p.textContent = text;
  el.appendChild(p);

  if (actions.length) {
    const actRow = document.createElement('div');
    actRow.className = 'banner-actions';
    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act.className || 'btn btn-sm';
      btn.textContent = act.label;
      btn.addEventListener('click', () => act.onClick(el, btn));
      actRow.appendChild(btn);
    }
    el.appendChild(actRow);
  }
  return el;
}

/**
 * Mounts the Home screen inside `container`.
 * @param {HTMLElement} container
 * @returns {Promise<() => void>}
 */
export async function mountHome(container) {
  let unmounted = false;
  let observer = null;

  const screen = document.createElement('div');
  screen.className = 'screen';

  const header = document.createElement('header');
  header.className = 'app-header';
  header.innerHTML = `<h1 class="app-header-title typewriter-title">${escapeHtml(I18N.appTitle)}</h1>`;

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'icon-btn';
  settingsBtn.setAttribute('aria-label', I18N.home.settingsAria);
  settingsBtn.textContent = '⚙️';
  settingsBtn.addEventListener('click', () => navigate('#/settings'));
  header.appendChild(settingsBtn);

  const body = document.createElement('main');
  body.className = 'screen-body';

  const bannersEl = document.createElement('div');
  bannersEl.className = 'home-banners';

  const actionsEl = document.createElement('div');
  actionsEl.className = 'home-actions';

  const newStoryBtn = document.createElement('button');
  newStoryBtn.type = 'button';
  newStoryBtn.className = 'btn btn-gold btn-block';
  newStoryBtn.textContent = `+ ${I18N.home.newStory}`;
  newStoryBtn.addEventListener('click', () => navigate('#/new'));

  const charsBtn = document.createElement('button');
  charsBtn.type = 'button';
  charsBtn.className = 'btn btn-block';
  charsBtn.textContent = `👥 ${I18N.home.manageCharacters}`;
  charsBtn.addEventListener('click', () => navigate('#/characters'));

  actionsEl.append(newStoryBtn, charsBtn);

  const listHeading = document.createElement('h2');
  listHeading.className = 'section-heading';
  listHeading.textContent = I18N.home.yourStories;

  const listContainer = document.createElement('div');
  listContainer.className = 'home-list-wrap';

  body.append(bannersEl, actionsEl, listHeading, listContainer);
  screen.append(header, body);
  container.appendChild(screen);

  async function renderBanners() {
    bannersEl.innerHTML = '';
    const isMock = await checkMockMode();
    if (unmounted) return;

    const activeTextProvider = getSettings().text?.provider || 'aihorde';
    if (isMock) {
      bannersEl.appendChild(createBanner({
        type: 'info',
        text: I18N.home.mockBanner,
      }));
    } else if (activeTextProvider !== 'aihorde' && !getApiKey('text')) {
      bannersEl.appendChild(createBanner({
        type: 'warn',
        text: I18N.home.noKeyBanner,
        actions: [{
          label: I18N.home.goToSettings,
          className: 'btn btn-sm btn-gold',
          onClick: () => navigate('#/settings'),
        }],
      }));
    }

    const reminder = await shouldRemindBackup();
    if (unmounted) return;
    if (reminder.remind) {
      const msg = reminder.reason === 'days'
        ? I18N.home.backupReminderDays(reminder.value)
        : I18N.home.backupReminderTurns(reminder.value);
      bannersEl.appendChild(createBanner({
        type: 'warn',
        text: msg,
        actions: [
          {
            label: I18N.home.backupNow,
            className: 'btn btn-sm btn-gold',
            onClick: async (bannerEl, btn) => {
              btn.disabled = true;
              try {
                const blob = await exportAll({ includeImages: true });
                const res = await saveOrShare(
                  blob,
                  `story-engine-backup-${formatDateStamp()}.json`,
                  'application/json'
                );
                if (res !== 'cancelled') {
                  await markBackupDone();
                  bannerEl.remove();
                  toast('Backup salvato!', { type: 'ok' });
                }
              } catch (err) {
                toast(err?.message || I18N.errors.unknown, { type: 'error' });
              } finally {
                if (!unmounted && btn.isConnected) btn.disabled = false;
              }
            },
          },
          {
            label: I18N.home.later,
            className: 'btn btn-sm',
            onClick: (bannerEl) => {
              snoozeBackupReminder(24);
              bannerEl.remove();
            },
          },
        ],
      }));
    }

    let tipDismissed = false;
    try {
      tipDismissed = Boolean(localStorage.getItem(IOS_TIP_KEY));
    } catch {
      tipDismissed = false;
    }
    if (isIOS() && !isStandalone() && !tipDismissed) {
      bannersEl.appendChild(createBanner({
        type: 'info',
        title: I18N.home.iphoneTipTitle,
        text: I18N.home.iphoneTipText,
        actions: [
          {
            label: I18N.home.iphoneGuideBtn,
            className: 'btn btn-sm btn-primary',
            onClick: () => openIosGuideModal(),
          },
          {
            label: 'Nascondi',
            className: 'btn btn-sm btn-ghost',
            onClick: (bannerEl) => {
              try {
                localStorage.setItem(IOS_TIP_KEY, '1');
              } catch {
                // ignore
              }
              bannerEl.remove();
            },
          },
        ],
      }));
    }
  }

  function openRenameModal(item) {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 100;
    input.value = item.title || '';
    wrap.appendChild(input);

    const handle = modal({
      title: I18N.home.renamePromptTitle,
      content: wrap,
      actions: [
        { label: I18N.common.cancel, className: 'btn' },
        {
          label: I18N.common.save,
          className: 'btn btn-gold',
          onClick: async (close) => {
            const nextTitle = input.value.trim();
            if (!nextTitle) {
              input.focus();
              return;
            }
            const full = await stories.get(item.storyId);
            if (full) {
              full.title = nextTitle;
              full.updatedAt = Date.now();
              await stories.put(full);
            }
            close();
            if (!unmounted) await renderStories();
          },
        },
      ],
    });
    setTimeout(() => input.focus(), 50);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handle.box.querySelector('.btn-gold')?.click();
      }
    });
  }

  async function duplicateStory(item) {
    const orig = await stories.get(item.storyId);
    if (!orig) return;

    const now = Date.now();
    const copy = cloneData(orig);
    copy.storyId = uuid();
    copy.title = `${orig.title} (copia)`;
    copy.createdAt = now;
    copy.updatedAt = now;

    for (const turn of copy.turns || []) {
      const oldToNew = new Map();
      const nextIds = [];
      for (const oldId of turn.imageIds || []) {
        const imgRec = await images.get(oldId);
        if (!imgRec?.blob) continue;
        const newId = uuid();
        oldToNew.set(oldId, newId);
        await images.put({
          ...imgRec,
          id: newId,
          storyId: copy.storyId,
          createdAt: now,
        });
        nextIds.push(newId);
      }
      turn.imageIds = nextIds;
      turn.selectedImageId = turn.selectedImageId ? (oldToNew.get(turn.selectedImageId) || null) : null;
    }

    await stories.put(copy);
    toast('Storia duplicata.', { type: 'ok' });
    if (!unmounted) await renderStories();
  }

  function openStoryMenu(item) {
    sheet({
      title: item.title,
      items: [
        {
          icon: '✏️',
          label: I18N.home.menuRename,
          onClick: () => openRenameModal(item),
        },
        {
          icon: '📋',
          label: I18N.home.menuDuplicate,
          onClick: async () => {
            try {
              await duplicateStory(item);
            } catch (err) {
              toast(err?.message || I18N.errors.unknown, { type: 'error' });
            }
          },
        },
        {
          icon: '💾',
          label: I18N.home.menuExportJson,
          onClick: async () => {
            try {
              const blob = await exportStory(item.storyId);
              await saveOrShare(blob, safeFilename(item.title, 'json'), 'application/json');
            } catch (err) {
              toast(err?.message || I18N.errors.unknown, { type: 'error' });
            }
          },
        },
        {
          icon: '📄',
          label: I18N.home.menuExportHtml,
          onClick: async () => {
            try {
              const blob = await exportStoryHtml(item.storyId);
              await saveOrShare(blob, safeFilename(item.title, 'html'), 'text/html');
            } catch (err) {
              toast(err?.message || I18N.errors.unknown, { type: 'error' });
            }
          },
        },
        {
          icon: '🗑',
          label: I18N.home.menuDelete,
          danger: true,
          onClick: async () => {
            const ok = await confirmDialog({
              title: I18N.home.deleteConfirmTitle,
              message: I18N.home.deleteConfirmMsg(item.title),
              confirmText: I18N.common.delete,
              danger: true,
            });
            if (!ok) return;
            await stories.remove(item.storyId);
            toast('Storia eliminata.', { type: 'ok' });
            if (!unmounted) await renderStories();
          },
        },
      ],
    });
  }

  async function loadThumb(thumbEl, imageId) {
    if (!imageId || unmounted) return;
    const url = await images.getUrl(imageId);
    if (!url || unmounted || !thumbEl.isConnected) return;
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.loading = 'lazy';
    thumbEl.innerHTML = '';
    thumbEl.appendChild(img);
  }

  async function renderStories() {
    observer?.disconnect();
    observer = null;
    const list = await stories.list();
    if (unmounted) return;

    listContainer.innerHTML = '';
    if (!list.length) {
      listContainer.appendChild(emptyState({
        icon: '📖',
        title: I18N.home.emptyTitle,
        text: I18N.home.emptyText,
        actionLabel: `+ ${I18N.home.newStory}`,
        onAction: () => navigate('#/new'),
      }));
      return;
    }

    const ul = document.createElement('div');
    ul.className = 'story-list';

    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          observer.unobserve(el);
          loadThumb(el, el.dataset.coverId);
        }
      }, { rootMargin: '120px' });
    }

    for (const item of list) {
      const card = document.createElement('div');
      card.className = 'card story-card';

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'story-card-main';
      mainBtn.addEventListener('click', () => navigate(`#/play/${item.storyId}`));

      const thumb = document.createElement('div');
      thumb.className = 'story-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      thumb.textContent = '📖';

      if (item.coverImageId) {
        thumb.dataset.coverId = item.coverImageId;
        if (observer) {
          observer.observe(thumb);
        } else {
          loadThumb(thumb, item.coverImageId);
        }
      }

      const info = document.createElement('div');
      info.className = 'story-card-info';

      const title = document.createElement('div');
      title.className = 'story-card-title';
      title.textContent = item.title || 'Senza titolo';

      const metaLine = document.createElement('div');
      metaLine.className = 'story-card-meta';
      metaLine.textContent = `${I18N.home.turnsCount(item.turnsCount)} · ${formatRelativeDate(item.updatedAt)}`;

      info.append(title, metaLine);

      if (item.parentStoryId) {
        const badge = document.createElement('div');
        badge.className = 'story-branch-badge';
        badge.textContent = I18N.home.branchedFrom(item.parentTitle || 'storia originale');
        info.appendChild(badge);
      }

      mainBtn.append(thumb, info);

      const menuBtn = document.createElement('button');
      menuBtn.type = 'button';
      menuBtn.className = 'icon-btn story-menu-btn';
      menuBtn.setAttribute('aria-label', `Menu per ${item.title || 'storia'}`);
      menuBtn.textContent = '⋮';
      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openStoryMenu(item);
      });

      card.append(mainBtn, menuBtn);
      ul.appendChild(card);
    }

    listContainer.appendChild(ul);
  }

  await Promise.all([renderBanners(), renderStories()]);

  return () => {
    unmounted = true;
    observer?.disconnect();
  };
}
