// Transport: play/stop/loop/seek with a look-ahead scheduler.
// A timer (in a Web Worker so it keeps running in background tabs) wakes every 25 ms and schedules
// any clip starts and metronome clicks falling in the next 150 ms on the AUDIO clock. Timers only
// decide *when to schedule*; the sound itself is timed sample-accurately by Web Audio.

import { engine } from './audio.js';
import * as T from './timeline.js';
import { playClip } from './clipplayer.js';
import { collectNoteEvents } from './notes.js';
import { automationStart, automationSchedule } from './automation.js';

export const LOOKAHEAD = 0.15;
const TICK_MS = 25;
const START_DELAY = 0.06;

function makeTicker(fn) {
  try {
    const src = `let t=null;onmessage=e=>{if(e.data==='start'){clearInterval(t);t=setInterval(()=>postMessage(0),${TICK_MS})}else{clearInterval(t);t=null}}`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return { start: () => w.postMessage('start'), stop: () => w.postMessage('stop') };
  } catch (e) {
    let t = null;
    return { start: () => { clearInterval(t); t = setInterval(fn, TICK_MS); }, stop: () => { clearInterval(t); t = null; } };
  }
}

/** Everything about an audio clip that changes how it plays. */
const clipSig = (t, c) => [t.id, c.sampleId, c.start, c.length, c.offset, c.phase, c.gainDb, c.fadeIn, c.fadeOut, c.rate, !!c.loop, !!c.reverse].join('|');

export class Transport {
  constructor(getProject, getSettings) {
    this.getProject = getProject;
    this.getSettings = getSettings || (() => ({}));
    this.playing = false;
    this.stoppedAt = 0;     // song seconds when stopped
    this.playFrom = 0;      // where the last play started
    this.anchors = [];      // [{ctx, song}] position mapping (for loop wraps)
    this.schedSong = 0;
    this.schedCtx = 0;
    this.instances = new Set();
    this.clicks = new Set();
    this.metronome = false;
    this.holdOpen = false;
    this.anchorLog = []; // every (ctx time → song position) jump, kept for lining up recordings
    this.listeners = new Set();
    this.ticker = makeTicker(() => this._tick());
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit() { this.listeners.forEach(f => f(this)); }

  /** Current song position (seconds), compensated for output latency so the playhead matches what you hear. */
  get positionSec() {
    if (!this.playing || !engine.ctx) return this.stoppedAt;
    return this._posAt(engine.ctx.currentTime - (engine.ctx.outputLatency || 0));
  }
  /** Position being scheduled right now (no output-latency compensation), for re-scheduling. */
  _rawPos() { return this._posAt(engine.ctx.currentTime); }
  _posAt(heard) {
    let a = this.anchors[0];
    for (const x of this.anchors) { if (x.ctx <= heard) a = x; else break; }
    if (!a) return this.stoppedAt;
    return Math.max(a.song, a.song + (heard - a.ctx));
  }
  get positionBeat() { return T.secToBeat(this.getProject(), this.positionSec); }

  loopRange(p = this.getProject()) {
    const l = p.loop;
    if (!l || !l.on || l.end <= l.start) return null;
    return { start: T.beatToSec(p, l.start), end: T.beatToSec(p, l.end) };
  }

  /** opts.countInBars: play metronome clicks for this many bars before starting (for recording). */
  async play(fromSec, opts = {}) {
    if (this.playing) return;
    const ok = await engine.unlock();
    if (!ok) return;
    const p = this.getProject();
    engine.syncProject(p, true);
    await this._preload(p);
    if (this.playing) return;
    const ctx = engine.ctx;
    const pos = fromSec ?? this.stoppedAt;
    this.playing = true;
    this.playFrom = pos;
    let start = ctx.currentTime + START_DELAY;
    const bars = opts.countInBars || 0;
    if (bars > 0) {
      const s = T.spb(p), bpb = T.beatsPerBar(p);
      for (let b = 0; b < bars * bpb; b++) this._click(start + b * s, b % bpb === 0, true);
      start += bars * bpb * s;
    }
    this.countInEnd = start;
    this._startAt(pos, start);
    this.ticker.start();
    this._emit();
  }
  /** True while the count-in clicks are playing. */
  get countingIn() { return this.playing && engine.ctx && engine.ctx.currentTime < (this.countInEnd || 0); }

  _startAt(pos, ctxTime) {
    const p = this.getProject();
    this.anchors = [{ ctx: ctxTime, song: pos }];
    this.anchorLog.push({ ctx: ctxTime, song: pos });
    this.schedSong = pos;
    this.schedCtx = ctxTime;
    automationStart(engine.graph, p, T.secToBeat(p, pos), ctxTime);
    const loop = this.loopRange(p);
    const cut = loop && pos < loop.end ? loop.end : Infinity;
    for (const a of T.clipsActiveAt(p, pos)) this._play(a.track, a.clip, ctxTime, pos - a.start, cut - a.start);
    this._tick();
  }

  stop(returnTo) {
    if (!this.playing) { if (returnTo !== undefined) { this.stoppedAt = returnTo; this._emit(); } return; }
    const pos = this.positionSec;
    this.playing = false;
    this.ticker.stop();
    this._silence();
    this.stoppedAt = returnTo !== undefined ? returnTo : pos;
    this._emit();
  }

  toggle() { return this.playing ? this.stop() : this.play(); }

  seek(sec) {
    sec = Math.max(0, sec);
    if (this.playing) {
      this._silence();
      this.playFrom = sec;
      this._startAt(sec, engine.ctx.currentTime + START_DELAY);
    } else {
      this.stoppedAt = sec;
      if (engine.graph) automationStart(engine.graph, this.getProject(), T.secToBeat(this.getProject(), sec), engine.ctx.currentTime);
    }
    this._emit();
  }

  /** The arrangement changed while playing: re-schedule from where we are. */
  invalidate() {
    if (!this.playing) return;
    const pos = this._rawPos() + 0.03;
    this._silence();
    this._startAt(pos, engine.ctx.currentTime + 0.03);
  }

  /**
   * Audio clips were added, moved or removed while playing: stop and start only those, so everything else carries on
   * without a gap. For changes that touch nothing but audio clips (Blocks); anything else needs invalidate().
   */
  refresh() {
    if (!this.playing) return;
    const p = this.getProject(), now = engine.ctx.currentTime + 0.02;
    clearTimeout(this._refreshAgain);
    // The next pass of a loop may already be lined up: wait until it has begun, then sort things out.
    const last = this.anchors[this.anchors.length - 1];
    if (last && last.ctx > now) { this._refreshAgain = setTimeout(() => this.refresh(), (last.ctx - now) * 1000 + 30); return; }
    const want = new Map();
    for (const t of p.tracks) for (const c of T.audioClipsOf(t)) want.set(c.id, clipSig(t, c));
    const sounding = new Set();
    for (const inst of [...this.instances]) {
      if (want.get(inst.clipId) === inst.sig) sounding.add(inst.clipId);
      else { this._fadeOut(inst, now); this.instances.delete(inst); }
    }
    const pos = this._posAt(now), loop = this.loopRange(p), cut = loop && pos < loop.end ? loop.end : Infinity;
    for (const a of T.clipsActiveAt(p, pos)) if (!sounding.has(a.clip.id)) this._play(a.track, a.clip, now, pos - a.start, cut - a.start);
    // …and any that start in the stretch that is already scheduled
    for (const a of T.clipsStartingIn(p, pos, Math.min(this.schedSong, cut))) if (!sounding.has(a.clip.id)) this._play(a.track, a.clip, now + (a.start - pos), 0, cut - a.start);
  }

  setMetronome(on) { this.metronome = !!on; this.invalidateClicks(); this._emit(); }
  invalidateClicks() {
    if (!this.playing) return;
    for (const c of this.clicks) { try { c.stop(); } catch (e) {} }
    this.clicks.clear();
    // re-schedule the clicks for the window already covered
    if (this.metronome) {
      const p = this.getProject();
      const now = engine.ctx.currentTime + 0.01, pos = this._posAt(now);
      const end = pos + (this.schedCtx - now);
      this._clicks(p, pos, Math.min(end, this.loopRange(p)?.end ?? end), now);
    }
  }

  _fadeOut(inst, t) {
    try {
      inst.gain.gain.cancelScheduledValues(t);
      inst.gain.gain.setValueAtTime(inst.gain.gain.value, t);
      inst.gain.gain.linearRampToValueAtTime(0, t + 0.012);
      inst.stop(t + 0.015);
    } catch (e) {}
  }

  _silence() {
    const ctx = engine.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const inst of this.instances) this._fadeOut(inst, t);
    this.instances.clear();
    for (const c of this.clicks) { try { c.stop(); } catch (e) {} }
    this.clicks.clear();
    if (engine.instruments) engine.instruments.allOff(t);
  }

  async _preload(p) {
    const jobs = [];
    for (const t of p.tracks) for (const c of T.audioClipsOf(t)) if (c.sampleId) jobs.push(engine.getBuffer(c.sampleId, !!c.reverse).catch(e => console.warn(e)));
    jobs.push(engine.instruments.prepareAll().catch(e => console.warn(e)));
    await Promise.all(jobs);
  }

  _play(track, clip, when, rel, cutRel) {
    const p = this.getProject();
    const dest = engine.graph.input(track.id);
    if (!dest || !clip.sampleId) return;
    const key = clip.sampleId + (clip.reverse ? '|rev' : '');
    const buf = engine.resolved.get(key);
    const go = b => {
      if (!this.playing) return;
      const inst = playClip(engine.ctx, dest, clip, b, T.spb(p), when, rel, cutRel);
      if (inst) { inst.clipId = clip.id; inst.sig = clipSig(track, clip); this.instances.add(inst); inst.onended = () => this.instances.delete(inst); }
    };
    if (buf) go(buf);
    else engine.getBuffer(clip.sampleId, !!clip.reverse).then(go, e => console.warn(e));
  }

  _clicks(p, fromSong, toSong, ctxAtFrom) {
    const s = T.spb(p), bpb = T.beatsPerBar(p);
    for (const b of T.beatsIn(fromSong / s, toSong / s)) {
      const when = ctxAtFrom + (b * s - fromSong);
      this._click(when, b % bpb === 0);
    }
  }

  _click(when, accent, countIn = false) {
    const ctx = engine.ctx;
    if (when < ctx.currentTime) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    const sound = this.getSettings().metronomeSound || 'beep';
    if (sound === 'wood') { o.type = 'triangle'; o.frequency.value = accent ? 1250 : 900; }
    else if (sound === 'tick') { o.type = 'square'; o.frequency.value = accent ? 3000 : 2200; }
    else { o.type = 'sine'; o.frequency.value = accent ? 1600 : 1000; }
    const peak = (accent ? 0.9 : 0.55) * (sound === 'tick' ? 0.35 : 1);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.001);
    g.gain.exponentialRampToValueAtTime(0.001, when + (sound === 'tick' ? 0.02 : 0.05));
    o.connect(g); g.connect(engine.metroGain);
    o.start(when); o.stop(when + 0.06);
    if (!countIn) this.clicks.add(o);
    o.onended = () => { this.clicks.delete(o); try { g.disconnect(); } catch (e) {} };
  }

  _schedule(p, fromSong, toSong, ctxAtFrom, cutSong) {
    for (const a of T.clipsStartingIn(p, fromSong, toSong)) {
      this._play(a.track, a.clip, ctxAtFrom + (a.start - fromSong), 0, cutSong - a.start);
    }
    const s = T.spb(p);
    for (const track of p.tracks) {
      if (track.type !== 'instrument' || T.isFrozen(track)) continue;
      const inst = engine.instruments.get(track.id);
      if (!inst) continue;
      for (const ev of collectNoteEvents(track, fromSong / s, toSong / s, cutSong / s)) {
        inst.playNote(ctxAtFrom + (ev.beat * s - fromSong), ev.pitch, ev.vel, ev.dur * s);
      }
    }
    if (this.metronome) this._clicks(p, fromSong, toSong, ctxAtFrom);
    automationSchedule(engine.graph, p, fromSong / s, toSong / s, ctxAtFrom, s);
  }

  _tick() {
    if (!this.playing || !engine.ctx) return;
    const p = this.getProject();
    const ctx = engine.ctx;
    const horizon = ctx.currentTime + LOOKAHEAD;
    let guard = 0;
    while (this.schedCtx < horizon && guard++ < 32) {
      const loop = this.loopRange(p);
      const segEnd = loop && this.schedSong < loop.end - 1e-6 ? loop.end : Infinity;
      const chunkCtxEnd = Math.min(horizon, this.schedCtx + (segEnd - this.schedSong));
      const chunkSongEnd = this.schedSong + (chunkCtxEnd - this.schedCtx);
      this._schedule(p, this.schedSong, chunkSongEnd, this.schedCtx, segEnd);
      this.schedSong = chunkSongEnd;
      this.schedCtx = chunkCtxEnd;
      if (segEnd !== Infinity && this.schedSong >= segEnd - 1e-6) {
        this.schedSong = loop.start;
        this.anchors.push({ ctx: this.schedCtx, song: loop.start });
        this.anchorLog.push({ ctx: this.schedCtx, song: loop.start, wrap: true });
        if (this.anchorLog.length > 2000) this.anchorLog.splice(0, 1000);
        automationStart(engine.graph, p, T.secToBeat(p, loop.start), this.schedCtx);
        if (this.anchors.length > 8) this.anchors.splice(0, this.anchors.length - 8);
        for (const a of T.clipsActiveAt(p, loop.start)) this._play(a.track, a.clip, this.schedCtx, loop.start - a.start, loop.end - a.start);
      }
    }
    // Auto-stop at the end of the song when not looping.
    const loop = this.loopRange(p);
    const pos = this.positionSec;
    if (!this.holdOpen && !(loop && pos < loop.end)) { // holdOpen: keep going past the end while recording
      const end = T.beatToSec(p, T.songEndBeat(p));
      if (pos >= end + 0.05) this.stop(this.playFrom >= end - 0.01 ? 0 : this.playFrom);
    }
  }
}
