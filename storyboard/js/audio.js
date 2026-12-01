// Sound for the animatic: panel sounds and the music bed, scheduled with Web Audio so they stay in time with
// the pictures. The audio clock drives playback while sound is on.
import { soundEvents, soundsFrom, musicLevel, totalDuration, dbToGain } from './model.js';

let ctx = null;
export function audioContext() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

const decoded = new WeakMap(); // Blob → Promise<AudioBuffer>
function bufferOf(blob) {
  let p = decoded.get(blob);
  if (!p) {
    p = blob.arrayBuffer().then(b => audioContext().decodeAudioData(b)).catch(e => { console.warn('Sound could not be decoded', e); return null; });
    decoded.set(blob, p);
  }
  return p;
}

export class AnimaticAudio {
  constructor(board, { musicVol = 0.7, sfxVol = 0.9, destination = null } = {}) {
    this.board = board; this.musicVol = musicVol; this.sfxVol = sfxVol; this.destination = destination; // destination: e.g. a recorder's stream
    this.events = soundEvents(board);
    this.total = totalDuration(board);
    this.playing = []; this.music = null; this.buffers = new Map(); this.failed = 0;
  }
  get hasSound() { return this.events.length > 0 || !!this.board.music; }
  async load() {
    const blobs = new Set(this.events.map(e => e.ref.blob));
    if (this.board.music) blobs.add(this.board.music.ref.blob);
    await Promise.all([...blobs].map(async b => { const buf = await bufferOf(b); if (buf) this.buffers.set(b, buf); else this.failed++; }));
  }
  /** Start everything that should be heard from board time t. Returns the context time that equals t. */
  start(t) {
    this.stop();
    const c = audioContext();
    const t0 = c.currentTime + 0.03; // a hair of lead time so the first sound isn't clipped
    const out = c.createGain(); out.connect(this.destination || c.destination); this.out = out;
    for (const { ev, when, offset } of soundsFrom(this.events, t)) {
      const buf = this.buffers.get(ev.ref.blob); if (!buf || offset >= buf.duration) continue;
      const src = c.createBufferSource(), g = c.createGain();
      src.buffer = buf; g.gain.value = ev.gain * this.sfxVol;
      src.connect(g).connect(out);
      src.start(t0 + when, offset);
      this.playing.push(src);
    }
    const m = this.board.music, mb = m && this.buffers.get(m.ref.blob);
    if (mb && t < this.total) {
      const src = c.createBufferSource(), g = c.createGain();
      src.buffer = mb; src.loop = true;
      const base = dbToGain(m.gainDb) * this.musicVol;
      // Level now, then the fade-out at the end, as gain automation.
      g.gain.setValueAtTime(base * musicLevel(this.board, t), t0);
      const fadeStart = this.total - Math.min(1.5, this.total / 3);
      if (m.fadeOut && fadeStart > t) g.gain.setValueAtTime(base, t0 + (fadeStart - t));
      g.gain.linearRampToValueAtTime(m.fadeOut ? 0 : base, t0 + (this.total - t));
      src.connect(g).connect(out);
      src.start(t0, t % mb.duration);
      src.stop(t0 + (this.total - t) + 0.05);
      this.playing.push(src);
    }
    this.t0 = t0; this.tStart = t;
    return t0;
  }
  /** Board time from the audio clock (only while started). */
  now() { return this.tStart + Math.max(0, audioContext().currentTime - this.t0); }
  stop() {
    for (const s of this.playing) { try { s.stop(); } catch (e) { /* already stopped */ } }
    this.playing = [];
    if (this.out) { try { this.out.disconnect(); } catch (e) { /* ignore */ } this.out = null; }
  }
}
