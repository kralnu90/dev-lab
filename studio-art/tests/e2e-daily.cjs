// Studio Art daily challenge end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-daily.cjs
// Day numbers and midnight → built-in challenges (pool, outlines, palettes) → pasted brief is read (title, size,
// palette, focus, light, subject, outline) → Home tile shows the day → paste a brief → Start in Pixel Art (sprite
// named after the day with the palette, outline on the Sprite layer) → Submit finds it, makes the image, one go
// only, downloads "Day N - Title.png" → log score and lesson → history, streak, add a past day → phone. No errors.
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
const BRIEF = `🎨 Day 12 – "Tea Break"
Size: 16x16
Subject: a mug of tea with a handle and a wisp of steam (side-ish view)
Palette: #2a1f2b #8b8597 #d9d3c7 #fdf9f0 #6b3e26 #b8723f
Focus: cylinder shading in vertical bands
Light comes from the left.`;

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, hasTouch: true, acceptDownloads: true });
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const sheetEl = () => page.locator('.ts-overlay').last();
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  await page.goto(base + '/studio-art/'); await page.waitForSelector('.home-head');

  await step('day numbers: 30 Nov 2026 is Day 1, 11 Dec is Day 12, across the clock change; time to midnight', async () => {
    const r = await E(async () => { const d = await import('./js/daily.js'); return [d.dayNumber(new Date(2026, 10, 30, 9)), d.dayNumber(new Date(2026, 11, 11, 23, 59)), d.dayNumber(new Date(2027, 2, 29, 0, 30)) - d.dayNumber(new Date(2027, 2, 27, 12)), d.msToMidnight(new Date(2026, 11, 11, 22, 0)), d.dateOfDay(12).getDate()]; });
    assert(r[0] === 1 && r[1] === 12 && r[2] === 2 && r[3] === 2 * 3600000 && r[4] === 11, JSON.stringify(r));
  });

  await step('built-in challenges: a pool of 30, all different, each with a palette and focus; character and gem ones have outlines that exist', async () => {
    const r = await E(async () => { const d = await import('./js/daily.js'), p = await import('./js/practice.js'); const list = Array.from({ length: d.POOL_SIZE }, (_, i) => d.builtIn(13 + i)); return { n: d.POOL_SIZE, titles: new Set(list.map(x => x.title)).size, bad: list.filter(x => x.palette.length < 4 || !x.focus || !x.subject || ![16, 32].includes(x.size) || (x.outline && !p.templateById(x.outline))).map(x => x.title), outlines: list.filter(x => x.outline).map(x => x.outline), wrap: d.builtIn(13).title === d.builtIn(13 + d.POOL_SIZE).title }; });
    assert(r.n === 30 && r.titles === 30 && !r.bad.length && r.wrap, JSON.stringify(r));
    for (const id of ['frog', 'bat', 'cat', 'chick', 'knight', 'mat-gem']) assert(r.outlines.includes(id), 'outline for ' + id);
  });

  await step('a pasted brief is read: title, size, palette, focus, light, subject; outline matched by name', async () => {
    const r = await E(async (t) => { const d = await import('./js/daily.js'); return [d.parseBrief(t), d.parseBrief('Day 15: Frog Friend (outline provided)\n32×32, colours #142414 #2f6b3a #6cc24a. Focus: big eyes.'), d.parseBrief('just draw something nice')]; }, BRIEF);
    const a = r[0];
    assert(a.day === 12 && a.title === 'Tea Break' && a.w === 16 && a.h === 16 && a.palette.length === 6 && a.palette[0] === '#2a1f2b', JSON.stringify(a));
    assert(a.focus === 'cylinder shading in vertical bands' && a.light === 'left' && /mug of tea/.test(a.subject), JSON.stringify(a));
    assert(r[1].title === 'Frog Friend' && r[1].size === 32 && r[1].outline === 'frog' && r[1].palette.length === 3 && r[1].focus === 'big eyes', JSON.stringify(r[1]));
    assert(r[2].palette.length === 0 && r[2].size === 16 && r[2].title, JSON.stringify(r[2]));
  });

  await step('Home shows today\'s day with a "to do" dot; the daily screen shows the built-in challenge and time left', async () => {
    const day = await E(async () => (await import('./js/daily.js')).dayNumber());
    assert(await page.locator('.daily-tile.due', { hasText: `Day ${day}` }).isVisible(), 'tile');
    await page.locator('.daily-tile').click();
    const s = sheetEl();
    assert(await s.getByText(`Day ${day}`).first().isVisible() && await s.locator('.daily-left').isVisible() && await s.getByText('Built-in').isVisible(), 'card');
    assert(await s.locator('.daily-pal .cp-sw').count() >= 4, 'palette shown');
    await shot('daily-builtin');
  });

  await step('paste today\'s brief: preview, then it becomes today\'s challenge (with the built-in one as a bonus)', async () => {
    await sheetEl().locator('.tile', { hasText: "Paste today's brief" }).click();
    await sheetEl().locator('.daily-paste').fill(BRIEF);
    const s = sheetEl();
    assert(await s.getByText('Tea Break').isVisible() && await s.locator('.daily-pal .cp-sw').count() === 6 && !(await s.getByText('null', { exact: true }).count()), 'preview');
    assert(await s.locator('.btn', { hasText: 'Paste and start in Pixel Art' }).isVisible(), 'paste and start offered');
    await s.locator('.btn', { hasText: 'Just set it for today' }).click();
    const d = sheetEl();
    assert(await d.locator('h3', { hasText: 'Tea Break' }).isVisible() && await d.getByText('From your chat brief').isVisible() && await d.locator('.daily-bonus summary').isVisible(), 'today is the pasted one');
    assert(await d.getByText('Draw a mug of tea').isVisible(), 'subject');
    await shot('daily-pasted');
  });

  await step('Start in Pixel Art: opens straight into "Day N · Tea Break" (no question), 16 × 16, the palette, and the brief card', async () => {
    const day = await E(async () => (await import('./js/daily.js')).dayNumber());
    await Promise.all([page.waitForURL(/pixel-art/), sheetEl().locator('.tile', { hasText: 'Start in Pixel Art' }).click()]);
    await page.locator('.editor .doc-name', { hasText: `Day ${day} · Tea Break` }).waitFor();
    assert(!(await page.getByText('Open the picture?').count()), 'no question for the daily');
    assert(await page.locator('.palbar .swatch').count() === 6, 'palette of 6: ' + await page.locator('.palbar .swatch').count());
    const card = page.locator('.kdl-daily');
    await card.waitFor();
    assert(await card.getByText('Tea Break').first().isVisible() && await card.getByText('Draw a mug of tea').isVisible() && await card.getByText('Focus: cylinder shading').isVisible() && await card.locator('.kdl-daily-pal span').count() === 6, 'card shows the brief');
    assert(await card.locator('.kdl-daily-left').isVisible(), 'time left');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'daily-card.png') });
    await card.locator('.kdl-daily-head').click();
    assert(await page.locator('.kdl-daily.small').isVisible() && !(await card.locator('.kdl-daily-body').count()), 'folds to a pill');
    const cv = page.locator('canvas').first(), bb = await cv.boundingBox();
    for (let i = 0; i < 6; i++) await page.mouse.click(bb.x + bb.width / 2 + (i - 3) * 12, bb.y + bb.height / 2);
    await page.waitForTimeout(1200);
    await page.goto(base + '/studio-art/'); await page.waitForSelector('.home-head');
  });

  await step('the card stays folded when you come back, unfolds again, and its Submit opens Studio Art\'s daily screen', async () => {
    const day = await E(async () => (await import('./js/daily.js')).dayNumber());
    await page.locator('.daily-tile').click();
    await Promise.all([page.waitForURL(/pixel-art/), sheetEl().locator('.tile', { hasText: 'Start in Pixel Art' }).click()]);
    await page.waitForTimeout(800);
    if (!(await page.locator('.editor .doc-name').count())) { await page.getByText(`Day ${day} · Tea Break`).first().click(); }
    await page.locator('.kdl-daily.small').waitFor();
    await page.locator('.kdl-daily-head').click();
    assert(await page.locator('.kdl-daily-body').isVisible(), 'unfolds');
    await Promise.all([page.waitForURL(/studio-art/), page.locator('.kdl-daily a', { hasText: 'Submit in Studio Art' }).click()]);
    await page.locator('.daily-card').waitFor();
    assert(!/daily=1/.test(page.url()), 'tidy address');
    await page.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
  });

  await step('Start again does not make a second copy; it just opens Pixel Art', async () => {
    await page.locator('.daily-tile').click();
    await Promise.all([page.waitForURL(/pixel-art/), sheetEl().locator('.tile', { hasText: 'Start in Pixel Art' }).click()]);
    await page.waitForTimeout(800);
    assert(!(await page.getByText('Open the picture?').count()), 'no second sprite offered');
    await page.goto(base + '/studio-art/'); await page.waitForSelector('.home-head');
  });

  await step('Submit: shows the image, locks it in after one confirm, saves "Day N - Tea Break.png"', async () => {
    const day = await E(async () => (await import('./js/daily.js')).dayNumber());
    await page.locator('.daily-tile').click();
    await sheetEl().locator('.tile', { hasText: 'Submit' }).click();
    await page.locator('.daily-sub').waitFor({ timeout: 15000 });
    await shot('daily-submit');
    await sheetEl().locator('.btn', { hasText: 'Submit and save the image' }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), sheetEl().locator('.btn', { hasText: /^Submit$/ }).click()]);
    assert(dl.suggestedFilename() === `Day ${day} - Tea Break.png`, dl.suggestedFilename());
    const png = fs.readFileSync(await dl.path());
    assert(png.readUInt32BE(16) >= 560 && png.readUInt32BE(20) > 600, 'big image ' + png.readUInt32BE(16) + '×' + png.readUInt32BE(20));
    const d = sheetEl();
    assert(await d.getByText('Submitted at').isVisible() && !(await d.locator('.tile', { hasText: 'Submit' }).count()), 'locked: no second go');
    assert(await E(async () => (await import('./js/daily.js')).todayStatus(KDL.store('studio-art')).submitted), 'saved');
  });

  await step('log the score and lesson; history shows it with the streak; add an earlier day', async () => {
    await sheetEl().locator('.btn', { hasText: 'Log my score' }).click();
    await sheetEl().locator('select').selectOption('8');
    await sheetEl().locator('textarea').fill('Vertical bands read as a cylinder');
    await sheetEl().locator('.btn', { hasText: 'Save' }).click();
    assert(await sheetEl().locator('.btn', { hasText: 'Score 8/10' }).isVisible(), 'score on the button');
    await sheetEl().locator('.btn', { hasText: 'History' }).click();
    const h = sheetEl();
    assert(await h.getByText('Streak: 1').isVisible() && await h.getByText('Average: 8.0/10').isVisible() && await h.getByText('Vertical bands read as a cylinder').isVisible(), 'history');
    const day = await E(async () => (await import('./js/daily.js')).dayNumber());
    await h.locator('.btn', { hasText: 'Add a day I did before' }).click();
    const a = sheetEl();
    await a.locator('input[type=number]').fill(String(day - 1));
    await a.locator('input[type=text]').fill('Yesterday');
    await a.locator('select').nth(1).selectOption('6');
    await a.locator('.btn', { hasText: 'Add' }).click();
    assert(await sheetEl().getByText('Streak: 2').isVisible() && await sheetEl().getByText('Average: 7.0/10').isVisible(), 'streak of 2 with yesterday');
    await shot('daily-history');
  });

  await step('the next day starts fresh (built-in challenge, not locked)', async () => {
    const r = await E(async () => { const d = await import('./js/daily.js'), s = KDL.store('studio-art'), day = d.dayNumber(); return [d.briefFor(s, day + 1).source, d.streak(s, day + 1), d.briefFor(s, day).title]; });
    assert(r[0] === 'built-in' && r[1] === 2 && r[2] === 'Tea Break', JSON.stringify(r));
  });

  await step('a brief with an outline puts it on the Sprite layer in Pixel Art (with a spare copy)', async () => {
    const r = await E(async () => { const d = await import('./js/daily.js'); const b = await d.briefAseprite({ day: 99, title: 'Frog', size: 16, palette: ['#142414', '#6cc24a'], outline: 'frog', light: 'top-left' }); const txt = new TextDecoder().decode(b); return [b[8] | (b[9] << 8), txt.includes('Spare outline'), txt.includes('Sprite')]; });
    assert(r[0] === 16 && r[1] && r[2], JSON.stringify(r));
  });

  await step('phone: paste and start goes straight into Pixel Art; the card tucks away when you draw', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true });
    const p = await m.newPage();
    p.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await p.goto(base + '/studio-art/'); await p.waitForSelector('.home-head');
    await p.locator('.daily-tile').tap();
    await p.locator('.tile', { hasText: "Paste today's brief" }).tap();
    await p.locator('.daily-paste').fill(BRIEF);
    await Promise.all([p.waitForURL(/pixel-art/), p.locator('.btn', { hasText: 'Paste and start in Pixel Art' }).tap()]);
    await p.locator('.kdl-daily').waitFor();
    const host = await p.locator('.editor .stage').boundingBox(), c = await p.locator('.kdl-daily').boundingBox();
    assert(c.x >= host.x && c.x + c.width <= host.x + host.width + 1, 'card inside the drawing area');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'daily-card-phone.png') });
    const cv = await p.locator('.editor .stage canvas').boundingBox();
    await p.touchscreen.tap(cv.x + cv.width / 2, cv.y + cv.height - 40);
    await p.locator('.kdl-daily.small').waitFor({ timeout: 3000 });
    assert((await p.locator('.kdl-daily').boundingBox()).height < 50, 'tucked into a pill');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'daily-card-phone-small.png') });
    await m.close();
  });

  await step('phone: the daily screen fits', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true });
    const p = await m.newPage();
    p.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await p.goto(base + '/studio-art/'); await p.waitForSelector('.home-head');
    await p.locator('.daily-tile').tap();
    const box = await p.locator('.daily-card').boundingBox();
    assert(box.width <= 390 && box.x >= 0, 'fits ' + JSON.stringify(box));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'daily-phone.png') });
    await m.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
