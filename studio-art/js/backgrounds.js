// Background presets (v0.19): textured papers, skies and gradients, and guide sheets (lined, graph, dots,
// isometric, comic pages, manga page, storyboard frames, screen tone, letterbox). Each is drawn at the
// painting's full size onto a locked "Background – …" layer at the bottom, so it exports, shows in PSDs and
// Storyboard, can be hidden, faded or painted on (unlock it), and Undo takes it away.
import { h, sheet } from '../../tileset-creator/js/ui.js';

export const BACKGROUNDS = [
  { id: 'canvas', group: 'paper', label: 'Canvas', sub: 'Woven texture, for paint' },
  { id: 'watercolour', group: 'paper', label: 'Watercolour paper', sub: 'Soft blotchy grain' },
  { id: 'kraft', group: 'paper', label: 'Kraft paper', sub: 'Brown with fibres' },
  { id: 'toned', group: 'paper', label: 'Toned grey', sub: 'Mid-tone: paint the lights' },
  { id: 'newsprint', group: 'paper', label: 'Sketchbook', sub: 'Off-white, fine grain' },
  { id: 'sky-day', group: 'sky', label: 'Day sky', sub: 'Blue to pale' },
  { id: 'sunset', group: 'sky', label: 'Sunset', sub: 'Purple, pink, gold' },
  { id: 'night', group: 'sky', label: 'Night sky', sub: 'Deep blue with stars' },
  { id: 'studio', group: 'sky', label: 'Studio grey', sub: 'Soft spotlight, dark edges' },
  { id: 'mist', group: 'sky', label: 'Morning mist', sub: 'Pale fog bands' },
  { id: 'lined', group: 'guide', label: 'Lined paper', sub: 'Rules and a margin' },
  { id: 'graph', group: 'guide', label: 'Graph paper', sub: 'Small and big squares' },
  { id: 'dots', group: 'guide', label: 'Dot grid', sub: 'Bullet-journal dots' },
  { id: 'iso', group: 'guide', label: 'Isometric grid', sub: 'For game tiles and rooms' },
  { id: 'comic6', group: 'guide', label: 'Comic page (6)', sub: 'Six even panels' },
  { id: 'comic4', group: 'guide', label: 'Comic page (4)', sub: 'Wide top, three below' },
  { id: 'manga', group: 'guide', label: 'Manga page', sub: 'Bleed, trim and safe lines' },
  { id: 'storyboard', group: 'guide', label: 'Storyboard', sub: 'Six 16:9 frames + notes' },
  { id: 'halftone', group: 'guide', label: 'Screen tone', sub: 'Comic dot shading' },
  { id: 'letterbox', group: 'guide', label: 'Cinema bars', sub: '2.39:1 widescreen frame' },
];
export const BG_GROUPS = [{ id: 'paper', label: 'Textured papers' }, { id: 'sky', label: 'Skies and gradients' }, { id: 'guide', label: 'Guides and templates' }];
export const BG_PREFIX = 'Background – ';
export const bgById = id => BACKGROUNDS.find(b => b.id === id) || null;

const rng = seed => () => { seed = (seed * 16807) % 2147483647; return (seed % 100000) / 100000; };
const BLUE = 'rgba(80,140,230,.55)';

/** Fine paper grain: random light and dark specks over the whole picture. */
function grain(g, w, h, amount, seed = 1, scale = 1) {
  const cw = Math.max(1, Math.round(w / scale)), ch = Math.max(1, Math.round(h / scale));
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const cg = c.getContext('2d'), img = cg.createImageData(cw, ch), R = rng(seed);
  for (let i = 0; i < img.data.length; i += 4) { const v = R(); const dark = v < 0.5; img.data[i] = img.data[i + 1] = img.data[i + 2] = dark ? 0 : 255; img.data[i + 3] = Math.round(Math.abs(v - 0.5) * 2 * 255 * amount); }
  cg.putImageData(img, 0, 0);
  g.save(); g.imageSmoothingEnabled = scale > 1; g.drawImage(c, 0, 0, w, h); g.restore();
}
function blotches(g, w, h, n, rMin, rMax, seed, colours) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, r = rMin + R() * (rMax - rMin), col = colours[Math.floor(R() * colours.length)];
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function lines(g, list, width, colour, dash) {
  g.save(); g.strokeStyle = colour; g.lineWidth = width; if (dash) g.setLineDash(dash);
  g.beginPath(); for (const [x1, y1, x2, y2] of list) { g.moveTo(x1, y1); g.lineTo(x2, y2); } g.stroke(); g.restore();
}
function vgrad(g, w, h, stops) { const gr = g.createLinearGradient(0, 0, 0, h); stops.forEach(([t, c]) => gr.addColorStop(t, c)); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
function panels(g, rects, u) {
  g.save(); g.fillStyle = '#ffffff'; for (const [x, y, w, h] of rects) g.fillRect(x, y, w, h);
  g.strokeStyle = '#111'; g.lineWidth = Math.max(2, 5 * u); for (const [x, y, w, h] of rects) g.strokeRect(x, y, w, h); g.restore();
}

/** Draw background `id` at w × h onto g (the layer is cleared first by the caller). */
export function drawBackground(g, id, w, h) {
  const u = Math.min(w, h) / 1000; // one "unit" ≈ a thousandth of the short side, so presets scale with the painting
  const R = rng(42);
  switch (id) {
    case 'canvas': {
      g.fillStyle = '#ece4d3'; g.fillRect(0, 0, w, h);
      const s = Math.max(3, Math.round(6 * u)), t = document.createElement('canvas'); t.width = t.height = s * 2;
      const tg = t.getContext('2d');
      tg.fillStyle = 'rgba(120,100,70,.16)'; tg.fillRect(0, 0, s * 2, s * 0.45); tg.fillRect(0, s, s * 2, s * 0.45);
      tg.fillStyle = 'rgba(255,255,255,.18)'; tg.fillRect(0, 0, s * 0.45, s * 2); tg.fillRect(s, 0, s * 0.45, s * 2);
      g.fillStyle = g.createPattern(t, 'repeat'); g.fillRect(0, 0, w, h);
      grain(g, w, h, 0.12, 3, Math.max(1, u * 1.5));
      break;
    }
    case 'watercolour':
      g.fillStyle = '#fbf8f1'; g.fillRect(0, 0, w, h);
      blotches(g, w, h, 420, 25 * u, 90 * u, 7, ['rgba(140,120,90,.03)', 'rgba(255,255,255,.4)', 'rgba(120,110,95,.022)']);
      grain(g, w, h, 0.18, 9, Math.max(1, u * 2));
      break;
    case 'kraft':
      g.fillStyle = '#c29a6b'; g.fillRect(0, 0, w, h);
      blotches(g, w, h, 160, 40 * u, 160 * u, 5, ['rgba(90,60,30,.07)', 'rgba(255,230,190,.08)']);
      g.save(); g.lineCap = 'round';
      for (let i = 0, n = Math.round(2600 * Math.max(0.05, w * h / 2e6)); i < n; i++) { const x = R() * w, y = R() * h, a = R() * Math.PI, l = (4 + R() * 16) * u; g.strokeStyle = R() < 0.5 ? 'rgba(80,50,20,.18)' : 'rgba(250,225,185,.2)'; g.lineWidth = Math.max(0.6, u * (0.5 + R())); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
      g.restore(); grain(g, w, h, 0.12, 11, Math.max(1, u * 1.5));
      break;
    case 'toned': g.fillStyle = '#9f9a92'; g.fillRect(0, 0, w, h); grain(g, w, h, 0.14, 13, Math.max(1, u * 1.5)); break;
    case 'newsprint': g.fillStyle = '#f3efe4'; g.fillRect(0, 0, w, h); blotches(g, w, h, 120, 50 * u, 200 * u, 17, ['rgba(160,140,100,.04)']); grain(g, w, h, 0.1, 19, Math.max(1, u)); break;
    case 'sky-day': vgrad(g, w, h, [[0, '#3f7fcf'], [0.55, '#8dbfee'], [1, '#d9ecfb']]); break;
    case 'sunset': vgrad(g, w, h, [[0, '#2b1d52'], [0.38, '#8a3c7a'], [0.62, '#e0646a'], [0.82, '#f7a64e'], [1, '#ffe2a0']]); break;
    case 'night': {
      vgrad(g, w, h, [[0, '#03050e'], [0.7, '#141c3c'], [1, '#26315c']]);
      for (let i = 0; i < Math.round(900 * w * h / 2e6); i++) { const x = R() * w, y = R() * h * 0.85, r = (0.4 + R() * R() * 2.2) * Math.max(1, u * 1.4); g.fillStyle = `rgba(255,255,${220 + Math.round(R() * 35)},${0.35 + R() * 0.65})`; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
      break;
    }
    case 'studio': { const gr = g.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.42, Math.hypot(w, h) * 0.6); gr.addColorStop(0, '#a6a6ab'); gr.addColorStop(0.6, '#6c6c73'); gr.addColorStop(1, '#2c2c32'); g.fillStyle = gr; g.fillRect(0, 0, w, h); grain(g, w, h, 0.05, 23, Math.max(1, u * 2)); break; }
    case 'mist':
      vgrad(g, w, h, [[0, '#c9d6de'], [0.5, '#e7edf0'], [1, '#f7f8f9']]);
      blotches(g, w, h, 60, 160 * u, 420 * u, 29, ['rgba(255,255,255,.2)', 'rgba(205,215,225,.07)']);
      break;
    case 'lined': {
      const s = 34 * u, list = [];
      for (let y = s * 3; y < h; y += s) list.push([0, y, w, y]);
      lines(g, list, Math.max(1, 1.4 * u), BLUE);
      lines(g, [[w * 0.12, 0, w * 0.12, h]], Math.max(1, 1.6 * u), 'rgba(220,70,80,.6)');
      break;
    }
    case 'graph': {
      const s = 20 * u, minor = [], major = [];
      for (let x = 0, i = 0; x <= w; x += s, i++) (i % 5 ? minor : major).push([x, 0, x, h]);
      for (let y = 0, i = 0; y <= h; y += s, i++) (i % 5 ? minor : major).push([0, y, w, y]);
      lines(g, minor, Math.max(0.6, 0.8 * u), 'rgba(80,140,230,.28)'); lines(g, major, Math.max(1, 1.4 * u), BLUE);
      break;
    }
    case 'dots': { const s = 30 * u, r = Math.max(1, 1.8 * u); g.fillStyle = 'rgba(70,80,110,.5)'; for (let y = s; y < h; y += s) for (let x = s; x < w; x += s) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); } break; }
    case 'iso': {
      const s = 40 * u, t = Math.tan(Math.PI / 6), list = [], span = w * t + h;
      for (let c = -span; c <= span; c += s) { list.push([0, c, w, c + w * t]); list.push([0, c + w * t, w, c]); }
      for (let x = 0; x <= w; x += s / t / 2) list.push([x, 0, x, h]);
      lines(g, list, Math.max(0.7, 0.9 * u), 'rgba(80,140,230,.35)');
      break;
    }
    case 'comic6': {
      const m = 0.06 * Math.min(w, h), gut = 0.022 * Math.min(w, h), cw = (w - 2 * m - gut) / 2, ch = (h - 2 * m - 2 * gut) / 3, rects = [];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) rects.push([m + c * (cw + gut), m + r * (ch + gut), cw, ch]);
      panels(g, rects, u);
      break;
    }
    case 'comic4': {
      const m = 0.06 * Math.min(w, h), gut = 0.022 * Math.min(w, h), iw = w - 2 * m, top = (h - 2 * m - gut) * 0.42, low = h - 2 * m - gut - top, cw = (iw - 2 * gut) / 3;
      panels(g, [[m, m, iw, top], ...[0, 1, 2].map(i => [m + i * (cw + gut), m + top + gut, cw, low])], u);
      break;
    }
    case 'manga': {
      const s = Math.min(w, h), bleed = 0.03 * s, safe = 0.09 * s;
      g.save(); g.strokeStyle = 'rgba(220,70,80,.7)'; g.lineWidth = Math.max(1, 1.5 * u); g.strokeRect(bleed, bleed, w - 2 * bleed, h - 2 * bleed); // trim
      g.strokeStyle = BLUE; g.setLineDash([10 * u, 6 * u]); g.strokeRect(safe, safe, w - 2 * safe, h - 2 * safe); g.restore(); // safe area
      const mk = Math.max(8, 24 * u);
      lines(g, [[w / 2 - mk, bleed / 2, w / 2 + mk, bleed / 2], [w / 2, 0, w / 2, bleed], [w / 2 - mk, h - bleed / 2, w / 2 + mk, h - bleed / 2], [w / 2, h - bleed, w / 2, h], [bleed / 2, h / 2 - mk, bleed / 2, h / 2 + mk], [0, h / 2, bleed, h / 2], [w - bleed / 2, h / 2 - mk, w - bleed / 2, h / 2 + mk], [w - bleed, h / 2, w, h / 2]], Math.max(1, 1.2 * u), 'rgba(40,40,40,.8)');
      break;
    }
    case 'storyboard': {
      const cols = w >= h ? 3 : 2, rows = w >= h ? 2 : 3, m = 0.05 * Math.min(w, h), gut = 0.03 * Math.min(w, h);
      const cellW = (w - 2 * m - (cols - 1) * gut) / cols, cellH = (h - 2 * m - (rows - 1) * gut) / rows;
      const fw = Math.min(cellW, (cellH * 0.72) * 16 / 9), fh = fw * 9 / 16, rects = [], notes = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = m + c * (cellW + gut) + (cellW - fw) / 2, y = m + r * (cellH + gut);
        rects.push([x, y, fw, fh]);
        for (let k = 1; k <= 3; k++) { const ly = y + fh + (cellH - fh) * k / 4; notes.push([x, ly, x + fw, ly]); }
      }
      panels(g, rects, u * 0.7); lines(g, notes, Math.max(1, u), 'rgba(80,90,120,.4)');
      g.save(); g.fillStyle = 'rgba(40,40,60,.7)'; g.font = `bold ${Math.round(22 * u)}px system-ui, sans-serif`; g.textBaseline = 'top';
      rects.forEach(([x, y], i) => g.fillText(String(i + 1), x + 8 * u, y + 6 * u)); g.restore();
      break;
    }
    case 'halftone': {
      const s = 14 * u; g.fillStyle = 'rgba(30,30,40,.55)';
      for (let y = 0, row = 0; y < h + s; y += s * 0.866, row++) for (let x = (row % 2) * s / 2; x < w + s; x += s) { const r = s * 0.28 * (0.35 + 0.65 * (y / h)); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
      break;
    }
    case 'letterbox': { const fh = Math.min(h, w / 2.39), bar = (h - fh) / 2; g.fillStyle = '#000'; if (bar > 0) { g.fillRect(0, 0, w, bar); g.fillRect(0, h - bar, w, bar); } lines(g, [[w / 3, bar, w / 3, h - bar], [2 * w / 3, bar, 2 * w / 3, h - bar], [0, bar + fh / 3, w, bar + fh / 3], [0, bar + 2 * fh / 3, w, bar + 2 * fh / 3]], Math.max(1, u), 'rgba(255,255,255,.18)'); break; }
    default: break;
  }
}

/** Is this background see-through (lines over the paper) rather than a full picture? */
export const bgIsOverlay = id => (bgById(id) || {}).group === 'guide';

/** The background chooser (tiles with small previews, in groups). onPick(id). */
export function backgroundTiles(onPick, { paper = '#ffffff' } = {}) {
  return h('div', { class: 'bg-groups' }, ...BG_GROUPS.map(gr => h('div', {},
    h('h3', {}, gr.label),
    h('div', { class: 'grid bg-grid' }, ...BACKGROUNDS.filter(b => b.group === gr.id).map(b => {
      const c = h('canvas', { class: 'bg-prev', width: 150, height: 100 });
      const g = c.getContext('2d');
      if (gr.id === 'guide') { g.fillStyle = paper || '#ffffff'; g.fillRect(0, 0, 150, 100); }
      drawBackground(g, b.id, 150, 100);
      return h('button', { class: 'tile bg-tile', 'aria-label': 'Background: ' + b.label, onclick: () => onPick(b.id) }, c, h('span', { class: 'lbl' }, b.label), h('span', { class: 'sub' }, b.sub));
    })))));
}

export function openBackgroundSheet(onPick, opts) {
  const s = sheet({ title: 'Backgrounds', wide: true });
  s.body.append(h('p', { class: 'hint' }, 'Goes on a locked "Background" layer at the bottom: hide it, fade it, or unlock it to paint on it. Undo takes it away.'),
    backgroundTiles(id => { s.close(); onPick(id); }, opts));
  return s;
}
