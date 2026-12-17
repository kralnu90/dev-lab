// The Yard's rules (no browser needed):  node shared/tests/yard.test.mjs
import assert from 'node:assert/strict';
import { cleanItems, layout, sunTimes, skyAt, pickFrames, MAX_ITEMS } from '../yard.js';
let n = 0; const test = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };

test('saved items: junk and doubles dropped, odd values put right, capped', () => {
  assert.deepEqual(cleanItems('nope'), []);
  const [a, ...rest] = cleanItems([{ id: 'a', move: 'constructor', x: 7, z: 'x' }, null, { id: 'a' }, { name: 'no id' }]);
  assert.deepEqual(a, { id: 'a', name: 'Sprite', move: 'stay', night: false, flip: false, x: 1, z: 0.5 });
  assert.equal(rest.length, 0);
  assert.equal(cleanItems(Array.from({ length: 99 }, (_, i) => ({ id: 's' + i }))).length, MAX_ITEMS);
});
test('layout: whole screen pixels per dot, ground inside the free space, on every size', () => {
  for (const [width, height, free] of [[320, 568, 140], [360, 640, 200], [640, 360, 180], [568, 320, 150], [412, 915, 420], [915, 412, 230], [1920, 1010, 650]])
    for (const dpr of [1, 1.5, 2, 2.625, 3]) {
      const L = layout({ width, height, free, dpr });
      assert.ok(Math.abs(L.dot * dpr - Math.round(L.dot * dpr)) < 1e-9, 'whole pixels');
      assert.ok(L.ground * L.dot < free && L.ground >= 12 && L.tallest + 5 <= L.room, JSON.stringify(L));
      assert.ok(L.W * L.dot >= width && L.H * L.dot >= height, 'covers the screen');
    }
});
test('sky: dark at 1am and bright at noon all year; winter days are shorter', () => {
  for (let m = 0; m < 12; m++) { assert.ok(skyAt(new Date(2026, m, 17, 1, 11)).light < 0.05); assert.ok(skyAt(new Date(2026, m, 17, 12)).light > 0.95); }
  const dec = sunTimes(new Date(2026, 11, 21)), jun = sunTimes(new Date(2026, 5, 21));
  assert.ok(dec.set - dec.rise < 8.5 && jun.set - jun.rise > 16);
  const night = skyAt(new Date(2026, 11, 17, 1)); assert.equal(night.sun, null); assert.ok(night.moon > 0 && night.moon < 1);
});
test('tags: "open" is for taps and kept out of idling; walk when moving', () => {
  const frames = [0, 1, 2, 3, 4].map(i => ({ id: 10 + i, duration: 100 })), tag = (name, a, b, play = 'loop') => ({ name, from: 10 + a, to: 10 + b, play });
  assert.deepEqual(pickFrames({ frames }, 'stay'), { idle: [0, 1, 2, 3, 4], tap: null });
  assert.deepEqual(pickFrames({ frames, tags: [tag('Open', 1, 4)] }, 'stay'), { idle: [0], tap: [1, 2, 3, 4] });
  assert.deepEqual(pickFrames({ frames, tags: [tag('idle', 0, 1), tag('walk', 2, 4, 'pingpong')] }, 'walk').idle, [2, 3, 4, 3]);
  assert.deepEqual(pickFrames({ frames, tags: [tag('idle', 0, 1), tag('walk', 2, 4)] }, 'stay').idle, [0, 1]);
  assert.deepEqual(pickFrames({ frames, tags: [tag('poke', 0, 4)] }, 'stay').idle, [0]);
});
console.log(`${n} passed`);
