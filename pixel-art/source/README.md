> **In the Kralnu Dev Lab:** this is the lab's 🎨 Pixel Art tool, imported from [kralnu90/pixel-editor](https://github.com/kralnu90/pixel-editor) v0.7.0. Run `npm run build` here to rebuild `../` (see the lab's README). The Android APK, `android/` folder and release workflow stay in the pixel-editor repo.

<p align="center">
  <img src="public/icons/icon-192.png" width="96" alt="Kralnu Pixel Labs logo">
</p>

<h1 align="center">Kralnu Pixel Labs</h1>

<p align="center">
  <b>A pocket pixel-art studio for Android phones and tablets.</b><br>
  Draw, animate and ship sprites from the sofa, then open them straight in Aseprite on the laptop.
</p>

<p align="center">
  <a href="https://github.com/kralnu90/pixel-editor/releases/latest"><b>⬇ Download the latest APK</b></a>
  ·
  <a href="docs/BUILD_AND_INSTALL.md">Install guide</a>
  ·
  <a href="#whats-inside">Features</a>
  ·
  <a href="docs/PROJECT_OVERVIEW.md">Project docs</a>
</p>

<p align="center">
  <img src="docs/images/editor.png" alt="The editor on a tablet, with a pixel heart on the canvas" width="760">
</p>

<p align="center">
  <img src="docs/images/wheel.png" alt="The palette colour wheel" width="260">
  &nbsp;
  <img src="docs/images/mix.png" alt="Mixing two colours and making a ramp" width="260">
</p>

---

## What's inside

**🖌 Drawing made for touch**
- Canvases from 8×8 to 256×256, with templates to get started quickly.
- Pinch to zoom and drag with two fingers to pan. A pixel grid appears as you zoom in.
- Undo with a two-finger tap, redo with a three-finger tap.
- Tools: pixel-perfect pencil, eraser, fill, line, rectangle, ellipse, eyedropper, select & move, and X/Y mirror.
- **Stylus mode** with palm rejection, so the pen draws and your hand can rest on the screen.
- **Cursor mode** for precise pixel work with a fingertip.
- **Tile mode** with a 3×3 preview for seamless patterns.
- **Reference image** to trace over. It never ends up in an export.

**🎨 Colour**
- Ready-made palettes: PICO-8, DB16, DB32 and Game Boy.
- **Palette Lab** on the home screen for brewing your own palettes: hex entry, colour wheel, mixing, sorting and `.gpl` import/export. Every palette syncs to your phone, tablet and Aseprite on the laptop.
- **Colour wheel** that shows your whole palette as dots on a wheel. Tap one to use it, or drag to find a new colour.
- **Colour mixing** that blends any two colours, plus **ramps** of even steps for shading. Smooth mixing keeps blends bright instead of muddy.

**🎞 Layers and animation**
- Layers: add, reorder, hide, rename, and change opacity.
- Frames on a timeline, each with its own duration.
- Onion skin and playback.
- **Snapshots** save a named version before a big change.

**📦 Files that just work**
- Real `.aseprite` files, both reading and writing, built from the public file spec.
- PNG, animated GIF, and **sprite sheet + JSON** ready for your games.

**☁️ Sync and share**
- **Google Drive sync** of sprites and palettes to a *Pixel Projects* folder that works offline first. Edits made on two devices keep both copies, so nothing is ever silently overwritten.
- **Publish to GitHub**: sends only the changed files to your asset repo in a single commit. If you're offline, it queues and sends later.
- **Send to PC** through the Android share sheet, including Bluetooth.

## Getting started

1. Download the APK from the [latest release](https://github.com/kralnu90/pixel-editor/releases/latest) and install it. On Android, allow installing from your browser or file manager when it asks.
2. Tap **New sprite**, pick a size, and start drawing.
3. Optional: connect Google Drive and GitHub publishing in **Settings**. The guides are linked below.

The app tells you when a new version is out, and **More → Get Latest Version** checks for one any time.

## Guides

| | |
|---|---|
| 📲 Install & build | [BUILD_AND_INSTALL.md](docs/BUILD_AND_INSTALL.md) |
| ☁️ Google Drive (phone/tablet) | [GOOGLE_DRIVE_SETUP.md](docs/GOOGLE_DRIVE_SETUP.md) |
| 💻 Google Drive on Pop!_OS | [POPOS_DRIVE.md](docs/POPOS_DRIVE.md) |
| 🚀 GitHub publishing | [GITHUB_TOKEN.md](docs/GITHUB_TOKEN.md) |
| 📶 Bluetooth to the laptop | [BLUETOOTH_POPOS.md](docs/BLUETOOTH_POPOS.md) |
| 🎮 Using sprites in web games | [GAME_ASSETS.md](docs/GAME_ASSETS.md) |
| 🧪 Testing | [TESTING.md](docs/TESTING.md) |
| 🗂 Project overview, roadmap & notes | [PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) · [ROADMAP.md](docs/ROADMAP.md) · [NOTES.md](NOTES.md) |

## For developers

Built with Vite, TypeScript and plain Canvas, wrapped for Android with Capacitor. GitHub Actions builds the signed APK.

```bash
npm ci
npm run dev        # open the printed URL; works with mouse or touch
npm test
```

## Privacy and security

- Sprites live on your device, and in your own Google Drive if you connect it.
- The GitHub token is stored encrypted on the device, using the Android Keystore.
- This repository is public and never contains secrets, keys or tokens. Every build runs a secret scan first.
- No ads, no tracking, and no paid services.

## Credits

Ideas, design and testing by Kris at **Kralnu Games** ([kralnugames.com](https://kralnugames.com) · hello@kralnugames.com).
Built with Claude, an AI by Anthropic.

All code, icons and artwork are original. This app reads and writes the public `.aseprite` file format. It is not affiliated with Aseprite or Igara Studio.
