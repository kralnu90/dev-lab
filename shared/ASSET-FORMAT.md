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
| `tileset`   | tileset-creator  | tileSize, source sprite id, tile list, collision flags   | PNG sheet |
| `tilemap`   | tileset-creator  | tileset id, width, height, layers of tile indexes        | JSON |
| `sfx`       | sound-lab        | synth parameters (so it can be re-edited)                | WAV |
| `track`     | audio-lab        | tempo, patterns, instruments, mix settings               | WAV |
| `storyboard`| storyboard       | scenes, each with image/asset ids, text, sound ids, timing | JSON / PDF |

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
  "origin": "import | starter | recording | take | edit | slice | bounce | sound-lab",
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

**`.kdlaudio` file** = one JSON file for moving a song between devices:
`{ "kdlaudio": 1, "kdl": 1, "type": "project", "tool": "audio-lab", "exported": "ISO date", "project": {…}, "samples": [ sample + "data" ] }`.
Importing never overwrites: the project always comes in as a new copy; samples whose `id` already exists are skipped.

### `stem` (planned, Phase 4)

One WAV per track or group, plus a JSON listing them so the game can fade layers:
```json
{ "kdl": 1, "type": "stem", "tool": "audio-lab", "name": "Battle Theme – drums",
  "data": { "file": "battle-theme_drums_120bpm.wav", "trackIds": ["uuid"], "layer": "Combat",
            "bpm": 120, "loop": { "startSample": 0, "endSample": 352800 }, "parent": "track asset id" } }
```

### Sound Lab → Audio Lab handoff (contract, draft; to be built in Phase 4)

Sound Lab exports `sfx` assets. Audio Lab will import them in two ways:
1. **File:** the user picks a Sound Lab `.json` (`type: "sfx"`). If `data.audio` (base64 WAV) is present it is imported as-is;
   otherwise `data.params` (synth parameters) are re-rendered by Sound Lab's renderer module.
2. **"Send to Audio Lab" button:** the sending tool writes the asset to localStorage key `kdl:handoff:audio-lab`
   (`{ "asset": { …sfx asset… }, "sent": "ISO date" }`). On open, Audio Lab imports it into the Library with
   licence `Own work`, origin `sound-lab`, then deletes the key. The reverse direction uses `kdl:handoff:sound-lab`
   with a `sample`-shaped asset. Keep payloads under ~3 MB (localStorage limit); larger audio should go via the file route.
