// Track freeze: render one track (its notes/clips + insert effects + pan + effect automation) to audio,
// then play that audio instead. Frees the CPU used by its instrument voices and effects on a busy phone.
// Volume, mute, solo and sends stay live. Editing a frozen track marks it "out of date" (refreeze to update).

import { renderProject } from './render.js';
import * as T from './timeline.js';
import { saveChannels, samples } from '../storage/samples.js';

const TAIL_SEC = 6;

/** What the frozen audio depends on. If this changes, the freeze is out of date. */
export function freezeHash(project, track) {
  const fxLanes = (track.automation || []).filter(l => l.target !== 'volume');
  return JSON.stringify([project.bpm, project.timeSig, track.type, track.clips, track.instrument || null, track.fx || [], track.pan || 0, fxLanes]);
}
export const freezeStale = (project, track) => !!(track.frozen && track.frozen.hash !== freezeHash(project, track));

/** A copy of the project that renders just this track's sound before its fader. */
export function freezeProject(project, trackId) {
  const p = JSON.parse(JSON.stringify(project));
  const t = p.tracks.find(x => x.id === trackId);
  if (!t) throw new Error('Track not found');
  t.frozen = null; t.volumeDb = 0; t.mute = false; t.solo = false; t.sends = {}; t.output = 'master';
  t.automation = (t.automation || []).filter(l => l.target !== 'volume');
  p.tracks = [t];
  p.buses = [];
  p.master = { volumeDb: 0, limiter: { on: false, ceilingDb: 0 }, fx: [], automation: [] };
  return p;
}

/** Render and store. Returns the `frozen` record to put on the track. */
export async function renderFreeze(project, trackId, sampleRate = 44100) {
  const track = project.tracks.find(x => x.id === trackId);
  const p = freezeProject(project, trackId);
  const end = Math.max(T.songEndBeat(project), ...track.clips.map(c => c.start + c.length));
  const out = await renderProject(p, { fromBeat: 0, toBeat: end, sampleRate, loop: false, tailSec: TAIL_SEC, fadeOutSec: 0 });
  const rec = await saveChannels(out.channels, out.sampleRate, {
    name: `${track.name} (frozen)`, tags: ['freeze'], origin: 'freeze',
    licence: { source: 'Audio Lab freeze', author: '', licence: 'Own work', url: '', notes: 'Temporary render of a frozen track.' },
  });
  return { sampleId: rec.id, start: 0, length: T.secToBeat(project, out.length / out.sampleRate), hash: freezeHash(project, track), at: Date.now(), silent: out.peak < 1e-5 };
}

/** Delete freeze renders no project uses any more (run at start-up). */
export async function cleanupFreezes(allProjects) {
  const used = new Set();
  for (const p of allProjects) for (const t of p.tracks || []) if (t.frozen && t.frozen.sampleId) used.add(t.frozen.sampleId);
  let n = 0;
  for (const s of samples.all()) if ((s.tags || []).includes('freeze') && !used.has(s.id)) { try { await samples.remove(s.id); n++; } catch (e) {} }
  return n;
}
