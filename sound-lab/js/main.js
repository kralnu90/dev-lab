// Sound Lab app shell: splash → home ↔ editor, Audio Lab handoff pickup, update banner, service worker.
import { h, toast, closeAllSheets } from '../../tileset-creator/js/ui.js';
import { renderHome } from './home.js';
import { openEditor } from './editor.js';
import { openLoopEditor } from './loopeditor.js';
import { loadSound, saveSound, listSounds, requestPersistence } from './storage.js';
import { fromSampleAsset, HANDOFF_FROM_AUDIO } from './model.js';
import { labelOf } from './generate.js';

const settings = KDL.store('sound-lab');
const root = document.getElementById('app');
let editor = null, names = [];

/** "Pickup 3": the next free number for a category. */
function nameFor(cat, label = labelOf(cat)) {
  let n = 1;
  while (names.includes(`${label} ${n}`)) n++;
  names.push(`${label} ${n}`);
  return `${label} ${n}`;
}

async function goHome() {
  editor = null;
  document.body.classList.remove('in-editor');
  names = (await listSounds()).map(m => m.name);
  await renderHome(root, { open: openSound, settings, nameFor });
}

async function openSound(id, { playFirst = false } = {}) {
  closeAllSheets();
  let s;
  try { s = await loadSound(id); } catch (e) { console.error(e); toast('Could not open that sound: ' + e.message, { type: 'error' }); return goHome(); }
  if (!s) { toast('That sound is gone'); return goHome(); }
  settings.set('lastSoundId', id);
  if (editor) editor.destroy();
  document.body.classList.add('in-editor');
  editor = s.kind === 'loop' ? openLoopEditor(root, s, { onHome: goHome, settings }) : openEditor(root, s, { onHome: goHome, settings, nameFor });
  window.slEditor = editor; // for debugging and the e2e test
  if (playFirst && s.kind !== 'loop' && settings.get('autoplay', true)) { try { editor.play(); } catch (e) { /* audio not allowed yet */ } }
}

/** Pick up a sound Audio Lab left for us ("Send to Sound Lab"). */
async function checkHandoff() {
  let raw = null;
  try { raw = localStorage.getItem(HANDOFF_FROM_AUDIO); } catch (e) { return; }
  if (!raw) return;
  try { localStorage.removeItem(HANDOFF_FROM_AUDIO); } catch (e) { /* ignore */ }
  try {
    const msg = JSON.parse(raw);
    const s = fromSampleAsset(msg.asset);
    await saveSound(s);
    names.push(s.name);
    toast(`"${s.name}" arrived from Audio Lab`, { type: 'ok', ms: 6000, action: { label: 'Open', fn: () => openSound(s.id) } });
    if (!editor) goHome();
  } catch (e) { console.error(e); toast(e instanceof SyntaxError ? 'The sound sent from Audio Lab was damaged.' : e.message, { type: 'error', ms: 6000 }); }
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
  const splash = h('div', { class: 'splash' }, h('div', { class: 'splash-ico' }, '🔊'), h('h1', {}, 'Sound Lab'), h('small', {}, 'Kralnu Games · built with Claude'));
  document.body.append(splash);
  const minSplash = new Promise(r => setTimeout(r, 600));
  try { await goHome(); await checkHandoff(); }
  catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'fatal' }, 'Sound Lab could not start: ' + (e.message || e) + '. Storage may be blocked (private browsing?).')); }
  await minSplash;
  splash.classList.add('fade'); setTimeout(() => splash.remove(), 250);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkHandoff(); });
  window.addEventListener('storage', e => { if (e.key === HANDOFF_FROM_AUDIO && e.newValue) checkHandoff(); });
  KDL.checkForUpdate('../', updateBanner);
  window.addEventListener('online', () => KDL.checkForUpdate('../', updateBanner));
}

boot();
