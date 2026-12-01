// Export sheet: game pack (zip), map image, tileset image, Tiled map, project backup.
import { h, sheet, toast, segmented, downloadBlob, row, toggle } from './ui.js';
import { packNames, tiledMap, tiledTileset, kdlTilesetData, kdlTilemapData } from './formats.js';
import { renderMap, atlasCanvas, canvasToBlob } from './render.js';
import { projectToFile, usedBounds } from './model.js';
// Audio Lab's small stored-ZIP writer (no compression needed: PNGs are already compressed).
import { makeZip } from '../../audio-lab/js/util/zip.js';

const json = o => JSON.stringify(o, null, 2);

/** Every file of the game pack, as [{ name, data }]. Exported for the e2e test. */
export async function gamePackFiles(p, tileSheet, version) {
  const n = packNames(p);
  const ts = KDL.makeAsset('tileset', p.name + ' tiles', kdlTilesetData(p, { image: n.tilesetPng }), { tool: 'tileset-creator' });
  const tm = KDL.makeAsset('tilemap', p.name, kdlTilemapData(p, { tilesetId: ts.id, tilesetFile: n.kdlTileset }), { tool: 'tileset-creator' });
  return [
    { name: n.tilesetPng, data: await canvasToBlob(atlasCanvas(p)) },
    { name: n.mapPng, data: await canvasToBlob(renderMap(p, tileSheet)) },
    { name: n.tmj, data: json(tiledMap(p)) },
    { name: n.tsj, data: json(tiledTileset(p, { image: n.tilesetPng })) },
    { name: n.kdlTileset, data: json(ts) },
    { name: n.kdlTilemap, data: json(tm) },
    { name: 'README.txt', data: readme(p, n, version) },
  ];
}

function readme(p, n, version) {
  return `${p.name}
Made with Kralnu Dev Lab – Tileset Creator v${version}

${n.tilesetPng}   the tileset: ${p.tiles.length} tiles of ${p.tileW}×${p.tileH} px
${n.mapPng}       the whole map as one picture (visible layers)
${n.tmj} + ${n.tsj}   Tiled map + tileset (open in Tiled; Godot, Phaser, Defold, LÖVE and others can import them)
${n.kdlTilemap}  simple JSON: layers of tile numbers (-1 = empty, row by row from the top-left)
               plus a ready-made "collision" grid: 0 = none, 1 = solid, 2 = platform
${n.kdlTileset}  tile size, columns and each tile's collision

Tile number t is at column (t % columns), row floor(t / columns) of the tileset image.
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
    downloadBlob(await canvasToBlob(c), scale > 1 ? `${n.base}-map@${scale}x.png` : n.mapPng);
  });
  const tilesBtn = h('button', { class: 'btn ghost', disabled: empty }, '🧱 Tileset image');
  tilesBtn.onclick = () => busy(tilesBtn, async () => downloadBlob(await canvasToBlob(atlasCanvas(p)), n.tilesetPng));
  const tiledBtn = h('button', { class: 'btn ghost', disabled: empty }, '🧭 Tiled map (.tmj)');
  tiledBtn.onclick = () => busy(tiledBtn, async () => {
    // Single .tmj with the tileset embedded, zipped with its PNG so the image path resolves.
    const files = [{ name: n.tmj, data: json(tiledMap(p, { embedTileset: true })) }, { name: n.tilesetPng, data: await canvasToBlob(atlasCanvas(p)) }];
    downloadBlob(await makeZip(files), `${n.base}-tiled.zip`);
  });
  const projBtn = h('button', { class: 'btn ghost' }, '💾 Project file (.kdltiles)');
  projBtn.onclick = () => busy(projBtn, async () => {
    downloadBlob(new Blob([JSON.stringify(projectToFile(p, version))], { type: 'application/json' }), `${n.base}.kdltiles`);
  });

  s.body.append(
    empty ? h('p', { class: 'warn-text' }, 'Add some tiles first: there is nothing to export yet.') : null,
    h('p', {}, 'Everything a game needs in one download: tileset PNG, map PNG, Tiled files and simple JSON with a collision grid.'),
    packBtn,
    h('h3', {}, 'Single files'),
    h('div', { class: 'export-grid' }, mapBtn, tilesBtn, tiledBtn, projBtn),
    h('h3', {}, 'Map image options'),
    row('Scale', segmented([1, 2, 4, 8].map(v => ({ value: v, label: v + '×' })), scale, v => { scale = v; }, 'Image scale'), 'Bigger, still crisp pixels'),
    row('Crop to used area', toggle(crop, v => { crop = v; })),
    h('p', { class: 'hint' }, 'The project file is a full backup you can open on another device (Home → ⋯ → Open project file).'));
}

