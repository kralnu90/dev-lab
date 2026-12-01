// The map canvas: draws the map (cached chunks), grid, collision overlay and tool previews, and
// turns pointer input into cell events for the editor.
//
// Touch:  one finger = use the tool · two fingers = pan + pinch zoom · two-finger tap = undo,
//         three-finger tap = redo.
// Mouse:  left = tool · right or middle drag (or Space + drag) = pan · wheel = zoom.
import { CHUNK, ctx2d } from './render.js';
import { collisionGrid, tileOf, animFrame, objectStyle, isPoint } from './model.js';

const MIN_ZOOM = 0.1, MAX_ZOOM = 64;

export class MapView {
  /**
   * opts: getProject(), sheet (TileSheet), cache (LayerCache), state (editor state object),
   *       onDown(cell, e), onMove(cell, e), onUp(cell, e), onCancel(), onHover(cell|null), onUndo(), onRedo(), onViewChange()
   */
  constructor(host, opts) {
    this.o = opts;
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'map-canvas';
    this.canvas.setAttribute('aria-label', 'Map. Draw with one finger, pan and zoom with two.');
    this.canvas.tabIndex = 0;
    host.append(this.canvas);
    this.zoom = 2; this.ox = 0; this.oy = 0;
    this.pointers = new Map();
    this.mode = null;            // 'tool' | 'pan' | 'pinch'
    this.hover = null;
    this.preview = null;         // { kind:'rect'|'stamp'|'pick', ... } drawn on top
    this.space = false;
    this.tapInfo = null;         // multi-finger tap detection
    this.collision = null;       // cached collision grid when the overlay is on
    this.animCells = null;       // Map layerId → Int32Array of cells with animated tiles (null = rebuild)
    this.t0 = performance.now();
    this.dirty = true;
    this._raf = 0;
    this._bind();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this._raf);
    this.ro.disconnect();
    window.removeEventListener('keydown', this._kd); window.removeEventListener('keyup', this._ku);
    this.canvas.remove();
  }

  resize() {
    const r = this.host.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    const oldW = this.cssW, oldH = this.cssH;
    this.cssW = Math.max(1, r.width); this.cssH = Math.max(1, r.height);
    // Keep whatever was in the middle in the middle (side panel opening, phone rotating).
    if (this._fitted && oldW) { this.ox += (this.cssW - oldW) / 2; this.oy += (this.cssH - oldH) / 2; }
    this.canvas.width = Math.round(this.cssW * this.dpr); this.canvas.height = Math.round(this.cssH * this.dpr);
    this.canvas.style.width = this.cssW + 'px'; this.canvas.style.height = this.cssH + 'px';
    if (!this._fitted && this.cssW > 10) { this._fitted = true; if (!this.restoreView()) this.fit(); }
    this.requestDraw();
  }

  /* ---------- view ---------- */
  mapPx() { const p = this.o.getProject(); return { w: p.map.w * p.tileW, h: p.map.h * p.tileH }; }
  fit() {
    const { w, h } = this.mapPx();
    const pad = 24;
    let z = Math.min((this.cssW - pad * 2) / w, (this.cssH - pad * 2) / h);
    z = z >= 1 ? Math.floor(z) : z; // whole-number zoom keeps pixels even
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    this.ox = Math.round((this.cssW - w * this.zoom) / 2); this.oy = Math.round((this.cssH - h * this.zoom) / 2);
    this.viewChanged();
  }
  restoreView() {
    const v = this.o.getProject().view;
    if (!v) return false;
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom)); this.ox = v.x; this.oy = v.y;
    // Don't restore a view that leaves the map completely off screen.
    const { w, h } = this.mapPx();
    if (this.ox > this.cssW || this.oy > this.cssH || this.ox + w * this.zoom < 0 || this.oy + h * this.zoom < 0) return false;
    this.viewChanged();
    return true;
  }
  zoomAt(factor, sx, sy) {
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    const k = z / this.zoom;
    this.ox = sx - (sx - this.ox) * k; this.oy = sy - (sy - this.oy) * k; this.zoom = z;
    this.viewChanged();
  }
  zoomStep(dir) {
    const levels = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
    let z = dir > 0 ? levels.find(l => l > this.zoom + 1e-6) : [...levels].reverse().find(l => l < this.zoom - 1e-6);
    if (!z) return;
    this.zoomAt(z / this.zoom, this.cssW / 2, this.cssH / 2);
  }
  viewChanged() {
    const p = this.o.getProject();
    p.view = { zoom: this.zoom, x: Math.round(this.ox), y: Math.round(this.oy) };
    this.o.onViewChange && this.o.onViewChange();
    this.requestDraw();
  }

  toCell(sx, sy) {
    const p = this.o.getProject();
    const mx = (sx - this.ox) / this.zoom, my = (sy - this.oy) / this.zoom;
    return { x: Math.floor(mx / p.tileW), y: Math.floor(my / p.tileH), px: mx, py: my }; // px/py: map pixels (objects)
  }
  local(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  /* ---------- drawing ---------- */
  requestDraw() {
    this.dirty = true;
    if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; if (this.dirty) this.draw(); });
  }
  refreshCollision() { this.collision = null; this.animCells = null; this.requestDraw(); }

  /** Tiles with an animation, when animations are playing (else null). Kept in sync with the cache. */
  animSet() {
    const p = this.o.getProject();
    if (!this.o.state.playAnims) return null;
    const s = new Set();
    p.tiles.forEach((t, i) => { if (t.anim) s.add(i); });
    return s.size ? s : null;
  }

  draw() {
    this.dirty = false;
    const p = this.o.getProject(), st = this.o.state, g = ctx2d(this.canvas), dpr = this.dpr;
    const tw = p.tileW, th = p.tileH, z = this.zoom;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = getComputedStyle(this.canvas).getPropertyValue('--canvas-bg') || '#0d0e14';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    const mw = p.map.w * tw * z, mh = p.map.h * th * z;

    // Map background: checkerboard (transparent) or a flat colour.
    g.save();
    g.beginPath(); g.rect(this.ox, this.oy, mw, mh); g.clip();
    if (st.bg === 'checker') {
      const s = Math.max(4, Math.min(16, tw * z / 2));
      g.fillStyle = '#2b2d3a'; g.fillRect(this.ox, this.oy, mw, mh);
      g.fillStyle = '#353849';
      const x0 = Math.max(0, Math.floor(-this.ox / s)), y0 = Math.max(0, Math.floor(-this.oy / s));
      const x1 = Math.min(Math.ceil(mw / s), Math.ceil((this.cssW - this.ox) / s)), y1 = Math.min(Math.ceil(mh / s), Math.ceil((this.cssH - this.oy) / s));
      for (let y = y0; y < y1; y++) for (let x = x0 + ((x0 + y) & 1); x < x1; x += 2) g.fillRect(this.ox + x * s, this.oy + y * s, s, s);
    } else {
      g.fillStyle = st.bg || '#2b2d3a'; g.fillRect(this.ox, this.oy, mw, mh);
    }

    // Layers, bottom first, by visible chunks.
    const cs = CHUNK;
    const cx0 = Math.max(0, Math.floor(-this.ox / (cs * tw * z))), cy0 = Math.max(0, Math.floor(-this.oy / (cs * th * z)));
    const cx1 = Math.min(Math.ceil(p.map.w / cs) - 1, Math.floor((this.cssW - this.ox) / (cs * tw * z)));
    const cy1 = Math.min(Math.ceil(p.map.h / cs) - 1, Math.floor((this.cssH - this.oy) / (cs * th * z)));
    const anim = this.animSet();
    this.o.cache.setSkip(anim);
    if (anim && !this.animCells) {
      this.animCells = new Map();
      for (const l of p.map.layers) {
        const list = [];
        for (let i = 0; i < l.data.length; i++) if (l.data[i] >= 0 && anim.has(tileOf(l.data[i]))) list.push(i);
        if (list.length) this.animCells.set(l.id, Int32Array.from(list));
      }
    }
    const now = performance.now() - this.t0;
    let animating = false;
    p.map.layers.forEach((l, li) => {
      if (!l.visible) return;
      const dim = st.focusLayer && li !== st.layer;
      g.globalAlpha = l.opacity * (dim ? 0.3 : 1);
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = this.o.cache.get(p, l, cx, cy, this.o.sheet);
        if (c.empty) continue;
        g.drawImage(c.canvas, Math.round(this.ox + cx * cs * tw * z), Math.round(this.oy + cy * cs * th * z), c.canvas.width * z, c.canvas.height * z);
      }
      // Animated tiles are left out of the cache and drawn live, frame by frame.
      const list = anim && this.animCells.get(l.id);
      if (list) for (const i of list) {
        const x = i % p.map.w, y = (i - x) / p.map.w;
        const X = this.ox + x * tw * z, Y = this.oy + y * th * z;
        if (X > this.cssW || Y > this.cssH || X + tw * z < 0 || Y + th * z < 0) continue;
        const v = l.data[i], t = tileOf(v);
        animating = true;
        this.o.sheet.draw(g, (v & ~0xFFFFFF) | animFrame(p.tiles, t, now), X, Y, tw * z, th * z);
      }
    });
    g.globalAlpha = 1;
    if (animating) this.requestDraw(); // keep the animation running

    // Collision overlay.
    if (st.showCollision) {
      if (!this.collision || this.collision.length !== p.map.w * p.map.h) this.collision = collisionGrid(p);
      const cg = this.collision;
      const vx0 = Math.max(0, Math.floor(-this.ox / (tw * z))), vy0 = Math.max(0, Math.floor(-this.oy / (th * z)));
      const vx1 = Math.min(p.map.w - 1, Math.floor((this.cssW - this.ox) / (tw * z))), vy1 = Math.min(p.map.h - 1, Math.floor((this.cssH - this.oy) / (th * z)));
      for (let y = vy0; y <= vy1; y++) for (let x = vx0; x <= vx1; x++) {
        const c = cg[y * p.map.w + x];
        if (!c) continue;
        const X = this.ox + x * tw * z, Y = this.oy + y * th * z;
        if (c === 1) { g.fillStyle = 'rgba(255,70,90,.38)'; g.fillRect(X, Y, tw * z, th * z); }
        else { g.fillStyle = 'rgba(80,200,255,.8)'; g.fillRect(X, Y, tw * z, Math.max(2, th * z * 0.15)); }
      }
    }
    g.restore();

    // Grid.
    if (st.showGrid && tw * z >= 6) {
      g.strokeStyle = tw * z >= 16 ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.09)';
      g.lineWidth = 1 / dpr;
      g.beginPath();
      const gx0 = Math.max(0, Math.floor(-this.ox / (tw * z))), gx1 = Math.min(p.map.w, Math.ceil((this.cssW - this.ox) / (tw * z)));
      const gy0 = Math.max(0, Math.floor(-this.oy / (th * z))), gy1 = Math.min(p.map.h, Math.ceil((this.cssH - this.oy) / (th * z)));
      for (let x = gx0; x <= gx1; x++) { const X = Math.round((this.ox + x * tw * z) * dpr) / dpr + 0.5 / dpr; g.moveTo(X, Math.max(this.oy, 0)); g.lineTo(X, Math.min(this.oy + mh, this.cssH)); }
      for (let y = gy0; y <= gy1; y++) { const Y = Math.round((this.oy + y * th * z) * dpr) / dpr + 0.5 / dpr; g.moveTo(Math.max(this.ox, 0), Y); g.lineTo(Math.min(this.ox + mw, this.cssW), Y); }
      g.stroke();
    }
    if (st.showObjects !== false) this.drawObjects(g, p);
    // Map border.
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1;
    g.strokeRect(Math.round(this.ox) - 0.5, Math.round(this.oy) - 0.5, Math.round(mw) + 1, Math.round(mh) + 1);

    this.drawPreview(g, p);
  }

  drawPreview(g, p) {
    const tw = p.tileW * this.zoom, th = p.tileH * this.zoom;
    const cellRect = (x0, y0, x1, y1) => {
      const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
      return [this.ox + xa * tw, this.oy + ya * th, (xb - xa + 1) * tw, (yb - ya + 1) * th];
    };
    const pv = this.preview, st0 = this.o.state;
    if (st0.selection) {
      const sel = pv && pv.kind === 'move' ? { x0: pv.x0 + pv.dx, y0: pv.y0 + pv.dy, x1: pv.x1 + pv.dx, y1: pv.y1 + pv.dy } : st0.selection;
      const r = cellRect(sel.x0, sel.y0, sel.x1, sel.y1);
      g.lineWidth = 2;
      g.setLineDash([6, 4]); g.lineDashOffset = 0;
      g.strokeStyle = '#000'; g.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2);
      g.strokeStyle = '#fff'; g.lineDashOffset = 5; g.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2);
      g.setLineDash([]); g.lineDashOffset = 0;
      this.label(g, `${sel.x1 - sel.x0 + 1} × ${sel.y1 - sel.y0 + 1}`, r[0], r[1] - 6);
    }
    if (pv && pv.kind === 'move') {
      const src = cellRect(pv.x0, pv.y0, pv.x1, pv.y1);
      g.fillStyle = 'rgba(13,14,20,.7)'; g.fillRect(src[0], src[1], src[2], src[3]);
      this.drawStamp(g, p, pv.stamp, pv.x0 + pv.dx, pv.y0 + pv.dy, pv.x1 + pv.dx, pv.y1 + pv.dy, 0.9, true);
      return;
    }
    if (pv && pv.kind === 'line') {
      g.save(); g.globalAlpha = 0.65;
      for (const [x, y, v] of pv.cells) {
        if (x < 0 || y < 0 || x >= p.map.w || y >= p.map.h) continue;
        const X = this.ox + x * tw, Y = this.oy + y * th;
        if (v >= 0) this.o.sheet.draw(g, v, X, Y, tw, th); else { g.fillStyle = 'rgba(255,90,110,.35)'; g.fillRect(X, Y, tw, th); }
      }
      g.restore();
      return;
    }
    if (pv && pv.kind === 'rect') {
      const r = cellRect(pv.x0, pv.y0, pv.x1, pv.y1);
      if (pv.stamp) this.drawStamp(g, p, pv.stamp, pv.x0, pv.y0, pv.x1, pv.y1, 0.6);
      g.strokeStyle = pv.color || '#ffd23f'; g.lineWidth = 2; g.setLineDash([6, 4]);
      g.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2); g.setLineDash([]);
      const w = Math.abs(pv.x1 - pv.x0) + 1, h = Math.abs(pv.y1 - pv.y0) + 1;
      this.label(g, `${w} × ${h}`, r[0], r[1] - 6);
      return;
    }
    // Hover ghost (mouse/pen hover, not touch).
    const hv = this.hover, st = this.o.state;
    if (!hv || this.mode || st.tool === 'select' || st.tool === 'objects') return;
    const sz = st.tool === 'brush' && st.stamp ? st.stamp : { w: 1, h: 1 };
    if (st.tool === 'brush' && st.stamp) this.drawStamp(g, p, st.stamp, hv.x, hv.y, hv.x + sz.w - 1, hv.y + sz.h - 1, 0.55);
    const r = cellRect(hv.x, hv.y, hv.x + sz.w - 1, hv.y + sz.h - 1);
    g.strokeStyle = st.tool === 'erase' ? '#ff6b7f' : '#ffffff'; g.lineWidth = 1.5;
    g.strokeRect(r[0] + 0.75, r[1] + 0.75, r[2] - 1.5, r[3] - 1.5);
  }

  /** Objects: points as a dot with their icon, areas as a tinted box; labels when zoomed in enough. */
  drawObjects(g, p) {
    const st = this.o.state, z = this.zoom, list = p.map.objects || [];
    if (!list.length) return;
    const drag = this.preview && this.preview.kind === 'object' ? this.preview : null;
    g.save();
    g.font = '600 11px system-ui, sans-serif'; g.textBaseline = 'middle';
    const labels = []; // drawn last, so a dot never covers a name
    for (const o0 of list) {
      const o = drag && drag.id === o0.id ? { ...o0, x: drag.x, y: drag.y, w: drag.w ?? o0.w, h: drag.h ?? o0.h } : o0;
      const s = objectStyle(o.type), X = this.ox + o.x * z, Y = this.oy + o.y * z, sel = st.object === o.id;
      if (isPoint(o)) {
        const r = Math.max(7, Math.min(14, p.tileW * z * 0.35));
        g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(X, Y, r + 2, 0, Math.PI * 2); g.fill();
        g.fillStyle = s.color; g.beginPath(); g.arc(X, Y, r, 0, Math.PI * 2); g.fill();
        if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(X, Y, r + 4, 0, Math.PI * 2); g.stroke(); }
        g.font = `${Math.round(r * 1.2)}px system-ui, sans-serif`; g.textAlign = 'center';
        g.fillText(s.icon, X, Y + 1);
        g.font = '600 11px system-ui, sans-serif'; g.textAlign = 'left';
        if (o.name && (sel || z * p.tileW >= 40)) labels.push([o.name, X + r + 4, Y]);
      } else {
        const W = o.w * z, H = o.h * z;
        g.fillStyle = s.color + '33'; g.fillRect(X, Y, W, H);
        g.strokeStyle = sel ? '#fff' : s.color; g.lineWidth = sel ? 2.5 : 1.5; g.setLineDash(sel ? [] : [5, 3]);
        g.strokeRect(X + 0.75, Y + 0.75, W - 1.5, H - 1.5); g.setLineDash([]);
        if (sel || z * p.tileW >= 24) labels.push([`${s.icon} ${o.name || s.label}`, X + 4, Y + 10]);
        if (sel) { g.fillStyle = '#fff'; g.fillRect(X + W - 7, Y + H - 7, 10, 10); } // resize handle
      }
    }
    g.font = '600 11px system-ui, sans-serif'; g.textAlign = 'left';
    for (const [t, x, y] of labels) this.tag(g, t, x, y);
    g.restore();
  }
  tag(g, text, x, y) {
    const w = g.measureText(text).width + 8;
    g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x, y - 8, w, 16);
    g.fillStyle = '#fff'; g.fillText(text, x + 4, y);
  }

  /** Stamp pattern over a cell rectangle, semi-transparent. */
  drawStamp(g, p, stamp, x0, y0, x1, y1, alpha, emptyClear = false) {
    const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
    const tw = p.tileW * this.zoom, th = p.tileH * this.zoom;
    g.save(); g.globalAlpha = alpha;
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      if (x < 0 || y < 0 || x >= p.map.w || y >= p.map.h) continue;
      const t = stamp.cells[(((y - ya) % stamp.h) * stamp.w) + ((x - xa) % stamp.w)];
      const X = this.ox + x * tw, Y = this.oy + y * th;
      if (t >= 0) this.o.sheet.draw(g, t, X, Y, tw, th);
      else if (!emptyClear) { g.fillStyle = 'rgba(255,90,110,.35)'; g.fillRect(X, Y, tw, th); }
    }
    g.restore();
  }

  label(g, text, x, y) {
    g.font = '600 12px system-ui, sans-serif';
    const w = g.measureText(text).width + 10;
    y = Math.max(18, y); x = Math.max(4, Math.min(this.cssW - w - 4, x));
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(x, y - 15, w, 19);
    g.fillStyle = '#fff'; g.fillText(text, x + 5, y);
  }

  /* ---------- input ---------- */
  _bind() {
    const c = this.canvas;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => this._down(e));
    c.addEventListener('pointermove', e => this._move(e));
    c.addEventListener('pointerup', e => this._up(e));
    c.addEventListener('pointercancel', e => this._up(e, true));
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.pointers.size) { this.hover = null; this.o.onHover && this.o.onHover(null); this.requestDraw(); } });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const { x, y } = this.local(e);
      if (e.shiftKey && !e.ctrlKey) { this.ox -= e.deltaY || e.deltaX; this.viewChanged(); return; }
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.zoomAt(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0025)), x, y);
    }, { passive: false });
    this._kd = e => { if (e.code === 'Space' && !e.repeat && document.activeElement?.tagName !== 'INPUT') { this.space = true; c.style.cursor = 'grab'; } };
    this._ku = e => { if (e.code === 'Space') { this.space = false; c.style.cursor = ''; } };
    window.addEventListener('keydown', this._kd); window.addEventListener('keyup', this._ku);
  }

  _down(e) {
    this.canvas.focus({ preventScroll: true });
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const pt = this.local(e);
    this.pointers.set(e.pointerId, { ...pt, sx: pt.x, sy: pt.y, type: e.pointerType });
    const n = this.pointers.size;
    if (e.pointerType === 'touch') {
      if (!this.tapInfo || n === 1) this.tapInfo = { t: performance.now(), max: n, moved: false };
      else this.tapInfo.max = Math.max(this.tapInfo.max, n);
    }
    if (n >= 2) {
      // A second finger: cancel any stroke the first one started, then pinch.
      if (this.mode === 'tool') { this.o.onCancel && this.o.onCancel(); this.preview = null; }
      this.mode = 'pinch';
      this._pinchStart();
      return;
    }
    if (e.button === 1 || e.button === 2 || this.space || this.o.state.tool === 'hand') {
      this.mode = 'pan'; this._last = pt; this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    this.mode = 'tool';
    this.hover = null;
    this.o.onDown(this.toCell(pt.x, pt.y), e);
  }

  _move(e) {
    const pt = this.local(e);
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) {
      if (e.pointerType !== 'touch') {
        const cell = this.toCell(pt.x, pt.y);
        if (!this.hover || cell.x !== this.hover.x || cell.y !== this.hover.y) { this.hover = cell; this.o.onHover && this.o.onHover(cell); this.requestDraw(); }
      }
      return;
    }
    ptr.x = pt.x; ptr.y = pt.y;
    if (this.tapInfo && Math.hypot(pt.x - ptr.sx, pt.y - ptr.sy) > 12) this.tapInfo.moved = true;
    if (this.mode === 'pinch') { this._pinchMove(); return; }
    if (this.mode === 'pan') { this.ox += pt.x - this._last.x; this.oy += pt.y - this._last.y; this._last = pt; this.viewChanged(); return; }
    if (this.mode === 'tool') {
      // Coalesced events give smooth lines on fast strokes.
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) { const q = this.local(ev); this.o.onMove(this.toCell(q.x, q.y), ev); }
    }
  }

  _up(e, cancelled = false) {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    this.pointers.delete(e.pointerId);
    const pt = this.local(e);
    if (this.mode === 'tool') {
      this.mode = null;
      if (cancelled) { this.o.onCancel && this.o.onCancel(); this.preview = null; }
      else this.o.onUp(this.toCell(pt.x, pt.y), e);
    } else if (this.mode === 'pan') {
      this.mode = null; this.canvas.style.cursor = this.space ? 'grab' : '';
    } else if (this.mode === 'pinch') {
      if (this.pointers.size === 0) {
        this.mode = null;
        const ti = this.tapInfo;
        if (ti && !ti.moved && performance.now() - ti.t < 300) {
          if (ti.max === 2) this.o.onUndo && this.o.onUndo();
          else if (ti.max === 3) this.o.onRedo && this.o.onRedo();
        }
      } else if (this.pointers.size === 1) {
        // Lifting one finger of two keeps panning with the other; it never starts drawing.
        this._pinchStart();
      }
    }
    if (!this.pointers.size) this.tapInfo = null;
    this.requestDraw();
  }

  _pinchStart() {
    const ps = [...this.pointers.values()];
    const a = ps[0], b = ps[1] || ps[0];
    this._pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  _pinchMove() {
    const ps = [...this.pointers.values()];
    const a = ps[0], b = ps[1] || ps[0];
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const P = this._pinch;
    this.ox += mx - P.mx; this.oy += my - P.my;
    if (ps.length >= 2) this.zoomAt(d / P.d, mx, my); else this.viewChanged();
    this._pinch = { d, mx, my };
  }
}
