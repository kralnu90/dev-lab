// Sound Lab documents. A sound is either
//  - 'synth': settings for shared/sfx-render.js (tiny, fully re-editable), or
//  - 'sample': recorded/imported audio plus non-destructive edits (trim, pitch, fades …).
// Pure functions (no DOM) so Node can test them.
import { renderSfx } from '../../shared/sfx-render.js';
import { cleanParams, durationOf } from './params.js';
import { processSample, cleanEdits, MAX_SAMPLE_SEC } from './sample.js';
import { encodeWAV, parseWAV } from '../../audio-lab/js/util/wav.js';

export const SAMPLE_RATE = 44100;
export const HANDOFF_TO_AUDIO = 'kdl:handoff:audio-lab';   // Sound Lab → Audio Lab (sfx asset)
export const HANDOFF_FROM_AUDIO = 'kdl:handoff:sound-lab'; // Audio Lab → Sound Lab (sample asset)

export function uid() {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return Date.now().toString(36) + '-' + [...a].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
}

export function newSynth(params, { name = 'Sound', category = 'random' } = {}) {
  const now = Date.now();
  return { id: uid(), kind: 'synth', name: String(name).slice(0, 60), category, params: cleanParams(params), created: now, modified: now, autoName: false };
}

export function newSample(channels, sampleRate, { name = 'Sample', source = 'import' } = {}) {
  const max = Math.round(MAX_SAMPLE_SEC * sampleRate);
  const chs = channels.slice(0, 2).map(c => Float32Array.from(c.length > max ? c.subarray(0, max) : c));
  const now = Date.now();
  return { id: uid(), kind: 'sample', name: String(name).slice(0, 60), source, sample: { channels: chs, sampleRate, edits: cleanEdits({}, chs[0].length / sampleRate) }, created: now, modified: now };
}

export const isSynth = s => s.kind === 'synth';
export function durationSec(s) {
  if (isSynth(s)) return durationOf(s.params);
  const { channels, sampleRate, edits } = s.sample;
  const raw = channels[0].length / sampleRate;
  return Math.max(0.001, (raw - edits.trimStart - edits.trimEnd) / Math.pow(2, (edits.pitch || 0) / 12));
}

/** The finished audio: { channels: Float32Array[], sampleRate }. */
export function renderSound(s, sampleRate = SAMPLE_RATE) {
  if (isSynth(s)) return { channels: [renderSfx(s.params, sampleRate)], sampleRate };
  return { channels: processSample(s.sample.channels, s.sample.sampleRate, s.sample.edits), sampleRate: s.sample.sampleRate };
}

/** Change the sample rate (linear), for "export at 22 kHz" and odd imported rates. */
export function resample(channels, from, to) {
  if (from === to) return channels;
  const n = Math.max(1, Math.round(channels[0].length * to / from)), k = from / to;
  return channels.map(c => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * k, j = Math.floor(x), f = x - j; o[i] = (c[j] || 0) * (1 - f) + (c[j + 1] ?? c[j] ?? 0) * f; } return o; });
}

/** WAV bytes for a sound. opts: { sampleRate, bitDepth, normalize } */
export function soundToWav(s, { sampleRate = SAMPLE_RATE, bitDepth = 16, normalize = false } = {}) {
  let { channels, sampleRate: sr } = renderSound(s, sampleRate);
  if (sr !== sampleRate) channels = resample(channels, sr, sampleRate);
  if (normalize) {
    let pk = 0;
    for (const c of channels) for (const v of c) pk = Math.max(pk, Math.abs(v));
    if (pk > 1e-6) { const k = 0.891 / pk; channels = channels.map(c => c.map(v => v * k)); }
  }
  return new Uint8Array(encodeWAV(channels, sampleRate, bitDepth));
}

export const slug = s => (String(s || 'sound').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 40)) || 'sound';

export function bytesToB64(u8) {
  if (typeof Buffer !== 'undefined') return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(b64) {
  const str = String(b64).replace(/^data:[^,]*,/, '');
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'base64'));
  const bin = atob(str), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

/**
 * The shared `sfx` asset (shared/ASSET-FORMAT.md). Synths carry their settings (re-editable anywhere
 * that has the renderer) and, if asked, the audio too; samples always carry audio (a WAV, base64).
 */
export function toAssetData(s, { withAudio = !isSynth(s), sampleRate = SAMPLE_RATE } = {}) {
  const data = { kind: s.kind, durationSec: Math.round(durationSec(s) * 1000) / 1000, sampleRate };
  if (isSynth(s)) { data.params = { ...s.params }; data.category = s.category; }
  else data.edits = { ...s.sample.edits };
  if (withAudio) { data.audio = bytesToB64(soundToWav(s, { sampleRate })); data.mime = 'audio/wav'; }
  return data;
}

/** A sound from an `sfx` asset (Sound Lab's own JSON, or one Audio Lab made). */
export function fromSfxAsset(a) {
  if (!a || typeof a !== 'object' || a.type !== 'sfx' || !a.data) throw new Error('This is not a sound effect (sfx) file.');
  const d = a.data, name = a.name || 'Sound';
  if (d.params) return newSynth(d.params, { name, category: d.category || 'random' });
  if (d.audio) return sampleFromWavB64(d.audio, name, 'import');
  if (Array.isArray(d.variations)) throw new Error('This file lists several sounds (a variation set). Open the WAV files themselves instead.');
  throw new Error('This sound has neither settings nor audio inside.');
}

/** A `sample` asset from Audio Lab's "Send to Sound Lab". */
export function fromSampleAsset(a) {
  if (!a || a.type !== 'sample' || !a.data || !a.data.audio) throw new Error('The sound sent from Audio Lab was empty or damaged.');
  return sampleFromWavB64(a.data.audio, a.name || 'From Audio Lab', 'audio-lab');
}

export function sampleFromWavB64(b64, name, source) {
  const u = b64ToBytes(b64);
  const w = parseWAV(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength));
  return newSample(w.channels, w.sampleRate, { name, source });
}

/** Make sure a sound read from storage has every field. */
export function normalizeSound(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) throw new Error('Not a Sound Lab sound');
  const base = { id: raw.id, name: String(raw.name || 'Sound').slice(0, 60), created: raw.created || Date.now(), modified: raw.modified || Date.now(), favourite: !!raw.favourite, autoName: !!raw.autoName };
  if (raw.kind === 'sample') {
    const sm = raw.sample || {};
    const channels = (sm.channels || []).slice(0, 2).map(c => (c instanceof Float32Array ? c : Float32Array.from(c)));
    if (!channels.length || !channels[0].length || !(sm.sampleRate > 0)) throw new Error('A sample has no audio');
    return { ...base, kind: 'sample', source: raw.source || 'import', sample: { channels, sampleRate: sm.sampleRate, edits: cleanEdits(sm.edits, channels[0].length / sm.sampleRate) } };
  }
  return { ...base, kind: 'synth', category: raw.category || 'random', params: cleanParams(raw.params) };
}

export function cloneSound(s) {
  const c = { ...s };
  if (s.params) c.params = { ...s.params };
  if (s.sample) c.sample = { ...s.sample, channels: s.sample.channels, edits: { ...s.sample.edits } }; // audio itself never changes
  return c;
}
