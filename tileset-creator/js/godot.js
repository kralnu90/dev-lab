// Godot 4 export: a TileSet resource (.tres) and one scene (.tscn) per level, as Godot's own text
// formats. Pure string builders (no DOM), unit-tested.
//
// TileSet: one atlas source over the tileset PNG; every tile gets
//   - a square collision polygon on physics layer 0 for solid tiles, and the same marked one_way for platforms
//   - its terrain (one terrain set per terrain: "match corners and sides" for 47-tile sets, "match sides" for 16)
//   - custom data layers for tile properties (one layer per property name)
// Scene: Node2D root → one TileMapLayer per layer (Godot 4.3+), flips as alternative-tile transform
// flags, and an "Objects" Node2D with Marker2D (points) and Area2D + RectangleShape2D (areas), the
// object's type and properties as metadata.
//
// Paths are relative ("forest-tileset.png"), so keep the exported files together in one folder of
// your Godot project. Not done (yet): tile animations (Godot needs frames side by side in the atlas
// and not used as separate tiles) and terrain transitions (exported as plain terrains).
import { EMPTY, layoutCols, tileOf, flagsOf, FLIP_H, FLIP_V, FLIP_D, isPoint } from './model.js';
import { masksFor, N, NE, E, SE, S, SW, W, NW } from './terrain.js';
import { packNames } from './formats.js';

// Godot TileSetAtlasSource transform flags, used in a cell's alternative tile id.
export const GD_FLIP_H = 1 << 12, GD_FLIP_V = 1 << 13, GD_TRANSPOSE = 1 << 14;
const VAR_TYPE = { boolean: 1, int: 2, float: 3, string: 4 }; // Godot Variant.Type

/** A Godot text-format value. */
export function gdValue(v, type) {
  if (type === 'string' || typeof v === 'string') return '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (type === 'float') { const s = String(+v); return /[.e]/.test(s) ? s : s + '.0'; }
  return String(Math.trunc(v));
}
const gdNum = n => { const s = String(Math.round(n * 1000) / 1000); return s; };
const hexColor = (hex, a = 1) => { const n = parseInt(hex.slice(1), 16); return `Color(${gdNum((n >> 16 & 255) / 255)}, ${gdNum((n >> 8 & 255) / 255)}, ${gdNum((n & 255) / 255)}, ${a})`; };
const TERRAIN_COLORS = ['#4fae4a', '#3c8fe0', '#e0c57a', '#c4574b', '#9aa3b8', '#b98ce0', '#e08a3c', '#5fe3c8'];

/** Property name → Godot type across all tiles (mixed types fall back to string). */
function customLayers(p) {
  const types = new Map();
  for (const t of p.tiles) for (const [k, v] of Object.entries(t.props || {})) {
    const ty = typeof v === 'boolean' ? 'boolean' : typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'float') : 'string';
    const was = types.get(k);
    types.set(k, !was || was === ty ? ty : (was === 'int' && ty === 'float') || (was === 'float' && ty === 'int') ? 'float' : 'string');
  }
  return [...types.entries()].map(([name, type]) => ({ name, type }));
}

// Godot peering bit names, in our blob bit order.
const PEERS = [[N, 'top_side'], [NE, 'top_right_corner'], [E, 'right_side'], [SE, 'bottom_right_corner'], [S, 'bottom_side'], [SW, 'bottom_left_corner'], [W, 'left_side'], [NW, 'top_left_corner']];
const SIDE_PEERS = [[1, 'top_side'], [2, 'right_side'], [4, 'bottom_side'], [8, 'left_side']];

export function godotTileSet(p, { image } = {}) {
  const names = packNames(p);
  const cols = layoutCols(p), tw = p.tileW, th = p.tileH, hw = tw / 2, hh = th / 2;
  const layers = customLayers(p);
  const layerIndex = new Map(layers.map((l, i) => [l.name, i]));
  // tile → [terrain set index, mask] (first terrain that uses the tile wins)
  const terrainOf = new Map();
  (p.terrains || []).forEach((tr, si) => { for (const m of masksFor(tr.kind)) for (const t of tr.masks[m] || []) if (!terrainOf.has(t)) terrainOf.set(t, [si, m, tr.kind]); });
  const square = `PackedVector2Array(${-hw}, ${-hh}, ${hw}, ${-hh}, ${hw}, ${hh}, ${-hw}, ${hh})`;

  const tileLines = [];
  p.tiles.forEach((t, i) => {
    const key = `${i % cols}:${Math.floor(i / cols)}/0`;
    tileLines.push(`${key} = 0`);
    if (t.collision === 'solid' || t.collision === 'platform') {
      tileLines.push(`${key}/physics_layer_0/polygon_0/points = ${square}`);
      if (t.collision === 'platform') tileLines.push(`${key}/physics_layer_0/polygon_0/one_way = true`);
    }
    const ter = terrainOf.get(i);
    if (ter) {
      const [si, m, kind] = ter;
      tileLines.push(`${key}/terrain_set = ${si}`, `${key}/terrain = 0`);
      for (const [bit, name] of kind === 'sides' ? SIDE_PEERS : PEERS) if (m & bit) tileLines.push(`${key}/terrains_peering_bit/${name} = 0`);
    }
    for (const [k, v] of Object.entries(t.props || {})) {
      const L = layers[layerIndex.get(k)];
      tileLines.push(`${key}/custom_data_${layerIndex.get(k)} = ${gdValue(L.type === 'string' ? String(v) : v, L.type)}`);
    }
  });

  const res = [`tile_size = Vector2i(${tw}, ${th})`, 'physics_layer_0/collision_layer = 1'];
  (p.terrains || []).forEach((tr, si) => {
    res.push(`terrain_set_${si}/mode = ${tr.kind === 'sides' ? 2 : 0}`,
      `terrain_set_${si}/terrain_0/name = ${gdValue(tr.name)}`,
      `terrain_set_${si}/terrain_0/color = ${hexColor(TERRAIN_COLORS[si % TERRAIN_COLORS.length])}`);
  });
  layers.forEach((l, i) => res.push(`custom_data_layer_${i}/name = ${gdValue(l.name)}`, `custom_data_layer_${i}/type = ${VAR_TYPE[l.type]}`));
  res.push('sources/0 = SubResource("TileSetAtlasSource_main")');

  return [
    '[gd_resource type="TileSet" load_steps=3 format=3]',
    '',
    `[ext_resource type="Texture2D" path=${gdValue(image || names.tilesetPng)} id="1_tiles"]`,
    '',
    '[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_main"]',
    `resource_name = ${gdValue(p.name)}`,
    'texture = ExtResource("1_tiles")',
    `texture_region_size = Vector2i(${tw}, ${th})`,
    ...tileLines,
    '',
    '[resource]',
    ...res,
    '',
  ].join('\n');
}

/** TileMapLayer.tile_map_data bytes: uint16 format (0), then per cell 6 × uint16: x, y, source, atlas x, atlas y, alternative. */
export function tileMapData(p, layer, map = p.map) {
  const cols = layoutCols(p);
  const cells = [];
  for (let i = 0; i < layer.data.length; i++) {
    const v = layer.data[i];
    if (v === EMPTY || v < 0) continue;
    const t = tileOf(v), f = flagsOf(v);
    const alt = (f & FLIP_H ? GD_FLIP_H : 0) | (f & FLIP_V ? GD_FLIP_V : 0) | (f & FLIP_D ? GD_TRANSPOSE : 0);
    cells.push([i % map.w, Math.floor(i / map.w), 0, t % cols, Math.floor(t / cols), alt]);
  }
  const bytes = new Uint8Array(2 + cells.length * 12);
  const dv = new DataView(bytes.buffer);
  dv.setUint16(0, 0, true);
  cells.forEach((c, k) => c.forEach((n, j) => dv.setUint16(2 + k * 12 + j * 2, n & 0xFFFF, true)));
  return bytes;
}
/** Read tile_map_data back (for tests): [[x, y, source, ax, ay, alt]]. */
export function readTileMapData(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
  for (let o = 2; o + 12 <= bytes.length; o += 12) { const c = []; for (let j = 0; j < 6; j++) c.push(dv.getUint16(o + j * 2, true)); out.push(c); }
  return out;
}

/** Godot node names can't contain . : @ / " % and must be unique among siblings. */
export function nodeNamer() {
  const used = new Map();
  return (raw, fallback = 'Node') => {
    let s = String(raw || '').replace(/[.:@/"%\\]/g, '').trim().replace(/\s+/g, '_') || fallback;
    const key = s.toLowerCase();
    const n = used.get(key) || 0;
    used.set(key, n + 1);
    return n ? `${s}${n + 1}` : s;
  };
}

export function godotScene(p, map = p.map, { tileset } = {}) {
  const names = packNames(p, map);
  const out = [], subs = [];
  const layerName = nodeNamer();
  const nodes = [];
  for (const l of map.layers) {
    nodes.push('', `[node name=${gdValue(layerName(l.name, 'Layer'))} type="TileMapLayer" parent="."]`);
    if (!l.visible) nodes.push('visible = false');
    if (l.opacity < 1) nodes.push(`modulate = Color(1, 1, 1, ${gdNum(l.opacity)})`);
    nodes.push(`tile_map_data = PackedByteArray(${Array.from(tileMapData(p, l, map)).join(', ')})`, 'tile_set = ExtResource("1_tileset")');
  }
  if ((map.objects || []).length) {
    const objLayer = layerName('Objects');
    nodes.push('', `[node name=${gdValue(objLayer)} type="Node2D" parent="."]`);
    const objName = nodeNamer();
    for (const o of map.objects) {
      const nm = objName(o.name || `${o.type}_${o.id}`, 'object');
      const meta = [`metadata/type = ${gdValue(o.type)}`, `metadata/id = ${o.id}`, ...Object.entries(o.props || {}).map(([k, v]) => `metadata/${k.replace(/[^\w]/g, '_')} = ${gdValue(v, typeof v === 'number' && !Number.isInteger(v) ? 'float' : undefined)}`)];
      if (isPoint(o)) {
        nodes.push('', `[node name=${gdValue(nm)} type="Marker2D" parent=${gdValue(objLayer)}]`, `position = Vector2(${o.x}, ${o.y})`, ...meta);
      } else {
        const id = `RectangleShape2D_${o.id}`;
        subs.push('', `[sub_resource type="RectangleShape2D" id="${id}"]`, `size = Vector2(${o.w}, ${o.h})`);
        nodes.push('', `[node name=${gdValue(nm)} type="Area2D" parent=${gdValue(objLayer)}]`, `position = Vector2(${o.x + o.w / 2}, ${o.y + o.h / 2})`, ...meta,
          '', `[node name="CollisionShape2D" type="CollisionShape2D" parent=${gdValue(objLayer + '/' + nm)}]`, `shape = SubResource("${id}")`);
      }
    }
  }
  const subCount = subs.filter(l => l.startsWith('[sub_resource')).length;
  out.push(`[gd_scene load_steps=${2 + subCount} format=3]`, '',
    `[ext_resource type="TileSet" path=${gdValue(tileset || names.godotTileset)} id="1_tileset"]`,
    ...subs, '',
    `[node name=${gdValue(nodeNamer()(map.name, 'Level'))} type="Node2D"]`,
    ...nodes, '');
  return out.join('\n');
}
