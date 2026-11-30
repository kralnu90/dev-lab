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
for (const k of ['synth', 'drums', 'sampler']) presets[k] = JSON.parse(fs.readFileSync(new URL(`../presets/${k}.json`, import.meta.url))).presets.map(x => ({ ...x, kind: k, builtIn: true }));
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

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
