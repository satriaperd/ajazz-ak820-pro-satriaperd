// The envelope that carries commands through the 2.4G dongle. Knows no device, so it can be tested.
// The firmware's bluetooth/raw81.h sets the rules: at most 26 bytes inside, and the first is always 0x07.
export const INNER = 26;
const REQUEST = 0xc6, RECEIPT = 0xc7;
/** Bytes the radio chip could misread with older firmware. */
const UNSAFE = new Set([0x5a, 0x5b, 0x5c, 0x61]);
export const STATUS = { ok: 0, badCrc: 1, forbidden: 2, stale: 3, busy: 4 };

export function crc16(bytes, crc = 0xffff) {
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc;
}

/** A packet of 32 bytes, or null when this number can't be used (try the next one). */
export function wrap(packet, session, seq) {
  if (packet[0] !== 0x07 || packet.subarray(INNER).some(Boolean)) throw new RangeError('Does not fit through the dongle');
  const out = new Uint8Array(32);
  out.set([REQUEST, session, seq >> 8, seq & 255]);
  for (let mask = 0; mask < 256; mask++) {
    out[6] = mask;
    for (let i = 1; i < INNER; i++) out[6 + i] = packet[i] ^ mask;
    const crc = crc16(out.subarray(6), crc16(out.subarray(0, 4)));
    out[4] = crc >> 8; out[5] = crc & 255;
    const sum = out.reduce((a, b) => a + b, 0x81) & 255;
    if (!UNSAFE.has(sum) && !out.some((b) => UNSAFE.has(b))) return out;
  }
  return null;
}

/** The keyboard's receipt, or null when `got` isn't an intact one. */
export function receipt(got) {
  if (got.length < 11 || got[0] !== RECEIPT || crc16(got.subarray(0, 9)) !== ((got[9] << 8) | got[10])) return null;
  return { session: got[1], seq: (got[2] << 8) | got[3], status: got[4], last: (got[5] << 8) | got[6] };
}

/**
 * One session with the keyboard through the dongle. `write(bytes)` sends 32 bytes, `read(ms)` gives one report or an
 * empty one, `wait(ms)` waits. All of them are synchronous.
 */
export class DongleLink {
  #io; #session; #seq;
  constructor(io, random = Math.random) {
    this.#io = io;
    do this.#session = 1 + Math.floor(random() * 255); while (UNSAFE.has(this.#session));
    this.#seq = Math.floor(random() * 0x10000);
  }

  /** true = received, false = the firmware refuses this command. Throws when the keyboard doesn't answer. */
  send(packet) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let frame;
      do { this.#seq = (this.#seq + 1) & 0xffff; frame = wrap(packet, this.#session, this.#seq); } while (!frame);
      this.#io.write(frame);
      const got = this.#receipt();
      if (got?.status === STATUS.ok) return true;
      if (got?.status === STATUS.forbidden) return false;
      if (got?.status === STATUS.stale) this.#seq = got.last;
      if (got?.status === STATUS.busy) this.#io.wait(1100); // the old session only ends after a second of silence
    }
    throw new Error('the keyboard did not answer through the dongle');
  }

  #receipt() {
    for (const end = Date.now() + 350; Date.now() < end;) {
      const got = receipt(Uint8Array.from(this.#io.read(Math.max(1, end - Date.now()))));
      if (got && got.session === this.#session && got.seq === this.#seq) return got;
    }
    return null;
  }
}
