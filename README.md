# Kralnu Dev Lab

An all-in-one game dev toolkit by **Kralnu Games**: pixel art, painting, tilesets, sound effects, music, storyboards and character voices, in one installable web app that works offline.

## ▶ Open it

| | |
|---|---|
| **The whole lab** | **https://kralnu90.github.io/dev-lab/** |
| **Audio Lab** (music & mixing) | **https://kralnu90.github.io/dev-lab/audio-lab/** |
| **Pixel Art** (sprites & animation) | **https://kralnu90.github.io/dev-lab/pixel-art/** |
| **Tileset Creator** (tiles & maps) | **https://kralnu90.github.io/dev-lab/tileset-creator/** |
| **Sound Lab** (sound effects) | **https://kralnu90.github.io/dev-lab/sound-lab/** |
| **Voice Lab** (character voices) | **https://kralnu90.github.io/dev-lab/voice-lab/** |

**Install it like an app** (home-screen icon, full screen, works offline):
- **Android (Chrome):** open the link → tap **📲 Install** in Audio Lab's top bar, or Chrome's **⋮ menu → Install app**.
- **iPhone/iPad (Safari):** open the link → **Share → Add to Home Screen**.
- **PC (Chrome/Edge):** click the install icon at the right of the address bar.

Install from the Audio Lab link to get an **Audio Lab** icon of its own; install from the lab link to get the whole lab.

**What changed:** [CHANGELOG.md](CHANGELOG.md) lists every release; each [GitHub release](https://github.com/kralnu90/dev-lab/releases) has its own entry at the top of its notes.

## Tools

| Folder | Tool | Status |
|---|---|---|
| `pixel-art/` | Pixel Art – sprites & animation | Layers, frames, onion skins, Palette Lab, v0.26 practice tools (shade brush, shade ramp maker, Check my pixels, greyscale check, 1× preview) Recolour (hue shift), dither brush, replace colour, lasso, magic wand, outline, turn & size, animation tags, Godot export, Send to Tileset Creator, .aseprite, PNG/GIF/sprite sheet, Google Drive and GitHub sync in the Android app; opens pictures sent from Studio Art and the daily challenge. TypeScript source in `pixel-art/source/`, built by the Pixel Art workflow |
| `studio-art/` | Studio Art – painting & concept art | Complete (3 of 3) + v0.25 🏛️ perspective scenes (room, street corner, dungeon corridor, forest path: blockout in true perspective, horizon and vanishing points, snapping guide set up, coach; pixel 128 × 96 / 256 × 192) + ⭐ my templates (own outlines from a painting layer, a Pixel Art sprite or a picture, with notes and colours; coach; pixel versions; save/load to a file) + materials at any light + hand-pixelled 16 × 16 outlines + smooth daily in Studio and daily history moved between devices + v0.24 🧍 better mannequins (3/4 view, 32 poses) + 📅 daily pixel challenge (pasted or built-in brief → Pixel Art → one-go submission image, scores, streak) + 🎞️ sprite sheets (walk/run/attack/idle with mannequins per frame and a ▶️ preview, normal/chibi expression sheets, item icons, seamless 16-tile terrain) + v0.23 🖍️ Practice library (21 ready-made outlines incl. 7 characters, 8 material studies with examples, 18 pose mannequins (normal + chibi) and 11 colour-picker palettes; shading practice with locked line art, light from anywhere on a full-circle dial, a shading guide worked out for that light, coach card; pixel versions 16–128 sent to Pixel Art) + v0.22 🎓 Art School (a 17-lesson drawing course for complete beginners, with guide layers and a step-by-step coach) + v0.19 pro tools: 6 selection types (wand, polygon, ellipse…) with add/subtract/intersect, feather, grow; 34 brushes in groups; background presets; perspective guides with snapping; animation (onion skins, GIF, sprite sheet, video); filters; text; QuickLine. Also: sprites and levels in as layers, send to Pixel Art and Storyboard, layered PSD, timelapse, thumbnail sheets, composition checks |
| `tileset-creator/` | Tileset Creator – tiles & tilemaps | Complete (3 of 3): + objects, multiple levels, terrain transitions, Godot 4 export (TileSet + TileMapLayer scenes) |
| `sound-lab/` | Sound Lab – SFX & simple loops | Complete (3 of 3): + seamless step-sequencer loops with drum sounds, swing, accents, loop-point WAVs |
| `audio-lab/` | Audio Lab – music & mixing | Complete (4 of 4): + adaptive layers, stems, batch/Opus export, variations, ambience builder, FM synth, gate, comping, freeze, tuner, tutorial |
| `android-app/` | Android app (APK) | Capacitor wrapper with the whole lab bundled; built and released by `.github/workflows/app-release.yml` |
| `linux-app/` | Linux app (.deb + AppImage) | Electron wrapper with the whole lab bundled (served from `app://lab/`); updates itself from GitHub Releases (`updater.js`: Update → download, fingerprint check, install over the old version, restart); keeps every tool's work as real files in `~/Kralnu Dev Lab` and brings in the phone's Pixel Art sprites from `~/KralnuDrive` (`files.js` + `shared/labfiles.js`); built, launch- and upgrade-tested on Ubuntu and released by `.github/workflows/app-release.yml` |
| `storyboard/` | Storyboard – scenes & cutscenes | Complete (3 of 3): sketched panels, animatic with sound, stickers from Pixel Art and levels, cast, scenes, story choices; exports: video, game cutscene with a Godot 4 player, PDF, PNGs, storyboard file |
| `voice-lab/` | Voice Lab – your voice, the whole cast | Complete: script and cast, teleprompter recording, 18 character voices with separate pitch / voice size (formants) / speed, sliders and effects, original-or-character compare, batch export (WAV or Ogg, evenly loud, zip + CSV/JSON manifest), Audio Lab library and Sound Lab handoff, project backup. All on the device: no uploads |

## How the repo is laid out

```
index.html        launcher (builds its grid from KDL.TOOLS in shared/lab.js)
shared/           styles, helpers and the shared asset format
<tool>/index.html one folder per tool
pixel-art/        built Pixel Art app (generated – don't edit by hand)
pixel-art/source/ Pixel Art source (TypeScript + Vite); `npm run build` writes into pixel-art/
sw.js             offline cache (bump CACHE each release)
version.json      used by the in-app update check
manifest.json     install-to-home-screen settings
```

## Adding a new tool

1. Make a folder, e.g. `animator/`, with an `index.html` (copy any existing tool page as a start).
2. Add one line to `TOOLS` in `shared/lab.js`.
3. Add the folder to `TOOLS` in `sw.js` so it works offline.
4. Save with `KDL.store('animator')` so it never clashes with other tools.

## Pixel Art (has a build step)

Pixel Art is TypeScript, so unlike the other tools it is built. Edit files in `pixel-art/source/src/`, then:

```
cd pixel-art/source
npm ci          # first time only
npm run build   # type-check, build into pixel-art/, refresh pixel-art/sw-files.js
npm test        # 96 unit tests, incl. a check that the build and the offline list match
```

You don't need to build it yourself: push changes to `pixel-art/source/` and the **Pixel Art** workflow builds it, runs its tests and the Studio Art tests that use it, and commits the built files to the same branch. `sw.js` picks up the new file names from `pixel-art/sw-files.js` automatically; still bump `CACHE` for a release.
The Android APK and the Linux app are built and released from this repo (App releases workflow).

## Tests

Tileset Creator (no install beyond Node; the e2e test uses Playwright + Chromium):

```
node tileset-creator/tests/unit.test.mjs   # map editing, layers, levels, objects, slicing, flips, terrains + transitions, animation, properties, Tiled/KDL/Godot exports, project file, undo, sw.js list
node tileset-creator/tests/e2e.cjs         # launcher → new map → paint/fill/box/pick → layers → collision → imports → export → reload → offline → phone
node tileset-creator/tests/e2e-phase2.cjs  # terrains, flip/rotate, random, line, select/move/copy, animation, properties, export, reload, phone
node tileset-creator/tests/e2e-phase3.cjs  # objects, levels, sand-on-grass, Godot zip (decodes tile data), game pack with all levels, reload, phone
```

Sound Lab:

```
node sound-lab/tests/unit.test.mjs   # sliders, generators, drums, mutate, sample edits, effects, layers, variations, loops (seamless wrap), WAV, sfx assets + handoff
node sound-lab/tests/e2e.cjs         # generate → tweak → play → export → Audio Lab both ways → samples → import → library → zip → offline → phone
node sound-lab/tests/e2e-phase2.cjs  # layers, effects, layered export + Audio Lab, variation sets, fake-mic recording, favourites, phone
node sound-lab/tests/e2e-phase3.cjs  # loops: templates, playback, steps, tempo/steps/swing, rows, effects, loop-point WAV, Audio Lab, phone
```

Voice Lab (its DSP core is plain ES modules in `voice-lab/js/dsp/`, so the unit tests run the real thing in Node):

```
node voice-lab/tests/unit.test.mjs   # pitch, tempo, formants, limiter, loudness, trim, WAV, zip, script reading, file names, presets, manifest, sw.js list
node voice-lab/tests/e2e.cjs         # script → cast → record (fake mic) → tweak → compare → approve → zip + manifest, import → Female Lead → WAV, library, backup, reload
node voice-lab/tests/e2e-phone.cjs   # 390 px + touch: Test my voice, every screen, mic errors, MediaRecorder fallback, offline with the server off
node voice-lab/tests/e2e-actor.cjs   # actor pack out, recordings back in: match report, zips, wrong project, redone lines, export
node voice-lab/tests/e2e-lab.cjs     # the other six tools' saved work stays byte for byte the same; two-minute take, no worker, Linux app files
```

Audio Lab has automated checks (Pixel Art's are above) (no install needed beyond Node; the e2e test uses Playwright + Chromium):

```
node audio-lab/tests/unit.test.mjs   # WAV encoder, undo, scheduler maths, limiter, starter pack, sw.js list
node audio-lab/tests/e2e.cjs         # Phase 1 click-through in headless Chromium, desktop + phone layouts
node audio-lab/tests/e2e-phase2.cjs  # Phase 2: template → drums → record with scale lock → quantise → export loop
node audio-lab/tests/e2e-phase3.cjs  # Phase 3 (fake mic): record → edit → slice → reverb send → filter sweep → loudness export
node audio-lab/tests/e2e-phase4.cjs  # Phase 4: Adaptive Battle → layer blend → export layer set + loop JSON, stems, regions, Opus, tools
```

## Commits

Prefix commit messages with the tool name: `pixel-art: add onion skin`, `lab: bump to v0.2.0`.

---
Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.
[kralnugames.com](https://kralnugames.com) · hello@kralnugames.com · [Ko-fi](https://ko-fi.com/kralnu90)
