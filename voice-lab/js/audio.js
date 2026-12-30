// Playing sounds: one player for the whole tool, with instant, click-free switching between the original and the
// processed voice at the same word, and decoding of imported files.
let ctx = null;
export function audioContext() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
const volume = () => { const v = KDL.getSettings().previewVolume; return v == null ? 0.8 : v; };

/**
 * Two versions of one take, A (original) and B (processed), lined up by their place in the recording.
 * Times in and out are seconds in the original recording.
 */
export class Player {
  constructor({ onTick, onState } = {}) { this.tracks = {}; this.mode = 'B'; this.loop = false; this.pos = 0; this.playing = false; this.onTick = onTick; this.onState = onState; this.node = null; }
  /** which: 'A' | 'B'. info: { start, tempo, gain }: where in the recording it starts, how fast it runs. */
  set(which, channels, sampleRate, info = {}) {
    const c = audioContext(), b = c.createBuffer(channels.length, Math.max(1, channels[0].length), sampleRate);
    channels.forEach((x, i) => b.copyToChannel(x, i));
    const now = this.time();
    this.tracks[which] = { buffer: b, start: info.start || 0, tempo: info.tempo || 1, gain: info.gain == null ? 1 : info.gain };
    if (this.playing && this.mode === which) { this.pos = now; this._start(); }
  }
  has(which) { return !!this.tracks[which]; }
  _toBuf(t, src) { return (src - t.start) / t.tempo; }
  time() {
    if (!this.playing || !this.node) return this.pos;
    const t = this.node.track, d = t.buffer.duration; let q = this.node.offset + Math.max(0, ctx.currentTime - this.node.at);
    q = this.loop ? q % d : Math.min(q, d);
    return t.start + q * t.tempo;
  }
  _stopNode(fade = 0.012) {
    const n = this.node; if (!n) return; this.node = null; n.src.onended = null;
    const t = ctx.currentTime; n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(n.g.gain.value, t); n.g.gain.linearRampToValueAtTime(0, t + fade);
    try { n.src.stop(t + fade + 0.005); } catch (e) { /* already stopped */ }
  }
  _start() {
    const t = this.tracks[this.mode] || this.tracks.B || this.tracks.A; if (!t) return false;
    const c = audioContext(); this._stopNode();
    let off = this._toBuf(t, this.pos); if (!(off >= 0) || off >= t.buffer.duration - 0.02) off = 0;
    const src = c.createBufferSource(), g = c.createGain(), at = c.currentTime, v = volume() * t.gain;
    src.buffer = t.buffer; src.loop = this.loop; src.connect(g); g.connect(c.destination);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.012);
    src.start(at, off);
    const node = this.node = { src, g, at, offset: off, track: t };
    src.onended = () => { if (this.node === node) { this.node = null; this.playing = false; this.pos = t.start; this.onState && this.onState(false); this.onTick && this.onTick(this.pos); } };
    return true;
  }
  play(from) {
    if (from != null) this.pos = from;
    if (current && current !== this) current.pause(); current = this;
    if (!this._start()) return; this.playing = true; this.onState && this.onState(true); this._tick();
  }
  pause() { if (!this.playing) return; this.pos = this.time(); this._stopNode(); this.playing = false; this.onState && this.onState(false); }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  seek(src) { this.pos = src; if (this.playing) this._start(); this.onTick && this.onTick(src); }
  setMode(m) { if (m === this.mode) return; const now = this.time(); this.mode = m; if (this.playing) { this.pos = now; this._start(); } }
  setLoop(v) { const now = this.time(); this.loop = v; if (this.playing) { this.pos = now; this._start(); } }
  _tick() { if (!this.playing) return; this.onTick && this.onTick(this.time()); requestAnimationFrame(() => this._tick()); }
  destroy() { this.pause(); this.tracks = {}; this.onTick = this.onState = null; if (current === this) current = null; }
}
let current = null;
export function stopAll() { if (current) current.pause(); }
let shot = null;
/** Play something once. Returns a function that stops it. onEnd is called when it stops for any reason. */
export function playOnce(channels, sampleRate, { gain = 1, onEnd } = {}) {
  if (shot) shot.pause();
  const p = shot = new Player({ onState: on => { if (!on) { onEnd && onEnd(); } } });
  p.set('B', channels, sampleRate, { gain }); p.play(0);
  return () => p.pause();
}

/** Loudness-ish match, so A/B compares the voice and not the volume: gain that brings `x` to `targetRms`. */
export function matchGain(x, like) {
  const lv = c => { let s = 0, n = 0; const w = 1024; const all = []; for (let i = 0; i + w <= c.length; i += w) { let e = 0; for (let k = 0; k < w; k++) e += c[i + k] * c[i + k]; all.push(e / w); } const top = Math.max(0, ...all); for (const e of all) if (e > top * 0.03) { s += e; n++; } return Math.sqrt(s / Math.max(1, n)); };
  let pk = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; }
  const a = lv(x), b = lv(like); if (!(a > 1e-6) || !(b > 1e-6)) return 1;
  return Math.min(b / a, pk > 0 ? 0.98 / pk : 1, 60);
}

/** Decode an audio file the browser understands → { channels: [mono], rate }. */
export async function decodeFile(file) {
  const buf = await file.arrayBuffer();
  if (!buf.byteLength) throw Object.assign(new Error(`${file.name || 'That file'} is empty.`), { why: 'is empty' });
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext, off = new Off(1, 1, 48000);
  let b;
  try { b = await new Promise((res, rej) => { const p = off.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }); }
  catch (e) { throw Object.assign(new Error(`This browser can't read ${file.name || 'that file'}. Try a WAV or MP3.`), { why: 'is not a sound this browser can read. Ask for WAV or MP3' }); }
  const x = new Float32Array(b.length);
  for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / b.numberOfChannels; }
  return { channels: [x], rate: b.sampleRate };
}
/** Little waveform: min,max pairs, `n` columns, two decimals (small enough to save with the project). */
export function peaksOf(x, n = 160) {
  const out = [], w = x.length / n;
  for (let i = 0; i < n; i++) { let lo = 0, hi = 0; for (let k = Math.floor(i * w); k < Math.min(x.length, Math.floor((i + 1) * w)); k++) { if (x[k] < lo) lo = x[k]; if (x[k] > hi) hi = x[k]; } out.push(Math.round(lo * 100) / 100, Math.round(hi * 100) / 100); }
  return out;
}
