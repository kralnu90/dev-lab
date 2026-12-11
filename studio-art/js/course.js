// Art School: a beginner's drawing and painting course built into Studio Art.
// Each lesson makes a painting with a faint, locked blue guide layer (what to trace or where to draw), sometimes
// an example layer to compare with, and empty layers to draw on. Inside the painting a coach card walks
// through the lesson one step at a time; its buttons pick the right brush, colour or check for you.
// Progress lives in settings: course = { done: { lessonId: time } }, lessons = { paintingId: { id, step, small } }.
import { h, toast, sheet, tileBtn } from '../../tileset-creator/js/ui.js';
import { newPainting, newLayer } from './model.js';
import { savePainting, listPaintings } from './storage.js';
import { canvasToBlob } from './export.js';
import { defaultPersp } from './assist.js';
import { practiceLesson } from './practice.js';

const BLUE = '#2a62c9', INK = '#24252d';
// The painter's colour wheel, clockwise from yellow at the top.
const WHEEL = ['#f7d117', '#f5a623', '#f07f19', '#e8521e', '#d7262b', '#b5246e', '#7d3c98', '#4b4aa3', '#2455b5', '#1b8a9a', '#2e9e4f', '#93c13d'];
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ drawing helpers for guides */

function pen(g) {
  const st = (o = {}) => {
    g.strokeStyle = o.c || BLUE; g.lineWidth = o.w || 4; g.lineCap = 'round'; g.lineJoin = 'round';
    g.setLineDash(o.dash ? (o.dash === true ? [16, 14] : o.dash) : []);
  };
  const finish = o => { if (o.fill) { g.fillStyle = o.fill; g.fill(); } if (o.stroke !== false) g.stroke(); };
  const P = {
    g,
    line(x1, y1, x2, y2, o = {}) { st(o); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); return P; },
    poly(pts, o = {}) { st(o); g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (o.close) g.closePath(); finish(o); return P; },
    ellipse(x, y, rx, ry, rot = 0, o = {}) { st(o); g.beginPath(); g.ellipse(x, y, rx, ry, rot, o.a0 ?? 0, o.a1 ?? TAU); finish(o); return P; },
    circle(x, y, r, o = {}) { return P.ellipse(x, y, r, r, 0, o); },
    rect(x, y, w, hh, o = {}) { st(o); g.beginPath(); g.rect(x, y, w, hh); finish(o); return P; },
    path(fn, o = {}) { st(o); g.beginPath(); fn(g); if (o.close) g.closePath(); finish(o); return P; },
    dot(x, y, r = 11, o = {}) { g.setLineDash([]); g.fillStyle = o.c || BLUE; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); return P; },
    ring(x, y, r = 14, o = {}) { return P.circle(x, y, r, { w: 4, ...o }); },
    cross(x, y, r = 12, o = {}) { P.line(x - r, y, x + r, y, { w: 3, ...o }); return P.line(x, y - r, x, y + r, { w: 3, ...o }); },
    text(s, x, y, o = {}) {
      g.setLineDash([]); g.fillStyle = o.c || BLUE;
      g.font = `${o.bold ? '700 ' : ''}${o.size || 40}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      g.textAlign = o.align || 'left'; g.textBaseline = o.base || 'alphabetic';
      String(s).split('\n').forEach((ln, i) => g.fillText(ln, x, y + i * (o.size || 40) * 1.25));
      return P;
    },
    arrow(x1, y1, x2, y2, o = {}) {
      P.line(x1, y1, x2, y2, o);
      const a = Math.atan2(y2 - y1, x2 - x1), k = o.head || 22;
      return P.poly([[x2 - k * Math.cos(a - 0.45), y2 - k * Math.sin(a - 0.45)], [x2, y2], [x2 - k * Math.cos(a + 0.45), y2 - k * Math.sin(a + 0.45)]], { ...o, dash: false });
    },
    sun(x, y, r = 36, o = {}) {
      P.circle(x, y, r, { w: 5, ...o });
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8; P.line(x + Math.cos(a) * (r + 12), y + Math.sin(a) * (r + 12), x + Math.cos(a) * (r + 30), y + Math.sin(a) * (r + 30), { w: 5, ...o }); }
      return P;
    },
    /** A dashed practice area with a label in its top-left corner. */
    area(x, y, w, hh, label, o = {}) {
      P.rect(x, y, w, hh, { w: 3, dash: [10, 12], c: o.c || '#7d9fdc' });
      if (label) P.text(label, x + 20, y + 52, { size: o.size || 38, bold: true });
      return P;
    },
    /** A stroke that is thin at both ends and thick in the middle, drawn as an outline to trace inside. */
    swell(p0, p1, p2, maxW, o = {}) {
      const N = 40, L = [], R = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N, mt = 1 - t;
        const x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0], y = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
        const dx = 2 * mt * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]), dy = 2 * mt * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
        const len = Math.hypot(dx, dy) || 1, wv = (maxW / 2) * Math.sin(Math.PI * t);
        L.push([x - (dy / len) * wv, y + (dx / len) * wv]); R.push([x + (dy / len) * wv, y - (dx / len) * wv]);
      }
      return P.poly([...L, ...R.reverse()], { w: 3, close: true, ...o });
    },
    header(n, title) { return P.text(n ? `Lesson ${n} · ${title}` : title, 60, 72, { size: 40, bold: true }); },
  };
  return P;
}

/** A box seen from the front and a little above: front square plus a back square up and to the right. */
function cube(P, x, y, s, o = {}) {
  const dx = s * 0.45, dy = -s * 0.35, hidden = o.hidden !== false;
  P.rect(x, y, s, s, o);
  P.poly([[x, y], [x + dx, y + dy], [x + s + dx, y + dy], [x + s, y]], o);
  P.poly([[x + s + dx, y + dy], [x + s + dx, y + s + dy], [x + s, y + s]], o);
  if (hidden) P.poly([[x, y + s], [x + dx, y + s + dy], [x + s + dx, y + s + dy]], { ...o, dash: [8, 10], w: 2 }).line(x + dx, y + dy, x + dx, y + s + dy, { ...o, dash: [8, 10], w: 2 });
}

/** The owl copied in the grid lesson, in painting units inside a 700 × 700 box at (ox, oy). */
function owl(g, ox, oy, c = INK) {
  const P = pen(g), o = { c, w: 7 };
  g.save(); g.translate(ox, oy);
  P.line(30, 684, 670, 694, { c, w: 16 });                                              // branch
  P.ellipse(350, 430, 205, 240, 0, o);                                                   // body
  P.poly([[170, 250], [195, 125], [262, 205]], o); P.poly([[438, 205], [505, 125], [530, 250]], o); // ear tufts
  P.circle(265, 335, 72, o); P.circle(435, 335, 72, o);                                  // eyes
  P.dot(278, 345, 30, { c }); P.dot(422, 345, 30, { c });
  P.poly([[325, 395], [375, 395], [350, 450]], { ...o, close: true, fill: c });           // beak
  P.path(q => { q.moveTo(160, 390); q.quadraticCurveTo(110, 560, 225, 640); }, o);        // wings
  P.path(q => { q.moveTo(540, 390); q.quadraticCurveTo(590, 560, 475, 640); }, o);
  for (const [y, n] of [[520, 3], [575, 4], [625, 3]]) for (let i = 0; i < n; i++) {     // chest feathers
    const x = 350 + (i - (n - 1) / 2) * 62; P.poly([[x - 20, y], [x, y + 18], [x + 20, y]], { c, w: 5 });
  }
  for (const fx of [300, 400]) for (const d of [-14, 0, 14]) P.line(fx + d * 0.6, 664, fx + d, 690, { c, w: 6 }); // feet
  g.restore();
}

/** The mushroom friend of the line art lesson. colours: fill the shapes (the finished example). */
function mushroom(g, { sketch = false, colours = false } = {}) {
  const P = pen(g);
  const capPath = q => { q.moveTo(470, 560); q.bezierCurveTo(470, 190, 1130, 190, 1130, 560); q.quadraticCurveTo(800, 650, 470, 560); };
  const stemPath = q => { q.moveTo(655, 600); q.quadraticCurveTo(600, 780, 625, 900); q.lineTo(975, 900); q.quadraticCurveTo(1000, 780, 945, 600); q.quadraticCurveTo(800, 625, 655, 600); };
  const spots = [[640, 385, 46], [840, 352, 48], [985, 430, 40], [735, 505, 30], [1060, 520, 22]];
  const ground = q => { q.moveTo(330, 905); q.quadraticCurveTo(560, 880, 800, 902); q.quadraticCurveTo(1040, 924, 1270, 898); };
  const blades = [[400, 902], [430, 900], [1180, 902], [1215, 899], [540, 896], [1080, 908]];
  if (colours) {
    P.path(q => { ground(q); q.lineTo(1270, 1000); q.lineTo(330, 1000); }, { close: true, fill: '#79b85a', stroke: false });
    P.path(stemPath, { fill: '#f4e3c3', stroke: false });
    P.path(capPath, { fill: '#e2483d', stroke: false });
    // shading (what the lesson asks for): darker on the side away from the light, a soft shine on top
    g.save(); P.path(capPath, { stroke: false, fill: 'rgba(0,0,0,0)' }); g.clip();
    const sh = g.createRadialGradient(650, 300, 60, 800, 420, 520); sh.addColorStop(0, 'rgba(255,255,255,.35)'); sh.addColorStop(0.45, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(90,10,40,.45)');
    g.fillStyle = sh; g.fillRect(0, 0, 1600, 1200); g.restore();
    g.save(); P.path(stemPath, { stroke: false, fill: 'rgba(0,0,0,0)' }); g.clip();
    const ss = g.createLinearGradient(740, 0, 990, 0); ss.addColorStop(0, 'rgba(120,70,60,0)'); ss.addColorStop(1, 'rgba(120,70,60,.4)'); g.fillStyle = ss; g.fillRect(600, 560, 420, 400);
    const us = g.createLinearGradient(0, 600, 0, 670); us.addColorStop(0, 'rgba(120,40,40,.4)'); us.addColorStop(1, 'rgba(120,40,40,0)'); g.fillStyle = us; g.fillRect(560, 590, 500, 80); g.restore();
    for (const [x, y, r] of spots) P.circle(x, y, r, { fill: '#fff7ea', stroke: false });
    P.circle(712, 748, 20, { fill: 'rgba(255,120,120,.55)', stroke: false }); P.circle(888, 748, 20, { fill: 'rgba(255,120,120,.55)', stroke: false });
  }
  const passes = sketch ? [[0, 0], [4, -3]] : [[0, 0]];
  const o = sketch ? { w: 4 } : { c: INK, w: 9 };
  for (const [dx, dy] of passes) {
    g.save(); g.translate(dx, dy);
    P.path(capPath, o); P.path(stemPath, o); P.path(ground, o);
    for (const [x, y, r] of spots) P.circle(x, y, r, { ...o, w: sketch ? 3 : 7 });
    P.ellipse(745, 700, 14, 24, 0, { ...o, fill: sketch ? null : INK }); P.ellipse(855, 700, 14, 24, 0, { ...o, fill: sketch ? null : INK });
    P.path(q => q.arc(800, 735, 42, 0.18 * Math.PI, 0.82 * Math.PI), o);
    for (const [x, y] of blades) P.path(q => { q.moveTo(x, y); q.quadraticCurveTo(x + 6, y - 40, x - 8, y - 70); }, { ...o, w: sketch ? 3 : 6 });
    g.restore();
  }
}

/** The finished sunset landscape, used as a hidden "peek" layer in the last lesson. */
function sunsetExample(g) {
  const P = pen(g), W = 1600;
  const sky = g.createLinearGradient(0, 0, 0, 800); sky.addColorStop(0, '#2c1b4f'); sky.addColorStop(0.55, '#b8457a'); sky.addColorStop(1, '#ffb45e');
  g.fillStyle = sky; g.fillRect(0, 0, W, 800);
  const glow = g.createRadialGradient(1067, 700, 40, 1067, 700, 420); glow.addColorStop(0, 'rgba(255,240,190,.9)'); glow.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, 800);
  P.circle(1067, 700, 75, { fill: '#fff3c4', stroke: false });
  P.poly(FAR, { close: true, fill: '#a56489', stroke: false });
  P.poly(NEAR_L, { close: true, fill: '#5b2f5e', stroke: false }); P.poly(NEAR_R, { close: true, fill: '#5b2f5e', stroke: false });
  const lake = g.createLinearGradient(0, 800, 0, 1010); lake.addColorStop(0, '#f2a25f'); lake.addColorStop(1, '#6a3561');
  g.fillStyle = lake; g.fillRect(0, 800, W, 220);
  g.fillStyle = 'rgba(255,240,190,.75)'; for (let i = 0; i < 7; i++) g.fillRect(1067 - 70 + i * 6, 815 + i * 26, 140 - i * 12, 7);
  P.path(q => { GROUND.forEach(([x, y], i) => (i ? q.lineTo(x, y) : q.moveTo(x, y))); q.lineTo(W, 1200); q.lineTo(0, 1200); }, { close: true, fill: '#1f1229', stroke: false });
  for (const t of TREES) P.poly(t, { close: true, fill: '#130a1a', stroke: false });
}
const FAR = [[0, 800], [0, 620], [180, 520], [330, 600], [520, 440], [700, 580], [860, 500], [1000, 610], [1200, 520], [1400, 600], [1600, 540], [1600, 800]];
const NEAR_L = [[0, 800], [0, 700], [220, 640], [420, 700], [600, 760], [780, 800]];
const NEAR_R = [[1150, 800], [1350, 700], [1600, 660], [1600, 800]];
const GROUND = [[0, 1000], [400, 960], [900, 1010], [1300, 970], [1600, 990]];
const TREES = [[[170, 1010], [250, 690], [330, 1010]], [[330, 1015], [390, 800], [450, 1015]]];

/* ------------------------------------------------------------------ actions the coach's buttons run */

const A = {
  brush: (id, size, opacity) => ed => ed.setBrush(id, { size, opacity }),
  colour: c => ed => ed.setColor(c),
  layer: name => ed => { const l = ed.doc.layers.find(x => x.name === name); if (l) { ed.setActive(l.id); toast(`Now drawing on "${name}"`, { ms: 1600 }); } },
  show: (name, on) => ed => { const l = ed.doc.layers.find(x => x.name === name); if (l && l.visible !== on) ed.structural(on ? 'Show layer' : 'Hide layer', () => { l.visible = on; }); },
  alphaOn: () => ed => { const l = ed.painter.layer(); if (l && !l.alphaLock) ed.toggleAlphaLock(); },
  shape: (m, fill) => ed => ed.setShapeMode(m, fill == null ? {} : { fill }),
  select: m => ed => ed.setSelMode(m),
  grey: () => ed => ed.setChecks(!ed.checks.grey, false),
  flip: () => ed => ed.flipView(),
  persp: kind => ed => ed.setPersp(kind ? defaultPersp(kind, ed.doc.w, ed.doc.h) : null),
  sym: s => ed => ed.setSymmetry(s),
  guide: g => ed => ed.setGuide(g),
  layers: () => ed => ed.openLayers(),
  colourPanel: () => ed => ed.openColour(),
  fit: () => ed => ed.fit(),
  all: (...fns) => ed => fns.forEach(f => f(ed)),
};
const PENCIL = A.all(A.brush('pencil', 6, 0.9), A.colour('#2b2b33'));

// Where things are on screen, for the "show me" glow.
const AT = {
  brush: '.toolbar [data-tool=brush]', eraser: '.toolbar [data-tool=eraser]', select: '.toolbar [data-tool=select]', shape: '.toolbar [data-tool=shape]',
  colour: '.toolbar [aria-label=Colour]', layers: '.toolbar .layers-tool', undo: '[aria-label=Undo]', redo: '[aria-label=Redo]',
  zoom: '.art-hud .art-zoom', menu: '.proj-btn', export: '.export-btn', sliders: '.quick-bar', opts: '.art-opts',
};

/* ------------------------------------------------------------------ the course */

export const UNITS = [
  { id: 'u1', title: 'First marks', icon: '✍️', blurb: 'Get comfortable with the app and train your hand to make smooth, confident lines.' },
  { id: 'u2', title: 'Seeing shapes', icon: '🔷', blurb: 'The big secret: everything is built from simple shapes. Learn to see them and copy what you see.' },
  { id: 'u3', title: 'Light and shadow', icon: '🌗', blurb: 'Make flat drawings look solid and real with light, shadow and shading.' },
  { id: 'u4', title: 'Colour', icon: '🎨', blurb: 'How colours work together, set a mood, and the way digital artists colour their drawings.' },
  { id: 'u5', title: 'Putting it together', icon: '🏞️', blurb: 'Perspective, planning a picture, drawing a face, and your first finished painting.' },
];

const g4x3 = [1600, 1200];

export const LESSONS = [
  /* ---------------- Unit 1 ---------------- */
  {
    id: 'hello', unit: 'u1', icon: '👋', title: 'Hello, canvas', mins: 10,
    goal: 'Find your way around: draw, undo, zoom, rub out and use layers.',
    learn: ['Brush, eraser and undo', 'Zooming and moving around', 'Size and opacity', 'What layers are'],
    size: g4x3,
    guide(P) {
      P.header(1, 'Hello, canvas');
      P.area(60, 110, 470, 650, '1  Scribble'); P.area(565, 110, 470, 650, '2  Draw, then undo'); P.area(1070, 110, 470, 650, '3  Rub out');
      P.area(60, 800, 1480, 340, '4  Thick, thin and see-through');
      P.text('anything!', 90, 160 + 50, { size: 32 }); P.text('↶ at the top', 595, 210, { size: 32 }); P.text('scribble, then 🧽', 1100, 210, { size: 32 });
    },
    steps: [
      { t: 'Welcome to Art School', say: 'Everyone starts exactly here, and nothing you do in these lessons can break anything. The faint blue drawing is a guide layer. It is locked, so you can\'t draw on it by accident. Your marks go on the layer above it, called "Your drawing".', tip: 'Tap ▾ on this card any time to tuck it away, and tap it again to bring it back. On a phone it tucks itself away when you start drawing.', do: [['✏️ Give me a pencil', PENCIL]], point: AT.brush },
      { t: 'Scribble in box 1', say: 'Fill box 1 with scribbles: loops, zig-zags, spirals, anything. Go fast and big. Hold your pen or finger loosely and move your whole arm, not just your fingers.', tip: 'Lines drawn from the elbow and shoulder come out smoother than lines drawn from the wrist.' },
      { t: 'Undo is your best friend', say: 'Draw something in box 2, then tap ↶ at the top to undo it. ↷ brings it back. You can also tap the screen with two fingers, or press Ctrl+Z on a keyboard.', tip: 'Professional digital artists undo hundreds of times a day. Undoing isn\'t failing, it\'s just trying again.', point: AT.undo },
      { t: 'Zoom and move around', say: 'Pinch with two fingers to zoom in and out (with a mouse, use the scroll wheel). Drag with two fingers to move the page (with a keyboard, hold Space and drag). Tap the % number in the top-left corner to fit the whole page on screen again.', do: [['⤢ Fit the page', A.fit()]], point: AT.zoom },
      { t: 'Rub some out', say: 'Scribble in box 3, then tap 🧽 Eraser and rub out a stripe through it. Tap 🧽 again to choose a different eraser, like the soft one. Tap the brush button to go back to drawing.', do: [['🧽 Eraser', A.brush('eraser', 40)], ['✏️ Back to the pencil', PENCIL]], point: AT.eraser },
      { t: 'Thick, thin and see-through', say: 'Use the Size slider above the toolbar to make the pencil big, then draw in box 4. Make it tiny and draw again. Now lower Opacity to about 30% and draw over your lines. Low opacity makes see-through strokes that build up as you go over them.', tip: 'Each brush remembers its own size and opacity.', point: AT.sliders },
      { t: 'Peek at the layers', say: 'Tap 📚 Layers. You\'ll see "Your drawing" on top of "Guide" (with a 🔒 lock). Layers are like sheets of clear plastic stacked up. Tap 👁 next to Guide to hide it, so only your marks show, then tap it again to bring it back.', tip: 'Layers let you change one part of a picture without touching the rest. You\'ll use them a lot.', do: [['📚 Open Layers', A.layers()]], point: AT.layers, done: true },
    ],
  },
  {
    id: 'lines', unit: 'u1', icon: '📏', title: 'Confident lines', mins: 15,
    goal: 'Draw straight, smooth lines with one quick, sure stroke.',
    learn: ['The "ghosting" trick', 'Drawing from the shoulder', 'Turning the page to help your hand'],
    size: g4x3,
    guide(P) {
      P.header(2, 'Confident lines');
      P.area(60, 110, 900, 1030, 'Join the dots');
      const pairs = [[[130, 240], [880, 240]], [[130, 340], [880, 470]], [[150, 640], [500, 390]], [[620, 380], [620, 720]], [[720, 380], [880, 720]], [[130, 790], [880, 1090]], [[130, 1090], [880, 800]]];
      pairs.forEach(([a, b], i) => { P.dot(a[0], a[1], 12).ring(b[0], b[1], 14); P.text(String(i + 1), a[0] - 8, a[1] - 22, { size: 30, align: 'right' }); });
      P.area(1000, 110, 540, 500, 'Parallel lines');
      P.line(1040, 220, 1500, 220, { w: 5 }); P.text('keep the same angle ↓', 1040, 270, { size: 28 });
      P.area(1000, 650, 540, 490, 'Your own');
      P.text('fill it with lines\nany angle you like', 1030, 760, { size: 30 });
    },
    steps: [
      { t: 'The secret of a good line', say: 'Wobbly lines come from drawing slowly and carefully. Smooth lines come from drawing quickly and confidently. Today you train that. Pick the Fineliner (or the pencil) and start with dot 1.', do: [['🖊️ Fineliner', A.all(A.brush('fineliner', 5), A.colour('#2b2b33'))], ['✏️ Pencil', PENCIL]] },
      { t: 'Ghost it first', say: 'For each pair of dots: put your pen on the solid dot and look at the ring. Move your hand along the path two or three times just above the screen without touching ("ghosting"), then draw the line in one quick stroke. Keep your eyes on the ring, not the pen tip.', tip: 'Don\'t pause at the end of a line: Studio Art turns a stroke you hold still into a perfectly straight line. That\'s handy later, but today you\'re training your hand.' },
      { t: 'Never scratch it better', say: 'If a line goes wrong, don\'t go back and forth over it to fix it ("chicken scratching"). Just undo, or draw a fresh line next to it. Do every pair of dots two or three times.', point: AT.undo },
      { t: 'Parallel lines', say: 'In the Parallel lines box, draw lines underneath the blue one at the same angle, about a finger apart. Fill the box. Notice how they slowly get better as you go.' },
      { t: 'Turn the page', say: 'Some directions feel easier than others (most people find pulling a line down and across easiest). Put two fingers on the page and twist them to turn the canvas so the line goes your easy way. Tap the ⟳ pill in the top-left corner to straighten it again.', tip: 'Artists with paper do this all the time: they turn the paper, not their wrist.' },
      { t: 'Fill the last box', say: 'Fill "Your own" with lines at any angle: long ones, short ones, crossing ones. Speed and confidence matter more than accuracy right now. Hide the guide in 📚 Layers when you\'re done to see just your lines.', tip: 'A great warm-up before any drawing session: one page of lines and ellipses. Try 🔥 Warm-up in Art School.', point: AT.layers, done: true },
    ],
  },
  {
    id: 'curves', unit: 'u1', icon: '⭕', title: 'Circles and ellipses', mins: 15,
    goal: 'Draw round shapes and understand ellipses: circles seen at an angle.',
    learn: ['Circles in one smooth motion', 'Ellipses and why they matter', 'The Ellipse shape tool', 'Flip the view to spot mistakes'],
    size: g4x3,
    guide(P) {
      P.header(3, 'Circles and ellipses');
      P.area(60, 110, 740, 450, 'Trace');
      for (const [x, y, r] of [[240, 350, 130], [530, 350, 100], [710, 350, 55]]) { P.circle(x, y, r, { dash: [12, 10] }); P.cross(x, y, 10); }
      P.area(840, 110, 700, 450, 'A circle in each square');
      for (const x of [880, 1110, 1340]) { P.rect(x, 230, 180, 180, { w: 3 }); for (const [mx, my] of [[x + 90, 230], [x + 90, 410], [x, 320], [x + 180, 320]]) P.dot(mx, my, 7); }
      P.area(60, 600, 960, 540, 'Ellipses: circles seen at an angle');
      [[190, 110], [430, 75], [670, 45], [880, 20]].forEach(([x, ry]) => { P.ellipse(x, 880, 105, ry, 0, { dash: [12, 10] }); P.line(x - 125, 880, x + 125, 880, { w: 2 }); });
      P.text('face on', 190, 1060, { size: 30, align: 'center' }); P.text('edge on', 880, 1060, { size: 30, align: 'center' });
      P.area(1060, 600, 480, 540, 'Your own');
    },
    steps: [
      { t: 'Circles: move, then touch', say: 'Pick the pencil. Trace the dashed circles: start moving your hand in a circle in the air first, then touch down and go round two or three times lightly. Drawing from your shoulder makes rounder circles.', do: [['✏️ Pencil', PENCIL]] },
      { t: 'Circle in a square', say: 'In each square, draw a circle that touches the four dots in the middle of each side. The square helps you judge the shape. Do all three.' },
      { t: 'What is an ellipse?', say: 'Hold a mug and look at its rim from above: a circle. Tip it away from you and the circle squashes into an ellipse. The more side-on you see it, the thinner it gets, until it\'s a line. Every cup, wheel, bottle and eye is drawn with ellipses.', tip: 'An ellipse is round at both ends, never pointed like a lemon.' },
      { t: 'Trace the ellipses', say: 'Trace each dashed ellipse two or three times in one flowing motion, from the widest to the thinnest. The straight line through each one is its long axis: keep the ellipse balanced on both sides of it.' },
      { t: 'Meet the Ellipse tool', say: 'Tap 🪣 Fill & shapes, choose ◯ Ellipse, and drag to draw a perfect one. The tool is great for neat work later, but your hand only learns by doing, so draw freehand in "Your own" afterwards.', do: [['◯ Ellipse tool', A.shape('ellipse', false)], ['✏️ Back to the pencil', PENCIL]], point: AT.shape },
      { t: 'Check with fresh eyes', say: 'Fill "Your own" with freehand circles and ellipses. Then flip the view (or press H): your brain gets used to mistakes, and seeing the picture mirrored makes lopsided shapes jump out. Tap the ⇋ Flipped pill to flip back.', do: [['⇋ Flip the view', A.flip()]], done: true },
    ],
  },
  {
    id: 'weight', unit: 'u1', icon: '🖋️', title: 'Line weight', mins: 15,
    goal: 'Use thick and thin lines to make drawings look clean and solid.',
    learn: ['Pen pressure (and what to do without a stylus)', 'Ink brushes', 'Where to use thick and thin lines'],
    size: g4x3,
    guide(P) {
      P.header(4, 'Line weight');
      P.area(60, 110, 1480, 380, 'Trace inside: light, press, light');
      P.swell([110, 300], [300, 230], [500, 300], 30); P.swell([560, 420], [700, 200], [900, 260], 30);
      P.swell([960, 250], [1150, 400], [1330, 260], 30); P.swell([1370, 430], [1420, 300], [1490, 220], 24);
      P.area(60, 530, 700, 610, 'Even lines');
      cube(P, 250, 780, 260, { w: 3, dash: [12, 10] });
      P.area(840, 530, 700, 610, 'Thick outside, thin inside');
      cube(P, 1030, 780, 260, { w: 3, dash: [12, 10] });
    },
    steps: [
      { t: 'Pick an ink brush', say: 'Choose the Brush pen. With a stylus (Apple Pencil, S Pen, a Wacom pen) lines get thicker the harder you press. With a finger or a mouse there is no pressure, but the Brush pen still makes its ends thin.', do: [['🖌 Brush pen', A.all(A.brush('brushpen', 22), A.colour('#1d1d22'))]] },
      { t: 'Trace the swells', say: 'Trace inside each outline in one stroke: start light, press harder in the middle, lift off at the end. With a finger, just keep it quick so the ends taper.', tip: 'Fast strokes give nicer tapers than slow ones.' },
      { t: 'Even lines', say: 'Switch to the Fineliner, which makes the same thickness however you press. Draw over the left box (the cube), solid lines only. It looks neat, but a bit flat, like a diagram.', do: [['🖊️ Fineliner', A.brush('fineliner', 5)]] },
      { t: 'Thick outside, thin inside', say: 'Now ink the right cube with two sizes: a thick line round the outside edge (the silhouette) and thin lines for the edges inside. Use the Size slider: about 12 px outside, 5 px inside.', tip: 'Rules of thumb: thick for outside edges, things that are close, and the shadow side. Thin for inside details, things far away, and the lit side.', point: AT.sliders },
      { t: 'Compare', say: 'Hide the guide (📚 Layers, tap 👁 on Guide) and compare your two cubes. The one with varied lines looks more solid and stands out from the page. That\'s line weight.', do: [['🙈 Hide the guide', A.show('Guide', false)], ['👁 Show it again', A.show('Guide', true)]], done: true },
    ],
  },

  /* ---------------- Unit 2 ---------------- */
  {
    id: 'shapes', unit: 'u2', icon: '🔷', title: 'Everything is simple shapes', mins: 20,
    goal: 'Break real things down into circles, squares and triangles, then draw clean lines on top.',
    learn: ['Big shapes first, details last', 'Rough sketch then clean lines, on two layers', 'Layer opacity'],
    size: g4x3,
    layers: [{ name: 'Rough shapes', active: true }, { name: 'Clean lines' }],
    guide(P) {
      P.header(5, 'Everything is simple shapes');
      const cell = (x, y, label) => { P.area(x + 380, y, 340, 470, 'now you', { size: 30 }); P.text(label, x + 20, y + 40, { size: 32, bold: true }); };
      // mug
      let x = 60, y = 110; cell(x, y, 'Mug');
      P.ellipse(x + 170, y + 150, 105, 28, 0, { dash: [12, 10] }); P.line(x + 65, y + 150, x + 65, y + 400, { dash: [12, 10] }); P.line(x + 275, y + 150, x + 275, y + 400, { dash: [12, 10] });
      P.ellipse(x + 170, y + 400, 105, 28, 0, { dash: [12, 10], a0: 0, a1: Math.PI }); P.ellipse(x + 300, y + 270, 50, 75, 0, { dash: [12, 10], a0: -Math.PI / 2, a1: Math.PI / 2 });
      P.text('cylinder', x + 100, y + 280, { size: 28 }); P.text('ring', x + 300, y + 380, { size: 28 });
      // house
      x = 820; y = 110; cell(x, y, 'House');
      P.rect(x + 70, y + 230, 220, 200, { dash: [12, 10] }); P.poly([[x + 50, y + 230], [x + 180, y + 100], [x + 310, y + 230]], { dash: [12, 10], close: true });
      P.rect(x + 150, y + 330, 60, 100, { dash: [10, 8], w: 3 }); P.rect(x + 95, y + 260, 45, 45, { dash: [10, 8], w: 3 });
      P.text('triangle', x + 130, y + 205, { size: 26 }); P.text('square', x + 215, y + 290, { size: 26 });
      // tree
      x = 60; y = 640; cell(x, y, 'Tree');
      P.rect(x + 150, y + 290, 50, 160, { dash: [12, 10] });
      for (const [cx, cy, r] of [[x + 175, y + 160, 90], [x + 105, y + 240, 70], [x + 250, y + 240, 70]]) P.circle(cx, cy, r, { dash: [12, 10] });
      P.text('circles', x + 135, y + 160, { size: 28 }); P.text('rectangle', x + 210, y + 420, { size: 26 });
      // bird
      x = 820; y = 640; cell(x, y, 'Bird');
      P.ellipse(x + 190, y + 290, 110, 75, -0.15, { dash: [12, 10] }); P.circle(x + 100, y + 190, 50, { dash: [12, 10] });
      P.poly([[x + 52, y + 180], [x + 10, y + 200], [x + 55, y + 210]], { close: true, w: 3 }); P.poly([[x + 290, y + 270], [x + 350, y + 220], [x + 345, y + 300]], { dash: [10, 8], close: true });
      P.ellipse(x + 200, y + 280, 70, 35, -0.3, { dash: [10, 8], w: 3, a0: Math.PI, a1: TAU }); P.dot(x + 90, y + 180, 7);
      P.line(x + 170, y + 360, x + 160, y + 430, { w: 3 }); P.line(x + 220, y + 360, x + 225, y + 430, { w: 3 });
      P.text('oval + circle\n+ triangles', x + 135, y + 400, { size: 26 });
    },
    steps: [
      { t: 'Look for the big shapes', say: 'Look at the blue examples: a mug is a cylinder with a ring for a handle, a house is a square with a triangle on top, a tree is a few circles on a rectangle. Artists always start with these big, simple shapes and add details last.', tip: 'Squint at anything around you (your kettle, your phone, your car) and try to name the 2 or 3 simple shapes it\'s made of.' },
      { t: 'Rough shapes, lightly', say: 'You\'re on the "Rough shapes" layer. With the pencil at low opacity, draw the simple shapes for each object in its "now you" box. Keep it light and loose, and overlapping lines are fine.', do: [['✏️ Light pencil', A.all(A.brush('pencil', 5, 0.45), A.colour('#3a5fae'), A.layer('Rough shapes'))]] },
      { t: 'Fade the rough layer', say: 'Open 📚 Layers, tap the "Rough shapes" layer and lower its opacity to about 30%, so it\'s faint, like the guide.', do: [['🌫️ Fade it for me', ed => { const l = ed.doc.layers.find(x => x.name === 'Rough shapes'); if (l) ed.structural('Layer opacity', () => { l.opacity = 0.3; }); }]], point: AT.layers },
      { t: 'Clean lines on top', say: 'Switch to the "Clean lines" layer and draw the final outline of each object over your shapes with a dark Fineliner. Only draw the lines that belong to the real object. Skip the construction lines.', do: [['🖊️ Clean lines + fineliner', A.all(A.layer('Clean lines'), A.brush('fineliner', 5), A.colour('#1d1d22'))]] },
      { t: 'The magic moment', say: 'Hide "Rough shapes" and "Guide" (👁 in Layers). Just your clean drawings are left. This rough-then-clean method is how almost every illustrator and animator works.', do: [['🙈 Hide rough and guide', A.all(A.show('Rough shapes', false), A.show('Guide', false))], ['👁 Show them again', A.all(A.show('Rough shapes', true), A.show('Guide', true))]], done: true },
    ],
  },
  {
    id: 'forms', unit: 'u2', icon: '🧊', title: 'From flat shapes to 3D forms', mins: 20,
    goal: 'Turn squares, circles and triangles into boxes, balls, cans and cones.',
    learn: ['Cubes, spheres, cylinders and cones', '"Drawing through" (the hidden back lines)', 'Contour lines that show roundness'],
    size: g4x3,
    guide(P) {
      P.header(6, 'From flat shapes to 3D forms');
      const cols = [['square → cube', 60], ['circle → sphere', 435], ['rectangle → cylinder', 810], ['triangle → cone', 1185]];
      for (const [label, x] of cols) {
        P.text(label, x + 177, 140, { size: 32, bold: true, align: 'center' });
        P.arrow(x + 177, 330, x + 177, 385, { w: 3 });
        P.area(x, 790, 355, 360, null);
      }
      let x = 60;  P.rect(x + 100, 180, 150, 140); cube(P, x + 90, 470, 150, {});
      x = 435; P.circle(x + 177, 250, 75); P.circle(x + 177, 570, 115); P.ellipse(x + 177, 570, 115, 35, 0, { a0: 0, a1: Math.PI }); P.ellipse(x + 177, 570, 115, 35, 0, { a0: Math.PI, a1: TAU, dash: [8, 10], w: 2 }); P.ellipse(x + 177, 570, 40, 115, 0, { a0: -Math.PI / 2, a1: Math.PI / 2, w: 2 });
      x = 810; P.rect(x + 120, 180, 115, 145); P.ellipse(x + 177, 455, 85, 24); P.line(x + 92, 455, x + 92, 690); P.line(x + 262, 455, x + 262, 690); P.ellipse(x + 177, 690, 85, 30, 0, { a0: 0, a1: Math.PI }); P.ellipse(x + 177, 690, 85, 30, 0, { a0: Math.PI, a1: TAU, dash: [8, 10], w: 2 });
      x = 1185; P.poly([[x + 110, 320], [x + 177, 180], [x + 244, 320]], { close: true }); P.ellipse(x + 177, 690, 100, 32, 0, { a0: 0, a1: Math.PI }); P.ellipse(x + 177, 690, 100, 32, 0, { a0: Math.PI, a1: TAU, dash: [8, 10], w: 2 }); P.line(x + 77, 690, x + 177, 430); P.line(x + 277, 690, x + 177, 430);
      P.text('dashed = hidden lines at the back', 800, 760, { size: 28, align: 'center' });
    },
    steps: [
      { t: 'Shapes are flat, forms are solid', say: 'A square is flat. A cube has depth. Almost everything in the world is made of four forms: box, ball, can and cone. If you can draw these from any angle, you can draw nearly anything.', do: [['✏️ Pencil', PENCIL]] },
      { t: 'The cube', say: 'Trace the cube: draw the front square, then the same square again up and to the right (the back), then join the corners. The dashed lines are the hidden back edges. Draw them lightly too: it\'s called "drawing through" and it keeps the box from looking twisted.' },
      { t: 'The sphere', say: 'A circle alone looks flat. Trace the sphere and its curved lines across the middle. Those "contour lines" wrap round the surface like the lines on a globe, and they instantly make it look round.' },
      { t: 'The cylinder and cone', say: 'A cylinder is two ellipses joined by straight sides. Notice the bottom ellipse is a little rounder than the top one, because you look down on it more. A cone is an ellipse with two lines meeting at a point. Trace both.' },
      { t: 'Now draw them yourself', say: 'In the empty boxes at the bottom, draw each form yourself without tracing. Draw two or three of each, at different angles: a tall box, a flat box, a tipped cylinder.', tip: 'Draw a stack: a cone on a cylinder on a cube. You just designed a little tower.', done: true },
    ],
  },
  {
    id: 'grid', unit: 'u2', icon: '#️⃣', title: 'Copy anything with a grid', mins: 25,
    goal: 'Copy a drawing accurately, one square at a time, and learn to draw what you see.',
    learn: ['The grid method', 'Measuring and comparing', 'The upside-down trick'],
    size: g4x3,
    guide(P) {
      P.header(7, 'Copy anything with a grid');
      const grid = (ox, labels) => {
        for (let i = 0; i <= 4; i++) { P.line(ox + i * 175, 170, ox + i * 175, 870, { w: 3 }); P.line(ox, 170 + i * 175, ox + 700, 170 + i * 175, { w: 3 }); }
        if (labels) for (let i = 0; i < 4; i++) { P.text('ABCD'[i], ox + i * 175 + 87, 160, { size: 30, align: 'center' }); P.text(String(i + 1), ox - 14, 170 + i * 175 + 98, { size: 30, align: 'right' }); }
      };
      grid(840, true);
      P.text('Copy it here, square by square', 1190, 940, { size: 32, align: 'center' });
    },
    example(g) {
      const P = pen(g);
      for (let i = 0; i <= 4; i++) { P.line(60 + i * 175, 170, 60 + i * 175, 870, { c: '#9aa0ad', w: 3 }); P.line(60, 170 + i * 175, 760, 170 + i * 175, { c: '#9aa0ad', w: 3 }); }
      for (let i = 0; i < 4; i++) { P.text('ABCD'[i], 60 + i * 175 + 87, 160, { size: 30, align: 'center', c: '#6b7080' }); P.text(String(i + 1), 46, 170 + i * 175 + 98, { size: 30, align: 'right', c: '#6b7080' }); }
      owl(g, 60, 170);
    },
    steps: [
      { t: 'Why a grid?', say: 'When we draw from memory we draw what we think things look like (eyes as almonds, a nose as an L). Real drawing means looking hard at what\'s actually there. The grid breaks a picture into small, easy pieces so you can see it properly.', do: [['✏️ Pencil', PENCIL]] },
      { t: 'One square at a time', say: 'Start with square A1 on the left. Look where the owl\'s lines cross the edges of that square (a third of the way down? near the corner?). Put a small mark at the same spots in A1 on the right, then join the marks with the same curve. Then move on to B1.' },
      { t: 'Keep comparing', say: 'Keep looking back and forth more than you look at your own line. Ask: is this curve higher or lower? Bigger or smaller? Where does it touch the grid? Work through every square.', tip: 'Zoom in to work on a square, then tap the % pill to see the whole picture again.', point: AT.zoom },
      { t: 'The upside-down trick', say: 'Stuck? Turn the page upside down with two fingers. When you can\'t recognise the owl, your brain stops guessing and you copy the real shapes. Many people draw better upside down. Tap the ⟳ pill to straighten up.' },
      { t: 'Reveal', say: 'Hide the Guide layer to see your owl without the grid, then flip the view to check it with fresh eyes. You can use this method to copy any photo: in a painting, Menu → Guides and checks → Thumbnail sheet or a grid background gives you squares.', do: [['🙈 Hide the grid', A.show('Guide', false)], ['⇋ Flip the view', A.flip()]], done: true },
    ],
  },

  /* ---------------- Unit 3 ---------------- */
  {
    id: 'values', unit: 'u3', icon: '🌗', title: 'Values: light to dark', mins: 15,
    goal: 'See and mix the steps from white to black, the most important thing in any picture.',
    learn: ['What "value" means', 'Picking greys with the colour sliders', 'The bucket fill', 'The greyscale check'],
    size: g4x3, guideOnTop: true, guideOpacity: 0.85,
    guide(P) {
      P.header(8, 'Values: light to dark');
      for (let i = 0; i < 7; i++) P.rect(70 + i * 210, 150, 190, 190, { w: 5 });
      ['white', '', '', 'middle', '', '', 'black'].forEach((s, i) => s && P.text(s, 165 + i * 210, 385, { size: 30, align: 'center' }));
      P.text('Only 3 values: light, middle and dark', 60, 560, { size: 34, bold: true });
      for (let i = 0; i < 3; i++) P.rect(70 + i * 500, 590, 460, 540, { w: 5 });
      P.line(70, 980, 530, 980, { w: 5 }); P.circle(300, 820, 120, { w: 5 });
      P.poly([[570, 1000], [800, 700], [1030, 1000]], { w: 5 }); P.line(570, 1000, 1030, 1000, { w: 5 }); P.circle(930, 690, 55, { w: 5 });
      P.rect(1190, 840, 220, 200, { w: 5 }); P.poly([[1160, 840], [1300, 720], [1440, 840]], { w: 5, close: true }); P.line(1070, 1040, 1530, 1040, { w: 5 });
    },
    example(g) {
      const P = pen(g);
      for (let i = 0; i < 7; i++) { const v = Math.round(255 - i * 255 / 6); P.rect(70 + i * 210, 420, 190, 50, { fill: `rgb(${v},${v},${v})`, c: '#9aa0ad', w: 2 }); }
      P.text('check yourself ↑', 1530, 512, { size: 26, align: 'right', c: '#6b7080' });
    },
    steps: [
      { t: 'What is value?', say: '"Value" just means how light or dark something is, ignoring its colour. It matters more than colour: a black-and-white photo still looks completely real. Get the values right and your pictures will look solid.' },
      { t: 'Pick a grey', say: 'Open the colour panel (tap the colour circle). Slide Saturation all the way to 0 to get grey, then use Brightness to choose how light or dark.', do: [['🎨 Open colours', A.colourPanel()]], point: AT.colour },
      { t: 'Fill the scale', say: 'Choose 🪣 Fill & shapes → Bucket and tap inside a box to fill it. Fill the first box white and the last black, then the middle box a grey exactly halfway. Then fill the gaps with even steps: each box a little darker than the one before.', do: [['🪣 Bucket', A.shape('bucket')], ['⬜ White', A.colour('#ffffff')], ['◼️ Middle grey', A.colour('#808080')], ['⬛ Black', A.colour('#111111')]], point: AT.shape, tip: 'Made a mistake? Undo, or just tap the box again with a different grey.' },
      { t: 'Check yourself', say: 'Compare your scale with the strip underneath. Are the steps even? Most beginners make the light end too similar and jump too fast to dark. Fix any box by filling it again.' },
      { t: 'Three-value pictures', say: 'In the three bottom boxes, fill each part with only three values: light, middle and dark. Try making the object dark on a light background in one, and light on dark in another.', tip: 'Strong contrast between light and dark is what makes something catch the eye.' },
      { t: 'The greyscale check', say: 'This button shows the whole painting in grey. Later, when you paint in colour, use it to check your values. If everything looks the same grey, add more light and dark. Tap it again (or the ◐ pill) to go back.', do: [['◐ Greyscale on / off', A.grey()]], done: true },
    ],
  },
  {
    id: 'sphere', unit: 'u3', icon: '⚪', title: 'Shading a ball', mins: 25,
    goal: 'Make a circle look like a solid ball sitting on a table.',
    learn: ['Highlight, core shadow, reflected light, cast shadow', 'Alpha lock: paint without going over the edges', 'Soft brushes', 'Multiply layers for shadows'],
    size: g4x3,
    layers: [{ name: 'Cast shadow', blend: 'multiply' }, { name: 'Ball', active: true }],
    guide(P) {
      P.header(9, 'Shading a ball');
      P.circle(720, 560, 300, { w: 5 });
      P.ellipse(930, 890, 360, 70, 0, { dash: [14, 12], w: 3 }); P.line(80, 870, 1540, 870, { w: 2, dash: [6, 10] });
      P.sun(170, 210); P.arrow(250, 290, 450, 400, { w: 4 }); P.text('light', 120, 320, { size: 32 });
      const lab = (s, tx, ty, px, py) => { P.text(s, tx, ty, { size: 32 }); P.line(tx - 10, ty - 10, px, py, { w: 2 }); P.dot(px, py, 6); };
      lab('highlight', 380, 150, 570, 400); lab('core shadow', 1100, 420, 900, 640); lab('reflected light', 1100, 560, 975, 730);
      lab('occlusion (darkest)', 1100, 1000, 760, 865); lab('cast shadow', 1180, 820, 1150, 890);
    },
    example(g) {
      const P = pen(g);
      P.rect(1260, 60, 290, 290, { c: '#9aa0ad', w: 2, fill: '#f3f1ec' }); P.text('example', 1405, 340, { size: 24, align: 'center', c: '#6b7080' });
      const sh = g.createRadialGradient(1440, 300, 10, 1440, 300, 110); sh.addColorStop(0, 'rgba(40,30,30,.5)'); sh.addColorStop(1, 'rgba(40,30,30,0)');
      g.fillStyle = sh; g.beginPath(); g.ellipse(1440, 300, 110, 22, 0, 0, TAU); g.fill();
      const b = g.createRadialGradient(1360, 155, 6, 1400, 195, 115); b.addColorStop(0, '#fff'); b.addColorStop(0.15, '#f08a7a'); b.addColorStop(0.55, '#c23a2e'); b.addColorStop(0.85, '#5c1612'); b.addColorStop(1, '#8a2a22');
      P.circle(1400, 200, 100, { fill: b, stroke: false });
    },
    steps: [
      { t: 'How light behaves', say: 'Light comes from the sun in the top-left. The side of the ball facing it is bright, with a small shiny highlight. The side facing away is in shadow. The darkest band (the core shadow) is just before the edge, because a little light bounces back off the table (reflected light). The ball also blocks light, casting a shadow on the table.', tip: 'Look at the little example in the corner, and at any round thing near you, like an orange.' },
      { t: 'Fill the ball', say: 'You\'re on the "Ball" layer. Pick a middle colour (a red, or a mid-grey) and use the Bucket to fill inside the circle.', do: [['🔴 Red + bucket', A.all(A.colour('#c8382c'), A.shape('bucket'))], ['◼️ Grey + bucket', A.all(A.colour('#8a8a8a'), A.shape('bucket'))]], point: AT.shape },
      { t: 'Turn on Alpha lock', say: 'Alpha lock means "only paint where this layer already has paint". With it on, you can shade the ball freely and never go outside the circle. Tap ◩ Alpha lock above the sliders (or press /).', do: [['◩ Alpha lock on', A.alphaOn()]], point: AT.opts },
      { t: 'Paint the shadow side', say: 'Pick the Airbrush (big and soft) and a darker version of your colour: open the colour panel and lower Brightness. Spray the shadow on the bottom-right side, away from the light. Then go a little darker for the core shadow band, leaving a thin lighter rim at the very edge.', do: [['💨 Airbrush + dark red', A.all(A.brush('airbrush', 260), A.colour('#5e1813'))], ['💨 Airbrush + dark grey', A.all(A.brush('airbrush', 260), A.colour('#3a3a3a'))]], tip: 'Build up shadows in several light passes rather than one heavy one.' },
      { t: 'Light and highlight', say: 'Now a lighter colour on the top-left, facing the sun, then a small, almost-white dot for the highlight. The Soft glow brush makes a lovely shine.', do: [['💨 Light colour', A.all(A.brush('airbrush', 200), A.colour('#f08a7a'))], ['🔆 Soft glow highlight', A.all(A.brush('glow', 70), A.colour('#fff4ea'))]] },
      { t: 'Cast shadow on its own layer', say: 'Switch to the "Cast shadow" layer (it\'s set to Multiply, which darkens whatever is under it, like a real shadow). With the airbrush and a grey, paint a shadow inside the dashed ellipse: darkest right under the ball, fading out as it gets further away.', do: [['🌑 Cast shadow layer + grey', A.all(A.layer('Cast shadow'), A.brush('airbrush', 220), A.colour('#6d6a73'))]] },
      { t: 'Step back', say: 'Hide the guide, zoom out and squint at it. Does it look like a ball sitting on something? If it floats, make the shadow right underneath darker. This is the most important exercise in shading. Everything round (heads, apples, clouds) works the same way.', do: [['🙈 Hide the guide', A.show('Guide', false)], ['⤢ Fit', A.fit()]], done: true },
    ],
  },
  {
    id: 'boxes', unit: 'u3', icon: '📦', title: 'Shading boxes and cans', mins: 20,
    goal: 'Shade flat sides and curved sides, and try shading with lines.',
    learn: ['Flat sides get one value, curved sides change gradually', 'Hatching and cross-hatching', 'The Hatching brush'],
    size: g4x3, guideOnTop: true, guideOpacity: 0.8,
    guide(P) {
      P.header(10, 'Shading boxes and cans');
      P.sun(110, 170); P.arrow(170, 220, 230, 270, { w: 3 });
      const T = [380, 250], R = [570, 350], F = [380, 450], L = [190, 350], BF = [380, 720], BL = [190, 620], BR = [570, 620];
      P.poly([T, R, F, L], { close: true, w: 5 }); P.poly([L, BL, BF, F], { w: 5 }); P.poly([F, BF, BR, R], { w: 5 });
      P.poly([BR, [710, 700], [560, 800], BF], { dash: [12, 10], w: 3 });
      P.text('top: lightest', 280, 220, { size: 28 }); P.text('left:\nmiddle', 210, 480, { size: 28 }); P.text('right:\ndarkest', 420, 530, { size: 28 });
      P.ellipse(900, 290, 150, 45, 0, { w: 5 }); P.line(750, 290, 750, 640, { w: 5 }); P.line(1050, 290, 1050, 640, { w: 5 });
      P.ellipse(900, 640, 150, 45, 0, { w: 5, a0: 0, a1: Math.PI }); P.ellipse(1080, 690, 170, 40, 0, { dash: [12, 10], w: 3, a0: -Math.PI / 2, a1: Math.PI / 2 });
      P.text('light → dark, gradually', 900, 760, { size: 28, align: 'center' });
      P.text('Hatching', 1190, 160, { size: 30, bold: true });
      for (let i = 0; i < 3; i++) P.rect(1190, 180 + i * 180, 350, 150, { w: 4 });
      P.text('lines', 1530, 220, { size: 24, align: 'right' }); P.text('cross', 1530, 400, { size: 24, align: 'right' }); P.text('dense', 1530, 580, { size: 24, align: 'right' });
      P.area(60, 830, 1480, 320, 'Your own: a box and a can, shaded', { size: 32 });
    },
    steps: [
      { t: 'Flat sides, one value each', say: 'The sun is top-left. On a box each flat side faces one way, so each side gets one flat value: the top is lightest, the left side middle, and the right side (facing away) darkest. Pick the Bucket and three greys and fill the cube\'s three sides.', do: [['🪣 Bucket', A.shape('bucket')], ['⬜ Light', A.colour('#e6e6e6')], ['◻️ Middle', A.colour('#a6a6a6')], ['◼️ Dark', A.colour('#5a5a5a')]], point: AT.shape },
      { t: 'Curved sides, gradually', say: 'A can is round, so its value changes smoothly across it. Fill the can\'s side with the middle grey, turn on ◩ Alpha lock, and use the Airbrush to darken the right side and lighten the left. Fill the top ellipse light.', do: [['◩ Alpha lock on', A.alphaOn()], ['💨 Airbrush, dark', A.all(A.brush('airbrush', 180), A.colour('#4a4a4a'))]] },
      { t: 'Cast shadows', say: 'Both objects cast a shadow away from the light (the dashed shapes). Paint them with a dark grey. The shadow is darkest where the object touches the ground.', do: [['🖌️ Paint brush, dark', A.all(A.brush('paint', 40), A.colour('#3c3c44'))]] },
      { t: 'Shading with lines', say: 'Pen-and-ink artists shade with lines. In the first box, draw rows of parallel lines with the Fine lead. In the second, add a second set crossing the first (cross-hatching), which looks darker. In the third, pack them tightly. The closer the lines, the darker it looks.', do: [['📝 Fine lead', A.all(A.brush('mech', 3), A.colour('#222228'))], ['▤ Hatching brush (the shortcut)', A.all(A.brush('hatch', 40), A.colour('#222228'))]] },
      { t: 'Your own', say: 'In the bottom box draw a box and a can of your own from your imagination, and shade them in whichever way you liked best. Then use the greyscale check and flip the view to check them.', do: [['✏️ Pencil', PENCIL], ['⇋ Flip the view', A.flip()]], done: true },
    ],
  },

  /* ---------------- Unit 4 ---------------- */
  {
    id: 'wheel', unit: 'u4', icon: '🎨', title: 'The colour wheel', mins: 20,
    goal: 'Learn how colours relate: primaries, mixes, opposites, and lighter or darker versions.',
    learn: ['Primary, secondary and tertiary colours', 'Hue, saturation and brightness', 'Tints, tones and shades', 'Complementary colours'],
    size: g4x3, guideOnTop: true, guideOpacity: 0.85,
    guide(P) {
      P.header(11, 'The colour wheel');
      const cx = 560, cy = 640, R = 420, r = 190;
      const names = ['yellow', 'yellow-orange', 'orange', 'red-orange', 'red', 'red-purple', 'purple', 'blue-purple', 'blue', 'blue-green', 'green', 'yellow-green'];
      const kind = ['P', 'T', 'S', 'T', 'P', 'T', 'S', 'T', 'P', 'T', 'S', 'T'];
      P.circle(cx, cy, R, { w: 5 }); P.circle(cx, cy, r, { w: 5 });
      for (let i = 0; i < 12; i++) {
        const a = -Math.PI / 2 + (i - 0.5) * TAU / 12, m = -Math.PI / 2 + i * TAU / 12;
        P.line(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cx + Math.cos(a) * R, cy + Math.sin(a) * R, { w: 5 });
        P.text(kind[i], cx + Math.cos(m) * 305, cy + Math.sin(m) * 305 + 14, { size: 40, bold: true, align: 'center' });
        const lx = cx + Math.cos(m) * (R + 20), ly = cy + Math.sin(m) * (R + 20) + 10;
        P.text(names[i], lx, ly + (Math.sin(m) > 0.5 ? 18 : 0), { size: 24, align: Math.cos(m) > 0.2 ? 'left' : Math.cos(m) < -0.2 ? 'right' : 'center' });
      }
      P.text('P primary · S secondary · T tertiary', cx, cy + 12, { size: 22, align: 'center' });
      P.text('One colour, 4 ways', 1150, 175, { size: 32, bold: true });
      ['pure colour', 'tint: + white', 'tone: + grey', 'shade: + black'].forEach((s, i) => { P.rect(1360, 210 + i * 200, 170, 170, { w: 5 }); P.text(s, 1340, 305 + i * 200, { size: 28, align: 'right' }); });
    },
    example(g) {
      const P = pen(g), cx = 130, cy = 140;
      WHEEL.forEach((c, i) => { const a0 = -Math.PI / 2 + (i - 0.5) * TAU / 12, a1 = a0 + TAU / 12; P.path(q => { q.arc(cx, cy, 80, a0, a1); q.arc(cx, cy, 36, a1, a0, true); }, { close: true, fill: c, stroke: false }); });
      P.text('example', cx, cy + 112, { size: 22, align: 'center', c: '#6b7080' });
    },
    steps: [
      { t: 'Three colours make the rest', say: 'Painters use red, yellow and blue as their three "primary" colours (marked P). Mix two primaries and you get a "secondary" (S): orange, green, purple. Mix a primary with the secondary next to it for a "tertiary" (T). Pick the Bucket and fill the three P segments.', do: [['🪣 Bucket', A.shape('bucket')], ['Red', A.colour(WHEEL[4])], ['Yellow', A.colour(WHEEL[0])], ['Blue', A.colour(WHEEL[8])]], point: AT.shape, tip: 'Screens mix light, not paint, so they use red, green and blue. For learning which colours go together, the painter\'s wheel is the one artists use.' },
      { t: 'The secondaries', say: 'Now fill the S segments: orange between red and yellow, green between yellow and blue, purple between blue and red.', do: [['Orange', A.colour(WHEEL[2])], ['Green', A.colour(WHEEL[10])], ['Purple', A.colour(WHEEL[6])]] },
      { t: 'Mix the tertiaries yourself', say: 'For each T segment, open the colour panel and find a colour halfway between its two neighbours, like a yellow-orange, a blue-green or a red-purple. Drag round the wheel slowly and watch the colour change.', do: [['🎨 Open colours', A.colourPanel()]], point: AT.colour },
      { t: 'Hue, saturation, brightness', say: 'In the colour panel, three sliders describe every colour. Hue is which colour (round the wheel). Saturation is how strong it is (grey to vivid). Brightness is how light or dark it is (that\'s value). Try moving each one on its own.' },
      { t: 'Tints, tones and shades', say: 'Pick one colour from your wheel (press and hold on it to pick it up, like an eyedropper) and fill "pure colour". Then fill the others with: more white (raise Brightness, lower Saturation a bit), mixed with grey (lower Saturation), and darker (lower Brightness).', tip: 'Press and hold anywhere on the painting to pick up its colour. It\'s the fastest way to reuse a colour.' },
      { t: 'Opposites attract', say: 'Colours opposite each other on the wheel are "complementary": red and green, blue and orange, yellow and purple. Side by side they make each other look brighter, which is why so many film posters are orange and blue. Use them when you want something to stand out.', done: true },
    ],
  },
  {
    id: 'mood', unit: 'u4', icon: '🌅', title: 'Warm, cool and mood', mins: 20,
    goal: 'Colour the same scene twice, once warm and once cool, and feel the difference.',
    learn: ['Warm and cool colours', 'Picking colours from a palette (eyedropper)', 'Far things are paler and bluer', 'Gradients'],
    size: g4x3, guideOnTop: true, guideOpacity: 0.85,
    layers: [{ name: 'Colours', active: true }],
    guide(P) {
      P.header(12, 'Warm, cool and mood');
      for (const [ox, title, sun] of [[60, 'Warm: sunset', 1], [820, 'Cool: night', 0]]) {
        P.text(title, ox, 150, { size: 34, bold: true });
        P.g.save(); P.g.translate(ox, 170);
        P.rect(0, 0, 720, 640, { w: 5 });
        P.circle(sun ? 470 : 520, sun ? 300 : 150, sun ? 70 : 55, { w: 5 });
        P.poly([[0, 330], [120, 270], [240, 320], [380, 240], [520, 310], [640, 260], [720, 300]], { w: 5 });
        P.line(0, 400, 720, 400, { w: 5 });
        P.path(q => { q.moveTo(0, 500); q.quadraticCurveTo(260, 410, 720, 520); }, { w: 5 });
        P.poly([[560, 470], [610, 330], [660, 470]], { w: 5, close: true });
        P.g.restore();
      }
    },
    example(g) {
      const P = pen(g);
      const chips = (ox, label, cs) => { P.text(label, ox, 870, { size: 26, c: '#6b7080' }); cs.forEach((c, i) => P.rect(ox + i * 118, 890, 100, 80, { fill: c, c: '#9aa0ad', w: 2 })); };
      chips(60, 'Sunset colours (press and hold one to pick it up)', ['#ffd27a', '#ff9a52', '#e0687a', '#a2416a', '#5c2347', '#2b1230']);
      chips(820, 'Night colours', ['#e8f0ff', '#1b2a5a', '#3f5d8e', '#2a4470', '#18294a', '#0b1424']);
    },
    steps: [
      { t: 'Warm and cool', say: 'Reds, oranges and yellows are "warm": they feel sunny, cosy and full of energy. Blues, greens and purples are "cool": calm, quiet, a bit lonely. The same drawing can feel completely different just by changing its colours.' },
      { t: 'Pick from the palette', say: 'Under each scene is a little palette. Press and hold on a colour chip to pick it up (or tap 💧 in the colour panel and then the chip). The colour circle in the toolbar changes to match.', point: AT.colour },
      { t: 'Colour the sunset', say: 'Use the Bucket to fill each area of the warm scene: sky, sun, far hills, middle ground, near hill and tree. A good rule: lightest in the sky, getting darker as things come closer to you.', do: [['🪣 Bucket', A.shape('bucket')]], point: AT.shape },
      { t: 'Colour the night', say: 'Now fill the cool scene with the night palette in the same way. Same drawing, totally different feeling.' },
      { t: 'Far away = paler and bluer', say: 'Look outside at distant hills: they look paler and bluer than close ones, because of the air in between. Painters call it "atmospheric perspective". Did your far hills come out lighter than the near hill? Use the greyscale check to see.', do: [['◐ Greyscale on / off', A.grey()]] },
      { t: 'Bonus: a gradient sky', say: 'Real skies fade. Pick 🪄 Magic wand in Select and tap the sunset sky to select it. Then choose Fill & shapes → Gradient, pick a light orange and drag from the horizon upwards: it fades from your colour to see-through, over the sky colour you filled. Tap ✕ Deselect when done.', do: [['🪄 Magic wand', A.select('wand')], ['🌈 Gradient', A.all(A.shape('gradient'), A.colour('#ffd27a'))]], point: AT.select, done: true },
    ],
  },
  {
    id: 'inking', unit: 'u4', icon: '🍄', title: 'Line art and flat colour', mins: 30,
    goal: 'Do the classic digital workflow: sketch → ink → flat colours → shading.',
    learn: ['Inking over a sketch', 'Closing gaps so the bucket works', 'Colours under the line art', 'Shading with Alpha lock'],
    size: g4x3, guideName: 'Sketch', guideOpacity: 0.5,
    layers: [{ name: 'Colours' }, { name: 'Ink', active: true }],
    peek(g) { mushroom(g, { colours: true }); },
    guide(P) { P.header(13, 'Line art and flat colour'); P.sun(1450, 170); P.text('light', 1450, 270, { size: 30, align: 'center' }); mushroom(P.g, { sketch: true }); },
    steps: [
      { t: 'The pro workflow', say: 'Almost every comic, cartoon and game artist works in layers: a rough sketch, clean "ink" lines on top, flat colours underneath the ink, then shading. The blue sketch is done for you. Want to see where you\'re heading? Turn on "Example (peek)" in Layers for a moment.', do: [['👁 Peek at the example', A.show('Example (peek)', true)], ['🙈 Hide it', A.show('Example (peek)', false)]], point: AT.layers },
      { t: 'Ink the outlines', say: 'On the "Ink" layer, trace the sketch with the Ink pen in smooth, confident strokes. Turn the page with two fingers so each curve goes in your comfortable direction. Make sure every shape is fully closed, with no gaps.', do: [['🖋️ Ink pen', A.all(A.layer('Ink'), A.brush('ink', 9), A.colour('#1d1d22'))]], tip: 'The bucket pours through gaps like water, so closed shapes matter.' },
      { t: 'Hide the sketch', say: 'Hide the "Sketch" layer. Check your line art for gaps and fix them. Line weight from lesson 4 helps here: a thicker line round the outside makes it pop.', do: [['🙈 Hide the sketch', A.show('Sketch', false)]] },
      { t: 'Flat colours underneath', say: 'Switch to the "Colours" layer, which sits under the Ink. Use the Bucket to fill each area: a red cap, cream stem and spots, green grass. Because colours are under the ink, the lines stay crisp on top.', do: [['🎨 Colours layer + bucket', A.all(A.layer('Colours'), A.shape('bucket'))], ['Red', A.colour('#e2483d')], ['Cream', A.colour('#f4e3c3')], ['Green', A.colour('#79b85a')]], tip: 'Tiny white specks left at the edges? Fill again, or dab them with a small brush.' },
      { t: 'Shade inside the colours', say: 'Stay on "Colours" and turn on ◩ Alpha lock. Pick a darker version of each colour and paint shadows on the side away from the light (bottom-right of the cap, the right of the stem, under the cap). Alpha lock keeps it all inside your colours.', do: [['◩ Alpha lock on', A.alphaOn()], ['🖌️ Paint brush, dark red', A.all(A.brush('paint', 50), A.colour('#9c2a35'))], ['🖌️ Shadow for the stem', A.all(A.brush('paint', 40), A.colour('#cdb08e'))]] },
      { t: 'Shine and cheeks', say: 'Add a soft highlight on the top-left of the cap with Soft glow, and two pink cheeks with the Airbrush. Then compare with the peek layer, and give your mushroom friend a name.', do: [['🔆 Soft glow', A.all(A.brush('glow', 120), A.colour('#fff1e6'))], ['💨 Pink cheeks', A.all(A.brush('airbrush', 60), A.colour('#ff8a8a'))]], done: true },
    ],
  },

  /* ---------------- Unit 5 ---------------- */
  {
    id: 'perspective', unit: 'u5', icon: '🛣️', title: 'Perspective: down the road', mins: 25,
    goal: 'Make a flat page look deep: things shrink and lines meet as they go away.',
    learn: ['The horizon and your eye level', 'The vanishing point', 'Studio Art\'s perspective guide that your lines snap to'],
    size: g4x3,
    guide(P) {
      P.header(14, 'Perspective: down the road');
      const vx = 800, vy = 540;
      P.line(0, vy, 1600, vy, { w: 4 }); P.text('horizon = your eye level', 40, vy - 18, { size: 30 });
      P.dot(vx, vy, 12); P.text('vanishing point', vx, vy - 26, { size: 28, align: 'center' });
      P.line(520, 1200, vx, vy, { w: 4 }); P.line(1080, 1200, vx, vy, { w: 4 }); P.line(800, 1200, vx, vy, { w: 3, dash: [30, 26] });
      P.line(380, 1150, 380, 650, { w: 6 }); P.line(380, 650, vx, vy, { w: 2, dash: [10, 10] }); P.line(380, 1150, vx, vy, { w: 2, dash: [10, 10] });
      P.text('more poles: keep\nthem between these', 90, 1000, { size: 26 });
      P.rect(1180, 600, 260, 400, { w: 5 });
      const at = (y0, x) => y0 + (vy - y0) * (1180 - x) / (1180 - vx);
      P.line(1180, 600, 1020, at(600, 1020), { w: 5 }); P.line(1180, 1000, 1020, at(1000, 1020), { w: 5 }); P.line(1020, at(600, 1020), 1020, at(1000, 1020), { w: 5 });
      P.line(1020, at(600, 1020), vx, vy, { w: 2, dash: [10, 10] }); P.line(1020, at(1000, 1020), vx, vy, { w: 2, dash: [10, 10] });
      P.text('front: a flat rectangle\nsides: go to the point', 1180, 1060, { size: 26 });
    },
    steps: [
      { t: 'Why roads get thinner', say: 'Stand in a long straight road and the sides seem to meet in the distance. They don\'t really, of course, but things look smaller the further away they are. The spot where they meet is the "vanishing point". It always sits on the horizon, which is at the height of your eyes.' },
      { t: 'Turn on the perspective guide', say: 'This button turns on Studio Art\'s 1-point perspective guide: orange lines fan out from a vanishing point, and your strokes snap onto them. Its point starts in the same place as the blue one.', do: [['📏 1-point perspective on', A.persp('one')]], tip: 'You can turn it on in any painting: Menu → Guides and checks → Perspective.' },
      { t: 'Telephone poles', say: 'With the pencil, add more poles down the road between the two dashed lines, each one shorter and closer to the next as they get further away. Vertical lines stay straight up and down: the guide snaps them.', do: [['✏️ Pencil', PENCIL]] },
      { t: 'Buildings', say: 'The building on the right shows the rule: its front faces you, so it\'s a normal flat rectangle. Its side edges head off to the vanishing point. Draw two more buildings: a rectangle for the front, then lines from its corners towards the point, and a vertical line to end the side.' },
      { t: 'Freehand details', say: 'Tap 📏 above the sliders to switch snapping off and add details freehand: windows (their tops and bottoms also go towards the point), a fence, clouds, a person (their head sits on the horizon if they\'re your height). Turn the guide off when you\'re done.', do: [['📏 Perspective off', A.persp(null)]], point: AT.opts, done: true },
    ],
  },
  {
    id: 'thumbs', unit: 'u5', icon: '🔲', title: 'Plan a picture: thumbnails', mins: 20,
    goal: 'Try lots of ideas fast and learn where to put things so a picture looks good.',
    learn: ['Thumbnail sketches', 'The rule of thirds', 'Big shapes and three values'],
    size: g4x3,
    guide(P) {
      P.header(15, 'Plan a picture: thumbnails');
      const caps = ['1  Low horizon, big sky', '2  High horizon, lots of land', '3  A tree on a third line', '4  Tiny figure, huge space', '5  A path leading in', '6  Your own idea'];
      for (let i = 0; i < 6; i++) {
        const x = 70 + (i % 3) * 500, y = 150 + Math.floor(i / 3) * 500;
        P.rect(x, y, 460, 345, { w: 4 });
        for (const k of [1, 2]) { P.line(x + 460 * k / 3, y, x + 460 * k / 3, y + 345, { w: 2, dash: [6, 10], c: '#8fb0e6' }); P.line(x, y + 345 * k / 3, x + 460, y + 345 * k / 3, { w: 2, dash: [6, 10], c: '#8fb0e6' }); }
        P.text(caps[i], x, y + 395, { size: 30 });
      }
    },
    steps: [
      { t: 'Think small first', say: 'Before a big picture, artists do "thumbnails": tiny, quick sketches (a minute or two each) to try out ideas. They\'re small so you can\'t fuss over details, only the big shapes. Bad ones cost nothing.' },
      { t: 'The rule of thirds', say: 'The dotted lines split each box into thirds. Things placed on those lines, or where they cross, usually look better than things plonked in the middle. Put your horizon on a third line, not across the centre.', tip: 'Every painting has this guide: Menu → Guides and checks → Composition → Thirds. It only shows on screen.' },
      { t: 'Fill the boxes', say: 'Use a big Marker and just three greys (light, middle, dark). Follow each caption, and spend no more than two minutes on each box. Blobs and shapes only, no outlines or details.', do: [['🖍️ Marker, light grey', A.all(A.brush('marker', 40), A.colour('#bdbdbd'))], ['Middle grey', A.colour('#7a7a7a')], ['Dark grey', A.colour('#333338')]], tip: 'The marker is see-through, so going over it again makes it darker. That\'s handy for values.' },
      { t: 'Squint and choose', say: 'Turn on the Squint check (it blurs the view, like squinting) and look at all six. Which reads most clearly? Which do you like best? That\'s the one you\'d paint big. Turn squint off when done.', do: [['◌ Squint on / off', ed => ed.setChecks(false, !ed.checks.squint)]] },
      { t: 'Use it for real', say: 'Whenever you start a new picture, try Menu → Thumbnail sheet: it fills a page with little boxes, and "Paint one big" turns your favourite into a new painting. Next up: a face, then your first finished painting.', done: true },
    ],
  },
  {
    id: 'face', unit: 'u5', icon: '🙂', title: 'A face, step by step', mins: 25,
    goal: 'Draw a face with everything in the right place, using simple measurements.',
    learn: ['Where the eyes, nose, mouth and ears really go', 'Symmetry mirror drawing', 'Drawing from memory'],
    size: [1200, 1500],
    layers: [{ name: 'Your drawing', active: true }, { name: 'From memory' }],
    guide(P) {
      P.text('Lesson 16 · A face', 40, 72, { size: 40, bold: true });
      const cx = 600, top = 290, chin = 1180, eye = 735, nose = 958, mouth = 1032;
      P.circle(cx, 620, 330, { dash: [14, 12] });
      P.path(q => { q.moveTo(285, 780); q.quadraticCurveTo(330, 1100, cx, chin); q.quadraticCurveTo(870, 1100, 915, 780); }, { w: 4 });
      P.line(cx, 250, cx, 1220, { w: 2, dash: [10, 10] });
      P.line(270, eye, 930, eye, { w: 3 }); P.line(470, nose, 730, nose, { w: 3 }); P.line(500, mouth, 700, mouth, { w: 3 });
      for (let i = 0; i <= 5; i++) P.line(290 + i * 124, eye - 14, 290 + i * 124, eye + 14, { w: 3 });
      for (const ex of [476, 724]) P.path(q => { q.moveTo(ex - 60, eye); q.quadraticCurveTo(ex, eye - 40, ex + 60, eye); q.quadraticCurveTo(ex, eye + 30, ex - 60, eye); }, { dash: [8, 8], w: 3 });
      for (const s of [-1, 1]) P.path(q => { const x = cx + s * 310; q.moveTo(x, 700); q.quadraticCurveTo(x + s * 70, 760, x + s * 10, nose); }, { dash: [8, 8], w: 3 });
      P.line(470, 1110, 450, 1480, { w: 3 }); P.line(730, 1110, 750, 1480, { w: 3 });
      P.text('5 eyes wide', cx, eye - 30, { size: 28, align: 'center' });
      const lab = (s, y) => P.text(s, 950, y + 10, { size: 30 });
      lab('top of head', top); lab('eyes: halfway!', eye); lab('nose', nose); lab('mouth', mouth); lab('chin', chin);
      P.text('ears: eyes\nto nose', 30, 850, { size: 28 });
    },
    steps: [
      { t: 'Faces follow rules', say: 'Faces vary, but the layout is nearly always the same. The blue guide shows it. The big surprise for most people: the eyes are halfway down the whole head, not near the top. The top of the head is mostly skull and hair.' },
      { t: 'Turn on the mirror', say: 'This face sits in the middle of the page, so the Symmetry mirror can help: everything you draw on one side appears on the other. Turn it on (left–right).', do: [['🪞 Mirror left–right', A.sym('vertical')], ['✏️ Pencil', PENCIL]] },
      { t: 'Head and jaw', say: 'Trace the head: the big circle is the skull, and the jaw curves down to the chin. Draw one side and the mirror does the other.' },
      { t: 'Eyes', say: 'The head is about five eyes wide at the eye line, with one eye\'s width between the two eyes (see the little ticks). Draw the eyes as almond shapes on the line, with a circle inside for the iris touching the top lid.', tip: 'The iris is partly hidden under the top eyelid. A full circle showing makes a face look startled.' },
      { t: 'Nose, mouth and ears', say: 'The bottom of the nose is halfway between the eyes and the chin. The mouth is about a third of the way down from the nose to the chin. Ears fit between the eye line and the nose line. Add eyebrows a little above the eyes, and a neck that\'s wider than you\'d expect.' },
      { t: 'Hair', say: 'Turn the mirror off (real hair isn\'t symmetrical). Hair sits on top of the skull circle, not on the line itself, so give it some height. Draw it as big shapes and clumps rather than single strands.', do: [['🪞 Mirror off', A.sym('off')]] },
      { t: 'From memory', say: 'Switch to the "From memory" layer, hide the guide and "Your drawing", and draw a face from memory using the rules: eyes halfway, five eyes wide, nose halfway down, mouth a third. Then show the guide and compare. Repeat this every few days and it will stick.', do: [['🧠 Memory layer, hide the rest', A.all(A.layer('From memory'), A.show('Guide', false), A.show('Your drawing', false), A.sym('off'))], ['👁 Show the guide', A.show('Guide', true)]], done: true },
    ],
  },
  {
    id: 'sunset', unit: 'u5', icon: '🏞️', title: 'Your first painting: a sunset', mins: 45,
    goal: 'Use everything you\'ve learned to paint a whole picture, from sky to signature.',
    learn: ['Painting back to front on layers', 'Selections as masking tape', 'Texture brushes: leaves and grass', 'Checking and exporting your painting'],
    size: g4x3, guideOnTop: true, guideOpacity: 0.55,
    layers: [{ name: 'Sky', active: true }, { name: 'Mountains' }, { name: 'Lake and land' }, { name: 'Trees and details' }],
    peek: sunsetExample,
    guide(P) {
      P.header(17, 'Your first painting');
      for (const k of [1, 2]) { P.line(1600 * k / 3, 100, 1600 * k / 3, 1200, { w: 2, dash: [6, 12], c: '#8fb0e6' }); P.line(0, 1200 * k / 3, 1600, 1200 * k / 3, { w: 2, dash: [6, 12], c: '#8fb0e6' }); }
      P.circle(1067, 700, 75, { w: 4 });
      P.poly(FAR.slice(1, -1), { w: 4 }); P.poly(NEAR_L.slice(1), { w: 4 }); P.poly(NEAR_R.slice(0, -1), { w: 4 });
      P.line(0, 800, 1600, 800, { w: 4 }); P.poly(GROUND, { w: 4 });
      for (const t of TREES) P.poly(t, { w: 4, close: true });
      P.text('sky', 120, 260, { size: 34 }); P.text('far mountains: paler', 560, 620, { size: 28 }); P.text('near hills: darker', 1260, 770, { size: 28 });
      P.text('lake: reflects the sky', 560, 900, { size: 28 }); P.text('dark land, trees and grass', 760, 1100, { size: 28 }); P.text('sun on a third', 1150, 610, { size: 28 });
    },
    steps: [
      { t: 'Back to front', say: 'Painters work from the back of the scene to the front: sky first, then mountains, then the nearest things. Each part has its own layer here, so you can redo one without spoiling the others. The guide sits on top so you can always see the shapes. You can peek at an example in Layers ("Example (peek)").', do: [['👁 Peek at the example', A.show('Example (peek)', true)], ['🙈 Hide it', A.show('Example (peek)', false)]] },
      { t: 'The sky', say: 'On "Sky": Bucket-fill the whole page with a deep purple (on this empty layer it fills everything). Then pick Gradient and an orange, and drag from the horizon line up to the middle of the sky: orange fades into purple. Add a second, pink gradient if you like.', do: [['🟣 Purple + bucket', A.all(A.layer('Sky'), A.colour('#2c1b4f'), A.shape('bucket'))], ['🌈 Orange gradient', A.all(A.colour('#ffb45e'), A.shape('gradient'))], ['🌈 Pink gradient', A.all(A.colour('#c2477a'), A.shape('gradient'))]], point: AT.shape },
      { t: 'The sun', say: 'Still on "Sky": Fill & shapes → Ellipse with ■ Filled, and drag a pale yellow sun over the blue circle (hold Shift or turn on 🧲 Snap for a perfect circle). Then spray a big Soft glow around it.', do: [['◯ Filled ellipse, pale yellow', A.all(A.colour('#fff3c4'), A.shape('ellipse', true))], ['🔆 Soft glow', A.all(A.brush('glow', 300), A.colour('#ffe0a0'))]] },
      { t: 'Selections are masking tape', say: 'On "Mountains": pick Select → ⬠ Polygon and tap round the far mountain shape, point by point, following the blue line, down to the horizon. Tap the first point to close it. Now any painting stays inside the selection, like masking tape.', do: [['⬠ Polygon select on Mountains', A.all(A.layer('Mountains'), A.select('poly'))]], point: AT.select },
      { t: 'Paint the mountains', say: 'With the big Gouache brush and a pale, dusty purple, paint inside the selection. Far things are paler, remember. Tap ✕ Deselect, then select the near hills the same way and paint them a darker purple.', do: [['🎨 Gouache, pale purple', A.all(A.brush('gouache', 140), A.colour('#a56489'))], ['🎨 Darker purple', A.all(A.brush('gouache', 140), A.colour('#5b2f5e'))]] },
      { t: 'Lake and land', say: 'On "Lake and land": select the lake with the Rectangle select (from the horizon down past the shore) and drag an orange-to-see-through gradient down from the horizon. The lake reflects the sky. Add a few short pale-yellow strokes under the sun for its reflection. Then paint the land below the shore line almost black.', do: [['▭ Rectangle select', A.all(A.layer('Lake and land'), A.select('rect'))], ['🌈 Orange gradient', A.all(A.colour('#f2a25f'), A.shape('gradient'))], ['🖌️ Paint, dark land', A.all(A.brush('paint', 80), A.colour('#1f1229'))]] },
      { t: 'Trees and grass', say: 'On "Trees and details": paint the two pine trees as dark silhouettes (zig-zag the edges so they look like branches). Then try the Grass brush along the bottom, and the Leaves brush for bushes.', do: [['🖌️ Paint, near black', A.all(A.layer('Trees and details'), A.brush('paint', 30), A.colour('#130a1a'))], ['🌱 Grass', A.all(A.brush('grass', 60), A.colour('#1a0f22'))], ['🍃 Leaves', A.all(A.brush('foliage', 45), A.colour('#2a1834'))]] },
      { t: 'Check it like a pro', say: 'Hide the guide. Then flip the view and use the greyscale check: is the sky the lightest part, and is it darkest at the front? Fix anything that bugs you, and add a few birds as tiny "v" shapes if you like.', do: [['🙈 Hide the guide', A.show('Guide', false)], ['⇋ Flip', A.flip()], ['◐ Greyscale', A.grey()]] },
      { t: 'Sign it and save it', say: 'Sign your painting in a corner: you made this! Then tap ⤓ Export at the top to save it as a picture to share or print. Menu → Timelapse even replays the whole painting being made as a video. You\'ve finished Art School. Keep going with the handbook\'s drawing ideas, a little every day.', do: [['🖋️ Pen for signing', A.all(A.brush('ink', 6), A.colour('#fff3c4'))]], point: AT.export, done: true },
    ],
  },
];


export const lessonById = id => LESSONS.find(l => l.id === id) || null;
export const lessonNumber = l => LESSONS.indexOf(l) + 1;

/* ------------------------------------------------------------------ the warm-up (different every day) */

function rand(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function warmupLesson(seed = Math.floor(Date.now() / 86400000)) {
  const R = rand(seed * 7919 + 13);
  return {
    id: 'warmup', unit: null, icon: '🔥', title: 'Warm-up', mins: 5, seed,
    goal: 'Five minutes of lines, ellipses and circles to loosen up before you draw. Different every day.',
    learn: ['Loose, confident marks'],
    size: g4x3,
    guide(P) {
      P.header(0, 'Warm-up · 5 minutes');
      P.area(60, 110, 760, 1030, 'Lines'); P.area(860, 110, 680, 500, 'Ellipses'); P.area(860, 650, 680, 490, 'Circles');
      for (let i = 0; i < 9; i++) {
        const x1 = 110 + R() * 260, y1 = 200 + i * 105 + R() * 30, x2 = 460 + R() * 310, y2 = 200 + R() * 900;
        P.dot(x1, y1, 10).ring(x2, Math.min(1110, Math.max(190, y2)), 12);
      }
      for (let i = 0; i < 4; i++) { const x = 960 + (i % 2) * 320 + 60, y = 260 + Math.floor(i / 2) * 190, rx = 90 + R() * 50, ry = 18 + R() * 60, rot = (R() - 0.5) * 1.2; P.ellipse(x, y, rx, ry, rot, { dash: [12, 10] }); }
      for (let i = 0; i < 3; i++) { const x = 920 + i * 205, s = 150; P.rect(x, 760, s, s, { w: 3 }); P.text('freehand', x + s / 2, 960, { size: 24, align: 'center' }); }
    },
    steps: [
      { t: 'Lines', say: 'Join each solid dot to a ring in one quick stroke. Ghost the motion first, then commit. Do each one twice.', do: [['🖊️ Fineliner', A.all(A.brush('fineliner', 5), A.colour('#2b2b33'))]] },
      { t: 'Ellipses', say: 'Trace each dashed ellipse three times round in one smooth go, then draw a few of your own in the gaps.' },
      { t: 'Circles', say: 'Draw a circle inside each square, then fill the space with more circles of all sizes. That\'s you warmed up: now draw something you enjoy.', done: true },
    ],
  };
}

/* ------------------------------------------------------------------ making a lesson painting */

/** Build the painting for a lesson: guide layer (locked), example layers, and empty layers to draw on. */
export async function buildLessonPainting(lesson) {
  const [w, hh] = lesson.size || g4x3;
  const n = lesson.id === 'warmup' ? 0 : lessonNumber(lesson);
  const name = lesson.id === 'warmup' ? `Warm-up · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : `Lesson ${n} · ${lesson.title}`;
  const p = newPainting({ name, w, h: hh, paper: '#ffffff' });
  const draw = async fn => { const c = document.createElement('canvas'); c.width = w; c.height = hh; fn(c.getContext('2d')); return canvasToBlob(c); };
  const guide = newLayer(lesson.guideName || 'Guide', { locked: true, opacity: lesson.guideOpacity ?? 0.6, data: await draw(g => lesson.guide(pen(g))) });
  const below = [], above = [];
  if (lesson.example) below.push(newLayer('Example', { locked: true, data: await draw(lesson.example) }));
  const own = (lesson.layers || [{ name: 'Your drawing', active: true }]).map(o => ({ o, l: newLayer(o.name, { blend: o.blend || 'source-over' }) }));
  const peek = lesson.peek ? newLayer('Example (peek)', { locked: true, visible: false, data: await draw(lesson.peek) }) : null;
  // Drawing lessons: guide under your lines (like blue pencil under ink). Colouring lessons: guide on top so fills never hide it.
  if (lesson.guideOnTop) p.layers = [...below, ...own.map(x => x.l), ...(peek ? [peek] : []), guide];
  else p.layers = [guide, ...below, ...own.map(x => x.l), ...(peek ? [peek] : [])];
  p.active = (own.find(x => x.o.active) || own[0]).l.id;
  return p;
}

/* ------------------------------------------------------------------ progress */

export function progress(settings) {
  const done = settings.get('course', {}).done || {};
  const n = LESSONS.filter(l => done[l.id]).length;
  const next = LESSONS.find(l => !done[l.id]) || null;
  return { done, n, total: LESSONS.length, next };
}
function setDone(settings, id, on) {
  const c = settings.get('course', {}); c.done = c.done || {};
  if (on) c.done[id] = Date.now(); else delete c.done[id];
  settings.set('course', c);
}
const links = settings => settings.get('lessons', {});
export function lessonLink(settings, pid) {
  const l = links(settings)[pid];
  if (!l) return null;
  if (l.id === 'practice') { const pl = practiceLesson(l, settings, pid); return pl ? { lesson: pl, step: Math.min(l.step || 0, pl.steps.length - 1), small: !!l.small } : null; }
  const lesson = l.id === 'warmup' ? warmupLesson(l.seed) : lessonById(l.id);
  return lesson ? { lesson, step: Math.min(l.step || 0, lesson.steps.length - 1), small: !!l.small } : null;
}
function saveLink(settings, pid, patch) {
  const all = links(settings); all[pid] = { ...(all[pid] || {}), ...patch }; settings.set('lessons', all);
}

/** Start a lesson: offer to continue an earlier attempt, otherwise make a fresh lesson painting and open it. */
export async function startLesson(lesson, { settings, open, fresh = false }) {
  if (!fresh && lesson.id !== 'warmup') {
    const ids = new Set((await listPaintings()).map(m => m.id));
    const mine = Object.entries(links(settings)).filter(([pid, l]) => l.id === lesson.id && ids.has(pid));
    if (mine.length) {
      const [pid] = mine[mine.length - 1];
      const pick = await new Promise(resolve => {
        let answered = false;
        const ask = sheet({ title: `Lesson ${lessonNumber(lesson)}: ${lesson.title}`, onClose: () => { if (!answered) resolve(null); } });
        const say = v => { answered = true; ask.close(); resolve(v); };
        ask.body.append(h('p', {}, 'You\'ve started this lesson before. Carry on with that painting, or start again on a fresh page? (The old one stays in your paintings.)'),
          h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => say('fresh') }, 'Fresh page'), h('button', { class: 'btn', onclick: () => say('carry') }, 'Carry on')));
      });
      if (!pick) return;
      if (pick === 'carry') return open(pid);
    }
  }
  const p = await buildLessonPainting(lesson);
  await savePainting(p, null);
  saveLink(settings, p.id, { id: lesson.id, step: 0, small: false, ...(lesson.seed != null ? { seed: lesson.seed } : {}) });
  return open(p.id);
}

/** Forget links to paintings that have been deleted. */
export function pruneLinks(settings, existingIds) {
  const all = links(settings), ids = new Set(existingIds); let changed = false;
  for (const pid of Object.keys(all)) if (!ids.has(pid)) { delete all[pid]; changed = true; }
  if (changed) settings.set('lessons', all);
}

/* ------------------------------------------------------------------ the coach card inside the painting */

export function mountCoach(ed, { lesson, step = 0, small = false }, opts) {
  const { settings, open, onSchool } = opts;
  const pid = ed.doc.id, total = lesson.steps.length;
  let i = step, collapsed = small, glowTimer = 0;
  const el = h('section', { class: 'coach', 'aria-label': 'Lesson guide' });
  const isLesson = lesson.id !== 'warmup' && !lesson.practice;
  const label = lesson.label ? lesson.label : isLesson ? `Lesson ${lessonNumber(lesson)} · ${lesson.title}` : '🔥 Warm-up';

  function glow(sel) {
    document.querySelectorAll('.coach-glow').forEach(x => x.classList.remove('coach-glow'));
    clearTimeout(glowTimer);
    const t = sel && document.querySelector(sel);
    if (!t || t.offsetParent === null) return;
    t.classList.add('coach-glow');
    glowTimer = setTimeout(() => t.classList.remove('coach-glow'), 4200);
  }
  function finish() {
    if (lesson.finish) return lesson.finish({ ...opts, ed, collapse: () => { collapsed = true; render(); } });
    if (isLesson) setDone(settings, lesson.id, true);
    const pr = progress(settings);
    const nextL = isLesson ? LESSONS[lessonNumber(lesson)] : null;
    const s = sheet({ title: isLesson ? 'Lesson complete! 🎉' : 'Warmed up! 🔥' });
    s.body.append(
      h('p', { class: 'coach-cheer' }, isLesson ? `You finished "${lesson.title}". ${pr.n} of ${pr.total} lessons done.` : 'Nice work. Loose hands draw better lines.'),
      isLesson ? h('div', { class: 'course-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': pr.total, 'aria-valuenow': pr.n }, h('span', { style: { width: (100 * pr.n / pr.total) + '%' } })) : null,
      h('p', { class: 'hint' }, 'Your work is saved in your paintings. Doing a lesson a second time, a few days later, is one of the best ways to improve.'),
      h('div', { class: 'grid two' },
        nextL ? tileBtn(nextL.icon, `Next: ${nextL.title}`, async () => { s.close(); await ed.save(); startLesson(nextL, { settings, open }); }) : null,
        tileBtn('🎓', 'Art School', async () => { s.close(); await ed.save(); onSchool(); }),
        tileBtn('🖌️', 'Keep drawing here', () => { s.close(); collapsed = true; render(); })));
  }
  function render() {
    const st = lesson.steps[i];
    saveLink(settings, pid, { step: i, small: collapsed });
    el.classList.toggle('small', collapsed);
    const head = h('button', { class: 'coach-head', 'aria-expanded': String(!collapsed), onclick: () => { collapsed = !collapsed; render(); } },
      h('span', { class: 'coach-title' }, lesson.practice ? '' : '🎓 ', collapsed ? `Step ${i + 1} of ${total}` : label),
      h('span', { class: 'coach-count' }, collapsed ? st.t : `${i + 1} / ${total}`), h('span', { class: 'caret' }, collapsed ? '▴' : '▾'));
    if (collapsed) { el.replaceChildren(head); return; }
    const dots = h('div', { class: 'coach-dots', 'aria-hidden': 'true' }, ...lesson.steps.map((_, k) => h('span', { class: k === i ? 'on' : k < i ? 'past' : '' })));
    el.replaceChildren(head,
      h('div', { class: 'coach-body' },
        h('h3', {}, st.t),
        h('p', {}, st.say),
        st.tip ? h('p', { class: 'coach-tip' }, '💡 ', st.tip) : null,
        st.do || st.point ? h('div', { class: 'coach-do' },
          ...(st.do || []).map(([lbl, fn]) => h('button', { class: 'chip', onclick: () => { try { fn(ed); } catch (e) { console.error(e); toast('That didn\'t work here: ' + (e.message || e), { type: 'warn' }); } } }, lbl)),
          st.point ? h('button', { class: 'chip ghost', onclick: () => glow(st.point) }, '👀 Show me where') : null) : null),
      h('div', { class: 'coach-nav' },
        h('button', { class: 'btn ghost small', disabled: i === 0, onclick: () => { i--; render(); glow(lesson.steps[i].point); } }, '◂ Back'),
        dots,
        st.done || i === total - 1
          ? h('button', { class: 'btn small coach-finish', onclick: finish }, '✓ Finish')
          : h('button', { class: 'btn small', onclick: () => { i++; render(); glow(lesson.steps[i].point); } }, 'Next ▸')));
  }
  render();
  ed.host.append(el);
  // On a phone the card covers much of the page: tuck it away as soon as you start drawing (tap it to bring it back).
  const view = ed.host.querySelector('.art-view');
  if (view) view.addEventListener('pointerdown', () => { if (!collapsed && ed.host.clientWidth < 700) { collapsed = true; render(); } });
  setTimeout(() => glow(lesson.steps[i].point), 400);
  return { el, get step() { return i; }, go(k) { i = Math.max(0, Math.min(total - 1, k)); render(); }, finish };
}

/* ------------------------------------------------------------------ Art School screen */

export function openSchool({ settings, open }) {
  const s = sheet({ title: '🎓 Art School', wide: true, className: 'school-sheet' });
  const render = () => {
    const pr = progress(settings);
    const nextBtn = pr.next
      ? h('button', { class: 'primary-btn', onclick: () => { s.close(); startLesson(pr.next, { settings, open }); } },
          h('span', { class: 'pico' }, pr.next.icon), h('span', {}, h('b', {}, pr.n ? 'Continue' : 'Start here'), h('small', {}, `Lesson ${lessonNumber(pr.next)}: ${pr.next.title} · about ${pr.next.mins} min`)))
      : h('button', { class: 'primary-btn', onclick: () => openHandbook('ideas') }, h('span', { class: 'pico' }, '🏆'), h('span', {}, h('b', {}, 'Course complete!'), h('small', {}, 'See the drawing ideas to keep going')));
    s.body.replaceChildren(
      h('p', { class: 'school-intro' }, 'A step-by-step drawing course for complete beginners. Each lesson opens a practice page with a faint blue guide, and a coach card that tells you exactly what to do and picks the right tools for you. About 15–30 minutes each. Go in order: each lesson builds on the last.'),
      h('div', { class: 'course-progress' }, h('span', {}, `${pr.n} of ${pr.total} lessons done`),
        h('div', { class: 'course-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': pr.total, 'aria-valuenow': pr.n }, h('span', { style: { width: (100 * pr.n / pr.total) + '%' } }))),
      nextBtn,
      h('div', { class: 'grid school-tiles' },
        tileBtn('📖', 'Handbook', () => openHandbook()),
        tileBtn('🔥', '5-min warm-up', () => { s.close(); startLesson(warmupLesson(), { settings, open }); }),
        tileBtn('💡', 'Today\'s idea', () => openIdea())),
      ...UNITS.map((u, ui) => h('section', { class: 'unit' },
        h('h3', {}, `${u.icon} Unit ${ui + 1} · ${u.title}`), h('p', { class: 'hint' }, u.blurb),
        h('div', { class: 'lesson-list' }, ...LESSONS.filter(l => l.unit === u.id).map(l => {
          const d = !!pr.done[l.id];
          return h('button', { class: 'lesson-row' + (d ? ' done' : '') + (pr.next === l ? ' next' : ''), onclick: () => lessonSheet(l) },
            h('span', { class: 'lr-ico' }, l.icon),
            h('span', { class: 'lr-text' }, h('b', {}, `${lessonNumber(l)}. ${l.title}`), h('small', {}, `${l.goal}`)),
            h('span', { class: 'lr-state', 'aria-label': d ? 'Done' : '' }, d ? '✓' : `${l.mins} min`));
        })))));
  };
  const lessonSheet = l => {
    const pr = progress(settings), d = !!pr.done[l.id];
    const ls = sheet({ title: `Lesson ${lessonNumber(l)}` });
    ls.body.append(
      h('div', { class: 'lesson-hero' }, h('span', { class: 'lr-ico big' }, l.icon), h('div', {}, h('h3', {}, l.title), h('p', {}, l.goal))),
      h('h4', {}, 'You\'ll learn'), h('ul', { class: 'learn-list' }, ...l.learn.map(x => h('li', {}, x))),
      h('p', { class: 'hint' }, `${l.steps.length} steps · about ${l.mins} minutes`),
      h('div', { class: 'btn-row left' },
        h('button', { class: 'btn', onclick: () => { ls.close(); s.close(); startLesson(l, { settings, open }); } }, '▶ Start lesson'),
        h('button', { class: 'btn ghost', onclick: () => { setDone(settings, l.id, !d); ls.close(); render(); } }, d ? 'Mark as not done' : 'Mark as done')));
  };
  render();
  return s;
}

/* ------------------------------------------------------------------ handbook */

const IDEAS = [
  'Your favourite mug, from three different angles', 'Your shoe (it\'s a box with curves)', 'A piece of fruit, shaded like the ball',
  'Your hand, resting on the table', 'A set of keys', 'The view from your window, with perspective', 'A plant or a houseplant leaf',
  'A cartoon version of your pet or a favourite animal, using simple shapes', 'Your kettle or toaster', 'A chair (look at the gaps between the legs)',
  'A tree outside, as big shapes first', 'A bottle and a glass (ellipses!)', 'Your car, or any car, as boxes first', 'A cloudy sky with the Clouds brush',
  'A face from a photo, using the face rules', 'Your bedroom or kitchen in 1-point perspective', 'A sunrise, using only cool colours', 'A night scene with one glowing light',
  'Five quick thumbnails of a castle', 'A little monster made of circles and triangles', 'A pile of books', 'Your favourite food, coloured flat with line art',
  'A street scene down a road', 'A mushroom friend\'s home', 'A boat on a lake at sunset', 'A self-portrait in a mirror', 'A cup of tea with steam, shaded',
  'A pair of trainers in line art and colour', 'A cat curled up (circles and ovals)', 'Anything you like, painted big, using everything you\'ve learned',
];
export const ideaFor = (day = Math.floor(Date.now() / 86400000)) => IDEAS[((day % IDEAS.length) + IDEAS.length) % IDEAS.length];

function openIdea() {
  const s = sheet({ title: '💡 Today\'s drawing idea' });
  const day = Math.floor(Date.now() / 86400000);
  s.body.append(h('p', { class: 'idea-big' }, ideaFor(day)),
    h('p', { class: 'hint' }, 'A new idea each day. Draw from real life when you can: put the actual thing in front of you, or take a photo of it and add it as a Reference picture (Menu → Add a picture or text). 15–20 minutes is plenty.'),
    h('p', {}, h('b', {}, 'Tomorrow: '), ideaFor(day + 1)));
}

const HANDBOOK = [
  { id: 'start', icon: '🌱', title: 'Read this first', body: [
    'Drawing is a skill, not a talent. Like cooking, driving or typing, everyone is bad at it at first and gets better with practice. Many professional artists didn\'t start until their 30s, 40s or later.',
    'Your first drawings will look rough. That\'s not a sign you can\'t draw; it\'s what the first 100 drawings look like for everybody. Keep them: in a month you\'ll be amazed by the difference.',
    'Don\'t compare your day 1 with someone else\'s year 10. Compare yourself with you, last month.',
    'Digital drawing is very forgiving: undo, layers and the eraser mean nothing is ever wasted or ruined.',
  ] },
  { id: 'practice', icon: '📅', title: 'How to practise', body: [
    'Little and often beats long and rare: 15–20 minutes a day does far more than 3 hours once a week.',
    'Warm up first: 5 minutes of lines and ellipses (🔥 Warm-up in Art School) before you draw anything.',
    'Draw real things in front of you as often as you can. Drawing from life (or a photo) trains your eyes; drawing from memory shows you what you haven\'t learned yet.',
    'Practise one thing at a time: a day on ellipses, a day on shading. Then mix them in a "just for fun" drawing.',
    'Repeat lessons. Doing a lesson again a week later is one of the best ways to make it stick.',
    'Draw big. Use the whole page and your whole arm. Tiny drawings make tight, wobbly lines.',
    'Stop while it\'s still fun. Tomorrow you\'ll want to come back.',
  ] },
  { id: 'mistakes', icon: '🙈', title: 'Common beginner mistakes', body: [
    'Gripping too hard: hold the pen loosely and draw from the elbow and shoulder.',
    'Hairy, scratchy lines: one confident stroke beats ten nervous ones. Undo and redraw instead.',
    'Details too soon: get the big shapes right first. Eyelashes on a wonky head won\'t save it.',
    'Drawing symbols instead of looking: draw what\'s really there (the grid lesson trains this).',
    'Eyes too high on the face: they\'re halfway down the head.',
    'Too timid with darks: be brave with shadows. Strong lights and darks make things look real.',
    'Every line the same: vary your line weight (lesson 4).',
    'Never stepping back: zoom out, flip the view and use the greyscale check often.',
  ] },
  { id: 'words', icon: '📚', title: 'Words artists use', body: [
    'Value: how light or dark something is.', 'Hue: which colour it is (red, blue…). Saturation: how strong or greyish. Brightness: how light or dark.',
    'Form: a 3D shape (box, ball, can, cone). Shape: a flat outline.', 'Silhouette: the outside outline of something, as if filled in solid.',
    'Line weight: how thick or thin a line is.', 'Contour lines: lines that wrap round a form to show its surface.',
    'Highlight / core shadow / reflected light / cast shadow: the parts of light and shadow on an object (lesson 9).',
    'Hatching: shading with lines. Cross-hatching: lines that cross for darker areas.',
    'Proportion: how big parts are compared to each other.', 'Horizon line: the line at your eye level. Vanishing point: where lines going away from you meet.',
    'Composition: how things are arranged in the picture.', 'Thumbnail: a small, quick planning sketch.',
    'Tint / tone / shade: a colour with white / grey / black added.', 'Complementary colours: opposites on the colour wheel.',
    'Reference: a photo or object you look at while drawing (not cheating: every pro uses them).',
    'Gesture: a quick, loose drawing that catches movement or pose.',
  ] },
  { id: 'tools', icon: '🧰', title: 'Studio Art tools to know', body: [
    '↶ Undo (or a two-finger tap). ↷ Redo.', '🖌️ Brush: tap again for 34 brushes. Start with Pencil, Fineliner, Ink pen, Marker, Paint and Airbrush.',
    '🧽 Eraser: tap again for a soft or rough one.', 'Size and Opacity sliders sit above the toolbar.',
    '🎨 Colour: wheel and sliders. Press and hold on the painting to pick up a colour.',
    '🪣 Fill & shapes: bucket, gradient, lines, rectangles, ellipses.', '⬚ Select: paint only inside an area, or move and resize things.',
    '📚 Layers: separate sheets. Hide, lock, change opacity, and Alpha lock to paint inside what\'s already there.',
    'Menu (tap the painting\'s name at the top) → Guides and checks: perspective, symmetry, thirds, greyscale, squint, flip.',
    'Menu → Add a picture → Reference picture: a photo floats beside your painting to look at while you draw.',
  ] },
  { id: 'ideas', icon: '💡', title: '30 things to draw next', body: IDEAS.map((x, i) => `${i + 1}. ${x}`) },
  { id: 'next', icon: '🚀', title: 'After the course', body: [
    'Do the course again from the start: you\'ll be surprised how much easier it feels, and how much better your drawings are.',
    'Pick something you love (cars, animals, fantasy, food, landscapes) and draw a lot of it. Interest keeps you practising.',
    'Try a 30-day challenge: one drawing a day from the list above.',
    'Copy artwork you admire (for practice, not to post as your own). It\'s how artists have learned for centuries.',
    'Learn gesture drawing: 30-second to 2-minute sketches of people from photos, to capture poses and movement.',
    'Keep every drawing in your paintings. Your old work is the proof of how far you\'ve come.',
  ] },
];

export function openHandbook(openId = 'start') {
  const s = sheet({ title: '📖 Beginner\'s handbook', wide: true });
  s.body.append(h('p', { class: 'hint' }, 'Short, useful things every new artist should know. Tap a heading to open it.'),
    ...HANDBOOK.map(sec => h('details', { class: 'hb-sec', open: sec.id === openId },
      h('summary', {}, `${sec.icon} ${sec.title}`),
      h('ul', {}, ...sec.body.map(t => h('li', {}, t))))));
  return s;
}
