/**
 * The keyboard's screen memory as the owner's firmware (firmware/theme) lays out GIFs in it, and a fast way to fill it.
 * Three slots of 81 pictures each: 128×128 pixels, RGB565, each shown for its own time.
 */
import { type Bytes, FRAME_BYTES } from './packets.ts';

/** The part of the firmware that looks after the screen's memory; it follows the "set a value" command. */
export const FLASH = 0x11;
/** How many GIFs fit, and how many pictures each may have. */
export const GIF_SLOTS = 3;
export const GIF_FRAMES = 81;
/** The keyboard counts a picture's time in these. */
export const GIF_DELAY_UNIT_MS = 10;
/** Shorter than the first and the screen can't keep up; the second is what one byte holds. */
export const GIF_DELAY = { min: 40, max: 2550 } as const;

/** Nothing below this may ever be written: it holds what Ajazz put there. */
const BASE = 0x540000;
/** The smallest piece the memory chip can erase. */
export const SECTOR = 0x1000;
/** The first picture-sized block holds one sector of facts per slot, the rest are pictures. */
export const headerAt = (slot: number) => BASE + slot * SECTOR;
export const pictureAt = (slot: number, frame: number) => BASE + FRAME_BYTES * (1 + slot * GIF_FRAMES + frame);

/** A GIF ready to be stored. */
export interface Gif {
  /** One picture of FRAME_BYTES for every frame, in order. */
  pictures: Bytes[];
  /** How long each is shown, in milliseconds. */
  delays: number[];
}
/** What the keyboard says about a slot that is in use. */
export interface StoredGif {
  frames: number;
  /** Computed from the contents, so the same GIF always has the same one. */
  id: number;
}

/** The usual CRC-32 (as in ZIP files), which the firmware works out over its memory too. */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});
export function crc32(...parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const part of parts) for (const byte of part) c = TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** A number as four bytes, low byte first. */
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, n >>> 24];
/** Bytes of facts at the start of a slot's header sector; gifHeader() lists them. */
export const HEADER_BYTES = 100;
/** "AKG1", the number of frames, three zeros, the id, one byte of time per frame, and a checksum of all that. */
export function gifHeader({ pictures, delays }: Gif): { bytes: Bytes; id: number } {
  if (pictures.length < 1 || pictures.length > GIF_FRAMES || pictures.length !== delays.length) {
    throw new RangeError(`${pictures.length} pictures, ${delays.length} delays`);
  }
  if (pictures.some((p) => p.length !== FRAME_BYTES)) throw new RangeError('a picture has the wrong size');
  const units = delays.map((ms) => Math.min(255, Math.max(GIF_DELAY.min / GIF_DELAY_UNIT_MS, Math.round(ms / GIF_DELAY_UNIT_MS))));
  const id = crc32(...pictures, Uint8Array.from(units));
  const bytes = new Uint8Array(HEADER_BYTES);
  bytes.set([0x41, 0x4b, 0x47, 0x31, pictures.length, 0, 0, 0, ...u32(id), ...units]);
  bytes.set(u32(crc32(bytes.subarray(0, HEADER_BYTES - 4))), HEADER_BYTES - 4);
  return { bytes, id };
}

/* Streaming: several numbered reports are on their way at once, instead of one question and answer at a time. */

const SET = 0x07;
/** One numbered packet of the stream, and how many bytes of the picture it carries. */
const STREAM = 0x0a;
export const STREAM_BYTES = 28;
/** At most this many reports may be on their way without an answer. */
const WINDOW = 8;
/** How long to wait for an answer, and how often in a row it may stay away. */
const REPLY_MS = 700;
const TRIES = 6;
/** The states the keyboard answers with; anything else means it refused. */
const OK = 0;
const BUSY = 1;

/** The two things streaming needs from a connection; RawTransport in jackrabbit.ts has both. */
export interface StreamLink {
  send(report: Bytes): Promise<void>;
  listen(hear: (report: Uint8Array) => void): () => void;
}

/**
 * Sends whole packets of STREAM_BYTES; the keyboard must have been told where they go.
 * It takes them only in order and answers each with the number it waits for, so after a
 * full memory chip or a lost report everything from that number on is sent again.
 * `first` is the number the keyboard waits for now. Resolves to null when all arrived, or to why not.
 */
export async function streamInto(link: StreamLink, bytes: Uint8Array, first = 0): Promise<null | 'silent' | 'busy' | 'refused'> {
  if (bytes.length % STREAM_BYTES) throw new RangeError(`${bytes.length} bytes don't fill whole packets`);
  const total = bytes.length / STREAM_BYTES;
  let arrived = 0;
  let next = 0;
  let unanswered = 0;
  let rewind = false;
  let refused = false;
  let failure: unknown = null;
  let wake = () => {};
  const stop = link.listen((r) => {
    if (r[0] !== SET || r[1] !== FLASH || r[2] !== STREAM) return;
    unanswered = Math.max(0, unanswered - 1);
    const ahead = (r[4]! - first - arrived) & 0xff;
    if (ahead <= next - arrived) arrived += ahead;
    if (r[3] === BUSY) rewind = true;
    else if (r[3] !== OK) refused = true;
    wake();
  });
  let quiet = 0;
  let stuck = 0;
  try {
    while (arrived < total) {
      if (failure) throw failure;
      if (refused) return 'refused';
      if (rewind && unanswered === 0) {
        rewind = false;
        next = arrived;
        // The chip needs under a millisecond for a page, unless it is still erasing.
        if (++stuck > 4) await new Promise((resolve) => setTimeout(resolve, 5));
        if (stuck > 400) return 'busy';
      }
      if (!rewind && next < total && next - arrived < WINDOW) {
        const report = new Uint8Array(32);
        report.set([SET, FLASH, STREAM, (first + next) & 0xff]);
        report.set(bytes.subarray(next * STREAM_BYTES, (next + 1) * STREAM_BYTES), 4);
        next++;
        unanswered++;
        link.send(report).catch((error: unknown) => {
          failure = error;
          wake();
        });
        continue;
      }
      const before = arrived;
      const heard = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), REPLY_MS);
        wake = () => {
          clearTimeout(timer);
          resolve(true);
        };
      });
      wake = () => {};
      if (arrived > before) quiet = stuck = 0;
      if (heard) continue;
      if (++quiet >= TRIES) return 'silent';
      unanswered = 0;
      rewind = true;
    }
    return null;
  } finally {
    stop();
  }
}
