// Every synth setting Sound Lab shows, with its range and how the slider moves. The sound itself is
// made by shared/sfx-render.js (the same renderer Audio Lab uses), so both tools sound identical.
import { SFX_DEFAULTS } from '../../shared/sfx-render.js';

export const WAVES = [
  { value: 'square', label: '⊓ Square', hint: 'Classic chiptune' },
  { value: 'triangle', label: '△ Triangle', hint: 'Soft, round' },
  { value: 'sine', label: '∿ Sine', hint: 'Pure, gentle' },
  { value: 'saw', label: '⩘ Saw', hint: 'Buzzy, bright' },
  { value: 'noise', label: '░ Noise', hint: 'Explosions, hits, wind' },
];

// scale: 'log' for pitches and filters (equal steps sound equal), 'sqrt' for times (fine control
// near zero), 'lin' otherwise. `off` = the value meaning "switched off" (shown as Off).
export const PARAMS = [
  { key: 'freq', group: 'pitch', label: 'Pitch', min: 30, max: 4000, scale: 'log', unit: 'Hz', digits: 0 },
  { key: 'freqEnd', group: 'pitch', label: 'Slide to', min: 30, max: 4000, scale: 'log', unit: 'Hz', digits: 0, nullable: true, hint: 'Pitch at the end of the sound' },
  { key: 'slideCurve', group: 'pitch', label: 'Slide shape', min: 0.25, max: 4, scale: 'log', digits: 2, hint: 'Below 1: fast then slow · above 1: slow then fast' },
  { key: 'duty', group: 'pitch', label: 'Pulse width', min: 0.05, max: 0.95, scale: 'lin', digits: 2, hint: 'Square wave only: thin or hollow' },
  { key: 'vibratoDepth', group: 'pitch', label: 'Vibrato', min: 0, max: 2, scale: 'lin', unit: 'st', digits: 2, off: 0 },
  { key: 'vibratoRate', group: 'pitch', label: 'Vibrato speed', min: 0.5, max: 30, scale: 'log', unit: 'Hz', digits: 1 },
  { key: 'arpAt', group: 'pitch', label: 'Jump after', min: 0, max: 1, scale: 'sqrt', unit: 's', digits: 3, off: 0, hint: 'Pitch jump, like a coin "bling"' },
  { key: 'arpSemitones', group: 'pitch', label: 'Jump by', min: -24, max: 24, scale: 'lin', unit: 'st', digits: 0, step: 1 },
  { key: 'repeat', group: 'pitch', label: 'Repeat every', min: 0, max: 0.5, scale: 'sqrt', unit: 's', digits: 3, off: 0, hint: 'Restarts the slide and jump: power-ups, alarms' },
  { key: 'attack', group: 'env', label: 'Attack', min: 0, max: 1, scale: 'sqrt', unit: 's', digits: 3, hint: 'Fade in' },
  { key: 'sustain', group: 'env', label: 'Hold', min: 0, max: 2, scale: 'sqrt', unit: 's', digits: 3 },
  { key: 'punch', group: 'env', label: 'Punch', min: 0, max: 1, scale: 'lin', digits: 2, off: 0, hint: 'Extra loud start' },
  { key: 'decay', group: 'env', label: 'Fade out', min: 0.005, max: 3, scale: 'sqrt', unit: 's', digits: 3 },
  { key: 'tremoloDepth', group: 'env', label: 'Tremolo', min: 0, max: 1, scale: 'lin', digits: 2, off: 0, hint: 'Volume wobble' },
  { key: 'tremoloRate', group: 'env', label: 'Tremolo speed', min: 0.5, max: 40, scale: 'log', unit: 'Hz', digits: 1 },
  { key: 'lowpass', group: 'fx', label: 'Muffle (low-pass)', min: 100, max: 20000, scale: 'log', unit: 'Hz', digits: 0, hint: 'Lower = darker' },
  { key: 'highpass', group: 'fx', label: 'Thin (high-pass)', min: 0, max: 8000, scale: 'sqrt', unit: 'Hz', digits: 0, off: 0, hint: 'Higher = thinner, less bass' },
  { key: 'crush', group: 'fx', label: 'Crunch', min: 0, max: 1, scale: 'lin', digits: 2, off: 0, hint: 'Lo-fi bit crusher' },
  { key: 'volume', group: 'fx', label: 'Volume', min: 0, max: 1, scale: 'lin', digits: 2 },
];
export const GROUPS = [
  { id: 'pitch', label: '🎵 Pitch' },
  { id: 'env', label: '📈 Shape' },
  { id: 'fx', label: '🎛️ Tone' },
];
export const byKey = Object.fromEntries(PARAMS.map(d => [d.key, d]));

/** Slider position 0..1 → value, and back. */
export function fromSlider(d, u) {
  u = Math.max(0, Math.min(1, u));
  let v;
  if (d.scale === 'log') v = d.min * Math.pow(d.max / d.min, u);
  else if (d.scale === 'sqrt') v = d.min + (d.max - d.min) * u * u;
  else v = d.min + (d.max - d.min) * u;
  if (d.step) v = Math.round(v / d.step) * d.step;
  return round(v, d.digits);
}
export function toSlider(d, v) {
  if (v == null) return 0;
  v = Math.max(d.min, Math.min(d.max, v));
  if (d.scale === 'log') return Math.log(v / d.min) / Math.log(d.max / d.min);
  if (d.scale === 'sqrt') return Math.sqrt((v - d.min) / (d.max - d.min));
  return (v - d.min) / (d.max - d.min);
}
export const round = (v, digits = 3) => { const k = Math.pow(10, digits); return Math.round(v * k) / k; };

export function formatValue(d, v) {
  if (v == null || (d.off != null && v === d.off)) return 'Off';
  const s = d.digits === 0 ? String(Math.round(v)) : String(round(v, d.digits));
  return d.unit ? `${s} ${d.unit}` : s;
}

/** A complete, clamped parameter set (missing keys get defaults; unknown keys dropped). */
export function cleanParams(raw) {
  const p = { ...SFX_DEFAULTS };
  const r = raw && typeof raw === 'object' ? raw : {};
  p.wave = WAVES.some(w => w.value === r.wave) ? r.wave : SFX_DEFAULTS.wave;
  for (const d of PARAMS) {
    const v = r[d.key];
    if (d.nullable && v == null) { p[d.key] = null; continue; }
    if (typeof v === 'number' && Number.isFinite(v)) p[d.key] = Math.max(d.min, Math.min(d.max, v));
  }
  return p;
}

/** Length of the sound in seconds. */
export const durationOf = p => Math.max(0.01, p.attack + p.sustain + p.decay);
