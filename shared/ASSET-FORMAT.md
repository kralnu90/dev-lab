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
