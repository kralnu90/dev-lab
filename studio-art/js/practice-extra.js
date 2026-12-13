// More Practice library presets: pose mannequins (normal and chibi proportions) and material studies.
// They use the same template shape as practice.js (build() → { lines, forms, cast }) plus:
//   kind: 'pose'      – a wooden-mannequin figure to draw a character over (no shading guide; Mannequin layer)
//   example(g, L)     – material studies: a finished, painted example to peek at, lit from L (any direction)
//   steps             – material studies: the coach's material-specific steps
// Everything here is drawn in code (original art, no assets).

const TAU = Math.PI * 2, INK = '#24252d', BLUE = '#2a62c9', FAR = '#8fb0e8', ORANGE = '#f0a020', GREY = '#9aa3b5';
const P = fn => { const p = new Path2D(); fn(p); return p; };
const ell = (cx, cy, rx, ry, rot = 0) => P(p => p.ellipse(cx, cy, rx, ry, rot, 0, TAU));
const circ = (cx, cy, r) => ell(cx, cy, r, r);
const poly = pts => P(p => { pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); });
const ellPts = (cx, cy, rx, ry, n = 36) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i * TAU / n) * rx, cy + Math.sin(i * TAU / n) * ry]);
const pal = (part, base, shadow, light) => ({ part, base, shadow, light });
/** A tube between two points with round ends. */
function seg([x1, y1], [x2, y2], r) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  return P(p => { p.arc(x1, y1, r, a + Math.PI / 2, a - Math.PI / 2); p.arc(x2, y2, r, a - Math.PI / 2, a + Math.PI / 2); p.closePath(); });
}

/* ================================================================== pose mannequins */

// Lengths in heads. scale: pixels per head on the 1600 × 1200 page.
const PROPS = {
  normal: { head: 1, hw: 0.4, neck: 0.32, torso: 2.45, ua: 1.4, fa: 1.25, hand: 0.5, th: 1.85, sh: 1.8, foot: 0.62, sw: 0.95, hip: 0.48,
    w: { neck: 0.2, ua: 0.3, fa: 0.24, th: 0.42, sh: 0.32 }, chest: [0.95, 0.8, 0.5], pelvis: [0.62, 0.42, 0.5], scale: 112, lift: 0.9 },
  chibi: { head: 1.3, hw: 0.62, neck: 0.1, torso: 1.0, ua: 0.55, fa: 0.5, hand: 0.3, th: 0.62, sh: 0.55, foot: 0.42, sw: 0.56, hip: 0.32,
    w: { neck: 0.16, ua: 0.24, fa: 0.22, th: 0.3, sh: 0.27 }, chest: [0.6, 0.48, 0.42], pelvis: [0.46, 0.32, 0.4], scale: 240, lift: 0.45 },
};

// Angles in degrees: 0 = hanging straight down, 180 = straight up, positive = towards the right of the page.
// Side views face right; 'n' is the near limb (drawn on top), 'f' the far one.
const POSES = [
  { id: 'stand-front', title: 'Standing (front)', icon: '🧍', view: 'front', torso: 180, head: 180,
    arm: { l: [-8, -4], r: [8, 4] }, leg: { l: [-3, -2], r: [3, 2] }, tip: 'The classic turnaround view. Arms reach to mid-thigh; the elbows line up with the waist.' },
  { id: 'stand-side', title: 'Standing (side)', icon: '🧍', view: 'side', torso: 180, head: 180,
    arm: { n: [2, 10], f: [-4, 4] }, leg: { n: [2, 0], f: [-2, -2] }, tip: 'Side views are great for game sprites. Notice the gentle S-curve of a relaxed back.' },
  { id: 'stand-back', title: 'Standing (back)', icon: '🧍', view: 'back', torso: 180, head: 180,
    arm: { l: [-8, -4], r: [8, 4] }, leg: { l: [-3, -2], r: [3, 2] }, tip: 'The back of a turnaround: same shapes as the front, no face. Hair and clothes do the work.' },
  { id: 'walk', title: 'Walking', icon: '🚶', view: 'side', torso: 177, head: 178,
    arm: { n: [-22, -8], f: [24, 48] }, leg: { n: [26, 6], f: [-22, -42] }, tip: 'Opposite arm and leg swing together: when the near leg goes forward, the near arm goes back.' },
  { id: 'run', title: 'Running', icon: '🏃', view: 'side', torso: 163, head: 170,
    arm: { n: [48, 140], f: [-50, 12] }, leg: { n: [70, -8], f: [-38, -95] }, tip: 'Lean into the run. Arms pump with elbows bent at about a right angle; the back foot kicks up high.' },
  { id: 'sit', title: 'Sitting', icon: '🪑', view: 'side', torso: 174, head: 176, seat: true,
    arm: { n: [14, 72], f: [8, 66] }, leg: { n: [92, 6], f: [86, 0] }, tip: 'The thigh is long, even seen from the side: don\'t shorten it. The seat is a box to sit on.' },
  { id: 'jump', title: 'Jumping', icon: '🙌', view: 'front', torso: 180, head: 180, lift: true,
    arm: { l: [-150, -168], r: [150, 168] }, leg: { l: [-28, 22], r: [28, -22] }, tip: 'Up in the air: the shadow on the ground shows how high. Tucked knees and big arms sell the jump.' },
  { id: 'sword', title: 'Sword swing', icon: '⚔️', view: 'side', torso: 170, head: 172, sword: 205,
    arm: { n: [150, 172], f: [140, 165] }, leg: { n: [38, 2], f: [-32, -18] }, tip: 'The wind-up before a big swing: sword back over the head, wide stance, weight on the back leg.' },
  { id: 'wave', title: 'Waving', icon: '👋', view: 'front', torso: 180, head: 182,
    arm: { l: [-8, -4], r: [125, 168] }, leg: { l: [-4, -2], r: [6, 3] }, tip: 'A friendly pose for a character card. The raised arm pulls the shoulder up a little.' },
  { id: 'stand-tq', title: 'Standing (¾)', icon: '🧍', view: 'tq', torso: 180, head: 181,
    arm: { l: [-6, -2], r: [6, 4] }, leg: { l: [-4, -2], r: [6, 4] }, tip: 'Three-quarter view: the angle most character art uses. The near shoulder and hip look wider, the far ones squash in, and the face line sits off-centre towards where the figure is looking.' },
  { id: 'walk-tq', title: 'Walking (¾)', icon: '🚶', view: 'tq', torso: 177, head: 179,
    arm: { l: [20, 30], r: [-18, -8] }, leg: { l: [-18, -30], r: [22, 6] }, tip: 'A walk at three-quarters: the far leg steps forward towards the right, the near arm swings forward with it.' },
  { id: 'kneel', title: 'Kneeling', icon: '🧎', view: 'side', torso: 178, head: 176,
    arm: { n: [20, 70], f: [6, 12] }, leg: { n: [90, 2], f: [6, -88] }, tip: 'One knee down, one foot flat. The front thigh is level with the ground; the back shin lies flat along it.' },
  { id: 'crouch', title: 'Crouching', icon: '🫣', view: 'side', torso: 150, head: 165,
    arm: { n: [55, 85], f: [45, 75] }, leg: { n: [110, -12], f: [100, -22] }, tip: 'Deep bend at the knees and hips, back leaning forward to balance over the feet. Ready to spring or sneak.' },
  { id: 'cast', title: 'Casting a spell', icon: '🪄', view: 'tq', torso: 178, head: 182, orb: true,
    arm: { l: [72, 92], r: [128, 160] }, leg: { l: [-12, -4], r: [16, 8] }, tip: 'One hand thrust forward with the magic (the dashed circle), the other raised. A wide stance makes it look powerful.' },
  { id: 'archer', title: 'Drawing a bow', icon: '🏹', view: 'side', torso: 179, head: 182, bow: true,
    arm: { n: [90, 90], f: [-88, 92] }, leg: { n: [14, 0], f: [-14, -6] }, tip: 'Bow arm straight out, draw hand pulled back to the cheek with the elbow high behind. Feet apart, side-on to the target.' },
  { id: 'lie', title: 'Lying down', icon: '🛌', view: 'side', torso: 90, head: 88,
    arm: { n: [-84, -88], f: [-80, -86] }, leg: { n: [-88, -90], f: [-92, -94] }, tip: 'Flat on the ground: everything lines up along the floor. Useful for a knocked-out or sleeping sprite.' },
];

const dir = deg => [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];

/** The figure's joints in heads (hip at 0,0, y down). */
function joints(pose, S) {
  const td = dir(pose.torso), right = [-td[1], td[0]];
  const hip = [0, 0], neck = add(hip, td, S.torso), head = add(neck, dir(pose.head), S.neck + S.head / 2);
  const side = pose.view === 'side', tq = pose.view === 'tq', base = add(hip, td, S.torso * 0.92);
  const limbs = {};
  // 3/4 view (turned towards the right of the page): the near side (page left) is wider, the far side squashed.
  const keys = side ? ['f', 'n'] : tq ? ['r', 'l'] : ['l', 'r'];
  for (const k of keys) {
    const sgn = k === 'l' ? -1 : k === 'r' ? 1 : 0, w = side ? 0 : tq ? (k === 'l' ? 0.8 : 0.42) : 1;
    const sh = add(base, right, sgn * S.sw * w), hp = add(hip, right, sgn * S.hip * w);
    const [ua, fa] = pose.arm[k], [th, shin] = pose.leg[k];
    const el = add(sh, dir(ua), S.ua), wr = add(el, dir(fa), S.fa), hand = add(wr, dir(fa), S.hand * 0.45);
    const kn = add(hp, dir(th), S.th), an = add(kn, dir(shin), S.sh);
    const foot = side ? add(an, [S.foot * 0.38, S.foot * 0.12]) : tq ? add(an, [S.foot * 0.24, S.foot * 0.14]) : add(an, [sgn * S.foot * 0.1, S.foot * 0.14]);
    limbs[k] = { sh, el, wr, hand, hp, kn, an, foot };
  }
  return { td, right, hip, neck, head, base, limbs, keys, far: side ? 'f' : tq ? 'r' : null };
}

/**
 * Draw a mannequin for a pose with a given placement: k = pixels per head, (ox, oy) = where the hip goes,
 * face = 1 (facing right) or -1 (mirrored, facing left). Returns { lines, forms, feet, J }.
 * opts.guides: also draw the line of action (pose pages) — sprite frames leave it out.
 */
export function mannequin(pose, S, k, ox, oy, face = 1, { guides = true, ground = null, chibi = false } = {}) {
  const J = joints(pose, S);
  const m = ([x, y]) => [ox + face * x * k, oy + y * k], r = v => v * k;
  const parts = [];
  let far = false;   // far-side limbs are drawn lighter and thinner so they don't tangle with the near ones
  const tube = (a, b, w, name) => parts.push({ p: seg(m(a), m(b), r(w)), c: m([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), r: r(w), name, axis: 'x', far });
  const blob = (c, rx, ry, rot, name) => parts.push({ p: ell(...m(c), r(rx), r(ry), face * rot), c: m(c), r: r(Math.max(rx, ry)), name, far });
  const side = pose.view === 'side', tq = pose.view === 'tq';
  const wide = i => (side ? S.chest[2] : tq ? (S.chest[0] + S.chest[2]) / 2 : S.chest[i]);
  const limb = key => {
    const L = J.limbs[key]; far = key === J.far;
    tube(L.hp, L.kn, S.w.th, 'thigh'); tube(L.kn, L.an, S.w.sh, 'shin');
    blob(L.foot, side ? S.foot * 0.5 : S.foot * 0.28, S.foot * 0.2, 0, 'foot');
  };
  const arm = key => { const L = J.limbs[key]; far = key === J.far; tube(L.sh, L.el, S.w.ua, 'upper arm'); tube(L.el, L.wr, S.w.fa, 'forearm'); blob(L.hand, S.hand * 0.32, S.hand * 0.42, Math.atan2(L.hand[1] - L.wr[1], L.hand[0] - L.wr[0]) - Math.PI / 2, 'hand'); };
  const ang = Math.atan2(J.td[1], J.td[0]) + Math.PI / 2;
  const body = () => {
    far = false;
    blob(add(J.hip, J.td, 0.22), side ? S.pelvis[2] : tq ? (S.pelvis[0] + S.pelvis[2]) / 2 : S.pelvis[0], S.pelvis[1], ang, 'pelvis');
    tube(add(J.hip, J.td, 0.3), add(J.hip, J.td, S.torso * 0.62), side ? S.chest[2] * 0.55 : wide(0) * 0.45, 'waist');
    blob(add(J.hip, J.td, S.torso * 0.66), wide(0), S.chest[1], ang, 'chest');
    tube(J.neck, add(J.neck, dir(pose.head), S.neck + 0.12), S.w.neck, 'neck');
    blob(J.head, side ? S.hw * 1.08 : tq ? S.hw * 1.04 : S.hw, S.head / 2, ang, 'head');
  };
  if (side) { arm('f'); limb('f'); body(); limb('n'); arm('n'); }
  else if (tq) { arm('r'); limb('r'); body(); limb('l'); arm('l'); }
  else { limb('l'); limb('r'); body(); arm('l'); arm('r'); }
  const W0 = Math.max(2.5, Math.min(6.5, k * 0.055));
  const lines = parts.map(pt => ({ p: pt.p, w: pt.far ? W0 * 0.7 : W0, c: pt.far ? FAR : BLUE }));
  const thin = Math.max(1.5, Math.min(3.5, k * 0.028));
  const jr = r(S.w.fa * 0.55);
  for (const key of J.keys) { const L = J.limbs[key]; for (const q of [L.sh, L.el, L.kn, L.hp]) lines.push({ p: circ(...m(q), jr), w: thin, c: key === J.far ? FAR : BLUE }); }
  const [hx, hy] = m(J.head), hr = r(S.head / 2), hwp = r(S.hw) * face;
  if (pose.view === 'front') lines.push({ p: P(q => { q.moveTo(hx, hy - hr); q.quadraticCurveTo(hx + hwp * 0.1, hy, hx, hy + hr); q.moveTo(hx - hwp, hy + hr * 0.05); q.quadraticCurveTo(hx, hy + hr * 0.3, hx + hwp, hy + hr * 0.05); }), w: thin, c: BLUE });
  else if (pose.view === 'back') lines.push({ p: P(q => { q.moveTo(hx, hy - hr); q.lineTo(hx, hy + hr); const [a, b] = [m(J.neck), m(J.hip)]; q.moveTo(...a); q.lineTo(...b); }), w: thin, c: BLUE });
  else if (tq) lines.push({ p: P(q => { q.moveTo(hx + hwp * 0.3, hy - hr); q.quadraticCurveTo(hx + hwp * 0.62, hy, hx + hwp * 0.36, hy + hr); q.moveTo(hx - hwp * 0.9, hy + hr * 0.02); q.quadraticCurveTo(hx, hy + hr * 0.3, hx + hwp * 0.98, hy + hr * 0.02); q.moveTo(hx - hwp * 0.5 + hwp * 0.12, hy + hr * 0.15); q.ellipse(hx - hwp * 0.5, hy + hr * 0.15, Math.abs(hwp) * 0.12, hr * 0.2, 0, 0, Math.PI * 2); }), w: thin, c: BLUE });
  else lines.push({ p: P(q => { q.moveTo(hx - hwp * 0.2, hy + hr * 0.05); q.quadraticCurveTo(hx + hwp * 0.5, hy + hr * 0.25, hx + hwp * 1.08, hy + hr * 0.05); q.moveTo(hx + hwp * 0.25, hy - hr); q.quadraticCurveTo(hx + hwp * 0.6, hy, hx + hwp * 0.25, hy + hr); }), w: thin, c: BLUE });
  if (guides) {
    const support = J.keys.map(k2 => J.limbs[k2].an).sort((a, b) => b[1] - a[1])[0];
    const [ax, ay] = m(J.head), [bx, by] = m(J.hip), [fx, fy] = m(support);
    lines.push({ p: P(q => { q.moveTo(ax, ay - hr * 0.6); q.quadraticCurveTo(bx * 2 - (ax + fx) / 2, by * 2 - (ay + fy) / 2, fx, fy); }), w: 4, c: ORANGE, dash: [18, 14], guide: true });
  }
  if (pose.seat && ground != null) { const [sx, sy] = m(J.hip), top = sy + r(S.pelvis[1] * 0.9), x0 = face > 0 ? sx - r(1.1) : sx - r(0.5); lines.push({ p: P(q => q.rect(x0, top, r(1.6), ground - top)), w: 4, c: GREY, dash: [14, 12], guide: true }); }
  if (pose.orb) {
    const L = J.limbs[side ? 'n' : 'l'], [x, y] = m(add(L.hand, dir(pose.arm[side ? 'n' : 'l'][1]), S.head * 0.45));
    lines.push({ p: circ(x, y, r(S.head * 0.32)), w: thin * 1.4, c: ORANGE, dash: [10, 8], guide: true });
  }
  if (pose.bow) {
    const L = J.limbs.n, F = J.limbs.f, [hx2, hy2] = m(L.hand), len = r(chibi ? 1.1 : 2.1), bulge = face * r(chibi ? 0.35 : 0.6);
    const top = [hx2 - bulge * 0.4, hy2 - len], bot = [hx2 - bulge * 0.4, hy2 + len];
    lines.push({ p: P(q => { q.moveTo(...top); q.quadraticCurveTo(hx2 + bulge, hy2, ...bot); }), w: W0 * 0.9, c: BLUE });
    lines.push({ p: P(q => { const [fx, fy] = m(F.hand); q.moveTo(...top); q.lineTo(fx, fy); q.lineTo(...bot); }), w: thin, c: BLUE });
  }
  if (pose.sword != null) {
    const L = J.limbs.n, d0 = dir(pose.sword), d = [face * d0[0], d0[1]], pr = [d[1], -d[0]], h0 = m(L.hand), bl = r(chibi ? 1.6 : 3.2), bw = r(chibi ? 0.12 : 0.14);
    const tipP = add(h0, d, bl), g0 = add(h0, d, r(0.25));
    const blade = poly([add(g0, pr, bw), add(add(tipP, d, -bw * 2), pr, bw), tipP, add(add(tipP, d, -bw * 2), pr, -bw), add(g0, pr, -bw)]);
    parts.push({ p: blade, kind: 'face', n: [0.3, -0.2, 0.9], name: 'sword' });
    lines.push({ p: blade, w: Math.max(3, k * 0.045), c: BLUE }, { p: P(q => { const a = add(g0, pr, bw * 3), b = add(g0, pr, -bw * 3); q.moveTo(...a); q.lineTo(...b); }), w: Math.max(3, k * 0.06), c: BLUE });
  }
  const forms = parts.map(pt => pt.kind === 'face' ? pt : { p: pt.p, kind: 'round', c: pt.c, r: pt.r, s: pt.r * 0.45, hl: pt.name === 'head' ? 'spot' : 'none', rim: false, axis: pt.axis });
  const feet = J.keys.map(k2 => m(J.limbs[k2].foot));
  return { lines, forms, feet, J };
}

function poseTemplate(pose, kind) {
  const S = PROPS[kind];
  const chibi = kind === 'chibi';
  return {
    id: (chibi ? 'chibi-' : 'pose-') + pose.id, cat: chibi ? 'chibi' : 'poses', kind: 'pose', title: pose.title, icon: pose.icon, minPx: chibi ? (['front', 'back'].includes(pose.view) ? 16 : 32) : 64,
    palette: MAN_PALETTE,
    tip: pose.tip + (chibi ? ' Chibi: a big head (about a third of the height), short limbs: perfect for game sprites.' : ' Normal proportions: about 7 heads tall.'),
    build() {
      const J = joints(pose, S);
      // Fit the page: feet on the ground at y = 1010 (raised for a jump), centred.
      const pts = [J.head, J.neck, J.hip, ...J.keys.flatMap(k => Object.values(J.limbs[k]))];
      if (pose.sword) pts.push(add(J.limbs.n.hand, dir(pose.sword), chibi ? 1.85 : 3.45));
      pts.push([J.head[0], J.head[1] + S.head / 2], [J.head[0] - S.hw, J.head[1]], [J.head[0] + S.hw, J.head[1]]);
      if (pose.bow) pts.push(add(J.limbs.n.hand, [0.7, -(chibi ? 1.15 : 2.15)]), add(J.limbs.n.hand, [0.7, chibi ? 1.15 : 2.15]));
      if (pose.orb) pts.push(add(J.limbs.l.hand, [S.head * 0.9, 0]));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const pad = S.hw + 0.3, wU = Math.max(...xs) - Math.min(...xs) + pad * 2, top = Math.min(...ys) - S.head * 0.6, bottom = Math.max(...ys) + 0.15;
      const lift = pose.lift ? S.lift : 0, ground = 1010;
      let k = S.scale; if (wU * k > 1320) k = 1320 / wU; if ((bottom - top + lift) * k > 960) k = 960 / (bottom - top + lift);
      const cxU = (Math.max(...xs) + Math.min(...xs)) / 2, ox = 800 - cxU * k, oy = ground - (bottom + lift) * k;
      const man = mannequin(pose, S, k, ox, oy, 1, { ground, chibi });
      man.lines.push({ p: P(q => { q.moveTo(350, ground); q.lineTo(1250, ground); }), w: 3, c: GREY, dash: [14, 12], guide: true });
      const fx0 = Math.min(...man.feet.map(f => f[0])) - k * 0.5, fx1 = Math.max(...man.feet.map(f => f[0])) + k * 0.5;
      return { lines: man.lines, forms: man.forms, cast: { pts: ellPts((fx0 + fx1) / 2, ground, (fx1 - fx0) / 2, k * 0.22), h: pose.lift ? 0 : (bottom - top) * k * 0.5, float: !!pose.lift } };
    },
  };
}
const MAN_PALETTE = [pal('Skin', '#f2c6a0', '#b97a5e', '#ffe6cf'), pal('Clothes', '#3f7fd9', '#1f3b7a', '#8fc0ff'), pal('Hair', '#5b3a29', '#2a1a12', '#8a5a3a')];
export { PROPS, MAN_PALETTE, ellPts, P, poly, circ, ell };

export const POSE_TEMPLATES = [...POSES.map(p => poseTemplate(p, 'normal')), ...POSES.map(p => poseTemplate(p, 'chibi'))];

/* ================================================================== material studies */

const glow = (g, x, y, r0, r1, c0, c1) => { const gr = g.createRadialGradient(x, y, r0, x, y, r1); gr.addColorStop(0, c0); gr.addColorStop(1, c1); return gr; };
const lin = (g, x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };
function softShadow(g, path, blur = 14) { g.save(); if ('filter' in g) g.filter = `blur(${blur}px)`; g.fill(path); g.restore(); }
function within(g, path, fn, rule = 'nonzero') { g.save(); g.clip(path, rule); fn(); g.restore(); }
const sharpHighlight = (g, x, y, rx, ry, rot = -0.6) => { g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill(); };
// Material examples take the light L ({ x, y }: the direction towards the sun, y down; as practice.js lightById).
const U = L => { const n = Math.hypot(L.x, L.y) || 1; return [L.x / n, L.y / n]; };
const lightBelow = L => L.y > 0.05;
/** A soft cast shadow: the footprint swept away from the light along the ground (foreshortened), blurred. None
 *  when the light is below (there's no ground for it to fall on). pts: footprint polygon, or [cx, cy, rx, ry]. */
function castSweep(g, foot, L, len, colour, blur = 12) {
  if (lightBelow(L)) return;
  const [ux, uy] = U(L), p = new Path2D();
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, dx = -ux * len * t, dy = -uy * len * 0.25 * t;
    if (foot.length === 4 && typeof foot[0] === 'number') { const [cx, cy, rx, ry] = foot; p.moveTo(cx + dx + rx, cy + dy); p.ellipse(cx + dx, cy + dy, rx, ry, 0, 0, TAU); }
    else { foot.forEach(([x, y], k) => (k ? p.lineTo(x + dx, y + dy) : p.moveTo(x + dx, y + dy))); p.closePath(); }
  }
  g.fillStyle = colour; softShadow(g, p, blur);
}
/** Where the bright caustic lands inside a lens's cast shadow (null when there's no shadow). */
const causticAt = (L, x, y, k) => (lightBelow(L) ? null : [x - U(L)[0] * k, y]);
const TL = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };

const SPHERE = { c: [800, 640], r: 300 };
const sphereP = () => circ(SPHERE.c[0], SPHERE.c[1], SPHERE.r);
const sphereCast = { pts: ellPts(800, 950, 230, 40), h: 620 };

/** A gem's table and two rings of step facets, emerald cut. */
function emeraldCut() {
  const cx = 800, cy = 600, rings = [[330, 230, 70], [255, 165, 52], [175, 105, 30]];   // half-width, half-height, corner cut
  const oct = ([w, hh, c]) => [[cx - w + c, cy - hh], [cx + w - c, cy - hh], [cx + w, cy - hh + c], [cx + w, cy + hh - c], [cx + w - c, cy + hh], [cx - w + c, cy + hh], [cx - w, cy + hh - c], [cx - w, cy - hh + c]];
  const R = rings.map(oct), faces = [];
  const normal = i => { const a = [[0, -1], [0.7, -0.7], [1, 0], [1, 0], [0, 1], [0, 1], [-1, 0], [-1, 0]][i]; return a; };
  const nOf = i => { const a = [[0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7]][i]; return a; };
  for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 8; i++) {
    const a = R[ring][i], b = R[ring][(i + 1) % 8], c = R[ring + 1][(i + 1) % 8], d = R[ring + 1][i];
    const [nx, ny] = nOf(i), tilt = ring === 0 ? 0.75 : 0.45;
    faces.push({ p: poly([a, b, c, d]), n: [nx * tilt, ny * tilt, 1 - tilt * 0.6] });
  }
  faces.push({ p: poly(R[2]), n: [0, 0, 1] });
  void normal;
  return { outline: poly(R[0]), faces };
}

/** A soft, clumpy outline: little bumps of fur all the way round. */
function fluffy() {
  const N = 34, cx = 800, cy = 640;
  return P(p => {
    for (let i = 0; i <= N; i++) {
      const a = i * TAU / N, rr = 282 + Math.sin(i * 2.3) * 6, x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (!i) { p.moveTo(x, y); continue; }
      const m = a - TAU / N / 2, out = 312 + Math.sin(i * 1.7) * 10, tw = 0.06;
      p.quadraticCurveTo(cx + Math.cos(m + tw) * out, cy + Math.sin(m + tw) * out, x, y);
    }
    p.closePath();
  });
}
const dropP = () => P(p => { p.moveTo(800, 280); p.bezierCurveTo(860, 400, 1030, 560, 1030, 720); p.arc(800, 720, 230, 0, Math.PI); p.bezierCurveTo(570, 560, 740, 400, 800, 280); p.closePath(); });
const bannerP = () => P(p => { p.moveTo(520, 300); p.lineTo(1080, 300); p.lineTo(1080, 980); for (let i = 0; i < 4; i++) { const x0 = 1080 - i * 140; p.quadraticCurveTo(x0 - 70, 1050, x0 - 140, 980); } p.closePath(); });
const crateFaces = () => {
  const T = [800, 300], Lf = [540, 450], Rt = [1060, 450], F = [800, 600], Lb = [540, 780], Fb = [800, 930], Rb = [1060, 780];
  return { top: [T, Rt, F, Lf], left: [Lf, F, Fb, Lb], right: [F, Rt, Rb, Fb] };
};

export const MATERIAL_TEMPLATES = [
  { id: 'mat-chrome', cat: 'materials', title: 'Shiny metal', icon: '🔩', 
    palette: [pal('Sky', '#9fd0ff', '#5a8ac0', '#ffffff'), pal('Ground', '#6a4a36', '#2a1c14', '#9a7a5a'), pal('Horizon', '#1a1a24', '#000000', '#3a3a4a')],
    tip: 'Shiny metal has almost no colour of its own: it is a bent mirror of the world. Sky on top, ground underneath, a dark line where they meet.',
    build() { const p = sphereP(); return { lines: [{ p }], forms: [{ p, kind: 'round', c: SPHERE.c, r: SPHERE.r, s: 150, hl: 'spot' }], cast: sphereCast }; },
    example(g, L = TL) {
      const p = sphereP(), [cx, cy] = SPHERE.c, r = SPHERE.r, [ux, uy] = U(L), a = Math.atan2(uy, ux);
      castSweep(g, [800, 950, 230, 40], L, 70, 'rgba(30,25,40,.6)', 10);
      within(g, p, () => {
        // The sky and the ground stay where they are whatever the light does: chrome mirrors the world.
        g.fillStyle = lin(g, 0, cy - r, 0, cy + 30, [[0, '#5a90d8'], [0.6, '#bfe2ff'], [1, '#ffffff']]); g.fillRect(cx - r, cy - r, r * 2, r + 30);
        g.fillStyle = lin(g, 0, cy + 30, 0, cy + r, [[0, '#2a1c14'], [0.55, '#6a4a36'], [1, '#b08a66']]); g.fillRect(cx - r, cy + 30, r * 2, r);
        g.fillStyle = '#14141c'; g.beginPath(); g.ellipse(cx, cy + 34, r * 1.02, 26, 0, 0, TAU); g.fill();
        g.fillStyle = glow(g, cx, cy, r * 0.7, r * 1.02, 'rgba(0,0,0,0)', 'rgba(255,255,255,.35)'); g.fillRect(cx - r, cy - r, r * 2, r * 2);
        // The highlights are the light itself, so they move with it.
        sharpHighlight(g, cx + ux * r * 0.62, cy + uy * r * 0.62, r * 0.16, r * 0.09, a + Math.PI / 2);
        const b = a + 1.7; g.fillStyle = 'rgba(255,255,255,.85)'; g.save(); g.translate(cx + Math.cos(b) * r * 0.66, cy + Math.sin(b) * r * 0.66); g.rotate(b + Math.PI / 2); g.fillRect(-r * 0.06, -r * 0.09, r * 0.12, r * 0.18); g.restore();
      });
    },
    steps: [
      { t: 'Sky on top', say: 'Fill the top half with a sky gradient: deeper blue at the very top, almost white just above the middle.', chips: 'Sky' },
      { t: 'Ground underneath', say: 'Fill the bottom half with the ground colour: darkest just under the middle, lighter towards the bottom edge.', chips: 'Ground' },
      { t: 'The horizon line', say: 'Paint a hard, dark band where sky and ground meet, curving with the ball. This one line is what makes it look like chrome.', chips: 'Horizon', brush: ['ink', 14] },
      { t: 'Sharp highlights', say: 'Add a crisp white highlight on the {lit} side, where the light is, and a small reflected window. Keep their edges sharp: soft highlights look like plastic. The sky and ground stay put when the light moves: only the highlights follow it.', brush: ['ink', 10], white: true },
    ] },
  { id: 'mat-pipe', cat: 'materials', title: 'Metal pipe', icon: '🪈', 
    palette: [pal('Steel', '#8e98a8', '#2e3440', '#f4f8ff')],
    tip: 'Metal cylinders (swords, pipes, armour) are long stripes: dark and light bands run the length of the form, with big jumps between them.',
    build() {
      const top = ell(800, 300, 210, 60), body = P(p => { p.moveTo(590, 300); p.lineTo(590, 900); p.ellipse(800, 900, 210, 60, 0, Math.PI, 0, true); p.lineTo(1010, 300); p.ellipse(800, 300, 210, 60, 0, 0, Math.PI, false); p.closePath(); });
      return { lines: [{ p: body }, { p: top }], forms: [{ p: body, kind: 'round', axis: 'x', c: [800, 600], r: 210, s: 120, hl: 'stripe' }, { p: top, kind: 'face', n: [0, -1, 0.2] }], cast: { pts: ellPts(800, 900, 210, 60), h: 600 } };
    },
    example(g, L = TL) {
      const sh = this.build(); const body = sh.forms[0].p, top = sh.forms[1].p, [ux, uy] = U(L);
      castSweep(g, [800, 912, 215, 58], L, 190, 'rgba(30,25,40,.55)', 10);
      // Bands run down the pipe; light from the right mirrors them. Straight above or below: the stripe sits in the middle.
      const stops = [[0, '#4a5262'], [0.12, '#c8d2e0'], [0.2, '#ffffff'], [0.28, '#aab4c4'], [0.5, '#5a6474'], [0.68, '#1e232c'], [0.84, '#3a4250'], [1, '#7a8494']];
      const shift = Math.abs(ux) < 0.25 ? 0.3 : 0, band = stops.map(([o, c]) => [Math.min(1, o + shift * (1 - o) * (o < 0.5 ? 1 : 0.6)), c]);
      const body0 = ux > 0 ? lin(g, 1010, 0, 590, 0, band) : lin(g, 590, 0, 1010, 0, band);
      within(g, body, () => { g.fillStyle = body0; g.fillRect(580, 230, 440, 760); });
      within(g, top, () => { g.fillStyle = uy < 0.05 ? lin(g, ux > 0 ? 1010 : 590, 240, ux > 0 ? 590 : 1010, 360, [[0, '#f4f8ff'], [0.6, '#aab4c4'], [1, '#6a7484']]) : '#3a4250'; g.fillRect(580, 230, 440, 140); });
    },
    steps: [
      { t: 'Dark core band', say: 'Paint a long dark band down the pipe a little to the {other} of the middle, the full height. Metal goes very dark.', chips: 'Steel', which: 'shadow' },
      { t: 'Bright stripe', say: 'Paint a bright, narrow stripe on the {side} side, top to bottom, with the lightest colour. Leave a mid-grey gap between it and the edge.', chips: 'Steel', which: 'light', brush: ['ink', 16] },
      { t: 'Mid tones and rim', say: 'Fill between the bands with mid grey, and add a slightly lighter strip at the far {other} edge (reflected light).', chips: 'Steel', which: 'base' },
      { t: 'The top', say: 'The flat top faces up: with the light above, it\'s the lightest part, fading darker away from the light. With the light below, it\'s in shadow.' },
    ] },
  { id: 'mat-glass', cat: 'materials', title: 'Glass marble', icon: '🔮', 
    palette: [pal('Glass', '#e6f2ff', '#5a7aa0', '#ffffff'), pal('Tint', '#7ab8e8', '#2a5a8a', '#c8ecff')],
    tip: 'Glass is mostly see-through: barely any colour, dark edges, a bright glow on the side away from the light (light focused through it) and a sharp highlight.',
    build() { const p = sphereP(); return { lines: [{ p }], forms: [{ p, kind: 'round', c: SPHERE.c, r: SPHERE.r, s: 150, hl: 'spot' }], cast: sphereCast }; },
    example(g, L = TL) {
      const p = sphereP(), [cx, cy] = SPHERE.c, r = SPHERE.r, [ux, uy] = U(L), a = Math.atan2(uy, ux);
      castSweep(g, [800, 950, 240, 42], L, 110, 'rgba(30,25,60,.35)', 12);
      const ca = causticAt(L, 800, 945, 160); if (ca) { g.fillStyle = 'rgba(200,236,255,.9)'; softShadow(g, ell(ca[0], ca[1], 70, 16), 6); }
      within(g, p, () => {
        g.fillStyle = 'rgba(122,184,232,.18)'; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.fillStyle = glow(g, cx, cy, r * 0.62, r, 'rgba(42,90,138,0)', 'rgba(42,90,138,.75)'); g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.fillStyle = glow(g, cx - ux * r * 0.57, cy - uy * r * 0.57, 10, r * 0.6, 'rgba(220,245,255,.95)', 'rgba(220,245,255,0)'); g.fillRect(cx - r, cy - r, r * 2, r * 2);
        sharpHighlight(g, cx + ux * r * 0.66, cy + uy * r * 0.66, r * 0.17, r * 0.08, a + Math.PI / 2);
        const b = a + 0.55; g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(cx + Math.cos(b) * r * 0.68, cy + Math.sin(b) * r * 0.68, r * 0.05, r * 0.03, b + Math.PI / 2, 0, TAU); g.fill();
      });
    },
    steps: [
      { t: 'Barely there', say: 'Give the inside a very light tint: lower the opacity a lot. You should still see the paper through it.', chips: 'Tint', which: 'light', brush: ['airbrush', 260, 0.35] },
      { t: 'Dark edges', say: 'Glass reflects most at its edges, so they look darker. Airbrush the shadow colour round the rim, fading towards the middle.', chips: 'Glass', which: 'shadow', brush: ['airbrush', 120] },
      { t: 'Glow on the far side', say: 'Light passing through the glass gathers on the side away from the light: paint a soft, bright glow inside, on the {away} side.', chips: 'Glass', which: 'light', brush: ['glow', 140] },
      { t: 'Highlight and caustic', say: 'Add a crisp white highlight on the {lit} side. Then on the Cast shadow layer, put a small bright spot inside the shadow: light focused through the marble (a caustic).', brush: ['ink', 10], white: true },
    ] },
  { id: 'mat-gem', cat: 'materials', title: 'Cut gem', icon: '💎', 
    palette: [pal('Gem', '#2fa86a', '#0c3a2a', '#b8ffd8')],
    tip: 'Each flat facet gets one flat value, no blending. Gems also flip: some faces turned away from the light catch a bright reflection from inside. That\'s the sparkle.',
    build() { const e = emeraldCut(); return { lines: [{ p: e.outline, w: 9 }, ...e.faces.map(f => ({ p: f.p, w: 5 }))], forms: e.faces.map(f => ({ p: f.p, kind: 'face', n: f.n })), cast: { pts: ellPts(800, 900, 300, 40), h: 120 } }; },
    example(g, Lt = TL) {
      const [ux, uy] = U(Lt), e = emeraldCut(), L = [ux * 0.84, uy * 0.82, 0.55], ramp = ['#0c3a2a', '#14603f', '#1f8a55', '#2fa86a', '#5ccf8e', '#9cf0c0', '#e8fff2'];
      castSweep(g, [800, 905, 300, 40], Lt, 60, 'rgba(20,40,30,.45)', 12);
      e.faces.forEach((f, i) => {
        const [nx, ny, nz] = f.n, n = Math.hypot(nx, ny, nz); let v = (L[0] * nx + L[1] * ny + L[2] * nz) / n;
        if (i % 5 === 3) v = 1 - v;  // internal reflections: some faces flip
        g.fillStyle = ramp[Math.max(0, Math.min(6, Math.round((v + 0.2) * 5)))]; g.fill(f.p);
      });
      const star = (x, y, s) => { g.fillStyle = '#ffffff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? s * 0.18 : s; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); };
      star(800 + ux * 265, 600 + uy * 250, 40); star(800 - uy * 150, 600 + ux * 85, 22);
    },
    steps: [
      { t: 'Flat facets', say: 'Fill each facet with ONE flat colour. Facets facing the light ({lit}) are lighter, those facing {away} darker. No blending at all.', chips: 'Gem', which: 'base', bucket: true },
      { t: 'Darkest and lightest', say: 'Pick the darkest facets (on the {away} side) and the lightest (on the {lit} side) and push them further. Gems need a big range.', chips: 'Gem', which: 'shadow' },
      { t: 'Flip a few', say: 'Make two or three facets that "should" be dark quite light instead: reflections bouncing inside the stone. This is the sparkle.', chips: 'Gem', which: 'light' },
      { t: 'Sparkles', say: 'Add a couple of small white star sparkles on the brightest corners. Less is more: two is plenty.', brush: ['stars', 40], white: true },
    ] },
  { id: 'mat-wood', cat: 'materials', title: 'Wooden crate', icon: '📦', 
    palette: [pal('Wood', '#b8834a', '#5a3a1c', '#e8b878'), pal('Grain', '#7a5028', '#3a2410', '#a8743c')],
    tip: 'Shade the form first (each face one value), then add grain on top. Grain lines follow the planks and get darker on the shadow side too.',
    build() {
      const f = crateFaces(), lines = [poly(f.top), poly(f.left), poly(f.right)].map(p => ({ p }));
      const planks = P(q => {
        for (const t of [1 / 3, 2 / 3]) { q.moveTo(540, 450 + 330 * t); q.lineTo(800, 600 + 330 * t); q.lineTo(1060, 450 + 330 * t); }
        for (const t of [1 / 3, 2 / 3]) { q.moveTo(800 - 260 * t, 300 + 150 * t); q.lineTo(1060 - 260 * t, 450 + 150 * t); }
      });
      lines.push({ p: planks, w: 5 });
      return { lines, forms: [{ p: poly(f.top), kind: 'face', n: [0, -1, 0] }, { p: poly(f.left), kind: 'face', n: [-0.71, 0, 0.71] }, { p: poly(f.right), kind: 'face', n: [0.71, 0, 0.71] }], cast: { pts: [[540, 780], [800, 930], [1060, 780], [800, 630]], h: 330 } };
    },
    example(g, L = TL) {
      const f = crateFaces(), [ux, uy] = U(L), L3 = [ux * 0.8, uy * 0.8, 0.6];
      const N = { top: [0, -1, 0], left: [-0.71, 0, 0.71], right: [0.71, 0, 0.71] }, ramp = ['#5a3a1c', '#7a5028', '#b8834a', '#d6a266', '#e8b878', '#f4cc90'];
      const val = k => N[k][0] * L3[0] + N[k][1] * L3[1] + N[k][2] * L3[2];
      const cols = {}; for (const k of ['top', 'left', 'right']) cols[k] = ramp[Math.max(0, Math.min(5, Math.round((val(k) + 0.25) * 4.2)))];
      const darkest = ['top', 'left', 'right'].sort((a, b) => val(a) - val(b))[0];
      castSweep(g, [[540, 780], [800, 930], [1060, 780], [800, 630]], L, 300, 'rgba(30,20,10,.5)', 12);
      for (const k of ['top', 'left', 'right']) {
        const p = poly(f[k]); g.fillStyle = cols[k]; g.fill(p);
        within(g, p, () => {
          g.strokeStyle = k === darkest ? 'rgba(40,20,8,.55)' : 'rgba(90,58,28,.45)'; g.lineWidth = 4;
          for (let i = 0; i < 18; i++) {
            g.beginPath();
            if (k === 'top') { const o = i * 22 - 160; g.moveTo(560 + o, 450 - o * 0.1); g.bezierCurveTo(660 + o, 380 + o * 0.3, 760 + o, 470 + o * 0.3, 1040 + o, 330 + o * 0.6); }
            else { const y0 = (k === 'left' ? 460 : 460) + i * 20, sx = k === 'left' ? 540 : 800, ex = k === 'left' ? 800 : 1060, dy = k === 'left' ? 150 : -150, wob = Math.sin(i * 1.3) * 12; g.moveTo(sx, y0 + (k === 'left' ? 0 : 150)); g.bezierCurveTo(sx + 90, y0 + dy * 0.35 + wob + (k === 'left' ? 0 : 150), sx + 170, y0 + dy * 0.65 - wob + (k === 'left' ? 0 : 150), ex, y0 + dy + (k === 'left' ? 0 : 150)); }
            g.stroke();
          }
        });
      }
    },
    steps: [
      { t: 'Shade the box', say: 'Fill each face with one flat value of wood: lightest on the face turned to the light, darkest on the face turned away.', chips: 'Wood', which: 'base', bucket: true },
      { t: 'Grain', say: 'With a thin brush, draw wavy grain lines along each plank. Keep them going the same way on each face.', chips: 'Grain', which: 'base', brush: ['fineliner', 4] },
      { t: 'Grain in shadow', say: 'On the darkest face (the one turned {away}), make the grain darker too: details follow the shading.', chips: 'Grain', which: 'shadow' },
      { t: 'Worn edges', say: 'Add a thin lighter line along the edges facing the light: wood wears and catches light there.', chips: 'Wood', which: 'light', brush: ['ink', 6] },
    ] },
  { id: 'mat-cloth', cat: 'materials', title: 'Cloth banner', icon: '🚩', 
    palette: [pal('Cloth', '#c8323a', '#5a1020', '#ff8a7a'), pal('Rod', '#8a5a2a', '#3a2410', '#c08a4a')],
    tip: 'Cloth hangs in folds: each fold is a little cylinder. Light on the side of each fold facing the light, soft shadow in the valleys between them.',
    build() {
      const banner = bannerP(), rod = P(p => { p.moveTo(470, 270); p.lineTo(1130, 270); p.arc(1130, 290, 20, -Math.PI / 2, Math.PI / 2); p.lineTo(470, 310); p.arc(470, 290, 20, Math.PI / 2, Math.PI * 1.5); p.closePath(); });
      const folds = P(q => { for (const x of [660, 800, 940]) { q.moveTo(x, 320); q.quadraticCurveTo(x - 12, 650, x, 975); } });
      return { lines: [{ p: banner, out: rod }, { p: folds, w: 4, out: rod }, { p: rod }],
        forms: [{ p: banner, kind: 'round', c: [800, 640], r: 280, s: 60, hl: 'none', out: rod }, { p: rod, kind: 'round', axis: 'y', c: [800, 290], r: 20, s: 10, hl: 'hstripe', rim: false }], cast: null };
    },
    example(g, L = TL) {
      const banner = bannerP(), [ux, uy] = U(L), flip = ux > 0;
      within(g, banner, () => {
        // Each fold is lit on the side facing the light: light from the right mirrors the pattern.
        for (let x = 520; x < 1080; x += 2) { const xx = flip ? 1598 - x : x, t = Math.sin(((xx - 520) / 140) * TAU - 0.9); const v = 0.5 + t * 0.5 * (0.45 + 0.55 * Math.abs(ux)); g.fillStyle = `rgb(${Math.round(90 + v * 150)},${Math.round(16 + v * 50)},${Math.round(32 + v * 40)})`; g.fillRect(x, 290, 2, 800); }
        if (uy < 0.05) { g.fillStyle = lin(g, 0, 300, 0, 420, [[0, 'rgba(40,0,10,.55)'], [1, 'rgba(40,0,10,0)']]); g.fillRect(500, 290, 600, 140); }
        else { g.fillStyle = lin(g, 0, 1060, 0, 820, [[0, 'rgba(255,170,150,.35)'], [1, 'rgba(255,170,150,0)']]); g.fillRect(500, 800, 600, 300); }
      });
      g.fillStyle = uy < 0.05 ? lin(g, 0, 270, 0, 310, [[0, '#c08a4a'], [0.4, '#8a5a2a'], [1, '#3a2410']]) : lin(g, 0, 270, 0, 310, [[0, '#3a2410'], [0.6, '#8a5a2a'], [1, '#c08a4a']]); g.fillRect(450, 270, 700, 40);
    },
    steps: [
      { t: 'Base colour', say: 'Fill the banner with its base colour and the rod with brown.', chips: 'Cloth', which: 'base', bucket: true },
      { t: 'Fold shadows', say: 'Each fold line is a valley. Paint soft shadow just to the {other} of each one (away from the light), fading out.', chips: 'Cloth', which: 'shadow', brush: ['airbrush', 90] },
      { t: 'Fold lights', say: 'Between the valleys the cloth bulges out: paint a soft light stripe down the {side} side of each bulge.', chips: 'Cloth', which: 'light', brush: ['airbrush', 70] },
      { t: 'Rod and top edge', say: 'With the light above, the rod throws a soft shadow across the very top of the cloth and its top catches the light. With the light below, the bottom edges glow and the rod is lit underneath.', chips: 'Cloth', which: 'shadow' },
    ] },
  { id: 'mat-water', cat: 'materials', title: 'Water drop', icon: '💧', 
    palette: [pal('Water', '#3a9ae0', '#0a3a72', '#c8f0ff')],
    tip: 'Like glass, a drop is a lens: it is DARKER on the side facing the light and glows on the opposite side, with a tiny sharp highlight on top.',
    build() { const p = dropP(); return { lines: [{ p }], forms: [{ p, kind: 'round', c: [800, 680], r: 240, s: 130, hl: 'spot' }], cast: { pts: ellPts(800, 950, 210, 38), h: 600 } }; },
    example(g, L = TL) {
      const p = dropP(), [ux, uy] = U(L), a = Math.atan2(uy, ux) + Math.PI / 2;
      castSweep(g, [800, 955, 220, 38], L, 120, 'rgba(10,40,80,.35)', 12);
      const ca = causticAt(L, 800, 950, 140); if (ca) { g.fillStyle = 'rgba(200,240,255,.95)'; softShadow(g, ell(ca[0], ca[1], 60, 14), 6); }
      within(g, p, () => {
        // A lens: dark on the side facing the light, bright on the far side.
        g.fillStyle = lin(g, 800 + ux * 300, 680 + uy * 300, 800 - ux * 300, 680 - uy * 300, [[0, '#0a3a72'], [0.45, '#2a7ac0'], [0.8, '#7ad0f8'], [1, '#c8f0ff']]); g.fillRect(560, 270, 480, 690);
        g.fillStyle = glow(g, 800 - ux * 120, 700 - uy * 150, 10, 170, 'rgba(220,250,255,.9)', 'rgba(220,250,255,0)'); g.fillRect(560, 270, 480, 690);
        sharpHighlight(g, 800 + ux * 141, 690 + uy * 165, 40, 22, a); sharpHighlight(g, 800 + ux * 90 - uy * 50, 690 + uy * 250 + ux * 40, 12, 7, a);
      });
    },
    steps: [
      { t: 'Dark side to the light', say: 'Surprise: fill the {lit} side (facing the light) with the DARK blue. A drop is a lens, so it flips the light.', chips: 'Water', which: 'shadow', brush: ['airbrush', 200] },
      { t: 'Glow opposite', say: 'Blend into lighter blue towards the {away} side, and add a bright soft glow there.', chips: 'Water', which: 'light', brush: ['glow', 150] },
      { t: 'Highlight', say: 'One small, sharp white highlight on the {lit} side, and a tiny one next to it. Crisp edges.', brush: ['ink', 10], white: true },
      { t: 'Shadow and caustic', say: 'On the Cast shadow layer, a soft blue-grey shadow, with a bright spot inside it where the drop focuses the light.' },
    ] },
  { id: 'mat-fur', cat: 'materials', title: 'Fluffy fur', icon: '🧶', 
    palette: [pal('Fur', '#d98a3a', '#6a3414', '#ffd08a')],
    tip: 'Shade fur like a ball first (big light and shadow), then add strokes. Don\'t draw every hair: a few clumps at the edge and in the light are enough.',
    build() { const p = fluffy(); return { lines: [{ p, w: 6 }], forms: [{ p, kind: 'round', c: [800, 640], r: 300, s: 150, hl: 'none' }], cast: sphereCast }; },
    example(g, L = TL) {
      const p = fluffy(), [cx, cy] = [800, 640], [ux, uy] = U(L);
      castSweep(g, [800, 955, 240, 40], L, 60, 'rgba(30,20,10,.45)', 14);
      within(g, p, () => {
        g.fillStyle = glow(g, cx + ux * 160, cy + uy * 165, 30, 420, '#ffc070', '#5a2c10'); g.fillRect(cx - 330, cy - 330, 660, 660);
        let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
        for (let i = 0; i < 900; i++) {
          const a = rnd() * TAU, rr = Math.sqrt(rnd()) * 300, x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr, lit = ((x - cx) * ux + (y - cy) * uy) * 1.41 / 300;
          g.strokeStyle = lit > 0.2 ? 'rgba(255,220,150,.6)' : lit < -0.3 ? 'rgba(60,24,8,.55)' : 'rgba(200,120,50,.5)'; g.lineWidth = 3;
          const d = a + 0.4; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(d) * 12, y + Math.sin(d) * 12, x + Math.cos(a) * 26, y + Math.sin(a) * 26); g.stroke();
        }
      });
    },
    steps: [
      { t: 'Ball shading', say: 'Ignore the fur at first: shade it like a soft ball, light on the {lit} side, dark on the {away} side, with big soft brushes.', chips: 'Fur', which: 'base', brush: ['airbrush', 220] },
      { t: 'Clumps in the light', say: 'With the Fur and hair brush and the light colour, flick a few clumps in the lit area, following the round form.', chips: 'Fur', which: 'light', brush: ['fur', 26] },
      { t: 'Clumps in the shadow', say: 'Same with the shadow colour in the dark area. Fewer strokes is better than more.', chips: 'Fur', which: 'shadow', brush: ['fur', 26] },
      { t: 'Fluffy edge', say: 'Break up the edge: a few strokes poking outwards past the outline (on the Colours layer) make it read as fluffy.' },
    ] },
];
MATERIAL_TEMPLATES.forEach(t => { t.minPx = 32; });

export const EXTRA_CATS = [
  { id: 'materials', title: 'Materials', icon: '✨', blurb: 'The same idea, different stuff: how metal, glass, gems, wood, cloth, water and fur each handle light. Each page has a finished example to peek at.' },
  { id: 'poses', title: 'Pose mannequins', icon: '🧍', blurb: 'A wooden-dummy figure in a pose (about 7 heads tall). Draw your own character over it: no freehand needed.' },
  { id: 'chibi', title: 'Chibi poses', icon: '🎮', blurb: 'Big head, short body (about 3 heads tall): the classic game-sprite shape. Great for pixel sprites too.' },
];
export { INK };
