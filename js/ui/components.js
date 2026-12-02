import { I18N } from '../i18n.js';
import { escapeHtml } from '../utils.js';

function getOverlayRoot() {
  return document.getElementById('overlay-root') || document.body;
}

function getToastStack() {
  const root = getOverlayRoot();
  let stack = root.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    root.appendChild(stack);
  }
  return stack;
}

/**
 * Displays a temporary toast message.
 * @param {string} msg
 * @param {{type?:'info'|'ok'|'warn'|'error', duration?:number, action?:{label:string, onClick:()=>void}}} opts
 */
export function toast(msg, { type = 'info', duration = 4000, action = null } = {}) {
  const stack = getToastStack();
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', 'status');

  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);

  const dismiss = () => {
    el.remove();
  };

  if (action?.label) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-gold';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      dismiss();
      action.onClick?.();
    });
    el.appendChild(btn);
  }

  stack.appendChild(el);
  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
  return dismiss;
}

export function spinner(label = '') {
  const wrap = document.createElement('span');
  wrap.className = 'inline-flex';
  wrap.style.display = 'inline-flex';
  wrap.style.alignItems = 'center';
  wrap.style.gap = '8px';
  const sp = document.createElement('span');
  sp.className = 'spinner';
  sp.setAttribute('aria-hidden', 'true');
  wrap.appendChild(sp);
  if (label) {
    const txt = document.createElement('span');
    txt.textContent = label;
    wrap.appendChild(txt);
  }
  return wrap;
}

export function emptyState({ icon = '📖', title, text, actionLabel = '', onAction = null }) {
  const box = document.createElement('div');
  box.className = 'empty-state';
  box.innerHTML = `
    <div class="empty-state-icon" aria-hidden="true">${escapeHtml(icon)}</div>
    <h3>${escapeHtml(title)}</h3>
    <p class="muted" style="margin:0">${escapeHtml(text)}</p>
  `;
  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-gold';
    btn.textContent = actionLabel;
    btn.addEventListener('click', onAction);
    box.appendChild(btn);
  }
  return box;
}

/**
 * Accessible modal dialog mounted in #overlay-root.
 * @param {{title:string, content:HTMLElement|string, actions?:Array<{label:string, className?:string, onClick?:(close:()=>void)=>void}>, onClose?:()=>void}} opts
 */
export function modal({ title, content, actions = [], onClose = null }) {
  const root = getOverlayRoot();
  const backdrop = document.createElement('div');
  backdrop.className = 'overlay-backdrop';

  const box = document.createElement('div');
  box.className = 'modal-box';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');

  const header = document.createElement('div');
  header.className = 'modal-header';

  const titleEl = document.createElement('h2');
  titleEl.className = 'modal-title';
  titleEl.textContent = title;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn';
  closeBtn.setAttribute('aria-label', I18N.common.close);
  closeBtn.textContent = '✕';

  header.append(titleEl, closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';
  if (typeof content === 'string') {
    body.innerHTML = content;
  } else if (content instanceof HTMLElement) {
    body.appendChild(content);
  }

  box.append(header, body);

  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    onClose?.();
  };

  if (actions.length) {
    const footer = document.createElement('div');
    footer.className = 'modal-footer';
    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act.className || 'btn';
      btn.textContent = act.label;
      btn.addEventListener('click', () => {
        if (act.onClick) {
          act.onClick(close);
        } else {
          close();
        }
      });
      footer.appendChild(btn);
    }
    box.appendChild(footer);
  }

  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener('keydown', onKey);

  backdrop.appendChild(box);
  root.appendChild(backdrop);
  return { close, body, box };
}

/**
 * Promise-based confirmation dialog.
 */
export function confirmDialog({ title, message, confirmText = I18N.common.confirm, cancelText = I18N.common.cancel, danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val, close) => {
      if (settled) return;
      settled = true;
      close?.();
      resolve(val);
    };
    const p = document.createElement('p');
    p.style.margin = '0';
    p.textContent = message;

    const handle = modal({
      title,
      content: p,
      actions: [
        { label: cancelText, className: 'btn', onClick: (c) => finish(false, c) },
        { label: confirmText, className: danger ? 'btn btn-danger' : 'btn btn-gold', onClick: (c) => finish(true, c) },
      ],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });
    return handle;
  });
}

/**
 * iOS-friendly bottom action sheet.
 * @param {{title?:string, items:Array<{label:string, icon?:string, danger?:boolean, onClick:()=>void}>}} opts
 */
export function sheet({ title = '', items = [] }) {
  const root = getOverlayRoot();
  const backdrop = document.createElement('div');
  backdrop.className = 'overlay-backdrop sheet-backdrop';

  const box = document.createElement('div');
  box.className = 'sheet-box';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');

  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  };

  if (title) {
    const hdr = document.createElement('div');
    hdr.className = 'modal-header';
    hdr.style.padding = '4px 4px 10px';
    const t = document.createElement('span');
    t.className = 'modal-title';
    t.textContent = title;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'icon-btn';
    x.setAttribute('aria-label', I18N.common.close);
    x.textContent = '✕';
    x.addEventListener('click', close);
    hdr.append(t, x);
    box.appendChild(hdr);
  }

  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sheet-item${item.danger ? ' danger' : ''}`;
    btn.textContent = item.icon ? `${item.icon}  ${item.label}` : item.label;
    btn.addEventListener('click', () => {
      close();
      item.onClick?.();
    });
    box.appendChild(btn);
  }

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-block';
  cancelBtn.style.marginTop = '6px';
  cancelBtn.textContent = I18N.common.cancel;
  cancelBtn.addEventListener('click', close);
  box.appendChild(cancelBtn);

  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener('keydown', onKey);

  backdrop.appendChild(box);
  root.appendChild(backdrop);
  return { close };
}
