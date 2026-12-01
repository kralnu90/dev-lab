// 🎞️ Video: records the animatic (pictures, camera moves, fades, burnt-in subtitles, sounds and music) with
// the browser's own MediaRecorder. It plays in real time while recording, so a 30 s board takes ~30 s.
// A branching board is recorded along the first choice at every choice point (said in the export sheet).
import { aspectOf, totalDuration, routeFrom, routeBoard } from './model.js';
import { panelImages, makeCanvas } from './render.js';
import { drawAnimaticFrame, drawCaptions } from './animatic.js';
import { AnimaticAudio, audioContext } from './audio.js';

export function canRecordVideo() {
  return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

/** The best format this browser can record: MP4 where possible (plays everywhere), else WebM. */
export function videoFormat() {
  const list = [
    // H.264 MP4 plays everywhere (phones, editors, social sites); otherwise WebM. A plain "video/mp4" can mean
    // VP9 inside MP4 in some browsers, which fewer players open, so it only comes last.
    ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1,mp4a', 'mp4'], ['video/mp4;codecs=avc1,opus', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm'], ['video/mp4', 'mp4'],
  ];
  for (const [mime, ext] of list) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}

/** Video size: the short side 720 px (720p), keeping the board's shape; even numbers for the encoders. */
export function videoSize(aspect) {
  const a = aspectOf(aspect), k = 720 / Math.min(a.w, a.h);
  const even = v => Math.round(v / 2) * 2;
  return { w: even(a.w * k), h: even(a.h * k) };
}

/**
 * Record the board. Returns { blob, ext, duration }.
 * opts: subs ('dialogue' | 'all' | 'off'), vols { musicVol, sfxVol }, onProgress(0..1), signal (AbortSignal).
 */
export async function recordVideo(board, { subs = 'dialogue', vols = {}, onProgress, signal } = {}) {
  if (!canRecordVideo()) throw new Error('This browser can\'t record video. Try Chrome, Edge or a recent Safari.');
  const fmt = videoFormat();
  if (!fmt) throw new Error('This browser can\'t make video files.');
  const { route } = routeFrom(board, 0, [], { auto: true });
  const vb = routeBoard(board, route);
  const total = totalDuration(vb);
  const { w, h } = videoSize(board.aspect);
  const canvas = makeCanvas(w, h), g = canvas.getContext('2d');
  // The canvas has to be in the page for some browsers to keep producing frames; keep it out of sight.
  Object.assign(canvas.style, { position: 'fixed', left: '-10000px', top: '0', width: '2px', height: '2px' });
  document.body.append(canvas);
  const imgs = new Map();
  await Promise.all(vb.panels.filter((p, i) => vb.panels.indexOf(p) === i).map(async p => imgs.set(p, await panelImages(p))));
  const imgsOf = p => imgs.get(p);

  const stream = canvas.captureStream(30);
  const ctx = audioContext();
  const dest = ctx.createMediaStreamDestination();
  const sound = new AnimaticAudio(vb, { ...vols, destination: dest });
  await sound.load();
  // A silent source keeps the audio track running for the whole video (not only while a sound plays).
  let hum = null;
  if (sound.hasSound) {
    hum = ctx.createConstantSource(); hum.offset.value = 0; hum.connect(dest); hum.start();
    for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
  }

  const frame = t => {
    const info = drawAnimaticFrame(g, vb, imgsOf, Math.min(t, total), w, h, { subs });
    if (subs !== 'off') drawCaptions(g, board, info, w, h);
  };
  frame(0);

  const rec = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((res, rej) => { rec.onstop = res; rec.onerror = e => rej(e.error || new Error('Recording failed')); });

  let aborted = false, raf = 0, timer = 0;
  const cleanup = () => { cancelAnimationFrame(raf); clearInterval(timer); sound.stop(); if (hum) { try { hum.stop(); hum.disconnect(); } catch (e) { /* ignore */ } } canvas.remove(); stream.getTracks().forEach(tr => tr.stop()); };
  try {
    rec.start(250);
    let t0 = performance.now();
    if (sound.hasSound) sound.start(0);
    await new Promise((resolve, reject) => {
      const tick = () => {
        if (signal && signal.aborted) { aborted = true; resolve(); return; }
        const t = sound.hasSound ? sound.now() : (performance.now() - t0) / 1000;
        frame(t);
        onProgress && onProgress(Math.min(1, t / total));
        if (t >= total + 0.25) { resolve(); return; } // a short hold on the last frame
        raf = requestAnimationFrame(tick);
      };
      // If the tab is hidden, animation frames stop: keep drawing on a timer instead.
      timer = setInterval(() => { if (document.hidden) tick(); }, 100);
      raf = requestAnimationFrame(tick);
      if (signal) signal.addEventListener('abort', () => { aborted = true; resolve(); }, { once: true });
      void reject;
    });
    clearInterval(timer); cancelAnimationFrame(raf);
    rec.stop();
    await stopped;
  } finally { cleanup(); }
  if (aborted) return null;
  return { blob: new Blob(chunks, { type: fmt.mime.split(';')[0] }), ext: fmt.ext, duration: total };
}
