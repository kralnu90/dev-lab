// The Yard's panel on the main menu: who lives there, and picking a ground, a backdrop, a radio track and poke
// sounds from the other tools. Reads through Storyboard's read-only sources.js, loaded the first time it's needed.
import { getItems, saveItems, yardThumb, getYardSettings, saveYardSettings, MAX_ITEMS, MOVES } from './yard.js';

const sources = () => import('../storyboard/js/sources.js');
const $ = id => document.getElementById(id);
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k.startsWith('aria-')) n.setAttribute(k, v); else n[k] = v; }
  n.append(...kids.filter(k => k != null)); return n;
}
const secs = s => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.max(0.1, s).toFixed(1)} s`);

/** open(id): shows one of the launcher's panels. getYard(): the running Yard or null. onToggle(): on/off changed. */
export function yardPanel({ open, getYard, onToggle }) {
  const set = patch => { const ok = saveYardSettings({ ...getYardSettings(), ...patch }); getYard()?.reload(); return ok; };
  const change = (id, patch) => { saveItems(getItems().map(i => (i.id === id ? { ...i, ...patch } : i))); getYard()?.reload(); };
  let urls = [], turn = 0;
  const forget = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };
  const picture = thumb => { let src = ''; if (typeof thumb === 'string') src = thumb; else if (thumb instanceof Blob) { src = URL.createObjectURL(thumb); urls.push(src); } return el('span', { className: 'yard-pic' }, src ? el('img', { src, alt: '' }) : '🖼️'); };

  $('yardOn').onchange = e => { saveYardSettings({ ...getYardSettings(), on: e.target.checked }); onToggle(); };
  $('yardStarters').onchange = e => set({ starters: e.target.checked });
  $('yardGround').onclick = pickGround; $('yardBackdrop').onclick = pickBackdrop; $('yardRadio').onclick = pickRadio;

  function show() { open('yardPanel'); fill(); }

  function fill() {
    forget(); turn++;
    const s = getYardSettings(), items = getItems();
    $('yardOn').checked = s.on !== false; $('yardStarters').checked = s.starters !== false;
    $('yardGround').textContent = s.ground ? s.ground.name : 'Grass'; $('yardBackdrop').textContent = s.backdrop ? s.backdrop.name : 'Hills'; $('yardRadio').textContent = s.radio ? s.radio.name : 'None';
    $('yardHelp').textContent = items.length ? `${items.length} of ${MAX_ITEMS} places used. Drag a sprite sideways in the Yard to move it. Taking one out doesn't delete it from Pixel Art.`
      : 'None of your sprites live here yet. Open one in Pixel Art, then press Export → Send to Yard.';
    $('yardList').replaceChildren(...items.map(i => {
      const pic = el('canvas', { width: 1, height: 1 }), name = el('b', { textContent: i.name });
      yardThumb(i).then(c => { if (c) { pic.width = c.width; pic.height = c.height; pic.getContext('2d').drawImage(c, 0, 0); } else name.textContent = i.name + ' (no longer in Pixel Art)'; });
      const how = el('select', { 'aria-label': 'How ' + i.name + ' moves', onchange: () => change(i.id, { move: how.value }) }, ...Object.entries(MOVES).map(([k, v]) => new Option(v, k, false, k === i.move)));
      const toggle = (icon, label, key) => { const b = el('button', { type: 'button', className: 'icon-btn', textContent: icon, title: label, 'aria-label': `${label}: ${i.name}`, 'aria-pressed': i[key], onclick: () => { i[key] = !i[key]; b.setAttribute('aria-pressed', i[key]); change(i.id, { [key]: i[key] }); } }); return b; };
      return el('div', { className: 'yard-item' }, pic, name, el('span', { className: 'yard-ctl' }, how,
        el('button', { type: 'button', className: 'icon-btn', textContent: '🔊', title: i.sound ? `Sound: ${i.sound.name}` : 'Sound when tapped', 'aria-label': `Sound when tapped: ${i.name}`, 'aria-pressed': !!i.sound, onclick: () => pickSound(i) }),
        toggle('🌙', 'Only at night', 'night'), toggle('⇄', 'Face the other way', 'flip'),
        el('button', { type: 'button', className: 'icon-btn', textContent: '✕', title: 'Take out of the Yard', 'aria-label': `Take ${i.name} out of the Yard`, onclick: () => { saveItems(getItems().filter(x => x.id !== i.id)); getYard()?.reload(); fill(); } })));
    }));
  }

  /** The shared picker: a title, a line of help, and rows. `load` may take a moment or fail. */
  async function picker(title, help, load) {
    forget(); const mine = ++turn;
    open('yardPick'); $('yardPickTitle').textContent = title; $('yardPickHelp').textContent = help;
    const box = $('yardPickList'); box.className = ''; box.replaceChildren(el('p', { textContent: 'Looking…' }));
    let kids; try { kids = await load(); } catch (e) { console.warn(e); kids = [el('p', { textContent: e.message || 'That could not be read.' })]; }
    if (mine === turn) box.replaceChildren(...kids);
  }
  const option = (label, sub, on, onclick, pic) => el('button', { type: 'button', className: 'yard-option', 'aria-pressed': !!on, onclick }, pic, el('span', {}, el('b', { textContent: label }), sub ? el('small', { textContent: sub }) : null));
  const mark = btn => { $('yardPickList').querySelectorAll('.yard-option').forEach(b => b.setAttribute('aria-pressed', b === btn)); };
  const none = text => el('p', { textContent: text });

  function pickGround() {
    const now = getYardSettings().ground;
    picker('Ground', 'Pick a map from the Tileset Creator, then the tiles to use.', async () => {
      const maps = (await (await sources()).listTilesetProjects()).filter(m => m.tiles !== 0);
      return [option('Grass', 'The Yard\'s own', !now, () => { set({ ground: null }); show(); }, el('span', { className: 'yard-pic' }, '🌱')),
        ...maps.map(m => option(m.name, `${m.tiles || '?'} tiles, ${m.tileW} × ${m.tileH}`, now && now.id === m.id, () => pickTiles(m), picture(m.thumb))),
        maps.length ? null : none('No tiles yet. Make or import some in the Tileset Creator and they show up here.')].filter(Boolean);
    });
  }
  function pickTiles(m) {
    const was = getYardSettings().ground, g = was && was.id === m.id ? { ...was } : { id: m.id, name: m.name, top: null, under: null };
    picker(m.name, 'Tap the tile for the surface, then the one that goes underneath.', async () => {
      const { project } = await (await sources()).tilesetLevels(m.id);
      const tabs = el('div', { className: 'yard-tabs' }); let part = 'top';
      const grid = el('div', { className: 'yard-tiles' });
      const tiles = project.tiles.slice(0, 512).map((t, i) => {
        const c = el('canvas', { width: project.tileW, height: project.tileH });
        c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(t.px), project.tileW, project.tileH), 0, 0);
        return el('button', { type: 'button', 'aria-label': `Tile ${i + 1}`, onclick: () => { g[part] = i; if (part === 'top') { if (g.under == null) g.under = i; part = 'under'; } if (!set({ ground: { ...g } })) $('yardPickHelp').textContent = 'Could not save that (storage is full or blocked).'; paint(); } }, c);
      });
      const tab = (k, label) => el('button', { type: 'button', className: 'btn ghost', textContent: label, 'aria-pressed': part === k, onclick: () => { part = k; paint(); } });
      const paint = () => { tabs.replaceChildren(tab('top', 'Surface'), tab('under', 'Underneath'), el('button', { type: 'button', className: 'btn', textContent: 'Done', onclick: show })); tiles.forEach((b, i) => b.setAttribute('aria-pressed', g[part] === i)); };
      paint(); grid.append(...tiles);
      return [tabs, grid];
    });
  }

  function pickBackdrop() {
    const now = getYardSettings().backdrop;
    picker('Backdrop', 'Pick a painting from Studio Art. With paper it fills the sky; without paper (see-through) it stands on the horizon in front of the real sky.', async () => {
      const all = await (await sources()).listPaintings();
      return [option('Hills', 'The Yard\'s own', !now, () => { set({ backdrop: null }); show(); }, el('span', { className: 'yard-pic' }, '⛰️')),
        ...all.map(p => option(p.name, `${p.w} × ${p.h}`, now && now.id === p.id, () => { set({ backdrop: { id: p.id, name: p.name } }); show(); }, picture(p.thumb))),
        all.length ? null : none('No paintings yet. Wide ones work best: the bottom edge sits on the ground.')].filter(Boolean);
    });
  }

  function pickRadio() {
    const now = getYardSettings().radio, is = (from, id) => now && now.from === from && now.id === id;
    picker('Radio', 'Pick a track and a little radio appears in the Yard. Tap the radio to play or stop. It is always off when the lab starts.', async () => {
      const src = await sources(), [songs, sounds] = await Promise.all([src.listAudioLab(), src.listSoundLab()]);
      const list = [...songs.filter(s => s.duration >= 5 || s.tags.includes('bounce')).sort((a, b) => b.tags.includes('bounce') - a.tags.includes('bounce')).map(s => ['audio-lab', s, 'Audio Lab']), ...sounds.filter(s => s.kind === 'loop').map(s => ['sound-lab', s, 'Sound Lab'])];
      return [option('None', 'No radio', !now, () => { set({ radio: null }); show(); }),
        ...list.map(([from, s, label]) => option(s.name, `${label}, ${secs(s.duration)}`, is(from, s.id), () => { set({ radio: { from, id: s.id, name: s.name } }); show(); })),
        none('To put a song here, open it in Audio Lab and use Bounce to Library. Loops from Sound Lab show up by themselves.')];
    });
  }

  function pickSound(item) {
    picker(`Sound for ${item.name}`, 'Plays when you tap it in the Yard. Tap one to hear it.', async () => {
      const all = (await (await sources()).listSoundLab()).filter(s => s.duration <= 10);
      return [option('No sound', '', !item.sound, e => { change(item.id, { sound: null }); mark(e.currentTarget); }),
        ...all.map(s => option(s.name, secs(s.duration), item.sound && item.sound.id === s.id, e => { const sound = { id: s.id, name: s.name }; change(item.id, { sound }); mark(e.currentTarget); getYard()?.playSound(sound); })),
        all.length ? null : none('No sounds yet. Make some in Sound Lab and they show up here.')].filter(Boolean);
    });
  }

  return { show };
}
