/**
 * Byte layouts for the AK820 Pro boards that take commands on usage page 0xFF13.
 * Pure functions only: nothing here talks to a device.
 * See docs/PROTOCOL.md for where each value comes from.
 */

/** Commands and tables go in reports of 64 bytes; pictures go in blocks of 4096. */
export const PACKET_SIZE = 64;
export const BLOCK_SIZE = 4096;

/** The screen is 128×128 pixels of two bytes (RGB565). An animation starts with a header that holds the frame times. */
export const SCREEN_SIDE = 128;
export const FRAME_BYTES = SCREEN_SIDE * SCREEN_SIDE * 2;
export const ANIMATION_HEADER_SIZE = 256;

/** Limit declared by the official Windows driver (gif_maxframes). */
export const MAX_FRAMES = 140;
/** Range the official driver allows for one frame. */
export const MIN_DELAY_MS = 30;
/** The upper end of that range. */
export const MAX_DELAY_MS = 500;

/** The only screen slot this board is known to use. */
export const SCREEN_SLOT = 1;

/** The first byte of every command. */
const PREFIX = 0x04;

/** The commands of the stock firmware, by what they do. */
export const Command = {
  save: 0x02,
  keysBase: 0x11,
  lighting: 0x13,
  macroData: 0x15,
  start: 0x18,
  /** Opens the macro memory, which is replaced as a whole. */
  macroStart: 0x19,
  keyColors: 0x23,
  keysFn: 0x27,
  clock: 0x28,
  screen: 0x72,
  /** Closes a lighting or key table change after `save`. */
  end: 0xf0,
} as const;

export type CommandId = (typeof Command)[keyof typeof Command];

/** Bytes with a buffer of their own, which is what WebHID accepts. */
export type Bytes = Uint8Array<ArrayBuffer>;

/** `04 <command> <sub>`, with a little-endian value at bytes 8 and 9. */
export function controlPacket(command: CommandId, sub = 0, value = 0): Bytes {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new RangeError(`Control value out of range: ${value}`);
  }
  const packet = new Uint8Array(PACKET_SIZE);
  packet[0] = PREFIX;
  packet[1] = command;
  packet[2] = sub;
  packet[8] = value & 0xff;
  packet[9] = value >> 8;
  return packet;
}

/** Local date and time, as plain binary numbers (not BCD). */
export function clockPacket(date: Date): Bytes {
  const year = date.getFullYear() - 2000;
  if (!(year >= 0 && year <= 99)) {
    throw new RangeError(`Year out of range: ${date.getFullYear()}`);
  }
  const packet = new Uint8Array(PACKET_SIZE);
  packet[1] = SCREEN_SLOT;
  packet[2] = 0x5a;
  packet[3] = year;
  packet[4] = date.getMonth() + 1;
  packet[5] = date.getDate();
  packet[6] = date.getHours();
  packet[7] = date.getMinutes();
  packet[8] = date.getSeconds();
  packet[10] = date.getDay();
  packet[62] = 0xaa;
  packet[63] = 0x55;
  return packet;
}

/** RGBA pixels to RGB565 little-endian. Transparency is flattened on black. */
export function rgbaToRgb565(rgba: Uint8ClampedArray | Uint8Array): Bytes {
  if (rgba.length !== SCREEN_SIDE * SCREEN_SIDE * 4) {
    throw new RangeError(`Expected ${SCREEN_SIDE}×${SCREEN_SIDE} RGBA pixels, got ${rgba.length} bytes`);
  }
  const out = new Uint8Array(FRAME_BYTES);
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 2) {
    const alpha = rgba[i + 3]! / 255;
    const r = Math.round(rgba[i]! * alpha);
    const g = Math.round(rgba[i + 1]! * alpha);
    const b = Math.round(rgba[i + 2]! * alpha);
    const value = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
    out[o] = value & 0xff;
    out[o + 1] = value >> 8;
  }
  return out;
}

/** One picture of an animation, in the screen's own format. */
export interface ScreenFrame {
  /** RGB565 little-endian pixels, FRAME_BYTES long. */
  pixels: Uint8Array;
  delayMs: number;
}

/** 256-byte header, then the frames, padded with 0xFF to whole 4096-byte blocks. */
export function animationPayload(frames: readonly ScreenFrame[]): Bytes {
  if (frames.length < 1 || frames.length > MAX_FRAMES) {
    throw new RangeError(`Expected 1–${MAX_FRAMES} frames, got ${frames.length}`);
  }
  const size = ANIMATION_HEADER_SIZE + frames.length * FRAME_BYTES;
  const payload = new Uint8Array(Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE).fill(0xff);
  payload[0] = frames.length;
  frames.forEach((frame, i) => {
    if (frame.pixels.length !== FRAME_BYTES) {
      throw new RangeError(`Frame ${i + 1} is ${frame.pixels.length} bytes, expected ${FRAME_BYTES}`);
    }
    const delay = Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, frame.delayMs));
    // A still picture has no timing; the official driver writes the minimum, 1.
    payload[1 + i] = frames.length === 1 ? 1 : Math.round(delay / 2);
    payload.set(frame.pixels, ANIMATION_HEADER_SIZE + i * FRAME_BYTES);
  });
  return payload;
}
