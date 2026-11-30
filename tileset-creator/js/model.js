// Tileset Creator – the document model. Pure functions, no DOM, so Node can unit-test them.
//
// A project holds ONE tileset (a list of same-size tiles) and ONE map with any number of layers.
// Tiles are raw RGBA pixel arrays (tileW*tileH*4), so they can be stored in IndexedDB as-is and
// re-packed into an atlas PNG on export. Map cells hold a tile index, or EMPTY (-1).

export const EMPTY = -1;
export const MAX_MAP = 256;          // tiles per side
export const MAX_TILE = 128;         // pixels per tile side
export const MAX_TILES = 4096;
export const MAX_LAYERS = 16;
export const COLLISIONS = ['none', 'solid', 'platform'];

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
    tiles: [],                 // [{ px: Uint8ClampedArray, collision: 'none'|'solid'|'platform' }]
    map: { w: mapW, h: mapH, layers: [], nextLayerId: 1 },
    view: null,                // last zoom/pan, restored on open
  };
  addLayer(p, 'Ground');
  return p;
}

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

/** Fill a rectangle of cells with the stamp repeated (anchored at the rectangle's corner). */
export function fillRect(ch, st, x0, y0, x1, y1) {
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) ch.set(x, y, patternAt(st, x, y, xa, ya));
}

/** Flood fill: every 4-connected cell with the same tile as (x, y) gets the stamp pattern. */
export function floodFill(ch, map, layer, st, x, y) {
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
  for (const i of region) { const cx = i % map.w, cy = (i - cx) / map.w; ch.set(cx, cy, patternAt(st, cx, cy, x, y)); }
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
  for (const l of p.map.layers) for (const t of l.data) if (t >= 0 && t < n.length) n[t]++;
  return n;
}

/**
 * Remove tiles by index. Cells using them become empty and every later index shifts down so the
 * map keeps pointing at the same pictures. Returns undo info.
 */
export function removeTiles(p, indexes) {
  const del = new Set(indexes.filter(i => i >= 0 && i < p.tiles.length));
  if (!del.size) return null;
  const before = { tiles: p.tiles.slice(), data: p.map.layers.map(l => l.data.slice()) };
  const remap = new Int32Array(p.tiles.length);
  let k = 0;
  for (let i = 0; i < p.tiles.length; i++) remap[i] = del.has(i) ? EMPTY : k++;
  p.tiles = p.tiles.filter((_, i) => !del.has(i));
  for (const l of p.map.layers) for (let i = 0; i < l.data.length; i++) { const t = l.data[i]; if (t >= 0) l.data[i] = t < remap.length ? remap[t] : EMPTY; }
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
  for (const l of p.map.layers) for (let i = 0; i < l.data.length; i++) if (l.data[i] >= 0) l.data[i] = remap[l.data[i]];
  return true;
}

export function cycleCollision(c) { return COLLISIONS[(COLLISIONS.indexOf(c) + 1) % COLLISIONS.length]; }

/** Per-cell collision for the whole map: the "strongest" flag of any visible layer's tile (solid > platform > none). */
export function collisionGrid(p, { visibleOnly = true } = {}) {
  const m = p.map, out = new Uint8Array(m.w * m.h); // 0 none, 1 solid, 2 platform
  for (const l of m.layers) {
    if (visibleOnly && !l.visible) continue;
    for (let i = 0; i < l.data.length; i++) {
      const t = l.data[i];
      if (t < 0 || !p.tiles[t]) continue;
      const c = p.tiles[t].collision;
      if (c === 'solid') out[i] = 1;
      else if (c === 'platform' && out[i] === 0) out[i] = 2;
    }
  }
  return out;
}

/** Map bounds actually used (for "crop to content" and thumbnails). null when the map is empty. */
export function usedBounds(p) {
  const m = p.map;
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
  return {
    ...p,
    tiles: p.tiles.map(t => ({ px: t.px.slice(), collision: t.collision })),
    map: { ...p.map, layers: p.map.layers.map(l => ({ ...l, data: l.data.slice() })) },
    view: p.view ? { ...p.view } : null,
  };
}

/** Make sure a project read from storage or a file has every field (older/foreign files). Throws on garbage. */
export function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Not a Tileset Creator project');
  const tileW = clampInt(raw.tileW, 1, MAX_TILE), tileH = clampInt(raw.tileH, 1, MAX_TILE);
  const size = tileW * tileH * 4;
  const tiles = (raw.tiles || []).slice(0, MAX_TILES).map(t => {
    const px = t.px instanceof Uint8ClampedArray ? t.px : new Uint8ClampedArray(t.px || []);
    if (px.length !== size) throw new Error('A tile has the wrong size');
    return { px, collision: COLLISIONS.includes(t.collision) ? t.collision : 'none' };
  });
  const m = raw.map || {};
  const w = clampInt(m.w, 1, MAX_MAP), h = clampInt(m.h, 1, MAX_MAP);
  let nextLayerId = 1;
  const layers = (m.layers || []).slice(0, MAX_LAYERS).map(l => {
    const data = l.data instanceof Int32Array ? l.data : Int32Array.from(l.data || []);
    if (data.length !== w * h) throw new Error('A layer has the wrong size');
    for (let i = 0; i < data.length; i++) if (data[i] >= tiles.length || data[i] < EMPTY) data[i] = EMPTY;
    const id = Number.isFinite(l.id) ? l.id : nextLayerId;
    nextLayerId = Math.max(nextLayerId, id + 1);
    return { id, name: String(l.name || 'Layer').slice(0, 40), visible: l.visible !== false, opacity: Math.max(0, Math.min(1, Number(l.opacity ?? 1))), data };
  });
  const p = {
    id: raw.id || uid(), name: String(raw.name || 'Untitled map').slice(0, 60),
    created: raw.created || Date.now(), modified: raw.modified || Date.now(),
    tileW, tileH, tileCols: clampInt(raw.tileCols ?? 8, 1, MAX_COLS), tiles,
    map: { w, h, layers, nextLayerId: Math.max(nextLayerId, m.nextLayerId || 0) },
    view: raw.view && Number.isFinite(raw.view.zoom) ? { zoom: raw.view.zoom, x: +raw.view.x || 0, y: +raw.view.y || 0 } : null,
  };
  if (!p.map.layers.length) addLayer(p, 'Ground');
  return p;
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
      tiles: p.tiles.map(t => ({ px: b64(t.px), collision: t.collision })),
      map: { w: p.map.w, h: p.map.h, nextLayerId: p.map.nextLayerId,
        layers: p.map.layers.map(l => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, data: b64(new Uint8Array(l.data.buffer, l.data.byteOffset, l.data.byteLength)) })) },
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
    tiles: (d.tiles || []).map(t => ({ px: new Uint8ClampedArray(unb64(t.px)), collision: t.collision })),
    map: { w: d.map?.w, h: d.map?.h, nextLayerId: d.map?.nextLayerId,
      layers: (d.map?.layers || []).map(l => { const u = unb64(l.data); return { ...l, data: new Int32Array(u.buffer, u.byteOffset, u.byteLength >> 2).slice() }; }) },
  };
  return normalizeProject(raw);
}
