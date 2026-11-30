// Export formats. Pure data builders (no DOM); export.js turns them into files.
//  - Tiled map (.tmj) + tileset (.tsj): JSON formats that Tiled opens directly, and that Godot
//    (via Tiled importer plugins), Defold, Phaser, LÖVE (STI), MonoGame and others read.
//  - Kralnu Dev Lab assets: `tileset` and `tilemap` in the shared wrapper (shared/ASSET-FORMAT.md).
import { EMPTY, layoutCols, collisionGrid } from './model.js';

export const slug = s => (String(s || 'map').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 40)) || 'map';

/** Names of every file in a game pack, so exports and their JSON always agree. */
export function packNames(p) {
  const base = slug(p.name);
  return {
    base,
    tilesetPng: `${base}-tileset.png`,
    mapPng: `${base}-map.png`,
    tmj: `${base}.tmj`,
    tsj: `${base}-tileset.tsj`,
    kdlTileset: `${base}.tileset.json`,
    kdlTilemap: `${base}.tilemap.json`,
  };
}

function tiledTileProps(p) {
  const tiles = [];
  p.tiles.forEach((t, id) => {
    if (t.collision && t.collision !== 'none') {
      tiles.push({ id, type: t.collision, properties: [{ name: 'collision', type: 'string', value: t.collision }] });
    }
  });
  return tiles;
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
  };
}

/**
 * Tiled map JSON (.tmj). Tile layers use global ids: 0 = empty, tile i = i + 1 (firstgid 1).
 * embedTileset true puts the tileset inside the map (one file + PNG), else it points at the .tsj.
 */
export function tiledMap(p, { embedTileset = false, cols } = {}) {
  const names = packNames(p);
  const ts = tiledTileset(p, { cols });
  let tilesetRef = { firstgid: 1, source: names.tsj };
  if (embedTileset) {
    const { type: _t, version: _v, tiledversion: _tv, ...rest } = ts; // embedded tilesets don't carry these
    tilesetRef = { firstgid: 1, ...rest };
  }
  return {
    type: 'map', version: '1.10', tiledversion: '1.11.0',
    orientation: 'orthogonal', renderorder: 'right-down',
    width: p.map.w, height: p.map.h, tilewidth: p.tileW, tileheight: p.tileH,
    infinite: false, compressionlevel: -1,
    nextlayerid: p.map.layers.length + 1, nextobjectid: 1,
    properties: [{ name: 'madeWith', type: 'string', value: 'Kralnu Dev Lab – Tileset Creator' }],
    layers: p.map.layers.map((l, k) => ({
      id: k + 1, name: l.name, type: 'tilelayer',
      x: 0, y: 0, width: p.map.w, height: p.map.h,
      opacity: l.opacity, visible: l.visible,
      data: Array.from(l.data, t => (t === EMPTY ? 0 : t + 1)),
    })),
    tilesets: [tilesetRef],
  };
}

/** Kralnu `tileset` asset data. */
export function kdlTilesetData(p, { image, cols = layoutCols(p) } = {}) {
  return {
    image: image || packNames(p).tilesetPng,
    tileWidth: p.tileW, tileHeight: p.tileH,
    columns: cols, rows: Math.max(1, Math.ceil(p.tiles.length / cols)), count: p.tiles.length,
    tiles: p.tiles.map((t, i) => ({ index: i, collision: t.collision || 'none' })),
  };
}

/**
 * Kralnu `tilemap` asset data. Layers hold tile indexes (-1 = empty), row by row from the top-left.
 * `collision` is ready to use in a game: one number per cell (0 none, 1 solid, 2 platform), worked
 * out from every visible layer.
 */
export function kdlTilemapData(p, { tilesetId, tilesetFile } = {}) {
  return {
    tileset: { id: tilesetId || null, file: tilesetFile || packNames(p).kdlTileset },
    width: p.map.w, height: p.map.h, tileWidth: p.tileW, tileHeight: p.tileH,
    layers: p.map.layers.map(l => ({ name: l.name, visible: l.visible, opacity: l.opacity, data: Array.from(l.data) })),
    collision: { legend: { 0: 'none', 1: 'solid', 2: 'platform' }, data: Array.from(collisionGrid(p)) },
  };
}
