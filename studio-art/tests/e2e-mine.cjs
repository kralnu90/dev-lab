// Studio Art "My templates" end-to-end test (Playwright + Chromium):  node studio-art/tests/e2e-mine.cjs
// Empty My templates group → a painting's Ink layer saved from Export → ⭐ Practice template (layer choice, colours
// from the other layers, name, notes) → card in the library → practise on it: layers, bucket fills inside the
// outline, coach shows the notes and colours, move the light, every button, reload, finish → a Pixel Art sprite as a
// template (crisp, its own size in pixel styles) → a picture of lines on white paper (paper turns see-through) →
// pixel version of a drawn outline → manage: edit, save to a file, delete, load the file back (ids kept, no doubles)
// → colour names → phone. No console errors.  SHOTS=dir saves screenshots.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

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

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, hasTouch: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const E = (fn, arg) => page.evaluate(fn, arg);
  const sheetEl = () => page.locator('.ts-overlay').last();
  const closeSheets = () => page.locator('.ts-overlay').evaluateAll(els => els.forEach(e => e.remove()));
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const coach = () => page.locator('.coach');
  const link = () => E(() => KDL.store('studio-art').get('lessons', {})[saEditor.doc.id] || null);
  const waitTpl = tpl => page.waitForFunction(tpl => window.saCoach && window.saEditor && document.querySelector('.coach') && window.saEditor.doc && (KDL.store('studio-art').get('lessons', {})[saEditor.doc.id] || {}).tpl === tpl, tpl, { timeout: 15000 });
  const alphaCount = name => E(name => { const l = saEditor.doc.layers.find(x => x.name === name); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1200).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i] > 0; return s; }, name);
  const openLibrary = async () => {
    await page.goto(base + '/studio-art/'); await page.waitForSelector('.home-head');
    await E(() => KDL.store('studio-art').set('practiceStyle', 'smooth'));
    await page.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
  };


  const idx = () => E(() => KDL.store('studio-art').get('myTemplates', []));
  const recs = () => E(async () => (await import('./js/storage.js')).listTemplateRecs().then(r => r.map(x => ({ id: x.id, name: x.name, src: x.src, w: x.w, h: x.h, pxW: x.pxW, pxH: x.pxH, outline: !!x.outline, px: !!x.px, thumb: !!x.thumb, palette: x.palette, notes: x.notes }))));
  const mineUnit = () => sheetEl().locator('.unit', { hasText: 'My templates' });

  await step('the library starts with an empty "My templates" group and a Make button', async () => {
    await openLibrary();
    assert(await sheetEl().locator('.unit').first().locator('h3').textContent() === '⭐ My templates', 'first group');
    assert(await sheetEl().locator('.unit').count() === 9, 'nine groups');
    assert(await mineUnit().getByText('Save your own outlines here').isVisible(), 'empty hint');
    assert(await mineUnit().locator('.btn', { hasText: 'Make a template' }).isVisible(), 'make button');
    assert(!(await mineUnit().locator('.btn', { hasText: 'Manage' }).count()), 'no manage button yet');
    await mineUnit().locator('.btn', { hasText: 'Make a template' }).click();
    for (const t of ['From a painting', 'Sprite from Pixel Art', 'From a picture']) assert(await sheetEl().locator('.tile', { hasText: t }).isVisible(), t);
    await closeSheets();
  });

  await step('Export → ⭐ Practice template saves the Ink layer with colours from the rest of the painting', async () => {
    const pid = await E(async () => {
      const M = await import('./js/model.js'), S = await import('./js/storage.js'), X = await import('./js/export.js');
      const draw = async fn => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; fn(c.getContext('2d')); return X.canvasToBlob(c); };
      const p = M.newPainting({ name: 'My ball', w: 1200, h: 900 });
      const colours = M.newLayer('Colours', { data: await draw(g => { g.fillStyle = '#d33a3a'; g.beginPath(); g.arc(600, 450, 240, 0, 7); g.fill(); g.fillStyle = '#3f86e0'; g.fillRect(100, 760, 1000, 60); }) });
      const ink = M.newLayer('Ink', { data: await draw(g => { g.strokeStyle = '#24252d'; g.lineWidth = 12; g.beginPath(); g.arc(600, 450, 250, 0, 7); g.stroke(); g.beginPath(); g.moveTo(80, 790); g.lineTo(1120, 790); g.stroke(); }) });
      p.layers = [colours, ink]; p.active = ink.id;
      await S.savePainting(p, null); return p.id;
    });
    await E(id => saOpen(id), pid);
    await page.waitForFunction(id => window.saEditor && saEditor.doc && saEditor.doc.id === id, pid);
    await page.locator('.export-btn').click();
    await sheetEl().locator('.btn', { hasText: 'Practice template' }).click();
    const f = sheetEl();
    await f.getByText('Save as a practice template').waitFor();
    assert(await f.locator('[aria-label="Outline layer"] .chip.on').textContent() === 'Ink', 'Ink picked');
    assert(await f.locator('[aria-label="Outline layer"] .chip').count() === 2, 'both layers with content offered');
    const names = await f.locator('.mine-swatch').allTextContents();
    assert(names.some(n => /Red/.test(n)) && names.some(n => /Blue/.test(n)), 'colours from the Colours layer: ' + names);
    assert(await f.locator('input[aria-label=Name]').inputValue() === 'My ball', 'name from the painting');
    await f.locator('input[aria-label=Name]').fill('Ball on a shelf');
    await f.locator('textarea[aria-label=Notes]').fill('Light from the top-right, soft shadow.');
    const n0 = await f.locator('.mine-swatch').count();
    assert(n0 === 2, 'just red and blue (the ink is the outline), no near-duplicates: ' + names);
    await f.locator('.mine-swatch', { hasText: 'Blue' }).first().click();
    assert(await f.locator('.mine-swatch').count() === n0 - 1 && !(await f.locator('.mine-swatch', { hasText: /Blue/ }).count()), 'colour removed');
    await shot('mine-form');
    await f.locator('.btn', { hasText: 'Save template' }).click();
    await page.getByText('Saved "Ball on a shelf"').waitFor();
    const r = await recs(), i = await idx();
    assert(r.length === 1 && i.length === 1 && i[0].id === r[0].id && /^mine-/.test(r[0].id), JSON.stringify(i));
    assert(r[0].name === 'Ball on a shelf' && r[0].notes === 'Light from the top-right, soft shadow.' && r[0].src === 'drawn', JSON.stringify(r[0]));
    assert(Math.abs(r[0].w - 1040) <= 4 && Math.abs(r[0].h - 602) <= 4, 'cropped to the drawing: ' + r[0].w + ' × ' + r[0].h);
    assert(r[0].outline && r[0].thumb && !r[0].px && r[0].palette.length >= 1 && !r[0].palette.some(p => /Blue/.test(p[0])), JSON.stringify(r[0].palette));
  });

  let tid;
  await step('the template shows in My templates with its picture; practising opens the outline on a locked layer', async () => {
    await E(() => saEditor.save());
    await openLibrary();
    assert(await mineUnit().locator('.practice-card').count() === 1, 'one card');
    await page.waitForFunction(() => document.querySelector('.mine-unit .practice-card canvas'));
    assert(await mineUnit().locator('.btn', { hasText: 'Manage' }).isVisible(), 'manage button');
    tid = (await idx())[0].id;
    await mineUnit().locator('.practice-card', { hasText: 'Ball on a shelf' }).click();
    await waitTpl(tid);
    const d = await E(() => ({ layers: saEditor.doc.layers.map(l => [l.name, l.locked, l.blend]), active: saEditor.doc.layers.find(l => l.id === saEditor.doc.active).name, w: saEditor.doc.w, h: saEditor.doc.h }));
    assert(JSON.stringify(d.layers.map(l => l[0])) === JSON.stringify(['Cast shadow', 'Colours', 'Light', 'Line art']), JSON.stringify(d));
    assert(d.layers[3][1] && d.layers[2][1] && d.layers[0][2] === 'multiply' && d.active === 'Colours' && d.w === 1600 && d.h === 1200, JSON.stringify(d));
    assert(await coach().getByText('My template · Ball on a shelf').isVisible(), 'coach label');
    assert(await coach().getByText('Your notes: Light from the top-right').isVisible(), 'notes in the coach');
    await shot('mine-page');
  });

  await step('the bucket fills inside the outline; colour chips, the light and every button work', async () => {
    await E(() => saCoach.go(1));
    await coach().locator('.coach-do .chip', { hasText: 'Bucket' }).click();
    const red = (await coach().locator('.coach-do .chip', { hasText: /Red/ }).allTextContents())[0];
    assert(red, 'a red chip');
    await coach().locator('.coach-do .chip', { hasText: red }).first().click();
    // The ball's middle on the page: the outline (1040 × 602) is fitted into 1380 × 980 and centred: (800, 450).
    const [x, y] = await E(async () => { const { toScreen } = await import('./js/model.js'); const s = toScreen(saEditor.view, 800, 470), b = document.querySelector('.art-view').getBoundingClientRect(); return [b.left + s.x, b.top + s.y]; });
    await page.locator('.coach-head').click();
    await page.mouse.click(x, y); await page.waitForTimeout(250);
    const px = (x, y) => E(([x, y]) => [...saEditor.painter.canvasOf().getContext('2d').getImageData(x, y, 1, 1).data], [x, y]);
    const inside = await px(800, 470), outside = await px(60, 60);
    assert(inside[3] === 255 && inside[0] > 150 && inside[2] < 120, 'filled red inside ' + inside);
    assert(outside[3] === 0, 'paper untouched ' + outside);
    await page.locator('.coach-head').click();
    const lightHash = () => E(() => { const l = saEditor.doc.layers.find(x => x.name === 'Light'); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(0, 0, 1600, 1200).data; let s = 0; for (let i = 0; i < d.length; i += 37) s = (s * 31 + d[i]) >>> 0; return s; });
    const h0 = await lightHash();
    await E(() => saCoach.go(2));
    await coach().locator('.coach-do .chip', { hasText: 'Move the light' }).click();
    await sheetEl().locator('.chip', { hasText: 'Top-right' }).click();
    await sheetEl().locator('.btn', { hasText: 'Use this light' }).click();
    assert(await lightHash() !== h0, 'light layer redrawn');
    assert((await link()).light === 'tr', 'light saved ' + JSON.stringify(await link()));
    await E(() => saEditor.undo ? saEditor.undo() : null);
    for (let k = 0; k < 6; k++) { await E(k => saCoach.go(k), k); for (const lbl of await coach().locator('.coach-do .chip').allTextContents()) { if (/Move the light/.test(lbl)) continue; await coach().locator('.coach-do .chip', { hasText: lbl }).first().click(); await closeSheets(); } }
  });

  await step('reload keeps the coach; finish → same one, new light opens a fresh page', async () => {
    await E(() => saCoach.go(5));
    await E(() => saEditor.save());
    await page.reload(); await page.waitForSelector('.home-head');
    await page.locator('.primary-btn').click();
    await waitTpl(tid);
    if (await page.locator('.coach.small').count()) await coach().locator('.coach-head').click();
    const oldId = await E(() => saEditor.doc.id);
    await coach().locator('.btn', { hasText: 'Finish' }).click();
    await sheetEl().locator('.tile', { hasText: 'Same one, new light' }).click();
    await sheetEl().locator('.chip', { hasText: 'Left' }).first().click();
    await sheetEl().locator('.btn', { hasText: 'Use this light' }).click();
    await page.waitForFunction(id => window.saEditor && saEditor.doc.id !== id && document.querySelector('.coach'), oldId, { timeout: 15000 });
    assert((await link()).tpl === tid, 'same template');
  });

  await step('a Pixel Art sprite as a template: pick a layer, crisp pixels, its own size in pixel styles', async () => {
    // Put a sprite in Pixel Art the way a person would: send the 32 × 32 apple there and open it.
    await openLibrary();
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: '32 × 32' }).click();
    await sheetEl().getByRole('button', { name: 'Practise: Apple', exact: true }).click();
    await Promise.all([page.waitForURL(/pixel-art/), sheetEl().locator('.btn', { hasText: 'Open in Pixel Art' }).click()]);
    await page.getByText('Open the picture?').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Open it' }).click();
    await page.waitForFunction(() => new Promise(res => { const q = indexedDB.open('kralnu-pixel-labs'); q.onsuccess = () => { const r = q.result.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => { q.result.close(); res(r.result.length >= 1); }; }; q.onerror = () => res(false); }), null, { timeout: 8000 });
    await page.waitForTimeout(600);
    await openLibrary();
    await mineUnit().locator('.btn', { hasText: 'Make a template' }).click();
    await sheetEl().locator('.tile', { hasText: 'Sprite from Pixel Art' }).click();
    await sheetEl().locator('.tile', { hasText: 'Apple' }).first().click();
    const f = sheetEl();
    await f.getByText('Sprite as a template').waitFor();
    const opts = await f.locator('[aria-label=Layer] .chip').allTextContents();
    assert(opts[0] === 'All layers' && opts.includes('Sprite'), 'layer options ' + opts);
    await f.locator('[aria-label=Layer] .chip', { hasText: 'Sprite' }).click();
    await f.locator('input[aria-label=Name]').fill('Apple sprite');
    await f.locator('.btn', { hasText: 'Save template' }).click();
    await page.getByText('Saved "Apple sprite"').waitFor();
    const r = (await recs()).find(x => x.name === 'Apple sprite');
    assert(r && r.src === 'sprite' && r.px && r.pxW > 8 && r.pxW <= 32 && r.pxH <= 32, JSON.stringify(r));
    assert(r.palette.length >= 3, 'sprite colours ' + JSON.stringify(r.palette));
    const art = await E(async id => { const m = await import('./js/practice-mine.js'); const a = await m.pixelMine(m.mineById(id), 128); return { w: a.w, h: a.h, layers: a.layers.map(l => [l.name, l.visible]), ink: a.layers[1].rgba.filter((v, i) => i % 4 === 3 && v).length }; }, r.id);
    assert(art.w === r.pxW && art.h === r.pxH && art.ink > 20, 'own size at any style ' + JSON.stringify(art));
    assert(JSON.stringify(art.layers) === JSON.stringify([['Spare outline', false], ['Sprite', true]]), JSON.stringify(art.layers));
    // Opening it smooth: whole-number scale, crisp pixels (only the sprite's colours, no blended in-betweens).
    await sheetEl().locator('[aria-label="Style"] .chip', { hasText: 'Smooth' }).click();
    await mineUnit().locator('.practice-card', { hasText: 'Apple sprite' }).click();
    await waitTpl(r.id);
    const cols = await E(() => { const l = saEditor.doc.layers.find(x => x.name === 'Line art'); const d = saEditor.painter.canvasOf(l.id).getContext('2d').getImageData(200, 100, 1200, 900).data; const s = new Set(); let soft = 0; for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; if (d[i + 3] < 255) soft++; s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); } return { n: s.size, soft }; });
    assert(cols.soft === 0 && cols.n <= 12, 'crisp ' + JSON.stringify(cols));
  });

  await step('a picture of lines on white paper: the paper turns see-through; pixel version of a drawn outline', async () => {
    await openLibrary();
    const out = await E(async () => {
      const m = await import('./js/practice-mine.js');
      const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
      g.fillStyle = '#f7f5f0'; g.fillRect(0, 0, 800, 600); g.strokeStyle = '#1a1a1a'; g.lineWidth = 10; g.strokeRect(150, 120, 500, 360); g.beginPath(); g.moveTo(150, 120); g.lineTo(400, 20); g.lineTo(650, 120); g.stroke();
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
      const f = await m.openFromPicture({ files: [new File([blob], 'house sketch.jpg', { type: 'image/jpeg' })] });
      return !!f;
    });
    assert(out, 'form opened');
    const f = sheetEl();
    assert(await f.locator('.chip.on', { hasText: 'White paper' }).isVisible(), 'paper → see-through on for a photo');
    assert(await f.locator('input[aria-label=Name]').inputValue() === 'house sketch', 'name from the file');
    await f.locator('.btn', { hasText: 'Save template' }).click();
    await page.getByText('Saved "house sketch"').waitFor();
    const r = (await recs()).find(x => x.name === 'house sketch');
    assert(r && r.src === 'picture' && Math.abs(r.w - 510) <= 6 && Math.abs(r.h - 470) <= 8, 'cropped to the lines: ' + JSON.stringify(r));
    const a = await E(async id => {
      const S = await import('./js/storage.js'), rec = await S.getTemplateRec(id), img = await createImageBitmap(rec.outline), c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const mid = g.getImageData(Math.round(img.width / 2), Math.round(img.height * 0.6), 1, 1).data[3], line = g.getImageData(3, Math.round(img.height * 0.6), 4, 1).data;
      const m = await import('./js/practice-mine.js'), px = await m.pixelMine(m.mineById(id), 32);
      let n = 0; for (let i = 3; i < px.layers[1].rgba.length; i += 4) n += px.layers[1].rgba[i] > 0;
      return { mid, line: Math.max(line[3], line[7], line[11], line[15]), pw: px.w, ph: px.h, n };
    }, r.id);
    assert(a.mid === 0, 'paper is see-through: ' + a.mid);
    assert(a.line > 200, 'lines stay solid: ' + a.line);
    assert(a.pw === 32 && a.ph >= 26 && a.ph <= 32 && a.n > 40 && a.n < 32 * 32 * 0.5, 'pixel outline ' + JSON.stringify(a));
  });

  await step('manage: edit, save all to a file, delete, load it back (ids kept, nothing doubled)', async () => {
    await openLibrary();
    assert(await mineUnit().locator('.practice-card').count() === 3, 'three templates');
    await mineUnit().locator('.btn', { hasText: 'Manage' }).click();
    const m = sheetEl();
    await m.locator('.mine-row').first().waitFor();
    assert(await m.locator('.mine-row').count() === 3, 'three rows');
    await m.locator('.mine-row', { hasText: 'Ball on a shelf' }).getByRole('button', { name: /Edit/ }).click();
    await sheetEl().locator('input[aria-label=Name]').fill('Ball (edited)');
    await sheetEl().locator('.btn', { hasText: 'Save template' }).click();
    await page.waitForFunction(() => (KDL.store('studio-art').get('myTemplates', [])).some(e => e.name === 'Ball (edited)'));
    const before = await idx();
    const ball = before.find(e => e.name === 'Ball (edited)');
    assert(ball.id === tid && ball.palette.length >= 1, 'same template, edited ' + JSON.stringify(ball));
    await shot('mine-manage');
    const [dl] = await Promise.all([page.waitForEvent('download'), sheetEl().locator('.btn', { hasText: 'Save all to a file' }).click()]);
    const file = await dl.path(), json = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert(json.kind === 'kdl-studio-templates' && json.templates.length === 3 && json.templates.every(t => t.outline.startsWith('data:image/png')), 'file');
    assert(json.templates.find(t => t.src === 'sprite').px, 'sprite keeps its pixels');
    await sheetEl().locator('.mine-row', { hasText: 'Ball (edited)' }).getByRole('button', { name: /Delete/ }).click();
    await sheetEl().locator('.btn', { hasText: 'Delete' }).last().click();
    await page.waitForFunction(() => KDL.store('studio-art').get('myTemplates', []).length === 2);
    assert(!(await recs()).some(r => r.id === tid), 'record gone');
    const res = await E(async text => { const m = await import('./js/practice-mine.js'); return m.loadTemplatesFile(new File([text], 't.json')); }, fs.readFileSync(file, 'utf8'));
    assert(res.added === 1 && res.skipped === 2, JSON.stringify(res));
    const after = await idx();
    assert(after.length === 3 && after.some(e => e.id === tid && e.name === 'Ball (edited)'), 'back with its id ' + JSON.stringify(after.map(e => [e.id, e.name])));
    const again = await E(async text => { const m = await import('./js/practice-mine.js'); return m.loadTemplatesFile(new File([text], 't.json')); }, fs.readFileSync(file, 'utf8'));
    assert(again.added === 0 && again.skipped === 3, 'no doubles ' + JSON.stringify(again));
    const bad = await E(async () => { const m = await import('./js/practice-mine.js'); try { await m.loadTemplatesFile(new File(['{"kind":"nope"}'], 'x.json')); return 'loaded'; } catch (e) { return e.message; } });
    assert(/isn't a Studio Art templates file/.test(bad), bad);
    await closeSheets();
  });

  await step('colour names read sensibly', async () => {
    const n = await E(async () => { const m = await import('./js/practice-mine.js'); return { r: m.colourName('#d33a3a'), b: m.colourName('#1b2a6b'), g: m.colourName('#8c8c8c'), y: m.colourName('#f2d24a'), br: m.colourName('#6b3f24'), w: m.colourName('#fafafa'), k: m.colourName('#0a0a0a'), dup: m.namePalette(['#d33a3a', '#e04040']).map(p => p[0]) }; });
    assert(n.r === 'Red' && n.b === 'Dark blue' && n.g === 'Grey' && n.y === 'Yellow' && n.br === 'Dark brown' && n.w === 'White' && n.k === 'Black', JSON.stringify(n));
    assert(n.dup[0] !== n.dup[1], 'duplicates numbered ' + n.dup);
  });

  await step('a painting with nothing on it says so instead of saving an empty template', async () => {
    const msg = await E(async () => { const m = await import('./js/practice-mine.js'); try { const c = document.createElement('canvas'); c.width = 10; c.height = 10; await m.saveTemplate({ name: 'x', outline: c }); return 'saved'; } catch (e) { return e.message; } });
    assert(/empty/.test(msg), msg);
  });

  await step('phone: the library group and the form fit', async () => {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true });
    const p = await mctx.newPage();
    p.on('pageerror', e => errors.push('phone pageerror: ' + e.message));
    await p.goto(base + '/studio-art/'); await p.waitForSelector('.home-head');
    await p.locator('.home-tiles .tile', { hasText: 'Practice' }).click();
    await p.locator('.btn', { hasText: 'Make a template' }).tap();
    await p.locator('.tile', { hasText: 'From a painting' }).tap();
    await p.locator('.ts-overlay').last().getByText('No paintings yet').waitFor();
    const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    assert(!over, 'no sideways scrolling');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'mine-phone.png') });
    await mctx.close();
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
