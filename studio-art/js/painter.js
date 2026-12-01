// The painting engine: one canvas per layer at full size, a composite of the visible layers, and strokes
// made of soft round dabs. A stroke is painted into its own buffer and laid onto the layer at the brush's
// opacity, so going over the same spot in one stroke never builds past it (like real markers), while
// separate strokes do build up. Undo entries keep only the changed rectangle.
import { dabFor, dabsAlong, smoothPoint, floodFill, hexToRgb, mirrors, adjustPixels, polysBox, transformCorners } from './model.js';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2d = (c, read = false) => c.getContext('2d', read ? { willReadFrequently: true } : undefined);

/* ---------- dab sprites ---------- */
const sprites = new Map();
let noise = null;
/** A tile of random speckles, used to give charcoal its grain. */
function noiseTile() {
  if (noise) return noise;
  noise = mk(128, 128);
  const g = ctx2d(noise), img = g.createImageData(128, 128);
  let seed = 12345;
  for (let i = 0; i < img.data.length; i += 4) { seed = (seed * 16807) % 2147483647; const v = seed % 1000 / 1000; img.data[i + 3] = v > 0.45 ? Math.round(255 * Math.min(1, (v - 0.45) * 2.4)) : 0; }
  g.putImageData(img, 0, 0);
  return noise;
}
/** A round dab of colour `hex`, hardness h (0..1), drawn at `px` pixels (cached); `texture` adds grain. */
function dabSprite(hex, h, px, texture = 0) {
  const size = px <= 24 ? 32 : px <= 96 ? 128 : 256;
  const key = `${hex}|${Math.round(h * 20)}|${size}|${Math.round(texture * 10)}`;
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
  if (texture > 0) {
    // Knock random speckles out of the dab: a mix of the plain dab and the speckled one.
    const t = mk(size, size), tg = ctx2d(t);
    tg.drawImage(c, 0, 0); tg.globalCompositeOperation = 'destination-in';
    tg.fillStyle = tg.createPattern(noiseTile(), 'repeat'); tg.fillRect(0, 0, size, size);
    g.globalCompositeOperation = 'destination-out'; g.globalAlpha = texture; g.drawImage(c, 0, 0);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(t, 0, 0);
  }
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
    this.mbuf = mk(this.w, this.h); this.mg = ctx2d(this.mbuf);   // the stroke buffer clipped to the selection
    this.stroke = null;
    this.symmetry = 'off';
    this.sel = null;        // { polys, mask (canvas), box } – painting only happens inside it
    this.floating = null;   // pixels being moved / scaled / turned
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
      if (this.stroke && !this.stroke.smudge) { this._applyStroke(this.tg, src, x, y, w, h, true); src = this.tmp; }
      else if (this.floating) { this._withFloating(src, x, y, w, h); src = this.tmp; }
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
    g.drawImage(this._clipped(this.buf, x, y, w, h), x, y, w, h, x, y, w, h);
    g.restore();
  }
  /** src limited to the selection (or src itself when nothing is selected). */
  _clipped(src, x, y, w, h) {
    if (!this.sel) return src;
    const m = this.mg;
    m.save(); m.clearRect(x, y, w, h); m.drawImage(src, x, y, w, h, x, y, w, h);
    m.globalCompositeOperation = 'destination-in'; m.drawImage(this.sel.mask, x, y, w, h, x, y, w, h); m.restore();
    return this.mbuf;
  }

  /* ---------- strokes ---------- */

  /** settings: { brush, size, opacity, color, alphaLock }. pt: { x, y, p } in painting pixels. */
  begin(pt, settings, pointerType = 'mouse') {
    const l = this.layer();
    if (!l || l.locked || !l.visible) return false;
    const b = settings.brush;
    this.stroke = {
      brush: b, size: settings.size, opacity: b.erase ? 1 : settings.opacity * b.opacity, color: settings.color,
      erase: !!b.erase, alphaLock: !!l.alphaLock, pen: pointerType === 'pen', smudge: !!b.smudge, carryC: null,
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
    // Symmetry: every dab is repeated in its mirror positions.
    if (this.symmetry !== 'off' && !s.smudge) list = list.flatMap(d => [d, ...mirrors(this.symmetry, d.x, d.y, this.w, this.h).map(m => ({ ...d, ...m, mirror: true }))]);
    for (const d of list) {
      // Ink tapers in over the first stretch of a stroke when there's no pen pressure to do it.
      const taper = b.taper && !s.pen ? Math.min(1, 0.25 + s.travelled / (s.size * 4)) : 1;
      const { size, flow } = dabFor(b, s, d.p, taper);
      s.seed = (s.seed * 16807) % 2147483647;
      const grain = b.grain ? 1 - b.grain * ((s.seed % 1000) / 1000) : 1;
      const r = size / 2;
      if (s.smudge) { this._smudgeDab(d, size, flow); x0 = Math.min(x0, d.x - r); y0 = Math.min(y0, d.y - r); x1 = Math.max(x1, d.x + r); y1 = Math.max(y1, d.y + r); continue; }
      const spr = dabSprite(s.erase ? '#000000' : s.color, b.hardness, size, b.texture || 0);
      g.globalAlpha = Math.min(1, flow * grain);
      const jx = b.jitter ? (((s.seed >> 3) % 100) / 100 - 0.5) * size * b.jitter : 0, jy = b.jitter ? (((s.seed >> 9) % 100) / 100 - 0.5) * size * b.jitter : 0;
      if (b.flat || b.texture) {
        // Flat nib (calligraphy) at a fixed angle, or textured dabs turned at random so the grain doesn't repeat.
        g.save(); g.translate(d.x + jx, d.y + jy);
        g.rotate(b.flat ? (d.mirror ? -1 : 1) * (b.angle || 45) * Math.PI / 180 : (s.seed % 628) / 100);
        if (b.flat) g.scale(1, b.flat);
        g.drawImage(spr, -r, -r, size, size); g.restore();
      } else g.drawImage(spr, d.x - r, d.y - r, size, size);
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
    if (!s.smudge) this._applyStroke(g, c, 0, 0, this.w, this.h, false);
    this.stroke = null;
    this.bufg.clearRect(0, 0, this.w, this.h);
    if (w <= 0 || h <= 0) return null;
    const before = ctx2d(this.backup, true).getImageData(x, y, w, h), after = g.getImageData(x, y, w, h);
    this.dirtyLayers.add(id);
    this.composeRect(x, y, w, h);
    return this.pixelEntry(s.label || (s.erase ? 'Erase' : s.smudge ? 'Smudge' : 'Paint'), id, x, y, before, after);
  }
  cancel() {
    if (!this.stroke) return;
    const s = this.stroke; this.stroke = null;
    if (s.smudge) ctx2d(this.canvasOf(), true).drawImage(this.backup, 0, 0);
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
    const mask = this._maskBytes();
    if (mask) for (let i = 0; i < mask.length; i++) {
      // Outside the selection nothing changes; on its soft edge the fill fades.
      const m = mask[i] / 255; if (m === 1) continue; const o = i * 4;
      for (let k = 0; k < 4; k++) target.data[o + k] = before.data[o + k] + (target.data[o + k] - before.data[o + k]) * m;
    }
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

/* ---------- part 2: smudge, shapes and gradients, selections, transform, adjustments ---------- */
Object.assign(Painter.prototype, {
  /** Smudge: pick up the paint under the brush and drag it along, a little at a time. */
  _smudgeDab(d, size, flow) {
    const s = this.stroke, S = Math.max(2, Math.round(size)), x = Math.round(d.x - S / 2), y = Math.round(d.y - S / 2);
    const layer = this.canvasOf();
    if (!s.carryC || s.carryC.width !== S) { s.carryC = mk(S, S); s.patch = mk(S, S); ctx2d(s.carryC).drawImage(layer, x, y, S, S, 0, 0, S, S); return; }
    const cg = ctx2d(s.carryC), pg = ctx2d(s.patch);
    // What gets laid down: the carried paint, faded at the edge of the round brush.
    pg.globalCompositeOperation = 'copy'; pg.drawImage(s.carryC, 0, 0);
    pg.globalCompositeOperation = 'destination-in'; pg.globalAlpha = Math.min(1, flow * (s.brush.smudge ?? 0.8));
    pg.drawImage(dabSprite('#000000', s.brush.hardness, S), 0, 0, S, S);
    pg.globalAlpha = 1; pg.globalCompositeOperation = 'source-over';
    if (this.sel) { pg.globalCompositeOperation = 'destination-in'; pg.drawImage(this.sel.mask, x, y, S, S, 0, 0, S, S); pg.globalCompositeOperation = 'source-over'; }
    // Pick up some of what is here before painting over it.
    cg.globalAlpha = 1 - (s.brush.smudge ?? 0.8); cg.drawImage(layer, x, y, S, S, 0, 0, S, S); cg.globalAlpha = 1;
    const lg = ctx2d(layer);
    lg.save(); if (s.alphaLock) lg.globalCompositeOperation = 'source-atop'; lg.drawImage(s.patch, x, y); lg.restore();
  },

  /** Start a shape or gradient: drawn into the stroke buffer by fn(g), laid on like a stroke. */
  beginBuffer(opacity, { erase = false, label = 'Shape' } = {}) {
    const l = this.layer();
    if (!l || l.locked || !l.visible) return false;
    this.stroke = { buffer: true, opacity, erase, alphaLock: !!l.alphaLock, label, x0: 0, y0: 0, x1: this.w, y1: this.h, brush: {} };
    this.bufg.clearRect(0, 0, this.w, this.h);
    this.backg.clearRect(0, 0, this.w, this.h); this.backg.drawImage(this.canvasOf(l.id), 0, 0);
    return true;
  },
  drawBuffer(fn, box = null) {
    if (!this.stroke) return;
    const g = this.bufg;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, this.w, this.h); fn(g); g.restore();
    if (this.symmetry !== 'off') {
      const once = mk(this.w, this.h); ctx2d(once).drawImage(this.buf, 0, 0);
      const flips = { vertical: [[-1, 1]], horizontal: [[1, -1]], both: [[-1, 1], [1, -1], [-1, -1]] }[this.symmetry];
      for (const [fx, fy] of flips) { g.save(); g.translate(fx < 0 ? this.w : 0, fy < 0 ? this.h : 0); g.scale(fx, fy); g.drawImage(once, 0, 0); g.restore(); }
    }
    const b = this.symmetry === 'off' && box ? box : { x: 0, y: 0, w: this.w, h: this.h };
    const old = this.stroke.last || b;
    this.stroke.last = b;
    const x0 = Math.min(b.x, old.x), y0 = Math.min(b.y, old.y), x1 = Math.max(b.x + b.w, old.x + old.w), y1 = Math.max(b.y + b.h, old.y + old.h);
    Object.assign(this.stroke, { x0: Math.min(this.stroke.x0, x0), y0: Math.min(this.stroke.y0, y0) });
    this.composeRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4);
  },
  commitBuffer() {
    const s = this.stroke; if (!s || !s.buffer) return null;
    s.x0 = 0; s.y0 = 0; s.x1 = this.w; s.y1 = this.h;
    // Only the area that actually changed goes into the undo entry.
    const box = this._alphaBox(this.buf);
    if (!box) { this.cancel(); return null; }
    Object.assign(s, { x0: box.x, y0: box.y, x1: box.x + box.w, y1: box.y + box.h, raw: null });
    return this.end();
  },
  _alphaBox(c) {
    const d = ctx2d(c, true).getImageData(0, 0, this.w, this.h).data;
    let x0 = this.w, y0 = this.h, x1 = -1, y1 = -1;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (d[(y * this.w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  },

  /* selections */
  /** polys: [[{x, y}…]…] filled even-odd (so a rectangle around the whole picture plus a shape = everything but it). */
  setSelection(polys) {
    if (!polys || !polys.length) { this.sel = null; this.composeRect(0, 0, this.w, this.h); return null; }
    const box = polysBox(polys, this.w, this.h);
    if (!box) { this.sel = null; return null; }
    const mask = mk(this.w, this.h), g = ctx2d(mask, true);
    g.fillStyle = '#fff'; g.beginPath();
    for (const poly of polys) { poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); }
    g.fill('evenodd');
    this.sel = { polys, mask, box };
    return this.sel;
  },
  selectAll() { return this.setSelection([[{ x: 0, y: 0 }, { x: this.w, y: 0 }, { x: this.w, y: this.h }, { x: 0, y: this.h }]]); },
  invertSelection() {
    const all = [{ x: 0, y: 0 }, { x: this.w, y: 0 }, { x: this.w, y: this.h }, { x: 0, y: this.h }];
    return this.setSelection(this.sel ? [all, ...this.sel.polys] : [all]);
  },
  _maskBytes() { if (!this.sel) return null; const d = ctx2d(this.sel.mask, true).getImageData(0, 0, this.w, this.h).data, m = new Uint8Array(this.w * this.h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3]; return m; },

  /** The selected pixels of the active layer as a canvas the size of the selection's box (for copy). */
  copySelection() {
    const box = this.sel ? this.sel.box : { x: 0, y: 0, w: this.w, h: this.h };
    const c = mk(box.w, box.h), g = ctx2d(c);
    g.drawImage(this.canvasOf(), box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    if (this.sel) { g.globalCompositeOperation = 'destination-in'; g.drawImage(this.sel.mask, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h); }
    return { canvas: c, box };
  },
  /** Rub out what is selected on the active layer. */
  clearSelected() {
    const l = this.layer(); if (!l || l.locked) return null;
    const box = this.sel ? this.sel.box : { x: 0, y: 0, w: this.w, h: this.h };
    const g = ctx2d(this.canvasOf(), true), before = g.getImageData(box.x, box.y, box.w, box.h);
    g.save(); g.globalCompositeOperation = 'destination-out';
    if (this.sel) g.drawImage(this.sel.mask, 0, 0); else g.fillRect(0, 0, this.w, this.h);
    g.restore();
    this.dirtyLayers.add(l.id); this.composeRect(box.x, box.y, box.w, box.h);
    return this.pixelEntry('Delete', l.id, box.x, box.y, before, g.getImageData(box.x, box.y, box.w, box.h));
  },

  /* transform */
  /** Lift the selected pixels (or the whole layer) so they can be moved, scaled, turned and flipped. */
  lift() {
    const l = this.layer(); if (!l || l.locked || !l.visible || this.floating) return false;
    const { canvas, box } = this.copySelection();
    this.backg.clearRect(0, 0, this.w, this.h); this.backg.drawImage(this.canvasOf(), 0, 0);
    const g = ctx2d(this.canvasOf());
    g.save(); g.globalCompositeOperation = 'destination-out';
    if (this.sel) g.drawImage(this.sel.mask, 0, 0); else g.clearRect(0, 0, this.w, this.h);
    g.restore();
    this.floating = { canvas, box, t: { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 }, polys: this.sel ? this.sel.polys : null };
    this.composeRect(0, 0, this.w, this.h);
    return true;
  },
  /** Put pixels on the stage: a new floating picture (used by paste). */
  float(canvas, box) {
    this.backg.clearRect(0, 0, this.w, this.h); this.backg.drawImage(this.canvasOf(), 0, 0);
    this.floating = { canvas, box, t: { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 }, polys: null };
    this.composeRect(0, 0, this.w, this.h);
  },
  setTransform(t) { if (!this.floating) return; Object.assign(this.floating.t, t); this.composeRect(0, 0, this.w, this.h); },
  _drawFloating(g) {
    const f = this.floating, b = f.box, t = f.t;
    g.save();
    g.translate(b.x + b.w / 2 + t.dx, b.y + b.h / 2 + t.dy); g.rotate(t.rot); g.scale(t.sx, t.sy);
    g.imageSmoothingQuality = 'high';
    g.drawImage(f.canvas, -b.w / 2, -b.h / 2);
    g.restore();
  },
  _withFloating(src, x, y, w, h) {
    const g = this.tg;
    g.save(); g.clearRect(x, y, w, h); g.drawImage(src, x, y, w, h, x, y, w, h);
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    this._drawFloating(g); g.restore();
  },
  /** Finish moving: the pixels land on the layer; the selection moves with them. Returns an undo entry. */
  commitFloating(label = 'Transform') {
    const f = this.floating; if (!f) return null;
    const id = this.doc.active, g = ctx2d(this.canvasOf(), true);
    this._drawFloating(g);
    this.floating = null;
    const corners = transformCorners(f.box, f.t);
    const nb = polysBox([corners, [{ x: f.box.x, y: f.box.y }, { x: f.box.x + f.box.w, y: f.box.y + f.box.h }]], this.w, this.h);
    if (f.polys) {
      const b = f.box, t = f.t, cx = b.x + b.w / 2, cy = b.y + b.h / 2, c = Math.cos(t.rot), s = Math.sin(t.rot);
      this.setSelection(f.polys.map(poly => poly.map(p => { const X = (p.x - cx) * t.sx, Y = (p.y - cy) * t.sy; return { x: cx + t.dx + X * c - Y * s, y: cy + t.dy + X * s + Y * c }; })));
    } else if (this.sel) this.setSelection(null);
    this.dirtyLayers.add(id);
    this.composeRect(0, 0, this.w, this.h);
    if (!nb) return null;
    const before = ctx2d(this.backup, true).getImageData(nb.x, nb.y, nb.w, nb.h), after = g.getImageData(nb.x, nb.y, nb.w, nb.h);
    return this.pixelEntry(label, id, nb.x, nb.y, before, after);
  },
  cancelFloating() {
    if (!this.floating) return;
    const g = ctx2d(this.canvasOf());
    g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(this.backup, 0, 0); g.restore();
    this.floating = null; this.composeRect(0, 0, this.w, this.h);
  },

  /* colour adjustments */
  startAdjust() {
    const g = ctx2d(this.canvasOf(), true);
    this.adj = { orig: g.getImageData(0, 0, this.w, this.h), work: g.createImageData(this.w, this.h), mask: this._maskBytes(), id: this.doc.active };
  },
  previewAdjust(params) {
    const a = this.adj; if (!a) return;
    adjustPixels(a.orig.data, a.work.data, params, a.mask);
    ctx2d(this.canvasOf(a.id), true).putImageData(a.work, 0, 0);
    this.composeRect(0, 0, this.w, this.h);
  },
  commitAdjust() {
    const a = this.adj; if (!a) return null; this.adj = null;
    this.dirtyLayers.add(a.id);
    return this.pixelEntry('Adjust colours', a.id, 0, 0, a.orig, ctx2d(this.canvasOf(a.id), true).getImageData(0, 0, this.w, this.h));
  },
  cancelAdjust() {
    const a = this.adj; if (!a) return; this.adj = null;
    ctx2d(this.canvasOf(a.id), true).putImageData(a.orig, 0, 0); this.composeRect(0, 0, this.w, this.h);
  },
});
