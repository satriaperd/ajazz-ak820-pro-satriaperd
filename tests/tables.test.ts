/** Tables of the stock firmware: lighting, a colour per key, and key functions. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FN_INDEX, KEYS } from '../src/protocol/layout.ts';
import { byteSum, canChange, isKeyAction, keyColorTable, keyTable, lightingPacket, PER_KEY_MODE } from '../src/protocol/tables.ts';

const hex = (bytes: Iterable<number>) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const light = { mode: 1, color: [255, 0, 0] as const, rainbow: false, brightness: 5, speed: 3, direction: 0 };

test('layout has 81 distinct keys in valid slots', () => {
  assert.equal(KEYS.length, 81);
  assert.equal(new Set(KEYS.map((k) => k.index)).size, 81);
  assert.ok(KEYS.every((k) => k.index > 0 && k.index < 143));
});

test('lighting matches the documented examples', () => {
  assert.equal(hex(lightingPacket(light).slice(0, 16)), '01 ff 00 00 00 00 00 00 00 05 03 00 00 00 aa 55');
  assert.equal(
    hex(lightingPacket({ ...light, mode: 15, color: [255, 255, 0], speed: 2, direction: 1 }).slice(0, 16)),
    '0f ff ff 00 00 00 00 00 00 05 02 01 00 00 aa 55',
  );
  assert.equal(hex(lightingPacket({ ...light, mode: 0 }).slice(0, 16)), '00 00 00 00 00 00 00 00 00 00 00 00 00 00 aa 55');
  assert.equal(lightingPacket({ ...light, mode: PER_KEY_MODE })[0], 0x80);
});

test('lighting refuses values the keyboard does not know', () => {
  for (const bad of [{ mode: 20 }, { mode: 0x20 }, { brightness: 6 }, { speed: -1 }, { direction: 4 }, { color: [256, 0, 0] as const }]) {
    assert.throws(() => lightingPacket({ ...light, ...bad }), RangeError);
  }
});

test('key table matches the documented examples', () => {
  const t = keyTable(new Map([
    [1, { type: 'off' }],
    [2, { type: 'media', usage: 0xcd }],
    [55, { type: 'key', mods: 1, usage: 0 }],
    [56, { type: 'key', mods: 1, usage: 6 }],
    [117, { type: 'media', usage: 0x192 }],
    [119, { type: 'mouse', button: 4 }],
    [5, { type: 'wheel', up: false }],
    [118, { type: 'macro', slot: 0, mode: 1, count: 1 }],
  ]));
  assert.equal(t.length, 576);
  const at = (k: number) => hex(t.slice(k * 4, k * 4 + 4));
  assert.deepEqual([1, 2, 55, 56, 117, 119, 5, 118, 3].map(at), [
    '05 03 00 00', '03 cd 00 00', '02 01 00 00', '02 01 06 00', '03 92 01 00', '01 01 04 00', '01 03 ff 00', '06 00 01 01', '00 00 00 00',
  ]);
  assert.equal(hex(t.slice(574)), 'aa 55');
});

test('an empty table restores the factory functions', () => {
  assert.equal(byteSum(keyTable(new Map())), 0xaa + 0x55);
});

test('colour table stores the slot number with each colour', () => {
  assert.equal(hex(keyColorTable(new Map([[39, [255, 0, 1]]])).slice(156, 160)), '27 ff 00 01');
  assert.throws(() => keyColorTable(new Map([[500, [1, 2, 3]]])), RangeError);
});

test('locked keys and broken actions are refused', () => {
  assert.throws(() => keyTable(new Map([[FN_INDEX, { type: 'off' }]])), RangeError);
  assert.ok(!canChange(FN_INDEX, 'base') && !canChange(1, 'fn') && canChange(1, 'base') && !canChange(119, 'fn'));
  for (const bad of [null, {}, { type: 'key', mods: 0, usage: 0 }, { type: 'key', mods: 0, usage: 0xe0 }, { type: 'mouse', button: 8 }, { type: 'macro', slot: 100, mode: 0, count: 1 }, { type: 'macro', slot: 0, mode: 0, count: 0 }]) {
    assert.ok(!isKeyAction(bad));
  }
});
