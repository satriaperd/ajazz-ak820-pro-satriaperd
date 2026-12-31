/** The preview of the home screen: every tile where the firmware puts it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clockMode, clockParts, degrees, percent } from '../src/ui/choices.ts';
import { type HomeScreen, homeTiles } from '../src/ui/home/layout.ts';
import { FONTS } from '../src/ui/home/tiles.ts';

const screen: HomeScreen = {
  now: new Date(2026, 11, 29, 9, 59, 7), mac: true, clock: 5, date: true, battery: 68, charging: false, batteryIconOnly: false, song: null,
};
const of = (font: keyof typeof FONTS, extra: Partial<HomeScreen> = {}) => homeTiles({ ...screen, ...extra }).filter(([f]) => f === font);

test('the clock stands where the firmware draws it', () => {
  // 9:59 with AM/PM: four 18 px cells and 14 px beside them, centred on 64.
  assert.deepEqual(of('clockL').map(([, tile, x, y]) => [tile, x, y]), [[10, 21, 44], [11, 39, 44], [6, 57, 44], [10, 75, 44]]);
  assert.deepEqual(of('ampm'), [['ampm', 2, 95, 48], ['ampm', 3, 95, 59]]);
  assert.equal(of('clockS', { clock: 0 })[0]![2], 20);
  assert.equal(of('clockS', { clock: 0, date: false })[0]![3], 57);
  assert.deepEqual([of('clockS', { clock: 2 }), of('clockL', { clock: 2 }), of('date', { clock: 2 })], [[], [], []]);
});

test('a song replaces the clock and the date', () => {
  const song = { title: 'Yellow', time: '-2:47' };
  assert.deepEqual([of('clockL', { song }), of('date', { song })], [[], []]);
  assert.equal(of('title', { song })[0]![2], 43);
  assert.deepEqual(of('percent', { song, batteryIconOnly: true }).map(([, tile]) => tile), [12, 3, 13, 5, 8]);
});

test('the battery shows the nearest quarter, and no percentage when it is unknown', () => {
  const icon = (extra: Partial<HomeScreen>) => of('icon', extra)[2]![1];
  assert.deepEqual([icon({ battery: 7 }), icon({ battery: 13 }), icon({ battery: 88 }), icon({ battery: 25, charging: true })], [12, 13, 16, 18]);
  assert.equal(of('percent', { battery: null }).length, 0);
  assert.equal(of('percent', { battery: 100 })[0]![2], 78);
});

test('everything stays on the screen for any time and setting', () => {
  for (let month = 0; month < 12; month++) for (const clock of [0, 1, 2, 4, 5]) for (const hour of [0, 9, 12, 23]) for (const day of [1, 28]) {
    for (const [font, tile, x, y] of homeTiles({ ...screen, clock, now: new Date(2026, month, day, hour, 5, 3) })) {
      const { w, h } = FONTS[font];
      assert.ok(Number.isInteger(x) && Number.isInteger(tile) && tile >= 0);
      assert.ok(x >= 0 && y >= 0 && x + w <= 128 && y + h <= 128, `${font} at ${x},${y}`);
    }
  }
});

test('clock format and seconds are chosen apart, and come back the same', () => {
  for (const mode of [0, 1, 4, 5]) {
    const { format, seconds } = clockParts(mode);
    assert.equal(clockMode(format, seconds), mode);
  }
  assert.deepEqual([clockMode('off', true), clockMode('date', false), clockParts(2).format], [2, 3, 'off']);
});

test('numbers match the ones in the keyboard menu', () => {
  assert.equal(degrees(36), 50);
  assert.deepEqual([percent(51, 255), percent(230, 255), percent(61, 100), percent(255, 255)], [20, 90, 61, 100]);
});
