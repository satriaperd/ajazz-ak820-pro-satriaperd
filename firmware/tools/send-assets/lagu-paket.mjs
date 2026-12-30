// Isi paket lagu untuk keyboard. Tanpa perangkat, supaya bisa dites.
const SET = 0x07, TEXT = 0x12;
const LINE = 0x03, PLAYBACK = 0x04, TITLE = 0x05;
export const TITLE_MAX = 48;
const PART = 27;
/** Lewat dongle isi paket lebih pendek (26 byte, 5 di antaranya kepala). */
export const DONGLE_PART = 21;
const packet = (...bytes) => { const p = new Uint8Array(32); p.set(bytes); return p; };
const ascii = (text) => [...text].map((c) => c.charCodeAt(0));

/** Layar cuma punya huruf Latin dasar: aksen dibuang, tanda baca disamakan, sisanya dilewati. */
export function plain(text, max = TITLE_MAX) {
  const flat = text.normalize('NFKD').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―−]/g, '-')
    .replace(/…/g, '...').replace(/\s+/g, ' ').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3).trimEnd()}...`;
}

const named = (song) => (/[a-z0-9]/i.test(plain(song.title)) ? plain(song.title) : 'Now playing');

/** Judul utuh, untuk firmware layar utama yang baru. */
export function titlePackets(song, part = PART) {
  const title = named(song), parts = [];
  for (let at = 0; at < title.length; at += part) parts.push(packet(SET, TEXT, TITLE, at, title.length, ...ascii(title.slice(at, at + part))));
  return parts;
}
/** Dua baris pendek, untuk Jackrabbit 0.7.0: penyanyi, lalu judul. 1 = ikon main. */
export const linePackets = (song) => [
  packet(SET, TEXT, LINE, 0, 1, ...ascii(plain(song.artist ?? '', 19))),
  packet(SET, TEXT, LINE, 1, 1, ...ascii(plain(named(song), 21))),
];
/** `position` dan `duration` dalam detik; durasi 0 = tidak diketahui (siaran langsung). */
export function playbackPacket(position, duration) {
  const clamp = (n) => (Number.isFinite(n) ? Math.min(0xffff, Math.max(0, Math.round(n))) : 0);
  const [p, d] = [clamp(position), clamp(duration)];
  return packet(SET, TEXT, PLAYBACK, 1, p >> 8, p & 255, d >> 8, d & 255);
}
export const stopPackets = () => [packet(SET, TEXT, PLAYBACK, 0), packet(SET, TEXT, 0x02)];
/** Media lain yang dijeda bisa sebentar mengambil "Now Playing" macOS sementara lagu tetap bunyi. Jeda biasa judulnya sama. */
export const maybeTakenOver = (song, next) => song.playing && !next.playing && Boolean(next.title) && next.title !== song.title;
export const isReply = (sent, got) => got[1] === sent[1] && got[2] === sent[2] && (got[0] === sent[0] || got[0] === 0xff);
export const refused = (got) => got[0] === 0xff;
