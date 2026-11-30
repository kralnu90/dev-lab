# NOTES – Kralnu Dev Lab handover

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
