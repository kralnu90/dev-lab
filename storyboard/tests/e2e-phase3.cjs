// Storyboard part 3 end-to-end test (Playwright + Chromium):  node storyboard/tests/e2e-phase3.cjs
// Choices and jumps in the panel view → board shows where panels lead and which are never reached →
// Play stops at a choice, takes the pick (keys and taps), follows jumps and "The end", asks again on replay →
// deleting a target drops the choice (undo restores) → print/script show the flow → video export (real file
// with picture and sound, right size, cancel works) → game cutscene zip (cutscene.json indices, pictures,
// sounds, Godot script, README) → storyboard file keeps choices → phone. No console errors.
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
const SHOTS = process.env.SHOTS;

function wavBytes(sec = 0.5, freq = 440, rate = 22050) {
  const n = Math.round(sec * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 12000), 44 + i * 2);
  return b;
}
/** Read a zip written by the lab (stored entries) into { name: Buffer }. */
function unzip(buf) {
  const out = {};
  let o = 0;
  while (o + 30 <= buf.length && buf.readUInt32LE(o) === 0x04034b50) {
    const method = buf.readUInt16LE(o + 8), size = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28);
    const name = buf.slice(o + 30, o + 30 + nl).toString('utf8');
    if (method !== 0) throw new Error('compressed entry ' + name);
    out[name] = buf.slice(o + 30 + nl + xl, o + 30 + nl + xl + size);
    o += 30 + nl + xl + size;
  }
  return out;
}

(async () => {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sb3-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const sheetEl = () => page.locator('.ts-overlay').last();
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const saved = () => page.waitForFunction(() => document.querySelector('.save-state')?.textContent === '✓ Saved', null, { timeout: 5000 });
  const flow = () => E(() => sbEditor.board.panels.map(p => ({ id: p.id, next: p.next, choices: p.choices.map(c => [c.label, sbEditor.board.panels.findIndex(q => q.id === c.to)]) })));
  const wavFile = path.join(OUT, 'boom.wav'); fs.writeFileSync(wavFile, wavBytes(0.4, 330));

  await step('choices and jumps in the panel view', async () => {
    await page.goto(base + '/storyboard/');
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Wide 16:9' }).click();
    await sheetEl().locator('.tile', { hasText: 'Cutscene' }).click();
    await page.waitForFunction(() => window.sbEditor && sbEditor.board.panels.length === 6);
    // Short panels so playing through is quick; a line of dialogue on each so we can see where we are.
    await E(() => { sbEditor.board.panels.forEach((p, i) => { p.duration = 0.5; p.transition = 'cut'; p.dialogue = [{ who: 'N', line: 'Panel ' + (i + 1) }]; }); sbEditor.render(); });
    await page.locator('.pcard .pc-main').nth(1).click();
    await page.waitForSelector('.sk-live');
    await page.locator('button', { hasText: '＋ Add a choice' }).click();
    await page.fill('input[aria-label="Choice 1 text"]', 'Sneak in');
    await page.locator('button', { hasText: '＋ Add a choice' }).click();
    await page.fill('input[aria-label="Choice 2 text"]', 'Knock');
    const ids = await E(() => sbEditor.board.panels.map(p => p.id));
    await page.selectOption('select[aria-label="Choice 1 goes to"]', ids[4]);
    await page.selectOption('select[aria-label="Choice 2 goes to"]', ids[5]);
    assert(await page.locator('select[aria-label="After this panel"]').isDisabled(), 'jump disabled while there are choices');
    await shot('p3-01-choices');
    // Panel 5 ends the story.
    await page.locator('button[aria-label="Back to the board"]').click();
    await page.locator('.pcard .pc-main').nth(4).click();
    await page.waitForSelector('.sk-live');
    await page.selectOption('select[aria-label="After this panel"]', 'end');
    const f = await flow();
    assert(JSON.stringify(f[1].choices) === JSON.stringify([['Sneak in', 4], ['Knock', 5]]) && f[4].next === 'end', JSON.stringify(f));
    await saved();
  });

  await step('the board shows where panels lead and which are never reached', async () => {
    await page.locator('button[aria-label="Back to the board"]').click();
    const cards = page.locator('.pcard:not(.add-card)');
    assert((await cards.nth(1).innerText()).includes('🔀 “Sneak in” → 5 · “Knock” → 6'), await cards.nth(1).innerText());
    assert((await cards.nth(4).innerText()).includes('⏹ The end'));
    assert(await page.locator('.pc-lost').count() === 2, 'panels 3 and 4 are not reached');
    assert((await cards.nth(2).innerText()).includes('Not reached') && (await cards.nth(3).innerText()).includes('Not reached'));
    await shot('p3-02-board');
  });

  await step('Play stops at the choice, follows the pick, the jump and the end; asks again on replay', async () => {
    await page.locator('button[aria-label="Play"]').first().click();
    await page.waitForFunction(() => window.sbPlayer && sbPlayer.asking, null, { timeout: 6000 });
    assert(!(await E(() => sbPlayer.playing)), 'paused while asking');
    const labels = await page.locator('.pl-choice').allInnerTexts();
    assert(labels.length === 2 && labels[0].includes('Sneak in') && labels[1].includes('Knock'), labels.join('|'));
    await shot('p3-03-ask');
    await page.keyboard.press('2');
    await page.waitForFunction(() => !sbPlayer.asking && document.querySelector('.pl-sub')?.textContent === 'N: Panel 6', null, { timeout: 4000 });
    await page.waitForFunction(() => !sbPlayer.playing, null, { timeout: 4000 });
    assert(JSON.stringify(await E(() => sbPlayer.route)) === '[0,1,5]', 'route');
    // Replay from the end: asks again; tap the first choice.
    await page.keyboard.press(' ');
    await page.waitForFunction(() => sbPlayer.asking, null, { timeout: 4000 });
    await page.locator('.pl-choice', { hasText: 'Sneak in' }).click();
    await page.waitForFunction(() => !sbPlayer.playing && !sbPlayer.asking && sbPlayer.t > 1.4, null, { timeout: 4000 });
    assert(JSON.stringify(await E(() => sbPlayer.route)) === '[0,1,4]', 'panel 5 is "The end": ' + JSON.stringify(await E(() => sbPlayer.route)));
    // ⏭ on the choice panel jumps straight to the question.
    await page.keyboard.press(' ');
    await page.waitForFunction(() => sbPlayer.asking, null, { timeout: 4000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('deleting a panel a choice leads to drops that choice; undo brings it back', async () => {
    await page.locator('.pcard .pc-more').nth(5).click();
    await sheetEl().locator('.menu-item', { hasText: 'Delete' }).click();
    const conf = page.locator('.ts-overlay .btn.danger');
    if (await conf.count()) await conf.click();
    await page.waitForFunction(() => sbEditor.board.panels.length === 5);
    assert(JSON.stringify((await flow())[1].choices) === JSON.stringify([['Sneak in', 4]]), 'Knock dropped');
    await page.locator('.toast', { hasText: 'removed' }).first().waitFor();
    await page.locator('button[aria-label="Undo"]').click();
    assert(JSON.stringify((await flow())[1].choices) === JSON.stringify([['Sneak in', 4], ['Knock', 5]]), 'undo restores the choice');
    await saved();
  });

  await step('print and script show the flow', async () => {
    const t = await E(async () => { const { buildPrint, scriptText } = await import('./js/export.js'); const r = await buildPrint(sbEditor.board, { perPage: 6 }); const x = r.innerText; r.remove(); return x + '\n' + scriptText(sbEditor.board); });
    assert(t.includes('🔀 “Sneak in” → 5') && t.includes('>> The end'), 'flow in print and script');
  });

  await step('video export: a real video with picture and sound, at 720p; cancel works', async () => {
    // A sound on panel 1 so the video has an audio track.
    await page.locator('.pcard .pc-main').first().click();
    await page.waitForSelector('.sk-live');
    await page.locator('button', { hasText: '＋ Add a sound' }).click();
    await sheetEl().locator('.seg button', { hasText: 'File' }).click();
    const chooser = page.waitForEvent('filechooser');
    await sheetEl().locator('button', { hasText: 'Choose an audio file' }).click();
    await (await chooser).setFiles(wavFile);
    await page.waitForFunction(() => sbEditor.board.panels[0].sounds.length === 1);
    await page.locator('button[aria-label="Back to the board"]').click();
    await page.locator('button[aria-label="Export"]').click();
    await sheetEl().locator('button', { hasText: 'Video' }).click();
    await page.locator('.ts-overlay').getByText('follows the first choice').waitFor(); // branching note
    // Cancel straight away: nothing is downloaded.
    await sheetEl().locator('button', { hasText: 'Record the video' }).click();
    await sheetEl().locator('button', { hasText: 'Cancel' }).click();
    await sheetEl().getByText('Cancelled.').waitFor();
    const dl = page.waitForEvent('download', { timeout: 20000 });
    await sheetEl().locator('button', { hasText: 'Record the video' }).click();
    const d = await dl;
    const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f);
    const buf = fs.readFileSync(f);
    if (SHOTS) fs.copyFileSync(f, path.join(SHOTS, 'p3-video-' + d.suggestedFilename()));
    const isWebm = buf.readUInt32BE(0) === 0x1a45dfa3, isMp4 = buf.slice(4, 8).toString() === 'ftyp';
    assert((isWebm && f.endsWith('.webm')) || (isMp4 && f.endsWith('.mp4')), 'video file ' + d.suggestedFilename());
    assert(buf.length > 5000, 'has content: ' + buf.length);
    const info = await E(async b64 => {
      const blob = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))]);
      const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(blob);
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video would not load')); });
      v.currentTime = 0.4; await new Promise(res => { v.onseeked = res; setTimeout(res, 1500); });
      const c = document.createElement('canvas'); c.width = 64; c.height = 36; c.getContext('2d').drawImage(v, 0, 0, 64, 36);
      const d2 = c.getContext('2d').getImageData(32, 18, 1, 1).data;
      return { w: v.videoWidth, h: v.videoHeight, px: [...d2].slice(0, 3), audio: v.mozHasAudio ?? (v.webkitAudioDecodedByteCount !== undefined ? 'n/a' : 'n/a') };
    }, buf.toString('base64'));
    assert(info.w === 1280 && info.h === 720, 'size ' + info.w + 'x' + info.h);
    assert(info.px.every(v => v > 200), 'white paper in the first frame: ' + info.px);
    // The recorder got an audio track (WebM: an Opus/Vorbis codec id appears in the header).
    if (isWebm) assert(buf.slice(0, 4000).toString('latin1').includes('A_OPUS') || buf.slice(0, 4000).toString('latin1').includes('A_VORBIS'), 'audio track in the video');
    await sheetEl().locator('.sheet-head .icon-btn').click();
  });

  await step('game cutscene zip: json with indices, pictures, sounds, Godot player, README', async () => {
    await page.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
    await page.locator('button[aria-label="Export"]').click();
    const dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Game cutscene' }).click();
    const d = await dl;
    assert(d.suggestedFilename() === 'cutscene-cutscene.zip', d.suggestedFilename());
    const f = path.join(OUT, 'cs.zip'); await d.saveAs(f);
    const z = unzip(fs.readFileSync(f));
    const names = Object.keys(z);
    for (const n of ['cutscene.json', 'images/panel-1.png', 'images/panel-6.png', 'audio/boom.wav', 'godot/cutscene_player.gd', 'README.txt']) assert(names.includes(n), 'zip has ' + n + ' (' + names.join(', ') + ')');
    const j = JSON.parse(z['cutscene.json'].toString('utf8'));
    assert(j.format === 'kdl-cutscene' && j.width === 960 && j.panels.length === 6, 'header');
    assert(JSON.stringify(j.panels[1].choices) === JSON.stringify([{ label: 'Sneak in', goto: 4 }, { label: 'Knock', goto: 5 }]), 'choices as indices');
    assert(j.panels[4].next === -1 && j.panels[0].next === 1 && j.panels[5].next === -1, 'next indices');
    assert(j.panels[0].sounds[0].file === 'audio/boom.wav' && j.panels[0].dialogue[0].line === 'Panel 1', 'cues and dialogue');
    assert(z['images/panel-1.png'].slice(1, 4).toString() === 'PNG', 'picture');
    assert(z['godot/cutscene_player.gd'].toString().startsWith('# Cutscene player for Godot 4'), 'Godot script');
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'cutscene.json'), z['cutscene.json']);
    await sheetEl().locator('.sheet-head .icon-btn').click();
  });

  await step('storyboard file keeps choices and jumps', async () => {
    await page.locator('button[aria-label="Export"]').click();
    const dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Storyboard file' }).click();
    const d = await dl; const f = path.join(OUT, 'b.storyboard.json'); await d.saveAs(f);
    await sheetEl().locator('.sheet-head .icon-btn').click();
    await page.locator('button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.home-tiles .tile', { hasText: 'Import' }).click();
    await (await chooser).setFiles(f);
    await page.waitForFunction(() => window.sbEditor && sbEditor.board.panels[1].choices.length === 2);
    const fl = await flow();
    assert(JSON.stringify(fl[1].choices) === JSON.stringify([['Sneak in', 4], ['Knock', 5]]) && fl[4].next === 'end', JSON.stringify(fl));
  });

  await step('phone: choice buttons fit and can be tapped', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    pp.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    pp.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    await pp.goto(base + '/storyboard/');
    await pp.waitForSelector('.home-head');
    const chooser = pp.waitForEvent('filechooser');
    await pp.locator('.home-tiles .tile', { hasText: 'Import' }).tap();
    await (await chooser).setFiles(path.join(OUT, 'b.storyboard.json'));
    await pp.waitForFunction(() => window.sbEditor);
    await pp.locator('.play-top').tap();
    await pp.waitForFunction(() => window.sbPlayer && sbPlayer.asking, null, { timeout: 6000 });
    const box = await pp.locator('.pl-choices').boundingBox();
    assert(box.x >= 0 && box.x + box.width <= 390, 'choices fit: ' + JSON.stringify(box));
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'p3-phone-ask.png') });
    await pp.locator('.pl-choice', { hasText: 'Knock' }).tap();
    await pp.waitForFunction(() => sbPlayer.index === 5, null, { timeout: 4000 });
    // The flow card fits on the phone too.
    await pp.locator('button[aria-label="Close"]').tap();
    await pp.locator('.pcard .pc-main').nth(1).tap();
    await pp.waitForSelector('.choice-row');
    await pp.locator('.choice-row').first().scrollIntoViewIfNeeded();
    const row = await pp.locator('.choice-row').first().boundingBox();
    assert(row.x >= 0 && row.x + row.width <= 390, 'choice row fits');
    const over = await pp.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(over <= 0, 'no sideways scroll');
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'p3-phone-flow.png') });
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close(); srv.close();
  fs.rmSync(OUT, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
