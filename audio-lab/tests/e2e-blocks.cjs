// Audio Lab Blocks (Playwright + Chromium):  node audio-lab/tests/e2e-blocks.cjs
// On a phone: start a tune, tap a block to hear it, tap a lane to drop it, chords follow the bars, lengths, touch
// gestures (swipe scrolls, hold and drag moves, drag up from the tray, drop pushes others aside), edit bar, undo,
// key and tempo remake the blocks. Listens to the live output: adding a block leaves no gap, auditioned blocks are
// in time. Then your own sounds, Arrange, reload, .kdlaudio, the demo tune exported, songs that already exist, and
// the layout sideways, small and on a tablet. No console errors.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'al-blocks-'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wav': 'audio/wav' };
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
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const AL = (fn, arg) => page.evaluate(fn, arg);
  const shot = n => page.screenshot({ path: path.join(OUT, n + '.png') });
  const lanes = () => AL(() => AudioLab.app.project.tracks.map(t => t.clips.slice().sort((a, b) => a.start - b.start).map(c => `${c.name}@${c.start / 4 + 1}+${c.length / 4}`).join(' ')));
  const pad = name => page.locator('.bk-pad', { hasText: name }).first();
  const tab = name => page.locator('.bk-tab', { hasText: name }).tap();
  const BARW = 56, LANEH = 46;
  let area;
  const X = bar => area.x + (bar - 1) * BARW + 12, Y = lane => area.y + (lane - 1) * LANEH + LANEH / 2;
  const measure = async () => { area = await page.locator('.bk-lanes').boundingBox(); };
  const tapCell = async (lane, bar) => { await measure(); await page.touchscreen.tap(X(bar), Y(lane)); };
  const count = () => AL(() => AudioLab.app.project.tracks.reduce((n, t) => n + t.clips.length, 0));
  const place = async (name, lane, bar) => { const n = await count(); await pad(name).tap(); await tapCell(lane, bar); await page.waitForFunction(n => AudioLab.app.project.tracks.reduce((k, t) => k + t.clips.length, 0) > n, n, { timeout: 30000 }); };
  const settled = () => page.waitForFunction(() => document.querySelector('.bk-making.hidden') && AudioLab.app.project.tracks.every(t => t.clips.every(c => !c.sampleId || AudioLab.samples.has(c.sampleId))), null, { timeout: 90000 });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const drag = async (x0, y0, x1, y1, hold = 0) => {
    await touch('touchStart', x0, y0); if (hold) await page.waitForTimeout(hold);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); await page.waitForTimeout(16); }
    await touch('touchEnd'); await page.waitForTimeout(250);
  };

  await step('an untouched song becomes a blocks tune: 140 BPM, A minor, 8 empty lanes', async () => {
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => window.AudioLab && AudioLab.samples.all().length >= 20, null, { timeout: 40000 });
    await page.locator('#nav [data-view="blocks"]').tap();
    await page.locator('button', { hasText: 'Start a tune' }).tap();
    const p = await AL(() => { const p = AudioLab.app.project; return [p.bpm, p.key.root + ' ' + p.key.scale, p.tracks.length, p.tracks.every(t => t.blocks && t.type === 'audio')].join(); });
    assert(p === '140,A minor,8,true', p);
    assert(await page.locator('.bk-hint').isVisible(), 'a hint on the empty lanes');
  });

  await step('tap a block to hear it, tap a lane to drop it in; it is saved for the song but kept out of the Library list', async () => {
    await pad('Kick').tap();
    await page.waitForFunction(() => AudioLab.views.blocks._state.aud && AudioLab.views.blocks._state.aud.src, null, { timeout: 15000 });
    await place('Kick', 1, 1);
    assert((await lanes())[0] === 'Kick@1+4', (await lanes())[0]);
    assert(await AL(() => { const s = AudioLab.samples.get('block-dance1-kick-140'); return s && s.origin === 'block' && Math.abs(s.duration - 240 / 140) < 1e-4; }), 'saved, exactly one bar long');
    await page.locator('#nav [data-view="library"]').tap();
    assert(await page.locator('.lib-card', { hasText: /^▶?Kick/ }).count() === 1, 'only the starter Kick is listed');
    await page.locator('.filters select').first().selectOption('blocks');
    assert(await page.locator('.lib-card').count() === 1, 'Blocks filter shows it');
    await page.locator('.filters select').first().selectOption('all');
    await page.locator('#nav [data-view="blocks"]').tap();
  });

  await step('chords play the bars they sit on; one-shots keep their length; blocks are cut to the space there is', async () => {
    await tab('Chords'); await place('Supersaw', 2, 3);
    const c = await AL(() => AudioLab.app.project.tracks[1].clips[0]);
    assert(Math.abs(c.phase - 2 * 240 / 140) < 1e-4 && c.loop, 'bar 3 starts on the third chord: ' + c.phase);
    await tab('FX'); await place('Crash', 3, 5);
    await page.locator('.bk-len .seg-btn', { hasText: '8' }).tap();
    await tab('Bass'); await place('Rolling', 3, 1);
    await page.locator('.bk-len .seg-btn', { hasText: '4' }).tap();
    assert((await lanes())[2] === 'Rolling Bass@1+4 Crash@5+2', (await lanes())[2]);
  });

  await step('touch: a swipe across blocks scrolls, holding a block picks it up, the tray drags up, a drop pushes others aside', async () => {
    await AL(() => { document.querySelector('.bk-scroll').scrollLeft = 0; }); await measure();
    const before = JSON.stringify(await lanes());
    await drag(X(4), Y(1), X(1), Y(1));
    await page.waitForTimeout(400);
    assert(await AL(() => document.querySelector('.bk-scroll').scrollLeft) > 60 && JSON.stringify(await lanes()) === before, 'swipe scrolls and changes nothing');
    await AL(() => { document.querySelector('.bk-scroll').scrollLeft = 0; }); await page.waitForTimeout(150); await measure();
    await drag(X(3), Y(2), X(1), Y(4), 330);
    assert((await lanes())[1] === '' && (await lanes())[3] === 'Supersaw@1+4', 'held and moved: ' + JSON.stringify(await lanes()));
    assert(await AL(() => AudioLab.app.project.tracks[3].clips[0].phase) === 0, 'and it follows its new bars');
    await tab('Leads'); const b = await pad('Bells').boundingBox();
    await page.locator('.bk-len .seg-btn', { hasText: '1' }).first().tap();
    await drag(b.x + 40, b.y + 20, X(2), Y(4));
    await page.waitForFunction(() => AudioLab.app.project.tracks[3].clips.length === 3, null, { timeout: 20000 });
    assert((await lanes())[3] === 'Supersaw@1+1 Bells@2+1 Supersaw@3+2', (await lanes())[3]);
    assert(await AL(() => Math.abs(AudioLab.app.project.tracks[3].clips.find(c => c.start === 8).phase - 2 * 240 / 140) < 1e-4), 'the part after the gap carries on in time');
    await page.locator('.bk-len .seg-btn', { hasText: '4' }).tap();
    await shot('01-phone');
  });

  await step('picked block: longer, shorter, copy, delete, and undo for each', async () => {
    const before = await lanes();
    await tapCell(1, 2);
    assert(await page.locator('.bk-bar.picked').isVisible(), 'edit bar');
    const act = n => page.locator(`.bk-bar button[aria-label="${n}"]`).tap();
    await act('Longer'); assert((await lanes())[0] === 'Kick@1+8', 'longer: ' + (await lanes())[0]);
    await act('Shorter'); await act('Shorter'); assert((await lanes())[0] === 'Kick@1+3', 'shorter: ' + (await lanes())[0]);
    await act('Copy it to the bars after'); assert((await lanes())[0] === 'Kick@1+3 Kick@4+3', 'copy: ' + (await lanes())[0]);
    await act('Delete'); assert((await lanes())[0] === 'Kick@1+3', 'delete: ' + (await lanes())[0]);
    for (let i = 0; i < 5; i++) await page.locator('#undoBtn').tap();
    assert(JSON.stringify(await lanes()) === JSON.stringify(before), 'undo: ' + JSON.stringify(await lanes()));
  });

  await step('key and tempo: blocks are remade to match, and undo brings the old ones straight back', async () => {
    await settled();
    await page.locator('.bk-key').tap();
    await page.locator('.bk-keys .chip', { hasText: /^D$/ }).tap(); await page.locator('.seg-btn', { hasText: 'Major' }).tap();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => AudioLab.app.project.tracks[3].clips.every(c => /-Dmaj$/.test(c.sampleId)), null, { timeout: 30000 });
    assert(await AL(() => AudioLab.app.project.tracks[0].clips[0].sampleId) === 'block-dance1-kick-140', 'drums have no key');
    await AL(() => AudioLab.app.edit('Tempo', p => { p.bpm = 128; }));
    await page.waitForFunction(() => AudioLab.app.project.tracks.every(t => t.clips.every(c => c.sampleId.includes('-128') && AudioLab.samples.has(c.sampleId))), null, { timeout: 40000 });
    const c = await AL(() => AudioLab.app.project.tracks[3].clips.find(c => c.start === 8));
    assert(Math.abs(c.phase - 2 * 240 / 128) < 1e-4, 'in step at the new tempo');
    for (let i = 0; i < 3; i++) await page.locator('#undoBtn').tap();
    assert(await AL(() => AudioLab.app.project.bpm === 140 && AudioLab.app.project.tracks[3].clips.every(c => /-140-Amin$|-140$/.test(c.sampleId))), 'undone');
  });

  await step('trying lots of keys: old sounds are let go of, the song still has all of its own', async () => {
    for (const k of ['C', 'E', 'F', 'G', 'A']) {
      await AL(k => AudioLab.app.edit('Key', p => { p.key = { root: k, scale: 'minor' }; }), k);
      await page.waitForFunction(k => AudioLab.app.project.tracks.every(t => t.clips.every(c => !/min$|maj$/.test(c.sampleId) || c.sampleId.endsWith('-' + k + 'min'))), k, { timeout: 40000 });
      await settled();
    }
    await page.waitForFunction(() => !AudioLab.samples.all().some(s => /-Cmin$/.test(s.id)), null, { timeout: 15000 });
    const r = await AL(() => { const keys = new Set(AudioLab.samples.all().filter(s => s.origin === 'block').map(s => (s.id.match(/-([A-G]s?)(min|maj)$/) || [])[1])); const inUse = AudioLab.app.project.tracks.flatMap(t => t.clips.map(c => c.sampleId)); return { keys: [...keys].join(), cached: [...AudioLab.engine.resolved.keys()].filter(k => /^block-.*(min|maj)$/.test(k) && !k.endsWith('-Amin')).length, all: inUse.every(id => AudioLab.samples.has(id)) }; });
    assert(r.all && r.cached === 0 && r.keys.split(',').filter(Boolean).length <= 4, JSON.stringify(r));
  });

  // Tap into the live sound: a recorder on the song's output (or the audition channel) with audio-clock times.
  const listen = (what, ms, during) => AL(async ([what, ms, during]) => {
    const e = AudioLab.engine, node = new AudioWorkletNode(e.ctx, 'kdl-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    const got = []; node.port.onmessage = m => { if (m.data.data) got.push(m.data); };
    const src = what === 'audition' ? e.previewGain : e.graph.output; src.connect(node); const mute = e.ctx.createGain(); mute.gain.value = 0; node.connect(mute); mute.connect(e.ctx.destination);
    const awake = new ConstantSourceNode(e.ctx, { offset: 0 }); awake.connect(node); awake.start(); // the recorder is made for a mic, which never goes quiet altogether
    node.port.postMessage('start');
    if (during) await new Function('return (async () => {' + during + '})()')();
    await new Promise(r => setTimeout(r, ms));
    node.port.postMessage('stop'); await new Promise(r => setTimeout(r, 120)); src.disconnect(node); awake.stop();
    const n = got.reduce((a, g) => a + g.data[0].length, 0), x = new Float32Array(n); let o = 0; for (const g of got) { x.set(g.data[0], o); o += g.data[0].length; }
    return { t0: got[0].t, sr: e.ctx.sampleRate, x: Array.from(x), song0: AudioLab.transport._posAt(got[0].t) };
  }, [what, ms, during || '']);

  await step('adding and moving blocks while the song plays leaves no gap in what is already playing', async () => {
    // A steady tone on one lane, everything else muted: any gap or restart shows up as a dip or a jump. Made at the
    // player's own rate: resampled, its ends no longer meet, and the tone itself would click each time it loops (2 s).
    await AL(async () => {
      const { saveChannels } = await import('/audio-lab/js/storage/samples.js');
      const sr = AudioLab.engine.ctx.sampleRate, x = Float32Array.from({ length: sr * 2 }, (_, i) => 0.25 * Math.sin(2 * Math.PI * 300 * i / sr));
      await saveChannels([x], sr, { id: 'tone', name: 'Tone', licence: {}, origin: 'import' });
      AudioLab.app.edit('tone', p => { for (const t of p.tracks) t.mute = true; p.tracks[7].mute = false; p.tracks[7].clips.push({ id: 'tone', sampleId: 'tone', name: 'Tone', start: 0, length: 64, offset: 0, phase: 0, gainDb: 0, fadeIn: 0, fadeOut: 0, rate: 1, loop: true, reverse: false }); });
      await AudioLab.transport.play(0); await new Promise(r => setTimeout(r, 400));
    });
    const r = await listen('song', 900, `
      const v = AudioLab.views.blocks, { blockDef } = await import('/audio-lab/js/engine/blocks.js');
      const it = id => ({ ref: 'dance/' + id, def: blockDef('dance/' + id), name: id });
      await v._place(it('clap'), 4, 0); await new Promise(r => setTimeout(r, 150));
      await v._place(it('hats'), 5, 0); await new Promise(r => setTimeout(r, 150));
      AudioLab.app.edit('x', p => { p.tracks[4].clips = []; }, 'blocks'); await new Promise(r => setTimeout(r, 150));`);
    const w = Math.round(r.sr / 300 * 3); let lo = 9, hi = 0;
    for (let i = 0; i + w < r.x.length; i += w) { let s = 0; for (let k = 0; k < w; k++) s += r.x[i + k] ** 2; s = Math.sqrt(s / w); lo = Math.min(lo, s); hi = Math.max(hi, s); }
    assert(hi > 0.1 && lo / hi > 0.97, `level stays put: ${lo.toFixed(4)} to ${hi.toFixed(4)}`);
    let jump = 0; for (let i = 1; i < r.x.length; i++) jump = Math.max(jump, Math.abs(r.x[i] - r.x[i - 1]));
    assert(jump < 0.25 * 2 * Math.PI * 300 / r.sr * 1.2, 'no clicks: biggest step ' + jump.toFixed(4));
    // (the ordinary full restart, for comparison, does leave one)
    const old = await listen('song', 500, 'await new Promise(r => setTimeout(r, 200)); AudioLab.transport.invalidate();');
    let dip = 9; for (let i = 0; i + w < old.x.length; i += w) { let s = 0; for (let k = 0; k < w; k++) s += old.x[i + k] ** 2; dip = Math.min(dip, Math.sqrt(s / w)); }
    assert(dip / hi < 0.5, 'the test can hear a gap when there is one: ' + (dip / hi).toFixed(3));
  });

  await step('a block tapped while the song plays joins in, in time', async () => {
    await tab('Drums');
    const p = page.locator('.bk-pad', { hasText: 'Kick' }).first();
    await page.waitForFunction(() => !document.querySelector('.bk-pad').classList.contains('wait'));
    const [r] = await Promise.all([listen('audition', 2600), (async () => { await page.waitForTimeout(150); await p.tap(); })()]);
    // The kick block has a kick on every beat: each onset should be on a beat of the song.
    const beat = 60 / 140, on = []; let last = -1;
    for (let i = 64; i < r.x.length; i++) if (Math.abs(r.x[i]) > 0.06) { if (last < 0 || i - last > r.sr * 0.03) on.push(i); last = i; } // a kick = loud after 30 ms of quiet (the first may be joined part-way through)
    const off = on.slice(1).map(i => { const b = (r.song0 + i / r.sr) / beat; return (b - Math.round(b)) * beat * 1000; });
    assert(off.length >= 3 && off.every(ms => Math.abs(ms) < 6), 'ms from the beat: ' + off.map(x => x.toFixed(1)).join(', '));
    await p.tap(); assert(await AL(() => !AudioLab.views.blocks._state.aud), 'tap again stops it');
  });
  await AL(() => { // clear the test tone away, whatever happened above
    AudioLab.transport.stop(0);
    AudioLab.app.edit('clean', p => { p.tracks[7].clips = []; p.tracks[5].clips = []; for (const t of p.tracks) t.mute = false; });
  });

  await step('your own sounds: pick one from the Library, it becomes a block in Vocals', async () => {
    await tab('Vocals'); await page.locator('.bk-pad.add').tap();
    await page.locator('.pick-item', { hasText: 'Coin pickup' }).tap();
    await place('Coin pickup', 8, 2);
    const c = await AL(() => AudioLab.app.project.tracks[7].clips[0]);
    assert(c.own && c.sampleId === 'starter-coin' && c.length === 4 && !c.loop && c.gainDb < 0, JSON.stringify(c));
  });

  await step('it is a normal song in Arrange: moving a block there keeps it in step, and it exports in a .kdlaudio', async () => {
    await page.locator('#nav [data-view="arrange"]').tap();
    assert(await page.locator('.clip').count() >= 6, 'blocks show as clips');
    assert(await AL(() => [...document.querySelectorAll('.clip')].every(c => getComputedStyle(c).backgroundColor !== 'rgba(0, 0, 0, 0)')), 'clips have their track\'s colour');
    await AL(() => AudioLab.app.edit('Move clip', p => { p.tracks[3].clips.find(c => c.start === 8).start = 12; }));
    assert(await AL(() => Math.abs(AudioLab.app.project.tracks[3].clips.find(c => c.start === 12).phase - 3 * 240 / 140) < 1e-4), 'follows its bars');
    const n = await AL(async () => { const P = await import('/audio-lab/js/storage/projects.js'); const b = await P.exportKdlaudio(AudioLab.app.project); return JSON.parse(await b.text()).samples.filter(s => s.origin === 'block').length; });
    assert(n >= 5, 'block sounds travel with the song: ' + n);
    await page.locator('#exportBtn').tap(); await page.waitForSelector('.sheet strong');
    assert(!/null|undefined/.test(await page.locator('.sheet').last().innerText()), 'no stray words in the Export panel');
    await page.keyboard.press('Escape');
    await page.locator('#nav [data-view="blocks"]').tap();
  });

  await step('reload: the song comes back ready to play, nothing needs making again', async () => {
    const before = JSON.stringify(await lanes());
    await AL(() => AudioLab.saveNow()); await page.reload();
    await page.waitForFunction(() => window.AudioLab && AudioLab.app.project && !document.body.classList.contains('booting'), null, { timeout: 30000 });
    assert(JSON.stringify(await lanes()) === before, 'same blocks');
    assert(await AL(() => AudioLab.app.project.tracks.every(t => t.clips.every(c => AudioLab.samples.has(c.sampleId)))), 'all saved');
    await page.waitForFunction(() => !AudioLab.samples.all().some(s => /-128/.test(s.id)), null, { timeout: 20000 }); // blocks from the tempo we tried are tidied away
  });

  await step('the demo tune: every block is made, and it exports loud, clean and without silence', async () => {
    await page.locator('.bk-bar button[aria-label="More"]').tap();
    await page.locator('.menu-item', { hasText: 'demo tune' }).tap();
    await page.waitForFunction(() => AudioLab.app.project.name === 'Blocks demo');
    const r = await AL(async () => { // straight away, while blocks are still being made: the export waits for them
      const { renderProject } = await import('/audio-lab/js/engine/render.js'), { measureLoudness } = await import('/audio-lab/js/util/loudness.js');
      const o = await renderProject(AudioLab.app.project, { fromBeat: 0, toBeat: 160, sampleRate: 44100, tailSec: 0 });
      const bar = Math.round(240 / 140 * 44100), rms = []; for (let b = 0; b < 40; b++) { let s = 0; for (let i = b * bar; i < (b + 1) * bar; i++) s += o.channels[0][i] ** 2; rms.push(Math.sqrt(s / bar)); }
      const hot = o.channels[0].reduce((n, x) => n + (Math.abs(x) > 0.89 ? 1 : 0), 0) / o.length;
      return { len: o.length / 44100, peak: o.peak, lufs: measureLoudness(o.channels, 44100).integrated, quiet: Math.min(...rms), break: rms[18], drop: rms[28], hot };
    });
    assert(Math.abs(r.len - 40 * 240 / 140) < 0.01, 'length ' + r.len);
    assert(r.peak <= 0.8925 && r.lufs > -17 && r.lufs < -10, `peak ${r.peak.toFixed(3)}, ${r.lufs.toFixed(1)} LUFS`);
    assert(r.quiet > 0.01, 'no silent bars: ' + r.quiet); assert(r.drop > r.break * 1.4, 'the drop is bigger than the break');
    assert(r.hot < 0.002, 'hardly touches the limiter: ' + r.hot);
    console.log(`     demo: ${r.len.toFixed(1)} s, ${r.lufs.toFixed(1)} LUFS, peak ${(20 * Math.log10(r.peak)).toFixed(1)} dB`);
    await settled(); await shot('02-demo');
  });

  await step('other songs: blocks join in at their tempo and key; a 3/4 song says why not', async () => {
    await AL(async () => { const { buildTemplate } = await import('/audio-lab/js/storage/templates.js'); await AudioLab.svc.openSong(buildTemplate('town')); });
    await page.locator('button', { hasText: 'Add blocks to' }).tap();
    assert(await AL(() => AudioLab.app.project.tracks.filter(t => t.blocks).length === 6 && AudioLab.app.project.bpm === 100 && AudioLab.app.project.tracks.some(t => t.type === 'instrument')), 'lanes added, song kept');
    await tab('Bass'); await place('Off-beat Bass', 1, 1);
    assert(await AL(() => AudioLab.app.project.tracks.flatMap(t => t.clips).some(c => c.sampleId === 'block-dance1-offbeat-100-Cmaj')), 'made at 100 BPM in C major');
    await AL(async () => { const { buildTemplate } = await import('/audio-lab/js/storage/templates.js'); const p = buildTemplate('town'); p.timeSig = [3, 4]; await AudioLab.svc.openSong(p); });
    assert(/3\/4/.test(await page.locator('.bk-card').innerText()), 'explains 3/4');
  });

  await step('fits a small phone, a phone on its side and a tablet', async () => {
    await page.locator('button', { hasText: 'Start a tune' }).tap();
    await page.waitForSelector('.bk-pads .bk-pad');
    for (const [w, hgt, n] of [[360, 640, 'small'], [915, 412, 'sideways'], [800, 1280, 'tablet'], [1366, 768, 'laptop']]) {
      await page.setViewportSize({ width: w, height: hgt }); await page.waitForTimeout(350);
      for (const c of ['Drums', 'Vocals']) {
        await page.locator('.bk-tab').nth(c === 'Drums' ? 0 : 5).tap(); await page.waitForTimeout(100);
        const r = await AL(() => { const f = s => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth + 1; }; const p = [...document.querySelectorAll('.bk-pad')].map(e => e.getBoundingClientRect()); const v = document.querySelector('.bk-scroll').getBoundingClientRect(); return { bar: f('.bk-bar'), tabs: f('.bk-tabs'), pad: Math.min(...p.map(r => Math.min(r.width, r.height))), lanes: (v.height - 28) / parseFloat(getComputedStyle(document.querySelector('.bk-canvas')).getPropertyValue('--lane')), side: document.documentElement.scrollWidth <= innerWidth }; });
        assert(r.bar && r.tabs && r.side, `${n} ${c}: something is cut off ${JSON.stringify(r)}`);
        assert(r.pad >= 44 && r.lanes >= 2.9, `${n} ${c}: ${JSON.stringify(r)}`);
      }
      await shot('03-' + n);
    }
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });
  console.log(`\n${passed} passed, ${failed} failed · screenshots in ${OUT}`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
