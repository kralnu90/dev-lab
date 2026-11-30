// Instrument registry: defaults, beginner macro knobs, preset loading, instance creation.
// A track's instrument: { kind: 'synth'|'drums'|'sampler'|'fm', preset, params, macros, swing?, patterns? }
// `params` are the full settings (Advanced view edits these). `macros` (0..1, 0.5 = as the preset) are
// layered on top at play time, so moving a macro back to the middle always gets the preset sound back.

import { Synth, SYNTH_DEFAULTS } from './synth.js';
import { DrumMachine, DRUM_DEFAULTS, newDrumInstrument } from './drums.js';
import { Sampler, SAMPLER_DEFAULTS } from './sampler.js';
import { FMSynth, FM_DEFAULTS } from './fm.js';
import { DRUM_PADS } from '../engine/notes.js';

export const KINDS = {
  synth: { label: 'Synth', icon: '🎛️', defaults: SYNTH_DEFAULTS },
  drums: { label: 'Drum machine', icon: '🥁', defaults: DRUM_DEFAULTS },
  sampler: { label: 'Sampler', icon: '🎚️', defaults: SAMPLER_DEFAULTS },
  fm: { label: 'FM synth', icon: '🔔', defaults: FM_DEFAULTS },
};

export const MACROS = {
  synth: [
    { id: 'brightness', label: 'Brightness', hint: 'dull ↔ bright' },
    { id: 'punch', label: 'Punch', hint: 'soft ↔ snappy' },
    { id: 'length', label: 'Length', hint: 'short ↔ long' },
    { id: 'space', label: 'Space', hint: 'narrow ↔ wide, longer tails' },
    { id: 'wobble', label: 'Wobble', hint: 'steady ↔ wobbly' },
    { id: 'retro', label: 'Retro', hint: 'clean ↔ crunchy 8-bit' },
  ],
  drums: [
    { id: 'tune', label: 'Tune', hint: 'low ↔ high' },
    { id: 'decay', label: 'Length', hint: 'tight ↔ ringing' },
    { id: 'tone', label: 'Brightness', hint: 'dark ↔ bright' },
    { id: 'punch', label: 'Punch', hint: 'soft ↔ hard kick & snare' },
    { id: 'retro', label: 'Retro', hint: 'clean ↔ crunchy 8-bit' },
  ],
  sampler: [
    { id: 'brightness', label: 'Brightness', hint: 'dull ↔ bright' },
    { id: 'attack', label: 'Attack', hint: 'instant ↔ fade in' },
    { id: 'length', label: 'Length', hint: 'short ↔ long tail' },
    { id: 'tune', label: 'Tune', hint: '−1 ↔ +1 octave' },
  ],
  fm: [
    { id: 'brightness', label: 'Brightness', hint: 'soft ↔ clangy' },
    { id: 'length', label: 'Length', hint: 'short ↔ long ring' },
    { id: 'metal', label: 'Metal', hint: 'musical ↔ metallic' },
    { id: 'strike', label: 'Strike', hint: 'soft ↔ hard attack' },
    { id: 'wobble', label: 'Wobble', hint: 'steady ↔ vibrato' },
  ],
};

const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
export function deepMerge(base, over) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : (isObj(v) ? deepMerge({}, v) : v);
  return out;
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const oct = (m, range) => Math.pow(2, (m - 0.5) * range);

/** Params with macros applied. */
export function effectiveParams(inst) {
  const kind = inst.kind;
  const p = deepMerge(KINDS[kind].defaults, inst.params || {});
  const m = id => (inst.macros && inst.macros[id] != null ? inst.macros[id] : 0.5);
  if (kind === 'synth') {
    p.filter.cutoff = clamp(p.filter.cutoff * oct(m('brightness'), 6), 30, 20000);
    const pu = m('punch');
    p.filter.env = p.filter.env + (pu - 0.5) * 4;
    p.ampEnv.a = clamp(p.ampEnv.a * oct(pu, -4), 0.001, 4);
    p.filtEnv.d = clamp(p.filtEnv.d * oct(pu, -2), 0.01, 6);
    const ln = m('length');
    p.ampEnv.d = clamp(p.ampEnv.d * oct(ln, 4), 0.01, 8);
    p.ampEnv.r = clamp(p.ampEnv.r * oct(ln, 3), 0.005, 8);
    p.ampEnv.s = clamp(p.ampEnv.s + (ln - 0.5) * 0.4, 0, 1);
    const sp = m('space');
    p.osc2.detune = (p.osc2.detune || 0) + (sp - 0.5) * 30;
    p.osc1.detune = (p.osc1.detune || 0) - (sp - 0.5) * 10;
    p.ampEnv.r = clamp(p.ampEnv.r * oct(sp, 2), 0.005, 10);
    const wb = m('wobble');
    if (wb > 0.5) { if (p.lfo.target === 'off') { p.lfo.target = 'filter'; p.lfo.depth = 0; } p.lfo.depth = clamp(p.lfo.depth + (wb - 0.5) * 1.6, 0, 1); }
    else p.lfo.depth *= wb * 2;
    const r = m('retro');
    if (r > 0.52) { const bits = Math.round(16 - (r - 0.5) * 24); p.crush = { bits: Math.min(p.crush.bits || 16, bits), rate: Math.max(p.crush.rate || 1, Math.round(1 + (r - 0.5) * 8)) }; }
    else if (r < 0.48) { if (p.crush.bits) p.crush = { bits: Math.round(p.crush.bits + (16 - p.crush.bits) * (1 - r * 2)), rate: Math.max(1, Math.round(p.crush.rate * r * 2)) }; if (p.crush.bits >= 15) p.crush = { bits: 0, rate: 1 }; }
  } else if (kind === 'drums') {
    const tu = (m('tune') - 0.5) * 12, de = oct(m('decay'), 2), to = m('tone') - 0.5, pu = m('punch') - 0.5;
    for (const pad of DRUM_PADS) {
      const c = p.pads[pad.id];
      c.tune += tu; c.decay = clamp(c.decay * de, 0.1, 4); c.tone = clamp(c.tone + to, 0, 1);
      if (pad.id === 'kick' || pad.id === 'snare') { c.level = clamp(c.level * (1 + pu * 0.6), 0, 2); c.tone = clamp(c.tone + pu * 0.6, 0, 1); }
    }
    const r = m('retro');
    if (r > 0.52) p.crush = { bits: Math.round(16 - (r - 0.5) * 24), rate: Math.round(1 + (r - 0.5) * 8) };
    else if (r < 0.48 && p.crush.bits) { const b = Math.round(p.crush.bits + (16 - p.crush.bits) * (1 - r * 2)); p.crush = b >= 15 ? { bits: 0, rate: 1 } : { bits: b, rate: p.crush.rate }; }
  } else if (kind === 'sampler') {
    p.cutoff = clamp(p.cutoff * oct(m('brightness'), 6), 60, 20000);
    p.ampEnv.a = clamp(p.ampEnv.a * oct(m('attack'), 10), 0.001, 4);
    p.ampEnv.r = clamp(p.ampEnv.r * oct(m('length'), 4), 0.005, 8);
    p.ampEnv.d = clamp(p.ampEnv.d * oct(m('length'), 4), 0.01, 8);
    p.tune = (p.tune || 0) + Math.round((m('tune') - 0.5) * 24);
  } else if (kind === 'fm') {
    const br = m('brightness');
    p.index = clamp(p.index * oct(br, 4), 0, 30);
    p.tone = clamp(p.tone * oct(br, 3), 300, 20000);
    const ln = m('length');
    p.ampEnv.d = clamp(p.ampEnv.d * oct(ln, 4), 0.01, 10); p.ampEnv.r = clamp(p.ampEnv.r * oct(ln, 3), 0.005, 8);
    p.indexEnv.d = clamp(p.indexEnv.d * oct(ln, 3), 0.01, 10);
    const mt = m('metal');
    if (mt !== 0.5) { // push the ratio away from whole numbers → inharmonic, bell/metal overtones
      const r = p.mod.ratio;
      p.mod.ratio = clamp(mt > 0.5 ? r + (mt - 0.5) * 2 * 0.414 * Math.max(1, r) : Math.round(r) + (r - Math.round(r)) * mt * 2, 0.125, 16);
    }
    const st = m('strike');
    p.indexEnv.a = clamp(p.indexEnv.a * oct(st, -4), 0.0005, 2); p.ampEnv.a = clamp(p.ampEnv.a * oct(st, -4), 0.0005, 2);
    p.velIndex = clamp(p.velIndex + (st - 0.5) * 0.6, 0, 1);
    const wb = m('wobble');
    p.vibrato = { ...p.vibrato, depth: wb > 0.5 ? Math.max(p.vibrato.depth, (wb - 0.5) * 60) : p.vibrato.depth * wb * 2 };
  }
  return p;
}

export function createInstrument(ctx, dest, inst, getBuffer) {
  const p = effectiveParams(inst);
  if (inst.kind === 'drums') return new DrumMachine(ctx, dest, p, getBuffer);
  if (inst.kind === 'sampler') return new Sampler(ctx, dest, p, getBuffer);
  if (inst.kind === 'fm') return new FMSynth(ctx, dest, p);
  return new Synth(ctx, dest, p);
}

/* ---------- presets ---------- */
let presetCache = null;
const PRESET_FILES = { synth: 'synth.json', drums: 'drums.json', sampler: 'sampler.json', fm: 'fm.json' };

/** Built-in presets: { synth: [...], drums: [...], sampler: [...] } */
export async function loadPresets() {
  if (presetCache) return presetCache;
  const out = {};
  for (const [kind, file] of Object.entries(PRESET_FILES)) {
    try {
      const r = await fetch(new URL(`../../presets/${file}`, import.meta.url));
      out[kind] = (await r.json()).presets.map(x => ({ ...x, kind, builtIn: true }));
    } catch (e) { console.warn('preset load failed', file, e); out[kind] = []; }
  }
  presetCache = out;
  return out;
}
export const builtInPresets = () => presetCache || { synth: [], drums: [], sampler: [], fm: [] };
/** For tests (Node has no fetch for local files). */
export function setPresets(obj) { presetCache = obj; }

/** Instrument object for a track from a preset. */
export function instrumentFromPreset(preset) {
  if (preset.kind === 'drums') return newDrumInstrument(preset);
  return { kind: preset.kind, preset: preset.name, params: JSON.parse(JSON.stringify(preset.params || {})), macros: {} };
}

export function defaultInstrument(kind) {
  const list = builtInPresets()[kind] || [];
  if (list.length) return instrumentFromPreset(list[0]);
  if (kind === 'drums') return newDrumInstrument(null);
  return { kind, preset: 'Init', params: {}, macros: {} };
}
