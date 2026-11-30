import { RGBA, rgba, red, green, blue, rgbToHsv, hsvToRgb, toCss } from '../core/color';
import { h } from './dom';

// A hue/saturation wheel: hue goes round (red at the top, clockwise),
// saturation goes from grey in the middle to full colour at the edge.
// Palette colours can be shown as dots on it, so you can see how a palette
// is spread out and where a new colour would sit.

export interface WheelState {
  h: number; // 0-360
  s: number; // 0-1
  v: number; // 0-1, brightness the disc is drawn at
  /** Show the h/s pick ring. */
  showPick?: boolean;
  markers?: RGBA[];
  selected?: RGBA | null;
}

export interface Wheel {
  el: HTMLElement;
  draw(state: WheelState): void;
}

const DISC_RES = 200; // the disc is rendered small and scaled up; it's a smooth gradient

export function colorWheel(opts: {
  /** Called while dragging on the wheel. */
  onPick?: (h: number, s: number) => void;
  /** Called when a palette dot is tapped. */
  onMarker?: (c: RGBA) => void;
}): Wheel {
  const canvas = h('canvas', { class: 'wheel-canvas' }) as HTMLCanvasElement;
  const el = h('div', { class: 'wheel' }, canvas);
  const disc = document.createElement('canvas');
  disc.width = disc.height = DISC_RES;
  let discV = -1;
  let state: WheelState = { h: 0, s: 0, v: 1 };
  let markerPos: { x: number; y: number; c: RGBA }[] = [];

  const renderDisc = (v: number) => {
    if (v === discV) return;
    discV = v;
    const ctx = disc.getContext('2d')!;
    const img = ctx.createImageData(DISC_RES, DISC_RES);
    const px = new Uint32Array(img.data.buffer);
    const c = DISC_RES / 2;
    for (let y = 0; y < DISC_RES; y++) {
      for (let x = 0; x < DISC_RES; x++) {
        const dx = x + 0.5 - c, dy = y + 0.5 - c;
        const r = Math.hypot(dx, dy) / c;
        if (r > 1.01) continue;
        let hue = (Math.atan2(dx, -dy) * 180) / Math.PI;
        if (hue < 0) hue += 360;
        const [R, G, B] = hsvToRgb(hue % 360, Math.min(1, r), v);
        px[y * DISC_RES + x] = rgba(R, G, B);
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  const geom = () => {
    const w = canvas.width;
    const pad = Math.round(w * 0.045);
    return { cx: w / 2, cy: w / 2, R: w / 2 - pad };
  };
  const pos = (hue: number, s: number) => {
    const { cx, cy, R } = geom();
    const a = (hue * Math.PI) / 180;
    return { x: cx + Math.sin(a) * s * R, y: cy - Math.cos(a) * s * R };
  };

  const draw = (next: WheelState) => {
    state = next;
    const dpr = window.devicePixelRatio || 1;
    const size = Math.max(120, Math.round((el.clientWidth || 260) * dpr));
    if (canvas.width !== size || canvas.height !== size) { canvas.width = canvas.height = size; }
    const ctx = canvas.getContext('2d')!;
    const { cx, cy, R } = geom();
    ctx.clearRect(0, 0, size, size);
    renderDisc(Math.round(next.v * 100) / 100);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(disc, cx - R, cy - R, R * 2, R * 2);
    ctx.restore();
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeStyle = '#0008';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();

    // Palette dots. Identical colours share one dot.
    const dotR = Math.max(5, size * 0.028);
    markerPos = [];
    const seen = new Set<RGBA>();
    for (const c of next.markers ?? []) {
      if (seen.has(c) || (c >>> 24) === 0) continue; // skip repeats and empty slots
      seen.add(c);
      const [hh, ss] = rgbToHsv(red(c), green(c), blue(c));
      const p = pos(hh, ss);
      markerPos.push({ ...p, c });
      const sel = next.selected === c;
      ctx.beginPath(); ctx.arc(p.x, p.y, sel ? dotR * 1.45 : dotR, 0, Math.PI * 2);
      ctx.fillStyle = toCss(c | 0xff000000); ctx.fill();
      ctx.lineWidth = sel ? 3 * dpr : 1.5 * dpr;
      ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.lineWidth = 1 * dpr; ctx.strokeStyle = '#000';
      ctx.beginPath(); ctx.arc(p.x, p.y, (sel ? dotR * 1.45 : dotR) + 1.5 * dpr, 0, Math.PI * 2); ctx.stroke();
    }

    if (next.showPick) {
      const p = pos(next.h, next.s);
      const r = dotR * 1.6;
      ctx.lineWidth = 4 * dpr; ctx.strokeStyle = '#000';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2 * dpr; ctx.strokeStyle = '#fff';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
    }
  };

  // Input
  const toCanvas = (e: PointerEvent) => {
    const b = canvas.getBoundingClientRect();
    const k = canvas.width / b.width;
    return { x: (e.clientX - b.left) * k, y: (e.clientY - b.top) * k, k };
  };
  const pickAt = (x: number, y: number) => {
    const { cx, cy, R } = geom();
    const dx = x - cx, dy = y - cy;
    let hue = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (hue < 0) hue += 360;
    opts.onPick?.(hue % 360, Math.min(1, Math.hypot(dx, dy) / R));
  };
  let dragging = false;
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const { x, y, k } = toCanvas(e);
    if (opts.onMarker && markerPos.length) {
      let best: (typeof markerPos)[number] | null = null, bestD = 22 * k; // finger-sized hit area
      for (const m of markerPos) {
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < bestD) { bestD = d; best = m; }
      }
      if (best) { opts.onMarker(best.c); return; }
    }
    if (!opts.onPick) return;
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    pickAt(x, y);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const { x, y } = toCanvas(e);
    pickAt(x, y);
  });
  const end = () => { dragging = false; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  // Redraw at the right resolution once the panel has a size.
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => draw(state)).observe(el);
  }
  return { el, draw };
}
