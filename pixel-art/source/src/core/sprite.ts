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
