// Audio Lab unit tests (Node, no dependencies):  node audio-lab/tests/unit.test.mjs
// Covers: WAV encoder headers + round trip, undo/redo, timeline/scheduler maths, fade envelopes,
// credits generator, starter pack generation, and the brickwall limiter worklet.

import { encodeWAV, parseWAV } from '../js/util/wav.js';
import { History } from '../js/util/undo.js';
import * as T from '../js/engine/timeline.js';
import { buildCredits, licenceLevel } from '../js/util/credits.js';
import { CATALOGUE, renderStarter } from '../starter-pack/generate.js';
import { computePeaks, estimateBPM } from '../js/engine/analysis.js';
import { softLimitInPlace, peakOf } from '../js/engine/render.js';
import fs from 'node:fs';

let pass = 0, fail = 0;
const results = [];
function test(name, fn) {
  try { fn(); pass++; results.push('  ✓ ' + name); }
  catch (e) { fail++; results.push('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg || ''} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
function near(a, b, tol, msg) { if (Math.abs(a - b) > tol) throw new Error(`${msg || ''} expected ≈${b} got ${a}`); }

/* ---------- WAV ---------- */
test('WAV 16-bit stereo header fields', () => {
  const L = new Float32Array([0, 0.5, -0.5, 1]), R = new Float32Array([0, -1, 0.25, 0]);
  const buf = encodeWAV([L, R], 44100, 16);
  const v = new DataView(buf), s = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n));
  eq(s(0, 4), 'RIFF'); eq(v.getUint32(4, true), buf.byteLength - 8, 'RIFF size'); eq(s(8, 4), 'WAVE');
  eq(s(12, 4), 'fmt '); eq(v.getUint32(16, true), 16); eq(v.getUint16(20, true), 1, 'PCM');
  eq(v.getUint16(22, true), 2, 'channels'); eq(v.getUint32(24, true), 44100, 'rate');
  eq(v.getUint32(28, true), 44100 * 4, 'byte rate'); eq(v.getUint16(32, true), 4, 'block align');
  eq(v.getUint16(34, true), 16, 'bits'); eq(s(36, 4), 'data'); eq(v.getUint32(40, true), 16, 'data size');
  eq(buf.byteLength, 44 + 16);
  eq(v.getInt16(44 + 4 * 3, true), 32767, 'full scale +1');
  eq(v.getInt16(44 + 2 + 4, true), -32768, 'full scale -1');
});
test('WAV 24-bit mono round trip within 1 LSB', () => {
  const x = new Float32Array(1000).map((_, i) => Math.sin(i / 10) * 0.9);
  const p = parseWAV(encodeWAV([x], 48000, 24));
  eq(p.sampleRate, 48000); eq(p.bitDepth, 24); eq(p.channels.length, 1); eq(p.channels[0].length, 1000);
  let err = 0; for (let i = 0; i < x.length; i++) err = Math.max(err, Math.abs(p.channels[0][i] - x[i]));
  ok(err < 2 / 0x800000, 'error ' + err);
});
test('WAV clamps out-of-range samples and NaN', () => {
  const p = parseWAV(encodeWAV([new Float32Array([2, -3, NaN])], 44100, 16));
  near(p.channels[0][0], 1, 1e-4); near(p.channels[0][1], -1, 1e-4); eq(p.channels[0][2], 0);
});
test('WAV smpl loop chunk round trip', () => {
  const p = parseWAV(encodeWAV([new Float32Array(500)], 44100, 16, { loopStart: 0, loopEnd: 500 }));
  eq(p.loop.start, 0); eq(p.loop.end, 500); eq(p.channels[0].length, 500);
});

/* ---------- Undo ---------- */
test('undo/redo stack with gestures and limit', () => {
  const h = new History(100);
  let state = '0';
  const edit = v => { const b = state; state = v; h.push('e', b, state); };
  for (let i = 1; i <= 150; i++) edit(String(i));
  eq(h.undoStack.length, 100, 'limit');
  eq(h.undo().json, '149'); eq(h.undo().json, '148');
  eq(h.redo().json, '149');
  h.begin('drag', '149'); ok(h.inGesture); eq(h.end('149'), false, 'no-op gesture not recorded');
  h.begin('drag', '149'); h.end('drag-result');
  eq(h.canRedo(), false, 'new edit clears redo');
  eq(h.undo().json, '149');
});

/* ---------- Timeline / scheduler maths ---------- */
const proj = () => ({
  bpm: 120, timeSig: [4, 4], loop: { on: true, start: 4, end: 8 },
  tracks: [
    { id: 'a', type: 'audio', clips: [{ id: 'c1', start: 0, length: 4 }, { id: 'c2', start: 6, length: 4 }] },
    { id: 'b', type: 'audio', clips: [{ id: 'c3', start: 3.5, length: 1 }] },
  ],
});
test('beat ↔ seconds at 120 BPM', () => { const p = proj(); eq(T.spb(p), 0.5); eq(T.beatToSec(p, 8), 4); eq(T.secToBeat(p, 1.25), 2.5); });
test('song end rounds up to whole bar', () => { eq(T.songEndBeat(proj()), 12); eq(T.songEndBeat({ ...proj(), tracks: [] }), 4); });
test('clipsStartingIn uses half-open windows (no double scheduling)', () => {
  const p = proj();
  const ids = [];
  // walk the timeline in 25 ms windows like the scheduler does; every clip must appear exactly once
  for (let t = 0; t < 6; t += 0.025) for (const a of T.clipsStartingIn(p, t, t + 0.025)) ids.push(a.clip.id);
  eq(ids.join(','), 'c1,c3,c2');
});
test('clipsActiveAt finds clips in progress at loop start', () => {
  const ids = T.clipsActiveAt(proj(), 2).map(a => a.clip.id); // beat 4 = 2 s
  eq(ids.join(','), 'c3');
});
test('metronome beats in window', () => { eq(T.beatsIn(0, 4).join(','), '0,1,2,3'); eq(T.beatsIn(0.5, 2.01).join(','), '1,2'); });
test('source position: offset, rate, looping, running out', () => {
  eq(T.sourcePosition({ offset: 1, rate: 2 }, 10, 2), 5);
  eq(T.sourcePosition({ offset: 0, rate: 1 }, 2, 3), null);
  near(T.sourcePosition({ offset: 0.5, rate: 1, loop: true }, 2.5, 4.5), 0.5 + (4.5 % 2), 1e-9);
});
test('fade envelope breakpoints are exact (overlapping fades)', () => {
  const pts = T.envelopePoints(1, 4, 3, 3, 0, 4);
  // fades overlap; peak at 2 s where both give 2/3
  const peak = pts.find(p => Math.abs(p[0] - 2) < 1e-9);
  ok(peak, 'has intersection point'); near(peak[1], 4 / 9, 1e-9);
  eq(pts[0][1], 0); near(pts[pts.length - 1][1], 0, 1e-12);
  const mid = T.envelopePoints(0.5, 4, 1, 1, 1.5, 3.5); // starting mid-clip after fade-in
  near(mid[0][1], 0.5, 1e-9); near(mid[mid.length - 1][1], 0.25, 1e-9);
});
test('scheduler simulation: loop wraps are sample-accurate over 50 passes', () => {
  // Re-implements the transport loop-wrap arithmetic and checks drift.
  const p = proj(), ls = 2, le = 4, sr = 44100;
  let schedSong = 0, schedCtx = 0.06; const wraps = [];
  for (let now = 0; now < 100; now += 0.025 + Math.random() * 0.01) { // jittery timer
    const horizon = now + 0.15;
    while (schedCtx < horizon) {
      const segEnd = schedSong < le - 1e-6 ? le : Infinity;
      const end = Math.min(horizon, schedCtx + (segEnd - schedSong));
      schedSong += end - schedCtx; schedCtx = end;
      if (schedSong >= segEnd - 1e-6) { schedSong = ls; wraps.push(schedCtx); }
    }
  }
  ok(wraps.length > 40, 'wrapped ' + wraps.length);
  for (let i = 0; i < wraps.length; i++) {
    const expect = 0.06 + le + i * (le - ls);
    ok(Math.abs(wraps[i] - expect) * sr < 0.5, `wrap ${i} off by ${((wraps[i] - expect) * sr).toFixed(3)} samples`);
  }
});
test('split clip: offsets for normal clips, phase for looped clips', () => {
  const [l, r] = T.splitClip({ id: 'a', start: 2, length: 4, offset: 1, rate: 1, fadeIn: 1, fadeOut: 1 }, 3, 0.5, 10, () => 'b');
  eq(l.length, 1); eq(r.start, 3); eq(r.length, 3); eq(r.offset, 1.5); eq(l.fadeOut, 0); eq(r.fadeIn, 0); eq(r.id, 'b');
  const [, r2] = T.splitClip({ id: 'a', start: 0, length: 8, offset: 0, rate: 1, loop: true }, 6, 0.5, 2, () => 'c');
  near(r2.phase, 1, 1e-9); eq(r2.offset, 0);
  near(T.sourcePosition(r2, 2, 0.5), 1.5, 1e-9);
  eq(T.splitClip({ id: 'a', start: 0, length: 2 }, 2, 0.5, 1, () => 'x'), null);
});
test('snapBeat', () => { eq(T.snapBeat(1.3, 0.5), 1.5); eq(T.snapBeat(1.3, 0), 1.3); });

/* ---------- Credits ---------- */
test('credits group by author and skip own work', () => {
  const s = [
    { name: 'Boom', licence: { licence: 'CC-BY', author: 'Ann', source: 'Freesound', url: 'http://x' } },
    { name: 'Bang', licence: { licence: 'CC-BY', author: 'Ann', source: 'Freesound', url: 'http://x' } },
    { name: 'Me', licence: { licence: 'Own recording' } },
    { name: 'Kick', licence: { licence: 'Kralnu original (generated)' } },
    { name: 'Wind', licence: { licence: 'CC0', author: 'Kenney', source: 'Kenney.nl' } },
  ];
  const c = buildCredits(s);
  eq(c.count, 3);
  ok(c.text.includes('"Boom", "Bang" by Ann (Freesound), licensed CC-BY'), c.text);
  ok(!c.text.includes('Me'), 'own work excluded');
  ok(c.markdown.startsWith('## '), 'markdown heading');
  eq(licenceLevel({ licence: 'CC-BY' }), 'credit'); eq(licenceLevel({ licence: 'CC0' }), 'ok'); eq(licenceLevel({ licence: 'Other' }), 'check');
});

/* ---------- Starter pack ---------- */
test('starter pack renders every sound: finite, normalised, loops exact length', () => {
  for (const e of CATALOGUE) {
    const r = renderStarter(e);
    let pk = 0;
    for (const c of r.channels) for (const v of c) { if (!Number.isFinite(v)) throw new Error(e.id + ' has NaN'); pk = Math.max(pk, Math.abs(v)); }
    ok(pk > 0.5 && pk <= 0.8913, `${e.id} peak ${pk}`);
    if (e.bpm) {
      const beats = r.channels[0].length / r.sampleRate * e.bpm / 60;
      near(beats, Math.round(beats), 1e-3, e.id + ' whole beats');
      const est = estimateBPM({ numberOfChannels: r.channels.length, length: r.channels[0].length, sampleRate: r.sampleRate, getChannelData: c => r.channels[c] });
      if (e.id === 'drum-loop-120') { ok(est, 'drum loop bpm detected'); near(est.bpm, 120, 0.5, 'drum loop bpm'); }
    }
  }
  const lic = JSON.parse(fs.readFileSync(new URL('../starter-pack/licences.json', import.meta.url)));
  eq(lic.files.map(f => f.id).join(), CATALOGUE.map(e => e.id).join(), 'licences.json lists every file');
});
test('peaks cover the whole buffer', () => {
  const d = new Float32Array(44100).map((_, i) => Math.sin(i / 20));
  const p = computePeaks({ numberOfChannels: 1, length: d.length, sampleRate: 44100, getChannelData: () => d });
  eq(p.data.length, Math.ceil(44100 / p.spp) * 2); ok(p.data[1] > 120 && p.data[0] < -120);
});

/* ---------- Limiter ---------- */
await (async () => {
  let Proc = null;
  globalThis.sampleRate = 44100;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {} }; } };
  globalThis.registerProcessor = (n, c) => { Proc = c; };
  await import('../js/engine/worklets/limiter.js');
  test('limiter worklet keeps every sample under the ceiling', () => {
    const lim = new Proc(), ceiling = 0.891;
    const params = { ceiling: [ceiling], release: [0.15], bypass: [0] };
    let maxOut = 0; const outAll = [];
    for (let b = 0; b < 400; b++) {
      const L = new Float32Array(128), R = new Float32Array(128);
      for (let i = 0; i < 128; i++) { const n = b * 128 + i; L[i] = Math.sin(n / 7) * (b % 50 < 25 ? 3 : 0.5) * (Math.random() < 0.01 ? 2 : 1); R[i] = L[i] * -0.8; }
      const out = [new Float32Array(128), new Float32Array(128)];
      lim.process([[L, R]], [out], params);
      for (let i = 0; i < 128; i++) { maxOut = Math.max(maxOut, Math.abs(out[0][i]), Math.abs(out[1][i])); outAll.push(out[0][i]); }
    }
    ok(maxOut <= ceiling + 1e-6, 'max ' + maxOut);
    ok(maxOut > ceiling * 0.95, 'actually reaches the ceiling: ' + maxOut);
  });
  test('limiter worklet is transparent below the ceiling (pure delay)', () => {
    const lim = new Proc(), lat = Math.round(0.005 * 44100) - 1;
    const params = { ceiling: [0.891], release: [0.15], bypass: [0] };
    const inp = [], out = [];
    for (let b = 0; b < 20; b++) {
      const L = new Float32Array(128).map((_, i) => Math.sin((b * 128 + i) / 5) * 0.5);
      const o = [new Float32Array(128), new Float32Array(128)];
      lim.process([[L]], [o], params);
      inp.push(...L); out.push(...o[0]);
    }
    for (let i = lat; i < inp.length; i++) near(out[i], inp[i - lat], 1e-6, 'sample ' + i);
  });
})();
test('JS safety limiter (used after loop folding)', () => {
  const a = new Float32Array(10000).map((_, i) => Math.sin(i / 9) * 1.6);
  softLimitInPlace([a], 0.891, 44100, true);
  ok(peakOf([a]) <= 0.891 + 1e-6);
});

test('sw.js caches every Audio Lab file', () => {
  const sw = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const root = new URL('../', import.meta.url);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'tests' ? [] : walk(new URL(e.name + '/', d))) : [new URL(e.name, d)]);
  const missing = walk(root).map(u => './audio-lab/' + u.pathname.slice(root.pathname.length)).filter(f => !f.endsWith('index.html') && !sw.includes(`'${f}'`));
  eq(missing.join(', '), '', 'missing from sw.js');
});

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
