// The Yard, end to end (Playwright + Chromium):  node shared/tests/yard-e2e.cjs
// Draw in the real Pixel Art -> Export -> Send to Yard -> it's on the main menu -> tap, drag, panel, off switch;
// then the menu's layout on small phones both ways up, a big phone, a tablet and a laptop.
// SHOTS=dir saves screenshots; CHROME=/path/to/chrome.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..'), SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const serve = () => new Promise(res => { const s = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0, () => res(s)); });
let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n     ' + (e && e.stack || e)); } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

(async () => {
  const srv = await serve(), base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage(), errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e)));
  const shot = async n => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
  const peek = () => page.evaluate(() => window.kdlYard.peek());
  const home = async () => { await page.goto(base + '/'); await page.waitForFunction(() => window.kdlYard); await page.evaluate(() => window.kdlYard.ready); };

  await step('a fresh Yard has the starter pieces and nothing of yours', async () => {
    await home(); const a = (await peek()).actors; assert(a.length === 5 && a.every(x => x.id.startsWith('s:')));
  });
  await step('Pixel Art: draw a chest with an "open" tag, Export → Send to Yard', async () => {
    await page.goto(`${base}/pixel-art/?e2e`);
    await page.locator('button', { hasText: 'New sprite' }).first().click();
    await page.locator('.template', { hasText: '32×32 Sprite' }).click();
    await page.locator('button', { hasText: 'Create sprite' }).click();
    await page.waitForFunction(() => globalThis.__pixelEditor);
    await page.evaluate(() => {
      const { ed } = globalThis.__pixelEditor; ed.addFrame(false); ed.addFrame(false);
      ed.sprite.frames.forEach((f, i) => { ed.setFrame(f.id); for (let y = 12 - i * 3; y < 24; y++) for (let x = 8; x < 24; x++) ed.activeCel[y * 32 + x] = y < 16 ? 0xff2a6bc9 : 0xff1f4a8c; ed.setFrameDuration(120); });
      ed.setFrame(ed.sprite.frames[0].id); ed.addTag('open', 1, 2); ed.sprite.name = 'Chest'; ed.emit('commit');
    });
    await page.waitForTimeout(1500);
    await page.locator('button[title="Menu"], button[aria-label="Menu"], button[title="Sprite menu"], button[aria-label="Sprite menu"]').first().click();
    await page.locator('.panel button', { hasText: 'Export' }).click();
    await page.locator('.export-row', { hasText: 'Send to Yard' }).click();
    await page.waitForTimeout(250); await shot('pixel-art-send');
    await page.locator('.panel .btn', { hasText: 'Send to Yard' }).click();
    const items = await page.evaluate(() => JSON.parse(localStorage.getItem('kdl:yard:items')));
    assert(items.length === 1 && items[0].name === 'Chest' && items[0].move === 'stay', JSON.stringify(items));
  });
  const mine = async () => (await peek()).actors.find(a => !a.id.startsWith('s:'));
  await step('it is in the Yard, trimmed and standing on the ground', async () => {
    await home(); const c = await mine(), L = await peek(); assert(c, 'there');
    assert(Math.round(c.width / L.dot) === 16 && Math.round(c.height / L.dot) === 18, `${c.width / L.dot}x${c.height / L.dot}`); assert(c.frame === 0);
  });
  await step('drag moves it and it stays there; a tap opens it', async () => {
    await page.evaluate(() => { const k = 'kdl:yard:items', l = JSON.parse(localStorage.getItem(k)); l[0].x = 0.5; l[0].z = 1; localStorage.setItem(k, JSON.stringify(l)); });
    await home(); let c = await mine(); const x = c.left + c.width / 2, y = c.top + c.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 120, y, { steps: 6 }); await page.mouse.up();
    const moved = (await mine()).pos; assert(Math.abs(moved - (0.5 - 120 / 1100)) < 0.02, String(moved));
    await home(); c = await mine(); assert(Math.abs(c.pos - moved) < 0.001, 'remembered');
    await page.mouse.click(c.left + c.width / 2, c.top + c.height / 2);
    await page.waitForFunction(() => window.kdlYard.peek().actors.find(a => !a.id.startsWith('s:')).frame === 2);
  });
  await step('the signpost opens the panel; "only at night" hides it by day; take out; switch off and on', async () => {
    const s = (await peek()).actors.find(a => a.id === 's:sign');
    await page.mouse.click(s.left + s.width / 2, s.top + s.height / 2);
    await page.locator('#yardPanel .yard-item', { hasText: 'Chest' }).waitFor(); await shot('panel');
    const t = (await peek()).t; await page.waitForTimeout(700); assert((await peek()).t === t, 'paused under a panel');
    await page.locator('.yard-item button[title="Only at night"]').click();
    await page.waitForFunction(() => { const p = window.kdlYard.peek(); return p.actors.find(a => !a.id.startsWith('s:')).shown === p.night; });
    await page.locator('.yard-item select').selectOption('hop');
    assert(await page.evaluate(() => { const i = JSON.parse(localStorage.getItem('kdl:yard:items'))[0]; return i.night && i.move === 'hop'; }));
    await page.locator('.yard-item button[title="Take out of the Yard"]').click();
    await page.waitForFunction(() => window.kdlYard.peek().actors.length === 5);
    await page.locator('#yardOn').uncheck(); assert(!(await page.locator('#yard').isVisible())); assert(await page.evaluate(() => !window.kdlYard));
    await page.locator('#yardOn').check(); await page.waitForFunction(() => window.kdlYard);
  });

  const SIZES = [['phone-tiny', 320, 568, 2], ['phone-tiny-side', 568, 320, 2], ['phone-small', 360, 640, 3], ['phone-small-side', 640, 360, 3], ['pixel10', 412, 915, 2.625], ['pixel10-side', 915, 412, 2.625], ['tablet', 800, 1280, 1.5], ['laptop', 1920, 1010, 1]];
  for (const [name, width, height, dpr] of SIZES) await step(`${name} ${width}×${height}: fits with no scrolling, cards readable, the Yard clear of them`, async () => {
    for (const hour of height > 900 || name === 'phone-small-side' ? [1, 9, 13] : [13]) {
      const c2 = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: width < 1000, serviceWorkers: 'block' });
      const p = await c2.newPage(); p.on('pageerror', e => errors.push(String(e)));
      await p.clock.install({ time: new Date(2026, 11, 17, hour, 11) });
      await p.goto(base + '/'); await p.waitForFunction(() => window.kdlYard); await p.evaluate(() => window.kdlYard.ready); await p.clock.runFor(1500);
      const r = await p.evaluate(() => { const d = document.documentElement, tiles = [...document.querySelectorAll('#toolGrid .tile')].map(t => { const b = t.getBoundingClientRect(); return { l: b.left, r: b.right, b: b.bottom, h: b.height, w: b.width, over: t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1 }; }); return { sw: d.scrollWidth, sh: Math.max(d.scrollHeight, document.body.scrollHeight), tiles, y: window.kdlYard.peek() }; });
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}-${hour}h.png`) });
      const low = Math.max(...r.tiles.map(t => t.b));
      assert(r.sw <= width && r.sh <= height, `scrolls: ${r.sw}×${r.sh}`);
      assert(r.tiles.every(t => !t.over && t.l >= 0 && t.r <= width && t.h >= 44 && t.w >= 44), 'cards ' + JSON.stringify(r.tiles[2]));
      const bad = r.y.actors.filter(a => a.top < low || a.left < -1 || a.left + a.width > width + r.y.dot || a.top + a.height > height + 1);
      assert(!bad.length, `cards end at ${low}: ` + JSON.stringify(bad));
      await c2.close();
    }
  });
  await step('turning the phone while it is open re-fits the Yard', async () => {
    await page.setViewportSize({ width: 360, height: 640 }); await page.waitForTimeout(200); const a = await peek();
    await page.setViewportSize({ width: 640, height: 360 }); await page.waitForTimeout(200); const b = await peek();
    assert(Math.abs(a.W * a.dot - 360) <= a.dot && Math.abs(b.W * b.dot - 640) <= b.dot && Math.abs(b.H * b.dot - 360) <= b.dot, JSON.stringify([a.W, b.W, b.H]));
  });
  // ---- the other tools' part: real work saved through each tool's own code
  await step('make a map, two paintings, a sound, a loop and a song in their tools', async () => {
    await page.setViewportSize({ width: 1100, height: 820 });
    await page.goto(base + '/tileset-creator/'); await page.waitForTimeout(300);
    await page.evaluate(async () => {
      const M = await import('/tileset-creator/js/model.js'), S = await import('/tileset-creator/js/starter.js'), D = await import('/tileset-creator/js/storage.js');
      const p = M.createProject({ name: 'Green hills', tileW: 16, tileH: 16 }); S.addStarterContent(p); await D.saveProject(p, '');
    });
    await page.goto(base + '/studio-art/'); await page.waitForTimeout(300);
    await page.evaluate(async () => {
      const M = await import('/studio-art/js/model.js'), D = await import('/studio-art/js/storage.js');
      const save = async (name, paper, draw) => { const p = M.newPainting({ name, w: 1280, h: 720, paper }); const c = document.createElement('canvas'); c.width = 1280; c.height = 720; draw(c.getContext('2d')); p.layers[0].data = await new Promise(r => c.toBlob(r)); await D.savePainting(p, p.layers[0].data); };
      await save('Desert dusk', '#f4b27a', g => { const k = g.createLinearGradient(0, 0, 0, 720); k.addColorStop(0, '#6a4c93'); k.addColorStop(1, '#ffb36b'); g.fillStyle = k; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#8f4a3c'; g.beginPath(); g.moveTo(0, 720); for (const [x, y] of [[0, 430], [220, 420], [300, 560], [560, 580], [640, 360], [900, 350], [980, 540], [1280, 500], [1280, 720]]) g.lineTo(x, y); g.fill(); });
      await save('City line', null, g => { g.fillStyle = '#39406b'; for (let i = 0; i < 16; i++) g.fillRect(i * 80, 720 - 180 - ((i * 137) % 340), 74, 720); });
    });
    await page.goto(base + '/sound-lab/'); await page.waitForTimeout(300);
    await page.evaluate(async () => {
      const M = await import('/sound-lab/js/model.js'), L = await import('/sound-lab/js/loop.js'), D = await import('/sound-lab/js/storage.js');
      await D.saveSound(M.newSynth({ wave: 'square', freq: 600 }, { name: 'Boing' })); await D.saveSound(M.newLoop(L.fromTemplate(L.TEMPLATES[0].id), { name: 'Beat one' }));
    });
    await page.goto(base + '/audio-lab/'); await page.waitForTimeout(800);
    await page.evaluate(async () => { const S = await import('/audio-lab/js/storage/samples.js'); const ch = new Float32Array(44100 * 6).map((_, i) => Math.sin(i / 30) * 0.2); await S.saveChannels([ch], 44100, { name: 'Yard theme', tags: ['bounce'], licence: {}, origin: 'bounce' }); });
    await page.goto(`${base}/pixel-art/`); await page.evaluate(() => { // put the chest from before back in the Yard
      return new Promise((res, rej) => { const q = indexedDB.open('kralnu-pixel-labs'); q.onerror = rej; q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { localStorage.setItem('kdl:yard:items', JSON.stringify([{ id: r.result[0].id, name: 'Chest', move: 'stay', x: 0.62, z: 0.1 }])); q.result.close(); res(); }; }; }); });
    await home(); assert(await mine(), 'chest is back');
  });
  const panel = async () => { if (!(await page.locator('#yardPanel').isVisible())) { await page.locator('#settingsBtn').click(); await page.locator('#yardBtn').click(); } };
  const opt = t => page.locator('.yard-option', { hasText: t });
  await step('Ground: pick a map, a surface tile and the one underneath', async () => {
    await panel(); await page.locator('#yardGround').click(); await opt('Green hills').click();
    await page.locator('.yard-tiles button').nth(1).click(); await page.locator('.yard-tiles button').nth(2).click(); await page.waitForTimeout(150); await shot('pick-tiles');
    await page.locator('.yard-tabs button', { hasText: 'Done' }).click();
    await page.waitForFunction(() => window.kdlYard.peek().scene.tiles);
    const g = await page.evaluate(() => JSON.parse(localStorage.getItem('kdl:yard:settings')).ground); assert(g.top === 1 && g.under === 2, JSON.stringify(g));
  });
  await step('Backdrop: see-through, then on paper', async () => {
    await page.locator('#yardBackdrop').click(); await opt('City line').click(); await page.waitForFunction(() => window.kdlYard.peek().scene.painting === 'clear');
    await page.locator('#yardPanel [data-close]').click(); await page.waitForTimeout(400); await shot('scene-city'); await panel();
    await page.locator('#yardBackdrop').click(); await opt('Desert dusk').click(); await page.waitForFunction(() => window.kdlYard.peek().scene.painting === 'solid');
  });
  await step('Sound: pick one for the chest, it plays on a tap; volume 0 keeps it quiet', async () => {
    await page.locator('.yard-item button[title="Sound when tapped"]').click();
    await opt('Boing').click(); await page.waitForFunction(() => window.kdlYard.peek().played === 1); await shot('pick-sound');
    await page.locator('#yardPickBack').click(); await page.locator('#yardPanel [data-close]').click();
    const poke = async () => { const c = await mine(); await page.mouse.click(c.left + c.width / 2, c.top + c.height / 2); await page.waitForTimeout(400); };
    await poke(); assert((await peek()).played === 2, 'played');
    await page.evaluate(() => KDL.saveSettings({ ...KDL.getSettings(), uiVolume: 0 })); await poke(); assert((await peek()).played === 2, 'quiet');
    await page.evaluate(() => KDL.saveSettings({ ...KDL.getSettings(), uiVolume: 0.6 }));
  });
  await step('Radio: off at the start, a tap plays it, another stops it, off again after a reload', async () => {
    await panel(); await page.locator('#yardRadio').click(); await opt('Beat one').waitFor(); await shot('pick-radio'); await opt('Yard theme').click(); await page.locator('#yardPanel [data-close]').click();
    await page.waitForFunction(() => window.kdlYard.peek().actors.some(a => a.id === 's:radio')); assert(!(await peek()).radio);
    const tap = async () => { const r = (await peek()).actors.find(a => a.id === 's:radio'); await page.mouse.click(r.left + r.width / 2, r.top + r.height / 2); };
    await tap(); await page.waitForFunction(() => window.kdlYard.peek().radio); await page.waitForTimeout(900); await shot('scene-radio');
    await tap(); await page.waitForFunction(() => !window.kdlYard.peek().radio);
    await tap(); await page.waitForFunction(() => window.kdlYard.peek().radio); await home(); assert(!(await peek()).radio, 'off after a reload');
  });
  for (const [name, width, height] of SIZES) await step(`with tiles, a painting and the radio: ${name}`, async () => {
    await page.setViewportSize({ width, height }); await home(); await page.waitForTimeout(250); await shot('own-' + name);
    const low = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#toolGrid .tile')].map(t => t.getBoundingClientRect().bottom))), y = await peek();
    const bad = y.actors.filter(a => a.top < low || a.left < -1 || a.left + a.width > width + y.dot || a.top + a.height > height + 1); assert(!bad.length, JSON.stringify(bad));
    assert(y.scene.tiles && y.scene.painting === 'solid');
    if (width < 700) { await panel(); await page.waitForTimeout(100); const over = await page.evaluate(() => { const s = document.querySelector('#yardPanel .sheet'); return s.scrollWidth - s.clientWidth; }); await shot('panel-' + name); assert(over <= 0, 'panel too wide by ' + over); }
  });
  await step('work deleted from its tool: the Yard falls back to its own', async () => {
    await page.evaluate(() => { const k = 'kdl:yard:settings', s = JSON.parse(localStorage.getItem(k)); s.ground.id = s.backdrop.id = 'gone'; localStorage.setItem(k, JSON.stringify(s)); });
    await home(); const y = await peek(); assert(!y.scene.tiles && !y.scene.painting && y.actors.length === 7, JSON.stringify(y.scene));
  });
  await step('no errors in the console', async () => assert(!errors.length, errors.join('\n')));
  console.log(`${passed} passed, ${failed} failed`);
  await browser.close(); srv.close(); process.exit(failed ? 1 : 0);
})();
