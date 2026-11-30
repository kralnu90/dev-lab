import data from './mark.json';

export interface MarkPixel { x: number; y: number; c: string; }

/** Pixels of the mark, with the drop shadow worked out from the K shape. */
export function markPixels(): MarkPixel[] {
  const rows = data.rows;
  const at = (x: number, y: number) => rows[y]?.[x] ?? '.';
  const out: MarkPixel[] = [];
  const col = data.colors as Record<string, string>;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const ch = at(x, y);
    if (ch !== '.') out.push({ x, y, c: col[ch] });
    else if (at(x - 1, y - 1) === 'K') out.push({ x, y, c: col.S });
  }
  return out;
}

export function markSvg(size = 64, withBg = false): string {
  const px = markPixels().map((p) => `<rect x="${p.x}" y="${p.y}" width="1" height="1" fill="${p.c}"/>`).join('');
  const bg = withBg ? `<rect width="16" height="16" rx="2" fill="${data.colors.bg}"/>` : '';
  return `<svg class="mark" width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-label="Kralnu Pixel Labs">${bg}${px}</svg>`;
}
