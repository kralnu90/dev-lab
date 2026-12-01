// The colour picker: a strength/lightness square, a colour bar, hex, swatches and your recent colours.
import { h, sheet } from '../../tileset-creator/js/ui.js';
import { hexToHsv, hsvToHex, cleanColor, SWATCHES } from './model.js';

export function openColor(current, { onChange, recent = [] } = {}) {
  let [hue, sat, val] = hexToHsv(current);
  const s = sheet({ title: 'Colour', className: 'color-sheet' });
  const sq = h('canvas', { class: 'sv', width: 256, height: 256, 'aria-label': 'Strength and lightness', role: 'slider' });
  const bar = h('canvas', { class: 'hue', width: 256, height: 24, 'aria-label': 'Colour', role: 'slider' });
  const now = h('span', { class: 'cp-now', title: 'New' }), was = h('button', { class: 'cp-was', title: 'Back to the colour you had', 'aria-label': 'Back to the colour you had', style: { background: current } });
  const hex = h('input', { class: 'field hex', type: 'text', maxlength: 7, value: current, 'aria-label': 'Hex colour', spellcheck: 'false' });

  function drawSq() {
    const g = sq.getContext('2d'), w = sq.width, hh = sq.height;
    g.fillStyle = hsvToHex(hue, 1, 1); g.fillRect(0, 0, w, hh);
    const wg = g.createLinearGradient(0, 0, w, 0); wg.addColorStop(0, '#fff'); wg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = wg; g.fillRect(0, 0, w, hh);
    const bg = g.createLinearGradient(0, 0, 0, hh); bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(1, '#000');
    g.fillStyle = bg; g.fillRect(0, 0, w, hh);
    const x = sat * w, y = (1 - val) * hh;
    g.lineWidth = 3; g.strokeStyle = val > 0.5 ? '#000' : '#fff';
    g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.stroke();
  }
  function drawBar() {
    const g = bar.getContext('2d'), w = bar.width, hh = bar.height;
    const gr = g.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, hsvToHex(i * 60, 1, 1));
    g.fillStyle = gr; g.fillRect(0, 0, w, hh);
    const x = hue / 360 * w;
    g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeRect(x - 3, 1, 6, hh - 2);
  }
  function update(fromHex = false) {
    const c = hsvToHex(hue, sat, val);
    now.style.background = c;
    if (!fromHex) hex.value = c;
    drawSq(); drawBar();
    sq.setAttribute('aria-valuetext', `strength ${Math.round(sat * 100)}%, lightness ${Math.round(val * 100)}%`);
    bar.setAttribute('aria-valuetext', `hue ${Math.round(hue)}°`);
    onChange && onChange(c);
  }
  const drag = (el, fn) => {
    const at = e => { const r = el.getBoundingClientRect(); fn(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))); update(); };
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); at(e); const mv = ev => at(ev); const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); });
  };
  drag(sq, (u, v) => { sat = u; val = 1 - v; });
  drag(bar, u => { hue = Math.min(359.9, u * 360); });
  // Arrow keys for keyboard users.
  sq.tabIndex = 0; bar.tabIndex = 0;
  sq.addEventListener('keydown', e => { const k = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key]; if (!k) return; e.preventDefault(); sat = Math.max(0, Math.min(1, sat + k[0])); val = Math.max(0, Math.min(1, val + k[1])); update(); });
  bar.addEventListener('keydown', e => { const k = { ArrowLeft: -3, ArrowRight: 3 }[e.key]; if (!k) return; e.preventDefault(); hue = (hue + k + 360) % 360; update(); });
  hex.addEventListener('input', () => { const c = cleanColor(hex.value, null); if (c) { [hue, sat, val] = hexToHsv(c); update(true); } });
  was.onclick = () => { [hue, sat, val] = hexToHsv(current); update(); };
  const set = c => { [hue, sat, val] = hexToHsv(c); update(); };
  const sw = c => h('button', { class: 'cp-sw', style: { background: c }, 'aria-label': 'Colour ' + c, title: c, onclick: () => set(c) });
  s.body.append(
    h('div', { class: 'cp-top' }, sq, h('div', { class: 'cp-side' }, h('div', { class: 'cp-compare' }, was, now), hex)),
    bar,
    recent.length ? h('h3', {}, 'Recent') : null,
    recent.length ? h('div', { class: 'cp-grid' }, ...recent.map(sw)) : null,
    h('h3', {}, 'Swatches'),
    h('div', { class: 'cp-grid' }, ...SWATCHES.map(sw)));
  update();
  return s;
}
