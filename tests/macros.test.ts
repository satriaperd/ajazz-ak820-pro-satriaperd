/** Macros for the stock firmware: the block of memory they are sent as. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMacroStep, MACRO_MEMORY, macroBlock, macroSize, type MacroStep, releaseHeld, removeStep, tapSteps, textSteps } from '../src/protocol/macros.ts';

const hex = (bytes: Iterable<number>) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const key = (code: number, down: boolean, wait = 50): MacroStep => ({ code, mouse: false, down, wait });

test('the block matches the documented "Hi" example', () => {
  const hi = textSteps('Hi').steps.map((step) => ({ ...step, wait: 50 }));
  // The example types a capital H and I; only the order of the first four steps is shared.
  const block = macroBlock(new Map([[0, [...hi.slice(0, 4), key(0x0c, true), key(0x0c, false)]]]));
  assert.equal(block.length, 9 * 64);
  assert.equal(hex(block.slice(0, 8)), '90 01 00 00 ff ff ff ff');
  assert.equal(hex(block.slice(0x18c, 0x198)), 'ff ff ff ff 0c 00 00 00 00 00 00 00');
  assert.equal(hex(block.slice(0x198, 0x1c8)), [
    '00 00 e1 b0 32 00 00 50', '00 00 0b b0 32 00 00 50', '00 00 0b 30 32 00 00 50',
    '00 00 e1 30 32 00 00 50', '00 00 0c b0 32 00 00 50', '00 00 0c 30 32 00 00 50',
  ].join(' '));
  assert.equal(hex(block.slice(574)), 'aa 55');
});

test('mouse steps, long waits and later slots', () => {
  const block = macroBlock(new Map([[2, [
    { code: 1, mouse: true, down: true, wait: 1500 }, { code: 1, mouse: true, down: false, wait: 10 },
  ]]]));
  assert.equal(hex(block.slice(4, 16)), 'ff ff ff ff 90 01 00 00 ff ff ff ff');
  assert.equal(hex(block.slice(0x198, 0x1a8)), '00 00 01 90 dc 05 00 50 00 00 01 10 0a 00 00 50');
});

test('no macros gives an empty index', () => {
  const block = macroBlock(new Map());
  assert.equal(block.length, 8 * 64);
  assert.ok(block.slice(0, 400).every((b) => b === 0xff) && block.slice(400, -2).every((b) => b === 0));
});

test('keys left down are released, innermost first', () => {
  assert.deepEqual(releaseHeld([key(0xe3, true), key(4, true)]).map((s) => [s.code, s.down]), [[0xe3, true], [4, true], [4, false], [0xe3, false]]);
  const block = macroBlock(new Map([[0, [key(4, true)]]]));
  assert.equal(hex(block.slice(0x1a0, 0x1a4)), '00 00 04 30');
});

test('removing a step removes its partner', () => {
  const steps = tapSteps([0xe1], { code: 4, mouse: false });
  assert.deepEqual(removeStep(steps, 0).map((s) => s.code), [4, 4]);
  assert.deepEqual(removeStep(steps, 2).map((s) => s.code), [0xe1, 0xe1]);
});

test('text uses shift where needed and names characters it cannot type', () => {
  assert.deepEqual(textSteps('?').steps.map((s) => s.code), [0xe1, 0x38, 0x38, 0xe1]);
  assert.deepEqual(textSteps('~|"').steps.filter((s) => s.down && s.code !== 0xe1).map((s) => s.code), [0x35, 0x31, 0x34]);
  assert.deepEqual(textSteps('aé😀é').unknown, ['é', '😀']);
});

test('the memory limit is enforced and the fullest block stays in range', () => {
  const steps = Array.from({ length: 194 }, () => tapSteps([], { code: 4, mouse: false })).flat();
  assert.ok(macroSize(steps) <= MACRO_MEMORY);
  assert.ok(macroBlock(new Map([[0, steps]])).length <= 3584);
  assert.throws(() => macroBlock(new Map([[0, [...steps, ...steps]]])), RangeError);
});

test('broken steps and slots are refused', () => {
  for (const bad of [null, { ...key(4, true), wait: 5 }, { ...key(0, true) }, { ...key(3, true), mouse: true }]) assert.ok(!isMacroStep(bad));
  assert.throws(() => macroBlock(new Map([[100, [key(4, true)]]])), RangeError);
});
