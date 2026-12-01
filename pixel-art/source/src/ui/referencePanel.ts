import { CanvasView, ReferenceImage } from '../editor/view';
import { h, openPanel, toast, toggleRow, confirmDialog } from './dom';
import { icon } from './icons';
import { pickFile } from '../app/platform';
import { saveReference, deleteReference, loadReference, RefRecord } from '../app/storage';
import { blip } from '../app/sound';

const MAX_REF = 1600;

/** Decode an image file, shrinking big photos so they don't eat memory. */
async function decodeImage(file: Blob): Promise<{ bmp: ImageBitmap; blob: Blob }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_REF / Math.max(bmp.width, bmp.height));
  if (k >= 1) return { bmp, blob: file };
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/png'));
  return { bmp: await createImageBitmap(blob), blob };
}

function fitRef(img: { width: number; height: number }, w: number, h: number) {
  const scale = Math.min(w / img.width, h / img.height);
  return { scale, x: (w - img.width * scale) / 2, y: (h - img.height * scale) / 2 };
}

export interface ReferenceController {
  load(): Promise<void>;
  persist(): void;
  openPanel(): void;
  /** Called when the floating Done button should show/hide. */
  onAdjustChange: (adjusting: boolean) => void;
  endAdjust(): void;
}

export function createReferenceController(projectId: string, view: CanvasView, size: () => { w: number; h: number }): ReferenceController {
  let blob: Blob | null = null;
  let saveTimer = 0;

  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      const r = view.reference;
      if (!r || !blob) return;
      const rec: RefRecord = { projectId, blob, opacity: r.opacity, x: r.x, y: r.y, scale: r.scale, onTop: r.onTop, visible: r.visible };
      saveReference(rec).catch(() => toast('Could not save the reference image'));
    }, 300);
  };

  const ctl: ReferenceController = {
    onAdjustChange: () => {},
    async load() {
      try {
        const rec = await loadReference(projectId);
        if (!rec) return;
        blob = rec.blob;
        const bmp = await createImageBitmap(rec.blob);
        view.reference = { img: bmp, opacity: rec.opacity, x: rec.x, y: rec.y, scale: rec.scale, onTop: rec.onTop, visible: rec.visible };
        view.invalidate();
      } catch { /* missing or unreadable: ignore */ }
    },
    persist,
    endAdjust() {
      view.adjustReference = false;
      ctl.onAdjustChange(false);
      persist();
    },
    openPanel() {
      openPanel('Reference image', (body, panel) => {
        const render = () => {
          const r = view.reference;
          if (!r) {
            body.replaceChildren(
              h('p', {}, 'Put a photo or sketch behind your sprite to trace over. It stays on this device: it is never exported, synced or published.'),
              h('button', { class: 'btn btn-primary wide', onclick: choose }, 'Choose an image'));
            return;
          }
          const op = h('input', { type: 'range', min: 5, max: 100, step: 5, value: Math.round(r.opacity * 100), class: 'range' }) as HTMLInputElement;
          op.oninput = () => { r.opacity = +op.value / 100; view.invalidate(); persist(); };
          const { w, hh } = { w: size().w, hh: size().h };
          const base = fitRef(r.img, w, hh).scale;
          const sz = h('input', { type: 'range', min: -2, max: 2, step: 0.05, value: Math.log2(r.scale / base), class: 'range' }) as HTMLInputElement;
          sz.oninput = () => {
            // Scale around the canvas centre.
            const ns = base * 2 ** +sz.value, cx = w / 2, cy = hh / 2;
            r.x = cx - ((cx - r.x) * ns) / r.scale;
            r.y = cy - ((cy - r.y) * ns) / r.scale;
            r.scale = ns;
            view.invalidate(); persist();
          };
          body.replaceChildren(
            toggleRow('Show reference', r.visible, (v) => { r.visible = v; view.invalidate(); persist(); }),
            toggleRow('On top of drawing', r.onTop, (v) => { r.onTop = v; view.invalidate(); persist(); }, 'Handy for tracing; off = behind your pixels'),
            h('label', { class: 'field' }, h('span', {}, 'Opacity'), op),
            h('label', { class: 'field' }, h('span', {}, 'Size'), sz),
            h('div', { class: 'tile-grid' },
              h('button', { class: 'tile tile-sm', html: `${icon('select')}<span>Move</span>`, onclick: () => {
                blip('tap'); panel.close();
                view.adjustReference = true; ctl.onAdjustChange(true);
                toast('Drag to move the reference, then tap Done', 2500);
              } }),
              h('button', { class: 'tile tile-sm', html: `${icon('fit')}<span>Fit canvas</span>`, onclick: () => {
                blip('tap'); Object.assign(r, fitRef(r.img, w, hh)); view.invalidate(); persist(); render();
              } }),
              h('button', { class: 'tile tile-sm', html: `${icon('import')}<span>Replace</span>`, onclick: choose }),
              h('button', { class: 'tile tile-sm', html: `${icon('trash')}<span>Remove</span>`, onclick: async () => {
                if (!(await confirmDialog('Remove reference?', 'Remove the reference image from this sprite?', 'Remove', true))) return;
                view.reference = null; blob = null; view.invalidate();
                await deleteReference(projectId); render();
              } })),
            h('p', { class: 'hint' }, 'Never exported, synced or published.'),
          );
        };
        async function choose() {
          const f = await pickFile('image/*');
          if (!f) return;
          try {
            const { bmp, blob: b } = await decodeImage(f);
            blob = b;
            const { w, h: hh } = size();
            const old = view.reference;
            view.reference = { img: bmp, opacity: old?.opacity ?? 0.5, onTop: old?.onTop ?? false, visible: true, ...fitRef(bmp, w, hh) } as ReferenceImage;
            view.invalidate(); persist(); render();
            blip('ok');
          } catch { blip('error'); toast('Could not open that image'); }
        }
        render();
      });
    },
  };
  return ctl;
}
