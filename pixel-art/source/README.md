# 🎨 Pixel Art – Kralnu Dev Lab

The Dev Lab's pixel-art tool: draw, animate and export sprites, reads and writes `.aseprite`, works offline, and
syncs with Google Drive and GitHub from the Android app. It started life as its own app (Kralnu Pixel Labs); it all
lives here now, and the old repo is archived.

## Building

This folder (`pixel-art/source/`) is the source. The built app is in the folder above (`pixel-art/`), which GitHub
Pages and the Dev Lab apps serve as it is.

- **You don't build it by hand.** When anything in `pixel-art/source/` changes, the **Pixel Art** workflow
  (`.github/workflows/pixel-art.yml`) installs the tools, type-checks, builds it into `pixel-art/`, runs the unit
  tests and the lab tests that use Pixel Art against that build, and commits the fresh build to the same branch.
  Never edit the files in `pixel-art/assets/`: they are replaced on every build.
- Locally (with network): `npm ci`, then `npm run build` (type check + build + offline file list) and `npm test`.
- Version: Pixel Art shows the Dev Lab's version (`dev-lab/version.json`); there's no separate one.
- The Android app is the Dev Lab's (`android-app/`, package `com.kralnugames.devlab`); the Capacitor plugins Pixel
  Art uses are installed there.

![The editor on a tablet, with a pixel heart on the canvas](docs/images/editor.png)

## What's inside

**🖌 Drawing made for touch**
- Canvases from 8×8 to 256×256, with templates to get started quickly.
- Pinch to zoom and drag with two fingers to pan. A pixel grid appears as you zoom in.
- Undo with a two-finger tap, redo with a three-finger tap.
- Tools: pixel-perfect pencil, eraser, **shade brush** (one palette step lighter or darker per stroke), **dither brush** (25/50/75%), fill, **replace colour**, line, rectangle, ellipse, eyedropper, X/Y mirror, and selections: box, **lasso** and **magic wand** with add / take away, move, invert, clear, **outline**, and **turn & size** (rotate, flip, half, double).
- **Practice checks** in the 👁 View menu: **Check my pixels** (circles lone pixels, doubled corners and lumpy curves, lists near-duplicate colours), **Greyscale check** for values, and a **1× preview** at actual size.
- **Stylus mode** with palm rejection, so the pen draws and your hand can rest on the screen.
- **Cursor mode** for precise pixel work with a fingertip.
- **Tile mode** with a 3×3 preview for seamless patterns.
- **Reference image** to trace over. It never ends up in an export.

**🎨 Colour**
- Ready-made palettes: PICO-8, DB16, DB32 and Game Boy.
- **Palette Lab** on the home screen for brewing your own palettes: hex entry, colour wheel, mixing, sorting and `.gpl` import/export. Every palette syncs to your phone, tablet and Aseprite on the laptop.
- **Colour wheel** that shows your whole palette as dots on a wheel. Tap one to use it, or drag to find a new colour.
- **Colour mixing** that blends any two colours, plus **ramps** of even steps for shading. Smooth mixing keeps blends bright instead of muddy.
- **Recolour (hue shift)**: turn the hue, strength and lightness of a layer, every frame, a selection or one colour family, with a live preview; the used swatches follow.
- **Animation tags** (Loop / Once / Ping-pong, Backwards), play one tag, **Godot SpriteFrames export**, **Send to Tileset Creator**, and touch-and-hold colour picking.
- **Shade ramp maker**: shadows and highlights around one colour, with hue shifting (cool shadows, warm light).

![The colour wheel with a palette shown as dots](docs/images/wheel.png) ![Mixing two colours into a ramp](docs/images/mix.png)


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

1. Open 🎨 Pixel Art from the Kralnu Dev Lab: the website, or the Dev Lab app for Android or Linux from the [latest dev-lab release](https://github.com/kralnu90/dev-lab/releases/latest).
2. Tap **New sprite**, pick a size, and start drawing.
3. Optional: connect Google Drive and GitHub publishing in **Settings**. The guides are linked below.

The app tells you when a new version is out, and **More → Get Latest Version** checks for one any time.

## Guides

| | |
|---|---|
| 📲 Install | the Dev Lab app from the [latest dev-lab release](https://github.com/kralnu90/dev-lab/releases/latest); building: see **Building** above |
| ☁️ Google Drive (phone/tablet) | [GOOGLE_DRIVE_SETUP.md](docs/GOOGLE_DRIVE_SETUP.md) |
| 💻 Google Drive on Pop!_OS | [POPOS_DRIVE.md](docs/POPOS_DRIVE.md) |
| 🚀 GitHub publishing | [GITHUB_TOKEN.md](docs/GITHUB_TOKEN.md) |
| 📶 Bluetooth to the laptop | [BLUETOOTH_POPOS.md](docs/BLUETOOTH_POPOS.md) |
| 🎮 Using sprites in web games | [GAME_ASSETS.md](docs/GAME_ASSETS.md) |
| 🧪 Testing | [TESTING.md](docs/TESTING.md) |
| 🗂 Notes | [NOTES.md](NOTES.md) |

## For developers

Built with Vite, TypeScript and plain Canvas. In the Dev Lab's Android app it uses Capacitor plugins (bundled by `android-app/`); the Dev Lab's release workflow builds the APK and the Linux app.

```bash
npm ci
npm run dev        # open the printed URL; works with mouse or touch
npm test
```

## Privacy and security

- Sprites live on your device, and in your own Google Drive if you connect it.
- The GitHub token is stored encrypted on the device, using the Android Keystore.
- This repository is public and never contains secrets, keys or tokens. Every Pixel Art build runs a secret scan first.
- No ads, no tracking, and no paid services.

## Credits

Ideas, design and testing by Kris at **Kralnu Games** ([kralnugames.com](https://kralnugames.com) · hello@kralnugames.com).
Built with Claude, an AI by Anthropic.

All code, icons and artwork are original. This app reads and writes the public `.aseprite` file format. It is not affiliated with Aseprite or Igara Studio.
