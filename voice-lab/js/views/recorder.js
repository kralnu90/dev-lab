// The record button and everything round it: permission in plain words, countdown, level, clipping, errors.
// Used by the Record screen and by "Test my voice".
import { h, sheet, toast, row, toggle, pickFiles } from '../../../tileset-creator/js/ui.js';
import { settings, PRIVACY, AUDIO_ACCEPT, isAudioFile } from '../app.js';
import { openMic, explainMicError, micPermission, micProblem, inputDevices, MAX_RECORD_SEC } from '../mic.js';
import { stopAll } from '../audio.js';

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;

/** Asked once, before the browser's own question. */
function explain() {
  return new Promise(resolve => {
    let ok = false;
    const s = sheet({ title: 'Before you record', onClose: () => resolve(ok), body: [
      h('p', { class: 'big-ico', 'aria-hidden': 'true' }, '🎙️'),
      h('p', { class: 'lead' }, 'Voice Lab records only when you press record. Nothing leaves this device.'),
      h('p', {}, KDL.NATIVE ? 'Android will now ask to let Kralnu Dev Lab record audio. Choose "While using the app".' : 'Your browser will now ask to use the microphone. Choose Allow.'),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Not now'), h('button', { class: 'btn', onclick: () => { ok = true; settings.set('micExplained', true); s.close(); } }, 'OK, continue'))] });
  });
}

/** Countdown, mic choice, clean-up. */
export function openRecordOptions() {
  const s = sheet({ title: 'Recording options' }), mic = h('select', { class: 'field', 'aria-label': 'Microphone' }, h('option', { value: '' }, 'Default microphone'));
  inputDevices().then(list => { for (const d of list) if (d.id !== 'default') mic.append(h('option', { value: d.id }, d.label)); mic.value = settings.get('mic', ''); if (mic.selectedIndex < 0) mic.value = ''; });
  mic.onchange = () => settings.set('mic', mic.value);
  s.body.append(
    row('3-2-1 countdown', toggle(settings.get('countdown', true), v => settings.set('countdown', v)), 'A moment to breathe in'),
    row('Phone call clean-up', toggle(settings.get('callCleanup', false), v => settings.set('callCleanup', v)), 'Your device removes noise and echo and evens the volume. Off sounds most natural; on helps in a noisy room'),
    h('label', { class: 'field-label' }, 'Microphone'), mic,
    h('p', { class: 'hint' }, 'Names appear after the first time you allow the microphone.'));
}

/**
 * @param opts { onDone({channels, rate, clipped}), onStart(), onImport(files), label }
 * @returns { el, start(), stop(), toggle(), busy(), destroy() }
 */
export function recorder({ onDone, onStart, onImport, hint = 'Tap to record' }) {
  let mic = null, state = 'idle', t0 = 0, raf = 0, hot = 0, level = 0, hold = 0, gone = false, wake = null;
  const btn = h('button', { class: 'rec-btn', 'aria-label': 'Record', onclick: () => api.toggle() }, h('span', { class: 'rec-dot', 'aria-hidden': 'true' }));
  const time = h('div', { class: 'rec-time' }, hint), fill = h('div', { class: 'meter-fill' }), peakMark = h('div', { class: 'meter-peak' });
  const meter = h('div', { class: 'meter', role: 'meter', 'aria-label': 'Microphone level', 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill, peakMark), say = h('p', { class: 'rec-say', role: 'status' }, '');
  const box = h('div', { class: 'rec-error' }), count = h('div', { class: 'countdown', 'aria-live': 'assertive' });
  const live = h('div', { class: 'rec-live hidden' }, meter, say);
  const el = h('div', { class: 'recorder' }, time, live, btn, count, box);
  const show = s => { state = s; el.dataset.state = s; btn.classList.toggle('on', s === 'on'); btn.setAttribute('aria-label', s === 'idle' ? 'Record' : 'Stop'); live.classList.toggle('hidden', s === 'idle'); if (s === 'idle') time.textContent = hint; };
  const fail = e => {
    const x = explainMicError(e); console.warn('Microphone:', e && e.name, e && e.message);
    box.replaceChildren(h('div', { class: 'card warn-card', role: 'alert' }, h('b', {}, '⚠ ' + x.title), h('p', {}, x.text),
      h('p', { class: 'hint' }, 'You can still work: record with any other app and import the file.'),
      h('div', { class: 'btn-row' }, x.code === 'unsupported' || x.code === 'insecure' ? null : h('button', { class: 'btn ghost', onclick: () => api.start() }, 'Try again'), h('button', { class: 'btn', onclick: () => api.importFile() }, '📂 Import a file'))));
  };
  const loop = () => {
    if (state === 'idle') return;
    level = Math.max(level * 0.86, 0); const db = 20 * Math.log10(Math.max(hold, 1e-5)), pct = Math.max(0, Math.min(100, (db + 54) / 54 * 100));
    fill.style.width = pct + '%'; meter.setAttribute('aria-valuenow', Math.round(pct)); hold *= 0.9;
    if (state === 'on') {
      const t = (performance.now() - t0) / 1000; time.textContent = clock(t);
      const now = performance.now(), clip = now - hot < 1600; meter.classList.toggle('clip', clip);
      say.textContent = clip ? '⚠ Too loud: move back a little' : t > 1.5 && quietSince && now - quietSince > 2500 ? 'Very quiet: move closer' : MAX_RECORD_SEC - t < 15 ? `Stops by itself in ${Math.ceil(MAX_RECORD_SEC - t)} s` : 'Recording. Tap ■ when done';
      say.classList.toggle('warn-text', clip);
      if (t >= MAX_RECORD_SEC) { toast('Takes stop at 5 minutes. This one is kept.', { type: 'warn', ms: 6000 }); api.stop(); return; }
    }
    raf = requestAnimationFrame(loop);
  };
  let quietSince = 0;
  const onLevel = p => { hold = Math.max(hold, p); const now = performance.now(); if (p > 0.97) hot = now; if (p > 0.02) quietSince = 0; else if (!quietSince) quietSince = now; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const awake = async on => { try { if (on) wake = await navigator.wakeLock.request('screen'); else if (wake) { await wake.release(); wake = null; } } catch (e) { /* only a nicety */ } };

  const api = {
    el, busy: () => state !== 'idle',
    async start() {
      if (state !== 'idle') return; box.replaceChildren(); stopAll();
      const bad = micProblem(); if (bad) return fail(bad);
      if (!settings.get('micExplained', false) && (await micPermission()) !== 'granted') { if (!(await explain())) return; }
      if (state !== 'idle' || gone) return;
      show('opening'); time.textContent = 'Opening the microphone…'; onStart && onStart();
      try { mic = await openMic({ deviceId: settings.get('mic', '') || undefined, callCleanup: settings.get('callCleanup', false), onLevel, onLost: () => { toast('The microphone was unplugged. What you recorded is kept.', { type: 'warn', ms: 6000 }); api.stop(); } }); }
      catch (e) { mic = null; show('idle'); fail(e); return; }
      if (gone || state !== 'opening') { mic.close(); mic = null; show('idle'); return; }
      settings.set('micExplained', true); loop(); awake(true);
      if (settings.get('countdown', true)) {
        show('count'); say.textContent = 'Get ready…';
        for (const n of [3, 2, 1]) { if (state !== 'count') return; count.textContent = n; time.textContent = 'Get ready…'; await wait(700); }
        count.textContent = ''; if (state !== 'count') return;
      }
      quietSince = 0; hot = 0; mic.begin(); t0 = performance.now(); show('on');
    },
    async stop() {
      count.textContent = ''; const m = mic, was = state; mic = null; if (!m) { if (state !== 'opening') show('idle'); else state = 'idle'; return; }
      cancelAnimationFrame(raf); awake(false);
      if (was !== 'on') { m.close(); show('idle'); return; }
      show('saving'); time.textContent = 'Saving…';
      try {
        const r = await m.stop(); show('idle');
        if (!r || r.channels[0].length < r.rate * 0.15) { toast('That was too short to keep. Hold on until you have said it.', { type: 'warn' }); return; }
        let pk = 0; for (const v of r.channels[0]) if (Math.abs(v) > pk) pk = Math.abs(v);
        if (pk < 0.001) { fail({ message: 'The recording is silent. Is the microphone muted, or is a different one plugged in? Try another in Recording options.' }); return; }
        if (r.clipped > 8) toast('Parts of that were too loud and distorted. Try again a little further back.', { type: 'warn', ms: 6000 });
        await onDone(r);
      } catch (e) { show('idle'); toast('The recording could not be kept: ' + (e.message || e), { type: 'error', ms: 8000 }); }
    },
    toggle() { return state === 'idle' ? api.start() : state === 'saving' ? undefined : api.stop(); },
    async importFile() { const f = (await pickFiles({ accept: AUDIO_ACCEPT, multiple: true })).filter(isAudioFile); if (f.length) { box.replaceChildren(); onImport(f); } },
    async destroy() { gone = true; if (state !== 'idle') await api.stop(); },
  };
  show('idle');
  return api;
}

export const privacyNote = () => h('p', { class: 'privacy' }, '🔒 ' + PRIVACY);
/** Shown until dismissed. */
export function headphoneTip() {
  if (settings.get('headphoneTip', false)) return null;
  const el = h('div', { class: 'tip-card' }, h('span', { 'aria-hidden': 'true' }, '🎧'), h('p', {}, 'Listen back on headphones. If the speaker is playing while you record, it ends up in the recording as echo.'),
    h('button', { class: 'icon-btn', 'aria-label': 'Got it', onclick: () => { settings.set('headphoneTip', true); el.remove(); } }, '✕'));
  return el;
}
