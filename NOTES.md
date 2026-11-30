# NOTES – Kralnu Dev Lab handover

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
