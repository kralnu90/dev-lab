# NOTES – Pixel Art handover

_In Kralnu Dev Lab since v0.6 (30 Nov 2026). Tidied up 13 Dec 2026 (lab v0.25): one name, the lab's version, built from source by CI. See the lab's NOTES.md for each session._

## In the Dev Lab
- Source here, build in `../` (GitHub Pages serves `dev-lab/pixel-art/`). The **Pixel Art workflow** (`.github/workflows/pixel-art.yml`) runs on any change to `pixel-art/source/**`: `npm ci` → `npm run build` (tsc, Vite with `KDL_LAB=1`, `sw-files.js`) → `npm test` (vitest, incl. `lab-build.test.ts`) → Studio Art e2e suites that use Pixel Art against the fresh build → commits the build to the branch. So never hand-edit `assets/`.
- Before 13 Dec the built bundle carried four hand edits (no way to build in Claude's sessions): handoff `auto`, `isNative` guard removed from `checkHandoff`, the "← Dev Lab" home button, the daily card script tag. All four are in the source; the first CI build replaced the patched bundle.
- Name: "Pixel Art" everywhere the user sees it (was "Kralnu Pixel Labs"). Kept on purpose: the IndexedDB name `kralnu-pixel-labs` and the `kdl:pixel-art:` settings prefix (renaming would lose saved sprites).
- Version: `VERSION` = the lab's, injected as `__LAB_VERSION__` by `vite.config.ts` from `../../version.json`. `changelog.ts` keeps the pre-lab history (0.x) under the new 0.25.0 entry.
- Android: the Dev Lab APK (`com.kralnugames.devlab`, `android-app/`) bundles the same Capacitor plugins (secure storage, social login, filesystem, share, network, browser, app). Google Drive sign-in there needs an Android OAuth client for `com.kralnugames.devlab` + the release key's SHA-1 (the clients made on 28 Nov were for the old `com.kralnugames.pixellabs` app).
- Removed: `capacitor.config.ts`, the `android:sync` script and `version.json`; on 14 Dec the standalone docs (old APK install guide, roadmap, overview, setup checklist) too, and the old repo kralnu90/pixel-editor was archived by Kris: everything lives in the Dev Lab now and nothing points at the old repo. The Drive and GitHub-token guides are rewritten for the Dev Lab app. `@capacitor/android` and `@capacitor/cli` are still in package.json to keep the lockfile unchanged; they're unused here.

---

## From the standalone app (Kralnu Pixel Labs)
## Where things are
- `src/core/` – pure logic, no DOM: colours, sprite model (layers/frames/cels
  already in the model), raster algorithms (line, rect, ellipse, flood fill,
  pixel-perfect), undo history (compact pixel diffs), palettes + `.gpl`.
- `src/editor/editor.ts` – editing state and tools (strokes, mirror,
  selection/move with floating pixels, clipping to selection).
- `src/editor/view.ts` – canvas rendering + input. 1 finger draws, 2 fingers
  pinch/pan, 2-finger tap = undo, 3-finger tap = redo (cancels the stroke the
  first finger started).
- Layers/frames: structural edits (`Editor.structural`) snapshot the layer and
  frame lists plus a shallow copy of the cel map, so undo is cheap; pixel
  arrays are shared and changed only by pixel-diff commands. Layer visibility
  is deliberately not undoable.
- `src/ui/timeline.ts` – layer button, play/stop, onion skin popover, frame
  thumbnails (tap current frame for duplicate/duration/delete/move), add frame.
  `src/ui/layersPanel.ts` – layer list + actions.
- `src/core/aseprite.ts` – .aseprite writer (RGBA, cropped zlib cels, sRGB
  profile, old+new palette chunks, layers bottom-first) and reader (RGBA,
  grayscale, indexed; linked cels; groups flattened; tilemaps/reference layers
  skipped with warnings). `src/core/png.ts`, `gif.ts` (own LZW + median cut),
  `exports.ts` (file names, PNG/GIF/sheet+JSON in Aseprite's array format).
- Input modes live in `view.ts`: stylus mode (pen draws, fingers pan, touches
  ignored while a pen is down), cursor mode (trackpad-style crosshair + the
  Draw button in `editorScreen.ts`), tile mode (3×3 render; `Editor.opts.wrap`
  wraps plotting), reference image (drawn behind/over the pixels).
- Reference images and snapshots are separate IndexedDB stores (DB v2);
  snapshots hold `.aseprite` bytes. Reference images are never part of the
  sprite, so they can't reach exports, Drive or GitHub.
- GitHub publish: `src/app/github.ts` (Git data API, one commit, blob-sha
  diff), `githubConfig.ts` (repo/branch/prefs; token via `secrets.ts` →
  Android Keystore), `http.ts` (CapacitorHttp on device), `publishQueue.ts`
  (offline queue in IndexedDB v3). UI: `publishPanel.ts`, `githubSetup.ts`.
- Drive sync: `src/app/sync/drive.ts` (REST v3 via fetch), `engine.ts`
  (pure sync rules, fully tested with a fake Drive), `service.ts` (folders,
  local store adapter, triggers, snapshots/palettes backup, Game Assets),
  `googleAuth.ts` (Capgo Social Login, drive.file scope; MainActivity
  forwards the activity result). UI: `drivePanel.ts`, home sync line.
  Sync runs on launch, resume, returning home and Sync now; the open sprite
  is skipped. The Web client ID is entered in the app (or VITE_GOOGLE_WEB_CLIENT_ID).
- Colour: `src/core/color.ts` has OKLab mixing (`mixColors`, `colorRamp`;
  'smooth' = OKLab, 'rgb' = plain). `src/ui/colorWheel.ts` is the shared
  hue/saturation wheel (palette dots, tap a dot, drag to pick). Used by the
  colour picker and the Palette panel's Wheel and Mix tabs (`palettePanel.ts`).
- Empty palette slots: a fully transparent palette entry (`EMPTY_SLOT`, alpha 0)
  is an empty "+" slot. Helpers in `src/core/palettes.ts` (`emptySlot`,
  `addColors` fills gaps first, `closeGaps`, `filledColors`); `.gpl` export
  skips them; the wheel and Mix tab ignore them.
- Palette Lab: `src/ui/paletteLab.ts` (home tile). Palettes live in
  `src/app/paletteStore.ts` (localStorage, ids, updatedAt, Drive link + md5,
  tombstones; `applySyncResult` keeps edits made mid-sync). Two-way sync with
  `Pixel Projects/palettes/*.gpl` in `src/app/sync/palettes.ts` (tested in
  `tests/palette-sync.test.ts` with the shared `tests/fakeDrive.ts`). The
  wheel picker, Wheel tab and Mix tab are shared via `src/ui/paletteTools.ts`
  (`PaletteTarget`), used by both the editor panel and the Lab.
- `src/ui/exportPanel.ts` – Export panel. Import lives in the New sprite panel.
- `src/ui/` – home, editor screen, panels (palette, colour picker, settings,
  more/credits), original pixel icons (`icons.ts`).
- `src/app/` – settings (localStorage), project storage (IndexedDB),
  platform helpers (share sheet, file picker, external links), version/update.
- `android/` – Capacitor project. Version comes from `package.json`; signing
  from env vars (CI) or `android/keystore.properties` (git-ignored).
- `scripts/gen-icons.mjs` – regenerates launcher icons + splash from
  `src/brand/mark.json`. `scripts/check-secrets.sh` – CI secret scan.

## Commands
- `npm run dev` – browser dev server · `npm test` – unit tests
- `npm run android:sync` – build web + copy into Android project
- `npm run check-secrets` – scan tracked files for secrets

## Known limits / next steps
- Autosave stores the sprite as a structured-clone object in IndexedDB (fast
  and safe when the app is backgrounded). The `.aseprite` file is generated
  when a sprite leaves the device. Benchmarks: a 64 px, 3-layer, 8-frame
  sprite encodes in ~30 ms; a 256 px, 3-layer, 32-frame noise worst case in
  ~0.4 s (zlib level 1). Phase 4 should encode for Drive in a Web Worker.
- The update check reads `version.json` from `main`; it 404s quietly until the
  work is merged to `main`.
- Setup is complete: signed APKs, Google Cloud (drive.file, option C confirmed
  with rclone), GitHub token, real sync/publish tests and the Aseprite check
  all passed (see docs/SETUP_CHECKLIST.md).
- Ideas for later: encode .aseprite for sync in a Web Worker; Drive changes
  API for even less data; tags; more brush sizes.
