// UI helpers: element builder, sheets (panels), toasts, confirm/prompt sheets (never alert/confirm),
// menus, long-press, downloads.

/** Set several styles at once. Custom properties (like a track's --tc colour) need setProperty: assigning them does nothing. */
export function setStyle(el, styles) {
  for (const [k, v] of Object.entries(styles)) { if (k.startsWith('--')) el.style.setProperty(k, v); else el.style[k] = v; }
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') setStyle(el, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ---------- sheets ---------- */
const sheetStack = [];

/**
 * Open a panel. Returns { el, body, close }. `onClose` runs when it closes.
 * wide: larger panel on desktop. back: show ← (default true).
 */
export function sheet({ title, body, wide = false, onClose, actions, className = '' } = {}) {
  const content = h('div', { class: 'sheet-body' });
  if (body) content.append(...[].concat(body));
  const closeBtn = h('button', { class: 'icon-btn', 'aria-label': 'Back' }, '←');
  const head = h('div', { class: 'sheet-head' }, closeBtn, h('h2', {}, title || ''), actions || null);
  const panel = h('div', { class: 'sheet al-sheet' + (wide ? ' wide' : '') + (className ? ' ' + className : ''), role: 'dialog', 'aria-label': title || 'Panel' }, head, content);
  const overlay = h('div', { class: 'overlay al-overlay' }, panel);
  let closed = false;
  const api = {
    el: overlay, panel, body: content,
    close() {
      if (closed) return; closed = true;
      overlay.remove();
      const i = sheetStack.indexOf(api); if (i >= 0) sheetStack.splice(i, 1);
      onClose && onClose();
    },
    setTitle(t) { head.querySelector('h2').textContent = t; },
  };
  closeBtn.onclick = () => api.close();
  overlay.addEventListener('pointerdown', e => { if (e.target === overlay) overlay._downOnBg = true; });
  overlay.addEventListener('click', e => { if (e.target === overlay && overlay._downOnBg) api.close(); overlay._downOnBg = false; });
  document.body.append(overlay);
  sheetStack.push(api);
  requestAnimationFrame(() => { const f = panel.querySelector('[autofocus]'); if (f) f.focus(); });
  return api;
}
export const topSheet = () => sheetStack[sheetStack.length - 1];
export const anySheetOpen = () => sheetStack.length > 0;
export function closeAllSheets() { [...sheetStack].reverse().forEach(s => s.close()); }

/* ---------- toast ---------- */
let toastWrap;
export function toast(msg, { type = 'info', ms = 3200, action } = {}) {
  if (!toastWrap) { toastWrap = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.append(toastWrap); }
  const t = h('div', { class: 'toast ' + type + (action ? ' has-action' : '') }, h('span', {}, msg));
  if (action) t.append(h('button', { class: 'btn small', onclick: () => { action.fn(); t.remove(); } }, action.label));
  toastWrap.append(t);
  const max = innerHeight < 500 || innerWidth < 640 ? 2 : 3; // phones: two at most, so they don't cover the tools
  while (toastWrap.children.length > max) toastWrap.firstChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  return t;
}

/* ---------- confirm / prompt / menu ---------- */
export function confirmSheet({ title = 'Are you sure?', message = '', confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  return new Promise(resolve => {
    let answered = false;
    const s = sheet({
      title, onClose: () => { if (!answered) resolve(false); },
      body: [
        message ? h('p', {}, message) : null,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn ghost', onclick: () => { answered = true; s.close(); resolve(false); } }, cancelLabel),
          h('button', { class: 'btn' + (danger ? ' danger' : ''), autofocus: true, onclick: () => { answered = true; s.close(); resolve(true); } }, confirmLabel)),
      ],
    });
  });
}

export function promptSheet({ title, label = '', value = '', placeholder = '', okLabel = 'Save', type = 'text' }) {
  return new Promise(resolve => {
    let answered = false;
    const input = h('input', { class: 'field', type, value, placeholder, autofocus: true, 'aria-label': label || title });
    const done = v => { answered = true; s.close(); resolve(v); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') done(input.value.trim()); });
    const s = sheet({
      title, onClose: () => { if (!answered) resolve(null); },
      body: [label ? h('label', { class: 'field-label' }, label) : null, input,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn ghost', onclick: () => done(null) }, 'Cancel'),
          h('button', { class: 'btn', onclick: () => done(input.value.trim()) }, okLabel))],
    });
    setTimeout(() => { input.focus(); input.select(); }, 50);
  });
}

/** items: [{icon, label, action, danger, disabled, hint}] */
export function menuSheet(title, items) {
  const s = sheet({ title, className: 'menu-sheet' });
  const list = h('div', { class: 'menu-list' });
  for (const it of items) {
    if (!it) continue;
    if (it.separator) { list.append(h('div', { class: 'menu-sep' })); continue; }
    list.append(h('button', {
      class: 'menu-item' + (it.danger ? ' danger' : ''), disabled: it.disabled,
      onclick: () => { s.close(); it.action && it.action(); },
    }, h('span', { class: 'mi-ico' }, it.icon || ''), h('span', { class: 'mi-lbl' }, it.label, it.hint ? h('small', {}, it.hint) : null)));
  }
  s.body.append(list);
  return s;
}

/** Two-tap confirm on a button (for destructive actions inside panels). */
export function twoTap(btn, label, armedLabel, fn) {
  let armed = false, t;
  btn.textContent = label;
  btn.addEventListener('click', () => {
    if (armed) { clearTimeout(t); armed = false; btn.textContent = label; btn.classList.remove('armed'); fn(); return; }
    armed = true; btn.textContent = armedLabel; btn.classList.add('armed');
    t = setTimeout(() => { armed = false; btn.textContent = label; btn.classList.remove('armed'); }, 3000);
  });
  return btn;
}

/* ---------- long press ---------- */
export function longPress(el, fn, ms = 500) {
  let t = null, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(t); t = null; };
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    sx = e.clientX; sy = e.clientY;
    cancel();
    t = setTimeout(() => { t = null; el._longPressed = true; fn(e); }, ms);
  });
  el.addEventListener('pointermove', e => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('contextmenu', e => { e.preventDefault(); cancel(); fn(e); });
  // swallow the click that follows a long press
  el.addEventListener('click', e => { if (el._longPressed) { e.stopPropagation(); e.preventDefault(); el._longPressed = false; } }, true);
}

/* ---------- downloads ---------- */
export function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = text;
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {}
    ta.remove(); return ok;
  }
}

/** Open a file picker. Resolves with File[] (maybe empty). */
export function pickFiles({ accept = '', multiple = true } = {}) {
  return new Promise(resolve => {
    const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.onchange = () => { resolve([...inp.files]); inp.remove(); };
    document.body.append(inp);
    inp.click();
  });
}

/** Draw min/max peaks into a canvas. range = [startFrac, endFrac] of the sample. */
export function drawPeaks(canvas, peaks, color, range = [0, 1], opts = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), hgt = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== hgt) canvas.height = hgt;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, hgt);
  if (!peaks || !peaks.data || !peaks.data.length) return;
  const n = peaks.data.length / 2;
  const mid = hgt / 2, amp = (hgt / 2 - 1) / 127 * (opts.gain || 1);
  g.fillStyle = color;
  const a = range[0] * n, b = range[1] * n, span = b - a;
  const loop = !!opts.loop;
  for (let x = 0; x < w; x++) {
    let i0 = a + span * x / w, i1 = a + span * (x + 1) / w;
    let mn = 0, mx = 0;
    for (let i = Math.floor(i0); i < Math.max(Math.floor(i0) + 1, Math.ceil(i1)); i++) {
      let k = i;
      if (loop) k = ((k % n) + n) % n; else if (k < 0 || k >= n) continue;
      const lo = peaks.data[k * 2], hi = peaks.data[k * 2 + 1];
      if (lo < mn) mn = lo; if (hi > mx) mx = hi;
    }
    const y0 = mid - mx * amp, y1 = mid - mn * amp;
    g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
}
