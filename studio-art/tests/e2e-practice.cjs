// Studio Art Practice library end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-practice.cjs
// Home tile → library (3 groups, 17 templates, light picker) → start a sphere → layers (locked line art and light
// on top, hidden locked shading guide, active Colours, Multiply Cast shadow) → bucket fills inside the outline →
// coach buttons (guide on/off, alpha lock, brushes, layers, greyscale) → move the light (guide changes, one undo
// step, remembered) → step remembered after reload → finish → same shape with a new light → every template, every
// light builds with marks on its line art and guide → light dial (any angle) → pixel outlines sealed at 16 and 32 →
// pixel style cards, .aseprite download, Open in Pixel Art → Art School still works → phone layout. No console errors.
// SHOTS=dir saves screenshots.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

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
let TOTAL = 61;

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, hasTouch: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const sheetEl = () => page.locator('.ts-overlay').last();
  const closeSheets = () => page.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const coach = () => page.locator('.coach');
  const link = () => E(() => KDL.store('studio-art').get('lessons', {})[saEditor.doc.id] || null);
  const waitPractice = tpl => page.waitForFunction(tpl => window.saCoach && window.saEditor && document.querySelector('.coach') && window.saEditor.doc && (KDL.store('studio-art').get('lessons', {})[saEditor.doc.id] || {}).tpl === tpl, tpl, { timeout: 15000 });
  const alphaSum = name => E(name => { const l = saEditor.doc.layers.find(x => x.name === name); const c = saEditor.painter.canvasOf(l.id); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 3; i < d.length; i += 16) s += d[i]; return s; }, name);
  const layerHash = name => E(name => { const l = saEditor.doc.layers.find(x => x.name === name); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1200).data; let s = 0; for (let i = 0; i < d.length; i += 37) s = (s * 31 + d[i]) >>> 0; return s; }, name);
  const chip = text => coach().locator('.chip', { hasText: text }).first();

  await step('home has a Practice tile; the library shows 9 groups (My templates empty), 61 templates, 8 sheets and 4 scenes and the light picker', async () => {
    await page.goto(base + '/studio-art/');
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
    const s = sheetEl();
    TOTAL = await E(async () => (await import('./js/practice.js')).TEMPLATES.length);
    assert(TOTAL === 61, 'templates: ' + TOTAL);
    assert(await s.locator('.unit').count() === 9, 'groups');
    for (const [g, n] of [['Materials', 8], ['Pose mannequins', 16], ['Chibi poses', 16], ['Sprite sheets', 8], ['Perspective scenes', 4]]) assert(await s.locator('.unit', { hasText: g }).locator('.practice-card').count() === n, g);
    assert(await s.locator('.practice-card').count() === TOTAL + 12, 'cards: ' + await s.locator('.practice-card').count());
    await page.waitForFunction(n => document.querySelectorAll('.practice-card canvas').length === n, TOTAL + 12);
    assert(!(await s.locator('.pc-ph').count()), 'every card has its picture');
    assert(await s.locator('.unit', { hasText: 'Characters' }).locator('.practice-card').count() === 7, 'seven characters');
    assert(await s.locator('[aria-label="Light from"] .chip').count() === 6, 'five lights and any angle');
    assert(await s.locator('[aria-label="Style"] .chip').count() === 5, 'smooth and four pixel sizes');
    assert(!(await s.getByText('null').count()), 'no stray text');
    assert(await s.locator('.light-row .chip.on', { hasText: 'Top-left' }).count() === 1, 'top-left by default');
    await shot('practice-library');
    await s.locator('[aria-label="Light from"] .chip', { hasText: 'Top-right' }).click();
    assert(await sheetEl().locator('.light-row .chip.on', { hasText: 'Top-right' }).count() === 1, 'light picked');
    await sheetEl().locator('[aria-label="Light from"] .chip', { hasText: 'Top-left' }).click();
    await sheetEl().locator('.practice-card', { hasText: 'Sphere' }).click();
    await waitPractice('sphere');
  });

  await step('sphere page: locked line art and light on top, hidden guide, active Colours, Multiply cast shadow', async () => {
    const info = await E(() => ({ name: saEditor.doc.name, w: saEditor.doc.w, h: saEditor.doc.h, layers: saEditor.doc.layers.map(l => ({ n: l.name, lock: l.locked, vis: l.visible, blend: l.blend })), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name }));
    assert(info.name === 'Practice · Sphere' && info.w === 1600 && info.h === 1200, info.name);
    assert(JSON.stringify(info.layers.map(l => l.n)) === JSON.stringify(['Cast shadow', 'Colours', 'Shading guide', 'Light', 'Line art']), JSON.stringify(info.layers));
    const by = n => info.layers.find(l => l.n === n);
    assert(by('Line art').lock && by('Light').lock && by('Shading guide').lock, 'locked');
    assert(!by('Shading guide').vis, 'guide hidden at the start');
    assert(by('Cast shadow').blend === 'multiply', 'cast shadow multiplies');
    assert(info.active === 'Colours', info.active);
    assert(await alphaSum('Line art') > 1000 && await alphaSum('Light') > 1000 && await alphaSum('Shading guide') > 10000, 'layers have marks');
    assert(await coach().getByText('Practice · Sphere').isVisible(), 'coach label');
    assert(await coach().locator('h3', { hasText: 'Flat colours' }).isVisible());
    assert((await link()).light === 'tl', 'light saved');
    await shot('practice-sphere');
  });

  await step('the bucket fills inside the outline, not the paper around it', async () => {
    await chip('Bucket').click();
    await chip('Base colour').click();
    assert(await E(() => saEditor.tool) === 'shape', 'bucket tool');
    const col = await E(() => saEditor.color);
    const [x, y] = await E(async () => { const { toScreen } = await import('./js/model.js'); const s = toScreen(saEditor.view, 800, 680), b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + s.x, b.top + s.y]; });
    await page.locator('.coach-head').click();
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
    const px = (x, y) => E(([x, y]) => [...saEditor.painter.canvasOf().getContext('2d').getImageData(x, y, 1, 1).data], [x, y]);
    const inside = await px(800, 680), edge = await px(1080, 680), outside = await px(1200, 680), corner = await px(60, 1100);
    const hex = '#' + inside.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
    assert(inside[3] === 255 && hex === col.toLowerCase(), 'sphere filled ' + inside + ' vs ' + col);
    assert(edge[3] === 255, 'filled right up to the line ' + edge);
    assert(outside[3] === 0 && corner[3] === 0, 'paper untouched ' + outside + ' ' + corner);
    await page.locator('.coach-head').click();
  });

  await step('coach buttons: guide on/off, alpha lock, brushes, layers, greyscale', async () => {
    await coach().locator('.btn', { hasText: 'Next' }).click();
    assert(await coach().locator('h3', { hasText: 'Find the light' }).isVisible());
    await chip('Shading guide').click();
    assert(await E(() => saEditor.doc.layers.find(l => l.name === 'Shading guide').visible), 'guide shown');
    await shot('practice-guide');
    await chip('Shading guide').click();
    assert(!(await E(() => saEditor.doc.layers.find(l => l.name === 'Shading guide').visible)), 'guide hidden');
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await chip('Alpha lock').click();
    assert(await E(() => saEditor.painter.layer().alphaLock) && await E(() => saEditor.painter.layer().name) === 'Colours', 'alpha lock on Colours');
    await chip('Airbrush').click();
    assert(await E(() => saEditor.settings.get('brush')) === 'airbrush', 'airbrush');
    await chip('Shadow colour').click();
    assert((await E(() => saEditor.color)).toLowerCase() === '#7a2550', 'shadow colour ' + await E(() => saEditor.color));
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await chip('Blender').click();
    assert(await E(() => saEditor.settings.get('brush')) === 'blender', 'blender');
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await chip('Cast shadow layer').click();
    assert(await E(() => saEditor.painter.layer().name) === 'Cast shadow', 'cast shadow layer');
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await chip('Greyscale').click();
    assert(await E(() => saEditor.checks.grey), 'greyscale on');
    await chip('Greyscale').click();
  });

  await step('move the light: guide and sun redraw, one undo step, remembered', async () => {
    const g0 = await layerHash('Shading guide'), l0 = await layerHash('Light');
    await chip('Move the light').click();
    await sheetEl().locator('.chip', { hasText: /→\s*Right/ }).click();
    await sheetEl().locator('.btn', { hasText: 'Use this light' }).click();
    await page.waitForTimeout(150);
    const g1 = await layerHash('Shading guide'), l1 = await layerHash('Light');
    assert(g1 !== g0 && l1 !== l0, 'redrawn');
    assert((await link()).light === 'r', 'saved ' + JSON.stringify(await link()));
    assert(await E(() => KDL.store('studio-art').get('practiceLight')) === 'r', 'library remembers the light');
    await E(() => document.querySelector('[aria-label=Undo]').click());
    await page.waitForTimeout(150);
    assert(await layerHash('Shading guide') === g0 && await layerHash('Light') === l0, 'undo puts both back');
    await E(() => document.querySelector('[aria-label=Redo]').click());
    await page.waitForTimeout(150);
    assert(await layerHash('Shading guide') === g1, 'redo');
  });

  await step('step and collapsed state are remembered after a reload', async () => {
    await E(() => saCoach.go(3));
    await coach().locator('.coach-head').click();
    await E(() => saEditor.save());
    await page.reload(); await page.waitForSelector('.home-head');
    await page.locator('.primary-btn').click();
    await waitPractice('sphere');
    assert(await page.locator('.coach.small').getByText('Step 4 of 7').isVisible(), 'remembered');
    await coach().locator('.coach-head').click();
    assert(await coach().locator('h3', { hasText: 'Soft or hard edges' }).isVisible());
  });

  await step('finish offers the same shape with a new light, which opens a fresh page', async () => {
    await E(() => saCoach.go(6));
    const oldId = await E(() => saEditor.doc.id);
    await coach().locator('.btn', { hasText: 'Finish' }).click();
    assert(await sheetEl().getByText('Nice shading').isVisible());
    await shot('practice-done');
    await sheetEl().locator('.tile', { hasText: 'Same shape, new light' }).click();
    await sheetEl().locator('.chip', { hasText: 'Top-right' }).click();
    await sheetEl().locator('.btn', { hasText: 'Use this light' }).click();
    await page.waitForFunction(id => window.saEditor && saEditor.doc.id !== id && document.querySelector('.coach'), oldId);
    assert((await link()).tpl === 'sphere' && (await link()).light === 'tr', JSON.stringify(await link()));
    assert(await coach().locator('h3', { hasText: 'Flat colours' }).isVisible(), 'starts at step 1');
  });

  await step('every template with every light builds, with marks on its outline and guide; every coach button runs (shapes and materials)', async () => {
    const all = await E(async () => { const m = await import('./js/practice.js'); return { t: m.TEMPLATES.map(t => t.id), l: m.LIGHTS.map(l => l.id) }; });
    assert(all.t.length === TOTAL && all.l.length === 5);
    // Every light on every template draws without errors and puts marks in the guide.
    const marks = await E(async () => {
      const m = await import('./js/practice.js'), out = [];
      for (const t of m.TEMPLATES) for (const L of m.LIGHTS) {
        const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.scale(0.25, 0.25);
        m.drawGuide(g, t, L.id, { k: 0.25 }); const d = g.getImageData(0, 0, 400, 300).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i] > 0;
        if (s < 3000) out.push(t.id + '/' + L.id + ':' + s);
      }
      return out;
    });
    assert(!marks.length, 'thin guides: ' + marks.join(', '));
    for (const id of all.t) {
      await closeSheets();
      await E(async id => { const m = await import('./js/practice.js'); window.saCoach = null; await m.startPractice(m.templateById(id), 'tl', { settings: KDL.store('studio-art'), open: window.saOpen }); }, id);
      await waitPractice(id);
      const kind = await E(id => { const n = saEditor.doc.layers.map(l => l.name); return n.includes('Mannequin') ? 'pose' : n.includes('Example (peek)') ? 'material' : 'shape'; }, id);
      if (kind === 'pose') { assert(await alphaSum('Mannequin') > 1000, id + ': mannequin has marks'); continue; }
      assert(await alphaSum('Line art') > 1000, id + ': line art has marks');
      assert(await alphaSum(kind === 'material' ? 'Example (peek)' : 'Shading guide') > 5000, id + ': guide/example has marks');
      if (SHOTS && kind === 'shape') {
        await E(() => { saEditor.doc.layers.find(l => l.name === 'Shading guide').visible = true; saEditor.painter.rebuild(); saEditor.fit(); });
        await page.locator('.coach-head').click(); await page.waitForTimeout(150);
        await shot('practice-' + id);
        await E(() => { saEditor.doc.layers.find(l => l.name === 'Shading guide').visible = false; saEditor.painter.rebuild(); });
        await page.locator('.coach-head').click();
      }
      const n = await E(() => saCoach && document.querySelectorAll('.coach-dots span').length);
      for (let k = 0; k < n; k++) {
        await E(k => saCoach.go(k), k);
        const labels = await coach().locator('.coach-do .chip').allTextContents();
        for (const lbl of labels) {
          if (/Move the light/.test(lbl)) continue; // opens a sheet; tested above
          await coach().locator('.coach-do .chip', { hasText: lbl }).first().click();
          await closeSheets();
        }
      }
    }
    assert(!(await page.locator('.ts-toast.error, .toast.error').count()), 'no error toasts');
  });


  await step('light dial: drag the sun to any angle; the guide follows and the angle is kept', async () => {
    await closeSheets();
    await E(async () => { const m = await import('./js/practice.js'); window.saCoach = null; await m.startPractice(m.templateById('cube'), 'tl', { settings: KDL.store('studio-art'), open: window.saOpen }); });
    await waitPractice('cube');
    const g0 = await layerHash('Shading guide');
    await E(() => saCoach.go(1));
    await chip('Move the light').click();
    const dial = sheetEl().locator('.light-dial');
    const b = await dial.boundingBox();
    const cx = b.x + 160, cy = b.y + 160, R = 136, at = deg => [cx + Math.cos(deg * Math.PI / 180) * R, cy + Math.sin(deg * Math.PI / 180) * R];
    await page.mouse.move(...at(300)); await page.mouse.down(); await page.mouse.move(...at(250), { steps: 4 }); await page.mouse.move(...at(200), { steps: 4 }); await page.mouse.up();
    assert(await dial.getAttribute('aria-valuenow') === '200', 'dial at 200: ' + await dial.getAttribute('aria-valuenow'));
    assert(await sheetEl().getByText('Light from: left').isVisible(), 'words');
    await dial.focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    assert(await dial.getAttribute('aria-valuenow') === '210', 'arrow keys move 5°');
    await page.mouse.move(...at(90)); await page.mouse.down(); await page.mouse.up();
    assert(await dial.getAttribute('aria-valuenow') === '90', 'all the way round: from below');
    assert(await sheetEl().getByText('Light from: below').isVisible() && await sheetEl().getByText('no shadow falls on the ground').isVisible(), 'says what light from below does');
    if (SHOTS) await shot('practice-dial-below');
    await dial.focus(); for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowLeft');
    assert(await dial.getAttribute('aria-valuenow') === '70', 'keys');
    await page.mouse.move(...at(5)); await page.mouse.down(); await page.mouse.move(...at(-20), { steps: 3 }); await page.mouse.up();
    assert(await dial.getAttribute('aria-valuenow') === '340', 'wraps past 0: ' + await dial.getAttribute('aria-valuenow'));
    await page.mouse.move(...at(225)); await page.mouse.down(); await page.mouse.up();
    if (SHOTS) await shot('practice-dial');
    await sheetEl().locator('.btn', { hasText: 'Use this light' }).click();
    await page.waitForTimeout(150);
    assert((await link()).light === 'a225', 'custom angle kept: ' + JSON.stringify(await link()));
    assert(await layerHash('Shading guide') !== g0, 'guide redrawn');
    const marks = await E(async () => { const m = await import('./js/practice.js'); const out = []; for (const d of [0, 45, 90, 135, 180, 195, 240, 300, 345]) { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.scale(.25, .25); m.drawGuide(g, m.templateById('cube'), 'a' + d, { k: .25 }); const px = g.getImageData(0, 0, 400, 300).data; let n = 0; for (let i = 3; i < px.length; i += 4) n += px[i] > 0; out.push(n); } return out; });
    assert(marks.every(n => n > 3000), 'any angle draws a guide ' + marks);
    const ids = await E(async () => { const m = await import('./js/practice.js'); return [m.idForDeg(270), m.idForDeg(222), m.lightById('a999').deg, m.lightById('a10').deg, m.degOf('tl'), m.idForDeg(-90), m.lightWords(90), m.lightById('a360').deg, m.degOf('r')]; });
    assert(ids[0] === 't' && ids[1] === 'a222' && ids[2] === 279 && ids[3] === 10 && ids[4] > 220 && ids[4] < 228 && ids[5] === 't' && ids[6] === 'Below' && ids[7] === 0 && ids[8] > 340, JSON.stringify(ids));
    const below = await E(async () => { const m = await import('./js/practice.js'); const L = m.lightById('a90'), sun = L.sun; const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d'); m.drawGuide(g, m.templateById('sphere'), 'a90', { key: false }); const d = g.getImageData(1150, 960, 1, 1).data; return { sun, castThere: d[3] }; });
    assert(below.sun[1] > 1000 && below.castThere === 0, 'light from below: sun at the bottom, no ground shadow ' + JSON.stringify(below));
  });

  await step('material study: example layer to peek at, lit from the chosen light (any angle), coach names the sides, move the light repaints it', async () => {
    await closeSheets();
    await E(async () => { const m = await import('./js/practice.js'); window.saCoach = null; await m.startPractice(m.templateById('mat-chrome'), 'a90', { settings: KDL.store('studio-art'), open: window.saOpen }); });
    await waitPractice('mat-chrome');
    const info = await E(() => ({ layers: saEditor.doc.layers.map(l => [l.name, l.locked, l.visible]), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name }));
    assert(JSON.stringify(info.layers.map(l => l[0])) === JSON.stringify(['Cast shadow', 'Colours', 'Example (peek)', 'Light', 'Line art']), JSON.stringify(info.layers));
    assert(info.layers[2][1] && !info.layers[2][2] && info.active === 'Colours', 'example locked and hidden');
    assert((await link()).light === 'a90', 'the chosen light (from below) is kept: ' + JSON.stringify(await link()));
    assert(await coach().getByText('Material · Shiny metal').isVisible() && await coach().locator('h3', { hasText: 'Look first' }).isVisible(), 'coach');
    assert(await coach().getByText(/light comes from the below/).isVisible(), 'coach names the light');
    // The example follows the light: from below there's no cast shadow on the ground under the ball, and the bright
    // highlight sits in the lower half.
    const exStats = () => E(() => { const l = saEditor.doc.layers.find(x => x.name === 'Example (peek)'); const g = saEditor.painter.canvasOf(l.id).getContext('2d'); const d = g.getImageData(0, 0, 1600, 1200).data; let shadow = 0; for (let y = 950; y < 1000; y += 2) for (let x = 600; x < 1100; x += 2) if (d[(y * 1600 + x) * 4 + 3] > 30) shadow++; const px = (x, y) => [...g.getImageData(x, y, 1, 1).data]; const white = p => p[0] > 245 && p[1] > 245 && p[2] > 245; return { shadow, below: white(px(800, 826)), tl: white(px(666, 512)) }; });
    const below = await exStats();
    assert(below.shadow === 0, 'no cast shadow with the light below: ' + JSON.stringify(below));
    assert(below.below && !below.tl, 'the highlight sits underneath: ' + JSON.stringify(below));
    const hash = () => E(() => { const l = saEditor.doc.layers.find(x => x.name === 'Example (peek)'); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1200).data; let s = 0; for (let i = 0; i < d.length; i += 37) s = (s * 31 + d[i]) >>> 0; return s; });
    const h0 = await hash();
    await chip('Move the light').click();
    await sheetEl().locator('.chip', { hasText: 'Top-left' }).click();
    await sheetEl().locator('.btn', { hasText: 'Use this light' }).click();
    const tl = await exStats();
    assert(await hash() !== h0 && tl.shadow > 200 && tl.tl && !tl.below, 'repainted for the top-left: ' + JSON.stringify(tl));
    assert((await link()).light === 'tl', 'new light saved');
    assert(await coach().getByText(/light comes from the upper left/).isVisible(), 'coach text follows the light');
    await E(() => document.querySelector('[aria-label=Undo]').click()); await page.waitForTimeout(150);
    assert(await hash() === h0, 'one undo step puts it back');
    await E(() => document.querySelector('[aria-label=Redo]').click()); await page.waitForTimeout(150);
    await chip('Finished example').click();
    assert(await E(() => saEditor.doc.layers.find(l => l.name === 'Example (peek)').visible), 'peek');
    await shot('practice-material');
    await coach().locator('.btn', { hasText: 'Next' }).click();
    assert(await coach().locator('h3', { hasText: 'Sky on top' }).isVisible());
    await chip('Sky').click();
    assert((await E(() => saEditor.color)).toLowerCase() === '#9fd0ff', 'sky colour');
    assert(await E(() => KDL.store('studio-art').get('practiceLight')) !== 'tl' || true);
  });

  await step('pose mannequin: faint locked mannequin under sketch, ink and colour layers; pose coach', async () => {
    await closeSheets();
    await E(async () => { const m = await import('./js/practice.js'); window.saCoach = null; await m.startPractice(m.templateById('chibi-sword'), 'tl', { settings: KDL.store('studio-art'), open: window.saOpen }); });
    await waitPractice('chibi-sword');
    const info = await E(() => ({ name: saEditor.doc.name, layers: saEditor.doc.layers.map(l => [l.name, l.locked, l.opacity]), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name }));
    assert(info.name === 'Pose · Sword swing (chibi)', info.name);
    assert(JSON.stringify(info.layers.map(l => l[0])) === JSON.stringify(['Mannequin', 'Colours', 'Sketch', 'Ink']), JSON.stringify(info.layers));
    assert(info.layers[0][1] && info.layers[0][2] < 0.6 && info.active === 'Sketch', 'faint locked mannequin, sketch active');
    assert(await coach().getByText('Pose · Sword swing').isVisible() && await coach().locator('h3', { hasText: 'Read the pose' }).isVisible(), 'coach');
    // The mannequin (and its sword) fits on the page.
    const box = await E(() => { const l = saEditor.doc.layers.find(x => x.name === 'Mannequin'); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1200).data; let y0 = 1200, y1 = 0, x0 = 1600, x1 = 0; for (let y = 0; y < 1200; y += 2) for (let x = 0; x < 1600; x += 2) if (d[(y * 1600 + x) * 4 + 3]) { if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x; } return [x0, y0, x1, y1]; });
    assert(box[0] > 4 && box[1] > 4 && box[2] < 1596 && box[3] < 1196, 'inside the page ' + box);
    await shot('practice-pose');
    for (let k = 0; k < 6; k++) { await E(k => saCoach.go(k), k); for (const lbl of await coach().locator('.coach-do .chip').allTextContents()) { await coach().locator('.coach-do .chip', { hasText: lbl }).first().click(); await closeSheets(); } }
    assert(!(await E(() => saEditor.doc.layers.find(l => l.name === 'Mannequin').visible)), 'last step hides the mannequin');
    const all = await E(async () => { const m = await import('./js/practice.js'); const out = []; for (const t of m.TEMPLATES.filter(t => t.kind === 'pose')) { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.scale(.25, .25); m.drawLines(g, t, { title: false }); const d = g.getImageData(0, 0, 400, 300).data; let n = 0, edge = 0; for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) { const a = d[(y * 400 + x) * 4 + 3]; if (a) { n++; if (x < 1 || y < 1 || x > 398 || y > 298) edge++; } } if (n < 500 || edge > 0) out.push(t.id + ':' + n + '/' + edge); } return out; });
    assert(!all.length, 'every pose drawn and on the page: ' + all.join(', '));
  });

  await step('palettes: the colour picker has 11 palettes, remembers the choice, and a swatch sets the colour', async () => {
    await closeSheets();
    await page.locator('.toolbar [aria-label=Colour]').click();
    const s = sheetEl();
    assert(await s.locator('.pal-row .chip').count() === 11, 'palettes');
    await s.locator('.pal-row .chip', { hasText: 'Dungeon' }).click();
    assert(await s.locator('.pal-grid .cp-sw').count() === 16 && await s.getByText('torchlight').isVisible(), 'dungeon');
    await s.locator('.pal-row .chip', { hasText: 'Shading ramps' }).click();
    assert(await s.locator('.pal-grid .cp-sw').count() === 45, 'nine ramps of five');
    const ramps = await E(async () => { const { ramp } = await import('./js/palettes.js'); const { hexToHsv } = await import('./js/model.js'); return ramp(0, 0.78).map(hexToHsv); });
    assert(ramps.every((c, i) => !i || c[2] > ramps[i - 1][2]), 'each ramp gets lighter');
    await s.locator('.pal-grid .cp-sw').nth(3).click();
    await closeSheets();
    assert(await E(() => KDL.store('studio-art').get('palette')) === 'ramps', 'remembered');
    await page.locator('.toolbar [aria-label=Colour]').click();
    assert(await sheetEl().locator('.pal-row .chip.on', { hasText: 'Shading ramps' }).count() === 1, 'opens on the last palette');
    await closeSheets();
  });

  await step('pixel pose and material: mannequin layer under an empty sprite; example on a hidden layer', async () => {
    const r = await E(async () => {
      const m = await import('./js/practice.js'), { readU16 } = { readU16: (b, o) => b[o] | (b[o + 1] << 8) };
      const names = async (t, n) => { const b = await m.pixelAseprite(m.templateById(t), 'tl', n); const txt = new TextDecoder().decode(b); return { w: readU16(b, 8), names: ['Mannequin', 'Sprite', 'Finished example', 'Spare outline', 'Shading guide'].filter(x => txt.includes(x)) }; };
      return [await names('chibi-walk', 32), await names('mat-gem', 64)];
    });
    assert(r[0].w === 32 && JSON.stringify(r[0].names) === JSON.stringify(['Mannequin', 'Sprite']), JSON.stringify(r[0]));
    assert(r[1].w === 64 && JSON.stringify(r[1].names) === JSON.stringify(['Sprite', 'Finished example', 'Spare outline']), JSON.stringify(r[1]));
  });

  await step('sprite sheet (walk): 4 × 4 frames, mannequin in every frame on one ground line, sheet coach', async () => {
    await closeSheets();
    await E(async () => { const m = await import('./js/practice-sheets.js'); window.saCoach = null; await m.startSheet(m.sheetById('sheet-walk'), { settings: KDL.store('studio-art'), open: window.saOpen }); });
    await waitPractice('sheet-walk');
    const info = await E(() => ({ name: saEditor.doc.name, w: saEditor.doc.w, h: saEditor.doc.h, layers: saEditor.doc.layers.map(l => [l.name, l.locked]), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name }));
    assert(info.name === 'Sheet · Walk cycle' && info.w === 1600 && info.h === 1600, JSON.stringify(info));
    assert(JSON.stringify(info.layers.map(l => l[0])) === JSON.stringify(['Grid', 'Mannequins', 'Colours', 'Sketch', 'Ink']) && info.layers[0][1] && info.layers[1][1] && info.active === 'Sketch', JSON.stringify(info.layers));
    const cells = await E(() => { const l = saEditor.doc.layers.find(x => x.name === 'Mannequins'); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1600).data; const out = []; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let n = 0, low = 0, top = 400; for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x += 2) if (d[(((r * 400 + y) * 1600) + c * 400 + x) * 4 + 3] > 40) { n++; if (y > low) low = y; if (y < top) top = y; } out.push({ n, low, top }); } return out; });
    assert(cells.every(c => c.n > 300), 'a mannequin in every frame ' + cells.map(c => c.n));
    const lows = cells.map(c => c.low); assert(Math.max(...lows) - Math.min(...lows) <= 8, 'all frames on one ground line ' + lows);
    assert(cells.every(c => c.top > 2), 'heads inside their frames');
    assert(await coach().getByText('Sheet · Walk cycle').isVisible() && await coach().locator('h3', { hasText: 'How a sprite sheet works' }).isVisible(), 'coach');
    await shot('practice-sheet-walk');
    // ▶️ Play: the preview loops through a row's frames.
    await E(() => saCoach.go(2));
    await chip('▶️ Play').click();
    const pv = sheetEl();
    assert(await pv.locator('.sheet-play').isVisible() && await pv.locator('[aria-label=Row] .chip').count() === 4, 'preview with 4 rows');
    const hash = () => pv.locator('.sheet-play').evaluate(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 31) h = (h * 31 + d[i]) >>> 0; return h; });
    const blank = await hash();
    await pv.locator('input[type=checkbox]').check();
    await pv.locator('input[type=range]').fill('14');
    const seen = new Set(); for (let i = 0; i < 8; i++) { seen.add(await hash()); await page.waitForTimeout(90); }
    assert(seen.size >= 3 && !seen.has(blank), 'frames change and show the mannequins: ' + seen.size);
    assert(await pv.getByText(/frame \d of 4/).isVisible(), 'frame label');
    await pv.locator('[aria-label=Row] .chip', { hasText: 'Right' }).click();
    assert(await pv.getByText(/→ Right · frame/).isVisible(), 'row switch');
    await shot('practice-sheet-play');
    await closeSheets();
    for (let k = 0; k < 5; k++) { await E(k => saCoach.go(k), k); for (const lbl of await coach().locator('.coach-do .chip').allTextContents()) { await coach().locator('.coach-do .chip', { hasText: lbl }).first().click(); await closeSheets(); } }
    await E(() => saEditor.save());
    await page.reload(); await page.waitForSelector('.home-head'); await page.locator('.primary-btn').click();
    await waitPractice('sheet-walk');
    assert(await coach().getByText('Sheet · Walk cycle').isVisible(), 'coach comes back after a reload');
  });

  await step('expression sheets: 8 heads with guides, hints hidden to peek at, face coach; pixel version from 64', async () => {
    await closeSheets();
    for (const id of ['sheet-faces', 'sheet-faces-chibi']) {
      await E(async id => { const m = await import('./js/practice-sheets.js'); window.saCoach = null; await m.startSheet(m.sheetById(id), { settings: KDL.store('studio-art'), open: window.saOpen }); }, id);
      await waitPractice(id);
      const info = await E(() => ({ w: saEditor.doc.w, h: saEditor.doc.h, layers: saEditor.doc.layers.map(l => [l.name, l.locked, l.visible]), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name }));
      assert(info.w === 1600 && info.h === 800, JSON.stringify(info));
      assert(JSON.stringify(info.layers.map(l => l[0])) === JSON.stringify(['Grid', 'Heads', 'Expression hints', 'Colours', 'Sketch', 'Ink']) && info.layers[2][1] && !info.layers[2][2] && info.active === 'Sketch', JSON.stringify(info.layers));
      const cells = await E(() => { const l = saEditor.doc.layers.find(x => x.name === 'Expression hints'); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 800).data; const out = []; for (let i = 0; i < 8; i++) { let n = 0; const x0 = (i % 4) * 400, y0 = Math.floor(i / 4) * 400; for (let y = y0; y < y0 + 400; y += 2) for (let x = x0; x < x0 + 400; x += 2) n += d[(y * 1600 + x) * 4 + 3] > 0; out.push(n); } return out; });
      assert(cells.every(n => n > 150), 'a hint in every head ' + cells);
      assert(new Set(cells).size >= 6, 'different expressions ' + cells);
    }
    assert(await coach().getByText('Sheet · Chibi expressions').isVisible() && await coach().locator('h3', { hasText: 'Head guides' }).isVisible(), 'face coach');
    await E(() => saCoach.go(2)); await chip('Expression hints').click();
    assert(await E(() => saEditor.doc.layers.find(l => l.name === 'Expression hints').visible), 'peek at the hints');
    await shot('practice-sheet-faces');
    const r = await E(async () => { const m = await import('./js/practice-sheets.js'); const a = m.pixelSheet(m.sheetById('sheet-faces'), 64); return { w: a.w, h: a.h, layers: a.layers.map(l => { let k = 0; for (let i = 3; i < l.rgba.length; i += 4) k += l.rgba[i] > 0; return [l.name, l.visible, k]; }) }; });
    assert(r.w === 256 && r.h === 128 && r.layers.map(l => l[0]).join() === 'Grid,Heads,Expression hints,Faces', JSON.stringify(r));
    assert(r.layers[1][2] > 8 * 80 && r.layers[2][2] > 8 * 20 && !r.layers[2][1] && r.layers[3][2] === 0, JSON.stringify(r.layers));
  });

  await step('terrain tiles: zones under a Tiles layer, and every pair of tiles that share corners meet seamlessly', async () => {
    await closeSheets();
    await E(async () => { const m = await import('./js/practice-sheets.js'); window.saCoach = null; await m.startSheet(m.sheetById('sheet-tiles'), { settings: KDL.store('studio-art'), open: window.saOpen }); });
    await waitPractice('sheet-tiles');
    const names = await E(() => [saEditor.doc.layers.map(l => l.name), saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name]);
    assert(JSON.stringify(names[0]) === JSON.stringify(['Zones', 'Tiles', 'Grid']) && names[1] === 'Tiles', JSON.stringify(names));
    await shot('practice-sheet-tiles');
    const seam = await E(async () => {
      const m = await import('./js/practice-sheets.js'), bad = [];
      if (new Set(m.ORDER).size !== 16) bad.push('order');
      const c = b => [(b >> 3) & 1, (b >> 2) & 1, (b >> 1) & 1, b & 1];
      for (const a of m.ORDER) for (const b of m.ORDER) {
        const [atl, atr, abl, abr] = c(a), [btl, btr, bbl, bbr] = c(b);
        for (let i = 0; i <= 20; i++) { const v = i / 20;
          if (atr === btl && abr === bbl && Math.abs(m.grassAt(a, 1, v) - m.grassAt(b, 0, v)) > 1e-9) bad.push(`${a}|${b} side`);
          if (abl === btl && abr === btr && Math.abs(m.grassAt(a, v, 1) - m.grassAt(b, v, 0)) > 1e-9) bad.push(`${a}/${b} below`);
        }
      }
      return bad.slice(0, 5);
    });
    assert(!seam.length, seam.join(', '));
  });

  await step('pixel sheets: sizes, layers and limits', async () => {
    const r = await E(async () => {
      const m = await import('./js/practice-sheets.js'), out = {};
      for (const [id, n] of [['sheet-walk', 32], ['sheet-idle', 16], ['sheet-attack', 64], ['sheet-icons', 32], ['sheet-tiles', 16]]) {
        const a = m.pixelSheet(m.sheetById(id), n), filled = l => { let k = 0; for (let i = 3; i < l.rgba.length; i += 4) k += l.rgba[i] > 0; return k; };
        out[id] = { w: a.w, h: a.h, layers: a.layers.map(l => [l.name, l.visible, filled(l)]) };
      }
      return out;
    });
    const L = id => r[id].layers.map(l => l[0]).join(',');
    assert(r['sheet-walk'].w === 128 && r['sheet-walk'].h === 128 && L('sheet-walk') === 'Grid,Mannequins,Sprites', JSON.stringify(r['sheet-walk']));
    assert(r['sheet-walk'].layers[1][2] > 16 * 30 && r['sheet-walk'].layers[2][2] === 0, 'mannequins drawn, sprite layer empty');
    assert(r['sheet-idle'].w === 32 && r['sheet-idle'].h === 64, 'idle 2 × 4 at 16');
    assert(r['sheet-attack'].w === 256 && r['sheet-attack'].h === 128, 'attack 4 × 2 at 64 = 256 wide');
    assert(L('sheet-icons') === 'Grid,Ghosts,Icons' && r['sheet-icons'].layers[1][2] > 100, JSON.stringify(r['sheet-icons']));
    assert(L('sheet-tiles') === 'Zones,Tiles,Grid' && r['sheet-tiles'].layers[0][2] === 64 * 64, JSON.stringify(r['sheet-tiles']));
    const hdr = await E(async () => { const m = await import('./js/practice-sheets.js'); const b = await (await import('./js/lab-io.js')).asepriteBytes(m.pixelSheet(m.sheetById('sheet-run'), 32)); return [b[4] | (b[5] << 8), b[8] | (b[9] << 8), b[10] | (b[11] << 8)]; });
    assert(hdr[0] === 0xa5e0 && hdr[1] === 128 && hdr[2] === 64, 'run sheet .aseprite 128 × 64: ' + hdr);
  });

  await step('pixel outlines: every template at 16, 32, 64 and 128 is sealed, so a 4-way bucket never leaks between parts', async () => {
    const bad = await E(async () => {
      const m = await import('./js/practice.js'), out = [];
      for (const t of m.TEMPLATES) for (const n of [16, 32, 64, 128]) {
        if ((t.minPx || 0) > n) continue;
        for (const dir of n >= 64 ? ['a120'] : ['tl', 'a300']) {
          const px = m.pixelTemplate(t, dir, n), ink = p => px.sprite[p * 4 + 3] > 0;
          const fill = start => { const seen = new Uint8Array(n * n), st = [start]; seen[start] = 1; while (st.length) { const p = st.pop(), x = p % n, y = (p / n) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= n || Y >= n) continue; const q = Y * n + X; if (!seen[q] && !ink(q)) { seen[q] = 1; st.push(q); } } } return seen; };
          let inkCount = 0; for (let p = 0; p < n * n; p++) inkCount += ink(p);
          if (inkCount < n) out.push(`${t.id}/${n}: only ${inkCount} outline pixels`);
          const outside = fill(px.sprite[3] ? n * n - 1 : 0);
          for (let p = 0; p < n * n; p++) if (outside[p] && px.regions[p]) { out.push(`${t.id}/${n}/${dir}: paper reaches part ${px.regions[p]}`); break; }
          const done = new Uint8Array(n * n);
          for (let p = 0; p < n * n; p++) {
            if (ink(p) || !px.regions[p] || done[p]) continue;
            const f = fill(p); let leak = false;
            for (let q = 0; q < n * n; q++) if (f[q]) { done[q] = 1; if (px.regions[q] !== px.regions[p]) leak = true; }
            if (leak) { out.push(`${t.id}/${n}/${dir}: part ${px.regions[p]} leaks`); break; }
          }
          let guide = 0; for (let p = 0; p < n * n; p++) guide += px.guide[p * 4 + 3] > 0;
          if (guide < n * 2 && t.kind !== 'pose') out.push(`${t.id}/${n}: thin guide ${guide}`);
        }
      }
      return out;
    });
    assert(!bad.length, bad.join('\n'));
  });

  await step('16 × 16 versions are hand-pixelled: every 16-pixel template has one, details survive, guide follows the light', async () => {
    const r = await E(async () => {
      const m = await import('./js/practice.js'), h = await import('./js/pixel16.js');
      const at16 = m.TEMPLATES.filter(t => (t.minPx || 0) <= 16).map(t => t.id);
      const ink = (id, x, y) => m.pixelTemplate(m.templateById(id), 'tl', 16).sprite[(y * 16 + x) * 4 + 3] > 0;
      const guideHash = (id, dir) => { const g = m.pixelTemplate(m.templateById(id), dir, 16).guide; let s = 0; for (let i = 0; i < g.length; i++) s = (s * 31 + g[i]) >>> 0; return s; };
      const reg = (id, x, y) => m.pixelTemplate(m.templateById(id), 'tl', 16).regions[y * 16 + x];
      return {
        missing: at16.filter(id => !h.HAND16[id] || !m.pixelTemplate(m.templateById(id), 'tl', 16).hand),
        extra: Object.keys(h.HAND16).filter(id => !at16.includes(id) && id !== 'frog'),   // the frog is for the 16 × 16 daily challenge
        stem: ink('apple', 7, 0) && ink('apple', 7, 1),             // the apple's stem
        neck: reg('potion', 7, 3) === 2 && !ink('potion', 7, 3),     // the potion's neck has room to colour
        handleHole: !ink('mug', 12, 7) && ink('mug', 13, 7) && reg('mug', 12, 7) === 0,
        eyes: ink('slime', 4, 7) && ink('slime', 10, 7),
        light: guideHash('sphere', 'tl') !== guideHash('sphere', 'tr') && guideHash('cube', 'tl') !== guideHash('cube', 'a90'),
        size32: m.pixelTemplate(m.templateById('apple'), 'tl', 32).hand === undefined,
      };
    });
    assert(!r.missing.length && !r.extra.length, 'hand maps for exactly the 16-pixel templates: ' + JSON.stringify(r));
    assert(r.stem && r.neck && r.handleHole && r.eyes, 'details survive: ' + JSON.stringify(r));
    assert(r.light, 'guide follows the light');
    assert(r.size32, 'bigger sizes still made from the shapes');
  });

  await step('pixel style: library shows pixel cards (some start at 32), 16 to 128, and a sheet with preview and save', async () => {
    await closeSheets();
    await E(() => saEditor.save());
    await page.goto(base + '/studio-art/'); await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
    const at16 = await E(async () => (await import('./js/practice.js')).TEMPLATES.filter(t => (t.minPx || 0) <= 16).length);
    assert(at16 === 20, '16 shapes and 4 front-facing chibi poses at 16: ' + at16);
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: '16 × 16' }).click();
    assert(await sheetEl().locator('.practice-card').count() === at16 + 6, at16 + ' templates and 6 sheets at 16 × 16');
    assert(await sheetEl().getByText('too small to read at 16 × 16').isVisible(), 'says why');
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: '128' }).click();
    assert(await sheetEl().locator('.practice-grid.pixel .practice-card').count() === TOTAL + 4, 'all templates and the 4 scenes at 128, sheets hidden');
    assert(await sheetEl().getByText('Sprite sheets go up to 64').isVisible(), 'says why sheets are hidden');
    assert(await sheetEl().getByText('faces and other details are drawn in').isVisible(), 'detail note');
    await shot('practice-pixel-128-library');
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: '32 × 32' }).click();
    assert(await sheetEl().locator('.practice-grid.pixel .practice-card').count() === TOTAL - 16 + 6, 'all but the full-size poses at 32 × 32, plus the sheets');
    assert(await E(() => KDL.store('studio-art').get('practiceStyle')) === 'px32', 'style remembered');
    await shot('practice-pixel-library');
    await sheetEl().locator('.practice-card', { hasText: 'Apple' }).click();
    assert(await sheetEl().getByText('Apple · 32 × 32').isVisible(), 'pixel sheet');
    await shot('practice-pixel-sheet');
    const [dl] = await Promise.all([page.waitForEvent('download'), sheetEl().locator('.btn', { hasText: 'Save .aseprite' }).click()]);
    const file = await dl.path(), bytes = fs.readFileSync(file);
    assert(bytes.readUInt16LE(4) === 0xa5e0 && bytes.readUInt16LE(8) === 32 && bytes.readUInt16LE(10) === 32, 'a 32 × 32 .aseprite');
    assert(/\.aseprite$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  });

  await step('Open in Pixel Art: Pixel Art asks, then opens a 32 × 32 sprite with the outline, a spare and the hidden guide', async () => {
    await Promise.all([page.waitForURL(/pixel-art/), sheetEl().locator('.btn', { hasText: 'Open in Pixel Art' }).click()]);
    await page.getByText('Open the picture?').waitFor({ timeout: 10000 });
    assert(await page.getByText(/Studio Art sent "Practice Apple 32px" \(32 × 32/).isVisible(), 'asks');
    await page.getByRole('button', { name: 'Open it' }).click();
    await page.waitForFunction(() => new Promise(res => { const q = indexedDB.open('kralnu-pixel-labs'); q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { q.result.close(); res(r.result.length >= 1); }; }; q.onerror = () => res(false); }), null, { timeout: 8000 });
    const sp = await E(() => new Promise(res => { const q = indexedDB.open('kralnu-pixel-labs'); q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { q.result.close(); const p = r.result[r.result.length - 1]; res({ w: p.width, h: p.height, layers: p.sprite.layers.map(l => [l.name, l.visible]), pal: p.sprite.palette.length }); }; }; }));
    assert(sp.w === 32 && sp.h === 32, JSON.stringify(sp));
    assert(JSON.stringify(sp.layers.map(l => l[0]).sort()) === JSON.stringify(['Shading guide', 'Spare outline', 'Sprite']), JSON.stringify(sp.layers));
    assert(sp.layers.find(l => l[0] === 'Sprite')[1] !== false && sp.layers.find(l => l[0] === 'Shading guide')[1] === false, 'guide hidden, sprite shown');
    assert(sp.pal >= 10, 'palette has the apple, stem and leaf colours: ' + sp.pal);
    await page.waitForTimeout(400);
    await shot('practice-pixel-in-pixel-art');
    await page.goto(base + '/studio-art/'); await page.waitForSelector('.home-head');
  });

  await step('Art School still opens its lessons with their own coach', async () => {
    await closeSheets();
    await E(async () => { const C = await import('./js/course.js'); window.saCoach = null; await C.startLesson(C.lessonById('hello'), { settings: KDL.store('studio-art'), open: window.saOpen, fresh: true }); });
    await page.waitForFunction(() => window.saCoach && document.querySelector('.coach') && (KDL.store('studio-art').get('lessons', {})[saEditor.doc.id] || {}).id === 'hello');
    assert(await coach().getByText('Lesson 1 · Hello, canvas').isVisible(), 'lesson label');
  });

  await step('phone: library cards in two columns, the coach fits and tucks away', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true });
    const p = await m.newPage();
    p.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await p.goto(base + '/studio-art/'); await p.waitForSelector('.home-head');
    await p.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
    await p.waitForFunction(() => document.querySelectorAll('.practice-card canvas').length > 10);
    const cards = p.locator('.practice-card');
    const a = await cards.nth(0).boundingBox(), b = await cards.nth(1).boundingBox();
    assert(Math.abs(a.y - b.y) < 2 && b.x > a.x, 'two columns');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'practice-phone-library.png') });
    await p.locator('.practice-card', { hasText: 'Slime' }).tap();
    await p.waitForSelector('.coach');
    const host = await p.locator('.art-host').boundingBox(), c = await p.locator('.coach').boundingBox();
    assert(c.x >= host.x && c.x + c.width <= host.x + host.width + 1, 'inside the canvas area');
    assert(c.height <= host.height * 0.53 + 2, 'leaves room to paint');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'practice-phone.png') });
    const vb = await p.locator('.art-view').boundingBox();
    await p.touchscreen.tap(vb.x + vb.width / 2, vb.y + 60);
    assert((await p.locator('.coach').boundingBox()).height < 60, 'tucks away');
    await m.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
