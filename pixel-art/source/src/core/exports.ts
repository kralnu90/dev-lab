import { Sprite, Tag, compositeFrame, tagRange, playOrder } from './sprite';
import { encodePng, scalePixels } from './png';
import { encodeGif } from './gif';
import { writeAseprite } from './aseprite';

// Game-ready exports with consistent file names:
//   <name>.aseprite          source (layers, frames, durations, palette)
//   <name>.png               frame 1 as a still image
//   <name>.gif               animated preview
//   <name>-sheet.png         all frames in one image
//   <name>-sheet.json        frame rectangles + durations + tags for the sheet (Aseprite's JSON shape)
//   <name>.tres              Godot 4 SpriteFrames: one animation per tag, using <name>-sheet.png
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
    godot: `${base}${sfx}.tres`,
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
    frameTags: { name: string; from: number; to: number; direction: 'forward' | 'reverse' | 'pingpong' | 'pingpong_reverse'; color: string; repeat?: string }[];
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
      frameTags: sheetTags(sp),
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

/** Tags in the shape Aseprite writes them in its sheet JSON (frame indexes, direction words, "#rrggbbff"). */
function sheetTags(sp: Sprite): SheetJson['meta']['frameTags'] {
  const out: SheetJson['meta']['frameTags'] = [];
  for (const t of sp.tags ?? []) {
    const r = tagRange(sp, t);
    if (!r) continue;
    const direction = t.play === 'pingpong' ? (t.reverse ? 'pingpong_reverse' : 'pingpong') : t.reverse ? 'reverse' : 'forward';
    out.push({ name: t.name, from: r[0], to: r[1], direction, color: `${t.color}ff`, ...(t.play === 'once' ? { repeat: '1' } : {}) });
  }
  return out;
}

const gdStr = (v: string) => '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const gdNum = (n: number) => { const s = String(Math.round(n * 1000) / 1000); return /[.e]/.test(s) ? s : s + '.0'; };

/** Unique, Godot-friendly animation names ("walk", "walk_2"…). */
function animNames(tags: Tag[]): string[] {
  const used = new Set<string>(['default']);
  return tags.map((t) => {
    let base = t.name.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'anim';
    if (/^[0-9]/.test(base)) base = `anim_${base}`;
    let n = base, k = 2;
    while (used.has(n)) n = `${base}_${k++}`;
    used.add(n);
    return n;
  });
}

/**
 * Godot 4 SpriteFrames resource (.tres) over the sprite sheet: a "default"
 * animation with every frame, plus one animation per tag. Each frame is an
 * AtlasTexture region of the sheet; frame durations become Godot's per-frame
 * duration at 10 frames per second (100 ms = 1.0). Ping-pong is written out as
 * frames (Godot has no ping-pong), reverse as frames in reverse, Once as
 * loop = false. The sheet path is relative ("hero-sheet.png"), so keep both
 * files in the same folder of the Godot project.
 */
export function exportGodot(sp: Sprite, opts: { scale?: number; layout?: SheetLayout } = {}): { sheet: ExportFile; tres: ExportFile; text: string } {
  const s = opts.scale ?? 1;
  const sheet = exportSheet(sp, { scale: s, layout: opts.layout });
  const regions = sheet.data.frames.map((f) => f.frame);
  const tags = sp.tags ?? [];
  const names = animNames(tags);
  const anims: { name: string; order: number[]; loop: boolean }[] = [
    { name: 'default', order: sp.frames.map((_, i) => i), loop: true },
    ...tags.map((t, k) => ({ name: names[k], order: playOrder(sp, t), loop: t.play !== 'once' })).filter((a) => a.order.length),
  ];
  const lines: string[] = [];
  lines.push(`[gd_resource type="SpriteFrames" load_steps=${regions.length + 2} format=3]`, '');
  lines.push(`[ext_resource type="Texture2D" path=${gdStr(sheet.png.name)} id="1_sheet"]`, '');
  regions.forEach((r, i) => {
    lines.push(`[sub_resource type="AtlasTexture" id="AtlasTexture_${i}"]`, 'atlas = ExtResource("1_sheet")', `region = Rect2(${r.x}, ${r.y}, ${r.w}, ${r.h})`, '');
  });
  const anim = (a: (typeof anims)[number]) => [
    '{',
    '"frames": [' + a.order.map((i) => `{\n"duration": ${gdNum(sp.frames[i].duration / 100)},\n"texture": SubResource("AtlasTexture_${i}")\n}`).join(', ') + '],',
    `"loop": ${a.loop},`,
    `"name": &${gdStr(a.name)},`,
    '"speed": 10.0',
    '}',
  ].join('\n');
  lines.push('[resource]', `animations = [${anims.map(anim).join(', ')}]`, '');
  const text = lines.join('\n');
  return { sheet: sheet.png, tres: { name: fileNames(sp.name, s).godot, data: new TextEncoder().encode(text), mime: 'text/plain' }, text };
}
