// Pure timeline maths (no Web Audio here, so it is unit-testable in Node).
// Positions in the project are stored in BEATS; a beat is one count of the time signature.

export const spb = project => 60 / project.bpm;                    // seconds per beat
export const beatsPerBar = project => project.timeSig[0];
export const beatToSec = (project, beat) => beat * spb(project);
export const secToBeat = (project, sec) => sec / spb(project);

/** Last beat that contains audio, rounded up to a whole bar (min 1 bar). */
export function contentEndBeat(project) {
  let end = 0;
  for (const t of project.tracks) for (const c of t.clips) end = Math.max(end, c.start + c.length);
  return end;
}
export function songEndBeat(project) {
  const bpb = beatsPerBar(project);
  const end = contentEndBeat(project);
  return Math.max(bpb, Math.ceil(end / bpb - 1e-9) * bpb);
}

export function clipSec(project, clip) {
  const s = spb(project);
  return { start: clip.start * s, end: (clip.start + clip.length) * s, len: clip.length * s };
}

/** A frozen track plays one rendered audio clip instead of its own clips/instrument. */
export const isFrozen = track => !!(track && track.frozen && track.frozen.sampleId);
export function frozenClip(track) {
  const f = track.frozen;
  return { id: 'frozen-' + track.id, sampleId: f.sampleId, start: f.start || 0, length: f.length, offset: 0, phase: 0, gainDb: 0, fadeIn: 0, fadeOut: 0, rate: 1, loop: false, reverse: false, frozen: true };
}
/** The audio clips a track plays (its own clips, or the frozen render). Instrument tracks have none unless frozen. */
export function audioClipsOf(track) {
  if (isFrozen(track)) return [frozenClip(track)];
  return track.type === 'audio' ? track.clips : [];
}

/** Clips whose start lies in [fromSec, toSec). */
export function clipsStartingIn(project, fromSec, toSec) {
  const out = [];
  for (const track of project.tracks) {
    for (const clip of audioClipsOf(track)) {
      const { start } = clipSec(project, clip);
      if (start >= fromSec - 1e-9 && start < toSec - 1e-9) out.push({ track, clip, start });
    }
  }
  return out;
}

/** Clips already sounding at `sec` (started strictly before it, end after it). */
export function clipsActiveAt(project, sec) {
  const out = [];
  for (const track of project.tracks) {
    for (const clip of audioClipsOf(track)) {
      const { start, end } = clipSec(project, clip);
      if (start < sec - 1e-9 && end > sec + 1e-9) out.push({ track, clip, start });
    }
  }
  return out;
}

/** Beat numbers (integers) in [fromBeat, toBeat). Used by the metronome. */
export function beatsIn(fromBeat, toBeat) {
  const out = [];
  for (let b = Math.ceil(fromBeat - 1e-9); b < toBeat - 1e-9; b++) out.push(b);
  return out;
}

/**
 * Where to start reading the source buffer for a clip, `rel` seconds (song time) after the clip starts.
 * Returns null when the clip has run out of source audio.
 */
export function sourcePosition(clip, bufferDuration, rel) {
  const rate = clip.rate || 1;
  const offset = clip.offset || 0;
  if (clip.loop) {
    // looped clips repeat source [offset, end]; `phase` = where in that loop the clip begins
    const loopLen = Math.max(0.005, bufferDuration - offset);
    return offset + (((clip.phase || 0) + rel * rate) % loopLen);
  }
  const pos = offset + rel * rate;
  return pos < bufferDuration - 1e-6 ? pos : null;
}

/** Song-seconds length of audible audio in a (non-looping) clip. */
export function audibleLength(clip, bufferDuration, clipLenSec) {
  if (clip.loop) return clipLenSec;
  return Math.min(clipLenSec, Math.max(0, (bufferDuration - (clip.offset || 0)) / (clip.rate || 1)));
}

/**
 * Gain envelope breakpoints for a clip with fades.
 * Returns [[rel, gain], ...] covering [fromRel, toRel], piecewise linear, exact.
 */
export function envelopePoints(base, lenSec, fadeInSec, fadeOutSec, fromRel, toRel) {
  const fi = Math.max(0, fadeInSec), fo = Math.max(0, fadeOutSec);
  const env = r => {
    let g = base;
    if (fi > 0) g *= Math.min(1, Math.max(0, r / fi));
    if (fo > 0) g *= Math.min(1, Math.max(0, (lenSec - r) / fo));
    return g;
  };
  const cand = [fromRel, toRel, fi, lenSec - fo];
  if (fi > 0 && fo > 0) cand.push(lenSec * fi / (fi + fo));
  const pts = [...new Set(cand.filter(r => r >= fromRel - 1e-9 && r <= toRel + 1e-9).map(r => +r.toFixed(9)))].sort((a, b) => a - b);
  return pts.map(r => [r, env(r)]);
}

/** Snap a beat to a grid (in beats). */
export const snapBeat = (beat, grid) => grid > 0 ? Math.round(beat / grid) * grid : beat;

/** Split a clip at a beat. Returns [left, right] (right gets a new id from makeId) or null. */
export function splitClip(clip, atBeat, spbSec, bufferDuration, makeId) {
  if (atBeat <= clip.start + 1e-6 || atBeat >= clip.start + clip.length - 1e-6) return null;
  const relSec = (atBeat - clip.start) * spbSec;
  const rate = clip.rate || 1;
  const left = { ...clip, length: atBeat - clip.start, fadeOut: 0 };
  const right = { ...clip, id: makeId(), start: atBeat, length: clip.start + clip.length - atBeat, fadeIn: 0 };
  left.fadeIn = Math.min(left.fadeIn || 0, left.length);
  right.fadeOut = Math.min(right.fadeOut || 0, right.length);
  if (clip.loop) {
    const loopLen = Math.max(0.005, bufferDuration - (clip.offset || 0));
    right.phase = ((clip.phase || 0) + relSec * rate) % loopLen;
  } else {
    right.offset = (clip.offset || 0) + relSec * rate;
  }
  return [left, right];
}
