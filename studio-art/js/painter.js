// The painting engine: one canvas per layer at full size, a composite of the visible layers, and strokes
// made of soft round dabs. A stroke is painted into its own buffer and laid onto the layer at the brush's
// opacity, so going over the same spot in one stroke never builds past it (like real markers), while
// separate strokes do build up. Undo entries keep only the changed rectangle.
import { dabFor, dabsAlong, smoothPoint, floodFill, hexToRgb } from './model.js';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2d = (c, read = false) => c.getContext('2d', read ? { willReadFrequently: true } : undefined);

/* ---------- dab sprites ---------- */
const sprites = new Map();
/** A round dab of colour `hex`, hardness h (0..1), drawn at `px` pixels (cached). */
function dabSprite(hex, h, px) {
  const size = px <= 24 ? 32 : px <= 96 ? 128 : 256;
  const key = `${hex}|${Math.round(h * 20)}|${size}`;
  let c = sprites.get(key);
  if (c) return c;
  c = mk(size, size);
  const g = ctx2d(c), r = size / 2, [R, G, B] = hexToRgb(hex);
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  const inner = Math.min(0.98, Math.max(0, h));
  grad.addColorStop(0, `rgba(${R},${G},${B},1)`);
  grad.addColorStop(inner, `rgba(${R},${G},${B},1)`);
  if (h < 1) grad.addColorStop(inner + (1 - inner) * 0.5, `rgba(${R},${G},${B},${0.5 * (1 - h) + 0.1})`);
  grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
  g.fillStyle = grad; g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.fill();
  if (sprites.size > 64) sprites.delete(sprites.keys().next().value);
  sprites.set(key, c);
  return c;
}

export class Painter {
  constructor(doc) {
    this.doc = doc; this.w = doc.w; this.h = doc.h;
    this.canvases = new Map(); // layer id → canvas
    this.comp = mk(this.w, this.h); this.cg = ctx2d(this.comp, true);
    this.below = mk(this.w, this.h); this.bg = ctx2d(this.below);
    this.buf = mk(this.w, this.h); this.bufg = ctx2d(this.buf);   // the stroke being painted
    this.tmp = mk(this.w, this.h); this.tg = ctx2d(this.tmp);     // active layer + stroke, for display
    this.backup = mk(this.w, this.h); this.backg = ctx2d(this.backup); // the active layer before the stroke (undo)
    this.stroke = null;
    this.dirtyLayers = new Set();
    this.onChange = null; // (rect | null) → the view redraws
  }

  async load(decode) {
    for (const l of this.doc.layers) {
      const c = mk(this.w, this.h);
      if (l.data) { const img = await decode(l.data); if (img) ctx2d(c).drawImage(img, 0, 0, this.w, this.h); }
      this.canvases.set(l.id, c);
    }
    this.rebuild();
  }
  layer(id = this.doc.active) { return this.doc.layers.find(l => l.id === id); }
  canvasOf(id = this.doc.active) {
    let c = this.canvases.get(id);
    if (!c) { c = mk(this.w, this.h); this.canvases.set(id, c); }
    return c;
  }
  activeIndex() { return this.doc.layers.findIndex(l => l.id === this.doc.active); }

  /** Re-make the "below the active layer" cache and the whole composite (after layer changes). */
  rebuild() {
    const g = this.bg, ai = this.activeIndex();
    g.save(); g.clearRect(0, 0, this.w, this.h);
    if (this.doc.paper) { g.fillStyle = this.doc.paper; g.fillRect(0, 0, this.w, this.h); }
    this.doc.layers.slice(0, ai).forEach(l => this._drawLayer(g, l, this.canvasOf(l.id)));
    g.restore();
    this.composeRect(0, 0, this.w, this.h);
  }
  _drawLayer(g, l, src, x = 0, y = 0, w = this.w, h = this.h) {
    if (!l.visible || l.opacity <= 0) return;
    g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend;
    g.drawImage(src, x, y, w, h, x, y, w, h);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  /** Re-make part of the composite: below cache + active layer (with the live stroke) + layers above. */
  composeRect(x, y, w, h) {
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
    w = Math.min(this.w - x, Math.ceil(w)); h = Math.min(this.h - y, Math.ceil(h));
    if (w <= 0 || h <= 0) return;
    const g = this.cg, ai = this.activeIndex(), act = this.doc.layers[ai];
    g.save();
    g.clearRect(x, y, w, h);
    g.drawImage(this.below, x, y, w, h, x, y, w, h);
    if (act) {
      let src = this.canvasOf(act.id);
      if (this.stroke) { this._applyStroke(this.tg, src, x, y, w, h, true); src = this.tmp; }
      this._drawLayer(g, act, src, x, y, w, h);
    }
    this.doc.layers.slice(ai + 1).forEach(l => this._drawLayer(g, l, this.canvasOf(l.id), x, y, w, h));
    g.restore();
    this.onChange && this.onChange({ x, y, w, h });
  }

  /** Layer pixels + the stroke buffer at the brush opacity, into g (a copy for display, or the layer itself). */
  _applyStroke(g, layerCanvas, x, y, w, h, copy) {
    const s = this.stroke;
    if (copy) { g.clearRect(x, y, w, h); g.drawImage(layerCanvas, x, y, w, h, x, y, w, h); }
    g.save();
    g.globalAlpha = s.opacity;
    g.globalCompositeOperation = s.erase ? 'destination-out' : s.alphaLock ? 'source-atop' : 'source-over';
    g.drawImage(this.buf, x, y, w, h, x, y, w, h);
    g.restore();
  }

  /* ---------- strokes ---------- */

  /** settings: { brush, size, opacity, color, alphaLock }. pt: { x, y, p } in painting pixels. */
  begin(pt, settings, pointerType = 'mouse') {
    const l = this.layer();
    if (!l || l.locked || !l.visible) return false;
    const b = settings.brush;
    this.stroke = {
      brush: b, size: settings.size, opacity: b.erase ? 1 : settings.opacity * b.opacity, color: settings.color,
      erase: !!b.erase, alphaLock: !!l.alphaLock, pen: pointerType === 'pen',
      last: null, raw: null, carry: 0, travelled: 0,
      x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, seed: 1,
    };
    this.bufg.clearRect(0, 0, this.w, this.h);
    this.backg.clearRect(0, 0, this.w, this.h);
    this.backg.drawImage(this.canvasOf(l.id), 0, 0);
    this.move(pt, true);
    return true;
  }
  move(pt, first = false) {
    const s = this.stroke; if (!s) return;
    const p = s.pen ? Math.max(0.02, pt.p) : 1;
    const raw = { x: pt.x, y: pt.y, p };
    s.raw = raw;
    const sm = smoothPoint(s.last, raw, s.brush.smoothing ?? 0);
    if (first || !s.last) { this._dabs([sm]); s.last = sm; return; }
    this._segment(sm);
  }
  _segment(to) {
    const s = this.stroke;
    const spacing = Math.max(0.5, s.size * (s.brush.spacing || 0.1));
    const { dabs, carry } = dabsAlong(s.last, to, spacing * Math.max(0.3, (s.pen ? 0.4 + 0.6 * to.p : 1)), s.carry);
    s.travelled += Math.hypot(to.x - s.last.x, to.y - s.last.y);
    s.carry = carry; s.last = to;
    if (dabs.length) this._dabs(dabs);
  }
  _dabs(list) {
    const s = this.stroke, g = this.bufg, b = s.brush;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const d of list) {
      // Ink tapers in over the first stretch of a stroke when there's no pen pressure to do it.
      const taper = b.taper && !s.pen ? Math.min(1, 0.25 + s.travelled / (s.size * 4)) : 1;
      const { size, flow } = dabFor(b, s, d.p, taper);
      s.seed = (s.seed * 16807) % 2147483647;
      const grain = b.grain ? 1 - b.grain * ((s.seed % 1000) / 1000) : 1;
      const spr = dabSprite(s.erase ? '#000000' : s.color, b.hardness, size);
      g.globalAlpha = Math.min(1, flow * grain);
      const r = size / 2;
      g.drawImage(spr, d.x - r, d.y - r, size, size);
      x0 = Math.min(x0, d.x - r); y0 = Math.min(y0, d.y - r); x1 = Math.max(x1, d.x + r); y1 = Math.max(y1, d.y + r);
    }
    g.globalAlpha = 1;
    s.x0 = Math.min(s.x0, x0); s.y0 = Math.min(s.y0, y0); s.x1 = Math.max(s.x1, x1); s.y1 = Math.max(s.y1, y1);
    this.composeRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
  }
  /** Finish the stroke: lay it onto the layer. Returns an undo entry (or null). */
  end() {
    const s = this.stroke; if (!s) return null;
    // Steadying makes the line trail behind the pointer: catch up to where it was let go, so outlines close.
    if (s.raw && s.last && Math.hypot(s.raw.x - s.last.x, s.raw.y - s.last.y) > 0.5) this._segment({ ...s.raw, p: s.last.p });
    const id = this.doc.active, c = this.canvasOf(id), g = ctx2d(c, true);
    const x = Math.max(0, Math.floor(s.x0) - 1), y = Math.max(0, Math.floor(s.y0) - 1);
    const w = Math.min(this.w, Math.ceil(s.x1) + 2) - x, h = Math.min(this.h, Math.ceil(s.y1) + 2) - y;
    this._applyStroke(g, c, 0, 0, this.w, this.h, false);
    this.stroke = null;
    this.bufg.clearRect(0, 0, this.w, this.h);
    if (w <= 0 || h <= 0) return null;
    const before = ctx2d(this.backup, true).getImageData(x, y, w, h), after = g.getImageData(x, y, w, h);
    this.dirtyLayers.add(id);
    this.composeRect(x, y, w, h);
    return this.pixelEntry(s.erase ? 'Erase' : 'Paint', id, x, y, before, after);
  }
  cancel() {
    if (!this.stroke) return;
    const s = this.stroke; this.stroke = null;
    this.bufg.clearRect(0, 0, this.w, this.h);
    if (isFinite(s.x0)) this.composeRect(s.x0 - 2, s.y0 - 2, s.x1 - s.x0 + 4, s.y1 - s.y0 + 4);
  }

  /** An undo entry that puts pixels back on a layer. */
  pixelEntry(label, id, x, y, before, after) {
    const put = img => { const c = this.canvases.get(id); if (!c) return; ctx2d(c, true).putImageData(img, x, y); this.dirtyLayers.add(id); if (id === this.doc.active) this.composeRect(x, y, img.width, img.height); else this.rebuild(); };
    return { label, layer: id, undo: () => put(before), redo: () => put(after) };
  }

  /* ---------- fill and colour picking ---------- */

  /** Paint-bucket fill on the active layer. sampleAll: look at all layers (fill inside line art on another layer). */
  fill(px, py, hex, { tolerance = 32, sampleAll = true, opacity = 1 } = {}) {
    const l = this.layer();
    if (!l || l.locked || !l.visible) return null;
    const id = l.id, c = this.canvasOf(id), g = ctx2d(c, true);
    const target = g.getImageData(0, 0, this.w, this.h);
    const before = new ImageData(new Uint8ClampedArray(target.data), this.w, this.h);
    const sample = sampleAll ? this.cg.getImageData(0, 0, this.w, this.h).data : target.data.slice();
    const [r, gg, b] = hexToRgb(hex);
    const box = floodFill(target.data, sample, this.w, this.h, px, py, [r, gg, b, Math.round(opacity * 255)], tolerance, 1);
    if (!box) return null;
    if (l.alphaLock) for (let i = 3; i < target.data.length; i += 4) target.data[i] = Math.min(target.data[i], before.data[i]);
    g.putImageData(target, 0, 0);
    const x = box.x0, y = box.y0, w = box.x1 - box.x0 + 1, h = box.y1 - box.y0 + 1;
    const crop = img => { const out = new ImageData(w, h); for (let row = 0; row < h; row++) out.data.set(img.data.subarray(((y + row) * this.w + x) * 4, ((y + row) * this.w + x + w) * 4), row * w * 4); return out; };
    this.dirtyLayers.add(id);
    this.composeRect(x, y, w, h);
    return this.pixelEntry('Fill', id, x, y, crop(before), crop(target));
  }
  /** The colour under a point: of everything you see (paper included), or of the active layer. */
  pick(px, py, { sampleAll = true } = {}) {
    const x = Math.max(0, Math.min(this.w - 1, Math.floor(px))), y = Math.max(0, Math.min(this.h - 1, Math.floor(py)));
    const d = (sampleAll ? this.cg : ctx2d(this.canvasOf(), true)).getImageData(x, y, 1, 1).data;
    return d[3] === 0 ? null : '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  /* ---------- whole-layer helpers ---------- */
  clearLayer(id = this.doc.active) {
    const c = this.canvasOf(id), g = ctx2d(c, true);
    const before = g.getImageData(0, 0, this.w, this.h);
    g.clearRect(0, 0, this.w, this.h);
    this.dirtyLayers.add(id); this.rebuild();
    return this.pixelEntry('Clear layer', id, 0, 0, before, g.getImageData(0, 0, this.w, this.h));
  }
  /** Draw an image onto a layer (imports), scaled to fit and centred. */
  placeImage(img, id = this.doc.active, mode = 'contain') {
    const c = this.canvasOf(id), g = ctx2d(c, true);
    const before = g.getImageData(0, 0, this.w, this.h);
    const k = mode === 'cover' ? Math.max(this.w / img.width, this.h / img.height) : Math.min(1, Math.min(this.w / img.width, this.h / img.height));
    const w = img.width * k, h = img.height * k;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (this.w - w) / 2, (this.h - h) / 2, w, h);
    this.dirtyLayers.add(id); this.rebuild();
    return this.pixelEntry('Add picture', id, 0, 0, before, g.getImageData(0, 0, this.w, this.h));
  }
  /** Merge layer `id` down onto the one below it. Returns { lower, before } for undo, or null. */
  mergeDown(id) {
    const i = this.doc.layers.findIndex(l => l.id === id);
    if (i <= 0) return null;
    const up = this.doc.layers[i], low = this.doc.layers[i - 1];
    const lc = this.canvasOf(low.id), g = ctx2d(lc, true);
    const before = g.getImageData(0, 0, this.w, this.h);
    this._drawLayer(g, { ...up, visible: true }, this.canvasOf(up.id));
    this.dirtyLayers.add(low.id);
    return { lower: low.id, before, after: g.getImageData(0, 0, this.w, this.h) };
  }
  /** The finished picture (all visible layers on the paper) as a canvas, optionally scaled. */
  flatten(scale = 1, { paper = true } = {}) {
    const c = mk(Math.max(1, Math.round(this.w * scale)), Math.max(1, Math.round(this.h * scale))), g = ctx2d(c);
    g.imageSmoothingQuality = 'high';
    if (paper && this.doc.paper) { g.fillStyle = this.doc.paper; g.fillRect(0, 0, c.width, c.height); }
    g.save(); g.scale(scale, scale);
    for (const l of this.doc.layers) this._drawLayer(g, l, this.canvasOf(l.id));
    g.restore();
    return c;
  }
  layerBlob(id) { return new Promise(res => this.canvasOf(id).toBlob(res, 'image/png')); }
  isEmpty(id) {
    const d = ctx2d(this.canvasOf(id), true).getImageData(0, 0, this.w, this.h).data;
    for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
    return true;
  }
}
