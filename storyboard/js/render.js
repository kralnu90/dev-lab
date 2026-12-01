// Pictures in the browser: decoding stored Blobs (cached), drawing a panel, thumbnails, fitting imported
// pictures to the panel, and Blob ↔ data URL for files.
import { aspectOf, cameraAt, stickerFrame } from './model.js';

const cache = new WeakMap();
/** ImageBitmap for a Blob, decoded once and cached for as long as the Blob is alive. */
export function bitmapOf(blob) {
  if (!blob) return Promise.resolve(null);
  let p = cache.get(blob);
  if (!p) {
    p = createImageBitmap(blob).catch(e => { console.warn('Picture could not be decoded', e); return null; });
    cache.set(blob, p);
  }
  return p;
}
export async function panelImages(p) {
  const [bg, ink, stickers] = await Promise.all([bitmapOf(p.bg), bitmapOf(p.ink), Promise.all((p.stickers || []).map(st => bitmapOf(st.img)))]);
  return { bg, ink, stickers };
}

/** Where a sticker sits on a w×h panel: centre, size, rotation (radians). */
export function stickerBox(st, img, w, h) {
  const fw = img ? img.width / st.frames : 1, fh = img ? img.height : 1;
  const dw = st.w * w, dh = dw * fh / fw;
  return { cx: st.x * w, cy: st.y * h, dw, dh, rot: st.rot * Math.PI / 180 };
}

/** Draw one sticker (the frame showing at `ms`). */
export function drawSticker(ctx, st, img, w, h, ms = 0) {
  if (!img) return;
  const b = stickerBox(st, img, w, h), fw = img.width / st.frames, f = stickerFrame(st, ms);
  ctx.save();
  ctx.translate(b.cx, b.cy);
  if (b.rot) ctx.rotate(b.rot);
  if (st.flip) ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = !st.pixel;
  ctx.drawImage(img, f * fw, 0, fw, img.height, -b.dw / 2, -b.dh / 2, b.dw, b.dh);
  ctx.restore();
}
export function drawStickers(ctx, p, imgs, w, h, ms = 0) {
  (p.stickers || []).forEach((st, i) => drawSticker(ctx, st, imgs.stickers && imgs.stickers[i], w, h, ms));
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

/** Paper, picture, drawing: the panel as it looks, into a w×h area of ctx (optionally through a camera move). */
export function drawPanel(ctx, p, imgs, w, h, { cam = null, ms = 0 } = {}) {
  ctx.save();
  ctx.fillStyle = p.paper || '#ffffff';
  ctx.fillRect(0, 0, w, h);
  if (cam && (cam.scale !== 1 || cam.x || cam.y)) {
    ctx.translate(w / 2 + cam.x * w, h / 2 + cam.y * h);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-w / 2, -h / 2);
    // Paper under the moved picture too, so shakes never show the canvas edge.
    ctx.fillRect(-w, -h, w * 3, h * 3);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (imgs.bg) ctx.drawImage(imgs.bg, 0, 0, w, h);
  drawStickers(ctx, p, imgs, w, h, ms);
  ctx.imageSmoothingEnabled = true;
  if (imgs.ink) ctx.drawImage(imgs.ink, 0, 0, w, h);
  ctx.restore();
}

/** A panel drawn at `width` pixels wide (height from the board's shape). */
export async function panelCanvas(p, aspect, width) {
  const a = aspectOf(aspect);
  const w = width || a.w, h = Math.round(w * a.h / a.w);
  const c = makeCanvas(w, h);
  drawPanel(c.getContext('2d'), p, await panelImages(p), w, h);
  return c;
}

/** A panel at a moment of its camera move (for the animatic). */
export function drawFrame(ctx, p, imgs, w, h, u, seed) {
  drawPanel(ctx, p, imgs, w, h, { cam: cameraAt(p.move, u, seed), ms: u * p.duration * 1000 });
}

export const canvasToBlob = (c, type = 'image/png', q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not make the picture'))), type, q));

/** The home card picture: the first panel with something on it (or the first panel). */
export async function coverOf(board) {
  const p = board.panels.find(x => x.ink || x.bg || (x.stickers && x.stickers.length)) || board.panels[0];
  const c = await panelCanvas(p, board.aspect, 320);
  return canvasToBlob(c, 'image/jpeg', 0.8);
}

/**
 * Fit an imported picture onto a panel-sized transparent canvas. cover fills the panel (cropping), contain
 * shows all of it. Small pictures (pixel art) are scaled up without blurring.
 */
export async function fitPicture(source, aspect, mode = 'cover') {
  const a = aspectOf(aspect);
  const img = source instanceof Blob ? await createImageBitmap(source) : source;
  const c = makeCanvas(a.w, a.h), g = c.getContext('2d');
  const k = mode === 'cover' ? Math.max(a.w / img.width, a.h / img.height) : Math.min(a.w / img.width, a.h / img.height);
  const w = img.width * k, h = img.height * k;
  g.imageSmoothingEnabled = k < 2; // pixel art: keep the pixels sharp
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (a.w - w) / 2, (a.h - h) / 2, w, h);
  return canvasToBlob(c);
}

/** Redraw a stored layer for a new board shape (shown whole and centred, nothing cut off). */
export async function refitLayer(blob, toAspect) {
  if (!blob) return null;
  const img = await bitmapOf(blob);
  if (!img) return null;
  return fitPicture(img, toAspect, 'contain');
}

export const blobToDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
export async function dataURLToBlob(url) { return (await fetch(url)).blob(); }
