/**
 * iOS / Brave / PWA platform helpers and keyboard / share integrations.
 */

export function isIOS() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    window.navigator.standalone === true
  );
}

export async function isBrave() {
  try {
    return Boolean(await navigator.brave?.isBrave?.());
  } catch {
    return false;
  }
}

export async function getPlatformSummary() {
  const ios = isIOS();
  const standalone = isStandalone();
  const brave = await isBrave();
  const device = ios ? 'iPhone / iPad' : 'Desktop / Altri';
  const browser = brave ? 'Brave' : (/Safari/i.test(navigator.userAgent) && !/Chrome|CriOS/i.test(navigator.userAgent) ? 'Safari' : 'Browser');
  const mode = standalone ? 'App installata (Home)' : 'Scheda browser';
  return { ios, standalone, brave, label: `${device} · ${browser} · ${mode}` };
}

/**
 * Keeps a bottom sticky bar positioned cleanly above the iOS virtual keyboard
 * using visualViewport metrics. Returns a cleanup function.
 * @param {HTMLElement} el
 * @returns {() => void}
 */
export function keepAboveKeyboard(el) {
  const vv = window.visualViewport;
  if (!vv || !el) return () => {};

  const update = () => {
    const offsetBottom = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    el.style.transform = offsetBottom > 2 ? `translateY(-${Math.round(offsetBottom)}px)` : '';
  };

  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();

  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
    el.style.transform = '';
  };
}

/**
 * Shares a Blob as a native File on iOS/mobile (Web Share API) or downloads it.
 * @param {Blob} blob
 * @param {string} filename
 * @param {string} mime
 */
export async function shareFile(blob, filename, mime) {
  const typedBlob = blob.type ? blob : new Blob([blob], { type: mime || 'application/octet-stream' });

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
    try {
      const file = new File([typedBlob], filename, { type: typedBlob.type });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      }
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // Fall back to download link below
    }
  }

  const url = URL.createObjectURL(typedBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
