// The painting engine: one canvas per layer at full size, a composite of the visible layers, and strokes
// made of soft round dabs. A stroke is painted into its own buffer and laid onto the layer at the brush's
// opacity, so going over the same spot in one stroke never builds past it (like real markers), while
// separate strokes do build up. Undo entries keep only the changed rectangle.
import { shadeRGB, blurRGBA, dabFor, dabsAlong, smoothPoint, floodFill, floodRegion, colourRegion, hexToRgb, hexToHsv, hsvToHex, mirrors, adjustPixels, polysBox, transformCorners } from './model.js';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2d = (c, read = false) => c.getContext('2d', read ? { willReadFrequently: true } : undefined);

/* ---------- blur: canvas filters where the browser has them (Chrome, Edge, Firefox), else JavaScript (Safari) ---------- */
let filterOK = null;
export function canvasFilters() {
  if (filterOK === null) {
    try { const c = mk(8, 8), g = ctx2d(c, true); g.filter = 'blur(2px)'; g.fillStyle = '#fff'; g.fillRect(4, 4, 1, 1); filterOK = g.getImageData(3, 4, 1, 1).data[3] > 0; }
    catch (e) { filterOK = false; }
  }
  return filterOK;
}
export function forceNoFilters(v = true) { filterOK = v ? false : null; } // tests: try the JavaScript path
/** A W × H canvas holding the region (X, Y, W, H) of src, blurred (standard deviation sigma px). */
export function blurRegion(src, X, Y, W, H, sigma, { alphaOnly = false } = {}) {
  const c = mk(Math.max(1, W), Math.max(1, H)), g = ctx2d(c, true);
  if (canvasFilters()) { g.filter = `blur(${sigma}px)`; g.drawImage(src, X, Y, W, H, 0, 0, W, H); g.filter = 'none'; return c; }
  g.drawImage(src, X, Y, W, H, 0, 0, W, H);
  const img = g.getImageData(0, 0, c.width, c.height);
  blurRGBA(img.data, c.width, c.height, sigma, { alphaOnly });
  g.putImageData(img, 0, 0);
  return c;
}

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
  if (sprites.size > 160) sprites.delete(sprites.keys().next().value);
  sprites.set(key, c);
  return c;
}

/* ---------- shaped stamps (v0.19) ---------- */
/** Seeded random numbers, so a shape always looks the same. */
const rng = seed => () => { seed = (seed * 16807) % 2147483647; return (seed % 100000) / 100000; };
const SHAPES = {
  // Each draws white shapes into a size × size box (centre r, r); the stamp is then tinted.
  square: (g, S) => { g.fillRect(S * 0.08, S * 0.08, S * 0.84, S * 0.84); },
  dots: (g, S, r) => { const R = rng(7); for (let i = 0; i < 70; i++) { const a = R() * Math.PI * 2, d = Math.sqrt(R()) * r * 0.95, rr = S * (0.006 + R() * 0.018); g.globalAlpha = 0.4 + R() * 0.6; g.beginPath(); g.arc(r + Math.cos(a) * d, r + Math.sin(a) * d, rr, 0, Math.PI * 2); g.fill(); } },
  splat: (g, S, r) => {
    const R = rng(11); g.beginPath();
    for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI * 2, d = r * (0.32 + R() * 0.14); i ? g.lineTo(r + Math.cos(a) * d, r + Math.sin(a) * d) : g.moveTo(r + Math.cos(a) * d, r + Math.sin(a) * d); }
    g.fill();
    for (let i = 0; i < 14; i++) { const a = R() * Math.PI * 2, d = r * (0.5 + R() * 0.45), rr = r * (0.03 + R() * 0.08); g.beginPath(); g.arc(r + Math.cos(a) * d, r + Math.sin(a) * d, rr, 0, Math.PI * 2); g.fill(); }
  },
  leaf: (g, S, r) => {
    g.beginPath(); g.moveTo(S * 0.06, r);
    g.bezierCurveTo(S * 0.3, r - S * 0.3, S * 0.7, r - S * 0.26, S * 0.96, r);
    g.bezierCurveTo(S * 0.7, r + S * 0.26, S * 0.3, r + S * 0.3, S * 0.06, r); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.45; g.lineWidth = S * 0.025;
    g.beginPath(); g.moveTo(S * 0.1, r); g.lineTo(S * 0.86, r); g.stroke();
  },
  blade: (g, S, r) => {
    // points right from the middle: the base sits on the stroke, the tip reaches out
    g.beginPath(); g.moveTo(r, r - S * 0.05);
    g.quadraticCurveTo(S * 0.78, r - S * 0.04, S * 0.99, r + S * 0.02);
    g.quadraticCurveTo(S * 0.78, r + S * 0.02, r, r + S * 0.05); g.closePath(); g.fill();
  },
  bristle: (g, S, r) => {
    // a row of hairs across the brush (the stroke drags them into streaks)
    const R = rng(5);
    for (let i = 0; i < 22; i++) { const y = r + (R() - 0.5) * S * 0.92, rr = S * (0.012 + R() * 0.03); g.globalAlpha = 0.35 + R() * 0.65; g.beginPath(); g.ellipse(r + (R() - 0.5) * S * 0.12, y, rr * 1.6, rr, 0, 0, Math.PI * 2); g.fill(); }
  },
  hatch: (g, S) => { g.lineWidth = S * 0.035; g.lineCap = 'round'; for (let i = 0; i < 5; i++) { const x = S * (0.18 + i * 0.16); g.beginPath(); g.moveTo(x, S * 0.12); g.lineTo(x, S * 0.88); g.stroke(); } },
  cloud: (g, S, r) => {
    const R = rng(3);
    for (let i = 0; i < 9; i++) {
      const a = R() * Math.PI * 2, d = r * R() * 0.45, rr = r * (0.3 + R() * 0.25), x = r + Math.cos(a) * d, y = r + Math.sin(a) * d * 0.7;
      const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(0.6, 'rgba(255,255,255,.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
    }
  },
  star: (g, S, r) => {
    const gr = g.createRadialGradient(r, r, 0, r, r, r * 0.5); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S); g.fillStyle = '#fff';
    for (const [w, l] of [[0.07, 1], [0.04, 0.6]]) for (let k = 0; k < 2; k++) {
      g.save(); g.translate(r, r); g.rotate(k * Math.PI / 2 + (l < 1 ? Math.PI / 4 : 0));
      g.beginPath(); g.moveTo(-r * l, 0); g.lineTo(0, -S * w); g.lineTo(r * l, 0); g.lineTo(0, S * w); g.closePath(); g.fill(); g.restore();
    }
  },
};
/** A shaped stamp of colour `hex` (cached). 'glow' is a hot centre fading out; 'wet' is a round dab with a rim. */
function stampSprite(shape, hex, px, { hardness = 1, texture = 0 } = {}) {
  const S = px <= 24 ? 48 : px <= 96 ? 128 : 256;
  const key = `s:${shape}|${hex}|${S}|${Math.round(texture * 10)}|${Math.round(hardness * 10)}`;
  let c = sprites.get(key);
  if (c) return c;
  c = mk(S, S);
  const g = ctx2d(c), r = S / 2, [R, G, B] = hexToRgb(hex);
  if (shape === 'glow') {
    const gr = g.createRadialGradient(r, r, 0, r, r, r);
    const hot = `rgb(${Math.round(R + (255 - R) * 0.75)},${Math.round(G + (255 - G) * 0.75)},${Math.round(B + (255 - B) * 0.75)})`;
    gr.addColorStop(0, hot); gr.addColorStop(0.22, hot); gr.addColorStop(0.32, `rgba(${R},${G},${B},1)`); gr.addColorStop(0.55, `rgba(${R},${G},${B},.35)`); gr.addColorStop(1, `rgba(${R},${G},${B},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  } else {
    g.fillStyle = '#fff'; g.strokeStyle = '#fff';
    (SHAPES[shape] || SHAPES.square)(g, S, r);
    g.globalCompositeOperation = 'source-in'; g.globalAlpha = 1; g.fillStyle = hex; g.fillRect(0, 0, S, S);
  }
  if (texture > 0) { g.globalCompositeOperation = 'destination-out'; g.globalAlpha = texture * 0.8; g.fillStyle = g.createPattern(noiseTile(), 'repeat'); g.fillRect(0, 0, S, S); }
  if (sprites.size > 160) sprites.delete(sprites.keys().next().value);
  sprites.set(key, c);
  return c;
}
/** A colour nudged by up to `amount` (hue ±40°, strength and lightness ±25%); `t` (0..1) picks how. */
function wobble(hex, amount, t1, t2) {
  const [hh, ss, vv] = hexToHsv(hex);
  return hsvToHex(hh + (t1 - 0.5) * 80 * amount, Math.max(0, Math.min(1, ss + (t2 - 0.5) * 0.5 * amount)), Math.max(0, Math.min(1, vv + (t1 + t2 - 1) * 0.5 * amount)));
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
    this.animHide = null;   // animation: layer ids that are frames other than the one shown
    this.onion = [];        // animation: [{ canvas, alpha }] onion skins drawn under the frame being painted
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
    if (!l.visible || l.opacity <= 0 || (this.animHide && this.animHide.has(l.id))) return;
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
    for (const o of this.onion) { g.globalAlpha = o.alpha; g.drawImage(o.canvas, x * o.k, y * o.k, w * o.k, h * o.k, x, y, w, h); g.globalAlpha = 1; }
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
    if (s.shade) { this._applyShade(g, x, y, w, h); return; }
    g.save();
    g.globalAlpha = s.opacity;
    g.globalCompositeOperation = s.erase ? 'destination-out' : s.alphaLock ? 'source-atop' : s.glow ? 'lighter' : 'source-over';
    let src = this._clipped(this.buf, x, y, w, h);
    if (s.wet) src = this._wetEdges(src, x, y, w, h, s.wet, Math.max(1.5, s.size * 0.07));
    g.drawImage(src, x, y, w, h, x, y, w, h);
    g.restore();
  }
  /**
   * Shading brushes: the stroke is a mask. Under it, the paint as it was when
   * the stroke began is swapped for a lighter (or darker) version of itself,
   * blended in by the mask and the brush opacity. Empty areas stay empty.
   */
  _applyShade(g, x, y, w, h) {
    const s = this.stroke;
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
    w = Math.min(this.w - x, Math.ceil(w)); h = Math.min(this.h - y, Math.ceil(h));
    if (w <= 0 || h <= 0) return;
    this._shadeTiles(x, y, w, h);
    const t = this.shadeTmp || (this.shadeTmp = mk(this.w, this.h)), tg = ctx2d(t, true);
    tg.save();
    tg.clearRect(x, y, w, h);
    tg.drawImage(this.shadeCanvas, x, y, w, h, x, y, w, h);
    tg.globalCompositeOperation = 'destination-in';
    tg.drawImage(this._clipped(this.buf, x, y, w, h), x, y, w, h, x, y, w, h);
    tg.restore();
    g.save();
    g.globalAlpha = s.opacity;
    g.globalCompositeOperation = 'source-atop';
    g.drawImage(t, x, y, w, h, x, y, w, h);
    g.restore();
  }
  /** Work out the shaded version of the layer (as it was at the start of the stroke), 64 px tiles at a time. */
  _shadeTiles(x, y, w, h) {
    const sh = this.stroke.shade, T = 64;
    const c = this.shadeCanvas && this.shadeCanvas.width === this.w && this.shadeCanvas.height === this.h ? this.shadeCanvas : (this.shadeCanvas = mk(this.w, this.h));
    const cg = ctx2d(c, true), bg = ctx2d(this.backup, true);
    if (!sh.tiles.size) cg.clearRect(0, 0, this.w, this.h);
    const cache = sh.cache || (sh.cache = new Map());
    for (let ty = Math.floor(y / T); ty <= Math.floor((y + h - 1) / T); ty++) for (let tx = Math.floor(x / T); tx <= Math.floor((x + w - 1) / T); tx++) {
      const key = ty * 100000 + tx;
      if (sh.tiles.has(key)) continue;
      sh.tiles.add(key);
      const X = tx * T, Y = ty * T, W = Math.min(T, this.w - X), H = Math.min(T, this.h - Y);
      if (W <= 0 || H <= 0) continue;
      const img = bg.getImageData(X, Y, W, H), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
        let v = cache.get(k);
        if (v === undefined) { const [r, gg, b] = shadeRGB(d[i], d[i + 1], d[i + 2], sh.dir, sh.shift); v = (r << 16) | (gg << 8) | b; cache.set(k, v); }
        d[i] = v >> 16; d[i + 1] = (v >> 8) & 255; d[i + 2] = v & 255;
      }
      cg.putImageData(img, X, Y);
    }
  }
  /**
   * Watercolour edges: the middle of the stroke gets lighter and its rim darker (where the stroke's alpha is
   * higher than a blurred copy of itself). Two scratch canvases, made the first time a wet brush is used.
   */
  _wetEdges(src, x, y, w, h, wet, blur) {
    if (!this.wet1) this.wet1 = mk(this.w, this.h);
    const pad = Math.ceil(blur * 3), X = Math.max(0, x - pad), Y = Math.max(0, y - pad), W = Math.min(this.w, x + w + pad) - X, H = Math.min(this.h, y + h + pad) - Y;
    if (W <= 0 || H <= 0) return src;
    const img = ctx2d(src, true).getImageData(X, Y, W, H), d = img.data, n = W * H;
    // 1. the paint pools: a soft stroke becomes a flat wash with a fairly crisp edge
    const pool = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) { const a = d[i * 4 + 3] / 255; pool[i * 4 + 3] = Math.max(0, Math.min(1, (a - 0.06) / 0.22)) * 255; }
    // 2. pigment gathers at the edge: the pool minus a blurred copy of itself leaves a band along the rim
    const bl = blurRGBA(pool.slice(), W, H, blur, { alphaOnly: true });
    for (let i = 0; i < n; i++) {
      const o = i * 4, S = pool[o + 3] / 255, rim = S * Math.max(0, 1 - bl[o + 3] / 255);
      const body = S * (1 - wet * 0.55), edge = Math.min(1, rim * wet * 2.2);
      d[o + 3] = (1 - (1 - body) * (1 - edge)) * 255;
    }
    const o = ctx2d(this.wet1);
    o.clearRect(X, Y, W, H); o.putImageData(img, X, Y);
    return this.wet1;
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
      shade: b.shade && !b.erase ? { dir: b.shade, shift: b.hueShift ?? 0.5, tiles: new Set() } : null,
      glow: !!b.glow && !b.erase, wet: b.erase ? 0 : b.wet || 0, dir: 0, start: { x: pt.x, y: pt.y },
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
    if (Math.hypot(to.x - s.last.x, to.y - s.last.y) > 0.3) s.dir = Math.atan2(to.y - s.last.y, to.x - s.last.x);
    s.carry = carry; s.last = to;
    if (dabs.length) this._dabs(dabs);
  }
  _dabs(list) {
    const s = this.stroke, g = this.bufg, b = s.brush;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    // Symmetry: every dab is repeated in its mirror positions.
    const fancy = !!(b.shape || b.scatter || (b.count || 1) > 1 || b.sizeJitter || b.angleJitter || b.colorJitter || b.follow);
    if (fancy) list = list.map(d => ({ ...d, dir: s.dir }));
    if (this.symmetry !== 'off' && !s.smudge) list = list.flatMap(d => [d, ...mirrors(this.symmetry, d.x, d.y, this.w, this.h).map((m, k) => {
      // which way a mirrored dab faces: left–right flips, top–bottom flips, both turns it round
      const kind = this.symmetry === 'both' ? ['v', 'h', 'vh'][k] : this.symmetry === 'vertical' ? 'v' : 'h';
      const dir = d.dir == null ? d.dir : kind === 'v' ? Math.PI - d.dir : kind === 'h' ? -d.dir : d.dir + Math.PI;
      return { ...d, ...m, mirror: true, mirrorKind: kind, dir };
    })]);
    if (fancy) {
      for (const d of list) {
        const taper = b.taper && !s.pen ? Math.min(1, 0.25 + s.travelled / (s.size * 4)) : 1;
        const { size, flow } = dabFor(b, s, d.p, taper);
        const R = () => { s.seed = (s.seed * 16807) % 2147483647; return (s.seed % 100000) / 100000; };
        for (let k = 0, n = Math.max(1, Math.round(b.count || 1)); k < n; k++) {
          const sz = Math.max(0.5, size * (1 - (b.sizeJitter || 0) * R()));
          const sa = R() * Math.PI * 2, sd = Math.sqrt(R()) * (b.scatter || 0) * size;
          const x = d.x + Math.cos(sa) * sd, y = d.y + Math.sin(sa) * sd;
          let ang = (b.angle || 0) * Math.PI / 180;
          if (d.mirror && b.angle) ang = d.mirrorKind === 'v' ? Math.PI - ang : d.mirrorKind === 'h' ? -ang : ang + Math.PI;
          if (b.follow) ang = d.dir || 0;
          ang += (R() - 0.5) * 2 * Math.PI * (b.angleJitter || 0);
          const col = s.erase ? '#000000' : b.colorJitter ? wobble(s.color, b.colorJitter, Math.round(R() * 7) / 7, Math.round(R() * 7) / 7) : s.color;
          const spr = b.shape ? stampSprite(b.shape, col, sz, { hardness: b.hardness, texture: b.texture || 0 }) : dabSprite(col, b.hardness, sz, b.texture || 0);
          g.globalAlpha = Math.min(1, flow);
          g.save(); g.translate(x, y); g.rotate(ang);
          if (b.shape === 'glow') g.globalCompositeOperation = 'lighten'; // keeps the white-hot cores from being covered by the next dab's halo
          g.drawImage(spr, -sz / 2, -sz / 2, sz, sz); g.restore();
          const rr = sz / 2 + 1;
          x0 = Math.min(x0, x - rr); y0 = Math.min(y0, y - rr); x1 = Math.max(x1, x + rr); y1 = Math.max(y1, y + rr);
        }
      }
      g.globalAlpha = 1;
      s.x0 = Math.min(s.x0, x0); s.y0 = Math.min(s.y0, y0); s.x1 = Math.max(s.x1, x1); s.y1 = Math.max(s.y1, y1);
      const pad = s.wet ? Math.ceil(s.size * 0.4) + 2 : 1;
      this.composeRect(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad);
      return;
    }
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
    const pad = s.wet ? Math.ceil(s.size * 0.4) + 2 : 1;
    this.composeRect(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad);
  }
  /** Finish the stroke: lay it onto the layer. Returns an undo entry (or null). */
  end() {
    const s = this.stroke; if (!s) return null;
    // Steadying makes the line trail behind the pointer: catch up to where it was let go, so outlines close.
    if (s.raw && s.last && Math.hypot(s.raw.x - s.last.x, s.raw.y - s.last.y) > 0.5) this._segment({ ...s.raw, p: s.last.p });
    const id = this.doc.active, c = this.canvasOf(id), g = ctx2d(c, true);
    const x = Math.max(0, Math.floor(s.x0) - 1), y = Math.max(0, Math.floor(s.y0) - 1);
    const w = Math.min(this.w, Math.ceil(s.x1) + 2) - x, h = Math.min(this.h, Math.ceil(s.y1) + 2) - y;
    if (s.shade) { if (w > 0 && h > 0) this._applyStroke(g, c, x, y, w, h, false); } // only the stroke's box needs shading
    else if (!s.smudge) this._applyStroke(g, c, 0, 0, this.w, this.h, false);
    this.stroke = null;
    this.bufg.clearRect(0, 0, this.w, this.h);
    if (w <= 0 || h <= 0) return null;
    const before = ctx2d(this.backup, true).getImageData(x, y, w, h), after = g.getImageData(x, y, w, h);
    this.dirtyLayers.add(id);
    this.composeRect(x, y, w, h);
    return this.pixelEntry(s.label || (s.erase ? 'Erase' : s.smudge ? 'Smudge' : s.shade ? (s.shade.dir > 0 ? 'Lighten' : 'Darken') : 'Paint'), id, x, y, before, after);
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
    // The lower layer's opacity goes into its pixels first (the merged layer is then 100%), so the upper
    // layer isn't faded by it.
    if (low.opacity < 1) {
      const keep = mk(this.w, this.h); ctx2d(keep).putImageData(before, 0, 0);
      g.clearRect(0, 0, this.w, this.h); g.globalAlpha = low.opacity; g.drawImage(keep, 0, 0); g.globalAlpha = 1;
    }
    this._mergeInto(g, up);
    this.dirtyLayers.add(low.id);
    return { lower: low.id, before, after: g.getImageData(0, 0, this.w, this.h) };
  }
  /** Draw layer l onto g as it shows (opacity and blend), even when it's hidden for animation playback. */
  _mergeInto(g, l) {
    if (l.opacity <= 0) return;
    g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend;
    g.drawImage(this.canvasOf(l.id), 0, 0);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  /**
   * Merge every visible layer into the lowest visible one (hidden layers are left alone). Returns
   * { keep, merged: [ids gone], before, after } for undo, or null when fewer than 2 layers are showing.
   */
  mergeVisible() {
    const vis = this.doc.layers.filter(l => l.visible);
    if (vis.length < 2) return null;
    const keep = vis[0], kc = this.canvasOf(keep.id), g = ctx2d(kc, true);
    const before = g.getImageData(0, 0, this.w, this.h);
    const out = mk(this.w, this.h), og = ctx2d(out);
    og.globalAlpha = keep.opacity; og.drawImage(kc, 0, 0); og.globalAlpha = 1;
    for (const l of vis.slice(1)) this._mergeInto(og, l);
    g.clearRect(0, 0, this.w, this.h); g.drawImage(out, 0, 0);
    this.dirtyLayers.add(keep.id);
    return { keep: keep.id, merged: vis.slice(1).map(l => l.id), before, after: g.getImageData(0, 0, this.w, this.h) };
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
  /**
   * polys: [[{x,y}…]…] filled even-odd (so a rectangle around the whole picture plus a shape = everything but it).
   * op: 'new' | 'add' | 'subtract' | 'intersect' combines with the selection there is now.
   */
  setSelection(polys, op = 'new') {
    if (!polys || !polys.length) { if (op === 'new') { this.sel = null; this.composeRect(0, 0, this.w, this.h); } return this.sel; }
    const mask = mk(this.w, this.h), g = ctx2d(mask, true);
    g.fillStyle = '#fff'; g.beginPath();
    for (const poly of polys) { poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); }
    g.fill('evenodd');
    if (op === 'new' || !this.sel) {
      if (op === 'subtract') return this.sel; // nothing to take away from
      if (op === 'intersect' && !this.sel) return null;
      const box = polysBox(polys, this.w, this.h);
      if (!box) { this.sel = null; return null; }
      this.sel = { polys, mask, box, outline: polyPath(polys) };
      return this.sel;
    }
    return this.setSelectionMask(mask, op);
  },
  /** A selection from a mask canvas (alpha = how selected), combined with the current one by op. */
  setSelectionMask(mask, op = 'new') {
    let m = mask;
    if (op !== 'new' && this.sel) {
      m = mk(this.w, this.h); const g = ctx2d(m, true);
      g.drawImage(this.sel.mask, 0, 0);
      g.globalCompositeOperation = { add: 'source-over', subtract: 'destination-out', intersect: 'destination-in' }[op] || 'copy';
      g.drawImage(mask, 0, 0);
    } else if (op === 'subtract' || op === 'intersect') return this.sel;
    const box = this._alphaBox(m);
    if (!box) { this.sel = null; this.composeRect(0, 0, this.w, this.h); return null; }
    this.sel = { polys: null, mask: m, box, outline: maskOutline(ctx2d(m, true).getImageData(0, 0, this.w, this.h).data, this.w, this.h) };
    return this.sel;
  },
  selectAll() { return this.setSelection([[{ x: 0, y: 0 }, { x: this.w, y: 0 }, { x: this.w, y: this.h }, { x: 0, y: this.h }]]); },
  invertSelection() {
    const all = [{ x: 0, y: 0 }, { x: this.w, y: 0 }, { x: this.w, y: this.h }, { x: 0, y: this.h }];
    if (this.sel && this.sel.polys) return this.setSelection([all, ...this.sel.polys]);
    if (!this.sel) return this.selectAll();
    const m = mk(this.w, this.h), g = ctx2d(m, true);
    g.fillStyle = '#fff'; g.fillRect(0, 0, this.w, this.h); g.globalCompositeOperation = 'destination-out'; g.drawImage(this.sel.mask, 0, 0);
    return this.setSelectionMask(m);
  },
  /**
   * Magic wand: the area like the colour under (px, py). contiguous = only the connected area, else that colour
   * everywhere. sampleAll looks at the whole picture, else only the active layer.
   */
  wandMask(px, py, { tolerance = 32, sampleAll = true, contiguous = true } = {}) {
    const data = (sampleAll ? this.cg : ctx2d(this.canvasOf(), true)).getImageData(0, 0, this.w, this.h).data;
    const reg = (contiguous ? floodRegion : colourRegion)(data, this.w, this.h, px, py, tolerance);
    if (!reg) return null;
    const m = mk(this.w, this.h), g = ctx2d(m, true), img = g.createImageData(this.w, this.h);
    for (let i = 0; i < reg.mask.length; i++) if (reg.mask[i]) { const o = i * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = img.data[o + 3] = 255; }
    g.putImageData(img, 0, 0);
    return m;
  },
  /** Soften the selection's edge by r pixels (a fade instead of a hard line). */
  featherSelection(r) {
    if (!this.sel || r <= 0) return this.sel;
    const m = blurRegion(this.sel.mask, 0, 0, this.w, this.h, r / 2, { alphaOnly: true });
    const outline = this.sel.outline, box = this._alphaBox(m);
    this.sel = { polys: null, mask: m, box: box || this.sel.box, outline, feather: r };
    return this.sel;
  },
  /** Make the selection bigger (n > 0) or smaller (n < 0) by about |n| pixels. */
  growSelection(n) {
    if (!this.sel || !n) return this.sel;
    const r = Math.abs(n), m = blurRegion(this.sel.mask, 0, 0, this.w, this.h, r / 2, { alphaOnly: true }), g = ctx2d(m, true);
    const img = g.getImageData(0, 0, this.w, this.h), d = img.data, cut = n > 0 ? 6 : 249;
    for (let i = 3; i < d.length; i += 4) { const v = d[i] > cut ? 255 : 0; d[i - 3] = d[i - 2] = d[i - 1] = 255; d[i] = v; }
    g.putImageData(img, 0, 0);
    return this.setSelectionMask(m);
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
    this.floating = { canvas, box, t: { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 }, polys: this.sel ? this.sel.polys : null, mask: this.sel && !this.sel.polys ? this.sel.mask : null };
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
  _drawFloating(g, f = this.floating, src = f.canvas, sx = 0, sy = 0) {
    const b = f.box, t = f.t;
    g.save();
    g.translate(b.x + b.w / 2 + t.dx, b.y + b.h / 2 + t.dy); g.rotate(t.rot); g.scale(t.sx, t.sy);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, sx, sy, b.w, b.h, -b.w / 2, -b.h / 2, b.w, b.h);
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
    } else if (f.mask) {
      // a wand / combined selection: move its mask the same way as the pixels
      const m = mk(this.w, this.h); this._drawFloating(ctx2d(m), f, f.mask, f.box.x, f.box.y); this.setSelectionMask(m);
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
  commitAdjust(label = 'Adjust colours') {
    const a = this.adj; if (!a) return null; this.adj = null;
    this.dirtyLayers.add(a.id);
    return this.pixelEntry(label, a.id, 0, 0, a.orig, ctx2d(this.canvasOf(a.id), true).getImageData(0, 0, this.w, this.h));
  },
  cancelAdjust() {
    const a = this.adj; if (!a) return; this.adj = null;
    ctx2d(this.canvasOf(a.id), true).putImageData(a.orig, 0, 0); this.composeRect(0, 0, this.w, this.h);
  },

  /* ---------- v0.19: filters, straight lines, animation frames ---------- */

  /** Preview a filter on the layer being adjusted (see startAdjust): blur, sharpen, noise, posterise, pixelate, invert. */
  previewFilter(kind, amount) {
    const a = this.adj; if (!a) return;
    const src = a.orig.data, dst = a.work.data, W = this.w, H = this.h;
    const blurred = r => {
      const o = mk(W, H); ctx2d(o).putImageData(a.orig, 0, 0);
      return ctx2d(blurRegion(o, 0, 0, W, H, r), true).getImageData(0, 0, W, H).data;
    };
    if (kind === 'blur') dst.set(blurred(amount));
    else if (kind === 'sharpen') {
      const b = blurred(1.5), k = amount / 50;
      for (let i = 0; i < src.length; i += 4) { for (let c = 0; c < 3; c++) dst[i + c] = src[i + c] + (src[i + c] - b[i + c]) * k; dst[i + 3] = src[i + 3]; }
    } else if (kind === 'noise') {
      let seed = 99;
      for (let i = 0; i < src.length; i += 4) { seed = (seed * 16807) % 2147483647; const n = ((seed % 1000) / 1000 - 0.5) * amount * 2.55; for (let c = 0; c < 3; c++) dst[i + c] = src[i + c] + n; dst[i + 3] = src[i + 3]; }
    } else if (kind === 'posterise') {
      const lv = Math.max(2, Math.round(amount)), st = 255 / (lv - 1);
      for (let i = 0; i < src.length; i += 4) { for (let c = 0; c < 3; c++) dst[i + c] = Math.round(src[i + c] / st) * st; dst[i + 3] = src[i + 3]; }
    } else if (kind === 'pixelate') {
      const n = Math.max(2, Math.round(amount));
      for (let by = 0; by < H; by += n) for (let bx = 0; bx < W; bx += n) {
        let r = 0, g = 0, b = 0, al = 0, cnt = 0;
        for (let y = by; y < Math.min(H, by + n); y++) for (let x = bx; x < Math.min(W, bx + n); x++) { const o = (y * W + x) * 4, A = src[o + 3]; r += src[o] * A; g += src[o + 1] * A; b += src[o + 2] * A; al += A; cnt++; }
        const R = al ? r / al : 0, G = al ? g / al : 0, B = al ? b / al : 0, A = al / cnt;
        for (let y = by; y < Math.min(H, by + n); y++) for (let x = bx; x < Math.min(W, bx + n); x++) { const o = (y * W + x) * 4; dst[o] = R; dst[o + 1] = G; dst[o + 2] = B; dst[o + 3] = A; }
      }
    } else if (kind === 'invert') {
      for (let i = 0; i < src.length; i += 4) { dst[i] = 255 - src[i]; dst[i + 1] = 255 - src[i + 1]; dst[i + 2] = 255 - src[i + 2]; dst[i + 3] = src[i + 3]; }
    } else dst.set(src);
    // keep it inside the selection (soft edges blend), and off locked-alpha areas when "paint inside" is on
    const lay = this.doc.layers.find(l => l.id === a.id);
    if (a.mask || (lay && lay.alphaLock)) for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      const m = a.mask ? a.mask[p] / 255 : 1;
      if (lay && lay.alphaLock) dst[i + 3] = Math.min(dst[i + 3], src[i + 3]);
      if (m < 1) for (let c = 0; c < 4; c++) dst[i + c] = src[i + c] + (dst[i + c] - src[i + c]) * m;
    }
    ctx2d(this.canvasOf(a.id), true).putImageData(a.work, 0, 0);
    this.composeRect(0, 0, W, H);
  },

  /** QuickLine: redraw the stroke so far as a straight line from where it started to `to`. */
  straighten(to) {
    const s = this.stroke; if (!s || s.smudge || s.buffer) return false;
    const old = isFinite(s.x0) ? { x: s.x0, y: s.y0, w: s.x1 - s.x0, h: s.y1 - s.y0 } : null;
    this.bufg.clearRect(0, 0, this.w, this.h);
    if (old) this.composeRect(old.x - 2, old.y - 2, old.w + 4, old.h + 4);
    const a = { x: s.start.x, y: s.start.y, p: s.last ? s.last.p : 1 };
    Object.assign(s, { carry: 0, travelled: 0, last: a, straight: true });
    this._dabs([a]);
    this._segment({ x: to.x, y: to.y, p: a.p });
    s.raw = { x: to.x, y: to.y, p: a.p };
    return true;
  },

  /** Onion skins: [{ id, color, alpha }] → tinted copies of those layers, drawn under the frame being painted. */
  setOnion(list) {
    const k = Math.min(1, 2048 / Math.max(this.w, this.h));
    this.onion = list.map(o => {
      const c = mk(Math.max(1, Math.round(this.w * k)), Math.max(1, Math.round(this.h * k))), g = ctx2d(c);
      g.drawImage(this.canvasOf(o.id), 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'source-in'; g.fillStyle = o.color; g.fillRect(0, 0, c.width, c.height);
      return { canvas: c, alpha: o.alpha, k: c.width / this.w };
    });
  },
  /** One animation frame as a picture: paper, the layers that stay on every frame, and that frame's layer. */
  frameImage(frameId, heldIds, scale = 1, { paper = true } = {}) {
    const c = mk(Math.max(1, Math.round(this.w * scale)), Math.max(1, Math.round(this.h * scale))), g = ctx2d(c);
    g.imageSmoothingQuality = 'high';
    if (paper && this.doc.paper) { g.fillStyle = this.doc.paper; g.fillRect(0, 0, c.width, c.height); }
    const hide = this.animHide; this.animHide = null;
    g.save(); g.scale(scale, scale);
    for (const l of this.doc.layers) if (l.id === frameId || heldIds.includes(l.id)) this._drawLayer(g, l, this.canvasOf(l.id));
    g.restore();
    this.animHide = hide;
    return c;
  },
  /** Put a picture on a layer at (x, y) (backgrounds); returns an undo entry. */
  paintLayer(id, draw) {
    const c = this.canvasOf(id), g = ctx2d(c, true);
    const before = g.getImageData(0, 0, this.w, this.h);
    g.save(); draw(g); g.restore();
    this.dirtyLayers.add(id); this.rebuild();
    return this.pixelEntry('Background', id, 0, 0, before, g.getImageData(0, 0, this.w, this.h));
  },
});

/** A Path2D of polygons (for marching ants). */
function polyPath(polys) {
  const p = new Path2D();
  for (const poly of polys) { poly.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y))); p.closePath(); }
  return p;
}
/** The outline of a mask (alpha ≥ 128 is inside) as pixel-edge lines, joined into runs. */
export function maskOutline(data, w, h) {
  const p = new Path2D(), inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 128;
  for (let y = 0; y <= h; y++) {        // edges between row y-1 and row y
    let run = -1;
    for (let x = 0; x <= w; x++) {
      const edge = x < w && inside(x, y - 1) !== inside(x, y);
      if (edge && run < 0) run = x;
      else if (!edge && run >= 0) { p.moveTo(run, y); p.lineTo(x, y); run = -1; }
    }
  }
  for (let x = 0; x <= w; x++) {        // edges between column x-1 and column x
    let run = -1;
    for (let y = 0; y <= h; y++) {
      const edge = y < h && inside(x - 1, y) !== inside(x, y);
      if (edge && run < 0) run = y;
      else if (!edge && run >= 0) { p.moveTo(x, run); p.lineTo(x, y); run = -1; }
    }
  }
  return p;
}
