// Pixel Art: Merge down and Merge visible (Playwright + Chromium):  node pixel-art/source/e2e/e2e-merge-layers.cjs
// Two frames, layers at different opacities, a hidden layer: merging keeps the picture exactly the same, works in
// every frame, refuses hidden or bottom layers, leaves hidden layers alone, and Undo splits the layers again.
// Runs against the built app in pixel-art/. CHROME=/path/to/chrome; ROOT=served folder.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ROOT || path.resolve(__dirname, '../../..');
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
  const page = await (await browser.newContext({ viewport: { width: 420, height: 860 } })).newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const E = (fn, arg) => page.evaluate(fn, arg);
  // Every frame's composite, as plain arrays (to compare before and after).
  // (straight-alpha "over", the same rule the app draws with; hidden layers left out)
  const comps = () => E(() => {
    const { ed } = globalThis.__pixelEditor, sp = ed.sprite;
    const over = (dst, src, op) => {
      const sa = ((src >>> 24) * op) / 255; if (sa <= 0) return dst;
      const da = dst >>> 24, R = (c) => c & 255, G = (c) => (c >>> 8) & 255, B = (c) => (c >>> 16) & 255;
      const pack = (r, g, b, a) => ((a & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
      if (sa >= 255 || da === 0) return sa >= 255 ? (src | 0xff000000) >>> 0 : pack(R(src), G(src), B(src), Math.round(sa));
      const s = sa / 255, d = (da / 255) * (1 - s), oa = s + d, m = (a, b) => Math.round((a * s + b * d) / oa);
      return pack(m(R(src), R(dst)), m(G(src), G(dst)), m(B(src), B(dst)), Math.round(oa * 255));
    };
    return sp.frames.map((f) => {
      const out = new Array(sp.width * sp.height).fill(0);
      for (const l of sp.layers) { if (!l.visible) continue; const cel = sp.cels.get(`${l.id}:${f.id}`); if (!cel) continue; for (let i = 0; i < cel.length; i++) if (cel[i] >>> 24) out[i] = over(out[i], cel[i], l.opacity); }
      return out;
    });
  });
  const layers = () => E(() => globalThis.__pixelEditor.ed.sprite.layers.map((l) => ({ name: l.name, op: l.opacity, vis: l.visible })));
  const openLayers = async () => { await page.locator('button.tl-layer').click(); await page.locator('.layer-list').waitFor(); };

  await step('a sprite with 3 layers (one half see-through, one hidden) over 2 frames', async () => {
    await page.goto(`${base}/pixel-art/?e2e`);
    await page.locator('button', { hasText: 'New sprite' }).first().click();
    await page.locator('.template', { hasText: '32×32 Sprite' }).click();
    await page.locator('button', { hasText: 'Create sprite' }).click();
    await page.waitForFunction(() => globalThis.__pixelEditor);
    await E(() => {
      const { ed } = globalThis.__pixelEditor, sp = ed.sprite;
      ed.addFrame(true);
      ed.addLayer(); ed.addLayer();
      const [a, b, c] = sp.layers;
      const put = (l, f, x0, col) => { const k = `${l.id}:${f.id}`; let cel = sp.cels.get(k); if (!cel) { cel = new Uint32Array(sp.width * sp.height); sp.cels.set(k, cel); } for (let y = 4; y < 20; y++) for (let x = x0; x < x0 + 12; x++) cel[y * sp.width + x] = col; };
      sp.frames.forEach((f, i) => { put(a, f, 2 + i, 0xff2040e0); put(b, f, 8, 0xc030d040); put(c, f, 14, 0xffe0e020); });
      b.opacity = 128; c.visible = false;
      ed.setLayer(b.id); ed.revision++; ed.emit('doc');
    });
    const ls = await layers();
    assert(ls.length === 3 && (await E(() => globalThis.__pixelEditor.ed.sprite.frames.length)) >= 1, JSON.stringify(ls));
  });

  await step('Merge down keeps the picture exactly the same, in every frame', async () => {
    const before = await comps();
    await openLayers();
    await page.locator('.merge-row button', { hasText: 'Merge down' }).click();
    const ls = await layers();
    assert(ls.length === 2 && ls[0].op === 255 && ls[0].name === 'Layer 1', JSON.stringify(ls));
    const after = await comps();
    assert(JSON.stringify(after) === JSON.stringify(before), 'composite changed');
    assert((await E(() => globalThis.__pixelEditor.ed.layerId)) === (await E(() => globalThis.__pixelEditor.ed.sprite.layers[0].id)), 'the merged layer is selected');
  });

  await step('the bottom layer: Merge down is greyed out', async () => {
    assert(await page.locator('.merge-row button', { hasText: 'Merge down' }).isDisabled(), 'should be disabled');
  });

  await step('Undo splits them again (opacity back to 50%)', async () => {
    await E(() => globalThis.__pixelEditor.ed.history && null);
    await page.keyboard.press('Control+z');
    const ls = await layers();
    assert(ls.length === 3 && ls[1].op === 128, JSON.stringify(ls));
  });

  await step('a hidden layer is not merged down into', async () => {
    await E(() => { const { ed } = globalThis.__pixelEditor; ed.setLayer(ed.sprite.layers[2].id); });
    await page.locator('.merge-row button', { hasText: 'Merge down' }).click();
    assert((await layers()).length === 3, 'nothing merged');
  });

  await step('Merge visible joins the showing layers and leaves the hidden one alone', async () => {
    const before = await comps();
    await page.locator('.merge-row button', { hasText: 'Merge visible' }).click();
    await page.locator('button', { hasText: /^Merge$/ }).click();
    const ls = await layers();
    assert(ls.length === 2 && ls[0].op === 255 && !ls[1].vis, JSON.stringify(ls));
    assert(JSON.stringify(await comps()) === JSON.stringify(before), 'composite changed');
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
