// Studio Art part 2 end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-phase2.cjs
// Selection (rectangle, lasso, painting stays inside, fill stays inside, invert, deselect by tap) →
// transform (drag inside the selection to move, corner to scale, handle to turn, flip, cancel, undo) →
// copy / cut / paste onto a new layer → shapes (line, outline and filled rectangle, ellipse, snap) and
// gradients → symmetry → smudge, charcoal, calligraphy → brush settings → shading brushes → colour adjustments (+ cancel) →
// canvas rotation (two-finger turn, Alt+wheel, straighten) and flip view keep painting in the right place →
// touch-and-hold eyedropper → reference picture (pick a colour, kept after reload) → phone. No console errors.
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
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sa2-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, hasTouch: true });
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
  const scr = async (x, y) => E(async ([x, y]) => { const { toScreen } = await import('./js/model.js'); const s = toScreen(saEditor.view, x, y), b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + s.x, b.top + s.y]; }, [x, y]);
  async function drag(pts, { steps = 8, shift = false } = {}) {
    if (shift) await page.keyboard.down('Shift');
    const [x0, y0] = await scr(...pts[0]);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (const p of pts.slice(1)) { const [x, y] = await scr(...p); await page.mouse.move(x, y, { steps }); }
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
  }
  const px = (x, y, comp = false) => E(([x, y, comp]) => [...(comp ? saEditor.painter.comp : saEditor.painter.canvasOf()).getContext('2d').getImageData(x, y, 1, 1).data], [x, y, comp]);
  const alpha = async (x, y) => (await px(x, y))[3];
  const tool = id => page.locator(`.tool[data-tool="${id}"]`).click();
  const opt = label => page.locator('.art-opts .opt', { hasText: label }).first().click();
  const brush = async name => { if (await E(() => saEditor.tool) !== 'brush') await tool('brush'); await tool('brush'); await sheetEl().locator('.tile', { hasText: name }).click(); };
  const clearLayer = () => E(() => { const P = saEditor.painter; P.canvasOf().getContext('2d').clearRect(0, 0, P.w, P.h); P.rebuild(); });
  const fill = (x, y, w, h, col) => E(([x, y, w, h, col]) => { const P = saEditor.painter, g = P.canvasOf().getContext('2d'); g.fillStyle = col; g.fillRect(x, y, w, h); P.dirtyLayers.add(saEditor.doc.active); P.rebuild(); }, [x, y, w, h, col]);

  await step('open a new 800×600 painting', async () => {
    await page.goto(base + '/studio-art/');
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await sheetEl().locator('input[aria-label="Width in pixels"]').fill('800');
    await sheetEl().locator('input[aria-label="Height in pixels"]').fill('600');
    await sheetEl().locator('.paper-sw[aria-label="Paper #ffffff"]').click();
    await sheetEl().locator('button', { hasText: 'Create' }).click();
    await page.waitForFunction(() => window.saEditor);
    assert(await page.locator('.toolbar .tool').count() === 6, 'six tools');
  });

  await step('rectangle selection: painting and the bucket stay inside', async () => {
    await tool('select');
    await drag([[100, 100], [300, 250]]);
    const box = await E(() => saEditor.painter.sel && saEditor.painter.sel.box);
    assert(box && Math.abs(box.x - 100) <= 1 && Math.abs(box.w - 200) <= 2 && Math.abs(box.h - 150) <= 2, JSON.stringify(box));
    assert(await page.locator('.art-opts .opt', { hasText: 'Transform' }).isVisible(), 'selection actions shown');
    await brush('Marker');
    await E(() => saEditor.setColor('#ff0000'));
    await drag([[50, 175], [350, 175]]);
    assert(await alpha(200, 175) > 0 && await alpha(60, 175) === 0 && await alpha(340, 175) === 0, 'stroke only inside');
    await tool('shape'); await opt('Bucket');
    await E(() => saEditor.setColor('#00ff00'));
    const [x, y] = await scr(150, 120); await page.mouse.click(x, y);
    const inside = await px(150, 120), outside = await px(400, 400);
    assert(inside[1] === 255 && outside[3] === 0, 'bucket only inside: ' + inside + ' / ' + outside);
    await shot('sa2-01-select');
  });

  await step('invert, lasso, and a tap clears the selection', async () => {
    await tool('select'); await opt('Invert');
    const inv = await E(() => saEditor.painter.sel.box);
    assert(inv.w === 800 && inv.h === 600, 'inverted covers the painting');
    await opt('Lasso');
    const [cx, cy] = await scr(450, 300);
    await page.mouse.click(cx, cy); // a tap with the select tool clears
    assert(!(await E(() => saEditor.painter.sel)), 'tap cleared the selection');
    await drag([[500, 100], [700, 120], [650, 300], [520, 260]], { steps: 6 });
    const sel = await E(() => ({ n: saEditor.painter.sel.polys[0].length, box: saEditor.painter.sel.box }));
    assert(sel.n > 10 && sel.box.x >= 495 && sel.box.x + sel.box.w <= 705, JSON.stringify(sel));
    await page.keyboard.press('Control+d');
    assert(!(await E(() => saEditor.painter.sel)), 'Ctrl+D deselects');
  });

  await step('transform: drag inside a selection moves it; corner scales; handle turns; flip; undo', async () => {
    await clearLayer();
    await fill(100, 100, 100, 100, '#0000ff');
    await tool('select'); await opt('Rectangle');
    await drag([[100, 100], [200, 200]]);
    await drag([[150, 150], [450, 350]]); // drag inside: lift and move by (300, 200)
    assert(await E(() => !!saEditor.painter.floating), 'floating while moving');
    await shot('sa2-02-transform');
    await page.locator('.art-opts .opt.done').click();
    assert(await alpha(150, 150) === 0 && (await px(450, 350))[2] === 255, 'moved');
    const sb = await E(() => saEditor.painter.sel.box);
    assert(Math.abs(sb.x - 400) <= 1 && Math.abs(sb.y - 300) <= 1, 'the selection moved with it: ' + JSON.stringify(sb));
    await page.keyboard.press('Control+z');
    assert((await px(150, 150))[2] === 255 && await alpha(450, 350) === 0, 'undo puts it back');
    // Scale from a corner (doubles), then turn 90° with the button and flip.
    await E(() => saEditor.deselect());
    await drag([[100, 100], [200, 200]]);
    await opt('Transform');
    await drag([[200, 200], [250, 250]]); // corner (100,100)-(200,200) centre 150: distance 70.7 → 141.4 = 2×
    const t = await E(() => saEditor.painter.floating.t);
    assert(Math.abs(t.sx - 2) < 0.05 && Math.abs(t.sy - 2) < 0.05, 'scaled 2×: ' + JSON.stringify(t));
    await opt('90°');
    await opt('⇋ Flip');
    const t2 = await E(() => saEditor.painter.floating.t);
    assert(Math.abs(t2.rot - Math.PI / 2) < 1e-6 && t2.sx < 0, 'turned and flipped');
    await opt('Cancel');
    assert((await px(150, 150))[2] === 255 && await alpha(60, 60) === 0, 'cancel restores');
    // Turn with the handle.
    await opt('Transform');
    const [hx, hy] = await E(async () => { const { toScreen, transformCorners } = await import('./js/model.js'); const f = saEditor.painter.floating, c = transformCorners(f.box, f.t), v = saEditor.view; const mx = (c[0].x + c[1].x) / 2, my = (c[0].y + c[1].y) / 2 - 34 / v.zoom; const s = toScreen(v, mx, my), b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + s.x, b.top + s.y]; });
    const [rx, ry] = await scr(300, 150);
    await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(rx, ry, { steps: 8 }); await page.mouse.up();
    const t3 = await E(() => saEditor.painter.floating.t);
    assert(Math.abs(t3.rot - Math.PI / 2) < 0.15, 'turned about 90° with the handle: ' + t3.rot);
    await page.keyboard.press('Enter');
    assert(!(await E(() => saEditor.painter.floating)), 'Enter finishes');
    await page.keyboard.press('Control+z');
    await E(() => saEditor.deselect());
  });

  await step('copy, cut and paste: pasted on a new layer, ready to move', async () => {
    await tool('select');
    await drag([[100, 100], [200, 200]]);
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    const st = await E(() => ({ n: saEditor.doc.layers.length, name: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name, floating: !!saEditor.painter.floating }));
    assert(st.n === 2 && st.name === 'Pasted' && st.floating, JSON.stringify(st));
    await drag([[150, 150], [550, 150]]);
    await opt('Done');
    assert((await px(550, 150))[2] === 255, 'pasted copy moved on the new layer');
    // Cut from the bottom layer.
    await E(() => { saEditor.painter.setSelection(null); const d = saEditor.doc; d.active = d.layers[0].id; saEditor.painter.rebuild(); });
    await drag([[100, 100], [200, 200]]);
    await opt('Cut');
    assert(await alpha(150, 150) === 0, 'cut removed it');
    await page.keyboard.press('Control+z');
    assert((await px(150, 150))[2] === 255, 'undo the cut');
    await page.keyboard.press('Escape');
    assert(!(await E(() => saEditor.painter.sel)), 'Esc deselects');
  });

  await step('shapes: line, outline and filled rectangle, ellipse, snap; gradient', async () => {
    await clearLayer();
    await tool('shape'); await opt('Line');
    await E(() => saEditor.setColor('#000000'));
    await drag([[50, 500], [250, 520]], { shift: true }); // snaps to flat
    assert(await alpha(150, 500) > 200 && await alpha(150, 520) === 0, 'snapped straight line');
    await opt('Rectangle');
    await drag([[300, 400], [450, 550]]);
    assert(await alpha(300, 475) > 200 && await alpha(375, 475) === 0, 'outline rectangle: edge but not inside');
    await opt('Outline'); // switch to filled
    await opt('Ellipse');
    await drag([[500, 400], [700, 550]]);
    assert(await alpha(600, 475) > 200 && await alpha(505, 405) === 0, 'filled ellipse: middle filled, corner empty');
    await opt('Gradient');
    await E(() => saEditor.setColor('#ff0000'));
    await E(() => { const P = saEditor.painter; P.setSelection([[{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 100 }, { x: 0, y: 100 }]]); });
    await drag([[0, 50], [800, 50]]);
    const a1 = await alpha(50, 50), a2 = await alpha(750, 50), below = await alpha(400, 300);
    assert(a1 > 200 && a2 < 40 && below === 0, `gradient red → see-through, inside the selection: ${a1} ${a2} ${below}`);
    await E(() => saEditor.deselect());
    await shot('sa2-03-shapes');
  });

  await step('symmetry mirrors brush strokes left–right', async () => {
    await clearLayer();
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Guides and checks' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Left–right' }).click();
    await closeSheets();
    await brush('Ink pen');
    await drag([[100, 300], [200, 300]]);
    assert(await alpha(150, 300) > 200 && await alpha(650, 300) > 200, 'mirrored stroke at 800 − x');
    assert(await page.locator('.art-hud .zoom-pill', { hasText: 'Left–right' }).isVisible(), 'symmetry shown on the canvas');
    await page.locator('.art-hud .zoom-pill', { hasText: 'Left–right' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Off' }).click();
    await closeSheets();
  });

  await step('smudge drags paint; charcoal is speckled; calligraphy is thick one way and thin the other', async () => {
    await clearLayer();
    await fill(100, 100, 100, 100, '#0000ff');
    await brush('Smudge');
    await drag([[150, 150], [300, 150]], { steps: 15 });
    const a = await alpha(240, 150);
    assert(a > 30, 'blue smudged out past the square: ' + a);
    await clearLayer();
    await brush('Charcoal');
    await E(() => saEditor.setColor('#000000'));
    await drag([[100, 300], [500, 300]], { steps: 20 });
    const row = await E(() => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(150, 300, 300, 1).data; const a = []; for (let i = 3; i < d.length; i += 4) a.push(d[i]); return a; });
    const mean = row.reduce((s, v) => s + v, 0) / row.length, sd = Math.sqrt(row.reduce((s, v) => s + (v - mean) ** 2, 0) / row.length);
    assert(mean > 20 && sd > 5, `textured (uneven) charcoal: mean ${mean.toFixed(1)}, spread ${sd.toFixed(1)}`);
    await clearLayer();
    await brush('Calligraphy');
    await drag([[100, 450], [300, 450]]);  // horizontal stroke
    await drag([[500, 350], [700, 550]]);  // along the nib (45°): thin
    const thick = await E(() => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(200, 400, 1, 100).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return n; });
    const thin = await E(() => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(560, 400, 120, 1).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return n; });
    assert(thick > 8 && thin < thick * 2.2, `thick ${thick}, along the nib ${thin}`);
  });

  await step('brush settings change the brush and are remembered; reset', async () => {
    await brush('Marker');
    await tool('brush');
    await sheetEl().locator('button', { hasText: 'Marker settings' }).click();
    await sheetEl().locator('input[aria-label="Spacing"]').fill('2.5');
    assert((await E(() => JSON.parse(localStorage.getItem('kdl:studio-art:bo:marker')).spacing)) === 2.5, 'saved');
    await closeSheets();
    await clearLayer();
    await drag([[100, 100], [700, 100]], { steps: 30 });
    const row = await E(() => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(150, 100, 500, 1).data; let gaps = 0, prev = 1; for (let i = 3; i < d.length; i += 4) { const on = d[i] > 0 ? 1 : 0; if (!on && prev) gaps++; prev = on; } return gaps; });
    assert(row >= 3, 'dotted line with wide spacing: ' + row + ' gaps');
    await tool('brush');
    await sheetEl().locator('button', { hasText: 'Marker settings' }).click();
    await sheetEl().locator('button', { hasText: 'Reset this brush' }).click();
    assert(await E(() => localStorage.getItem('kdl:studio-art:bo:marker')) === null, 'reset');
  });

  await step('shading brushes: Lighten and Darken change what\'s painted, leave empty areas, have a Hue shift setting, undo', async () => {
    await clearLayer();
    await fill(100, 100, 300, 200, '#3a7bd5');
    const before = await px(250, 200);
    await brush('Lighten');
    await drag([[150, 200], [550, 200]], { steps: 20 });
    const lit = await px(250, 200);
    const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    assert(lum(lit) > lum(before) + 10, `lighter: ${before} → ${lit}`);
    assert(lit[2] > lit[0], 'still blue: ' + lit);
    assert(await alpha(500, 200) === 0, 'empty canvas stays empty');
    assert(JSON.stringify(await px(250, 120)) === JSON.stringify(before), 'outside the brush untouched');
    await shot('sa2-shade-light');
    await page.keyboard.press('Control+z');
    assert(JSON.stringify(await px(250, 200)) === JSON.stringify(before), 'undo');
    await brush('Darken');
    await drag([[150, 200], [350, 200]], { steps: 12 });
    const dark = await px(250, 200);
    assert(lum(dark) < lum(before) - 10, `darker: ${before} → ${dark}`);
    await drag([[150, 200], [350, 200]], { steps: 12 });
    assert(lum(await px(250, 200)) < lum(dark) - 4, 'a second stroke goes darker still');
    await tool('brush');
    await sheetEl().locator('button', { hasText: 'Darken settings' }).click();
    assert(await sheetEl().locator('input[aria-label="Hue shift"]').isVisible(), 'Hue shift setting');
    await closeSheets();
    await brush('Marker');
    await tool('brush');
    await sheetEl().locator('button', { hasText: 'Marker settings' }).click();
    assert(await sheetEl().locator('input[aria-label="Hue shift"]').count() === 0, 'not on other brushes');
    await closeSheets();
  });

  await step('adjust colours: preview, cancel restores, apply is undoable', async () => {
    await clearLayer();
    await fill(0, 0, 400, 300, '#ff0000');
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Adjust colours and filters' }).click();
    await sheetEl().locator('.menu-item', { hasText: /^🎚️Adjust colours/ }).first().click();
    await sheetEl().locator('input[aria-label="Colour (hue)"]').fill('120');
    await page.waitForFunction(() => saEditor.painter.canvasOf().getContext('2d').getImageData(10, 10, 1, 1).data[1] > 200);
    await sheetEl().locator('button', { hasText: 'Cancel' }).click();
    assert((await px(10, 10)).slice(0, 3).join() === '255,0,0', 'cancel restores red');
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Adjust colours and filters' }).click();
    await sheetEl().locator('.menu-item', { hasText: /^🎚️Adjust colours/ }).first().click();
    await sheetEl().locator('input[aria-label="Brightness"]').fill('-50');
    await sheetEl().locator('button', { hasText: 'Apply' }).click();
    const d = await px(10, 10);
    assert(d[0] < 160 && d[0] > 100 && d[3] === 255, 'darker red ' + d);
    await page.keyboard.press('Control+z');
    assert((await px(10, 10))[0] === 255, 'undo');
  });

  await step('turned and flipped view: painting still lands under the pointer', async () => {
    await clearLayer();
    await E(async () => { const { rotateAt, flipAt } = await import('./js/model.js'); });
    // Alt + wheel turns the view.
    const [cx, cy] = await scr(400, 300);
    await page.mouse.move(cx, cy); await page.keyboard.down('Alt'); await page.mouse.wheel(0, 300); await page.keyboard.up('Alt');
    const rot = await E(() => saEditor.view.rot);
    assert(Math.abs(rot) > 0.5, 'turned: ' + rot);
    assert(await page.locator('.art-hud .zoom-pill', { hasText: '⟳' }).isVisible(), 'rotation shown');
    await page.keyboard.press('h'); // flip the view
    assert(await E(() => saEditor.view.flip), 'flipped');
    await brush('Ink pen');
    await drag([[600, 150], [650, 150]]);
    assert(await alpha(625, 150) > 200 && await alpha(175, 150) === 0, 'the stroke is where the pointer was, not mirrored');
    await page.locator('.art-hud .zoom-pill', { hasText: '⟳' }).click();
    await page.locator('.art-hud .zoom-pill', { hasText: 'Flipped' }).click();
    const vv = await E(() => saEditor.view);
    assert(vv.rot === 0 && !vv.flip, 'straightened and unflipped');
  });

  await step('two-finger turn rotates the view (touch)', async () => {
    const cdp = await ctx.newCDPSession(page);
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p[0], y: p[1], id })) });
    const [cx, cy] = await scr(400, 300);
    const n0 = await E(() => saEditor.history.done.length);
    await T('touchStart', [[cx - 80, cy], [cx + 80, cy]]);
    for (let k = 1; k <= 8; k++) { const a = k * 0.08; await T('touchMove', [[cx - 80 * Math.cos(a), cy - 80 * Math.sin(a)], [cx + 80 * Math.cos(a), cy + 80 * Math.sin(a)]]); }
    await T('touchEnd', []);
    const r = await E(() => saEditor.view.rot);
    assert(Math.abs(r - 0.64) < 0.1, 'turned with the fingers: ' + r);
    assert(await E(() => saEditor.history.done.length) === n0, 'turning painted nothing');
    await page.locator('.art-hud .zoom-pill', { hasText: '⟳' }).click();
  });

  await step('touch and hold picks a colour', async () => {
    await fill(300, 300, 50, 50, '#123456');
    await E(() => saEditor.setColor('#ffffff'));
    const cdp = await ctx.newCDPSession(page);
    const [x, y] = await scr(325, 325);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
    await page.waitForTimeout(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert(await E(() => saEditor.color) === '#123456', 'picked');
    assert((await px(325, 325)).slice(0, 3).join() === '18,52,86', 'and painted nothing');
  });

  await step('reference picture: shown, pick a colour from it, kept after reload', async () => {
    const b64 = await E(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 100; const g = c.getContext('2d'); g.fillStyle = '#ff8800'; g.fillRect(0, 0, 200, 100); return c.toDataURL().split(',')[1]; });
    const f = path.join(OUT, 'ref.png'); fs.writeFileSync(f, Buffer.from(b64, 'base64'));
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Add a picture' }).click();
    const chooser = page.waitForEvent('filechooser');
    await sheetEl().locator('.menu-item', { hasText: 'Reference picture' }).click();
    await (await chooser).setFiles(f);
    await page.locator('.ref-panel canvas').waitFor();
    await page.waitForTimeout(100);
    await page.locator('.ref-panel canvas').click();
    assert(await E(() => saEditor.color) === '#ff8800', 'picked from the reference');
    await shot('sa2-04-reference');
    await saved();
    await page.reload();
    await page.waitForSelector('.home-head');
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.saEditor);
    await page.locator('.ref-panel canvas').waitFor();
    await page.locator('.ref-panel button[aria-label="Close the reference picture"]').click();
    assert(await page.locator('.ref-panel').count() === 0 && !(await E(() => saEditor.doc.ref)), 'closed and forgotten');
  });

  await step('phone: options bar fits; select and shape tools work by touch', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    pp.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    pp.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    await pp.goto(base + '/studio-art/');
    await pp.waitForSelector('.home-head');
    await pp.locator('.home-tiles .tile', { hasText: 'New' }).tap();
    await pp.locator('.ts-overlay .tile', { hasText: 'Small' }).tap();
    await pp.waitForFunction(() => window.saEditor);
    await pp.locator('.tool[data-tool="select"]').tap();
    const cdp = await phone.newCDPSession(pp);
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p[0], y: p[1], id })) });
    const box = await pp.locator('.art-view').boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await T('touchStart', [[cx - 60, cy - 60]]); for (let k = 1; k <= 6; k++) await T('touchMove', [[cx - 60 + k * 20, cy - 60 + k * 20]]); await T('touchEnd', []);
    assert(await pp.evaluate(() => !!saEditor.painter.sel), 'touch selection');
    const ob = await pp.locator('.art-opts').boundingBox();
    assert(ob && ob.width <= 390, 'options bar on screen (scrolls sideways inside itself)');
    const over = await pp.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(over <= 0, 'no sideways page scroll');
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'sa2-phone-select.png') });
    await pp.waitForTimeout(600); // a real finger can't tap again within milliseconds of lifting; Chrome drops such taps
    await pp.locator('.tool[data-tool="shape"]').tap();
    await pp.locator('.art-opts .opt', { hasText: 'Ellipse' }).tap();
    await T('touchStart', [[cx - 50, cy + 80]]); for (let k = 1; k <= 6; k++) await T('touchMove', [[cx - 50 + k * 15, cy + 80 + k * 8]]); await T('touchEnd', []);
    assert(await pp.evaluate(() => saEditor.history.done.length) === 1, 'touch ellipse drawn (inside the selection)');
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close(); srv.close();
  fs.rmSync(OUT, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
