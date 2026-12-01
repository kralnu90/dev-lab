// The sound editor: waveform + play, one-tap generators and sliders for synth sounds, or trim / pitch /
// fades for samples. Every change is undoable and saved automatically.
import { h, toast, menuSheet, promptSheet, segmented, toggle, row, closeAllSheets, anySheetOpen, topSheet } from '../../tileset-creator/js/ui.js';
import { History } from '../../tileset-creator/js/history.js';
import { PARAMS, GROUPS, WAVES, fromSlider, toSlider, formatValue } from './params.js';
import { CATEGORIES, generate, mutate } from './generate.js';
import { cleanEdits, peaksFor } from './sample.js';
import { renderSound, durationSec, isSynth } from './model.js';
import { play, stop, progress, isPlaying } from './audio.js';
import { saveSound } from './storage.js';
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
      if (!isSynth(s)) { const { channels, sampleRate, edits } = s.sample, total = channels[0].length / sampleRate; const a = edits.trimStart / total * w, b = w - edits.trimEnd / total * w; x = (edits.reverse ? b - pos * (b - a) : a + pos * (b - a)); }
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
  const snapshot = () => (isSynth(s) ? { params: { ...s.params }, category: s.category } : { edits: { ...s.sample.edits } });
  const apply = snap => { if (snap.params) { s.params = { ...snap.params }; s.category = snap.category; } else s.sample.edits = { ...snap.edits }; };
  /** Record a change: `before` is a snapshot from before it, the current state is the "after". */
  function commit(label, before, { playIt = autoplay() } = {}) {
    const after = snapshot();
    if (JSON.stringify(after) === JSON.stringify(before)) return;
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
