import { Editor } from '../editor/editor';
import { peekCel } from '../core/sprite';
import { h, openPanel, promptDialog, confirmDialog, toast, esc } from './dom';
import { icon } from './icons';
import { blip } from '../app/sound';

function celThumb(ed: Editor, layerId: number): HTMLCanvasElement {
  const sp = ed.sprite;
  const c = h('canvas', { class: 'layer-thumb', width: sp.width, height: sp.height }) as HTMLCanvasElement;
  const cel = peekCel(sp, layerId, ed.frameId);
  if (cel) {
    const ctx = c.getContext('2d')!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(cel.slice().buffer), sp.width, sp.height), 0, 0);
  }
  return c;
}

/** Layers panel: list (top layer first), plus actions for the selected layer. */
export function openLayersPanel(ed: Editor) {
  let off: (() => void) | null = null;
  openPanel('Layers', (body) => {
    const list = h('div', { class: 'layer-list' });
    const opacityVal = h('span', { class: 'opacity-val' });
    const opacity = h('input', { type: 'range', min: 0, max: 255, step: 1, class: 'range' }) as HTMLInputElement;
    let opacityFrom: number | null = null;
    opacity.oninput = () => {
      if (opacityFrom == null) opacityFrom = ed.layer.opacity;
      ed.previewLayerOpacity(ed.layerId, +opacity.value);
      opacityVal.textContent = `${Math.round((+opacity.value / 255) * 100)}%`;
    };
    opacity.onchange = () => {
      if (opacityFrom != null) ed.commitLayerOpacity(ed.layerId, opacityFrom);
      opacityFrom = null;
    };

    const act = (ic: Parameters<typeof icon>[0], label: string, fn: () => void | Promise<void>) =>
      h('button', { class: 'tile tile-sm', html: `${icon(ic)}<span>${label}</span>`, onclick: () => { blip('tap'); fn(); } });

    const actions = h('div', { class: 'tile-grid tile-grid-6' },
      act('plus', 'Add', () => ed.addLayer()),
      act('duplicate', 'Duplicate', () => ed.duplicateLayer()),
      act('up', 'Up', () => { if (!ed.moveLayer(1)) toast('Already at the top'); }),
      act('down', 'Down', () => { if (!ed.moveLayer(-1)) toast('Already at the bottom'); }),
      act('pencil', 'Rename', async () => {
        const n = await promptDialog('Rename layer', 'Layer name', ed.layer.name, 'Rename');
        if (n && n !== ed.layer.name) ed.renameLayer(ed.layerId, n);
      }),
      act('trash', 'Delete', async () => {
        if (ed.sprite.layers.length <= 1) { toast('A sprite needs at least one layer'); return; }
        if (!(await confirmDialog('Delete layer?', `Delete "${ed.layer.name}" in every frame? You can undo this.`, 'Delete', true))) return;
        ed.deleteLayer();
      }),
    );

    const render = () => {
      const rows = ed.sprite.layers.slice().reverse().map((l) => {
        const eye = h('button', {
          class: `icon-btn eye ${l.visible ? '' : 'off'}`, 'aria-label': l.visible ? 'Hide layer' : 'Show layer',
          html: icon(l.visible ? 'eye' : 'eyeOff'),
          onclick: (e: Event) => { e.stopPropagation(); blip('tap'); ed.setLayerVisible(l.id, !l.visible); },
        });
        return h('div', {
          class: `layer-row ${l.id === ed.layerId ? 'on' : ''} ${l.visible ? '' : 'hidden'}`,
          role: 'button', tabindex: 0,
          onclick: () => { blip('tap'); ed.setLayer(l.id); },
        },
        eye,
        h('div', { class: 'thumb-box' }, celThumb(ed, l.id)),
        h('div', { class: 'layer-meta' }, h('b', {}, l.name), h('small', {}, `${Math.round((l.opacity / 255) * 100)}%${l.visible ? '' : ' · hidden'}`)));
      });
      list.replaceChildren(...rows);
      opacity.value = String(ed.layer.opacity);
      opacityVal.textContent = `${Math.round((ed.layer.opacity / 255) * 100)}%`;
    };

    body.append(
      list,
      h('label', { class: 'field opacity-field' }, h('span', {}, h('span', { html: `Opacity of <b>${esc(ed.layer.name)}</b>` }), opacityVal), opacity),
      actions,
      h('p', { class: 'hint' }, 'Tap a layer to draw on it. The eye hides it while you work (hidden layers stay in the file).'),
    );
    const label = body.querySelector('.opacity-field > span > span')!;
    off = ed.on((what) => {
      if (what === 'doc' || what === 'layer' || what === 'history') {
        if (opacityFrom == null) render();
        label.innerHTML = `Opacity of <b>${esc(ed.layer.name)}</b>`;
      }
    });
    render();
  }, { onClose: () => off?.() });
}
