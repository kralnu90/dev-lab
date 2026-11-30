// Phase 3 end-to-end test (Playwright, headless Chromium with a fake microphone):  node audio-lab/tests/e2e-phase3.cjs
// Acceptance flow: record a sound with the mic, trim + normalise it into a Library sample in the editor,
// slice a loop onto drum pads, add reverb on a send, automate a filter sweep, export at a target loudness.
// Plus: punch-in loop takes, effects + "sounds like", bounce, loop tool, phone layouts, no console errors.

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'al-e2e3-'));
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
  catch (e) { failed++; console.log('  ✗ ' + name + '\n     ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n     ')); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

(async () => {
  const { parseWAV } = await import(path.join(ROOT, 'audio-lab/js/util/wav.js'));
  const { measureLoudness } = await import(path.join(ROOT, 'audio-lab/js/util/loudness.js'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const AL = (fn, a) => page.evaluate(fn, a);

  await step('boot and start from the Battle Loop template', async () => {
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => window.AudioLab && AudioLab.samples.all().length >= 20, null, { timeout: 30000 });
    await page.click('body');
    await page.click('#menuBtn'); await page.locator('.menu-item', { hasText: 'template' }).click();
    await page.locator('.tpl', { hasText: 'Battle Loop' }).click();
    await page.waitForSelector('.keys-view');
  });

  await step('Record view explains, then opens the microphone; meter moves', async () => {
    await page.click('#nav [data-view=record]');
    await page.waitForSelector('.rec-intro');
    assert((await page.locator('.rec-intro').innerText()).includes('never uploads'), 'privacy note');
    await page.locator('.rec-intro .btn').click();
    await page.waitForSelector('.rec-big', { timeout: 10000 });
    await page.waitForTimeout(800);
    const scale = await page.$eval('.in-fill', e => e.style.transform);
    assert(/scaleX\(0\.[1-9]|scaleX\(1/.test(scale), 'meter moving: ' + scale);
  });

  let recId;
  await step('quick sample: record, auto-trim + normalise, save and open in the editor', async () => {
    await page.locator('.rec-big').click();
    await page.waitForTimeout(1600);
    await page.locator('.rec-big').click();
    await page.waitForSelector('.rec-result');
    await page.locator('.rec-name').fill('My foley');
    await page.locator('.rec-result .btn', { hasText: 'Save & edit' }).click();
    await page.waitForSelector('.editor-sheet .ed-canvas');
    recId = await AL(() => AudioLab.samples.all().find(s => s.name === 'My foley').id);
    const s = await AL(id => { const r = AudioLab.samples.get(id); return { lic: r.licence.licence, dur: r.duration, origin: r.origin }; }, recId);
    assert(s.lic === 'Own recording' && s.origin === 'recording' && s.dur > 0.5, JSON.stringify(s));
  });

  await step('editor: select, trim, normalise, undo/redo, apply permanently', async () => {
    const before = await AL(id => AudioLab.samples.get(id).duration, recId);
    const c = await page.locator('.ed-canvas').boundingBox();
    await page.mouse.move(c.x + c.width * 0.1, c.y + c.height / 2); await page.mouse.down();
    await page.mouse.move(c.x + c.width * 0.6, c.y + c.height / 2, { steps: 5 }); await page.mouse.up();
    await page.locator('.ed-tools .chip', { hasText: 'Trim to selection' }).click();
    await page.locator('.editor .seg-btn', { hasText: 'Fix' }).click();
    await page.locator('.ed-tools .chip', { hasText: 'Normalise peak' }).click();
    await page.locator('.ed-bar .chip', { hasText: '↶' }).click();
    await page.locator('.ed-bar .chip', { hasText: '↷' }).click();
    const apply = page.locator('.editor .btn.danger');
    await apply.click(); await apply.click();
    await page.waitForFunction(([id, b]) => AudioLab.samples.get(id).duration < b * 0.8, [recId, before]);
    const pk = await AL(async id => { const b = await AudioLab.engine.getBuffer(id); let p = 0; for (let c = 0; c < b.numberOfChannels; c++) for (const v of b.getChannelData(c)) p = Math.max(p, Math.abs(v)); return p; }, recId);
    assert(Math.abs(20 * Math.log10(pk) + 1) < 0.3, 'peak −1 dBFS, got ' + (20 * Math.log10(pk)).toFixed(2));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.editor-sheet', { state: 'detached' });
  });

  await step('editor loop tool: set loop, snap, crossfade, quality indicator', async () => {
    await AL(async () => { const { openEditor } = await import('./js/views/editor.js'); window.__ed = await openEditor('starter-wind-bed'); });
    await page.waitForSelector('.editor-sheet .ed-canvas');
    await page.locator('.editor .seg-btn', { hasText: 'Loop' }).click();
    await AL(() => { const st = window.__ed.state; st.sel = [10000, 10000 + 30011]; });
    await page.locator('.ed-tools .chip', { hasText: 'Set loop from selection' }).click();
    await page.locator('.ed-tools .chip', { hasText: 'Snap to zero' }).click();
    await page.locator('.ed-tools .chip', { hasText: 'Crossfade seam' }).click();
    const q = await page.locator('.loop-q').innerText();
    assert(/clean|small click/.test(q), q);
    await page.locator('.ed-tools .chip', { hasText: 'Listen looped' }).click();
    await page.waitForTimeout(300);
    await AL(() => window.__ed.close());
  });

  await step('slice the drum loop onto drum pads (a pattern rebuilds the loop)', async () => {
    await AL(async () => { const { openEditor } = await import('./js/views/editor.js'); window.__ed = await openEditor('starter-drum-loop-120'); });
    await page.waitForSelector('.editor-sheet .ed-canvas');
    await page.locator('.editor .seg-btn', { hasText: 'Slice' }).click();
    await page.locator('.ed-tools .chip', { hasText: 'Find slices' }).click();
    const n = await AL(() => window.__ed.state.slices.length);
    assert(n >= 8, 'slices ' + n);
    await page.locator('.ed-tools .chip', { hasText: 'Send to drum pads' }).click();
    await page.waitForFunction(() => AudioLab.app.project.tracks.some(t => t.name.startsWith('Sliced')), null, { timeout: 15000 });
    const t = await AL(() => AudioLab.app.project.tracks.find(t => t.name.startsWith('Sliced')));
    const pads = Object.values(t.instrument.params.pads).filter(p => p.sampleId).length;
    const hits = Object.values(t.instrument.patterns.A.cells).flat().filter(Boolean).length;
    assert(pads === 9 && hits >= 9, `pads ${pads}, hits ${hits}`);
    await AL(() => window.__ed.close());
  });

  await step('mixer: add reverb on a send (creates the Reverb bus)', async () => {
    await page.click('#nav [data-view=mixer]');
    await page.waitForSelector('.strip');
    await page.locator('.strip').nth(1).locator('button.fx-slot', { hasText: 'FX' }).click(); // Bass
    const send = page.locator('.al-sheet input[aria-label="Reverb send"]');
    await send.focus(); for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
    const p = await AL(() => ({ buses: AudioLab.app.project.buses.map(b => b.name), send: AudioLab.app.project.tracks[1].sends['bus-reverb'] }));
    assert(p.buses.includes('Reverb') && p.send >= 0.3, JSON.stringify(p));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.strip.bus');
  });

  await step('effects: add a filter, "sounds like" chain, editor presets and bypass', async () => {
    await page.locator('.strip').nth(2).locator('button.fx-slot', { hasText: 'FX' }).click(); // Lead
    await page.locator('.al-sheet .btn', { hasText: 'Add effect' }).click();
    await page.locator('.menu-item', { hasText: 'Filter' }).click();
    await page.waitForSelector('.fx-editor');
    await page.locator('.fx-editor .chip', { hasText: 'Wobble 1/8' }).click();
    await page.locator('.fx-editor .chip', { hasText: 'On' }).first().click();
    await page.keyboard.press('Escape');
    await page.locator('.al-sheet .btn', { hasText: 'Make it sound like' }).click();
    await page.locator('.menu-item', { hasText: 'Radio' }).click();
    const fx = await AL(() => AudioLab.app.project.tracks[2].fx.map(f => f.type + (f.on === false ? '(off)' : '')));
    assert(fx[0] === 'filter(off)' && fx.includes('distortion') && fx.length === 4, fx.join());
    await page.locator('.fx-item .fx-power').first().click(); // back on
    await page.keyboard.press('Escape');
  });

  await step('automate a filter sweep on the Lead filter', async () => {
    await page.locator('.strip').nth(2).locator('button.fx-slot.auto').click();
    await page.waitForSelector('.auto-canvas');
    const val = await page.$eval('.auto-head select', s => [...s.options].find(o => o.text.includes('Filter: Cutoff')).value);
    await page.selectOption('.auto-head select', val);
    await page.locator('.auto-head .chip', { hasText: 'Sweep' }).click();
    // add one point by tapping the canvas
    const c = await page.locator('.auto-canvas').boundingBox();
    await page.mouse.click(c.x + c.width * 0.25, c.y + c.height * 0.3);
    const lane = await AL(v => AudioLab.app.project.tracks[2].automation.find(l => l.target === v), val);
    assert(lane && lane.points.length === 4, 'points ' + (lane && lane.points.length));
    await page.keyboard.press('Escape');
    await AL(() => AudioLab.transport.seek(0));
    await page.keyboard.press('Space'); await page.waitForTimeout(1200); await page.keyboard.press('Space');
  });

  await step('loudness meter shows LUFS while playing', async () => {
    await page.keyboard.press('Space'); await page.waitForTimeout(2500);
    const txt = await page.locator('.loud .l-s').innerText();
    await page.keyboard.press('Space');
    assert(/^-\d+\.\d$/.test(txt), 'short-term LUFS ' + txt);
  });

  await step('export the loop at the Music loudness target (−15 LUFS)', async () => {
    await page.click('#exportBtn');
    await page.locator('.al-sheet .seg-btn', { hasText: 'Loop region' }).click();
    await page.selectOption('.al-sheet select[aria-label=Level]', 'music');
    const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.al-sheet button', { hasText: 'Export WAV' }).click()]);
    const p = path.join(OUT, d.suggestedFilename()); await d.saveAs(p);
    const b = fs.readFileSync(p); const w = parseWAV(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const L = measureLoudness(w.channels, w.sampleRate).integrated;
    assert(Math.abs(L + 15) < 0.6, 'LUFS ' + L.toFixed(2));
    let pk = 0; for (const c of w.channels) for (const v of c) pk = Math.max(pk, Math.abs(v));
    assert(pk <= 0.8913 + 2e-3, 'peak ' + pk);
    await page.waitForSelector('.ok-box');
    assert((await page.locator('.ok-box').innerText()).includes('LUFS'), 'shows loudness');
    await page.keyboard.press('Escape');
  });

  await step('record onto a track with punch-in on the loop: several takes, choose one', async () => {
    await AL(() => AudioLab.app.edit('Short loop', p => { p.loop = { on: true, start: 0, end: 4 }; p.bpm = 140; }, 'loop'));
    await page.click('#nav [data-view=record]');
    await page.locator('.rec-top .seg-btn', { hasText: 'Onto a track' }).click();
    await page.selectOption('.rec-wrap select[aria-label="Record onto track"]', '__new');
    await page.locator('.rec-big').click();
    await page.waitForTimeout(1714 /* count-in */ + 1714 * 2.6);
    await page.locator('.rec-big').click();
    await page.waitForFunction(() => AudioLab.app.project.tracks.some(t => t.clips.some(c => c.takes && c.takes.length >= 2)), null, { timeout: 10000 });
    const clip = await AL(() => AudioLab.app.project.tracks.flatMap(t => t.clips).find(c => c.takes));
    assert(clip.start === 0 && Math.abs(clip.length - 4) < 1e-6, 'clip fills the loop region');
    await page.click('#nav [data-view=arrange]');
    await AL(id => AudioLab.app.selectClips([id]), clip.id);
    await page.waitForSelector('.inspector .chip:has-text("1")');
    await page.locator('.inspector .insp-btns .chip', { hasText: /^1$/ }).click();
    assert(await AL(id => { for (const t of AudioLab.app.project.tracks) for (const c of t.clips) if (c.id === id) return c.sampleId === c.takes[0]; }, clip.id), 'take 1 chosen');
    assert(await AL(() => AudioLab.samples.all().filter(s => s.origin === 'take').length) >= 2, 'takes saved');
  });

  await step('bounce tracks to a new Library sample', async () => {
    await page.click('#nav [data-view=mixer]');
    await page.locator('.mixer-view .tool-btn', { hasText: 'Bounce' }).click();
    await page.locator('.al-sheet .btn', { hasText: 'Bounce to Library' }).click();
    await page.waitForFunction(() => AudioLab.samples.all().some(s => s.origin === 'bounce'), null, { timeout: 20000 });
  });

  await step('latency calibration runs without crashing', async () => {
    await page.click('#nav [data-view=record]');
    await page.locator('.rec-settings summary').click();
    await page.locator('.rec-settings .btn', { hasText: 'Calibrate' }).click();
    await page.waitForTimeout(4500);
  });

  await step('autosave keeps effects, buses and automation across a reload', async () => {
    await AL(() => AudioLab.saveNow());
    await page.reload();
    await page.waitForFunction(() => window.AudioLab && AudioLab.app.project);
    const p = await AL(() => ({ fx: AudioLab.app.project.tracks[2].fx.length, auto: AudioLab.app.project.tracks[2].automation.length, buses: AudioLab.app.project.buses.length }));
    assert(p.fx === 4 && p.auto === 1 && p.buses >= 1, JSON.stringify(p));
  });

  await step('phone landscape: Record, Mixer with effects, editor render', async () => {
    const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, permissions: ['microphone'] });
    const pp = await phone.newPage();
    pp.on('pageerror', e => errors.push('[phone] ' + e.message));
    await pp.goto(base + '/audio-lab/');
    await pp.waitForFunction(() => window.AudioLab && AudioLab.samples.all().length >= 20, null, { timeout: 30000 });
    await pp.evaluate(() => document.querySelector('#nav [data-view=record]').click());
    await pp.waitForTimeout(300);
    await pp.screenshot({ path: path.join(OUT, 'phone-record.png') });
    await pp.evaluate(() => document.querySelector('#nav [data-view=mixer]').click());
    await pp.waitForTimeout(300);
    await pp.screenshot({ path: path.join(OUT, 'phone-mixer.png') });
    await pp.evaluate(async () => { const { openEditor } = await import('./js/views/editor.js'); await openEditor('starter-drum-loop-120'); });
    await pp.waitForTimeout(500);
    await pp.screenshot({ path: path.join(OUT, 'phone-editor.png') });
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed. Artifacts in ${OUT}`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
