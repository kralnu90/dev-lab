// Part 2 panels: brush settings, colour adjustments, and the floating reference picture.
import { h, sheet, toast } from '../../tileset-creator/js/ui.js';
import { BRUSH_SETTINGS, brushById, brushWith } from './model.js';

/** Brush settings for one brush (saved as overrides). makePreview(brush) → canvas with a sample stroke. */
export function openBrushSettings(id, settings, { makePreview, onChange } = {}) {
  const key = 'bo:' + id;
  let ov = settings.get(key, {}) || {};
  const s = sheet({ title: `${brushById(id).icon} ${brushById(id).label} settings` });
  const prevHost = h('div', { class: 'bs-prev' });
  const drawPrev = () => prevHost.replaceChildren(makePreview(brushWith(id, ov)));
  const rows = BRUSH_SETTINGS.filter(d => !d.only || brushById(id)[d.only]).map(d => {
    const cur = brushWith(id, ov)[d.key] ?? 0;
    const r = h('input', { type: 'range', class: 'slider', min: d.min, max: d.max, step: d.step, value: cur, 'aria-label': d.label });
    const val = h('span', { class: 'val' }, Math.round(cur * 100) + '%');
    r.oninput = () => { ov = { ...ov, [d.key]: +r.value }; val.textContent = Math.round(+r.value * 100) + '%'; settings.set(key, ov); drawPrev(); onChange && onChange(); };
    return h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, d.label, h('small', {}, d.hint)), r, val);
  });
  s.body.append(prevHost, ...rows,
    h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => { settings.remove(key); s.close(); onChange && onChange(); toast('Brush back to how it started'); } }, 'Reset this brush')));
  drawPrev();
  return s;
}

/** Hue / saturation / brightness / contrast on the active layer (inside the selection if there is one). */
export function openAdjust(painter, { onApply } = {}) {
  const lay = painter.layer();
  if (!lay || lay.locked) { toast(lay && lay.locked ? 'This layer is locked' : 'No layer to change', { type: 'warn' }); return null; }
  painter.startAdjust();
  const p = { hue: 0, saturation: 0, brightness: 0, contrast: 0 };
  let applied = false, queued = false;
  const s = sheet({ title: 'Adjust colours', onClose: () => { if (!applied) painter.cancelAdjust(); } });
  const preview = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; painter.previewAdjust(p); }); };
  const slider = (k, label, min, max) => {
    const r = h('input', { type: 'range', class: 'slider', min, max, step: 1, value: 0, 'aria-label': label });
    const val = h('span', { class: 'val' }, '0');
    r.oninput = () => { p[k] = +r.value; val.textContent = (p[k] > 0 ? '+' : '') + p[k] + (k === 'hue' ? '°' : ''); preview(); };
    return h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, label), r, val);
  };
  s.body.append(
    h('p', { class: 'hint' }, `Changes "${lay.name}"${painter.sel ? ', inside the selection' : ''}. You see it as you go.`),
    slider('hue', 'Colour (hue)', -180, 180), slider('saturation', 'Strength', -100, 100), slider('brightness', 'Brightness', -100, 100), slider('contrast', 'Contrast', -100, 100),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'),
      h('button', { class: 'btn', onclick: () => { applied = true; painter.previewAdjust(p); const e = painter.commitAdjust(); s.close(); if (e) onApply && onApply(e); } }, 'Apply')));
  return s;
}

/**
 * A floating reference picture over the canvas: drag its bar to move it, its corner to resize it, tap the
 * picture to pick a colour from it. Saved with the painting (not in exports).
 */
export class ReferencePanel {
  constructor(host, { settings, onPick, onClose }) {
    this.host = host; this.settings = settings; this.onPick = onPick; this.onClose = onClose;
    const pos = settings.get('refPos', { x: 12, y: 48, w: 220 });
    this.img = null;
    this.canvas = h('canvas', { class: 'ref-pic', 'aria-label': 'Reference picture: tap to pick a colour' });
    this.el = h('div', { class: 'ref-panel', style: { left: pos.x + 'px', top: pos.y + 'px', width: pos.w + 'px' } },
      h('div', { class: 'ref-bar' }, h('span', {}, '🖼️ Reference'), h('button', { class: 'icon-btn small-btn', 'aria-label': 'Close the reference picture', onclick: () => this.onClose() }, '✕')),
      this.canvas, h('div', { class: 'ref-size', 'aria-hidden': 'true' }));
    host.append(this.el);
    this._drag(this.el.querySelector('.ref-bar'), (dx, dy, o) => { this.el.style.left = o.x + dx + 'px'; this.el.style.top = o.y + dy + 'px'; });
    this._drag(this.el.querySelector('.ref-size'), (dx, dy, o) => { this.el.style.width = Math.max(120, Math.min(this.host.clientWidth - 20, o.w + dx)) + 'px'; this._draw(); });
    this.canvas.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      const r = this.canvas.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) / r.width * this.canvas.width), y = Math.floor((e.clientY - r.top) / r.height * this.canvas.height);
      const d = this.canvas.getContext('2d').getImageData(Math.max(0, x), Math.max(0, y), 1, 1).data;
      if (d[3]) this.onPick('#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join(''));
    });
  }
  _drag(handle, fn) {
    handle.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      e.preventDefault(); e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      const o = { x: this.el.offsetLeft, y: this.el.offsetTop, w: this.el.offsetWidth }, sx = e.clientX, sy = e.clientY;
      const mv = ev => fn(ev.clientX - sx, ev.clientY - sy, o);
      const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); this.settings.set('refPos', { x: this.el.offsetLeft, y: this.el.offsetTop, w: this.el.offsetWidth }); };
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
    });
  }
  async show(blob) {
    this.img = await createImageBitmap(blob);
    this._draw();
  }
  _draw() {
    if (!this.img) return;
    const w = Math.round(this.el.clientWidth || 220), hh = Math.round(w * this.img.height / this.img.width);
    this.canvas.width = Math.min(1024, w * 2); this.canvas.height = Math.round(this.canvas.width * hh / w);
    this.canvas.style.height = hh + 'px';
    const g = this.canvas.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(this.img, 0, 0, this.canvas.width, this.canvas.height);
  }
  remove() { this.el.remove(); }
}
