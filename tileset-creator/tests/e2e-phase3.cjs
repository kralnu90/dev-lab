// Tileset Creator Phase 3 end-to-end test (Playwright + Chromium):  node tileset-creator/tests/e2e-phase3.cjs
// Objects (place point, drag a box, move, resize, edit name/type/props, delete, undo), levels (add, paint,
// switch, rename, duplicate), sand-on-grass transition painting through the UI, Godot zip (tres/tscn
// contents, tile_map_data decoded), game pack with every level, reload keeps levels and objects,
// phone objects tool. Fails on any console error.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); rsp.end('nf'); return; }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    }).listen(0, () => res(srv));
  });
}
let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n     ' + (e && e.stack || e)); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
function unzip(buf) {
  const out = {}; let o = 0;
  while (buf.readUInt32LE(o) === 0x04034b50) {
    const size = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28);
    out[buf.slice(o + 30, o + 30 + nl).toString()] = buf.slice(o + 30 + nl + xl, o + 30 + nl + xl + size);
    o += 30 + nl + xl + size;
  }
  return out;
}

(async () => {
  const G = await import(path.join(ROOT, 'tileset-creator/js/godot.js'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const at = (x, y) => E(([x, y]) => { const v = tsEditor.view, p = tsEditor.project, r = v.canvas.getBoundingClientRect(); return { x: r.left + v.ox + x * v.zoom, y: r.top + v.oy + y * v.zoom }; }, [x, y]); // map pixels → screen
  const cellXY = (x, y) => E(([x, y]) => { const v = tsEditor.view, p = tsEditor.project, r = v.canvas.getBoundingClientRect(); return { x: r.left + v.ox + (x + 0.5) * p.tileW * v.zoom, y: r.top + v.oy + (y + 0.5) * p.tileH * v.zoom }; }, [x, y]);
  const dragPts = async (A, B, steps = 6) => { await page.mouse.move(A.x, A.y); await page.mouse.down(); await page.mouse.move(B.x, B.y, { steps }); await page.mouse.up(); };
  const drag = async (a, b, steps) => dragPts(await cellXY(...a), await cellXY(...b), steps);
  const click = async (x, y) => { const A = await cellXY(x, y); await page.mouse.click(A.x, A.y); };
  const objs = () => E(() => tsEditor.project.map.objects.map(o => ({ ...o })));
  const sheetEl = () => page.locator('.ts-overlay').last();
  const cell = (x, y, li = 0) => E(([x, y, li]) => { const p = tsEditor.project; return p.map.layers[li].data[y * p.map.w + x]; }, [x, y, li]);

  await step('new map; objects tool shows the types', async () => {
    await page.goto(base + '/tileset-creator/');
    await page.locator('.primary-btn').click();
    await sheetEl().getByRole('textbox', { name: 'Name' }).fill('Quest');
    await sheetEl().getByRole('button', { name: 'Create', exact: true }).click();
    await page.waitForFunction(() => window.tsEditor && tsEditor.project.tiles.length === 127);
    await page.keyboard.press('o');
    assert(await E(() => tsEditor.state.tool) === 'objects');
    for (const t of ['Spawn', 'Enemy', 'Item', 'Door', 'Sign', 'Area']) assert(await page.locator('.opts .opt', { hasText: t }).count() === 1, t);
  });

  await step('tap places a spawn point at the cell centre; drag makes a box of the chosen type', async () => {
    await click(2, 3);
    let o = await objs();
    assert(o.length === 1 && o[0].type === 'spawn' && o[0].x === 2.5 * 16 && o[0].y === 3.5 * 16 && o[0].w === 0 && o[0].name === 'Spawn 1', JSON.stringify(o));
    await page.locator('.opts .opt', { hasText: 'Area' }).click();
    await drag([6, 2], [9, 4]);
    o = await objs();
    assert(o.length === 2 && o[1].type === 'area' && o[1].x === 96 && o[1].y === 32 && o[1].w === 64 && o[1].h === 48, JSON.stringify(o[1]));
    assert(await E(() => tsEditor.state.object) === o[1].id, 'new object selected');
  });

  await step('move a point (snapped), resize the box by its corner, undo the resize', async () => {
    await dragPts(await at(40, 56), await at(72, 72));
    let o = await objs();
    assert(o[0].x === 72 && o[0].y === 72, 'moved to cell (4,4) centre: ' + o[0].x + ',' + o[0].y);
    await click(7, 3); // select the box
    await dragPts(await at(160, 80), await at(176, 96));
    o = await objs();
    assert(o[1].w === 80 && o[1].h === 64, 'resized: ' + o[1].w + '×' + o[1].h);
    await page.keyboard.press('Control+z');
    o = await objs();
    assert(o[1].w === 64 && o[1].h === 48, 'resize undone');
  });

  await step('edit an object: name, custom type, properties (typed)', async () => {
    const A = await at(100, 40);
    await page.mouse.click(A.x, A.y); // box is already selected → tap again opens the editor
    await page.waitForSelector('.ts-overlay input[aria-label="Object name"]');
    await sheetEl().locator('input[aria-label="Object name"]').fill('boss room');
    await sheetEl().locator('input[aria-label="Custom type"]').fill('trigger');
    await sheetEl().getByRole('button', { name: '＋ Add property' }).click();
    await sheetEl().locator('input[aria-label="Property name"]').fill('music');
    await sheetEl().locator('input[aria-label="Property value"]').fill('boss');
    await sheetEl().getByRole('button', { name: '＋ Add property' }).click();
    await sheetEl().locator('input[aria-label="Property name"]').nth(1).fill('once');
    await sheetEl().locator('input[aria-label="Property value"]').nth(1).fill('true');
    await sheetEl().getByRole('button', { name: 'Save' }).click();
    const o = (await objs())[1];
    assert(o.name === 'boss room' && o.type === 'trigger' && o.props.music === 'boss' && o.props.once === true, JSON.stringify(o));
  });

  await step('sign gets a text property by default; Delete removes, undo restores', async () => {
    await page.locator('.opts .opt', { hasText: 'Sign' }).click();
    await click(12, 2);
    let o = await objs();
    assert(o.length === 3 && o[2].type === 'sign' && o[2].props && o[2].props.text === '', JSON.stringify(o[2]));
    await page.keyboard.press('Delete');
    assert((await objs()).length === 2, 'deleted');
    await page.keyboard.press('Control+z');
    assert((await objs()).length === 3, 'undo');
  });

  await step('sand on grass through the UI: paint grass, sand inside, erase sand → grass', async () => {
    await page.keyboard.press('t'); // Grass is the first terrain
    for (const y of [8, 9, 10, 11]) await drag([2, y], [10, y], 4);
    await page.locator('.opts .opt', { hasText: '🌿' }).click();
    await page.locator('.terrain-row .tr-name', { hasText: 'Sand' }).click();
    await click(6, 9);
    const t = await E(() => { const p = tsEditor.project; return { g: p.terrains[0].masks, s: p.terrains[2].masks }; });
    assert(await cell(6, 9) === t.s[0][0], 'lone sand');
    // (6,8) is on the grass's top row: it keeps its top edge, and the sand below still counts as grass for it
    assert(await cell(6, 8) === t.g[4 | 8 | 16 | 32 | 64][0], 'grass above sand: top edge, still joined below');
    assert(await cell(5, 9) === t.g[255][0], 'grass beside sand stays full (no edge against sand)');
    await page.locator('.opts').getByRole('radio', { name: 'Erase' }).click();
    await click(6, 9);
    assert(await cell(6, 9) === t.g[255][0], 'erasing sand brings grass back');
    await page.locator('.opts').getByRole('radio', { name: 'Paint' }).click();
  });

  await step('levels: add a level, paint there, switch back (level 1 untouched), rename, duplicate', async () => {
    await page.locator('.proj-btn').click();
    await sheetEl().getByRole('button', { name: '＋ New level' }).click();
    await sheetEl().getByRole('textbox').fill('Cave');
    await sheetEl().getByRole('button', { name: 'Add' }).click();
    await page.keyboard.press('Escape');
    assert(await E(() => tsEditor.project.levels.length === 2 && tsEditor.project.map.name === 'Cave'), 'Cave open');
    assert((await page.locator('.plevel').textContent()).includes('Cave (2/2)'), 'level shown under the name');
    assert(await E(() => tsEditor.project.map.objects.length) === 0, 'new level has no objects');
    await page.keyboard.press('b');
    const p = await page.locator('.dock .tp-canvas').boundingBox(), c = p.width / 8;
    await page.mouse.click(p.x + c * 3.5, p.y + c * 0.5); // stone
    await click(0, 0);
    assert(await cell(0, 0) === 3, 'painted in Cave');
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.layer-name', { hasText: 'Level 1' }).click();
    assert(await E(() => tsEditor.project.map.name) === 'Level 1', 'back on level 1');
    assert(await cell(0, 0) === -1 && (await objs()).length === 3, 'level 1 untouched');
    assert(await E(() => !tsEditor.history.canUndo), 'history starts fresh');
    await sheetEl().locator('button[aria-label="Options for Cave"]').click();
    await page.locator('.menu-item', { hasText: 'Duplicate' }).click();
    assert(await E(() => tsEditor.project.levels.map(l => l.name).join()) === 'Level 1,Cave,Cave copy', 'duplicated');
    await page.keyboard.press('Escape');
  });

  await step('Godot export: tres + one tscn per level, tile_map_data decodes to the painted cells', async () => {
    await page.locator('.export-btn').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '🤖 Godot 4 (.zip)' }).click()]);
    const files = unzip(fs.readFileSync(await dl.path()));
    const names = Object.keys(files).sort();
    assert(JSON.stringify(names) === JSON.stringify(['README-godot.txt', 'quest-cave-copy.tscn', 'quest-cave.tscn', 'quest-level-1.tscn', 'quest-tileset.png', 'quest-tileset.tres']), names.join());
    const tres = files['quest-tileset.tres'].toString();
    assert(tres.startsWith('[gd_resource type="TileSet" load_steps=3 format=3]'), 'header');
    assert(tres.includes('terrain_set_2/terrain_0/name = "Sand"') && tres.includes('terrain_set_1/mode = 2'), 'terrain sets');
    assert(/\n\d+:\d+\/0\/physics_layer_0\/polygon_0\/points = PackedVector2Array\(-8, -8, 8, -8, 8, 8, -8, 8\)\n/.test(tres), 'collision polygons');
    const cave = files['quest-cave.tscn'].toString();
    const bytes = cave.match(/tile_map_data = PackedByteArray\(([^)]*)\)/)[1].split(', ').map(Number);
    assert(JSON.stringify(G.readTileMapData(Uint8Array.from(bytes))) === JSON.stringify([[0, 0, 0, 3, 0, 0]]), 'one stone cell at 0,0: ' + bytes.join(','));
    const lvl = files['quest-level-1.tscn'].toString();
    assert(lvl.includes('[node name="Spawn_1" type="Marker2D" parent="Objects"]') && lvl.includes('position = Vector2(72, 72)'), 'spawn marker');
    assert(lvl.includes('[node name="boss_room" type="Area2D" parent="Objects"]') && lvl.includes('metadata/music = "boss"') && lvl.includes('metadata/once = true'), 'area with metadata');
    assert(lvl.includes('size = Vector2(64, 48)') && lvl.includes('position = Vector2(128, 56)'), 'area shape centred');
    await page.keyboard.press('Escape');
  });

  await step('game pack has every level (Tiled + JSON + PNG) and the godot folder', async () => {
    await page.locator('.export-btn').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '📦 Game pack (.zip)' }).click()]);
    const files = unzip(fs.readFileSync(await dl.path()));
    for (const lv of ['level-1', 'cave', 'cave-copy']) for (const ext of ['.tmj', '.tilemap.json', '-map.png']) assert(files[`quest-${lv}${ext}`], `missing quest-${lv}${ext}`);
    assert(files['godot/quest-tileset.tres'] && files['godot/quest-cave.tscn'], 'godot folder');
    const tmj = JSON.parse(files['quest-level-1.tmj']);
    const og = tmj.layers.find(l => l.type === 'objectgroup');
    assert(og.objects.length === 3 && og.objects[0].point === true && og.objects[1].type === 'trigger', 'Tiled objects');
    const km = JSON.parse(files['quest-cave.tilemap.json']).data;
    assert(km.level === 'Cave' && km.layers[0].data[0] === 3, 'cave JSON');
    await page.keyboard.press('Escape');
  });

  await step('reload keeps levels, the open level and objects', async () => {
    await E(() => tsEditor.save(true));
    await page.reload();
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.tsEditor && tsEditor.project.name === 'Quest');
    const s = await E(() => ({ n: tsEditor.project.levels.length, open: tsEditor.project.map.name, objs: tsEditor.project.levels[0].objects.length, cave: tsEditor.project.levels[1].layers[0].data[0] }));
    assert(s.n === 3 && s.open === 'Cave copy' && s.objs === 3 && s.cave === 3, JSON.stringify(s)); // Duplicate opened the copy
    assert((await page.locator('.project-card').count()) === 0, 'in the editor');
  });

  await step('phone: objects tool places a point with a tap', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const pg = await phone.newPage();
    pg.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    pg.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    await pg.goto(base + '/tileset-creator/');
    await pg.locator('.primary-btn').tap(); // fresh phone storage: make a new map
    await pg.locator('.ts-overlay').last().getByRole('button', { name: 'Create', exact: true }).tap();
    await pg.waitForFunction(() => window.tsEditor);
    await pg.locator('.tool[data-tool="objects"]').tap();
    const n0 = await pg.evaluate(() => tsEditor.project.map.objects.length);
    const pt = await pg.evaluate(() => { const v = tsEditor.view, p = tsEditor.project, b = v.canvas.getBoundingClientRect(); return { x: b.left + v.ox + 14.5 * p.tileW * v.zoom, y: b.top + v.oy + 12.5 * p.tileH * v.zoom }; });
    await pg.touchscreen.tap(pt.x, pt.y);
    assert(await pg.evaluate(() => tsEditor.project.map.objects.length) === n0 + 1, 'placed');
    await pg.screenshot({ path: path.join(require('os').tmpdir(), 'ts-phase3-phone.png') });
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
