import { RGBA, toHex, toCss, isEmptySlot } from '../core/color';
import { pickColor, renderWheelTab, renderMixTab, PaletteTarget } from './paletteTools';
import { PRESET_PALETTES, Palette, parseGpl, serializeGpl, addColors, filledColors, closeGaps, MAX_PALETTE } from '../core/palettes';
import { simpleCommand } from '../core/history';
import { Editor } from '../editor/editor';
import { h, openPanel, toast, promptDialog, confirmDialog, esc, onLongPress } from './dom';
import { icon } from './icons';
import { listPalettes, savePaletteByName, createPalette, deletePalette, StoredPalette } from '../app/paletteStore';
import { shareFile, pickFile } from '../app/platform';
import { blip } from '../app/sound';

/** "My palettes" (made in the Palette Lab, saved here, or synced from Drive). */
export const customPalettes = (): StoredPalette[] => listPalettes();

/** Replace the sprite palette as one undoable step. */
export function setPalette(ed: Editor, colors: RGBA[], name: string) {
  const sp = ed.sprite;
  const before = { colors: sp.palette.slice(), name: sp.paletteName };
  const after = { colors: colors.slice(), name };
  const apply = (v: typeof before) => { sp.palette = v.colors.slice(); sp.paletteName = v.name; ed.emit('palette'); };
  apply(after);
  ed.record(simpleCommand('Palette', () => apply(before), () => apply(after)));
}

export function openPalettePanel(ed: Editor, onRecolor?: () => void) {
  openPanel('Palette', (body, panel) => {
    const tabs = h('div', { class: 'tabs' });
    const content = h('div', { class: 'tab-content' });
    type Tab = 'colors' | 'wheel' | 'mix' | 'palettes';
    let tab: Tab = 'colors';
    const tabBtn = (t: Tab, label: string) => h('button', { class: `tab ${tab === t ? 'on' : ''}`, onclick: () => { tab = t; render(); } }, label);
    const renderTabs = () => {
      tabs.replaceChildren(tabBtn('colors', 'Colours'), tabBtn('wheel', 'Wheel'), tabBtn('mix', 'Mix'), tabBtn('palettes', 'Palettes'));
    };

    /** Add colours to the sprite palette (skipping ones already in it) as one undo step. */
    const addToPalette = (cols: RGBA[]) => {
      const sp = ed.sprite;
      const r = addColors(sp.palette, cols);
      if (!r.added && !r.skipped) { toast('Already in the palette'); return; }
      if (!r.added) { toast(`A palette can hold up to ${MAX_PALETTE} colours`); return; }
      setPalette(ed, r.palette, sp.paletteName);
      blip('ok');
      if (r.skipped) toast(`Palette full: added ${r.added} of ${r.added + r.skipped}`, 2500);
      else toast(r.added === 1 ? 'Added to the palette' : `Added ${r.added} colours`);
    };

    const target: PaletteTarget = {
      colors: () => ed.sprite.palette,
      add: addToPalette,
      selected: () => ed.color,
      select: (c) => ed.setColor(c),
      use: (c) => ed.setColor(c),
    };

    const renderColors = () => {
      const sp = ed.sprite;
      const grid = h('div', { class: 'swatch-grid big' });
      sp.palette.forEach((c, i) => {
        if (isEmptySlot(c)) {
          grid.append(h('button', { class: 'swatch empty', 'aria-label': 'Empty slot – add a colour', html: icon('plus'), onclick: async () => {
            const n = await pickColor(ed.color, 'New colour', sp.palette);
            if (n == null) return;
            const cols = sp.palette.slice(); cols[i] = n;
            setPalette(ed, cols, sp.paletteName);
            ed.setColor(n); render();
          } }));
          return;
        }
        const sw = h('button', {
          class: `swatch ${c === ed.color ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
          onclick: () => { ed.setColor(c); render(); },
        });
        onLongPress(sw, async () => {
          const n = await pickColor(c, 'Edit colour', sp.palette);
          if (n == null) return;
          const cols = sp.palette.slice(); cols[i] = n;
          setPalette(ed, cols, sp.paletteName);
          if (ed.color === c) ed.setColor(n);
          render();
        });
        grid.append(sw);
      });
      content.replaceChildren(
        h('p', { class: 'hint' }, `${esc(sp.paletteName)} · ${filledColors(sp.palette).length} colours. Tap to use, long-press to edit. Tap + to fill an empty slot.`),
        grid,
        h('div', { class: 'tile-row' },
          h('button', { class: 'tile', html: `${icon('plus')}<span>Add colour</span>`, onclick: async () => {
            if (!sp.palette.some(isEmptySlot) && sp.palette.length >= MAX_PALETTE) { toast(`A palette can hold up to ${MAX_PALETTE} colours`); return; }
            const n = await pickColor(ed.color, 'New colour', sp.palette);
            if (n == null) return;
            const r = addColors(sp.palette, [n]);
            if (r.added) setPalette(ed, r.palette, sp.paletteName);
            ed.setColor(n); render();
          } }),
          h('button', { class: 'tile', html: `${icon('trash')}<span>Remove current</span>`, onclick: () => {
            const i = sp.palette.indexOf(ed.color);
            if (i < 0) { toast('The current colour is not in the palette'); return; }
            if (filledColors(sp.palette).length <= 1) return;
            setPalette(ed, sp.palette.filter((_, j) => j !== i), sp.paletteName);
            render();
          } }),
          ...(sp.palette.some(isEmptySlot) ? [h('button', { class: 'tile', html: `${icon('check')}<span>Close gaps</span>`, onclick: () => {
            setPalette(ed, closeGaps(sp.palette), sp.paletteName);
            toast('Empty slots removed'); render();
          } })] : []),
        ),
      );
    };

    const paletteCard = (p: Palette, actions: HTMLElement[]) => h('div', { class: 'pal-card' },
      h('div', { class: 'pal-strip' }, ...p.colors.slice(0, 32).map((c) => h('i', { style: { background: toCss(c) } }))),
      h('div', { class: 'pal-meta' }, h('b', {}, p.name), h('small', {}, `${filledColors(p.colors).length} colours`)),
      h('div', { class: 'pal-actions' }, ...actions));

    const renderPalettes = () => {
      const load = (p: Palette) => h('button', { class: 'btn btn-small btn-primary', onclick: async () => {
        if (!(await confirmDialog('Load palette?', `Replace this sprite's palette with "${p.name}"? Pixels keep their colours. You can undo this.`, 'Load'))) return;
        setPalette(ed, p.colors, p.name);
        { const f = filledColors(p.colors); if (f.length) ed.setColor(f[Math.min(1, f.length - 1)]); }
        toast(`Loaded ${p.name}`); render();
      } }, 'Load');
      const customs = customPalettes();
      content.replaceChildren(
        h('div', { class: 'tile-row' },
          h('button', { class: 'tile', html: `${icon('check')}<span>Save current</span>`, onclick: async () => {
            const name = await promptDialog('Save palette', 'Palette name', ed.sprite.paletteName + (PRESET_PALETTES.some((p) => p.name === ed.sprite.paletteName) ? ' (custom)' : ''), 'Save');
            if (!name) return;
            savePaletteByName(name, ed.sprite.palette);
            ed.sprite.paletteName = name; ed.emit('palette');
            toast('Palette saved'); render();
          } }),
          h('button', { class: 'tile', html: `${icon('import')}<span>Import .gpl</span>`, onclick: async () => {
            const f = await pickFile('');
            if (!f) return;
            try {
              const p = parseGpl(await f.text(), f.name.replace(/\.gpl$/i, ''));
              createPalette(p.name, p.colors);
              toast(`Imported ${p.name} (${p.colors.length} colours)`); render();
            } catch (e) { blip('error'); toast((e as Error).message, 3000); }
          } }),
          h('button', { class: 'tile', html: `${icon('share')}<span>Export .gpl</span>`, onclick: async () => {
            const sp = ed.sprite;
            const file = sp.paletteName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'palette';
            try { await shareFile(`${file}.gpl`, serializeGpl({ name: sp.paletteName, colors: sp.palette }), 'text/plain', 'Export palette'); }
            catch (e) { toast('Export cancelled'); }
          } }),
        ),
        h('h3', {}, 'Presets'),
        ...PRESET_PALETTES.map((p) => paletteCard(p, [load(p)])),
        h('h3', {}, 'My palettes'),
        ...(customs.length ? [] : [h('p', { class: 'hint' }, 'Nothing here yet. Save the current palette, import a .gpl file, or make one in the Palette Lab on the home screen.')]),
        ...customs.map((p) => paletteCard(p, [
          load(p),
          h('button', { class: 'btn btn-small', 'aria-label': 'Delete', html: icon('trash'), onclick: async () => {
            if (!(await confirmDialog('Delete palette?', `Delete "${p.name}" from My palettes?`, 'Delete', true))) return;
            deletePalette((p as StoredPalette).id); render();
          } }),
        ])),
      );
    };

    const render = () => {
      renderTabs();
      if (tab === 'colors') renderColors();
      else if (tab === 'wheel') renderWheelTab(content, target);
      else if (tab === 'mix') renderMixTab(content, target);
      else renderPalettes();
    };
    if (onRecolor) body.append(h('button', { class: 'btn wide recolor-open', onclick: () => { panel.close(); onRecolor(); } }, '🎨 Recolour the drawing (hue shift)…'));
    body.append(tabs, content);
    render();
    void panel;
  }, { wide: true });
}

export { pickColor };
