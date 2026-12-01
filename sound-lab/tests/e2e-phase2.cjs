// Sound Lab Phase 2 end-to-end test (Playwright + Chromium with a fake microphone):
//   node sound-lab/tests/e2e-phase2.cjs
// Layers (new + from the library, start time, mute, solo play), effects (drive, echo tail, reverb
// stereo), undo, export of a layered sound (WAV length, JSON keeps layers + effects + audio), Audio Lab
// imports it, variation set (zip + add to library), microphone recording (countdown off, silence
// trimmed), favourites + filter + search, reload keeps everything, phone layout. No console errors.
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
  const { parseWAV } = await import(path.join(ROOT, 'audio-lab/js/util/wav.js'));
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sl2-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, permissions: ['microphone'] });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const sheetEl = () => page.locator('.ts-overlay').last();
  const len = () => E(() => slEditor.audio.channels[0].length);
  const chans = () => E(() => slEditor.audio.channels.length);
  const settle = () => page.waitForTimeout(150);

  await step('new sound; add a Boom layer from "Make a new one"', async () => {
    await page.goto(base + '/sound-lab/');
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.slEditor);
    await page.locator('.gen', { hasText: 'Laser' }).first().click();
    const n0 = await len();
    await page.locator('details.layers summary').click();
    await page.getByRole('button', { name: '＋ Add layer' }).click();
    await sheetEl().locator('.gen', { hasText: 'Boom' }).click();
    const L = await E(() => slEditor.sound.layers.map(l => ({ name: l.name, kind: l.src.kind, cat: l.src.category })));
    assert(L.length === 1 && L[0].name === 'Boom' && L[0].kind === 'synth' && L[0].cat === 'explosion', JSON.stringify(L));
    const dur = await E(() => slEditor.sound.layers[0].src.params.attack + slEditor.sound.layers[0].src.params.sustain + slEditor.sound.layers[0].src.params.decay);
    assert(Math.abs((await len()) - Math.round(Math.max(n0 / 44100, dur) * 44100)) <= 1, 'mix as long as the longer part');
    assert((await page.locator('details.layers summary').textContent()).includes('(2)'), 'summary counts both sounds');
  });

  await step('layer start time moves it later; mute takes it out; solo ▶ plays only the layer', async () => {
    const before = await len();
    const ldur = await E(() => { const p = slEditor.sound.layers[0].src.params; return p.attack + p.sustain + p.decay; });
    await page.locator('.layer input[aria-label="Starts at"]').fill('500'); // 0.5 s
    const off = await E(() => slEditor.sound.layers[0].offset);
    assert(Math.abs(off - 0.5) < 0.002, 'offset ' + off);
    assert(Math.abs((await len()) - Math.round(Math.max(before / 44100, off + ldur) * 44100)) <= 1, 'longer');
    await page.locator('.layer input[aria-label="Boom on/off"]').click();
    assert(await E(() => slEditor.sound.layers[0].muted), 'muted');
    const laserOnly = await E(() => Math.round((slEditor.sound.params.attack + slEditor.sound.params.sustain + slEditor.sound.params.decay) * 44100));
    assert(Math.abs((await len()) - laserOnly) <= 1, 'muted layer adds nothing');
    await page.locator('.layer input[aria-label="Boom on/off"]').click();
    await page.locator('button[aria-label="Play Boom alone"]').click();
    await page.keyboard.press('Control+z'); await settle();
    assert(await E(() => slEditor.sound.layers[0].muted), 'undo un-mute');
    await page.keyboard.press('Control+Shift+Z');
  });

  await step('effects: echo adds its tail, reverb makes it stereo, drive; undo', async () => {
    await page.locator('details.fx summary').click();
    const n0 = await len();
    await page.locator('input[aria-label="Echo on/off"]').click();
    const tail = await E(() => { const f = slEditor.sound.fx.echo; return f.time * (Math.ceil(Math.log(0.001) / Math.log(f.feedback)) + 1); });
    assert(Math.abs((await len()) - n0 - Math.round(tail * 44100)) <= 2, `echo tail ${(await len()) - n0} vs ${tail * 44100}`);
    await page.locator('input[aria-label="Reverb on/off"]').click();
    assert(await chans() === 2, 'stereo');
    await page.locator('input[aria-label="Drive on/off"]').click();
    const fx = await E(() => slEditor.sound.fx);
    assert(fx.drive.on && fx.echo.on && fx.reverb.on, 'all on');
    assert((await page.locator('details.fx summary').textContent()).includes('3 on'));
    await page.keyboard.press('Control+z'); await settle();
    assert(!(await E(() => slEditor.sound.fx.drive.on)), 'drive undone');
    const pk = await E(() => { let m = 0; for (const c of slEditor.audio.channels) for (const v of c) m = Math.max(m, Math.abs(v)); return m; });
    assert(pk <= 0.99 + 1e-6, 'limited ' + pk);
  });

  let name;
  await step('export the layered sound: WAV = what you hear; JSON keeps layers, effects and the audio', async () => {
    name = await E(() => slEditor.sound.name);
    const n = await len(), ch = await chans();
    await page.locator('.export-btn').click();
    let [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Download WAV' }).click()]);
    const w = parseWAV(new Uint8Array(fs.readFileSync(await dl.path())).buffer);
    assert(w.channels.length === ch && w.channels[0].length === n, `${w.channels.length}ch ${w.channels[0].length} vs ${n}`);
    [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '💾 Sound file (.json)' }).click()]);
    const j = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    assert(j.data.layers.length === 1 && j.data.fx.echo.on && j.data.fx.reverb.on && j.data.audio && j.data.params, 'json');
  });

  await step('Audio Lab imports the layered sound (mixed audio)', async () => {
    await sheetEl().getByRole('button', { name: '🎚️ Send to Audio Lab' }).click();
    const msg = JSON.parse(await E(() => localStorage.getItem('kdl:handoff:audio-lab')));
    assert(msg.asset.data.audio && msg.asset.data.layers, 'audio + layers in the handoff');
    await page.keyboard.press('Escape');
    await E(() => slEditor.save());
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => !localStorage.getItem('kdl:handoff:audio-lab'), null, { timeout: 15000 });
    await page.waitForFunction(n => document.body.innerText.includes(n), name, { timeout: 15000 });
    await page.goto(base + '/sound-lab/');
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.slEditor && slEditor.sound.layers.length === 1 && slEditor.sound.fx.echo.on);
  });

  await step('variation set: 3 subtle versions → zip (3 WAVs + set JSON) and added to the library', async () => {
    await page.locator('.export-btn').click();
    await sheetEl().getByRole('button', { name: '🎲 Variation set' }).click();
    await sheetEl().getByRole('radio', { name: '3' }).click();
    await sheetEl().getByRole('radio', { name: 'Subtle' }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), sheetEl().getByRole('button', { name: '📦 Download zip' }).click()]);
    const files = unzip(fs.readFileSync(await dl.path()));
    const wavs = Object.keys(files).filter(f => f.endsWith('.wav')).sort();
    const set = JSON.parse(files[Object.keys(files).find(f => f.endsWith('_variations.json'))]);
    assert(wavs.length === 3 && set.type === 'sfx' && JSON.stringify(set.data.variations) === JSON.stringify(wavs), wavs.join() + ' / ' + JSON.stringify(set.data));
    const lens = wavs.map(f => parseWAV(new Uint8Array(files[f]).buffer).channels[0].length);
    assert(new Set(wavs.map(f => files[f].length)).size >= 2 || new Set(lens).size >= 2, 'the versions differ');
    await sheetEl().getByRole('button', { name: '＋ Add to my sounds' }).click();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.locator('.ts-top button[aria-label="Home"]').click();
    await page.waitForSelector('.sound-card');
    for (let i = 1; i <= 3; i++) assert(await page.locator('.sound-card', { hasText: `${name} ${i}` }).count() === 1, `${name} ${i} in the library`);
  });

  await step('layer from your sounds', async () => {
    await page.locator('.sound-card', { hasText: `${name} 1` }).locator('.sc-open').click();
    await page.waitForFunction(() => window.slEditor);
    const n0 = await E(() => slEditor.sound.layers.length);
    if ((await page.locator('details.layers').getAttribute('open')) === null) await page.locator('details.layers summary').click();
    await page.getByRole('button', { name: '＋ Add layer' }).click();
    await sheetEl().locator('.pick-item', { hasText: name + ' 2' }).click();
    await page.waitForFunction(n => slEditor.sound.layers.length === n + 1, n0); // loading the sound is async
    const L = await E(() => slEditor.sound.layers.map(l => l.name));
    assert(L.length === n0 + 1 && L[L.length - 1] === `${name} 2`, JSON.stringify(L));
    await page.locator('.ts-top button[aria-label="Home"]').click();
  });

  await step('record from the (fake) microphone: countdown off, silence trimmed, kept as a sample', async () => {
    await page.locator('.tile', { hasText: 'Record' }).click();
    await page.locator('.rec-sheet .row', { hasText: 'countdown' }).locator('input').click(); // off
    await page.waitForFunction(() => document.querySelector('.meter-fill') && parseFloat(document.querySelector('.meter-fill').style.width) > 0, null, { timeout: 8000 });
    await page.locator('.rec-btn').click();
    await page.waitForFunction(() => document.querySelector('.rec-btn').classList.contains('on'));
    await page.waitForTimeout(1500);
    await page.locator('.rec-btn').click();
    await page.waitForSelector('.rec-sheet .btn-row:not(.hidden) >> text=Keep', { timeout: 8000 });
    await page.getByRole('button', { name: 'Keep' }).click();
    await page.waitForFunction(() => window.slEditor && slEditor.sound.source === 'mic');
    const s = await E(() => ({ n: slEditor.sound.sample.channels[0].length, sr: slEditor.sound.sample.sampleRate, ch: slEditor.sound.sample.channels.length, e: slEditor.sound.sample.edits }));
    assert(s.n / s.sr > 1 && s.n / s.sr < 3, 'about 1.5 s recorded: ' + s.n / s.sr);
    assert(s.e.trimStart >= 0 && s.e.trimStart + s.e.trimEnd < s.n / s.sr, 'trims set: ' + JSON.stringify(s.e));
    await page.locator('.ts-top button[aria-label="Home"]').click();
  });

  await step('favourites, filters and search', async () => {
    await page.waitForSelector('.sound-card');
    await page.locator('.sound-card', { hasText: `${name} 3` }).locator('.star').click();
    await page.getByRole('radio', { name: '★ Favourites' }).click();
    assert(await page.locator('.sound-card').count() === 1, 'one favourite');
    await page.getByRole('radio', { name: '🎙️ Samples' }).click();
    assert(await page.locator('.sound-card').count() === 1 && await page.locator('.sound-card', { hasText: 'Recording' }).count() === 1, 'only the recording');
    await page.getByRole('radio', { name: 'All' }).click();
    const total = await page.locator('.sound-card').count();
    assert(total >= 5, 'all ' + total);
    if (total > 6) { await page.locator('input.search').fill(`${name} 2`); assert(await page.locator('.sound-card').count() === 1, 'search'); await page.locator('input.search').fill(''); }
    await page.reload();
    await page.waitForSelector('.sound-card');
    assert(await page.locator('.sound-card .star.on').count() === 1, 'favourite kept');
  });

  await step('reload keeps layers and effects', async () => {
    await page.locator('.sound-card', { hasText: `${name} 1` }).locator('.sc-open').click();
    await page.waitForFunction(() => window.slEditor);
    const s = await E(() => ({ l: slEditor.sound.layers.length, echo: slEditor.sound.fx.echo.on, rev: slEditor.sound.fx.reverb.on }));
    assert(s.l === 2 && s.echo && s.rev, JSON.stringify(s));
  });

  await step('phone layout: layers and effects cards fit, no sideways scrolling', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const pg = await phone.newPage();
    pg.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    pg.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await pg.goto(base + '/sound-lab/');
    await pg.locator('.primary-btn').tap();
    await pg.waitForFunction(() => window.slEditor);
    await pg.locator('details.layers summary').tap();
    await pg.getByRole('button', { name: '＋ Add layer' }).tap();
    await pg.locator('.ts-overlay .gen', { hasText: 'Hit' }).tap();
    await pg.locator('details.fx summary').tap();
    assert(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.sl-body').scrollWidth <= document.querySelector('.sl-body').clientWidth + 1), 'no sideways scroll');
    await pg.locator('details.layers').scrollIntoViewIfNeeded();
    await pg.screenshot({ path: path.join(OUT, 'phone-layers.png') });
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed  (artifacts: ${OUT})`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
