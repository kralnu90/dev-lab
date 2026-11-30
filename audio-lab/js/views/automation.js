// Automation editor: draw how a setting (volume, pan, filter cutoff, any effect setting) changes over the song.
// Tap to add a point, drag to move, double-tap to delete. Ready-made shapes for beginners.

import { h, sheet, toast } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import * as T from '../engine/timeline.js';
import { automatableTargets, targetInfo, valueAt, shapePoints } from '../engine/automation.js';
import { uid, clamp } from '../util/format.js';
import { ownerIn, ownerName } from './fx-rack.js';

export function openAutomation(ownerId, target) {
  const p0 = app.project;
  const owner0 = ownerIn(p0, ownerId);
  if (!owner0) return;
  let tgt = target || ((owner0.automation || []).find(l => l.points.length) || {}).target || automatableTargets(owner0, ownerId === 'master').slice(-1)[0].target;
  const canvas = h('canvas', { class: 'auto-canvas' });
  const wrap = h('div', { class: 'auto-wrap' }, canvas);
  const head = h('div', { class: 'auto-head' });
  const body = h('div', {}, head, wrap, h('p', { class: 'small dim' }, 'Tap to add a point · drag to move · double-tap to delete. Points snap to the beat grid. Automation plays in exports too.'));
  let raf = 0;
  const s = sheet({ title: '📈 Automation: ' + ownerName(p0, ownerId), wide: true, className: 'auto-sheet', body, onClose: () => cancelAnimationFrame(raf) });

  const owner = () => ownerIn(app.project, ownerId);
  const lane = () => (owner().automation || []).find(l => l.target === tgt);
  const info = () => targetInfo(owner(), tgt);
  const range = () => { const p = app.project; return Math.max(T.songEndBeat(p), p.loop.end || 0, 16); };
  function editLane(label, fn, live = false) {
    const go = p => {
      const o = ownerIn(p, ownerId);
      o.automation = o.automation || [];
      let l = o.automation.find(x => x.target === tgt);
      if (!l) { l = { id: uid(), target: tgt, on: true, points: [] }; o.automation.push(l); }
      fn(l); l.points.sort((a, b) => a.beat - b.beat);
    };
    if (live) app.live(go, 'mix'); else app.edit(label, go, 'mix');
  }

  function renderHead() {
    const o = owner();
    const opts = automatableTargets(o, ownerId === 'master');
    const sel = h('select', { class: 'field compact', 'aria-label': 'Setting to automate' }, opts.map(x => h('option', { value: x.target }, x.label + ((o.automation || []).some(l => l.target === x.target && l.points.length) ? ' •' : ''))));
    sel.value = tgt;
    sel.onchange = () => { tgt = sel.value; renderHead(); };
    const l = lane();
    const loopOn = app.project.loop.end > app.project.loop.start;
    const span = () => loopOn ? [app.project.loop.start, app.project.loop.end] : [0, range()];
    const shape = (id, label) => h('button', { class: 'chip', onclick: () => { const [a, b] = span(); editLane('Automation shape', ln => { ln.points = ln.points.filter(pt => pt.beat < a || pt.beat > b).concat(shapePoints(id, a, b, info())); ln.on = true; }); } }, label);
    head.replaceChildren(...[
      sel,
      l ? h('button', { class: 'chip' + (l.on !== false ? ' on' : ''), onclick: () => editLane('Automation on/off', ln => { ln.on = ln.on === false; }) }, l.on !== false ? 'On' : 'Off') : null,
      shape('up', '↗ Ramp up'), shape('down', '↘ Ramp down'), shape('sweep', '⤴⤵ Sweep'),
      l && l.points.length ? h('button', { class: 'chip danger', onclick: () => editLane('Clear automation', ln => { ln.points = []; }) }, '🗑 Clear') : null,
      h('span', { class: 'small dim' }, loopOn ? 'Shapes fill the loop region' : 'Shapes fill the whole song'),
      ownerId !== 'master' && tgt.startsWith('fx:') === false && !(owner().fx || []).length ? h('span', { class: 'small dim' }, 'Tip: add a Filter effect to automate a filter sweep.') : null,
    ].filter(Boolean));
  }

  /* ---------- drawing ---------- */
  const pad = 14;
  const geom = () => { const r = canvas.getBoundingClientRect(); return { W: r.width, H: r.height, beats: range() }; };
  const vToY = (v, g, inf) => { const f = inf.log ? Math.log(v / inf.min) / Math.log(inf.max / inf.min) : (v - inf.min) / (inf.max - inf.min); return pad + (1 - clamp(f, 0, 1)) * (g.H - 2 * pad); };
  const yToV = (y, g, inf) => { const f = 1 - clamp((y - pad) / (g.H - 2 * pad), 0, 1); return inf.log ? inf.min * Math.pow(inf.max / inf.min, f) : inf.min + f * (inf.max - inf.min); };
  const bToX = (b, g) => pad + b / g.beats * (g.W - 2 * pad);
  const xToB = (x, g) => clamp((x - pad) / (g.W - 2 * pad) * g.beats, 0, g.beats);
  function draw() {
    raf = requestAnimationFrame(draw);
    const g = geom(); if (!g.W) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(g.W * dpr)) { canvas.width = Math.round(g.W * dpr); canvas.height = Math.round(g.H * dpr); }
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#171923'; c.fillRect(0, 0, g.W, g.H);
    const p = app.project, bpb = T.beatsPerBar(p), inf = info();
    if (!inf) return;
    if (p.loop.end > p.loop.start) { c.fillStyle = p.loop.on ? 'rgba(255,181,71,.10)' : 'rgba(255,181,71,.04)'; c.fillRect(bToX(p.loop.start, g), 0, bToX(p.loop.end, g) - bToX(p.loop.start, g), g.H); }
    for (let b = 0; b <= g.beats; b += 1) { c.fillStyle = b % bpb === 0 ? 'rgba(255,255,255,.18)' : 'rgba(255,255,255,.05)'; c.fillRect(Math.round(bToX(b, g)), 0, 1, g.H); if (b % bpb === 0) { c.fillStyle = 'rgba(255,255,255,.5)'; c.font = '10px system-ui'; c.fillText(String(b / bpb + 1), bToX(b, g) + 3, 11); } }
    // clips of this track for reference
    const t = p.tracks.find(x => x.id === ownerId);
    if (t) { c.fillStyle = 'rgba(255,255,255,.06)'; for (const cl of t.clips) c.fillRect(bToX(cl.start, g), g.H - 18, bToX(cl.length, g) - pad, 14); }
    // default line
    const l = lane();
    c.strokeStyle = 'rgba(255,255,255,.2)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(pad, vToY(inf.def, g, inf)); c.lineTo(g.W - pad, vToY(inf.def, g, inf)); c.stroke(); c.setLineDash([]);
    if (l && l.points.length) {
      c.strokeStyle = l.on === false ? 'rgba(47,211,160,.35)' : '#2fd3a0'; c.lineWidth = 2; c.beginPath();
      for (let x = pad; x <= g.W - pad; x += 2) { const v = valueAt(l.points, xToB(x, g)); const y = vToY(v, g, inf); x === pad ? c.moveTo(x, y) : c.lineTo(x, y); }
      c.stroke();
      for (const pt of l.points) { c.fillStyle = drag && drag.pt === pt ? '#fff' : '#2fd3a0'; c.beginPath(); c.arc(bToX(pt.beat, g), vToY(pt.value, g, inf), 7, 0, Math.PI * 2); c.fill(); }
    }
    const ph = svc.transport.positionBeat;
    c.fillStyle = '#fff'; c.fillRect(Math.round(bToX(ph, g)), 0, 2, g.H);
    if (drag && drag.pt) { c.fillStyle = '#fff'; c.font = '12px system-ui'; c.fillText(fmt(drag.pt.value, inf), bToX(drag.pt.beat, g) + 10, vToY(drag.pt.value, g, inf) - 10); }
  }
  const fmt = (v, inf) => inf.unit === 'dB' ? (v <= -60 ? '-∞' : v.toFixed(1)) + ' dB' : inf.unit === 'Hz' ? (v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : Math.round(v) + ' Hz') : inf.unit === '%' ? Math.round(v * 100) + '%' : (+v).toFixed(2);

  /* ---------- editing ---------- */
  let drag = null, lastTap = { t: 0, i: -1 };
  const hit = (e, g, inf) => {
    const l = lane(); if (!l) return -1;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    return l.points.findIndex(pt => Math.hypot(bToX(pt.beat, g) - x, vToY(pt.value, g, inf) - y) < 16);
  };
  canvas.addEventListener('pointerdown', e => {
    const g = geom(), inf = info(); if (!inf) return;
    canvas.setPointerCapture(e.pointerId);
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const snapB = b => Math.round(b * 4) / 4;
    let i = hit(e, g, inf);
    const now = performance.now();
    if (i >= 0 && lastTap.i === i && now - lastTap.t < 350) { editLane('Delete point', ln => { ln.points.splice(i, 1); }); lastTap = { t: 0, i: -1 }; return; }
    app.begin('Automation');
    if (i < 0) {
      const pt = { beat: snapB(xToB(x, g)), value: yToV(y, g, inf) };
      editLane('', ln => { ln.points.push(pt); ln.on = ln.on !== false; }, true);
      i = lane().points.findIndex(q => q.beat === pt.beat && q.value === pt.value);
    }
    lastTap = { t: now, i };
    drag = { i, pt: lane().points[i], moved: false };
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const g = geom(), inf = info(), r = canvas.getBoundingClientRect();
    const b = Math.round(xToB(e.clientX - r.left, g) * 4) / 4, v = yToV(e.clientY - r.top, g, inf);
    drag.moved = true;
    editLane('', ln => { const pt = ln.points[drag.i]; if (pt) { pt.beat = b; pt.value = v; drag.pt = pt; } }, true);
    drag.i = lane().points.indexOf(drag.pt);
  });
  const up = () => { if (!drag) return; if (drag.moved) lastTap = { t: 0, i: -1 }; drag = null; app.end('mix'); renderHead(); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);

  app.on('history', () => { if (s.el.isConnected) renderHead(); });
  renderHead();
  draw();
  return s;
}
