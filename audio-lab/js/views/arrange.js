// Arrange view: multi-track timeline with ruler, loop region, markers, clips (move, trim, fades, split…),
// snap, zoom (buttons, ctrl+wheel, pinch) and a clip inspector.

import { h, sheet, toast, menuSheet, longPress, drawPeaks, promptSheet, confirmSheet } from '../ui.js';
import { app } from '../state.js';
import { engine } from '../engine/audio.js';
import { svc } from '../services.js';
import { samples } from '../storage/samples.js';
import { newTrack, newNoteClip, TRACK_COLOURS } from '../storage/projects.js';
import { splitNoteClip, contentLength, DRUM_PADS } from '../engine/notes.js';
import { KINDS, builtInPresets, instrumentFromPreset } from '../instruments/index.js';
import { openComp } from './comp.js';
import { freezeTrack, unfreezeTrack } from './load.js';
import { freezeStale } from '../engine/freeze.js';
import { openEditor } from './editor.js';
import { openFxRack } from './fx-rack.js';
import { openAutomation } from './automation.js';
import * as T from '../engine/timeline.js';
import { uid, clamp, fmtDb, fmtBBT } from '../util/format.js';

const MIN_PPB = 4, MAX_PPB = 480;
const RULER_H = 40, LOOP_H = 16;
const MARKER_NAMES = ['Intro', 'Loop A', 'Loop B', 'Battle', 'Calm', 'Outro'];

export function createArrangeView() {
  const P = () => app.project;
  const trackH = () => (innerHeight < 500 ? 58 : matchMedia('(pointer: coarse)').matches ? 68 : 64);
  const st = { clipEls: new Map(), follow: true };

  /* ---------- DOM ---------- */
  const snapBtn = h('button', { class: 'tool-btn toggle', title: 'Snap to grid', onclick: () => app.edit('Snap', p => { p.view.snap = !p.view.snap; }, 'meta') }, h('span', { class: 'ti' }, '🧲'), h('span', {}, 'Snap'));
  const gridSel = h('select', { class: 'field compact', 'aria-label': 'Grid size' },
    [['auto', 'Auto grid'], ['16', '4 bars'], ['bar', '1 bar'], ['1', '1 beat'], ['0.5', '1/8'], ['0.25', '1/16'], ['0.3333333333', '1/8 triplet']].map(([v, l]) => h('option', { value: v }, l)));
  gridSel.onchange = () => app.edit('Grid', p => { p.view.grid = gridSel.value; }, 'meta');

  const toolbar = h('div', { class: 'toolbar' },
    h('button', { class: 'tool-btn', onclick: () => addTrackMenu(), title: 'Add a track' }, h('span', { class: 'ti' }, '＋'), h('span', {}, 'Track')),
    h('button', { class: 'tool-btn primary', onclick: () => addToTrack(app.selection.trackId), title: 'Add a sound (or a note clip on instrument tracks) at the playhead' }, h('span', { class: 'ti' }, '🎵'), h('span', {}, 'Add sound')),
    snapBtn, gridSel,
    h('div', { class: 'zoom-grp' },
      h('button', { class: 'tool-btn icon-only', onclick: () => zoomBy(1 / 1.4), 'aria-label': 'Zoom out', title: 'Zoom out (−)' }, '−'),
      h('button', { class: 'tool-btn icon-only', onclick: () => zoomBy(1.4), 'aria-label': 'Zoom in', title: 'Zoom in (+)' }, '+')),
    h('button', { class: 'tool-btn', onclick: () => addMarker(), title: 'Add a marker at the playhead' }, h('span', { class: 'ti' }, '⚑'), h('span', {}, 'Marker')),
    h('div', { class: 'spacer' }),
    h('button', { class: 'tool-btn icon-only', onclick: () => svc.openHelp('arrange'), 'aria-label': 'Help' }, '?'));

  const rulerCanvas = h('canvas', { class: 'ruler-canvas' });
  const rulerPlayhead = h('div', { class: 'playhead ruler-ph' });
  const markersEl = h('div', { class: 'markers' });
  const ruler = h('div', { class: 'ruler', style: { height: RULER_H + 'px' } }, rulerCanvas, markersEl, rulerPlayhead);
  const heads = h('div', { class: 'heads' });
  const headsInner = h('div', { class: 'heads-inner' });
  heads.append(headsInner);
  const content = h('div', { class: 'lanes-content' });
  const lanesBg = h('div', { class: 'lanes-bg' });
  const loopShade = h('div', { class: 'loop-shade' });
  const playhead = h('div', { class: 'playhead' });
  const clipLayer = h('div', { class: 'clip-layer' });
  content.append(lanesBg, loopShade, clipLayer, playhead);
  const lanes = h('div', { class: 'lanes' }, content);
  const corner = h('div', { class: 'corner' }, h('span', { class: 'dim small' }, 'Bars'));
  const main = h('div', { class: 'arr-main' }, corner, ruler, heads, lanes);
  const inspector = h('div', { class: 'inspector hidden' });
  const el = h('section', { class: 'view arr-view', 'aria-label': 'Arrange' }, toolbar, main, inspector);

  /* ---------- helpers ---------- */
  const ppb = () => P().view.pxPerBeat;
  const bpb = () => T.beatsPerBar(P());
  function gridBeats() {
    const g = P().view.grid;
    if (g === 'bar') return bpb();
    if (g && g !== 'auto') return parseFloat(g);
    const px = ppb();
    if (px >= 160) return 0.25;
    if (px >= 80) return 0.5;
    if (px >= 24) return 1;
    if (px >= 8) return bpb();
    return bpb() * 4;
  }
  const snap = (beat, force) => (P().view.snap || force) ? T.snapBeat(beat, gridBeats()) : beat;
  const audioTracks = () => P().tracks;
  const totalBeats = () => Math.max(T.songEndBeat(P()) + bpb() * 8, (lanes.clientWidth || 800) / ppb() + bpb(), (P().loop.end || 0) + bpb() * 2);
  const xToBeat = clientX => (clientX - lanes.getBoundingClientRect().left + lanes.scrollLeft) / ppb();
  const yToTrack = clientY => Math.floor((clientY - lanes.getBoundingClientRect().top + lanes.scrollTop) / trackH());
  const sampleDur = clip => samples.get(clip.sampleId)?.duration || 0;

  /* ---------- rendering ---------- */
  function layout() {
    const w = Math.ceil(totalBeats() * ppb()), hgt = Math.max(audioTracks().length * trackH(), 1);
    content.style.width = w + 'px';
    content.style.height = hgt + 'px';
    headsInner.style.height = hgt + 'px';
    const bar = bpb() * ppb(), beat = ppb();
    const line = 'rgba(255,255,255,.10)', faint = 'rgba(255,255,255,.04)';
    const imgs = [`repeating-linear-gradient(90deg, ${line} 0 1px, transparent 1px ${bar}px)`];
    if (beat >= 10) imgs.push(`repeating-linear-gradient(90deg, ${faint} 0 1px, transparent 1px ${beat}px)`);
    imgs.push(`repeating-linear-gradient(180deg, transparent 0 ${trackH() - 1}px, rgba(255,255,255,.07) ${trackH() - 1}px ${trackH()}px)`);
    lanesBg.style.backgroundImage = imgs.join(',');
    const l = P().loop;
    loopShade.classList.toggle('hidden', !(l.end > l.start));
    loopShade.classList.toggle('off', !l.on);
    loopShade.style.left = l.start * ppb() + 'px';
    loopShade.style.width = (l.end - l.start) * ppb() + 'px';
    snapBtn.classList.toggle('on', !!P().view.snap);
    gridSel.value = P().view.grid || 'auto';
  }

  function renderHeads() {
    const sel = app.selection.trackId;
    headsInner.replaceChildren(...audioTracks().map((t, i) => {
      const m = h('button', { class: 'ms-btn' + (t.mute ? ' on mute' : ''), title: 'Mute', 'aria-pressed': t.mute, onclick: e => { e.stopPropagation(); app.edit('Mute', p => { p.tracks[i].mute = !p.tracks[i].mute; }, 'mix'); } }, 'M');
      const s = h('button', { class: 'ms-btn' + (t.solo ? ' on solo' : ''), title: 'Solo', 'aria-pressed': t.solo, onclick: e => { e.stopPropagation(); app.edit('Solo', p => { p.tracks[i].solo = !p.tracks[i].solo; }, 'mix'); } }, 'S');
      const head = h('div', { class: 'track-head' + (t.id === sel ? ' sel' : ''), style: { height: trackH() + 'px', '--tc': t.color }, dataset: { id: t.id } },
        h('div', { class: 'th-color' }),
        h('div', { class: 'th-main' },
          h('div', { class: 'th-name' }, t.frozen && t.frozen.sampleId ? h('span', { class: 'frozen-badge' + (freezeStale(P(), t) ? ' stale' : ''), title: freezeStale(P(), t) ? 'Frozen, but out of date: refreeze or unfreeze (track menu)' : 'Frozen: plays as audio to save CPU. Unfreeze in the track menu to edit.' }, '🧊') : null, t.type === 'instrument' ? KINDS[t.instrument.kind].icon + ' ' : '', t.name),
          h('div', { class: 'th-btns' }, m, s,
            h('button', { class: 'ms-btn add', title: 'Add sound', 'aria-label': 'Add sound to ' + t.name, onclick: e => { e.stopPropagation(); addToTrack(t.id); } }, '+'),
            h('button', { class: 'ms-btn', title: 'Track menu', 'aria-label': 'Track menu', onclick: e => { e.stopPropagation(); trackMenu(t.id); } }, '⋯'))));
      head.addEventListener('click', () => app.selectTrack(t.id));
      longPress(head, () => trackMenu(t.id));
      return head;
    }), audioTracks().length ? '' : h('div', { class: 'dim small pad' }, 'No tracks yet'));
  }

  function clipKey(c, t, i) {
    const data = c.kind === 'notes' ? JSON.stringify(c.notes) + c.contentLength : c.kind === 'pattern' ? c.pattern + JSON.stringify(t.instrument.patterns[c.pattern]) + (t.instrument.swing || 0) : '';
    return [c.start, c.length, c.offset, c.phase, c.rate, c.loop, c.reverse, c.fadeIn, c.fadeOut, c.gainDb, ppb(), i, t.color, c.name, trackH(), data].join('|');
  }

  function renderClips() {
    const seen = new Set();
    audioTracks().forEach((t, ti) => {
      for (const c of t.clips) {
        seen.add(c.id);
        let rec = st.clipEls.get(c.id);
        if (!rec) { rec = makeClipEl(c.id); st.clipEls.set(c.id, rec); clipLayer.append(rec.el); }
        const key = clipKey(c, t, ti);
        rec.el.classList.toggle('sel', app.selection.clips.has(c.id));
        if (rec.key === key) continue;
        rec.key = key;
        updateClipEl(rec, c, t, ti);
      }
    });
    for (const [id, rec] of st.clipEls) if (!seen.has(id)) { rec.el.remove(); st.clipEls.delete(id); }
  }

  function makeClipEl(id) {
    const canvas = h('canvas', { class: 'clip-wave' });
    const label = h('div', { class: 'clip-label' });
    const fadeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    fadeSvg.setAttribute('class', 'clip-fades'); fadeSvg.setAttribute('preserveAspectRatio', 'none');
    const fadeIn = h('div', { class: 'fade-h in', title: 'Drag to fade in' });
    const fadeOut = h('div', { class: 'fade-h out', title: 'Drag to fade out' });
    const edgeL = h('div', { class: 'clip-edge l', title: 'Drag to trim' });
    const edgeR = h('div', { class: 'clip-edge r', title: 'Drag to trim' });
    const el = h('div', { class: 'clip', dataset: { id } }, canvas, fadeSvg, label, edgeL, edgeR, fadeIn, fadeOut);
    longPress(el, () => clipMenu(id));
    return { el, canvas, label, fadeSvg, fadeIn, fadeOut, key: '' };
  }

  function updateClipEl(rec, c, t, ti) {
    if (t.type === 'instrument') return updateNoteClipEl(rec, c, t, ti);
    rec.el.classList.remove('notes');
    const s = samples.get(c.sampleId);
    const x = c.start * ppb(), w = Math.max(6, c.length * ppb()), y = ti * trackH() + 3, hh = trackH() - 6;
    Object.assign(rec.el.style, { left: x + 'px', width: w + 'px', top: y + 'px', height: hh + 'px', '--tc': t.color });
    rec.el.classList.toggle('missing', !s);
    rec.el.classList.toggle('looped', !!c.loop);
    const tagBits = [c.loop ? '🔁' : '', c.reverse ? '⇆' : '', Math.abs(c.gainDb) > 0.05 ? fmtDb(c.gainDb) : '', (c.rate || 1) !== 1 ? '×' + (+c.rate).toFixed(2) : ''].filter(Boolean).join(' ');
    rec.label.textContent = (c.name || (s ? s.name : 'Missing sound')) + (tagBits ? '  ' + tagBits : '');
    // waveform: visible source range
    rec.canvas.style.width = Math.min(w, 4000) + 'px';
    if (w > 4000) rec.canvas.style.width = '100%';
    if (s && s.peaks) {
      const spbS = T.spb(P()), rate = c.rate || 1, dur = s.duration;
      const a = (c.loop ? (c.offset || 0) + (c.phase || 0) : (c.offset || 0)) / dur;
      const b = a + (c.length * spbS * rate) / dur;
      requestAnimationFrame(() => drawPeaks(rec.canvas, s.peaks, 'rgba(255,255,255,.75)', c.reverse ? [1 - a, 1 - b] : [a, b], { loop: c.loop, gain: Math.min(4, Math.pow(10, (c.gainDb || 0) / 20)) }));
    }
    // fades
    const fi = Math.min(w, (c.fadeIn || 0) * ppb()), fo = Math.min(w, (c.fadeOut || 0) * ppb());
    rec.fadeSvg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    rec.fadeSvg.innerHTML = (fi > 0 ? `<polygon points="0,0 ${fi},0 0,${hh}" />` : '') + (fo > 0 ? `<polygon points="${w - fo},0 ${w},0 ${w},${hh}" />` : '');
    rec.fadeIn.style.left = fi + 'px';
    rec.fadeOut.style.left = (w - fo) + 'px';
  }

  /** Instrument clips: a mini view of the notes (or drum hits), repeated when looped. */
  function updateNoteClipEl(rec, c, t, ti) {
    const x = c.start * ppb(), w = Math.max(6, c.length * ppb()), y = ti * trackH() + 3, hh = trackH() - 6;
    Object.assign(rec.el.style, { left: x + 'px', width: w + 'px', top: y + 'px', height: hh + 'px', '--tc': t.color });
    rec.el.classList.remove('missing'); rec.el.classList.add('notes');
    rec.el.classList.toggle('looped', c.loop !== false);
    const L = contentLength(t, c);
    const count = c.kind === 'notes' ? c.notes.length : 0;
    rec.label.textContent = c.name || (c.kind === 'pattern' ? `Pattern ${c.pattern}` : (count ? `${count} note${count > 1 ? 's' : ''}` : 'Empty: tap to add notes'));
    rec.fadeSvg.innerHTML = '';
    rec.canvas.style.width = Math.min(w, 4000) + 'px';
    requestAnimationFrame(() => {
      const cv = rec.canvas, dpr = Math.min(2, devicePixelRatio || 1);
      const W = Math.max(1, Math.round(cv.clientWidth * dpr)), H = Math.max(1, Math.round(cv.clientHeight * dpr));
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d'); g.clearRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,255,255,.85)';
      const pxb = W / c.length, off = c.offset || 0, loop = c.loop !== false || c.kind === 'pattern';
      let items, lo, hi;
      if (c.kind === 'pattern') {
        const pat = t.instrument.patterns[c.pattern]; if (!pat) return;
        items = []; DRUM_PADS.forEach((pad, pi) => (pat.cells[pad.id] || []).forEach((cell, i) => { if (cell && cell.v) items.push({ pitch: pi, start: i * (pat.stepLen || 0.25), length: (pat.stepLen || 0.25) * 0.6, velocity: cell.v }); }));
        lo = -0.5; hi = DRUM_PADS.length - 0.5;
      } else {
        items = c.notes; if (!items.length) return;
        lo = Math.min(...items.map(n => n.pitch)) - 1; hi = Math.max(...items.map(n => n.pitch)) + 1;
      }
      const rowH = Math.max(1.5 * dpr, Math.min(6 * dpr, H / Math.max(1, hi - lo)));
      const kMax = loop ? Math.ceil((c.length + off) / L) : 0, kMin = loop ? Math.floor(off / L) : 0;
      for (let k = kMin; k <= kMax; k++) for (const n of items) {
        if (loop && n.start >= L) continue;
        const b = k * L + n.start - off;
        if (b + n.length < 0 || b > c.length) continue;
        const yy = H - ((n.pitch - lo) / (hi - lo)) * H - rowH / 2;
        g.globalAlpha = 0.4 + 0.6 * (n.velocity ?? 0.8);
        g.fillRect(Math.max(0, b * pxb), yy, Math.max(1.5, n.length * pxb), rowH);
      }
      g.globalAlpha = 1;
      if (loop && L < c.length) { g.fillStyle = 'rgba(255,255,255,.35)'; for (let k = 1; k * L - off < c.length; k++) if (k * L - off > 0) g.fillRect((k * L - off) * pxb, 0, 1, H); }
    });
  }

  function drawRuler() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const wCss = ruler.clientWidth, hCss = RULER_H;
    rulerCanvas.width = Math.round(wCss * dpr); rulerCanvas.height = Math.round(hCss * dpr);
    rulerCanvas.style.width = wCss + 'px'; rulerCanvas.style.height = hCss + 'px';
    const g = rulerCanvas.getContext('2d');
    g.scale(dpr, dpr);
    g.clearRect(0, 0, wCss, hCss);
    const sx = lanes.scrollLeft, px = ppb(), perBar = bpb();
    const css = getComputedStyle(document.documentElement);
    // loop band
    const l = P().loop;
    g.fillStyle = 'rgba(255,255,255,.04)'; g.fillRect(0, 0, wCss, LOOP_H);
    if (l.end > l.start) {
      g.fillStyle = l.on ? (css.getPropertyValue('--warn').trim() || '#ffb547') : 'rgba(255,181,71,.35)';
      g.globalAlpha = l.on ? 0.85 : 0.5;
      g.fillRect(l.start * px - sx, 2, (l.end - l.start) * px, LOOP_H - 4);
      g.globalAlpha = 1;
      g.fillStyle = '#12131a'; g.font = '600 10px system-ui';
      if ((l.end - l.start) * px > 40) g.fillText('LOOP', l.start * px - sx + 6, 12);
    }
    // bar numbers
    const firstBar = Math.floor(sx / (perBar * px)), lastBar = Math.ceil((sx + wCss) / (perBar * px));
    const labelEvery = perBar * px < 28 ? Math.ceil(28 / (perBar * px)) : 1;
    g.font = '11px system-ui';
    for (let bar = firstBar; bar <= lastBar; bar++) {
      const x = bar * perBar * px - sx;
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.fillRect(Math.round(x), LOOP_H, 1, hCss - LOOP_H);
      if (bar % labelEvery === 0) { g.fillStyle = 'rgba(236,238,246,.85)'; g.fillText(String(bar + 1), x + 4, LOOP_H + 14); }
      if (px >= 12) for (let b = 1; b < perBar; b++) { g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(Math.round(x + b * px), hCss - 8, 1, 8); }
    }
    // markers (DOM so they can be tapped)
    markersEl.replaceChildren(...P().markers.map(m => {
      const mk = h('button', { class: 'marker', style: { left: (m.beat * px - sx) + 'px' }, title: m.name }, m.name);
      mk.addEventListener('click', e => { e.stopPropagation(); svc.transport.seek(T.beatToSec(P(), m.beat)); });
      longPress(mk, () => markerMenu(m.id));
      return mk;
    }));
  }

  function renderInspector(force = false) {
    const ids = [...app.selection.clips].filter(id => app.findClip(id));
    const selKey = ids.join(',') + '|' + svc.settings.mode;
    // keep the inspector (and keyboard focus on its sliders) while it is being used
    if (!force && ids.length && selKey === st.inspKey && inspector.contains(document.activeElement)) return;
    st.inspKey = selKey;
    if (!ids.length) { inspector.classList.add('hidden'); inspector.replaceChildren(); return; }
    inspector.classList.remove('hidden');
    const { clip: c, track: ct } = app.findClip(ids[0]);
    if (ct.type === 'instrument') { renderNoteInspector(ids, c, ct); return; }
    const s = samples.get(c.sampleId);
    const advanced = svc.settings.mode === 'advanced';
    const multi = ids.length > 1;
    const slider = (label, min, max, step, value, fmt, apply, gestureLabel) => {
      const out = h('span', { class: 'val' }, fmt(value));
      const inp = h('input', { type: 'range', min, max, step, value, 'aria-label': label });
      inp.addEventListener('input', () => {
        const v = +inp.value; out.textContent = fmt(v);
        app.begin(gestureLabel);
        app.live(p => { for (const id of ids) { const f = findIn(p, id); if (f) apply(f, v); } });
      });
      inp.addEventListener('change', () => app.end());
      return h('label', { class: 'insp-ctl' }, h('span', { class: 'lbl' }, label), inp, out);
    };
    const beatsFmt = v => v <= 0 ? 'off' : (v < 1 ? v.toFixed(2) : v.toFixed(1)) + ' beat' + (v === 1 ? '' : 's');
    inspector.replaceChildren(...[
      h('div', { class: 'insp-title' }, h('span', { class: 'sw', style: { background: app.findClip(ids[0]).track.color } }), multi ? `${ids.length} clips` : (c.name || s?.name || 'Clip')),
      slider('Gain', -24, 12, 0.5, c.gainDb, fmtDb, (f, v) => { f.gainDb = v; }, 'Clip gain'),
      slider('Fade in', 0, Math.max(0.25, Math.min(c.length, 16)), 0.0625, c.fadeIn, beatsFmt, (f, v) => { f.fadeIn = Math.min(v, f.length - (f.fadeOut || 0)); }, 'Fade in'),
      slider('Fade out', 0, Math.max(0.25, Math.min(c.length, 16)), 0.0625, c.fadeOut, beatsFmt, (f, v) => { f.fadeOut = Math.min(v, f.length - (f.fadeIn || 0)); }, 'Fade out'),
      advanced ? slider('Speed', 0.25, 4, 0.01, c.rate || 1, v => '×' + v.toFixed(2), (f, v) => { f.rate = v; }, 'Clip speed') : null,
      h('div', { class: 'insp-btns' },
        h('button', { class: 'chip' + (c.loop ? ' on' : ''), title: 'Repeat the sound to fill the clip', onclick: () => app.edit('Loop clip', p => { for (const id of ids) { const f = findIn(p, id); if (f) { f.loop = !c.loop; f.phase = 0; } } }) }, '🔁 Loop'),
        h('button', { class: 'chip' + (c.reverse ? ' on' : ''), onclick: () => app.edit('Reverse', p => { for (const id of ids) { const f = findIn(p, id); if (f) f.reverse = !c.reverse; } }) }, '⇆ Reverse'),
        h('button', { class: 'chip', title: 'Split at playhead (S)', onclick: () => splitAtPlayhead() }, '✂ Split'),
        h('button', { class: 'chip', title: 'Duplicate (Ctrl+D)', onclick: () => duplicateSelection() }, '⧉ Copy'),
        h('button', { class: 'chip', onclick: () => openEditor(c.sampleId), title: 'Edit the audio' }, '✂ Edit'),
        h('button', { class: 'chip', onclick: () => clipMenu(ids[0]) }, '⋯ More'),
        h('button', { class: 'chip danger', title: 'Delete (Del)', onclick: () => deleteSelection() }, '🗑')),
      !multi && c.takes && c.takes.length > 1 ? h('div', { class: 'insp-btns' }, h('span', { class: 'small dim' }, 'Takes'),
        ...c.takes.map((tid, k) => h('button', { class: 'chip' + (c.sampleId === tid ? ' on' : ''), title: (c.comps || []).includes(tid) ? 'Use this comp' : 'Use take ' + (k + 1), onclick: () => app.edit('Choose take', p => { const f = findIn(p, c.id); f.sampleId = tid; f.name = f.name ? f.name.replace(/(take \d+|comp \d+)/, (c.comps || []).includes(tid) ? 'comp' : 'take ' + (k + 1)) : f.name; }) }, (c.comps || []).includes(tid) ? '★' + ((c.comps || []).indexOf(tid) + 1) : String(k + 1))),
        h('button', { class: 'chip', title: 'Hear this take', onclick: () => engine.previewSample(c.sampleId) }, '▶'),
        h('button', { class: 'chip', title: 'Build one take from the best parts of each', onclick: () => openComp(c.id) }, '✂ Comp')) : null,
      advanced && !multi ? h('div', { class: 'dim small insp-adv' }, `Start ${fmtBBT(c.start, bpb())} · length ${c.length.toFixed(2)} beats · offset ${(c.offset || 0).toFixed(3)} s`) : null,
    ].filter(Boolean));
  }

  function renderNoteInspector(ids, c, t) {
    const multi = ids.length > 1;
    const pats = c.kind === 'pattern' ? Object.keys(t.instrument.patterns) : [];
    inspector.replaceChildren(...[
      h('div', { class: 'insp-title' }, h('span', { class: 'sw', style: { background: t.color } }), multi ? `${ids.length} clips` : (c.name || (c.kind === 'pattern' ? 'Drum pattern' : 'Note clip'))),
      h('button', { class: 'chip on', onclick: () => svc.showView('keys') }, c.kind === 'pattern' ? '🥁 Edit pattern' : '🎹 Edit notes'),
      c.kind === 'pattern' && !multi ? h('div', { class: 'seg' }, pats.map(n => h('button', { class: 'seg-btn' + (n === c.pattern ? ' on' : ''), onclick: () => app.edit('Choose pattern', p => { findIn(p, c.id).pattern = n; }) }, n))) : null,
      c.kind === 'notes' ? h('button', { class: 'chip' + (c.loop !== false ? ' on' : ''), title: 'Repeat the notes to fill the clip', onclick: () => app.edit('Loop clip', p => { for (const id of ids) { const f = findIn(p, id); if (f && f.kind === 'notes') f.loop = c.loop === false; } }) }, '🔁 Loop') : null,
      h('div', { class: 'insp-btns' },
        h('button', { class: 'chip', title: 'Split at playhead (S)', onclick: () => splitAtPlayhead() }, '✂ Split'),
        h('button', { class: 'chip', title: 'Duplicate (Ctrl+D)', onclick: () => duplicateSelection() }, '⧉ Copy'),
        h('button', { class: 'chip', onclick: () => clipMenu(ids[0]) }, '⋯ More'),
        h('button', { class: 'chip danger', title: 'Delete (Del)', onclick: () => deleteSelection() }, '🗑')),
    ].filter(Boolean));
  }

  function findIn(p, id) { for (const t of p.tracks) { const c = t.clips.find(c => c.id === id); if (c) return c; } return null; }

  function renderAll() {
    layout(); renderHeads(); renderClips(); drawRuler(); renderInspector();
  }

  /* ---------- scroll sync & zoom ---------- */
  lanes.addEventListener('scroll', () => {
    headsInner.style.transform = `translateY(${-lanes.scrollTop}px)`;
    if (!st.rulerQueued) { st.rulerQueued = true; requestAnimationFrame(() => { st.rulerQueued = false; drawRuler(); }); }
    if (!st.programmaticScroll) st.follow = false;
    st.programmaticScroll = false;
    P().view.scrollX = lanes.scrollLeft;
  }, { passive: true });

  function setZoom(newPpb, anchorClientX) {
    newPpb = clamp(newPpb, MIN_PPB, MAX_PPB);
    const rect = lanes.getBoundingClientRect();
    const ax = anchorClientX ?? (rect.left + rect.width / 2);
    const beatAtAnchor = (ax - rect.left + lanes.scrollLeft) / ppb();
    P().view.pxPerBeat = newPpb; // view state: not an undo step
    renderAll();
    st.programmaticScroll = true;
    lanes.scrollLeft = Math.max(0, beatAtAnchor * newPpb - (ax - rect.left));
  }
  const zoomBy = f => setZoom(ppb() * f);

  lanes.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(ppb() * Math.exp(-e.deltaY * 0.0025), e.clientX); }
  }, { passive: false });

  // pinch zoom (touch events, so it works while the browser handles one-finger panning)
  let pinch = null;
  lanes.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      const [a, b] = e.touches;
      pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), ppb: ppb(), x: (a.clientX + b.clientX) / 2 };
      cancelDrag();
    }
  }, { passive: true });
  lanes.addEventListener('touchmove', e => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      const [a, b] = e.touches;
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      setZoom(pinch.ppb * d / pinch.d, pinch.x);
    }
  }, { passive: false });
  lanes.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });

  /* ---------- clip gestures ---------- */
  let drag = null;
  function cancelDrag() { if (drag) { drag = null; app.end(); } }

  clipLayer.addEventListener('pointerdown', e => {
    if (pinch || e.button > 0) return;
    const clipEl = e.target.closest('.clip');
    if (!clipEl) return;
    const id = clipEl.dataset.id;
    const found = app.findClip(id);
    if (!found) return;
    e.stopPropagation();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (additive) {
      if (app.selection.clips.has(id)) app.selection.clips.delete(id); else app.selection.clips.add(id);
      app.emit('selection');
      return;
    }
    if (!app.selection.clips.has(id)) app.selectClips([id]);
    else app.selectTrack(found.track.id);
    const cls = e.target.classList;
    const mode = cls.contains('clip-edge') ? (cls.contains('l') ? 'trimL' : 'trimR') : cls.contains('fade-h') ? (cls.contains('in') ? 'fadeIn' : 'fadeOut') : 'move';
    const ids = mode === 'move' ? [...app.selection.clips] : [id];
    const orig = ids.map(cid => { const f = app.findClip(cid); return { id: cid, clip: { ...f.clip }, trackIndex: P().tracks.indexOf(f.track) }; });
    drag = { mode, id, ids, orig, startX: e.clientX, startY: e.clientY, startBeat: xToBeat(e.clientX), startTrack: yToTrack(e.clientY), moved: false, pointerId: e.pointerId };
    try { clipEl.setPointerCapture(e.pointerId); } catch (err) {}
  });

  clipLayer.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      app.begin({ move: 'Move clip', trimL: 'Trim clip', trimR: 'Trim clip', fadeIn: 'Fade in', fadeOut: 'Fade out' }[drag.mode]);
    }
    const dBeat = xToBeat(e.clientX) - drag.startBeat;
    const spbS = T.spb(P());
    app.live(p => {
      if (drag.mode === 'move') {
        const dTrack = clamp(yToTrack(e.clientY), 0, p.tracks.length - 1) - drag.startTrack;
        const lead = drag.orig.find(o => o.id === drag.id);
        let newLeadStart = Math.max(0, snap(lead.clip.start + dBeat));
        const delta = newLeadStart - lead.clip.start;
        const minStart = Math.min(...drag.orig.map(o => o.clip.start));
        const d = Math.max(-minStart, delta);
        const sort = t => t.type === 'audio' ? 'audio' : (t.instrument.kind === 'drums' ? 'drums' : 'notes');
        const canMoveTracks = drag.orig.every(o => o.trackIndex + dTrack >= 0 && o.trackIndex + dTrack < p.tracks.length &&
          sort(p.tracks[o.trackIndex + dTrack]) === sort(p.tracks[o.trackIndex])); // clips only move to the same kind of track
        for (const o of drag.orig) {
          const ti = canMoveTracks ? o.trackIndex + dTrack : o.trackIndex;
          // remove from current track, add to target
          for (const t of p.tracks) { const i = t.clips.findIndex(c => c.id === o.id); if (i >= 0) t.clips.splice(i, 1); }
          p.tracks[ti].clips.push({ ...o.clip, start: o.clip.start + d });
        }
      } else {
        const c = findIn(p, drag.id), o = drag.orig[0].clip, dur = sampleDur(o), rate = o.rate || 1;
        const minLen = Math.min(gridBeats(), 0.25);
        if (drag.mode === 'trimR') {
          let end = snap(o.start + o.length + dBeat);
          end = Math.max(o.start + minLen, end);
          if (!o.kind && !o.loop && dur) end = Math.min(end, o.start + ((dur - (o.offset || 0)) / rate) / spbS);
          c.length = end - o.start;
          c.fadeOut = Math.min(c.fadeOut || 0, c.length - (c.fadeIn || 0));
        } else if (drag.mode === 'trimL' && o.kind) {
          const end = o.start + o.length;
          let start = Math.max(0, Math.min(snap(o.start + dBeat), end - minLen));
          const looped = o.kind === 'pattern' || o.loop !== false;
          if (!looped) start = Math.max(start, o.start - (o.offset || 0));
          c.start = start; c.length = end - start; c.offset = (o.offset || 0) + (start - o.start);
        } else if (drag.mode === 'trimL') {
          const end = o.start + o.length;
          let start = snap(o.start + dBeat);
          start = Math.min(start, end - minLen);
          if (!o.loop) start = Math.max(start, o.start - (o.offset || 0) / rate / spbS); // can't reveal before the file start
          start = Math.max(0, start);
          const shiftSec = (start - o.start) * spbS * rate;
          c.start = start; c.length = end - start;
          if (o.loop) { const loopLen = Math.max(0.005, dur - (o.offset || 0)); c.phase = (((o.phase || 0) + shiftSec) % loopLen + loopLen) % loopLen; }
          else c.offset = Math.max(0, (o.offset || 0) + shiftSec);
          c.fadeIn = Math.min(c.fadeIn || 0, c.length);
        } else if (drag.mode === 'fadeIn') {
          c.fadeIn = clamp((o.fadeIn || 0) + dBeat, 0, o.length - (o.fadeOut || 0));
        } else if (drag.mode === 'fadeOut') {
          c.fadeOut = clamp((o.fadeOut || 0) - dBeat, 0, o.length - (o.fadeIn || 0));
        }
      }
    });
  });

  const endDrag = e => {
    if (!drag || (e && e.pointerId !== drag.pointerId)) return;
    const wasMoved = drag.moved;
    drag = null;
    if (wasMoved) app.end();
  };
  clipLayer.addEventListener('pointerup', endDrag);
  clipLayer.addEventListener('pointercancel', endDrag);
  clipLayer.addEventListener('dblclick', e => {
    const c = e.target.closest('.clip'); if (!c) return;
    const f = app.findClip(c.dataset.id);
    if (f && f.track.type === 'instrument') { app.selectClips([c.dataset.id]); svc.showView('keys'); } else clipMenu(c.dataset.id);
  });

  // tap empty lane: select track, deselect clips, move playhead
  content.addEventListener('click', e => {
    if (e.target.closest('.clip')) return;
    app.clearSelection();
    const ti = yToTrack(e.clientY);
    if (P().tracks[ti]) app.selectTrack(P().tracks[ti].id);
    svc.transport.seek(T.beatToSec(P(), Math.max(0, snap(xToBeat(e.clientX)))));
  });

  /* ---------- ruler gestures: seek / scrub, loop band ---------- */
  let rdrag = null;
  ruler.addEventListener('pointerdown', e => {
    if (e.target.closest('.marker')) return;
    const r = ruler.getBoundingClientRect();
    const y = e.clientY - r.top;
    const beat = Math.max(0, (e.clientX - r.left + lanes.scrollLeft) / ppb());
    ruler.setPointerCapture(e.pointerId);
    if (y < LOOP_H + 2) {
      const l = P().loop, edgeTol = 10 / ppb();
      let mode = 'new';
      if (l.on && l.end > l.start) {
        if (Math.abs(beat - l.start) < edgeTol) mode = 'start';
        else if (Math.abs(beat - l.end) < edgeTol) mode = 'end';
        else if (beat > l.start && beat < l.end) mode = 'move';
      }
      app.begin('Loop region');
      rdrag = { kind: 'loop', mode, beat0: beat, orig: { ...l }, moved: false };
    } else {
      rdrag = { kind: 'seek' };
      svc.transport.seek(T.beatToSec(P(), snap(beat)));
    }
  });
  ruler.addEventListener('pointermove', e => {
    if (!rdrag) return;
    const r = ruler.getBoundingClientRect();
    const beat = Math.max(0, (e.clientX - r.left + lanes.scrollLeft) / ppb());
    if (rdrag.kind === 'seek') { svc.transport.seek(T.beatToSec(P(), snap(beat))); return; }
    const g = Math.max(gridBeats(), 0.25);
    const o = rdrag.orig, sb = b => Math.max(0, T.snapBeat(b, g));
    if (Math.abs(beat - rdrag.beat0) * ppb() > 4) rdrag.moved = true;
    if (!rdrag.moved) return;
    app.live(p => {
      const l = p.loop;
      if (rdrag.mode === 'new') { const a = sb(Math.min(rdrag.beat0, beat)), b = sb(Math.max(rdrag.beat0, beat)); l.start = a; l.end = Math.max(a + g, b); l.on = true; }
      else if (rdrag.mode === 'start') { l.start = Math.min(sb(beat), o.end - g); l.on = true; }
      else if (rdrag.mode === 'end') { l.end = Math.max(sb(beat), o.start + g); l.on = true; }
      else { const d = sb(o.start + beat - rdrag.beat0) - o.start; const dd = Math.max(-o.start, d); l.start = o.start + dd; l.end = o.end + dd; }
    }, 'loop');
  });
  const endR = () => {
    if (!rdrag) return;
    if (rdrag.kind === 'loop') {
      if (!rdrag.moved && rdrag.mode !== 'new') { app.end(); app.edit('Loop on/off', p => { p.loop.on = !p.loop.on; }, 'loop'); }
      else app.end('loop');
    }
    rdrag = null;
  };
  ruler.addEventListener('pointerup', endR);
  ruler.addEventListener('pointercancel', endR);

  /* ---------- actions ---------- */
  function addTrackMenu() {
    const pre = builtInPresets();
    const addInst = preset => {
      if (!preset) return;
      app.edit('Add instrument track', p => {
        const t = newTrack(p, 'instrument', preset.kind === 'drums' ? 'Drums' : preset.category, instrumentFromPreset(preset));
        p.tracks.push(t); app.selection.trackId = t.id;
      });
      requestAnimationFrame(() => { lanes.scrollTop = lanes.scrollHeight; });
    };
    menuSheet('Add a track', [
      { icon: '🎵', label: 'Audio track', hint: 'for samples and recordings', action: () => addTrack() },
      { icon: '🎛️', label: 'Synth track', hint: pre.synth[0] ? 'starts as ' + pre.synth[0].name + '; change it in Keys' : '', action: () => addInst(pre.synth[0]) },
      { icon: '🥁', label: 'Drum machine track', action: () => addInst(pre.drums[0]) },
      { icon: '🎚️', label: 'Sampler track', action: () => addInst(pre.sampler[0]) },
      { icon: '🔔', label: 'FM synth track', hint: 'bells, electric piano, metallic sounds', action: () => addInst((pre.fm || [])[0]) },
    ]);
  }

  /** "+" on a track: a sound for audio tracks, an empty clip for instrument tracks. */
  function addToTrack(trackId) {
    const t = app.track(trackId);
    if (!t || t.type !== 'instrument') { pickSampleFor(trackId); return; }
    const start = Math.max(0, snap(svc.transport.positionBeat, true));
    const b = bpb();
    const clip = newNoteClip(t, Math.floor(start / b) * b, b * 4);
    app.edit('New clip', p => { p.tracks.find(x => x.id === t.id).clips.push(clip); });
    app.selectClips([clip.id]);
    toast(clip.kind === 'pattern' ? 'Empty pattern added. Tap "Edit pattern" to add drum hits.' : 'Empty clip added. Tap "Edit notes" to play or draw notes.', { ms: 3000 });
  }

  function addTrack() {
    app.edit('Add track', p => { const t = newTrack(p, 'audio'); p.tracks.push(t); app.selection.trackId = t.id; });
    requestAnimationFrame(() => { lanes.scrollTop = lanes.scrollHeight; });
  }

  function trackMenu(id) {
    const t = app.track(id); if (!t) return;
    const i = P().tracks.indexOf(t);
    menuSheet(t.name, [
      { icon: '🎵', label: 'Add sound here', action: () => pickSampleFor(id) },
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename track', value: t.name }); if (n) app.edit('Rename track', p => { p.tracks[i].name = n; }, 'meta'); } },
      { icon: '🎨', label: 'Colour', action: () => colourPicker(id) },
      { icon: '🎛', label: 'Effects & sends', action: () => openFxRack(id) },
      { icon: '📈', label: 'Automation', action: () => openAutomation(id) },
      t.frozen && t.frozen.sampleId
        ? { icon: '🔥', label: 'Unfreeze', hint: freezeStale(P(), t) ? 'out of date: unfreeze to hear your edits' : 'play live again so you can edit it', action: () => unfreezeTrack(id) }
        : { icon: '🧊', label: 'Freeze track', hint: 'render to audio to save CPU on a busy phone', disabled: !t.clips.length, action: () => freezeTrack(id) },
      t.frozen && t.frozen.sampleId && freezeStale(P(), t) ? { icon: '♻', label: 'Refreeze', hint: 'render again with your latest edits', action: () => freezeTrack(id) } : null,
      { icon: '⬆️', label: 'Move up', disabled: i === 0, action: () => app.edit('Move track', p => { const [x] = p.tracks.splice(i, 1); p.tracks.splice(i - 1, 0, x); }) },
      { icon: '⬇️', label: 'Move down', disabled: i === P().tracks.length - 1, action: () => app.edit('Move track', p => { const [x] = p.tracks.splice(i, 1); p.tracks.splice(i + 1, 0, x); }) },
      { icon: '⧉', label: 'Duplicate track', action: () => app.edit('Duplicate track', p => { const c = JSON.parse(JSON.stringify(p.tracks[i])); c.id = uid(); c.name += ' copy'; c.clips.forEach(x => { x.id = uid(); }); p.tracks.splice(i + 1, 0, c); }) },
      { separator: true },
      { icon: '🗑', label: 'Delete track', danger: true, action: async () => {
        if (t.clips.length && !(await confirmSheet({ title: 'Delete track?', message: `"${t.name}" has ${t.clips.length} clip(s). You can undo this.`, confirmLabel: 'Delete', danger: true }))) return;
        app.edit('Delete track', p => { p.tracks.splice(i, 1); });
      } },
    ]);
  }

  function colourPicker(id) {
    const i = P().tracks.findIndex(t => t.id === id);
    const s = sheet({ title: 'Track colour', body: h('div', { class: 'swatches' }, TRACK_COLOURS.map(c => h('button', { class: 'swatch', style: { background: c }, 'aria-label': c, onclick: () => { app.edit('Track colour', p => { p.tracks[i].color = c; }, 'meta'); s.close(); } }))) });
  }

  function clipMenu(id) {
    const f = app.findClip(id); if (!f) return;
    if (!app.selection.clips.has(id)) app.selectClips([id]);
    const c = f.clip;
    if (f.track.type === 'instrument') {
      menuSheet(c.name || (c.kind === 'pattern' ? 'Pattern ' + c.pattern : 'Note clip'), [
        { icon: '🎹', label: c.kind === 'pattern' ? 'Edit pattern' : 'Edit notes', action: () => svc.showView('keys') },
        { icon: '✂', label: 'Split at playhead', hint: 'S', action: () => splitAtPlayhead() },
        { icon: '⧉', label: 'Duplicate', hint: 'Ctrl+D', action: () => duplicateSelection() },
        { icon: '🔂', label: 'Repeat 4 times', action: () => repeatClip(id, 4) },
        c.kind === 'notes' ? { icon: '🔁', label: c.loop !== false ? 'Stop looping the notes' : 'Loop the notes to fill the clip', action: () => app.edit('Loop clip', p => { const x = findIn(p, id); x.loop = c.loop === false; }) } : null,
        c.kind === 'pattern' ? { icon: '✨', label: 'Make unique', hint: 'copy the pattern so edits only change this clip', action: () => app.edit('Make unique', p => {
          const t = p.tracks.find(x => x.id === f.track.id), x = findIn(p, id);
          const next = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(l => !t.instrument.patterns[l]);
          if (next) { t.instrument.patterns[next] = JSON.parse(JSON.stringify(t.instrument.patterns[x.pattern])); x.pattern = next; }
        }) } : null,
        { icon: '✏️', label: 'Rename clip', action: async () => { const n = await promptSheet({ title: 'Rename clip', value: c.name || '' }); if (n != null) app.edit('Rename clip', p => { findIn(p, id).name = n; }, 'meta'); } },
        { separator: true },
        { icon: '🗑', label: 'Delete', hint: 'Del', danger: true, action: () => deleteSelection() },
      ]);
      return;
    }
    menuSheet(c.name || samples.get(c.sampleId)?.name || 'Clip', [
      { icon: '✂', label: 'Split at playhead', hint: 'S', action: () => splitAtPlayhead() },
      { icon: '⧉', label: 'Duplicate', hint: 'Ctrl+D', action: () => duplicateSelection() },
      { icon: '🔂', label: 'Repeat 4 times', action: () => repeatClip(id, 4) },
      { icon: '🔁', label: c.loop ? 'Stop looping the sound' : 'Loop the sound to fill the clip', action: () => app.edit('Loop clip', p => { const x = findIn(p, id); x.loop = !x.loop; x.phase = 0; }) },
      { icon: '⇆', label: c.reverse ? 'Play forwards' : 'Reverse', action: () => app.edit('Reverse', p => { findIn(p, id).reverse = !c.reverse; }) },
      { icon: '✏️', label: 'Rename clip', action: async () => { const n = await promptSheet({ title: 'Rename clip', value: c.name || samples.get(c.sampleId)?.name || '' }); if (n != null) app.edit('Rename clip', p => { findIn(p, id).name = n; }, 'meta'); } },
      { icon: '↺', label: 'Reset gain and fades', action: () => app.edit('Reset clip', p => { const x = findIn(p, id); x.gainDb = 0; x.fadeIn = 0; x.fadeOut = 0; x.rate = 1; }) },
      { icon: '✂', label: 'Edit the audio', hint: 'trim, normalise, loop tool, slice…', action: () => openEditor(c.sampleId) },
      { icon: '🎧', label: 'Show sound in Library', action: () => svc.showView('library') },
      { separator: true },
      { icon: '🗑', label: 'Delete', hint: 'Del', danger: true, action: () => deleteSelection() },
    ]);
  }

  function repeatClip(id, n) {
    app.edit('Repeat clip', p => {
      for (const t of p.tracks) {
        const c = t.clips.find(x => x.id === id);
        if (c) for (let k = 1; k <= n; k++) t.clips.push({ ...JSON.parse(JSON.stringify(c)), id: uid(), start: c.start + c.length * k });
      }
    });
  }

  function splitAtPlayhead() {
    const beat = svc.transport.positionBeat;
    const spbS = T.spb(P());
    let targets = [...app.selection.clips];
    if (!targets.length && app.selection.trackId) {
      const t = app.track(app.selection.trackId);
      targets = t ? t.clips.filter(c => beat > c.start && beat < c.start + c.length).map(c => c.id) : [];
    }
    let count = 0;
    const newSel = [];
    app.edit('Split clip', p => {
      for (const t of p.tracks) {
        for (const id of targets) {
          const i = t.clips.findIndex(c => c.id === id);
          if (i < 0) continue;
          const parts = t.type === 'instrument' ? splitNoteClip(t.clips[i], beat, uid) : T.splitClip(t.clips[i], beat, spbS, sampleDur(t.clips[i]), uid);
          if (!parts) continue;
          t.clips.splice(i, 1, ...parts); count++; newSel.push(parts[1].id);
        }
      }
    });
    if (count) app.selectClips(newSel); else toast('Put the playhead over a clip to split it');
  }

  function duplicateSelection() {
    const ids = [...app.selection.clips];
    if (!ids.length) { toast('Select a clip first'); return; }
    const found = ids.map(id => app.findClip(id)).filter(Boolean);
    const minS = Math.min(...found.map(f => f.clip.start)), maxE = Math.max(...found.map(f => f.clip.start + f.clip.length));
    const shift = maxE - minS;
    const newIds = [];
    app.edit('Duplicate', p => {
      for (const f of found) {
        const t = p.tracks.find(x => x.id === f.track.id);
        const c = { ...JSON.parse(JSON.stringify(f.clip)), id: uid(), start: f.clip.start + shift };
        t.clips.push(c); newIds.push(c.id);
      }
    });
    app.selectClips(newIds);
  }

  function deleteSelection() {
    const ids = new Set(app.selection.clips);
    if (!ids.size) return false;
    app.edit(ids.size > 1 ? 'Delete clips' : 'Delete clip', p => { for (const t of p.tracks) t.clips = t.clips.filter(c => !ids.has(c.id)); });
    app.clearSelection();
    return true;
  }

  function addMarker() {
    const beat = snap(svc.transport.positionBeat, true);
    const name = MARKER_NAMES[P().markers.length % MARKER_NAMES.length];
    app.edit('Add marker', p => { p.markers.push({ id: uid(), name, beat }); p.markers.sort((a, b) => a.beat - b.beat); }, 'meta');
    toast(`Marker "${name}" added at bar ${Math.floor(beat / bpb()) + 1}. Long-press it to rename.`);
  }

  function markerMenu(id) {
    const m = P().markers.find(x => x.id === id); if (!m) return;
    menuSheet('Marker: ' + m.name, [
      { icon: '▶', label: 'Go to marker', action: () => svc.transport.seek(T.beatToSec(P(), m.beat)) },
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename marker', value: m.name }); if (n) app.edit('Rename marker', p => { p.markers.find(x => x.id === id).name = n; }, 'meta'); } },
      { icon: '📍', label: 'Move to playhead', action: () => app.edit('Move marker', p => { p.markers.find(x => x.id === id).beat = snap(svc.transport.positionBeat, true); p.markers.sort((a, b) => a.beat - b.beat); }, 'meta') },
      { icon: '🗑', label: 'Delete marker', danger: true, action: () => app.edit('Delete marker', p => { p.markers = p.markers.filter(x => x.id !== id); }, 'meta') },
    ]);
  }

  function pickSampleFor(trackId) {
    const list = h('div', { class: 'pick-list' });
    const q = h('input', { class: 'field', type: 'search', placeholder: 'Search sounds…', autofocus: true });
    const render = () => {
      const term = q.value.toLowerCase();
      const arr = samples.all().filter(s => s.origin !== 'block').filter(s => !term || s.name.toLowerCase().includes(term) || (s.tags || []).some(t => t.includes(term)))
        .sort((a, b) => (b.favourite - a.favourite) || (b.created - a.created));
      list.replaceChildren(...arr.map(s => h('button', { class: 'pick-item', onclick: () => { addSample(s.id, trackId); sh.close(); } },
        h('span', {}, (s.favourite ? '★ ' : '') + s.name), h('span', { class: 'dim small' }, `${s.duration.toFixed(1)} s`))),
        arr.length ? '' : h('p', { class: 'dim' }, samples.all().length ? 'No match' : 'Your library is empty. Import sounds in the Library first.'));
    };
    q.oninput = render;
    const sh = sheet({ title: 'Add a sound at the playhead', body: [q, list] });
    render();
  }

  /** Insert a sample as a clip at the playhead on a track (creates a track if there is none). */
  function addSample(sampleId, trackId) {
    const s = samples.get(sampleId);
    if (!s) return;
    let tid = trackId && app.track(trackId) ? trackId : app.selection.trackId;
    if (!app.track(tid) || app.track(tid).type !== 'audio') { const a = P().tracks.find(x => x.type === 'audio'); tid = a ? a.id : null; }
    const start = Math.max(0, snap(svc.transport.positionBeat, true));
    const spbS = T.spb(P());
    const lengthBeats = s.duration / spbS;
    const clip = { id: uid(), sampleId, start, length: lengthBeats, offset: 0, phase: 0, gainDb: 0, fadeIn: 0, fadeOut: 0, rate: 1, loop: false, reverse: false };
    let trackName = '';
    app.edit('Add clip', p => {
      let t = p.tracks.find(x => x.id === tid);
      if (!t) { t = newTrack(p, 'audio'); p.tracks.push(t); }
      t.clips.push(clip); trackName = t.name; tid = t.id;
    });
    app.selectClips([clip.id]);
    return { trackName, start };
  }

  /* ---------- per-frame playhead ---------- */
  function frame() {
    if (!el.isConnected) return;
    const beat = svc.transport.positionBeat;
    const x = beat * ppb();
    playhead.style.transform = `translateX(${x}px)`;
    rulerPlayhead.style.transform = `translateX(${x - lanes.scrollLeft}px)`;
    if (svc.transport.playing) {
      const w = lanes.clientWidth;
      if (st.follow && (x > lanes.scrollLeft + w * 0.9 || x < lanes.scrollLeft)) { st.programmaticScroll = true; lanes.scrollLeft = Math.max(0, x - w * 0.1); }
    }
  }

  /* ---------- events ---------- */
  app.on('project', d => {
    if (!el.isConnected) return;
    if (d && d.live) { layout(); renderClips(); if (d.kind === 'loop') drawRuler(); return; }
    renderAll();
  });
  app.on('selection', () => { if (el.isConnected) { renderHeads(); renderClips(); renderInspector(); } });
  window.addEventListener('resize', () => { if (el.isConnected) renderAll(); });

  return {
    id: 'arrange', el,
    show() {
      renderAll();
      st.programmaticScroll = true;
      lanes.scrollLeft = P().view.scrollX || 0;
      requestAnimationFrame(() => drawRuler());
    },
    hide() { cancelDrag(); },
    frame,
    onPlay() { st.follow = true; },
    addSample, splitAtPlayhead, duplicateSelection, deleteSelection, zoomBy, addMarker,
  };
}
