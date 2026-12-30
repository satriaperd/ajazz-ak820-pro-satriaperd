// Amplop untuk mengirim perintah lewat dongle 2.4G. Tanpa perangkat, supaya bisa dites.
// Aturannya dari firmware: bluetooth/raw81.h. Isi maksimal 26 byte, dan byte pertamanya selalu 0x07.
export const INNER = 26;
const REQUEST = 0xc6, RECEIPT = 0xc7;
/** Byte yang bisa disalahartikan modul radio pada firmware lama. */
const UNSAFE = new Set([0x5a, 0x5b, 0x5c, 0x61]);
export const STATUS = { ok: 0, badCrc: 1, forbidden: 2, stale: 3, busy: 4 };

export function crc16(bytes, crc = 0xffff) {
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc;
}

/** Paket 32 byte, atau null kalau nomor ini tidak bisa dipakai (coba nomor berikutnya). */
export function wrap(packet, session, seq) {
  if (packet[0] !== 0x07 || packet.subarray(INNER).some(Boolean)) throw new RangeError('Isi tidak muat lewat dongle');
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

/** Tanda terima dari keyboard, atau null kalau `got` bukan tanda terima yang utuh. */
export function receipt(got) {
  if (got.length < 11 || got[0] !== RECEIPT || crc16(got.subarray(0, 9)) !== ((got[9] << 8) | got[10])) return null;
  return { session: got[1], seq: (got[2] << 8) | got[3], status: got[4], last: (got[5] << 8) | got[6] };
}

/**
 * Satu sesi dengan keyboard lewat dongle. `write(bytes)` mengirim 32 byte, `read(ms)` memberi satu laporan atau
 * laporan kosong, `wait(ms)` menunggu. Semuanya langsung selesai (sinkron).
 */
export class DongleLink {
  #io; #session; #seq;
  constructor(io, random = Math.random) {
    this.#io = io;
    do this.#session = 1 + Math.floor(random() * 255); while (UNSAFE.has(this.#session));
    this.#seq = Math.floor(random() * 0x10000);
  }

  /** true = diterima, false = firmware menolak perintah ini. Melempar kalau keyboard tidak menjawab. */
  send(packet) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let frame;
      do { this.#seq = (this.#seq + 1) & 0xffff; frame = wrap(packet, this.#session, this.#seq); } while (!frame);
      this.#io.write(frame);
      const got = this.#receipt();
      if (got?.status === STATUS.ok) return true;
      if (got?.status === STATUS.forbidden) return false;
      if (got?.status === STATUS.stale) this.#seq = got.last;
      if (got?.status === STATUS.busy) this.#io.wait(1100); // sesi lama baru dilepas setelah 1 detik diam
    }
    throw new Error('keyboard tidak menjawab lewat dongle');
  }

  #receipt() {
    for (const end = Date.now() + 350; Date.now() < end;) {
      const got = receipt(Uint8Array.from(this.#io.read(Math.max(1, end - Date.now()))));
      if (got && got.session === this.#session && got.seq === this.#seq) return got;
    }
    return null;
  }
}
