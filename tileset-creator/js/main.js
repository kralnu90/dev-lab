// Tileset Creator app shell: splash → home ↔ editor, update banner, service worker.
import { h, toast, closeAllSheets } from './ui.js';
import { renderHome } from './home.js';
import { openEditor } from './editor.js';
import { loadProject, saveProject, listProjects, requestPersistence } from './storage.js';
import { takeHandoff } from './handoff.js';
import { createProject, MAX_TILE } from './model.js';
import { TileSheet, thumbnail } from './render.js';
import { loadSprite } from './pixelart.js';
import { sheet } from './ui.js';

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

/** A sprite sent from Pixel Art: add its tiles to the open map, or ask which map (or a new one). */
async function pickUpHandoff() {
  const hand = takeHandoff();
  if (!hand) return;
  if (editor) { editor.importPixelArt(hand.id, hand.name); return; }
  const doc = await loadSprite(hand.id);
  if (!doc) { toast('Could not find that sprite in Pixel Art', { type: 'error' }); return; }
  const maps = await listProjects();
  const s = sheet({ title: `🎨 ${hand.name} from Pixel Art` });
  const go = async id => { s.close(); await openProject(id); if (editor) editor.importPixelArt(hand.id, hand.name); };
  const tw = Math.min(MAX_TILE, doc.grid && doc.grid.w ? doc.grid.w : doc.width), th = Math.min(MAX_TILE, doc.grid && doc.grid.h ? doc.grid.h : doc.height);
  s.body.append(
    h('p', {}, 'Make tiles from it in a new map, or add them to one of your maps. You can check how it\'s cut up before anything is added.'),
    h('button', { class: 'btn wide', onclick: async () => {
      const p = createProject({ name: hand.name, tileW: tw, tileH: th, mapW: 20, mapH: 15 });
      const sh = new TileSheet(); sh.rebuild(p);
      await saveProject(p, thumbnail(p, sh));
      go(p.id);
    } }, `＋ New map (${tw} × ${th} tiles)`),
    ...(maps.length ? [h('h3', {}, 'Or add to a map'), ...maps.slice(0, 8).map(m => h('button', { class: 'btn ghost wide handoff-map', onclick: () => go(m.id) }, m.name || 'Untitled map'))] : []));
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
  pickUpHandoff();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pickUpHandoff(); });
  window.addEventListener('storage', e => { if (e.key === 'kdl:handoff:tileset-creator' && e.newValue) pickUpHandoff(); });
}

boot();
