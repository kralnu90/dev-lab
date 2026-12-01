// The drawing surface for one panel: paper + picture underneath, an optional faint copy of the previous
// panel (onion skin), your drawing (ink), and a live layer for the stroke being drawn.
// Strokes are smoothed (curves through the midpoints) and use pen pressure when there is any.
// Each finished stroke gives an undo entry holding only the changed rectangle.

export const TOOLS = {
  move: { label: 'Move', icon: '🖐️' },
  pen: { label: 'Pen', icon: '✏️' },
  marker: { label: 'Marker', icon: '🖍️' },
  eraser: { label: 'Eraser', icon: '🧽' },
};
export const COLORS = ['#1b1b1f', '#5b5f6e', '#ffffff', '#d9475a', '#ff8a3d', '#ffd23f', '#2fb36f', '#2f8fd3', '#7c5cff', '#c46bd6', '#8b5a2b', '#f2b8a0'];
export const SIZES = [2, 4, 8, 14, 24, 40];
const MARKER_ALPHA = 0.45;

export class Sketch {
  /** host: element to fill; width/height: the panel's pixel size. */
  constructor(host, width, height) {
    this.w = width; this.h = height;
    this.tool = 'pen'; this.color = COLORS[0]; this.size = 4; this.pressure = true;
    this.onStroke = null; // (undoEntry) => void, after the stroke is on the ink layer
    this.onArrange = null; // (phase: down | move | up | cancel, point, event) for the Move tool
    this.arr = null;
    this.wrap = document.createElement('div');
    this.wrap.className = 'sketch';
    this.wrap.style.aspectRatio = `${width} / ${height}`;
    this.wrap.style.setProperty('--sk-ar', String(width / height));
    const mk = cls => { const c = document.createElement('canvas'); c.width = width; c.height = height; c.className = 'sk ' + cls; this.wrap.append(c); return c; };
    this.bgC = mk('sk-bg'); this.stC = mk('sk-stickers'); this.onionC = mk('sk-onion'); this.inkC = mk('sk-ink'); this.liveC = mk('sk-live');
    this.bg = this.bgC.getContext('2d'); this.st = this.stC.getContext('2d'); this.onion = this.onionC.getContext('2d');
    this.ink = this.inkC.getContext('2d', { willReadFrequently: true }); this.live = this.liveC.getContext('2d');
    this.liveC.setAttribute('aria-label', 'Drawing area');
    this.liveC.setAttribute('role', 'img');
    host.append(this.wrap);
    this.pointers = new Map();
    this.stroke = null;
    this._bind();
  }

  setBackground(paper, img) {
    const g = this.bg;
    g.fillStyle = paper || '#ffffff'; g.fillRect(0, 0, this.w, this.h);
    if (img) { g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, this.w, this.h); }
    this.wrap.dataset.dark = isDark(paper) ? '1' : '';
  }
  /** Redraw the sticker layer with fn(ctx, w, h). */
  drawStickerLayer(fn) { this.st.clearRect(0, 0, this.w, this.h); fn && fn(this.st, this.w, this.h); }
  /** The live layer doubles as the selection overlay for the Move tool. */
  overlay() { this.liveC.style.opacity = '1'; this.live.clearRect(0, 0, this.w, this.h); return this.live; }
  /** How many panel pixels one screen pixel is (for finger-sized handles). */
  pxScale() { const r = this.liveC.getBoundingClientRect(); return r.width ? this.w / r.width : 1; }
  setOnion(canvasOrNull) {
    this.onion.clearRect(0, 0, this.w, this.h);
    if (canvasOrNull) this.onion.drawImage(canvasOrNull, 0, 0, this.w, this.h);
    this.onionC.classList.toggle('hidden', !canvasOrNull);
  }
  loadInk(img) {
    this.ink.clearRect(0, 0, this.w, this.h);
    if (img) this.ink.drawImage(img, 0, 0, this.w, this.h);
  }
  isBlank() {
    const d = this.ink.getImageData(0, 0, this.w, this.h).data;
    for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
    return true;
  }
  inkBlob() { return new Promise(res => this.inkC.toBlob(res, 'image/png')); }

  /** Wipe the drawing; returns an undo entry (or null if it was already blank). */
  clear() {
    if (this.isBlank()) return null;
    const before = this.ink.getImageData(0, 0, this.w, this.h);
    this.ink.clearRect(0, 0, this.w, this.h);
    return this._entry('Clear drawing', 0, 0, before, this.ink.getImageData(0, 0, this.w, this.h));
  }

  _entry(label, x, y, before, after) {
    return { label, undo: () => this.ink.putImageData(before, x, y), redo: () => this.ink.putImageData(after, x, y) };
  }

  _pos(e) {
    const r = this.liveC.getBoundingClientRect();
    return { x: (e.clientX - r.left) * this.w / r.width, y: (e.clientY - r.top) * this.h / r.height, p: e.pointerType === 'pen' && this.pressure && e.pressure > 0 ? e.pressure : 0.5 };
  }

  _bind() {
    const c = this.liveC;
    c.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      this.pointers.set(e.pointerId, e.pointerType);
      // A second finger means a pinch/scroll, not a stroke: drop what was being drawn.
      if (this.pointers.size > 1) { this._cancel(); if (this.arr) { this.arr = null; this.onArrange && this.onArrange('cancel'); } return; }
      e.preventDefault();
      // preventDefault stops the tap moving focus, so leave any text box by hand (keys then reach the shortcuts).
      const a = document.activeElement; if (a && a !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (this.tool === 'move') { this.arr = { id: e.pointerId }; this.onArrange && this.onArrange('down', this._pos(e), e); return; }
      this._begin(this._pos(e));
      this.stroke.id = e.pointerId;
    });
    c.addEventListener('pointermove', e => {
      if (this.arr && this.arr.id === e.pointerId) { this.onArrange && this.onArrange('move', this._pos(e), e); return; }
      if (!this.tool || this.tool === 'move') { this.onArrange && this.onArrange('hover', this._pos(e), e); return; }
      if (!this.stroke || this.stroke.id !== e.pointerId) return;
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) this._extend(this._pos(ev));
    });
    const end = e => {
      this.pointers.delete(e.pointerId);
      if (this.arr && this.arr.id === e.pointerId) { this.arr = null; this.onArrange && this.onArrange('up', this._pos(e), e); return; }
      if (this.stroke && this.stroke.id === e.pointerId) this._finish();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', e => { this.pointers.delete(e.pointerId); this._cancel(); if (this.arr) { this.arr = null; this.onArrange && this.onArrange('cancel'); } });
    c.addEventListener('lostpointercapture', e => { if ((this.stroke || this.arr) && this.pointers.has(e.pointerId)) end(e); });
  }

  _width(p) { return this.tool === 'pen' ? Math.max(0.8, this.size * (0.35 + p * 1.3)) : this.size * (this.tool === 'marker' ? 2.2 : 2.5); }

  _begin(pt) {
    this.stroke = { pts: [pt], minX: pt.x, minY: pt.y, maxX: pt.x, maxY: pt.y, maxW: this._width(pt.p), before: this.ink.getImageData(0, 0, this.w, this.h) };
    this.liveC.style.opacity = this.tool === 'marker' ? String(MARKER_ALPHA) : '1';
    this._dot(pt);
  }
  _target() { return this.tool === 'eraser' ? this.ink : this.live; }
  _style(g, w) {
    g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = w;
    g.strokeStyle = g.fillStyle = this.color;
    g.globalCompositeOperation = this.tool === 'eraser' ? 'destination-out' : 'source-over';
  }
  _dot(pt) {
    const g = this._target(), w = this._width(pt.p);
    g.save(); this._style(g, w); g.beginPath(); g.arc(pt.x, pt.y, w / 2, 0, Math.PI * 2); g.fill(); g.restore();
  }
  _extend(pt) {
    const s = this.stroke; if (!s) return;
    const last = s.pts[s.pts.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.7) return;
    s.pts.push(pt);
    const w = this._width(pt.p);
    s.minX = Math.min(s.minX, pt.x); s.minY = Math.min(s.minY, pt.y); s.maxX = Math.max(s.maxX, pt.x); s.maxY = Math.max(s.maxY, pt.y); s.maxW = Math.max(s.maxW, w);
    const n = s.pts.length, a = s.pts[n - 3] || s.pts[n - 2], b = s.pts[n - 2], c = s.pts[n - 1];
    const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, m2 = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    const g = this._target();
    g.save(); this._style(g, (this._width(b.p) + w) / 2);
    g.beginPath(); g.moveTo(n === 2 ? b.x : m1.x, n === 2 ? b.y : m1.y); g.quadraticCurveTo(b.x, b.y, m2.x, m2.y); g.stroke();
    g.restore();
  }
  _finish() {
    const s = this.stroke; this.stroke = null;
    if (s.pts.length > 1) { // close the curve to the last point
      const b = s.pts[s.pts.length - 2], c = s.pts[s.pts.length - 1], g = this._target();
      g.save(); this._style(g, this._width(c.p)); g.beginPath(); g.moveTo((b.x + c.x) / 2, (b.y + c.y) / 2); g.lineTo(c.x, c.y); g.stroke(); g.restore();
    }
    if (this.tool !== 'eraser') {
      this.ink.save();
      this.ink.globalAlpha = this.tool === 'marker' ? MARKER_ALPHA : 1;
      this.ink.drawImage(this.liveC, 0, 0);
      this.ink.restore();
      this.live.clearRect(0, 0, this.w, this.h);
    }
    // Keep only the changed rectangle for undo.
    const pad = Math.ceil(s.maxW / 2 + 3);
    const x = Math.max(0, Math.floor(s.minX - pad)), y = Math.max(0, Math.floor(s.minY - pad));
    const x2 = Math.min(this.w, Math.ceil(s.maxX + pad)), y2 = Math.min(this.h, Math.ceil(s.maxY + pad));
    if (x2 <= x || y2 <= y) return;
    const before = cropImageData(s.before, x, y, x2 - x, y2 - y);
    const after = this.ink.getImageData(x, y, x2 - x, y2 - y);
    this.onStroke && this.onStroke(this._entry(TOOLS[this.tool].label, x, y, before, after));
  }
  _cancel() {
    const s = this.stroke; this.stroke = null;
    this.live.clearRect(0, 0, this.w, this.h);
    if (s && this.tool === 'eraser') this.ink.putImageData(s.before, 0, 0);
  }
  destroy() { this.wrap.remove(); }
}

function cropImageData(src, x, y, w, h) {
  const out = new ImageData(w, h), sw = src.width;
  for (let r = 0; r < h; r++) out.data.set(src.data.subarray(((y + r) * sw + x) * 4, ((y + r) * sw + x + w) * 4), r * w * 4);
  return out;
}

export function isDark(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return false;
  const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 < 110;
}
