// Home: Continue (big), New sound, Import, Settings, More, Install; then the library.
import { h, toast, menuSheet, promptSheet, confirmSheet, tileBtn, pickFiles, downloadBlob } from '../../tileset-creator/js/ui.js';
import { listSounds, loadSound, saveSound, deleteSound, loadAll, syncFiles, filesAvailable } from './storage.js';
import { newSynth, newSample, newLoop, fromSfxAsset, renderSound, soundToWav, cloneSound, uid } from './model.js';
import { TEMPLATES, fromTemplate } from './loop.js';
import { sheet } from '../../tileset-creator/js/ui.js';
import { labelOf } from './generate.js';
import { generate, CATEGORIES } from './generate.js';
import { decodeFile, play, stop } from './audio.js';
import { openSettings, openMore } from './menus.js';
import { zipLibrary, sendToAudioLab, wavName } from './export.js';
import { openRecorder } from './record.js';
import { segmented } from '../../tileset-creator/js/ui.js';

export async function renderHome(root, { open, settings, nameFor }) {
  // Linux app: bring in sounds from the Kralnu Dev Lab folder first (only waits on the first visit).
  if (filesAvailable) { const r = await syncFiles(); if (r.imported && !r.told) { r.told = true; setTimeout(() => toast(`${r.imported} sound${r.imported === 1 ? '' : 's'} brought in from your Kralnu Dev Lab folder`), 300); } }
  const sounds = await listSounds();
  const lastId = settings.get('lastSoundId', null);
  const last = sounds.find(m => m.id === lastId) || sounds[0];
  const refresh = () => renderHome(root, { open, settings, nameFor });

  /** New: a sound effect, or a loop (from a starter pattern or empty). */
  const chooseNew = () => {
    const sh = sheet({ title: 'New' });
    const tpl = (icon, label, sub, fn) => h('button', { class: 'tile', onclick: () => { sh.close(); fn(); } }, h('span', { class: 'ico' }, icon), h('span', { class: 'lbl' }, label), sub ? h('span', { class: 'sub' }, sub) : null);
    const newLoopFrom = async (id, label) => {
      const doc = id ? fromTemplate(id, (Date.now() ^ (Math.random() * 1e9)) >>> 0, labelOf) : { bpm: 120, steps: 16, swing: 0, rows: [] };
      const s = newLoop(doc, { name: nameFor('loop', label) });
      await saveSound(s); open(s.id);
    };
    sh.body.append(
      h('div', { class: 'grid two' },
        tpl('🔊', 'Sound effect', 'One tap: pickup, jump, laser …', () => newSound(CATEGORIES[Math.floor(Math.random() * 8)].id)),
        tpl('🥁', 'Empty loop', 'Build a beat from scratch', () => newLoopFrom(null, 'Loop'))),
      h('h3', {}, 'Start a loop from a pattern'),
      h('div', { class: 'grid' }, ...TEMPLATES.map(t => tpl(t.icon, t.label, `${t.bpm} BPM`, () => newLoopFrom(t.id, t.label)))),
      h('p', { class: 'hint' }, 'Starter patterns get freshly made drum sounds each time; change anything you like.'));
  };
  const newSound = async (cat = 'coin') => {
    const s = newSynth(generate(cat, (Date.now() ^ (Math.random() * 1e9)) >>> 0), { name: nameFor(cat), category: cat });
    s.autoName = true;
    await saveSound(s); open(s.id, { playFirst: true });
  };
  const primary = last
    ? h('button', { class: 'primary-btn', onclick: () => open(last.id) }, miniWave(last.peaks, 'pico'), h('span', {}, h('b', {}, 'Continue'), h('small', {}, last.name)))
    : h('button', { class: 'primary-btn', onclick: () => newSound('coin') }, h('span', { class: 'pico' }, '🔊'), h('span', {}, h('b', {}, 'New sound'), h('small', {}, 'One tap makes a pickup, jump, laser …')));

  const installBtn = tileBtn('📲', 'Install', () => { KDL.promptInstall().then(r => { if (r === 'unavailable') toast(KDL.installHelp(), { ms: 7000 }); }); }, { class: 'tile hidden' });
  const unsub = KDL.onInstallChange(can => installBtn.classList.toggle('hidden', !can));

  // Filter: all / favourites / synths / samples, plus a search box once the library grows.
  let filter = settings.get('filter', 'all'), q = '';
  const list = h('div', { class: 'sound-list' });
  const fill = () => {
    const shown = sounds.filter(m => (filter === 'all' || (filter === 'fav' && m.favourite) || m.kind === filter) && (!q || m.name.toLowerCase().includes(q)));
    list.replaceChildren(...shown.map(m => soundCard(m, open, refresh)));
    if (!shown.length && sounds.length) list.append(h('p', { class: 'hint' }, filter === 'fav' ? 'No favourites yet: tap ☆ on a sound.' : 'Nothing matches.'));
  };
  const filters = sounds.length ? h('div', { class: 'filter-row' },
    segmented([{ value: 'all', label: 'All' }, { value: 'fav', label: '★ Favourites' }, { value: 'synth', label: '🎛️ Synths' }, { value: 'sample', label: '🎙️ Samples' }, { value: 'loop', label: '🥁 Loops' }], filter, v => { filter = v; settings.set('filter', v); fill(); }, 'Show'),
    sounds.length > 6 ? h('input', { class: 'field search', type: 'search', placeholder: 'Search', 'aria-label': 'Search sounds', oninput: e => { q = e.target.value.trim().toLowerCase(); fill(); } }) : null) : null;
  fill();

  root.replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-head' },
      h('a', { class: 'icon-btn', href: '../', 'aria-label': 'Back to the Dev Lab', title: 'Back to the Dev Lab' }, '←'),
      h('div', {}, h('h1', {}, '🔊 Sound Lab'), h('small', {}, 'Sound effects for your games · Kralnu Dev Lab'))),
    primary,
    h('div', { class: 'grid home-tiles' },
      tileBtn('＋', 'New', chooseNew),
      tileBtn('🎙️', 'Record', () => openRecorder({ settings, onKeep: async s => { await saveSound(s); toast('Recording kept: trim and tweak it here', { type: 'ok' }); open(s.id); } })),
      tileBtn('📂', 'Import', () => importFiles(open, refresh)),
      tileBtn('⚙️', 'Settings', () => openSettings(settings)),
      tileBtn('☰', 'More', () => openMore()),
      installBtn),
    sounds.length
      ? h('div', { class: 'section-head' }, h('h2', { class: 'section-title' }, `Your sounds (${sounds.length})`),
        h('button', { class: 'btn ghost small', onclick: async ev => {
          ev.target.disabled = true;
          try { downloadBlob(await zipLibrary(await loadAll(), settings), 'sound-lab-sounds.zip'); toast('All sounds saved as one zip', { type: 'ok' }); }
          catch (e) { toast('Export failed: ' + e.message, { type: 'error' }); }
          finally { ev.target.disabled = false; }
        } }, '📦 Export all'))
      : h('p', { class: 'hint center' }, 'Your sounds will appear here. Everything is saved on this device.'),
    filters,
    list));
  root._unsub && root._unsub();
  root._unsub = unsub;
}

function miniWave(peaks, cls = 'mini-wave') {
  const c = h('canvas', { class: cls, width: 96, height: 40 });
  const g = c.getContext('2d');
  g.fillStyle = '#2fd3a0';
  const n = (peaks || []).length / 2;
  for (let i = 0; i < n; i++) { const lo = peaks[i * 2], hi = peaks[i * 2 + 1]; g.fillRect(i * 2, 20 - hi * 18, 1.5, Math.max(1, (hi - lo) * 18)); }
  return c;
}

function soundCard(m, open, refresh) {
  const playBtn = h('button', { class: 'icon-btn card-play', 'aria-label': `Play ${m.name}`, onclick: async () => {
    const s = await loadSound(m.id); if (!s) return;
    playBtn.textContent = '■';
    play(renderSound(s), { onEnd: () => { playBtn.textContent = '▶'; } });
    setTimeout(() => { playBtn.textContent = '▶'; }, Math.max(300, m.duration * 1000 + 100));
  } }, '▶');
  const star = h('button', { class: 'icon-btn star' + (m.favourite ? ' on' : ''), 'aria-label': m.favourite ? `Unfavourite ${m.name}` : `Favourite ${m.name}`, 'aria-pressed': String(!!m.favourite), onclick: async () => {
    const s = await loadSound(m.id); if (!s) return;
    s.favourite = !s.favourite; m.favourite = s.favourite; await saveSound(s); // not "modified": favouriting doesn't reorder the list
    star.classList.toggle('on', s.favourite); star.textContent = s.favourite ? '★' : '☆'; star.setAttribute('aria-pressed', String(s.favourite));
  } }, m.favourite ? '★' : '☆');
  return h('div', { class: 'sound-card' },
    playBtn,
    h('button', { class: 'sc-open', onclick: () => open(m.id), 'aria-label': `Open ${m.name}` },
      miniWave(m.peaks),
      h('span', { class: 'sc-text' }, h('b', {}, m.name), h('small', {}, `${m.kind === 'sample' ? '🎙️ sample' : m.kind === 'loop' ? '🥁 loop' : '🎛️ synth'} · ${m.duration.toFixed(2)} s`))),
    star,
    h('button', { class: 'icon-btn sc-more', 'aria-label': `Options for ${m.name}`, onclick: () => menuSheet(m.name, [
      { icon: '📂', label: 'Open', action: () => open(m.id) },
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename sound', value: m.name }); if (!n) return; const s = await loadSound(m.id); s.name = n; s.autoName = false; s.modified = Date.now(); await saveSound(s); refresh(); } },
      { icon: '⧉', label: 'Duplicate', action: async () => { const s = await loadSound(m.id); const c = cloneSound(s); c.id = uid(); c.name = (s.name + ' copy').slice(0, 60); c.autoName = false; c.created = c.modified = Date.now(); await saveSound(c); refresh(); } },
      { icon: '⬇', label: 'Download WAV', action: async () => { const s = await loadSound(m.id); downloadBlob(new Blob([soundToWav(s)], { type: 'audio/wav' }), wavName(s, 44100)); } },
      { icon: '🎚️', label: 'Send to Audio Lab', action: async () => { try { sendToAudioLab(await loadSound(m.id)); toast('Sent: open Audio Lab and it will be in the Library', { type: 'ok', ms: 4000 }); } catch (e) { toast(e.message, { type: 'warn', ms: 6000 }); } } },
      { icon: '🗑️', label: 'Delete', danger: true, action: async () => { if (!(await confirmSheet({ title: `Delete "${m.name}"?`, message: 'It is removed from this device. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return; stop(); await deleteSound(m.id); refresh(); } },
    ]) }, '⋯'));
}

/** Import audio files (become samples) and Sound Lab / Audio Lab .json sound files. */
async function importFiles(open, refresh) {
  const files = await pickFiles({ accept: 'audio/*,.wav,.mp3,.ogg,.m4a,.json,application/json', multiple: true });
  if (!files.length) return;
  let last = null, n = 0;
  for (const f of files) {
    try {
      let s;
      if (/\.json$/i.test(f.name) || f.type === 'application/json') s = fromSfxAsset(JSON.parse(await f.text()));
      else { const a = await decodeFile(f); s = newSample(a.channels, a.sampleRate, { name: f.name.replace(/\.[^.]+$/, ''), source: 'import' }); }
      await saveSound(s); last = s; n++;
    } catch (e) { toast(e instanceof SyntaxError ? `${f.name} is not a valid sound file` : e.message, { type: 'error', ms: 5000 }); }
  }
  if (n === 1) open(last.id);
  else if (n > 1) { toast(`Imported ${n} sounds`, { type: 'ok' }); refresh(); }
}
