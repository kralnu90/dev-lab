import { h, openPanel, tileBtn, toast, confirmDialog, promptDialog, onLongPress, esc } from './dom';
import { icon } from './icons';
import { markSvg } from '../brand/mark';
import { listProjects, loadProject, saveProject, deleteProject, newId, ProjectMeta } from '../app/storage';
import { settings, saveSettings } from '../app/settings';
import { createSprite, cloneSprite, MIN_SIZE, MAX_SIZE, clampSize, TileGrid } from '../core/sprite';
import { PRESET_PALETTES, DEFAULT_PALETTE, Palette } from '../core/palettes';
import { toCss } from '../core/color';
import { customPalettes } from './palettePanel';
import { openPaletteLab } from './paletteLab';
import { openSettingsPanel, openMorePanel } from './menus';
import { makeThumb } from './editorScreen';
import { VERSION, RELEASES_URL } from '../app/version';
import { openExternal, pickFile } from '../app/platform';
import { readAseprite, AseError } from '../core/aseprite';
import { blip } from '../app/sound';
import { tokenDaysLeft, githubConfig } from '../app/githubConfig';
import { openGithubSetup } from './githubSetup';
import { driveConfig, syncNow, noteProjectDeleted, onSyncStatus } from '../app/sync/service';
import { openDrivePanel, driveStatusText } from './drivePanel';
import { syncLabFiles, labFilesAvailable } from '../app/labFiles';
import { startAppUpdate } from '../app/update';

interface Template { id: string; name: string; w: number; h: number; grid: TileGrid | null; note: string; }

export const TEMPLATES: Template[] = [
  { id: 'char16', name: '16×16 Character', w: 16, h: 16, grid: null, note: 'Classic small hero or enemy' },
  { id: 'spr32', name: '32×32 Sprite', w: 32, h: 32, grid: null, note: 'More detail, still tiny' },
  { id: 'big64', name: '64×64 Large', w: 64, h: 64, grid: null, note: 'Bosses and portraits' },
  { id: 'tiles', name: 'Tileset 128×128', w: 128, h: 128, grid: { w: 16, h: 16 }, note: '8×8 grid of 16 px tiles' },
];

let labToastShown = false;
export async function renderHome(root: HTMLElement, open: (id: string) => void, updateVersion: string | null) {
  // Linux app: sprites from the Kralnu Dev Lab folder and the phone's Drive folder come in first (once per start).
  if (labFilesAvailable) {
    const msg = await syncLabFiles();
    if (msg && !labToastShown) { labToastShown = true; setTimeout(() => toast(msg, 3500), 300); }
  }
  const projects = await listProjects();
  const last = projects.find((p) => p.id === settings().lastProjectId) ?? projects[0];

  const newBtn = () => openNewSprite(async (id) => open(id));
  const primary = last
    ? h('button', { class: 'primary-btn', onclick: () => { blip('ok'); open(last.id); } },
      h('img', { src: last.thumb, alt: '' }),
      h('span', {}, h('b', {}, 'Continue'), h('small', {}, last.name)))
    : h('button', { class: 'primary-btn', onclick: () => { blip('ok'); newBtn(); }, html: `${icon('plus')}<span><b>New sprite</b><small>Start drawing</small></span>` });

  const grid = h('div', { class: 'project-grid' });
  for (const p of projects) grid.append(projectCard(p, open, () => renderHome(root, open, updateVersion)));

  const banner = updateVersion
    ? h('div', { class: 'update-banner' }, h('span', {}, `A new version is available (v${updateVersion})`),
      h('button', { class: 'btn btn-small btn-primary', onclick: () => startAppUpdate(() => openExternal(RELEASES_URL)) }, 'Update'))
    : null;

  const days = githubConfig().hasToken ? tokenDaysLeft() : null;
  const tokenBanner = days != null && days < 14
    ? h('div', { class: 'update-banner warn' }, h('span', {}, days < 0 ? 'Your GitHub token has expired' : `Your GitHub token expires in ${days} day${days === 1 ? '' : 's'}`),
      h('button', { class: 'btn btn-small btn-primary', onclick: () => openGithubSetup(() => renderHome(root, open, updateVersion)) }, 'Renew'))
    : null;

  root.replaceChildren(h('div', { class: 'home' },
    banner,
    tokenBanner,
    // Back to the Kralnu Dev Lab launcher (web, and the Dev Lab Android/Linux apps, where every tool shares one origin).
    h('a', { class: 'lab-back', href: '../', 'aria-label': 'Back to the Dev Lab' }, '← Dev Lab'),
    h('header', { class: 'home-head', html: `${markSvg(56)}<div><h1>Pixel Art</h1><small>Sprites &amp; animation · Kralnu Dev Lab</small></div>` }),
    syncLine(() => renderHome(root, open, updateVersion)),
    primary,
    h('div', { class: 'tile-row home-tiles' },
      last ? tileBtn('plus', 'New sprite', newBtn) : null,
      tileBtn('palette', 'Palette Lab', () => openPaletteLab()),
      tileBtn('gear', 'Settings', () => openSettingsPanel()),
      tileBtn('tiles', 'More', () => openMorePanel(() => {}))),
    projects.length ? h('h2', { class: 'section-title' }, `Your sprites (${projects.length})`) : h('p', { class: 'hint center' }, 'Your sprites will appear here.'),
    grid,
    h('div', { class: 'version-tag' }, `v${VERSION}`),
  ));
}

let offSync: (() => void) | null = null;

/** "Synced 2 min ago · Sync now" line; tapping it opens Drive settings. */
function syncLine(refresh: () => void): HTMLElement {
  const cfg = driveConfig();
  const text = h('span', {}, cfg.connected ? driveStatusText() : 'Google Drive: not connected');
  const btn = cfg.connected
    ? h('button', { class: 'btn btn-small', onclick: async (e: Event) => { e.stopPropagation(); await syncNow(); refresh(); } }, 'Sync now')
    : h('button', { class: 'btn btn-small', onclick: (e: Event) => { e.stopPropagation(); openDrivePanel(refresh); } }, 'Set up');
  offSync?.();
  offSync = onSyncStatus((s) => { text.textContent = s.message; btn.toggleAttribute('disabled', s.busy); if (!s.busy) setTimeout(refresh, 600); });
  return h('div', { class: 'sync-line', onclick: () => openDrivePanel(refresh) }, text, btn);
}

function projectCard(p: ProjectMeta, open: (id: string) => void, refresh: () => void) {
  const card = h('button', { class: 'project-card', onclick: () => { blip('tap'); open(p.id); } },
    h('div', { class: 'thumb' }, h('img', { src: p.thumb, alt: '' })),
    h('b', {}, p.name),
    h('small', {}, `${p.width}×${p.height}${p.frames > 1 ? ` · ${p.frames} frames` : ''}`));
  onLongPress(card, () => openProjectMenu(p, refresh));
  return card;
}

function openProjectMenu(p: ProjectMeta, refresh: () => void) {
  openPanel(p.name, (body, panel) => {
    body.append(h('div', { class: 'tile-grid' },
      tileBtn('pencil', 'Rename', async () => {
        const name = await promptDialog('Rename sprite', 'Name', p.name, 'Rename');
        if (!name) return;
        const rec = await loadProject(p.id);
        if (!rec) return;
        rec.sprite.name = name;
        await saveProject({ ...rec.meta, name, updatedAt: Date.now() }, rec.sprite);
        panel.close(); refresh();
      }),
      tileBtn('duplicate', 'Duplicate', async () => {
        const rec = await loadProject(p.id);
        if (!rec) return;
        const sprite = cloneSprite(rec.sprite);
        sprite.name = `${rec.sprite.name} copy`;
        const now = Date.now();
        await saveProject({ ...rec.meta, id: newId(), name: sprite.name, createdAt: now, updatedAt: now }, sprite);
        panel.close(); toast('Duplicated'); refresh();
      }),
      tileBtn('trash', 'Delete', async () => {
        if (!(await confirmDialog('Delete sprite?', `Delete "${p.name}" from this device? This cannot be undone.`, 'Delete', true))) return;
        noteProjectDeleted(p.id);
        await deleteProject(p.id);
        if (settings().lastProjectId === p.id) saveSettings({ lastProjectId: null });
        panel.close(); refresh();
      }),
    ));
  });
}

async function importAsepriteFile(onCreated: (id: string) => void): Promise<boolean> {
  const f = await pickFile('');
  if (!f) return false;
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const name = f.name.replace(/\.(aseprite|ase)$/i, '') || 'Imported';
    const { sprite, warnings } = readAseprite(bytes, name);
    const now = Date.now();
    const meta: ProjectMeta = { id: newId(), name, width: sprite.width, height: sprite.height, frames: sprite.frames.length, createdAt: now, updatedAt: now, thumb: makeThumb(sprite, sprite.frames[0].id) };
    await saveProject(meta, sprite);
    blip('ok');
    onCreated(meta.id);
    if (warnings.length) {
      setTimeout(() => openPanel('Imported with changes', (body, p) => {
        body.append(h('p', {}, `"${name}" opened, but a few things were simplified:`),
          h('ul', { class: 'changes' }, ...warnings.map((w) => h('li', {}, w))),
          h('div', { class: 'row-btns' }, h('button', { class: 'btn btn-primary', onclick: () => p.close() }, 'OK')));
      }), 300);
    } else toast(`Opened ${f.name}`);
    return true;
  } catch (e) {
    blip('error');
    toast(e instanceof AseError ? e.message : 'Could not read that file. Is it an .aseprite file?', 3500);
    return false;
  }
}

function openNewSprite(onCreated: (id: string) => void) {
  openPanel('New sprite', (body, panel) => {
    let tpl: Template | null = TEMPLATES[0];
    let w = 16, hgt = 16, tileSize = 0;
    const palettes: Palette[] = [...PRESET_PALETTES, ...customPalettes()];
    let palIdx = palettes.indexOf(DEFAULT_PALETTE);

    const nameIn = h('input', { class: 'text-input', type: 'text', value: 'Untitled', maxlength: 60 }) as HTMLInputElement;
    const tplRow = h('div', { class: 'template-grid' });
    const custom = h('div', { class: 'custom-size' });
    const palRow = h('div', { class: 'pal-pick' });

    const stepper = (label: string, get: () => number, set: (v: number) => void) => {
      const input = h('input', { class: 'num', type: 'number', min: MIN_SIZE, max: MAX_SIZE, value: get(), inputmode: 'numeric' }) as HTMLInputElement;
      input.onchange = () => { set(clampSize(+input.value)); input.value = String(get()); };
      const bump = (d: number) => { set(clampSize(get() + d)); input.value = String(get()); };
      return h('label', { class: 'stepper' }, h('span', {}, label),
        h('button', { class: 'btn btn-small', onclick: () => bump(get() <= 16 ? -8 : -16) }, '−'),
        input,
        h('button', { class: 'btn btn-small', onclick: () => bump(get() < 16 ? 8 : 16) }, '+'));
    };

    const render = () => {
      tplRow.replaceChildren(...TEMPLATES.map((t) => h('button', {
        class: `template ${tpl?.id === t.id ? 'on' : ''}`,
        onclick: () => { tpl = t; w = t.w; hgt = t.h; tileSize = t.grid?.w ?? 0; render(); },
      }, h('b', {}, t.name), h('small', {}, t.note))),
      h('button', { class: `template ${!tpl ? 'on' : ''}`, onclick: () => { tpl = null; render(); } },
        h('b', {}, 'Custom size'), h('small', {}, `${MIN_SIZE}–${MAX_SIZE} px`)));
      custom.style.display = tpl ? 'none' : '';
      if (!tpl) {
        const tileSel = h('select', { class: 'select' },
          ...[0, 8, 16, 32].map((n) => h('option', { value: n, selected: n === tileSize }, n ? `${n}×${n} tiles` : 'No tile grid'))) as HTMLSelectElement;
        tileSel.onchange = () => { tileSize = +tileSel.value; };
        custom.replaceChildren(
          stepper('Width', () => w, (v) => { w = v; }),
          stepper('Height', () => hgt, (v) => { hgt = v; }),
          h('label', { class: 'field' }, h('span', {}, 'Tile grid'), tileSel));
      }
      palRow.replaceChildren(...palettes.map((p, i) => h('button', {
        class: `pal-chip ${i === palIdx ? 'on' : ''}`, onclick: () => { palIdx = i; render(); },
      }, h('span', { class: 'pal-mini' }, ...p.colors.slice(0, 8).map((c) => h('i', { style: { background: toCss(c) } }))), esc(p.name))));
    };

    body.append(
      h('button', { class: 'export-row', onclick: async () => {
        blip('tap');
        if (await importAsepriteFile((id) => { panel.close(); onCreated(id); })) panel.close();
      } }, h('span', { html: icon('import') }), h('span', { class: 'export-meta' }, h('b', {}, 'Open an .aseprite file'), h('small', {}, '.aseprite or .ase, up to 256×256'))),
      h('label', { class: 'field' }, h('span', {}, 'Name'), nameIn),
      h('h3', {}, 'Size'), tplRow, custom,
      h('h3', {}, 'Palette'), palRow,
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn btn-primary wide', onclick: async () => {
          const pal = palettes[palIdx] ?? DEFAULT_PALETTE;
          const grid = tileSize ? { w: tileSize, h: tileSize } : null;
          const sprite = createSprite({ name: nameIn.value.trim() || 'Untitled', width: w, height: hgt, palette: pal.colors, paletteName: pal.name, grid });
          const now = Date.now();
          const meta: ProjectMeta = { id: newId(), name: sprite.name, width: sprite.width, height: sprite.height, frames: 1, createdAt: now, updatedAt: now, thumb: makeThumb(sprite, sprite.frames[0].id) };
          await saveProject(meta, sprite);
          blip('ok');
          panel.close();
          onCreated(meta.id);
        } }, 'Create sprite')),
    );
    render();
  }, { wide: true });
}
