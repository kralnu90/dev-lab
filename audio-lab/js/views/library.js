// Library view: import samples with licence info, browse/search/filter, preview, credits.

import { h, sheet, toast, menuSheet, twoTap, longPress, drawPeaks, pickFiles, downloadBlob, copyText } from '../ui.js';
import { samples, decodeFiles, saveDrafts, installStarterPack, sampleKind, LICENCES, SOURCES, usage } from '../storage/samples.js';
import { projects } from '../storage/projects.js';
import { engine } from '../engine/audio.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { buildCredits, licenceLevel, licenceAdvice } from '../util/credits.js';
import { fmtTime, escapeHTML, slug } from '../util/format.js';
import { openEditor } from './editor.js';
import { importAssetFile, sendToSoundLab } from '../storage/handoff.js';
import { openVariations } from './variations.js';

export const ACCEPT = 'audio/*,.wav,.mp3,.ogg,.oga,.opus,.flac,.m4a,.aac,.webm,.json';

const FILTERS = [
  ['all', 'All'], ['fav', '★ Favourites'], ['one-shot', 'One-shots'], ['loop', 'Loops'], ['ambience', 'Ambience'],
  ['project', 'Used in this song'], ['credit', 'Needs credit (CC-BY)'], ['check', 'Check licence'], ['takes', 'Recording takes'], ['blocks', 'Blocks in your songs'],
];
const SORTS = [['new', 'Newest'], ['name', 'Name A–Z'], ['dur', 'Length'], ['bpm', 'BPM']];

export function createLibraryView() {
  const st = { q: '', filter: 'all', tag: '', sort: 'new', playing: null };
  const search = h('input', { class: 'field search', type: 'search', placeholder: 'Search sounds…', 'aria-label': 'Search sounds' });
  const filterSel = h('select', { class: 'field', 'aria-label': 'Filter' }, FILTERS.map(([v, l]) => h('option', { value: v }, l)));
  const tagSel = h('select', { class: 'field', 'aria-label': 'Tag' });
  const sortSel = h('select', { class: 'field', 'aria-label': 'Sort' }, SORTS.map(([v, l]) => h('option', { value: v }, l)));
  const count = h('span', { class: 'dim small' });
  const list = h('div', { class: 'lib-grid' });

  const el = h('section', { class: 'view lib-view', 'aria-label': 'Library' },
    h('div', { class: 'toolbar' },
      h('button', { class: 'tool-btn primary', onclick: () => importFlow(), title: 'Import audio files' }, h('span', { class: 'ti' }, '⬆'), h('span', {}, 'Import')),
      h('button', { class: 'tool-btn', onclick: () => openCredits(), title: 'Credits list' }, h('span', { class: 'ti' }, '⭐'), h('span', {}, 'Credits')),
      h('button', { class: 'tool-btn', onclick: () => openWhereToFind(), title: 'Where to find CC0 sounds' }, h('span', { class: 'ti' }, '🔎'), h('span', {}, 'Find CC0')),
      h('div', { class: 'spacer' }),
      h('button', { class: 'tool-btn icon-only', onclick: () => svc.openHelp('library'), 'aria-label': 'Help' }, '?')),
    h('div', { class: 'filters' }, search, filterSel, tagSel, sortSel, count),
    h('div', { class: 'lib-scroll' }, list),
    h('div', { class: 'drop-hint' }, 'Drop audio files here to import'));

  search.oninput = () => { st.q = search.value.toLowerCase(); render(); };
  filterSel.onchange = () => { st.filter = filterSel.value; render(); };
  tagSel.onchange = () => { st.tag = tagSel.value; render(); };
  sortSel.onchange = () => { st.sort = sortSel.value; render(); };

  function projectSampleIds() {
    const ids = new Set();
    if (app.project) for (const t of app.project.tracks) for (const c of t.clips) if (c.sampleId) ids.add(c.sampleId);
    return ids;
  }

  function filtered() {
    const used = st.filter === 'project' ? projectSampleIds() : null;
    let arr = samples.all().filter(s => {
      if (st.q && !(s.name.toLowerCase().includes(st.q) || (s.tags || []).some(t => t.includes(st.q)) ||
        (s.licence?.author || '').toLowerCase().includes(st.q) || (s.licence?.source || '').toLowerCase().includes(st.q))) return false;
      if (st.tag && !(s.tags || []).includes(st.tag)) return false;
      if (s.origin === 'freeze') return false; // temporary track-freeze renders are not library sounds
      if ((s.origin === 'take') !== (st.filter === 'takes')) return false; // takes live under their own filter
      if ((s.origin === 'block') !== (st.filter === 'blocks') && st.filter !== 'project') return false; // so do blocks (and "Used in this song" shows them)
      switch (st.filter) {
        case 'fav': return !!s.favourite;
        case 'one-shot': case 'loop': case 'ambience': return sampleKind(s) === st.filter;
        case 'project': return used.has(s.id);
        case 'credit': return licenceLevel(s.licence) === 'credit';
        case 'check': return licenceLevel(s.licence) === 'check';
        default: return true;
      }
    });
    const by = {
      new: (a, b) => (b.created || 0) - (a.created || 0),
      name: (a, b) => a.name.localeCompare(b.name),
      dur: (a, b) => a.duration - b.duration,
      bpm: (a, b) => (a.bpm || 999) - (b.bpm || 999),
    }[st.sort];
    return arr.sort(by);
  }

  function refreshTags() {
    const tags = new Set(); for (const s of samples.all()) (s.tags || []).forEach(t => tags.add(t));
    const cur = tagSel.value;
    tagSel.replaceChildren(h('option', { value: '' }, 'All tags'), ...[...tags].sort().map(t => h('option', { value: t }, t)));
    tagSel.value = tags.has(cur) ? cur : '';
    st.tag = tagSel.value;
  }

  function badge(lic) {
    const lvl = licenceLevel(lic);
    const txt = lic?.licence?.startsWith('Kralnu') ? 'Original' : (lic?.licence || '?');
    return h('span', { class: 'lic-badge ' + lvl, title: licenceAdvice(lic?.licence) }, txt);
  }

  function card(s) {
    const canvas = h('canvas', { class: 'thumb' });
    const playIco = h('span', { class: 'play-ico' }, st.playing === s.id ? '■' : '▶');
    const star = h('button', { class: 'star' + (s.favourite ? ' on' : ''), 'aria-label': 'Favourite', onclick: e => { e.stopPropagation(); samples.update(s.id, { favourite: !s.favourite }); } }, s.favourite ? '★' : '☆');
    const kind = sampleKind(s);
    const meta = [fmtTime(s.duration, 1), s.bpm ? `${Math.round(s.bpm)} BPM${s.bpmSource === 'estimate' ? '?' : ''}` : null, s.channels > 1 ? 'stereo' : 'mono', kind].filter(Boolean).join(' · ');
    const c = h('div', { class: 'lib-card' + (st.playing === s.id ? ' playing' : ''), dataset: { id: s.id }, tabindex: 0, role: 'button', 'aria-label': `Preview ${s.name}` },
      h('div', { class: 'thumb-wrap' }, canvas, playIco),
      h('div', { class: 'lib-info' },
        h('div', { class: 'lib-name' }, s.name),
        h('div', { class: 'lib-meta' }, meta),
        h('div', { class: 'lib-tags' }, badge(s.licence), ...(s.tags || []).filter(t => t !== 'starter' && t !== kind).slice(0, 3).map(t => h('span', { class: 'tag' }, t)))),
      h('div', { class: 'lib-actions' },
        star,
        h('button', { class: 'mini-btn', title: 'Add to arrangement', 'aria-label': 'Add to arrangement', onclick: e => { e.stopPropagation(); svc.addSampleToArrangement(s.id); } }, '+'),
        h('button', { class: 'mini-btn', title: 'Details', 'aria-label': 'Details', onclick: e => { e.stopPropagation(); openDetails(s.id); } }, '⋯')));
    c.addEventListener('click', () => togglePreview(s.id));
    c.addEventListener('keydown', e => { if (e.key === 'Enter') togglePreview(s.id); });
    longPress(c, () => openDetails(s.id));
    requestAnimationFrame(() => drawPeaks(canvas, s.peaks, getComputedStyle(document.documentElement).getPropertyValue('--accent2').trim() || '#2fd3a0'));
    return c;
  }

  function render() {
    const arr = filtered();
    count.textContent = `${arr.length} of ${samples.all().length}`;
    if (!samples.all().length) {
      list.replaceChildren(h('div', { class: 'empty' },
        h('div', { class: 'big' }, '🎧'), h('p', {}, 'Your library is empty.'),
        h('button', { class: 'btn', onclick: () => importFlow() }, 'Import sounds'), ' ',
        h('button', { class: 'btn ghost', onclick: () => reinstallStarter() }, 'Add the starter pack')));
      return;
    }
    if (!arr.length) { list.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'No sounds match.'))); return; }
    list.replaceChildren(...arr.map(card));
  }

  async function togglePreview(id) {
    if (st.playing === id) { engine.stopPreview(); st.playing = null; render(); return; }
    const s = samples.get(id);
    let rate = 1;
    if (svc.settings.syncPreview && s.bpm && app.project) rate = app.project.bpm / s.bpm;
    st.playing = id; render();
    try {
      await engine.previewSample(id, { rate, onEnd: () => { if (st.playing === id) { st.playing = null; render(); } } });
    } catch (e) { st.playing = null; render(); toast('Could not play this sound: ' + (e.message || e), { type: 'error' }); }
  }

  samples.onChange(() => { refreshTags(); if (el.isConnected) render(); });

  return {
    id: 'library', el,
    show() { refreshTags(); render(); },
    hide() { if (st.playing) { engine.stopPreview(); st.playing = null; } },
  };
}

/* ---------------- import flow ---------------- */

export async function importFlow(files) {
  if (!files) files = await pickFiles({ accept: ACCEPT, multiple: true });
  // Sound Lab sound effects (.json sfx assets) import straight in: they are your own work
  const assets = files.filter(f => f && /\.json$/i.test(f.name));
  for (const f of assets) {
    try { const rec = await importAssetFile(f); toast(`Imported "${rec.name}" from Sound Lab`, { type: 'ok' }); }
    catch (e) { toast(e.message || String(e), { type: 'warn', ms: 6000 }); }
  }
  files = files.filter(f => f && (f.type.startsWith('audio/') || /\.(wav|mp3|ogg|oga|opus|flac|m4a|aac|webm)$/i.test(f.name)));
  if (!files.length) return [];
  const prog = toast(`Reading ${files.length} file${files.length > 1 ? 's' : ''}…`, { ms: 60000 });
  let res;
  try { res = await decodeFiles(files, (i, n, name) => { prog.firstChild.textContent = `Reading ${i}/${n}: ${name}`; }); }
  finally { prog.remove(); }
  if (res.failed.length) toast(`Skipped ${res.failed.map(f => `${f.name} (${f.reason})`).join(', ')}`, { type: 'warn', ms: 7000 });
  if (!res.ok.length) return [];
  return licenceForm(res.ok);
}

const lastLicence = () => svc.settings.lastLicence || { source: 'Freesound', author: '', licence: 'CC0', url: '', notes: '' };

function licenceFields(init, onChange) {
  const src = h('input', { class: 'field', list: 'al-sources', value: init.source || '', placeholder: 'e.g. Freesound' });
  const dl = h('datalist', { id: 'al-sources' }, SOURCES.map(s => h('option', { value: s })));
  const author = h('input', { class: 'field', value: init.author || '', placeholder: 'Who made it (username)' });
  const lic = h('select', { class: 'field' }, LICENCES.map(l => h('option', { value: l }, l)));
  lic.value = LICENCES.includes(init.licence) ? init.licence : 'Other';
  const url = h('input', { class: 'field', type: 'url', value: init.url || '', placeholder: 'Link to the original (optional)' });
  const notes = h('input', { class: 'field', value: init.notes || '', placeholder: 'Notes (optional)' });
  const advice = h('div', { class: 'lic-advice' });
  const update = () => {
    const lvl = licenceLevel({ licence: lic.value });
    advice.className = 'lic-advice ' + lvl;
    advice.textContent = (lvl === 'ok' ? '✅ ' : '⚠️ ') + licenceAdvice(lic.value);
    onChange && onChange();
  };
  [src, author, lic, url, notes].forEach(i => i.addEventListener('input', update));
  update();
  const row = (label, input) => h('label', { class: 'form-row' }, h('span', {}, label), input);
  return {
    el: h('div', { class: 'form' }, dl, row('Source', src), row('Author', author), row('Licence', lic), advice, row('Link', url), row('Notes', notes)),
    value: () => ({ source: src.value.trim(), author: author.value.trim(), licence: lic.value, url: url.value.trim(), notes: notes.value.trim() }),
  };
}

function licenceForm(drafts) {
  return new Promise(resolve => {
    let saved = false;
    const fields = licenceFields(lastLicence());
    const tags = h('input', { class: 'field', placeholder: 'e.g. drums, retro (comma separated)' });
    const listEl = h('div', { class: 'draft-list' });
    const saveBtn = h('button', { class: 'btn' });
    const renderList = () => {
      listEl.replaceChildren(...drafts.map((d, i) => {
        const name = h('input', { class: 'field', value: d.name, 'aria-label': 'Name' });
        name.oninput = () => { d.name = name.value; };
        return h('div', { class: 'draft' }, name,
          h('span', { class: 'dim small' }, `${fmtTime(d.duration)}${d.bpm ? ` · ~${Math.round(d.bpm)} BPM` : ''}`),
          h('button', { class: 'mini-btn', 'aria-label': 'Remove', onclick: () => { drafts.splice(i, 1); renderList(); } }, '✕'));
      }));
      saveBtn.textContent = drafts.length ? `Save ${drafts.length} sound${drafts.length > 1 ? 's' : ''}` : 'Nothing to save';
      saveBtn.disabled = !drafts.length;
    };
    renderList();
    const s = sheet({
      title: 'Where are these sounds from?', wide: true,
      onClose: () => { if (!saved) resolve([]); },
      body: [
        h('p', {}, 'Recording the licence now means Audio Lab can write your game credits for you. These details apply to the whole batch; you can edit any sound later.'),
        listEl,
        h('h3', {}, 'Licence for all of these'),
        fields.el,
        h('label', { class: 'form-row' }, h('span', {}, 'Tags'), tags),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'), saveBtn),
      ],
    });
    saveBtn.onclick = async () => {
      const licence = fields.value();
      const tagList = tags.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
      drafts.forEach(d => { d.tags = tagList; });
      saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
      try {
        const recs = await saveDrafts(drafts, licence);
        svc.settings.lastLicence = licence; svc.saveSettings();
        saved = true; s.close();
        toast(`Added ${recs.length} sound${recs.length > 1 ? 's' : ''} to your library`, { type: 'ok' });
        resolve(recs);
      } catch (e) {
        saveBtn.disabled = false; renderList();
        toast(e.isQuota ? e.message : 'Could not save: ' + (e.message || e), { type: 'error', ms: 8000 });
      }
    };
  });
}

/* ---------------- details ---------------- */

export function openDetails(id) {
  const s0 = samples.get(id);
  if (!s0) return;
  const name = h('input', { class: 'field', value: s0.name });
  const tags = h('input', { class: 'field', value: (s0.tags || []).join(', ') });
  const bpm = h('input', { class: 'field', type: 'number', min: 20, max: 300, step: 0.1, value: s0.bpm ?? '', placeholder: 'unknown' });
  const fields = licenceFields(s0.licence || {});
  const canvas = h('canvas', { class: 'detail-wave' });
  const delBtn = h('button', { class: 'btn danger' });
  const sh = sheet({
    title: 'Sound details', wide: true,
    body: [
      canvas,
      h('div', { class: 'btn-row left' },
        h('button', { class: 'btn ghost', onclick: () => engine.previewSample(id).catch(e => toast(String(e.message || e), { type: 'error' })) }, '▶ Preview'),
        h('button', { class: 'btn ghost', onclick: () => { svc.addSampleToArrangement(id); sh.close(); } }, '+ Add to Arrange'),
        h('button', { class: 'btn ghost', onclick: () => { sh.close(); openEditor(id); } }, '✂ Edit'),
        h('button', { class: 'btn ghost', onclick: () => downloadSample(id) }, '⤓ Download'),
        h('button', { class: 'btn ghost', onclick: () => { sh.close(); openVariations(id); } }, '🎲 Variations'),
        // the reverse handoff only shows once Sound Lab is built and marked ready in the launcher
        window.KDL && (KDL.TOOLS || []).some(t => t.id === 'sound-lab' && t.ready) ? h('button', { class: 'btn ghost', onclick: async () => { try { await sendToSoundLab(id); toast('Sent: open Sound Lab and it will be waiting there.', { type: 'ok' }); } catch (e) { toast(e.message, { type: 'warn', ms: 6000 }); } } }, '🔊 Send to Sound Lab') : null),
      h('p', { class: 'small' }, `${fmtTime(s0.duration, 2)} · ${s0.sampleRate} Hz · ${s0.channels > 1 ? 'stereo' : 'mono'} · ${s0.origin || 'import'}`),
      h('div', { class: 'form' },
        h('label', { class: 'form-row' }, h('span', {}, 'Name'), name),
        h('label', { class: 'form-row' }, h('span', {}, 'Tags'), tags),
        h('label', { class: 'form-row' }, h('span', {}, 'BPM'), bpm),
        s0.bpmSource === 'estimate' ? h('p', { class: 'small' }, 'BPM was estimated automatically and may be wrong (it is often half or double). Correct it here if you know it.') : null),
      h('h3', {}, 'Licence'),
      fields.el,
      h('div', { class: 'btn-row' }, delBtn, h('button', { class: 'btn', onclick: save }, 'Save')),
    ],
  });
  requestAnimationFrame(() => drawPeaks(canvas, s0.peaks, '#2fd3a0'));
  async function save() {
    try {
      const b = parseFloat(bpm.value);
      await samples.update(id, {
        name: name.value.trim() || s0.name,
        tags: tags.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean),
        bpm: Number.isFinite(b) ? b : null, bpmSource: Number.isFinite(b) ? (b === s0.bpm ? s0.bpmSource : 'manual') : null,
        licence: fields.value(),
      });
      sh.close(); toast('Saved', { type: 'ok' });
    } catch (e) { toast(e.message || 'Save failed', { type: 'error' }); }
  }
  twoTap(delBtn, 'Delete', 'Tap again to delete', async () => {
    const all = await projects.all();
    if (app.project) { const i = all.findIndex(p => p.id === app.project.id); if (i >= 0) all[i] = app.project; else all.push(app.project); }
    const used = usage(id, all);
    if (used.length) {
      toast(`Can't delete: used in ${used.map(p => `"${p.name}"`).join(', ')}. Remove its clips first.`, { type: 'warn', ms: 6000 });
      return;
    }
    await samples.remove(id);
    sh.close(); toast('Deleted');
  });
}

async function downloadSample(id) {
  const s = samples.get(id);
  const ext = { 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/aac': 'aac' }[s.mime] || (s.blob.name ? s.blob.name.split('.').pop() : 'wav');
  downloadBlob(s.blob, `${slug(s.name)}.${ext}`);
}

async function reinstallStarter() {
  const t = toast('Building the starter pack…', { ms: 60000 });
  try {
    const n = await installStarterPack((i, total) => { t.firstChild.textContent = `Building the starter pack ${i}/${total}…`; });
    toast(n ? `Added ${n} starter sounds` : 'The starter pack is already in your library', { type: 'ok' });
  } catch (e) { toast('Starter pack failed: ' + (e.message || e), { type: 'error' }); }
  finally { t.remove(); }
}

/* ---------------- credits ---------------- */

export function openCredits() {
  let scope = 'project', fmt = 'text';
  const out = h('textarea', { class: 'field credits-out', readonly: true, rows: 10, 'aria-label': 'Credits text' });
  const info = h('p', { class: 'small' });
  const seg = (opts, get, set) => h('div', { class: 'seg' }, opts.map(([v, l]) => {
    const b = h('button', { class: 'seg-btn' + (get() === v ? ' on' : ''), onclick: () => { set(v); update(); b.parentNode.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('on', x === b)); } }, l);
    return b;
  }));
  function data() {
    if (scope === 'library') return samples.all();
    const ids = new Set(); for (const t of app.project.tracks) for (const c of t.clips) ids.add(c.sampleId);
    return [...ids].map(id => samples.get(id)).filter(Boolean);
  }
  function update() {
    const list = data();
    const c = buildCredits(list, scope === 'library' ? 'Audio credits' : `Audio credits – ${app.project.name}`);
    out.value = fmt === 'md' ? c.markdown : c.text;
    const unknown = list.filter(s => licenceLevel(s.licence) === 'check').length;
    info.textContent = `${list.length} sound${list.length === 1 ? '' : 's'} checked, ${c.count} need${c.count === 1 ? 's' : ''} a credit line.` +
      (unknown ? ` ⚠️ ${unknown} with an unknown/other licence: check those before release.` : '');
  }
  sheet({
    title: 'Credits', wide: true,
    body: [
      h('p', {}, 'A ready-to-paste credits list for your game\'s Credits screen. Your own recordings and Audio Lab\'s generated sounds are left out because they need no credit.'),
      h('div', { class: 'btn-row left' },
        seg([['project', 'This song'], ['library', 'Whole library']], () => scope, v => { scope = v; }),
        seg([['text', 'Text'], ['md', 'Markdown']], () => fmt, v => { fmt = v; })),
      out, info,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost', onclick: () => downloadBlob(new Blob([out.value], { type: 'text/plain' }), `${slug(scope === 'library' ? 'library' : app.project.name)}_credits.${fmt === 'md' ? 'md' : 'txt'}`) }, '⤓ Download'),
        h('button', { class: 'btn', onclick: async () => toast(await copyText(out.value) ? 'Copied' : 'Copy failed: select the text and copy it', { type: 'ok' }) }, 'Copy')),
    ],
  });
  update();
}

export function openWhereToFind() {
  sheet({
    title: 'Where to find CC0 sounds',
    body: [
      h('p', {}, 'CC0 means the author gave up all rights: you can use the sound in any game, free or paid, without credit. Always note where a sound came from when you import it.'),
      h('ul', { class: 'help-list' },
        h('li', {}, h('strong', {}, 'Freesound'), ' (freesound.org): huge library. Use the filter "Licence: Creative Commons 0". You need a free account to download.'),
        h('li', {}, h('strong', {}, 'Kenney'), ' (kenney.nl/assets, category Audio): game-ready packs, all CC0. Great for UI, impacts and retro sounds.'),
        h('li', {}, h('strong', {}, 'OpenGameArt'), ' (opengameart.org): music and SFX. Filter by licence "CC0". Many items are CC-BY instead, which needs credit.')),
      h('p', {}, 'Tip: CC-BY is fine too, but you must credit the author. Audio Lab\'s Credits button writes that list for you. Avoid "NC" (non-commercial) or unclear licences for games you might ever sell.'),
    ],
  });
}

export { escapeHTML };
