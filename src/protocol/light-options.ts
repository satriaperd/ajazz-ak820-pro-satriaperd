/**
 * What our own firmware lets people choose for single effects, kept in the keyboard's screen memory:
 * one set for all profiles. The layout is the firmware's light_options_t (firmware/theme, rgb_options.h).
 */
import type { Bytes } from './packets.ts';
import { crc32 } from './screen-memory.ts';

/** The one free sector between the macros and the GIFs. */
export const OPTIONS_AT = 0x547000;
/** How many colours a gradient can have. */
export const MAX_STOPS = 5;
export const MIN_STOPS = 2;

/** Rainbow colours, the hue of the settings, or colours of one's own. The number is the firmware's. */
export const COLORINGS = ['rainbow', 'one', 'gradient'] as const;
export type Coloring = (typeof COLORINGS)[number];
/** Hue and saturation. */
export type Stop = readonly [hue: number, saturation: number];

/** What can be chosen for one effect. */
export interface EffectOptions {
  colors: Coloring;
  /** Whether it moves the other way. */
  reverse: boolean;
  /** The gradient, two to five colours. */
  stops: Stop[];
  /** Drift: how much light its dark parts keep. */
  level: number;
}
/** Everything in the record. */
export interface LightOptions {
  /** "Two colours": the lights with the second one, which follow from the tab. */
  second: number[];
  /** Which of the page's sets of keys is in use, and the two colours of each. */
  tab: number;
  pairs: [Stop, Stop][];
  /** The last set is the user's own: the lights with its first colour. */
  own: number[];
  /** By the effect's id. */
  of: Record<number, EffectOptions>;
}

/** What each effect can wear, in the order the keyboard stores them. */
export const COLORS_OF: ReadonlyMap<number, readonly Coloring[]> = new Map<number, readonly Coloring[]>([
  [5, ['rainbow', 'gradient']], [6, ['rainbow', 'gradient']], [7, ['rainbow', 'gradient']], [8, ['rainbow', 'gradient']], [14, ['rainbow', 'gradient']],
  [10, COLORINGS], [17, COLORINGS], [20, COLORINGS], [13, ['rainbow', 'one']], [12, COLORINGS],
]);
/** The effects that can move the other way. */
export const REVERSIBLE: ReadonlySet<number> = new Set([5, 6, 7, 8, 14]);
/** These come back to their first colour; in the others the last colour is the end. */
export const GOES_ROUND = REVERSIBLE;
/** Drift, the one effect with a choice for how dark it gets. */
export const HAS_LEVEL = 12;

/** The sizes of the stored record in bytes: a mark of one bit per light, an entry per effect, the head. */
const IDS = [...COLORS_OF.keys()];
const LIGHTS = 81;
const MASK = 11;
const ENTRY = 16;
const HEAD = 8;
/** How many sets of keys "Two colours" has; the last is the user's own. */
export const TABS = 5;
/** Where the tabs start; then their number, the one in use, the own keys, a zero, the colours. */
const TAIL = MASK + 1 + IDS.length * ENTRY;
/** Where the tabs' colours start, and how long everything between head and checksum is. */
const PAIRS = TAIL + 2 + MASK + 1;
export const BODY = PAIRS + TABS * 4;

/** The gradient an effect starts with, and options with everything else left at its start. */
const SUNSET: Stop[] = [[18, 255], [230, 255], [160, 255]];
const plain = (colors: Coloring, stops = SUNSET, level = 0): EffectOptions => ({ colors, reverse: false, stops, level });
/** What the firmware does until something else is saved. */
export const DEFAULT_OPTIONS: LightOptions = {
  second: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 27, 28, 29, 43, 44, 56, 57, 58, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 80],
  tab: 0,
  pairs: [[[18, 255], [160, 255]], [[0, 255], [0, 0]], [[85, 255], [195, 255]], [[120, 255], [230, 255]], [[36, 255], [160, 255]]],
  own: [0, 56, 74],
  of: {
    5: plain('rainbow'), 6: plain('rainbow'), 7: plain('rainbow'), 8: plain('rainbow'), 14: plain('rainbow'),
    10: plain('rainbow', [[160, 255], [230, 255], [18, 255]]), 17: plain('rainbow'), 20: plain('one'), 13: plain('one'),
    12: plain('gradient', [[168, 255], [181, 235], [200, 150]], 128),
  },
};

/** Whether a number fits in one byte. */
const isByte = (n: number) => Number.isInteger(n) && n >= 0 && n <= 255;

/** The whole record: "AKL1", the length, the choices, a checksum. */
export function buildOptions({ second, tab, pairs, own, of }: LightOptions): Bytes {
  const out = new Uint8Array(HEAD + BODY + 4);
  out.set([0x41, 0x4b, 0x4c, 0x31, BODY]);
  const body = out.subarray(HEAD, HEAD + BODY);
  /** Sets the bit of every light in a list. */
  const mark = (leds: readonly number[], at: number) => {
    for (const led of leds) {
      if (!Number.isInteger(led) || led < 0 || led >= LIGHTS) throw new RangeError(`light ${led}`);
      body[at + (led >> 3)]! |= 1 << (led & 7);
    }
  };
  mark(second, 0);
  if (!Number.isInteger(tab) || tab < 0 || tab >= TABS || pairs.length !== TABS || !pairs.flat(2).every(isByte)) throw new RangeError('two colours');
  body.set([TABS, tab], TAIL);
  mark(own, TAIL + 2);
  body.set(pairs.flat(2), PAIRS);
  body[MASK] = IDS.length;
  IDS.forEach((id, i) => {
    const { colors, reverse, stops, level } = of[id]!;
    if (!COLORS_OF.get(id)!.includes(colors) || stops.length < MIN_STOPS || stops.length > MAX_STOPS || !stops.flat().every(isByte) || !isByte(level)) {
      throw new RangeError(`options of effect ${id}`);
    }
    body.set([id, COLORINGS.indexOf(colors), Number(reverse), stops.length, level, 0, ...stops.flat()], MASK + 1 + i * ENTRY);
  });
  new DataView(out.buffer).setUint32(HEAD + BODY, crc32(out.subarray(0, HEAD + BODY)), true);
  return out;
}

/** The first firmware with options had no tabs: zeros stand there. */
export const withoutTabs = (body: Uint8Array) => body[MASK] === IDS.length && body[TAIL] === 0;

/** Null when the bytes are not what this file knows. */
export function readOptions(body: Uint8Array): LightOptions | null {
  if (body.length < BODY || body[MASK] !== IDS.length || body[TAIL] !== TABS || body[TAIL + 1]! >= TABS) return null;
  const of: LightOptions['of'] = {};
  for (const [i, id] of IDS.entries()) {
    const [found, colors, reverse, count, level, , ...flat] = body.subarray(MASK + 1 + i * ENTRY, MASK + 1 + (i + 1) * ENTRY) as unknown as number[];
    if (found !== id || !COLORINGS[colors!] || count! < MIN_STOPS || count! > MAX_STOPS) return null;
    of[id] = {
      colors: COLORINGS[colors!]!, reverse: reverse! > 0, level: level!,
      stops: Array.from({ length: count! }, (_, n) => [flat[n * 2]!, flat[n * 2 + 1]!] as const),
    };
  }
  const marked = (at: number) => Array.from({ length: LIGHTS }, (_, led) => led).filter((led) => (body[at + (led >> 3)]! >> (led & 7)) & 1);
  /** Four bytes per tab: hue and saturation of its first colour, then of its second. */
  const pairs = Array.from({ length: TABS }, (_, i): [Stop, Stop] => {
    const [h1, s1, h2, s2] = body.subarray(PAIRS + i * 4, PAIRS + i * 4 + 4) as unknown as [number, number, number, number];
    return [[h1, s1], [h2, s2]];
  });
  return { second: marked(0), tab: body[TAIL + 1]!, pairs, own: marked(TAIL + 2), of };
}

/** Whether two sets would be stored as the same bytes. */
export function sameOptions(a: LightOptions, b: LightOptions): boolean {
  const other = buildOptions(b);
  return buildOptions(a).every((byte, i) => byte === other[i]);
}
