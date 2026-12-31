/** GIFs in the keyboard: the layout in its memory, and uploads that go wrong or are stopped. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planFrames } from '../src/media/timeline.ts';
import { BoardError, Jackrabbit } from '../src/protocol/jackrabbit.ts';
import { FRAME_BYTES } from '../src/protocol/packets.ts';
import { crc32, GIF_DELAY, GIF_FRAMES, type Gif, gifHeader, headerAt, pictureAt } from '../src/protocol/screen-memory.ts';
import { FakeJackrabbit, FakeScreenMemory } from './fake-jackrabbit.ts';

function gifOf(count: number, seed = 1): Gif {
  let x = seed;
  const picture = () => Uint8Array.from({ length: FRAME_BYTES }, () => (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16);
  return { pictures: Array.from({ length: count }, picture), delays: Array.from({ length: count }, (_, i) => 40 + i * 10) };
}
const open = async () => {
  const fake = new FakeJackrabbit();
  return { fake, board: await Jackrabbit.open(fake) };
};

test('slots fill the free memory exactly and never overlap', () => {
  assert.equal(headerAt(0), 0x540000);
  assert.equal(pictureAt(0, 0), 0x548000);
  assert.equal(pictureAt(1, 0), pictureAt(0, GIF_FRAMES - 1) + FRAME_BYTES);
  assert.equal(pictureAt(2, GIF_FRAMES - 1) + FRAME_BYTES, 0xce0000);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a header holds count, times and a checksum', () => {
  const { bytes, id } = gifHeader({ ...gifOf(3), delays: [1, 100, 99999] });
  assert.deepEqual([...bytes.subarray(0, 8)], [0x41, 0x4b, 0x47, 0x31, 3, 0, 0, 0]);
  assert.deepEqual([...bytes.subarray(12, 16)], [4, 10, 255, 0]);
  assert.equal(new DataView(bytes.buffer).getUint32(8, true), id);
  assert.equal(new DataView(bytes.buffer).getUint32(96, true), crc32(bytes.subarray(0, 96)));
  assert.throws(() => gifHeader({ pictures: [], delays: [] }), RangeError);
  assert.throws(() => gifHeader(gifOf(GIF_FRAMES + 1)), RangeError);
});

test('a GIF is stored, listed, replaced and removed', async () => {
  const { fake, board } = await open();
  assert.deepEqual(await board.gifs(), [null, null, null]);
  const gif = gifOf(3);
  const seen: number[] = [];
  const id = await board.saveGif(1, gif, (done) => seen.push(done));
  assert.deepEqual(await board.gifs(), [null, { frames: 3, id }, null]);
  gif.pictures.forEach((picture, i) => assert.deepEqual(fake.screen.read(pictureAt(1, i), FRAME_BYTES), picture));
  assert.ok(seen.length >= 9 && seen.every((d, i) => i === 0 || d > seen[i - 1]!) && seen.at(-1)! <= 3);
  assert.equal(fake.screen.unlocked, false);
  const other = await board.saveGif(1, gifOf(1, 7));
  assert.deepEqual(await board.gifs(), [null, { frames: 1, id: other }, null]);
  await board.saveGif(1, null);
  assert.deepEqual(await board.gifs(), [null, null, null]);
  // Only the slot's own part was ever erased.
  assert.ok(fake.screen.erased.every((at) => at === headerAt(1) || (at >= pictureAt(1, 0) && at < pictureAt(2, 0))));
  await assert.rejects(board.saveGif(3, gif), RangeError);
});

test('the keyboard is told how far an upload is, and older firmware does without', async () => {
  const { fake, board } = await open();
  await board.saveGif(1, gifOf(2));
  const told = fake.screen.told;
  assert.deepEqual([told[0], told.at(-1)], [[0, 1], [100, 1]]);
  assert.ok(told.length >= 8 && told.every(([percent], i) => i === 0 || percent > told[i - 1]![0]));
  told.length = 0;
  await board.saveGif(1, null);
  assert.deepEqual(told, []);
  fake.screen.progress = false;
  const id = await board.saveGif(0, gifOf(1));
  assert.deepEqual((await board.gifs())![0], { frames: 1, id });
});

test('a busy chip and lost reports slow a save down but never damage it', { timeout: 60_000 }, async () => {
  const { fake, board } = await open();
  fake.screen.busyEvery = 13;
  const id = await board.saveGif(0, gifOf(2));
  assert.deepEqual((await board.gifs())![0], { frames: 2, id });
  fake.screen.busyEvery = 0;
  fake.screen.loseEvery = 611;
  const again = await board.saveGif(2, gifOf(1, 5));
  fake.screen.loseEvery = 0;
  assert.deepEqual((await board.gifs())![2], { frames: 1, id: again });
});

test('a chip without the big erase still gets the picture', async () => {
  const { fake, board } = await open();
  fake.screen.bigErase = false;
  await board.saveGif(0, gifOf(1, 1));
  const gif = gifOf(1, 2);
  const id = await board.saveGif(0, gif);
  assert.deepEqual((await board.gifs())![0], { frames: 1, id });
  assert.deepEqual(fake.screen.read(pictureAt(0, 0), FRAME_BYTES), gif.pictures[0]);
});

test('a damaged or stopped save leaves the slot empty, not broken', async () => {
  const { fake, board } = await open();
  await board.saveGif(0, gifOf(1));
  fake.screen.broken = pictureAt(0, 0) + 100;
  await assert.rejects(board.saveGif(0, gifOf(1)), (e) => e instanceof BoardError && e.problem === 'damaged');
  assert.deepEqual(await board.gifs(), [null, null, null]);
  fake.screen.broken = -1;
  const control = new AbortController();
  const save = board.saveGif(0, gifOf(3), (done) => { if (done > 1) control.abort(); }, control.signal);
  await assert.rejects(save, (e) => e instanceof BoardError && e.problem === 'stopped');
  assert.deepEqual(await board.gifs(), [null, null, null]);
  assert.equal(fake.screen.unlocked, false);
});

test('firmware without GIFs says so', async () => {
  const { fake, board } = await open();
  fake.screen.gifs = false;
  assert.equal(await board.gifs(), null);
  assert.equal(FakeScreenMemory.BASE, 0x540000);
});

test('long and fast animations are fitted into 81 frames of 40 to 2550 ms', () => {
  const long = planFrames(Array(600).fill(50), GIF_FRAMES, GIF_DELAY);
  assert.equal(long.length, GIF_FRAMES);
  assert.ok(Math.abs(long.reduce((s, f) => s + f.delayMs, 0) - 30_000) < 1);
  assert.equal(planFrames(Array(20).fill(20), GIF_FRAMES, GIF_DELAY).length, 10);
  assert.deepEqual(planFrames([3000, 100], GIF_FRAMES, GIF_DELAY).map((f) => f.delayMs), [1500, 1500, 100]);
});
