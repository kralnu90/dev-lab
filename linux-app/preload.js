// Tells the lab it is running as the Linux app (shared/lab.js reads window.kdlDesktop): no service worker,
// updates from GitHub Releases, and its real save files (files.js). Nothing else is exposed to the pages.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const arg = process.argv.find(a => a.startsWith('--kdl-version='));
contextBridge.exposeInMainWorld('kdlDesktop', Object.freeze({
  platform: process.platform,
  version: arg ? arg.slice('--kdl-version='.length) : '',
  // One-click update (updater.js): downloads the latest release's .deb or AppImage, checks it, installs it over this
  // one and restarts. Resolves to { ok, reason, message }. onUpdateProgress(fn) gets { stage, pct }.
  installUpdate: () => ipcRenderer.invoke('kdl:install-update'),
  onUpdateProgress: fn => { const h = (e, p) => fn(p); ipcRenderer.on('kdl:update-progress', h); return () => ipcRenderer.removeListener('kdl:update-progress', h); },
  // Real save files (files.js): ~/Kralnu Dev Lab ('lab', read/write) and ~/KralnuDrive ('drive', read-only).
  // Each call resolves to its value or rejects with the reason. shared/labfiles.js is the only user.
  files: Object.freeze({
    info: () => call('kdl:files:info'),
    list: (root, rel) => call('kdl:files:list', root, rel),
    read: (root, rel) => call('kdl:files:read', root, rel),
    write: (root, rel, bytes) => call('kdl:files:write', root, rel, bytes),
    trash: (root, rel) => call('kdl:files:trash', root, rel),
    move: (root, from, to) => call('kdl:files:move', root, from, to),
    openFolder: rel => call('kdl:files:open', rel),
  }),
}));

async function call(ch, ...args) {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r || !r.ok) throw new Error(r && r.error || 'file error');
  return r.value;
}
