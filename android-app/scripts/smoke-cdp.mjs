// Inspect the running Dev Lab WebView over the Chrome DevTools protocol (debug builds only).
// Usage: node smoke-cdp.mjs <port> <screenshot-out.jpg>
// Prints a JSON report and exits 1 if the launcher didn't render.
import { writeFileSync } from 'node:fs';

const [port = '9222', shotPath = 'smoke/cdp.jpg'] = process.argv.slice(2);
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) { console.log('No debuggable page', JSON.stringify(list)); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method) events.push(msg);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send('Runtime.enable');
await send('Log.enable');
// Reload so we catch every load error from the start.
await send('Page.enable');
await send('Page.reload', { ignoreCache: true });
await new Promise((r) => setTimeout(r, 6000));

const expr = `(() => {
  const sheets = [...document.styleSheets].map(s => { let n = -1; try { n = s.cssRules.length; } catch (e) { n = 'blocked: ' + e.message; } return { href: s.href, rules: n }; });
  const res = performance.getEntriesByType('resource').map(e => ({ name: e.name, status: e.responseStatus, type: e.initiatorType, size: e.transferSize }));
  return JSON.stringify({
    url: location.href, compatMode: document.compatMode,
    kdl: typeof window.KDL, native: window.KDL && window.KDL.NATIVE, version: window.KDL && window.KDL.VERSION,
    capacitor: typeof window.Capacitor,
    tiles: document.querySelectorAll('#toolGrid .tile, #toolGrid > *').length,
    settingsHidden: getComputedStyle(document.getElementById('settingsPanel')).display,
    bodyBg: getComputedStyle(document.body).backgroundColor, bodyColor: getComputedStyle(document.body).color,
    sheets, res,
    head: document.head.outerHTML.slice(0, 1500),
    firstBytes: document.documentElement.outerHTML.slice(0, 300),
  }, null, 1);
})()`;
const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
const report = r.result?.result?.value || JSON.stringify(r);
console.log('===== DOM report =====');
console.log(report);
console.log('===== Console / log events =====');
for (const e of events) {
  if (e.method === 'Runtime.consoleAPICalled') console.log('console.' + e.params.type, e.params.args.map((a) => a.value ?? a.description).join(' '));
  if (e.method === 'Runtime.exceptionThrown') console.log('EXCEPTION', e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text, e.params.exceptionDetails.url || '', e.params.exceptionDetails.lineNumber);
  if (e.method === 'Log.entryAdded') console.log('log.' + e.params.entry.level, e.params.entry.source, e.params.entry.text, e.params.entry.url || '');
}
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 35 });
if (shot.result?.data) {
  writeFileSync(shotPath, Buffer.from(shot.result.data, 'base64'));
  console.log('===== Screenshot (jpeg, base64) =====');
  console.log(shot.result.data);
  console.log('===== End screenshot =====');
}
ws.close();
let ok = false;
try { const j = JSON.parse(report); ok = j.tiles > 0 && j.settingsHidden === 'none'; } catch {}
console.log(ok ? 'CDP CHECK PASSED' : 'CDP CHECK FAILED');
process.exit(ok ? 0 : 1);
