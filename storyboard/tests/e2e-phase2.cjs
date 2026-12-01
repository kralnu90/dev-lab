// Storyboard part 2 end-to-end test (Playwright + Chromium):  node storyboard/tests/e2e-phase2.cjs
// Seeds Sound Lab, Audio Lab, Pixel Art and Tileset Creator the way those tools save, then: empty states →
// sticker from an animated Pixel Art sprite (Move: drag, resize handle, flip, turn, copy, order, delete,
// undo) → level as background and as sticker → picture file sticker → sounds from Sound Lab / Audio Lab /
// a file (time, volume, remove + undo) → music (volume, fade) → cast (colours, rename everywhere, add
// speakers) → scene headings on the board and in Play → Play with sound (audio clock, sounds scheduled,
// sprite animates, mute) → storyboard file round trip with everything → zip has the sounds → script
// text → other tools' databases untouched → phone. No console errors.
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
const SHOTS = process.env.SHOTS;

/** A short mono 16-bit WAV (a beep). */
function wavBytes(sec = 0.5, freq = 440, rate = 22050) {
  const n = Math.round(sec * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 12000), 44 + i * 2);
  return b;
}

(async () => {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sb2-e2e-'));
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
  const P = () => E(() => { const p = sbEditor.board.panels[sbEditor.cur]; return { stickers: p.stickers.map(s => ({ name: s.name, x: s.x, y: s.y, w: s.w, rot: s.rot, flip: s.flip, frames: s.frames, pixel: s.pixel, from: s.from })), sounds: p.sounds.map(x => ({ name: x.ref.name, at: x.at, gainDb: x.gainDb, from: x.ref.from, dur: x.ref.duration })), bg: !!p.bg, scene: p.scene }; });
  const saved = () => page.waitForFunction(() => document.querySelector('.save-state')?.textContent === '✓ Saved', null, { timeout: 5000 });
  const wavFile = path.join(OUT, 'whoosh.wav'); fs.writeFileSync(wavFile, wavBytes(0.6, 660));

  await step('empty states point to the other tools (nothing made there yet)', async () => {
    await page.goto(base + '/storyboard/');
    await page.waitForSelector('.home-head');
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await sheetEl().locator('.tile', { hasText: 'Blank' }).click();
    await page.waitForFunction(() => window.sbEditor);
    await page.locator('.pcard .pc-main').first().click();
    await page.waitForSelector('.sk-live');
    await page.locator('button', { hasText: '＋ Add a sticker or level' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Pixel Art' }).click();
    await sheetEl().getByText('No Pixel Art sprites on this device yet.').waitFor();
    await sheetEl().locator('.seg button', { hasText: 'Level' }).click();
    await sheetEl().getByText('No Tileset Creator maps on this device yet.').waitFor();
    await sheetEl().locator('.sheet-head .icon-btn').click();
    await page.locator('button', { hasText: '＋ Add a sound' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Sound Lab' }).click();
    await sheetEl().getByText('No Sound Lab sounds on this device yet.').waitFor();
    await sheetEl().locator('.seg button', { hasText: 'Audio Lab' }).click();
    await sheetEl().getByText("Nothing in Audio Lab's library on this device yet.").waitFor();
    await sheetEl().locator('.sheet-head .icon-btn').click();
    // Looking must not create the other tools' databases.
    const dbs = await E(async () => (await indexedDB.databases()).map(d => d.name).sort());
    assert(JSON.stringify(dbs) === JSON.stringify(['kralnu-storyboard']), 'no other databases created: ' + dbs);
  });

  await step('seed the other tools the way they save', async () => {
    // Sound Lab: a real sound saved by Sound Lab's own code.
    await page.goto(base + '/sound-lab/');
    await page.waitForSelector('.home-head');
    await E(async () => {
      const M = await import('./js/model.js'), G = await import('./js/generate.js'), S = await import('./js/storage.js');
      const s = M.newSynth(G.generate('coin', 42), { name: 'Door creak', category: 'coin' });
      await S.saveSound(s);
    });
    // Tileset Creator: a two-tile level saved by its own code.
    await page.goto(base + '/tileset-creator/');
    await page.waitForSelector('.home-head, .ts-top');
    await E(async () => {
      const M = await import('./js/model.js'), S = await import('./js/storage.js');
      const p = M.createProject({ name: 'Forest', tileW: 8, tileH: 8, mapW: 8, mapH: 4 });
      const tile = rgb => { const px = new Uint8ClampedArray(8 * 8 * 4); for (let i = 0; i < 64; i++) px.set([...rgb, 255], i * 4); return { px, collision: 'none' }; };
      p.tiles = [tile([255, 0, 0]), tile([0, 0, 255])];
      const l = p.map.layers[0]; for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) l.data[y * 8 + x] = x < 4 ? 0 : 1;
      M.addLevel(p, 'Cave', 4, 4); p.map.layers[0].data.fill(1); M.setLevel(p, 0);
      await S.saveProject(p, '');
    });
    // Pixel Art + Audio Lab: their database layout, written directly (their apps are TypeScript / big to drive).
    await page.goto(base + '/storyboard/');
    await page.waitForSelector('.home-head');
    await E(wav => new Promise((res, rej) => {
      const req = indexedDB.open('kralnu-pixel-labs', 3);
      req.onupgradeneeded = () => { const d = req.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('refs', { keyPath: 'projectId' }); const s = d.createObjectStore('snapshots', { keyPath: 'id' }); s.createIndex('projectId', 'projectId'); d.createObjectStore('publishQueue', { keyPath: 'id' }); };
      req.onsuccess = () => {
        const d = req.result, green = 0xff00ff00 >>> 0, yellow = 0xff00ffff >>> 0;
        const half = c => { const a = new Uint32Array(256); for (let i = 0; i < 256; i++) a[i] = (i % 16) < 8 ? c : 0; return a; }; // left half filled, right half see-through
        const sprite = { name: 'Hero', width: 16, height: 16, layers: [{ id: 1, name: 'L', visible: true, opacity: 255 }], frames: [{ id: 2, duration: 100 }, { id: 3, duration: 300 }],
          cels: new Map([['1:2', half(green)], ['1:3', half(yellow)]]), palette: [], paletteName: 'x', grid: null, nextId: 4 };
        const t = d.transaction('projects', 'readwrite');
        t.objectStore('projects').put({ id: 'spr1', name: 'Hero', width: 16, height: 16, frames: 2, updatedAt: Date.now(), createdAt: Date.now(), thumb: '', sprite });
        t.oncomplete = () => {
          d.close();
          const r2 = indexedDB.open('kdl-audio-lab', 1);
          r2.onupgradeneeded = () => { for (const s of ['samples', 'projects', 'recordings', 'presets']) r2.result.createObjectStore(s, { keyPath: 'id' }); };
          r2.onsuccess = () => {
            const d2 = r2.result, t2 = d2.transaction('samples', 'readwrite');
            t2.objectStore('samples').put({ id: 'smp1', name: 'Castle theme', blob: new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), mime: 'audio/wav', duration: 2, tags: ['loop'], created: Date.now(), modified: Date.now() });
            t2.oncomplete = () => { d2.close(); res(); }; t2.onerror = () => rej(t2.error);
          };
          r2.onerror = () => rej(r2.error);
        };
      };
      req.onerror = () => rej(req.error);
    }), [...wavBytes(2, 220)]);
    const counts = await E(async () => (await indexedDB.databases()).map(d => d.name).sort());
    assert(counts.length === 5, 'five tool databases: ' + counts);
  });

  await step('sticker from an animated Pixel Art sprite lands on the panel, crisp and in Move mode', async () => {
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.sbEditor);
    await page.locator('.pcard .pc-main').first().click();
    await page.waitForSelector('.sk-live');
    await page.locator('button', { hasText: '＋ Add a sticker or level' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Pixel Art' }).click();
    await sheetEl().locator('.sprite-item', { hasText: 'Hero' }).click();
    await sheetEl().locator('.menu-item', { hasText: 'Animated (all 2 frames)' }).click();
    await page.waitForFunction(() => sbEditor.board.panels[0].stickers.length === 1);
    const p = await P();
    const st = p.stickers[0];
    assert(st.name === 'Hero' && st.frames === 2 && st.pixel && st.from === 'pixel-art', JSON.stringify(st));
    // 16 px tall sprite on a 540 px panel → whole-number scale (14×) → 224 px wide of 960.
    assert(Math.abs(st.w - 224 / 960) < 1e-6, 'crisp whole-number scale: ' + st.w);
    assert(await E(() => sbEditor.sketch.tool) === 'move', 'Move tool picked');
    assert(await page.locator('.sticker-bar').isVisible(), 'sticker buttons shown');
    // Drawn on the sticker layer: the left half is green, the right half see-through.
    const px = await E(() => { const c = document.querySelector('.sk-stickers').getContext('2d'); return { l: [...c.getImageData(480 - 56, 297, 1, 1).data], r: [...c.getImageData(480 + 56, 297, 1, 1).data] }; });
    assert(px.l[1] > 200 && px.l[0] < 50 && px.l[3] === 255, 'green left half ' + px.l);
    assert(px.r[3] === 0, 'see-through right half ' + px.r);
    await saved();
  });

  await step('Move: drag, resize from the handle, flip, turn, copy, order, delete, undo', async () => {
    const box = await page.locator('.sk-live').boundingBox();
    const k = box.width / 960;
    const at = (x, y) => [box.x + x * k, box.y + y * k];
    // Drag the sticker 120 px right.
    let [x, y] = at(450, 297);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 120 * k, y, { steps: 8 }); await page.mouse.up();
    let st = (await P()).stickers[0];
    assert(Math.abs(st.x - (0.5 + 120 / 960)) < 0.01, 'moved right: ' + st.x);
    // Pull the corner handle outwards: bigger.
    const w0 = st.w;
    const cx = st.x * 960, cy = st.y * 540, hw = st.w * 960 / 2;
    [x, y] = at(cx + hw, cy + hw);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60 * k, y + 60 * k, { steps: 8 }); await page.mouse.up();
    st = (await P()).stickers[0];
    assert(st.w > w0 * 1.2 && Math.abs(st.x - (0.5 + 120 / 960)) < 0.01, 'resized, not moved: ' + w0 + ' → ' + st.w);
    await page.locator('.sticker-bar button[aria-label="Flip"]').click();
    await page.locator('.sticker-bar button[aria-label="Turn 15°"]').click();
    st = (await P()).stickers[0];
    assert(st.flip && st.rot === 15, 'flipped and turned');
    await page.locator('.sticker-bar button[aria-label="Copy"]').click();
    assert((await P()).stickers.length === 2, 'copied');
    await page.locator('.sticker-bar button[aria-label="Send to back"]').click();
    assert(await E(() => sbEditor.board.panels[0].stickers[1].x < sbEditor.board.panels[0].stickers[0].x), 'copy (offset) sent to the back');
    await page.keyboard.press('Delete');
    assert((await P()).stickers.length === 1, 'Delete key removes the picked sticker');
    // Undo four times: delete, order, copy, turn.
    await page.keyboard.press('Control+z'); assert((await P()).stickers.length === 2, 'undo delete');
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    assert((await P()).stickers.length === 1, 'undo copy');
    await page.keyboard.press('Control+z');
    st = (await P()).stickers[0];
    assert(st.rot === 0 && st.flip, 'undo turn (flip kept)');
    // Tapping empty paper deselects; drawing tools hide the sticker bar.
    [x, y] = at(60, 60);
    await page.mouse.click(x, y);
    assert(await E(() => sbEditor.board.panels[0] && document.querySelector('.sticker-bar') === null), 'deselected');
    await page.keyboard.press('p');
    assert(await page.locator('.st-bar-host').isHidden(), 'no sticker bar while drawing');
    // Drawing goes on top of stickers, not into them.
    await page.mouse.move(...at(cx - 40, cy)); await page.mouse.down(); await page.mouse.move(...at(cx + 40, cy), { steps: 5 }); await page.mouse.up();
    await page.waitForFunction(() => sbEditor.board.panels[0].ink);
    assert((await P()).stickers.length === 1, 'pen does not touch stickers');
    await saved();
    await shot('p2-01-sticker');
  });

  await step('a Tileset Creator level as the background (pick a level), and as a sticker', async () => {
    await page.locator('button', { hasText: '＋ Add a sticker or level' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Level' }).click();
    await sheetEl().locator('.sprite-item', { hasText: 'Forest' }).click();
    await sheetEl().locator('.menu-item', { hasText: 'Level 1' }).click();
    await sheetEl().locator('.menu-item', { hasText: 'As the background' }).click();
    await sheetEl().locator('.menu-item', { hasText: 'Fill the panel' }).click();
    await page.waitForFunction(() => sbEditor.board.panels[0].bg);
    const px = await E(() => { const g = document.querySelector('.sk-bg').getContext('2d'); return { l: [...g.getImageData(100, 270, 1, 1).data], r: [...g.getImageData(860, 270, 1, 1).data] }; });
    assert(px.l[0] > 200 && px.l[2] < 50 && px.r[2] > 200 && px.r[0] < 50, 'red tiles left, blue right: ' + px.l + ' / ' + px.r);
    await page.locator('button', { hasText: '＋ Add a sticker or level' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Level' }).click();
    await sheetEl().locator('.sprite-item', { hasText: 'Forest' }).click();
    await sheetEl().locator('.menu-item', { hasText: 'Cave' }).click();
    await sheetEl().locator('.menu-item', { hasText: 'As a sticker' }).click();
    await page.waitForFunction(() => sbEditor.board.panels[0].stickers.length === 2);
    const st = (await P()).stickers[1];
    assert(st.from === 'tileset' && st.name === 'Cave' && st.pixel, JSON.stringify(st));
    await page.locator('.sticker-bar button[aria-label="Delete sticker"]').click();
    assert((await P()).stickers.length === 1);
  });

  await step('a picture file as a sticker', async () => {
    const b64 = await E(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#ff00ff'; g.fillRect(0, 0, 400, 200); return c.toDataURL().split(',')[1]; });
    const f = path.join(OUT, 'logo.png'); fs.writeFileSync(f, Buffer.from(b64, 'base64'));
    await page.locator('button', { hasText: '＋ Add a sticker or level' }).click();
    await sheetEl().locator('.seg button', { hasText: 'File' }).click();
    const chooser = page.waitForEvent('filechooser');
    await sheetEl().locator('button', { hasText: 'Choose a picture' }).click();
    await (await chooser).setFiles(f);
    await page.waitForFunction(() => sbEditor.board.panels[0].stickers.length === 2);
    const st = (await P()).stickers[1];
    assert(st.name === 'logo' && !st.pixel && st.from === 'file', JSON.stringify(st));
    assert(Math.abs(st.w - (0.4 * 540 * 2) / 960) < 1e-6, 'about 40% of the panel height: ' + st.w);
    assert(await page.locator('.st-row').count() === 2, 'listed in the Stickers card');
    await saved();
  });

  await step('sounds from Sound Lab, Audio Lab and a file: time, volume, remove + undo', async () => {
    await page.locator('button', { hasText: '＋ Add a sound' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Sound Lab' }).click();
    await sheetEl().locator('button[aria-label="Listen to Door creak"]').click(); // preview works without errors
    await sheetEl().locator('button[aria-label="Use Door creak"]').click();
    await page.waitForFunction(() => sbEditor.board.panels[0].sounds.length === 1);
    let s = (await P()).sounds;
    assert(s[0].name === 'Door creak' && s[0].from === 'sound-lab' && s[0].dur > 0.05 && s[0].at === 0, JSON.stringify(s));
    assert(await E(() => sbEditor.board.panels[0].sounds[0].ref.blob.type) === 'audio/wav', 'rendered to WAV');
    await page.fill('input[aria-label="When Door creak starts (seconds into the panel)"]', '1.25');
    await page.locator('input[aria-label="When Door creak starts (seconds into the panel)"]').press('Tab');
    await page.locator('input[aria-label="Volume of Door creak"]').fill('-6');
    s = (await P()).sounds;
    assert(s[0].at === 1.3 && s[0].gainDb === -6, 'time and volume: ' + JSON.stringify(s[0]));
    await page.fill('input[aria-label="When Door creak starts (seconds into the panel)"]', '99');
    await page.locator('input[aria-label="When Door creak starts (seconds into the panel)"]').press('Tab');
    assert((await P()).sounds[0].at === 3, 'kept inside the panel (3 s)');
    await page.locator('button', { hasText: '＋ Add a sound' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Audio Lab' }).click();
    await sheetEl().locator('button[aria-label="Use Castle theme"]').click();
    await page.waitForFunction(() => sbEditor.board.panels[0].sounds.length === 2);
    await page.locator('button', { hasText: '＋ Add a sound' }).click();
    await sheetEl().locator('.seg button', { hasText: 'File' }).click();
    const chooser = page.waitForEvent('filechooser');
    await sheetEl().locator('button', { hasText: 'Choose an audio file' }).click();
    await (await chooser).setFiles(wavFile);
    await page.waitForFunction(() => sbEditor.board.panels[0].sounds.length === 3);
    s = (await P()).sounds;
    assert(s[1].from === 'audio-lab' && s[2].name === 'whoosh' && Math.abs(s[2].dur - 0.6) < 0.01, JSON.stringify(s));
    await page.locator('button[aria-label="Remove Castle theme"]').click();
    assert((await P()).sounds.length === 2);
    await page.locator('.toast button', { hasText: 'Undo' }).click();
    assert((await P()).sounds.map(x => x.name).join() === 'Door creak,Castle theme,whoosh', 'undo puts it back in place');
    await page.locator('button[aria-label="Remove Castle theme"]').click();
    await saved();
    await shot('p2-02-panel-details');
  });

  await step('scene heading and dialogue; cast colours, rename everywhere, add speakers', async () => {
    await page.fill('input[aria-label="Scene heading"]', 'Castle gate');
    await page.locator('button', { hasText: '＋ Add line' }).click();
    await page.fill('input[aria-label="Line 1: who says it"]', 'Guard');
    await page.fill('textarea[aria-label="Line 1: what they say"]', 'Halt!');
    await page.locator('button[aria-label="Back to the board"]').click();
    // A second panel with a new scene.
    await page.locator('.add-card').click();
    await page.waitForFunction(() => sbEditor.cur === 1 && sbEditor.mode === 'panel');
    await page.locator('button', { hasText: '＋ Add line' }).click();
    await page.fill('input[aria-label="Line 1: who says it"]', 'Hero');
    await page.fill('textarea[aria-label="Line 1: what they say"]', 'Let me in.');
    await page.fill('input[aria-label="Scene heading"]', 'Throne room');
    await page.locator('button[aria-label="Back to the board"]').click();
    const heads = await page.locator('.scene-head').allInnerTexts();
    assert(JSON.stringify(heads) === JSON.stringify(['🎬 Castle gate', '🎬 Throne room']), 'scene headings on the board: ' + heads);
    assert((await page.locator('.pcard').first().innerText()).includes('🔊2') && (await page.locator('.pcard').first().innerText()).includes('🖼️2'), 'card shows sounds and stickers');
    // Cast
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Cast' }).click();
    await sheetEl().locator('button', { hasText: 'Add everyone who speaks (2)' }).click();
    assert(await sheetEl().locator('.cast-row').count() === 2, 'two characters');
    const c0 = await E(() => sbEditor.board.cast[0].color);
    await sheetEl().locator('.cast-sw').first().click();
    assert(await E(() => sbEditor.board.cast[0].color) !== c0, 'colour changed');
    const guard = sheetEl().locator('input[aria-label="Name of character 1"]');
    assert(await guard.inputValue() === 'Guard');
    await guard.fill('Captain'); await guard.press('Tab');
    assert(await E(() => sbEditor.board.panels[0].dialogue[0].who) === 'Captain', 'renamed in dialogue');
    await sheetEl().locator('.sheet-head .icon-btn').click();
    await saved();
  });

  await step('music for the whole board: volume, fade out', async () => {
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Music' }).click();
    await sheetEl().locator('button', { hasText: 'Choose music' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Audio Lab' }).click();
    await sheetEl().locator('button[aria-label="Use Castle theme"]').click();
    await page.waitForFunction(() => sbEditor.board.music);
    await sheetEl().locator('input[aria-label="Music volume in this board"]').fill('-12');
    const m = await E(() => ({ name: sbEditor.board.music.ref.name, gainDb: sbEditor.board.music.gainDb, fade: sbEditor.board.music.fadeOut }));
    assert(m.name === 'Castle theme' && m.gainDb === -12 && m.fade, JSON.stringify(m));
    await sheetEl().locator('.sheet-head .icon-btn').click();
    await saved();
  });

  await step('Play with sound: audio clock, sounds scheduled, cast colour, scene card, sprite animates, mute', async () => {
    await E(() => { sbEditor.board.panels[0].stickers[1].y = 0.1; }); // keep the logo clear of the sprite we sample
    await page.locator('button[aria-label="Play"]').first().click();
    await page.waitForFunction(() => window.sbPlayer && sbPlayer.playing && sbPlayer.audioOn);
    const sched = await E(() => sbPlayer.sound.playing.length);
    assert(sched === 3, 'two panel sounds + music scheduled: ' + sched);
    await page.waitForFunction(() => document.querySelector('.pl-scene')?.textContent === 'Castle gate' && !document.querySelector('.pl-scene').classList.contains('hidden'));
    await page.waitForFunction(() => sbPlayer.t > 0.3);
    const col = await page.locator('.pl-sub b').evaluate(b => b.style.color);
    assert(col && (await page.locator('.pl-sub').innerText()).startsWith('Captain: Halt!'), 'speaker in cast colour: ' + col);
    // The sprite's frame changes over time (green → yellow after 100 ms, loop 400 ms).
    const frames = await E(async () => {
      const seen = new Set(), c = document.querySelector('.pl-canvas'), g = c.getContext('2d');
      const st = sbEditor.board.panels[0].stickers[0];
      for (let i = 0; i < 12; i++) {
        await new Promise(r => setTimeout(r, 70));
        const cx = Math.round(st.x * c.width), cy = Math.round(st.y * c.height);
        // flipped sticker: the filled half is on the right of centre
        const d = g.getImageData(cx + 40, cy + 40, 1, 1).data; seen.add(d[0] > 150 && d[1] > 150 ? 'yellow' : d[1] > 150 ? 'green' : [...d].slice(0,3).join('-'));
      }
      return [...seen];
    });
    assert(frames.includes('green') && frames.includes('yellow'), 'animated sprite: ' + frames);
    // Pause stops all sound; time comes from the audio clock while playing.
    await page.locator('.pl-canvas').click();
    assert(await E(() => !sbPlayer.audioOn && sbPlayer.sound.playing.length === 0), 'pause stops sound');
    await page.keyboard.press('m');
    assert(await E(() => JSON.parse(localStorage.getItem('kdl:storyboard:muted'))) === true, 'mute remembered');
    await page.keyboard.press(' ');
    assert(await E(() => sbPlayer.playing && !sbPlayer.audioOn), 'muted: plays without sound');
    await page.keyboard.press('m');
    assert(await E(() => sbPlayer.audioOn), 'unmuted while playing');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.pl-scene')?.textContent === 'Throne room');
    await shot('p2-03-play');
    await page.keyboard.press('Escape');
  });

  await step('storyboard file keeps stickers, sounds, music, cast and scenes; zip has the sounds', async () => {
    await page.locator('button[aria-label="Export"]').click();
    let dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Storyboard file' }).click();
    let d = await dl; const f1 = path.join(OUT, d.suggestedFilename()); await d.saveAs(f1);
    const a = JSON.parse(fs.readFileSync(f1, 'utf8'));
    assert(a.data.panels[0].stickers.length === 2 && a.data.panels[0].sounds.length === 2 && a.data.music.name === 'Castle theme' && a.data.cast.length === 2 && a.data.panels[1].scene === 'Throne room', 'all in the file');
    dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Panels, script, sounds' }).click();
    d = await dl; const f2 = path.join(OUT, 'p.zip'); await d.saveAs(f2);
    const zip = fs.readFileSync(f2).toString('latin1');
    for (const n of ['sounds/castle-theme.wav', 'sounds/door-creak.wav', 'sounds/whoosh.wav', '=== CASTLE GATE ===', 'Music: Castle theme', 'Cast: Captain, Hero', '[Sound: Door creak at 3 s]']) assert(zip.includes(n), 'zip has ' + n);
    await sheetEl().locator('.sheet-head .icon-btn').click();
    await page.locator('button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.home-tiles .tile', { hasText: 'Import' }).click();
    await (await chooser).setFiles(f1);
    await page.waitForFunction(() => window.sbEditor && sbEditor.board.music);
    const b = await E(() => ({ st: sbEditor.board.panels[0].stickers.map(s => s.name), snd: sbEditor.board.panels[0].sounds.map(x => [x.ref.name, x.at, x.ref.blob.size > 100]), cast: sbEditor.board.cast.map(c => c.name), scenes: sbEditor.board.panels.map(p => p.scene) }));
    assert(JSON.stringify(b) === JSON.stringify({ st: ['Hero', 'logo'], snd: [['Door creak', 3, true], ['whoosh', 0, true]], cast: ['Captain', 'Hero'], scenes: ['Castle gate', 'Throne room'] }), JSON.stringify(b));
    // The imported board plays its sounds too.
    await page.locator('button[aria-label="Play"]').first().click();
    await page.waitForFunction(() => window.sbPlayer && sbPlayer.audioOn && sbPlayer.sound.failed === 0);
    await page.keyboard.press('Escape');
  });

  await step('reload keeps everything; print pages list scenes and sounds', async () => {
    await page.reload();
    await page.waitForSelector('.home-head');
    await page.locator('.primary-btn').click();
    await page.waitForFunction(() => window.sbEditor);
    const b = await E(() => ({ st: sbEditor.board.panels[0].stickers.length, snd: sbEditor.board.panels[0].sounds.length, music: !!sbEditor.board.music, cast: sbEditor.board.cast.length }));
    assert(JSON.stringify(b) === '{"st":2,"snd":2,"music":true,"cast":2}', JSON.stringify(b));
    const txt = await E(async () => { const { buildPrint } = await import('./js/export.js'); const r = await buildPrint(sbEditor.board, { perPage: 4 }); const t = r.innerText; r.remove(); return t; });
    assert(txt.includes('Castle gate') && txt.includes('Door creak (3 s)') && txt.includes('Castle theme'), 'print text');
  });

  await step('the other tools\' data is untouched', async () => {
    const r = await E(async () => {
      const get = (db, store) => new Promise(res => { const q = indexedDB.open(db); q.onsuccess = () => { const d = q.result; const g = d.transaction(store).objectStore(store).getAll(); g.onsuccess = () => { res(g.result.length); d.close(); }; }; });
      return [await get('kralnu-sound-lab', 'sounds'), await get('kralnu-pixel-labs', 'projects'), await get('kdl-audio-lab', 'samples'), await get('kralnu-tileset-creator', 'projects')];
    });
    assert(r.join() === '1,1,1,1', 'still one item each: ' + r);
  });

  await step('phone: sticker bar and sound rows fit; touch drag moves a sticker', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    pp.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    pp.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    await pp.goto(base + '/storyboard/');
    await pp.waitForSelector('.home-head');
    // Seed this context's board by importing the file from the desktop run.
    const f = fs.readdirSync(OUT).find(n => n.endsWith('.storyboard.json'));
    const chooser = pp.waitForEvent('filechooser');
    await pp.locator('.home-tiles .tile', { hasText: 'Import' }).tap();
    await (await chooser).setFiles(path.join(OUT, f));
    await pp.waitForFunction(() => window.sbEditor && sbEditor.board.music);
    await pp.locator('.pcard .pc-main').first().tap();
    await pp.waitForSelector('.sk-live');
    await pp.locator('.tool[data-tool="move"]').tap();
    const box = await pp.locator('.sk-live').boundingBox();
    const st = await pp.evaluate(() => { const s = sbEditor.board.panels[0].stickers[1]; return { x: s.x, y: s.y }; });
    const cdp = await phone.newCDPSession(pp);
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p[0], y: p[1], id })) });
    const sx = box.x + st.x * box.width, sy = box.y + st.y * box.height;
    await T('touchStart', [[sx, sy]]); for (let i = 1; i <= 6; i++) await T('touchMove', [[sx - i * 8, sy + i * 4]]); await T('touchEnd', []);
    const st2 = await pp.evaluate(() => { const s = sbEditor.board.panels[0].stickers[1]; return { x: s.x, y: s.y }; });
    assert(st2.x < st.x - 0.05 && st2.y > st.y + 0.02, 'touch drag moved it: ' + JSON.stringify([st, st2]));
    const bar = await pp.locator('.sticker-bar').boundingBox();
    assert(bar && bar.width <= 390, 'sticker bar within the screen');
    const over = await pp.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(over <= 0, 'no sideways scroll: ' + over);
    await pp.locator('.snd-row').first().scrollIntoViewIfNeeded();
    const row = await pp.locator('.snd-row').first().boundingBox();
    assert(row.x >= 0 && row.x + row.width <= 390, 'sound row fits');
    if (SHOTS) { await pp.screenshot({ path: path.join(SHOTS, 'p2-phone-panel.png') }); }
    await phone.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close(); srv.close();
  fs.rmSync(OUT, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
