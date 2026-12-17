// The Yard: a little pixel world behind the launcher's tool cards.
//
//   const yard = startYard({ canvas, grid, onSign })   draws until yard.stop()
//
// What lives there is a list of Pixel Art sprite ids in localStorage (see "The Yard" in ASSET-FORMAT.md). The
// pictures are read from Pixel Art's own database on this device each time, so nothing Kris draws is copied into
// the lab's files, and a sprite that's redrawn changes in the Yard too.
//
// Kept light: the scene is drawn at sprite resolution (a phone is about 130 x 270 dots) and scaled up by CSS,
// 15 times a second; the sky is redrawn once a minute; it stops while a panel is open or the app is hidden; at
// most MAX_MOVING sprites move. With "reduce motion" on in the system, it's a still picture.
import { loadSprite } from '../tileset-creator/js/pixelart.js';
import { compositeSpriteFrame } from '../tileset-creator/js/slice.js';

// Reading the other tools' work; only loaded when the Yard uses some of it.
const sources = () => import('../storyboard/js/sources.js');

export const MAX_ITEMS = 30, MAX_MOVING = 12, FPS = 15;
export const MOVES = { stay: 'Stays put', walk: 'Walks', hop: 'Hops', float: 'Floats' };
const ITEMS = 'kdl:yard:items', SETTINGS = 'kdl:yard:settings';

// ------------------------------------------------------------------ what's saved

const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const unit = (v, d) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

/** { id, name } of something in another tool, or null. */
const ref = r => (r && typeof r.id === 'string' && r.id ? { id: r.id, name: String(r.name || 'Untitled').slice(0, 60) } : null);
const index = v => (Number.isInteger(v) && v >= 0 ? v : null);

/** { id, name, move, night, flip, x 0-1 across, z 0-1 back to front } - anything odd is put right or left out. */
export function cleanItems(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(), out = [];
  for (const i of list) {
    if (!i || typeof i.id !== 'string' || !i.id || seen.has(i.id)) continue;
    seen.add(i.id);
    out.push({ id: i.id, name: String(i.name || 'Sprite').slice(0, 60), move: Object.hasOwn(MOVES, i.move) ? i.move : 'stay', night: i.night === true, flip: i.flip === true, sound: ref(i.sound), x: unit(i.x, 0.5), z: unit(i.z, 0.5) });
    if (out.length === MAX_ITEMS) break;
  }
  return out;
}
export const getItems = () => cleanItems(read(ITEMS, []));
export const saveItems = list => write(ITEMS, cleanItems(list));
/** { on, starters, ground: { id, name, top, under } | null, backdrop: { id, name } | null, radio: { from, id, name } | null } */
export function cleanSettings(s) {
  s = s && typeof s === 'object' ? s : {};
  const g = ref(s.ground), top = g && index(s.ground.top), r = ref(s.radio);
  return { on: s.on !== false, starters: s.starters !== false,
    ground: g && top !== null ? { ...g, top, under: index(s.ground.under) ?? top } : null,
    backdrop: ref(s.backdrop), radio: r && ['audio-lab', 'sound-lab'].includes(s.radio.from) ? { from: s.radio.from, ...r } : null };
}
export const getYardSettings = () => cleanSettings(read(SETTINGS, {}));
export const saveYardSettings = s => write(SETTINGS, cleanSettings(s));

// ------------------------------------------------------------------ layout

/**
 * How big one dot is and how tall the ground is. `free` is the space under the tool cards (CSS px), so the same
 * rules fit a small phone either way up and a big monitor. A dot is always a whole number of screen pixels.
 */
export function layout({ width, height, free, dpr = 1, safe = 0 }) {
  const want = Math.min(6, Math.max(2, Math.round(free / 56)));
  const dot = Math.max(1, Math.round(want * dpr)) / dpr;
  const W = Math.ceil(width / dot), H = Math.ceil(height / dot), room = Math.floor(free / dot);
  const ground = Math.min(34, Math.max(12, Math.round(room * 0.3))) + Math.ceil(safe / dot);
  return { dot, W, H, room, ground, horizon: H - ground, tallest: Math.max(16, room - 10 - Math.ceil(safe / dot)) };
}

// ------------------------------------------------------------------ time of day

/** Sunrise and sunset in local hours: about 8 to 4 at midwinter and 5 to 9 (summer time) at midsummer, as in England. */
export function sunTimes(date) {
  const start = new Date(date.getFullYear(), 0, 1), day = Math.floor((date - start) / 864e5);
  const half = 6.1 - 2.2 * Math.cos((2 * Math.PI * (day + 10)) / 365);
  const winter = Math.max(start.getTimezoneOffset(), new Date(date.getFullYear(), 6, 1).getTimezoneOffset());
  const noon = 12 + (winter - date.getTimezoneOffset()) / 60;
  return { rise: noon - half, set: noon + half };
}
const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/** { light 0-1, glow 0-1 (sunrise / sunset colour), night, sun 0-1 across its path or null, moon likewise } */
export function skyAt(date) {
  const h = date.getHours() + date.getMinutes() / 60, { rise, set } = sunTimes(date);
  const light = Math.min(smooth((h - rise + 0.7) / 1.4), smooth((set + 0.7 - h) / 1.4));
  const near = Math.min(Math.abs(h - rise), Math.abs(h - set));
  const nightLong = 24 - (set - rise), intoNight = (h - set + 24) % 24;
  const sun = h >= rise - 0.4 && h <= set + 0.4 ? unit((h - rise) / (set - rise), 0) : null;
  return { light, glow: smooth(1 - near / 1.5), night: light < 0.35, sun, moon: sun === null ? unit(intoNight / nightLong, 0) : null };
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = c => `rgb(${c.map(v => Math.round(v)).join()})`;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** A repeatable 0-1 number for a pair of whole numbers. */
export function rnd(a, b = 0) { let n = (a * 374761393 + b * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }

function surface(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }

/** Sky, sun or moon, hills and grass: everything that doesn't move. */
function drawBackdrop(L, s, top, own = {}) {
  const c = surface(L.W, L.H), g = c.getContext('2d');
  const hi = mix(mix([7, 9, 26], [64, 132, 200], s.light), [60, 52, 110], s.glow * 0.5);
  const lo = mix(mix([27, 33, 70], [176, 220, 238], s.light), [244, 150, 104], s.glow * 0.8);
  const img = g.createImageData(L.W, L.horizon), d = img.data, steps = 12;
  for (let y = 0, i = 0; y < L.horizon; y++) {
    const t = Math.max(0, (y - top) / Math.max(1, L.horizon - top)) * steps;
    for (let x = 0; x < L.W; x++, i += 4) {
      const k = Math.min(steps, Math.floor(t + (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16)) / steps;
      d[i] = hi[0] + (lo[0] - hi[0]) * k; d[i + 1] = hi[1] + (lo[1] - hi[1]) * k; d[i + 2] = hi[2] + (lo[2] - hi[2]) * k; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const dusk = h => { g.fillStyle = `rgba(14,18,54,${0.62 * (1 - s.light)})`; g.fillRect(0, h, L.W, L.H - h); };
  const solid = own.painting && !own.painting.clear; // a painting on paper is the whole sky

  const disc = (cx, cy, r, col) => { g.fillStyle = col; for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r + r * 0.6 - y * y)); g.fillRect(cx - w, cy + y, w * 2 + 1, 1); } };
  const path = p => [Math.round(L.W * (0.08 + 0.84 * p)), Math.round(L.horizon - 8 - Math.sin(Math.PI * p) * Math.max(0, L.room - L.ground - 17))]; // stays in the open sky under the cards;
  if (s.sun !== null && !solid) { const [x, y] = path(s.sun); disc(x, y, 6, css(mix([255, 240, 170], [255, 170, 90], s.glow))); disc(x, y, 4, css(mix([255, 250, 214], [255, 206, 120], s.glow))); }
  if (s.moon !== null && !solid) { const [x, y] = path(s.moon); disc(x, y, 5, '#f1efdc'); g.fillStyle = '#d3d0bb'; g.fillRect(x - 2, y - 2, 2, 2); g.fillRect(x + 1, y + 1, 2, 1); g.fillRect(x - 1, y + 3, 1, 1); }

  // Hills, far then near.
  const shade = 0.34 + 0.66 * s.light, tint = (col, k = 1) => css(mix(mix([14, 18, 44], col, shade), [214, 120, 90], s.glow * 0.18 * k));
  const tall = Math.min(26, Math.max(7, L.room * 0.2));
  if (own.painting) {
    const c2 = paintingLayer(L, own.painting, top), p = c2.getContext('2d');
    p.globalCompositeOperation = 'source-atop'; p.fillStyle = `rgba(14,18,54,${0.62 * (1 - s.light)})`; p.fillRect(0, 0, L.W, L.H);
    g.drawImage(c2, 0, 0);
  } else for (const [f, amp, col] of [[0.021, 1, [98, 146, 150]], [0.034, 0.58, [74, 132, 98]]]) {
    g.fillStyle = tint(col);
    for (let x = 0; x < L.W; x++) { const h = Math.round(tall * amp * (0.62 + 0.28 * Math.sin(x * f + f * 90) + 0.14 * Math.sin(x * f * 2.7))); g.fillRect(x, L.horizon - h, 1, h); }
  }
  if (own.tiles) {
    g.fillStyle = css([60, 74, 62]); g.fillRect(0, L.horizon + 2, L.W, L.ground);
    tileGround(g, L, own.tiles); dusk(L.horizon);
    return c;
  }
  // Grass: one main colour, with detail in small clumps.
  g.fillStyle = tint([86, 158, 74]); g.fillRect(0, L.horizon, L.W, L.ground);
  g.fillStyle = tint([118, 188, 88]); g.fillRect(0, L.horizon, L.W, 1);
  for (let x = 0; x < L.W; x += 3) if (rnd(x, 5) > 0.55) g.fillRect(x, L.horizon - 1, rnd(x, 6) > 0.5 ? 2 : 1, 1);
  for (let k = 0; k < (L.W * L.ground) / 90; k++) {
    const x = Math.floor(rnd(k, 1) * L.W), y = L.horizon + 3 + Math.floor(rnd(k, 2) * (L.ground - 4));
    g.fillStyle = rnd(k, 3) > 0.45 ? tint([66, 132, 64]) : tint([118, 188, 88]);
    g.fillRect(x, y, 1, 2); g.fillRect(x + 2, y, 1, 2); g.fillRect(x + 1, y + 1, 1, 1);
  }
  return c;
}

/**
 * Where a painting goes: as wide as the screen (wider when it's too short to fill the space under the cards), with
 * its bottom edge on the ground. See-through ones are never taller than that space, so they read as a skyline.
 */
export function paintingFit(L, p) {
  const space = Math.max(1, L.room - L.ground), k = p.clear ? Math.min(L.W / p.w, (space * 0.9) / p.h) : Math.max(L.W / p.w, space / p.h);
  const w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k));
  return { x: Math.round((L.W - w) / 2), y: L.horizon - h + 1, w, h };
}
function paintingLayer(L, p, top) {
  const c = surface(L.W, L.H), g = c.getContext('2d', { willReadFrequently: true }), f = paintingFit(L, p);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  if (p.clear) { for (let x = f.x - Math.ceil(f.x / f.w) * f.w; x < L.W; x += f.w) g.drawImage(p.pic, x, f.y, f.w, f.h); return c; } // repeats sideways on wide screens
  g.drawImage(p.pic, f.x, f.y, f.w, f.h);
  if (f.y > top) { // sky above it: carry on in the colour of its top edge
    const d = g.getImageData(0, Math.max(0, f.y + 1), L.W, 1).data, sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    g.fillStyle = css(sum.map(v => v / L.W)); g.fillRect(0, 0, L.W, f.y);
    for (let y = 0; y < 8; y++) for (let x = 0; x < L.W; x++) if (BAYER[(y & 3) * 4 + (x & 3)] / 16 > (y + 0.5) / 8) g.fillRect(x, f.y + y, 1, 1);
  }
  g.clearRect(0, L.horizon + 1, L.W, L.H);
  return c;
}
/** One row of surface tiles on the horizon, the other tile below. Tiles taller than the ground are shown smaller. */
function tileGround(g, L, t) {
  const k = Math.max(1, Math.ceil(t.h / Math.max(8, L.ground))), w = Math.max(1, Math.round(t.w / k)), h = Math.max(1, Math.round(t.h / k));
  g.imageSmoothingEnabled = false;
  for (let y = L.horizon, row = 0; y < L.H; y += h, row++) for (let x = 0; x < L.W; x += w) g.drawImage(row ? t.under : t.top, x, y, w, h);
}

// ------------------------------------------------------------------ starter pieces (plain, drawn in code)

function art(w, h, draw) { const c = surface(w, h), g = c.getContext('2d'); draw((col, x, y, ww = 1, hh = 1) => { g.fillStyle = col; g.fillRect(x, y, ww, hh); }); return c; }
const starters = which => {
  const house = art(30, 27, p => {
    p('#6b4a3a', 22, 1, 4, 11); p('#8d6650', 22, 1, 2, 11);
    for (let i = 0; i < 11; i++) { p('#a8483f', 14 - i, 2 + i, 2 + i * 2, 1); p('#c9655a', 14 - i, 2 + i, 2, 1); }
    p('#7f332f', 3, 12, 24, 1);
    p('#e6d3b1', 5, 13, 20, 14); p('#c7b08c', 22, 13, 3, 14); p('#c7b08c', 5, 13, 20, 1);
    p('#6b4a3a', 8, 17, 6, 10); p('#8d6650', 9, 18, 4, 9); p('#f2c14e', 12, 22);
    p('#6b4a3a', 16, 16, 7, 7); p('#7fa9bd', 17, 17, 5, 5); p('#6b4a3a', 19, 17, 1, 5); p('#6b4a3a', 17, 19, 5, 1);
  });
  const tree = art(21, 30, p => {
    p('#6b4a3a', 9, 18, 4, 12); p('#8d6650', 9, 18, 2, 12); p('#6b4a3a', 8, 28, 6, 2);
    const blob = (col, cx, cy, r) => { for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r + r * 0.6 - y * y)); p(col, cx - w, cy + y, w * 2 + 1, 1); } };
    blob('#2f6b43', 10, 11, 9); blob('#2f6b43', 10, 14, 8); blob('#45905a', 9, 9, 7); blob('#68b070', 7, 6, 3);
    p('#68b070', 13, 11, 3, 1); p('#68b070', 5, 14, 3, 1); p('#2f6b43', 11, 10, 3, 1);
  });
  const sign = art(15, 15, p => {
    p('#6b4a3a', 6, 8, 3, 7); p('#6b4a3a', 0, 0, 15, 9); p('#b98a5e', 1, 1, 13, 7); p('#d3a877', 1, 1, 13, 1);
    p('#45905a', 7, 4, 1, 3); p('#68b070', 5, 3, 2, 1); p('#68b070', 8, 2, 2, 2); // a seedling: "grow something here"
  });
  const bush = art(13, 8, p => { p('#2f6b43', 1, 2, 11, 6); p('#2f6b43', 0, 4, 13, 4); p('#45905a', 2, 1, 6, 4); p('#68b070', 3, 1, 3, 1); p('#e86a7a', 4, 4); p('#e86a7a', 9, 3); p('#e86a7a', 7, 6); });
  const snail = [0, 1].map(k => art(13, 9, p => {
    p('#d9b48a', 1 - k, 7, 11 + k, 2); p('#d9b48a', 9, 4, 3, 4); p('#d9b48a', 9, 2 + k, 1, 2); p('#d9b48a', 11, 1 + k, 1, 3); p('#2b1d2e', 11, 1 + k);
    p('#8a4f7d', 2, 2, 7, 5); p('#8a4f7d', 3, 1, 5, 7); p('#b978a6', 3, 2, 4, 4); p('#8a4f7d', 5, 3, 2, 2); p('#d9a0c8', 3, 2, 2, 1);
  }));
  const still = (id, pic, x, z) => ({ id, starter: true, move: 'stay', x, z, pics: [pic], times: [1000], idle: [0], tap: null, w: pic.width, h: pic.height });
  const radio = art(15, 13, p => {
    p('#9aa0b8', 11, 0, 1, 4); p('#eceef6', 11, 0);
    p('#5b3d8f', 0, 4, 15, 9); p('#7c5cff', 1, 5, 13, 7); p('#a592ff', 1, 5, 13, 1);
    p('#241a3d', 2, 7, 5, 4); p('#6b5a9a', 3, 8, 1, 1); p('#6b5a9a', 5, 8, 1, 1); p('#6b5a9a', 4, 9, 1, 1); p('#6b5a9a', 3, 10, 1, 1); p('#6b5a9a', 5, 10, 1, 1);
    p('#ffe9a8', 8, 7, 5, 2); p('#d9475a', 10, 7, 1, 2); p('#eceef6', 8, 10, 2, 1); p('#eceef6', 11, 10, 2, 1);
  });
  if (which === 'radio') return still('s:radio', radio, 0.33, 0.62);
  return [
    still('s:house', house, 0.13, 0), still('s:tree', tree, 0.9, 0.05), still('s:bush', bush, 0.7, 0.2), still('s:sign', sign, 0.5, 0.35),
    { ...still('s:snail', snail[0], 0.6, 0.85), move: 'walk', slow: 0.35, pics: snail, times: [420, 420], idle: [0, 1] },
  ];
};

// ------------------------------------------------------------------ Pixel Art sprites

const tagFrames = (sp, t) => {
  const a = sp.frames.findIndex(f => f.id === t.from), b = sp.frames.findIndex(f => f.id === t.to);
  if (a < 0 || b < 0) return [];
  const seq = []; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) seq.push(i);
  if (t.reverse) seq.reverse();
  return t.play === 'pingpong' && seq.length > 2 ? [...seq, ...seq.slice(1, -1).reverse()] : seq;
};
/**
 * Which frames play when. A tag called open, tap, poke or hit (or the first one set to play Once) is what happens
 * when it's tapped; idle (or walk, if it moves) plays the rest of the time; with neither, every other frame does.
 */
export function pickFrames(sp, move) {
  const tags = (sp.tags || []).map(t => ({ name: String(t.name).trim().toLowerCase(), play: t.play, seq: tagFrames(sp, t) })).filter(t => t.seq.length);
  const tap = tags.find(t => ['open', 'tap', 'poke', 'hit'].includes(t.name)) || tags.find(t => t.play === 'once') || null;
  const named = n => tags.find(t => t !== tap && t.name === n);
  const rest = (move !== 'stay' && (named('walk') || named(move))) || named('idle');
  let idle = rest ? rest.seq : sp.frames.map((_, i) => i).filter(i => !tap || !tap.seq.includes(i));
  if (!idle.length) idle = [tap ? tap.seq[0] : 0];
  return { idle, tap: tap ? tap.seq : null };
}

/** A saved item with its pictures, trimmed to what's drawn so feet touch the ground. Null when the sprite is gone or blank. */
async function dress(item) {
  const sp = await loadSprite(item.id);
  if (!sp || !sp.frames || !sp.frames.length) return null;
  const { width: w, height: h } = sp;
  const px = sp.frames.map(f => new Uint32Array(compositeSpriteFrame(sp, f.id).buffer));
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (const a of px) for (let i = 0; i < a.length; i++) if (a[i] >>> 24) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const tw = x1 - x0 + 1, th = y1 - y0 + 1;
  const pics = px.map(a => {
    const c = surface(tw, th), g = c.getContext('2d'), img = g.createImageData(tw, th), out = new Uint32Array(img.data.buffer);
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out[y * tw + x] = a[(y + y0) * w + x + x0];
    g.putImageData(img, 0, 0);
    return c;
  });
  return { ...item, pics, times: sp.frames.map(f => Math.max(30, f.duration || 100)), ...pickFrames(sp, item.move), w: tw, h: th };
}
/** First picture of a sprite in the Yard, for lists (null if it's gone). */
export async function yardThumb(item) { const d = await dress(item).catch(() => null); return d && d.pics[d.idle[0]]; }

// ------------------------------------------------------------------ the scene

export function startYard({ canvas, grid, onSign = () => {}, now = () => new Date() }) {
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let own = {}, audio = null, radioOn = false, radioUrl = '', radioFor = '', ac = null; const heard = new Map();
  let L = null, sky = null, back = null, backMinute = -1, top = 0, actors = [], things = null, timer = 0, stopped = false, t = 0, loadId = 0, sparks = [];

  function measure() {
    const width = document.documentElement.clientWidth, height = window.innerHeight;
    const body = getComputedStyle(document.body), safe = parseFloat(body.paddingBottom) || 0;
    const under = grid.getBoundingClientRect().bottom + window.scrollY;
    L = layout({ width, height, free: Math.max(96, height - under), dpr: window.devicePixelRatio || 1, safe });
    canvas.width = L.W; canvas.height = L.H;
    canvas.style.width = L.W * L.dot + 'px'; canvas.style.height = L.H * L.dot + 'px';
    // Line the bottom up with the screen, so the last row is never half a dot.
    canvas.style.top = height - L.H * L.dot + 'px';
    const bar = document.querySelector('.topbar');
    top = bar ? Math.round(bar.getBoundingClientRect().bottom / L.dot) : 0;
    things = surface(L.W, L.H); ctx.imageSmoothingEnabled = false; things.getContext('2d').imageSmoothingEnabled = false;
    backMinute = -1;
    for (const a of actors) fit(a);
  }
  // Big sprites are shown at half, a third... so they never reach up behind the cards.
  function fit(a) { const k = Math.max(1, Math.ceil(a.h / L.tallest), Math.ceil(a.w / (L.W * 0.6))); a.vw = Math.max(1, Math.round(a.w / k)); a.vh = Math.max(1, Math.round(a.h / k)); }

  async function load() {
    const id = ++loadId, list = getItems(), s = getYardSettings();
    const [made, scene] = await Promise.all([Promise.all(list.map(i => dress(i).catch(() => null))), loadScene(s)]);
    const dressed = made.filter(Boolean);
    if (stopped || id !== loadId) return;
    own = scene; backMinute = -1;
    if (radioFor !== (s.radio ? s.radio.from + s.radio.id : '')) stopRadio();
    const was = new Map(actors.map(a => [a.id, a]));
    let moving = 0;
    actors = [...(s.starters ? starters() : []), ...(s.radio ? [starters('radio')] : []), ...dressed].map((a, i) => {
      const old = was.get(a.id);
      if (a.move !== 'stay' && ++moving > MAX_MOVING) a.move = 'stay';
      return Object.assign(a, { pos: old && a.move !== 'stay' ? old.pos : a.x, dir: rnd(i, 9) > 0.5 ? 1 : -1, rest: rnd(i, 4) * 4, phase: rnd(i, 7) * 6, jump: -1, clock: rnd(i, 8) * 900, tapped: -1 });
    });
    actors.forEach(fit);
    canvas.setAttribute('aria-label', dressed.length ? `The Yard, with ${dressed.map(d => d.name).join(', ')}` : 'The Yard: a small pixel garden');
    draw();
  }

  // ---- the other tools' part: tiles, painting, sounds, radio (all read-only, all optional)
  async function loadScene(s) {
    if (!s.ground && !s.backdrop) return {};
    const src = await sources(), out = {};
    const tiles = s.ground && src.tilesetLevels(s.ground.id).then(({ project: p }) => {
      const pic = i => { const t = p.tiles[i]; if (!t) return null; const c = surface(p.tileW, p.tileH); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(t.px), p.tileW, p.tileH), 0, 0); return c; };
      const top = pic(s.ground.top); if (top) out.tiles = { top, under: pic(s.ground.under) || top, w: p.tileW, h: p.tileH };
    });
    const painting = s.backdrop && src.paintingPicture(s.backdrop.id, { maxSide: 800 }).then(async p => { out.painting = { pic: await createImageBitmap(p.img), w: p.w, h: p.h, clear: p.clear }; });
    for (const r of await Promise.allSettled([tiles, painting])) if (r.status === 'rejected') console.warn('Yard:', r.reason && r.reason.message); // gone from its tool: the Yard's own shows instead
    return out;
  }
  const level = key => { const v = read('kdl:lab:settings', {})[key]; return unit(v, key === 'uiVolume' ? 0.6 : 0.8); };
  async function playSound(sound) {
    if (!sound || !level('uiVolume')) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      ac.resume();
      if (!heard.has(sound.id)) heard.set(sound.id, sources().then(s => s.soundLabRef(sound.id)).then(r => r.blob.arrayBuffer()).then(b => ac.decodeAudioData(b)));
      const buf = await heard.get(sound.id); if (stopped) return;
      const n = ac.createBufferSource(), v = ac.createGain(); n.buffer = buf; v.gain.value = level('uiVolume'); n.connect(v).connect(ac.destination); n.start(); played++;
    } catch (e) { heard.delete(sound.id); console.warn('Yard sound:', e && e.message); }
  }
  let played = 0;
  function stopRadio() { radioOn = false; radioFor = ''; if (audio) { audio.pause(); audio = null; } if (radioUrl) { URL.revokeObjectURL(radioUrl); radioUrl = ''; } }
  async function toggleRadio() {
    const r = getYardSettings().radio; if (!r) return;
    if (radioOn) { radioOn = false; if (audio) audio.pause(); return; }
    radioOn = true;
    try {
      if (!audio) {
        radioFor = r.from + r.id;
        const src = await sources(), got = await (r.from === 'audio-lab' ? src.audioLabRef(r.id) : src.soundLabRef(r.id));
        if (stopped || !radioOn || radioFor !== r.from + r.id) return;
        radioUrl = URL.createObjectURL(got.blob); audio = new Audio(radioUrl); audio.loop = true;
      }
      audio.volume = level('previewVolume');
      await audio.play();
      if (!radioOn || stopped) audio?.pause();
    } catch (e) { stopRadio(); console.warn('Yard radio:', e && e.message); }
  }

  function step(dt) {
    t += dt;
    actors.forEach((a, i) => {
      a.clock += dt * 1000;
      if (a.jump >= 0 && (a.jump += dt * 2.4) >= 1) a.jump = -1;
      if (a.held || a.move === 'stay') return;
      a.rest -= dt;
      const hopping = a.move === 'hop';
      if (a.rest > 0) { a.moving = false; return; }
      if (a.rest < -(hopping ? 1.6 : 5)) { a.rest = 0.6 + rnd(Math.floor(t * 10), i) * 3.5; if (rnd(Math.floor(t * 10), i + 50) > 0.6) a.dir *= -1; return; }
      a.moving = true;
      a.pos += (a.dir * dt * 9 * (a.slow || 1)) / L.W;
      const edge = a.vw / 2 / L.W;
      if (a.pos < edge) { a.pos = edge; a.dir = 1; } else if (a.pos > 1 - edge) { a.pos = 1 - edge; a.dir = -1; }
    });
    sparks = sparks.filter(s => (s.age += dt) < 0.7);
  }

  function frameOf(a) {
    let seq = a.idle, ms = a.clock, once = false;
    if (a.tapped >= 0 && a.tap) { seq = a.tap; ms = a.clock - a.tapped; once = true; }
    const total = seq.reduce((n, f) => n + a.times[f], 0);
    if (once && ms >= total) { if (ms < total + 1800) return seq[seq.length - 1]; a.tapped = -1; return a.idle[0]; } // an opened chest stays open a moment
    ms %= total;
    for (const f of seq) { if (ms < a.times[f]) return f; ms -= a.times[f]; }
    return seq[0];
  }
  const shown = a => !a.night || sky.night;
  function place(a) {
    const x = Math.round(a.pos * L.W - a.vw / 2), feet = L.horizon + 3 + Math.round(a.z * Math.max(0, L.ground - 6));
    let up = 0;
    if (a.move === 'float') up = 5 + Math.round(2 * Math.sin(t * 1.8 + a.phase));
    if (a.move === 'hop' && a.moving) up = Math.round(Math.abs(Math.sin(t * 5 + a.phase)) * 5);
    if (a.jump >= 0) up += Math.round(Math.sin(Math.PI * a.jump) * 8);
    return { x: Math.min(L.W - a.vw, Math.max(0, x)), y: feet - a.vh - up, feet };
  }

  function draw() {
    if (!L || stopped) return;
    const date = now(), minute = Math.floor(date / 6e4);
    if (minute !== backMinute) { sky = skyAt(date); back = drawBackdrop(L, sky, top, own); backMinute = minute; }
    ctx.drawImage(back, 0, 0);
    const space = Math.max(1, L.horizon - top);
    const solid = own.painting && !own.painting.clear;
    if (sky.light < 0.6 && !solid) for (let i = 0; i < (L.W * space) / 260; i++) {
      const tw = Math.sin(t * (0.5 + rnd(i, 3)) + i);
      ctx.fillStyle = `rgba(235,240,255,${(1 - sky.light / 0.6) * (0.45 + 0.4 * tw * (rnd(i, 4) > 0.6))})`;
      ctx.fillRect(Math.floor(rnd(i, 11) * L.W), top + Math.floor(rnd(i, 12) ** 1.3 * space * 0.85), 1, 1);
    }
    // Clouds
    ctx.fillStyle = sky.night ? 'rgba(120,130,180,.16)' : `rgba(255,255,255,${0.35 + 0.4 * sky.light})`;
    if (!solid) for (let i = 0; i < Math.ceil(L.W / 70); i++) {
      const w = 16 + Math.floor(rnd(i, 21) * 16), x = Math.round(((rnd(i, 22) * (L.W + 60) + t * (0.8 + rnd(i, 23))) % (L.W + 60)) - 40);
      const y = Math.round(i % 2 ? top + 4 + rnd(i, 24) * space * 0.5 : L.horizon - Math.min(L.room - L.ground, space) * (0.55 + 0.35 * rnd(i, 24)));
      ctx.fillRect(x, y, w, 3); ctx.fillRect(x + 4, y - 2, w - 10, 2); ctx.fillRect(x + 7, y - 3, Math.max(2, w - 18), 1);
    }

    // Things on the grass, back to front, dimmed at night. Night-only sprites and lights are drawn after, undimmed.
    const g = things.getContext('2d');
    const order = actors.filter(shown).sort((a, b) => a.z - b.z);
    const one = (c, a) => {
      const p = place(a), w = a.vw;
      c.fillStyle = 'rgba(10,20,20,.25)'; c.fillRect(p.x + 1, p.feet - 1, Math.max(1, w - 2), 2);
      const flip = (a.move !== 'stay' && a.dir < 0) !== !!a.flip;
      c.save();
      if (flip) { c.translate(p.x * 2 + w, 0); c.scale(-1, 1); }
      c.drawImage(a.pics[frameOf(a)], p.x, p.y, w, a.vh);
      c.restore();
    };
    const dark = 0.5 * (1 - sky.light);
    const layer = list => {
      g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, L.W, L.H);
      list.forEach(a => one(g, a));
      if (dark > 0.02) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(14,18,54,${dark})`; g.fillRect(0, 0, L.W, L.H); }
      ctx.drawImage(things, 0, 0);
    };
    // The lit window belongs to the house, so whatever stands in front of the house covers it.
    const byDay = order.filter(a => !a.night), house = byDay.findIndex(a => a.id === 's:house');
    layer(byDay.slice(0, house + 1));
    if (house >= 0 && sky.light < 0.5) {
      const p = place(byDay[house]), wx = p.x + 19, wy = p.y + 19;
      ctx.fillStyle = 'rgba(255,196,96,.1)';
      for (const r of [10, 7, 5]) for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r + r * 0.6 - y * y)); ctx.fillRect(wx - w, wy + y, w * 2 + 1, 1); }
      ctx.fillStyle = '#ffd773'; for (const [x, y] of [[17, 17], [20, 17], [17, 20], [20, 20]]) ctx.fillRect(p.x + x, p.y + y, 2, 2);
    }
    layer(byDay.slice(house + 1));
    order.filter(a => a.night).forEach(a => one(ctx, a));
    if (sky.night) for (let i = 0; i < Math.min(9, Math.ceil(L.W / 34)); i++) {
      const glow = Math.sin(t * 1.3 + i * 2.1); if (glow < 0) continue;
      ctx.fillStyle = `rgba(214,255,130,${glow * 0.9})`;
      ctx.fillRect(Math.round(rnd(i, 31) * L.W + Math.sin(t * 0.5 + i) * 7), Math.round(L.horizon - 1 - rnd(i, 32) * 14 + Math.sin(t * 0.8 + i * 3) * 4), 1, 1);
    }
    const radio = radioOn && actors.find(a => a.id === 's:radio');
    if (radio) { // notes drift up while it plays
      const p = place(radio);
      for (let i = 0; i < 3; i++) { const f = (t * 0.45 + i / 3) % 1, x = Math.round(p.x + 7 + i * 3 + Math.sin(f * 7 + i) * 3), y = Math.round(p.y - 2 - f * 15); ctx.fillStyle = `rgba(255,240,180,${1 - f})`; ctx.fillRect(x, y, 1, 4); ctx.fillRect(x - 1, y + 3, 1, 1); ctx.fillRect(x + 1, y, 1, 1); }
    }
    for (const s of sparks) { const r = 2 + s.age * 14; ctx.fillStyle = `rgba(255,236,150,${1 - s.age / 0.7})`; for (let k = 0; k < 6; k++) ctx.fillRect(Math.round(s.x + Math.cos(k * 1.05) * r), Math.round(s.y + Math.sin(k * 1.05) * r * 0.8), 1, 1); }
  }

  // Paused while any panel covers the menu, or the app is in the background.
  const covered = () => document.hidden || !!document.querySelector('.overlay:not(.hidden)');
  function tick() {
    timer = 0;
    if (stopped) return;
    if (covered()) { timer = setTimeout(tick, 300); return; }
    if (still.matches) { draw(); timer = setTimeout(tick, 5000); return; }
    step(1 / FPS); draw();
    timer = setTimeout(() => requestAnimationFrame(tick), 1000 / FPS - 8);
  }

  // Tap to say hello; drag sideways to move something along the grass.
  const dot = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / L.dot, (e.clientY - r.top) / L.dot]; };
  function hit(e) {
    const [x, y] = dot(e), pad = Math.max(2, 22 / L.dot); let best = null, bestD = Infinity;
    for (const a of actors) {
      if (!shown(a)) continue;
      const p = place(a), dx = Math.max(p.x - x, 0, x - p.x - a.vw), dy = Math.max(p.y - y, 0, y - p.y - a.vh), px = Math.max(0, pad - a.vw / 2), py = Math.max(0, pad - a.vh / 2);
      const d = Math.hypot(dx, dy) - a.z * 0.5;
      if (dx <= px && dy <= py && d < bestD) { best = a; bestD = d; }
    }
    return best;
  }
  let drag = null;
  const down = e => { if (e.button) return; const a = hit(e); if (!a) return; drag = { a, x: e.clientX, from: a.pos, on: false, id: e.pointerId }; try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } };
  const move = e => {
    if (!drag) { if (e.pointerType === 'mouse' && L) canvas.style.cursor = hit(e) ? 'pointer' : ''; return; }
    if (e.pointerId !== drag.id) return;
    if (!drag.on && Math.abs(e.clientX - drag.x) < 8) return;
    if (drag.a.starter) return;
    drag.on = true; drag.a.held = true;
    const edge = drag.a.vw / 2 / L.W;
    drag.a.pos = Math.min(1 - edge, Math.max(edge, drag.from + (e.clientX - drag.x) / L.dot / L.W));
    if (still.matches) draw();
  };
  const up = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const { a, on } = drag, moved = Math.abs(e.clientX - drag.x) >= 8; drag = null; a.held = false;
    if (on) { a.x = a.pos; saveItems(getItems().map(i => (i.id === a.id ? { ...i, x: a.pos } : i))); return; }
    if (moved) return;
    if (a.id === 's:sign') { onSign(); return; }
    if (a.id === 's:radio') toggleRadio();
    if (a.sound) playSound(a.sound);
    const p = place(a);
    if (a.tap) a.tapped = a.clock; else a.jump = 0;
    sparks.push({ x: p.x + a.vw / 2, y: p.y + a.vh / 2, age: 0 });
  };
  const cancel = () => { if (drag) { drag.a.held = false; if (drag.on) drag.a.pos = drag.from; drag = null; } };
  const resized = () => { measure(); draw(); };
  const changed = e => { if (!e.key || e.key.startsWith('kdl:yard:')) load(); };
  const back2 = () => { if (audio && radioOn) { if (document.hidden) audio.pause(); else audio.play().catch(stopRadio); } if (!document.hidden) load(); };
  const restored = e => { if (e.persisted) load(); };

  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', cancel);
  addEventListener('resize', resized); addEventListener('storage', changed); addEventListener('pageshow', restored);
  document.addEventListener('visibilitychange', back2);
  const ro = new ResizeObserver(resized); ro.observe(grid);
  measure();
  const ready = load();
  tick();

  return {
    ready, reload: load, redraw: draw, playSound,
    /** The lab's preview volume changed. */
    volume() { if (audio) audio.volume = level('previewVolume'); },
    /** For tests: where things are, in CSS pixels. */
    peek: () => ({ ...L, night: sky && sky.night, t, scene: { tiles: !!own.tiles, painting: own.painting ? (own.painting.clear ? 'clear' : 'solid') : null }, played, radio: !!(audio && radioOn && !audio.paused), actors: actors.map(a => { const p = place(a), r = canvas.getBoundingClientRect(); return { id: a.id, move: a.move, shown: shown(a), frame: frameOf(a), pos: a.pos, left: r.left + p.x * L.dot, top: r.top + p.y * L.dot, width: a.vw * L.dot, height: a.vh * L.dot }; }) }),
    stop() {
      stopped = true; clearTimeout(timer); stopRadio(); if (ac) ac.close().catch(() => {}); ro.disconnect();
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', cancel);
      removeEventListener('resize', resized); removeEventListener('storage', changed); removeEventListener('pageshow', restored);
      document.removeEventListener('visibilitychange', back2);
    },
  };
}
