/** What counts as a change, and what Save has to send. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAPS_LOCK, Jackrabbit } from '../src/protocol/jackrabbit.ts';
import { capsChanges, editSettings, inOrder, keyDifferences, keyPlan, withChanges } from '../src/ui/draft.ts';
import { FakeJackrabbit, fillKeymap } from './fake-jackrabbit.ts';

test('a setting put back to what the keyboard has is no change', async () => {
  const stored = await (await Jackrabbit.open(new FakeJackrabbit())).settings();
  const changed = editSettings({}, { hue: stored.hue + 1, clock: 1 }, stored);
  assert.deepEqual(changed, { hue: stored.hue + 1, clock: 1 });
  assert.deepEqual(editSettings(changed, { hue: stored.hue }, stored), { clock: 1 });
  assert.deepEqual(editSettings(changed, {}, { ...stored, hue: stored.hue + 1 }), { clock: 1 });
  assert.deepEqual(editSettings({}, { hue: 5 }, null), { hue: 5 });
});

test('lights and effect go before what depends on them', () => {
  assert.deepEqual(inOrder({ clock: 1, speed: 9, hue: 3, effect: 2, lights: 1 }).map(([field]) => field), ['lights', 'effect', 'hue', 'speed', 'clock']);
});

test('key changes collect, cancel out and save in one go', async () => {
  const fake = new FakeJackrabbit();
  fillKeymap(fake);
  fake.setKey(0, 3, 0, 0x5221);
  fake.setKey(2, 3, 0, 0x5223);
  const board = await Jackrabbit.open(fake);
  const stored = await board.wiring();
  assert.deepEqual(keyDifferences(stored, withChanges(stored, [[{ layer: 2, at: 16, code: 5 }], [{ layer: 2, at: 16, code: stored.layers[2]![16]! }]])), []);
  assert.equal(stored.layers[2]![CAPS_LOCK], 0x5223);

  // Caps Lock is locked while it is an Fn key, also when it gets another function right away.
  const wanted = withChanges(stored, [capsChanges('caps'), [{ layer: 2, at: CAPS_LOCK, code: 0x04 }], [{ layer: 3, at: 'left', code: 0xac }]]);
  const plan = keyPlan(stored, wanted);
  assert.equal(plan.caps, 'caps');
  assert.deepEqual(plan.keys, [{ layer: 2, at: CAPS_LOCK, code: 0x04 }, { layer: 3, at: 'left', code: 0xac }]);
  await board.setCapsRole(plan.caps!);
  await board.changeKeys(plan.keys);
  assert.deepEqual(await board.wiring(), wanted);

  const back = withChanges(wanted, [capsChanges('fn')]);
  assert.deepEqual(keyPlan(wanted, back), { caps: 'fn', keys: [] });
  assert.deepEqual(keyPlan(wanted, wanted), { caps: null, keys: [] });
});
