// Practice Library: ready-made line art to practise shading, shadows and colouring.
// Each template opens a 1600 × 1200 painting with the outline on a locked "Line art" layer on top (you can't paint
// over it, and the bucket fills inside it), a locked "Light" layer showing where the light comes from, a hidden
// "Shading guide" layer that shows where the light, shadow, core shadow, reflected light, highlight and cast shadow
// go for that light, and empty "Colours" and "Cast shadow" (Multiply) layers to paint on.
// The guide is worked out from the shapes and the light direction, so every light direction gets its own guide.
// The coach card (course.js mountCoach) walks through flat colour → shadow → blend → highlight → cast shadow → check.
// Links live with the Art School ones in settings.lessons[paintingId] = { id: 'practice', tpl, light, step, small }.
import { h, toast, sheet, tileBtn, downloadBlob } from '../../tileset-creator/js/ui.js';
import { newPainting, newLayer } from './model.js';
import { savePainting } from './storage.js';
import { canvasToBlob } from './export.js';
import { asepriteBytes, handOffToPixelArt } from './lab-io.js';
import { medianCut, quantize, hardAlpha } from './formats.js';
import { handMap } from './pixel16.js';
import { dailyLesson } from './daily.js';
import { POSE_TEMPLATES, MATERIAL_TEMPLATES, EXTRA_CATS } from './practice-extra.js';
import { SHEETS, SHEET_CAT, sheetThumb, pixelSheetPreview, openSheetPixel, startSheet, sheetLesson } from './practice-sheets.js';
import { MINE_CAT, mineList, mineById, mineLesson, startMine, openMinePixel, mineThumb, syncIndex, openMakeTemplate, openManage } from './practice-mine.js';
import { SCENES, SCENE_CAT, sceneThumb, pixelScenePreview, openScenePixel, startScene, sceneLesson } from './practice-scenes.js';

const W = 1600, H = 1200, TAU = Math.PI * 2;
const INK = '#24252d';
const Z = {
  light: '#ffe27a', half: '#f7b994', shadow: '#7584cf', core: '#2b3184',
  reflect: '#b4cbff', high: '#ffffff', ring: '#f0a020', cast: 'rgba(60,50,95,0.6)', contact: 'rgba(25,18,50,0.55)',
};

/* ------------------------------------------------------------------ light directions */

export const LIGHTS = [
  { id: 'tl', label: 'Top-left', arrow: '↖', x: -0.72, y: -0.69, sun: [150, 150] },
  { id: 't', label: 'Top', arrow: '↑', x: 0, y: -1, sun: [800, 92] },
  { id: 'tr', label: 'Top-right', arrow: '↗', x: 0.72, y: -0.69, sun: [1450, 150] },
  { id: 'l', label: 'Left', arrow: '←', x: -0.97, y: -0.24, sun: [105, 470] },
  { id: 'r', label: 'Right', arrow: '→', x: 0.97, y: -0.24, sun: [1495, 470] },
];
const DEG = Math.PI / 180;
/** Words for a light angle, all the way round: 0° = from the right, 90° = from below, 180° = left, 270° = top. */
const WORDS = ['Right', 'Lower right', 'Below', 'Lower left', 'Left', 'Upper left', 'Top', 'Upper right'];
export function lightWords(deg) { return WORDS[Math.round(clampDeg(deg) / 45) % 8]; }
const clampDeg = d => ((Math.round(d) % 360) + 360) % 360;
/** Light from under the ground (a campfire, a torch held low): no shadow falls on the ground. */
export const fromBelow = L => L.y > 0.05;
/** The angle a light comes from, in degrees (0–359). */
export function degOf(id) {
  const m = /^a(\d{1,3})$/.exec(id || '');
  if (m) return clampDeg(+m[1]);
  const L = LIGHTS.find(l => l.id === id) || LIGHTS[0];
  return clampDeg(Math.atan2(L.y, L.x) / DEG);
}
/** Where the sun goes for a custom angle: out from the middle until it meets the edge of the page. */
function sunFor(x, y) {
  const cx = 800, cy = 640, xs = x ? (x < 0 ? (110 - cx) / x : (1490 - cx) / x) : Infinity, ys = y ? (y < 0 ? (90 - cy) / y : (1110 - cy) / y) : Infinity, t = Math.min(xs, ys);
  return [Math.round(cx + x * t), Math.round(cy + y * t)];
}
/** A preset light ('tl', 't', …) or any angle ('a225'). */
export function lightById(id) {
  const p = LIGHTS.find(l => l.id === id); if (p) return p;
  const m = /^a(\d{1,3})$/.exec(id || '');
  if (!m) return LIGHTS[0];
  const deg = clampDeg(+m[1]), x = Math.cos(deg * DEG), y = Math.sin(deg * DEG);
  return { id: 'a' + deg, label: lightWords(deg), arrow: '☀️', x, y, deg, sun: sunFor(x, y) };
}
/** The id to keep for an angle: a preset's id when it is one of them, else 'a<deg>'. */
export function idForDeg(deg) { const d = clampDeg(deg), p = LIGHTS.find(l => degOf(l.id) === d); return p ? p.id : 'a' + d; }
const light3 = L => { const z = 0.55, n = Math.hypot(L.x, L.y, z); return [L.x / n, L.y / n, z / n]; };

/* ------------------------------------------------------------------ geometry helpers */

const P = fn => { const p = new Path2D(); fn(p); return p; };
const ell = (cx, cy, rx, ry) => P(p => p.ellipse(cx, cy, rx, ry, 0, 0, TAU));
const circ = (cx, cy, r) => ell(cx, cy, r, r);
const poly = pts => P(p => { pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); });
const ellPts = (cx, cy, rx, ry, n = 36) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i * TAU / n) * rx, cy + Math.sin(i * TAU / n) * ry]);
/** An upright cylinder's body (sides and the front of the bottom rim), top ellipse at y0, bottom at y1. */
const cylBody = (cx, y0, y1, rx, ry) => P(p => { p.moveTo(cx - rx, y0); p.lineTo(cx - rx, y1); p.ellipse(cx, y1, rx, ry, 0, Math.PI, 0, true); p.lineTo(cx + rx, y0); p.ellipse(cx, y0, rx, ry, 0, 0, Math.PI, false); p.closePath(); });
/** A bar with round ends. */
const capsule = (x0, x1, y, r) => P(p => { p.moveTo(x0, y - r); p.lineTo(x1, y - r); p.arc(x1, y, r, -Math.PI / 2, Math.PI / 2); p.lineTo(x0, y + r); p.arc(x0, y, r, Math.PI / 2, Math.PI * 1.5); p.closePath(); });
function hull(pts) {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of s) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of s.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/* ------------------------------------------------------------------ the templates
   build() returns { lines, forms, cast }:
   lines: [{ p, w?, fill?, stroke?, out?, rule?, c? }] the outline (out: a path the line is hidden behind)
   forms: the parts to shade. kind 'round' (soft: sphere, apple…; axis 'x' = cylinder-like, 'y' = lying down),
          'face' (flat, n = its facing direction [x right, y down, z towards you]) or 'cavity' (a hollow, shadow on
          the light side). c, r: centre and rough radius; s: how far the shadow reaches in; hl: 'spot' | 'stripe' | 'hstripe' | 'none'.
   cast: { pts (footprint on the ground), h (height), float? } */

export const CATS = [
  { id: 'forms', title: 'Basic forms', icon: '🔷', blurb: 'The shapes everything is built from. Learn light and shadow here first.' },
  { id: 'objects', title: 'Objects', icon: '🍎', blurb: 'Everyday and game-item objects that are just those forms put together.' },
  { id: 'characters', title: 'Characters', icon: '👾', blurb: 'Simple, round characters to colour and shade.' },
];

const pal = (part, base, shadow, light) => ({ part, base, shadow, light });

export const TEMPLATES = [
  /* ---------------- basic forms */
  { id: 'sphere', cat: 'forms', title: 'Sphere', icon: '⚪', palette: [pal('Ball', '#e0574f', '#7a2550', '#ffb3a0')],
    tip: 'A ball has every shade at once: highlight, light, halftone, core shadow, reflected light and cast shadow.',
    build() {
      const p = circ(800, 680, 300);
      return { lines: [{ p }], forms: [{ p, kind: 'round', c: [800, 680], r: 300, hl: 'spot' }], cast: { pts: ellPts(800, 975, 230, 40), h: 600 } };
    } },
  { id: 'cube', cat: 'forms', title: 'Cube', icon: '🧊', palette: [pal('Box', '#5b8fd9', '#253f80', '#bcd6ff')],
    tip: 'Flat faces get one flat value each, with hard edges between them. Find the lightest, middle and darkest face.',
    build() {
      const T = [800, 300], Lf = [540, 450], Rt = [1060, 450], F = [800, 600], Lb = [540, 780], Fb = [800, 930], Rb = [1060, 780];
      const top = poly([T, Rt, F, Lf]), left = poly([Lf, F, Fb, Lb]), right = poly([F, Rt, Rb, Fb]);
      return { lines: [{ p: top }, { p: left }, { p: right }],
        forms: [{ p: top, kind: 'face', n: [0, -1, 0] }, { p: left, kind: 'face', n: [-0.71, 0, 0.71] }, { p: right, kind: 'face', n: [0.71, 0, 0.71] }],
        cast: { pts: [Lb, Fb, Rb, [800, 630]], h: 330 } };
    } },
  { id: 'cylinder', cat: 'forms', title: 'Cylinder', icon: '🥫', palette: [pal('Can', '#4fae6a', '#1f5a4a', '#bff0b8')],
    tip: 'Curved one way, flat the other: the shadow runs in a straight band down the side, and the top is a flat face.',
    build() {
      const top = ell(800, 330, 240, 75), body = cylBody(800, 330, 900, 240, 75);
      return { lines: [{ p: body }, { p: top }],
        forms: [{ p: body, kind: 'round', axis: 'x', c: [800, 615], r: 240, s: 150, hl: 'stripe' }, { p: top, kind: 'face', n: [0, -1, 0.15] }],
        cast: { pts: ellPts(800, 900, 240, 75), h: 570 } };
    } },
  { id: 'cone', cat: 'forms', title: 'Cone', icon: '🔺', palette: [pal('Cone', '#f0a03a', '#8a3f2a', '#ffe0a0')],
    tip: 'Like a cylinder that narrows to a point: the shadow band gets thinner towards the tip.',
    build() {
      const body = P(p => { p.moveTo(800, 250); p.lineTo(1070, 880); p.ellipse(800, 880, 270, 80, 0, 0, Math.PI, false); p.closePath(); });
      return { lines: [{ p: body }], forms: [{ p: body, kind: 'round', axis: 'x', c: [800, 640], r: 270, s: 160, hl: 'stripe' }],
        cast: { pts: [...ellPts(800, 880, 270, 80), [800, 860]], h: 630 } };
    } },
  { id: 'pyramid', cat: 'forms', title: 'Pyramid', icon: '🔻', palette: [pal('Stone', '#d9b56a', '#7a5a3a', '#fff0c0')],
    tip: 'Two flat faces: one turned to the light, one turned away. Keep the edge between them sharp.',
    build() {
      const A = [800, 240], Lb = [470, 800], Fb = [780, 940], Rb = [1140, 790];
      const left = poly([A, Lb, Fb]), right = poly([A, Fb, Rb]);
      return { lines: [{ p: left }, { p: right }],
        forms: [{ p: left, kind: 'face', n: [-0.62, -0.4, 0.68] }, { p: right, kind: 'face', n: [0.66, -0.38, 0.65] }],
        cast: { pts: [Lb, Fb, Rb, [850, 690]], h: 650 } };
    } },
  { id: 'torus', cat: 'forms', title: 'Ring (torus)', icon: '🍩', palette: [pal('Ring', '#c86bd9', '#5a2a80', '#f5c8ff')],
    tip: 'A tube bent round in a circle. Watch the hole: the inside wall nearest the light faces away from it, so it\'s in shadow.',
    build() {
      const p = P(q => { q.ellipse(800, 680, 360, 170, 0, 0, TAU); q.moveTo(930, 665); q.ellipse(800, 665, 130, 45, 0, 0, TAU); });
      return { lines: [{ p }], forms: [{ p, rule: 'evenodd', kind: 'round', c: [800, 680], r: 230, s: 70, hl: 'spot' }],
        cast: { pts: ellPts(800, 770, 350, 150), h: 170 } };
    } },
  { id: 'egg', cat: 'forms', title: 'Egg', icon: '🥚', palette: [pal('Egg', '#f2dcc0', '#9a7a6a', '#ffffff')],
    tip: 'A sphere stretched out. Light colours still need a clear shadow: try a cool, greyish purple rather than grey.',
    build() {
      const pts = Array.from({ length: 72 }, (_, i) => { const t = i * TAU / 72; return [800 + 245 * Math.sin(t) * (1 - 0.16 * Math.cos(t)), 650 - 330 * Math.cos(t)]; });
      const p = poly(pts);
      return { lines: [{ p }], forms: [{ p, kind: 'round', c: [800, 690], r: 260, s: 140, hl: 'spot' }], cast: { pts: ellPts(800, 972, 170, 34), h: 660 } };
    } },

  /* ---------------- objects */
  { id: 'apple', cat: 'objects', title: 'Apple', icon: '🍎',
    palette: [pal('Apple', '#d93b3b', '#7d1f45', '#ff9a7a'), pal('Stem', '#7a4a2a', '#3e2414', '#a9744a'), pal('Leaf', '#5bb54a', '#2d6a3e', '#a8e07a')],
    tip: 'A sphere with a dip at the top. The shadow inside the dip around the stem is darker than you\'d think.',
    build() {
      const body = P(p => { p.moveTo(800, 400); p.bezierCurveTo(880, 330, 1110, 340, 1120, 580); p.bezierCurveTo(1130, 820, 950, 960, 860, 940); p.bezierCurveTo(830, 935, 770, 935, 740, 940); p.bezierCurveTo(650, 960, 470, 820, 480, 580); p.bezierCurveTo(490, 340, 720, 330, 800, 400); p.closePath(); });
      const stem = P(p => { p.moveTo(793, 415); p.quadraticCurveTo(788, 330, 828, 270); p.lineTo(850, 284); p.quadraticCurveTo(815, 340, 820, 415); p.closePath(); });
      const leaf = P(p => { p.moveTo(842, 322); p.quadraticCurveTo(920, 215, 1060, 250); p.quadraticCurveTo(985, 355, 842, 322); p.closePath(); });
      const rib = P(p => { p.moveTo(860, 316); p.quadraticCurveTo(950, 270, 1030, 258); });
      return { lines: [{ p: body }, { p: stem, w: 7 }, { p: leaf, w: 7 }, { p: rib, w: 4 }],
        forms: [{ p: body, kind: 'round', c: [800, 650], r: 320, s: 165, hl: 'spot' }, { p: stem, kind: 'round', axis: 'x', c: [818, 340], r: 16, s: 8, hl: 'none', rim: false }, { p: leaf, kind: 'round', c: [950, 285], r: 60, s: 18, hl: 'none', rim: false }],
        cast: { pts: ellPts(800, 942, 210, 38), h: 600 } };
    } },
  { id: 'potion', cat: 'objects', title: 'Potion bottle', icon: '🧪',
    palette: [pal('Potion', '#e0466e', '#7a1f4f', '#ff9fb4'), pal('Glass', '#d6ecf7', '#7fa0c4', '#ffffff'), pal('Cork', '#b9844f', '#6b4425', '#e2b583')],
    tip: 'Glass has a very bright, sharp highlight. Put it on the side facing the light and keep it crisp.',
    build() {
      const cx = 800, cy = 700, r = 250, a0 = Math.atan2(460 - cy, 730 - cx), a1 = Math.atan2(460 - cy, 870 - cx);
      const outline = P(p => { p.moveTo(730, 335); p.lineTo(730, 460); p.arc(cx, cy, r, a0, a1, true); p.lineTo(870, 335); p.closePath(); });
      const ball = circ(cx, cy, r), neck = P(p => { p.rect(730, 335, 140, 140); });
      const cork = P(p => { p.moveTo(722, 250); p.lineTo(878, 250); p.lineTo(870, 340); p.lineTo(730, 340); p.closePath(); });
      const liquid = P(p => { p.moveTo(563, 625); p.bezierCurveTo(680, 580, 760, 670, 850, 625); p.bezierCurveTo(930, 590, 990, 640, 1037, 615); });
      return { lines: [{ p: outline }, { p: cork, w: 8 }, { p: liquid, w: 7 }, { p: P(q => { q.moveTo(730, 360); q.lineTo(870, 360); }), w: 6 }],
        forms: [{ p: ball, kind: 'round', c: [cx, cy], r, s: 130, hl: 'spot' }, { p: neck, kind: 'round', axis: 'x', c: [800, 400], r: 70, s: 40, hl: 'stripe', out: ball, rim: false }, { p: cork, kind: 'round', axis: 'x', c: [800, 295], r: 78, s: 45, hl: 'none', rim: false }],
        cast: { pts: ellPts(800, 945, 175, 35), h: 700 } };
    } },
  { id: 'mug', cat: 'objects', title: 'Mug', icon: '☕', palette: [pal('Mug', '#3f7fd9', '#1f3b7a', '#8fc0ff'), pal('Inside', '#2d5fae', '#14264f', '#5b8fd9')],
    tip: 'Inside a hollow, the shadow is on the side nearest the light: the rim blocks it. That\'s the opposite of the outside.',
    build() {
      const rim = ell(760, 400, 220, 65), hole = ell(760, 402, 192, 50), body = cylBody(760, 400, 880, 220, 65);
      const handle = P(p => { p.moveTo(978, 480); p.bezierCurveTo(1180, 470, 1185, 805, 975, 795); p.lineTo(976, 735); p.bezierCurveTo(1112, 742, 1112, 535, 978, 542); p.closePath(); });
      return { lines: [{ p: body }, { p: rim }, { p: hole, w: 7 }, { p: handle }],
        forms: [{ p: body, kind: 'round', axis: 'x', c: [760, 640], r: 220, s: 140, hl: 'stripe' }, { p: handle, kind: 'round', c: [1060, 640], r: 110, s: 30, hl: 'none' },
          { p: P(q => { q.addPath(rim); q.addPath(hole); }), rule: 'evenodd', kind: 'face', n: [0, -1, 0.2] }, { p: hole, kind: 'cavity', c: [760, 402], r: 192, s: 70, hl: 'none' }],
        cast: { pts: [...ellPts(770, 880, 240, 70), [1150, 860]], h: 480 } };
    } },
  { id: 'mushroom', cat: 'objects', title: 'Mushroom', icon: '🍄', palette: [pal('Cap', '#d93b3b', '#7a1f45', '#ff9a8a'), pal('Spots', '#fff3e0', '#c9a0a0', '#ffffff'), pal('Stem', '#f2e2c4', '#a88a7a', '#fffaf0')],
    tip: 'The cap throws a shadow onto the top of the stem. And remember: the spots get shaded too, they sit on the cap.',
    build() {
      const cap = P(p => { p.moveTo(470, 600); p.bezierCurveTo(470, 230, 1130, 230, 1130, 600); p.quadraticCurveTo(800, 690, 470, 600); p.closePath(); });
      const stem = P(p => { p.moveTo(660, 600); p.quadraticCurveTo(610, 800, 635, 940); p.lineTo(965, 940); p.quadraticCurveTo(990, 800, 940, 600); p.closePath(); });
      const spots = [[640, 400, 46], [840, 360, 50], [985, 440, 40], [740, 510, 30], [1065, 540, 24]].map(([x, y, r]) => ({ p: circ(x, y, r), w: 6, px: true }));
      return { lines: [{ p: stem, out: cap }, { p: cap }, ...spots],
        forms: [{ p: cap, kind: 'round', c: [800, 470], r: 330, s: 150, hl: 'spot' }, { p: stem, kind: 'round', axis: 'x', c: [800, 780], r: 160, s: 90, hl: 'none', out: cap, capShadow: true }],
        cast: { pts: ellPts(800, 940, 180, 38), h: 700 } };
    } },
  { id: 'chest', cat: 'objects', title: 'Treasure chest', icon: '🧰', palette: [pal('Wood', '#a8693a', '#5a3220', '#d9965a'), pal('Metal', '#d9b44a', '#7d5a1e', '#fff0a8')],
    tip: 'A box with a curved lid: hard edges between the flat sides, a soft gradient across the round lid.',
    build() {
      const front = poly([[520, 600], [1000, 600], [1000, 900], [520, 900]]);
      const side = poly([[1000, 600], [1180, 500], [1180, 800], [1000, 900]]);
      const lidEnd = P(p => { p.moveTo(1000, 600); p.quadraticCurveTo(1060, 380, 1180, 500); p.closePath(); });
      const lidFront = P(p => { p.moveTo(520, 600); p.lineTo(1000, 600); p.quadraticCurveTo(1030, 490, 1075, 465); p.lineTo(595, 465); p.quadraticCurveTo(550, 490, 520, 600); p.closePath(); });
      const straps = [600, 880].map(x => ({ p: P(q => { q.rect(x, 600, 40, 300); q.moveTo(x, 600); q.quadraticCurveTo(x + 25, 500, x + 75, 470); q.lineTo(x + 115, 468); q.quadraticCurveTo(x + 62, 500, x + 40, 600); }), w: 6 }));
      const lock = { p: P(q => { q.rect(728, 610, 64, 84); q.moveTo(772, 640); q.arc(760, 640, 12, 0, TAU); }), w: 6 };
      return { lines: [{ p: front }, { p: side }, { p: lidEnd }, { p: lidFront }, ...straps, lock],
        forms: [{ p: front, kind: 'face', n: [-0.2, 0, 0.98] }, { p: side, kind: 'face', n: [0.95, 0, 0.3] }, { p: lidEnd, kind: 'face', n: [0.92, -0.25, 0.3] },
          { p: lidFront, kind: 'round', axis: 'y', c: [800, 530], r: 90, s: 45, hl: 'hstripe' }],
        cast: { pts: [[520, 900], [1000, 900], [1180, 800], [700, 800]], h: 420 } };
    } },
  { id: 'sword', cat: 'objects', title: 'Sword', icon: '🗡️', minPx: 32, palette: [pal('Blade', '#c9d4e0', '#5b6b7e', '#ffffff'), pal('Guard', '#d9a63a', '#7d5418', '#ffe08a'), pal('Grip', '#6b3f24', '#2e1a10', '#a0683e')],
    tip: 'A blade has two flat sides meeting at a ridge: one side catches the light, the other doesn\'t. Metal loves strong contrast.',
    build() {
      const tip = [800, 200], left = poly([tip, [750, 290], [750, 780], [800, 780]]), right = poly([tip, [850, 290], [850, 780], [800, 780]]);
      const guard = capsule(610, 990, 810, 30), grip = poly([[770, 840], [830, 840], [830, 1012], [770, 1012]]), pommel = circ(800, 1050, 45);
      const wraps = P(q => { for (let y = 860; y < 1010; y += 34) { q.moveTo(770, y + 22); q.lineTo(830, y); } });
      return { lines: [{ p: left }, { p: right }, { p: grip, out: pommel }, { p: wraps, w: 5, out: pommel }, { p: guard }, { p: pommel }],
        forms: [{ p: left, kind: 'face', n: [-0.5, 0, 0.87] }, { p: right, kind: 'face', n: [0.5, 0, 0.87] }, { p: guard, kind: 'round', axis: 'y', c: [800, 810], r: 30, s: 18, hl: 'hstripe', rim: false },
          { p: grip, kind: 'round', axis: 'x', c: [800, 925], r: 30, s: 18, hl: 'none', rim: false, out: pommel }, { p: pommel, kind: 'round', c: [800, 1050], r: 45, s: 24, hl: 'spot', rim: false }],
        cast: { pts: ellPts(800, 1145, 150, 22), h: 0, float: true } };
    } },
  { id: 'crystal', cat: 'objects', title: 'Crystal', icon: '💎', minPx: 32, palette: [pal('Crystal', '#3f86e0', '#1b2a6b', '#bff0ff')],
    tip: 'Gems are lots of small flat faces. One flat colour per face, and no blending: the sharp jumps are what make it sparkle.',
    build() {
      const T = [800, 200], B = [800, 1000], L = [610, 560], FL = [720, 612], FR = [880, 612], R = [990, 560];
      const f = [[T, L, FL], [T, FL, FR], [T, FR, R], [L, FL, B], [FL, FR, B], [FR, R, B]].map(poly);
      const n = [[-0.6, -0.35, 0.7], [0, -0.42, 0.92], [0.6, -0.35, 0.7], [-0.55, 0.4, 0.73], [0, 0.35, 0.94], [0.55, 0.4, 0.73]];
      return { lines: f.map(p => ({ p, w: 8 })), forms: f.map((p, i) => ({ p, kind: 'face', n: n[i] })), cast: { pts: ellPts(800, 1110, 150, 25), h: 0, float: true } };
    } },

  /* ---------------- characters */
  { id: 'slime', cat: 'characters', title: 'Slime', icon: '🟢', palette: [pal('Slime', '#5cc95a', '#2a6b4a', '#c6f59a')],
    tip: 'A squashed ball. Slimes look extra wet with a big, bright highlight and a light, bouncy reflected light underneath.',
    build() {
      const body = P(p => { p.moveTo(470, 940); p.bezierCurveTo(430, 700, 600, 420, 800, 420); p.bezierCurveTo(1000, 420, 1170, 700, 1130, 940); p.quadraticCurveTo(800, 985, 470, 940); p.closePath(); });
      return { lines: [{ p: body }, ...face(700, 900, 700, 790)],
        forms: [{ p: body, kind: 'round', c: [800, 700], r: 330, s: 170, hl: 'spot' }], cast: { pts: ellPts(800, 955, 330, 48), h: 520 } };
    } },
  { id: 'ghost', cat: 'characters', title: 'Ghost', icon: '👻', palette: [pal('Ghost', '#e8eeff', '#7d84b8', '#ffffff')],
    tip: 'It floats, so its shadow sits on the ground below, smaller and softer, not touching it.',
    build() {
      const body = P(p => { p.moveTo(560, 860); p.lineTo(560, 560); p.bezierCurveTo(560, 250, 1040, 250, 1040, 560); p.lineTo(1040, 860); for (let i = 0; i < 4; i++) { const x0 = 1040 - i * 120; p.quadraticCurveTo(x0 - 60, 960, x0 - 120, 860); } p.closePath(); });
      return { lines: [{ p: body }, ...face(720, 880, 560, 660, true)],
        forms: [{ p: body, kind: 'round', c: [800, 610], r: 260, s: 140, hl: 'spot' }], cast: { pts: ellPts(800, 1095, 210, 30), h: 0, float: true } };
    } },
  { id: 'chick', cat: 'characters', title: 'Chick', icon: '🐤', palette: [pal('Body', '#ffd23f', '#c46a12', '#fff6b0'), pal('Beak & feet', '#f28c28', '#a4451a', '#ffc27a')],
    tip: 'The wing is a little form on a big form: it gets its own light and shadow, and casts a small shadow on the body.',
    build() {
      const body = circ(800, 680, 280);
      const wing = P(p => { p.moveTo(610, 650); p.bezierCurveTo(520, 770, 610, 890, 730, 835); p.bezierCurveTo(710, 760, 680, 690, 610, 650); p.closePath(); });
      const beak = poly([[1000, 600], [1100, 635], [1000, 670]]);
      const tuft = P(q => { q.moveTo(790, 402); q.quadraticCurveTo(770, 340, 730, 330); q.moveTo(805, 401); q.quadraticCurveTo(810, 330, 790, 300); q.moveTo(820, 402); q.quadraticCurveTo(850, 345, 880, 340); });
      const feet = P(q => { for (const x of [720, 880]) { q.moveTo(x, 955); q.lineTo(x, 1000); q.moveTo(x - 30, 1012); q.lineTo(x, 1000); q.lineTo(x + 30, 1012); q.moveTo(x, 1000); q.lineTo(x, 1018); } });
      return { lines: [{ p: body }, { p: wing, w: 7 }, { p: beak, w: 7 }, { p: tuft, w: 6 }, { p: feet, w: 7 },
        { p: P(q => q.ellipse(930, 580, 20, 30, 0, 0, TAU)), fill: INK, w: 4 }, { p: circ(938, 568, 7), fill: '#ffffff', stroke: false }],
        forms: [{ p: body, kind: 'round', c: [800, 680], r: 280, s: 150, hl: 'spot' }, { p: wing, kind: 'round', c: [650, 760], r: 90, s: 30, hl: 'none', rim: false }, { p: beak, kind: 'face', n: [0.75, -0.1, 0.65] }],
        cast: { pts: ellPts(800, 972, 220, 40), h: 560 } };
    } },
  { id: 'cat', cat: 'characters', title: 'Cat', icon: '🐱', palette: [pal('Fur', '#f2a65a', '#a0522d', '#ffd9a0'), pal('Ears & nose', '#f7a1b5', '#b5577a', '#ffd0dc')],
    tip: 'Two balls: a big head on a body. The head throws a shadow onto the top of the body, right under the chin.',
    build() {
      const head = ell(800, 470, 215, 178);
      const body = P(p => { p.moveTo(600, 960); p.bezierCurveTo(560, 760, 640, 600, 800, 600); p.bezierCurveTo(960, 600, 1040, 760, 1000, 960); p.quadraticCurveTo(800, 990, 600, 960); p.closePath(); });
      const earL = poly([[610, 420], [632, 238], [748, 318]]), earR = poly([[852, 318], [968, 238], [990, 420]]);
      const inner = P(q => { q.moveTo(648, 370); q.lineTo(660, 285); q.lineTo(720, 330); q.moveTo(880, 330); q.lineTo(940, 285); q.lineTo(952, 370); });
      const tail = P(p => { p.moveTo(985, 900); p.bezierCurveTo(1160, 905, 1190, 720, 1095, 670); p.bezierCurveTo(1140, 745, 1115, 855, 985, 848); p.closePath(); });
      const pawL = ell(728, 952, 62, 32), pawR = ell(872, 952, 62, 32), heads = P(q => { q.addPath(head); });
      const nose = poly([[785, 500], [815, 500], [800, 518]]);
      const mouth = P(q => { q.moveTo(800, 518); q.quadraticCurveTo(790, 545, 765, 540); q.moveTo(800, 518); q.quadraticCurveTo(810, 545, 835, 540); });
      const whisk = P(q => { for (const [x0, x1, d] of [[700, 590, -1], [900, 1010, 1]]) for (const dy of [-12, 12]) { q.moveTo(x0, 515 + dy); q.lineTo(x1, 505 + dy * 2.2); } });
      const eyes = [{ p: P(q => q.ellipse(725, 455, 26, 38, 0, 0, TAU)), fill: INK, w: 4 }, { p: circ(733, 441, 9), fill: '#ffffff', stroke: false }, { p: P(q => q.ellipse(875, 455, 26, 38, 0, 0, TAU)), fill: INK, w: 4 }, { p: circ(883, 441, 9), fill: '#ffffff', stroke: false }];
      return { lines: [{ p: tail, out: body }, { p: body, out: heads }, { p: earL, out: heads }, { p: earR, out: heads }, { p: inner, w: 5 }, { p: head }, { p: pawL }, { p: pawR }, { p: nose, w: 5 }, { p: mouth, w: 5 }, { p: whisk, w: 4 }, ...eyes],
        forms: [{ p: tail, kind: 'round', c: [1080, 790], r: 60, s: 22, hl: 'none', rim: false, out: body }, { p: body, kind: 'round', c: [800, 800], r: 220, s: 110, hl: 'none', out: heads, capShadow: true },
          { p: earL, kind: 'face', n: [-0.45, -0.35, 0.8], out: heads }, { p: earR, kind: 'face', n: [0.45, -0.35, 0.8], out: heads },
          { p: head, kind: 'round', c: [800, 470], r: 200, s: 105, hl: 'spot' }, { p: pawL, kind: 'round', c: [728, 952], r: 55, s: 18, hl: 'none', rim: false }, { p: pawR, kind: 'round', c: [872, 952], r: 55, s: 18, hl: 'none', rim: false }],
        cast: { pts: ellPts(810, 968, 250, 40), h: 740 } };
    } },
  { id: 'frog', cat: 'characters', title: 'Frog', icon: '🐸', minPx: 32, palette: [pal('Frog', '#6cc24a', '#2f6b3a', '#c8f08a'), pal('Belly', '#f2e9a8', '#a8a060', '#ffffe0')],
    tip: 'A squashed ball with two little balls on top for eyes. Each eye bump gets its own highlight.',
    build() {
      const body = P(p => { p.moveTo(520, 950); p.bezierCurveTo(480, 700, 620, 560, 800, 560); p.bezierCurveTo(980, 560, 1120, 700, 1080, 950); p.quadraticCurveTo(800, 990, 520, 950); p.closePath(); });
      const eL = circ(655, 525, 88), eR = circ(945, 525, 88), eyesBoth = P(q => { q.addPath(eL); q.addPath(eR); });
      const belly = ell(800, 865, 190, 92), footL = ell(625, 955, 85, 30), footR = ell(975, 955, 85, 30);
      const mouth = P(q => { q.moveTo(635, 715); q.quadraticCurveTo(800, 800, 965, 715); });
      const pupils = [655, 945].flatMap(x => [{ p: P(q => q.ellipse(x, 525, 34, 44, 0, 0, TAU)), fill: INK, w: 4 }, { p: circ(x + 11, 507, 11), fill: '#ffffff', stroke: false }]);
      return { lines: [{ p: body, out: eyesBoth }, { p: eL }, { p: eR }, { p: belly, w: 7 }, { p: footL }, { p: footR }, { p: mouth, w: 8 }, ...pupils],
        forms: [{ p: body, kind: 'round', c: [800, 760], r: 300, s: 150, hl: 'none', out: eyesBoth }, { p: eL, kind: 'round', c: [655, 525], r: 88, s: 40, hl: 'spot' }, { p: eR, kind: 'round', c: [945, 525], r: 88, s: 40, hl: 'spot' },
          { p: belly, kind: 'round', c: [800, 865], r: 190, s: 60, hl: 'none', rim: false }, { p: footL, kind: 'round', c: [625, 955], r: 70, s: 18, hl: 'none', rim: false }, { p: footR, kind: 'round', c: [975, 955], r: 70, s: 18, hl: 'none', rim: false }],
        cast: { pts: ellPts(800, 965, 320, 45), h: 500 } };
    } },
  { id: 'bat', cat: 'characters', title: 'Bat', icon: '🦇', minPx: 32, palette: [pal('Body', '#7a5aa8', '#3a2560', '#b89ae0'), pal('Wings', '#5a4580', '#2a1a45', '#8f78b8')],
    tip: 'The wings are thin and flat: shade them as flat panels, darker on the side turned away from the light.',
    build() {
      const body = circ(800, 610, 150);
      const wingPts = [[670, 560], [300, 440], [330, 560], [385, 625], [455, 605], [485, 665], [560, 650], [605, 700], [660, 660]];
      const wingL = P(p => { p.moveTo(...wingPts[0]); p.lineTo(...wingPts[1]); p.quadraticCurveTo(300, 520, 385, 625); p.quadraticCurveTo(420, 590, 485, 665); p.quadraticCurveTo(530, 625, 605, 700); p.quadraticCurveTo(630, 670, 660, 660); p.closePath(); });
      const wingR = P(p => { p.moveTo(930, 560); p.lineTo(1300, 440); p.quadraticCurveTo(1300, 520, 1215, 625); p.quadraticCurveTo(1180, 590, 1115, 665); p.quadraticCurveTo(1070, 625, 995, 700); p.quadraticCurveTo(970, 670, 940, 660); p.closePath(); });
      const earL = poly([[690, 520], [680, 380], [770, 470]]), earR = poly([[830, 470], [920, 380], [910, 520]]);
      const fangs = P(q => { q.moveTo(770, 668); q.lineTo(780, 692); q.lineTo(790, 670); q.moveTo(810, 670); q.lineTo(820, 692); q.lineTo(830, 668); });
      const smile = P(q => q.arc(800, 630, 42, 0.2 * Math.PI, 0.8 * Math.PI));
      const ribs = P(q => { for (const [x, y] of [[385, 625], [485, 665], [605, 700]]) { q.moveTo(670, 590); q.lineTo(x, y); } for (const [x, y] of [[1215, 625], [1115, 665], [995, 700]]) { q.moveTo(930, 590); q.lineTo(x, y); } });
      const eyes = [740, 860].flatMap(x => [{ p: P(q => q.ellipse(x, 585, 22, 30, 0, 0, TAU)), fill: INK, w: 4 }, { p: circ(x + 7, 575, 7), fill: '#ffffff', stroke: false }]);
      return { lines: [{ p: wingL, out: body }, { p: wingR, out: body }, { p: ribs, w: 4, out: body }, { p: earL, out: body }, { p: earR, out: body }, { p: body }, { p: smile, w: 6 }, { p: fangs, w: 5 }, ...eyes],
        forms: [{ p: wingL, kind: 'face', n: [-0.5, -0.3, 0.8], out: body }, { p: wingR, kind: 'face', n: [0.5, -0.3, 0.8], out: body },
          { p: earL, kind: 'face', n: [-0.4, -0.4, 0.8], out: body }, { p: earR, kind: 'face', n: [0.4, -0.4, 0.8], out: body }, { p: body, kind: 'round', c: [800, 610], r: 150, s: 80, hl: 'spot' }],
        cast: { pts: ellPts(800, 1090, 240, 28), h: 0, float: true } };
    } },
  { id: 'knight', cat: 'characters', title: 'Little knight', icon: '🛡️', minPx: 32, palette: [pal('Armour', '#b8c4d0', '#5b6b7e', '#ffffff'), pal('Plume', '#d93b3b', '#7a1f45', '#ff9a8a'), pal('Shield', '#3f7fd9', '#1f3b7a', '#8fc0ff')],
    tip: 'Shiny metal: very dark darks right next to very bright highlights. The big helmet is a ball; the shield is a curved panel.',
    build() {
      const helm = P(p => { p.moveTo(590, 560); p.bezierCurveTo(590, 240, 1010, 240, 1010, 560); p.lineTo(1010, 600); p.quadraticCurveTo(800, 650, 590, 600); p.closePath(); });
      const plume = P(p => { p.moveTo(790, 285); p.bezierCurveTo(800, 170, 930, 140, 990, 185); p.bezierCurveTo(905, 200, 865, 240, 850, 290); p.closePath(); });
      const torso = P(p => { p.moveTo(650, 600); p.lineTo(950, 600); p.lineTo(990, 880); p.quadraticCurveTo(800, 910, 610, 880); p.closePath(); });
      const legL = poly([[660, 870], [770, 870], [770, 970], [660, 970]]), legR = poly([[830, 870], [940, 870], [940, 970], [830, 970]]);
      const shield = P(p => { p.moveTo(470, 640); p.lineTo(650, 640); p.lineTo(650, 780); p.quadraticCurveTo(650, 875, 560, 915); p.quadraticCurveTo(470, 875, 470, 780); p.closePath(); });
      const blade = poly([[1010, 470], [1040, 440], [1070, 470], [1070, 780], [1010, 780]]), guard = capsule(975, 1105, 795, 16), grip = poly([[1028, 811], [1052, 811], [1052, 880], [1028, 880]]);
      const visor = P(q => { q.moveTo(670, 470); q.lineTo(930, 470); q.lineTo(920, 515); q.lineTo(680, 515); q.closePath(); });
      const front = P(q => { q.addPath(shield); q.addPath(helm); }), upper = P(q => { q.addPath(torso); q.addPath(shield); });
      const emblem = P(q => { q.moveTo(560, 690); q.lineTo(560, 840); q.moveTo(510, 745); q.lineTo(610, 745); });
      return { lines: [{ p: legL, out: upper }, { p: legR, out: upper }, { p: torso, out: front }, { p: plume, out: helm }, { p: helm }, { p: visor, fill: INK, w: 5 }, { p: shield }, { p: emblem, w: 7 }, { p: blade, w: 7, out: guard }, { p: grip, w: 6 }, { p: guard, w: 7 },
        { p: P(q => { q.moveTo(800, 300); q.lineTo(800, 455); }), w: 5 }, { p: P(q => { q.moveTo(800, 620); q.lineTo(800, 885); }), w: 5, out: front }],
        forms: [{ p: legL, kind: 'round', axis: 'x', c: [715, 920], r: 55, s: 22, hl: 'none', rim: false, out: upper }, { p: legR, kind: 'round', axis: 'x', c: [885, 920], r: 55, s: 22, hl: 'none', rim: false, out: upper },
          { p: torso, kind: 'round', axis: 'x', c: [800, 750], r: 180, s: 90, hl: 'stripe', out: front }, { p: plume, kind: 'round', c: [900, 220], r: 70, s: 25, hl: 'none', rim: false, out: helm },
          { p: helm, kind: 'round', c: [800, 450], r: 210, s: 110, hl: 'spot' }, { p: shield, kind: 'round', axis: 'x', c: [560, 770], r: 90, s: 40, hl: 'stripe' },
          { p: blade, kind: 'face', n: [0.3, 0, 0.95], out: guard }, { p: grip, kind: 'round', axis: 'x', c: [1040, 845], r: 12, s: 6, hl: 'none', rim: false }, { p: guard, kind: 'round', axis: 'y', c: [1040, 795], r: 16, s: 8, hl: 'none', rim: false }],
        cast: { pts: ellPts(800, 972, 300, 42), h: 720 } };
    } },
];
/** Eyes, glints and a smile. */
function face(lx, rx, y, my, oh = false) {
  const eye = x => [{ p: P(q => q.ellipse(x, y, 28, 44, 0, 0, TAU)), fill: INK, w: 4 }, { p: circ(x + 9, y - 16, 10), fill: '#ffffff', stroke: false }];
  const mouth = oh ? { p: ell((lx + rx) / 2, my + 20, 26, 34), fill: INK, w: 4 } : { p: P(q => q.arc((lx + rx) / 2, my - 40, 60, 0.2 * Math.PI, 0.8 * Math.PI)), w: 8 };
  return [...eye(lx), ...eye(rx), mouth];
}
TEMPLATES.push(...MATERIAL_TEMPLATES, ...POSE_TEMPLATES);
CATS.push(...EXTRA_CATS, SHEET_CAT, SCENE_CAT);
CATS.unshift(MINE_CAT);
export const templateById = id => (typeof id === 'string' && id.startsWith('mine-') ? mineById(id) : null) || TEMPLATES.find(t => t.id === id) || SHEETS.find(t => t.id === id) || SCENES.find(t => t.id === id) || null;
/** The light a template uses (every template follows the chosen light since v0.25). */
export const lightFor = (t, dir) => (t.fixedLight ? 'tl' : dir);   // (no template is fixed any more since v0.25; kept for safety)
const built = new Map();
export function shapesOf(t) { if (!built.has(t.id)) built.set(t.id, t.build()); return built.get(t.id); }

/* ------------------------------------------------------------------ drawing */

function clipOut(g, out) { const r = new Path2D(); r.rect(-10, -10, W + 20, H + 20); r.addPath(out); g.clip(r, 'evenodd'); }
function clipForm(g, f) { if (f.out) clipOut(g, f.out); g.clip(f.p, f.rule || 'nonzero'); }

/** The outline: what goes on the locked Line art layer. */
export function drawLines(g, t, { title = true } = {}) {
  const sh = shapesOf(t);
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const ln of sh.lines) {
    g.save();
    if (ln.out) clipOut(g, ln.out);
    if (ln.fill) { g.fillStyle = ln.fill; g.fill(ln.p, ln.rule || 'nonzero'); }
    if (ln.stroke !== false) { g.strokeStyle = ln.c || INK; g.lineWidth = ln.w || 9; g.setLineDash(ln.dash || []); g.stroke(ln.p); }
    g.restore();
  }
  if (title) { g.fillStyle = '#8a8f9c'; g.font = '600 30px system-ui, -apple-system, "Segoe UI", sans-serif'; g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillText(`Practice · ${t.title}`, W - 28, H - 26); }
}

/** The sun in the corner with an arrow pointing the way the light travels. */
export function drawLight(g, dir) {
  const L = lightById(dir), [x, y] = L.sun, r = 34, c = '#f0a020';
  g.save(); g.lineCap = 'round';
  g.fillStyle = 'rgba(255,214,70,0.9)'; g.strokeStyle = c; g.lineWidth = 6;
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.stroke();
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8; g.beginPath(); g.moveTo(x + Math.cos(a) * (r + 12), y + Math.sin(a) * (r + 12)); g.lineTo(x + Math.cos(a) * (r + 28), y + Math.sin(a) * (r + 28)); g.stroke(); }
  const dx = -L.x, dy = -L.y, n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
  const x1 = x + ux * 78, y1 = y + uy * 78, x2 = x + ux * 200, y2 = y + uy * 200;
  g.setLineDash([16, 12]); g.lineWidth = 5; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]);
  const a = Math.atan2(uy, ux), k = 24;
  g.beginPath(); g.moveTo(x2 - k * Math.cos(a - 0.45), y2 - k * Math.sin(a - 0.45)); g.lineTo(x2, y2); g.lineTo(x2 - k * Math.cos(a + 0.45), y2 - k * Math.sin(a + 0.45)); g.stroke();
  g.restore();
}

let scratchC = null;
function scratch(k) {
  const w = Math.ceil(W * k), hh = Math.ceil(H * k);
  if (!scratchC) scratchC = document.createElement('canvas');
  if (scratchC.width !== w || scratchC.height !== hh) { scratchC.width = w; scratchC.height = hh; }
  const sg = scratchC.getContext('2d');
  return { c: scratchC, g: sg, clear() { sg.setTransform(1, 0, 0, 1, 0, 0); sg.globalCompositeOperation = 'source-over'; sg.filter = 'none'; sg.clearRect(0, 0, w, hh); sg.setTransform(k, 0, 0, k, 0, 0); } };
}

/** Area of a form that moving `s` away from the light leaves the form: the side turned away from the light. */
function awayRegion(S, f, ux, uy, s, colour) {
  const sg = S.g; S.clear();
  sg.save(); if (f.out) clipOut(sg, f.out);
  sg.fillStyle = colour; sg.fill(f.p, f.rule || 'nonzero');
  sg.globalCompositeOperation = 'destination-out'; sg.translate(ux * s, uy * s); sg.fill(f.p, f.rule || 'nonzero');
  sg.restore();
}

function shadeRound(g, f, L, S) {
  const blit = () => g.drawImage(S.c, 0, 0, W, H);
  let vx = L.x, vy = L.y;
  if (f.axis === 'x') vy = 0;
  if (f.axis === 'y') vx = 0;
  const len = Math.hypot(vx, vy), s = f.s ?? f.r * 0.5, cav = f.kind === 'cavity';
  const lit = len > 0.15;
  g.save(); clipForm(g, f);
  g.fillStyle = cav ? Z.half : lit ? Z.light : Z.half; g.fillRect(0, 0, W, H);
  g.restore();
  if (lit) {
    const ux = (vx / len) * (cav ? -1 : 1), uy = (vy / len) * (cav ? -1 : 1);
    if (!cav) { awayRegion(S, f, ux, uy, s * 1.4, Z.half); blit(); }
    awayRegion(S, f, ux, uy, s, Z.shadow);
    if (!cav && f.rim !== false) {
      blit();
      const sg = S.g; sg.save(); sg.globalCompositeOperation = 'source-in'; sg.strokeStyle = Z.reflect; sg.lineWidth = Math.max(10, f.r * 0.17); sg.stroke(f.p); sg.restore();
    }
    blit();
    g.save(); clipForm(g, f); g.translate(ux * s, uy * s); g.strokeStyle = Z.core; g.lineWidth = Math.max(6, f.r * 0.09); g.stroke(f.p); g.restore();
  }
  // Where the mushroom's cap hangs over the stem it throws a band of shadow onto the top of it.
  if (f.capShadow) { g.save(); clipForm(g, f); const gr = g.createLinearGradient(0, 600, 0, 720); gr.addColorStop(0, Z.shadow); gr.addColorStop(1, 'rgba(117,132,207,0)'); g.fillStyle = gr; g.fillRect(0, 560, W, 170); g.restore(); }
  highlight(g, f, L);
}

function highlight(g, f, L) {
  if (!f.hl || f.hl === 'none' || f.kind === 'cavity') return;
  const n = Math.hypot(L.x, L.y) || 1, [cx, cy] = f.c, r = f.r;
  g.save(); clipForm(g, f);
  g.fillStyle = Z.high; g.strokeStyle = Z.ring; g.lineWidth = 4;
  if (f.hl === 'spot') {
    const x = cx + (L.x / n) * r * 0.45, y = cy + (L.y / n) * r * 0.45;
    g.beginPath(); g.ellipse(x, y, r * 0.16, r * 0.11, Math.atan2(L.y, L.x), 0, TAU); g.fill(); g.stroke();
  } else if (f.hl === 'stripe') {
    const x = cx + (Math.abs(L.x) < 0.15 ? -0.1 : Math.sign(L.x) * 0.5) * r;
    g.fillRect(x - r * 0.06, 0, r * 0.12, H); g.strokeRect(x - r * 0.06, -10, r * 0.12, H + 20);
  } else if (f.hl === 'hstripe') {
    const y = cy + (L.y < 0 ? -0.45 : 0.45) * r;
    g.fillRect(0, y - r * 0.1, W, r * 0.2); g.strokeRect(-10, y - r * 0.1, W + 20, r * 0.2);
  }
  g.restore();
}

function faceValue(f, L) { const [a, b, c] = light3(L), [nx, ny, nz] = f.n, k = Math.hypot(nx, ny, nz) || 1; return (a * nx + b * ny + c * nz) / k; }
function shadeFace(g, f, L) {
  const v = faceValue(f, L);
  g.save(); clipForm(g, f);
  g.fillStyle = v >= 0.7 ? Z.light : v >= 0.35 ? Z.half : Z.shadow; g.fillRect(0, 0, W, H);
  g.restore();
}

function castShadow(g, sh, L, S) {
  const c = sh.cast; if (!c || fromBelow(L)) return;
  const sg = S.g; S.clear();
  const dx = c.float ? -L.x * 70 : -L.x * c.h * 0.6, dy = c.float ? 0 : c.h * 0.05 + Math.abs(L.x) * c.h * 0.04;
  const shape = hull([...c.pts, ...c.pts.map(([x, y]) => [x + dx, y + dy])]);
  if ('filter' in sg) sg.filter = 'blur(10px)';
  sg.fillStyle = Z.cast; sg.fill(poly(shape));
  if (!c.float) {
    const mx = c.pts.reduce((a, p) => a + p[0], 0) / c.pts.length, my = c.pts.reduce((a, p) => a + p[1], 0) / c.pts.length;
    sg.fillStyle = Z.contact; sg.fill(poly(c.pts.map(([x, y]) => [mx + (x - mx) * 0.85 + dx * 0.08, my + (y - my) * 0.7])));
  }
  sg.filter = 'none';
  sg.globalCompositeOperation = 'destination-out';
  for (const f of sh.forms) { sg.save(); if (f.out) clipOut(sg, f.out); sg.fill(f.p, f.rule || 'nonzero'); sg.restore(); }
  g.drawImage(S.c, 0, 0, W, H);
}

export const LEGEND = [['Highlight', Z.high], ['Light', Z.light], ['Halftone', Z.half], ['Core shadow', Z.core], ['Shadow', Z.shadow], ['Reflected light', Z.reflect], ['Cast shadow', Z.cast]];
function legend(g) {
  g.save();
  g.fillStyle = 'rgba(255,255,255,0.92)'; g.strokeStyle = '#7d9fdc'; g.lineWidth = 3;
  g.beginPath(); g.rect(22, 856, 300, 322); g.fill(); g.stroke();
  g.font = '700 28px system-ui, -apple-system, "Segoe UI", sans-serif'; g.fillStyle = '#2a62c9'; g.textBaseline = 'middle'; g.fillText('Shading guide', 40, 890);
  g.font = '500 25px system-ui, -apple-system, "Segoe UI", sans-serif';
  LEGEND.forEach(([label, col], i) => {
    const y = 935 + i * 34;
    g.fillStyle = col; g.fillRect(40, y - 12, 36, 24); g.strokeStyle = label === 'Highlight' ? Z.ring : '#9aa3b5'; g.lineWidth = 2; g.strokeRect(40, y - 12, 36, 24);
    g.fillStyle = '#24252d'; g.fillText(label, 90, y);
  });
  g.restore();
}

/** The shading guide for a template and light: k scales it down for thumbnails. */
export function drawGuide(g, t, dir, { k = 1, key = true } = {}) {
  const sh = shapesOf(t), L = lightById(dir), S = scratch(k);
  castShadow(g, sh, L, S);
  for (const f of sh.forms) (f.kind === 'face' ? shadeFace(g, f, L) : shadeRound(g, f, L, S));
  if (key) legend(g);
}

/** A small picture of a template: guide and line art. */
export function thumbCanvas(t, dir, w = 240) {
  const k = w / W, c = document.createElement('canvas');
  c.width = w; c.height = Math.round(H * k);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.scale(k, k);
  if (t.example) t.example(g, lightById(dir)); else if (t.kind !== 'pose') drawGuide(g, t, lightFor(t, dir), { k, key: false });
  drawLines(g, t, { title: false });
  return c;
}

/* ------------------------------------------------------------------ the painting */

const LAYER = { guide: 'Shading guide', light: 'Light', lines: 'Line art', colours: 'Colours', cast: 'Cast shadow', example: 'Example (peek)', mannequin: 'Mannequin', sketch: 'Sketch', ink: 'Ink' };

export async function buildPracticePainting(t, dir) {
  const draw = async fn => { const c = document.createElement('canvas'); c.width = W; c.height = H; fn(c.getContext('2d')); return canvasToBlob(c); };
  dir = lightFor(t, dir);
  const p = newPainting({ name: `${t.kind === 'pose' ? 'Pose' : 'Practice'} · ${t.title}${t.cat === 'chibi' ? ' (chibi)' : ''}`, w: W, h: H, paper: '#ffffff' });
  if (t.kind === 'pose') {
    // Draw over a faint mannequin: sketch, then ink, colour underneath.
    const man = newLayer(LAYER.mannequin, { locked: true, opacity: 0.45, data: await draw(g => drawLines(g, t)) });
    const colours = newLayer(LAYER.colours), sketch = newLayer(LAYER.sketch), inkL = newLayer(LAYER.ink);
    p.layers = [man, colours, sketch, inkL]; p.active = sketch.id;
    return p;
  }
  if (t.example) {
    const cast = newLayer(LAYER.cast, { blend: 'multiply' }), colours = newLayer(LAYER.colours);
    const ex = newLayer(LAYER.example, { locked: true, visible: false, data: await draw(g => t.example(g, lightById(dir))) });
    const lightL = newLayer(LAYER.light, { locked: true, data: await draw(g => drawLight(g, dir)) });
    const lines = newLayer(LAYER.lines, { locked: true, data: await draw(g => drawLines(g, t)) });
    p.layers = [cast, colours, ex, lightL, lines]; p.active = colours.id;
    return p;
  }
  const cast = newLayer(LAYER.cast, { blend: 'multiply' });
  const colours = newLayer(LAYER.colours);
  const guide = newLayer(LAYER.guide, { locked: true, visible: false, opacity: 0.75, data: await draw(g => drawGuide(g, t, dir)) });
  const lightL = newLayer(LAYER.light, { locked: true, data: await draw(g => drawLight(g, dir)) });
  const lines = newLayer(LAYER.lines, { locked: true, data: await draw(g => drawLines(g, t)) });
  p.layers = [cast, colours, guide, lightL, lines];
  p.active = colours.id;
  return p;
}

const links = settings => settings.get('lessons', {});
function setLink(settings, pid, patch) { const all = links(settings); all[pid] = { ...(all[pid] || {}), ...patch }; settings.set('lessons', all); }

export async function startPractice(t, dir, { settings, open }) {
  const p = await buildPracticePainting(t, dir);
  await savePainting(p, null);
  setLink(settings, p.id, { id: 'practice', tpl: t.id, light: lightFor(t, dir), step: 0, small: false });
  if (!t.fixedLight && t.kind !== 'pose') settings.set('practiceLight', dir);
  return open(p.id);
}

/** Redraw the guide and the sun of an open practice painting for a new light (one undo step). */
export function relight(ed, settings, t, dir) {
  const find = name => ed.doc.layers.find(l => l.name === name);
  // Material studies have the finished example (lit the new way) instead of a shading guide.
  const gl = find(t.example ? LAYER.example : LAYER.guide), ll = find(LAYER.light);
  if (!gl || !ll) { toast('This painting\'s guide layers have been renamed or deleted', { type: 'warn' }); return false; }
  const a = ed.painter.paintLayer(gl.id, g => { g.clearRect(0, 0, W, H); if (t.example) t.example(g, lightById(dir)); else drawGuide(g, t, dir); });
  const b = ed.painter.paintLayer(ll.id, g => { g.clearRect(0, 0, W, H); drawLight(g, dir); });
  ed.structural('Move the light', () => {}, { undo: () => { a.undo(); b.undo(); }, redo: () => { a.redo(); b.redo(); } });
  setLink(settings, ed.doc.id, { light: dir });
  settings.set('practiceLight', dir);
  toast(`Light now comes from the ${lightById(dir).label.toLowerCase()}${gl.visible ? '' : t.example ? '. Peek at the finished example to see what changed' : '. Peek at the shading guide to see what changed'}`, { ms: 3000 });
  if (t.example && window.saCoach) window.saCoach.go(window.saCoach.step);   // the steps name the sides: say them again
  return true;
}

/** Choose where the light comes from: drag the sun round the dial, any angle all the way round. */
export function pickLight(t, current, onPick, title = 'Where does the light come from?') {
  let deg = degOf(current), raf = 0;
  const s = sheet({ title });
  const CW = 320, CH = 320, cx = CW / 2, cy = CH / 2, R = 136, dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'light-dial', width: CW * dpr, height: CH * dpr, style: { width: CW + 'px', height: CH + 'px' }, role: 'slider', tabindex: '0', 'aria-label': 'Light direction', 'aria-valuemin': '0', 'aria-valuemax': '359' });
  const note = h('p', { class: 'hint light-note' });
  const words = h('p', { class: 'light-words' });
  let thumb = thumbCanvas(t, 'a' + deg, 200);
  const draw = () => {
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, CW, CH);
    g.drawImage(thumb, cx - 100, cy - 75, 200, 150);
    g.strokeStyle = 'rgba(240,160,32,.55)'; g.lineWidth = 3; g.setLineDash([6, 7]);
    g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke(); g.setLineDash([]);
    g.strokeStyle = 'rgba(138,143,156,.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - R - 8, cy); g.lineTo(cx - R + 10, cy); g.moveTo(cx + R - 10, cy); g.lineTo(cx + R + 8, cy); g.stroke();
    for (const L of LIGHTS) { const a = degOf(L.id) * DEG; g.fillStyle = 'rgba(240,160,32,.6)'; g.beginPath(); g.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, 3.5, 0, TAU); g.fill(); }
    const a = deg * DEG, x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R;
    g.fillStyle = '#ffd646'; g.strokeStyle = '#f0a020'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, 15, 0, TAU); g.fill(); g.stroke();
    for (let i = 0; i < 8; i++) { const b = i * TAU / 8; g.beginPath(); g.moveTo(x + Math.cos(b) * 19, y + Math.sin(b) * 19); g.lineTo(x + Math.cos(b) * 26, y + Math.sin(b) * 26); g.stroke(); }
    words.textContent = `Light from: ${lightWords(deg).toLowerCase()}`;
    note.textContent = fromBelow(lightById('a' + deg)) ? 'Light from below the ground (like a campfire or a torch held low): no shadow falls on the ground, and the lit side is underneath. Spooky!' : '';
    cv.setAttribute('aria-valuenow', String(deg)); cv.setAttribute('aria-valuetext', words.textContent);
  };
  const set = d => {
    const nd = clampDeg(d); if (nd === deg) return; deg = nd;
    cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { thumb = thumbCanvas(t, 'a' + deg, 200); draw(); });
    draw();
  };
  const angleAt = e => {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left - cx, y = e.clientY - r.top - cy;
    return Math.atan2(y, x) / DEG;
  };
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); set(Math.round(angleAt(e) / 5) * 5); e.preventDefault(); });
  cv.addEventListener('pointermove', e => { if (cv.hasPointerCapture(e.pointerId)) set(Math.round(angleAt(e) / 5) * 5); });
  cv.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { set(deg - 5); e.preventDefault(); } if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { set(deg + 5); e.preventDefault(); } });
  s.body.append(h('p', { class: 'hint' }, 'Drag the ☀️ round the dial. The guide and the sun on the page change to match; your painting stays as it is.'),
    h('div', { class: 'dial-wrap' }, cv), words, note,
    h('div', { class: 'chip-row light-row' }, ...LIGHTS.map(L => h('button', { class: 'chip', onclick: () => set(degOf(L.id)) }, `${L.arrow} ${L.label}`))),
    h('button', { class: 'btn wide', onclick: () => { s.close(); onPick(idForDeg(deg)); } }, '☀️ Use this light'));
  draw();
  return s;
}

/* ------------------------------------------------------------------ pixel versions (for Pixel Art) */

const hexRgb = hx => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));
const PX_INK = '#24252d', PX_CAST = '#6e6787';
const ZONES = [Z.light, Z.half, Z.shadow, Z.core, Z.reflect, Z.high].map(hexRgb);

/** Painting-space box the object (and its cast shadow for this light) fills. */
export function objectBox(t, dir) {
  const k = 0.2, c = document.createElement('canvas'); c.width = W * k; c.height = H * k;
  const g = c.getContext('2d'); g.scale(k, k); drawGuide(g, t, dir, { k, key: false });
  for (const f of shapesOf(t).forms) g.fill(f.p, f.rule || 'nonzero');
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0: x0 / k, y0: y0 / k, x1: (x1 + 1) / k, y1: (y1 + 1) / k };
}

/**
 * A template as pixel art, n × n (16 or 32): { w, h, sprite (outline, RGBA), guide (RGBA), regions, palette }.
 * Each part becomes a region; the outline is one pixel wide where a part meets the paper or the part under it,
 * so Pixel Art's bucket fills each part without leaking. The guide is the shading guide, one colour per pixel.
 */
const pxCache = new Map();
export function pixelTemplate(t, dir, n = 32) {
  const key = `${t.id}|${lightById(dir).id}|${n}`;
  if (pxCache.has(key)) { const v = pxCache.get(key); pxCache.delete(key); pxCache.set(key, v); return v; }
  const v = makePixelTemplate(t, dir, n);
  pxCache.set(key, v); if (pxCache.size > 60) pxCache.delete(pxCache.keys().next().value);
  return v;
}
function makePixelTemplate(t, dir, n) {
  const hand = n === 16 ? handMap(t.id) : null;
  if (hand) return makeHand16(t, dir, hand);
  const sh = shapesOf(t), ss = n <= 32 ? 8 : n <= 64 ? 4 : 3, N = n * ss;
  const b = t.box || objectBox(t, dir), side = Math.max(b.x1 - b.x0, b.y1 - b.y0) * n / (n - (t.box ? 0 : 2));
  const ox = (b.x0 + b.x1) / 2 - side / 2, oy = (b.y0 + b.y1) / 2 - side / 2, k = N / side;
  const big = () => { const c = document.createElement('canvas'); c.width = N; c.height = N; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(k, 0, 0, k, -ox * k, -oy * k); return { c, g }; };
  const cover = (draw, min = 0.5) => {
    const { g } = big(); g.fillStyle = '#fff'; draw(g);
    const d = g.getImageData(0, 0, N, N).data, out = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0; for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) s += d[(((y * ss + j) * N) + x * ss + i) * 4 + 3];
      out[y * n + x] = s / (ss * ss * 255) >= min ? 1 : 0;
    }
    return out;
  };
  // Regions: one per part (later parts on top), clipped like the painting.
  const reg = new Uint8Array(n * n);
  sh.forms.forEach((f, i) => {
    const m = cover(g => { if (f.out) clipOut(g, f.out); g.fill(f.p, f.rule || 'nonzero'); });
    for (let p = 0; p < m.length; p++) if (m[p]) reg[p] = i + 1;
  });
  sh.lines.filter(l => l.px).forEach((l, i) => { const m = cover(g => g.fill(l.p)); for (let p = 0; p < m.length; p++) if (m[p] && reg[p]) reg[p] = 100 + i; });
  const ink = hexRgb(PX_INK), sprite = new Uint8ClampedArray(n * n * 4), put = (a, p, [r, g, bl]) => { a.set([r, g, bl, 255], p * 4); };
  const at = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : reg[y * n + x]);
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // Clean-up 1: single pixels sticking out of a part (3 of their 4 sides are something else) go to their neighbours.
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = reg[y * n + x]; if (!r) continue;
    const nb = N4.map(([dx, dy]) => at(x + dx, y + dy)), other = nb.filter(q => q !== r);
    if (other.length >= 3) { const cnt = {}; other.forEach(q => { cnt[q] = (cnt[q] || 0) + 1; }); reg[y * n + x] = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; }
  }
  const line = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = reg[y * n + x]; if (!r) continue;
    if (N4.some(([dx, dy]) => { const q = at(x + dx, y + dy); return q === 0 || q < r; })) line[y * n + x] = 1;
  }
  // Clean-up 2: doubled corners on the outside edge. A line pixel with line on one side and above/below (an L)
  // and paper on its other two sides is dropped; the two lines it joined still touch corner to corner, which
  // Pixel Art's bucket (4-way) can't get through.
  const L = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : line[y * n + x]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!line[y * n + x]) continue;
    const hx = [L(x - 1, y), L(x + 1, y)], vy = [L(x, y - 1), L(x, y + 1)];
    if (hx[0] + hx[1] !== 1 || vy[0] + vy[1] !== 1) continue;
    const ox = hx[0] ? 1 : -1, oy = vy[0] ? 1 : -1;     // the two sides without line
    if (at(x + ox, y) === 0 && at(x, y + oy) === 0) { line[y * n + x] = 0; reg[y * n + x] = 0; }
  }
  for (let p = 0; p < n * n; p++) if (line[p]) put(sprite, p, ink);
  // Filled details (eyes) where they are big enough to show.
  for (const l of sh.lines.filter(l => l.fill === INK)) { const m = cover(g => g.fill(l.p), 0.4); for (let p = 0; p < m.length; p++) if (m[p] && reg[p]) put(sprite, p, ink); }
  // From 64 × 64 up there's room for the details too (mouths, whiskers, straps, spots): one-pixel lines.
  if (n >= 64) {
    const parts = new Set(sh.forms.map(f => f.p));
    for (const l of sh.lines) {
      if (parts.has(l.p) || l.px || l.fill || l.stroke === false || l.guide || l.dash) continue;
      const m = cover(g => { if (l.out) clipOut(g, l.out); g.strokeStyle = '#fff'; g.lineWidth = 1.15 / (k / ss); g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(l.p); }, 0.3);
      for (let p = 0; p < m.length; p++) if (m[p]) put(sprite, p, ink);
    }
  }
  const palette = [ink, ...t.palette.flatMap(c => [c.base, c.shadow, c.light].map(hexRgb)), hexRgb(PX_CAST), [255, 255, 255]];
  if (t.example) {
    // Material studies: the finished example, shrunk (box average) and simplified to 12 colours.
    const { g: eg } = big(); t.example(eg, lightById(dir));
    const d = eg.getImageData(0, 0, N, N).data, guide = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let r = 0, g2 = 0, b2 = 0, a = 0;
      for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const o = (((y * ss + j) * N) + x * ss + i) * 4, al = d[o + 3]; r += d[o] * al; g2 += d[o + 1] * al; b2 += d[o + 2] * al; a += al; }
      const p = (y * n + x) * 4; if (!a) continue;
      guide[p] = r / a; guide[p + 1] = g2 / a; guide[p + 2] = b2 / a; guide[p + 3] = reg[y * n + x] ? 255 : a / (ss * ss) > 60 ? 255 : 0;
    }
    hardAlpha(guide);
    const gp = medianCut([guide], 12); quantize(guide, gp);
    return { w: n, h: n, sprite, guide, regions: reg, palette: [...palette, ...gp] };
  }
  // The guide: the most common zone colour in each pixel; cast shadow where it covers the paper.
  const { g: gg } = big(); drawGuide(gg, t, dir, { k: k, key: false });
  const d = gg.getImageData(0, 0, N, N).data, guide = new Uint8ClampedArray(n * n * 4), cast = hexRgb(PX_CAST);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = y * n + x, votes = new Array(ZONES.length).fill(0); let castA = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const o = (((y * ss + j) * N) + x * ss + i) * 4;
      if (d[o + 3] < 200) { castA += d[o + 3]; continue; }
      let best = 0, bd = Infinity; ZONES.forEach((z, zi) => { const dd = (z[0] - d[o]) ** 2 + (z[1] - d[o + 1]) ** 2 + (z[2] - d[o + 2]) ** 2; if (dd < bd) { bd = dd; best = zi; } });
      votes[best]++;
    }
    if (reg[p]) put(guide, p, ZONES[votes.indexOf(Math.max(...votes))]);
    else if (castA / (ss * ss) > 40) put(guide, p, cast);
  }
  return { w: n, h: n, sprite, guide, regions: reg, palette };
}

/** The box (page units) round a template's parts only (no cast shadow), cached. */
const formBoxes = new Map();
function formsBox(t) {
  if (formBoxes.has(t.id)) return formBoxes.get(t.id);
  const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true }); g.scale(0.25, 0.25);
  for (const f of shapesOf(t).forms) g.fill(f.p, f.rule || 'nonzero');
  const d = g.getImageData(0, 0, 400, 300).data; let x0 = 400, y0 = 300, x1 = 0, y1 = 0;
  for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) if (d[(y * 400 + x) * 4 + 3] > 100) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
  const b = { x0: x0 * 4, y0: y0 * 4, x1: x1 * 4, y1: y1 * 4 }; formBoxes.set(t.id, b); return b;
}

/**
 * A hand-pixelled 16 × 16 version (pixel16.js): the parts come from the map, the outline is worked out from them as
 * for the automatic versions, and the shading guide and cast shadow are sampled from the real shapes (for any
 * light) by stretching the map's drawing over the template's parts.
 */
function makeHand16(t, dir, hand) {
  const n = 16, reg = Uint8Array.from(hand.reg), ink = hexRgb(PX_INK);
  const at = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : reg[y * n + x]);
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const line = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = reg[y * n + x]; if (!r) continue;
    if (N4.some(([dx, dy]) => { const q = at(x + dx, y + dy); return q === 0 || q < r; })) line[y * n + x] = 1;
  }
  const sprite = new Uint8ClampedArray(n * n * 4), put = (a, p, [r, g, b]) => { a.set([r, g, b, 255], p * 4); };
  for (let p = 0; p < n * n; p++) if (line[p] || hand.ink[p]) put(sprite, p, ink);
  // Where the map's drawing sits, and where the template's parts sit on the page.
  let hx0 = n, hy0 = n, hx1 = 0, hy1 = 0;
  for (let p = 0; p < n * n; p++) if (reg[p]) { const x = p % n, y = (p / n) | 0; hx0 = Math.min(hx0, x); hy0 = Math.min(hy0, y); hx1 = Math.max(hx1, x + 1); hy1 = Math.max(hy1, y + 1); }
  const fb = formsBox(t), sx = (fb.x1 - fb.x0) / (hx1 - hx0), sy = (fb.y1 - fb.y0) / (hy1 - hy0);
  const G = 0.5, c = document.createElement('canvas'); c.width = W * G; c.height = H * G;
  const gg = c.getContext('2d', { willReadFrequently: true }); gg.scale(G, G); drawGuide(gg, t, dir, { k: G, key: false });
  const d = gg.getImageData(0, 0, c.width, c.height).data, guide = new Uint8ClampedArray(n * n * 4), cast = hexRgb(PX_CAST), SS = 4;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = y * n + x, votes = new Array(ZONES.length).fill(0); let castA = 0, got = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const X = Math.round((fb.x0 + (x + (i + 0.5) / SS - hx0) * sx) * G), Y = Math.round((fb.y0 + (y + (j + 0.5) / SS - hy0) * sy) * G);
      if (X < 0 || Y < 0 || X >= c.width || Y >= c.height) continue;
      const o = (Y * c.width + X) * 4; got++;
      if (d[o + 3] < 200) { castA += d[o + 3]; continue; }
      let best = 0, bd = Infinity; ZONES.forEach((z, zi) => { const dd = (z[0] - d[o]) ** 2 + (z[1] - d[o + 1]) ** 2 + (z[2] - d[o + 2]) ** 2; if (dd < bd) { bd = dd; best = zi; } });
      votes[best]++;
    }
    if (reg[p]) put(guide, p, ZONES[votes.some(v => v) ? votes.indexOf(Math.max(...votes)) : 0]);
    else if (got && castA / got > 40) put(guide, p, cast);
  }
  const palette = [ink, ...t.palette.flatMap(c2 => [c2.base, c2.shadow, c2.light].map(hexRgb)), hexRgb(PX_CAST), [255, 255, 255]];
  return { w: n, h: n, sprite, guide, regions: reg, palette, hand: true };
}

/** The pixel version as a layered .aseprite: hidden shading guide under the sprite layer (outline to colour in). */
export async function pixelAseprite(t, dir, n) {
  const px = pixelTemplate(t, lightFor(t, dir), n);
  if (t.kind === 'pose') {
    // Draw your sprite on top of a faint mannequin.
    return asepriteBytes({ w: n, h: n, palette: px.palette, layers: [
      { name: 'Mannequin', visible: true, opacity: 90, rgba: px.sprite },
      { name: 'Sprite', visible: true, opacity: 255, rgba: new Uint8ClampedArray(n * n * 4) },
    ] });
  }
  if (t.example) {
    return asepriteBytes({ w: n, h: n, palette: px.palette, layers: [
      { name: 'Finished example', visible: false, opacity: 255, rgba: px.guide },
      { name: 'Spare outline', visible: false, opacity: 255, rgba: new Uint8ClampedArray(px.sprite) },
      { name: 'Sprite', visible: true, opacity: 255, rgba: px.sprite },
    ] });
  }
  return asepriteBytes({ w: n, h: n, palette: px.palette, layers: [
    { name: 'Shading guide', visible: false, opacity: 200, rgba: px.guide },
    { name: 'Spare outline', visible: false, opacity: 255, rgba: new Uint8ClampedArray(px.sprite) },
    { name: 'Sprite', visible: true, opacity: 255, rgba: px.sprite },
  ] });
}

/** A crisp, scaled-up picture of the pixel version (outline over the guide when `guide`). */
export function pixelPreview(t, dir, n, size = 240, { guide = true } = {}) {
  const px = pixelTemplate(t, lightFor(t, dir), n), c = document.createElement('canvas'); c.width = size; c.height = size;
  const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, size, size);
  if (t.kind === 'pose') guide = false;
  const tmp = document.createElement('canvas'); tmp.width = n; tmp.height = n; const tg = tmp.getContext('2d');
  if (guide) { tg.putImageData(new ImageData(px.guide, n, n), 0, 0); g.globalAlpha = 0.8; g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, size, size); g.globalAlpha = 1; }
  tg.clearRect(0, 0, n, n); tg.putImageData(new ImageData(px.sprite, n, n), 0, 0); g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, size, size);
  return c;
}

/** Pixel version: preview, then send it to Pixel Art (it asks to open it) or save the .aseprite file. */
export function openPixelSheet(t, dir, n, { go = url => { location.href = url; } } = {}) {
  const s = sheet({ title: `👾 ${t.title} · ${n} × ${n}` });
  const name = `${t.kind === 'pose' ? 'Pose' : 'Practice'} ${t.title}${t.cat === 'chibi' ? ' chibi' : ''} ${n}px`;
  let showGuide = true;
  const wrap = h('div', { class: 'px-wrap' });
  const draw = () => wrap.replaceChildren(pixelPreview(t, dir, n, 256, { guide: showGuide }));
  if (t.kind === 'pose') showGuide = false;
  const gBtn = t.kind === 'pose' ? null : h('button', { class: 'btn ghost', onclick: () => { showGuide = !showGuide; gBtn.textContent = showGuide ? '👻 Hide the guide' : '👻 Show the guide'; draw(); } }, '👻 Hide the guide');
  const send = h('button', { class: 'btn wide', onclick: async () => {
    send.disabled = true;
    try { handOffToPixelArt(name, await pixelAseprite(t, dir, n)); s.close(); toast('Opening Pixel Art…', { ms: 1500 }); go('../pixel-art/'); }
    catch (e) { toast(e.message || String(e), { type: 'error', ms: 6000 }); send.disabled = false; }
  } }, '🎨 Open in Pixel Art');
  const file = h('button', { class: 'btn ghost', onclick: async () => { downloadBlob(new Blob([await pixelAseprite(t, dir, n)], { type: 'application/octet-stream' }), `${name.replace(/\s+/g, '-')}.aseprite`); toast('Saved: Pixel Art, your pixel editor and Aseprite can open it', { type: 'ok', ms: 4000 }); } }, '💾 Save .aseprite');
  s.body.append(...[wrap, gBtn ? h('div', { class: 'btn-row left' }, gBtn) : null,
    h('p', { class: 'hint' }, t.kind === 'pose'
      ? 'In Pixel Art the mannequin is on its own faint layer at the bottom and the "Sprite" layer on top is empty: draw your character over the mannequin, then hide or delete the mannequin layer.'
      : `${t.example ? `Light from: ${lightById(dir).label.toLowerCase()}. The finished example, lit the same way, is on a hidden layer underneath.` : `Light from: ${lightById(dir).label.toLowerCase()}. The shading guide is on a hidden layer underneath: show it to check where the light, shadow and highlight pixels go.`} In Pixel Art the outline is on the "Sprite" layer, so the bucket fills each part without leaking (Pixel Art's bucket only looks at the layer you're on). "Spare outline" is a hidden copy in case you paint over a line.`),
    send, file].filter(Boolean));
  draw();
  return s;
}

/* ------------------------------------------------------------------ the coach's steps */

function toggleLayer(name) {
  return ed => {
    const l = ed.doc.layers.find(x => x.name === name); if (!l) return;
    ed.structural(l.visible ? `Hide ${name.toLowerCase()}` : `Show ${name.toLowerCase()}`, () => { l.visible = !l.visible; });
    toast(l.visible ? `${name} on` : `${name} off`, { ms: 1400 });
  };
}
const useLayer = name => ed => { const l = ed.doc.layers.find(x => x.name === name); if (l) { ed.setActive(l.id); toast(`Now painting on "${name}"`, { ms: 1600 }); } };
const alphaOn = ed => { const l = ed.painter.layer(); if (l && !l.alphaLock) ed.toggleAlphaLock(); };
const brush = (id, size, opacity) => ed => ed.setBrush(id, { size, opacity });
const colour = c => ed => ed.setColor(c);
/** For other practice modules' coaches. */
export const coachHelpers = { toggleLayer, useLayer, brush, colour, alphaOn };

/** The lesson-like object the coach card shows inside a practice painting. */
export function practiceLesson(link, settings, pid) {
  if (link.tpl === 'daily') return dailyLesson(link, settings);
  const t = templateById(link.tpl); if (!t) return null;
  if (t.kind === 'sheet') return sheetLesson(t, settings);
  if (t.kind === 'scene') return sceneLesson(t, settings);
  if (t.kind === 'mine') return mineLesson(t, settings);
  if (t.kind === 'pose') return poseLesson(t, settings);
  if (t.example) return materialLesson(t, settings, pid, link);
  const many = t.palette.length > 1;
  const word = { base: 'colour', shadow: 'shadow', light: 'light' }, solo = { base: 'Base colour', shadow: 'Shadow colour', light: 'Light colour' };
  const chips = role => t.palette.map(p => [`🎨 ${many ? `${p.part} ${word[role]}` : solo[role]}`, colour(p[role])]);
  const guideBtn = ['👻 Shading guide on/off', toggleLayer(LAYER.guide)];
  const lightBtn = ['☀️ Move the light', ed => pickLight(t, (links(settings)[ed.doc.id] || {}).light || link.light, d => relight(ed, settings, t, d))];
  const steps = [
    { t: 'Flat colours', say: `Fill each part with its base colour. The outline is on a locked layer on top, so the bucket fills right up to the lines and you can't paint over them.${many ? ' Parts: ' + t.palette.map(p => p.part).join(', ') + '.' : ''}`,
      tip: 'Keep the shading guide off while you fill, or the bucket will stop at its edges.',
      do: [['📄 Colours layer', useLayer(LAYER.colours)], ['🪣 Bucket', ed => ed.setShapeMode('bucket')], ...chips('base')], point: '.toolbar [data-tool=shape]' },
    { t: 'Find the light', say: 'The ☀️ shows where the light comes from, and the arrow which way it travels. Parts facing it are lightest; parts turned away fall into shadow. Peek at the shading guide to see where each tone goes.',
      tip: t.tip, do: [guideBtn, lightBtn] },
    { t: 'Shadows', say: 'Turn on Alpha lock for the Colours layer, so paint only lands on what you\'ve already filled. Then paint the shadow side with the shadow colour. Leave a thin, slightly lighter strip at the very edge of the shadow: that\'s reflected light, bouncing up off the ground.',
      tip: 'Good shadow colours are darker and a little cooler (bluer or purpler), not just the base colour with black added.',
      do: [['📄 Colours layer', useLayer(LAYER.colours)], ['◩ Alpha lock on', alphaOn], ['🖌️ Paint', brush('paint', 40)], ['💨 Airbrush', brush('airbrush', 120)], ...chips('shadow')] },
    { t: 'Soft or hard edges', say: 'Where light turns into shadow is the core shadow, the darkest part of the form. On round things (balls, apples, slimes) blend that edge so it\'s soft. On flat faces (boxes, blades, gems) keep it hard and crisp.',
      do: [['🤏 Blender', brush('blender', 60)], guideBtn] },
    { t: 'Highlights', say: 'Add the lightest colour where the light hits most directly: a small spot on round shapes, a stripe down cylinders, the face or edge turned to the light on boxes. Small and bright works better than big and pale.',
      do: [['🖌️ Paint (small)', brush('paint', 18)], ['🔆 Soft glow', brush('glow', 70)], ...chips('light')] },
    { t: 'Cast shadow', say: 'Switch to the Cast shadow layer. It\'s set to Multiply, so it darkens whatever is under it. Paint the shadow on the ground on the side away from the light: darkest right where the object touches the ground, softer and lighter as it stretches away.',
      tip: 'One mid purple-grey works for any colour of ground with Multiply. Light from below (a campfire or a torch held low)? Then no shadow falls on the ground: skip this step.',
      do: [['📄 Cast shadow layer', useLayer(LAYER.cast)], ['💨 Airbrush', brush('airbrush', 140)], ['🎨 Shadow grey', colour('#6e6787')]] },
    { t: 'Check it', say: 'Turn on the greyscale check: can you see clear lights, mid-tones and darks without the colour? Then peek at the shading guide to compare. Next time, try the same shape with the light from another side.',
      do: [['⚫ Greyscale check', ed => ed.setChecks(!ed.checks.grey, false)], guideBtn, lightBtn], done: true },
  ];
  return {
    id: 'practice', practice: true, title: t.title, label: `🖍️ Practice · ${t.title}`, steps,
    finish({ ed, open, collapse, onPractice }) {
      const cur = (links(settings)[pid] || {}).light || link.light;
      const s = sheet({ title: 'Nice shading! 🎨' });
      s.body.append(
        h('p', { class: 'coach-cheer' }, `That's another ${t.title.toLowerCase()} done.`),
        h('p', { class: 'hint' }, 'Shading clicks with repetition. The same shape with the light from a different side is great practice, and your work is saved in your paintings.'),
        h('div', { class: 'grid two' },
          tileBtn('☀️', 'Same shape, new light', () => pickLight(t, cur, async d => { s.close(); await ed.save(); startPractice(t, d, { settings, open }); }, 'New light for a fresh page')),
          tileBtn('🖍️', 'Practice library', async () => { s.close(); await ed.save(); onPractice && onPractice(); }),
          tileBtn('🖌️', 'Keep painting here', () => { s.close(); collapse(); })));
    },
  };
}

function otherFinish(t, settings, { title, cheer, hint }) {
  return ({ ed, open, collapse, onPractice }) => {
    const s = sheet({ title });
    s.body.append(h('p', { class: 'coach-cheer' }, cheer), h('p', { class: 'hint' }, hint),
      h('div', { class: 'grid two' },
        tileBtn('🔁', 'Fresh page, same one', async () => { s.close(); await ed.save(); startPractice(t, 'tl', { settings, open }); }),
        tileBtn('🖍️', 'Practice library', async () => { s.close(); await ed.save(); onPractice && onPractice(); }),
        tileBtn('🖌️', 'Keep going here', () => { s.close(); collapse(); })));
  };
}

/** Coach for a pose mannequin: draw a character over it. */
function poseLesson(t, settings) {
  const chibi = t.cat === 'chibi';
  const chips = role => t.palette.map(p => [`🎨 ${p.part}${role === 'base' ? '' : ' ' + role}`, colour(p[role])]);
  const manBtn = ['🧍 Mannequin on/off', toggleLayer(LAYER.mannequin)];
  const steps = [
    { t: 'Read the pose', say: `The blue mannequin shows the pose: balls are joints, tubes are limbs. The dashed orange curve is the line of action, the flow of the whole pose. Keep your character following it.`, tip: t.tip },
    { t: 'Block in your character', say: `On the Sketch layer, draw over the mannequin with simple shapes: hair as a big shape on the head, a jacket as boxes over the chest and arms, boots over the feet. Don't worry about neat lines yet.${chibi ? ' Chibi characters are mostly head: give them big eyes and hair.' : ''}`,
      do: [['📄 Sketch layer', useLayer(LAYER.sketch)], ['✏️ Pencil', ed => { ed.setBrush('pencil', { size: 6, opacity: 0.9 }); ed.setColor('#2b2b33'); }]] },
    { t: 'Clothes and details', say: 'Add the things that make it YOUR character: belt, armour plates, a scarf, a hat, a weapon. Let clothes fold where the body bends (elbows, knees, waist).',
      tip: 'Stuck for ideas? Draw one of your game characters, or a D&D character, over the mannequin.' },
    { t: 'Clean lines', say: 'Turn the Sketch layer down (Layers → opacity), switch to the Ink layer and trace your best lines in one confident stroke each. Thicker lines on the outside, thinner inside.',
      do: [['📄 Ink layer', useLayer(LAYER.ink)], ['🖊️ Fineliner', ed => { ed.setBrush('fineliner', { size: 5 }); ed.setColor('#24252d'); }], ['📚 Layers', ed => ed.openLayers()]] },
    { t: 'Colour', say: 'On the Colours layer (under the ink) paint flat colours with a marker or paint brush. Starting colours below; then you can shade it like the other practice pages.',
      do: [['📄 Colours layer', useLayer(LAYER.colours)], ['🖍️ Marker', brush('marker', 28)], ...chips('base')] },
    { t: 'Hide the mannequin', say: 'Hide the mannequin and the sketch and look at your character on its own. Flip the view to check it doesn\'t lean oddly.',
      do: [manBtn, ['🪞 Flip view', ed => ed.flipView()]], done: true },
  ];
  return { id: 'practice', practice: true, title: t.title, label: `${chibi ? '🎮' : '🧍'} Pose · ${t.title}`, steps,
    finish: otherFinish(t, settings, { title: 'Character drawn! 🎉', cheer: 'Nice one. Every character you draw over a mannequin trains your eye for proportions.', hint: 'Try the same pose again with a different character, or the matching chibi pose for a game sprite.' }) };
}

/** Words for the sides of the page facing towards and away from a light. */
export function sideWords(dir) {
  const d = degOf(dir), L = lightById(dir);
  return { lit: lightWords(d).toLowerCase(), away: lightWords(d + 180).toLowerCase(), side: L.x > 0.05 ? 'right' : 'left', other: L.x > 0.05 ? 'left' : 'right' };
}
const fillSides = (text, w) => String(text || '').replace(/\{(lit|away|side|other)\}/g, (_, k) => w[k]);

/** Coach for a material study: steps from the template, then compare with the example. Step texts name the sides of
 *  the current light ({lit}, {away}, {side}, {other}), worked out each time a step is shown. */
function materialLesson(t, settings, pid, link) {
  const cur = () => (links(settings)[pid] || {}).light || link.light || 'tl';
  const w = () => sideWords(cur());
  const peekBtn = ['👀 Finished example on/off', toggleLayer(LAYER.example)];
  const lightBtn = ['☀️ Move the light', ed => pickLight(t, cur(), d => relight(ed, settings, t, d))];
  const pick = (part, which = 'base') => { const p = t.palette.find(x => x.part === part) || t.palette[0]; return colour(p[which]); };
  const brushOf = b => b ? ed => ed.setBrush(b[0], { size: b[1], opacity: b[2] }) : null;
  const sayIn = (step, text) => Object.defineProperty(step, 'say', { get: () => fillSides(text, w()), enumerable: true });
  const steps = [
    sayIn({ t: 'Look first', tip: t.tip, do: [peekBtn, lightBtn, ['📄 Colours layer', useLayer(LAYER.colours)]] }, 'Peek at the finished example to see what you\'re aiming for, then hide it again. The ☀️ shows the light comes from the {lit}. Move it and the example is repainted for the new light.'),
    ...t.steps.map(st => sayIn({ t: st.t, do: [
      ...(st.bucket ? [['🪣 Bucket', ed => ed.setShapeMode('bucket')]] : []),
      ...(st.brush ? [[`🖌️ ${st.brush[0] === 'ink' ? 'Ink pen' : st.brush[0][0].toUpperCase() + st.brush[0].slice(1)}`, brushOf(st.brush)]] : []),
      ...(st.chips ? [[`🎨 ${st.chips}${st.which && st.which !== 'base' ? ' ' + st.which : ''}`, pick(st.chips, st.which || 'base')]] : []),
      ...(st.white ? [['🎨 White', colour('#ffffff')]] : []),
      ['◩ Alpha lock on', alphaOn]] }, st.say)),
    { t: 'Compare', say: 'Show the finished example and compare. Then the greyscale check: does your version have the same big jumps between light and dark? Next time, try the light from another side.',
      do: [peekBtn, ['⚫ Greyscale check', ed => ed.setChecks(!ed.checks.grey, false)], ['📄 Cast shadow layer', useLayer(LAYER.cast)], lightBtn], done: true },
  ];
  return { id: 'practice', practice: true, title: t.title, label: `✨ Material · ${t.title}`, steps,
    finish({ ed, open, collapse, onPractice }) {
      const s = sheet({ title: 'Material done! ✨' });
      s.body.append(h('p', { class: 'coach-cheer' }, `That's ${t.title.toLowerCase()} in the bag.`),
        h('p', { class: 'hint' }, 'Try it again with the light from a different side, without peeking at the example first: that\'s when it really sticks.'),
        h('div', { class: 'grid two' },
          tileBtn('☀️', 'Same one, new light', () => pickLight(t, cur(), async d => { s.close(); await ed.save(); startPractice(t, d, { settings, open }); }, 'New light for a fresh page')),
          tileBtn('🖍️', 'Practice library', async () => { s.close(); await ed.save(); onPractice && onPractice(); }),
          tileBtn('🖌️', 'Keep going here', () => { s.close(); collapse(); })));
    } };
}

/* ------------------------------------------------------------------ the library screen */

export const STYLES = [
  { id: 'smooth', label: '🖌️ Smooth', hint: 'Paint it here in Studio Art with brushes' },
  { id: 'px16', label: '👾 Pixel 16 × 16', n: 16, hint: 'Opens in Pixel Art' },
  { id: 'px32', label: '👾 Pixel 32 × 32', n: 32, hint: 'Opens in Pixel Art' },
  { id: 'px64', label: '👾 Pixel 64 × 64', n: 64, hint: 'Opens in Pixel Art, with details like faces drawn in' },
  { id: 'px128', label: '👾 Pixel 128 × 128', n: 128, hint: 'Opens in Pixel Art, big enough for lots of shading' },
];

export function openPractice({ settings, open }) {
  let dir = settings.get('practiceLight', 'tl');
  if (lightById(dir).id !== dir) dir = 'tl';
  let style = settings.get('practiceStyle', 'smooth');
  if (!STYLES.some(x => x.id === style)) style = 'smooth';
  const s = sheet({ title: '🖍️ Practice library', wide: true, className: 'practice-sheet' });
  let gen = 0;
  const render = () => {
    const my = ++gen, queue = [];
    const custom = !LIGHTS.some(L => L.id === dir);
    const setDir = d => { dir = d; settings.set('practiceLight', dir); render(); };
    const lightRow = h('div', { class: 'chip-row light-row', role: 'radiogroup', 'aria-label': 'Light from' },
      h('span', { class: 'light-lbl' }, '☀️ Light from'),
      ...LIGHTS.map(L => h('button', { class: 'chip' + (L.id === dir ? ' on' : ''), role: 'radio', 'aria-checked': String(L.id === dir), title: L.label, onclick: () => setDir(L.id) }, `${L.arrow} ${L.label}`)),
      h('button', { class: 'chip any-angle' + (custom ? ' on' : ''), role: 'radio', 'aria-checked': String(custom), onclick: () => pickLight(templateById('sphere'), dir, setDir, 'Light from any angle') }, custom ? `🎯 ${lightById(dir).label} (${degOf(dir)}°)` : '🎯 Any angle…'));
    const st = STYLES.find(x => x.id === style);
    const styleRow = h('div', { class: 'chip-row light-row', role: 'radiogroup', 'aria-label': 'Style' },
      h('span', { class: 'light-lbl' }, '✏️ Style'),
      ...STYLES.map(x => h('button', { class: 'chip' + (x.id === style ? ' on' : ''), role: 'radio', 'aria-checked': String(x.id === style), title: x.hint, onclick: () => { style = x.id; settings.set('practiceStyle', style); render(); } }, x.label)));
    const start = t => {
      if (t.kind === 'sheet') return st.n ? openSheetPixel(t, st.n) : (s.close(), startSheet(t, { settings, open }));
      if (t.kind === 'mine') return st.n ? openMinePixel(t, st.n).catch(e => toast(e.message || String(e), { type: 'error' })) : (s.close(), startMine(t, dir, { settings, open }).catch(e => { console.error(e); toast('Could not make that page: ' + (e.message || e), { type: 'error' }); }));
      if (t.kind === 'scene') return st.n ? openScenePixel(t, st.n) : (s.close(), startScene(t, { settings, open }).catch(e => { console.error(e); toast('Could not make that page: ' + (e.message || e), { type: 'error' }); }));
      if (st.n) return openPixelSheet(t, dir, st.n);
      s.close(); startPractice(t, dir, { settings, open }).catch(e => { console.error(e); toast('Could not make that page: ' + (e.message || e), { type: 'error' }); });
    };
    s.body.replaceChildren(...[
      h('p', { class: 'school-intro' }, 'Ready-made line art to practise shading, shadows and colouring. Each page has the outline on a locked layer, a ☀️ showing where the light comes from, and a shading guide you can peek at. Pick the light and the style, then a shape.'),
      lightRow, styleRow,
      st.n ? h('p', { class: 'hint' }, `Pixel versions open in 🎨 Pixel Art as a ${st.n} × ${st.n} sprite with a one-pixel outline, your colours in the palette and the shading guide on a hidden layer.${st.n >= 64 ? ' At this size faces and other details are drawn in too.' : st.n === 16 ? ' At 16 × 16 the outlines are hand-pixelled.' : ''}`) : null,
      st.n === 128 ? h('p', { class: 'hint' }, 'Sprite sheets go up to 64 pixels per cell (Pixel Art sprites are at most 256 pixels across), so they\'re hidden at 128.') : null,
      st.n && st.n < 64 ? h('p', { class: 'hint' }, 'Perspective scenes are backgrounds, so they show from Pixel 64 (a 128 × 96 scene) and Pixel 128 (256 × 192).') : st.n ? h('p', { class: 'hint' }, `Perspective scenes are backgrounds, so they open twice as wide: ${st.n * 2} × ${st.n * 1.5}.`) : null,
      st.n && TEMPLATES.some(t => (t.minPx || 0) > st.n) ? h('p', { class: 'hint' }, st.n < 32 ? 'Some shapes, the material studies and the full-size poses are too small to read at 16 × 16, so they start at 32 or 64. Front-facing chibi poses work even at 16.' : 'Full-size poses are too small to read at 32 × 32, so they start at 64 × 64. Chibi poses are made for small sprites.') : null,
      h('div', { class: 'btn-row left' }, h('button', { class: 'btn ghost', onclick: () => { const pool = TEMPLATES.filter(t => !st.n || (t.minPx || 0) <= st.n); start(pool[Math.floor(Math.random() * pool.length)]); } }, '🎲 Surprise me')),
      ...CATS.map(c => [c, c.id === 'mine' ? mineList() : c.id === 'sheets' ? SHEETS.filter(x => !st.n || (st.n <= 64 && (x.minPx || 0) <= st.n)) : c.id === 'scenes' ? SCENES.filter(() => !st.n || st.n >= 64) : TEMPLATES.filter(t => t.cat === c.id && (!st.n || (t.minPx || 0) <= st.n))])
        .filter(([c, list]) => list.length || (c.id === 'mine' && !st.n)).map(([c, list]) => h('section', { class: 'unit' + (c.id === 'mine' ? ' mine-unit' : '') },
        h('h3', {}, `${c.icon} ${c.title}`), h('p', { class: 'hint' }, c.id === 'mine' && !list.length ? 'Save your own outlines here: a layer of any painting, a Pixel Art sprite or a picture (a photo of line art on paper works too). Then practise on them as often as you like.' : c.blurb),
        c.id === 'mine' ? h('div', { class: 'btn-row left' },
          h('button', { class: 'btn ghost', onclick: () => openMakeTemplate({ onSaved: () => render() }) }, '➕ Make a template'),
          list.length ? h('button', { class: 'btn ghost', onclick: () => openManage({ onChange: () => render() }) }, '✏️ Manage') : null) : null,
        h('div', { class: 'practice-grid' + (st.n ? ' pixel' : '') }, ...list.map(t => {
          const b = h('button', { class: 'practice-card', 'aria-label': `Practise: ${t.title}`, onclick: () => start(t) }, h('span', { class: 'pc-name' }, `${t.icon} ${t.title}`));
          const ph = h('span', { class: 'pc-ph', 'aria-hidden': 'true' }, t.icon); b.prepend(ph);
          if (t.kind === 'mine') { queue.push(() => { mineThumb(t).then(c => { if (c && ph.isConnected) { if (st.n) c.style.imageRendering = 'pixelated'; ph.replaceWith(c); } }).catch(e => console.error(e)); }); return b; }
          queue.push(() => { try { ph.replaceWith(t.kind === 'scene' ? (st.n ? pixelScenePreview(t, st.n, 240) : sceneThumb(t)) : t.kind === 'sheet' ? (st.n ? pixelSheetPreview(t, st.n, 240) : sheetThumb(t)) : st.n ? pixelPreview(t, dir, st.n, 180) : thumbCanvas(t, dir)); } catch (e) { console.error(e); } });
          return b;
        }))))].filter(Boolean));
    // Pictures are drawn one at a time after the screen is up (big pixel sizes take a moment each).
    const next = () => { if (my !== gen || !s.body.isConnected) return; const job = queue.shift(); if (!job) return; job(); setTimeout(next, 0); };
    setTimeout(next, 0);
  };
  render();
  // The template index lives in settings; make sure it matches what's saved on this device.
  const before = JSON.stringify(mineList());
  syncIndex().then(() => { if (JSON.stringify(mineList()) !== before && s.body.isConnected) render(); }).catch(e => console.error(e));
  return s;
}
