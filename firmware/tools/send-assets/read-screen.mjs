// Reads screen memory without changing it. The firmware only answers with checksums, but a CRC32 of four bytes can be
// turned back into those four bytes, so it takes one question per four bytes: about 25 seconds per 32 KB.
// node read-screen.mjs <address, hex> <length, hex> <file>
import { writeFileSync } from 'node:fs'; import HID from 'node-hid'; import { crc32 } from './protocol.mjs';
const [address, length, file] = [parseInt(process.argv[2], 16), parseInt(process.argv[3], 16), process.argv[4]];
if (!(address >= 0 && length > 0 && length % 4 === 0 && address + length <= 0x1000000 && file)) throw new Error('usage: node read-screen.mjs <address> <length> <file>');
const found = HID.devices(0x0c45, 0x8009).filter((d) => d.usagePage === 0xff60 && d.usage === 0x61);
if (found.length !== 1) throw new Error(`Expected one keyboard with Jackrabbit, found ${found.length}`);
const hid = new HID.HID(found[0].path, { nonExclusive: true });
const T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
const byTop = new Map(T.map((t, i) => [t >>> 24, i]));
const u24 = (n) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
function ask(...bytes) {
  const packet = [7, 0x11, ...bytes]; while (packet.length < 32) packet.push(0);
  for (let tries = 0; tries < 400; tries++) {
    hid.write([0, ...packet]);
    let r;
    do { r = hid.readTimeout(2000); if (!r.length) throw new Error('No reply'); } while (!(r[0] === 7 && r[1] === 0x11 && r[2] === bytes[0]));
    if (r[3] !== 1) return r;
  }
  throw new Error('The keyboard stayed busy');
}
function crc(at, n) { let r = ask(6, ...u24(at), ...u24(n)); while (r[3] === 4) r = ask(9); if (r[3]) throw new Error(`status ${r[3]}`); return ((r[4] << 24) | (r[5] << 16) | (r[6] << 8) | r[7]) >>> 0; }
export function fourBytes(sum) {
  let s = ~sum >>> 0; const steps = [];
  for (let i = 0; i < 4; i++) { const j = byTop.get(s >>> 24); steps.unshift(j); s = ((s ^ T[j]) << 8) >>> 0; }
  let forward = 0xffffffff;
  return steps.map((j) => { const b = (j ^ forward) & 255; forward = (T[j] ^ (forward >>> 8)) >>> 0; return b; });
}
const out = new Uint8Array(length);
try {
  for (let at = 0; at < length; at += 4) { out.set(fourBytes(crc(address + at, 4)), at); if (at % 32768 === 0) console.log(`${Math.floor((at / length) * 100)}%`); }
  const [want, got] = [crc(address, length), crc32(out)];
  if (want !== got) throw new Error(`Does not match: keyboard 0x${want.toString(16)}, read 0x${got.toString(16)}`);
  writeFileSync(file, out); console.log('read and verified', file, '0x' + got.toString(16));
} finally { hid.close(); }
