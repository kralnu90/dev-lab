import { shadeStep, shadeStepByOrder } from '../core/shading';
import { Sel, SelMode, selHas, combine, sameSel, fromFull, toFull, lassoMask, wandMask, turnBlock, scaleBlock, Turn, outlineCel, ditherOn, DitherPattern } from '../core/selmask';
import { RGBA, TRANSPARENT, blendOver } from '../core/color';
import { Sprite, Layer, Frame, Tag, TAG_COLORS, tagsWithoutFrame, getCel, peekCel, compositeFrame, celKey } from '../core/sprite';
import { History, Command, pixelDiffCommand, simpleCommand } from '../core/history';
import { line, rect, ellipse, floodFill, PixelPerfectTracker, Pt } from '../core/raster';

export type ToolId = 'pencil' | 'eraser' | 'shade' | 'dither' | 'line' | 'rect' | 'ellipse' | 'fill' | 'replace' | 'picker' | 'select' | 'lasso' | 'wand';

/** Tools that pick pixels out rather than change them. */
export const SELECT_TOOLS: ToolId[] = ['select', 'lasso', 'wand'];
const isSelectTool = (t: ToolId) => SELECT_TOOLS.includes(t);

export interface Rect { x: number; y: number; w: number; h: number; }

interface Floating { buf: Uint32Array; mask?: Uint8Array; w: number; h: number; x: number; y: number; base: Uint32Array; }

interface DocState { layers: Layer[]; frames: Frame[]; cels: Map<string, Uint32Array>; tags: Tag[]; layerId: number; frameId: number; }

interface Stroke {
  tool: ToolId;
  key: string;
  cel: Uint32Array;
  snapshot: Uint32Array;
  start: Pt;
  last: Pt;
  pp: PixelPerfectTracker | null;
  /** Shading brush: pixels already stepped in this stroke (each moves one step per stroke). */
  shaded?: Set<number>;
  // select tool
  selMode?: 'new' | 'move';
  selStart?: Sel | null;
  moved?: boolean;
  /** Lasso: the points dragged through so far. */
  lasso?: Pt[];
  /** Dither brush: pixels already painted in this stroke. */
  dithered?: Set<number>;
}

export interface ToolOptions {
  pixelPerfect: boolean;
  filled: boolean;
  mirrorX: boolean;
  mirrorY: boolean;
  /** Tile mode: drawing past an edge continues on the opposite side. */
  wrap: boolean;
  /** Shading brush: step towards darker palette colours instead of lighter. */
  shadeDarker: boolean;
  /** How a new selection meets the old one. */
  selMode: SelMode;
  /** Magic wand: only touching pixels (off = that colour everywhere). */
  wandContiguous: boolean;
  /** Dither brush pattern, size (1–4 px square) and the colour for the gaps (0 = leave them). */
  dither: DitherPattern;
  ditherSize: number;
  ditherBack: RGBA;
  /** Replace colour: also in every layer / every frame. */
  replaceAllLayers: boolean;
  replaceAllFrames: boolean;
  /** Shading brush: step to the next palette slot (your own ramp order) instead of the nearest lighter/darker colour. */
  shadeByOrder: boolean;
}

/**
 * Holds the open sprite plus all editing state. UI code listens via `onChange`
 * and calls the stroke methods with sprite-space pixel coordinates.
 */
export class Editor {
  history = new History();
  layerId: number;
  frameId: number;
  color: RGBA;
  tool: ToolId = 'pencil';
  opts: ToolOptions = { pixelPerfect: true, filled: false, mirrorX: false, mirrorY: false, wrap: false, shadeDarker: false, shadeByOrder: false,
    selMode: 'new', wandContiguous: true, dither: 'checker', ditherSize: 3, ditherBack: 0, replaceAllLayers: false, replaceAllFrames: false };
  selection: Sel | null = null;
  /** Lasso being drawn (for the view). */
  lassoPath: Pt[] | null = null;
  private floating: Floating | null = null;
  private stroke: Stroke | null = null;
  private listeners = new Set<(what: string) => void>();
  /** Bumped on every pixel/document change, for cheap "is the view stale" checks. */
  revision = 0;

  constructor(public sprite: Sprite) {
    this.layerId = sprite.layers[sprite.layers.length - 1].id;
    this.frameId = sprite.frames[0].id;
    const filled = sprite.palette.filter((c) => (c >>> 24) !== 0);
    this.color = filled[Math.min(1, filled.length - 1)] ?? 0xff000000;
    this.history.onChange = () => this.emit('history');
  }

  on(fn: (what: string) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what: string) {
    if (what === 'pixels' || what === 'doc' || what === 'history' || what === 'frame' || what === 'layer') this.revision++;
    for (const fn of this.listeners) fn(what);
  }

  get w() { return this.sprite.width; }
  get h() { return this.sprite.height; }
  get activeCel() { return getCel(this.sprite, this.layerId, this.frameId); }
  get isStroking() { return !!this.stroke; }
  get layer(): Layer { return this.sprite.layers.find((l) => l.id === this.layerId)!; }
  get frameIndex() { return this.sprite.frames.findIndex((f) => f.id === this.frameId); }
  get frame(): Frame { return this.sprite.frames[this.frameIndex]; }

  /** True if the current tool would change pixels on a hidden layer. */
  get blockedByHiddenLayer() {
    return !this.layer.visible && this.tool !== 'picker' && !isSelectTool(this.tool);
  }

  setTool(t: ToolId) {
    if (!isSelectTool(t)) this.anchor();
    this.tool = t;
    this.emit('tool');
  }

  setColor(c: RGBA) { this.color = c; this.emit('color'); }

  // ---------------------------------------------------------------- strokes

  /** Wrap a point onto the canvas in tile mode. */
  private wrapPt(p: Pt): Pt {
    if (!this.opts.wrap) return p;
    return { x: ((p.x % this.w) + this.w) % this.w, y: ((p.y % this.h) + this.h) % this.h };
  }

  begin(p: Pt) {
    if (this.stroke) this.cancel();
    if (this.tool === 'fill' || this.tool === 'picker' || this.tool === 'replace' || isSelectTool(this.tool)) p = this.wrapPt(p);
    if (this.tool === 'replace') { this.replaceAt(p); return; }
    if (this.tool === 'wand') { this.wandAt(p); return; }
    const cel = this.activeCel;
    if (!isSelectTool(this.tool)) this.anchor();
    const s: Stroke = {
      tool: this.tool,
      key: celKey(this.layerId, this.frameId),
      cel,
      snapshot: cel.slice(),
      start: { ...p },
      last: { ...p },
      pp: this.tool === 'pencil' && this.opts.pixelPerfect ? new PixelPerfectTracker() : null,
    };
    this.stroke = s;
    switch (s.tool) {
      case 'pencil':
      case 'eraser':
        this.freehand(s, p);
        break;
      case 'shade':
        s.shaded = new Set();
        this.shadeAt(s, p);
        break;
      case 'dither':
        s.dithered = new Set();
        this.ditherAt(s, p);
        break;
      case 'fill': {
        const c = this.tool === 'fill' ? this.color : TRANSPARENT;
        for (const q of this.mirrorPoints(p.x, p.y)) {
          floodFill(cel, this.w, this.h, q.x, q.y, c, this.selection ? (x, y) => this.inSel(x, y) : undefined);
        }
        break;
      }
      case 'picker':
        this.pick(p);
        break;
      case 'select':
      case 'lasso':
        this.selectBegin(s, p);
        break;
      default:
        this.drawShape(s, p);
    }
    this.emit('pixels');
  }

  move(p: Pt) {
    if (this.tool === 'picker' || isSelectTool(this.tool)) p = this.wrapPt(p);
    const s = this.stroke;
    if (!s || (p.x === s.last.x && p.y === s.last.y)) return;
    switch (s.tool) {
      case 'pencil':
      case 'eraser':
        line(s.last.x, s.last.y, p.x, p.y, (x, y) => this.freehand(s, { x, y }));
        break;
      case 'shade':
        line(s.last.x, s.last.y, p.x, p.y, (x, y) => this.shadeAt(s, { x, y }));
        break;
      case 'dither':
        line(s.last.x, s.last.y, p.x, p.y, (x, y) => this.ditherAt(s, { x, y }));
        break;
      case 'picker':
        this.pick(p);
        break;
      case 'fill':
        break;
      case 'select':
      case 'lasso':
        this.selectMove(s, p);
        break;
      default:
        s.cel.set(s.snapshot);
        this.drawShape(s, p);
    }
    s.last = { ...p };
    this.emit('pixels');
  }

  end() {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    if (s.tool === 'select' || s.tool === 'lasso') {
      this.selectEnd(s);
      return;
    }
    if (s.tool === 'picker') { this.emit('pixels'); return; }
    this.commitPixels(s, labelFor(s.tool));
  }

  /** Abort the current stroke and restore the pixels (used when a 2nd finger lands). */
  cancel() {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    s.cel.set(s.snapshot);
    if (s.tool === 'select' || s.tool === 'lasso') { this.selection = s.selStart ?? null; this.lassoPath = null; }
    this.emit('pixels');
    this.emit('selection');
  }

  private commitPixels(s: Stroke, label: string, extra?: { undo: () => void; redo: () => void }) {
    const key = s.key;
    const cmd = pixelDiffCommand(label, () => this.celByKey(key), s.snapshot, s.cel.slice());
    if (!cmd && !extra) return;
    if (extra) {
      const base = cmd;
      this.history.push({
        label, bytes: (base?.bytes ?? 0) + 64,
        undo: () => { base?.undo(); extra.undo(); },
        redo: () => { base?.redo(); extra.redo(); },
      });
    } else this.history.push(cmd!);
    this.emit('pixels');
  }

  private celByKey(key: string): Uint32Array {
    const [l, f] = key.split(':').map(Number);
    return getCel(this.sprite, l, f);
  }

  // ------------------------------------------------------------- plotting

  private inSel(x: number, y: number) { return selHas(this.selection, x, y); }

  mirrorPoints(x: number, y: number): Pt[] {
    const pts: Pt[] = [{ x, y }];
    const mx = this.w - 1 - x, my = this.h - 1 - y;
    if (this.opts.mirrorX) pts.push({ x: mx, y });
    if (this.opts.mirrorY) pts.push({ x, y: my });
    if (this.opts.mirrorX && this.opts.mirrorY) pts.push({ x: mx, y: my });
    return pts;
  }

  private plot(cel: Uint32Array, x: number, y: number, c: RGBA) {
    for (let q of this.mirrorPoints(x, y)) {
      q = this.wrapPt(q);
      if (q.x < 0 || q.y < 0 || q.x >= this.w || q.y >= this.h || !this.inSel(q.x, q.y)) continue;
      cel[q.y * this.w + q.x] = c;
    }
  }

  private unplot(s: Stroke, x: number, y: number) {
    for (let q of this.mirrorPoints(x, y)) {
      q = this.wrapPt(q);
      if (q.x < 0 || q.y < 0 || q.x >= this.w || q.y >= this.h) continue;
      const i = q.y * this.w + q.x;
      s.cel[i] = s.snapshot[i];
    }
  }

  private freehand(s: Stroke, p: Pt) {
    const c = s.tool === 'eraser' ? TRANSPARENT : this.color;
    this.plot(s.cel, p.x, p.y, c);
    if (s.pp) {
      const drop = s.pp.add(p);
      if (drop) this.unplot(s, drop.x, drop.y);
    }
  }

  /** Shading brush: move each touched pixel one palette step lighter or darker. */
  private shadeAt(s: Stroke, p: Pt) {
    const pal = this.sprite.palette;
    const dir = this.opts.shadeDarker ? -1 : 1;
    for (let q of this.mirrorPoints(p.x, p.y)) {
      q = this.wrapPt(q);
      if (q.x < 0 || q.y < 0 || q.x >= this.w || q.y >= this.h || !this.inSel(q.x, q.y)) continue;
      const i = q.y * this.w + q.x;
      if (s.shaded!.has(i)) continue;
      s.shaded!.add(i);
      const next = (this.opts.shadeByOrder ? shadeStepByOrder : shadeStep)(s.snapshot[i], pal, dir);
      if (next != null) s.cel[i] = next;
    }
  }

  /** Dither brush: a square of the pattern, fixed to the canvas so strokes join up. */
  private ditherAt(s: Stroke, p: Pt) {
    const n = Math.max(1, Math.min(4, this.opts.ditherSize)), off = Math.floor((n - 1) / 2);
    for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) {
      for (let q of this.mirrorPoints(p.x - off + dx, p.y - off + dy)) {
        q = this.wrapPt(q);
        if (q.x < 0 || q.y < 0 || q.x >= this.w || q.y >= this.h || !this.inSel(q.x, q.y)) continue;
        const i = q.y * this.w + q.x;
        if (s.dithered!.has(i)) continue;
        s.dithered!.add(i);
        if (ditherOn(q.x, q.y, this.opts.dither)) s.cel[i] = this.color;
        else if (this.opts.ditherBack >>> 24) s.cel[i] = this.opts.ditherBack;
      }
    }
  }

  /** Replace colour: every pixel of the tapped colour becomes the current colour (keeping its own alpha). */
  private replaceAt(p: Pt) {
    if (p.x < 0 || p.y < 0 || p.x >= this.w || p.y >= this.h) return;
    const target = this.activeCel[p.y * this.w + p.x];
    if ((target >>> 24) === 0 || (target & 0xffffff) === (this.color & 0xffffff)) { this.emit('replace-none'); return; }
    const rgb = target & 0xffffff, to = this.color & 0xffffff;
    const keys = this.recolorTargets(this.opts.replaceAllLayers, this.opts.replaceAllFrames);
    this.mapPixels('Replace colour', keys, (c) => ((c >>> 24) !== 0 && (c & 0xffffff) === rgb ? ((c & 0xff000000) | to) >>> 0 : c));
  }

  private drawShape(s: Stroke, p: Pt) {
    const plot = (x: number, y: number) => this.plot(s.cel, x, y, this.color);
    const a = s.start;
    if (s.tool === 'line') line(a.x, a.y, p.x, p.y, plot);
    else if (s.tool === 'rect') rect(a.x, a.y, p.x, p.y, this.opts.filled, plot);
    else if (s.tool === 'ellipse') ellipse(a.x, a.y, p.x, p.y, this.opts.filled, plot);
  }

  private pick(p: Pt) {
    if (p.x < 0 || p.y < 0 || p.x >= this.w || p.y >= this.h) return;
    const out = compositeFrame(this.sprite, this.frameId, new Uint32Array(this.w * this.h));
    const c = out[p.y * this.w + p.x];
    if (c >>> 24) this.setColor(c);
  }

  // ------------------------------------------------------------- selection

  private selectBegin(s: Stroke, p: Pt) {
    s.selStart = this.selection ? { ...this.selection } : null;
    s.moved = false;
    // Starting inside the selection (in "new" mode) drags it; anywhere else makes a selection.
    if (this.selection && this.opts.selMode === 'new' && this.inSelStrict(p)) {
      s.selMode = 'move';
      if (!this.floating) this.lift();
      else s.snapshot = s.cel.slice();
    } else {
      this.anchor();
      s.snapshot = s.cel.slice();
      s.selMode = 'new';
      if (s.tool === 'lasso') { s.lasso = [{ ...p }]; this.lassoPath = s.lasso; }
      else this.selection = combine(s.selStart ?? null, { x: p.x, y: p.y, w: 1, h: 1 }, this.opts.selMode, this.w, this.h);
    }
    this.emit('selection');
  }

  private inSelStrict(p: Pt) { return !!this.selection && selHas(this.selection, p.x, p.y); }

  private selectMove(s: Stroke, p: Pt) {
    s.moved = true;
    if (s.selMode === 'new') {
      if (s.tool === 'lasso') {
        const last = s.lasso![s.lasso!.length - 1];
        if (last.x !== p.x || last.y !== p.y) s.lasso!.push({ ...p });
      } else {
        const x0 = Math.max(0, Math.min(s.start.x, p.x)), y0 = Math.max(0, Math.min(s.start.y, p.y));
        const x1 = Math.min(this.w - 1, Math.max(s.start.x, p.x)), y1 = Math.min(this.h - 1, Math.max(s.start.y, p.y));
        const box = { x: x0, y: y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1) };
        this.selection = combine(s.selStart ?? null, box, this.opts.selMode, this.w, this.h);
      }
    } else if (this.floating) {
      const f = this.floating;
      f.x += p.x - s.last.x;
      f.y += p.y - s.last.y;
      this.stampFloating();
    }
    this.emit('selection');
  }

  private selectEnd(s: Stroke) {
    if (s.selMode === 'new') {
      if (s.tool === 'lasso') {
        this.lassoPath = null;
        const shape = s.moved && s.lasso!.length > 1 ? fromFull(lassoMask(s.lasso!, this.w, this.h), this.w, this.h) : null;
        this.selection = shape ? combine(s.selStart ?? null, shape, this.opts.selMode, this.w, this.h) : (this.opts.selMode === 'new' ? null : s.selStart ?? null);
      } else if (!s.moved && this.opts.selMode === 'new') this.selection = null; // a tap deselects
      this.pushSel('Select', s.selStart ?? null);
    } else {
      const before = s.selStart, after = this.selection ? { ...this.selection } : null;
      this.commitPixels(s, 'Move', { undo: () => this.setSel(before ?? null), redo: () => this.setSel(after) });
    }
    this.emit('selection');
  }

  /** Record a selection change (if anything changed). */
  private pushSel(label: string, before: Sel | null) {
    const after = this.selection ? { ...this.selection } : null;
    if (sameSel(before, after)) return;
    this.history.push(simpleCommand(label, () => this.setSel(before), () => this.setSel(after)));
  }

  /** Magic wand: select the tapped colour's area (or that colour everywhere) on this layer. */
  private wandAt(p: Pt) {
    if (p.x < 0 || p.y < 0 || p.x >= this.w || p.y >= this.h) return;
    this.anchor();
    const before = this.selection ? { ...this.selection } : null;
    const got = fromFull(wandMask(this.activeCel, this.w, this.h, p.x, p.y, this.opts.wandContiguous), this.w, this.h);
    this.selection = combine(before, got, this.opts.selMode, this.w, this.h);
    this.pushSel('Select', before);
    this.emit('selection');
  }

  private setSel(r: Sel | null) {
    this.floating = null;
    this.selection = r ? { ...r } : null;
    this.emit('selection');
  }

  /** Pick the selected pixels up so they can be dragged around. */
  private lift() {
    const r = this.selection!, cel = this.activeCel;
    const buf = new Uint32Array(r.w * r.h);
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        const sx = r.x + x, sy = r.y + y;
        if (sx < 0 || sy < 0 || sx >= this.w || sy >= this.h) continue;
        if (r.mask && !r.mask[y * r.w + x]) continue;
        buf[y * r.w + x] = cel[sy * this.w + sx];
        cel[sy * this.w + sx] = 0;
      }
    }
    this.floating = { buf, mask: r.mask, w: r.w, h: r.h, x: r.x, y: r.y, base: cel.slice() };
    this.stampFloating();
  }

  private stampFloating() {
    const f = this.floating!, cel = this.activeCel;
    cel.set(f.base);
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const c = f.buf[y * f.w + x];
        const dx = f.x + x, dy = f.y + y;
        if (!(c >>> 24) || dx < 0 || dy < 0 || dx >= this.w || dy >= this.h) continue;
        cel[dy * this.w + dx] = c;
      }
    }
    this.selection = f.mask ? { x: f.x, y: f.y, w: f.w, h: f.h, mask: f.mask } : { x: f.x, y: f.y, w: f.w, h: f.h };
  }

  /** Drop any floating pixels where they are. */
  anchor() { this.floating = null; }

  selectAll() {
    this.anchor();
    const before = this.selection;
    this.selection = { x: 0, y: 0, w: this.w, h: this.h };
    this.pushSel('Select all', before);
    this.emit('selection');
  }

  deselect() {
    if (!this.selection) return;
    this.anchor();
    const before = this.selection;
    this.selection = null;
    this.pushSel('Deselect', before);
    this.emit('selection');
  }

  /** Swap what's selected and what isn't. */
  invertSelection() {
    this.anchor();
    const before = this.selection;
    const full = before ? toFull(before, this.w, this.h) : new Uint8Array(this.w * this.h);
    for (let i = 0; i < full.length; i++) full[i] = 1 - full[i];
    this.selection = fromFull(full, this.w, this.h);
    this.pushSel('Invert selection', before);
    this.emit('selection');
  }

  clearSelection() {
    const r = this.selection;
    if (!r) return;
    this.anchor();
    const cel = this.activeCel, before = cel.slice();
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (x >= 0 && y >= 0 && x < this.w && y < this.h && this.inSel(x, y)) cel[y * this.w + x] = 0;
    }
    const key = celKey(this.layerId, this.frameId);
    const cmd = pixelDiffCommand('Clear', () => this.celByKey(key), before, cel.slice());
    if (cmd) this.history.push(cmd);
    this.emit('pixels');
  }

  /**
   * The pixels to copy: what's selected on this layer (shaped like the selection), or the whole layer when
   * nothing is selected. Null when it's all see-through.
   */
  copyPixels(): { buf: Uint32Array; w: number; h: number } | null {
    const r = this.selection ?? { x: 0, y: 0, w: this.w, h: this.h };
    const cel = this.activeCel;
    // Trim to what's actually drawn, so copying a whole layer doesn't carry empty margins.
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
      if (this.selection && !this.inSel(x, y)) continue;
      if (!(cel[y * this.w + x] >>> 24)) continue;
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, buf = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = x0 + x, sy = y0 + y;
      if (this.selection && !this.inSel(sx, sy)) continue;
      buf[y * w + x] = cel[sy * this.w + sx];
    }
    return { buf, w, h };
  }

  /**
   * Paste a picture onto this layer as a picked-up selection you can drag into place (it goes down when you
   * deselect, pick another tool or draw). Too big for the canvas: shrunk to fit, keeping its shape.
   * `at` = top-left corner (default: centred). Returns how much it was shrunk (1 = not at all).
   */
  pastePixels(src: Uint32Array, sw: number, sh: number, at?: Pt): number {
    if (this.stroke) this.cancel();
    this.anchor();
    let buf = src, w = sw, h = sh, shrink = 1;
    if (w > this.w || h > this.h) {
      shrink = Math.min(this.w / w, this.h / h);
      const nw = Math.max(1, Math.floor(w * shrink)), nh = Math.max(1, Math.floor(h * shrink));
      buf = scaleBlock(buf, w, h, nw, nh); w = nw; h = nh;
    }
    const key = celKey(this.layerId, this.frameId);
    const cel = this.activeCel;
    const before = this.selection ? { ...this.selection } : null;
    const pixelsBefore = cel.slice();
    const x = at ? Math.max(0, Math.min(this.w - w, at.x)) : Math.floor((this.w - w) / 2);
    const y = at ? Math.max(0, Math.min(this.h - h, at.y)) : Math.floor((this.h - h) / 2);
    this.floating = { buf: buf.slice(), w, h, x, y, base: cel.slice() };
    this.stampFloating();
    const after = this.selection ? { ...this.selection } : null;
    const cmd = pixelDiffCommand('Paste', () => this.celByKey(key), pixelsBefore, cel.slice());
    this.history.push({
      label: 'Paste', bytes: (cmd?.bytes ?? 0) + 64,
      undo: () => { this.floating = null; cmd?.undo(); this.setSel(before); },
      redo: () => { cmd?.redo(); this.setSel(after); },
    });
    this.emit('pixels');
    this.emit('selection');
    return shrink;
  }

  flipSelection(axis: 'h' | 'v') { this.transformSelection(axis === 'h' ? 'flipH' : 'flipV'); }

  /**
   * Turn, flip or resize the selection (or the whole layer when nothing is
   * selected). The pixels stay picked up afterwards, so you can drag them on;
   * pixels pushed past the edge are kept until you put them down.
   * `scale` is a size factor (2 = twice as big, 0.5 = half), nearest-neighbour.
   */
  transformSelection(t: Turn | { scale: number }) {
    if (this.stroke) this.cancel();
    const whole = !this.selection;
    const before = this.selection ? { ...this.selection } : null;
    const key = celKey(this.layerId, this.frameId);
    const cel = this.activeCel;
    const pixelsBefore = cel.slice();
    if (whole) this.selection = { x: 0, y: 0, w: this.w, h: this.h };
    if (!this.floating) this.lift();
    const f = this.floating!;
    let buf = f.buf, mask = f.mask, w = f.w, h = f.h;
    if (typeof t === 'string') {
      const r = turnBlock(buf, w, h, t);
      if (mask) mask = turnBlock(mask, w, h, t).buf;
      buf = r.buf; w = r.w; h = r.h;
    } else {
      const nw = Math.max(1, Math.round(w * t.scale)), nh = Math.max(1, Math.round(h * t.scale));
      if (nw > 1024 || nh > 1024) { this.emit('too-big'); return; }
      buf = scaleBlock(buf, w, h, nw, nh);
      if (mask) mask = scaleBlock(mask, w, h, nw, nh);
      w = nw; h = nh;
    }
    // Keep it centred where it was (flips stay put).
    f.x += Math.floor((f.w - w) / 2);
    f.y += Math.floor((f.h - h) / 2);
    f.buf = buf; f.mask = mask; f.w = w; f.h = h;
    this.stampFloating();
    if (whole) { this.floating = null; this.selection = null; }
    const after = this.selection ? { ...this.selection } : null;
    const label = typeof t === 'string' ? (t.startsWith('flip') ? 'Flip' : 'Rotate') : 'Resize';
    const cmd = pixelDiffCommand(label, () => this.celByKey(key), pixelsBefore, cel.slice());
    this.history.push({
      label, bytes: (cmd?.bytes ?? 0) + 64,
      undo: () => { cmd?.undo(); this.setSel(before); },
      redo: () => { cmd?.redo(); this.setSel(after); },
    });
    this.emit('pixels');
    this.emit('selection');
  }

  /** Add a one-pixel outline in the current colour around what's on this layer (inside the selection, if any). */
  outline(o: { inside: boolean; corners: boolean; allFrames: boolean }): number {
    const keys = this.recolorTargets(false, o.allFrames);
    let changed = 0;
    this.editCels('Outline', keys, (cel) => {
      const out = outlineCel(cel, this.w, this.h, { color: this.color, inside: o.inside, corners: o.corners }, this.selection ? (x, y) => this.inSel(x, y) : undefined);
      if (out) for (let i = 0; i < out.length; i++) if (out[i] !== cel[i]) changed++;
      return out;
    });
    return changed;
  }

  // ------------------------------------------------------------- layers & frames

  setLayer(id: number) {
    if (id === this.layerId || !this.sprite.layers.some((l) => l.id === id)) return;
    if (this.stroke) this.cancel();
    this.anchor();
    this.layerId = id;
    this.emit('layer');
  }

  setFrame(id: number) {
    if (id === this.frameId || !this.sprite.frames.some((f) => f.id === id)) return;
    if (this.stroke) this.cancel();
    this.anchor();
    this.frameId = id;
    this.emit('frame');
  }

  private snapshotDoc(): DocState {
    const sp = this.sprite;
    return {
      layers: sp.layers.map((l) => ({ ...l })),
      frames: sp.frames.map((f) => ({ ...f })),
      cels: new Map(sp.cels), // pixel arrays are shared; pixel commands mutate them in order
      tags: (sp.tags ?? []).map((t) => ({ ...t })),
      layerId: this.layerId,
      frameId: this.frameId,
    };
  }

  private restoreDoc(d: DocState) {
    const sp = this.sprite;
    // Visibility is not part of undo, so keep the current eye state of layers that still exist.
    const vis = new Map(sp.layers.map((l) => [l.id, l.visible]));
    sp.layers = d.layers.map((l) => ({ ...l, visible: vis.get(l.id) ?? l.visible }));
    sp.frames = d.frames.map((f) => ({ ...f }));
    sp.cels = new Map(d.cels);
    sp.tags = d.tags.map((t) => ({ ...t }));
    this.layerId = d.layerId;
    this.frameId = d.frameId;
    this.floating = null;
    this.emit('doc');
  }

  /** Run a structural change (layers/frames) as one undoable step. */
  private structural(label: string, mutate: () => void, extraBytes = 0) {
    if (this.stroke) this.cancel();
    this.anchor();
    const before = this.snapshotDoc();
    mutate();
    const after = this.snapshotDoc();
    const bytes = 128 + (after.layers.length + after.frames.length) * 64 + after.cels.size * 48 + extraBytes;
    this.history.push({ label, bytes, undo: () => this.restoreDoc(before), redo: () => this.restoreDoc(after) });
    this.emit('doc');
  }

  /**
   * Swap one colour for another in every layer and frame (each pixel keeps its
   * own transparency). One undo step. Returns how many pixels changed.
   */
  replaceColor(from: RGBA, to: RGBA): number {
    const rgb = from & 0xffffff, sp = this.sprite;
    const hit = (c: number) => (c >>> 24) !== 0 && (c & 0xffffff) === rgb;
    let changed = 0, bytes = 0;
    for (const cel of sp.cels.values()) {
      let n = 0;
      for (let i = 0; i < cel.length; i++) if (hit(cel[i])) n++;
      if (n) { changed += n; bytes += cel.byteLength; } // the old arrays stay alive in the undo step
    }
    if (!changed || (from & 0xffffff) === (to & 0xffffff)) return 0;
    this.structural('Replace colour', () => {
      for (const [k, cel] of [...sp.cels]) {
        let copy: Uint32Array | null = null;
        for (let i = 0; i < cel.length; i++) {
          if (!hit(cel[i])) continue;
          copy ??= cel.slice();
          copy[i] = ((cel[i] & 0xff000000) | (to & 0xffffff)) >>> 0;
        }
        if (copy) sp.cels.set(k, copy);
      }
    }, bytes);
    this.emit('pixels');
    return changed;
  }

  // ------------------------------------------------------------- recolour

  /** Keys of the cels a recolour would touch: this layer or all, this frame or all. */
  recolorTargets(allLayers: boolean, allFrames: boolean): string[] {
    const sp = this.sprite;
    const layers = allLayers ? sp.layers : sp.layers.filter((l) => l.id === this.layerId);
    const frames = allFrames ? sp.frames : sp.frames.filter((f) => f.id === this.frameId);
    const keys: string[] = [];
    for (const l of layers) for (const f of frames) if (peekCel(sp, l.id, f.id)) keys.push(celKey(l.id, f.id));
    return keys;
  }

  private preview: Map<string, Uint32Array> | null = null;

  /** Start a live preview on these cels (the originals are kept aside). */
  beginPreview(keys: string[]) {
    this.endPreview();
    if (this.stroke) this.cancel();
    this.anchor();
    this.preview = new Map(keys.map((k) => [k, this.celByKey(k).slice()]));
  }

  /** Show the cels with `fn` applied (inside the selection, if there is one). Not saved, not in history. */
  previewPixels(fn: (c: RGBA) => RGBA) {
    if (!this.preview) return;
    for (const [k, orig] of this.preview) {
      const cel = this.celByKey(k);
      for (let i = 0; i < cel.length; i++) cel[i] = this.inSel(i % this.w, (i / this.w) | 0) ? fn(orig[i]) : orig[i];
    }
    this.emit('preview');
  }

  /** Put the original pixels back. */
  endPreview() {
    if (!this.preview) return;
    for (const [k, orig] of this.preview) this.celByKey(k).set(orig);
    this.preview = null;
    this.emit('preview');
  }

  get previewing() { return !!this.preview; }

  /** The opaque colours used in these cels (inside the selection), ignoring any preview. */
  colorsIn(keys: string[]): Set<RGBA> {
    const out = new Set<RGBA>();
    for (const k of keys) {
      const cel = this.preview?.get(k) ?? this.celByKey(k);
      for (let i = 0; i < cel.length; i++) if ((cel[i] >>> 24) !== 0 && this.inSel(i % this.w, (i / this.w) | 0)) out.add(cel[i]);
    }
    return out;
  }

  /**
   * Change pixel colours with `fn` in these cels (inside the selection, if any)
   * and, optionally, the palette swatches with `paletteFn` – as one undo step.
   * Returns how many pixels changed.
   */
  mapPixels(label: string, keys: string[], fn: (c: RGBA) => RGBA, paletteFn?: (c: RGBA) => RGBA): number {
    let changed = 0;
    this.editCels(label, keys, (cel) => {
      let copy: Uint32Array | null = null;
      for (let i = 0; i < cel.length; i++) {
        if (!this.inSel(i % this.w, (i / this.w) | 0)) continue;
        const v = fn(cel[i]);
        if (v === cel[i]) continue;
        copy ??= cel.slice();
        copy[i] = v;
        changed++;
      }
      return copy;
    }, paletteFn);
    return changed;
  }

  /**
   * Replace whole cels: `fn` gets each cel and returns a changed copy, or null
   * to leave it. With `paletteFn` the palette swatches change too. One undo
   * step for everything. Returns whether anything changed.
   */
  editCels(label: string, keys: string[], fn: (cel: Uint32Array) => Uint32Array | null, paletteFn?: (c: RGBA) => RGBA): boolean {
    this.endPreview();
    if (this.stroke) this.cancel();
    this.anchor();
    const sp = this.sprite;
    const before = new Map<string, Uint32Array>(), after = new Map<string, Uint32Array>();
    for (const k of keys) {
      const cel = this.celByKey(k);
      const copy = fn(cel);
      if (copy) { before.set(k, cel); after.set(k, copy); }
    }
    const palBefore = sp.palette.slice();
    const palAfter = paletteFn ? palBefore.map((c) => ((c >>> 24) === 0 ? c : paletteFn(c))) : palBefore;
    const palChanged = palAfter.some((c, i) => c !== palBefore[i]);
    if (!after.size && !palChanged) return false;
    const apply = (cels: Map<string, Uint32Array>, pal: RGBA[]) => {
      for (const [k, c] of cels) sp.cels.set(k, c);
      if (palChanged) { sp.palette = pal.slice(); this.emit('palette'); }
      this.emit('doc');
    };
    apply(after, palAfter);
    let bytes = 128;
    for (const c of after.values()) bytes += c.byteLength * 2;
    this.history.push({ label, bytes, undo: () => apply(before, palBefore), redo: () => apply(after, palAfter) });
    this.emit('pixels');
    return true;
  }

  private nextLayerName() {
    const used = new Set(this.sprite.layers.map((l) => l.name));
    let n = this.sprite.layers.length + 1;
    while (used.has(`Layer ${n}`)) n++;
    return `Layer ${n}`;
  }

  /** Add an empty layer above the current one. */
  addLayer() {
    this.structural('Add layer', () => {
      const sp = this.sprite;
      const l: Layer = { id: sp.nextId++, name: this.nextLayerName(), visible: true, opacity: 255 };
      sp.layers.splice(sp.layers.findIndex((x) => x.id === this.layerId) + 1, 0, l);
      this.layerId = l.id;
    });
  }

  duplicateLayer() {
    this.structural('Duplicate layer', () => {
      const sp = this.sprite, src = this.layer;
      const l: Layer = { ...src, id: sp.nextId++, name: `${src.name} copy` };
      for (const f of sp.frames) {
        const c = peekCel(sp, src.id, f.id);
        if (c) sp.cels.set(celKey(l.id, f.id), c.slice());
      }
      sp.layers.splice(sp.layers.indexOf(src) + 1, 0, l);
      this.layerId = l.id;
    });
  }

  deleteLayer(): boolean {
    const sp = this.sprite;
    if (sp.layers.length <= 1) return false;
    this.structural('Delete layer', () => {
      const i = sp.layers.findIndex((l) => l.id === this.layerId);
      const [gone] = sp.layers.splice(i, 1);
      for (const f of sp.frames) sp.cels.delete(celKey(gone.id, f.id));
      this.layerId = sp.layers[Math.max(0, i - 1)].id;
    });
    return true;
  }

  /**
   * Merge this layer into the one below it, in every frame. The result looks exactly as before: both layers'
   * opacity is baked into the pixels and the merged layer is 100%. It keeps the lower layer's name.
   * Returns why it can't ('bottom' = nothing below, 'hidden' = one of them is hidden) or 'ok'.
   */
  mergeDown(): 'ok' | 'bottom' | 'hidden' {
    const sp = this.sprite, i = sp.layers.findIndex((l) => l.id === this.layerId);
    if (i <= 0) return 'bottom';
    const top = sp.layers[i], below = sp.layers[i - 1];
    if (!top.visible || !below.visible) return 'hidden';
    this.anchor();
    this.structural('Merge down', () => {
      for (const f of sp.frames) {
        const out = new Uint32Array(sp.width * sp.height);
        for (const l of [below, top]) {
          const cel = peekCel(sp, l.id, f.id);
          if (cel) for (let k = 0; k < cel.length; k++) if (cel[k] >>> 24) out[k] = blendOver(out[k], cel[k], l.opacity);
        }
        sp.cels.set(celKey(below.id, f.id), out);
        sp.cels.delete(celKey(top.id, f.id));
      }
      below.opacity = 255;
      sp.layers.splice(i, 1);
      this.layerId = below.id;
    }, sp.frames.length * sp.width * sp.height * 4);
    return 'ok';
  }

  /**
   * Merge every visible layer into one (in every frame), where the lowest visible layer is. Hidden layers are
   * left as they are. Returns how many layers were merged together (0 if there was nothing to merge).
   */
  mergeVisible(): number {
    const sp = this.sprite, vis = sp.layers.filter((l) => l.visible);
    if (vis.length < 2) return 0;
    this.anchor();
    const keep = vis[0];
    this.structural('Merge visible layers', () => {
      for (const f of sp.frames) {
        const out = new Uint32Array(sp.width * sp.height);
        for (const l of vis) {
          const cel = peekCel(sp, l.id, f.id);
          if (cel) for (let k = 0; k < cel.length; k++) if (cel[k] >>> 24) out[k] = blendOver(out[k], cel[k], l.opacity);
        }
        sp.cels.set(celKey(keep.id, f.id), out);
        for (const l of vis.slice(1)) sp.cels.delete(celKey(l.id, f.id));
      }
      keep.opacity = 255;
      if (vis.length === sp.layers.length) keep.name = 'Merged';
      sp.layers = sp.layers.filter((l) => l === keep || !l.visible);
      this.layerId = keep.id;
    }, sp.frames.length * sp.width * sp.height * 4);
    return vis.length;
  }

  /** dir +1 = up (towards the top of the stack), -1 = down. */
  moveLayer(dir: 1 | -1): boolean {
    const sp = this.sprite, i = sp.layers.findIndex((l) => l.id === this.layerId), j = i + dir;
    if (j < 0 || j >= sp.layers.length) return false;
    this.structural(dir > 0 ? 'Move layer up' : 'Move layer down', () => {
      [sp.layers[i], sp.layers[j]] = [sp.layers[j], sp.layers[i]];
    });
    return true;
  }

  renameLayer(id: number, name: string) {
    this.structural('Rename layer', () => { const l = this.sprite.layers.find((x) => x.id === id); if (l) l.name = name; });
  }

  /** Not undoable, like most editors: it is a viewing aid. */
  setLayerVisible(id: number, visible: boolean) {
    const l = this.sprite.layers.find((x) => x.id === id);
    if (!l || l.visible === visible) return;
    l.visible = visible;
    this.emit('doc');
  }

  /** Live opacity change while a slider moves (no history entry). */
  previewLayerOpacity(id: number, opacity: number) {
    const l = this.sprite.layers.find((x) => x.id === id);
    if (l) { l.opacity = opacity; this.emit('layer'); }
  }

  /** Record an opacity change from `from` to the layer's current value. */
  commitLayerOpacity(id: number, from: number) {
    const l = this.sprite.layers.find((x) => x.id === id);
    if (!l || l.opacity === from) return;
    const to = l.opacity;
    l.opacity = from;
    this.structural('Layer opacity', () => { this.sprite.layers.find((x) => x.id === id)!.opacity = to; });
  }

  /** Insert a new frame after the current one, empty or as a copy. */
  addFrame(copy: boolean) {
    this.structural(copy ? 'Duplicate frame' : 'New frame', () => {
      const sp = this.sprite, i = this.frameIndex, src = sp.frames[i];
      const f: Frame = { id: sp.nextId++, duration: src.duration };
      if (copy) {
        for (const l of sp.layers) {
          const c = peekCel(sp, l.id, src.id);
          if (c) sp.cels.set(celKey(l.id, f.id), c.slice());
        }
      }
      sp.frames.splice(i + 1, 0, f);
      this.frameId = f.id;
    });
  }

  deleteFrame(): boolean {
    const sp = this.sprite;
    if (sp.frames.length <= 1) return false;
    this.structural('Delete frame', () => {
      const i = this.frameIndex;
      sp.tags = tagsWithoutFrame(sp, sp.frames[i].id);
      const [gone] = sp.frames.splice(i, 1);
      for (const l of sp.layers) sp.cels.delete(celKey(l.id, gone.id));
      this.frameId = sp.frames[Math.min(i, sp.frames.length - 1)].id;
    });
    return true;
  }

  moveFrame(dir: 1 | -1): boolean {
    const sp = this.sprite, i = this.frameIndex, j = i + dir;
    if (j < 0 || j >= sp.frames.length) return false;
    this.structural(dir > 0 ? 'Move frame right' : 'Move frame left', () => {
      [sp.frames[i], sp.frames[j]] = [sp.frames[j], sp.frames[i]];
    });
    return true;
  }

  // ------------------------------------------------------------- tags

  get tags(): Tag[] { return this.sprite.tags ?? []; }

  /** Tag frames `fromIndex`–`toIndex` (one undo step). Returns the new tag's position in the list. */
  addTag(name: string, fromIndex: number, toIndex: number): number {
    const sp = this.sprite, n = sp.frames.length;
    const a = Math.max(0, Math.min(n - 1, Math.min(fromIndex, toIndex))), b = Math.max(0, Math.min(n - 1, Math.max(fromIndex, toIndex)));
    const used = new Set(this.tags.map((t) => t.color));
    const color = TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[this.tags.length % TAG_COLORS.length];
    this.structural('Add tag', () => {
      sp.tags = [...this.tags, { name: name.trim() || 'Tag', from: sp.frames[a].id, to: sp.frames[b].id, play: 'loop', color }];
    });
    return this.tags.length - 1;
  }

  /** Change a tag: name, play mode, colour, reverse, or its frame range (as indexes). */
  updateTag(index: number, patch: Partial<Omit<Tag, 'from' | 'to'>> & { fromIndex?: number; toIndex?: number }) {
    const sp = this.sprite, t = this.tags[index];
    if (!t) return;
    const n = sp.frames.length;
    const next: Tag = { ...t };
    if (patch.name !== undefined) next.name = patch.name.trim() || t.name;
    if (patch.play) next.play = patch.play;
    if (patch.color) next.color = patch.color;
    if (patch.reverse !== undefined) next.reverse = patch.reverse;
    if (patch.fromIndex !== undefined) next.from = sp.frames[Math.max(0, Math.min(n - 1, patch.fromIndex))].id;
    if (patch.toIndex !== undefined) next.to = sp.frames[Math.max(0, Math.min(n - 1, patch.toIndex))].id;
    // Keep from ≤ to.
    const fi = sp.frames.findIndex((f) => f.id === next.from), ti = sp.frames.findIndex((f) => f.id === next.to);
    if (fi > ti) [next.from, next.to] = [next.to, next.from];
    if (JSON.stringify(next) === JSON.stringify(t)) return;
    this.structural('Edit tag', () => { sp.tags = this.tags.map((x, i) => (i === index ? next : { ...x })); });
  }

  deleteTag(index: number) {
    if (!this.tags[index]) return;
    this.structural('Delete tag', () => { this.sprite.tags = this.tags.filter((_, i) => i !== index); });
  }

  /** The colour at a pixel as you see it (all visible layers), or null where it's empty. */
  colorAt(p: Pt): RGBA | null {
    if (p.x < 0 || p.y < 0 || p.x >= this.w || p.y >= this.h) return null;
    const c = compositeFrame(this.sprite, this.frameId, new Uint32Array(this.w * this.h))[p.y * this.w + p.x];
    return c >>> 24 ? c : null;
  }

  /** Set the duration (ms) of the current frame, or of every frame. */
  setFrameDuration(ms: number, all = false) {
    ms = Math.max(1, Math.min(65535, Math.round(ms)));
    this.structural(all ? 'Duration (all frames)' : 'Frame duration', () => {
      for (const f of all ? this.sprite.frames : [this.frame]) f.duration = ms;
    });
  }

  // ------------------------------------------------------------- history

  undo() {
    if (this.stroke) this.cancel();
    this.anchor();
    const c = this.history.undo();
    if (c) this.emit('pixels');
    return c;
  }

  redo() {
    if (this.stroke) this.cancel();
    this.anchor();
    const c = this.history.redo();
    if (c) this.emit('pixels');
    return c;
  }

  /** Record a non-pixel change (palette, rename …) that has already been applied. */
  record(cmd: Command) { this.history.push(cmd); this.emit('doc'); }
}

function labelFor(t: ToolId): string {
  return ({ pencil: 'Pencil', eraser: 'Eraser', shade: 'Shade', dither: 'Dither', line: 'Line', rect: 'Rectangle', ellipse: 'Ellipse', fill: 'Fill', replace: 'Replace colour', picker: 'Pick', select: 'Select', lasso: 'Lasso', wand: 'Magic wand' } as const)[t];
}
