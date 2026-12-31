/**
 * A keyboard with our own firmware, played by the computer. It answers the same reports as the real one, so
 * the tests can go through jackrabbit.ts from end to end.
 */
import { crc8, EFFECTS, MERGED, type RawTransport } from '../src/protocol/jackrabbit.ts';
import { BANK, bankAt } from '../src/protocol/board-macros.ts';
import { BODY, buildOptions, DEFAULT_OPTIONS, OPTIONS_AT, readOptions } from '../src/protocol/light-options.ts';
import { crc32 } from '../src/protocol/screen-memory.ts';

const hex = (text: string) => Uint8Array.from(text.match(/../g)!, (pair) => parseInt(pair, 16));
/** Read from a real AK820 Pro with Jackrabbit 0.7.0 on 2026-12-29. */
export const LIVE = hex('01bf01052433ffe63d0505040901' + '00'.repeat(12) + 'd1');

/** The screen memory from where GIFs start, as a flash chip: writing only clears bits, erasing sets them. */
export class FakeScreenMemory {
  static readonly BASE = 0x540000;
  static readonly END = 0xce0000;
  /** The first firmware with GIFs doesn't show how far an upload is. */
  progress = true;
  /** The owner's firmware has GIFs; the released one doesn't. */
  gifs = true;
  /** The first firmware with GIFs has no macros. */
  macros = true;
  unlocked = false;
  /** Every how many reports the chip is busy or a report gets lost; 0 never. */
  busyEvery = 0;
  loseEvery = 0;
  /** Bytes that stay wrong however often they are written. */
  broken = -1;
  /** Whether the chip knows the big erase. */
  bigErase = true;
  readonly bytes = new Uint8Array(FakeScreenMemory.END - FakeScreenMemory.BASE).fill(0xff);
  readonly erased: number[] = [];
  /** What its screen was told: percent and slot. */
  readonly told: [number, number][] = [];
  #at = 0;
  #seq = 0;
  #count = 0;
  #open = false;

  read(address: number, length: number) {
    const from = address - FakeScreenMemory.BASE;
    if (from < 0 || from + length > this.bytes.length) throw new Error(`outside the GIFs: ${address.toString(16)}`);
    return this.bytes.subarray(from, from + length);
  }
  #program(data: Uint8Array) {
    const to = this.read(this.#at, data.length);
    data.forEach((byte, i) => (to[i] = to[i]! & byte));
    if (this.broken >= this.#at && this.broken < this.#at + data.length) to[this.broken - this.#at] = to[this.broken - this.#at]! ^ 1;
    this.#at += data.length;
  }
  /** What the firmware says it has; null for the versions that can't say. */
  effects: readonly number[] | null = EFFECTS.filter((effect) => !MERGED.has(effect));
  /** Older versions have no choices for single effects. */
  options = true;
  /** The choices a real keyboard would use: the stored ones if they are whole. */
  lightOptions(): Uint8Array {
    const bytes = this.read(OPTIONS_AT, 8 + BODY + 4);
    const whole = String.fromCharCode(...bytes.subarray(0, 4)) === 'AKL1' && bytes[4] === BODY
      && new DataView(bytes.buffer, bytes.byteOffset).getUint32(8 + BODY, true) === crc32(bytes.subarray(0, 8 + BODY));
    const body = bytes.subarray(8, 8 + BODY);
    return whole && readOptions(body) ? body : buildOptions(DEFAULT_OPTIONS).subarray(8, 8 + BODY);
  }
  /** The bank a real keyboard would use: whole, and the newest. */
  macroBank(): { bank: number; seq: number; length: number } | null {
    const banks = [0, 1].flatMap((bank) => {
      const bytes = this.read(bankAt(bank), BANK);
      const view = new DataView(bytes.buffer, bytes.byteOffset, BANK);
      const length = view.getUint16(8, true);
      const good = String.fromCharCode(...bytes.subarray(0, 4)) === 'AKM1' && length >= 204 && length <= BANK - 4 && view.getUint32(length, true) === crc32(bytes.subarray(0, length));
      return good ? [{ bank, seq: view.getUint32(4, true), length }] : [];
    });
    return banks.sort((a, b) => b.seq - a.seq)[0] ?? null;
  }
  /** Null when the report got lost. */
  answer(r: Uint8Array): Uint8Array | null {
    const u24 = (at: number) => (r[at]! << 16) | (r[at + 1]! << 8) | r[at + 2]!;
    const status = (code: number) => { r[3] = code; return r; };
    const n = ++this.#count;
    if (this.loseEvery && n % this.loseEvery === 0) return null;
    const busy = this.busyEvery > 0 && n % this.busyEvery === 0;
    const cmd = r[2]!;
    if (cmd === 0x0a) {
      const data = r.slice(4);
      const ok = this.#open && r[3] === this.#seq && !busy;
      if (ok) { this.#program(data); this.#seq = (this.#seq + 1) & 0xff; }
      r[4] = this.#seq;
      return status(ok ? 0 : 1);
    }
    if (cmd === 0x01) { r.set([0, 0x85, 0x20, 0x18, 0, 0, 0xce], 3); return r; }
    if (cmd === 0x0d && this.progress) { this.told.push([r[3]!, r[4]!]); return status(0); }
    if (cmd === 0x10 && this.effects) { r.fill(0, 3); r.set([this.effects.length, ...this.effects], 4); return r; }
    if (cmd === 0x11 && this.options) {
      const from = r[3]!;
      r.fill(0, 3);
      r.set(this.lightOptions().subarray(from, from + 28), 4);
      return busy ? status(1) : r;
    }
    if (cmd === 0x0b || cmd === 0x0c) if (!this.gifs) { r[0] = 0xff; return r; }
    if (cmd === 0x0e || cmd === 0x0f) {
      if (!this.macros) { r[0] = 0xff; return r; }
      if (busy) return status(1);
      const now = this.macroBank();
      if (cmd === 0x0e) {
        r.set([0, 1, 16, now?.bank ?? 0xff, 0xff], 3);
        new DataView(r.buffer).setUint32(8, now?.seq ?? 0, true);
        new DataView(r.buffer).setUint16(12, now?.length ?? 0, true);
        return r;
      }
      if (!now) return status(2);
      const from = (r[3]! << 8) | r[4]!;
      r.set(this.read(bankAt(now.bank), BANK).subarray(from, from + 28), 4);
      return status(0);
    }
    if (busy) return status(1);
    if (cmd === 0x08) { this.unlocked = r[3] === 1; return status(0); }
    if (cmd === 0x02 || cmd === 0x0b) {
      if (!this.unlocked) return status(2);
      const size = cmd === 2 ? 0x1000 : 0x8000;
      const at = u24(3) & ~(size - 1);
      this.erased.push(at);
      if (cmd === 2 || this.bigErase) this.read(at, size).fill(0xff);
      return status(0);
    }
    if (cmd === 0x03) {
      if (!this.unlocked || r[5]) return status(2);
      [this.#at, this.#seq, this.#open] = [u24(3), 0, true];
      return status(0);
    }
    if (cmd === 0x04) { this.#program(r.slice(4, 4 + r[3]!)); return status(0); }
    if (cmd === 0x05) { this.#open = false; return status(0); }
    if (cmd === 0x06) {
      const sum = crc32(this.read(u24(3), u24(6)));
      r.set([0, sum >>> 24, sum >>> 16, sum >>> 8, sum], 3);
      return r;
    }
    if (cmd === 0x0c) {
      r.fill(0, 3);
      r.set([3, 81, 0xff], 4);
      for (let slot = 0; slot < 3; slot++) {
        const header = this.read(FakeScreenMemory.BASE + slot * 0x1000, 100);
        const sum = crc32(header.subarray(0, 96));
        const good = String.fromCharCode(...header.subarray(0, 4)) === 'AKG1' && [0, 8, 16, 24].every((s, i) => header[96 + i] === ((sum >>> s) & 255));
        if (good) r.set([header[4]!, ...header.subarray(8, 12)], 8 + slot * 5);
      }
      return r;
    }
    r[0] = 0xff;
    return r;
  }
}

/** Answers like Jackrabbit 0.7.0, with its settings and profiles in memory. */
export class FakeJackrabbit implements RawTransport {
  live = LIVE.slice();
  block = new Uint8Array(218);
  side = 2;
  panel = 2;
  token = 0x45d6b4b7;
  busy = 0;
  silent = false;
  refuse = false;
  /** State byte and flags of the connection report. */
  link = [0, 4];
  presses = 0;
  /** Four layers of 6 × 15 key codes. */
  readonly keymap = new Uint8Array(4 * 180);
  /** The radio chip's battery reading, and the level in tenths of a percent as the firmware knows it. */
  reading = 100;
  level = 0xffff;
  /** Turning the knob left and right, by layer, as the owner's firmware ships it. */
  readonly knob = [[0xaa, 0xa9], [0xaa, 0xa9], [0x06aa, 0x06a9], [0xaa, 0xa9]];
  readonly seen: number[][] = [];
  readonly screen = new FakeScreenMemory();
  readonly #ears = new Set<(report: Uint8Array) => void>();

  constructor() {
    this.setKey(0, 3, 0, 0x5221);
    this.setKey(2, 3, 0, 0x5223);
  }
  key(layer: number, row: number, col: number) {
    const at = layer * 180 + (row * 15 + col) * 2;
    return (this.keymap[at]! << 8) | this.keymap[at + 1]!;
  }
  setKey(layer: number, row: number, col: number, code: number) {
    this.keymap.set([code >> 8, code & 255], layer * 180 + (row * 15 + col) * 2);
  }

  async exchange(report: Uint8Array, isReply: (reply: Uint8Array) => boolean): Promise<Uint8Array | null> {
    if (report.length !== 32) throw new Error('wrong size');
    this.seen.push([...report]);
    if (this.silent) return null;
    const reply = this.answer(report.slice());
    return reply && isReply(reply) ? reply : null;
  }
  async send(report: Uint8Array): Promise<void> {
    if (report.length !== 32) throw new Error('wrong size');
    const reply = this.silent ? null : this.answer(report.slice());
    queueMicrotask(() => { if (reply) for (const hear of this.#ears) hear(reply); });
  }
  listen(hear: (report: Uint8Array) => void): () => void {
    this.#ears.add(hear);
    return () => this.#ears.delete(hear);
  }

  answer(r: Uint8Array): Uint8Array | null {
    const put = (at: number, ...bytes: number[]) => { r.set(bytes, at); return r; };
    const [layer, row, col] = [r[1]!, r[2]!, r[3]!];
    if (r[0] === 0x04) return put(4, this.key(layer, row, col) >> 8, this.key(layer, row, col) & 255);
    if (r[0] === 0x05) { if (!this.refuse) this.setKey(layer, row, col, (r[4]! << 8) | r[5]!); return r; }
    if (r[0] === 0x14) return put(4, this.knob[layer]![col]! >> 8, this.knob[layer]![col]! & 255);
    if (r[0] === 0x15) { this.knob[layer]![col] = (r[4]! << 8) | r[5]!; return r; }
    if (r[0] === 0x12) return put(4, ...this.keymap.subarray((r[1]! << 8) | r[2]!, ((r[1]! << 8) | r[2]!) + r[3]!));
    if (r[0] !== 0x07) return put(0, 0xff);
    if (r[1] === 0x10) return put(3, this.isBusy() ? 0xfe : 0);
    if (r[1] === 0x11) return this.screen.answer(r);
    if (r[1] !== 0x13) return put(0, 0xff);
    if (r[2] === 0x01) return put(24, 12, 0, 0, 0, 0xae, 0x02, 0);
    if (r[2] === 0x04) return put(8, 3, 0, 0, 0), put(28, this.presses & 255, this.presses >> 8);
    if (r[2] === 0x05) { this.presses = 0; return r; }
    if (r[2] === 0x02) {
      put(3, this.link[0]!); put(6, this.link[1]!);
      put(7, 4); put(12, 0x6c, 0x12); put(21, this.reading); put(26, 0xc4, 0x0f);
      return put(30, 2);
    }
    if (r[2] === 0x09) return put(4, 0x80, 0xee, 0x36, 0, ...[0, 8, 16, 24].map((s) => (this.token >>> s) & 255));
    if (r[2] === 0x0f) return put(7, this.level & 255, this.level >> 8), put(19, 0xff, 0xff);
    if (r[2] === 0x10) return this.profile(r, put);
    return put(0, 0xff);
  }

  private isBusy() { return this.busy > 0 && this.busy-- > 0; }
  private slot(n: number) { return this.block.subarray(2 + n * 27, 2 + (n + 1) * 27); }
  private seal(record: Uint8Array) { record[0] = 1; record[26] = crc8(record.subarray(1, 26)); }
  private activate(n: number) { this.block[1] = this.side === 2 ? (this.block[1]! & 15) | (n << 4) : (this.block[1]! & 0xf0) | n; }

  private profile(r: Uint8Array, put: (at: number, ...bytes: number[]) => Uint8Array): Uint8Array {
    if (r[3] === 7) return put(4, 8, 27, 9, 26, 0xa4, this.side, 0xbc, this.panel, 0);
    if (r[3] === 4) return put(31, 0), put(4, ...this.live);
    if (r[3] === 0) return put(5, 0, ...this.block.subarray(r[4]! * 26, r[4]! * 26 + 26));
    if (r[3] === 9) {
      if (this.refuse) return put(6, 1);
      if (this.isBusy()) return put(6, 3);
      const [field, value] = [r[4]!, r[5]!];
      const l = this.live;
      if (field <= 9) l[field + 1] = value;
      else if (field === 10) l[11] = (l[11]! & ~7) | value;
      else if (field === 11) l[11] = (l[11]! & ~0x18) | (value << 3);
      else if (field === 12) l[12] = (l[12]! & ~0x13) | (value === 4 ? 0x10 : value);
      else if (field === 13) l[12] = (l[12]! & ~0x0c) | [0, 4, 8][value]!;
      else if (field === 14) l[13] = value;
      else if (field === 16) l[11] = (l[11]! & ~0x60) | (value ? 0x20 : 0x40);
      else { l[12] = (l[12]! & ~0x60) | (value << 5); this.panel = value; }
      this.seal(l);
      return put(6, 0);
    }
    if (r[3] === 10) {
      const record = this.slot(r[4]!);
      if (record[0] !== 1) return put(5, 4);
      this.live.set(record.subarray(0, 14));
      this.live[1] = 0xbf;
      this.seal(this.live);
      this.activate(r[4]!);
      return put(5, 0);
    }
    if (r[3] !== 11) return put(0, 0xff);
    if (this.block[0] !== 0xa4) { this.block.fill(0); this.block[0] = 0xa4; this.block[1] = 0xff; }
    const op = r[4]!;
    if (op === 4) { this.live = LIVE.slice(); return put(31, 0); }
    let n = r[5]!;
    if (n === 0xff) n = [0, 1, 2, 3, 4, 5, 6].findIndex((i) => this.slot(i)[0] !== 1);
    if (n < 0) return put(31, 4);
    const record = this.slot(n);
    if (r[19] && record[26] !== r[20]) return put(31, 1);
    if (op === 1) {
      const name = record[0] === 1 ? record.slice(14, 26) : new Uint8Array(12);
      record.set(this.live);
      record.set(name, 14);
      record[1] = 0xff;
      this.seal(record);
      this.activate(n);
    } else if (op === 2) { record.set(r.subarray(7, 19), 14); this.seal(record); }
    else record.fill(0);
    return put(30, n, 0);
  }
}

/** Codes of the keys the tests press, at the places the owner's firmware has them. Mac side. */
export function fillKeymap(fake: FakeJackrabbit) {
  const base = [
    [0x29, 0xbe, 0xbd, 0xc1, 0x082c, 0x7e1a, 0x7e1b, 0xac, 0xae, 0xab, 0xa8, 0xaa, 0xa9, 0xae, 0xae],
    [0x35, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d, 0x2e, 0x2a, 0x4a],
    [0x2b, 0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30, 0x31, 0x4c],
    [0x39, 0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0, 0x28, 0x4d],
    [0xe1, 0, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38, 0xe5, 0x52, 0],
    [0xe0, 0xe2, 0xe3, 0, 0, 0, 0x2c, 0, 0, 0xe7, 0x5223, 0xe6, 0x50, 0x51, 0x4f],
  ];
  for (const layer of [0, 2]) base.forEach((row, r) => row.forEach((code, c) => fake.setKey(layer, r, c, code)));
  for (const layer of [1, 3]) for (const row of [0, 1]) for (let c = 1; c <= 12; c++) fake.setKey(layer, row, c, 0x39 + c);
  for (const layer of [1, 3]) fake.setKey(layer, 0, 0, 0x7c00);
}
