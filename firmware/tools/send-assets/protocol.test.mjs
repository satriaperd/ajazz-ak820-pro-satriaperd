// Tests of the asset sender (protocol.mjs) against a made-up keyboard that loses, delays and mixes up answers.
import assert from 'node:assert/strict'; import { test } from 'node:test'; import { readFileSync } from 'node:fs';
import { ASSET_BASE, AssetSender, crc32 } from './protocol.mjs';
function keyboard({ base = ASSET_BASE, busyEvery = 0, refuse = 0, dropAt = 0, flipAt = -1, noise = false } = {}) {
  const mem = new Uint8Array(0x1000000).fill(0x55); const touched = { lo: Infinity, hi: 0 }; let at = 0, n = 0, crcJob, queue = [];
  const mark = (a, len) => { touched.lo = Math.min(touched.lo, a); touched.hi = Math.max(touched.hi, a + len); };
  const u24 = (p, i) => (p[i] << 16) | (p[i + 1] << 8) | p[i + 2];
  return { mem, touched, count: () => n, link: {
    async write(p) {
      n++; const r = Uint8Array.from(p); const cmd = p[2]; r[3] = 0;
      if (noise) queue.push(new Uint8Array(32).fill(9));
      if (dropAt && n === dropAt) return;
      if (busyEvery && n % busyEvery === 0) { r[3] = 1; queue.push(r); return; }
      if (cmd === refuse) { r[3] = 2; queue.push(r); return; }
      if (cmd === 1) r.set([0x85, 0x20, 0x18, base >> 16, (base >> 8) & 255, base & 255], 4);
      if (cmd === 2) { const a = u24(p, 3); mem.fill(0xff, a, a + 4096); mark(a, 4096); }
      if (cmd === 3) at = u24(p, 3);
      if (cmd === 4) { for (let i = 0; i < p[3]; i++) mem[at + i] &= p[4 + i]; mark(at, p[3]); at += p[3]; }
      if (cmd === 6) { crcJob = [u24(p, 3), u24(p, 6), 0]; r[3] = 4; }
      if (cmd === 9) { crcJob[2] += 1024; if (crcJob[2] < crcJob[1]) r[3] = 4; else {
        if (flipAt >= 0) mem[ASSET_BASE + flipAt] ^= 1;
        const c = crc32(mem.subarray(crcJob[0], crcJob[0] + crcJob[1])); r.set([c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255, c & 255], 4); } }
      queue.push(r);
    }, async read() { return queue.shift() ?? null; } } };
}
const file = readFileSync(new URL('../../jackrabbit-0.7.0/flash_assets.bin', import.meta.url));
test('crc32 matches the release', () => assert.equal(crc32(file), 0x5c829f45));
test('writes the real file only inside the asset area, despite busy replies and other reports', async () => {
  const k = keyboard({ busyEvery: 7, noise: true }); assert.equal(await new AssetSender(k.link).send(file), 0x5c829f45);
  assert.deepEqual(Buffer.from(k.mem.subarray(ASSET_BASE, ASSET_BASE + file.length)), file);
  assert.equal(k.touched.lo, ASSET_BASE); assert.equal(k.touched.hi, ASSET_BASE + Math.ceil(file.length / 4096) * 4096);
});
test('the theme file keeps every 0.7.0 asset but the boot picture, and is written whole', async () => {
  const theme = readFileSync(new URL('../../theme/flash_assets-theme.bin', import.meta.url));
  const boot = [0x23000, 0x2b000]; // asset 10, 128×128 pixels of two bytes
  assert.deepEqual(theme.subarray(4096, boot[0]), file.subarray(4096, boot[0])); assert.deepEqual(theme.subarray(boot[1], file.length), file.subarray(boot[1]));
  assert.notDeepEqual(theme.subarray(...boot), file.subarray(...boot)); assert.deepEqual(theme.subarray(8, 200), file.subarray(8, 200));
  const k = keyboard({ busyEvery: 9 }); assert.equal(await new AssetSender(k.link).send(theme), 0xd37dc312);
  assert.deepEqual(Buffer.from(k.mem.subarray(ASSET_BASE, ASSET_BASE + theme.length)), theme); assert.equal(k.touched.lo, ASSET_BASE);
});
test('stops before erasing when the asset area differs', async () => {
  const k = keyboard({ base: 0x1aa000 }); await assert.rejects(new AssetSender(k.link).send(file), /Unexpected asset area/); assert.equal(k.count(), 1); });
test('reports a refusal, a lost reply and a failed verify', async () => {
  await assert.rejects(new AssetSender(keyboard({ refuse: 2 }).link).send(file), /refused/);
  await assert.rejects(new AssetSender(keyboard({ dropAt: 300 }).link).send(file), /no reply/);
  await assert.rejects(new AssetSender(keyboard({ flipAt: 100 }).link).send(file), /Verify failed/); });
test('gives up when the keyboard stays busy', async () => {
  await assert.rejects(new AssetSender(keyboard({ busyEvery: 1 }).link, { busyLimitMs: 30 }).send(file), /busy/); });
