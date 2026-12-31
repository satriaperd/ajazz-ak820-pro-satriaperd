// Puts the settings of lights, screen and clock back from a file made by backup.mjs, then sets the time:
//   node restore.mjs <file.json>
// Key functions, macros and profiles are left alone.
import HID from 'node-hid';
import { readFileSync } from 'node:fs';
import { Jackrabbit, parseSettings } from '../../../src/protocol/jackrabbit.ts';
const saved = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const found = HID.devices(0x0c45, 0x8009).filter((d) => d.usagePage === 0xff60 && d.usage === 0x61);
if (found.length !== 1) throw new Error(`Expected one keyboard with Jackrabbit, found ${found.length}`);
const dev = await HID.HIDAsync.open(found[0].path);
const transport = {
  async exchange(report, isReply, timeoutMs) {
    await dev.write([0, ...report]);
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const reply = await dev.read(Math.max(1, end - Date.now()));
      if (reply && isReply(Uint8Array.from(reply))) return Uint8Array.from(reply);
    }
    return null;
  },
};
try {
  const board = await Jackrabbit.open(transport);
  const info = Buffer.from(saved.info, 'hex');
  const want = parseSettings(Buffer.from(saved.live, 'hex'), info[11]);
  const before = await board.settings();
  for (const field of Object.keys(want)) {
    if (field === 'orientation' || want[field] < 0 || want[field] === before[field]) continue;
    await board.set(field, want[field]);
    console.log(field, before[field], '->', want[field]);
  }
  await board.syncClock();
  const after = await board.settings();
  const wrong = Object.keys(want).filter((f) => after[f] !== want[f]);
  console.log(wrong.length ? `DIFFERS: ${wrong}` : 'every setting is the same as in the backup', after);
  console.log(await board.info(), 'Caps Lock:', await board.capsRole());
  if (wrong.length) process.exitCode = 1;
} finally { await dev.close(); }
