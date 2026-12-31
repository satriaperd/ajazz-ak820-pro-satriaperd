/** The packets of the stock firmware, compared with bytes a real keyboard accepted. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  animationPayload, BLOCK_SIZE, clockPacket, Command, controlPacket, FRAME_BYTES, MAX_FRAMES, rgbaToRgb565,
} from '../src/protocol/packets.ts';

const frame = (fill: number, delayMs = 100) => ({ pixels: new Uint8Array(FRAME_BYTES).fill(fill), delayMs });

test('clock packet matches the bytes this keyboard accepted', () => {
  const p = clockPacket(new Date(2026, 11, 29, 14, 40, 12));
  assert.equal(p.length, 64);
  assert.deepEqual([...p.slice(0, 11)], [0, 1, 0x5a, 0x1a, 0x0c, 0x1d, 0x0e, 0x28, 0x0c, 0, 2]);
  assert.deepEqual([...p.slice(62)], [0xaa, 0x55]);
  assert.ok(p.slice(11, 62).every((b) => b === 0));
});

test('clock packet refuses years the format cannot hold', () => {
  assert.throws(() => clockPacket(new Date(1999, 0, 1)), RangeError);
  assert.throws(() => clockPacket(new Date(NaN)), RangeError);
});

test('screen command carries the block count little-endian', () => {
  const p = controlPacket(Command.screen, 1, 0x0461);
  assert.deepEqual([...p.slice(0, 10)], [4, 0x72, 1, 0, 0, 0, 0, 0, 0x61, 0x04]);
  assert.throws(() => controlPacket(Command.screen, 1, 0x10000), RangeError);
});

test('RGB565 is little-endian and flattens transparency on black', () => {
  const rgba = new Uint8Array(128 * 128 * 4);
  rgba.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 0]);
  assert.deepEqual([...rgbaToRgb565(rgba).slice(0, 8)], [0x00, 0xf8, 0xe0, 0x07, 0x1f, 0x00, 0, 0]);
});

test('a still picture is 9 blocks', () => {
  const p = animationPayload([frame(0x11)]);
  assert.equal(p.length, 9 * BLOCK_SIZE);
  assert.deepEqual([...p.slice(0, 3)], [1, 1, 0xff]);
  assert.equal(p[256], 0x11);
  assert.equal(p[256 + FRAME_BYTES], 0xff);
});

test('an animation stores delays in 2 ms units, within the allowed range', () => {
  const p = animationPayload([frame(1, 100), frame(2, 5), frame(3, 9000)]);
  assert.deepEqual([...p.slice(0, 5)], [3, 50, 15, 250, 0xff]);
  assert.equal(p[256 + 2 * FRAME_BYTES], 3);
});

test('too many or malformed frames are refused', () => {
  assert.throws(() => animationPayload([]), RangeError);
  assert.throws(() => animationPayload(Array(MAX_FRAMES + 1).fill(frame(0))), RangeError);
  assert.throws(() => animationPayload([{ pixels: new Uint8Array(3), delayMs: 100 }]), RangeError);
});
