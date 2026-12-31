// The packets that put a song on the keyboard's screen. Knows no device, so it can be tested.
const SET = 0x07, TEXT = 0x12;
const LINE = 0x03, PLAYBACK = 0x04, TITLE = 0x05;
export const TITLE_MAX = 48;
const PART = 27;
/** Through the dongle a packet holds less (26 bytes, 5 of them the head). */
export const DONGLE_PART = 21;
const packet = (...bytes) => { const p = new Uint8Array(32); p.set(bytes); return p; };
const ascii = (text) => [...text].map((c) => c.charCodeAt(0));

/** The screen only has basic Latin letters: accents go, punctuation is made plain, the rest is left out. */
export function plain(text, max = TITLE_MAX) {
  const flat = text.normalize('NFKD').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―−]/g, '-')
    .replace(/…/g, '...').replace(/\s+/g, ' ').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3).trimEnd()}...`;
}

const named = (song) => (/[a-z0-9]/i.test(plain(song.title)) ? plain(song.title) : 'Now playing');

/** The whole title, for our own firmware. */
export function titlePackets(song, part = PART) {
  const title = named(song), parts = [];
  for (let at = 0; at < title.length; at += part) parts.push(packet(SET, TEXT, TITLE, at, title.length, ...ascii(title.slice(at, at + part))));
  return parts;
}
/** Two short lines, for Jackrabbit 0.7.0: the artist, then the title. 1 = the play icon. */
export const linePackets = (song) => [
  packet(SET, TEXT, LINE, 0, 1, ...ascii(plain(song.artist ?? '', 19))),
  packet(SET, TEXT, LINE, 1, 1, ...ascii(plain(named(song), 21))),
];
/** `position` and `duration` in seconds; a duration of 0 means unknown (a live stream). */
export function playbackPacket(position, duration) {
  const clamp = (n) => (Number.isFinite(n) ? Math.min(0xffff, Math.max(0, Math.round(n))) : 0);
  const [p, d] = [clamp(position), clamp(duration)];
  return packet(SET, TEXT, PLAYBACK, 1, p >> 8, p & 255, d >> 8, d & 255);
}
export const stopPackets = () => [packet(SET, TEXT, PLAYBACK, 0), packet(SET, TEXT, 0x02)];
/** Other, paused media can take over macOS's "Now Playing" for a moment while the song plays on. In a normal pause the title stays the same. */
export const maybeTakenOver = (song, next) => song.playing && !next.playing && Boolean(next.title) && next.title !== song.title;
export const isReply = (sent, got) => got[1] === sent[1] && got[2] === sent[2] && (got[0] === sent[0] || got[0] === 0xff);
export const refused = (got) => got[0] === 0xff;
