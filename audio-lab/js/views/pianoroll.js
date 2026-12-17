// Piano roll: notes against time. Draw mode (tap to add, drag to move, drag the right edge to resize,
// double-tap to delete), Select mode (box select), velocity lane, two-finger pan and pinch zoom,
// Ctrl+wheel zoom, scale-lock greying. Drawn on a canvas the size of the screen (virtualised), so long
// clips stay smooth on phones.

import { h } from '../ui.js';
import { isBlack, noteName, inScale, snapToScale } from '../util/music.js';
import { uid, clamp } from '../util/format.js';

const TOP = 108, BOTTOM = 21; // C8 .. A0
const KEYS_W = 46;

export function createPianoRoll(opts) {
  const st = { ppb: 64, rowH: 16, sel: new Set(), dirty: true, box: null };
  const keysCanvas = h('canvas', { class: 'roll-keys-c' });
  const scroller = h('div', { class: 'roll-scroll' });
  const spacer = h('div', { class: 'roll-spacer' });
  scroller.append(spacer);
  const canvas = h('canvas', { class: 'roll-canvas' });
  const velCanvas = h('canvas', { class: 'roll-vel-c' });
  const empty = h('div', { class: 'roll-empty hidden' });
  const el = h('div', { class: 'roll' },
    h('div', { class: 'roll-keys' }, keysCanvas),
    h('div', { class: 'roll-main' }, scroller, canvas, empty),
    h('div', { class: 'roll-vel-lbl dim small' }, 'Vel'),
    h('div', { class: 'roll-vel' }, velCanvas));

  const clip = () => opts.getClip();
  const notes = () => (clip() && clip().notes) || [];
  const widthBeats = () => { const c = clip(); return c ? Math.max(c.contentLength || c.length, (c.offset || 0) + c.length) + 4 : 16; };
  const fit = (cv, w, hgt) => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(hgt * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.width = w + 'px'; cv.style.height = hgt + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); return g;
  };
  const yOf = pitch => (TOP - pitch) * st.rowH - scroller.scrollTop;
  const xOf = beat => beat * st.ppb - scroller.scrollLeft;
  function at(e) {
    const r = scroller.getBoundingClientRect();
    return { beat: (e.clientX - r.left + scroller.scrollLeft) / st.ppb, pitch: TOP - Math.floor((e.clientY - r.top + scroller.scrollTop) / st.rowH), x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function noteAt(beat, pitch) {
    const ns = notes();
    for (let i = ns.length - 1; i >= 0; i--) { const n = ns[i]; if (n.pitch === pitch && beat >= n.start && beat < n.start + n.length) return n; }
    return null;
  }

  function layout() {
    spacer.style.width = widthBeats() * st.ppb + 'px';
    spacer.style.height = (TOP - BOTTOM + 1) * st.rowH + 'px';
    st.dirty = true;
  }

  function draw() {
    const W = scroller.clientWidth, H = scroller.clientHeight;
    if (!W || !H) return;
    const g = fit(canvas, W, H);
    const c = clip(), key = opts.getKey(), locked = opts.isLocked();
    const sx = scroller.scrollLeft, sy = scroller.scrollTop;
    const p0 = TOP - Math.floor(sy / st.rowH), p1 = Math.max(BOTTOM, TOP - Math.ceil((sy + H) / st.rowH));
    for (let p = p0; p >= p1; p--) {
      const y = yOf(p);
      g.fillStyle = locked && !inScale(p, key) ? '#101117' : isBlack(p) ? '#171922' : '#1e202c';
      g.fillRect(0, y, W, st.rowH);
      g.fillStyle = p % 12 === 0 ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.05)';
      g.fillRect(0, y + st.rowH - 1, W, 1);
    }
    const grid = opts.grid(), bpb = opts.beatsPerBar();
    const b0 = Math.floor(sx / st.ppb / grid) * grid, b1 = (sx + W) / st.ppb;
    if (grid * st.ppb >= 6) for (let b = b0; b <= b1; b += grid) {
      const x = Math.round(xOf(b));
      const isBar = Math.abs(b / bpb - Math.round(b / bpb)) < 1e-6, isBeat = Math.abs(b - Math.round(b)) < 1e-6;
      g.fillStyle = isBar ? 'rgba(255,255,255,.28)' : isBeat ? 'rgba(255,255,255,.12)' : 'rgba(255,255,255,.05)';
      g.fillRect(x, 0, 1, H);
    }
    if (c) {
      // shade outside the part that plays
      const cl = c.contentLength || c.length;
      const playFrom = c.loop ? 0 : (c.offset || 0), playTo = c.loop ? cl : (c.offset || 0) + c.length;
      g.fillStyle = 'rgba(0,0,0,.45)';
      if (playFrom > 0) g.fillRect(0, 0, xOf(playFrom), H);
      g.fillRect(xOf(playTo), 0, W, H);
      g.fillStyle = 'rgba(255,181,71,.8)'; g.fillRect(Math.round(xOf(playTo)) - 1, 0, 2, H);
      // notes
      const col = opts.color();
      for (const n of c.notes) {
        const x = xOf(n.start), y = yOf(n.pitch), w = Math.max(3, n.length * st.ppb - 1);
        if (x > W || x + w < 0 || y > H || y + st.rowH < 0) continue;
        g.globalAlpha = 0.45 + 0.55 * n.velocity;
        g.fillStyle = col; g.fillRect(x, y + 1, w, st.rowH - 2);
        g.globalAlpha = 1;
        if (st.sel.has(n.id)) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(x + 1, y + 2, w - 2, st.rowH - 4); }
        if (w > 8) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + w - 4, y + 3, 2, st.rowH - 6); }
        if (st.rowH >= 14 && w > 26) { g.fillStyle = 'rgba(0,0,0,.7)'; g.font = '10px system-ui'; g.fillText(noteName(n.pitch), x + 3, y + st.rowH - 4); }
      }
    }
    const cur = opts.getStepCursor();
    if (cur != null) { g.fillStyle = '#2fd3a0'; g.fillRect(Math.round(xOf(cur)) - 1, 0, 3, H); }
    const ph = opts.getPlayBeat();
    if (ph != null) { g.fillStyle = '#fff'; g.fillRect(Math.round(xOf(ph)), 0, 2, H); }
    if (st.box) {
      const b = st.box;
      g.strokeStyle = '#2fd3a0'; g.lineWidth = 1; g.setLineDash([4, 3]);
      g.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      g.setLineDash([]);
    }
    drawKeys(H, p0, p1, key, locked);
    drawVel(W);
  }

  function drawKeys(H, p0, p1, key, locked) {
    const g = fit(keysCanvas, KEYS_W, H);
    for (let p = p0; p >= p1; p--) {
      const y = yOf(p);
      g.fillStyle = isBlack(p) ? '#2a2c38' : '#d9dbe6';
      if (locked && !inScale(p, key)) g.fillStyle = isBlack(p) ? '#1c1d25' : '#7b7e8e';
      g.fillRect(0, y, KEYS_W, st.rowH - 1);
      if (p % 12 === 0 || st.rowH >= 20) { g.fillStyle = isBlack(p) ? '#ccc' : '#222'; g.font = '10px system-ui'; g.fillText(noteName(p), 3, y + st.rowH - 4); }
    }
  }
  function drawVel(W) {
    const H = velCanvas.parentNode.clientHeight || 52;
    const g = fit(velCanvas, W, H);
    g.fillStyle = '#14151d'; g.fillRect(0, 0, W, H);
    const col = opts.color();
    for (const n of notes()) {
      const x = xOf(n.start);
      if (x < -6 || x > W) continue;
      const hh = n.velocity * (H - 6);
      g.fillStyle = st.sel.has(n.id) ? '#fff' : col;
      g.fillRect(x, H - hh, 4, hh);
      g.fillRect(x - 2, H - hh, 8, 2);
    }
  }

  /* ---------- editing ---------- */
  const snapB = b => { const gr = opts.grid(); return opts.snap() ? Math.round(b / gr) * gr : b; };
  const floorB = b => { const gr = opts.grid(); return opts.snap() ? Math.floor(b / gr) * gr : b; };
  const fixPitch = p => clamp(opts.isLocked() ? snapToScale(p, opts.getKey()) : p, BOTTOM, TOP);
  let drag = null, lastTap = { t: 0, id: null };

  scroller.addEventListener('pointerdown', e => {
    if (e.button > 0 || pinch) return;
    const c = clip(); if (!c) return;
    const a = at(e);
    const n = noteAt(a.beat, a.pitch);
    scroller.setPointerCapture(e.pointerId);
    if (n) {
      const now = performance.now();
      if (lastTap.id === n.id && now - lastTap.t < 350) { // double tap → delete
        opts.edit('Delete note', cl => { cl.notes = cl.notes.filter(x => x.id !== n.id); });
        st.sel.delete(n.id); lastTap = { t: 0, id: null }; refresh(); return;
      }
      lastTap = { t: now, id: n.id };
      if (e.shiftKey) { st.sel.has(n.id) ? st.sel.delete(n.id) : st.sel.add(n.id); refresh(); return; }
      if (!st.sel.has(n.id)) { st.sel.clear(); st.sel.add(n.id); }
      const edgePx = (n.start + n.length) * st.ppb - (a.beat * st.ppb);
      const mode = edgePx < Math.min(12, n.length * st.ppb * 0.4) ? 'resize' : 'move';
      const orig = new Map(notes().filter(x => st.sel.has(x.id)).map(x => [x.id, { ...x }]));
      drag = { mode, a0: a, n0: { ...n }, orig, moved: false, lastPitch: n.pitch, id: e.pointerId };
      opts.audition(n.pitch, n.velocity);
      refresh();
      return;
    }
    if (opts.tool() === 'select' || e.shiftKey) {
      if (!e.shiftKey) st.sel.clear();
      st.box = { x0: a.x, y0: a.y, x1: a.x, y1: a.y, b0: a.beat, p0: a.pitch };
      drag = { mode: 'box', id: e.pointerId };
      refresh(); return;
    }
    // draw a new note
    const pitch = fixPitch(a.pitch);
    const nn = { id: uid(), pitch, start: Math.max(0, floorB(a.beat)), length: opts.noteLength(), velocity: opts.velocity() };
    opts.begin('Add note');
    opts.live(cl => { cl.notes.push(nn); });
    st.sel.clear(); st.sel.add(nn.id);
    drag = { mode: 'resize', a0: a, n0: { ...nn }, orig: new Map([[nn.id, { ...nn }]]), moved: true, created: true, lastPitch: pitch, id: e.pointerId };
    opts.audition(pitch, nn.velocity);
    refresh();
  });

  scroller.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const a = at(e);
    if (drag.mode === 'box') {
      Object.assign(st.box, { x1: a.x, y1: a.y });
      const bA = Math.min(st.box.b0, a.beat), bB = Math.max(st.box.b0, a.beat), pA = Math.min(st.box.p0, a.pitch), pB = Math.max(st.box.p0, a.pitch);
      st.sel = new Set(notes().filter(n => n.pitch >= pA && n.pitch <= pB && n.start + n.length > bA && n.start < bB).map(n => n.id));
      st.dirty = true; return;
    }
    const dBeat = a.beat - drag.a0.beat, dPitch = a.pitch - drag.a0.pitch;
    if (!drag.moved) { if (Math.abs(dBeat * st.ppb) < 4 && dPitch === 0) return; drag.moved = true; opts.begin(drag.mode === 'move' ? 'Move notes' : 'Resize notes'); }
    if (drag.mode === 'move') {
      const newStart = snapB(drag.n0.start + dBeat), d = newStart - drag.n0.start;
      const minStart = Math.min(...[...drag.orig.values()].map(o => o.start));
      const dd = Math.max(-minStart, d);
      opts.live(cl => { for (const n of cl.notes) { const o = drag.orig.get(n.id); if (o) { n.start = o.start + dd; n.pitch = fixPitch(o.pitch + dPitch); } } });
      const lead = fixPitch(drag.n0.pitch + dPitch);
      if (lead !== drag.lastPitch) { opts.auditionOff(drag.lastPitch); opts.audition(lead, drag.n0.velocity); drag.lastPitch = lead; }
    } else {
      const gr = opts.snap() ? opts.grid() : 0.03;
      opts.live(cl => { for (const n of cl.notes) { const o = drag.orig.get(n.id); if (o) n.length = Math.max(gr, opts.snap() ? Math.round((o.length + dBeat) / gr) * gr : o.length + dBeat); } });
    }
    st.dirty = true;
  });
  const endDrag = e => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    if (drag.mode === 'box') { st.box = null; }
    else { opts.auditionOff(drag.lastPitch); if (drag.moved) { opts.end(); lastTap = { t: 0, id: null }; } } // a drag is not the first tap of a double-tap
    drag = null; refresh();
  };
  scroller.addEventListener('pointerup', endDrag);
  scroller.addEventListener('pointercancel', endDrag);
  scroller.addEventListener('scroll', () => { st.dirty = true; }, { passive: true });

  // velocity lane: drag to paint velocities
  let vdrag = false;
  const setVel = e => {
    const r = velCanvas.getBoundingClientRect();
    const beat = (e.clientX - r.left + scroller.scrollLeft) / st.ppb;
    const v = clamp(1 - (e.clientY - r.top) / r.height, 0.05, 1);
    const tol = 8 / st.ppb;
    opts.live(cl => {
      const hit = cl.notes.filter(n => Math.abs(n.start - beat) < tol);
      const useSel = hit.some(n => st.sel.has(n.id));
      for (const n of hit) if (!useSel || st.sel.has(n.id)) n.velocity = v;
    });
    st.dirty = true;
  };
  velCanvas.addEventListener('pointerdown', e => { if (!clip()) return; vdrag = true; velCanvas.setPointerCapture(e.pointerId); opts.begin('Velocity'); setVel(e); });
  velCanvas.addEventListener('pointermove', e => { if (vdrag) setVel(e); });
  const vEnd = () => { if (vdrag) { vdrag = false; opts.end(); refresh(); } };
  velCanvas.addEventListener('pointerup', vEnd); velCanvas.addEventListener('pointercancel', vEnd);

  // zoom: ctrl+wheel; two-finger pan + pinch
  scroller.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.003), 1, e.clientX); }
  }, { passive: false });
  let pinch = null;
  scroller.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      const [a, b] = e.touches;
      pinch = { dx: Math.abs(a.clientX - b.clientX) || 1, dy: Math.abs(a.clientY - b.clientY) || 1, cx: (a.clientX + b.clientX) / 2, cy: (a.clientY + b.clientY) / 2, ppb: st.ppb, rowH: st.rowH, sl: scroller.scrollLeft, stp: scroller.scrollTop };
      if (drag) { if (drag.moved && drag.mode !== 'box') opts.end(); drag = null; st.box = null; }
    }
  }, { passive: true });
  scroller.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const [a, b] = e.touches;
    const dx = Math.abs(a.clientX - b.clientX) || 1, dy = Math.abs(a.clientY - b.clientY) || 1;
    const cx = (a.clientX + b.clientX) / 2, cy = (a.clientY + b.clientY) / 2;
    const fx = dx > 40 ? dx / pinch.dx : 1, fy = dy > 40 ? dy / pinch.dy : 1;
    const r = scroller.getBoundingClientRect();
    const beat = (pinch.cx - r.left + pinch.sl) / pinch.ppb, row = (pinch.cy - r.top + pinch.stp) / pinch.rowH;
    st.ppb = clamp(pinch.ppb * fx, 12, 400); st.rowH = clamp(pinch.rowH * fy, 9, 32);
    layout();
    scroller.scrollLeft = beat * st.ppb - (cx - r.left);
    scroller.scrollTop = row * st.rowH - (cy - r.top);
  }, { passive: false });
  scroller.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });

  function zoom(fx, fy = 1, clientX) {
    const r = scroller.getBoundingClientRect();
    const ax = (clientX ?? r.left + r.width / 2) - r.left;
    const beat = (ax + scroller.scrollLeft) / st.ppb;
    st.ppb = clamp(st.ppb * fx, 12, 400); st.rowH = clamp(st.rowH * fy, 9, 32);
    layout();
    scroller.scrollLeft = beat * st.ppb - ax;
  }

  function refresh() {
    const c = clip();
    empty.classList.toggle('hidden', !!c);
    if (!c) empty.replaceChildren(h('div', {}, opts.emptyMessage()));
    // drop selections of notes that no longer exist
    const ids = new Set(notes().map(n => n.id));
    for (const id of [...st.sel]) if (!ids.has(id)) st.sel.delete(id);
    layout();
  }

  /** Scroll so the given pitch range is visible (or C3–C5 by default). */
  function centre(pitch = 60) { scroller.scrollTop = Math.max(0, (TOP - pitch) * st.rowH - scroller.clientHeight / 2); }

  return {
    el, refresh, centre, zoom,
    frame() { if (st.dirty || opts.isLive()) { st.dirty = false; draw(); } },
    get selection() { return st.sel; },
    selectAll() { st.sel = new Set(notes().map(n => n.id)); st.dirty = true; },
    clearSelection() { st.sel.clear(); st.dirty = true; },
    setSelection(ids) { st.sel = new Set(ids); st.dirty = true; },
    scrollToBeat(b) { scroller.scrollLeft = Math.max(0, b * st.ppb - 40); },
    /** Show the clip's notes: centre on the middle of their range (or `fallback` when it has none). */
    centreOnNotes(fallback = 60) {
      const ns = notes();
      if (!ns.length) { centre(fallback); return; }
      let lo = 127, hi = 0;
      for (const n of ns) { if (n.pitch < lo) lo = n.pitch; if (n.pitch > hi) hi = n.pitch; }
      centre(Math.round((lo + hi) / 2));
    },
    /** Keep a pitch on screen (when a note is played that's above or below the view). */
    ensurePitch(p) {
      const y = (TOP - p) * st.rowH - scroller.scrollTop;
      if (y < 0 || y > scroller.clientHeight - st.rowH) centre(p);
    },
    /** Page along with the playhead (content beat) when it reaches the right edge or is off to the left. */
    follow(b) {
      if (b == null || !scroller.clientWidth) return;
      const x = b * st.ppb - scroller.scrollLeft, w = scroller.clientWidth;
      if (x < 0 || x > w * 0.92) scroller.scrollLeft = Math.max(0, b * st.ppb - w * 0.08);
    },
    markDirty() { st.dirty = true; },
  };
}
