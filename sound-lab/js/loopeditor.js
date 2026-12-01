// The loop editor: a step grid of sounds with tempo, swing, length and effects. Plays in a seamless
// loop; edits carry on from the same spot. Every change is undoable and saved automatically.
import { h, sheet, toast, menuSheet, promptSheet, segmented, toggle, row, numberField, closeAllSheets, anySheetOpen, topSheet } from '../../tileset-creator/js/ui.js';
import { History } from '../../tileset-creator/js/history.js';
import { CATEGORIES, DRUMS, generate, mutate } from './generate.js';
import { MAX_ROWS, STEP_OPTIONS, BPM_MIN, BPM_MAX, newRow, setSteps, cycleStep, stepTimes, loopSec, emptyPattern } from './loop.js';
import { renderSound, cloneSound, renderLayer } from './model.js';
import { FX_PARAMS } from './fx.js';
import { fromSlider, toSlider, formatValue } from './params.js';
import { play, stop, progress, isPlaying } from './audio.js';
import { saveSound, listSounds, loadSound } from './storage.js';
import { openExport } from './export.js';
import { openHowTo, openSettings } from './menus.js';

const seed = () => (Date.now() ^ (Math.random() * 1e9)) >>> 0;

export function openLoopEditor(root, s, { onHome, settings }) {
  const history = new History(200);
  let audio = null, saveTimer = 0, saving = null, destroyed = false, raf = 0, renderTimer = 0;
  const L = () => s.loop;

  /* ---------- DOM ---------- */
  const nameBtn = h('button', { class: 'proj-btn', title: 'Rename', onclick: rename }, h('span', { class: 'pname' }, s.name), h('span', { class: 'save-state', title: 'Saved' }, '✓'));
  const undoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', disabled: true, onclick: () => undo() }, '↶');
  const redoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', disabled: true, onclick: () => redo() }, '↷');
  const top = h('header', { class: 'ts-top' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', title: 'Back to your sounds', onclick: () => close() }, '←'),
    nameBtn,
    h('div', { class: 'top-right' }, undoBtn, redoBtn,
      h('button', { class: 'icon-btn export-btn', title: 'Export', onclick: () => { stopNow(); openExport(s, settings); } }, '⤓', h('span', { class: 'lbl' }, ' Export')),
      h('button', { class: 'icon-btn', 'aria-label': 'Menu', title: 'Menu', onclick: menu }, '☰')));
  const playBtn = h('button', { class: 'play-btn', 'aria-label': 'Play loop', title: 'Play / stop (Space)', onclick: () => (isPlaying() ? stopNow() : playNow()) }, '▶');
  const lenLbl = h('span', { class: 'dur' });
  const transport = h('div', { class: 'card transport' });
  const gridWrap = h('div', { class: 'card grid-card' });
  const fxWrap = h('div', {});
  const body = h('div', { class: 'loop-body' }, transport, gridWrap, fxWrap);
  root.replaceChildren(h('div', { class: 'editor sl-editor loop-editor' }, top, body));

  /* ---------- render + play ---------- */
  function rerender() {
    audio = renderSound(s);
    const sec = loopSec(L());
    lenLbl.textContent = `${sec.toFixed(2)} s · ${L().steps / 16 >= 1 ? `${L().steps / 16} bar${L().steps > 16 ? 's' : ''}` : 'half a bar'} · loops seamlessly`;
  }
  /** After an edit: render again and, if playing, carry on from the same moment. */
  function refreshAudio() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      const pos = isPlaying() ? progress() : null;
      rerender();
      if (pos != null) playNow(pos * audio.channels[0].length / audio.sampleRate);
    }, 40);
  }
  function playNow(offset = 0) {
    if (!audio) rerender();
    play(audio, { loop: true, offset });
    playBtn.textContent = '■'; playBtn.setAttribute('aria-label', 'Stop loop');
    cancelAnimationFrame(raf);
    const times = () => stepTimes(L());
    let last = -1;
    const tick = () => {
      const p = progress();
      if (p == null) return;
      const t = p * loopSec(L()), ts = times();
      let k = ts.length - 1; while (k > 0 && ts[k] > t) k--;
      if (k !== last) { gridWrap.querySelectorAll('.step.now').forEach(e => e.classList.remove('now')); gridWrap.querySelectorAll(`.step[data-step="${k}"]`).forEach(e => e.classList.add('now')); last = k; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function stopNow() { stop(); cancelAnimationFrame(raf); playBtn.textContent = '▶'; playBtn.setAttribute('aria-label', 'Play loop'); gridWrap.querySelectorAll('.step.now').forEach(e => e.classList.remove('now')); }

  /* ---------- undo ---------- */
  const snapshot = () => { const c = cloneSound(s); return { loop: c.loop, fx: c.fx }; };
  const apply = snap => { const c = cloneSound({ ...s, loop: snap.loop, fx: snap.fx }); s.loop = c.loop; s.fx = c.fx; };
  const same = (a, b) => { const k = (key, v) => (v instanceof Float32Array ? v.length : v); return JSON.stringify(a, k) === JSON.stringify(b, k); };
  function commit(label, before, { rebuild = true } = {}) {
    const after = snapshot();
    if (same(after, before)) return;
    history.push({ label, undo: () => { apply(before); build(); refreshAudio(); changed(); }, redo: () => { apply(after); build(); refreshAudio(); changed(); } });
    if (rebuild) build();
    refreshAudio(); changed();
  }

  /* ---------- transport ---------- */
  function buildTransport() {
    const bpm = numberField(L().bpm, { min: BPM_MIN, max: BPM_MAX, aria: 'Tempo (BPM)' }, v => { const b = snapshot(); L().bpm = v; commit('Tempo', b); });
    const nudge = d => { const b = snapshot(); L().bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, L().bpm + d)); commit('Tempo', b); };
    const swingD = { min: 0, max: 0.6, scale: 'lin', digits: 2 };
    const swing = h('input', { type: 'range', min: 0, max: 1000, step: 1, class: 'slider', 'aria-label': 'Swing', value: Math.round(toSlider(swingD, L().swing) * 1000) });
    const swingVal = h('span', { class: 'val' }, L().swing ? `${Math.round(L().swing / 0.6 * 100)}%` : 'Off');
    let before = null;
    swing.addEventListener('input', () => { if (!before) before = snapshot(); L().swing = fromSlider(swingD, swing.value / 1000); swingVal.textContent = L().swing ? `${Math.round(L().swing / 0.6 * 100)}%` : 'Off'; refreshAudio(); });
    swing.addEventListener('change', () => { const b = before || snapshot(); before = null; commit('Swing', b, { rebuild: false }); });
    transport.replaceChildren(
      h('div', { class: 'play-row' }, playBtn, h('div', { class: 'play-info' }, lenLbl,
        h('div', { class: 'bpm' }, h('button', { class: 'icon-btn small-btn', 'aria-label': 'Slower', onclick: () => nudge(-5) }, '−'), bpm, h('button', { class: 'icon-btn small-btn', 'aria-label': 'Faster', onclick: () => nudge(5) }, '+'), h('span', { class: 'hint' }, 'BPM')))),
      row('Steps', segmented(STEP_OPTIONS.map(n => ({ value: n, label: `${n}` })), L().steps, v => { const b = snapshot(); setSteps(L(), v); commit('Steps', b); }, 'Steps'), '16 steps = one bar'),
      h('div', { class: 'srow' }, h('label', { class: 'slabel' }, 'Swing', h('small', {}, 'Lazy, bouncy timing')), h('div', { class: 'sctl' }, swing, swingVal)));
  }

  /* ---------- grid ---------- */
  function buildGrid() {
    const rows = L().rows;
    const grid = h('div', { class: 'step-grid', role: 'grid', 'aria-label': 'Pattern', style: { '--steps': L().steps } });
    rows.forEach((r, ri) => {
      const head = h('button', { class: 'row-head' + (r.muted ? ' muted' : ''), title: 'Sound, pitch, volume …', onclick: () => openRow(ri) },
        h('span', { class: 'rh-name' }, (r.src.kind === 'sample' ? '🎙️ ' : '') + r.name), r.muted ? h('small', {}, 'muted') : (r.pitch ? h('small', {}, `${r.pitch > 0 ? '+' : ''}${r.pitch} st`) : null));
      const cells = r.pattern.map((v, si) => h('button', {
        class: 'step' + (v === 1 ? ' on' : v === 2 ? ' acc' : '') + (si % 4 === 0 ? ' beat' : ''),
        dataset: { step: si }, role: 'gridcell', 'aria-label': `${r.name} step ${si + 1}: ${v === 2 ? 'accent' : v ? 'on' : 'off'}`, 'aria-pressed': String(!!v),
        onclick: e => {
          const b = snapshot(); r.pattern[si] = cycleStep(r.pattern[si]); // the live value (the cell isn't redrawn)
          commit(r.pattern[si] ? 'Step' : 'Clear step', b, { rebuild: false });
          const nv = r.pattern[si], el = e.currentTarget;
          el.classList.toggle('on', nv === 1); el.classList.toggle('acc', nv === 2); el.setAttribute('aria-pressed', String(!!nv));
          el.setAttribute('aria-label', `${r.name} step ${si + 1}: ${nv === 2 ? 'accent' : nv ? 'on' : 'off'}`);
          if (nv && !isPlaying()) play(renderLayer({ src: r.src })); // hear the row when you add a hit
        },
      }));
      grid.append(h('div', { class: 'grid-row' }, head, h('div', { class: 'cells' }, ...cells)));
    });
    gridWrap.replaceChildren(
      rows.length ? h('div', { class: 'grid-scroll' }, grid) : h('p', { class: 'hint' }, 'No rows yet. Add a kick, a snare and a hi-hat to start a beat.'),
      h('div', { class: 'btn-row tight' },
        h('span', { class: 'hint grow' }, 'Tap a step: on → accent (louder) → off.'),
        h('button', { class: 'btn ghost small', disabled: rows.length >= MAX_ROWS, onclick: addRow }, rows.length >= MAX_ROWS ? `${MAX_ROWS} rows max` : '＋ Add row')));
  }

  /* ---------- rows ---------- */
  async function chooseSound(title, onPick) {
    const sh = sheet({ title });
    const grid = list => h('div', { class: 'gen-grid' }, ...list.map(c => h('button', { class: 'gen', onclick: () => { sh.close(); onPick({ kind: 'synth', params: generate(c.id, seed()), category: c.id }, c.label); } }, h('span', { class: 'gi' }, c.icon), h('span', { class: 'gl' }, c.label))));
    sh.body.append(h('h3', {}, 'Drums and bass'), grid(DRUMS), h('h3', {}, 'Sound effects'), grid(CATEGORIES.filter(c => c.id !== 'random')));
    const mine = (await listSounds()).filter(m => m.kind !== 'loop' && m.id !== s.id);
    if (mine.length) sh.body.append(h('h3', {}, 'From your sounds'), h('div', { class: 'pick-list' }, ...mine.map(m => h('button', { class: 'pick-item', onclick: async () => {
      const o = await loadSound(m.id); if (!o) return;
      sh.close();
      onPick(o.kind === 'synth' ? { kind: 'synth', params: { ...o.params }, category: o.category } : { kind: 'sample', sample: { ...o.sample, edits: { ...o.sample.edits } } }, o.name);
    } }, `${m.kind === 'sample' ? '🎙️' : '🎛️'} ${m.name}`, h('small', {}, ` ${m.duration.toFixed(2)} s`)))),
    h('p', { class: 'hint' }, 'A copy of the sound is used (without its own layers and effects).'));
  }
  function addRow() {
    chooseSound('Add a row', (src, name) => { const b = snapshot(); L().rows.push(newRow(src, { name, steps: L().steps })); commit('Add row', b); play(renderLayer({ src })); });
  }
  function openRow(ri) {
    const r = L().rows[ri];
    const sh = sheet({ title: r.name });
    const slider = (label, min, max, digits, get, set, fmt) => {
      const d = { min, max, scale: 'lin', digits };
      const inp = h('input', { type: 'range', min: 0, max: 1000, step: 1, class: 'slider', 'aria-label': label, value: Math.round(toSlider(d, get()) * 1000) });
      const out = h('span', { class: 'val' }, fmt(get()));
      let before = null;
      inp.addEventListener('input', () => { if (!before) before = snapshot(); set(fromSlider(d, inp.value / 1000)); out.textContent = fmt(get()); refreshAudio(); });
      inp.addEventListener('change', () => { const b = before || snapshot(); before = null; commit(label, b); });
      return h('div', { class: 'srow' }, h('label', { class: 'slabel' }, label), h('div', { class: 'sctl' }, inp, out));
    };
    const syn = r.src.kind === 'synth';
    sh.body.append(
      h('div', { class: 'btn-row tight left' },
        h('button', { class: 'btn ghost small', onclick: () => play(renderLayer({ src: r.src })) }, '▶ Hear it'),
        syn ? h('button', { class: 'btn ghost small', onclick: () => { const b = snapshot(); r.src = { ...r.src, params: generate(r.src.category || 'random', seed()) }; commit('New sound', b); play(renderLayer({ src: r.src })); } }, '🎲 New sound') : null,
        syn ? h('button', { class: 'btn ghost small', onclick: () => { const b = snapshot(); r.src = { ...r.src, params: mutate(r.src.params, 0.08, seed()) }; commit('Mutate', b); play(renderLayer({ src: r.src })); } }, '🧬 Mutate') : null,
        h('button', { class: 'btn ghost small', onclick: () => { sh.close(); chooseSound('Change the sound', (src, name) => { const b = snapshot(); r.src = src; r.name = name; commit('Change sound', b); }); } }, '🔄 Change…')),
      slider('Pitch', -24, 24, 0, () => r.pitch, v => { r.pitch = v; }, v => `${v > 0 ? '+' : ''}${v} st`),
      slider('Volume', -24, 6, 1, () => r.gainDb, v => { r.gainDb = v; }, v => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`),
      row('Play this row', toggle(!r.muted, on => { const b = snapshot(); r.muted = !on; commit(on ? 'Unmute row' : 'Mute row', b); }), 'Off = muted, the pattern is kept'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost small', onclick: async () => { const n = await promptSheet({ title: 'Rename row', value: r.name, maxlength: 40 }); if (n) { const b = snapshot(); r.name = n; commit('Rename row', b); sh.setTitle(n); } } }, '✏️ Rename'),
        h('button', { class: 'btn ghost small', onclick: () => { const b = snapshot(); r.pattern = emptyPattern(L().steps); commit('Clear row', b); } }, '🧹 Clear steps'),
        h('button', { class: 'btn danger small', onclick: () => { const b = snapshot(); L().rows.splice(ri, 1); sh.close(); commit('Remove row', b); } }, '🗑 Remove row')));
  }

  /* ---------- effects ---------- */
  function buildFx() {
    const on = Object.values(s.fx).filter(f => f.on).length;
    const det = h('details', { class: 'card group fx', open: settings.get('open-loopfx', on > 0) }, h('summary', {}, `✨ Effects${on ? ` (${on} on)` : ''}`));
    det.addEventListener('toggle', () => settings.set('open-loopfx', det.open));
    det.append(h('p', { class: 'hint' }, 'Echo and reverb wrap round the loop point, so the loop stays seamless.'));
    const names = { drive: ['🔥', 'Drive'], echo: ['🔁', 'Echo'], reverb: ['🏛️', 'Reverb'] };
    for (const [key, [icon, name]] of Object.entries(names)) {
      const sw = toggle(s.fx[key].on, v => { const b = snapshot(); s.fx[key].on = v; commit(`${name} ${v ? 'on' : 'off'}`, b); });
      sw.setAttribute('aria-label', name + ' on/off');
      const rows = FX_PARAMS[key].map(p => {
        const d = { min: p.min, max: p.max, scale: 'lin', digits: p.digits, unit: p.unit };
        const inp = h('input', { type: 'range', min: 0, max: 1000, step: 1, class: 'slider', 'aria-label': `${name} ${p.label}`, value: Math.round(toSlider(d, s.fx[key][p.key]) * 1000), disabled: !s.fx[key].on });
        const out = h('span', { class: 'val' }, formatValue(d, s.fx[key][p.key]));
        let before = null;
        inp.addEventListener('input', () => { if (!before) before = snapshot(); s.fx[key][p.key] = fromSlider(d, inp.value / 1000); out.textContent = formatValue(d, s.fx[key][p.key]); refreshAudio(); });
        inp.addEventListener('change', () => { const b = before || snapshot(); before = null; commit(`${name} ${p.label}`, b, { rebuild: false }); });
        return h('div', { class: 'srow' }, h('label', { class: 'slabel' }, p.label), h('div', { class: 'sctl' }, inp, out));
      });
      det.append(h('div', { class: 'fx-block' + (s.fx[key].on ? '' : ' off') }, row(`${icon} ${name}`, sw), ...rows));
    }
    fxWrap.replaceChildren(det);
  }

  function build() { buildTransport(); buildGrid(); buildFx(); }

  /* ---------- menu ---------- */
  function menu() {
    menuSheet('Loop', [
      { icon: '✏️', label: 'Rename', action: rename },
      { icon: '🧹', label: 'Clear all steps', action: () => { const b = snapshot(); for (const r of L().rows) r.pattern = emptyPattern(L().steps); commit('Clear all', b); } },
      { icon: '🎲', label: 'New sounds for every row', hint: 'Same pattern, fresh drum sounds', action: () => { const b = snapshot(); for (const r of L().rows) if (r.src.kind === 'synth') r.src = { ...r.src, params: generate(r.src.category || 'random', seed()) }; commit('New sounds', b); } },
      { separator: true },
      { icon: '❓', label: 'How to use', action: openHowTo },
      { icon: '⚙️', label: 'Settings', action: () => openSettings(settings) },
    ]);
  }
  async function rename() {
    const n = await promptSheet({ title: 'Rename loop', value: s.name });
    if (n) { s.name = n.slice(0, 60); s.autoName = false; nameBtn.querySelector('.pname').textContent = s.name; changed(); }
  }

  /* ---------- keys, undo ---------- */
  function undo() { const e = history.undo(); if (e) toast('Undid ' + e.label.toLowerCase(), { ms: 1000 }); }
  function redo() { const e = history.redo(); if (e) toast('Redid ' + e.label.toLowerCase(), { ms: 1000 }); }
  history.onChange = () => { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; };
  function onKey(ev) {
    if (destroyed || ev.target.closest && ev.target.closest('input[type=text], input[type=number], textarea')) return;
    if (anySheetOpen()) { if (ev.key === 'Escape') topSheet().close(); return; }
    const k = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
    if (mod && k === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { ev.preventDefault(); redo(); return; }
    if (!mod && k === ' ' && !ev.target.closest('button')) { ev.preventDefault(); isPlaying() ? stopNow() : playNow(); }
  }
  window.addEventListener('keydown', onKey);

  /* ---------- saving ---------- */
  const saveState = nameBtn.querySelector('.save-state');
  function changed() { s.modified = Date.now(); saveState.textContent = '•'; clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); }
  async function save() {
    clearTimeout(saveTimer);
    if (saving) await saving;
    saving = saveSound(s).then(() => { saveState.textContent = '✓'; })
      .catch(e => { console.error(e); saveState.textContent = '!'; toast('Could not save: ' + e.message, { type: 'error', ms: 6000 }); })
      .finally(() => { saving = null; });
    return saving;
  }
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', onHide);
  async function close() { closeAllSheets(); stopNow(); await save(); destroy(); onHome(); }
  function destroy() {
    if (destroyed) return; destroyed = true;
    stopNow(); clearTimeout(renderTimer); clearTimeout(saveTimer);
    window.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHide);
  }

  build(); rerender();
  return { sound: s, history, save, close, destroy, play: () => playNow(), stop: stopNow, undo, redo, get audio() { return audio; } };
}
