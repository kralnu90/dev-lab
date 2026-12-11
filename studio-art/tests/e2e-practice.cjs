// Studio Art Practice library end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-practice.cjs
// Home tile → library (3 groups, 17 templates, light picker) → start a sphere → layers (locked line art and light
// on top, hidden locked shading guide, active Colours, Multiply Cast shadow) → bucket fills inside the outline →
// coach buttons (guide on/off, alpha lock, brushes, layers, greyscale) → move the light (guide changes, one undo
// step, remembered) → step remembered after reload → finish → same shape with a new light → every template, every
// light builds with marks on its line art and guide → Art School still works → phone layout. No console errors.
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

  await step('home has a Practice tile; the library shows 3 groups, 17 templates and the light picker', async () => {
    await page.goto(base + '/studio-art/');
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
    const s = sheetEl();
    assert(await s.locator('.unit').count() === 3, 'groups');
    assert(await s.locator('.practice-card').count() === 17, 'templates: ' + await s.locator('.practice-card').count());
    assert(await s.locator('.practice-card canvas').count() === 17, 'every card has a picture');
    assert(await s.locator('.light-row .chip').count() === 5, 'five lights');
    assert(await s.locator('.light-row .chip.on', { hasText: 'Top-left' }).count() === 1, 'top-left by default');
    await shot('practice-library');
    await s.locator('.light-row .chip', { hasText: 'Top-right' }).click();
    assert(await sheetEl().locator('.light-row .chip.on', { hasText: 'Top-right' }).count() === 1, 'light picked');
    await sheetEl().locator('.light-row .chip', { hasText: 'Top-left' }).click();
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
    await sheetEl().locator('.tile', { hasText: /→\s*Right/ }).click();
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
    await sheetEl().locator('.tile', { hasText: 'Top-right' }).click();
    await page.waitForFunction(id => window.saEditor && saEditor.doc.id !== id && document.querySelector('.coach'), oldId);
    assert((await link()).tpl === 'sphere' && (await link()).light === 'tr', JSON.stringify(await link()));
    assert(await coach().locator('h3', { hasText: 'Flat colours' }).isVisible(), 'starts at step 1');
  });

  await step('every template with every light builds, with marks on its outline and guide; every coach button runs', async () => {
    const all = await E(async () => { const m = await import('./js/practice.js'); return { t: m.TEMPLATES.map(t => t.id), l: m.LIGHTS.map(l => l.id) }; });
    assert(all.t.length === 17 && all.l.length === 5);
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
      assert(await alphaSum('Line art') > 1000, id + ': line art has marks');
      assert(await alphaSum('Shading guide') > 5000, id + ': guide has marks');
      if (SHOTS) {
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
