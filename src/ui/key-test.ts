/**
 * The reasoning behind the key test page: which key a press belongs to, and what to do about keys the browser can't see.
 * pages/tester.ts draws the page.
 */
import { isFnCode, type Keymap, MATRIX } from '../protocol/jackrabbit.ts';
import { KEYS } from '../protocol/layout.ts';

/** What pressing keys can prove, worked out from what each key sends. */
export interface TestPlan {
  /** Every key to test, by index. */
  keys: number[];
  /** The key behind each HID usage the browser can report. */
  seen: ReadonlyMap<number, { key: number; fn: boolean }>;
  /** Keys that share their usage with another one, so a press doesn't tell which it was. */
  twins: ReadonlyMap<number, number[]>;
  /** Keys whose press never reaches the browser, such as Fn and the media keys. */
  hidden: ReadonlySet<number>;
  /** The Fn key, if there is exactly one. */
  fnKey: number | null;
  /** Keys that send a whole combination, as F4 does with Command and Space on the Mac side. */
  chords: { key: number; mods: number[]; usage: number }[];
}

/** QMK keeps the modifiers of a combination above the key's own code; bit 12 means the right-hand ones. */
function chordOf(code: number): { mods: number[]; usage: number } | null {
  if (code < 0x0100 || code > 0x1fff || !isVisible(code & 0xff)) return null;
  const right = code & 0x1000 ? 4 : 0;
  return { mods: [0, 1, 2, 3].filter((bit) => code & (0x100 << bit)).map((bit) => 0xe0 + bit + right), usage: code & 0xff };
}

/** Letters to F24 and the modifiers. Beyond those, QMK's codes are media and keyboard functions. */
const isVisible = (code: number) => (code >= 0x04 && code <= 0x73) || (code >= 0xe0 && code <= 0xe7);

/** With a keymap for Jackrabbit; without one every key is taken to do what it did in the factory. */
export function testPlan(keymap: Keymap | null): TestPlan {
  const keys = keymap ? [...MATRIX.keys()] : KEYS.map((key) => key.index);
  const base = (key: number) => (keymap ? keymap.base[MATRIX.get(key)!]! : KEYS.find((k) => k.index === key)!.usage);
  const senders = new Map<number, number[]>();
  const hidden = new Set<number>();
  for (const key of keys) {
    const code = base(key);
    if (isVisible(code)) senders.set(code, [...(senders.get(code) ?? []), key]);
    else hidden.add(key);
  }
  const seen = new Map([...senders].filter(([, list]) => list.length === 1).map(([code, [key]]) => [code, { key: key!, fn: false }]));
  const twins = new Map([...senders].filter(([, list]) => list.length > 1));
  if (keymap) {
    // Fn with a media key often gives F1 to F12, which the browser does see.
    for (const key of keys) {
      const code = keymap.fn[MATRIX.get(key)!]!;
      if (isVisible(code) && !seen.has(code) && !twins.has(code)) seen.set(code, { key, fn: true });
    }
  }
  const chords = keymap
    ? keys.flatMap((key) => [keymap.base, keymap.fn].flatMap((layer) => {
        const chord = chordOf(layer[MATRIX.get(key)!]!);
        return chord ? [{ key, ...chord }] : [];
      }))
    : [];
  const fnKeys = keymap ? keys.filter((key) => isFnCode(base(key))) : [];
  return { keys, seen, twins, hidden, fnKey: fnKeys.length === 1 ? fnKeys[0]! : null, chords };
}

/**
 * Finds presses the browser didn't see, by comparing the keyboard's own count with the browser's.
 * The two run a moment apart, so a difference counts once it is still there at the next look.
 */
export class HiddenPresses {
  #start: { presses: number; seen: number } | null = null;
  #pending = 0;

  /** Compares the keyboard's own count of presses with the browser's. True when a key was pressed that the browser didn't see. */
  look(presses: number, seen: number): boolean {
    if (!this.#start) {
      this.#start = { presses, seen };
      return false;
    }
    // The keyboard's count wraps at 65536, and starts again when the counters are cleared.
    const pressed = ((presses - this.#start.presses) << 16) >> 16;
    const extra = pressed - (seen - this.#start.seen);
    if (extra === 0 || extra !== this.#pending) {
      this.#pending = extra;
      return false;
    }
    this.#start = { presses, seen };
    this.#pending = 0;
    // Fewer than the browser saw: those came from another keyboard.
    return extra > 0;
  }
}

