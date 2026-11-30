// Comp editor: the takes of a punch-in recording are shown as rows. Drag across a row to use that take for
// that part; tap a row to use it for the whole section under your finger. "Save comp" renders it (with short
// crossfades at each join) as a new take on the clip, so the original takes are never changed.

import { h, sheet, toast } from '../ui.js';
import { app } from '../state.js';
import { engine } from '../engine/audio.js';
import { samples, saveChannels } from '../storage/samples.js';
import { tidySegments, paintSegment, renderComp } from '../engine/comp.js';
import * as T from '../engine/timeline.js';

const COLOURS = ['#7c5cff', '#2fd3a0', '#ffb547', '#ff6b8b', '#4fb3ff', '#c38bff', '#9be15d', '#ff8f4f'];

export async function openComp(clipId) {
  const find = p => { for (const t of p.tracks) for (const c of t.clips) if (c.id === clipId) return { t, c }; return null; };
  const f0 = find(app.project);
  if (!f0) return;
  const clip0 = f0.c, takeIds = (clip0.takes || []).filter(id => !(clip0.comps || []).includes(id) && samples.has(id));
  if (takeIds.length < 2) { toast('Comping needs at least two takes.'); return; }
  await engine.init();
  const bufs = await Promise.all(takeIds.map(id => engine.getBuffer(id)));
  const sr = bufs[0].sampleRate, len = Math.min(...bufs.map(b => b.length));
  const takes = bufs.map(b => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).subarray(0, len)));
  const startTake = Math.max(0, takeIds.indexOf(clip0.sampleId));
  let segs = clip0.comp && clip0.comp.takeIds && clip0.comp.takeIds.join() === takeIds.join() ? tidySegments(clip0.comp.segments.map(s => ({ ...s, from: s.from * sr, to: s.to * sr })), len) : [{ from: 0, to: len, take: startTake }];
  const hist = [];
  const spbSec = T.spb(app.project), beatLen = spbSec * sr;
  let snap = true;

  const canvas = h('canvas', { class: 'comp-canvas' });
  const legend = h('div', { class: 'btn-row left' });
  const s = sheet({ title: '✂ Comp takes', wide: true, onClose: () => engine.stopPreview(), body: [
    h('p', { class: 'small' }, 'Each row is one take. Drag across a row to use that take for that part (the lit-up parts make the final version). Tap a row to use it for the whole section under your finger.'),
    canvas, legend,
    h('div', { class: 'btn-row left' },
      h('button', { class: 'btn ghost', onclick: () => listen() }, '▶ Listen to the comp'),
      h('button', { class: 'btn ghost', onclick: () => { if (hist.length) { segs = hist.pop(); draw(); } } }, '↶ Undo'),
      h('label', { class: 'check-row inline' }, (() => { const c = h('input', { type: 'checkbox', checked: snap }); c.onchange = () => { snap = c.checked; }; return c; })(), h('span', {}, 'Snap to beats')),
      h('button', { class: 'btn', onclick: () => save() }, '✓ Save comp')),
  ] });

  // waveform envelopes per take, computed once
  let peaks = null;
  function computePeaks(W) {
    peaks = takes.map(t => { const ch = t[0], out = new Float32Array(W); const step = len / W; for (let x = 0; x < W; x++) { let m = 0; const a = Math.floor(x * step), b = Math.min(len, Math.floor((x + 1) * step)); for (let i = a; i < b; i += 4) { const v = Math.abs(ch[i]); if (v > m) m = v; } out[x] = m; } return out; });
  }
  const geom = () => { const r = canvas.getBoundingClientRect(); return { W: r.width, H: r.height, rowH: r.height / takes.length }; };
  function draw() {
    const g = geom(); if (!g.W) { requestAnimationFrame(draw); return; }
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(g.W * dpr)) { canvas.width = Math.round(g.W * dpr); canvas.height = Math.round(g.H * dpr); computePeaks(Math.round(g.W)); }
    if (!peaks) computePeaks(Math.round(g.W));
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#171923'; c.fillRect(0, 0, g.W, g.H);
    for (let b = 0; b * beatLen < len; b++) { const x = b * beatLen / len * g.W; c.fillStyle = b % 4 === 0 ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.05)'; c.fillRect(x, 0, 1, g.H); }
    takes.forEach((_, k) => {
      const y0 = k * g.rowH, mid = y0 + g.rowH / 2, col = COLOURS[k % COLOURS.length];
      for (let x = 0; x < peaks[k].length; x++) {
        const at = x / peaks[k].length * len, active = segs.some(s => s.take === k && at >= s.from && at < s.to);
        const hh = peaks[k][x] * g.rowH * 0.45;
        c.fillStyle = active ? col : 'rgba(255,255,255,.18)';
        c.fillRect(x, mid - hh, 1, Math.max(1, hh * 2));
      }
      c.fillStyle = 'rgba(255,255,255,.7)'; c.font = '11px system-ui'; c.fillText(`Take ${k + 1}`, 4, y0 + 13);
      c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(0, y0 + g.rowH - 1, g.W, 1);
    });
    for (const sg of segs) { const x = sg.from / len * g.W; if (sg.from > 0) { c.fillStyle = '#fff'; c.fillRect(x, 0, 1.5, g.H); } }
    legend.replaceChildren(h('span', { class: 'small dim' }, segs.map(sg => `${(sg.from / sr).toFixed(1)}–${(sg.to / sr).toFixed(1)} s: take ${sg.take + 1}`).join(' · ')));
  }
  let drag = null;
  const posOf = e => { const r = canvas.getBoundingClientRect(), g = geom(); return { at: Math.max(0, Math.min(1, (e.clientX - r.left) / g.W)) * len, row: Math.max(0, Math.min(takes.length - 1, Math.floor((e.clientY - r.top) / g.rowH))) }; };
  const snapS = v => snap ? Math.round(v / (beatLen / 2)) * (beatLen / 2) : v;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); const p = posOf(e); drag = { ...p, start: p.at, base: segs, moved: false }; hist.push(segs); if (hist.length > 50) hist.shift(); });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = posOf(e);
    if (Math.abs(p.at - drag.start) / len * geom().W < 6 && !drag.moved) return;
    drag.moved = true;
    segs = paintSegment(drag.base, snapS(drag.start), snapS(p.at), drag.row, len); draw();
  });
  const up = e => {
    if (!drag) return;
    if (!drag.moved) { const sg = drag.base.find(x => drag.start >= x.from && drag.start < x.to); if (sg) segs = paintSegment(drag.base, sg.from, sg.to, drag.row, len); draw(); }
    drag = null;
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);

  async function listen() {
    await engine.unlock(); engine.stopPreview();
    const out = renderComp(takes, segs, Math.round(0.01 * sr));
    const b = engine.ctx.createBuffer(out.length, len, sr); out.forEach((ch, i) => b.copyToChannel(ch, i));
    const n = engine.ctx.createBufferSource(); n.buffer = b; n.connect(engine.previewGain); n.start();
    engine.preview = { src: n, id: 'comp' };
  }
  async function save() {
    const out = renderComp(takes, segs, Math.round(0.01 * sr));
    const f = find(app.project);
    const nComp = (f.c.comps || []).length + 1;
    const rec = await saveChannels(out, sr, { name: `${f.t.name} comp ${nComp}`, tags: ['take', 'comp'], licence: { ...(samples.get(takeIds[0]).licence || {}) }, origin: 'take' });
    app.edit('Comp takes', p => {
      const x = find(p); if (!x) return;
      x.c.takes = (x.c.takes || []).concat([rec.id]);
      x.c.comps = (x.c.comps || []).concat([rec.id]);
      x.c.sampleId = rec.id;
      x.c.comp = { takeIds, segments: segs.map(sg => ({ from: sg.from / sr, to: sg.to / sr, take: sg.take })) };
      x.c.name = (x.c.name || f.t.name).replace(/\((take|comp) \d+\)|$/, `(comp ${nComp})`).trim();
    }, 'arrange');
    s.close();
    toast(`Comp saved and in use. Your original takes are still there (pick them under Takes).`, { type: 'ok', ms: 4500 });
  }
  requestAnimationFrame(draw);
  window.addEventListener('resize', () => { if (s.el.isConnected) { peaks = null; draw(); } });
  return s;
}
