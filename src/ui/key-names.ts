/** Names for HID usages, the numbers keyboards send for keys, and the way from the browser's key names to them. */
import type { TextKey } from './i18n.ts';

/** `code` is the HID usage of the left key, `bit` its place in a key combination. */
export const MODS = [
  { bit: 0x01, code: 0xe0, symbol: '⌃', name: 'Control' },
  { bit: 0x04, code: 0xe2, symbol: '⌥', name: 'Option' },
  { bit: 0x02, code: 0xe1, symbol: '⇧', name: 'Shift' },
  { bit: 0x08, code: 0xe3, symbol: '⌘', name: 'Command' },
];

/** Names for usages that follow each other. */
const run = (first: number, labels: string[]) => labels.map((label, i) => [first + i, label] as const);
/** The keys that can be chosen, grouped as in the menus. */
export const KEY_GROUPS: { title: TextKey; keys: (readonly [usage: number, label: string])[] }[] = [
  { title: 'grpLetters', keys: run(0x04, [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']) },
  { title: 'grpNumbers', keys: run(0x1e, [...'1234567890']) },
  {
    title: 'grpEdit',
    keys: [
      ...run(0x28, ['Enter', 'Esc', 'Backspace', 'Tab', 'Space']), [0x39, 'Caps Lock'],
      ...run(0x49, ['Insert', 'Home', 'Page Up', 'Delete', 'End', 'Page Down', '→', '←', '↓', '↑']),
    ],
  },
  { title: 'grpSymbols', keys: [...run(0x2d, ['-', '=', '[', ']', '\\']), ...run(0x33, [';', "'", '`', ',', '.', '/'])] },
  {
    title: 'grpF',
    keys: [
      ...run(0x3a, Array.from({ length: 12 }, (_, i) => `F${i + 1}`)),
      ...run(0x68, Array.from({ length: 12 }, (_, i) => `F${i + 13}`)),
    ],
  },
];
/** The same as a lookup from usage to name. */
export const KEY_NAMES: ReadonlyMap<number, string> = new Map(KEY_GROUPS.flatMap((group) => group.keys));

/** Name of any key a macro can hold, modifiers included. */
export function keyName(code: number): string {
  const mod = MODS.find((m) => m.code === code || m.code + 4 === code);
  return mod ? `${mod.symbol} ${mod.name}` : (KEY_NAMES.get(code) ?? `#${code}`);
}

/** The browser's names (`event.code`) that don't follow a pattern, with their usage. */
const NAMED_CODES: Record<string, number> = {
  Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c, Minus: 0x2d, Equal: 0x2e,
  BracketLeft: 0x2f, BracketRight: 0x30, Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35,
  Comma: 0x36, Period: 0x37, Slash: 0x38, CapsLock: 0x39, Insert: 0x49, Home: 0x4a, PageUp: 0x4b,
  Delete: 0x4c, End: 0x4d, PageDown: 0x4e, ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
  ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3,
  ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7,
};

/** HID usage for a browser `KeyboardEvent.code`, or undefined for keys that can't be stored. */
export function usageFromCode(code: string): number | undefined {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return 0x04 + letter.charCodeAt(0) - 65;
  const digit = /^Digit(\d)$/.exec(code)?.[1];
  if (digit) return 0x1e + ((Number(digit) + 9) % 10);
  const f = Number(/^F(\d{1,2})$/.exec(code)?.[1] ?? 0);
  if (f >= 1 && f <= 12) return 0x39 + f;
  if (f >= 13 && f <= 24) return 0x68 + f - 13;
  return NAMED_CODES[code];
}

/** Fills a select with every key, grouped and named in the current language. */
export function keyOptions(t: (key: TextKey) => string): HTMLOptGroupElement[] {
  return KEY_GROUPS.map(({ title, keys }) => {
    const group = document.createElement('optgroup');
    group.label = t(title);
    group.append(...keys.map(([usage, label]) => new Option(label, String(usage))));
    return group;
  });
}
