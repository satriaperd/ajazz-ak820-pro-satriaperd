/** The drawn lights: the preview must show the pictures the firmware draws. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EFFECTS, FIRST_EFFECTS, Jackrabbit, MERGED } from '../src/protocol/jackrabbit.ts';
import { type Coloring, COLORS_OF, DEFAULT_OPTIONS, type LightOptions, REVERSIBLE } from '../src/protocol/light-options.ts';
import { crc32 } from '../src/protocol/screen-memory.ts';
import { blend, BoardLights, light, onScreen } from '../src/ui/board-effects.ts';
import { LED_X, LED_Y, MODS } from '../src/ui/board-effects-tables.ts';
import { KEYS } from '../src/protocol/layout.ts';
import { FakeJackrabbit } from './fake-jackrabbit.ts';

/** Checksums of 200 pictures, taken when firmware/theme/test_led.mjs found every picture equal to the firmware's. */
const PICTURES: Record<string, readonly (readonly [effect: number, sum: number])[]> = {
  before: [
    [1, 0xe40b9cdb], [2, 0xd3d9e817], [3, 0x2e2c7462], [22, 0x8c87948c], [4, 0x1da37cc6], [5, 0x0e39e82b],
    [6, 0x9be00bcf], [7, 0x678b94fc], [8, 0x2ef775f1], [14, 0x839c8559], [9, 0x3a03b31d], [19, 0x998dc53f],
    [21, 0xaa32e284], [10, 0x8c86f928], [15, 0xa38d461b], [16, 0x0926775f], [17, 0x1bd4d911], [18, 0xe83f6b46],
    [20, 0xbc9dc7eb], [13, 0xd1613164], [11, 0x08f84eee], [12, 0xa9314759],
  ],
  start: [
    [2, 0x87cd511c], [21, 0x5f39e8d1], [5, 0x0e39e82b], [6, 0x9be00bcf], [7, 0x678b94fc], [8, 0x2ef775f1],
    [14, 0x839c8559], [10, 0x8c86f928], [17, 0x1bd4d911], [20, 0x021f9569], [13, 0xd1613164], [12, 0x19421525],
  ],
  rainbow: [
    [2, 0xece74dbe], [21, 0x5f39e8d1], [5, 0x6d83def8], [6, 0xf44bdfb1], [7, 0x82cb0e0b], [8, 0xbd395e48],
    [14, 0x52e2f850], [10, 0x8c86f928], [17, 0x1bd4d911], [20, 0x405b6b05], [13, 0x08f84eee], [12, 0x672f7f55],
  ],
  one: [
    [2, 0xece74dbe], [21, 0x5f39e8d1], [5, 0x6d83def8], [6, 0xf44bdfb1], [7, 0x82cb0e0b], [8, 0xbd395e48],
    [14, 0x52e2f850], [10, 0x069537a5], [17, 0xe83f6b46], [20, 0x021f9569], [13, 0xd1613164], [12, 0xc29414c6],
  ],
  gradient: [
    [2, 0xece74dbe], [21, 0x5f39e8d1], [5, 0xb172347c], [6, 0xcf342639], [7, 0x187bdfd1], [8, 0x1908b144],
    [14, 0x18b71679], [10, 0xc3fab9dc], [17, 0x8d7968fa], [20, 0x5ac06889], [13, 0x08f84eee], [12, 0xf7cf166b],
  ],
};
const colored = (colors: Coloring): LightOptions => ({
  second: [0, 7, 40, 80], tab: 2, own: [], pairs: Array.from({ length: 5 }, (_, i) => [[10 * i, 255], [200, 50 * i]]),
  of: Object.fromEntries([...COLORS_OF].map(([id, can]) => [id, {
    colors: can.includes(colors) ? colors : can[0]!, reverse: REVERSIBLE.has(id), level: 90, stops: [[10, 255], [120, 200], [200, 40], [90, 255]],
  }])),
});
/** Older firmware has no choices; its Digital rain, Pixel flow, Drift and merged effects were fixed. */
const SETS: Record<string, LightOptions | undefined> = {
  before: undefined, start: DEFAULT_OPTIONS, rainbow: colored('rainbow'), one: colored('one'), gradient: colored('gradient'),
};
const CHOSEN = [2, 21, ...COLORS_OF.keys()];

test('every effect still draws what the firmware draws, in every colour it can wear', () => {
  for (const [name, options] of Object.entries(SETS)) {
    const effects = name === 'before' ? [...EFFECTS] : CHOSEN;
    const sums = effects.map((effect) => {
      const lights = new BoardLights(1);
      const seen: number[] = [];
      for (let i = 0; i < 200; i++) {
        if (i % 20 === 5) lights.press((i * 7) % 81, effect);
        seen.push(...lights.step({ effect, hue: 30, saturation: 220, brightness: 200, speed: 150, ...(options && { options }) }));
      }
      return [effect, crc32(Uint8Array.from(seen))] as const;
    });
    assert.deepEqual(sums, PICTURES[name], name);
  }
});

test('a gradient that goes round ends where it began; the others end at the last colour', () => {
  const [red, blue] = [[0, 255], [160, 255]] as const;
  const stops = [red, blue];
  const near = (a: readonly number[], b: readonly number[]) => a.every((part, i) => Math.abs(part - b[i]!) < 6);
  const [first, last] = [light(...red), light(...blue)];
  for (const round of [true, false]) assert.ok(near(blend(stops, round, 0), first));
  assert.ok(near(blend(stops, true, 255), first) && near(blend(stops, true, 128), last));
  assert.ok(near(blend(stops, false, 255), last));
});

test('drift is far brighter than it was, and its slider goes from dim to bright', () => {
  const glow = (options?: LightOptions) => {
    const lights = new BoardLights(1);
    let sum = 0;
    for (let i = 0; i < 300; i++) for (const part of lights.step({ effect: 12, hue: 36, saturation: 255, brightness: 255, speed: 230, ...(options && { options }) })) sum += part;
    return sum / 300 / 243;
  };
  const at = (level: number) => glow({ ...DEFAULT_OPTIONS, of: { ...DEFAULT_OPTIONS.of, 12: { ...DEFAULT_OPTIONS.of[12]!, level } } });
  assert.ok(glow(DEFAULT_OPTIONS) > glow() * 4);
  assert.ok(at(0) < at(128) && at(128) < at(255));
});

test('lights sit under the keys of the picture', () => {
  assert.equal(LED_X.length, KEYS.length);
  KEYS.forEach((key, i) => {
    assert.ok(Math.abs((key.x + key.w / 2) * 13.9 - LED_X[i]!) < 12, key.label);
    assert.ok(Math.abs((key.y + 0.5) * 10.6 - LED_Y[i]!) < 5, key.label);
  });
  const others = MODS.map((i) => KEYS[i]!.label);
  assert.ok(others.includes('Enter') && others.includes('Esc') && !others.includes('A') && !others.includes('Space'));
});

test('brightness fades a colour without changing which part leads', () => {
  assert.deepEqual(onScreen([255, 0, 0]), [255, 0, 0]);
  assert.deepEqual(onScreen([255, 128, 0], 0), [0, 0, 0]);
  const [r, g, b] = onScreen([255, 128, 0], 100);
  assert.ok(r > g && g > b && r < 255);
});

test('the keyboard says which effects it has; older firmware has the first ten', async () => {
  const fake = new FakeJackrabbit();
  const board = await Jackrabbit.open(fake);
  assert.deepEqual(await board.effects(), EFFECTS.filter((effect) => !MERGED.has(effect)));
  fake.screen.effects = null;
  assert.deepEqual(await board.effects(), FIRST_EFFECTS);
  assert.ok(FIRST_EFFECTS.every((effect) => (EFFECTS as readonly number[]).includes(effect)));
});
