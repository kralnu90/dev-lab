// Copy the Dev Lab web app (the repo root) into android-app/www for Capacitor.
// Run from android-app:  npm run stage   (npm run sync also copies it into the Android project)
// Only files the app needs at runtime go in: no sources, tests, notes or node_modules.
import { cpSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(fileURLToPath(new URL('..', import.meta.url)));
const root = resolve(app, '..');
const www = join(app, 'www');

const INCLUDE = ['index.html', 'manifest.json', 'version.json', 'icons', 'shared',
  'pixel-art', 'studio-art', 'tileset-creator', 'sound-lab', 'audio-lab', 'storyboard', 'voice-lab'];
// sw.js is left out on purpose: inside the APK the files are already on the device,
// and the shared lab.js skips service workers when it runs as the Android app.
const SKIP_DIRS = new Set(['node_modules', 'source', 'tests', 'test-output', '.git', '.github']);
const SKIP_FILES = /\.(md|map|psd|aseprite)$/i;

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const item of INCLUDE) {
  const from = join(root, item);
  if (!existsSync(from)) throw new Error(`missing ${item}`);
  cpSync(from, join(www, item), {
    recursive: true,
    filter: (src) => {
      const rel = relative(root, src).split(sep).join('/');
      if (rel.split('/').some((p) => SKIP_DIRS.has(p))) return false;
      return !SKIP_FILES.test(rel);
    },
  });
}
const lab = readFileSync(join(root, 'shared/lab.js'), 'utf8');
const v = JSON.parse(readFileSync(join(root, 'version.json'), 'utf8')).version;
if (!lab.includes(`VERSION = '${v}'`)) throw new Error(`shared/lab.js VERSION does not match version.json (${v})`);
writeFileSync(join(www, 'apk.json'), JSON.stringify({ version: v, built: new Date().toISOString() }) + '\n');
console.log(`staged Dev Lab v${v} into android-app/www`);
