// Variation generator: N slightly different copies of a sound effect (pitch, volume, tone),
// so a footstep or sword hit doesn't sound identical every time the game plays it.

import { h, sheet, toast, downloadBlob } from '../ui.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { samples, saveChannels, sampleKind } from '../storage/samples.js';
import { planVariations, renderVariation } from '../engine/gametools.js';
import { encodeWAV } from '../util/wav.js';
import { makeZip } from '../util/zip.js';
import { slug, fmtTime } from '../util/format.js';

export function openVariations(sampleId) {
  const usable = samples.all().filter(s => s.origin !== 'freeze' && s.origin !== 'take' && s.origin !== 'block' && s.duration <= 20).sort((a, b) => (sampleKind(a) === 'one-shot' ? 0 : 1) - (sampleKind(b) === 'one-shot' ? 0 : 1) || a.name.localeCompare(b.name));
  if (!usable.length) { toast('Your Library has no short sounds yet. Import or record a sound effect first.'); return; }
  const o = Object.assign({ count: 6, pitch: 2, volume: 3, filter: 0.4, seed: 1 }, svc.settings.variationPrefs || {});
  let src = sampleId && samples.get(sampleId) ? sampleId : (usable.find(s => /footstep|hit|coin|click|impact|snare/i.test(s.name)) || usable[0]).id;
  let results = []; // [{ v, channels, sampleRate }]

  const sel = h('select', { class: 'field', 'aria-label': 'Sound to vary' }, usable.map(s => h('option', { value: s.id }, `${s.name} (${fmtTime(s.duration, 2)})`)));
  sel.value = src;
  sel.onchange = () => { src = sel.value; results = []; renderList(); };
  const num = (label, key, min, max, step, fmt, hint) => {
    const out = h('span', { class: 'val small' }, fmt(o[key]));
    const r = h('input', { type: 'range', min, max, step, value: o[key], 'aria-label': label });
    r.addEventListener('input', () => { o[key] = +r.value; out.textContent = fmt(o[key]); results = []; renderList(); });
    return h('div', { class: 'row' }, h('label', {}, label, hint ? h('small', { class: 'dim block' }, hint) : null), r, out);
  };
  const list = h('div', { class: 'var-list' });
  const make = h('button', { class: 'btn', onclick: () => generate() }, '🎲 Make variations');
  const reroll = h('button', { class: 'btn ghost', onclick: () => { o.seed = (o.seed * 7 + 13) % 99991; generate(); } }, '↻ Different set');
  const saveBtn = h('button', { class: 'btn', onclick: () => saveAll() }, '＋ Save all to Library');
  const zipBtn = h('button', { class: 'btn ghost', onclick: () => downloadZip() }, '⤓ Download .zip');

  const s = sheet({ title: '🎲 Variation generator', wide: true, onClose: () => engine.stopPreview(), body: [
    h('p', { class: 'small' }, 'Games play the same sound over and over (footsteps, hits, coins). Small random changes stop it sounding robotic. In your game, pick one of the variations at random each time.'),
    h('div', { class: 'row' }, h('label', {}, 'Sound'), sel, h('button', { class: 'btn ghost small', onclick: () => engine.previewSample(src) }, '▶')),
    num('How many', 'count', 2, 12, 1, v => String(v)),
    num('Pitch change', 'pitch', 0, 7, 0.25, v => `± ${v} semitones`, 'Higher/lower. Also makes it a little shorter/longer, like real life.'),
    num('Volume change', 'volume', 0, 9, 0.5, v => `± ${v} dB`),
    num('Tone change', 'filter', 0, 1, 0.05, v => v ? Math.round(v * 100) + '%' : 'off', 'Randomly a bit duller or thinner'),
    h('div', { class: 'btn-row left' }, make, reroll),
    list,
    h('div', { class: 'btn-row left' }, saveBtn, zipBtn),
  ] });

  async function source() {
    const buf = await engine.getBuffer(src);
    return { channels: Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)), sampleRate: buf.sampleRate };
  }
  async function generate() {
    svc.settings.variationPrefs = { ...o }; svc.saveSettings();
    make.disabled = true; make.textContent = 'Making…';
    try {
      await engine.init();
      const sbuf = await source();
      const plan = planVariations(o.count, o);
      results = [];
      for (const v of plan) results.push({ v, ...(await renderVariation(sbuf, v)) });
      renderList();
    } catch (e) { console.error(e); toast('Could not make variations: ' + (e.message || e), { type: 'error' }); }
    finally { make.disabled = false; make.textContent = '🎲 Make variations'; }
  }
  async function play(r) {
    await engine.unlock(); engine.stopPreview();
    const ctx = engine.ctx, b = ctx.createBuffer(r.channels.length, r.channels[0].length, r.sampleRate);
    r.channels.forEach((c, i) => b.copyToChannel(c, i));
    const node = ctx.createBufferSource(); node.buffer = b; node.connect(engine.previewGain); node.start();
    engine.preview = { src: node, id: 'variation' };
  }
  function renderList() {
    saveBtn.disabled = zipBtn.disabled = !results.length;
    if (!results.length) { list.replaceChildren(h('p', { class: 'dim small' }, 'Press "Make variations" to create them, then tap each one to hear it.')); return; }
    list.replaceChildren(
      h('button', { class: 'chip', onclick: () => playAll() }, '▶ Play them all in a row'),
      ...results.map((r, i) => h('button', { class: 'var-item', onclick: () => play(r) },
        h('strong', {}, `▶ ${i + 1}`),
        h('small', {}, `${r.v.pitch > 0 ? '+' : ''}${r.v.pitch} st · ${r.v.gainDb > 0 ? '+' : ''}${r.v.gainDb} dB${r.v.filter.type ? ` · ${r.v.filter.type === 'lowpass' ? 'duller' : 'thinner'}` : ''}`))));
  }
  async function playAll() {
    for (const r of results) { if (!s.el.isConnected) return; await play(r); await new Promise(res => setTimeout(res, Math.min(1200, r.channels[0].length / r.sampleRate * 1000 + 250))); }
  }
  async function saveAll() {
    const base = samples.get(src);
    saveBtn.disabled = true;
    try {
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        await saveChannels(r.channels, r.sampleRate, { name: `${base.name} var ${i + 1}`, tags: [...new Set([...(base.tags || []).filter(t => t !== 'starter'), 'variation', 'one-shot'])], licence: { ...base.licence }, origin: 'variation' });
      }
      toast(`Saved ${results.length} variations to the Library`, { type: 'ok', action: { label: 'Show', fn: () => { s.close(); svc.showView('library'); } } });
    } catch (e) { toast('Could not save: ' + (e.message || e), { type: 'error' }); }
    finally { saveBtn.disabled = false; }
  }
  async function downloadZip() {
    const base = samples.get(src), name = slug(base.name);
    const files = results.map((r, i) => ({ name: `${name}_var${String(i + 1).padStart(2, '0')}.wav`, data: encodeWAV(r.channels, r.sampleRate, 16) }));
    files.push({ name: `${name}_variations.json`, data: JSON.stringify(window.KDL ? KDL.makeAsset('sfx', `${base.name} variations`, { variations: files.map(f => f.name), source: base.name, licence: base.licence, howToUse: 'Pick one at random each time the sound plays.', settings: results.map(r => r.v) }, { tool: 'audio-lab' }) : {}, null, 2) });
    downloadBlob(await makeZip(files), `${name}_variations.zip`);
  }
  renderList();
  return s;
}
