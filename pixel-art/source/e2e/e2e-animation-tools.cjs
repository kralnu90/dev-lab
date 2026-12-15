// Pixel Art batch 3, end to end (Playwright + Chromium):  node pixel-art/source/e2e/e2e-animation-tools.cjs
// Runs against the built app in pixel-art/ (and Tileset Creator next to it). Tags (frame menu → Tags → new, name,
// range, ping-pong; timeline stripes) → hold ▶ to pick the tag; playback follows it → touch and hold picks a colour
// → Export shows the Godot row → Send to Tileset Creator opens there with a new-map offer and the slice preview.
// SHOTS=dir saves screenshots; CHROME=/path/to/chrome; ROOT=served folder.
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
  // Tap a toolbar group (a second tap opens its menu when it wasn't the active one), then pick a tool.
  const pickTool = async (group, tool) => {
    await toolBtn(group).click();
    if (!(await page.locator('.popover').count())) await page.locator('nav.toolbar button.tool.on').click();
    await page.locator('.popover .pop-tool', { hasText: tool }).click();
  };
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



  await step('four frames, one pixel each', async () => {
    await E(() => {
      const { ed } = globalThis.__pixelEditor;
      for (let i = 1; i < 4; i++) ed.addFrame(false);
      ed.sprite.frames.forEach((f, i) => { ed.setFrame(f.id); ed.activeCel[i] = 0xff0000ff; ed.setFrameDuration(60); });
      ed.setFrame(ed.sprite.frames[0].id);
      ed.sprite.name = 'Hero';
    });
    await page.waitForTimeout(250);
    assert((await page.locator('.tl-frame').count()) === 4);
  });

  await step('Tags: new tag from the frame menu, name it, frames 1–3, ping-pong; stripes show on the timeline', async () => {
    await page.locator('.tl-frame').first().click(); // the current frame: opens its menu
    await page.locator('.popover .pop-tool', { hasText: 'Tags' }).click();
    const panel = page.locator('.panel', { hasText: 'Animation tags' });
    await panel.locator('button', { hasText: 'New tag from frame 1' }).click();
    await panel.locator('input[aria-label="Tag name"]').fill('walk');
    await panel.locator('input[aria-label="Tag name"]').dispatchEvent('change');
    // New tags run to the end of the untagged frames (4); bring the end back to 3.
    await panel.locator('button[aria-label="Last frame earlier"]').click();
    await panel.locator('.chip', { hasText: 'Ping-pong' }).click();
    const t = await E(() => globalThis.__pixelEditor.ed.tags.map((t) => ({ name: t.name, play: t.play })));
    assert(JSON.stringify(t) === JSON.stringify([{ name: 'walk', play: 'pingpong' }]), JSON.stringify(t));
    await page.waitForTimeout(250);
    await shot('b3-01-tag');
    await panel.locator('.pop-back', { hasText: 'All tags' }).click();
    assert(await panel.locator('.tag-item', { hasText: 'frames 1–3' }).isVisible(), 'listed with its range');
    await closePanel();
    await page.waitForTimeout(200);
    assert(await page.locator('.tl-tag.start', { hasText: 'walk' }).isVisible(), 'name on the first frame');
    assert((await page.locator('.tl-tag').count()) === 3, 'stripes on frames 1–3');
  });

  await step('Hold ▶: choose the tag; it plays 1,2,3,2,1… and never frame 4', async () => {
    const play = page.locator('.timeline button[aria-label^="Play"]');
    const b = await play.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
    const pop = page.locator('.popover', { hasText: 'All frames' });
    await pop.waitFor();
    await pop.locator('.play-choice', { hasText: 'walk' }).click();
    const seen = await E(() => new Promise((res) => {
      const { ed } = globalThis.__pixelEditor; const out = []; let last = -1;
      const iv = setInterval(() => { if (ed.frameIndex !== last) { last = ed.frameIndex; out.push(last); } }, 10);
      setTimeout(() => { clearInterval(iv); res(out); }, 700);
    }));
    assert(!seen.includes(3), 'frame 4 never shows: ' + seen);
    const s = seen.join('');
    assert(s.includes('0121') || s.includes('1210') || s.includes('2101'), 'ping-pong order: ' + s);
    assert(await page.locator('.timeline button[aria-label="Stop"]').isVisible());
    await page.locator('.timeline button[aria-label="Stop"]').click();
    await page.waitForTimeout(200);
    assert(await page.locator('.timeline button[aria-label="Play walk"]').isVisible(), 'the play button remembers the tag');
  });

  await step('Touch and hold on the drawing picks its colour (and draws nothing)', async () => {
    await E((c) => { const { ed } = globalThis.__pixelEditor; ed.setFrame(ed.sprite.frames[0].id); ed.activeCel[5 * 32 + 5] = c; ed.emit('pixels'); ed.setColor(0xff00ff00); }, R3);
    const before = await E(() => globalThis.__pixelEditor.ed.history.size);
    const p = await at(5, 5);
    await E(([x, y]) => new Promise((res) => {
      const c = document.querySelector('.view-canvas');
      const ev = (type) => new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true });
      c.dispatchEvent(ev('pointerdown'));
      setTimeout(() => { c.dispatchEvent(ev('pointerup')); res(); }, 650);
    }), [p.x, p.y]);
    assert((await E(() => globalThis.__pixelEditor.ed.color >>> 0)) === R3, 'picked');
    assert((await px(5, 5)) === R3, 'nothing painted over it');
    assert((await E(() => globalThis.__pixelEditor.ed.history.size)) === before, 'no history step');
    // A quick tap still draws.
    await E(([x, y]) => new Promise((res) => {
      const c = document.querySelector('.view-canvas');
      const ev = (type) => new PointerEvent(type, { pointerType: 'touch', pointerId: 8, isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true });
      c.dispatchEvent(ev('pointerdown'));
      setTimeout(() => { c.dispatchEvent(ev('pointerup')); res(); }, 60);
    }), [(await at(9, 9)).x, (await at(9, 9)).y]);
    assert((await px(9, 9)) === R3, 'a tap paints with the picked colour');
  });

  await step('Export: Godot row (sheet + .tres) and Send to Tileset Creator are there', async () => {
    await page.locator('button[aria-label="Sprite menu"], .topbar button[aria-label="Menu"]').first().click();
    await page.locator('.panel .tile, .panel button', { hasText: 'Export' }).first().click();
    const panel = page.locator('.panel', { hasText: 'Sprite sheet + JSON' });
    await panel.waitFor();
    assert(await panel.locator('.export-row', { hasText: 'Godot · 2 animations' }).isVisible(), 'Godot row');
    assert(await panel.locator('.export-row', { hasText: 'hero-sheet.png + hero.tres' }).isVisible(), 'its files');
    await page.waitForTimeout(250);
    await shot('b3-02-export');
  });

  await step('Send to Tileset Creator: it opens there, offers a new map, and shows the cut-up preview', async () => {
    await page.locator('.export-row', { hasText: 'Send to Tileset Creator' }).click();
    await page.waitForURL(/tileset-creator/);
    const offer = page.locator('.ts-overlay', { hasText: 'Hero from Pixel Art' });
    await offer.waitFor({ timeout: 10000 }).catch(async (e) => { await shot('b3-03-debug'); console.log(await page.evaluate(() => document.body.innerText.slice(0, 400))); throw e; });
    await shot('b3-03-tileset-offer');
    await offer.locator('button', { hasText: 'New map' }).click();
    await page.locator('.ts-overlay', { hasText: 'Add tiles: Hero' }).waitFor({ timeout: 10000 });
    assert(await page.evaluate(() => !!window.tsEditor), 'map editor open');
    assert(await page.evaluate(() => localStorage.getItem('kdl:handoff:tileset-creator')) === null, 'the note was used up');
    await shot('b3-04-tileset-slice');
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
