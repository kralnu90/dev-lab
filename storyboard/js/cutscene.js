// 🎮 Game cutscene: the board as files a game can play – cutscene.json (panels, timing, camera, transitions,
// dialogue with times and colours, sound cues, choices), one picture per panel, the sounds, and a ready-made
// Godot 4 player script. cutsceneData() is pure, so Node tests check the format.
import { aspectOf, totalDuration, cameraAt, ZOOM, transitionSec, lineTimes, castColor, dbToGain, fileBase, MOVES } from './model.js';

export const CUTSCENE_FORMAT = 'kdl-cutscene';
export const CUTSCENE_VERSION = 1;

const audioExt = blob => ({ 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac', 'audio/webm': 'webm' }[blob.type] || 'wav');

/**
 * The cutscene description and the list of sound files it needs.
 * Returns { data, images: [{ name, panel }], sounds: [{ name, blob }] }.
 */
export function cutsceneData(board) {
  const a = aspectOf(board.aspect);
  const pad = String(board.panels.length).length;
  const index = new Map(board.panels.map((p, i) => [p.id, i]));
  const sounds = [], soundName = new Map(), used = new Set();
  const nameFor = ref => {
    if (soundName.has(ref.blob)) return soundName.get(ref.blob);
    let base = fileBase(ref.name), n = `audio/${base}.${audioExt(ref.blob)}`, k = 2;
    while (used.has(n)) n = `audio/${base}-${k++}.${audioExt(ref.blob)}`;
    used.add(n); soundName.set(ref.blob, n); sounds.push({ name: n, blob: ref.blob });
    return n;
  };
  const images = [];
  const panels = board.panels.map((p, i) => {
    const image = `images/panel-${String(i + 1).padStart(pad, '0')}.png`;
    images.push({ name: image, panel: p });
    const next = p.next === 'end' ? -1 : p.next ? (index.get(p.next) ?? -1) : (i + 1 < board.panels.length ? i + 1 : -1);
    return {
      index: i, id: p.id, image, duration: p.duration,
      scene: p.scene || '', shot: p.shot, action: p.action, notes: p.notes,
      camera: { move: p.move, zoom: ZOOM },
      transition: { type: p.transition, time: Math.round(transitionSec(p) * 1000) / 1000 },
      dialogue: lineTimes(p).map(l => ({ who: l.who, line: l.line, color: castColor(board, l.who) || '', start: l.start, end: l.end })),
      sounds: (p.sounds || []).map(x => ({ file: nameFor(x.ref), at: Math.min(x.at, p.duration), volume: Math.round(dbToGain(x.gainDb) * 1000) / 1000, volume_db: x.gainDb })),
      choices: p.choices.map(c => ({ label: c.label, goto: index.get(c.to) ?? -1 })),
      next,
    };
  });
  const data = {
    format: CUTSCENE_FORMAT, version: CUTSCENE_VERSION,
    name: board.name, width: a.w, height: a.h, start: 0,
    duration_linear: totalDuration(board),
    cast: (board.cast || []).map(c => ({ name: c.name, color: c.color })),
    music: board.music ? { file: nameFor(board.music.ref), volume: Math.round(dbToGain(board.music.gainDb) * 1000) / 1000, volume_db: board.music.gainDb, loop: true, fade_out: board.music.fadeOut } : null,
    camera_moves: MOVES.map(m => m.id),
    panels,
  };
  return { data, images, sounds };
}

export function readme(board) {
  return `${board.name} – game cutscene from Kralnu Dev Lab Storyboard v${typeof KDL !== 'undefined' ? KDL.VERSION : ''}

What's inside
  cutscene.json   panels in order: picture, time, camera move, transition, dialogue (with start/end
                  times and the speaker's colour), sound cues, choices and where each panel goes next
  images/         one picture per panel (${aspectOf(board.aspect).w} x ${aspectOf(board.aspect).h})
  audio/          every sound and the music used
  godot/cutscene_player.gd   a ready-made player for Godot 4

Godot 4 (4.2 or newer)
  1. Copy this whole folder into your project, e.g. res://cutscenes/${fileBase(board.name)}/
  2. Add a Control node (full screen), attach godot/cutscene_player.gd
  3. In the Inspector set "Cutscene Path" to the cutscene.json in that folder
  4. It plays on its own (or untick Autoplay and call play()). Signals: finished, choice_made(label, panel)
  Space / Enter (ui_accept) skips to the end of the current panel; Escape (ui_cancel) skips the cutscene.

Other engines
  Read cutscene.json: start at "start", show panels[i].image for panels[i].duration seconds, then go to
  panels[i].next (-1 = the end) – or, if panels[i].choices is not empty, let the player pick and go to
  choices[k].goto. Camera moves zoom to camera.zoom (1.18x) and back, or pan across with the picture at
  that zoom, eased in and out. Transitions: "fade" cross-fades from the previous picture, "black" fades up
  from black, over transition.time seconds. Sounds play "at" seconds into their panel.

Made by you: no licence needed.
`;
}

/** Everything as zip entries (the caller makes the zip). renderPanel(panel) → PNG Blob. */
export async function cutsceneFiles(board, renderPanel) {
  const { data, images, sounds } = cutsceneData(board);
  const files = [{ name: 'cutscene.json', data: JSON.stringify(data, null, 2) }];
  for (const im of images) files.push({ name: im.name, data: await renderPanel(im.panel) });
  for (const s of sounds) files.push({ name: s.name, data: s.blob });
  files.push({ name: 'godot/cutscene_player.gd', data: GODOT_PLAYER });
  files.push({ name: 'README.txt', data: readme(board) });
  return files;
}

/** Camera maths in the Godot script mirrors cameraAt() in model.js (checked by a unit test on the numbers). */
export const cameraSamples = () => MOVES.map(m => ({ move: m.id, at: [0, 0.25, 0.5, 1].map(u => cameraAt(m.id, u, 0)) }));

export const GODOT_PLAYER = String.raw`# Cutscene player for Godot 4 – made by Kralnu Dev Lab Storyboard.
# Attach to a full-screen Control. Set cutscene_path to the exported cutscene.json.
# Signals: finished, choice_made(label, panel_index). Call play() if autoplay is off.
extends Control
class_name CutscenePlayer

signal finished
signal choice_made(label: String, panel_index: int)

@export_file("*.json") var cutscene_path: String = ""
@export var autoplay: bool = true
@export var show_subtitles: bool = true
@export var skippable: bool = true
@export var music_bus: StringName = &"Master"
@export var sound_bus: StringName = &"Master"

const ZOOM_DEFAULT := 1.18

var data: Dictionary = {}
var base_dir: String = ""
var panels: Array = []
var index: int = -1
var time: float = 0.0
var playing: bool = false

var _cast: Dictionary = {}
var _textures: Dictionary = {}
var _started: Dictionary = {}
var _frame: Control
var _prev: TextureRect
var _cur: TextureRect
var _black: ColorRect
var _scene: Label
var _subs: RichTextLabel
var _choices: VBoxContainer
var _music: AudioStreamPlayer
var _had_prev: bool = false


func _ready() -> void:
	clip_contents = true
	_frame = Control.new()
	_frame.set_anchors_preset(Control.PRESET_FULL_RECT)
	_frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_frame.clip_contents = true
	add_child(_frame)
	_prev = _make_picture()
	_cur = _make_picture()
	_black = ColorRect.new()
	_black.color = Color.BLACK
	_black.set_anchors_preset(Control.PRESET_FULL_RECT)
	_black.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_black.modulate.a = 0.0
	add_child(_black)
	_scene = Label.new()
	_scene.set_anchors_preset(Control.PRESET_CENTER)
	_scene.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_scene.grow_vertical = Control.GROW_DIRECTION_BOTH
	_scene.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_scene.add_theme_font_size_override("font_size", 40)
	_scene.add_theme_color_override("font_outline_color", Color.BLACK)
	_scene.add_theme_constant_override("outline_size", 10)
	_scene.visible = false
	add_child(_scene)
	_subs = RichTextLabel.new()
	_subs.bbcode_enabled = true
	_subs.fit_content = true
	_subs.scroll_active = false
	_subs.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_subs.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	_subs.offset_left = 40
	_subs.offset_right = -40
	_subs.offset_top = -120
	_subs.offset_bottom = -24
	_subs.add_theme_font_size_override("normal_font_size", 26)
	_subs.add_theme_font_size_override("bold_font_size", 26)
	_subs.add_theme_color_override("font_outline_color", Color.BLACK)
	_subs.add_theme_constant_override("outline_size", 8)
	add_child(_subs)
	_choices = VBoxContainer.new()
	_choices.set_anchors_preset(Control.PRESET_CENTER)
	_choices.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_choices.grow_vertical = Control.GROW_DIRECTION_BOTH
	_choices.custom_minimum_size = Vector2(360, 0)
	_choices.add_theme_constant_override("separation", 10)
	_choices.visible = false
	add_child(_choices)
	_music = AudioStreamPlayer.new()
	_music.bus = music_bus
	_music.finished.connect(_on_music_finished)
	add_child(_music)
	if autoplay and cutscene_path != "":
		play()


func _make_picture() -> TextureRect:
	var r := TextureRect.new()
	r.set_anchors_preset(Control.PRESET_FULL_RECT)
	r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_frame.add_child(r)
	return r


## Load a cutscene.json. Returns false (and prints why) if it can't.
func load_cutscene(path: String) -> bool:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		push_error("Cutscene: can't open %s" % path)
		return false
	var parsed = JSON.parse_string(f.get_as_text())
	if typeof(parsed) != TYPE_DICTIONARY or parsed.get("format", "") != "kdl-cutscene":
		push_error("Cutscene: %s is not a Storyboard cutscene" % path)
		return false
	data = parsed
	base_dir = path.get_base_dir()
	panels = data.get("panels", [])
	_cast.clear()
	for c in data.get("cast", []):
		_cast[str(c.get("name", "")).to_lower()] = str(c.get("color", ""))
	return true


func play() -> void:
	if panels.is_empty() and not load_cutscene(cutscene_path):
		return
	var m = data.get("music")
	if typeof(m) == TYPE_DICTIONARY:
		var stream = _load(str(m.get("file", "")))
		if stream:
			_music.stream = stream
			_music.volume_db = float(m.get("volume_db", -6.0))
			_music.play()
	_had_prev = false
	_go(int(data.get("start", 0)))


## Skip the rest of the cutscene.
func skip() -> void:
	_finish()


func _go(i: int) -> void:
	if i < 0 or i >= panels.size():
		_finish()
		return
	_had_prev = index >= 0
	if _had_prev:
		_prev.texture = _cur.texture
		_prev.scale = _cur.scale
		_prev.position = _cur.position
	index = i
	time = 0.0
	_started.clear()
	var p: Dictionary = panels[i]
	_cur.texture = _texture(str(p.get("image", "")))
	var sc := str(p.get("scene", ""))
	_scene.text = sc
	_scene.visible = sc != ""
	_subs.text = ""
	playing = true


func _process(delta: float) -> void:
	if not playing or index < 0:
		return
	time += delta
	var p: Dictionary = panels[index]
	var dur: float = maxf(0.01, float(p.get("duration", 3.0)))
	_apply_camera(_cur, p, clampf(time / dur, 0.0, 1.0), index)
	# transition in
	var tr: Dictionary = p.get("transition", {})
	var tt := float(tr.get("time", 0.0))
	var kind := str(tr.get("type", "cut"))
	var k: float = 1.0 if tt <= 0.0 else clampf(time / tt, 0.0, 1.0)
	if kind == "black" or not _had_prev:
		_black.modulate.a = 1.0 - k if tt > 0.0 else 0.0
		_prev.visible = false
		_cur.modulate.a = 1.0
	else:
		_black.modulate.a = 0.0
		_prev.visible = k < 1.0
		_cur.modulate.a = k
	# scene title for the first 2.5 s
	_scene.visible = str(p.get("scene", "")) != "" and time < minf(2.5, dur * 0.6)
	# sound cues
	var cues: Array = p.get("sounds", [])
	for n in cues.size():
		if not _started.has(n) and time >= float(cues[n].get("at", 0.0)):
			_started[n] = true
			_play_sound(cues[n])
	# subtitles
	if show_subtitles:
		var text := ""
		for l in p.get("dialogue", []):
			if time >= float(l.get("start", 0.0)) and time < float(l.get("end", 0.0)):
				var who := str(l.get("who", ""))
				var col := str(l.get("color", ""))
				if col == "":
					col = "#ffb547"
				text = ("[b][color=%s]%s:[/color][/b] " % [col, who] if who != "" else "") + str(l.get("line", ""))
		if _subs.text != text:
			_subs.text = text
	if time >= dur:
		_end_panel(p)


func _end_panel(p: Dictionary) -> void:
	var choices: Array = p.get("choices", [])
	if choices.is_empty():
		_go(int(p.get("next", -1)))
		return
	playing = false
	for c in _choices.get_children():
		c.queue_free()
	for c in choices:
		var b := Button.new()
		b.text = str(c.get("label", ""))
		b.custom_minimum_size = Vector2(0, 48)
		b.pressed.connect(_on_choice.bind(str(c.get("label", "")), int(c.get("goto", -1))))
		_choices.add_child(b)
	_choices.visible = true
	if _choices.get_child_count() > 0:
		_choices.get_child(0).call_deferred("grab_focus")


func _on_choice(label: String, goto: int) -> void:
	_choices.visible = false
	choice_made.emit(label, goto)
	_go(goto)


func _apply_camera(r: TextureRect, p: Dictionary, u: float, seed_value: int) -> void:
	var cam: Dictionary = p.get("camera", {})
	var move := str(cam.get("move", "static"))
	var zoom := float(cam.get("zoom", ZOOM_DEFAULT))
	var e := 2.0 * u * u if u < 0.5 else 1.0 - pow(-2.0 * u + 2.0, 2.0) / 2.0
	var m := (zoom - 1.0) / 2.0
	var s := 1.0
	var off := Vector2.ZERO
	match move:
		"zoom-in":
			s = 1.0 + (zoom - 1.0) * e
		"zoom-out":
			s = zoom - (zoom - 1.0) * e
		"pan-left":
			s = zoom
			off.x = -m + 2.0 * m * e
		"pan-right":
			s = zoom
			off.x = m - 2.0 * m * e
		"pan-up":
			s = zoom
			off.y = -m + 2.0 * m * e
		"pan-down":
			s = zoom
			off.y = m - 2.0 * m * e
		"shake":
			var a := 0.025 * pow(1.0 - u, 1.5)
			var ph := u * 60.0 + float(seed_value)
			s = 1.06
			off = Vector2(a * sin(ph * 1.7), a * cos(ph * 2.3))
	var size := _frame.size
	r.pivot_offset = size / 2.0
	r.scale = Vector2(s, s)
	r.position = off * size


func _play_sound(cue: Dictionary) -> void:
	var stream = _load(str(cue.get("file", "")))
	if stream == null:
		return
	var pl := AudioStreamPlayer.new()
	pl.stream = stream
	pl.bus = sound_bus
	pl.volume_db = float(cue.get("volume_db", 0.0))
	pl.finished.connect(pl.queue_free)
	add_child(pl)
	pl.play()


func _on_music_finished() -> void:
	if playing or _choices.visible:
		_music.play() # loop under the whole cutscene


func _finish() -> void:
	if index == -2:
		return
	playing = false
	index = -2
	_choices.visible = false
	var m = data.get("music")
	if _music.playing and typeof(m) == TYPE_DICTIONARY and m.get("fade_out", true):
		var tw := create_tween()
		tw.tween_property(_music, "volume_db", -60.0, 1.0)
		tw.tween_callback(_music.stop)
	else:
		_music.stop()
	finished.emit()


func _unhandled_input(event: InputEvent) -> void:
	if not skippable or index < 0:
		return
	if event.is_action_pressed("ui_cancel"):
		get_viewport().set_input_as_handled()
		skip()
	elif event.is_action_pressed("ui_accept") and playing:
		get_viewport().set_input_as_handled()
		time = float(panels[index].get("duration", 0.0))


func _texture(file: String) -> Texture2D:
	if _textures.has(file):
		return _textures[file]
	var t = _load(file)
	_textures[file] = t
	return t


func _load(file: String):
	if file == "":
		return null
	var path := base_dir.path_join(file)
	if not ResourceLoader.exists(path):
		push_warning("Cutscene: missing %s (copy the whole exported folder into the project)" % path)
		return null
	return load(path)
`;
