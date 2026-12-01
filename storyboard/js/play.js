// ▶ Play: the board as an animatic. Each panel shows for its time with its camera move and transition;
// dialogue appears as subtitles (speakers in their cast colour), scene titles show as cards, and panel sounds
// and the music bed play in time. Tap the picture to pause; ⏮ ⏭ jump a panel; the bar scrubs.
// Part 3: it follows the story – jumps are taken, and at a panel with choices it stops and asks.
import { h } from '../../tileset-creator/js/ui.js';
import { aspectOf, panelAt, totalDuration, timeline, fmtTime, castColor, routeFrom, routeBoard } from './model.js';
import { panelImages } from './render.js';
import { drawAnimaticFrame } from './animatic.js';
import { AnimaticAudio, audioContext } from './audio.js';

export function openPlayer(board, { start = 0, settings, onClose } = {}) {
  const a = aspectOf(board.aspect);
  const canvas = h('canvas', { class: 'pl-canvas', width: a.w, height: a.h, 'aria-label': 'Animatic' });
  const g = canvas.getContext('2d');
  const sub = h('div', { class: 'pl-sub', 'aria-live': 'polite' });
  const action = h('div', { class: 'pl-action' });
  const scene = h('div', { class: 'pl-scene hidden' });
  const choiceBox = h('div', { class: 'pl-choices hidden', role: 'group', 'aria-label': 'Choose what happens' });
  const playBtn = h('button', { class: 'icon-btn pl-play', 'aria-label': 'Pause' }, '❚❚');
  const time = h('span', { class: 'pl-time' }, '');
  const count = h('span', { class: 'pl-count' }, '');
  const bar = h('input', { type: 'range', class: 'pl-bar', min: 0, max: 1, step: 0.01, value: 0, 'aria-label': 'Position' });
  const fsBtn = document.fullscreenEnabled ? h('button', { class: 'icon-btn', 'aria-label': 'Full screen', title: 'Full screen' }, '⛶') : null;
  const vols = { musicVol: settings ? settings.get('musicVol', 0.7) : 0.7, sfxVol: settings ? settings.get('sfxVol', 0.9) : 0.9 };
  const anySound = board.panels.some(p => p.sounds.length) || !!board.music;
  let muted = settings ? settings.get('muted', false) : false;
  const muteBtn = anySound ? h('button', { class: 'icon-btn', 'aria-label': muted ? 'Sound on' : 'Mute', title: 'Sound on/off (M)' }, muted ? '🔇' : '🔊') : null;
  const stage = h('div', { class: 'pl-stage' }, canvas, scene, action, sub, choiceBox, h('div', { class: 'pl-loading' }, 'Loading…'));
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

  const startIdx = Math.max(0, Math.min(board.panels.length - 1, start));
  const subs = settings ? settings.get('subs', 'dialogue') : 'dialogue';
  const imgMap = new Map(); // panel → decoded pictures
  const imgsOf = p => imgMap.get(p) || { bg: null, ink: null, stickers: [] };
  let picks = [], r, vb, tl, total, sound;
  let ready = false, t = 0, playing = false, clock = 0, raf = 0, closed = false, asking = false;
  let lastSub = null, lastAction = null, lastScene = null, scrubbing = false, audioOn = false;

  /** Work out the path from the start with the choices made so far. */
  function buildRoute() {
    r = routeFrom(board, startIdx, picks);
    vb = routeBoard(board, r.route);
    tl = timeline(vb); total = totalDuration(vb);
    if (sound) sound.stop();
    sound = new AnimaticAudio(vb, vols);
    bar.max = String(total);
  }
  buildRoute();
  const audible = () => sound.hasSound && !muted;

  const api = {
    get t() { return t; }, get playing() { return playing; }, get audioOn() { return audioOn; }, get sound() { return sound; },
    get index() { return board.panels.indexOf(vb.panels[panelAt(vb, t).index]); },
    get route() { return r.route.slice(); }, get asking() { return asking; },
    choose: k => choose(k), close: () => close(), el,
  };
  window.sbPlayer = api;

  function draw() {
    if (!ready) return;
    const info = drawAnimaticFrame(g, vb, imgsOf, t, a.w, a.h, { subs });
    const l = info.line;
    const s = l ? (l.who ? l.who + ': ' : '') + l.line : '';
    if (s !== lastSub) {
      lastSub = s;
      const col = l && castColor(board, l.who);
      sub.replaceChildren(...(l ? [l.who ? h('b', { style: col ? { color: col } : null }, l.who + ': ') : null, l.line] : []));
      sub.classList.toggle('hidden', !s);
    }
    if (info.scene !== lastScene) { lastScene = info.scene; scene.textContent = info.scene; scene.classList.toggle('hidden', !info.scene); }
    if (info.action !== lastAction) { lastAction = info.action; action.textContent = info.action; action.classList.toggle('hidden', !info.action); }
    count.textContent = `${board.panels.indexOf(info.panel) + 1} / ${board.panels.length}`;
    time.textContent = `${fmtTime(t)} / ${fmtTime(total)}${r.waiting ? '+' : ''}`;
    if (!scrubbing) bar.value = String(t);
  }
  function frame(now) {
    if (closed) return;
    if (playing) {
      if (audioOn) t = sound.now(); // the audio clock keeps pictures and sound together
      else t = clock ? t + (now - clock) / 1000 : t;
      clock = now;
      if (t >= total) { t = total; setPlaying(false); if (r.waiting) ask(); }
    }
    draw();
    raf = requestAnimationFrame(frame);
  }
  function syncAudio() {
    if (playing && audible()) { sound.start(t); audioOn = true; }
    else { sound.stop(); audioOn = false; }
  }
  function setPlaying(v) {
    if (v && asking) return;
    if (v && t >= total - 1e-3 && !r.waiting) { // play again from the start (and ask the choices again)
      if (picks.length) { picks = []; buildRoute(); }
      t = 0;
    }
    playing = v; clock = 0;
    syncAudio();
    playBtn.textContent = v ? '❚❚' : '▶';
    playBtn.setAttribute('aria-label', v ? 'Pause' : 'Play');
    el.classList.toggle('paused', !v);
  }

  /* choices */
  function ask() {
    const p = vb.panels[vb.panels.length - 1];
    asking = true;
    choiceBox.replaceChildren(
      h('p', { class: 'pl-ask' }, 'What happens next?'),
      ...p.choices.map((c, k) => h('button', { class: 'pl-choice', onclick: () => choose(k) }, h('span', { class: 'pl-key' }, String(k + 1)), c.label || `Choice ${k + 1}`)));
    choiceBox.classList.remove('hidden');
    setTimeout(() => choiceBox.querySelector('button')?.focus(), 30);
  }
  async function choose(k) {
    if (!asking) return;
    const p = vb.panels[vb.panels.length - 1], c = p.choices[k];
    if (!c) return;
    asking = false; choiceBox.classList.add('hidden');
    picks.push(c.to);
    const keep = t;
    buildRoute();
    await loadPictures();
    await sound.load();
    if (closed) return;
    t = keep; // carry on from the end of the choice panel into the chosen one
    setPlaying(true);
  }

  function seek(to) {
    if (asking) { asking = false; choiceBox.classList.add('hidden'); }
    t = Math.max(0, Math.min(total, to)); clock = 0; if (playing) syncAudio(); draw();
  }
  function jump(d) {
    const { index, local } = panelAt(vb, t);
    if (d > 0 && index === tl.length - 1 && r.waiting) { seek(total); setPlaying(false); ask(); return; }
    // ⏮ goes to the start of this panel first, like a music player (unless right at its start).
    const to = d < 0 && local > 0.6 && t < total ? index : Math.max(0, Math.min(tl.length - 1, index + d));
    seek(tl[to].start);
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (asking && /^[1-4]$/.test(e.key)) { e.preventDefault(); choose(+e.key - 1); }
    else if (e.key === ' ' || e.key === 'k') { if (asking) return; e.preventDefault(); setPlaying(!playing); }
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
    onClose && onClose(Math.max(0, api.index));
  }

  playBtn.onclick = () => (asking ? null : setPlaying(!playing));
  canvas.addEventListener('click', () => { if (!asking) setPlaying(!playing); });
  bar.addEventListener('pointerdown', () => { scrubbing = true; });
  const endScrub = () => { scrubbing = false; };
  window.addEventListener('pointerup', endScrub);
  bar.addEventListener('input', () => { if (asking) { asking = false; choiceBox.classList.add('hidden'); } t = +bar.value; clock = 0; if (audioOn) { sound.stop(); audioOn = false; } draw(); });
  bar.addEventListener('change', () => { scrubbing = false; if (playing) syncAudio(); });
  if (muteBtn) muteBtn.onclick = () => {
    muted = !muted; settings && settings.set('muted', muted);
    muteBtn.textContent = muted ? '🔇' : '🔊'; muteBtn.setAttribute('aria-label', muted ? 'Sound on' : 'Mute');
    if (playing) syncAudio();
  };
  if (fsBtn) fsBtn.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen()).catch(() => {});
  document.addEventListener('keydown', onKey, true);

  async function loadPictures() {
    await Promise.all(vb.panels.filter(p => !imgMap.has(p)).map(async p => imgMap.set(p, await panelImages(p))));
  }
  if (anySound) audioContext(); // unlock audio while we still have the tap that opened the player
  Promise.all([loadPictures(), sound.load()]).then(() => {
    if (closed) return;
    ready = true;
    if (sound.failed) console.warn(`${sound.failed} sound(s) could not be played by this browser`);
    stage.querySelector('.pl-loading').remove();
    setPlaying(true);
  });
  raf = requestAnimationFrame(frame);
  return api;
}
