// 🎞️ Timelapse: while you paint, a small picture of the painting is saved every couple of seconds (at most
// 720 px, JPEG, kept on this device). Replay it, or save it as a video with the browser's MediaRecorder.
import { h, sheet, toast, row, toggle, segmented, confirmSheet, downloadBlob } from '../../tileset-creator/js/ui.js';
import { frameKeys, addFrame, getFrames, deleteFrames, clearFrames } from './storage.js';
import { thinFrames, timelapseFps, TIMELAPSE_MAX, TIMELAPSE_SIDE } from './formats.js';
import { fileBase } from './model.js';

const EVERY = 2000;    // at most one frame every 2 s of painting

export class TimelapseRecorder {
  constructor(painter, doc, settings) {
    this.painter = painter; this.doc = doc; this.settings = settings;
    this.keys = null; this.last = 0; this.timer = 0; this.busy = Promise.resolve(); this.dead = false;
    this.ready = frameKeys(doc.id).catch(() => []).then(k => { this.keys = k; if (!k.length && this.on) this.capture(); });
  }
  get on() { return this.settings.get('timelapse', true); }
  get count() { return this.keys ? this.keys.length : 0; }
  /** Call after every change to the painting. */
  changed() {
    if (!this.on || this.dead) return;
    if (this.timer) return;
    const wait = Math.max(300, EVERY - (Date.now() - this.last));
    this.timer = setTimeout(() => { this.timer = 0; this.capture(); }, wait);
  }
  capture() {
    if (this.dead || !this.keys) return this.busy;
    const p = this.painter;
    if (p.stroke || p.floating || p.adj) { this.timer = setTimeout(() => { this.timer = 0; this.capture(); }, 600); return this.busy; }
    this.last = Date.now();
    const k = Math.min(1, TIMELAPSE_SIDE / Math.max(this.doc.w, this.doc.h)), c = p.flatten(k, { paper: true });
    if (!this.doc.paper) { const g = c.getContext('2d'); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
    this.busy = this.busy.then(async () => {
      try {
        const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.8));
        if (!blob) return;
        const n = (this.keys.length ? this.keys[this.keys.length - 1] : -1) + 1;
        await addFrame(this.doc.id, n, blob); this.keys.push(n);
        if (this.keys.length > TIMELAPSE_MAX) {
          const keep = new Set(thinFrames(this.keys));
          const drop = this.keys.filter(x => !keep.has(x));
          this.keys = this.keys.filter(x => keep.has(x));
          await deleteFrames(this.doc.id, drop);
        }
      } catch (e) { console.warn('timelapse frame not saved', e); }
    });
    return this.busy;
  }
  /** Save a frame now if one is waiting (before replaying or leaving). */
  async flush() { await this.ready; if (this.timer) { clearTimeout(this.timer); this.timer = 0; this.capture(); } return this.busy; }
  async clear() { await this.flush(); await clearFrames(this.doc.id); this.keys = []; }
  /** Stop recording (a frame that was waiting is still saved). */
  destroy() { if (this.timer && this.keys) { clearTimeout(this.timer); this.timer = 0; this.capture(); } clearTimeout(this.timer); this.timer = 0; this.dead = true; }
}

const even = v => Math.max(2, Math.round(v / 2) * 2);

export async function openTimelapse(rec, settings) {
  await rec.flush();
  const blobs = await getFrames(rec.doc.id);
  const s = sheet({ title: 'Timelapse', wide: true, onClose: () => { stop(); } });
  if (!blobs.length) {
    s.body.append(h('p', {}, 'No timelapse yet.'), h('p', { class: 'hint' }, rec.on ? 'Paint something: a small picture is saved every couple of seconds while you work.' : 'Recording is off. Turn it on below, then paint.'),
      row('Record a timelapse', toggle(rec.on, v => { settings.set('timelapse', v); if (v) rec.changed(); }), 'Saved on this device only'));
    return s;
  }
  let seconds = settings.get('tlSeconds', 15), fps = timelapseFps(blobs.length, seconds), i = 0, playing = false, raf = 0, t0 = 0, i0 = 0;
  const first = await createImageBitmap(blobs[0]);
  const cv = h('canvas', { class: 'tl-view', width: first.width, height: first.height }), g = cv.getContext('2d');
  g.drawImage(first, 0, 0);
  const scrub = h('input', { type: 'range', class: 'slider', min: 0, max: blobs.length - 1, step: 1, value: 0, 'aria-label': 'Timelapse position' });
  const label = h('span', { class: 'val' });
  const playBtn = h('button', { class: 'btn' }, '▶ Play');
  let drawing = 0;
  async function show(n) {
    i = Math.max(0, Math.min(blobs.length - 1, n)); scrub.value = i; label.textContent = `${i + 1} / ${blobs.length}`;
    const my = ++drawing;
    try { const bmp = await createImageBitmap(blobs[i]); if (my === drawing) { g.drawImage(bmp, 0, 0, cv.width, cv.height); } bmp.close && bmp.close(); } catch (e) { /* skip a damaged frame */ }
  }
  function tick(now) {
    if (!playing) return;
    const n = i0 + Math.floor((now - t0) / 1000 * fps);
    if (n >= blobs.length) { stop(); show(blobs.length - 1); return; }
    if (n !== i) show(n);
    raf = requestAnimationFrame(tick);
  }
  function play() { if (i >= blobs.length - 1) i = 0; playing = true; t0 = performance.now(); i0 = i; playBtn.textContent = '⏸ Pause'; raf = requestAnimationFrame(tick); }
  function stop() { playing = false; cancelAnimationFrame(raf); playBtn.textContent = '▶ Play'; }
  playBtn.onclick = () => (playing ? stop() : play());
  scrub.oninput = () => { stop(); show(+scrub.value); };
  const lenHint = h('p', { class: 'hint' });
  const updateLen = () => { fps = timelapseFps(blobs.length, seconds); lenHint.textContent = `${blobs.length} pictures · plays at ${fps} a second (about ${Math.max(1, Math.round(blobs.length / fps))} s)`; };
  const videoBtn = h('button', { class: 'btn ghost' }, '🎞️ Save as a video');
  videoBtn.onclick = async () => {
    stop(); videoBtn.disabled = true; const old = videoBtn.textContent;
    try {
      const out = await recordTimelapse(blobs, { fps, w: cv.width, h: cv.height, onProgress: k => { videoBtn.textContent = `Recording… ${Math.round(k * 100)}%`; } });
      downloadBlob(out.blob, `${fileBase(rec.doc.name)}-timelapse.${out.ext}`);
      toast('Video saved', { type: 'ok' });
    } catch (e) { toast(e.message || String(e), { type: 'error', ms: 6000 }); }
    finally { videoBtn.disabled = false; videoBtn.textContent = old; }
  };
  const delBtn = h('button', { class: 'btn ghost danger' }, '🗑️ Delete the timelapse');
  delBtn.onclick = async () => {
    if (!(await confirmSheet({ title: 'Delete the timelapse?', message: 'The pictures saved while you painted are deleted (the painting is not changed). Recording starts again from now.', confirmLabel: 'Delete', danger: true }))) return;
    await rec.clear(); s.close(); toast('Timelapse deleted');
  };
  s.body.append(
    h('div', { class: 'tl-wrap' }, cv),
    h('div', { class: 'tl-controls' }, playBtn, scrub, label),
    row('Length', segmented([{ value: 10, label: '10 s' }, { value: 15, label: '15 s' }, { value: 30, label: '30 s' }, { value: 60, label: '1 min' }], seconds, v => { seconds = v; settings.set('tlSeconds', v); updateLen(); }, 'Length')),
    lenHint,
    h('div', { class: 'export-grid' }, videoBtn, delBtn),
    row('Record a timelapse', toggle(rec.on, v => settings.set('timelapse', v)), 'Saved on this device only, not in exported files'));
  updateLen(); show(0);
  return s;
}

/** Record the frames into a video (real time). Returns { blob, ext }. */
export async function recordTimelapse(blobs, { fps = 15, w, h, onProgress, durations = null, holdEnd = 2000 } = {}) {
  const { canRecordVideo, videoFormat } = await import('../../storyboard/js/video.js');
  if (!canRecordVideo()) throw new Error('This browser can\'t record video. Try Chrome, Edge or a recent Safari.');
  const fmt = videoFormat();
  if (!fmt) throw new Error('This browser can\'t make video files.');
  const k = Math.min(1, 1080 / Math.min(w, h)) * Math.max(1, 480 / Math.min(w, h));
  const cv = document.createElement('canvas'); cv.width = even(w * k); cv.height = even(h * k);
  Object.assign(cv.style, { position: 'fixed', left: '-10000px', top: '0', width: '2px', height: '2px' });
  document.body.append(cv);
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
  const draw = async b => { const bmp = await createImageBitmap(b); g.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close && bmp.close(); };
  await draw(blobs[0]);
  const stream = cv.captureStream(fps);
  const chunks = [], mr = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: 6_000_000 });
  mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise(res => { mr.onstop = res; });
  mr.start(250);
  try {
    // each frame shows for 1/fps s, or its own time (animations with held frames)
    const step = 1000 / fps, start = performance.now();
    let at = 0;
    for (let n = 0; n < blobs.length; n++) {
      await draw(blobs[n]);
      onProgress && onProgress(n / blobs.length);
      at += durations ? durations[n] : step;
      const wait = start + at - performance.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
    }
    if (holdEnd > 0) await new Promise(r => setTimeout(r, holdEnd)); // hold the finished painting (timelapse)
  } finally { mr.stop(); await stopped; stream.getTracks().forEach(t => t.stop()); cv.remove(); }
  return { blob: new Blob(chunks, { type: fmt.mime.split(';')[0] }), ext: fmt.ext };
}
