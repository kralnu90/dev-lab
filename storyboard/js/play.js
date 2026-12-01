// ▶ Play: the board as an animatic. Each panel shows for its time with its camera move and transition;
// dialogue appears as subtitles (speakers in their cast colour), scene titles show as cards, and panel sounds
// and the music bed play in time. Tap the picture to pause; ⏮ ⏭ jump a panel; the bar scrubs.
import { h } from '../../tileset-creator/js/ui.js';
import { aspectOf, panelAt, mixAt, lineAt, totalDuration, timeline, fmtTime, castColor } from './model.js';
import { AnimaticAudio, audioContext } from './audio.js';
import { panelImages, drawFrame } from './render.js';

export function openPlayer(board, { start = 0, settings, onClose } = {}) {
  const a = aspectOf(board.aspect);
  const total = totalDuration(board);
  const tl = timeline(board);
  const canvas = h('canvas', { class: 'pl-canvas', width: a.w, height: a.h, 'aria-label': 'Animatic' });
  const g = canvas.getContext('2d');
  const sub = h('div', { class: 'pl-sub', 'aria-live': 'polite' });
  const action = h('div', { class: 'pl-action' });
  const scene = h('div', { class: 'pl-scene hidden' });
  const playBtn = h('button', { class: 'icon-btn pl-play', 'aria-label': 'Pause' }, '❚❚');
  const time = h('span', { class: 'pl-time' }, '');
  const count = h('span', { class: 'pl-count' }, '');
  const bar = h('input', { type: 'range', class: 'pl-bar', min: 0, max: total, step: 0.01, value: 0, 'aria-label': 'Position' });
  const fsBtn = document.fullscreenEnabled ? h('button', { class: 'icon-btn', 'aria-label': 'Full screen', title: 'Full screen' }, '⛶') : null;
  const sound = new AnimaticAudio(board, { musicVol: settings ? settings.get('musicVol', 0.7) : 0.7, sfxVol: settings ? settings.get('sfxVol', 0.9) : 0.9 });
  let muted = settings ? settings.get('muted', false) : false;
  const muteBtn = sound.hasSound ? h('button', { class: 'icon-btn', 'aria-label': muted ? 'Sound on' : 'Mute', title: 'Sound on/off (M)' }, muted ? '🔇' : '🔊') : null;
  const stage = h('div', { class: 'pl-stage' }, canvas, scene, action, sub, h('div', { class: 'pl-loading' }, 'Loading…'));
  const el = h('div', { class: 'player', role: 'dialog', 'aria-label': `Play ${board.name}` },
    h('div', { class: 'pl-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close() }, '✕'),
      h('b', { class: 'pl-title' }, board.name), count, fsBtn),
    stage,
    h('div', { class: 'pl-controls' },
      h('button', { class: 'icon-btn', 'aria-label': 'Previous panel', onclick: () => jump(-1) }, '⏮'),
      playBtn,
      h('button', { class: 'icon-btn', 'aria-label': 'Next panel', onclick: () => jump(1) }, '⏭'),
      bar, time, muteBtn));
  document.body.append(el);
  document.body.classList.add('playing');

  let imgs = null, t = tl[Math.max(0, Math.min(tl.length - 1, start))].start, playing = false, clock = 0, raf = 0, closed = false;
  let lastSub = null, lastAction = null, lastScene = null, scrubbing = false, audioOn = false;
  const audible = () => sound.hasSound && !muted;
  const subs = settings ? settings.get('subs', 'dialogue') : 'dialogue';

  const api = { get t() { return t; }, get playing() { return playing; }, get audioOn() { return audioOn; }, sound, get index() { return panelAt(board, t).index; }, close: () => close(), el };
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
    if (s !== lastSub) {
      lastSub = s;
      const col = l && castColor(board, l.who);
      sub.replaceChildren(...(l ? [l.who ? h('b', { style: col ? { color: col } : null }, l.who + ': ') : null, l.line] : []));
      sub.classList.toggle('hidden', !s);
    }
    // Scene title card for the first 2.5 s of a panel that starts a scene.
    const sc = p.scene && p.scene.trim() && local < Math.min(2.5, p.duration * 0.6) ? p.scene.trim() : '';
    if (sc !== lastScene) { lastScene = sc; scene.textContent = sc; scene.classList.toggle('hidden', !sc); }
    const act = subs === 'all' ? p.action.trim() : '';
    if (act !== lastAction) { lastAction = act; action.textContent = act; action.classList.toggle('hidden', !act); }
    count.textContent = `${index + 1} / ${board.panels.length}`;
    time.textContent = `${fmtTime(t)} / ${fmtTime(total)}`;
    if (!scrubbing) bar.value = String(t);
  }
  function frame(now) {
    if (closed) return;
    if (playing) {
      if (audioOn) t = sound.now(); // the audio clock keeps pictures and sound together
      else t = clock ? t + (now - clock) / 1000 : t;
      clock = now;
      if (t >= total) { t = total; setPlaying(false); }
    }
    draw();
    raf = requestAnimationFrame(frame);
  }
  function setPlaying(v) {
    if (v && t >= total - 1e-3) t = 0; // play again from the start
    playing = v; clock = 0;
    syncAudio();
    playBtn.textContent = v ? '❚❚' : '▶';
    playBtn.setAttribute('aria-label', v ? 'Pause' : 'Play');
    el.classList.toggle('paused', !v);
  }
  function syncAudio() {
    if (playing && audible()) { sound.start(t); audioOn = true; }
    else { sound.stop(); audioOn = false; }
  }
  function seek(to) { t = to; clock = 0; if (playing) syncAudio(); draw(); }
  function jump(d) {
    const { index, local } = panelAt(board, t);
    // ⏮ goes to the start of this panel first, like a music player (unless right at its start).
    const to = d < 0 && local > 0.6 && t < total ? index : Math.max(0, Math.min(tl.length - 1, index + d));
    seek(tl[to].start);
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); setPlaying(!playing); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); jump(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); jump(-1); }
    else if ((e.key === 'm' || e.key === 'M') && muteBtn) { e.preventDefault(); muteBtn.click(); }
    e.stopPropagation();
  }
  function close() {
    if (closed) return; closed = true;
    cancelAnimationFrame(raf);
    sound.stop();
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
  bar.addEventListener('input', () => { t = +bar.value; clock = 0; if (audioOn) { sound.stop(); audioOn = false; } draw(); });
  bar.addEventListener('change', () => { if (playing) syncAudio(); });
  if (muteBtn) muteBtn.onclick = () => {
    muted = !muted; settings && settings.set('muted', muted);
    muteBtn.textContent = muted ? '🔇' : '🔊'; muteBtn.setAttribute('aria-label', muted ? 'Sound on' : 'Mute');
    if (playing) syncAudio();
  };
  if (fsBtn) fsBtn.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen()).catch(() => {});
  document.addEventListener('keydown', onKey, true);

  if (sound.hasSound) audioContext(); // unlock audio while we still have the tap that opened the player
  Promise.all([Promise.all(board.panels.map(panelImages)), sound.load()]).then(([list]) => {
    if (closed) return;
    imgs = list;
    if (sound.failed) console.warn(`${sound.failed} sound(s) could not be played by this browser`);
    stage.querySelector('.pl-loading').remove();
    setPlaying(true);
  });
  raf = requestAnimationFrame(frame);
  return api;
}
