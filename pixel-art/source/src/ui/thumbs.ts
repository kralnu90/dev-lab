import { Sprite, compositeFrame } from '../core/sprite';

/** Small PNG data URL of a frame, for project and snapshot lists. */
export function makeThumb(sp: Sprite, frameId: number, size = 96): string {
  const buf = compositeFrame(sp, frameId, new Uint32Array(sp.width * sp.height));
  const src = document.createElement('canvas');
  src.width = sp.width; src.height = sp.height;
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf.buffer as ArrayBuffer), sp.width, sp.height), 0, 0);
  const s = Math.max(1, Math.floor(size / Math.max(sp.width, sp.height)));
  const out = document.createElement('canvas');
  out.width = sp.width * s; out.height = sp.height * s;
  const c = out.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  c.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

