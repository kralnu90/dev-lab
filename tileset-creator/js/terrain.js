// Terrains (autotiles): paint "grass" and each cell picks the tile whose edges match its neighbours.
//
// Two kinds, the same ones Godot and Tiled offer:
//  - 'sides' (16 tiles): looks at the 4 sides. Mask bits N=1 E=2 S=4 W=8.
//  - 'blob'  (47 tiles): sides and corners. Bits N=1 NE=2 E=4 SE=8 S=16 SW=32 W=64 NW=128; a corner
//    only counts when both sides next to it are also terrain (otherwise it can't be seen), which
//    leaves 47 different tiles.
// A terrain is { id, name, kind, masks: { [mask]: [tile, …variants] }, base }. Cells off the map count
// as terrain, so a ground layer runs cleanly to the map edge.
//
// Transitions: a terrain can sit on another (`base`: e.g. Sand on Grass). Its edge tiles show the base
// in their open parts, erasing it puts the base back, and for the base's own edges a cell of a terrain
// sitting on it counts as the base, so grass never draws an edge against sand.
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

export function newTerrain(name = 'Terrain', kind = 'blob', base = null) {
  return { id: uid(), name: String(name).slice(0, 40), kind: kind === 'sides' ? 'sides' : 'blob', masks: {}, base };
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
 * Helpers for a group of terrains: which terrain owns a tile, and the "counts as" test used for each
 * terrain's masks (its own tiles, plus tiles of any terrain sitting on it, directly or further up).
 */
export function terrainIndex(all) {
  const owner = new Map();
  for (const tr of all) for (const t of members(tr)) if (!owner.has(t)) owner.set(t, tr);
  const byId = new Map(all.map(t => [t.id, t]));
  const sitsOn = (tr, base) => { for (let t = tr, n = 0; t && n < 8; t = byId.get(t.base), n++) if (t === base) return true; return false; };
  const ownerOf = v => (v >= 0 ? owner.get(tileOf(v)) || null : null);
  const countsAs = tr => v => { const o = ownerOf(v); return !!o && sitsOn(o, tr); };
  return { ownerOf, countsAs, byId };
}

/**
 * Paint (or erase) terrain at `cells` ([[x, y], …]) on a layer, then fix up every touched cell and
 * its neighbours (whatever terrain they belong to). Erase only removes cells of this terrain and puts
 * its base back if it has one. `all` = every terrain in the project. Returns the changed indexes.
 */
export function paintTerrain(ch, map, layer, tr, cells, erase = false, all = [tr]) {
  if (!all.includes(tr)) all = [...all, tr];
  if (!members(tr).size) return [];
  const ix = terrainIndex(all);
  const own = v => ix.ownerOf(v) === tr;
  const base = tr.base ? ix.byId.get(tr.base) : null;
  const touched = new Set();
  for (const [x, y] of cells) {
    if (!inMap(map, x, y)) continue;
    const i = y * map.w + x;
    if (erase) {
      if (own(layer.data[i])) { ch.set(x, y, base && members(base).size ? tileFor(base, FULL(base.kind), x, y) : EMPTY); touched.add(i); }
    } else { if (!own(layer.data[i])) ch.set(x, y, tileFor(tr, FULL(tr.kind), x, y)); touched.add(i); }
  }
  const fix = new Set();
  for (const i of touched) {
    const x = i % map.w, y = (i - x) / map.w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inMap(map, x + dx, y + dy)) fix.add((y + dy) * map.w + x + dx);
  }
  // Re-fit with the masks computed from the state before this pass changes anything else.
  const updates = [];
  for (const i of fix) {
    const o = ix.ownerOf(layer.data[i]);
    if (!o) continue;
    const x = i % map.w, y = (i - x) / map.w;
    updates.push([x, y, tileFor(o, maskAt(map, layer, x, y, o.kind, ix.countsAs(o)), x, y)]);
  }
  for (const [x, y, t] of updates) ch.set(x, y, t);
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
  const under = style.under; // transition terrains: the base shows through instead of transparency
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
    if (!inside(x, y)) {
      if (under) { const c = r() < 0.12 ? under.light : under.fill[Math.floor(r() * under.fill.length)]; const [R, G, B] = hex(c), o = (y * tw + x) * 4; px[o] = R; px[o + 1] = G; px[o + 2] = B; px[o + 3] = 255; }
      else r(); // keep the random sequence the same either way
      continue;
    }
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

const GRASS = { fill: ['#3f9a3a', '#47a83f', '#3a8f36'], light: '#6fcf4f' };
export const STARTER_TERRAINS = [
  { name: 'Grass', kind: 'blob', style: { ...GRASS, edge: '#235c25', edgeTop: '#8be06a' } },
  { name: 'Water', kind: 'sides', style: { fill: ['#2f7fd1', '#2a74c2'], light: '#8fd3ff', edge: '#e8f6ff' } },
  // A transition: sand paths on grass (the open parts of each tile show grass).
  { name: 'Sand', kind: 'blob', base: 'Grass', style: { fill: ['#e8cf86', '#e0c57a'], light: '#fff0b3', edge: '#b8954f', under: GRASS } },
];

/** Tiles for a starter terrain, in slot order: [{ mask, px }]. */
export function starterTerrainTiles(def, tw, th) {
  return masksFor(def.kind).map((mask, k) => ({ mask, px: drawTerrainTile(tw, th, mask, def.kind, def.style, 777 + k * 131 + tw) }));
}
