import { RGBA, blendOver } from './color';

// The in-memory document. It is a plain object (Maps + typed arrays only)
// so IndexedDB can store it directly via structured clone.

export interface Layer {
  id: number;
  name: string;
  visible: boolean;
  /** 0-255 */
  opacity: number;
}

export interface Frame {
  id: number;
  /** milliseconds */
  duration: number;
}

export interface TileGrid { w: number; h: number; }

/** How a tagged animation plays: round and round, once, or forwards then backwards. */
export type TagPlay = 'loop' | 'once' | 'pingpong';

/**
 * A named run of frames ("walk", "idle"), like Aseprite's tags. The ends are
 * frame ids, so the tag follows its frames when frames are added or moved.
 */
export interface Tag { name: string; from: number; to: number; play: TagPlay; reverse?: boolean; color: string; }

export const TAG_COLORS = ['#ff6b6b', '#ffc94d', '#6bd96b', '#4dd2ff', '#b38cff', '#ff8fd1', '#ff9f43', '#9aa3b8'];

/** First and last frame index of a tag (in order), or null if its frames are gone. */
export function tagRange(sp: Sprite, t: Tag): [number, number] | null {
  const a = sp.frames.findIndex((f) => f.id === t.from), b = sp.frames.findIndex((f) => f.id === t.to);
  if (a < 0 || b < 0) return null;
  return a <= b ? [a, b] : [b, a];
}

/**
 * The frame indexes in the order a tag plays them, for one pass: forwards,
 * backwards when reversed, and there-and-back for ping-pong (without
 * repeating the end frames). With no tag: every frame, forwards.
 */
export function playOrder(sp: Sprite, t: Tag | null): number[] {
  const r = t ? tagRange(sp, t) : [0, sp.frames.length - 1] as [number, number];
  if (!r) return [];
  let seq: number[] = [];
  for (let i = r[0]; i <= r[1]; i++) seq.push(i);
  if (t?.reverse) seq.reverse();
  if (t?.play === 'pingpong' && seq.length > 2) seq = [...seq, ...seq.slice(1, -1).reverse()];
  return seq;
}

/** Tags after a frame is deleted: ends on that frame move inwards; a tag of only that frame goes. */
export function tagsWithoutFrame(sp: Sprite, frameId: number): Tag[] {
  const out: Tag[] = [];
  for (const t of sp.tags ?? []) {
    const r = tagRange(sp, t);
    if (!r) continue;
    const [a, b] = r, i = sp.frames.findIndex((f) => f.id === frameId);
    if (i < a || i > b) { out.push({ ...t }); continue; }
    if (a === b) continue; // the tag was just this frame
    const first = i === a ? sp.frames[a + 1].id : sp.frames[a].id;
    const last = i === b ? sp.frames[b - 1].id : sp.frames[b].id;
    out.push({ ...t, from: first, to: last });
  }
  return out;
}

export interface Sprite {
  name: string;
  width: number;
  height: number;
  /** Bottom-most first, like the .aseprite file order. */
  layers: Layer[];
  frames: Frame[];
  /** key = celKey(layerId, frameId). Missing = empty cel. */
  cels: Map<string, Uint32Array>;
  palette: RGBA[];
  paletteName: string;
  grid: TileGrid | null;
  nextId: number;
  /** Animation tags (older saves don't have them). */
  tags?: Tag[];
}

export const MIN_SIZE = 8;
export const MAX_SIZE = 256;

export const celKey = (layerId: number, frameId: number) => `${layerId}:${frameId}`;

export function clampSize(n: number): number {
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(n) || MIN_SIZE));
}

export function createSprite(opts: {
  name: string; width: number; height: number; palette: RGBA[]; paletteName: string; grid?: TileGrid | null;
}): Sprite {
  const s: Sprite = {
    name: opts.name,
    width: clampSize(opts.width),
    height: clampSize(opts.height),
    layers: [],
    frames: [],
    cels: new Map(),
    palette: opts.palette.slice(),
    paletteName: opts.paletteName,
    grid: opts.grid ?? null,
    nextId: 1,
  };
  s.layers.push({ id: s.nextId++, name: 'Layer 1', visible: true, opacity: 255 });
  s.frames.push({ id: s.nextId++, duration: 100 });
  return s;
}

export function getCel(s: Sprite, layerId: number, frameId: number): Uint32Array {
  const k = celKey(layerId, frameId);
  let c = s.cels.get(k);
  if (!c) {
    c = new Uint32Array(s.width * s.height);
    s.cels.set(k, c);
  }
  return c;
}

export function peekCel(s: Sprite, layerId: number, frameId: number): Uint32Array | undefined {
  return s.cels.get(celKey(layerId, frameId));
}

/** Composite all visible layers of a frame into `out` (length w*h). */
export function compositeFrame(s: Sprite, frameId: number, out: Uint32Array, opts: { includeHidden?: boolean } = {}): Uint32Array {
  out.fill(0);
  for (const layer of s.layers) {
    if (!layer.visible && !opts.includeHidden) continue;
    const cel = peekCel(s, layer.id, frameId);
    if (!cel) continue;
    const op = layer.opacity;
    for (let i = 0; i < cel.length; i++) {
      const src = cel[i];
      if (src >>> 24 === 0) continue;
      out[i] = op === 255 && src >>> 24 === 255 ? src : blendOver(out[i], src, op);
    }
  }
  return out;
}

export function cloneSprite(s: Sprite): Sprite {
  const cels = new Map<string, Uint32Array>();
  for (const [k, v] of s.cels) cels.set(k, v.slice());
  return {
    ...s,
    layers: s.layers.map((l) => ({ ...l })),
    frames: s.frames.map((f) => ({ ...f })),
    cels,
    palette: s.palette.slice(),
    grid: s.grid ? { ...s.grid } : null,
  };
}
