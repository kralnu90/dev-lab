import { cleanPersp, cleanAnim } from './assist.js';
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
    ref: isBlob(r.ref) ? r.ref : null, // a reference picture (part 2): kept with the painting, never exported
    thumbs: cleanThumbs(r.thumbs),     // a thumbnail sheet (part 3): { cols, rows } or null
    persp: cleanPersp(r.persp, s.w, s.h), // perspective guides (v0.19) or null
    anim: cleanAnim(r.anim, layers),       // animation settings (v0.19) or null
    created: Number.isFinite(r.created) ? r.created : now,
    modified: Number.isFinite(r.modified) ? r.modified : now,
  };
}

/** A thumbnail sheet layout: 1–4 columns and rows (not 1 × 1), or null. */
export function cleanThumbs(t) {
  if (!t || typeof t !== 'object') return null;
  const cols = Math.round(clamp(num(t.cols, 0), 0, 4)), rows = Math.round(clamp(num(t.rows, 0), 0, 4));
  return cols >= 1 && rows >= 1 && cols * rows > 1 ? { cols, rows } : null;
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
  { id: 'pencil', label: 'Pencil', icon: '✏️', cat: 'sketch', size: 6, hardness: 0.8, flow: 0.9, opacity: 0.9, spacing: 0.12, pressureSize: 0.6, pressureFlow: 0.5, smoothing: 0.15, grain: 0.35 },
  { id: 'ink', label: 'Ink pen', icon: '🖋️', cat: 'ink', size: 10, hardness: 1, flow: 1, opacity: 1, spacing: 0.08, pressureSize: 1, pressureFlow: 0, smoothing: 0.45, taper: true },
  { id: 'marker', label: 'Marker', icon: '🖍️', cat: 'ink', size: 28, hardness: 0.9, flow: 1, opacity: 0.55, spacing: 0.08, pressureSize: 0.2, pressureFlow: 0, smoothing: 0.2 },
  { id: 'paint', label: 'Paint', icon: '🖌️', cat: 'paint', size: 40, hardness: 0.6, flow: 0.35, opacity: 1, spacing: 0.1, pressureSize: 0.5, pressureFlow: 0.6, smoothing: 0.25 },
  { id: 'airbrush', label: 'Airbrush', icon: '💨', cat: 'paint', size: 120, hardness: 0, flow: 0.06, opacity: 1, spacing: 0.08, pressureSize: 0, pressureFlow: 1, smoothing: 0.2 },
  { id: 'charcoal', label: 'Charcoal', icon: '🪨', cat: 'sketch', size: 24, hardness: 0.55, flow: 0.5, opacity: 1, spacing: 0.14, pressureSize: 0.4, pressureFlow: 0.7, smoothing: 0.1, texture: 0.75, jitter: 0.15 },
  { id: 'calligraphy', label: 'Calligraphy', icon: '✒️', cat: 'ink', size: 22, hardness: 1, flow: 1, opacity: 1, spacing: 0.05, pressureSize: 0.6, pressureFlow: 0, smoothing: 0.35, flat: 0.28, angle: 45 },
  { id: 'smudge', label: 'Smudge', icon: '👆', cat: 'paint', size: 50, hardness: 0.3, flow: 0.7, opacity: 1, spacing: 0.12, pressureSize: 0.3, pressureFlow: 0.6, smoothing: 0.2, smudge: 0.8 },
  { id: 'eraser', label: 'Eraser', icon: '🧽', cat: 'erase', size: 40, hardness: 0.85, flow: 1, opacity: 1, spacing: 0.1, pressureSize: 0.4, pressureFlow: 0, smoothing: 0.15, erase: true },
  { id: 'soft-eraser', label: 'Soft eraser', icon: '☁️', cat: 'erase', size: 120, hardness: 0, flow: 0.15, opacity: 1, spacing: 0.08, pressureSize: 0, pressureFlow: 1, smoothing: 0.15, erase: true },
  // v0.19: more presets. Extra keys: shape (stamp), scatter (offset × size), count (stamps per dab),
  // sizeJitter, angleJitter (fraction of a full turn), follow (turn with the stroke), angle (fixed turn, degrees),
  // colorJitter (hue / lightness wobble per stamp), wet (darker wet edges), glow (adds light).
  { id: 'mech', label: 'Fine lead', icon: '📝', cat: 'sketch', size: 3, hardness: 0.9, flow: 0.85, opacity: 0.85, spacing: 0.15, pressureSize: 0.2, pressureFlow: 0.7, smoothing: 0.2, grain: 0.25 },
  { id: 'crayon', label: 'Crayon', icon: '🖍', cat: 'sketch', size: 18, hardness: 0.75, flow: 0.8, opacity: 1, spacing: 0.12, pressureSize: 0.3, pressureFlow: 0.6, smoothing: 0.15, texture: 0.6, jitter: 0.05 },
  { id: 'pastel', label: 'Soft pastel', icon: '🟫', cat: 'sketch', size: 36, hardness: 0.35, flow: 0.45, opacity: 1, spacing: 0.1, pressureSize: 0.3, pressureFlow: 0.8, smoothing: 0.15, texture: 0.85, scatter: 0.08 },
  { id: 'fineliner', label: 'Fineliner', icon: '🖊️', cat: 'ink', size: 5, hardness: 1, flow: 1, opacity: 1, spacing: 0.06, pressureSize: 0, pressureFlow: 0, smoothing: 0.5 },
  { id: 'gpen', label: 'Comic G-pen', icon: '✍️', cat: 'ink', size: 14, hardness: 1, flow: 1, opacity: 1, spacing: 0.05, pressureSize: 1, pressureFlow: 0, smoothing: 0.55, taper: true, minSize: 0.04 },
  { id: 'brushpen', label: 'Brush pen', icon: '🖌', cat: 'ink', size: 24, hardness: 0.85, flow: 1, opacity: 1, spacing: 0.06, pressureSize: 0.9, pressureFlow: 0.2, smoothing: 0.4, taper: true },
  { id: 'oil', label: 'Oil bristles', icon: '🧈', cat: 'paint', size: 46, hardness: 0.9, flow: 0.55, opacity: 1, spacing: 0.06, pressureSize: 0.4, pressureFlow: 0.5, smoothing: 0.25, shape: 'bristle', follow: true, colorJitter: 0.04 },
  { id: 'gouache', label: 'Gouache', icon: '🎨', cat: 'paint', size: 44, hardness: 0.75, flow: 0.6, opacity: 1, spacing: 0.08, pressureSize: 0.4, pressureFlow: 0.5, smoothing: 0.2, texture: 0.3 },
  { id: 'watercolour', label: 'Watercolour', icon: '💧', cat: 'paint', size: 60, hardness: 0.5, flow: 0.18, opacity: 0.75, spacing: 0.08, pressureSize: 0.5, pressureFlow: 0.6, smoothing: 0.25, wet: 0.7, texture: 0.15 },
  { id: 'wash', label: 'Wash', icon: '🌊', cat: 'paint', size: 180, hardness: 0, flow: 0.08, opacity: 0.6, spacing: 0.08, pressureSize: 0.2, pressureFlow: 0.8, smoothing: 0.2, wet: 0.5 },
  { id: 'blender', label: 'Blender', icon: '🤏', cat: 'paint', size: 60, hardness: 0.1, flow: 0.5, opacity: 1, spacing: 0.1, pressureSize: 0.3, pressureFlow: 0.6, smoothing: 0.25, smudge: 0.45 },
  { id: 'spray', label: 'Spray can', icon: '🥫', cat: 'texture', size: 80, hardness: 1, flow: 0.7, opacity: 1, spacing: 0.15, pressureSize: 0.2, pressureFlow: 0.8, smoothing: 0.1, shape: 'dots', angleJitter: 1 },
  { id: 'stipple', label: 'Stipple', icon: '⣿', cat: 'texture', size: 6, hardness: 0.9, flow: 1, opacity: 1, spacing: 1.6, pressureSize: 0.5, pressureFlow: 0, smoothing: 0.1, scatter: 2.5, count: 2, sizeJitter: 0.5 },
  { id: 'splatter', label: 'Splatter', icon: '💥', cat: 'texture', size: 50, hardness: 1, flow: 1, opacity: 1, spacing: 1.2, pressureSize: 0.4, pressureFlow: 0, smoothing: 0, shape: 'splat', scatter: 0.8, sizeJitter: 0.6, angleJitter: 1 },
  { id: 'hatch', label: 'Hatching', icon: '▤', cat: 'texture', size: 40, hardness: 1, flow: 0.8, opacity: 1, spacing: 0.7, pressureSize: 0.3, pressureFlow: 0.4, smoothing: 0.2, shape: 'hatch', angle: -45 },
  { id: 'noise', label: 'Grain shader', icon: '🌫️', cat: 'texture', size: 90, hardness: 0.2, flow: 0.25, opacity: 1, spacing: 0.15, pressureSize: 0.2, pressureFlow: 0.8, smoothing: 0.15, texture: 0.95, angleJitter: 1 },
  { id: 'fur', label: 'Fur and hair', icon: '🦊', cat: 'texture', size: 30, hardness: 1, flow: 0.7, opacity: 1, spacing: 0.25, pressureSize: 0.5, pressureFlow: 0.3, smoothing: 0.3, shape: 'blade', follow: true, scatter: 0.35, count: 3, sizeJitter: 0.4, angleJitter: 0.04 },
  { id: 'foliage', label: 'Leaves', icon: '🍃', cat: 'nature', size: 40, hardness: 1, flow: 1, opacity: 1, spacing: 0.45, pressureSize: 0.4, pressureFlow: 0, smoothing: 0.1, shape: 'leaf', scatter: 0.9, count: 2, sizeJitter: 0.5, angleJitter: 1, colorJitter: 0.35 },
  { id: 'grass', label: 'Grass', icon: '🌱', cat: 'nature', size: 50, hardness: 1, flow: 1, opacity: 1, spacing: 0.12, pressureSize: 0.5, pressureFlow: 0, smoothing: 0.1, shape: 'blade', angle: -90, scatter: 0.25, count: 2, sizeJitter: 0.5, angleJitter: 0.06, colorJitter: 0.25 },
  { id: 'clouds', label: 'Clouds', icon: '☁️', cat: 'nature', size: 120, hardness: 0.2, flow: 0.25, opacity: 1, spacing: 0.25, pressureSize: 0.3, pressureFlow: 0.6, smoothing: 0.2, shape: 'cloud', scatter: 0.35, sizeJitter: 0.4, angleJitter: 1 },
  { id: 'stars', label: 'Stars and sparkles', icon: '✨', cat: 'nature', size: 26, hardness: 1, flow: 1, opacity: 1, spacing: 1.5, pressureSize: 0.4, pressureFlow: 0, smoothing: 0, shape: 'star', scatter: 2, sizeJitter: 0.75, angleJitter: 0.05 },
  { id: 'glow', label: 'Soft glow', icon: '🔆', cat: 'nature', size: 90, hardness: 0, flow: 0.12, opacity: 1, spacing: 0.08, pressureSize: 0.3, pressureFlow: 0.8, smoothing: 0.25, glow: true },
  { id: 'neon', label: 'Neon tube', icon: '💡', cat: 'nature', size: 26, hardness: 1, flow: 0.9, opacity: 1, spacing: 0.06, pressureSize: 0.2, pressureFlow: 0, smoothing: 0.5, shape: 'glow', glow: true },
  // Shading: change what's already painted instead of laying colour (Opacity = how far one stroke goes).
  { id: 'shade-light', label: 'Lighten', icon: '☀️', cat: 'shade', size: 40, hardness: 0.4, flow: 0.5, opacity: 0.6, spacing: 0.1, pressureSize: 0.3, pressureFlow: 0.6, smoothing: 0.2, shade: 1, hueShift: 0.5 },
  { id: 'shade-dark', label: 'Darken', icon: '🌑', cat: 'shade', size: 40, hardness: 0.4, flow: 0.5, opacity: 0.6, spacing: 0.1, pressureSize: 0.3, pressureFlow: 0.6, smoothing: 0.2, shade: -1, hueShift: 0.5 },
  { id: 'texture-eraser', label: 'Rough eraser', icon: '🪨', cat: 'erase', size: 50, hardness: 0.55, flow: 0.6, opacity: 1, spacing: 0.12, pressureSize: 0.4, pressureFlow: 0.6, smoothing: 0.1, texture: 0.8, erase: true },
];
/** Brush groups for the brush list (Kralnu standard: no shotgun grids). */
export const BRUSH_CATS = [
  { id: 'sketch', label: 'Sketch', icon: '✏️' }, { id: 'ink', label: 'Ink', icon: '🖋️' }, { id: 'paint', label: 'Paint', icon: '🖌️' },
  { id: 'shade', label: 'Shading', icon: '🌗' }, { id: 'texture', label: 'Texture', icon: '⣿' }, { id: 'nature', label: 'Nature & FX', icon: '🍃' }, { id: 'erase', label: 'Erasers', icon: '🧽' },
];
export const brushById = id => BRUSHES.find(b => b.id === id) || BRUSHES[0];

/** The settings a person can change per brush (saved as overrides on top of the preset). */
export const BRUSH_SETTINGS = [
  { key: 'hardness', label: 'Hardness', min: 0, max: 1, step: 0.05, hint: 'Soft edge … sharp edge' },
  { key: 'flow', label: 'Flow', min: 0.01, max: 1, step: 0.01, hint: 'Paint per dab: low builds up slowly' },
  { key: 'spacing', label: 'Spacing', min: 0.02, max: 3, step: 0.01, hint: 'Gap between dabs (over 100% = dotted)' },
  { key: 'smoothing', label: 'Steadying', min: 0, max: 0.9, step: 0.05, hint: 'Smooths shaky lines; lags a little' },
  { key: 'pressureSize', label: 'Pressure → size', min: 0, max: 1, step: 0.05, hint: 'Stylus only' },
  { key: 'pressureFlow', label: 'Pressure → flow', min: 0, max: 1, step: 0.05, hint: 'Stylus only' },
  { key: 'scatter', label: 'Scatter', min: 0, max: 3, step: 0.05, hint: 'Throws each dab away from the line' },
  { key: 'sizeJitter', label: 'Size wobble', min: 0, max: 1, step: 0.05, hint: 'Some dabs smaller than others' },
  { key: 'angleJitter', label: 'Turn wobble', min: 0, max: 1, step: 0.05, hint: 'Turns shaped dabs at random' },
  { key: 'colorJitter', label: 'Colour wobble', min: 0, max: 1, step: 0.05, hint: 'Varies the colour a little per dab' },
  { key: 'hueShift', label: 'Hue shift', min: 0, max: 1, step: 0.05, hint: 'Light leans warm, shadow leans cool', only: 'shade' },
];

/* ---------- shading brush maths (OKLab, so "lighter" means lighter to the eye) ---------- */
const toLin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgb = c => { const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(clamp(v, 0, 1) * 255); };
export function rgbToOklab(r, g, b) {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), toSrgb(-0.0041960771 * l - 0.7034186147 * m + 1.707614701 * s)];
}
/**
 * One shading step for a colour: dir 1 = lighter, -1 = darker, by about a
 * sixth of the way to white or black. With hue shift, light leans warm
 * (yellow) and shadow cool (blue-purple), and the ends lose a little strength,
 * the way painters shade. Returns [r, g, b].
 */
export function shadeRGB(r, g, b, dir, hueShift = 0.5) {
  const [L, A, B] = rgbToOklab(r, g, b);
  const step = 0.16;
  const L2 = dir > 0 ? L + (1 - L) * step * 1.4 : L * (1 - step * 1.4);
  const k = clamp(hueShift, 0, 1) * 0.35, fade = 0.94;
  const [ta, tb] = dir > 0 ? [0.01, 0.1] : [0.02, -0.11]; // warm yellow / cool blue-purple directions
  return oklabToRgb(L2, A * fade + ta * k, B * fade + tb * k);
}
/** A preset with someone's overrides applied (unknown or out-of-range values ignored). */
export function brushWith(id, overrides) {
  const b = { ...brushById(id) };
  for (const d of BRUSH_SETTINGS) {
    const v = overrides && overrides[d.key];
    if (Number.isFinite(v)) b[d.key] = clamp(v, d.min, d.max);
  }
  return b;
}
export const SIZE_MIN = 1, SIZE_MAX = 500;

/** Size and flow of one dab for pen pressure p (0..1); taper (0..1) thins stroke ends. */
export function dabFor(brush, { size, opacity }, p, taper = 1) {
  const ps = brush.pressureSize ?? 0, pf = brush.pressureFlow ?? 0;
  const s = Math.max(0.5, size * Math.max(brush.minSize || 0, (1 - ps + ps * p)) * taper);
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
  const reg = floodRegion(sample, w, h, x, y, tolerance);
  if (!reg) return null;
  let { mask: m, x0, y0, x1, y1 } = reg;
  // Grow the area so the fill slips under the soft edge of the lines around it.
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

/** A test for "like the colour at pixel index i0" on RGBA bytes (see-through areas match each other). */
function likeAt(sample, i0, tolerance) {
  const sr = sample[i0], sg = sample[i0 + 1], sb = sample[i0 + 2], sa = sample[i0 + 3];
  return i => {
    const a = sample[i + 3];
    if (sa === 0 && a === 0) return true;
    return Math.max(Math.abs(sample[i] - sr), Math.abs(sample[i + 1] - sg), Math.abs(sample[i + 2] - sb), Math.abs(a - sa)) <= tolerance;
  };
}
/**
 * The connected area of pixels like the one at (x, y) (scanline flood). Returns { mask (1 = in, per pixel),
 * x0, y0, x1, y1 } or null when the point is outside. Used by the bucket and the magic wand.
 */
export function floodRegion(sample, w, h, x, y, tolerance = 32) {
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  const like = likeAt(sample, (y * w + x) * 4, tolerance);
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
  return { mask, x0, y0, x1, y1 };
}
/** Every pixel in the picture like the one at (x, y), connected or not ("select colour"). Same result shape. */
export function colourRegion(sample, w, h, x, y, tolerance = 32) {
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  const like = likeAt(sample, (y * w + x) * 4, tolerance);
  const mask = new Uint8Array(w * h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let yy = 0, k = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++, k++) if (like(k * 4)) { mask[k] = 1; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
  return x1 < 0 ? null : { mask, x0, y0, x1, y1 };
}

/* ---------- view ---------- */

export const ZOOM_MIN = 0.05, ZOOM_MAX = 32;
// A view is { zoom, x, y, rot (radians), flip (mirror left-right, for checking a drawing), w (painting width) }.
// Screen point = (x, y) + rotate(rot) · (F(p) · zoom), where F mirrors x across the painting when flipped.
const rot2 = (x, y, a) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });
/** Zoom and offset that fit a w×h painting inside a vw×vh view with a margin (no rotation). */
export function fitView(w, h, vw, vh, margin = 24) {
  const z = clamp(Math.min((vw - margin * 2) / w, (vh - margin * 2) / h), ZOOM_MIN, ZOOM_MAX);
  return { zoom: z, x: (vw - w * z) / 2, y: (vh - h * z) / 2, rot: 0, flip: false, w };
}
export function toScreen(view, px, py) {
  const fx = view.flip ? (view.w || 0) - px : px;
  const r = rot2(fx * view.zoom, py * view.zoom, view.rot || 0);
  return { x: view.x + r.x, y: view.y + r.y };
}
export function toPainting(view, sx, sy) {
  const r = rot2(sx - view.x, sy - view.y, -(view.rot || 0));
  const x = r.x / view.zoom, y = r.y / view.zoom;
  return { x: view.flip ? (view.w || 0) - x : x, y };
}
/** Re-anchor the view so painting point p sits under screen point s. */
function anchor(view, p, s) {
  const a = toScreen({ ...view, x: 0, y: 0 }, p.x, p.y);
  return { ...view, x: s.x - a.x, y: s.y - a.y };
}
/** Zoom by factor k keeping the screen point (sx, sy) over the same spot of the painting. */
export function zoomAt(view, k, sx, sy) {
  const p = toPainting(view, sx, sy);
  return anchor({ ...view, zoom: clamp(view.zoom * k, ZOOM_MIN, ZOOM_MAX) }, p, { x: sx, y: sy });
}
/** Turn the view by `da` radians around the screen point (sx, sy). Snaps to straight within ~4°. */
export function rotateAt(view, da, sx, sy) {
  const p = toPainting(view, sx, sy);
  let r = (((view.rot || 0) + da) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  return anchor({ ...view, rot: r }, p, { x: sx, y: sy });
}
export const snapRotation = r => (Math.abs(r) < 0.07 ? 0 : r);
/** Two-finger gesture: start view + start / now finger midpoints, distance ratio and angle change. */
export function gestureView(start, mid0, mid1, scale, dAngle) {
  const p = toPainting(start, mid0.x, mid0.y);
  const v = { ...start, zoom: clamp(start.zoom * scale, ZOOM_MIN, ZOOM_MAX), rot: snapRotation((start.rot || 0) + dAngle) };
  return anchor(v, p, mid1);
}
/** Mirror the view left–right around the screen point (sx, sy). */
export function flipAt(view, sx, sy) {
  const p = toPainting(view, sx, sy);
  return anchor({ ...view, flip: !view.flip }, p, { x: sx, y: sy });
}

/* ---------- files ---------- */

export const FILE_EXT = '.studioart.json';
export const fileBase = name => (String(name || 'painting').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'painting').slice(0, 50);

/** The editable data for a `painting` asset; encode(blob) → data URL (async). */
export async function toAssetData(p, encode) {
  const layers = [];
  for (const l of p.layers) layers.push({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, locked: l.locked, alphaLock: l.alphaLock, image: l.data ? await encode(l.data) : null });
  return { width: p.w, height: p.h, paper: p.paper, active: p.active, thumbs: p.thumbs || null, persp: p.persp || null, anim: p.anim || null, layers };
}
export async function fromAsset(json, decode) {
  const asset = json && typeof json === 'object' ? json : null;
  if (!asset) throw new Error('That is not a Studio Art file.');
  if (asset.kdl && asset.type && asset.type !== 'painting') throw new Error(`That is a ${asset.type} file, not a painting. Open it in the tool that made it.`);
  const d = asset.kdl ? asset.data : asset;
  if (!d || !Array.isArray(d.layers)) throw new Error('That is not a Studio Art file.');
  const layers = [];
  for (const l of d.layers) layers.push({ ...l, data: typeof (l && l.image) === 'string' && l.image.startsWith('data:image/') ? await decode(l.image) : null });
  const p = normalizePainting({ name: asset.name || d.name, w: d.width, h: d.height, paper: d.paper, active: d.active, thumbs: d.thumbs, persp: d.persp, anim: d.anim, layers });
  p.id = uid();
  return p;
}

/* ---------- shapes (part 2) ---------- */

/** With "snap": lines go to 15° steps, rectangles become squares and ellipses circles. */
export function snapShape(kind, a, b) {
  if (kind === 'line') {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), step = Math.PI / 12;
    const ang = Math.round(Math.atan2(dy, dx) / step) * step;
    return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
  }
  const d = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  return { x: a.x + Math.sign(b.x - a.x || 1) * d, y: a.y + Math.sign(b.y - a.y || 1) * d };
}

/** Outline points of a shape, for stroking with the brush (closed shapes repeat the first point). */
export function shapePoints(kind, a, b) {
  if (kind === 'line') return [a, b];
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  if (kind === 'rect') return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  const n = Math.max(24, Math.min(360, Math.round((rx + ry) * 0.6)));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: cx + rx * Math.cos(i / n * 2 * Math.PI), y: cy + ry * Math.sin(i / n * 2 * Math.PI) }));
}

/** Mirror positions for symmetry: 'off' | 'vertical' (left–right) | 'horizontal' (top–bottom) | 'both'. */
export const SYMMETRY = [{ id: 'off', label: 'Off' }, { id: 'vertical', label: 'Left–right' }, { id: 'horizontal', label: 'Top–bottom' }, { id: 'both', label: 'Four ways' }];
export function mirrors(sym, x, y, w, h) {
  const out = [];
  if (sym === 'vertical' || sym === 'both') out.push({ x: w - x, y });
  if (sym === 'horizontal' || sym === 'both') out.push({ x, y: h - y });
  if (sym === 'both') out.push({ x: w - x, y: h - y });
  return out;
}

/* ---------- colour adjustments (part 2) ---------- */

/**
 * Adjust RGBA bytes from `src` into `dst`: hue (−180..180°), saturation, brightness, contrast (−100..100).
 * `mask` (optional, alpha bytes 0..255 per pixel) limits the change (a selection); alpha is never changed.
 */
export function adjustPixels(src, dst, { hue = 0, saturation = 0, brightness = 0, contrast = 0 } = {}, mask = null) {
  const hs = hue / 360, sk = 1 + saturation / 100, bk = brightness / 100 * 255;
  const ck = contrast >= 0 ? 1 + contrast / 100 * 2 : 1 + contrast / 100;
  const same = !hue && !saturation && !brightness && !contrast;
  for (let i = 0, n = src.length; i < n; i += 4) {
    const m = mask ? mask[i >> 2] / 255 : 1;
    let r = src[i], g = src[i + 1], b = src[i + 2];
    if (same || m === 0 || src[i + 3] === 0) { dst[i] = r; dst[i + 1] = g; dst[i + 2] = b; dst[i + 3] = src[i + 3]; continue; }
    if (hs || sk !== 1) {
      // RGB → HSL, shift hue, scale saturation, back.
      const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2;
      let h = 0, sl = 0;
      if (mx !== mn) {
        const d = mx - mn;
        sl = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
        h = mx === R ? (G - B) / d + (G < B ? 6 : 0) : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
        h /= 6;
      }
      h = (h + hs + 1) % 1; sl = Math.max(0, Math.min(1, sl * sk));
      if (sl === 0) { r = g = b = l * 255; }
      else {
        const q = l < 0.5 ? l * (1 + sl) : l + sl - l * sl, p = 2 * l - q;
        const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
        r = f(h + 1 / 3) * 255; g = f(h) * 255; b = f(h - 1 / 3) * 255;
      }
    }
    r = (r - 128) * ck + 128 + bk; g = (g - 128) * ck + 128 + bk; b = (b - 128) * ck + 128 + bk;
    dst[i] = src[i] + (r - src[i]) * m; dst[i + 1] = src[i + 1] + (g - src[i + 1]) * m; dst[i + 2] = src[i + 2] + (b - src[i + 2]) * m;
    dst[i + 3] = src[i + 3];
  }
  return dst;
}

/* ---------- selections (part 2) ---------- */

/** Bounding box of polygons [[{x,y}…]…], clamped to the painting; null if empty. */
export function polysBox(polys, w, h) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) for (const p of poly) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(w, Math.ceil(x1)); y1 = Math.min(h, Math.ceil(y1));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
/** Where a transformed box's corners land: box { x, y, w, h } moved by t { dx, dy, sx, sy, rot } around its centre. */
export function transformCorners(box, t) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => {
    const r = rot2((box.x + u * box.w - cx) * t.sx, (box.y + v * box.h - cy) * t.sy, t.rot);
    return { x: cx + t.dx + r.x, y: cy + t.dy + r.y };
  });
}

/* ---------- blur (v0.19): a fast Gaussian look-alike (three box blurs), for browsers without canvas filters ---------- */

/** Box sizes whose three passes approximate a Gaussian of standard deviation sigma. */
export function gaussBoxes(sigma, n = 3) {
  const wIdeal = Math.sqrt((12 * sigma * sigma / n) + 1);
  let wl = Math.floor(wIdeal); if (wl % 2 === 0) wl--;
  const wu = wl + 2, m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => Math.max(0, ((i < m ? wl : wu) - 1) / 2));
}
function boxPass(src, dst, w, h, r, stride, chans) {
  // horizontal running-sum box blur of radius r over `chans` interleaved channels; edges clamp
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let c = 0; c < chans; c++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) acc += src[(row + Math.min(w - 1, Math.max(0, i))) * stride + c];
      for (let x = 0; x < w; x++) {
        dst[(row + x) * stride + c] = acc * k;
        acc += src[(row + Math.min(w - 1, x + r + 1)) * stride + c] - src[(row + Math.max(0, x - r)) * stride + c];
      }
    }
  }
}
function transpose(src, dst, w, h, stride) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < stride; c++) dst[(x * h + y) * stride + c] = src[(y * w + x) * stride + c];
}
/**
 * Blur RGBA bytes (w × h) in place with a Gaussian-like blur of standard deviation sigma. Colour is blurred
 * premultiplied by alpha (no dark fringes where paint meets see-through). alphaOnly: just the alpha channel.
 */
export function blurRGBA(data, w, h, sigma, { alphaOnly = false } = {}) {
  if (!(sigma > 0)) return data;
  const n = w * h, chans = alphaOnly ? 1 : 4;
  // 8-bit working buffers keep memory down on big paintings (4 bytes a pixel each)
  let a = new Uint8ClampedArray(n * chans), b = new Uint8ClampedArray(n * chans);
  for (let i = 0; i < n; i++) {
    const o = i * 4, al = data[o + 3];
    if (alphaOnly) a[i] = al;
    else { const f = al / 255; a[i * 4] = data[o] * f; a[i * 4 + 1] = data[o + 1] * f; a[i * 4 + 2] = data[o + 2] * f; a[i * 4 + 3] = al; }
  }
  const boxes = gaussBoxes(sigma).map(Math.round);
  for (const r of boxes) if (r > 0) { boxPass(a, b, w, h, r, chans, chans); [a, b] = [b, a]; }
  transpose(a, b, w, h, chans); [a, b] = [b, a];
  for (const r of boxes) if (r > 0) { boxPass(a, b, h, w, r, chans, chans); [a, b] = [b, a]; }
  transpose(a, b, h, w, chans); [a, b] = [b, a];
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (alphaOnly) { data[o + 3] = a[i]; continue; }
    const al = a[i * 4 + 3];
    data[o + 3] = al;
    if (al > 0.5) { const f = 255 / al; data[o] = a[i * 4] * f; data[o + 1] = a[i * 4 + 1] * f; data[o + 2] = a[i * 4 + 2] * f; }
  }
  return data;
}
