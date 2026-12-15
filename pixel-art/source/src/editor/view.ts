import { greyscaleInPlace } from '../core/shading';
import { maskEdges } from '../core/selmask';
import { Editor } from './editor';
import { compositeFrame } from '../core/sprite';

export interface ViewCallbacks {
  onUndoGesture(): void;
  onRedoGesture(): void;
  onCursor(x: number, y: number, inside: boolean): void;
  onZoom(scale: number): void;
  /** Called before a stroke starts; return false to stop it (and swallow the touch). */
  onBeforeDraw?(): boolean;
  /** The first time a stylus touches the canvas. */
  onPenSeen?(): void;
  /** The reference image was dragged (to save its new position). */
  onReferenceMoved?(): void;
  /** Touch and hold picked up a colour from the canvas. */
  onHoldPick?(color: number): void;
}

/** How long a finger or pen must stay still to pick a colour instead of drawing. */
export const HOLD_PICK_MS = 450;
const HOLD_PICK_TOOLS = ['pencil', 'eraser', 'shade', 'dither', 'fill'];

export interface OnionSettings {
  enabled: boolean;
  prev: number;
  next: number;
  /** 0-1 */
  opacity: number;
  tint: boolean;
}

export interface ReferenceImage {
  img: CanvasImageSource & { width: number; height: number };
  /** 0-1 */
  opacity: number;
  /** Position of the image's top-left corner, in sprite pixels. */
  x: number;
  y: number;
  /** Sprite pixels per image pixel. */
  scale: number;
  onTop: boolean;
  visible: boolean;
}

interface Ptr { id: number; x: number; y: number; sx: number; sy: number; type: string; ignored?: boolean; }

const TAP_MS = 320;
const TAP_SLOP = 14;
const MIN_SCALE = 0.5;
const MAX_SCALE = 96;
const CURSOR_SPEED = 0.7;

const mod = (n: number, m: number) => ((n % m) + m) % m;

/**
 * Renders the sprite with zoom/pan and turns pointer input into strokes and
 * gestures.
 *
 * Normal mode: 1 finger draws, 2 fingers pinch-zoom/pan.
 * Stylus mode: the pen draws, 1 finger pans, 2 fingers pinch; touches while
 *   the pen is down are ignored (palm rejection).
 * Cursor mode: 1 finger moves a crosshair (like a trackpad); the on-screen
 *   Draw button paints at the crosshair.
 * Always: 2-finger tap = undo, 3-finger tap = redo; mouse wheel zooms,
 *   middle/right drag pans.
 */
export class CanvasView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sprCanvas = document.createElement('canvas');
  private sprCtx: CanvasRenderingContext2D;
  private img!: ImageData;
  private buf!: Uint32Array;
  scale = 8;
  ox = 0;
  oy = 0;
  showGrid = true;
  onion: OnionSettings = { enabled: false, prev: 1, next: 1, opacity: 0.35, tint: true };
  /** While playing, onion skin is hidden. */
  playing = false;
  stylusMode = false;
  tileMode = false;
  /** Values check: show the drawing in greys (the file is not changed). */
  greyscale = false;
  /** Small actual-size (1× and 2×) preview in the top-right corner. */
  preview1x = false;
  /** Pixel checker marks to draw over the canvas (sprite coordinates). */
  checkMarks: { x: number; y: number; color: string }[] = [];
  /** Touch and hold (finger or pen, drawing tools) picks the colour under it. */
  holdPick = true;
  private holdTimer = 0;
  private holdAt: { x: number; y: number; id: number } | null = null;
  private selEdgesFor: object | null = null;
  private selEdges: [number, number, number, number][] = [];
  reference: ReferenceImage | null = null;
  /** When true, one-finger drags move the reference image instead of drawing. */
  adjustReference = false;
  private _cursorMode = false;
  private cursorX = 0;
  private cursorY = 0;
  private cursorDrawing = false;
  private hover: { x: number; y: number } | null = null;
  private penSeen = false;
  private penDown = false;
  private drawPtr = -1;
  private onionCanvas = document.createElement('canvas');
  private onionKey = '';
  private dpr = 1;
  private dirty = true;
  private lastRev = -1;
  private raf = 0;
  private ptrs = new Map<number, Ptr>();
  private mode: 'idle' | 'draw' | 'gesture' | 'pan' | 'one' = 'idle';
  private oneKind: 'pan' | 'cursor' | 'refmove' = 'pan';
  private gestureStart = 0;
  private gestureMax = 0;
  private gestureMoved = false;
  private pinch: { d: number; mx: number; my: number; scale: number; ox: number; oy: number } | null = null;
  private resizeObs: ResizeObserver;
  private destroyed = false;

  constructor(private host: HTMLElement, private ed: Editor, private cb: ViewCallbacks) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view-canvas';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.sprCtx = this.sprCanvas.getContext('2d', { willReadFrequently: false })!;
    this.allocSprite();

    const c = this.canvas;
    c.addEventListener('pointerdown', this.onDown);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onUp);
    c.addEventListener('lostpointercapture', this.onUp);
    c.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.invalidate(); } });
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    ed.on(() => this.invalidate());
    this.resize();
    this.fit();
    this.loop();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.canvas.remove();
  }

  private allocSprite() {
    const { width: w, height: h } = this.ed.sprite;
    this.sprCanvas.width = w;
    this.sprCanvas.height = h;
    this.img = this.sprCtx.createImageData(w, h);
    this.buf = new Uint32Array(this.img.data.buffer);
  }

  invalidate() { this.dirty = true; }

  private resize() {
    const r = this.host.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.canvas.style.width = r.width + 'px';
    this.canvas.style.height = r.height + 'px';
    this.invalidate();
  }

  /** Zoom to fit the sprite (or the 3×3 tile preview) with a margin. */
  fit() {
    const r = this.host.getBoundingClientRect();
    const { width: w, height: h } = this.ed.sprite;
    const k = this.tileMode ? 3 : 1;
    let s = Math.min((r.width - 24) / (w * k), (r.height - 24) / (h * k));
    if (s >= 2) s = Math.floor(s);
    this.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
    this.ox = Math.round((r.width - w * this.scale) / 2);
    this.oy = Math.round((r.height - h * this.scale) / 2);
    this.cb.onZoom(this.scale);
    this.invalidate();
  }

  // ------------------------------------------------------------------ modes

  get cursorMode() { return this._cursorMode; }
  set cursorMode(v: boolean) {
    this._cursorMode = v;
    if (v) {
      const r = this.canvas.getBoundingClientRect();
      this.cursorX = r.width / 2;
      this.cursorY = r.height / 2;
    } else this.cursorUp();
    this.invalidate();
  }

  /** Sprite pixel under the crosshair. */
  private cursorPixel() {
    return { x: Math.floor((this.cursorX - this.ox) / this.scale), y: Math.floor((this.cursorY - this.oy) / this.scale) };
  }

  /** Move the crosshair by a screen distance (also used by the Draw button). */
  moveCursorBy(dx: number, dy: number) {
    const r = this.canvas.getBoundingClientRect();
    this.cursorX = Math.max(0, Math.min(r.width - 1, this.cursorX + dx * CURSOR_SPEED));
    this.cursorY = Math.max(0, Math.min(r.height - 1, this.cursorY + dy * CURSOR_SPEED));
    const p = this.cursorPixel();
    if (this.cursorDrawing) this.ed.move(p);
    this.cb.onCursor(...this.statusPt(p));
    this.invalidate();
  }

  /** Draw button pressed. */
  cursorDown() {
    if (!this._cursorMode || this.cursorDrawing) return;
    if (this.cb.onBeforeDraw && !this.cb.onBeforeDraw()) return;
    this.cursorDrawing = true;
    this.ed.begin(this.cursorPixel());
    this.invalidate();
  }

  /** Draw button released. */
  cursorUp() {
    if (!this.cursorDrawing) return;
    this.cursorDrawing = false;
    this.ed.end();
    this.invalidate();
  }

  // ------------------------------------------------------------------ render

  private loop = () => {
    if (this.destroyed) return;
    const animSel = !!this.ed.selection || !!this.ed.lassoPath;
    if (this.dirty || this.lastRev !== this.ed.revision || animSel) this.render();
    this.raf = requestAnimationFrame(this.loop);
  };

  private drawChecker(x0: number, y0: number, w: number, h: number) {
    const { ctx } = this;
    const cs = Math.max(4, Math.min(16, this.scale * 2));
    const W = this.canvas.width / this.dpr, H = this.canvas.height / this.dpr;
    const ax = Math.max(x0, 0), ay = Math.max(y0, 0), bx = Math.min(x0 + w, W), by = Math.min(y0 + h, H);
    if (bx <= ax || by <= ay) return;
    ctx.fillStyle = '#c9c6d3';
    ctx.fillRect(ax, ay, bx - ax, by - ay);
    ctx.fillStyle = '#ece9f3';
    const sx = x0 + Math.floor((ax - x0) / cs) * cs, sy = y0 + Math.floor((ay - y0) / cs) * cs;
    for (let y = sy; y < by; y += cs) {
      for (let x = sx; x < bx; x += cs) {
        if (((Math.round((x - x0) / cs) + Math.round((y - y0) / cs)) & 1) === 0) ctx.fillRect(x, y, cs, cs);
      }
    }
  }

  private drawReference(x0: number, y0: number) {
    const ref = this.reference;
    if (!ref || !ref.visible) return;
    const { ctx } = this, s = this.scale;
    ctx.save();
    ctx.globalAlpha = ref.opacity;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(ref.img, x0 + ref.x * s, y0 + ref.y * s, ref.img.width * ref.scale * s, ref.img.height * ref.scale * s);
    ctx.restore();
  }

  private render() {
    this.dirty = false;
    this.lastRev = this.ed.revision;
    const { ctx, dpr } = this;
    const sp = this.ed.sprite;
    if (this.sprCanvas.width !== sp.width || this.sprCanvas.height !== sp.height) this.allocSprite();

    compositeFrame(sp, this.ed.frameId, this.buf);
    if (this.greyscale) greyscaleInPlace(this.buf);
    this.sprCtx.putImageData(this.img, 0, 0);

    const W = this.canvas.width, H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = getComputedStyle(this.host).getPropertyValue('--canvas-bg') || '#15121f';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const s = this.scale, x0 = this.ox, y0 = this.oy, sw = sp.width * s, sh = sp.height * s;

    // Tile mode: the 8 neighbouring copies, slightly dimmed.
    if (this.tileMode) {
      ctx.imageSmoothingEnabled = false;
      for (let ty = -1; ty <= 1; ty++) for (let tx = -1; tx <= 1; tx++) {
        if (!tx && !ty) continue;
        const nx = x0 + tx * sw, ny = y0 + ty * sh;
        this.drawChecker(nx, ny, sw, sh);
        ctx.drawImage(this.sprCanvas, nx, ny, sw, sh);
      }
      ctx.fillStyle = 'rgba(21,18,31,0.28)';
      ctx.fillRect(x0 - sw, y0 - sh, sw * 3, sh);
      ctx.fillRect(x0 - sw, y0 + sh, sw * 3, sh);
      ctx.fillRect(x0 - sw, y0, sw, sh);
      ctx.fillRect(x0 + sw, y0, sw, sh);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, sw, sh);
    ctx.clip();
    this.drawChecker(x0, y0, sw, sh);
    if (this.reference && !this.reference.onTop) this.drawReference(x0, y0);
    ctx.imageSmoothingEnabled = false;
    if (this.onion.enabled && !this.playing && sp.frames.length > 1) {
      this.updateOnion();
      ctx.drawImage(this.onionCanvas, x0, y0, sw, sh);
    }
    ctx.drawImage(this.sprCanvas, x0, y0, sw, sh);
    if (this.reference?.onTop) this.drawReference(x0, y0);
    ctx.restore();

    // Pixel grid
    if (this.showGrid && s >= 6) {
      ctx.strokeStyle = 'rgba(30,20,50,0.18)';
      ctx.lineWidth = 1 / dpr;
      ctx.beginPath();
      const visL = Math.max(0, Math.floor(-x0 / s)), visR = Math.min(sp.width, Math.ceil((W / dpr - x0) / s));
      const visT = Math.max(0, Math.floor(-y0 / s)), visB = Math.min(sp.height, Math.ceil((H / dpr - y0) / s));
      for (let x = visL; x <= visR; x++) { const px = x0 + x * s; ctx.moveTo(px, y0 + visT * s); ctx.lineTo(px, y0 + visB * s); }
      for (let y = visT; y <= visB; y++) { const py = y0 + y * s; ctx.moveTo(x0 + visL * s, py); ctx.lineTo(x0 + visR * s, py); }
      ctx.stroke();
    }
    // Tile grid (tileset templates)
    if (sp.grid) {
      ctx.strokeStyle = 'rgba(80,200,255,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= sp.width; x += sp.grid.w) { ctx.moveTo(x0 + x * s + 0.5, y0); ctx.lineTo(x0 + x * s + 0.5, y0 + sh); }
      for (let y = 0; y <= sp.height; y += sp.grid.h) { ctx.moveTo(x0, y0 + y * s + 0.5); ctx.lineTo(x0 + sw, y0 + y * s + 0.5); }
      ctx.stroke();
    }
    // Outline of the canvas
    ctx.strokeStyle = this.tileMode ? 'rgba(255,201,77,0.8)' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 0.5, y0 - 0.5, sw + 1, sh + 1);

    // Mirror axes
    const o = this.ed.opts;
    if (o.mirrorX || o.mirrorY) {
      ctx.strokeStyle = 'rgba(255,93,143,0.9)';
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (o.mirrorX) { ctx.moveTo(x0 + sw / 2, y0 - 8); ctx.lineTo(x0 + sw / 2, y0 + sh + 8); }
      if (o.mirrorY) { ctx.moveTo(x0 - 8, y0 + sh / 2); ctx.lineTo(x0 + sw + 8, y0 + sh / 2); }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Selection marching ants (around any shape)
    const sel = this.ed.selection;
    if (sel) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (!sel.mask) ctx.rect(x0 + sel.x * s + 0.5, y0 + sel.y * s + 0.5, sel.w * s - 1, sel.h * s - 1);
      else {
        if (this.selEdgesFor !== sel) { this.selEdgesFor = sel; this.selEdges = maskEdges(sel); }
        for (const [ax, ay, bx, by] of this.selEdges) {
          ctx.moveTo(x0 + ax * s + 0.5, y0 + ay * s + 0.5);
          ctx.lineTo(x0 + bx * s + 0.5, y0 + by * s + 0.5);
        }
      }
      ctx.strokeStyle = '#000';
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -((performance.now() / 60) % 8);
      ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineDashOffset += 4;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Lasso being drawn
    const lp = this.ed.lassoPath;
    if (lp && lp.length > 1) {
      ctx.beginPath();
      lp.forEach((p, i) => { const X = x0 + (p.x + 0.5) * s, Y = y0 + (p.y + 0.5) * s; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
      ctx.closePath();
      ctx.fillStyle = 'rgba(77,210,255,0.15)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#4dd2ff';
      ctx.stroke();
    }

    // Pixel checker marks
    if (this.checkMarks.length) {
      ctx.lineWidth = Math.max(1, Math.min(3, s / 6));
      for (const m of this.checkMarks) {
        const r = Math.max(3, s * 0.7);
        const cx = x0 + (m.x + 0.5) * s, cy = y0 + (m.y + 0.5) * s;
        ctx.strokeStyle = 'rgba(0,0,0,0.65)';
        ctx.beginPath(); ctx.arc(cx, cy, r + 1, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = m.color;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      }
    }

    if (this.preview1x) this.drawPreview();

    // Hover marker (stylus hovering / mouse)
    if (this.hover && !this._cursorMode && this.mode !== 'draw') this.pixelBox(this.hover.x, this.hover.y, 'rgba(255,255,255,0.9)');

    // Cursor mode crosshair
    if (this._cursorMode) {
      const p = this.cursorPixel();
      this.pixelBox(p.x, p.y, this.cursorDrawing ? '#ffc94d' : '#ffffff');
      const cx = Math.round(this.cursorX) + 0.5, cy = Math.round(this.cursorY) + 0.5;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy); ctx.lineTo(cx - 5, cy); ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + 14, cy);
      ctx.moveTo(cx, cy - 14); ctx.lineTo(cx, cy - 5); ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + 14);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = this.cursorDrawing ? '#ffc94d' : '#ffffff';
      ctx.stroke();
    }
  }

  /** Actual-size preview (1× and 2×) in the top-right corner, on a plain backdrop. */
  private drawPreview() {
    const { ctx } = this;
    const sp = this.ed.sprite;
    const W = this.canvas.width / this.dpr;
    const big = Math.max(sp.width, sp.height);
    // 1× = one sprite pixel per CSS pixel (how it looks on a web page); 2× beside it when there's room.
    const show2 = big * 2 <= 160;
    const pad = 6, gap = 6;
    const w = sp.width + (show2 ? gap + sp.width * 2 : 0) + pad * 2;
    const hgt = (show2 ? sp.height * 2 : sp.height) + pad * 2;
    if (big > 256) return;
    const x = W - w - 8, y = 8;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = 'rgba(21,18,31,0.88)';
    ctx.fillRect(x, y, w, hgt);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hgt - 1);
    ctx.imageSmoothingEnabled = false;
    const snap = (v: number) => Math.round(v * this.dpr) / this.dpr;
    ctx.drawImage(this.sprCanvas, snap(x + pad), snap(y + pad), sp.width, sp.height);
    if (show2) ctx.drawImage(this.sprCanvas, snap(x + pad + sp.width + gap), snap(y + pad), sp.width * 2, sp.height * 2);
    ctx.restore();
  }

  /** Outline one sprite pixel (wrapped onto the canvas in tile mode). */
  private pixelBox(px: number, py: number, color: string) {
    const sp = this.ed.sprite;
    if (this.tileMode) { px = mod(px, sp.width); py = mod(py, sp.height); }
    if (px < 0 || py < 0 || px >= sp.width || py >= sp.height) return;
    const { ctx } = this, s = this.scale;
    const x = this.ox + px * s, y = this.oy + py * s;
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeRect(x - 1, y - 1, s + 2, s + 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = color;
    ctx.strokeRect(x + 0.5 - 1, y + 0.5 - 1, s + 1, s + 1);
  }

  /** Build (and cache) one image holding the faded neighbouring frames. */
  private updateOnion() {
    const sp = this.ed.sprite, o = this.onion;
    const key = `${this.ed.revision}|${this.ed.frameId}|${o.prev}|${o.next}|${o.opacity}|${o.tint}|${sp.width}x${sp.height}`;
    if (key === this.onionKey) return;
    this.onionKey = key;
    const oc = this.onionCanvas;
    oc.width = sp.width; oc.height = sp.height;
    const octx = oc.getContext('2d')!;
    octx.clearRect(0, 0, oc.width, oc.height);
    const tmp = document.createElement('canvas');
    tmp.width = sp.width; tmp.height = sp.height;
    const tctx = tmp.getContext('2d')!;
    const img = tctx.createImageData(sp.width, sp.height);
    const buf = new Uint32Array(img.data.buffer);
    const cur = this.ed.frameIndex;
    // Farthest first, so nearer frames sit on top.
    const jobs: [number, number][] = [];
    for (let d = o.prev; d >= 1; d--) jobs.push([cur - d, d]);
    for (let d = o.next; d >= 1; d--) jobs.push([cur + d, -d]);
    for (const [fi, d] of jobs) {
      const f = sp.frames[fi];
      if (!f) continue;
      compositeFrame(sp, f.id, buf);
      if (o.tint) {
        // Previous frames lean red, next frames lean blue.
        const [tr, tg, tb] = d > 0 ? [255, 70, 90] : [60, 150, 255];
        for (let i = 0; i < buf.length; i++) {
          const c = buf[i];
          if (!(c >>> 24)) continue;
          const r = ((c & 255) + tr) >> 1, g = (((c >>> 8) & 255) + tg) >> 1, b = (((c >>> 16) & 255) + tb) >> 1;
          buf[i] = ((c & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
        }
      }
      tctx.putImageData(img, 0, 0);
      octx.globalAlpha = o.opacity / Math.abs(d);
      octx.drawImage(tmp, 0, 0);
    }
    octx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ input

  toSprite(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: Math.floor((clientX - r.left - this.ox) / this.scale),
      y: Math.floor((clientY - r.top - this.oy) / this.scale),
    };
  }

  /** Coordinates for the status line (wrapped in tile mode). */
  private statusPt(p: { x: number; y: number }): [number, number, boolean] {
    const { width: w, height: h } = this.ed.sprite;
    if (this.tileMode) return [mod(p.x, w), mod(p.y, h), true];
    return [p.x, p.y, this.inside(p)];
  }

  private active() { return [...this.ptrs.values()].filter((p) => !p.ignored); }

  private startDraw(e: PointerEvent) {
    if (this.cb.onBeforeDraw && !this.cb.onBeforeDraw()) {
      // Treat it like a gesture so the touch does nothing until all fingers lift.
      this.mode = 'gesture'; this.gestureMax = 1; this.gestureMoved = true;
      return;
    }
    this.mode = 'draw';
    this.drawPtr = e.pointerId;
    this.hover = null;
    const at = this.toSprite(e.clientX, e.clientY);
    this.clearHold();
    const canHold = this.holdPick && e.pointerType !== 'mouse' && HOLD_PICK_TOOLS.includes(this.ed.tool);
    const under = canHold ? this.ed.colorAt(at) : null; // before the stroke paints over it
    this.ed.begin(at);
    if (canHold && under != null) {
      this.holdAt = { x: e.clientX, y: e.clientY, id: e.pointerId };
      this.holdTimer = window.setTimeout(() => {
        this.holdTimer = 0;
        if (this.mode !== 'draw' || this.drawPtr !== this.holdAt?.id) return;
        const c = under;
        this.ed.cancel();
        this.ed.setColor(c);
        this.mode = 'gesture'; this.gestureMax = 1; this.gestureMoved = true; this.drawPtr = -1;
        this.cb.onHoldPick?.(c);
        this.invalidate();
      }, HOLD_PICK_MS);
    }
  }

  private clearHold() {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = 0;
    this.holdAt = null;
  }

  private onDown = (e: PointerEvent) => {
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p: Ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, type: e.pointerType };

    // Palm rejection: while the pen is down, touches are ignored.
    if (e.pointerType === 'touch' && this.penDown) { p.ignored = true; this.ptrs.set(e.pointerId, p); return; }
    this.ptrs.set(e.pointerId, p);

    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) {
      this.mode = 'pan';
      return;
    }

    if (e.pointerType === 'pen') {
      if (!this.penSeen) { this.penSeen = true; this.cb.onPenSeen?.(); }
      // Fingers already on the screen are treated as a resting hand.
      if (this.mode === 'draw') this.ed.cancel();
      for (const q of this.ptrs.values()) if (q.id !== e.pointerId) q.ignored = true;
      this.pinch = null;
      this.penDown = true;
      if (this.adjustReference) { this.mode = 'one'; this.oneKind = 'refmove'; return; }
      this.startDraw(e);
      return;
    }

    const n = this.active().length;
    if (n === 1 && this.mode === 'idle') {
      this.gestureStart = performance.now();
      const touch = e.pointerType === 'touch';
      const kind = this.adjustReference ? 'refmove' : touch && this._cursorMode ? 'cursor' : touch && this.stylusMode ? 'pan' : null;
      if (kind) {
        this.mode = 'one'; this.oneKind = kind; this.gestureMax = 1; this.gestureMoved = false;
        return;
      }
      this.startDraw(e);
    } else if (n >= 2) {
      if (this.mode === 'draw') this.ed.cancel();
      else if (this.mode === 'idle') this.gestureStart = performance.now();
      if (this.mode !== 'gesture') { this.gestureMax = 0; this.gestureMoved = this.mode === 'one' && this.gestureMoved; }
      this.mode = 'gesture';
      this.gestureMax = Math.max(this.gestureMax, n);
      this.startPinch();
    }
  };

  private startPinch() {
    const [a, b] = this.active();
    if (!a || !b) { this.pinch = null; return; }
    const r = this.canvas.getBoundingClientRect();
    this.pinch = {
      d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mx: (a.x + b.x) / 2 - r.left,
      my: (a.y + b.y) / 2 - r.top,
      scale: this.scale, ox: this.ox, oy: this.oy,
    };
  }

  private onMove = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    const p = this.ptrs.get(e.pointerId);
    if (!p) {
      // Hovering mouse or stylus: show which pixel would be hit.
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        const sp = this.toSprite(e.clientX, e.clientY);
        this.cb.onCursor(...this.statusPt(sp));
        if (!this.hover || this.hover.x !== sp.x || this.hover.y !== sp.y) { this.hover = sp; this.invalidate(); }
      }
      return;
    }
    if (p.ignored) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;

    if (this.mode === 'pan') {
      this.ox += dx; this.oy += dy; this.invalidate();
      return;
    }
    if (this.mode === 'draw') {
      if (e.pointerId !== this.drawPtr) return;
      if (this.holdAt && Math.hypot(e.clientX - this.holdAt.x, e.clientY - this.holdAt.y) > TAP_SLOP) this.clearHold();
      // Use coalesced events for smooth fast strokes where available.
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ce of evs.length ? evs : [e]) this.ed.move(this.toSprite(ce.clientX, ce.clientY));
      this.cb.onCursor(...this.statusPt(this.toSprite(e.clientX, e.clientY)));
      return;
    }
    if (this.mode === 'one') {
      if (Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_SLOP) this.gestureMoved = true;
      if (this.oneKind === 'pan') { this.ox += dx; this.oy += dy; this.invalidate(); }
      else if (this.oneKind === 'cursor') this.moveCursorBy(dx, dy);
      else if (this.oneKind === 'refmove' && this.reference) {
        this.reference.x += dx / this.scale;
        this.reference.y += dy / this.scale;
        this.invalidate();
      }
      return;
    }
    if (this.mode === 'gesture') {
      if (Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_SLOP) this.gestureMoved = true;
      if (this.active().length >= 2 && this.pinch) {
        const [a, b] = this.active();
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
        const pz = this.pinch;
        const ns = Math.max(MIN_SCALE, Math.min(MAX_SCALE, pz.scale * (d / pz.d)));
        // Keep the sprite point that was under the start midpoint under the current midpoint.
        const wx = (pz.mx - pz.ox) / pz.scale, wy = (pz.my - pz.oy) / pz.scale;
        this.scale = ns;
        this.ox = mx - wx * ns;
        this.oy = my - wy * ns;
        this.cb.onZoom(ns);
        this.invalidate();
      }
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    this.ptrs.delete(e.pointerId);
    if (e.pointerType === 'pen') this.penDown = false;
    if (p.ignored) return;
    if (this.holdAt?.id === e.pointerId) this.clearHold();
    const n = this.active().length;
    if (this.mode === 'draw') {
      if (e.pointerId === this.drawPtr || n === 0) { this.ed.end(); this.mode = 'idle'; this.drawPtr = -1; }
      return;
    }
    if (this.mode === 'pan') {
      if (n === 0) this.mode = 'idle';
      return;
    }
    if (this.mode === 'one') {
      if (n === 0) {
        if (this.oneKind === 'refmove') this.cb.onReferenceMoved?.();
        this.mode = 'idle';
      }
      return;
    }
    if (this.mode === 'gesture') {
      if (n >= 2) this.startPinch();
      else this.pinch = null;
      if (n === 0) {
        const quick = performance.now() - this.gestureStart < TAP_MS;
        if (quick && !this.gestureMoved) {
          if (this.gestureMax === 2) this.cb.onUndoGesture();
          else if (this.gestureMax === 3) this.cb.onRedoGesture();
        }
        this.mode = 'idle';
      }
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const factor = Math.exp(-e.deltaY * 0.0015);
    this.zoomAt(mx, my, this.scale * factor);
  };

  zoomAt(mx: number, my: number, ns: number) {
    ns = Math.max(MIN_SCALE, Math.min(MAX_SCALE, ns));
    const wx = (mx - this.ox) / this.scale, wy = (my - this.oy) / this.scale;
    this.scale = ns;
    this.ox = mx - wx * ns;
    this.oy = my - wy * ns;
    this.cb.onZoom(ns);
    this.invalidate();
  }

  zoomBy(f: number) {
    const r = this.canvas.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, this.scale * f);
  }

  private inside(p: { x: number; y: number }) {
    return p.x >= 0 && p.y >= 0 && p.x < this.ed.w && p.y < this.ed.h;
  }
}
