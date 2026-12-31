// node send.mjs          check only: chip, asset area, current checksum
// node send.mjs --write  erase and write the Jackrabbit 0.7.0 assets, then verify
// Add --theme for our own file: the 0.7.0 assets with our boot picture in place of Jackrabbit's, and our home screen after them
import { createHash } from 'node:crypto'; import { readFileSync } from 'node:fs'; import HID from 'node-hid';
import { ASSET_BASE, AssetSender, crc32 } from './protocol.mjs';
const [path, SHA] = process.argv.includes('--theme')
  ? ['../../theme/flash_assets-theme.bin', '16fe937eede7723162d6ffb96f98586436a905f6b2c2767a5f1f7d8b4078bcac']
  : ['../../jackrabbit-0.7.0/flash_assets.bin', '2f190db2904e89375b3d02a1edc7aa8b169ff3f482b44a134aa5f0145cde5650'];
const bytes = readFileSync(new URL(path, import.meta.url));
if (createHash('sha256').update(bytes).digest('hex') !== SHA) throw new Error(`${path} is not the expected file`);
const found = HID.devices(0x0c45, 0x8009).filter(d => d.usagePage === 0xff60 && d.usage === 0x61);
if (found.length !== 1) throw new Error(`Expected one keyboard with Jackrabbit, found ${found.length}`);
const hid = new HID.HID(found[0].path, { nonExclusive: true });
const sender = new AssetSender({
  write: p => { hid.write([0, ...p]); },
  read: ms => { const r = hid.readTimeout(Math.max(1, ms)); return r.length ? Uint8Array.from(r) : null; },
});
const hex = n => '0x' + n.toString(16);
try {
  const { chip, base } = await sender.info();
  console.log('chip', hex(chip), 'asset area', hex(base), 'file crc', hex(crc32(bytes)));
  if (process.argv.includes('--write')) {
    let shown = '';
    const crc = await sender.send(bytes, (step, f) => { const t = `${step} ${Math.floor(f * 4) * 25}%`; if (t !== shown) console.log(shown = t); });
    console.log('written and verified', hex(crc));
  } else console.log('keyboard crc', hex(await sender.crc(ASSET_BASE, bytes.length)));
} finally { hid.close(); }
