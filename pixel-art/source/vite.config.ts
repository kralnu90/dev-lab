import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Pixel Art shares the Dev Lab's version number (dev-lab/version.json).
const LAB_VERSION = JSON.parse(readFileSync(new URL('../../version.json', import.meta.url), 'utf8')).version;

// Built into the parent folder (dev-lab/pixel-art/) so GitHub Pages serves it at
// /dev-lab/pixel-art/ with no build step. scripts/build-lab.mjs cleans old
// assets first and writes the offline file list used by the lab's sw.js.
export default defineConfig({
  base: './',
  // KDL_LAB=1 (set by scripts/build-lab.mjs) marks the copy that lives inside Kralnu Dev Lab.
  define: { __DEV_LAB__: JSON.stringify(process.env.KDL_LAB === '1'), __LAB_VERSION__: JSON.stringify(LAB_VERSION) },
  build: { outDir: '..', emptyOutDir: false, assetsDir: 'assets', target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
