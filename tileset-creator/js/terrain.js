// Terrains (autotiles): paint "grass" and each cell picks the tile whose edges match its neighbours.
//
// Two kinds, the same ones Godot and Tiled offer:
//  - 'sides' (16 tiles): looks at the 4 sides. Mask bits N=1 E=2 S=4 W=8.
//  - 'blob'  (47 tiles): sides and corners. Bits N=1 NE=2 E=4 SE=8 S=16 SW=32 W=64 NW=128; a corner
//    only counts when both sides next to it are also terrain (otherwise it can't be seen), which
//    leaves 47 different tiles.
// A terrain is { id, name, kind, masks: { [mask]: [tile, …variants] } }. Cells off the map count as
// terrain, so a ground layer runs cleanly to the map edge.
import { EMPTY, inMap, tileOf, uid } from './model.js';

export const N = 1, NE = 2, E = 4, SE = 8, S = 16, SW = 32, W = 64, NW = 128;
const SN = 1, SE_ = 2, SS = 4, SW_ = 8; // sides kind

/** Drop corner bits that can't be seen (corner set but a side next to it isn't). */
export function normBlob(m) {
  if (!(m & N && m & E)) m &= ~NE;
  if (!(m & S && m & E)) m &= ~SE;
  if (!(m & S && m & W)) m &= ~SW;
  if (!(m & N && m & W)) m &= ~NW;
  return m;
}
export const BLOB_MASKS = [...new Set([...Array(256).keys()].map(normBlob))].sort((a, b) => a - b);
export const SIDE_MASKS = [...Array(16).keys()];
export const masksFor = kind => (kind === 'sides' ? SIDE_MASKS : BLOB_MASKS);
export const FULL = kind => (kind === 'sides' ? 15 : 255);

export function newTerrain(name = 'Terrain', kind = 'blob') {
  return { id: uid(), name: String(name).slice(0, 40), kind: kind === 'sides' ? 'sides' : 'blob', masks: {} };
}

export function members(tr) {
  const s = new Set();
  for (const list of Object.values(tr.masks)) for (const t of list) s.add(t);
  return s;
}

/** Which mask a cell would need, from which of its neighbours are terrain. */
export function maskAt(map, layer, x, y, kind, isMember) {
  const on = (dx, dy) => {
    const nx = x + dx, ny = y + dy;
    return !inMap(map, nx, ny) || isMember(layer.data[ny * map.w + nx]);
  };
  if (kind === 'sides') return (on(0, -1) ? SN : 0) | (on(1, 0) ? SE_ : 0) | (on(0, 1) ? SS : 0) | (on(-1, 0) ? SW_ : 0);
  let m = 0;
  if (on(0, -1)) m |= N; if (on(1, -1)) m |= NE; if (on(1, 0)) m |= E; if (on(1, 1)) m |= SE;
  if (on(0, 1)) m |= S; if (on(-1, 1)) m |= SW; if (on(-1, 0)) m |= W; if (on(-1, -1)) m |= NW;
  return normBlob(m);
}

/** Stable per-cell choice between variants (so redrawing a neighbour doesn't reshuffle). */
const cellHash = (x, y) => { let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); return (h ^ (h >>> 15)) >>> 0; };

/**
 * The tile for a mask. When the exact tile is missing, fall back to the closest one that exists:
 * fewer corners first, then sides only, then the full tile, then anything.
 */
export function tileFor(tr, mask, x = 0, y = 0) {
  const pick = list => list[cellHash(x, y) % list.length];
  if (tr.masks[mask]) return pick(tr.masks[mask]);
  if (tr.kind === 'blob') {
    // try removing corners one at a time (keeps the sides, which matter most)
    let best = null, bestScore = -1;
    for (const k of Object.keys(tr.masks)) {
      const m = Number(k);
      if ((m & (N | E | S | W)) !== (mask & (N | E | S | W))) continue;
      if ((m & ~mask) !== 0) continue; // never add corners that aren't there
      const score = popcount(m);
      if (score > bestScore) { best = m; bestScore = score; }
    }
    if (best != null) return pick(tr.masks[best]);
  }
  const full = FULL(tr.kind);
  if (tr.masks[full]) return pick(tr.masks[full]);
  const any = Object.values(tr.masks)[0];
  return any ? pick(any) : EMPTY;
}
const popcount = m => { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; };

/**
 * Paint (or erase) terrain at `cells` ([[x, y], …]) on a layer, then fix up every touched cell and
 * its neighbours. Erase only removes cells that belong to this terrain. Returns the changed indexes.
 */
export function paintTerrain(ch, map, layer, tr, cells, erase = false) {
  const set = members(tr);
  if (!set.size) return [];
  const isMember = v => v >= 0 && set.has(tileOf(v));
  const full = tileFor(tr, FULL(tr.kind));
  const touched = new Set();
  for (const [x, y] of cells) {
    if (!inMap(map, x, y)) continue;
    const i = y * map.w + x;
    if (erase) { if (isMember(layer.data[i])) { ch.set(x, y, EMPTY); touched.add(i); } }
    else { if (!isMember(layer.data[i])) ch.set(x, y, full); touched.add(i); }
  }
  const fix = new Set();
  for (const i of touched) {
    const x = i % map.w, y = (i - x) / map.w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inMap(map, x + dx, y + dy)) fix.add((y + dy) * map.w + x + dx);
  }
  for (const i of fix) {
    if (!isMember(layer.data[i])) continue;
    const x = i % map.w, y = (i - x) / map.w;
    ch.set(x, y, tileFor(tr, maskAt(map, layer, x, y, tr.kind, isMember), x, y));
  }
  return [...fix];
}

/** Fill the terrain's slots in mask order from a list of tile indexes (e.g. a block picked in the tileset). */
export function assignInOrder(tr, tiles) {
  const order = masksFor(tr.kind);
  tr.masks = {};
  order.forEach((m, k) => { if (tiles[k] != null && tiles[k] >= 0) tr.masks[m] = [tiles[k]]; });
  return tr;
}

export const slotCount = tr => masksFor(tr.kind).filter(m => tr.masks[m]).length;

/* ---------- starter terrains: drawn by code to any tile size ---------- */

function rngf(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/**
 * Draw one terrain tile for a mask: fill where the terrain is, a border line along open edges,
 * rounded outside corners and notched inside corners.
 * style: { fill: [colours], light, edge, edgeTop? } kind: 'blob' | 'sides'
 */
export function drawTerrainTile(tw, th, mask, kind, style, seed) {
  const px = new Uint8ClampedArray(tw * th * 4), r = rngf(seed);
  const has = kind === 'sides'
    ? { n: mask & SN, e: mask & SE_, s: mask & SS, w: mask & SW_, ne: 1, se: 1, sw: 1, nw: 1 }
    : { n: mask & N, e: mask & E, s: mask & S, w: mask & W, ne: mask & NE, se: mask & SE, sw: mask & SW, nw: mask & NW };
  if (kind === 'sides') { has.ne = has.n && has.e; has.se = has.s && has.e; has.sw = has.s && has.w; has.nw = has.n && has.w; }
  const m = Math.max(1, Math.round(tw / 8)), b = Math.max(1, Math.round(tw / 16));
  const inside = (x, y) => {
    if (!has.n && y < m) return false;
    if (!has.s && y >= th - m) return false;
    if (!has.w && x < m) return false;
    if (!has.e && x >= tw - m) return false;
    // inside corners: both sides join but the diagonal doesn't → small notch
    if (has.n && has.w && !has.nw && x < m && y < m) return false;
    if (has.n && has.e && !has.ne && x >= tw - m && y < m) return false;
    if (has.s && has.w && !has.sw && x < m && y >= th - m) return false;
    if (has.s && has.e && !has.se && x >= tw - m && y >= th - m) return false;
    // round the outside corners a little
    const rr = m * 1.5;
    if (!has.n && !has.w && x < rr + m && y < rr + m && Math.hypot(x - (m + rr), y - (m + rr)) > rr + 0.5 && x < m + rr && y < m + rr) return false;
    if (!has.n && !has.e && x >= tw - m - rr && y < rr + m && Math.hypot(x - (tw - 1 - m - rr), y - (m + rr)) > rr + 0.5) return false;
    if (!has.s && !has.w && x < rr + m && y >= th - m - rr && Math.hypot(x - (m + rr), y - (th - 1 - m - rr)) > rr + 0.5) return false;
    if (!has.s && !has.e && x >= tw - m - rr && y >= th - m - rr && Math.hypot(x - (tw - 1 - m - rr), y - (th - 1 - m - rr)) > rr + 0.5) return false;
    return true;
  };
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    if (!inside(x, y)) continue;
    let near = false;
    for (let dy = -b; dy <= b && !near; dy++) for (let dx = -b; dx <= b && !near; dx++) {
      const nx = x + dx, ny = y + dy;
      // edges that continue into a neighbour tile are not borders
      if (nx < 0 && has.w || nx >= tw && has.e || ny < 0 && has.n || ny >= th && has.s) continue;
      if (nx < 0 || ny < 0 || nx >= tw || ny >= th) { near = true; continue; }
      if (!inside(nx, ny)) near = true;
    }
    let c;
    if (near) c = style.edgeTop && !has.n && y < th / 2 ? style.edgeTop : style.edge;
    else c = r() < 0.12 ? style.light : style.fill[Math.floor(r() * style.fill.length)];
    const [R, G, B] = hex(c), o = (y * tw + x) * 4;
    px[o] = R; px[o + 1] = G; px[o + 2] = B; px[o + 3] = 255;
  }
  return px;
}

export const STARTER_TERRAINS = [
  { name: 'Grass', kind: 'blob', style: { fill: ['#3f9a3a', '#47a83f', '#3a8f36'], light: '#6fcf4f', edge: '#235c25', edgeTop: '#8be06a' } },
  { name: 'Water', kind: 'sides', style: { fill: ['#2f7fd1', '#2a74c2'], light: '#8fd3ff', edge: '#e8f6ff' } },
];

/** Tiles for a starter terrain, in slot order: [{ mask, px }]. */
export function starterTerrainTiles(def, tw, th) {
  return masksFor(def.kind).map((mask, k) => ({ mask, px: drawTerrainTile(tw, th, mask, def.kind, def.style, 777 + k * 131 + tw) }));
}
