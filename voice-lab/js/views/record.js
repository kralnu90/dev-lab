// Record: the teleprompter. One line at a time: read it, hear it, keep it, next.
import { h, toast, menuSheet, promptSheet } from '../../../tileset-creator/js/ui.js';
import { app, settings, currentLine, linesOf, place, pgo, addTake, removeTake, deleteTakeAsk, importAudio, dropZone, changed, secs, addLine } from '../app.js';
import { characterOf, takeOf, voiceOf, statusOf, presetIdOf } from '../model.js';
import { tipFor } from '../presets.js';
import { projectShell, lineStepper, statusBadge, miniWave, empty } from './common.js';
import { recorder, headphoneTip, openRecordOptions, privacyNote } from './recorder.js';
import { playOnce, matchGain } from '../audio.js';
import { render, sourceOf } from '../render.js';
import { openPaste, openEditLine } from './script.js';

export function recordView(root, lineId) {
  const line = currentLine(lineId), p = app.project;
  if (!line) {
    projectShell(root, 'record', empty('🎙️', 'Nothing to read yet', p.lines.length ? 'This character has no lines.' : 'Paste a script or write one line, and it appears here in big letters.',
      p.lines.length ? h('button', { class: 'btn', onclick: () => { place({ who: '' }); pgo('record', { replace: true }); } }, 'Show everyone') : h('button', { class: 'btn', onclick: openPaste }, '📋 Paste a script'),
      h('button', { class: 'btn ghost', onclick: async () => { const t = await promptSheet({ title: 'New line', label: 'What do they say?', maxlength: 500, okLabel: 'Add' }); if (t) { const l = addLine(t, place().who || p.characters[0].id); pgo(`record/${l.id}`); } } }, '✏️ Write one line')));
    return {};
  }
  let fresh = null, stopPlay = null, alive = true; // fresh: the take just recorded, waiting for Keep or Retake
  const c = characterOf(p, line), body = h('div', { class: 'rec-body' });
  projectShell(root, 'record', body, { cls: 'record' });
  const goOn = l => { place({ line: l.id }); pgo(`record/${l.id}`); };

  const rec = recorder({
    onStart: () => { halt(); },
    onImport: async files => { const l = await importAudio(files, line, line.characterId); if (l && l !== line) goOn(l); else draw(); },
    onDone: async r => { const before = { chosen: line.chosen, approved: line.approved }; const t = await addTake(line, r); fresh = { take: t, before }; if (alive) { draw(); play(true); } },
  });
  const halt = () => { if (stopPlay) { const f = stopPlay; stopPlay = null; f(); } };
  /** Play a take as recorded or as the character. */
  async function playTake(take, processed, btn) {
    halt(); const on = btn && btn.textContent; let over = false; if (btn) btn.classList.add('busy');
    try {
      const src = await sourceOf(take.id), r = await render({ take: take.id, voice: voiceOf(p, line), edit: take.edit, format: p.format, group: 'record' });
      if (!alive) return;
      const a = src.channels[0].subarray(Math.floor(r.start * src.rate), Math.ceil(r.end * src.rate)), end = () => { if (over) return; over = true; if (btn) { btn.textContent = on; btn.classList.remove('on'); } };
      if (btn) { btn.textContent = '■ Stop'; btn.classList.add('on'); }
      stopPlay = processed ? playOnce(r.channels, r.sampleRate, { onEnd: end }) : playOnce([Float32Array.from(a)], src.rate, { gain: matchGain(a, r.channels[0]), onEnd: end });
      const f = stopPlay; stopPlay = () => { f(); end(); };
    } catch (e) { if (!e.cancelled) toast(e.message, { type: 'error', ms: 6000 }); } finally { btn && btn.classList.remove('busy'); }
  }
  const playBtn = (take, processed, label, cls = 'btn ghost') => { const b = h('button', { class: cls, onclick: () => { if (b.classList.contains('on')) halt(); else playTake(take, processed, b); } }, label); return b; };
  let autoBtn = null; const play = () => { if (autoBtn && settings.get('autoHear', true)) autoBtn.click(); };
  /** The next line still to record (from here on, then from the top), or just the next one. */
  const nextLine = () => { const l = linesOf(), i = l.indexOf(line); return [...l.slice(i + 1), ...l.slice(0, i)].find(x => statusOf(x) === 'todo') || null; };
  const keep = next => {
    halt(); fresh = null;
    if (!next) { toast('Take kept', { type: 'ok', ms: 1800 }); draw(); return; }
    const n = nextLine(); if (n) goOn(n); else { toast('Every line here is recorded. Time to tweak the voices.', { type: 'ok', ms: 6000, action: { label: '🎛️ Voice', fn: () => pgo(`voice/${line.id}`) } }); draw(); }
  };
  const retake = async () => { halt(); const f = fresh; fresh = null; const undo = await removeTake(line, f.take); line.chosen = f.before.chosen; line.approved = f.before.approved; changed(); draw();
    toast('Take dropped', { ms: 6000, action: { label: 'Undo', fn: async () => { await undo(); if (alive) draw(); } } }); rec.start(); };

  function draw() {
    if (!alive) return; autoBtn = null; const tip = tipFor(presetIdOf(p, line)), len = line.text.length;
    const prompter = h('section', { class: 'prompter', style: { borderColor: c.color } },
      h('div', { class: 'pr-who' }, h('b', {}, `${c.icon} ${c.name}`), statusBadge(line), h('button', { class: 'icon-btn small-btn', 'aria-label': 'Edit this line', onclick: () => openEditLine(line, draw) }, '✏️')),
      h('p', { class: 'pr-text' + (len > 220 ? ' long' : len > 90 ? ' mid' : '') }, line.text || '(no words yet)'),
      c.notes || line.notes ? h('p', { class: 'pr-notes' }, '🎬 ', [c.notes, line.notes].filter(Boolean).join(' · ')) : null);
    const after = fresh ? h('section', { class: 'card review' },
      h('h3', {}, `Take ${fresh.take.n} · ${secs(fresh.take.duration)}`), miniWave(fresh.take.peaks, 'mini-wave wide'),
      h('div', { class: 'two' }, playBtn(fresh.take, false, '▶ Original'), autoBtn = playBtn(fresh.take, true, `▶ As ${c.name}`)),
      h('button', { class: 'btn wide big', onclick: () => keep(true) }, '✓ Keep & next line'),
      h('div', { class: 'two' }, h('button', { class: 'btn ghost', onclick: retake }, '↺ Retake'), h('button', { class: 'btn ghost', onclick: () => keep(false) }, 'Keep take'))) : null;
    const shown = line.takes.filter(t => !fresh || t !== fresh.take);
    const takes = shown.length ? h('section', { class: 'card' }, h('h3', {}, 'Takes'), ...shown.slice().reverse().map(t => {
      const on = t.id === line.chosen;
      return h('div', { class: 'take' + (on ? ' on' : '') },
        h('button', { class: 'take-pick', 'aria-pressed': String(on), 'aria-label': `Take ${t.n}${on ? ', chosen' : ': use this take'}`, onclick: () => { if (on) return; line.chosen = t.id; line.approved = false; if (fresh) fresh = null; changed(); draw(); } }, h('span', { class: 'radio', 'aria-hidden': 'true' }, on ? '◉' : '○'), h('span', { class: 'take-txt' }, h('b', {}, `Take ${t.n}`), h('small', {}, `${secs(t.duration)}${on ? ' · chosen' : ''}${t.source === 'file' ? ' · imported' : ''}`), t.source === 'actor' ? h('small', { class: 'from-actor' }, `📥 Actor import · ${t.name}`) : null)),
        playBtn(t, true, '▶', 'icon-btn'),
        h('button', { class: 'icon-btn', 'aria-label': `Options for Take ${t.n}`, onclick: () => menuSheet(`Take ${t.n}`, [
          { icon: '▶', label: 'Play the original', action: () => playTake(t, false) },
          { icon: '🎛️', label: 'Open in the voice editor', action: () => { line.chosen = t.id; changed(); pgo(`voice/${line.id}`); } },
          { icon: '🗑️', label: 'Delete take', danger: true, action: () => deleteTakeAsk(line, t, draw) }]) }, '⋯'));
    })) : null;
    const n = takeOf(line) && !fresh;
    body.replaceChildren(...[lineStepper(line, 'record'), prompter, after, rec.el,
      h('div', { class: 'two rec-tools' }, h('button', { class: 'btn ghost', onclick: () => rec.importFile() }, '📂 Import a file'), h('button', { class: 'btn ghost', onclick: openRecordOptions }, '⚙ Options')),
      n ? h('button', { class: 'btn wide next-step', onclick: () => pgo(`voice/${line.id}`) }, '🎛️ Tweak the voice →') : null,
      takes, headphoneTip(), h('div', { class: 'tip-card soft' }, h('span', { 'aria-hidden': 'true' }, '💡'), h('p', {}, tip)), privacyNote()].filter(Boolean));
    rec.el.classList.toggle('after', !!fresh);
  }
  dropZone(body, async files => { const l = await importAudio(files, line, line.characterId); if (l && l !== line) goOn(l); else draw(); });
  draw();
  return {
    key(e) {
      if (e.key === 'r' || e.key === 'R') { if (fresh) retake(); else rec.toggle(); return true; }
      if (e.key === ' ') { if (rec.busy()) rec.toggle(); else { const t = takeOf(line); if (t) { if (stopPlay) halt(); else playTake(t, true); } } return true; }
      if (e.key === 'Enter' && fresh) { keep(true); return true; }
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d && !rec.busy()) { const l = linesOf(), x = l[l.indexOf(line) + d]; if (x) goOn(x); return true; }
    },
    async destroy() { alive = false; halt(); await rec.destroy(); },
  };
}
