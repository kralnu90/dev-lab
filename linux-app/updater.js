// One-click updates for the Linux app (the lab's Update / Get Latest Version buttons call kdlDesktop.installUpdate).
//   .deb install (the app runs from /opt/Kralnu Dev Lab): download the latest release's .deb, check its size and
//     GitHub's SHA-256 for it, then `pkexec apt-get install -y <file>`: the normal Pop!_OS password box, and apt
//     installs it over the old version as an upgrade (same package name, higher version: nothing to uninstall).
//   AppImage: download the new AppImage next to the running one, check it, swap it in under the same file name.
// Then the app restarts on the new version. Anything else (or any failure) is reported back so the lab can open the
// releases page instead. Only files from this repo's own releases are ever downloaded.
'use strict';
const { app, net, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const REPO = 'kralnu90/dev-lab';
const DEB_DIR = '/opt/Kralnu Dev Lab/';
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;

// Test switches (the Linux smoke test only): KDL_UPDATE_TEST_KIND pretends to be a .deb/AppImage install,
// KDL_UPDATE_TEST_AS_VERSION pretends to be an older version, KDL_UPDATE_TEST_DRY_RUN=1 downloads and checks the
// file but installs nothing.
const TEST = { kind: process.env.KDL_UPDATE_TEST_KIND || '', as: process.env.KDL_UPDATE_TEST_AS_VERSION || '', dry: process.env.KDL_UPDATE_TEST_DRY_RUN === '1',
  // CI only: GitHub often turns shared test machines away (403) unless the request carries the workflow's token.
  token: process.env.KDL_UPDATE_TEST_TOKEN || '' };

/** 'deb', 'appimage' or 'other' (e.g. running from a folder while developing). */
function installKind() {
  if (TEST.kind) return TEST.kind;
  if (process.env.APPIMAGE) return 'appimage';
  if (process.execPath.startsWith(DEB_DIR)) return 'deb';
  return 'other';
}

function isNewer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return true; if ((pa[i] || 0) < (pb[i] || 0)) return false; }
  return false;
}

/** The latest release and the file this install needs from it, or a reason why not. */
async function latestAsset(kind, current) {
  const headers = { Accept: 'application/vnd.github+json' }; if (TEST.token) headers.Authorization = `Bearer ${TEST.token}`;
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers, cache: 'no-store' });
  if (!r.ok) throw new Error(`GitHub said ${r.status} when asked for the latest release`);
  const j = await r.json(), version = String(j.tag_name || '').replace(/^v/, '');
  if (!isNewer(version, current)) return { upToDate: true, version };
  const want = kind === 'deb' ? /-linux-amd64\.deb$/ : /-linux-x86_64\.AppImage$/;
  const a = (j.assets || []).find(x => want.test(x.name || ''));
  if (!a || !String(a.browser_download_url || '').startsWith(DOWNLOAD_PREFIX)) throw new Error(`v${version} has no ${kind === 'deb' ? '.deb' : 'AppImage'} file`);
  const sha = /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '');
  return { version, url: a.browser_download_url, size: a.size, name: a.name, sha256: sha ? sha[1].toLowerCase() : null };
}

/** Download to dest, checking the size and (when GitHub gives one) the SHA-256. */
async function download(asset, dest, progress) {
  const r = await net.fetch(asset.url, { cache: 'no-store' });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status})`);
  const hash = crypto.createHash('sha256'), out = fs.createWriteStream(dest, { mode: 0o644 });
  let got = 0, last = -1;
  const reader = r.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value); got += value.length;
      if (!out.write(Buffer.from(value))) await new Promise(res => out.once('drain', res));
      const pct = asset.size ? Math.floor(got / asset.size * 100) : 0;
      if (pct !== last) { last = pct; progress({ stage: 'download', pct }); }
    }
  } finally { await new Promise(res => out.end(res)); }
  if (asset.size && got !== asset.size) throw new Error('The download was cut short: try again');
  if (asset.sha256 && hash.digest('hex') !== asset.sha256) { await fsp.rm(dest, { force: true }); throw new Error('The downloaded file didn\'t match GitHub\'s fingerprint for it, so it wasn\'t installed'); }
}

const run = (cmd, args) => new Promise(res => {
  let err = '';
  const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  p.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
  p.on('error', e => res({ code: -1, err: e.message }));
  p.on('close', code => res({ code, err }));
});

async function installDeb(file) {
  const aptGet = ['/usr/bin/apt-get', '/bin/apt-get'].find(p => fs.existsSync(p));
  if (!fs.existsSync('/usr/bin/pkexec') || !aptGet) return { ok: false, reason: 'no-pkexec', message: 'This system has no pkexec/apt-get, so the update can\'t be installed from inside the app.' };
  const r = await run('/usr/bin/pkexec', [aptGet, 'install', '-y', file]);
  if (r.code === 0) return { ok: true };
  if (r.code === 126 || r.code === 127) return { ok: false, reason: 'cancelled', message: 'The update needs your password to install. Nothing was changed.' };
  return { ok: false, reason: 'apt', message: `apt couldn't install it (code ${r.code}): ${r.err.trim().split('\n').slice(-2).join(' ') || 'no details'}` };
}

async function installAppImage(asset, progress) {
  const cur = process.env.APPIMAGE, tmp = cur + '.new';
  try { await fsp.access(path.dirname(cur), fs.constants.W_OK); } catch { return { ok: false, reason: 'readonly', message: `The AppImage's folder (${path.dirname(cur)}) can't be written to, so it can't replace itself.` }; }
  await download(asset, tmp, progress);
  await fsp.chmod(tmp, 0o755);
  await fsp.rename(tmp, cur); // replacing a running AppImage is fine on Linux: the old one stays open until it quits
  return { ok: true };
}

let busy = false;
function register(ipcMain, current) {
  if (TEST.as) current = TEST.as;
  ipcMain.handle('kdl:install-update', async e => {
    if (busy) return { ok: false, reason: 'busy', message: 'Already updating.' };
    busy = true;
    const progress = p => { try { e.sender.send('kdl:update-progress', p); } catch { /* window gone */ } };
    try {
      const kind = installKind();
      if (kind === 'other') return { ok: false, reason: 'other', message: 'This copy wasn\'t installed from the .deb or an AppImage, so it can\'t update itself.' };
      progress({ stage: 'check', pct: 0 });
      const a = await latestAsset(kind, current);
      if (a.upToDate) return { ok: false, reason: 'up-to-date', message: `You already have the latest version (v${current}).` };
      let res;
      if (TEST.dry) {
        const file = path.join(require('node:os').tmpdir(), `kdl-dry-run-${a.name}`);
        await download(a, file, progress);
        const size = (await fsp.stat(file)).size; await fsp.rm(file, { force: true });
        return { ok: false, reason: 'dry-run', version: a.version, size, checked: !!a.sha256, message: `Dry run: downloaded ${a.name} (${size} bytes)${a.sha256 ? ', fingerprint matched' : ''}; nothing installed.` };
      }
      if (kind === 'deb') {
        const file = path.join(require('node:os').tmpdir(), `kralnu-dev-lab-update-v${a.version}.deb`);
        await download(a, file, progress);
        progress({ stage: 'install', pct: 100 });
        res = await installDeb(file);
        fsp.rm(file, { force: true }).catch(() => {});
      } else res = await installAppImage(a, progress);
      if (!res.ok) return res;
      progress({ stage: 'restart', pct: 100 });
      // Restart through the same launcher a menu click uses (it sorts out the sandbox), on the new version.
      setTimeout(() => {
        if (kind === 'deb') app.relaunch({ execPath: '/usr/bin/kralnu-dev-lab', args: [] });
        else app.relaunch({ execPath: process.env.APPIMAGE, args: [] });
        BrowserWindow.getAllWindows().forEach(w => w.destroy());
        app.exit(0);
      }, 1200);
      return { ok: true, version: a.version };
    } catch (err) {
      return { ok: false, reason: 'error', message: err && err.message ? err.message : String(err) };
    } finally { busy = false; }
  });
}

module.exports = { register, installKind, isNewer, latestAsset };
