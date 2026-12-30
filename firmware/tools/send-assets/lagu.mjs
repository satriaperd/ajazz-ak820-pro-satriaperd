// node lagu.mjs   Menampilkan lagu yang sedang main di Mac pada layar keyboard, lewat kabel atau dongle 2.4G. Berhenti dengan Ctrl+C.
// Hanya mengirim teks sementara: tidak mengubah firmware, pengaturan, atau memori layar. Judul tidak disimpan atau dikirim ke internet.
import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline'; import { fileURLToPath } from 'node:url';
import HID from 'node-hid';
import { DONGLE_PART, isReply, linePackets, maybeTakenOver, playbackPacket, refused, stopPackets, titlePackets } from './lagu-paket.mjs';
import { DongleLink } from './dongle.mjs';
const HOLD_MS = 5000;        // lama lagu dipertahankan kalau media lain yang dijeda muncul
const RETRY_MS = 15000;      // jeda sebelum mencari keyboard lagi
const TITLE_MS = 30000;      // judul dikirim ulang, untuk keyboard yang baru dinyalakan
/** Dicoba berurutan. Keyboard kembali ke jam kalau 20 detik tidak ada kabar, jadi `every` harus jauh di bawah itu. */
const ROUTES = [
  { name: 'kabel', productId: 0x8009, every: 5000, open: cable },
  { name: 'dongle', productId: 0xfdfd, every: 8000, part: DONGLE_PART, open: dongle },
];
let link = null, song = { playing: false }, heard = 0, shown = false, state = '', nextTry = 0, sent = '', sentAt = 0;
const say = (text) => { if (text !== state) console.log(state = text); };
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** send(paket): true = diterima, false = firmware tidak mengenal perintahnya. */
function cable(hid) {
  return (packet) => {
    hid.write([0, ...packet]);
    for (const end = Date.now() + 400; Date.now() < end;) {
      const got = hid.readTimeout(Math.max(1, end - Date.now()));
      if (got.length && isReply(packet, got)) return !refused(got);
    }
    throw new Error('keyboard tidak menjawab');
  };
}
function dongle(hid) {
  const session = new DongleLink({ write: (frame) => hid.write([0, ...frame]), read: (ms) => hid.readTimeout(ms), wait: pause });
  return (packet) => session.send(packet);
}
const position = () => playbackPacket(song.position + (Date.now() - heard) / 1000, song.duration);

/** Memakai jalur pertama yang benar-benar dijawab keyboard. */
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
    } catch { try { hid?.close(); } catch { /* sudah tercabut */ } }
  }
  nextTry = Date.now() + RETRY_MS;
  say('Menunggu keyboard, lewat kabel atau dongle 2.4G.');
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
      say('Tidak ada lagu yang main.');
      return;
    }
    if (!connect()) return;
    sendTitle();
    link.send(position());
    shown = true;
    say(`Lagu tampil di keyboard lewat ${link.name}${link.wholeTitle ? '' : ', dengan judul pendek'}.`);
  } catch (error) {
    say(`Sambungan terputus (${error.message}). Dicoba lagi otomatis.`);
    try { link?.hid.close(); } catch { /* sudah tercabut */ }
    link = null; shown = false; nextTry = 0;
  }
}

let reader, stopping = false, holding;
function listen() {
  const began = Date.now();
  reader = spawn('/usr/bin/osascript', ['-l', 'JavaScript', fileURLToPath(new URL('lagu-macos.js', import.meta.url))], { stdio: ['ignore', 'pipe', 'ignore'] });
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
    if (early) { song = { playing: false }; update(); say('macOS tidak mengizinkan lagu dibaca. Dicoba lagi tiap menit.'); }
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
