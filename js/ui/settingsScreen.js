/**
 * Settings screen: API key, models, image/narrative/memory options, backup & data, device info, advanced.
 */
import { CONFIG, ASPECT_DIMENSIONS } from '../../config.js';
import { navigate } from '../app.js';
import { I18N } from '../i18n.js';
import {
  getSettings,
  saveSettings,
  getApiKey,
  setApiKey,
  resetSettings,
} from '../settings.js';
import { meta, estimateUsage, clearAllStores } from '../storage.js';
import { getPlatformSummary } from '../platform.js';
import {
  exportAll,
  importBackup,
  saveOrShare,
  markBackupDone,
} from '../backup.js';
import { formatRelativeDate, formatDateShort, formatDateStamp, escapeHtml } from '../utils.js';
import { toast, spinner, modal, confirmDialog } from './components.js';

const RECOMMENDED_TEXT_ORDER = [
  'deepseek/deepseek-v4.1-flash',
  'deepseek/deepseek-v4.1-flash-1017',
  'mistralai/mistral-large-3',
  'x-ai/grok-4.6',
  'minimax/minimax-m3',
  'z-ai/glm-5.3-flash',
  'meta/llama-3.3-70b-instruct',
];

const RECOMMENDED_IMAGE_ORDER = [
  'tongyi-mai/z-image-turbo',
  'black-forest-labs/flux.2-klein-4b',
  'black-forest-labs/flux.1-schnell',
  'black-forest-labs/flux.1.1-pro',
];

const LENGTH_PRESETS = {
  short: [100, 180],
  medium: [150, 300],
  long: [300, 500],
};

function getLengthPresetKey(targetWords) {
  const max = Array.isArray(targetWords) ? Number(targetWords[1]) : 300;
  if (max <= 200) return 'short';
  if (max >= 400) return 'long';
  return 'medium';
}

async function loadRegistry() {
  try {
    return await import('../providers/registry.js');
  } catch {
    return null;
  }
}

function createSection(title) {
  const sec = document.createElement('section');
  sec.className = 'card settings-section';
  const h = document.createElement('h2');
  h.className = 'settings-section-title';
  h.textContent = title;
  sec.appendChild(h);
  return sec;
}

function createSelectField({ label, options, value, onChange }) {
  const field = document.createElement('label');
  field.className = 'field';
  const lbl = document.createElement('span');
  lbl.className = 'field-label';
  lbl.textContent = label;
  const sel = document.createElement('select');
  for (const optDef of options) {
    const opt = document.createElement('option');
    opt.value = String(optDef.value);
    opt.textContent = optDef.label;
    sel.appendChild(opt);
  }
  sel.value = String(value);
  sel.addEventListener('change', () => onChange(sel.value));
  field.append(lbl, sel);
  return field;
}

function openIosGuideModal() {
  const html = I18N.iosGuide.body.map((p) => `<p style="margin:0">${p}</p>`).join('');
  modal({
    title: I18N.iosGuide.title,
    content: html,
    actions: [{ label: I18N.common.close, className: 'btn btn-gold' }],
  });
}

function normalizeModelEntry(m, recommendedOrder) {
  if (typeof m === 'string') {
    const recIndex = recommendedOrder.indexOf(m);
    return {
      id: m,
      label: m,
      paidOnly: false,
      community: false,
      health: 'healthy',
      recommended: recIndex >= 0,
      recIndex,
    };
  }
  const id = m?.id || m?.name || '';
  const desc = m?.title || m?.description || m?.label || '';
  const paidOnly = Boolean(m?.paid_only || m?.paidOnly);
  const community = Boolean(m?.community);
  const health = (m?.health && typeof m.health === 'object')
    ? (m.health.status ?? 'unknown')
    : (m?.health ?? 'unknown');
  const recIndex = recommendedOrder.indexOf(id);
  const isRec = !paidOnly && recIndex >= 0;
  const label = desc && desc !== id ? `${id} — ${desc}` : id;
  return { id, label, paidOnly, community, health, recommended: isRec, recIndex };
}

function populateModelSelect(selectEl, modelsList, currentId, { kind = 'text', showPaid = false } = {}) {
  selectEl.innerHTML = '';
  const recommendedOrder = kind === 'image' ? RECOMMENDED_IMAGE_ORDER : RECOMMENDED_TEXT_ORDER;
  const normalized = (modelsList || [])
    .map((m) => normalizeModelEntry(m, recommendedOrder))
    .filter((m) => m.id)
    .filter((m) => m.id === currentId || (m.health !== 'down' && (showPaid || !m.paidOnly)));

  const recommended = normalized
    .filter((m) => !m.paidOnly && m.recommended)
    .sort((a, b) => a.recIndex - b.recIndex);
  const otherOfficialFree = normalized.filter((m) => !m.paidOnly && !m.recommended && !m.community);
  const otherCommunityFree = normalized.filter((m) => !m.paidOnly && !m.recommended && m.community);
  const paid = showPaid ? normalized.filter((m) => m.paidOnly) : [];

  const addGroup = (groupLabel, items) => {
    if (!items.length) return;
    const og = document.createElement('optgroup');
    og.label = groupLabel;
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      og.appendChild(opt);
    }
    selectEl.appendChild(og);
  };

  addGroup('⭐ Consigliati gratuiti', recommended);
  addGroup('Altri gratuiti (ufficiali)', otherOfficialFree);
  addGroup('Altri gratuiti (community)', otherCommunityFree);
  if (showPaid) addGroup('A pagamento (paid)', paid);

  const hasCurrent = normalized.some((m) => m.id === currentId);
  if (currentId && !hasCurrent) {
    const customOpt = document.createElement('option');
    customOpt.value = currentId;
    customOpt.textContent = `${currentId} (attuale / personalizzato)`;
    selectEl.insertBefore(customOpt, selectEl.firstChild);
  }

  if (currentId) {
    selectEl.value = currentId;
  }
}

/**
 * Mounts the Settings screen inside `container`.
 * @param {HTMLElement} container
 * @returns {Promise<() => void>}
 */
export async function mountSettings(container) {
  let unmounted = false;
  let testAbort = null;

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
  titleEl.textContent = I18N.settings.title;

  header.append(backBtn, titleEl);

  const body = document.createElement('main');
  body.className = 'screen-body settings-body';

  screen.append(header, body);
  container.appendChild(screen);

  const renderAll = async () => {
    if (unmounted) return;
    body.innerHTML = '';
    const settings = getSettings();

    // 1. API Key section
    const keySec = createSection(I18N.settings.keySection);
    const keyField = document.createElement('div');
    keyField.className = 'field';

    const keyRow = document.createElement('div');
    keyRow.className = 'input-with-action';

    const keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;
    keyInput.placeholder = I18N.settings.keyPlaceholder;
    keyInput.value = getApiKey('text');
    keyInput.setAttribute('aria-label', I18N.settings.keySection);

    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'icon-btn';
    eyeBtn.setAttribute('aria-label', 'Mostra o nascondi API key');
    eyeBtn.textContent = '👁';
    eyeBtn.addEventListener('click', () => {
      const hidden = keyInput.type === 'password';
      keyInput.type = hidden ? 'text' : 'password';
      eyeBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    });

    keyInput.addEventListener('input', () => setApiKey('text', keyInput.value));
    keyInput.addEventListener('change', () => setApiKey('text', keyInput.value));

    keyRow.append(keyInput, eyeBtn);

    const keyHelp = document.createElement('p');
    keyHelp.className = 'muted settings-help';
    keyHelp.innerHTML = `${escapeHtml(I18N.settings.keyHelp)} <a href="https://enter.pollinations.ai/keys" target="_blank" rel="noopener noreferrer">enter.pollinations.ai/keys ↗</a>`;

    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'btn btn-primary';
    testBtn.textContent = I18N.settings.testConnBtn;

    const connStatus = document.createElement('div');
    connStatus.className = 'conn-status muted';
    connStatus.setAttribute('role', 'status');

    testBtn.addEventListener('click', async () => {
      setApiKey('text', keyInput.value);
      testAbort?.abort();
      testAbort = new AbortController();
      const { signal } = testAbort;

      testBtn.disabled = true;
      connStatus.className = 'conn-status muted';
      connStatus.innerHTML = '';
      connStatus.appendChild(spinner(I18N.settings.testingConn));

      try {
        const reg = await loadRegistry();
        if (!reg) throw new Error('Modulo provider non disponibile.');
        const current = getSettings();
        const apiKey = getApiKey('text');

        const textProv = reg.getTextProvider();
        await textProv.generateText({
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          model: current.text.model,
          temperature: current.text.temperature,
          maxTokens: 16,
          jsonMode: false,
          apiKey,
          signal,
        });

        const imgProv = reg.getImageProvider();
        await imgProv.generateImage({
          prompt: 'minimal tiny star on dark night sky',
          model: current.image.model,
          width: 256,
          height: 256,
          seed: 1,
          apiKey: getApiKey('image'),
          signal,
        });

        if (unmounted) return;
        connStatus.className = 'conn-status status-ok';
        connStatus.textContent = `✅ ${I18N.settings.testConnOk}`;
      } catch (err) {
        if (unmounted || err?.name === 'AbortError') return;
        const kind = err?.kind;
        const mapped = (kind && I18N.errors[kind]) || err?.message || I18N.errors.unknown;
        connStatus.className = 'conn-status status-error';
        connStatus.textContent = `❌ ${mapped}`;
      } finally {
        if (!unmounted && testBtn.isConnected) testBtn.disabled = false;
      }
    });

    keyField.append(keyRow, keyHelp, testBtn, connStatus);
    keySec.appendChild(keyField);

    // 2. Models section
    const modelsSec = createSection(I18N.settings.modelsSection);

    const textModelField = document.createElement('div');
    textModelField.className = 'field';
    const textModelLabel = document.createElement('label');
    textModelLabel.className = 'field-label';
    textModelLabel.textContent = I18N.settings.textModelLabel;
    const textModelSelect = document.createElement('select');
    const textModelCustom = document.createElement('input');
    textModelCustom.type = 'text';
    textModelCustom.placeholder = I18N.settings.customModelPlaceholder;
    textModelCustom.value = settings.text.model || '';
    textModelCustom.setAttribute('aria-label', `${I18N.settings.textModelLabel} personalizzato`);
    textModelField.append(textModelLabel, textModelSelect, textModelCustom);

    const imgModelField = document.createElement('div');
    imgModelField.className = 'field';
    const imgModelLabel = document.createElement('label');
    imgModelLabel.className = 'field-label';
    imgModelLabel.textContent = I18N.settings.imageModelLabel;
    const imgModelSelect = document.createElement('select');
    const imgModelCustom = document.createElement('input');
    imgModelCustom.type = 'text';
    imgModelCustom.placeholder = I18N.settings.customModelPlaceholder;
    imgModelCustom.value = settings.image.model || '';
    imgModelCustom.setAttribute('aria-label', `${I18N.settings.imageModelLabel} personalizzato`);
    imgModelField.append(imgModelLabel, imgModelSelect, imgModelCustom);

    let lastLoadedModels = { text: [], image: [] };
    let showPaidModels = Boolean(settings.showPaidModels);

    populateModelSelect(textModelSelect, [], settings.text.model, { kind: 'text', showPaid: showPaidModels });
    populateModelSelect(imgModelSelect, [], settings.image.model, { kind: 'image', showPaid: showPaidModels });

    textModelSelect.addEventListener('change', () => {
      const val = textModelSelect.value;
      textModelCustom.value = val;
      saveSettings({ text: { model: val } });
    });
    textModelCustom.addEventListener('change', () => {
      const val = textModelCustom.value.trim();
      if (!val) return;
      saveSettings({ text: { model: val } });
      if (Array.from(textModelSelect.options).some((o) => o.value === val)) {
        textModelSelect.value = val;
      }
    });

    imgModelSelect.addEventListener('change', () => {
      const val = imgModelSelect.value;
      imgModelCustom.value = val;
      saveSettings({ image: { model: val } });
    });
    imgModelCustom.addEventListener('change', () => {
      const val = imgModelCustom.value.trim();
      if (!val) return;
      saveSettings({ image: { model: val } });
      if (Array.from(imgModelSelect.options).some((o) => o.value === val)) {
        imgModelSelect.value = val;
      }
    });

    const showPaidRow = document.createElement('label');
    showPaidRow.className = 'toggle-row';
    const showPaidSpan = document.createElement('span');
    showPaidSpan.textContent = 'Mostra anche modelli a pagamento';
    const showPaidCb = document.createElement('input');
    showPaidCb.type = 'checkbox';
    showPaidCb.checked = showPaidModels;
    showPaidCb.addEventListener('change', () => {
      showPaidModels = showPaidCb.checked;
      saveSettings({ showPaidModels });
      const s = getSettings();
      populateModelSelect(textModelSelect, lastLoadedModels.text, s.text.model, { kind: 'text', showPaid: showPaidModels });
      populateModelSelect(imgModelSelect, lastLoadedModels.image, s.image.model, { kind: 'image', showPaid: showPaidModels });
    });
    showPaidRow.append(showPaidSpan, showPaidCb);

    const modelsTip = document.createElement('p');
    modelsTip.className = 'muted settings-help';
    modelsTip.textContent = 'Consigliati gratuiti per storie creative/mature: DeepSeek V4.1 Flash, Mistral Large 3, Grok 4.6 (testo); Z-Image Turbo, FLUX.2 Klein, FLUX.1 Schnell, FLUX 1.1 Pro (immagini).';

    const refreshModelsBtn = document.createElement('button');
    refreshModelsBtn.type = 'button';
    refreshModelsBtn.className = 'btn btn-sm';
    refreshModelsBtn.textContent = `🔄 ${I18N.settings.refreshModels}`;

    const loadModels = async (forceRefresh = false) => {
      if (forceRefresh) refreshModelsBtn.disabled = true;
      try {
        const reg = await loadRegistry();
        if (!reg?.listModels) return;
        const res = await reg.listModels({ forceRefresh });
        if (unmounted) return;
        lastLoadedModels = { text: res?.text || [], image: res?.image || [] };
        const s = getSettings();
        populateModelSelect(textModelSelect, lastLoadedModels.text, s.text.model, { kind: 'text', showPaid: showPaidModels });
        populateModelSelect(imgModelSelect, lastLoadedModels.image, s.image.model, { kind: 'image', showPaid: showPaidModels });
        if (forceRefresh) toast('Lista modelli aggiornata.', { type: 'ok' });
      } catch (err) {
        if (unmounted) return;
        if (forceRefresh) {
          const msg = (err?.kind && I18N.errors[err.kind]) || 'Impossibile aggiornare la lista modelli.';
          toast(msg, { type: 'warn' });
        }
      } finally {
        if (!unmounted && refreshModelsBtn.isConnected) refreshModelsBtn.disabled = false;
      }
    };

    refreshModelsBtn.addEventListener('click', () => loadModels(true));
    modelsSec.append(textModelField, imgModelField, showPaidRow, modelsTip, refreshModelsBtn);

    // 3. Images section
    const imgSec = createSection(I18N.settings.imageSection);
    imgSec.append(
      createSelectField({
        label: I18N.settings.aspectLabel,
        options: Object.entries(ASPECT_DIMENSIONS).map(([k, dim]) => ({ value: k, label: dim.label })),
        value: settings.image.aspect || 'landscape',
        onChange: (v) => saveSettings({ image: { aspect: v } }),
      }),
      createSelectField({
        label: I18N.settings.variantsLabel,
        options: [1, 2, 3, 4].map((n) => ({ value: n, label: String(n) })),
        value: settings.image.variants || 3,
        onChange: (v) => saveSettings({ image: { variants: Number(v) } }),
      }),
      createSelectField({
        label: I18N.settings.frequencyLabel,
        options: [
          { value: 'everyTurn', label: I18N.settings.freqEveryTurn },
          { value: 'onDemand', label: I18N.settings.freqOnDemand },
        ],
        value: settings.image.frequency || 'everyTurn',
        onChange: (v) => saveSettings({ image: { frequency: v } }),
      })
    );

    // 4. Narrative section
    const narSec = createSection(I18N.settings.narrativeSection);
    const lenField = createSelectField({
      label: I18N.settings.lengthLabel,
      options: [
        { value: 'short', label: I18N.settings.lengthShort },
        { value: 'medium', label: I18N.settings.lengthMedium },
        { value: 'long', label: I18N.settings.lengthLong },
      ],
      value: getLengthPresetKey(settings.narrative.targetWords),
      onChange: (v) => saveSettings({ narrative: { targetWords: LENGTH_PRESETS[v] || LENGTH_PRESETS.medium } }),
    });

    const tempField = document.createElement('div');
    tempField.className = 'field';
    const tempHeader = document.createElement('div');
    tempHeader.className = 'field-row';
    const tempLbl = document.createElement('label');
    tempLbl.className = 'field-label';
    tempLbl.textContent = I18N.settings.tempLabel;
    const tempVal = document.createElement('span');
    tempVal.className = 'range-value';
    const tempInput = document.createElement('input');
    tempInput.type = 'range';
    tempInput.min = '0.5';
    tempInput.max = '1.3';
    tempInput.step = '0.05';
    tempInput.value = String(settings.text.temperature ?? 0.9);
    tempInput.id = 'settings-temp-range';
    tempLbl.setAttribute('for', tempInput.id);
    tempVal.textContent = Number(tempInput.value).toFixed(2);
    tempInput.addEventListener('input', () => {
      tempVal.textContent = Number(tempInput.value).toFixed(2);
    });
    tempInput.addEventListener('change', () => {
      saveSettings({ text: { temperature: Number(tempInput.value) } });
    });
    tempHeader.append(tempLbl, tempVal);
    tempField.append(tempHeader, tempInput);

    const suggRow = document.createElement('label');
    suggRow.className = 'toggle-row';
    const suggCheck = document.createElement('input');
    suggCheck.type = 'checkbox';
    suggCheck.className = 'toggle-check';
    suggCheck.checked = settings.narrative.suggestedActions !== false;
    suggCheck.addEventListener('change', () => {
      saveSettings({ narrative: { suggestedActions: suggCheck.checked } });
    });
    const suggLbl = document.createElement('span');
    suggLbl.textContent = I18N.settings.suggestionsLabel;
    suggRow.append(suggCheck, suggLbl);

    narSec.append(lenField, tempField, suggRow);

    // 5. Memory section
    const memSec = createSection(I18N.settings.memorySection);
    memSec.append(
      createSelectField({
        label: I18N.settings.recentTurnsLabel,
        options: [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: String(n) })),
        value: settings.memory.recentTurns ?? 3,
        onChange: (v) => saveSettings({ memory: { recentTurns: Number(v) } }),
      }),
      createSelectField({
        label: I18N.settings.summarizeEveryLabel,
        options: [2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: n, label: String(n) })),
        value: settings.memory.summarizeEvery ?? 4,
        onChange: (v) => saveSettings({ memory: { summarizeEvery: Number(v) } }),
      })
    );

    // 6. Backup & Data section
    const backupSec = createSection(I18N.settings.backupSection);
    const statsBox = document.createElement('div');
    statsBox.className = 'info-kv muted';
    statsBox.textContent = I18N.common.loading;

    const refreshBackupStats = async () => {
      const [lastAt, usage, persisted] = await Promise.all([
        meta.get('lastBackupAt', null),
        estimateUsage(),
        navigator.storage?.persisted ? navigator.storage.persisted().catch(() => null) : Promise.resolve(null),
      ]);
      if (unmounted) return;
      const lastStr = lastAt
        ? `${formatRelativeDate(lastAt)} (${formatDateShort(lastAt)})`
        : 'Mai eseguito';
      const usageStr = usage && typeof usage.usage === 'number'
        ? `${(usage.usage / (1024 * 1024)).toFixed(2)} MB`
        : 'Non disponibile';
      const persistStr = persisted === true
        ? 'Sì (protetta)'
        : (persisted === false ? 'No' : 'Non supportata');

      statsBox.innerHTML = `
        <div>Ultimo backup: <strong>${escapeHtml(lastStr)}</strong></div>
        <div>Spazio usato: <strong>${escapeHtml(usageStr)}</strong></div>
        <div>Persistenza archiviazione: <strong>${escapeHtml(persistStr)}</strong></div>
      `;
    };

    const makeExportBtn = ({ label, className, includeImages, prefix, successMsg }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = className;
      btn.textContent = label;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const blob = await exportAll({ includeImages });
          const res = await saveOrShare(blob, `${prefix}-${formatDateStamp()}.json`, 'application/json');
          if (res !== 'cancelled') {
            await markBackupDone();
            await refreshBackupStats();
            toast(successMsg, { type: 'ok' });
          }
        } catch (err) {
          toast(err?.message || I18N.errors.unknown, { type: 'error' });
        } finally {
          if (!unmounted && btn.isConnected) btn.disabled = false;
        }
      });
      return btn;
    };

    const exportFullBtn = makeExportBtn({
      label: `💾 ${I18N.settings.exportFullBtn}`,
      className: 'btn btn-gold btn-block',
      includeImages: true,
      prefix: 'story-engine-backup',
      successMsg: 'Backup completo esportato!',
    });

    const exportLightBtn = makeExportBtn({
      label: `📄 ${I18N.settings.exportLightBtn}`,
      className: 'btn btn-block',
      includeImages: false,
      prefix: 'story-engine-testi',
      successMsg: 'Backup leggero esportato!',
    });

    const importInput = document.createElement('input');
    importInput.type = 'file';
    importInput.accept = 'application/json,.json';
    importInput.className = 'sr-only';

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.className = 'btn btn-primary btn-block';
    importBtn.textContent = `📥 ${I18N.settings.importBtn}`;
    importBtn.addEventListener('click', () => importInput.click());

    importInput.addEventListener('change', () => {
      const file = importInput.files?.[0];
      importInput.value = '';
      if (!file) return;

      const msgEl = document.createElement('p');
      msgEl.style.margin = '0';
      msgEl.textContent = I18N.settings.importModeMsg;

      const runImport = async (mode, close) => {
        close();
        importBtn.disabled = true;
        try {
          const counts = await importBackup(file, { mode });
          if (unmounted) return;
          toast(
            `Importati: ${counts.characters} personaggi, ${counts.stories} storie, ${counts.images} immagini.`,
            { type: 'ok', duration: 5000 }
          );
          await refreshBackupStats();
        } catch (err) {
          toast(err?.message || 'Errore durante l’importazione.', { type: 'error' });
        } finally {
          if (!unmounted && importBtn.isConnected) importBtn.disabled = false;
        }
      };

      modal({
        title: I18N.settings.importModeTitle,
        content: msgEl,
        actions: [
          { label: I18N.common.cancel, className: 'btn' },
          {
            label: I18N.settings.importReplace,
            className: 'btn btn-danger',
            onClick: (close) => runImport('replace', close),
          },
          {
            label: I18N.settings.importMerge,
            className: 'btn btn-gold',
            onClick: (close) => runImport('merge', close),
          },
        ],
      });
    });

    const wipeBtn = document.createElement('button');
    wipeBtn.type = 'button';
    wipeBtn.className = 'btn btn-danger btn-block';
    wipeBtn.textContent = `🗑 ${I18N.settings.wipeBtn}`;
    wipeBtn.addEventListener('click', async () => {
      const step1 = await confirmDialog({
        title: 'Cancellare tutti i dati?',
        message: 'Verranno eliminati tutte le storie, i personaggi e le immagini salvate su questo dispositivo.',
        confirmText: 'Continua',
        danger: true,
      });
      if (!step1 || unmounted) return;

      const step2 = await confirmDialog({
        title: 'Ultima conferma',
        message: 'Questa azione è irreversibile. Hai già esportato un backup? Confermi la cancellazione definitiva?',
        confirmText: 'Cancella tutto',
        danger: true,
      });
      if (!step2 || unmounted) return;

      await clearAllStores();
      toast('Tutti i dati sono stati cancellati.', { type: 'ok' });
      await refreshBackupStats();
    });

    backupSec.append(statsBox, exportFullBtn, exportLightBtn, importInput, importBtn, wipeBtn);

    // 7. Device & iOS section
    const deviceSec = createSection(I18N.settings.deviceSection);
    const deviceInfo = document.createElement('div');
    deviceInfo.className = 'muted';
    deviceInfo.textContent = I18N.common.loading;

    const guideBtn = document.createElement('button');
    guideBtn.type = 'button';
    guideBtn.className = 'btn btn-block';
    guideBtn.textContent = '📖 Guida iPhone';
    guideBtn.addEventListener('click', openIosGuideModal);

    deviceSec.append(deviceInfo, guideBtn);

    // 8. Advanced section
    const advSec = createSection(I18N.settings.advancedSection);

    const provField = createSelectField({
      label: 'Provider testo',
      options: [
        { value: 'pollinations', label: 'Pollinations (predefinito)' },
        { value: 'openaiCompat', label: 'OpenAI-compatibile' },
      ],
      value: settings.text.provider || 'pollinations',
      onChange: (v) => saveSettings({ text: { provider: v } }),
    });

    const urlField = document.createElement('label');
    urlField.className = 'field';
    const urlLbl = document.createElement('span');
    urlLbl.className = 'field-label';
    urlLbl.textContent = 'Base URL testo';
    const urlInput = document.createElement('input');
    urlInput.type = 'url';
    urlInput.value = settings.text.baseUrl || CONFIG.text.baseUrl;
    urlInput.placeholder = CONFIG.text.baseUrl;
    urlInput.addEventListener('change', () => {
      const val = urlInput.value.trim() || CONFIG.text.baseUrl;
      urlInput.value = val;
      saveSettings({ text: { baseUrl: val } });
    });
    urlField.append(urlLbl, urlInput);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-danger btn-block';
    resetBtn.textContent = I18N.settings.resetBtn;
    resetBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Ripristinare le impostazioni?',
        message: 'Tutte le preferenze (inclusa la API key salvata) torneranno ai valori predefiniti.',
        confirmText: 'Ripristina',
        danger: true,
      });
      if (!ok || unmounted) return;
      resetSettings();
      toast('Impostazioni ripristinate.', { type: 'ok' });
      await renderAll();
    });

    advSec.append(provField, urlField, resetBtn);

    body.append(keySec, modelsSec, imgSec, narSec, memSec, backupSec, deviceSec, advSec);

    // Async enrichments
    loadModels(false);
    refreshBackupStats();
    getPlatformSummary().then((summary) => {
      if (!unmounted && deviceInfo.isConnected) {
        deviceInfo.textContent = summary.label;
      }
    });
  };

  await renderAll();

  return () => {
    unmounted = true;
    testAbort?.abort();
  };
}
