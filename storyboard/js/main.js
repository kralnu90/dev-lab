// Storyboard app shell: splash → home ↔ board editor, update banner, service worker.
import { h, toast, closeAllSheets } from '../../tileset-creator/js/ui.js';
import { renderHome } from './home.js';
import { openBoard } from './board.js';
import { loadBoard, requestPersistence } from './storage.js';

const settings = KDL.store('storyboard');
const root = document.getElementById('app');
let editor = null;

async function goHome() {
  if (editor) { editor.destroy(); editor = null; window.sbEditor = null; }
  document.body.classList.remove('in-editor');
  await renderHome(root, { open: openBoardById, settings });
}

async function openBoardById(id) {
  closeAllSheets();
  let b;
  try { b = await loadBoard(id); } catch (e) { console.error(e); toast('Could not open that storyboard: ' + e.message, { type: 'error' }); return goHome(); }
  if (!b) { toast('That storyboard is gone'); return goHome(); }
  settings.set('lastBoardId', id);
  root._cleanup && root._cleanup(); root._cleanup = null;
  if (editor) editor.destroy();
  document.body.classList.add('in-editor');
  editor = openBoard(root, b, { onHome: goHome, settings });
  window.sbEditor = editor; // for debugging and the e2e test
}

function updateBanner(v) {
  if (document.querySelector('.banner')) return;
  const b = h('div', { class: 'banner', role: 'status' }, h('span', {}, `A new version is available (v${v})`),
    h('button', { class: 'btn small', onclick: async () => { if (editor) await editor.save(); KDL.forceUpdate(); } }, 'Update'),
    h('button', { class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => b.remove() }, '✕'));
  document.body.append(b);
}

async function boot() {
  requestPersistence();
  KDL.registerSW('../');
  const splash = h('div', { class: 'splash' }, h('div', { class: 'splash-ico' }, '🎬'), h('h1', {}, 'Storyboard'), h('small', {}, 'Kralnu Games · built with Claude'));
  document.body.append(splash);
  const minSplash = new Promise(r => setTimeout(r, 600));
  try { await goHome(); }
  catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'fatal' }, 'Storyboard could not start: ' + (e.message || e) + '. Storage may be blocked (private browsing?).')); }
  await minSplash;
  splash.classList.add('fade'); setTimeout(() => splash.remove(), 250);
  KDL.checkForUpdate('../', updateBanner);
  window.addEventListener('online', () => KDL.checkForUpdate('../', updateBanner));
}

boot();
