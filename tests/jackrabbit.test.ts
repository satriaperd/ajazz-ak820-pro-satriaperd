/** The protocol of Jackrabbit and our own firmware: settings, profiles, clock, keys and errors. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoardError, cleanName, codeAt, crc8, isFnCode, Jackrabbit, type KeyChange, KNOB, MATRIX, NotJackrabbit, parseBattery, parseSettings, resetCause } from '../src/protocol/jackrabbit.ts';
import { KEYS } from '../src/protocol/layout.ts';
import { FakeJackrabbit, fillKeymap, LIVE } from './fake-jackrabbit.ts';

const problem = (kind: string) => (error: unknown) => error instanceof BoardError && error.problem === kind;
const start = async () => {
  const fake = new FakeJackrabbit();
  return { fake, board: await Jackrabbit.open(fake) };
};

test('settings read from a real keyboard are understood', () => {
  assert.equal(crc8(LIVE.subarray(1, 26)), 0xd1);
  assert.deepEqual(parseSettings(LIVE, 2), {
    lights: 1, effect: 5, hue: 36, saturation: 51, brightness: 255, speed: 230, screen: 61, locks: 5, charging: 5,
    clock: 4, music: 0, readout: 1, font: 2, power: 1, orientation: 2, date: -1,
  });
  const damaged = LIVE.slice();
  damaged[8] = 62;
  assert.throws(() => parseSettings(damaged, 2), problem('refused'));
});

test('every setting survives a round trip', async () => {
  const { board } = await start();
  const wanted = {
    lights: 0, effect: 13, hue: 200, saturation: 9, brightness: 77, speed: 3, screen: 0, locks: 100, charging: 1,
    clock: 3, music: 2, readout: 4, font: 1, power: 3, orientation: 1, date: 0,
  } as const;
  for (const [field, value] of Object.entries(wanted)) await board.set(field as keyof typeof wanted, value);
  assert.deepEqual(await board.settings(), wanted);
});

test('values the keyboard does not know are never sent', async () => {
  const { fake, board } = await start();
  const before = fake.seen.length;
  for (const [field, value] of [['screen', 101], ['clock', 6], ['readout', 0], ['effect', 0], ['hue', 1.5], ['power', -1], ['date', 2]] as const) {
    await assert.rejects(board.set(field, value), RangeError);
  }
  assert.equal(fake.seen.length, before);
});

test('a busy keyboard is asked again, a refusal is reported', async () => {
  const { fake, board } = await start();
  fake.busy = 2;
  await board.set('screen', 40);
  assert.equal((await board.settings()).screen, 40);
  fake.refuse = true;
  await assert.rejects(board.set('screen', 41), problem('changed'));
  fake.silent = true;
  await assert.rejects(board.settings(), problem('silent'));
});

test('other firmware is refused before anything is changed', async () => {
  const deaf = { send: async () => {}, listen: () => () => {} };
  const other = { ...deaf, exchange: async (r: Uint8Array) => { const reply = r.slice(); reply[0] = 0xff; return reply; } };
  await assert.rejects(Jackrabbit.open(other), NotJackrabbit);
  await assert.rejects(Jackrabbit.open({ ...deaf, exchange: async () => null }), problem('silent'));
});

test('profiles can be added, named, used, replaced and deleted', async () => {
  const { fake, board } = await start();
  assert.deepEqual(await board.profiles(), []);
  await board.addProfile('Work');
  await board.set('screen', 10);
  await board.addProfile('');
  let [work, plain] = await board.profiles();
  assert.deepEqual([work!.name, work!.active, plain!.name, plain!.active], ['Work', false, '', true]);
  await board.loadProfile(work!);
  assert.equal((await board.settings()).screen, 61);
  await board.renameProfile(plain!, 'Night');
  await assert.rejects(board.deleteProfile(plain!), problem('changed'), 'the slot changed since it was read');
  [work, plain] = await board.profiles();
  assert.equal(plain!.name, 'Night');
  await board.set('screen', 20);
  await board.overwriteProfile(work!);
  [work] = await board.profiles();
  assert.equal(work!.name, 'Work');
  await board.deleteProfile(plain!);
  assert.equal((await board.profiles()).length, 1);
  for (let i = 0; i < 6; i++) await board.addProfile(`P${i}`);
  await assert.rejects(board.addProfile('x'), problem('full'));
  fake.side = 1;
  assert.equal((await board.profiles()).some((p) => p.active), false, 'Windows has its own active profile');
});

test('a profile is not saved twice when the answer is lost', async () => {
  const { fake, board } = await start();
  const before = fake.seen.length;
  fake.silent = true;
  await assert.rejects(board.addProfile('x'), problem('silent'));
  assert.equal(fake.seen.length, before + 1);
});

test('profile names fit the keyboard font', () => {
  assert.equal(cleanName('  Café ☕ night mode  '), 'Caf  night m');
});

test('the clock is sent as the documented bytes', async () => {
  const { fake, board } = await start();
  fake.busy = 1;
  await board.syncClock(() => new Date(2026, 11, 29, 16, 5, 9, 700));
  assert.deepEqual(fake.seen.at(-1)!.slice(0, 15), [7, 16, 3, 26, 12, 29, 2, 16, 5, 9, 0xbc, 2, 0, 0xff, 0x7f]);
});

test('Caps Lock is changed on both systems', async () => {
  const { fake, board } = await start();
  assert.equal(await board.capsRole(), 'fn');
  await board.setCapsRole('caps');
  assert.equal(await board.capsRole(), 'caps');
  assert.deepEqual([fake.key(0, 3, 0), fake.key(2, 3, 0)], [0x39, 0x39]);
  fake.setKey(2, 3, 0, 0x04);
  assert.equal(await board.capsRole(), 'other');
});

test('the specification matches the real readings', async () => {
  const { fake, board } = await start();
  assert.deepEqual(await board.info(), {
    version: '0.7.0', panel: 'fpb', build: '45d6b4b7', uptimeMs: 3600000, scanRate: 686, watchdogResets: 0,
    lastReset: 'brownout', system: 'mac', screenFlash: { id: '85 20 18', megabytes: 16 }, supplyMv: 4716,
    battery: { supply: 'charging', level: null, packMv: 4036, minutesLeft: null, reading: 100, uptimeMs: 3600000 },
  });
  fake.token = 0xdeadbeef;
  const own = await board.info();
  assert.deepEqual([own.version, own.build], [null, 'deadbeef']);
});

test('battery level and reset causes are read', () => {
  const [conn, power, vitals] = [new Uint8Array(32), new Uint8Array(32), new Uint8Array(32)];
  conn[30] = 1;
  conn[21] = 0xff;
  vitals[5] = 1;
  power.set([0x20, 0x03], 7);
  power.set([90, 0], 19);
  assert.deepEqual(parseBattery(conn, power, vitals), { supply: 'battery', level: 80, packMv: null, minutesLeft: 90, reading: null, uptimeMs: 256 });
  assert.deepEqual([0x1c, 2, 4, 1, 8, 0].map(resetCause), ['power', 'watchdog', 'brownout', 'software', 'external', 'unknown']);
});

test('the switch and the state of the connection are read', async () => {
  const { fake, board } = await start();
  assert.deepEqual(await board.link(), { via: 'usb', state: 'idle' });
  fake.link = [3, 1];
  assert.deepEqual(await board.link(), { via: 'wireless', state: 'linked' });
});

test('the counters are read and cleared', async () => {
  const { fake, board } = await start();
  fake.presses = 700;
  assert.deepEqual(await board.health(), {
    keyPresses: 700, longPauses: 3, longestPauseMs: 12, scanRate: 686, watchdogResets: 0, uptimeMs: 3600000,
  });
  await board.resetHealth();
  assert.equal(await board.keyPresses(), 0);
});

test('every key has its own place in the matrix, and the keymap is read for the side in use', async () => {
  assert.equal(MATRIX.size, KEYS.length + 1);
  assert.equal(new Set(MATRIX.values()).size, MATRIX.size);
  const { fake, board } = await start();
  fillKeymap(fake);
  const { base, fn } = await board.keymap();
  const at = (label: string) => MATRIX.get(KEYS.find((key) => key.label === label)!.index)!;
  assert.deepEqual([base.length, fn.length], [90, 90]);
  assert.deepEqual(['Esc', 'Enter', '/', '↑', 'Space', '→', 'PgDn'].map((label) => base[at(label)]), [0x29, 0x28, 0x38, 0x52, 0x2c, 0x4f, 0x4d]);
  assert.ok(isFnCode(base[at('Fn')]!));
  assert.equal(fn[at('F12')], 0x45);
  assert.equal(base[MATRIX.get(KNOB)!], 0xae);
  assert.equal(board.system, 'mac');
});

test('keys and the knob are changed one by one, and only what was asked', async () => {
  const { fake, board } = await start();
  fillKeymap(fake);
  const before = await board.wiring();
  assert.deepEqual(before.knob[2], { left: 0x06aa, right: 0x06a9 });
  const changes: KeyChange[] = [{ layer: 2, at: 13, code: 0x4c }, { layer: 2, at: 'left', code: 0xaa }, { layer: 2, at: 'right', code: 0xa9 }];
  await board.changeKeys(changes);
  const after = await board.wiring();
  for (const { layer, at, code } of changes) assert.equal(codeAt(after, layer, at), code);
  before.layers[2]![13] = 0x4c;
  before.knob[2] = { left: 0xaa, right: 0xa9 };
  assert.deepEqual(after, before);
});

test('Fn and the way into install mode stay, and nothing around them is half changed', async () => {
  const { fake, board } = await start();
  fillKeymap(fake);
  const before = fake.keymap.slice();
  const fnKey = 5 * 15 + 10;
  for (const locked of [{ layer: 2, at: fnKey, code: 0x04 }, { layer: 3, at: 0, code: 0x04 }]) {
    await assert.rejects(board.changeKeys([{ layer: 2, at: 13, code: 0x4c }, locked]), BoardError);
  }
  await assert.rejects(board.changeKeys([{ layer: 4, at: 0, code: 4 }]), RangeError);
  await assert.rejects(board.changeKeys([{ layer: 0, at: 90, code: 4 }]), RangeError);
  assert.deepEqual(fake.keymap, before);
  fake.refuse = true;
  await assert.rejects(board.changeKeys([{ layer: 2, at: 13, code: 0x4c }]), BoardError);
});
