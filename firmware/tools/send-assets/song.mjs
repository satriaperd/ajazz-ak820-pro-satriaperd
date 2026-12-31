// node song.mjs   Shows the song playing on this Mac on the keyboard's screen, by cable or 2.4G dongle. Ctrl+C stops it.
// Only sends text for the moment: no firmware, setting or screen memory changes. Titles aren't stored or sent to the internet.
// song-macos.js reads the song, song-packets.mjs builds the packets, and dongle.mjs wraps them for the dongle.
import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline'; import { fileURLToPath } from 'node:url';
import HID from 'node-hid';
import { DONGLE_PART, isReply, linePackets, maybeTakenOver, playbackPacket, refused, stopPackets, titlePackets } from './song-packets.mjs';
import { DongleLink } from './dongle.mjs';
const HOLD_MS = 5000;        // how long a song stays when other, paused media shows up
const RETRY_MS = 15000;      // before looking for the keyboard again
const TITLE_MS = 30000;      // the title is sent again, for a keyboard that was just switched on
/** Tried in this order. The keyboard goes back to the clock after 20 seconds of silence, so `every` must be far below that. */
const ROUTES = [
  { name: 'the cable', productId: 0x8009, every: 5000, open: cable },
  { name: 'the dongle', productId: 0xfdfd, every: 8000, part: DONGLE_PART, open: dongle },
];
let link = null, song = { playing: false }, heard = 0, shown = false, state = '', nextTry = 0, sent = '', sentAt = 0;
const say = (text) => { if (text !== state) console.log(state = text); };
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** send(packet): true = received, false = the firmware doesn't know the command. */
function cable(hid) {
  return (packet) => {
    hid.write([0, ...packet]);
    for (const end = Date.now() + 400; Date.now() < end;) {
      const got = hid.readTimeout(Math.max(1, end - Date.now()));
      if (got.length && isReply(packet, got)) return !refused(got);
    }
    throw new Error('the keyboard did not answer');
  };
}
function dongle(hid) {
  const session = new DongleLink({ write: (frame) => hid.write([0, ...frame]), read: (ms) => hid.readTimeout(ms), wait: pause });
  return (packet) => session.send(packet);
}
const position = () => playbackPacket(song.position + (Date.now() - heard) / 1000, song.duration);

/** Uses the first way on which the keyboard really answers. */
function connect() {
  if (link) return true;
  if (Date.now() < nextTry) return false;
  const devices = HID.devices().filter((d) => d.vendorId === 0x0c45 && d.usagePage === 0xff60 && d.usage === 0x61);
  for (const route of ROUTES) {
    const found = devices.filter((d) => d.productId === route.productId);
    if (found.length !== 1) continue;
    let hid;
    try {
      hid = new HID.HID(found[0].path, { nonExclusive: true });
      const send = route.open(hid);
      send(position());
      link = { ...route, hid, send, wholeTitle: true };
      sent = '';
      return true;
    } catch { try { hid?.close(); } catch { /* already unplugged */ } }
  }
  nextTry = Date.now() + RETRY_MS;
  say('Waiting for the keyboard, by cable or 2.4G dongle.');
  return false;
}
function sendTitle() {
  const title = JSON.stringify([song.title, song.artist]);
  if (title === sent && Date.now() - sentAt < TITLE_MS) return;
  if (link.wholeTitle) link.wholeTitle = titlePackets(song, link.part).every((p) => link.send(p));
  if (!link.wholeTitle) linePackets(song).forEach((p) => link.send(p));
  sent = title; sentAt = Date.now();
}
function update() {
  try {
    if (!song.playing) {
      if (shown && link) stopPackets().forEach((p) => link.send(p));
      shown = false; sent = '';
      say('No song is playing.');
      return;
    }
    if (!connect()) return;
    sendTitle();
    link.send(position());
    shown = true;
    say(`The song is on the keyboard's screen, through ${link.name}${link.wholeTitle ? '' : ', with a short title'}.`);
  } catch (error) {
    say(`Connection lost (${error.message}). Trying again by itself.`);
    try { link?.hid.close(); } catch { /* already unplugged */ }
    link = null; shown = false; nextTry = 0;
  }
}

let reader, stopping = false, holding;
function listen() {
  const began = Date.now();
  reader = spawn('/usr/bin/osascript', ['-l', 'JavaScript', fileURLToPath(new URL('song-macos.js', import.meta.url))], { stdio: ['ignore', 'pipe', 'ignore'] });
  createInterface({ input: reader.stdout }).on('line', (line) => {
    let next;
    try { next = JSON.parse(line); } catch { return; }
    const take = () => { song = next; heard = Date.now(); update(); };
    clearTimeout(holding);
    if (maybeTakenOver(song, next)) holding = setTimeout(take, HOLD_MS);
    else take();
  });
  reader.on('exit', () => {
    if (stopping) return;
    const early = Date.now() - began < 10_000;
    if (early) { song = { playing: false }; update(); say('macOS does not let the song be read. Trying again every minute.'); }
    setTimeout(listen, early ? 60_000 : 0);
  });
}
function quit() {
  stopping = true;
  reader?.kill();
  song = { playing: false };
  update();
  process.exit(0);
}
process.on('SIGINT', quit); process.on('SIGTERM', quit);
listen();
(function repeat() {
  setTimeout(() => { if (song.playing) update(); repeat(); }, link?.every ?? 5000);
})();
