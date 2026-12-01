// The Palette Lab: make, edit and share custom palettes away from any sprite.
// Palettes live in "My palettes" (src/app/paletteStore.ts), so every sprite can
// load them, and they sync with Drive as .gpl files that Aseprite reads too.

import { RGBA, toCss, toHex, fromHex, rgbToHsv, red, green, blue, rgbToOklab } from '../core/color';
import { PRESET_PALETTES, serializeGpl, parseGpl, addColors, MAX_PALETTE, Palette } from '../core/palettes';
import { slugify } from '../core/exports';
import { listPalettes, getPalette, createPalette, updatePalette, deletePalette, onPalettesChanged, StoredPalette } from '../app/paletteStore';
import { driveConfig, syncNow, onSyncStatus } from '../app/sync/service';
import { shareFile, shareFiles, pickFile } from '../app/platform';
import { blip } from '../app/sound';
import { h, openPanel, toast, confirmDialog, onLongPress } from './dom';
import { icon } from './icons';
import { pickColor, renderWheelTab, renderMixTab, PaletteTarget } from './paletteTools';
import { openDrivePanel } from './drivePanel';

const strip = (colors: RGBA[]) => h('div', { class: 'pal-strip' }, ...colors.slice(0, 32).map((c) => h('i', { style: { background: toCss(c) } })));
const countText = (n: number) => `${n} colour${n === 1 ? '' : 's'}`;
const gplFile = (p: { name: string; colors: RGBA[] }) => ({
  name: `${slugify(p.name) === 'sprite' && !/sprite/i.test(p.name) ? 'palette' : slugify(p.name)}.gpl`,
  data: new TextEncoder().encode(serializeGpl(p)), mime: 'text/plain',
});

export function openPaletteLab() {
  let offStore = () => {}, offSync = () => {};
  openPanel('Palette Lab', (body) => {
    const status = h('div', { class: 'lab-status' });
    const list = h('div', {});
    const renderStatus = (msg?: string) => {
      const cfg = driveConfig();
      if (!cfg.connected) {
        status.replaceChildren(h('span', {}, 'Palettes stay on this device. Connect Google Drive to share them with your other devices and Aseprite.'),
          h('button', { class: 'btn btn-small', onclick: () => openDrivePanel(() => renderStatus()) }, 'Set up'));
        return;
      }
      status.replaceChildren(h('span', {}, msg ?? 'Syncs with Drive → Pixel Projects/palettes. Aseprite on the laptop can load and save them there.'),
        h('button', { class: 'btn btn-small', onclick: () => { void syncNow(); } }, 'Sync now'));
    };
    const renderList = () => {
      const pals = listPalettes();
      list.replaceChildren(
        h('h3', {}, `My palettes (${pals.length})`),
        ...(pals.length ? [] : [h('p', { class: 'hint' }, 'Nothing brewing yet. Tap New palette to start one.')]),
        ...pals.map((p) => h('button', { class: 'pal-card lab-card', onclick: () => openLabEditor(p.id) },
          strip(p.colors),
          h('span', { class: 'pal-meta' }, h('b', {}, p.name), h('small', {}, countText(p.colors.length) + (p.driveId ? ' · on Drive' : ''))),
          h('span', { class: 'lab-open', html: icon('right') }))),
      );
    };
    body.append(
      h('p', { class: 'hint' }, 'Brew your own palettes. Every sprite can load them from Palette → Palettes → My palettes.'),
      status,
      h('div', { class: 'tile-row' },
        h('button', { class: 'tile', html: `${icon('plus')}<span>New palette</span>`, onclick: () => openNewPalette() }),
        h('button', { class: 'tile', html: `${icon('import')}<span>Import .gpl</span>`, onclick: async () => {
          const f = await pickFile('');
          if (!f) return;
          try {
            const p = parseGpl(await f.text(), f.name.replace(/\.gpl$/i, ''));
            createPalette(p.name, p.colors);
            blip('ok'); toast(`Imported ${p.name} (${countText(p.colors.length)})`);
          } catch (e) { blip('error'); toast((e as Error).message, 3000); }
        } }),
        h('button', { class: 'tile', html: `${icon('share')}<span>Export all</span>`, onclick: async () => {
          const pals = listPalettes().filter((p) => p.colors.length);
          if (!pals.length) { toast('No palettes to export yet'); return; }
          const used = new Set<string>();
          const files = pals.map((p) => {
            const f = gplFile(p);
            let n = 2; const base = f.name.replace(/\.gpl$/, '');
            while (used.has(f.name)) f.name = `${base}-${n++}.gpl`;
            used.add(f.name);
            return f;
          });
          try { await shareFiles(files, 'Export palettes'); } catch { toast('Export cancelled'); }
        } })),
      list,
    );
    renderStatus(); renderList();
    offStore = onPalettesChanged(renderList);
    offSync = onSyncStatus((s) => renderStatus(s.busy ? 'Syncing…' : s.message));
    void syncNow(); // pick up palettes saved on other devices or in Aseprite
  }, { wide: true, onClose: () => { offStore(); offSync(); void syncNow(); } });
}

function openNewPalette() {
  openPanel('New palette', (body, panel) => {
    const name = h('input', { class: 'text-input wide', type: 'text', value: 'New palette', maxlength: 60, 'aria-label': 'Palette name' }) as HTMLInputElement;
    const start = (colors: RGBA[]) => {
      const p = createPalette(name.value.trim() || 'New palette', colors);
      blip('ok'); panel.close(); openLabEditor(p.id);
    };
    const option = (title: string, colors: RGBA[], sub: string) => h('button', { class: 'pal-card lab-card', onclick: () => start(colors) },
      colors.length ? strip(colors) : h('span', { class: 'lab-empty', html: icon('plus') }),
      h('span', { class: 'pal-meta' }, h('b', {}, title), h('small', {}, sub)));
    const mine: Palette[] = listPalettes();
    body.append(
      h('label', { class: 'field' }, h('span', {}, 'Name'), name),
      h('h3', {}, 'Start from'),
      option('Empty', [], 'Add colours one by one'),
      ...PRESET_PALETTES.map((p) => option(p.name, p.colors, countText(p.colors.length))),
      ...(mine.length ? [h('h3', {}, 'A copy of')] : []),
      ...mine.map((p) => option(p.name, p.colors, countText(p.colors.length))),
    );
    setTimeout(() => { name.focus(); name.select(); }, 50);
  });
}

/** Sort colours by hue, with greys first and darker before lighter. */
function sortByHue(colors: RGBA[]): RGBA[] {
  const key = (c: RGBA) => {
    const [hh, ss] = rgbToHsv(red(c), green(c), blue(c));
    const L = rgbToOklab(red(c), green(c), blue(c))[0];
    return { grey: ss < 0.12, hue: Math.round(hh / 20), L };
  };
  return colors.slice().sort((a, b) => {
    const A = key(a), B = key(b);
    if (A.grey !== B.grey) return A.grey ? -1 : 1;
    if (!A.grey && A.hue !== B.hue) return A.hue - B.hue;
    return A.L - B.L;
  });
}

function openLabEditor(id: string) {
  let sel: number | null = null;
  openPanel('Palette', (body, panel) => {
    const pal = () => getPalette(id);
    if (!pal()) { panel.close(); return; }
    const save = (colors: RGBA[]) => updatePalette(id, { colors });
    const tabs = h('div', { class: 'tabs' });
    const content = h('div', { class: 'tab-content' });
    type Tab = 'colors' | 'wheel' | 'mix';
    let tab: Tab = 'colors';
    const tabBtn = (t: Tab, label: string) => h('button', { class: `tab ${tab === t ? 'on' : ''}`, onclick: () => { tab = t; render(); } }, label);

    const add = (cols: RGBA[]) => {
      const p = pal()!;
      const r = addColors(p.colors, cols);
      if (!r.added && !r.skipped) { toast('Already in the palette'); return; }
      if (!r.added) { toast(`A palette can hold up to ${MAX_PALETTE} colours`); return; }
      save(r.palette);
      blip('ok');
      toast(r.skipped ? `Palette full: added ${r.added} of ${r.added + r.skipped}` : r.added === 1 ? 'Added to the palette' : `Added ${r.added} colours`);
    };
    const target: PaletteTarget = {
      colors: () => pal()?.colors ?? [],
      add,
      selected: () => { const p = pal(); return p && sel != null ? p.colors[sel] ?? null : null; },
      select: (c) => { const i = pal()?.colors.indexOf(c) ?? -1; sel = i >= 0 ? i : sel; },
    };

    const nameIn = h('input', { class: 'text-input wide lab-name', type: 'text', maxlength: 60, value: pal()!.name, 'aria-label': 'Palette name', enterkeyhint: 'done' }) as HTMLInputElement;
    nameIn.onchange = () => { const n = nameIn.value.trim(); if (n) updatePalette(id, { name: n }); else nameIn.value = pal()!.name; };
    nameIn.onkeydown = (e) => { if (e.key === 'Enter') nameIn.blur(); };

    const renderColors = () => {
      const p = pal()!;
      if (sel != null && sel >= p.colors.length) sel = p.colors.length ? p.colors.length - 1 : null;
      const grid = h('div', { class: 'swatch-grid big' });
      p.colors.forEach((c, i) => {
        const sw = h('button', { class: `swatch ${sel === i ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c), onclick: () => { sel = sel === i ? null : i; blip('tap'); render(); } });
        onLongPress(sw, async () => {
          const n = await pickColor(c, 'Edit colour', p.colors);
          if (n == null) return;
          const cols = pal()!.colors.slice(); cols[i] = n; save(cols); sel = i; render();
        });
        grid.append(sw);
      });
      grid.append(h('button', { class: 'swatch empty', 'aria-label': 'Add a colour', html: icon('plus'), onclick: async () => {
        if (p.colors.length >= MAX_PALETTE) { toast(`A palette can hold up to ${MAX_PALETTE} colours`); return; }
        const n = await pickColor(target.selected() ?? p.colors[p.colors.length - 1] ?? 0xff4d5dff, 'New colour', p.colors);
        if (n == null) return;
        add([n]); target.select(n); render();
      } }));

      // The selected colour: exact hex entry, edit on the wheel, move, delete.
      let selBar: HTMLElement | null = null;
      if (sel != null) {
        const i = sel, c = p.colors[i];
        const big = h('div', { class: 'cp-preview', style: { background: toCss(c) } });
        const hexIn = h('input', { class: 'text-input mix-hex', type: 'text', maxlength: 7, value: toHex(c).toUpperCase(), autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Hex code' }) as HTMLInputElement;
        const parse = () => { const v = fromHex(hexIn.value); return v == null ? null : (v | 0xff000000) >>> 0; };
        hexIn.onfocus = () => hexIn.select();
        hexIn.oninput = () => {
          const v = parse();
          hexIn.classList.toggle('bad', v == null && hexIn.value.replace('#', '').length >= 3);
          if (v == null) return;
          big.style.background = toCss(v);
          (grid.children[i] as HTMLElement).style.background = toCss(v);
          const cols = pal()!.colors.slice(); cols[i] = v; save(cols);
        };
        hexIn.onchange = () => { if (parse() == null) { toast('Use a hex code like #FF5D8F'); blip('error'); } render(); };
        hexIn.onkeydown = (e) => { if (e.key === 'Enter') hexIn.blur(); };
        const move = (d: number) => {
          const j = i + d, cols = pal()!.colors.slice();
          if (j < 0 || j >= cols.length) return;
          [cols[i], cols[j]] = [cols[j], cols[i]]; save(cols); sel = j; blip('tap'); render();
        };
        selBar = h('div', { class: 'lab-sel' }, big, hexIn,
          h('button', { class: 'btn btn-small', 'aria-label': 'Move left', onclick: () => move(-1) }, '◀'),
          h('button', { class: 'btn btn-small', 'aria-label': 'Move right', onclick: () => move(1) }, '▶'),
          h('button', { class: 'btn btn-small', onclick: async () => {
            const n = await pickColor(c, 'Edit colour', p.colors);
            if (n == null) return;
            const cols = pal()!.colors.slice(); cols[i] = n; save(cols); render();
          } }, 'Wheel'),
          h('button', { class: 'btn btn-small', 'aria-label': 'Remove colour', html: icon('trash'), onclick: () => {
            save(pal()!.colors.filter((_, j) => j !== i)); sel = null; blip('tap'); render();
          } }));
      }
      content.replaceChildren(
        h('p', { class: 'hint' }, `${countText(p.colors.length)}. Tap a colour to select it, long-press to edit it on the wheel, + to add one.`),
        grid,
        ...(selBar ? [selBar] : []),
        h('div', { class: 'tile-row' },
          h('button', { class: 'tile', html: `${icon('sparkle')}<span>Sort by hue</span>`, onclick: () => {
            const cur = pal()!.colors;
            if (cur.length < 2) return;
            const keep = sel != null ? cur[sel] : null;
            const sorted = sortByHue(cur); save(sorted);
            sel = keep != null ? sorted.indexOf(keep) : null;
            blip('ok'); render();
          } }),
          h('button', { class: 'tile', html: `${icon('share')}<span>Export .gpl</span>`, onclick: async () => {
            const cur = pal()!;
            if (!cur.colors.length) { toast('Add a colour first'); return; }
            const f = gplFile(cur);
            try { await shareFile(f.name, f.data, f.mime, 'Export palette'); } catch { toast('Export cancelled'); }
          } }),
          h('button', { class: 'tile', html: `${icon('duplicate')}<span>Duplicate</span>`, onclick: () => {
            const cur = pal()!;
            const copy = createPalette(`${cur.name} copy`, cur.colors);
            toast(`Made "${copy.name}"`); panel.close(); openLabEditor(copy.id);
          } }),
          h('button', { class: 'tile', html: `${icon('trash')}<span>Delete palette</span>`, onclick: async () => {
            const cur = pal()!;
            const onDrive = (cur as StoredPalette).driveId ? ' It moves to Drive\'s trash, so your other devices drop it too.' : '';
            if (!(await confirmDialog('Delete palette?', `Delete "${cur.name}"? Sprites that already use these colours keep them.${onDrive}`, 'Delete', true))) return;
            deletePalette(id); toast('Palette deleted'); panel.close();
          } })),
      );
    };

    const render = () => {
      if (!pal()) { panel.close(); return; }
      tabs.replaceChildren(tabBtn('colors', 'Colours'), tabBtn('wheel', 'Wheel'), tabBtn('mix', 'Mix'));
      if (tab === 'colors') renderColors();
      else if (tab === 'wheel') renderWheelTab(content, target);
      else renderMixTab(content, target);
    };
    body.append(h('label', { class: 'field' }, h('span', {}, 'Name'), nameIn), tabs, content);
    render();
  }, { wide: true });
}
