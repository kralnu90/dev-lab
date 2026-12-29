// The whole voice chain, used for the preview AND the export: the same call with the same settings gives the same
// samples, so what you hear is what lands in the WAV.
//
//   recording → trim → pitch / size / speed (+ shadow voice) → clean up → tone → character effects
//             → fades → echo → room → loudness → limiter
import { biquad, filter, dbToGain, levels, percentile, resample, clamp } from './util.js';
import { analyse, resynth } from './shift.js';
import * as FX from './fx.js';
import { cleanVoice } from '../params.js';

export const MAX_TAKE_SEC = 600;

/** Step 1, once per take: right sample rate, rumble out, pitch found. channels are mixed to mono. */
export async function prepare(channels, fromRate, sr, step = async () => {}) {
  let x = channels[0];
  if (channels.length > 1) { x = new Float32Array(channels[0].length); for (const c of channels) for (let i = 0; i < x.length; i++) x[i] += c[i] / channels.length; }
  await step(0.02);
  x = resample(x, fromRate, sr);
  await step(0.15);
  filter(x, biquad('highpass', sr, 60), biquad('highpass', sr, 40));
  // Bring speech to the working level, so every later stage behaves the same on quiet and loud takes.
  const lv = levels(x, sr, 0.05, 0.02).rms, top = percentile(lv, 0.95), loud = Array.from(lv).filter(v => v > top * 0.18);
  const speech = loud.length ? Math.sqrt(loud.reduce((s, v) => s + v * v, 0) / loud.length) : 0;
  const stageDb = speech > 1e-5 ? clamp(FX.LEVEL - 20 * Math.log10(speech), -30, 50) : 0;
  const g = dbToGain(stageDb); for (let i = 0; i < x.length; i++) x[i] *= g;
  await step(0.25);
  const a = analyse(x, sr);
  await step(1);
  return { a, sr, stageDb, noise: percentile(lv, 0.08) * g, cache: {} };
}

/**
 * Where the talking starts and stops (samples), inside [from, to). The threshold follows the room's own noise, and
 * the cut is made 90 ms before the first sound, after stepping back over any quiet lead-in (an "h" or a soft "s").
 */
export function speechBounds(p, from, to) {
  const { a: { x }, sr } = p, { hop, rms } = levels(x, sr, 0.02, 0.005), i0 = Math.ceil(from / hop), i1 = Math.min(rms.length, Math.floor(to / hop));
  const lv = rms.subarray(i0, i1), floor = Math.max(percentile(lv, 0.05), 1e-5), speech = dbToGain(FX.LEVEL);
  const on = clamp(floor * 4, speech * 0.02, speech * 0.2), soft = clamp(floor * 1.8, speech * 0.006, on);
  let s = -1, e = -1;
  for (let i = i0; i < i1 - 3; i++) if (rms[i] > on && rms[i + 1] > on && rms[i + 3] > on) { s = i; break; }
  if (s < 0) return null;
  for (let i = i1 - 1; i >= i0 + 3; i--) if (rms[i] > on && rms[i - 1] > on && rms[i - 3] > on) { e = i; break; }
  for (let k = 0; k < 40 && s > i0 && rms[s - 1] > soft; k++) s--;
  for (let k = 0; k < 60 && e < i1 - 1 && rms[e + 1] > soft; k++) e++;
  return [Math.max(from, Math.round(s * hop - sr * 0.09)), Math.min(to, Math.round((e + 1) * hop + sr * 0.16))];
}

/**
 * @param p      prepare() result
 * @param voice  settings (params.js)
 * @param edit   { start, end (seconds or null), fadeIn, fadeOut (ms) }
 * @returns { channels, sampleRate, start, end (seconds used from the recording), tempo, gainDb, lufs, peakDb, silent }
 */
export async function renderVoice(p, voice, edit = {}, { stereo = false, step = async () => {} } = {}) {
  const v = cleanVoice(voice), { a, sr } = p, N = a.x.length;
  let from = clamp(Math.round((edit.start || 0) * sr), 0, N), to = clamp(edit.end == null ? N : Math.round(edit.end * sr), 0, N), silent = false;
  if (to - from < sr * 0.05) { from = Math.max(0, Math.min(from, N - Math.round(sr * 0.05))); to = Math.min(N, from + Math.round(sr * 0.05)); }
  if (v.trimSilence) { const b = speechBounds(p, from, to); if (b) [from, to] = b; else silent = true; }

  const tempo = v.speed / 100, rough = v.rough / 100;
  const core = { semitones: v.pitch, size: 1 + v.size / 100, tempo, melody: v.melody / 100, rough, from, to };
  const key = JSON.stringify(core); // changing only effects reuses the resynthesis
  if (p.cache.key !== key) p.cache = { key, dry: resynth(a, core) };
  await step(0.45);
  let x = Float32Array.from(p.cache.dry);
  if (v.shadow > 0) {
    if (p.cache.dir !== v.shadowDir) { const d = v.shadowDir === 'down' ? -1 : 1; p.cache.shadow = resynth(a, { ...core, semitones: v.pitch + 12 * d, size: core.size * (d < 0 ? 0.92 : 1.06), rough: rough * 0.5 }); p.cache.dir = v.shadowDir; }
    const s = v.shadow / 100, sh = p.cache.shadow; for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 - 0.35 * s) + sh[i] * 0.95 * s;
    await step(0.55);
  }
  if (v.cleanup) { FX.gate(x, sr, v.gate); FX.deEss(x, sr, v.deess); FX.compress(x, sr, v.comp / 100); }
  await step(0.65);
  FX.tone(x, sr, v); FX.grit(x, sr, rough); FX.air(x, sr, v.air / 100); FX.robot(x, sr, v.robot / 100); FX.radio(x, sr, v.radio / 100);
  FX.fades(x, sr, edit.fadeIn || 0, edit.fadeOut || 0);
  await step(0.75);
  let ch = stereo ? [x, Float32Array.from(x)] : [x];
  ch = FX.chorus(ch, sr, v.chorus / 100);
  ch = FX.echo(ch, sr, v.echo / 100, v.echoTime);
  ch = FX.reverb(ch, sr, v.space / 100, v.reverbSize / 100);
  await step(0.88);
  const dryLen = x.length, f = FX.finish(ch, sr, { normalize: v.normalize && !silent, volume: v.volume, gainDb: -p.stageDb });
  ch = f.channels;
  // drop the inaudible end of an echo or room tail
  let end = ch[0].length; const quiet = dbToGain(-62);
  while (end > dryLen && ch.every(c => Math.abs(c[end - 1]) < quiet)) end--;
  if (end < ch[0].length || end > dryLen) { end = Math.min(ch[0].length, end + Math.round(sr * 0.01)); ch = ch.map(c => { const o = c.slice(0, end), q = Math.min(Math.round(sr * 0.02), end - dryLen); for (let i = 0; i < q; i++) o[end - 1 - i] *= i / q; return o; }); }
  let pk = 0; for (const c of ch) for (let i = 0; i < c.length; i++) { const q = Math.abs(c[i]); if (q > pk) pk = q; }
  await step(1);
  return { channels: ch, sampleRate: sr, start: from / sr, end: to / sr, tempo, gainDb: f.gainDb, lufs: FX.loudnessOf(ch, sr), peakDb: pk > 0 ? 20 * Math.log10(pk) : -Infinity, silent, medianHz: a.median, outHz: a.median * Math.pow(2, v.pitch / 12) };
}
