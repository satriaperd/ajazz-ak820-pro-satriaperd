/** The reasoning of the key test: which key a press belongs to, and presses only the keyboard saw. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Jackrabbit, KNOB, MATRIX } from '../src/protocol/jackrabbit.ts';
import { KEYS } from '../src/protocol/layout.ts';
import { HiddenPresses, testPlan } from '../src/ui/key-test.ts';
import { usageFromCode } from '../src/ui/key-names.ts';
import { FakeJackrabbit, fillKeymap } from './fake-jackrabbit.ts';

const index = (label: string) => KEYS.find((key) => key.label === label)!.index;

test('on the stock firmware every key does what it did in the factory, and only Fn is hidden', () => {
  const plan = testPlan(null);
  assert.equal(plan.keys.length, 81);
  assert.deepEqual([...plan.hidden], [index('Fn')]);
  assert.equal(plan.seen.size, 80);
  assert.deepEqual(plan.seen.get(usageFromCode('KeyA')!), { key: index('A'), fn: false });
});

test('with Jackrabbit the keymap decides which key a press belongs to', async () => {
  const fake = new FakeJackrabbit();
  fillKeymap(fake);
  const plan = testPlan(await (await Jackrabbit.open(fake)).keymap());
  assert.equal(plan.keys.length, 82);
  assert.equal(plan.fnKey, index('Fn'));
  // Every key can be tested one way or the other, and none is counted twice.
  const seen = [...plan.seen.values()].filter((s) => !s.fn).map((s) => s.key);
  assert.deepEqual([...seen, ...plan.hidden, ...[...plan.twins.values()].flat()].sort((a, b) => a - b), [...plan.keys].sort((a, b) => a - b));
  assert.ok([index('F1'), index('F12'), index('Fn'), KNOB].every((key) => plan.hidden.has(key)));
  // F1 is a media key alone, and F1 with Fn.
  assert.deepEqual(plan.seen.get(0x3a), { key: index('F1'), fn: true });
  // The right column sends Home, Delete, End here, whatever the picture was drawn for.
  assert.deepEqual(plan.seen.get(usageFromCode('End')!), { key: index('PgDn'), fn: false });
});

test('two keys that send the same are not told apart by guessing', () => {
  const base = Array.from({ length: 90 }, () => 0);
  base[MATRIX.get(index('A'))!] = base[MATRIX.get(index('B'))!] = 0x04;
  const plan = testPlan({ base, fn: Array.from({ length: 90 }, () => 0) });
  assert.equal(plan.seen.has(0x04), false);
  assert.deepEqual(plan.twins.get(0x04)!.sort(), [index('A'), index('B')].sort());
});

test('a press only the keyboard saw is found, once, after a second look', () => {
  const hidden = new HiddenPresses();
  assert.equal(hidden.look(65534, 10), false);
  assert.equal(hidden.look(65535, 11), false, 'the browser saw this one');
  assert.equal(hidden.look(0, 11), false, 'the browser may still be about to report it');
  assert.equal(hidden.look(0, 11), true);
  assert.deepEqual([hidden.look(0, 11), hidden.look(0, 11)], [false, false]);
  assert.deepEqual([hidden.look(1, 11), hidden.look(1, 12)], [false, false], 'reported a moment later');
});

test('typing on another keyboard, or clearing the counters, is not a hidden press', () => {
  const hidden = new HiddenPresses();
  hidden.look(500, 0);
  assert.deepEqual([hidden.look(500, 3), hidden.look(500, 3), hidden.look(500, 3)], [false, false, false]);
  assert.deepEqual([hidden.look(0, 3), hidden.look(0, 3), hidden.look(0, 3)], [false, false, false]);
  assert.deepEqual([hidden.look(1, 3), hidden.look(1, 3)], [false, true]);
});

test('a key that sends a combination is hidden, and the plan knows what it sends', async () => {
  const fake = new FakeJackrabbit();
  fillKeymap(fake);
  const plan = testPlan(await (await Jackrabbit.open(fake)).keymap());
  assert.ok(plan.hidden.has(index('F4')));
  assert.deepEqual(plan.chords, [{ key: index('F4'), mods: [0xe3], usage: 0x2c }]);
});
