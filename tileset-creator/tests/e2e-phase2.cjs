// Tileset Creator Phase 2 end-to-end test (Playwright + Chromium):  node tileset-creator/tests/e2e-phase2.cjs
// Terrain brush (paint + erase, exact tiles), flip/rotate, random brush, line, select → move / copy / undo,
// animate tiles, tile properties, a new terrain filled from a block, export (gid flip bits, wangsets,
// animation, properties, flags), reload keeps everything, phone options strip + terrain tap.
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
  const cell = (x, y, li = null) => E(([x, y, li]) => { const p = tsEditor.project; return p.map.layers[li ?? tsEditor.state.layer].data[y * p.map.w + x]; }, [x, y, li]);
  const cellXY = (x, y) => E(([x, y]) => { const v = tsEditor.view, p = tsEditor.project, r = v.canvas.getBoundingClientRect(); return { x: r.left + v.ox + (x + 0.5) * p.tileW * v.zoom, y: r.top + v.oy + (y + 0.5) * p.tileH * v.zoom }; }, [x, y]);
  const drag = async (a, b, steps = 6) => { const A = await cellXY(...a), B = await cellXY(...b); await page.mouse.move(A.x, A.y); await page.mouse.down(); await page.mouse.move(B.x, B.y, { steps }); await page.mouse.up(); };
  const click = async (x, y) => { const A = await cellXY(x, y); await page.mouse.click(A.x, A.y); };
  const dockCell = async (cx, cy) => { const r = await page.locator('.dock .tp-canvas').boundingBox(); const c = r.width / 8; return { x: r.x + c * (cx + 0.5), y: r.y + c * (cy + 0.5) }; };
  const dockDrag = async (a, b) => { const A = await dockCell(...a), B = await dockCell(...b); await page.mouse.move(A.x, A.y); await page.mouse.down(); await page.mouse.move(B.x, B.y, { steps: 4 }); await page.mouse.up(); };
  const opt = name => page.locator('.opts').getByRole('button', { name, exact: false });
  const sheetEl = () => page.locator('.ts-overlay').last();
  const T = await import(path.join(ROOT, 'tileset-creator/js/terrain.js'));

  await step('new map with starter tiles and terrains', async () => {
    await page.goto(base + '/tileset-creator/');
    await page.locator('.primary-btn').click();
    await sheetEl().getByRole('textbox', { name: 'Name' }).fill('Phase Two');
    await sheetEl().getByRole('button', { name: 'Create', exact: true }).click();
    await page.waitForFunction(() => window.tsEditor && tsEditor.project.tiles.length === 127);
  });

  await step('terrain brush paints a 3×3 blob with the exact edge, corner and centre tiles', async () => {
    await page.keyboard.press('t');
    assert(await E(() => tsEditor.state.tool) === 'terrain', 'terrain tool');
    assert(await page.locator('.opts').textContent().then(t => t.includes('Grass')), 'Grass shown in options');
    for (const y of [5, 6, 7]) await drag([3, y], [5, y], 3);
    const masks = await E(() => tsEditor.project.terrains[0].masks);
    const want = m => masks[m][0];
    assert(await cell(4, 6) === want(255), 'centre = full tile');
    assert(await cell(3, 5) === want(T.E | T.SE | T.S), 'top-left corner');
    assert(await cell(4, 5) === want(T.E | T.SE | T.S | T.SW | T.W), 'top edge');
    assert(await cell(5, 7) === want(T.N | T.W | T.NW), 'bottom-right corner');
    assert(await cell(2, 5) === -1, 'outside untouched');
  });

  await step('terrain erase removes a cell and re-fits its neighbours; undo puts it back', async () => {
    await page.locator('.opts').getByRole('radio', { name: 'Erase' }).click();
    await click(4, 6);
    const masks = await E(() => tsEditor.project.terrains[0].masks);
    assert(await cell(4, 6) === -1, 'erased');
    assert(await cell(4, 5) === masks[T.E | T.W][0], 'top edge now open below: E+W only, got ' + await cell(4, 5));
    await page.keyboard.press('Control+z');
    assert(await cell(4, 6) === masks[255][0], 'undo restored the centre');
    assert(await cell(4, 5) === masks[T.E | T.SE | T.S | T.SW | T.W][0], 'undo restored the neighbour');
    await page.locator('.opts').getByRole('radio', { name: 'Paint' }).click();
  });

  await step('flip and rotate a tile (X, Z) then paint it', async () => {
    await page.keyboard.press('b');
    const p = await dockCell(5, 0); await page.mouse.click(p.x, p.y); // tile 5: wood (not symmetric)
    await page.keyboard.press('x');
    await click(10, 2);
    assert(await cell(10, 2) === 5 + (1 << 24), 'flipped H: ' + await cell(10, 2));
    await page.keyboard.press('z');
    await click(11, 2);
    const v = await cell(11, 2);
    assert((v & 0xFFFFFF) === 5 && ((v >>> 24) & 7) === (await E(async () => { const M = await import('./js/model.js'); return M.composeFlags('cw', M.FLIP_H); })), 'rotated after flip: ' + v);
    assert(await page.locator('.stamp-pill').textContent() === 'Turned tile');
  });

  await step('random brush uses every tile of the stamp', async () => {
    await dockDrag([0, 0], [2, 0]); // grass, grass top, dirt
    await opt('🎲 Random').click();
    assert(await E(() => tsEditor.state.random), 'random on');
    await drag([0, 10], [19, 10], 20);
    const row = await E(() => { const p = tsEditor.project; return Array.from(p.map.layers[0].data.slice(10 * 20, 11 * 20)); });
    assert(row.every(v => v >= 0 && v <= 2), 'only stamp tiles: ' + row);
    assert(new Set(row).size === 3, 'all three used: ' + row);
    await opt('🎲 Random').click();
  });

  await step('line mode draws a straight line from a 2-step drag', async () => {
    const p = await dockCell(3, 0); await page.mouse.click(p.x, p.y); // stone
    await opt('／ Line').click();
    await drag([0, 13], [9, 13], 2);
    const row = await E(() => Array.from(tsEditor.project.map.layers[0].data.slice(13 * 20, 13 * 20 + 11)));
    assert(row.slice(0, 10).every(v => v === 3) && row[10] === -1, 'ten stone cells: ' + row);
    await opt('／ Line').click();
  });

  await step('select an area, drag it down one row, undo; copy makes a stamp', async () => {
    await page.keyboard.press('s');
    await drag([0, 13], [3, 13], 3);
    assert(JSON.stringify(await E(() => tsEditor.state.selection)) === '{"x0":0,"y0":13,"x1":3,"y1":13}', 'selection');
    await drag([1, 13], [1, 14], 2);
    assert(await cell(0, 13) === -1 && await cell(0, 14) === 3 && await cell(4, 13) === 3, 'moved down');
    assert(JSON.stringify(await E(() => tsEditor.state.selection)) === '{"x0":0,"y0":14,"x1":3,"y1":14}', 'selection followed');
    await page.keyboard.press('Control+z');
    assert(await cell(0, 13) === 3 && await cell(0, 14) === -1, 'undo');
    await drag([0, 13], [1, 13], 2);
    await opt('⧉ Copy').click();
    const stp = await E(() => tsEditor.state.stamp);
    assert(stp.w === 2 && stp.h === 1 && await E(() => tsEditor.state.tool) === 'brush', 'copied as stamp, brush active');
  });

  await step('select tool tap picks up a tile', async () => {
    await page.keyboard.press('s');
    await click(4, 6);
    const masks = await E(() => tsEditor.project.terrains[0].masks);
    assert((await E(() => tsEditor.state.stamp.cells[0])) === masks[255][0] && await E(() => tsEditor.state.tool) === 'brush', 'picked');
  });

  await step('animate selected tiles; it plays on the map', async () => {
    await dockDrag([0, 0], [2, 0]);
    await page.locator('.dock button[aria-label="More tile actions"]').click();
    await page.locator('.menu-item', { hasText: 'Animate selected tiles' }).click();
    await page.waitForSelector('.anim-sheet .frame-row');
    assert(await page.locator('.anim-sheet .frame-row').count() === 3, '3 frames');
    const f = page.locator('.anim-sheet input[aria-label="Frame 2 milliseconds"]');
    await f.fill('250'); await f.press('Tab');
    await sheetEl().getByRole('button', { name: 'Done' }).click();
    const anim = await E(() => tsEditor.project.tiles[0].anim);
    assert(JSON.stringify(anim) === JSON.stringify([{ tile: 0, ms: 120 }, { tile: 1, ms: 250 }, { tile: 2, ms: 120 }]), JSON.stringify(anim));
    await page.keyboard.press('b');
    await click(15, 3);
    await page.waitForTimeout(100);
    assert(await E(() => tsEditor.view.animCells && tsEditor.view.animCells.size > 0), 'animated cells tracked');
    await page.keyboard.press('Control+z'); // undo the paint
    await page.keyboard.press('Control+z'); // undo the frame time
    assert(await E(() => tsEditor.project.tiles[0].anim[1].ms) === 120, 'frame time undone');
    await page.keyboard.press('Control+Shift+Z');
  });

  await step('tile properties', async () => {
    const q = await dockCell(3, 1); await page.mouse.click(q.x, q.y); // tile 11 (spikes)
    await page.locator('.dock button[aria-label="More tile actions"]').click();
    await page.locator('.menu-item', { hasText: 'Tile properties' }).click();
    await sheetEl().getByRole('button', { name: '＋ Add property' }).click();
    await sheetEl().locator('input[aria-label="Property name"]').fill('damage');
    await sheetEl().locator('input[aria-label="Property value"]').fill('2');
    await sheetEl().getByRole('button', { name: 'Save' }).click();
    assert(JSON.stringify(await E(() => tsEditor.project.tiles[11].props)) === '{"damage":2}', 'saved as a number');
  });

  await step('new 16-tile terrain filled from a block, then painted', async () => {
    await page.locator('.ts-top button[aria-label="Map menu"]').click();
    await page.locator('.menu-item', { hasText: 'Terrains' }).click();
    await sheetEl().getByRole('button', { name: '＋ New terrain' }).click();
    await sheetEl().getByRole('textbox').fill('Pond');
    await sheetEl().getByRole('button', { name: 'Next' }).click();
    await page.waitForSelector('.terrain-editor .slot');
    await page.locator('.terrain-editor').getByRole('radio', { name: 'Sides only (16)' }).click();
    assert(await page.locator('.terrain-editor .slot').count() === 16, '16 slots');
    // Water's 16 tiles sit at rows 8-9 (indices 64-79) of the 8-column tileset: drag that block in the picker
    const pk = page.locator('.terrain-editor .tp-canvas');
    await pk.scrollIntoViewIfNeeded();
    // scroll the picker so rows 8-9 are on screen, then measure where the canvas is now
    await E(() => { const s = document.querySelector('.terrain-editor .tp-scroll'), c = s.querySelector('canvas'); s.scrollTop = c.getBoundingClientRect().width / 8 * 8 - 4; });
    const r = await pk.boundingBox(), c = r.width / 8;
    await page.mouse.move(r.x + c * 0.5, r.y + c * 8.5); await page.mouse.down();
    await page.mouse.move(r.x + c * 7.5, r.y + c * 9.5, { steps: 4 }); await page.mouse.up();
    const pond = await E(() => tsEditor.project.terrains.find(t => t.name === 'Pond'));
    assert(pond.kind === 'sides' && Object.keys(pond.masks).length === 16 && pond.masks[0][0] === 64 && pond.masks[15][0] === 79, JSON.stringify(pond.masks));
    await page.keyboard.press('Escape'); // editor
    await sheetEl().locator('.tr-name', { hasText: 'Pond' }).click();
    assert(await E(() => tsEditor.state.tool) === 'terrain', 'terrain tool');
    await drag([12, 6], [14, 6], 3);
    assert(await cell(13, 6) === 64 + (2 | 8) && await cell(12, 6) === 64 + 2, 'pond tiles by side mask');
  });

  await step('export: flip bits, wangsets, animation, properties, flags', async () => {
    await page.locator('.export-btn').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '📦 Game pack (.zip)' }).click()]);
    const files = unzip(fs.readFileSync(await dl.path()));
    const tmj = JSON.parse(files['phase-two.tmj']), tsj = JSON.parse(files['phase-two-tileset.tsj']);
    assert(tmj.layers[0].data[2 * 20 + 10] === 6 + 0x80000000, 'H flip bit in gid');
    assert(tsj.wangsets.length === 4 && tsj.wangsets.map(w => w.name).join() === 'Grass,Water,Sand,Pond', 'wangsets');
    assert(tsj.wangsets[0].type === 'mixed' && tsj.wangsets[0].wangtiles.length === 47, 'blob wangset');
    const t0 = tsj.tiles.find(t => t.id === 0), t11 = tsj.tiles.find(t => t.id === 11);
    assert(t0.animation.length === 3 && t0.animation[1].duration === 250, 'animation');
    assert(t11.properties.some(p => p.name === 'damage' && p.type === 'int' && p.value === 2), 'property');
    const tm = JSON.parse(files['phase-two.tilemap.json']).data;
    assert(tm.layers[0].flags[2 * 20 + 10] === 1 && tm.layers[0].data[2 * 20 + 10] === 5, 'kdl flags + plain index');
    const ts = JSON.parse(files['phase-two.tileset.json']).data;
    assert(ts.terrains.length === 4 && ts.tiles[0].animation.length === 3 && ts.tiles[11].properties.damage === 2, 'kdl tileset');
    await page.keyboard.press('Escape');
  });

  await step('reload keeps terrains, animation, properties and flips', async () => {
    await E(() => tsEditor.save(true));
    await page.reload();
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.tsEditor && tsEditor.project.name === 'Phase Two');
    const s = await E(() => ({ tr: tsEditor.project.terrains.length, anim: tsEditor.project.tiles[0].anim.length, prop: tsEditor.project.tiles[11].props.damage, flip: tsEditor.project.map.layers[0].data[2 * 20 + 10] }));
    assert(s.tr === 4 && s.anim === 3 && s.prop === 2 && s.flip === 5 + (1 << 24), JSON.stringify(s));
  });

  await step('phone: options strip, terrain tap, select buttons', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const pg = await phone.newPage();
    pg.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    pg.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    await pg.goto(base + '/tileset-creator/');
    await pg.locator('.primary-btn').click();
    await pg.locator('.ts-overlay').last().getByRole('button', { name: 'Create', exact: true }).click();
    await pg.waitForSelector('.opts .opt');
    assert(await pg.locator('.toolbar .tool').count() === 7, 'seven tools');
    await pg.locator('.tool[data-tool="terrain"]').tap();
    const at = await pg.evaluate(() => { const v = tsEditor.view, p = tsEditor.project, b = v.canvas.getBoundingClientRect(); return { x: b.left + v.ox + 4.5 * p.tileW * v.zoom, y: b.top + v.oy + 4.5 * p.tileH * v.zoom }; });
    await pg.touchscreen.tap(at.x, at.y);
    const v = await pg.evaluate(() => tsEditor.project.map.layers[0].data[4 * 20 + 4]);
    const lone = await pg.evaluate(() => tsEditor.project.terrains[0].masks[0][0]);
    assert(v === lone, 'single grass cell uses the lone (mask 0) tile');
    await pg.locator('.tool[data-tool="select"]').tap();
    assert((await pg.locator('.opts').textContent()).includes('Drag: select'), 'select hint');
    await pg.screenshot({ path: path.join(require('os').tmpdir(), 'ts-phase2-phone.png') });
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
