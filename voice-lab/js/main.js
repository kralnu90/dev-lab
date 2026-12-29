// Voice Lab: start-up, addresses (#/p/<project>/<screen>/<line>), keyboard, update banner, service worker.
import { h, toast, closeAllSheets, anySheetOpen } from '../../tileset-creator/js/ui.js';
import { app, settings, go, place, flush, openProject, loadCustoms } from './app.js';
import { requestPersistence, flushFiles } from './storage.js';
import { homeView } from './views/home.js';
import { scriptView } from './views/script.js';
import { castView } from './views/cast.js';
import { recordView } from './views/record.js';
import { voiceView } from './views/voice.js';
import { exportView } from './views/export.js';
import { testView } from './views/test.js';

const root = document.getElementById('app');
let view = null, queue = Promise.resolve(), scrolls = new Map(), shown = '';

const show = () => { queue = queue.then(route, route); return queue; }; // one at a time, so a recording is saved before its screen goes
async function route() {
  const path = location.hash.replace(/^#\/?/, ''), [kind, id, tab, arg] = path.split('/'), old = root.querySelector('.vl-main, .home');
  if (old) scrolls.set(shown, old.scrollTop);
  if (view && view.destroy) { try { await view.destroy(); } catch (e) { console.error(e); } } view = null;
  const same = shown === path; shown = path; if (!same) closeAllSheets();
  if (kind === 'p' && id) {
    const p = await openProject(id);
    if (!p) { toast('That project is not on this device'); settings.set('last', ''); return go('', { replace: true }); }
    document.body.classList.add('in-editor'); settings.set('lastProject', id); settings.set('last', path);
    const t = ['script', 'cast', 'record', 'voice', 'export'].includes(tab) ? tab : tab === 'voice-of' ? tab : 'script';
    if (t !== 'voice-of') place({ tab: t });
    if (t === 'cast') view = castView(root); else if (t === 'record') view = recordView(root, arg); else if (t === 'voice') view = voiceView(root, { lineId: arg });
    else if (t === 'voice-of' && p.characters.some(c => c.id === arg)) view = voiceView(root, { charId: arg }); else if (t === 'voice-of') return go(`p/${id}/cast`, { replace: true }); else if (t === 'export') view = exportView(root); else view = scriptView(root);
  } else if (kind === 'test') { document.body.classList.add('in-editor'); settings.set('last', 'test'); view = await testView(root); }
  else { document.body.classList.remove('in-editor'); settings.set('last', ''); view = await homeView(root); }
  document.title = (app.project ? app.project.name + ' · ' : '') + 'Voice Lab · Kralnu Dev Lab';
  const now = root.querySelector('.vl-main, .home'); if (now) now.scrollTop = same || /script|cast/.test(tab || '') || !kind ? scrolls.get(path) || 0 : 0;
}
window.addEventListener('hashchange', show);
window.addEventListener('vl:refresh', show);

const typing = e => { const t = e.target; return t && (t.isContentEditable || /^(TEXTAREA|SELECT)$/.test(t.tagName) || (t.tagName === 'INPUT' && !/^(range|checkbox)$/.test(t.type))); };
for (const type of ['keydown', 'keyup']) document.addEventListener(type, e => {
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || !view || !view.key) return;
  if (e.key === 'Escape' || (anySheetOpen() && !(type === 'keyup' && /^a$/i.test(e.key)))) return;
  const t = e.target; if (t && t.tagName === 'INPUT' && /^Arrow/.test(e.key)) return; // sliders keep their arrows
  if (t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return; // a focused button is pressed as usual
  if (type === 'keyup' && !/^a$/i.test(e.key)) return; if (type === 'keydown' && e.repeat) { if (e.key === ' ' || /^[ar]$/i.test(e.key)) e.preventDefault(); return; }
  if (view.key(e, type === 'keyup')) e.preventDefault();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && anySheetOpen()) { const all = document.querySelectorAll('.ts-overlay'); all[all.length - 1].querySelector('.sheet-head .icon-btn').click(); } });
// A file dropped beside the target must not make the browser leave the page.
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });

function updateBanner(v) {
  if (document.querySelector('.banner')) return;
  const b = h('div', { class: 'banner', role: 'status' }, h('span', {}, `A new version is available (v${v})`),
    h('button', { class: 'btn small', onclick: async () => { await flush(); KDL.forceUpdate(); } }, 'Update'),
    h('button', { class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => b.remove() }, '✕'));
  document.body.append(b);
}
async function boot() {
  requestPersistence(); KDL.registerSW('../');
  KDL.beforeReload.push(async () => { await flush(); await flushFiles(); });
  const splash = h('div', { class: 'splash' }, h('div', { class: 'splash-ico' }, '🎙️'), h('h1', {}, 'Voice Lab'), h('small', {}, 'Kralnu Games · built with Claude')); document.body.append(splash);
  const min = new Promise(r => setTimeout(r, 600));
  try {
    await loadCustoms(); const last = settings.get('last', '');
    if (!location.hash && last) history.replaceState(null, '', '#/' + last); // back to where you left off
    await show();
  } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'fatal' }, 'Voice Lab could not start: ' + (e.message || e) + '. Storage may be blocked (private browsing?).')); }
  await min; splash.classList.add('fade'); setTimeout(() => splash.remove(), 250);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { flush(); flushFiles(); } });
  window.addEventListener('pagehide', () => { flush(); });
  KDL.checkForUpdate('../', updateBanner); window.addEventListener('online', () => KDL.checkForUpdate('../', updateBanner));
}
boot();
