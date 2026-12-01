// Studio Art part 3 end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-phase3.cjs
// A Pixel Art sprite and a Tileset Creator level come in as crisp layers (their databases untouched) →
// layered PSD (read back by Pillow when Python is there) → Send to Pixel Art (preview, size and colours) →
// Pixel Art asks and opens it as a sprite → .aseprite file → Storyboard picks a painting as a background →
// timelapse (records while painting, replay, scrub, video, delete) → thumbnail sheet (boxes keep paint inside,
// undo, paint one big) → guides and checks (thirds, greyscale, squint) → deleting a painting deletes its
// timelapse → phone layout of the new sheets. No console errors.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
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
const hasPython = (() => { try { execFileSync('python3', ['-c', 'import PIL'], { stdio: 'ignore' }); return true; } catch (e) { return false; } })();

(async () => {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sa3-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, hasTouch: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  const watch = (pg, tag = '') => { pg.on('console', m => { if (m.type() === 'error') errors.push(tag + m.text()); }); pg.on('pageerror', e => errors.push(tag + 'pageerror: ' + e.message)); };
  watch(page);
  const E = (fn, arg) => page.evaluate(fn, arg);
  const sheetEl = () => page.locator('.ts-overlay').last();
  const closeSheets = () => page.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
  const shot = async (name, pg = page) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const menu = async (...items) => { await closeSheets(); await page.locator('.proj-btn').click(); for (const it of items) await sheetEl().locator('.menu-item', { hasText: it }).first().click(); };
  const scr = async (x, y) => E(async ([x, y]) => { const { toScreen } = await import('./js/model.js'); const s = toScreen(saEditor.view, x, y), b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + s.x, b.top + s.y]; }, [x, y]);
  async function drag(pts, steps = 8) {
    const [x0, y0] = await scr(...pts[0]);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (const p of pts.slice(1)) { const [x, y] = await scr(...p); await page.mouse.move(x, y, { steps }); }
    await page.mouse.up();
  }
  const px = (x, y, comp = false) => E(([x, y, comp]) => [...(comp ? saEditor.painter.comp : saEditor.painter.canvasOf()).getContext('2d').getImageData(x, y, 1, 1).data], [x, y, comp]);
  const layers = () => E(() => saEditor.doc.layers.map(l => ({ name: l.name, opacity: l.opacity, active: l.id === saEditor.doc.active })));
  const saved = () => page.waitForFunction(() => document.querySelector('.save-state')?.textContent === '✓ Saved', null, { timeout: 8000 });
  const useBrush = async () => { await closeSheets(); if (await E(() => saEditor.tool) !== 'brush') await page.locator('.tool[data-tool="brush"]').click(); await closeSheets(); };
  const download = async (fn) => { const d = page.waitForEvent('download'); await fn(); const dl = await d; const f = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(f); return f; };

  await step('seed: a Pixel Art sprite and a Tileset Creator level (saved by their own code / layout)', async () => {
    await page.goto(base + '/tileset-creator/');
    await page.waitForSelector('.home-head, .ts-top');
    await E(async () => {
      const M = await import('./js/model.js'), S = await import('./js/storage.js');
      const p = M.createProject({ name: 'Forest', tileW: 8, tileH: 8, mapW: 8, mapH: 4 });
      const tile = rgb => { const px = new Uint8ClampedArray(8 * 8 * 4); for (let i = 0; i < 64; i++) px.set([...rgb, 255], i * 4); return { px, collision: 'none' }; };
      p.tiles = [tile([255, 0, 0]), tile([0, 0, 255])];
      const l = p.map.layers[0]; for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) l.data[y * 8 + x] = x < 4 ? 0 : 1;
      await S.saveProject(p, '');
    });
    await page.goto(base + '/studio-art/');
    await page.waitForSelector('.home-head');
    await E(() => new Promise((resolve, reject) => {
      const req = indexedDB.open('kralnu-pixel-labs', 3);
      req.onupgradeneeded = () => { const d = req.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('refs', { keyPath: 'projectId' }); const s = d.createObjectStore('snapshots', { keyPath: 'id' }); s.createIndex('projectId', 'projectId'); d.createObjectStore('publishQueue', { keyPath: 'id' }); };
      req.onsuccess = () => {
        const d = req.result, green = 0xff00ff00 >>> 0;
        const half = () => { const a = new Uint32Array(256); for (let i = 0; i < 256; i++) a[i] = (i % 16) < 8 ? green : 0; return a; };
        const sprite = { name: 'Hero', width: 16, height: 16, layers: [{ id: 1, name: 'L', visible: true, opacity: 255 }], frames: [{ id: 2, duration: 100 }], cels: new Map([['1:2', half()]]), palette: [], paletteName: 'x', grid: null, nextId: 3 };
        const t = d.transaction('projects', 'readwrite');
        t.objectStore('projects').put({ id: 'spr1', name: 'Hero', width: 16, height: 16, frames: 1, updatedAt: Date.now(), createdAt: Date.now(), thumb: '', sprite });
        t.oncomplete = () => { d.close(); resolve(); }; t.onerror = () => reject(t.error);
      };
      req.onerror = () => reject(req.error);
    }));
  });

  await step('open a new 800×600 painting; the menu has the part 3 entries', async () => {
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await sheetEl().locator('input[aria-label="Width in pixels"]').fill('800');
    await sheetEl().locator('input[aria-label="Height in pixels"]').fill('600');
    await sheetEl().locator('.paper-sw[aria-label="Paper #ffffff"]').click();
    await sheetEl().locator('button', { hasText: 'Create' }).click();
    await page.waitForFunction(() => window.saEditor);
    await page.locator('.proj-btn').click();
    const items = await sheetEl().locator('.menu-item').allTextContents();
    for (const t of ['Add a picture', 'Guides and checks', 'Thumbnail sheet', 'Timelapse']) assert(items.some(x => x.includes(t)), 'menu has ' + t);
    await closeSheets();
  });

  await step('a Pixel Art sprite comes in on a new layer at a whole-number scale with crisp pixels', async () => {
    await menu('Add a picture', 'From the lab');
    await sheetEl().locator('.sprite-item', { hasText: 'Hero' }).click();
    await page.waitForFunction(() => saEditor.doc.layers.length === 2);
    const ls = await layers();
    assert(ls[1].name === 'Hero' && ls[1].active, JSON.stringify(ls));
    // 16 px sprite, 40% of 600 = 240 → 15×, centred at (280, 180); left half green, right half see-through
    const a = await px(399, 300), b = await px(400, 300), c = await px(280, 180), d = await px(279, 180);
    assert(a[1] === 255 && a[0] === 0 && a[3] === 255, 'last green column is solid green: ' + a);
    assert(b[3] === 0, 'next column is see-through (no blur): ' + b);
    assert(c[3] === 255 && d[3] === 0, 'top-left corner exact');
  });

  await step('a Tileset Creator level fits the painting with crisp tiles; the other tools\' data is untouched', async () => {
    await menu('Add a picture', 'From the lab');
    await sheetEl().locator('.seg button', { hasText: 'Level' }).click();
    await sheetEl().locator('.sprite-item', { hasText: 'Forest' }).click();
    await page.waitForFunction(() => saEditor.doc.layers.length === 3);
    // 64×32 px level → 12× = 768×384 at (16, 108): red | blue split at x = 16 + 384 = 400
    const r = await px(399, 200), b = await px(400, 200), out = await px(10, 200);
    assert(r[0] === 255 && r[2] === 0 && b[2] === 255 && b[0] === 0, `crisp split ${r} | ${b}`);
    assert(out[3] === 0, 'outside the level is see-through');
    assert((await layers())[2].name.startsWith('Forest'), 'named after the map and level');
    const counts = await E(async () => {
      const count = (db, st) => new Promise(res => { const q = indexedDB.open(db); q.onsuccess = () => { const t = q.result.transaction(st).objectStore(st).count(); t.onsuccess = () => { q.result.close(); res(t.result); }; }; });
      return [await count('kralnu-pixel-labs', 'projects'), await count('kralnu-tileset-creator', 'projects')];
    });
    assert(counts.join() === '1,1', 'still one sprite and one map: ' + counts);
    await shot('sa3-01-from-lab');
    // Put the level under the sprite, half see-through, multiply: settings the PSD must keep.
    await E(() => { const d = saEditor.doc, lv = d.layers[2]; lv.opacity = 0.5; lv.blend = 'multiply'; d.layers.splice(2, 1); d.layers.splice(1, 0, lv); saEditor.painter.rebuild(); });
  });

  let psdFile;
  await step('PSD export: every layer with its name, position, opacity and blend mode', async () => {
    await closeSheets();
    await page.locator('.export-btn').click();
    psdFile = await download(() => sheetEl().locator('button', { hasText: 'PSD' }).click());
    const buf = fs.readFileSync(psdFile);
    assert(buf.slice(0, 4).toString() === '8BPS' && psdFile.endsWith('.psd'), 'a PSD file');
    assert(buf.readUInt32BE(14) === 600 && buf.readUInt32BE(18) === 800, 'size in the header');
    if (hasPython) {
      const out = execFileSync('python3', ['-c', `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1])
print(json.dumps({"size": im.size, "mode": im.mode, "layers": [[l[0], list(l[2])] for l in im.layers], "px": im.getpixel((399, 300))}))`, psdFile]).toString();
      const r = JSON.parse(out);
      assert(r.size.join() === '800,600' && r.mode === 'RGBA', JSON.stringify(r));
      const names = r.layers.map(l => l[0]);
      assert(/^Paper\|Sketch\|Forest _ .+\|Hero$/.test(names.join('|')), 'layer order and names (accents become _ in the old name field): ' + names);
      assert(JSON.stringify(r.layers[3][1]) === JSON.stringify([280, 180, 400, 420]), 'sprite layer cropped to its pixels: ' + JSON.stringify(r.layers[3][1]));
      assert(r.px[1] === 255 && r.px[0] === 0, 'composite shows the green sprite: ' + r.px);
    } else console.log('     (Python Pillow not found: checked the header only)');
    // Blend key and opacity of the level layer, straight from the bytes.
    const i = buf.indexOf(Buffer.from('8BIMmul '));
    assert(i > 0 && buf[i + 8] === 128, 'level layer: multiply at 50%');
  });

  await step('Send to Pixel Art: preview follows size and colours; the handoff is waiting', async () => {
    await closeSheets();
    await page.locator('.export-btn').click();
    await sheetEl().locator('button', { hasText: 'Send to Pixel Art' }).click();
    await page.waitForFunction(() => document.querySelector('.px-prev')?.width === 64);
    assert(await E(() => document.querySelector('.px-prev').height) === 48, '64 × 48 for an 800 × 600 painting');
    await sheetEl().locator('.seg button', { hasText: '32' }).first().click();
    await page.waitForFunction(() => document.querySelector('.px-prev')?.width === 32);
    const colours = await E(() => { const c = document.querySelector('.px-prev'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4) if (d[i + 3]) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return s.size; });
    assert(colours <= 16 && colours >= 2, 'at most 16 colours: ' + colours);
    const alphas = await E(() => { const c = document.querySelector('.px-prev'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 3; i < d.length; i += 4) s.add(d[i]); return [...s]; });
    assert(alphas.every(a => a === 0 || a === 255), 'hard edges only: ' + alphas);
    await shot('sa3-02-send-pixel-art');
    const asefile = await download(() => sheetEl().locator('button', { hasText: 'Save .aseprite' }).click());
    const ab = fs.readFileSync(asefile);
    assert(ab.readUInt16LE(4) === 0xa5e0 && ab.readUInt16LE(8) === 32 && ab.readUInt16LE(10) === 24 && ab.readUInt32LE(0) === ab.length, '.aseprite header (32 × 24)');
    await sheetEl().locator('button', { hasText: '🎨 Send to Pixel Art' }).click();
    await page.waitForFunction(() => localStorage.getItem('kdl:handoff:pixel-art'));
    const msg = await E(() => JSON.parse(localStorage.getItem('kdl:handoff:pixel-art')));
    assert(msg && msg.kind === 'kdl-handoff' && msg.format === 'aseprite' && msg.from === 'studio-art' && msg.data.length > 50, 'handoff left in localStorage');
  });

  await step('Pixel Art asks, then opens it as a new sprite (and clears the handoff)', async () => {
    const pa = await ctx.newPage();
    watch(pa, 'pixel-art: ');
    await pa.goto(base + '/pixel-art/');
    await pa.getByText('Open the picture?').waitFor({ timeout: 10000 });
    assert(await pa.getByText(/Studio Art sent ".+" \(32 × 24/).isVisible(), 'says where it came from and the size');
    await shot('sa3-03-pixel-art-asks', pa);
    await pa.getByRole('button', { name: 'Open it' }).click();
    await pa.waitForFunction(() => new Promise(res => { const q = indexedDB.open('kralnu-pixel-labs'); q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { q.result.close(); res(r.result.length === 2); }; }; }), null, { timeout: 8000 });
    const sp = await pa.evaluate(() => new Promise(res => { const q = indexedDB.open('kralnu-pixel-labs'); q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { q.result.close(); const p = r.result.find(x => x.id !== 'spr1'); res({ w: p.width, h: p.height, layers: p.sprite.layers.length, pal: p.sprite.palette.length }); }; }; }));
    assert(sp.w === 32 && sp.h === 24 && sp.layers === 1 && sp.pal >= 2 && sp.pal <= 16, JSON.stringify(sp));
    assert(await pa.evaluate(() => localStorage.getItem('kdl:handoff:pixel-art')) === null, 'handoff cleared');
    await pa.waitForTimeout(500);
    await shot('sa3-04-pixel-art-opened', pa);
    await pa.close();
  });

  await step('Storyboard: Add a picture → 🖌️ Painting gives the painting as a background', async () => {
    await saved();
    const sb = await ctx.newPage();
    watch(sb, 'storyboard: ');
    await sb.goto(base + '/storyboard/');
    await sb.waitForSelector('.home-head');
    await sb.evaluate(async () => { const P = await import('./js/pickers.js'); window.__pick = P.pickPicture({}); });
    await sb.locator('.ts-overlay .seg button', { hasText: 'Painting' }).click();
    await sb.locator('.ts-overlay .sprite-item', { hasText: 'Untitled painting' }).first().click();
    await sb.locator('.ts-overlay .menu-item', { hasText: 'As the background' }).click();
    const r = await sb.evaluate(async () => { const r = await window.__pick; const b = await createImageBitmap(r.img), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d'); g.drawImage(b, 0, 0); return { kind: r.kind, w: r.w, h: r.h, sprite: [...g.getImageData(350, 300, 1, 1).data], paper: [...g.getImageData(5, 5, 1, 1).data] }; });
    assert(r.kind === 'background' && r.w === 800 && r.h === 600, JSON.stringify(r));
    assert(r.sprite[1] > 240 && r.sprite[0] < 15, 'sprite in the picture: ' + r.sprite);
    assert(r.paper.slice(0, 3).every(v => v > 245), 'paper in the picture: ' + r.paper);
    await sb.close();
  });

  await step('timelapse: records while painting, replays, scrubs, saves a video, deletes', async () => {
    const before = await E(() => saEditor.timelapse.count);
    assert(before >= 1, 'a first frame when the painting opened: ' + before);
    await useBrush();
    await drag([[100, 100], [300, 120]]);
    await page.waitForFunction(n => saEditor.timelapse.count > n, before, { timeout: 5000 });
    for (let i = 0; i < 5; i++) { await drag([[100 + i * 40, 500], [140 + i * 40, 560]]); await E(() => saEditor.timelapse.capture()); }
    const n = await E(() => saEditor.timelapse.count);
    assert(n >= before + 6, 'frames: ' + n);
    await menu('Timelapse');
    await sheetEl().locator('.tl-view').waitFor();
    const lbl = await sheetEl().locator('.tl-controls .val').textContent(), total = +lbl.split(' / ')[1];
    assert(lbl.startsWith('1 / ') && total >= n, 'starts at the first frame: ' + lbl);
    const first = await E(() => document.querySelector('.tl-view').toDataURL());
    await sheetEl().locator('input[aria-label="Timelapse position"]').fill(String(total - 1));
    await page.waitForTimeout(150);
    assert(await E(() => document.querySelector('.tl-view').toDataURL()) !== first, 'scrubbing shows another frame');
    await sheetEl().locator('button', { hasText: 'Play' }).click();
    await page.waitForFunction(() => document.querySelector('.tl-controls .btn').textContent.includes('Play'), null, { timeout: 8000 });
    await shot('sa3-05-timelapse');
    const vid = await download(() => sheetEl().locator('button', { hasText: 'Save as a video' }).click());
    assert(/-timelapse\.(webm|mp4)$/.test(vid) && fs.statSync(vid).size > 1000, 'video file ' + vid + ' ' + fs.statSync(vid).size);
    await sheetEl().locator('button', { hasText: 'Delete the timelapse' }).click();
    await sheetEl().locator('button', { hasText: 'Delete' }).last().click();
    await page.waitForFunction(() => saEditor.timelapse.count === 0);
    const stored = await E(async () => (await import('./js/storage.js')).frameKeys(saEditor.doc.id));
    assert(stored.length === 0, 'frames removed from storage');
  });

  await step('thumbnail sheet: boxes keep paint inside, undo removes them, "paint one big" starts a new painting', async () => {
    await E(() => { const P = saEditor.painter; for (const l of saEditor.doc.layers) P.canvasOf(l.id).getContext('2d').clearRect(0, 0, P.w, P.h); saEditor.doc.active = saEditor.doc.layers[0].id; P.rebuild(); });
    await menu('Thumbnail sheet');
    await sheetEl().locator('.seg button', { hasText: '3 × 2' }).click();
    await sheetEl().locator('button', { hasText: 'Make the boxes' }).click();
    const boxes = await E(async () => (await import('./js/formats.js')).thumbFrames(800, 600, 3, 2));
    assert(await E(() => JSON.stringify(saEditor.doc.thumbs)) === '{"cols":3,"rows":2}', 'saved with the painting');
    const b0 = boxes[0];
    await useBrush();
    await drag([[b0.x + 10, b0.y + b0.h / 2], [b0.x + b0.w + 60, b0.y + b0.h / 2]]); // runs out of the box
    assert((await px(b0.x + 20, b0.y + b0.h / 2))[3] > 200, 'paint inside the box');
    assert((await px(b0.x + b0.w + 5, b0.y + b0.h / 2))[3] === 0, 'none in the gap');
    await shot('sa3-06-thumbnails');
    // a big red blob in box 1, then paint it big
    await E(b => { const P = saEditor.painter, g = P.canvasOf().getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(b.x, b.y, b.w / 2, b.h); P.dirtyLayers.add(saEditor.doc.active); P.rebuild(); }, b0);
    const oldId = await E(() => saEditor.doc.id);
    await menu('Thumbnail sheet');
    await sheetEl().locator('button[aria-label="Paint thumbnail 1 big"]').click();
    await page.waitForFunction(id => window.saEditor && saEditor.doc.id !== id, oldId, { timeout: 8000 });
    const ls = await layers();
    assert(ls.length === 2 && ls[0].name === 'Thumbnail 1' && ls[0].opacity === 0.5 && ls[1].name === 'Sketch' && ls[1].active, JSON.stringify(ls));
    assert(await E(() => saEditor.doc.name.includes('idea 1')), 'named after the idea');
    const big = await E(() => [...saEditor.painter.canvasOf(saEditor.doc.layers[0].id).getContext('2d').getImageData(100, 150, 1, 1).data, ...saEditor.painter.canvasOf(saEditor.doc.layers[0].id).getContext('2d').getImageData(700, 150, 1, 1).data]);
    assert(big[0] === 255 && big[3] === 255 && big[7] === 0, 'left half red at full size, right half empty: ' + big);
    await E(id => { window.__sheetId = id; }, oldId);
  });

  await step('thumbnail boxes: undo and Remove the boxes', async () => {
    const id = await E(() => window.__sheetId);
    await E(id => saOpen(id), id);
    await page.waitForFunction(id => window.saEditor && saEditor.doc.id === id, id);
    assert(await E(() => JSON.stringify(saEditor.doc.thumbs)) === '{"cols":3,"rows":2}', 'boxes kept after reopening');
    await menu('Thumbnail sheet');
    await sheetEl().locator('button', { hasText: 'Remove the boxes' }).click();
    assert(await E(() => saEditor.doc.thumbs) === null && await E(() => saEditor.painter.sel) === null, 'boxes and their selection gone');
    await page.locator('button[aria-label="Undo"]').click();
    assert(await E(() => JSON.stringify(saEditor.doc.thumbs)) === '{"cols":3,"rows":2}', 'undo brings them back');
    await page.locator('button[aria-label="Undo"]').click().catch(() => {});
  });

  await step('guides and checks: thirds lines, greyscale and squint change the view only', async () => {
    const flat = () => E(() => saEditor.painter.flatten(1).toDataURL());
    const before = await flat();
    await menu('Guides and checks');
    await sheetEl().locator('.seg button', { hasText: 'Thirds' }).click();
    const row = name => sheetEl().locator('.row', { hasText: name }).locator('input[type=checkbox]');
    await row('Greyscale').check();
    await row('Squint').check();
    assert(await E(() => saEditor.checks.guide) === 'thirds', 'guide set');
    const f = await E(() => document.querySelector('.art-view').style.filter);
    assert(f.includes('grayscale(1)') && f.includes('blur('), 'view filtered: ' + f);
    await closeSheets();
    await shot('sa3-07-checks');
    const pill = page.locator('.art-hud .zoom-pill', { hasText: 'Greyscale' });
    assert(await pill.isVisible(), 'a pill says a check is on');
    // the thirds line is drawn on the view (orange), at a third of the painting
    const onLine = await E(async () => {
      const { toScreen } = await import('./js/model.js'); const s = toScreen(saEditor.view, 800 / 3, 150), c = document.querySelector('.art-view'), dpr = c.width / c.getBoundingClientRect().width;
      const d = c.getContext('2d').getImageData(Math.round(s.x * dpr) - 2, Math.round(s.y * dpr) - 6, 5, 12).data; let best = 0; for (let i = 0; i < d.length; i += 4) best = Math.max(best, d[i] - d[i + 2]); return best;
    });
    assert(onLine > 80, 'orange guide line on screen: ' + onLine);
    assert(await flat() === before, 'guides and checks are not in the picture');
    await pill.click();
    assert(await E(() => document.querySelector('.art-view').style.filter) === '', 'pill turns the checks off');
    await menu('Guides and checks');
    await sheetEl().locator('.seg button', { hasText: 'Off' }).nth(1).click();
    await closeSheets();
  });

  await step('deleting a painting deletes its timelapse too', async () => {
    await E(() => saEditor.timelapse.capture());
    const id = await E(() => saEditor.doc.id);
    assert((await E(async id => (await (await import('./js/storage.js')).frameKeys(id)).length, id)) > 0, 'has frames');
    await menu('Delete this painting');
    await sheetEl().locator('button', { hasText: 'Delete' }).last().click();
    await page.waitForSelector('.home-head');
    assert((await E(async id => (await (await import('./js/storage.js')).frameKeys(id)).length, id)) === 0, 'frames gone');
  });

  await step('phone: Send to Pixel Art, Timelapse and Guides sheets fit the screen', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    watch(pp, 'phone: ');
    await pp.goto(base + '/studio-art/');
    await pp.waitForSelector('.home-head');
    await pp.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await pp.locator('.ts-overlay .tile', { hasText: 'Tall' }).click();
    await pp.waitForFunction(() => window.saEditor);
    const fits = async () => pp.evaluate(() => { const s = document.querySelector('.ts-overlay:last-child .sheet'); return s.scrollWidth <= s.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth; });
    await pp.locator('.export-btn').click();
    await pp.locator('.ts-overlay button', { hasText: 'Send to Pixel Art' }).click();
    await pp.waitForFunction(() => document.querySelector('.px-prev')?.width > 1);
    assert(await fits(), 'Send to Pixel Art fits');
    await shot('sa3-08-phone-send', pp);
    await pp.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
    await pp.evaluate(() => saEditor.timelapse.capture());
    await pp.locator('.proj-btn').click();
    await pp.locator('.ts-overlay .menu-item', { hasText: 'Timelapse' }).click();
    await pp.locator('.tl-view').waitFor();
    assert(await fits(), 'Timelapse fits');
    await pp.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
    await pp.locator('.proj-btn').click();
    await pp.locator('.ts-overlay .menu-item', { hasText: 'Guides and checks' }).click();
    assert(await fits(), 'Guides and checks fits');
    await shot('sa3-09-phone-checks', pp);
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
