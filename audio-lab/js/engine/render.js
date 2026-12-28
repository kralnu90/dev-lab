// Offline rendering (export/bounce) with OfflineAudioContext: faster than real time and sample-accurate.
// Uses the same MixGraph and clip player as live playback, so exports match what you hear.

import { MixGraph, loadWorklets, limiterLatencySamples } from './mixer.js';
import { playClip } from './clipplayer.js';
import * as T from './timeline.js';
import { engine } from './audio.js';
import { dbToGain } from '../util/format.js';
import { createInstrument } from '../instruments/index.js';
import { collectNoteEvents } from './notes.js';
import { automatedKeys, automationStart, automationSchedule } from './automation.js';
import { normalizeLoudness } from '../util/dsp.js';

/**
 * @param {object} project
 * @param {object} o
 *   fromBeat, toBeat   range to render
 *   sampleRate         44100 | 48000
 *   loop               true → cut clips at the range end and wrap effect tails onto the start (seamless loop)
 *   tailSec            extra time rendered after the end for reverb/delay tails (folded back when loop)
 *   fadeOutSec         short fade at the end (ignored for loops)
 *   normalizePeakDb    e.g. -1 → scale so the loudest sample hits -1 dBFS (null = off)
 *   mono               downmix to one channel
 *   trackIds           optional subset of tracks to include (others muted; mute/solo ignored) - stems, layers, bounce
 *   limiter            false → master limiter off (stems, so they add up exactly to the mix)
 *   feedSec            start notes in batches this long as the render goes, instead of all at the beginning. The sound
 *                      is the same but busy parts render several times faster (used for blocks; needs offline suspend)
 * @returns {Promise<{channels: Float32Array[], sampleRate: number, length: number, peak: number}>}
 */
export async function renderProject(project, o) {
  if (engine.beforeRender) await engine.beforeRender(project);
  const sr = o.sampleRate || 44100;
  const fromSec = T.beatToSec(project, o.fromBeat);
  const toSec = T.beatToSec(project, o.toBeat);
  const N = Math.round((toSec - fromSec) * sr);         // exact output length in samples
  if (N <= 0) throw new Error('Nothing to export: the range is empty.');
  const tail = Math.max(0, o.tailSec ?? (o.loop ? 2 : 0));
  const T_ = Math.round(tail * sr);

  // probe worklet support with a tiny context first so we know the latency to compensate
  const ctx = new OfflineAudioContext(2, N + T_ + 1024, sr);
  const worklet = await loadWorklets(ctx);
  const lat = limiterLatencySamples(sr, worklet);
  const total = N + T_ + lat;
  // OfflineAudioContext length is fixed at creation; we created it with headroom (1024 ≥ lat).

  let p = project;
  if (o.trackIds || o.limiter === false) {
    p = JSON.parse(JSON.stringify(project));
    // a subset (stems, layers, bounce): exactly the chosen tracks play, whatever mute/solo say
    if (o.trackIds) for (const t of p.tracks) { t.solo = false; t.mute = !o.trackIds.includes(t.id); }
    if (o.limiter === false) p.master.limiter = { ...p.master.limiter, on: false };
  }

  const graph = new MixGraph(ctx, { worklet, meters: false });
  graph.sync(p, true, automatedKeys(p));
  graph.output.connect(ctx.destination);
  automationStart(graph, p, o.fromBeat, 0);
  automationSchedule(graph, p, o.fromBeat, o.toBeat + tail / T.spb(p), 0, T.spb(p));

  const s = T.spb(p);
  const cut = o.loop ? toSec : Infinity;
  const jobs = [];
  for (const track of p.tracks) {
    for (const clip of T.audioClipsOf(track)) {
      const { start, end } = T.clipSec(p, clip);
      if (end <= fromSec || start >= toSec + (o.loop ? 0 : tail)) continue;
      jobs.push((async () => {
        const buf = await engine.getBuffer(clip.sampleId, !!clip.reverse);
        const when = Math.max(0, start - fromSec);
        const rel = Math.max(0, fromSec - start);
        playClip(ctx, graph.input(track.id), clip, buf, s, when, rel, cut - start);
      })());
    }
  }
  // instrument tracks: fresh instrument instances in the offline context
  const feed = o.feedSec > 0 && typeof ctx.suspend === 'function' ? [] : null;
  for (const track of p.tracks) {
    if (track.type !== 'instrument' || !track.instrument || T.isFrozen(track)) continue;
    jobs.push((async () => {
      const inst = createInstrument(ctx, graph.input(track.id), track.instrument, id => engine.getBuffer(id));
      await inst.prepare();
      const endB = o.loop ? o.toBeat : o.toBeat + tail / s;
      for (const ev of collectNoteEvents(track, o.fromBeat, endB, o.loop ? o.toBeat : Infinity)) {
        const at = (ev.beat - o.fromBeat) * s;
        if (feed && at >= o.feedSec) feed.push({ at, play: () => inst.playNote(at, ev.pitch, ev.vel, ev.dur * s) });
        else inst.playNote(at, ev.pitch, ev.vel, ev.dur * s);
      }
    })());
  }
  await Promise.all(jobs);
  if (feed && feed.length) {
    feed.sort((a, b) => a.at - b.at);
    for (let t = o.feedSec; t < total / sr; t += o.feedSec) {
      ctx.suspend(t - 0.02).then(() => { // a moment early, so nothing starts late
        while (feed.length && feed[0].at < t + o.feedSec) feed.shift().play();
        ctx.resume();
      });
    }
  }

  const rendered = await ctx.startRendering();
  const nCh = o.mono ? 1 : 2;
  const raw = [0, 1].map(c => rendered.getChannelData(c).subarray(lat, Math.min(total, rendered.length)));
  const outLen = o.loop ? N : N + T_;
  const out = Array.from({ length: nCh }, () => new Float32Array(outLen));
  for (let c = 0; c < 2; c++) {
    const dst = out[o.mono ? 0 : c];
    const srcCh = raw[c];
    const k = o.mono ? 0.5 : 1;
    const n = Math.min(outLen, srcCh.length);
    for (let i = 0; i < n; i++) dst[i] += srcCh[i] * k;
    if (o.loop) { // fold the tail back onto the start: what plays after the loop end overlaps the next pass
      for (let i = N; i < srcCh.length; i++) dst[(i - N) % N] += srcCh[i] * k;
    }
  }

  // trim trailing silence for non-loop renders that had a tail
  let length = outLen;
  if (!o.loop && T_ > 0) {
    const thr = 1e-4;
    let last = N;
    for (let i = outLen - 1; i >= N; i--) { if (out.some(ch => Math.abs(ch[i]) > thr)) { last = i + 1; break; } }
    length = last;
  }
  let chans = out.map(ch => ch.subarray(0, length));

  const lim = p.master.limiter;
  const ceiling = lim.on ? dbToGain(lim.ceilingDb) : 1;
  if (o.normalizePeakDb != null) {
    const pk = peakOf(chans);
    if (pk > 1e-6) { const g = dbToGain(o.normalizePeakDb) / pk; chans.forEach(ch => { for (let i = 0; i < ch.length; i++) ch[i] *= g; }); }
  }
  let loudness = null;
  if (o.normalizeLufs != null) {
    const r = normalizeLoudness(chans, sr, o.normalizeLufs, lim.on ? lim.ceilingDb : -1);
    chans = r.channels; loudness = { before: r.before, target: o.normalizeLufs, gainDb: r.gainDb };
  }
  if (o.fadeOutSec > 0 && !o.loop) {
    const f = Math.min(length, Math.round(o.fadeOutSec * sr));
    chans.forEach(ch => { for (let i = 0; i < f; i++) ch[length - f + i] *= Math.pow(1 - i / f, 2); });
  }
  // Folding loop tails can push peaks above the ceiling: gentle safety limit if so.
  if (lim.on && peakOf(chans) > ceiling) softLimitInPlace(chans, ceiling, sr, !!o.loop);

  return { channels: chans, sampleRate: sr, length, peak: peakOf(chans), loudness };
}

export function peakOf(chans) {
  let pk = 0;
  for (const ch of chans) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > pk) pk = a; }
  return pk;
}

/** Look-ahead limiter in plain JS (same method as the worklet). cyclic=true treats the audio as a loop. */
export function softLimitInPlace(chans, ceiling, sr, cyclic = false) {
  const n = chans[0].length, L = Math.max(2, Math.round(0.005 * sr));
  const greq = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let pk = 0; for (const ch of chans) { const a = Math.abs(ch[i]); if (a > pk) pk = a; }
    greq[i] = pk > ceiling ? ceiling / pk : 1;
  }
  const at = i => cyclic ? greq[((i % n) + n) % n] : (i < 0 || i >= n ? 1 : greq[i]);
  // min over a centred window then smooth: simple O(n·L) is fine for exports
  const relCoef = 1 - Math.exp(-1 / (0.15 * sr));
  const g = new Float32Array(n);
  let state = 1;
  for (let i = 0; i < n; i++) {
    let m = 1; for (let k = -L + 1; k < L; k++) { const v = at(i + k); if (v < m) m = v; }
    state = m < state ? m : state + (m - state) * relCoef;
    g[i] = state;
  }
  for (const ch of chans) for (let i = 0; i < n; i++) { let y = ch[i] * g[i]; if (y > ceiling) y = ceiling; else if (y < -ceiling) y = -ceiling; ch[i] = y; }
}
