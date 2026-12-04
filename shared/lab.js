/* Kralnu Dev Lab - shared helpers for the launcher and every tool.
   Load with: <script src="../shared/lab.js"></script> (or "shared/lab.js" from the root). */
(function () {
  const VERSION = '0.19.1';

  // The list of tools. The launcher builds its grid from this, so adding a tool = one line here + a folder.
  const TOOLS = [
    { id: 'pixel-art',       icon: '🎨', name: 'Pixel Art',       sub: 'Sprites & animation',    ready: true  },
    { id: 'studio-art',      icon: '🖌️', name: 'Studio Art',      sub: 'Painting & concept art', ready: true  },
    { id: 'tileset-creator', icon: '🧱', name: 'Tileset Creator', sub: 'Tiles & tilemaps',       ready: true  },
    { id: 'sound-lab',       icon: '🔊', name: 'Sound Lab',       sub: 'SFX & simple loops',     ready: true  },
    { id: 'audio-lab',       icon: '🎚️', name: 'Audio Lab',       sub: 'Music & mixing',         ready: true  },
    { id: 'storyboard',      icon: '🎬', name: 'Storyboard',      sub: 'Scenes & cutscenes',     ready: true  },
  ];

  /* ---------- Storage: every tool gets its own key prefix so they never overwrite each other ---------- */
  function store(toolId) {
    const prefix = 'kdl:' + toolId + ':';
    return {
      get(key, fallback) {
        try { const v = localStorage.getItem(prefix + key); return v === null ? fallback : JSON.parse(v); }
        catch (e) { return fallback; }
      },
      set(key, value) {
        try { localStorage.setItem(prefix + key, JSON.stringify(value)); return true; }
        catch (e) { console.warn('Save failed', e); return false; }
      },
      remove(key) { try { localStorage.removeItem(prefix + key); } catch (e) {} },
      clearAll() {
        try {
          Object.keys(localStorage).filter(k => k.startsWith(prefix)).forEach(k => localStorage.removeItem(k));
        } catch (e) {}
      },
    };
  }

  // Lab-wide settings (shared by all tools)
  const settings = store('lab');
  function getSettings() {
    return Object.assign({ uiVolume: 0.6, previewVolume: 0.8 }, settings.get('settings', {}));
  }
  function saveSettings(s) { settings.set('settings', s); }

  // Wipes data for every tool (used by Settings > Reset)
  // IndexedDB databases owned by tools (Pixel Art's sprites, Tileset Creator's maps).
  const TOOL_DBS = ['kralnu-pixel-labs', 'kralnu-tileset-creator', 'kralnu-sound-lab', 'kralnu-storyboard', 'kralnu-studio-art'];
  function resetAllData() {
    try { Object.keys(localStorage).filter(k => k.startsWith('kdl:')).forEach(k => localStorage.removeItem(k)); }
    catch (e) {}
    try { TOOL_DBS.forEach(n => indexedDB.deleteDatabase(n)); } catch (e) {}
  }

  /* ---------- Shared asset format (see shared/ASSET-FORMAT.md) ---------- */
  function makeAsset(type, name, data, extra) {
    return Object.assign({
      kdl: 1, type, name,
      id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)),
      created: new Date().toISOString(),
      tool: type, data,
    }, extra || {});
  }
  function downloadJSON(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- Service worker + update check ---------- */
  function registerSW(rootPath) {
    if (!('serviceWorker' in navigator)) return;
    const hadController = !!navigator.serviceWorker.controller;
    // updateViaCache 'none': always ask the server for a new sw.js (and the files it imports), never the browser cache
    navigator.serviceWorker.register(rootPath + 'sw.js', { updateViaCache: 'none' })
      .then(reg => reg.update && reg.update().catch(() => {}))
      .catch(e => console.warn('SW failed', e));
    // A new version has taken over while this page was open: the page is still running the old code, so say so.
    if (hadController) navigator.serviceWorker.addEventListener('controllerchange', updatedBanner, { once: true });
  }
  const beforeReload = []; // pages add a function here to save their work before an update reloads them
  function updatedBanner() {
    if (document.querySelector('.banner')) return; // the page's own "new version" banner is already showing
    const b = document.createElement('div');
    b.className = 'banner'; b.setAttribute('role', 'status');
    b.innerHTML = '<span>The Dev Lab has been updated. Reload to use the new version.</span><button class="btn small" type="button">Reload</button><button class="icon-btn" type="button" aria-label="Dismiss">✕</button>';
    const [reload, close] = b.querySelectorAll('button');
    reload.onclick = async () => { reload.disabled = true; for (const fn of beforeReload) { try { await fn(); } catch (e) { /* keep going */ } } location.reload(); };
    close.onclick = () => b.remove();
    document.body.append(b);
  }

  async function checkForUpdate(rootPath, onNewer) {
    if (!navigator.onLine) return;
    try {
      const r = await fetch(rootPath + 'version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (isNewer(j.version, VERSION)) onNewer(j.version);
    } catch (e) { /* offline or blocked - ignore */ }
  }
  function isNewer(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return true; if ((pa[i] || 0) < (pb[i] || 0)) return false; }
    return false;
  }

  // "Get Latest Version": clear caches, unregister SW, reload
  async function forceUpdate() {
    try {
      if ('caches' in window) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); }
      if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); }
    } catch (e) {}
    location.reload();
  }

  /* ---------- Install as an app (PWA) ----------
     Any page can call KDL.onInstallChange(fn) to show/hide its own Install button,
     and KDL.promptInstall() from a tap. iOS has no prompt: show KDL.installHelp() text instead. */
  let deferredInstall = null;
  const installListeners = new Set();
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canInstall = () => !isStandalone() && (!!deferredInstall || isIOS());
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; installListeners.forEach(f => f(canInstall())); });
  window.addEventListener('appinstalled', () => { deferredInstall = null; installListeners.forEach(f => f(false)); });
  function onInstallChange(fn) { installListeners.add(fn); fn(canInstall()); return () => installListeners.delete(fn); }
  async function promptInstall() {
    if (!deferredInstall) return 'unavailable';
    deferredInstall.prompt();
    const r = await deferredInstall.userChoice.catch(() => ({ outcome: 'dismissed' }));
    deferredInstall = null; installListeners.forEach(f => f(canInstall()));
    return r.outcome;
  }
  function installHelp() {
    if (isStandalone()) return 'It is already installed: you are using the app.';
    if (isIOS()) return 'On iPhone/iPad: open this page in Safari, tap the Share button, then "Add to Home Screen".';
    return 'On Android: open this page in Chrome, tap the ⋮ menu, then "Install app" (or "Add to Home screen"). On a computer: click the install icon at the right of Chrome\'s address bar.';
  }

  window.KDL = { VERSION, TOOLS, beforeReload, store, getSettings, saveSettings, resetAllData, makeAsset, downloadJSON, registerSW, checkForUpdate, forceUpdate,
    isStandalone, canInstall, onInstallChange, promptInstall, installHelp };
})();
