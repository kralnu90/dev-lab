// Audio Lab end-to-end test (Playwright + Chromium, headless):  node audio-lab/tests/e2e.cjs
// Walks the Phase 1 acceptance flow: import 3 samples with licences, arrange on 3 tracks, edit clips,
// undo/redo, loop, play, mix, export WAV + JSON (checks headers and exact loop length), credits,
// autosave across reload, project manager, .kdlaudio round trip, offline reload, phone layouts,
// and that the launcher and other tool pages still load. Fails on any console error.

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'al-e2e-'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wav': 'audio/wav' };

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { rsp.writeHead(404); rsp.end('nf'); return; }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    }).listen(0, () => res(srv));
  });
}

let passed = 0, failed = 0;
const log = [];
async function step(name, fn) {
  try { await fn(); passed++; log.push('  ✓ ' + name); console.log('  ✓ ' + name); }
  catch (e) { failed++; log.push('  ✗ ' + name + ': ' + (e && e.message)); console.log('  ✗ ' + name + '\n     ' + (e && e.stack || e)); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

(async () => {
  const { encodeWAV, parseWAV } = await import(path.join(ROOT, 'audio-lab/js/util/wav.js'));
  // three test samples: a tone, a noise burst and a 2 s drum-ish loop
  const sr = 44100;
  const mk = (sec, f) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => f(i / sr) * 0.6);
  const fixtures = {
    'tone-a.wav': [mk(1.0, t => Math.sin(2 * Math.PI * 440 * t) * Math.exp(-t * 2))],
    'noise-b.wav': [mk(0.5, t => (Math.random() * 2 - 1) * Math.exp(-t * 8))],
    'loop-c.wav': [mk(2.0, t => Math.sin(2 * Math.PI * 60 * t) * Math.exp(-((t % 0.5) * 12)))],
  };
  const fixDir = fs.mkdtempSync(path.join(os.tmpdir(), 'al-fx-'));
  for (const [n, ch] of Object.entries(fixtures)) fs.writeFileSync(path.join(fixDir, n), Buffer.from(encodeWAV(ch, sr, 16)));

  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const AL = fn => page.evaluate(fn);

  await step('launcher loads, Audio Lab tile is ready', async () => {
    await page.goto(base + '/');
    await page.waitForSelector('#toolGrid .tile');
    const tile = await page.$eval('a[href="audio-lab/"]', a => ({ soon: a.classList.contains('soon'), text: a.textContent }));
    assert(!tile.soon, 'audio-lab tile still marked coming soon');
  });
  await step('other tool pages still open', async () => {
    for (const t of ['pixel-art', 'studio-art', 'tileset-creator', 'sound-lab', 'storyboard']) {
      const r = await page.goto(`${base}/${t}/`); assert(r.ok(), t + ' failed');
    }
  });

  await step('Audio Lab boots and builds the starter pack', async () => {
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => window.AudioLab && AudioLab.samples.all().length >= 20, null, { timeout: 30000 });
    await page.click('body'); // first gesture unlocks audio
    await page.waitForFunction(() => AudioLab.engine.state === 'running', null, { timeout: 5000 });
  });

  await step('import 3 samples with a licence (CC-BY batch form)', async () => {
    await page.click('#nav [data-view=library]');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.lib-view .tool-btn.primary')]);
    await chooser.setFiles(Object.keys(fixtures).map(n => path.join(fixDir, n)));
    await page.waitForSelector('.draft-list .draft');
    assert((await page.$$('.draft')).length === 3, 'three drafts');
    const form = page.locator('.al-sheet');
    await form.locator('input[placeholder="Who made it (username)"]').fill('Test Author');
    await form.locator('select').first().selectOption('CC-BY');
    await page.waitForSelector('.lic-advice.credit');
    await form.locator('.btn-row .btn:not(.ghost)').click();
    await page.waitForFunction(() => AudioLab.samples.all().filter(s => s.origin === 'import').length === 3);
    const lic = await AL(() => AudioLab.samples.all().filter(s => s.origin === 'import').map(s => s.licence.licence + '/' + s.licence.author));
    assert(lic.every(l => l === 'CC-BY/Test Author'), 'licences saved: ' + lic);
  });

  await step('preview a sample', async () => {
    await page.locator('.lib-card', { hasText: 'tone-a' }).click();
    await page.waitForSelector('.lib-card.playing');
  });

  await step('arrange the 3 samples on 3 tracks via the UI', async () => {
    await page.click('#nav [data-view=arrange]');
    await page.waitForSelector('.track-head');
    const names = ['tone-a', 'noise-b', 'loop-c'];
    for (let i = 0; i < 3; i++) {
      await page.locator('.track-head').nth(i).locator('button[title="Add sound"]').click();
      await page.locator('.pick-item', { hasText: names[i] }).click();
    }
    const per = await AL(() => AudioLab.app.project.tracks.map(t => t.clips.length));
    assert(per[0] === 1 && per[1] === 1 && per[2] === 1, 'clips per track ' + per);
  });

  await step('drag a clip to move it (snapped), then undo/redo', async () => {
    const clip = page.locator('.clip').nth(0);
    const box = await clip.boundingBox();
    const ppb = await AL(() => AudioLab.app.project.view.pxPerBeat);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + ppb * 2 + 3, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    const start = await AL(() => AudioLab.app.project.tracks[0].clips[0].start);
    assert(Math.abs(start - 2) < 1e-6, 'moved to beat 2, got ' + start);
    await page.keyboard.press('Control+z');
    assert(await AL(() => AudioLab.app.project.tracks[0].clips[0].start) === 0, 'undo');
    await page.keyboard.press('Control+Shift+z');
    assert(await AL(() => AudioLab.app.project.tracks[0].clips[0].start) === 2, 'redo');
  });

  await step('trim the right edge of a clip', async () => {
    const clip = page.locator('.clip').nth(2); // loop-c, 4 beats long
    await clip.click();
    const box = await clip.boundingBox();
    const before = await AL(() => AudioLab.app.project.tracks[2].clips[0].length);
    await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 4 - 40, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    const after = await AL(() => AudioLab.app.project.tracks[2].clips[0].length);
    assert(after < before && after > 0, `trimmed ${before} → ${after}`);
  });

  await step('fade handle, split at playhead (S), duplicate (Ctrl+D), delete', async () => {
    await page.locator('.clip').nth(2).click();
    // set a fade with the inspector slider via keyboard
    const fade = page.locator('.inspector input[aria-label="Fade in"]');
    await fade.focus(); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    assert(await AL(() => AudioLab.app.project.tracks[2].clips[0].fadeIn) > 0, 'fade in set');
    await AL(() => AudioLab.transport.seek(0.5)); // beat 1
    await page.keyboard.press('s');
    assert(await AL(() => AudioLab.app.project.tracks[2].clips.length) === 2, 'split into 2');
    await page.keyboard.press('Control+d');
    assert(await AL(() => AudioLab.app.project.tracks[2].clips.length) === 3, 'duplicated');
    await page.keyboard.press('Delete');
    assert(await AL(() => AudioLab.app.project.tracks[2].clips.length) === 2, 'deleted');
  });

  await step('set a loop region by dragging the ruler loop strip', async () => {
    await page.waitForTimeout(100);
    const r = await page.locator('.ruler').boundingBox();
    const ppb = await AL(() => AudioLab.app.project.view.pxPerBeat);
    await page.mouse.move(r.x + 3, r.y + 8);
    await page.mouse.down();
    await page.mouse.move(r.x + ppb * 4, r.y + 8, { steps: 6 });
    await page.mouse.up();
    const loop = await AL(() => AudioLab.app.project.loop);
    assert(loop.on && loop.start === 0 && loop.end === 4, 'loop ' + JSON.stringify(loop));
  });

  await step('play with loop + metronome: position advances and wraps', async () => {
    await page.keyboard.press('m');
    await page.keyboard.press('Space');
    await page.waitForTimeout(2600);
    const st = await AL(() => ({ playing: AudioLab.transport.playing, pos: AudioLab.transport.positionSec, wraps: AudioLab.transport.anchors.length }));
    assert(st.playing, 'playing');
    assert(st.pos > 0 && st.pos < 2.01, 'position inside loop ' + st.pos);
    assert(st.wraps >= 2, 'wrapped at least once');
    await page.keyboard.press('Space');
    await page.keyboard.press('m');
    assert(!(await AL(() => AudioLab.transport.playing)), 'stopped');
  });

  await step('mixer: fader, pan, mute, solo update the project', async () => {
    await page.click('#nav [data-view=mixer]');
    await page.waitForSelector('.strip');
    const f = page.locator('.strip').nth(0).locator('.fader');
    const b = await f.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.5, { steps: 5 });
    await page.mouse.up();
    const vol = await AL(() => AudioLab.app.project.tracks[0].volumeDb);
    assert(vol < 0, 'fader lowered volume: ' + vol);
    await page.locator('.strip').nth(1).locator('.ms-row .ms-btn', { hasText: 'M' }).click();
    assert(await AL(() => AudioLab.app.project.tracks[1].mute), 'muted');
    await page.locator('.strip').nth(1).locator('.ms-row .ms-btn', { hasText: 'M' }).click();
    await page.keyboard.press('Control+z'); // undo un-mute
    assert(await AL(() => AudioLab.app.project.tracks[1].mute), 'undo restores mute');
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'mixer-desktop.png') });
  });

  let loopWav;
  await step('export the loop region: WAV header, exact length, loop chunk, JSON asset', async () => {
    await page.click('#exportBtn');
    await page.locator('.al-sheet .seg-btn', { hasText: 'Loop region' }).click();
    const downloads = [];
    page.on('download', d => downloads.push(d));
    await page.locator('.al-sheet button', { hasText: 'Export WAV' }).click();
    await page.waitForSelector('.ok-box', { timeout: 20000 });
    await page.waitForTimeout(1000);
    assert(downloads.length === 2, 'two downloads (wav + json), got ' + downloads.length);
    const wavD = downloads.find(d => d.suggestedFilename().endsWith('.wav'));
    const jsonD = downloads.find(d => d.suggestedFilename().endsWith('.json'));
    assert(wavD.suggestedFilename() === 'my-song_loop_120bpm.wav', 'filename ' + wavD.suggestedFilename());
    const wp = path.join(OUT, wavD.suggestedFilename()); await wavD.saveAs(wp);
    const jp = path.join(OUT, jsonD.suggestedFilename()); await jsonD.saveAs(jp);
    const buf = fs.readFileSync(wp);
    loopWav = parseWAV(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    assert(loopWav.sampleRate === 44100 && loopWav.bitDepth === 16 && loopWav.channels.length === 2, 'format');
    assert(loopWav.channels[0].length === 88200, 'exactly 4 beats at 120 BPM = 88200 samples, got ' + loopWav.channels[0].length);
    assert(loopWav.loop && loopWav.loop.start === 0 && loopWav.loop.end === 88200, 'smpl loop chunk');
    let pk = 0; for (const c of loopWav.channels) for (const v of c) pk = Math.max(pk, Math.abs(v));
    assert(pk > 0.01 && pk <= 0.8913 + 1e-3, 'peak under limiter ceiling: ' + pk);
    const asset = JSON.parse(fs.readFileSync(jp, 'utf8'));
    assert(asset.kdl === 1 && asset.type === 'track' && asset.data.loop.endSample === 88200 && asset.data.bpm === 120, 'asset json');
    assert(asset.data.credits.text.includes('Test Author'), 'credits in json');
    await page.keyboard.press('Escape');
  });

  await step('export whole song at 24-bit / 48 kHz mono', async () => {
    await page.click('#exportBtn');
    await page.locator('.al-sheet .seg-btn', { hasText: 'Whole song' }).click();
    await page.locator('.al-sheet .seg-btn', { hasText: '24-bit' }).click();
    await page.locator('.al-sheet .seg-btn', { hasText: '48 kHz' }).click();
    await page.locator('.al-sheet .seg-btn', { hasText: 'Mono' }).click();
    const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.al-sheet button', { hasText: 'Export WAV' }).click()]);
    const p = path.join(OUT, d.suggestedFilename()); await d.saveAs(p);
    const b = fs.readFileSync(p); const w = parseWAV(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const songBeats = await AL(() => { const p = AudioLab.app.project; let e = 0; for (const t of p.tracks) for (const c of t.clips) e = Math.max(e, c.start + c.length); return Math.ceil(e / 4) * 4; });
    assert(w.bitDepth === 24 && w.sampleRate === 48000 && w.channels.length === 1, 'format 24/48/mono');
    assert(w.channels[0].length === songBeats * 0.5 * 48000, `song length ${w.channels[0].length} vs ${songBeats * 0.5 * 48000}`);
    await page.waitForSelector('.ok-box');
    await page.keyboard.press('Escape');
  });

  await step('credits list for the project', async () => {
    await page.click('#nav [data-view=library]');
    await page.locator('.lib-view .tool-btn', { hasText: 'Credits' }).click();
    const txt = await page.locator('.credits-out').inputValue();
    assert(txt.includes('Test Author') && txt.includes('CC-BY') && txt.includes('tone-a'), txt);
    await page.locator('.al-sheet .seg-btn', { hasText: 'Markdown' }).click();
    assert((await page.locator('.credits-out').inputValue()).startsWith('## '), 'markdown');
    await page.keyboard.press('Escape');
  });

  await step('autosave survives a reload', async () => {
    const before = await AL(() => JSON.stringify(AudioLab.app.project.tracks.map(t => t.clips.map(c => [c.start, c.length]))));
    await AL(() => AudioLab.saveNow());
    await page.reload();
    await page.waitForFunction(() => window.AudioLab && AudioLab.app.project);
    const after = await AL(() => JSON.stringify(AudioLab.app.project.tracks.map(t => t.clips.map(c => [c.start, c.length]))));
    assert(before === after, 'project restored');
  });

  await step('pagehide (suspend) save', async () => {
    await AL(() => AudioLab.app.edit('Rename song', p => { p.name = 'Suspend Test'; }, 'meta'));
    await AL(() => window.dispatchEvent(new Event('pagehide')));
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForFunction(() => window.AudioLab && AudioLab.app.project);
    assert(await AL(() => AudioLab.app.project.name) === 'Suspend Test', 'saved on pagehide');
  });

  await step('project manager: export .kdlaudio, new, duplicate, import, delete', async () => {
    await page.click('#projBtn');
    await page.waitForSelector('.proj-row');
    await page.locator('.proj-row').first().locator('.mini-btn').click();
    const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-item', { hasText: 'Export as .kdlaudio' }).click()]);
    const kp = path.join(OUT, d.suggestedFilename()); await d.saveAs(kp);
    const kd = JSON.parse(fs.readFileSync(kp, 'utf8'));
    assert(kd.kdlaudio === 1 && kd.samples.length === 3, '.kdlaudio has 3 samples');
    // new project
    await page.locator('.al-sheet .btn', { hasText: 'New song' }).click();
    await page.locator('.al-sheet input.field').fill('Second');
    await page.locator('.al-sheet .btn', { hasText: 'Create' }).click();
    await page.waitForFunction(() => AudioLab.app.project.name === 'Second');
    // import kdlaudio
    await page.click('#projBtn');
    const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.al-sheet .btn', { hasText: 'Import .kdlaudio' }).click()]);
    await ch.setFiles(kp);
    await page.waitForFunction(async () => (await AudioLab.projects.list()).some(p => p.name.includes('Suspend Test (imported)')));
    // duplicate first row
    await page.locator('.proj-row').first().locator('.mini-btn').click();
    await page.locator('.menu-item', { hasText: 'Duplicate' }).click();
    await page.waitForFunction(async () => (await AudioLab.projects.list()).some(p => p.name.endsWith('(copy)')));
    // delete the copy
    const row = page.locator('.proj-row', { hasText: '(copy)' }).first();
    await row.locator('.mini-btn').click();
    await page.locator('.menu-item', { hasText: 'Delete' }).click();
    await page.locator('.al-sheet .btn.danger', { hasText: 'Delete song' }).click();
    await page.waitForFunction(async () => !(await AudioLab.projects.list()).some(p => p.name.endsWith('(copy)')));
    const n = await AL(async () => (await AudioLab.projects.list()).length);
    assert(n === 3, 'three projects remain, got ' + n);
    await page.keyboard.press('Escape');
  });

  await step('help, settings, about, tempo panels open', async () => {
    await page.click('#menuBtn'); await page.locator('.menu-item', { hasText: 'Settings' }).click();
    await page.waitForSelector('.al-sheet h2:text("Settings")'); await page.keyboard.press('Escape');
    await page.click('#menuBtn'); await page.locator('.menu-item', { hasText: 'Help' }).click();
    await page.waitForSelector('.shortcuts'); await page.keyboard.press('Escape');
    await page.click('#menuBtn'); await page.locator('.menu-item', { hasText: 'About' }).click();
    const about = await page.locator('.al-sheet').innerText();
    assert(about.includes('Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.') && about.includes('hello@kralnugames.com'), 'credits text');
    await page.keyboard.press('Escape');
    await page.click('#tBpm');
    await page.locator('.al-sheet input[aria-label=BPM]').fill('140');
    await page.locator('.al-sheet input[aria-label=BPM]').press('Tab');
    assert(await AL(() => AudioLab.app.project.bpm) === 140, 'bpm set');
    await page.keyboard.press('Escape');
  });

  await step('works offline after the first visit (service worker)', async () => {
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
    await page.waitForTimeout(1000);
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => window.AudioLab && AudioLab.app.project, null, { timeout: 15000 });
    await ctx.setOffline(false);
  });

  await step('phone landscape + portrait layouts render every view', async () => {
    const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const pp = await phone.newPage();
    pp.on('console', m => { if (m.type() === 'error') errors.push('[phone] ' + m.text()); });
    pp.on('pageerror', e => errors.push('[phone] pageerror: ' + e.message));
    await pp.goto(base + '/audio-lab/');
    await pp.waitForFunction(() => window.AudioLab && AudioLab.samples.all().length >= 20, null, { timeout: 30000 });
    for (const v of ['library', 'arrange', 'keys', 'mixer', 'record']) {
      await pp.tap(`#nav [data-view=${v}]`);
      await pp.waitForTimeout(250);
      await pp.screenshot({ path: path.join(OUT, `phone-landscape-${v}.png`) });
    }
    await pp.tap('#nav [data-view=library]');
    await pp.locator('.lib-card .mini-btn[title="Add to arrangement"]').first().tap();
    await pp.tap('#nav [data-view=arrange]');
    await pp.waitForSelector('.clip');
    await pp.screenshot({ path: path.join(OUT, 'phone-landscape-arrange-clip.png') });
    const overflow = await pp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    assert(!overflow, 'no horizontal page overflow');
    await pp.setViewportSize({ width: 390, height: 844 });
    await pp.waitForTimeout(300);
    assert(await pp.isVisible('#rotateHint'), 'rotate hint on arrange in portrait');
    await pp.screenshot({ path: path.join(OUT, 'phone-portrait-arrange.png') });
    await pp.tap('#nav [data-view=library]');
    await pp.waitForTimeout(200);
    assert(!(await pp.isVisible('#rotateHint')), 'no rotate hint on library');
    await pp.screenshot({ path: path.join(OUT, 'phone-portrait-library.png') });
    await phone.close();
  });

  await step('no console errors', async () => {
    const real = errors.filter(e => !/favicon/.test(e));
    assert(!real.length, real.join('\n'));
  });

  await browser.close();
  srv.close();
  console.log(`\n${passed} passed, ${failed} failed. Artifacts in ${OUT}`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
