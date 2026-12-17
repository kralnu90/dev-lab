// The Dev Lab clipboard: copy a picture in one tool, paste it in another (Pixel Art, Studio Art, Tileset
// Creator, Storyboard). Every tool is on the same origin, so the picture is kept in a small IndexedDB store
// (it survives moving between tools and restarting); open tools hear about new copies through a
// BroadcastChannel. When the browser or app allows it, the picture also goes onto the system clipboard as a
// PNG, so you can paste it into other apps too, and a picture copied in another app (a screenshot, say) can be
// pasted into a tool with Ctrl+V.
//
//   await copyPicture(canvasOrImageData, { from: 'Pixel Art', name: 'Slime', pixel: true })
//   const meta = await peek()          // { w, h, from, name, pixel, time } or null: is there anything to paste?
//   const pic = await readPicture()    // { canvas, w, h, from, name, pixel, time } or null
//   onChange(meta => …)                // something new was copied (in this tool or another open one)
//   pictureFromPasteEvent(e)           // a picture in a paste event (Ctrl+V from another app), or null
//   rgbaOf(canvas) / canvasFromRGBA(data, w, h)
//
// `pixel: true` marks pixel art, so a smooth tool can scale it up crisply instead of blurring it.

const DB = 'kdl-labclip', STORE = 'clip', KEY = 'current';
const MAX_SIDE = 4096; // bigger pictures are refused (memory on phones)

let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbP;
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, mode), s = tx.objectStore(STORE);
    const req = fn(s);
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('kdl-labclip') : null;
const listeners = new Set();
if (channel) channel.onmessage = e => { for (const fn of listeners) { try { fn(e.data); } catch (err) { console.warn(err); } } };

/** Call `fn(meta)` whenever something is copied (here or in another open tool). Returns a function to stop. */
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function toCanvas(src) {
  if (src && typeof src.getContext === 'function' && src.width) return src;
  if (src && src.data && src.width) return canvasFromRGBA(src.data, src.width, src.height);
  throw new Error('Nothing to copy');
}

export function canvasFromRGBA(data, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const bytes = data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data.buffer, data.byteOffset, w * h * 4);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes), w, h), 0, 0);
  return c;
}

/** The picture's pixels: { data: Uint8ClampedArray (RGBA), width, height }. */
export function rgbaOf(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
}

const pngOf = c => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not make a PNG'))), 'image/png'));

/** Is the picture completely see-through? (Then there's nothing worth copying.) */
function isEmpty(c) {
  const d = rgbaOf(c).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
  return true;
}

/**
 * Put a picture on the lab clipboard (and the system clipboard when allowed).
 * Returns { ok: true, meta } or { ok: false, reason }.
 */
export async function copyPicture(src, info = {}) {
  let c;
  try { c = toCanvas(src); } catch (e) { return { ok: false, reason: e.message }; }
  if (c.width > MAX_SIDE || c.height > MAX_SIDE) return { ok: false, reason: `Too big to copy (over ${MAX_SIDE} pixels)` };
  if (isEmpty(c)) return { ok: false, reason: 'Nothing there to copy (it\'s all see-through)' };
  const blob = await pngOf(c);
  let system = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof ClipboardItem === 'function') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      system = true;
    }
  } catch (e) { /* not allowed here (no focus, older WebView…): the lab clipboard still works */ }
  const meta = { w: c.width, h: c.height, from: info.from || '', name: info.name || '', pixel: !!info.pixel, time: Date.now(), system };
  await idb('readwrite', s => s.put({ ...meta, blob }, KEY));
  if (channel) channel.postMessage(meta);
  for (const fn of listeners) { try { fn(meta); } catch (err) { console.warn(err); } }
  return { ok: true, meta };
}

/** What's on the lab clipboard, without loading the picture: { w, h, from, name, pixel, time } or null. */
export async function peek() {
  try {
    const r = await idb('readonly', s => s.get(KEY));
    if (!r) return null;
    const { blob, ...meta } = r;
    return meta;
  } catch (e) { return null; }
}

async function decode(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  return c;
}

/** The picture on the lab clipboard: { canvas, w, h, from, name, pixel, time } or null. */
export async function readPicture() {
  let r;
  try { r = await idb('readonly', s => s.get(KEY)); } catch (e) { return null; }
  if (!r || !r.blob) return null;
  const canvas = await decode(r.blob);
  const { blob, ...meta } = r;
  return { ...meta, canvas, w: canvas.width, h: canvas.height };
}

/** Empty the lab clipboard (Reset all lab data). */
export async function clear() { try { await idb('readwrite', s => s.delete(KEY)); } catch (e) { /* fine */ } }

/**
 * A picture pasted from outside (Ctrl+V with a screenshot or an image copied in another app): returns
 * { canvas, w, h, from: 'another app', pixel: false } and keeps it on the lab clipboard too, or null when the
 * paste has no picture or it's the same picture the lab already has (then use readPicture(), which knows more).
 */
export async function pictureFromPasteEvent(e) {
  const items = e && e.clipboardData ? [...e.clipboardData.items] : [];
  const it = items.find(i => i.kind === 'file' && /^image\//.test(i.type));
  if (!it) return null;
  const file = it.getAsFile();
  if (!file) return null;
  let canvas;
  try { canvas = await decode(file); } catch (err) { return null; }
  const mine = await peek();
  // We put our own copy on the system clipboard too: the same size means it's ours (keep its pixel-art flag).
  if (mine && mine.system && mine.w === canvas.width && mine.h === canvas.height) return null;
  if (mine && !mine.system && Date.now() - mine.time < 10 * 60 * 1000) return null; // ours is newer than we can tell
  await copyPicture(canvas, { from: 'another app' });
  return { canvas, w: canvas.width, h: canvas.height, from: 'another app', name: '', pixel: false, time: Date.now() };
}

/**
 * The picture to paste now: one pasted from another app (if `pasteEvent` has one that's new) or the lab
 * clipboard's. null when there's nothing.
 */
export async function pictureToPaste(pasteEvent) {
  const outside = pasteEvent ? await pictureFromPasteEvent(pasteEvent) : null;
  return outside || readPicture();
}

/** A short label for buttons and toasts: "32 × 32 from Pixel Art". */
export const describe = m => (m ? `${m.w} × ${m.h}${m.from ? ' from ' + m.from : ''}` : '');

/**
 * Scale a picture by a whole number (nearest neighbour), for putting pixel art into a smooth painting without
 * blurring it. Returns a new canvas.
 */
export function scaleCrisp(canvas, factor) {
  const f = Math.max(1, Math.round(factor));
  if (f === 1) return canvas;
  const c = document.createElement('canvas'); c.width = canvas.width * f; c.height = canvas.height * f;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

/**
 * How much to scale pixel art so it shows up at a sensible size on a big canvas: about a quarter of the
 * canvas's shorter side, whole numbers only, never past the canvas.
 */
export function crispFactor(w, h, targetW, targetH) {
  const want = Math.min(targetW, targetH) / 4 / Math.max(w, h);
  const fit = Math.min(targetW / w, targetH / h);
  return Math.max(1, Math.min(Math.floor(fit), Math.round(want)));
}
