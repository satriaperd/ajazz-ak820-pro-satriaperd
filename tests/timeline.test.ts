/** Which frames of an animation are sent, and for how long each is shown. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planFrames } from '../src/media/timeline.ts';

const total = (f: { delayMs: number }[]) => Math.round(f.reduce((a, b) => a + b.delayMs, 0));

test('a short GIF is kept as is', () => {
  assert.deepEqual(planFrames([50, 100, 200], 60), [
    { source: 0, delayMs: 50 }, { source: 1, delayMs: 100 }, { source: 2, delayMs: 200 },
  ]);
});

test('a still picture is one frame', () => {
  assert.deepEqual(planFrames([0], 60), [{ source: 0, delayMs: 0 }]);
  assert.deepEqual(planFrames([], 60), []);
});

test('undeclared delays play at 100 ms like in a browser', () => {
  assert.deepEqual(planFrames([0, 10], 60).map((f) => f.delayMs), [100, 100]);
});

test('a long pause is split into repeated frames', () => {
  const f = planFrames([1200, 100], 60);
  assert.deepEqual(f.map((x) => x.source), [0, 0, 0, 1]);
  assert.equal(total(f), 1300);
});

test('a long GIF is thinned out without changing its length', () => {
  const f = planFrames(Array(300).fill(40), 60);
  assert.equal(f.length, 60);
  assert.equal(total(f), 12000);
  assert.ok(f[0]!.source < 5 && f.at(-1)!.source > 294);
});

test('frames faster than the keyboard allows keep the playing time', () => {
  const f = planFrames(Array(50).fill(20), 60);
  assert.equal(total(f), 1000);
  assert.ok(f.every((x) => x.delayMs >= 30));
});

test('very long animations never exceed the limits', () => {
  const f = planFrames(Array(200).fill(2000), 140);
  assert.equal(f.length, 140);
  assert.ok(f.every((x) => x.delayMs <= 500));
});
