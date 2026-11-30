// Turns instrument-track clips into note events. Pure (no Web Audio) so it is unit-tested.
// Note clip:    { kind:'notes', start, length, offset, loop, contentLength, notes:[{id,pitch,start,length,velocity}] }
// Pattern clip: { kind:'pattern', start, length, pattern:'A' }  (drum machine; pattern data lives on the track)
// All values in beats. Events: { beat, dur, pitch, vel } with absolute song beats.

export const DRUM_PADS = [
  { id: 'kick', name: 'Kick', note: 36 },
  { id: 'snare', name: 'Snare', note: 38 },
  { id: 'clap', name: 'Clap', note: 39 },
  { id: 'hatC', name: 'Hat closed', note: 42 },
  { id: 'hatO', name: 'Hat open', note: 46 },
  { id: 'tomL', name: 'Tom low', note: 45 },
  { id: 'tomH', name: 'Tom high', note: 50 },
  { id: 'rim', name: 'Rim', note: 37 },
  { id: 'cymbal', name: 'Cymbal', note: 49 },
];
export const padByNote = n => DRUM_PADS.find(p => p.note === n);

export function emptyPattern(steps = 16) {
  const cells = {};
  for (const p of DRUM_PADS) cells[p.id] = new Array(steps).fill(null);
  return { steps, stepLen: 0.25, cells };
}

/** Pattern length in beats. */
export const patternBeats = pat => pat.steps * (pat.stepLen || 0.25);

/** Content (loop) length of a clip in beats. */
export function contentLength(track, clip) {
  if (clip.kind === 'pattern') {
    const pat = track.instrument && track.instrument.patterns && track.instrument.patterns[clip.pattern];
    return pat ? patternBeats(pat) : 4;
  }
  return clip.contentLength || clip.length;
}

/**
 * @param track    instrument track
 * @param fromBeat window start (inclusive)
 * @param toBeat   window end (exclusive)
 * @param cutBeat  notes are shortened so they end by here (loop end), default Infinity
 * @param rand     random source for step probability
 */
export function collectNoteEvents(track, fromBeat, toBeat, cutBeat = Infinity, rand = Math.random) {
  const out = [];
  if (track.type !== 'instrument') return out;
  const swing = (track.instrument && track.instrument.swing) || 0;
  for (const clip of track.clips) {
    const cs = clip.start, ce = clip.start + clip.length;
    if (ce <= fromBeat || cs >= toBeat) continue;
    const lo = Math.max(fromBeat, cs), hi = Math.min(toBeat, ce);
    const P = contentLength(track, clip);
    const loop = clip.kind === 'pattern' ? true : clip.loop !== false;
    const offset = clip.offset || 0;
    const items = clip.kind === 'pattern' ? patternNotes(track, clip, swing) : (clip.notes || []);
    // content time c maps to song beat: cs - offset + k*P + c
    const kMin = loop ? Math.floor((lo - cs + offset) / P) - 1 : 0;
    const kMax = loop ? Math.floor((hi - cs + offset) / P) + 1 : 0;
    for (let k = kMin; k <= kMax; k++) {
      for (const n of items) {
        if (loop && (n.start < 0 || n.start >= P - 1e-9)) continue; // outside the loop region
        const beat = cs - offset + k * P + n.start;
        if (beat < lo - 1e-9 || beat >= hi - 1e-9) continue;
        if (beat < cs - 1e-9) continue;
        if (n.prob != null && n.prob < 1 && rand() >= n.prob) continue;
        let dur = n.length;
        if (loop) dur = Math.min(dur, P - n.start); // a note never rings past its loop cycle
        dur = Math.min(dur, ce - beat, cutBeat - beat);
        if (dur <= 1e-6) continue;
        out.push({ beat, dur, pitch: n.pitch, vel: n.velocity ?? 0.8 });
      }
    }
  }
  return out.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
}

/** Expand a drum pattern into note-like items (with swing applied to off-beat steps). */
export function patternNotes(track, clip, swing = 0) {
  const pat = track.instrument && track.instrument.patterns && track.instrument.patterns[clip.pattern];
  if (!pat) return [];
  const sl = pat.stepLen || 0.25, items = [];
  for (const pad of DRUM_PADS) {
    const row = pat.cells[pad.id];
    if (!row) continue;
    for (let i = 0; i < pat.steps; i++) {
      const c = row[i];
      if (!c || !c.v) continue;
      const sw = i % 2 === 1 ? swing * sl * 0.5 : 0;
      items.push({ pitch: pad.note, start: i * sl + sw, length: sl, velocity: c.v, prob: c.p ?? 1 });
    }
  }
  return items;
}

/** Split a note clip at a beat. Returns [left, right] or null. */
export function splitNoteClip(clip, atBeat, makeId) {
  if (atBeat <= clip.start + 1e-6 || atBeat >= clip.start + clip.length - 1e-6) return null;
  const rel = atBeat - clip.start;
  const left = { ...clip, length: rel };
  const right = { ...clip, id: makeId(), start: atBeat, length: clip.length - rel, offset: (clip.offset || 0) + rel };
  if (clip.kind === 'notes') { left.notes = clip.notes.map(n => ({ ...n })); right.notes = clip.notes.map(n => ({ ...n })); }
  return [left, right];
}
