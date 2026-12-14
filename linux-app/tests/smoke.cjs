// Linux app smoke test: launches the packed app (dist/linux-unpacked, through its launcher) with Playwright's
// Electron driver and checks it really works as a desktop app:
// launcher renders at the right version → it knows it's the Linux app (no service worker) → every tool opens
// with no errors → Studio Art paints and saves a PNG through the download handler → links to websites don't
// open inside the app → the Update button reaches the updater → closing the window quits the app → work survives
// closing and reopening the app → updater dry run (real download + fingerprint check). Screenshots go to test-output/.
// Run after `npm run dist`:  xvfb-run -a node tests/smoke.cjs
const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP = path.resolve(__dirname, '..');
const EXE = process.env.KDL_EXE || path.join(APP, 'dist/linux-unpacked/kralnu-dev-lab');
const OUT = path.join(APP, 'test-output');
const VERSION = JSON.parse(fs.readFileSync(path.join(APP, '..', 'version.json'), 'utf8')).version;
const DL = fs.mkdtempSync(path.join(os.tmpdir(), 'kdl-dl-'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'kdl-profile-'));
fs.mkdirSync(OUT, { recursive: true });

let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n     ' + (e && e.stack || e)); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const launch = () => electron.launch({ executablePath: EXE, args: [`--user-data-dir=${PROFILE}`], env: { ...process.env, KDL_TEST_DOWNLOADS: DL }, timeout: 60000 });

(async () => {
  let app = await launch();
  let win = await app.firstWindow();
  const errors = [];
  // Only the app's own files count: the update check asks api.github.com for the latest release, and GitHub often
  // turns the shared test machines away (403/429). Those failed online requests are logged, not failures
  // (same rule as the Android smoke test).
  const online = [];
  const ownFile = m => { const u = (m.location && m.location().url) || ''; return !u || u.startsWith('app://'); };
  const watch = w => {
    w.on('pageerror', e => errors.push(`${w.url()}: ${e.message}`));
    w.on('console', m => {
      if (m.type() !== 'error') return;
      if (/^Failed to load resource/.test(m.text()) && !ownFile(m)) { online.push(`${m.location().url}: ${m.text()}`); return; }
      errors.push(`${w.url()}: ${m.text()}`);
    });
    w.on('response', r => { if (r.status() >= 400 && !r.url().startsWith('app://')) online.push(`${r.url()}: ${r.status()}`); });
  };
  watch(win);

  await step(`launcher opens at v${VERSION}`, async () => {
    await win.waitForLoadState('domcontentloaded');
    await win.waitForFunction(() => window.KDL && document.querySelector('.tool-card, .tool, a[href]'), null, { timeout: 30000 });
    assert(win.url() === 'app://lab/index.html', 'url ' + win.url());
    const st = await win.evaluate(() => ({ v: KDL.VERSION, desktop: KDL.DESKTOP, app: KDL.APP, native: KDL.NATIVE, kd: window.kdlDesktop }));
    assert(st.v === VERSION && st.desktop && st.app && !st.native && st.kd.version === VERSION && st.kd.platform === 'linux', JSON.stringify(st));
    assert(await app.evaluate(({ app }) => app.getVersion()) === VERSION, 'app version');
    await win.screenshot({ path: path.join(OUT, '01-launcher.png') });
  });

  await step('no service worker in the app; nothing from the network is needed', async () => {
    const regs = await win.evaluate(async () => ('serviceWorker' in navigator) ? (await navigator.serviceWorker.getRegistrations().catch(() => [])).length : 0);
    assert(regs === 0, 'registrations: ' + regs);
  });

  for (const [dir, ready] of [['studio-art', '.home-head'], ['tileset-creator', 'body'], ['sound-lab', 'body'], ['audio-lab', 'body'], ['storyboard', 'body'], ['pixel-art', 'body']]) {
    await step(`${dir} opens with no errors`, async () => {
      const before = errors.length;
      await win.goto(`app://lab/${dir}/`);
      await win.waitForSelector(ready, { timeout: 30000 });
      await win.waitForTimeout(1500);
      const txt = await win.evaluate(() => document.body.innerText.length);
      assert(txt > 20, dir + ' rendered no text');
      await win.screenshot({ path: path.join(OUT, `02-${dir}.png`) });
      assert(errors.length === before, errors.slice(before).join('\n'));
    });
  }

  await step('Studio Art: paint, and save a PNG through the download handler', async () => {
    await win.goto('app://lab/studio-art/');
    await win.waitForSelector('.home-head');
    await win.evaluate(async () => {
      const S = await import('./js/storage.js'), M = await import('./js/model.js');
      const p = M.newPainting({ w: 400, h: 300 }); p.name = 'Linux test'; await S.savePainting(p, null); await window.saOpen(p.id);
    });
    await win.waitForFunction(() => window.saEditor && saEditor.doc);
    await win.evaluate(() => { const P = saEditor.painter, g = P.canvasOf().getContext('2d'); g.fillStyle = '#d02020'; g.fillRect(50, 50, 120, 90); P.dirtyLayers.add(saEditor.doc.active); P.rebuild(); saEditor.save(); });
    await win.screenshot({ path: path.join(OUT, '03-studio-art.png') });
    await win.evaluate(async () => {
      const { downloadBlob } = await import('../tileset-creator/js/ui.js');
      const c = saEditor.painter.flatten(); const b = await new Promise(r => c.toBlob(r, 'image/png'));
      downloadBlob(b, 'linux-test.png');
    });
    const f = path.join(DL, 'linux-test.png');
    for (let i = 0; i < 40 && !(fs.existsSync(f) && fs.statSync(f).size > 0); i++) await new Promise(r => setTimeout(r, 250));
    assert(fs.existsSync(f), 'no file saved in ' + DL + ': ' + fs.readdirSync(DL).join(','));
    const head = fs.readFileSync(f).subarray(0, 8).toString('hex');
    assert(head === '89504e470d0a1a0a', 'not a PNG: ' + head);
  });

  await step('links to websites open outside the app, not in a new app window', async () => {
    const n = (await app.windows()).length;
    await win.evaluate(() => window.open('https://kralnugames.com', '_blank'));
    await win.waitForTimeout(1500);
    assert((await app.windows()).length === n, 'a new window opened');
    assert(win.url().startsWith('app://lab/'), 'navigated away: ' + win.url());
  });

  await step('Update button: reaches the app\'s updater, and says so plainly when this copy can\'t update itself', async () => {
    assert(await win.evaluate(() => typeof window.kdlDesktop.installUpdate === 'function' && typeof window.kdlDesktop.onUpdateProgress === 'function'), 'updater exposed');
    // This test copy runs from a folder (not the .deb or an AppImage), so it must refuse and offer the releases page.
    await win.evaluate(() => KDL.forceUpdate());
    await win.waitForSelector('.banner.kdl-updating >> text=can\'t update itself', { timeout: 15000 });
    assert(await win.locator('.banner.kdl-updating button', { hasText: 'Open the releases page' }).count() === 1, 'releases button');
    await win.screenshot({ path: path.join(OUT, '07-update-banner.png') });
    await win.locator('.banner.kdl-updating [aria-label=Dismiss]').click();
  });

  await step('microphone and storage are available', async () => {
    const st = await win.evaluate(async () => ({ md: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), idb: !!window.indexedDB, secure: window.isSecureContext }));
    assert(st.md && st.idb && st.secure, JSON.stringify(st));
  });

  await step('closing the window quits the app', async () => {
    await win.waitForTimeout(1500); // let the painting save
    const proc = app.process();
    const exited = new Promise(r => proc.once('exit', () => r(true)));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.close())).catch(() => {});
    const ok = await Promise.race([exited, new Promise(r => setTimeout(() => r(false), 15000))]);
    if (!ok) {
      const info = await Promise.race([app.evaluate(({ BrowserWindow, webContents }) => ({ windows: BrowserWindow.getAllWindows().length, pages: webContents.getAllWebContents().map(c => c.getURL()) })), new Promise(r => setTimeout(() => r('main process not answering'), 3000))]).catch(e => String(e));
      try { process.kill(proc.pid, 'SIGKILL'); } catch (e) { /* gone */ }
      throw new Error('still running 15 s after its window closed: ' + JSON.stringify(info));
    }
  });

  await step('work is still there after closing and reopening the app', async () => {
    app = await launch(); win = await app.firstWindow(); watch(win);
    await win.goto('app://lab/studio-art/');
    await win.waitForSelector('.home-head');
    const names = await win.evaluate(async () => (await (await import('./js/storage.js')).listPaintings()).map(p => p.name));
    assert(names.includes('Linux test'), 'paintings: ' + names.join(', '));
  });

  await step('updater dry run: finds the latest release\'s .deb, downloads it and checks its fingerprint', async () => {
    await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 10000))]);
    try { process.kill(app.process().pid, 'SIGKILL'); } catch (e) { /* closed */ }
    const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kdl-upd-'));
    app = await electron.launch({ executablePath: EXE, args: [`--user-data-dir=${prof}`], timeout: 60000,
      env: { ...process.env, KDL_UPDATE_TEST_KIND: 'deb', KDL_UPDATE_TEST_AS_VERSION: '0.0.1', KDL_UPDATE_TEST_DRY_RUN: '1' } });
    win = await app.firstWindow(); watch(win);
    await win.waitForFunction(() => window.KDL && window.kdlDesktop, null, { timeout: 30000 });
    const r = await win.evaluate(async () => { const seen = []; const off = window.kdlDesktop.onUpdateProgress(p => seen.push(p.stage)); const res = await window.kdlDesktop.installUpdate(); off(); return { res, seen: [...new Set(seen)] }; });
    if (r.res.reason === 'error' && /GitHub said (403|429)/.test(r.res.message)) { console.log('     (GitHub turned this machine away: ' + r.res.message + ': skipped)'); return; }
    assert(r.res.reason === 'dry-run' && r.res.size > 5e6, JSON.stringify(r));
    assert(r.seen.includes('check') && r.seen.includes('download'), 'progress ' + r.seen);
    console.log('     ' + r.res.message);
  });

  await step('no console errors', async () => { assert(!errors.length, errors.join('\n')); });

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 10000))]);
  try { process.kill(app.process().pid, 'SIGKILL'); } catch (e) { /* already closed */ }
  if (online.length) console.log(`online requests that failed (not counted): ${[...new Set(online)].join(' | ')}`);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
