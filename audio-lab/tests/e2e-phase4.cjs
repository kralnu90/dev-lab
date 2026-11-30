// Phase 4 end-to-end test (Playwright, headless Chromium):  node audio-lab/tests/e2e-phase4.cjs
// Acceptance flow: start the Adaptive Battle template, set up and preview the calm/tension/combat blend,
// export the layer set (stems + loop JSON) and check every file is exactly one loop long and adds up.
// Plus: stems, batch regions, Opus/Ogg export, variations, ambience, gate, FM synth, freeze, CPU pill,
// phone speaker, tuner (fake mic), spectrum, take comping, Sound Lab handoff, tutorial, phone layout, no errors.

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '../..');
const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'al-e2e4-'));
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
  catch (e) { failed++; try { await globalThis.__page.screenshot({ path: path.join(OUT, 'fail-' + failed + '.png') }); const why = await globalThis.__page.evaluate(() => { const el = document.elementFromPoint(innerWidth - 30, 20); return el ? el.className + ' / ' + (el.closest('[class]') || {}).className : ''; }); console.log('     top element: ' + why); for (let i = 0; i < 5; i++) await globalThis.__page.keyboard.press('Escape'); } catch (x) {} console.log('  ✗ ' + name + '\n     ' + String(e && e.stack || e).split('\n').slice(0, 5).join('\n     ')); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

(async () => {
  const { parseWAV } = await import(path.join(ROOT, 'audio-lab/js/util/wav.js'));
  const { readZip } = await import(path.join(ROOT, 'audio-lab/js/util/zip.js'));
  const { readOgg } = await import(path.join(ROOT, 'audio-lab/js/util/compress.js'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, permissions: ['microphone'] });
  const page = await ctx.newPage();
  globalThis.__page = page;
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const AL = (fn, a) => page.evaluate(fn, a);
  const closeSheets = async () => { for (let i = 0; i < 5 && await page.locator('.al-sheet').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); } };
  /** Click and collect `n` downloads. */
  async function downloads(click, n = 1, timeout = 60000) {
    const got = [];
    const p = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`only ${got.length}/${n} downloads`)), timeout);
      page.on('download', async d => { const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f); got.push(f); if (got.length === n) { clearTimeout(t); resolve(got); } });
    });
    await click();
    const r = await p; page.removeAllListeners('download'); return r;
  }
  const exportBtn = () => page.locator('.al-sheet .btn.big');

  let loopSamples = 0;
  await step('boot (starter pack v2 incl. ambience one-shots) and open the Adaptive Battle template', async () => {
    await page.goto(base + '/audio-lab/');
    await page.waitForFunction(() => window.AudioLab && AudioLab.samples.has('starter-thunder') && AudioLab.samples.has('starter-bird-chirp'), null, { timeout: 40000 });
    await page.click('body');
    await page.click('#menuBtn'); await page.locator('.menu-item', { hasText: 'template' }).click();
    await page.locator('.tpl', { hasText: 'Adaptive Battle' }).click();
    await page.waitForSelector('.game-view');
    const info = await AL(() => { const p = AudioLab.app.project; return { n: p.tracks.length, layers: p.tracks.map(t => t.layer), bpm: p.bpm, loop: p.loop }; });
    assert(info.n === 6 && info.layers.filter(Boolean).length === 6, 'six tracks, all in layers');
    loopSamples = Math.round(info.loop.end * 60 / info.bpm * 44100);
  });

  await step('Game view: change a layer, preview the blend with intensity (live mixer gains follow)', async () => {
    assert(await page.locator('.layer-track').count() === 6, 'track rows');
    await page.locator('.layer-preview .btn.small').click(); // play loop
    await page.waitForFunction(() => AudioLab.transport.playing, null, { timeout: 8000 });
    // the blend the live mixer is ramping to (AudioParam.value lags behind in a busy headless browser)
    const g = async () => AL(() => { const p = AudioLab.app.project, gr = AudioLab.engine.graph; return Object.fromEntries(p.tracks.map(t => [t.layer, +(gr.layerGains.get(t.id) ?? 1).toFixed(2)])); });
    await page.locator('.layer-preview .chip', { hasText: 'Calm' }).click(); await page.waitForTimeout(400);
    let v = await g(); assert(v.calm === 1 && v.tension === 0 && v.combat === 0, 'calm only: ' + JSON.stringify(v));
    await page.locator('.layer-preview .chip', { hasText: 'Combat' }).click(); await page.waitForTimeout(400);
    v = await g(); assert(v.calm === 1 && v.tension === 1 && v.combat === 1, 'all in: ' + JSON.stringify(v));
    await page.locator('.layer-preview .seg-btn', { hasText: 'Crossfade' }).click(); await page.waitForTimeout(150);
    await page.locator('.layer-preview .chip', { hasText: 'Tension' }).click(); await page.waitForTimeout(400);
    v = await g(); assert(v.tension === 1 && v.calm === 0 && v.combat === 0, 'crossfade tension: ' + JSON.stringify(v));
    await page.locator('.layer-preview .seg-btn', { hasText: 'Stack' }).click();
    await page.locator('.layer-preview .btn.small').click();
    await page.click('#nav [data-view=mixer]'); await page.waitForTimeout(300);
    await page.waitForTimeout(1200);
    const after = await AL(() => AudioLab.engine.graph.layerGains.size === 0 && [...AudioLab.engine.graph.strips.values()].some(s => s.layer.gain.value > 0.9) ? true : JSON.stringify([AudioLab.engine.graph.layerGains.size, [...AudioLab.engine.graph.strips.values()].map(s => s.layer.gain.value.toFixed(2))]));
    await page.click('#nav [data-view=game]');
    assert(after === true, 'leaving the Game view restores full volume: ' + after);
  });

  await step('ACCEPTANCE: export the layer set → zip with 3 equal-length loop WAVs + loop JSON that add up', async () => {
    await page.locator('.layers-card .btn', { hasText: 'Export layer set' }).click();
    await page.waitForSelector('.al-sheet');
    assert(await page.locator('.al-sheet .seg-btn.on', { hasText: 'Layer set' }).count() === 1, 'layer set chosen');
    assert(await page.locator('.al-sheet .seg-btn.on', { hasText: 'Loop region' }).count() === 1, 'loop range chosen');
    await page.locator('.al-sheet select[aria-label=Level]').selectOption('music');
    const [zip] = await downloads(() => exportBtn().click(), 1, 90000);
    const files = readZip(new Uint8Array(fs.readFileSync(zip)));
    const wavs = files.filter(f => f.name.endsWith('.wav')), json = files.find(f => f.name.endsWith('.json'));
    assert(wavs.length === 3 && json && files.every(f => f.crcOk), 'files: ' + files.map(f => f.name));
    const parsed = wavs.map(w => parseWAV(w.bytes.buffer.slice(w.bytes.byteOffset, w.bytes.byteOffset + w.bytes.length)));
    assert(parsed.every(p => p.channels[0].length === loopSamples), `every layer is exactly ${loopSamples} samples: ${parsed.map(p => p.channels[0].length)}`);
    assert(parsed.every(p => p.loop && p.loop.end === loopSamples), 'smpl loop chunk');
    let sumPeak = 0; for (let i = 0; i < loopSamples; i++) { const s = parsed.reduce((a, p) => a + p.channels[0][i], 0); sumPeak = Math.max(sumPeak, Math.abs(s)); }
    assert(sumPeak <= 0.95, 'layers played together stay under −1 dBFS: ' + sumPeak.toFixed(3));
    assert(parsed.every(p => p.channels[0].some(x => Math.abs(x) > 0.01)), 'no silent layer');
    const a = JSON.parse(new TextDecoder().decode(json.bytes));
    assert(a.type === 'track' && a.tool === 'audio-lab' && a.data.kind === 'layers', 'asset type');
    assert(a.data.loop.endSample === loopSamples && a.data.bpm === 140, 'loop + bpm in JSON');
    assert(a.data.layers.layers.map(l => l.name).join() === 'Calm,Tension,Combat' && a.data.layers.mode === 'stack', 'layers in JSON');
    assert(a.data.layers.layers.every(l => wavs.some(w => w.name === l.file)), 'JSON points at the files');
    fs.writeFileSync(path.join(OUT, 'layers.json'), JSON.stringify(a, null, 2));
    await closeSheets();
  });

  await step('stems by track: one file per track, same length, sum ≈ mix', async () => {
    await AL(() => AudioLab.svc.openExport({ what: 'stems' }));
    await page.waitForSelector('.al-sheet .bounce-list');
    await page.locator('.al-sheet .seg-btn', { hasText: 'Whole song' }).click();
    await page.locator('.al-sheet select[aria-label=Level]').selectOption('off');
    const [zip] = await downloads(() => exportBtn().click(), 1, 90000);
    const files = readZip(new Uint8Array(fs.readFileSync(zip)));
    const wavs = files.filter(f => f.name.endsWith('.wav'));
    assert(wavs.length === 6, 'six stems: ' + wavs.length);
    const lens = wavs.map(w => parseWAV(w.bytes.buffer.slice(w.bytes.byteOffset, w.bytes.byteOffset + w.bytes.length)).channels[0].length);
    assert(new Set(lens).size === 1, 'all the same length');
    await closeSheets();
  });

  await step('batch export marker regions (3 markers + loop = 4 files)', async () => {
    await AL(() => AudioLab.app.edit('markers', p => { p.markers = [{ id: 'a', beat: 0, name: 'Intro' }, { id: 'b', beat: 4, name: 'Victory' }, { id: 'c', beat: 8, name: 'Game Over' }]; }));
    await AL(() => AudioLab.svc.openExport({ what: 'regions' }));
    await page.waitForSelector('.al-sheet .bounce-list');
    assert(await page.locator('.al-sheet .bounce-list .check-row').count() === 4, 'four regions listed');
    const [zip] = await downloads(() => exportBtn().click(), 1, 90000);
    const files = readZip(new Uint8Array(fs.readFileSync(zip)));
    assert(files.filter(f => f.name.endsWith('.wav')).length === 4 && files.some(f => /victory/.test(f.name)), files.map(f => f.name).join());
    const j = JSON.parse(new TextDecoder().decode(files.find(f => f.name.endsWith('.json')).bytes));
    assert(j.data.regions.length === 4 && j.data.regions[1].name === 'Victory', 'regions JSON');
    await closeSheets();
  });

  await step('compressed export: Opus in Ogg via WebCodecs, valid pages, decodes to the right length', async () => {
    await AL(() => AudioLab.svc.openExport({ what: 'mix' }));
    await page.waitForSelector('.al-sheet');
    await page.locator('.al-sheet .seg-btn', { hasText: 'Loop region' }).click();
    await page.locator('.al-sheet .seg-btn', { hasText: 'Compressed' }).click();
    await page.waitForFunction(() => document.querySelector('.al-sheet') && /faster than real time|real time|cannot/.test(document.querySelector('.al-sheet').innerText));
    const [f] = await downloads(() => exportBtn().click(), 2, 60000).then(x => x.filter(n => /\.(ogg|webm|m4a)$/.test(n)));
    assert(f && f.endsWith('.ogg'), 'ogg file: ' + f);
    const bytes = new Uint8Array(fs.readFileSync(f));
    const pages = readOgg(bytes);
    assert(pages.length > 3 && pages.every(p => p.crcOk), 'ogg pages valid');
    const n48 = Math.round(16 * 60 / 140 * 48000);
    assert(pages[pages.length - 1].granule - 312 === n48 || Math.abs(pages[pages.length - 1].granule - (pages[0].packets[0][10] | (pages[0].packets[0][11] << 8)) - n48) < 2, 'end granule = exact loop length');
    const decoded = await page.evaluate(async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const ctx = new OfflineAudioContext(2, 48000, 48000); const buf = await ctx.decodeAudioData(u.buffer); let pk = 0; const d = buf.getChannelData(0); for (const x of d) pk = Math.max(pk, Math.abs(x)); return { len: buf.length, sr: buf.sampleRate, pk }; }, Buffer.from(bytes).toString('base64'));
    assert(Math.abs(decoded.len - n48) < 48 * 3 && decoded.pk > 0.05, 'decodes: ' + JSON.stringify(decoded) + ' want ' + n48);
    assert(bytes.length < 0.2 * n48 * 4, 'much smaller than WAV');
    await page.locator('.al-sheet .seg-btn', { hasText: 'WAV' }).click();
    await closeSheets();
  });

  await step('variation generator: 6 different variations saved to the Library', async () => {
    await page.locator('.tool-card', { hasText: 'Variation' }).click();
    await page.waitForSelector('.al-sheet select[aria-label="Sound to vary"]');
    await page.locator('.al-sheet select[aria-label="Sound to vary"]').selectOption('starter-coin');
    await page.locator('.al-sheet .btn', { hasText: 'Make variations' }).click();
    await page.waitForSelector('.var-item', { timeout: 15000 });
    assert(await page.locator('.var-item').count() === 6, 'six');
    const before = await AL(() => AudioLab.samples.all().length);
    await page.locator('.al-sheet .btn', { hasText: 'Save all' }).click();
    await page.waitForFunction(n => AudioLab.samples.all().length === n + 6, before, { timeout: 10000 });
    const durs = await AL(() => AudioLab.samples.all().filter(s => s.origin === 'variation').map(s => +s.duration.toFixed(3)));
    assert(new Set(durs).size >= 5, 'pitch changes give different lengths: ' + durs);
    const [zip] = await downloads(() => page.locator('.al-sheet .btn', { hasText: '.zip' }).click());
    assert(readZip(new Uint8Array(fs.readFileSync(zip))).length === 7, 'zip of 6 + json');
    await closeSheets();
  });

  await step('ambience builder: forest preset → seamless loop with scattered hits, saved', async () => {
    await page.locator('.tool-card', { hasText: 'Ambience' }).click();
    await page.waitForSelector('.amb-layer');
    await page.locator('.al-sheet .btn', { hasText: 'Build ambience' }).click();
    await page.waitForSelector('.al-sheet .ok-box', { timeout: 20000 });
    const txt = await page.locator('.al-sheet .ok-box').innerText();
    assert(/seamless loop with \d+ one-shot hits/.test(txt), txt);
    await page.locator('.al-sheet .ok-box .btn', { hasText: 'Save to Library' }).click();
    await page.waitForFunction(() => AudioLab.samples.all().some(s => s.origin === 'ambience'), null, { timeout: 8000 });
    const amb = await AL(() => AudioLab.samples.all().find(s => s.origin === 'ambience'));
    assert(Math.abs(amb.duration - 32) < 0.01, 'fitted to 4 × 8 s wind bed: ' + amb.duration);
    await closeSheets();
  });

  await step('gate effect (AudioWorklet) and FM synth play without errors', async () => {
    const r = await AL(async () => {
      const { newFx } = await import('./js/engine/effects.js');
      const p = AudioLab.app.project, bells = p.tracks.find(t => t.instrument.kind === 'fm');
      AudioLab.app.edit('gate', q => { q.tracks.find(t => t.id === bells.id).fx.push(newFx('gate', { threshold: -30 })); }, 'mix');
      await new Promise(r => setTimeout(r, 200));
      const inst = AudioLab.engine.instruments.get(bells.id);
      inst.noteOn(72, 0.9); await new Promise(r => setTimeout(r, 300)); inst.noteOff(72);
      const unit = AudioLab.engine.graph.fxUnit(bells.id, AudioLab.app.project.tracks.find(t => t.id === bells.id).fx[0].id);
      return { fm: inst.constructor.name, gate: !!unit && !unit.unsupported, red: typeof unit.reduction() };
    });
    assert(r.fm === 'FMSynth' && r.gate && r.red === 'number', JSON.stringify(r));
  });

  await step('freeze a track: renders audio, instrument released, plays the frozen clip; unfreeze restores', async () => {
    const id = await AL(() => AudioLab.app.project.tracks.find(t => t.name === 'Lead').id);
    await page.click('#nav [data-view=arrange]');
    await page.locator(`.track-head[data-id="${id}"] .ms-btn[aria-label="Track menu"]`).click();
    await page.locator('.menu-item', { hasText: 'Freeze track' }).click();
    await page.waitForFunction(i => { const t = AudioLab.app.project.tracks.find(x => x.id === i); return t.frozen && t.frozen.sampleId; }, id, { timeout: 20000 });
    const st = await AL(i => { const t = AudioLab.app.project.tracks.find(x => x.id === i); return { inst: !!AudioLab.engine.instruments.get(i), badge: !!document.querySelector(`.track-head[data-id="${i}"] .frozen-badge`), dur: AudioLab.samples.get(t.frozen.sampleId).duration, lib: [...document.querySelectorAll('.lib-item')].length }; }, id);
    assert(!st.inst && st.badge && st.dur > 6, JSON.stringify(st));
    await page.click('#tPlay'); await page.waitForTimeout(600);
    const sounding = await AL(() => AudioLab.transport.instances.size);
    await page.click('#tPlay');
    assert(sounding >= 1, 'frozen clip scheduled');
    await AL(i => AudioLab.app.edit('edit', p => { p.tracks.find(x => x.id === i).clips[0].notes.push({ id: 'zz', pitch: 70, start: 1, length: 1, velocity: 0.5 }); }), id);
    await page.locator(`.track-head[data-id="${id}"] .ms-btn[aria-label="Track menu"]`).click();
    assert(await page.locator('.menu-item', { hasText: 'Refreeze' }).count() === 1, 'stale → refreeze offered');
    await page.locator('.menu-item', { hasText: 'Unfreeze' }).click();
    await page.waitForFunction(i => !AudioLab.app.project.tracks.find(x => x.id === i).frozen && AudioLab.engine.instruments.get(i), id);
  });

  await step('CPU pill shows load + voices; CPU panel lists tracks with freeze buttons', async () => {
    await page.waitForFunction(() => /\d+ v/.test(document.getElementById('cpuTxt').textContent));
    await page.click('#cpuBtn');
    await page.waitForSelector('.load-row');
    assert(await page.locator('.load-row').count() === 6 && /Estimated load/.test(await page.locator('.load-bar').innerText()), 'panel');
    await closeSheets();
  });

  await step('phone speaker check toggles a monitoring-only filter (export unaffected)', async () => {
    await page.click('#phoneBtn');
    assert(await AL(() => AudioLab.engine.phoneSpeaker), 'on');
    assert(await page.locator('#phoneBtn.on').count() === 1, 'button lit');
    await page.click('#phoneBtn');
    assert(!(await AL(() => AudioLab.engine.phoneSpeaker)), 'off');
  });

  await step('tuner hears the fake microphone tone and names a note', async () => {
    await page.click('#nav [data-view=game]');
    await page.locator('.tool-card', { hasText: 'Tuner' }).click();
    await page.locator('.al-sheet .btn', { hasText: 'Start listening' }).click();
    await page.waitForFunction(() => /^[A-G]♯?\d$/.test(document.querySelector('.tun-note').textContent), null, { timeout: 15000 });
    const t = await page.locator('.tun-sub').innerText();
    assert(/Hz/.test(t), t);
    await closeSheets();
    assert(!(await AL(async () => (await import('./js/engine/mic.js')).mic.open)), 'tuner released the microphone');
  });

  await step('spectrum analyser draws for the master', async () => {
    await page.locator('.tool-card', { hasText: 'Spectrum' }).click();
    await page.locator('.al-sheet .btn', { hasText: '▶/■' }).click();
    await page.waitForTimeout(1000);
    const lit = await page.evaluate(() => { const c = document.querySelector('.scope-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 120 || d[i + 1] > 150) n++; return n; });
    await page.locator('.al-sheet .btn', { hasText: '▶/■' }).click();
    assert(lit > 500, 'spectrum pixels: ' + lit);
    await closeSheets();
  });

  await step('take comping: paint take 2 over the middle, save comp → new take in use', async () => {
    const clipId = await AL(async () => {
      const { saveChannels } = await import('./js/storage/samples.js');
      const mk = v => [new Float32Array(44100 * 2).fill(v)];
      const a = await saveChannels(mk(0.2), 44100, { name: 'Vox take 1', tags: ['take'], licence: { licence: 'Own recording' }, origin: 'take' });
      const b = await saveChannels(mk(-0.4), 44100, { name: 'Vox take 2', tags: ['take'], licence: { licence: 'Own recording' }, origin: 'take' });
      const { newTrack } = await import('./js/storage/projects.js');
      let id = 'compclip';
      AudioLab.app.edit('takes', p => { const t = newTrack(p, 'audio', 'Vox'); t.clips.push({ id, sampleId: b.id, takes: [a.id, b.id], start: 0, length: 4.67, offset: 0, phase: 0, gainDb: 0, fadeIn: 0, fadeOut: 0, rate: 1, loop: false, reverse: false, name: 'Vox (take 2)' }); p.tracks.push(t); });
      return id;
    });
    await page.click('#nav [data-view=arrange]');
    await AL(id => AudioLab.app.selectClips([id]), clipId);
    await page.locator('.chip', { hasText: '✂ Comp' }).click();
    await page.waitForSelector('.comp-canvas');
    await page.waitForTimeout(300);
    const box = await page.locator('.comp-canvas').boundingBox();
    // row 0 = take 1: drag across the first half (the clip currently uses take 2)
    await page.mouse.move(box.x + 5, box.y + box.height * 0.25); await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25, { steps: 8 }); await page.mouse.up();
    await page.locator('.al-sheet .btn', { hasText: 'Save comp' }).click();
    await page.waitForFunction(id => { const f = AudioLab.app.findClip(id); return f && f.clip.comps && f.clip.comps.length === 1; }, clipId, { timeout: 8000 });
    const r = await AL(async id => { const f = AudioLab.app.findClip(id); const b = await AudioLab.engine.getBuffer(f.clip.sampleId); const d = b.getChannelData(0); return { start: d[1000], end: d[d.length - 1000], takes: f.clip.takes.length, inUse: f.clip.sampleId === f.clip.comps[0] }; }, clipId);
    assert(Math.abs(r.start - 0.2) < 0.01 && Math.abs(r.end + 0.4) < 0.01 && r.takes === 3 && r.inUse, JSON.stringify(r));
  });

  await step('Sound Lab handoff: params and audio assets arrive via localStorage and .json import', async () => {
    const before = await AL(() => AudioLab.samples.all().filter(s => s.origin === 'sound-lab').length);
    await AL(() => {
      localStorage.setItem('kdl:handoff:audio-lab', JSON.stringify({ asset: KDL.makeAsset('sfx', 'Laser zap', { params: { wave: 'saw', freq: 1400, freqEnd: 200, attack: 0.002, sustain: 0.05, decay: 0.15 } }, { tool: 'sound-lab' }), sent: new Date().toISOString() }));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(n => AudioLab.samples.all().filter(s => s.origin === 'sound-lab').length === n + 1, before, { timeout: 8000 });
    assert(await AL(() => localStorage.getItem('kdl:handoff:audio-lab') === null), 'key removed after import');
    const s = await AL(() => AudioLab.samples.all().find(x => x.name === 'Laser zap'));
    assert(s.licence.source === 'Sound Lab' && s.licence.licence === 'Own work' && s.duration > 0.15, JSON.stringify(s.licence));
    // .json file with audio inside (re-use a WAV we exported)
    const wav = fs.readFileSync(path.join(OUT, fs.readdirSync(OUT).find(f => f.endsWith('.zip') && /variations/.test(f))));
    const w = readZip(new Uint8Array(wav)).find(f => f.name.endsWith('.wav'));
    const assetPath = path.join(OUT, 'soundlab-coin.json');
    fs.writeFileSync(assetPath, JSON.stringify({ kdl: 1, type: 'sfx', name: 'Coin from Sound Lab', tool: 'sound-lab', data: { audio: Buffer.from(w.bytes).toString('base64') } }));
    await page.click('#nav [data-view=game]');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.tool-card', { hasText: 'Sound Lab' }).click()]);
    await chooser.setFiles(assetPath);
    await page.waitForFunction(() => AudioLab.samples.all().some(x => x.name === 'Coin from Sound Lab'), null, { timeout: 8000 });
  });

  await step('tutorial: starts from the menu, ticks off the beat and bassline steps by itself', async () => {
    // fresh project so step 1 has work to do
    await page.click('#menuBtn'); await page.locator('.menu-item', { hasText: 'template' }).click();
    await page.locator('.tpl', { hasText: 'Empty song' }).click();
    await page.waitForTimeout(400);
    await page.click('#menuBtn'); await page.locator('.menu-item', { hasText: 'Tutorial' }).click();
    await page.waitForSelector('.coach');
    assert(/1\. Make a 4-bar beat/.test(await page.locator('.coach').innerText()), 'step 1 shown');
    await page.locator('.coach .btn', { hasText: 'Show me' }).click();
    await page.waitForSelector('.keys-view');
    await AL(() => { const p = AudioLab.app.project, t = p.tracks.find(x => x.instrument && x.instrument.kind === 'drums'); AudioLab.app.edit('beat', q => { const A = q.tracks.find(x => x.id === t.id).instrument.patterns.A; for (const s of [0, 4, 8, 12]) A.cells.kick[s] = { v: 0.9, p: 1 }; }); });
    await page.waitForFunction(() => /2\. Add a bassline/.test(document.querySelector('.coach').innerText), null, { timeout: 5000 });
    await page.locator('.coach .btn', { hasText: 'Show me' }).click();
    await page.waitForTimeout(300);
    await page.locator('.chord-row .chip', { hasText: 'Insert' }).click();
    await page.waitForFunction(() => /3\. Record a sample/.test(document.querySelector('.coach').innerText), null, { timeout: 5000 });
    assert((await AL(() => AudioLab.svc.settings.tutorial.done)).join() === 'beat,bass', 'progress saved');
    await page.locator('.coach .icon-btn[aria-label="Close tutorial"]').click();
  });

  await step('Game view and coach fit a phone held sideways; screenshots', async () => {
    const ph = await browser.newContext({ viewport: { width: 740, height: 360 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const pp = await ph.newPage();
    pp.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await pp.goto(base + '/audio-lab/');
    await pp.waitForFunction(() => window.AudioLab && AudioLab.app.project, null, { timeout: 30000 });
    await pp.locator('#nav [data-view=game]').tap();
    await pp.waitForSelector('.tool-card');
    const navOk = await pp.evaluate(() => { const b = [...document.querySelectorAll('#nav button')].pop().getBoundingClientRect(); return b.bottom <= innerHeight + 1; });
    assert(navOk, 'all six nav buttons fit');
    const overflow = await pp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    assert(!overflow, 'no sideways scroll');
    await pp.screenshot({ path: path.join(OUT, 'phone-game.png') });
    const pt = await ph.newPage(); await pt.setViewportSize({ width: 390, height: 800 });
    await pt.goto(base + '/audio-lab/'); await pt.waitForFunction(() => window.AudioLab && AudioLab.app.project, null, { timeout: 30000 });
    await pt.locator('#nav [data-view=game]').tap(); await pt.waitForSelector('.tool-card');
    await pt.screenshot({ path: path.join(OUT, 'phone-portrait-game.png') });
    await ph.close();
  });

  await step('no console errors', async () => {
    const real = errors.filter(e => !/favicon|Failed to load resource/.test(e));
    assert(!real.length, real.join('\n'));
  });

  console.log(`\n${passed} passed, ${failed} failed · output in ${OUT}`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
