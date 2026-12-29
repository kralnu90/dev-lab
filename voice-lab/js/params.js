// Every voice setting: its slider, its default and its plain-English hint. One flat object of these is "a voice"
// (what presets, characters, line tweaks, exports and the manifest all hold).
import { clamp } from './dsp/util.js';

const st = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} st`;
const signed = (v, unit = '', d = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}${unit}`;

export const PARAMS = [
  // the simple sliders
  { key: 'pitch', label: 'Pitch', min: -12, max: 12, step: 0.1, def: 0, group: 'main', centre: true, lo: 'Lower', hi: 'Higher', show: st, hint: 'How high the voice sounds. 12 st is an octave.' },
  { key: 'size', label: 'Voice size', min: -40, max: 40, step: 1, def: 0, group: 'main', centre: true, lo: 'Bigger / deeper body', hi: 'Smaller / lighter body', show: v => signed(v, '%'), hint: 'The size of the throat and mouth (formants). This, not pitch, does most of the work in a feminine voice.' },
  { key: 'speed', label: 'Speed', min: 50, max: 150, step: 1, def: 100, group: 'main', centre: true, lo: 'Slower', hi: 'Faster', show: v => `${v}%`, hint: 'Faster or slower, with the pitch left alone.' },
  { key: 'warmth', label: 'Warmth', min: -10, max: 10, step: 1, def: 0, group: 'main', centre: true, lo: 'Less chest', hi: 'More chest', show: v => signed(v), hint: 'Weight in the low end.' },
  { key: 'brightness', label: 'Brightness', min: -10, max: 10, step: 1, def: 0, group: 'main', centre: true, lo: 'Duller', hi: 'Crisper', show: v => signed(v), hint: 'Sparkle in the top end.' },
  { key: 'rough', label: 'Roughness', min: 0, max: 100, step: 1, def: 0, group: 'main', lo: 'Smooth', hi: 'Growl', hint: 'Grit and growl, so your throat doesn\'t have to.' },
  { key: 'space', label: 'Space', min: 0, max: 100, step: 1, def: 0, group: 'main', lo: 'Close up', hi: 'Big room', hint: 'Reverb: how much of a room you hear. The size is in Advanced.' },
  { key: 'echo', label: 'Echo', min: 0, max: 100, step: 1, def: 0, group: 'main', lo: 'None', hi: 'Lots', hint: 'Repeats that fade away.' },
  { key: 'volume', label: 'Volume', min: -24, max: 12, step: 0.5, def: 0, group: 'main', centre: true, lo: 'Quieter', hi: 'Louder', show: v => signed(v, ' dB', 1), hint: 'Louder or quieter than the lab\'s usual dialogue level. It can never clip.' },
  // advanced
  { key: 'bass', label: 'Bass', min: -12, max: 12, step: 0.5, def: 0, group: 'eq', centre: true, show: v => signed(v, ' dB', 1), hint: 'Below about 220 Hz. Warmth adds to this.' },
  { key: 'mid', label: 'Mid', min: -12, max: 12, step: 0.5, def: 0, group: 'eq', centre: true, show: v => signed(v, ' dB', 1), hint: 'Around 1.8 kHz: how forward the words are.' },
  { key: 'treble', label: 'Treble', min: -12, max: 12, step: 0.5, def: 0, group: 'eq', centre: true, show: v => signed(v, ' dB', 1), hint: 'Above about 4.5 kHz. Brightness adds to this.' },
  { key: 'melody', label: 'Melody', min: 0, max: 200, step: 5, def: 100, group: 'body', centre: true, lo: 'Flat, robotic', hi: 'Sing-song', show: v => `${v}%`, hint: 'How much the pitch moves as you talk. 100% is how you said it, 0% is one note.' },
  { key: 'air', label: 'Air / breathiness', min: 0, max: 100, step: 1, def: 0, group: 'body', hint: 'Soft breath mixed in with the voice.' },
  { key: 'nasal', label: 'Body resonance / nasal', min: 0, max: 100, step: 1, def: 0, group: 'body', hint: 'Talking through the nose.' },
  { key: 'robot', label: 'Robot', min: 0, max: 100, step: 1, def: 0, group: 'fx', hint: 'Metallic buzz (ring modulation).' },
  { key: 'chorus', label: 'Chorus / doubling', min: 0, max: 100, step: 1, def: 0, group: 'fx', hint: 'As if two or three people say it together.' },
  { key: 'shadow', label: 'Shadow voice', min: 0, max: 100, step: 1, def: 0, group: 'fx', hint: 'A second voice an octave away, blended underneath. Demons and ghosts.' },
  { key: 'radio', label: 'Radio', min: 0, max: 100, step: 1, def: 0, group: 'fx', hint: 'Walkie-talkie: narrow, squashed and gritty.' },
  { key: 'reverbSize', label: 'Room size', min: 0, max: 100, step: 1, def: 35, group: 'space', lo: 'Inside a helmet', hi: 'Cathedral', hint: 'What kind of room Space puts you in.' },
  { key: 'echoTime', label: 'Echo time', min: 60, max: 800, step: 10, def: 280, group: 'space', show: v => `${v} ms`, hint: 'The gap between repeats.' },
  { key: 'gate', label: 'Noise gate', min: -70, max: -30, step: 1, def: -50, group: 'clean', show: v => `${v} dB`, hint: 'Hushes room noise between words. Higher hushes more. Part of Clean up.' },
  { key: 'deess', label: 'De-ess', min: 0, max: 100, step: 1, def: 40, group: 'clean', hint: 'Softens sharp S sounds. Part of Clean up.' },
  { key: 'comp', label: 'Compressor', min: 0, max: 100, step: 1, def: 35, group: 'clean', hint: 'Evens out loud and quiet words. Part of Clean up.' },
];
export const BY_KEY = Object.fromEntries(PARAMS.map(p => [p.key, p]));
export const GROUPS = [['eq', '3-band EQ'], ['body', 'Voice body'], ['fx', 'Character effects'], ['space', 'Room and echo'], ['clean', 'Clean up']];
export const SWITCHES = [
  { key: 'cleanup', label: 'Clean up recording', def: true, hint: 'Noise gate, softer S sounds and gentle levelling' },
  { key: 'trimSilence', label: 'Trim silence', def: true, hint: 'Cuts the quiet before and after, with a little left so soft word starts survive' },
  { key: 'normalize', label: 'Normalise volume', def: true, hint: 'Every line comes out equally loud' },
];
export const SHADOW_DIRS = [{ value: 'down', label: 'Octave down' }, { value: 'up', label: 'Octave up' }];

export const DEFAULTS = Object.freeze({ ...Object.fromEntries(PARAMS.map(p => [p.key, p.def])), shadowDir: 'down', ...Object.fromEntries(SWITCHES.map(s => [s.key, s.def])) });

/** Any object → a complete, in-range voice (missing values become defaults, junk is dropped). */
export function cleanVoice(v) {
  const o = {}, src = v && typeof v === 'object' ? v : {};
  for (const p of PARAMS) {
    const n = src[p.key] === null || src[p.key] === '' || typeof src[p.key] === 'boolean' ? NaN : Number(src[p.key]);
    o[p.key] = Number.isFinite(n) ? +clamp(p.min + Math.round((n - p.min) / p.step) * p.step, p.min, p.max).toFixed(2) : p.def;
  }
  o.shadowDir = src.shadowDir === 'up' ? 'up' : 'down';
  for (const s of SWITCHES) o[s.key] = typeof src[s.key] === 'boolean' ? src[s.key] : s.def;
  return o;
}
export const sameVoice = (a, b) => { const x = cleanVoice(a), y = cleanVoice(b); return Object.keys(x).every(k => x[k] === y[k]); };
export const formatParam = (key, v) => { const p = BY_KEY[key]; return p.show ? p.show(v) : String(Math.round(v)); };

/** "+4.0 st · size +18% · speed 102%": the short summary on cards. */
export function voiceSummary(v) {
  const c = cleanVoice(v), out = [];
  if (c.pitch) out.push(formatParam('pitch', c.pitch));
  if (c.size) out.push('size ' + formatParam('size', c.size));
  if (c.speed !== 100) out.push('speed ' + c.speed + '%');
  for (const k of ['rough', 'robot', 'radio', 'shadow', 'space', 'echo']) if (c[k] >= 15 && out.length < 5) out.push(BY_KEY[k].label.toLowerCase());
  return out.join(' · ') || 'your natural voice';
}
