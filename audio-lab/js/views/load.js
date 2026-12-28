// CPU & voices panel: what's using the most power, plus freeze/unfreeze for heavy tracks.

import { h, sheet, toast } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { renderFreeze, freezeStale } from '../engine/freeze.js';
import { KINDS } from '../instruments/index.js';

/** Freeze a track (render it to audio and play that instead). */
export async function freezeTrack(trackId) {
  const p = app.project, t = p.tracks.find(x => x.id === trackId);
  if (!t) return;
  if (!t.clips.length) { toast('That track has nothing on it to freeze.'); return; }
  const tt = toast(`Freezing "${t.name}"…`, { ms: 60000 });
  try {
    await engine.init();
    const fr = await renderFreeze(p, trackId, engine.ctx.sampleRate);
    app.edit('Freeze track', q => { const x = q.tracks.find(y => y.id === trackId); if (x) x.frozen = fr; }, 'arrange');
    toast(fr.silent ? `"${t.name}" is frozen, but it rendered silent. Is it empty?` : `🧊 "${t.name}" is frozen: it now plays as audio and uses much less power. Unfreeze it to edit.`, { type: fr.silent ? 'warn' : 'ok', ms: 5000 });
  } catch (e) { console.error(e); toast('Freeze failed: ' + (e.message || e), { type: 'error' }); }
  finally { tt.remove(); }
}
export function unfreezeTrack(trackId) {
  app.edit('Unfreeze track', q => { const x = q.tracks.find(y => y.id === trackId); if (x) x.frozen = null; }, 'arrange');
  toast('Unfrozen: the track plays live again and can be edited.', { ms: 2500 });
}

export function openLoad() {
  let timer = 0;
  const top = h('div', { class: 'load-top' });
  const list = h('div', { class: 'load-list' });
  const s = sheet({ title: '🧊 CPU & freeze', wide: true, onClose: () => clearInterval(timer), body: [
    h('p', { class: 'small' }, 'Phones have less power than computers. If playback crackles or stutters, freeze the heaviest tracks: Audio Lab renders them to audio once, so they no longer need their instrument and effects working live.'),
    top, list,
    h('p', { class: 'small dim' }, 'The load is an estimate: browsers don\'t let web pages read the real CPU use (Chrome\'s experimental measurement is shown when available). Reverb and lots of synth voices are the heaviest things; a shared Reverb send is much lighter than a reverb on every track.'),
  ] });
  function render() {
    const r = svc.loadMeter ? svc.loadMeter.read(app.project) : null;
    if (!r) { top.replaceChildren(h('p', { class: 'dim' }, 'Press play once to start the audio engine.')); return; }
    const lvl = r.percent >= 85 ? 'high' : r.percent >= 60 ? 'mid' : 'low';
    top.replaceChildren(
      h('div', { class: 'load-bar ' + lvl }, h('div', { class: 'load-fill', style: { width: r.percent + '%' } }), h('span', {}, `Estimated load ${r.percent}%`)),
      h('div', { class: 'small' }, `${r.voices} instrument voice${r.voices === 1 ? '' : 's'} · ${r.clips} audio clip${r.clips === 1 ? '' : 's'} sounding`, r.measured ? ` · measured by the browser: ${Math.round(r.measured.average * 100)}% average, ${Math.round(r.measured.peak * 100)}% peak${r.measured.underruns > 0 ? ', some dropouts!' : ''}` : ''),
      ...(lvl === 'high' ? [h('div', { class: 'warn small' }, 'This is a lot for a phone. Freeze the top tracks below, or move reverbs to the shared Reverb send.')] : []));
    const p = app.project;
    list.replaceChildren(...r.parts.filter(x => !x.bus).map(x => {
      const t = p.tracks.find(y => y.id === x.id); if (!t) return null;
      const stale = freezeStale(p, t);
      return h('div', { class: 'load-row' + (x.frozen ? ' frozen' : '') },
        h('span', { class: 'lr-name' }, x.frozen ? '🧊 ' : (t.type === 'instrument' ? KINDS[t.instrument.kind].icon + ' ' : '🎵 '), t.name, stale ? h('small', { class: 'warn' }, ' out of date') : null),
        h('div', { class: 'lr-bar' }, h('div', { style: { width: Math.min(100, x.units / 20 * 100) + '%' } })),
        h('span', { class: 'small dim' }, `${(t.fx || []).filter(f => f.on !== false).length} fx`),
        x.frozen
          ? h('div', { class: 'btn-row' }, stale ? h('button', { class: 'chip', onclick: () => freezeTrack(t.id).then(render) }, '♻ Refreeze') : null, h('button', { class: 'chip', onclick: () => { unfreezeTrack(t.id); render(); } }, 'Unfreeze'))
          : h('button', { class: 'chip', onclick: () => freezeTrack(t.id).then(render) }, '🧊 Freeze'));
    }).filter(Boolean));
  }
  render();
  timer = setInterval(() => { if (s.el.isConnected) { const f = top.querySelector('.load-fill'), r = svc.loadMeter && svc.loadMeter.read(app.project); if (f && r) { f.style.width = r.percent + '%'; f.nextSibling.textContent = `Estimated load ${r.percent}%`; } } }, 500);
  app.on('project', d => { if (s.el.isConnected && !(d && d.live)) render(); });
  return s;
}
