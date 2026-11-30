import { icon, IconName } from './icons';
import { blip } from '../app/sound';

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Record<string, any> = {}, ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

/** Icon + label tile button (the Kralnu standard button style). */
export function tileBtn(ic: IconName, label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  return h('button', {
    class: `tile ${cls}`,
    onclick: () => { blip('tap'); onClick(); },
    html: `${icon(ic)}<span>${esc(label)}</span>`,
  });
}

export function iconBtn(ic: IconName, title: string, onClick: () => void, cls = ''): HTMLButtonElement {
  return h('button', {
    class: `icon-btn ${cls}`, title, 'aria-label': title,
    onclick: () => { blip('tap'); onClick(); },
    html: icon(ic),
  });
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// ------------------------------------------------------------------ panels

const panelStack: { el: HTMLElement; close: () => void }[] = [];

export interface PanelHandle { el: HTMLElement; body: HTMLElement; close: () => void; }

/**
 * A sheet that slides up from the bottom on phones and appears as a centred
 * card on wide screens. Every panel has its Back button in the same place.
 */
export function openPanel(title: string, build: (body: HTMLElement, p: PanelHandle) => void, opts: { wide?: boolean; onClose?: () => void } = {}): PanelHandle {
  const body = h('div', { class: 'panel-body' });
  const handle: PanelHandle = { el: null as any, body, close: () => {} };
  const backBtn = h('button', { class: 'panel-back', 'aria-label': 'Back', html: `${icon('back')}<span>Back</span>` });
  const card = h('div', { class: `panel ${opts.wide ? 'panel-wide' : ''}`, role: 'dialog', 'aria-label': title },
    h('div', { class: 'panel-head' }, backBtn, h('h2', {}, title)),
    body);
  const scrim = h('div', { class: 'scrim' }, card);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.classList.add('closing');
    const i = panelStack.findIndex((p) => p.el === scrim);
    if (i >= 0) panelStack.splice(i, 1);
    setTimeout(() => scrim.remove(), 160);
    opts.onClose?.();
  };
  handle.el = scrim;
  handle.close = close;
  backBtn.onclick = () => { blip('tap'); close(); };
  scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) close(); });
  build(body, handle);
  document.body.appendChild(scrim);
  panelStack.push({ el: scrim, close });
  return handle;
}

/** Close the top-most panel. Returns false if none was open (for the Android back button). */
export function closeTopPanel(): boolean {
  const top = panelStack[panelStack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

export function confirmDialog(title: string, message: string, okLabel = 'OK', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const p = openPanel(title, (body) => {
      body.append(
        h('p', { class: 'dialog-msg' }, message),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: () => { answered = true; resolve(false); p.close(); } }, 'Cancel'),
          h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => { answered = true; blip('ok'); resolve(true); p.close(); } }, okLabel)),
      );
    }, { onClose: () => { if (!answered) resolve(false); } });
  });
}

export function promptDialog(title: string, label: string, value = '', okLabel = 'OK'): Promise<string | null> {
  return new Promise((resolve) => {
    let answered = false;
    const input = h('input', { class: 'text-input', type: 'text', value, maxlength: 60, autocapitalize: 'off' });
    const submit = () => { answered = true; resolve(input.value.trim() || null); p.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    const p = openPanel(title, (body) => {
      body.append(
        h('label', { class: 'field' }, h('span', {}, label), input),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: () => { answered = true; resolve(null); p.close(); } }, 'Cancel'),
          h('button', { class: 'btn btn-primary', onclick: submit }, okLabel)),
      );
    }, { onClose: () => { if (!answered) resolve(null); } });
    setTimeout(() => { input.focus(); input.select(); }, 50);
  });
}

let toastTimer = 0;
export function toast(msg: string, ms = 1600) {
  let el = document.querySelector<HTMLElement>('.toast');
  if (!el) { el = h('div', { class: 'toast', role: 'status' }); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), ms);
}

/** Switch on/off row used in settings and tool options. */
export function toggleRow(label: string, value: boolean, onChange: (v: boolean) => void, hint?: string): HTMLElement {
  const input = h('input', { type: 'checkbox', class: 'switch' }) as HTMLInputElement;
  input.checked = value;
  input.onchange = () => { blip('tap'); onChange(input.checked); };
  return h('label', { class: 'toggle-row' }, h('span', {}, h('b', {}, label), hint ? h('small', {}, hint) : null), input);
}

/** Long-press helper (also fires on right-click). */
export function onLongPress(el: HTMLElement, fn: () => void, ms = 450) {
  let t = 0, sx = 0, sy = 0;
  el.addEventListener('pointerdown', (e) => {
    sx = e.clientX; sy = e.clientY;
    t = window.setTimeout(() => { t = 0; el.dataset.longpressed = '1'; fn(); }, ms);
  });
  el.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) { clearTimeout(t); t = 0; } });
  const cancel = () => { if (t) clearTimeout(t); t = 0; };
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); cancel(); el.dataset.longpressed = '1'; fn(); });
  // Swallow the click that follows a long-press.
  el.addEventListener('click', (e) => {
    if (el.dataset.longpressed) { delete el.dataset.longpressed; e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
}
