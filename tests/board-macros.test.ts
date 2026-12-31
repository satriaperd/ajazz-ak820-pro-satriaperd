/** Macros in the keyboard's memory: how they are stored, recorded, sent and put in order. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Action, BANK, bankAt, type BoardMacro, buildBank, duration, fromRecording, isMacroKey, MACRO_ROOM, MACRO_SLOTS, macroBytes, macroName, type Pressed, readBank, typable,
} from '../src/protocol/board-macros.ts';
import { BoardError, Jackrabbit } from '../src/protocol/jackrabbit.ts';
import { longName, macroCode, macroSlot, meaning, shortName } from '../src/ui/board-keys.ts';
import { landing } from '../src/ui/reorder.ts';
import { translate } from '../src/ui/i18n.ts';
import { FakeJackrabbit } from './fake-jackrabbit.ts';

const macro = (slot: number, actions: Action[], more: Partial<BoardMacro> = {}): BoardMacro => ({ slot, name: `Macro ${slot + 1}`, actions, play: 'once', times: 2, pace: 15, pause: 0, ...more });
const SET = [
  macro(0, [{ do: 'text', text: `${'lengthy '.repeat(80)}finished\n` }], { name: '“Quick” reply ñ' }),
  macro(3, [{ do: 'tap', mods: 0x0a, key: 0x21 }, { do: 'wait', ms: 60_000 }, { do: 'down', key: 0xe1 }, { do: 'up', key: 0xe1 }], { play: 'times', times: 255, pause: 1500, pace: 40 }),
  macro(15, [], { name: '', play: 'hold' }),
];

test('macros come back from a bank as they went in', () => {
  const bank = buildBank(SET, 7);
  assert.deepEqual(readBank(bank), SET);
  assert.equal(new DataView(bank.buffer).getUint32(4, true), 7);
  for (const at of [0, 9, 20, 300, bank.length - 1]) {
    const bad = bank.slice();
    bad[at]! ^= 1;
    assert.equal(readBank(bad), null, `byte ${at}`);
  }
  assert.equal(readBank(bank.subarray(0, 100)), null);
  assert.deepEqual(readBank(buildBank([], 1)), []);
});

test('what does not fit or cannot be sent is refused', () => {
  const full = macro(0, [], { name: '' });
  while (macroBytes({ ...full, actions: [...full.actions, { do: 'wait', ms: 5 }] }) <= MACRO_ROOM) full.actions.push({ do: 'wait', ms: 5 });
  assert.ok(buildBank([full], 1).length <= BANK);
  assert.throws(() => buildBank([{ ...full, actions: [...full.actions, { do: 'text', text: 'abc' }] }], 1), RangeError);
  for (const bad of [{ do: 'tap', mods: 256, key: 4 }, { do: 'down', key: 0 }, { do: 'wait', ms: 0 }, { do: 'text', text: 'é' }] as Action[]) assert.throws(() => buildBank([macro(0, [bad])], 1), RangeError);
  assert.throws(() => buildBank([macro(1, []), macro(1, [])], 1), RangeError);
  assert.throws(() => buildBank([macro(MACRO_SLOTS, [])], 1), RangeError);
  assert.ok(isMacroKey(0xae) && !isMacroKey(0xa5) && !isMacroKey(0x7e01));
  assert.equal(macroName('👍'.repeat(30)), '👍'.repeat(24));
});

test('text from elsewhere becomes something a US keyboard can type', () => {
  assert.deepEqual(typable('“Halo” – it’s\r\nok…'), { text: '"Halo" - it\'s\nok...', unknown: [] });
  assert.deepEqual(typable('café 日日').unknown, ['é', '日']);
});

const keys = (list: string): Pressed[] => list.split(' ').map((k, i) => ({ key: parseInt(k.slice(1), 16), down: k[0] === '+', at: i * 100 }));
test('a recording becomes text and shortcuts', () => {
  assert.deepEqual(fromRecording(keys('+e5 +0b -0b -e5 +0c -0c +e1 +1e -1e -e1 +28 -28 +04 -04'), false, 15),
    [{ do: 'text', text: 'Hi!' }, { do: 'tap', mods: 0, key: 0x28 }, { do: 'text', text: 'a' }]);
  assert.deepEqual(fromRecording(keys('+e3 +e1 +21 -21 -e1 -e3 +e3 -e3'), false, 15), [{ do: 'tap', mods: 0x0a, key: 0x21 }, { do: 'tap', mods: 0, key: 0xe3 }]);
  assert.deepEqual(fromRecording([], false, 15), []);
});

test('with its timing a recording keeps every press, and lets go of everything', () => {
  assert.deepEqual(fromRecording(keys('+1a +04 -1a'), true, 15), [
    { do: 'down', key: 0x1a }, { do: 'wait', ms: 85 }, { do: 'down', key: 4 }, { do: 'wait', ms: 85 }, { do: 'up', key: 0x1a }, { do: 'up', key: 4 }]);
  assert.equal(duration({ pace: 10, actions: [{ do: 'text', text: 'aB' }, { do: 'wait', ms: 100 }, { do: 'tap', mods: 8, key: 4 }] }), 20 + 40 + 100 + 40);
});

test('macro functions have names on the keys', () => {
  const t = (key: Parameters<typeof translate>[1]) => translate('en', key);
  assert.equal(meaning(macroCode(4)).kind, 'macro');
  assert.equal(macroSlot(macroCode(15)), 15);
  assert.equal(macroSlot(macroCode(16)), null);
  assert.equal(shortName(macroCode(0)), 'M1');
  assert.equal(longName(macroCode(0), t), 'Macro 1');
});

test('saving takes turns between the banks and touches nothing else', async () => {
  const fake = new FakeJackrabbit();
  const board = await Jackrabbit.open(fake);
  assert.deepEqual(await board.macros(), []);
  fake.screen.busyEvery = 11;
  await board.saveMacros(SET);
  assert.deepEqual(await board.macros(), SET);
  assert.equal(fake.screen.macroBank()!.bank, 0);
  await board.saveMacros(SET.slice(0, 1));
  assert.equal(fake.screen.macroBank()!.bank, 1);
  assert.deepEqual(await board.macros(), SET.slice(0, 1));
  assert.ok(fake.screen.erased.every((at) => at >= bankAt(0) && at < bankAt(0) + 2 * BANK));
  assert.equal(fake.screen.unlocked, false);
});

test('a save that goes wrong leaves the old macros', async () => {
  const fake = new FakeJackrabbit();
  const board = await Jackrabbit.open(fake);
  await board.saveMacros(SET);
  fake.screen.broken = bankAt(1) + 210;
  await assert.rejects(board.saveMacros(SET.slice(1)), (error) => error instanceof BoardError && error.problem === 'damaged');
  assert.deepEqual(await board.macros(), SET);
  assert.equal(fake.screen.unlocked, false);
  fake.screen.macros = false;
  assert.equal(await board.macros(), null);
  await assert.rejects(board.saveMacros([]), BoardError);
});

test('a dragged step lands past the rows whose middle it crossed', () => {
  const rows = [{ top: 0, height: 40 }, { top: 50, height: 100 }, { top: 160, height: 40 }];
  assert.equal(landing(rows, 0, 0), 0);
  assert.equal(landing(rows, 0, 59), 0);
  assert.equal(landing(rows, 0, 61), 1);
  assert.equal(landing(rows, 0, 160), 2);
  assert.equal(landing(rows, 2, -59), 2);
  assert.equal(landing(rows, 2, -61), 1);
  assert.equal(landing(rows, 2, -160), 0);
  assert.equal(landing(rows, 1, -31), 0);
});
