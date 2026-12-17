// Studio Art: Merge down and Merge visible (Playwright + Chromium):  node studio-art/tests/e2e-merge.cjs
// Layers at 60% and 50% opacity plus a hidden layer: merging keeps the picture the same, the lower layer's
// opacity no longer fades the upper one, hidden layers stay, locked layers are refused, Undo splits them again.
// CHROME=/path/to/chrome; ROOT=served folder (default: the repo).
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ROOT || path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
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

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 860 } })).newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const overlay = () => page.locator('.ts-overlay').last();
  const layers = () => E(() => saEditor.doc.layers.map((l) => ({ name: l.name, op: l.opacity, vis: l.visible })));
  // The picture without paper, as pixels; compared with a small tolerance (canvas rounding).
  const pic = () => E(() => Array.from(saEditor.painter.flatten(1, { paper: false }).getContext('2d').getImageData(0, 0, saEditor.doc.w, saEditor.doc.h).data));
  const same = (a, b) => { let worst = 0; for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i])); return worst; };
  const dock = () => page.locator('.art-dock .layers-panel');

  await step('a painting with 4 layers: 60% bottom, 50% middle, a top layer and a hidden one', async () => {
    await page.goto(`${base}/studio-art/`);
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await overlay().locator('input[aria-label="Width in pixels"]').fill('200');
    await overlay().locator('input[aria-label="Height in pixels"]').fill('150');
    await overlay().locator('button', { hasText: 'Create' }).click();
    await page.waitForFunction(() => window.saEditor);
    for (let i = 0; i < 3; i++) await dock().locator('button', { hasText: '＋ New' }).click();
    await E(() => {
      const d = saEditor.doc, P = saEditor.painter;
      const paint = (l, col, x) => { const g = P.canvasOf(l.id).getContext('2d'); g.fillStyle = col; g.fillRect(x, 20, 90, 90); };
      paint(d.layers[0], '#2050e0', 10); paint(d.layers[1], '#e03020', 60); paint(d.layers[2], '#20c060', 100); paint(d.layers[3], '#f0e020', 40);
      d.layers[0].opacity = 0.6; d.layers[1].opacity = 0.5; d.layers[3].visible = false;
      P.dirtyLayers.add(d.layers[0].id); P.rebuild();
    });
    const ls = await layers();
    assert(ls.length === 4, JSON.stringify(ls));
    if (process.env.DEBUG) console.log(JSON.stringify(ls));
  });

  await step('Merge down (middle into bottom) keeps the picture and the 60% no longer fades the top part', async () => {
    const before = await pic();
    await page.locator('.art-dock .ly-row', { hasText: 'Layer 2' }).locator('.ly-main').click();
    await dock().locator('.ly-merge button', { hasText: 'Merge down' }).click();
    const ls = await layers();
    assert(ls.length === 3 && ls[0].op === 1, JSON.stringify(ls));
    const diff = same(before, await pic());
    assert(diff <= 2, 'picture changed by ' + diff);
  });

  await step('Undo splits them again', async () => {
    await page.keyboard.press('Control+z');
    const ls = await layers();
    assert(ls.length === 4 && ls[0].op === 0.6 && ls[1].op === 0.5, JSON.stringify(ls));
  });

  await step('a locked layer is refused', async () => {
    await E(() => { saEditor.doc.layers[2].locked = true; });
    await page.locator('.art-dock .ly-row', { hasText: 'Sketch' }).locator('.ly-main').click();
    await dock().locator('.ly-merge button', { hasText: 'Merge visible' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.ts-overlay').count()) === 0 || !(await overlay().isVisible()), 'no question asked');
    assert((await layers()).length === 4, 'nothing merged');
    await E(() => { saEditor.doc.layers[2].locked = false; });
  });

  await step('Merge visible joins the 3 showing layers, keeps the picture, leaves the hidden one', async () => {
    const before = await pic();
    await dock().locator('.ly-merge button', { hasText: 'Merge visible' }).click();
    if (process.env.DEBUG) { await page.waitForTimeout(500); await page.screenshot({ path: '/tmp/sa-merge.png' }); }
    await overlay().locator('button', { hasText: /^Merge$/ }).click();
    const ls = await layers();
    assert(ls.length === 2 && ls[0].op === 1 && !ls[1].vis, JSON.stringify(ls));
    const diff = same(before, await pic());
    assert(diff <= 2, 'picture changed by ' + diff);
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
