// The Dance pack: 36 blocks for Audio Lab's Blocks tab.
// Each block is a small recipe (notes, sounds, effects) that Audio Lab plays through its own synths, drums and effects
// and saves as audio at the song's tempo and key. Drum hits and vocals are CC0 recordings (see licences.json).
// Written in A minor terms with a kit from js/util/blocks-core.js, so every key works. Times are in beats.
//
// A part: { synth | fm: params, notes: [{ p, s, l, v }] }  or  { hits: [{ f, s, l?, db?, rate?, from?, rev? }] }
//   p pitch, s start, l length, v velocity · f file, db level, from seconds into the file, rev backwards
//   fx: [[type, params], …] · vol dB · pan · auto: { volume | '<fx index>.<param>': [[beat, value], …] }
// Or a group: { parts: […], fx, vol, auto }: its parts share one set of effects (one reverb, not one per layer).
// tonal: follows the chords. loop: repeats and can be any length. ends: always finishes at the end of its clip.

const S = 0.25; // a 16th

/* ---------- helpers ---------- */
const bars = (n, fn) => Array.from({ length: n }, (_, b) => fn(b)).flat();
/** 'x..x' → step numbers. X = accent. */
const hitsOf = pat => [...pat].flatMap((c, i) => (c === '.' || c === ' ' ? [] : [{ i, v: c === 'X' ? 1 : c === 'x' ? 0.78 : 0.5 }]));
/** Volume that ducks on every beat, so whatever this is leaves room for the kick. */
const pump = (beats, depth = 12, until = 0.62) => [...bars(beats, b => [[b, -depth], [b + 0.12, -depth * 0.8], [b + until * 0.6, -depth * 0.22], [b + until, 0], [b + 0.975, 0]]), [beats, -depth]];
const swell = (beats, lo, hi, curve = 1.6) => Array.from({ length: 33 }, (_, i) => [beats * i / 32, lo + (hi - lo) * (1 - Math.pow(1 - i / 32, curve))]);
const sweep = (beats, a, b, pow = 1) => Array.from({ length: 33 }, (_, i) => [beats * i / 32, a * Math.pow(b / a, Math.pow(i / 32, pow))]);
/** Chord notes in each bar on a rhythm. */
const stabs = (k, pat, len, lo, n, vel = 1) => bars(4, b => hitsOf(pat).flatMap(({ i, v }) => k.voice(b, lo, n).map(p => ({ p, s: b * 4 + i * S, l: len, v: v * vel }))));
const held = (k, lo, n, v = 0.8, l = 3.96) => bars(4, b => k.voice(b, lo, n).map(p => ({ p, s: b * 4, l, v })));
const shift = (notes, d) => notes.map(x => ({ ...x, s: x.s + d }));
const up = (notes, semis, vel = 1) => notes.map(x => ({ ...x, p: x.p + semis, v: x.v * vel }));

/** Six detuned saws from three pairs, spread left and right. Every note starts a few ms off the others so they never line up. */
const saws = (notes, synth, spread = 1) => [
  { det: 4, pan: 0, vol: 0, d: 0 }, { det: 12, pan: -0.6 * spread, vol: -1.5, d: 0.007 }, { det: 21, pan: 0.6 * spread, vol: -1.5, d: 0.013 },
].map((o, n) => ({ notes: notes.map(x => ({ ...x, s: x.s + o.d + ((x.p * 7 + n * 5) % 11) * 0.0011 })), vol: o.vol, pan: o.pan, synth: { osc1: { wave: 'saw', octave: 0, detune: -o.det }, osc2: { wave: 'saw', octave: 0, detune: o.det }, mix: 0.5, voices: 16, ...synth } }));
/** On/off volume for a held chord: the trance gate. Off is -34 dB, with edges of a few ms. */
const chop = (n, pat, open = 0.72) => bars(n, b => [...pat].flatMap((c, i) => { const t = b * 4 + i * S, v = c === 'X' ? 0 : -2.5; return c === '.' ? [] : [[Math.max(0, t - 0.012), -34], [t + 0.004, v], [t + S * open, v - 1.5], [t + S * open + 0.05, -34]]; }));

const HP = hz => ['filter', { type: 'highpass', cutoff: hz, q: 0.4 }]; // leaves the low end to the bass and kick
/** Chorus that comes round exactly `turns` times in four bars, so the loop point is smooth. */
const CHORUS = (spb, turns, depth, mix) => ['chorus', { rate: turns / (16 * spb), depth, mix }];
const HALL = (mix = 0.25, tone = 7000) => ['reverb', { space: 'hall', mix, tone, predelay: 0.02 }];
const ROOM = (mix = 0.15) => ['reverb', { space: 'room', mix, predelay: 0.004 }];
const ECHO = (mix = 0.24, feedback = 0.38, sync = '1/8 dotted') => ['delay', { sync, feedback, pingpong: true, tone: 4800, mix }];

/* ---------- drums ---------- */
const drums = [
  { id: 'kick', name: 'Kick', bars: 1, lufs: -17, build: () => [{ hits: [0, 1, 2, 3].map(s => ({ f: 'kick', s })) }] },
  { id: 'clap', name: 'Clap', bars: 1, lufs: -23, build: () => [
    { hits: [1, 3].flatMap(s => [{ f: 'clap', s }, { f: 'snare', s, db: -9 }]), fx: [ROOM(0.22)] }] },
  { id: 'offhat', name: 'Off-beat Hat', bars: 1, lufs: -27, build: () => [
    { hits: [0.5, 1.5, 2.5, 3.5].map(s => ({ f: 'openhat', s, l: 0.44 })), pan: 0.08 },
    { hits: [0, 1, 2, 3].map(s => ({ f: 'hat', s, db: -10 })), pan: -0.1 }] },
  { id: 'hats', name: '16th Hats', bars: 1, lufs: -29, build: () => [
    { hits: hitsOf('XoxoXoxoXoxoXoxo').map(({ i, v }) => ({ f: 'hat', s: i * S + (i % 2 ? 0.02 : 0), db: 20 * Math.log10(v) - (i % 4 === 0 ? 5 : 0), rate: i % 4 === 2 ? 1.04 : 1 })), pan: -0.15 },
    { hits: hitsOf('.x.X.x.X.x.X.x.X').map(({ i, v }) => ({ f: 'shaker', s: i * S + 0.015, db: 20 * Math.log10(v) - 4 })), pan: 0.3 }] },
  { id: 'break', name: 'Breakbeat', bars: 2, lufs: -19, build: () => {
    const k = [0, 2, 10, 11, 16, 18, 26], sn = [4, 12, 20, 28], ghost = [7, 9, 15, 23, 25, 31], hat = [0, 2, 4, 6, 8, 10, 12, 14];
    const parts = [
      { hits: k.map((i, n) => ({ f: 'kick', s: i * S, l: 0.6, db: n % 2 ? -3 : 0 })) },
      { hits: [...sn.map(i => ({ f: 'snare', s: i * S, db: -1 })), ...ghost.map(i => ({ f: 'snare', s: i * S + 0.02, db: -14, rate: 1.06 }))], fx: [ROOM(0.14)] },
      { hits: [...hat, ...hat.map(i => i + 16)].map(i => ({ f: i % 16 === 14 ? 'openhat' : 'hat', s: i * S, l: 0.4, db: i % 4 ? -13 : -9 })), pan: 0.12 },
      { hits: [{ f: 'crash', s: 0, db: -20 }] },
    ]; const glue = ['compressor', { threshold: -20, ratio: 4, attack: 0.012, release: 0.09, makeup: 5 }];
    return [{ parts, fx: [glue] }];
  } },
  { id: 'perc', name: 'Percussion', bars: 2, lufs: -25, build: () => [{ fx: [ROOM(0.16)], parts: [
    { hits: [0, 3, 6, 10, 12, 16, 19, 22].map(i => ({ f: 'clave', s: i * S, db: -7 })), pan: -0.45 },
    { hits: [2, 5, 7, 11, 14, 18, 21, 23, 27, 30].map((i, n) => ({ f: 'cowbell', s: i * S, db: n % 3 === 1 ? -9 : -13, rate: n % 3 === 1 ? 1 : 0.84 })), pan: 0.4 },
    { hits: [[8, 'tom-mid'], [11, 'tom-high'], [13, 'tom-low'], [24, 'tom-high'], [26, 'tom-high'], [28, 'tom-mid'], [30, 'tom-low'], [31, 'tom-low']].map(([i, f], n) => ({ f, s: i * S, db: n > 2 ? -8 : -11 })), pan: 0.05 },
    { hits: [1, 9, 17, 25].map(i => ({ f: 'rim', s: i * S, db: -8 })), pan: -0.2 }] }] },
];

/* ---------- bass ---------- */
const subLayer = (notes, vol = -4, gain = 0.8) => ({ notes, vol, synth: { osc1: { wave: 'sine', octave: 0, detune: 0 }, osc2: { wave: 'triangle', octave: 0, detune: 0 }, mix: 0.18, filter: { type: 'lowpass', cutoff: 420, q: 0, env: 0, keytrack: 0 }, ampEnv: { a: 0.004, d: 0.2, s: 0.9, r: 0.05 }, gain } });
const bass = [
  { id: 'offbeat', name: 'Off-beat Bass', bars: 4, lufs: -20, build: k => {
    const n = bars(4, b => [0.5, 1.5, 2.5, 3.5].map((s, i) => ({ p: k.bass(b) + (b === 3 && i === 3 ? 7 : 0), s: b * 4 + s, l: 0.42, v: i % 2 ? 0.95 : 0.85 })));
    return [
      { notes: n, fx: [['distortion', { mode: 'soft', drive: 0.1, tone: 7500, output: -6 }]], synth: { osc1: { wave: 'saw', octave: 0, detune: -5 }, osc2: { wave: 'square', octave: 1, detune: 5 }, mix: 0.45, filter: { type: 'lowpass', cutoff: 760, q: 4, env: 3, keytrack: 0.4 }, filtEnv: { a: 0.002, d: 0.2, s: 0.3, r: 0.05 }, ampEnv: { a: 0.003, d: 0.2, s: 0.72, r: 0.045 }, gain: 0.5 } },
      subLayer(n)];
  } },
  { id: 'rolling', name: 'Rolling Bass', bars: 4, lufs: -20, build: k => {
    const n = bars(4, b => bars(4, q => [1, 2, 3].map(i => ({ p: k.bass(b), s: b * 4 + q + i * S, l: 0.2, v: [0, 0.82, 0.62, 0.92][i] }))));
    return [
      { notes: n, fx: [['distortion', { mode: 'soft', drive: 0.1, tone: 7000, output: -6 }]], synth: { osc1: { wave: 'saw', octave: 0, detune: 0 }, osc2: { wave: 'saw', octave: 1, detune: 7 }, mix: 0.4, filter: { type: 'lowpass', cutoff: 620, q: 6, env: 3, keytrack: 0.4 }, filtEnv: { a: 0.001, d: 0.11, s: 0.16, r: 0.04 }, ampEnv: { a: 0.002, d: 0.14, s: 0.55, r: 0.03 }, gain: 0.55 } },
      subLayer(n, -5)];
  } },
  { id: 'acid', name: 'Acid Line', bars: 4, lufs: -21, build: k => {
    // chord steps per 16th (null = rest); * marks a slide into the next note
    const line = [[0], null, [0], [7, 1], [0], null, [2], [0], [4, 1], [7], null, [0], [6, 1], [4], [2], null];
    const n = bars(4, b => line.flatMap((c, i) => {
      if (!c) return [];
      const open = 0.5 - 0.5 * Math.cos(2 * Math.PI * (b * 16 + i) / 64); // slowly opens and closes over the four bars
      let p = k.chordDeg(b, c[0]) - 12; while (p > k.tonic + 7) p -= 12;
      return [{ p, s: b * 4 + i * S, l: c[1] ? 0.29 : 0.17, v: Math.min(1, 0.34 + 0.46 * open + ([3, 6, 12].includes(i) ? 0.2 : 0)) }];
    }));
    return [{ notes: n, fx: [['distortion', { mode: 'soft', drive: 0.14, tone: 6500, output: -7 }], HP(120), ['delay', { sync: '1/8 dotted', feedback: 0.25, mix: 0.1, tone: 3500, pingpong: true }]],
      synth: { osc1: { wave: 'saw', octave: 0, detune: 0 }, osc2: { wave: 'square', octave: -1, detune: 0 }, mix: 0.18, mode: 'legato', glide: 0.05, filter: { type: 'lowpass', cutoff: 300, q: 15, env: 4.1, keytrack: 0.3 }, filtEnv: { a: 0.002, d: 0.17, s: 0.06, r: 0.06 }, ampEnv: { a: 0.002, d: 0.18, s: 0.75, r: 0.03 }, gain: 0.5 } }];
  } },
  { id: 'sub', name: 'Deep Sub', bars: 4, lufs: -23, build: k => {
    const n = bars(4, b => [{ p: k.bass(b), s: b * 4, l: 2.46, v: 0.9 }, { p: k.bass(b), s: b * 4 + 2.5, l: 1.46, v: 0.9 }]);
    return [{ notes: n, auto: { volume: pump(16, 14, 0.5) }, fx: [['distortion', { mode: 'soft', drive: 0.12, tone: 2600, output: -5 }]], synth: { osc1: { wave: 'sine', octave: 0, detune: 0 }, osc2: { wave: 'triangle', octave: 0, detune: 0 }, mix: 0.45, filter: { type: 'lowpass', cutoff: 900, q: 0, env: 0.6, keytrack: 0.3 }, ampEnv: { a: 0.012, d: 0.3, s: 0.92, r: 0.06 }, gain: 0.75 } }];
  } },
  { id: 'reese', name: 'Reese Bass', bars: 4, lufs: -20, build: k => {
    const n = bars(4, b => { const r = k.bass(b); return [{ p: r, s: b * 4, l: 1.45, v: 0.9 }, { p: r, s: b * 4 + 1.5, l: 0.95, v: 0.8 }, { p: r + 7, s: b * 4 + 2.5, l: 0.45, v: 0.8 }, { p: r, s: b * 4 + 3, l: 0.95, v: 0.9 }]; });
    const pair = (det, pan, d) => ({ notes: shift(up(n, 12), d), pan, auto: { volume: pump(16, 7, 0.4).map(([b, v]) => [b, v - 2]) }, fx: [HP(130), ['distortion', { mode: 'soft', drive: 0.15, tone: 6500, output: -8 }]],
      synth: { osc1: { wave: 'saw', octave: 0, detune: -det }, osc2: { wave: 'saw', octave: 0, detune: det }, mix: 0.5, filter: { type: 'lowpass', cutoff: 900, q: 5, env: 1.3, keytrack: 0.3 }, filtEnv: { a: 0.09, d: 0.5, s: 0.35, r: 0.1 }, lfo: { target: 'filter', rate: 1.4, depth: 0.28, wave: 'sine' }, ampEnv: { a: 0.006, d: 0.3, s: 0.9, r: 0.05 }, gain: 0.45 } });
    return [pair(17, -0.35, 0), pair(23, 0.35, 0.009), { ...subLayer(n, -3), auto: { volume: pump(16, 10, 0.4).map(([b, v]) => [b, v - 3]) } }];
  } },
  { id: 'bounce', name: 'Octave Bounce', bars: 4, lufs: -20, build: k => {
    const n = bars(4, b => bars(4, q => [{ p: k.bass(b), s: b * 4 + q, l: 0.36, v: 0.72 }, { p: k.bass(b) + 12, s: b * 4 + q + 0.5, l: 0.36, v: 0.95 }]));
    return [
      { notes: n, auto: { volume: pump(16, 7, 0.36) }, fx: [['distortion', { mode: 'soft', drive: 0.09, tone: 7500, output: -5 }]], synth: { osc1: { wave: 'square', octave: 0, detune: 0 }, osc2: { wave: 'saw', octave: 0, detune: 9 }, mix: 0.5, filter: { type: 'lowpass', cutoff: 760, q: 3, env: 3, keytrack: 0.5 }, filtEnv: { a: 0.001, d: 0.13, s: 0.1, r: 0.05 }, ampEnv: { a: 0.002, d: 0.24, s: 0.35, r: 0.05 }, gain: 0.5 } },
      { ...subLayer(n.filter((_, i) => i % 2 === 0), -7), auto: { volume: pump(16, 9, 0.3).map(([b, v]) => [b, v - 7]) } }];
  } },
];

/* ---------- chords ---------- */
const chords = [
  { id: 'supersaw', name: 'Supersaw', bars: 4, lufs: -22, build: k => {
    const n = held(k, -2, 4, 0.8);
    const env = { filter: { type: 'lowpass', cutoff: 7500, q: 0.5, env: 0.5, keytrack: 0.3 }, ampEnv: { a: 0.012, d: 0.4, s: 0.9, r: 0.12 }, gain: 0.26 };
    const top = { notes: shift(up(n, 12, 0.7), 0.004), vol: -9, synth: { osc1: { wave: 'saw', octave: 0, detune: -9 }, osc2: { wave: 'saw', octave: 0, detune: 9 }, mix: 0.5, voices: 16, ...env } };
    return [{ parts: [...saws(n, env), top], auto: { volume: pump(16, 13) }, fx: [HP(200), ['eq', { g4: 1.5, f4: 3500, g5: 2.5 }], HALL(0.24)] }];
  } },
  { id: 'gate', name: 'Trance Gate', bars: 4, lufs: -22, build: k => {
    const env = { filter: { type: 'lowpass', cutoff: 4200, q: 1.5, env: 0.4, keytrack: 0.3 }, ampEnv: { a: 0.004, d: 0.3, s: 0.95, r: 0.03 }, gain: 0.28 };
    // chopped first, then echoed, so the gaps are filled by the echoes and not by the chord
    return [{ parts: saws(held(k, 3, 4, 0.8, 3.99), env).map(p => ({ ...p, auto: { volume: chop(4, 'X.xx.xX.x.xx.xX.').map(([b, v]) => [b, v + p.vol]) } })), fx: [HP(260), ECHO(0.17, 0.3), HALL(0.2)] }];
  } },
  { id: 'piano', name: 'Rave Piano', bars: 4, lufs: -22, build: (k, spb) => {
    const n = stabs(k, 'X..x..X..x..X.x.', 0.5, 3, 4);
    const low = bars(4, b => hitsOf('X..x..X..x..X.x.').map(({ i, v }) => ({ p: k.bass(b) + 12, s: b * 4 + i * S, l: 0.45, v: v * 0.8 })));
    const fm = (o = {}) => ({ carrier: { ratio: 1, wave: 'sine', detune: o.det || 0 }, mod: { ratio: o.mr || 1, wave: 'sine', fixed: 0 }, index: o.index || 2.5, velIndex: 0.55, indexEnv: { a: 0.001, d: o.id || 0.32, s: 0.14, r: 0.1 }, ampEnv: { a: 0.0015, d: o.d || 0.95, s: 0, r: 0.12 }, tone: o.tone || 9000, voices: 16, gain: o.gain || 0.3 });
    const fx = [HP(200), CHORUS(spb, 5, 0.18, 0.3), ROOM(0.2)];
    return [{ fx, parts: [{ notes: n, fm: fm({ det: -5 }), pan: -0.3 }, { notes: shift(n, 0.004), fm: fm({ det: 6, index: 2.1 }), pan: 0.3 },
      { notes: up(n, 12, 0.75), fm: fm({ index: 1.3, d: 0.45, gain: 0.16 }) }, { notes: low, vol: 1, fm: fm({ index: 1.7, gain: 0.22, tone: 3500 }) },
      { notes: n, vol: -13, fm: fm({ mr: 7, index: 1.1, id: 0.05, d: 0.09, gain: 0.2 }) }] }]; // the last one is the hammer
  } },
  { id: 'pad', name: 'Warm Pad', bars: 4, lufs: -26, build: (k, spb) => [{
    parts: saws(held(k, -2, 4, 0.75, 4.05), { filter: { type: 'lowpass', cutoff: 950, q: 0.5, env: 0.9, keytrack: 0.4 }, filtEnv: { a: 0.9, d: 1.4, s: 0.6, r: 0.8 }, ampEnv: { a: 0.28, d: 0.8, s: 0.9, r: 0.7 }, gain: 0.28 }),
    auto: { volume: pump(16, 5, 0.55) }, fx: [HP(180), CHORUS(spb, 3, 0.6, 0.45), HALL(0.38, 5500)] }] },
  { id: 'stab', name: 'Rave Stab', bars: 4, lufs: -23, build: k => {
    const n = stabs(k, '..X..x....X..x..', 0.2, 3, 4);
    const syn = (w, o, d, g) => ({ osc1: { wave: 'saw', octave: 0, detune: -d }, osc2: { wave: w, octave: o, detune: d, pw: 0.3 }, mix: 0.45, voices: 16, filter: { type: 'lowpass', cutoff: 900, q: 5, env: 3, keytrack: 0.4 }, filtEnv: { a: 0.001, d: 0.15, s: 0.05, r: 0.08 }, ampEnv: { a: 0.003, d: 0.2, s: 0.35, r: 0.1 }, gain: g });
    const fx = [['distortion', { mode: 'soft', drive: 0.07, tone: 7500, output: -5 }], HP(240), ECHO(0.27, 0.42), HALL(0.18)];
    return [{ fx, parts: [{ notes: n, synth: syn('pulse', 0, 8, 0.28), pan: -0.22 }, { notes: shift(n, 0.006), synth: syn('saw', 1, 14, 0.24), pan: 0.22 }] }];
  } },
  { id: 'pluck', name: 'Pluck Chords', bars: 4, lufs: -25, build: k => {
    const n = bars(4, b => hitsOf('x..x.o.x..x.o.x.').flatMap(({ i, v }, h) => k.voice(b, 3, 3).map((p, j) => ({ p: p + (h % 3 === 2 && j === 0 ? 12 : 0), s: b * 4 + i * S, l: 0.16, v: v * (0.75 + 0.25 * Math.sin((b * 16 + i) / 64 * 2 * Math.PI)) }))));
    const syn = d => ({ osc1: { wave: 'saw', octave: 0, detune: -d }, osc2: { wave: 'triangle', octave: 0, detune: d }, mix: 0.5, voices: 16, filter: { type: 'lowpass', cutoff: 520, q: 3, env: 2.9, keytrack: 0.5 }, filtEnv: { a: 0.002, d: 0.13, s: 0, r: 0.08 }, ampEnv: { a: 0.003, d: 0.26, s: 0, r: 0.12 }, gain: 0.4 });
    const fx = [HP(200), ECHO(0.32, 0.5), HALL(0.22)];
    return [{ fx, parts: [{ notes: n, synth: syn(5), pan: -0.25 }, { notes: shift(n, 0.005), synth: syn(11), pan: 0.25 }] }];
  } },
];

/* ---------- leads ---------- */
// The hook, as scale steps (7 = the tonic an octave up): Am F C G, one line a bar. [16th, length, step]
const HOOK = [
  [[0, 3, 11], [3, 3, 10], [6, 2, 9], [8, 4, 7], [12, 4, 9]],
  [[0, 3, 9], [3, 3, 7], [6, 2, 9], [8, 4, 12], [12, 4, 11]],
  [[0, 3, 11], [3, 3, 10], [6, 2, 9], [8, 4, 6], [12, 4, 9]],
  [[0, 3, 10], [3, 3, 8], [6, 2, 10], [8, 5, 13], [13, 3, 11]],
];
const leads = [
  { id: 'arp', name: 'Arp', bars: 4, lufs: -26, build: k => {
    const n = bars(4, b => { const v = k.voice(b, 10, 5); return [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1].map((j, i) => ({ p: v[j], s: b * 4 + i * S, l: 0.17, v: i % 4 === 0 ? 0.95 : i % 2 ? 0.6 : 0.75 })); });
    return [{ notes: n, fx: [HP(300), ECHO(0.28, 0.42), HALL(0.16)], synth: { osc1: { wave: 'saw', octave: 0, detune: -6 }, osc2: { wave: 'square', octave: 0, detune: 6 }, mix: 0.4, voices: 12, filter: { type: 'lowpass', cutoff: 1300, q: 4, env: 2.3, keytrack: 0.5 }, filtEnv: { a: 0.001, d: 0.12, s: 0.08, r: 0.06 }, ampEnv: { a: 0.001, d: 0.2, s: 0.2, r: 0.09 }, gain: 0.45 } }];
  } },
  { id: 'hook', name: 'Hook', bars: 4, lufs: -21, build: k => {
    const n = bars(4, b => HOOK[b].map(([s, l, d]) => ({ p: k.deg(d), s: b * 4 + s * S, l: l * S * 0.94, v: s === 0 || s === 8 ? 0.95 : 0.8 })));
    const env = { filter: { type: 'lowpass', cutoff: 5600, q: 1.5, env: 0.9, keytrack: 0.4 }, filtEnv: { a: 0.002, d: 0.25, s: 0.4, r: 0.1 }, ampEnv: { a: 0.004, d: 0.3, s: 0.8, r: 0.1 }, gain: 0.36 };
    const low = { notes: up(n, -12, 0.8), vol: -7, synth: { osc1: { wave: 'saw', octave: 0, detune: -5 }, osc2: { wave: 'square', octave: 0, detune: 5 }, mix: 0.4, voices: 8, ...env } };
    return [{ parts: [...saws(n, env, 0.8), low], auto: { volume: pump(16, 4, 0.4) }, fx: [HP(260), ECHO(0.2, 0.32), HALL(0.22)] }];
  } },
  { id: 'riff', name: 'Pluck Riff', bars: 4, lufs: -25, build: k => {
    const n = bars(4, b => { const v = k.voice(b, 12, 4); return [[0, 3], [3, 2], [6, 1], [8, 3], [11, 2], [14, 0]].map(([i, j], h) => ({ p: v[j], s: b * 4 + i * S, l: 0.3, v: h % 3 === 0 ? 0.95 : 0.75 })); });
    const syn = (w, o) => ({ osc1: { wave: w, octave: 0, detune: -4 }, osc2: { wave: 'sine', octave: o, detune: 4 }, mix: 0.35, voices: 10, filter: { type: 'lowpass', cutoff: 1500, q: 2, env: 2.4, keytrack: 0.5 }, filtEnv: { a: 0.001, d: 0.14, s: 0, r: 0.1 }, ampEnv: { a: 0.001, d: 0.34, s: 0, r: 0.16 }, gain: 0.5 });
    return [{ notes: n, synth: syn('square', 1), fx: [HP(320), ECHO(0.33, 0.48), HALL(0.24)] }];
  } },
  { id: 'bells', name: 'Bells', bars: 4, lufs: -27, build: k => {
    const n = bars(4, b => { const v = k.voice(b, 15, 4); return [[0, 2], [3, 3], [6, 1], [10, 2], [14, 0]].map(([i, j], h) => ({ p: v[j], s: b * 4 + i * S, l: 0.6, v: h ? 0.6 : 0.85 })); });
    return [{ notes: n, fx: [HP(400), ECHO(0.25, 0.4, '1/4'), HALL(0.4)], fm: { carrier: { ratio: 1, wave: 'sine', detune: 0 }, mod: { ratio: 3.5, wave: 'sine', fixed: 0 }, index: 1.7, velIndex: 0.5, indexEnv: { a: 0.001, d: 0.5, s: 0.08, r: 0.4 }, ampEnv: { a: 0.001, d: 1.3, s: 0, r: 0.7 }, tone: 11000, voices: 14, gain: 0.42 } }];
  } },
  { id: 'chip', name: 'Chip Riff', bars: 4, lufs: -26, build: k => {
    const n = bars(4, b => { const v = k.voice(b, 8, 6); return [[0, 0], [2, 2], [3, 3], [4, 2], [6, 4], [8, 3], [10, 2], [11, 1], [12, 2], [14, 1]].map(([i, j]) => ({ p: v[j], s: b * 4 + i * S, l: 0.2, v: i % 4 === 0 ? 0.95 : 0.75 })); });
    const chip = (pw, det) => ({ osc1: { wave: 'pulse', octave: 0, detune: det, pw }, osc2: { wave: 'pulse', octave: 0, detune: det, pw }, mix: 0, mode: 'mono', filter: { type: 'lowpass', cutoff: 9500, q: 0, env: 0, keytrack: 0 }, ampEnv: { a: 0.001, d: 0.12, s: 0.5, r: 0.03 }, crush: { bits: 6, rate: 1 }, gain: 0.35 });
    return [{ notes: n, synth: chip(0.25, 0), pan: -0.12, fx: [HP(260), ['eq', { g5: -3 }]] }, { notes: n.map(x => ({ ...x, s: x.s + 0.375, v: x.v * 0.45 })), synth: chip(0.5, 6), pan: 0.4, fx: [HP(260), ['eq', { g5: -4 }]] }];
  } },
  { id: 'pulse', name: 'Pulse Lead', bars: 4, lufs: -25, build: k => {
    const top = [11, 12, 11, 10]; // E F E D over Am F C G
    const n = bars(4, b => hitsOf('XoxoXoXoXoxoXoXo').map(({ i, v }) => ({ p: k.deg(top[b]) + (i === 14 ? 12 : 0), s: b * 4 + i * S, l: 0.15, v })));
    const env = { filter: { type: 'lowpass', cutoff: 1700, q: 5, env: 2, keytrack: 0.4 }, filtEnv: { a: 0.001, d: 0.1, s: 0.15, r: 0.05 }, ampEnv: { a: 0.001, d: 0.12, s: 0.45, r: 0.05 }, gain: 0.36 };
    return [{ parts: saws(n, env, 0.7), fx: [HP(320), ECHO(0.24, 0.4), HALL(0.18)] }];
  } },
];

/* ---------- effects ---------- */
const noise = (o = {}) => ({ osc1: { wave: 'noise', octave: 0, detune: 0 }, osc2: { wave: 'noise', octave: 0, detune: 0 }, mix: 0.5, filter: { type: 'lowpass', cutoff: 19000, q: 0, env: 0, keytrack: 0 }, ampEnv: { a: 0.01, d: 0.1, s: 1, r: 0.05 }, gain: 0.5, ...o });
/** One long note whose pitch slides: many tiny joined-up steps. */
const slide = (from, to, beats, pow = 1) => Array.from({ length: beats * 8 }, (_, i) => ({ p: from + (to - from) * Math.pow(i / (beats * 8), pow), s: i / 8, l: 0.15, v: 0.8 }));
const fx = [
  { id: 'riser', name: 'Riser', bars: 4, ends: true, tonal: true, lufs: -23, build: k => [
    { notes: [{ p: 60, s: 0, l: 15.98, v: 0.9 }], synth: noise(), pan: 0, auto: { volume: swell(16, -26, 0, 1.2), '0.cutoff': sweep(16, 350, 9500, 1.2) }, fx: [['filter', { type: 'bandpass', cutoff: 350, q: 1.6 }], HALL(0.2)] },
    { notes: slide(k.tonic - 12, k.tonic + 24, 16, 1.25), auto: { volume: swell(16, -24, -6, 1.2) }, fx: [HP(250), ['tremolo', { mode: 'tremolo', sync: '1/16', depth: 0.55 }], HALL(0.28)], synth: { osc1: { wave: 'saw', octave: 0, detune: -11 }, osc2: { wave: 'saw', octave: 0, detune: 11 }, mix: 0.5, mode: 'legato', glide: 0.05, filter: { type: 'lowpass', cutoff: 3200, q: 1, env: 0, keytrack: 0.6 }, ampEnv: { a: 0.02, d: 0.1, s: 1, r: 0.04 }, gain: 0.35 } }] },
  { id: 'build', name: 'Snare Build', bars: 4, ends: true, lufs: -21, build: () => {
    const at = [...bars(4, i => [i]), ...bars(8, i => [4 + i * 0.5]), ...bars(16, i => [8 + i * 0.25]), ...bars(8, i => [12 + i * 0.25]), ...bars(12, i => [14 + i * 0.125])];
    return [
      { hits: at.map(s => ({ f: 'snare', s, l: 0.5, db: -17 + 17 * Math.pow(s / 15.5, 1.15), rate: 0.94 + 0.42 * (s / 15.5) })), fx: [HALL(0.16)] },
      { hits: at.filter(s => s < 12).map(s => ({ f: 'kick', s, l: 0.24, db: -15 + 9 * s / 12 })), fx: [HP(110)] }];
  } },
  { id: 'impact', name: 'Impact', bars: 2, lufs: -20, build: () => [{ fx: [['reverb', { space: 'cathedral', mix: 0.42, tone: 3500, predelay: 0 }]], parts: [
    { hits: [{ f: 'kick', s: 0, rate: 0.62, db: 2 }], fx: [['distortion', { mode: 'soft', drive: 0.08, tone: 2500, output: -4 }]] },
    { hits: [{ f: 'crash', s: 0, rate: 0.72, db: -9 }, { f: 'clap', s: 0, rate: 0.6, db: -9 }] }] }] },
  { id: 'crash', name: 'Crash', bars: 2, lufs: -27, build: () => [{ fx: [HALL(0.3)], parts: [{ hits: [{ f: 'crash', s: 0 }], pan: -0.2 }, { hits: [{ f: 'crash', s: 0.01, rate: 0.93, db: -4 }], pan: 0.6 }] }] },
  { id: 'down', name: 'Down Sweep', bars: 2, tonal: true, lufs: -25, build: k => [
    { notes: [{ p: 60, s: 0, l: 7.9, v: 0.9 }], synth: noise({ ampEnv: { a: 0.004, d: 0.1, s: 1, r: 0.05 } }), auto: { volume: [[0, 0], [2, -5], [5, -14], [8, -34]], '0.cutoff': sweep(8, 9000, 220, 0.7) }, fx: [['filter', { type: 'lowpass', cutoff: 9000, q: 3 }], HALL(0.3)] },
    { notes: slide(k.tonic + 24, k.tonic - 12, 8, 0.6), auto: { volume: [[0, -7], [3, -12], [8, -36]] }, fx: [ECHO(0.25, 0.4), HALL(0.3)], synth: { osc1: { wave: 'triangle', octave: 0, detune: -8 }, osc2: { wave: 'saw', octave: 0, detune: 8 }, mix: 0.35, mode: 'legato', glide: 0.05, filter: { type: 'lowpass', cutoff: 2600, q: 1, env: 0, keytrack: 0.5 }, ampEnv: { a: 0.004, d: 0.1, s: 1, r: 0.04 }, gain: 0.4 } }] },
  { id: 'reverse', name: 'Reverse Crash', bars: 1, ends: true, lufs: -25, build: (k, spb) => [
    { hits: [{ f: 'crash', s: 0, l: 3.99, rev: true, from: Math.max(0, 2.6 - 4 * spb) }], fx: [HP(500), ROOM(0.12)] }] },
];

/* ---------- vocals ---------- */
// Each word is cut from the recording and put on the beat. [file, from (s), to (s), beat, seconds of lead-in before the vowel]
const say = words => words.map(([f, a, b, s, lead = 0, db = 0]) => ({ f, from: a, secs: b - a, s, lead, db }));
const VOX = (echo = 0.26, fb = 0.42) => [HP(120), ['compressor', { threshold: -20, ratio: 3, attack: 0.004, release: 0.12, makeup: 4 }], ['eq', { g1: -5, f1: 160, g4: 2, f4: 3200, g5: 2 }], ECHO(echo, fb, '1/8 dotted'), HALL(0.14)];
const vocals = [
  { id: 'check', name: 'Check This Out!', bars: 2, build: () => [{ hits: say([['v-check', 0.03, 0.315, 0, 0], ['v-check', 0.335, 0.565, 0.75], ['v-check', 0.565, 0.98, 1.5]]), fx: VOX() }] },
  { id: 'chcheck', name: 'Ch-Ch-Check It', bars: 2, build: () => [{ hits: say([['v-check', 0.03, 0.2, 0], ['v-check', 0.03, 0.2, 0.5], ['v-check', 0.03, 0.2, 1], ['v-check', 0.03, 0.315, 1.5], ['v-check', 0.335, 0.565, 2.25], ['v-check', 0.565, 0.98, 3]]), fx: VOX(0.2, 0.36) }] },
  { id: 'go', name: '1, 2, 3, Let’s Go!', bars: 2, build: () => [{ hits: say([['v-123', 0, 0.24, 0], ['v-123', 0.245, 0.43, 1, 0.05], ['v-123', 0.435, 0.7, 2, 0.065], ['v-123', 0.7, 0.965, 3], ['v-123', 1.02, 1.46, 4, 0.012, 2]]), fx: VOX(0.18, 0.34) }] },
  { id: 'insane', name: 'That’s Insane', bars: 2, build: () => [{ hits: say([['v-insane', 0, 0.42, 0], ['v-insane', 0.43, 1.62, 2.5, 0.6]]), fx: VOX() }] },
  { id: 'life', name: 'Life Goes On', bars: 2, build: () => [{ hits: say([['v-life', 0, 0.42, 0], ['v-life', 0.425, 0.83, 1, 0.02], ['v-life', 0.832, 1.4, 2, 0.013]]), fx: VOX(0.32, 0.5) }] },
  { id: 'wordup', name: 'Word Up', bars: 2, build: () => [{ hits: say([['v-wordup', 0, 0.325, 0], ['v-wordup', 0.325, 0.9, 0.75, 0.015]]), fx: VOX(0.3, 0.48) }] },
].map(v => ({ lufs: -20, ...v }));

/* ---------- the pack ---------- */
const cat = (id, list, extra) => list.map(b => ({ pack: 'dance', cat: id, ...extra, ...b }));

export const DANCE = {
  id: 'dance', version: 1, name: 'Dance', bpm: 140, key: { root: 'A', scale: 'minor' },
  files: ['kick', 'clap', 'snare', 'hat', 'openhat', 'shaker', 'crash', 'cowbell', 'clave', 'rim', 'tom-low', 'tom-mid', 'tom-high', 'v-check', 'v-123', 'v-insane', 'v-life', 'v-wordup'],
  blocks: [
    ...cat('drums', drums, { loop: true }), ...cat('bass', bass, { loop: true, tonal: true }), ...cat('chords', chords, { loop: true, tonal: true }),
    ...cat('leads', leads, { loop: true, tonal: true }), ...cat('fx', fx), ...cat('vocals', vocals),
  ].map(b => ({ ...b, version: 1, ref: `dance/${b.id}` })),

  // A ready-made tune to hear and pull apart: [lane, first bar, bars, block]. 40 bars, a bit over a minute.
  example: {
    name: 'Blocks demo', lanes: 8,
    clips: [
      // 1-8: pads and plucks, the beat arrives
      [3, 1, 8, 'pad'], [4, 1, 8, 'pluck'], [0, 5, 4, 'kick'], [2, 5, 3, 'offhat'], [7, 7, 2, 'check'], [6, 8, 1, 'reverse'],
      // 9-16: first groove
      [0, 9, 8, 'kick'], [1, 9, 8, 'clap'], [2, 9, 8, 'offhat'], [3, 9, 8, 'offbeat'], [4, 9, 8, 'gate'], [5, 13, 4, 'arp'], [6, 9, 2, 'crash'], [6, 13, 4, 'riser'],
      // 17-24: break and build
      [3, 17, 8, 'pad'], [4, 17, 8, 'piano'], [5, 19, 6, 'bells'], [6, 17, 2, 'impact'], [6, 21, 4, 'riser'], [0, 21, 4, 'build'], [7, 24, 2, 'go'],
      // 25-40: the drop
      [0, 25, 16, 'kick'], [1, 25, 16, 'clap'], [2, 25, 8, 'offhat'], [2, 33, 8, 'hats'], [3, 25, 16, 'rolling'], [4, 25, 16, 'supersaw'], [5, 25, 16, 'hook'], [6, 25, 2, 'crash'], [6, 27, 6, 'arp'], [6, 33, 8, 'gate'],
      [7, 32, 2, 'wordup'], [7, 39, 2, 'life'],
    ],
  },
};
