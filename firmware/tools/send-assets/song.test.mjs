// Tests of the song packets, and of the dongle's envelope with a made-up keyboard.
import assert from 'node:assert/strict'; import { test } from 'node:test';
import { DongleLink, receipt, STATUS } from './dongle.mjs';
import { DONGLE_PART, isReply, linePackets, maybeTakenOver, plain, playbackPacket, stopPackets, titlePackets, TITLE_MAX } from './song-packets.mjs';
const text = (p, from) => String.fromCharCode(...p.subarray(from)).replace(/\0+$/, '');
test('titles are reduced to the letters the screen has', () => {
  assert.equal(plain('Déjà Vu – “Live”…'), 'Deja Vu - "Live"...');
  assert.equal(plain('夜に駆ける (Racing)'), '(Racing)');
  assert.equal(plain('a'.repeat(60)).length, TITLE_MAX);
  assert.equal(text(titlePackets({ title: '夜に駆ける' })[0], 5), 'Now playing');
});
test('a long title is split in order and stays whole', () => {
  const title = 'Everybody Wants To Rule The World', parts = titlePackets({ title });
  assert.deepEqual(parts.map((p) => [p.length, ...p.subarray(0, 5)]), [[32, 7, 0x12, 5, 0, 33], [32, 7, 0x12, 5, 27, 33]]);
  assert.equal(parts.map((p) => text(p, 5)).join(''), title);
  assert.equal(titlePackets({ title: 'x'.repeat(99) }).length, 2);
});
test('Jackrabbit 0.7.0 gets the artist, then the title', () => {
  const [a, b] = linePackets({ title: 'Everybody Wants To Rule The World', artist: 'Tears for Fears' });
  assert.deepEqual([...a.subarray(0, 5), ...b.subarray(0, 5)], [7, 0x12, 3, 0, 1, 7, 0x12, 3, 1, 1]);
  assert.equal(text(a, 5), 'Tears for Fears'); assert.equal(text(b, 5).length, 21);
});
test('position and duration', () => {
  assert.deepEqual([...playbackPacket(61.4, 300).subarray(0, 8)], [7, 0x12, 4, 1, 0, 61, 1, 44]);
  assert.deepEqual([...playbackPacket(-3, Infinity).subarray(3, 8)], [1, 0, 0, 0, 0]);
  assert.equal(stopPackets()[0][3], 0);
});
test('other, paused media does not replace the song at once', () => {
  const song = { playing: true, title: 'A' };
  assert.equal(maybeTakenOver(song, { playing: false, title: 'B' }), true);
  for (const next of [{ playing: false, title: 'A' }, { playing: true, title: 'B' }, { playing: false }]) assert.equal(maybeTakenOver(song, next), false);
  assert.equal(maybeTakenOver({ playing: false }, { playing: false, title: 'B' }), false);
});
test('a refusal is still recognised as the answer', () => {
  const [p] = titlePackets({ title: 'Yellow' }), no = p.slice(); no[0] = 0xff;
  assert.ok(isReply(p, p) && isReply(p, no) && !isReply(p, playbackPacket(1, 2)));
});

/** A made-up keyboard: answers every packet with the next status; null = silence. */
function fakeDongle(...statuses) {
  const sent = [], waits = []; let queue = [];
  const crc = (b) => { let c = 0xffff; for (const x of b) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; } return c; };
  return { sent, waits, wait: (ms) => waits.push(ms), write(f) {
    sent.push(f);
    const status = statuses.shift(); if (status === null || status === undefined) return;
    const r = new Uint8Array(32); r.set([0xc7, f[1], f[2], f[3], status, 0x12, 0x34]);
    const c = crc(r.subarray(0, 9)); r[9] = c >> 8; r[10] = c & 255;
    queue = [new Uint8Array(32).fill(7), r]; // first an answer, then the receipt
  }, read: () => queue.shift() ?? [] };
}
test("through the dongle: the title's parts fit and receipts are read", () => {
  const parts = titlePackets({ title: 'Everybody Wants To Rule The World' }, DONGLE_PART);
  assert.deepEqual(parts.map((p) => [p[3], p[4]]), [[0, 33], [21, 33]]);
  assert.ok(parts.every((p) => p.subarray(26).every((b) => b === 0)));
  const io = fakeDongle(STATUS.ok, STATUS.ok), link = new DongleLink(io);
  assert.ok(parts.every((p) => link.send(p)));
  assert.equal(io.sent.length, 2);
  assert.throws(() => link.send(titlePackets({ title: 'x'.repeat(40) })[0]), RangeError);
  assert.equal(receipt(new Uint8Array(32)), null);
});
test('through the dongle: refused, busy, an old number, and silence', () => {
  const p = playbackPacket(1, 2);
  assert.equal(new DongleLink(fakeDongle(STATUS.forbidden)).send(p), false);
  const busy = fakeDongle(STATUS.busy, STATUS.ok); assert.equal(new DongleLink(busy).send(p), true); assert.deepEqual(busy.waits, [1100]);
  const stale = fakeDongle(STATUS.stale, STATUS.ok); assert.equal(new DongleLink(stale).send(p), true); assert.equal((stale.sent[1][2] << 8) | stale.sent[1][3], 0x1235);
  const lost = fakeDongle(null, STATUS.ok); assert.equal(new DongleLink(lost).send(p), true);
  assert.throws(() => new DongleLink(fakeDongle()).send(p), /did not answer/);
});
