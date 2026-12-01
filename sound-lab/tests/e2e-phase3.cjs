// Sound Lab Phase 3 end-to-end test (Playwright + Chromium):  node sound-lab/tests/e2e-phase3.cjs
// New → loop from a starter pattern → play (loops, playhead moves) → tap steps (on / accent / off) →
// tempo, steps, swing → rows (add a drum, pitch, volume, mute, change sound, remove) → effects → undo →
// export WAV (exact loop length + smpl loop points) and .json (pattern kept) → send to Audio Lab →
// empty loop → loop with one of your sounds → library filter → reload → phone layout. No console errors.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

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

(async () => {
  const { parseWAV } = await import(path.join(ROOT, 'audio-lab/js/util/wav.js'));
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sl3-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const loop = () => E(() => JSON.parse(JSON.stringify(slEditor.sound.loop, (k, v) => (v instanceof Float32Array ? v.length : v))));
  const sheetEl = () => page.locator('.ts-overlay').last();
  const audioLen = () => E(() => slEditor.audio.channels[0].length);

  await step('New → Chiptune beat opens the loop editor with its rows', async () => {
    await page.goto(base + '/sound-lab/');
    await page.waitForSelector('.home-head');
    await page.locator('.tile', { hasText: 'New' }).first().click();
    await sheetEl().locator('.tile', { hasText: 'Chiptune beat' }).click();
    await page.waitForFunction(() => window.slEditor && slEditor.sound.kind === 'loop');
    const L = await loop();
    assert(L.bpm === 140 && L.steps === 16 && L.rows.length === 5, JSON.stringify({ bpm: L.bpm, steps: L.steps, rows: L.rows.length }));
    assert(await page.locator('.grid-row').count() === 5 && await page.locator('.grid-row').first().locator('.step').count() === 16, 'grid');
    assert(await E(() => slEditor.sound.name) === 'Chiptune beat 1', 'named after the pattern');
    assert(await audioLen() === Math.round(16 * 60 / 140 / 4 * 44100), 'one bar long');
  });

  await step('play loops and the playhead moves; stop', async () => {
    await page.locator('.play-btn').click();
    await page.waitForSelector('.step.now');
    const a = await E(() => document.querySelector('.step.now').dataset.step);
    await page.waitForTimeout(300);
    const b = await E(() => document.querySelector('.step.now').dataset.step);
    assert(a !== b, `playhead moved ${a} → ${b}`);
    await page.waitForTimeout(1900); // longer than the 1.71 s loop: still playing
    assert(await page.locator('.play-btn').textContent() === '■', 'still looping');
    await page.locator('.play-btn').click();
    assert(await page.locator('.step.now').count() === 0, 'stopped');
  });

  await step('tap a step: on → accent → off; undo', async () => {
    const cell = page.locator('.grid-row').nth(1).locator('.step').nth(1); // snare row, step 2 (off in the pattern)
    assert((await loop()).rows[1].pattern[1] === 0);
    await cell.click(); assert((await loop()).rows[1].pattern[1] === 1, 'on');
    await cell.click(); assert((await loop()).rows[1].pattern[1] === 2, 'accent');
    await cell.click(); assert((await loop()).rows[1].pattern[1] === 0, 'off');
    await page.keyboard.press('Control+z');
    assert((await loop()).rows[1].pattern[1] === 2, 'undo back to accent');
  });

  await step('tempo, steps and swing change the loop', async () => {
    await page.getByRole('button', { name: 'Faster' }).click();
    assert((await loop()).bpm === 145, 'bpm +5');
    await page.waitForTimeout(100);
    assert(await audioLen() === Math.round(16 * 60 / 145 / 4 * 44100), 'length follows the tempo');
    await page.locator('input[aria-label="Tempo (BPM)"]').fill('120'); await page.locator('input[aria-label="Tempo (BPM)"]').press('Enter');
    await page.locator('input[aria-label="Tempo (BPM)"]').blur();
    assert((await loop()).bpm === 120, 'typed bpm');
    await page.locator('.transport').getByRole('radio', { name: '32' }).click();
    const L = await loop();
    assert(L.steps === 32 && L.rows.every(r => r.pattern.length === 32) && JSON.stringify(L.rows[0].pattern.slice(16)) === JSON.stringify(L.rows[0].pattern.slice(0, 16)), 'pattern repeated to 32');
    await page.waitForTimeout(100);
    assert(await audioLen() === Math.round(32 * 0.125 * 44100), 'two bars at 120');
    await page.locator('input[aria-label="Swing"]').fill('500');
    assert(Math.abs((await loop()).swing - 0.3) < 0.01, 'swing');
    await page.locator('.transport').getByRole('radio', { name: '16' }).click();
  });

  await step('rows: add a clap, pitch, volume, mute, change sound, remove', async () => {
    await page.getByRole('button', { name: '＋ Add row' }).click();
    await sheetEl().locator('.gen', { hasText: 'Clap' }).click();
    let L = await loop();
    assert(L.rows.length === 6 && L.rows[5].name === 'Clap' && L.rows[5].src.category === 'clap', 'clap row');
    await page.locator('.grid-row').nth(5).locator('.step').nth(4).click();
    await page.locator('.grid-row').nth(5).locator('.row-head').click();
    await sheetEl().locator('input[aria-label="Pitch"]').fill('750'); // +12
    await sheetEl().locator('input[aria-label="Volume"]').fill('600');
    L = await loop();
    assert(L.rows[5].pitch === 12 && Math.abs(L.rows[5].gainDb - -6) < 0.2, `pitch ${L.rows[5].pitch} vol ${L.rows[5].gainDb}`);
    await sheetEl().locator('.row', { hasText: 'Play this row' }).locator('input').click();
    assert((await loop()).rows[5].muted, 'muted');
    await sheetEl().getByRole('button', { name: '🔄 Change…' }).click();
    await sheetEl().locator('.gen', { hasText: 'Tom' }).click();
    L = await loop();
    assert(L.rows[5].name === 'Tom' && L.rows[5].src.category === 'tom' && L.rows[5].pitch === 12, 'changed, pitch kept');
    assert(await page.locator('.grid-row').nth(5).locator('.row-head small').textContent() === 'muted', 'head shows muted');
    await page.locator('.grid-row').nth(5).locator('.row-head').click();
    await sheetEl().getByRole('button', { name: '🗑 Remove row' }).click();
    assert((await loop()).rows.length === 5, 'removed');
  });

  await step('effects: reverb on keeps the loop exactly one loop long (tail wraps)', async () => {
    const n = await audioLen();
    await page.locator('details.fx summary').click();
    await page.locator('input[aria-label="Reverb on/off"]').click();
    await page.waitForTimeout(150);
    assert(await audioLen() === n && await E(() => slEditor.audio.channels.length) === 2, 'same length, stereo');
    await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
    assert(!(await E(() => slEditor.sound.fx.reverb.on)), 'undo');
    await page.keyboard.press('Control+Shift+Z');
  });

  let name;
  await step('export: WAV is exactly one loop with smpl loop points; .json keeps the pattern', async () => {
    name = await E(() => slEditor.sound.name);
    const n = await audioLen();
    await page.locator('.export-btn').click();
    assert(await sheetEl().getByRole('button', { name: '🎲 Variation set' }).count() === 0, 'no variation sets for loops');
    let [dl] = await Promise.all([page.waitForEvent('download'), sheetEl().getByRole('button', { name: '⬇ Download WAV' }).click()]);
    const w = parseWAV(new Uint8Array(fs.readFileSync(await dl.path())).buffer);
    assert(w.channels[0].length === n && w.loop && w.loop.start === 0 && w.loop.end === n, `wav ${w.channels[0].length}/${n} loop ${JSON.stringify(w.loop)}`);
    [dl] = await Promise.all([page.waitForEvent('download'), sheetEl().getByRole('button', { name: '💾 Sound file (.json)' }).click()]);
    const j = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    assert(j.data.kind === 'loop' && j.data.loop.rows.length === 5 && j.data.loop.rows[1].pattern[1] === 2 && j.data.loopPoints.endSample === n && j.data.audio, 'json');
    fs.writeFileSync(path.join(OUT, 'loop.json'), JSON.stringify(j));
  });

  await step('send the loop to Audio Lab: it arrives in the Library', async () => {
    await sheetEl().getByRole('button', { name: '🎚️ Send to Audio Lab' }).click();
    await page.keyboard.press('Escape');
    await E(() => slEditor.save());
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => !localStorage.getItem('kdl:handoff:audio-lab'), null, { timeout: 15000 });
    await page.waitForFunction(n => document.body.innerText.includes(n), name, { timeout: 15000 });
  });

  await step('empty loop: add a row from your sounds, tap steps', async () => {
    await page.goto(base + '/sound-lab/');
    await page.locator('.tile', { hasText: 'New' }).first().click();
    await sheetEl().locator('.tile', { hasText: 'Sound effect' }).click();
    await page.waitForFunction(() => window.slEditor && slEditor.sound.kind === 'synth');
    const fx = await E(() => slEditor.sound.name);
    await page.locator('.ts-top button[aria-label="Home"]').click();
    await page.locator('.tile', { hasText: 'New' }).first().click();
    await sheetEl().locator('.tile', { hasText: 'Empty loop' }).click();
    await page.waitForFunction(() => window.slEditor && slEditor.sound.kind === 'loop');
    assert((await loop()).rows.length === 0 && await page.locator('.grid-card .hint', { hasText: 'No rows yet' }).count() === 1, 'empty');
    await page.getByRole('button', { name: '＋ Add row' }).click();
    assert(await sheetEl().locator('.pick-item', { hasText: name }).count() === 0, 'loops are not offered as rows');
    await sheetEl().locator('.pick-item', { hasText: fx }).click();
    await page.waitForFunction(() => slEditor.sound.loop.rows.length === 1);
    for (const k of [0, 4, 8, 12]) await page.locator('.grid-row').first().locator('.step').nth(k).click();
    assert(JSON.stringify((await loop()).rows[0].pattern.map(Boolean).map(Number)) === JSON.stringify([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 'four hits');
    assert(await audioLen() === Math.round(16 * 0.125 * 44100));
  });

  await step('open the loop .json from Home; library filter shows loops; reload keeps them', async () => {
    await page.locator('.ts-top button[aria-label="Home"]').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.tile', { hasText: 'Import' }).click()]);
    await chooser.setFiles(path.join(OUT, 'loop.json'));
    await page.waitForFunction(() => window.slEditor && slEditor.sound.kind === 'loop' && slEditor.sound.loop.rows.length === 5);
    await page.locator('.ts-top button[aria-label="Home"]').click();
    await page.getByRole('radio', { name: '🥁 Loops' }).click();
    const loops = await page.locator('.sound-card').count();
    assert(loops === 3 && await page.locator('.sound-card', { hasText: '🥁 loop' }).count() === 3, 'three loops: ' + loops);
    await page.reload();
    await page.waitForSelector('.sound-card');
    assert(await page.locator('.sound-card').count() === 3, 'filter + loops kept');
    await page.getByRole('radio', { name: 'All' }).click();
  });

  await step('phone layout: grid scrolls inside its card, row names stay visible, no sideways page scroll', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const pg = await phone.newPage();
    pg.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    pg.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await pg.goto(base + '/sound-lab/');
    await pg.locator('.primary-btn').tap(); // empty phone library: quick sound effect
    await pg.waitForFunction(() => window.slEditor);
    await pg.locator('.ts-top button[aria-label="Home"]').tap();
    await pg.locator('.tile', { hasText: 'New' }).first().tap();
    await pg.locator('.ts-overlay').last().locator('.tile', { hasText: 'Four on the floor' }).tap();
    await pg.waitForFunction(() => window.slEditor && slEditor.sound.kind === 'loop');
    const ok = await pg.evaluate(() => {
      const sc = document.querySelector('.grid-scroll');
      return document.documentElement.scrollWidth <= innerWidth && sc.scrollWidth > sc.clientWidth;
    });
    assert(ok, 'grid scrolls inside its card only');
    await pg.evaluate(() => { document.querySelector('.grid-scroll').scrollLeft = 300; });
    const head = await pg.locator('.row-head').first().boundingBox();
    assert(head.x >= 0 && head.x < 40, 'row names stick to the left: ' + head.x);
    await pg.locator('.grid-row').first().locator('.step').nth(15).tap();
    await pg.screenshot({ path: path.join(OUT, 'phone-loop.png') });
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed  (artifacts: ${OUT})`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
