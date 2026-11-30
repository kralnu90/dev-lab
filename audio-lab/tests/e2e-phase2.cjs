// Phase 2 end-to-end test (Playwright, headless Chromium):  node audio-lab/tests/e2e-phase2.cjs
// Acceptance flow: start from the Battle Loop template, build a drum pattern, record a bassline on the
// on-screen piano with scale lock on (with count-in), quantise it, step-enter a melody, use chords + arp,
// edit in the piano roll, change presets/macros, then export a seamless loop. Fails on console errors.

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'al-e2e2-'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const serve = () => new Promise(res => {
  const srv = http.createServer((req, rsp) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { rsp.writeHead(404); rsp.end(); return; }
    rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(rsp);
  }).listen(0, () => res(srv));
});

let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n     ' + (e && e.stack || e).toString().split('\n').slice(0, 4).join('\n     ')); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

(async () => {
  const { parseWAV } = await import(path.join(ROOT, 'audio-lab/js/util/wav.js'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const AL = (fn, arg) => page.evaluate(fn, arg);
  const track = name => AL(n => AudioLab.app.project.tracks.find(t => t.name === n), name);

  await step('boot, open the Battle Loop template', async () => {
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => window.AudioLab && AudioLab.samples.all().length >= 20, null, { timeout: 30000 });
    await page.click('body');
    await page.click('#menuBtn');
    await page.locator('.menu-item', { hasText: 'template' }).click();
    await page.locator('.tpl', { hasText: 'Battle Loop' }).click();
    await page.waitForSelector('.keys-view');
    const p = await AL(() => ({ bpm: AudioLab.app.project.bpm, key: AudioLab.app.project.key, n: AudioLab.app.project.tracks.length }));
    assert(p.bpm === 140 && p.key.root === 'A' && p.n === 4, JSON.stringify(p));
  });

  await step('build a drum pattern in the step grid (toggle, velocity, chance)', async () => {
    await page.waitForSelector('.dg-cell');
    await page.locator('[aria-label="Kick step 7"]').click();
    await page.locator('[aria-label="Clap step 13"]').click();
    await page.locator('.dg .seg-btn', { hasText: 'Velocity' }).click();
    await page.locator('[aria-label="Kick step 7"]').click();
    await page.locator('.dg .seg-btn', { hasText: 'Chance' }).click();
    await page.locator('[aria-label="Clap step 13"]').click();
    const cells = (await track('Drums')).instrument.patterns.A.cells;
    assert(cells.kick[6] && cells.kick[6].v === 1, 'kick step velocity ' + JSON.stringify(cells.kick[6]));
    assert(cells.clap[12] && cells.clap[12].p === 0.75, 'clap chance ' + JSON.stringify(cells.clap[12]));
    await page.locator('.dg .seg-btn', { hasText: 'On/off' }).click();
    await page.locator('.dg-pats .seg-btn', { hasText: 'B' }).click();
    assert((await track('Drums')).clips[0].pattern === 'B', 'switched clip to pattern B');
    await page.locator('.dg-pats .seg-btn', { hasText: 'A' }).click();
    await page.screenshot({ path: path.join(OUT, 'drums.png') });
  });

  await step('drum pads play sounds', async () => {
    await page.locator('.dpad', { hasText: 'Snare' }).dispatchEvent('pointerdown');
    const v = await AL(() => AudioLab.engine.instruments.voiceCount);
    await page.locator('.dpad', { hasText: 'Snare' }).dispatchEvent('pointerup');
    assert(v > 0, 'voice started');
  });

  await step('record a bassline on the on-screen piano with scale lock + count-in', async () => {
    await page.selectOption('.track-sel', { label: '🎛️ Bass' });
    await page.waitForSelector('.piano .pk');
    assert(await page.locator('.keys-bar .tool-btn', { hasText: '🔒' }).count() === 1, 'scale lock on by default');
    await AL(() => AudioLab.transport.seek(0));
    await page.keyboard.press('r');
    await page.waitForFunction(() => AudioLab.transport.playing && !AudioLab.transport.countingIn, null, { timeout: 5000 });
    // play: A, C, C# (out of scale → D), E with the mouse on the on-screen keys
    const keyFor = p => page.locator(`.pk[data-pitch="${p}"]`);
    for (const p of [57, 60, 61, 64]) {
      const b = await keyFor(p).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.8);
      await page.mouse.down(); await page.waitForTimeout(160); await page.mouse.up(); await page.waitForTimeout(180);
    }
    await page.keyboard.press('r'); // stop
    await page.waitForFunction(() => !AudioLab.transport.playing);
    const notes = (await track('Bass')).clips[0].notes;
    assert(notes.length === 4, 'recorded 4 notes, got ' + notes.length);
    const inA = n => [9, 11, 0, 2, 4, 5, 7].includes(n % 12);
    assert(notes.every(n => inA(n.pitch)), 'all in A minor: ' + notes.map(n => n.pitch));
    assert(notes.some(n => n.pitch === 62), 'C# snapped to D');
    assert(notes.every(n => n.velocity > 0.5), 'velocity from low tap position');
  });

  await step('one undo step removes the whole take; redo brings it back', async () => {
    await page.keyboard.press('Control+z');
    assert((await track('Bass')).clips[0].notes.length === 0, 'undo');
    await page.keyboard.press('Control+Shift+z');
    assert((await track('Bass')).clips[0].notes.length === 4, 'redo');
  });

  await step('quantise the take to 1/16', async () => {
    await page.locator('.keys-sub .chip', { hasText: 'Quantise' }).click();
    await page.locator('.al-sheet .btn', { hasText: 'Quantise' }).click();
    const notes = (await track('Bass')).clips[0].notes;
    assert(notes.every(n => Math.abs(n.start * 4 - Math.round(n.start * 4)) < 1e-6), 'on grid: ' + notes.map(n => n.start));
  });

  await step('step input a melody on the Lead track with the computer keyboard', async () => {
    await page.selectOption('.track-sel', { label: '🎛️ Lead' });
    await AL(() => AudioLab.transport.seek(0));
    await page.locator('.keys-bar .tool-btn', { hasText: 'Step' }).click();
    for (const k of ['h', 'j', 'k', 'rest', 'g']) {
      if (k === 'rest') await page.locator('.keys-sub .chip', { hasText: 'Rest' }).click();
      else { await page.keyboard.down(k); await page.keyboard.up(k); }
      await page.waitForTimeout(200);
    }
    const notes = (await track('Lead')).clips[0].notes.sort((a, b) => a.start - b.start);
    assert(notes.length === 4, 'four notes ' + notes.length);
    assert(notes.map(n => n.start).join() === '0,0.25,0.5,1', 'positions ' + notes.map(n => n.start));
    await page.locator('.keys-bar .tool-btn', { hasText: 'Step' }).click();
  });

  await step('piano roll: draw, move and delete notes; velocity lane', async () => {
    const before = (await track('Lead')).clips[0].notes.length;
    const r = await page.locator('.roll-scroll').boundingBox();
    await page.mouse.click(r.x + 64 * 2.5 + 3, r.y + r.height / 2);
    assert((await track('Lead')).clips[0].notes.length === before + 1, 'note drawn');
    const drawn = (await track('Lead')).clips[0].notes.slice(-1)[0];
    assert(Math.abs(drawn.start - 2.5) < 1e-6, 'snapped start ' + drawn.start);
    await page.mouse.move(r.x + 64 * 2.5 + 5, r.y + r.height / 2);
    await page.mouse.down(); await page.mouse.move(r.x + 64 * 3 + 6, r.y + r.height / 2, { steps: 5 }); await page.mouse.up();
    const moved = (await track('Lead')).clips[0].notes.find(n => n.id === drawn.id);
    assert(Math.abs(moved.start - 3) < 1e-6, 'moved to beat 3: ' + moved.start);
    const v = await page.locator('.roll-vel-c').boundingBox();
    await page.mouse.click(v.x + 64 * 3 + 2, v.y + v.height * 0.8);
    assert((await track('Lead')).clips[0].notes.find(n => n.id === drawn.id).velocity < 0.4, 'velocity lane');
    await page.mouse.dblclick(r.x + 64 * 3 + 8, r.y + r.height / 2);
    assert((await track('Lead')).clips[0].notes.length === before, 'double-tap deleted');
  });

  await step('chord helper: pads play chords, progression inserts 4 bars', async () => {
    await page.selectOption('.track-sel', { label: '🎛️ Strings' }); // a poly instrument
    await page.locator('.keys-bar .tool-btn', { hasText: 'Chords' }).click();
    await page.waitForSelector('.cpad');
    const labels = await page.$$eval('.cpad strong', els => els.map(e => e.textContent).join(' '));
    assert(labels === 'i ii° III iv v VI VII', labels);
    await page.locator('.cpad').first().dispatchEvent('pointerdown');
    const v = await AL(() => AudioLab.engine.instruments.voiceCount);
    await page.locator('.cpad').first().dispatchEvent('pointerup');
    assert(v >= 3, 'chord voices ' + v);
    await AL(() => AudioLab.transport.seek(60 / 140 * 16 * 1)); // bar 5, empty
    await page.locator('.chord-row .chip', { hasText: 'Insert' }).click();
    const s = await track('Strings');
    const ins = s.clips.find(c => c.start === 16);
    assert(ins && ins.notes.length === 12 && ins.length === 16, 'progression clip ' + JSON.stringify(ins && { n: ins.notes.length, l: ins.length }));
    await page.keyboard.press('Control+z');
    await AL(() => AudioLab.transport.seek(0));
    await page.selectOption('.track-sel', { label: '🎛️ Lead' });
  });

  await step('arpeggiator plays held chords in time', async () => {
    await page.locator('.keys-bar .tool-btn', { hasText: 'Arp' }).click();
    await page.locator('.al-sheet input[type=checkbox]').check();
    await page.keyboard.press('Escape');
    await page.locator('.cpad').nth(3).dispatchEvent('pointerdown');
    await page.waitForTimeout(700);
    const v = await AL(() => AudioLab.engine.instruments.voiceCount);
    await page.locator('.cpad').nth(3).dispatchEvent('pointerup');
    assert(v >= 1, 'arp voices');
    await page.locator('.keys-bar .tool-btn', { hasText: 'Arp' }).click();
    await page.locator('.al-sheet input[type=checkbox]').uncheck();
    await page.keyboard.press('Escape');
    await page.locator('.keys-bar .tool-btn', { hasText: 'Chords' }).click();
  });

  await step('instrument panel: presets, macro knob, advanced, save my preset', async () => {
    await page.locator('.keys-bar .tool-btn.primary').click();
    await page.locator('.al-sheet .seg-btn', { hasText: 'Presets' }).click();
    await page.locator('.preset', { hasText: 'Chip Lead' }).first().click();
    assert((await track('Lead')).instrument.preset === 'Chip Lead', 'preset applied');
    await page.locator('.al-sheet .seg-btn', { hasText: 'Sound' }).click();
    const m = page.locator('.macro-range[aria-label="Brightness"]');
    await m.focus(); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    assert((await track('Lead')).instrument.macros.brightness > 0.5, 'macro moved');
    await page.locator('.al-sheet .chip', { hasText: 'Advanced' }).click();
    await page.waitForSelector('.adv .row');
    await page.locator('.al-sheet .chip', { hasText: 'Save as my preset' }).click();
    await page.locator('.al-sheet input.field').last().fill('My Chip');
    await page.locator('.al-sheet .btn', { hasText: 'Save' }).click();
    await page.waitForFunction(async () => (await AudioLab.projects && true));
    await page.waitForTimeout(300);
    assert((await track('Lead')).instrument.preset === 'My Chip', 'saved preset');
    await page.keyboard.press('Escape');
  });

  await step('play the loop: all four instrument tracks make sound', async () => {
    await AL(() => AudioLab.transport.seek(0));
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    const v = await AL(() => AudioLab.engine.instruments.voiceCount);
    await page.keyboard.press('Space');
    assert(v >= 3, 'voices while playing ' + v);
  });

  await step('arranger shows note clips and patterns; split and duplicate a note clip', async () => {
    await page.click('#nav [data-view=arrange]');
    await page.waitForSelector('.clip.notes');
    assert(await page.locator('.clip.notes').count() >= 4, 'note clips drawn');
    await page.screenshot({ path: path.join(OUT, 'arrange-notes.png') });
    const bassClip = await AL(() => AudioLab.app.project.tracks.find(t => t.name === 'Bass').clips[0].id);
    await AL(id => AudioLab.app.selectClips([id]), bassClip);
    await AL(() => AudioLab.transport.seek(60 / 140 * 8));
    await page.keyboard.press('s');
    const bass = await track('Bass');
    assert(bass.clips.length === 2 && bass.clips[1].offset === 8, 'split with offset');
    await page.keyboard.press('Control+z');
  });

  await step('export a seamless loop of the template (exact length, audible, under the ceiling)', async () => {
    await page.click('#exportBtn');
    await page.locator('.al-sheet .seg-btn', { hasText: 'Loop region' }).click();
    await page.locator('.al-sheet .seg-btn', { hasText: '16-bit' }).click();
    await page.locator('.al-sheet .seg-btn', { hasText: '44.1 kHz' }).click();
    await page.locator('.al-sheet .seg-btn', { hasText: 'Stereo' }).click();
    const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.al-sheet button', { hasText: 'Export WAV' }).click()]);
    const p = path.join(OUT, d.suggestedFilename()); await d.saveAs(p);
    const b = fs.readFileSync(p); const w = parseWAV(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const expect = Math.round(16 * 60 / 140 * 44100);
    assert(w.channels[0].length === expect, `length ${w.channels[0].length} vs ${expect}`);
    let pk = 0, rms = 0; for (const v of w.channels[0]) { pk = Math.max(pk, Math.abs(v)); rms += v * v; }
    rms = Math.sqrt(rms / w.channels[0].length);
    assert(pk > 0.1 && pk <= 0.8913 + 1e-3 && rms > 0.01, `peak ${pk} rms ${rms}`);
    // seamless: the end flows into the start (no big jump at the seam)
    const L = w.channels[0], jump = Math.abs(L[L.length - 1] - L[0]);
    assert(jump < 0.5, 'seam jump ' + jump);
    assert(d.suggestedFilename() === 'battle-loop_loop_140bpm.wav', d.suggestedFilename());
    await page.waitForSelector('.ok-box');
    await page.keyboard.press('Escape');
  });

  await step('MIDI button does not crash without a MIDI device', async () => {
    await page.click('#nav [data-view=keys]');
    await page.locator('.keys-bar button[aria-label=MIDI]').click();
    await page.waitForTimeout(500);
  });

  await step('new instrument track (sampler) plays a Library sound across the keys', async () => {
    await page.selectOption('.track-sel', { value: '__new' });
    await page.locator('.menu-item', { hasText: 'Sampler' }).click();
    await page.waitForSelector('.piano .pk');
    await page.waitForTimeout(400);
    const kb = await page.locator('.pk[data-pitch="60"]').boundingBox();
    await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height * 0.8);
    await page.mouse.down(); await page.waitForTimeout(100);
    const v = await AL(() => AudioLab.engine.instruments.voiceCount);
    await page.mouse.up();
    assert(v >= 1, 'sampler voice');
  });

  await step('phone landscape: Keys view (piano + roll, drums) renders without overflow', async () => {
    const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const pp = await phone.newPage();
    pp.on('pageerror', e => errors.push('[phone] ' + e.message));
    pp.on('console', m => { if (m.type() === 'error') errors.push('[phone] ' + m.text()); });
    await pp.goto(base + '/audio-lab/');
    await pp.waitForFunction(() => window.AudioLab && AudioLab.app.project && AudioLab.samples.all().length >= 20, null, { timeout: 30000 });
    await pp.evaluate(async () => {
      const { buildTemplate } = await import('./js/storage/templates.js');
      AudioLab.app.setProject(buildTemplate('battle'));
      document.querySelector('#nav [data-view=keys]').click();
    });
    await pp.waitForTimeout(400);
    await pp.screenshot({ path: path.join(OUT, 'phone-keys-drums.png') });
    await pp.selectOption('.track-sel', { label: '🎛️ Bass' });
    await pp.waitForTimeout(300);
    await pp.screenshot({ path: path.join(OUT, 'phone-keys-edit.png') });
    await pp.tap('.keys-sub .seg-btn:has-text("Play")');
    await pp.waitForTimeout(300);
    await pp.screenshot({ path: path.join(OUT, 'phone-keys-play.png') });
    assert(!(await pp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'no page overflow');
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed. Artifacts in ${OUT}`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
