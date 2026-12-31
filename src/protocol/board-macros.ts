/**
 * Macros as the owner's firmware (firmware/theme, macro.h) keeps them: in the screen's memory, between the GIFs'
 * headers and their pictures. Two banks take turns, so a save cut short leaves the old macros as they were.
 */
import type { Bytes } from './packets.ts';
import { crc32 } from './screen-memory.ts';

/** How many macros the keyboard keeps, and how many bytes a name may have. */
export const MACRO_SLOTS = 16;
export const MACRO_NAME = 24;
/** Where the two banks are in the screen's memory; each is BANK bytes. */
const BASE = 0x543000;
export const BANK = 0x2000;
export const bankAt = (bank: number) => BASE + bank * BANK;

/** One step of a macro. */
export type Action =
  /** Typed on a US layout; only characters it has. */
  | { do: 'text'; text: string }
  /** A key pressed and let go with these held. `mods` counts them as HID does: 1 Ctrl, 2 Shift, 4 Alt, 8 Cmd, ×16 on the right. */
  | { do: 'tap'; mods: number; key: number }
  | { do: 'down' | 'up'; key: number }
  | { do: 'wait'; ms: number };

/** How a macro runs: once, a number of times, until pressed again, or as long as the key is held. */
export const PLAYS = ['once', 'times', 'toggle', 'hold'] as const;
export type Play = (typeof PLAYS)[number];

/** A macro as the page edits it. */
export interface BoardMacro {
  /** Keys refer to a macro by this, so it never changes. */
  readonly slot: number;
  name: string;
  actions: Action[];
  play: Play;
  /** Rounds, for `times`. */
  times: number;
  /** Milliseconds after each thing sent. */
  pace: number;
  /** Milliseconds between rounds. */
  pause: number;
}

/** The middle one is a speed another owner confirmed on this keyboard. */
export const PACES = { fast: 8, normal: 15, slow: 40 } as const;
/** The longest pause in milliseconds, and how often `times` may repeat. */
export const MAX_WAIT = 60_000;
export const TIMES = { min: 2, max: 255 } as const;

/** Sends this key; the board does nothing with the others. Matches key_ok() in macro.c. */
export const isMacroKey = (code: number) => Number.isInteger(code) && ((code >= 0x04 && code <= 0xa4) || (code >= 0xa8 && code <= 0xc2) || (code >= 0xe0 && code <= 0xe7));

/** A straight apostrophe for a curly one and so on, and which characters are left without a key. */
export function typable(text: string): { text: string; unknown: string[] } {
  const clean = text.replace(/\r\n?/g, '\n').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/\u00a0/g, ' ');
  return { text: clean, unknown: [...new Set([...clean].filter((c) => !/^[\x20-\x7e\n\t]$/.test(c)))] };
}

/** A bank: a head (mark, save number, length), one entry per slot, then the steps and names, and a checksum at the end. */
const HEAD = 12;
const ENTRY = 12;
const FIRST = HEAD + MACRO_SLOTS * ENTRY;
/** Room for steps and names. */
export const MACRO_ROOM = BANK - 4 - FIRST;
/** The first byte of each stored step. Matches macro.c. */
const [TAP, DOWN, UP, WAIT, TEXT] = [1, 2, 3, 4, 5];

/** One step as the keyboard stores it: its kind, then its values. */
function encode(action: Action): number[] {
  switch (action.do) {
    case 'tap': return [TAP, action.mods, action.key];
    case 'down': return [DOWN, action.key];
    case 'up': return [UP, action.key];
    case 'wait': return [WAIT, action.ms & 0xff, action.ms >> 8];
    case 'text': {
      const out: number[] = [];
      for (let at = 0; at < action.text.length; at += 255) {
        const part = action.text.slice(at, at + 255);
        out.push(TEXT, part.length, ...Array.from(part, (c) => c.charCodeAt(0)));
      }
      return out;
    }
  }
}

/** Whether something read back from storage is a step this app could have made. */
export function isAction(value: unknown): value is Action {
  const a = value as Action | null;
  switch (a?.do) {
    case 'tap': return Number.isInteger(a.mods) && a.mods >= 0 && a.mods <= 255 && isMacroKey(a.key);
    case 'down':
    case 'up': return isMacroKey(a.key);
    case 'wait': return Number.isInteger(a.ms) && a.ms >= 1 && a.ms <= MAX_WAIT;
    case 'text': return typeof a.text === 'string' && a.text.length > 0 && typable(a.text).unknown.length === 0 && !a.text.includes('\r');
    default: return false;
  }
}

/** Cuts a name to what fits, never in the middle of a character. */
export const macroName = (name: string) => [...name].slice(0, MACRO_NAME).join('');
/** What a macro takes up in a bank, and all of them together. */
const nameBytes = (macro: BoardMacro) => new TextEncoder().encode(macroName(macro.name));
export const macroBytes = (macro: BoardMacro) => macro.actions.reduce((sum, a) => sum + encode(a).length, 0) + nameBytes(macro).length;
export const bankUsed = (macros: readonly BoardMacro[]) => macros.reduce((sum, m) => sum + macroBytes(m), 0);

/** A whole bank, ready to be written. `seq` goes up with every save; the keyboard uses the bank with the higher one. */
export function buildBank(macros: readonly BoardMacro[], seq: number): Bytes {
  if (bankUsed(macros) > MACRO_ROOM) throw new RangeError('macros do not fit');
  const out = new Uint8Array(BANK);
  const view = new DataView(out.buffer);
  out.set([0x41, 0x4b, 0x4d, 0x31]);
  view.setUint32(4, seq >>> 0, true);
  out[10] = MACRO_SLOTS;
  let at = FIRST;
  const seen = new Set<number>();
  for (const macro of macros) {
    const { slot, actions, play, times, pace, pause } = macro;
    if (!Number.isInteger(slot) || slot < 0 || slot >= MACRO_SLOTS || seen.has(slot)) throw new RangeError(`macro slot ${slot}`);
    if (!actions.every(isAction)) throw new RangeError(`a step of macro ${slot}`);
    seen.add(slot);
    const entry = HEAD + slot * ENTRY;
    const steps = Uint8Array.from(actions.flatMap(encode));
    const name = nameBytes(macro);
    out.set(steps, at);
    view.setUint16(entry, at, true);
    view.setUint16(entry + 2, steps.length, true);
    at += steps.length;
    out.set(name, at);
    view.setUint16(entry + 4, at, true);
    out[entry + 6] = name.length;
    at += name.length;
    out[entry + 7] = PLAYS.indexOf(play);
    out[entry + 8] = times;
    out[entry + 9] = pace;
    view.setUint16(entry + 10, pause, true);
  }
  view.setUint16(8, at, true);
  view.setUint32(at, crc32(out.subarray(0, at)), true);
  return out.slice(0, at + 4);
}

/** Null when it is not a whole, undamaged bank. */
export function readBank(bytes: Uint8Array): BoardMacro[] | null {
  if (bytes.length < FIRST + 4 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'AKM1') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = view.getUint16(8, true);
  if (end < FIRST || end + 4 > bytes.length || view.getUint32(end, true) !== crc32(bytes.subarray(0, end))) return null;
  const macros: BoardMacro[] = [];
  for (let slot = 0; slot < MACRO_SLOTS; slot++) {
    const entry = HEAD + slot * ENTRY;
    const [from, size, nameAt] = [0, 2, 4].map((n) => view.getUint16(entry + n, true)) as [number, number, number];
    // An unused slot is all zeros; one the user has not filled yet still has its place.
    if (!from) continue;
    const actions: Action[] = [];
    for (let at = from; at < from + size;) {
      const [op, a, b] = [bytes[at]!, bytes[at + 1]!, bytes[at + 2]!];
      if (op === TAP) { actions.push({ do: 'tap', mods: a, key: b }); at += 3; }
      else if (op === DOWN || op === UP) { actions.push({ do: op === DOWN ? 'down' : 'up', key: a }); at += 2; }
      else if (op === WAIT) { actions.push({ do: 'wait', ms: a | (b << 8) }); at += 3; }
      else if (op === TEXT) {
        const text = String.fromCharCode(...bytes.subarray(at + 2, at + 2 + a));
        const last = actions.at(-1);
        // A long text was split for the keyboard only.
        if (last?.do === 'text' && last.text.length % 255 === 0) last.text += text;
        else actions.push({ do: 'text', text });
        at += 2 + a;
      } else return null;
    }
    if (!actions.every(isAction)) return null;
    macros.push({
      slot, actions,
      name: new TextDecoder().decode(bytes.subarray(nameAt, nameAt + bytes[entry + 6]!)),
      play: PLAYS[bytes[entry + 7]!] ?? 'once',
      times: Math.max(TIMES.min, bytes[entry + 8]!),
      pace: bytes[entry + 9]!,
      pause: view.getUint16(entry + 10, true),
    });
  }
  return macros;
}

/* Recording */

/** A key going down or up while recording, with the time in milliseconds. */
export interface Pressed { key: number; down: boolean; at: number }

/** Which character a key types on a US layout, without and with Shift. Recording turns keys back into text with these. */
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const PLAIN = new Map<number, string>([
  ...Array.from(LETTERS, (c, i) => [0x04 + i, c] as const), ...Array.from('1234567890', (c, i) => [0x1e + i, c] as const), [0x2c, ' '],
  ...Array.from('-=[]\\', (c, i) => [0x2d + i, c] as const), ...Array.from(";'`,./", (c, i) => [0x33 + i, c] as const),
]);
const SHIFTED = new Map<number, string>([
  ...Array.from(LETTERS.toUpperCase(), (c, i) => [0x04 + i, c] as const), ...Array.from('!@#$%^&*()', (c, i) => [0x1e + i, c] as const), [0x2c, ' '],
  ...Array.from('_+{}|', (c, i) => [0x2d + i, c] as const), ...Array.from(':"~<>?', (c, i) => [0x33 + i, c] as const),
]);
/** Both Shift keys as bits of `mods` (left 0x02, right 0x20). */
const SHIFT = 0x22;
/** Whether a key is a modifier, and its bit in `mods`. */
const isMod = (key: number) => key >= 0xe0 && key <= 0xe7;
const bit = (key: number) => 1 << (key - 0xe0);

/**
 * What was pressed as a few readable steps: text as text, shortcuts as shortcuts, without the pauses.
 * With `timing` every press and release stays, with the pause after it; that is for games and held keys.
 */
export function fromRecording(events: readonly Pressed[], timing: boolean, pace: number): Action[] {
  const out: Action[] = [];
  if (timing) {
    const held = new Set<number>();
    events.forEach(({ key, down, at }, i) => {
      out.push({ do: down ? 'down' : 'up', key });
      if (down) held.add(key);
      else held.delete(key);
      const next = events[i + 1];
      const rest = next ? Math.min(MAX_WAIT, Math.round(next.at - at) - pace) : 0;
      if (rest > 0) out.push({ do: 'wait', ms: rest });
    });
    // No macro may leave a key held.
    for (const key of [...held].reverse()) out.push({ do: 'up', key });
    return out;
  }
  let mods = 0;
  /** Modifiers pressed since the last key: pressed alone they are a tap of their own, like Cmd or Alt by itself. */
  let alone = 0;
  for (const { key, down } of events) {
    if (isMod(key)) {
      if (down) { mods |= bit(key); alone |= bit(key); }
      else {
        if (alone & bit(key) && mods === bit(key)) out.push({ do: 'tap', mods: 0, key });
        mods &= ~bit(key);
        alone &= ~bit(key);
      }
      continue;
    }
    if (!down) continue;
    alone = 0;
    const char = mods === 0 ? PLAIN.get(key) : (mods & ~SHIFT) === 0 ? SHIFTED.get(key) : undefined;
    const last = out.at(-1);
    if (char === undefined) out.push({ do: 'tap', mods, key });
    else if (last?.do === 'text') last.text += char;
    else out.push({ do: 'text', text: char });
  }
  return out;
}

/** About how long one round takes, in milliseconds. */
export function duration({ actions, pace }: Pick<BoardMacro, 'actions' | 'pace'>): number {
  const shifted = new Set(SHIFTED.values());
  shifted.delete(' ');
  return actions.reduce((sum, a) => sum + (a.do === 'wait' ? a.ms
    : a.do === 'tap' ? pace * (a.mods ? 4 : 2)
    : a.do === 'text' ? [...a.text].reduce((n, c) => n + pace * (shifted.has(c) ? 4 : 2), 0) : pace), 0);
}

