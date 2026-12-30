// Shared by the Voice Lab browser tests: a small web server, made-up speech as the pretend microphone, step counting.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wav': 'audio/wav' };
const asked = [], power = { on: true }; // power.on = false: the server drops every connection, as if there were no internet
const serve = () => new Promise(res => { const srv = http.createServer((req, rsp) => {
  if (!power.on) { req.socket.destroy(); return; }
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); asked.push(p); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); rsp.end('nf'); return; }
  rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(rsp); }).listen(0, () => res(srv)); });
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
function unzip(buf) { const out = {}; let o = 0; while (buf.readUInt32LE(o) === 0x04034b50) { const size = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28); out[buf.slice(o + 30, o + 30 + nl).toString()] = buf.slice(o + 30 + nl + xl, o + 30 + nl + xl + size); o += 30 + nl + xl + size; } return out; }

async function setup(name, { args = [] } = {}) {
  const wav = await import(path.join(ROOT, 'audio-lab/js/util/wav.js')), fx = await import(path.join(__dirname, 'fixture.mjs'));
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-lab-')), talk = fx.babble(), mic = path.join(OUT, 'mic.wav'), line = path.join(OUT, 'my line.wav');
  fs.writeFileSync(mic, Buffer.from(wav.encodeWAV([talk], 44100, 16))); fs.writeFileSync(line, Buffer.from(wav.encodeWAV([talk, talk], 44100, 16)));
  const srv = await serve(), base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', ...(args.length ? args : ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`])] });
  const t = { passed: 0, failed: 0, errors: [], outside: [], base, browser, OUT, line, wav, asked, power, assert, unzip, ROOT };
  t.step = async (n, fn) => { const t0 = Date.now(); try { const r = await fn(); t.passed++; console.log(`  ✓ ${n}${typeof r === 'string' ? `  (${r})` : ''}`); } catch (e) { t.failed++; console.log(`  ✗ ${n}\n     ${e && e.stack || e}`); if (t.page) await t.page.screenshot({ path: path.join(OUT, `fail-${t.failed}.png`) }).catch(() => {}); } if (process.env.TIMES) console.log('      ', Date.now() - t0, 'ms'); };
  t.open = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, ...opts }); ctx.setDefaultTimeout(9000);
    ctx.on('request', r => { if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) t.outside.push(r.url()); });
    const page = t.page = await ctx.newPage(); page.on('console', m => { if (m.type() === 'error') t.errors.push(m.text()); }); page.on('pageerror', e => t.errors.push('pageerror: ' + e.message)); return page;
  };
  t.done = async () => { await browser.close(); srv.close(); console.log(`\n${name}: ${t.passed} passed, ${t.failed} failed${t.failed ? ' (pictures in ' + OUT + ')' : ''}`); if (!t.failed) fs.rmSync(OUT, { recursive: true, force: true }); process.exit(t.failed ? 1 : 0); };
  // shortcuts
  t.tab = async n => { await t.page.click(`.vl-tabs .tool:has-text("${n}")`); await t.page.waitForSelector(`.vl-tabs .tool.on:has-text("${n}")`); };
  t.undo = () => t.page.locator('.toast button:has-text("Undo")').last().click(); // newest message
  t.sheet = () => t.page.locator('.ts-overlay').last();
  t.ready = () => t.page.waitForFunction(() => window.vlVoice && vlVoice.last && !document.querySelector('.spin.on'));
  t.gone = () => t.page.waitForFunction(() => !document.querySelector('.splash'));
  t.record = async ms => { await t.page.click('.rec-btn'); const ok = t.page.locator('button:has-text("OK, continue")'); await Promise.race([ok.waitFor().catch(() => {}), t.page.waitForSelector('.recorder[data-state=on]')]); if (await ok.count()) await ok.click(); await t.page.waitForSelector('.recorder[data-state=on]'); await t.page.waitForTimeout(ms); await t.page.click('.rec-btn'); };
  t.download = async act => { const [d] = await Promise.all([t.page.waitForEvent('download', { timeout: 30000 }), act()]); const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f); return { name: d.suggestedFilename(), data: fs.readFileSync(f) }; };
  t.wavOf = b => wav.parseWAV(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  t.level = x => { let p = 0, s = 0; for (const v of x) { p = Math.max(p, Math.abs(v)); s += v * v; } return { peakDb: 20 * Math.log10(p), rms: Math.sqrt(s / x.length) }; };
  /** Nothing wider than the screen, every visible button at least 44 px where it counts, nothing on top of another control. */
  t.check = async where => {
    const r = await t.page.evaluate(() => {
      const bad = [], W = innerWidth, H = innerHeight, vis = e => { if (!e.checkVisibility()) return false; const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0' && e.getClientRects().length; };
      if (document.documentElement.scrollWidth > W + 1) bad.push(`page is ${document.documentElement.scrollWidth} wide`);
      const over = [...document.querySelectorAll('.ts-overlay')].pop(), els = [...(over || document).querySelectorAll('button, select, input:not([type=file]), a.btn, a.icon-btn, textarea')].filter(vis);
      const scroller = e => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p); if (/auto|scroll/.test(o.overflowX) && p.scrollWidth > p.clientWidth + 1) return true; } return false; };
      for (const e of els) { const b = e.getBoundingClientRect(), n = (e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 30), sw = e.matches('.switch, input[type=checkbox]');
        if (!scroller(e) && (b.left < -1 || b.right > W + 1)) bad.push(`"${n}" runs off the side`); if (!sw && (b.height < 39.5 || b.width < 39.5)) bad.push(`"${n}" is ${Math.round(b.width)}×${Math.round(b.height)}`);
        // scrolled into view, a tap in the middle must reach it
        if (!e.disabled) { e.scrollIntoView({ block: 'center', inline: 'center' }); const q = e.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2, hit = document.elementFromPoint(x, y); if (y > 0 && y < H && hit && !(e === hit || e.contains(hit) || hit.contains(e) || hit.closest('.toast'))) bad.push(`"${n}" is covered by .${hit.className || hit.tagName}`); } }
      scrollTo(0, 0); return bad; });
    assert(!r.length, `${where}: ${r.slice(0, 6).join('; ')}`);
  };
  return t;
}
module.exports = { setup };
