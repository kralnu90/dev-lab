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

/* ---------- Phase 2: music theory ---------- */
const M = await import('../js/util/music.js');
const N = await import('../js/engine/notes.js');
const I = await import('../js/instruments/index.js');
test('scales and scale lock', () => {
  const am = { root: 'A', scale: 'minor' };
  ok(M.inScale(57, am) && M.inScale(60, am) && !M.inScale(61, am), 'A minor membership');
  eq(M.snapToScale(61, am), 62, 'C# → D in A minor (ties go up)');
  eq(M.snapToScale(66, { root: 'C', scale: 'majorPentatonic' }), 67, 'F# → G in C pentatonic');
  eq(M.noteName(60), 'C4');
});
test('diatonic chords: labels and notes', () => {
  const c = M.diatonicChords({ root: 'C', scale: 'major' });
  eq(c.map(x => x.label).join(' '), 'I ii iii IV V vi vii°');
  eq(c[0].notes.join(','), '60,64,67'); eq(c[4].name, 'G');
  const a = M.diatonicChords({ root: 'A', scale: 'minor' });
  eq(a.map(x => x.label).join(' '), 'i ii° III iv v VI VII');
  eq(M.diatonicChords({ root: 'E', scale: 'blues' }).length, 7, 'pentatonic/blues still give 7 pads');
});
test('quantise strength, lengths, humanise bounds', () => {
  const ns = [{ id: 1, start: 0.3, length: 0.2, velocity: 0.8 }, { id: 2, start: 1.13, length: 0.6, velocity: 0.8 }];
  const q = M.quantize(ns, 0.25);
  eq(q[0].start, 0.25); eq(q[1].start, 1.25);
  near(M.quantize(ns, 0.25, { strength: 0.5 })[0].start, 0.275, 1e-9);
  eq(M.quantize(ns, 0.25, { lengths: true })[1].length, 0.5);
  const hm = M.humanize(q, 1, () => 1);
  ok(hm.every(n => n.velocity <= 1 && n.start >= 0), 'humanise stays in range');
});
test('arpeggiator sequences', () => {
  eq(M.arpSequence([64, 60, 67], 'up').join(), '60,64,67');
  eq(M.arpSequence([60, 64, 67], 'down').join(), '67,64,60');
  eq(M.arpSequence([60, 64, 67], 'updown').join(), '60,64,67,64');
  eq(M.arpSequence([60, 64], 'up', 2).join(), '60,64,72,76');
});

/* ---------- Phase 2: note events ---------- */
const itrack = clips => ({ type: 'instrument', instrument: { kind: 'synth', swing: 0 }, clips });
test('looped note clip: events in half-open windows, no duplicates, cut at loop end', () => {
  const t = itrack([{ kind: 'notes', start: 4, length: 8, offset: 0, loop: true, contentLength: 2,
    notes: [{ pitch: 60, start: 0, length: 0.5, velocity: 1 }, { pitch: 62, start: 1.5, length: 1, velocity: 0.5 }] }]);
  const all = [];
  for (let b = 0; b < 16; b += 0.1) all.push(...N.collectNoteEvents(t, b, b + 0.1));
  eq(all.filter(e => e.pitch === 60).map(e => +e.beat.toFixed(6)).join(), '4,6,8,10');
  eq(all.filter(e => e.pitch === 62).length, 4);
  eq(all.find(e => e.pitch === 62).dur, 0.5, 'note longer than the loop is cut at the loop end');
  const cut = N.collectNoteEvents(t, 4, 5, 4.25);
  eq(cut[0].dur, 0.25, 'cut at transport loop end');
});
test('note clip offset and non-looped clips', () => {
  const t = itrack([{ kind: 'notes', start: 0, length: 2, offset: 1, loop: false, contentLength: 4,
    notes: [{ pitch: 60, start: 0.5, length: 1, velocity: 1 }, { pitch: 64, start: 1.5, length: 1, velocity: 1 }, { pitch: 67, start: 3.5, length: 1, velocity: 1 }] }]);
  const ev = N.collectNoteEvents(t, 0, 10);
  eq(ev.map(e => e.pitch).join(), '64', 'only notes inside the visible part play');
  eq(ev[0].beat, 0.5); eq(ev[0].dur, 1);
});
test('drum pattern: steps, swing, probability', () => {
  const pat = N.emptyPattern(16);
  pat.cells.kick[0] = { v: 1, p: 1 }; pat.cells.hatC[1] = { v: 0.5, p: 1 }; pat.cells.snare[4] = { v: 0.9, p: 0.5 };
  const t = { type: 'instrument', instrument: { kind: 'drums', swing: 0.5, patterns: { A: pat } }, clips: [{ kind: 'pattern', pattern: 'A', start: 0, length: 8 }] };
  const ev = N.collectNoteEvents(t, 0, 8, Infinity, () => 0.9); // 0.9 ≥ 0.5 → snare skipped
  eq(ev.filter(e => e.pitch === 36).map(e => e.beat).join(), '0,4');
  near(ev.find(e => e.pitch === 42).beat, 0.25 + 0.5 * 0.25 * 0.5, 1e-9, 'swing delays off-beat 16ths');
  eq(ev.filter(e => e.pitch === 38).length, 0, 'probability');
  eq(N.collectNoteEvents(t, 0, 8, Infinity, () => 0.1).filter(e => e.pitch === 38).length, 2);
});
test('split note clip keeps notes on both sides via offset', () => {
  const c = { id: 'a', kind: 'notes', start: 0, length: 4, offset: 0, loop: false, contentLength: 4, notes: [{ pitch: 60, start: 1, length: 1 }, { pitch: 62, start: 3, length: 1 }] };
  const [l, r] = N.splitNoteClip(c, 2, () => 'b');
  const t = itrack([l, r]);
  eq(N.collectNoteEvents(t, 0, 4).map(e => e.pitch + '@' + e.beat).join(), '60@1,62@3');
  ok(l.notes !== r.notes, 'independent note arrays');
});

/* ---------- Phase 2: presets & templates ---------- */
const presets = {};
for (const k of ['synth', 'drums', 'sampler', 'fm']) presets[k] = JSON.parse(fs.readFileSync(new URL(`../presets/${k}.json`, import.meta.url))).presets.map(x => ({ ...x, kind: k, builtIn: true }));
I.setPresets(presets);
test('at least 30 presets, every one valid at macro extremes', () => {
  const total = presets.synth.length + presets.drums.length + presets.sampler.length;
  ok(total >= 30, 'total ' + total);
  for (const cat of ['Bass', 'Lead', 'Pad', 'Pluck', 'Keys', 'Strings', 'Brass', 'Chiptune']) ok(presets.synth.some(p => p.category === cat), 'has ' + cat);
  for (const kit of ['8-bit kit', 'Rock kit', 'Electronic kit', 'Orchestral percussion']) ok(presets.drums.some(p => p.name === kit), 'has ' + kit);
  const finite = (o, path = '') => { for (const [k, v] of Object.entries(o)) { if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('NaN at ' + path + k); if (v && typeof v === 'object') finite(v, path + k + '.'); } };
  for (const kind of Object.keys(presets)) for (const p of presets[kind]) for (const m of [0, 0.5, 1]) {
    const inst = I.instrumentFromPreset(p);
    inst.macros = Object.fromEntries(I.MACROS[kind].map(x => [x.id, m]));
    finite(I.effectiveParams(inst), p.name + ':');
  }
  const mid = I.effectiveParams(I.instrumentFromPreset(presets.synth[0]));
  eq(mid.filter.cutoff, I.deepMerge(I.KINDS.synth.defaults, presets.synth[0].params).filter.cutoff, 'macros at 0.5 = preset sound');
});
{
  const { buildTemplate, TEMPLATES } = await import('../js/storage/templates.js');
  test('every song template builds a playable project', () => {
    ok(TEMPLATES.length >= 7, 'templates');
    for (const t of TEMPLATES) {
      const p = buildTemplate(t.id);
      ok(p.bpm >= 20 && p.tracks.length >= 3, t.id);
      for (const tr of p.tracks) if (tr.type === 'instrument') { ok(tr.instrument && I.KINDS[tr.instrument.kind], t.id + ' instrument'); N.collectNoteEvents(tr, 0, 16); }
    }
    const b = buildTemplate('battle');
    eq(b.bpm, 140); eq(b.key.root + b.key.scale, 'Aminor'); ok(b.loop.on && b.loop.end === 16, 'battle loops 4 bars');
    ok(N.collectNoteEvents(b.tracks[0], 0, 16).length > 10, 'starter drum pattern');
  });
}

/* ---------- Phase 3: loudness, DSP, automation, reverb ---------- */
const LD = await import('../js/util/loudness.js');
const DS = await import('../js/util/dsp.js');
const AU = await import('../js/engine/automation.js');
const IR = await import('../js/engine/reverb-ir.js');
const sine = (sec, f, a, sr = 48000) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => a * Math.sin(2 * Math.PI * f * i / sr));
test('LUFS: full-scale 997 Hz sine in one channel = −3.01 LUFS (BS.1770 reference)', () => {
  const m = LD.measureLoudness([sine(5, 997, 1)], 48000);
  near(m.integrated, -3.01, 0.05, 'integrated');
  near(LD.measureLoudness([sine(5, 997, 0.1), sine(5, 997, 0.1)], 48000).integrated, -20.0, 0.1, 'stereo −20 dBFS sine ≈ −20 LUFS');
  eq(LD.measureLoudness([new Float32Array(48000 * 3)], 48000).integrated, -Infinity, 'silence is gated out');
});
test('normalise to loudness target and keep peaks under −1 dBFS', () => {
  const x = sine(4, 440, 0.05, 44100);
  const r = DS.normalizeLoudness([x, x], 44100, -15);
  near(LD.measureLoudness(r.channels, 44100).integrated, -15, 0.3, 'hits target');
  ok(DS.peakOf(r.channels) <= 0.8913 + 1e-6, 'peak limited');
});
test('auto-trim silence, normalise peak, remove DC, mono, swap', () => {
  const sr = 44100, x = new Float32Array(sr * 2);
  for (let i = sr / 2; i < sr; i++) x[i] = 0.3 * Math.sin(i / 10);
  const t = DS.autoTrim([x], sr, -45);
  ok(!t.empty && t.channels[0].length < sr * 0.62 && t.channels[0].length > sr * 0.49, 'trimmed length ' + t.channels[0].length);
  near(DS.peakOf(DS.normalizePeak([x], -1)), Math.pow(10, -1 / 20), 1e-3);
  const dc = DS.removeDC([Float32Array.from({ length: sr }, (_, i) => 0.4 + 0.1 * Math.sin(i / 20))]);
  let m = 0; for (let i = sr / 2; i < sr; i++) m += dc[0][i]; ok(Math.abs(m / (sr / 2)) < 0.01, 'mean removed');
  eq(DS.toMono([x, x]).length, 1); eq(DS.swapChannels([new Float32Array([1]), new Float32Array([2])])[0][0], 2);
});
test('cut / paste / fades / reverse keep lengths right', () => {
  const x = [Float32Array.from({ length: 100 }, (_, i) => i)];
  eq(DS.deleteRange(x, 10, 20)[0].length, 90); eq(DS.insertAt(x, 50, [new Float32Array(5)])[0].length, 105);
  eq(DS.reverse(x)[0][0], 99); eq(DS.fade(x, 'in', 0, 10, 'linear')[0][0], 0); eq(x[0][5], 5, 'originals untouched (undo-safe)');
});
test('time stretch and pitch shift: lengths and pitch', () => {
  const sr = 22050, x = sine(1, 300, 0.5, sr);
  const st = DS.timeStretch([x], sr, 1.5);
  near(st[0].length, Math.round(x.length * 1.5), 2, 'stretched length');
  const ps = DS.pitchShift([x], sr, 12);
  eq(ps[0].length, x.length, 'pitch shift keeps length');
  let zc = 0; const y = ps[0]; for (let i = sr * 0.2; i < sr * 0.8; i++) if (y[i - 1] <= 0 && y[i] > 0) zc++;
  near(zc / 0.6, 600, 40, 'an octave up (~600 Hz)');
  eq(DS.resample([x], 2)[0].length, x.length * 2);
});
test('seamless loop tool: crossfade turns a clicking seam into a clean one', () => {
  const sr = 44100, x = sine(1.2, 220, 0.5, sr);
  const s0 = 4410, e0 = 4410 + 10000; // not a whole number of cycles → click
  eq(DS.loopQuality([x], s0, e0, sr).level, 'click');
  const zs = DS.nearestZeroCrossing([x], s0), ze = DS.nearestZeroCrossing([x], e0);
  ok(Math.abs(x[zs]) < 0.02 && Math.abs(x[ze]) < 0.02, 'zero crossings found');
  const xf = DS.loopCrossfade([x], s0, e0, Math.round(sr * 0.02));
  ok(DS.loopQuality(xf, s0, e0, sr).level !== 'click', 'crossfaded seam is clean: ' + JSON.stringify(DS.loopQuality(xf, s0, e0, sr)));
});
test('slicing finds the hits of the starter drum loop', () => {
  const e = CATALOGUE.find(c => c.id === 'drum-loop-120');
  const r = renderStarter(e);
  const hits = DS.detectTransients(r.channels, r.sampleRate, 0.5);
  ok(hits.length >= 8 && hits.length <= 32, 'hits ' + hits.length);
  eq(DS.gridSlices(1000, 4).join(), '0,250,500,750');
});
test('automation: value interpolation and ready-made shapes', () => {
  const pts = [{ beat: 0, value: 200 }, { beat: 8, value: 8000 }, { beat: 16, value: 200 }];
  eq(AU.valueAt(pts, -1), 200); eq(AU.valueAt(pts, 4), 4100); eq(AU.valueAt(pts, 20), 200); eq(AU.valueAt([], 2), null);
  const sw = AU.shapePoints('sweep', 0, 16, { min: 30, max: 20000, log: true, def: 2000 });
  eq(sw.length, 3); ok(sw[1].value > sw[0].value, 'sweep goes up then down');
  const tr = { id: 't', volumeDb: 0, pan: 0, fx: [{ id: 'f', type: 'filter', params: {} }], automation: [{ target: 'fx:f:cutoff', on: true, points: pts }] };
  ok(AU.automatableTargets(tr).some(t => t.target === 'fx:f:cutoff'), 'filter cutoff can be automated');
  eq(AU.targetInfo(tr, 'fx:f:cutoff').log, true);
  ok(AU.automatedKeys({ tracks: [tr], buses: [], master: {} }).has('t|fx:f:cutoff'), 'mixer knows it is automated');
});
test('generated reverb spaces: finite, decaying, all five', () => {
  for (const k of ['room', 'hall', 'cave', 'cathedral', 'forest']) {
    const ch = IR.makeIRChannels(k, 22050);
    ok(ch.length === 2 && ch[0].every(Number.isFinite), k + ' finite');
    const q = Math.floor(ch[0].length / 4); let a = 0, b = 0;
    for (let i = 0; i < q; i++) { a += ch[0][i] ** 2; b += ch[0][ch[0].length - q + i] ** 2; }
    ok(a > b * 10, k + ' decays');
  }
});

/* ---------- Phase 4 ---------- */
const Z = await import('../js/util/zip.js');
const OG = await import('../js/util/compress.js');
const PI = await import('../js/util/pitch.js');
const GT = await import('../js/engine/gametools.js');
const LY = await import('../js/engine/layers.js');
const CP = await import('../js/engine/comp.js');
const LDM = await import('../js/engine/load.js');
const FZ = await import('../js/engine/freeze.js');
const SF = await import('../../shared/sfx-render.js');
const { buildTemplate } = await import('../js/storage/templates.js');
const { normalizeProject } = await import('../js/storage/projects.js');
test('zip: stored files round-trip with correct CRCs', async () => {
  eq(Z.crc32(new TextEncoder().encode('123456789')), 0xCBF43926, 'CRC-32 check value');
});
await (async () => {
  try {
    const blob = await Z.makeZip([{ name: 'a.txt', data: 'hello' }, { name: 'a.txt', data: new Uint8Array([1, 2, 3]) }, { name: 'b.wav', data: encodeWAV([new Float32Array(100)], 44100, 16) }]);
    const u8 = new Uint8Array(await blob.arrayBuffer());
    const files = Z.readZip(u8);
    eq(files.length, 3); eq(files[0].name, 'a.txt'); eq(files[1].name, 'a_2.txt', 'duplicate names made unique');
    ok(files.every(f => f.crcOk), 'crc ok'); eq(new TextDecoder().decode(files[0].bytes), 'hello');
    eq(new DataView(u8.buffer).getUint32(u8.length - 22, true), 0x06054b50, 'end of central directory');
    pass++; results.push('  ✓ zip: three files, unique names, CRCs and directory');
  } catch (e) { fail++; results.push('  ✗ zip async\n      ' + e.stack); }
})();
test('Ogg: CRC, page structure, OpusHead/OpusTags, granule = exact length', () => {
  eq(OG.oggCrc(new TextEncoder().encode('123456789')), 0x89A1897F, 'Ogg CRC check value');
});
await (async () => {
  try {
    const packets = Array.from({ length: 300 }, (_, i) => ({ data: new Uint8Array(100 + (i % 7) * 60).fill(i & 255), samples: 960 }));
    const blob = OG.oggOpusFile(packets, { channels: 2, preSkip: 312, inputRate: 44100, totalSamples: 287000, comments: ['LOOPSTART=0'] });
    const pages = OG.readOgg(new Uint8Array(await blob.arrayBuffer()));
    ok(pages.every(p => p.crcOk), 'every page CRC valid');
    eq(pages[0].flags & 2, 2, 'BOS'); eq(pages[pages.length - 1].flags & 4, 4, 'EOS');
    eq(new TextDecoder().decode(pages[0].packets[0].subarray(0, 8)), 'OpusHead');
    eq(pages[0].packets[0][10] | (pages[0].packets[0][11] << 8), 312, 'pre-skip');
    eq(new TextDecoder().decode(pages[1].packets[0].subarray(0, 8)), 'OpusTags');
    const audio = pages.slice(2).flatMap(p => p.packets);
    eq(audio.length, 300, 'all packets back'); eq(audio[17].length, packets[17].data.length);
    eq(pages[pages.length - 1].granule, 312 + 287000, 'end trimming to the exact length');
    ok(pages.slice(2, -1).every((p, i, a) => i === 0 || p.granule > a[i - 1].granule), 'granules increase');
    pass++; results.push('  ✓ Ogg Opus muxer: pages, CRCs, headers, packets, exact end granule');
  } catch (e) { fail++; results.push('  ✗ Ogg async\n      ' + e.stack); }
})();
test('resample 44.1 → 48 kHz keeps a sine at the same pitch', () => {
  const x = new Float32Array(4410).map((_, i) => Math.sin(2 * Math.PI * 441 * i / 44100));
  const y = OG.resample(x, 44100, 48000);
  eq(y.length, 4800);
  const r = PI.detectPitch(y.subarray(1000, 4000), 48000); near(r.freq, 441, 1);
});
test('tuner: YIN finds pitches within 1 cent-ish, ignores silence and noise', () => {
  for (const f of [82.41, 110, 196, 329.63, 440, 880]) {
    const sr = 48000, b = new Float32Array(4096).map((_, i) => 0.5 * Math.sin(2 * Math.PI * f * i / sr) + 0.2 * Math.sin(4 * Math.PI * f * i / sr));
    const r = PI.detectPitch(b, sr); ok(r, 'found ' + f);
    near(1200 * Math.log2(r.freq / f), 0, 3, 'cents at ' + f);
  }
  eq(PI.detectPitch(new Float32Array(4096), 48000), null, 'silence');
  let s = 1; const noise = new Float32Array(4096).map(() => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; });
  const rn = PI.detectPitch(noise, 48000); ok(!rn || rn.clarity < 0.75, 'noise has no clear pitch');
  const n = PI.noteFromFreq(445); eq(n.name, 'A'); eq(n.octave, 4); near(n.cents, 20, 1);
});
test('variation plan: seeded, spread out, inside the ranges', () => {
  const a = GT.planVariations(6, { pitch: 2, volume: 3, filter: 0.5, seed: 9 }), b = GT.planVariations(6, { pitch: 2, volume: 3, filter: 0.5, seed: 9 });
  eq(JSON.stringify(a), JSON.stringify(b), 'same seed = same plan');
  ok(a.every(v => Math.abs(v.pitch) <= 2 && Math.abs(v.gainDb) <= 3), 'within ranges');
  const ps = a.map(v => v.pitch).sort((x, y) => x - y);
  ok(ps.slice(1).every((p, i) => p - ps[i] > 0.15), 'pitches spread out, no near-duplicates');
  ok(GT.planVariations(4, { filter: 0, seed: 2 }).every(v => !v.filter.type), 'tone off = no filter');
});
test('ambience plan: density, wrap-safe times, seeded', () => {
  const ev = GT.planAmbience(60, [{ density: 12, volume: [-12, -6], pan: 0.5, pitch: 1, duration: 0.5 }, { density: 2, duration: 4 }], 3);
  const a = ev.filter(e => e.layer === 0).length, b = ev.filter(e => e.layer === 1).length;
  ok(a >= 7 && a <= 18, 'about 12 per minute, got ' + a); ok(b >= 1 && b <= 5, 'about 2, got ' + b);
  ok(ev.every(e => e.time >= 0 && e.time < 60 && e.gainDb >= -12 - 1e-9), 'inside the loop');
  ok(ev.every((e, i) => i === 0 || e.time >= ev[i - 1].time), 'sorted');
  eq(JSON.stringify(ev), JSON.stringify(GT.planAmbience(60, [{ density: 12, volume: [-12, -6], pan: 0.5, pitch: 1, duration: 0.5 }, { density: 2, duration: 4 }], 3)));
  near(GT.fitLength(30, 8), 32, 1e-9); near(GT.fitLength(3, 8), 8, 1e-9);
});
test('adaptive layers: stack and crossfade gains', () => {
  eq(JSON.stringify(LY.layerGains(0, 3, 'stack')), JSON.stringify([1, 0, 0]));
  eq(JSON.stringify(LY.layerGains(1, 3, 'stack')), JSON.stringify([1, 1, 1]));
  const m = LY.layerGains(0.5, 3, 'stack'); eq(m[1], 1); eq(m[2], 0);
  const x = LY.layerGains(0.25, 3, 'crossfade'); near(x[0] ** 2 + x[1] ** 2, 1, 1e-6, 'equal power'); eq(x[2], 0);
  eq(JSON.stringify(LY.layerGains(1, 3, 'crossfade')), JSON.stringify([0, 0, 1]));
});
test('Adaptive Battle template: 3 layers, all tracks assigned, layer-set JSON', () => {
  const p = normalizeProject(buildTemplate('adaptive'));
  const by = LY.tracksByLayer(p);
  eq(by.calm.length, 2); eq(by.tension.length, 2); eq(by.combat.length, 2); eq(by.always.length, 0);
  ok(p.tracks.some(t => t.instrument.kind === 'fm'), 'uses the FM synth');
  ok(p.tracks.every(t => t.clips.length && t.clips.every(c => c.length === 16)), 'every track has a 4-bar clip');
  const j = LY.layerSetJSON(p, { calm: 'c.wav', tension: 't.wav', combat: 'x.wav' });
  eq(j.layers.map(l => l.name).join(), 'Calm,Tension,Combat'); eq(j.layers[2].file, 'x.wav'); eq(j.base, null); eq(j.mode, 'stack');
});
test('take comping: paint segments, equal-power joins, exact copies away from joins', () => {
  const len = 44100;
  let segs = [{ from: 0, to: len, take: 0 }];
  segs = CP.paintSegment(segs, 10000, 20000, 1, len);
  eq(segs.length, 3); eq(segs[1].take, 1); eq(segs[1].from, 10000);
  segs = CP.paintSegment(segs, 15000, 30000, 1, len);
  eq(segs.length, 3, 'merged with the neighbour of the same take'); eq(segs[1].to, 30000);
  const t0 = [new Float32Array(len).fill(0.5)], t1 = [new Float32Array(len).fill(-0.25)];
  const out = CP.renderComp([t0, t1], segs, 441)[0];
  eq(out[5000], 0.5); eq(out[20000], -0.25); eq(out[40000], 0.5);
  ok(out[10000] < 0.5 && out[10000] > -0.25, 'blended at the join');
  ok(out.every(Number.isFinite));
});
test('CPU estimate: frozen tracks are cheaper, reverb is heavy', () => {
  const p = normalizeProject(buildTemplate('adaptive'));
  const a = LDM.estimateLoad(p, {}, 0);
  p.tracks[0].fx = [{ id: 'r', type: 'reverb', on: true, params: {} }];
  const b = LDM.estimateLoad(p, {}, 0); ok(b.units > a.units + 5, 'reverb adds a lot');
  p.tracks[0].frozen = { sampleId: 'x' };
  const c = LDM.estimateLoad(p, { [p.tracks[0].id]: 10 }, 0); ok(c.units < b.units, 'frozen = cheaper');
  const twelve = { tracks: Array.from({ length: 12 }, (_, i) => ({ id: 't' + i, name: 'T', type: 'audio', fx: [{ type: 'eq' }, { type: 'compressor' }] })), buses: [], master: { fx: [] } };
  const d = LDM.estimateLoad(twelve, {}, 12); ok(d.percent < 75, 'the brief\'s 12 tracks × 2 effects is comfortably inside the budget: ' + d.percent + '%');
});
test('freeze: render copy keeps only that track, baked pan/fx, and goes stale on edits', () => {
  const p = normalizeProject(buildTemplate('adaptive'));
  const t = p.tracks[1]; t.volumeDb = -9; t.sends = { 'bus-reverb': 0.5 }; t.automation = [{ target: 'volume', on: true, points: [{ beat: 0, value: -3 }] }, { target: 'pan', on: true, points: [{ beat: 0, value: 0.5 }] }];
  const fp = FZ.freezeProject(p, t.id);
  eq(fp.tracks.length, 1); eq(fp.tracks[0].volumeDb, 0, 'fader stays live'); eq(JSON.stringify(fp.tracks[0].sends), '{}');
  eq(fp.tracks[0].automation.length, 1, 'only non-volume lanes baked'); eq(fp.master.limiter.on, false);
  t.frozen = { sampleId: 's', start: 0, length: 20, hash: FZ.freezeHash(p, t) };
  eq(FZ.freezeStale(p, t), false); t.volumeDb = 0; eq(FZ.freezeStale(p, t), false, 'volume changes are fine');
  t.clips[0].notes.push({ id: 'n', pitch: 60, start: 0, length: 1, velocity: 0.5 }); eq(FZ.freezeStale(p, t), true, 'note edits make it stale');
  const clips = T.audioClipsOf(t); eq(clips.length, 1); eq(clips[0].sampleId, 's');
  eq(T.clipsStartingIn(p, 0, 0.1).some(a => a.track === t), true, 'scheduler plays the frozen audio');
});
test('Sound Lab SFX renderer: length, finite, slides and silence at the end', () => {
  const a = SF.renderSfx({ wave: 'square', freq: 600, freqEnd: 1200, attack: 0.01, sustain: 0.05, decay: 0.1 }, 44100);
  eq(a.length, Math.round(0.16 * 44100)); ok(a.every(Number.isFinite)); ok(Math.max(...a.map(Math.abs)) > 0.1, 'audible');
  ok(Math.abs(a[a.length - 1]) < 0.02, 'decays to silence');
  for (const w of ['saw', 'sine', 'triangle', 'noise']) ok(SF.renderSfx({ wave: w, crush: 0.5, highpass: 200, lowpass: 3000 }).every(Number.isFinite), w);
});
test('starter pack v2: ambience one-shots exist and are listed in licences.json', () => {
  const lic = JSON.parse(fs.readFileSync(new URL('../starter-pack/licences.json', import.meta.url)));
  for (const id of ['bird-chirp', 'water-drip', 'thunder', 'creak']) { ok(CATALOGUE.find(e => e.id === id && e.since === 2), id); ok(lic.files.some(f => f.id === id), id + ' licence'); }
});
test('FM synth presets valid and macros stay in range', () => {
  const fm = presets.fm; ok(fm.length >= 10, 'at least 10 FM presets');
  for (const pr of fm) for (const v of [0, 0.5, 1]) {
    const inst = { kind: 'fm', params: pr.params, macros: { brightness: v, length: v, metal: v, strike: v, wobble: v } };
    const e = I.effectiveParams(inst);
    ok(e.index >= 0 && e.index <= 30 && e.mod.ratio > 0 && e.ampEnv.d > 0 && Number.isFinite(e.tone), pr.name + ' @' + v);
  }
});

/* ---------- Blocks ---------- */
const BK = await import('../js/util/blocks-core.js');
const { DANCE } = await import('../blocks/dance/pack.js');
const KEYS24 = M.ROOTS.flatMap(root => ['minor', 'major'].map(scale => ({ root, scale })));
const partsOf = (def, key, bpm = 140) => def.build(BK.makeKit(key), 60 / bpm).flatMap(g => g.parts || [g]);
test('Dance pack: six blocks of each kind, everything a block needs, unique names', () => {
  eq(DANCE.blocks.length, 36);
  for (const c of BK.CATS) eq(DANCE.blocks.filter(b => b.cat === c.id).length, 6, c.id);
  eq(new Set(DANCE.blocks.map(b => b.ref)).size, 36, 'ids'); eq(new Set(DANCE.blocks.map(b => b.name)).size, 36, 'names');
  for (const b of DANCE.blocks) {
    ok([1, 2, 4].includes(b.bars) && b.lufs < -10 && b.lufs > -35 && b.version >= 1, b.id);
    if (b.loop && b.tonal) eq(b.bars, 4, b.id + ' follows the four chords, so it must be four bars');
    ok(!(b.loop && b.ends), b.id);
  }
});
test('Dance pack: every bass, chord and lead note is in key, in all 24 keys, at sensible pitches', () => {
  for (const key of KEYS24) for (const b of DANCE.blocks.filter(x => x.tonal && x.loop)) for (const p of partsOf(b, key)) for (const n of p.notes || []) {
    ok(BK.inBlockScale(n.p, key), `${b.id} in ${BK.keyName(key)}: note ${n.p}`);
    ok(n.p >= 28 && n.p <= 100, `${b.id} in ${BK.keyName(key)}: pitch ${n.p}`);
  }
});
test('Dance pack: notes and hits stay inside their block, and every sound file exists, is used and is credited', () => {
  const dir = new URL('../blocks/dance/', import.meta.url), used = new Set();
  for (const bpm of [70, 140, 200]) for (const b of DANCE.blocks) for (const p of partsOf(b, DANCE.key, bpm)) {
    for (const n of p.notes || []) ok(n.s >= 0 && n.s < b.bars * 4 && n.l > 0 && n.v > 0 && n.v <= 1, `${b.id} note ${JSON.stringify(n)}`);
    for (const x of p.hits || []) { ok(x.s >= 0 && x.s < b.bars * 4, `${b.id} hit at ${x.s}`); ok(DANCE.files.includes(x.f), `${b.id} uses ${x.f}`); used.add(x.f); }
  }
  eq([...DANCE.files].sort().join(), [...used].sort().join(), 'files listed and used');
  const lic = JSON.parse(fs.readFileSync(new URL('licences.json', dir), 'utf8'));
  eq(lic.files.map(f => f.file).sort().join(), DANCE.files.map(f => f + '.wav').sort().join(), 'licences.json');
  for (const f of DANCE.files) { const w = parseWAV(fs.readFileSync(new URL(f + '.wav', dir)).buffer.slice(0)); eq(w.sampleRate, 44100, f); }
});
test('blocks: chords for a key (Am F C G; a major key starts on its own chord)', () => {
  const names = key => { const k = BK.makeKit(key); return [0, 1, 2, 3].map(b => { const v = k.voice((b + k.rotate) % 4, 0, 3).map(n => n % 12), root = k.bass((b + k.rotate) % 4) % 12; return M.ROOTS[root] + (v.includes((root + 3) % 12) ? 'm' : ''); }).join(' '); };
  eq(names({ root: 'A', scale: 'minor' }), 'Am F C G');
  eq(names({ root: 'C', scale: 'major' }), 'C G Am F');
  eq(names({ root: 'E', scale: 'dorian' }), 'Em C G D', 'other minor-like scales count as minor');
  for (const key of KEYS24) { const k = BK.makeKit(key); for (let b = 0; b < 4; b++) ok(k.bass(b) >= 28 && k.bass(b) <= 39, 'bass range'); }
});
test('blocks: a placed block plays the bars it sits on, wherever it is and whatever the tempo', () => {
  const def = DANCE.blocks.find(b => b.id === 'supersaw'), song = { bpm: 120, key: { root: 'A', scale: 'minor' } };
  const at = (start, s = song) => BK.newBlockClip(def, s, start, 16, 'x').phase;
  eq(at(0), 0); near(at(8), 4, 1e-6, 'bar 3 = two bars in'); near(at(20), 2, 1e-6, 'bar 6 = one bar in'); near(at(8, { ...song, bpm: 240 }), 2, 1e-6, 'twice the speed');
  const c = BK.newBlockClip(def, song, 0, 16, 'x');
  ok(!BK.differs(c, BK.derive(c, def, song)), 'already right');
  c.start = 4; ok(BK.differs(c, BK.derive(c, def, song)), 'moved: needs putting right');
  c.loop = false; eq(Object.keys(BK.derive(c, def, song)).join(), 'sampleId', 'Loop turned off in Arrange is left alone');
  const riser = DANCE.blocks.find(b => b.id === 'riser');
  near(BK.newBlockClip(riser, song, 0, 8, 'y').offset, 4, 1e-6, 'a short riser keeps its end');
  eq(BK.newBlockClip(riser, song, 0, 64, 'y').length, 16, 'one-shots are never longer than they are');
});
test('blocks: saved once per tempo, and per key only when the key matters', () => {
  const id = (b, bpm, root, scale) => BK.renderId(DANCE.blocks.find(x => x.id === b), { bpm, key: { root, scale } });
  eq(id('kick', 140, 'A', 'minor'), id('kick', 140, 'D', 'major')); ok(id('kick', 140, 'A', 'minor') !== id('kick', 141, 'A', 'minor'));
  ok(id('arp', 140, 'A', 'minor') !== id('arp', 140, 'A#', 'minor') && id('arp', 140, 'A', 'minor') !== id('arp', 140, 'A', 'major'));
  eq(id('arp', 140, 'A', 'minor'), id('arp', 140.0001, 'A', 'dorian'));
});
test('blocks: making room on a lane (cut, split, push aside) and finding space', () => {
  const L = (id, start, length, loop = true) => ({ id, start, length, loop });
  let n = 0; const mk = () => 'n' + ++n;
  const show = a => a.map(c => `${c.id}:${c.start}+${c.length}`).sort().join(' ');
  eq(show(BK.clearRange([L('a', 0, 32)], 8, 16, mk)), 'a:0+8 n1:16+16', 'split');
  eq(show(BK.clearRange([L('a', 0, 8), L('b', 8, 8), L('c', 20, 8)], 4, 24, mk)), 'a:0+4 c:24+4', 'cut both sides, remove the middle');
  eq(show(BK.clearRange([L('v', 0, 8, false)], 0, 4, mk)), '', 'half a word makes no sense');
  eq(show(BK.clearRange([L('a', 0, 8), L('m', 0, 8)], 0, 8, mk, new Set(['m']))), 'm:0+8', 'the one being moved is kept');
  const clips = [L('a', 8, 8), L('b', 24, 8)];
  eq(BK.roomAt(clips, 0), 8); eq(BK.roomAt(clips, 8), 0); eq(BK.roomAt(clips, 12), 0); eq(BK.roomAt(clips, 16), 8); eq(BK.roomAt(clips, 32), Infinity); eq(BK.roomAt(clips, 8, new Set(['a'])), 16);
  eq(BK.freeLane([{ type: 'audio', blocks: true, clips }, { type: 'audio', clips: [] }, { type: 'audio', blocks: true, clips: [] }], 8, 12), 2, 'only blocks lanes count');
});
{
  const { demoSong, newBlocksSong } = await import('../js/storage/templates.js');
  test('blocks: the demo tune is tidy (real blocks, nothing overlapping, "go" lands on the drop)', () => {
    const p = demoSong(); eq(p.bpm, 140); eq(p.tracks.length, 8); eq(T.contentEndBeat(p), 160, '40 bars');
    for (const t of p.tracks) { ok(BK.isLane(t)); const c = [...t.clips].sort((a, b) => a.start - b.start); for (let i = 1; i < c.length; i++) ok(c[i].start >= c[i - 1].start + c[i - 1].length, `${t.name}: ${c[i - 1].name} runs into ${c[i].name}`); }
    const go = p.tracks.flatMap(t => t.clips).find(c => c.block === 'dance/go'), drop = p.tracks[4].clips.find(c => c.block === 'dance/supersaw');
    eq(go.start + 4, drop.start); eq(newBlocksSong().tracks.length, 8);
  });
}

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
