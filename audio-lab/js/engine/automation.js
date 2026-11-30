// Automation: lines drawn over time that move a mixer or effect setting while the song plays.
// A lane: { id, target: 'volume' | 'pan' | 'fx:<fxId>:<paramId>', on, points: [{ beat, value }] } in natural units
// (dB for volume, -1..1 for pan, the effect's own units otherwise). Lanes live on tracks, buses and the master.
// valueAt/lanePoints are pure (unit-tested); schedule() writes ramps onto AudioParams on the audio clock.

import { FX } from './effects.js';

export function valueAt(points, beat) {
  if (!points || !points.length) return null;
  if (beat <= points[0].beat) return points[0].value;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (beat <= b.beat) return b.beat === a.beat ? b.value : a.value + (b.value - a.value) * (beat - a.beat) / (b.beat - a.beat);
  }
  return points[points.length - 1].value;
}

/** Info about a target for UI: { label, min, max, unit, log, def }. */
export function targetInfo(owner, target) {
  if (target === 'volume') return { label: 'Volume', min: -60, max: 6, unit: 'dB', def: owner.volumeDb ?? 0 };
  if (target === 'pan') return { label: 'Pan', min: -1, max: 1, unit: '', def: owner.pan ?? 0 };
  const [, fxId, pid] = target.split(':');
  const fx = (owner.fx || []).find(f => f.id === fxId);
  if (!fx || !FX[fx.type]) return null;
  const sp = FX[fx.type].params.find(p => p.id === pid);
  if (!sp) return null;
  return { label: `${FX[fx.type].label}: ${sp.label}`, min: sp.min, max: sp.max, unit: sp.unit || '', log: sp.type === 'log', def: fx.params[pid] ?? FX[fx.type].defaults[pid] };
}

/** Every automatable target on an owner (track, bus or master). */
export function automatableTargets(owner, isMaster = false) {
  const out = isMaster ? [{ target: 'volume', label: 'Master volume' }] : [{ target: 'volume', label: 'Volume' }, { target: 'pan', label: 'Pan' }];
  for (const fx of owner.fx || []) {
    const def = FX[fx.type]; if (!def) continue;
    for (const p of def.params) if (p.auto) out.push({ target: `fx:${fx.id}:${p.id}`, label: `${def.label}: ${p.label}` });
  }
  return out;
}

export const activeLanes = owner => (owner.automation || []).filter(l => l.on !== false && l.points && l.points.length);
/** Lanes the live graph plays: a frozen track has its pan and effects baked in, so only volume stays live. */
const playLanes = owner => activeLanes(owner).filter(l => !(owner.frozen && owner.frozen.sampleId) || l.target === 'volume');

/** Keys of automated targets: used so the mixer doesn't fight the automation. */
export function automatedKeys(project) {
  const keys = new Set();
  const add = (id, o) => { for (const l of playLanes(o)) keys.add(id + '|' + l.target); };
  for (const t of project.tracks) add(t.id, t);
  for (const b of project.buses || []) add(b.id, b);
  add('master', project.master);
  return keys;
}

/** All owners with lanes: [{ id, owner, lanes }]. */
function owners(project) {
  const out = [];
  for (const t of project.tracks) { const l = playLanes(t); if (l.length) out.push({ id: t.id, owner: t, lanes: l }); }
  for (const b of project.buses || []) { const l = activeLanes(b); if (l.length) out.push({ id: b.id, owner: b, lanes: l }); }
  const lm = activeLanes(project.master); if (lm.length) out.push({ id: 'master', owner: project.master, lanes: lm });
  return out;
}

/** AudioParam(s) + value mapping for a lane on the live/offline graph. */
function resolve(graph, ownerId, lane) {
  const strip = ownerId === 'master' ? graph.masterStrip : graph.strips.get(ownerId);
  if (!strip) return null;
  const dbg = v => v <= -60 ? 0 : Math.pow(10, v / 20);
  if (lane.target === 'volume') return { params: [strip.fader.gain], map: dbg, curved: true };
  if (lane.target === 'pan') return strip.pan ? { params: [strip.pan.pan], map: v => v } : null;
  const [, fxId, pid] = lane.target.split(':');
  const unit = strip.chain && strip.chain.unit(fxId);
  const ap = unit && unit.audioParams && unit.audioParams[pid];
  if (!ap) return null;
  return { params: [ap.param].concat(ap.also ? [ap.also] : []), map: ap.map, curved: true };
}

const STEP = 0.125; // beats between ramp points (keeps dB/log curves smooth)

/** Jump every automated param to its value at `beat`, at context time `when`. */
export function automationStart(graph, project, beat, when) {
  for (const o of owners(project)) for (const lane of o.lanes) {
    const r = resolve(graph, o.id, lane); if (!r) continue;
    const v = r.map(valueAt(lane.points, beat));
    for (const p of r.params) { p.cancelScheduledValues(when); p.setValueAtTime(v, when); }
  }
}

/** Schedule ramps for song beats (fromBeat, toBeat], where fromBeat is heard at context time ctxAtFrom. */
export function automationSchedule(graph, project, fromBeat, toBeat, ctxAtFrom, spbSec) {
  for (const o of owners(project)) for (const lane of o.lanes) {
    const pts = lane.points;
    if (pts.length < 2 || toBeat <= pts[0].beat || fromBeat >= pts[pts.length - 1].beat) continue;
    const r = resolve(graph, o.id, lane); if (!r) continue;
    const beats = new Set();
    for (let b = Math.floor(fromBeat / STEP + 1) * STEP; b <= toBeat + 1e-9; b += STEP) beats.add(+b.toFixed(6));
    for (const p of pts) if (p.beat > fromBeat && p.beat <= toBeat) beats.add(p.beat);
    for (const b of [...beats].sort((x, y) => x - y)) {
      const v = r.map(valueAt(pts, b)), t = ctxAtFrom + (b - fromBeat) * spbSec;
      for (const p of r.params) p.linearRampToValueAtTime(v, t);
    }
  }
}

/** Ready-made shapes for beginners. Returns points over [a, b] beats. */
export function shapePoints(shape, a, b, info) {
  const lo = info.min, hi = info.max, mid = info.def ?? (lo + hi) / 2;
  const L = b - a;
  const at = (f, v) => ({ beat: +(a + L * f).toFixed(4), value: v });
  if (shape === 'up') return [at(0, info.log ? Math.max(lo, 200) : lo), at(1, info.log ? Math.min(hi, 12000) : hi)];
  if (shape === 'down') return [at(0, info.log ? Math.min(hi, 12000) : hi), at(1, info.log ? Math.max(lo, 200) : lo)];
  if (shape === 'sweep') return [at(0, info.log ? 250 : lo), at(0.5, info.log ? 9000 : hi), at(1, info.log ? 250 : lo)];
  if (shape === 'fadein') return [at(0, lo), at(1, mid)];
  if (shape === 'fadeout') return [at(0, mid), at(1, lo)];
  return [at(0, mid), at(1, mid)];
}
