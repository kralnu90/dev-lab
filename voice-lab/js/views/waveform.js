// The big waveform in the voice editor: playhead, tap to move, drag the two handles to trim.
import { h } from '../../../tileset-creator/js/ui.js';

/** @param opts { onSeek(sec), onTrim(start, end, done) } */
export function waveform({ onSeek, onTrim }) {
  const canvas = h('canvas', { class: 'wf-canvas', 'aria-hidden': 'true' }), head = h('div', { class: 'wf-head' });
  const mk = (cls, label) => h('div', { class: 'wf-handle ' + cls, role: 'slider', tabindex: 0, 'aria-label': label, 'aria-valuemin': 0 });
  const left = mk('l', 'Trim start'), right = mk('r', 'Trim end'), el = h('div', { class: 'wf' }, canvas, head, left, right);
  let peaks = null, dur = 1, start = 0, end = 1, used = null, pos = 0, mode = 'B';
  const pct = s => (s / dur * 100) + '%';
  function paint() {
    const w = Math.max(50, el.clientWidth), ht = Math.max(40, el.clientHeight), dpr = Math.min(3, devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(ht * dpr); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const g = canvas.getContext('2d'); g.clearRect(0, 0, W, H); if (!peaks) return;
    const n = peaks.length / 2, mid = H / 2, bw = W / n, a = used ? used[0] : start, b = used ? used[1] : end;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n * dur, lo = peaks[i * 2], hi = peaks[i * 2 + 1]; g.fillStyle = t < start || t > end ? '#3a3d52' : t < a || t > b ? '#5d6280' : mode === 'A' ? '#ffb547' : '#2fd3a0'; g.fillRect(i * bw, mid - hi * mid * 0.92, Math.max(1, bw * 0.75), Math.max(1.5 * dpr, (hi - lo) * mid * 0.92)); }
  }
  function place() { left.style.left = pct(start); right.style.left = pct(end); head.style.left = pct(Math.min(dur, Math.max(0, pos))); for (const [x, v] of [[left, start], [right, end]]) { x.setAttribute('aria-valuemax', dur.toFixed(2)); x.setAttribute('aria-valuenow', v.toFixed(2)); x.setAttribute('aria-valuetext', v.toFixed(2) + ' seconds'); } }
  const at = e => { const r = el.getBoundingClientRect(); return Math.min(dur, Math.max(0, (e.clientX - r.left) / r.width * dur)); };
  const gap = () => Math.min(0.1, dur / 2);
  const setTrim = (which, v, done) => { if (which === left) start = Math.max(0, Math.min(v, end - gap())); else end = Math.min(dur, Math.max(v, start + gap())); used = null; paint(); place(); onTrim(start, end, done); };
  for (const x of [left, right]) {
    x.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); x.setPointerCapture(e.pointerId); x.focus({ preventScroll: true });
      const mv = ev => setTrim(x, at(ev), false), up = () => { x.removeEventListener('pointermove', mv); x.removeEventListener('pointerup', up); x.removeEventListener('pointercancel', up); onTrim(start, end, true); };
      x.addEventListener('pointermove', mv); x.addEventListener('pointerup', up); x.addEventListener('pointercancel', up);
    });
    x.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); setTrim(x, (x === left ? start : end) + d * (e.shiftKey ? 0.1 : 0.01), true); });
  }
  el.addEventListener('pointerdown', e => { if (e.target === left || e.target === right) return; el.setPointerCapture(e.pointerId); onSeek(at(e)); const mv = ev => onSeek(at(ev)), up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); });
  const ro = new ResizeObserver(() => paint()); ro.observe(el);
  return {
    el,
    /** The whole recording: peaks (min, max pairs) over `duration` seconds. */
    load(p, duration) { let top = 0.02; for (const v of p) top = Math.max(top, Math.abs(v)); peaks = p.map(v => v / top); dur = Math.max(0.05, duration); paint(); place(); },
    trim(a, b) { start = a || 0; end = b == null ? dur : b; paint(); place(); },
    used(a, b) { used = [a, b]; paint(); },
    head(t) { pos = t; head.style.left = pct(Math.min(dur, Math.max(0, t))); },
    mode(m) { mode = m; paint(); }, destroy() { ro.disconnect(); },
  };
}
