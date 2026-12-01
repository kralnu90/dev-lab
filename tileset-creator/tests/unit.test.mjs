// Tileset Creator unit tests (Node, no dependencies):  node tileset-creator/tests/unit.test.mjs
// Covers: map editing (stamps, rect, flood fill, lines), layers, resize with anchors, tile removal and
// reordering (the map follows), collision grid, slicing (margins, gaps, empty + duplicate skipping),
// Pixel Art compositing, starter tiles, atlas packing, Tiled + KDL exports, project file round trip, undo.
import * as M from '../js/model.js';
import { sliceImage, gridFor, guessTileSize, spriteToImage, compositeSpriteFrame, placeSlice } from '../js/slice.js';
import { starterTiles } from '../js/starter.js';
import { tiledMap, tiledTileset, kdlTilemapData, kdlTilesetData, packNames, slug, tiledGid } from '../js/formats.js';
import * as T from '../js/terrain.js';
import { History } from '../js/history.js';
import fs from 'node:fs';

let pass = 0, fail = 0;
const results = [];
function test(name, fn) {
  try { fn(); pass++; results.push('  ✓ ' + name); }
  catch (e) { fail++; results.push('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg || ''} expected ${B} got ${A}`); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }

// helpers
const solid = (tw, th, r, g, b, a = 255) => { const px = new Uint8ClampedArray(tw * th * 4); for (let i = 0; i < px.length; i += 4) { px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; } return px; };
function proj(w = 6, h = 4, nTiles = 4) {
  const p = M.createProject({ name: 'Test', tileW: 2, tileH: 2, mapW: w, mapH: h });
  for (let i = 0; i < nTiles; i++) p.tiles.push(M.newTile(2, 2, solid(2, 2, i * 40, 0, 0)));
  return p;
}
const row = (p, l, y) => Array.from(p.map.layers[l].data.subarray(y * p.map.w, (y + 1) * p.map.w));

/* ---------- project + cells ---------- */
test('createProject clamps sizes and starts with one empty layer', () => {
  const p = M.createProject({ tileW: 999, tileH: 0, mapW: 1000, mapH: -5 });
  eq([p.tileW, p.tileH, p.map.w, p.map.h], [M.MAX_TILE, 1, M.MAX_MAP, 1]);
  eq(p.map.layers.length, 1);
  ok(p.map.layers[0].data.every(t => t === M.EMPTY));
});
test('change tracker records first old value and drops no-op cells', () => {
  const p = proj(), L = p.map.layers[0], ch = M.changes(p.map, L);
  ch.set(1, 1, 2); ch.set(1, 1, 3); ch.set(2, 2, 0); ch.set(2, 2, M.EMPTY); ch.set(99, 0, 1);
  const list = ch.list();
  eq(list, [{ i: 1 * 6 + 1, before: -1, after: 3 }]);
  M.applyCellList(L, list, 'undo'); eq(M.getCell(p.map, L, 1, 1), -1);
  M.applyCellList(L, list, 'redo'); eq(M.getCell(p.map, L, 1, 1), 3);
});
test('stamp from tileset rectangle (any drag direction, past the end = empty)', () => {
  eq(M.stampFromTileset(4, 6, 3, 1, 1, 0), { w: 3, h: 2, cells: [1, 2, 3, 5, -1, -1] });
});
test('placeStamp clips at the map edge', () => {
  const p = proj(), L = p.map.layers[0], ch = M.changes(p.map, L);
  M.placeStamp(ch, { w: 2, h: 2, cells: [0, 1, 2, 3] }, 5, 3);
  eq(M.getCell(p.map, L, 5, 3), 0); eq(ch.size, 1);
});
test('fillRect repeats the stamp from the rectangle corner', () => {
  const p = proj(), L = p.map.layers[0];
  M.fillRect(M.changes(p.map, L), { w: 2, h: 1, cells: [1, 2] }, 4, 0, 0, 1);
  eq(row(p, 0, 0), [1, 2, 1, 2, 1, -1]); eq(row(p, 0, 1), [1, 2, 1, 2, 1, -1]);
});
test('flood fill only spreads through the same tile, 4-connected', () => {
  const p = proj(5, 3), L = p.map.layers[0], ch0 = M.changes(p.map, L);
  [[2, 0], [2, 1], [1, 2], [3, 2]].forEach(([x, y]) => ch0.set(x, y, 3)); // a wall with a diagonal gap at (2,2)
  const ch = M.changes(p.map, L);
  const n = M.floodFill(ch, p.map, L, M.stamp1(1), 0, 0);
  // left pocket only: the wall plus the two bottom blocks seal (2,2) and the right side off
  eq(row(p, 0, 0), [1, 1, 3, -1, -1]); eq(row(p, 0, 2), [1, 3, -1, 3, -1]);
  eq(n, 5);
  eq(M.floodFill(M.changes(p.map, L), p.map, L, M.stamp1(1), 9, 9), 0, 'outside');
});
test('flood fill with a pattern stamp anchors at the tapped cell', () => {
  const p = proj(4, 1), L = p.map.layers[0];
  M.floodFill(M.changes(p.map, L), p.map, L, { w: 2, h: 1, cells: [0, 1] }, 1, 0);
  eq(row(p, 0, 0), [1, 0, 1, 0]);
});
test('lineCells covers every step between points', () => {
  eq(M.lineCells(0, 0, 3, 1), [[0, 0], [1, 0], [2, 1], [3, 1]]);
  eq(M.lineCells(2, 2, 2, 2), [[2, 2]]);
});

/* ---------- layers + resize ---------- */
test('layers: add, duplicate, move, remove (never the last one)', () => {
  const p = proj();
  M.addLayer(p, 'Top'); M.changes(p.map, p.map.layers[0]).set(0, 0, 2);
  const d = M.duplicateLayer(p, 0);
  eq(p.map.layers.map(l => l.name), ['Ground', 'Ground copy', 'Top']); eq(d.data[0], 2);
  ok(new Set(p.map.layers.map(l => l.id)).size === 3, 'unique ids');
  M.moveLayer(p, 2, 0); eq(p.map.layers[0].name, 'Top');
  M.removeLayer(p, 0); M.removeLayer(p, 0); eq(M.removeLayer(p, 0), null); eq(p.map.layers.length, 1);
});
test('resizeMap keeps tiles in place with each anchor', () => {
  const p = proj(2, 2), L = () => p.map.layers[0];
  const ch = M.changes(p.map, L()); ch.set(0, 0, 0); ch.set(1, 1, 3);
  M.resizeMap(p, 4, 4, 8); // bottom-right anchor: old map moves to the bottom-right
  eq(M.getCell(p.map, L(), 2, 2), 0); eq(M.getCell(p.map, L(), 3, 3), 3); eq(M.getCell(p.map, L(), 0, 0), -1);
  const before = M.resizeMap(p, 1, 1, 0); // top-left crop
  eq(Array.from(L().data), [-1]); eq([before.w, before.h], [4, 4]);
});
test('resize centre anchor', () => {
  const p = proj(3, 3); M.changes(p.map, p.map.layers[0]).set(1, 1, 2);
  M.resizeMap(p, 5, 5, 4); eq(M.getCell(p.map, p.map.layers[0], 2, 2), 2);
});

/* ---------- tiles ---------- */
test('removeTiles empties their cells and shifts later indexes', () => {
  const p = proj(4, 1), L = p.map.layers[0];
  L.data.set([0, 1, 2, 3]);
  const before = M.removeTiles(p, [1]);
  eq(Array.from(L.data), [0, -1, 1, 2]); eq(p.tiles.length, 3);
  eq(before.tiles.length, 4);
});
test('moveTile reorders and the map still shows the same tiles', () => {
  const p = proj(4, 1), L = p.map.layers[0];
  L.data.set([0, 1, 2, 3]);
  const pics = Array.from(L.data, t => p.tiles[t].px[0]);
  M.moveTile(p, 3, 0);
  eq(Array.from(L.data, t => p.tiles[t].px[0]), pics);
  eq(Array.from(L.data), [1, 2, 3, 0]);
});
test('tileUsage counts every layer', () => {
  const p = proj(3, 1); M.addLayer(p);
  p.map.layers[0].data.set([0, 0, 1]); p.map.layers[1].data.set([1, -1, -1]);
  eq(Array.from(M.tileUsage(p)), [2, 2, 0, 0]);
});
test('collision grid: solid beats platform; hidden layers ignored', () => {
  const p = proj(3, 1); M.addLayer(p);
  p.tiles[1].collision = 'solid'; p.tiles[2].collision = 'platform';
  p.map.layers[0].data.set([2, 2, 0]); p.map.layers[1].data.set([1, -1, 2]);
  eq(Array.from(M.collisionGrid(p)), [1, 2, 2]);
  p.map.layers[1].visible = false;
  eq(Array.from(M.collisionGrid(p)), [2, 2, 0]);
  eq(M.cycleCollision('none'), 'solid'); eq(M.cycleCollision('platform'), 'none');
});
test('tileHash / samePixels ignore RGB of fully transparent pixels', () => {
  const a = solid(2, 2, 10, 20, 30, 0), b = solid(2, 2, 99, 1, 1, 0);
  ok(M.samePixels(a, b)); eq(M.tileHash(a), M.tileHash(b)); ok(M.isEmptyPixels(a));
  ok(!M.samePixels(solid(2, 2, 1, 1, 1), solid(2, 2, 1, 1, 2)));
});
test('usedBounds', () => {
  const p = proj(5, 5); eq(M.usedBounds(p), null);
  M.changes(p.map, p.map.layers[0]).set(1, 3, 0); M.changes(p.map, p.map.layers[0]).set(3, 2, 0);
  eq(M.usedBounds(p), { x0: 1, y0: 2, x1: 3, y1: 3 });
});
test('packAtlas lays tiles out row by row', () => {
  const p = proj(1, 1, 5);
  const a = M.packAtlas(p, 2);
  eq([a.width, a.height, a.cols, a.rows], [4, 6, 2, 3]);
  eq(a.data[(0 * 4 + 2) * 4], 40, 'tile 1 at column 1');
  eq(a.data[(4 * 4 + 0) * 4], 160, 'tile 4 at row 2');
  eq(a.data[(4 * 4 + 2) * 4 + 3], 0, 'unused slot transparent');
  p.tileCols = 0; eq(M.layoutCols(p), 8); p.tileCols = 500; eq(M.layoutCols(p), M.MAX_COLS);
});

/* ---------- slicing ---------- */
function img(w, h, fn) { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x, y); if (c) data.set(c, (y * w + x) * 4); } return { width: w, height: h, data }; }
test('gridFor with margin and spacing', () => {
  eq(gridFor(16, 16, 4, 4), { cols: 4, rows: 4 });
  eq(gridFor(1 + 4 + 1 + 4 + 1 + 4, 9, 4, 4, { offX: 1, offY: 1, gapX: 1, gapY: 1 }), { cols: 3, rows: 1 });
});
test('sliceImage skips empty and duplicate tiles and maps every cell', () => {
  // 4×1 tiles of 2×2: red, empty, red, blue
  const colors = [[255, 0, 0, 255], null, [255, 0, 0, 255], [0, 0, 255, 255]];
  const im = img(8, 2, x => colors[x >> 1]);
  const r = sliceImage(im, 2, 2);
  eq([r.tiles.length, r.empty, r.dupes, r.total], [2, 1, 1, 4]);
  eq(Array.from(r.map), [0, -1, 0, 1]);
  const keep = sliceImage(im, 2, 2, { skipEmpty: false, skipDupes: false });
  eq(keep.tiles.length, 4);
});
test('sliceImage dedupes against tiles already in the set', () => {
  const im = img(4, 2, x => (x < 2 ? [255, 0, 0, 255] : [0, 255, 0, 255]));
  const r = sliceImage(im, 2, 2, { existing: [solid(2, 2, 7, 7, 7), solid(2, 2, 0, 255, 0)] });
  eq(r.tiles.length, 1); eq(Array.from(r.map), [2, 1]);
});
test('sliceImage honours offset and gaps', () => {
  const im = img(7, 3, (x, y) => (y >= 1 && (x === 1 || x === 2 || x === 4 || x === 5) ? [x * 40, 0, 0, 255] : [0, 0, 0, 255]));
  const r = sliceImage(im, 2, 2, { offX: 1, offY: 1, gapX: 1, skipDupes: false });
  eq([r.cols, r.rows], [2, 1]);
  eq([r.tiles[0][0], r.tiles[1][4]], [40, 200]);
});
test('guessTileSize', () => {
  eq(guessTileSize(64, 48), { w: 16, h: 16 }); eq(guessTileSize(40, 40), { w: 8, h: 8 });
  eq(guessTileSize(96, 96, { w: 24, h: 24 }), { w: 24, h: 24 }); eq(guessTileSize(7, 7), { w: 16, h: 16 });
});
test('Pixel Art sprite: layers composite with opacity, frames side by side', () => {
  const red = (255 << 24 | 0 << 16 | 0 << 8 | 255) >>> 0;   // packed ABGR (ImageData byte order) = rgba(255,0,0,255)
  const blue = (255 << 24 | 255 << 16) >>> 0;
  const sprite = {
    width: 2, height: 1,
    layers: [{ id: 1, visible: true, opacity: 255 }, { id: 2, visible: true, opacity: 128 }, { id: 3, visible: false, opacity: 255 }],
    frames: [{ id: 10 }, { id: 11 }],
    cels: new Map([['1:10', Uint32Array.from([red, 0])], ['2:10', Uint32Array.from([blue, 0])], ['3:10', Uint32Array.from([blue, blue])], ['1:11', Uint32Array.from([0, red])]]),
  };
  const f = compositeSpriteFrame(sprite, 10);
  eq([f[0], f[2], f[3]], [127, 128, 255], 'half blue over red');
  eq(f[7], 0, 'hidden layer ignored');
  const im = spriteToImage(sprite);
  eq([im.width, im.height], [4, 1]);
  eq([im.data[3 * 4], im.data[3 * 4 + 3]], [255, 255], 'frame 2 pixel 2 is red');
});

test('placeSlice keeps sheet layout: new rows, padding, widening', () => {
  // 3×2 sheet, all different, keepLayout (no dedupe)
  const im = img(6, 4, (x, y) => [x * 40 + 1, y * 60 + 1, 0, 255]);
  const sl = sliceImage(im, 2, 2, { skipEmpty: false, skipDupes: false, existing: [1, 2, 3, 4, 5].map(() => solid(2, 2, 9, 9, 9)) });
  const r = placeSlice(sl, 5, 4, 2, 2, true);
  eq(r.cols, 4);
  // 5 existing → 3 padding to start row 2 (index 8); each 3-wide source row padded to 4
  eq(Array.from(r.srcIndex), [8, 9, 10, 12, 13, 14]);
  eq(r.add.length, 3 + 4 + 3, 'trailing padding dropped');
  ok(M.isEmptyPixels(r.add[0]) && !M.isEmptyPixels(r.add[3]));
  const first = placeSlice(sliceImage(im, 2, 2, { skipEmpty: false, skipDupes: false }), 0, 8, 2, 2, true);
  eq([first.cols, first.add.length], [3, 6], 'first import takes the sheet width');
  const wide = placeSlice(sl, 5, 2, 2, 2, true);
  eq(wide.cols, 3, 'tileset widens to fit');
  const plain = placeSlice(sliceImage(im, 2, 2, { existing: [1, 2, 3, 4, 5].map(() => solid(2, 2, 9, 9, 9)) }), 5, 4, 2, 2, false);
  eq([plain.cols, plain.add.length, plain.srcIndex[0]], [4, 6, 5]);
});

/* ---------- starter tiles ---------- */
test('starter tiles: 12 tiles at any size, deterministic, none empty', () => {
  for (const [w, h] of [[8, 8], [16, 16], [32, 16]]) {
    const t = starterTiles(w, h);
    eq(t.length, 12);
    ok(t.every(x => x.px.length === w * h * 4 && !M.isEmptyPixels(x.px)), `${w}x${h} tiles drawn`);
    ok(t.every(x => M.COLLISIONS.includes(x.collision)));
    ok(new Set(t.map(x => M.tileHash(x.px))).size === 12, 'all different');
  }
  eq(M.tileHash(starterTiles(16, 16)[3].px), M.tileHash(starterTiles(16, 16)[3].px));
});

/* ---------- exports ---------- */
test('Tiled map: gids are index + 1, empty = 0, tileset referenced or embedded', () => {
  const p = proj(3, 1); p.name = 'Level 1: Forest!';
  p.map.layers[0].data.set([0, -1, 3]); p.tiles[3].collision = 'solid';
  const m = tiledMap(p);
  eq(m.layers[0].data, [1, 0, 4]);
  eq([m.width, m.height, m.tilewidth, m.orientation, m.infinite], [3, 1, 2, 'orthogonal', false]);
  eq(m.tilesets, [{ firstgid: 1, source: 'level-1-forest-tileset.tsj' }]);
  const e = tiledMap(p, { embedTileset: true }).tilesets[0];
  eq([e.firstgid, e.tilecount, e.image, e.type], [1, 4, 'level-1-forest-tileset.png', undefined]);
  eq(e.tiles, [{ id: 3, type: 'solid', properties: [{ name: 'collision', type: 'string', value: 'solid' }] }]);
});
test('Tiled tileset size matches the packed atlas', () => {
  const p = proj(1, 1, 5); p.tileCols = 3;
  const ts = tiledTileset(p), a = M.packAtlas(p);
  eq([ts.imagewidth, ts.imageheight, ts.columns, ts.tilecount], [a.width, a.height, a.cols, 5]);
});
test('KDL tilemap + tileset data', () => {
  const p = proj(2, 1); p.tiles[0].collision = 'platform'; p.map.layers[0].data.set([0, -1]);
  const m = kdlTilemapData(p);
  eq(m.layers[0].data, [0, -1]); eq(m.collision.data, [2, 0]); eq(m.tileset.file, 'test.tileset.json');
  const t = kdlTilesetData(p);
  eq([t.count, t.columns, t.rows, t.tiles[0].collision], [4, 8, 1, 'platform']);
  eq(slug('  Héllo  Wörld__2 '), 'hello-world-2'); eq(slug('!!!'), 'map');
  eq(packNames(p).tmj, 'test.tmj');
});

/* ---------- project file + normalise ---------- */
test('project file round trip keeps pixels, cells and collision; new id', () => {
  const p = proj(3, 2); M.addLayer(p, 'Deco');
  p.map.layers[1].data.set([3, -1, 2, 1, 0, -1]); p.tiles[2].collision = 'solid'; p.map.layers[1].opacity = 0.5; p.tileCols = 5;
  const json = JSON.parse(JSON.stringify(M.projectToFile(p, '0.7.0')));
  const q = M.projectFromFile(json);
  ok(q.id !== p.id);
  eq(Array.from(q.map.layers[1].data), [3, -1, 2, 1, 0, -1]);
  eq(Array.from(q.tiles[3].px), Array.from(p.tiles[3].px));
  eq([q.tiles[2].collision, q.map.layers[1].opacity, q.map.layers[1].name, q.tileW, q.tileCols], ['solid', 0.5, 'Deco', 2, 5]);
  let threw = false; try { M.projectFromFile({ type: 'track' }); } catch { threw = true; } ok(threw, 'rejects other files');
});
test('normalizeProject repairs bad cells and rejects wrong sizes', () => {
  const p = proj(2, 1); p.map.layers[0].data = Int32Array.from([77, -9]);
  const q = M.normalizeProject(M.cloneProject(p));
  eq(Array.from(q.map.layers[0].data), [-1, -1]);
  let threw = false; try { M.normalizeProject({ ...p, tiles: [{ px: [1, 2, 3] }] }); } catch { threw = true; } ok(threw);
});
test('cloneProject is deep', () => {
  const p = proj(); const q = M.cloneProject(p);
  q.map.layers[0].data[0] = 3; q.tiles[0].px[0] = 1;
  eq(p.map.layers[0].data[0], -1); eq(p.tiles[0].px[0], 0);
});

/* ---------- history ---------- */
test('History undo/redo, redo cleared by a new edit, capped', () => {
  const h = new History(3); let v = 0;
  const step = d => ({ undo: () => { v -= d; }, redo: () => { v += d; } });
  for (const d of [1, 2, 4, 8]) { v += d; h.push(step(d)); }
  eq(h.done.length, 3);
  h.undo(); h.undo(); eq(v, 3); h.redo(); eq(v, 7);
  v += 100; h.push(step(100)); ok(!h.canRedo);
  h.undo(); h.undo(); h.undo(); eq(h.undo(), null); eq(v, 1);
});

/* ---------- Phase 2: flips and rotation ---------- */
test('cell values carry flip flags; EMPTY stays -1', () => {
  const v = M.withFlags(5, M.FLIP_H | M.FLIP_D);
  eq([M.tileOf(v), M.flagsOf(v), v >= 0], [5, 5, true]);
  eq([M.tileOf(-1), M.flagsOf(-1), M.withFlags(-1, 3)], [-1, 0, -1]);
});
test('composeFlags: flips undo themselves, four turns = none, cw then ccw = none', () => {
  for (let f = 0; f < 8; f++) {
    eq(M.composeFlags('h', M.composeFlags('h', f)), f, 'hh ' + f);
    eq(M.composeFlags('v', M.composeFlags('v', f)), f, 'vv ' + f);
    let g = f; for (let k = 0; k < 4; k++) g = M.composeFlags('cw', g); eq(g, f, 'cw×4 ' + f);
    eq(M.composeFlags('ccw', M.composeFlags('cw', f)), f, 'cw ccw ' + f);
  }
  eq(M.composeFlags('cw', 0), M.FLIP_D | M.FLIP_H, 'Tiled: 90° clockwise = D + H');
  eq(M.composeFlags('ccw', 0), M.FLIP_D | M.FLIP_V, 'Tiled: 90° anticlockwise = D + V');
  eq(M.composeFlags('h', M.composeFlags('v', 0)), M.FLIP_H | M.FLIP_V, '180°');
});
test('FLAG_MATRIX has a canvas transform for all 8 orientations', () => {
  eq(M.FLAG_MATRIX.length, 8); ok(M.FLAG_MATRIX.every(m => Array.isArray(m)));
  eq(M.FLAG_MATRIX[0], [1, 0, 0, 1]); eq(M.FLAG_MATRIX[M.FLIP_H], [-1, 0, 0, 1]); eq(M.FLAG_MATRIX[M.FLIP_V], [1, 0, 0, -1]);
});
test('transformStamp moves cells and turns each tile', () => {
  const st = { w: 2, h: 1, cells: [1, -1] };
  const h = M.transformStamp(st, 'h');
  eq(h.cells, [-1, M.withFlags(1, M.FLIP_H)]);
  const r = M.transformStamp({ w: 2, h: 1, cells: [1, 2] }, 'cw');
  eq([r.w, r.h], [1, 2]);
  eq(r.cells.map(M.tileOf), [1, 2], 'left-to-right becomes top-to-bottom');
  eq(r.cells.map(M.flagsOf), [5, 5]);
  const back = M.transformStamp(r, 'ccw');
  eq(back.cells, [1, 2], 'turned back');
  ok(M.canRotate({ tileW: 16, tileH: 16 }) && !M.canRotate({ tileW: 16, tileH: 8 }));
});
test('flags survive removeTiles / moveTile; Tiled gid flag bits', () => {
  const p = proj(3, 1); p.map.layers[0].data.set([M.withFlags(2, M.FLIP_V), 3, 0]);
  M.removeTiles(p, [0]);
  eq(Array.from(p.map.layers[0].data), [M.withFlags(1, M.FLIP_V), 2, -1]);
  eq(tiledGid(M.withFlags(1, M.FLIP_V)), 2 + 0x40000000);
  eq(tiledGid(M.withFlags(0, 7)), 1 + 0x80000000 + 0x40000000 + 0x20000000);
  eq(tiledGid(-1), 0);
  eq(M.tileUsage(p)[1], 1, 'usage ignores flags');
});

/* ---------- Phase 2: random brush, regions ---------- */
test('random picker only returns non-empty stamp cells, seeded', () => {
  const pick = M.randomPicker({ w: 3, h: 1, cells: [4, -1, 7] }, M.rng(42));
  const got = new Set([...Array(200)].map(pick));
  eq([...got].sort(), [4, 7]);
  eq(M.randomPicker({ w: 1, h: 1, cells: [-1] })(), -1);
  const p = proj(4, 4), L = p.map.layers[0];
  M.fillRect(M.changes(p.map, L), { w: 2, h: 1, cells: [1, 2] }, 0, 0, 3, 3, M.randomPicker({ w: 2, h: 1, cells: [1, 2] }, M.rng(7)));
  const d = Array.from(L.data); ok(d.every(v => v === 1 || v === 2) && d.includes(1) && d.includes(2), 'random fill uses both');
});
test('moveRegion clears the old place, keeps overlap right, drops cells off the map', () => {
  const p = proj(4, 2), L = p.map.layers[0];
  L.data.set([0, 1, -1, -1, 2, 3, -1, -1]);
  const ch = M.changes(p.map, L);
  const r = M.moveRegion(ch, p.map, L, { x0: 0, y0: 0, x1: 1, y1: 1 }, 1, 0);
  eq(Array.from(L.data), [-1, 0, 1, -1, -1, 2, 3, -1]);
  eq(r, { x0: 1, y0: 0, x1: 2, y1: 1 });
  M.moveRegion(M.changes(p.map, L), p.map, L, r, 2, 0);
  eq(Array.from(L.data), [-1, -1, -1, 0, -1, -1, -1, 2], 'right column fell off');
  eq(ch.list().length > 0, true);
});
test('flipRegion mirrors cells and tiles; clampRect', () => {
  const p = proj(3, 1), L = p.map.layers[0]; L.data.set([0, 1, 2]);
  M.flipRegion(M.changes(p.map, L), p.map, L, { x0: 0, y0: 0, x1: 2, y1: 0 }, 'h');
  eq(Array.from(L.data).map(M.tileOf), [2, 1, 0]); eq(M.flagsOf(L.data[0]), M.FLIP_H);
  eq(M.clampRect(p.map, { x0: 5, y0: -3, x1: -1, y1: 9 }), { x0: 0, y0: 0, x1: 2, y1: 0 });
});

/* ---------- Phase 2: animation, properties ---------- */
test('animFrame walks frames by duration and loops', () => {
  const tiles = [{ anim: [{ tile: 0, ms: 100 }, { tile: 2, ms: 50 }] }, {}, {}];
  eq([0, 99, 100, 149, 150, 260].map(ms => M.animFrame(tiles, 0, ms)), [0, 0, 2, 2, 0, 2]);
  eq(M.animFrame(tiles, 1, 500), 1);
});
test('removing a frame tile shortens or drops the animation; usage counts frames', () => {
  const p = proj(2, 1);
  p.tiles[0].anim = [{ tile: 0, ms: 100 }, { tile: 2, ms: 100 }, { tile: 3, ms: 100 }];
  p.map.layers[0].data.set([0, -1]);
  eq(Array.from(M.tileUsage(p)), [1, 0, 1, 1], 'frames 2 and 3 count as used');
  M.removeTiles(p, [2]);
  eq(p.tiles[0].anim, [{ tile: 0, ms: 100 }, { tile: 2, ms: 100 }], 'tile 3 became 2');
  M.removeTiles(p, [2]);
  eq(p.tiles[0].anim, undefined, 'one frame left: no animation');
});
test('parseProp types values', () => {
  eq([M.parseProp('12'), M.parseProp('-1.5'), M.parseProp('true'), M.parseProp(' door '), M.parseProp('1e3')], [12, -1.5, true, 'door', '1e3']);
});
test('normalize keeps valid anim/props/terrains and drops broken ones', () => {
  const p = proj(1, 1);
  p.tiles[0].anim = [{ tile: 0, ms: 5 }, { tile: 99, ms: 100 }, { tile: 1, ms: 100 }];
  p.tiles[1].props = { damage: 3, 'bad key!': 1, ok: true, obj: {} };
  p.terrains = [{ name: 'G', kind: 'nope', masks: { 255: [1, 50], 999: [1], x: [2] } }];
  const q = M.normalizeProject(M.cloneProject(p));
  eq(q.tiles[0].anim, [{ tile: 0, ms: 10 }, { tile: 1, ms: 100 }]);
  eq(q.tiles[1].props, { damage: 3, ok: true });
  eq([q.terrains[0].kind, q.terrains[0].masks], ['blob', { 255: [1] }]);
});

/* ---------- Phase 2: terrains ---------- */
test('47 blob masks and 16 side masks', () => {
  eq(T.BLOB_MASKS.length, 47); eq(T.SIDE_MASKS.length, 16);
  ok(T.BLOB_MASKS.includes(255) && T.BLOB_MASKS.includes(0));
  eq(T.normBlob(T.NE), 0, 'lonely corner dropped'); eq(T.normBlob(T.N | T.E | T.NE), T.N | T.E | T.NE);
});
function terrainProject(kind = 'blob') {
  const p = proj(5, 5, 0);
  const tr = T.newTerrain('G', kind);
  const masks = T.masksFor(kind);
  masks.forEach((m, k) => { p.tiles.push(M.newTile(2, 2, solid(2, 2, k, 1, 1))); tr.masks[m] = [k]; });
  p.terrains.push(tr);
  return { p, tr, idx: m => masks.indexOf(m) };
}
test('painting a 3×3 blob picks the right tile for every cell', () => {
  const { p, tr, idx } = terrainProject('blob'), L = p.map.layers[0];
  const cells = []; for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) cells.push([x, y]);
  T.paintTerrain(M.changes(p.map, L), p.map, L, tr, cells);
  const at = (x, y) => L.data[y * 5 + x];
  eq(at(2, 2), idx(255), 'centre is full');
  eq(at(1, 1), idx(T.E | T.SE | T.S), 'top-left corner');
  eq(at(2, 1), idx(T.E | T.SE | T.S | T.SW | T.W), 'top edge');
  eq(at(0, 0), -1, 'outside untouched');
});
test('terrain: map edge counts as connected; erase updates neighbours; erase ignores other tiles', () => {
  const { p, tr, idx } = terrainProject('sides'), L = p.map.layers[0];
  const row = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]];
  T.paintTerrain(M.changes(p.map, L), p.map, L, tr, row);
  eq(L.data[0], idx(1 | 2 | 8), 'left end joins the map edge on N, E, W (open to the south)');
  T.paintTerrain(M.changes(p.map, L), p.map, L, tr, [[2, 0]], true);
  eq(L.data[2], -1); eq(L.data[1], idx(1 | 8), 'neighbour lost its east side');
  p.tiles.push(M.newTile(2, 2, solid(2, 2, 200, 0, 0))); // not part of the terrain
  L.data[10] = 16;
  T.paintTerrain(M.changes(p.map, L), p.map, L, tr, [[0, 2], [1, 2]], true);
  eq([L.data[10], L.data[11]], [16, -1], 'erase leaves other tiles and empty cells alone');
});
test('tileFor falls back to fewer corners, then the full tile; variants are stable per cell', () => {
  const tr = T.newTerrain('x', 'blob');
  tr.masks[255] = [9]; tr.masks[T.N | T.E | T.S | T.W] = [5]; tr.masks[0] = [3, 4];
  eq(T.tileFor(tr, 255 & ~T.NE), 5, 'missing corner → sides-only tile');
  eq(T.tileFor(tr, T.N), 9, 'missing everything → full');
  const a = T.tileFor(tr, 0, 3, 7); eq(T.tileFor(tr, 0, 3, 7), a);
  const seen = new Set([...Array(50)].map((_, i) => T.tileFor(tr, 0, i, i * 3))); eq([...seen].sort(), [3, 4], 'both variants used');
});
test('assignInOrder and starter terrains', () => {
  const tr = T.assignInOrder(T.newTerrain('s', 'sides'), [...Array(16).keys()].map(k => k + 100));
  eq(tr.masks[0], [100]); eq(tr.masks[15], [115]); eq(T.slotCount(tr), 16);
  for (const def of T.STARTER_TERRAINS) {
    const tiles = T.starterTerrainTiles(def, 16, 16);
    eq(tiles.length, def.kind === 'blob' ? 47 : 16);
    eq(new Set(tiles.map(t => M.tileHash(t.px))).size, tiles.length, def.name + ' tiles all different');
    ok(!M.isEmptyPixels(tiles[0].px));
  }
  const full = T.starterTerrainTiles(T.STARTER_TERRAINS[0], 8, 8).find(t => t.mask === 255).px;
  ok([...Array(64).keys()].every(i => full[i * 4 + 3] === 255), 'full tile is solid edge to edge');
});
test('removeTiles remaps terrain slots', () => {
  const { p, tr } = terrainProject('sides');
  M.removeTiles(p, [0]);
  eq(tr.masks[0], undefined); eq(tr.masks[1], [0]);
});

/* ---------- Phase 2: exports ---------- */
test('exports carry flips, animations, properties and terrains', () => {
  const { p } = terrainProject('sides');
  p.tiles[2].anim = [{ tile: 2, ms: 80 }, { tile: 3, ms: 120 }];
  p.tiles[3].props = { damage: 2, name: 'lava', hot: true, speed: 1.5 };
  p.map.layers[0].data[0] = M.withFlags(1, M.FLIP_H);
  const ts = tiledTileset(p);
  const t2 = ts.tiles.find(t => t.id === 2), t3 = ts.tiles.find(t => t.id === 3);
  eq(t2.animation, [{ tileid: 2, duration: 80 }, { tileid: 3, duration: 120 }]);
  eq(t3.properties, [{ name: 'damage', type: 'int', value: 2 }, { name: 'name', type: 'string', value: 'lava' }, { name: 'hot', type: 'bool', value: true }, { name: 'speed', type: 'float', value: 1.5 }]);
  eq(ts.wangsets[0].type, 'edge'); eq(ts.wangsets[0].wangtiles.length, 16);
  eq(ts.wangsets[0].wangtiles[15].wangid, [1, 0, 1, 0, 1, 0, 1, 0]);
  eq(tiledMap(p).layers[0].data[0], 2 + 0x80000000);
  const km = kdlTilemapData(p);
  eq([km.layers[0].data[0], km.layers[0].flags[0], km.layers[0].flags[1]], [1, M.FLIP_H, 0]);
  const kt = kdlTilesetData(p);
  eq(kt.tiles[2].animation, [{ tile: 2, ms: 80 }, { tile: 3, ms: 120 }]); eq(kt.tiles[3].properties.name, 'lava');
  eq(kt.terrains[0].kind, 'sides');
  const plain = proj(2, 1); eq(kdlTilemapData(plain).layers[0].flags, undefined, 'no flags array when nothing is flipped');
});
test('project file round trip keeps anim, props, terrains and flags', () => {
  const { p } = terrainProject('blob');
  p.tiles[0].anim = [{ tile: 0, ms: 90 }, { tile: 1, ms: 90 }]; p.tiles[1].props = { k: 'v' };
  p.map.layers[0].data[3] = M.withFlags(4, 6);
  const q = M.projectFromFile(JSON.parse(JSON.stringify(M.projectToFile(p, '0.8.0'))));
  eq(q.tiles[0].anim, p.tiles[0].anim); eq(q.tiles[1].props, { k: 'v' });
  eq(q.terrains[0].masks[255], p.terrains[0].masks[255]); eq(q.map.layers[0].data[3], M.withFlags(4, 6));
});

/* ---------- offline list ---------- */
test('sw.js caches every Tileset Creator file', () => {
  const sw = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const root = new URL('../', import.meta.url);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'tests' ? [] : walk(new URL(e.name + '/', d))) : [new URL(e.name, d)]);
  const missing = walk(root).map(u => './tileset-creator/' + u.pathname.slice(root.pathname.length)).filter(f => !f.endsWith('index.html') && !sw.includes(`'${f}'`));
  eq(missing.join(', '), '', 'missing from sw.js');
});

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
