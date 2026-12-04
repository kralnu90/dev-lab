// Animation (v0.19): every layer is a frame (bottom first), like a flip book. A timeline strip under the
// canvas shows the frames; onion skins show the frames before (red) and after (green) faintly while you
// draw; the bottom / top layer can stay on every frame (a background and foreground). Play it back at
// 1–60 frames a second, hold a frame for longer, loop, ping-pong or play once.
// Exports: animated GIF, sprite sheet (PNG + JSON for game engines), every frame as a PNG (zip), video.
import { h, sheet, toast, segmented, row, toggle, menuSheet, downloadBlob } from '../../tileset-creator/js/ui.js';
import { makeZip } from '../../audio-lab/js/util/zip.js';
import { newLayer, maxLayersFor, fileBase } from './model.js';
import { defaultAnim, frameLayers, heldLayers, playOrder, frameTimes, gifDelays, onionFrames, sheetGrid, FPS_CHOICES, LOOPS } from './assist.js';
import { writeGIF, medianCut, samplePixels } from './formats.js';
import { recordTimelapse } from './timelapse.js';

const ONION_BEFORE = '#e5484d', ONION_AFTER = '#30a46c';
const canvasToBlob = (c, type = 'image/png') => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not make the picture'))), type, 0.92));

/**
 * The timeline. ed: { doc, painter, structural, setActive, afterChange, panel, touch, settings, setPlayImage,
 * redraw }. Returns { el, apply, update, stop, playing, next, prev, frameId }.
 */
export function createTimeline(ed) {
  const { doc, painter } = ed;
  let cur = null, timer = 0, playing = false, frames = [];
  const strip = h('div', { class: 'tl-frames', role: 'listbox', 'aria-label': 'Frames' });
  const playBtn = h('button', { class: 'icon-btn tl-play', 'aria-label': 'Play the animation', title: 'Play (Enter)' }, '▶');
  const addBtn = h('button', { class: 'icon-btn', 'aria-label': 'Add a frame after this one', title: 'New frame' }, '＋');
  const setBtn = h('button', { class: 'icon-btn', 'aria-label': 'Animation settings', title: 'Animation settings' }, '⚙️');
  const info = h('span', { class: 'tl-info' });
  const el = h('div', { class: 'timeline hidden' }, playBtn, strip, addBtn, setBtn, info);
  playBtn.onclick = () => (playing ? stop() : play());
  addBtn.onclick = () => addFrame(false);
  setBtn.onclick = () => openSettings();

  const on = () => !!(doc.anim && doc.anim.on);
  const thumbs = new Map();
  function thumb(id) {
    let c = thumbs.get(id);
    const k = Math.min(56 / doc.w, 40 / doc.h), w = Math.max(1, Math.round(doc.w * k)), hh = Math.max(1, Math.round(doc.h * k));
    if (!c) { c = h('canvas', { class: 'tl-thumb' }); thumbs.set(id, c); }
    c.width = w; c.height = hh;
    const g = c.getContext('2d'); g.clearRect(0, 0, w, hh);
    if (doc.paper) { g.fillStyle = doc.paper; g.fillRect(0, 0, w, hh); }
    g.imageSmoothingQuality = 'high'; g.drawImage(painter.canvasOf(id), 0, 0, w, hh);
    return c;
  }

  /** Work out which frame shows, hide the others, make onion skins; call after any layer or setting change. */
  function apply() {
    if (!on()) {
      el.classList.add('hidden');
      if (painter.animHide || painter.onion.length) { painter.animHide = null; painter.onion = []; painter.rebuild(); }
      return;
    }
    el.classList.remove('hidden');
    frames = frameLayers(doc.layers, doc.anim);
    if (frames.some(f => f.id === doc.active)) cur = doc.active;
    else if (!frames.some(f => f.id === cur)) cur = frames.length ? frames[frames.length - 1].id : null;
    painter.animHide = new Set(frames.filter(f => f.id !== cur).map(f => f.id));
    const i = frames.findIndex(f => f.id === cur);
    painter.setOnion(doc.active === cur && !playing ? onionFrames(frames.length, i, doc.anim).map(o => ({ id: frames[o.index].id, color: o.side < 0 ? ONION_BEFORE : ONION_AFTER, alpha: o.alpha })) : []);
    painter.rebuild();
    update();
  }
  function update() {
    if (!on()) return;
    const held = heldLayers(doc.layers, doc.anim).map(l => l.name);
    strip.replaceChildren(...frames.map((f, i) => {
      const hold = doc.anim.holds[f.id] || 1, isCur = f.id === cur;
      return h('button', { class: 'tl-frame' + (isCur ? ' on' : ''), role: 'option', 'aria-selected': String(isCur), 'aria-label': `Frame ${i + 1}${hold > 1 ? `, held for ${hold}` : ''}`, onclick: () => (isCur ? frameMenu(f, i) : goTo(f.id)) },
        thumb(f.id), h('span', { class: 'tl-num' }, String(i + 1)), hold > 1 ? h('span', { class: 'tl-hold' }, '×' + hold) : null);
    }));
    const n = frames.length, ms = frameTimes(frames.map(f => f.id), doc.anim).reduce((a, b) => a + b.ms, 0);
    info.textContent = `${n} frame${n === 1 ? '' : 's'} · ${doc.anim.fps} fps · ${(ms / 1000).toFixed(1)} s${held.length ? ' · stays: ' + held.join(', ') : ''}`;
    const sel = strip.querySelector('.tl-frame.on');
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function goTo(id) { if (playing) stop(); cur = id; ed.setActive(id); }
  function step(d) {
    if (!on() || !frames.length) return;
    const i = Math.max(0, frames.findIndex(f => f.id === cur));
    goTo(frames[(i + d + frames.length) % frames.length].id);
  }

  function addFrame(copy) {
    if (doc.layers.length >= maxLayersFor(doc.w, doc.h)) { toast(`No room for another frame: this painting can have ${maxLayersFor(doc.w, doc.h)} layers`, { type: 'warn', ms: 5000 }); return; }
    const base = doc.layers.find(l => l.id === cur);
    const at = base ? doc.layers.indexOf(base) + 1 : doc.layers.length - (doc.anim.fg && doc.layers.length > 1 ? 1 : 0);
    const l = newLayer(`Frame ${frames.length + 1}`);
    if (copy && base) { painter.canvasOf(l.id).getContext('2d').drawImage(painter.canvasOf(base.id), 0, 0); painter.dirtyLayers.add(l.id); Object.assign(l, { opacity: base.opacity, blend: base.blend }); }
    ed.structural(copy ? 'Copy frame' : 'New frame', () => { doc.layers.splice(at, 0, l); doc.active = l.id; });
    cur = l.id; apply();
  }
  function frameMenu(f, i) {
    menuSheet(`Frame ${i + 1}`, [
      { icon: '⧉', label: 'Copy this frame', hint: 'A new frame after it with the same drawing', action: () => addFrame(true) },
      { icon: '⏱️', label: 'Hold this frame', hint: `Shows for ${doc.anim.holds[f.id] || 1} frame${(doc.anim.holds[f.id] || 1) > 1 ? 's' : ''} now`, action: () => holdSheet(f) },
      { icon: '◀', label: 'Move earlier', disabled: i === 0, action: () => moveFrame(f, -1) },
      { icon: '▶', label: 'Move later', disabled: i === frames.length - 1, action: () => moveFrame(f, 1) },
      { separator: true },
      { icon: '🗑️', label: 'Delete this frame', danger: true, disabled: doc.layers.length <= 1, action: () => {
        const at = doc.layers.indexOf(f);
        ed.structural('Delete frame', () => { doc.layers.splice(at, 1); delete doc.anim.holds[f.id]; doc.active = doc.layers[Math.max(0, at - 1)].id; });
        apply();
      } },
    ]);
  }
  function moveFrame(f, d) {
    const a = frames.indexOf(f), b = a + d; if (b < 0 || b >= frames.length) return;
    const ia = doc.layers.indexOf(f), ib = doc.layers.indexOf(frames[b]);
    ed.structural('Move frame', () => { doc.layers.splice(ia, 1); doc.layers.splice(ib, 0, f); });
    apply();
  }
  function holdSheet(f) {
    const s = sheet({ title: 'Hold this frame' });
    s.body.append(h('p', {}, 'How many frames it stays on screen for (a pause, or a slower part).'),
      segmented([1, 2, 3, 4, 6, 8, 12].map(n => ({ value: n, label: '×' + n })), doc.anim.holds[f.id] || 1, v => { if (v > 1) doc.anim.holds[f.id] = v; else delete doc.anim.holds[f.id]; ed.touch(); update(); }, 'Hold'));
  }

  /* playback: frames are pre-drawn (at screen-ish size) so they play smoothly */
  function play() {
    if (!on() || !frames.length) return;
    playing = true; playBtn.textContent = '⏸'; playBtn.setAttribute('aria-label', 'Pause');
    painter.onion = []; painter.rebuild();
    const k = Math.min(1, 1280 / Math.max(doc.w, doc.h));
    const held = heldLayers(doc.layers, doc.anim).map(l => l.id);
    const pics = new Map(frames.map(f => [f.id, painter.frameImage(f.id, held, k)]));
    const order = frameTimes(playOrder(frames, doc.anim.loop), doc.anim);
    let n = 0;
    const tick = () => {
      if (!playing) return;
      if (n >= order.length) { if (doc.anim.loop === 'once') { stop(); return; } n = 0; }
      const fr = order[n++];
      ed.setPlayImage(pics.get(fr.id)); markPlaying(fr.id);
      timer = setTimeout(tick, fr.ms);
    };
    tick();
  }
  function markPlaying(id) { strip.querySelectorAll('.tl-frame').forEach((b, i) => b.classList.toggle('playing', frames[i] && frames[i].id === id)); }
  function stop() {
    if (!playing) return;
    playing = false; clearTimeout(timer); playBtn.textContent = '▶'; playBtn.setAttribute('aria-label', 'Play the animation');
    ed.setPlayImage(null); markPlaying(null); apply();
  }

  function openSettings() {
    const a = doc.anim, s = sheet({ title: '🎬 Animation' });
    const set = (k, v) => { a[k] = v; ed.touch(); apply(); };
    const strength = h('input', { type: 'range', class: 'slider', min: 5, max: 100, step: 5, value: Math.round(a.onionOpacity * 100), 'aria-label': 'Onion skin strength' });
    strength.oninput = () => set('onionOpacity', +strength.value / 100);
    s.body.append(
      h('p', { class: 'hint' }, 'Each layer is one frame, from the bottom up. Tap a frame below the canvas to draw on it; tap it again for copy, hold, move and delete.'),
      row('Speed', segmented(FPS_CHOICES.map(f => ({ value: f, label: String(f) })), a.fps, v => set('fps', v), 'Frames a second'), 'Frames a second'),
      row('Onion skins', segmented([0, 1, 2, 3].map(n => ({ value: n, label: n ? String(n) : 'Off' })), a.onion, v => set('onion', v), 'Onion skins'), 'Frames shown faintly each side (red before, green after)'),
      h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, 'Onion strength'), strength, h('span', { class: 'val' }, '')),
      row('Plays', segmented(LOOPS.map(l => ({ value: l.id, label: l.label })), a.loop, v => set('loop', v), 'Loop style')),
      row('Background stays', toggle(a.bg, v => set('bg', v)), 'The bottom layer shows on every frame'),
      row('Foreground stays', toggle(a.fg, v => set('fg', v)), 'The top layer shows on every frame'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost', onclick: () => { s.close(); stop(); a.on = false; ed.touch(); apply(); ed.afterAnimToggle(); toast('Animation off: every layer shows again'); } }, 'Turn animation off'),
        h('button', { class: 'btn', onclick: () => { s.close(); openAnimExport(painter, doc, ed.settings, { onFlush: ed.flush }); } }, '⤓ Export animation')));
    return s;
  }

  return { el, apply, update, stop, play, step, addFrame, openSettings, get playing() { return playing; }, get frameId() { return cur; }, get frames() { return frames.map(f => f.id); } };
}

/** Turn animation on for a painting (first time: sensible settings). */
export function startAnimation(doc) {
  if (!doc.anim) doc.anim = defaultAnim();
  doc.anim.on = true;
  return doc.anim;
}

/* ---------------------------------------------------------------- exports */

/** The frames as pictures at `scale`, in play order, with how long each shows. */
function renderFrames(painter, doc, scale, { paper = true } = {}) {
  const frames = frameLayers(doc.layers, doc.anim), held = heldLayers(doc.layers, doc.anim).map(l => l.id);
  const pics = new Map(frames.map(f => [f.id, painter.frameImage(f.id, held, scale, { paper })]));
  const order = frameTimes(playOrder(frames, doc.anim.loop), doc.anim);
  return { frames, pics, order };
}
const rgbaOf = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;

export async function animGif(painter, doc, { scale = 1, dither = true } = {}) {
  const transparent = !doc.paper;
  const { pics, order } = renderFrames(painter, doc, scale);
  const c0 = pics.values().next().value, w = c0.width, h = c0.height;
  const data = new Map([...pics].map(([id, c]) => [id, rgbaOf(c)]));
  const palette = medianCut(samplePixels([...data.values()]), transparent ? 255 : 256);
  const delays = gifDelays(order.map(o => o.ms));
  const bytes = writeGIF({ w, h, palette, transparent, loop: doc.anim.loop !== 'once', dither, frames: order.map((o, i) => ({ rgba: data.get(o.id), delay: delays[i] })) });
  return new Blob([bytes], { type: 'image/gif' });
}
export async function animSheet(painter, doc, { scale = 1 } = {}) {
  const { frames, pics } = renderFrames(painter, doc, scale);
  const c0 = pics.get(frames[0].id), fw = c0.width, fh = c0.height, grid = sheetGrid(frames.length, fw, fh);
  const out = document.createElement('canvas'); out.width = grid.w; out.height = grid.h;
  const g = out.getContext('2d');
  frames.forEach((f, i) => g.drawImage(pics.get(f.id), grid.cells[i].x, grid.cells[i].y));
  const base = 1000 / doc.anim.fps;
  const json = {
    image: fileBase(doc.name) + '-sheet.png', frameWidth: fw, frameHeight: fh, columns: grid.cols, rows: grid.rows, fps: doc.anim.fps, loop: doc.anim.loop,
    frames: frames.map((f, i) => ({ name: f.name, ...grid.cells[i], duration: Math.round(base * (doc.anim.holds[f.id] || 1)) })),
    made: 'Kralnu Dev Lab – Studio Art',
  };
  return makeZip([
    { name: json.image, data: await canvasToBlob(out) },
    { name: fileBase(doc.name) + '-sheet.json', data: JSON.stringify(json, null, 2) },
    { name: 'README.txt', data: `${doc.name}: ${frames.length} frames of ${fw} × ${fh} in a ${grid.cols} × ${grid.rows} grid at ${doc.anim.fps} fps (frame durations in the JSON include holds).\nGodot: AnimatedSprite2D → SpriteFrames → "Add frames from sprite sheet", ${grid.cols} across, ${grid.rows} down.\nMade with Kralnu Dev Lab – Studio Art. Made by you: no licence needed.\n` },
  ]);
}
export async function animFrames(painter, doc, { scale = 1 } = {}) {
  const { frames, pics } = renderFrames(painter, doc, scale);
  const pad = String(frames.length).length, files = [];
  for (let i = 0; i < frames.length; i++) files.push({ name: `frames/${fileBase(doc.name)}-${String(i + 1).padStart(pad, '0')}.png`, data: await canvasToBlob(pics.get(frames[i].id)) });
  return makeZip(files);
}
export async function animVideo(painter, doc, { scale = 1, onProgress } = {}) {
  const { pics, order } = renderFrames(painter, doc, scale, { paper: true });
  const blobs = [], durations = [];
  const white = c => { if (doc.paper) return c; const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); return o; };
  const cache = new Map();
  for (const o of order) { if (!cache.has(o.id)) cache.set(o.id, await canvasToBlob(white(pics.get(o.id)))); blobs.push(cache.get(o.id)); durations.push(o.ms); }
  // loop it a few times when it's short, so the video is long enough to watch
  const total = durations.reduce((a, b) => a + b, 0), times = doc.anim.loop === 'once' ? 1 : Math.max(1, Math.min(10, Math.ceil(3000 / total)));
  const c0 = pics.values().next().value;
  return recordTimelapse(Array.from({ length: times }, () => blobs).flat(), { fps: Math.max(15, doc.anim.fps), w: c0.width, h: c0.height, durations: Array.from({ length: times }, () => durations).flat(), holdEnd: 0, onProgress });
}

export function openAnimExport(painter, doc, settings, { onFlush } = {}) {
  if (!doc.anim) { toast('Turn on animation first (Menu → Animation)', { type: 'warn' }); return null; }
  const s = sheet({ title: '🎬 Export animation' });
  let scale = settings.get('animScale', 0.5), dither = settings.get('animDither', true);
  const frames = frameLayers(doc.layers, doc.anim);
  const hint = h('p', { class: 'hint' });
  const upd = () => { hint.textContent = `${frames.length} frames at ${Math.round(doc.w * scale)} × ${Math.round(doc.h * scale)}, ${doc.anim.fps} fps${doc.paper ? '' : ' · see-through background'}`; };
  const busy = async (btn, fn) => { btn.disabled = true; const t = btn.textContent; btn.textContent = '…working'; try { await onFlush?.(); await fn(); } catch (e) { console.error(e); toast('Export failed: ' + (e.message || e), { type: 'error', ms: 6000 }); } finally { btn.disabled = false; btn.textContent = t; } };
  const base = fileBase(doc.name);
  const gif = h('button', { class: 'btn wide' }, '🎞️ Animated GIF');
  gif.onclick = () => busy(gif, async () => { downloadBlob(await animGif(painter, doc, { scale, dither }), base + '.gif'); toast('GIF saved', { type: 'ok' }); });
  const sheetBtn = h('button', { class: 'btn ghost' }, '🧩 Sprite sheet');
  sheetBtn.onclick = () => busy(sheetBtn, async () => { downloadBlob(await animSheet(painter, doc, { scale }), base + '-sheet.zip'); toast('Sprite sheet saved (PNG + JSON)', { type: 'ok' }); });
  const zipBtn = h('button', { class: 'btn ghost' }, '🗂️ Frames as PNGs');
  zipBtn.onclick = () => busy(zipBtn, async () => { downloadBlob(await animFrames(painter, doc, { scale }), base + '-frames.zip'); toast('Every frame saved', { type: 'ok' }); });
  const vid = h('button', { class: 'btn ghost' }, '🎥 Video');
  vid.onclick = () => busy(vid, async () => { const r = await animVideo(painter, doc, { scale }); downloadBlob(r.blob, base + '.' + r.ext); toast('Video saved', { type: 'ok' }); });
  s.body.append(gif,
    row('Size', segmented([{ value: 0.25, label: '¼' }, { value: 0.5, label: '½' }, { value: 1, label: 'Full' }], scale, v => { scale = v; settings.set('animScale', v); upd(); }, 'Size'), 'GIFs get big fast: ½ is a good start'),
    row('Smooth gradients', toggle(dither, v => { dither = v; settings.set('animDither', v); }), 'GIF only: a fine dot pattern instead of colour bands'),
    hint,
    h('div', { class: 'export-grid' }, sheetBtn, zipBtn, vid),
    h('p', { class: 'hint' }, 'GIF: 256 colours, plays anywhere. Sprite sheet: one PNG with every frame plus a JSON of positions and timings, for Godot and other engines. Video records in real time (MP4 or WebM, depending on the browser).'));
  upd();
  return s;
}

