// Export sheet: game pack (zip), Godot 4, map image, tileset image, Tiled map, project backup.
import { h, sheet, toast, segmented, downloadBlob, row, toggle } from './ui.js';
import { packNames, tiledMap, tiledTileset, kdlTilesetData, kdlTilemapData } from './formats.js';
import { godotTileSet, godotScene } from './godot.js';
import { renderMap, atlasCanvas, canvasToBlob } from './render.js';
import { projectToFile, usedBounds } from './model.js';
// Audio Lab's small stored-ZIP writer (no compression needed: PNGs are already compressed).
import { makeZip } from '../../audio-lab/js/util/zip.js';

const json = o => JSON.stringify(o, null, 2);

/** Every file of the game pack, as [{ name, data }]: shared tileset files, then each level's files, then godot/. */
export async function gamePackFiles(p, tileSheet, version) {
  const n = packNames(p);
  const tilesPng = await canvasToBlob(atlasCanvas(p));
  const ts = KDL.makeAsset('tileset', p.name + ' tiles', kdlTilesetData(p, { image: n.tilesetPng }), { tool: 'tileset-creator' });
  const files = [
    { name: n.tilesetPng, data: tilesPng },
    { name: n.tsj, data: json(tiledTileset(p, { image: n.tilesetPng })) },
    { name: n.kdlTileset, data: json(ts) },
  ];
  for (const map of p.levels) {
    const ln = packNames(p, map);
    const tm = KDL.makeAsset('tilemap', p.levels.length > 1 ? `${p.name} – ${map.name}` : p.name, kdlTilemapData(p, { map, tilesetId: ts.id, tilesetFile: n.kdlTileset }), { tool: 'tileset-creator' });
    files.push(
      { name: ln.mapPng, data: await canvasToBlob(renderMap(p, tileSheet, { map })) },
      { name: ln.tmj, data: json(tiledMap(p, { map })) },
      { name: ln.kdlTilemap, data: json(tm) });
  }
  files.push(...godotFiles(p, tilesPng, 'godot/'));
  files.push({ name: 'README.txt', data: readme(p, n, version) });
  return files;
}

/** The Godot 4 files: tileset PNG + .tres + one .tscn per level (kept together so the relative paths work). */
export function godotFiles(p, tilesPng, dir = '') {
  const n = packNames(p);
  return [
    { name: dir + n.tilesetPng, data: tilesPng },
    { name: dir + n.godotTileset, data: godotTileSet(p) },
    ...p.levels.map(map => ({ name: dir + packNames(p, map).godotScene, data: godotScene(p, map) })),
    { name: dir + 'README-godot.txt', data: godotReadme(p) },
  ];
}

function readme(p, n, version) {
  const lv = p.levels.map(m => packNames(p, m));
  return `${p.name}
Made with Kralnu Dev Lab – Tileset Creator v${version}

Shared by every level:
  ${n.tilesetPng}   the tileset: ${p.tiles.length} tiles of ${p.tileW}×${p.tileH} px
  ${n.tsj}   Tiled tileset (collision, properties, animations, terrains as wangsets)
  ${n.kdlTileset}   tile size, columns, each tile's collision, animation and properties, terrains

${p.levels.length > 1 ? `Each level (${p.levels.map(m => m.name).join(', ')}):` : 'The map:'}
${lv.map(l => `  ${l.tmj}   Tiled map (open in Tiled; Phaser, Defold, LÖVE and others import it)
  ${l.kdlTilemap}   simple JSON: layers of tile numbers (-1 = empty, row by row from the top-left),
     a ready-made "collision" grid (0 none, 1 solid, 2 platform) and the objects
  ${l.mapPng}   the whole map as one picture`).join('\n')}

godot/   Godot 4.3+ files: copy the whole folder into your project (see README-godot.txt).

Tile number t is at column (t % columns), row floor(t / columns) of the tileset image.
Objects are in map pixels: x, y is the top-left of a box, or the point itself when w = h = 0.
`;
}

function godotReadme(p) {
  return `Godot 4 files for "${p.name}" (made with Kralnu Dev Lab – Tileset Creator)

1. Copy this whole folder into your Godot project (keep the files together: they point at each other by name).
2. Open ${p.levels.map(m => packNames(p, m).godotScene).join(', ')}: each level is a Node2D with one TileMapLayer per layer
   (needs Godot 4.3 or newer) and an "Objects" node.
3. ${packNames(p).godotTileset} is the TileSet:
   - physics layer 0: solid tiles have a full-tile collision shape, platforms the same shape marked one-way
   - one terrain set per terrain, so the Terrains painter in Godot works with them
   - tile properties become custom data layers (read them with tile_data.get_custom_data("name"))
4. Objects: points are Marker2D, boxes are Area2D with a CollisionShape2D. Type and properties are metadata
   (node.get_meta("type"), node.get_meta("text") …).

Not included yet: tile animations (Godot needs animation frames side by side in the atlas) and terrain
transitions (they come through as separate terrains). Flipped and rotated tiles are kept.
`;
}

export function openExport(p, tileSheet, version) {
  const n = packNames(p);
  const s = sheet({ title: 'Export' });
  let scale = 1, crop = false;
  const busy = async (btn, fn) => {
    btn.disabled = true;
    try { await fn(); } catch (e) { console.error(e); toast('Export failed: ' + (e.message || e), { type: 'error' }); }
    finally { btn.disabled = false; }
  };
  const empty = !p.tiles.length;

  const packBtn = h('button', { class: 'btn wide export-main', disabled: empty }, '📦 Game pack (.zip)');
  packBtn.onclick = () => busy(packBtn, async () => {
    const files = await gamePackFiles(p, tileSheet, version);
    downloadBlob(await makeZip(files), `${n.base}.zip`);
    toast('Game pack saved', { type: 'ok' });
  });

  const mapBtn = h('button', { class: 'btn ghost', disabled: empty }, '🗺️ Map image');
  mapBtn.onclick = () => busy(mapBtn, async () => {
    const region = crop ? usedBounds(p) : null;
    if (crop && !region) { toast('The map is empty'); return; }
    const c = renderMap(p, tileSheet, { scale, region });
    if (c.width * c.height > 16384 * 16384 / 4) throw new Error('That image is too big at this scale');
    downloadBlob(await canvasToBlob(c), scale > 1 ? `${n.level}-map@${scale}x.png` : n.mapPng);
  });
  const godotBtn = h('button', { class: 'btn ghost', disabled: empty }, '🤖 Godot 4 (.zip)');
  godotBtn.onclick = () => busy(godotBtn, async () => {
    downloadBlob(await makeZip(godotFiles(p, await canvasToBlob(atlasCanvas(p)))), `${n.base}-godot.zip`);
    toast('Godot files saved: copy the folder into your project', { type: 'ok' });
  });
  const tilesBtn = h('button', { class: 'btn ghost', disabled: empty }, '🧱 Tileset image');
  tilesBtn.onclick = () => busy(tilesBtn, async () => downloadBlob(await canvasToBlob(atlasCanvas(p)), n.tilesetPng));
  const tiledBtn = h('button', { class: 'btn ghost', disabled: empty }, '🧭 Tiled map (.tmj)');
  tiledBtn.onclick = () => busy(tiledBtn, async () => {
    // Single .tmj with the tileset embedded, zipped with its PNG so the image path resolves.
    const files = [{ name: n.tmj, data: json(tiledMap(p, { embedTileset: true })) }, { name: n.tilesetPng, data: await canvasToBlob(atlasCanvas(p)) }];
    downloadBlob(await makeZip(files), `${n.level}-tiled.zip`);
  });
  const projBtn = h('button', { class: 'btn ghost' }, '💾 Project file (.kdltiles)');
  projBtn.onclick = () => busy(projBtn, async () => {
    downloadBlob(new Blob([JSON.stringify(projectToFile(p, version))], { type: 'application/json' }), `${n.base}.kdltiles`);
  });

  s.body.append(
    empty ? h('p', { class: 'warn-text' }, 'Add some tiles first: there is nothing to export yet.') : null,
    h('p', {}, `Everything a game needs in one download${p.levels.length > 1 ? `, for all ${p.levels.length} levels` : ''}: tileset PNG, map PNGs, Tiled files, Godot 4 files and simple JSON with a collision grid and objects.`),
    packBtn,
    h('h3', {}, p.levels.length > 1 ? `Single files (map files: "${p.map.name}")` : 'Single files'),
    h('div', { class: 'export-grid' }, godotBtn, mapBtn, tilesBtn, tiledBtn, projBtn),
    h('h3', {}, 'Map image options'),
    row('Scale', segmented([1, 2, 4, 8].map(v => ({ value: v, label: v + '×' })), scale, v => { scale = v; }, 'Image scale'), 'Bigger, still crisp pixels'),
    row('Crop to used area', toggle(crop, v => { crop = v; })),
    h('p', { class: 'hint' }, 'The project file is a full backup you can open on another device (Home → Open file).'));
}

