// Perspective background scenes for the Practice library: a room, a street corner, a dungeon corridor and a
// forest path, each built in 3D (metres) and drawn through a pinhole camera, so every line is in true perspective.
// The page opens with the matching perspective guide switched on (strokes snap to it), a locked "Horizon & points"
// layer (eye level + vanishing points), a faint locked "Blockout" layer (the scene's big shapes) and empty
// Colours / Sketch / Ink layers. The coach teaches one- and two-point perspective while you draw over it.
// Pixel versions (128 × 96 or 256 × 192) open in Pixel Art with one-pixel blockout lines.
import { h, toast, sheet, tileBtn, downloadBlob } from '../../tileset-creator/js/ui.js';
import { newPainting, newLayer } from './model.js';
import { savePainting } from './storage.js';
import { canvasToBlob } from './export.js';
import { asepriteBytes, handOffToPixelArt } from './lab-io.js';
import { coachHelpers } from './practice.js';

const W = 1600, H = 1200, HZ = 500, CX = 800, TAU = Math.PI * 2;
const NEAR = 0.15;
export const SCENE_COLOURS = { horizon: '#e0607a', vp: '#ff8a3d', block: '#2a62c9', ray: '#7aa2e8', label: '#5b6b7e' };

/* ------------------------------------------------------------------ the camera */

/**
 * A camera at eye height E (metres) standing at (x, z), turned by yaw degrees (0 = looking straight down +z, so
 * the scene is one-point; turned = two-point). f = focal length in page pixels.
 */
export function camera({ E = 1.6, x = 0, z = 0, yaw = 0, f = 800 } = {}) {
  const a = yaw * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const view = ([X, Y, Z]) => { const dx = X - x, dz = Z - z; return [dx * c - dz * s, Y - E, dx * s + dz * c]; };
  const scr = ([xc, yc, zc]) => [CX + f * xc / zc, HZ - f * yc / zc];
  /** Where lines heading in world direction (dx, 0, dz) meet: on the horizon. null if it's parallel to the page. */
  const vpOf = (dx, dz) => { const xc = dx * c - dz * s, zc = dx * s + dz * c; return Math.abs(zc) < 1e-9 ? null : { x: CX + f * xc / zc, y: HZ }; };
  return { E, f, x, z, view, scr, vpOf, project: p => scr(view(p)), depth: p => view(p)[2] };
}

/** One 3D segment → a page segment, cut where it passes behind the camera (null if it's all behind). */
function projectSeg(cam, a, b) {
  let p = cam.view(a), q = cam.view(b);
  if (p[2] < NEAR && q[2] < NEAR) return null;
  if (p[2] < NEAR || q[2] < NEAR) {
    const t = (NEAR - p[2]) / (q[2] - p[2]), m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, NEAR];
    if (p[2] < NEAR) p = m; else q = m;
  }
  return [cam.scr(p), cam.scr(q)];
}

/** Cut a page segment to the box (Liang–Barsky). null if it misses. */
export function clipSeg([[x0, y0], [x1, y1]], bx0 = 0, by0 = 0, bx1 = W, by1 = H) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - bx0], [dx, bx1 - x0], [-dy, y0 - by0], [dy, by1 - y0]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[x0 + dx * t0, y0 + dy * t0], [x0 + dx * t1, y0 + dy * t1]];
}

/* ------------------------------------------------------------------ building blocks (3D) */

const inPoly = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };

function builder(cam) {
  const segs = [], occ = [];
  let obj = 0;
  const seg = (a, b, w = 1) => {
    const s = projectSeg(cam, a, b); if (!s) return;
    const c = clipSeg(s, -40, -40, W + 40, H + 40);
    if (c) segs.push({ a: c[0], b: c[1], w, d: Math.max(NEAR, (cam.depth(a) + cam.depth(b)) / 2), obj });
  };
  /** Start a new solid thing: its lines don't hide each other, but its occluders hide things behind it. */
  const thing = () => ++obj;
  /** A flat shape facing the camera (3D points, all about the same depth) that hides lines further away. */
  const occluder = pts3 => {
    const v = pts3.map(p => cam.view(p)); if (v.some(q => q[2] < NEAR)) return;
    const pts = v.map(q => cam.scr(q)), d = v.reduce((t, q) => t + q[2], 0) / v.length;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    occ.push({ pts, d, obj, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
  };
  /** Cut away the parts of lines that sit behind a nearer occluder (in small steps). */
  const finish = () => {
    if (!occ.length) return segs;
    const out = [];
    for (const sg of segs) {
      const os = occ.filter(o => o.obj !== sg.obj && o.d < sg.d - 0.05 && Math.max(sg.a[0], sg.b[0]) >= o.x0 && Math.min(sg.a[0], sg.b[0]) <= o.x1 && Math.max(sg.a[1], sg.b[1]) >= o.y0 && Math.min(sg.a[1], sg.b[1]) <= o.y1);
      if (!os.length) { out.push(sg); continue; }
      const L = Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]), n = Math.max(1, Math.ceil(L / 4));
      let start = null;
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = sg.a[0] + (sg.b[0] - sg.a[0]) * t, y = sg.a[1] + (sg.b[1] - sg.a[1]) * t;
        const hid = os.some(o => x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1 && inPoly(o.pts, x, y));
        if (!hid && !start) start = [x, y];
        if ((hid || i === n) && start) { const e = hid ? [sg.a[0] + (sg.b[0] - sg.a[0]) * (i - 0.5) / n, sg.a[1] + (sg.b[1] - sg.a[1]) * (i - 0.5) / n] : [x, y]; if (Math.hypot(e[0] - start[0], e[1] - start[1]) > 1) out.push({ ...sg, a: start, b: e }); start = null; }
      }
    }
    return out;
  };
  const poly = (pts, closed = false, w = 1) => { for (let i = 0; i < pts.length - 1; i++) seg(pts[i], pts[i + 1], w); if (closed) seg(pts[pts.length - 1], pts[0], w); };
  /**
   * An axis-aligned solid box: x0..x1, y0..y1, z0..z1. Only the faces turned towards the camera are drawn (an
   * edge shows if either face beside it does); hide: faces to leave out because something else covers them,
   * e.g. ['x-'] for a side that's against another building.
   */
  const box = (x0, x1, y0, y1, z0, z1, w = 1, hide = []) => {
    const vis = { 'x-': cam.x < x0, 'x+': cam.x > x1, 'y-': cam.E < y0, 'y+': cam.E > y1, 'z-': cam.z < z0, 'z+': cam.z > z1 };
    for (const k of hide) vis[k] = false;
    const X = [x0, x1], Y = [y0, y1], Z = [z0, z1], sx = ['x-', 'x+'], sy = ['y-', 'y+'], sz = ['z-', 'z+'];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      if (vis[sy[i]] || vis[sz[j]]) seg([x0, Y[i], Z[j]], [x1, Y[i], Z[j]], w);   // edges along x
      if (vis[sx[i]] || vis[sz[j]]) seg([X[i], y0, Z[j]], [X[i], y1, Z[j]], w);   // along y
      if (vis[sx[i]] || vis[sy[j]]) seg([X[i], Y[j], z0], [X[i], Y[j], z1], w);   // along z
    }
  };
  /** A rectangle on a wall: plane 'x' (fixed x), 'z' (fixed z) or 'y' (floor/ceiling). */
  const rect = (plane, k, u0, u1, v0, v1, w = 1) => {
    const P = (u, v) => plane === 'x' ? [k, v, u] : plane === 'z' ? [u, v, k] : [u, k, v];
    poly([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], true, w);
  };
  /** A circle (n points) in plane 'z' (facing the camera), 'x' (side wall) or 'y' (on the ground). */
  const ring = (plane, cx, cy, cz, r, n = 28, from = 0, to = TAU, w = 1) => {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = from + (to - from) * i / n, u = Math.cos(a) * r, v = Math.sin(a) * r;
      pts.push(plane === 'z' ? [cx + u, cy + v, cz] : plane === 'x' ? [cx, cy + v, cz + u] : [cx + u, cy, cz + v]);
    }
    poly(pts, false, w);
  };
  return { segs, seg, poly, box, rect, ring, thing, occluder, finish };
}

/* ------------------------------------------------------------------ the scenes */

function buildRoom() {
  const cam = camera({ E: 1.6, f: 700 }), b = builder(cam);
  const X = 3, Y = 2.8, ZB = 8;
  // Back wall and the four long edges of the room (they run off the page towards you).
  b.rect('z', ZB, -X, X, 0, Y, 1.6);
  for (const x of [-X, X]) for (const y of [0, Y]) b.seg([x, y, 0], [x, y, ZB], 1.6);
  // Floorboards running away from you, and a skirting line on each wall.
  for (let x = -X + 0.6; x < X - 0.01; x += 0.6) b.seg([x, 0, 0], [x, 0, ZB], 0.6);
  for (const x of [-X, X]) b.seg([x, 0.12, 0], [x, 0.12, ZB], 0.6);
  b.seg([-X, 0.12, ZB], [X, 0.12, ZB], 0.6);
  // Door on the left wall, window on the back wall (with its cross bars and sill).
  b.rect('x', -X, 4.2, 5.2, 0, 2.1, 1.2);
  b.rect('x', -X, 4.28, 5.12, 0, 2.02, 0.6);
  b.seg([-X, 1.0, 5.0], [-X, 1.0, 4.95], 1);
  b.rect('z', ZB, -1.1, 1.1, 1.0, 2.2, 1.2);
  b.seg([0, 1.0, ZB], [0, 2.2, ZB], 0.8); b.seg([-1.1, 1.6, ZB], [1.1, 1.6, ZB], 0.8);
  b.box(-1.25, 1.25, 0.92, 1.0, ZB - 0.2, ZB, 1);
  // A picture on the right wall and a tall bookcase against it.
  b.rect('x', X, 3.2, 4.4, 1.3, 2.1, 1);
  b.box(X - 0.4, X, 0, 2.0, 5.4, 6.9, 1.2);
  for (const y of [0.5, 1.0, 1.5]) b.poly([[X - 0.4, y, 5.4], [X - 0.4, y, 6.9]], false, 0.7);
  // A table with legs, and a rug under it.
  const tx0 = -0.9, tx1 = 0.9, tz0 = 4.4, tz1 = 5.4, ty = 0.75;
  b.box(tx0, tx1, ty - 0.06, ty, tz0, tz1, 1.2);
  for (const [x, z] of [[tx0 + 0.08, tz0 + 0.08], [tx1 - 0.08, tz0 + 0.08], [tx0 + 0.08, tz1 - 0.08], [tx1 - 0.08, tz1 - 0.08]]) b.seg([x, 0, z], [x, ty - 0.06, z], 1);
  b.rect('y', 0.002, -1.6, 1.6, 3.7, 6.1, 0.8);
  // A ceiling light hanging in the middle.
  b.seg([0, Y, 5], [0, 2.3, 5], 0.8); b.ring('y', 0, 2.3, 5, 0.25, 20, 0, TAU, 1); b.ring('y', 0, 2.05, 5, 0.12, 14, 0, TAU, 0.8);
  b.seg([-0.25, 2.3, 5], [-0.12, 2.05, 5], 0.8); b.seg([0.25, 2.3, 5], [0.12, 2.05, 5], 0.8);
  return { cam, segs: b.finish(), kind: 'one', vps: [cam.vpOf(0, 1)] };
}

function buildStreet() {
  // Standing on the pavement across the junction, looking at a street corner: its two walls run to two points.
  const cam = camera({ E: 1.6, x: 10.6, z: -10.6, yaw: -40, f: 640 }), b = builder(cam);
  const bh = 11;
  // The corner building (x -14..0 along one street, z 0..14 along the other), a cornice, and lower neighbours.
  b.box(-14, 0, 0, bh, 0, 14, 1.8);
  b.box(-14.2, 0.2, bh, bh + 0.45, -0.2, 14.2, 1.1, ['y-']);
  b.box(-28, -14, 0, 7, 0, 10, 1.3, ['x+']);
  b.box(-9, 0, 0, 6.5, 14, 30, 1.3, ['z-']);
  // Floor lines and windows on the two faces you can see.
  for (let fl = 0; fl < 3; fl++) {
    const y0 = 1.2 + fl * 3.3, y1 = y0 + 1.7;
    if (fl) for (let x = -12.6; x < -0.5; x += 2.6) b.rect('z', 0, x, x + 1.3, y0, y1, 0.8);
    for (let z = 1.3; z < 13.5; z += 2.6) if (fl || z < 4 || z > 7) b.rect('x', 0, z, z + 1.3, y0, y1, 0.8);
    if (fl) { b.seg([-14, y0 - 0.5, 0], [0, y0 - 0.5, 0], 0.5); b.seg([0, y0 - 0.5, 0], [0, y0 - 0.5, 14], 0.5); }
  }
  for (let x = -26; x < -15; x += 2.6) b.rect('z', 0, x, x + 1.3, 3.8, 5.4, 0.7);
  for (let z = 16; z < 29; z += 2.6) b.rect('x', 0, z, z + 1.3, 3.4, 5, 0.7);
  // Shop front with an awning on the ground floor, and a door round the corner.
  b.rect('z', 0, -12.5, -2, 0, 2.8, 1.1);
  b.seg([-7.2, 0, 0], [-7.2, 2.8, 0], 0.8);
  b.poly([[-12.7, 3.1, 0], [-12.7, 2.6, -1.4], [-1.8, 2.6, -1.4], [-1.8, 3.1, 0]], false, 1.1);
  b.rect('x', 0, 4.6, 6.2, 0, 2.3, 1.1);
  // Kerbs: an L round each corner of the junction. One street runs along x, the other along z.
  const L = (cx, cz, sx, sz, w) => b.poly([[cx + sx * 80, 0, cz], [cx, 0, cz], [cx, 0, cz + sz * 80]], false, w);
  L(3, -3, -1, 1, 1.3); L(3, -10, -1, -1, 1.1); L(10, -3, 1, 1, 1.1);
  for (const [x0, x1] of [[-80, 3], [10, 80]]) b.seg([x0, 0, -6.5], [x1, 0, -6.5], 0.5);   // centre lines
  for (const [z0, z1] of [[-80, -10], [-3, 80]]) b.seg([6.5, 0, z0], [6.5, 0, z1], 0.5);
  // Zebra crossings over both streets: the stripes run to the same points as the walls beside them.
  for (let x = -3.2; x <= 0.4; x += 0.9) b.rect('y', 0.001, x, x + 0.45, -9.6, -3.4, 0.45);
  for (let z = 0.4; z <= 4.4; z += 0.9) b.rect('y', 0.001, 3.4, 9.6, z, z + 0.45, 0.45);
  // A car parked along the kerb: a box for the body, a smaller box for the cabin, lined up with its street.
  b.thing();
  const [cx0, cx1, cz0, cz1] = [-7.4, -3.2, -9.8, -8.0];
  b.box(cx0, cx1, 0.25, 1.0, cz0, cz1, 1.2); b.box(cx0 + 0.9, cx1 - 1.1, 1.0, 1.55, cz0 + 0.12, cz1 - 0.12, 1.1);
  for (const x of [cx0 + 0.8, cx1 - 0.8]) b.ring('z', x, 0.36, cz0 - 0.01, 0.34, 18, 0, TAU, 1);
  b.occluder([[cx0, 0, cz0], [cx1, 0, cz0], [cx1, 1.0, cz0], [cx1 - 1.1, 1.55, cz0 + 0.12], [cx0 + 0.9, 1.55, cz0 + 0.12], [cx0, 1.0, cz0]]);
  b.occluder([[cx1, 0, cz0], [cx1, 0, cz1], [cx1, 1.0, cz1], [cx1, 1.0, cz0]]);
  b.thing();
  // A lamp post on the corner and a bin by the shop.
  b.seg([2, 0, -2], [2, 4.4, -2], 1.4); b.seg([2, 4.4, -2], [1.3, 4.4, -2], 1); b.box(1.1, 1.5, 4.1, 4.35, -2.2, -1.8, 0.9);
  b.box(-1.4, -0.8, 0, 0.9, -1.8, -1.2, 0.9);
  return { cam, segs: b.finish(), kind: 'two', vps: [cam.vpOf(1, 0), cam.vpOf(0, 1)] };
}

function buildCorridor() {
  const cam = camera({ E: 1.6, f: 760 }), b = builder(cam);
  const X = 1.6, WALL = 2.4, R = X, ZE = 22;
  // Walls, floor edges and the arched vault, with a rib (arch) every 3 metres.
  for (const x of [-X, X]) { b.seg([x, 0, 0], [x, 0, ZE], 1.6); b.seg([x, WALL, 0], [x, WALL, ZE], 1.4); }
  b.seg([0, WALL + R, 0], [0, WALL + R, ZE], 0.5);
  for (let z = 3; z <= ZE; z += 3) { b.ring('z', 0, WALL, z, R, 28, 0, Math.PI, z === ZE ? 1.6 : 1.2); b.seg([-X, 0, z], [-X, WALL, z], z === ZE ? 1.6 : 1); b.seg([X, 0, z], [X, WALL, z], z === ZE ? 1.6 : 1); }
  // Stone courses on the walls (they all head for the vanishing point) and flagstones on the floor.
  for (const y of [0.6, 1.2, 1.8]) for (const x of [-X, X]) b.seg([x, y, 0], [x, y, ZE], 0.5);
  for (const x of [-0.8, 0, 0.8]) b.seg([x, 0, 0], [x, 0, ZE], 0.5);
  for (let z = 1; z < ZE; z += 1) b.seg([-X, 0, z], [X, 0, z], 0.4);
  // The doorway at the far end, with its own small arch.
  b.poly([[-0.6, 0, ZE], [-0.6, 1.6, ZE]], false, 1.4); b.poly([[0.6, 0, ZE], [0.6, 1.6, ZE]], false, 1.4);
  b.ring('z', 0, 1.6, ZE, 0.6, 18, 0, Math.PI, 1.4);
  // Torches in iron brackets on alternate walls.
  for (const [x, z] of [[-X, 4.5], [X, 10.5], [-X, 16.5]]) {
    const s = Math.sign(x), y = 1.7;
    b.seg([x, y - 0.2, z], [x - s * 0.25, y, z], 1); b.seg([x - s * 0.25, y, z], [x - s * 0.25, y + 0.35, z], 1.2);
    b.ring('z', x - s * 0.25, y + 0.48, z, 0.12, 12, 0, TAU, 1);
  }
  return { cam, segs: b.finish(), kind: 'one', vps: [cam.vpOf(0, 1)] };
}

function buildForest() {
  const cam = camera({ E: 1.6, f: 760 }), b = builder(cam);
  const mid = z => 1.6 * Math.sin(z / 9) - 0.3;     // the path wiggles left and right as it goes
  const halfW = z => 1.1 + 0.15 * Math.sin(z / 5);
  for (const side of [-1, 1]) { const pts = []; for (let z = 0.5; z <= 120; z *= 1.06) pts.push([mid(z) + side * halfW(z), 0, z]); b.poly(pts, false, 1.4); }
  // Stepping stones on the path, close ones bigger.
  for (const z of [3, 5.5, 8.5]) b.ring('y', mid(z), 0, z, 0.32, 16, 0, TAU, 0.8);
  // Trees: a trunk (cylinder) and a round crown, the same real size everywhere, so far ones come out small.
  const TREES = [[-4, 4, 0.3, 4], [3.6, 6, 0.28, 3.6], [-3.2, 10, 0.25, 3.8], [4.4, 13, 0.3, 4.2], [-5, 17, 0.32, 4.4],
    [3.2, 21, 0.26, 3.6], [-3.8, 27, 0.28, 4], [5, 32, 0.3, 4.2], [-4.6, 40, 0.3, 4], [3.8, 48, 0.28, 3.8], [-6, 58, 0.32, 4.4], [5.5, 70, 0.3, 4]];
  // Nearest first doesn't matter: each tree hides what's behind it (its crown and trunk are occluders).
  TREES.forEach(([x0, z, r, ht], i) => {
    const x = mid(z) + x0, w = z < 10 ? 1.4 : 1, R = ht * 0.45, cy = ht + R * 0.55;
    b.thing();
    const crown = []; for (let k = 0; k < 36; k++) { const a = k / 36 * TAU, rr = R * (1 + 0.09 * Math.sin(a * 7 + i) + 0.05 * Math.sin(a * 3 + i * 2)); crown.push([x + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.9, z]); }
    b.poly(crown, true, w); b.occluder(crown);
    const top = cy - R * 0.75;
    b.seg([x - r, 0, z], [x - r * 0.75, top, z], w); b.seg([x + r, 0, z], [x + r * 0.75, top, z], w);
    b.occluder([[x - r, 0, z], [x + r, 0, z], [x + r * 0.75, top, z], [x - r * 0.75, top, z]]);
    b.ring('y', x, 0, z, r, 16, Math.PI, TAU, w);                                         // the near half of the base
  });
  b.thing();
  // Rolling hills on the horizon line and a tree line in the distance.
  const hill = []; for (let x = -400; x <= 400; x += 10) hill.push([x, 9 + 6 * Math.sin(x / 47) + 3 * Math.sin(x / 13), 300]); b.poly(hill, false, 0.9);
  const line = []; for (let x = -140; x <= 140; x += 1.5) line.push([x, 4 + 1.6 * Math.abs(Math.sin(x * 0.35)) + 0.5 * Math.sin(x * 1.3), 110]); b.poly(line, false, 0.7);
  // A fallen log beside the path.
  b.poly([[mid(7) - 2.4, 0.3, 6.6], [mid(7) - 1.4, 0.3, 7.6]], false, 1.1);
  b.ring('z', mid(7) - 2.4, 0.3, 6.6, 0.3, 14, 0, TAU, 1.1);
  b.poly([[mid(7) - 2.4, 0, 6.6], [mid(7) - 1.4, 0, 7.6]], false, 1.1);
  return { cam, segs: b.finish(), kind: 'one', vps: [cam.vpOf(0, 1)] };
}

export const SCENE_CAT = { id: 'scenes', title: 'Perspective scenes', icon: '🏛️', blurb: 'Backgrounds with the vanishing points set up: a room, a street corner, a dungeon corridor and a forest path. Your strokes snap to the perspective while you draw over the blockout.' };

export const SCENES = [
  { id: 'scene-room', kind: 'scene', cat: 'scenes', title: 'Room', icon: '🛋️', build: buildRoom, point: 'one',
    blurb: 'One-point: you face the back wall square-on, and everything going away from you heads for one point.',
    tip: 'The back wall is a plain rectangle because it faces you square-on. Only the edges going AWAY from you (floor, ceiling, walls, the sides of the table and bookcase) slant towards the point.',
    details: 'Add a bed or sofa (a box: front face square, sides to the point), a lamp on the table, a cat on the rug, curtains at the window.',
    palette: [['Wall', '#e8dcc6'], ['Wall shadow', '#b8a98e'], ['Floor wood', '#a8743f'], ['Floor dark', '#6b4426'], ['Rug', '#b8474d'], ['Window sky', '#a9d4f0'], ['Table', '#7a4e2a'], ['Books', '#3d6a8c']] },
  { id: 'scene-street', kind: 'scene', cat: 'scenes', title: 'Street corner', icon: '🏙️', build: buildStreet, point: 'two', labelRight: true,
    blurb: 'Two-point: you look at a corner, so each wall heads off to its own vanishing point, left and right.',
    tip: 'Upright lines stay straight up and down. Everything else on a wall goes to that wall\'s point: windows, floors, the kerb and the road markings along that street.',
    details: 'Add signs over the shop, a door number, chimneys on the roof, a car parked along a kerb (a box lined up with that street), people at different distances.',
    palette: [['Brick', '#b5563c'], ['Brick shadow', '#7a3428'], ['Stone trim', '#d6cdb8'], ['Glass', '#7fb2d6'], ['Awning', '#2f7a5a'], ['Road', '#5a5d66'], ['Pavement', '#a7a39a'], ['Sky', '#cfe6f6']] },
  { id: 'scene-corridor', kind: 'scene', cat: 'scenes', title: 'Dungeon corridor', icon: '🏰', build: buildCorridor, point: 'one',
    blurb: 'One-point: a stone corridor with arches, flagstones and torches, the classic RPG view.',
    tip: 'The arches are all the same real size, but each one further away comes out smaller and closer to the point. The gap between them shrinks too.',
    details: 'Draw single stones in the courses (stagger them like bricks), chains or cobwebs in the arches, a skeleton by the wall, light glowing from the far door.',
    palette: [['Stone', '#7d7f8c'], ['Stone dark', '#45464f'], ['Stone light', '#b4b8c2'], ['Mortar', '#2b2b33'], ['Torch flame', '#ffb23f'], ['Glow', '#ffe08a'], ['Moss', '#5f7a3a'], ['Far dark', '#1f1d24']] },
  { id: 'scene-forest', kind: 'scene', cat: 'scenes', title: 'Forest path', icon: '🌲', build: buildForest, point: 'one',
    blurb: 'One-point on uneven ground: a winding path into the trees. Teaches how things shrink and fade with distance.',
    tip: 'Every tree is the same real size. The further away its base sits (the closer to the horizon), the smaller it gets. A curving path still narrows towards the horizon.',
    details: 'Add bushes, grass tufts and flowers by the path (big and detailed near you, small dabs far away), roots across the path, birds in the sky.',
    palette: [['Leaves near', '#3f7a35'], ['Leaves far', '#7fa38a'], ['Bark', '#6b4a30'], ['Path', '#c4a274'], ['Grass', '#6fae4a'], ['Hills', '#a9c2c4'], ['Sky', '#d8ecf4'], ['Sun', '#ffe7a3']] },
];
export const sceneById = id => SCENES.find(s => s.id === id) || null;

const built = new Map();
/** { cam, segs: [{ a, b, w }], kind, vps } for a scene (cached). */
export function sceneOf(t) { if (!built.has(t.id)) built.set(t.id, t.build()); return built.get(t.id); }
/** The perspective setting the editor uses (strokes snap to it). */
export function scenePersp(t) { const s = sceneOf(t); return { kind: s.kind, vps: s.vps.map(v => ({ x: v.x, y: v.y })), density: 12, snap: true }; }

/* ------------------------------------------------------------------ drawing (smooth) */

export function drawBlockout(g, t, { k = 1 } = {}) {
  const s = sceneOf(t);
  g.save(); g.strokeStyle = SCENE_COLOURS.block; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const { a, b, w } of s.segs) { g.lineWidth = Math.max(0.6, 2.6 * w / k); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
  g.restore();
}

/** Eye level, the vanishing points (marked on the page, or at the edge with an arrow if they're off it) and labels. */
export function drawHorizon(g, t, { labels = true, k = 1 } = {}) {
  const s = sceneOf(t);
  g.save();
  g.strokeStyle = SCENE_COLOURS.horizon; g.lineWidth = 3 / k; g.setLineDash([18 / k, 10 / k]);
  g.beginPath(); g.moveTo(0, HZ); g.lineTo(W, HZ); g.stroke(); g.setLineDash([]);
  s.vps.forEach((v, i) => {
    const on = v.x >= 0 && v.x <= W, x = Math.max(28, Math.min(W - 28, v.x));
    g.fillStyle = SCENE_COLOURS.vp; g.strokeStyle = '#fff'; g.lineWidth = 3 / k;
    if (on) { g.beginPath(); g.arc(x, HZ, 14 / k, 0, TAU); g.fill(); g.stroke(); }
    else { const d = v.x < 0 ? -1 : 1; g.beginPath(); g.moveTo(x + d * 22 / k, HZ); g.lineTo(x - d * 8 / k, HZ - 16 / k); g.lineTo(x - d * 8 / k, HZ + 16 / k); g.closePath(); g.fill(); g.stroke(); }
    if (labels) {
      g.font = `bold ${26 / k}px system-ui, sans-serif`; g.textBaseline = 'bottom'; g.textAlign = on ? 'center' : v.x < 0 ? 'left' : 'right';
      const txt = s.vps.length > 1 ? `VP ${i + 1}${on ? '' : ' (off the page)'}` : 'Vanishing point';
      g.lineWidth = 6 / k; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(txt, on ? x : x + (v.x < 0 ? -8 : 8) / k, HZ - 22 / k); g.fillText(txt, on ? x : x + (v.x < 0 ? -8 : 8) / k, HZ - 22 / k);
    }
  });
  if (labels) {
    const right = t.labelRight, lx = right ? W - 20 : 20;
    g.font = `bold ${24 / k}px system-ui, sans-serif`; g.textAlign = right ? 'right' : 'left'; g.textBaseline = 'top'; g.fillStyle = SCENE_COLOURS.horizon;
    g.lineWidth = 6 / k; g.strokeStyle = 'rgba(255,255,255,.9)';
    g.strokeText('Horizon = your eye level', lx, HZ + 10); g.fillText('Horizon = your eye level', lx, HZ + 10);
    g.fillStyle = SCENE_COLOURS.label; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.font = `600 ${24 / k}px system-ui, sans-serif`;
    g.fillText(`${t.title} · ${t.point === 'two' ? 'two' : 'one'}-point`, W - 20, H - 16);
  }
  g.restore();
}

export function sceneThumb(t, w = 240) {
  const c = document.createElement('canvas'), k = w / W; c.width = w; c.height = Math.round(H * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(k, k);
  drawHorizon(g, t, { labels: false, k: k * 3 }); drawBlockout(g, t, { k: k * 3 });
  return c;
}

/* ------------------------------------------------------------------ the painting and its coach */

const LAYER = { horizon: 'Horizon & points', block: 'Blockout', colours: 'Colours', sketch: 'Sketch', ink: 'Ink' };

export async function buildScenePainting(t) {
  const draw = async fn => { const c = document.createElement('canvas'); c.width = W; c.height = H; fn(c.getContext('2d')); return canvasToBlob(c); };
  const p = newPainting({ name: `Scene · ${t.title}`, w: W, h: H, paper: '#ffffff' });
  const colours = newLayer(LAYER.colours);
  const block = newLayer(LAYER.block, { locked: true, opacity: 0.5, data: await draw(g => drawBlockout(g, t)) });
  const hz = newLayer(LAYER.horizon, { locked: true, opacity: 0.85, data: await draw(g => drawHorizon(g, t)) });
  const sketch = newLayer(LAYER.sketch), ink = newLayer(LAYER.ink);
  p.layers = [colours, block, hz, sketch, ink]; p.active = sketch.id;
  p.persp = scenePersp(t);
  return p;
}

const links = settings => settings.get('lessons', {});
function setLink(settings, pid, patch) { const all = links(settings); all[pid] = { ...(all[pid] || {}), ...patch }; settings.set('lessons', all); }

export async function startScene(t, { settings, open }) {
  const p = await buildScenePainting(t);
  await savePainting(p, null);
  setLink(settings, p.id, { id: 'practice', tpl: t.id, light: 'tl', step: 0, small: false });
  return open(p.id);
}

/** Put the scene's vanishing points back (after "Move points" or turning the guide off) with snapping on. */
function resetPersp(t) {
  return ed => { ed.setPersp(scenePersp(t)); toast('Perspective guide back on the scene\'s points, snapping on', { ms: 2200 }); };
}

export function sceneLesson(t, settings) {
  const Hc = coachHelpers, two = t.point === 'two';
  const pencil = ed => { ed.setBrush('pencil', { size: 5, opacity: 0.9 }); ed.setColor('#2b2b33'); };
  const steps = [
    { t: 'Eye level', say: `The pink dashed line is the horizon: it's always at YOUR eye level, wherever you stand. Anything above it you see from below (ceilings, rooftops, the tops of arches); anything below it you see from above (floors, table tops, the path).`,
      tip: 'Crouch down and the horizon drops; stand on a chair and it rises. Low horizons make things feel big and heroic, high ones make you feel like you\'re looking down on a map.' },
    two
      ? { t: 'Two vanishing points', say: 'You\'re looking at a corner, so there are two sets of lines going away: one wall\'s lines meet at the left point, the other wall\'s at the right point (both are off the page here, which is normal: the arrows show where). Upright lines stay straight up and down.',
          tip: t.tip, do: [['🔶 Horizon & points on/off', Hc.toggleLayer(LAYER.horizon)]] }
      : { t: 'One vanishing point', say: 'Everything going straight AWAY from you meets at the one orange point. Lines across (left to right) stay level, and upright lines stay straight up and down. That\'s all one-point perspective is: three kinds of line.',
          tip: t.tip, do: [['🔶 Horizon & points on/off', Hc.toggleLayer(LAYER.horizon)]] },
    { t: 'Trace the blockout', say: `On the Sketch layer, draw over the blue blockout. The perspective guide is on, so a stroke snaps to the right kind of line: start it, head roughly the way you want, and it locks on${two ? ' (to either point, or straight up)' : ' (to the point, level or upright)'}. Lift and start again for each line.`,
      tip: 'Snapping makes a stroke dead straight. Turn it off in the bar above the sliders (📏) for wobbly hand-drawn edges like stones and bark.',
      do: [['📄 Sketch layer', Hc.useLayer(LAYER.sketch)], ['✏️ Pencil', pencil], ['📏 Guide back on', resetPersp(t)]] },
    { t: 'Add your own things', say: `Now make it yours. ${t.details} Draw everything as a simple box first, lined up with the walls, then carve the shape out of the box.`,
      tip: 'Size check: anything standing on the ground at YOUR height (another person) has their eyes on the horizon, however far away they are. Shorter things sit under it, taller things poke above it.' },
    { t: 'Further = smaller and paler', say: 'Things the same real size get smaller the closer they get to the horizon, and the gaps between them shrink too. Colour does the same: far things are paler, bluer and have less contrast. That\'s atmospheric perspective, and it\'s what makes a background feel deep.',
      do: [['📄 Colours layer', Hc.useLayer(LAYER.colours)], ['🖍️ Marker', Hc.brush('marker', 40)], ...t.palette.map(([n, c]) => [`🎨 ${n}`, Hc.colour(c)])] },
    { t: 'Ink, colour, hide the guides', say: 'Ink your best lines on the Ink layer, colour on the Colours layer under the blockout, then hide the blockout and the horizon to see your scene on its own. Export it as a game background, or Send to Pixel Art to pixel it.',
      do: [['📄 Ink layer', Hc.useLayer(LAYER.ink)], ['🖊️ Fineliner', Hc.brush('fineliner', 4)], ['🟦 Blockout on/off', Hc.toggleLayer(LAYER.block)], ['🔶 Horizon & points on/off', Hc.toggleLayer(LAYER.horizon)]], done: true },
  ];
  return { id: 'practice', practice: true, title: t.title, label: `🏛️ Scene · ${t.title}`, steps,
    finish({ ed, open, collapse, onPractice }) {
      const s = sheet({ title: 'Scene drawn! 🏛️' });
      s.body.append(h('p', { class: 'coach-cheer' }, `Your ${t.title.toLowerCase()} is saved in your paintings.`),
        h('p', { class: 'hint' }, two ? 'Next: try a one-point scene, then go back to this one and move the points (✥ Move points) to make up your own corner.' : 'Next: try the street corner for two-point, or the same scene again with your own furniture and props.'),
        h('div', { class: 'grid two' },
          tileBtn('🔁', 'Fresh page, same scene', async () => { s.close(); await ed.save(); startScene(t, { settings, open }); }),
          tileBtn('🖍️', 'Practice library', async () => { s.close(); await ed.save(); onPractice && onPractice(); }),
          tileBtn('🖌️', 'Keep going here', () => { s.close(); collapse(); })));
    } };
}

/* ------------------------------------------------------------------ pixel version */

const hexRgb = hx => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));
/** Pixel sizes for a style's n: scenes are backgrounds, so they're twice as wide (4:3). */
export const scenePxSize = n => ({ w: n * 2, h: n * 1.5 });

/** One-pixel lines (Bresenham) of the blockout and the horizon at w × h. */
export function pixelScene(t, n) {
  const { w, h } = scenePxSize(n), k = w / W, s = sceneOf(t);
  const blank = () => new Uint8ClampedArray(w * h * 4);
  const plot = (buf, rgb, x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return; buf.set([...rgb, 255], (y * w + x) * 4); };
  const line = (buf, rgb, a, b) => {
    const c = clipSeg([[a[0] * k, a[1] * k], [b[0] * k, b[1] * k]], 0, 0, w - 0.001, h - 0.001); if (!c) return;
    let x0 = Math.floor(c[0][0]), y0 = Math.floor(c[0][1]); const x1 = Math.floor(c[1][0]), y1 = Math.floor(c[1][1]);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy;
    for (;;) { plot(buf, rgb, x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
  };
  const blue = hexRgb(SCENE_COLOURS.block), pink = hexRgb(SCENE_COLOURS.horizon), orange = hexRgb(SCENE_COLOURS.vp);
  // Thin detail lines only from 256 wide, or the small version turns to mush.
  const block = blank(); for (const sg of s.segs) if (sg.w >= (w >= 256 ? 0.5 : 0.9)) line(block, blue, sg.a, sg.b);
  const hz = blank(), hy = Math.floor(HZ * k);
  for (let x = 0; x < w; x++) if (x % 4 < 3) plot(hz, pink, x, hy);
  for (const v of s.vps) { const x = Math.max(1, Math.min(w - 2, Math.floor(v.x * k))); for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) plot(hz, orange, x + dx, hy + dy); }
  return { w, h, palette: [...t.palette.map(([, c]) => hexRgb(c)), hexRgb('#24252d'), blue, pink, orange, [255, 255, 255]],
    layers: [{ name: 'Background', visible: true, opacity: 255, rgba: blank() }, { name: 'Blockout', visible: true, opacity: 120, rgba: block }, { name: 'Horizon & points', visible: true, opacity: 160, rgba: hz }, { name: 'Details', visible: true, opacity: 255, rgba: blank() }] };
}

export function pixelScenePreview(t, n, w = 240) {
  const art = pixelScene(t, n), c = document.createElement('canvas'), k = w / art.w;
  c.width = w; c.height = Math.round(art.h * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false;
  const tmp = document.createElement('canvas'); tmp.width = art.w; tmp.height = art.h; const tg = tmp.getContext('2d');
  for (const l of art.layers) { if (!l.visible) continue; tg.putImageData(new ImageData(l.rgba, art.w, art.h), 0, 0); g.globalAlpha = l.opacity / 255; g.drawImage(tmp, 0, 0, c.width, c.height); }
  return c;
}

export function openScenePixel(t, n, { go = url => { location.href = url; } } = {}) {
  const { w, h: hh } = scenePxSize(n);
  const s = sheet({ title: `👾 ${t.title} · ${w} × ${hh}` });
  const name = `Scene ${t.title} ${w}x${hh}`;
  const bytes = () => { const a = pixelScene(t, n); return asepriteBytes({ w: a.w, h: a.h, palette: a.palette, layers: a.layers }); };
  const send = h('button', { class: 'btn wide', onclick: async () => {
    send.disabled = true;
    try { handOffToPixelArt(name, await bytes()); s.close(); toast('Opening Pixel Art…', { ms: 1500 }); go('../pixel-art/'); }
    catch (e) { toast(e.message || String(e), { type: 'error', ms: 6000 }); send.disabled = false; }
  } }, '🎨 Open in Pixel Art');
  const file = h('button', { class: 'btn ghost', onclick: async () => { downloadBlob(new Blob([await bytes()], { type: 'application/octet-stream' }), `${name.replace(/\s+/g, '-')}.aseprite`); toast('Saved: Pixel Art, your pixel editor and Aseprite can open it', { type: 'ok', ms: 4000 }); } }, '💾 Save .aseprite');
  s.body.append(h('div', { class: 'px-wrap' }, pixelScenePreview(t, n, 320)),
    h('p', { class: 'hint' }, `A ${w} × ${hh} background (scenes are twice as wide as the sprite size you picked). In Pixel Art the blockout is on its own faint layer with one-pixel lines, the horizon and vanishing points on another, with empty "Background" (under them) and "Details" (on top) layers to paint on. The scene's colours are in the palette. Pixel Art has no perspective snapping, so use its line tool along the blockout. Hide the guide layers before exporting.`),
    send, file);
  return s;
}
