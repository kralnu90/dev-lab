// Studio Art v0.19 end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-phase4.cjs
// New painting with a background → selection types (ellipse, polygon, wand, same colour) and combining
// (add / subtract / intersect), feather, grow, moving a wand selection → the grouped brush list and every
// new brush painting → wet edges, glow, grass direction → backgrounds replace and undo → perspective guides
// (stroke and line snapping, moving the points, saved) → QuickLine → filters (blur, posterise, invert,
// pixelate inside a selection) → text → animation (frames, onion skins, holds, playback, background that
// stays) and its exports (GIF checked with Pillow, sprite sheet, frames zip, video) → file round trip →
// phone. No console errors.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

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
const py = code => execFileSync('python3', ['-c', code], { encoding: 'utf8' }).trim();

(async () => {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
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
  async function drag(pts, { steps = 8, hold = 0 } = {}) {
    const [x0, y0] = await scr(...pts[0]);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (const p of pts.slice(1)) { const [x, y] = await scr(...p); await page.mouse.move(x, y, { steps }); }
    if (hold) await page.waitForTimeout(hold);
    await page.mouse.up();
  }
  const click = async (x, y) => { const [a, b] = await scr(x, y); await page.mouse.click(a, b); };
  const px = (x, y, comp = false) => E(([x, y, comp]) => [...(comp ? saEditor.painter.comp : saEditor.painter.canvasOf()).getContext('2d').getImageData(x, y, 1, 1).data], [x, y, comp]);
  const alpha = async (x, y) => (await px(x, y))[3];
  const maskAt = (x, y) => E(([x, y]) => saEditor.painter.sel ? saEditor.painter.sel.mask.getContext('2d').getImageData(x, y, 1, 1).data[3] : -1, [x, y]);
  const tool = id => page.locator(`.tool[data-tool="${id}"]`).click();
  const brush = async name => { if (await E(() => saEditor.tool) !== 'brush') await tool('brush'); await tool('brush'); await sheetEl().locator('.tile', { hasText: name }).click(); };
  const opt = label => page.locator('.art-opts .opt', { hasText: label }).first().click();
  const menu = async (...items) => { await closeSheets(); await page.locator('.proj-btn').click(); for (const it of items) await sheetEl().locator('.menu-item', { hasText: it }).first().click(); };
  const clearLayer = () => E(() => { const P = saEditor.painter; P.canvasOf().getContext('2d').clearRect(0, 0, P.w, P.h); P.dirtyLayers.add(saEditor.doc.active); P.rebuild(); });
  const fill = (x, y, w, h, col) => E(([x, y, w, h, col]) => { const P = saEditor.painter, g = P.canvasOf().getContext('2d'); g.fillStyle = col; g.fillRect(x, y, w, h); P.dirtyLayers.add(saEditor.doc.active); P.rebuild(); }, [x, y, w, h, col]);
  async function download(fn) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), fn()]); const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f); return f; }
  /** Paint a stroke through the engine with a given brush (no UI), returns the changed box. */
  const engineStroke = (id, pts, { size, color = '#222222', opacity = 1 } = {}) => E(async ([id, pts, size, color, opacity]) => {
    const { brushWith } = await import('./js/model.js');
    const P = saEditor.painter, b = brushWith(id, {});
    P.begin({ ...pts[0], p: 1 }, { brush: { ...b, smoothing: 0 }, size: size || b.size, opacity, color }, 'mouse');
    for (const q of pts.slice(1)) P.move({ ...q, p: 1 });
    const en = P.end();
    return en ? true : false;
  }, [id, pts, size, color, opacity]);
  const layerAlphaSum = (x, y, w, h) => E(([x, y, w, h]) => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(x, y, w, h).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; return s; }, [x, y, w, h]);

  await step('new painting with a background chosen on the New screen', async () => {
    await page.goto(base + '/studio-art/');
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await sheetEl().locator('button', { hasText: 'Background: none' }).click();
    await sheetEl().locator('.bg-tile', { hasText: 'Graph paper' }).click();
    assert(await sheetEl().locator('button', { hasText: 'Background: Graph paper' }).isVisible(), 'label shows the choice');
    await sheetEl().locator('input[aria-label="Width in pixels"]').fill('800');
    await sheetEl().locator('input[aria-label="Height in pixels"]').fill('600');
    await sheetEl().locator('.paper-sw[aria-label="Paper #ffffff"]').click();
    await sheetEl().locator('button', { hasText: 'Create' }).click();
    await page.waitForFunction(() => window.saEditor);
    const l = await E(() => { const d = saEditor.doc; return { n: d.layers.length, name: d.layers[0].name, locked: d.layers[0].locked, empty: saEditor.painter.isEmpty(d.layers[0].id), active: d.active === d.layers[1].id }; });
    assert(l.n === 2 && l.name === 'Background – Graph paper' && l.locked && !l.empty && l.active, JSON.stringify(l));
    await shot('sa4-01-graph');
  });

  await step('ellipse and polygon selections; add, subtract and intersect', async () => {
    await tool('select'); await opt('Ellipse');
    await drag([[100, 100], [300, 250]]);
    assert(await maskAt(200, 175) === 255 && await maskAt(104, 104) === 0 && await maskAt(296, 175) === 255, 'ellipse mask');
    await opt('Polygon');
    for (const [x, y] of [[400, 100], [600, 100], [500, 300]]) await click(x, y);
    assert((await E(() => saEditor.selDraft.length)) === 4, 'three corners and the cursor');
    await click(400, 100); // tap the first corner to close
    assert(await maskAt(500, 160) === 255 && await maskAt(200, 175) === 0 && await maskAt(420, 280) === 0, 'polygon replaced the ellipse');
    // add a rectangle
    await opt('Rectangle'); await page.locator('.art-opts .seg button', { hasText: '＋' }).click();
    await drag([[50, 400], [150, 500]]);
    assert(await maskAt(500, 160) === 255 && await maskAt(100, 450) === 255, 'added');
    // subtract a band through both
    await page.locator('.art-opts .seg button', { hasText: '−' }).click();
    await drag([[0, 440], [800, 460]]);
    assert(await maskAt(100, 450) === 0 && await maskAt(100, 420) === 255, 'subtracted');
    // intersect with the left half: the triangle goes
    await page.locator('.art-opts .seg button', { hasText: '∩' }).click();
    await drag([[20, 120], [300, 590]]);
    assert(await maskAt(500, 160) === 0 && await maskAt(100, 420) === 255, 'intersected');
    await page.locator('.art-opts .seg button', { hasText: 'New' }).click();
    await shot('sa4-02-combined');
    await page.keyboard.press('Control+d');
  });

  await step('magic wand, same colour, tolerance, feather, grow; a wand selection moves', async () => {
    await clearLayer();
    await fill(100, 100, 100, 80, '#ff0000'); await fill(500, 300, 60, 60, '#ff0000'); await fill(300, 100, 60, 60, '#f00a0a');
    await opt('Magic wand');
    await click(150, 140);
    let box = await E(() => saEditor.painter.sel.box);
    assert(box.x === 100 && box.y === 100 && box.w === 100 && box.h === 80, 'wand: one red block ' + JSON.stringify(box));
    await opt('Same colour');
    await click(150, 140);
    box = await E(() => saEditor.painter.sel.box);
    assert(box.x === 100 && box.x + box.w === 560 && box.y + box.h === 360, 'same colour: every red block (and the near-red one within tolerance) ' + JSON.stringify(box));
    await E(() => saEditor.setSelMode('wand'));
    // grow
    await click(150, 140);
    await opt('Edges'); await sheetEl().locator('input[aria-label="Pixels"]').fill('10'); await sheetEl().locator('button', { hasText: 'Grow' }).click();
    box = await E(() => saEditor.painter.sel.box);
    assert(Math.abs(box.x - 90) <= 2 && Math.abs(box.w - 120) <= 4, 'grew about 10 px ' + JSON.stringify(box));
    await opt('Edges'); await sheetEl().locator('button', { hasText: 'Feather' }).click();
    const edge = await maskAt(90, 140);
    assert(edge > 20 && edge < 235, 'feathered edge is soft: ' + edge);
    // move the wand selection: pixels and selection go together
    await click(150, 140); // fresh wand selection (feathered one replaced)
    await drag([[150, 140], [250, 240]]);
    await page.locator('.art-opts .opt.done').click();
    assert((await px(250, 240))[0] === 255 && await alpha(110, 110) === 0, 'moved the block');
    box = await E(() => saEditor.painter.sel.box);
    assert(Math.abs(box.x - 200) <= 1 && Math.abs(box.y - 200) <= 1, 'mask moved with it ' + JSON.stringify(box));
    await shot('sa4-03-wand');
    await page.keyboard.press('Control+d');
  });

  await step('brush list: grouped, 30+ brushes, every new brush paints', async () => {
    await tool('brush'); await tool('brush');
    const heads = await sheetEl().locator('.brush-sec h3').allTextContents();
    assert(heads.length === 5 && heads.some(x => x.includes('Nature')), 'groups: ' + heads);
    const n = await sheetEl().locator('.brush-grid .tile').count();
    assert(n >= 30, 'brush tiles: ' + n);
    await shot('sa4-04-brushes');
    await sheetEl().locator('.brush-jump .opt', { hasText: 'Nature' }).click();
    await sheetEl().locator('.tile', { hasText: 'Leaves' }).click();
    assert(await E(() => saEditor.settings.get('brush')) === 'foliage', 'picked Leaves');
    await clearLayer();
    const ids = await E(async () => (await import('./js/model.js')).BRUSHES.map(b => b.id));
    let y = 30;
    for (const id of ids) {
      if (id.includes('eraser') || id === 'smudge' || id === 'blender') continue;
      await engineStroke(id, [{ x: 60, y }, { x: 360, y: y + 6 }, { x: 700, y }], { size: 18 });
      const s = await layerAlphaSum(0, Math.max(0, y - 40), 800, 80);
      assert(s > 1000, id + ' painted ' + s);
      y += 18; if (y > 580) { await clearLayer(); y = 30; }
    }
    await shot('sa4-05-strokes');
  });

  await step('watercolour has darker edges; glow adds light; grass points up; rough eraser rubs out', async () => {
    await clearLayer();
    await engineStroke('watercolour', [{ x: 100, y: 200 }, { x: 700, y: 200 }], { size: 120, color: '#2050c0' });
    const mid = await alpha(400, 200), rim = await E(() => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(400, 130, 1, 70).data; let m = 0; for (let i = 3; i < d.length; i += 4) m = Math.max(m, d[i]); return m; });
    assert(rim > mid + 10, `rim ${rim} darker than middle ${mid}`);
    await clearLayer(); await fill(0, 300, 800, 100, '#202020');
    const before = (await px(400, 350))[0];
    await engineStroke('glow', [{ x: 100, y: 350 }, { x: 700, y: 350 }], { size: 80, color: '#3060ff' });
    const after = await px(400, 350);
    assert(after[2] > 60 && after[0] >= before, 'glow brightened: ' + after);
    await clearLayer();
    await engineStroke('grass', [{ x: 100, y: 450 }, { x: 700, y: 450 }], { size: 60, color: '#2f7d2f' });
    const up = await layerAlphaSum(100, 405, 600, 40), down = await layerAlphaSum(100, 458, 600, 40);
    assert(up > down * 3, `blades go up (${up} above vs ${down} below)`);
    await fill(0, 0, 800, 100, '#000000');
    await engineStroke('texture-eraser', [{ x: 100, y: 50 }, { x: 700, y: 50 }], { size: 60 });
    const a = await alpha(400, 50); assert(a < 255, 'rubbed out: ' + a);
  });

  await step('backgrounds: replace the background layer, undo puts the old one back', async () => {
    await menu('Paper and background');
    await sheetEl().locator('.bg-tile', { hasText: 'Night sky' }).click();
    let l = await E(() => ({ n: saEditor.doc.layers.filter(l => l.name.startsWith('Background')).length, name: saEditor.doc.layers[0].name, c: [...saEditor.painter.canvasOf(saEditor.doc.layers[0].id).getContext('2d').getImageData(400, 10, 1, 1).data] }));
    assert(l.n === 1 && l.name === 'Background – Night sky' && l.c[2] < 60 && l.c[3] === 255, JSON.stringify(l));
    await shot('sa4-06-night');
    await page.keyboard.press('Control+z');
    l = await E(() => ({ name: saEditor.doc.layers[0].name, a: saEditor.painter.canvasOf(saEditor.doc.layers[0].id).getContext('2d').getImageData(400, 10, 1, 1).data[3] }));
    assert(l.name === 'Background – Graph paper', 'undone: ' + JSON.stringify(l));
  });

  await step('perspective: two-point guides, strokes and lines snap to the vanishing points, points move, saved', async () => {
    await clearLayer();
    await menu('Guides and checks');
    await sheetEl().locator('.seg button', { hasText: '2-point' }).click();
    await closeSheets();
    const vp = await E(() => saEditor.doc.persp.vps[1]);
    assert(vp.x > 800, 'right point off the painting: ' + JSON.stringify(vp));
    await brush('Fineliner');
    await E(() => saEditor.setColor('#000000'));
    // a wobbly stroke heading right: should land on the line from (200, 400) to the right point
    await drag([[200, 400], [300, 395], [420, 410], [560, 380], [640, 392]], { steps: 6 });
    const ln = t => ({ x: 200 + (vp.x - 200) * t, y: 400 + (vp.y - 400) * t });
    for (const t of [0.15, 0.25, 0.35]) { const q = ln(t); assert(await alpha(Math.round(q.x), Math.round(q.y)) > 100, 'on the guide at t=' + t); }
    assert(await alpha(420, 410) === 0, 'wobble ignored');
    await shot('sa4-07-persp');
    // a line with the shape tool snaps too
    await clearLayer();
    await tool('shape'); await opt('Line');
    await drag([[200, 200], [600, 230]]);
    const L = Math.hypot(vp.x - 200, vp.y - 200), dx = (vp.x - 200) / L, dy = (vp.y - 200) / L, tt = (600 - 200) * dx + (230 - 200) * dy;
    const near = await E(([x, y]) => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(x - 2, y - 2, 5, 5).data; let m = 0; for (let i = 3; i < d.length; i += 4) m = Math.max(m, d[i]); return m; }, [Math.round(200 + dx * tt / 2), Math.round(200 + dy * tt / 2)]);
    const off = await alpha(400, 215);
    assert(near > 100 && (Math.abs((200 + dy * tt / 2) - 215) < 3 || off === 0), 'line follows the guide ' + near + ' ' + off);
    // move a point
    await E(() => saEditor.setTool('brush'));
    await E(() => saEditor.setPerspEdit(true));
    const vp0 = await E(() => saEditor.doc.persp.vps[0]);
    const [hx, hy] = await scr(vp0.x, vp0.y), [tx, ty] = await scr(vp0.x + 100, vp0.y - 40);
    await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(tx, ty, { steps: 5 }); await page.mouse.up();
    const vp1 = await E(() => saEditor.doc.persp.vps[0]);
    assert(Math.abs(vp1.x - vp0.x - 100) < 3 && Math.abs(vp1.y - vp0.y + 40) < 3, 'dragged ' + JSON.stringify([vp0, vp1]));
    await shot('sa4-08-move-points');
    await page.locator('.art-opts .opt.done').click();
    await E(() => saEditor.fit());
  });

  await step('QuickLine: hold still at the end of a stroke and it snaps straight', async () => {
    await E(() => saEditor.setPersp(null));
    await clearLayer();
    await E(() => saEditor.setTool('brush'));
    await drag([[100, 300], [200, 250], [300, 350], [400, 260], [500, 300]], { steps: 5, hold: 900 });
    assert(await alpha(300, 300) > 100 && await alpha(200, 300) > 100, 'straight between start and end');
    assert(await alpha(200, 250) === 0 && await alpha(300, 350) === 0, 'wiggles gone');
  });

  await step('filters: blur, posterise, invert, pixelate inside a selection; undo', async () => {
    await clearLayer(); await fill(200, 200, 200, 200, '#ff0000');
    await menu('Adjust colours and filters', 'Blur');
    await sheetEl().locator('input[aria-label="Blur amount"]').fill('8');
    await sheetEl().locator('button', { hasText: 'Apply' }).click();
    const a = await alpha(200, 300); assert(a > 40 && a < 220, 'blurred edge ' + a);
    await page.keyboard.press('Control+z');
    assert(await alpha(200, 300) === 255 && await alpha(195, 300) === 0, 'undo restores the hard edge');
    await menu('Adjust colours and filters', 'Invert');
    await sheetEl().locator('button', { hasText: 'Apply' }).click();
    const inv = await px(300, 300); assert(inv[0] === 0 && inv[1] === 255 && inv[2] === 255, 'inverted ' + inv);
    await page.keyboard.press('Control+z');
    // pixelate inside a selection only
    await clearLayer();
    await E(() => { const P = saEditor.painter, g = P.canvasOf().getContext('2d'); for (let x = 0; x < 800; x += 2) { g.fillStyle = x % 4 ? '#000' : '#fff'; g.fillRect(x, 0, 2, 600); } P.rebuild(); });
    await E(() => { saEditor.painter.setSelection([[{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 600 }, { x: 0, y: 600 }]]); });
    await menu('Adjust colours and filters', 'Pixelate');
    await sheetEl().locator('input[aria-label="Pixelate amount"]').fill('8');
    await sheetEl().locator('button', { hasText: 'Apply' }).click();
    const l1 = await px(8, 10), l2 = await px(10, 10), r1 = await px(600, 10), r2 = await px(602, 10);
    assert(l1[0] === l2[0] && l1[0] > 60 && l1[0] < 200, 'left half averaged ' + l1 + ' ' + l2);
    assert(r1[0] !== r2[0], 'right half untouched');
    await E(() => saEditor.deselect());
    await menu('Adjust colours and filters', 'Posterise');
    await sheetEl().locator('button', { hasText: 'Cancel' }).click();
    assert((await px(8, 10))[0] === l1[0], 'cancel leaves it');
  });

  await step('text: lands on a new layer as a floating picture; Done paints it, Cancel removes it', async () => {
    await clearLayer();
    const n0 = await E(() => saEditor.doc.layers.length);
    await menu('Add a picture or text', 'Text');
    await sheetEl().locator('textarea').fill('Hello Kralnu');
    await sheetEl().locator('input[aria-label="Outline width"]').fill('4');
    await sheetEl().locator('button', { hasText: 'Put it on the painting' }).click();
    assert(await E(() => !!saEditor.painter.floating), 'floating');
    await shot('sa4-09-text');
    await page.locator('.art-opts .opt.done').click();
    const t = await E(() => ({ n: saEditor.doc.layers.length, name: saEditor.painter.layer().name, empty: saEditor.painter.isEmpty(saEditor.doc.active) }));
    assert(t.n === n0 + 1 && t.name === 'Text: Hello Kralnu' && !t.empty, JSON.stringify(t));
    await page.keyboard.press('t');
    await sheetEl().locator('textarea').fill('Nope');
    await sheetEl().locator('button', { hasText: 'Put it on the painting' }).click();
    await page.locator('.art-opts .opt', { hasText: 'Cancel' }).click();
    assert(await E(() => saEditor.doc.layers.length) === n0 + 1, 'cancel removed its layer');
  });

  await step('animation: frames, onion skins, holds, background stays, playback', async () => {
    // start clean: background + one frame
    await E(() => { const d = saEditor.doc; d.layers.splice(1, d.layers.length - 1, d.layers.find(l => l.name.startsWith('Text')) || d.layers[1]); });
    await E(() => { const d = saEditor.doc; d.layers[1].name = 'Frame 1'; d.active = d.layers[1].id; saEditor.painter.rebuild(); });
    await clearLayer();
    await menu('Animation');
    assert(await page.locator('.timeline').isVisible(), 'timeline shown');
    // background stays
    await page.locator('.timeline button[aria-label="Animation settings"]').click();
    await sheetEl().locator('.row', { hasText: 'Background stays' }).locator('input').check();
    await sheetEl().locator('.seg button', { hasText: '8' }).first().click();
    await closeSheets();
    for (let i = 0; i < 3; i++) {
      if (i) await page.locator('.timeline button[aria-label="Add a frame after this one"]').click();
      await fill(100 + i * 200, 250, 80, 80, '#d02020');
    }
    let st = await E(() => ({ frames: saEditor.timeline.frames.length, onion: saEditor.painter.onion.length, hide: saEditor.painter.animHide.size }));
    assert(st.frames === 3 && st.hide === 2 && st.onion === 1, 'on the last frame: one onion skin before, two frames hidden ' + JSON.stringify(st));
    await page.locator('.tl-frame').nth(1).click();
    st = await E(() => ({ onion: saEditor.painter.onion.length, cur: saEditor.timeline.frameId === saEditor.doc.active }));
    assert(st.onion === 2 && st.cur, 'middle frame: onion both sides');
    const c = await px(140, 290, true);
    assert(!(c[0] > 200 && c[1] < 40), 'frame 1 is not shown at full strength on frame 2: ' + c);
    assert((await px(340, 290, true))[0] > 200, 'frame 2 shown');
    await shot('sa4-10-onion');
    // hold frame 2 for ×3
    await page.locator('.tl-frame.on').click();
    await sheetEl().locator('.menu-item', { hasText: 'Hold this frame' }).click();
    await sheetEl().locator('.seg button', { hasText: '×3' }).click();
    await closeSheets();
    assert(await E(() => saEditor.doc.anim.holds[saEditor.doc.active]) === 3, 'held');
    assert(await page.locator('.tl-frame.on .tl-hold').textContent() === '×3', 'badge');
    // play / stop
    await page.locator('.tl-play').click();
    await page.waitForTimeout(400);
    assert(await E(() => saEditor.playing), 'playing');
    await page.keyboard.press('Escape');
    assert(!(await E(() => saEditor.playing)), 'stopped');
    await saved();
  });

  let gifFile;
  await step('animation exports: GIF (frames, timings, background on every frame), sprite sheet, frames zip', async () => {
    await page.locator('.export-btn').click();
    await sheetEl().locator('button', { hasText: 'Animation: GIF' }).click();
    await sheetEl().locator('.seg button', { hasText: '½' }).click();
    gifFile = await download(() => sheetEl().locator('button', { hasText: 'Animated GIF' }).click());
    const info = JSON.parse(py(`
import json
from PIL import Image
im = Image.open(${JSON.stringify(gifFile)})
out = {'n': im.n_frames, 'size': im.size, 'loop': im.info.get('loop'), 'd': [], 'red': [], 'bg': []}
for i in range(im.n_frames):
    im.seek(i); out['d'].append(im.info.get('duration')); f = im.convert('RGB')
    out['red'].append([f.getpixel((70, 145))[0] > 150 and f.getpixel((70, 145))[1] < 90, f.getpixel((170, 145))[0] > 150 and f.getpixel((170, 145))[1] < 90, f.getpixel((270, 145))[0] > 150 and f.getpixel((270, 145))[1] < 90])
    out['bg'].append(sum(1 for p in f.getdata() if p != (255, 255, 255)))
print(json.dumps(out))`));
    assert(info.n === 3 && info.size[0] === 400 && info.size[1] === 300, 'gif ' + JSON.stringify(info));
    assert(info.d[0] === 130 && info.d[1] === 370 && info.d[2] === 130, '8 fps with frame 2 held ×3 (125, 375, 125 ms in whole hundredths, total kept): ' + info.d);
    assert(info.red[0].join() === 'true,false,false' && info.red[1].join() === 'false,true,false' && info.red[2].join() === 'false,false,true', 'one block per frame ' + JSON.stringify(info.red));
    assert(info.bg.every(n => n > 4000), 'graph paper lines on every frame (the background stays) ' + JSON.stringify(info.bg));
    assert(info.loop === 0, 'loops forever');
    const sheetZip = await download(() => sheetEl().locator('button', { hasText: 'Sprite sheet' }).click());
    const z = JSON.parse(py(`
import zipfile, json, io
from PIL import Image
zf = zipfile.ZipFile(${JSON.stringify(sheetZip)})
names = zf.namelist(); js = [n for n in names if n.endswith('.json')][0]; meta = json.loads(zf.read(js))
img = Image.open(io.BytesIO(zf.read(meta['image'])))
print(json.dumps({'names': names, 'meta': meta, 'size': img.size}))`));
    assert(z.meta.frames.length === 3 && z.meta.frameWidth === 400 && z.size[0] === z.meta.columns * 400 && z.meta.frames[1].duration === 375, JSON.stringify(z.meta).slice(0, 300));
    const framesZip = await download(() => sheetEl().locator('button', { hasText: 'Frames as PNGs' }).click());
    const names = JSON.parse(py(`import zipfile, json; print(json.dumps(zipfile.ZipFile(${JSON.stringify(framesZip)}).namelist()))`));
    assert(names.length === 3 && names.every(n => n.startsWith('frames/') && n.endsWith('.png')), names.join());
    await shot('sa4-11-anim-export');
  });

  await step('animation video export', async () => {
    const vid = await download(() => sheetEl().locator('button', { hasText: 'Video' }).click());
    assert(fs.statSync(vid).size > 1000 && /\.(webm|mp4)$/.test(vid), 'video ' + vid);
    await closeSheets();
  });

  await step('perspective and animation are saved, and travel in a Studio Art file', async () => {
    await E(() => saEditor.setPersp({ kind: 'one' }));
    await saved();
    const id = await E(() => saEditor.doc.id);
    await page.reload(); await page.waitForSelector('.home-head');
    await E(i => window.saOpen(i), id); await page.waitForFunction(() => window.saEditor && saEditor.doc);
    const st = await E(() => ({ p: saEditor.doc.persp && saEditor.doc.persp.kind, a: saEditor.doc.anim && saEditor.doc.anim.on, bg: saEditor.doc.anim.bg, frames: saEditor.timeline.frames.length, tl: !document.querySelector('.timeline').classList.contains('hidden') }));
    assert(st.p === 'one' && st.a && st.bg && st.frames === 3 && st.tl, JSON.stringify(st));
    await page.locator('.export-btn').click();
    const f = await download(() => sheetEl().locator('button', { hasText: 'Studio Art file' }).click());
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert(j.data.persp.kind === 'one' && j.data.anim.on && j.data.anim.fps === 8, 'file keeps them');
    await closeSheets();
  });

  await step('animation off shows every layer again', async () => {
    await page.locator('.timeline button[aria-label="Animation settings"]').click();
    await sheetEl().locator('button', { hasText: 'Turn animation off' }).click();
    assert(await page.locator('.timeline').isHidden(), 'timeline hidden');
    assert(await E(() => saEditor.painter.animHide === null), 'nothing hidden');
    assert((await px(140, 290, true))[0] > 200 && (await px(540, 290, true))[0] > 200, 'all frames visible');
    await saved();
  });

  await step('phone: brushes, backgrounds and the timeline fit', async () => {
    const pp = await ctx.newPage();
    await pp.setViewportSize({ width: 390, height: 780 });
    await pp.goto(base + '/studio-art/');
    await pp.waitForSelector('.home-head');
    await pp.locator('.primary-btn').click();
    await pp.waitForFunction(() => window.saEditor && saEditor.doc);
    await pp.evaluate(() => saEditor.toggleAnimation());
    const fits = () => pp.evaluate(() => [...document.querySelectorAll('.ts-overlay .tile, .timeline, .tool')].every(e => { const r = e.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; }));
    assert(await fits(), 'timeline fits');
    await pp.locator('.tool[data-tool="brush"]').click(); await pp.locator('.tool[data-tool="brush"]').click();
    assert(await fits(), 'brush list fits');
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'sa4-12-phone-brushes.png') });
    await pp.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
    await pp.locator('.proj-btn').click(); await pp.locator('.ts-overlay .menu-item', { hasText: 'Paper and background' }).click();
    assert(await fits(), 'backgrounds fit');
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'sa4-13-phone-bg.png') });
    await pp.close();
  });

  await step('without canvas filters (Safari): feather, grow, blur filter and wet edges still work', async () => {
    await E(async () => (await import('./js/painter.js')).forceNoFilters(true));
    await E(() => { const d = saEditor.doc; saEditor.painter.setSelection(null); d.active = d.layers[d.layers.length - 1].id; saEditor.painter.rebuild(); d.layers[d.layers.length - 1].locked = false; });
    await clearLayer(); await fill(200, 200, 200, 200, '#ff0000');
    await E(() => saEditor.painter.setSelection([[{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }, { x: 100, y: 300 }]]));
    await E(() => saEditor.painter.featherSelection(20));
    const e = await maskAt(100, 200); assert(e > 20 && e < 235, 'feathered without filters: ' + e);
    await E(() => saEditor.painter.setSelection([[{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }, { x: 100, y: 300 }]]));
    await E(() => saEditor.painter.growSelection(10));
    const b = await E(() => saEditor.painter.sel.box); assert(Math.abs(b.x - 90) <= 2 && Math.abs(b.w - 220) <= 4, 'grew without filters ' + JSON.stringify(b));
    await E(() => saEditor.painter.setSelection(null));
    await menu('Adjust colours and filters', 'Blur');
    await sheetEl().locator('input[aria-label="Blur amount"]').fill('6');
    await sheetEl().locator('button', { hasText: 'Apply' }).click();
    const a = await alpha(200, 300); assert(a > 40 && a < 220, 'blurred without filters ' + a);
    const c = await px(202, 300); assert(c[0] > 230 && c[1] < 20, 'no dark fringe: ' + c);
    await clearLayer();
    await engineStroke('watercolour', [{ x: 100, y: 450 }, { x: 700, y: 450 }], { size: 100, color: '#2050c0' });
    const mid = await alpha(400, 450), rim = await E(() => { const d = saEditor.painter.canvasOf().getContext('2d').getImageData(400, 390, 1, 60).data; let m = 0; for (let i = 3; i < d.length; i += 4) m = Math.max(m, d[i]); return m; });
    assert(rim > mid + 10, `wet rim without filters ${rim} vs ${mid}`);
    await E(async () => (await import('./js/painter.js')).forceNoFilters(false));
  });

  await step('alpha lock: button above the sliders, / key, undo; brush, bucket and gradient stay inside', async () => {
    await E(() => { const d = saEditor.doc; saEditor.painter.setSelection(null); saEditor.doc.layers.forEach(l => { l.locked = false; }); saEditor.painter.rebuild(); });
    await E(() => saEditor.setTool('brush'));
    await clearLayer(); await fill(300, 200, 200, 200, '#ffd23f');
    const chipBtn = page.locator('.art-opts .opt', { hasText: 'Alpha lock' });
    await chipBtn.click();
    assert(await E(() => saEditor.painter.layer().alphaLock), 'on from the bar');
    assert(await page.locator('.art-opts .opt.on', { hasText: 'Alpha lock: on' }).isVisible(), 'bar shows it is on');
    assert(await page.locator('.art-dock .chip.on', { hasText: 'Alpha lock' }).isVisible(), 'Layers shows it too');
    await E(() => saEditor.setColor('#2050c0'));
    await drag([[200, 300], [600, 300]]);
    assert((await px(400, 300))[2] > 150 && await alpha(250, 300) === 0 && await alpha(550, 300) === 0, 'stroke only on the yellow');
    await tool('shape'); await opt('Gradient');
    await drag([[0, 0], [800, 600]]);
    assert(await alpha(100, 100) === 0 && await alpha(700, 500) === 0, 'gradient only on the yellow');
    await opt('Bucket'); await E(() => saEditor.setColor('#00ff00'));
    await click(50, 550);
    assert(await alpha(50, 550) === 0, 'bucket on see-through does nothing');
    await page.keyboard.press('/');
    assert(!(await E(() => saEditor.painter.layer().alphaLock)), '/ turns it off');
    await page.keyboard.press('Control+z');
    assert(await E(() => saEditor.painter.layer().alphaLock), 'undo turns it back on');
    assert(await page.locator('.art-opts .opt.on', { hasText: 'Alpha lock: on' }).isVisible(), 'bar follows undo');
    await page.keyboard.press('/');
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
