// "Test my voice": one recording, heard as six characters.
import { h, toast, sheet, toggle } from '../../../tileset-creator/js/ui.js';
import { go, settings, useFit, createProject, openProject, changed, secs, flush } from '../app.js';
import * as store from '../storage.js';
import { encodeWAV } from '../../../audio-lab/js/util/wav.js';
import { PRESET_BY_ID, TEST_PRESETS, tipFor, getFit } from '../presets.js';
import { recorder, headphoneTip, openRecordOptions, privacyNote } from './recorder.js';
import { openCharacter } from './cast.js';
import { Player, decodeFile, matchGain, peaksOf } from '../audio.js';
import { render, measureTake, sourceOf, dropSource } from '../render.js';
import { miniWave } from './common.js';
import { newCharacter } from '../model.js';

export const TEST_ID = 'voice-test';
const LINES = ['The road to the north is closed, so we will have to go through the forest before the sun goes down.', 'You came back! I knew you would. Now, tell me everything, and leave nothing out.'];

export async function testView(root) {
  let alive = true, player = null; const body = h('div', { class: 'test-body' });
  root.replaceChildren(h('div', { class: 'editor' }, h('header', { class: 'ts-top' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onclick: () => go('') }, '←'), h('b', { class: 'grow' }, '🎤 Test my voice')), h('main', { class: 'vl-main' }, body)));
  const keep = async ({ channels, rate }) => { await store.putTake('voice-test', TEST_ID, new Blob([encodeWAV([channels[0]], rate, 16)], { type: 'audio/wav' })); dropSource(TEST_ID); if (alive) await results(); };
  const rec = recorder({ hint: 'Tap to record both', onDone: keep, onImport: async files => { try { const a = await decodeFile(files[0]); a.channels = [a.channels[0].slice(0, a.rate * 60)]; await keep(a); } catch (e) { toast(e.message, { type: 'error', ms: 6000 }); } } });
  const step1 = () => {
    if (player) { player.destroy(); player = null; }
    body.replaceChildren(...[h('section', { class: 'prompter' }, h('p', { class: 'step-n' }, 'Read this in your normal voice'), h('p', { class: 'pr-text mid' }, LINES[0]), h('p', { class: 'step-n' }, 'Then this one, with a bit of feeling'), h('p', { class: 'pr-text mid' }, LINES[1])), rec.el,
      h('div', { class: 'two rec-tools' }, h('button', { class: 'btn ghost', onclick: () => rec.importFile() }, '📂 Import a file'), h('button', { class: 'btn ghost', onclick: openRecordOptions }, '⚙ Options')), headphoneTip(), privacyNote()].filter(Boolean));
  };
  async function results() {
    let src; try { src = await sourceOf(TEST_ID); } catch (e) { return step1(); } if (!alive) return;
    const m = await measureTake(TEST_ID).catch(() => null); if (!alive) return;
    if (m && m.ok && !settings.get('fitOff', false)) useFit(m);
    if (player) player.destroy(); const dur = src.channels[0].length / src.rate, cards = new Map(); let on = null;
    const mark = () => { for (const [id, c] of cards) { const now = player && player.playing && on === id; c.el.classList.toggle('playing', now); c.btn.textContent = now ? '❚❚' : '▶'; c.btn.setAttribute('aria-label', `${now ? 'Pause' : 'Play'} ${c.name}`); } };
    player = new Player({ onState: mark }); player.loop = false; const mine = player;
    /** Tap: plays this voice. While something plays it swaps voices at the same word. */
    const tap = id => { if (!mine.has(id)) { cards.get(id).want = true; return; } if (mine.playing && on === id) { mine.pause(); return; } const was = mine.playing; on = id; mine.setMode(id); if (!was) mine.play(); mark(); };
    const card = (id, icon, name, about, tip, use) => { const btn = h('button', { class: 'play-btn small', disabled: true, onclick: () => tap(id) }, '…'), el = h('article', { class: 'test-card', dataset: { id } }, h('div', { class: 'tc-head' }, btn, h('div', { class: 'grow' }, h('h3', {}, `${icon} ${name}`), h('small', {}, about))), tip ? h('p', { class: 'tc-tip' }, '💡 ' + tip) : null, use); cards.set(id, { el, btn, name }); return el; };
    body.replaceChildren(h('section', { class: 'card' }, miniWave(peaksOf(src.channels[0]), 'mini-wave wide'), h('p', { class: 'hint center' }, `${secs(dur)} of you. Tap a voice; tap another while it plays to swap at the same word.`), h('button', { class: 'btn ghost wide', onclick: () => { mine.pause(); step1(); } }, '↺ Record again')),
      fitCard(m), h('div', { class: 'test-grid' }, ...TEST_PRESETS.map(id => { const p = PRESET_BY_ID[id]; return card(id, p.icon, id === 'natural' ? 'Natural (cleaned up)' : p.name, p.about, tipFor(id), h('button', { class: 'btn ghost small', onclick: () => { mine.pause(); useVoice(p); } }, 'Use this voice for a character')); }), card('raw', '⏺', 'Exactly as recorded', 'No clean-up, for comparison', null, null)),
      h('p', { class: 'hint' }, 'Only you can judge these. A convincing voice comes from the size change and the acting together: if a feminine voice sounds like a cartoon, record it softer and lighter rather than higher.'), privacyNote());
    for (const id of TEST_PRESETS) {
      try { const r = await render({ take: TEST_ID, voice: PRESET_BY_ID[id].voice, edit: {} }); if (!alive || player !== mine) return; mine.set(id, r.channels, r.sampleRate, { start: r.start, tempo: r.tempo });
        if (id === 'natural') { const x = src.channels[0].slice(Math.floor(r.start * src.rate), Math.ceil(r.end * src.rate)); mine.set('raw', [x], src.rate, { start: r.start, gain: matchGain(x, r.channels[0]) }); ready('raw'); }
        ready(id); } catch (e) { if (alive) toast(e.message, { type: 'error', ms: 6000 }); return; }
    }
    function ready(id) { const c = cards.get(id); c.btn.disabled = false; mark(); }
  }
  /** What was heard, and what is done with it. */
  function fitCard(m) {
    if (!m || !m.ok) return h('section', { class: 'card fit-card' }, h('b', {}, '🎯 Not enough talking to measure your voice'), h('p', { class: 'hint' }, getFit() ? 'The female voices keep the measurement from last time.' : 'Record again and read both lines, and the female voices will be fitted to you.'));
    const on = !settings.get('fitOff', false), kind = m.hz < 105 ? 'a deep voice' : m.hz < 150 ? 'a typical man\'s voice' : m.hz < 165 ? 'in between' : 'a high voice', t = toggle(on, v => { settings.set('fitOff', !v); useFit(v ? m : null); results(); }); t.setAttribute('aria-label', 'Fit to my voice');
    return h('section', { class: 'card fit-card' }, h('div', { class: 'row' }, h('label', {}, h('b', {}, `🎯 Your voice: about ${Math.round(m.hz)} Hz, ${kind}`), h('small', { class: 'hint' }, on ? 'The female voices are now fitted to you: they aim for where a woman\'s voice sits, wherever yours starts.' : 'Fitting is off: the female voices use the same settings for everyone.')), t));
  }
  function useVoice(preset) {
    const s = sheet({ title: `${preset.icon} ${preset.name}: for which project?` }), into = async id => { s.close(); const p = await openProject(id); if (!p) return; openCharacter(null, { start: { presetId: preset.id, voice: preset.voice }, onSaved: async c => { await flush(); toast(`${c.name} joined "${p.name}"`, { type: 'ok' }); go(`p/${p.id}/cast`); } }); };
    s.body.append(h('div', { class: 'menu-list' }, h('button', { class: 'menu-item', onclick: async () => { const n = await store.listProjects(), name = n.some(m => m.name === 'My game') ? `My game ${n.length + 1}` : 'My game'; const p = await createProject(name, x => { x.characters.push(newCharacter(x, 'Narrator', 'natural')); }); changed(); into(p.id); } }, h('span', { class: 'mi-ico' }, '＋'), h('span', { class: 'mi-lbl' }, 'A new project'))));
    store.listProjects().then(l => { s.body.firstChild.append(...l.map(m => h('button', { class: 'menu-item', onclick: () => into(m.id) }, h('span', { class: 'mi-ico' }, '📁'), h('span', { class: 'mi-lbl' }, m.name)))); });
  }
  if (await store.getTake(TEST_ID)) await results(); else step1();
  window.vlTest = { get player() { return player; } };
  return { key(e) { if (e.key === ' ' && player) { player.toggle(); return true; } if ((e.key === 'r' || e.key === 'R') && !player) { rec.toggle(); return true; } }, async destroy() { alive = false; if (player) player.destroy(); await rec.destroy(); } };
}
