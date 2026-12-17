import { h, openPanel, toast, toggleRow } from './dom';
import { blip } from '../app/sound';
import { sendToYard, yardItems, YARD_MAX, YardMove } from '../app/yard';

const MOVES: [YardMove, string][] = [['stay', 'Stays put'], ['walk', 'Walks'], ['hop', 'Hops'], ['float', 'Floats']];

/** Export → Send to Yard: how should it behave on the Dev Lab's main menu? `save` writes the sprite first. */
export function openYardPanel(id: string, name: string, save: () => Promise<unknown>) {
  openPanel('Send to Yard', (body, panel) => {
    const there = yardItems().find((i) => i.id === id);
    let move: YardMove = there?.move ?? 'stay', night = there?.night ?? false;
    const chips = h('div', { class: 'chips' });
    const render = () => chips.replaceChildren(...MOVES.map(([k, label]) => h('button', { class: `chip ${k === move ? 'on' : ''}`, onclick: () => { move = k; render(); } }, label)));
    render();
    const send = async () => {
      try { await save(); } catch { toast('Could not save the sprite'); return; }
      const r = sendToYard({ id, name, move, night });
      if (r === 'full') { toast(`The Yard is full (${YARD_MAX} sprites). Take one out first.`, 3000); return; }
      if (r === 'failed') { toast('Could not send it (storage is full or blocked)', 3000); return; }
      blip('ok'); panel.close();
      toast(r === 'added' ? `${name} now lives in the Yard, on the main menu` : `${name} is updated in the Yard`, 3000);
    };
    body.append(
      h('h3', {}, 'How does it behave?'), chips,
      toggleRow('Only comes out at night', night, (v) => { night = v; }),
      h('p', { class: 'hint' }, 'Draw it facing right if it walks. Animations play by themselves; a tag called "open" or "tap" plays when you tap it in the Yard. Changes you make to the sprite later show up there too.'),
      h('button', { class: 'btn btn-primary wide', onclick: send }, there ? 'Update in the Yard' : 'Send to Yard'),
    );
  });
}
