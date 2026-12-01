# Testing

## Automated tests

`npm test` runs the unit tests (also on every push in GitHub Actions):

- Drawing algorithms, pixel-perfect, flood fill, mirror, select/move, undo.
- Layers and frames, including undo across structural changes.
- **`.aseprite` spec test** (`tests/aseprite.test.ts`): builds a 2-layer,
  3-frame sprite, writes it, and walks the bytes with an independent checker
  written from the public spec: header (128 bytes, magic `0xA5E0`, size,
  frame count, 32-bit depth, flags, reserved bytes), each frame (magic
  `0xF1FA`, duration, chunk counts, chunks exactly filling the frame), the
  colour-profile, palette (old + new), layer (order, flags, opacity, names)
  and zlib-compressed cel chunks (layer index, position, size, pixels).
  It then reads the file back with the app's reader and compares every pixel.
- Reader edge cases: hidden layers, tile grids, indexed colour, linked cels,
  layer groups, damaged/oversized files.
- PNG, GIF (decoded by a separate LZW decoder) and sprite sheet + JSON.
- GitHub publishing (fake GitHub API), tile-mode wrapping.

## Check the test file in Aseprite (on the Pop!_OS laptop)

1. Open the latest **Build Android APK** run on GitHub → **Artifacts** →
   download **aseprite-test-files** and unzip it. It contains
   `kpl-test-2layers-3frames.aseprite` plus `kpl-test.gif`,
   `kpl-test-sheet.png` and `kpl-test-sheet.json`.
2. Open `kpl-test-2layers-3frames.aseprite` in Aseprite (**File → Open**).
   You should see:

   | Check | Expected |
   |---|---|
   | Canvas | 16 × 16, **Sprite → Properties** shows RGBA colour mode |
   | Layers | **Hero** on top, **Background** below |
   | Hero opacity | double-click the Hero layer → Opacity **128** |
   | Frames | 3 frames |
   | Durations | right-click each frame number → Frame Properties: **100**, **200**, **300** ms |
   | Pixels | a 4×4 red (PICO-8 pink-red) square at y = 6, x = 2 → 5 → 8; a dark-blue strip on rows 12–15 |
   | Palette | the 16 PICO-8 colours |
   | Playback | press **Enter**: the square slides right, faster at the start |

3. Optional command-line checks (in a terminal in the unzipped folder):
   ```bash
   aseprite -b --list-layers kpl-test-2layers-3frames.aseprite
   # → lists Background and Hero
   aseprite -b kpl-test-2layers-3frames.aseprite --save-as frame-{frame}.png
   # → frame-0.png, frame-1.png, frame-2.png
   aseprite -b kpl-test-2layers-3frames.aseprite --format json-array --data check.json --sheet check.png
   grep duration check.json
   # → 100, 200, 300
   ```
   (If `aseprite` isn't on your PATH, use the full path to the Aseprite binary.)
4. Round trip: draw something in Aseprite, **File → Save**, copy the file to
   the phone and open it in the app (**New sprite → Open an .aseprite file**).
   Your change should be there.

## Sync test

Automated: `tests/sync.test.ts` runs the whole story against an in-memory fake
of Google Drive: phone creates → tablet pulls and edits → the "laptop" saves
over the file (as rclone does) → the phone gets both changes. It also checks:
nothing re-downloads when nothing changed, edits on two devices keep both
copies, new laptop files appear, deletions go to Drive's trash, a dropped
connection loses nothing, and the open sprite is left alone.

On real devices (after [GOOGLE_DRIVE_SETUP.md](GOOGLE_DRIVE_SETUP.md) and
[POPOS_DRIVE.md](POPOS_DRIVE.md)):

1. **Phone:** New sprite "sync test", draw a red dot, go back to the home screen.
   The sync line says "1 uploaded".
2. **Tablet:** open the app (or tap Sync now). "sync test" appears. Open it, add
   a green dot, go back home ("1 uploaded").
3. **Laptop:** open `~/KralnuDrive/Pixel Projects/projects/sync-test.aseprite`
   in Aseprite. You see red + green. Add a blue dot, **Ctrl+S**, wait ~10 s.
4. **Phone:** Sync now → "1 updated". Open "sync test": red, green and blue. ✅
5. Conflict check (optional): turn on aeroplane mode on the phone, change the
   sprite; change it on the tablet too (online). Turn the phone back online →
   sync → you get "sync test (phone conflict)" alongside the original.

## Palette sync test (phone → tablet → laptop → phone)

1. **Phone:** Home → **Palette Lab** → New palette → name it `Lab Test`, start
   from DB16 → change one colour's hex to `#FF5D8F`.
2. **Tablet:** open the Palette Lab (it syncs when it opens). `Lab Test`
   appears with the pink colour. Add a colour with the Mix tab → Add to palette.
3. **Laptop:** in Aseprite, Load Palette → `~/KralnuDrive/Pixel Projects/palettes/lab-test.gpl`.
   You see the tablet's extra colour. Change a colour, then Save Palette over the
   same file.
4. **Phone:** open the Palette Lab again → `Lab Test` has the laptop's change.
   Open any sprite → Palette → Palettes → My palettes → Load `Lab Test`.
5. **Delete:** delete `Lab Test` on the phone. After the tablet syncs, it's gone
   there too, and the file is in Drive's trash.

## Publish test

Automated: `tests/github.test.ts` publishes a sprite to an in-memory fake of
the GitHub API, changes one frame, publishes again and checks that exactly
one new commit is made containing only the changed files (and that only
those blobs are uploaded).

On your real repo: see "Testing publishing" in
[GITHUB_TOKEN.md](GITHUB_TOKEN.md).
