// Tileset Creator – the document model. Pure functions, no DOM, so Node can unit-test them.
//
// A project holds ONE tileset (a list of same-size tiles) shared by one or more levels (maps).
// p.levels is the list, p.level the open one, and p.map always points at p.levels[p.level].
// Each map has tile layers plus one list of objects (spawn points, items, trigger areas …).
// Tiles are raw RGBA pixel arrays (tileW*tileH*4), so they can be stored in IndexedDB as-is and
// re-packed into an atlas PNG on export. Map cells hold a tile index, or EMPTY (-1).
//
// A cell value is the tile index in the low 24 bits plus optional flip flags above it (always
// non-negative, so EMPTY stays -1). Use tileOf(v) for the tile and flagsOf(v) for the flags.
// The flags follow Tiled: D (swap x/y, applied first), then H (mirror left-right), then V (mirror up-down).

export const EMPTY = -1;
export const TILE_MASK = 0xFFFFFF;
export const FLIP_H = 1, FLIP_V = 2, FLIP_D = 4;     // flag bits (as returned by flagsOf)
const FLAG_SHIFT = 24;
export const tileOf = v => (v < 0 ? EMPTY : v & TILE_MASK);
export const flagsOf = v => (v < 0 ? 0 : (v >>> FLAG_SHIFT) & 7);
export const withFlags = (t, f) => (t < 0 ? EMPTY : (t & TILE_MASK) | ((f & 7) << FLAG_SHIFT));
export const MAX_MAP = 256;          // tiles per side
export const MAX_TILE = 128;         // pixels per tile side
export const MAX_TILES = 4096;
export const MAX_LAYERS = 16;
export const COLLISIONS = ['none', 'solid', 'platform'];
export const MAX_LEVELS = 32;
export const MAX_OBJECTS = 2000;

export function uid() {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return Date.now().toString(36) + '-' + [...a].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
}

export const clampInt = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n)) || lo));

/* ---------- project ---------- */

export function createProject({ name = 'Untitled map', tileW = 16, tileH = 16, mapW = 20, mapH = 15 } = {}) {
  tileW = clampInt(tileW, 1, MAX_TILE); tileH = clampInt(tileH, 1, MAX_TILE);
  mapW = clampInt(mapW, 1, MAX_MAP); mapH = clampInt(mapH, 1, MAX_MAP);
  const now = Date.now();
  const p = {
    id: uid(), name: String(name || 'Untitled map').slice(0, 60), created: now, modified: now,
    tileW, tileH,
    tileCols: 8,               // tileset layout width in tiles (kept from the imported sheet, so multi-tile objects stay together)
    tiles: [],                 // [{ px: Uint8ClampedArray, collision, anim?: [{ tile, ms }], props?: { key: value } }]
    terrains: [],              // autotile sets, see terrain.js
    levels: [], level: 0, map: null,
    view: null,                // last zoom/pan, restored on open
  };
  addLevel(p, 'Level 1', mapW, mapH);
  return p;
}

/* ---------- levels ---------- */

export function newMap(name, w, h) {
  return { id: uid(), name: String(name || 'Level').slice(0, 40), w: clampInt(w, 1, MAX_MAP), h: clampInt(h, 1, MAX_MAP), layers: [], nextLayerId: 1, objects: [], nextObjectId: 1 };
}
/** Add a level (with one empty Ground layer) and open it. */
export function addLevel(p, name, w = p.map ? p.map.w : 20, h = p.map ? p.map.h : 15, at = p.levels.length) {
  if (p.levels.length >= MAX_LEVELS) return null;
  const m = newMap(name || `Level ${p.levels.length + 1}`, w, h);
  p.levels.splice(at, 0, m);
  setLevel(p, at);
  addLayer(p, 'Ground');
  return m;
}
export function setLevel(p, i) { p.level = Math.max(0, Math.min(p.levels.length - 1, i)); p.map = p.levels[p.level]; return p.map; }
export function duplicateLevel(p, i) {
  if (p.levels.length >= MAX_LEVELS) return null;
  const src = p.levels[i];
  const m = { ...src, id: uid(), name: (src.name + ' copy').slice(0, 40), layers: src.layers.map(l => ({ ...l, data: l.data.slice() })), objects: src.objects.map(o => ({ ...o, props: o.props ? { ...o.props } : undefined })) };
  p.levels.splice(i + 1, 0, m);
  setLevel(p, i + 1);
  return m;
}
export function removeLevel(p, i) {
  if (p.levels.length <= 1) return null;
  const [m] = p.levels.splice(i, 1);
  setLevel(p, Math.min(p.level >= i ? p.level - 1 : p.level, p.levels.length - 1));
  return m;
}
export function moveLevel(p, from, to) {
  to = Math.max(0, Math.min(p.levels.length - 1, to));
  if (from === to || !p.levels[from]) return false;
  const open = p.levels[p.level];
  const [m] = p.levels.splice(from, 1);
  p.levels.splice(to, 0, m);
  setLevel(p, p.levels.indexOf(open));
  return true;
}
/** Every tile layer of every level (for tile usage and remapping). */
export const allLayers = p => p.levels.flatMap(m => m.layers);

/* ---------- objects (spawn points, items, trigger areas …) ---------- */
// Objects live in map pixels: x, y is the top-left (or the point itself when w = h = 0).

export const OBJECT_TYPES = [
  { type: 'spawn', icon: '🟢', label: 'Spawn', shape: 'point', color: '#2fd3a0' },
  { type: 'enemy', icon: '👾', label: 'Enemy', shape: 'point', color: '#ff5d73' },
  { type: 'item', icon: '⭐', label: 'Item', shape: 'point', color: '#ffd23f' },
  { type: 'door', icon: '🚪', label: 'Door', shape: 'point', color: '#c99561' },
  { type: 'sign', icon: '🪧', label: 'Sign', shape: 'point', color: '#e9e6dc', props: { text: '' } },
  { type: 'area', icon: '⬚', label: 'Area', shape: 'rect', color: '#5ad1ff' },
];
export const objectStyle = type => OBJECT_TYPES.find(t => t.type === type) || { type, icon: '◆', label: type, shape: 'point', color: '#b9a8ff' };

export function addObject(map, o) {
  if (map.objects.length >= MAX_OBJECTS) return null;
  const st = objectStyle(o.type || 'spawn');
  const obj = {
    id: map.nextObjectId++,
    name: String(o.name ?? '').slice(0, 40),
    type: String(o.type || 'spawn').slice(0, 40),
    x: Math.round(o.x || 0), y: Math.round(o.y || 0), w: Math.max(0, Math.round(o.w || 0)), h: Math.max(0, Math.round(o.h || 0)),
  };
  const props = o.props || st.props;
  if (props && Object.keys(props).length) obj.props = { ...props };
  map.objects.push(obj);
  return obj;
}
export const isPoint = o => !o.w && !o.h;
/** Topmost object under a map-pixel position. Points have a tap radius of `r` pixels. */
export function objectAt(map, px, py, r = 8) {
  for (let i = map.objects.length - 1; i >= 0; i--) {
    const o = map.objects[i];
    if (isPoint(o) ? Math.hypot(px - o.x, py - o.y) <= r : px >= o.x && py >= o.y && px < o.x + o.w && py < o.y + o.h) return o;
  }
  return null;
}
export function removeObject(map, id) {
  const i = map.objects.findIndex(o => o.id === id);
  return i < 0 ? null : map.objects.splice(i, 1)[0];
}
export const cloneObjects = list => list.map(o => ({ ...o, ...(o.props ? { props: { ...o.props } } : {}) }));

export function newTile(tileW, tileH, px) {
  return { px: px ? new Uint8ClampedArray(px) : new Uint8ClampedArray(tileW * tileH * 4), collision: 'none' };
}

/* ---------- layers ---------- */

export function addLayer(p, name, at) {
  if (p.map.layers.length >= MAX_LAYERS) return null;
  const layer = {
    id: p.map.nextLayerId++,
    name: name || `Layer ${p.map.layers.length + 1}`,
    visible: true, opacity: 1,
    data: new Int32Array(p.map.w * p.map.h).fill(EMPTY),
  };
  if (at == null || at >= p.map.layers.length) p.map.layers.push(layer);
  else p.map.layers.splice(Math.max(0, at), 0, layer);
  return layer;
}

export function removeLayer(p, index) {
  if (p.map.layers.length <= 1) return null;
  return p.map.layers.splice(index, 1)[0] || null;
}

export function moveLayer(p, from, to) {
  const L = p.map.layers;
  if (from < 0 || from >= L.length) return false;
  to = Math.max(0, Math.min(L.length - 1, to));
  if (from === to) return false;
  const [l] = L.splice(from, 1);
  L.splice(to, 0, l);
  return true;
}

export function duplicateLayer(p, index) {
  const src = p.map.layers[index];
  if (!src || p.map.layers.length >= MAX_LAYERS) return null;
  const l = addLayer(p, src.name + ' copy', index + 1);
  l.data.set(src.data); l.opacity = src.opacity; l.visible = src.visible;
  return l;
}

/* ---------- cells ---------- */

export const inMap = (map, x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h;
export const getCell = (map, layer, x, y) => inMap(map, x, y) ? layer.data[y * map.w + x] : EMPTY;

/**
 * Change tracker for one edit (a stroke, a fill …). Records the first old value of every cell it
 * touches so undo can put it back. Use: const ch = changes(map, layer); ch.set(x, y, t); ch.list()
 */
export function changes(map, layer) {
  const old = new Map();
  return {
    set(x, y, t) {
      if (!inMap(map, x, y)) return false;
      const i = y * map.w + x;
      if (layer.data[i] === t) return false;
      if (!old.has(i)) old.set(i, layer.data[i]);
      layer.data[i] = t;
      return true;
    },
    get size() { return old.size; },
    /** [{ i, before, after }] for the history. Skips cells that ended where they began. */
    list() {
      const out = [];
      for (const [i, before] of old) if (layer.data[i] !== before) out.push({ i, before, after: layer.data[i] });
      return out;
    },
  };
}

export function applyCellList(layer, list, dir) {
  for (const c of list) layer.data[c.i] = dir === 'undo' ? c.before : c.after;
}

/* ---------- stamps (the "brush" is a rectangle of tiles picked from the tileset) ---------- */

export function stamp1(tile) { return { w: 1, h: 1, cells: [tile] }; }

/** Stamp from a rectangle of the tileset grid: tiles laid out in `cols` columns. */
export function stampFromTileset(cols, count, x0, y0, x1, y1) {
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const w = xb - xa + 1, h = yb - ya + 1, cells = [];
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const t = y * cols + x;
    cells.push(t < count ? t : EMPTY);
  }
  return { w, h, cells };
}

/** Stamp copied from the map (eyedropper with a drag). */
export function stampFromMap(map, layer, x0, y0, x1, y1) {
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const cells = [];
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) cells.push(getCell(map, layer, x, y));
  return { w: xb - xa + 1, h: yb - ya + 1, cells };
}

/** The stamp tile that belongs at map cell (x, y) when the pattern is anchored at (ax, ay). */
export function patternAt(st, x, y, ax = 0, ay = 0) {
  const sx = ((x - ax) % st.w + st.w) % st.w, sy = ((y - ay) % st.h + st.h) % st.h;
  return st.cells[sy * st.w + sx];
}

/** Put a whole stamp with its top-left at (x, y). */
export function placeStamp(ch, st, x, y) {
  for (let sy = 0; sy < st.h; sy++) for (let sx = 0; sx < st.w; sx++) ch.set(x + sx, y + sy, st.cells[sy * st.w + sx]);
}

/** Fill a rectangle of cells with the stamp repeated (anchored at the rectangle's corner), or random picks. */
export function fillRect(ch, st, x0, y0, x1, y1, pick = null) {
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) ch.set(x, y, pick ? pick() : patternAt(st, x, y, xa, ya));
}

/** Flood fill: every 4-connected cell with the same tile as (x, y) gets the stamp pattern. */
export function floodFill(ch, map, layer, st, x, y, pick = null) {
  if (!inMap(map, x, y)) return 0;
  const target = layer.data[y * map.w + x];
  const seen = new Uint8Array(map.w * map.h);
  const stack = [y * map.w + x];
  const region = [];
  while (stack.length) {
    const i = stack.pop();
    if (seen[i]) continue;
    seen[i] = 1;
    if (layer.data[i] !== target) continue;
    region.push(i);
    const cx = i % map.w, cy = (i - cx) / map.w;
    if (cx > 0) stack.push(i - 1);
    if (cx < map.w - 1) stack.push(i + 1);
    if (cy > 0) stack.push(i - map.w);
    if (cy < map.h - 1) stack.push(i + map.w);
  }
  // Paint after collecting, so the pattern never changes what counts as "the same tile".
  for (const i of region) { const cx = i % map.w, cy = (i - cx) / map.w; ch.set(cx, cy, pick ? pick() : patternAt(st, cx, cy, x, y)); }
  return region.length;
}

/** Cells on a straight line (for fast strokes that skip cells between pointer events). */
export function lineCells(x0, y0, x1, y1) {
  const out = [];
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return out;
}

/* ---------- flips and rotation ---------- */

// Each of the 8 orientations (flags 0-7) applied to a 2×2 test image, so operations can be composed by
// lookup instead of hand-written tables. Image index = y*2 + x.
function orient(img, f) {
  let a = img.slice();
  if (f & FLIP_D) a = [a[0], a[2], a[1], a[3]];          // transpose
  if (f & FLIP_H) a = [a[1], a[0], a[3], a[2]];
  if (f & FLIP_V) a = [a[2], a[3], a[0], a[1]];
  return a;
}
const OPS = {
  h: a => [a[1], a[0], a[3], a[2]],
  v: a => [a[2], a[3], a[0], a[1]],
  cw: a => [a[2], a[0], a[3], a[1]],      // rotate the picture 90° clockwise
  ccw: a => [a[1], a[3], a[0], a[2]],
};
const BASE = [0, 1, 2, 3];
const KEY = a => a.join('');
const BY_IMAGE = new Map([0, 1, 2, 3, 4, 5, 6, 7].map(f => [KEY(orient(BASE, f)), f]));

/** Flags after applying op ('h' | 'v' | 'cw' | 'ccw') to a tile already shown with `flags`. */
export function composeFlags(op, flags) { return BY_IMAGE.get(KEY(OPS[op](orient(BASE, flags)))); }

/**
 * Canvas transform [a, b, c, d] for drawing a tile with `flags` around its centre:
 * ctx.transform(a, b, c, d, 0, 0) then drawImage centred. Worked out once from the same test image.
 */
export const FLAG_MATRIX = (() => {
  const mats = [];
  for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const c of [-1, 0, 1]) for (const d of [-1, 0, 1]) if (Math.abs(a * d - b * c) === 1 && a * b + c * d === 0) mats.push([a, b, c, d]);
  const pos = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]];
  return [0, 1, 2, 3, 4, 5, 6, 7].map(f => {
    const want = orient(BASE, f);
    return mats.find(([a, b, c, d]) => {
      const shown = [];
      pos.forEach(([u, v], src) => { const x = a * u + c * v, y = b * u + d * v; shown[(y > 0 ? 2 : 0) + (x > 0 ? 1 : 0)] = src; });
      return KEY(shown) === KEY(want);
    });
  });
})();

/** Flip or rotate a whole stamp: cells move AND each tile turns with them. */
export function transformStamp(st, op) {
  const { w, h } = st, out = [];
  const at = (x, y) => st.cells[y * w + x];
  const turn = v => (v < 0 ? v : withFlags(tileOf(v), composeFlags(op, flagsOf(v))));
  if (op === 'h' || op === 'v') {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(turn(op === 'h' ? at(w - 1 - x, y) : at(x, h - 1 - y)));
    return { w, h, cells: out };
  }
  // rotate: new size h × w
  for (let y = 0; y < w; y++) for (let x = 0; x < h; x++) out.push(turn(op === 'cw' ? at(y, h - 1 - x) : at(w - 1 - y, x)));
  return { w: h, h: w, cells: out };
}

/** Rotation (the D flag) only makes sense for square tiles. */
export const canRotate = p => p.tileW === p.tileH;

/* ---------- random brush ---------- */

/** Small seeded random generator (tests pass a seed; the editor uses Math.random). */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
/** A function that returns a random non-empty cell of the stamp (or EMPTY if it has none). */
export function randomPicker(st, random = Math.random) {
  const choices = st.cells.filter(v => v >= 0);
  if (!choices.length) return () => EMPTY;
  return () => choices[Math.floor(random() * choices.length)];
}

/* ---------- regions (selection on the map) ---------- */

export function normRect(r) {
  return { x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) };
}
export function clampRect(map, r) {
  const n = normRect(r);
  const c = v => Math.max(0, v);
  const x0 = Math.min(map.w - 1, c(n.x0)), y0 = Math.min(map.h - 1, c(n.y0));
  return { x0, y0, x1: Math.max(x0, Math.min(map.w - 1, n.x1)), y1: Math.max(y0, Math.min(map.h - 1, n.y1)) };
}
export function clearRegion(ch, r) {
  const n = normRect(r);
  for (let y = n.y0; y <= n.y1; y++) for (let x = n.x0; x <= n.x1; x++) ch.set(x, y, EMPTY);
}
/** Move a region's cells by (dx, dy): the old place is cleared, cells pushed off the map are lost. */
export function moveRegion(ch, map, layer, r, dx, dy) {
  const n = normRect(r);
  const st = stampFromMap(map, layer, n.x0, n.y0, n.x1, n.y1);
  clearRegion(ch, n);
  placeStamp(ch, st, n.x0 + dx, n.y0 + dy);
  return { x0: n.x0 + dx, y0: n.y0 + dy, x1: n.x1 + dx, y1: n.y1 + dy };
}
/** Flip a region in place ('h' or 'v'), turning each tile too. */
export function flipRegion(ch, map, layer, r, op) {
  const n = normRect(r);
  placeStamp(ch, transformStamp(stampFromMap(map, layer, n.x0, n.y0, n.x1, n.y1), op), n.x0, n.y0);
}

/* ---------- animated tiles ---------- */

/** The tile to show for `t` at time `ms` (itself when not animated). */
export function animFrame(tiles, t, ms) {
  const a = tiles[t] && tiles[t].anim;
  if (!a) return t;
  let total = 0;
  for (const f of a) total += f.ms;
  let k = ms % total;
  for (const f of a) { if (k < f.ms) return f.tile; k -= f.ms; }
  return a[a.length - 1].tile;
}
export const hasAnims = p => p.tiles.some(t => t.anim);

/** Property values typed from text: "12" → 12, "true" → true, anything else stays text. */
export function parseProp(text) {
  const s = String(text).trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

/* ---------- map size ---------- */

/** Resize every layer. anchor: 0..8 (top-left … bottom-right), like a 3×3 keypad. Returns old state for undo. */
export function resizeMap(p, w, h, anchor = 0) {
  w = clampInt(w, 1, MAX_MAP); h = clampInt(h, 1, MAX_MAP);
  const m = p.map, ow = m.w, oh = m.h;
  const ax = anchor % 3, ay = Math.floor(anchor / 3);
  const offX = Math.round((w - ow) * ax / 2), offY = Math.round((h - oh) * ay / 2);
  const before = { w: ow, h: oh, data: m.layers.map(l => l.data) };
  for (const l of m.layers) {
    const nd = new Int32Array(w * h).fill(EMPTY);
    for (let y = 0; y < oh; y++) {
      const ny = y + offY;
      if (ny < 0 || ny >= h) continue;
      for (let x = 0; x < ow; x++) {
        const nx = x + offX;
        if (nx >= 0 && nx < w) nd[ny * w + nx] = l.data[y * ow + x];
      }
    }
    l.data = nd;
  }
  for (const o of m.objects || []) { o.x += offX * p.tileW; o.y += offY * p.tileH; }
  m.w = w; m.h = h;
  return before;
}

/* ---------- tiles ---------- */

export function isEmptyPixels(px) {
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 0) return false;
  return true;
}

/** Fast content hash of a tile's pixels (fully transparent pixels count as equal whatever their RGB). */
export function tileHash(px) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    const v = a === 0 ? 0 : ((px[i] << 24) | (px[i + 1] << 16) | (px[i + 2] << 8) | a) >>> 0;
    h1 = Math.imul(h1 ^ v, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (v >>> 7) ^ i, 0x5bd1e995) >>> 0;
  }
  return h1.toString(36) + '.' + h2.toString(36);
}

export function samePixels(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] === 0 && b[i + 3] === 0) continue;
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) return false;
  }
  return true;
}

/** How many cells use each tile, across every layer. */
export function tileUsage(p) {
  const n = new Uint32Array(p.tiles.length);
  for (const l of allLayers(p)) for (const v of l.data) { const t = tileOf(v); if (t >= 0 && t < n.length) n[t]++; }
  // A tile that is a frame of a used animation counts as used too.
  p.tiles.forEach((tile, i) => { if (n[i] && tile.anim) for (const f of tile.anim) if (f.tile !== i && f.tile < n.length) n[f.tile] = Math.max(n[f.tile], 1); });
  return n;
}

/**
 * Remove tiles by index. Cells using them become empty and every later index shifts down so the
 * map keeps pointing at the same pictures. Returns undo info.
 */
export function removeTiles(p, indexes) {
  const del = new Set(indexes.filter(i => i >= 0 && i < p.tiles.length));
  if (!del.size) return null;
  const before = { tiles: p.tiles.slice(), data: allLayers(p).map(l => l.data.slice()) };
  const remap = new Int32Array(p.tiles.length);
  let k = 0;
  for (let i = 0; i < p.tiles.length; i++) remap[i] = del.has(i) ? EMPTY : k++;
  p.tiles = p.tiles.filter((_, i) => !del.has(i));
  remapEverything(p, remap);
  return before;
}

/** Move a tile to a new position in the tileset; the map follows. */
export function moveTile(p, from, to) {
  const n = p.tiles.length;
  if (from < 0 || from >= n) return false;
  to = Math.max(0, Math.min(n - 1, to));
  if (from === to) return false;
  const order = [...Array(n).keys()];
  order.splice(from, 1); order.splice(to, 0, from);
  const remap = new Int32Array(n);
  order.forEach((oldIdx, newIdx) => { remap[oldIdx] = newIdx; });
  p.tiles = order.map(i => p.tiles[i]);
  remapEverything(p, remap);
  return true;
}

/** After tiles were removed or reordered: point cells, animation frames and terrains at the new indexes. */
function remapEverything(p, remap) {
  const r = t => (t >= 0 && t < remap.length ? remap[t] : EMPTY);
  for (const l of allLayers(p)) for (let i = 0; i < l.data.length; i++) {
    const v = l.data[i];
    if (v >= 0) { const t = r(tileOf(v)); l.data[i] = t < 0 ? EMPTY : withFlags(t, flagsOf(v)); }
  }
  for (const tile of p.tiles) if (tile.anim) {
    tile.anim = tile.anim.map(f => ({ tile: r(f.tile), ms: f.ms })).filter(f => f.tile >= 0);
    if (tile.anim.length < 2) delete tile.anim;
  }
  for (const tr of p.terrains || []) {
    for (const m of Object.keys(tr.masks)) {
      tr.masks[m] = tr.masks[m].map(r).filter(t => t >= 0);
      if (!tr.masks[m].length) delete tr.masks[m];
    }
  }
}

export function cycleCollision(c) { return COLLISIONS[(COLLISIONS.indexOf(c) + 1) % COLLISIONS.length]; }

/** Per-cell collision for a whole map: the "strongest" flag of any visible layer's tile (solid > platform > none). */
export function collisionGrid(p, { visibleOnly = true, map = p.map } = {}) {
  const m = map, out = new Uint8Array(m.w * m.h); // 0 none, 1 solid, 2 platform
  for (const l of m.layers) {
    if (visibleOnly && !l.visible) continue;
    for (let i = 0; i < l.data.length; i++) {
      const t = tileOf(l.data[i]);
      if (t < 0 || !p.tiles[t]) continue;
      const c = p.tiles[t].collision;
      if (c === 'solid') out[i] = 1;
      else if (c === 'platform' && out[i] === 0) out[i] = 2;
    }
  }
  return out;
}

/** Map bounds actually used (for "crop to content" and thumbnails). null when the map is empty. */
export function usedBounds(p, m = p.map) {
  let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
  for (const l of m.layers) for (let i = 0; i < l.data.length; i++) if (l.data[i] >= 0) {
    const x = i % m.w, y = (i - x) / m.w;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/* ---------- atlas ---------- */

export const MAX_COLS = 64;
/** Tileset layout width in tiles. The tile panel, stamps and the exported PNG all use it. */
export const layoutCols = p => clampInt(p.tileCols || 8, 1, MAX_COLS);

/** Pack every tile into one RGBA buffer. Returns { width, height, cols, rows, data }. */
export function packAtlas(p, cols = layoutCols(p)) {
  const n = p.tiles.length, tw = p.tileW, th = p.tileH;
  const rows = Math.max(1, Math.ceil(n / cols));
  const width = cols * tw, height = rows * th;
  const data = new Uint8ClampedArray(width * height * 4);
  p.tiles.forEach((t, i) => {
    const ox = (i % cols) * tw, oy = Math.floor(i / cols) * th;
    for (let y = 0; y < th; y++) data.set(t.px.subarray(y * tw * 4, (y + 1) * tw * 4), ((oy + y) * width + ox) * 4);
  });
  return { width, height, cols, rows, data };
}

/* ---------- snapshots (for structural undo and the project file) ---------- */

export function cloneProject(p) {
  const q = {
    ...p,
    tiles: p.tiles.map(cloneTile),
    terrains: cloneTerrains(p.terrains),
    view: p.view ? { ...p.view } : null,
  };
  q.levels = p.levels.map(cloneMap);
  q.map = q.levels[q.level];
  return q;
}
export const cloneMap = m => ({ ...m, layers: m.layers.map(l => ({ ...l, data: l.data.slice() })), objects: cloneObjects(m.objects || []) });

export function cloneTile(t) {
  const c = { px: t.px.slice(), collision: t.collision };
  if (t.anim) c.anim = t.anim.map(f => ({ ...f }));
  if (t.props) c.props = { ...t.props };
  return c;
}
export const cloneTerrains = list => (list || []).map(tr => ({ ...tr, masks: Object.fromEntries(Object.entries(tr.masks).map(([k, v]) => [k, v.slice()])) }));

/** Make sure a project read from storage or a file has every field (older/foreign files). Throws on garbage. */
export function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Not a Tileset Creator project');
  const tileW = clampInt(raw.tileW, 1, MAX_TILE), tileH = clampInt(raw.tileH, 1, MAX_TILE);
  const size = tileW * tileH * 4;
  const tiles = (raw.tiles || []).slice(0, MAX_TILES).map(t => {
    const px = t.px instanceof Uint8ClampedArray ? t.px : new Uint8ClampedArray(t.px || []);
    if (px.length !== size) throw new Error('A tile has the wrong size');
    const tile = { px, collision: COLLISIONS.includes(t.collision) ? t.collision : 'none' };
    if (Array.isArray(t.anim)) {
      const anim = t.anim.map(f => ({ tile: Math.round(+f.tile), ms: clampInt(f.ms, 10, 60000) })).filter(f => f.tile >= 0 && f.tile < (raw.tiles || []).length);
      if (anim.length >= 2) tile.anim = anim;
    }
    const props = cleanProps(t.props);
    if (props) tile.props = props;
    return tile;
  });
  // Older projects had a single `map`; newer ones a list of `levels`.
  const rawLevels = Array.isArray(raw.levels) && raw.levels.length ? raw.levels : [{ name: 'Level 1', ...(raw.map || {}) }];
  const levels = rawLevels.slice(0, MAX_LEVELS).map(m => normalizeMap(m, tiles.length));
  const p = {
    id: raw.id || uid(), name: String(raw.name || 'Untitled map').slice(0, 60),
    created: raw.created || Date.now(), modified: raw.modified || Date.now(),
    tileW, tileH, tileCols: clampInt(raw.tileCols ?? 8, 1, MAX_COLS), tiles,
    terrains: normalizeTerrains(raw.terrains, tiles.length),
    levels, level: 0, map: null,
    view: raw.view && Number.isFinite(raw.view.zoom) ? { zoom: raw.view.zoom, x: +raw.view.x || 0, y: +raw.view.y || 0 } : null,
  };
  for (let i = 0; i < levels.length; i++) { setLevel(p, i); if (!p.map.layers.length) addLayer(p, 'Ground'); }
  setLevel(p, Number.isInteger(raw.level) ? raw.level : 0);
  // terrain bases must point at a terrain that exists (and not at itself)
  for (const tr of p.terrains) if (tr.base && (tr.base === tr.id || !p.terrains.some(t => t.id === tr.base))) tr.base = null;
  return p;
}

function normalizeMap(m, nTiles) {
  const w = clampInt(m.w, 1, MAX_MAP), h = clampInt(m.h, 1, MAX_MAP);
  let nextLayerId = 1;
  const layers = (m.layers || []).slice(0, MAX_LAYERS).map(l => {
    const data = l.data instanceof Int32Array ? l.data : Int32Array.from(l.data || []);
    if (data.length !== w * h) throw new Error('A layer has the wrong size');
    for (let i = 0; i < data.length; i++) if (data[i] < EMPTY || tileOf(data[i]) >= nTiles) data[i] = EMPTY;
    const id = Number.isFinite(l.id) ? l.id : nextLayerId;
    nextLayerId = Math.max(nextLayerId, id + 1);
    return { id, name: String(l.name || 'Layer').slice(0, 40), visible: l.visible !== false, opacity: Math.max(0, Math.min(1, Number(l.opacity ?? 1))), data };
  });
  let nextObjectId = 1;
  const objects = (Array.isArray(m.objects) ? m.objects : []).slice(0, MAX_OBJECTS).map(o => {
    const id = Number.isInteger(o.id) && o.id > 0 ? o.id : nextObjectId;
    nextObjectId = Math.max(nextObjectId, id + 1);
    const obj = { id, name: String(o.name || '').slice(0, 40), type: String(o.type || 'spawn').slice(0, 40), x: Math.round(+o.x || 0), y: Math.round(+o.y || 0), w: Math.max(0, Math.round(+o.w || 0)), h: Math.max(0, Math.round(+o.h || 0)) };
    const props = cleanProps(o.props);
    if (props) obj.props = props;
    return obj;
  });
  return {
    id: m.id || uid(), name: String(m.name || 'Level').slice(0, 40), w, h, layers,
    nextLayerId: Math.max(nextLayerId, m.nextLayerId || 0), objects, nextObjectId: Math.max(nextObjectId, m.nextObjectId || 0),
  };
}

/** Keep only simple, safely named values (tile and object properties). */
export function cleanProps(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const props = {};
  for (const [k, v] of Object.entries(raw).slice(0, 50)) if (/^[\w.-]{1,40}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v)) props[k] = typeof v === 'string' ? v.slice(0, 200) : v;
  return Object.keys(props).length ? props : null;
}

function normalizeTerrains(list, n) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 32).map(tr => {
    const masks = {};
    for (const [k, v] of Object.entries(tr.masks || {})) {
      const m = Number(k);
      if (!Number.isInteger(m) || m < 0 || m > 255 || !Array.isArray(v)) continue;
      const ts = v.map(Number).filter(t => Number.isInteger(t) && t >= 0 && t < n);
      if (ts.length) masks[m] = ts;
    }
    return { id: tr.id || uid(), name: String(tr.name || 'Terrain').slice(0, 40), kind: tr.kind === 'sides' ? 'sides' : 'blob', masks, base: typeof tr.base === 'string' ? tr.base : null };
  });
}

/* ---------- project file (.kdltiles): JSON, pixel data base64 ---------- */

function b64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(str) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'base64'));
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function projectToFile(p, version) {
  return {
    kdl: 1, type: 'tileset-project', tool: 'tileset-creator', version,
    name: p.name, id: p.id, created: new Date(p.created).toISOString(), modified: new Date(p.modified).toISOString(),
    data: {
      tileW: p.tileW, tileH: p.tileH, tileCols: p.tileCols,
      tiles: p.tiles.map(t => ({ px: b64(t.px), collision: t.collision, ...(t.anim ? { anim: t.anim } : {}), ...(t.props ? { props: t.props } : {}) })),
      terrains: p.terrains || [],
      level: p.level,
      levels: p.levels.map(m => ({
        id: m.id, name: m.name, w: m.w, h: m.h, nextLayerId: m.nextLayerId, nextObjectId: m.nextObjectId, objects: m.objects,
        layers: m.layers.map(l => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, data: b64(new Uint8Array(l.data.buffer, l.data.byteOffset, l.data.byteLength)) })),
      })),
    },
  };
}

export function projectFromFile(json) {
  if (!json || json.type !== 'tileset-project' || !json.data) throw new Error('This is not a Tileset Creator project file (.kdltiles)');
  const d = json.data;
  const raw = {
    name: json.name, id: uid(), // a fresh id, so importing never overwrites the original
    created: Date.parse(json.created) || Date.now(), modified: Date.now(),
    tileW: d.tileW, tileH: d.tileH, tileCols: d.tileCols,
    tiles: (d.tiles || []).map(t => ({ px: new Uint8ClampedArray(unb64(t.px)), collision: t.collision, anim: t.anim, props: t.props })),
    terrains: d.terrains,
    level: d.level,
    // version 0.7/0.8 files have one `map`, newer ones `levels`
    levels: (d.levels || (d.map ? [{ name: 'Level 1', ...d.map }] : [])).map(m => ({
      ...m, layers: (m.layers || []).map(l => { const u = unb64(l.data); return { ...l, data: new Int32Array(u.buffer, u.byteOffset, u.byteLength >> 2).slice() }; }),
    })),
  };
  return normalizeProject(raw);
}
