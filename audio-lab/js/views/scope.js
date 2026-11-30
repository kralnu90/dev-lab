// Spectrum analyser + oscilloscope for the master or any track (live, while the song plays).

import { h, sheet } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';

export function openScope(ownerId = 'master') {
  let raf = 0, mode = 'spectrum', id = ownerId, an = null;
  const canvas = h('canvas', { class: 'scope-canvas' });
  const sel = h('select', { class: 'field compact', 'aria-label': 'What to look at' }, h('option', { value: 'master' }, 'Master (everything)'), app.project.tracks.map(t => h('option', { value: t.id }, t.name)));
  sel.value = id;
  sel.onchange = () => { id = sel.value; an = null; };
  const seg = h('div', { class: 'seg' }, [['spectrum', '📊 Spectrum'], ['scope', '〰 Waveform'], ['both', 'Both']].map(([v, l]) => {
    const b = h('button', { class: 'seg-btn' + (mode === v ? ' on' : ''), onclick: () => { mode = v; seg.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('on', x === b)); } }, l);
    return b;
  }));
  const hint = h('p', { class: 'small dim' }, 'Spectrum: low notes on the left, high on the right; taller = louder. Bass lives below ~250 Hz, voices and melodies around 250 Hz–4 kHz, sparkle and hiss above that.');
  const s = sheet({ title: '📊 Spectrum & waveform', wide: true, onClose: () => cancelAnimationFrame(raf), body: [
    h('div', { class: 'btn-row left' }, sel, seg, h('button', { class: 'btn ghost small', onclick: () => svc.transport.toggle() }, '▶/■')),
    canvas, hint,
  ] });
  const fbuf = new Float32Array(4096), tbuf = new Float32Array(4096);
  const xOf = (f, W, sr) => Math.log(f / 20) / Math.log((sr / 2) / 20) * W;
  function draw() {
    raf = requestAnimationFrame(draw);
    if (!engine.graph) return;
    if (!an) an = engine.graph.tap(id, 4096);
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(r.width * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
    const c = canvas.getContext('2d'), W = r.width, H = r.height, sr = engine.ctx.sampleRate;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#171923'; c.fillRect(0, 0, W, H);
    if (!an) return;
    const both = mode === 'both', specH = mode === 'spectrum' ? H : both ? H * 0.62 : 0, scopeY = both ? specH : 0, scopeH = mode === 'scope' ? H : both ? H - specH : 0;
    if (specH) {
      c.font = '10px system-ui'; c.fillStyle = 'rgba(255,255,255,.35)';
      for (const f of [50, 100, 250, 500, 1000, 2500, 5000, 10000]) { const x = xOf(f, W, sr); c.fillRect(x, 0, 1, specH); c.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x + 2, 10); }
      for (let db = -20; db >= -80; db -= 20) { const y = (-db / 90) * specH; c.fillRect(0, y, W, 1); c.fillText(db + ' dB', 2, y - 2); }
      an.getFloatFrequencyData(fbuf.subarray(0, an.frequencyBinCount));
      const g = c.createLinearGradient(0, 0, 0, specH); g.addColorStop(0, '#ff6b8b'); g.addColorStop(0.4, '#ffb547'); g.addColorStop(1, '#2fd3a0');
      c.fillStyle = g; c.beginPath(); c.moveTo(0, specH);
      const bins = an.frequencyBinCount, hz = sr / an.fftSize;
      for (let x = 0; x <= W; x += 2) {
        const f0 = 20 * Math.pow((sr / 2) / 20, x / W), f1 = 20 * Math.pow((sr / 2) / 20, (x + 2) / W);
        let m = -140; for (let b = Math.max(1, Math.floor(f0 / hz)); b <= Math.min(bins - 1, Math.ceil(f1 / hz)); b++) m = Math.max(m, fbuf[b]);
        c.lineTo(x, Math.min(specH, Math.max(0, (-m / 90) * specH)));
      }
      c.lineTo(W, specH); c.closePath(); c.fill();
    }
    if (scopeH) {
      an.getFloatTimeDomainData(tbuf.subarray(0, an.fftSize));
      let start = 0; for (let i = 1; i < 1024; i++) if (tbuf[i - 1] < 0 && tbuf[i] >= 0) { start = i; break; } // steady display: start at a rising zero crossing
      c.strokeStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.moveTo(0, scopeY + scopeH / 2); c.lineTo(W, scopeY + scopeH / 2); c.stroke();
      c.strokeStyle = '#4fb3ff'; c.lineWidth = 1.5; c.beginPath();
      const n = 2048;
      for (let i = 0; i < n; i++) { const x = i / n * W, y = scopeY + scopeH / 2 - tbuf[start + i] * scopeH * 0.45; i ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }
  }
  engine.init().then(() => draw());
  return s;
}
