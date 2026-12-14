// Tells the lab it is running as the Linux app (shared/lab.js reads window.kdlDesktop): no service worker,
// updates from GitHub Releases. Nothing else is exposed to the pages.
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
}));
