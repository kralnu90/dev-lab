// Tileset Creator app shell: splash → home ↔ editor, update banner, service worker.
import { h, toast, closeAllSheets } from './ui.js';
import { renderHome } from './home.js';
import { openEditor } from './editor.js';
import { loadProject, requestPersistence } from './storage.js';

export const VERSION = KDL.VERSION; // the lab's version: one VERSION for the whole lab
const settings = KDL.store('tileset-creator');
const root = document.getElementById('app');
let editor = null;

async function goHome() {
  editor = null;
  document.body.classList.remove('in-editor');
  await renderHome(root, { open: openProject, version: VERSION, settings });
}

async function openProject(id) {
  closeAllSheets();
  let p;
  try { p = await loadProject(id); }
  catch (e) { console.error(e); toast('Could not open that map: ' + (e.message || e), { type: 'error' }); return goHome(); }
  if (!p) { toast('That map is gone'); return goHome(); }
  settings.set('lastProjectId', id);
  if (editor) editor.destroy();
  document.body.classList.add('in-editor');
  editor = openEditor(root, p, { onHome: goHome, version: VERSION, settings });
  window.tsEditor = editor; // handy for debugging and the e2e test
}

function updateBanner(v) {
  if (document.querySelector('.banner')) return;
  const b = h('div', { class: 'banner', role: 'status' }, h('span', {}, `A new version is available (v${v})`),
    h('button', { class: 'btn small', onclick: async () => { if (editor) await editor.save(true); KDL.forceUpdate(); } }, 'Update'),
    h('button', { class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => b.remove() }, '✕'));
  document.body.append(b);
}

async function boot() {
  requestPersistence();
  KDL.registerSW('../');
  const splash = h('div', { class: 'splash' }, h('div', { class: 'splash-ico' }, '🧱'), h('h1', {}, 'Tileset Creator'), h('small', {}, 'Kralnu Games · built with Claude'));
  document.body.append(splash);
  const minSplash = new Promise(r => setTimeout(r, 600));
  try { await goHome(); } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'fatal' }, 'Tileset Creator could not start: ' + (e.message || e) + '. Storage may be blocked (private browsing?).')); }
  await minSplash;
  splash.classList.add('fade'); setTimeout(() => splash.remove(), 250);
  KDL.checkForUpdate('../', updateBanner);
  window.addEventListener('online', () => KDL.checkForUpdate('../', updateBanner));
}

boot();
