// Voice Lab unit tests (Node, no dependencies):  node voice-lab/tests/unit.test.mjs
// The voice engine on made-up speech whose pitch and resonances are known: pitch, size and speed move on their own,
// loudness and limiter, trimming, the same result every time; then WAV, zip, script reading, file names, presets,
// the manifest, project clean-up and the sw.js list.
import fs from 'node:fs';
import { prepare, renderVoice, MAX_TAKE_SEC } from '../js/dsp/chain.js';
import { measureVoice } from '../js/dsp/measure.js';
import * as FX from '../js/dsp/fx.js';
import * as P from '../js/params.js';
import { PRESETS, PRESET_BY_ID, TEST_PRESETS, tipFor, setFit, fitVoice, isOlder } from '../js/presets.js';
import * as M from '../js/model.js';
import * as A from '../js/actor.js';
import zlib from 'node:zlib';
import { encodeWAV, parseWAV } from '../../audio-lab/js/util/wav.js';
import { makeZip, readZip } from '../../audio-lab/js/util/zip.js';
import { vowel, hiss, silence, join, noise, babble } from './fixture.mjs';

let pass = 0, fail = 0;
async function test(name, fn) { try { const r = await fn(); pass++; console.log('  ✓ ' + name + (typeof r === 'string' ? `  (${r})` : '')); } catch (e) { fail++; console.log('  ✗ ' + name + '\n      ' + (e && e.stack || e)); } }
const eq = (a, b, m) => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${m || ''} expected ${B} got ${A}`); };
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const SR = 44100;

/* ---------- measuring (separate from the engine's own pitch tracker) ---------- */
/** Fundamental by autocorrelation over the middle of the sound. */
function pitchOf(x, sr = SR, lo = 45, hi = 420) {
  const W = Math.round(sr * 0.12), vals = [];
  for (let at = Math.round(x.length * 0.25); at + 2 * W < x.length * 0.8; at += Math.round(sr * 0.05)) {
    const T1 = Math.round(sr / lo), T0 = Math.round(sr / hi), r = new Float32Array(T1 + 2); let best = 0;
    for (let T = T0; T <= T1; T++) { let s = 0, a = 0, b = 0; for (let i = 0; i < W; i += 2) { const p = x[at + i], q = x[at + i + T]; s += p * q; a += p * p; b += q * q; } r[T] = s / Math.sqrt(a * b + 1e-12); if (r[T] > best) best = r[T]; }
    let T = T0; while (T < T1 && !(r[T] > best * 0.92 && r[T] >= r[T - 1] && r[T] >= r[T + 1])) T++;
    const d = (r[T - 1] - r[T + 1]) / (2 * (r[T - 1] - 2 * r[T] + r[T + 1]) || 1); vals.push(sr / (T + d));
  }
  vals.sort((a, b) => a - b); return vals[vals.length >> 1];
}
/** Level around a frequency (Goertzel over a band) and where the resonance peak lies between lo and hi. */
function levelAt(x, f, sr = SR) { const N = Math.min(x.length, 16384), o = (x.length - N) >> 1, w = 2 * Math.PI * f / sr; let a = 0, b = 0; for (let i = 0; i < N; i++) { const v = x[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); a += v * Math.cos(w * i); b += v * Math.sin(w * i); } return a * a + b * b; }
/** Centre of a resonance: energy-weighted mean of the harmonics near its peak. */
function resonance(x, f0, lo, hi) { let best = 0, at = 0; const h = []; for (let k = Math.ceil(lo / f0); k * f0 <= hi; k++) { const e = levelAt(x, k * f0); h.push([k * f0, e]); if (e > best) { best = e; at = k * f0; } } let s = 0, w = 0; for (const [f, e] of h) if (Math.abs(f - at) < f0 * 2.5) { s += f * e; w += e; } return s / w; }
const mid = x => x.subarray(Math.round(x.length * 0.2), Math.round(x.length * 0.8));
const peakDb = ch => { let p = 0; for (const c of ch) for (const v of c) p = Math.max(p, Math.abs(v)); return 20 * Math.log10(p); };
const rmsOf = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

const PLAIN = { cleanup: false, trimSilence: false }; // only the pitch / size / speed part
const steady = noise(vowel({ sec: 1.6, f0: 120 }), 0.0003), pv = await prepare([steady], SR, SR);
const go = (v, e, o) => renderVoice(pv, { ...PLAIN, ...v }, e, o);
const speech = babble(), ps = await prepare([speech], SR, SR);

/* ---------- the voice engine ---------- */
await test('pitch: ±12, +4, +7 and −5 semitones land on the note and keep the length within 2%', async () => {
  const f = pitchOf(steady), out = [];
  for (const st of [4, 12, -12, 7, -5]) { const r = await go({ pitch: st }), x = r.channels[0], want = f * 2 ** (st / 12), got = pitchOf(x), err = 1200 * Math.log2(got / want); ok(Math.abs(err) < 25, `${st} st: wanted ${want.toFixed(1)} Hz, got ${got.toFixed(1)}`); const len = x.length / steady.length; ok(Math.abs(len - 1) < 0.02, `${st} st length ×${len}`); out.push(`${st > 0 ? '+' : ''}${st}: ${err.toFixed(0)} cents, ×${len.toFixed(3)}`); }
  return out.join('; ');
});
await test('speed: 50, 75, 125 and 150% change the length and not the pitch', async () => {
  const f = pitchOf(steady), out = [];
  for (const sp of [50, 75, 125, 150]) { const x = (await go({ speed: sp })).channels[0], len = x.length / steady.length * sp / 100, err = 1200 * Math.log2(pitchOf(x) / f); ok(Math.abs(len - 1) < 0.02, `${sp}% length off ×${len}`); ok(Math.abs(err) < 20, `${sp}% pitch moved ${err} cents`); out.push(`${sp}%: ×${len.toFixed(3)}, ${err.toFixed(0)} cents`); }
  return out.join('; ');
});
await test('voice size: ±20% moves the resonances the right way and leaves the pitch alone', async () => {
  const f = pitchOf(steady), out = [], F2 = resonance(mid(steady), f, 900, 1600), F3 = resonance(mid(steady), f, 2000, 3300);
  for (const s of [20, -20]) {
    const x = (await go({ size: s })).channels[0], g = pitchOf(x), k = 1 + s / 100, a = resonance(mid(x), g, 900 * k, 1600 * k) / F2, b = resonance(mid(x), g, 2000 * k, 3300 * k) / F3;
    ok(Math.abs(1200 * Math.log2(g / f)) < 20, `pitch moved to ${g}`); for (const q of [a, b]) ok(Math.abs(q - k) < 0.07, `${s}%: resonances ×${a.toFixed(3)}, ×${b.toFixed(3)}`); out.push(`${s > 0 ? '+' : ''}${s}%: ×${a.toFixed(2)} ×${b.toFixed(2)}`);
  }
  return out.join('; ');
});
await test('pitch alone leaves the resonances where they were (no chipmunk)', async () => {
  const f = pitchOf(steady), x = (await go({ pitch: 5 })).channels[0], g = pitchOf(x), q = resonance(mid(x), g, 2000, 3300) / resonance(mid(steady), f, 2000, 3300); ok(Math.abs(q - 1) < 0.07, `moved ×${q}`); return `×${q.toFixed(3)} at +5 st`;
});
await test('all three at once: each lands on its own target', async () => {
  const f = pitchOf(steady), x = (await go({ pitch: 4, size: 18, speed: 80 })).channels[0]; ok(Math.abs(1200 * Math.log2(pitchOf(x) / f) - 400) < 25, 'pitch'); ok(Math.abs(x.length / steady.length * 0.8 - 1) < 0.02, 'length');
  const q = resonance(mid(x), pitchOf(x), 2200, 3900) / resonance(mid(steady), f, 2000, 3300); ok(Math.abs(q - 1.18) < 0.07, 'size ×' + q);
});
await test('hiss sounds (s, sh) survive a big change instead of vanishing', async () => {
  const x = noise(join(vowel({ sec: 0.5 }), hiss({ sec: 0.25, amp: 0.08 }), vowel({ sec: 0.5 }))), p = await prepare([x], SR, SR), y = (await renderVoice(p, { ...PLAIN, normalize: false, pitch: 4, size: 18 })).channels[0];
  const a = Math.round(0.54 * SR), b = Math.round(0.71 * SR), d = 20 * Math.log10(rmsOf(y.subarray(a, b)) / rmsOf(x.subarray(a, b))); ok(Math.abs(d) < 5, `hiss level changed ${d.toFixed(1)} dB`); return `${d.toFixed(1)} dB`;
});
await test('melody 0 gives one flat note', async () => {
  const x = noise(vowel({ sec: 1.6, f0: 120, glide: 0.5 })), p = await prepare([x], SR, SR), y = (await renderVoice(p, { ...PLAIN, melody: 0 })).channels[0], n = y.length, a = pitchOf(y.subarray(0, n >> 1)), b = pitchOf(y.subarray(n >> 1)); ok(Math.abs(1200 * Math.log2(b / a)) < 40, `${a} → ${b}`);
});
await test('very hot input never passes −1 dBFS, very quiet input comes up to the same loudness', async () => {
  const out = [];
  for (const [n, g] of [['hot', 4], ['quiet', 0.02]]) { const x = Float32Array.from(speech, v => Math.max(-1, Math.min(1, v * g))), r = await renderVoice(await prepare([x], SR, SR), {}); ok(peakDb(r.channels) <= -1, `${n} peak ${peakDb(r.channels)}`); ok(Math.abs(r.lufs - FX.TARGET_LUFS) < 1.2, `${n} loudness ${r.lufs}`); out.push(`${n}: ${r.lufs.toFixed(1)} LUFS, peak ${peakDb(r.channels).toFixed(2)} dB`); }
  const loud = await renderVoice(ps, { volume: 12, bass: 12, treble: 12, rough: 100 }); ok(peakDb(loud.channels) <= -1, 'everything up: ' + peakDb(loud.channels)); return out.join('; ');
});
await test('the limiter itself holds the ceiling on a square wave at +12 dB', () => { const x = Float32Array.from({ length: SR }, (_, i) => (i % 200 < 100 ? 4 : -4)); const o = FX.limit([x], SR); const c = Array.isArray(o) ? o : [x]; ok(peakDb(c) <= -1, peakDb(c)); });
await test('normalise off keeps the level you recorded (still limited)', async () => { const x = Float32Array.from(speech, v => v * 0.2), r = await renderVoice(await prepare([x], SR, SR), { ...PLAIN, normalize: false }); const d = 20 * Math.log10(rmsOf(r.channels[0]) / rmsOf(x)); ok(Math.abs(d) < 1.5, `level moved ${d.toFixed(1)} dB`); });
await test('trim silence: cuts the ends, keeps a quiet word start', async () => {
  const soft = hiss({ sec: 0.12, amp: 0.012 }), x = noise(join(silence(1), soft, vowel({ sec: 0.6 }), silence(1.2)), 0.0003), r = await renderVoice(await prepare([x], SR, SR), { trimSilence: true });
  ok(r.start > 0.7 && r.start <= 0.97, `starts at ${r.start} (the soft start is at 1.00)`); ok(r.end >= 1.72 && r.end < 2.05, `ends at ${r.end} (the word ends at 1.72)`); const off = await renderVoice(await prepare([x], SR, SR), { trimSilence: false }); ok(Math.abs(off.end - off.start - 2.92) < 0.01, 'switch off keeps all of it'); return `kept ${r.start.toFixed(2)}–${r.end.toFixed(2)} s of 1.00–1.72`;
});
await test('silence in, silence out: no crash, no boosted hiss', async () => { const r = await renderVoice(await prepare([noise(silence(1), 0.00005)], SR, SR), PRESET_BY_ID.demon.voice); ok(r.silent && peakDb(r.channels) < -40, `${r.silent} ${peakDb(r.channels)}`); const z = await renderVoice(await prepare([silence(0.5)], SR, SR), {}); ok(z.channels[0].every(Number.isFinite)); });
await test('trim handles and fades: only that part, silent at both ends', async () => { const r = await go({}, { start: 0.4, end: 1.0, fadeIn: 200, fadeOut: 300 }), x = r.channels[0]; ok(Math.abs(x.length / SR - 0.6) < 0.01, x.length / SR); ok(Math.abs(x[5]) < 0.01 && Math.abs(x[x.length - 5]) < 0.01); ok(rmsOf(x.subarray(0, 2000)) < rmsOf(x.subarray(12000, 14000)) * 0.4, 'fade in'); });
await test('preview = export: the same settings give the same samples, in any order', async () => {
  const v = PRESET_BY_ID.witch.voice, p2 = await prepare([speech], SR, SR), a = await renderVoice(p2, v), first = Float32Array.from(a.channels[0]); await renderVoice(ps, PRESET_BY_ID.demon.voice); await renderVoice(ps, { ...v, space: 0 }); const b = await renderVoice(ps, v);
  eq(first.length, b.channels[0].length); for (let i = 0; i < first.length; i++) if (first[i] !== b.channels[0][i]) throw new Error('differs at ' + i);
});
await test('48 kHz and stereo: same length in seconds, two sides, same loudness', async () => { const v = PRESET_BY_ID.demon.voice, a = await renderVoice(ps, v), b = await renderVoice(await prepare([speech], SR, 48000), v, {}, { stereo: true }); eq([b.sampleRate, b.channels.length], [48000, 2]); ok(Math.abs(a.channels[0].length / SR - b.channels[0].length / 48000) < 0.25); ok(Math.abs(a.lufs - b.lufs) < 1); ok(b.channels[0].some((q, i) => Math.abs(q - b.channels[1][i]) > 1e-3), 'the room is wide'); });
await test('every preset: right loudness, never over −1 dBFS, length follows its speed', async () => {
  let worst = -99; const base = (await renderVoice(ps, PRESET_BY_ID.natural.voice));
  for (const q of PRESETS) { const r = await renderVoice(ps, q.voice), pk = peakDb(r.channels); worst = Math.max(worst, pk); ok(pk <= -1, `${q.id} peak ${pk}`); ok(Math.abs(r.lufs - FX.TARGET_LUFS) < 1.6, `${q.id} ${r.lufs.toFixed(1)} LUFS`); ok(r.channels[0].every(Number.isFinite), q.id + ' has bad samples'); const dry = (r.end - r.start) / r.tempo; ok(r.channels[0].length / SR >= dry * 0.98 && Math.abs(r.start - base.start) < 1e-6, q.id + ' length'); }
  return `18 voices, highest peak ${worst.toFixed(2)} dB`;
});
await test('a cancelled render stops at the next checkpoint', async () => { let n = 0; try { await renderVoice(ps, PRESET_BY_ID.orc.voice, {}, { step: async () => { if (++n === 2) throw new Error('cancelled'); } }); ok(false, 'ran on'); } catch (e) { eq(e.message, 'cancelled'); } });
await test('a two-minute take renders without trouble', async () => { const one = babble(), x = new Float32Array(120 * SR); for (let i = 0; i < x.length; i++) x[i] = one[i % one.length]; const t = performance.now(), p = await prepare([x], SR, SR), t1 = performance.now(), r = await renderVoice(p, PRESET_BY_ID['female-lead'].voice), t2 = performance.now(); ok(Math.abs((r.end - r.start) / r.tempo - r.channels[0].length / SR) < 0.5); ok(peakDb(r.channels) <= -1); ok(MAX_TAKE_SEC >= 120); return `listen ${((t1 - t) / 1000).toFixed(1)} s, render ${((t2 - t1) / 1000).toFixed(1)} s`; });

/* ---------- files ---------- */
await test('WAV: header, rate, channels, length and samples survive a round trip', () => {
  for (const [sr, n] of [[44100, 1], [48000, 2]]) { const ch = Array.from({ length: n }, (_, c) => Float32Array.from({ length: 1234 }, (_, i) => Math.sin(i * 0.05 + c) * 0.8)), b = encodeWAV(ch, sr, 16), v = new DataView(b), tag = o => String.fromCharCode(...new Uint8Array(b, o, 4)); eq([tag(0), tag(8), tag(12), tag(36)], ['RIFF', 'WAVE', 'fmt ', 'data']); eq([v.getUint32(4, true), v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)], [b.byteLength - 8, 1, n, sr, 16, 1234 * 2 * n]); const w = parseWAV(b); eq([w.sampleRate, w.channels.length, w.channels[0].length], [sr, n, 1234]); ok(w.channels.every((c, k) => c.every((q, i) => Math.abs(q - ch[k][i]) < 1e-4))); }
});
await test('zip: opens, names in order, contents identical byte for byte', async () => { const a = new Uint8Array(5000).map((_, i) => i * 7), files = [{ name: 'game_guard_l001_t1.wav', data: a }, { name: 'manifest.csv', data: 'é,"x"\r\n' }], u = new Uint8Array(await (await makeZip(files)).arrayBuffer()), z = await readZip(u); const list = Array.isArray(z) ? z : [...z.entries ? z.entries() : Object.entries(z)].map(([name, data]) => ({ name, data })); eq(list.map(f => f.name), files.map(f => f.name)); const by = async f => { const d = f.data || f.bytes; return d instanceof Uint8Array ? d : new Uint8Array(await (d.arrayBuffer ? d.arrayBuffer() : d)); }; eq([...await by(list[0])], [...a]); eq(new TextDecoder('utf-8', { ignoreBOM: true }).decode(await by(list[1])), 'é,"x"\r\n'); });
await test('file names: always lower-case a-z 0-9 - _, never empty', () => {
  eq([M.slug('Crystal Circuit — Act 1'), M.slug('Żółć & Søn'), M.slug('../../some/file'), M.slug('💀'), M.slug("Guard's  Dog"), M.slug('a_b')], ['crystal-circuit-act-1', 'zo-c-son', 'some-file', 'untitled', 'guards-dog', 'a-b']);
  const p = M.newProject('Crystal Circuit!'); p.characters.push(M.newCharacter(p, 'Guard Captain')); const l = M.newLine(p, p.characters[0].id, 'Hi'); p.lines.push(l); l.takes.push(M.normalizeTake({ id: 'x', n: 3, duration: 1 })); eq(M.fileName(p, l, l.takes[0]), 'crystal-circuit_guard-captain_l001_t3.wav'); p.name = '💀'; p.characters[0].name = '???'; ok(/^[a-z0-9_-]+\.wav$/.test(M.fileName(p, l, l.takes[0])), M.fileName(p, l, l.takes[0]));
});

/* ---------- scripts ---------- */
const read = (t, o) => { const r = M.parseScript(t, { currentName: 'Narrator', characters: [{ id: '1', name: 'Narrator' }], ...o }); return [r.lines.map(l => [l.name, l.text]), r.created]; };
await test('script: tags make characters, plain lines go to the current one', () => eq(read('GUARD: Halt!\nMIRA: Please.\n\nThe gate creaks.\nguard: Go on, then.'), [[['Guard', 'Halt!'], ['Mira', 'Please.'], ['Narrator', 'The gate creaks.'], ['Guard', 'Go on, then.']], ['Guard', 'Mira']]));
await test('script: a tag alone covers the lines under it; directions become notes', () => { eq(read('OLD TOM:\nEvening.\nCold out.'), [[['Old Tom', 'Evening.'], ['Old Tom', 'Cold out.']], ['Old Tom']]); const r = M.parseScript('MIRA (whispering): Shh.', { currentName: 'X' }); eq([r.lines[0].notes, r.lines[0].text], ['whispering', 'Shh.']); });
await test('script: talk with a colon in it is not a character', () => { for (const s of ['Listen to me: run.', 'Meet me at 10:30 sharp', 'See https://kralnugames.com', 'I have one rule, and it is this: never look back.']) eq(read(s), [[['Narrator', s]], []], s); });
await test('script: bullets, numbers, bold tags, Windows line ends, ignored names', () => { eq(read('1. GUARD: One\r\n- **MIRA:** Two'), [[['Guard', 'One'], ['Mira', 'Two']], ['Guard', 'Mira']]); eq(read('NOTE: keep this', { ignore: new Set(['note']) }), [[['Narrator', 'NOTE: keep this']], []]); });
await test('script: adding it to a project numbers the lines and matches names whatever the case', () => { const p = M.newProject('G'); p.characters.push(M.newCharacter(p, 'Guard')); const r = M.addScript(p, M.parseScript('GUARD: a\nElf King: b\nc', { characters: p.characters, currentName: 'Guard' }), p.characters[0].id); eq([r.added, r.created.map(c => c.name), p.lines.map(l => [M.lineCode(l), M.characterOf(p, l).name])], [3, ['Elf King'], [['l001', 'Guard'], ['l002', 'Elf King'], ['l003', 'Guard']]]); });

/* ---------- voices ---------- */
await test('presets: the 18 asked for, with the pitch, size and speed they should have', () => {
  const want = { natural: [0, 0, 100], 'female-lead': [6, 30, 102], 'female-soft': [5, 31, 98], villainess: [2, 12, 94], 'elder-woman': [3, 8, 92], elf: [3, 15, 100], witch: [2, 10, 95], 'young-hero': [2, 10, 104], knight: [-1, -5, 100], 'tavern-keeper': [-2, -8, 98], 'deep-narrator': [-4, -12, 94], 'dwarf-smith': [-5, -18, 96], goblin: [6, 25, 108], orc: [-7, -25, 92], demon: [-8, -20, 90], ghost: [3, 10, 92], robot: [0, 0, 100], radio: [0, 0, 100] };
  eq(Object.fromEntries(PRESETS.map(p => [p.id, [p.voice.pitch, p.voice.size, p.voice.speed]])), want); for (const p of PRESETS) { eq(P.cleanVoice(p.voice), p.voice, p.id); ok(tipFor(p.id).length > 30); } ok(!PRESETS.some(p => /child|kid|boy|girl|toddler/i.test(p.name + p.about))); ok(TEST_PRESETS.every(i => PRESET_BY_ID[i]));
});
await test('a voice survives saving and loading; junk becomes safe values', () => { const v = P.cleanVoice({ ...PRESET_BY_ID.demon.voice, pitch: -7.3 }); eq(P.cleanVoice(JSON.parse(JSON.stringify(v))), v); const j = P.cleanVoice({ pitch: 99, size: 'x', speed: null, echo: NaN, shadowDir: 'left', cleanup: 'yes', evil: 1 }); eq([j.pitch, j.size, j.speed, j.echo, j.shadowDir, j.cleanup, 'evil' in j], [12, 0, 100, 0, 'down', true, false]); });
await test('"Modified" shows only when a slider really differs', () => { const v = PRESET_BY_ID.elf.voice; eq([M.presetState('elf', { ...v }).modified, M.presetState('elf', { ...v, pitch: 3.1 }).modified, M.presetState('gone', v).name], [false, true, 'Custom voice']); eq([P.formatParam('pitch', 4), P.formatParam('size', -18), P.formatParam('speed', 95)], ['+4.0 st', '−18%', '95%']); });

/* ---------- fit to my voice ---------- */
/** Speech-like sound from a throat of a known size (1 = the fixture's man) at a known pitch. */
const person = (f0, k) => noise(join(...[[650, 1150], [300, 2050], [480, 900], [550, 1700]].flatMap(([a, b]) => [vowel({ sec: 0.6, f0, glide: 0.1, formants: [[a * k, 70, 1], [b * k, 90, 0.6], [2600 * k, 130, 0.4], [3580 * k, 160, 0.3]] }), silence(0.08)])));
const measured = async (x, sr = SR) => measureVoice((await prepare([x], sr, SR)).a);
await test('measuring a voice: pitch within 1%, throat size in the right order and proportion', async () => {
  const out = []; let last = 0; for (const [f, k] of [[88, 0.93], [95, 1], [120, 1.05], [190, 1.12]]) { const m = await measured(person(f, k)); ok(m.ok, 'ok'); ok(Math.abs(m.hz / f - 1) < 0.01, `${f} Hz heard as ${m.hz}`); ok(Math.abs(m.throat / k - 1) < 0.05, `throat ${k} measured ${m.throat}`); ok(m.throat > last, 'order'); last = m.throat; out.push(`${m.hz} Hz ${m.throat}`); } return out.join('; ');
});
await test('measuring holds up on a quiet, noisy or muffled recording; silence and hiss are refused', async () => {
  const x = person(90, 1), a = await measured(x), b = await measured(noise(Float32Array.from(x, v => v * 0.05), 0.0006)), y = Float32Array.from(x); for (let i = 1, z = 0; i < y.length; i++) { z += (x[i] - z) * 0.35; y[i] = z; } const c = await measured(y);
  for (const m of [b, c]) { ok(m.ok && Math.abs(m.hz - a.hz) < 1 && Math.abs(m.throat - a.throat) < 0.05, JSON.stringify([a, m])); } ok(!(await measured(noise(silence(2)))).ok); ok(!(await measured(hiss({ sec: 2 }))).ok); ok(!(await measured(vowel({ sec: 0.8 }))).ok, 'too short'); return [a, b, c].map(m => m.throat).join(', ');
});
await test('fitted: the same destination from 85, 95, 110, 125 and 150 Hz; deeper voices get more', () => {
  for (const id of ['female-lead', 'female-soft', 'villainess', 'elder-woman', 'elf', 'witch']) { const p = PRESET_BY_ID[id]; let last = 99; for (const hz of [85, 95, 110, 125, 150]) { setFit({ hz, throat: 1 }); const v = p.voice, land = hz * 2 ** (v.pitch / 12); ok(Math.abs(land / p.fit.hz - 1) < 0.01 || v.pitch === 12, `${id} from ${hz} lands at ${land}`); ok(v.size >= 18 && v.size <= 40 && v.size <= last, `${id} size ${v.size}`); last = v.size; for (const k of Object.keys(v)) if (k !== 'pitch' && k !== 'size') eq(v[k], p.base[k], k); } } setFit(null);
});
await test('fitted: a woman\'s own voice is hardly moved; nonsense measurements are ignored', () => { setFit({ hz: 195, throat: 1.08 }); const v = PRESET_BY_ID['female-lead'].voice; ok(Math.abs(v.pitch) <= 1 && v.size <= 6, `${v.pitch}/${v.size}`); for (const m of [{ hz: 0, throat: 1 }, { hz: 90, throat: 9 }, { hz: NaN, throat: 1 }, 'x']) { setFit(m); eq(PRESET_BY_ID.elf.voice, PRESET_BY_ID.elf.base); } setFit(null); });
await test('fitted: the other 12 voices, Demon and Ghost included, never change', () => { const before = PRESETS.filter(p => !p.fit).map(p => JSON.stringify(p.voice)); eq(before.length, 12); setFit({ hz: 85, throat: 0.95 }); eq(PRESETS.filter(p => !p.fit).map(p => JSON.stringify(p.voice)), before); setFit(null); eq([PRESET_BY_ID.demon, PRESET_BY_ID.ghost].map(p => [p.voice.pitch, p.voice.size, p.voice.rough, p.voice.shadow, p.voice.chorus, p.voice.space, p.voice.air, p.voice.echo]), [[-8, -20, 20, 30, 16, 20, 0, 0], [3, 10, 0, 6, 24, 28, 26, 12]]); });
await test('characters made before are recognised as older, not as changed by hand', () => { const p = PRESET_BY_ID['female-lead'], v036 = { ...p.base, pitch: 4, size: 18 }; eq([M.presetState('female-lead', v036).older, M.presetState('female-lead', v036).modified], [true, false]); setFit({ hz: 92, throat: 1 }); const mineThen = { ...p.voice }; eq([isOlder(p, p.base), isOlder(p, p.voice), M.presetState('female-lead', p.voice).modified], [true, false, false]); setFit({ hz: 97, throat: 1.02 }, [{ hz: 92, throat: 1 }]); eq(M.presetState('female-lead', mineThen).older, true); eq(M.presetState('female-lead', { ...mineThen, air: 60 }).modified, true); setFit(null); });
await test('fitted and rendered: a 90 Hz voice comes out at the target pitch with the resonances moved up', async () => { const x = person(90, 1), p = await prepare([x], SR, SR), m = measureVoice(p.a), v = fitVoice(PRESET_BY_ID['female-lead'].base, PRESET_BY_ID['female-lead'].fit, m), one = noise(vowel({ sec: 1.6, f0: 90 }), 0.0003), r = (await renderVoice(await prepare([one], SR, SR), { ...v, ...PLAIN, speed: 100, air: 0 })).channels[0], hz = pitchOf(r), k = resonance(mid(r), hz, 2900, 3900) / resonance(mid(one), 90, 2000, 3100); ok(Math.abs(hz / 172 - 1) < 0.03, 'pitch ' + hz); ok(Math.abs(k - 1 - v.size / 100) < 0.09, `resonances ×${k}`); return `${m.hz} Hz → ${hz.toFixed(0)} Hz, resonances ×${k.toFixed(2)}`; });

/* ---------- voice actor: pack out, takes in ---------- */
const play = () => { const p = M.newProject('Crystal Circuit'); for (const [n, d] of [['Narrator', 'warm'], ['Old Tom', ''], ['Zoë', '']]) { const c = M.newCharacter(p, n); c.notes = d; p.characters.push(c); } const [n, t, z] = p.characters; for (const [c, x, d] of [[n, 'It was late.', 'darker on the\nlast two words'], [t, 'Evening <all> & sundry.', ''], [n, 'Nobody came.', ''], [z, 'Allô?', '']]) p.lines.push(M.newLine(p, c.id, x, d)); return p; };
const hit = (p, names, packs) => A.matchNames(p, names, packs).map(m => m.line && m.line.num);
await test('actor pack: names use the export slug and the line\'s own number; three digits from 100', () => {
  const p = play(); eq(p.lines.map(l => A.actorName(p, l)), ['narrator_01', 'old-tom_02', 'narrator_03', 'zoe_04']); for (const l of p.lines) { l.takes.push(M.normalizeTake({ id: 'x', n: 1 })); const f = M.fileName(p, l, l.takes[0]).split('_'); eq(f[1], A.actorName(p, l).split('_')[0]); eq(+f[2].slice(1), +A.actorName(p, l).split('_')[1]); }
  p.lines.reverse(); eq(A.actorName(p, p.lines[3]), 'narrator_01', 'moving lines changes nothing'); p.nextLine = 99; p.lines.push(M.newLine(p, p.characters[0].id, 'x')); eq(A.actorName(p, p.lines[4]), 'narrator_99'); p.lines.push(M.newLine(p, p.characters[0].id, 'x')); eq(A.actorName(p, p.lines[5]), 'narrator_100'); eq(A.actorName(p, p.lines[3]), 'narrator_001'); eq(hit(p, ['narrator_01.wav', 'narrator_100.wav']), [1, 100], 'an older, shorter name still fits');
});
await test('actor pack: script.txt alone is enough; script.json is its twin; script.html is safe', async () => {
  const p = play(), d = A.packData(p, new Date('2026-12-30T12:00:00Z')), t = A.packText(d), z = readZip(new Uint8Array(await (await A.buildPack(d)).arrayBuffer())); eq(z.map(f => f.name), ['script.txt', 'script.html', 'script.json']); ok(z.every(f => f.crcOk));
  for (const s of ['Crystal Circuit', '30 December 2026', 'quiet room', 'hand\'s width', 'one recording per line', 'exactly as shown', 'WAV', 'NARRATOR (2 lines)', 'About this character: warm', 'File name: narrator_01.wav\r\nIt was late.\r\n[How to say it: darker on the last two words]', 'File name: zoe_04.wav\r\nAllô?']) ok(t.includes(s), s); ok(t.indexOf('narrator_03.wav') < t.indexOf('old-tom_02.wav'), 'grouped by character'); eq((t.match(/How to say it/g) || []).length, 1);
  const j = JSON.parse(new TextDecoder().decode(z[2].bytes)); eq([j.actorPack, j.project], [1, { id: p.id, name: p.name }]); eq(j.lines.map(l => l.id).sort(), p.lines.map(l => l.id).sort()); eq(Object.keys(j.lines[0]), ['id', 'characterId', 'file', 'text', 'notes']); eq(j.characters.length, 3); const h = A.packHtml(d); ok(h.includes('Evening &lt;all&gt; &amp; sundry.') && !/<all>|https?:|<script/.test(h)); eq(A.packName(p), 'crystal-circuit_actor-pack.zip');
});
await test('actor takes: extension, case, folders, spaces and second-copy endings all find the line', () => {
  const p = play(); for (const n of ['narrator_01.wav', 'Narrator_01.WAV', 'narrator_01.m4a', 'NARRATOR_01.Flac', 'narrator_01', 'takes/day 1/narrator_01.ogg', 'narrator_01 (1).wav', 'narrator_01(2).mp3', 'narrator_01 (1) (2).wav', 'narrator_01 - Copy.wav', 'narrator_01 copy 2.wav', 'Copy of narrator_01.wav', 'narrator_01 2.wav', 'narrator_1.wav', 'Narrator 01.m4a', 'narrator-001.mp3', 'narrator_01.wav.m4a']) eq(hit(p, [n]), [1], n);
  eq(hit(p, ['Old Tom_02.wav', 'old_tom_2.aac', 'Zoe\u0308_04.wav']), [2, 2, 4]); for (const n of ['narrator_02.wav', 'guard_01.wav', 'narrator_010.wav', 'New Recording 7.m4a', 'narrator.wav', '01.wav', '_01.wav', '.wav', 'narrator_01b.wav', 'my narrator_01.wav']) eq(hit(p, [n]), [null], n);
  const c = A.matchNames(p, ['narrator_01 (2).wav', 'narrator_01.wav', 'narrator_01 (1).wav']); eq(c.map(m => m.copy), [2, 0, 1]);
});
await test('actor takes: a character called "Guard 2" is not line 2 of Guard', () => { const p = M.newProject('x'); p.characters.push(M.newCharacter(p, 'Guard'), M.newCharacter(p, 'Guard 2')); for (let i = 0; i < 4; i++) p.lines.push(M.newLine(p, p.characters[i % 2].id, 'x')); eq(p.lines.map(l => A.actorName(p, l)), ['guard_01', 'guard-2_02', 'guard_03', 'guard-2_04']); eq(hit(p, ['guard-2_02.wav', 'Guard 2_04.wav', 'guard_03 2.wav', 'guard_02.wav']), [2, 4, 3, null]); });
await test('actor takes: moved, added, deleted and renamed since the pack went out still land right', () => {
  let p = play(); const pack = A.readPack(JSON.parse(JSON.stringify(A.packData(p)))); ok(A.markSent(p)); ok(!A.markSent(p), 'only once'); const id = p.lines.map(l => l.id); p.lines.reverse(); p.lines.unshift(M.newLine(p, p.characters[0].id, 'New first line')); p.characters[0].name = 'Storyteller'; p.lines = p.lines.filter(l => l.num !== 2); p = M.normalizeProject(JSON.parse(JSON.stringify(p)));
  for (const packs of [[], [pack]]) { const m = A.matchNames(p, ['narrator_01.wav', 'old-tom_02.wav', 'narrator_03.wav', 'zoe_04.wav', 'storyteller_03.wav', 'storyteller_05.wav'], packs); eq(m.map(x => x.line && x.line.id), [id[0], null, id[2], id[3], id[2], p.lines[0].id]); }
});
await test('actor takes: only this project\'s pack is trusted; strange JSON is no pack', () => { const p = play(), q = A.packData(p); q.lines = [{ ...q.lines[0], file: 'odd_77.wav' }]; eq(hit(p, ['odd_77.wav'], [A.readPack(q)]), [1]); eq(hit(p, ['odd_77.wav'], [A.readPack({ ...q, project: { id: 'other', name: 'Other' } })]), [null]); eq(hit(p, ['odd_77.wav'], [A.readPack({ ...q, actorPack: 2 })]), [null]); for (const j of [null, 1, [], {}, { actorPack: '1', project: { id: 1 } }, { actorPack: 1 }]) eq(A.readPack(j), null); });
/** A zip as phones and computers make them: squeezed, sizes after the data, a folder, a comment at the end. */
const phoneZip = files => { const L = [], C = []; let at = 0; for (const [name, data] of files) { const n = Buffer.from(name), b = Buffer.from(data), dir = name.endsWith('/'), z = dir ? b : zlib.deflateRawSync(b), l = Buffer.alloc(30), d = Buffer.alloc(16), c = Buffer.alloc(46), crc = zlib.crc32 ? zlib.crc32(b) : 0; l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 6); l.writeUInt16LE(dir ? 0 : 8, 8); l.writeUInt16LE(n.length, 26); d.writeUInt32LE(0x08074b50, 0); d.writeUInt32LE(crc, 4); d.writeUInt32LE(z.length, 8); d.writeUInt32LE(b.length, 12); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 8); c.writeUInt16LE(dir ? 0 : 8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(b.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42); L.push(l, n, z, d); C.push(c, n); at += 30 + n.length + z.length + 16; } const cd = Buffer.concat(C), e = Buffer.alloc(22), k = Buffer.from('made on a phone'); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16); e.writeUInt16LE(k.length, 20); return Buffer.concat([...L, cd, e, k]); };
await test('zips from phones and computers open; damaged ones say so', async () => {
  const wav = Buffer.from(encodeWAV([vowel({ sec: 0.3 })], SR, 16)), z = phoneZip([['takes/', ''], ['takes/narrator_01.wav', wav], ['takes/old-tom_02.wav', wav]]), l = await A.openZip(new Blob([z])); eq(l.map(f => f.name), ['takes/narrator_01.wav', 'takes/old-tom_02.wav']); ok(Buffer.from(await l[1].read()).equals(wav));
  const own = await A.openZip(await makeZip([{ name: 'a.txt', data: 'hé' }])); eq(new TextDecoder().decode(await own[0].read()), 'hé'); eq((await A.openZip(await makeZip([]))).length, 0);
  const says = async f => { try { await f(); } catch (e) { return e.message; } return 'nothing'; }; const hurt = Buffer.from(z); hurt.fill(7, 100, 140); ok(/damaged/.test(await says(async () => (await A.openZip(new Blob([hurt])))[0].read()))); for (const b of [Buffer.from('hello'), Buffer.alloc(0), z.subarray(0, z.length - 60), z.subarray(500)]) ok(/not a ZIP|damaged/.test(await says(async () => { for (const f of await A.openZip(new Blob([b]))) await f.read(); })), 'cut short');
  const lock = Buffer.from(z), at = lock.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), 0); lock.writeUInt16LE(9, lock.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), at + 4) + 8); ok(/password/.test(await says(async () => (await A.openZip(new Blob([lock])))[0].read())));
});
await test('notes are direction: not in the manifest, the CSV or a file name; an actor take keeps its mark', () => { const p = play(), l = p.lines[0]; l.notes = 'zzsecret'; l.takes.push(M.normalizeTake({ id: 't', n: 1, source: 'actor', name: 'narrator_01.m4a' })); l.chosen = 't'; l.approved = true; const i = M.exportList(p, { kind: 'all' }), r = M.manifestRow(p, i[0], { duration: 1, lufs: -16, peakDb: -1 }); ok(!JSON.stringify(r).includes('zzsecret') && !('notes' in r)); ok(!M.manifestCsv([r]).includes('zzsecret')); ok(!i[0].file.includes('zz')); const t = M.normalizeProject(JSON.parse(JSON.stringify(p))).lines[0].takes[0]; eq([t.source, t.name], ['actor', 'narrator_01.m4a']); eq(M.normalizeTake({ id: 'a', source: 'odd' }).source, 'mic'); eq(M.normalizeProject({ lines: [{ id: 'a' }] }).lines[0].sent, []); });

/* ---------- projects and the manifest ---------- */
function sample() { const p = M.newProject('Crystal Circuit'); p.characters.push(M.newCharacter(p, 'Guard', 'knight'), M.newCharacter(p, 'Mira', 'female-lead')); const [g, m] = p.characters; const add = (c, t, n, ap) => { const l = M.newLine(p, c.id, t); for (let i = 1; i <= n; i++) { l.takes.push(M.normalizeTake({ id: `${l.num}-${i}`, n: i, duration: 2, size: 100 })); l.chosen = `${l.num}-${i}`; } l.approved = ap; p.lines.push(l); return l; }; add(g, 'Halt, "you"!', 2, true); add(m, 'Please, no.', 1, true); add(m, '=not a sum', 1, false); add(g, 'Unrecorded', 0, false); return p; }
await test('statuses and progress', () => { const p = sample(); eq(M.counts(p), { total: 4, todo: 1, recorded: 1, approved: 2 }); eq(M.counts(p, p.characters[1].id).total, 2); p.lines[3].approved = true; eq(M.statusOf(p.lines[3]), 'todo', 'nothing recorded is never approved'); });
await test('export lists: approved, one character, one line', () => { const p = sample(); eq(M.exportList(p, { kind: 'all' }).map(x => x.file), ['crystal-circuit_guard_l001_t2.wav', 'crystal-circuit_mira_l002_t1.wav']); eq(M.exportList(p, { kind: 'character', id: p.characters[1].id }).length, 2); eq(M.exportList(p, { kind: 'line', id: p.lines[3].id }).length, 0); });
await test('manifest: every field, full settings, CSV that spreadsheets read safely', () => {
  const p = sample(); p.lines[1].voice = P.cleanVoice({ ...p.characters[1].voice, pitch: 5 }); p.lines[1].presetId = 'female-lead';
  const rows = [...M.exportList(p, { kind: 'all' }), ...M.exportList(p, { kind: 'line', id: p.lines[2].id })].map(i => M.manifestRow(p, i, { duration: 1.23456, lufs: -16.04, peakDb: -1.02 }));
  eq([rows[0].filename, rows[0].project, rows[0].character, rows[0].text, rows[0].take, rows[0].durationSec, rows[0].preset], ['crystal-circuit_guard_l001_t2.wav', 'Crystal Circuit', 'Guard', 'Halt, "you"!', 2, 1.235, 'Knight']); eq(rows[1].preset, 'Female Lead (modified)'); eq(rows[1].settings, P.cleanVoice(p.lines[1].voice)); eq(Object.keys(rows[0].settings).length, Object.keys(P.DEFAULTS).length);
  const csv = M.manifestCsv(rows), lines = csv.replace('\ufeff', '').trim().split('\r\n'); eq(lines.length, 4); ok(lines[1].includes('"Halt, ""you""!"')); ok(lines[3].includes("'=not a sum"), 'no formulas'); const cols = lines[2].split(',').length, heads = lines[0].split(','); for (const k of ['filename', 'project', 'character', 'text', 'take', 'duration_sec', 'preset', ...P.PARAMS.map(q => q.key), 'cleanup', 'trimSilence', 'normalize', 'shadowDir']) ok(heads.includes(k), k); eq(lines[1].match(/("([^"]|"")*"|[^,]*)(,|$)/g).filter((s, i, a) => i < a.length - (a[a.length - 1] === '' ? 1 : 0)).length, heads.length); ok(cols > 30);
});
await test('damaged projects are repaired, not trusted', () => { const p = M.normalizeProject({ name: 'X', characters: [{ id: 'a', name: 'A', color: 'red', voice: { pitch: 500 } }], lines: [{ id: '1', num: 4, characterId: 'zzz', takes: [{ id: 't', duration: 2, edit: { start: 5, end: -1, fadeIn: 9999 } }], chosen: 'nope', approved: true }, { id: '2', num: 4, characterId: 'a', approved: true }, null], nextLine: 1 }); eq([p.characters[0].voice.pitch, /^#/.test(p.characters[0].color), p.lines.length, p.lines[0].characterId, p.lines[0].chosen, p.lines[0].takes[0].edit, p.lines[1].approved], [12, true, 2, 'a', 't', { start: 2, end: 2, fadeIn: 500, fadeOut: 0 }, false]); eq(new Set(p.lines.map(l => l.num)).size, 2, 'line numbers stay unique'); ok(p.nextLine > Math.max(...p.lines.map(l => l.num))); ok(M.normalizeProject(null).characters.length === 1); });
await test('take numbers are never reused while a later take exists', () => { const l = { takes: [{ n: 1 }, { n: 3 }] }; eq(M.nextTakeNumber(l), 4); eq(M.nextTakeNumber({ takes: [] }), 1); });

/* ---------- the lab ---------- */
await test('lab: sw.js caches every Voice Lab file, version matches everywhere, Reset knows its database', () => {
  const R = new URL('../../', import.meta.url), rd = f => fs.readFileSync(new URL(f, R), 'utf8'), sw = rd('sw.js'), lab = rd('shared/lab.js'), v = /VERSION = '([^']+)'/.exec(lab)[1], files = [];
  (function walk(d) { for (const e of fs.readdirSync(new URL(d, R), { withFileTypes: true })) { if (e.name === 'tests') continue; if (e.isDirectory()) walk(d + e.name + '/'); else files.push('./' + d + e.name); } })('voice-lab/');
  const list = [.../const VOICE_LAB = \[([\s\S]*?)\];/.exec(sw)[1].matchAll(/'([^']+)'/g)].map(m => m[1]); eq(list.slice().sort(), files.filter(f => f !== './voice-lab/index.html').sort()); ok(sw.includes('...VOICE_LAB') && /const TOOLS = \[[^\]]*'voice-lab'/.test(sw)); eq([/kdl-v([\d.]+)/.exec(sw)[1], JSON.parse(rd('version.json')).version], [v, v]); ok(/TOOL_DBS = \[[^\]]*'kralnu-voice-lab'/.test(lab)); ok(/id: 'voice-lab'/.test(lab));
});
await test('privacy: nothing in Voice Lab talks to the network', () => { const bad = []; (function walk(u) { for (const e of fs.readdirSync(u, { withFileTypes: true })) { const n = new URL(e.name + (e.isDirectory() ? '/' : ''), u); if (e.isDirectory()) walk(n); else if (/\.js$/.test(e.name) && /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|importScripts\(/.test(fs.readFileSync(n, 'utf8'))) bad.push(e.name); } })(new URL('../js/', import.meta.url)); eq(bad, []); });

console.log(`\nVoice Lab unit: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
