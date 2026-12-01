// Cut an image into tiles. Pure: works on { width, height, data } (ImageData-shaped), so Node can test it.
import { isEmptyPixels, tileHash, samePixels } from './model.js';

/** How many whole tiles fit, given margins (offset) and gaps (spacing). */
export function gridFor(width, height, tw, th, { offX = 0, offY = 0, gapX = 0, gapY = 0 } = {}) {
  const cols = Math.max(0, Math.floor((width - offX + gapX) / (tw + gapX)));
  const rows = Math.max(0, Math.floor((height - offY + gapY) / (th + gapY)));
  return { cols, rows };
}

/** Copy the pixels of one tile out of an image. */
export function cutTile(img, x, y, tw, th) {
  const px = new Uint8ClampedArray(tw * th * 4);
  for (let r = 0; r < th; r++) {
    const sy = y + r;
    if (sy < 0 || sy >= img.height) continue;
    const x0 = Math.max(0, x), x1 = Math.min(img.width, x + tw);
    if (x1 <= x0) continue;
    px.set(img.data.subarray((sy * img.width + x0) * 4, (sy * img.width + x1) * 4), (r * tw + (x0 - x)) * 4);
  }
  return px;
}

/**
 * Slice an image into tiles.
 * existing: tiles already in the tileset (to skip duplicates of them too).
 * Returns { tiles: [px], cols, rows, total, empty, dupes, map: Int32Array }
 *   map[r*cols+c] = index into the FINAL tileset (existing.length + k), an existing index for a duplicate, or -1 for empty.
 *   That lets "Also place on the map" rebuild the original picture from the deduplicated tiles.
 */
export function sliceImage(img, tw, th, opts = {}) {
  const { skipEmpty = true, skipDupes = true, existing = [] } = opts;
  const { cols, rows } = gridFor(img.width, img.height, tw, th, opts);
  const offX = opts.offX || 0, offY = opts.offY || 0, gapX = opts.gapX || 0, gapY = opts.gapY || 0;
  const seen = new Map(); // hash → [{ index, px }]
  const remember = (px, index) => {
    const h = tileHash(px);
    if (!seen.has(h)) seen.set(h, []);
    seen.get(h).push({ index, px });
  };
  const find = px => {
    const list = seen.get(tileHash(px));
    if (!list) return -1;
    const hit = list.find(e => samePixels(e.px, px));
    return hit ? hit.index : -1;
  };
  if (skipDupes) existing.forEach((px, i) => remember(px, i));

  const tiles = [], map = new Int32Array(cols * rows).fill(-1);
  let empty = 0, dupes = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const px = cutTile(img, offX + c * (tw + gapX), offY + r * (th + gapY), tw, th);
    if (skipEmpty && isEmptyPixels(px)) { empty++; continue; }
    if (skipDupes) {
      const hit = find(px);
      if (hit >= 0) { dupes++; map[r * cols + c] = hit; continue; }
    }
    const index = existing.length + tiles.length;
    tiles.push(px);
    map[r * cols + c] = index;
    if (skipDupes) remember(px, index);
  }
  return { tiles, cols, rows, total: cols * rows, empty, dupes, map };
}

/** Guess a tile size for an image: prefers the hint, then common sizes that divide it exactly. */
export function guessTileSize(width, height, hint) {
  if (hint && width % hint.w === 0 && height % hint.h === 0) return { w: hint.w, h: hint.h };
  for (const s of [16, 32, 8, 24, 48, 64, 12, 20]) if (width % s === 0 && height % s === 0 && width >= s && height >= s) return { w: s, h: s };
  return { w: 16, h: 16 };
}

/** Composite a Pixel Art sprite frame (layers of packed RGBA Uint32Array cels) into RGBA bytes. */
export function compositeSpriteFrame(sprite, frameId) {
  const n = sprite.width * sprite.height;
  const out = new Uint8ClampedArray(n * 4);
  for (const layer of sprite.layers || []) {
    if (!layer.visible) continue;
    const cel = sprite.cels.get(`${layer.id}:${frameId}`);
    if (!cel) continue;
    const op = (layer.opacity ?? 255) / 255;
    for (let i = 0; i < n; i++) {
      const c = cel[i] >>> 0, sa = ((c >>> 24) & 255) / 255 * op;
      if (sa <= 0) continue;
      const o = i * 4, da = out[o + 3] / 255;
      const a = sa + da * (1 - sa);
      for (let k = 0; k < 3; k++) {
        const s = (c >>> (8 * k)) & 255;
        out[o + k] = Math.round((s * sa + out[o + k] * da * (1 - sa)) / a);
      }
      out[o + 3] = Math.round(a * 255);
    }
  }
  return out;
}

/** All frames of a sprite side by side (one row), so animation frames become neighbouring tiles. */
export function spriteToImage(sprite, { frames = 'all' } = {}) {
  const list = frames === 'first' ? sprite.frames.slice(0, 1) : sprite.frames;
  const fw = sprite.width, fh = sprite.height, width = fw * list.length;
  const data = new Uint8ClampedArray(width * fh * 4);
  list.forEach((f, k) => {
    const px = compositeSpriteFrame(sprite, f.id);
    for (let y = 0; y < fh; y++) data.set(px.subarray(y * fw * 4, (y + 1) * fw * 4), (y * width + k * fw) * 4);
  });
  return { width, height: fh, data };
}

/**
 * Work out where a sliced sheet goes in the tileset.
 * keepLayout: every source row starts a new tileset row (padded with empty tiles), so multi-tile
 *   objects stay together. If the sheet is wider than the tileset, the tileset widens (cols grows).
 * Otherwise: the (already deduplicated) tiles are simply appended.
 * Returns { add: [px], cols, srcIndex: Int32Array } where srcIndex maps each sliced cell (from
 * sliceImage().map, which counted from `existingCount`) to its final tileset index.
 */
export function placeSlice(sliced, existingCount, tileCols, tw, th, keepLayout) {
  const blank = () => new Uint8ClampedArray(tw * th * 4);
  if (!keepLayout) {
    return { add: sliced.tiles, cols: tileCols, srcIndex: Int32Array.from(sliced.map) };
  }
  const cols = existingCount === 0 ? Math.max(1, sliced.cols) : Math.max(tileCols, sliced.cols);
  const add = [];
  let next = existingCount;
  // start on a fresh row
  while (next % cols !== 0) { add.push(blank()); next++; }
  const srcIndex = new Int32Array(sliced.cols * sliced.rows).fill(-1);
  for (let r = 0; r < sliced.rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * sliced.cols + c;
      if (c < sliced.cols && sliced.map[k] >= 0) {
        // sliceImage numbered new tiles from existingCount; a lower number is a duplicate of an older tile.
        const t = sliced.map[k];
        if (t >= existingCount) { add.push(sliced.tiles[t - existingCount]); srcIndex[k] = next; }
        else { add.push(blank()); srcIndex[k] = t; }
      } else add.push(blank());
      next++;
    }
  }
  // drop trailing padding after the last real tile
  while (add.length && next - 1 >= existingCount && !add[add.length - 1].some(v => v !== 0) && !srcIndex.includes(next - 1)) { add.pop(); next--; }
  return { add, cols, srcIndex };
}
