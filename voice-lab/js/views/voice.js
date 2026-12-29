// The voice editor. Two ways in: a line (tweaks belong to that line until you save them to the character) or a
// character from the Cast screen (every change is theirs, heard on one of their recordings).
import { h, toast, promptSheet, segmented, toggle } from '../../../tileset-creator/js/ui.js';
import { app, settings, go, currentLine, linesOf, place, pgo, changed, secs, loadCustoms, importAudio, dropZone, refreshScreen, put } from '../app.js';
import { characterOf, takeOf, voiceOf, statusOf, presetState, presetIdOf, ICONS } from '../model.js';
import { PARAMS, GROUPS, SWITCHES, SHADOW_DIRS, cleanVoice, sameVoice } from '../params.js';
import { tipFor, getFit, PRESET_BY_ID } from '../presets.js';
import { projectShell, lineStepper, charChip, empty, paramSlider, voiceOptions, voiceById, openMyVoices, pickLine, plural, statusBadge } from './common.js';
import { referenceLine } from './cast.js';
import { waveform } from './waveform.js';
import { Player, matchGain, peaksOf } from '../audio.js';
import { render, sourceOf, cancel } from '../render.js';
import { savePreset } from '../storage.js';

export function voiceView(root, { lineId = null, charId = null }) {
  const p = app.project, cast = charId ? p.characters.find(c => c.id === charId) : null;
  let line = cast ? referenceLine(cast.id) : currentLine(lineId);
  if (!cast && !line) { projectShell(root, 'voice', empty('🎛️', 'No lines yet', 'Write a line and record it, then shape the voice here.', h('button', { class: 'btn', onclick: () => pgo('script') }, '📝 Go to the script'))); return {}; }
  let take = line && takeOf(line);
  if (!cast && !take) {
    const other = linesOf().find(takeOf) || p.lines.find(takeOf), body = h('div', { class: 'rec-body' }, lineStepper(line, 'voice'), empty('🎙️', 'Not recorded yet', `"${line.text.slice(0, 120)}"`, h('button', { class: 'btn big', onclick: () => pgo(`record/${line.id}`) }, '🎙️ Record it'),
      h('button', { class: 'btn ghost', onclick: () => pgo(`voice-of/${line.characterId}`) }, `Tune ${characterOf(p, line).name}'s voice`), other ? h('button', { class: 'btn ghost', onclick: () => pickLine('voice', { onlyTakes: true, title: 'Recorded lines' }) }, 'Pick a recorded line') : null));
    projectShell(root, 'voice', body); return stepKeys(line);
  }
  const c = cast || characterOf(p, line);
  let voice = cast ? cleanVoice(cast.voice) : voiceOf(p, line), presetId = cast ? cast.presetId : presetIdOf(p, line);
  let alive = true, src = null, last = null, latch = 'B', timer = 0, seq = 0, busyTimer = 0, holding = false;

  /* ---------- sound ---------- */
  const wf = waveform({ onSeek: t => player.seek(t), onTrim: (a, b, done) => { if (cast) return; const d = take.duration; take.edit.start = a < 0.005 ? 0 : +a.toFixed(3); take.edit.end = b > d - 0.005 ? null : +b.toFixed(3); if (done) { changed(); update(0); } } });
  const playBtn = h('button', { class: 'play-btn', 'aria-label': 'Play', onclick: () => toggle_() }, '▶');
  const player = new Player({ onTick: t => wf.head(t), onState: on => { playBtn.textContent = on ? '❚❚' : '▶'; playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play'); } });
  player.loop = settings.get('loop', true);
  const toggle_ = () => { if (take) player.toggle(); };
  const readout = h('div', { class: 'readout' }), spin = h('span', { class: 'spin', role: 'status' }, '');
  const setBusy = on => { clearTimeout(busyTimer); if (on) busyTimer = setTimeout(() => { spin.textContent = 'rendering…'; spin.classList.add('on'); }, 90); else { spin.textContent = ''; spin.classList.remove('on'); } };

  async function loadTake() {
    if (!take) return; const mine = ++seq;
    try {
      src = await sourceOf(take.id); if (!alive || mine !== seq) return;
      wf.load(peaksOf(src.channels[0], 400), src.channels[0].length / src.rate); wf.trim(take.edit.start, take.edit.end); player.pos = take.edit.start; await renderNow();
    } catch (e) { if (!e.cancelled && alive) readout.replaceChildren(h('span', { class: 'warn-text' }, '⚠ ' + e.message)); }
  }
  async function renderNow() {
    if (!take || !src) return; setBusy(true); const t0 = performance.now();
    try {
      const r = await render({ take: take.id, voice, edit: take.edit, format: p.format, group: 'editor', onProgress: f => { if (take.duration > 20) { spin.textContent = `rendering… ${Math.round(f * 100)}%`; } } });
      if (!alive) return; setBusy(false);
      if (!last || last.start !== r.start || last.end !== r.end || !player.has('A')) { const x = src.channels[0].slice(Math.floor(r.start * src.rate), Math.ceil(r.end * src.rate)); player.set('A', [x], src.rate, { start: r.start, gain: matchGain(x, r.channels[0]) }); }
      player.set('B', r.channels, r.sampleRate, { start: r.start, tempo: r.tempo }); last = { ...r, channels: null, ms: performance.now() - t0, len: r.channels[0].length / r.sampleRate };
      wf.used(r.start, r.end); showReadout(); wf.head(player.time());
    } catch (e) { if (e.cancelled || !alive) return; setBusy(false); readout.replaceChildren(h('span', { class: 'warn-text' }, '⚠ Could not render this: ' + e.message)); }
  }
  const showReadout = () => { const r = last, hz = r.medianHz ? `your voice about ${Math.round(r.medianHz)} Hz → ${Math.round(r.outHz)} Hz` : ''; put(readout,
    h('span', { class: 'ro-level', title: 'Loudness and loudest peak of the finished line' }, r.silent ? '⚠ only silence here' : `${r.lufs.toFixed(1)} LUFS · peak ${r.peakDb.toFixed(1)} dB`), h('span', {}, secs(r.len)), hz ? h('span', {}, hz) : null); };
  /** Re-render shortly after the last change (a drag only renders its latest value). */
  const update = (wait = 110) => { clearTimeout(timer); timer = setTimeout(renderNow, wait); };

  /* ---------- hear the original ---------- */
  const showMode = () => { const m = player.mode; wf.mode(m); hold.classList.toggle('on', m === 'A'); ab.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === latch))); modeTxt.textContent = m === 'A' ? 'Hearing: your original' : `Hearing: ${c.name}`; };
  const press = on => { if (holding === on) return; holding = on; player.setMode(on ? 'A' : latch); if (on && !player.playing && take) player.play(); showMode(); };
  const hold = h('button', { class: 'btn ghost hold', 'aria-label': 'Hold to hear the original' }, '✋ Hold: original');
  hold.addEventListener('pointerdown', e => { e.preventDefault(); hold.setPointerCapture(e.pointerId); press(true); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) hold.addEventListener(ev, () => press(false));
  hold.addEventListener('contextmenu', e => e.preventDefault());
  hold.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) press(true); } }); hold.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); press(false); } });
  const ab = segmented([{ value: 'A', label: 'Original' }, { value: 'B', label: 'Character' }], 'B', v => { latch = v; player.setMode(v); showMode(); }, 'Hear');
  const modeTxt = h('small', { class: 'hint', role: 'status' }, '');
  const loopBtn = h('button', { class: 'chip' + (player.loop ? ' on' : ''), 'aria-pressed': String(player.loop), onclick: () => { player.setLoop(!player.loop); settings.set('loop', player.loop); loopBtn.classList.toggle('on', player.loop); loopBtn.setAttribute('aria-pressed', String(player.loop)); } }, '🔁 Loop');

  /* ---------- changing the voice ---------- */
  function store() {
    if (cast) { cast.voice = cleanVoice(voice); cast.presetId = presetId; face(); }
    else if (sameVoice(voice, c.voice)) { line.voice = null; line.presetId = null; } else { line.voice = cleanVoice(voice); line.presetId = presetId; }
    changed(); drawBar(); markCards();
  }
  /** A character without a picture yet gets the voice's. */
  const face = () => { const v = voiceById(presetId); if (c.icon === ICONS[0] && v && v.id !== 'natural') c.icon = v.icon; };
  function setVoice(v, id, { playIt = false } = {}) { voice = cleanVoice(v); presetId = id; sliders.forEach(s => s.set(voice)); store(); update(0); if (playIt && take && !player.playing) player.play(); }
  const sliders = [];
  const slider = key => { const s = paramSlider(key, voice[key], { onInput: (k, v) => { voice[k] = v; update(); }, onChange: (k, v) => { voice[k] = v; store(); update(20); } }); sliders.push({ set: v => s.set(v[key]) }); return s.el; };
  const sw = def => { const t = toggle(voice[def.key], v => { voice[def.key] = v; store(); update(0); }); t.setAttribute('aria-label', def.label); sliders.push({ set: v => { t.checked = v[def.key]; } }); return h('div', { class: 'row' }, h('label', {}, def.label, h('small', { class: 'hint' }, def.hint)), t); };

  const cards = h('div', { class: 'voice-cards', role: 'group', 'aria-label': 'Voices' }), bar = h('div', { class: 'voice-bar' }), tip = h('p', {});
  const fillCards = () => { cards.replaceChildren(...voiceOptions().map(v => h('button', { class: 'vcard', dataset: { id: v.id }, title: v.about, onclick: () => setVoice(v.voice, v.id, { playIt: true }) }, h('span', { class: 'vc-ico', 'aria-hidden': 'true' }, v.icon), h('b', {}, v.name), h('small', {}, v.about))), h('button', { class: 'vcard dashed', onclick: () => openMyVoices(() => { if (alive) { fillCards(); drawBar(); } }) }, h('span', { class: 'vc-ico', 'aria-hidden': 'true' }, '🎛️'), h('b', {}, 'My voices'), h('small', {}, 'Rename, export, import'))); markCards(); };
  const markCards = () => { const st = presetState(presetId, voice, app.customs); [...cards.children].forEach(b => { const on = b.dataset.id === st.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); tip.textContent = tipFor(presetId); };
  function drawBar() {
    const st = presetState(presetId, voice, app.customs), own = !cast && !!line.voice, base = voiceById(presetId);
    const sharing = cast ? null : linesOf(c.id).length;
    bar.replaceChildren(...[h('div', { class: 'vb-top' }, h('b', {}, `${st.icon} ${st.name}`), st.modified || st.older ? h('span', { class: 'mod' }, st.older ? '● Older settings' : '● Modified') : null, h('span', { class: 'grow' }), (st.modified || st.older) && base ? h('button', { class: 'btn ghost small', onclick: () => setVoice(base.voice, presetId) }, st.older ? '🎯 Use the new ones' : '↺ Reset') : null),
      fitNote(),
      own ? h('p', { class: 'vb-msg' }, `Just for this line. ${c.name} normally sounds different.`) : h('p', { class: 'hint' }, cast ? `This is ${c.name}'s voice. Changes save as you go.` : `${c.name}'s voice${sharing > 1 ? `, used on ${plural(sharing, 'line')}` : ''}.`),
      own ? h('div', { class: 'two' }, h('button', { class: 'btn', onclick: saveToCharacter }, `Save to ${c.name}`), h('button', { class: 'btn ghost', onclick: () => setVoice(c.voice, c.presetId) }, `Use ${c.name}'s`)) : null].filter(Boolean));
  }
  /** The women aim at a place, so they need to know where your voice starts. */
  function fitNote() {
    if (!(PRESET_BY_ID[presetId] || {}).fit) return null; const m = getFit();
    return m ? h('p', { class: 'hint' }, `🎯 Fitted to your voice (about ${Math.round(m.hz)} Hz).`) : h('div', { class: 'fit-ask' }, h('p', { class: 'hint' }, 'This voice works far better when it knows how deep yours is.'), h('button', { class: 'btn ghost small', onclick: () => go('test') }, '🎯 Fit to my voice'));
  }
  function saveToCharacter() {
    const old = { voice: c.voice, presetId: c.presetId, icon: c.icon }, mine = { voice: line.voice, presetId: line.presetId };
    c.voice = cleanVoice(voice); c.presetId = presetId; face(); line.voice = null; line.presetId = null; changed(); drawBar();
    toast(`Saved. Every ${c.name} line uses it now.`, { type: 'ok', ms: 6000, action: { label: 'Undo', fn: () => { Object.assign(c, old); Object.assign(line, mine); changed(); if (alive) drawBar(); } } });
  }
  async function saveAsOwn() {
    const name = await promptSheet({ title: 'Save as my own voice', label: 'Name', value: cast ? c.name : '', maxlength: 40 }); if (!name) return;
    const icon = (voiceById(presetId) || {}).icon || ICONS[0], v = await savePreset({ name, icon, voice }); await loadCustoms(); if (!alive) return;
    presetId = v.id; store(); fillCards(); drawBar(); toast(`"${name}" is in your voices`, { type: 'ok' });
  }

  /* ---------- the page ---------- */
  const fade = (key, label) => { const out = h('output', { class: 'val' }, take.edit[key] + ' ms'), i = h('input', { type: 'range', class: 'slider', min: 0, max: 500, step: 5, 'aria-label': label }); i.value = take.edit[key]; i.oninput = () => { take.edit[key] = +i.value; out.textContent = i.value + ' ms'; update(); }; i.onchange = () => changed(); return h('div', { class: 'prow' }, h('div', { class: 'phead' }, h('span', { class: 'plabel' }, label), out), h('div', { class: 'ptrack' }, i)); };
  const takeSel = !cast && line.takes.length > 1 ? (() => { const s = h('select', { class: 'field take-sel', 'aria-label': 'Take' }, ...line.takes.map(t => h('option', { value: t.id }, `Take ${t.n} · ${secs(t.duration)}`))); s.value = take.id; s.onchange = () => { line.chosen = s.value; line.approved = false; changed(); refreshScreen(); }; return s; })() : null;
  const approve = cast ? null : h('button', { class: 'btn wide big approve', onclick: () => { line.approved = !line.approved; changed(); drawApprove(); if (line.approved) { const n = nextToApprove(); if (n) { toast('Approved', { type: 'ok', ms: 1500 }); open(n); } else toast(p.lines.every(l => statusOf(l) === 'approved') ? 'Every line is approved!' : 'Approved. The rest still need recording.', { type: 'ok', ms: 6000, action: { label: '📦 Export', fn: () => pgo('export') } }); } } });
  const nextToApprove = () => { const l = linesOf(), i = l.indexOf(line); return [...l.slice(i + 1), ...l.slice(0, i)].find(x => statusOf(x) === 'recorded'); };
  const drawApprove = () => { if (!approve) return; const on = statusOf(line) === 'approved'; approve.textContent = on ? '✓ Approved (tap to take back)' : nextToApprove() ? '✓ Approve & next line' : '✓ Approve this line'; approve.classList.toggle('done', on); badge.replaceChildren(statusBadge(line)); };
  const badge = h('span', {});
  const open = l => { place({ line: l.id }); pgo(`voice/${l.id}`); };

  const player_ = take ? h('section', { class: 'vl-player' },
    h('div', { class: 'vp-line' }, h('span', { class: 'vp-text' }, line.text || '(no words)'), takeSel, badge),
    wf.el,
    h('div', { class: 'vp-row' }, playBtn, h('div', { class: 'vp-ab' }, ab, h('div', { class: 'vp-two' }, loopBtn, hold))),
    h('div', { class: 'vp-info' }, modeTxt, readout, spin))
    : h('section', { class: 'vl-player' }, h('p', { class: 'hint center' }, `Record any line and you can hear ${c.name} here. The settings below save anyway.`), h('div', { class: 'btn-row centre' }, h('button', { class: 'btn', onclick: () => pgo('record') }, '🎙️ Record a line')));
  const settings_ = h('div', { class: 'vl-settings' },
    h('section', {}, h('h3', { class: 'section-title' }, 'Pick a voice'), cards, h('div', { class: 'tip-card soft' }, h('span', { 'aria-hidden': 'true' }, '💡'), tip)),
    h('section', { class: 'card' }, bar),
    h('section', { class: 'card' }, h('h3', {}, 'Shape it'), ...PARAMS.filter(x => x.group === 'main').map(x => slider(x.key))),
    h('section', { class: 'card' }, h('h3', {}, 'Switches'), ...SWITCHES.map(sw)),
    take && !cast ? h('section', { class: 'card' }, h('h3', {}, 'This take'), h('p', { class: 'hint' }, 'Drag the yellow handles on the waveform to trim. Your recording itself is never cut.'), fade('fadeIn', 'Fade in'), fade('fadeOut', 'Fade out'), h('button', { class: 'btn ghost small', onclick: () => { take.edit = { start: 0, end: null, fadeIn: 0, fadeOut: 0 }; changed(); refreshScreen(); } }, '↺ Undo trim and fades')) : null,
    (() => { const d = h('details', { class: 'card group' }, h('summary', {}, 'Advanced'), ...GROUPS.map(([id, label]) => h('div', { class: 'adv-group' }, h('h3', {}, label), ...PARAMS.filter(x => x.group === id).flatMap(x => { const el = [slider(x.key)]; if (x.key === 'shadow') { const dir = segmented(SHADOW_DIRS, voice.shadowDir, v => { voice.shadowDir = v; store(); update(0); }, 'Shadow voice direction'); sliders.push({ set: v => dir.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === v.shadowDir))) }); el.push(dir); } return el; })))); d.open = settings.get('advanced', false); d.addEventListener('toggle', () => settings.set('advanced', d.open)); return d; })(),
    h('button', { class: 'btn ghost wide', onclick: saveAsOwn }, '💾 Save as my own voice'),
    approve, cast ? h('button', { class: 'btn wide big', onclick: () => pgo('cast') }, '✓ Done') : null);
  const body = h('div', { class: 'voice-body' }, h('div', { class: 'vb-left' }, cast ? h('div', { class: 'cast-title' }, charChip(c), h('span', {}, take ? `heard on "${line.text.slice(0, 50)}"` : ''), p.lines.filter(takeOf).length > 1 ? h('button', { class: 'chip', onclick: () => pickLine('voice', { onlyTakes: true, title: 'Hear them on…', onPick: l => { line = l; take = takeOf(l); last = null; body.querySelector('.vp-text').textContent = l.text; body.querySelector('.cast-title > span:nth-child(2)').textContent = `heard on "${l.text.slice(0, 50)}"`; loadTake(); } }) }, 'Change') : null) : lineStepper(line, 'voice'), player_), settings_);
  projectShell(root, cast ? 'cast' : 'voice', body, { cls: 'voice' + (cast ? ' nocut' : '') });
  fillCards(); drawBar(); drawApprove(); showMode();
  { const on = cards.querySelector('.on'); if (on) cards.scrollLeft = Math.max(0, on.offsetLeft - cards.clientWidth / 2 + on.clientWidth / 2); }
  if (!cast) dropZone(body, async files => { const l = await importAudio(files, line, line.characterId); if (l) { if (l !== line) open(l); else refreshScreen(); } });
  window.vlVoice = { player, get last() { return last; }, get voice() { return voice; } }; // for debugging and the e2e test
  loadTake();
  return {
    key(e, up) {
      if (e.key === 'a' || e.key === 'A') { press(!up); return true; }
      if (up) return false;
      if (e.key === ' ') { toggle_(); return true; }
      return !cast && stepKeys(line).key(e);
    },
    destroy() { alive = false; clearTimeout(timer); setBusy(false); cancel('editor'); player.destroy(); wf.destroy(); },
  };
}
const stepKeys = line => ({ key(e) { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return false; const l = linesOf(), x = l[l.indexOf(line) + d]; if (x) { place({ line: x.id }); pgo(`voice/${x.id}`); } return true; } });
