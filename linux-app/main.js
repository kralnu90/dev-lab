// Kralnu Dev Lab for Linux (Electron). The whole web lab is copied into www/ (npm run stage) and served from a
// private app://lab/ address, so ES modules, IndexedDB and fetch() work as they do on the website, offline.
// Saving: Electron turns the lab's <a download> links into the system Save dialog. Links to other sites open in
// your normal browser. Microphone access (Sound Lab, Audio Lab, Voice Lab) is allowed; nothing else is asked for.
'use strict';
const { app, BrowserWindow, protocol, shell, session, Menu, nativeImage, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const updater = require('./updater');
const files = require('./files');

const WWW = path.join(__dirname, 'www');
const START = 'app://lab/index.html';
const VERSION = app.getVersion();
// Tests set this to a folder: downloads are saved there without a dialog.
const TEST_DOWNLOADS = process.env.KDL_TEST_DOWNLOADS || '';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

// app:// must be registered before the app is ready: "standard" (normal URLs, relative paths, its own origin),
// "secure" (like https: storage, crypto, microphone), fetch-able.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);
app.setName('Kralnu Dev Lab');

/** Serve a file from www/ for an app://lab/... request (never anything outside www/). */
async function serve(request) {
  const url = new URL(request.url);
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(WWW, rel));
  if (file !== WWW && !file.startsWith(WWW + path.sep)) return new Response('Forbidden', { status: 403 });
  try {
    let target = file;
    if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
    const body = await fs.readFile(target);
    return new Response(body, { headers: { 'content-type': TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' } });
  } catch {
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  }
}

const isLab = url => url.startsWith('app://lab/');
const openOutside = url => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(() => {}); };

function createWindow() {
  const icon = nativeImage.createFromPath(path.join(WWW, 'icons', 'icon-512.png'));
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 360, minHeight: 520,
    title: 'Kralnu Dev Lab', backgroundColor: '#12131a', icon, autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false,
      additionalArguments: [`--kdl-version=${VERSION}`],
    },
  });
  win.once('ready-to-show', () => win.show());
  // Links: lab pages stay in the app (a new window for target=_blank), everything else goes to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isLab(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#12131a', icon } };
    openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!isLab(url)) { e.preventDefault(); openOutside(url); } });
  // F11 full screen; Ctrl+Shift+I developer tools (handy when reporting a bug); Ctrl+R reload.
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.control && input.shift && input.key.toLowerCase() === 'i') { win.webContents.toggleDevTools(); e.preventDefault(); }
    else if (input.control && !input.shift && input.key.toLowerCase() === 'r') { win.webContents.reload(); e.preventDefault(); }
  });
  win.loadURL(START);
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit(); // already open: the first copy comes to the front instead
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); // the lab has its own menus
    protocol.handle('app', serve);
    const ses = session.defaultSession;
    const ALLOWED = new Set(['media', 'clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'pointerLock']);
    ses.setPermissionRequestHandler((wc, permission, callback) => callback(ALLOWED.has(permission)));
    ses.setPermissionCheckHandler((wc, permission) => ALLOWED.has(permission));
    // Saving a file: the normal Linux Save dialog, starting in Downloads with the lab's file name.
    ses.on('will-download', (e, item) => {
      const name = item.getFilename();
      if (TEST_DOWNLOADS) { item.setSavePath(path.join(TEST_DOWNLOADS, name)); return; }
      item.setSaveDialogOptions({ title: `Save ${name}`, defaultPath: path.join(app.getPath('downloads'), name), buttonLabel: 'Save' });
    });
    updater.register(ipcMain, VERSION);
    files.register(ipcMain, shell);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
