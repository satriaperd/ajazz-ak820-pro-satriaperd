// Saves a small test GIF in place 3 with the web app's own code, checks it, reports the speed, and removes it again.
// It replaces whatever is in place 3. node check-gif.mjs --write [frames] [--keep]
import HID from 'node-hid';
import { Jackrabbit } from '../../../src/protocol/jackrabbit.ts';
if (!process.argv.includes('--write')) throw new Error('usage: node check-gif.mjs --write [frames] [--keep]');
const frames = Math.min(81, Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 5));
const found = HID.devices(0x0c45, 0x8009).filter((d) => d.usagePage === 0xff60 && d.usage === 0x61);
if (found.length !== 1) throw new Error(`Expected one keyboard with Jackrabbit, found ${found.length}`);
const dev = new HID.HID(found[0].path, { nonExclusive: true });
const ears = new Set();
dev.on('data', (d) => { for (const hear of ears) hear(Uint8Array.from(d)); });
dev.on('error', (e) => { console.error(e); process.exit(1); });
const link = {
  async send(report) { dev.write([0, ...report]); },
  listen(hear) { ears.add(hear); return () => ears.delete(hear); },
  exchange(report, isReply, timeoutMs) {
    return new Promise((resolve) => {
      const done = (r) => { clearTimeout(timer); ears.delete(hear); resolve(r); };
      const hear = (r) => { if (isReply(r)) done(r); };
      const timer = setTimeout(() => done(null), timeoutMs);
      ears.add(hear); dev.write([0, ...report]);
    });
  },
};
const color = (h) => [5, 3, 1].map((n) => { const k = (n + h) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); });
const pictures = Array.from({ length: frames }, (_, f) => {
  const out = new Uint8Array(32768);
  for (let i = 0; i < 16384; i++) {
    const [r, g, b] = color((((i % 128) + (i >> 7)) / 256 + f / frames) * 6 % 6);
    const v = (Math.round(r * 31) << 11) | (Math.round(g * 63) << 5) | Math.round(b * 31);
    out[i * 2] = v & 255; out[i * 2 + 1] = v >> 8;
  }
  return out;
});
const gap = async () => { const r = await link.exchange(Uint8Array.from([7, 0x13, 1, ...Array(29).fill(0)]), (x) => x[1] === 0x13 && x[2] === 1, 1000); return { worstGapMs: r[24] | (r[25] << 8), scan: r[28] | (r[29] << 8), restarts: r[30] }; };
try {
  const board = await Jackrabbit.open(link);
  const before = await board.gifs();
  console.log('before', before, await gap());
  if (before === null) throw new Error('This firmware has no GIFs');
  const t = performance.now();
  const id = await board.saveGif(2, { pictures, delays: pictures.map(() => 100) });
  console.log(`${((performance.now() - t) / 1000 / frames).toFixed(2)} s per frame, ${frames} frames, id ${id}`);
  console.log('after', await board.gifs(), await gap());
  if (!process.argv.includes('--keep')) { await board.saveGif(2, null); console.log('removed', await board.gifs()); }
} finally { dev.close(); }
