# Kralnu Dev Lab for Linux (Electron)

The whole web lab, copied into `www/` and served from a private `app://lab/` address, in its own window.

- **Build:** `npm install` then `npm run dist` → `dist/kralnu-dev-lab-v<version>-linux-amd64.deb` and `...-x86_64.AppImage`.
- **Try it without building:** `npm install` then `npm start`.
- **Test:** after `npm run dist`, `xvfb-run -a node tests/smoke.cjs` (or plain `node tests/smoke.cjs` on a desktop).
- **Release:** bump `version.json` on `main`; `.github/workflows/app-release.yml` builds the APK and the Linux app, launch-tests the Linux app (AppImage and installed .deb, with user namespaces restricted like Ubuntu 24.04 / Pop!_OS 24.04) and puts both on one GitHub Release.

How it fits the lab: `preload.js` sets `window.kdlDesktop`, so `shared/lab.js` (`KDL.DESKTOP`) skips the service worker, checks GitHub Releases for updates (an AppImage or .deb asset) and sends "Get latest version" to the Releases page. Saving: Electron turns `<a download>` into the system Save dialog (`main.js`, `will-download`). Links to websites open in the default browser. Microphone is allowed (Sound Lab, Audio Lab).

Save files (v0.28.0): `files.js` gives the pages two folders, `~/Kralnu Dev Lab` (read/write) and `~/KralnuDrive` (read-only, the rclone mount of Google Drive), as `kdlDesktop.files`; `shared/labfiles.js` keeps each tool's projects there as files (see `shared/ASSET-FORMAT.md`). Nothing is ever deleted outright: deletes go to `~/Kralnu Dev Lab/.trash`.

The sandbox: `scripts/after-pack.cjs` puts a small shell launcher in front of the Electron binary. The .deb installs a setuid `chrome-sandbox`, so the sandbox stays on. An AppImage can't, and Ubuntu 24.04-based systems block the user namespaces Chromium would use instead, so there (only) the launcher adds `--no-sandbox`. The lab only loads its own files, never web pages.
