// Sprite sheet templates for the Practice library: grids for game assets.
//   anim  – walk / run / attack / idle cycles: rows are directions, columns are frames, a faint chibi mannequin in
//           every frame at the same size and on the same ground line, so the frames don't jitter when played.
//   icons – a 4 × 4 item-icon sheet with safe areas, centre marks, names and ghost outlines of some items.
//   tiles – a 4 × 4 terrain tile set: all 16 ways the four corners can be grass or dirt (a "corner" or Wang set).
//           Each tile's zone is worked out from its corners, so neighbouring tiles always match along their edges.
// Smooth versions open as a Studio Art painting; pixel versions (16, 32 or 64 per cell) open in Pixel Art.
import { h, toast, sheet, tileBtn, downloadBlob } from '../../tileset-creator/js/ui.js';
import { newPainting, newLayer } from './model.js';
import { savePainting } from './storage.js';
import { canvasToBlob } from './export.js';
import { asepriteBytes, handOffToPixelArt } from './lab-io.js';
import { mannequin, PROPS, MAN_PALETTE } from './practice-extra.js';
import { drawLines, pixelTemplate, templateById, objectBox, coachHelpers } from './practice.js';

const C = 400;                      // smooth cell size in pixels
const BOX = { x0: 280, y0: 0, x1: 1320, y1: 1040 };   // the frame's square on the 1600 × 1200 page space
const GROUND = 1010, GRID = '#9aa3b5', INK = '#24252d';
const S = PROPS.chibi;

/* ------------------------------------------------------------------ animation frames */

const front = (o = {}) => ({ view: 'front', torso: 180, head: 180, arm: { l: [-8, -4], r: [8, 4] }, leg: { l: [-3, -2], r: [3, 2] }, ...o });
const back = (o = {}) => ({ ...front(o), view: 'back' });
const side = (o = {}) => ({ view: 'side', torso: 178, head: 179, arm: { n: [0, 6], f: [0, 6] }, leg: { n: [2, 0], f: [-2, -2] }, ...o });

const WALK_FRONT = [
  { leg: { l: [12, -16], r: [3, 2] } }, { bob: -0.07 }, { leg: { l: [-3, -2], r: [-12, 16] } }, { bob: -0.07 },
];
const WALK_SIDE = [
  { arm: { n: [-22, -8], f: [24, 40] }, leg: { n: [26, 6], f: [-22, -12] } },
  { leg: { n: [2, 0], f: [18, -42] }, bob: -0.07 },
  { arm: { n: [24, 40], f: [-22, -8] }, leg: { n: [-22, -12], f: [26, 6] } },
  { leg: { n: [18, -42], f: [2, 0] }, bob: -0.07 },
];
const RUN_SIDE = [
  { arm: { n: [-45, -10], f: [50, 130] }, leg: { n: [40, 5], f: [-35, -62] } },
  { arm: { n: [-20, 30], f: [30, 100] }, leg: { n: [62, -20], f: [-50, -100] }, bob: -0.15 },
  { arm: { n: [50, 130], f: [-45, -10] }, leg: { n: [-35, -62], f: [40, 5] } },
  { arm: { n: [30, 100], f: [-20, 30] }, leg: { n: [-50, -100], f: [62, -20] }, bob: -0.15 },
].map(f => ({ torso: 165, head: 170, ...f }));
const ATTACK_SIDE = [
  { torso: 178, arm: { n: [40, 100], f: [35, 95] }, leg: { n: [18, 2], f: [-14, -6] }, sword: 125 },
  { torso: 172, arm: { n: [150, 172], f: [140, 165] }, leg: { n: [30, 2], f: [-26, -14] }, sword: 205 },
  { torso: 160, arm: { n: [80, 90], f: [75, 88] }, leg: { n: [40, 4], f: [-30, -20] }, sword: 90 },
  { torso: 158, arm: { n: [40, 30], f: [35, 25] }, leg: { n: [40, 4], f: [-30, -20] }, sword: 40 },
];
const IDLE = [{}, { bob: -0.04, arm: { l: [-12, -6], r: [12, 6] }, armSide: { n: [4, 10], f: [-2, 6] } }];

/** Rows: [label, arrow, make(frameIndex) → { pose, face }]. */
const row = (label, arrow, frames, base, face = 1) => ({ label, arrow, frames: frames.map(f => ({ pose: base(f), face, bob: f.bob || 0 })) });
const sideIdle = f => side(f.armSide ? { arm: f.armSide } : {});

export const SHEETS = [
  { id: 'sheet-walk', kind: 'sheet', type: 'anim', title: 'Walk cycle', icon: '🚶', cat: 'sheets', k: 230,
    blurb: '4 directions × 4 frames, the classic top-down RPG walk.',
    rows: [row('Down', '↓', WALK_FRONT, front), row('Left', '←', WALK_SIDE, side, -1), row('Right', '→', WALK_SIDE, side), row('Up', '↑', WALK_FRONT, back)] },
  { id: 'sheet-run', kind: 'sheet', type: 'anim', title: 'Run cycle', icon: '🏃', cat: 'sheets', k: 215,
    blurb: 'Side-on run, left and right, 4 frames: contact, flight, contact, flight.',
    rows: [row('Left', '←', RUN_SIDE, side, -1), row('Right', '→', RUN_SIDE, side)] },
  { id: 'sheet-attack', kind: 'sheet', type: 'anim', title: 'Sword attack', icon: '⚔️', cat: 'sheets', k: 190,
    blurb: 'Ready, wind-up, swing, follow-through: left and right.',
    rows: [row('Left', '←', ATTACK_SIDE, side, -1), row('Right', '→', ATTACK_SIDE, side)] },
  { id: 'sheet-idle', kind: 'sheet', type: 'anim', title: 'Idle bob', icon: '🧍', cat: 'sheets', k: 230,
    blurb: 'A gentle 2-frame breathing bob in all 4 directions: the easiest animation to start with.',
    rows: [row('Down', '↓', IDLE, front), row('Left', '←', IDLE, sideIdle, -1), row('Right', '→', IDLE, sideIdle), row('Up', '↑', IDLE, back)] },
  { id: 'sheet-faces', kind: 'sheet', type: 'faces', title: 'Expressions', icon: '😃', cat: 'sheets', minPx: 64,
    blurb: '8 heads with guide lines (eye line, centre line, nose and mouth lines) for 8 expressions of the same character.' },
  { id: 'sheet-faces-chibi', kind: 'sheet', type: 'faces', chibi: true, title: 'Chibi expressions', icon: '🥹', cat: 'sheets', minPx: 64,
    blurb: 'The same 8 expressions on big chibi heads: low eye line, big eyes, tiny mouth. Matches the chibi sprites.' },
  { id: 'sheet-icons', kind: 'sheet', type: 'icons', title: 'Item icons', icon: '🎒', cat: 'sheets',
    blurb: '16 inventory icons with safe areas. Six have ghost outlines from the library to start from.',
    items: [['Potion', 'potion'], ['Sword', 'sword'], ['Shield'], ['Key'], ['Coin'], ['Gem', 'crystal'], ['Scroll'], ['Bow'], ['Bomb'], ['Apple', 'apple'], ['Mushroom', 'mushroom'], ['Ring'], ['Helmet'], ['Boots'], ['Book'], ['Chest', 'chest']] },
  { id: 'sheet-tiles', kind: 'sheet', type: 'tiles', title: 'Terrain tiles', icon: '🧱', cat: 'sheets',
    blurb: 'Grass on dirt: all 16 corner combinations, so any map can be tiled with no gaps or seams.',
    palette: [['Grass', '#5aa84a'], ['Grass dark', '#2f6b3a'], ['Grass light', '#a8d86a'], ['Dirt', '#a8784a'], ['Dirt dark', '#6a4428'], ['Dirt light', '#d4a874']] },
];
export const sheetById = id => SHEETS.find(s => s.id === id) || null;
export const SHEET_CAT = { id: 'sheets', title: 'Sprite sheets', icon: '🎞️', blurb: 'Grids for game assets: animation cycles with a mannequin in every frame, expression sheets, item icons and seamless terrain tiles.' };
export const dims = t => t.type === 'anim' ? { cols: t.rows[0].frames.length, rows: t.rows.length } : t.type === 'faces' ? { cols: 4, rows: 2 } : { cols: 4, rows: 4 };

/* ------------------------------------------------------------------ faces */

// brow: [inner end up (+) / down (−), whole brow up (−) / down (+)] in head heights; browR: the right brow alone.
export const EXPRESSIONS = [
  ['Neutral', { brow: [0, 0], eye: 'open', mouth: 'flat' }, 'The baseline: relaxed brows, eyes open, mouth closed.'],
  ['Happy', { brow: [0.02, -0.04], eye: 'happy', mouth: 'smile' }, 'Cheeks push the eyes into upside-down Us; the mouth curves up.'],
  ['Sad', { brow: [0.09, 0], eye: 'half', mouth: 'frown' }, 'Inner ends of the brows go UP. That one change reads as sad or worried.'],
  ['Angry', { brow: [-0.08, 0.02], eye: 'narrow', mouth: 'grit' }, 'Inner ends of the brows go DOWN into a V; eyes narrow.'],
  ['Surprised', { brow: [0, -0.07], eye: 'wide', mouth: 'o' }, 'Brows shoot up, eyes go wide with small pupils, mouth an O.'],
  ['Smug', { brow: [0, 0], browR: -0.06, eye: 'half', mouth: 'smirk' }, 'One brow up, heavy lids, one side of the mouth up.'],
  ['Determined', { brow: [-0.04, 0.01], eye: 'narrow', mouth: 'firm' }, 'A little bit angry, a lot focused: brows down slightly, mouth set.'],
  ['Sleepy', { brow: [0.03, 0.02], eye: 'closed', mouth: 'small' }, 'Closed eyes curve down; everything droops a little.'],
];
const HINT = '#e0607a';
/** Head measurements in a cell at (x, y) of size c. */
function headOf(x, y, c, chibi) {
  const cx = x + c / 2;
  if (chibi) { const cy = y + c * 0.47, rx = c * 0.34, ry = c * 0.31; return { cx, cy, rx, ry, eyeY: cy + ry * 0.2, mouthY: cy + ry * 0.58, noseY: null, ex: rx * 0.44, eh: ry * 0.24, mw: rx * 0.22, chibi }; }
  const cy = y + c * 0.45, rx = c * 0.25, ry = c * 0.33;
  return { cx, cy, rx, ry, eyeY: cy, mouthY: cy + ry * 0.62, noseY: cy + ry * 0.38, ex: rx * 0.42, eh: ry * 0.075, mw: rx * 0.34, chibi };
}
function headPath(H) {
  const p = new Path2D(), { cx, cy, rx, ry } = H;
  p.moveTo(cx - rx, cy);
  p.bezierCurveTo(cx - rx, cy - ry * 1.33, cx + rx, cy - ry * 1.33, cx + rx, cy);
  if (H.chibi) p.bezierCurveTo(cx + rx, cy + ry * 1.25, cx - rx, cy + ry * 1.25, cx - rx, cy);
  else p.bezierCurveTo(cx + rx, cy + ry * 0.75, cx + rx * 0.35, cy + ry, cx, cy + ry), p.bezierCurveTo(cx - rx * 0.35, cy + ry, cx - rx, cy + ry * 0.75, cx - rx, cy);
  p.closePath();
  return p;
}
/** The head with its guide lines. */
function drawHead(g, H, lw, { pixel = false } = {}) {
  const { cx, cy, rx, ry } = H;
  g.save(); g.lineCap = 'round'; g.strokeStyle = '#2a62c9'; g.lineWidth = lw;
  g.stroke(headPath(H));
  if (pixel) {
    // Tiny sprites: no dashed lines (they turn into blobs), just ticks inside the outline where each line goes.
    const t = rx * 0.16; g.lineCap = 'butt';
    for (const y of [H.eyeY, H.mouthY, H.noseY].filter(v => v != null)) { g.beginPath(); g.moveTo(cx - rx * (y === H.eyeY ? 0.98 : 0.62), y); g.lineTo(cx - rx * (y === H.eyeY ? 0.98 : 0.62) + t, y); g.moveTo(cx + rx * (y === H.eyeY ? 0.98 : 0.62), y); g.lineTo(cx + rx * (y === H.eyeY ? 0.98 : 0.62) - t, y); g.stroke(); }
    g.beginPath(); g.moveTo(cx, cy - ry * (H.chibi ? 0.98 : 1.0) + lw * 0.5); g.lineTo(cx, cy - ry * (H.chibi ? 0.98 : 1.0) + lw * 0.5 + t); g.stroke();
    g.restore(); return;
  }
  g.lineWidth = lw * 0.6; g.setLineDash([lw * 3, lw * 2.5]);
  g.beginPath(); g.moveTo(cx, cy - ry * 1.05); g.lineTo(cx, cy + ry * (H.chibi ? 0.95 : 1)); g.stroke();
  g.beginPath(); g.moveTo(cx - rx, H.eyeY); g.lineTo(cx + rx, H.eyeY); g.stroke();
  if (H.noseY) { g.beginPath(); g.moveTo(cx - rx * 0.4, H.noseY); g.lineTo(cx + rx * 0.4, H.noseY); g.stroke(); }
  g.beginPath(); g.moveTo(cx - rx * 0.5, H.mouthY); g.lineTo(cx + rx * 0.5, H.mouthY); g.stroke();
  g.setLineDash([]); g.lineWidth = lw * 0.8;
  if (!H.chibi) for (const sg of [-1, 1]) { g.beginPath(); g.ellipse(cx + sg * rx * 1.04, (H.eyeY + H.noseY) / 2, rx * 0.1, ry * 0.18, 0, 0, Math.PI * 2); g.stroke(); }
  const ny = cy + ry * (H.chibi ? 0.92 : 0.97), nw = rx * (H.chibi ? 0.3 : 0.38);
  g.beginPath(); g.moveTo(cx - nw, ny); g.lineTo(cx - nw * 0.9, ny + ry * 0.32); g.moveTo(cx + nw, ny); g.lineTo(cx + nw * 0.9, ny + ry * 0.32); g.stroke();
  g.restore();
}
/** The expression's brows, eyes and mouth (the hint to peek at). */
function drawExpression(g, H, ex, lw) {
  const [, e] = ex, { cx, ry } = H;
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = HINT; g.fillStyle = HINT; g.lineWidth = lw;
  const browY = H.eyeY - (H.chibi ? H.eh * 1.35 : ry * 0.2), bw = H.ex * (H.chibi ? 0.5 : 0.55);
  for (const sg of [-1, 1]) {
    const ox = cx + sg * H.ex, raise = (sg > 0 && e.browR != null ? e.browR : e.brow[1]) * ry * 2.2, tilt = e.brow[0] * ry * 2.2;
    g.beginPath(); g.moveTo(ox + sg * bw, browY + raise + tilt * 0.3); g.quadraticCurveTo(ox, browY + raise - ry * 0.02, ox - sg * bw, browY + raise - tilt); g.stroke();
    const w = H.ex * (H.chibi ? 0.4 : 0.36), hh = H.eh;
    g.beginPath();
    if (e.eye === 'happy') { g.moveTo(ox - w, H.eyeY + hh * 0.3); g.quadraticCurveTo(ox, H.eyeY - hh * 1.4, ox + w, H.eyeY + hh * 0.3); g.stroke(); }
    else if (e.eye === 'closed') { g.moveTo(ox - w, H.eyeY - hh * 0.2); g.quadraticCurveTo(ox, H.eyeY + hh * 1.1, ox + w, H.eyeY - hh * 0.2); g.stroke(); }
    else {
      const k = e.eye === 'wide' ? 1.35 : e.eye === 'narrow' ? 0.55 : 1;
      g.ellipse(ox, H.eyeY, w, hh * k, 0, 0, Math.PI * 2); g.stroke();
      const pr = Math.min(w, hh * k) * (e.eye === 'wide' ? 0.45 : 0.7);
      g.beginPath(); g.arc(ox, H.eyeY + (e.eye === 'half' ? hh * 0.2 : 0), pr, 0, Math.PI * 2); g.fill();
      if (e.eye === 'half') { g.beginPath(); g.moveTo(ox - w * 1.05, H.eyeY - hh * 0.1); g.lineTo(ox + w * 1.05, H.eyeY - hh * 0.1); g.stroke(); }
    }
  }
  const m = H.mw, y = H.mouthY;
  g.beginPath();
  if (e.mouth === 'flat') { g.moveTo(cx - m, y); g.lineTo(cx + m, y); g.stroke(); }
  else if (e.mouth === 'smile') { g.moveTo(cx - m * 1.3, y - ry * 0.05); g.quadraticCurveTo(cx, y + ry * 0.2, cx + m * 1.3, y - ry * 0.05); g.stroke(); }
  else if (e.mouth === 'frown') { g.moveTo(cx - m, y + ry * 0.05); g.quadraticCurveTo(cx, y - ry * 0.1, cx + m, y + ry * 0.05); g.stroke(); }
  else if (e.mouth === 'o') { g.ellipse(cx, y + ry * 0.02, m * 0.45, ry * 0.09, 0, 0, Math.PI * 2); g.stroke(); }
  else if (e.mouth === 'grit') { g.rect(cx - m, y - ry * 0.04, m * 2, ry * 0.08); g.stroke(); g.beginPath(); g.moveTo(cx - m, y); g.lineTo(cx + m, y); g.stroke(); }
  else if (e.mouth === 'smirk') { g.moveTo(cx - m, y + ry * 0.02); g.quadraticCurveTo(cx + m * 0.3, y + ry * 0.04, cx + m * 1.1, y - ry * 0.08); g.stroke(); }
  else if (e.mouth === 'firm') { g.moveTo(cx - m * 0.8, y + ry * 0.02); g.lineTo(cx + m * 0.8, y + ry * 0.02); g.stroke(); }
  else { g.ellipse(cx, y, m * 0.3, ry * 0.045, 0, 0, Math.PI * 2); g.stroke(); }
  g.restore();
}

/** One frame as a template on the page space, always at the same size and ground line. */
function frameTemplate(t, r, c) {
  const f = t.rows[r].frames[c];
  const hipY = GROUND - (S.th + S.sh + 0.13) * t.k + f.bob * t.k;
  return {
    id: `${t.id}-${r}-${c}`, title: t.title, palette: MAN_PALETTE, kind: 'frame', box: BOX,
    build() { const m = mannequin(f.pose, S, t.k, 800, hipY, f.face, { guides: false, chibi: true }); return { lines: m.lines, forms: m.forms, cast: null }; },
  };
}

/* ------------------------------------------------------------------ tiles: the 16 corner combinations */

// Corner bits: top-left 8, top-right 4, bottom-left 2, bottom-right 1. Tile i in reading order has corners i.
export const ORDER = [0b0001, 0b0011, 0b0010, 0b1110, 0b0101, 0b1111, 0b1010, 0b1101, 0b0100, 0b1100, 0b1000, 0b1011, 0b0000, 0b0110, 0b1001, 0b0111];
const corners = bits => [(bits >> 3) & 1, (bits >> 2) & 1, (bits >> 1) & 1, bits & 1];
/** How grassy a point in a tile is (u, v from 0 to 1), from its corners: smooth, and it only depends on the two corners of an edge along that edge. */
export function grassAt(bits, u, v) {
  const [tl, tr, bl, br] = corners(bits);
  return tl * (1 - u) * (1 - v) + tr * u * (1 - v) + bl * (1 - u) * v + br * u * v;
}
const tileName = bits => ({ 0: 'All dirt', 15: 'All grass' })[bits] || ['', 'corner', 'edge', 'inner corner'][corners(bits).reduce((a, b) => a + b, 0)] || '';

/* ------------------------------------------------------------------ smooth sheet */

function drawGrid(g, t) {
  const { cols, rows } = dims(t), W = cols * C, Hh = rows * C, s = C / (BOX.x1 - BOX.x0);
  g.save(); g.lineCap = 'round';
  g.font = '600 20px system-ui, -apple-system, "Segoe UI", sans-serif'; g.textBaseline = 'top';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * C, y = r * C;
    if (t.type === 'anim') {
      const gy = y + (GROUND - BOX.y0) * s;
      g.strokeStyle = 'rgba(154,163,181,.8)'; g.lineWidth = 2; g.setLineDash([10, 8]);
      g.beginPath(); g.moveTo(x + 20, gy); g.lineTo(x + C - 20, gy); g.stroke();
      g.strokeStyle = 'rgba(154,163,181,.45)'; g.beginPath(); g.moveTo(x + C / 2, y + 30); g.lineTo(x + C / 2, gy); g.stroke();
      g.setLineDash([]); g.fillStyle = GRID;
      g.fillText(c === 0 ? `${t.rows[r].arrow} ${t.rows[r].label} · 1` : String(c + 1), x + 10, y + 8);
    } else if (t.type === 'faces') {
      g.fillStyle = GRID; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(EXPRESSIONS[r * cols + c][0], x + C / 2, y + C - 6); g.textAlign = 'left'; g.textBaseline = 'top';
    } else if (t.type === 'icons') {
      const m = C * 0.1;
      g.strokeStyle = 'rgba(154,163,181,.7)'; g.lineWidth = 2; g.setLineDash([10, 8]); g.strokeRect(x + m, y + m, C - 2 * m, C - 2 * m); g.setLineDash([]);
      g.beginPath(); g.moveTo(x + C / 2 - 12, y + C / 2); g.lineTo(x + C / 2 + 12, y + C / 2); g.moveTo(x + C / 2, y + C / 2 - 12); g.lineTo(x + C / 2, y + C / 2 + 12); g.stroke();
      g.fillStyle = GRID; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(t.items[r * cols + c][0], x + C / 2, y + C - 6); g.textAlign = 'left'; g.textBaseline = 'top';
    } else {
      const bits = ORDER[r * cols + c];
      g.fillStyle = GRID; g.fillText(tileName(bits), x + 10, y + 8);
      g.strokeStyle = 'rgba(154,163,181,.9)'; g.lineWidth = 3;   // seam ticks: these points must match the neighbour
      for (const [px, py, dx, dy] of [[x + C / 2, y, 0, 1], [x + C / 2, y + C, 0, -1], [x, y + C / 2, 1, 0], [x + C, y + C / 2, -1, 0]]) { g.beginPath(); g.moveTo(px, py); g.lineTo(px + dx * 16, py + dy * 16); g.stroke(); }
      corners(bits).forEach((on, i) => { const cx = x + (i % 2 ? C - 14 : 14), cy = y + (i > 1 ? C - 14 : 34); g.fillStyle = on ? '#4f9a3c' : '#a8784a'; g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.fill(); });
    }
  }
  g.strokeStyle = '#7d8598'; g.lineWidth = 3;
  for (let c = 0; c <= cols; c++) { g.beginPath(); g.moveTo(c * C, 0); g.lineTo(c * C, Hh); g.stroke(); }
  for (let r = 0; r <= rows; r++) { g.beginPath(); g.moveTo(0, r * C); g.lineTo(W, r * C); g.stroke(); }
  g.restore();
}

/** Mannequins (anim), ghost outlines (icons) or grass/dirt zones (tiles). */
function drawGuides(g, t) {
  const { cols, rows } = dims(t);
  if (t.type === 'anim') {
    const s = C / (BOX.x1 - BOX.x0);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      g.save(); g.beginPath(); g.rect(c * C, r * C, C, C); g.clip();
      g.translate(c * C, r * C); g.scale(s, s); g.translate(-BOX.x0, -BOX.y0);
      drawLines(g, frameTemplate(t, r, c), { title: false }); g.restore();
    }
  } else if (t.type === 'faces') {
    for (let i = 0; i < 8; i++) drawHead(g, headOf((i % cols) * C, Math.floor(i / cols) * C, C, t.chibi), 5);
  } else if (t.type === 'icons') {
    t.items.forEach(([, id], i) => {
      const tpl = id && templateById(id); if (!tpl) return;
      const b = objectBox(tpl, 'tl'), side = Math.max(b.x1 - b.x0, b.y1 - b.y0), s = (C * 0.72) / side;
      const x = (i % cols) * C, y = Math.floor(i / cols) * C;
      g.save(); g.translate(x + C / 2, y + C / 2); g.scale(s, s); g.translate(-(b.x0 + b.x1) / 2, -(b.y0 + b.y1) / 2);
      drawLines(g, tpl, { title: false }); g.restore();
    });
  } else {
    const step = 4;
    for (let i = 0; i < 16; i++) {
      const x0 = (i % 4) * C, y0 = Math.floor(i / 4) * C, bits = ORDER[i];
      for (let y = 0; y < C; y += step) for (let x = 0; x < C; x += step) {
        g.fillStyle = grassAt(bits, (x + step / 2) / C, (y + step / 2) / C) >= 0.5 ? '#a8d88a' : '#e2c8a4';
        g.fillRect(x0 + x, y0 + y, step, step);
      }
    }
  }
}

export function sheetThumb(t, w = 240) {
  const { cols, rows } = dims(t), c = document.createElement('canvas'), k = w / (cols * C);
  c.width = w; c.height = Math.round(rows * C * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.scale(k, k); drawGuides(g, t); drawGrid(g, t);
  return c;
}

const links = settings => settings.get('lessons', {});
function setLink(settings, pid, patch) { const all = links(settings); all[pid] = { ...(all[pid] || {}), ...patch }; settings.set('lessons', all); }

export async function buildSheetPainting(t) {
  const { cols, rows } = dims(t), W = cols * C, Hh = rows * C;
  const draw = async fn => { const c = document.createElement('canvas'); c.width = W; c.height = Hh; fn(c.getContext('2d')); return canvasToBlob(c); };
  const p = newPainting({ name: `Sheet · ${t.title}`, w: W, h: Hh, paper: '#ffffff' });
  const grid = newLayer('Grid', { locked: true, data: await draw(g => drawGrid(g, t)) });
  const guides = newLayer(t.type === 'anim' ? 'Mannequins' : t.type === 'icons' ? 'Ghosts' : 'Zones', { locked: true, opacity: t.type === 'tiles' ? 0.5 : 0.45, data: await draw(g => drawGuides(g, t)) });
  if (t.type === 'tiles') { const tiles = newLayer('Tiles'); p.layers = [guides, tiles, grid]; p.active = tiles.id; return p; }
  if (t.type === 'faces') {
    guides.name = 'Heads';
    const hints = newLayer('Expression hints', { locked: true, visible: false, opacity: 0.8, data: await draw(g => EXPRESSIONS.forEach((ex, i) => drawExpression(g, headOf((i % cols) * C, Math.floor(i / cols) * C, C, t.chibi), ex, 5))) });
    const colours = newLayer('Colours'), sketch = newLayer('Sketch'), ink = newLayer('Ink');
    p.layers = [grid, guides, hints, colours, sketch, ink]; p.active = sketch.id;
    return p;
  }
  const colours = newLayer('Colours'), sketch = newLayer('Sketch'), ink = newLayer('Ink');
  p.layers = [grid, guides, colours, sketch, ink]; p.active = sketch.id;
  return p;
}

export async function startSheet(t, { settings, open }) {
  const p = await buildSheetPainting(t);
  await savePainting(p, null);
  setLink(settings, p.id, { id: 'practice', tpl: t.id, light: 'tl', step: 0, small: false });
  return open(p.id);
}

/** The coach for a sheet. */
export function sheetLesson(t, settings) {
  const H = coachHelpers;
  const anim = t.type === 'anim', icons = t.type === 'icons';
  const guideName = anim ? 'Mannequins' : icons ? 'Ghosts' : 'Zones';
  const faces = t.type === 'faces';
  const hintBtn = ['💡 Expression hints on/off', H.toggleLayer('Expression hints')];
  const steps = faces ? [
    { t: 'Head guides', say: t.chibi
      ? 'Chibi heads are big and round. The eye line sits BELOW the middle of the head, and the eyes are big; the mouth is tiny and close under them.'
      : 'The dashed lines are your map: the eye line is halfway down the head (lower than most people think), the nose sits on the next line and the mouth on the one below. Ears go between the eye and nose lines.' },
    { t: 'Draw your character', say: 'On the Sketch layer, draw the same character in every head: same hair, same eyes, same nose. Only the brows, eyelids and mouth will change.', do: [['📄 Sketch layer', H.useLayer('Sketch')], ['✏️ Pencil', ed => { ed.setBrush('pencil', { size: 4, opacity: 0.9 }); ed.setColor('#2b2b33'); }]] },
    { t: 'Eyebrows do the talking', say: 'Most of an expression is the eyebrows. Inner ends UP = sad or worried. Inner ends DOWN into a V = angry. Both brows high = surprised. One up = smug. Peek at the hints to see each one.', do: [hintBtn] },
    { t: 'Eyes and mouth', say: 'Then the eyes (wide, narrowed, squeezed into happy arcs, closed) and the mouth. A smile lifts the cheeks, which pushes the eyes up and narrower: that\'s why a real smile shows in the eyes.', tip: EXPRESSIONS.map(e => `${e[0]}: ${e[2]}`).join(' ') },
    { t: 'Ink and colour', say: 'Ink each face on the Ink layer, colour underneath, then hide the heads and hints. Same colours in every face, so they read as one character.', do: [['📄 Ink layer', H.useLayer('Ink')], ['🖊️ Fineliner', H.brush('fineliner', 4)], ['🧠 Heads on/off', H.toggleLayer('Heads')], ['▦ Grid on/off', H.toggleLayer('Grid')]], done: true },
  ] : anim ? [
    { t: 'How a sprite sheet works', say: `Each row is a direction, each column a frame. ${t.blurb} Every frame has the same ground line and centre line, so when the game plays them in order the character moves without jumping about.` },
    { t: 'Design frame 1', say: 'Draw your character over the first mannequin on the Sketch layer: hair, clothes, any gear. This frame is the model sheet the others copy.', do: [['📄 Sketch layer', H.useLayer('Sketch')], ['✏️ Pencil', ed => { ed.setBrush('pencil', { size: 4, opacity: 0.9 }); ed.setColor('#2b2b33'); }]] },
    { t: 'Copy it across', say: 'Select frame 1 with the rectangle select, copy, paste and drag it into the next frame. Then move just the arms and legs to match that frame\'s mannequin. Keep the head and body the same height as the mannequin bobs. Tap ▶️ Play to watch it move.', do: [['⬚ Rectangle select', ed => ed.setSelMode('rect')], ['▶️ Play', ed => openSheetPreview(ed, t)]],
      tip: 'Left and right rows are mirror images: finish the right row, then copy it, flip it (Select → flip) and fix anything that should stay on one side, like a sword hand.' },
    { t: 'Ink and colour', say: 'Turn the sketch down, ink on the Ink layer, then flat colours on the Colours layer underneath. Use the same few colours in every frame.', do: [['📄 Ink layer', H.useLayer('Ink')], ['🖊️ Fineliner', H.brush('fineliner', 4)], ['📄 Colours layer', H.useLayer('Colours')], ['🎨 Palettes', ed => ed.openColour()], ['▶️ Play', ed => openSheetPreview(ed, t)]] },
    { t: 'Hide the guides and export', say: 'Hide the mannequins and the grid, then export: a PNG for your game, or Export → Send to Pixel Art to turn it into pixel art (pick a size where each frame is 16, 32 or 64 pixels).', do: [['🧍 Mannequins on/off', H.toggleLayer('Mannequins')], ['▦ Grid on/off', H.toggleLayer('Grid')], ['▶️ Play', ed => openSheetPreview(ed, t)]], done: true },
  ] : icons ? [
    { t: 'Inventory icons', say: 'Draw one item per box. Keep inside the dashed safe area so icons don\'t touch each other in the game\'s menus. Six boxes have a faint ghost outline from the library to trace or redesign.' },
    { t: 'Read at a glance', say: 'An icon has to read tiny: one clear silhouette, a strong outline, a few colours. Draw on the Sketch layer first.', do: [['📄 Sketch layer', H.useLayer('Sketch')], ['✏️ Pencil', H.brush('pencil', 5)]] },
    { t: 'Light from one side', say: 'Light every icon from the same direction (top-left is the convention), so the set looks like it belongs together. A bright highlight dot sells shiny things like the gem and the potion.' },
    { t: 'Ink, colour, export', say: 'Ink, flat colours underneath, then hide the ghosts and grid and export, or Send to Pixel Art at 16, 32 or 64 per icon.', do: [['📄 Ink layer', H.useLayer('Ink')], ['👻 Ghosts on/off', H.toggleLayer('Ghosts')], ['▦ Grid on/off', H.toggleLayer('Grid')]], done: true },
  ] : [
    { t: 'Corner tiles', say: 'Each tile is marked with which corners are grass (green dots) or dirt (brown dots). Neighbouring tiles share corners, so any map can be built from these 16 with no seams.' },
    { t: 'Fill the zones', say: 'On the Tiles layer, fill the green zone with grass and the brown zone with dirt. Then add texture: tufts, pebbles, cracks.', do: [['📄 Tiles layer', H.useLayer('Tiles')], ['🌱 Grass brush', H.brush('grass', 40)], ...t.palette.map(([n, c]) => [`🎨 ${n}`, H.colour(c)])] },
    { t: 'Match the edges', say: 'The little ticks on each edge mark where tiles meet. Whatever crosses an edge in one tile must line up with the same edge of the tile beside it. Keep texture away from edges, or copy the edge strip across.' },
    { t: 'Hide the guides', say: 'Hide the zones and the grid and export. In Tileset Creator you can slice the sheet into a tile set.', do: [['🟩 Zones on/off', H.toggleLayer('Zones')], ['▦ Grid on/off', H.toggleLayer('Grid')]], done: true },
  ];
  return { id: 'practice', practice: true, title: t.title, label: `🎞️ Sheet · ${t.title}`, steps,
    finish({ ed, open, collapse, onPractice }) {
      const s = sheet({ title: 'Sheet done! 🎞️' });
      s.body.append(h('p', { class: 'coach-cheer' }, `Your ${t.title.toLowerCase()} is saved in your paintings.`),
        h('p', { class: 'hint' }, anim ? 'Next: drop it into your game, or try the same sheet with a different character.' : faces ? 'Next: try the chibi (or the normal) version, or the pixel one in Pixel Art.' : 'Next: try the pixel version in Pixel Art at 16 or 32 per cell.'),
        h('div', { class: 'grid two' },
          tileBtn('🔁', 'Fresh sheet', async () => { s.close(); await ed.save(); startSheet(t, { settings, open }); }),
          tileBtn('🖍️', 'Practice library', async () => { s.close(); await ed.save(); onPractice && onPractice(); }),
          tileBtn('🖌️', 'Keep going here', () => { s.close(); collapse(); })));
    } };
}

/* ------------------------------------------------------------------ pixel sheet */

const hexRgb = hx => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));
const ITEM_PALETTE = ['#24252d', '#e0466e', '#7a1f4f', '#c9d4e0', '#5b6b7e', '#d9b44a', '#7d5a1e', '#3f86e0', '#1b2a6b', '#d93b3b', '#6b3f24', '#5bb54a', '#f2e2c4', '#ffffff'];

/** The pixel sheet: { w, h, layers: [{ name, visible, opacity, rgba }], palette }. n = pixels per cell. */
export function pixelSheet(t, n) {
  const { cols, rows } = dims(t), W = cols * n, Hh = rows * n;
  const blank = () => new Uint8ClampedArray(W * Hh * 4);
  const blit = (dst, src, cx, cy) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const s = (y * n + x) * 4; if (!src[s + 3]) continue; dst.set(src.subarray(s, s + 4), ((cy * n + y) * W + cx * n + x) * 4); } };
  const grid = blank(), g = hexRgb(GRID);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) for (const [x, y] of [[0, 0], [1, 0], [0, 1], [n - 1, 0], [n - 2, 0], [n - 1, 1], [0, n - 1], [1, n - 1], [0, n - 2], [n - 1, n - 1], [n - 2, n - 1], [n - 1, n - 2]]) grid.set([...g, 255], ((r * n + y) * W + c * n + x) * 4);
  if (t.type === 'anim') {
    const man = blank();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) blit(man, pixelTemplate(frameTemplate(t, r, c), 'tl', n).sprite, c, r);
    return { w: W, h: Hh, palette: [hexRgb(INK), ...MAN_PALETTE.flatMap(p => [p.base, p.shadow, p.light].map(hexRgb)), g, [255, 255, 255]],
      layers: [{ name: 'Grid', visible: true, opacity: 140, rgba: grid }, { name: 'Mannequins', visible: true, opacity: 90, rgba: man }, { name: 'Sprites', visible: true, opacity: 255, rgba: blank() }] };
  }
  if (t.type === 'faces') {
    // Draw the heads and hints at 4× and keep pixels the lines cover well: one-pixel guide lines.
    const ss = 4, raster = fn => { const c = document.createElement('canvas'); c.width = W * ss; c.height = Hh * ss; const g2 = c.getContext('2d'); g2.scale(ss * n / C, ss * n / C); fn(g2); const d = g2.getImageData(0, 0, c.width, c.height).data, out = blank(); for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { let a = 0, r = 0, gg = 0, b = 0; for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const o = (((y * ss + j) * W * ss) + x * ss + i) * 4; a += d[o + 3]; r += d[o] * d[o + 3]; gg += d[o + 1] * d[o + 3]; b += d[o + 2] * d[o + 3]; } if (a / (ss * ss) > 70) out.set([r / a, gg / a, b / a, 255], (y * W + x) * 4); } return out; };
    const lw = C / n * 1.1;
    const heads = raster(g2 => { for (let i = 0; i < 8; i++) drawHead(g2, headOf((i % cols) * C, Math.floor(i / cols) * C, C, t.chibi), lw, { pixel: true }); });
    const hints = raster(g2 => EXPRESSIONS.forEach((ex, i) => drawExpression(g2, headOf((i % cols) * C, Math.floor(i / cols) * C, C, t.chibi), ex, lw)));
    return { w: W, h: Hh, palette: [hexRgb(INK), ...MAN_PALETTE.flatMap(p => [p.base, p.shadow, p.light].map(hexRgb)), hexRgb('#2a62c9'), hexRgb(HINT), g, [255, 255, 255]],
      layers: [{ name: 'Grid', visible: true, opacity: 140, rgba: grid }, { name: 'Heads', visible: true, opacity: 110, rgba: heads }, { name: 'Expression hints', visible: false, opacity: 200, rgba: hints }, { name: 'Faces', visible: true, opacity: 255, rgba: blank() }] };
  }
  if (t.type === 'icons') {
    const ghosts = blank();
    t.items.forEach(([, id], i) => { const tpl = id && templateById(id); if (tpl) blit(ghosts, pixelTemplate(tpl, 'tl', n).sprite, i % cols, Math.floor(i / cols)); });
    return { w: W, h: Hh, palette: [...ITEM_PALETTE.map(hexRgb), g],
      layers: [{ name: 'Grid', visible: true, opacity: 140, rgba: grid }, { name: 'Ghosts', visible: true, opacity: 80, rgba: ghosts }, { name: 'Icons', visible: true, opacity: 255, rgba: blank() }] };
  }
  const zones = blank(), grass = hexRgb('#a8d88a'), dirt = hexRgb('#e2c8a4');
  for (let i = 0; i < 16; i++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = grassAt(ORDER[i], (x + 0.5) / n, (y + 0.5) / n) >= 0.5 ? grass : dirt;
    zones.set([...c, 255], (((Math.floor(i / 4) * n + y) * W) + (i % 4) * n + x) * 4);
  }
  return { w: W, h: Hh, palette: [...t.palette.map(([, c]) => hexRgb(c)), g],
    layers: [{ name: 'Zones', visible: true, opacity: 110, rgba: zones }, { name: 'Tiles', visible: true, opacity: 255, rgba: blank() }, { name: 'Grid', visible: false, opacity: 140, rgba: grid }] };
}

export function pixelSheetPreview(t, n, w = 240) {
  const art = pixelSheet(t, n), c = document.createElement('canvas'), k = w / art.w;
  c.width = w; c.height = Math.round(art.h * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false;
  const tmp = document.createElement('canvas'); tmp.width = art.w; tmp.height = art.h; const tg = tmp.getContext('2d');
  for (const l of art.layers) { if (!l.visible) continue; tg.putImageData(new ImageData(l.rgba, art.w, art.h), 0, 0); g.globalAlpha = l.opacity / 255; g.drawImage(tmp, 0, 0, c.width, c.height); }
  return c;
}

export function openSheetPixel(t, n, { go = url => { location.href = url; } } = {}) {
  const { cols, rows } = dims(t);
  const s = sheet({ title: `👾 ${t.title} · ${n} px cells` });
  const name = `Sheet ${t.title} ${n}px`;
  const bytes = () => { const a = pixelSheet(t, n); return asepriteBytes({ w: a.w, h: a.h, palette: a.palette, layers: a.layers }); };
  const send = h('button', { class: 'btn wide', onclick: async () => {
    send.disabled = true;
    try { handOffToPixelArt(name, await bytes()); s.close(); toast('Opening Pixel Art…', { ms: 1500 }); go('../pixel-art/'); }
    catch (e) { toast(e.message || String(e), { type: 'error', ms: 6000 }); send.disabled = false; }
  } }, '🎨 Open in Pixel Art');
  const file = h('button', { class: 'btn ghost', onclick: async () => { downloadBlob(new Blob([await bytes()], { type: 'application/octet-stream' }), `${name.replace(/\s+/g, '-')}.aseprite`); toast('Saved: Pixel Art, your pixel editor and Aseprite can open it', { type: 'ok', ms: 4000 }); } }, '💾 Save .aseprite');
  const what = t.type === 'faces' ? 'the heads with their guide lines on their own faint layer, the expression hints on a hidden layer to peek at, and an empty "Faces" layer to draw on' : t.type === 'anim' ? 'faint mannequins in every frame on their own layer, an empty "Sprites" layer to draw on' : t.type === 'icons' ? 'faint ghost outlines for six items, an empty "Icons" layer to draw on' : 'the grass and dirt zones on their own layer, an empty "Tiles" layer to draw on';
  s.body.append(h('div', { class: 'px-wrap' }, pixelSheetPreview(t, n, 300)),
    h('p', { class: 'hint' }, `${cols * n} × ${rows * n} pixels: ${cols} × ${rows} cells of ${n} × ${n}. In Pixel Art you get ${what}, and little grey corner marks showing where each cell starts. Hide the guide layers before exporting.`),
    send, file);
  return s;
}

/* ------------------------------------------------------------------ preview: play a row of an animation sheet */

/** Plays one row of an animation sheet as a loop: your drawing (and the mannequins if you want), frame by frame. */
export function openSheetPreview(ed, t) {
  const { cols, rows } = dims(t), k = 0.6, cell = Math.round(C * k);
  let row = 0, fps = 6, withMan = false, frame = 0, raf = 0, last = 0, sheetC = null;
  const s = sheet({ title: `▶️ ${t.title}` });
  const view = h('canvas', { class: 'sheet-play', width: cell, height: cell, 'aria-label': 'Animation preview' });
  const frameLbl = h('span', { class: 'hint' });
  const compose = () => {
    const P = ed.painter, c = document.createElement('canvas'); c.width = cols * cell; c.height = rows * cell;
    const g = c.getContext('2d'); g.fillStyle = ed.doc.paper || '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.scale(k, k);
    for (const l of ed.doc.layers) {
      if (l.name === 'Grid') continue;
      const show = l.name === 'Mannequins' ? withMan : l.visible;
      P._drawLayer(g, { ...l, visible: show }, P.canvasOf(l.id));
    }
    sheetC = c;
  };
  const draw = () => {
    const g = view.getContext('2d'); g.clearRect(0, 0, cell, cell);
    g.drawImage(sheetC, frame * cell, row * cell, cell, cell, 0, 0, cell, cell);
    frameLbl.textContent = `${t.rows[row].arrow} ${t.rows[row].label} · frame ${frame + 1} of ${cols}`;
  };
  const tick = now => {
    if (!view.isConnected) return;
    raf = requestAnimationFrame(tick);
    if (now - last < 1000 / fps) return;
    last = now; frame = (frame + 1) % cols; draw();
  };
  const rowsEl = h('div', { class: 'chip-row light-row', role: 'radiogroup', 'aria-label': 'Row' }, ...t.rows.map((r, i) => h('button', { class: 'chip' + (i === row ? ' on' : ''), role: 'radio', 'aria-checked': String(i === row), onclick: e => { row = i; frame = 0; [...rowsEl.children].forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-checked', String(j === i)); }); draw(); } }, `${r.arrow} ${r.label}`)));
  const speed = h('input', { type: 'range', min: 2, max: 14, value: fps, 'aria-label': 'Frames per second', oninput: e => { fps = +e.target.value; speedLbl.textContent = `${fps} frames a second`; } });
  const speedLbl = h('span', { class: 'hint' }, `${fps} frames a second`);
  const manBox = h('input', { type: 'checkbox', onchange: e => { withMan = e.target.checked; compose(); draw(); } });
  s.body.append(h('div', { class: 'dial-wrap' }, view), h('p', { style: { textAlign: 'center', margin: '4px 0' } }, frameLbl), rowsEl,
    h('label', { class: 'sheet-play-row' }, '🐢 ', speed, ' 🐇 ', speedLbl),
    h('label', { class: 'sheet-play-row' }, manBox, ' Show the mannequins'),
    h('p', { class: 'hint' }, 'Game walk cycles usually run at 6 to 10 frames a second. If a frame jumps, compare it with the one before it: the head should stay at the same height except for the bob.'));
  compose(); draw(); raf = requestAnimationFrame(tick);
  return s;
}
