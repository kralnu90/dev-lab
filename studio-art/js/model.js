// Studio Art documents, brushes, colour maths and the fill. Pure functions (no DOM), so Node can test them.
//
// A painting is { id, name, w, h, paper (colour | null = see-through), layers: [layer], active (layer id),
//   created, modified }. A layer is { id, name, visible, opacity (0..1), blend, locked, alphaLock, data (PNG Blob | null) }.
// Layer pixels live in canvases while a painting is open; `data` is the saved copy.

export const PRESETS = [
  { id: 'hd', label: 'Wide HD', w: 1920, h: 1080, sub: 'Concept art, backgrounds' },
  { id: 'tall', label: 'Tall', w: 1080, h: 1920, sub: 'Phone screens, posters' },
  { id: 'square', label: 'Square', w: 2048, h: 2048, sub: 'Characters, covers' },
  { id: 'small', label: 'Small', w: 1024, h: 1024, sub: 'Quick sketches, icons' },
  { id: 'a4', label: 'A4 page', w: 2480, h: 3508, sub: 'Print at 300 dpi' },
];
export const MAX_SIDE = 4096;
export const MAX_PIXELS = 16_777_216;     // 4096 × 4096
export const LAYER_BUDGET = 72_000_000;   // layers × pixels: keeps memory to roughly 300 MB
export const MAX_LAYERS = 30;
export const PAPERS = ['#ffffff', '#f4ecd8', '#e8e8e8', '#7d7f87', '#2a2c38', '#000000'];

export const BLENDS = [
  { id: 'source-over', label: 'Normal' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'soft-light', label: 'Soft light' },
  { id: 'color-dodge', label: 'Colour dodge (glow)' },
  { id: 'color', label: 'Colour' },
  { id: 'luminosity', label: 'Luminosity' },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const isBlob = v => !!v && typeof v === 'object' && typeof v.arrayBuffer === 'function' && typeof v.size === 'number';
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** How many layers a painting of this size may have (memory budget, at least 3). */
export const maxLayersFor = (w, h) => clamp(Math.floor(LAYER_BUDGET / (w * h)), 3, MAX_LAYERS);

/** A valid size: whole pixels, each side 16..4096, at most 16 MP (scaled down to fit, keeping the shape). */
export function cleanSize(w, h) {
  w = Math.round(clamp(num(w, 1920), 16, MAX_SIDE)); h = Math.round(clamp(num(h, 1080), 16, MAX_SIDE));
  if (w * h > MAX_PIXELS) { const k = Math.sqrt(MAX_PIXELS / (w * h)); w = Math.floor(w * k); h = Math.floor(h * k); }
  return { w, h };
}

export function newLayer(name = 'Layer', o = {}) {
  return { id: uid(), name: str(name, 40) || 'Layer', visible: true, opacity: 1, blend: 'source-over', locked: false, alphaLock: false, data: null, ...o };
}

export function newPainting({ name = 'Untitled painting', w = 1920, h = 1080, paper = '#ffffff' } = {}) {
  const s = cleanSize(w, h), now = Date.now();
  const sketch = newLayer('Sketch');
  return { id: uid(), name: str(name, 60) || 'Untitled painting', w: s.w, h: s.h, paper: paper === null ? null : cleanColor(paper, '#ffffff'), layers: [sketch], active: sketch.id, created: now, modified: now };
}

export function cleanLayer(l) {
  const r = l && typeof l === 'object' ? l : {};
  return {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : uid(),
    name: str(r.name, 40).trim() || 'Layer',
    visible: r.visible !== false,
    opacity: Math.round(clamp(num(r.opacity, 1), 0, 1) * 100) / 100,
    blend: BLENDS.some(b => b.id === r.blend) ? r.blend : 'source-over',
    locked: !!r.locked, alphaLock: !!r.alphaLock,
    data: isBlob(r.data) ? r.data : null,
  };
}

/** Make anything that claims to be a painting safe to use (old saves, imported files, damaged data). */
export function normalizePainting(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const s = cleanSize(r.w, r.h), now = Date.now();
  let layers = (Array.isArray(r.layers) ? r.layers : []).map(cleanLayer).slice(0, maxLayersFor(s.w, s.h));
  if (!layers.length) layers = [newLayer('Sketch')];
  const seen = new Set();
  for (const l of layers) { while (seen.has(l.id)) l.id = uid(); seen.add(l.id); }
  return {
    id: typeof r.id === 'string' && r.id ? r.id : uid(),
    name: str(r.name, 60).trim() || 'Untitled painting',
    w: s.w, h: s.h,
    paper: r.paper === null ? null : cleanColor(r.paper, '#ffffff'),
    layers, active: layers.some(l => l.id === r.active) ? r.active : layers[layers.length - 1].id,
    created: Number.isFinite(r.created) ? r.created : now,
    modified: Number.isFinite(r.modified) ? r.modified : now,
  };
}

/* ---------- colour ---------- */

export function cleanColor(c, d = '#000000') {
  if (typeof c !== 'string') return d;
  let s = c.trim().toLowerCase();
  if (/^#?[0-9a-f]{3}$/.test(s)) s = '#' + s.replace('#', '').split('').map(x => x + x).join('');
  if (/^#?[0-9a-f]{6}$/.test(s)) return s.startsWith('#') ? s : '#' + s;
  return d;
}
export function hexToRgb(hex) {
  const n = parseInt(cleanColor(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');

/** h 0..360, s and v 0..1 → [r, g, b] 0..255. */
export function hsvToRgb(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255].map(Math.round);
}
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, mx ? d / mx : 0, mx];
}
export const hsvToHex = (h, s, v) => rgbToHex(...hsvToRgb(h, s, v));
export const hexToHsv = hex => rgbToHsv(...hexToRgb(hex));

/** A starter palette for concept art: values, skin, foliage, sky, warm and cool accents. */
export const SWATCHES = ['#000000', '#3a3a40', '#7d7f87', '#c4c6cc', '#ffffff', '#5b3a29', '#a8714a', '#f2c6a0', '#2f5d3a', '#6fa356', '#2f6fb3', '#9cc9f0', '#b3242f', '#ff8a3d', '#ffd23f', '#7c5cff'];
export const MAX_RECENT = 12;
export function addRecent(list, hex) {
  const c = cleanColor(hex);
  return [c, ...(list || []).filter(x => x !== c)].slice(0, MAX_RECENT);
}

/* ---------- brushes ---------- */

/**
 * Brush presets. size (px at full pressure), hardness (0 soft .. 1 hard edge), flow (paint per dab),
 * opacity (most a single stroke can build to), spacing (dab gap as a fraction of the size),
 * pressureSize / pressureFlow (how much pen pressure changes them), smoothing (0..1 steadying),
 * erase (rubs out instead of painting), taper (thin at the ends when there's no pressure), jitter.
 */
export const BRUSHES = [
  { id: 'pencil', label: 'Pencil', icon: '✏️', size: 6, hardness: 0.8, flow: 0.9, opacity: 0.9, spacing: 0.12, pressureSize: 0.6, pressureFlow: 0.5, smoothing: 0.15, grain: 0.35 },
  { id: 'ink', label: 'Ink pen', icon: '🖋️', size: 10, hardness: 1, flow: 1, opacity: 1, spacing: 0.08, pressureSize: 1, pressureFlow: 0, smoothing: 0.45, taper: true },
  { id: 'marker', label: 'Marker', icon: '🖍️', size: 28, hardness: 0.9, flow: 1, opacity: 0.55, spacing: 0.08, pressureSize: 0.2, pressureFlow: 0, smoothing: 0.2 },
  { id: 'paint', label: 'Paint', icon: '🖌️', size: 40, hardness: 0.6, flow: 0.35, opacity: 1, spacing: 0.1, pressureSize: 0.5, pressureFlow: 0.6, smoothing: 0.25 },
  { id: 'airbrush', label: 'Airbrush', icon: '💨', size: 120, hardness: 0, flow: 0.06, opacity: 1, spacing: 0.08, pressureSize: 0, pressureFlow: 1, smoothing: 0.2 },
  { id: 'eraser', label: 'Eraser', icon: '🧽', size: 40, hardness: 0.85, flow: 1, opacity: 1, spacing: 0.1, pressureSize: 0.4, pressureFlow: 0, smoothing: 0.15, erase: true },
  { id: 'soft-eraser', label: 'Soft eraser', icon: '☁️', size: 120, hardness: 0, flow: 0.15, opacity: 1, spacing: 0.08, pressureSize: 0, pressureFlow: 1, smoothing: 0.15, erase: true },
];
export const brushById = id => BRUSHES.find(b => b.id === id) || BRUSHES[0];
export const SIZE_MIN = 1, SIZE_MAX = 500;

/** Size and flow of one dab for pen pressure p (0..1); taper (0..1) thins stroke ends. */
export function dabFor(brush, { size, opacity }, p, taper = 1) {
  const ps = brush.pressureSize ?? 0, pf = brush.pressureFlow ?? 0;
  const s = Math.max(0.5, size * (1 - ps + ps * p) * taper);
  const f = clamp(brush.flow * (1 - pf + pf * p), 0.005, 1);
  return { size: s, flow: f, opacity: clamp(opacity, 0.01, 1) };
}

/**
 * Dab positions along a segment from a to b (each { x, y, p }), continuing from `carry` (distance already
 * travelled since the last dab). Returns { dabs: [{ x, y, p }], carry }.
 */
export function dabsAlong(a, b, spacingPx, carry = 0) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), out = [];
  const step = Math.max(0.25, spacingPx);
  let d = step - carry;
  while (d <= len) {
    const t = len ? d / len : 0;
    out.push({ x: a.x + dx * t, y: a.y + dy * t, p: a.p + (b.p - a.p) * t });
    d += step;
  }
  return { dabs: out, carry: len - (d - step) };
}

/** Steadying: each new point moves only part of the way towards the pointer (more smoothing = slower follow). */
export function smoothPoint(prev, pt, smoothing) {
  if (!prev) return { ...pt };
  const k = 1 - clamp(smoothing, 0, 0.95);
  return { x: prev.x + (pt.x - prev.x) * k, y: prev.y + (pt.y - prev.y) * k, p: prev.p + (pt.p - prev.p) * Math.min(1, k * 1.5) };
}

/* ---------- fill (paint bucket) ---------- */

/**
 * Flood fill on RGBA bytes. Pixels "like" the one at (x, y) – within `tolerance` (0..255, on the biggest
 * channel difference, alpha included) of it in `sample` – are filled with rgba on `target`. Returns the
 * changed bounding box { x0, y0, x1, y1 } or null. sample and target may be the same array.
 * `grow` spreads the fill a few pixels so it tucks under anti-aliased line edges.
 */
export function floodFill(target, sample, w, h, x, y, rgba, tolerance = 32, grow = 1) {
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  const i0 = (y * w + x) * 4;
  const sr = sample[i0], sg = sample[i0 + 1], sb = sample[i0 + 2], sa = sample[i0 + 3];
  const like = i => {
    const a = sample[i + 3];
    if (sa === 0 && a === 0) return true;
    return Math.max(Math.abs(sample[i] - sr), Math.abs(sample[i + 1] - sg), Math.abs(sample[i + 2] - sb), Math.abs(a - sa)) <= tolerance;
  };
  const mask = new Uint8Array(w * h);
  const stack = [x, y];
  let x0 = x, x1 = x, y0 = y, y1 = y;
  while (stack.length) {
    const cy = stack.pop(), cx0 = stack.pop();
    let lx = cx0;
    while (lx >= 0 && !mask[cy * w + lx] && like((cy * w + lx) * 4)) lx--;
    lx++;
    let rx = cx0;
    while (rx < w && !mask[cy * w + rx] && like((cy * w + rx) * 4)) rx++;
    rx--;
    if (rx < lx) continue;
    for (let i = lx; i <= rx; i++) mask[cy * w + i] = 1;
    x0 = Math.min(x0, lx); x1 = Math.max(x1, rx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
    for (const ny of [cy - 1, cy + 1]) {
      if (ny < 0 || ny >= h) continue;
      let i = lx;
      while (i <= rx) {
        while (i <= rx && (mask[ny * w + i] || !like((ny * w + i) * 4))) i++;
        if (i > rx) break;
        stack.push(i, ny);
        while (i <= rx && !mask[ny * w + i] && like((ny * w + i) * 4)) i++;
      }
    }
  }
  // Grow the area so the fill slips under the soft edge of the lines around it.
  let m = mask;
  for (let g = 0; g < grow; g++) {
    const n = m.slice();
    for (let yy = Math.max(0, y0 - 1); yy <= Math.min(h - 1, y1 + 1); yy++) for (let xx = Math.max(0, x0 - 1); xx <= Math.min(w - 1, x1 + 1); xx++) {
      const k = yy * w + xx;
      if (m[k]) continue;
      if ((xx > 0 && m[k - 1]) || (xx < w - 1 && m[k + 1]) || (yy > 0 && m[k - w]) || (yy < h - 1 && m[k + w])) n[k] = 1;
    }
    m = n; x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
  }
  const [r, g, b, a] = rgba;
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
    const k = yy * w + xx;
    if (!m[k]) continue;
    const o = k * 4;
    // Paint "over" what is there, so filling under a soft edge blends instead of leaving a halo.
    const da = target[o + 3] / 255, fa = a / 255, oa = fa + da * (1 - fa);
    if (oa <= 0) continue;
    target[o] = Math.round((r * fa + target[o] * da * (1 - fa)) / oa);
    target[o + 1] = Math.round((g * fa + target[o + 1] * da * (1 - fa)) / oa);
    target[o + 2] = Math.round((b * fa + target[o + 2] * da * (1 - fa)) / oa);
    target[o + 3] = Math.round(oa * 255);
  }
  return { x0, y0, x1, y1 };
}

/* ---------- view ---------- */

export const ZOOM_MIN = 0.05, ZOOM_MAX = 32;
/** Zoom and offset that fit a w×h painting inside a vw×vh view with a margin. */
export function fitView(w, h, vw, vh, margin = 24) {
  const z = clamp(Math.min((vw - margin * 2) / w, (vh - margin * 2) / h), ZOOM_MIN, ZOOM_MAX);
  return { zoom: z, x: (vw - w * z) / 2, y: (vh - h * z) / 2 };
}
/** Zoom by factor k keeping the screen point (sx, sy) over the same spot of the painting. */
export function zoomAt(view, k, sx, sy) {
  const z = clamp(view.zoom * k, ZOOM_MIN, ZOOM_MAX), r = z / view.zoom;
  return { zoom: z, x: sx - (sx - view.x) * r, y: sy - (sy - view.y) * r };
}
export const toPainting = (view, sx, sy) => ({ x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom });

/* ---------- files ---------- */

export const FILE_EXT = '.studioart.json';
export const fileBase = name => (String(name || 'painting').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'painting').slice(0, 50);

/** The editable data for a `painting` asset; encode(blob) → data URL (async). */
export async function toAssetData(p, encode) {
  const layers = [];
  for (const l of p.layers) layers.push({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, locked: l.locked, alphaLock: l.alphaLock, image: l.data ? await encode(l.data) : null });
  return { width: p.w, height: p.h, paper: p.paper, active: p.active, layers };
}
export async function fromAsset(json, decode) {
  const asset = json && typeof json === 'object' ? json : null;
  if (!asset) throw new Error('That is not a Studio Art file.');
  if (asset.kdl && asset.type && asset.type !== 'painting') throw new Error(`That is a ${asset.type} file, not a painting. Open it in the tool that made it.`);
  const d = asset.kdl ? asset.data : asset;
  if (!d || !Array.isArray(d.layers)) throw new Error('That is not a Studio Art file.');
  const layers = [];
  for (const l of d.layers) layers.push({ ...l, data: typeof (l && l.image) === 'string' && l.image.startsWith('data:image/') ? await decode(l.image) : null });
  const p = normalizePainting({ name: asset.name || d.name, w: d.width, h: d.height, paper: d.paper, active: d.active, layers });
  p.id = uid();
  return p;
}
