// The sound editor: waveform + play, one-tap generators and sliders for synth sounds, or trim / pitch /
// fades for samples. Every change is undoable and saved automatically.
import { h, sheet, toast, menuSheet, promptSheet, segmented, toggle, row, closeAllSheets, anySheetOpen, topSheet } from '../../tileset-creator/js/ui.js';
import { History } from '../../tileset-creator/js/history.js';
import { PARAMS, GROUPS, WAVES, fromSlider, toSlider, formatValue } from './params.js';
import { CATEGORIES, generate, mutate } from './generate.js';
import { cleanEdits, peaksFor } from './sample.js';
import { renderSound, durationSec, isSynth, isPlain, layerFrom, renderLayer, MAX_LAYERS, cloneSound } from './model.js';
import { FX_PARAMS } from './fx.js';
import { play, stop, progress, isPlaying } from './audio.js';
import { saveSound, listSounds, loadSound } from './storage.js';
import { openExport } from './export.js';
import { openHowTo, openSettings } from './menus.js';

export function openEditor(root, s, { onHome, settings, nameFor }) {
  const history = new History(200);
  let audio = null, saveTimer = 0, saving = null, destroyed = false, raf = 0;
  const autoplay = () => settings.get('autoplay', true);

  /* ---------- DOM ---------- */
  const nameBtn = h('button', { class: 'proj-btn', title: 'Rename', onclick: rename }, h('span', { class: 'pname' }, s.name), h('span', { class: 'save-state', title: 'Saved' }, '✓'));
  const undoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', disabled: true, onclick: () => undo() }, '↶');
  const redoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', disabled: true, onclick: () => redo() }, '↷');
  const top = h('header', { class: 'ts-top' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', title: 'Back to your sounds', onclick: () => close() }, '←'),
    nameBtn,
    h('div', { class: 'top-right' }, undoBtn, redoBtn,
      h('button', { class: 'icon-btn export-btn', title: 'Export', onclick: () => openExport(s, settings) }, '⤓', h('span', { class: 'lbl' }, ' Export')),
      h('button', { class: 'icon-btn', 'aria-label': 'Menu', title: 'Menu', onclick: menu }, '☰')));

  const wave = h('canvas', { class: 'wave', 'aria-label': 'Waveform. Tap to play.' });
  const waveWrap = h('div', { class: 'wave-wrap', onclick: e => { if (!e.target.closest('.handle')) playNow(); } }, wave);
  const durLbl = h('span', { class: 'dur' });
  const playBtn = h('button', { class: 'play-btn', 'aria-label': 'Play', title: 'Play (Space)', onclick: () => (isPlaying() ? stopNow() : playNow()) }, '▶');
  const autoBtn = h('button', { class: 'opt' + (autoplay() ? ' on' : ''), 'aria-pressed': String(autoplay()), title: 'Play after every change', onclick: () => { settings.set('autoplay', !autoplay()); autoBtn.classList.toggle('on', autoplay()); autoBtn.setAttribute('aria-pressed', String(autoplay())); } }, '🔁 Auto-play');
  const controls = h('div', { class: 'play-row' }, playBtn, h('div', { class: 'play-info' }, durLbl, autoBtn));
  const left = h('section', { class: 'col-left' }, waveWrap, controls);
  const right = h('section', { class: 'col-right' });
  const el = h('div', { class: 'editor sl-editor' }, top, h('div', { class: 'sl-body' }, left, right));
  root.replaceChildren(el);

  /* ---------- rendering + playback ---------- */
  function rerender() {
    audio = renderSound(s);
    durLbl.textContent = `${durationSec(s).toFixed(2)} s · ${isSynth(s) ? 'synth' : s.sample.channels.length === 2 ? 'stereo sample' : 'sample'}`;
    drawWave();
  }
  function drawWave(pos = null) {
    const dpr = Math.min(3, devicePixelRatio || 1), w = Math.max(10, wave.clientWidth), hh = Math.max(10, wave.clientHeight);
    if (wave.width !== Math.round(w * dpr)) { wave.width = Math.round(w * dpr); wave.height = Math.round(hh * dpr); }
    const g = wave.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hh);
    g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(0, hh / 2, w, 1);
    // For samples show the whole recording, with the trimmed parts dimmed.
    if (!isSynth(s)) {
      const { channels, sampleRate, edits } = s.sample, total = channels[0].length / sampleRate;
      const pks = peaksFor(channels, Math.round(w));
      const a = edits.trimStart / total * w, b = w - edits.trimEnd / total * w;
      for (let x = 0; x < w; x++) {
        g.fillStyle = x < a || x > b ? 'rgba(124,92,255,.25)' : '#2fd3a0';
        const lo = pks[x * 2], hi = pks[x * 2 + 1];
        g.fillRect(x, hh / 2 - hi * hh / 2, 1, Math.max(1, (hi - lo) * hh / 2));
      }
      g.fillStyle = 'rgba(13,14,20,.5)'; g.fillRect(0, 0, a, hh); g.fillRect(b, 0, w - b, hh);
      placeHandles(a, b);
    } else {
      const pks = peaksFor(audio.channels, Math.round(w));
      g.fillStyle = '#2fd3a0';
      for (let x = 0; x < w; x++) { const lo = pks[x * 2], hi = pks[x * 2 + 1]; g.fillRect(x, hh / 2 - hi * hh / 2, 1, Math.max(1, (hi - lo) * hh / 2)); }
    }
    if (pos != null) {
      let x = pos * w;
      if (!isSynth(s) && isPlain(s)) { const { channels, sampleRate, edits } = s.sample, total = channels[0].length / sampleRate; const a = edits.trimStart / total * w, b = w - edits.trimEnd / total * w; x = (edits.reverse ? b - pos * (b - a) : a + pos * (b - a)); }
      g.fillStyle = '#ffd23f'; g.fillRect(x, 0, 2, hh);
    }
  }
  function playNow() {
    if (!audio) rerender();
    play(audio, { onEnd: () => { playBtn.textContent = '▶'; playBtn.setAttribute('aria-label', 'Play'); drawWave(); } });
    playBtn.textContent = '■'; playBtn.setAttribute('aria-label', 'Stop');
    cancelAnimationFrame(raf);
    const tick = () => { const p = progress(); if (p == null) { drawWave(); return; } drawWave(p); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  }
  function stopNow() { stop(); playBtn.textContent = '▶'; drawWave(); }

  /* ---------- editing with undo ---------- */
  // Snapshots copy settings, layers and effects (recorded audio is shared: it never changes).
  const snapshot = () => {
    const c = cloneSound(s);
    return isSynth(s) ? { params: c.params, category: c.category, layers: c.layers, fx: c.fx } : { edits: c.sample.edits, layers: c.layers, fx: c.fx };
  };
  const apply = snap => {
    if (snap.params) { s.params = { ...snap.params }; s.category = snap.category; } else s.sample.edits = { ...snap.edits };
    const c = cloneSound({ ...s, layers: snap.layers, fx: snap.fx });
    s.layers = c.layers; s.fx = c.fx;
  };
  const same = (a, b) => { const k = (key, v) => (v instanceof Float32Array ? v.length : v); return JSON.stringify(a, k) === JSON.stringify(b, k); };
  /** Record a change: `before` is a snapshot from before it, the current state is the "after". */
  function commit(label, before, { playIt = autoplay() } = {}) {
    const after = snapshot();
    if (same(after, before)) return;
    history.push({ label, undo: () => { apply(before); refreshAll(); }, redo: () => { apply(after); refreshAll(); } });
    changed();
    rerender();
    if (playIt) playNow();
  }
  function refreshAll() { buildControls(); rerender(); changed(); }

  /* ---------- synth controls ---------- */
  function sliderRow(d) {
    const out = h('span', { class: 'val' });
    const inp = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': d.label, class: 'slider' });
    const sync = () => { const v = s.params[d.key]; inp.value = Math.round(toSlider(d, v) * 1000); out.textContent = formatValue(d, v); };
    let before = null;
    inp.addEventListener('input', () => {
      if (!before) before = snapshot();
      s.params[d.key] = fromSlider(d, inp.value / 1000);
      out.textContent = formatValue(d, s.params[d.key]);
      rerender();
    });
    inp.addEventListener('change', () => { const b = before || snapshot(); before = null; commit(d.label, b); });
    sync();
    const extra = [];
    if (d.nullable) { // "Slide" on/off
      const sw = toggle(s.params[d.key] != null, on => {
        const b = snapshot();
        s.params[d.key] = on ? Math.min(d.max, Math.max(d.min, s.params.freq * 2)) : null;
        inp.disabled = !on; sync(); commit(on ? 'Slide on' : 'Slide off', b);
      });
      sw.setAttribute('aria-label', d.label + ' on/off');
      inp.disabled = s.params[d.key] == null;
      extra.push(sw);
    }
    return h('div', { class: 'srow' + (d.key === 'duty' && s.params.wave !== 'square' ? ' dim' : '') },
      h('label', { class: 'slabel', title: d.hint || '' }, d.label, d.hint ? h('small', {}, d.hint) : null),
      h('div', { class: 'sctl' }, ...extra, inp, out));
  }

  function buildControls() {
    right.replaceChildren();
    left.querySelector('.gen-grid')?.remove();
    left.querySelector('.sample-tools')?.remove();
    if (isSynth(s)) {
      const gen = h('div', { class: 'gen-grid', role: 'group', 'aria-label': 'Make a new sound' },
        ...CATEGORIES.map(c => h('button', { class: 'gen' + (s.category === c.id ? ' on' : ''), title: c.hint || c.label, onclick: () => {
          const b = snapshot();
          s.params = generate(c.id, (Date.now() ^ (Math.random() * 1e9)) >>> 0); s.category = c.id;
          // Names Sound Lab chose itself ("Pickup 3") follow the category; names you typed are kept.
          if (s.autoName && nameFor) { s.name = nameFor(c.id); nameBtn.querySelector('.pname').textContent = s.name; }
          buildControls(); commit('New ' + c.label.toLowerCase(), b, { playIt: true });
        } }, h('span', { class: 'gi' }, c.icon), h('span', { class: 'gl' }, c.label))),
        h('button', { class: 'gen mutate', title: 'Small random changes to everything (keeps the character)', onclick: () => {
          const b = snapshot(); s.params = mutate(s.params, 0.08, (Date.now() ^ (Math.random() * 1e9)) >>> 0); buildControls(); commit('Mutate', b, { playIt: true });
        } }, h('span', { class: 'gi' }, '🧬'), h('span', { class: 'gl' }, 'Mutate')));
      left.append(gen);
      const waveSeg = segmented(WAVES.map(w => ({ value: w.value, label: w.label })), s.params.wave, v => { const b = snapshot(); s.params.wave = v; buildControls(); commit('Wave', b); }, 'Wave');
      right.append(h('div', { class: 'card' }, h('h3', {}, '〰️ Wave'), waveSeg));
      for (const g of GROUPS) {
        const open = settings.get('open-' + g.id, g.id !== 'fx');
        const det = h('details', { class: 'card group', open }, h('summary', {}, g.label), ...PARAMS.filter(d => d.group === g.id).map(sliderRow));
        det.addEventListener('toggle', () => settings.set('open-' + g.id, det.open));
        right.append(det);
      }
    } else {
      buildSampleControls();
    }
    right.append(layersCard(), fxCard());
  }

  /* ---------- generic slider (layers, effects) ---------- */
  function rangeRow({ label, hint, min, max, digits = 2, unit = '', get, set, fmt }) {
    const d = { min, max, scale: 'lin', digits, unit };
    const out = h('span', { class: 'val' });
    const inp = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': label, class: 'slider' });
    const show = () => { out.textContent = fmt ? fmt(get()) : formatValue(d, get()); };
    inp.value = Math.round(toSlider(d, get()) * 1000); show();
    let before = null;
    inp.addEventListener('input', () => { if (!before) before = snapshot(); set(fromSlider(d, inp.value / 1000)); show(); rerender(); });
    inp.addEventListener('change', () => { const b = before || snapshot(); before = null; commit(label, b); });
    return { el: h('div', { class: 'srow' }, h('label', { class: 'slabel' }, label, hint ? h('small', {}, hint) : null), h('div', { class: 'sctl' }, inp, out)), inp };
  }

  /* ---------- layers ---------- */
  function layersCard() {
    const layers = s.layers || [];
    const det = h('details', { class: 'card group layers', open: settings.get('open-layers', layers.length > 0) },
      h('summary', {}, `🧱 Layers${layers.length ? ` (${layers.length + 1})` : ''}`));
    det.addEventListener('toggle', () => settings.set('open-layers', det.open));
    det.append(h('p', { class: 'hint' }, 'Stack other sounds on top of this one, e.g. a laser with a boom, or a pickup with a sparkle. Each starts when you choose.'));
    layers.forEach((l, i) => {
      const off = rangeRow({ label: 'Starts at', min: 0, max: 1, digits: 3, unit: 's', get: () => l.offset, set: v => { l.offset = v; }, fmt: v => `${v.toFixed(2)} s` });
      const vol = rangeRow({ label: 'Volume', min: -24, max: 6, digits: 1, get: () => l.gainDb, set: v => { l.gainDb = v; }, fmt: v => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` });
      const mute = toggle(!l.muted, on => { const b = snapshot(); l.muted = !on; commit(on ? 'Layer on' : 'Layer off', b); });
      mute.setAttribute('aria-label', `${l.name} on/off`);
      det.append(h('div', { class: 'layer' + (l.muted ? ' muted' : '') },
        h('div', { class: 'layer-head' },
          h('button', { class: 'icon-btn small-btn', 'aria-label': `Play ${l.name} alone`, title: 'Play this layer alone', onclick: () => play(renderLayer(l)) }, '▶'),
          h('b', { class: 'layer-title' }, `${l.src.kind === 'sample' ? '🎙️' : '🎛️'} ${l.name}`),
          mute,
          l.src.kind === 'synth' ? h('button', { class: 'icon-btn small-btn', 'aria-label': `Mutate ${l.name}`, title: 'Mutate this layer', onclick: () => { const b = snapshot(); l.src.params = mutate(l.src.params, 0.08, (Date.now() ^ (Math.random() * 1e9)) >>> 0); commit('Mutate layer', b, { playIt: true }); } }, '🧬') : null,
          h('button', { class: 'icon-btn small-btn', 'aria-label': `Remove ${l.name}`, title: 'Remove layer', onclick: () => { const b = snapshot(); s.layers.splice(i, 1); buildControls(); commit('Remove layer', b); } }, '✕')),
        off.el, vol.el));
    });
    det.append(h('button', { class: 'btn ghost small', disabled: layers.length >= MAX_LAYERS, onclick: addLayer }, layers.length >= MAX_LAYERS ? `Up to ${MAX_LAYERS + 1} sounds in one` : '＋ Add layer'));
    return det;
  }
  async function addLayer() {
    const sh = sheet({ title: 'Add a layer' });
    const add = (src, label) => { const b = snapshot(); s.layers.push(layerFrom(src)); settings.set('open-layers', true); sh.close(); buildControls(); commit(label, b, { playIt: true }); };
    sh.body.append(h('h3', {}, 'Make a new one'),
      h('div', { class: 'gen-grid' }, ...CATEGORIES.map(c => h('button', { class: 'gen', onclick: () => add({ kind: 'synth', name: c.label, params: generate(c.id, (Date.now() ^ (Math.random() * 1e9)) >>> 0), category: c.id }, 'Add ' + c.label.toLowerCase()) }, h('span', { class: 'gi' }, c.icon), h('span', { class: 'gl' }, c.label)))));
    const others = (await listSounds()).filter(m => m.id !== s.id && m.kind !== 'loop'); // loops can't be layers
    if (others.length) {
      sh.body.append(h('h3', {}, 'From your sounds'), h('div', { class: 'pick-list' }, ...others.map(m => h('button', { class: 'pick-item', onclick: async () => { const o = await loadSound(m.id); if (o) add(o, 'Add layer'); } }, `${m.kind === 'sample' ? '🎙️' : '🎛️'} ${m.name}`, h('small', {}, ` ${m.duration.toFixed(2)} s`)))),
        h('p', { class: 'hint' }, 'A copy of its sound is used (its own layers and effects are not included), so changing it later won\'t change this.'));
    }
  }

  /* ---------- effects ---------- */
  function fxCard() {
    const on = Object.values(s.fx).filter(f => f.on).length;
    const det = h('details', { class: 'card group fx', open: settings.get('open-fx', on > 0) }, h('summary', {}, `✨ Effects${on ? ` (${on} on)` : ''}`));
    det.addEventListener('toggle', () => settings.set('open-fx', det.open));
    const names = { drive: ['🔥', 'Drive', 'Gritty distortion'], echo: ['🔁', 'Echo', 'Repeats that fade away'], reverb: ['🏛️', 'Reverb', 'A room or a cave around the sound'] };
    for (const [key, [icon, name, hint]] of Object.entries(names)) {
      const f = s.fx[key];
      const sw = toggle(f.on, v => { const b = snapshot(); s.fx[key].on = v; buildControls(); commit(`${name} ${v ? 'on' : 'off'}`, b); });
      sw.setAttribute('aria-label', name + ' on/off');
      const rows = FX_PARAMS[key].map(p => rangeRow({ label: p.label, min: p.min, max: p.max, digits: p.digits, unit: p.unit, get: () => s.fx[key][p.key], set: v => { s.fx[key][p.key] = v; } }));
      rows.forEach(r => { r.inp.disabled = !f.on; });
      det.append(h('div', { class: 'fx-block' + (f.on ? '' : ' off') }, row(`${icon} ${name}`, sw, hint), ...rows.map(r => r.el)));
    }
    return det;
  }

  /* ---------- sample controls ---------- */
  let handleA = null, handleB = null;
  function placeHandles(a, b) { if (handleA) { handleA.style.left = a + 'px'; handleB.style.left = b + 'px'; } }
  function buildSampleControls() {
    const e = s.sample.edits, total = s.sample.channels[0].length / s.sample.sampleRate;
    if (!handleA) {
      handleA = h('div', { class: 'handle', role: 'slider', 'aria-label': 'Trim start', tabindex: 0 });
      handleB = h('div', { class: 'handle end', role: 'slider', 'aria-label': 'Trim end', tabindex: 0 });
      waveWrap.append(handleA, handleB);
      const drag = (hd, isEnd) => {
        let before = null;
        hd.addEventListener('pointerdown', ev => { ev.stopPropagation(); hd.setPointerCapture(ev.pointerId); before = snapshot(); });
        hd.addEventListener('pointermove', ev => {
          if (!before) return;
          const r = wave.getBoundingClientRect(), t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * total;
          const ed = s.sample.edits;
          if (isEnd) ed.trimEnd = Math.max(0, Math.min(total - ed.trimStart - 0.01, total - t));
          else ed.trimStart = Math.max(0, Math.min(total - ed.trimEnd - 0.01, t));
          rerender();
        });
        const up = () => { if (!before) return; const b = before; before = null; s.sample.edits = cleanEdits(s.sample.edits, total); commit(isEnd ? 'Trim end' : 'Trim start', b); };
        hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
        hd.addEventListener('keydown', ev => {
          if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
          ev.preventDefault();
          const b = snapshot(), step = (ev.key === 'ArrowRight' ? 1 : -1) * (ev.shiftKey ? 0.1 : 0.01), ed = s.sample.edits;
          if (isEnd) ed.trimEnd = ed.trimEnd - step; else ed.trimStart = ed.trimStart + step;
          s.sample.edits = cleanEdits(ed, total); commit(isEnd ? 'Trim end' : 'Trim start', b);
        });
      };
      drag(handleA, false); drag(handleB, true);
    }
    const num = (key, label, min, max, digits, unit, hint) => {
      const d = { key, label, min, max, scale: 'lin', digits, unit, hint, off: 0 };
      const out = h('span', { class: 'val' });
      const inp = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': label, class: 'slider' });
      const sync = () => { inp.value = Math.round(toSlider(d, s.sample.edits[key]) * 1000); out.textContent = key === 'gainDb' || key === 'pitch' ? `${s.sample.edits[key] > 0 ? '+' : ''}${s.sample.edits[key]} ${unit}` : formatValue(d, s.sample.edits[key]); };
      let before = null;
      inp.addEventListener('input', () => { if (!before) before = snapshot(); s.sample.edits[key] = fromSlider(d, inp.value / 1000); sync(); rerender(); });
      inp.addEventListener('change', () => { const b = before || snapshot(); before = null; commit(label, b); });
      sync();
      return h('div', { class: 'srow' }, h('label', { class: 'slabel' }, label, hint ? h('small', {}, hint) : null), h('div', { class: 'sctl' }, inp, out));
    };
    const tog = (key, label, hint) => row(label, toggle(e[key], v => { const b = snapshot(); s.sample.edits[key] = v; commit(label, b); }), hint);
    left.append(h('div', { class: 'sample-tools hint' }, `Drag the handles on the waveform to trim. Recording length ${total.toFixed(2)} s${s.source === 'audio-lab' ? ' · from Audio Lab' : ''}.`));
    right.append(
      h('div', { class: 'card' }, h('h3', {}, '✂️ Edit'),
        num('pitch', 'Pitch', -24, 24, 0, 'st', 'Higher is also shorter, like a tape'),
        num('gainDb', 'Volume', -24, 24, 1, 'dB'),
        num('fadeIn', 'Fade in', 0, 2, 2, 's'),
        num('fadeOut', 'Fade out', 0, 2, 2, 's'),
        tog('reverse', 'Reverse', 'Play it backwards'),
        tog('normalize', 'Normalise', 'Loudest point just under full volume')),
      h('p', { class: 'hint' }, 'Edits never change the original recording: undo or set them back any time.'));
  }

  /* ---------- menu, rename ---------- */
  function menu() {
    menuSheet('Sound', [
      { icon: '✏️', label: 'Rename', action: rename },
      isSynth(s) ? { icon: '🎲', label: 'Surprise me', hint: 'A completely random sound', action: () => { const b = snapshot(); s.params = generate('random', (Date.now() ^ (Math.random() * 1e9)) >>> 0); s.category = 'random'; buildControls(); commit('Random', b, { playIt: true }); } } : null,
      { separator: true },
      { icon: '❓', label: 'How to use', action: openHowTo },
      { icon: '⚙️', label: 'Settings', action: () => openSettings(settings) },
    ]);
  }
  async function rename() {
    const n = await promptSheet({ title: 'Rename sound', value: s.name });
    if (n) { s.name = n.slice(0, 60); s.autoName = false; nameBtn.querySelector('.pname').textContent = s.name; changed(); }
  }

  /* ---------- undo / keys ---------- */
  function undo() { const e = history.undo(); if (e) { toast('Undid ' + e.label.toLowerCase(), { ms: 1000 }); if (autoplay()) playNow(); } }
  function redo() { const e = history.redo(); if (e) { toast('Redid ' + e.label.toLowerCase(), { ms: 1000 }); if (autoplay()) playNow(); } }
  history.onChange = () => { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; };
  function onKey(ev) {
    if (destroyed || ev.target.closest && ev.target.closest('input[type=text], input[type=number], textarea')) return;
    if (anySheetOpen()) { if (ev.key === 'Escape') topSheet().close(); return; }
    const k = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
    if (mod && k === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { ev.preventDefault(); redo(); return; }
    if (mod) return;
    if (k === ' ' && !ev.target.closest('button')) { ev.preventDefault(); isPlaying() ? stopNow() : playNow(); }
  }
  window.addEventListener('keydown', onKey);

  /* ---------- saving ---------- */
  const saveState = nameBtn.querySelector('.save-state');
  function changed() {
    s.modified = Date.now();
    saveState.textContent = '•'; saveState.title = 'Saving…';
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 600);
  }
  async function save() {
    clearTimeout(saveTimer);
    if (saving) await saving;
    saving = saveSound(s).then(() => { saveState.textContent = '✓'; saveState.title = 'Saved on this device'; })
      .catch(e => { console.error(e); saveState.textContent = '!'; toast('Could not save: ' + (e.name === 'QuotaExceededError' ? 'this device is out of space' : e.message), { type: 'error', ms: 6000 }); })
      .finally(() => { saving = null; });
    return saving;
  }
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', onHide);
  const ro = new ResizeObserver(() => drawWave());
  ro.observe(waveWrap);

  async function close() { closeAllSheets(); stop(); await save(); destroy(); onHome(); }
  function destroy() {
    if (destroyed) return; destroyed = true;
    stop(); cancelAnimationFrame(raf); ro.disconnect();
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
    clearTimeout(saveTimer);
  }

  buildControls(); rerender();
  // Exposed for the app shell and the e2e test.
  return { sound: s, history, save, close, destroy, play: playNow, undo, redo, get audio() { return audio; } };
}
