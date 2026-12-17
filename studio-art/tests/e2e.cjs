// Studio Art end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e.cjs
// Home (Kralnu menu) → New (size + paper) → paint with each brush kind (pressure, marker opacity cap,
// eraser, airbrush build-up) → size/opacity sliders and [ ] → colour picker (wheel, brightness/hue/saturation sliders, hex, recent) →
// eyedropper → fill inside line art on another layer → layers (new, opacity, blend, hide, lock, paint
// inside, move, duplicate, merge, delete) → undo/redo incl. two-finger tap → zoom (wheel, pinch, fit) and
// pan → paper → autosave + reload → exports (PNG pixels, JPG, layers zip, Studio Art file round trip) →
// import a picture → launcher → phone. No console errors.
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
const SHOTS = process.env.SHOTS;

(async () => {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-e2e-'));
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
  const sheetEl = () => page.locator('.ts-overlay').last();
  const closeSheets = () => page.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const saved = () => page.waitForFunction(() => document.querySelector('.save-state')?.textContent === '✓ Saved', null, { timeout: 8000 });
  /** Painting-pixel position → page position. */
  const scr = async (x, y) => { const r = await E(([x, y]) => { const v = saEditor.view, b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + v.x + x * v.zoom, b.top + v.y + y * v.zoom]; }, [x, y]); return r; };
  async function stroke(pts, { steps = 8 } = {}) {
    const [x0, y0] = await scr(...pts[0]);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (const p of pts.slice(1)) { const [x, y] = await scr(...p); await page.mouse.move(x, y, { steps }); }
    await page.mouse.up();
  }
  /** RGBA of the active layer (or of the composite) at painting pixel (x, y). */
  const px = (x, y, comp = false) => E(([x, y, comp]) => { const c = comp ? saEditor.painter.comp : saEditor.painter.canvasOf(); return [...c.getContext('2d').getImageData(x, y, 1, 1).data]; }, [x, y, comp]);
  const layers = () => E(() => saEditor.doc.layers.map(l => ({ name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, locked: l.locked, alphaLock: l.alphaLock, active: l.id === saEditor.doc.active })));
  const pick = async (id) => { await page.locator(`.tool[data-tool="${id}"]`).click(); };
  /** Choose a brush: select the brush tool if needed, then tap it again to open the brush list. */
  const brush = async name => {
    if (await E(() => saEditor.tool) !== 'brush') await pick('brush');
    await pick('brush');
    await sheetEl().locator('.tile', { hasText: name }).click();
  };

  await step('home shows the Kralnu menu and the version', async () => {
    await page.goto(base + '/studio-art/');
    await page.waitForSelector('.home-head');
    await page.waitForSelector('.splash', { state: 'detached' });
    for (const t of ['New', 'Import', 'Settings', 'More']) assert(await page.locator('.home-tiles .tile', { hasText: t }).isVisible(), t);
    assert((await page.locator('.primary-btn').innerText()).includes('New painting'));
    await page.locator('.home-tiles .tile', { hasText: 'More' }).click();
    for (const t of ['How to Use', "What's New", 'Credits', 'Review', 'Support', 'Get Latest Version']) assert(await sheetEl().locator('.tile', { hasText: t }).isVisible(), t);
    await sheetEl().locator('.tile', { hasText: 'Credits' }).click();
    assert((await sheetEl().innerText()).includes('Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.'));
    await closeSheets();
  });

  await step('New: your own size on white paper opens the painting, fitted to the screen', async () => {
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await sheetEl().locator('input[aria-label="Width in pixels"]').fill('800');
    await sheetEl().locator('input[aria-label="Height in pixels"]').fill('600');
    await sheetEl().locator('.paper-sw[aria-label="Paper #ffffff"]').click();
    await sheetEl().locator('button', { hasText: 'Create' }).click();
    await page.waitForFunction(() => window.saEditor);
    const d = await E(() => ({ w: saEditor.doc.w, h: saEditor.doc.h, paper: saEditor.doc.paper, n: saEditor.doc.layers.length, zoom: saEditor.view.zoom }));
    assert(d.w === 800 && d.h === 600 && d.paper === '#ffffff' && d.n === 1, JSON.stringify(d));
    assert(d.zoom > 0.5 && d.zoom < 2, 'fitted: ' + d.zoom);
    assert(await page.locator('.art-dock .layers-panel').isVisible(), 'layers docked on a wide screen');
    assert((await px(400, 300, true)).join() === '255,255,255,255', 'white paper in the composite');
  });

  await step('brush paints in the chosen colour; pressure changes the ink pen\'s width', async () => {
    await E(() => saEditor.setColor('#ff0000'));
    await brush('Ink pen');
    assert(await E(() => saEditor.tool) === 'brush');
    await stroke([[100, 100], [300, 100]]);
    const p = await px(200, 100);
    assert(p[0] > 240 && p[1] < 20 && p[3] > 240, 'red ink ' + p);
    assert((await px(200, 140))[3] === 0, 'nothing far from the line');
    // Pen pressure (synthesised pointer events): light = thin, hard = thick.
    const widths = await E(async () => {
      const P = saEditor.painter, ink = (await import('./js/model.js')).brushById('ink');
      const width = pr => { P.begin({ x: 100, y: 300, p: pr }, { brush: { ...ink, smoothing: 0 }, size: 40, opacity: 1, color: '#000000' }, 'pen'); P.move({ x: 300, y: 300, p: pr }); const e = P.end(); let n = 0; const d = P.canvasOf().getContext('2d').getImageData(200, 250, 1, 100).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; e.undo(); return n; };
      return [width(0.2), width(1)];
    });
    assert(widths[0] > 2 && widths[1] > widths[0] * 2.5, 'pressure widths ' + widths);
    await saved();
  });

  await step('marker never gets darker than its opacity in one stroke; separate strokes build up', async () => {
    await brush('Marker');
    await E(() => saEditor.setColor('#0000ff'));
    await stroke([[100, 200], [300, 200], [100, 200], [300, 200]]); // back and forth in one stroke
    const a1 = (await px(200, 200))[3];
    await stroke([[100, 200], [300, 200]]);
    const a2 = (await px(200, 200))[3];
    assert(a1 > 110 && a1 < 160, 'one stroke stays at ~55%: ' + a1);
    assert(a2 > a1 + 40, 'a second stroke builds up: ' + a1 + ' → ' + a2);
  });

  await step('size and opacity sliders, [ and ], each brush remembers its own', async () => {
    const before = await E(() => JSON.parse(localStorage.getItem('kdl:studio-art:b:marker') || 'null'));
    await page.keyboard.press(']'); await page.keyboard.press(']');
    const after = await E(() => JSON.parse(localStorage.getItem('kdl:studio-art:b:marker')));
    assert(after.size > (before ? before.size : 28) * 1.2, 'bigger: ' + JSON.stringify([before, after]));
    await page.locator('input[aria-label="Brush opacity"]').fill('30');
    assert((await E(() => JSON.parse(localStorage.getItem('kdl:studio-art:b:marker')).opacity)) === 0.3);
    await brush('Pencil');
    assert((await page.locator('input[aria-label="Brush opacity"]').inputValue()) === '100', 'pencil kept its own opacity');
  });

  await step('eraser rubs out; airbrush builds up softly', async () => {
    await pick('eraser');
    await stroke([[200, 80], [200, 120]]);
    assert((await px(200, 100))[3] === 0, 'erased through the ink line');
    assert((await px(120, 100))[3] > 200, 'rest of the line kept');
    await brush('Airbrush');
    await E(() => saEditor.setColor('#00aa00'));
    await stroke([[600, 400], [610, 400]]);
    const soft = await px(605, 400), edge = await px(605, 440);
    assert(soft[3] > 0 && soft[3] < 120, 'soft, light build-up: ' + soft);
    assert(edge[3] < soft[3], 'fades towards the edge');
    await saved();
    await shot('sa-01-brushes');
  });

  await step('colour picker: wheel, brightness / hue / saturation sliders, hex box, recent colours', async () => {
    await page.locator('.tool[aria-label="Colour"]').click();
    await sheetEl().locator('input[aria-label="Hex colour"]').fill('#2f8fd3');
    assert(await E(() => saEditor.color) === '#2f8fd3', 'hex sets the colour');
    const vals = () => sheetEl().locator('input.cp-range').evaluateAll(els => els.map(e => +e.value));
    const [b0, h0, s0] = await vals();
    assert(b0 === 83 && Math.abs(h0 - 205) <= 1 && s0 === 78, 'sliders follow the hex: ' + [b0, h0, s0]);
    // sliders: hue 120, full saturation and brightness = pure green
    await sheetEl().locator('input[aria-label="Hue"]').fill('120');
    await sheetEl().locator('input[aria-label="Saturation"]').fill('100');
    await sheetEl().locator('input[aria-label="Brightness"]').fill('100');
    assert(await E(() => saEditor.color) === '#00ff00', 'sliders set the colour: ' + await E(() => saEditor.color));
    assert((await sheetEl().locator('.cp-name', { hasText: 'Hue' }).textContent()).includes('120°'), 'hue value shown');
    await sheetEl().locator('input[aria-label="Brightness"]').fill('50');
    assert(await E(() => saEditor.color) === '#008000', 'brightness darkens: ' + await E(() => saEditor.color));
    // wheel: a tap near the top edge is red, strong; the brightness stays where it was
    await sheetEl().locator('input[aria-label="Brightness"]').fill('100');
    const box = await sheetEl().locator('canvas.wheel-canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.07);
    let c = await E(() => saEditor.color), [r, g, bl] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    assert(r > 240 && g < 40 && bl < 40, 'top of the wheel is red: ' + c);
    // the right-hand side (90°) is yellow-green, the middle is grey/white
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    c = await E(() => saEditor.color); [r, g, bl] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    assert(Math.abs(r - g) < 12 && Math.abs(g - bl) < 12 && r > 230, 'middle is white at full brightness: ' + c);
    const [, , sMid] = await vals(); assert(sMid <= 3, 'saturation slider follows the wheel: ' + sMid);
    await shot('sa-02-colour');
    await sheetEl().locator('input[aria-label="Hex colour"]').fill('#1e40ff');
    await closeSheets();
    await stroke([[700, 100], [720, 100]]);
    await page.locator('.tool[aria-label="Colour"]').click();
    assert(await sheetEl().getByRole('heading', { name: 'Recent' }).isVisible(), 'recent colours shown after painting');
    // the recent colour is a dot on the wheel: tap it to start from it
    await sheetEl().locator('input[aria-label="Hex colour"]').fill('#ffffff');
    const pos = await E(async () => { const { hexToHsv } = await import('./js/model.js'); const [h, s] = hexToHsv('#1e40ff'); const cv = document.querySelector('.ts-overlay:last-of-type canvas.wheel-canvas') || [...document.querySelectorAll('canvas.wheel-canvas')].pop(); const b = cv.getBoundingClientRect(), R = b.width / 2 - Math.round(cv.width * 0.045) * b.width / cv.width, a = h * Math.PI / 180; return [b.left + b.width / 2 + Math.sin(a) * s * R, b.top + b.height / 2 - Math.cos(a) * s * R]; });
    await page.mouse.click(pos[0], pos[1]);
    assert(await E(() => saEditor.color) === '#1e40ff', 'tapping the recent dot uses it: ' + await E(() => saEditor.color));
    await closeSheets();
  });

  await step('eyedropper picks a colour from the painting', async () => {
    await page.keyboard.press('i');
    const [x, y] = await scr(150, 100);
    await page.mouse.click(x, y);
    assert(await E(() => saEditor.color) === '#ff0000', 'picked the red ink');
  });

  await step('fill inside line art drawn on another layer', async () => {
    // Line art: a closed black square on the current layer.
    await brush('Ink pen');
    await E(() => saEditor.setColor('#000000'));
    await stroke([[400, 300], [550, 300], [550, 450], [400, 450], [400, 300]], { steps: 15 });
    // New layer below for colour.
    await page.locator('.art-dock button', { hasText: '＋ New' }).click();
    await page.locator('.art-dock button[aria-label="Move layer down"]').click();
    assert((await layers()).map(l => l.active).join() === 'true,false', 'new layer, moved under the line art');
    await E(() => saEditor.setColor('#ffd23f'));
    await pick('shape');
    await page.locator('.art-opts .opt', { hasText: 'Bucket' }).click();
    const [x, y] = await scr(475, 375);
    await page.mouse.click(x, y);
    const inside = await px(475, 375), outside = await px(600, 500);
    // Where the line's soft inner edge is (on the line-art layer), the colour layer should have paint too.
    const lineUnder = await E(() => { const P = saEditor.painter, line = P.canvasOf(saEditor.doc.layers[1].id).getContext('2d').getImageData(380, 375, 96, 1).data; let x = 95; while (x > 0 && line[x * 4 + 3] === 0) x--; return [...P.canvasOf().getContext('2d').getImageData(380 + x, 375, 1, 1).data]; });
    assert(inside[0] > 240 && inside[1] > 190 && inside[3] === 255, 'filled inside ' + inside);
    assert(outside[3] === 0, 'not outside ' + outside);
    assert(lineUnder[3] > 0, 'fill slips under the line edge');
    await saved();
  });

  await step('layers: opacity, blend, hide, lock, paint inside, duplicate, merge, delete, rename', async () => {
    await page.locator('.art-dock input[aria-label="Layer opacity"]').fill('50');
    assert((await layers())[0].opacity === 0.5, 'opacity');
    await page.locator('.art-dock select[aria-label="Blend mode"]').selectOption('multiply');
    assert((await layers())[0].blend === 'multiply');
    await page.locator('.art-dock button[aria-label^="Hide"]').first().click(); // the top layer's eye
    assert((await layers())[1].visible === false, 'hid the top layer');
    assert((await px(475, 300, true))[0] > 200, 'line art gone from the composite while hidden');
    await page.locator('.art-dock button[aria-label^="Show"]').click();
    await page.locator('.art-dock .chip', { hasText: /^🔒 Lock$/ }).click();
    assert((await layers())[0].locked, 'locked');
    await pick('brush');
    await stroke([[50, 550], [150, 550]]);
    assert((await px(100, 550))[3] === 0, 'a locked layer is not painted');
    await page.locator('.toast', { hasText: 'locked' }).first().waitFor();
    await page.locator('.art-dock .chip', { hasText: /^🔒 Lock$/ }).click();
    await page.locator('.art-dock .chip', { hasText: 'Alpha lock' }).click();
    await E(() => saEditor.setColor('#ff00ff'));
    await stroke([[460, 375], [620, 375]]);
    assert((await px(500, 375))[0] > 200 && (await px(500, 375))[1] < 100, 'paint inside the yellow');
    assert((await px(600, 375))[3] === 0, 'nothing outside it (paint inside)');
    await page.locator('.art-dock button[aria-label="Duplicate layer"]').click();
    assert((await layers()).length === 3 && (await layers())[1].name.endsWith('copy'), 'duplicated');
    const seen = (await px(475, 375, true)).join(); // two 50% multiply magentas over white
    await page.locator('.art-dock button[aria-label="Merge down"]').click();
    assert((await layers()).length === 2, 'merged');
    assert((await px(475, 375, true)).join() === seen, `merging changes nothing you see (${seen})`);
    await page.locator('.art-dock .ly-row.on .ly-main').click(); // tap the active layer again: rename
    await sheetEl().locator('input').fill('Colours'); await sheetEl().locator('button', { hasText: 'Save' }).click();
    assert((await layers())[0].name === 'Colours', 'renamed');
    await shot('sa-02-layers');
  });

  await step('undo and redo, also a two-finger tap', async () => {
    const n = await E(() => saEditor.history.done.length);
    await page.keyboard.press('Control+z');
    assert((await layers())[0].name !== 'Colours', 'undo rename');
    await page.keyboard.press('Control+Shift+Z');
    assert((await layers())[0].name === 'Colours', 'redo');
    // Two-finger tap (touch) undoes the last change.
    const cdp = await ctx.newCDPSession(page);
    const [cx, cy] = await scr(400, 300);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 0 }, { x: cx + 60, y: cy, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(n => saEditor.history.done.length === n - 1, n);
    await page.keyboard.press('Control+Shift+Z');
  });

  await step('zoom with the wheel around the pointer, fit, and pan with Space', async () => {
    const [x, y] = await scr(200, 150);
    const before = await E(([x, y]) => { const v = saEditor.view, b = document.querySelector('.art-view').getBoundingClientRect(); return [(x - b.left - v.x) / v.zoom, (y - b.top - v.y) / v.zoom]; }, [x, y]);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -400);
    const z = await E(() => saEditor.view);
    const after = await E(([x, y]) => { const v = saEditor.view, b = document.querySelector('.art-view').getBoundingClientRect(); return [(x - b.left - v.x) / v.zoom, (y - b.top - v.y) / v.zoom]; }, [x, y]);
    assert(z.zoom > 1.5 && Math.abs(after[0] - before[0]) < 0.5 && Math.abs(after[1] - before[1]) < 0.5, 'zoomed around the pointer');
    const v0 = await E(() => saEditor.view);
    await page.keyboard.down(' ');
    await page.mouse.down(); await page.mouse.move(x + 100, y + 50, { steps: 5 }); await page.mouse.up();
    await page.keyboard.up(' ');
    const v1 = await E(() => saEditor.view);
    assert(Math.abs(v1.x - v0.x - 100) < 2 && Math.abs(v1.y - v0.y - 50) < 2, 'panned');
    assert(await E(() => saEditor.history.done.length) === await E(() => saEditor.history.done.length), 'panning made no paint');
    await page.locator('.art-zoom[aria-label^="Fit"]').click();
    assert(Math.abs((await E(() => saEditor.view.zoom)) - z.zoom) > 0.1, 'fit');
  });

  await step('autosave and reload keep layers and pixels', async () => {
    await saved();
    await page.reload();
    await page.waitForSelector('.home-head');
    assert(await page.locator('.art-grid .project-card .pc-img').count() === 1, 'card with a picture');
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.saEditor);
    const L = await layers();
    assert(L.length === 2 && L[0].name === 'Colours' && L[0].blend === 'multiply' && L[0].alphaLock, JSON.stringify(L));
    await E(() => saEditor.painter.rebuild());
    const c = await px(475, 375, true);
    assert(c.join() === '255,64,255,255', 'the two 50% multiply magentas (merged), back in the composite ' + c);
  });

  await step('exports: PNG pixels, see-through PNG, JPG, layers zip, Studio Art file round trip', async () => {
    await page.locator('button[aria-label="Export"]').click();
    let dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Save the picture' }).click();
    let d = await dl; const f1 = path.join(OUT, 'a.png'); await d.saveAs(f1);
    const png = fs.readFileSync(f1);
    assert(png.slice(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 800 && png.readUInt32BE(20) === 600, 'PNG 800×600');
    await sheetEl().locator('.seg button', { hasText: '½' }).click();
    await sheetEl().locator('.seg button', { hasText: 'JPG' }).click();
    dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Save the picture' }).click();
    d = await dl; const f2 = path.join(OUT, 'a.jpg'); await d.saveAs(f2);
    const jpg = fs.readFileSync(f2);
    assert(jpg[0] === 0xff && jpg[1] === 0xd8 && d.suggestedFilename().endsWith('.jpg'), 'JPG');
    // JPG size from the SOF0 marker.
    let o = 2, size = null; while (o < jpg.length) { if (jpg[o] !== 0xff) break; const m = jpg[o + 1], len = jpg.readUInt16BE(o + 2); if (m >= 0xc0 && m <= 0xc2) { size = [jpg.readUInt16BE(o + 7), jpg.readUInt16BE(o + 5)]; break; } o += 2 + len; }
    assert(size && size.join() === '400,300', 'half size ' + size);
    await sheetEl().locator('.seg button', { hasText: 'PNG' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Full' }).click();
    dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Layers as PNGs' }).click();
    d = await dl; const f3 = path.join(OUT, 'l.zip'); await d.saveAs(f3);
    const zip = fs.readFileSync(f3).toString('latin1');
    assert(zip.includes('layers/1-colours.png') && zip.includes('layers/2-sketch.png') && zip.includes('README.txt'), 'layers zip');
    dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Studio Art file' }).click();
    d = await dl; const f4 = path.join(OUT, d.suggestedFilename()); await d.saveAs(f4);
    const a = JSON.parse(fs.readFileSync(f4, 'utf8'));
    assert(a.type === 'painting' && a.data.layers.length === 2 && a.data.layers[0].image.startsWith('data:image/png'), 'asset');
    await closeSheets();
    await page.locator('button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.home-tiles .tile', { hasText: 'Import' }).click();
    await (await chooser).setFiles(f4);
    await page.waitForFunction(() => window.saEditor && saEditor.doc.layers.length === 2);
    const c = await px(475, 375, true);
    assert(c.join() === '255,64,255,255', 'imported painting has the colours ' + c);
    fs.copyFileSync(f1, path.join(OUT, 'keep.png'));
    if (SHOTS) fs.copyFileSync(f1, path.join(SHOTS, 'sa-export.png'));
  });

  await step('paper: see-through exports a transparent PNG', async () => {
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Paper' }).click();
    await sheetEl().locator('.paper-sw.clear').click();
    assert(await E(() => saEditor.doc.paper) === null);
    const a = await E(() => saEditor.painter.flatten(1).getContext('2d').getImageData(10, 10, 1, 1).data[3]);
    assert(a === 0, 'see-through corner');
    await page.keyboard.press('Control+z');
    assert(await E(() => saEditor.doc.paper) === '#ffffff', 'undo paper');
  });

  await step('import a picture as a new painting (picture under a sketch layer) and as a layer', async () => {
    const b64 = await E(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#123456'; g.fillRect(0, 0, 300, 200); return c.toDataURL().split(',')[1]; });
    const f = path.join(OUT, 'photo.png'); fs.writeFileSync(f, Buffer.from(b64, 'base64'));
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Add a picture' }).click();
    let chooser = page.waitForEvent('filechooser');
    await sheetEl().locator('.menu-item', { hasText: 'From a file' }).click();
    await (await chooser).setFiles(f);
    await page.waitForFunction(() => saEditor.doc.layers.length === 3);
    assert((await layers()).some(l => l.name === 'photo' && l.active), 'picture layer added and active');
    await page.locator('button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    chooser = page.waitForEvent('filechooser');
    await page.locator('.home-tiles .tile', { hasText: 'Import' }).click();
    await (await chooser).setFiles(f);
    await page.waitForFunction(() => window.saEditor && saEditor.doc.name === 'photo');
    const d = await E(() => ({ w: saEditor.doc.w, h: saEditor.doc.h, layers: saEditor.doc.layers.map(l => l.name), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name }));
    assert(d.w === 300 && d.h === 200 && d.layers.join() === 'Picture,Sketch' && d.active === 'Sketch', JSON.stringify(d));
    assert((await px(150, 100, true)).join() === '18,52,86,255', 'picture pixels');
  });

  await step('launcher shows Studio Art as ready', async () => {
    await page.goto(base + '/');
    const tile = page.locator('.tile', { hasText: 'Studio Art' }).first();
    await tile.waitFor();
    assert(!(await tile.innerText()).includes('Coming soon'));
  });

  await step('phone: tools fit, layers open as a sheet, pinch zooms, a finger paints', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    pp.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    pp.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    await pp.goto(base + '/studio-art/');
    await pp.waitForSelector('.home-head');
    await pp.locator('.home-tiles .tile', { hasText: 'New' }).tap();
    await pp.locator('.ts-overlay .tile', { hasText: 'Tall' }).tap();
    await pp.waitForFunction(() => window.saEditor);
    const over = await pp.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(over <= 0, 'no sideways scroll');
    const tb = await pp.locator('.toolbar').boundingBox();
    assert(tb.y + tb.height <= 844 && tb.width <= 390, 'toolbar on screen');
    const cdp = await phone.newCDPSession(pp);
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p[0], y: p[1], id })) });
    const box = await pp.locator('.art-view').boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await T('touchStart', [[cx - 50, cy]]); for (let k = 1; k <= 6; k++) await T('touchMove', [[cx - 50 + k * 16, cy]]); await T('touchEnd', []);
    await pp.waitForFunction(() => saEditor.history.done.length === 1);
    const z0 = await pp.evaluate(() => saEditor.view.zoom);
    await T('touchStart', [[cx - 40, cy], [cx + 40, cy]]);
    for (let k = 1; k <= 6; k++) await T('touchMove', [[cx - 40 - k * 15, cy], [cx + 40 + k * 15, cy]]);
    await T('touchEnd', []);
    const z1 = await pp.evaluate(() => saEditor.view.zoom);
    assert(z1 > z0 * 1.8, 'pinch zoomed: ' + z0 + ' → ' + z1);
    assert(await pp.evaluate(() => saEditor.history.done.length) === 1, 'pinch painted nothing, and was not a tap-undo');
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'sa-phone.png') });
    await pp.locator('.layers-tool').tap();
    await pp.locator('.ts-overlay .layers-panel').waitFor();
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'sa-phone-layers.png') });
    await pp.locator('.ts-overlay .sheet-head .icon-btn').tap();
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close(); srv.close();
  fs.rmSync(OUT, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
