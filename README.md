# Kralnu Dev Lab

An all-in-one game dev toolkit by **Kralnu Games**: pixel art, painting, tilesets, sound effects, music and storyboards, in one installable web app that works offline.

## ▶ Open it

| | |
|---|---|
| **The whole lab** | **https://kralnu90.github.io/dev-lab/** |
| **Audio Lab** (music & mixing) | **https://kralnu90.github.io/dev-lab/audio-lab/** |

**Install it like an app** (home-screen icon, full screen, works offline):
- **Android (Chrome):** open the link → tap **📲 Install** in Audio Lab's top bar, or Chrome's **⋮ menu → Install app**.
- **iPhone/iPad (Safari):** open the link → **Share → Add to Home Screen**.
- **PC (Chrome/Edge):** click the install icon at the right of the address bar.

Install from the Audio Lab link to get an **Audio Lab** icon of its own; install from the lab link to get the whole lab.

## Tools

| Folder | Tool | Status |
|---|---|---|
| `pixel-art/` | Pixel Art – sprites & animation | Coming soon |
| `studio-art/` | Studio Art – painting & concept art | Coming soon |
| `tileset-creator/` | Tileset Creator – tiles & tilemaps | Coming soon |
| `sound-lab/` | Sound Lab – SFX & simple loops | Coming soon |
| `audio-lab/` | Audio Lab – music & mixing | Complete (4 of 4): + adaptive layers, stems, batch/Opus export, variations, ambience builder, FM synth, gate, comping, freeze, tuner, tutorial |
| `storyboard/` | Storyboard – scenes & cutscenes | Coming soon |

## How the repo is laid out

```
index.html        launcher (builds its grid from KDL.TOOLS in shared/lab.js)
shared/           styles, helpers and the shared asset format
<tool>/index.html one folder per tool
sw.js             offline cache (bump CACHE each release)
version.json      used by the in-app update check
manifest.json     install-to-home-screen settings
```

## Adding a new tool

1. Make a folder, e.g. `animator/`, with an `index.html` (copy any existing tool page as a start).
2. Add one line to `TOOLS` in `shared/lab.js`.
3. Add the folder to `TOOLS` in `sw.js` so it works offline.
4. Save with `KDL.store('animator')` so it never clashes with other tools.

## Tests

Audio Lab has automated checks (no install needed beyond Node; the e2e test uses Playwright + Chromium):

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
