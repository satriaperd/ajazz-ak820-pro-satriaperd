// Sends the Jackrabbit screen fonts and icons to the keyboard's separate screen memory.
// Raw HID, 32-byte reports: [0x07, channel 0x11, command, ...arguments]; replies carry a status in byte 3.
export const ASSET_BASE = 0x0ce0000;
export const ASSET_END = 0x1000000;
const SECTOR = 4096, CHUNK = 27;
const SET = 0x07, FLASH = 0x11, UNHANDLED = 0xff;
const INFO = 1, ERASE = 2, BEGIN = 3, DATA = 4, END = 5, CRC = 6, CRC_NEXT = 9;
const OK = 0, BUSY = 1, MORE = 4;
const REASONS = { 2: 'refused by the firmware', 3: 'bad argument' };
const u24 = n => [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}

/** `link` has write(32 bytes) and read(timeoutMs), which returns 32 bytes or null. */
export class AssetSender {
  constructor(link, { busyLimitMs = 10000, replyMs = 2000 } = {}) { this.link = link; this.busyLimitMs = busyLimitMs; this.replyMs = replyMs; }

  async #command(command, args = []) {
    const packet = new Uint8Array(32); packet.set([SET, FLASH, command, ...args]);
    const giveUp = Date.now() + this.busyLimitMs;
    for (;;) {
      await this.link.write(packet);
      const reply = await this.#reply(command);
      if (reply[3] === OK || reply[3] === MORE) return reply;
      if (reply[3] !== BUSY) throw new Error(`Command ${command}: ${REASONS[reply[3]] ?? 'status ' + reply[3]}`);
      if (Date.now() > giveUp) throw new Error(`Command ${command}: keyboard stayed busy`);
    }
  }

  // A lost reply is never retried: resending data could shift everything after it.
  async #reply(command) {
    const until = Date.now() + this.replyMs;
    while (Date.now() < until) {
      const reply = await this.link.read(until - Date.now());
      if (!reply || reply.length < 10) break;
      if (reply[0] === UNHANDLED && reply[1] === FLASH) throw new Error('This firmware has no screen memory commands');
      if (reply[0] === SET && reply[1] === FLASH && reply[2] === command) return reply;
    }
    throw new Error(`Command ${command}: no reply`);
  }

  async info() {
    const r = await this.#command(INFO);
    return { chip: (r[4] << 16) | (r[5] << 8) | r[6], base: (r[7] << 16) | (r[8] << 8) | r[9] };
  }

  async crc(address, length) {
    let r = await this.#command(CRC, [...u24(address), ...u24(length)]);
    while (r[3] === MORE) r = await this.#command(CRC_NEXT);
    return ((r[4] << 24) | (r[5] << 16) | (r[6] << 8) | r[7]) >>> 0;
  }

  async send(bytes, onProgress = () => {}) {
    if (bytes.length === 0 || ASSET_BASE + bytes.length > ASSET_END) throw new RangeError('Assets do not fit');
    const { base } = await this.info();
    if (base !== ASSET_BASE) throw new Error(`Unexpected asset area 0x${base.toString(16)}`);
    const want = crc32(bytes);
    const sectors = Math.ceil(bytes.length / SECTOR);
    for (let i = 0; i < sectors; i++) { await this.#command(ERASE, u24(ASSET_BASE + i * SECTOR)); onProgress('erase', (i + 1) / sectors); }
    await this.#command(BEGIN, u24(ASSET_BASE));
    for (let at = 0; at < bytes.length; at += CHUNK) {
      const part = bytes.subarray(at, at + CHUNK);
      await this.#command(DATA, [part.length, ...part]); onProgress('write', Math.min(1, (at + CHUNK) / bytes.length));
    }
    await this.#command(END);
    const got = await this.crc(ASSET_BASE, bytes.length);
    if (got !== want) throw new Error(`Verify failed: 0x${got.toString(16)} instead of 0x${want.toString(16)}`);
    return got;
  }
}
