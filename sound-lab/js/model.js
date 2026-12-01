// Sound Lab documents. A sound is either
//  - 'synth': settings for shared/sfx-render.js (tiny, fully re-editable), or
//  - 'sample': recorded/imported audio plus non-destructive edits (trim, pitch, fades …).
// Any sound can also have up to 3 extra layers (other synths or samples, each with a start time and
// volume) and effects (drive, echo, reverb). Pure functions (no DOM) so Node can test them.
import { renderSfx } from '../../shared/sfx-render.js';
import { cleanParams, durationOf } from './params.js';
import { processSample, cleanEdits, MAX_SAMPLE_SEC } from './sample.js';
import { cleanFx, anyFx, fxTail, applyFx, mixLayers, limit } from './fx.js';
import { mutate } from './generate.js';
import { encodeWAV, parseWAV } from '../../audio-lab/js/util/wav.js';

export const SAMPLE_RATE = 44100;
export const MAX_LAYERS = 3; // extra layers on top of the sound itself (4 in total)
export const HANDOFF_TO_AUDIO = 'kdl:handoff:audio-lab';   // Sound Lab → Audio Lab (sfx asset)
export const HANDOFF_FROM_AUDIO = 'kdl:handoff:sound-lab'; // Audio Lab → Sound Lab (sample asset)

export function uid() {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return Date.now().toString(36) + '-' + [...a].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
}

export function newSynth(params, { name = 'Sound', category = 'random' } = {}) {
  const now = Date.now();
  return { id: uid(), kind: 'synth', name: String(name).slice(0, 60), category, params: cleanParams(params), created: now, modified: now, autoName: false, layers: [], fx: cleanFx(null) };
}

export function newSample(channels, sampleRate, { name = 'Sample', source = 'import' } = {}) {
  const max = Math.round(MAX_SAMPLE_SEC * sampleRate);
  const chs = channels.slice(0, 2).map(c => Float32Array.from(c.length > max ? c.subarray(0, max) : c));
  const now = Date.now();
  return { id: uid(), kind: 'sample', name: String(name).slice(0, 60), source, sample: { channels: chs, sampleRate, edits: cleanEdits({}, chs[0].length / sampleRate) }, created: now, modified: now, layers: [], fx: cleanFx(null) };
}

export const isSynth = s => s.kind === 'synth';

/* A "source" is the sound part of a sound or a layer: { kind:'synth', params } or { kind:'sample', sample }. */
function sourceDuration(src) {
  if (src.kind === 'synth') return durationOf(src.params);
  const { channels, sampleRate, edits } = src.sample;
  const raw = channels[0].length / sampleRate;
  return Math.max(0.001, (raw - edits.trimStart - edits.trimEnd) / Math.pow(2, (edits.pitch || 0) / 12));
}
function renderSource(src, sampleRate) {
  if (src.kind === 'synth') return { channels: [renderSfx(src.params, sampleRate)], sampleRate };
  return { channels: processSample(src.sample.channels, src.sample.sampleRate, src.sample.edits), sampleRate: src.sample.sampleRate };
}
export const activeLayers = s => (s.layers || []).filter(l => !l.muted);
/** One layer on its own (for its ▶ button). */
export const renderLayer = (l, sampleRate = SAMPLE_RATE) => renderSource(l.src, sampleRate);
/** Does the sound need the full mix (layers or effects), or is it just its own source? */
export const isPlain = s => !activeLayers(s).length && !anyFx(s.fx);

export function durationSec(s) {
  let d = sourceDuration(s);
  for (const l of activeLayers(s)) d = Math.max(d, l.offset + sourceDuration(l.src));
  return d + (anyFx(s.fx) ? fxTail(s.fx) : 0);
}

/** The finished audio: { channels: Float32Array[], sampleRate }. */
export function renderSound(s, sampleRate = SAMPLE_RATE) {
  if (isPlain(s)) return renderSource(s, sampleRate);
  // Full mix at one rate: the sound itself at 0 s, then each layer at its start time.
  const at = src => { const r = renderSource(src, sampleRate); return r.sampleRate === sampleRate ? r.channels : resample(r.channels, r.sampleRate, sampleRate); };
  const parts = [{ channels: at(s), offset: 0, gain: 1 }, ...activeLayers(s).map(l => ({ channels: at(l.src), offset: l.offset, gain: Math.pow(10, l.gainDb / 20) }))];
  let out = mixLayers(parts, sampleRate);
  if (anyFx(s.fx)) out = applyFx(out, sampleRate, s.fx);
  return { channels: limit(out), sampleRate };
}

/* ---------- layers ---------- */

/** A layer made from (a copy of) another sound's source. Recorded audio is shared, never changed. */
export function layerFrom(sound, { offset = 0, gainDb = 0 } = {}) {
  const src = isSynth(sound) ? { kind: 'synth', params: { ...sound.params }, category: sound.category } : { kind: 'sample', sample: { ...sound.sample, edits: { ...sound.sample.edits } } };
  return { id: uid(), name: String(sound.name || 'Layer').slice(0, 60), offset: clampN(offset, 0, 2), gainDb: clampN(gainDb, -24, 6), muted: false, src };
}
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(+v) ? +v : lo));
function cleanLayer(l) {
  if (!l || !l.src) return null;
  let src;
  if (l.src.kind === 'sample') {
    const sm = l.src.sample || {};
    const channels = (sm.channels || []).slice(0, 2).map(c => (c instanceof Float32Array ? c : Float32Array.from(c)));
    if (!channels.length || !channels[0].length || !(sm.sampleRate > 0)) return null;
    src = { kind: 'sample', sample: { channels, sampleRate: sm.sampleRate, edits: cleanEdits(sm.edits, channels[0].length / sm.sampleRate) } };
  } else src = { kind: 'synth', params: cleanParams(l.src.params), category: l.src.category || 'random' };
  return { id: l.id || uid(), name: String(l.name || 'Layer').slice(0, 60), offset: clampN(l.offset, 0, 2), gainDb: clampN(l.gainDb, -24, 6), muted: !!l.muted, src };
}

/* ---------- variation sets ---------- */

/**
 * `count` slightly different versions (for games: pick one at random each time, so a sound never
 * gets tiring). amount 0..1: how different. Synths are mutated; samples get small pitch and volume
 * changes; layers vary too. Seeded, so the same seed gives the same set.
 */
export function makeVariations(s, { count = 5, amount = 0.5, seed = 1 } = {}) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const v = cloneSound(s);
    const r = rand(seed * 977 + i * 131);
    const varySample = sm => ({ ...sm, edits: cleanEdits({ ...sm.edits, pitch: sm.edits.pitch + (r() * 2 - 1) * amount * 2, gainDb: sm.edits.gainDb + (r() * 2 - 1) * amount * 2 }, sm.channels[0].length / sm.sampleRate) });
    if (isSynth(v)) v.params = mutate(v.params, 0.02 + amount * 0.1, seed * 7919 + i * 104729);
    else v.sample = varySample(v.sample);
    v.layers = (v.layers || []).map((l, k) => ({ ...l, src: l.src.kind === 'synth' ? { ...l.src, params: mutate(l.src.params, 0.02 + amount * 0.1, seed * 31 + i * 7 + k) } : { ...l.src, sample: varySample(l.src.sample) } }));
    v.name = `${s.name} ${i + 1}`;
    out.push(v);
  }
  return out;
}
function rand(seed) { let x = (seed >>> 0) || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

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
export function toAssetData(s, { withAudio = !isSynth(s) || !isPlain(s), sampleRate = SAMPLE_RATE } = {}) {
  const data = { kind: s.kind, durationSec: Math.round(durationSec(s) * 1000) / 1000, sampleRate };
  if (isSynth(s)) { data.params = { ...s.params }; data.category = s.category; }
  else data.edits = { ...s.sample.edits };
  // Layers and effects, so Sound Lab can reopen it fully (other tools just use `audio`).
  if ((s.layers || []).length) data.layers = s.layers.map(l => ({ name: l.name, offset: l.offset, gainDb: l.gainDb, muted: l.muted, src: l.src.kind === 'synth' ? { kind: 'synth', params: { ...l.src.params }, category: l.src.category } : { kind: 'sample', audio: bytesToB64(new Uint8Array(encodeWAV(l.src.sample.channels, l.src.sample.sampleRate, 16))), edits: { ...l.src.sample.edits } } }));
  if (anyFx(s.fx)) data.fx = cleanFx(s.fx);
  if (withAudio) { data.audio = bytesToB64(soundToWav(s, { sampleRate })); data.mime = 'audio/wav'; }
  return data;
}

/** A sound from an `sfx` asset (Sound Lab's own JSON, or one Audio Lab made). */
export function fromSfxAsset(a) {
  if (!a || typeof a !== 'object' || a.type !== 'sfx' || !a.data) throw new Error('This is not a sound effect (sfx) file.');
  const d = a.data, name = a.name || 'Sound';
  const extras = s => {
    s.layers = (Array.isArray(d.layers) ? d.layers : []).slice(0, MAX_LAYERS).map(l => {
      if (l && l.src && l.src.kind === 'sample' && l.src.audio) { const w = sampleFromWavB64(l.src.audio, l.name, 'import'); return cleanLayer({ ...l, src: { kind: 'sample', sample: { ...w.sample, edits: l.src.edits } } }); }
      return cleanLayer(l);
    }).filter(Boolean);
    s.fx = cleanFx(d.fx);
    return s;
  };
  // A sample with layers/effects carries its *mixed* audio, so it can only come back as plain audio.
  if (d.params) return extras(newSynth(d.params, { name, category: d.category || 'random' }));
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
  base.layers = (Array.isArray(raw.layers) ? raw.layers : []).slice(0, MAX_LAYERS).map(cleanLayer).filter(Boolean);
  base.fx = cleanFx(raw.fx);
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
  c.layers = (s.layers || []).map(l => ({ ...l, src: l.src.kind === 'synth' ? { ...l.src, params: { ...l.src.params } } : { ...l.src, sample: { ...l.src.sample, edits: { ...l.src.sample.edits } } } }));
  c.fx = cleanFx(s.fx);
  return c;
}
