// Colour tools shared by the editor's palette panel and the Palette Lab:
// the wheel colour picker, the Wheel tab and the Mix tab ("alchemy").
import { RGBA, toHex, fromHex, toCss, rgbToHsv, hsvToRgb, red, green, blue, rgba, mixColors, colorRamp, MixMode } from '../core/color';
import { filledColors } from '../core/palettes';
import { shadeRamp } from '../core/shading';
import { colorWheel } from './colorWheel';
import { h, openPanel, toast, onLongPress, toggleRow } from './dom';
import { blip } from '../app/sound';

/** The palette the tools work on: a sprite's palette or a Lab palette. */
export interface PaletteTarget {
  /** Current colours (may include empty slots). */
  colors(): RGBA[];
  /** Add colours (skipping duplicates), with any messages. */
  add(cols: RGBA[]): void;
  /** The highlighted colour, if any. */
  selected(): RGBA | null;
  /** Tap on a palette colour (a wheel dot, or a ramp step when there's no "use"). */
  select(c: RGBA): void;
  /** Set the drawing colour. Only in the editor; the Lab has no drawing colour. */
  use?: (c: RGBA) => void;
}

/** Colour picker with a hue/saturation wheel. Resolves the chosen colour, or
 *  null if cancelled. Pass the palette to show its colours as dots. */
export function pickColor(initial: RGBA, title = 'Edit colour', palette: RGBA[] = []): Promise<RGBA | null> {
  return new Promise((resolve) => {
    let [hh, ss, vv] = rgbToHsv(red(initial), green(initial), blue(initial));
    let answered = false;
    const preview = h('div', { class: 'cp-preview' });
    const hex = h('input', { class: 'text-input cp-hex', type: 'text', maxlength: 7, autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const mk = (max: number, step: number, cls: string) => h('input', { type: 'range', min: 0, max, step, class: `cp-range ${cls}` }) as HTMLInputElement;
    const hr = mk(359, 1, 'cp-h'), sr = mk(100, 1, 'cp-s'), vr = mk(100, 1, 'cp-v');
    const current = () => { const [r, g, b] = hsvToRgb(hh, ss, vv); return rgba(r, g, b); };
    const wheel = colorWheel({
      onPick: (nh, ns) => { hh = nh; ss = ns; sync(); },
      onMarker: palette.length ? (c) => { [hh, ss, vv] = rgbToHsv(red(c), green(c), blue(c)); blip('tap'); sync(); } : undefined,
    });
    const sync = (fromHexField = false) => {
      const c = current();
      preview.style.background = toCss(c);
      if (!fromHexField) hex.value = toHex(c);
      hr.value = String(Math.round(hh)); sr.value = String(Math.round(ss * 100)); vr.value = String(Math.round(vv * 100));
      const [r1, g1, b1] = hsvToRgb(hh, 1, 1);
      sr.style.background = `linear-gradient(90deg, ${toCss(rgba(...hsvToRgb(hh, 0, vv)))}, ${toCss(rgba(...hsvToRgb(hh, 1, vv)))})`;
      vr.style.background = `linear-gradient(90deg, #000, rgb(${r1},${g1},${b1}))`;
      wheel.draw({ h: hh, s: ss, v: vv, showPick: true, markers: palette, selected: palette.includes(c) ? c : null });
    };
    hr.oninput = () => { hh = +hr.value; sync(); };
    sr.oninput = () => { ss = +sr.value / 100; sync(); };
    vr.oninput = () => { vv = +vr.value / 100; sync(); };
    hex.oninput = () => {
      const c = fromHex(hex.value);
      if (c != null) { [hh, ss, vv] = rgbToHsv(red(c), green(c), blue(c)); sync(true); }
    };
    const p = openPanel(title, (body) => {
      body.append(
        h('div', { class: 'cp-top' }, h('div', { class: 'cp-old', style: { background: toCss(initial) } }), preview, hex),
        h('div', { class: 'cp-body' },
          wheel.el,
          h('div', { class: 'cp-sliders' },
            h('label', { class: 'cp-label' }, 'Brightness', vr),
            h('label', { class: 'cp-label' }, 'Hue', hr),
            h('label', { class: 'cp-label' }, 'Saturation', sr),
            ...(palette.length ? [h('p', { class: 'hint' }, 'Dots on the wheel are your palette colours. Tap one to start from it.')] : []))),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: () => { answered = true; resolve(null); p.close(); } }, 'Cancel'),
          h('button', { class: 'btn btn-primary', onclick: () => { answered = true; blip('ok'); resolve(current()); p.close(); } }, 'Use colour')),
      );
      sync();
    }, { wide: true, onClose: () => { if (!answered) resolve(null); } });
  });
}

// Mix tab state survives closing and reopening the palette panel.
const mix = { a: null as RGBA | null, b: null as RGBA | null, active: 'a' as 'a' | 'b', t: 0.5, steps: 5, mode: 'smooth' as MixMode };
// Shade ramp (built from colour A): steps, hue shift and contrast.
const shadeRampState = { steps: 5, shift: 0.5, contrast: 0.5 };
// Wheel tab: brightness the disc is shown at, and the last colour picked on it.
const wheelTab = { v: 1, pick: null as RGBA | null };

export function renderWheelTab(content: HTMLElement, t: PaletteTarget): void {
  const pickBox = h('div', { class: 'cp-preview' });
  const pickHex = h('span', { class: 'mono' });
  const useBtn = t.use ? h('button', { class: 'btn btn-small btn-primary', onclick: () => { if (wheelTab.pick != null) { t.use!(wheelTab.pick); blip('ok'); draw(); } } }, 'Use') : null;
  const addBtn = h('button', { class: 'btn btn-small', onclick: () => { if (wheelTab.pick != null) { t.add([wheelTab.pick]); t.select(wheelTab.pick); draw(); } } }, 'Add to palette');
  const wheel = colorWheel({
    onPick: (hh, ss) => { const [r, g, b] = hsvToRgb(hh, ss, wheelTab.v); wheelTab.pick = rgba(r, g, b); draw(); },
    onMarker: (c) => { t.select(c); wheelTab.pick = null; blip('tap'); draw(); },
  });
  const vr = h('input', { type: 'range', min: 10, max: 100, step: 1, value: Math.round(wheelTab.v * 100), class: 'cp-range cp-v' }) as HTMLInputElement;
  vr.oninput = () => {
    wheelTab.v = +vr.value / 100;
    if (wheelTab.pick != null) {
      const [hh, ss] = rgbToHsv(red(wheelTab.pick), green(wheelTab.pick), blue(wheelTab.pick));
      const [r, g, b] = hsvToRgb(hh, ss, wheelTab.v); wheelTab.pick = rgba(r, g, b);
    }
    draw();
  };
  const pickRow = h('div', { class: 'wheel-pick' }, pickBox, pickHex, ...(useBtn ? [useBtn] : []), addBtn);
  const draw = () => {
    const p = wheelTab.pick;
    const [hh, ss] = p != null ? rgbToHsv(red(p), green(p), blue(p)) : [0, 0];
    wheel.draw({ h: hh, s: ss, v: wheelTab.v, showPick: p != null, markers: t.colors(), selected: t.selected() });
    pickRow.style.visibility = p != null ? 'visible' : 'hidden';
    if (p != null) { pickBox.style.background = toCss(p); pickHex.textContent = toHex(p).toUpperCase(); }
    vr.style.background = `linear-gradient(90deg, #000, #fff)`;
  };
  content.replaceChildren(
    h('p', { class: 'hint' }, `Your palette on a colour wheel: hue goes round, colours get stronger towards the edge. Tap a dot to ${t.use ? 'use' : 'select'} it, or drag on the wheel to find a new colour.`),
    h('div', { class: 'cp-body' }, wheel.el,
      h('div', { class: 'cp-sliders' },
        h('label', { class: 'cp-label' }, 'Wheel brightness', vr),
        pickRow)),
  );
  draw();
}

export function renderMixTab(content: HTMLElement, t: PaletteTarget): void {
  const renderMix = () => renderMixTab(content, t);
  const pal = () => filledColors(t.colors());
  if (mix.a == null) mix.a = t.selected() ?? pal()[0] ?? rgba(0, 0, 0);
  if (mix.b == null) mix.b = pal().find((c) => c !== mix.a) ?? rgba(255, 255, 255);
  const slotSwatch: Record<'a' | 'b', HTMLElement> = {} as Record<'a' | 'b', HTMLElement>;
  const slot = (k: 'a' | 'b', label: string) => {
    const c = mix[k]!;
    const sw = slotSwatch[k] = h('i', { style: { background: toCss(c) } });
    const btn = h('button', { class: 'mix-slot-btn', 'aria-label': `Colour ${label}`, onclick: () => { mix.active = k; blip('tap'); renderMix(); } },
      sw, h('small', {}, label));
    onLongPress(btn, async () => {
      const n = await pickColor(mix[k]!, `Colour ${k.toUpperCase()}`, t.colors());
      if (n != null) { mix[k] = n; renderMix(); }
    });
    // Type a hex code (with or without #, 3 or 6 digits). Updates live while typing.
    const hexIn = h('input', {
      class: 'text-input mix-hex', type: 'text', maxlength: 7, value: toHex(c).toUpperCase(),
      autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': `Hex code for colour ${label}`,
    }) as HTMLInputElement;
    const parse = () => { const v = fromHex(hexIn.value); return v == null ? null : (v | 0xff000000) >>> 0; };
    hexIn.onfocus = () => { if (mix.active !== k) { mix.active = k; wrap.classList.add('on'); slotWrap[k === 'a' ? 'b' : 'a']?.classList.remove('on'); } hexIn.select(); };
    hexIn.oninput = () => {
      const v = parse();
      hexIn.classList.toggle('bad', v == null && hexIn.value.replace('#', '').length >= 3);
      if (v != null) { mix[k] = v; refresh(); }
    };
    hexIn.onchange = () => {
      if (parse() == null) { toast('Use a hex code like #FF5D8F'); blip('error'); }
      renderMix();
    };
    hexIn.onkeydown = (e) => { if (e.key === 'Enter') hexIn.blur(); };
    const wrap = h('div', { class: `mix-slot ${mix.active === k ? 'on' : ''}` }, btn, hexIn);
    slotWrap[k] = wrap;
    return wrap;
  };
  const slotWrap: Partial<Record<'a' | 'b', HTMLElement>> = {};
  const result = () => mixColors(mix.a!, mix.b!, mix.t, mix.mode);
  const resBox = h('div', { class: 'mix-result' });
  const resHex = h('span', { class: 'mono' });
  const amount = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(mix.t * 100), class: 'cp-range' }) as HTMLInputElement;
  const amountLabel = h('span', {});
  const showResult = () => {
    const c = result();
    resBox.style.background = toCss(c);
    resHex.textContent = toHex(c).toUpperCase();
    amountLabel.textContent = `${Math.round((1 - mix.t) * 100)}% A · ${Math.round(mix.t * 100)}% B`;
  };
  amount.oninput = () => { mix.t = +amount.value / 100; showResult(); };
  const rampRow = h('div', { class: 'mix-ramp' });
  let ramp: RGBA[] = [];
  /** Update everything that depends on A and B, without rebuilding the tab (keeps the keyboard open). */
  const refresh = () => {
    slotSwatch.a.style.background = toCss(mix.a!);
    slotSwatch.b.style.background = toCss(mix.b!);
    amount.style.background = `linear-gradient(90deg, ${colorRamp(mix.a!, mix.b!, 8, mix.mode).map(toCss).join(',')})`;
    ramp = colorRamp(mix.a!, mix.b!, mix.steps, mix.mode);
    rampRow.replaceChildren(...ramp.map((c) => h('button', {
      class: `swatch ${c === t.selected() ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
      onclick: () => { (t.use ?? t.select)(c); blip('tap'); renderMix(); },
    })));
    showResult();
  };
  const stepBtn = (d: number, label: string) => h('button', { class: 'btn btn-small', onclick: () => { mix.steps = Math.max(3, Math.min(12, mix.steps + d)); renderMix(); } }, label);
  const grid = h('div', { class: 'swatch-grid' }, ...pal().map((c) => h('button', {
    class: `swatch ${c === mix[mix.active] ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
    onclick: () => { mix[mix.active] = c; mix.active = mix.active === 'a' ? 'b' : 'a'; renderMix(); },
  })));
  content.replaceChildren(
    h('p', { class: 'hint' }, 'Pick two colours and blend them. Tap A or B, then tap a palette colour below, type a hex code, or long-press A or B for the colour wheel.'),
    h('div', { class: 'mix-slots' },
      slot('a', 'A'),
      h('button', { class: 'btn btn-small', 'aria-label': 'Swap', onclick: () => { [mix.a, mix.b] = [mix.b, mix.a]; renderMix(); } }, '⇄'),
      slot('b', 'B')),
    h('label', { class: 'cp-label' }, h('span', { class: 'mix-amount' }, 'Mix ', amountLabel), amount),
    h('div', { class: 'wheel-pick' }, resBox, resHex,
      ...(t.use ? [h('button', { class: 'btn btn-small btn-primary', onclick: () => { t.use!(result()); blip('ok'); toast('Colour set'); } }, 'Use')] : []),
      h('button', { class: 'btn btn-small', onclick: () => { const c = result(); t.add([c]); t.select(c); renderMix(); } }, 'Add to palette')),
    h('h3', {}, 'Ramp'),
    h('p', { class: 'hint' }, `Even steps from A to B – handy for shading.${t.use ? ' Tap a step to use it.' : ''}`),
    rampRow,
    h('div', { class: 'stepper' }, h('span', {}, 'Steps'), stepBtn(-1, '−'), h('b', { class: 'num' }, String(mix.steps)), stepBtn(1, '+'),
      h('button', { class: 'btn btn-small', onclick: () => { t.add(ramp); renderMix(); } }, 'Add ramp to palette')),
    toggleRow('Smooth mixing', mix.mode === 'smooth', (v) => { mix.mode = v ? 'smooth' : 'rgb'; renderMix(); },
      'Blends the way your eye expects. Turn off for plain RGB mixing.'),
    ...shadeRampSection(t, renderMix),
    h('h3', {}, 'Palette'),
    grid,
  );
  refresh();
}

/** "Shade ramp": shadows and highlights for colour A, with hue shifting. */
function shadeRampSection(t: PaletteTarget, renderMix: () => void): HTMLElement[] {
  const st = shadeRampState;
  const row = h('div', { class: 'mix-ramp' });
  let ramp: RGBA[] = [];
  const draw = () => {
    ramp = shadeRamp(mix.a!, st.steps, st.shift, st.contrast);
    row.replaceChildren(...ramp.map((c) => h('button', {
      class: `swatch ${c === t.selected() ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
      onclick: () => { (t.use ?? t.select)(c); blip('tap'); renderMix(); },
    })));
  };
  const slider = (label: string, key: 'shift' | 'contrast', hint: string) => {
    const r = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(st[key] * 100), class: 'cp-range', 'aria-label': label }) as HTMLInputElement;
    r.oninput = () => { st[key] = +r.value / 100; draw(); };
    return h('label', { class: 'cp-label' }, h('span', {}, label, ' ', h('small', {}, hint)), r);
  };
  const stepBtn = (d: number, label: string) => h('button', { class: 'btn btn-small', onclick: () => { st.steps = Math.max(3, Math.min(9, st.steps + d)); renderMix(); } }, label);
  draw();
  return [
    h('h3', {}, 'Shade ramp from A'),
    h('p', { class: 'hint' }, `Dark to light around colour A (the middle). Shadows lean cool, highlights lean warm – the usual pixel-art trick. Add it to your palette, then use the Shade brush to step through it.${t.use ? ' Tap a step to use it.' : ''}`),
    row,
    slider('Hue shift', 'shift', 'none → strong'),
    slider('Contrast', 'contrast', 'gentle → strong'),
    h('div', { class: 'stepper' }, h('span', {}, 'Steps'), stepBtn(-1, '−'), h('b', { class: 'num' }, String(st.steps)), stepBtn(1, '+'),
      h('button', { class: 'btn btn-small', onclick: () => { t.add(ramp); renderMix(); } }, 'Add ramp to palette')),
  ];
}
