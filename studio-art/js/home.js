// Home: Continue (big), New, Import, Settings, More, Install; then your paintings.
import { h, toast, menuSheet, promptSheet, confirmSheet, tileBtn, pickFiles, downloadBlob, sheet } from '../../tileset-creator/js/ui.js';
import { listPaintings, loadPainting, savePainting, deletePainting, syncFiles, filesAvailable } from './storage.js';
import { PRESETS, PAPERS, newPainting, newLayer, cleanSize, uid } from './model.js';
import { openSettings, openMore } from './menus.js';
import { openBackgroundSheet, bgById } from './backgrounds.js';
import { paintingFile, importPaintingFile, canvasToBlob } from './export.js';
import { openSchool, progress, pruneLinks } from './course.js';
import { openPractice } from './practice.js';
import { openDaily, todayStatus } from './daily.js';

export async function renderHome(root, { open, settings }) {
  // Linux app: bring in paintings from ~/Kralnu Dev Lab/Studio Art first (only waits on the first visit).
  if (filesAvailable) { const r = await syncFiles(); if (r.imported && !r.told) { r.told = true; setTimeout(() => toast(`${r.imported} painting${r.imported === 1 ? '' : 's'} brought in from your Kralnu Dev Lab folder`), 300); } }
  const list = await listPaintings();
  pruneLinks(settings, list.map(m => m.id));
  const lastId = settings.get('lastId', null);
  const last = list.find(m => m.id === lastId) || list[0];
  const refresh = () => renderHome(root, { open, settings });
  const urls = [];
  const thumb = (m, cls) => {
    if (!m.thumb) return h('span', { class: cls + ' pico' }, '🖌️');
    const u = URL.createObjectURL(m.thumb); urls.push(u);
    return h('img', { class: cls, src: u, alt: '' });
  };

  const chooseNew = () => {
    const sh = sheet({ title: 'New painting' });
    let paper = settings.get('paper', '#ffffff'), bg = null;
    const bgBtn = h('button', { class: 'btn ghost bg-pick' }, '🖼️ Background: none');
    const setBg = id => { bg = id; bgBtn.textContent = '🖼️ Background: ' + (id ? bgById(id).label : 'none'); };
    bgBtn.onclick = () => { const s2 = openBackgroundSheet(id => setBg(id), { paper: paper || '#ffffff' }); s2.body.prepend(h('button', { class: 'btn ghost wide', onclick: () => { s2.close(); setBg(null); } }, 'No background (just the paper)')); };
    const create = async (w, hh) => {
      const s = cleanSize(w, hh);
      const p = newPainting({ w: s.w, h: s.h, paper });
      settings.set('paper', paper);
      if (bg) settings.set('newBg', { pid: p.id, id: bg });
      sh.close();
      await savePainting(p, null);
      open(p.id);
    };
    const papers = h('div', { class: 'paper-row', role: 'radiogroup', 'aria-label': 'Paper' },
      ...[...PAPERS, null].map(c => {
        const b = h('button', { class: 'paper-sw' + (c === null ? ' clear' : ''), role: 'radio', 'aria-checked': String(c === paper), 'aria-label': c === null ? 'See-through (no paper)' : 'Paper ' + c, title: c === null ? 'See-through' : c, style: c ? { background: c } : null });
        b.onclick = () => { paper = c; papers.querySelectorAll('.paper-sw').forEach(x => x.setAttribute('aria-checked', String(x === b))); };
        return b;
      }));
    const cw = h('input', { class: 'field num', type: 'number', min: 16, max: 4096, value: settings.get('customW', 1600), 'aria-label': 'Width in pixels' });
    const ch = h('input', { class: 'field num', type: 'number', min: 16, max: 4096, value: settings.get('customH', 1200), 'aria-label': 'Height in pixels' });
    sh.body.append(
      h('div', { class: 'grid two' }, ...PRESETS.map(pr => h('button', { class: 'tile', onclick: () => create(pr.w, pr.h) },
        h('span', { class: 'ico size-ico', style: { aspectRatio: `${pr.w} / ${pr.h}` } }), h('span', { class: 'lbl' }, pr.label), h('span', { class: 'sub' }, `${pr.w} × ${pr.h} · ${pr.sub}`)))),
      h('h3', {}, 'Your own size'),
      h('div', { class: 'btn-row left' }, h('span', { class: 'pair' }, cw, '×', ch, 'px'),
        h('button', { class: 'btn', onclick: () => { settings.set('customW', +cw.value); settings.set('customH', +ch.value); create(+cw.value, +ch.value); } }, 'Create')),
      h('p', { class: 'hint' }, 'Up to 4096 pixels a side. Bigger paintings allow fewer layers (so your device doesn\'t run out of memory).'),
      h('h3', {}, 'Paper'), papers,
      h('h3', {}, 'Background'), h('div', { class: 'btn-row left' }, bgBtn),
      h('p', { class: 'hint' }, 'Optional: a paper texture, sky, grid or comic page on a locked layer at the bottom. Pick it before the size.'));
  };

  const primary = last
    ? h('button', { class: 'primary-btn', onclick: () => open(last.id) }, thumb(last, 'pcover'), h('span', {}, h('b', {}, 'Continue'), h('small', {}, last.name)))
    : h('button', { class: 'primary-btn', onclick: chooseNew }, h('span', { class: 'pico' }, '🖌️'), h('span', {}, h('b', {}, 'New painting'), h('small', {}, 'Sketch, paint and design with layers')));

  const installBtn = tileBtn('📲', 'Install', () => { KDL.promptInstall().then(r => { if (r === 'unavailable') toast(KDL.installHelp(), { ms: 7000 }); }); }, { class: 'tile hidden' });
  const unsub = KDL.onInstallChange(can => installBtn.classList.toggle('hidden', !can));

  root.replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-head' },
      h('a', { class: 'icon-btn', href: '../', 'aria-label': 'Back to the Dev Lab', title: 'Back to the Dev Lab' }, '←'),
      h('div', {}, h('h1', {}, '🖌️ Studio Art'), h('small', {}, 'Painting and concept art · Kralnu Dev Lab'))),
    primary,
    h('div', { class: 'grid home-tiles' },
      tileBtn('＋', 'New', chooseNew),
      tileBtn('🎓', 'Art School', () => openSchool({ settings, open }), { class: 'tile school-tile', title: progress(settings).n ? `${progress(settings).n} of ${progress(settings).total} lessons done` : 'A drawing course for complete beginners' }),
      (() => { const st = todayStatus(settings); const t = tileBtn('📅', `Day ${st.day}`, () => openDaily({ settings, open, onChange: () => { const n = todayStatus(settings); t.classList.toggle('due', !n.submitted); } }), { class: 'tile daily-tile' + (st.submitted ? '' : ' due'), title: st.submitted ? 'Today\'s daily challenge is done' : 'Today\'s daily pixel challenge' }); return t; })(),
      tileBtn('🖍️', 'Practice', () => openPractice({ settings, open }), { class: 'tile practice-tile', title: 'Ready-made line art to practise shading, shadows and colouring' }),
      tileBtn('📂', 'Import', () => importFiles(open, refresh)),
      tileBtn('⚙️', 'Settings', () => openSettings(settings)),
      tileBtn('☰', 'More', () => openMore()),
      installBtn),
    list.length ? h('h2', { class: 'section-title' }, `Your paintings (${list.length})`) : h('div', { class: 'hint center' }, h('p', {}, 'Your paintings will appear here. Everything is saved on this device.'), h('p', {}, 'Never drawn before? Start with 🎓 Art School: step-by-step lessons for complete beginners.')),
    h('div', { class: 'project-grid art-grid' }, ...list.map(m => card(m, open, refresh, thumb)))));
  root._cleanup && root._cleanup();
  root._cleanup = () => { unsub(); urls.forEach(u => URL.revokeObjectURL(u)); };
}

function card(m, open, refresh, thumb) {
  return h('div', { class: 'project-card' },
    h('button', { class: 'pc-open', onclick: () => open(m.id), 'aria-label': `Open ${m.name}` },
      h('span', { class: 'pc-pic' }, thumb(m, 'pc-img')),
      h('span', { class: 'pc-name' }, m.name),
      h('small', {}, `${m.w} × ${m.h} · ${m.layers} layer${m.layers === 1 ? '' : 's'}`)),
    h('button', { class: 'icon-btn pc-more', 'aria-label': `Options for ${m.name}`, onclick: () => menuSheet(m.name, [
      { icon: '📂', label: 'Open', action: () => open(m.id) },
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename painting', value: m.name }); if (!n) return; const p = await loadPainting(m.id); p.name = n; p.modified = Date.now(); await savePainting(p); refresh(); } },
      { icon: '⧉', label: 'Duplicate', action: async () => { const p = await loadPainting(m.id); p.id = uid(); p.name = (p.name + ' copy').slice(0, 60); p.created = p.modified = Date.now(); await savePainting(p, m.thumb); refresh(); } },
      { icon: '💾', label: 'Download Studio Art file', hint: 'Open it here again on any device', action: async () => { try { const f = await paintingFile(await loadPainting(m.id)); downloadBlob(f.blob, f.name); } catch (e) { toast(e.message, { type: 'error' }); } } },
      { icon: '🗑️', label: 'Delete', danger: true, action: async () => { if (!(await confirmSheet({ title: `Delete "${m.name}"?`, message: 'It is removed from this device with all its layers. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return; await deletePainting(m.id); refresh(); } },
    ]) }, '⋯'));
}

/** Import Studio Art files, or pictures (each becomes a painting its own size, with a layer on top to draw on). */
async function importFiles(open, refresh) {
  const files = await pickFiles({ accept: 'image/*,.json,application/json', multiple: true });
  if (!files.length) return;
  let lastId = null, n = 0;
  for (const f of files) {
    try {
      let p;
      if (f.type.startsWith('image/')) {
        const img = await createImageBitmap(f).catch(() => { throw new Error('this browser can\'t read that picture'); });
        const s = cleanSize(img.width, img.height);
        p = newPainting({ name: f.name.replace(/\.[^.]+$/, ''), w: s.w, h: s.h, paper: '#ffffff' });
        const c = document.createElement('canvas'); c.width = s.w; c.height = s.h;
        c.getContext('2d').drawImage(img, 0, 0, s.w, s.h);
        const pic = newLayer('Picture', { data: await canvasToBlob(c) });
        p.layers = [pic, ...p.layers]; // the picture under an empty sketch layer
        if (s.w !== img.width || s.h !== img.height) toast(`${f.name} was made smaller to ${s.w} × ${s.h} (the most Studio Art paints at)`, { ms: 5000 });
      } else p = await importPaintingFile(f);
      await savePainting(p, null); lastId = p.id; n++;
    } catch (e) { toast(`${f.name}: ${e instanceof SyntaxError ? 'not a Studio Art file' : e.message}`, { type: 'error', ms: 6000 }); }
  }
  if (n === 1) open(lastId); else if (n > 1) { toast(`Imported ${n} paintings`, { type: 'ok' }); refresh(); }
}
