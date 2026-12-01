// Playback through Web Audio, at the lab's preview volume. One sound at a time.
let ctx = null, current = null;

export function audioContext() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

const previewVolume = () => { try { return KDL.getSettings().previewVolume; } catch (e) { return 0.8; } };

/**
 * Play rendered audio ({ channels, sampleRate }). Returns { duration }.
 * loop: repeat seamlessly until stopped · offset: start this many seconds in (to carry on after an edit).
 */
export function play(audio, { onEnd, loop = false, offset = 0 } = {}) {
  stop();
  const c = audioContext();
  const n = Math.max(1, audio.channels[0].length);
  const buf = c.createBuffer(audio.channels.length, n, audio.sampleRate);
  audio.channels.forEach((ch, i) => buf.copyToChannel(ch, i));
  const src = c.createBufferSource(), g = c.createGain();
  src.buffer = buf; g.gain.value = previewVolume();
  src.connect(g).connect(c.destination);
  src.loop = loop;
  const off = Math.max(0, Math.min(buf.duration - 1e-4, offset || 0));
  const me = { src, start: c.currentTime - off, duration: buf.duration, loop };
  src.onended = () => { if (current === me) { current = null; onEnd && onEnd(); } };
  src.start(0, off);
  current = me;
  return me;
}

export function stop() {
  if (!current) return;
  const s = current.src; current = null;
  try { s.stop(); } catch (e) { /* already stopped */ }
}

/** 0..1 through the playing sound, or null. */
export function progress() {
  if (!current || !ctx) return null;
  const t = (ctx.currentTime - current.start) / current.duration;
  if (current.loop) return ((t % 1) + 1) % 1;
  return t >= 0 && t <= 1 ? t : null;
}
export const isPlaying = () => !!current;

/** Decode an audio file (WAV, MP3, OGG, M4A …) without needing a tap first. */
export async function decodeFile(file) {
  const bytes = await file.arrayBuffer();
  const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
  let buf;
  try { buf = await off.decodeAudioData(bytes); }
  catch (e) { throw new Error(`${file.name}: this browser can't read that audio file`); }
  return { channels: Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i).slice()), sampleRate: buf.sampleRate };
}
