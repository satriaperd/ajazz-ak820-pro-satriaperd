/** The estimate of the battery while it charges. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Battery } from '../src/protocol/jackrabbit.ts';
import { ChargeWatch } from '../src/ui/charge.ts';

const MINUTE = 60_000;
const BOOT = 1_800_000_000_000;
function start() {
  let kept: string | null = null;
  const watch = new ChargeWatch({ load: () => kept, save: (mark) => { kept = mark; } });
  /** What it says some minutes after the keyboard started. */
  const at = (minutes: number, reading: number | null, more: Partial<Battery> = {}) =>
    watch.look({ supply: 'charging', level: null, packMv: null, minutesLeft: null, reading, uptimeMs: minutes * MINUTE, ...more }, BOOT + minutes * MINUTE);
  return { at, fill: (text: string) => { kept = text; } };
}

test('the time to full matches two recorded charges from empty within half an hour', () => {
  // Minutes after the start and the reading then; the charger stopped 9.4 and 9.5 hours after the start.
  const recorded: [total: number, readings: [number, number][]][] = [
    [566, [[45, 64], [85, 83], [125, 90], [165, 93], [205, 96], [225, 98]]],
    [570, [[24, 51], [46, 65], [90, 84], [123, 90], [178, 94], [211, 97]]],
  ];
  for (const [total, readings] of recorded) for (const [minutes, reading] of readings) {
    const charge = start().at(minutes, reading)!;
    assert.equal(charge.atLeast, false);
    assert.ok(Math.abs(charge.minutes - (total - minutes)) <= 30, `${minutes} min: ${charge.minutes}, was ${total - minutes}`);
  }
});

test('without an earlier look a reading at the top only gives a limit', () => {
  const { at } = start();
  const first = at(10, 100)!;
  assert.deepEqual([first.percent, first.atLeast], [50, true]);
  assert.ok(first.minutes > 300 && first.minutes < 345);
  const later = at(130, 100)!;
  assert.ok(later.percent > 70 && later.atLeast);
  assert.ok(Math.abs(first.minutes - later.minutes - 120) <= 1);
});

test('an estimate goes on after the reading has reached its top, and ends at 99%', () => {
  const { at } = start();
  const before = at(20, 98)!;
  const after = at(140, 100)!;
  assert.equal(after.atLeast, false);
  assert.ok(Math.abs(before.minutes - after.minutes - 120) <= 1);
  assert.deepEqual(at(900, 100), { percent: 99, atLeast: false, minutes: 0 });
});

test('a restart forgets the estimate, because the battery may have been used in between', () => {
  const { at, fill } = start();
  fill(JSON.stringify({ bootAt: BOOT - 600 * MINUTE, at: BOOT - 60 * MINUTE, level: 80, atLeast: false }));
  assert.equal(at(20, 100)!.percent, 50);
  fill('{broken');
  assert.equal(at(20, 100)!.atLeast, true);
});

test('the percentage never falls back while the reading wavers', () => {
  const { at } = start();
  const high = at(20, 90)!.percent;
  assert.ok(at(21, 89)!.percent >= high);
});

test('the firmware is believed when it knows the level, and nothing is said when not charging', () => {
  const { at } = start();
  assert.equal(at(1, 100, { level: 42 })!.percent, 42);
  assert.equal(at(1, null), null);
  for (const supply of ['battery', 'full', 'usb', 'unknown'] as const) assert.equal(at(1, 60, { supply }), null);
});
