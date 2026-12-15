// Studio Art unit tests (Node, no dependencies):  node studio-art/tests/unit.test.mjs
// Covers: sizes and the layer memory budget, cleaning paintings and layers, colour conversions, brush dabs
// (pressure, spacing carried across segments, steadying), the paint bucket (edges, tolerance, growing under
// soft lines, blending, see-through areas), zooming around a point, the Studio Art file and the sw.js list.
// Part 3: PackBits, the layered PSD (read back by a small reader here), the .aseprite writer, pixel art colours,
// thumbnail boxes, composition guides and timelapse thinning.
// v0.19: brush groups, wand regions, the blur, perspective maths, animation timing, the GIF writer, saving the new fields.
import * as M from '../js/model.js';
import * as A from '../js/assist.js';
import * as F from '../js/formats.js';
import fs from 'node:fs';
import zlib from 'node:zlib';

let pass = 0, fail = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); pass++; results.push('  ✓ ' + name); }
  catch (e) { fail++; results.push('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg || ''} expected ${B} got ${A}`); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
function near(a, b, tol, msg) { if (Math.abs(a - b) > tol) throw new Error(`${msg || ''} expected ≈${b} got ${a}`); }

await test('sizes are cleaned and capped at 16 MP keeping the shape', () => {
  eq(M.cleanSize(1920, 1080), { w: 1920, h: 1080 });
  eq(M.cleanSize(5, 99999), { w: 16, h: 4096 });
  const s = M.cleanSize(4096, 4096); eq(s, { w: 4096, h: 4096 });
  eq(M.cleanSize('abc', null), { w: 1920, h: 1080 });
  ok(M.cleanSize(4096, 4096).w * M.cleanSize(4096, 4096).h <= M.MAX_PIXELS);
});

await test('bigger paintings allow fewer layers (memory budget), never fewer than 3', () => {
  eq(M.maxLayersFor(1024, 1024), M.MAX_LAYERS);
  eq(M.maxLayersFor(1920, 1080), 30);
  eq(M.maxLayersFor(2480, 3508), 8);
  eq(M.maxLayersFor(4096, 4096), 4);
  for (const p of M.PRESETS) ok(M.maxLayersFor(p.w, p.h) >= 3, p.id);
});

await test('new paintings and cleaning damaged ones', () => {
  const p = M.newPainting({ w: 800, h: 600 });
  eq([p.w, p.h, p.paper, p.layers.length, p.layers[0].name, p.active === p.layers[0].id], [800, 600, '#ffffff', 1, 'Sketch', true]);
  eq(M.newPainting({ paper: null }).paper, null, 'see-through paper');
  const n = M.normalizePainting({ w: 4096, h: 4096, paper: 'nope', active: 'zz', layers: [{ id: 'a', opacity: 7, blend: 'weird', data: 'x' }, { id: 'a', visible: false }, ...Array(10).fill({})] });
  eq(n.layers.length, 4, 'capped by the budget');
  eq([n.layers[0].opacity, n.layers[0].blend, n.layers[0].data], [1, 'source-over', null]);
  ok(n.layers[1].id !== 'a', 'duplicate ids fixed'); eq(n.layers[1].visible, false);
  eq(n.paper, '#ffffff'); eq(n.active, n.layers[3].id, 'active falls back to the top layer');
  eq(M.normalizePainting(null).layers.length, 1);
});

await test('colours: hex cleaning and HSV ↔ RGB round trips', () => {
  eq(M.cleanColor('#ABC'), '#aabbcc'); eq(M.cleanColor('12ab34'), '#12ab34'); eq(M.cleanColor('red', '#000000'), '#000000');
  eq(M.hsvToRgb(0, 1, 1), [255, 0, 0]); eq(M.hsvToRgb(120, 1, 1), [0, 255, 0]); eq(M.hsvToRgb(240, 1, 0.5), [0, 0, 128]);
  for (const hex of ['#000000', '#ffffff', '#7c5cff', '#2fd3a0', '#ffb547', '#123456', '#808080']) eq(M.hsvToHex(...M.hexToHsv(hex)), hex, hex);
  eq(M.rgbToHex(300, -5, 15.6), '#ff0010');
});

await test('recent colours: newest first, no repeats, capped', () => {
  let r = [];
  for (const c of ['#111111', '#222222', '#111111']) r = M.addRecent(r, c);
  eq(r, ['#111111', '#222222']);
  for (let i = 0; i < 20; i++) r = M.addRecent(r, '#' + String(i).padStart(6, '0'));
  eq(r.length, M.MAX_RECENT);
});

await test('every brush has sane settings; erasers erase', () => {
  for (const b of M.BRUSHES) {
    ok(b.size >= M.SIZE_MIN && b.size <= M.SIZE_MAX && b.hardness >= 0 && b.hardness <= 1 && b.flow > 0 && b.flow <= 1 && b.spacing > 0 && b.spacing <= 3, b.id);
    ok(M.BRUSH_CATS.some(c => c.id === b.cat) && (b.cat === 'erase') === !!b.erase, b.id + ' group');
  }
  eq(M.BRUSHES.filter(b => b.erase).map(b => b.id), ['eraser', 'soft-eraser', 'texture-eraser']);
  eq(new Set(M.BRUSHES.map(b => b.id)).size, M.BRUSHES.length);
  ok(M.BRUSHES.length >= 30, 'lots of presets');
  eq(M.brushById('nope').id, 'pencil');
});

await test('pen pressure changes size and flow by each brush\'s amount', () => {
  const ink = M.brushById('ink'), air = M.brushById('airbrush');
  near(M.dabFor(ink, { size: 20, opacity: 1 }, 1).size, 20, 1e-9);
  near(M.dabFor(ink, { size: 20, opacity: 1 }, 0.25).size, 5, 1e-9, 'ink: size follows pressure fully');
  near(M.dabFor(air, { size: 100, opacity: 1 }, 0.1).size, 100, 1e-9, 'airbrush keeps its size');
  near(M.dabFor(air, { size: 100, opacity: 1 }, 0.5).flow, air.flow * 0.5, 1e-9, 'airbrush: flow follows pressure');
  near(M.dabFor(ink, { size: 20, opacity: 1 }, 1, 0.5).size, 10, 1e-9, 'taper');
  ok(M.dabFor(ink, { size: 1, opacity: 1 }, 0).size >= 0.5, 'never vanishes');
});

await test('dabs are evenly spaced, also across segments', () => {
  const pts = [{ x: 0, y: 0, p: 1 }, { x: 7, y: 0, p: 1 }, { x: 10, y: 0, p: 1 }, { x: 30, y: 0, p: 0 }];
  let carry = 0; const xs = [];
  for (let i = 1; i < pts.length; i++) { const r = M.dabsAlong(pts[i - 1], pts[i], 4, carry); carry = r.carry; xs.push(...r.dabs.map(d => d.x)); }
  eq(xs.map(x => Math.round(x * 1000) / 1000), [4, 8, 12, 16, 20, 24, 28]);
  near(M.dabsAlong({ x: 0, y: 0, p: 0 }, { x: 10, y: 0, p: 1 }, 5).dabs[0].p, 0.5, 1e-9, 'pressure interpolated');
  eq(M.dabsAlong({ x: 0, y: 0, p: 1 }, { x: 1, y: 0, p: 1 }, 4).dabs.length, 0, 'short moves wait for the next dab');
});

await test('steadying follows part of the way', () => {
  eq(M.smoothPoint(null, { x: 5, y: 5, p: 1 }, 0.5), { x: 5, y: 5, p: 1 });
  const s = M.smoothPoint({ x: 0, y: 0, p: 1 }, { x: 10, y: 0, p: 1 }, 0.5);
  near(s.x, 5, 1e-9);
  near(M.smoothPoint({ x: 0, y: 0, p: 1 }, { x: 10, y: 0, p: 1 }, 0).x, 10, 1e-9, 'no smoothing = no lag');
});

/* fill */
function img(w, h, fn) { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y), (y * w + x) * 4); return d; }
const at = (d, w, x, y) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];

await test('fill stays inside a closed outline', () => {
  const w = 20, h = 20;
  // A black square outline from (5,5) to (14,14) on transparent.
  const d = img(w, h, (x, y) => ((x === 5 || x === 14) && y >= 5 && y <= 14) || ((y === 5 || y === 14) && x >= 5 && x <= 14) ? [0, 0, 0, 255] : [0, 0, 0, 0]);
  const box = M.floodFill(d, d.slice(), w, h, 10, 10, [255, 0, 0, 255], 32, 0);
  eq(box, { x0: 6, y0: 6, x1: 13, y1: 13 });
  eq(at(d, w, 10, 10), [255, 0, 0, 255]); eq(at(d, w, 2, 2), [0, 0, 0, 0], 'outside untouched'); eq(at(d, w, 5, 10), [0, 0, 0, 255], 'outline kept');
});

await test('fill grows under soft line edges and blends over them', () => {
  const w = 12, h = 3;
  // left half white, a grey anti-aliased pixel at x=6, a black line at x=7, then white
  const d = img(w, h, x => (x < 6 ? [255, 255, 255, 255] : x === 6 ? [128, 128, 128, 255] : x === 7 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const sample = d.slice();
  M.floodFill(d, sample, w, h, 0, 1, [255, 0, 0, 128], 32, 1);
  eq(at(d, w, 0, 1), [255, 127, 127, 255], 'half-opacity red over white');
  ok(at(d, w, 6, 1)[0] > 128 && at(d, w, 6, 1)[1] < 128, 'grew one pixel under the soft edge');
  eq(at(d, w, 7, 1), [0, 0, 0, 255], 'the line itself untouched');
  eq(at(d, w, 9, 1), [255, 255, 255, 255], 'other side untouched');
});

await test('fill: tolerance, see-through areas, outside the picture', () => {
  const w = 10, h = 1;
  const d = img(w, h, x => [x * 10, 0, 0, 255]); // a gentle red ramp
  const n = (t) => { const c = d.slice(); M.floodFill(c, d, w, h, 0, 0, [0, 255, 0, 255], t, 0); let k = 0; for (let x = 0; x < w; x++) if (at(c, w, x, 0)[1] === 255) k++; return k; };
  eq(n(0), 1); eq(n(25), 3); eq(n(255), 10);
  const clear = new Uint8ClampedArray(4 * 4 * 4);
  M.floodFill(clear, clear.slice(), 4, 4, 1, 1, [0, 0, 255, 255], 0, 0);
  eq(at(clear, 4, 3, 3), [0, 0, 255, 255], 'all see-through pixels count as the same');
  eq(M.floodFill(clear, clear, 4, 4, 9, 9, [0, 0, 0, 255]), null);
});

await test('view: fit centres the painting; zooming keeps the point under the pointer', () => {
  const f = M.fitView(1000, 500, 1048, 548, 24);
  eq(f, { zoom: 1, x: 24, y: 24, rot: 0, flip: false, w: 1000 });
  const v = { zoom: 1, x: 24, y: 24 };
  const before = M.toPainting(v, 300, 200);
  const z = M.zoomAt(v, 2.5, 300, 200);
  const after = M.toPainting(z, 300, 200);
  near(after.x, before.x, 1e-9); near(after.y, before.y, 1e-9); near(z.zoom, 2.5, 1e-9);
  eq(M.zoomAt(v, 1e9, 0, 0).zoom, M.ZOOM_MAX);
});

/* ---------- part 2 ---------- */
await test('turned and flipped views: screen ↔ painting round trips; zoom and turn keep the point', () => {
  const v = { zoom: 1.7, x: 40, y: 25, rot: 0.6, flip: true, w: 800 };
  for (const [x, y] of [[0, 0], [800, 600], [123.4, 456.7]]) { const s = M.toScreen(v, x, y), p = M.toPainting(v, s.x, s.y); near(p.x, x, 1e-9); near(p.y, y, 1e-9); }
  const before = M.toPainting(v, 300, 200);
  for (const w of [M.zoomAt(v, 2, 300, 200), M.rotateAt(v, 1.1, 300, 200), M.flipAt(v, 300, 200)]) {
    const after = M.toPainting(w, 300, 200);
    if (w.flip === v.flip) { near(after.x, before.x, 1e-9); near(after.y, before.y, 1e-9); }
  }
  const f = M.flipAt(v, 300, 200);
  eq(f.flip, false); const p2 = M.toPainting(f, 300, 200); near(p2.x, before.x, 1e-9, 'flip keeps the spot under the pointer');
  near(M.rotateAt({ ...v, rot: 3 }, 0.5, 0, 0).rot, 3.5 - 2 * Math.PI, 1e-9, 'angles wrap to −π..π');
});

await test('two-finger gesture: zoom, move and turn about the fingers; snaps straight', () => {
  const v = M.fitView(800, 600, 1000, 800);
  const mid0 = { x: 500, y: 400 }, mid1 = { x: 520, y: 380 };
  const p0 = M.toPainting(v, mid0.x, mid0.y);
  const g = M.gestureView(v, mid0, mid1, 1.5, 0.4);
  const p1 = M.toPainting(g, mid1.x, mid1.y);
  near(p1.x, p0.x, 1e-9); near(p1.y, p0.y, 1e-9); near(g.zoom, v.zoom * 1.5, 1e-9); near(g.rot, 0.4, 1e-9);
  eq(M.gestureView(v, mid0, mid0, 1, 0.05).rot, 0, 'nearly straight snaps to straight');
});

await test('shapes: snapping and outline points', () => {
  const l = M.snapShape('line', { x: 0, y: 0 }, { x: 100, y: 7 });
  near(l.y, 0, 1e-9); near(l.x, Math.hypot(100, 7), 1e-9);
  const d = M.snapShape('line', { x: 0, y: 0 }, { x: 50, y: 48 }); near(d.x, d.y, 1e-9, '45°');
  eq(M.snapShape('rect', { x: 10, y: 10 }, { x: 40, y: 20 }), { x: 40, y: 40 });
  eq(M.snapShape('rect', { x: 10, y: 10 }, { x: -20, y: 20 }), { x: -20, y: 40 });
  const r = M.shapePoints('rect', { x: 10, y: 20 }, { x: 0, y: 0 });
  eq(r, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 }]);
  const e = M.shapePoints('ellipse', { x: 0, y: 0 }, { x: 100, y: 50 });
  ok(e.length > 24); for (const p of e) near(((p.x - 50) / 50) ** 2 + ((p.y - 25) / 25) ** 2, 1, 1e-9);
});

await test('symmetry mirror points', () => {
  eq(M.mirrors('off', 10, 20, 100, 80), []);
  eq(M.mirrors('vertical', 10, 20, 100, 80), [{ x: 90, y: 20 }]);
  eq(M.mirrors('horizontal', 10, 20, 100, 80), [{ x: 10, y: 60 }]);
  eq(M.mirrors('both', 10, 20, 100, 80), [{ x: 90, y: 20 }, { x: 10, y: 60 }, { x: 90, y: 60 }]);
});

await test('colour adjustments: hue turns red to green, brightness, contrast, mask, alpha untouched', () => {
  const src = new Uint8ClampedArray([255, 0, 0, 255, 128, 128, 128, 100, 0, 0, 0, 0]);
  const out = new Uint8ClampedArray(src.length);
  M.adjustPixels(src, out, { hue: 120 });
  eq([...out.slice(0, 4)], [0, 255, 0, 255], 'red → green');
  M.adjustPixels(src, out, { saturation: -100 });
  ok(out[0] === out[1] && out[1] === out[2], 'grey when strength is 0');
  M.adjustPixels(src, out, { brightness: 50 });
  eq([...out.slice(4, 8)], [255, 255, 255, 100], 'brighter, alpha kept');
  M.adjustPixels(src, out, { contrast: 50 });
  eq([...out.slice(4, 8)], [128, 128, 128, 100], 'mid grey stays mid grey');
  M.adjustPixels(src, out, { hue: 120 }, new Uint8Array([0, 255, 255]));
  eq([...out.slice(0, 4)], [255, 0, 0, 255], 'outside the mask unchanged');
  eq([...out.slice(8)], [0, 0, 0, 0]);
});

await test('brush settings overrides apply within range, unknown keys ignored', () => {
  const b = M.brushWith('marker', { hardness: 0.2, spacing: 99, evil: 5, flow: 'x' });
  eq([b.hardness, b.spacing, b.flow, b.evil], [0.2, 3, M.brushById('marker').flow, undefined]);
  eq(M.brushWith('ink', null).size, M.brushById('ink').size);
  for (const id of ['charcoal', 'calligraphy', 'smudge']) ok(M.brushById(id).id === id, id);
});

await test('selection boxes and transformed corners', () => {
  eq(M.polysBox([[{ x: -5, y: 10 }, { x: 50.5, y: 10 }, { x: 20, y: 90 }]], 40, 60), { x: 0, y: 10, w: 40, h: 50 });
  eq(M.polysBox([[{ x: 50, y: 50 }]], 40, 40), null);
  const c = M.transformCorners({ x: 0, y: 0, w: 10, h: 20 }, { dx: 5, dy: 0, sx: 2, sy: 1, rot: Math.PI / 2 });
  const r = c.map(p => [Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6]);
  eq(r, [[20, 0], [20, 20], [0, 20], [0, 0]], 'scaled ×2 wide, turned 90° about the centre (5, 10), moved 5 right');
});

const encode = async blob => 'data:image/png;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
const decode = async url => new Blob([Buffer.from(url.split(',')[1], 'base64')], { type: 'image/png' });

await test('Studio Art file round trip keeps every layer and its settings', async () => {
  const p = M.newPainting({ name: 'Castle', w: 640, h: 480, paper: null });
  p.layers[0].data = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
  p.layers.push(M.newLayer('Shadows', { opacity: 0.5, blend: 'multiply', alphaLock: true, visible: false }));
  p.active = p.layers[1].id;
  const data = await M.toAssetData(p, encode);
  eq([data.width, data.height, data.paper, data.layers.length], [640, 480, null, 2]);
  const back = await M.fromAsset(JSON.parse(JSON.stringify({ kdl: 1, type: 'painting', name: 'Castle', data })), decode);
  eq([back.name, back.w, back.h, back.paper], ['Castle', 640, 480, null]);
  const l = back.layers[1];
  eq([l.name, l.opacity, l.blend, l.alphaLock, l.visible], ['Shadows', 0.5, 'multiply', true, false]);
  eq([...new Uint8Array(await back.layers[0].data.arrayBuffer())], [1, 2, 3]);
  eq(back.layers[1].data, null); eq(back.active, l.id); ok(back.id !== p.id);
});

await test('wrong files give a clear message', async () => {
  const msg = async j => { try { await M.fromAsset(j, decode); return null; } catch (e) { return e.message; } };
  ok(/storyboard file/.test(await msg({ kdl: 1, type: 'storyboard', data: {} })));
  ok(/not a Studio Art/.test(await msg({ x: 1 })));
  eq(M.fileBase('My Castle!'), 'my-castle');
});

/* ---------------- part 3 ---------------- */

await test('PackBits round-trips runs, literals and long rows', () => {
  const rows = [[], [7], [1, 1, 1, 1, 2, 3, 4, 4, 4], Array(300).fill(9), Array.from({ length: 400 }, (_, i) => (i * 37) & 255), [5, 5, 6, 6, 7, 7, 7]];
  for (const r of rows) eq([...F.unpackBits(F.packBits(Uint8Array.from(r)), r.length)], r);
  ok(F.packBits(new Uint8Array(1000)).length < 20, 'empty rows are tiny');
});

/** A minimal PSD reader: header, layer records, channel data (raw or PackBits) and the composite. */
function readPSD(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let p = 0;
  const u8 = () => v.getUint8(p++), u16 = () => { const x = v.getUint16(p); p += 2; return x; }, i16 = () => { const x = v.getInt16(p); p += 2; return x; };
  const u32 = () => { const x = v.getUint32(p); p += 4; return x; }, i32 = () => { const x = v.getInt32(p); p += 4; return x; };
  const skip = () => { const n = u32(); p += n; };
  const str = n => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(u8()); return s; };
  eq(str(4), '8BPS'); eq(u16(), 1); p += 6;
  const channels = u16(), h = u32(), w = u32(), depth = u16(), mode = u16();
  skip(); skip();
  const lmLen = u32(), lmEnd = p + lmLen, liLen = u32(), liEnd = p + liLen;
  const count = i16(), layers = [];
  for (let i = 0; i < Math.abs(count); i++) {
    const top = i32(), left = i32(), bottom = i32(), right = i32(), nc = u16(), ch = [];
    for (let k = 0; k < nc; k++) ch.push({ id: i16(), len: u32() });
    eq(str(4), '8BIM'); const blend = str(4), opacity = u8(), clip = u8(), flags = u8(); u8();
    const exLen = u32(), exEnd = p + exLen; skip(); skip();
    const nl = u8(), name = str(nl); p += (4 - ((nl + 1) % 4)) % 4;
    let uname = null;
    while (p < exEnd) { eq(str(4), '8BIM'); const key = str(4), len = u32(), end = p + len; if (key === 'luni') { const n = u32(); uname = String.fromCharCode(...Array.from({ length: n }, () => u16())); } p = end; }
    p = exEnd;
    layers.push({ top, left, bottom, right, ch, blend, opacity, clip, flags, name, uname });
  }
  for (const l of layers) {
    const lw = l.right - l.left, lh = l.bottom - l.top;
    l.data = {};
    for (const c of l.ch) {
      const start = p, comp = u16(), plane = new Uint8Array(lw * lh);
      if (comp === 1) { const counts = Array.from({ length: lh }, () => u16()); counts.forEach((n, y) => { plane.set(F.unpackBits(buf.subarray(p, p + n), lw), y * lw); p += n; }); }
      else { plane.set(buf.subarray(p, p + lw * lh)); p += lw * lh; }
      eq(p - start, c.len, 'channel length');
      l.data[c.id] = plane;
    }
  }
  ok(p <= liEnd, `channel data ran past the layer info: ${p} > ${liEnd}`); p = liEnd; skip(); eq(p, lmEnd, 'layer section length');
  eq(u16(), 1);
  const counts = Array.from({ length: channels * h }, () => u16()), comp = new Uint8Array(w * h * 4);
  for (let c = 0; c < channels; c++) for (let y = 0; y < h; y++) { const n = counts[c * h + y], row = F.unpackBits(buf.subarray(p, p + n), w); p += n; for (let x = 0; x < w; x++) comp[(y * w + x) * 4 + c] = row[x]; }
  eq(p, buf.length, 'file length');
  return { w, h, channels, depth, mode, count, layers, comp };
}

await test('PSD: header, layers (bounds, blend, opacity, hidden, alpha lock, names) and pixels read back', () => {
  const w = 40, h = 30, mkL = () => new Uint8ClampedArray(w * h * 4);
  const a = mkL(); for (let y = 5; y < 10; y++) for (let x = 3; x < 13; x++) a.set([200, 10, 20, 255], (y * w + x) * 4);
  const b = mkL(); b.set([0, 0, 255, 128], (29 * w + 39) * 4);
  const empty = mkL();
  const comp = mkL(); comp.fill(255);
  const psd = readPSD(F.writePSD({ w, h, composite: comp, layers: [
    { name: 'Ink', rgba: a, opacity: 1, visible: true, blend: 'source-over' },
    { name: 'Shade é 🌙', rgba: b, opacity: 0.5, visible: false, blend: 'multiply', alphaLock: true },
    { name: 'Empty', rgba: empty, opacity: 1, visible: true, blend: 'screen' },
  ] }));
  eq([psd.w, psd.h, psd.channels, psd.depth, psd.mode, psd.count], [40, 30, 4, 8, 3, -3]);
  const [L0, L1, L2] = psd.layers;
  eq([L0.top, L0.left, L0.bottom, L0.right], [5, 3, 10, 13]);
  eq([L0.blend, L0.opacity, L0.flags & 2, L0.name], ['norm', 255, 0, 'Ink']);
  eq([...L0.data[0].slice(0, 3)], [200, 200, 200]); eq(L0.data[-1][0], 255); eq(L0.data[1][0], 10);
  eq([L1.top, L1.left, L1.bottom, L1.right], [29, 39, 30, 40]);
  eq([L1.blend, L1.opacity, L1.flags & 3, L1.name, L1.uname], ['mul ', 128, 3, 'Shade _ __', 'Shade é 🌙']);
  eq([L1.data[2][0], L1.data[-1][0]], [255, 128]);
  eq([L2.top, L2.right, L2.blend, L2.ch.map(c => c.len)], [0, 0, 'scrn', [2, 2, 2, 2]]);
  eq([...psd.comp.slice(0, 4)], [255, 255, 255, 255]);
  for (const k of Object.keys(M.BLENDS.reduce((o, x) => (o[x.id] = 1, o), {}))) ok(F.PSD_BLEND[k], 'blend mode has a PSD key: ' + k);
});

await test('.aseprite header, frame and chunks are well formed (little-endian, sizes add up)', async () => {
  const w = 16, h = 8, rgba = new Uint8ClampedArray(w * h * 4); rgba.set([1, 2, 3, 255], 0);
  const buf = await F.writeAseprite({ w, h, palette: [[1, 2, 3]], layers: [{ name: 'L', rgba }, { name: 'Empty', rgba: new Uint8ClampedArray(w * h * 4) }] }, async u => new Uint8Array(zlib.deflateSync(u)));
  const v = new DataView(buf.buffer);
  eq(v.getUint32(0, true), buf.length); eq(v.getUint16(4, true), 0xa5e0); eq([v.getUint16(8, true), v.getUint16(10, true), v.getUint16(12, true)], [16, 8, 32]);
  eq(v.getUint32(128, true), buf.length - 128); eq(v.getUint16(132, true), 0xf1fa);
  const n = v.getUint32(140, true); let p = 144; const types = [];
  for (let i = 0; i < n; i++) { const size = v.getUint32(p, true); types.push(v.getUint16(p + 4, true)); p += size; }
  eq(p, buf.length); eq(types, [0x2007, 0x0004, 0x2019, 0x2004, 0x2004, 0x2005]); // the empty layer has no cel
});

await test('pixel art colours: median cut, nearest colour, hard edges, sizes', () => {
  const px = new Uint8ClampedArray([255, 0, 0, 255, 250, 5, 5, 255, 0, 0, 255, 255, 5, 5, 250, 255, 9, 9, 9, 10]);
  eq(F.medianCut(px, 8).length, 4, 'few colours are kept as they are');
  const pal = F.medianCut(px, 2); eq(pal.length, 2);
  ok(pal.some(c => c[0] > 200 && c[2] < 20) && pal.some(c => c[2] > 200 && c[0] < 20), 'one red, one blue');
  const q = F.quantize(F.hardAlpha(px.slice()), pal);
  eq(q[19], 0, 'faint pixel became see-through'); eq([q[0], q[1], q[2]], [q[4], q[5], q[6]], 'the reds became one colour');
  eq(F.medianCut(new Uint8ClampedArray(8), 4), []);
  eq(F.pixelSize(1920, 1080, 64), { w: 64, h: 36 }); eq(F.pixelSize(100, 4000, 32), { w: 8, h: 32 }); eq(F.pixelSize(300, 300, 256), { w: 256, h: 256 });
});

await test('thumbnail boxes keep the painting\'s shape, fit and don\'t overlap; guides', () => {
  for (const [w, h, c, r] of [[1920, 1080, 3, 2], [1080, 1920, 2, 2], [2048, 2048, 4, 4]]) {
    const b = F.thumbFrames(w, h, c, r);
    eq(b.length, c * r); eq(b.map(x => x.n), Array.from({ length: c * r }, (_, i) => i + 1));
    for (const x of b) { near(x.w / x.h, w / h, 0.02); ok(x.x >= 0 && x.y >= 0 && x.x + x.w <= w && x.y + x.h <= h, 'inside'); }
    ok(b[1].x >= b[0].x + b[0].w, 'gap between boxes');
  }
  eq(F.guideLines('thirds', 300, 90).map(l => [l.x1, l.y1]), [[100, 0], [200, 0], [0, 30], [0, 60]]);
  eq(F.guideLines('off', 10, 10), []); eq(F.guideLines('diagonal', 10, 20)[1], { x1: 10, y1: 0, x2: 0, y2: 20 });
  eq(M.cleanThumbs({ cols: 3, rows: 2 }), { cols: 3, rows: 2 }); eq(M.cleanThumbs({ cols: 1, rows: 1 }), null); eq(M.cleanThumbs({ cols: 9, rows: '2' }), { cols: 4, rows: 2 }); eq(M.cleanThumbs('x'), null);
  eq(M.normalizePainting({ thumbs: { cols: 2, rows: 2 } }).thumbs, { cols: 2, rows: 2 });
});

await test('timelapse keeps at most 600 frames (first and newest stay) and plays 4–30 a second', () => {
  const f = Array.from({ length: 601 }, (_, i) => i), t = F.thinFrames(f);
  ok(t.length <= 302 && t.length >= 300); eq(t[0], 0); eq(t[t.length - 1], 600);
  eq(F.thinFrames([1, 2, 3]), [1, 2, 3]);
  eq(F.timelapseFps(10, 15), 4); eq(F.timelapseFps(300, 15), 20); eq(F.timelapseFps(6000, 15), 30);
});

await test('sw.js caches every Studio Art file; lab version and reset', () => {
  const sw = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const dir = new URL('../', import.meta.url);
  const want = [];
  for (const sub of ['js', 'css', 'icons']) for (const f of fs.readdirSync(new URL(sub + '/', dir))) want.push(`./studio-art/${sub}/${f}`);
  want.push('./studio-art/manifest.json');
  for (const f of want) ok(sw.includes(`'${f}'`), 'sw.js is missing ' + f);
  ok(sw.includes('...STUDIO_ART'));
  const lab = fs.readFileSync(new URL('../../shared/lab.js', import.meta.url), 'utf8');
  const v = /VERSION = '([\d.]+)'/.exec(lab)[1];
  ok(sw.includes(`kdl-v${v}`)); eq(JSON.parse(fs.readFileSync(new URL('../../version.json', import.meta.url), 'utf8')).version, v);
  ok(lab.includes("'kralnu-studio-art'")); ok(/id: 'studio-art'.*ready: true/.test(lab));
});

/* ---------------------------------------------------------------- v0.19 */

await test('wand regions: connected area, same colour everywhere, tolerance', () => {
  const w = 6, h = 3, d = new Uint8ClampedArray(w * h * 4);
  const set = (x, y, c) => d.set(c, (y * w + x) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, [255, 255, 255, 255]);
  set(0, 0, [255, 0, 0, 255]); set(1, 0, [250, 5, 0, 255]); set(4, 2, [255, 0, 0, 255]);
  const r = M.floodRegion(d, w, h, 0, 0, 10);
  eq([...r.mask].filter(Boolean).length, 2, 'two near-reds joined'); eq([r.x0, r.x1, r.y0, r.y1], [0, 1, 0, 0]);
  eq([...M.floodRegion(d, w, h, 0, 0, 2).mask].filter(Boolean).length, 1, 'tight tolerance');
  const c = M.colourRegion(d, w, h, 0, 0, 10);
  eq([...c.mask].filter(Boolean).length, 3); eq([c.x1, c.y1], [4, 2]);
  eq(M.floodRegion(d, w, h, -1, 0, 10), null);
  // the bucket still behaves exactly as before
  const t = new Uint8ClampedArray(d); ok(M.floodFill(t, d, w, h, 3, 1, [0, 0, 255, 255], 10, 0)); eq([...t.slice((1 * w + 3) * 4, (1 * w + 3) * 4 + 4)], [0, 0, 255, 255]);
});

await test('blur: Gaussian-like, keeps the total, no dark fringe on colour', () => {
  const b = M.gaussBoxes(4); eq(b.length, 3); ok(b.every(r => r >= 1));
  const w = 31, h = 31, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 10; y < 21; y++) for (let x = 10; x < 21; x++) d.set([255, 200, 0, 255], (y * w + x) * 4);
  let before = 0; for (let i = 3; i < d.length; i += 4) before += d[i];
  M.blurRGBA(d, w, h, 2);
  let after = 0; for (let i = 3; i < d.length; i += 4) after += d[i];
  near(after, before, before * 0.03, 'alpha total');
  const edge = (15 * w + 8) * 4; ok(d[edge + 3] > 0 && d[edge + 3] < 255, 'soft edge'); ok(d[edge] > 240 && d[edge + 1] > 180, 'colour kept at the edge: ' + [...d.slice(edge, edge + 4)]);
  const a = new Uint8ClampedArray(d); M.blurRGBA(a, w, h, 0); eq([...a], [...d], 'sigma 0 = nothing');
});

await test('perspective: defaults, cleaning, line families, choosing and snapping to a line', () => {
  const two = A.defaultPersp('two', 1000, 500);
  eq(two.vps.length, 2); ok(two.vps[0].x < 0 && two.vps[1].x > 1000 && two.vps[0].y === two.vps[1].y);
  eq(A.cleanPersp({ kind: 'nope' }), null); eq(A.cleanPersp(null), null);
  const c = A.cleanPersp({ kind: 'three', vps: [{ x: 'a', y: 5 }, { x: 1e12, y: 0 }], density: 999, snap: false }, 100, 100);
  eq(c.vps.length, 3); eq(c.vps[0].y, 5); eq(c.vps[1].x, 2000); eq(c.density, 60); eq(c.snap, false);
  eq(A.lineFamilies(A.defaultPersp('one', 100, 100)).length, 3);
  eq(A.lineFamilies(A.defaultPersp('iso', 100, 100)).map(f => Math.round(f.a * 180 / Math.PI)), [30, 150, 90]);
  // a stroke heading roughly right from (0, 0) in one-point perspective with the point far up-right picks it
  const fam = [{ vp: { x: 100, y: -100 } }, { a: 0 }, { a: Math.PI / 2 }];
  const l1 = A.chooseLine(fam, { x: 0, y: 0 }, { x: 10, y: -9 }); near(l1.dx, Math.SQRT1_2, 1e-9); near(l1.dy, -Math.SQRT1_2, 1e-9);
  const l2 = A.chooseLine(fam, { x: 0, y: 0 }, { x: 10, y: 1 }); eq([l2.dx, Math.round(l2.dy * 1e9)], [1, 0]);
  const l3 = A.chooseLine(fam, { x: 0, y: 0 }, { x: 0.5, y: -10 }); near(Math.abs(l3.dy), 1, 1e-9, 'upright');
  const q = A.projectToLine(l2, { x: 7, y: 5, p: 0.4 }); eq([q.x, Math.round(q.y), q.p], [7, 0, 0.4]);
  eq(A.chooseLine([], { x: 0, y: 0 }, { x: 1, y: 1 }), null);
  ok(A.familyDir({ vp: { x: 3, y: 3 } }, { x: 3, y: 3 }) === null, 'standing on the point');
  const lines = A.perspLines(two, 1000, 500);
  ok(lines.some(l => l.kind === 'horizon') && lines.filter(l => l.kind === 'ray').length >= two.density * 2);
  const bb = A.perspBounds(two, 1000, 500); ok(bb.x < two.vps[0].x && bb.x + bb.w > two.vps[1].x);
});

await test('animation: cleaning, frames and held layers, play order, timing, GIF delays, onion skins, sheet grid', () => {
  const L = ['bg', 'f1', 'f2', 'f3', 'fg'].map(id => ({ id }));
  const a = A.cleanAnim({ on: 1, fps: 500, onion: 9, onionOpacity: 3, loop: 'x', bg: 1, holds: { f2: 3, nope: 4, f1: 1 } }, L);
  eq([a.on, a.fps, a.onion, a.onionOpacity, a.loop, a.bg, a.fg], [true, 60, 3, 1, 'loop', true, false]); eq(a.holds, { f2: 3 });
  eq(A.cleanAnim(null), null);
  a.fg = true;
  eq(A.frameLayers(L, a).map(l => l.id), ['f1', 'f2', 'f3']); eq(A.heldLayers(L, a).map(l => l.id), ['bg', 'fg']);
  eq(A.frameLayers([{ id: 'x' }], a).map(l => l.id), ['x'], 'a single layer is always a frame');
  const fr = A.frameLayers(L, a);
  eq(A.playOrder(fr, 'pingpong'), ['f1', 'f2', 'f3', 'f2']); eq(A.playOrder(fr, 'loop'), ['f1', 'f2', 'f3']);
  a.fps = 10; eq(A.frameTimes(['f1', 'f2'], a), [{ id: 'f1', ms: 100 }, { id: 'f2', ms: 300 }]);
  eq(A.gifDelays([125, 375, 125]), [13, 37, 13]); eq(A.gifDelays([41.67, 41.67, 41.67]).reduce((x, y) => x + y), 13); eq(A.gifDelays([5]), [2]);
  eq(A.onionFrames(3, 0, { onion: 1, onionOpacity: 0.4 }), [{ index: 1, side: 1, alpha: 0.4 }]);
  eq(A.onionFrames(5, 2, { onion: 2, onionOpacity: 0.3 }).map(o => o.index), [1, 3, 0, 4]); eq(A.onionFrames(5, 2, { onion: 0 }), []);
  const g = A.sheetGrid(5, 100, 50); eq([g.cols, g.rows, g.w, g.h], [2, 3, 200, 150]); eq(g.cells[4], { x: 0, y: 100, w: 100, h: 50 });
  eq(A.sheetGrid(1, 10, 10).cols, 1);
});

await test('GIF: indices, LZW and file structure (header, palette, loop, delays, frames)', () => {
  const pal = [[0, 0, 0], [255, 255, 255], [255, 0, 0]];
  const rgba = Uint8ClampedArray.from([255, 0, 0, 255, 250, 250, 250, 255, 0, 0, 0, 10]);
  eq([...F.indexPixels(rgba, 3, pal, { clear: 3 })], [2, 1, 3]);
  eq([...F.indexPixels(rgba, 3, pal)], [2, 1, 0]);
  const bytes = F.writeGIF({ w: 3, h: 1, palette: pal, transparent: true, frames: [{ rgba, delay: 7 }, { rgba, delay: 13 }] });
  eq(String.fromCharCode(...bytes.slice(0, 6)), 'GIF89a'); eq(bytes[6] | bytes[7] << 8, 3);
  eq(bytes[10] & 0x80, 0x80, 'global palette'); eq(bytes[bytes.length - 1], 0x3b);
  const s = Buffer.from(bytes).toString('latin1');
  ok(s.includes('NETSCAPE2.0'), 'loops'); eq((s.match(/\x21\xf9\x04/g) || []).length, 2, 'two frames');
  const gce = s.indexOf('\x21\xf9\x04'); eq(bytes[gce + 4] | bytes[gce + 5] << 8, 7, 'delay'); eq(bytes[gce + 3] & 1, 1, 'see-through flag');
  ok(!Buffer.from(F.writeGIF({ w: 3, h: 1, palette: pal, loop: false, frames: [{ rgba, delay: 5 }] })).toString('latin1').includes('NETSCAPE'), 'plays once');
  // LZW of a long run stays small and ends with the end code
  const run = F.lzw(new Uint8Array(5000), 2); ok(run.length < 200 && run[run.length - 1] === 0);
  eq(F.samplePixels([rgba]).length, 8, 'only opaque pixels sampled');
});

await test('perspective and animation are saved and travel in files; brushes have groups', async () => {
  const p = M.normalizePainting({ w: 500, h: 400, layers: [{ id: 'a' }, { id: 'b' }], persp: { kind: 'one' }, anim: { on: true, fps: 8, holds: { b: 2 } } });
  eq(p.persp.kind, 'one'); eq(p.anim.fps, 8); eq(p.anim.holds, { b: 2 });
  eq(M.normalizePainting({}).persp, null); eq(M.normalizePainting({}).anim, null);
  const data = await M.toAssetData(p, async () => null);
  eq(data.persp.kind, 'one'); eq(data.anim.holds, { b: 2 });
  const back = await M.fromAsset(JSON.parse(JSON.stringify({ kdl: 1, type: 'painting', name: 'x', data })), async () => null);
  eq(back.persp.vps.length, 1); eq(back.anim.on, true); eq(back.anim.holds, { b: 2 });
  for (const c of M.BRUSH_CATS) ok(M.BRUSHES.some(b => b.cat === c.id), c.id + ' has brushes');
  for (const k of ['scatter', 'sizeJitter', 'angleJitter', 'colorJitter']) ok(M.BRUSH_SETTINGS.some(s => s.key === k), k);
  eq(M.brushWith('foliage', { scatter: 99, colorJitter: -1 }).scatter, 3); eq(M.brushWith('foliage', { colorJitter: -1 }).colorJitter, 0);
  eq(M.dabFor({ pressureSize: 1, flow: 1, minSize: 0.1 }, { size: 100, opacity: 1 }, 0).size, 10, 'G-pen never vanishes');
});

await test('shading brushes: lighter/darker to the eye, warm light and cool shadow, hue shift setting only on them', () => {
  const L = c => M.rgbToOklab(...c)[0];
  for (const c of [[200, 60, 60], [60, 160, 70], [70, 90, 200], [128, 128, 128], [240, 220, 120], [30, 30, 40]]) {
    // a step is about a fifth of the way to white (or black), so pale colours move less
    ok(L(M.shadeRGB(...c, 1)) > L(c) + 0.15 * (1 - L(c)), 'lighter ' + c);
    ok(L(M.shadeRGB(...c, -1)) < L(c) * 0.85, 'darker ' + c);
  }
  // A grey: the light step turns warm (more red+green than blue), the shadow step cool (more blue).
  const lit = M.shadeRGB(128, 128, 128, 1, 1), dark = M.shadeRGB(128, 128, 128, -1, 1);
  ok(lit[0] > lit[2] && lit[1] > lit[2], 'warm light ' + lit);
  ok(dark[2] > dark[1], 'cool shadow ' + dark);
  const plain = M.shadeRGB(128, 128, 128, 1, 0);
  ok(Math.abs(plain[0] - plain[2]) <= 1, 'no hue shift = still grey ' + plain);
  eq(M.oklabToRgb(...M.rgbToOklab(12, 200, 99)), [12, 200, 99], 'round trip');
  ok(M.BRUSHES.some(b => b.id === 'shade-light' && b.shade === 1) && M.BRUSHES.some(b => b.id === 'shade-dark' && b.shade === -1));
  eq(M.BRUSH_SETTINGS.find(s => s.key === 'hueShift').only, 'shade');
  eq(M.brushWith('shade-dark', { hueShift: 5 }).hueShift, 1);
});

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
