// Export formats. Pure data builders (no DOM); export.js turns them into files.
//  - Tiled map (.tmj) + tileset (.tsj): JSON formats that Tiled opens directly, and that Godot
//    (via Tiled importer plugins), Defold, Phaser, LÖVE (STI), MonoGame and others read.
//  - Kralnu Dev Lab assets: `tileset` and `tilemap` in the shared wrapper (shared/ASSET-FORMAT.md).
import { EMPTY, layoutCols, collisionGrid, tileOf, flagsOf, FLIP_H, FLIP_V, FLIP_D } from './model.js';
import { masksFor } from './terrain.js';

export const slug = s => (String(s || 'map').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 40)) || 'map';

/**
 * Names of every file in a game pack, so exports and their JSON always agree. The tileset files are
 * shared; map files get the level name added when a project has more than one level.
 */
export function packNames(p, map = p.map) {
  const base = slug(p.name);
  const lv = p.levels && p.levels.length > 1 ? `${base}-${levelSlug(p, map)}` : base;
  return {
    base, level: lv,
    tilesetPng: `${base}-tileset.png`,
    tsj: `${base}-tileset.tsj`,
    kdlTileset: `${base}.tileset.json`,
    godotTileset: `${base}-tileset.tres`,
    mapPng: `${lv}-map.png`,
    tmj: `${lv}.tmj`,
    kdlTilemap: `${lv}.tilemap.json`,
    godotScene: `${lv}.tscn`,
  };
}
/** A file-safe level name, unique within the project (two levels called "Cave" become cave and cave-2). */
export function levelSlug(p, map) {
  const used = new Map();
  for (const m of p.levels) {
    let s = slug(m.name), k = s, n = 2;
    while ([...used.values()].includes(k)) k = `${s}-${n++}`;
    used.set(m, k);
    if (m === map) return k;
  }
  return slug(map.name);
}

/** A property value as Tiled wants it: { name, type, value }. */
function tiledProp(name, value) {
  const type = typeof value === 'boolean' ? 'bool' : typeof value === 'number' ? (Number.isInteger(value) ? 'int' : 'float') : 'string';
  return { name, type, value };
}

function tiledTileProps(p) {
  const tiles = [];
  p.tiles.forEach((t, id) => {
    const e = { id };
    const props = [];
    if (t.collision && t.collision !== 'none') { e.type = t.collision; props.push(tiledProp('collision', t.collision)); }
    for (const [k, v] of Object.entries(t.props || {})) if (k !== 'collision') props.push(tiledProp(k, v));
    if (props.length) e.properties = props;
    if (t.anim) e.animation = t.anim.map(f => ({ tileid: f.tile, duration: f.ms }));
    if (Object.keys(e).length > 1) tiles.push(e);
  });
  return tiles;
}

/** Tiled "wangsets" (its name for terrains): corner+edge sets for blob, edge sets for sides. */
function tiledWangsets(p) {
  return (p.terrains || []).map(tr => {
    const wangtiles = [];
    // Tiled wangid order: top, top-right, right, bottom-right, bottom, bottom-left, left, top-left (0 = other, 1 = this terrain).
    for (const m of masksFor(tr.kind)) for (const t of tr.masks[m] || []) {
      const b = bit => (m & bit ? 1 : 0);
      const id = tr.kind === 'sides'
        ? [b(1), 0, b(2), 0, b(4), 0, b(8), 0]
        : [b(1), b(2), b(4), b(8), b(16), b(32), b(64), b(128)];
      wangtiles.push({ tileid: t, wangid: id });
    }
    const base = tr.base && p.terrains.find(t => t.id === tr.base);
    // A transition terrain (Sand on Grass) uses colour 2 for its base wherever it isn't itself.
    if (base) for (const w of wangtiles) w.wangid = w.wangid.map((v, k) => (v ? 1 : (tr.kind === 'sides' && k % 2 ? 0 : 2)));
    const colors = [{ name: tr.name, color: '#4fae4a', probability: 1, tile: -1 }];
    if (base) colors.push({ name: base.name, color: '#3f9a3a', probability: 1, tile: -1 });
    return { name: tr.name, type: tr.kind === 'sides' ? 'edge' : 'mixed', tile: -1, colors, wangtiles };
  });
}

/** Tiled gid for a cell: tile + 1 with Tiled's flip bits (H 0x80000000, V 0x40000000, D 0x20000000). */
export function tiledGid(v) {
  if (v === EMPTY || v < 0) return 0;
  const f = flagsOf(v);
  let g = tileOf(v) + 1;
  if (f & FLIP_H) g += 0x80000000;
  if (f & FLIP_V) g += 0x40000000;
  if (f & FLIP_D) g += 0x20000000;
  return g;
}

/** Tiled tileset JSON (.tsj, Tiled 1.10+ format). */
export function tiledTileset(p, { image, cols = layoutCols(p) } = {}) {
  const rows = Math.max(1, Math.ceil(p.tiles.length / cols));
  return {
    type: 'tileset', version: '1.10', tiledversion: '1.11.0',
    name: p.name, image: image || packNames(p).tilesetPng,
    imagewidth: cols * p.tileW, imageheight: rows * p.tileH,
    tilewidth: p.tileW, tileheight: p.tileH, tilecount: p.tiles.length, columns: cols,
    margin: 0, spacing: 0,
    tiles: tiledTileProps(p),
    ...(p.terrains && p.terrains.length ? { wangsets: tiledWangsets(p) } : {}),
  };
}

/**
 * Tiled map JSON (.tmj). Tile layers use global ids: 0 = empty, tile i = i + 1 (firstgid 1).
 * embedTileset true puts the tileset inside the map (one file + PNG), else it points at the .tsj.
 */
export function tiledMap(p, { embedTileset = false, cols, map = p.map } = {}) {
  const names = packNames(p, map);
  const ts = tiledTileset(p, { cols });
  let tilesetRef = { firstgid: 1, source: names.tsj };
  if (embedTileset) {
    const { type: _t, version: _v, tiledversion: _tv, ...rest } = ts; // embedded tilesets don't carry these
    tilesetRef = { firstgid: 1, ...rest };
  }
  return {
    type: 'map', version: '1.10', tiledversion: '1.11.0',
    orientation: 'orthogonal', renderorder: 'right-down',
    width: map.w, height: map.h, tilewidth: p.tileW, tileheight: p.tileH,
    infinite: false, compressionlevel: -1,
    nextlayerid: map.layers.length + 2, nextobjectid: (map.nextObjectId || 1),
    properties: [{ name: 'madeWith', type: 'string', value: 'Kralnu Dev Lab – Tileset Creator' }, { name: 'level', type: 'string', value: map.name }],
    layers: [
      ...map.layers.map((l, k) => ({
        id: k + 1, name: l.name, type: 'tilelayer',
        x: 0, y: 0, width: map.w, height: map.h,
        opacity: l.opacity, visible: l.visible,
        data: Array.from(l.data, tiledGid),
      })),
      ...((map.objects || []).length ? [{
        id: map.layers.length + 1, name: 'Objects', type: 'objectgroup', draworder: 'topdown', x: 0, y: 0, opacity: 1, visible: true,
        objects: map.objects.map(o => ({
          id: o.id, name: o.name, type: o.type, x: o.x, y: o.y, width: o.w, height: o.h, rotation: 0, visible: true,
          ...(!o.w && !o.h ? { point: true } : {}),
          ...(o.props ? { properties: Object.entries(o.props).map(([k, v]) => tiledProp(k, v)) } : {}),
        })),
      }] : []),
    ],
    tilesets: [tilesetRef],
  };
}

/** Kralnu `tileset` asset data. */
export function kdlTilesetData(p, { image, cols = layoutCols(p) } = {}) {
  return {
    image: image || packNames(p).tilesetPng,
    tileWidth: p.tileW, tileHeight: p.tileH,
    columns: cols, rows: Math.max(1, Math.ceil(p.tiles.length / cols)), count: p.tiles.length,
    tiles: p.tiles.map((t, i) => ({
      index: i, collision: t.collision || 'none',
      ...(t.anim ? { animation: t.anim.map(f => ({ tile: f.tile, ms: f.ms })) } : {}),
      ...(t.props ? { properties: { ...t.props } } : {}),
    })),
    terrains: (p.terrains || []).map(tr => ({ name: tr.name, kind: tr.kind, masks: tr.masks, ...(tr.base ? { base: (p.terrains.find(t => t.id === tr.base) || {}).name } : {}) })),
  };
}

/**
 * Kralnu `tilemap` asset data. Layers hold tile indexes (-1 = empty), row by row from the top-left,
 * plus a `flags` array when any cell is flipped or rotated.
 * `collision` is ready to use in a game: one number per cell (0 none, 1 solid, 2 platform), worked
 * out from every visible layer.
 */
export function kdlTilemapData(p, { tilesetId, tilesetFile, map = p.map } = {}) {
  return {
    level: map.name,
    tileset: { id: tilesetId || null, file: tilesetFile || packNames(p).kdlTileset },
    width: map.w, height: map.h, tileWidth: p.tileW, tileHeight: p.tileH,
    layers: map.layers.map(l => {
      const out = { name: l.name, visible: l.visible, opacity: l.opacity, data: Array.from(l.data, tileOf) };
      // Only when something is flipped: 1 = mirrored left-right, 2 = up-down, 4 = swapped x/y (applied first).
      if (l.data.some(v => flagsOf(v))) out.flags = Array.from(l.data, flagsOf);
      return out;
    }),
    collision: { legend: { 0: 'none', 1: 'solid', 2: 'platform' }, data: Array.from(collisionGrid(p, { map })) },
    // Objects in map pixels: x, y = top-left, or the point itself when w = h = 0.
    objects: (map.objects || []).map(o => ({ id: o.id, name: o.name, type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, ...(o.props ? { properties: { ...o.props } } : {}) })),
  };
}
