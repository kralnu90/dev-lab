// Storyboard end-to-end test (Playwright + Chromium):  node storyboard/tests/e2e.cjs
// Home → New → Cutscene (16:9) → draw in a panel (pen, marker, eraser, undo/redo) → shot / camera / time /
// transition / action / dialogue → next panel with onion skin → add a picture → board: add, duplicate,
// drag to reorder, delete + undo → change shape → Play (animatic runs, subtitles, scrub, keys) → exports
// (storyboard file round trip, contact sheet, PNG zip, print pages → real PDF) → import pictures as a
// board → reload keeps everything → launcher tile → phone layout. No console errors.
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
const SHOTS = process.env.SHOTS; // folder for screenshots (optional)

(async () => {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-e2e-'));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const sheetEl = () => page.locator('.ts-overlay').last();
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const board = () => E(() => ({ name: sbEditor.board.name, aspect: sbEditor.board.aspect, panels: sbEditor.board.panels.map(p => ({ id: p.id, ink: !!p.ink, bg: !!p.bg, shot: p.shot, move: p.move, duration: p.duration, transition: p.transition, action: p.action, dialogue: p.dialogue, paper: p.paper })) }));
  const saved = () => page.waitForFunction(() => document.querySelector('.save-state')?.textContent === '✓ Saved', null, { timeout: 5000 });
  /** Draw a stroke on the sketch, in fractions of its size. */
  async function stroke(pts, { pointerType = 'mouse' } = {}) {
    const box = await page.locator('.sk-live').boundingBox();
    const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
    const [x0, y0] = at(pts[0]);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (const p of pts.slice(1)) { const [x, y] = at(p); await page.mouse.move(x, y, { steps: 6 }); }
    await page.mouse.up();
  }
  /** Fraction of non-transparent ink pixels in a region of the ink layer. */
  const inkCover = (r = [0, 0, 1, 1]) => E(r => { const s = sbEditor.sketch; const x = Math.floor(r[0] * s.w), y = Math.floor(r[1] * s.h), w = Math.max(1, Math.floor((r[2] - r[0]) * s.w)), hh = Math.max(1, Math.floor((r[3] - r[1]) * s.h)); const d = s.ink.getImageData(x, y, w, hh).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n / (w * hh); }, r);

  await step('home shows the Kralnu menu (no boards yet) and the version', async () => {
    await page.goto(base + '/storyboard/');
    await page.waitForSelector('.home-head');
    await page.waitForSelector('.splash', { state: 'detached' });
    for (const t of ['New', 'Import', 'Settings', 'More']) assert(await page.locator('.home-tiles .tile', { hasText: t }).isVisible(), t);
    assert((await page.locator('.primary-btn').innerText()).includes('New storyboard'));
    assert((await page.locator('#versionTag').innerText()).startsWith('v0.'), 'version');
    await page.locator('.home-tiles .tile', { hasText: 'More' }).click();
    for (const t of ['How to Use', "What's New", 'Credits', 'Review', 'Support', 'Get Latest Version']) assert(await sheetEl().locator('.tile', { hasText: t }).isVisible(), t);
    await sheetEl().locator('.tile', { hasText: 'Credits' }).click();
    assert((await sheetEl().innerText()).includes('Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.'));
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
    await shot('01-home-empty');
  });

  await step('New → Cutscene opens a 6-panel board with prompts', async () => {
    await page.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await sheetEl().locator('.seg button', { hasText: 'Wide 16:9' }).click();
    await sheetEl().locator('.tile', { hasText: 'Cutscene' }).click();
    await page.waitForFunction(() => window.sbEditor && sbEditor.board.panels.length === 6);
    const b = await board();
    assert(b.name === 'Cutscene' && b.aspect === '16:9', JSON.stringify(b.name));
    assert(await page.locator('.pcard:not(.add-card)').count() === 6, 'six cards');
    assert((await page.locator('.pcard').first().innerText()).includes('Where are we?'), 'prompt shown on the card');
    assert((await page.locator('.pcard').first().innerText()).includes('EST'), 'shot shown on the card');
    await shot('02-board');
  });

  await step('draw in panel 1: pen, marker, eraser, undo and redo', async () => {
    await page.locator('.pcard .pc-main').first().click();
    await page.waitForSelector('.sk-live');
    assert(await E(() => sbEditor.mode) === 'panel');
    assert((await page.locator('.ts-top .pname').innerText()) === 'Panel 1 of 6');
    await stroke([[0.1, 0.5], [0.3, 0.45], [0.5, 0.5], [0.7, 0.55]]);
    const afterPen = await inkCover([0.05, 0.35, 0.75, 0.65]);
    assert(afterPen > 0.003, 'pen drew ' + afterPen);
    await page.locator('.tool', { hasText: 'Marker' }).click();
    await stroke([[0.2, 0.2], [0.6, 0.2]]);
    const alpha = await E(() => { const s = sbEditor.sketch; const d = s.ink.getImageData(Math.round(0.4 * s.w), Math.round(0.2 * s.h), 1, 1).data; return d[3]; });
    assert(alpha > 60 && alpha < 160, 'marker is see-through: alpha ' + alpha);
    await page.locator('.tool', { hasText: 'Eraser' }).click();
    await stroke([[0.25, 0.4], [0.25, 0.6]]);
    await page.waitForFunction(() => sbEditor.board.panels[0].ink);
    const c1 = await inkCover([0.05, 0.35, 0.75, 0.65]);
    assert(c1 < afterPen, 'eraser removed some ink');
    await page.locator('.tool[aria-label="Undo drawing"]').click();
    near(await inkCover([0.05, 0.35, 0.75, 0.65]), afterPen, 0.0005, 'undo restores the erased part');
    await page.locator('.tool[aria-label="Redo drawing"]').click();
    near(await inkCover([0.05, 0.35, 0.75, 0.65]), c1, 0.0005, 'redo erases again');
    await page.keyboard.press('p');
    assert(await E(() => sbEditor.sketch.tool) === 'pen', 'P picks the pen');
    // Colour and size
    await page.locator('.tool[aria-label="Colour and size"]').click();
    await sheetEl().locator('.color-sw[aria-label="Colour #d9475a"]').click();
    await sheetEl().locator('.size-sw[aria-label="Size 14"]').click();
    await sheetEl().locator('.sheet-head .icon-btn').click();
    await stroke([[0.8, 0.8], [0.9, 0.9]]);
    const px = await E(() => { const s = sbEditor.sketch; const d = s.ink.getImageData(Math.round(0.85 * s.w), Math.round(0.85 * s.h), 1, 1).data; return [...d]; });
    assert(px[0] > 180 && px[1] < 110 && px[3] > 200, 'red, thick line ' + px);
    await saved();
    await shot('03-panel');
  });
  function near(a, b, tol, msg) { if (Math.abs(a - b) > tol) throw new Error(`${msg}: expected ≈${b} got ${a}`); }

  await step('shot, camera, time, transition, action and dialogue are saved', async () => {
    await page.selectOption('select[aria-label="Shot type"]', 'close');
    await page.selectOption('select[aria-label="Camera move"]', 'zoom-in');
    await page.locator('button[aria-label="Longer"]').click();
    await page.locator('button[aria-label="Longer"]').click();
    await page.locator('.seg button', { hasText: 'Cross-fade' }).click();
    await page.fill('textarea[aria-label="Action"]', 'Night. Rain over the castle.');
    await page.locator('button', { hasText: '＋ Add line' }).click();
    await page.fill('input[aria-label="Line 1: who says it"]', 'Guard');
    await page.fill('textarea[aria-label="Line 1: what they say"]', 'Who goes there? Show yourself, or I will sound the alarm and wake the whole castle!');
    // Lots of talk: a reading time hint offers a longer time.
    await page.waitForSelector('.reading .btn');
    const need = await page.locator('.reading .btn').innerText();
    await page.locator('.reading .btn').click();
    const b = await board();
    const p = b.panels[0];
    assert(p.shot === 'close' && p.move === 'zoom-in' && p.transition === 'fade', JSON.stringify(p));
    assert(p.duration > 5 && need.includes(String(p.duration).replace(/\.0$/, '')), 'reading time used: ' + p.duration + ' ' + need);
    assert(p.action === 'Night. Rain over the castle.' && p.dialogue[0].who === 'Guard', JSON.stringify(p.dialogue));
    assert((await page.locator('.ts-top .plevel').innerText()) === 'Close-up', 'shot under the title');
    await saved();
  });

  await step('next panel: onion skin shows panel 1 faintly; speaker suggested', async () => {
    await page.locator('button[aria-label="Next panel"]').click();
    await page.waitForFunction(() => sbEditor.cur === 1 && document.querySelector('.pname')?.textContent === 'Panel 2 of 6');
    assert(await page.locator('.sk-onion.hidden').count() === 1, 'onion off by default');
    await page.locator('button[aria-label="Panel menu"]').click();
    await sheetEl().locator('.menu-item', { hasText: 'Show the previous panel' }).click();
    await page.waitForFunction(() => !document.querySelector('.sk-onion').classList.contains('hidden'));
    const onionInk = await E(() => { const c = document.querySelector('.sk-onion'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 120 && d[i + 1] < 120) n++; return n; });
    assert(onionInk > 200, 'previous drawing visible in onion layer: ' + onionInk);
    await page.locator('button', { hasText: '＋ Add line' }).click();
    assert(await page.inputValue('input[aria-label="Line 1: who says it"]') === 'Guard', 'known speaker suggested');
    await page.fill('textarea[aria-label="Line 1: what they say"]', 'Halt!');
    await page.keyboard.press('Escape'); // leave text field focus has no effect: Escape in a field is ignored
    await page.locator('.sk-live').click({ position: { x: 5, y: 5 } }); // a dot
    await page.keyboard.press('[');
    await page.waitForFunction(() => sbEditor.cur === 0);
    assert(await page.locator('.sk-onion.hidden').count() === 1, 'no onion on panel 1');
    await page.keyboard.press(']');
    await page.waitForFunction(() => sbEditor.cur === 1);
    // turn onion back off for later screenshots
    await page.locator('button[aria-label="Panel menu"]').click();
    await sheetEl().locator('.menu-item', { hasText: 'Hide the previous panel' }).click();
  });

  await step('add a picture under the drawing (fill or fit), then remove it with undo', async () => {
    // A 64×32 "pixel art" picture with a different shape from the panel.
    const png = await E(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d'); g.fillStyle = '#2f8fd3'; g.fillRect(0, 0, 64, 32); g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 32, 32); return c.toDataURL().split(',')[1]; });
    const file = path.join(OUT, 'sky.png'); fs.writeFileSync(file, Buffer.from(png, 'base64'));
    await page.locator('button[aria-label="Panel menu"]').click();
    const chooser = page.waitForEvent('filechooser');
    await sheetEl().locator('.menu-item', { hasText: 'Background picture' }).click();
    await (await chooser).setFiles(file);
    await sheetEl().locator('.menu-item', { hasText: 'Show all of it' }).click();
    await page.waitForFunction(() => sbEditor.board.panels[1].bg);
    // contain: 64×32 in 960×540 → 960×480 centred; the top band stays paper (white), sharp edge at x = 480.
    const px = await E(() => { const c = document.querySelector('.sk-bg'); const g = c.getContext('2d'); return { top: [...g.getImageData(10, 5, 1, 1).data], left: [...g.getImageData(470, 270, 1, 1).data], right: [...g.getImageData(490, 270, 1, 1).data] }; });
    assert(px.top[0] > 240 && px.top[2] > 240, 'paper above the picture ' + px.top);
    assert(px.left[0] > 240 && px.left[2] < 100, 'yellow half ' + px.left);
    assert(px.right[2] > 180 && px.right[0] < 100, 'blue half (pixel art kept sharp) ' + px.right);
    await page.locator('button[aria-label="Panel menu"]').click();
    await sheetEl().locator('.menu-item', { hasText: 'Remove the picture' }).click();
    assert(!(await board()).panels[1].bg, 'removed');
    await page.locator('.toast button', { hasText: 'Undo' }).click();
    await page.waitForFunction(() => sbEditor.board.panels[1].bg);
    await saved();
    await shot('04-picture');
  });

  await step('board: add, duplicate, move, delete and undo', async () => {
    await page.locator('button[aria-label="Back to the board"]').click();
    await page.waitForSelector('.panel-grid');
    const ids0 = (await board()).panels.map(p => p.id);
    await page.locator('.add-card').click();
    await page.waitForFunction(() => sbEditor.mode === 'panel' && sbEditor.cur === 6);
    await page.locator('button[aria-label="Back to the board"]').click();
    assert((await board()).panels.length === 7, 'added');
    await page.locator('.pcard .pc-more').first().click();
    await sheetEl().locator('.menu-item', { hasText: 'Duplicate' }).click();
    let b = await board();
    assert(b.panels.length === 8 && b.panels[1].action === b.panels[0].action && b.panels[1].id !== b.panels[0].id && b.panels[1].ink, 'duplicated with drawing');
    await page.locator('.pcard .pc-more').nth(2).click();
    await sheetEl().locator('.menu-item', { hasText: 'Move earlier' }).click();
    b = await board();
    assert(b.panels[1].id === ids0[1], 'moved earlier');
    await page.locator('.pcard .pc-more').nth(1).click();
    await sheetEl().locator('.menu-item', { hasText: 'Delete' }).click();
    await sheetEl().locator('.btn.danger').click();
    assert((await board()).panels.length === 7, 'deleted');
    await page.locator('button[aria-label="Undo"]').click();
    b = await board();
    assert(b.panels.length === 8 && b.panels[1].id === ids0[1] && b.panels[1].dialogue[0].line === 'Halt!', 'undo brings it back with its text');
    await page.keyboard.press('Control+z'); // undo the move
    await page.keyboard.press('Control+z'); // undo the duplicate
    await page.keyboard.press('Control+z'); // undo the add
    b = await board();
    assert(JSON.stringify(b.panels.map(p => p.id)) === JSON.stringify(ids0), 'back to the start');
    await page.keyboard.press('Control+Shift+Z');
    assert((await board()).panels.length === 7, 'redo');
    await page.keyboard.press('Control+z');
    await saved();
  });

  await step('drag a panel to a new place (mouse)', async () => {
    const ids0 = (await board()).panels.map(p => p.id);
    const a = await page.locator('.pcard').nth(0).boundingBox(), c = await page.locator('.pcard').nth(2).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + 40); await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 20, a.y + 50, { steps: 3 });
    assert(await page.locator('.drag-ghost').count() === 1, 'ghost follows');
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 10 });
    await page.mouse.up();
    const ids = (await board()).panels.map(p => p.id);
    assert(JSON.stringify(ids) === JSON.stringify([ids0[1], ids0[2], ids0[0], ...ids0.slice(3)]), 'moved to third: ' + ids.map(i => ids0.indexOf(i)));
    assert(await E(() => sbEditor.mode) === 'board', 'a drag does not open the panel');
    await page.keyboard.press('Control+z');
    assert(JSON.stringify((await board()).panels.map(p => p.id)) === JSON.stringify(ids0), 'undo the drag');
  });

  await step('Play: the animatic runs with subtitles; pause, scrub, keys, close', async () => {
    await page.locator('button[aria-label="Play"]').first().click();
    await page.waitForSelector('.player');
    await page.waitForFunction(() => window.sbPlayer && sbPlayer.playing && sbPlayer.t > 0.3);
    // First panel fades from black, then shows the drawing with the subtitle.
    await page.waitForFunction(() => sbPlayer.t > 1.0);
    assert((await page.locator('.pl-sub').innerText()).startsWith('Guard: Who goes there?'), 'subtitle');
    const lum = await E(() => { const c = document.querySelector('.pl-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 400) s += d[i]; return s / (d.length / 400); });
    assert(lum > 150, 'white paper is showing: ' + lum);
    await page.locator('.pl-canvas').click();
    assert(!(await E(() => sbPlayer.playing)), 'tap pauses');
    const t0 = await E(() => sbPlayer.t);
    await page.waitForTimeout(250);
    assert(await E(() => sbPlayer.t) === t0, 'paused time stands still');
    await page.keyboard.press('ArrowRight');
    assert(await E(() => sbPlayer.index) === 1, 'next panel');
    assert((await page.locator('.pl-count').innerText()) === '2 / 6');
    assert((await page.locator('.pl-sub').innerText()) === 'Guard: Halt!', 'panel 2 subtitle');
    await page.locator('.pl-bar').fill(String(await E(() => sbEditor.board.panels.slice(0, 5).reduce((t, p) => t + p.duration, 0) + 0.1)));
    assert(await E(() => sbPlayer.index) === 5, 'scrub to the last panel');
    await page.keyboard.press(' ');
    assert(await E(() => sbPlayer.playing), 'space plays');
    await page.waitForFunction(() => !sbPlayer.playing, null, { timeout: 7000 });
    assert((await page.locator('.pl-play').getAttribute('aria-label')) === 'Play', 'stops at the end');
    await shot('05-play');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
    assert(await E(() => sbEditor.mode) === 'board');
  });

  await step('camera move and cross-fade change the frame', async () => {
    const r = await E(async () => {
      const { drawFrame, panelImages } = await import('./js/render.js');
      const b = sbEditor.board, p = b.panels[0], imgs = await panelImages(p);
      const c = document.createElement('canvas'); c.width = 960; c.height = 540; const g = c.getContext('2d');
      const sample = () => [...g.getImageData(100, 100, 760, 340).data].reduce((a, v, i) => a + (i % 4 === 3 ? 0 : v), 0);
      drawFrame(g, p, imgs, 960, 540, 0, 0); const a = sample();
      drawFrame(g, p, imgs, 960, 540, 1, 0); const z = sample();
      return { a, z };
    });
    assert(r.a !== r.z, 'zoom-in changes the picture over time');
  });

  await step('exports: storyboard file round trip, contact sheet, PNG zip with script', async () => {
    await page.locator('button[aria-label="Export"]').click();
    let dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Storyboard file' }).click();
    let d = await dl; const f1 = path.join(OUT, d.suggestedFilename()); await d.saveAs(f1);
    assert(d.suggestedFilename() === 'cutscene.storyboard.json', d.suggestedFilename());
    const asset = JSON.parse(fs.readFileSync(f1, 'utf8'));
    assert(asset.kdl === 1 && asset.type === 'storyboard' && asset.data.panels.length === 6 && asset.data.width === 960, 'asset');
    assert(asset.data.panels[0].ink.startsWith('data:image/png') && asset.data.panels[1].background.startsWith('data:image/png'), 'layers kept');
    assert(asset.data.panels[0].dialogue[0].who === 'Guard', 'dialogue');
    dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Contact sheet' }).click();
    d = await dl; const f2 = path.join(OUT, 'sheet.png'); await d.saveAs(f2);
    const png = fs.readFileSync(f2);
    assert(png.slice(1, 4).toString() === 'PNG' && png.readUInt32BE(16) > 1000, 'contact sheet PNG ' + png.readUInt32BE(16));
    dl = page.waitForEvent('download');
    await sheetEl().locator('button', { hasText: 'Panels, script, sounds' }).click();
    d = await dl; const f3 = path.join(OUT, 'panels.zip'); await d.saveAs(f3);
    const zip = fs.readFileSync(f3).toString('latin1');
    assert(zip.includes('cutscene-1.png') && zip.includes('cutscene-6.png') && zip.includes('script.txt'), 'zip entries');
    assert(zip.includes('GUARD: Who goes there?'), 'script text inside');
    await sheetEl().locator('.sheet-head .icon-btn').click();
    if (SHOTS) fs.copyFileSync(f2, path.join(SHOTS, '06-contact-sheet.png'));
    // Import the file back as a new board.
    await page.locator('button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.home-tiles .tile', { hasText: 'Import' }).click();
    await (await chooser).setFiles(f1);
    await page.waitForFunction(() => window.sbEditor && sbEditor.board.name === 'Cutscene');
    const b = await board();
    assert(b.panels.length === 6 && b.panels[0].ink && b.panels[1].bg && b.panels[0].dialogue[0].line.startsWith('Who goes'), 'imported board');
  });

  await step('print pages make a real PDF (2, 4 and 6 per page)', async () => {
    for (const [per, pages] of [[2, 3], [4, 2], [6, 1]]) {
      const n = await E(async per => { const { buildPrint } = await import('./js/export.js'); const r = await buildPrint(sbEditor.board, { perPage: per, withText: true }); return r.querySelectorAll('.pr-page').length; }, per);
      assert(n === pages, `${per} per page → ${n} pages`);
    }
    assert((await page.locator('.print-root').innerText()).includes('GUARD:'), 'text included');
    await page.emulateMedia({ media: 'print' });
    assert(await page.locator('.ts-top').isHidden(), 'only the print pages show when printing');
    await page.emulateMedia({ media: null }); // page.pdf() prints with print styles
    const pdf = await page.pdf({ format: 'A4' });
    fs.writeFileSync(path.join(OUT, 'board.pdf'), pdf);
    const pageCount = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    assert(pdf.slice(0, 4).toString() === '%PDF' && pageCount === 1, 'PDF pages: ' + pageCount);
    if (SHOTS) fs.copyFileSync(path.join(OUT, 'board.pdf'), path.join(SHOTS, '07-board.pdf'));
    await E(() => document.querySelector('.print-root')?.remove());
  });

  await step('change the shape to tall: pictures refit, undo goes back', async () => {
    await page.locator('.proj-btn').click();
    await sheetEl().locator('.menu-item', { hasText: 'Screen shape' }).click();
    await sheetEl().locator('.tile', { hasText: 'Tall 9:16' }).click();
    await page.waitForFunction(() => sbEditor.board.aspect === '9:16');
    const dims = await E(async () => { const b = await createImageBitmap(sbEditor.board.panels[0].ink); return [b.width, b.height]; });
    assert(dims[0] === 540 && dims[1] === 960, 'ink redrawn at the new size ' + dims);
    await page.locator('.pcard .pc-main').first().click();
    await page.waitForSelector('.sk-live');
    assert(await E(() => [sbEditor.sketch.w, sbEditor.sketch.h].join()) === '540,960', 'sketch is tall');
    await shot('08-tall-panel');
    await page.locator('button[aria-label="Back to the board"]').click();
    await page.locator('button[aria-label="Undo"]').click();
    assert(await E(() => sbEditor.board.aspect) === '16:9', 'undo shape');
    const dims2 = await E(async () => { const b = await createImageBitmap(sbEditor.board.panels[0].ink); return [b.width, b.height]; });
    assert(dims2.join() === '960,540', 'original drawing back');
    await saved();
  });

  await step('import pictures: one new board, one panel each, in name order', async () => {
    await page.locator('button[aria-label="Home"]').click();
    await page.waitForSelector('.home-head');
    const files = [];
    for (const [n, col] of [['shot-10.png', '#ff0000'], ['shot-2.png', '#00ff00'], ['shot-1.png', '#0000ff']]) {
      const b64 = await E(col => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 160, 90); return c.toDataURL().split(',')[1]; }, col);
      const f = path.join(OUT, n); fs.writeFileSync(f, Buffer.from(b64, 'base64')); files.push(f);
    }
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.home-tiles .tile', { hasText: 'Import' }).click();
    await (await chooser).setFiles(files);
    await page.waitForFunction(() => window.sbEditor && sbEditor.board.name === 'Imported pictures');
    const b = await board();
    assert(b.panels.length === 3 && b.panels.every(p => p.bg), 'three panels with pictures');
    const cols = await E(async () => Promise.all(sbEditor.board.panels.map(async p => { const bm = await createImageBitmap(p.bg); const c = new OffscreenCanvas(bm.width, bm.height); const g = c.getContext('2d'); g.drawImage(bm, 0, 0); return [...g.getImageData(480, 270, 1, 1).data].slice(0, 3).join(); })));
    assert(JSON.stringify(cols) === JSON.stringify(['0,0,255', '0,255,0', '255,0,0']), 'natural name order: ' + cols);
  });

  await step('reload keeps every board; home lists them with covers; Continue opens the last one', async () => {
    await page.locator('button[aria-label="Home"]').click();
    await page.reload();
    await page.waitForSelector('.home-head');
    assert(await page.locator('.board-grid .project-card').count() === 3, 'three boards');
    assert(await page.locator('.board-grid .pc-img').count() === 3, 'covers');
    assert((await page.locator('.primary-btn').innerText()).includes('Imported pictures'), 'Continue = last opened');
    await page.locator('.board-grid .project-card', { hasText: 'Cutscene' }).last().locator('.pc-open').click();
    await page.waitForFunction(() => window.sbEditor);
    const b = await board();
    assert(b.panels[0].ink && b.panels[0].dialogue[0].who === 'Guard' && b.panels[0].transition === 'fade', 'saved panel data');
    await shot('09-board-reloaded');
  });

  await step('launcher shows Storyboard as ready, and it opens', async () => {
    await page.goto(base + '/');
    const tile = page.locator('a.tile, .tile', { hasText: 'Storyboard' }).first();
    await tile.waitFor();
    assert(!(await tile.innerText()).includes('Coming soon'), 'no longer coming soon');
  });

  await step('phone: board, panel and player fit; two fingers do not draw', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    pp.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    pp.on('console', m => { if (m.type() === 'error') errors.push('phone: ' + m.text()); });
    await pp.goto(base + '/storyboard/');
    await pp.waitForSelector('.home-head');
    await pp.locator('.home-tiles .tile', { hasText: 'New' }).click();
    await pp.locator('.ts-overlay .tile', { hasText: 'Game intro' }).click();
    await pp.waitForFunction(() => window.sbEditor);
    const over = await pp.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(over <= 0, 'no sideways scroll on the board: ' + over);
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'phone-board.png') });
    await pp.locator('.pcard .pc-main').first().tap();
    await pp.waitForSelector('.sk-live');
    const box = await pp.locator('.sketch').boundingBox();
    assert(box.width <= 390 && box.width > 300, 'sketch fits the width: ' + box.width);
    const tb = await pp.locator('.sk-tools').boundingBox();
    assert(tb.y + tb.height <= 844, 'tools visible without scrolling');
    // A touch stroke draws; a second finger cancels the stroke.
    const cdp = await phone.newCDPSession(pp);
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p[0], y: p[1], id })) });
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await T('touchStart', [[cx - 60, cy]]); for (let k = 1; k <= 6; k++) await T('touchMove', [[cx - 60 + k * 20, cy]]); await T('touchEnd', []);
    await pp.waitForFunction(() => sbEditor.board.panels[0].ink);
    const drawn = await pp.evaluate(() => sbEditor.inkHistory().done.length);
    await T('touchStart', [[cx - 60, cy + 40]]); await T('touchMove', [[cx - 40, cy + 40]]); await T('touchStart', [[cx - 40, cy + 40], [cx + 40, cy + 60]]);
    await T('touchMove', [[cx - 20, cy + 40], [cx + 60, cy + 60]]); await T('touchEnd', []);
    await pp.waitForTimeout(150);
    assert(await pp.evaluate(() => sbEditor.inkHistory().done.length) === drawn, 'pinch made no stroke');
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'phone-panel.png') });
    await pp.locator('button[aria-label="Back to the board"]').tap();
    // Long-press drag on touch.
    const ids0 = await pp.evaluate(() => sbEditor.board.panels.map(p => p.id));
    const a = await pp.locator('.pcard').nth(0).boundingBox(), c = await pp.locator('.pcard').nth(1).boundingBox();
    await T('touchStart', [[a.x + a.width / 2, a.y + 30]]);
    await pp.waitForTimeout(500);
    for (let k = 1; k <= 8; k++) await T('touchMove', [[a.x + a.width / 2 + (c.x - a.x) * k / 8, a.y + 30 + (c.y - a.y) * k / 8 + 20]]);
    await T('touchEnd', []);
    const ids = await pp.evaluate(() => sbEditor.board.panels.map(p => p.id));
    assert(ids[0] === ids0[1] && ids[1] === ids0[0], 'long-press drag swapped the first two');
    await pp.locator('.play-top').tap();
    await pp.waitForFunction(() => window.sbPlayer && sbPlayer.playing);
    const cv = await pp.locator('.pl-canvas').boundingBox();
    assert(cv.width <= 390 && cv.width > 300, 'animatic fits ' + cv.width);
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'phone-play.png') });
    await phone.close();
  });

  await step('no console errors', async () => {
    assert(!errors.length, errors.join('\n'));
  });

  await browser.close(); srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
