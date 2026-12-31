// Reads all settings of a keyboard with Jackrabbit or our own firmware into a JSON file. Writes nothing to the keyboard.
// Use it before installing firmware, which can clear them; restore.mjs puts them back.
//   node backup.mjs <file.json>
import HID from 'node-hid';
import { writeFileSync } from 'node:fs';
const out = process.argv[2];
if (!out) throw new Error('usage: node backup.mjs <file.json>');
const found = HID.devices(0x0c45, 0x8009).filter((d) => d.usagePage === 0xff60 && d.usage === 0x61);
if (found.length !== 1) throw new Error(`Expected one keyboard with Jackrabbit, found ${found.length}`);
const dev = await HID.HIDAsync.open(found[0].path);
const ask = async (match, ...bytes) => {
  await dev.write([0, ...bytes, ...Array(32 - bytes.length).fill(0)]);
  for (let i = 0; i < 20; i++) {
    const r = await dev.read(400);
    if (r?.length && bytes.slice(0, match).every((b, k) => r[k] === b)) return [...r];
  }
  throw new Error('Keyboard did not answer: ' + bytes);
};
const buffer = async (cmd, size) => {
  const all = [];
  while (all.length < size) {
    const at = all.length, n = Math.min(28, size - at);
    all.push(...(await ask(4, cmd, at >> 8, at & 255, n)).slice(4, 4 + n));
  }
  return all;
};
const hex = (a) => a.map((b) => b.toString(16).padStart(2, '0')).join('');
try {
  const layers = (await ask(1, 0x11))[1];
  const [ROWS, COLS] = [6, 15];
  const encoder = [];
  for (let l = 0; l < layers; l++) for (const cw of [0, 1]) encoder.push(hex((await ask(4, 0x14, l, 0, cw)).slice(4, 6)));
  const macroSize = (await ask(1, 0x0d)).slice(1, 3).reduce((a, b) => a * 256 + b);
  const info = await ask(4, 7, 0x13, 0x10, 7);
  const profiles = [];
  for (let c = 0; c < info[6]; c++) profiles.push(hex((await ask(5, 7, 0x13, 0x10, 0, c)).slice(6, 32)));
  const data = {
    layers, ROWS, COLS, keymap: hex(await buffer(0x12, layers * ROWS * COLS * 2)), encoder,
    macros: hex(await buffer(0x0e, macroSize)), live: hex((await ask(4, 7, 0x13, 0x10, 4, 1)).slice(4, 31)), info: hex(info), profiles,
  };
  writeFileSync(out, JSON.stringify(data, null, 1) + '\n');
  console.log({ ...data, keymap: `${data.keymap.length / 2} bytes`, macros: [...new Set(data.macros)].join('') });
} finally { await dev.close(); }
