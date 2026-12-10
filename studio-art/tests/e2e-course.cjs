// Studio Art Art School end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-course.cjs
// Home tile → Art School screen → start lesson 1 → layers (locked guide, active drawing layer) → coach steps,
// buttons (brush, eraser, layers, hide guide), collapse and remember step after reload → finish marks it done →
// every lesson and the warm-up build their painting, have a guide with marks on it, and every coach button runs →
// carry on / fresh page → handbook and idea → bucket fills inside a guide box → phone layout. No console errors.
// SHOTS=dir saves screenshots (every lesson's guide too).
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
  const waitLesson = id => page.waitForFunction(id => window.saCoach && window.saEditor && JSON.parse(localStorage.getItem('kdl-studio-art') || '{}') && document.querySelector('.coach') && window.saEditor.doc && (KDL.store('studio-art').get('lessons', {})[saEditor.doc.id] || {}).id === id, id, { timeout: 15000 });
  const alphaSum = name => E(name => { const l = saEditor.doc.layers.find(x => x.name === name); const c = saEditor.painter.canvasOf(l.id); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 3; i < d.length; i += 16) s += d[i]; return s; }, name);

  await step('home has an Art School tile and a hint for beginners', async () => {
    await page.goto(base + '/studio-art/');
    await page.waitForSelector('.home-head');
    assert(await page.locator('.home-tiles .tile', { hasText: 'Art School' }).isVisible());
    assert(await page.getByText('Never drawn before?').isVisible(), 'beginner hint on an empty home');
    await shot('course-home');
  });

  await step('Art School screen: progress, start button, 5 units, 17 lessons', async () => {
    await page.locator('.home-tiles .tile', { hasText: 'Art School' }).click();
    const s = sheetEl();
    assert(await s.getByText('0 of 17 lessons done').isVisible());
    assert(await s.locator('.primary-btn', { hasText: 'Start here' }).isVisible());
    assert(await s.locator('.unit').count() === 5, 'units');
    assert(await s.locator('.lesson-row').count() === 17, 'lessons');
    await shot('course-school');
    await s.locator('.lesson-row').first().click();
    assert(await sheetEl().getByText('You\'ll learn').isVisible(), 'lesson details');
    await sheetEl().locator('.btn', { hasText: 'Start lesson' }).click();
    await waitLesson('hello');
  });

  await step('lesson 1 painting: locked guide under an active drawing layer, coach shows step 1', async () => {
    const info = await E(() => ({ name: saEditor.doc.name, layers: saEditor.doc.layers.map(l => [l.name, l.locked, l.opacity]), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name, w: saEditor.doc.w }));
    assert(info.name === 'Lesson 1 · Hello, canvas', info.name);
    assert(info.layers[0][0] === 'Guide' && info.layers[0][1] === true && info.layers[0][2] < 1, JSON.stringify(info.layers));
    assert(info.active === 'Your drawing', info.active);
    assert(await alphaSum('Guide') > 1000, 'guide has marks');
    assert(await coach().locator('h3', { hasText: 'Welcome to Art School' }).isVisible());
    assert(await coach().getByText('1 / 7').isVisible());
    await shot('course-lesson1');
  });

  await step('coach buttons set up the tools; Next and Back move through steps', async () => {
    await E(() => saEditor.setBrush('marker'));
    await coach().locator('.chip', { hasText: 'Give me a pencil' }).click();
    assert(await E(() => saEditor.tool) === 'brush' && await E(() => saEditor.settings.get('brush')) === 'pencil', 'pencil');
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await coach().locator('.btn', { hasText: 'Next' }).click();
    await coach().locator('.btn', { hasText: 'Next' }).click();
    assert(await coach().locator('h3', { hasText: 'Rub some out' }).isVisible());
    await coach().locator('.chip', { hasText: 'Eraser' }).click();
    assert(await E(() => saEditor.tool) === 'eraser', 'eraser');
    await coach().locator('.chip', { hasText: 'Show me where' }).click();
    assert(await page.locator('.toolbar [data-tool=eraser].coach-glow').count() === 1, 'eraser button glows');
    await coach().locator('.btn', { hasText: 'Back' }).click();
    assert(await coach().locator('h3', { hasText: 'Zoom and move' }).isVisible());
  });

  await step('collapse, and the step is remembered after a reload', async () => {
    await coach().locator('.coach-head').click();
    assert(await page.locator('.coach.small').isVisible() && !(await coach().locator('.coach-body').count()), 'collapsed');
    await page.reload(); await page.waitForSelector('.home-head');
    await page.locator('.primary-btn').click();
    await waitLesson('hello');
    assert(await page.locator('.coach.small').getByText('Step 4 of 7').isVisible(), 'remembered step and collapsed');
    await coach().locator('.coach-head').click();
    assert(await coach().locator('h3', { hasText: 'Zoom and move' }).isVisible());
  });

  await step('last step hides the guide via its button, Finish marks the lesson done and offers the next', async () => {
    await E(() => saCoach.go(6));
    await coach().locator('.chip', { hasText: 'Open Layers' }).click();
    await closeSheets();
    await coach().locator('.btn', { hasText: 'Finish' }).click();
    assert(await sheetEl().getByText('Lesson complete').isVisible());
    assert(await sheetEl().getByText('1 of 17 lessons done').isVisible());
    assert(await E(() => !!KDL.store('studio-art').get('course', {}).done.hello), 'saved as done');
    await shot('course-done');
    await sheetEl().locator('.tile', { hasText: 'Next: Confident lines' }).click();
    await waitLesson('lines');
    assert(await coach().locator('h3', { hasText: 'The secret of a good line' }).isVisible());
  });

  await step('every lesson builds its painting, its guide has marks, and every coach button runs', async () => {
    const ids = await E(async () => (await import('./js/course.js')).LESSONS.map(l => l.id));
    assert(ids.length === 17, 'lesson count');
    for (const id of ids) {
      await closeSheets();
      await E(async id => { const C = await import('./js/course.js'); window.saCoach = null; await C.startLesson(C.lessonById(id), { settings: KDL.store('studio-art'), open: window.saOpen, fresh: true }); }, id);
      await waitLesson(id);
      const guideName = await E(() => saEditor.doc.layers.find(l => l.locked && l.name !== 'Example' && l.name !== 'Example (peek)').name);
      assert(await alphaSum(guideName) > 1000, id + ': guide has marks');
      if (SHOTS) {
        await E(() => saEditor.fit());
        await page.locator('.coach-head').click(); // tuck the coach away for a clear picture of the guide
        await page.waitForTimeout(150);
        await shot('guide-' + id);
        await page.locator('.coach-head').click();
      }
      const n = await E(() => saCoach.el && document.querySelectorAll('.coach-dots span').length);
      for (let k = 0; k < n; k++) {
        await E(k => saCoach.go(k), k);
        const chips = coach().locator('.coach-do .chip:not(.ghost)');
        const c = await chips.count();
        for (let j = 0; j < c; j++) { await chips.nth(j).click(); await closeSheets(); }
      }
      assert(!errors.length, id + ': ' + errors.join('\n'));
    }
  });

  await step('the warm-up makes a page that is different each day', async () => {
    const [a, b] = await E(async () => { const C = await import('./js/course.js'); return [C.warmupLesson(100), C.warmupLesson(101)].map(l => l.seed); });
    assert(a !== b);
    await closeSheets();
    await E(async () => { const C = await import('./js/course.js'); await C.startLesson(C.warmupLesson(), { settings: KDL.store('studio-art'), open: window.saOpen }); });
    await waitLesson('warmup');
    assert((await E(() => saEditor.doc.name)).startsWith('Warm-up'));
    assert(await alphaSum('Guide') > 1000);
  });

  await step('starting a lesson you began before asks: carry on or fresh page', async () => {
    await page.locator('.ts-top .icon-btn[aria-label=Home]').click();
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'Art School' }).click();
    await sheetEl().locator('.lesson-row', { hasText: 'Hello, canvas' }).click();
    await sheetEl().locator('.btn', { hasText: 'Start lesson' }).click();
    await sheetEl().locator('.btn', { hasText: 'Carry on' }).click();
    await waitLesson('hello');
    assert(await E(() => saEditor.doc.layers.length) === 2);
  });

  await step('bucket fill stays inside a guide box (values lesson)', async () => {
    await closeSheets();
    await E(async () => { const C = await import('./js/course.js'); await C.startLesson(C.lessonById('values'), { settings: KDL.store('studio-art'), open: window.saOpen, fresh: true }); });
    await waitLesson('values');
    await E(() => { saEditor.setShapeMode('bucket'); saEditor.setColor('#808080'); });
    const [x, y] = await E(async () => { const { toScreen } = await import('./js/model.js'); const s = toScreen(saEditor.view, 165, 245), b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + s.x, b.top + s.y]; });
    await page.locator('.coach-head').click(); // out of the way
    await page.mouse.click(x, y);
    await page.waitForTimeout(200);
    const inside = await E(() => [...saEditor.painter.canvasOf().getContext('2d').getImageData(165, 245, 1, 1).data]);
    const outside = await E(() => [...saEditor.painter.canvasOf().getContext('2d').getImageData(370, 245, 1, 1).data]);
    assert(inside[3] === 255 && Math.abs(inside[0] - 128) < 4, 'box filled ' + inside);
    assert(outside[3] === 0, 'next box untouched ' + outside);
  });

  await step('handbook and today\'s idea open', async () => {
    await page.locator('.ts-top .icon-btn[aria-label=Home]').click();
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'Art School' }).click();
    await sheetEl().locator('.tile', { hasText: 'Handbook' }).click();
    assert(await sheetEl().locator('details.hb-sec').count() >= 6);
    assert(await sheetEl().locator('details[open] summary', { hasText: 'Read this first' }).isVisible());
    await shot('course-handbook');
    await sheetEl().locator('.sheet-head .icon-btn').click();
    await sheetEl().locator('.tile', { hasText: 'Today\'s idea' }).click();
    assert(await sheetEl().locator('.idea-big').isVisible());
    await closeSheets();
  });

  await step('phone: the coach fits and can be tucked away', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true });
    const p = await m.newPage();
    p.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await p.goto(base + '/studio-art/'); await p.waitForSelector('.home-head');
    await p.locator('.home-tiles .tile', { hasText: 'Art School' }).click();
    await p.locator('.primary-btn', { hasText: 'Start here' }).click();
    await p.waitForSelector('.coach');
    const host = await p.locator('.art-host').boundingBox(), c = await p.locator('.coach').boundingBox();
    assert(c.x >= host.x && c.x + c.width <= host.x + host.width + 1 && c.y >= host.y - 1, 'inside the canvas area');
    assert(c.height <= host.height * 0.53 + 2, 'leaves room to draw: ' + c.height + ' of ' + host.height);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'course-phone.png') });
    const vb = await p.locator('.art-view').boundingBox();
    await p.touchscreen.tap(vb.x + vb.width / 2, vb.y + 60);
    const c2 = await p.locator('.coach').boundingBox();
    assert(c2.height < 60, 'tucks itself away when you start drawing');
    await p.locator('.coach-head').tap();
    assert((await p.locator('.coach').boundingBox()).height > 150, 'tap brings it back');
    await p.locator('.coach-head').tap();
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'course-phone-small.png') });
    await m.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
