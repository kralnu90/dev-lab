// Sound Lab end-to-end test (Playwright + Chromium, headless):  node sound-lab/tests/e2e.cjs
// Launcher → new sound → generators, mutate, sliders, slide toggle, wave, undo → play → WAV / JSON export
// (headers and exact length checked) → Send to Audio Lab (Audio Lab imports it) → Audio Lab's "Send to
// Sound Lab" arrives as a sample → trim / pitch / reverse → import files → library actions → Export all
// zip → reload → offline → phone layout. Fails on any console error.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wav': 'audio/wav' };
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
function unzip(buf) {
  const out = {}; let o = 0;
  while (buf.readUInt32LE(o) === 0x04034b50) {
    const size = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28);
    out[buf.slice(o + 30, o + 30 + nl).toString()] = buf.slice(o + 30 + nl + xl, o + 30 + nl + xl + size);
    o += 30 + nl + xl + size;
  }
  return out;
}

(async () => {
  const { encodeWAV, parseWAV } = await import(path.join(ROOT, 'audio-lab/js/util/wav.js'));
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-e2e-'));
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
  const params = () => E(() => ({ ...slEditor.sound.params }));
  const sheetEl = () => page.locator('.ts-overlay').last();
  const wavFromDownload = async dl => parseWAV(new Uint8Array(fs.readFileSync(await dl.path())).buffer);

  await step('launcher shows Sound Lab as ready and opens it', async () => {
    await page.goto(base + '/');
    const tile = page.locator('#toolGrid a, #toolGrid button').filter({ hasText: 'Sound Lab' });
    assert(!(await tile.textContent()).includes('Coming soon'), 'ready');
    await tile.click();
    await page.waitForURL(/sound-lab/);
    await page.waitForSelector('.home-head');
  });

  await step('New sound makes a pickup and opens the editor', async () => {
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.slEditor && slEditor.sound);
    const s = await E(() => ({ kind: slEditor.sound.kind, name: slEditor.sound.name, cat: slEditor.sound.category }));
    assert(s.kind === 'synth' && s.name === 'Pickup 1' && s.cat === 'coin', JSON.stringify(s));
    assert(await page.locator('.gen').count() === 10, '9 generators + mutate');
  });

  await step('generators replace the sound (auto-named), mutate tweaks it, undo goes back', async () => {
    const coin = await params();
    await page.locator('.gen', { hasText: 'Laser' }).click();
    const laser = await params();
    assert(laser.freqEnd < laser.freq && (await E(() => slEditor.sound.name)) === 'Laser 1', 'laser: ' + JSON.stringify(laser));
    await page.locator('.gen.mutate').click();
    const m = await params();
    assert(m.wave === laser.wave && JSON.stringify(m) !== JSON.stringify(laser), 'mutated');
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    assert(JSON.stringify(await params()) === JSON.stringify(coin), 'back to the coin');
    await page.keyboard.press('Control+Shift+Z');
    assert(JSON.stringify(await params()) === JSON.stringify(laser), 'redo');
  });

  await step('sliders change settings (value label too), slide toggle, wave choice; one undo per drag', async () => {
    const det = page.locator('details.group', { hasText: 'Pitch' });
    const slider = det.locator('input[aria-label="Pitch"]');
    await slider.fill('500'); // middle of a 30–4000 Hz log slider ≈ 346 Hz
    const f = (await params()).freq;
    assert(Math.abs(f - 346) < 2, 'freq ' + f);
    assert((await slider.locator('xpath=following-sibling::span').textContent()) === `${Math.round(f)} Hz`, 'label');
    await det.locator('input[aria-label="Slide to on/off"]').click();
    assert((await params()).freqEnd === null, 'slide off');
    await page.locator('.seg button', { hasText: 'Noise' }).click();
    assert((await params()).wave === 'noise');
    await page.keyboard.press('Control+z');
    assert((await params()).wave !== 'noise', 'wave undone');
    await page.keyboard.press('Control+z');
    assert((await params()).freqEnd !== null, 'slide undone');
  });

  await step('play shows stop then returns to play when the sound ends', async () => {
    await page.waitForFunction(() => document.querySelector('.play-btn').textContent === '▶', null, { timeout: 5000 }); // auto-play from the last undo finishes
    await page.locator('.play-btn').click();
    assert(await page.locator('.play-btn').textContent() === '■', 'playing');
    const dur = await E(() => slEditor.audio.channels[0].length / slEditor.audio.sampleRate);
    await page.waitForFunction(() => document.querySelector('.play-btn').textContent === '▶', null, { timeout: dur * 1000 + 3000 });
  });

  let soundName;
  await step('export WAV at 44.1 and 22 kHz (exact length) and the .json sound file', async () => {
    soundName = await E(() => slEditor.sound.name);
    const n44 = await E(() => slEditor.audio.channels[0].length);
    await page.locator('.export-btn').click();
    let [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Download WAV' }).click()]);
    let w = await wavFromDownload(dl);
    assert(dl.suggestedFilename() === 'laser-1.wav' && w.sampleRate === 44100 && w.channels[0].length === n44, `${dl.suggestedFilename()} ${w.sampleRate} ${w.channels[0].length}/${n44}`);
    await sheetEl().getByRole('radio', { name: '22 kHz' }).click();
    [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Download WAV' }).click()]);
    w = await wavFromDownload(dl);
    assert(dl.suggestedFilename() === 'laser-1-22k.wav' && w.sampleRate === 22050 && Math.abs(w.channels[0].length - n44 / 2) <= 1, '22k');
    await sheetEl().getByRole('radio', { name: '44.1 kHz' }).click();
    [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '💾 Sound file (.json)' }).click()]);
    fs.copyFileSync(await dl.path(), path.join(OUT, 'laser.json'));
    const j = JSON.parse(fs.readFileSync(path.join(OUT, 'laser.json'), 'utf8'));
    assert(j.kdl === 1 && j.type === 'sfx' && j.tool === 'sound-lab' && j.data.params && j.data.audio && j.data.kind === 'synth', 'sfx asset');
  });

  await step('Send to Audio Lab: Audio Lab imports it into its Library', async () => {
    await sheetEl().getByRole('button', { name: '🎚️ Send to Audio Lab' }).click();
    const raw = await E(() => localStorage.getItem('kdl:handoff:audio-lab'));
    const msg = JSON.parse(raw);
    assert(msg.asset.type === 'sfx' && msg.asset.name === soundName && msg.asset.data.params, 'handoff message');
    await page.keyboard.press('Escape');
    await E(() => slEditor.save());
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => !localStorage.getItem('kdl:handoff:audio-lab'), null, { timeout: 15000 });
    await page.waitForFunction(name => document.body.innerText.includes(name), soundName, { timeout: 15000 });
  });

  await step('Audio Lab "Send to Sound Lab" arrives as a sample', async () => {
    // What Audio Lab's sendToSoundLab writes: a `sample` asset with a 16-bit WAV inside.
    const tone = Float32Array.from({ length: 22050 }, (_, i) => 0.6 * Math.sin(i / 8) * (i < 11025 ? 1 : 0.3));
    const b64 = Buffer.from(new Uint8Array(encodeWAV([tone, tone], 44100, 16))).toString('base64');
    await E(b64 => localStorage.setItem('kdl:handoff:sound-lab', JSON.stringify({ asset: { kdl: 1, type: 'sample', name: 'Drum hit', tool: 'audio-lab', data: { audio: b64, mime: 'audio/wav' } }, sent: new Date().toISOString() })), b64);
    await page.goto(base + '/sound-lab/');
    await page.waitForSelector('.toast', { hasText: 'arrived from Audio Lab' });
    assert(await E(() => !localStorage.getItem('kdl:handoff:sound-lab')), 'picked up');
    await page.locator('.toast button', { hasText: 'Open' }).click();
    await page.waitForFunction(() => window.slEditor && slEditor.sound.kind === 'sample');
    const s = await E(() => ({ name: slEditor.sound.name, ch: slEditor.sound.sample.channels.length, n: slEditor.sound.sample.channels[0].length, src: slEditor.sound.source }));
    assert(s.name === 'Drum hit' && s.ch === 2 && s.n === 22050 && s.src === 'audio-lab', JSON.stringify(s));
  });

  await step('sample: drag the trim handle, pitch up, reverse; length follows; undo', async () => {
    const r = await page.locator('.wave').boundingBox();
    const hA = await page.locator('.handle').first().boundingBox();
    await page.mouse.move(hA.x + hA.width / 2, hA.y + hA.height / 2); await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.2, hA.y + hA.height / 2, { steps: 5 }); await page.mouse.up();
    const t = await E(() => slEditor.sound.sample.edits.trimStart);
    assert(Math.abs(t - 0.1) < 0.02, 'trimmed ~0.1 s: ' + t);
    await page.locator('input[aria-label="Pitch"]').fill('750'); // +12 st
    const e = await E(() => ({ ...slEditor.sound.sample.edits }));
    assert(e.pitch === 12, 'pitch ' + e.pitch);
    const n = await E(() => slEditor.audio.channels[0].length);
    assert(Math.abs(n - Math.floor((22050 - Math.round(t * 44100)) / 2)) <= 2, 'half as long after an octave up: ' + n);
    await page.locator('.row', { hasText: 'Reverse' }).locator('input').click();
    assert(await E(() => slEditor.sound.sample.edits.reverse), 'reversed');
    await page.keyboard.press('Control+z');
    assert(!(await E(() => slEditor.sound.sample.edits.reverse)), 'undo');
    await page.locator('.export-btn').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Download WAV' }).click()]);
    const w = await wavFromDownload(dl);
    assert(w.channels.length === 2 && Math.abs(w.channels[0].length - n) <= 1, 'stereo export with the edits');
    await page.keyboard.press('Escape');
  });

  await step('import an audio file and a .json sound file from Home', async () => {
    await page.locator('.ts-top button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    const wavPath = path.join(OUT, 'beep.wav');
    fs.writeFileSync(wavPath, Buffer.from(encodeWAV([Float32Array.from({ length: 8000 }, (_, i) => 0.4 * Math.sin(i / 4))], 16000, 16)));
    const n0 = await page.locator('.sound-card').count();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.tile', { hasText: 'Import' }).click()]);
    await chooser.setFiles([wavPath, path.join(OUT, 'laser.json')]);
    await page.waitForFunction(n => document.querySelectorAll('.sound-card').length === n + 2, n0);
    assert(await page.locator('.sound-card', { hasText: 'beep' }).count() === 1, 'beep sample listed');
  });

  await step('library: card play, rename, duplicate, delete; Export all zip', async () => {
    await page.locator('.sound-card', { hasText: 'beep' }).locator('.card-play').click();
    const card = () => page.locator('.sound-card', { hasText: 'beep' });
    await card().locator('.sc-more').click();
    await page.locator('.menu-item', { hasText: 'Rename' }).click();
    await sheetEl().getByRole('textbox').fill('Beep');
    await sheetEl().getByRole('button', { name: 'Save' }).click();
    await page.waitForSelector('.sound-card >> text=Beep');
    await page.locator('.sound-card', { hasText: 'Beep' }).first().locator('.sc-more').click();
    await page.locator('.menu-item', { hasText: 'Duplicate' }).click();
    await page.waitForSelector('.sound-card >> text=Beep copy');
    await page.locator('.sound-card', { hasText: 'Beep copy' }).locator('.sc-more').click();
    await page.locator('.menu-item', { hasText: 'Delete' }).click();
    await sheetEl().getByRole('button', { name: 'Delete' }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll('.sound-card')].some(c => c.textContent.includes('Beep copy')));
    const count = await page.locator('.sound-card').count();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '📦 Export all' }).click()]);
    const files = unzip(fs.readFileSync(await dl.path()));
    const wavs = Object.keys(files).filter(n => n.endsWith('.wav')), jsons = Object.keys(files).filter(n => n.endsWith('.json'));
    assert(wavs.length === count && jsons.length === count && files['README.txt'], `zip ${wavs.length}/${jsons.length} of ${count}: ${Object.keys(files).join()}`);
    assert(new Set(wavs).size === wavs.length && wavs.includes('beep.wav'), 'unique names');
    const w = parseWAV(new Uint8Array(files['beep.wav']).buffer);
    assert(w.sampleRate === 44100 && Math.abs(w.channels[0].length - 22050) <= 2, 'imported 16 kHz file exported at 44.1 kHz with the same length');
  });

  await step('reload keeps everything; offline after the first visit', async () => {
    const before = await page.locator('.sound-card').count();
    await E(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForSelector('.sound-card');
    assert(await page.locator('.sound-card').count() === before, 'kept');
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.sound-card');
    await page.locator('.sound-card .sc-open').first().click();
    await page.waitForFunction(() => window.slEditor);
    await ctx.setOffline(false);
  });

  await step('phone layout: generators fit, tap makes a sound, sliders usable', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const pg = await phone.newPage();
    pg.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    pg.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await pg.goto(base + '/sound-lab/');
    await pg.locator('.primary-btn').tap();
    await pg.waitForFunction(() => window.slEditor);
    const grid = await pg.locator('.gen-grid').boundingBox();
    assert(grid.width <= 390 && grid.x >= 0, 'grid fits the screen');
    await pg.locator('.gen', { hasText: 'Jump' }).tap();
    assert(await pg.evaluate(() => slEditor.sound.category) === 'jump', 'jump');
    const noScroll = await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert(noScroll, 'no sideways scrolling');
    await pg.screenshot({ path: path.join(OUT, 'phone.png'), fullPage: false });
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed  (artifacts: ${OUT})`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
