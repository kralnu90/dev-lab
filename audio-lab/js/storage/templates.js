// Song templates: a quick start with tempo, key, instruments and a starter pattern.

import { newProject, newTrack, TRACK_COLOURS } from './projects.js';
import { builtInPresets, instrumentFromPreset, defaultInstrument } from '../instruments/index.js';
import { diatonicChords, PROGRESSIONS, rootIndex } from '../util/music.js';
import { emptyPattern } from '../engine/notes.js';
import { uid } from '../util/format.js';
import { BAR, isLane, newBlockClip } from '../util/blocks-core.js';
import { DANCE } from '../../blocks/dance/pack.js';

export const TEMPLATES = [
  { id: 'empty', name: 'Empty song', icon: '📄', desc: '3 empty audio tracks' },
  { id: 'blocks', name: 'Blocks tune', icon: '🧩', desc: '140 BPM · A minor · 8 lanes to stack ready-made blocks on' },
  { id: 'battle', name: 'Battle Loop', icon: '⚔️', desc: '140 BPM · A minor · drums, bass, lead, strings' },
  { id: 'adaptive', name: 'Adaptive Battle (3 layers)', icon: '🎮', desc: '140 BPM · A minor · Calm, Tension and Combat layers for a game to blend' },
  { id: 'town', name: 'Town Theme', icon: '🏘️', desc: '100 BPM · C major · cosy keys and marimba' },
  { id: 'dungeon', name: 'Dungeon Ambience', icon: '🕯️', desc: '70 BPM · D minor · drone, dark pad, cave drips' },
  { id: 'title', name: 'Title Screen', icon: '🏰', desc: '90 BPM · F major · warm pad and harp' },
  { id: 'victory', name: 'Victory Fanfare', icon: '🏆', desc: '120 BPM · C major · brass and timpani, 4 bars' },
  { id: 'shop', name: 'Shop Jingle', icon: '🛒', desc: '110 BPM · G major · chiptune' },
];

function preset(kind, name) {
  const p = (builtInPresets()[kind] || []).find(x => x.name === name);
  return p ? instrumentFromPreset(p) : defaultInstrument(kind);
}
function instTrack(p, name, kind, presetName) {
  const t = newTrack(p, 'instrument', name, preset(kind, presetName));
  t.color = TRACK_COLOURS[p.tracks.length % TRACK_COLOURS.length];
  p.tracks.push(t);
  return t;
}
const notesClip = (start, length, notes = []) => ({ id: uid(), kind: 'notes', start, length, offset: 0, loop: true, contentLength: length, notes: notes.map(n => ({ id: uid(), velocity: 0.8, ...n })) });
const patternClip = (start, length, pattern = 'A') => ({ id: uid(), kind: 'pattern', pattern, start, length });

/** Chord notes for a progression, one chord per `beatsEach`. */
function chordNotes(key, degrees, { beatsEach = 4, base = 48, vel = 0.65 } = {}) {
  const ch = diatonicChords(key, { base });
  return degrees.flatMap((d, i) => ch[d].notes.map(pitch => ({ pitch, start: i * beatsEach, length: beatsEach * 0.95, velocity: vel })));
}
function rootNotes(key, degrees, { beatsEach = 4, base = 36, pattern = [0, 1.5, 2, 3], len = 0.45 } = {}) {
  const ch = diatonicChords(key, { base });
  return degrees.flatMap((d, i) => pattern.map(t => ({ pitch: ch[d].notes[0], start: i * beatsEach + t, length: len, velocity: 0.85 })));
}
function setSteps(pat, padId, steps, v = 0.9) { for (const s of steps) pat.cells[padId][s] = { v, p: 1 }; }

export function buildTemplate(id, name) {
  const t = TEMPLATES.find(x => x.id === id) || TEMPLATES[0];
  const p = newProject(name || (t.id === 'empty' ? 'My Song' : t.name));
  if (t.id === 'empty') return p;
  if (t.id === 'blocks') return newBlocksSong(name || t.name);
  p.tracks = [];
  const bars = n => n * 4;
  const prog = pid => PROGRESSIONS.find(x => x.id === pid).degrees;
  if (id === 'battle') {
    Object.assign(p, { bpm: 140, key: { root: 'A', scale: 'minor' } });
    const dr = instTrack(p, 'Drums', 'drums', 'Electronic kit');
    const A = dr.instrument.patterns.A;
    setSteps(A, 'kick', [0, 8]); setSteps(A, 'snare', [4, 12]); setSteps(A, 'hatC', [0, 2, 4, 6, 8, 10, 12, 14], 0.6);
    dr.clips.push(patternClip(0, bars(4)));
    const bass = instTrack(p, 'Bass', 'synth', 'Saw Bass'); bass.clips.push(notesClip(0, bars(4)));
    const lead = instTrack(p, 'Lead', 'synth', 'Bright Lead'); lead.clips.push(notesClip(0, bars(4)));
    const str = instTrack(p, 'Strings', 'synth', 'Strings-ish');
    str.clips.push(notesClip(0, bars(4), chordNotes(p.key, prog('battle'))));
    str.volumeDb = -6;
    p.loop = { on: true, start: 0, end: bars(4) };
  } else if (id === 'adaptive') {
    // Same 4-bar loop, split into layers a game fades between (see the Game view)
    Object.assign(p, { bpm: 140, key: { root: 'A', scale: 'minor' } });
    const deg = prog('battle');
    const pad = instTrack(p, 'Pad', 'synth', 'Warm Pad'); pad.layer = 'calm'; pad.volumeDb = -6;
    pad.clips.push(notesClip(0, bars(4), chordNotes(p.key, deg, { base: 57, vel: 0.5 })));
    const ch = diatonicChords(p.key, { base: 72 });
    const bell = instTrack(p, 'Bells', 'fm', 'Glass Bell'); bell.layer = 'calm'; bell.volumeDb = -8;
    bell.clips.push(notesClip(0, bars(4), deg.flatMap((d, i) => [[0, 0], [1.5, 2], [3, 1]].map(([t, k]) => ({ pitch: ch[d].notes[k], start: i * 4 + t, length: 1, velocity: 0.55 })))));
    const bass = instTrack(p, 'Pulse bass', 'synth', 'Saw Bass'); bass.layer = 'tension'; bass.volumeDb = -3;
    bass.clips.push(notesClip(0, bars(4), rootNotes(p.key, deg, { pattern: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], len: 0.35 })));
    const hats = instTrack(p, 'Hats & toms', 'drums', 'Electronic kit'); hats.layer = 'tension'; hats.volumeDb = -6;
    const H = hats.instrument.patterns.A; setSteps(H, 'hatC', [0, 2, 4, 6, 8, 10, 12, 14], 0.55); setSteps(H, 'hatC', [3, 7, 11, 15], 0.3); setSteps(H, 'tomL', [14], 0.6);
    hats.clips.push(patternClip(0, bars(4)));
    const dr = instTrack(p, 'Battle drums', 'drums', 'Electronic kit'); dr.layer = 'combat';
    const A = dr.instrument.patterns.A; setSteps(A, 'kick', [0, 3, 8, 10]); setSteps(A, 'snare', [4, 12]); setSteps(A, 'clap', [12], 0.6); setSteps(A, 'cymbal', [0], 0.5);
    dr.clips.push(patternClip(0, bars(4)));
    const lc = diatonicChords(p.key, { base: 69 });
    const lead = instTrack(p, 'Lead', 'synth', 'Bright Lead'); lead.layer = 'combat'; lead.volumeDb = -4;
    lead.clips.push(notesClip(0, bars(4), deg.flatMap((d, i) => [0, 1, 2, 1, 2, 0, 1, 2].map((k, j) => ({ pitch: lc[d].notes[k] + (j === 4 ? 12 : 0), start: i * 4 + j * 0.5, length: 0.4, velocity: j % 2 ? 0.65 : 0.85 })))));
    p.adaptive = { layers: [{ id: 'calm', name: 'Calm', color: '#2fd3a0' }, { id: 'tension', name: 'Tension', color: '#ffb547' }, { id: 'combat', name: 'Combat', color: '#ff6b8b' }], mode: 'stack' };
    p.loop = { on: true, start: 0, end: bars(4) };
  } else if (id === 'town') {
    Object.assign(p, { bpm: 100, key: { root: 'C', scale: 'major' } });
    const dr = instTrack(p, 'Drums', 'drums', 'Rock kit');
    const A = dr.instrument.patterns.A;
    setSteps(A, 'kick', [0, 10]); setSteps(A, 'rim', [4, 12], 0.7); setSteps(A, 'hatC', [0, 2, 4, 6, 8, 10, 12, 14], 0.45);
    dr.clips.push(patternClip(0, bars(4))); dr.volumeDb = -4;
    const bass = instTrack(p, 'Bass', 'synth', 'Pluck Bass'); bass.clips.push(notesClip(0, bars(4), rootNotes(p.key, prog('town'), { pattern: [0, 2] , len: 0.9 })));
    const keys = instTrack(p, 'Keys', 'synth', 'Electric Keys'); keys.clips.push(notesClip(0, bars(4), chordNotes(p.key, prog('town'), { base: 60 })));
    const mel = instTrack(p, 'Melody', 'synth', 'Marimba-ish'); mel.clips.push(notesClip(0, bars(4)));
    p.loop = { on: true, start: 0, end: bars(4) };
  } else if (id === 'dungeon') {
    Object.assign(p, { bpm: 70, key: { root: 'D', scale: 'minor' } });
    const r = 38 + 0; // D2
    const drone = instTrack(p, 'Drone', 'synth', 'Dungeon Drone');
    drone.clips.push(notesClip(0, bars(4), [{ pitch: r, start: 0, length: 16, velocity: 0.7 }, { pitch: r + 7, start: 0, length: 16, velocity: 0.5 }]));
    const pad = instTrack(p, 'Pad', 'synth', 'Dark Pad'); pad.clips.push(notesClip(0, bars(4), chordNotes(p.key, prog('dungeon'), { base: 50, vel: 0.5 })));
    pad.volumeDb = -5;
    const amb = newTrack(p, 'audio', 'Cave drips'); p.tracks.push(amb);
    amb.clips.push({ id: uid(), sampleId: 'starter-cave-bed', start: 0, length: bars(4), offset: 0, phase: 0, gainDb: -4, fadeIn: 0, fadeOut: 0, rate: 1, loop: true, reverse: false });
    const perc = instTrack(p, 'Percussion', 'drums', 'Orchestral percussion');
    const A = perc.instrument.patterns.A; setSteps(A, 'tomL', [0], 0.7); setSteps(A, 'tomH', [10], 0.4);
    perc.clips.push(patternClip(0, bars(4))); perc.volumeDb = -6;
    p.loop = { on: true, start: 0, end: bars(4) };
  } else if (id === 'title') {
    Object.assign(p, { bpm: 90, key: { root: 'F', scale: 'major' } });
    const deg = prog('heroic');
    const pad = instTrack(p, 'Pad', 'synth', 'Warm Pad'); pad.clips.push(notesClip(0, bars(4), chordNotes(p.key, deg, { base: 53, vel: 0.55 })));
    const ch = diatonicChords(p.key, { base: 65 });
    const arp = deg.flatMap((d, i) => [0, 1, 2, 1, 0, 1, 2, 1].map((k, j) => ({ pitch: ch[d].notes[k] + (j >= 4 ? 12 : 0), start: i * 4 + j * 0.5, length: 0.45, velocity: 0.6 })));
    const harp = instTrack(p, 'Harp', 'synth', 'Harp-ish Pluck'); harp.clips.push(notesClip(0, bars(4), arp));
    const bass = instTrack(p, 'Bass', 'synth', 'Sub Bass'); bass.clips.push(notesClip(0, bars(4), rootNotes(p.key, deg, { pattern: [0], len: 3.8 })));
    const lead = instTrack(p, 'Melody', 'synth', 'Soft Lead'); lead.clips.push(notesClip(0, bars(4)));
    p.loop = { on: true, start: 0, end: bars(4) };
  } else if (id === 'victory') {
    Object.assign(p, { bpm: 120, key: { root: 'C', scale: 'major' } });
    const C = 60;
    const fan = [[0, 0, 0.45], [0.5, 0, 0.45], [1, 0, 0.45], [1.5, 4, 0.95], [2.5, 7, 0.45], [3, 12, 0.95], [4, 9, 0.95], [5, 11, 0.95], [6, 12, 2]]
      .map(([s, n, l]) => ({ pitch: C + n, start: s, length: l, velocity: 0.85 }));
    const brass = instTrack(p, 'Brass', 'synth', 'Fanfare Brass'); brass.clips.push({ ...notesClip(0, bars(2), fan), loop: false });
    const str = instTrack(p, 'Strings', 'synth', 'Strings-ish');
    str.clips.push({ ...notesClip(0, bars(4), chordNotes(p.key, [0, 3, 4, 0], { beatsEach: 2, base: 48, vel: 0.6 }).map(n => n.start >= 6 ? { ...n, length: 10 } : n)), loop: false });
    const timp = instTrack(p, 'Timpani', 'drums', 'Orchestral percussion');
    const A = timp.instrument.patterns.A; setSteps(A, 'kick', [0, 6], 0.9); setSteps(A, 'cymbal', [0], 0.6);
    const B = timp.instrument.patterns.B; setSteps(B, 'kick', [0, 2, 4, 6, 8], 0.8); setSteps(B, 'cymbal', [8], 0.9);
    timp.clips.push(patternClip(0, 4, 'A'), patternClip(4, 4, 'B'));
    p.loop = { on: false, start: 0, end: bars(4) };
  } else if (id === 'shop') {
    Object.assign(p, { bpm: 110, key: { root: 'G', scale: 'major' } });
    const deg = [0, 5, 3, 4];
    const dr = instTrack(p, 'Drums', 'drums', '8-bit kit');
    const A = dr.instrument.patterns.A; setSteps(A, 'kick', [0, 8]); setSteps(A, 'snare', [4, 12], 0.7); setSteps(A, 'hatC', [2, 6, 10, 14], 0.5);
    dr.clips.push(patternClip(0, bars(4))); dr.volumeDb = -3;
    const bass = instTrack(p, 'Bass', 'synth', 'Chip Bass'); bass.clips.push(notesClip(0, bars(4), rootNotes(p.key, deg, { pattern: [0, 1, 2, 3], len: 0.4 })));
    const ch = diatonicChords(p.key, { base: 67 });
    const arp = deg.flatMap((d, i) => [0, 1, 2, 1, 0, 1, 2, 1].map((k, j) => ({ pitch: ch[d].notes[k], start: i * 4 + j * 0.5, length: 0.4, velocity: 0.55 })));
    const arpT = instTrack(p, 'Arp', 'synth', 'Chip Arp'); arpT.clips.push(notesClip(0, bars(4), arp)); arpT.volumeDb = -5;
    const lead = instTrack(p, 'Lead', 'synth', 'Chip Lead'); lead.clips.push(notesClip(0, bars(4)));
    p.loop = { on: true, start: 0, end: bars(4) };
  }
  return p;
}

export { emptyPattern, rootIndex };

/* ---------- blocks tunes ---------- */

/** Add empty lanes for blocks: audio tracks marked `blocks`. */
export function addLanes(p, n) {
  const have = p.tracks.filter(isLane).length;
  for (let i = 0; i < n; i++) { const t = newTrack(p, 'audio', `Lane ${have + i + 1}`); t.blocks = true; p.tracks.push(t); }
}
/** A song ready for blocks: the pack's tempo and key, and empty lanes. */
export function newBlocksSong(name = 'My blocks tune', pack = DANCE, lanes = 8) {
  const p = newProject(name);
  Object.assign(p, { bpm: pack.bpm, key: { ...pack.key }, tracks: [], loop: { on: false, start: 0, end: 4 * BAR } });
  addLanes(p, lanes);
  return p;
}
/** A pack's ready-made tune. */
export function demoSong(pack = DANCE) {
  const p = newBlocksSong(pack.example.name, pack, pack.example.lanes);
  for (const [lane, bar, bars, id] of pack.example.clips) p.tracks[lane].clips.push(newBlockClip(pack.blocks.find(b => b.id === id), p, (bar - 1) * BAR, bars * BAR, uid()));
  return p;
}
