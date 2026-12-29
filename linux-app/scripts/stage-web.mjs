// Copy the Dev Lab web app (the repo root) into linux-app/www for Electron.
// Run from linux-app:  npm run stage   (the build scripts run it for you)
// The same file list as the Android app (android-app/scripts/stage-web.mjs): only what the lab needs at runtime.
import { cpSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(fileURLToPath(new URL('..', import.meta.url)));
const root = resolve(app, '..');
const www = join(app, 'www');

const INCLUDE = ['index.html', 'manifest.json', 'version.json', 'icons', 'shared',
  'pixel-art', 'studio-art', 'tileset-creator', 'sound-lab', 'audio-lab', 'storyboard', 'voice-lab'];
// sw.js is left out on purpose: the files are already inside the app, and shared/lab.js skips the
// service worker when it runs as the Linux app.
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
// The app's own version follows version.json, so the AppImage/.deb and the lab inside always agree.
const pkgPath = join(app, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
if (pkg.version !== v) { pkg.version = v; writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n'); }
writeFileSync(join(www, 'desktop.json'), JSON.stringify({ version: v, built: new Date().toISOString() }) + '\n');
console.log(`staged Dev Lab v${v} into linux-app/www`);
