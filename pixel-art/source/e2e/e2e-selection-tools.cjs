// Pixel Art batch 2 tools, end to end (Playwright + Chromium):  node pixel-art/source/e2e/e2e-selection-tools.cjs
// Runs against the built app in pixel-art/. Dither brush (pattern, size, gaps colour) → Replace colour → Lasso (shaped
// selection, marching ants, drag it away) → Magic wand with Add, Invert, Deselect → Turn & size (rotate, double, undo)
// → Outline. No console errors.  SHOTS=dir saves screenshots; CHROME=/path/to/chrome; ROOT=served folder.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ROOT || path.resolve(__dirname, '../../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
function serve() {
  return new Promise((res) => {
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

// Colours (packed like the app: 0xAABBGGRR).
const rgba = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const G1 = rgba(20, 60, 30), G2 = rgba(40, 110, 50), G3 = rgba(80, 170, 80), G4 = rgba(170, 230, 140);
const R1 = rgba(90, 20, 30), R2 = rgba(170, 40, 50), R3 = rgba(240, 100, 90);
const NEAR = rgba(172, 41, 51); // looks the same as R2
const INK = rgba(20, 20, 30);
const PAL = [G1, G2, G3, G4, R1, R2, R3, INK, NEAR];

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 }, deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
  const E = (fn, arg) => page.evaluate(fn, arg);
  const px = (x, y) => E(([x, y]) => { const { ed } = globalThis.__pixelEditor; return ed.activeCel[y * ed.w + x] >>> 0; }, [x, y]);
  // Screen position of a sprite pixel's centre.
  const at = (x, y) => E(([x, y]) => {
    const { view } = globalThis.__pixelEditor;
    const r = document.querySelector('.view-canvas').getBoundingClientRect();
    return { x: r.left + view.ox + (x + 0.5) * view.scale, y: r.top + view.oy + (y + 0.5) * view.scale };
  }, [x, y]);
  const drag = async (pts) => {
    const p0 = await at(...pts[0]);
    await page.mouse.move(p0.x, p0.y); await page.mouse.down();
    for (const p of pts.slice(1)) { const q = await at(...p); await page.mouse.move(q.x, q.y, { steps: 4 }); }
    await page.mouse.up();
  };
  const tap = (x, y) => drag([[x, y]]);
  const toolBtn = (name) => page.locator('nav.toolbar button.tool', { hasText: name });
  // Tap a toolbar group (a second tap opens its menu when it wasn't the active one), then pick a tool.
  const pickTool = async (group, tool) => {
    await toolBtn(group).click();
    if (!(await page.locator('.popover').count())) await page.locator('nav.toolbar button.tool.on').click();
    await page.locator('.popover .pop-tool', { hasText: tool }).click();
  };
  const toggle = (label) => page.locator('.popover .toggle-row, .panel .toggle-row', { hasText: label }).locator('input.switch');
  const closePanel = () => page.locator('.panel-back').last().click();
  // Close a popover by tapping the canvas well away from the sprite (that tap never draws).
  const closePop = async () => {
    const r = await page.locator('.view-canvas').boundingBox();
    await page.mouse.click(r.x + r.width - 6, r.y + r.height - 6);
  };

  await step('new 32×32 sprite opens in the editor', async () => {
    await page.goto(`${base}/pixel-art/?e2e`);
    await page.locator('button', { hasText: 'New sprite' }).first().click();
    await page.locator('.template', { hasText: '32×32 Sprite' }).click();
    await page.locator('button', { hasText: 'Create sprite' }).click();
    await page.waitForFunction(() => globalThis.__pixelEditor);
    await E((pal) => { const { ed } = globalThis.__pixelEditor; ed.sprite.palette = pal; ed.emit('palette'); ed.setColor(pal[1]); }, PAL);
    await page.waitForTimeout(300);
    assert((await E(() => globalThis.__pixelEditor.ed.w)) === 32);
  });


  const sel = () => E(() => { const s = globalThis.__pixelEditor.ed.selection; return s && { x: s.x, y: s.y, w: s.w, h: s.h, mask: !!s.mask }; });
  const openSelectMenu = async () => {
    if (!(await E(() => ['select', 'lasso', 'wand'].includes(globalThis.__pixelEditor.ed.tool)))) await toolBtn('Select').click();
    await page.locator('nav.toolbar button.tool.on').click();
    await page.locator('.popover').waitFor();
  };

  await step('Dither brush (Draw group): 50% pattern, size, gaps colour', async () => {
    await E((c) => globalThis.__pixelEditor.ed.setColor(c), G2);
    await pickTool('Pencil', 'Dither');
    assert((await E(() => globalThis.__pixelEditor.ed.tool)) === 'dither');
    await toolBtn('Dither').click();
    const pop = page.locator('.popover');
    assert(await pop.locator('.pop-tool', { hasText: '50%' }).evaluate((b) => b.classList.contains('on')), '50% is the default');
    await page.waitForTimeout(250);
    await shot('b2-01-dither-menu');
    await closePop();
    await drag([[2, 2], [10, 2]]);
    // Size 3 centred on row 2: rows 1–3. Checker: (2,2) on, (3,2) off, (3,3) on.
    assert((await px(2, 2)) === G2 && (await px(3, 2)) === 0 && (await px(3, 3)) === G2, 'checker pattern');
    await toolBtn('Dither').click();
    await pop.locator('.pop-tool', { hasText: '25%' }).click();
    await pop.locator('.dither-back .swatch').first().click(); // gaps in the first colour
    await closePop();
    await drag([[2, 8], [10, 8]]);
    // 25%: on every other row, every other pixel, staggered: row 8 has some, row 9 none.
    const rowCount = (y) => E((y) => { const { ed } = globalThis.__pixelEditor; let a = 0; for (let x = 2; x <= 10; x++) if (ed.activeCel[y * ed.w + x] === ed.color) a++; return a; }, y);
    assert((await rowCount(8)) >= 3 && (await rowCount(9)) === 0 && (await rowCount(7)) === 0, '25% pattern');
    assert((await px(3, 8)) === PAL[0], 'gaps filled with the first colour');
    await shot('b2-02-dither');
  });

  await step('Replace colour (Fill group): every pixel of the tapped colour, one undo', async () => {
    await E((c) => globalThis.__pixelEditor.ed.setColor(c), R2);
    await pickTool('Fill', 'Replace');
    await tap(2, 2);
    assert((await px(2, 2)) === R2 && (await px(4, 2)) === R2, 'greens became red');
    await page.locator('button[aria-label="Undo"]').click();
    assert((await px(2, 2)) === G2);
  });

  await step('Lasso: draw round a shape, the ants follow it, drag it away', async () => {
    await E((c) => { const { ed } = globalThis.__pixelEditor; ed.setColor(c); for (let y = 14; y < 24; y++) for (let x = 14; x < 24; x++) ed.activeCel[y * ed.w + x] = c; ed.emit('pixels'); }, R3);
    await openSelectMenu();
    await page.locator('.popover .pop-tool', { hasText: 'Lasso' }).click();
    await closePop();
    await drag([[14, 14], [23, 14], [14, 23]]);
    const s = await sel();
    assert(s && s.mask && s.x === 14 && s.w === 10, 'triangle selection: ' + JSON.stringify(s));
    await shot('b2-03-lasso');
    await drag([[15, 15], [15, 9]]); // up by 6
    assert((await px(22, 14)) === 0, 'the tip of the triangle moved away');
    assert((await px(22, 8)) === R3, '...to here');
    assert((await px(22, 22)) === R3, 'outside the loop stayed');
  });

  await step('Magic wand + Add, then Edit → Invert and Deselect', async () => {
    await openSelectMenu();
    await page.locator('.popover .pop-tool', { hasText: 'Wand' }).click();
    assert(await page.locator('.popover .toggle-row', { hasText: 'Touching only' }).isVisible());
    await closePop();
    await tap(22, 22);
    let s = await sel();
    assert(s && s.mask, 'wand made a shaped selection');
    const w1 = s.w;
    await openSelectMenu();
    await page.locator('.popover .pop-tool', { hasText: 'Add' }).click();
    await closePop();
    await tap(2, 2);
    s = await sel();
    assert(s.x <= 2 && s.w > w1, 'added the green: ' + JSON.stringify(s));
    await openSelectMenu();
    await page.locator('.popover .pop-tool', { hasText: 'New' }).click();
    await page.locator('.popover .pop-tool', { hasText: 'Edit…' }).click();
    await page.locator('.popover .pop-tool', { hasText: 'Invert' }).click();
    s = await sel();
    assert(s && s.x === 0 && s.w === 32, 'inverted covers the rest');
    await openSelectMenu();
    await page.locator('.popover .pop-tool', { hasText: 'Edit…' }).click();
    await page.locator('.popover .pop-tool', { hasText: 'Deselect' }).click();
    assert((await sel()) === null);
  });

  await step('Turn & size: rotate and double a box selection, undo back', async () => {
    await E(() => { const { ed } = globalThis.__pixelEditor; ed.selection = { x: 1, y: 1, w: 10, h: 3 }; ed.emit('selection'); });
    await openSelectMenu();
    await page.locator('.popover .pop-tool', { hasText: 'Turn & size…' }).click();
    await page.waitForTimeout(250);
    await shot('b2-04a-turn-menu');
    await page.locator('.popover .pop-tool', { hasText: 'Right 90°' }).click();
    let s = await sel();
    assert(s.w === 3 && s.h === 10, 'turned: ' + JSON.stringify(s));
    await page.locator('.popover .pop-tool', { hasText: 'Double' }).click();
    s = await sel();
    assert(s.w === 6 && s.h === 20, 'doubled: ' + JSON.stringify(s));
    await shot('b2-04-turned');
    await closePop();
    await page.locator('button[aria-label="Undo"]').click();
    await page.locator('button[aria-label="Undo"]').click();
    assert((await px(2, 2)) === G2, 'back as it was');
  });

  await step('Outline (Select → Edit → Outline…): outside, in the current colour, one undo', async () => {
    await E(() => { const { ed } = globalThis.__pixelEditor; ed.selection = null; ed.emit('selection'); });
    await E((c) => globalThis.__pixelEditor.ed.setColor(c), INK);
    await openSelectMenu();
    await page.locator('.popover .pop-tool', { hasText: 'Edit…' }).click();
    await page.locator('.popover .pop-tool', { hasText: 'Outline…' }).click();
    await page.locator('.popover button', { hasText: 'Add outline' }).click();
    assert((await px(24, 23)) === INK, 'outline next to the red block');
    await shot('b2-05-outline');
    await page.locator('button[aria-label="Undo"]').click();
    assert((await px(24, 23)) === 0);
  });

  await step('no console errors', async () => {
    const real = errors.filter((e) => !/favicon|Failed to load resource/.test(e));
    assert(real.length === 0, real.join('\n'));
  });

  await browser.close();
  srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
