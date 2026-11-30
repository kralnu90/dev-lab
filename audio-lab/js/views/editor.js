// Audio Editor: waveform with zoom and selection; trim, cut, copy, paste, silence, fades, normalise (peak or
// loudness), reverse, gain, pitch shift, time stretch, speed, mono, swap, auto-trim, DC removal; seamless loop
// tool (zero-crossing snap, seam crossfade, "is it clean?" check, audition); slicing by transients or grid →
// drum pads, sampler or Library. Every edit is undoable; the original stays until you "Apply permanently".

import { h, sheet, toast, confirmSheet, promptSheet, twoTap } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { samples, saveChannels } from '../storage/samples.js';
import { newTrack } from '../storage/projects.js';
import { builtInPresets, instrumentFromPreset } from '../instruments/index.js';
import { DRUM_PADS } from '../engine/notes.js';
import * as D from '../util/dsp.js';
import { measureLoudness, LOUDNESS_TARGETS } from '../util/loudness.js';
import { computePeaks } from '../engine/analysis.js';
import { encodeWAV } from '../util/wav.js';
import * as T from '../engine/timeline.js';
import { fmtTime, clamp, uid } from '../util/format.js';

export async function openEditor(sampleId) {
  const rec0 = samples.get(sampleId);
  if (!rec0) return;
  let buf;
  try { buf = await engine.getBuffer(sampleId); } catch (e) { toast('Could not open this sound: ' + e.message, { type: 'error' }); return; }
  const sr = buf.sampleRate;
  const st = {
    chans: Array.from({ length: buf.numberOfChannels }, (_, c) => Float32Array.from(buf.getChannelData(c))),
    undo: [], redo: [], sel: null, view: [0, buf.length], cursor: 0, clip: null, loop: null, slices: [], tab: 'edit',
    dirty: false, playing: null, curve: 'curved', xfadeMs: 20, sens: 0.5, grid: 8, sliceMode: 'hits',
  };
  const len = () => st.chans[0].length;
  const canvas = h('canvas', { class: 'ed-canvas' });
  const info = h('div', { class: 'ed-info small dim' });
  const tools = h('div', { class: 'ed-tools' });
  const undoBtn = h('button', { class: 'chip', onclick: () => undo(), title: 'Undo (Ctrl+Z)' }, '↶');
  const redoBtn = h('button', { class: 'chip', onclick: () => redo(), title: 'Redo' }, '↷');
  const playBtn = h('button', { class: 'chip on', onclick: () => togglePlay() }, '▶ Play');
  const tabs = h('div', { class: 'seg' }, [['edit', '✂ Edit'], ['fix', '🔧 Fix'], ['loop', '🔁 Loop'], ['slice', '🔪 Slice']].map(([v, l]) =>
    h('button', { class: 'seg-btn' + (st.tab === v ? ' on' : ''), dataset: { tab: v }, onclick: () => { st.tab = v; tabs.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === v)); renderTools(); } }, l)));
  const applyBtn = h('button', { class: 'btn danger' });
  const body = h('div', { class: 'editor' },
    h('div', { class: 'ed-bar' }, playBtn, undoBtn, redoBtn,
      h('button', { class: 'chip', onclick: () => zoom(0.5), 'aria-label': 'Zoom in' }, '+'), h('button', { class: 'chip', onclick: () => zoom(2), 'aria-label': 'Zoom out' }, '−'),
      h('button', { class: 'chip', onclick: () => { st.view = [0, len()]; draw(); } }, 'Fit'),
      h('button', { class: 'chip', onclick: () => { st.sel = [0, len()]; draw(); } }, 'Select all'), info),
    h('div', { class: 'ed-wave' }, canvas),
    tabs, tools,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn ghost', onclick: () => saveAsNew() }, '💾 Save as new sound'), applyBtn));
  let raf = 0, closing = false;
  const s = sheet({ title: '✂ ' + rec0.name, wide: true, className: 'editor-sheet', body, onClose: () => { cancelAnimationFrame(raf); stop(); window.removeEventListener('keydown', onKey, true); } });
  // guard against losing work
  const origClose = s.close.bind(s);
  s.close = async () => { if (closing) return origClose(); if (st.dirty && !(await confirmSheet({ title: 'Discard changes?', message: 'You have edits that are not saved. Save as a new sound or apply them first to keep them.', confirmLabel: 'Discard', danger: true }))) return; closing = true; origClose(); };
  s.panel.querySelector('.sheet-head .icon-btn').onclick = () => s.close();
  twoTap(applyBtn, '✓ Apply permanently', 'Tap again: replaces the original', () => applyPermanently());

  /* ---------- history ---------- */
  function commit(label, next, extra) {
    st.undo.push({ chans: st.chans, sel: st.sel, label }); if (st.undo.length > 30) st.undo.shift();
    st.redo = []; st.chans = next; st.dirty = true;
    if (extra) Object.assign(st, extra);
    if (st.sel) st.sel = [Math.min(st.sel[0], len()), Math.min(st.sel[1], len())];
    st.view = [Math.min(st.view[0], len()), Math.min(Math.max(st.view[1], st.view[0] + 10), len())];
    if (st.view[1] - st.view[0] < 10) st.view = [0, len()];
    if (st.loop && st.loop[1] > len()) st.loop = null;
    st.slices = st.slices.filter(x => x < len());
    toast(label, { ms: 1100 });
    draw(); renderTools();
  }
  function undo() { const u = st.undo.pop(); if (!u) return; st.redo.push({ chans: st.chans, sel: st.sel, label: u.label }); st.chans = u.chans; st.sel = u.sel; st.view = [0, len()]; st.dirty = true; toast('Undid: ' + u.label, { ms: 1100 }); draw(); renderTools(); }
  function redo() { const r = st.redo.pop(); if (!r) return; st.undo.push({ chans: st.chans, sel: st.sel, label: r.label }); st.chans = r.chans; st.sel = r.sel; st.view = [0, len()]; toast('Redid: ' + r.label, { ms: 1100 }); draw(); renderTools(); }
  const range = () => st.sel && st.sel[1] - st.sel[0] > 1 ? st.sel : [0, len()];
  const needSel = () => { if (!st.sel || st.sel[1] - st.sel[0] < 2) { toast('Drag across the waveform to select part of the sound first'); return false; } return true; };

  /* ---------- operations ---------- */
  const ops = {
    trim: () => { if (!needSel()) return; commit('Trimmed to selection', D.sliceRange(st.chans, ...st.sel), { sel: null }); },
    cut: () => { if (!needSel()) return; st.clip = D.sliceRange(st.chans, ...st.sel); commit('Cut', D.deleteRange(st.chans, ...st.sel), { cursor: st.sel[0], sel: null }); },
    copy: () => { if (!needSel()) return; st.clip = D.sliceRange(st.chans, ...st.sel); toast('Copied ' + fmtTime((st.sel[1] - st.sel[0]) / sr, 2), { ms: 1100 }); renderTools(); },
    paste: () => { if (!st.clip) { toast('Copy something first'); return; } const at = st.sel ? st.sel[0] : st.cursor; const base = st.sel ? D.deleteRange(st.chans, ...st.sel) : st.chans; commit('Pasted', D.insertAt(base, at, st.clip), { sel: [at, at + st.clip[0].length] }); },
    del: () => { if (!needSel()) return; commit('Deleted', D.deleteRange(st.chans, ...st.sel), { cursor: st.sel[0], sel: null }); },
    silence: () => { if (!needSel()) return; commit('Silenced', D.silence(st.chans, ...st.sel)); },
    fadeIn: () => { const [a, b] = st.sel ? st.sel : [0, Math.min(len(), Math.round(sr * 0.05))]; commit('Faded in', D.fade(st.chans, 'in', a, b, st.curve)); },
    fadeOut: () => { const [a, b] = st.sel ? st.sel : [Math.max(0, len() - Math.round(sr * 0.2)), len()]; commit('Faded out', D.fade(st.chans, 'out', a, b, st.curve)); },
    reverse: () => commit('Reversed', D.reverse(st.chans, ...range())),
    gain: async () => { const v = await promptSheet({ title: 'Change volume', label: 'Decibels (+6 = about twice as loud, −6 = half)', value: '3', type: 'number', okLabel: 'Apply' }); if (v == null || !isFinite(+v)) return; commit(`Gain ${+v > 0 ? '+' : ''}${v} dB`, D.gain(st.chans, +v, ...range())); },
    normPeak: () => commit('Normalised to −1 dB peak', D.normalizePeak(st.chans, -1, ...range())),
    normLoud: id => { const t = LOUDNESS_TARGETS.find(x => x.id === id); const r = D.normalizeLoudness(st.chans, sr, t.lufs); if (!isFinite(r.before)) { toast('Too quiet to measure'); return; } commit(`Loudness ${t.lufs} LUFS (was ${r.before.toFixed(1)})`, r.channels); },
    autoTrim: () => { const r = D.autoTrim(st.chans, sr, -45); if (r.empty) { toast('Nothing louder than the silence threshold'); return; } commit('Trimmed silence', r.channels, { sel: null }); },
    dc: () => commit('Removed DC offset', D.removeDC(st.chans)),
    mono: () => { if (st.chans.length < 2) { toast('Already mono'); return; } commit('Made mono', D.toMono(st.chans)); },
    swap: () => { if (st.chans.length < 2) { toast('Mono sounds have nothing to swap'); return; } commit('Swapped channels', D.swapChannels(st.chans)); },
    pitch: async () => { const v = await promptSheet({ title: 'Pitch shift', label: 'Semitones (12 = an octave up, −12 = down). Length stays the same.', value: '2', type: 'number', okLabel: 'Shift' }); if (v == null || !isFinite(+v) || +v === 0) return; busy(() => commit(`Pitch ${+v > 0 ? '+' : ''}${v} semitones`, D.pitchShift(st.chans, sr, clamp(+v, -24, 24)))); },
    stretch: async () => { const v = await promptSheet({ title: 'Time stretch', label: 'New length in % (120 = 20% longer/slower, 80 = shorter/faster). Pitch stays the same.', value: '120', type: 'number', okLabel: 'Stretch' }); if (v == null || !isFinite(+v) || +v <= 0) return; busy(() => commit(`Stretched to ${v}%`, D.timeStretch(st.chans, sr, clamp(+v, 25, 400) / 100), { sel: null })); },
    speed: async () => { const v = await promptSheet({ title: 'Change speed', label: 'Speed in % (200 = twice as fast and an octave higher, like a tape).', value: '150', type: 'number', okLabel: 'Change' }); if (v == null || !isFinite(+v) || +v <= 0) return; commit(`Speed ${v}%`, D.resample(st.chans, 100 / clamp(+v, 10, 1000)), { sel: null }); },
    loopFromSel: () => { if (!needSel()) return; st.loop = [...st.sel]; draw(); renderTools(); },
    loopSnap: () => { if (!st.loop) return; st.loop = [D.nearestZeroCrossing(st.chans, st.loop[0]), D.nearestZeroCrossing(st.chans, st.loop[1])]; if (st.loop[1] <= st.loop[0] + 10) st.loop[1] = st.loop[0] + 10; toast('Snapped to zero crossings', { ms: 1100 }); draw(); renderTools(); },
    loopXfade: () => { if (!st.loop) return; commit(`Crossfaded the seam (${st.xfadeMs} ms)`, D.loopCrossfade(st.chans, st.loop[0], st.loop[1], Math.round(st.xfadeMs / 1000 * sr))); },
    loopCrop: () => { if (!st.loop) return; const [a, b] = st.loop; commit('Cropped to the loop', D.sliceRange(st.chans, a, b), { loop: [0, b - a], sel: null }); },
    findSlices: () => { st.slices = st.sliceMode === 'hits' ? D.detectTransients(st.chans, sr, st.sens) : D.gridSlices(len(), st.grid); draw(); renderTools(); },
  };
  async function busy(fn) { toast('Working…', { ms: 800 }); await new Promise(r => setTimeout(r, 30)); try { fn(); } catch (e) { toast(e.message, { type: 'error' }); } }

  /* ---------- tools UI ---------- */
  const B = (label, fn, title) => h('button', { class: 'chip', title, onclick: fn }, label);
  function renderTools() {
    undoBtn.disabled = !st.undo.length; redoBtn.disabled = !st.redo.length;
    const kids = [];
    if (st.tab === 'edit') {
      const curve = h('select', { class: 'field compact', 'aria-label': 'Fade shape' }, h('option', { value: 'curved' }, 'Curved fades'), h('option', { value: 'linear' }, 'Straight fades'));
      curve.value = st.curve; curve.onchange = () => { st.curve = curve.value; };
      kids.push(B('✂ Trim to selection', ops.trim), B('Cut', ops.cut), B('Copy', ops.copy), B('Paste' + (st.clip ? '' : ' (empty)'), ops.paste), B('Delete', ops.del),
        B('🔇 Silence', ops.silence), B('◢ Fade in', ops.fadeIn), B('◣ Fade out', ops.fadeOut), curve, B('⇆ Reverse', ops.reverse), B('🔊 Volume…', ops.gain));
      kids.push(h('p', { class: 'small dim' }, 'Drag to select. With nothing selected, fades use the first 50 ms / last 200 ms and other tools use the whole sound.'));
    } else if (st.tab === 'fix') {
      const lsel = h('select', { class: 'field compact', 'aria-label': 'Loudness target' }, LOUDNESS_TARGETS.map(t => h('option', { value: t.id }, `Loudness: ${t.label} (${t.lufs} LUFS)`)));
      kids.push(B('📈 Normalise peak (−1 dB)', ops.normPeak), lsel, B('Normalise loudness', () => ops.normLoud(lsel.value)),
        B('✂ Auto-trim silence', ops.autoTrim), B('〰 Remove DC offset', ops.dc, 'Removes a constant offset that wastes headroom and causes clicks'),
        B('Stereo → mono', ops.mono), B('Swap left/right', ops.swap),
        B('🎵 Pitch shift…', ops.pitch), B('⏱ Time stretch…', ops.stretch), B('⏩ Change speed…', ops.speed));
      kids.push(h('p', { class: 'small dim' }, 'Pitch shift and time stretch use a simple method (WSOLA): fine for small changes; big ones (more than about ±4 semitones or ±30%) can sound grainy or phasey. Change speed is clean but changes pitch too, like a tape.'));
    } else if (st.tab === 'loop') {
      const q = st.loop ? D.loopQuality(st.chans, st.loop[0], st.loop[1], sr) : null;
      const xf = h('input', { type: 'range', min: 2, max: 200, step: 1, value: st.xfadeMs, 'aria-label': 'Crossfade length' });
      const xfl = h('span', { class: 'val small' }, st.xfadeMs + ' ms');
      xf.oninput = () => { st.xfadeMs = +xf.value; xfl.textContent = xf.value + ' ms'; };
      kids.push(h('p', { class: 'small' }, 'Make a sound loop without a click: select the part to loop, snap the ends to zero crossings, crossfade the seam, then listen.'),
        B('Set loop from selection', ops.loopFromSel), B('🧲 Snap to zero crossings', ops.loopSnap), h('label', { class: 'small' }, 'Seam crossfade ', xf, xfl), B('〰 Crossfade seam', ops.loopXfade),
        B('🔁 Listen looped', () => togglePlay(true)), B('✂ Crop to loop', ops.loopCrop));
      if (q) kids.push(h('div', { class: 'loop-q ' + q.level }, q.level === 'clean' ? '✅ This loop looks clean (no click at the seam).' : q.level === 'maybe' ? '⚠️ There may be a small click at the seam. Try snapping to zero crossings or a crossfade.' : '❌ The seam will click. Snap to zero crossings and crossfade the seam.',
        h('small', { class: 'dim' }, ` (jump ${q.jump}, level change ${q.levelDiffDb} dB, ${fmtTime((st.loop[1] - st.loop[0]) / sr, 3)} long)`)));
      else kids.push(h('p', { class: 'small dim' }, 'No loop set yet.'));
    } else {
      const mode = h('select', { class: 'field compact', 'aria-label': 'Slice mode' }, h('option', { value: 'hits' }, 'At each hit (transients)'), h('option', { value: 'grid' }, 'Even slices'));
      mode.value = st.sliceMode; mode.onchange = () => { st.sliceMode = mode.value; renderTools(); };
      const sens = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: st.sens, 'aria-label': 'Sensitivity' }); sens.oninput = () => { st.sens = +sens.value; };
      const grid = h('select', { class: 'field compact', 'aria-label': 'Number of slices' }, [2, 4, 8, 16].map(n => h('option', { value: n }, n + ' slices'))); grid.value = String(st.grid); grid.onchange = () => { st.grid = +grid.value; };
      kids.push(mode, st.sliceMode === 'hits' ? h('label', { class: 'small' }, 'Sensitivity ', sens) : grid, B('🔍 Find slices', ops.findSlices),
        h('span', { class: 'small dim' }, st.slices.length ? `${st.slices.length} slices` : ''),
        B('🥁 Send to drum pads', () => sendSlices('drums')), B('🎹 Send to sampler', () => sendSlices('sampler')), B('💾 Save slices to Library', () => sendSlices('library')),
        h('p', { class: 'small dim' }, 'Drum pads take the first 9 slices and get a pattern that plays them in their original order, so the loop rebuilds itself and you can rearrange it. The sampler puts slices on neighbouring keys from C3.'));
    }
    tools.replaceChildren(...kids);
    info.textContent = `${fmtTime(len() / sr, 2)} · ${st.chans.length > 1 ? 'stereo' : 'mono'}${st.sel ? ` · selected ${fmtTime((st.sel[1] - st.sel[0]) / sr, 3)}` : ''}${st.dirty ? ' · edited' : ''}`;
  }

  /* ---------- waveform ---------- */
  const xToI = x => { const r = canvas.getBoundingClientRect(); return Math.round(st.view[0] + clamp((x - r.left) / r.width, 0, 1) * (st.view[1] - st.view[0])); };
  function draw() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const r = canvas.getBoundingClientRect(); if (!r.width) return;
      const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
      canvas.width = W; canvas.height = H;
      const g = canvas.getContext('2d');
      g.fillStyle = '#14151d'; g.fillRect(0, 0, W, H);
      const [v0, v1] = st.view, span = v1 - v0, nCh = st.chans.length, chH = H / nCh;
      const X = i => (i - v0) / span * W;
      if (st.loop) { g.fillStyle = 'rgba(255,181,71,.15)'; g.fillRect(X(st.loop[0]), 0, X(st.loop[1]) - X(st.loop[0]), H); }
      if (st.sel) { g.fillStyle = 'rgba(124,92,255,.35)'; g.fillRect(X(st.sel[0]), 0, Math.max(1, X(st.sel[1]) - X(st.sel[0])), H); }
      st.chans.forEach((c, ci) => {
        const mid = chH * ci + chH / 2;
        g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, mid, W, 1);
        g.fillStyle = '#2fd3a0';
        for (let x = 0; x < W; x++) {
          const a = Math.floor(v0 + x / W * span), b = Math.max(a + 1, Math.floor(v0 + (x + 1) / W * span));
          let mn = 0, mx = 0; const step = Math.max(1, Math.floor((b - a) / 64));
          for (let i = a; i < b && i < c.length; i += step) { const v = c[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
          g.fillRect(x, mid - mx * chH / 2, 1, Math.max(1, (mx - mn) * chH / 2));
        }
      });
      g.fillStyle = 'rgba(255,255,255,.7)'; for (const sx of st.slices) g.fillRect(Math.round(X(sx)), 0, 2 * dpr, H);
      if (st.loop) { g.fillStyle = '#ffb547'; g.fillRect(X(st.loop[0]), 0, 2 * dpr, H); g.fillRect(X(st.loop[1]) - 2 * dpr, 0, 2 * dpr, H); }
      g.fillStyle = '#fff'; g.fillRect(Math.round(X(st.cursor)), 0, 1 * dpr, H);
      if (st.playing) {
        const pos = st.playing.from + (engine.ctx.currentTime - st.playing.t0) * sr;
        const p = st.playing.loop ? st.playing.ls + ((pos - st.playing.ls) % (st.playing.le - st.playing.ls)) : pos;
        if (!st.playing.loop && p > st.playing.to) { stop(); return; }
        g.fillStyle = '#fff'; g.fillRect(Math.round(X(p)), 0, 2 * dpr, H);
        draw();
      }
    });
  }
  let drag = null, lastTap = 0;
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const i = xToI(e.clientX);
    const now = performance.now();
    if (now - lastTap < 300) { st.sel = [0, len()]; lastTap = 0; draw(); renderTools(); return; }
    lastTap = now;
    // drag loop edges in the loop tab
    if (st.tab === 'loop' && st.loop) {
      const r = canvas.getBoundingClientRect(), pxPer = r.width / (st.view[1] - st.view[0]);
      for (const k of [0, 1]) if (Math.abs((st.loop[k] - i) * pxPer) < 14) { drag = { loopEdge: k }; return; }
    }
    drag = { a: i }; st.cursor = i; st.sel = null; draw();
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const i = clamp(xToI(e.clientX), 0, len());
    if (drag.loopEdge != null) { st.loop[drag.loopEdge] = i; if (st.loop[1] < st.loop[0] + 10) st.loop[1] = st.loop[0] + 10; draw(); return; }
    if (Math.abs(i - drag.a) > 2) st.sel = [Math.min(drag.a, i), Math.max(drag.a, i)];
    draw();
  });
  canvas.addEventListener('pointerup', () => { drag = null; renderTools(); });
  canvas.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.25 : 0.8, xToI(e.clientX)); } }, { passive: false });
  let pinch = null;
  canvas.addEventListener('touchstart', e => { if (e.touches.length === 2) { pinch = { d: Math.abs(e.touches[0].clientX - e.touches[1].clientX) || 1, view: [...st.view], c: xToI((e.touches[0].clientX + e.touches[1].clientX) / 2) }; drag = null; } }, { passive: true });
  canvas.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return; e.preventDefault();
    const d = Math.abs(e.touches[0].clientX - e.touches[1].clientX) || 1, f = pinch.d / d;
    const span = clamp((pinch.view[1] - pinch.view[0]) * f, 50, len());
    const a = clamp(pinch.c - span * (pinch.c - pinch.view[0]) / (pinch.view[1] - pinch.view[0]), 0, len() - span);
    st.view = [Math.round(a), Math.round(a + span)]; draw();
  }, { passive: false });
  canvas.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
  function zoom(f, centre) {
    const [a, b] = st.view, c = centre ?? (st.sel ? (st.sel[0] + st.sel[1]) / 2 : (a + b) / 2);
    const span = clamp((b - a) * f, 50, len());
    const na = clamp(c - span / 2, 0, len() - span);
    st.view = [Math.round(na), Math.round(na + span)]; draw();
  }

  /* ---------- playback ---------- */
  function stop() { if (st.playing) { try { st.playing.src.stop(); } catch (e) {} st.playing = null; playBtn.textContent = '▶ Play'; draw(); } }
  async function togglePlay(loopIt = false) {
    if (st.playing) { stop(); return; }
    await engine.unlock();
    const ctx = engine.ctx, b = ctx.createBuffer(st.chans.length, len(), sr);
    st.chans.forEach((c, i) => b.copyToChannel(c, i));
    const src = ctx.createBufferSource(); src.buffer = b; src.connect(engine.previewGain);
    const t0 = ctx.currentTime + 0.02;
    let from, to;
    if (loopIt && st.loop) {
      src.loop = true; src.loopStart = st.loop[0] / sr; src.loopEnd = st.loop[1] / sr;
      from = Math.max(st.loop[0], st.loop[1] - Math.round(sr * 1.5)); // start shortly before the seam so you hear it
      src.start(t0, from / sr);
      st.playing = { src, t0, from, loop: true, ls: st.loop[0], le: st.loop[1] };
    } else {
      [from, to] = st.sel ? st.sel : [st.cursor < len() - 10 ? st.cursor : 0, len()];
      src.start(t0, from / sr, (to - from) / sr);
      st.playing = { src, t0, from, to };
      src.onended = () => { if (st.playing && st.playing.src === src) stop(); };
    }
    playBtn.textContent = '■ Stop';
    draw();
  }

  /* ---------- saving ---------- */
  async function saveAsNew(name, chans = st.chans, extra = {}) {
    try {
      const r = await saveChannels(chans, sr, { name: name || rec0.name + ' (edit)', tags: (rec0.tags || []).filter(t => t !== 'take'), bpm: rec0.bpm, bpmSource: rec0.bpmSource, licence: { ...rec0.licence }, origin: 'edit', ...extra });
      if (!name) { st.dirty = false; toast(`Saved "${r.name}" to the Library`, { type: 'ok' }); }
      return r;
    } catch (e) { toast(e.isQuota ? e.message : 'Save failed: ' + e.message, { type: 'error', ms: 8000 }); return null; }
  }
  async function applyPermanently() {
    try {
      const wav = encodeWAV(st.chans, sr, 16);
      const peaks = computePeaks({ numberOfChannels: st.chans.length, length: len(), sampleRate: sr, getChannelData: c => st.chans[c] });
      await samples.update(sampleId, { blob: new Blob([wav], { type: 'audio/wav' }), mime: 'audio/wav', duration: len() / sr, channels: st.chans.length, sampleRate: sr, peaks });
      engine.forgetBuffer(sampleId);
      st.dirty = false; st.undo = []; st.redo = []; renderTools();
      app.emit('project', { kind: 'arrange', label: 'Sample edited' });
      toast('Applied. The original has been replaced.', { type: 'ok' });
    } catch (e) { toast(e.isQuota ? e.message : 'Could not save: ' + e.message, { type: 'error', ms: 8000 }); }
  }
  async function sendSlices(where) {
    if (st.slices.length < 2) { ops.findSlices(); if (st.slices.length < 2) { toast('No slices found. Try a higher sensitivity or even slices.'); return; } }
    const bounds = st.slices.map((a, i) => [a, i + 1 < st.slices.length ? st.slices[i + 1] : len()]).filter(([a, b]) => b - a > sr * 0.01);
    const take = where === 'drums' ? bounds.slice(0, 9) : bounds.slice(0, 24);
    toast(`Saving ${take.length} slices…`, { ms: 1500 });
    const ids = [];
    for (let i = 0; i < take.length; i++) {
      let ch = D.sliceRange(st.chans, ...take[i]);
      const f = Math.min(Math.round(sr * 0.003), Math.floor(ch[0].length / 4));
      ch = D.fade(D.fade(ch, 'in', 0, f, 'linear'), 'out', ch[0].length - f, ch[0].length, 'linear');
      const r = await saveAsNew(`${rec0.name} slice ${i + 1}`, ch, { origin: 'slice', tags: ['slice'] });
      if (!r) return;
      ids.push(r.id);
    }
    if (where === 'library') { toast(`${ids.length} slices saved to the Library`, { type: 'ok' }); return; }
    const p = app.project, spb = T.spb(p);
    if (where === 'drums') {
      const kit = (builtInPresets().drums || [])[0];
      const inst = instrumentFromPreset(kit);
      inst.preset = 'Sliced: ' + rec0.name;
      inst.params.pads = inst.params.pads || {};
      DRUM_PADS.forEach((pad, i) => { if (ids[i]) inst.params.pads[pad.id] = { tune: 0, decay: 1, tone: 0.5, level: 1, pan: 0, sampleId: ids[i] }; });
      // a pattern that plays the slices where they were, so the loop rebuilds itself
      const stepSec = spb / 4, totalSteps = clamp(Math.round(len() / sr / stepSec), 1, 64);
      const steps = totalSteps <= 16 ? 16 : totalSteps <= 32 ? 32 : 64;
      const pat = inst.patterns.A;
      pat.steps = steps;
      for (const pad of DRUM_PADS) pat.cells[pad.id] = new Array(steps).fill(null);
      take.forEach(([a], i) => { const step = Math.round(a / sr / stepSec); if (step < steps) pat.cells[DRUM_PADS[i].id][step] = { v: 0.9, p: 1 }; });
      let tid;
      app.edit('Slices to drum pads', q => { const t = newTrack(q, 'instrument', 'Sliced ' + rec0.name.slice(0, 16), inst); tid = t.id; t.clips.push({ id: uid(), kind: 'pattern', pattern: 'A', start: 0, length: steps / 4 }); q.tracks.push(t); });
      app.selectTrack(tid);
      toast(`Made a drum track with ${ids.length} sliced pads. Open Keys to play or rearrange them.`, { type: 'ok', ms: 5000, action: { label: 'Open Keys', fn: () => { s.close(); svc.showView('keys'); } } });
    } else {
      const sp = (builtInPresets().sampler || [])[0];
      const inst = instrumentFromPreset(sp);
      inst.preset = 'Sliced: ' + rec0.name;
      inst.params.zones = ids.map((id, i) => ({ sampleId: id, root: 48 + i, lo: 48 + i, hi: 48 + i }));
      inst.params.mode = 'oneshot';
      let tid;
      app.edit('Slices to sampler', q => { const t = newTrack(q, 'instrument', 'Sliced ' + rec0.name.slice(0, 16), inst); tid = t.id; q.tracks.push(t); });
      app.selectTrack(tid);
      toast(`Made a sampler with ${ids.length} slices on the keys from C3.`, { type: 'ok', ms: 5000, action: { label: 'Open Keys', fn: () => { s.close(); svc.showView('keys'); } } });
    }
  }

  function onKey(e) {
    if (!s.el.isConnected) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
    if (mod && k === 'z') { e.preventDefault(); e.stopPropagation(); e.shiftKey ? redo() : undo(); }
    else if (mod && k === 'c') { e.preventDefault(); ops.copy(); }
    else if (mod && k === 'x') { e.preventDefault(); ops.cut(); }
    else if (mod && k === 'v') { e.preventDefault(); ops.paste(); }
    else if (k === ' ') { e.preventDefault(); e.stopPropagation(); togglePlay(); }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); e.stopPropagation(); ops.del(); }
  }
  window.addEventListener('keydown', onKey, true);
  renderTools();
  requestAnimationFrame(draw);
  return { sheet: s, ops, state: st, apply: applyPermanently, saveAsNew, sendSlices, close: () => { st.dirty = false; s.close(); } };
}
