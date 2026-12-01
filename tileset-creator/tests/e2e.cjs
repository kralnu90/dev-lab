// Tileset Creator end-to-end test (Playwright + Chromium, headless):  node tileset-creator/tests/e2e.cjs
// Walks Phase 1: launcher → new map with starter tiles → brush/undo/redo → fill → box → pick → layers →
// collision in the tile panel → import an image (dedupe) → import a Pixel Art sprite → export game pack
// (checks zip contents, Tiled JSON, collision grid, PNG sizes) → project file round trip → autosave
// across reload → offline reload → phone layout with touch → other lab pages still load.
// Fails on any console error.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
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

/** Read a stored (uncompressed) zip into { name: Buffer }. */
function unzip(buf) {
  const out = {};
  let o = 0;
  while (buf.readUInt32LE(o) === 0x04034b50) {
    const method = buf.readUInt16LE(o + 8), size = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28);
    const name = buf.slice(o + 30, o + 30 + nl).toString();
    assert(method === 0, 'stored zip');
    out[name] = buf.slice(o + 30 + nl + xl, o + 30 + nl + xl + size);
    o += 30 + nl + xl + size;
  }
  return out;
}
const pngSize = b => { assert(b.slice(1, 4).toString() === 'PNG', 'PNG signature'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

(async () => {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const layerData = (i = null) => E(i => { const p = tsEditor.project; const L = p.map.layers[i ?? tsEditor.state.layer]; return Array.from(L.data); }, i);
  const count = (arr, v) => arr.filter(x => x === v).length;

  // A cell's centre on screen.
  const cellXY = async (x, y) => E(([x, y]) => {
    const v = tsEditor.view, p = tsEditor.project, r = v.canvas.getBoundingClientRect();
    return { x: r.left + v.ox + (x + 0.5) * p.tileW * v.zoom, y: r.top + v.oy + (y + 0.5) * p.tileH * v.zoom };
  }, [x, y]);
  const drag = async (a, b, steps = 8) => {
    const A = await cellXY(...a), B = await cellXY(...b);
    await page.mouse.move(A.x, A.y); await page.mouse.down();
    await page.mouse.move(B.x, B.y, { steps }); await page.mouse.up();
  };
  const click = async (x, y) => { const A = await cellXY(x, y); await page.mouse.click(A.x, A.y); };
  const sheetBtn = name => page.locator('.ts-overlay').last().getByRole('button', { name, exact: true });

  await step('launcher shows Tileset Creator as ready and opens it', async () => {
    await page.goto(base + '/');
    const tile = page.locator('#toolGrid a, #toolGrid button').filter({ hasText: 'Tileset Creator' });
    assert(await tile.count() === 1, 'tile present');
    assert(!(await tile.textContent()).includes('Coming soon'), 'not "coming soon"');
    await tile.click();
    await page.waitForURL(/tileset-creator/);
    await page.waitForSelector('.home-head');
  });

  await step('home: New map with starter tiles opens the editor', async () => {
    await page.locator('.primary-btn').click();
    await page.locator('.ts-overlay').getByRole('textbox', { name: 'Name' }).fill('E2E Forest');
    await sheetBtn('Create').click();
    await page.waitForSelector('.editor .map-canvas');
    // 12 starter tiles + Grass (47) + Water (16) + Sand on grass (47), each group on a fresh row of 8
    await page.waitForFunction(() => window.tsEditor && tsEditor.project.tiles.length === 127);
    assert(await E(() => tsEditor.project.terrains.map(t => t.name).join()) === 'Grass,Water,Sand', 'starter terrains');
    const p = await E(() => ({ w: tsEditor.project.map.w, h: tsEditor.project.map.h, tw: tsEditor.project.tileW, name: tsEditor.project.name }));
    assert(p.w === 20 && p.h === 15 && p.tw === 16 && p.name === 'E2E Forest', JSON.stringify(p));
    assert(await page.locator('.editor.wide .dock .tile-panel').count() === 1, 'dock on desktop');
  });

  await step('brush stroke paints a continuous line; undo / redo', async () => {
    await drag([1, 1], [8, 1], 3); // few mouse steps: the line must still be continuous
    let d = await layerData();
    for (let x = 1; x <= 8; x++) assert(d[1 * 20 + x] === 0, 'cell ' + x);
    assert(count(d, 0) === 8, 'exactly 8 cells');
    await page.keyboard.press('Control+z');
    d = await layerData(); assert(count(d, -1) === 300, 'undone');
    await page.keyboard.press('Control+Shift+Z');
    d = await layerData(); assert(count(d, 0) === 8, 'redone');
  });

  await step('pick a different tile in the dock, box tool fills a rectangle', async () => {
    // tile 3 (stone) is column 3, row 0 of the 8-column starter layout
    const r = await page.locator('.dock .tp-canvas').boundingBox();
    const cell = r.width / 8;
    await page.mouse.click(r.x + cell * 3.5, r.y + cell * 0.5);
    assert(await E(() => tsEditor.state.stamp.cells[0]) === 3, 'stone picked');
    await page.keyboard.press('r');
    await drag([2, 4], [5, 6]);
    const d = await layerData();
    assert(count(d, 3) === 12, 'box 4×3 = 12 cells, got ' + count(d, 3));
  });

  await step('multi-tile stamp from a drag in the tileset', async () => {
    const r = await page.locator('.dock .tp-canvas').boundingBox();
    const cell = r.width / 8;
    await page.mouse.move(r.x + cell * 0.5, r.y + cell * 0.5); await page.mouse.down();
    await page.mouse.move(r.x + cell * 1.5, r.y + cell * 1.5, { steps: 4 }); await page.mouse.up();
    const st = await E(() => tsEditor.state.stamp);
    assert(st.w === 2 && st.h === 2 && JSON.stringify(st.cells) === '[0,1,8,9]', JSON.stringify(st));
    assert(await E(() => tsEditor.state.tool) === 'rect', 'picking a tile keeps the Box tool');
    await page.keyboard.press('b');
    await click(12, 10);
    const d = await layerData();
    assert(d[10 * 20 + 12] === 0 && d[10 * 20 + 13] === 1 && d[11 * 20 + 12] === 8 && d[11 * 20 + 13] === 9, 'stamp placed');
  });

  await step('fill floods only the empty area; pick copies a tile', async () => {
    await page.locator('.dock .empty-chip').click(); // painting with "empty" first, to test the chip
    assert(await E(() => tsEditor.state.stamp.cells[0]) === -1);
    const r = await page.locator('.dock .tp-canvas').boundingBox();
    await page.mouse.click(r.x + r.width / 8 * 4.5, r.y + r.width / 8 * 0.5); // tile 4 (brick)
    await page.keyboard.press('f');
    await click(19, 14);
    const d = await layerData();
    const filled = count(d, 4);
    assert(filled === 300 - 8 - 12 - 4, 'filled the rest, got ' + filled + ' ' + JSON.stringify(await E(() => ({ tool: tsEditor.state.tool, stamp: tsEditor.state.stamp, c: tsEditor.project.map.layers[0].data[299], counts: [...new Set(tsEditor.project.map.layers[0].data)] }))));
    await page.keyboard.press('i');
    await click(3, 5);
    assert(await E(() => tsEditor.state.stamp.cells[0]) === 3, 'picked stone from the map');
    await page.keyboard.press('Control+z'); // undo the fill
    assert(count(await layerData(), 4) === 0, 'fill undone');
  });

  await step('layers: add a layer and paint on it, the other layer untouched', async () => {
    await page.locator('.ts-top button[aria-label="Map menu"]').click();
    await sheetBtn('Layers').click().catch(async () => page.locator('.menu-item', { hasText: 'Layers' }).click());
    await page.locator('.ts-overlay').last().getByRole('button', { name: '＋ Add layer' }).click();
    assert(await E(() => tsEditor.project.map.layers.length) === 2, '2 layers');
    assert(await E(() => tsEditor.state.layer) === 1, 'drawing on new layer');
    await page.keyboard.press('Escape');
    await page.keyboard.press('b');
    await click(0, 0);
    assert((await layerData(1))[0] === 3, 'painted on layer 2');
    assert((await layerData(0))[0] === -1, 'layer 1 untouched');
  });

  await step('collision mode in the tile panel cycles none → solid → platform', async () => {
    const dock = page.locator('.dock');
    await dock.getByRole('radio', { name: '🧱 Collision' }).click();
    const r = await page.locator('.dock .tp-canvas').boundingBox(), cell = r.width / 8;
    const before = await E(() => tsEditor.project.tiles[0].collision); // grass: none
    await page.mouse.click(r.x + cell * 0.5, r.y + cell * 0.5);
    const a = await E(() => tsEditor.project.tiles[0].collision);
    await page.mouse.click(r.x + cell * 0.5, r.y + cell * 0.5);
    const b = await E(() => tsEditor.project.tiles[0].collision);
    assert(before === 'none' && a === 'solid' && b === 'platform', [before, a, b].join());
    assert(await E(() => tsEditor.state.showCollision), 'overlay switched on');
    await page.keyboard.press('Control+z');
    assert(await E(() => tsEditor.project.tiles[0].collision) === 'solid', 'collision undo');
    await dock.getByRole('radio', { name: '🖌️ Pick' }).click();
  });

  // Fixture image: 64×16 = red, blue, red, transparent (16 px tiles), made in the browser.
  const fixture = path.join(OUT, 'sheet.png');
  fs.writeFileSync(fixture, Buffer.from(await E(() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 16; const g = c.getContext('2d');
    g.fillStyle = '#ff0000'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#0000ff'; g.fillRect(16, 0, 16, 16); g.fillStyle = '#ff0000'; g.fillRect(32, 0, 16, 16);
    return c.toDataURL('image/png').split(',')[1];
  }), 'base64'));

  await step('import an image: duplicates merged, empty skipped, painted on the map', async () => {
    await page.locator('.dock').getByRole('button', { name: '＋ Add tiles' }).click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.ts-overlay').last().locator('.tile', { hasText: 'Image file' }).click()]);
    await chooser.setFiles(fixture);
    await page.waitForSelector('.slice-canvas');
    const sheetEl = page.locator('.ts-overlay').last();
    await sheetEl.locator('.row', { hasText: 'Keep sheet layout' }).locator('input').click(); // off: dedupe
    await sheetEl.locator('.row', { hasText: 'Also paint it on the map' }).locator('input').click();
    const summary = await sheetEl.locator('.slice-summary').textContent();
    assert(/4 tiles/.test(summary) && /2 new/.test(summary) && /1 empty/.test(summary) && /1 duplicate/.test(summary), summary);
    await sheetEl.getByRole('button', { name: 'Add tiles' }).click();
    await page.waitForFunction(() => tsEditor.project.tiles.length === 129);
    const d = await layerData(1);
    assert(d[0] === 127 && d[1] === 128 && d[2] === 127 && d[3] === -1, 'picture rebuilt: ' + d.slice(0, 4));
  });

  await step('import a Pixel Art sprite (read from its database), frames side by side', async () => {
    await E(() => new Promise((res, rej) => {
      const req = indexedDB.open('kralnu-pixel-labs', 3);
      req.onupgradeneeded = () => { const d = req.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('refs', { keyPath: 'projectId' }); const s = d.createObjectStore('snapshots', { keyPath: 'id' }); s.createIndex('projectId', 'projectId'); d.createObjectStore('publishQueue', { keyPath: 'id' }); };
      req.onsuccess = () => {
        const d = req.result, green = 0xff00ff00 >>> 0, yellow = 0xff00ffff >>> 0;
        const sprite = { name: 'Coin', width: 16, height: 16, layers: [{ id: 1, name: 'L', visible: true, opacity: 255 }], frames: [{ id: 2, duration: 100 }, { id: 3, duration: 100 }],
          cels: new Map([['1:2', new Uint32Array(256).fill(green)], ['1:3', new Uint32Array(256).fill(yellow)]]), palette: [], paletteName: 'x', grid: null, nextId: 4 };
        const t = d.transaction('projects', 'readwrite');
        t.objectStore('projects').put({ id: 'spr1', name: 'Coin', width: 16, height: 16, frames: 2, updatedAt: Date.now(), createdAt: Date.now(), thumb: '', sprite });
        t.oncomplete = () => { d.close(); res(); }; t.onerror = () => rej(t.error);
      };
      req.onerror = () => rej(req.error);
    }));
    await page.locator('.dock').getByRole('button', { name: '＋ Add tiles' }).click();
    await page.locator('.ts-overlay').last().locator('.tile', { hasText: 'From Pixel Art' }).click();
    await page.locator('.sprite-item', { hasText: 'Coin' }).click();
    await page.waitForSelector('.slice-canvas');
    const sheetEl = page.locator('.ts-overlay').last();
    const summary = await sheetEl.locator('.slice-summary').textContent();
    assert(/2 tiles/.test(summary) && /2 frames/.test(summary), summary);
    const n0 = await E(() => tsEditor.project.tiles.length);
    await sheetEl.getByRole('button', { name: 'Add tiles' }).click();
    await page.waitForFunction(n => tsEditor.project.tiles.length > n, n0);
    const last2 = await E(() => tsEditor.project.tiles.slice(-2).map(t => Array.from(t.px.slice(0, 4))));
    assert(JSON.stringify(last2) === '[[0,255,0,255],[255,255,0,255]]', 'green then yellow: ' + JSON.stringify(last2));
    const anim = await E(() => tsEditor.project.tiles[tsEditor.project.tiles.length - 2].anim);
    assert(anim && anim.length === 2 && anim[0].ms === 100, 'Pixel Art frames became an animated tile: ' + JSON.stringify(anim));
  });

  let zipName;
  await step('export game pack: files, Tiled map, collision grid, PNG sizes', async () => {
    await page.locator('.export-btn').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '📦 Game pack (.zip)' }).click()]);
    zipName = dl.suggestedFilename();
    assert(zipName === 'e2e-forest.zip', zipName);
    const files = unzip(fs.readFileSync(await dl.path()));
    const names = Object.keys(files).sort();
    assert(JSON.stringify(names) === JSON.stringify(['README.txt', 'e2e-forest-map.png', 'e2e-forest-tileset.png', 'e2e-forest-tileset.tsj', 'e2e-forest.tilemap.json', 'e2e-forest.tileset.json', 'e2e-forest.tmj', 'godot/README-godot.txt', 'godot/e2e-forest-tileset.png', 'godot/e2e-forest-tileset.tres', 'godot/e2e-forest.tscn']), names.join());
    const p = await E(() => ({ cols: tsEditor.project.tileCols, n: tsEditor.project.tiles.length, w: tsEditor.project.map.w, h: tsEditor.project.map.h, L1: Array.from(tsEditor.project.map.layers[1].data) }));
    const tmj = JSON.parse(files['e2e-forest.tmj']);
    assert(tmj.layers.length === 2 && tmj.layers[1].data.length === p.w * p.h, 'tmj layers');
    assert(tmj.layers[1].data[0] === p.L1[0] + 1 && tmj.layers[1].data[3] === 0, 'gids');
    const tsj = JSON.parse(files['e2e-forest-tileset.tsj']);
    assert(tsj.tilecount === p.n && tsj.columns === p.cols, 'tsj');
    const [tw, th] = pngSize(files['e2e-forest-tileset.png']);
    assert(tw === p.cols * 16 && th === Math.ceil(p.n / p.cols) * 16, `tileset png ${tw}×${th}`);
    const [mw, mh] = pngSize(files['e2e-forest-map.png']);
    assert(mw === p.w * 16 && mh === p.h * 16, 'map png size');
    const tm = JSON.parse(files['e2e-forest.tilemap.json']);
    assert(tm.kdl === 1 && tm.type === 'tilemap' && tm.tool === 'tileset-creator', 'kdl wrapper');
    assert(tm.data.collision.data[1 * 20 + 2] === 1, 'stone (solid) cell in the collision grid');
    assert(tm.data.collision.data[1 * 20 + 1] === 1, 'grass set to solid shows as solid');
  });

  await step('map image export at 2×; project file export', async () => {
    const ov = page.locator('.ts-overlay').last();
    await ov.getByRole('radio', { name: '2×' }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), ov.getByRole('button', { name: '🗺️ Map image' }).click()]);
    const [w, h] = pngSize(fs.readFileSync(await dl.path()));
    assert(w === 20 * 32 && h === 15 * 32, `2× map ${w}×${h}`);
    const [pf] = await Promise.all([page.waitForEvent('download'), ov.getByRole('button', { name: '💾 Project file (.kdltiles)' }).click()]);
    fs.copyFileSync(await pf.path(), path.join(OUT, 'map.kdltiles'));
    const j = JSON.parse(fs.readFileSync(path.join(OUT, 'map.kdltiles'), 'utf8'));
    assert(j.type === 'tileset-project' && j.data.tiles.length > 14, 'project file');
    await page.keyboard.press('Escape');
  });

  await step('autosave survives a reload; home lists the map', async () => {
    await E(() => tsEditor.save(true));
    const before = await layerData(1);
    await page.reload();
    await page.waitForSelector('.home-head');
    assert(await page.locator('.project-card').count() === 1, 'one map');
    await page.locator('.primary-btn').click(); // Continue
    await page.waitForFunction(() => window.tsEditor && tsEditor.project.name === 'E2E Forest');
    assert(JSON.stringify(await layerData(1)) === JSON.stringify(before), 'cells kept');
  });

  await step('open the project file from home as a second map', async () => {
    await page.locator('.ts-top button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.tile', { hasText: 'Open file' }).click()]);
    await chooser.setFiles(path.join(OUT, 'map.kdltiles'));
    await page.waitForFunction(() => window.tsEditor && document.querySelector('.editor'));
    await page.locator('.ts-top button[aria-label="Home"]').click();
    await page.waitForSelector('.project-card');
    assert(await page.locator('.project-card').count() === 2, 'two maps');
  });

  await step('works offline after the first visit', async () => {
    await E(() => navigator.serviceWorker.ready);
    await page.reload(); // let the service worker take control and cache
    await page.waitForSelector('.home-head');
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.project-card');
    await page.locator('.project-card .pc-open').first().click();
    await page.waitForSelector('.editor .map-canvas');
    await ctx.setOffline(false);
  });

  await step('phone layout: tray, tiles sheet, touch drawing, two-finger tap undo', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const pg = await phone.newPage();
    pg.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    pg.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await pg.goto(base + '/tileset-creator/');
    await pg.waitForSelector('.primary-btn');
    await pg.locator('.primary-btn').click();
    await pg.locator('.ts-overlay').last().getByRole('button', { name: 'Create', exact: true }).click();
    await pg.waitForSelector('.tray .tray-tile');
    assert(await pg.locator('.editor.wide').count() === 0, 'no dock on phone');
    assert(await pg.locator('.tray .tray-tile').count() === 17, 'empty + 16 recent tiles');
    await pg.locator('.tiles-chip').tap();
    await pg.waitForSelector('.tiles-sheet .tp-canvas');
    const r = await pg.locator('.tiles-sheet .tp-canvas').boundingBox();
    await pg.touchscreen.tap(r.x + r.width / 8 * 2.5, r.y + 10); // tile 2 (dirt); sheet closes
    await pg.waitForSelector('.tiles-sheet', { state: 'detached' });
    const at = await pg.evaluate(() => { const v = tsEditor.view, p = tsEditor.project, b = v.canvas.getBoundingClientRect(); return { x: b.left + v.ox + 5.5 * p.tileW * v.zoom, y: b.top + v.oy + 5.5 * p.tileH * v.zoom }; });
    await pg.touchscreen.tap(at.x, at.y);
    assert(await pg.evaluate(() => tsEditor.project.map.layers[0].data[5 * 20 + 5]) === 2, 'tap painted dirt');
    // two-finger tap → undo (dispatch touch pointer events like a real two-finger tap)
    await pg.evaluate(() => {
      const c = tsEditor.view.canvas, b = c.getBoundingClientRect();
      const ev = (type, id, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: b.left + x, clientY: b.top + 100, bubbles: true, isPrimary: id === 11, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
      ev('pointerdown', 11, 100); ev('pointerdown', 12, 160); ev('pointerup', 11, 100); ev('pointerup', 12, 160);
    });
    assert(await pg.evaluate(() => tsEditor.project.map.layers[0].data[5 * 20 + 5]) === -1, 'two-finger tap undid it');
    await pg.screenshot({ path: path.join(OUT, 'phone-editor.png') });
    await phone.close();
  });

  await step('other lab pages still load cleanly', async () => {
    for (const u of ['/', '/pixel-art/', '/audio-lab/']) {
      await page.goto(base + u);
      await page.waitForLoadState('load');
    }
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed  (artifacts: ${OUT})`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
