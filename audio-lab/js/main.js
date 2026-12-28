// Audio Lab app shell: boot, view routing, transport bar, autosave, shortcuts, drag & drop.

import { app } from './state.js';
import { svc } from './services.js';
import { engine } from './engine/audio.js';
import { Transport } from './engine/transport.js';
import * as T from './engine/timeline.js';
import { openDB, requestPersist } from './storage/db.js';
import { samples, installStarterPack } from './storage/samples.js';
import { projects, newProject, syncFiles, filesAvailable } from './storage/projects.js';
import { h, $, toast, sheet, anySheetOpen, topSheet, menuSheet } from './ui.js';
import { debounce, fmtBBT, fmtTime } from './util/format.js';
import { createLibraryView, importFlow } from './views/library.js';
import { createArrangeView } from './views/arrange.js';
import { createMixerView } from './views/mixer.js';
import { openExport } from './views/export.js';
import { openProjects } from './views/projects.js';
import { openSettings, openAbout, openHelp, openTempo, createComingView } from './views/panels.js';
import { createKeysView } from './views/keys.js';
import { createRecorderView } from './views/recorder.js';
import { loadPresets } from './instruments/index.js';
import { TEMPLATES, buildTemplate } from './storage/templates.js';
import { createGameView } from './views/game.js';
import { createTutorial } from './views/tutorial.js';
import { createLoadMeter } from './engine/load.js';
import { openLoad } from './views/load.js';
import { openTuner } from './views/tuner.js';
import { openScope } from './views/scope.js';
import { checkHandoff, HANDOFF_IN } from './storage/handoff.js';
import { cleanupFreezes } from './engine/freeze.js';
import { startBlockSync, cleanupBlocks } from './engine/blocks.js';
import { createBlocksView } from './views/blocks.js';

const store = KDL.store('audio-lab');
const DEFAULTS = {
  masterVolume: 0.9, metronomeVolume: 0.7, metronomeSound: 'beep', syncPreview: false, mode: 'beginner',
  view: null, lastProjectId: null, starterInstalled: false, lastLicence: null, exportPrefs: null,
};
svc.settings = Object.assign({}, DEFAULTS, store.get('settings', {}));
svc.saveSettings = () => store.set('settings', svc.settings);

const transport = new Transport(() => app.project, () => svc.settings);
svc.transport = transport;

/* ---------- views ---------- */
startBlockSync(); // before the views, so they always draw blocks that are already matched to the song
const views = {
  library: createLibraryView(),
  blocks: createBlocksView(),
  arrange: createArrangeView(),
  keys: createKeysView(),
  mixer: createMixerView(),
  record: createRecorderView(),
  game: createGameView(),
};
const viewsEl = $('#views');
let current = null;

function showView(id) {
  if (!views[id]) id = 'library';
  if (current === views[id]) return;
  if (current) { current.hide && current.hide(); current.el.remove(); }
  current = views[id];
  viewsEl.append(current.el);
  current.show();
  document.querySelectorAll('#nav [data-view]').forEach(b => { b.classList.toggle('on', b.dataset.view === id); b.setAttribute('aria-current', b.dataset.view === id ? 'page' : 'false'); });
  document.body.classList.toggle('view-keys', id === 'keys');
  document.body.classList.toggle('view-blocks', id === 'blocks');
  svc.settings.view = id; svc.saveSettings();
  updateRotateHint();
}
svc.showView = showView;
svc.refreshView = () => { if (current) current.show(); };
svc.openHelp = openHelp;
svc.openExport = opts => openExport(opts);
svc.openTemplates = () => openTemplates();
svc.importFiles = files => importFlow(files);
svc.openSong = p => openProject(p);
svc.addSampleToArrangement = (sampleId, trackId) => {
  const r = views.arrange.addSample(sampleId, trackId);
  if (!r) return;
  const bar = Math.floor(r.start / T.beatsPerBar(app.project)) + 1;
  if (current !== views.arrange) toast(`Added to ${r.trackName} at bar ${bar}`, { type: 'ok', action: { label: 'Go to Arrange', fn: () => showView('arrange') } });
};

document.querySelectorAll('#nav [data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));

/* ---------- header / transport bar ---------- */
const els = {
  projName: $('#projName'), play: $('#tPlay'), start: $('#tStart'), rec: $('#tRec'), loop: $('#tLoop'), metro: $('#tMetro'),
  bpm: $('#tBpm'), pos: $('#tPos'), time: $('#tTime'), undo: $('#undoBtn'), redo: $('#redoBtn'), save: $('#saveState'),
};
$('#projBtn').onclick = () => openProjectsPanel();
// The header is one row or two (transport underneath on narrow screens): messages in Keys sit just below it.
{ const hdr = document.querySelector('.al-header'); const setH = () => document.documentElement.style.setProperty('--hdr-real', hdr.offsetHeight + 'px');
  if (hdr) { setH(); if (typeof ResizeObserver === 'function') new ResizeObserver(setH).observe(hdr); else addEventListener('resize', setH); } }
$('#exportBtn').onclick = () => openExport();
const tutorial = createTutorial();
svc.startTutorial = () => tutorial.start();
$('#menuBtn').onclick = () => menuSheet('Audio Lab', [
  { icon: '📁', label: 'Projects', hint: 'new, open, import, export', action: () => openProjectsPanel() },
  { icon: '📄', label: 'New song from a template', hint: 'Battle Loop, Town Theme…', action: () => openTemplates() },
  { icon: '📲', label: 'Install Audio Lab as an app', hint: 'home-screen icon, works offline', action: () => installApp() },
  { icon: '⤓', label: 'Export', hint: 'mix, stems, layer set, marker regions, WAV or Opus', action: () => openExport() },
  { icon: '🎓', label: 'Tutorial', hint: 'beat → bassline → record → mix → export', action: () => tutorial.start() },
  { icon: '🎯', label: 'Tuner', action: () => openTuner() },
  { icon: '📊', label: 'Spectrum & waveform', action: () => openScope() },
  { icon: '🧊', label: 'CPU & freeze tracks', action: () => openLoad() },
  { icon: '⚙️', label: 'Settings', action: () => openSettings() },
  { icon: '❓', label: 'Help & shortcuts', action: () => openHelp(current ? current.id : 'arrange') },
  { icon: '⭐', label: 'About & credits', action: () => openAbout() },
  { icon: '☕', label: 'Support Kralnu Games', hint: 'ko-fi.com/kralnu90', action: () => window.open('https://ko-fi.com/kralnu90', '_blank', 'noopener') },
  { icon: '←', label: 'Back to the Dev Lab', action: () => { location.href = '../'; } },
]);
els.play.onclick = () => togglePlay();
els.start.onclick = () => { if (transport.playing) transport.seek(0); else transport.stop(0); };
els.rec.onclick = () => recordNotes();
function recordNotes() {
  if (current === views.record) { views.record.toggle(); return; }
  if (current !== views.keys) showView('keys');
  views.keys.toggleRecord();
}
els.loop.onclick = () => toggleLoop();
els.metro.onclick = () => toggleMetronome();
els.bpm.onclick = () => openTempo();
els.undo.onclick = () => doUndo();
els.redo.onclick = () => doRedo();

async function togglePlay() {
  if (transport.playing) { transport.stop(); return; }
  views.arrange.onPlay && views.arrange.onPlay();
  views.blocks.onPlay();
  await transport.play();
  if (!transport.playing && engine.state !== 'running') showGate();
}
function toggleLoop() {
  app.edit('Loop on/off', p => {
    if (!(p.loop.end > p.loop.start)) { p.loop.start = 0; p.loop.end = T.beatsPerBar(p) * 4; }
    p.loop.on = !p.loop.on;
  }, 'loop');
}
function toggleMetronome() { transport.setMetronome(!transport.metronome); updateHeader(); }
function doUndo() { if (app.history.canUndo()) { const label = app.history.undoStack[app.history.undoStack.length - 1].label; app.undo(); toast('Undid: ' + label, { ms: 1500 }); } }
function doRedo() { if (app.history.canRedo()) { const label = app.history.redoStack[app.history.redoStack.length - 1].label; app.redo(); toast('Redid: ' + label, { ms: 1500 }); } }

function updateHeader() {
  const p = app.project; if (!p) return;
  els.projName.textContent = p.name;
  document.title = `${p.name} · Audio Lab`;
  els.bpm.firstChild.textContent = (Math.round(p.bpm * 10) / 10) + ' ';
  els.loop.classList.toggle('on', !!p.loop.on);
  els.loop.setAttribute('aria-pressed', !!p.loop.on);
  els.metro.classList.toggle('on', transport.metronome);
  els.metro.setAttribute('aria-pressed', transport.metronome);
  els.undo.disabled = !app.history.canUndo();
  els.redo.disabled = !app.history.canRedo();
  els.undo.title = app.history.canUndo() ? 'Undo: ' + app.history.undoStack[app.history.undoStack.length - 1].label : 'Nothing to undo';
  els.redo.title = app.history.canRedo() ? 'Redo: ' + app.history.redoStack[app.history.redoStack.length - 1].label : 'Nothing to redo';
}
transport.on(() => {
  els.rec.classList.toggle('on', !!views.keys.recording || !!views.record.recording);
  els.play.classList.toggle('on', transport.playing);
  els.play.textContent = transport.playing ? '■' : '▶';
  els.play.setAttribute('aria-label', transport.playing ? 'Stop' : 'Play');
  updateHeader();
});

/* ---------- project changes → audio, autosave ---------- */
let dirty = false;
const invalidate = debounce(() => transport.invalidate(), 40);
const autosave = debounce(() => saveNow(), 2000);
async function saveNow() {
  if (!dirty || !app.project) return;
  dirty = false;
  els.save.textContent = '…';
  try {
    await projects.save(app.project);
    svc.settings.lastProjectId = app.project.id; svc.saveSettings();
    els.save.textContent = '✓'; els.save.title = 'Saved on this device';
  } catch (e) {
    dirty = true;
    els.save.textContent = '!'; els.save.title = 'Not saved';
    toast(e.isQuota ? e.message : 'Autosave failed: ' + (e.message || e), { type: 'error', ms: 8000 });
  }
}
app.on('project', d => {
  const kind = d && d.kind;
  engine.syncProject(app.project);
  if (kind === 'load') { transport.stop(0); return updateHeader(); }
  dirty = true; els.save.textContent = '•'; els.save.title = 'Unsaved changes';
  autosave();
  if (kind === 'arrange' || kind === 'undo' || kind === 'loop') invalidate();
  else if (kind === 'blocks') transport.refresh(); // only blocks changed: the rest plays on without a gap
  updateHeader();
});
app.on('history', updateHeader);
document.addEventListener('visibilitychange', () => { if (document.hidden) { autosave.cancel(); saveNow(); } });
window.addEventListener('pagehide', () => { autosave.cancel(); saveNow(); });

async function openProject(p, opts = {}) {
  if (!opts.skipSave) { autosave.cancel(); await saveNow(); }
  transport.stop(0);
  app.setProject(p);
  svc.settings.lastProjectId = p.id; svc.saveSettings();
  if (current) current.show();
}
function openProjectsPanel() { openProjects({ open: openProject, saveNow: async () => { autosave.cancel(); await saveNow(); } }); }

/* ---------- frame loop: position, playhead, meters ---------- */
let lastPosText = '';
function frame(now) {
  if (app.project) {
    const sec = transport.positionSec, beat = T.secToBeat(app.project, sec);
    const txt = fmtBBT(beat, T.beatsPerBar(app.project));
    if (txt !== lastPosText) { els.pos.textContent = txt; lastPosText = txt; }
    els.time.textContent = fmtTime(sec, 1);
    if (current && current.frame) current.frame(now);
    if (now - lastCpu > 500) { lastCpu = now; updateCpu(); }
  }
  requestAnimationFrame(frame);
}
let lastCpu = 0;
const cpuFill = $('#cpuFill'), cpuTxt = $('#cpuTxt'), cpuBtn = $('#cpuBtn');
cpuBtn.onclick = () => openLoad();
function updateCpu() {
  if (!svc.loadMeter && engine.ctx) svc.loadMeter = createLoadMeter(engine, transport);
  if (!svc.loadMeter) return;
  const r = svc.loadMeter.read(app.project);
  const pc = r.measured ? Math.round(Math.max(r.measured.average, r.percent / 100) * 100) : r.percent;
  cpuFill.style.width = pc + '%';
  cpuBtn.classList.toggle('mid', pc >= 60 && pc < 85); cpuBtn.classList.toggle('high', pc >= 85);
  cpuTxt.textContent = `${r.voices} v`;
  cpuBtn.title = `Estimated load ${pc}% · ${r.voices} instrument voices · ${r.clips} clips. Tap for details and track freeze.`;
}

/* ---------- phone speaker check ---------- */
const phoneBtn = $('#phoneBtn');
svc.updatePhoneButtons = () => {
  phoneBtn.classList.toggle('on', engine.phoneSpeaker); phoneBtn.setAttribute('aria-pressed', engine.phoneSpeaker);
  const g = document.getElementById('phoneBtnGame'); if (g) g.classList.toggle('on', engine.phoneSpeaker);
  const st = document.getElementById('phoneState'); if (st) st.textContent = engine.phoneSpeaker ? 'On' : 'Off';
};
phoneBtn.onclick = async () => {
  await engine.init();
  engine.setPhoneSpeaker(!engine.phoneSpeaker);
  svc.updatePhoneButtons();
  toast(engine.phoneSpeaker ? '📱 Phone speaker check on (monitoring only, exports are not affected)' : 'Phone speaker check off', { ms: 2500 });
};

/* ---------- audio unlock ("Tap to start audio") ---------- */
const gate = $('#gate');
function showGate() { gate.classList.remove('hidden'); }
gate.querySelector('button').onclick = async () => { await engine.unlock(); applyVolumes(); if (engine.state === 'running') gate.classList.add('hidden'); };
let unlocked = false;
const firstGesture = async () => {
  if (unlocked) return; unlocked = true;
  try { await engine.unlock(); applyVolumes(); } catch (e) { toast(e.message, { type: 'error' }); }
};
window.addEventListener('pointerdown', firstGesture, { capture: true });
window.addEventListener('keydown', firstGesture, { capture: true });
engine.onState(state => {
  if (state === 'running') gate.classList.add('hidden');
  else if (unlocked && (state === 'suspended' || state === 'interrupted')) showGate();
});
function applyVolumes() {
  engine.setVolumes({ master: svc.settings.masterVolume, metronome: svc.settings.metronomeVolume, preview: KDL.getSettings().previewVolume });
  if (app.project) engine.syncProject(app.project, true);
}

/* ---------- keyboard shortcuts ---------- */
window.addEventListener('keydown', e => {
  const t = e.target || {};
  const tag = t.tagName || '';
  // only text-entry fields swallow shortcuts; sliders, checkboxes and buttons don't
  const typing = t.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' ||
    (tag === 'INPUT' && !/^(range|checkbox|radio|button|color)$/i.test(t.type));
  if (e.key === 'Escape' && anySheetOpen()) { topSheet().close(); return; }
  if (e.key === 'Escape' && current === views.blocks && views.blocks.escape()) return;
  if (typing) return;
  if (e.key === ' ' && tag === 'INPUT') return; // space toggles a focused checkbox
  if (e.key === ' ' && (tag === 'BUTTON' || tag === 'A')) t.blur(); // stop Space also "clicking" the focused button
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
  if (mod && k === 'y') { e.preventDefault(); doRedo(); return; }
  if (anySheetOpen()) return;
  if (current === views.keys && views.keys.onKey(e, true)) { e.preventDefault(); return; }
  if (mod && k === 'd') { e.preventDefault(); if (current === views.arrange) views.arrange.duplicateSelection(); else if (current === views.blocks) views.blocks.repeatSel(); return; }
  if (mod || e.altKey) return;
  switch (k) {
    case ' ': e.preventDefault(); togglePlay(); break;
    case 'home': e.preventDefault(); els.start.click(); break;
    case 'l': toggleLoop(); break;
    case 'm': toggleMetronome(); break;
    case 'delete': case 'backspace': if ((current === views.arrange || current === views.blocks) && current.deleteSelection()) e.preventDefault(); break;
    case 'a': if (current === views.blocks) views.blocks.addAtPlayhead(); break;
    case 's': if (current === views.arrange) views.arrange.splitAtPlayhead(); break;
    case '+': case '=': if (current === views.arrange) views.arrange.zoomBy(1.4); break;
    case '-': case '_': if (current === views.arrange) views.arrange.zoomBy(1 / 1.4); break;
    case 'r': recordNotes(); break;
    case 'q': toast('Quantise works on notes: open Keys and select a clip.'); break;
  }
});

window.addEventListener('keyup', e => {
  if (current === views.keys && !anySheetOpen()) views.keys.onKey(e, false);
});

/* ---------- templates ---------- */
function openTemplates() {
  const s = sheet({
    title: 'New song from a template', wide: true,
    body: [
      h('p', {}, 'Each template sets the tempo, key and instruments, with a starter pattern to build on.'),
      h('div', { class: 'tpl-grid' }, TEMPLATES.map(t => h('button', { class: 'tpl', onclick: async () => {
        s.close();
        const p = buildTemplate(t.id);
        try { await projects.save(p); } catch (e) { toast(e.message, { type: 'error' }); }
        await openProject(p);
        showView(t.id === 'empty' ? 'library' : t.id === 'adaptive' ? 'game' : t.id === 'blocks' ? 'blocks' : 'keys');
        if (t.id !== 'empty' && t.id !== 'blocks') toast(`"${t.name}" ready. Press ▶ to hear it, then play along in Keys.`, { ms: 4000 });
      } }, h('span', { class: 'ico' }, t.icon), h('strong', {}, t.name), h('small', {}, t.desc)))),
    ],
  });
}

/* ---------- install as an app ---------- */
const installBtn = $('#installBtn');
KDL.onInstallChange(can => installBtn.classList.toggle('hidden', !can));
installBtn.onclick = () => installApp();
async function installApp() {
  if (KDL.isStandalone()) { toast('You are already using the installed app.'); return; }
  const r = await KDL.promptInstall();
  if (r === 'unavailable') sheet({ title: 'Install Audio Lab', body: [
    h('p', {}, 'Installing puts an Audio Lab icon on your home screen. It opens full screen, like an app, and works offline.'),
    h('p', {}, KDL.installHelp()),
    h('p', { class: 'small dim' }, 'Tip: install from this page (Audio Lab) to get an Audio Lab icon. Installing from the Dev Lab home page gives you the whole lab instead.'),
  ] });
  else if (r === 'accepted') toast('Installed! Look for the Audio Lab icon on your home screen.', { type: 'ok', ms: 5000 });
}

/* ---------- drag & drop import ---------- */
let dragDepth = 0;
const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; document.body.classList.add('dragging'); } });
window.addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
  const files = [...e.dataTransfer.files];
  if (files.some(f => /\.kdlaudio$/i.test(f.name))) { toast('To open a .kdlaudio project use Projects → Import.'); return; }
  if (current !== views.library) showView('library');
  await importFlow(files);
});

/* ---------- rotate hint ---------- */
const rotate = $('#rotateHint');
let rotateDismissed = false;
rotate.querySelector('button').onclick = () => { rotateDismissed = true; updateRotateHint(); };
function updateRotateHint() {
  const portraitPhone = matchMedia('(orientation: portrait) and (max-width: 600px)').matches;
  const wantsLandscape = current && ['arrange', 'mixer', 'keys'].includes(current.id);
  rotate.classList.toggle('hidden', !(portraitPhone && wantsLandscape && !rotateDismissed));
}
window.addEventListener('resize', updateRotateHint);

/* ---------- boot ---------- */
async function boot() {
  $('#versionTag').textContent = 'v' + KDL.VERSION;
  KDL.registerSW('../');
  try {
    await openDB();
  } catch (e) {
    sheet({ title: 'Storage problem', body: h('p', {}, (e.message || 'Storage unavailable') + ' Audio Lab can still play, but nothing will be saved. Private browsing modes often block storage.') });
  }
  try { await samples.load(); } catch (e) { console.warn(e); }
  await loadPresets();
  // Linux app: projects copied into or changed in ~/Kralnu Dev Lab/Audio Lab come in first.
  if (filesAvailable) { const r = await syncFiles(); if (r.imported) setTimeout(() => toast(`${r.imported} project${r.imported === 1 ? '' : 's'} brought in from your Kralnu Dev Lab folder`, { type: 'ok' }), 600); }

  let p = null;
  try {
    if (svc.settings.lastProjectId) p = await projects.load(svc.settings.lastProjectId);
    if (!p) { const list = await projects.list(); if (list.length) p = await projects.load(list[0].id); }
  } catch (e) { console.warn(e); }
  const firstRun = !p;
  if (!p) { p = newProject('My Song'); try { await projects.save(p); } catch (e) { console.warn(e); } }
  app.setProject(p);
  svc.settings.lastProjectId = p.id; svc.saveSettings();
  showView(svc.settings.view || 'library');
  updateHeader();
  requestAnimationFrame(frame);
  document.body.classList.remove('booting');

  const STARTER = 2; // starter-pack version (v2 added ambience one-shots: bird, drip, thunder, creak)
  if (!svc.settings.starterInstalled || (svc.settings.starterVersion || 1) < STARTER) {
    const upgrade = svc.settings.starterInstalled;
    const t = toast(upgrade ? 'Adding new starter sounds…' : 'Building your starter pack of sounds…', { ms: 120000 });
    try {
      const n = await installStarterPack((i, total) => { t.firstChild.textContent = `Building starter sounds… ${i}/${total}`; }, upgrade ? (svc.settings.starterVersion || 1) : 0);
      svc.settings.starterInstalled = true; svc.settings.starterVersion = STARTER; svc.saveSettings();
      if (n) toast(upgrade ? `Added ${n} new starter sounds (for the ambience builder).` : `Added ${n} starter sounds to your Library (all made by Audio Lab, free to use).`, { type: 'ok', ms: 5000 });
    } catch (e) {
      toast('Could not build the starter pack: ' + (e.message || e), { type: 'error', ms: 8000 });
    } finally { t.remove(); }
  }
  if (firstRun) setTimeout(() => toast('Welcome! Tap a sound to hear it, then + to add it to your song. New here? Try ☰ → Tutorial.', { ms: 6000 }), 800);
  requestPersist();
  pickUpHandoff();
  window.addEventListener('storage', e => { if (e.key === HANDOFF_IN && e.newValue) pickUpHandoff(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pickUpHandoff(); });
  tutorial.render();
  try { const n = await cleanupFreezes(await projects.all()); if (n) console.info(`Removed ${n} unused freeze renders`); } catch (e) { console.warn(e); }
  try { const n = await cleanupBlocks((await projects.all()).concat(app.project)); if (n) console.info(`Removed ${n} unused blocks`); } catch (e) { console.warn(e); }
}

/** Sounds sent from Sound Lab ("Send to Audio Lab") arrive through localStorage. */
async function pickUpHandoff() {
  try {
    const got = await checkHandoff();
    if (got.length) toast(`🔊 ${got.length === 1 ? `"${got[0].name}"` : got.length + ' sounds'} arrived from Sound Lab`, { type: 'ok', ms: 5000, action: { label: 'Show', fn: () => showView('library') } });
  } catch (e) { toast('Could not import from Sound Lab: ' + (e.message || e), { type: 'warn', ms: 6000 }); }
}

boot().catch(e => { console.error(e); toast('Audio Lab failed to start: ' + (e.message || e), { type: 'error', ms: 15000 }); });

// for automated tests / debugging in the console
window.AudioLab = { app, engine, transport, samples, projects, views, svc, tutorial, saveNow: () => { dirty = true; return saveNow(); } };
