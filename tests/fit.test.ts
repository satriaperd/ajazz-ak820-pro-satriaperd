/** Placing pictures that aren't square on the square screen. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSquare, placement } from '../src/media/fit.ts';

test('a wide picture is fitted, filled or stretched, always centred', () => {
  assert.deepEqual(placement(256, 128, 'contain'), { x: 0, y: 32, width: 128, height: 64 });
  assert.deepEqual(placement(256, 128, 'cover'), { x: -64, y: 0, width: 256, height: 128 });
  assert.deepEqual(placement(256, 128, 'stretch'), { x: 0, y: 0, width: 128, height: 128 });
  assert.deepEqual(placement(64, 128, 'contain'), { x: 32, y: 0, width: 64, height: 128 });
});

test('a square picture looks the same every way, so nothing is asked', () => {
  for (const fit of ['cover', 'contain', 'stretch'] as const) assert.deepEqual(placement(500, 500, fit), { x: 0, y: 0, width: 128, height: 128 });
  assert.ok(isSquare(500, 500) && isSquare(1000, 1001));
  assert.ok(!isSquare(1920, 1080) && !isSquare(128, 126) && !isSquare(1, 9));
});
