// Checks the built app in dev-lab/pixel-art/ matches the offline list the lab's sw.js imports.
// If this fails, run `npm run build` and commit the result.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const out = fileURLToPath(new URL('../../', import.meta.url)); // dev-lab/pixel-art/
const lab = join(out, '..');

describe('Dev Lab build', () => {
  const swFiles = readFileSync(join(out, 'sw-files.js'), 'utf8');
  const list: string[] = JSON.parse(swFiles.slice(swFiles.indexOf('['), swFiles.lastIndexOf(']') + 1));

  it('every listed file exists', () => {
    expect(list.filter((f) => !existsSync(join(lab, f)))).toEqual([]);
  });

  it('index.html only references listed assets', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map((m) => './pixel-art/' + m[1]);
    expect(refs.length).toBeGreaterThan(2);
    expect(refs.filter((r) => !list.includes(r))).toEqual([]);
  });

  it('sw.js imports the list and keeps the lab prefix for saves', () => {
    expect(readFileSync(join(lab, 'sw.js'), 'utf8')).toContain("importScripts('./pixel-art/sw-files.js')");
    expect(readFileSync(new URL('../src/app/settings.ts', import.meta.url), 'utf8')).toContain("'kdl:pixel-art:'");
  });
});
