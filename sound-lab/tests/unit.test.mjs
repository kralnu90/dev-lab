// Sound Lab unit tests (Node, no dependencies):  node sound-lab/tests/unit.test.mjs
// Covers: slider scales, parameter cleaning, every generator (in range, audible, seeded), mutate,
// sample edits (trim, reverse, pitch, fades, gain, normalise), WAV export, sfx asset round trips and
// the Audio Lab handoff contract, the shared renderer staying identical for old sounds, sw.js list.
import * as P from '../js/params.js';
import * as Gen from '../js/generate.js';
import * as S from '../js/sample.js';
import * as M from '../js/model.js';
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
