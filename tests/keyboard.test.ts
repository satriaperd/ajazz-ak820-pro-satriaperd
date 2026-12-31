/** The conversation with the stock firmware, step by step and with things going wrong. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Keyboard, KeyboardRejected, type Transport } from '../src/protocol/keyboard.ts';
import { macroBlock, tapSteps } from '../src/protocol/macros.ts';
import { BLOCK_SIZE, type Bytes } from '../src/protocol/packets.ts';
import { byteSum } from '../src/protocol/tables.ts';

/** A stock keyboard played by the computer. It writes down what it was sent and can refuse a step. */
class FakeTransport implements Transport {
  log: string[] = [];
  rejectCommand = -1;
  failBlock = -1;
  sum = 0;
  #blocks = 0;
  #last: Bytes = new Uint8Array(64);
  async sendControl(p: Bytes) {
    this.#last = p;
    this.log.push(p[0] === 4 ? p[1]!.toString(16) : 'data');
  }
  async readControl() {
    const reply = this.#last.slice();
    reply[3] = this.#last[1] === this.rejectCommand ? 0xff : 1;
    reply[4] = this.sum & 0xff;
    reply[5] = this.sum >> 8;
    return reply;
  }
  async sendBlock(block: Bytes) {
    assert.equal(block.length, BLOCK_SIZE);
    const i = this.#blocks++;
    this.log.push(`block${block[0]}`);
    return i === this.failBlock ? null : Uint8Array.of(1, 0x5a, 2);
  }
}

const payload = () => {
  const p = new Uint8Array(3 * BLOCK_SIZE);
  [0, 1, 2].forEach((i) => p.fill(i, i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE));
  return p;
};

test('clock sync sends start, clock, data, save', async () => {
  const t = new FakeTransport();
  await new Keyboard(t).syncClock();
  assert.deepEqual(t.log, ['18', '28', 'data', '2']);
});

test('upload sends blocks in order, reports progress and saves', async () => {
  const t = new FakeTransport();
  const progress: number[] = [];
  await new Keyboard(t).uploadScreen(payload(), (done) => progress.push(done));
  assert.deepEqual(t.log, ['18', '72', 'block0', 'block1', 'block2', '2']);
  assert.deepEqual(progress, [0, 1, 2, 3]);
});

test('an unconfirmed block stops the upload without saving', async () => {
  const t = new FakeTransport();
  t.failBlock = 1;
  await assert.rejects(new Keyboard(t).uploadScreen(payload()), (e) => e instanceof KeyboardRejected && e.stage === 'block');
  assert.deepEqual(t.log, ['18', '72', 'block0', 'block1']);
});

test('no picture data is sent if the keyboard refuses the upload', async () => {
  const t = new FakeTransport();
  t.rejectCommand = 0x72;
  await assert.rejects(new Keyboard(t).uploadScreen(payload()), KeyboardRejected);
  assert.deepEqual(t.log, ['18', '72']);
});

test('invalid payload sizes never reach the keyboard', async () => {
  const t = new FakeTransport();
  await assert.rejects(new Keyboard(t).uploadScreen(new Uint8Array(100)), RangeError);
  await assert.rejects(new Keyboard(t).uploadScreen(new Uint8Array(1200 * BLOCK_SIZE)), RangeError);
  assert.deepEqual(t.log, []);
});

test('simultaneous jobs run one after another, even after a failure', async () => {
  const t = new FakeTransport();
  t.failBlock = 0;
  const k = new Keyboard(t);
  const upload = assert.rejects(k.uploadScreen(payload()));
  const clock = k.syncClock();
  await Promise.all([upload, clock]);
  assert.deepEqual(t.log, ['18', '72', 'block0', '18', '28', 'data', '2']);
});

const light = { mode: 7, color: [1, 2, 3] as const, rainbow: false, brightness: 5, speed: 3, direction: 0 };

test('lighting is saved and closed', async () => {
  const t = new FakeTransport();
  await new Keyboard(t).setLighting(light);
  assert.deepEqual(t.log, ['18', '13', 'data', '2', 'f0']);
});

test('key colours switch to the colour table first', async () => {
  const t = new FakeTransport();
  await new Keyboard(t).setKeyColors(new Map([[1, [255, 0, 0]]]), 5);
  assert.deepEqual(t.log, ['18', '13', 'data', '2', 'f0', '18', '23', ...Array(9).fill('data'), '2', 'f0']);
});

test('each layer uses its own command', async () => {
  const t = new FakeTransport();
  const k = new Keyboard(t);
  await k.setKeys('base', new Map());
  await k.setKeys('fn', new Map());
  assert.deepEqual(t.log.filter((x) => x === '11' || x === '27'), ['11', '27']);
});

test('a wrong checksum is retried, then stops before the change is closed', async () => {
  const t = new FakeTransport();
  t.sum = 12;
  await assert.rejects(new Keyboard(t).setKeys('base', new Map()), (e) => e instanceof KeyboardRejected && e.stage === 'checksum');
  assert.equal(t.log.filter((x) => x === '11').length, 3);
  assert.ok(!t.log.includes('f0'));
});

test('a layer reports whether the keyboard confirmed the data', async () => {
  const t = new FakeTransport();
  assert.equal(await new Keyboard(t).setKeys('base', new Map()), false);
  t.sum = 0xff; // AA + 55
  assert.equal(await new Keyboard(t).setKeys('base', new Map()), true);
  assert.equal(t.log.at(-1), 'f0');
});

test('macros use their own start command and no closing command', async () => {
  const t = new FakeTransport();
  const macros = new Map([[0, tapSteps([], { code: 4, mouse: false })]]);
  t.sum = byteSum(macroBlock(macros));
  assert.equal(await new Keyboard(t).setMacros(macros), true);
  assert.deepEqual(t.log, ['19', '15', ...Array(8).fill('data'), '2']);
});

test('macros are sent once more when the keyboard reports nothing', async () => {
  const t = new FakeTransport();
  assert.equal(await new Keyboard(t).setMacros(new Map()), false);
  assert.equal(t.log.filter((x) => x === '19').length, 2);
});
