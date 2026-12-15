import { Editor } from '../editor/editor';
import { OnionSettings } from '../editor/view';
import { compositeFrame, tagRange, Tag, TagPlay, TAG_COLORS } from '../core/sprite';
import { h, openPanel, toast, confirmDialog, toggleRow, onLongPress } from './dom';
import { icon, IconName } from './icons';
import { openLayersPanel } from './layersPanel';
import { blip } from '../app/sound';

export interface TimelineDeps {
  isPlaying(): boolean;
  togglePlay(): void;
  /** The tag the play button plays (null = every frame). */
  playTag(): Tag | null;
  /** Play a tag by name (null = every frame). */
  play(tagName: string | null): void;
  onion(): OnionSettings;
  setOnion(o: OnionSettings): void;
  placePopover(pop: HTMLElement, anchor: HTMLElement): void;
  closePopover(): void;
}

export interface Timeline { el: HTMLElement; refresh(): void; destroy(): void; }

const PRESETS = [50, 80, 100, 150, 200, 300, 500, 1000];

export function openDurationPanel(ed: Editor) {
  openPanel('Frame duration', (body, p) => {
    const idx = ed.frameIndex + 1;
    const input = h('input', { class: 'num', type: 'number', min: 1, max: 65535, value: ed.frame.duration, inputmode: 'numeric' }) as HTMLInputElement;
    const fps = h('small', { class: 'hint' });
    const upd = () => { const v = Math.max(1, +input.value || 1); fps.textContent = `≈ ${(1000 / v).toFixed(1)} frames per second`; };
    input.oninput = upd;
    upd();
    body.append(
      h('p', { class: 'hint' }, `How long frame ${idx} shows during playback, in milliseconds.`),
      h('div', { class: 'stepper' }, h('span', {}, 'ms'), input, fps),
      h('div', { class: 'chips' }, ...PRESETS.map((ms) => h('button', {
        class: 'chip', onclick: () => { input.value = String(ms); upd(); },
      }, `${ms}`))),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn', onclick: () => { ed.setFrameDuration(+input.value || 100, true); blip('ok'); toast('All frames updated'); p.close(); } }, 'All frames'),
        h('button', { class: 'btn btn-primary', onclick: () => { ed.setFrameDuration(+input.value || 100); blip('ok'); p.close(); } }, `Frame ${idx}`)),
    );
  });
}

const PLAY_LABEL: Record<TagPlay, string> = { loop: 'Loop', once: 'Once', pingpong: 'Ping-pong' };

/** Animation tags: name runs of frames ("walk", "idle"), choose how each plays, play one. */
export function openTagsPanel(ed: Editor, deps: Pick<TimelineDeps, 'play'>, startEdit: number | 'new' | null = null) {
  openPanel('Animation tags', (body, panel) => {
    const list = () => {
      const tags = ed.tags;
      body.replaceChildren(
        h('p', { class: 'hint' }, 'Name a run of frames – "walk", "idle", "attack" – and choose how it plays. Tags are saved in your .aseprite file and in the sprite sheet and Godot exports.'),
        ...tags.map((t, i) => {
          const r = tagRange(ed.sprite, t);
          return h('div', { class: 'tag-row' },
            h('button', { class: 'tag-item', onclick: () => edit(i) },
              h('i', { class: 'tag-dot', style: { background: t.color } }),
              h('span', {}, h('b', {}, t.name), h('small', {}, `${r ? (r[0] === r[1] ? `frame ${r[0] + 1}` : `frames ${r[0] + 1}–${r[1] + 1}`) : 'no frames'} · ${PLAY_LABEL[t.play]}${t.reverse ? ' · backwards' : ''}`))),
            h('button', { class: 'btn btn-small', 'aria-label': `Play ${t.name}`, onclick: () => { blip('tap'); panel.close(); deps.play(t.name); } }, '▶'));
        }),
        tags.length ? '' : h('p', { class: 'hint' }, 'No tags yet.'),
        h('button', { class: 'btn btn-primary wide', onclick: () => newTag() }, `＋ New tag from frame ${ed.frameIndex + 1}`),
        tags.length ? h('button', { class: 'btn wide', onclick: () => { blip('tap'); panel.close(); deps.play(null); } }, '▶ Play all frames') : '',
      );
    };
    const newTag = () => {
      const i = ed.frameIndex;
      // Default range: from this frame to the end of the run of untagged frames after it.
      let j = i;
      while (j + 1 < ed.sprite.frames.length && !ed.tags.some((t) => { const r = tagRange(ed.sprite, t); return r && r[0] <= j + 1 && j + 1 <= r[1]; })) j++;
      const names = new Set(ed.tags.map((t) => t.name));
      let n = 1;
      while (names.has(`Tag ${n}`)) n++;
      blip('ok');
      edit(ed.addTag(`Tag ${n}`, i, j));
    };
    const edit = (i: number) => {
      const t = ed.tags[i];
      if (!t) { list(); return; }
      const r = tagRange(ed.sprite, t) ?? [0, 0];
      const n = ed.sprite.frames.length;
      const name = h('input', { class: 'text-input', value: t.name, maxlength: 40, 'aria-label': 'Tag name' }) as HTMLInputElement;
      name.onchange = () => ed.updateTag(i, { name: name.value });
      const step = (label: string, which: 'fromIndex' | 'toIndex', v: number) => h('div', { class: 'stepper' }, h('span', {}, label),
        h('button', { class: 'btn btn-small', 'aria-label': `${label} earlier`, onclick: () => { ed.updateTag(i, { [which]: Math.max(0, v - 1) }); edit(i); } }, '−'),
        h('b', { class: 'num' }, String(v + 1)),
        h('button', { class: 'btn btn-small', 'aria-label': `${label} later`, onclick: () => { ed.updateTag(i, { [which]: Math.min(n - 1, v + 1) }); edit(i); } }, '+'));
      body.replaceChildren(
        h('button', { class: 'pop-back', onclick: () => list() }, '‹ All tags'),
        h('label', { class: 'field' }, h('span', {}, 'Name'), name),
        step('First frame', 'fromIndex', r[0]),
        step('Last frame', 'toIndex', r[1]),
        h('p', { class: 'pop-title' }, 'Plays'),
        h('div', { class: 'chips' }, ...(['loop', 'once', 'pingpong'] as TagPlay[]).map((p) => h('button', {
          class: `chip ${t.play === p ? 'on' : ''}`, onclick: () => { ed.updateTag(i, { play: p }); edit(i); },
        }, PLAY_LABEL[p]))),
        toggleRow('Backwards', !!t.reverse, (v) => { ed.updateTag(i, { reverse: v }); }, 'Play the frames last to first'),
        h('p', { class: 'pop-title' }, 'Colour'),
        h('div', { class: 'chips' }, ...TAG_COLORS.map((c) => h('button', {
          class: `tag-color ${t.color === c ? 'on' : ''}`, style: { background: c }, 'aria-label': `Colour ${c}`,
          onclick: () => { ed.updateTag(i, { color: c }); edit(i); },
        }))),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: async () => {
            if (await confirmDialog('Delete tag?', `Delete the tag "${t.name}"? The frames stay. You can undo this.`, 'Delete', true)) { ed.deleteTag(i); list(); }
          } }, 'Delete'),
          h('button', { class: 'btn btn-primary', onclick: () => { if (name.value !== t.name) ed.updateTag(i, { name: name.value }); blip('tap'); panel.close(); deps.play(ed.tags[i]?.name ?? null); } }, '▶ Play')),
      );
    };
    if (startEdit === 'new') newTag();
    else if (startEdit != null) edit(startEdit);
    else list();
  });
}

export function createTimeline(ed: Editor, deps: TimelineDeps): Timeline {
  const layerBtn = h('button', { class: 'tl-layer', onclick: () => { blip('tap'); openLayersPanel(ed); } });
  const playBtn = h('button', { class: 'tl-btn', onclick: () => { blip('tap'); deps.togglePlay(); } });
  onLongPress(playBtn, () => openPlayPopover());
  const onionBtn = h('button', { class: 'tl-btn', 'aria-label': 'Onion skin', onclick: () => { blip('tap'); openOnionPopover(); } });
  const frames = h('div', { class: 'tl-frames' });
  const addBtn = h('button', { class: 'tl-btn', 'aria-label': 'Add frame', html: icon('filmAdd'), onclick: () => { blip('tap'); openAddPopover(); } });
  const el = h('div', { class: 'timeline' }, layerBtn, playBtn, onionBtn, frames, addBtn);

  const thumbs = new Map<number, HTMLCanvasElement>();
  let structureKey = '';
  let raf = 0;

  const act = (ic: IconName, label: string, fn: () => void, keepOpen = false) =>
    h('button', { class: 'pop-tool', html: `${icon(ic)}<span>${label}</span>`, onclick: () => { blip('tap'); fn(); if (!keepOpen) deps.closePopover(); } });

  function openAddPopover() {
    deps.placePopover(h('div', { class: 'popover' }, h('div', { class: 'pop-tools' },
      act('plus', 'New frame', () => ed.addFrame(false)),
      act('duplicate', 'Duplicate', () => ed.addFrame(true))),
      h('p', { class: 'hint' }, 'Adds after the current frame.')), addBtn);
  }

  function openFramePopover(anchor: HTMLElement) {
    const n = ed.frameIndex + 1;
    deps.placePopover(h('div', { class: 'popover' },
      h('p', { class: 'pop-title' }, `Frame ${n} · ${ed.frame.duration} ms`),
      h('div', { class: 'pop-tools' },
        act('duplicate', 'Duplicate', () => ed.addFrame(true)),
        act('clock', 'Duration', () => openDurationPanel(ed)),
        act('trash', 'Delete', async () => {
          if (ed.sprite.frames.length <= 1) { toast('A sprite needs at least one frame'); return; }
          if (await confirmDialog('Delete frame?', `Delete frame ${n} on all layers? You can undo this.`, 'Delete', true)) ed.deleteFrame();
        })),
      h('div', { class: 'pop-tools' },
        act('back', 'Move left', () => { if (!ed.moveFrame(-1)) toast('Already first'); }),
        act('right', 'Move right', () => { if (!ed.moveFrame(1)) toast('Already last'); }),
        act('tag', 'Tags', () => openTagsPanel(ed, deps)))), anchor);
  }

  /** Hold ▶: choose what plays – every frame or one tag – and manage tags. */
  function openPlayPopover() {
    const cur = deps.playTag();
    const choice = (label: string, name: string | null, color?: string) => h('button', {
      class: `play-choice ${(cur?.name ?? null) === name ? 'on' : ''}`, onclick: () => { blip('tap'); deps.closePopover(); deps.play(name); },
    }, color ? h('i', { class: 'tag-dot', style: { background: color } }) : '', label);
    deps.placePopover(h('div', { class: 'popover' },
      h('p', { class: 'pop-title' }, 'Play'),
      choice('All frames', null),
      ...ed.tags.map((t) => choice(t.name, t.name, t.color)),
      h('button', { class: 'btn wide', onclick: () => { deps.closePopover(); openTagsPanel(ed, deps); } }, '🏷 Tags…')), playBtn);
  }

  function openOnionPopover() {
    const o = { ...deps.onion() };
    const set = (patch: Partial<OnionSettings>) => { Object.assign(o, patch); deps.setOnion({ ...o }); render(); };
    const count = (label: string, key: 'prev' | 'next') => {
      const val = h('b', { class: 'count-val' }, String(o[key]));
      return h('div', { class: 'count-row' }, h('span', {}, label),
        h('button', { class: 'btn btn-small', onclick: () => { set({ [key]: Math.max(0, o[key] - 1) }); val.textContent = String(o[key]); } }, '−'),
        val,
        h('button', { class: 'btn btn-small', onclick: () => { set({ [key]: Math.min(3, o[key] + 1) }); val.textContent = String(o[key]); } }, '+'));
    };
    const op = h('input', { type: 'range', min: 10, max: 80, step: 5, value: Math.round(o.opacity * 100), class: 'range' }) as HTMLInputElement;
    op.oninput = () => set({ opacity: +op.value / 100 });
    deps.placePopover(h('div', { class: 'popover popover-wide' },
      toggleRow('Onion skin', o.enabled, (v) => set({ enabled: v }), 'See nearby frames faintly'),
      count('Frames before', 'prev'),
      count('Frames after', 'next'),
      h('label', { class: 'field' }, h('span', {}, 'Strength'), op),
      toggleRow('Colour tint', o.tint, (v) => set({ tint: v }), 'Before = red, after = blue')), onionBtn);
  }

  function drawThumb(c: HTMLCanvasElement, frameId: number) {
    const sp = ed.sprite;
    if (c.width !== sp.width || c.height !== sp.height) { c.width = sp.width; c.height = sp.height; }
    const buf = compositeFrame(sp, frameId, new Uint32Array(sp.width * sp.height));
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf.buffer as ArrayBuffer), sp.width, sp.height), 0, 0);
  }

  /** Coloured bars over a frame for each tag it's in; the tag's first frame shows the name. */
  function tagStripes(i: number) {
    const bars = ed.tags.map((t) => ({ t, r: tagRange(ed.sprite, t) })).filter((x) => x.r && x.r[0] <= i && i <= x.r[1]);
    if (!bars.length) return '';
    return h('div', { class: 'tl-tags' }, ...bars.slice(0, 2).map(({ t, r }) => h('span', {
      class: `tl-tag ${r![0] === i ? 'start' : ''} ${r![1] === i ? 'end' : ''}`, style: { background: t.color }, title: t.name,
    }, r![0] === i ? t.name : '')));
  }

  function buildFrames() {
    const sp = ed.sprite;
    frames.replaceChildren(...sp.frames.map((f, i) => {
      let c = thumbs.get(f.id);
      if (!c) { c = h('canvas', { class: 'tl-thumb' }) as HTMLCanvasElement; thumbs.set(f.id, c); }
      const item = h('button', {
        class: 'tl-frame', 'data-id': f.id, 'aria-label': `Frame ${i + 1}`,
        onclick: () => {
          blip('tap');
          if (deps.isPlaying()) deps.togglePlay();
          if (ed.frameId === f.id) openFramePopover(item);
          else ed.setFrame(f.id);
        },
      }, tagStripes(i), h('div', { class: 'tl-thumb-box' }, c), h('span', { class: 'tl-num' }, String(i + 1)), h('span', { class: 'tl-dur' }, `${f.duration}`));
      onLongPress(item, () => { ed.setFrame(f.id); openFramePopover(item); });
      return item;
    }));
    for (const id of [...thumbs.keys()]) if (!sp.frames.some((f) => f.id === id)) thumbs.delete(id);
  }

  function render(full = true) {
    const sp = ed.sprite;
    const key = sp.frames.map((f) => `${f.id}:${f.duration}`).join(',') + `|${sp.width}x${sp.height}|` + JSON.stringify(sp.tags ?? []);
    if (key !== structureKey) { structureKey = key; buildFrames(); full = true; }
    for (const item of frames.children) {
      const id = +(item as HTMLElement).dataset.id!;
      item.classList.toggle('on', id === ed.frameId);
      if (full || id === ed.frameId) drawThumb(thumbs.get(id)!, id);
    }
    const cur = frames.querySelector<HTMLElement>('.tl-frame.on');
    cur?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    layerBtn.innerHTML = `${icon('layers')}<span><small>Layer</small><b></b></span>`;
    layerBtn.querySelector('b')!.textContent = ed.layer.name + (ed.layer.visible ? '' : ' (hidden)');
    layerBtn.classList.toggle('warn', !ed.layer.visible);
    const playing = deps.isPlaying();
    playBtn.innerHTML = icon(playing ? 'stop' : 'play');
    const pt = deps.playTag();
    playBtn.setAttribute('aria-label', playing ? 'Stop' : pt ? `Play ${pt.name}` : 'Play');
    playBtn.title = pt ? `Plays "${pt.name}" – hold to choose` : ed.tags.length ? 'Hold to choose a tag' : '';
    playBtn.style.setProperty('--tagc', pt ? pt.color : 'transparent');
    playBtn.classList.toggle('tagged', !!pt);
    playBtn.classList.toggle('on', playing);
    onionBtn.innerHTML = icon('onion');
    onionBtn.classList.toggle('on', deps.onion().enabled);
  }

  const schedule = (full: boolean) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => render(full));
  };
  const off = ed.on((what) => {
    if (what === 'pixels') { if (!ed.isStroking) schedule(false); }
    else if (what === 'doc' || what === 'history') schedule(true);
    else if (what === 'frame' || what === 'layer') schedule(false);
  });

  render();
  return {
    el,
    refresh: () => schedule(false),
    destroy: () => { off(); cancelAnimationFrame(raf); },
  };
}
