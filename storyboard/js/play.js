// ▶ Play: the board as an animatic. Each panel shows for its time with its camera move and transition;
// dialogue appears as subtitles. Tap the picture to pause; ⏮ ⏭ jump a panel; the bar scrubs.
import { h } from '../../tileset-creator/js/ui.js';
import { aspectOf, panelAt, mixAt, lineAt, totalDuration, timeline, fmtTime } from './model.js';
import { panelImages, drawFrame } from './render.js';

export function openPlayer(board, { start = 0, settings, onClose } = {}) {
  const a = aspectOf(board.aspect);
  const total = totalDuration(board);
  const tl = timeline(board);
  const canvas = h('canvas', { class: 'pl-canvas', width: a.w, height: a.h, 'aria-label': 'Animatic' });
  const g = canvas.getContext('2d');
  const sub = h('div', { class: 'pl-sub', 'aria-live': 'polite' });
  const action = h('div', { class: 'pl-action' });
  const playBtn = h('button', { class: 'icon-btn pl-play', 'aria-label': 'Pause' }, '❚❚');
  const time = h('span', { class: 'pl-time' }, '');
  const count = h('span', { class: 'pl-count' }, '');
  const bar = h('input', { type: 'range', class: 'pl-bar', min: 0, max: total, step: 0.01, value: 0, 'aria-label': 'Position' });
  const fsBtn = document.fullscreenEnabled ? h('button', { class: 'icon-btn', 'aria-label': 'Full screen', title: 'Full screen' }, '⛶') : null;
  const stage = h('div', { class: 'pl-stage' }, canvas, action, sub, h('div', { class: 'pl-loading' }, 'Loading…'));
  const el = h('div', { class: 'player', role: 'dialog', 'aria-label': `Play ${board.name}` },
    h('div', { class: 'pl-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close() }, '✕'),
      h('b', { class: 'pl-title' }, board.name), count, fsBtn),
    stage,
    h('div', { class: 'pl-controls' },
      h('button', { class: 'icon-btn', 'aria-label': 'Previous panel', onclick: () => jump(-1) }, '⏮'),
      playBtn,
      h('button', { class: 'icon-btn', 'aria-label': 'Next panel', onclick: () => jump(1) }, '⏭'),
      bar, time));
  document.body.append(el);
  document.body.classList.add('playing');

  let imgs = null, t = tl[Math.max(0, Math.min(tl.length - 1, start))].start, playing = false, clock = 0, raf = 0, closed = false;
  let lastSub = null, lastAction = null, scrubbing = false;
  const subs = settings ? settings.get('subs', 'dialogue') : 'dialogue';

  const api = { get t() { return t; }, get playing() { return playing; }, get index() { return panelAt(board, t).index; }, close: () => close(), el };
  window.sbPlayer = api;

  function draw() {
    if (!imgs) return;
    const { index, local } = panelAt(board, t);
    const p = board.panels[index];
    const mix = mixAt(board, index, local);
    g.globalAlpha = 1;
    if (mix.from != null) {
      const q = board.panels[mix.from];
      drawFrame(g, q, imgs[mix.from], a.w, a.h, 1, mix.from);
      g.globalAlpha = mix.alpha;
    }
    drawFrame(g, p, imgs[index], a.w, a.h, local / p.duration, index);
    g.globalAlpha = 1;
    if (mix.black > 0) { g.fillStyle = `rgba(0,0,0,${mix.black})`; g.fillRect(0, 0, a.w, a.h); }
    // Subtitles: only touch the page when the text changes.
    const l = subs === 'off' ? null : lineAt(p, local);
    const s = l ? (l.who ? l.who + ': ' : '') + l.line : '';
    if (s !== lastSub) { lastSub = s; sub.replaceChildren(...(l ? [l.who ? h('b', {}, l.who + ': ') : null, l.line] : [])); sub.classList.toggle('hidden', !s); }
    const act = subs === 'all' ? p.action.trim() : '';
    if (act !== lastAction) { lastAction = act; action.textContent = act; action.classList.toggle('hidden', !act); }
    count.textContent = `${index + 1} / ${board.panels.length}`;
    time.textContent = `${fmtTime(t)} / ${fmtTime(total)}`;
    if (!scrubbing) bar.value = String(t);
  }
  function frame(now) {
    if (closed) return;
    if (playing) {
      t = clock ? t + (now - clock) / 1000 : t;
      clock = now;
      if (t >= total) { t = total; setPlaying(false); }
    }
    draw();
    raf = requestAnimationFrame(frame);
  }
  function setPlaying(v) {
    if (v && t >= total - 1e-3) t = 0; // play again from the start
    playing = v; clock = 0;
    playBtn.textContent = v ? '❚❚' : '▶';
    playBtn.setAttribute('aria-label', v ? 'Pause' : 'Play');
    el.classList.toggle('paused', !v);
  }
  function jump(d) {
    const { index, local } = panelAt(board, t);
    // ⏮ goes to the start of this panel first, like a music player (unless right at its start).
    const to = d < 0 && local > 0.6 && t < total ? index : Math.max(0, Math.min(tl.length - 1, index + d));
    t = tl[to].start; clock = 0; draw();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); setPlaying(!playing); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); jump(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); jump(-1); }
    e.stopPropagation();
  }
  function close() {
    if (closed) return; closed = true;
    cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerup', endScrub);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    el.remove(); document.body.classList.remove('playing');
    if (window.sbPlayer === api) window.sbPlayer = null;
    onClose && onClose(panelAt(board, t).index);
  }

  playBtn.onclick = () => setPlaying(!playing);
  canvas.addEventListener('click', () => setPlaying(!playing));
  bar.addEventListener('pointerdown', () => { scrubbing = true; });
  const endScrub = () => { scrubbing = false; };
  window.addEventListener('pointerup', endScrub);
  bar.addEventListener('change', () => { scrubbing = false; });
  bar.addEventListener('input', () => { t = +bar.value; clock = 0; draw(); });
  if (fsBtn) fsBtn.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen()).catch(() => {});
  document.addEventListener('keydown', onKey, true);

  Promise.all(board.panels.map(panelImages)).then(list => {
    if (closed) return;
    imgs = list;
    stage.querySelector('.pl-loading').remove();
    setPlaying(true);
  });
  raf = requestAnimationFrame(frame);
  return api;
}
