// Blocks: plays block recipes through Audio Lab's own instruments and effects and keeps them matched to the song.
// A block is rendered to audio at the song's tempo and key (offline, one or two at a time, off the main thread). Previews
// stay in memory; a block is only saved to the Library once a song uses it (origin 'block').
// A placed block is an ordinary audio clip with `block: 'dance/kick'` on it. Its sound, and which part of it plays,
// are worked out from the clip's place and the song's tempo and key, so changing either remakes them (syncBlocks).

import { app } from '../state.js';
import { engine, decode } from './audio.js';
import { renderProject } from './render.js';
import { newFx } from './effects.js';
import { samples, saveChannels } from '../storage/samples.js';
import { newProject, newTrack, projects } from '../storage/projects.js';
import { measureLoudness } from '../util/loudness.js';
import { computePeaks } from './analysis.js';
import { uid, dbToGain, debounce, clamp } from '../util/format.js';
import { makeKit, passBeats, renderId, derive, differs, keyName } from '../util/blocks-core.js';
import { DANCE } from '../../blocks/dance/pack.js';

export const PACKS = [DANCE];
const DEFS = new Map(PACKS.flatMap(p => p.blocks.map(b => [b.ref, b])));
export const blockDef = ref => DEFS.get(ref);
export const packOf = def => PACKS.find(p => p.id === def.pack);
export const BLOCK_LICENCE = { source: 'Audio Lab Dance blocks', author: 'Kralnu Games', licence: 'Kralnu original (generated)', url: '', notes: 'Made by Audio Lab from its own synths and CC0 drum hits and vocals (blocks/dance/licences.json). Use freely, no credit needed.' };

const SR = 44100;
const RUN_UP = 4;          // beats played (and thrown away) before a block, so echoes and effects are already going
const PEAK_CAP = dbToGain(-2);
const READY_MAX = 120e6;   // bytes of audio made ahead of time: a whole pack from about 75 BPM up

/* ---------- pack files ---------- */
const fileId = (pack, f) => `pack:${pack.id}/${f}`;
const loading = new Map();
/** Decode a pack's drum hits and vocals once (they stay at 44.1 kHz, like the renders). */
export function loadPack(pack) {
  if (!loading.has(pack.id)) {
    const ctx = new OfflineAudioContext(1, 1, SR);
    const p = Promise.all(pack.files.map(async f => {
      const r = await fetch(new URL(`../../blocks/${pack.id}/${f}.wav`, import.meta.url));
      if (!r.ok) throw new Error(`Block sound missing: ${f}`);
      engine.cacheBuffer(fileId(pack, f), await ctx.decodeAudioData(await r.arrayBuffer()));
    }));
    p.catch(() => loading.delete(pack.id));
    loading.set(pack.id, p);
  }
  return loading.get(pack.id);
}

/* ---------- rendering ---------- */

/** Repeat events so a loop has already been round once: the last RUN_UP beats come first, then the whole pass. */
const wrap = (list, pass, loop) => (loop ? list.flatMap(e => (e.s >= pass - RUN_UP ? [{ ...e, s: e.s - (pass - RUN_UP) }, { ...e, s: e.s + RUN_UP }] : [{ ...e, s: e.s + RUN_UP }])) : list.map(e => ({ ...e, s: e.s + RUN_UP })));
const wrapLane = (pts, pass, loop) => {
  const main = pts.map(([b, v]) => ({ beat: b + RUN_UP, value: v }));
  const before = loop ? pts.filter(([b]) => b >= pass - RUN_UP).map(([b, v]) => ({ beat: b - (pass - RUN_UP), value: v })) : [];
  return [...before, ...main];
};

/** A block recipe as a small Audio Lab project, ready for the normal offline renderer. */
export function blockProject(def, song) {
  const spb = 60 / song.bpm, pass = passBeats(def), kit = makeKit(song.key), pack = packOf(def);
  const p = newProject('block');
  Object.assign(p, { tracks: [], bpm: song.bpm, key: song.key });
  p.master.limiter.on = false;
  const total = pass + RUN_UP;
  // A major key plays the same four chords starting two bars later, so everything that follows them turns with it.
  const turn = def.tonal && def.loop && pass === 16 ? kit.rotate * 4 : 0;
  const spin = s => (turn ? (s + pass - turn) % pass : s);
  const strip = (t, part) => { // level, effects and moves: the same for a part's track and a group's bus
    t.volumeDb = part.vol || 0; t.pan = part.pan || 0;
    t.fx = (part.fx || []).map(([type, params]) => newFx(type, params));
    t.automation = Object.entries(part.auto || {}).map(([k, pts]) => {
      const [i, param] = k.split('.');
      const turned = turn ? pts.map(([b, v]) => [spin(b), v]).sort((a, b) => a[0] - b[0]) : pts;
      return { id: uid(), target: k === 'volume' ? k : `fx:${t.fx[+i].id}:${param}`, on: true, points: wrapLane(turned, pass, def.loop) };
    });
    return t;
  };
  const parts = def.build(kit, spb).flatMap(g => {
    if (!g.parts) return [g];
    const bus = strip({ id: uid(), name: 'Group', mute: false, solo: false }, g);
    p.buses.push(bus);
    return g.parts.map(x => ({ ...x, bus: bus.id }));
  });
  for (const part of parts) {
    const t = strip(newTrack(p, part.hits ? 'audio' : 'instrument', 'Part', part.hits ? undefined : { kind: part.fm ? 'fm' : 'synth', preset: '', params: part.fm || part.synth, macros: {} }), part);
    if (part.bus) t.output = part.bus;
    if (part.hits) {
      t.clips = wrap(part.hits.map(h => {
        let s = h.s - (h.lead || 0) / spb, from = h.from || 0; // `lead`: start early so the vowel lands on the beat
        if (s < 0) { from -= s * spb; s = 0; }
        return { ...h, s, from };
      }), pass, def.loop).map(h => {
        const id = fileId(pack, h.f), rate = h.rate || 1, dur = engine.resolved.get(id).duration;
        const whole = (dur - h.from) / rate / spb, want = h.secs ? h.secs / rate / spb : h.l || Infinity, length = Math.min(whole, want);
        const cut = length < whole - 1e-6;
        return { id: uid(), sampleId: id, start: h.s, length, offset: h.from, phase: 0, gainDb: h.db || 0, rate, loop: false, reverse: !!h.rev, fadeIn: h.from && !h.rev ? 0.004 / spb : 0, fadeOut: cut ? Math.min(length / 2, 0.012 / spb) : 0 };
      });
    } else {
      const notes = wrap(part.notes.map(n => ({ ...n, s: spin(n.s) })), pass, def.loop).map(n => ({ id: uid(), pitch: n.p, start: n.s, length: n.l, velocity: n.v }));
      t.clips = [{ id: uid(), kind: 'notes', start: 0, length: total, contentLength: total, offset: 0, loop: false, notes }];
    }
    p.tracks.push(t);
  }
  return p;
}

const breathe = () => new Promise(r => setTimeout(r)); // lets the screen have a turn between the heavier steps

/** Render a block: { channels, sampleRate }, balanced so blocks sit together at their default levels. */
export async function renderBlock(def, song) {
  await loadPack(packOf(def));
  const spb = 60 / song.bpm, pass = passBeats(def);
  const out = await renderProject(blockProject(def, song), { fromBeat: 0, toBeat: pass + RUN_UP, sampleRate: SR, loop: false, tailSec: 0, feedSec: 0.5 });
  await breathe();
  for (const c of out.channels) { // take out anything below ~12 Hz (some FM sounds sit off centre)
    const r = 1 - 2 * Math.PI * 12 / SR;
    for (let i = 0, x1 = 0, y = 0; i < c.length; i++) { const x = c[i]; y = x - x1 + r * y; x1 = x; c[i] = y; }
  }
  const a = Math.round(RUN_UP * spb * SR), n = Math.round(pass * spb * SR);
  let ch = out.channels.map(c => { const o = new Float32Array(n); o.set(c.subarray(a, a + n)); return o; });
  if (!def.loop) { const f = Math.round(0.03 * SR); for (const c of ch) for (let i = 0; i < f; i++) c[n - 1 - i] *= i / f; }
  let same = true; for (let i = 0; i < n && same; i += 7) if (Math.abs(ch[0][i] - ch[1][i]) > 2e-4) same = false;
  if (same) ch = [ch[0]];
  await breathe();
  let peak = 0; for (const c of ch) for (let i = 0; i < n; i++) { const x = Math.abs(c[i]); if (x > peak) peak = x; }
  const loud = measureLoudness(ch.length > 1 ? ch : [ch[0], ch[0]], SR).integrated;
  await breathe();
  const g = peak > 1e-6 && Number.isFinite(loud) ? Math.min(dbToGain(def.lufs - loud), PEAK_CAP / peak) : 1;
  // Detuned layers line up now and then and spike: round those off, so a stack of blocks doesn't lean on the limiter.
  const cap = def.tonal && def.loop ? dbToGain(def.lufs + 13) : 1, knee = cap * 0.6, over = cap - knee;
  for (const c of ch) for (let i = 0; i < n; i++) { const x = c[i] * g, m = Math.abs(x); c[i] = m > knee ? Math.sign(x) * (knee + over * Math.tanh((m - knee) / over)) : x; }
  return { channels: ch, sampleRate: SR };
}

/* ---------- ready blocks (memory), one to three renders at a time ---------- */
const AT_ONCE = clamp(Math.floor((navigator.hardwareConcurrency || 2) / 3), 1, 3);
const ready = new Map();   // render id → { buffer, peaks }
const queue = [];          // { id, def, song, now, resolve, reject }
const waiting = new Map(); // render id → Promise
const watchers = new Set();
let busy = 0;

/** Called with (render id, def) whenever a block becomes ready. */
export function onBlockReady(fn) { watchers.add(fn); return () => watchers.delete(fn); }
export const readyBlock = (def, song) => ready.get(renderId(def, song));

/** A block's audio at this song's tempo and key. `now`: jump the queue (someone just tapped it). */
export function getBlock(def, song, now = false) {
  const id = renderId(def, song);
  if (ready.has(id)) return Promise.resolve(ready.get(id));
  if (waiting.has(id)) {
    const i = now ? queue.findIndex(q => q.id === id) : -1;
    if (i >= 0) { queue[i].now = true; queue.unshift(queue.splice(i, 1)[0]); }
    return waiting.get(id);
  }
  const p = new Promise((resolve, reject) => queue[now ? 'unshift' : 'push']({ id, def, song: { bpm: song.bpm, key: { ...song.key } }, now, resolve, reject }));
  waiting.set(id, p);
  p.catch(() => {}).finally(() => waiting.delete(id));
  pump();
  return p;
}
/** A block's audio: from the Library if a song already uses it, otherwise made now. */
async function produce({ id, def, song }) {
  const saved = samples.get(id);
  if (saved) {
    let buffer = engine.resolved.get(id);
    if (!buffer) { buffer = await decode(new OfflineAudioContext(1, 1, SR), await saved.blob.arrayBuffer()); engine.cacheBuffer(id, buffer); }
    return { id, buffer, peaks: saved.peaks };
  }
  const r = await renderBlock(def, song);
  await breathe();
  const buffer = new AudioBuffer({ length: r.channels[0].length, numberOfChannels: r.channels.length, sampleRate: r.sampleRate });
  r.channels.forEach((c, i) => buffer.copyToChannel(c, i));
  return { id, buffer, peaks: computePeaks(buffer) };
}
async function pump() {
  if (busy >= AT_ONCE || !queue.length) return;
  busy++;
  const q = queue.shift();
  try {
    const got = await produce(q);
    ready.set(q.id, got);
    q.resolve(got);
    watchers.forEach(f => { try { f(q.id, q.def); } catch (e) { console.warn(e); } });
  } catch (e) { q.reject(e); }
  busy--;
  pump();
}
/** Make a pack's blocks ready at this tempo and key, `cat` (the open tab) first, and drop ones made for another. */
export function warmPack(pack, song, cat) {
  const order = [...pack.blocks].sort((a, b) => (b.cat === cat) - (a.cat === cat)), rank = new Map();
  let bytes = 0;
  for (const b of order) {
    bytes += passBeats(b) * 60 / song.bpm * SR * 2 * 4;
    if (bytes > READY_MAX) break; // very slow songs: the rest are made when you tap them
    rank.set(renderId(b, song), rank.size);
  }
  for (const id of [...ready.keys()]) if (!rank.has(id)) ready.delete(id);
  for (let i = queue.length - 1; i >= 0; i--) if (!queue[i].now && !rank.has(queue[i].id)) queue.splice(i, 1)[0].reject(new Error('no longer needed'));
  for (const b of order.slice(0, rank.size)) getBlock(b, song).catch(() => {});
  queue.sort((a, b) => (b.now ? 1 : 0) - (a.now ? 1 : 0) || (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}

const lookOf = song => `${+(+song.bpm).toFixed(2)}|${keyName(song.key)}`;
const made = new Map();    // sample id → tempo and key it was saved for, this session
/** Save a block's audio so songs can play it (once per tempo and key). Returns the sample id. */
const saving = new Map();
export async function saveBlock(def, song, now = true) {
  const id = renderId(def, song);
  if (samples.has(id)) return id;
  if (!saving.has(id)) saving.set(id, (async () => {
    const r = await getBlock(def, song, now);
    const ch = Array.from({ length: r.buffer.numberOfChannels }, (_, c) => r.buffer.getChannelData(c));
    await saveChannels(ch, SR, { id, name: def.name, tags: ['block', def.cat], bpm: def.loop ? song.bpm : null, licence: { ...BLOCK_LICENCE }, origin: 'block' });
    engine.cacheBuffer(id, r.buffer); // no need to decode what we just made
    made.set(id, lookOf(song));
  })().finally(() => saving.delete(id)));
  await saving.get(id);
  return id;
}

/* ---------- keeping a song's blocks matched ---------- */
const state = { making: 0, listeners: new Set() };
export const makingBlocks = () => state.making;
export function onMaking(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }
const setMaking = n => { state.making = n; state.listeners.forEach(f => f(n)); };

/** Every block clip in a song, in the order they play, with what it should be: [{ clip, def, want }]. */
const blockClips = p => p.tracks.flatMap(t => t.clips.filter(c => c.block && DEFS.has(c.block)).map(clip => ({ clip, def: DEFS.get(clip.block), want: derive(clip, DEFS.get(clip.block), p) }))).sort((a, b) => a.clip.start - b.clip.start);

const failed = new Map(); // sample id → tries, so a block that can't be made isn't tried for ever

/**
 * Put right anything that no longer matches the song (moved in Arrange, new tempo, new key, undo).
 * What can be fixed at once is; sounds that need making are made and swapped in when ready. Returns true if it changed.
 */
export function syncBlocks(p = app.project) {
  if (!p) return false;
  let changed = false, missing = false;
  for (const { clip, want } of blockClips(p)) {
    if (!differs(clip, want) && samples.has(clip.sampleId)) continue;
    if (samples.has(want.sampleId)) { Object.assign(clip, want); changed = true; }
    else if ((failed.get(want.sampleId) || 0) < 2) missing = true;
  }
  if (missing) remake();
  return changed;
}
let remaking = false;
const remake = debounce(async () => {
  if (remaking) return; // the run in progress looks again when it finishes
  remaking = true;
  const p = app.project, song = { bpm: p.bpm, key: { ...p.key } };
  const todo = new Map(blockClips(p).filter(x => !samples.has(x.want.sampleId)).map(x => [x.want.sampleId, x.def]));
  let left = todo.size;
  setMaking(left);
  const work = [...todo], changed = () => app.project !== p || p.bpm !== song.bpm || p.key.root !== song.key.root || p.key.scale !== song.key.scale;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (work.length && !changed()) {
      const [id, def] = work.shift();
      try { await saveBlock(def, song); } catch (e) { failed.set(id, (failed.get(id) || 0) + 1); console.warn('Block', def.ref, e); }
      if (changed()) return;
      setMaking(--left);
      syncBlocks(p);
      app.emit('project', { kind: 'blocks', label: 'Blocks', derived: true }); // draws it, and it joins in if the song is playing
    }
  }));
  remaking = false;
  setMaking(0);
  syncBlocks(app.project); // anything that changed while that was going on
  tidyBlocks();
}, 250);

/**
 * After a change of tempo or key: let go of the old sounds, so trying out lots of them doesn't fill the phone up.
 * Decoded audio goes at once; saved sounds stay for the last three tempo/key settings (so undo is instant) and
 * whenever a song uses them. Undoing further back than that simply makes them again.
 */
const looks = [];
async function tidyBlocks() {
  const p = app.project, now = lookOf(p), i = looks.indexOf(now);
  if (i >= 0) looks.splice(i, 1);
  looks.unshift(now); looks.length = Math.min(looks.length, 3);
  const inSong = () => new Set(app.project.tracks.flatMap(t => t.clips.map(c => c.sampleId)));
  let used = inSong();
  for (const [id, look] of made) if (look !== now && !used.has(id)) engine.forgetBuffer(id);
  const old = [...made].filter(([id, look]) => !looks.includes(look) && !used.has(id)).map(([id]) => id);
  if (!old.length) return;
  try {
    const elsewhere = new Set((await projects.all()).flatMap(q => (q.tracks || []).flatMap(t => (t.clips || []).map(c => c.sampleId))));
    used = inSong();
    for (const id of old) if (!used.has(id) && !elsewhere.has(id)) { made.delete(id); await samples.remove(id); }
  } catch (e) { console.warn(e); } // only tidying: cleanupBlocks has another go at the next start
}

/** Keep the open song's blocks matched from now on. Call before the views are made, so they draw the corrected clips. */
export function startBlockSync() {
  app.on('project', () => { syncBlocks(app.project); });
  // Exports, bounces and freezes wait until every block in the song has been made and matched.
  engine.beforeRender = async p => {
    const clips = blockClips(p);
    await Promise.all([...new Map(clips.filter(x => !samples.has(x.want.sampleId)).map(x => [x.want.sampleId, x.def])).values()].map(def => saveBlock(def, p)));
    if (clips.length) syncBlocks(p);
  };
}

/** Remove saved blocks no song uses any more (run at start-up, like old freeze renders). */
export async function cleanupBlocks(allProjects) {
  const used = new Set();
  for (const p of allProjects) for (const t of p.tracks || []) for (const c of t.clips || []) if (c.sampleId) used.add(c.sampleId);
  let n = 0;
  for (const s of samples.all()) if (s.origin === 'block' && !used.has(s.id)) { try { await samples.remove(s.id); n++; } catch (e) {} }
  return n;
}
