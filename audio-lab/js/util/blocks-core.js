// Blocks, the pure part (no Web Audio or DOM, so it is unit-tested): the notes a key gives a block recipe,
// how a placed block stays in step with the song, and moving blocks about on the lanes.
//
// Why blocks always fit: every melodic block follows the same four chords, one a bar, and a placed block always
// plays the bars it is sitting on (bar 3 of the song = bar 3 of the chords), wherever and however long it is.

import { rootIndex } from './music.js';

export const BAR = 4;                       // blocks are made in 4/4
export const CATS = [
  { id: 'drums', name: 'Drums', icon: '🥁', color: '#ff7a96' },
  { id: 'bass', name: 'Bass', icon: '🎸', color: '#ff9d5c' },
  { id: 'chords', name: 'Chords', icon: '🎹', color: '#b49cff' },
  { id: 'leads', name: 'Leads', icon: '🎶', color: '#62bbff' },
  { id: 'fx', name: 'FX', icon: '✨', color: '#3fdcab' },
  { id: 'vocals', name: 'Vocals', icon: '🎤', color: '#ffd54a' },
];
export const catOf = id => CATS.find(c => c.id === id) || CATS[0];

/* ---------- keys and chords ---------- */

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const CHORDS = [0, 5, 2, 6];                // i VI III VII (Am F C G), one a bar
const MAJORISH = new Set(['major', 'lydian', 'mixolydian', 'majorPentatonic']);

/** The key blocks use for a song key: every scale counts as plain minor or plain major. */
export const blockKey = key => ({ root: key.root, mode: MAJORISH.has(key.scale) ? 'major' : 'minor' });
export const keyName = key => { const k = blockKey(key); return `${k.root} ${k.mode}`; };

/**
 * Notes for a key. A major key uses its relative minor's notes and the same four chords, starting two bars later
 * (C major: C G Am F; A minor: Am F C G), so every recipe is written once, in minor.
 *   deg(d)            scale note d as MIDI (0 = the tonic near the middle of the keyboard, 7 = an octave up)
 *   voice(bar, lo, n) n notes of that bar's chord going up from `lo` semitones above the tonic (close voicings)
 *   bass(bar)         that bar's chord root, low
 *   chordDeg(bar, k)  k-th scale step above that bar's chord root (0 root, 2 third, 4 fifth, 7 octave)
 */
export function makeKit(key) {
  const { root, mode } = blockKey(key);
  const r = (rootIndex(root) + (mode === 'major' ? 9 : 0)) % 12;
  const tonic = r >= 4 ? 48 + r : 60 + r;   // E3 to D#4: every key sits in the same part of the keyboard
  const deg = d => tonic + MINOR[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
  const cd = bar => CHORDS[((bar % 4) + 4) % 4];
  const pcs = bar => [0, 2, 4].map(k => deg(cd(bar) + k) % 12);
  return {
    tonic, mode, rotate: mode === 'major' ? 2 : 0, deg,
    chordDeg: (bar, k) => deg(cd(bar) + k),
    bass(bar) { let p = deg(cd(bar)) - 24; while (p > 39) p -= 12; while (p < 28) p += 12; return p; }, // E1 to D#2 in every key
    voice(bar, lo, n) { const set = pcs(bar), out = []; for (let p = tonic + lo; out.length < n; p++) if (set.includes(((p % 12) + 12) % 12)) out.push(p); return out; },
  };
}

/** Is a MIDI note in the (minor) scale the blocks use for this key? For tests. */
export function inBlockScale(note, key) { const k = makeKit(key); return MINOR.includes((((Math.round(note) - k.tonic) % 12) + 12) % 12); }

/* ---------- a placed block ---------- */

/** Beats in one pass of a block. */
export const passBeats = def => def.bars * BAR;

/** What this block is saved as at a song's tempo (and key, when it has notes). Same inputs = same sound = same id. */
export function renderId(def, song) {
  const bpm = +(+song.bpm).toFixed(2), k = blockKey(song.key);
  return `block-${def.pack}${def.version}-${def.id}-${bpm}${def.tonal ? '-' + k.root.replace('#', 's') + (k.mode === 'major' ? 'maj' : 'min') : ''}`;
}

/** Fades that stop a block clicking where it is cut (beats: a few milliseconds). */
export const EDGE_IN = 0.008, EDGE_OUT = 0.012;

/**
 * The parts of a block clip that follow from where it is and the song's tempo and key. Loops play the bars they sit
 * on; risers and builds always finish at the end of their clip.
 */
export function derive(clip, def, song) {
  const spb = 60 / song.bpm, pass = passBeats(def);
  const out = { sampleId: renderId(def, song) };
  if (def.loop) {
    if (clip.loop === false) return out;    // someone turned Loop off in Arrange: leave the rest to them
    out.offset = 0;
    out.phase = +((((clip.start % pass) + pass) % pass) * spb).toFixed(6);
  } else if (def.ends) out.offset = +(Math.max(0, pass - clip.length) * spb).toFixed(6);
  return out;
}
export const differs = (clip, want) => Object.keys(want).some(k => typeof want[k] === 'number' ? Math.abs((clip[k] || 0) - want[k]) > 1e-4 : clip[k] !== want[k]);

/** A new clip for a block. `beats` is how long loops are; one-shots keep their own length (or less, if there is no room). */
export function newBlockClip(def, song, start, beats, id) {
  const pass = passBeats(def);
  const clip = { id, block: def.ref, name: def.name, start, length: def.loop ? beats : Math.min(beats, pass), offset: 0, phase: 0, gainDb: 0, fadeIn: def.cat === 'drums' ? 0 : EDGE_IN, fadeOut: EDGE_OUT, rate: 1, loop: !!def.loop, reverse: false };
  return Object.assign(clip, derive(clip, def, song));
}

/* ---------- lanes ---------- */

export const isLane = t => !!t.blocks && t.type === 'audio';
const end = c => c.start + c.length;
const EPS = 1e-6;

/** Free beats from `start` to the next clip on a lane (0 if something is already there). */
export function roomAt(clips, start, ignore = new Set()) {
  let room = Infinity;
  for (const c of clips) {
    if (ignore.has(c.id)) continue;
    if (c.start <= start + EPS && end(c) > start + EPS) return 0;
    if (c.start > start) room = Math.min(room, c.start - start);
  }
  return room;
}

/** Clear beats [from, to) on a lane: clips there are cut back, split or removed. Returns the new clip list. */
export function clearRange(clips, from, to, makeId, keep = new Set()) {
  const out = [];
  for (const c of clips) {
    if (keep.has(c.id) || end(c) <= from + EPS || c.start >= to - EPS) { out.push(c); continue; }
    if (c.start < from - EPS) out.push({ ...c, length: from - c.start });
    // Only loops can carry on after the gap: half a crash or a word would make no sense on its own.
    if (end(c) > to + EPS && c.loop) out.push({ ...c, id: c.start < from - EPS ? makeId() : c.id, start: to, length: end(c) - to });
  }
  return out;
}

/** Longest a block can be on a lane without going past `max` beats or, for one-shots, its own length. */
export const maxLength = (clip, def) => (clip.loop ? Infinity : def ? passBeats(def) : clip.length);

/** First lane with nothing in [from, to), or -1. */
export const freeLane = (tracks, from, to) => tracks.findIndex(t => isLane(t) && !t.clips.some(c => c.start < to - EPS && end(c) > from + EPS));
