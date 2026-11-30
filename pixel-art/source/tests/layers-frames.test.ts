import { describe, it, expect } from 'vitest';
import { Editor } from '../src/editor/editor';
import { createSprite, compositeFrame, peekCel } from '../src/core/sprite';
import { rgba } from '../src/core/color';

const RED = rgba(255, 0, 0), BLUE = rgba(0, 0, 255);
const mk = () => {
  const ed = new Editor(createSprite({ name: 't', width: 8, height: 8, palette: [RED, BLUE], paletteName: 'x' }));
  ed.setColor(RED);
  return ed;
};
const dot = (ed: Editor, x: number, y: number, c = RED) => { ed.setColor(c); ed.begin({ x, y }); ed.end(); };
const comp = (ed: Editor) => compositeFrame(ed.sprite, ed.frameId, new Uint32Array(64));

describe('layers', () => {
  it('adds a layer above the current one and draws on it', () => {
    const ed = mk();
    const base = ed.layerId;
    ed.addLayer();
    expect(ed.sprite.layers.map((l) => l.name)).toEqual(['Layer 1', 'Layer 2']);
    expect(ed.layerId).not.toBe(base);
    dot(ed, 0, 0, BLUE);
    expect(peekCel(ed.sprite, base, ed.frameId)?.[0] ?? 0).toBe(0);
    expect(comp(ed)[0]).toBe(BLUE);
  });

  it('upper layers cover lower ones; reordering swaps that', () => {
    const ed = mk();
    dot(ed, 1, 1, RED);
    ed.addLayer();
    dot(ed, 1, 1, BLUE);
    expect(comp(ed)[1 * 8 + 1]).toBe(BLUE);
    ed.moveLayer(-1);
    expect(comp(ed)[1 * 8 + 1]).toBe(RED);
    ed.undo();
    expect(comp(ed)[1 * 8 + 1]).toBe(BLUE);
  });

  it('delete layer is undoable with its pixels', () => {
    const ed = mk();
    ed.addLayer();
    dot(ed, 2, 2, BLUE);
    expect(ed.deleteLayer()).toBe(true);
    expect(ed.sprite.layers).toHaveLength(1);
    expect(comp(ed)[2 * 8 + 2]).toBe(0);
    ed.undo();
    expect(ed.sprite.layers).toHaveLength(2);
    expect(comp(ed)[2 * 8 + 2]).toBe(BLUE);
    ed.redo();
    expect(comp(ed)[2 * 8 + 2]).toBe(0);
  });

  it('cannot delete the last layer', () => {
    expect(mk().deleteLayer()).toBe(false);
  });

  it('hidden layers are skipped in the composite, and opacity blends', () => {
    const ed = mk();
    dot(ed, 0, 0, RED);
    ed.setLayerVisible(ed.layerId, false);
    expect(comp(ed)[0]).toBe(0);
    expect(ed.blockedByHiddenLayer).toBe(true);
    ed.setLayerVisible(ed.layerId, true);
    ed.previewLayerOpacity(ed.layerId, 128);
    ed.commitLayerOpacity(ed.layerId, 255);
    expect(comp(ed)[0] >>> 24).toBe(128);
    ed.undo();
    expect(ed.layer.opacity).toBe(255);
  });

  it('rename and duplicate layer', () => {
    const ed = mk();
    dot(ed, 3, 3, RED);
    ed.renameLayer(ed.layerId, 'Body');
    ed.duplicateLayer();
    expect(ed.sprite.layers.map((l) => l.name)).toEqual(['Body', 'Body copy']);
    expect(peekCel(ed.sprite, ed.layerId, ed.frameId)![3 * 8 + 3]).toBe(RED);
  });
});

describe('frames', () => {
  it('new empty frame vs duplicated frame', () => {
    const ed = mk();
    dot(ed, 0, 0);
    const f1 = ed.frameId;
    ed.addFrame(false);
    expect(ed.sprite.frames).toHaveLength(2);
    expect(comp(ed)[0]).toBe(0);
    ed.setFrame(f1);
    ed.addFrame(true);
    expect(ed.frameIndex).toBe(1);
    expect(comp(ed)[0]).toBe(RED);
    // Editing the copy must not change the original.
    dot(ed, 0, 0, BLUE);
    ed.setFrame(f1);
    expect(comp(ed)[0]).toBe(RED);
  });

  it('delete, move and durations are undoable', () => {
    const ed = mk();
    ed.addFrame(false);
    ed.addFrame(false);
    const ids = ed.sprite.frames.map((f) => f.id);
    ed.setFrameDuration(250);
    expect(ed.frame.duration).toBe(250);
    ed.setFrameDuration(80, true);
    expect(ed.sprite.frames.every((f) => f.duration === 80)).toBe(true);
    ed.undo();
    expect(ed.frame.duration).toBe(250);
    ed.moveFrame(-1);
    expect(ed.sprite.frames.map((f) => f.id)).toEqual([ids[0], ids[2], ids[1]]);
    ed.deleteFrame();
    expect(ed.sprite.frames).toHaveLength(2);
    ed.undo(); ed.undo();
    expect(ed.sprite.frames.map((f) => f.id)).toEqual(ids);
  });

  it('pixel undo after a structural undo/redo still hits the right cel', () => {
    const ed = mk();
    ed.addLayer();
    dot(ed, 1, 2, BLUE);
    ed.undo(); // dot
    ed.undo(); // layer
    ed.redo(); // layer back
    ed.redo(); // dot back
    expect(comp(ed)[2 * 8 + 1]).toBe(BLUE);
  });
});
