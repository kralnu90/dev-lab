// Mixer view: a channel strip per track (fader in dB, pan, mute, solo, peak/RMS meter)
// plus the master strip with stereo meters and the brickwall limiter.

import { h } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { readMeter } from '../engine/mixer.js';
import { fmtDb, gainToDb, clamp } from '../util/format.js';
import { openFxRack, ownerIn } from './fx-rack.js';
import { openAutomation } from './automation.js';
import { activeLanes } from '../engine/automation.js';
import { openBounce, openLoudnessHelp } from './bounce.js';

const MAX_DB = 6, RANGE = 66;
// fader position (0..1) ↔ dB, with more resolution near 0 dB
export const posToDb = pos => pos <= 0.001 ? -60 : Math.max(-60, MAX_DB - RANGE * Math.pow(1 - pos, 2));
export const dbToPos = db => db <= -60 ? 0 : 1 - Math.sqrt(clamp((MAX_DB - db) / RANGE, 0, 1));
// meter: -60..+6 dB → 0..1 (linear in dB)
const meterPos = lin => clamp((gainToDb(lin) + 60) / 66, 0, 1);

/** Vertical fader. onLive(db) during drag, onDone() at the end. */
function fader(db, { onStart, onLive, onDone, label }) {
  const thumb = h('div', { class: 'fader-thumb' });
  const zero = h('div', { class: 'fader-zero', style: { bottom: dbToPos(0) * 100 + '%' } });
  const track = h('div', { class: 'fader', tabindex: 0, role: 'slider', 'aria-label': label, 'aria-valuemin': -60, 'aria-valuemax': 6 }, zero, h('div', { class: 'fader-rail' }), thumb);
  const set = v => { thumb.style.bottom = `calc(${dbToPos(v) * 100}% - 12px)`; track.setAttribute('aria-valuenow', v.toFixed(1)); track.setAttribute('aria-valuetext', fmtDb(v)); };
  set(db);
  let dragging = false, startY = 0, startPos = 0;
  track.addEventListener('pointerdown', e => {
    dragging = true; startY = e.clientY; startPos = dbToPos(db);
    track.setPointerCapture(e.pointerId);
    // tapping the rail away from the thumb jumps there
    const r = track.getBoundingClientRect(), pos = 1 - (e.clientY - r.top) / r.height;
    if (Math.abs(pos - startPos) > 0.08 && !e.target.classList.contains('fader-thumb')) { startPos = clamp(pos, 0, 1); db = posToDb(startPos); onStart(); onLive(db); set(db); }
    else onStart();
  });
  track.addEventListener('pointermove', e => {
    if (!dragging) return;
    const r = track.getBoundingClientRect();
    const fine = e.shiftKey ? 0.25 : 1;
    const pos = clamp(startPos - (e.clientY - startY) / r.height * fine, 0, 1);
    db = Math.round(posToDb(pos) * 10) / 10;
    set(db); onLive(db);
  });
  const end = () => { if (dragging) { dragging = false; onDone(); } };
  track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
  track.addEventListener('dblclick', () => { onStart(); db = 0; set(0); onLive(0); onDone(); });
  track.addEventListener('keydown', e => {
    const step = e.shiftKey ? 0.1 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); onStart(); db = clamp(db + (e.key === 'ArrowUp' ? step : -step), -60, 6); set(db); onLive(db); onDone();
    }
  });
  return { el: track, set: v => { db = v; set(v); } };
}

function meter(stereo) {
  const bars = (stereo ? [0, 1] : [0]).map(() => {
    const rms = h('div', { class: 'm-rms' }), peak = h('div', { class: 'm-peak' }), hold = h('div', { class: 'm-hold' });
    return { el: h('div', { class: 'm-bar' }, rms, peak, hold), rms, peak, hold, holdV: 0, holdT: 0, peakV: 0 };
  });
  const clip = h('div', { class: 'm-clip', title: 'Clipped! Tap to reset' });
  const el = h('div', { class: 'meter' + (stereo ? ' stereo' : '') }, clip, h('div', { class: 'm-bars' }, bars.map(b => b.el)));
  clip.addEventListener('click', () => clip.classList.remove('on'));
  return {
    el,
    update(vals, now) {
      vals.forEach((v, i) => {
        const b = bars[i];
        b.peakV = Math.max(v.peak, b.peakV * 0.86);
        if (v.peak >= b.holdV || now - b.holdT > 1200) { b.holdV = v.peak; b.holdT = now; }
        b.rms.style.transform = `scaleY(${meterPos(v.rms)})`;
        b.peak.style.transform = `scaleY(${meterPos(b.peakV)})`;
        b.hold.style.bottom = meterPos(b.holdV) * 100 + '%';
        if (v.peak >= 0.999) clip.classList.add('on');
      });
    },
  };
}

export function createMixerView() {
  const strips = h('div', { class: 'strips' });
  const el = h('section', { class: 'view mixer-view', 'aria-label': 'Mixer' },
    h('div', { class: 'toolbar' },
      h('span', { class: 'toolbar-title' }, 'Mixer'),
      h('span', { class: 'dim small hide-narrow' }, 'Drag faders · double-tap to reset · FX for effects & sends'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'tool-btn', onclick: () => openBounce(), title: 'Render tracks to a new Library sample' }, h('span', { class: 'ti' }, '⤵'), h('span', {}, 'Bounce')),
      h('button', { class: 'tool-btn', onclick: () => { engine.graph && engine.graph.resetLoudness(); }, title: 'Restart the loudness measurement' }, h('span', { class: 'ti' }, '↺'), h('span', {}, 'LUFS')),
      h('button', { class: 'tool-btn icon-only', onclick: () => svc.openHelp('mixer'), 'aria-label': 'Help' }, '?')),
    h('div', { class: 'strips-scroll' }, strips));
  let meters = new Map(), masterMeter = null, grEl = null, loudEl = null, faders = new Map();

  function strip(t, isBus) {
    const id = t.id;
    const ed = (label, fn, kind = 'mix') => app.edit(label, q => fn(ownerIn(q, id)), kind);
    const autoVol = activeLanes(t).some(l => l.target === 'volume'), autoPan = activeLanes(t).some(l => l.target === 'pan');
    const dbLbl = h('div', { class: 'db-lbl' }, autoVol ? 'auto' : fmtDb(t.volumeDb));
    const f = fader(t.volumeDb, {
      label: t.name + ' volume',
      onStart: () => app.begin('Volume'),
      onLive: db => { dbLbl.textContent = fmtDb(db); app.live(q => { ownerIn(q, id).volumeDb = db; }, 'mix'); },
      onDone: () => app.end('mix'),
    });
    if (autoVol) f.el.classList.add('automated');
    const panLbl = h('span', { class: 'pan-lbl' }, autoPan ? 'auto' : panText(t.pan));
    const pan = h('input', { type: 'range', min: -1, max: 1, step: 0.01, value: t.pan, class: 'pan', 'aria-label': t.name + ' pan', disabled: autoPan });
    pan.addEventListener('input', () => { const v = Math.abs(+pan.value) < 0.04 ? 0 : +pan.value; panLbl.textContent = panText(v); app.begin('Pan'); app.live(q => { ownerIn(q, id).pan = v; }, 'mix'); });
    pan.addEventListener('change', () => app.end('mix'));
    pan.addEventListener('dblclick', () => { pan.value = 0; ed('Pan', o => { o.pan = 0; }); });
    const m = meter(false);
    meters.set(id, m);
    faders.set(id, { f, dbLbl });
    const nFx = (t.fx || []).length, sends = Object.entries(t.sends || {}).filter(([, v]) => v > 0);
    const hasAuto = activeLanes(t).length > 0;
    return h('div', { class: 'strip' + (isBus ? ' bus' : '') + (app.selection.trackId === id ? ' sel' : ''), style: { '--tc': t.color || '#9be15d' } },
      h('div', { class: 'strip-name', title: t.name, onclick: () => !isBus && app.selectTrack(id) }, (isBus ? '⇢ ' : '') + t.name),
      h('div', { class: 'pan-wrap' }, pan, panLbl),
      h('div', { class: 'fader-wrap' }, m.el, f.el),
      dbLbl,
      h('div', { class: 'ms-row' },
        h('button', { class: 'ms-btn' + (t.mute ? ' on mute' : ''), 'aria-pressed': t.mute, onclick: () => ed('Mute', o => { o.mute = !o.mute; }) }, 'M'),
        isBus ? null : h('button', { class: 'ms-btn' + (t.solo ? ' on solo' : ''), 'aria-pressed': t.solo, onclick: () => ed('Solo', o => { o.solo = !o.solo; }) }, 'S')),
      h('div', { class: 'fx-row' },
        h('button', { class: 'fx-slot' + (nFx ? ' has' : ''), title: 'Effects, sends and routing' + (sends.length ? ' · sends to ' + sends.map(([b]) => (ownerIn(app.project, b) || {}).name || 'bus').join(', ') : ''), onclick: () => openFxRack(id) },
          (nFx ? `FX ${nFx}` : 'FX +') + (sends.length ? ' ⇢' : '')),
        h('button', { class: 'fx-slot auto' + (hasAuto ? ' has' : ''), title: 'Automation', 'aria-label': 'Automation', onclick: () => openAutomation(id) }, '📈')));
  }

  function masterStrip() {
    const p = app.project;
    const autoVol = activeLanes(p.master).some(l => l.target === 'volume');
    const dbLbl = h('div', { class: 'db-lbl' }, autoVol ? 'auto' : fmtDb(p.master.volumeDb));
    const f = fader(p.master.volumeDb, {
      label: 'Master volume',
      onStart: () => app.begin('Master volume'),
      onLive: db => { dbLbl.textContent = fmtDb(db); app.live(q => { q.master.volumeDb = db; }, 'mix'); },
      onDone: () => app.end('mix'),
    });
    masterMeter = meter(true);
    const lim = p.master.limiter;
    const ceil = h('select', { class: 'field compact', 'aria-label': 'Limiter ceiling' },
      [-0.3, -0.5, -1, -2, -3, -6].map(v => h('option', { value: v }, `${v} dB`)));
    ceil.value = String(lim.ceilingDb);
    ceil.onchange = () => app.edit('Limiter ceiling', q => { q.master.limiter.ceilingDb = +ceil.value; }, 'mix');
    grEl = h('div', { class: 'gr-fill' });
    loudEl = h('div', { class: 'loud' },
      h('div', { class: 'loud-row' }, h('span', {}, 'Now'), h('b', { class: 'l-m' }, '–')),
      h('div', { class: 'loud-row' }, h('span', {}, '3 s'), h('b', { class: 'l-s' }, '–')),
      h('div', { class: 'loud-row' }, h('span', {}, 'Song'), h('b', { class: 'l-i' }, '–')),
      h('div', { class: 'loud-bar' }, h('div', { class: 'loud-target', title: 'Music target −16 to −14 LUFS' }), h('div', { class: 'loud-fill' })),
      h('div', { class: 'loud-hint small dim' }, 'LUFS'));
    loudEl.addEventListener('click', () => openLoudnessHelp());
    const nFx = (p.master.fx || []).length;
    return h('div', { class: 'strip master' },
      h('div', { class: 'strip-name' }, 'Master'),
      h('button', { class: 'chip' + (lim.on ? ' on' : ''), title: 'Brickwall limiter: stops the mix going over the ceiling so exports never clip',
        onclick: () => app.edit('Limiter', q => { q.master.limiter.on = !q.master.limiter.on; }, 'mix') }, lim.on ? '🛡 Limiter' : 'Limiter off'),
      h('div', { class: 'fader-wrap' }, masterMeter.el, f.el, h('div', { class: 'gr', title: 'Limiter gain reduction' }, grEl), loudEl),
      dbLbl,
      h('label', { class: 'small dim' }, 'Ceiling ', ceil),
      h('div', { class: 'fx-row' },
        h('button', { class: 'fx-slot' + (nFx ? ' has' : ''), onclick: () => openFxRack('master') }, nFx ? `FX ${nFx}` : 'FX +'),
        h('button', { class: 'fx-slot auto', 'aria-label': 'Automation', onclick: () => openAutomation('master') }, '📈')),
      engine.graph && engine.graph.limiter.kind === 'fallback' ? h('div', { class: 'dim small', style: { textAlign: 'center' } }, 'Basic limiter (browser lacks AudioWorklet)') : null);
  }

  function render() {
    meters = new Map(); faders = new Map();
    const p = app.project;
    strips.replaceChildren(...p.tracks.map(t => strip(t, false)), ...(p.buses || []).map(b => strip(b, true)), masterStrip());
  }

  function frame(now) {
    if (!el.isConnected || !engine.graph) return;
    const g = engine.graph;
    for (const [id, m] of meters) { const s = g.strips.get(id); if (s && s.meter) m.update([readMeter(s.meter)], now); }
    if (masterMeter && g.masterMeters) masterMeter.update(g.masterMeters.map(readMeter), now);
    if (loudEl) {
      const L = g.loudness || {}, f = v => Number.isFinite(v) && v > -70 ? v.toFixed(1) : '–';
      loudEl.querySelector('.l-m').textContent = f(L.m); loudEl.querySelector('.l-s').textContent = f(L.s); loudEl.querySelector('.l-i').textContent = f(L.i);
      const pos = v => clamp((v + 40) / 40, 0, 1);
      loudEl.querySelector('.loud-fill').style.transform = `scaleY(${Number.isFinite(L.s) ? pos(L.s) : 0})`;
    }
    if (grEl) { const grDb = -gainToDb(g.gainReduction || 1); grEl.style.transform = `scaleY(${clamp(grDb / 12, 0, 1)})`; grEl.title = `Gain reduction ${grDb.toFixed(1)} dB`; }
  }

  app.on('project', d => { if (el.isConnected && !(d && d.live)) render(); });
  app.on('selection', () => { if (el.isConnected) render(); });

  return { id: 'mixer', el, show: render, frame };
}

function panText(v) { return Math.abs(v) < 0.01 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100); }
