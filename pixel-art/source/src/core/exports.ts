import { Sprite, compositeFrame } from './sprite';
import { encodePng, scalePixels } from './png';
import { encodeGif } from './gif';
import { writeAseprite } from './aseprite';

// Game-ready exports with consistent file names:
//   <name>.aseprite          source (layers, frames, durations, palette)
//   <name>.png               frame 1 as a still image
//   <name>.gif               animated preview
//   <name>-sheet.png         all frames in one image
//   <name>-sheet.json        frame rectangles + durations for the sheet
// A scale above 1 adds "@2x" etc. before the extension.

export function slugify(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sprite';
}

export const fileNames = (name: string, scale = 1) => {
  const base = slugify(name), sfx = scale > 1 ? `@${scale}x` : '';
  return {
    aseprite: `${base}.aseprite`,
    png: `${base}${sfx}.png`,
    gif: `${base}${sfx}.gif`,
    sheetPng: `${base}-sheet${sfx}.png`,
    sheetJson: `${base}-sheet${sfx}.json`,
  };
};

export interface ExportFile { name: string; data: Uint8Array; mime: string; }

export function framePixels(sp: Sprite, frameIndex: number): Uint32Array {
  return compositeFrame(sp, sp.frames[frameIndex].id, new Uint32Array(sp.width * sp.height));
}

export function exportAseprite(sp: Sprite): ExportFile {
  return { name: fileNames(sp.name).aseprite, data: writeAseprite(sp), mime: 'application/octet-stream' };
}

export function exportPng(sp: Sprite, frameIndex = 0, scale = 1): ExportFile {
  const px = scalePixels(framePixels(sp, frameIndex), sp.width, sp.height, scale);
  return { name: fileNames(sp.name, scale).png, data: encodePng(px, sp.width * scale, sp.height * scale), mime: 'image/png' };
}

export function exportGif(sp: Sprite, scale = 1): ExportFile {
  const frames = sp.frames.map((f, i) => ({ px: scalePixels(framePixels(sp, i), sp.width, sp.height, scale), delayMs: f.duration }));
  return { name: fileNames(sp.name, scale).gif, data: encodeGif(frames, sp.width * scale, sp.height * scale), mime: 'image/gif' };
}

export type SheetLayout = 'row' | 'grid';

export interface SheetJson {
  frames: {
    filename: string;
    frame: { x: number; y: number; w: number; h: number };
    rotated: false;
    trimmed: false;
    spriteSourceSize: { x: 0; y: 0; w: number; h: number };
    sourceSize: { w: number; h: number };
    duration: number;
  }[];
  meta: {
    app: string;
    version: string;
    image: string;
    format: 'RGBA8888';
    size: { w: number; h: number };
    scale: string;
    frameTags: never[];
    layers: { name: string; opacity: number; blendMode: 'normal' }[];
  };
}

/**
 * Sprite sheet + JSON. The JSON uses the same "array" shape as Aseprite's own
 * sheet export, so loaders written for that format work unchanged.
 */
export function exportSheet(sp: Sprite, opts: { scale?: number; layout?: SheetLayout; appVersion?: string } = {}): { png: ExportFile; json: ExportFile; data: SheetJson } {
  const s = opts.scale ?? 1, n = sp.frames.length;
  const cols = opts.layout === 'grid' ? Math.ceil(Math.sqrt(n)) : n;
  const rows = Math.ceil(n / cols);
  const fw = sp.width * s, fh = sp.height * s, W = cols * fw, H = rows * fh;
  const sheet = new Uint32Array(W * H);
  const names = fileNames(sp.name, s);
  const base = slugify(sp.name);
  const frames: SheetJson['frames'] = [];
  sp.frames.forEach((f, i) => {
    const px = scalePixels(framePixels(sp, i), sp.width, sp.height, s);
    const ox = (i % cols) * fw, oy = Math.floor(i / cols) * fh;
    for (let y = 0; y < fh; y++) sheet.set(px.subarray(y * fw, (y + 1) * fw), (oy + y) * W + ox);
    frames.push({
      filename: `${base}-${i}`,
      frame: { x: ox, y: oy, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
      duration: f.duration,
    });
  });
  const data: SheetJson = {
    frames,
    meta: {
      app: 'Kralnu Dev Lab – Pixel Art',
      version: opts.appVersion ?? '',
      image: names.sheetPng,
      format: 'RGBA8888',
      size: { w: W, h: H },
      scale: String(s),
      frameTags: [],
      layers: sp.layers.filter((l) => l.visible).map((l) => ({ name: l.name, opacity: l.opacity, blendMode: 'normal' as const })),
    },
  };
  return {
    png: { name: names.sheetPng, data: encodePng(sheet, W, H), mime: 'image/png' },
    json: { name: names.sheetJson, data: new TextEncoder().encode(JSON.stringify(data, null, 2) + '\n'), mime: 'application/json' },
    data,
  };
}

export interface PublishChoice { sheet: boolean; png: boolean; gif: boolean; source: boolean; scale: number; layout: SheetLayout; }

/**
 * The files to publish for a sprite, with paths inside `folder`. Output is
 * deterministic (no dates or app version inside), so an unchanged sprite
 * produces byte-identical files and nothing is re-uploaded.
 */
export function publishFiles(sp: Sprite, folder: string, c: PublishChoice): { path: string; data: Uint8Array }[] {
  const at = (name: string) => (folder ? `${folder}/${name}` : name);
  const out: { path: string; data: Uint8Array }[] = [];
  if (c.sheet) {
    const s = exportSheet(sp, { scale: c.scale, layout: c.layout });
    out.push({ path: at(s.png.name), data: s.png.data }, { path: at(s.json.name), data: s.json.data });
  }
  if (c.png) { const f = exportPng(sp, 0, c.scale); out.push({ path: at(f.name), data: f.data }); }
  if (c.gif) { const f = exportGif(sp, c.scale); out.push({ path: at(f.name), data: f.data }); }
  if (c.source) { const f = exportAseprite(sp); out.push({ path: at(f.name), data: f.data }); }
  return out;
}
