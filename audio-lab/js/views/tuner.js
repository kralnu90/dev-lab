// Tuner: listens through the microphone and shows the nearest note and how many cents sharp/flat it is.
// Nothing is recorded or saved. Plus a reference tone and an A4 setting.

import { h, sheet, toast } from '../ui.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { mic } from '../engine/mic.js';
import { detectPitch, noteFromFreq, midiToHz, noteLabel } from '../util/pitch.js';

export function openTuner() {
  let an = null, raf = 0, ownMic = false, hist = [], tone = null, a4 = svc.settings.tunerA4 || 440;
  const note = h('div', { class: 'tun-note' }, '–');
  const sub = h('div', { class: 'tun-sub small dim' }, 'Play one note at a time');
  const needle = h('div', { class: 'tun-needle' });
  const dial = h('div', { class: 'tun-dial' }, h('div', { class: 'tun-scale' }, ...[-50, -25, 0, 25, 50].map(c => h('span', { style: { left: (c + 50) + '%' } }, c > 0 ? '+' + c : String(c)))), h('div', { class: 'tun-zone' }), needle);
  const startBtn = h('button', { class: 'btn big', onclick: () => start() }, '🎙 Start listening');
  const a4Sel = h('select', { class: 'field compact', 'aria-label': 'A4 reference' }, [432, 438, 439, 440, 441, 442, 443, 444].map(v => h('option', { value: v }, `A4 = ${v} Hz`)));
  a4Sel.value = String(a4);
  a4Sel.onchange = () => { a4 = +a4Sel.value; svc.settings.tunerA4 = a4; svc.saveSettings(); };
  const refSel = h('select', { class: 'field compact', 'aria-label': 'Reference note' }, [40, 45, 50, 55, 59, 64, 57, 60, 67, 69, 72].map(m => h('option', { value: m }, noteLabel(m) + (m === 40 ? ' (low E string)' : m === 64 ? ' (high E string)' : ''))));
  refSel.value = '69';
  const refBtn = h('button', { class: 'btn ghost small', onclick: () => toggleTone() }, '🔈 Play reference');

  const s = sheet({ title: '🎯 Tuner', onClose: stop, body: [
    h('p', { class: 'small' }, 'For tuning a guitar, ukulele, violin or your voice before you record. The tuner listens through the microphone; nothing is recorded or uploaded.'),
    h('div', { class: 'tuner' }, note, sub, dial),
    startBtn,
    h('div', { class: 'btn-row left' }, a4Sel, refSel, refBtn),
    h('p', { class: 'small dim' }, 'Green in the middle = in tune. Needle left = flat (too low): tighten / sing higher. Needle right = sharp (too high).'),
  ] });

  async function start() {
    try {
      startBtn.disabled = true; startBtn.textContent = 'Asking for the microphone…';
      if (!mic.open) { await mic.start({}); ownMic = true; }
      an = engine.ctx.createAnalyser(); an.fftSize = 4096;
      mic.gain.connect(an);
      startBtn.remove();
      loop();
    } catch (e) {
      startBtn.disabled = false; startBtn.textContent = '🎙 Start listening';
      toast(e.name === 'NotAllowedError' ? 'Microphone permission was refused. Allow it in the browser\'s site settings to use the tuner.' : (e.message || String(e)), { type: 'warn', ms: 7000 });
    }
  }
  const buf = new Float32Array(4096);
  let last = 0;
  function loop(now = 0) {
    raf = requestAnimationFrame(loop);
    if (!an || now - last < 60) return;
    last = now;
    an.getFloatTimeDomainData(buf);
    const r = detectPitch(buf, engine.ctx.sampleRate);
    if (!r || r.clarity < 0.75) { if (hist.length) hist.shift(); if (!hist.length) { note.classList.remove('ok'); sub.textContent = 'Play one note at a time'; } return; }
    hist.push(r.freq); if (hist.length > 5) hist.shift();
    const f = [...hist].sort((a, b) => a - b)[Math.floor(hist.length / 2)];
    const n = noteFromFreq(f, a4);
    note.textContent = n.name + n.octave;
    sub.textContent = `${f.toFixed(1)} Hz · ${n.cents > 0 ? '+' : ''}${n.cents} cents ${Math.abs(n.cents) <= 5 ? '· in tune ✓' : n.cents < 0 ? '· flat' : '· sharp'}`;
    note.classList.toggle('ok', Math.abs(n.cents) <= 5);
    needle.style.left = (Math.max(-50, Math.min(50, n.cents)) + 50) + '%';
  }
  async function toggleTone() {
    await engine.unlock();
    if (tone) { stopTone(); return; }
    const ctx = engine.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = midiToHz(+refSel.value, a4);
    g.gain.setValueAtTime(0, ctx.currentTime); g.gain.linearRampToValueAtTime(0.25, ctx.currentTime + 0.05);
    o.connect(g); g.connect(engine.previewGain); o.start();
    tone = { o, g }; refBtn.textContent = '■ Stop reference';
  }
  function stopTone() { if (!tone) return; const t = engine.ctx.currentTime; tone.g.gain.setTargetAtTime(0, t, 0.02); tone.o.stop(t + 0.1); tone = null; refBtn.textContent = '🔈 Play reference'; }
  function stop() {
    cancelAnimationFrame(raf); stopTone();
    if (an) { try { mic.gain && mic.gain.disconnect(an); } catch (e) {} an = null; }
    if (ownMic) mic.stop();
  }
  return s;
}
