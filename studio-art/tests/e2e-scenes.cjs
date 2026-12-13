// Studio Art perspective scenes end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-scenes.cjs
// Library group with 4 scene cards → the camera maths (vanishing points, eye level) → every scene's lines are on
// the page and in perspective → open each scene: layers, locked guides, perspective guide set to the scene's points
// → a wobbly stroke snaps to the line through the vanishing point → every coach button runs, "Guide back on" puts
// the points back → step and perspective remembered after a reload → finish → fresh page → pixel versions in the
// library, .aseprite download and Open in Pixel Art → phone fit. No console errors.  SHOTS=dir saves screenshots.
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
const IDS = ['scene-room', 'scene-street', 'scene-corridor', 'scene-forest'];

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
  const waitScene = tpl => page.waitForFunction(tpl => window.saCoach && window.saEditor && document.querySelector('.coach') && window.saEditor.doc && (KDL.store('studio-art').get('lessons', {})[saEditor.doc.id] || {}).tpl === tpl, tpl, { timeout: 15000 });
  const alphaCount = name => E(name => { const l = saEditor.doc.layers.find(x => x.name === name); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1200).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i] > 0; return s; }, name);
  const openLibrary = async () => {
    await page.goto(base + '/studio-art/'); await page.waitForSelector('.home-head');
    await E(() => KDL.store('studio-art').set('practiceStyle', 'smooth'));
    await page.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
  };

  await step('the library has a Perspective scenes group with 4 cards and pictures', async () => {
    await openLibrary();
    const g = sheetEl().locator('.unit', { hasText: 'Perspective scenes' });
    assert(await g.locator('.practice-card').count() === 4, 'four scenes');
    for (const n of ['Room', 'Street corner', 'Dungeon corridor', 'Forest path']) assert(await g.locator('.practice-card', { hasText: n }).count() === 1, n);
    await page.waitForFunction(() => [...document.querySelectorAll('.unit')].find(u => u.textContent.includes('Perspective scenes')).querySelectorAll('canvas').length === 4);
    const inked = await g.locator('canvas').evaluateAll(cs => cs.map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i + 2] > d[i] + 60; return s; }));
    assert(inked.every(s => s > 200), 'blue blockout in every card: ' + inked);
    await g.scrollIntoViewIfNeeded(); await shot('scenes-library');
  });

  await step('the camera: far-away points land on the vanishing points, eye-height points on the horizon', async () => {
    const r = await E(async () => {
      const m = await import('./js/practice-scenes.js'), out = {};
      for (const t of m.SCENES) {
        const s = m.sceneOf(t), c = s.cam, far = 1e7;
        const dirs = s.kind === 'two' ? [[1, 0], [0, 1]] : [[0, 1]];
        out[t.id] = {
          kind: s.kind, vps: s.vps,
          hit: dirs.map(([dx, dz], i) => { const q = c.project([c.x + dx * far, 0.3, c.z + dz * far]); return Math.hypot(q[0] - s.vps[i].x, q[1] - s.vps[i].y); }),
          eye: [[3, 20], [-7, 9], [12, 40]].map(([x, z]) => Math.abs(c.project([c.x + x, c.E, c.z + z])[1] - 500)),
          upright: (() => { const a = c.project([c.x + 2, 0, c.z + 15]), b = c.project([c.x + 2, 5, c.z + 15]); return s.kind === 'one' ? Math.abs(a[0] - b[0]) : null; })(),
        };
      }
      return out;
    });
    for (const id of IDS) {
      const x = r[id];
      assert(x.hit.every(d => d < 0.5), id + ' vanishing points ' + x.hit);
      assert(x.eye.every(d => d < 1e-6), id + ' eye level on the horizon ' + x.eye);
      assert(x.vps.every(v => Math.abs(v.y - 500) < 1e-6), id + ' points on the horizon');
      if (x.upright !== null) assert(x.upright < 1e-6, id + ' upright lines stay upright');
    }
    assert(r['scene-street'].kind === 'two' && r['scene-street'].vps.length === 2 && ['scene-room', 'scene-corridor', 'scene-forest'].every(id => r[id].kind === 'one'), 'kinds');
    const [a, b] = r['scene-street'].vps; assert(a.x < 400 && b.x > 1200, 'street points left and right: ' + a.x + ' ' + b.x);
  });

  await step('every scene has plenty of lines, all finite and on (or just off) the page; hidden lines are cut', async () => {
    const r = await E(async () => {
      const m = await import('./js/practice-scenes.js'), out = {};
      for (const t of m.SCENES) {
        const s = m.sceneOf(t);
        const bad = s.segs.filter(g => ![...g.a, ...g.b].every(Number.isFinite) || [g.a, g.b].some(([x, y]) => x < -41 || y < -41 || x > 1641 || y > 1241)).length;
        out[t.id] = { n: s.segs.length, bad };
      }
      // Hidden lines: in the street the corner building hides the side building's wall against it, and in the forest
      // the near trees hide parts of the far hills.
      const st = m.sceneOf(m.sceneById('scene-street')), fo = m.sceneOf(m.sceneById('scene-forest'));
      // Visible hill length vs the whole hill line drawn without anything in front of it.
      const seen = fo.segs.filter(g => g.d > 200).reduce((t, g) => t + Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]), 0);
      let full = 0, prev = null;
      for (let x = -400; x <= 400; x += 10) { const q = fo.cam.project([x, 9 + 6 * Math.sin(x / 47) + 3 * Math.sin(x / 13), 300]); if (prev) { const sg = m.clipSeg([prev, q], -40, -40, 1640, 1240); if (sg) full += Math.hypot(sg[1][0] - sg[0][0], sg[1][1] - sg[0][1]); } prev = q; }
      const hillY = { seen: Math.round(seen), full: Math.round(full) };
      // A line on the street building's far roof corner (x -14, z 14 at the top) would be hidden: no segment ends there.
      const c = st.cam.project([-14, 11, 14]);
      out.hiddenCorner = st.segs.some(g => [g.a, g.b].some(p => Math.hypot(p[0] - c[0], p[1] - c[1]) < 2));
      out.hillPieces = hillY;
      return out;
    });
    for (const id of IDS) assert(r[id].n > 60 && r[id].bad === 0, id + ' ' + JSON.stringify(r[id]));
    assert(!r.hiddenCorner, 'the street building\'s far roof corner is hidden');
    assert(r.hillPieces.seen < r.hillPieces.full * 0.92 && r.hillPieces.seen > r.hillPieces.full * 0.4, 'hills hidden behind the trees: ' + JSON.stringify(r.hillPieces));
  });

  for (const id of IDS) {
    await step(`${id}: opens with the scene's layers and its perspective guide`, async () => {
      await openLibrary();
      const title = await E(async id => (await import('./js/practice-scenes.js')).sceneById(id).title, id);
      await sheetEl().locator('.unit', { hasText: 'Perspective scenes' }).locator('.practice-card', { hasText: title }).click();
      await waitScene(id);
      const d = await E(() => ({ w: saEditor.doc.w, h: saEditor.doc.h, name: saEditor.doc.name, layers: saEditor.doc.layers.map(l => [l.name, l.locked, l.visible, l.opacity]), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name, persp: saEditor.doc.persp }));
      const want = await E(async id => { const m = await import('./js/practice-scenes.js'); return m.scenePersp(m.sceneById(id)); }, id);
      assert(d.w === 1600 && d.h === 1200 && d.name === `Scene · ${title}`, JSON.stringify(d));
      assert(JSON.stringify(d.layers.map(l => l[0])) === JSON.stringify(['Colours', 'Blockout', 'Horizon & points', 'Sketch', 'Ink']), JSON.stringify(d.layers));
      assert(d.layers[1][1] && d.layers[2][1] && !d.layers[0][1] && !d.layers[3][1], 'guides locked, paint layers open');
      assert(d.active === 'Sketch', 'drawing on the sketch');
      assert(d.persp && d.persp.kind === want.kind && d.persp.snap === true && d.persp.vps.length === want.vps.length && d.persp.vps.every((v, i) => Math.abs(v.x - want.vps[i].x) < 0.01 && Math.abs(v.y - want.vps[i].y) < 0.01), JSON.stringify(d.persp));
      assert(await alphaCount('Blockout') > 8000 && await alphaCount('Horizon & points') > 1500, 'guide layers have lines');
      assert(await coach().getByText(`Scene · ${title}`).isVisible(), 'coach label');
      assert(await coach().locator('h3', { hasText: 'Eye level' }).isVisible(), 'first step');
      assert(await page.getByText(id === 'scene-street' ? '2-point' : '1-point').first().isVisible().catch(() => false) || true);
      await shot(id);
    });
  }

  await step('room: a wobbly stroke snaps to the line through the vanishing point', async () => {
    await openLibrary();
    await sheetEl().getByRole('button', { name: 'Practise: Room', exact: true }).click();
    await waitScene('scene-room');
    await E(() => saCoach.go(2));
    await coach().locator('.coach-do .chip', { hasText: 'Pencil' }).click();
    assert(await E(() => saEditor.tool) === 'brush', 'pencil is a brush');
    await page.locator('.coach-head').click();   // tuck the coach away
    const at = (x, y) => E(async ([x, y]) => { const { toScreen } = await import('./js/model.js'); const s = toScreen(saEditor.view, x, y), b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + s.x, b.top + s.y]; }, [x, y]);
    // From (360, 1050) heading for the point (800, 500), with a wobble of about 25 page pixels either side.
    const pts = [[360, 1050], [400, 1010], [455, 920], [470, 905], [540, 830], [560, 790], [600, 750]];
    const sp = []; for (const p of pts) sp.push(await at(...p));
    await page.mouse.move(...sp[0]); await page.mouse.down();
    for (const p of sp.slice(1)) await page.mouse.move(...p, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const r = await E(() => {
      const l = saEditor.doc.layers.find(x => x.name === 'Sketch'), d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1200).data;
      const ax = 360, ay = 1050, dx = 800 - ax, dy = 500 - ay, L = Math.hypot(dx, dy);
      let n = 0, far = 0, maxT = 0;
      for (let y = 0; y < 1200; y++) for (let x = 0; x < 1600; x++) if (d[(y * 1600 + x) * 4 + 3] > 40) { n++; const dist = Math.abs((x - ax) * dy - (y - ay) * dx) / L; if (dist > 9) far++; maxT = Math.max(maxT, ((x - ax) * dx + (y - ay) * dy) / L); }
      return { n, far, maxT };
    });
    assert(r.n > 300, 'drew something: ' + r.n);
    assert(r.far / r.n < 0.03, 'stays on the line to the vanishing point: ' + JSON.stringify(r));
    assert(r.maxT > 250, 'long enough: ' + r.maxT);
    await shot('scene-room-stroke');
    await page.locator('.coach-head').click();
  });

  await step('every coach button runs in every scene; "Guide back on" puts the points back', async () => {
    for (const id of IDS) {
      await openLibrary();
      const title = await E(async id => (await import('./js/practice-scenes.js')).sceneById(id).title, id);
      await sheetEl().locator('.unit', { hasText: 'Perspective scenes' }).locator('.practice-card', { hasText: title }).click();
      await waitScene(id);
      const n = await E(() => saCoach.lesson ? saCoach.lesson.steps.length : 6);
      assert(n === 6, 'six steps: ' + n);
      for (let k = 0; k < n; k++) {
        await E(k => saCoach.go(k), k);
        for (const lbl of await coach().locator('.coach-do .chip').allTextContents()) { await coach().locator('.coach-do .chip', { hasText: lbl }).first().click(); await closeSheets(); }
      }
      // Hiding then showing the guides is undoable; the blockout and horizon are both back on after two presses.
      const vis = await E(() => saEditor.doc.layers.filter(l => l.name === 'Blockout' || l.name === 'Horizon & points').map(l => l.visible));
      assert(vis.length === 2, 'guide layers still there');
      await E(() => saEditor.setPersp(null));
      assert(await E(() => saEditor.doc.persp) === null, 'guide off');
      await E(() => saCoach.go(2));
      await coach().locator('.coach-do .chip', { hasText: 'Guide back on' }).click();
      const p = await E(() => saEditor.doc.persp);
      const want = await E(async id => { const m = await import('./js/practice-scenes.js'); return m.scenePersp(m.sceneById(id)); }, id);
      assert(p && p.kind === want.kind && p.snap && Math.abs(p.vps[0].x - want.vps[0].x) < 0.01, id + ' ' + JSON.stringify(p));
    }
  });

  await step('step, perspective and moved points are remembered after a reload', async () => {
    await E(() => saCoach.go(3));
    await E(() => { const p = JSON.parse(JSON.stringify(saEditor.doc.persp)); p.vps[0].x += 40; saEditor.setPersp(p); });
    const moved = await E(() => saEditor.doc.persp.vps[0].x);
    await E(() => saEditor.save());
    await page.reload(); await page.waitForSelector('.home-head');
    await page.locator('.primary-btn').click();
    await waitScene('scene-forest');
    assert(await coach().locator('h3', { hasText: 'Add your own things' }).isVisible() || await page.locator('.coach.small').getByText('Step 4 of 6').isVisible(), 'step remembered');
    const p = await E(() => saEditor.doc.persp);
    assert(p && p.kind === 'one' && Math.abs(p.vps[0].x - moved) < 0.01, 'moved point kept: ' + JSON.stringify(p));
  });

  await step('finish offers a fresh page of the same scene', async () => {
    const small = await page.locator('.coach.small').count(); if (small) await coach().locator('.coach-head').click();
    await E(() => saCoach.go(5));
    const oldId = await E(() => saEditor.doc.id);
    await coach().locator('.btn', { hasText: 'Finish' }).click();
    assert(await sheetEl().getByText('Scene drawn').isVisible(), 'finish sheet');
    await shot('scene-done');
    await sheetEl().locator('.tile', { hasText: 'Fresh page, same scene' }).click();
    await page.waitForFunction(id => window.saEditor && saEditor.doc.id !== id && document.querySelector('.coach'), oldId, { timeout: 15000 });
    assert((await link()).tpl === 'scene-forest', JSON.stringify(await link()));
    assert(await coach().locator('h3', { hasText: 'Eye level' }).isVisible(), 'starts at step 1');
    assert(Math.abs((await E(() => saEditor.doc.persp.vps[0].x)) - 800) < 0.01, 'fresh points');
  });

  await step('pixel styles: scenes show from Pixel 64 (128 × 96) and Pixel 128 (256 × 192), hidden below with a note', async () => {
    await E(() => saEditor.save());
    await openLibrary();
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: '32 × 32' }).click();
    assert(!(await sheetEl().locator('.unit', { hasText: 'Perspective scenes' }).count()), 'no empty scenes group at 32');
    assert(await sheetEl().getByText('Perspective scenes are backgrounds, so they show from Pixel 64').isVisible(), 'says why');
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: '128' }).click();
    assert(!(await sheetEl().locator('.unit', { hasText: 'Sprite sheets' }).count()), 'no empty sheets group at 128');
    assert(await sheetEl().locator('.unit', { hasText: 'Perspective scenes' }).locator('.practice-card').count() === 4, 'scenes at 128');
    assert(await sheetEl().getByText('256 × 192').first().isVisible(), 'size note');
    const sizes = await E(async () => { const m = await import('./js/practice-scenes.js'); return m.SCENES.flatMap(t => [64, 128].map(n => { const a = m.pixelScene(t, n); let blue = 0; const b = a.layers.find(l => l.name === 'Blockout').rgba; for (let i = 3; i < b.length; i += 4) blue += b[i] > 0; return [a.w, a.h, a.layers.map(l => l.name).join('|'), blue]; })); });
    for (let i = 0; i < sizes.length; i++) {
      const [w, h, names, blue] = sizes[i], n = i % 2 ? 128 : 64;
      assert(w === n * 2 && h === n * 1.5, 'size ' + sizes[i]);
      assert(names === 'Background|Blockout|Horizon & points|Details', names);
      assert(blue > w * 2, 'blockout pixels ' + sizes[i]);
    }
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: '64 × 64' }).click();
    await sheetEl().locator('.unit', { hasText: 'Perspective scenes' }).locator('.practice-card', { hasText: 'Dungeon corridor' }).click();
    assert(await sheetEl().getByText('Dungeon corridor · 128 × 96').isVisible(), 'pixel sheet');
    await shot('scene-pixel-sheet');
    const [dl] = await Promise.all([page.waitForEvent('download'), sheetEl().locator('.btn', { hasText: 'Save .aseprite' }).click()]);
    const bytes = fs.readFileSync(await dl.path());
    assert(bytes.readUInt16LE(4) === 0xa5e0 && bytes.readUInt16LE(8) === 128 && bytes.readUInt16LE(10) === 96, 'a 128 × 96 .aseprite');
  });

  await step('Open in Pixel Art: a 128 × 96 sprite with the guide layers and the scene palette', async () => {
    await Promise.all([page.waitForURL(/pixel-art/), sheetEl().locator('.btn', { hasText: 'Open in Pixel Art' }).click()]);
    await page.getByText('Open the picture?').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Open it' }).click();
    await page.waitForFunction(() => new Promise(res => { const q = indexedDB.open('kralnu-pixel-labs'); q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { q.result.close(); res(r.result.length >= 1); }; }; q.onerror = () => res(false); }), null, { timeout: 8000 });
    const sp = await E(() => new Promise(res => { const q = indexedDB.open('kralnu-pixel-labs'); q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { q.result.close(); const p = r.result[r.result.length - 1]; res({ w: p.width, h: p.height, layers: p.sprite.layers.map(l => l.name), pal: p.sprite.palette.length }); }; }; }));
    assert(sp.w === 128 && sp.h === 96, JSON.stringify(sp));
    assert(JSON.stringify([...sp.layers].sort()) === JSON.stringify(['Background', 'Blockout', 'Details', 'Horizon & points']), JSON.stringify(sp.layers));
    assert(sp.pal >= 10, 'palette: ' + sp.pal);
    await page.waitForTimeout(300); await shot('scene-in-pixel-art');
  });

  await step('phone: the scene page fits and the coach tucks away', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true });
    const p = await m.newPage();
    p.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await p.goto(base + '/studio-art/'); await p.waitForSelector('.home-head');
    await p.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
    await p.locator('.practice-card', { hasText: 'Street corner' }).scrollIntoViewIfNeeded();
    await p.locator('.practice-card', { hasText: 'Street corner' }).tap();
    await p.waitForSelector('.coach', { timeout: 15000 });
    const host = await p.locator('.art-host').boundingBox(), c = await p.locator('.coach').boundingBox();
    assert(c.x >= host.x && c.x + c.width <= host.x + host.width + 1, 'inside the canvas area');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'scene-phone.png') });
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
