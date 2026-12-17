// The Dev Lab clipboard end to end (Playwright + Chromium):  node shared/tests/e2e-labclip.cjs
// Copy in Pixel Art → paste in Pixel Art, Studio Art (crisp, bigger), Tileset Creator (becomes tiles) and
// Storyboard (a sticker); copy in Studio Art, Tileset Creator and Storyboard → paste in Pixel Art. No console errors.
// Needs the built Pixel Art (pixel-art/). ROOT = served folder (default: the repo); CHROME = path to Chrome.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ROOT || path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise((res) => {
  const srv = http.createServer((req, rsp) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); rsp.end('nf'); return; }
    rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(rsp);
  }).listen(0, () => res(srv));
});
let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n     ' + (e && e.stack || e)); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const rgba = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const RED = rgba(220, 40, 50), BLUE = rgba(30, 60, 200);

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 }, deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e) + (process.env.DEBUG ? '\n' + e.stack : '')));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const clip = () => E(async () => (await import('/shared/labclip.js')).peek());
  // A paste with no picture from outside (like Ctrl+V when the system clipboard has nothing new).
  const pasteEvent = () => E(() => document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })));
  const overlay = () => page.locator('.ts-overlay').last();

  // ------------------------------------------------------------ Pixel Art
  await step('Pixel Art: Copy layer puts the drawing (trimmed) on the lab clipboard', async () => {
    await page.goto(`${base}/pixel-art/?e2e`);
    await page.locator('button', { hasText: 'New sprite' }).first().click();
    await page.locator('.template', { hasText: '32×32 Sprite' }).click();
    await page.locator('button', { hasText: 'Create sprite' }).click();
    await page.waitForFunction(() => globalThis.__pixelEditor);
    // An 8 × 6 red block with a blue corner, at (4, 5).
    await E(([R, B]) => { const { ed } = globalThis.__pixelEditor; for (let y = 5; y < 11; y++) for (let x = 4; x < 12; x++) ed.activeCel[y * ed.w + x] = (x === 4 && y === 5) ? B : R; ed.revision++; ed.emit('pixels'); }, [RED, BLUE]);
    await page.locator('nav.toolbar button.tool', { hasText: 'Select' }).click();
    await page.locator('nav.toolbar button.tool.on').click();
    await page.locator('.popover .pop-tool', { hasText: 'Copy layer' }).click();
    await page.waitForFunction(async () => { const m = await (await import('/shared/labclip.js')).peek(); return m && m.from === 'Pixel Art'; });
    const m = await clip();
    assert(m.w === 8 && m.h === 6 && m.pixel === true, JSON.stringify(m));
  });

  await step('Pixel Art: Paste puts it in the middle as a selection you can drag', async () => {
    await page.locator('nav.toolbar button.tool.on').click();
    await page.locator('.popover .pop-tool', { hasText: 'Paste 8×6' }).click();
    await page.waitForFunction(() => globalThis.__pixelEditor.ed.selection);
    const s = await E(() => { const { ed } = globalThis.__pixelEditor; const s = ed.selection; return { ...s, tl: ed.activeCel[s.y * ed.w + s.x] >>> 0, n: ed.activeCel[(s.y + 2) * ed.w + s.x + 3] >>> 0 }; });
    assert(s.w === 8 && s.h === 6 && s.x === 12 && s.y === 13, JSON.stringify(s));
    assert(s.tl === BLUE && s.n === RED, 'pixels pasted exactly');
    await E(() => globalThis.__pixelEditor.ed.history.undo && null);
  });

  // ------------------------------------------------------------ Studio Art
  await step('Studio Art: paste brings the pixel art in big and crisp on a new layer', async () => {
    await page.goto(`${base}/studio-art/`);
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await overlay().locator('input[aria-label="Width in pixels"]').fill('800');
    await overlay().locator('input[aria-label="Height in pixels"]').fill('600');
    await overlay().locator('button', { hasText: 'Create' }).click();
    await page.waitForFunction(() => window.saEditor);
    await pasteEvent();
    await page.waitForFunction(() => saEditor.painter.floating);
    const f = await E(() => { const fl = saEditor.painter.floating; const c = fl.canvas || fl.src || null; return { w: c && c.width, h: c && c.height, layers: saEditor.doc.layers.map(l => l.name) }; });
    // 8 × 6 → crispFactor(8, 6, 800, 600) = round(600/4/8) = 19 → 152 × 114
    assert(f.w === 152 && f.h === 114, JSON.stringify(f));
    assert(f.layers.includes('Pasted from Pixel Art'), f.layers.join());
    await page.keyboard.press('Enter');
  });

  await step('Studio Art: Select all + Ctrl+C copies the painting to the lab clipboard', async () => {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.waitForFunction(async () => { const m = await (await import('/shared/labclip.js')).peek(); return m && m.from === 'Studio Art'; });
    const m = await clip();
    assert(m.w === 800 && m.h === 600 && !m.pixel, JSON.stringify(m));
  });

  // ------------------------------------------------------------ Tileset Creator
  await step('Tileset Creator: paste a picture → the "Add tiles" slicer opens with it', async () => {
    // Put the Pixel Art block back on the clipboard first.
    await E(async ([R]) => { const L = await import('/shared/labclip.js'); const d = new Uint32Array(32 * 16).fill(R); return L.copyPicture(L.canvasFromRGBA(new Uint8ClampedArray(d.buffer), 32, 16), { from: 'Pixel Art', name: 'Bricks', pixel: true }); }, [RED]);
    await page.goto(`${base}/tileset-creator/`);
    await page.waitForSelector('.home-head');
    await page.locator('.primary-btn').click();
    await overlay().getByRole('textbox', { name: 'Name' }).fill('Clip test');
    await overlay().getByRole('button', { name: 'Create', exact: true }).click();
    await page.waitForSelector('.editor .map-canvas');
    await page.waitForFunction(() => window.tsEditor && tsEditor.project.tiles.length > 0);
    const before = await E(() => tsEditor.project.tiles.length);
    await pasteEvent();
    if (process.env.DEBUG) { await page.waitForTimeout(1500); await page.screenshot({ path: '/tmp/ts-paste.png' }); }
    await page.locator('.ts-overlay h2, .ts-overlay .sheet-title', { hasText: 'Add tiles: Bricks' }).first().waitFor();
    await overlay().getByRole('button', { name: 'Add tiles', exact: true }).click();
    await page.waitForFunction((b) => tsEditor.project.tiles.length > b, before);
    const added = await E((b) => tsEditor.project.tiles.length - b, before);
    assert(added >= 1, 'tiles added: ' + added);
  });

  await step('Tileset Creator: copying a map area puts its picture on the lab clipboard', async () => {
    await E(() => { const m = tsEditor.project.map; m.layers[0].data[0] = 0; m.layers[0].data[1] = 1; });
    await page.keyboard.press('s');
    await E(() => { tsEditor.state.selection = { x0: 0, y0: 0, x1: 1, y1: 0 }; });
    await page.keyboard.press('Control+c');
    await page.waitForFunction(async () => { const m = await (await import('/shared/labclip.js')).peek(); return m && m.from === 'Tileset Creator'; });
    const m = await clip(), tw = await E(() => tsEditor.project.tileW);
    assert(m.w === tw * 2 && m.pixel, JSON.stringify(m));
  });

  // ------------------------------------------------------------ Storyboard
  await step('Storyboard: paste in a panel adds a sticker; Ctrl+C copies the picked sticker', async () => {
    await page.goto(`${base}/storyboard/`);
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await overlay().locator('.tile', { hasText: 'Cutscene' }).click();
    await page.waitForFunction(() => window.sbEditor && sbEditor.board.panels.length === 6);
    await page.locator('.pcard .pc-main').first().click();
    await page.waitForSelector('.sk-live');
    await pasteEvent();
    await page.waitForFunction(() => sbEditor.board.panels[0].stickers.length === 1);
    const st = await E(() => { const s = sbEditor.board.panels[0].stickers[0]; return { from: s.from, pixel: s.pixel, name: s.name }; });
    assert(st.from === 'tileset' && st.pixel, JSON.stringify(st));
    await page.keyboard.press('Control+c'); // the sticker is picked (Move tool) after adding
    await page.waitForFunction(async () => { const m = await (await import('/shared/labclip.js')).peek(); return m && m.from === 'Storyboard'; });
    const m = await clip();
    assert(m.pixel && m.w > 0, JSON.stringify(m));
  });

  await step('Pixel Art: a picture copied elsewhere pastes back in (shrunk to fit when too big)', async () => {
    await E(async () => { const L = await import('/shared/labclip.js'); const c = document.createElement('canvas'); c.width = 200; c.height = 100; const g = c.getContext('2d'); g.fillStyle = '#3c8'; g.fillRect(0, 0, 200, 100); return L.copyPicture(c, { from: 'Studio Art' }); });
    await page.goto(`${base}/pixel-art/?e2e`);
    await page.locator('button', { hasText: 'New sprite' }).first().click();
    await page.locator('.template', { hasText: '32×32 Sprite' }).click();
    await page.locator('button', { hasText: 'Create sprite' }).click();
    await page.waitForFunction(() => globalThis.__pixelEditor);
    await pasteEvent();
    await page.waitForFunction(() => globalThis.__pixelEditor.ed.selection);
    const s = await E(() => { const s = globalThis.__pixelEditor.ed.selection; return { w: s.w, h: s.h }; });
    assert(s.w === 32 && s.h === 16, JSON.stringify(s));
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
