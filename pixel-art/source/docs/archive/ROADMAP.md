# Roadmap

Each phase ends with an installable APK.

| Phase | Scope | Status |
|---|---|---|
| 1 | Core drawing + local saving | ✅ v0.1.0 |
| 2 | Layers, frames, animation (timeline, onion skin, playback) | ✅ v0.2.0 |
| 3 | `.aseprite` import/export (public spec), PNG/GIF, sprite sheet + JSON | ✅ v0.3.0 |
| 4 | Google Drive sync + conflict handling, Google Cloud + Pop!_OS guides | ✅ v0.5.0 (confirmed on real devices, option C works) |
| 5 | Stylus mode, cursor mode, tile mode, reference layer, snapshots | ✅ v0.4.0 |
| 6 | GitHub publish, Bluetooth "Send to PC", polish, Kralnu standard review | ✅ v0.5.0 (confirmed with a real publish) |
| + | Colour wheel, colour mixing and ramps | ✅ v0.6.0 |
| + | Palette Lab with two-way palette sync (devices + Aseprite) | ✅ v0.7.0 |

## Decisions so far

- **Name:** Kralnu Pixel Labs (`com.kralnugames.pixellabs`).
- **Platform:** Vite + TypeScript + Canvas, wrapped with Capacitor 8. APKs are
  built by GitHub Actions and sideloaded.
- **Drive permission: Option C** – the narrow `drive.file` scope, with the
  laptop using **rclone configured with this project's own OAuth client** so
  files saved by Aseprite count as created by the same app and show up on the
  phone/tablet. GNOME Online Accounts can still open files, but new files it
  creates won't be visible to the app. Confirmed working with a real Drive.
- **GitHub publish target:** `kralnu90/kralnu-originals` (private), using a
  fine-grained token limited to that one repo with Contents read/write.
- **Kralnu standard, adapted for a tool:** Continue/New sprite is the primary
  action; Settings and a More panel (How to use, What's New, Credits, Review,
  Support, Get Latest Version); tool groups keep the toolbar to 5 buttons; UI
  sounds instead of music; APK update banner instead of a PWA install prompt;
  not listed on the hub; no K-Buks.
