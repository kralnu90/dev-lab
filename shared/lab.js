/* Kralnu Dev Lab - shared helpers for the launcher and every tool.
   Load with: <script src="../shared/lab.js"></script> (or "shared/lab.js" from the root). */
(function () {
  const VERSION = '0.38.0';

  // The list of tools. The launcher builds its grid from this, so adding a tool = one line here + a folder.
  const TOOLS = [
    { id: 'pixel-art',       icon: '🎨', name: 'Pixel Art',       sub: 'Sprites & animation',    ready: true  },
    { id: 'studio-art',      icon: '🖌️', name: 'Studio Art',      sub: 'Painting & concept art', ready: true  },
    { id: 'tileset-creator', icon: '🧱', name: 'Tileset Creator', sub: 'Tiles & tilemaps',       ready: true  },
    { id: 'sound-lab',       icon: '🔊', name: 'Sound Lab',       sub: 'SFX & simple loops',     ready: true  },
    { id: 'audio-lab',       icon: '🎚️', name: 'Audio Lab',       sub: 'Music & mixing',         ready: true  },
    { id: 'storyboard',      icon: '🎬', name: 'Storyboard',      sub: 'Scenes & cutscenes',     ready: true  },
    { id: 'voice-lab',       icon: '🎙️', name: 'Voice Lab',       sub: 'Character voices', ready: true },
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
  const TOOL_DBS = ['kralnu-pixel-labs', 'kralnu-tileset-creator', 'kralnu-sound-lab', 'kralnu-storyboard', 'kralnu-studio-art', 'kralnu-voice-lab'];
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

  /* ---------- Android app (Capacitor) ----------
     The APK bundles every file, so there is no service worker there; updates come
     from GitHub Releases instead of version.json, and downloads go to the share sheet. */
  const NATIVE = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  // The Linux app (Electron, linux-app/): files are inside the app too, saving uses the system save dialog
  // (Electron handles <a download> itself), and updates come from GitHub Releases like the APK.
  const DESKTOP = !NATIVE && !!(window.kdlDesktop && window.kdlDesktop.platform);
  const APP = NATIVE || DESKTOP; // an installed app, not the website
  const APK_REPO = 'kralnu90/dev-lab';
  const RELEASES_URL = 'https://github.com/' + APK_REPO + '/releases/latest';
  const nativeCall = (plugin, method, opts) => window.Capacitor.nativePromise(plugin, method, opts || {});
  function openExternal(url) {
    if (NATIVE) return nativeCall('Browser', 'open', { url }).catch(() => { location.href = url; });
    window.open(url, '_blank', 'noopener');
  }

  // Android WebViews ignore <a download> with blob:/data: links, so in the app the file is
  // written to the app's cache and handed to the share sheet (Save to Files, Drive, etc).
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
  function nativeSave(a) {
    const href = a.href || '';
    if (!/^(blob|data):/.test(href)) return false;
    const name = (a.getAttribute('download') || 'download').replace(/[\\/:*?"<>|]+/g, '_') || 'download';
    fetch(href).then(r => r.blob()).then(blobToBase64)
      .then(data => nativeCall('Filesystem', 'writeFile', { path: 'share/' + name, data, directory: 'CACHE', recursive: true }))
      .then(res => nativeCall('Share', 'share', { title: name, files: [res.uri], dialogTitle: 'Save or send ' + name }))
      .catch(e => { if (!/cancel/i.test(String(e && e.message || e))) { console.warn('Save failed', e); alert('Could not save ' + name + ': ' + (e && e.message || e)); } });
    return true;
  }
  if (NATIVE) {
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute('download') && nativeSave(this)) return;
      return origClick.call(this);
    };
    document.addEventListener('click', e => {
      const a = e.target && e.target.closest && e.target.closest('a[download]');
      if (a && nativeSave(a)) e.preventDefault();
    }, true);
  }

  /* ---------- Service worker + update check ---------- */
  function registerSW(rootPath) {
    if (APP) return; // files are already inside the app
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
    if (APP) return checkForApkUpdate(onNewer);
    try {
      const r = await fetch(rootPath + 'version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (isNewer(j.version, VERSION)) onNewer(j.version);
    } catch (e) { /* offline or blocked - ignore */ }
  }
  // In the apps: is there a newer GitHub Release (tag vX.Y.Z) with this app's file attached (APK, or AppImage/.deb)?
  async function checkForApkUpdate(onNewer) {
    try {
      const r = await fetch('https://api.github.com/repos/' + APK_REPO + '/releases/latest', { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) return;
      const j = await r.json();
      const v = String(j.tag_name || '').replace(/^v/, '');
      const hasApk = (j.assets || []).some(x => (DESKTOP ? /\.(appimage|deb)$/i : /\.apk$/i).test(x.name || ''));
      if (hasApk && isNewer(v, VERSION)) onNewer(v);
    } catch (e) { /* offline or rate-limited - ignore */ }
  }
  function isNewer(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return true; if ((pa[i] || 0) < (pb[i] || 0)) return false; }
    return false;
  }

  // "Get Latest Version": clear caches, unregister SW, reload.
  // The Linux and Android apps update themselves (desktopUpdate / androidUpdate below).
  async function forceUpdate() {
    if (DESKTOP && window.kdlDesktop && typeof window.kdlDesktop.installUpdate === 'function') return desktopUpdate();
    if (NATIVE && updaterPlugin()) return androidUpdate();
    if (APP) { openExternal(RELEASES_URL); return; }
    try {
      if ('caches' in window) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); }
      if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); }
    } catch (e) {}
    location.reload();
  }

  // The Linux app updates itself (linux-app/updater.js): download, check, install over the old version, restart.
  let updating = false;
  async function desktopUpdate() {
    if (updating) return; updating = true;
    document.querySelectorAll('.banner.kdl-updating').forEach(b => b.remove());
    const b = document.createElement('div');
    b.className = 'banner kdl-updating'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite');
    const msg = document.createElement('span'), btns = document.createElement('span');
    b.append(msg, btns); document.body.append(b);
    const say = t => { msg.textContent = t; };
    const button = (label, fn) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'btn small'; x.textContent = label; x.onclick = fn; btns.append(x); return x; };
    const close = () => { const x = document.createElement('button'); x.type = 'button'; x.className = 'icon-btn'; x.setAttribute('aria-label', 'Dismiss'); x.textContent = '✕'; x.onclick = () => b.remove(); btns.append(x); };
    const STAGES = { check: () => 'Checking for the new version…', download: p => `Downloading the update… ${p.pct}%`, install: () => 'Installing: type your password in the box that opens.', restart: () => 'Updated! Restarting the Dev Lab…' };
    const off = window.kdlDesktop.onUpdateProgress(p => { const f = STAGES[p && p.stage]; if (f) say(f(p)); });
    say('Saving your work…');
    for (const fn of beforeReload) { try { await fn(); } catch (e) { /* keep going */ } }
    let r;
    try { r = await window.kdlDesktop.installUpdate(); } catch (e) { r = { ok: false, reason: 'error', message: e.message || String(e) }; }
    off(); updating = false;
    if (r && r.ok) { say(`Updated to v${r.version}! Restarting the Dev Lab…`); return; }
    say((r && r.message) || 'The update didn\'t work.');
    if (r && r.reason === 'cancelled') button('Try again', () => { b.remove(); desktopUpdate(); });
    else if (r && r.reason !== 'up-to-date') button('Open the releases page', () => { openExternal(RELEASES_URL); b.remove(); });
    close();
  }

  // The Android app updates itself (android-app/.../UpdaterPlugin.java): download the APK from the latest release
  // into the app's cache, check GitHub's SHA-256 fingerprint, then Android's installer asks "install an update?".
  // The first time, Android wants "Install unknown apps" switched on for the Dev Lab; we take you to that switch.
  const updaterPlugin = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.KdlUpdater) || null;
  function updateBanner() {
    document.querySelectorAll('.banner.kdl-updating').forEach(b => b.remove());
    const b = document.createElement('div');
    b.className = 'banner kdl-updating'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite');
    const msg = document.createElement('span'), btns = document.createElement('span');
    b.append(msg, btns); document.body.append(b);
    return {
      el: b,
      say: t => { msg.textContent = t; },
      button: (label, fn) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'btn small'; x.textContent = label; x.onclick = fn; btns.append(x); return x; },
      close: () => { const x = document.createElement('button'); x.type = 'button'; x.className = 'icon-btn'; x.setAttribute('aria-label', 'Dismiss'); x.textContent = '✕'; x.onclick = () => b.remove(); btns.append(x); },
    };
  }
  async function latestApk() {
    const r = await fetch('https://api.github.com/repos/' + APK_REPO + '/releases/latest', { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('GitHub didn\'t answer (' + r.status + '). Try again in a minute.');
    const j = await r.json();
    const a = (j.assets || []).find(x => /\.apk$/i.test(x.name || ''));
    const sha = /^sha256:([0-9a-f]{64})$/i.exec((a && a.digest) || '');
    return { version: String(j.tag_name || '').replace(/^v/, ''), url: a && a.browser_download_url, size: a ? a.size : 0, sha256: sha ? sha[1].toLowerCase() : '' };
  }
  async function androidUpdate() {
    if (updating) return; updating = true;
    const u = updaterPlugin(), ui = updateBanner();
    let sub = null;
    const done = () => { updating = false; if (sub) Promise.resolve(sub).then(h => h && h.remove()).catch(() => {}); };
    try {
      ui.say('Checking for the new version…');
      const rel = await latestApk();
      if (!rel.url) throw new Error('The latest release has no Android app yet. Try again in a few minutes.');
      if (!isNewer(rel.version, VERSION)) { ui.say(`You have the latest version (v${VERSION}).`); ui.close(); done(); return; }
      if (!(await u.canInstall()).allowed) {
        ui.say('One-off step: Android needs you to allow the Dev Lab to install its updates. Switch on "Allow from this source", then come back.');
        const go = await new Promise(res => { ui.button('Open the setting', () => res(true)); ui.close(); ui.el.querySelector('[aria-label=Dismiss]').addEventListener('click', () => res(false)); });
        if (!go) { done(); return; }
        ui.el.querySelectorAll('button').forEach(x => x.remove());
        if (!(await u.openInstallSettings()).allowed) {
          ui.say('Updates can\'t install until that switch is on. You can still download the new version from the releases page.');
          ui.button('Try again', () => { ui.el.remove(); androidUpdate(); });
          ui.button('Releases page', () => { openExternal(RELEASES_URL); ui.el.remove(); });
          ui.close(); done(); return;
        }
      }
      ui.say('Saving your work…');
      for (const fn of beforeReload) { try { await fn(); } catch (e) { /* keep going */ } }
      sub = u.addListener('progress', p => {
        if (p.stage === 'download') ui.say(`Downloading v${rel.version}… ${p.pct}%`);
        if (p.stage === 'install') ui.say('Checked. Tap Install (or Update) on the next screen.');
      });
      ui.say(`Downloading v${rel.version}…`);
      await u.downloadAndInstall({ url: rel.url, sha256: rel.sha256, size: rel.size });
      ui.say(`Tap Install on Android's screen to update to v${rel.version}. The app closes while it updates; open it again afterwards.`);
      ui.close(); done();
    } catch (e) {
      const m = String((e && e.message) || e);
      ui.say(/fingerprint/i.test(m) ? m : 'The update didn\'t work: ' + m);
      ui.button('Try again', () => { ui.el.remove(); androidUpdate(); });
      ui.button('Releases page', () => { openExternal(RELEASES_URL); ui.el.remove(); });
      ui.close(); done();
    }
  }

  /* ---------- Install as an app (PWA) ----------
     Any page can call KDL.onInstallChange(fn) to show/hide its own Install button,
     and KDL.promptInstall() from a tap. iOS has no prompt: show KDL.installHelp() text instead. */
  let deferredInstall = null;
  const installListeners = new Set();
  const isStandalone = () => APP || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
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
    if (NATIVE) return 'You are using the Android app. It updates itself: when the update banner shows, press Update and confirm on Android\'s screen. New versions are also on ' + RELEASES_URL;
    if (DESKTOP) return 'You are using the Linux app. It updates itself: when the update banner shows, press Update (you\'ll be asked for your password). New versions are also on ' + RELEASES_URL;
    if (isStandalone()) return 'It is already installed: you are using the app.';
    if (isIOS()) return 'On iPhone/iPad: open this page in Safari, tap the Share button, then "Add to Home Screen".';
    return 'On Android: open this page in Chrome, tap the ⋮ menu, then "Install app" (or "Add to Home screen"). On a computer: click the install icon at the right of Chrome\'s address bar.';
  }

  window.KDL = { VERSION, NATIVE, DESKTOP, APP, RELEASES_URL, openExternal, TOOLS, beforeReload, store, getSettings, saveSettings, resetAllData, makeAsset, downloadJSON, registerSW, checkForUpdate, forceUpdate,
    isStandalone, canInstall, onInstallChange, promptInstall, installHelp };
})();
