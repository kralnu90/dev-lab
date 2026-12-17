// Audio Lab Keys on phones and tablets (Playwright + Chromium):  node audio-lab/tests/e2e-keys-touch.cjs
// Phone upright: toolbar fits (rest under ⋯), the drum grid shows all 16 steps, the roll opens on the notes,
// the keyboard is hidden in Edit and big in Play, the size button and drag work, ● Record in the strip records
// (Add), Replace wipes the old notes it passes, ⏺ Capture keeps what you played without recording (stopped and
// playing), one undo each. Then phone sideways and tablet: nothing overflows, notes stay in view. No errors.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'al-touch-'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.woff2': 'font/woff2' };
const serve = () => new Promise(res => {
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
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const AL = (fn, arg) => page.evaluate(fn, arg);
  const bass = () => AL(() => AudioLab.app.project.tracks.find(t => t.name === 'Bass'));
  const fits = sel => page.locator(sel).first().evaluate(e => e.scrollWidth <= e.clientWidth + 1);
  const kbH = () => page.locator('.keys-bottom').evaluate(e => (e.classList.contains('kb-hidden') ? 0 : e.getBoundingClientRect().height));
  const tapPlay = async (pitches, ms = 120) => { for (const p of pitches) { await AL(p => AudioLab.views.keys._press(p, 0.8), p); await page.waitForTimeout(ms); await AL(p => AudioLab.views.keys._release(p), p); await page.waitForTimeout(60); } };
  const shot = n => page.screenshot({ path: path.join(OUT, n + '.png') });

  await step('phone: open Town Theme in Keys; the drum grid shows all 16 steps without scrolling', async () => {
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => window.AudioLab && AudioLab.samples.all().length >= 20, null, { timeout: 30000 });
    await page.locator('#nav [data-view="keys"]').click();
    await page.locator('button', { hasText: 'Start from a template' }).click();
    await page.locator('.tpl', { hasText: 'Town Theme' }).click();
    await page.waitForSelector('.dg-cell');
    assert(await fits('.dg-scroll'), 'drum grid scrolls sideways');
    assert(await page.locator('.dg-pad', { hasText: 'Hat' }).first().innerText() === 'Hat', 'short pad names on a phone');
    assert(await fits('.keys-bar'), 'toolbar overflows');
    await shot('01-drums');
  });

  await step('phone: Bass opens with its notes in view and the keyboard hidden in Edit', async () => {
    await page.selectOption('.track-sel', { label: '🎛️ Bass' });
    await page.waitForTimeout(400);
    assert(await kbH() === 0, 'keyboard hidden in Edit on a phone');
    assert(await page.locator('.big-rec').isVisible(), 'Record in the strip');
    // The lowest and highest bass notes are inside the roll's visible rows.
    const inView = await AL(() => {
      const sc = document.querySelector('.keys-main .roll-scroll, .keys-main .roll .scroller, .keys-main [class*="scroll"]');
      const t = AudioLab.app.project.tracks.find(x => x.name === 'Bass'), ps = t.clips[0].notes.map(n => n.pitch);
      const rowH = 16, TOP = 108, top = sc.scrollTop, bot = top + sc.clientHeight;
      return ps.every(p => (TOP - p) * rowH >= top - 1 && (TOP - p) * rowH + rowH <= bot + 1);
    });
    assert(inView, 'bass notes not in view');
    assert(await fits('.kb-strip'), 'strip overflows');
    await shot('02-bass-edit');
  });

  await step('phone: the 🎹 button cycles Hidden → Small → Big; Play mode starts Big', async () => {
    await page.locator('.size-chip').click();
    const small = await kbH();
    await page.locator('.size-chip').click();
    const big = await kbH();
    assert(small > 40 && big > small + 40, `small ${small}, big ${big}`);
    await page.locator('.size-chip').click(); // back to hidden
    assert(await kbH() === 0, 'hidden again');
    await page.locator('.seg-btn', { hasText: 'Play' }).first().click();
    await page.waitForTimeout(200);
    assert(await kbH() > 150, 'big keyboard in Play');
    const notesH = await page.locator('.keys-main').evaluate(e => e.getBoundingClientRect().height);
    assert(notesH >= 100, 'notes area still showing in Play: ' + notesH);
    await shot('03-play');
  });

  await step('phone: drag the grip to any height; it is remembered', async () => {
    const before = await kbH();
    const g = await page.locator('.kb-grip').boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + 120, { steps: 6 }); await page.mouse.up();
    const after = await kbH();
    assert(after < before - 80 && after > 30, `before ${before}, after ${after}`);
    assert(typeof (await AL(() => AudioLab.svc.settings.keys.kb.play)) === 'number', 'remembered as a height');
  });

  await step('● Record (Add): plays onto the track after the count-in; one undo removes the take', async () => {
    await AL(() => { AudioLab.svc.settings.keys = { ...AudioLab.svc.settings.keys, countIn: 0, take: 'add' }; AudioLab.transport.seek(0); });
    const n0 = (await bass()).clips[0].notes.length;
    await page.locator('.big-rec').click();
    await page.waitForFunction(() => AudioLab.transport.playing && !AudioLab.transport.countingIn);
    await tapPlay([60, 64, 67]);
    assert((await page.locator('.big-rec').innerText()).includes('3 notes'), 'button counts notes: ' + await page.locator('.big-rec').innerText());
    await page.locator('.big-rec').click();
    await page.waitForFunction(() => !AudioLab.transport.playing);
    const n1 = (await bass()).clips[0].notes.length;
    assert(n1 === n0 + 3, `notes ${n0} → ${n1}`);
    await AL(() => AudioLab.app.undo());
    assert((await bass()).clips[0].notes.length === n0, 'undo the take');
  });

  await step('↺ Replace: the old notes the playhead passes are wiped, the new ones kept', async () => {
    await AL(() => AudioLab.transport.seek(0));
    await page.locator('.take-chip').click();
    await page.locator('.seg-btn', { hasText: 'Replace' }).click();
    assert((await page.locator('.take-chip').innerText()).includes('Replace'), 'chip says Replace');
    const before = (await bass()).clips[0].notes;
    await page.locator('.big-rec').click();
    await page.waitForFunction(() => AudioLab.transport.playing && !AudioLab.transport.countingIn);
    await tapPlay([72]);
    await page.waitForTimeout(1500); // let the playhead pass a few old notes
    const passedBeat = await AL(() => AudioLab.transport.positionBeat);
    await page.locator('.big-rec').click();
    await page.waitForFunction(() => !AudioLab.transport.playing);
    const after = (await bass()).clips[0].notes;
    assert(after.some(n => n.pitch === 72), 'new note kept');
    const oldEarly = before.filter(n => n.start > 0.3 && n.start < passedBeat - 0.3);
    assert(oldEarly.length > 0, 'test needs old notes in the passed range');
    assert(oldEarly.every(o => !after.some(n => n.id === o.id)), 'old notes in the passed range wiped');
    assert(before.filter(n => n.start > passedBeat + 0.5).every(o => after.some(n => n.id === o.id)), 'later notes untouched');
    await AL(() => AudioLab.app.undo());
    assert((await bass()).clips[0].notes.length === before.length, 'undo restores them');
    await page.locator('.take-chip').click();
    await page.locator('.seg-btn', { hasText: 'Add' }).click();
  });

  await step('a small phone (360 px): the strip still fits', async () => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(400);
    assert(await fits('.kb-strip'), 'strip overflows at 360 px');
    assert(await fits('.keys-bar'), 'toolbar overflows at 360 px');
    await page.setViewportSize({ width: 412, height: 915 });
    await page.waitForTimeout(300);
  });

  await step('⏺ Capture with the song stopped: the phrase lands at the playhead bar', async () => {
    await AL(() => AudioLab.transport.seek(AudioLab.transport.positionSec)); // stopped
    await AL(() => { const p = AudioLab.app.project; const bpb = 4; AudioLab.transport.seek((8 * bpb) * 60 / p.bpm); }); // bar 9
    await tapPlay([48, 52, 55, 60], 150);
    await page.waitForFunction(() => document.querySelector('.cap-chip .badge')?.textContent === '4');
    const clips0 = (await bass()).clips.length;
    await page.locator('.cap-chip').click();
    const t = await bass();
    const c = t.clips.find(x => x.start === 32);
    assert(t.clips.length === clips0 + 1 && c, 'a new clip at bar 9: ' + JSON.stringify(t.clips.map(x => x.start)));
    const ps = c.notes.map(n => n.pitch).sort((a, b) => a - b);
    assert(ps.join() === '48,52,55,60', 'captured notes ' + ps);
    assert(Math.min(...c.notes.map(n => n.start)) < 0.01, 'first note on the bar');
    assert(!(await page.locator('.cap-chip .badge').count()), 'memory emptied');
    await AL(() => AudioLab.app.undo());
    assert((await bass()).clips.length === clips0, 'undo');
  });

  await step('⏺ Capture while the song plays: notes go where they were played', async () => {
    await AL(() => AudioLab.transport.seek(0));
    await AL(() => AudioLab.transport.play(0));
    await page.waitForTimeout(600);
    const b0 = await AL(() => AudioLab.transport.positionBeat);
    await tapPlay([65], 150);
    await AL(() => AudioLab.transport.stop());
    const n0 = (await bass()).clips[0].notes.length;
    await page.locator('.cap-chip').click();
    const ns = (await bass()).clips[0].notes;
    const got = ns.find(n => n.pitch === 65 && Math.abs(n.start - b0) < 0.6);
    assert(ns.length === n0 + 1 && got, `n ${n0} → ${ns.length}, at ${b0}: ` + JSON.stringify(ns.filter(n => n.pitch === 65)));
  });

  await step('phone upright: ⋯ More has chords, arpeggiator, step input, recording options, MIDI, help', async () => {
    await page.locator('.keys-bar .tool-btn[aria-label^="More"]').click();
    const items = await page.locator('.menu-item').allInnerTexts();
    for (const w of ['Chord', 'Arpeggiator', 'Step', 'Recording options', 'MIDI', 'Help']) assert(items.some(t => t.includes(w)), 'missing ' + w + ': ' + items.join(' | '));
    await page.keyboard.press('Escape');
  });

  await step('phone sideways: toolbar and strip fit, the notes area keeps room in Play', async () => {
    await page.setViewportSize({ width: 915, height: 412 });
    await page.waitForTimeout(400);
    await AL(() => { AudioLab.svc.settings.keys = { ...AudioLab.svc.settings.keys, kb: {} }; });
    await page.locator('.seg-btn', { hasText: 'Edit' }).first().click();
    await page.locator('.seg-btn', { hasText: 'Play' }).first().click();
    await page.waitForTimeout(300);
    const notesH = await page.locator('.keys-main').evaluate(e => e.getBoundingClientRect().height);
    assert(notesH >= 100 && (await kbH()) >= 56, `notes ${notesH}, keys ${await kbH()}`);
    assert(await fits('.kb-strip'), 'strip overflows');
    await shot('04-landscape-play');
  });

  await step('tablet: the header shows the song name, nothing overlaps', async () => {
    await page.setViewportSize({ width: 800, height: 1280 });
    await page.waitForTimeout(500);
    const r = await AL(() => { const a = document.querySelector('#projName').getBoundingClientRect(), b = document.querySelector('.transport').getBoundingClientRect(); return { overlap: !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom), w: a.width }; });
    assert(!r.overlap && r.w > 40, JSON.stringify(r));
    await shot('05-tablet');
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  console.log(`\n${passed} passed, ${failed} failed · screenshots in ${OUT}`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
