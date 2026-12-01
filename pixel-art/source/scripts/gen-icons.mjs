// Generates the launcher icons, splash screens and web icons from
// src/brand/mark.json, using a tiny built-in PNG encoder (no dependencies).
import { readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

const mark = JSON.parse(readFileSync('src/brand/mark.json', 'utf8'));
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const C = Object.fromEntries(Object.entries(mark.colors).map(([k, v]) => [k, hex(v)]));

// Mark pixels with auto shadow.
const at = (x, y) => mark.rows[y]?.[x] ?? '.';
const pix = [];
for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
  const ch = at(x, y);
  if (ch !== '.') pix.push([x, y, C[ch]]);
  else if (at(x - 1, y - 1) === 'K') pix.push([x, y, C.S]);
}

const crcTable = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (buf) => { let c = -1; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Draw an image: background mode, then the mark scaled to `markPx` and centred. */
function render(w, h, { bg = null, round = false, rounded = false, markPx }) {
  const img = Buffer.alloc(w * h * 4);
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= w || y >= h) return; img.set(c, (y * w + x) * 4); };
  if (bg) {
    const r = Math.min(w, h) / 2, rad = Math.min(w, h) * 0.18;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let inside = true;
      if (round) inside = (x + 0.5 - w / 2) ** 2 + (y + 0.5 - h / 2) ** 2 <= r * r;
      else if (rounded) {
        const dx = Math.max(rad - x - 0.5, 0, x + 0.5 - (w - rad)), dy = Math.max(rad - y - 0.5, 0, y + 0.5 - (h - rad));
        inside = dx * dx + dy * dy <= rad * rad;
      }
      if (inside) set(x, y, bg);
    }
  }
  const s = Math.max(1, Math.floor(markPx / 16));
  const ox = Math.floor((w - 16 * s) / 2), oy = Math.floor((h - 16 * s) / 2);
  for (const [px, py, c] of pix) for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) set(ox + px * s + xx, oy + py * s + yy, c);
  return png(w, h, img);
}

const res = 'android/app/src/main/res';
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(dens)) {
  const legacy = Math.round(48 * k), fg = Math.round(108 * k);
  writeFileSync(join(res, `mipmap-${d}/ic_launcher.png`), render(legacy, legacy, { bg: C.bg, rounded: true, markPx: legacy * 0.8 }));
  writeFileSync(join(res, `mipmap-${d}/ic_launcher_round.png`), render(legacy, legacy, { bg: C.bg, round: true, markPx: legacy * 0.7 }));
  // Adaptive foreground: keep the mark inside the 66dp safe zone.
  writeFileSync(join(res, `mipmap-${d}/ic_launcher_foreground.png`), render(fg, fg, { markPx: fg * 0.6 }));
}
// Splash screens: same sizes as the template ones.
for (const dir of readdirSync(res).filter((n) => n.startsWith('drawable'))) {
  const f = join(res, dir, 'splash.png');
  if (!existsSync(f)) continue;
  const b = readFileSync(f);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  writeFileSync(f, render(w, h, { bg: C.bg, markPx: Math.min(w, h) * 0.3 }));
}
// Remove the template's vector launcher art (replaced by the PNGs above).
for (const f of ['drawable-v24/ic_launcher_foreground.xml', 'drawable/ic_launcher_background.xml']) rmSync(join(res, f), { force: true });
writeFileSync(join(res, 'values/ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${mark.colors.bg}</color>\n</resources>\n`);

writeFileSync('public/icon-192.png', render(192, 192, { bg: C.bg, rounded: true, markPx: 160 }));
writeFileSync('public/icon-512.png', render(512, 512, { bg: C.bg, rounded: true, markPx: 416 }));
console.log('Icons and splash screens generated.');
