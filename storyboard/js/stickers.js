// The Move tool: pick a sticker on the panel, drag it, resize it from its corner handle; the bar under the
// picture flips, turns, reorders and deletes it. Every finished change is one undo step.
import { h } from '../../tileset-creator/js/ui.js';
import { cloneSticker } from './model.js';
import { stickerBox, drawStickers } from './render.js';

const HANDLE = 22; // screen pixels

/** Is panel point (x, y) inside sticker box b (rotated)? Returns local coordinates too. */
function local(b, x, y) {
  const dx = x - b.cx, dy = y - b.cy, c = Math.cos(-b.rot), s = Math.sin(-b.rot);
  return { lx: dx * c - dy * s, ly: dx * s + dy * c };
}

export class StickerArranger {
  /**
   * sketch: the Sketch; panel(): the open panel; imgs(): its decoded pictures ({ stickers: [bitmap] });
   * onCommit(label, before): a change finished (before = sticker list before it); onSelect(index | -1).
   */
  constructor(sketch, { panel, imgs, onCommit, onSelect }) {
    Object.assign(this, { sketch, panel, imgs, onCommit, onSelect });
    this.sel = -1; this.drag = null;
    sketch.onArrange = (phase, pt) => this._pointer(phase, pt);
  }
  get stickers() { return this.panel().stickers; }
  box(i) { const st = this.stickers[i]; return st ? stickerBox(st, this.imgs().stickers[i], this.sketch.w, this.sketch.h) : null; }

  redraw() {
    const p = this.panel(), imgs = this.imgs();
    this.sketch.drawStickerLayer((g, w, h) => drawStickers(g, p, imgs, w, h, 0));
    this.drawSelection();
  }
  drawSelection() {
    if (this.sketch.tool !== 'move') { if (this.sel >= 0) this.select(-1, true); return; }
    const g = this.sketch.overlay();
    const b = this.sel >= 0 ? this.box(this.sel) : null;
    if (!b) return;
    const k = this.sketch.pxScale();
    g.save();
    g.translate(b.cx, b.cy); g.rotate(b.rot);
    g.lineWidth = 2 * k; g.setLineDash([6 * k, 4 * k]);
    g.strokeStyle = '#ffffff'; g.strokeRect(-b.dw / 2, -b.dh / 2, b.dw, b.dh);
    g.strokeStyle = '#7c5cff'; g.lineDashOffset = 5 * k; g.strokeRect(-b.dw / 2, -b.dh / 2, b.dw, b.dh);
    g.setLineDash([]);
    g.fillStyle = '#7c5cff'; g.strokeStyle = '#fff';
    g.beginPath(); g.arc(b.dw / 2, b.dh / 2, (HANDLE / 2) * k, 0, Math.PI * 2); g.fill(); g.stroke();
    g.restore();
  }
  select(i, quiet = false) {
    this.sel = i;
    if (!quiet) this.drawSelection(); else this.sketch.overlay();
    this.onSelect && this.onSelect(i);
  }
  hit(x, y) {
    const k = this.sketch.pxScale();
    // The selected sticker's handle first, then stickers from the top down.
    if (this.sel >= 0) {
      const b = this.box(this.sel), { lx, ly } = local(b, x, y);
      if (Math.hypot(lx - b.dw / 2, ly - b.dh / 2) <= HANDLE * k) return { i: this.sel, handle: true };
    }
    for (let i = this.stickers.length - 1; i >= 0; i--) {
      const b = this.box(i), { lx, ly } = local(b, x, y), pad = 6 * k;
      if (Math.abs(lx) <= b.dw / 2 + pad && Math.abs(ly) <= b.dh / 2 + pad) return { i, handle: false };
    }
    return null;
  }
  _pointer(phase, pt) {
    const W = this.sketch.w, H = this.sketch.h;
    if (phase === 'hover') {
      const hh = this.hit(pt.x, pt.y);
      this.sketch.liveC.style.cursor = hh ? (hh.handle ? 'nwse-resize' : 'move') : 'default';
      return;
    }
    if (phase === 'down') {
      const hh = this.hit(pt.x, pt.y);
      if (!hh) { this.select(-1); return; }
      if (hh.i !== this.sel) this.select(hh.i);
      const st = this.stickers[hh.i], b = this.box(hh.i);
      this.drag = { i: hh.i, handle: hh.handle, x0: pt.x, y0: pt.y, sx: st.x, sy: st.y, w0: st.w, d0: Math.hypot(pt.x - b.cx, pt.y - b.cy) || 1, before: this.stickers.map(s => cloneSticker(s)), moved: false };
      return;
    }
    const d = this.drag;
    if (!d) return;
    if (phase === 'move') {
      const st = this.stickers[d.i];
      if (Math.hypot(pt.x - d.x0, pt.y - d.y0) > 2) d.moved = true;
      if (d.handle) {
        const b = this.box(d.i);
        st.w = Math.max(0.02, Math.min(4, d.w0 * Math.hypot(pt.x - b.cx, pt.y - b.cy) / d.d0));
      } else {
        st.x = Math.max(-0.5, Math.min(1.5, d.sx + (pt.x - d.x0) / W));
        st.y = Math.max(-0.5, Math.min(1.5, d.sy + (pt.y - d.y0) / H));
      }
      this.redraw();
      return;
    }
    this.drag = null;
    if (phase === 'cancel') { this.panel().stickers = d.before; this.redraw(); return; }
    if (d.moved) this.onCommit(d.handle ? 'Resize sticker' : 'Move sticker', d.before);
  }

  /** Change the selected sticker with fn(sticker, list) as one undo step. */
  edit(label, fn) {
    if (this.sel < 0) return;
    const before = this.stickers.map(s => cloneSticker(s));
    const r = fn(this.stickers[this.sel], this.stickers);
    if (typeof r === 'number') this.sel = r;
    this.redraw();
    this.onCommit(label, before);
    this.onSelect && this.onSelect(this.sel);
  }

  /** The bar of buttons for the selected sticker. */
  bar() {
    const n = () => this.stickers.length;
    const b = (icon, label, fn, extra = {}) => h('button', { class: 'opt', 'aria-label': label, title: label, onclick: fn, ...extra }, icon);
    return h('div', { class: 'opts sticker-bar' },
      h('span', { class: 'opt-hint' }, this.stickers[this.sel]?.name || ''),
      b('−', 'Smaller', () => this.edit('Resize sticker', st => { st.w = Math.max(0.02, st.w / 1.2); })),
      b('+', 'Bigger', () => this.edit('Resize sticker', st => { st.w = Math.min(4, st.w * 1.2); })),
      b('⇋', 'Flip', () => this.edit('Flip sticker', st => { st.flip = !st.flip; })),
      b('⟳', 'Turn 15°', () => this.edit('Turn sticker', st => { st.rot = (st.rot + 15) % 360; })),
      b('⬆', 'Bring to front', () => this.edit('Bring to front', (st, list) => { list.splice(this.sel, 1); list.push(st); return n() - 1; }), { disabled: this.sel === n() - 1 }),
      b('⬇', 'Send to back', () => this.edit('Send to back', (st, list) => { list.splice(this.sel, 1); list.unshift(st); return 0; }), { disabled: this.sel === 0 }),
      b('⧉', 'Copy', () => this.edit('Copy sticker', (st, list) => { const c = cloneSticker(st, { newId: true }); c.x = Math.min(1.5, c.x + 0.04); c.y = Math.min(1.5, c.y + 0.04); list.push(c); return list.length - 1; }), { disabled: n() >= 12 }),
      b('🗑️', 'Delete sticker', () => this.edit('Delete sticker', (st, list) => { list.splice(this.sel, 1); return -1; })));
  }
}
