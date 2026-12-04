# NOTES – Kralnu Dev Lab handover

## Session 20 – 4 Dec 2026 (v0.21.0) – Linux app
Kris (on Pop!_OS) asked for a Linux release; chose Electron (bundled Chromium = the same engine the tests use) over Tauri (WebKitGTK: MediaRecorder video export and other differences).
**Done**
- `linux-app/`: Electron 45 (`main.js`: `app://lab/` privileged standard+secure scheme serving `www/` with explicit MIME types, single instance, no app menu, F11 full screen, Ctrl+Shift+I dev tools, Ctrl+R reload, links outside the lab → default browser, `will-download` → system Save dialog in Downloads (`KDL_TEST_DOWNLOADS` saves silently for tests), microphone/clipboard/fullscreen allowed and nothing else); `preload.js` exposes `window.kdlDesktop` { platform, version } only; `scripts/stage-web.mjs` (same file list as the APK; syncs `package.json` version to `version.json`); `scripts/after-pack.cjs` sandbox-aware launcher (see linux-app/README.md); electron-builder → `.deb` (amd64, /opt/Kralnu Dev Lab, setuid chrome-sandbox, menu entry, Graphics) + AppImage (x86_64).
- `shared/lab.js`: `KDL.DESKTOP` / `KDL.APP`; apps skip the service worker, check GitHub Releases (Linux looks for an .AppImage/.deb asset), "Get latest version" opens Releases, install help says "Linux app".
- `.github/workflows/android-release.yml` → `app-release.yml` "App releases (Android + Linux)": jobs `android` (unchanged build), `linux` (build, then with `apparmor_restrict_unprivileged_userns=1`: `tests/smoke.cjs` via Playwright's Electron driver on the packed app, the AppImage starts and stays up, the installed .deb starts from `kralnu-dev-lab` with a setuid sandbox), `publish` (needs both; creates the release with APK + .deb + AppImage, or adds missing files to an existing release, never replaces).
- Electron, electron-builder and Playwright are not installable in the Claude workspace (no network for npm), so the Linux app is built and tested only on GitHub Actions; no package-lock yet (npm install resolves ^45.3 / ^26 / ^1.50 at build time).

### v0.21.1 (same session)
- v0.21.0 was released by the workflow, but its publish step attached the test screenshots (merge-multiple downloaded every artifact; now only `android` and `linux`), and the installed .deb ran with `--no-sandbox`: electron-builder's postinst points its AppArmor profile at `/opt/Kralnu Dev Lab/kralnu-dev-lab`, which is our launcher, and chmods chrome-sandbox 0755 (its `unshare` test runs as root, so it passes). Fix: own `deb.afterInstall` (`scripts/deb-after-install.sh`, electron-builder's steps + a profile for `kralnu-dev-lab.bin`) and `deb.afterRemove` (removes the profile); the launcher skips `--no-sandbox` when that profile is there and AppArmor is on. CI now fails if the installed app runs without its sandbox, and checks removal. The Claude session can't edit or delete GitHub releases, so the 8 .png files on the v0.21.0 release must be deleted by hand (or ignored).

## Session 19d – 4 Dec 2026 (v0.20.1) – Studio Art colour wheel
Kris asked for Studio Art's colour picker to have the same setup as Pixel Art's, with saturation, hue and brightness sliders.
**Done**
- `studio-art/js/color.js` rewritten after Pixel Art's `ui/colorWheel.ts` + `paletteTools.pickColor`: old/new colour + hex on top; a hue/saturation wheel (red at the top, clockwise, saturation outwards, disc drawn at the current brightness, rendered at 200 px and scaled) beside Brightness, Hue and Saturation sliders (tracks drawn from the current colour, live values); recent colours as dots on the wheel (tap to start from one); Recent and Swatches below; arrow keys on the wheel. Picking on the wheel when brightness is ~0 brings it back to full so the pick is visible.
- Fixed while testing: the wheel canvas stayed at the default 300×150 when its size happened to be 300 (only the width was checked), and the shared `input[type=range]{width:50%}` squeezed the sliders; the old picker also printed "null" when there were no recent colours.
- e2e.cjs colour step rewritten (hex → sliders follow; sliders set #00ff00 / #008000; wheel top = red, middle = white; tapping a recent dot uses it).

## Session 19c – 4 Dec 2026 (v0.20.0) – Android app merged into main, one version line
Kris's phone runs the **Android app** (APK, GitHub Releases), not the website. The APK work (sessions on 1 Dec, branch `claude/new-session-jrolb2`, releases v0.19.0–v0.19.3) was never merged into `main`, and today's website releases reused 0.19.0/0.19.1. Merged that branch into `main` and numbered the combined release **v0.20.0** (above the APK's v0.19.3 so it installs over it). The two "Session 19" entries below were released on the website as 0.19.0/0.19.1 and are part of 0.20.0. From now on: one version line for web and APK; a version.json bump on `main` builds and releases the APK (`.github/workflows/android-release.yml`).

## Session 19b – 4 Dec 2026 (v0.19.1) – updates arrive properly
Kris merged v0.19.0 but his device kept showing the old version (the offline copy).
**Done**
- `sw.js` install fetches every file with `cache: 'reload'`, so a new version never fills its offline copy with files from the browser's HTTP cache (GitHub Pages serves `max-age=600`); this could leave a "new" version running old files.
- `KDL.registerSW` registers with `updateViaCache: 'none'`, checks for a new sw.js on every start (`reg.update()`), and when a new version takes over an open page (`controllerchange` after an earlier controller) shows "The Dev Lab has been updated. Reload to use the new version" (skipped if the page's own new-version banner is up). `KDL.beforeReload` holds save functions run before that reload (Studio Art saves the painting).
- Checked in Chromium with a server sending `max-age=600`: install caches all 203 files; publishing a new sw.js → the new install re-fetches with `no-cache`, the open page shows the banner, Reload brings in the new version, no console errors. Unit tests all tools unchanged; Studio Art e2e 19/19 + 19/19, Sound Lab 14/14.
- Pixel Art registers its own worker (`pixel-art/source/src/main.ts`), so it gets the fresh-file install but not the banner.
**Known**
- `tileset-creator/tests/e2e.cjs` is flaky here: "import a Pixel Art sprite" sometimes fails and three later steps fail with it. It fails the same way on the 1 Dec version (99c9c33), so it isn't from v0.19; reruns pass 18/18. Not fixed yet.
- Devices still on v0.19.0 or older get this fix the old way (reopen the app, or More → Get Latest Version) once; after that, updates announce themselves.

## Session 19 – 4 Dec 2026 (v0.19.0) – Studio Art pro tools
Kris asked for different lasso types, an animation file type, more brush presets, background presets, a perspective line tool, and anything else that makes it a stand-out art app.

**Done**
- **Selections** (`painter.js`, `editor.js`): six types in the options bar: Rectangle, Ellipse (Shift = circle), Lasso, Polygon (tap corners; tap the first corner, double-tap, Enter or ✓ Close shape; Esc cancels; the mouse previews the next edge), 🪄 Magic wand (`model.floodRegion`, connected) and 🎯 Same colour (`model.colourRegion`, everywhere), with Tolerance (sheet, 0–160) and Everything / This layer. New / ＋ / − / ∩ combine with the current selection (`setSelection(polys, op)`, `setSelectionMask(mask, op)`). Selections are now masks with an `outline` Path2D for the ants (`maskOutline`: pixel edges joined into runs; polygon selections keep their polygons). ◌ Edges: Feather (blurred mask, soft painting/fills/moves at the edge), Grow / Shrink (blur + threshold, ≈ n px). Moving a wand/combined selection moves its mask with the pixels. Dragging inside any selection moves it; a tap inside re-picks with the wand or starts a new polygon.
- **Brushes** (`model.BRUSHES` 10 → 34, `BRUSH_CATS`): Sketch (pencil, fine lead, charcoal, crayon, soft pastel), Ink (ink pen, fineliner, comic G-pen with `minSize`, brush pen, marker, calligraphy), Paint (paint, airbrush, oil bristles, gouache, watercolour, wash, smudge, blender), Texture (spray can, stipple, splatter, hatching, grain shader, fur and hair), Nature & FX (leaves, grass, clouds, stars and sparkles, soft glow, neon tube), Erasers (+ rough eraser). Engine: shaped stamps (`SHAPES`: square, dots, splat, leaf, blade, bristle, hatch, cloud, star, glow), `scatter`, `count`, `sizeJitter`, `angleJitter`, `follow` (turn with the stroke), fixed `angle`, `colorJitter` (quantised so sprites cache), mirrored directions in symmetry, `glow` (stroke laid with `lighter`; neon stamps blend with `lighten` so cores stay white-hot), `wet` (watercolour: the stroke pools into a flat wash and a blurred-difference band darkens the rim; done in JS on the changed area). Old brushes take the old code path unchanged (`fancy` check), so existing strokes are pixel-identical. Brush list is grouped with headings and jump chips (no shotgun grid); new settings sliders: Scatter, Size / Turn / Colour wobble. Renamed to avoid label clashes in tests: "Fine lead", "Spray can".
- **Backgrounds** (`js/backgrounds.js`): 20 presets in 3 groups (textured papers, skies and gradients, guides and templates: lined, graph, dots, isometric, comic 6/4 panels, manga trim/bleed/safe, storyboard 16:9 frames with note lines, screen tone, cinema bars). Drawn procedurally at full size, scaled to the painting, onto a locked `Background – <name>` layer at the bottom (replaces an earlier preset layer; undoable); so PSD, Storyboard, Pixel Art and exports all see it with no format change. Menu → Paper and background, and on the New painting screen (`settings.newBg` handoff picked up when the editor opens).
- **Perspective** (`js/assist.js` maths, editor overlay): 1-point, 2-point, 3-point, isometric (Menu → Guides and checks). Rays fan from each vanishing point across the painting, red horizon, grid lines; strokes lock onto the guide line they head along after 12 screen px (`chooseLine` + `projectToLine`), and the Line shape snaps too. Options bar: 📏 snapping on/off, ✥ Move points (drag handles, even off the painting; ⤢ Show all zooms out to fit them; faint rays beyond the painting while moving). Saved as `doc.persp`.
- **Animation** (`js/animation.js`): Menu → Animation; every layer is a frame (bottom first), bottom/top layer can stay on every frame. Timeline strip above the options bar (thumbnails, ×n hold badges, ▶, ＋, ⚙️); tap a frame to draw on it, again for copy / hold ×1–12 / move / delete. Onion skins (0–3 each side, red before, green after, strength) are tinted copies drawn under the frame being painted (`painter.setOnion`); other frames are hidden through `painter.animHide`. Playback pre-draws frames (≤ 1280 px) at 4–30 fps (any 1–60 in files), loop / ping-pong / once. Exports: animated GIF (own encoder `formats.writeGIF`: median-cut palette from sampled pixels, optional 4×4 ordered dither, transparency when see-through, delays in hundredths with the rounding carried, NETSCAPE loop unless "once"), sprite sheet zip (PNG + JSON with positions and durations + README with Godot steps), frames as PNGs zip, video (MediaRecorder via the timelapse recorder, now with per-frame `durations` and `holdEnd`; short loops repeat to ≥ 3 s). Saved as `doc.anim`. Keys: , . previous/next frame, P play.
- **Extras**: Filters (Menu → Adjust colours and filters): blur, sharpen (unsharp), noise, posterise, pixelate, invert, live preview, inside the selection, respects "paint inside", one undo step. Text (Menu → Add a picture or text → Text, or T): 6 system font styles, size, bold/italic, alignment, outline; lands on a new layer as a floating picture (transform handles); Cancel removes the layer. QuickLine: hold still ~0.65 s at the end of a stroke and it becomes a straight line (keep holding and move to aim it); Settings → Hold to straighten turns it off.
- **Alpha lock** (asked for after the first push): it already existed as "Paint inside" (`layer.alphaLock`); renamed to ◩ Alpha lock in Layers and the layer list, plus a toggle in the options bar for Brush and Fill & shapes (shows "on"), the `/` key, undoable (`toggleAlphaLock`; the bar follows undo via `syncAlphaChip`). Brushes, bucket, shapes, gradients, smudge and filters stay inside; the eraser still rubs out. e2e-phase4 +1 (19/19); `e2e.cjs` chip selectors updated ("Lock" now matched exactly).
- **Safari**: canvas `filter` isn't supported there, so blur goes through `blurRegion` (canvas filter when available, else `model.blurRGBA`: three box passes, premultiplied, 8-bit buffers). Feather, grow/shrink, blur/sharpen filters and wet edges all work both ways (tested by forcing the JS path).
- Fixed while testing: placing text, or Ctrl+V while another tool was on, landed the floating picture at once (switching tools finishes floats) – the tool now switches first.
- Tests: unit 35/35 (+6: wand regions and the unchanged bucket, blur, perspective maths, animation timing/GIF delays/onion/sheet grid, GIF structure, persp/anim saving and file round trip + brush groups); `e2e.cjs` 19/19, `e2e-phase2.cjs` 16/16 (Adjust colours is now inside "Adjust colours and filters"), `e2e-phase3.cjs` 15/15; new `e2e-phase4.cjs` 19/19 (background on New, ellipse/polygon/add/subtract/intersect, wand/same colour/grow/feather/moving a wand selection, grouped brush list + every brush paints, wet rim/glow/grass direction/rough eraser, background replace + undo, perspective stroke and line snapping + moving a point, QuickLine, filters incl. pixelate inside a selection, text Done/Cancel, animation frames/onion/hold/play, GIF read with Pillow (3 frames, 130/370/130 ms, background on every frame, loops), sprite sheet + JSON, frames zip, video, reload + file keep persp/anim, animation off, phone fit, the no-canvas-filter path, no console errors).

**Stubs / known limits (be honest)**
- Animation: frames are layers, so a frame can't have its own layers (no per-frame line art + colour layers); Storyboard and the layered PSD see every frame stacked; Send to Pixel Art sends the current frame only (not an animated .aseprite). GIFs use one 256-colour palette for the whole animation. Video records in real time.
- Perspective: snapping picks a guide from the first 12 px of a stroke, so curves can't be drawn while snapping is on (turn 📏 off for curves). No curvilinear (fish-eye) perspective. Vanishing points are per painting, not per layer.
- Selections: grow/shrink are approximate (blur + threshold, within a pixel or two, corners get rounded); the ants of a feathered selection show the original edge; wand on huge paintings takes a moment (A4: wand ≈ 0.07 s, outline ≈ 0.2 s, grow ≈ 0.5 s in headless Chrome; phones slower).
- Brushes are procedural stamps, not real paint simulation: watercolour has pooled wet edges but no bleeding between strokes; oil/gouache don't mix colours on the canvas (use Blender/Smudge). Colour wobble uses 8 steps per axis so sprites can be cached.
- Backgrounds are pixels on a layer (not re-drawn if the painting size changed later – sizes can't change anyway). Text is pixels once ✓ Done (not editable text afterwards). Text uses the device's own fonts, so the same style can look a little different on Android, iPhone and PC.
- The JS blur fallback (Safari) on very big paintings uses ~4 bytes a pixel × 2 extra and is slower than Chrome's.
- Still not tested on a real tablet with a pen.

**Next**
- Hub: post a news update for v0.19 on kralnugames.com and refresh the Dev Lab card (the hub is a separate repo, kralnu90.github.io – not touched this session).
- Possible later: per-frame layers for animation (frame groups), animated .aseprite to Pixel Art, curve tool, clipping-mask layers, layer masks, liquify, editable text layers.
## Session 19 – 1 Dec 2026 (v0.19.0) – Android app (APK)
**Done**
- **`android-app/`**: Capacitor 8.6.3 wrapper, app id `com.kralnugames.devlab`, name "Kralnu Dev Lab". `scripts/stage-web.mjs` copies the lab's runtime files (no `sw.js`, `source/`, tests, `.md`) into `www/` and checks `shared/lab.js` VERSION matches `version.json`; `npm run sync` then runs `cap sync android`. Bundled offline: every tool works from first launch.
- Same native plugins as Pixel Art's own APK (Filesystem, Share, Browser, App, Network, secure storage, social login with Facebook disabled in `gradle.properties`) so Pixel Art's native code paths work inside the lab app.
- APK `versionName`/`versionCode` come from `version.json` (0.19.0 → 1900). Release signing from env vars `KDL_KEYSTORE_FILE`, `KDL_KEYSTORE_PASSWORD`, `KDL_KEY_ALIAS` (CI) or `android/keystore.properties` (git-ignored). RECORD_AUDIO + MODIFY_AUDIO_SETTINGS for Sound Lab / Audio Lab recording.
- Icons and splash made from `icons/icon-512.png` by `scripts/gen-icons.py` (Pillow), adaptive background #12131A.
- **`.github/workflows/android-release.yml`**: on pushes touching `version.json`, `android-app/**` or the workflow (or by hand), builds the APK; with the signing secrets (`KDL_KEYSTORE_BASE64`, `KDL_KEYSTORE_PASSWORD`, `KDL_KEY_ALIAS`) it verifies the signature and publishes release `v<version>` with `kralnu-dev-lab-v<version>.apk`. Without them it only uploads a debug-signed `-test.apk` artifact. Never overwrites an existing release.
- **`shared/lab.js`**: `KDL.NATIVE` (Capacitor native). In the app: no service worker; update check reads the latest dev-lab GitHub Release (needs an `.apk` asset); Update / Get Latest Version open the releases page (Browser plugin); `isStandalone()` is true so Install buttons hide; `<a download>` with blob:/data: links (WebView ignores them) are written to the cache and sent to the share sheet. New `KDL.openExternal`, `KDL.RELEASES_URL`.
- **Pixel Art lab build**: `build-lab.mjs` sets `KDL_LAB=1` → vite `define __DEV_LAB__` → `IN_DEV_LAB`: its native update check compares the bundled `../version.json` with the latest dev-lab release and links there (was pixel-editor's). Rebuilt; Vitest 99/99.

- **v0.19.1**: first signed release v0.19.0 published (cert SHA-256 69:8A:FC:AB…5A:5B). Its manifest had AD_ID / ADSERVICES_* / install-referrer permissions merged in from Google libraries (social login); removed with `tools:node="remove"` in `AndroidManifest.xml`.

- **v0.19.2**: Kris's Pixel 10 (Android 17) showed the launcher unstyled with every panel open and no tiles, so lab.css and lab.js didn't load. It **could not be reproduced**: Android 14/15/16 emulators pass with debug and release builds (`.github/workflows/android-smoke-test.yml`, which checks the WebView over DevTools). GitHub has no Android 17 image yet. Kralnu Pixel Labs works on the same phone, so v0.19.2 matches its setup: Capacitor's default `resolveServiceWorkerRequests`, and `crossorigin` on the launcher's stylesheet and script (Pixel Labs' Vite output uses CORS-mode loads). Added an on-screen diagnostic box (index.html) listing failed files when styles or lab.js are missing. **Unconfirmed fix: needs a check on the phone.**
- **v0.19.3 – real cause found** (thanks to the diagnostic box): the page was `https://localhost/pixel-art/` but showed the root launcher. Capacitor's html5 mode answers any folder-style path (no dot in the last segment) with the root `index.html`, so every tool opened as a broken launcher. `MainActivity.FolderIndexClient` now serves `public/<folder>/index.html` for folder paths that have one (and redirects `/tool` → `/tool/`), passing everything else to Capacitor. The v0.19.2 `crossorigin` change was reverted (not the cause); the diagnostic box stays. The smoke test now opens all six tool pages and fails on a launcher page, 4xx files, empty stylesheets or exceptions. Earlier test only checked `/`, which is why it missed this.

**Known limits**
- Not yet run on a real phone or emulator (no Android SDK in the build container): first install needs a manual check of exports/share, microphone recording and Drive sign-in. Drive sign-in in the lab app also needs an Android OAuth client for `com.kralnugames.devlab` + the release key's SHA-1.
- Very large exports (long videos) go through the bridge as base64, so they can be slow or run out of memory.
- Storyboard's "Open Sound Lab/Tileset Creator…" links open in the same view in the app (no new tabs on Android WebView); the back button returns.
- The release keystore is the only key that can sign updates: keep the backup safe.

## Session 18 – 1 Dec 2026 (v0.18.0) – Studio Art Phase 3 (out to the other tools and the world) – Studio Art complete
**Done**
- **Painting menu regrouped** (Kralnu standard): Rename, Adjust colours, 📥 Add a picture (From a file · From the lab · Reference picture), 📐 Guides and checks, 🔲 Thumbnail sheet, 🎞️ Timelapse, Paper, How to use, Delete. Symmetry moved into Guides and checks (the 🪞 pill still opens it); Fit to screen stays on the zoom pill and the 0 key.
- **From the lab** (`js/lab-io.js` `pickFromLab`, reusing `storyboard/js/sources.js`, read-only): a Pixel Art sprite (first frame) or a Tileset Creator level on a new layer. `placement()`: whole-number scale with smoothing off (crisp pixels); sprites ≈ 40% of the short side, levels fit the painting; centred.
- **Send to Pixel Art** (Export): live preview; size 16–256 on the longest side (`pixelSize`), 4–64 colours (`medianCut` over all layers, `quantize` with a weighted RGB distance), hard alpha, keep layers or flatten, paper on/off. Step-halving downscale so detail averages. Writes an `.aseprite` (`formats.writeAseprite`, zlib via `CompressionStream('deflate')`) and leaves it in `kdl:handoff:pixel-art`, or saves it as a file.
- **Pixel Art lab copy v0.7.1**: `src/app/handoff.ts` + `main.ts` read the handoff on start and on the `storage` event, ask "Open the picture?", save a new sprite and open it (web only). Rebuilt with `npm run build` (new asset hashes, `sw-files.js`). Vitest 99/99 (+3: handoff round trip, junk ignored and cleared, Studio Art's writer read by Pixel Art's reader incl. layer names/visibility/opacity, palette, cropped cels).
- **Storyboard**: Add a picture has a 🖌️ Painting tab (`sources.listPaintings` / `paintingPicture`: visible layers with opacity and blend on the paper, ≤ 1920 px, JPEG or PNG when see-through) → background or sticker (`from: 'studio-art'`).
- **Layered PSD** (`formats.writePSD`): v1, 8-bit RGB + alpha, PackBits per row, layers cropped to their pixels, Pascal + `luni` names, opacity, hidden flag, transparency-protected = paint inside, blend keys, Paper layer when there is paper, composite image. Checked with a reader in the unit test and, in e2e, with Pillow (ImageMagick also reads it).
- **Timelapse** (`js/timelapse.js`): `TimelapseRecorder` saves a JPEG (≤ 720 px, white under see-through) at most every 2 s after changes (waits while stroking/transforming/adjusting), into a new `timelapse` store (DB v2, key `[pid, n]`); over 600 frames it keeps every other one (`thinFrames`). First frame when a painting opens with none. Menu → Timelapse: play/pause, scrub, length 10 s–1 min (`timelapseFps`, 4–30 fps), Save as a video (MediaRecorder via Storyboard's `videoFormat`, loaded on demand; holds the end 2 s), delete; Settings toggle "Record a timelapse". Deleting a painting or Reset deletes its frames.
- **Thumbnail sheet**: 2×2 to 4×4 boxes with the painting's shape (`thumbFrames`), drawn on screen only, saved as `doc.thumbs`; making them also selects the boxes so paint stays inside; undoable; Remove the boxes; **Paint one big** opens a new painting with that box scaled to full size on a 50% "Thumbnail n" layer under a fresh Sketch layer (`onOpen` passed from `main.js`).
- **Guides and checks**: composition guides (thirds, golden, centre, diagonals; orange dashed, on screen only), Greyscale and Squint (CSS filter on the view canvas, a pill turns them off), flip view.
- Tests: unit 29/29 (+6: PackBits round trip, PSD read back field by field, `.aseprite` chunk layout, median cut/quantize/hard alpha/sizes, thumbnail boxes + guides + `cleanThumbs`, timelapse thinning/fps); `e2e.cjs` 19/19 and `e2e-phase2.cjs` 16/16 (menu paths updated); new `e2e-phase3.cjs` 15/15 (sprite and level crisp on exact pixels and other tools' data untouched, PSD via Pillow incl. crop box and multiply 50%, Send to Pixel Art preview sizes/colours/hard edges + `.aseprite` header + handoff, Pixel Art asks and opens a 32×24 sprite and clears the key, Storyboard picker returns the painting, timelapse records/scrubs/plays/video/delete, thumbnail boxes clip paint + paint one big + undo/remove, guides drawn on screen but not in the picture, delete removes frames, phone fit). Storyboard 39/18/15/10, Sound Lab 39, Tileset 67, Audio Lab 57 unchanged.

**Stubs / known limits (be honest)**
- PSD is export only (no PSD import); text, masks and adjustment layers don't exist in Studio Art so none are written. Only checked with Pillow and ImageMagick here, not in Photoshop/Krita/GIMP.
- Pixel Art sprites are at most 256 px a side, so big paintings lose detail; colour reduction is median cut without dithering, so gradients band. Sprites and levels come in as their first frame only (no animation).
- The Pixel Art handoff is web only and lives in the lab copy; the pixel-editor repo (APK) doesn't have it yet (drift noted in Session 6).
- Timelapse frames are only on this device (not in `.studioart.json` files, not synced); frames are snapshots every 2 s, so very quick edits between frames are skipped. Video is recorded in real time (a 30 s timelapse takes ~32 s) and the format depends on the browser (MP4 or WebM).
- Greyscale/Squint use a CSS filter on the whole view, so the selection lines are greyed/blurred too.
- Not yet tested on a real tablet with a pen.

**Next**
- Studio Art is complete (3 of 3). Possible later: PSD import, dithering for pixel art, selection add/subtract and magic wand, brush-textured shapes.
- Port the Pixel Art handoff to the pixel-editor repo, or decide that Pixel Art lives only in the lab.

## Session 17 – 1 Dec 2026 (v0.17.0) – Studio Art Phase 2 (more ways to paint)
**Done**
- **Tools regrouped to 6** (Kralnu standard): Brush, Eraser, Select, Fill & shapes (Bucket, Gradient, Line, Rectangle, Ellipse), Colour, Layers. The eyedropper moved to press-and-hold (touch/pen, 0.48 s without moving), Alt, I, and a 💧 button in the colour panel. A context **options bar** above the sliders holds each tool's modes and actions. Old `tool: 'fill'` settings open as Fill & shapes.
- **Selections** (`painter.js`): even-odd polygons → a mask canvas; rectangle (Shift = square) and lasso; strokes (via a clipped copy of the stroke buffer), smudge, the bucket (mask-weighted), gradients, shapes and adjustments stay inside; marching ants; Select all (Ctrl+A), Invert, Deselect (Ctrl+D, Esc, or a tap); Delete clears the selected pixels.
- **Transform**: drag inside a selection to lift and move it (a tap without moving deselects; fixed while testing: a tap used to lift it); ✥ Transform (Ctrl+T, also "Move layer" with no selection) shows a box with corner handles (scale about the centre), a rotate handle above the top edge (fixed while testing: the handle sat to the side), ⇋ ⇅ flips, 90°; Done/Enter/tap outside lands it (the selection moves with it), Cancel/Esc puts it back. Copy/Cut/Paste: paste goes onto a new "Pasted" layer and starts moving; cancelling a paste removes that layer.
- **Shapes and gradients**: drawn into the stroke buffer (`beginBuffer`/`drawBuffer`/`commitBuffer`) so they get the opacity cap, selection clipping, symmetry, paint-inside and a tight undo rectangle; outline width = size slider; filled or outline; 🧲 Snap / Shift (15° lines, squares, circles); linear or radial gradient from the colour to see-through.
- **Symmetry** (menu or the 🪞 pill): left–right, top–bottom, four ways; dabs are mirrored live (not for smudge), shapes/gradients mirror the buffer; dotted guide lines.
- **Brushes**: Charcoal (speckle texture from a noise tile, random dab turn and jitter), Calligraphy (flat nib at 45°, mirrored in symmetry), Smudge (carries a patch of paint and lays it down faded by the dab; works on the layer directly with the same undo). **Brush settings** (`extras.js`): hardness, flow, spacing (up to 300% for dotted lines: raised while testing, 100% never left gaps), steadying, pressure → size / flow, live preview, saved per brush, Reset.
- **Adjust colours** (`model.adjustPixels`): hue (HSL rotate), strength, brightness, contrast; live preview on the layer, inside the selection if any; Apply = one undo step; Cancel/closing restores.
- **View**: `{ zoom, x, y, rot, flip }` with `toScreen`/`toPainting`, `zoomAt`, `rotateAt`, `flipAt`, `gestureView` (two-finger pinch + move + turn about the fingers, snaps straight within ~4°, ignores turns under ~7° so pinching doesn't wobble; Settings can switch turning off); Alt + wheel turns; H flips (display only); ⟳ and ⇋ pills put it back.
- **Reference picture** (`ReferencePanel`): floats over the canvas, drag its bar, resize from its corner, tap to pick a colour; stored as `doc.ref` with the painting (not in files/exports); closing removes it.
- Tests: unit 23/23 (+7: rotated/flipped view round trips and zoom/turn/flip keep the point, gesture maths + snapping, shape snapping/points, symmetry points, colour adjustments incl. mask and alpha, brush overrides, selection boxes and transformed corners); `e2e.cjs` 19/19 (bucket now under Fill & shapes, eyedropper via I); new `e2e-phase2.cjs` 16/16 (selection clipping for strokes and bucket, invert/lasso/tap-deselect, move/scale/turn/flip/cancel/undo, copy/cut/paste, shapes + snap + gradient inside a selection, symmetry, smudge/charcoal/calligraphy measured on pixels, brush settings dotted line + reset, adjustments + cancel + undo, painting under a turned and flipped view lands under the pointer, two-finger turn, press-and-hold pick, reference picture across reload, phone; no console errors). Note for touch tests: Chrome drops a tap that comes within a few ms of the previous touch ending (simulated touches only), so the phone test waits 0.6 s.

**Stubs / known limits (be honest)**
- Selections can't be added to/subtracted from (one shape at a time, plus Invert); no magic wand or feathering; transform scales uniformly from the corners (no free stretch or perspective).
- Smudge can't spread see-through areas into paint (it only lays colour down), and is slow with very big brushes.
- Shapes are smooth round lines, not drawn with the brush texture; gradients go from one colour to see-through only.
- Colour adjustments preview on the whole layer each change: slow on A4 / 4096² paintings.
- Clipboard is only inside Studio Art (not the system clipboard).
- Not yet tested on a real tablet with a pen.

**Next (Phase 3: out to the other tools and the world)**
1. Send art to Storyboard (panel background or sticker) and Pixel Art (shrunk to a palette); bring in Pixel Art sprites and Tileset levels as layers.
2. Layered PSD export (and import); timelapse replay of a painting as a video.
3. Concept-art helpers: thumbnail grid template, value check (greyscale view).

## Session 16 – 1 Dec 2026 (v0.16.0) – Studio Art Phase 1 (painting core)
**Done**
- PR #5 (Storyboard part 3) merged; branch fast-forwarded to main.
- New tool `studio-art/` (plain ES modules; reuses the Tileset Creator's `ui.js`, `history.js` and base CSS, Audio Lab's `zip.js`). Pure core `js/model.js`: size presets (HD, tall, square, small, A4 300 dpi) and custom sizes (16–4096 px, ≤ 16 MP), a layer memory budget (`maxLayersFor`: ~72 M layer pixels, 3–30 layers), painting/layer cleaning, colour maths (hex/RGB/HSV), recent colours, 7 brush presets, `dabFor` (pressure → size/flow), `dabsAlong` (even spacing carried across segments), `smoothPoint` (steadying), `floodFill` (scanline, tolerance, see-through areas match each other, grows 1 px under soft line edges, paints "over" so fills blend into anti-aliased edges), view maths (`fitView`, `zoomAt`, `toPainting`), the `painting` asset in/out.
- **Engine** (`js/painter.js`): one canvas per layer at full size; a cached "below the active layer" canvas plus a composite updated only in the changed rectangle; strokes are round dabs (cached radial-gradient sprites per colour/hardness/size class) into a stroke buffer laid onto the layer at the brush opacity (so one stroke never builds past it, separate strokes do); eraser = destination-out, paint inside = source-atop; pencil grain, ink taper-in without pressure, pressure only from pens (mouse/touch = full); the stroke catches up to the release point (fixed while testing: steadying left a gap at the end of an outline, so fills leaked). Undo entries keep only the changed rectangle (from a GPU copy of the layer taken at stroke start). Fill, eyedropper (all layers or one), clear, place a picture, merge down, flatten (any scale, with or without paper).
- **Editor** (`js/editor.js`): canvas view with zoom (wheel at the pointer, pinch, + / −), pan (two fingers, Space + drag, middle button), fit (tap the zoom %, 0), brush outline under mouse/pen; toolbar Brush (tap again for the brush list with live stroke previews) / Eraser (hard or soft) / Fill / Pick / Colour / Layers; size (cube-root slider, 1–500 px) and opacity sliders, remembered per brush; Alt = eyedropper; two-finger tap = undo; keys B E G I [ ] 0 Space Ctrl+Z/Shift+Z/Y Ctrl+S. Hidden or locked layers say so instead of painting. Autosave 1.2 s after changes, only re-encoding changed layers, plus a JPEG thumbnail; saved on hide/leave.
- **Colour** (`js/color.js`): strength/lightness square, colour bar (both draggable and keyboard-operable), hex box, before/after compare (tap to go back), recent colours, 16 swatches.
- **Layers** (`js/layers.js`): docked on wide screens (≥ 1000 px; Layers button hides/shows it), a sheet on phones; thumbnails, 👁, tap = paint on it / tap again = rename, opacity, blend (normal, multiply, screen, overlay, soft light, colour dodge, colour, luminosity), lock, paint inside, up/down, duplicate, merge down, clear, add a picture as a layer, delete (asks if it has paint). Every layer change is undoable (snapshots of the layer list; canvases are kept while the painting is open).
- Home per the Kralnu standard; New (presets, custom size, 6 papers or see-through); Import (pictures become a painting of their size with the picture under an empty Sketch layer; `.studioart.json` files). Export: PNG/JPG at ¼, ½, full or 2×, with or without paper; layers as PNGs (zip + README with layer settings); Studio Art file. Settings: pen pressure, extra steadying, two-finger tap undo, brush outline, fill looks at every layer, reset.
- Lab: launcher tile ready, `sw.js` `STUDIO_ART` list (unit test enforces it), lab Reset deletes `kralnu-studio-art`, own manifest + generated palette icon, `shared/ASSET-FORMAT.md` documents `painting`.
- Tests: unit 16/16 (`studio-art/tests/unit.test.mjs`), e2e 19/19 (`studio-art/tests/e2e.cjs`: brushes incl. pressure widths, marker opacity cap and build-up, eraser, airbrush softness; sliders and per-brush memory; colour picker; eyedropper; fill inside line art on another layer incl. tucking under the line edge; every layer control; undo/redo incl. two-finger tap; wheel zoom about the pointer, Space pan, fit; autosave + reload pixels; PNG size, JPG at ½, layers zip, file round trip; see-through paper + undo; picture imports; launcher; phone with touch painting and pinch; no console errors).

**Stubs / known limits (be honest)**
- No selections, transform (move/scale/rotate), smudge/blend brush, textured brushes, shapes, gradients, symmetry or colour adjustments yet (part 2).
- No canvas rotation; no brush settings editor (each preset has fixed hardness/flow/spacing; size and opacity are adjustable).
- Undo history lasts while the painting is open; big paintings (A4, 4096²) use a lot of memory (hence the layer budget) and save more slowly.
- Pressure works with pens/styluses that report it (Apple Pencil, S Pen, Wacom in Chrome); fingers and mice paint at full pressure.
- Not yet tested on a real phone/tablet with a stylus (latency, palm touches: a palm landing with the pen counts as a second touch only if both are touch).

**Next (Phase 2: more ways to paint)**
1. Selection (rectangle, lasso) with move/scale/rotate/flip, copy/paste; smudge/blend brush and textured brushes; brush settings.
2. Shapes and lines (with snapping), gradients, symmetry (mirror), colour adjustments (hue/saturation/brightness, curves), canvas rotation.
3. A reference image panel (pinned picture you can pick colours from).
**Phase 3:** send art to Storyboard (as a backdrop/sticker) and Pixel Art (downscaled to a palette), bring in sprites/levels, layered PSD export, timelapse replay video.

## Session 15 – 1 Dec 2026 (v0.15.0) – Storyboard Phase 3 (choices, video, game cutscene) – Storyboard complete
**Done**
- PR #4 (Storyboard parts 1–2) merged; branch fast-forwarded to main.
- **Story choices** (`model.js`): `panel.choices` (≤ 4: label + target panel id) and `panel.next` ('' next panel / panel id / 'end'); `fixLinks` drops links to missing panels (on load and when a panel is deleted, with a toast; undo restores); `copyPanels` re-points links when a board is duplicated; panel ids are now kept in storyboard files. `routeFrom(board, start, picks, { auto })` gives the panels one play-through visits (stops at an unanswered choice; capped at 400 panels so loops can't run forever), `routeBoard` makes a board of just those panels so all timing/mixing/sound code works unchanged; `unreachable`, `flowText`, `lineTimes`.
- **Panel view**: 🔀 What happens next card (After this panel: next / go to panel N / The end; choices with text and target; the jump is disabled while there are choices). **Board**: cards show 🔀 / ↪ / ⏹ where a panel leads and "⚠ Not reached" for panels nothing leads to.
- **Play** (rewritten on routes; frame drawing moved to `js/animatic.js`, shared with the video): stops at a choice and asks ("What happens next?", keys 1–4 or tap), rebuilds the route and carries on into the chosen panel with its sounds; ⏭ on a choice panel goes to the question; playing again from the end asks again; counter shows the real panel number.
- **🎞️ Video** (`js/video.js`): MediaRecorder on a 720p canvas + a MediaStreamDestination for the sounds/music (a silent source keeps the audio track the full length), real time, progress bar, Cancel; subtitles/scene cards/action burnt in (`drawCaptions`, Dialogue / + Action / Off). Format: H.264 MP4 when the browser offers it, else WebM (VP9/VP8 + Opus); a plain "video/mp4" (VP9-in-MP4 in Chromium) only as a last resort. Branching boards record along the first choice (said in the sheet). Checked with ffprobe in this session: h264 1280×720 + opus, full-length audio, frames show the panels and subtitles.
- **🎮 Game cutscene** (`js/cutscene.js`): zip with `cutscene.json` (`kdl-cutscene` v1: panels with picture, duration, scene, shot, camera move + zoom, transition type/time, dialogue with start/end/colour, sound cues with file/at/volume, choices as indices, next index or −1; cast; music), flattened panel PNGs, each sound once, `godot/cutscene_player.gd` (Godot 4 Control: TextureRects with the same eased camera maths, cross-fade / fade from black, scene title, BBCode subtitles in cast colours, sound cues, looping music with fade-out, choice buttons, `finished` and `choice_made` signals, ui_accept skips a panel, ui_cancel skips the cutscene), README.txt (Godot steps + how other engines read the JSON). Documented in `shared/ASSET-FORMAT.md`.
- Print and script show the flow (🔀 / >>). Export sheet: print + Video, Game cutscene, Contact sheet, Panels/script/sounds, Storyboard file.
- Tests: unit 39/39 (+9: routes incl. jumps/end/loop cap, choices with picks/auto, unreachable, cleaning/fixLinks, copyPanels, flow text + line times matching lineAt, file keeps ids/links, cutscene data incl. indices/dedup/colours/clamped cues, Godot script reads every key and shares the camera constants, tabs-only indentation); `e2e.cjs` 18/18, `e2e-phase2.cjs` 15/15, new `e2e-phase3.cjs` 10/10 (choice editing, board flow + not-reached, Play asks/follows/ends/re-asks, delete + undo of a target, print/script flow, real video file at 1280×720 with an audio track + cancel, cutscene zip contents, file round trip, phone, no console errors).

**Stubs / known limits (be honest)**
- **The Godot player script has not been run in Godot.** Downloading Godot was blocked by this session's permission rules earlier, and installing a GDScript syntax checker (gdtoolkit) was also blocked this session, so it is written carefully against Godot 4's API and checked only by unit tests on its text. Please open it in Godot 4.2+ and report any errors.
- Video is recorded in real time (a 1-minute board takes a minute) and needs the tab to stay open; it follows the first choice of a branching board. H.264+Opus MP4 (what Chromium makes) plays in browsers, VLC and most editors but not in every iPhone app; Safari records H.264+AAC.
- Cutscene pictures are flattened, so animated stickers are still in the export (first frame); camera moves, fades, subtitles and sounds are recreated by the player.
- Choice text is not checked for being empty (an empty label shows "Choice N" in Play).
- Not yet tested on a real phone (choices, video recording on iPhone Safari).

**Next (ideas, not promised)**
- Verify the Godot player in Godot 4.2+ and fix what it flags; a Godot demo scene.
- Animated stickers in the cutscene export (sprite sheets + frame times).
- Hub news posts for Tileset Creator, Sound Lab and Storyboard; Studio Art is the last tool still "Coming soon".

## Session 14 – 1 Dec 2026 (v0.14.0) – Storyboard Phase 2 (bring in the other tools)
**Done**
- **Reading other tools** (`js/sources.js`, read-only): opens another tool's IndexedDB only if it already exists (an `onupgradeneeded` means it didn't: the open is aborted, so nothing is ever created; tested with `indexedDB.databases()`). Sound Lab sounds are rendered to WAV with Sound Lab's own `normalizeSound` + `soundToWav`; Audio Lab samples (`kdl-audio-lab` / `samples`, the `blob`) are copied; audio files are kept as they are (duration via `decodeAudioData`). Pixel Art sprites via the Tileset Creator's `pixelart.js` + `compositeSpriteFrame` (all frames side by side, frame times kept); Tileset Creator levels via its `normalizeProject` + `TileSheet` + `renderMap`. Everything is copied into the board.
- **Model**: `panel.sounds` (≤ 4: ref, `at` 0–30 s in 0.1 s, −30…+6 dB), `panel.stickers` (≤ 12: picture/strip, frames + times, pixel flag, centre x/y, width, rotation, flip, source), `panel.scene`, `board.cast` (≤ 24, unique names, 8 colours), `board.music` (ref, volume, fade out). `stickerFrame`, `castColor`, `renameSpeaker`, `soundEvents` / `soundsFrom` (what to start after a seek, part-way into sounds already playing), `musicLevel`. Storage, cloning (duplicate panel / board) and the `storyboard` file carry all of it (audio and sticker pictures as data URLs).
- **Stickers**: panel → 🖼️ Stickers → Add: 🎨 Pixel Art (animated: all frames, or the first frame), 🧱 Level (pick a level → as the background, fill/fit, or as a sticker), 📂 picture file. New stickers start about 40 % of the panel's height (pixel art at a whole-number scale). New 🖐️ Move tool (V): tap to pick, drag to move, round handle to resize; bar: smaller, bigger, flip, turn 15°, front, back, copy, delete (or the Delete key); every change is one undo step in the panel's undo. Stickers draw on their own layer between the picture and the drawing, in thumbnails, Play, print, the contact sheet and the PNGs. Animated sprites animate in Play.
- **Sounds**: panel → 🔊 Sounds → Add (Sound Lab / Audio Lab / File tabs, ▶ to listen first), each with "at" seconds and a volume slider, remove with Undo. Board menu → 🎵 Music: choose, listen, volume, fade out, change, remove. **Play** (`js/audio.js`) decodes everything, schedules panel sounds and the looping music with Web Audio, uses the audio clock while sound is on (pictures and sound stay together), reschedules on seek/skip, stops on pause, 🔊 mute button (M, remembered). Settings: music volume and sounds volume (separate, per the Kralnu standard).
- **Cast and scenes**: board menu → 👥 Cast (add, "add everyone who speaks", tap a colour to change it, rename = renamed in every line, remove). Cast names come first in the dialogue suggestions; the "who" box shows the colour; subtitles show the name in it. 🎬 Scene heading field per panel: headings divide the board grid, print as headings, appear in the script, and show as a title card for the first 2.5 s in Play.
- Exports: script text lists cast, music, scenes and sounds; print lists sounds per panel and the music; the zip is now "Panels, script, sounds" (each sound once, under `sounds/`).
- Tests: unit 30/30 (+9: stickers, frames, sounds/music cleaning, cast, rename, clone, sound timing after a seek, music fade, file round trip with everything); `e2e.cjs` 18/18 (one menu label updated); new `e2e-phase2.cjs` 15/15 (seeds Sound Lab and Tileset Creator with their own code and Pixel Art/Audio Lab with their database layout; empty states create no databases; sticker crispness, Move with mouse and touch, undo; level background pixels; sounds from all three places; cast rename; music; Play schedules 3 sources on the audio clock, sprite frames change, mute/pause; file round trip and re-import plays; zip contents; other tools' data untouched; phone; no console errors).

**Stubs / known limits (be honest)**
- Sounds and pictures are copies: changing the original in Sound Lab / Pixel Art later doesn't update the board (said in the pickers).
- Sounds start at a time inside their panel and play to their end (no trimming or fades per sound); a sound can't start in one panel and be set from another.
- No pinch-to-resize for stickers (use the handle or −/+), rotation in 15° steps, no sticker opacity.
- A level used as a sticker is drawn at 1 tile pixel = 1 picture pixel; very big levels make big pictures (fine for storyboards, heavy for 256×256-tile maps).
- Storyboard files with sounds get large (audio is stored as WAV/base64).
- Not yet tested on a real phone (audio unlock on iPhone happens on the Play tap; touch sticker dragging).

**Next (Phase 3: out to games and video)**
1. Video export of the animatic with sound (WebM via MediaRecorder; MP4 where the browser supports it).
2. A cutscene file for game engines: JSON (+ a small Godot player script) with panels, timing, dialogue, cast colours and sound cues.
3. Simple branching: a panel can end with choices that jump to other panels; Play lets you pick.

## Session 13 – 1 Dec 2026 (v0.13.0) – Storyboard Phase 1 (panels, sketching, animatic)
**Done**
- PR #3 (Sound Lab part 3) merged; branch fast-forwarded to main.
- New tool `storyboard/` (plain ES modules, no build; reuses the Tileset Creator's `ui.js`, `history.js` and base CSS, and Audio Lab's `zip.js`). Pure core `js/model.js`: boards (4 screen shapes, pictures stored at 960×540 / 800×600 / 720×720 / 540×960), panels (drawing + picture layers as PNG Blobs, paper colour, shot type, camera move, 0.5–30 s, transition, action, dialogue lines, notes, template prompt), cleaning/normalising, move/insert/remove, timeline, `panelAt`, eased camera moves (zoom/pan to 1.18×, shake; pans never show an edge: tested), transitions (`mixAt`: cut / cross-fade / fade from black; the first panel fades in), subtitle timing by line length, reading-time hint (~15 characters/s + 1 s), 4 starters (Blank, Cutscene 6 panels, Game intro 4, Comic strip 4 square) with prompts, `storyboard` asset in/out (layers as data URLs; prompts not exported).
- Browser: `storage.js` (IndexedDB `kralnu-storyboard`: `boards` + `meta` with a small JPEG cover), `render.js` (cached ImageBitmaps, panel drawing, camera frames, cover, fitting imported pictures: cover/contain, pixel art kept sharp, refit on shape change), `sketch.js` (paper/picture + onion skin + ink + live canvases; smoothed strokes with coalesced events, pen pressure, see-through marker without overlap darkening, eraser; a second finger cancels the stroke; undo entries hold only the changed rectangle), `board.js` (board grid + panel view), `play.js` (animatic), `export.js`, `home.js`, `menus.js`, `main.js`.
- **Board**: cards with number, thumbnail, shot/time/camera, action or first line (or the prompt, dim); ＋ Add panel; ⋯ play from here / duplicate / add after / move earlier/later / delete; drag to reorder (mouse straight away, touch after a 0.38 s press, edge auto-scroll); undo/redo for add, duplicate, move, delete and shape changes; board menu: rename, screen shape (pictures redrawn to fit, undoable), play, how to use, delete.
- **Panel view**: big drawing area (fits the screen, tall boards too), tools Pen / Marker / Eraser / Colour (12 colours + any colour, 6 sizes) / Undo / Redo (per panel, kept while the board is open), keys P M E [ ] Ctrl+Z; details: shot, camera, time −/+ 0.5, transition, action, dialogue (speaker suggestions from the board, the next line suggests the other speaker), "these lines need about N s → Use N s", notes; ⋯ add/replace/remove picture (fill or show all), paper colour (or all panels), onion skin, clear drawing, play from here, duplicate, add after, delete. Fixed while testing: tapping the drawing didn't leave a text box (preventDefault stops focus moving), so shortcut keys typed into the dialogue.
- **Play**: full-screen animatic with camera moves, cross-fades / fade from black, dialogue subtitles (Settings: dialogue / + action / off), tap to pause, ⏮ (start of panel, then previous) ⏭, scrub bar, Space / arrows / Esc, full screen. Fixed while testing: the scrub bar stopped following playback once it had been touched.
- **Export**: print / Save as PDF (2/4/6 panels a page, A4, text on/off; print CSS shows only the print pages; fixed while testing: wide images pushed the right column off the page, number badges didn't print), contact sheet PNG, every panel as PNG + `script.txt` (zip), editable `.storyboard.json`. **Import**: storyboard files, or pictures → a new board with one panel each in natural name order.
- Home per the Kralnu standard (Continue with cover, New, Import, Settings, More, Install, version), board cards with ⋯ rename / duplicate / download file / delete. Settings: shape and time for new boards, pen pressure, onion skin, subtitles, reset (this tool only).
- Lab: launcher tile ready, `sw.js` `STORYBOARD` list (unit test enforces it), lab Reset deletes `kralnu-storyboard`, own manifest + generated icon. `shared/ASSET-FORMAT.md` documents the `storyboard` shape.
- Tests: unit 21/21 (`storyboard/tests/unit.test.mjs`), e2e 18/18 (`storyboard/tests/e2e.cjs`: drawing incl. undo/marker alpha/colour, details, onion skin, pictures, board editing + drag + undo, animatic incl. subtitles/scrub/keys, exports incl. file round trip, zip contents and a real PDF from the print pages, shape change + undo, picture import order, reload, launcher, phone layout with touch drawing, pinch and long-press drag, no console errors). Sound Lab (unit 39, e2e-phase3 12), Tileset Creator (unit 67, e2e-phase3 12) and Audio Lab (unit 57) still pass.

**Stubs / known limits (be honest)**
- No sound yet: the animatic is silent (sounds from Sound Lab / Audio Lab are part 2). There is no music/SFX volume setting for that reason.
- Drawing has no zoom, no fill bucket, no shapes or text tool, and one drawing layer per panel.
- Undo for drawing lasts while the board is open (it is not saved); text boxes use the browser's own undo.
- Changing the screen shape fits the old pictures inside the new shape (letterboxed), it does not crop or stretch.
- No video export of the animatic yet (part 3).
- Not yet tested on a real phone or with a real stylus (pressure, long-press drag on iPhone, printing from a phone).

**Next (Phase 2: bring in the other tools)**
1. Sounds per panel and a music bed from Sound Lab / Audio Lab (pick from their libraries, or import WAV); the animatic plays them, with a volume setting.
2. Pictures from Pixel Art (sprites, animation frames) and Tileset Creator (a level as a backdrop) as movable, scalable stickers on a panel.
3. A cast list (characters with colours used for their dialogue), scenes/acts to group panels.
**Phase 3:** video export of the animatic (WebM with sound), a cutscene/dialogue file for game engines (JSON + Godot), simple branching choices.

## Session 12 – 1 Dec 2026 (v0.12.0) – Sound Lab Phase 3 (simple loops) – Sound Lab complete
**Done**
- **Drums** (`generate.js` `DRUMS`): seeded kick, snare, hi-hat, clap (uses the new repeat + tremolo), tom, bass recipes, offered in the loop editor.
- **Loop core** (`js/loop.js`, pure): 8/16/32 sixteenth-note steps, 60–200 BPM, swing (every second step up to 60 % of a step later), per row: copied synth/sample source, pitch (synth pitch settings shifted / sample pitch edit), volume, mute, pattern of 0/1/2 (hit / accent, ~4.4 dB louder). `renderLoop` renders exactly one loop and wraps every tail round to the start; effects run on one pass with their whole tail folded round (= steady state for linear echo/reverb; drive is memoryless). Caught by a unit test while building: a first version processed two copies of the loop and counted echo tails twice. Templates: Chiptune beat, Four on the floor, Adventure march, Calm pulse (fresh sounds from a seed).
- **Model**: `kind: 'loop'` sounds (`newLoop`, render, duration = pattern length, storage normalisation, deep clone, `.json` round trip with sample rows as WAV, `loopPoints`, audio always included), loop WAVs carry a `smpl` loop chunk covering the whole file. `cleanSource`/`sourceToJson`/`sourceFromJson` shared by layers and loop rows.
- **Loop editor** (`js/loopeditor.js`): play/stop (loops seamlessly via `AudioBufferSourceNode.loop`; edits re-render and carry on from the same moment), playhead on the grid (follows swing), tempo field with −/+ 5, steps 8/16/32 (patterns repeat to fill), swing; grid with sticky row names (scrolls inside its card on phones), beat grouping, tap cycles off → hit → accent → off and lets you hear the row; row sheet (hear it, 🎲 new sound, 🧬 mutate, change to a drum / effect / one of your sounds, pitch, volume, mute, rename, clear, remove); add row (up to 8: drums, sound effects, your sounds; loops excluded); effects card; menu (clear all, new sounds for every row). Undo/redo + autosave. Fixed while testing: grid cells cycled from the value they were drawn with, so a second tap never reached "accent".
- **Home**: the ＋ tile is now "New" (sound effect, empty loop, or one of the 4 patterns), shown even when the library is empty; 🥁 loop cards and a Loops filter. Loops can't be used as layers or for variation sets (hidden).
- Tests: unit 39/39 (step times + swing, exact length, accents, mute, seamless wrap, echo steady state across the loop point, row pitch, pattern fitting, drums, templates, smpl loop points, `.json` round trip, normalisation, deep clone); new `e2e-phase3.cjs` 12/12 (templates, looping playback + playhead, step cycling + undo, tempo/steps/swing, rows, reverb keeps length, loop-point WAV + JSON, Audio Lab import, empty loop from your sounds, import the loop JSON, filter, reload, phone). Phase 1/2 suites (14 + 12) and other tools still pass.

**Stubs / known limits (be honest)**
- Loops are one pattern (no song mode / pattern chaining); Audio Lab is the place to arrange longer music.
- Audio Lab receives the loop as audio (seamless) but not its BPM or loop points yet (Audio Lab's import ignores `loopPoints`).
- Very long sounds in a loop overlap themselves when they wrap (by design, like a real loop).
- Not yet tested on a real phone (sticky row names, tapping small steps, audio unlock on iPhone).

**Next (ideas, not promised)**
- Teach Audio Lab's import to read `loopPoints` (BPM + loop region) from Sound Lab loops.
- Pattern chaining (A/B variations), per-step pitch for simple bass lines.
- Move the shared bits Sound Lab borrows (`ui.js`, `history.js`, base CSS from the Tileset Creator; `zip.js`, `wav.js`, the recorder worklet from Audio Lab) into `shared/`.

## Session 11 – 1 Dec 2026 (v0.11.0) – Sound Lab Phase 2 (richer sounds)
**Done**
- **Effects** (`js/fx.js`, pure DSP, so playback = export): drive (tanh soft clip), echo (feedback delay; tail until -60 dB, capped at 4 s), reverb (4 combs + 2 all-passes per side, different lengths L/R → stereo; tail grows with size), safety limiter (peak ≤ 0.99) for mixes, `mixLayers` (offsets, gains, mono + stereo → stereo).
- **Layers** (`model.js`): up to 3 extra layers per sound, each a copy of a synth or sample source with start time (0–1 s in the UI, up to 2 s stored), volume (−24…+6 dB) and on/off. `renderSound` uses the plain source path when there are no active layers/effects (old sounds unchanged, samples keep their own rate) and the full mix at 44.1 kHz otherwise; `durationSec` matches the render length exactly. Layers/effects go through storage normalisation, undo snapshots (recorded audio shared, never copied), the `.json` round trip (sample layers as 16-bit WAV) and the Audio Lab handoff (mixed `audio` included).
- **Editor**: 🧱 Layers card (add from "Make a new one" generators or "From your sounds", ▶ solo, on/off, 🧬 mutate synth layers, remove) and ✨ Effects card (switch + sliders per effect, disabled sliders when off), both remembered open/closed. Fixed during testing: effect switch labels were cut by character count, so the 🏛️ emoji (longer than the others) left the Reverb switch named " Reverb".
- **Variation sets** (`makeVariations`, Export → 🎲 Variation set): 3/5/8, subtle/medium/wild, new set, play them back to back, zip (WAVs + the shared variation-set `sfx` JSON), or add them to the library. Synths are mutated, samples get ±2 st / ±2 dB at most, layers vary too; seeded.
- **Microphone** (`js/record.js`): Home → 🎙️ Record: opens the mic at once (level meter), optional 3-2-1 countdown, up to 30 s, raw capture through Audio Lab's recorder worklet, mono mics collapsed to mono, silence before/after found (`detectSound`, −40 dB) and set as trims, preview + Keep → opens in the editor. One shared mic-open attempt (no double permission prompts).
- **Library**: ☆/★ favourites (don't reorder the list), filter All / Favourites / Synths / Samples (remembered), search box once there are more than 6 sounds. Fixed during testing: the ☆ button squeezed sound names to nothing on narrower desktop cards (cards now at least 320 px, smaller mini waveform).
- Tests: unit 31/31 (echo timing/feedback, tails, reverb stereo/decay, drive bounds, layer mixing, render length = duration, resampled sample layers, round trips, variations, silence detection); e2e 14/14 (Phase 1) and new `e2e-phase2.cjs` 12/12 (layers, effects, layered export + Audio Lab import, variation zip + library, fake-mic recording, favourites/filters, reload, phone). Other tools' suites still pass.

**Stubs / known limits (be honest)**
- Layers are copies: changing the original sound later doesn't update the layer (said in the UI).
- Samples with layers/effects export their mix in `.json`; reopening that file gives the mixed audio, not the separate parts (synths reopen fully).
- Echo/reverb make sounds a lot longer (up to ~4 s each); turn the mix or repeats down for short game sounds.
- The waveform of a sample with layers/effects still shows the trim view of the recording, not the mix.
- Microphone recording not yet tried on a real phone (iPhone Safari needs a tap before audio starts; the Record tap provides it).

**Next (Phase 3: simple loops)**
1. A step sequencer built from your sounds (4–8 rows, 8/16 steps, tempo, swing), per-row volume and pitch.
2. Seamless loop export (WAV with loop points, like Audio Lab's), loop JSON, send loops to Audio Lab.
3. A few starter loop patterns (chiptune beat, ambience pulse) made from generated sounds.

## Session 10 – 1 Dec 2026 (v0.10.0) – Sound Lab Phase 1 (sound effects)
**Done**
- PR #2 opened for Tileset Creator parts 2 and 3 (main only had part 1).
- New tool `sound-lab/` (plain ES modules, no build). Pure core: `js/params.js` (every setting: range, log/sqrt/linear slider scale, Off values, labels), `js/generate.js` (9 seeded categories: Pickup (id `coin`), Jump, Laser, Boom, Power-up, Hit, Hurt, Blip, Random; `mutate`; generators re-roll if a result would be nearly silent), `js/sample.js` (non-destructive trim → reverse → tape-style pitch → fades → gain → normalise; waveform peaks), `js/model.js` (synth / sample sounds, render, WAV via Audio Lab's `wav.js`, resample for 22 kHz, `sfx` asset in/out, Audio Lab `sample` asset in). Browser: `audio.js` (Web Audio playback at the lab preview volume, file decoding), `storage.js` (IndexedDB `kralnu-sound-lab`, meta store with tiny waveforms), `editor.js`, `home.js`, `export.js`, `menus.js`, `main.js`.
- Shared renderer `shared/sfx-render.js` gained `repeat`, `tremoloDepth`, `tremoloRate` (off by default). A checksum of the old output, taken before the change, is in the unit tests, so Audio Lab's imports can't silently change.
- UI: home per the Kralnu standard (Continue, New sound, Import, Settings, More, Install, version; library cards with ▶, mini waveform, ⋯ rename / duplicate / WAV / send to Audio Lab / delete; Export all as zip with .wav + .json per sound). Editor: waveform (tap to play, playhead), big play button, Auto-play after each change, generator grid + Mutate, wave choice, sliders in Pitch / Shape / Tone groups (remembered open/closed), Slide on/off; samples get trim handles (drag or arrow keys), pitch, volume, fades, reverse, normalise. Undo/redo for everything (one step per slider drag), autosave, Space to play.
- Export: WAV 44.1 / 22 kHz, normalise, `.json` sound file, Send to Audio Lab (`kdl:handoff:audio-lab`; Audio Lab imports it into its Library: tested end to end). Audio Lab's "Send to Sound Lab" now appears (tool marked ready) and arrives as a sample.
- Lab: launcher tile ready, `sw.js` `SOUND_LAB` list (unit test enforces it), lab Reset deletes `kralnu-sound-lab`, own manifest + icon. Reuses the Tileset Creator's `ui.js`, `history.js` and base CSS (shared look; candidates to move into `shared/` later).
- Tests: unit 20/20, e2e 14/14 (desktop + phone, Audio Lab both ways, offline, no console errors). Audio Lab unit 57/57 and e2e-phase4 19/19, Tileset Creator unit 67/67 still pass.

**Stubs / known limits (be honest)**
- No microphone recording in Sound Lab yet (record in Audio Lab and send it over, or import a file); samples are capped at 30 s.
- One sound at a time: no layering several sounds into one, no echo/reverb yet (Phase 2).
- "Simple loops" (the other half of Sound Lab's brief) is Phase 3.
- Sample pitch is a simple resample (changes length, like a tape), no time-stretch.
- Not yet tested on a real phone (check that audio starts after the first tap on iPhone).

**Next (Phase 2: richer sounds)**
1. Layers: stack up to 4 sounds (synth or sample) with offset and volume into one effect (e.g. laser + boom).
2. Effects: echo, reverb, distortion, low/high-pass sweeps; microphone recording with a countdown.
3. Variation sets (several slightly different versions in one zip, for less repetitive games) and favourites/tags in the library.
**Phase 3:** simple loops: a step sequencer built from your sounds, tempo, seamless loop export, and sending loops to Audio Lab.

## Session 9 – 1 Dec 2026 (v0.9.0) – Tileset Creator Phase 3 (objects, levels, transitions, Godot) – complete
**Done**
- **Levels**: `p.levels` + `p.level`, `p.map` always the open level (re-linked by `normalizeProject`; old single-`map` projects and 0.7/0.8 project files load as one level). Add / duplicate / rename / reorder / delete in the Levels sheet (tap the map name, or ☰ → Levels). Tile usage and tile removal/reordering cover every level; structural undo snapshots every level; undo history is cleared on a level switch (honest limit, said in the UI).
- **Objects** (`map.objects`, map pixels): 📍 Objects tool (key O), type chips Spawn / Enemy / Item / Door / Sign (gets a `text` property) / Area, 🧲 snap (points to cell centres, boxes to the grid). Tap = point (box types: one-tile box), drag = box, drag an object to move, white corner to resize, tap the selected one again or ✏️ to edit name, built-in or custom type, x/y/w/h and typed properties; Delete/Del; own cheap undo entries. Drawn as coloured dots with icons / tinted boxes; labels only when zoomed in or selected (they overlapped on phones). Resize Map shifts objects with the anchor. ☰ → Show objects.
- **Terrain transitions**: `terrain.base` ("Sits on" in the terrain editor, no loops offered). `paintTerrain(..., all)` now re-fits every touched neighbour with its own terrain, a terrain sitting on another counts as that terrain for the other's masks, erasing puts the base back. New starter **Sand** (on Grass) drawn with grass in the open parts. Tiled wangsets give transitions a second colour.
- **Godot 4 export** (`js/godot.js`): `godotTileSet` (atlas, physics polygons, one_way, terrain sets/peering bits, custom data layers) and `godotScene` (TileMapLayer per layer with `tile_map_data` bytes, visible/modulate, Objects with Marker2D / Area2D + RectangleShape2D, metadata, safe unique node names). In the game pack under `godot/` and as its own Export button.
- **Exports**: Tiled object layer (`objectgroup`, points, typed properties, nextobjectid); KDL tilemap `level` + `objects`; per-level file names (`<project>-<level>.*`) when there is more than one level (one level keeps the old names).
- Tests: unit 67/67 (levels, legacy loading, objects, transitions, Godot bytes/tres/tscn); `e2e.cjs` 18/18, `e2e-phase2.cjs` 15/15 (updated for 127 starter tiles / Sand), new `e2e-phase3.cjs` 12/12. Audio Lab and Pixel Art suites still pass.

**Stubs / known limits (be honest)**
- **The Godot files have not been opened in Godot.** Downloading and running the Godot binary here was blocked by the session's permission rules, so they are written from Godot's documented text formats and checked by unit/e2e tests (including decoding `tile_map_data`). Please open the export in Godot 4.3+ and report anything it complains about. Needs 4.3+ (TileMapLayer).
- Godot export leaves out tile animations and terrain transitions (the Sand terrain still works as its own terrain set).
- One object list per level (no multiple object layers); objects can't be rotated; no object templates yet.
- Undo history resets on level switch.
- Not yet tested on a real phone/tablet (objects dragging and the 7-tool toolbar especially).

**Next (ideas, not promised)**
- Verify the Godot export in Godot itself and fix whatever it flags; tile animations for Godot (re-pack frames side by side).
- Object templates (an "enemy" with default properties), polygon areas, multiple object layers.
- Send maps to the Storyboard tool when it exists; hub news post for Tileset Creator.

## Session 8 – 1 Dec 2026 (v0.8.0) – Tileset Creator Phase 2 (smarter painting)
**Done**
- **Flip / rotate**: cells now hold `tile | flags << 24` (H=1, V=2, D=4, Tiled's order: D first). `model.js` composes orientations by applying them to a 2×2 test image (no hand tables), and works out the 8 canvas transforms the same way (`FLAG_MATRIX`); `transformStamp` turns whole stamps; rotation is only offered for square tiles. Keys X / Y / Z, buttons ⇋ ⇵ ⟳ in the new tool-options strip. Every place that reads a cell (usage, collision, remapping, normalise, exports, render) goes through `tileOf` / `flagsOf`.
- **Terrains / autotiles** (`js/terrain.js`): `blob` (47 masks, corners only when both sides set) and `sides` (16). `paintTerrain` sets cells then re-fits them and their 8 neighbours; erase only removes this terrain's cells; off-map counts as connected; missing slots fall back (fewer corners → full tile → anything); variants are picked by a stable per-cell hash. Starter terrains Grass (blob) and Water (sides) are drawn by code at any tile size (`drawTerrainTile`: border on open sides, rounded outer corners, notched inner corners). New maps with starter tiles now also get both terrains (80 tiles, 8 columns).
- **Terrain UI** (`js/tileui.js`): ☰ → Terrains / the 🌿 tool: list (use, edit), New terrain, Starter terrains; editor with type (47 / 16), slot grid with mask diagrams, a tileset picker (reused TilePanel in `pickerOnly` mode) that fills the highlighted slot and jumps to the next empty one, drag a block to fill every slot in mask order, variants toggle, clear slot, delete. Terrain edits have their own cheap undo entries.
- **Tools**: now Brush, Erase, Fill, Box, **Select**, **Terrain** (Pick merged into Select: tap = pick a tile, drag = select an area; drag inside to move; Copy (as stamp → Brush), Cut, Delete, Flip; Ctrl+C/X/V, Del, Ctrl+A, Esc). **Random** (brush/box/fill pick a random non-empty cell of the stamp) and **Line** (or Shift+drag) in the options strip.
- **Animated tiles**: `tile.anim = [{ tile, ms }]`; ⋯ → Animate selected tiles / Edit animation (per-frame ms, same time for all, remove frames, live preview); the map plays them (animated tiles are left out of the chunk cache and drawn live per frame; ☰ / A toggles playback, remembered). Pixel Art import: "Animate across frames" (on by default) turns each tile position into an animation through the frames, with Pixel Art's frame times. Removing/reordering tiles remaps frames; frames of a used animation count as used.
- **Tile properties**: ⋯ → Tile properties: key/value rows, numbers and true/false typed automatically (`parseProp`), validated keys.
- **Exports**: Tiled gids with flip bits, `animation`, typed `properties`, terrains as `wangsets` (mixed / edge); KDL tilemap adds `flags` arrays only when needed; KDL tileset adds `animation`, `properties`, `terrains`. Project file carries everything. `shared/ASSET-FORMAT.md` updated.
- Tests: unit 54/54 (orientation algebra, stamps, random, regions, animation, properties, terrains incl. exact 3×3 tiles, fallbacks, exports, round trip); `e2e.cjs` 18/18 (updated for the 8-column starter layout, plus Pixel Art auto-animation); new `e2e-phase2.cjs` 15/15 (desktop + phone, no console errors).

**Stubs / known limits (be honest)**
- Collision ignores flips (a platform flipped upside down is still a platform on its top side in the collision grid).
- Terrains: one terrain per cell (no terrain-to-terrain transitions like grass-meets-sand in a single tile yet); Tiled wangsets are written but not checked inside Tiled itself.
- Select works on the current layer only; no rotate for a selection (rotate the copied stamp instead).
- Animated tiles show their first frame in exported PNGs and thumbnails (correct for engines, but the map PNG doesn't animate).
- Undo for structural edits still snapshots every layer (memory on huge maps).
- Not yet tested on a real phone/tablet.

**Next (Phase 3)**
1. Object layer: spawn points, triggers, signs with properties (Tiled object layer + JSON).
2. Native Godot 4 export (TileSet .tres with terrains + TileMap scene), and maybe LDtk.
3. Several levels per project sharing one tileset; send a map to Storyboard; terrain transitions (two terrains in one tile).

## Session 7 – 30 Nov 2026 (v0.7.0) – Tileset Creator Phase 1 (import, paint, collision, export)
**Done**
- New tool `tileset-creator/` (plain ES modules, no build step, like Audio Lab). Files: `js/model.js` (pure document model: layers, cells, stamps, fill, rect, resize with anchor, remove/move tiles with map remapping, collision grid, atlas packing, project file), `js/slice.js` (cut images into tiles with offset/gaps, skip empty, merge duplicates incl. against existing tiles, keep-sheet-layout placement, Pixel Art sprite compositing), `js/formats.js` (Tiled .tmj/.tsj, KDL `tileset`/`tilemap`), `js/starter.js` (12 code-drawn starter tiles at any size), `js/render.js` (tile sheet, chunked layer cache of 32×32 tiles, map/atlas images, thumbnails), `js/mapview.js` (canvas, pan/zoom, pinch, two/three-finger tap undo/redo, grid, collision overlay, previews), `js/tilepanel.js`, `js/importer.js`, `js/editor.js`, `js/export.js`, `js/home.js`, `js/menus.js`, `js/storage.js` (IndexedDB `kralnu-tileset-creator`), `js/pixelart.js` (reads Pixel Art's IndexedDB read-only, never creates it), `js/ui.js`, `js/history.js`.
- Home (Kralnu standard): Continue (big, last map thumbnail), New map, Open file, Settings, More (How to Use, What's New, Credits, Review, Support, Get Latest Version), Install (only when possible), version in the corner; map list with ⋯ (open, rename, duplicate, delete with confirm). New map: name, tile size (8/16/32/custom), map size presets/custom, starter tiles toggle.
- Editor: Brush / Erase / Fill / Box / Pick; multi-tile stamps (drag in the tileset, or Pick-drag on the map); "Empty" tile so Box/Fill can erase; strokes are continuous (line between pointer samples, coalesced events). Layers (add, rename, move, duplicate, clear, delete, hide, opacity, highlight current). Map size with 3×3 anchor. Tileset panel docked on wide screens (≥ 900 px), sheet + recent-tiles tray on phones; collision mode (none → solid → platform, drag to set many); tileset columns; ⋯ starter tiles / remove unused / delete selected. Undo/redo for everything that changes the map or tiles (cell diffs for strokes, snapshots for structural edits), 100 steps. Autosave ~0.7 s after a change and when the app is hidden; save indicator ✓ / • / !. Keyboard shortcuts.
- Import: image file (PNG/GIF/WebP/JPG, up to 4096²) or a Pixel Art sprite (all frames side by side; tile size guessed from the sprite's tile grid or size). Preview with grid; tile size editable while the map has no tiles; Keep sheet layout (default, pads rows so groups stay together, widens the tileset if needed) or merge mode (skip empty + duplicates); optional "also paint it on the map" (grows the map to fit).
- Export: Game pack zip (tileset PNG, map PNG, .tmj, .tsj, .tileset.json, .tilemap.json with collision grid, README), map PNG 1/2/4/8× with crop to used area, tileset PNG, Tiled zip (.tmj with embedded tileset + PNG), project file `.kdltiles` (reopened from Home → Open file as a new map). Zip writer is Audio Lab's `js/util/zip.js` (imported, not copied).
- Lab: launcher tile ready; `sw.js` caches every Tileset Creator file (`TILESET` list, checked by the unit test); lab Reset also deletes `kralnu-tileset-creator`; own manifest + icons (generated pixel tile-grid icon) so it installs on its own.
- Fixed during testing: map partly hidden under the tile dock on wide screens (the view now keeps its centre when its size changes, which also helps on rotation); a callback using the view before it existed.
- Tests: `tests/unit.test.mjs` 34/34; `tests/e2e.cjs` 18/18 (desktop + phone with touch, offline, no console errors). Audio Lab unit 57/57, Pixel Art 96/96 still pass.

**Stubs / known limits (be honest)**
- One tileset per map. Tiles can't be edited pixel by pixel here (draw them in Pixel Art and import). No flipped/rotated tiles, no autotiling, no animated tiles, no object layer yet (Phase 2/3).
- "Keep sheet layout" adds transparent padding tiles; "Remove unused tiles" deletes those too and the layout reflows.
- Changing tileset Columns reflows tiles, so multi-tile groups only line up at the sheet's original width.
- Structural undo snapshots copy every layer: very large maps (256×256 × many layers) use a lot of memory over 100 steps.
- Tiled exports were checked against the format docs and by the tests' JSON checks, not opened in Tiled or Godot yet. Please try one.
- Not yet tested on a real phone/tablet: check pinch zoom, two-finger tap undo, and the tray scrolling.
- Settings has no volume sliders because the tool makes no sounds (lab-wide volumes live in the lab's Settings).

**Next (Phase 2: smarter painting)**
1. Autotiles (blob/Wang rule sets: paint "grass" and edges/corners pick themselves), terrain brush.
2. Flip/rotate tiles in stamps, random-variation brush, line tool, selection move/copy/paste on the map.
3. Animated tiles (frames + durations, from Pixel Art animations), tile properties (custom key/values).
**Phase 3:** object layer (spawn points, triggers), native Godot TileSet/TileMap export, LDtk-style multiple levels, send maps to Storyboard.

## Session 6 – 30 Nov 2026 (v0.6.0) – Pixel Art imported
**Done**
- Imported Kralnu Pixel Labs v0.7.0 from `kralnu90/pixel-editor` (commit `7d41a68`, snapshot copy, no git history) into `pixel-art/source/` (src, tests, scripts, docs, public, Vite/TS/Capacitor config). Not copied: `android/` and `.github/` (APK build + release stay in the pixel-editor repo).
- Build: `npm run build` in `pixel-art/source` runs `scripts/build-lab.mjs` → tsc, Vite into `pixel-art/` (`index.html`, `assets/`, icons, own `manifest.json` so it installs as its own app), then writes `pixel-art/sw-files.js`. Root `sw.js` `importScripts` that list so Pixel Art works offline after the first visit. `npm run android:sync` still builds to `dist/` for Capacitor.
- Lab integration: localStorage keys moved from `kpl.*` to `kdl:pixel-art:*` (one-time migration of old keys in `settings.ts`); in-app "Reset save data" now clears only `kdl:pixel-art:*` instead of `localStorage.clear()` (which would have wiped every other tool); web secure-storage prefix `kdl:pixel-art:secure:`; "← Dev Lab" link on its home screen (web only); registers the lab service worker; APK release check skipped on the web (Get Latest Version reloads via the SW). Lab Reset (`KDL.resetAllData`) also deletes the `kralnu-pixel-labs` IndexedDB.
- `tests/lab-build.test.ts`: built files ⇄ `sw-files.js` ⇄ `index.html` stay in sync. 96/96 unit tests pass; Audio Lab unit tests 57/57. Manual Playwright smoke (phone size): launcher → Pixel Art → new sprite → editor, saves under the lab prefix, reloads offline, no console errors.

**Stubs / known limits (be honest)**
- The lab copy and the pixel-editor repo can now drift: changes made in one need porting to the other (or retire one).
- GitHub publishing on the web stores the token in localStorage (the secure-storage plugin's browser fallback); fine for a personal device, not for a shared one. Google Drive sign-in is set up for the Android app and may not work from the github.io origin.
- Lab Reset still doesn't clear Audio Lab's IndexedDB (pre-existing).
- Pixel Art is not yet using the shared asset format (`KDL.makeAsset('sprite', …)`).

**Next**
1. Decide where Pixel Art lives long-term (lab only, or keep the APK repo and port changes).
2. Export/import `sprite` assets via the shared format so Tileset Creator can use them.

## Session 5 – 30 Nov 2026 (v0.5.0) – Audio Lab Phase 4 (game audio power tools and polish) – Audio Lab complete
**Done**
- **🎮 Game view** (`views/game.js`, `engine/layers.js`): put each track in an adaptive layer (Calm / Tension / Combat by default; add, rename, reorder, remove layers) or leave it "Always on". **Live blend preview**: ▶ Play loop + an Intensity slider (or per-layer sliders / quick buttons) that set a post-fader `layer` gain node on each mixer strip, in **Stack** (layers add up, equal-power fade-ins) or **Crossfade** (one at a time) mode. Preview only: leaving the view restores full volume, nothing is saved or exported. Toolbox cards for everything below. New template **Adaptive Battle (3 layers)**: 140 BPM A minor, Pad + FM bells (Calm), pulse bass + hats (Tension), battle drums + lead (Combat).
- **Export rewritten** (`views/export.js`): What = Mix / **Stems** (per track or per group bus) / **Layer set** / **Marker regions** (each marker runs to the next, plus the loop region: a set of jingles in one go). Stems/layers: master limiter left out so they add up to the mix, every file padded to exactly the same sample length, one shared gain (from the summed mix, for peak or LUFS targets) capped so they never clip together; "All together" audition. **One `.zip`** download (own stored-ZIP writer, `util/zip.js`). Asset JSON with `kind: layers | stems | regions`, loop points, BPM and the layer blend description (documented in `shared/ASSET-FORMAT.md`).
- **Compressed export** (`util/compress.js`): Opus via the browser's WebCodecs `AudioEncoder`, wrapped in **Ogg by Audio Lab's own Ogg writer** (OpusHead/OpusTags, CRC, granule positions with exact end trimming, `LOOPSTART`/`LOOPLENGTH` tags for loops), faster than real time. Fallback: MediaRecorder (real time, browser's own container). Labelled browser-dependent in the UI.
- **Variation generator** (`views/variations.js`, `engine/gametools.js`): N (2–12) variations with pitch/volume/tone ranges, pitches spread evenly so none are near-duplicates, seeded (↻ for a new set); preview, play all, save to the Library (licence carried) or download a zip + JSON. Also from Library → sound details.
- **Ambience builder** (`views/ambience.js`): base bed + random one-shots (density per minute, volume range, stereo spread, pitch spread), length fitted to whole repeats of the bed (or crossfaded), one-shots that ring past the end wrap to the start → seamless loop. Presets Forest day / Dripping cave / Distant storm. Save to Library or WAV + loop JSON. Starter pack **v2** adds generated Bird chirp, Water drip, Distant thunder, Wood creak (installed once for existing users without re-adding deleted sounds).
- **Phone speaker check**: 📱 in the header / Game view. Mono, steep cut below ~420 Hz, mid boost, rolled-off highs, slight saturation; monitoring path only.
- **FM synth** (`instruments/fm.js`, `presets/fm.json`, 12 presets: bells, music box, electric/tine piano, marimba, vibes, FM bass, metal clang, gong, sci-fi blip, brassy lead), macros Brightness/Length/Metal/Strike/Wobble, full Advanced panel. In Add track (Arrange) and New instrument (Keys).
- **Gate effect** (`worklets/gate.js`): AudioWorklet, linked-stereo peak detection, hysteresis, hold, attack/release, range; "Closed by" meter in the editor; threshold automatable. 4 presets.
- **Take comping** (`views/comp.js`, `engine/comp.js`): ✂ Comp next to Takes in the clip inspector. Takes as rows; drag across a row to use it there, tap to use it for that section, beat snap, undo, listen. Saving renders the comp with 10 ms equal-power joins as a new take (★1, ★2…) in use; original takes untouched; the comp layout is kept for re-editing.
- **Track freeze + CPU indicator** (`engine/freeze.js`, `engine/load.js`, `views/load.js`): freeze from the track menu or the CPU panel; renders the track's clips/instrument + inserts + pan + effect automation to a hidden sample; the live strip then skips its FX and instrument (volume, mute, solo, sends stay live). Edits mark it "out of date" (🧊 badge changes, Refreeze offered). Keys shows Unfreeze. Unused freeze renders are cleaned at start-up; `.kdlaudio` exports come back unfrozen. Header **CPU pill**: estimated load + live voice count (Chrome's experimental `renderCapacity` measurement is used when present).
- **Tuner** (`views/tuner.js`, `util/pitch.js`: YIN with parabolic interpolation, median smoothing), A4 reference 432–444 Hz, reference tone. **Spectrum & waveform** (`views/scope.js`) on the master or any track (analyser taps created on demand).
- **Sound Lab handoff, Audio Lab side** (`storage/handoff.js`, new shared helper **`shared/sfx-render.js`**): import Sound Lab `sfx` .json (audio inside → imported; synth params → rendered with the shared renderer), and `kdl:handoff:audio-lab` localStorage pickup on start / visibility / storage event. Reverse "Send to Sound Lab" (`kdl:handoff:sound-lab`) is built and appears once Sound Lab is marked ready. Contract + param list in `ASSET-FORMAT.md`.
- **Interactive tutorial** (`views/tutorial.js`): coach card with 5 steps (4-bar beat → bassline with chord helper → record a sample → mix → export a loop); "Show me" sets things up and opens the right screen; steps tick off by watching the project/events; progress saved; collapsible; from ☰ menu and every Help panel. Help panel for the Game view.
- Small UX: Keys follows the track selected elsewhere; landscape phone rail fits 6 nav buttons; layer/tool layouts checked at 390 px portrait and 740×360 landscape.
- **Performance pass**: 12 tracks × 2 effects playing in headless Chromium: scheduler tick median 0.1 ms, p95 1.4 ms, UI at 60 fps. Meters/playheads stay on requestAnimationFrame; analyser taps only exist while a scope is open; frozen tracks drop instrument voices and effect nodes.
- Tests: unit **57** (adds ZIP CRC/round trip, Ogg CRC/pages/headers/end granule, resampler, YIN tuner accuracy, variation/ambience plans, layer gains, Adaptive Battle template, comping, CPU estimate, freeze copy/staleness/scheduling, SFX renderer, starter pack v2, FM presets). New `e2e-phase4.cjs` **19 steps** = the Phase 4 acceptance flow (Adaptive Battle → layer blend preview → export layer set: 3 WAVs exactly one loop long, smpl loop chunks, sum under −1 dBFS, loop JSON with the 3 layers) plus stems, batch regions, Opus/Ogg (decoded back in the browser), variations, ambience, gate + FM, freeze/refreeze/unfreeze, CPU panel, phone speaker, tuner with the fake mic, spectrum, comping, Sound Lab handoff (localStorage + file), tutorial, phone layouts, zero console errors. Phase 1–3 suites still pass (22 / 18 / 17).
- Shared edits: v0.5.0 bump (`shared/lab.js`, `version.json`, `sw.js` CACHE), What's New, every new file in `sw.js` (plus `shared/sfx-render.js`), `ASSET-FORMAT.md`, README status.

**Simplified / honest limits**
- Compressed export depends on the browser: fast and exact-length in Chrome/Edge (WebCodecs Opus); elsewhere it records in real time and the length can be a few ms off. Ogg loop points use the common LOOPSTART/LOOPLENGTH tags, which not every engine reads; WAV remains the safe choice for seamless loops.
- Stems/layers skip the master limiter (so they add up exactly); master insert effects still apply to each stem separately, so a master compressor reacts to each stem alone rather than the full mix.
- The CPU figure is an estimate from what's running (browsers don't expose audio-thread load; Chrome's experimental measurement is shown when available).
- Freeze bakes pan and effects; changing pan on a frozen track needs a refreeze. In a loop, a frozen track's reverb tail is cut at the loop end like an audio clip (the live version rings on).
- Variations change pitch by resampling, so higher variations are also slightly shorter (natural for SFX).
- The tuner wants one note at a time; chords or very noisy rooms give no reading.
- Sound Lab itself is still a placeholder: only Audio Lab's side of the handoff exists; the SFX parameter format is a draft for Sound Lab to adopt.
- The tutorial counts a step as done if your project already satisfies it (e.g. starting it on the Battle template ticks the beat step straight away).

**Known bugs**
- None known from the automated runs. Real-device checks wanted: Opus export on Android Chrome, tuner with a real instrument, CPU pill on a mid-range phone, freeze while playing.

**Next**
- Audio Lab's brief is complete. Possible follow-ups: Sound Lab (using `shared/sfx-render.js` and the handoff keys), automation lanes drawn in the arranger, time-stretching audio when the tempo changes, a Trusted Web Activity APK if a Play Store listing is ever wanted.

## Session 4 – 30 Nov 2026 (v0.4.0) – Audio Lab Phase 3 (record, mix deeper, edit)
**Done**
- **Recorder** (`views/recorder.js`, `engine/mic.js`, `worklets/recorder.js`): explains the microphone before asking; clean defaults (echo cancellation, noise suppression, auto gain all off, each a toggle); input device choice, input gain, level meter with clip light, monitoring with a headphones warning. **Quick sample**: record → auto-trim silence → normalise → name/tags → Library ("Own recording"), or "Save & edit". **Onto a track**: count-in + metronome, song playing or not; with looping on it **punches in/out on the loop region** and keeps **one take per pass** (pick the take in Arrange's inspector). Capture is sample-accurate through an AudioWorklet that timestamps blocks on the audio clock; recordings are lined up using the transport's jump log minus the round-trip latency. **Latency calibration** (6 clicks → median delay) + manual slider; Bluetooth warning. Privacy note on screen.
- **Effects** (`engine/effects.js`, `engine/reverb-ir.js`): EQ (3 knobs beginner / 5-band advanced), compressor (with gain-reduction meter), reverb (convolution with procedurally generated Room/Hall/Cave/Cathedral/Forest), tempo-synced delay (ping-pong, tone), chorus, flanger, phaser, distortion (overdrive/distortion/fuzz), bitcrusher, filter with tempo-synced wobble, tremolo/auto-pan, limiter. Every effect has presets, bypass and a schema-driven editor (beginner settings first). "Make it sound like…" chains: Underwater, Radio, Telephone, Old Cassette, Far Away, Inside a Cave, Retro Console.
- **Mixer graph** rebuilt (`engine/mixer.js`): insert FX chain per track/bus/master, post-fader **sends** to return buses (Reverb and Delay buses are created on first use), **group buses** with track output routing, master inserts before the limiter. Mixer view: FX button per strip (sends shown with ⇢), bus strips, automation button, **live loudness meter** (momentary / 3 s / integrated LUFS, AudioWorklet, BS.1770 K-weighting) with a plain-English explainer, ⤵ **Bounce** (render chosen tracks/range to a Library sample; licence carried over: CC-BY credits travel with the bounce).
- **Automation** (`engine/automation.js`, `views/automation.js`): lanes for volume, pan and any automatable effect parameter (e.g. filter cutoff) on tracks, buses and master. Tap/drag/double-tap editor, ready-made Ramp up/down and Sweep shapes over the loop region. Scheduled on the audio clock with the same look-ahead scheduler (8 ramp points per beat for smooth dB/log curves), re-anchored on loop wraps, applied in exports too. Automated controls show "auto" in the mixer.
- **Export**: "Level" option: as mixed, peak −1 dB, or loudness targets Music −15 / SFX −12 / UI −18 LUFS (measured, gain applied, then a look-ahead limiter keeps peaks ≤ −1 dBFS). Result shows measured LUFS; the asset JSON gets `loudnessLufs`.
- **Audio Editor** (`views/editor.js`, `util/dsp.js`): waveform with zoom (buttons, Ctrl+wheel, pinch), drag-select, double-tap select all; trim, cut, copy, paste, delete, silence, fade in/out (curved/straight), reverse, volume, normalise (peak or loudness target), auto-trim silence, remove DC, stereo→mono, swap channels, pitch shift, time stretch (WSOLA), change speed. **Seamless loop tool**: loop from selection, draggable loop edges, snap to zero crossings, seam crossfade, "is this loop clean?" indicator (✅/⚠️/❌), listen looped, crop to loop. **Slice** by transients (sensitivity) or even grid → drum pads (first 9 slices + a pattern that rebuilds the loop), sampler (slices on keys from C3) or Library. 30-step undo; the original is untouched until "Apply permanently" (two-tap); "Save as new sound" keeps both. Opens from Library details, clip inspector/menu, and after quick capture.
- Library hides recording takes under their own filter ("Recording takes"); edits/slices keep the source's licence.
- Tests: unit 41 checks (adds LUFS reference: full-scale 997 Hz sine = −3.01 LUFS, loudness normalisation, DSP ops, WSOLA lengths and pitch, loop crossfade turns a clicking seam clean, transient slicing, automation, IRs); `e2e-phase3.cjs` 17 steps with Chrome's fake microphone = the Phase 3 acceptance flow (record → trim + normalise → slice loop to pads → reverb send → filter sweep automation → export at −15 LUFS measured within ±0.6) plus punch-in takes, bounce, calibration, autosave of FX/buses/automation, phone screenshots. Phase 1 and 2 suites still pass.
- Fixes: an old rule hid the mixer's FX button on phones in landscape; the Record intro button text was oversized.

**Simplified / honest limits**
- Pitch shift / time stretch are WSOLA (grain-based): fine for small changes, grainy/phasey for big ones (the editor says so). Change speed is clean (resampling) but changes pitch.
- The live loudness meter's integrated value covers the last 10 minutes and restarts with ↺ LUFS. Export loudness uses the full BS.1770 gated measurement; "true peak" is approximated by sample peak.
- Reverb is convolution with generated impulse responses: good, but heavy on a phone if you put one on many tracks; the app nudges you towards the shared send.
- The insert Limiter adds 5 ms of delay on that track (the master limiter's delay is compensated in exports).
- Automation edits happen in a panel (not as lanes drawn under each track in the arranger).
- Latency calibration needs the phone speaker and a quiet room; with headphones it can't hear the clicks (it says so) and you can set the delay by hand.
- Takes from punch-in passes shorter than half the loop are dropped. "Comping" (mixing parts of different takes) is Phase 4.
- Gate effect is Phase 4 (listed but disabled in the Add effect menu).

**Known bugs**
- None known from the automated runs. Real-device checks wanted: microphone permission flow on Android Chrome, recording alignment after calibration, the loudness meter on a phone, CPU with several reverbs.

**Next (Phase 4: game audio power tools and polish)**
Stems, adaptive layers + blend preview, batch region export, variation generator, ambience builder, phone-speaker preview, Sound Lab import/handoff, FM synth, take comping, gate, track freeze, CPU indicator, tuner, spectrum analyser, interactive tutorial, OGG/Opus export, final performance pass.

## Session 3 – 30 Nov 2026 (v0.3.0) – Audio Lab Phase 2 + easier to find
**Done**
- **Install / find it:** Audio Lab has its own manifest (`audio-lab/manifest.json`) and icon (`audio-lab/icons/`), so it installs as its own "Audio Lab" app. 📲 Install button in Audio Lab's top bar (shows when the browser offers install) + "Install as an app" in the menu with Android/iPhone/PC instructions. Root manifest `orientation` changed from `portrait` to `any` (portrait lock would have stopped Audio Lab rotating once installed) and gained an Audio Lab shortcut. README has big "Open it" links and install steps. Both manifests pass Chrome's installability check (no errors).
- **New shared helper** in `shared/lab.js`: `KDL.onInstallChange(fn)`, `KDL.promptInstall()`, `KDL.canInstall()`, `KDL.isStandalone()`, `KDL.installHelp()`. Any tool can use these for its own Install button. (The launcher still has its own older install code; it could switch to these.)
- **Instruments** (`js/instruments/`): subtractive synth (2 osc: sine/triangle/saw/square/pulse/noise, octave, detune, pulse width, mix; LP/HP/BP filter with envelope + key tracking; amp & filter ADSR; LFO to pitch/filter/volume; glide; poly up to 16 voices with voice stealing, mono, legato) with chiptune mode (pulse waves + bitcrusher AudioWorklet `worklets/bitcrush.js`); drum machine (kick, snare, clap, closed/open hat with choke, low/high tom, rim, cymbal; per-pad tune/length/tone/level/pan; any pad can play a Library sample; kit styles electronic/rock/8-bit/orchestral); sampler (key zones for multi-sampling, root note, ADSR, loop start/end, one-shot or sustain, brightness filter).
- **Presets:** 38 built-in (`presets/*.json`: 29 synth incl. bass/lead/pad/pluck/keys/strings-ish/brass-ish/chiptune/FX, 5 drum kits, 4 sampler presets using starter-pack sounds). Save your own (IndexedDB `presets` store). Beginner macro knobs (synth: Brightness, Punch, Length, Space, Wobble, Retro; drums: Tune, Length, Brightness, Punch, Retro; sampler: Brightness, Attack, Length, Tune) layered on the preset (0.5 = preset sound); Advanced shows every setting.
- **Keys view** (`js/views/keys.js` + `keyboard.js`, `pianoroll.js`, `drumgrid.js`, `instrument-panel.js`): on-screen piano (multitouch, slide between keys, velocity from tap height or pen pressure, 1–4 octaves auto or set in Settings, octave buttons, three sizes), computer keys A–K/W–U, Z/X, Web MIDI (incl. sustain pedal), drum pads (A–L on a keyboard). Live recording with 0/1/2-bar count-in + metronome, loop overdub (every pass adds notes, whole take = one undo step). Step input (chords by pressing keys together, Rest, Back). Scale lock with 11 scales (out-of-scale keys greyed and snapped). Chord helper (7 diatonic chord pads, 8 preset progressions, Insert writes a 4-bar clip). Arpeggiator (up/down/up-down/random, 1/4–1/32 + triplets, 1–3 octaves, gate; beat-synced while playing, recordable). Piano roll: draw/select tools, move, resize, double-tap delete, box select, copy/paste/duplicate, nudge with arrows, velocity lane, two-finger pan + pinch zoom, Ctrl+wheel zoom, clip length. Quantise (grid incl. triplets, strength, lengths, humanise). Drum grid: 16/32/64 steps, on/off, velocity and chance modes, patterns A–D (+ "make unique"), swing, copy/clear pattern, pad sound settings.
- **Engine:** note events shared by playback and export (`engine/notes.js`, unit-tested: looping, offsets, cuts at loop end, swing, probability); `InstrumentHost` keeps one live instrument per track; transport schedules notes with the same look-ahead scheduler and supports count-in; offline export renders instruments too.
- **Arranger:** instrument tracks with icons, note/pattern clip previews, + adds an empty clip, double-tap opens Keys, trim/split/duplicate/repeat/loop for note clips, clips only move between tracks of the same kind. "Add a track" menu (audio, synth, drums, sampler).
- **Song templates** (`storage/templates.js`): Empty, Battle Loop, Town Theme, Dungeon Ambience, Title Screen, Victory Fanfare, Shop Jingle (tempo, key, instruments, starter patterns, chords, loop region). From the menu or Projects.
- **Fixes found while testing:** toasts no longer block taps (only toasts with a button take touches; in Keys they sit at the top); the recorder no longer ends a take when the metronome switches on; dragging a note then tapping it quickly no longer deletes it; Keys toolbars no longer show "null"; segmented buttons don't wrap on phones.
- Tests: `unit.test.mjs` 32 checks; `e2e.cjs` 22 steps (Phase 1, still green); new `e2e-phase2.cjs` 18 steps = the Phase 2 acceptance flow (Battle Loop → drum pattern → record bassline on the on-screen piano with scale lock and count-in → quantise → step-entered melody → chords + arp → piano roll edits → presets/macros/save → play → export a seamless loop, exact length) + phone landscape screenshots, zero console errors.

**Simplified / honest limits**
- Voices are created per note (Web Audio oscillators can only start once); the voice *budget* is fixed with stealing, which is the standard Web Audio approach.
- Notes that started before the play position (or before an export range) are not "chased", so a long pad note that began earlier stays silent until the next note. Same for loop exports: notes held across the loop end are cut there.
- Drum "chance" steps are re-rolled on every play and every export, so two exports can differ slightly.
- The arpeggiator lives in Keys (it shapes what you play and records the result); it is not a per-track effect on already-recorded clips.
- Pinch zoom in the piano roll uses two fingers, so one-finger dragging always draws/moves notes; scroll with two fingers.
- Drum pads ignore note length (one-shots). The orchestral kit's "hats" are a triangle and shaker; its kick is a timpani.
- The repo's "Website" field couldn't be set from this environment (settings writes are blocked); Kris can set it in GitHub (About ⚙).
- An APK was not built: an installed web app (PWA) gives the same home-screen icon, full screen and offline use, without a signing key to keep safe forever or sideloading. A Trusted Web Activity APK can be added later if Play Store listing is ever wanted.

**Known bugs**
- None known from the automated runs. Not yet tried on a real phone: please check latency feel when playing the on-screen piano, multitouch chords, and MIDI over USB-OTG/Bluetooth.

**Next (Phase 3: record, mix deeper, edit)**
1. Recorder: mic input with explanation, meter, count-in, takes, latency calibration, quick sample capture, punch in/out, bounce.
2. Effects set + "sounds like" presets, send buses, automation, loudness meter.
3. Audio Editor incl. seamless loop tool and slicing to drum pads/sampler.

## Session 2 – 30 Nov 2026 (v0.2.0) – Audio Lab Phase 1
**Done (Audio Lab, `audio-lab/`)**
- App shell: header with transport (play/stop, back to start, loop, metronome, BPM/tap tempo, bars.beats + time), undo/redo, export, menu. Bottom nav on phones in portrait, side rail on wide screens and phones held sideways. "Tap to start audio" gate, rotate hint (Arrange/Mixer/Keys only, dismissible).
- Storage: IndexedDB wrapper (`js/storage/db.js`), stores `samples`, `projects`, `recordings`, `presets`. Autosave 2 s after changes + on `visibilitychange`/`pagehide`. Friendly quota messages. Storage used + "Protect my data" (`navigator.storage.persist()`) in Projects.
- Undo/redo: snapshot command stack, 200 steps, drags/sliders = one step. Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z, Ctrl+Y, on-screen buttons.
- Project manager: new, open, duplicate, rename, delete (confirm sheet), export/import `.kdlaudio` (JSON + base64 audio; import always makes a copy).
- Library: import WAV/MP3/OGG/FLAC/M4A (picker or drag-and-drop, many at once), batch licence form (pre-filled CC0, remembers last answers, warns for CC-BY/other), tags, favourites, search, filters (type, licence, used in song), sort, preview (respects lab `previewVolume`, optional tempo sync), details sheet (edit name/tags/BPM/licence, download, delete with "used in project" guard), auto credits (this song / whole library, text + Markdown, copy/download), "Where to find CC0 sounds" panel. Waveform peaks computed once and stored with the sample. BPM estimate (onset autocorrelation, labelled "?").
- Starter pack: **generated procedurally** (no downloads were possible to verify as CC0 here, and generation keeps the repo tiny). `starter-pack/generate.js` synthesises 20 sounds (9 drums, 5 FX, 4 loops at 120 BPM, 2 seamless ambience beds) in a module worker on first launch and saves them as WAV. Marked "Kralnu original (generated)", CC0, listed in `starter-pack/licences.json`.
- Arranger: audio tracks (add, rename, recolour, reorder, duplicate, delete, mute/solo), clips (drag move incl. between tracks, multi-select with Shift, trim both edges, fade handles, split at playhead, duplicate, repeat ×4, loop-to-fill, reverse, gain, speed in Advanced mode, rename), snap with auto/bar/beat/1/8/1/16/triplet grid, zoom (buttons, +/−, Ctrl+wheel, pinch), loop region (drag the ruler's top strip; tap it to toggle), markers (add at playhead, tap to jump, long-press to rename/move/delete), playhead follow.
- Engine: look-ahead scheduler (Web Worker ticker so background tabs keep time, 150 ms horizon, audio-clock scheduling, sample-accurate loop wraps), clip player with exact piecewise fades and de-click at loop cuts, mixer graph shared by playback and export, **brickwall look-ahead limiter AudioWorklet** (mathematically guaranteed ceiling, 5 ms latency compensated in exports), metronome (3 sounds, accent on beat 1).
- Mixer: per-track fader (dB), pan, mute, solo, peak+RMS meter with peak hold and clip light; master fader, stereo meters, limiter on/off + ceiling, gain-reduction meter.
- Export: OfflineAudioContext render of whole song or loop region, WAV 16/24-bit, 44.1/48 kHz, stereo/mono, own encoder (`js/util/wav.js`) writing a `smpl` loop chunk for loops. Loop exports are exactly loop-length in samples and fold effect tails onto the start. Optional fade-out (off for loops), optional peak normalise to −1 dB, Kralnu `track` asset JSON (BPM, key, loop points, markers, credits). Descriptive filenames (`song_loop_120bpm.wav`). Listen / listen-looped after export.
- Settings (master/metronome/preview volume, metronome sound, tempo-synced previews, beginner/advanced, reset with two-tap), About (house credits, privacy, Ko-fi), Help per view with tips + shortcut list.
- Shared edits: `ready: true` for audio-lab in `KDL.TOOLS`; every Audio Lab file in `sw.js` (unit test enforces this); Audio Lab shapes + Sound Lab handoff contract in `shared/ASSET-FORMAT.md`; v0.2.0 bump + What's New. No new shared helpers yet (nothing was reusable enough).
- Tests: `node audio-lab/tests/unit.test.mjs` (22 checks) and `node audio-lab/tests/e2e.cjs` (22 steps: the full Phase 1 acceptance flow, offline reload, phone landscape/portrait, launcher + other tools, zero console errors).

**Simplified / honest limits**
- Keys and Record tabs are clear "arrives in Phase 2/3" pages; R and Q shortcuts say so too. Clip effects inserts show "FX: soon".
- Changing tempo does not time-stretch audio (clips keep their bar positions; long loops at another tempo drift). Clip "Speed" changes pitch too.
- Track meters are mono-summed; master meters are stereo. Meters use AnalyserNode (native, cheap) rather than an AudioWorklet.
- Browsers without AudioWorklet get a fallback limiter (compressor + hard clip), not a true brickwall; the mixer says so.
- Waveforms in very long zoomed-in clips are stretched (canvas capped at 4000 px). Looped clips with an offset draw the wrap slightly inaccurately.
- "Make unique" (for clips) is postponed to Phase 3 alongside the destructive editor, where it actually matters.
- Edits during playback re-schedule from the current position, which can cause a tiny gap.
- BPM detection is an estimate; it is often half/double on non-drum material.
- Starter loops are deliberately simple synth sketches, not production-quality loops.

**Known bugs**
- None known from automated tests. Not yet tested on a real Android phone or iOS Safari: please check touch dragging of clips, pinch zoom, the fader, and that audio starts after the first tap.

**Next (Phase 2: make music)**
1. Instrument tracks + note clips; subtractive synth with chiptune mode, drum machine, sampler; presets + macro knobs.
2. Keys view: on-screen piano, computer keys, Web MIDI, live record with count-in, piano roll, quantise, scale lock, chord helper, arpeggiator, step input, loop overdub.
3. Song templates (Battle Loop, Town Theme, …).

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
