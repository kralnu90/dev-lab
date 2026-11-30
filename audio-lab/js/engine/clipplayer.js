// Plays one audio clip instance into a destination node, with gain, fades, rate, loop.
// Shared by the live transport and offline export.

import { dbToGain } from '../util/format.js';
import { sourcePosition, audibleLength, envelopePoints } from './timeline.js';

/**
 * @param ctx        BaseAudioContext
 * @param dest       AudioNode (track strip input)
 * @param clip       clip data
 * @param buffer     AudioBuffer (already reversed if clip.reverse)
 * @param spbSec     seconds per beat
 * @param when       context time at which song-time `rel` (seconds after clip start) is heard
 * @param rel        seconds into the clip to start at (0 = clip start)
 * @param cutRel     optional: stop at this many seconds after clip start (loop end)
 * @returns {{src, gain, stop(t)} | null}
 */
export function playClip(ctx, dest, clip, buffer, spbSec, when, rel = 0, cutRel = Infinity) {
  if (!buffer || !dest) return null;
  const lenSec = clip.length * spbSec;
  const audible = audibleLength(clip, buffer.duration, lenSec);
  const endRel = Math.min(audible, cutRel);
  if (when < ctx.currentTime) { rel += ctx.currentTime - when; when = ctx.currentTime; }
  if (rel >= endRel - 0.001) return null;

  const pos = sourcePosition(clip, buffer.duration, rel);
  if (pos === null) return null;

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = clip.rate || 1;
  if (clip.loop) {
    src.loop = true;
    src.loopStart = clip.offset || 0;
    src.loopEnd = buffer.duration;
  }
  const g = ctx.createGain();
  const base = dbToGain(clip.gainDb || 0);
  const pts = envelopePoints(base, lenSec, (clip.fadeIn || 0) * spbSec, (clip.fadeOut || 0) * spbSec, rel, endRel);
  g.gain.setValueAtTime(pts[0][1], when);
  for (let i = 1; i < pts.length; i++) g.gain.linearRampToValueAtTime(pts[i][1], when + pts[i][0] - rel);
  // A cut before the clip's natural end (e.g. loop end) gets a 3 ms de-click ramp.
  const stopAt = when + (endRel - rel);
  if (endRel < lenSec - 1e-4 && endRel - rel > 0.006) {
    const lastVal = pts[pts.length - 1][1];
    g.gain.cancelScheduledValues(stopAt - 0.003);
    g.gain.setValueAtTime(lastVal, stopAt - 0.003);
    g.gain.linearRampToValueAtTime(0, stopAt);
  }
  src.connect(g); g.connect(dest);
  src.start(when, pos);
  src.stop(stopAt + 0.001);
  const inst = {
    src, gain: g, when, stopAt,
    stop(t) { try { src.stop(t ?? 0); } catch (e) {} },
  };
  src.onended = () => { try { g.disconnect(); src.disconnect(); } catch (e) {} if (inst.onended) inst.onended(); };
  return inst;
}
