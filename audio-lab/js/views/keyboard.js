// On-screen piano: multitouch, slide between keys, velocity from where you press (top = soft,
// bottom = loud) or pen pressure, scale lock (out-of-scale keys greyed and snapped), computer-key labels.

import { h } from '../ui.js';
import { isBlack, noteName, inScale } from '../util/music.js';

const PC_KEYS = { 0: 'A', 1: 'W', 2: 'S', 3: 'E', 4: 'D', 5: 'F', 6: 'T', 7: 'G', 8: 'Y', 9: 'H', 10: 'U', 11: 'J', 12: 'K' };

/**
 * opts: { onDown(pitch, vel), onUp(pitch), getKey() → {root, scale}, isLocked() → bool, showPcKeys }
 */
export function createKeyboard(opts) {
  const el = h('div', { class: 'piano', role: 'group', 'aria-label': 'Piano keyboard' });
  let base = 48, octaves = 2, pcBase = 48;
  const keyEls = new Map();
  const pointers = new Map(); // pointerId -> pitch

  function render() {
    el.replaceChildren();
    keyEls.clear();
    const whites = [];
    for (let n = base; n <= base + octaves * 12; n++) if (!isBlack(n)) whites.push(n);
    const wPct = 100 / whites.length;
    const locked = opts.isLocked(), key = opts.getKey();
    whites.forEach((n, i) => {
      const k = h('div', { class: 'pk white', dataset: { pitch: n }, style: { left: i * wPct + '%', width: wPct + '%' } },
        h('span', { class: 'pk-lbl' }, (n % 12 === 0 ? noteName(n) : '') + (opts.showPcKeys && PC_KEYS[n - pcBase] ? `\n${PC_KEYS[n - pcBase]}` : '')));
      if (locked && !inScale(n, key)) k.classList.add('out');
      el.append(k); keyEls.set(n, k);
    });
    for (let n = base; n <= base + octaves * 12; n++) {
      if (!isBlack(n)) continue;
      const leftWhite = whites.indexOf(n - 1);
      const k = h('div', { class: 'pk black', dataset: { pitch: n }, style: { left: ((leftWhite + 1) * wPct - wPct * 0.31) + '%', width: wPct * 0.62 + '%' } },
        h('span', { class: 'pk-lbl' }, opts.showPcKeys && PC_KEYS[n - pcBase] ? PC_KEYS[n - pcBase] : ''));
      if (locked && !inScale(n, key)) k.classList.add('out');
      el.append(k); keyEls.set(n, k);
    }
  }

  function keyAt(x, y) {
    const t = document.elementFromPoint(x, y);
    const k = t && t.closest && t.closest('.pk');
    return k && el.contains(k) ? k : null;
  }
  function velocityFor(e, k) {
    if (e.pointerType === 'pen' && e.pressure > 0) return Math.max(0.15, Math.min(1, e.pressure));
    const r = k.getBoundingClientRect();
    const f = (e.clientY - r.top) / r.height;
    return Math.max(0.3, Math.min(1, 0.3 + f * 0.75));
  }
  el.addEventListener('pointerdown', e => {
    const k = keyAt(e.clientX, e.clientY);
    if (!k) return;
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
    const pitch = +k.dataset.pitch;
    pointers.set(e.pointerId, pitch);
    opts.onDown(pitch, velocityFor(e, k));
  });
  el.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const k = keyAt(e.clientX, e.clientY);
    const pitch = k ? +k.dataset.pitch : null;
    const cur = pointers.get(e.pointerId);
    if (pitch !== cur) {
      if (cur != null) opts.onUp(cur);
      pointers.set(e.pointerId, pitch);
      if (pitch != null) opts.onDown(pitch, velocityFor(e, k));
    }
  });
  const up = e => {
    if (!pointers.has(e.pointerId)) return;
    const cur = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (cur != null) opts.onUp(cur);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', e => e.preventDefault());

  return {
    el, render,
    set(b, o, pc) { base = b; octaves = o; if (pc != null) pcBase = pc; render(); },
    get base() { return base; },
    light(pitch, on) { const k = keyEls.get(pitch); if (k) k.classList.toggle('on', on); },
    releaseAll() { for (const [id, p] of pointers) if (p != null) opts.onUp(p); pointers.clear(); },
  };
}
