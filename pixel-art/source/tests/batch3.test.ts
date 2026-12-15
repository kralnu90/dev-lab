import { describe, it, expect } from 'vitest';
import { Editor } from '../src/editor/editor';
import { createSprite, playOrder, tagRange, tagsWithoutFrame, Sprite } from '../src/core/sprite';
import { writeAseprite, readAseprite } from '../src/core/aseprite';
import { exportSheet, exportGodot } from '../src/core/exports';
import { rgba } from '../src/core/color';

const A = rgba(200, 40, 40);
/** A sprite with `n` frames. */
const mk = (n: number) => {
  const ed = new Editor(createSprite({ name: 'Hero', width: 8, height: 8, palette: [A], paletteName: 'x' }));
  for (let i = 1; i < n; i++) ed.addFrame(false);
  return ed;
};
const ids = (sp: Sprite) => sp.frames.map((f) => f.id);

describe('animation tags', () => {
  it('play order: loop, backwards, ping-pong; no tag = every frame', () => {
    const ed = mk(6), sp = ed.sprite;
    expect(playOrder(sp, null)).toEqual([0, 1, 2, 3, 4, 5]);
    ed.addTag('walk', 1, 4);
    const t = ed.tags[0];
    expect(playOrder(sp, t)).toEqual([1, 2, 3, 4]);
    ed.updateTag(0, { play: 'pingpong' });
    expect(playOrder(sp, ed.tags[0])).toEqual([1, 2, 3, 4, 3, 2]);
    ed.updateTag(0, { reverse: true, play: 'loop' });
    expect(playOrder(sp, ed.tags[0])).toEqual([4, 3, 2, 1]);
  });
  it('add, edit range (kept in order), delete – each one undo step', () => {
    const ed = mk(5);
    ed.addTag('  ', 3, 1);
    expect(ed.tags[0].name).toBe('Tag');
    expect(tagRange(ed.sprite, ed.tags[0])).toEqual([1, 3]);
    ed.updateTag(0, { name: 'idle', fromIndex: 4 });
    expect(tagRange(ed.sprite, ed.tags[0])).toEqual([3, 4]);
    expect(ed.tags[0].name).toBe('idle');
    ed.undo();
    expect(ed.tags[0].name).toBe('Tag');
    ed.deleteTag(0);
    expect(ed.tags).toHaveLength(0);
    ed.undo();
    expect(ed.tags).toHaveLength(1);
  });
  it('tags follow their frames when frames move, and shrink when an end frame is deleted', () => {
    const ed = mk(5), sp = ed.sprite;
    ed.addTag('a', 1, 3);
    ed.addTag('one', 4, 4);
    ed.setFrame(sp.frames[0].id); ed.addFrame(false); // a new frame before the tag: indexes shift
    expect(tagRange(sp, ed.tags[0])).toEqual([2, 4]);
    ed.setFrame(sp.frames[2].id); ed.deleteFrame(); // the tag's first frame
    expect(tagRange(sp, ed.tags[0])).toEqual([2, 3]);
    ed.setFrame(sp.frames[4].id); ed.deleteFrame(); // the whole one-frame tag
    expect(ed.tags.map((t) => t.name)).toEqual(['a']);
    ed.undo();
    expect(ed.tags.map((t) => t.name)).toEqual(['a', 'one']);
  });
  it('tagsWithoutFrame keeps tags that don\'t touch the frame', () => {
    const ed = mk(4), sp = ed.sprite;
    ed.addTag('x', 0, 1);
    expect(tagsWithoutFrame(sp, ids(sp)[3])).toEqual(ed.tags);
  });
  it('tags survive the .aseprite file both ways', () => {
    const ed = mk(6);
    ed.addTag('walk', 0, 3);
    ed.updateTag(0, { play: 'pingpong', color: '#4dd2ff' });
    ed.addTag('die', 4, 5);
    ed.updateTag(1, { play: 'once', reverse: true });
    const back = readAseprite(writeAseprite(ed.sprite)).sprite;
    const t = back.tags!;
    expect(t.map((x) => [x.name, tagRange(back, x), x.play, !!x.reverse, x.color])).toEqual([
      ['walk', [0, 3], 'pingpong', false, '#4dd2ff'],
      ['die', [4, 5], 'once', true, ed.tags[1].color],
    ]);
  });
  it('the sheet JSON lists tags the way Aseprite does', () => {
    const ed = mk(4);
    ed.addTag('run', 1, 3);
    ed.updateTag(0, { play: 'pingpong', reverse: true });
    const tags = exportSheet(ed.sprite).data.meta.frameTags;
    expect(tags).toEqual([{ name: 'run', from: 1, to: 3, direction: 'pingpong_reverse', color: `${ed.tags[0].color}ff` }]);
  });
});

describe('Godot export', () => {
  it('SpriteFrames: default plus one animation per tag, regions on the sheet, durations, loop flags', () => {
    const ed = mk(4);
    ed.setFrame(ed.sprite.frames[2].id); ed.setFrameDuration(150);
    ed.addTag('Walk Cycle', 0, 2);
    ed.updateTag(0, { play: 'pingpong' });
    ed.addTag('3hit', 3, 3);
    ed.updateTag(1, { play: 'once' });
    const g = exportGodot(ed.sprite, { scale: 2 });
    expect(g.tres.name).toBe('hero@2x.tres');
    expect(g.sheet.name).toBe('hero-sheet@2x.png');
    const t = g.text;
    expect(t.startsWith('[gd_resource type="SpriteFrames" load_steps=6 format=3]')).toBe(true);
    expect(t).toContain('[ext_resource type="Texture2D" path="hero-sheet@2x.png" id="1_sheet"]');
    expect(t).toContain('region = Rect2(48, 0, 16, 16)');
    expect(t).toContain('"name": &"default"');
    expect(t).toContain('"name": &"walk_cycle"');
    expect(t).toContain('"name": &"anim_3hit"');
    expect(t).toContain('"duration": 1.5');
    // Each animation: its frames, loop flag and name.
    const anims = [...t.matchAll(/"frames": \[([\s\S]*?)\],\n"loop": (\w+),\n"name": &"(\w+)"/g)]
      .map((m) => ({ name: m[3], loop: m[2] === 'true', frames: [...m[1].matchAll(/AtlasTexture_(\d+)/g)].map((x) => +x[1]) }));
    expect(anims).toEqual([
      { name: 'default', loop: true, frames: [0, 1, 2, 3] },
      { name: 'walk_cycle', loop: true, frames: [0, 1, 2, 1] }, // ping-pong written out
      { name: 'anim_3hit', loop: false, frames: [3] },
    ]);
  });
});
