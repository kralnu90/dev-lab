// Sound Lab unit tests (Node, no dependencies):  node sound-lab/tests/unit.test.mjs
// Covers: slider scales, parameter cleaning, every generator (in range, audible, seeded), mutate,
// sample edits (trim, reverse, pitch, fades, gain, normalise), WAV export, sfx asset round trips and
// the Audio Lab handoff contract, the shared renderer staying identical for old sounds, sw.js list.
import * as P from '../js/params.js';
import * as Gen from '../js/generate.js';
import * as S from '../js/sample.js';
import * as M from '../js/model.js';
import * as FX from '../js/fx.js';
import * as LP from '../js/loop.js';
import { renderSfx, SFX_DEFAULTS } from '../../shared/sfx-render.js';
import { parseWAV, encodeWAV } from '../../audio-lab/js/util/wav.js';
import fs from 'node:fs';

let pass = 0, fail = 0;
const results = [];
function test(name, fn) {
  try { fn(); pass++; results.push('  ✓ ' + name); }
  catch (e) { fail++; results.push('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg || ''} expected ${B} got ${A}`); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
function near(a, b, tol, msg) { if (Math.abs(a - b) > tol) throw new Error(`${msg || ''} expected ≈${b} got ${a}`); }
const pk = a => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); return m; };

/* ---------- params ---------- */
test('every parameter has a default in the shared renderer and a sane range', () => {
  for (const d of P.PARAMS) {
    ok(d.key in SFX_DEFAULTS, d.key + ' default');
    ok(d.max > d.min, d.key + ' range');
    if (d.scale === 'log') ok(d.min > 0, d.key + ' log needs min > 0');
    ok(P.byKey[d.key] === d);
  }
  ok(P.GROUPS.every(g => P.PARAMS.some(d => d.group === g.id)));
});
test('slider round trip for every scale', () => {
  for (const d of P.PARAMS) for (const u of [0, 0.25, 0.5, 1]) {
    const v = P.fromSlider(d, u);
    ok(v >= d.min - 1e-9 && v <= d.max + 1e-9, `${d.key} ${u} → ${v}`);
    near(P.fromSlider(d, P.toSlider(d, v)), v, Math.pow(10, -d.digits) * 1.01 + (d.step || 0), d.key);
  }
  eq(P.fromSlider(P.byKey.freq, 0), 30); eq(P.fromSlider(P.byKey.freq, 1), 4000);
  eq(P.fromSlider(P.byKey.arpSemitones, 0.51), 0, 'stepped');
});
test('formatValue shows Off and units', () => {
  eq(P.formatValue(P.byKey.vibratoDepth, 0), 'Off'); eq(P.formatValue(P.byKey.freqEnd, null), 'Off');
  eq(P.formatValue(P.byKey.freq, 440.4), '440 Hz'); eq(P.formatValue(P.byKey.duty, 0.5), '0.5');
});
test('cleanParams fills defaults, clamps, keeps null slides, drops junk', () => {
  const p = P.cleanParams({ wave: 'kazoo', freq: 99999, freqEnd: null, decay: -4, junk: 1 });
  eq([p.wave, p.freq, p.freqEnd, p.decay, 'junk' in p, p.attack], ['square', 4000, null, 0.005, false, SFX_DEFAULTS.attack]);
  eq(P.durationOf(P.cleanParams({ attack: 0.1, sustain: 0.2, decay: 0.3 })), 0.6000000000000001);
});

/* ---------- shared renderer ---------- */
test('shared renderer: new settings are off by default (old sounds unchanged)', () => {
  const sets = [{}, { wave: 'saw', freq: 300, freqEnd: 900, arpAt: 0.05, arpSemitones: 7, vibratoDepth: 0.5 }, { wave: 'noise', crush: 0.4, highpass: 300, lowpass: 2000, punch: 0.5 }, { wave: 'triangle', slideCurve: 2, freqEnd: 100 }, { wave: 'sine', duty: 0.2 }];
  let h = 0;
  for (const s of sets) for (const v of renderSfx(s)) h = (Math.imul(h, 31) + Math.round(v * 1e6)) | 0;
  eq(h, -29749696, 'checksum recorded before repeat/tremolo were added');
});
test('repeat restarts the slide; tremolo wobbles the volume', () => {
  const base = { wave: 'sine', freq: 200, freqEnd: 800, attack: 0, sustain: 0.4, decay: 0.01, volume: 1 };
  const zc = a => { let n = 0; for (let i = 1; i < a.length; i++) if ((a[i - 1] < 0) !== (a[i] < 0)) n++; return n; };
  const plain = renderSfx(base), rep = renderSfx({ ...base, repeat: 0.1 });
  const last = a => a.slice(Math.round(0.3 * 44100), Math.round(0.4 * 44100));
  ok(zc(last(rep)) < zc(last(plain)) * 0.8, 'with repeat the last 100 ms starts low again');
  const tr = renderSfx({ ...base, freqEnd: null, tremoloDepth: 1, tremoloRate: 10 });
  const at = s => pk(tr.slice(Math.round(s * 44100), Math.round(s * 44100) + 400));
  ok(at(0.1) > 0.5 && at(0.15) < 0.1, `tremolo full at the start of each cycle (${at(0.1)}) and silent half way (${at(0.15)})`);
});

/* ---------- generators ---------- */
test('every category makes in-range, audible, finite sounds of a sensible length', () => {
  for (const c of Gen.CATEGORIES) for (let seed = 1; seed <= 25; seed++) {
    const p = Gen.generate(c.id, seed);
    for (const d of P.PARAMS) if (p[d.key] != null) ok(p[d.key] >= d.min && p[d.key] <= d.max, `${c.id}/${seed} ${d.key}=${p[d.key]}`);
    const dur = P.durationOf(p);
    ok(dur > 0.02 && dur < 2.5, `${c.id}/${seed} length ${dur}`);
    const a = renderSfx(p);
    ok(a.every(Number.isFinite), c.id + ' finite');
    ok(pk(a) > 0.05, `${c.id}/${seed} audible (${pk(a)})`);
    ok(pk(a) <= 1.0001, `${c.id}/${seed} not clipping (${pk(a)})`);
  }
});
test('generators are seeded and categories differ', () => {
  eq(Gen.generate('coin', 7), Gen.generate('coin', 7));
  ok(JSON.stringify(Gen.generate('coin', 7)) !== JSON.stringify(Gen.generate('coin', 8)));
  eq(Gen.generate('explosion', 3).wave, 'noise');
  ok(Gen.generate('jump', 3).freqEnd > Gen.generate('jump', 3).freq, 'jumps go up');
  ok(Gen.generate('laser', 3).freqEnd < Gen.generate('laser', 3).freq, 'lasers go down');
  eq(Gen.labelOf('powerup'), 'Power-up'); eq(Gen.labelOf('coin'), 'Pickup'); eq(Gen.labelOf('nope'), 'Sound');
});
test('mutate changes a little, keeps the wave and keeps off settings off', () => {
  const p = Gen.generate('coin', 11), m = Gen.mutate(p, 0.08, 5);
  eq(m.wave, p.wave); ok(JSON.stringify(m) !== JSON.stringify(p));
  for (const d of P.PARAMS) {
    if (p[d.key] == null) { eq(m[d.key], null, d.key + ' stays null'); continue; }
    if (d.off != null && p[d.key] === d.off) eq(m[d.key], d.off, d.key + ' stays off');
    else ok(Math.abs(P.toSlider(d, m[d.key]) - P.toSlider(d, p[d.key])) <= 0.081 + Math.pow(10, -d.digits), d.key + ' moved a little');
  }
  eq(m.volume, p.volume);
});

/* ---------- samples ---------- */
const ramp = n => Float32Array.from({ length: n }, (_, i) => i / n);
test('trim, reverse and gain', () => {
  const out = S.processSample([ramp(100)], 100, { trimStart: 0.1, trimEnd: 0.2, reverse: true, gainDb: 6.0206 });
  eq(out[0].length, 70);
  near(out[0][0], 0.79 * 2, 1e-4, 'reversed: last kept sample first, doubled');
  near(out[0][69], 0.1 * 2, 1e-4);
});
test('pitch up an octave halves the length (tape style), fades reach zero, normalise to -1 dBFS', () => {
  const sine = Float32Array.from({ length: 1000 }, (_, i) => 0.25 * Math.sin(i / 5));
  const up = S.processSample([sine], 1000, { pitch: 12 });
  eq(up[0].length, 500); near(up[0][10], sine[20], 1e-6);
  const f = S.processSample([new Float32Array(100).fill(0.5)], 100, { fadeIn: 0.1, fadeOut: 0.1 });
  eq([f[0][0], f[0][99]], [0, 0]); near(f[0][50], 0.5, 1e-6);
  const n = S.processSample([sine], 1000, { normalize: true });
  near(S.peak(n), 0.891, 1e-3);
});
test('edits are clamped (trims never swallow the whole sound)', () => {
  const e = S.cleanEdits({ trimStart: 5, trimEnd: 5, pitch: 99, gainDb: -99, reverse: 'yes' }, 1);
  ok(e.trimStart + e.trimEnd <= 0.99 + 1e-9); eq([e.pitch, e.gainDb, e.reverse], [24, -24, true]);
  eq(S.processSample([ramp(10)], 10, { trimStart: 9, trimEnd: 9 })[0].length >= 1, true);
});
test('peaksFor draws min/max per pixel and mixes stereo', () => {
  const p = S.peaksFor([Float32Array.from([1, -1, 0, 0]), Float32Array.from([1, 1, 0, 0])], 2);
  eq(Array.from(p), [0, 1, 0, 0]);
});

/* ---------- model, WAV, assets ---------- */
test('synth sound renders and exports a valid WAV (44.1 kHz and 22.05 kHz)', () => {
  const s = M.newSynth(Gen.generate('coin', 3), { name: 'Coin 1', category: 'coin' });
  const dur = M.durationSec(s);
  const w = parseWAV(M.soundToWav(s).buffer);
  eq([w.sampleRate, w.channels.length, w.channels[0].length], [44100, 1, Math.round(dur * 44100)]);
  const w22 = parseWAV(M.soundToWav(s, { sampleRate: 22050 }).buffer);
  near(w22.channels[0].length, Math.round(dur * 22050), 1);
  const wn = parseWAV(M.soundToWav(s, { normalize: true }).buffer);
  near(pk(wn.channels[0]), 0.891, 0.002, 'normalised');
});
test('sample sound: duration follows trims and pitch; stereo kept; long audio capped', () => {
  const s = M.newSample([ramp(44100), ramp(44100)], 44100, { name: 'Clap' });
  s.sample.edits = S.cleanEdits({ trimStart: 0.25, pitch: 12 }, 1);
  near(M.durationSec(s), 0.375, 1e-6);
  const r = M.renderSound(s);
  eq([r.channels.length, r.channels[0].length], [2, Math.floor(33075 / 2)]);
  const long = M.newSample([new Float32Array(44100 * 40)], 44100);
  eq(long.sample.channels[0].length, 44100 * S.MAX_SAMPLE_SEC);
});
test('sfx asset: synth carries params (and audio when asked); round trip; Audio Lab can import it', () => {
  const s = M.newSynth(Gen.generate('laser', 9), { name: 'Zap', category: 'laser' });
  const d = M.toAssetData(s);
  ok(d.params && !d.audio && d.kind === 'synth' && d.category === 'laser');
  const back = M.fromSfxAsset({ kdl: 1, type: 'sfx', name: 'Zap', data: d });
  eq([back.kind, back.name, back.params], ['synth', 'Zap', s.params]);
  const withAudio = M.toAssetData(s, { withAudio: true });
  const wav = parseWAV(M.b64ToBytes(withAudio.audio).buffer);
  eq(wav.channels[0].length, Math.round(M.durationSec(s) * 44100));
  // Audio Lab's checkSfxAsset rule (audio-lab/js/storage/handoff.js): type 'sfx' with data.audio or data.params
  ok(withAudio.params || withAudio.audio);
});
test('sample asset from Audio Lab ("Send to Sound Lab") becomes a sample sound', () => {
  const tone = Float32Array.from({ length: 4410 }, (_, i) => 0.5 * Math.sin(i / 3));
  const b64 = M.bytesToB64(new Uint8Array(encodeWAV([tone, tone], 44100, 16)));
  const s = M.fromSampleAsset({ kdl: 1, type: 'sample', name: 'Kick', tool: 'audio-lab', data: { audio: b64, mime: 'audio/wav' } });
  eq([s.kind, s.name, s.source, s.sample.channels.length, s.sample.channels[0].length], ['sample', 'Kick', 'audio-lab', 2, 4410]);
  near(s.sample.channels[0][3], tone[3], 1 / 32768 + 1e-6);
  let threw = false; try { M.fromSampleAsset({ type: 'sample', data: {} }); } catch { threw = true; } ok(threw);
  threw = false; try { M.fromSfxAsset({ type: 'track', data: {} }); } catch { threw = true; } ok(threw);
  const sampleAsset = M.toAssetData(s);
  ok(sampleAsset.audio && sampleAsset.edits && !sampleAsset.params, 'samples always carry audio');
});
test('normalizeSound repairs stored sounds and rejects broken ones', () => {
  const s = M.normalizeSound({ id: 'a', kind: 'synth', params: { freq: -5 } });
  eq([s.params.freq, s.category, s.name], [30, 'random', 'Sound']);
  const sm = M.normalizeSound({ id: 'b', kind: 'sample', sample: { channels: [[0.1, 0.2]], sampleRate: 8000, edits: { gainDb: 50 } } });
  eq([sm.sample.channels[0] instanceof Float32Array, sm.sample.edits.gainDb], [true, 24]);
  let threw = false; try { M.normalizeSound({ id: 'c', kind: 'sample', sample: { channels: [] } }); } catch { threw = true; } ok(threw);
  eq(M.slug('Big  Boom!!'), 'big-boom'); eq(M.slug(''), 'sound');
});
test('resample keeps the duration', () => {
  const r = M.resample([ramp(441)], 44100, 22050);
  eq(r[0].length, 221); near(r[0][100], ramp(441)[200], 1e-6);
  eq(M.resample([ramp(5)], 100, 100)[0].length, 5);
});

/* ---------- Phase 2: effects ---------- */
const click = (n, at = 0) => { const a = new Float32Array(n); a[at] = 1; return a; };
test('echo: repeats at the delay time, each one quieter by the feedback, mix scales them', () => {
  const out = FX.echo([click(10)], 10, { time: 0.3, feedback: 0.5, mix: 0.8 }, 1)[0];
  eq(out.length, 20);
  eq([out[0], out[3], out[6], out[9]].map(v => Math.round(v * 1000) / 1000), [1, 0.8, 0.4, 0.2]);
  eq(out[1], 0);
});
test('fxTail: echo rings to -60 dB, reverb grows with size, both capped', () => {
  const fx = FX.cleanFx({ echo: { on: true, time: 0.1, feedback: 0.5, mix: 0.5 } });
  ok(Math.abs(FX.fxTail(fx) - 0.1 * (Math.ceil(Math.log(0.001) / Math.log(0.5)) + 1)) < 1e-9);
  ok(FX.fxTail(FX.cleanFx({ reverb: { on: true, size: 1, mix: 0.5 } })) > FX.fxTail(FX.cleanFx({ reverb: { on: true, size: 0, mix: 0.5 } })));
  ok(FX.fxTail(FX.cleanFx({ echo: { on: true, time: 0.8, feedback: 0.85, mix: 1 } })) <= FX.MAX_TAIL);
  eq(FX.fxTail(FX.cleanFx({ echo: { on: true, mix: 0 } })), 0, 'mix 0 adds nothing');
  eq(FX.anyFx(FX.cleanFx({})), false);
});
test('reverb: stereo, finite, tail decays, left and right differ', () => {
  const [L, R] = FX.reverb([click(4410)], 44100, { size: 0.5, mix: 0.6 }, 1.7);
  eq(L.length, 4410 + Math.round(1.7 * 44100));
  ok(L.every(Number.isFinite) && R.every(Number.isFinite));
  const rms = (a, s, e) => { let t = 0; for (let i = s; i < e; i++) t += a[i] * a[i]; return Math.sqrt(t / (e - s)); };
  ok(rms(L, 4410, 15000) > rms(L, L.length - 8000, L.length) * 10, 'decays');
  ok(L.some((v, i) => Math.abs(v - R[i]) > 1e-4), 'width');
});
test('drive stays within full scale and keeps silence silent', () => {
  const d = FX.drive([Float32Array.from([0, 0.5, -2, 3])], 1)[0];
  ok(d.every(v => Math.abs(v) <= 1)); eq(d[0], 0); ok(d[1] > 0.5 * 0.65, 'boosted quiet parts');
});
test('mixLayers places layers at their offsets and mixes mono into stereo', () => {
  const m = FX.mixLayers([{ channels: [Float32Array.from([1, 1])], offset: 0, gain: 1 }, { channels: [Float32Array.from([1]), Float32Array.from([2])], offset: 0.3, gain: 0.5 }], 10);
  eq(m.length, 2); eq(Array.from(m[0]), [1, 1, 0, 0.5]); eq(Array.from(m[1]), [1, 1, 0, 1]);
  const lim = FX.limit([Float32Array.from([2, -1])]); eq(Array.from(lim[0]).map(v => Math.round(v * 1000) / 1000), [0.99, -0.495]);
});

/* ---------- Phase 2: layered sounds ---------- */
test('layers: duration, exact length of the render, mute, start time; plain sounds unchanged', () => {
  const s = M.newSynth(Gen.generate('laser', 2), { name: 'Zap' });
  const plain = M.renderSound(s).channels[0];
  const boom = M.newSynth(Gen.generate('explosion', 4), { name: 'Boom' });
  s.layers.push(M.layerFrom(boom, { offset: 0.1, gainDb: -6 }));
  const want = Math.max(P.durationOf(s.params), 0.1 + P.durationOf(boom.params));
  ok(Math.abs(M.durationSec(s) - want) < 1e-9, 'duration');
  const r = M.renderSound(s);
  ok(Math.abs(r.channels[0].length - Math.round(want * 44100)) <= 1, 'render length ' + r.channels[0].length);
  ok(pk(r.channels[0]) <= 0.99 + 1e-6, 'limited');
  ok(Math.abs(r.channels[0][100] - plain[100]) < 1e-6, 'before the layer starts it is just the laser');
  s.layers[0].muted = true;
  ok(M.isPlain(s)); eq(M.renderSound(s).channels[0].length, plain.length);
  eq(M.MAX_LAYERS, 3);
});
test('a sample layer at a different sample rate is resampled into the mix', () => {
  const s = M.newSynth(Gen.generate('blip', 1));
  const smp = M.newSample([new Float32Array(1000).fill(0.2)], 10000, { name: 'Lo-fi' });
  s.layers.push(M.layerFrom(smp, { offset: 0 }));
  const r = M.renderSound(s);
  eq(r.sampleRate, 44100);
  ok(Math.abs(r.channels[0].length - Math.max(Math.round(P.durationOf(s.params) * 44100), 4410)) <= 1, 'length ' + r.channels[0].length);
});
test('effects lengthen the sound by their tail and the render matches durationSec', () => {
  const s = M.newSynth(Gen.generate('hit', 5));
  s.fx = FX.cleanFx({ echo: { on: true, time: 0.12, feedback: 0.4, mix: 0.5 }, reverb: { on: true, size: 0.3, mix: 0.3 }, drive: { on: true, amount: 0.5 } });
  const r = M.renderSound(s);
  eq(r.channels.length, 2, 'reverb makes it stereo');
  ok(Math.abs(r.channels[0].length - M.durationSec(s) * 44100) <= 2, `${r.channels[0].length} vs ${M.durationSec(s) * 44100}`);
  ok(r.channels[0].every(Number.isFinite));
});
test('layers and effects survive storage normalisation and the .json round trip (sample layers too)', () => {
  const s = M.newSynth(Gen.generate('coin', 6), { name: 'Big coin' });
  s.layers.push(M.layerFrom(M.newSynth(Gen.generate('powerup', 1), { name: 'Sparkle' }), { offset: 0.05, gainDb: -3 }));
  s.layers.push(M.layerFrom(M.newSample([Float32Array.from({ length: 2000 }, (_, i) => Math.sin(i / 5) * 0.3)], 44100, { name: 'Clap' }), { offset: 0.2 }));
  s.fx = FX.cleanFx({ echo: { on: true, time: 0.2, feedback: 0.3, mix: 0.4 } });
  const n = M.normalizeSound(JSON.parse(JSON.stringify({ ...s, layers: s.layers.map(l => l.src.kind === 'sample' ? { ...l, src: { ...l.src, sample: { ...l.src.sample, channels: l.src.sample.channels.map(c => Array.from(c)) } } } : l) })));
  eq([n.layers.length, n.layers[1].src.kind, n.fx.echo.on, n.layers[0].gainDb], [2, 'sample', true, -3]);
  const d = M.toAssetData(s);
  ok(d.audio, 'layered synths carry the mixed audio for other tools');
  const back = M.fromSfxAsset(JSON.parse(JSON.stringify({ kdl: 1, type: 'sfx', name: 'Big coin', data: d })));
  eq([back.layers.length, back.layers[0].name, back.layers[1].src.kind, back.fx.echo.time], [2, 'Sparkle', 'sample', 0.2]);
  const a = M.renderSound(s).channels[0], b2 = M.renderSound(back).channels[0];
  eq(a.length, b2.length);
  ok(Math.abs(a[9000] - b2[9000]) < 0.002, 'sounds the same after the round trip (16-bit sample layer)');
  const plain = M.toAssetData(M.newSynth(Gen.generate('coin', 6)));
  ok(!plain.audio && !plain.layers && !plain.fx, 'plain synths stay small');
});
test('variation sets: count, names, seeded, all different, close to the original', () => {
  const s = M.newSynth(Gen.generate('laser', 12), { name: 'Pew' });
  s.layers.push(M.layerFrom(M.newSample([new Float32Array(500).fill(0.1)], 44100), {}));
  const v = M.makeVariations(s, { count: 6, amount: 0.5, seed: 3 });
  eq(v.length, 6); eq(v.map(x => x.name), ['Pew 1', 'Pew 2', 'Pew 3', 'Pew 4', 'Pew 5', 'Pew 6']);
  eq(new Set(v.map(x => JSON.stringify(x.params))).size, 6, 'all different');
  eq(JSON.stringify(M.makeVariations(s, { count: 6, amount: 0.5, seed: 3 })[2].params), JSON.stringify(v[2].params), 'seeded');
  for (const x of v) ok(Math.abs(P.toSlider(P.byKey.freq, x.params.freq) - P.toSlider(P.byKey.freq, s.params.freq)) < 0.1, 'close');
  ok(v.every(x => x.layers[0].src.sample.edits.pitch !== 0), 'sample layers get small pitch changes');
  eq(s.layers[0].src.sample.edits.pitch, 0, 'original untouched');
  const sm = M.makeVariations(M.newSample([new Float32Array(500).fill(0.1)], 44100, { name: 'Step' }), { count: 3, amount: 1, seed: 1 });
  ok(sm.every(x => Math.abs(x.sample.edits.pitch) <= 2 && Math.abs(x.sample.edits.gainDb) <= 2));
});

test('detectSound finds the loud part with padding; silence → null; collapseMono', () => {
  const a = new Float32Array(1000); for (let i = 300; i < 600; i++) a[i] = 0.5;
  const f = S.detectSound([a], 1000, { padSec: 0.01 });
  eq([f.start, f.end], [0.29, 0.61]);
  eq(S.detectSound([new Float32Array(100).fill(0.001)], 1000), null, 'below -40 dB counts as silence');
  const l = Float32Array.from([0.1, 0.2]);
  eq(S.collapseMono([l, l.slice()]).length, 1); eq(S.collapseMono([l, Float32Array.from([0.1, 0.5])]).length, 2);
});

/* ---------- Phase 3: loops ---------- */
const clickSrc = (n = 1, sr = 1000) => ({ kind: 'sample', sample: { channels: [Float32Array.from({ length: n }, (_, i) => (i === 0 ? 1 : 0.5))], sampleRate: sr, edits: S.cleanEdits({}, n / sr) } });
const fakeRender = src => ({ channels: src.sample.channels.map(c => c.slice()), sampleRate: src.sample.sampleRate });
test('step timing, swing and loop length', () => {
  eq(LP.stepSec(120), 0.125); eq(LP.loopSec({ bpm: 120, steps: 16 }), 2);
  const t = LP.stepTimes({ bpm: 120, steps: 4, swing: 0.5 });
  eq(t, [0, 0.125 + 0.125 * 0.5 * 0.6, 0.25, 0.375 + 0.0375]);
});
test('renderLoop: exact length, hits on their steps, accents louder, muted rows silent', () => {
  const loop = { bpm: 150, steps: 8, swing: 0, rows: [LP.newRow(clickSrc(), { steps: 8, pattern: [2, 0, 1, 0, 0, 0, 0, 0] }), { ...LP.newRow(clickSrc(), { steps: 8, pattern: [0, 1, 0, 0, 0, 0, 0, 0] }), muted: true }] };
  const out = LP.renderLoop(loop, 1000, { renderSource: fakeRender })[0];
  eq(out.length, Math.round(8 * 0.1 * 1000));
  near(out[0], LP.ACCENT_GAIN, 1e-6); eq(out[100], 0); near(out[200], LP.HIT_GAIN, 1e-6);
});
test('renderLoop wraps tails round to the start (seamless)', () => {
  const loop = { bpm: 150, steps: 8, swing: 0, rows: [LP.newRow(clickSrc(300), { steps: 8, pattern: [0, 0, 0, 0, 0, 0, 0, 1] })] };
  const out = LP.renderLoop(loop, 1000, { renderSource: fakeRender })[0]; // step 7 at 700 ms, 300 samples long, loop 800
  near(out[700], LP.HIT_GAIN, 1e-6); near(out[799], 0.5 * LP.HIT_GAIN, 1e-6); near(out[0], 0.5 * LP.HIT_GAIN, 1e-6, 'tail wrapped'); near(out[199], 0.5 * LP.HIT_GAIN, 1e-6); eq(out[200], 0);
});
test('effects on a loop carry over the loop point', () => {
  const loop = { bpm: 150, steps: 8, swing: 0, rows: [LP.newRow(clickSrc(), { steps: 8, pattern: [0, 0, 0, 0, 0, 0, 0, 1] })] };
  const out = LP.renderLoop(loop, 1000, { renderSource: fakeRender, post: ch => FX.echo(ch, 1000, { time: 0.2, feedback: 0.5, mix: 1 }, 12) })[0]; // long tail: repeats die out
  eq(out.length, 800);
  // Steady state: the hit at 700 echoes every 200 ms, halving each time, wrapping every 800 ms:
  // index 100 gets echoes 1, 5, 9 … (0.6 × (1 + 0.5⁴ + 0.5⁸ …)), index 700 the dry hit + echoes 4, 8 …
  const series = (first, step = 4) => { let t = 0; for (let k = first; k < 60; k += step) t += Math.pow(0.5, k - 1); return t; };
  near(out[100], LP.HIT_GAIN * series(1), 1e-4, 'echo carried over the loop point');
  near(out[300], LP.HIT_GAIN * series(2), 1e-4);
  near(out[700], LP.HIT_GAIN * (1 + series(4)), 1e-4);
});
test('row pitch shifts synths and samples; patterns fit new lengths; steps cycle', () => {
  const syn = { kind: 'synth', params: P.cleanParams({ freq: 200, freqEnd: 100 }) };
  const up = LP.pitchedSource(syn, 12);
  eq([up.params.freq, up.params.freqEnd], [400, 200]); eq(syn.params.freq, 200, 'original untouched');
  eq(LP.pitchedSource(clickSrc(), -5).sample.edits.pitch, -5);
  eq(LP.fitPattern([1, 0, 2, 0], 8), [1, 0, 2, 0, 1, 0, 2, 0]); eq(LP.fitPattern([1, 1, 0, 0, 2, 2, 0, 0], 4), [1, 1, 0, 0]);
  eq([0, 1, 2].map(LP.cycleStep), [1, 2, 0]);
  const l = { steps: 16, rows: [{ pattern: LP.emptyPattern(16) }] }; LP.setSteps(l, 32); eq([l.steps, l.rows[0].pattern.length], [32, 32]);
});
test('drum sounds: in range, audible, the right kind', () => {
  for (const d of Gen.DRUMS) for (let seed = 1; seed <= 10; seed++) {
    const p = Gen.generate(d.id, seed);
    for (const k of P.PARAMS) if (p[k.key] != null) ok(p[k.key] >= k.min && p[k.key] <= k.max, `${d.id} ${k.key}`);
    ok(pk(renderSfx(p)) > 0.05, `${d.id}/${seed} audible`);
  }
  eq(Gen.generate('kick', 1).wave, 'sine'); eq(Gen.generate('hat', 1).wave, 'noise'); ok(Gen.generate('hat', 1).highpass > 4000);
  eq(Gen.labelOf('hat'), 'Hi-hat');
});
test('templates make full loops; loop sounds render seamlessly with loop points in the WAV', () => {
  for (const t of LP.TEMPLATES) {
    const L = LP.fromTemplate(t.id, 3, Gen.labelOf);
    eq([L.bpm, L.steps, L.rows.length > 2], [t.bpm, t.steps, true]);
    ok(L.rows.every(r => r.pattern.length === t.steps && r.pattern.some(Boolean)), t.id + ' patterns');
  }
  const s = M.newLoop(LP.fromTemplate('chip', 2, Gen.labelOf), { name: 'Battle beat' });
  ok(M.isLoop(s) && !M.isPlain(s));
  const n = Math.round(M.durationSec(s) * 44100);
  const r = M.renderSound(s);
  eq(r.channels[0].length, n); ok(pk(r.channels[0]) > 0.1 && pk(r.channels[0]) <= 0.99 + 1e-6);
  const w = parseWAV(M.soundToWav(s).buffer);
  eq([w.channels[0].length, w.loop && w.loop.start, w.loop && w.loop.end], [n, 0, n], 'smpl loop chunk covers the whole file');
});
test('loop .json round trip (with a sample row and effects); storage normalisation; clone is deep', () => {
  const L = LP.fromTemplate('four', 5, Gen.labelOf);
  L.rows.push(LP.newRow(clickSrc(500, 44100), { name: 'Clap take', steps: 16, pattern: LP.fitPattern([0, 0, 0, 0, 2], 16) }));
  const s = M.newLoop(L, { name: 'Disco' });
  s.fx = FX.cleanFx({ reverb: { on: true, size: 0.4, mix: 0.3 } });
  const d = M.toAssetData(s);
  ok(d.audio && d.loop && d.loopPoints.endSample === Math.round(M.durationSec(s) * 44100) && d.loopPoints.bpm === 124, 'asset');
  const back = M.fromSfxAsset(JSON.parse(JSON.stringify({ kdl: 1, type: 'sfx', name: 'Disco', data: d })));
  eq([back.kind, back.loop.rows.length, back.loop.rows[4].src.kind, back.loop.rows[4].pattern[4], back.fx.reverb.on], ['loop', 5, 'sample', 2, true]);
  eq(M.renderSound(back).channels[0].length, M.renderSound(s).channels[0].length);
  const n = M.normalizeSound(JSON.parse(JSON.stringify({ ...s, loop: { ...s.loop, bpm: 999, rows: [...s.loop.rows.slice(0, 4), { name: 'bad', src: null }] } })));
  eq([n.loop.bpm, n.loop.rows.length], [LP.BPM_MAX, 4]);
  const c = M.cloneSound(s); c.loop.rows[0].pattern[0] = 0; c.loop.rows[0].src.params.freq = 99;
  ok(s.loop.rows[0].pattern[0] !== 0 || L.rows[0].pattern[0] === 0); ok(s.loop.rows[0].src.params.freq !== 99, 'deep');
});

/* ---------- offline list ---------- */
test('sw.js caches every Sound Lab file', () => {
  const sw = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const root = new URL('../', import.meta.url);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'tests' ? [] : walk(new URL(e.name + '/', d))) : [new URL(e.name, d)]);
  const missing = walk(root).map(u => './sound-lab/' + u.pathname.slice(root.pathname.length)).filter(f => !f.endsWith('index.html') && !sw.includes(`'${f}'`));
  eq(missing.join(', '), '', 'missing from sw.js');
  ok(sw.includes("'./shared/sfx-render.js'"), 'shared renderer cached');
});

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
