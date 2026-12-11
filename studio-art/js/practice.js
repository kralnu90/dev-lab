// Practice Library: ready-made line art to practise shading, shadows and colouring.
// Each template opens a 1600 × 1200 painting with the outline on a locked "Line art" layer on top (you can't paint
// over it, and the bucket fills inside it), a locked "Light" layer showing where the light comes from, a hidden
// "Shading guide" layer that shows where the light, shadow, core shadow, reflected light, highlight and cast shadow
// go for that light, and empty "Colours" and "Cast shadow" (Multiply) layers to paint on.
// The guide is worked out from the shapes and the light direction, so every light direction gets its own guide.
// The coach card (course.js mountCoach) walks through flat colour → shadow → blend → highlight → cast shadow → check.
// Links live with the Art School ones in settings.lessons[paintingId] = { id: 'practice', tpl, light, step, small }.
import { h, toast, sheet, tileBtn } from '../../tileset-creator/js/ui.js';
import { newPainting, newLayer } from './model.js';
import { savePainting } from './storage.js';
import { canvasToBlob } from './export.js';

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
export const lightById = id => LIGHTS.find(l => l.id === id) || LIGHTS[0];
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
      const spots = [[640, 400, 46], [840, 360, 50], [985, 440, 40], [740, 510, 30], [1065, 540, 24]].map(([x, y, r]) => ({ p: circ(x, y, r), w: 6 }));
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
  { id: 'sword', cat: 'objects', title: 'Sword', icon: '🗡️', palette: [pal('Blade', '#c9d4e0', '#5b6b7e', '#ffffff'), pal('Guard', '#d9a63a', '#7d5418', '#ffe08a'), pal('Grip', '#6b3f24', '#2e1a10', '#a0683e')],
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
  { id: 'crystal', cat: 'objects', title: 'Crystal', icon: '💎', palette: [pal('Crystal', '#3f86e0', '#1b2a6b', '#bff0ff')],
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
];
/** Eyes, glints and a smile. */
function face(lx, rx, y, my, oh = false) {
  const eye = x => [{ p: P(q => q.ellipse(x, y, 28, 44, 0, 0, TAU)), fill: INK, w: 4 }, { p: circ(x + 9, y - 16, 10), fill: '#ffffff', stroke: false }];
  const mouth = oh ? { p: ell((lx + rx) / 2, my + 20, 26, 34), fill: INK, w: 4 } : { p: P(q => q.arc((lx + rx) / 2, my - 40, 60, 0.2 * Math.PI, 0.8 * Math.PI)), w: 8 };
  return [...eye(lx), ...eye(rx), mouth];
}
export const templateById = id => TEMPLATES.find(t => t.id === id) || null;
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
    if (ln.stroke !== false) { g.strokeStyle = ln.c || INK; g.lineWidth = ln.w || 9; g.stroke(ln.p); }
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
  const c = sh.cast; if (!c) return;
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
  g.scale(k, k); drawGuide(g, t, dir, { k, key: false }); drawLines(g, t, { title: false });
  return c;
}

/* ------------------------------------------------------------------ the painting */

const LAYER = { guide: 'Shading guide', light: 'Light', lines: 'Line art', colours: 'Colours', cast: 'Cast shadow' };

export async function buildPracticePainting(t, dir) {
  const draw = async fn => { const c = document.createElement('canvas'); c.width = W; c.height = H; fn(c.getContext('2d')); return canvasToBlob(c); };
  const p = newPainting({ name: `Practice · ${t.title}`, w: W, h: H, paper: '#ffffff' });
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
  setLink(settings, p.id, { id: 'practice', tpl: t.id, light: dir, step: 0, small: false });
  settings.set('practiceLight', dir);
  return open(p.id);
}

/** Redraw the guide and the sun of an open practice painting for a new light (one undo step). */
export function relight(ed, settings, t, dir) {
  const find = name => ed.doc.layers.find(l => l.name === name);
  const gl = find(LAYER.guide), ll = find(LAYER.light);
  if (!gl || !ll) { toast('This painting\'s guide layers have been renamed or deleted', { type: 'warn' }); return false; }
  const a = ed.painter.paintLayer(gl.id, g => { g.clearRect(0, 0, W, H); drawGuide(g, t, dir); });
  const b = ed.painter.paintLayer(ll.id, g => { g.clearRect(0, 0, W, H); drawLight(g, dir); });
  ed.structural('Move the light', () => {}, { undo: () => { a.undo(); b.undo(); }, redo: () => { a.redo(); b.redo(); } });
  setLink(settings, ed.doc.id, { light: dir });
  settings.set('practiceLight', dir);
  toast(`Light now comes from the ${lightById(dir).label.toLowerCase()}${gl.visible ? '' : '. Peek at the shading guide to see what changed'}`, { ms: 3000 });
  return true;
}

function pickLight(current, onPick, title = 'Where does the light come from?') {
  const s = sheet({ title });
  s.body.append(h('p', { class: 'hint' }, 'The guide and the ☀️ change to match. Your painting stays as it is.'),
    h('div', { class: 'grid light-grid' }, ...LIGHTS.map(L => {
      const b = tileBtn(L.arrow, L.label, () => { s.close(); onPick(L.id); }, { class: 'tile' + (L.id === current ? ' on' : '') });
      return b;
    })));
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

/** The lesson-like object the coach card shows inside a practice painting. */
export function practiceLesson(link, settings, pid) {
  const t = templateById(link.tpl); if (!t) return null;
  const many = t.palette.length > 1;
  const word = { base: 'colour', shadow: 'shadow', light: 'light' }, solo = { base: 'Base colour', shadow: 'Shadow colour', light: 'Light colour' };
  const chips = role => t.palette.map(p => [`🎨 ${many ? `${p.part} ${word[role]}` : solo[role]}`, colour(p[role])]);
  const guideBtn = ['👻 Shading guide on/off', toggleLayer(LAYER.guide)];
  const lightBtn = ['☀️ Move the light', ed => pickLight((links(settings)[ed.doc.id] || {}).light || link.light, d => relight(ed, settings, t, d))];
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
      tip: 'One mid purple-grey works for any colour of ground with Multiply.',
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
          tileBtn('☀️', 'Same shape, new light', () => pickLight(cur, async d => { s.close(); await ed.save(); startPractice(t, d, { settings, open }); }, 'New light for a fresh page')),
          tileBtn('🖍️', 'Practice library', async () => { s.close(); await ed.save(); onPractice && onPractice(); }),
          tileBtn('🖌️', 'Keep painting here', () => { s.close(); collapse(); })));
    },
  };
}

/* ------------------------------------------------------------------ the library screen */

export function openPractice({ settings, open }) {
  let dir = settings.get('practiceLight', 'tl');
  if (!LIGHTS.some(l => l.id === dir)) dir = 'tl';
  const s = sheet({ title: '🖍️ Practice library', wide: true, className: 'practice-sheet' });
  const render = () => {
    const lightRow = h('div', { class: 'chip-row light-row', role: 'radiogroup', 'aria-label': 'Light from' },
      h('span', { class: 'light-lbl' }, '☀️ Light from'),
      ...LIGHTS.map(L => h('button', { class: 'chip' + (L.id === dir ? ' on' : ''), role: 'radio', 'aria-checked': String(L.id === dir), title: L.label, onclick: () => { dir = L.id; settings.set('practiceLight', dir); render(); } }, `${L.arrow} ${L.label}`)));
    const start = t => { s.close(); startPractice(t, dir, { settings, open }).catch(e => { console.error(e); toast('Could not make that page: ' + (e.message || e), { type: 'error' }); }); };
    s.body.replaceChildren(
      h('p', { class: 'school-intro' }, 'Ready-made line art to practise shading, shadows and colouring. Each page has the outline on a locked layer, a ☀️ showing where the light comes from, and a shading guide you can peek at. Pick the light, then a shape.'),
      lightRow,
      h('div', { class: 'btn-row left' }, h('button', { class: 'btn ghost', onclick: () => start(TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)]) }, '🎲 Surprise me')),
      ...CATS.map(c => h('section', { class: 'unit' },
        h('h3', {}, `${c.icon} ${c.title}`), h('p', { class: 'hint' }, c.blurb),
        h('div', { class: 'practice-grid' }, ...TEMPLATES.filter(t => t.cat === c.id).map(t => {
          const b = h('button', { class: 'practice-card', 'aria-label': `Practise: ${t.title}`, onclick: () => start(t) }, h('span', { class: 'pc-name' }, `${t.icon} ${t.title}`));
          try { b.prepend(thumbCanvas(t, dir)); } catch (e) { console.error(e); }
          return b;
        })))));
  };
  render();
  return s;
}
