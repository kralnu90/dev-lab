// Pixel Art practice tools, end to end (Playwright + Chromium):  node pixel-art/source/e2e/e2e-practice-tools.cjs
// Runs against the built app in pixel-art/ (build first). New 32×32 sprite → Shade brush from the Draw group
// (Lighten/Darken label, one step per stroke, palette-order option, undo) → View menu: 1× preview, Greyscale check
// (canvas shows greys, the sprite is untouched), Check my pixels (lone pixel circled, counts, Clear the circles,
// circles clear when you draw, Keep one of two close colours swaps it and undo brings it back) → Palette → Mix →
// Shade ramp from A (steps, sliders, add to palette) → Recolour (live preview, drawing paused, Cancel, "only colours
// like this", Apply = one undo step with the used swatches) → phone size. No console errors.
// SHOTS=dir saves screenshots; CHROME=/path/to/chrome uses that browser instead of Playwright's.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ROOT || path.resolve(__dirname, '../../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
function serve() {
  return new Promise((res) => {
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

// Colours (packed like the app: 0xAABBGGRR).
const rgba = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const G1 = rgba(20, 60, 30), G2 = rgba(40, 110, 50), G3 = rgba(80, 170, 80), G4 = rgba(170, 230, 140);
const R1 = rgba(90, 20, 30), R2 = rgba(170, 40, 50), R3 = rgba(240, 100, 90);
const NEAR = rgba(172, 41, 51); // looks the same as R2
const INK = rgba(20, 20, 30);
const PAL = [G1, G2, G3, G4, R1, R2, R3, INK, NEAR];

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 }, deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
  const E = (fn, arg) => page.evaluate(fn, arg);
  const px = (x, y) => E(([x, y]) => { const { ed } = globalThis.__pixelEditor; return ed.activeCel[y * ed.w + x] >>> 0; }, [x, y]);
  // Screen position of a sprite pixel's centre.
  const at = (x, y) => E(([x, y]) => {
    const { view } = globalThis.__pixelEditor;
    const r = document.querySelector('.view-canvas').getBoundingClientRect();
    return { x: r.left + view.ox + (x + 0.5) * view.scale, y: r.top + view.oy + (y + 0.5) * view.scale };
  }, [x, y]);
  const drag = async (pts) => {
    const p0 = await at(...pts[0]);
    await page.mouse.move(p0.x, p0.y); await page.mouse.down();
    for (const p of pts.slice(1)) { const q = await at(...p); await page.mouse.move(q.x, q.y, { steps: 4 }); }
    await page.mouse.up();
  };
  const tap = (x, y) => drag([[x, y]]);
  const toolBtn = (name) => page.locator('nav.toolbar button.tool', { hasText: name });
  const pickTool = async (group, tool) => { await toolBtn(group).click(); await page.locator('.popover .pop-tool', { hasText: tool }).click(); };
  const toggle = (label) => page.locator('.popover .toggle-row, .panel .toggle-row', { hasText: label }).locator('input.switch');
  const closePanel = () => page.locator('.panel-back').last().click();
  // Close a popover by tapping the canvas well away from the sprite (that tap never draws).
  const closePop = async () => {
    const r = await page.locator('.view-canvas').boundingBox();
    await page.mouse.click(r.x + r.width - 6, r.y + r.height - 6);
  };

  await step('new 32×32 sprite opens in the editor', async () => {
    await page.goto(`${base}/pixel-art/?e2e`);
    await page.locator('button', { hasText: 'New sprite' }).first().click();
    await page.locator('.template', { hasText: '32×32 Sprite' }).click();
    await page.locator('button', { hasText: 'Create sprite' }).click();
    await page.waitForFunction(() => globalThis.__pixelEditor);
    await E((pal) => { const { ed } = globalThis.__pixelEditor; ed.sprite.palette = pal; ed.emit('palette'); ed.setColor(pal[1]); }, PAL);
    await page.waitForTimeout(300);
    assert((await E(() => globalThis.__pixelEditor.ed.w)) === 32);
  });

  await step('pencil draws a line in the chosen colour', async () => {
    await drag([[2, 4], [12, 4]]);
    assert((await px(2, 4)) === G2 && (await px(12, 4)) === G2, 'line drawn');
  });

  await step('Shade brush is in the Draw group and reads "Lighten"', async () => {
    await pickTool('Pencil', 'Shade');
    assert((await E(() => globalThis.__pixelEditor.ed.tool)) === 'shade');
    assert(await toolBtn('Lighten').isVisible(), 'toolbar says Lighten');
  });

  await step('one stroke lightens each pixel one step, even brushed over twice', async () => {
    await drag([[2, 4], [6, 4], [2, 4]]);
    assert((await px(2, 4)) === G3, 'one step lighter');
    assert((await px(6, 4)) === G3);
    assert((await px(7, 4)) === G2, 'untouched past the stroke');
    assert((await px(2, 6)) === 0, 'empty pixels stay empty');
    await tap(2, 4);
    assert((await px(2, 4)) === G4, 'a second stroke goes one more step');
    await tap(2, 4);
    assert((await px(2, 4)) === G4, 'stops at the lightest green, never jumps to another colour');
    await shot('pa-01-shaded');
  });

  await step('Darken toggle flips the label and the direction; undo takes back a stroke', async () => {
    await toolBtn('Lighten').click();
    await toggle('Darken').click();
    await closePop();
    assert(await toolBtn('Darken').isVisible(), 'toolbar says Darken');
    await drag([[8, 4], [10, 4]]);
    assert((await px(9, 4)) === G1, 'one step darker');
    await page.locator('button[aria-label="Undo"]').click();
    assert((await px(9, 4)) === G2, 'undo');
  });

  await step('Follow palette order: steps to the swatch beside it', async () => {
    await toolBtn('Darken').click();
    assert(await page.locator('.popover .toggle-row', { hasText: 'Follow palette order' }).isVisible());
    await toggle('Follow palette order').click();
    await toggle('Darken').click(); // back to lighten
    await closePop();
    await tap(11, 4);
    assert((await px(11, 4)) === G3);
    assert((await E(() => globalThis.__pixelEditor.ed.opts.shadeByOrder)) === true);
  });

  const viewMenu = () => page.locator('button[aria-label="View and input"]').click();

  await step('1× preview shows the sprite at actual size in the corner', async () => {
    await viewMenu();
    await toggle('1× preview').click();
    await closePop();
    assert((await E(() => globalThis.__pixelEditor.view.preview1x)) === true);
    await page.waitForTimeout(200);
    // The green line, 1:1, inside the dark preview box at the top right of the canvas.
    const found = await E(() => {
      const c = document.querySelector('.view-canvas');
      const d = c.getContext('2d').getImageData(c.width - 200, 0, 200, 120).data;
      let greens = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 90 && d[i] < 120 && d[i + 2] < 120) greens++;
      return greens;
    });
    assert(found >= 10, 'green pixels in the preview: ' + found);
    await shot('pa-02-preview');
  });

  await step('Greyscale check: the canvas shows greys, the sprite keeps its colours', async () => {
    await viewMenu();
    await toggle('Greyscale check').click();
    await closePop();
    await page.waitForTimeout(200);
    const p = await at(4, 4);
    const sample = await E(([x, y]) => {
      const c = document.querySelector('.view-canvas'), r = c.getBoundingClientRect();
      return [...c.getContext('2d').getImageData(Math.round(x - r.left), Math.round(y - r.top), 1, 1).data];
    }, [p.x, p.y]);
    assert(sample[0] === sample[1] && sample[1] === sample[2], 'grey on screen: ' + sample);
    assert((await px(4, 4)) === G3, 'sprite unchanged');
    await shot('pa-03-greyscale');
    await viewMenu();
    await toggle('Greyscale check').click();
    await closePop();
  });

  await step('Check my pixels circles a lone pixel; Clear and drawing both clear the circles', async () => {
    await E((c) => globalThis.__pixelEditor.ed.setColor(c), INK);
    await pickTool('Lighten', 'Pencil');
    await tap(20, 20);
    await viewMenu();
    await page.locator('.popover button', { hasText: 'Check my pixels' }).click();
    const panel = page.locator('.panel', { hasText: 'Check my pixels' });
    await panel.waitFor();
    await shot('pa-04-check');
    assert(await panel.locator('.toggle-row', { hasText: 'Lone pixels: 1' }).isVisible(), 'one lone pixel: ' + (await panel.locator('.toggle-row').allInnerTexts()).join(' / ') + ' px=' + (await px(20, 20)));
    const marks = await E(() => globalThis.__pixelEditor.view.checkMarks);
    assert(marks.some((m) => m.x === 20 && m.y === 20), 'circle on it');
    await shot('pa-04-check');
    await panel.locator('.toggle-row', { hasText: 'Lone pixels' }).locator('input.switch').click();
    assert((await E(() => globalThis.__pixelEditor.view.checkMarks.length)) === 0, 'hidden when its kind is off');
    await panel.locator('.toggle-row', { hasText: 'Lone pixels' }).locator('input.switch').click();
    assert((await E(() => globalThis.__pixelEditor.view.checkMarks.length)) > 0);
    await closePanel();
    await page.waitForTimeout(400);
    assert((await E(() => globalThis.__pixelEditor.view.checkMarks.length)) > 0, 'circles stay after closing');
    await tap(25, 25);
    assert((await E(() => globalThis.__pixelEditor.view.checkMarks.length)) === 0, 'drawing clears them');
  });

  await step('close colours: keep one, the other is swapped everywhere; undo brings it back', async () => {
    await E(([a, b]) => { const { ed } = globalThis.__pixelEditor; ed.setColor(a); }, [R2]);
    await drag([[2, 10], [8, 10]]);
    await E((c) => globalThis.__pixelEditor.ed.setColor(c), NEAR);
    await drag([[2, 11], [8, 11]]);
    await viewMenu();
    await page.locator('.popover button', { hasText: 'Check my pixels' }).click();
    const panel = page.locator('.panel', { hasText: 'Check my pixels' });
    await panel.locator('h3', { hasText: 'Close colours: 1' }).waitFor();
    await panel.locator('button.check-keep', { hasText: 'Keep #AA2832' }).click();
    await panel.locator('h3', { hasText: 'Close colours: 0' }).waitFor();
    assert((await px(5, 11)) === R2, 'swapped');
    await closePanel();
    await page.locator('button[aria-label="Undo"]').click();
    assert((await px(5, 11)) === NEAR, 'undo restores it');
    assert((await px(5, 10)) === R2);
  });

  await step('Palette → Mix → Shade ramp from A: steps, sliders, add to palette', async () => {
    await E((c) => globalThis.__pixelEditor.ed.setColor(c), R2);
    await page.locator('button.cur-color').click();
    await page.locator('.panel .tab', { hasText: 'Mix' }).click();
    const panel = page.locator('.panel', { hasText: 'Shade ramp from A' });
    await panel.waitFor();
    const rampRow = panel.locator('h3:has-text("Shade ramp from A") ~ .mix-ramp').first();
    assert((await rampRow.locator('.swatch').count()) === 5, '5 steps');
    const before = await rampRow.locator('.swatch').nth(0).getAttribute('style');
    await panel.locator('input[aria-label="Hue shift"]').fill('100');
    const after = await rampRow.locator('.swatch').nth(0).getAttribute('style');
    assert(before !== after, 'hue shift changes the shadow');
    const stepper = panel.locator('.stepper', { hasText: 'Add ramp to palette' }).last();
    await stepper.locator('button', { hasText: '+' }).click();
    assert((await panel.locator('h3:has-text("Shade ramp from A") ~ .mix-ramp').first().locator('.swatch').count()) === 6, '6 steps');
    const n0 = await E(() => globalThis.__pixelEditor.ed.sprite.palette.filter((c) => c >>> 24).length);
    await panel.locator('.stepper', { hasText: 'Add ramp to palette' }).last().locator('button', { hasText: 'Add ramp to palette' }).click();
    const n1 = await E(() => globalThis.__pixelEditor.ed.sprite.palette.filter((c) => c >>> 24).length);
    assert(n1 > n0, `palette grew ${n0} → ${n1}`);
    await shot('pa-05-ramp');
    await closePanel();
  });

  const slide = (sel, v) => page.locator(sel).evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);

  await step('Recolour: live preview on the canvas, drawing is paused, Cancel puts it back', async () => {
    await E((c) => globalThis.__pixelEditor.ed.setColor(c), G3);
    await page.locator('button.cur-color').click();
    await page.locator('.panel button', { hasText: 'Recolour the drawing' }).click();
    const bar = page.locator('.recolor-bar');
    await bar.waitFor();
    const steps = await E(() => globalThis.__pixelEditor.ed.history.size);
    const g = await px(4, 4);
    await slide('.recolor-bar input[aria-label="Hue"]', 150);
    const p = await px(4, 4);
    assert(p !== g, 'preview recolours');
    assert(((p & 255) > ((p >>> 8) & 255)), 'green turned red-ish: ' + p.toString(16));
    assert(await bar.locator('.num', { hasText: '+150°' }).isVisible());
    assert((await E(() => globalThis.__pixelEditor.ed.history.size)) === steps, 'no history while previewing');
    await shot('pa-07-recolour');
    await tap(28, 28);
    assert((await px(28, 28)) === 0, 'drawing paused while the bar is open');
    await bar.locator('button', { hasText: 'Cancel' }).click();
    await bar.waitFor({ state: 'detached' });
    assert((await px(4, 4)) === g, 'cancel restores');
  });

  await step('Recolour: Apply is one undo step and recolours the used swatches; Select → Edit has it too', async () => {
    const g = await px(4, 4), r2 = await px(5, 10);
    const pal0 = await E(() => globalThis.__pixelEditor.ed.sprite.palette.slice());
    await toolBtn('Select').click(); // switch to Select…
    await toolBtn('Select').click(); // …and open its menu
    await page.locator('.popover .pop-tool', { hasText: 'Edit…' }).click();
    await page.locator('.popover .pop-tool', { hasText: 'Recolour' }).click();
    const bar = page.locator('.recolor-bar');
    await bar.waitFor();
    await bar.locator('summary', { hasText: 'Which pixels' }).click();
    await bar.locator('.toggle-row', { hasText: 'Only colours like this' }).locator('input.switch').click(); // the current colour is a green
    await slide('.recolor-bar input[aria-label="Hue"]', 150);
    assert((await px(5, 10)) === r2, 'reds left alone');
    await bar.locator('button', { hasText: 'Apply' }).click();
    await bar.waitFor({ state: 'detached' });
    const after = await px(4, 4);
    assert(after !== g, 'applied');
    const pal1 = await E(() => globalThis.__pixelEditor.ed.sprite.palette.slice());
    assert(pal1.includes(after) && !pal1.includes(g), 'the swatch moved with the pixels');
    assert(pal1.includes(pal0[5]), 'unrelated swatches kept');
    await page.locator('button[aria-label="Undo"]').click();
    assert((await px(4, 4)) === g, 'one undo restores the pixels');
    assert(JSON.stringify(await E(() => globalThis.__pixelEditor.ed.sprite.palette)) === JSON.stringify(pal0), '...and the palette');
    await toolBtn('Pencil').click();
  });

  await step('phone size: View menu items fit on screen', async () => {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.waitForTimeout(300);
    await viewMenu();
    const box = await page.locator('.popover button', { hasText: 'Check my pixels' }).boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 780, 'in view: ' + JSON.stringify(box));
    await shot('pa-06-phone');
  });

  await step('no console errors', async () => {
    const real = errors.filter((e) => !/favicon|Failed to load resource/.test(e));
    assert(real.length === 0, real.join('\n'));
  });

  await browser.close();
  srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
