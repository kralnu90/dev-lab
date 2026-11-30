// UI helpers: element builder, sheets (panels), toasts, confirm/prompt sheets (never alert/confirm),
// menus, downloads, file picking. Same patterns as Audio Lab so the lab feels like one app.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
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

/* ---------- sheets ---------- */
const stack = [];
export function sheet({ title, body, wide = false, onClose, actions, className = '' } = {}) {
  const content = h('div', { class: 'sheet-body' });
  if (body) content.append(...[].concat(body).filter(Boolean));
  const back = h('button', { class: 'icon-btn', 'aria-label': 'Back' }, '←');
  const head = h('div', { class: 'sheet-head' }, back, h('h2', {}, title || ''), actions || null);
  const panel = h('div', { class: 'sheet ts-sheet' + (wide ? ' wide' : '') + (className ? ' ' + className : ''), role: 'dialog', 'aria-label': title || 'Panel' }, head, content);
  const overlay = h('div', { class: 'overlay ts-overlay' }, panel);
  let closed = false, downOnBg = false;
  const api = {
    el: overlay, panel, body: content,
    close() {
      if (closed) return; closed = true;
      overlay.remove();
      const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
      onClose && onClose();
    },
    setTitle(t) { head.querySelector('h2').textContent = t; },
  };
  back.onclick = () => api.close();
  overlay.addEventListener('pointerdown', e => { downOnBg = e.target === overlay; });
  overlay.addEventListener('click', e => { if (e.target === overlay && downOnBg) api.close(); downOnBg = false; });
  document.body.append(overlay);
  stack.push(api);
  return api;
}
export const anySheetOpen = () => stack.length > 0;
export const topSheet = () => stack[stack.length - 1];
export function closeAllSheets() { [...stack].reverse().forEach(s => s.close()); }

/* ---------- toast ---------- */
let toastWrap;
export function toast(msg, { type = 'info', ms = 3000, action } = {}) {
  if (!toastWrap) { toastWrap = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.append(toastWrap); }
  const t = h('div', { class: 'toast ' + type + (action ? ' has-action' : '') }, h('span', {}, msg));
  if (action) t.append(h('button', { class: 'btn small', onclick: () => { action.fn(); t.remove(); } }, action.label));
  toastWrap.append(t);
  while (toastWrap.children.length > 3) toastWrap.firstChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  return t;
}

/* ---------- confirm / prompt / menu ---------- */
export function confirmSheet({ title = 'Are you sure?', message = '', confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  return new Promise(resolve => {
    let answered = false;
    const s = sheet({
      title, onClose: () => { if (!answered) resolve(false); },
      body: [message ? h('p', {}, message) : null,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn ghost', onclick: () => { answered = true; s.close(); resolve(false); } }, cancelLabel),
          h('button', { class: 'btn' + (danger ? ' danger' : ''), onclick: () => { answered = true; s.close(); resolve(true); } }, confirmLabel))],
    });
  });
}

export function promptSheet({ title, label = '', value = '', okLabel = 'Save', maxlength = 60 }) {
  return new Promise(resolve => {
    let answered = false;
    const input = h('input', { class: 'field', type: 'text', value, maxlength, 'aria-label': label || title });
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

/** items: [{ icon, label, hint, action, danger, disabled } | { separator: true }] */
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

/** Icon + label tile button (Kralnu style). */
export function tileBtn(icon, label, onclick, extra = {}) {
  return h('button', { class: 'tile', onclick, ...extra }, h('span', { class: 'ico' }, icon), h('span', { class: 'lbl' }, label));
}

/** Row with a label and a control. */
export const row = (label, control, hint) => h('div', { class: 'row' }, h('label', {}, label, hint ? h('small', { class: 'hint' }, hint) : null), control);

export function toggle(checked, onchange) {
  const i = h('input', { type: 'checkbox', class: 'switch', role: 'switch' });
  i.checked = !!checked;
  i.addEventListener('change', () => onchange(i.checked));
  return i;
}

/** Segmented control: options [{ value, label }]. */
export function segmented(options, value, onchange, aria = '') {
  const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': aria });
  const set = v => { value = v; [...wrap.children].forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === String(v)))); };
  for (const o of options) wrap.append(h('button', { type: 'button', role: 'radio', dataset: { v: String(o.value) }, onclick: () => { set(o.value); onchange(o.value); } }, o.label));
  set(value);
  return wrap;
}

export function numberField(value, { min = 1, max = 256, step = 1, aria = '' } = {}, onchange) {
  const i = h('input', { class: 'field num', type: 'number', inputmode: 'numeric', min, max, step, value, 'aria-label': aria });
  i.addEventListener('change', () => {
    const v = Math.max(min, Math.min(max, Math.round(Number(i.value)) || min));
    i.value = v; onchange && onchange(v);
  });
  return i;
}

/* ---------- files ---------- */
export function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise(resolve => {
    const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.onchange = () => { resolve([...inp.files]); inp.remove(); };
    inp.addEventListener('cancel', () => { resolve([]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
