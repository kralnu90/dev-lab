# Kralnu Dev Lab – changelog

Every release, newest first. Written from the What's New list in `index.html` by `scripts/changelog.mjs`;
each GitHub release (https://github.com/kralnu90/dev-lab/releases) carries its own entry in its notes.

## v0.38.0

**📤 Voice Lab works with a voice actor.** **Send to actor** on the Script screen saves one ZIP with your script, your direction and the exact file name for every line. Pass it on however you like. When the recordings come back, **Import actor takes** (the files, or one ZIP) puts each on the right line and **shows you every match before anything is added**. Nothing you have recorded or approved is replaced. Notes on a line are now direction only and stay out of exports.

## v0.37.0

**🎯 Voice Lab fits its female voices to you.** **Test my voice** now measures how deep your voice is, and Female Lead, Female Soft, Villainess, Elder Woman, Elf and Witch aim for where a woman's voice really sits, instead of a fixed step up from yours. A big change for deep voices. Female Lead and Female Soft are also stronger without it. Characters you already made **keep their sound** until you tap **Use the new ones**. Every other voice is exactly as it was.

## v0.36.0

**🎙️ Voice Lab is here: record your voice, become the whole cast.** The lab's seventh tool. Paste a script (GUARD: Halt!), record it line by line from big teleprompter text, and turn your own voice into **18 game characters**: heroines, a villainess, elf, witch, goblin, orc, demon, ghost, robot and more. Pitch, **voice size** and speed are separate controls, so a higher voice isn't a chipmunk, and you can **hold a button to hear the original** at any moment. Try **🎤 Test my voice** first: one recording, six characters, under a minute. Then approve the lines you like and export them all at once: evenly loud WAVs with tidy names, plus a list of every line and its settings. Lines can also go straight to Audio Lab's Library (Storyboard sees them too) or Sound Lab. Works offline, and **your recordings never leave your device**.

## v0.35.0

**🧩 Blocks in Audio Lab: build a tune by stacking loops.** A new tab with 36 ready-made dance blocks (drums, bass, chords, leads, FX and vocals) and 8 lanes to stack them on. **Tap a block to hear it**, tap a lane to drop it in, or drag it there; hold a block and drag to move it. While the song plays, a block you tap joins in, in time. Blocks are made in **your song's tempo and key** and follow the same chords, so they fit together, and changing either remakes them all to match. **＋ Your own** in Vocals adds your voice or anything from your Library. It's a normal song underneath, so Arrange, the Mixer and Export all work on it, and the blocks are free to use in your games. New here? Try ⋯ → Open the demo tune. Also fixed: **track colours** now show in Arrange, the Mixer and Game, synth notes no longer start with a tiny blip at the wrong pitch, and the Export and CPU panels no longer show a stray "null".

## v0.34.0

**🎹 Audio Lab's Keys, made for phones and tablets.** The keyboard can be **hidden, small or big** (tap 🎹, or drag the grip to any height), and Edit and Play remember their own size: on a phone it starts hidden in Edit, so the piano roll gets the screen. The roll now opens **on your notes** and follows the playhead. A strip above the keys has a big **● Record** that plays straight onto the track you're on (count-in, it makes the clip, the button counts your notes, one Undo removes the take), with **＋ Add** or **↺ Replace** takes (Replace wipes the old notes as the playhead passes) and an optional "tidy the timing". **⏺ Capture** keeps what you just played without having pressed Record: noodle, like it, tap Capture. Also: the drum grid fits all 16 steps on a phone and fills a tablet, the toolbar no longer runs off the edge (extras under ⋯ on a phone), Play mode keeps room to see what you record, the song name is no longer hidden on tablets, and fewer messages pile up over the controls.

## v0.33.0

**Merging layers in Studio Art**: Layers now has labelled **⤓ Merge down** and new **⧈ Merge visible** buttons (every showing layer into one; hidden layers stay, it asks first). Merge down also no longer fades the top layer when the layer under it is see-through: the merged layer looks the same as the two did. Undo splits them again.

## v0.32.0

**Merge layers in Pixel Art**: in Layers, **Merge down** joins the layer you're on with the one under it, and **Merge visible** joins every layer that's showing into one (hidden layers are left alone). Both work in every frame of an animation and keep the picture looking exactly the same: a half see-through layer is blended in as you see it. Undo splits them again.

## v0.31.0

**📋 Copy and paste between the tools.** Copy something in Pixel Art, Studio Art, Tileset Creator or Storyboard and paste it into any of the others. **Pixel Art** has Copy, Cut and Paste in the Select menu (or Ctrl+C / X / V): it copies the selection, or the whole layer, and a paste lands in the middle ready to drag (too big for the sprite? it's shrunk to fit). **Studio Art** pastes onto a new layer, and pixel art comes in big and crisp, not blurry. **Tileset Creator** turns a pasted picture into tiles (also 📋 Paste in Add tiles), and copying an area of a map copies its picture too. **Storyboard** pastes it as a sticker on the panel, and copies the picked sticker or the whole panel. The clipboard is kept when you switch tools or close the app, and where the browser or app allows it what you copy also goes on your device's clipboard, so a screenshot can be pasted straight in with Ctrl+V.

## v0.30.0

**🌱 The Yard**: the empty space on the main menu is now a little pixel world. The sky follows the real time of day (sunrise, sunset, stars, and a lit window late at night), and **your own sprites can live in it**: in Pixel Art, press Export → **Send to Yard** and choose whether it stays put, walks, hops or floats, or only comes out at night. Animations play, and tapping a sprite makes it jump, or plays its "open" or "tap" tag if it has one (so a treasure chest can open). Drag a sprite sideways to move it. Redraw it in Pixel Art and the Yard shows the new version. The other tools can join in too: use your **Tileset Creator** tiles as the ground, a **Studio Art** painting as the backdrop (it gets dark at night), a **Sound Lab** sound for when a sprite is tapped, and a little **radio** that plays your Audio Lab music (always off until you tap it). Tap the signpost (or Settings → The Yard) to choose them, see who lives there, or switch it off. It fits small phones both ways up: on a phone turned sideways the tools now sit in one row. Your sprites stay on your device, and each device has its own Yard.

## v0.29.1

After an update, the main menu now says **✅ Updated to v…** once, with a button to What's New. (This is also the first update the Android app installs by itself.)

## v0.29.0

**📲 The Android app updates itself**, like the Linux app: when it says there's a new version, press **Update**. It downloads the new version inside the app (with a progress bar), checks it's the genuine file, then Android asks "install an update to this app?": tap Install and your work stays. The first time, Android asks you to allow the Dev Lab to install its updates (one switch; the app takes you there). No more APK files piling up in Downloads: the download is tidied away after the update. Pixel Art's Update button does the same.

## v0.28.1

Fixed a false "could not load some of its files" box on the main menu when Settings was opened straight after starting.

## v0.28.0

**📂 Real save files in the Linux app**: every tool now also keeps your work as normal files in **~/Kralnu Dev Lab**, one folder per tool (Pixel Art sprites as .aseprite files you can open in Aseprite; paintings, maps, sounds, songs and storyboards as .kdlpack files). They're written a moment after each save, follow your project's name, and go to ~/Kralnu Dev Lab/.trash (never deleted outright) when you delete a project or reset. Copy a file into the folder, or change it with another program, and it comes into the tool the next time you open it. **Pixel Art also brings in the sprites from your phone**: anything the Android app saved to Google Drive (through the ~/KralnuDrive folder) appears in Pixel Art on the laptop and is saved here too; the laptop never writes to Drive. Settings shows where the files are, with an 📂 Open folder button. The website and Android app work as before.

## v0.27.1

Android app: Google Drive sign-in in Pixel Art works. The sign-in step that asks for Drive access was refused with "you cannot use scopes without modifying the main activity"; the app now passes Google's answer back as the sign-in plugin needs.

## v0.27.0

**🎬 Animation in Pixel Art**: **tags** (frame menu → Tags: name a run of frames like "walk" or "idle", choose Loop, Once or Ping-pong, see them as coloured bars on the timeline, and hold ▶ to play just one); a **Godot export** (sprite sheet + a SpriteFrames .tres with one animation per tag, ready for an AnimatedSprite2D); tags in the .aseprite file and the sheet JSON; **Send to Tileset Creator** (opens your sprite there, ready to cut into tiles, in a new map or one of yours); and **touch and hold** the drawing to pick a colour. Pixel Art's How to use now covers all the new tools.

## v0.26.0

**🌗 Shading brushes in Studio Art**: ☀️ Lighten and 🌑 Darken, in a new Shading group in Brushes. Brush over what's already painted to light it up or shade it without picking a colour, with warm light and cool shadow (Hue shift in the brush's ⚙️ Settings); Opacity sets how far one stroke goes. And **🎨 Practice tools in Pixel Art**: a **Shade brush** (in the Draw group) that moves each pixel you brush one step lighter or darker along your palette, staying in the same colour family (or following your palette order); a **shade ramp maker** in Palette → Mix that builds shadows and highlights around a colour with hue shifting (cool shadows, warm light); and, in the 👁 View menu, **Check my pixels** (circles stray pixels, doubled corners and lumpy curves, on thin lines and around solid shapes, and lists colours that look almost the same so you can keep one of each pair), a **Greyscale check** to see your light and dark values, and a **1× preview** that shows your sprite at actual size in the corner while you work. New tools too: a **Dither brush** (25/50/75% patterns), **Replace colour**, **Lasso** and **Magic wand** selections (add and take away), **Outline** (inside or outside your shapes), and **Turn & size** (rotate, flip, half and double, crisp). Plus **Recolour** (hue shift): turn a green slime red or blue with the shading kept, with a live preview, on a layer, every frame, a selection or just one colour family, and the palette follows.

## v0.25.2

**🐧 The Linux app updates itself**: when it says there's a new version, press **Update**. It downloads the new version, checks it's the genuine file, asks for your password and installs it over the old one (no uninstalling first), then restarts. The AppImage swaps itself for the new one too.

## v0.25.1

**🎨 Pixel Art tidied up**: it now has one name (Pixel Art) and the same version number as the rest of the lab, and it's rebuilt from its source code automatically, with its own tests and the lab's Pixel Art tests run every time it changes. No more hand-patched files. Nothing changes in how you use it.

## v0.25.0

**🏛️ Perspective scenes in Studio Art**: four backgrounds to draw over in the Practice library, a room, a dungeon corridor and a forest path (one-point) and a street corner (two-point). Each opens with the horizon and vanishing points marked, a faint blockout of the scene in true perspective, and the perspective guide already set up so your lines snap to it, plus a coach that teaches eye level, vanishing points and why far things get smaller and paler. Pixel versions open in Pixel Art at 128 × 96 or 256 × 192. **⭐ My templates**: save your own outlines to the Practice library (a layer of any painting, a Pixel Art sprite, or a photo of line art on paper) with a name, notes and colours, then practise on them as often as you like, with the light from any side. Save them to a file to take them to your other devices. **✨ Materials at any light**: metal, glass, gems, wood, cloth, water and fur now follow the light dial, with the example repainted for it. **👾 Hand-pixelled 16 × 16** versions of the small Practice outlines. **📅 Daily challenge**: draw it smooth in Studio Art with a coach, and move your history between phone, tablet and laptop with a code.

## v0.24.0

**🧍 Better pose mannequins**: three-quarter views, clearer side views and 7 new poses (kneeling, crouching, casting, drawing a bow, lying down and more), normal and chibi. **📅 Daily pixel challenge in Studio Art**: paste the brief from your chat (or use the built-in one) and it goes straight into Pixel Art with the canvas set, the palette ready and the brief in a card you can tuck away, then submit before midnight for an image named for the day (one go per day), with your scores, lessons and streak kept in a history. **🎞️ Sprite sheets in the Practice library**: walk, run, sword attack and idle cycles with a mannequin in every frame (same ground line, so nothing jitters) and a ▶️ preview that plays them, expression sheets (normal and chibi) with face guide lines and peekable hints, an item-icon sheet with safe areas and ghost outlines, and a seamless 16-tile terrain set. Paint them in Studio Art or open them in Pixel Art at 16, 32 or 64 pixels per frame.

## v0.23.1

**← Back button in Pixel Art**: Pixel Art's home screen now shows "← Dev Lab" in the Android and Linux apps too, so you can get back to the main menu without closing the app.

## v0.23.0

**🖍️ Practice library in Studio Art**: 21 ready-made outlines to practise shading, shadows and colouring on (basic forms like a sphere, cube and cylinder; objects like an apple, potion bottle, treasure chest, sword and crystal; and characters: a slime, ghost, chick, cat, frog, bat and a little knight). Choose where the light comes from (or drag the sun anywhere round a full circle, even from below) and the page opens with the outline locked on top, a ☀️ showing the light, and a shading guide for that light you can peek at, plus a coach card that walks you through it with colours picked for you. Also: 8 material studies (metal, glass, gems, wood, cloth, water, fur) with finished examples, 18 pose mannequins (normal and chibi) to draw your own characters over, and 11 palettes in the colour picker. Pixel versions (16 × 16 up to 128 × 128) open in Pixel Art with a clean one-pixel outline and the guide on a hidden layer; Pixel Art in the Android app now accepts pictures sent from Studio Art.

## v0.22.0

**🎓 Art School in Studio Art**: a step-by-step drawing course for people who have never drawn before. 17 lessons in 5 units (first marks, seeing shapes, light and shadow, colour, putting it together) from confident lines to your first finished sunset painting. Each lesson opens a practice page with a faint blue guide and a coach card that explains each step and picks the right brush, colour or check for you. Plus a beginner's handbook, a daily 5-minute warm-up and a drawing idea for every day.

## v0.21.1

Linux app: the .deb now keeps Chromium's security sandbox switched on (on Pop!_OS and Ubuntu 24.04 it installs a small AppArmor rule for the app, and removes it again if you uninstall).

## v0.21.0

**The lab is now a Linux app too.** On the dev-lab Releases page on GitHub, download the .deb for Pop!_OS, Ubuntu, Debian and Mint (open it with your software installer), or the AppImage for any other Linux. Every tool is inside, it works offline, saving uses the normal Save dialog, and links open in your browser.

## v0.20.1

Studio Art's colour picker now works like Pixel Art's: a colour wheel with Brightness, Hue and Saturation sliders, a hex box and your recent colours as dots on the wheel.

## v0.20.0

**Studio Art pro tools**, in the website and the Android app. Six ways to select (rectangle, ellipse, lasso, polygon, magic wand, same colour) that add, subtract and overlap, with feather, grow and shrink. 34 brushes in groups, including watercolour with wet edges, oil bristles, gouache, G-pen, brush pen, spray, splatter, stipple, hatching, fur, leaves, grass, clouds, sparkles, glow and neon. Backgrounds: textured papers, skies, grids, comic and manga pages, storyboard frames. Perspective guides (1, 2 and 3-point, isometric) that your strokes snap to. Animation: layers become frames with onion skins, holds and playback, saved as GIF, sprite sheet, frames or video. Plus filters (blur, sharpen, noise, posterise, pixelate, invert), text, and hold-to-straighten lines. On the website, updates now arrive properly: a new version never mixes in old files, and if the lab updates while it's open a banner asks you to reload.

## v0.19.3

Android app: opening a tool now opens that tool. Before, the app showed the launcher page without its styles instead (every menu panel open at once).

## v0.19.2

Android app: fix for the menu showing every panel at once with no styling on some phones (seen on a Pixel 10 with Android 17). If the lab ever can't load its files it now says so on screen instead of showing a broken page.

## v0.19.1

Android app: removed advertising and install-tracking permissions that a Google sign-in library added. The lab has no ads and never tracks you.

## v0.19.0

**The lab is now an Android app.** Download the APK from the dev-lab Releases page on GitHub and install it: every tool is inside, so it works offline from the first launch. In the app, saving or exporting a file opens Android's share sheet (Save to Files, Drive and more), and Update takes you to the newest APK.

## v0.18.0

**Studio Art is complete** (part 3 of 3). Bring a Pixel Art sprite or a Tileset Creator level in as a layer with crisp pixels. Send a painting to Pixel Art as pixel art, and use your paintings as Storyboard backgrounds and stickers. Export a layered PSD for Photoshop, Krita, GIMP or Photopea. Watch a timelapse of your painting and save it as a video. Sketch lots of ideas on a thumbnail sheet and paint your favourite big, with composition guides and greyscale and squint checks.

## v0.17.0

**Studio Art: more ways to paint** (part 2 of 3). Select with a rectangle or lasso, then move, resize, turn, flip, copy and paste. Draw lines, rectangles, ellipses and gradients. Mirror your painting with symmetry. New smudge, charcoal and calligraphy brushes, with settings for every brush. Adjust colours, turn the canvas with two fingers, flip the view, keep a reference picture beside your work, and press and hold to pick a colour.

## v0.16.0

**New tool: Studio Art** (part 1 of 3). Paint and draw concept art with layers: pencil, ink pen, marker, paint, airbrush and erasers that follow pen pressure and steady your lines, a colour picker with recent colours, eyedropper and paint bucket, up to 30 layers with opacity, blend modes, lock and "paint inside". Pinch or scroll to zoom, two fingers to move, two-finger tap to undo. Export PNG, JPG or every layer.

## v0.15.0

**Storyboard is complete** (part 3 of 3). Story choices: end a panel with up to 4 choices that jump to other panels (▶ Play stops and asks), or jump or end the story, and the board warns you about panels nothing leads to. Export the animatic as a video with its sound and subtitles, or as a game cutscene: pictures, sounds and a cutscene file with a ready-made Godot 4 player.

## v0.14.0

**Storyboard: bring in the other tools** (part 2 of 3). Put sounds from Sound Lab, Audio Lab or a file on any panel, add music under the whole board, and hear it all in time when you press ▶. Place stickers from Pixel Art (animated sprites move), picture files or Tileset Creator levels, then move, resize, flip and turn them. Use a level as a panel's background. Add a cast with a colour for each character, and scene headings that group panels and show as title cards.

## v0.13.0

**New tool: Storyboard** (part 1 of 3). Plan cutscenes, intros and comics panel by panel: sketch on each panel (pen pressure, marker, eraser, undo) over a picture of your own, with a faint copy of the last panel to keep shots lined up. Give panels a shot type, camera move, time, transition, action and dialogue, then press ▶ to watch it as an animatic with zooms, pans, fades and subtitles. Print it or save a PDF, make a contact sheet, download every panel as PNGs, or save an editable storyboard file.

## v0.12.0

**Sound Lab is complete** (part 3 of 3). New loops: a step sequencer built from your own sounds or fresh drum sounds (kick, snare, hi-hat, clap, tom, bass), with tempo, swing, accents and per-row pitch and volume. Loops are seamless, even with echo and reverb, export as WAVs with loop points for game engines, and go to Audio Lab in one tap. Four starter patterns to get going.

## v0.11.0

**Sound Lab: richer sounds** (part 2 of 3). Stack up to 4 sounds into one with layers, add drive, echo and reverb, record from your microphone (silence trimmed for you), make variation sets so game sounds never get repetitive, and find sounds faster with favourites, filters and search.

## v0.10.0

**Sound Lab is here** (part 1 of 3). Make retro sound effects in one tap (pickup, jump, laser, boom, power-up, hit, hurt, blip or random), mutate them, and tweak every setting on a slider while you listen. Keep a library of your sounds, import audio files, trim, pitch, fade and reverse recordings, and export WAV (or everything as one zip). Sounds go to Audio Lab with one tap, and Audio Lab's "Send to Sound Lab" now works too.

## v0.9.0

**Tileset Creator is complete** (part 3 of 3). New 📍 Objects tool for spawn points, enemies, items, doors, signs and trigger areas with your own properties; several levels in one project sharing a tileset; terrain transitions (a terrain can sit on another, like the new starter Sand on Grass); and a Godot 4 export with a ready TileSet (collision, one-way platforms, terrains, custom data) and a scene per level with TileMapLayers and objects. Tiled and JSON exports include every level and the objects.

## v0.8.0

**Tileset Creator: smarter painting** (part 2 of 3). New 🌿 Terrain brush (autotiles): paint grass and every edge and corner picks itself, with 47-tile and 16-tile sets, variants, and ready-made Grass and Water to try. Flip and rotate tiles, a 🎲 random brush, straight lines, a ⬚ Select tool to copy, cut, flip and drag areas around, animated tiles (Pixel Art animations become animated tiles on import) and your own tile properties. Everything exports to Tiled and the JSON.

## v0.7.0

**Tileset Creator is here** (part 1 of 3). Turn any image, or one of your Pixel Art sprites, into tiles (duplicates merged, sheet layout kept so trees and houses stay together), then paint maps in layers with brush, erase, fill, box and pick, including multi-tile stamps. Mark tiles as solid or platform, and export a game pack: tileset PNG, map PNG, Tiled .tmj/.tsj files and simple JSON with a ready-made collision grid. 12 starter tiles to try it out, undo, autosave and its own install icon.

## v0.6.0

**Pixel Art moves in.** Kralnu Pixel Labs (v0.7.0) is now the lab's 🎨 Pixel Art tool: draw with touch or a stylus, layers and animation frames with onion skin, Palette Lab, colour wheel and mixing, real .aseprite files, PNG, GIF and sprite sheet + JSON export, all offline. Its saves stay separate from the other tools, and Reset in the lab's Settings now clears its sprites too.

## v0.5.0

**Audio Lab is complete: game audio power tools** (part 4 of 4). New 🎮 Game screen: split a song into adaptive layers (Calm, Tension, Combat) and blend them live with an intensity slider, then export the layer set with a loop JSON for your game. Export stems (per track or group), every marker region in one go, or compressed Opus/Ogg files, all zipped into one download. Variation generator for sound effects, an ambience builder (base bed plus random birds, drips and thunder, as a seamless loop), a phone-speaker check, an FM synth for bells and electric pianos, a Gate effect, take comping, track freeze with a CPU meter, a tuner, a spectrum analyser, Sound Lab import and a step-by-step tutorial. New template: Adaptive Battle.

## v0.4.0

**Audio Lab can record, add effects and edit** (part 3 of 4). Record your voice or foley with the microphone: quick capture trims and levels it straight into your Library, or record onto a track with punch-in takes. Effects on every track (EQ, compressor, reverb with generated rooms/halls/caves, delay, chorus, flanger, phaser, distortion, bitcrusher, filter wobble, tremolo, limiter) plus one-tap "Make it sound like…" Underwater, Radio, Telephone, Old Cassette, Far Away, Cave and Retro Console. Shared Reverb and Delay sends, automation curves (filter sweeps, fades), a loudness (LUFS) meter and export at game loudness targets. New audio editor: trim, fades, normalise, pitch/time, a seamless-loop tool and slicing onto drum pads.

## v0.3.0

**Audio Lab can make music** (part 2 of 4). New Keys screen: play an on-screen piano (or your computer keyboard, or a USB/Bluetooth MIDI keyboard), record with a count-in, and fix the timing with Quantise. Scale lock stops wrong notes, the chord helper writes progressions for you, plus an arpeggiator and one-note-at-a-time step input. Instruments: synth with a chiptune mode, drum machine with step patterns, and a sampler, with 38 presets and simple knobs. Song templates (Battle Loop, Town Theme, Dungeon and more). Audio Lab can also be installed as its own app: tap 📲 Install.

## v0.2.0

**Audio Lab is open** (part 1 of 4). Import sounds with licence tracking and automatic credits, a free starter pack of 20 sounds made by Audio Lab itself, a multi-track arranger (move, trim, split, fades, loops, markers), a mixer with meters and a safety limiter, and WAV export (whole song or seamless game loop) with a game-ready JSON file. Works offline. Instruments and the piano come next.

## v0.1.0

The lab is open! Launcher, settings, offline install and the shared file format are in. Tools are coming one at a time.
