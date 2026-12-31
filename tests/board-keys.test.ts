/** Key codes of our own firmware: names, locked keys and the offered fixes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeAt, Jackrabbit, KNOB, MATRIX, type Wiring } from '../src/protocol/jackrabbit.ts';
import { KEYS } from '../src/protocol/layout.ts';
import { BOARD_KEYS, keyCode, knobFix, lockedBecause, MEDIA_KEYS, meaning, rightKeysFix, shortName, TYPING_KEYS } from '../src/ui/board-keys.ts';
import { FakeJackrabbit, fillKeymap } from './fake-jackrabbit.ts';

const place = (label: string) => MATRIX.get(KEYS.find((key) => key.label === label)!.index)!;
async function shipped() {
  const fake = new FakeJackrabbit();
  fillKeymap(fake);
  const board = await Jackrabbit.open(fake);
  return { fake, board, wiring: await board.wiring() };
}

test('the right-hand keys become Delete, Home, Page Up, Page Down on both sides, and nothing else changes', async () => {
  const { board, wiring } = await shipped();
  await board.changeKeys(rightKeysFix(wiring));
  const after = await board.wiring();
  for (const layer of [0, 2]) {
    assert.deepEqual(['Del', 'Home', 'PgUp', 'PgDn'].map((key) => codeAt(after, layer, place(key))), [0x4c, 0x4a, 0x4b, 0x4e]);
    assert.equal(codeAt(after, layer, MATRIX.get(KNOB)!), 0xae, 'Play stays on the knob');
  }
  const changed = after.layers.flatMap((codes, l) => codes.filter((code, at) => code !== wiring.layers[l]![at]));
  assert.equal(changed.length, 6);
  assert.deepEqual([after.layers[1], after.layers[3], after.knob], [wiring.layers[1], wiring.layers[3], wiring.knob]);
  assert.deepEqual(rightKeysFix(after), [], 'not offered again');
});

test('keys the owner chose are never offered a fix', async () => {
  const { wiring } = await shipped();
  wiring.layers[0]![place('PgDn')] = 0x04;
  assert.ok(rightKeysFix(wiring).every(({ layer }) => layer === 2));
});

test('the knob changes the volume in full steps on the Mac side, and in fine ones with Fn', async () => {
  const { board, wiring } = await shipped();
  await board.changeKeys(knobFix(wiring));
  const after = await board.wiring();
  assert.deepEqual(after.knob, [{ left: 0xaa, right: 0xa9 }, { left: 0xaa, right: 0xa9 }, { left: 0xaa, right: 0xa9 }, { left: 0x06aa, right: 0x06a9 }]);
  assert.deepEqual(knobFix(after), []);
});

test('every function the page offers is recognised again when read back', () => {
  for (const [code] of MEDIA_KEYS) assert.deepEqual(meaning(code), { kind: 'media', code, mods: 0 });
  for (const [code] of BOARD_KEYS) assert.deepEqual(meaning(code), { kind: 'board', code, mods: 0 });
  for (const { keys } of TYPING_KEYS) for (const [code] of keys) {
    assert.deepEqual(meaning(code), { kind: 'key', code, mods: 0 });
    assert.deepEqual(meaning(keyCode(8, code)), { kind: 'key', code, mods: 8 });
  }
  assert.equal(meaning(0x7e06).code, 0x7842);
  assert.deepEqual([shortName(0x082c), shortName(0), shortName(0x5223), shortName(0x1204)], ['⌘Space', '✕', 'Fn', null]);
});

test('Fn, install mode and the menu gesture are locked, everything else is not', async () => {
  const { wiring }: { wiring: Wiring } = await shipped();
  const why = (layer: number, key: number) => lockedBecause(wiring, layer, key, MATRIX.get(key)!);
  const index = (label: string) => KEYS.find((key) => key.label === label)!.index;
  assert.equal(why(2, index('Fn')), 'lockedFn');
  assert.equal(why(3, index('Esc')), 'lockedFn');
  assert.equal(why(3, KNOB), 'lockedMenu');
  assert.equal(lockedBecause(wiring, 3, KNOB, 'left'), null);
  assert.equal(why(2, KNOB), null);
  assert.equal(KEYS.filter((key) => why(2, key.index)).length, 1);
});
