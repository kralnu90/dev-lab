# Kralnu Dev Lab – shared asset format (draft v1)

Every tool saves and exports the same wrapper, so tools can open each other's work
(e.g. the Tileset Creator loads a Pixel Art sprite sheet; the Storyboard drops in a Sound Lab SFX).

```json
{
  "kdl": 1,
  "type": "sprite",
  "name": "hero-walk",
  "id": "uuid",
  "created": "2026-11-30T17:00:00Z",
  "tool": "pixel-art",
  "data": { }
}
```

| type        | made by          | `data` holds (planned)                                   | binary export |
|-------------|------------------|----------------------------------------------------------|---------------|
| `sprite`    | pixel-art        | width, height, palette, frames (layers), fps             | PNG / sheet / GIF |
| `painting`  | studio-art       | width, height, layers                                    | PNG |
| `tileset`   | tileset-creator  | tile size, columns, count, per-tile collision (see below) | PNG sheet |
| `tilemap`   | tileset-creator  | tileset id/file, size, layers of tile indexes, collision grid (see below) | JSON (+ Tiled .tmj) |
| `sfx`       | sound-lab        | synth parameters (so it can be re-edited)                | WAV |
| `track`     | audio-lab        | tempo, patterns, instruments, mix settings               | WAV |
| `storyboard`| storyboard       | scenes, each with image/asset ids, text, sound ids, timing | JSON / PDF |
| `voice-lines` | voice-lab      | the manifest of a batch of exported lines (see below)    | WAV / Ogg in a zip |
| `voice-presets` | voice-lab    | saved voice settings (see below)                         | JSON |

Rules:
- `kdl` is the format version. Bump it only if the wrapper itself changes.
- Assets refer to each other by `id`, never by file path.
- Always keep the editable data in JSON alongside any PNG/WAV export, so work can be reopened.
- Use `KDL.makeAsset(type, name, data)` from `shared/lab.js` to build the wrapper.

This is a draft; fill in each `data` shape properly as each tool is built.

---

## Audio Lab data shapes (v1)

Audio Lab keeps audio in IndexedDB (`kdl-audio-lab` database, stores `samples`, `projects`, `recordings`, `presets`)
and refers to audio **by sample id**, so projects stay small and editable until export.
All times in projects are in **beats** (one count of the time signature); offsets inside audio files are in **seconds**.

### `track` (exported next to every WAV, made with `KDL.makeAsset('track', name, data, { tool: 'audio-lab' })`)

```json
{
  "kdl": 1, "type": "track", "tool": "audio-lab", "name": "Battle Theme", "id": "uuid", "created": "ISO date",
  "data": {
    "file": "battle-theme_loop_120bpm.wav",
    "format": { "container": "wav", "bitDepth": 16, "sampleRate": 44100, "channels": 2 },
    "bpm": 120, "timeSignature": [4, 4], "key": { "root": "C", "scale": "major" },
    "durationSec": 8.0, "lengthSamples": 352800,
    "range": { "kind": "loop", "startBeat": 0, "endBeat": 16 },
    "loop": { "startSample": 0, "endSample": 352800, "startSec": 0, "endSec": 8.0, "seamless": true },
    "markers": [{ "name": "Intro", "beat": 0, "sec": 0 }],
    "layers": [],
    "peakDbfs": -1.2,
    "credits": { "text": "…", "markdown": "…", "count": 2 },
    "project": { "id": "uuid", "name": "Battle Theme" }
  }
}
```
- `loop` is `null` for non-loop exports. Loop WAVs also carry a standard RIFF `smpl` chunk with the same loop points.
- `layers` is filled by adaptive-layer exports (Phase 4): `[{ "name": "Combat", "file": "…_combat.wav", "trackIds": [] }]`.
- Game code: play the WAV, loop from `loop.startSample` to `loop.endSample`, use `bpm`/`markers` to sync events.

### `sample` (a Library entry; exported inside `.kdlaudio` files)

```json
{
  "id": "uuid", "name": "Kick", "mime": "audio/wav",
  "duration": 0.55, "sampleRate": 44100, "channels": 1,
  "bpm": 120, "bpmSource": "estimate | manual | known | null",
  "tags": ["drums"], "favourite": false,
  "licence": { "source": "Freesound", "author": "someone", "licence": "CC0 | CC-BY | Own work | Own recording | Other | Kralnu original (generated)", "url": "", "notes": "" },
  "peaks": { "spp": 256, "sampleRate": 44100, "data": "Int8Array of min,max pairs" },
  "origin": "import | starter | recording | take | edit | slice | bounce | sound-lab | block",
  "created": 1700000000000, "modified": 1700000000000
}
```
In IndexedDB the record also holds `blob` (the original file, e.g. the MP3 as imported). In `.kdlaudio` files `blob` is replaced by `data` (base64) and `peaks.data` is a plain array.

### `project` (an Audio Lab song)

```json
{
  "kind": "audio-lab-project", "format": 1, "id": "uuid", "name": "My Song",
  "bpm": 120, "timeSig": [4, 4], "key": { "root": "C", "scale": "major" },
  "tracks": [{
    "id": "uuid", "type": "audio", "name": "Drums", "color": "#7c5cff",
    "volumeDb": 0, "pan": 0, "mute": false, "solo": false,
    "clips": [{ "id": "uuid", "sampleId": "uuid", "start": 0, "length": 8,
                "offset": 0, "phase": 0, "gainDb": 0, "fadeIn": 0, "fadeOut": 0.5,
                "rate": 1, "loop": false, "reverse": false, "name": null }]
  }],
  "master": { "volumeDb": 0, "limiter": { "on": true, "ceilingDb": -1 } },
  "loop": { "on": true, "start": 0, "end": 16 },
  "markers": [{ "id": "uuid", "name": "Loop A", "beat": 16 }],
  "view": { "pxPerBeat": 40, "scrollX": 0, "snap": true, "grid": "auto" }
}
```
- Clip `start`/`length`/`fadeIn`/`fadeOut` are beats. `offset` is where in the file playback starts (seconds).
  Looped clips repeat the file from `offset` to its end; `phase` (seconds) is where in that loop the clip begins.
- **Instrument tracks** (`"type": "instrument"`) add an `instrument` object and hold note or pattern clips:
  ```json
  { "type": "instrument", "name": "Bass",
    "instrument": { "kind": "synth | drums | sampler", "preset": "Saw Bass", "params": { }, "macros": { "brightness": 0.6 },
                    "swing": 0, "patterns": { "A": { "steps": 16, "stepLen": 0.25, "cells": { "kick": [{ "v": 0.9, "p": 1 }, null, …] } } } },
    "clips": [
      { "id": "uuid", "kind": "notes", "start": 0, "length": 16, "offset": 0, "loop": true, "contentLength": 16,
        "notes": [{ "id": "uuid", "pitch": 57, "start": 0, "length": 0.5, "velocity": 0.8 }] },
      { "id": "uuid", "kind": "pattern", "pattern": "A", "start": 16, "length": 16 }
    ] }
  ```
  `params` are the full instrument settings (missing values fall back to the defaults in `js/instruments/*.js`);
  `macros` are beginner knobs (0..1, 0.5 = the preset as saved) applied on top. Note `pitch` is MIDI (60 = middle C);
  note `start`/`length` are beats inside the clip's content; looped clips repeat every `contentLength` beats.
  `patterns` and `swing` exist only on drum machines; cells are per pad (`kick snare clap hatC hatO tomL tomH rim cymbal`),
  `v` = velocity, `p` = chance to play (0..1).
- **Mixer extras (v0.4.0)** on every track, bus and the master:
  ```json
  { "fx": [{ "id": "uuid", "type": "eq | compressor | reverb | delay | chorus | flanger | phaser | distortion | bitcrusher | filter | tremolo | limiter",
             "on": true, "params": { "cutoff": 1200 }, "name": "optional label" }],
    "automation": [{ "id": "uuid", "target": "volume | pan | fx:<fxId>:<paramId>", "on": true,
                     "points": [{ "beat": 0, "value": 200 }, { "beat": 8, "value": 8000 }] }] }
  ```
  Tracks also have `"sends": { "<busId>": 0.4 }` (post-fader level 0..1) and `"output": "master" | "<busId>"` (group routing).
  The project has `"buses": [{ "id": "bus-reverb", "name": "Reverb", "volumeDb": 0, "pan": 0, "mute": false, "fx": [], "automation": [] }]`
  (return buses for sends, or group buses). Automation values are in natural units: dB for volume, −1..1 for pan, the effect's own units otherwise.
- **Audio clips** from the recorder can have `"takes": ["sampleId", …]`; `sampleId` is the take in use.
- **Blocks:** a lane in the Blocks tab is an audio track with `"blocks": true`. A block on it is an ordinary looping (or
  one-shot) audio clip with `"block": "dance/kick"` (pack/block, see `audio-lab/blocks/<pack>/pack.js`). For those clips Audio Lab
  works out `sampleId`, `phase` and `offset` itself from where the clip is and the song's tempo and key, and makes the sound
  again if it is missing, so a file only needs `block`, `start` and `length` to be right. `"own": true` marks someone's own
  sound placed as a block. The sounds are saved as samples with `"origin": "block"` and ids like
  `block-dance1-supersaw-140-Amin` (pack + version, block, BPM, key; no key for drums, effects and vocals). Tools that list the
  Library leave them out; anything that plays a song treats them like any other sample.

**`.kdlaudio` file** = one JSON file for moving a song between devices:
`{ "kdlaudio": 1, "kdl": 1, "type": "project", "tool": "audio-lab", "exported": "ISO date", "project": {…}, "samples": [ sample + "data" ] }`.
Importing never overwrites: the project always comes in as a new copy; samples whose `id` already exists are skipped.

- **v0.5.0 additions:** `"instrument": { "kind": "fm" }` (2-operator FM synth); effect type `"gate"`;
  track `"layer": "<layer id>" | null` (adaptive music layer; null = always on);
  track `"frozen": { "sampleId", "start": 0, "length": beats, "hash", "at" } | null` (temporary render, dropped from `.kdlaudio`);
  audio clips with takes may have `"comps": ["sampleId"]` (comped takes) and `"comp": { "takeIds": [], "segments": [{ "from": s, "to": s, "take": index }] }`;
  project `"adaptive": { "layers": [{ "id": "calm", "name": "Calm", "color": "#2fd3a0" }, …], "mode": "stack" | "crossfade" }`.

### Multi-file exports (v0.5.0): stems, layer set, marker regions

Audio Lab writes one **`track` asset** per export with `data.kind` saying which set it is; the audio files sit next to it
(or in one `.zip` together with the JSON). Every file in a stem/layer set is exactly the same length in samples, so they can be
started together and stay in sync. The master limiter is left out of stems/layers so they add up to the mix; one shared gain
(`gainDb`) is applied to all of them, capped so they never clip when played together.

```json
{ "kdl": 1, "type": "track", "tool": "audio-lab", "name": "Adaptive Battle",
  "data": { "kind": "layers", "bpm": 140, "timeSignature": [4, 4], "key": { "root": "A", "scale": "minor" },
            "lengthSamples": 302400, "durationSec": 6.857143, "gainDb": -2.1,
            "loop": { "startSample": 0, "endSample": 302400, "startSec": 0, "endSec": 6.857143, "seamless": true },
            "layers": { "mode": "stack",
                        "layers": [{ "id": "calm", "name": "Calm", "order": 0, "file": "adaptive-battle_loop_140bpm_calm.wav", "trackIds": ["uuid"], "tracks": ["Pad", "Bells"] }, …],
                        "base": null, "howToBlend": "Start every file at the same moment and loop them together…" },
            "stems": [{ "name": "Calm", "file": "…", "trackIds": [], "tracks": [], "layer": "Calm", "peakDbfs": -6.2 }],
            "credits": { "text": "…", "markdown": "…", "count": 0 }, "project": { "id": "uuid", "name": "Adaptive Battle" } } }
```
- `kind: "stems"`: same shape with `stems` (one per track, or per group bus with `"by": "groups"`) and no `layers`.
- `kind: "regions"`: `regions: [{ "name": "Victory", "file": "…", "startBeat": 4, "endBeat": 8, "durationSec", "lengthSamples", "loop": null | { "startSample", "endSample" } }]`.
- **Blending in a game (stack mode):** keep layer 0 at full volume and fade layer *k* in over intensity
  `[(k−1)/(n−1), k/(n−1)]` with an equal-power curve (`sin(x·π/2)`). Crossfade mode: only neighbouring layers overlap.
- **Compressed files:** `.ogg` = Opus in Ogg (48 kHz), written by Audio Lab's own Ogg writer from the browser's WebCodecs
  encoder; loop exports carry `LOOPSTART=0` / `LOOPLENGTH=<samples at 48 kHz>` comment tags. Browsers without WebCodecs Opus
  fall back to MediaRecorder (`.webm`/`.ogg`/`.m4a`, recorded in real time, length approximate). WAV stays the reference for perfect loops.
- Variation sets add an `sfx` asset: `{ "variations": ["coin_var01.wav", …], "source": "Coin pickup", "settings": [{ "pitch": 1.2, "gainDb": -0.5, "filter": { "type": "lowpass", "freq": 9000 } }], "howToUse": "Pick one at random each time." }`.

### Sound Lab ↔ Audio Lab handoff (v0.5.0: Audio Lab side built)

Sound Lab exports `sfx` assets. Audio Lab imports them in two ways:
1. **File:** pick a Sound Lab `.json` (`type: "sfx"`) in Library → Import or Game → Import from Sound Lab (also drag & drop).
   If `data.audio` (base64 WAV/OGG, optionally a `data:` URL) is present it is imported as-is; otherwise `data.params`
   are rendered with the shared renderer **`shared/sfx-render.js`** (`renderSfx(params, sampleRate)` → mono Float32Array).
2. **"Send to Audio Lab":** the sending tool writes `{ "asset": { …sfx asset… }, "sent": "ISO date" }` (or `{ "assets": [ … ] }`)
   to localStorage key `kdl:handoff:audio-lab`. Audio Lab picks it up on start, when it becomes visible, and on the `storage`
   event, imports it into the Library (licence `Own work`, source `Sound Lab`, origin `sound-lab`), then deletes the key.
   The reverse direction uses `kdl:handoff:sound-lab` with a `sample` asset (`data.audio` base64 WAV, `mime`, `durationSec`,
   `sampleRate`, `channels`, `licence`, `tags`); Audio Lab shows its "Send to Sound Lab" button once Sound Lab is marked ready.
   Keep payloads under ~3 MB (localStorage limit); larger audio goes via the file route.

**SFX synth parameters** (`data.params`, all optional): `wave` (`square|saw|triangle|sine|noise`), `freq` Hz, `freqEnd` Hz or null
(slide), `slideCurve`, `duty` (0.05–0.95), `attack`/`sustain`/`decay` seconds, `punch` 0–1, `vibratoDepth` semitones,
`vibratoRate` Hz, `arpAt` seconds + `arpSemitones`, `lowpass`/`highpass` Hz, `crush` 0–1, `volume` 0–1.
Defaults are `SFX_DEFAULTS` in `shared/sfx-render.js`. Sound Lab uses the same module so both tools sound identical.
Added with Sound Lab (v0.10.0), all off by default so older sounds render exactly as before: `repeat` (seconds; restarts the
pitch slide and jump), `tremoloDepth` (0..1) and `tremoloRate` (Hz).

### `sfx` as Sound Lab writes it (v0.10.0: Sound Lab built)

```json
{ "kdl": 1, "type": "sfx", "tool": "sound-lab", "name": "Laser 1", "id": "uuid", "created": "ISO date",
  "data": { "kind": "synth | sample", "durationSec": 0.25, "sampleRate": 44100,
            "params": { "wave": "saw", "freq": 1200, "freqEnd": 180, … }, "category": "laser",
            "edits": { "trimStart": 0, "trimEnd": 0, "gainDb": 0, "pitch": 0, "reverse": false, "fadeIn": 0, "fadeOut": 0, "normalize": false },
            "audio": "base64 WAV", "mime": "audio/wav" } }
```
- Synths carry `params` + `category` (and `audio` in the .json download and when sent to Audio Lab); samples carry `audio`
  (already edited) + `edits`. Sound Lab opens either kind; Audio Lab imports either kind.
- v0.11.0: sounds can have `layers` (up to 3: `{ name, offset (s), gainDb, muted, src: { kind: "synth", params, category } |
  { kind: "sample", audio: base64 WAV, edits } }`) and `fx` (`{ drive: { on, amount }, echo: { on, time, feedback, mix },
  reverb: { on, size, mix } }`). Whenever either is present, `audio` holds the finished mix, so other tools never need to
  rebuild it. A synth with layers/effects reopens fully in Sound Lab; a sample with layers/effects reopens as its mixed audio.
- v0.12.0 loops: `data.kind = "loop"`, `data.loop = { bpm, steps (8|16|32 sixteenths), swing (0..0.6), rows: [{ name, gainDb, pitch,
  muted, pattern: [0 | 1 | 2 …] (1 = hit, 2 = accent), src }] }` (sources as for layers), `data.loopPoints = { startSample: 0,
  endSample, bpm, beats, seamless: true }`, and always `audio` (exactly one loop; the WAV also has a `smpl` loop chunk). Tails of
  sounds and of echo/reverb are folded round the loop point, so the file loops without a gap or click.
- Variation sets (Export → Variation set) write `<name>_var01.wav …` plus an `sfx` asset with
  `{ "variations": ["…_var01.wav", …], "source": "Laser 1", "count": 5, "howToUse": "Pick one at random each time the sound plays." }`,
  the same shape as Audio Lab's variation generator.
- Sound Lab picks up `kdl:handoff:sound-lab` (Audio Lab's `sample` asset) on start, when it comes back to the front, and on the
  `storage` event, saves it as a sample sound, then deletes the key.

---

## Tileset Creator data shapes (v1)

Tileset Creator keeps maps in IndexedDB (`kralnu-tileset-creator` database, stores `projects` and `meta`).
A project has one tileset (raw RGBA tiles) and one map with layers; tiles are numbered from 0 in the order
of the tileset image, left to right, top to bottom (`columns` per row). `-1` means an empty cell.
The game pack export (`<name>.zip`) holds the PNGs, Tiled files and these two assets.

### `tileset` (`<name>.tileset.json`)

```json
{
  "kdl": 1, "type": "tileset", "tool": "tileset-creator", "name": "Forest tiles", "id": "uuid", "created": "ISO date",
  "data": {
    "image": "forest-tileset.png",
    "tileWidth": 16, "tileHeight": 16, "columns": 8, "rows": 3, "count": 20,
    "tiles": [{ "index": 0, "collision": "none | solid | platform",
                "animation": [{ "tile": 0, "ms": 120 }, { "tile": 1, "ms": 120 }],
                "properties": { "damage": 2, "sound": "splash", "slippery": true } }],
    "terrains": [{ "name": "Grass", "kind": "blob | sides", "masks": { "255": [16], "0": [17, 18] } }]
  }
}
```
- `animation` and `properties` only appear on tiles that have them. An animated tile plays its frames wherever it is on the map.
- `terrains` are autotile sets; `base` (a terrain name) means it sits on that terrain (Sand on Grass): the open parts of its tiles show the base.
  `masks` maps a neighbour mask to one or more tiles (variants). For `sides`: N=1, E=2, S=4, W=8.
  For `blob` (47 tiles): N=1, NE=2, E=4, SE=8, S=16, SW=32, W=64, NW=128, and a corner bit only counts when both sides next to it are set.

### `tilemap` (`<name>.tilemap.json`)

```json
{
  "kdl": 1, "type": "tilemap", "tool": "tileset-creator", "name": "Forest", "id": "uuid", "created": "ISO date",
  "data": {
    "tileset": { "id": "uuid of the tileset asset", "file": "forest.tileset.json" },
    "width": 20, "height": 15, "tileWidth": 16, "tileHeight": 16,
    "layers": [{ "name": "Ground", "visible": true, "opacity": 1, "data": [-1, 0, 0, 3] }],
    "collision": { "legend": { "0": "none", "1": "solid", "2": "platform" }, "data": [0, 1, 1, 1] }
  }
}
```
- `layers` are bottom first; `data` is row by row from the top-left, `width × height` numbers.
- `flags` (only when something is flipped or rotated): per cell, 1 = mirrored left-right, 2 = mirrored up-down, 4 = x/y swapped
  (applied first, like Tiled). Rotated 90° clockwise = 4 + 1, anticlockwise = 4 + 2, 180° = 1 + 2.
- `collision.data` is worked out from every visible layer (solid beats platform). Platform = stand on it, jump through from below.
- `level` is the level's name. A project with several levels exports one `tilemap` per level (`<name>-<level>.tilemap.json`), all sharing one `tileset`.
- `objects` (map pixels): `[{ "id": 1, "name": "Start", "type": "spawn | enemy | item | door | sign | area | your own", "x": 40, "y": 56, "w": 0, "h": 0, "properties": { "text": "Hello" } }]`.
  `x, y` is the top-left of a box, or the point itself when `w = h = 0`.
- Tile `t` sits at column `t % columns`, row `floor(t / columns)` of the tileset image.
- The same map is also exported as a Tiled map (`.tmj` + `.tsj`): there tile `t` is gid `t + 1` and `0` is empty;
  collision is a `collision` string property (and the tile `type`) on each solid/platform tile; flips use Tiled's gid bits
  (0x80000000 H, 0x40000000 V, 0x20000000 D); animations, properties and terrains (as `wangsets`) are included.

### Project file (`.kdltiles`)

Full backup for moving a map between devices: `{ "kdl": 1, "type": "tileset-project", "data": { tileW, tileH, tileCols, terrains, tiles: [{ px: base64 RGBA, collision, anim?, props? }], level, levels: [{ name, w, h, objects, layers: [{ name, visible, opacity, data: base64 Int32 little-endian }] }] } }` (0.7/0.8 files with a single `map` still open). In memory and in this file a cell is the tile index in the low 24 bits with the flip flags (1/2/4) in bits 24-26.

### Godot 4 export (`godot/` in the game pack, or Export → Godot 4)

- `<name>-tileset.tres`: TileSet with one atlas source on `<name>-tileset.png`; solid tiles get a full-tile polygon on physics
  layer 0 (platforms the same, `one_way`); one terrain set per terrain (mode 0 = corners and sides for 47-tile sets, 2 = sides
  for 16); tile properties as custom data layers (bool/int/float/string; mixed types become string).
- `<level>.tscn`: Node2D → one `TileMapLayer` per layer (Godot 4.3+, `tile_map_data`: uint16 format 0, then per cell 6 × uint16
  x, y, source, atlas x, atlas y, alternative; flips as alternative flags 4096 H, 8192 V, 16384 transpose), plus `Objects`
  with `Marker2D` (points) and `Area2D` + `RectangleShape2D` (boxes); type and properties as `metadata/…`.
- Paths are relative, so keep the files together. Not exported to Godot (yet): tile animations and terrain transitions.

## Storyboard data shapes (v1)

### `storyboard` (`<name>.storyboard.json`, made with `KDL.makeAsset('storyboard', name, data, { tool: 'storyboard' })`)

```json
{
  "aspect": "16:9", "width": 960, "height": 540, "duration": 21.5,
  "panels": [
    { "id": "…", "start": 0, "duration": 4, "shot": "establishing", "move": "pan-right", "transition": "black",
      "paper": "#ffffff", "action": "Night. Rain over the castle.", "dialogue": [{ "who": "Guard", "line": "Who goes there?" }],
      "notes": "thunder", "ink": "data:image/png;base64,…", "background": "data:image/png;base64,…" }
  ]
}
```

- `aspect`: `16:9` (960×540), `4:3` (800×600), `1:1` (720×720) or `9:16` (540×960). Pictures are stored at that size.
- `ink` is the drawing (transparent PNG), `background` the picture under it; either may be `null`. A panel looks like:
  paper colour, then `background`, then `ink`. Only `data:image/…` URLs are read back.
- `start` and `duration` are seconds (durations 0.5–30 in half seconds). `shot`: `"" | establishing | wide | medium | close |
  extreme | over | pov | top | low`. `move`: `static | zoom-in | zoom-out | pan-left | pan-right | pan-up | pan-down | shake`
  (zoom/pan go to 1.18× and back; pans keep the picture covering the frame). `transition`: `cut | fade` (cross-fade from the
  previous panel) `| black` (fade up from black), lasting min(0.6 s, a third of the panel); the first panel always fades in.
- Template prompts (the faint guidance text) are not saved in files.
- Part 2 (v0.14.0) adds, all optional:
  - `panels[].scene`: a scene heading (a new scene starts at this panel).
  - `panels[].stickers`: `[{ id, name, image: "data:image/png;base64,…", frames, durations: [ms…], pixel, x, y, w, rot, flip, from }]`.
    `image` holds all `frames` side by side (same width each). `x, y` is the centre and `w` the width, as fractions of
    the panel (height keeps the frame's shape). `rot` is degrees clockwise, `flip` mirrors left–right, `pixel` means
    draw without smoothing. `from`: `pixel-art | tileset | file`. Drawn after `background`, before `ink`, in list order.
  - `panels[].sounds`: `[{ id, at, gainDb, name, duration, from, audio: "data:audio/wav;base64,…" }]`; `at` is
    seconds into the panel (played at the panel's end at the latest), `from`: `sound-lab | audio-lab | file`.
  - `music`: `{ name, duration, from, audio, gainDb, fadeOut }`, looping under the whole board, fading out over the
    last min(1.5 s, a third of the board) when `fadeOut`.
  - `cast`: `[{ id, name, color }]`; dialogue `who` matches a cast `name` (case-insensitive) for its colour.
  - Sounds and pictures brought in from other tools are copies (the board never points at another tool's data).
- Part 3 (v0.15.0) adds `panels[].choices` (`[{ label, to: panel id }]`, up to 4: the player picks one when the panel
  ends) and `panels[].next` (`""` = the following panel, a panel id = jump there, `"end"` = the story ends). Panel `id`s
  are kept in files so these links survive; links to missing panels are dropped on load.

### Game cutscene (`<name>-cutscene.zip`, Export → Game cutscene)

`cutscene.json` (`"format": "kdl-cutscene", "version": 1`), `images/panel-N.png` (each panel flattened: paper,
background, stickers at their first frame, drawing), `audio/…` (every sound and the music, once each),
`godot/cutscene_player.gd` (Godot 4.2+ player: `extends Control`, signals `finished`, `choice_made(label, panel_index)`),
`README.txt`.

```json
{ "format": "kdl-cutscene", "version": 1, "name": "Intro", "width": 960, "height": 540, "start": 0,
  "duration_linear": 21.5, "cast": [{ "name": "Guard", "color": "#ffb547" }],
  "music": { "file": "audio/theme.wav", "volume": 0.501, "volume_db": -6, "loop": true, "fade_out": true },
  "panels": [{ "index": 0, "id": "…", "image": "images/panel-1.png", "duration": 4, "scene": "Castle gate",
    "shot": "wide", "action": "…", "notes": "…", "camera": { "move": "pan-right", "zoom": 1.18 },
    "transition": { "type": "black", "time": 0.6 },
    "dialogue": [{ "who": "Guard", "line": "Halt!", "color": "#ffb547", "start": 0, "end": 4 }],
    "sounds": [{ "file": "audio/door.wav", "at": 1.5, "volume": 1, "volume_db": 0 }],
    "choices": [{ "label": "Sneak in", "goto": 4 }], "next": 1 }] }
```

- Indices, not ids: `next` and `choices[].goto` are panel indices; `-1` = the end. When `choices` is not empty the
  player picks and `next` is ignored.
- Camera: eased (in-out quad) over the panel. `zoom-in` 1 → zoom, `zoom-out` zoom → 1, pans hold the picture at `zoom` and
  slide it from one edge to the other (offset ±(zoom−1)/2 of the picture size), `shake` = scale 1.06 with a decaying
  wobble. Dialogue `start`/`end` are seconds into the panel.

## Studio Art data shapes (v1)

### `painting` (`<name>.studioart.json`, made with `KDL.makeAsset('painting', name, data, { tool: 'studio-art' })`)

```json
{ "width": 1920, "height": 1080, "paper": "#ffffff", "active": "<layer id>",
  "layers": [{ "id": "…", "name": "Sketch", "visible": true, "opacity": 1, "blend": "source-over",
               "locked": false, "alphaLock": false, "image": "data:image/png;base64,…" }] }
```

- `layers` are bottom first; `image` is a full-size PNG (or `null` for an empty layer). `paper: null` = see-through.
- `blend` is a canvas composite operation: `source-over` (normal), `multiply`, `screen`, `overlay`, `soft-light`,
  `color-dodge`, `color`, `luminosity`. `alphaLock` = "paint inside" (strokes only change pixels that already have paint).
- Sizes: 16–4096 px a side, at most 16 MP; the number of layers is limited by size (about 72 million layer pixels in all,
  between 3 and 30 layers).
- Part 2 (v0.17.0): a painting may also have a reference picture (`ref`), kept on this device with the painting but never written to `.studioart.json` files or exports.
- Part 3 (v0.18.0): `thumbs: { "cols": 1–4, "rows": 1–4 } | null` marks a thumbnail sheet (boxes drawn on screen only; their
  positions come from `thumbFrames` in `studio-art/js/formats.js`). Timelapse frames live in the `timelapse` store of the
  `kralnu-studio-art` database (`{ pid, n, blob }`, JPEG, ≤ 720 px, at most 600 per painting) and are never exported.
- v0.19.0: `persp` and `anim` (both optional, `null` when unused):
  - `persp: { "kind": "one" | "two" | "three" | "iso", "vps": [{ "x", "y" }], "density": 4–60, "snap": true }` –
    perspective guides; vanishing points are in painting pixels and may lie outside the painting (one point for `one`,
    two for `two`, three for `three`, none for `iso`). Guides are drawn on screen only.
  - `anim: { "on": true, "fps": 1–60, "onion": 0–3, "onionOpacity": 0.05–1, "loop": "loop" | "pingpong" | "once",
    "bg": false, "fg": false, "holds": { "<layer id>": 2–24 } }` – animation: every layer is a frame, bottom first,
    except the bottom layer when `bg` and the top layer when `fg` (those show on every frame). `holds` keeps a frame on
    screen for that many frames. Readers that don't know about animation see all the frames stacked.
  - Background presets are ordinary layers (locked, named `Background – <preset>`) at the bottom; nothing new in the file.

### Studio Art → Pixel Art handoff (v0.18.0)

Export → Send to Pixel Art writes to localStorage key `kdl:handoff:pixel-art`:

```json
{ "kind": "kdl-handoff", "format": "aseprite", "from": "studio-art", "name": "Castle", "sent": 1764590000000,
  "data": "<base64 .aseprite: 32-bit RGBA, one frame, layers bottom first, palette chunk>" }
```

Pixel Art (web only, lab copy v0.7.1, `src/app/handoff.ts`) reads it on start and on the `storage` event, removes the key,
asks "Open the picture?", reads the bytes with its own `.aseprite` reader and saves a new sprite. The same bytes can be saved as
an `.aseprite` file (Export → Send to Pixel Art → Save .aseprite), which Pixel Art's "Open an .aseprite file" and Aseprite open.
Sprites are 8–256 px a side with hard alpha (0 or 255) and the colours reduced by median cut (4–64).

### Pixel Art → Tileset Creator handoff (v0.27.0)

Pixel Art's Export → Send to Tileset Creator saves the sprite, writes this to localStorage key `kdl:handoff:tileset-creator`
and opens `../tileset-creator/`:

```json
{ "kind": "kdl-handoff", "from": "pixel-art", "format": "pixel-art-project", "id": "<Pixel Art project id>", "name": "Hero", "at": 1765800000000 }
```

The sprite is not copied: Tileset Creator reads it from Pixel Art's `kralnu-pixel-labs` database read-only (`js/pixelart.js`),
exactly like Add tiles → From Pixel Art. `js/handoff.js` takes the note once (start, back to the front, `storage` event; notes
over 10 minutes old are dropped). With a map open it goes straight to the slice step; on the home screen it offers a new map
(tile size = the sprite's grid, or the sprite size, up to 128) or one of your maps.

### Pixel Art animation tags (v0.27.0)

`Sprite.tags?: { name, from, to, play: 'loop' | 'once' | 'pingpong', reverse?, color }` – `from`/`to` are frame ids, so tags
follow their frames. In `.aseprite` files they are the standard Tags chunk (0x2018: direction 0 forward, 1 reverse,
2 ping-pong, 3 ping-pong reverse; repeat 1 = Once, 0 = for ever; RGB colour). In the sheet JSON, `meta.frameTags` uses
Aseprite's shape (`direction` words, `#rrggbbff`, `repeat: "1"` for Once). The Godot export (`<name>.tres`, SpriteFrames,
format 3) has `default` (every frame) plus one animation per tag (names lower-case with `_`; ping-pong and reverse written out
as frames; Once = `loop: false`; `speed` 10 with `duration` = ms / 100), over AtlasTexture regions of `<name>-sheet.png`
(relative path: keep both files in the same folder).

### Other tools reading Studio Art

Storyboard (Add a picture → 🖌️ Painting) reads the `meta` and `paintings` stores read-only (never creating the database) and
draws the visible layers with their opacity and blend modes on the paper, at most 1920 px (JPEG, or PNG when see-through).
Stickers made this way have `from: "studio-art"`. Studio Art reads Pixel Art sprites (first frame) and Tileset Creator levels
the same read-only way, through `storyboard/js/sources.js`.

### Layered PSD (Export → PSD)

Photoshop format version 1, 8-bit RGB with transparency, PackBits compression. One layer per Studio Art layer (bottom first),
plus a "Paper" layer at the bottom when the painting has paper; each layer is cropped to its painted pixels and keeps its
name (`luni` Unicode name too), opacity, visibility, "paint inside" (transparency protected) and blend mode (`norm`, `mul `,
`scrn`, `over`, `sLit`, `div `, `colr`, `lum `). The finished picture is stored as the composite image.

## Real save files in the Linux app (v0.28.0)

In the Linux app every tool also keeps its projects as normal files in `~/Kralnu Dev Lab/<Tool>/` (`Studio Art`,
`Pixel Art`, `Tileset Creator`, `Sound Lab`, `Audio Lab`, `Storyboard`). The app's own storage (IndexedDB) is still
where tools work; the folder is kept in step by `shared/labfiles.js` (`mirror`, `dbFiles`) through the bridge in
`linux-app/files.js`. On the website and in the Android app the bridge doesn't exist and nothing changes.

- **Names:** `<project name>.<ext>`, made safe for any system (`safeName`); clashes get ` (2)`, ` (3)`… Renaming a
  project renames its file.
- **Writing:** a moment after each save (0.7 s; Audio Lab 4 s, recordings can be big), atomically (temp file + rename).
- **Deleting:** never outright. Deleting a project, a tool's Reset and the launcher's Reset move files to
  `~/Kralnu Dev Lab/.trash/<Tool>/<time> <name>`.
- **Bringing in:** on the tool's first screen of each start, a file that's new, or newer than the app's copy, comes in;
  a file that can't be read is left alone. Projects with no file yet are written out.
- **`<Tool>/.kdl-index.json`:** `{ kdlIndex: 1, tool, files: { <project id>: { file, mtime, size, modified } } }`,
  which file belongs to which project. Delete it and the next start treats every file as new (copies may appear).
- **Pixel Art:** `.aseprite` files (the same writer as Drive and Export). Pixel Art also reads
  `~/KralnuDrive/Pixel Projects/projects/*.aseprite` (the phone's Drive folder through rclone, read-only): new sprites
  come in, a sprite changed only on the phone is updated, one changed in both places comes in as "(from phone)".
  What it has brought in is remembered in Pixel Art's settings (`kpl.driveImports`).

### `.kdlpack` (every other tool)

An ordinary zip (stored, not compressed; CRC-checked when read), so any zip tool opens it:

| Entry | What |
| --- | --- |
| `kdlpack.json` | `{ kdlpack: 1, saved: <ISO time>, tool, kind, id, name, modified }`. `tool` is the tool id (`studio-art`, `tileset-creator`, `sound-lab`, `storyboard`, `audio-lab`); a tool only reads its own. |
| `record.json` | The project as the tool stores it. Studio Art, Tileset Creator, Sound Lab, Storyboard: `{ rec, meta }` (the project and its home-card details). Audio Lab: `{ project, samples }` (frozen renders left out, as in `.kdlaudio`). |
| `media/<n>.<ext>` | Pictures and sounds the record points at. |

Inside `record.json` some values are marked so they come back as what they were: `{"$blob": "media/3.png", "type":
"image/png"}` (a Blob), `{"$bytes": "media/4.bin", "ctor": "Float32Array"}` (typed arrays and ArrayBuffers),
`{"$date": …}`, `{"$num": "NaN"}`, `{"$map": [[k, v]…]}`, `{"$set": […]}`. A real key starting with `$` is written
`$$…`. Functions and `undefined` are dropped.

## The Yard (main menu)

`shared/yard.js` draws the launcher's background world. Who lives there is in localStorage `kdl:yard:items`, at most 30:

```json
[{ "id": "<Pixel Art project id>", "name": "Chest", "move": "stay|walk|hop|float", "night": false, "flip": false, "x": 0.5, "z": 0.5 }]
```

`x` runs 0-1 across the screen and `z` 0-1 from the back to the front of the grass, so it fits any screen. Only the id is
stored: the picture is read (never written) from Pixel Art's database on the same device. Pixel Art writes the list from Export →
Send to Yard (`pixel-art/source/src/app/yard.ts`). `kdl:yard:settings` is:

```json
{ "on": true, "starters": true,
  "ground": { "id": "<Tileset Creator project>", "name": "…", "top": 1, "under": 2 },
  "backdrop": { "id": "<Studio Art painting>", "name": "…" },
  "radio": { "from": "audio-lab|sound-lab", "id": "<sample or sound>", "name": "…" } }
```

`ground`, `backdrop` and `radio` are null when the Yard uses its own; `top` and `under` are tile numbers. An item can also have
`"sound": { "id": "<Sound Lab sound>", "name": "…" }`. Again only ids are stored, read through `storyboard/js/sources.js` (read-only);
anything deleted from its tool falls back to the Yard's own. A tag called
`open`, `tap`, `poke` or `hit` (or the first one that plays Once) plays on a tap; `idle` and `walk` are used when present.

---

## Voice Lab data shapes (v1)

Voice Lab keeps everything in IndexedDB (`kralnu-voice-lab`: `projects`, `meta`, `presets`, and `takes` = the untouched
recordings as 16-bit mono WAV blobs). The voice, trim and fades are settings applied when previewing or exporting.

### `voice-lines` (`manifest.json` in every exported zip; `manifest.csv` has the same rows)

```json
{ "kdl": 1, "type": "voice-lines", "tool": "voice-lab", "name": "Crystal Circuit",
  "data": { "format": { "sampleRate": 44100, "channels": 1, "bitDepth": 16 },
    "lines": [{ "filename": "crystal-circuit_guard_l007_t2.wav", "project": "Crystal Circuit", "character": "Guard", "lineId": "l007",
      "text": "Halt!", "take": 2, "durationSec": 1.234, "preset": "Knight (modified)", "approved": true,
      "loudnessLufs": -16.1, "peakDbfs": -1.02, "edit": { "start": 0, "end": null, "fadeIn": 0, "fadeOut": 0 },
      "settings": { "pitch": -1, "size": -5, "speed": 100 } }] } }
```
`settings` always holds every slider and switch (keys, ranges and defaults: `voice-lab/js/params.js`). `edit` is in seconds of the
original recording (fades in ms). Notes on a line are direction and are left out (v0.36 and v0.37 had them under `notes`).

### Actor pack (Script → Send to actor: `script.json`, beside `script.txt` and `script.html`)

```json
{ "actorPack": 1, "project": { "id": "…", "name": "Crystal Circuit" }, "created": "2026-12-30T12:00:00.000Z",
  "characters": [{ "id": "…", "name": "Guard", "notes": "gruff" }],
  "lines": [{ "id": "…", "characterId": "…", "file": "guard_07.wav", "text": "Halt!", "notes": "louder" }] }
```
`file` is `<character>_<NN>`: the character exactly as in `voice-lines` file names, then the line's permanent number (the 007 of
`l007`), at least two digits, three once line numbers reach 100. Reading names back: `voice-lab/js/actor.js`. Takes that came in this
way have `source: 'actor'` and the original file name in `name`.

### `voice-presets` (My voices → Export): `{ "presets": [{ "name", "icon", "voice": { …settings } }] }`

### To the other tools
- **Audio Lab's Library** (the lab's shared sound shelf, which Storyboard reads too): finished lines are written straight into
  `kdl-audio-lab` / `samples` with Audio Lab's own storage code, in its normal sample shape, so batches are not held to the 3 MB
  handoff limit. Id `voice-lab-<line id>` (exporting again updates the entry), `origin: 'voice-lab'`, tags `voice` + the character,
  licence "Own recording", and the manifest row under the extra key `voiceLab`.
- **Sound Lab**: the usual `sample` asset in `kdl:handoff:sound-lab` (one line, up to 30 s), with the manifest row under `data.voice`.
- **Project file** (`.kdlvoice`): an ordinary zip holding the project and its takes, the same container as the Linux app's `.kdlpack` save files.
