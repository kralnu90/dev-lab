# NOTES – Kralnu Dev Lab handover

## Session 1 – 30 Nov 2026 (v0.1.0)
**Done**
- Monorepo skeleton: launcher, 6 tool folders, `shared/` (CSS, helpers, asset format draft).
- Launcher: tool tile grid, Settings (UI + preview volume, two-tap reset), More panel (How to Use, What's New, Credits, Review, Support, Get Latest Version).
- PWA: manifest, icons (192/512, placeholder pixel "K"), service worker with versioned cache, install button (+ iOS tip), update banner via `version.json`.
- Per-tool storage helper `KDL.store(toolId)` – keys are prefixed `kdl:<tool>:`.

**Stubs / known limits (be honest)**
- Every tool page is a placeholder – nothing is functional yet.
- Asset format in `shared/ASSET-FORMAT.md` is a draft; each tool's `data` shape still needs designing.
- Icons are a quick generated placeholder; swap for a hand-drawn one.
- Settings volumes are saved but nothing plays sound yet.

**Next**
1. Move the existing pixel art app into `pixel-art/` and switch its saves to `KDL.store('pixel-art')`.
2. Decide the Sound Lab vs Audio Lab split (current plan: SFX/loops vs music/mixing).
3. Add the lab to the hub at kralnugames.com (WIP section).

## Release checklist
1. Bump `VERSION` in `shared/lab.js` and `version.json` together
2. Add to What's New in `index.html`
3. Bump `CACHE` in `sw.js`
4. Hub news post + WIP card
5. Update this file
