/** Choices for single effects: how they are stored, read back and sent. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoardError, Jackrabbit } from '../src/protocol/jackrabbit.ts';
import { BODY, buildOptions, COLORS_OF, DEFAULT_OPTIONS, type LightOptions, OPTIONS_AT, readOptions, sameOptions } from '../src/protocol/light-options.ts';
import { bankAt } from '../src/protocol/board-macros.ts';
import { pictureAt, SECTOR } from '../src/protocol/screen-memory.ts';
import { MODS } from '../src/ui/board-effects-tables.ts';
import { FakeJackrabbit } from './fake-jackrabbit.ts';

const chosen = (): LightOptions => {
  const all = structuredClone(DEFAULT_OPTIONS);
  all.second = [80, 3, 41];
  all.tab = 4;
  all.own = [0, 79];
  all.pairs = [[[1, 2], [3, 4]], [[5, 6], [7, 8]], [[9, 10], [11, 12]], [[13, 14], [15, 16]], [[17, 18], [19, 20]]];
  all.of[5] = { colors: 'gradient', reverse: true, stops: [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]], level: 0 };
  all.of[12]!.level = 255;
  return all;
};

test('options survive the trip through the record', () => {
  for (const options of [DEFAULT_OPTIONS, chosen()]) {
    const back = readOptions(buildOptions(options).subarray(8, 8 + BODY))!;
    assert.ok(sameOptions(back, options));
    assert.deepEqual([back.of, back.tab, back.pairs, back.own], [options.of, options.tab, options.pairs, options.own]);
  }
  assert.deepEqual(DEFAULT_OPTIONS.second, MODS);
  assert.ok(!sameOptions(DEFAULT_OPTIONS, chosen()));
});

test('nothing the firmware would refuse is ever built', () => {
  const broken: ((all: LightOptions) => void)[] = [
    (all) => (all.second = [81]),
    (all) => (all.own = [-1]),
    (all) => (all.tab = 5),
    (all) => (all.pairs = all.pairs.slice(1)),
    (all) => (all.pairs[0] = [[1, 1], [256, 1]]),
    (all) => (all.of[5]!.colors = 'one'),
    (all) => (all.of[13]!.colors = 'gradient'),
    (all) => (all.of[5]!.stops = [[1, 1]]),
    (all) => (all.of[5]!.stops = Array.from({ length: 6 }, () => [1, 1] as const)),
    (all) => (all.of[10]!.stops = [[256, 1], [1, 1]]),
    (all) => (all.of[12]!.level = -1),
  ];
  for (const spoil of broken) {
    const all = structuredClone(DEFAULT_OPTIONS);
    spoil(all);
    assert.throws(() => buildOptions(all), RangeError);
  }
  assert.equal(readOptions(new Uint8Array(BODY)), null);
  assert.equal(COLORS_OF.size, 10);
});

test('the first version, without tabs, counts as having no choices', async () => {
  const fake = new FakeJackrabbit();
  const old = buildOptions(DEFAULT_OPTIONS).subarray(8, 8 + BODY).fill(0, 172);
  fake.screen.lightOptions = () => old;
  assert.equal(await (await Jackrabbit.open(fake)).lightOptions(), null);
});

test('they have a sector of their own', () => {
  assert.equal(OPTIONS_AT % SECTOR, 0);
  assert.equal(OPTIONS_AT, bankAt(1) + 2 * SECTOR);
  assert.equal(OPTIONS_AT + SECTOR, pictureAt(0, 0));
});

test('saving writes only that sector, and the keyboard then uses them', async () => {
  const fake = new FakeJackrabbit();
  fake.screen.busyEvery = 7;
  const board = await Jackrabbit.open(fake);
  assert.ok(sameOptions((await board.lightOptions())!, DEFAULT_OPTIONS));
  await board.saveLightOptions(chosen());
  assert.deepEqual(fake.screen.erased, [OPTIONS_AT]);
  assert.equal(fake.screen.unlocked, false);
  assert.ok(sameOptions((await board.lightOptions())!, chosen()));
});

test('bytes that stay wrong are noticed, and older firmware is left alone', async () => {
  const fake = new FakeJackrabbit();
  const board = await Jackrabbit.open(fake);
  fake.screen.broken = OPTIONS_AT + 30;
  await assert.rejects(board.saveLightOptions(chosen()), (error) => error instanceof BoardError && error.problem === 'damaged');
  fake.screen.options = false;
  fake.screen.erased.length = 0;
  assert.equal(await board.lightOptions(), null);
  await assert.rejects(board.saveLightOptions(chosen()), (error) => error instanceof BoardError && error.problem === 'refused');
  assert.deepEqual(fake.screen.erased, []);
});
