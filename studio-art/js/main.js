// Studio Art app shell: splash → home ↔ painting editor, update banner, service worker.
import { h, toast, closeAllSheets } from '../../tileset-creator/js/ui.js';
import { renderHome } from './home.js';
import { openEditor } from './editor.js';
import { loadPainting, requestPersistence } from './storage.js';
import { lessonLink, mountCoach, openSchool } from './course.js';
import { openPractice } from './practice.js';
import { openDaily } from './daily.js';

const settings = KDL.store('studio-art');
const root = document.getElementById('app');
let editor = null;

async function goHome() {
  if (editor) { editor.destroy(); editor = null; window.saEditor = null; }
  document.body.classList.remove('in-editor');
  await renderHome(root, { open: openById, settings });
}

window.saOpen = id => openById(id); // for the e2e tests
async function openById(id) {
  closeAllSheets();
  let b;
  try { b = await loadPainting(id); } catch (e) { console.error(e); toast('Could not open that painting: ' + e.message, { type: 'error' }); return goHome(); }
  if (!b) { toast('That painting is gone'); return goHome(); }
  settings.set('lastId', id);
  root._cleanup && root._cleanup(); root._cleanup = null;
  if (editor) editor.destroy();
  document.body.classList.add('in-editor');
  root.replaceChildren(h('p', { class: 'hint center loading' }, 'Opening…'));
  try { editor = await openEditor(root, b, { onHome: goHome, onOpen: openById, settings }); }
  catch (e) { console.error(e); toast('Could not open that painting: ' + (e.message || e), { type: 'error', ms: 7000 }); return goHome(); }
  window.saEditor = editor; // for debugging and the e2e test
  // An Art School lesson or Practice library painting: show its coach card over the canvas.
  const link = lessonLink(settings, id);
  if (link) {
    try { window.saCoach = mountCoach(editor, link, { settings, open: openById, onSchool: async () => { await goHome(); openSchool({ settings, open: openById }); }, onPractice: async () => { await goHome(); openPractice({ settings, open: openById }); } }); }
    catch (e) { console.error(e); toast('Could not show the lesson guide: ' + (e.message || e), { type: 'error' }); }
  } else window.saCoach = null;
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
  KDL.beforeReload.push(() => editor && editor.save());
  KDL.registerSW('../');
  const splash = h('div', { class: 'splash' }, h('div', { class: 'splash-ico' }, '🖌️'), h('h1', {}, 'Studio Art'), h('small', {}, 'Kralnu Games · built with Claude'));
  document.body.append(splash);
  const minSplash = new Promise(r => setTimeout(r, 600));
  try {
    await goHome();
    // Pixel Art's daily card links back here to submit.
    if (new URLSearchParams(location.search).has('daily')) { history.replaceState(null, '', location.pathname); openDaily({ settings, open: openById }); }
  }
  catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'fatal' }, 'Studio Art could not start: ' + (e.message || e) + '. Storage may be blocked (private browsing?).')); }
  await minSplash;
  splash.classList.add('fade'); setTimeout(() => splash.remove(), 250);
  KDL.checkForUpdate('../', updateBanner);
  window.addEventListener('online', () => KDL.checkForUpdate('../', updateBanner));
}

boot();
