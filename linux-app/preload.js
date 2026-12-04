// Tells the lab it is running as the Linux app (shared/lab.js reads window.kdlDesktop): no service worker,
// updates from GitHub Releases. Nothing else is exposed to the pages.
'use strict';
const { contextBridge } = require('electron');

const arg = process.argv.find(a => a.startsWith('--kdl-version='));
contextBridge.exposeInMainWorld('kdlDesktop', Object.freeze({
  platform: process.platform,
  version: arg ? arg.slice('--kdl-version='.length) : '',
}));
