// Settings, More (How to use, What's New, Credits, Review, Support, Get Latest Version).
import { h, sheet, tileBtn, row, toggle, segmented, confirmSheet, toast } from './ui.js';
import { clearAll } from './storage.js';

export const CHANGES = [
  ['0.31.0', '📋 Copy and paste between the Dev Lab tools: copying a map area (⧉ Copy or Ctrl+C) also copies its picture for Pixel Art, Studio Art or Storyboard, and pasting a picture copied in another tool (Ctrl+V, 📋 Paste in the Select tool, or 📋 in Add tiles) opens the slicer to turn it into tiles. A map piece copied here still pastes as a stamp.'],
  ['0.9.0', 'Levels, objects and Godot (part 3 of 3): 📍 Objects tool for spawn points, enemies, items, doors, signs and trigger areas with your own properties; several levels in one project sharing the tileset; terrain transitions (a terrain can sit on another, like the new starter Sand on Grass); and a Godot 4 export: TileSet with collision, one-way platforms, terrains and custom data, plus a scene per level with TileMapLayers and objects. Tiled and JSON exports include objects and every level.'],
  ['0.8.0', 'Smarter painting (part 2 of 3): 🌿 Terrain brush (autotiles: paint grass and every edge and corner picks itself; 47-tile and 16-tile sets, variants, starter Grass and Water), flip and rotate tiles (X / Y / Z), 🎲 random brush, straight lines, ⬚ Select tool (copy, cut, delete, flip and drag areas to move them), animated tiles (from selected tiles or straight from Pixel Art frames, playing on the map) and your own tile properties. All of it exports to Tiled and the JSON.'],
  ['0.7.0', 'First version (part 1 of 3): import tiles from an image or straight from your Pixel Art sprites, paint maps in layers with brush, erase, fill, box and pick, multi-tile stamps, solid and platform collision, 12 starter tiles, undo, autosave, and export a game pack (PNG + Tiled .tmj/.tsj + JSON with a collision grid), map images up to 8×, and a project backup file.'],
];

export function openHowTo() {
  const step = (ico, title, text) => h('div', { class: 'howto-row' }, h('span', { class: 'ico' }, ico), h('div', {}, h('b', {}, title), h('p', {}, text)));
  const s = sheet({ title: 'How to use', wide: true });
  s.body.append(
    step('🧱', 'Get some tiles', 'Tap ▦ Tiles → ＋ Add tiles. Pick an image (a tileset, a sprite sheet or even a level screenshot) or one of your Pixel Art sprites. Keep sheet layout on to keep trees and houses together; turn it off to drop empty and repeated tiles. No art yet? Use ⋯ → Add starter tiles.'),
    step('🖌️', 'Paint the map', 'Choose a tile in the tray (or ▦ Tiles), then draw with one finger. Drag across several tiles in the tileset to paint with a whole group (a stamp). Box fills a rectangle, Fill floods an area of the same tile.'),
    step('✋', 'Move around', 'Two fingers pan and pinch-zoom. Two-finger tap = undo, three-finger tap = redo. With a mouse: wheel zooms, right-drag or Space + drag pans.'),
    step('🗂️', 'Layers', 'Tap the layer chip (left of the tray). Put ground on one layer and decoration on another; hide, reorder, fade or duplicate them. You always draw on the highlighted layer.'),
    step('🌿', 'Terrains (autotiles)', 'Pick 🌿 Terrain and paint: each cell chooses the right edge or corner tile from its neighbours, and erasing fixes them up again. Try ☰ → Terrains → Starter terrains, or make your own: choose 47 tiles (sides + corners) or 16 (sides only), then tap each slot and the tile that fits. Drag over a block laid out in slot order to fill them all at once. Add several tiles to a slot for variety.'),
    step('⬚', 'Select, copy and move', 'With ⬚ Select, tap a cell to pick up its tile, or drag to select an area. Drag inside the selection to move it; use the buttons for copy (as a stamp), cut, delete and flip.'),
    step('🔄', 'Flip, rotate, random, lines', 'Under the tools: ⇋ ⇵ flip and ⟳ rotate the current tile or stamp (keys X, Y, Z), 🎲 paints random tiles from a stamp (great for grass and rocks), ／ draws straight lines (or hold Shift).'),
    step('▶️', 'Animated tiles and properties', 'In ▦ Tiles, drag over the frames (in order), then ⋯ → Animate selected tiles; set each frame\'s time. Pixel Art animations become animated tiles automatically on import. ⋯ → Tile properties adds your own values like damage = 2.'),
    step('📍', 'Objects', 'Pick 📍 Objects, choose a type under the tools (Spawn, Enemy, Item, Door, Sign, Area), then tap to place a point or drag a box. Drag an object to move it, the white corner to resize a box, and tap it again (or ✏️ Edit) for its name, type and properties. Your game reads them from the export.'),
    step('🗺️', 'Levels', 'Tap the map name at the top (or ☰ → Levels) to add, duplicate, rename, reorder and switch levels. Levels share the tileset and terrains; each has its own size, layers and objects. Undo starts fresh when you switch.'),
    step('🏝️', 'Terrain transitions', 'In a terrain\'s editor set "Sits on" (e.g. Sand sits on Grass): its tiles show grass in the open parts, erasing it brings grass back, and grass never draws an edge against it. Try the starter Sand.'),
    step('🟥', 'Collision', 'In ▦ Tiles switch to 🧱 Collision and tap tiles: solid (red), platform (blue top: stand on it, jump through it from below), or none. Turn the view on in ☰ → Show collision.'),
    step('📦', 'Use it in a game', 'Tap ⤓ Export → Game pack. You get the tileset PNG, map PNGs, Tiled .tmj/.tsj files, a godot/ folder for Godot 4.3+ (TileSet + a scene per level), and simple JSON with every layer, a ready-made collision grid and the objects.'),
    h('p', { class: 'hint' }, 'Keyboard: B brush · E erase · F fill · R box · S select · T terrain · O objects · X / Y flip · Z rotate · G grid · C collision · A animations · L layers · 0 fit · +/− zoom · Ctrl+C / X / V · Del · Ctrl+Z / Ctrl+Shift+Z.'),
    h('p', { class: 'hint' }, 'Everything saves on this device as you go. Use Export → Project file to back a map up or move it to another device.'));
}

/** settings = KDL.store('tileset-creator'). onChange runs after a display setting changes. */
export function openSettings(settings, onChange = () => {}) {
  const s = sheet({ title: 'Settings' });
  const reset = h('button', { class: 'btn danger' }, 'Reset');
  reset.onclick = async () => {
    if (!(await confirmSheet({ title: 'Reset Tileset Creator?', message: 'This deletes every map and tileset made in Tileset Creator on this device, and its settings. Other lab tools are not touched. It cannot be undone.', confirmLabel: 'Delete everything', danger: true }))) return;
    try { await clearAll(); settings.clearAll(); toast('Tileset Creator data deleted'); setTimeout(() => location.reload(), 600); }
    catch (e) { toast('Could not reset: ' + (e.message || e), { type: 'error' }); }
  };
  s.body.append(
    h('h3', {}, 'Display'),
    row('Show grid', toggle(settings.get('showGrid', true), v => { settings.set('showGrid', v); onChange(); }), 'Lines between tiles when zoomed in'),
    row('Background', segmented([{ value: 'checker', label: 'Checks' }, { value: '#1a1b24', label: 'Dark' }, { value: '#e9e6dc', label: 'Light' }, { value: '#6bb7e6', label: 'Sky' }], settings.get('bg', 'checker'), v => { settings.set('bg', v); onChange(); }, 'Map background'), 'Behind empty cells. Never exported'),
    row('Highlight drawing layer', toggle(settings.get('focusLayer', false), v => { settings.set('focusLayer', v); onChange(); }), 'Fades the other layers'),
    h('h3', {}, 'Sound'),
    h('p', { class: 'hint' }, 'Tileset Creator makes no sounds. Interface and preview volumes for the whole lab are in the lab\'s ⚙️ Settings.'),
    h('h3', {}, 'Data'),
    row('Reset Tileset Creator data', reset, 'Only this tool; asks first'));
}

export function openMore(version) {
  const s = sheet({ title: 'More' });
  s.body.append(h('div', { class: 'grid' },
    tileBtn('❓', 'How to Use', openHowTo),
    tileBtn('📰', "What's New", () => openWhatsNew(version)),
    tileBtn('⭐', 'Credits', openCredits),
    h('a', { class: 'tile', href: 'mailto:hello@kralnugames.com?subject=' + encodeURIComponent(`Tileset Creator v${version} feedback`) }, h('span', { class: 'ico' }, '✉️'), h('span', { class: 'lbl' }, 'Review')),
    tileBtn('☕', 'Support', openSupport),
    tileBtn('🔄', 'Get Latest Version', () => { toast('Getting the latest version…'); KDL.forceUpdate(); })));
}

function openWhatsNew(version) {
  const s = sheet({ title: "What's New" });
  s.body.append(h('p', { class: 'hint' }, `You have v${version}.`), ...CHANGES.map(([v, t]) => h('p', {}, h('strong', {}, 'v' + v), ' – ' + t)));
}

function openCredits() {
  const s = sheet({ title: 'Credits' });
  s.body.append(
    h('p', { class: 'credit-brand' }, h('span', { class: 'brand' }, 'KRALNU'), ' Games'),
    h('p', {}, 'Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.'),
    h('p', {}, h('a', { href: 'https://kralnugames.com', target: '_blank', rel: 'noopener' }, 'kralnugames.com'), ' · ', h('a', { href: 'mailto:hello@kralnugames.com' }, 'hello@kralnugames.com')),
    h('h3', {}, 'Made with'),
    h('p', {}, 'No third-party code, fonts or art. The starter tiles are drawn by code written for this tool. Tiled is a separate free editor by Thorbjørn Lindeijer; this tool only writes its public JSON format.'));
}

function openSupport() {
  const s = sheet({ title: 'Support' });
  s.body.append(
    h('p', {}, 'Enjoying the Dev Lab? You can support Kralnu Games on Ko-fi.'),
    h('a', { class: 'btn', href: 'https://ko-fi.com/kralnu90', target: '_blank', rel: 'noopener' }, '☕ Open Ko-fi'));
}
