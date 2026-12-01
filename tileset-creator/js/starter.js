// Starter tiles: a small original set drawn by code at any tile size, so a new map has something
// to paint with straight away. Seeded, so the same size always gives the same tiles.
import { newTile } from './model.js';
import { STARTER_TERRAINS, starterTerrainTiles, newTerrain } from './terrain.js';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

function tile(tw, th, fn, seed) {
  const px = new Uint8ClampedArray(tw * th * 4), r = rng(seed);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const c = fn(x / tw, y / th, r, x, y);
    if (!c) continue;
    const [R, G, B] = hex(c[0]), o = (y * tw + x) * 4;
    px[o] = R; px[o + 1] = G; px[o + 2] = B; px[o + 3] = c[1] ?? 255;
  }
  return px;
}
const pick = (r, ...cs) => [cs[Math.floor(r() * cs.length)]];

/** [{ name, px, collision }] */
export function starterTiles(tw, th) {
  const edge = (x, y) => Math.min(x, y, 1 - x - 1 / tw, 1 - y - 1 / th);
  const defs = [
    ['Grass', 'none', (x, y, r) => r() < 0.12 ? ['#6fcf4f'] : pick(r, '#3f9a3a', '#47a83f', '#3a8f36')],
    ['Grass top', 'solid', (x, y, r) => y < 0.25 ? (r() < 0.2 ? ['#6fcf4f'] : ['#47a83f']) : (r() < 0.15 ? ['#5a3b22'] : pick(r, '#7a5232', '#6e4a2c'))],
    ['Dirt', 'solid', (x, y, r) => r() < 0.1 ? ['#a87a4e'] : pick(r, '#7a5232', '#6e4a2c', '#83593a')],
    ['Stone', 'solid', (x, y, r) => (edge(x, y) < 0.07 ? ['#4b5163'] : r() < 0.1 ? ['#9aa3b8'] : pick(r, '#7a8296', '#717a8e'))],
    ['Brick', 'solid', (x, y, r, px, py) => {
      const rowH = Math.max(2, Math.round(th / 4)), row = Math.floor(py / rowH);
      const bw = Math.max(4, Math.round(tw / 2)), off = row % 2 ? Math.round(bw / 2) : 0;
      if (py % rowH === rowH - 1 || (px + off) % bw === bw - 1) return ['#5b2a26'];
      return r() < 0.15 ? ['#c4574b'] : pick(r, '#a8443b', '#9c3d35');
    }],
    ['Wood', 'platform', (x, y, r, px, py) => y < 0.4 ? ((py === 0 || Math.round(y * th) === Math.round(0.4 * th) - 1) ? ['#5a3b22'] : r() < 0.1 ? ['#c99561'] : pick(r, '#a8743f', '#9c6a38')) : null],
    ['Water', 'none', (x, y, r) => Math.sin((x * 2 + y * 0.6) * Math.PI * 2) > 0.75 ? ['#8fd3ff'] : pick(r, '#2f7fd1', '#2a74c2')],
    ['Sand', 'none', (x, y, r) => r() < 0.12 ? ['#fff0b3'] : pick(r, '#e8cf86', '#e0c57a')],
    ['Bush', 'none', (x, y, r) => { const d = Math.hypot(x - 0.5, (y - 0.55) * 1.2); return d < 0.42 ? (d < 0.2 && r() < 0.3 ? ['#6fcf4f'] : pick(r, '#2f7a33', '#367f38')) : null; }],
    ['Flower', 'none', (x, y) => { const d = Math.hypot(x - 0.5, y - 0.4); if (d < 0.1) return ['#ffd23f']; if (d < 0.22) return ['#ff6fa8']; if (Math.abs(x - 0.5) < 0.05 && y > 0.5) return ['#3f9a3a']; return null; }],
    // A gem pickup (not money: Kralnu games use K-Buks with their own coin sprite).
    ['Gem', 'none', (x, y) => { const d = Math.abs(x - 0.5) + Math.abs(y - 0.5) * 0.8; if (d > 0.36) return null; if (d > 0.29) return ['#1f7a6b']; return y < 0.5 ? (x < 0.5 ? ['#b8fff0'] : ['#5fe3c8']) : (x < 0.5 ? ['#3fc2a8'] : ['#2a9c87']); }],
    ['Spikes', 'solid', (x, y) => {
      // three spikes per tile: each a triangle, lit on the left, shaded on the right
      const k = (x * 3) % 1, peak = 1 - Math.abs(k - 0.5) * 2;      // 0 at the edges, 1 in the middle
      if (y > 0.88) return ['#4b5163'];                               // base strip
      return y > 1 - peak * 0.85 ? (k < 0.5 ? ['#e3e7ef'] : ['#8d96ab']) : null;
    }],
  ];
  return defs.map(([name, collision, fn], i) => ({ name, collision, px: tile(tw, th, fn, 1234 + i * 977 + tw * 31 + th) }));
}

/**
 * Add starter content to a project (mutates it). Each group starts on a fresh tileset row.
 * Returns { firstTile, terrains: [terrain] } so the editor can select what was added.
 */
export function addStarterContent(p, { tiles = true, terrains = true } = {}) {
  const cols = Math.max(1, p.tileCols || 8);
  const padRow = () => { while (p.tiles.length % cols !== 0) p.tiles.push(newTile(p.tileW, p.tileH)); };
  let firstTile = -1;
  const added = [];
  if (tiles) {
    padRow();
    firstTile = p.tiles.length;
    for (const t of starterTiles(p.tileW, p.tileH)) { const nt = newTile(p.tileW, p.tileH, t.px); nt.collision = t.collision; p.tiles.push(nt); }
  }
  if (terrains) {
    for (const def of STARTER_TERRAINS) {
      padRow();
      const base = def.base ? p.terrains.find(t => t.name === def.base) : null;
      const tr = newTerrain(def.name, def.kind, base ? base.id : null);
      for (const { mask, px } of starterTerrainTiles(def, p.tileW, p.tileH)) {
        const nt = newTile(p.tileW, p.tileH, px);
        nt.collision = def.name === 'Water' ? 'none' : 'solid';
        tr.masks[mask] = [p.tiles.length];
        p.tiles.push(nt);
      }
      p.terrains.push(tr);
      added.push(tr);
      if (firstTile < 0) firstTile = tr.masks[255] ? tr.masks[255][0] : p.tiles.length - 1;
    }
  }
  return { firstTile, terrains: added };
}
