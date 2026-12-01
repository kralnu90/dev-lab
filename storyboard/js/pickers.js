// Choosing things to bring in: a sound (Sound Lab, Audio Lab, or a file) and a sticker or backdrop
// (Pixel Art sprite, a Studio Art painting, a picture file, or a Tileset Creator level).
import { h, sheet, segmented, menuSheet, toast, pickFiles } from '../../tileset-creator/js/ui.js';
import { fmtTime } from './model.js';
import { listSoundLab, soundLabRef, listAudioLab, audioLabRef, fileSoundRef, listSprites, spriteSticker, listTilesetProjects, tilesetLevels, levelPicture, listPaintings, paintingPicture } from './sources.js';

/* ---------- quick listening (one sound at a time) ---------- */
let current = null;
export function previewSound(blob, volume = 0.8) {
  stopPreview();
  const url = URL.createObjectURL(blob);
  const a = new Audio(url);
  a.volume = Math.max(0, Math.min(1, volume));
  a.onended = () => { URL.revokeObjectURL(url); if (current === a) current = null; };
  a.play().catch(() => {});
  current = a;
  return a;
}
export function stopPreview() { if (current) { current.pause(); current = null; } }

/** Pick a sound. Resolves with a sound ref { name, blob, duration, from } (or null if closed). */
export function pickSound({ title = 'Add a sound', settings, volume = 0.8 } = {}) {
  return new Promise(resolve => {
    let done = false;
    const s = sheet({ title, wide: true, onClose: () => { stopPreview(); if (!done) resolve(null); } });
    const finish = ref => { done = true; s.close(); resolve(ref); };
    let tab = settings ? settings.get('soundTab', 'sound-lab') : 'sound-lab';
    const list = h('div', { class: 'pick-list src-list' });
    const busy = async (fn, btn) => { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(e.message, { type: 'error', ms: 5000 }); return null; } finally { if (btn) btn.disabled = false; } };
    const row = (name, sub, getRef) => {
      const play = h('button', { class: 'icon-btn small-btn', 'aria-label': `Listen to ${name}` }, '▶');
      play.onclick = async ev => { ev.stopPropagation(); const r = await busy(getRef, play); if (r) previewSound(r.blob, volume); };
      const pick = h('button', { class: 'src-name', 'aria-label': `Use ${name}` }, h('b', {}, name), h('small', {}, sub));
      pick.onclick = async () => { const r = await busy(getRef, pick); if (r) finish(r); };
      return h('div', { class: 'src-row' }, play, pick);
    };
    async function fill() {
      list.replaceChildren(h('p', { class: 'hint' }, 'Loading…'));
      if (tab === 'file') {
        list.replaceChildren(h('p', {}, 'Use any audio file: WAV, MP3, OGG or M4A.'),
          h('button', { class: 'btn', onclick: async () => {
            const [f] = await pickFiles({ accept: 'audio/*,.wav,.mp3,.ogg,.m4a' });
            if (!f) return;
            const r = await busy(() => fileSoundRef(f));
            if (r) finish(r);
          } }, '📂 Choose an audio file'));
        return;
      }
      const items = tab === 'sound-lab' ? await listSoundLab() : await listAudioLab();
      if (!items.length) {
        const sl = tab === 'sound-lab';
        list.replaceChildren(h('p', {}, sl ? 'No Sound Lab sounds on this device yet.' : 'Nothing in Audio Lab\'s library on this device yet.'),
          h('p', { class: 'hint' }, sl ? 'Make a sound in 🔊 Sound Lab (one tap makes a footstep, jump, laser …) and it will be here.' : 'Import, record or bounce something in 🎚️ Audio Lab and it will be here.'),
          h('a', { class: 'btn ghost', href: sl ? '../sound-lab/' : '../audio-lab/', target: '_blank', rel: 'noopener' }, sl ? 'Open Sound Lab' : 'Open Audio Lab'));
        return;
      }
      list.replaceChildren(...items.map(it => row(it.name, `${tab === 'sound-lab' ? ({ synth: '🎛️ synth', sample: '🎙️ sample', loop: '🥁 loop' }[it.kind] || '') : (it.tags[0] || '🎚️')} · ${fmtTime(it.duration)}`,
        () => (tab === 'sound-lab' ? soundLabRef(it.id) : audioLabRef(it.id)))));
    }
    s.body.append(
      segmented([{ value: 'sound-lab', label: '🔊 Sound Lab' }, { value: 'audio-lab', label: '🎚️ Audio Lab' }, { value: 'file', label: '📂 File' }], tab, v => { tab = v; settings && settings.set('soundTab', v); fill(); }, 'Where from'),
      list,
      h('p', { class: 'hint' }, 'The sound is copied into this storyboard, so changing the original later won\'t change it here.'));
    fill();
  });
}

/**
 * Pick something to put on a panel. Resolves with
 *   { kind: 'sticker', sticker: { name, img, frames, durations, pixel, from, aspect (h/w of one frame) } }
 *   { kind: 'background', img: Blob, w, h, name }
 * or null.
 */
export function pickPicture({ settings } = {}) {
  return new Promise(resolve => {
    let done = false;
    const s = sheet({ title: 'Add a picture', wide: true, onClose: () => { if (!done) resolve(null); } });
    const finish = r => { done = true; s.close(); resolve(r); };
    let tab = settings ? settings.get('picTab', 'pixel-art') : 'pixel-art';
    const list = h('div', { class: 'pick-list src-list' });
    const busy = async fn => { try { return await fn(); } catch (e) { toast(e.message, { type: 'error', ms: 5000 }); return null; } };

    async function fromPixelArt() {
      const sprites = await listSprites();
      if (!sprites.length) {
        list.replaceChildren(h('p', {}, 'No Pixel Art sprites on this device yet.'),
          h('p', { class: 'hint' }, 'Draw a character or prop in 🎨 Pixel Art and it will be here. Animated sprites move in the animatic.'),
          h('a', { class: 'btn ghost', href: '../pixel-art/', target: '_blank', rel: 'noopener' }, 'Open Pixel Art'));
        return;
      }
      list.replaceChildren(...sprites.map(sp => h('button', { class: 'sprite-item', onclick: async () => {
        const use = async frame => { const r = await busy(() => spriteSticker(sp.id, { frame })); if (r) finish({ kind: 'sticker', sticker: { name: sp.name || 'Sprite', ...r } }); };
        if ((sp.frames || 1) > 1) menuSheet(sp.name || 'Sprite', [
          { icon: '🎞️', label: `Animated (all ${sp.frames} frames)`, hint: 'It moves when you press Play', action: () => use('all') },
          { icon: '🖼️', label: 'Just the first frame', action: () => use(0) },
        ]);
        else use(0);
      } }, sp.thumb ? h('img', { src: sp.thumb, alt: '' }) : h('span', { class: 'ph' }, '🎨'),
      h('span', {}, h('b', {}, sp.name || 'Untitled'), h('small', {}, `${sp.width} × ${sp.height}${sp.frames > 1 ? ` · ${sp.frames} frames` : ''}`)))));
    }
    async function fromTileset() {
      const projects = await listTilesetProjects();
      if (!projects.length) {
        list.replaceChildren(h('p', {}, 'No Tileset Creator maps on this device yet.'),
          h('p', { class: 'hint' }, 'Paint a level in 🧱 Tileset Creator and use it as the backdrop of a scene.'),
          h('a', { class: 'btn ghost', href: '../tileset-creator/', target: '_blank', rel: 'noopener' }, 'Open Tileset Creator'));
        return;
      }
      list.replaceChildren(...projects.map(pr => h('button', { class: 'sprite-item', onclick: async () => {
        const info = await busy(() => tilesetLevels(pr.id));
        if (!info) return;
        const useLevel = lv => menuSheet(`${pr.name}: ${lv.name}`, [
          { icon: '🏞️', label: 'As the background', hint: 'Fills the panel behind everything', action: async () => { const r = await busy(() => levelPicture(info.project, lv.index)); if (r) finish({ kind: 'background', img: r.img, w: r.w, h: r.h, name: lv.name }); } },
          { icon: '🖐️', label: 'As a sticker', hint: 'Move and resize it to frame part of the level', action: async () => { const r = await busy(() => levelPicture(info.project, lv.index)); if (r) finish({ kind: 'sticker', sticker: { name: lv.name, img: r.img, frames: 1, durations: [100], pixel: true, from: 'tileset', fw: r.w, fh: r.h } }); } },
        ]);
        if (info.levels.length === 1) useLevel(info.levels[0]);
        else menuSheet(pr.name, info.levels.map(lv => ({ icon: '🗺️', label: lv.name, hint: `${lv.w} × ${lv.h} tiles`, action: () => useLevel(lv) })));
      } }, pr.thumb ? h('img', { src: pr.thumb, alt: '' }) : h('span', { class: 'ph' }, '🧱'),
      h('span', {}, h('b', {}, pr.name || 'Untitled map'), h('small', {}, `${pr.levels || 1} level${(pr.levels || 1) === 1 ? '' : 's'} · ${pr.mapW} × ${pr.mapH} tiles`)))));
    }
    async function fromStudioArt() {
      const all = await listPaintings();
      if (!all.length) {
        list.replaceChildren(h('p', {}, 'No Studio Art paintings on this device yet.'),
          h('p', { class: 'hint' }, 'Paint a backdrop, a character or a key frame in 🖌️ Studio Art and it will be here.'),
          h('a', { class: 'btn ghost', href: '../studio-art/', target: '_blank', rel: 'noopener' }, 'Open Studio Art'));
        return;
      }
      const urls = [];
      list.replaceChildren(...all.map(m => {
        const src = m.thumb ? URL.createObjectURL(m.thumb) : null; if (src) urls.push(src);
        return h('button', { class: 'sprite-item', onclick: () => {
          urls.forEach(u => URL.revokeObjectURL(u));
          menuSheet(m.name || 'Painting', [
            { icon: '🏞️', label: 'As the background', hint: 'Fills the panel behind everything', action: async () => { const r = await busy(() => paintingPicture(m.id)); if (r) finish({ kind: 'background', img: r.img, w: r.w, h: r.h, name: m.name }); } },
            { icon: '🖐️', label: 'As a sticker', hint: 'Move and resize it (best for paintings with a see-through background)', action: async () => { const r = await busy(() => paintingPicture(m.id, { maxSide: 1280 })); if (r) finish({ kind: 'sticker', sticker: { name: m.name || 'Painting', img: r.img, frames: 1, durations: [100], pixel: false, from: 'studio-art', fw: r.w, fh: r.h } }); } },
          ]);
        } }, src ? h('img', { src, alt: '' }) : h('span', { class: 'ph' }, '🖌️'),
        h('span', {}, h('b', {}, m.name || 'Untitled painting'), h('small', {}, `${m.w} × ${m.h} · ${m.layers} layer${m.layers === 1 ? '' : 's'}`)));
      }));
    }
    function fromFile() {
      list.replaceChildren(h('p', {}, 'Any picture: a character, a prop, a logo or a photo. PNGs with see-through backgrounds work best.'),
        h('button', { class: 'btn', onclick: async () => {
          const [f] = await pickFiles({ accept: 'image/*' });
          if (!f) return;
          const r = await busy(async () => { const b = await createImageBitmap(f); return { w: b.width, h: b.height }; });
          if (!r) { toast(`${f.name}: this browser can't read that picture`, { type: 'error' }); return; }
          finish({ kind: 'sticker', sticker: { name: f.name.replace(/\.[^.]+$/, '').slice(0, 60), img: f, frames: 1, durations: [100], pixel: Math.max(r.w, r.h) <= 256, from: 'file', fw: r.w, fh: r.h } });
        } }, '📂 Choose a picture'));
    }
    async function fill() {
      list.replaceChildren(h('p', { class: 'hint' }, 'Loading…'));
      if (tab === 'pixel-art') await fromPixelArt(); else if (tab === 'tileset') await fromTileset(); else if (tab === 'studio-art') await fromStudioArt(); else fromFile();
    }
    s.body.append(
      segmented([{ value: 'pixel-art', label: '🎨 Pixel Art' }, { value: 'tileset', label: '🧱 Level' }, { value: 'studio-art', label: '🖌️ Painting' }, { value: 'file', label: '📂 File' }], tab, v => { tab = v; settings && settings.set('picTab', v); fill(); }, 'Where from'),
      list,
      h('p', { class: 'hint' }, 'Stickers sit on top of the panel\'s picture and under your drawing. Use 🖐️ Move to place them. Pictures are copied into this storyboard.'));
    fill();
  });
}
