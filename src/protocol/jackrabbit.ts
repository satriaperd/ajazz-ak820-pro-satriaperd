/**
 * Talks to the Jackrabbit firmware (jdlien/qmk_firmware, 0.7.0) over its raw HID channel.
 * Written from its protocol; docs/JACKRABBIT.md lists the commands used here.
 */
import { BANK, bankAt, type BoardMacro, buildBank, readBank } from './board-macros.ts';
import { KEYS } from './layout.ts';
import { BODY, buildOptions, type LightOptions, OPTIONS_AT, readOptions, sameOptions, withoutTabs } from './light-options.ts';
import type { Bytes } from './packets.ts';
import {
  crc32, FLASH, GIF_SLOTS, type Gif, gifHeader, headerAt, pictureAt, SECTOR, type StoredGif, STREAM_BYTES, streamInto,
} from './screen-memory.ts';

/** Every raw HID report is this long, in both directions. */
export const RAW_REPORT_SIZE = 32;

/** What this file needs from a USB connection. WebHID implements it in the app. */
export interface RawTransport {
  /** Sends one report and resolves to the first one `isReply` accepts, or null when time runs out. */
  exchange(report: Bytes, isReply: (reply: Uint8Array) => boolean, timeoutMs: number): Promise<Uint8Array | null>;
  /** Sends one report without waiting for an answer. */
  send(report: Bytes): Promise<void>;
  /** Hears every report that comes in until the returned function is called. */
  listen(hear: (report: Uint8Array) => void): () => void;
}

/** Another QMK firmware, or a Jackrabbit too old for these settings. */
export class NotJackrabbit extends Error {}

/**
 * Why a request failed, so the page can say something useful:
 * no answer, still busy, not allowed, the profile changed meanwhile, no free slot, a wrong checksum, stopped by the user.
 */
export type BoardProblem = 'silent' | 'busy' | 'refused' | 'changed' | 'full' | 'damaged' | 'stopped';

/** A request the keyboard didn't carry out. `detail` is for the console only. */
export class BoardError extends Error {
  readonly problem: BoardProblem;
  constructor(problem: BoardProblem, detail: string) {
    super(`Keyboard: ${problem} (${detail})`);
    this.name = 'BoardError';
    this.problem = problem;
  }
}

/** Field numbers of the firmware's "set one setting" command. */
const FIELDS = {
  lights: 1, effect: 2, hue: 3, saturation: 4, brightness: 5, speed: 6, screen: 7, locks: 8, charging: 9,
  clock: 10, music: 11, readout: 12, font: 13, power: 14, orientation: 15,
  /** Only in the firmware with our own home screen (firmware/theme). */
  date: 16,
} as const;
export type Field = keyof typeof FIELDS;
/** `date` is -1 when the firmware has no such setting; there the date is clock mode 3. */
export type Settings = Record<Field, number>;

/** Highest value of each setting; all start at 0 unless listed in MIN. */
const MAX: Settings = {
  lights: 1, effect: 22, hue: 255, saturation: 255, brightness: 255, speed: 255, screen: 100, locks: 100, charging: 100,
  clock: 5, music: 3, readout: 4, font: 2, power: 3, orientation: 2, date: 1,
};
/** Lowest value of the settings that don't start at 0. */
const MIN: Partial<Settings> = { effect: 1, readout: 1, orientation: 1 };

/** Whether a name, such as one written in the HTML, is a setting. */
export const isField = (name: string): name is Field => Object.hasOwn(FIELDS, name);

/** The effects of our own firmware, by the firmware's stable ids, in its menu order. */
export const EFFECTS = [1, 2, 3, 22, 4, 5, 6, 7, 8, 14, 9, 19, 21, 10, 15, 16, 17, 18, 20, 13, 11, 12] as const;
/** Two of them are now a choice of another one: Ripples of Splash, and Rainbow rain of Rain. Only older versions list them. */
export const MERGED: ReadonlySet<number> = new Set([18, 11]);
/** What 0.7.0 has, and ours had before it could say which. */
export const FIRST_EFFECTS: readonly number[] = [1, 2, 4, 5, 6, 9, 10, 13, 11, 12];

/** VIA's "set a value" command; the byte after it says which part of the firmware it is for. */
const SET = 0x07;
/** The parts: the clock, the counters and profiles, and in screen-memory.ts the screen's memory (FLASH). */
const CLOCK = 0x10;
/** Commands of the screen memory, and the status that means "ask again for the rest". */
const [ERASE, WRITE_BEGIN, WRITE_DATA, WRITE_END, CRC, UNLOCK, CRC_NEXT, ERASE_BLOCK, GIF_INFO, PROGRESS, MACRO_INFO, MACRO_READ, EFFECT_LIST, LIGHT_OPTIONS] = [2, 3, 4, 5, 6, 8, 9, 11, 12, 13, 14, 15, 16, 17] as const;
const MORE = 4;
/** Asking again is the pause: an answer takes a few milliseconds, and browsers slow timers of hidden pages down. */
const FLASH_TRIES = 1500;
const HEALTH = 0x13;
// Settings and profiles are a group of commands inside HEALTH.
const PROFILES = 0x10;
/** VIA's own commands for the key map. */
const GET_KEY = 0x04;
const SET_KEY = 0x05;
const GET_KEYMAP = 0x12;
const GET_KNOB = 0x14;
const SET_KNOB = 0x15;
/** The first byte of an answer to a command the firmware doesn't know. */
const UNHANDLED = 0xff;

/** How long to wait for an answer, and how often and how far apart to ask again while the keyboard is busy. */
const REPLY_MS = 700;
const BUSY_PAUSE_MS = 120;
const BUSY_TRIES = 12;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Numbers inside a report: 16 and 32 bits are read low byte first, memory addresses are written high byte first. */
const u16 = (d: Uint8Array, at: number) => d[at]! | (d[at + 1]! << 8);
const u32 = (d: Uint8Array, at: number) => (u16(d, at) | (u16(d, at + 2) << 16)) >>> 0;
const u24 = (n: number) => [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
/** The firmware sends all ones for "I don't know". */
const known = (value: number) => (value === 0xffff ? null : value);

/* Profiles: a block of 218 bytes with a magic byte, the active slots and eight 27-byte records. */

/** Sizes in bytes; a block is read PAGE bytes at a time. */
const RECORD = 27;
const BLOCK = 218;
const PAGE = 26;
const BLOCK_MAGIC = 0xa4;
/** How many profiles the keyboard keeps, and how long a name may be. */
export const PROFILE_SLOTS = 7;
export const PROFILE_NAME = 12;
/** Instead of a slot number: "any free one". */
const FIRST_FREE = 0xff;

/** A set of settings saved in the keyboard. */
export interface Profile {
  slot: number;
  /** Empty when the user never named it. */
  name: string;
  active: boolean;
  /** Sent back with changes, so the keyboard refuses if the slot was reused since. */
  crc: number;
}

/** The checksum of a settings record (polynomial 0x07, starting at 0xff). */
export function crc8(bytes: Uint8Array): number {
  let crc = 0xff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x80 ? (crc << 1) ^ 0x07 : crc << 1) & 0xff;
  }
  return crc;
}

/** Whether a record has the known version and an intact checksum. */
const recordOk = (record: Uint8Array) => record[0] === 0x01 && crc8(record.subarray(1, 26)) === record[26];

/** `panel` is the orientation in use, for a record that only says "the build's own". */
export function parseSettings(record: Uint8Array, panel: number): Settings {
  if (!recordOk(record)) throw new BoardError('refused', 'settings record is damaged');
  const view = record[12]!;
  return {
    lights: record[2]!, effect: record[3]!, hue: record[4]!, saturation: record[5]!, brightness: record[6]!, speed: record[7]!,
    screen: record[8]!, locks: record[9]!, charging: record[10]!,
    clock: record[11]! & 7, music: (record[11]! >> 3) & 3,
    date: record[11]! & 0x20 ? 1 : record[11]! & 0x40 ? 0 : -1,
    readout: view & 0x10 ? 4 : view & 3,
    font: view & 0x04 ? 1 : view & 0x08 ? 2 : 0,
    power: record[13]!,
    orientation: (view >> 5) & 3 || panel,
  };
}

/** `side` is 1 for Windows and 2 for Mac: each remembers its own active profile. */
export function parseProfiles(block: Uint8Array, side: number): Profile[] {
  if (block[0] !== BLOCK_MAGIC) return [];
  const active = side === 2 ? block[1]! >> 4 : block[1]! & 15;
  const found: Profile[] = [];
  for (let slot = 0; slot < PROFILE_SLOTS; slot++) {
    const record = block.subarray(2 + slot * RECORD, 2 + (slot + 1) * RECORD);
    if (!recordOk(record)) continue;
    const text = record.subarray(14, 14 + PROFILE_NAME);
    const end = text.indexOf(0);
    found.push({
      slot,
      name: String.fromCharCode(...(end < 0 ? text : text.subarray(0, end))).trim(),
      active: slot === active,
      crc: record[26]!,
    });
  }
  return found;
}

/** The keyboard's font only has printable ASCII. */
export const cleanName = (name: string) => name.replace(/[^\x20-\x7e]/g, '').trim().slice(0, PROFILE_NAME);

/* Facts about the keyboard */

/** Every released build carries a random token; this maps it back to its release. */
const RELEASES: Record<number, [version: string, panel: 'daily' | 'fpb']> = {
  0x441616c4: ['0.2.0', 'daily'], 0x26393c59: ['0.2.0', 'fpb'],
  0x7b83a0dc: ['0.3.0', 'daily'], 0x0beb195c: ['0.3.0', 'fpb'],
  0x09c4964a: ['0.3.1', 'daily'], 0x64eafd40: ['0.3.1', 'fpb'],
  0x1bf1cfeb: ['0.4.0', 'daily'], 0xbbc59c82: ['0.4.0', 'fpb'],
  0x8c6de7d9: ['0.5.0', 'daily'], 0x15023c4d: ['0.5.0', 'fpb'],
  0xd9f6c353: ['0.6.0', 'daily'], 0x3f74b1d3: ['0.6.0', 'fpb'],
  0xc444ffde: ['0.7.0', 'daily'], 0x45d6b4b7: ['0.7.0', 'fpb'],
};

/** Where the keyboard gets its power, in the firmware's own order. */
export type Supply = 'unknown' | 'battery' | 'charging' | 'full' | 'usb';
const SUPPLIES: Supply[] = ['unknown', 'battery', 'charging', 'full', 'usb'];

/** The battery as the keyboard measures it. */
export interface Battery {
  supply: Supply;
  /** Percent, or null while the keyboard can't tell (usually while charging). */
  level: number | null;
  /** An estimate by the firmware. At the top it only means "at least". */
  packMv: number | null;
  minutesLeft: number | null;
  /** The radio chip's own reading of the battery's voltage, 0 to 100, where it stays from about half full on. */
  reading: number | null;
  /** Since the keyboard started. It forgets the level of a charging battery then. */
  uptimeMs: number;
}

/** Why the keyboard last restarted. */
export type ResetCause = 'power' | 'external' | 'brownout' | 'watchdog' | 'software' | 'unknown';

/** Everything the "Specifications" window shows. */
export interface BoardInfo {
  version: string | null;
  panel: 'daily' | 'fpb' | null;
  build: string;
  uptimeMs: number;
  scanRate: number;
  watchdogResets: number;
  lastReset: ResetCause;
  system: 'windows' | 'mac' | null;
  screenFlash: { id: string; megabytes: number };
  supplyMv: number;
  battery: Battery;
}

/** Puts the battery together from three answers: connection, power and vitals. */
export function parseBattery(conn: Uint8Array, power: Uint8Array, vitals: Uint8Array): Battery {
  const level = known(u16(power, 7));
  return {
    supply: SUPPLIES[conn[30]!] ?? 'unknown',
    level: level === null ? null : level / 10,
    packMv: u16(conn, 26) || null,
    minutesLeft: known(u16(power, 19)),
    reading: conn[21]! <= 100 ? conn[21]! : null,
    uptimeMs: u32(vitals, 4),
  };
}

/** Several bits can be set at once; a power-up also sets the weaker ones. */
export function resetCause(bits: number): ResetCause {
  if (bits & 0x10) return 'power';
  if (bits & 0x02) return 'watchdog';
  if (bits & 0x04) return 'brownout';
  if (bits & 0x01) return 'software';
  return bits & 0x08 ? 'external' : 'unknown';
}

/** How the keyboard is connected to whatever it types on. */
export interface Link {
  /** The position of the switch on the keyboard. It can't tell Bluetooth and the dongle apart. */
  via: 'usb' | 'wireless';
  state: 'idle' | 'linking' | 'pairing' | 'linked' | 'rejected';
}
/** The states of the wireless link, by the number the firmware sends. */
const LINK_STATES: Link['state'][] = ['idle', 'linking', 'pairing', 'linked', 'rejected'];

/** The counters behind the keyboard's own Health page. */
/** The counters on the diagnostics page. */
export interface Health {
  keyPresses: number;
  /** The longest the keyboard was too busy to look at its keys, and how often that took 25 ms or more. */
  longestPauseMs: number;
  longPauses: number;
  scanRate: number;
  watchdogResets: number;
  uptimeMs: number;
}

/* The key matrix, for finding out which key sends what. */

/** Size of the grid the keys are wired in. Not every place has a key. */
export const MATRIX_COLS = 15;
const MATRIX_ROWS = 6;
/** Pressing the knob is a key too, but it isn't in the list of keys. */
export const KNOB = -1;
/** Columns of the keys in each row, left to right, as KEYS lists them. */
const COLUMNS = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14],
  [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], [0, 1, 2, 6, 9, 10, 11, 12, 13, 14],
] as const;
/** Place in the matrix (row × 15 + column) of every key, by its index. */
export const MATRIX: ReadonlyMap<number, number> = new Map([
  ...COLUMNS.flatMap((cols, row) => cols.map((col) => row * MATRIX_COLS + col)).map((at, i) => [KEYS[i]!.index, at] as const),
  [KNOB, 14],
]);

/** What the keys do on one side of the Win/Mac switch. */
export interface Keymap {
  /** Key codes of the side in use (Windows or Mac), by place in the matrix. */
  base: number[];
  /** The same with Fn held. */
  fn: number[];
}

/** What every key and the knob do, on each of the four layers: Windows, Windows with Fn, Mac, Mac with Fn. */
export interface Wiring {
  /** Key codes by layer, then by place in the matrix. */
  layers: number[][];
  /** Turning the knob, by layer. */
  knob: { left: number; right: number }[];
}
/** How many layers a Wiring has. */
export const LAYERS = 4;
/** One key, or one direction of the knob, that gets a new code on one layer. */
export interface KeyChange {
  layer: number;
  /** A place in the matrix, or a direction of the knob. */
  at: number | 'left' | 'right';
  code: number;
}
/** The code stored for a key or a direction of the knob. */
export const codeAt = (wiring: Wiring, layer: number, at: KeyChange['at']): number =>
  typeof at === 'number' ? wiring.layers[layer]![at]! : wiring.knob[layer]![at];

/** QMK's key code for restarting into install (bootloader) mode. */
const INSTALL_MODE = 0x7c00;
/** Fn and the way into install mode: without them the keyboard's menu or its recovery would be out of reach. */
export const isLockedCode = (code: number) => isFnCode(code) || code === INSTALL_MODE;

/* Caps Lock: Jackrabbit ships it as a second Fn key. */

/** What Caps Lock does: lock capitals, act as Fn, or something the user chose elsewhere. */
export type CapsRole = 'caps' | 'fn' | 'other';
/** Caps Lock is the first key of the fourth row; the other number is the code of a normal Caps Lock. */
const CAPS_ROW = 3;
const CAPS_KEY = 0x0039;
/** Base layer, then the Fn layer it opens, for Windows and Mac. */
const LAYER_PAIRS = [[0, 1], [2, 3]] as const;
/** QMK's code for "open this layer while held", which is what Fn is. */
const momentary = (layer: number) => 0x5220 | layer;
/** Caps Lock's place in the matrix. */
export const CAPS_LOCK = CAPS_ROW * MATRIX_COLS;
/** 'other' when the two systems differ or someone mapped the key to something else. */
export function capsRoleOf(codeOn: (layer: number) => number): CapsRole {
  const roles = LAYER_PAIRS.map(([base, fn]): CapsRole => {
    const code = codeOn(base);
    return code === CAPS_KEY ? 'caps' : code === momentary(fn) ? 'fn' : 'other';
  });
  return roles[0] === roles[1] ? roles[0]! : 'other';
}
/** Whether a key code opens another layer while held, as Fn does. */
export const isFnCode = (code: number) => code >= 0x5220 && code < 0x5240;

/**
 * A connected keyboard with Jackrabbit or our own firmware.
 * Requests run one after another (see #exclusive), so pages can call these methods without waiting for each other.
 */
export class Jackrabbit {
  readonly #transport: RawTransport;
  #queue: Promise<unknown> = Promise.resolve();
  /** The screen orientation in use, for records that only say "the build's own". */
  #panel = 1;
  /** Which profile set the Win/Mac switch selects: 1 Windows, 2 Mac, 0 not read yet. */
  #side = 0;

  private constructor(transport: RawTransport) {
    this.#transport = transport;
  }

  /** The Win/Mac switch as of the last look. */
  get system(): 'windows' | 'mac' | null {
    return this.#side === 1 ? 'windows' : this.#side === 2 ? 'mac' : null;
  }

  /** Makes sure the firmware on the other end is one this file knows before anything is changed. */
  static async open(transport: RawTransport): Promise<Jackrabbit> {
    const board = new Jackrabbit(transport);
    await board.#exclusive(async () => {
      const question = [SET, HEALTH, PROFILES, 7];
      const shape = (await board.#ask(question)) ?? (await board.#ask(question));
      if (!shape) throw new BoardError('silent', 'no answer to the first question');
      // Bits 3-5 announce the commands for single settings and profiles (0.7.0 and later).
      if (shape[8] !== BLOCK_MAGIC || shape[5] !== RECORD || (shape[10]! & 0x38) !== 0x38) {
        throw new NotJackrabbit();
      }
      board.#remember(shape);
    });
    return board;
  }

  /** The settings in use right now, saved in a profile or not. */
  settings(): Promise<Settings> {
    return this.#exclusive(async () => {
      this.#remember(await this.#need([SET, HEALTH, PROFILES, 7]));
      // The 1 asks for a look only, so an edit open on the keyboard's own menu is left alone.
      const live = await this.#need([SET, HEALTH, PROFILES, 4, 1]);
      return parseSettings(live.subarray(4, 4 + RECORD), this.#panel);
    });
  }

  /** Changes one setting; the keyboard stores it by itself shortly after. */
  set(field: Field, value: number): Promise<void> {
    if (!Number.isInteger(value) || value < (MIN[field] ?? 0) || value > MAX[field]) {
      return Promise.reject(new RangeError(`${field} can't be ${value}`));
    }
    return this.#exclusive(async () => {
      await this.#untilReady(async () => (await this.#need([SET, HEALTH, PROFILES, 9, FIELDS[field], value]))[6]!, field);
    });
  }

  /** The saved profiles, in the order of their slots. */
  profiles(): Promise<Profile[]> {
    return this.#exclusive(async () => {
      this.#remember(await this.#need([SET, HEALTH, PROFILES, 7]));
      const block = new Uint8Array(BLOCK);
      for (let page = 0; page * PAGE < BLOCK; page++) {
        const reply = await this.#need([SET, HEALTH, PROFILES, 0, page]);
        const at = page * PAGE;
        block.set(reply.subarray(6, 6 + Math.min(PAGE, BLOCK - at)), at);
      }
      return parseProfiles(block, this.#side);
    });
  }

  /** Makes a saved profile the one in use. */
  loadProfile({ slot }: Profile): Promise<void> {
    return this.#exclusive(async () => {
      await this.#untilReady(async () => (await this.#need([SET, HEALTH, PROFILES, 10, slot, this.#side]))[5]!, 'load');
    });
  }

  /** Stores the current settings in the first free slot. */
  async addProfile(name: string): Promise<void> {
    await this.#exclusive(async () => {
      const slot = await this.#writeProfile(1, FIRST_FREE, '', null);
      if (cleanName(name)) await this.#writeProfile(2, slot, name, null);
    });
  }
  /** Puts the settings in use into an existing profile. */
  async overwriteProfile(profile: Profile): Promise<void> {
    await this.#exclusive(() => this.#writeProfile(1, profile.slot, '', profile.crc));
  }
  async renameProfile(profile: Profile, name: string): Promise<void> {
    await this.#exclusive(() => this.#writeProfile(2, profile.slot, name, profile.crc));
  }
  async deleteProfile(profile: Profile): Promise<void> {
    await this.#exclusive(() => this.#writeProfile(3, profile.slot, '', profile.crc));
  }
  /** The firmware's own defaults. Profiles stay. */
  async resetSettings(): Promise<void> {
    await this.#exclusive(() => this.#writeProfile(4, 0, '', null));
  }

  /** `now` is read right before the time is sent, so queueing does not add drift. */
  syncClock(now: () => Date = () => new Date()): Promise<Date> {
    return this.#exclusive(async () => {
      let sent = now();
      await this.#untilReady(async () => {
        sent = now();
        const ms = sent.getMilliseconds();
        const reply = await this.#need([
          SET, CLOCK, 0x03, sent.getFullYear() - 2000, sent.getMonth() + 1, sent.getDate(), sent.getDay(),
          sent.getHours(), sent.getMinutes(), sent.getSeconds(), ms & 0xff, ms >> 8, 0,
          0xff, 0x7f, // This host doesn't know how far its USB timing drifts.
        ]);
        // 0 stepped and 1 slewing both mean accepted; 0xFE asks for another try.
        return reply[3]! <= 1 ? 0 : reply[3] === 0xfe ? 3 : 4;
      }, 'clock');
      return sent;
    });
  }

  /** Charge, voltage and power source. */
  battery(): Promise<Battery> {
    return this.#exclusive(async () =>
      parseBattery(await this.#need([SET, HEALTH, 0x02]), await this.#need([SET, HEALTH, 0x0f]), await this.#need([SET, HEALTH, 0x09])));
  }

  /** Cable or wireless, and how the wireless link is doing. */
  link(): Promise<Link> {
    return this.#exclusive(async () => {
      const conn = await this.#need([SET, HEALTH, 0x02]);
      return { via: conn[6]! & 4 ? 'usb' : 'wireless', state: LINK_STATES[conn[3]!] ?? 'idle' };
    });
  }

  /** The counters, from two pages of the health report and the vitals. */
  health(): Promise<Health> {
    return this.#exclusive(async () => {
      const [first, second] = [await this.#need([SET, HEALTH, 0x01]), await this.#need([SET, HEALTH, 0x04])];
      const vitals = await this.#need([SET, HEALTH, 0x09]);
      return {
        keyPresses: u16(second, 28), longPauses: u32(second, 8),
        longestPauseMs: u32(first, 24), scanRate: u16(first, 28), watchdogResets: first[30]!, uptimeMs: u32(vitals, 4),
      };
    });
  }
  /** Clears the counters; restarts after a hang stay, since they describe the last start. */
  resetHealth(): Promise<void> {
    return this.#exclusive(async () => {
      await this.#need([SET, HEALTH, 0x05]);
    });
  }
  /** Presses of any key since the counters were cleared, wrapping at 65536. */
  keyPresses(): Promise<number> {
    return this.#exclusive(async () => u16(await this.#need([SET, HEALTH, 0x04]), 28));
  }

  /** What the keys do on the side the Win/Mac switch is on. The key test compares presses with this. */
  keymap(): Promise<Keymap> {
    return this.#exclusive(async () => {
      this.#remember(await this.#need([SET, HEALTH, PROFILES, 7]));
      const [base, fn] = LAYER_PAIRS[this.#side === 2 ? 1 : 0];
      return { base: await this.#layer(base), fn: await this.#layer(fn) };
    });
  }

  /** Every key on every layer, and the knob. The "Key functions" page works on this. */
  wiring(): Promise<Wiring> {
    return this.#exclusive(async () => {
      this.#remember(await this.#need([SET, HEALTH, PROFILES, 7]));
      const wiring: Wiring = { layers: [], knob: [] };
      for (let layer = 0; layer < LAYERS; layer++) {
        wiring.layers.push(await this.#layer(layer));
        wiring.knob.push({ left: await this.#read(layer, 'left'), right: await this.#read(layer, 'right') });
      }
      return wiring;
    });
  }

  /** Stores new functions one by one and reads each back. The keyboard keeps them without power. */
  changeKeys(changes: readonly KeyChange[]): Promise<void> {
    for (const { layer, at, code } of changes) {
      const known = typeof at !== 'number' || (Number.isInteger(at) && at >= 0 && at < MATRIX_ROWS * MATRIX_COLS);
      if (!known || !Number.isInteger(layer) || layer < 0 || layer >= LAYERS || !Number.isInteger(code) || code < 0 || code > 0xffff) {
        return Promise.reject(new RangeError(`can't put ${code} at ${layer}, ${at}`));
      }
    }
    return this.#exclusive(async () => {
      // Look at all of them first, so a refusal leaves nothing half done.
      for (const { layer, at } of changes) {
        if (isLockedCode(await this.#read(layer, at))) throw new BoardError('refused', `key ${at} on layer ${layer} is locked`);
      }
      for (const { layer, at, code } of changes) {
        const where = this.#place(layer, at);
        await this.#need([typeof at === 'number' ? SET_KEY : SET_KNOB, ...where, code >> 8, code & 0xff]);
        if ((await this.#read(layer, at)) !== code) throw new BoardError('refused', `key ${at} on layer ${layer}`);
      }
    });
  }

  /** How the firmware names a key (layer, row, column) or a direction of the knob (layer, knob 0, direction). */
  #place(layer: number, at: KeyChange['at']): [number, number, number] {
    return typeof at === 'number' ? [layer, Math.floor(at / MATRIX_COLS), at % MATRIX_COLS] : [layer, 0, at === 'right' ? 1 : 0];
  }
  /** The code one key or knob direction has now. */
  async #read(layer: number, at: KeyChange['at']): Promise<number> {
    const reply = await this.#need([typeof at === 'number' ? GET_KEY : GET_KNOB, ...this.#place(layer, at)]);
    return (reply[4]! << 8) | reply[5]!;
  }

  /** A whole layer at once, 28 bytes per answer, which is far quicker than key by key. */
  async #layer(layer: number): Promise<number[]> {
    const size = MATRIX_ROWS * MATRIX_COLS * 2;
    const bytes = new Uint8Array(size);
    for (let at = 0; at < size; at += 28) {
      const count = Math.min(28, size - at);
      const from = layer * size + at;
      const reply = await this.#need([GET_KEYMAP, from >> 8, from & 0xff, count]);
      bytes.set(reply.subarray(4, 4 + count), at);
    }
    return Array.from({ length: size / 2 }, (_, i) => (bytes[i * 2]! << 8) | bytes[i * 2 + 1]!);
  }

  /** Asks for everything the "Specifications" window shows. */
  info(): Promise<BoardInfo> {
    return this.#exclusive(async () => {
      const health = await this.#need([SET, HEALTH, 0x01]);
      const conn = await this.#need([SET, HEALTH, 0x02]);
      const vitals = await this.#need([SET, HEALTH, 0x09]);
      const power = await this.#need([SET, HEALTH, 0x0f]);
      this.#remember(await this.#need([SET, HEALTH, PROFILES, 7]));
      const flash = await this.#untilFlashIdle();
      const token = u32(vitals, 8);
      const [version, panel] = RELEASES[token] ?? [null, null];
      return {
        version, panel,
        build: token.toString(16).padStart(8, '0'),
        uptimeMs: u32(vitals, 4),
        scanRate: u16(health, 28),
        watchdogResets: health[30]!,
        lastReset: resetCause(conn[7]!),
        system: this.system,
        screenFlash: {
          id: [...flash.subarray(4, 7)].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' '),
          megabytes: 2 ** (flash[6]! - 20),
        },
        supplyMv: u16(conn, 12),
        battery: parseBattery(conn, power, vitals),
      };
    });
  }

  /** What Caps Lock does now. */
  capsRole(): Promise<CapsRole> {
    return this.#exclusive(async () => {
      const codes = new Map<number, number>();
      for (const [base] of LAYER_PAIRS) codes.set(base, await this.#key(base));
      return capsRoleOf((layer) => codes.get(layer)!);
    });
  }

  /** Changes Caps Lock on both sides of the Win/Mac switch, and reads each back. */
  setCapsRole(role: 'caps' | 'fn'): Promise<void> {
    return this.#exclusive(async () => {
      for (const [base, fn] of LAYER_PAIRS) {
        const code = role === 'caps' ? CAPS_KEY : momentary(fn);
        await this.#need([SET_KEY, base, CAPS_ROW, 0, code >> 8, code & 0xff]);
        if ((await this.#key(base)) !== code) throw new BoardError('refused', `Caps Lock on layer ${base}`);
      }
    });
  }

  /** The code Caps Lock has on a layer. */
  async #key(layer: number): Promise<number> {
    const reply = await this.#need([GET_KEY, layer, CAPS_ROW, 0]);
    return (reply[4]! << 8) | reply[5]!;
  }

  /** What each slot holds, or null when the firmware has no GIFs. */
  gifs(): Promise<(StoredGif | null)[] | null> {
    return this.#exclusive(async () => {
      for (let i = 0; i < FLASH_TRIES; i++) {
        const reply = (await this.#ask([SET, FLASH, GIF_INFO])) ?? (await this.#ask([SET, FLASH, GIF_INFO]));
        if (!reply) throw new BoardError('silent', 'GIFs');
        if (reply[0] === UNHANDLED) return null;
        if (reply[3] === 0) {
          return Array.from({ length: GIF_SLOTS }, (_, slot) => {
            const at = 8 + slot * 5;
            return reply[at] ? { frames: reply[at], id: u32(reply, at + 1) } : null;
          });
        }
      }
      throw new BoardError('busy', 'GIFs');
    });
  }

  /**
   * Replaces what a slot holds; null empties it. The slot counts as empty from the first step until everything
   * arrived and was checked, so an interrupted save never leaves a broken GIF behind.
   */
  saveGif(slot: number, gif: Gif | null, onProgress: (done: number, total: number) => void = () => {}, stop?: AbortSignal): Promise<number | null> {
    if (!Number.isInteger(slot) || slot < 0 || slot >= GIF_SLOTS) return Promise.reject(new RangeError(`no slot ${slot}`));
    const header = gif && gifHeader(gif);
    return this.#exclusive(async () => {
      // Also takes the keyboard back to its home screen if a GIF is playing.
      await this.#flash([UNLOCK, 1], 'unlock');
      // The keyboard shows how far it is. Firmware without that screen refuses the report, which changes nothing.
      let told = -1;
      const show = async (percent: number) => {
        if (percent !== told) await this.#ask([SET, FLASH, PROGRESS, (told = percent), slot]);
      };
      try {
        if (gif) await show(0);
        await this.#flash([ERASE, ...u24(headerAt(slot))], 'erase');
        if (!gif || !header) return null;
        for (const [i, picture] of gif.pictures.entries()) {
          if (stop?.aborted) throw new BoardError('stopped', `at picture ${i}`);
          await this.#fill(pictureAt(slot, i), picture, async (part) => {
            onProgress(i + part, gif.pictures.length);
            await show(Math.min(99, Math.floor(((i + part) / gif.pictures.length) * 100)));
          });
        }
        if (stop?.aborted) throw new BoardError('stopped', 'before the end');
        await this.#write(headerAt(slot), header.bytes);
        if ((await this.#crc(headerAt(slot), header.bytes.length)) !== crc32(header.bytes)) throw new BoardError('damaged', 'header');
        await show(100);
        return header.id;
      } finally {
        await this.#flash([UNLOCK, 0], 'lock').catch(() => {});
      }
    });
  }

  /** The effects this firmware has. */
  effects(): Promise<readonly number[]> {
    return this.#exclusive(async () => {
      const reply = (await this.#ask([SET, FLASH, EFFECT_LIST])) ?? (await this.#ask([SET, FLASH, EFFECT_LIST]));
      if (!reply) throw new BoardError('silent', 'effects');
      return reply[0] === UNHANDLED ? FIRST_EFFECTS : [...reply.subarray(5, 5 + reply[4]!)];
    });
  }

  /** What is chosen for single effects, or null when the firmware has no such choices. */
  lightOptions(): Promise<LightOptions | null> {
    return this.#exclusive(() => this.#lightOptions());
  }

  /** Replaces them all. Cut short, the keyboard goes back to its defaults until they are saved again. */
  saveLightOptions(options: LightOptions): Promise<void> {
    return this.#exclusive(async () => {
      if (!(await this.#lightOptions())) throw new BoardError('refused', 'no light options in this firmware');
      const bytes = buildOptions(options);
      await this.#flash([UNLOCK, 1], 'unlock');
      try {
        await this.#flash([ERASE, ...u24(OPTIONS_AT)], 'erase');
        await this.#write(OPTIONS_AT, bytes);
        if ((await this.#crc(OPTIONS_AT, bytes.length)) !== crc32(bytes)) throw new BoardError('damaged', 'light options');
      } finally {
        await this.#flash([UNLOCK, 0], 'lock').catch(() => {});
      }
      const now = await this.#lightOptions();
      if (!now || !sameOptions(now, options)) throw new BoardError('damaged', 'the keyboard still uses other light options');
    });
  }

  /** Reads and checks the record of light options, once more if it arrived damaged. */
  async #lightOptions(): Promise<LightOptions | null> {
    // An answer that belongs to another program's question would hardly be a set of options.
    for (let tries = 0; tries < 2; tries++) {
      const body = new Uint8Array(Math.ceil(BODY / STREAM_BYTES) * STREAM_BYTES);
      for (let at = 0; at < body.length; at += STREAM_BYTES) {
        const question = [SET, FLASH, LIGHT_OPTIONS, at];
        if (at === 0) {
          const first = (await this.#ask(question)) ?? (await this.#ask(question));
          if (!first) throw new BoardError('silent', 'light options');
          if (first[0] === UNHANDLED) return null;
        }
        body.set((await this.#flash(question.slice(2), 'light options')).subarray(4, 4 + STREAM_BYTES), at);
      }
      const options = readOptions(body);
      if (options) return options;
      if (withoutTabs(body)) return null;
    }
    throw new BoardError('damaged', 'light options');
  }

  /** The macros in the keyboard, or null when the firmware has none. */
  macros(): Promise<BoardMacro[] | null> {
    return this.#exclusive(async () => {
      const info = await this.#macroInfo();
      if (!info) return null;
      if (info.bank === null) return [];
      const bytes = new Uint8Array(Math.ceil((info.length + 4) / STREAM_BYTES) * STREAM_BYTES);
      // An answer that belongs to another program's question would show in the checksum.
      for (let tries = 0; tries < 2; tries++) {
        for (let at = 0; at < bytes.length; at += STREAM_BYTES) {
          bytes.set((await this.#flash([MACRO_READ, at >> 8, at & 0xff], 'macros')).subarray(4, 4 + STREAM_BYTES), at);
        }
        const macros = readBank(bytes);
        if (macros) return macros;
      }
      throw new BoardError('damaged', 'macros');
    });
  }

  /** Replaces them all. They go into the bank not in use, so until everything arrived the old ones stay. */
  saveMacros(macros: readonly BoardMacro[]): Promise<void> {
    return this.#exclusive(async () => {
      const info = await this.#macroInfo();
      if (!info) throw new BoardError('refused', 'no macros in this firmware');
      const seq = (info.seq + 1) >>> 0;
      const bytes = buildBank(macros, seq);
      const to = bankAt(info.bank === 0 ? 1 : 0);
      await this.#flash([UNLOCK, 1], 'unlock');
      try {
        for (let at = 0; at < BANK; at += SECTOR) await this.#flash([ERASE, ...u24(to + at)], 'erase');
        await this.#write(to, bytes);
        if ((await this.#crc(to, bytes.length)) !== crc32(bytes)) throw new BoardError('damaged', 'macros');
      } finally {
        await this.#flash([UNLOCK, 0], 'lock').catch(() => {});
      }
      const now = await this.#macroInfo();
      if (now?.seq !== seq) throw new BoardError('damaged', 'the keyboard still uses the old macros');
    });
  }

  /** Which macro bank is in use, how often macros were saved, and how long they are. Null: this firmware has no macros. */
  async #macroInfo(): Promise<{ bank: number | null; seq: number; length: number } | null> {
    for (let i = 0; i < FLASH_TRIES; i++) {
      const reply = (await this.#ask([SET, FLASH, MACRO_INFO])) ?? (await this.#ask([SET, FLASH, MACRO_INFO]));
      if (!reply) throw new BoardError('silent', 'macros');
      if (reply[0] === UNHANDLED) return null;
      if (reply[3] === 0) return { bank: reply[6]! > 1 ? null : reply[6]!, seq: u32(reply, 8), length: u16(reply, 12) };
    }
    throw new BoardError('busy', 'macros');
  }

  /** One picture: erase, write, compare. A second try erases in the small steps every such chip knows. */
  async #fill(address: number, picture: Bytes, onPart: (part: number) => Promise<void>) {
    const want = crc32(picture);
    for (const big of [true, false]) {
      if (big) await this.#flash([ERASE_BLOCK, ...u24(address)], 'erase');
      else for (let at = 0; at < picture.length; at += SECTOR) await this.#flash([ERASE, ...u24(address + at)], 'erase');
      await this.#write(address, picture, onPart);
      if ((await this.#crc(address, picture.length)) === want) return;
    }
    throw new BoardError('damaged', `picture at ${address.toString(16)}`);
  }

  /** Writes any number of bytes: whole packets as a stream, then the few left over. */
  async #write(address: number, bytes: Uint8Array, onPart: (part: number) => Promise<void> = async () => {}) {
    const whole = bytes.length - (bytes.length % STREAM_BYTES);
    // A quarter at a time, so progress and a pulled cable show soon.
    const step = Math.ceil(whole / STREAM_BYTES / 4) * STREAM_BYTES;
    await this.#flash([WRITE_BEGIN, ...u24(address)], 'write');
    let from = 0;
    while (from < whole) {
      const to = Math.min(whole, from + step);
      const problem = await streamInto(this.#transport, bytes.subarray(from, to), (from / STREAM_BYTES) & 0xff);
      if (problem) throw new BoardError(problem, 'pictures');
      from = to;
      await onPart(from / bytes.length);
    }
    const rest = bytes.subarray(whole);
    // Repeating a lost answer here could write the end twice; the comparison afterwards would notice.
    if (rest.length) await this.#flash([WRITE_DATA, rest.length, ...rest], 'write');
    await this.#flash([WRITE_END], 'write');
  }

  /** Lets the keyboard work out the checksum of what is really in its memory. Long pieces take several questions. */
  async #crc(address: number, length: number): Promise<number> {
    let reply = await this.#flash([CRC, ...u24(address), ...u24(length)], 'compare');
    while (reply[3] === MORE) reply = await this.#flash([CRC_NEXT], 'compare');
    return ((reply[4]! << 24) | (reply[5]! << 16) | (reply[6]! << 8) | reply[7]!) >>> 0;
  }

  /** One screen memory command, repeated while the chip works on the last one. */
  async #flash(command: number[], what: string): Promise<Uint8Array> {
    for (let i = 0; i < FLASH_TRIES; i++) {
      const reply = await this.#need([SET, FLASH, ...command]);
      if (reply[3] === 0 || reply[3] === MORE) return reply;
      if (reply[3] !== 1) throw new BoardError('refused', `${what}, status ${reply[3]}`);
    }
    throw new BoardError('busy', what);
  }

  /** Waits for the screen's memory to finish its last job. */
  async #untilFlashIdle(): Promise<Uint8Array> {
    let reply = await this.#need([SET, FLASH, 0x01]);
    for (let i = 0; i < BUSY_TRIES && reply[3] !== 0; i++) {
      await wait(BUSY_PAUSE_MS);
      reply = await this.#need([SET, FLASH, 0x01]);
    }
    if (reply[3] !== 0) throw new BoardError('busy', 'screen memory');
    return reply;
  }

  /** Keeps the two facts from the first answer that other requests need. */
  #remember(shape: Uint8Array) {
    this.#side = shape[9]!;
    this.#panel = shape[11] || 1;
  }

  /** op: 1 save, 2 rename, 3 delete, 4 reset settings. Resolves to the slot. */
  async #writeProfile(op: number, slot: number, name: string, crc: number | null): Promise<number> {
    const report = [SET, HEALTH, PROFILES, 11, op, slot, this.#side, ...Array<number>(PROFILE_NAME).fill(0), crc === null ? 0 : 1, crc ?? 0];
    [...cleanName(name)].forEach((char, i) => (report[7 + i] = char.charCodeAt(0)));
    let used = slot;
    await this.#untilReady(async () => {
      // Saving to "the first free slot" twice would make two profiles, so a lost reply isn't repeated.
      const reply = await this.#need(report, slot !== FIRST_FREE);
      used = reply[30]!;
      return reply[31]!;
    }, slot === FIRST_FREE ? 'new profile' : 'profile');
    return used;
  }

  /** Repeats while the keyboard is busy, and turns its status codes into errors. */
  async #untilReady(attempt: () => Promise<number>, what: string): Promise<void> {
    for (let i = 0; i < BUSY_TRIES; i++) {
      const status = await attempt();
      // 8: applied, except for an effect this build doesn't have.
      if (status === 0 || status === 8) return;
      if (status !== 3) {
        const problem = status === 4 && what === 'new profile' ? 'full' : status === 1 || status === 2 ? 'changed' : 'refused';
        throw new BoardError(problem, `${what}, status ${status}`);
      }
      await wait(BUSY_PAUSE_MS);
    }
    throw new BoardError('busy', what);
  }

  /** Asks and insists on an answer: silence is asked once more, and a command the firmware doesn't know is an error. */
  async #need(bytes: number[], repeat = true): Promise<Uint8Array> {
    const reply = (await this.#ask(bytes)) ?? (repeat ? await this.#ask(bytes) : null);
    if (!reply) throw new BoardError('silent', bytes.slice(0, 4).join(' '));
    if (reply[0] === UNHANDLED) throw new BoardError('refused', bytes.slice(0, 4).join(' '));
    return reply;
  }

  /** Sends one question and waits for its answer, or null when none came in time. */
  #ask(bytes: number[]): Promise<Uint8Array | null> {
    const report = new Uint8Array(RAW_REPORT_SIZE);
    report.set(bytes);
    // Other programs can use this channel too, so only an answer to this very question counts.
    const fixed = bytes[0] === SET ? (bytes[2] === PROFILES && bytes[1] === HEALTH ? 4 : 3) : 4;
    return this.#transport.exchange(
      report,
      (reply) => (reply[0] === bytes[0] || reply[0] === UNHANDLED) && bytes.slice(1, fixed).every((b, i) => reply[i + 1] === b),
      REPLY_MS,
    );
  }

  /** A question and its answer must never mix with another one's. */
  #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => {});
    return run;
  }
}
