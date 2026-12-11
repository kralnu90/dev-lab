// The colour picker, laid out like Pixel Art's: the colour you had, the new colour and a hex box on top; a
// hue/saturation wheel (hue goes round with red at the top, colour gets stronger towards the edge; the disc is
// drawn at the current brightness) beside Brightness, Hue and Saturation sliders; then recent colours and swatches.
// Recent colours also show as dots on the wheel: tap one to start from it.
import { h, sheet } from '../../tileset-creator/js/ui.js';
import { hexToHsv, hsvToHex, hsvToRgb, cleanColor } from './model.js';
import { PALETTES, paletteById } from './palettes.js';

const DISC = 200; // the disc is rendered small and scaled up (it's a smooth gradient)

/** The wheel: draw({ h, s, v, markers }) and onPick(h, s) while dragging, onMarker(hex) for a dot. */
export function colorWheel({ onPick, onMarker } = {}) {
  const canvas = h('canvas', { class: 'wheel-canvas', role: 'slider', tabindex: 0, 'aria-label': 'Colour wheel: hue goes round, strength towards the edge' });
  const el = h('div', { class: 'wheel' }, canvas);
  const disc = document.createElement('canvas'); disc.width = disc.height = DISC;
  let discV = -1, state = { h: 0, s: 0, v: 1, markers: [] }, dots = [];

  function renderDisc(v) {
    if (v === discV) return;
    discV = v;
    const g = disc.getContext('2d'), img = g.createImageData(DISC, DISC), c = DISC / 2;
    for (let y = 0; y < DISC; y++) for (let x = 0; x < DISC; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, r = Math.hypot(dx, dy) / c;
      if (r > 1.01) continue;
      let hue = Math.atan2(dx, -dy) * 180 / Math.PI; if (hue < 0) hue += 360;
      const [R, G, B] = hsvToRgb(hue % 360, Math.min(1, r), v), o = (y * DISC + x) * 4;
      img.data[o] = R; img.data[o + 1] = G; img.data[o + 2] = B; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  const geom = () => { const w = canvas.width, pad = Math.round(w * 0.045); return { cx: w / 2, cy: w / 2, R: w / 2 - pad }; };
  const pos = (hue, s) => { const { cx, cy, R } = geom(), a = hue * Math.PI / 180; return { x: cx + Math.sin(a) * s * R, y: cy - Math.cos(a) * s * R }; };

  function draw(next) {
    state = next;
    const dpr = window.devicePixelRatio || 1, size = Math.max(120, Math.round((el.clientWidth || 260) * dpr));
    if (canvas.width !== size || canvas.height !== size) { canvas.width = canvas.height = size; }
    const g = canvas.getContext('2d'), { cx, cy, R } = geom();
    g.clearRect(0, 0, size, size);
    renderDisc(Math.round(next.v * 100) / 100);
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip(); g.imageSmoothingEnabled = true; g.drawImage(disc, cx - R, cy - R, R * 2, R * 2); g.restore();
    g.lineWidth = Math.max(1, dpr); g.strokeStyle = '#0008'; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    // recent colours as dots (repeats share one dot)
    const dotR = Math.max(5, size * 0.028);
    dots = [];
    for (const c of [...new Set(next.markers || [])]) {
      const [hh, ss] = hexToHsv(c), p = pos(hh, ss);
      dots.push({ ...p, c });
      g.beginPath(); g.arc(p.x, p.y, dotR, 0, Math.PI * 2); g.fillStyle = c; g.fill();
      g.lineWidth = 1.5 * dpr; g.strokeStyle = '#fff'; g.stroke();
      g.lineWidth = dpr; g.strokeStyle = '#000'; g.beginPath(); g.arc(p.x, p.y, dotR + 1.5 * dpr, 0, Math.PI * 2); g.stroke();
    }
    // the pick ring
    const p = pos(next.h, next.s), r = dotR * 1.6;
    g.lineWidth = 4 * dpr; g.strokeStyle = '#000'; g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2 * dpr; g.strokeStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.stroke();
    canvas.setAttribute('aria-valuetext', `hue ${Math.round(next.h)}°, saturation ${Math.round(next.s * 100)}%`);
  }

  const toCanvas = e => { const b = canvas.getBoundingClientRect(), k = canvas.width / b.width; return { x: (e.clientX - b.left) * k, y: (e.clientY - b.top) * k, k }; };
  const pickAt = (x, y) => {
    const { cx, cy, R } = geom(), dx = x - cx, dy = y - cy;
    let hue = Math.atan2(dx, -dy) * 180 / Math.PI; if (hue < 0) hue += 360;
    onPick && onPick(hue % 360, Math.min(1, Math.hypot(dx, dy) / R));
  };
  let dragging = false;
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    const { x, y, k } = toCanvas(e);
    let best = null, bd = 22 * k; // finger-sized hit area for the dots
    for (const d of dots) { const dd = Math.hypot(d.x - x, d.y - y); if (dd < bd) { bd = dd; best = d; } }
    if (best && onMarker) { onMarker(best.c); return; }
    dragging = true; canvas.setPointerCapture(e.pointerId); pickAt(x, y);
  });
  canvas.addEventListener('pointermove', e => { if (dragging) { const { x, y } = toCanvas(e); pickAt(x, y); } });
  const end = () => { dragging = false; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  // arrow keys: left/right turn the hue, up/down change the strength
  canvas.addEventListener('keydown', e => {
    const k = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key];
    if (!k || !onPick) return; e.preventDefault();
    onPick((state.h + k[0] + 360) % 360, Math.max(0, Math.min(1, state.s + k[1])));
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => draw(state)).observe(el);
  return { el, draw, canvas };
}

export function openColor(current, { onChange, recent = [], settings = null } = {}) {
  let [hue, sat, val] = hexToHsv(current);
  const s = sheet({ title: 'Colour', className: 'color-sheet', wide: true });
  const now = h('span', { class: 'cp-now', title: 'New' });
  const was = h('button', { class: 'cp-was', title: 'Back to the colour you had', 'aria-label': 'Back to the colour you had', style: { background: current } });
  const hex = h('input', { class: 'field hex', type: 'text', maxlength: 7, value: current, 'aria-label': 'Hex colour', spellcheck: 'false', autocapitalize: 'off' });
  const slider = (label, max, cls) => {
    const r = h('input', { type: 'range', class: 'cp-range ' + cls, min: 0, max, step: 1, 'aria-label': label });
    const v = h('span', { class: 'cp-val' });
    return { r, v, row: h('label', { class: 'cp-label' }, h('span', { class: 'cp-name' }, label, v), r) };
  };
  const B = slider('Brightness', 100, 'cp-v'), H = slider('Hue', 359, 'cp-h'), S = slider('Saturation', 100, 'cp-s');
  const wheel = colorWheel({
    onPick: (nh, ns) => { hue = nh; sat = ns; if (val < 0.05) val = 1; update(); }, // picking on a black disc brings the light back
    onMarker: c => { [hue, sat, val] = hexToHsv(c); update(); },
  });

  function update(fromHex = false) {
    const c = hsvToHex(hue, sat, val);
    now.style.background = c;
    if (!fromHex) hex.value = c;
    B.r.value = Math.round(val * 100); H.r.value = Math.round(hue) % 360; S.r.value = Math.round(sat * 100);
    B.v.textContent = Math.round(val * 100) + '%'; H.v.textContent = Math.round(hue) % 360 + '°'; S.v.textContent = Math.round(sat * 100) + '%';
    // the slider tracks show what each one does to this colour
    B.r.style.background = `linear-gradient(90deg, #000, ${hsvToHex(hue, sat, 1)})`;
    S.r.style.background = `linear-gradient(90deg, ${hsvToHex(hue, 0, val)}, ${hsvToHex(hue, 1, val)})`;
    H.r.style.background = `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map(d => hsvToHex(d, Math.max(sat, 0.15), Math.max(val, 0.25))).join(', ')})`;
    wheel.draw({ h: hue, s: sat, v: val, markers: recent });
    onChange && onChange(c);
  }
  B.r.oninput = () => { val = +B.r.value / 100; update(); };
  H.r.oninput = () => { hue = +H.r.value; update(); };
  S.r.oninput = () => { sat = +S.r.value / 100; update(); };
  hex.addEventListener('input', () => { const c = cleanColor(hex.value, null); if (c) { [hue, sat, val] = hexToHsv(c); update(true); } });
  was.onclick = () => { [hue, sat, val] = hexToHsv(current); update(); };
  const set = c => { [hue, sat, val] = hexToHsv(c); update(); };
  const sw = c => h('button', { class: 'cp-sw', style: { background: c }, 'aria-label': 'Colour ' + c, title: c, onclick: () => set(c) });
  // Palette presets: chips to choose one, its colours below (remembered).
  let palId = settings ? settings.get('palette', 'basic') : 'basic';
  const palRow = h('div', { class: 'chip-row pal-row', role: 'radiogroup', 'aria-label': 'Palette' });
  const palNote = h('p', { class: 'hint pal-note' }), palGrid = h('div', { class: 'cp-grid pal-grid' });
  const showPalette = () => {
    const P = paletteById(palId);
    palRow.replaceChildren(...PALETTES.map(x => h('button', { class: 'chip' + (x.id === P.id ? ' on' : ''), role: 'radio', 'aria-checked': String(x.id === P.id), onclick: () => { palId = x.id; settings && settings.set('palette', palId); showPalette(); } }, x.label)));
    palNote.textContent = P.note;
    palGrid.style.gridTemplateColumns = P.cols ? `repeat(${P.cols}, minmax(0, 44px))` : '';
    palGrid.replaceChildren(...P.colors.map(sw));
  };
  s.body.append(...[
    h('div', { class: 'cp-head' }, h('div', { class: 'cp-compare' }, was, now), hex),
    h('div', { class: 'cp-body' }, wheel.el, h('div', { class: 'cp-sliders' }, B.row, H.row, S.row,
      recent.length ? h('p', { class: 'hint' }, 'Dots on the wheel are your recent colours: tap one to start from it.') : null)),
    recent.length ? h('h3', {}, 'Recent') : null,
    recent.length ? h('div', { class: 'cp-grid' }, ...recent.map(sw)) : null,
    h('h3', {}, 'Palettes'), palRow, palNote, palGrid].filter(Boolean)); // (append would write "null" for the missing recent row)
  showPalette();
  update();
  return s;
}
