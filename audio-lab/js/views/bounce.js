// Bounce / resample: render some tracks (or the whole mix) to a new Library sample. Plus the loudness explainer.

import { h, sheet, toast } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { renderProject } from '../engine/render.js';
import * as T from '../engine/timeline.js';
import { saveChannels, samples } from '../storage/samples.js';
import { buildCredits, licenceLevel } from '../util/credits.js';
import { LOUDNESS_TARGETS } from '../util/loudness.js';

/** Licence for a bounce: own work if every source is own/CC0, otherwise carry the credits along. */
export function bounceLicence(sampleIds) {
  const src = [...sampleIds].map(id => samples.get(id)).filter(Boolean);
  const needCredit = src.filter(s => licenceLevel(s.licence) !== 'ok');
  if (!needCredit.length) return { source: 'Audio Lab bounce', author: '', licence: 'Own work', url: '', notes: 'Bounced in Audio Lab from own/CC0 sounds.' };
  const c = buildCredits(src, 'Contains');
  const check = needCredit.some(s => licenceLevel(s.licence) === 'check');
  return { source: 'Audio Lab bounce', author: [...new Set(needCredit.map(s => s.licence.author).filter(Boolean))].join(', '), licence: check ? 'Other' : 'CC-BY', url: '', notes: c.text };
}

export function openBounce() {
  const p = app.project;
  const picks = new Map(p.tracks.map(t => [t.id, !t.mute]));
  let range = p.loop.end > p.loop.start ? 'loop' : 'song';
  const name = h('input', { class: 'field', value: `${p.name} bounce` });
  const list = h('div', { class: 'bounce-list' }, p.tracks.map(t => {
    const c = h('input', { type: 'checkbox', checked: picks.get(t.id) });
    c.onchange = () => picks.set(t.id, c.checked);
    return h('label', { class: 'check-row' }, c, h('span', {}, t.name));
  }));
  const seg = h('div', { class: 'seg' }, [['song', 'Whole song'], ['loop', 'Loop region']].map(([v, l]) => {
    const b = h('button', { class: 'seg-btn' + (range === v ? ' on' : ''), disabled: v === 'loop' && !(p.loop.end > p.loop.start), onclick: () => { range = v; seg.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('on', x === b)); } }, l);
    return b;
  }));
  const go = h('button', { class: 'btn big' }, '⤵ Bounce to Library');
  const s = sheet({ title: 'Bounce to a sample', wide: true, body: [
    h('p', {}, 'Renders the ticked tracks (with their effects, sends and automation) into a new sound in your Library. Handy for freezing an idea, making a loop out of instruments, or slicing it later.'),
    list, h('h3', {}, 'Range'), seg,
    h('label', { class: 'form-row' }, h('span', {}, 'Name'), name), go,
  ] });
  go.onclick = async () => {
    const ids = [...picks].filter(([, v]) => v).map(([k]) => k);
    if (!ids.length) { toast('Tick at least one track'); return; }
    go.disabled = true; go.textContent = 'Rendering…';
    try {
      await engine.init();
      const from = range === 'loop' ? p.loop.start : 0, to = range === 'loop' ? p.loop.end : T.songEndBeat(p);
      const out = await renderProject(app.project, { fromBeat: from, toBeat: to, sampleRate: 44100, loop: range === 'loop', tailSec: range === 'loop' ? 2 : 1.5, trackIds: ids });
      if (out.peak < 1e-5) { toast('That came out silent. Are those tracks empty or muted?', { type: 'warn' }); return; }
      const used = new Set(); for (const t of app.project.tracks) if (ids.includes(t.id)) for (const c of t.clips) if (c.sampleId) used.add(c.sampleId);
      const rec = await saveChannels(out.channels, out.sampleRate, {
        name: name.value.trim() || 'Bounce', tags: ['bounce'].concat(range === 'loop' ? ['loop'] : []),
        bpm: app.project.bpm, bpmSource: 'known', licence: bounceLicence(used), origin: 'bounce',
      });
      s.close();
      toast(`"${rec.name}" added to the Library`, { type: 'ok', action: { label: 'Show', fn: () => svc.showView('library') } });
    } catch (e) { console.error(e); toast('Bounce failed: ' + (e.message || e), { type: 'error' }); }
    finally { go.disabled = false; go.textContent = '⤵ Bounce to Library'; }
  };
}

export function openLoudnessHelp() {
  sheet({ title: 'Loudness (LUFS) in plain English', body: [
    h('p', {}, 'LUFS measures how loud something sounds to people, not just how high the peaks go. Bigger numbers (closer to 0) are louder. Games and streaming sites use it so music and sounds sit at sensible levels.'),
    h('ul', { class: 'help-list' },
      h('li', {}, h('strong', {}, 'Now'), ': the last 0.4 seconds.'),
      h('li', {}, h('strong', {}, '3 s'), ': the last 3 seconds. Watch this one while you mix.'),
      h('li', {}, h('strong', {}, 'Song'), ': the average since you pressed play (or ↺ LUFS). This is the number targets refer to.')),
    h('h3', {}, 'Targets for games'),
    h('ul', { class: 'help-list' }, LOUDNESS_TARGETS.map(t => h('li', {}, h('strong', {}, `${t.label}: about ${t.lufs} LUFS. `), t.hint))),
    h('p', { class: 'small' }, 'You don\'t have to hit these while mixing: in Export, "Normalise to loudness" sets the exact level for you, and the limiter stops anything clipping.'),
  ] });
}
