/**
 * What the keys of the Jackrabbit firmware can do, by the code the keyboard stores for each.
 * The lists here fill the menus of the "Key functions" page and name what a key does now.
 */
import { MACRO_SLOTS } from '../protocol/board-macros.ts';
import { codeAt, isFnCode, isLockedCode, type KeyChange, KNOB, MATRIX, type Wiring } from '../protocol/jackrabbit.ts';
import { KEYS } from '../protocol/layout.ts';
import type { TextKey } from './i18n.ts';
import { KEY_GROUPS, KEY_NAMES, MODS } from './key-names.ts';

/* What a key of the Jackrabbit firmware can do, by the code the keyboard stores for it. */

/** Does nothing. */
export const OFF = 0x0000;
/** On the Fn layer: do what the key does without Fn. */
export const SAME = 0x0001;
/** HID usages of the two volume keys. */
const VOLUME_UP = 0xa9;
const VOLUME_DOWN = 0xaa;
/** With Shift and Option held macOS changes the volume in quarter steps. */
const FINE = 0x0600;

/** A code, the name in the menus, and a short one that fits on a drawn key. */
type Named = readonly [code: number, name: TextKey, short: string];
/** Media, screen brightness and macOS functions. */
export const MEDIA_KEYS: readonly Named[] = [
  [0xae, 'mPlay', '⏯'], [0xab, 'mNext', '⏭'], [0xac, 'mPrev', '⏮'], [0xad, 'mStop', '⏹'], [0xa8, 'mMute', 'Mute'],
  [VOLUME_UP, 'mVolUp', 'Vol+'], [VOLUME_DOWN, 'mVolDown', 'Vol−'],
  [FINE | VOLUME_UP, 'mVolUpFine', 'Vol+ ¼'], [FINE | VOLUME_DOWN, 'mVolDownFine', 'Vol− ¼'],
  [0xbd, 'mBriUp', 'Bri+'], [0xbe, 'mBriDown', 'Bri−'],
  [0xc1, 'mMission', 'Mission'], [0xc2, 'mLaunchpad', 'Launch'], [0x7e1a, 'mDictation', 'Dictate'], [0x7e1b, 'mFocus', 'Focus'],
];
/** Functions of the keyboard itself: connection, lights, screen, profiles. 0x78xx are QMK's own codes, 0x7exx Jackrabbit's. */
export const BOARD_KEYS: readonly Named[] = [
  [0x7e01, 'fBt1', 'BT1'], [0x7e02, 'fBt2', 'BT2'], [0x7e03, 'fBt3', 'BT3'], [0x7e04, 'keyDongle', '2.4G'],
  [0x7842, 'keyLights', 'Light'], [0x7843, 'fEffectNext', 'FX+'], [0x7844, 'fEffectPrev', 'FX−'],
  [0x7845, 'fHueUp', 'Hue+'], [0x7846, 'fHueDown', 'Hue−'], [0x7847, 'fSatUp', 'Sat+'], [0x7848, 'fSatDown', 'Sat−'],
  [0x7849, 'fLightUp', 'Led+'], [0x784a, 'fLightDown', 'Led−'], [0x784b, 'fSpeedUp', 'Spd+'], [0x784c, 'fSpeedDown', 'Spd−'],
  [0x7e12, 'fScreenUp', 'Lcd+'], [0x7e13, 'fScreenDown', 'Lcd−'], [0x7e00, 'keyScreen', 'Lcd'],
  [0x7e14, 'keyClock', 'Clock'], [0x7e19, 'keyMusic', 'Music'], [0x7e16, 'powerMode', 'Power'],
  [0x7e18, 'fProfilePrev', 'Prof−'], [0x7e17, 'fProfileNext', 'Prof+'], [0x700b, 'fWinLock', 'WinLk'], [0x7e15, 'fDebug', 'Info'],
];
/** Plain keys, with the few the stock firmware's list doesn't have. */
export const TYPING_KEYS: { title: TextKey; keys: (readonly [code: number, name: string])[] }[] = [
  ...KEY_GROUPS,
  { title: 'grpMods', keys: [4, 0].flatMap((right) => MODS.map((m) => [m.code + right, `${m.symbol} ${m.name}`] as const)).reverse() },
  { title: 'grpOther', keys: [[0x46, 'Print Screen'], [0x47, 'Scroll Lock'], [0x48, 'Pause']] },
];
/** The same as a lookup from code to name. */
const TYPING = new Map(TYPING_KEYS.flatMap((group) => group.keys));

/** Runs a macro; the slots follow each other. */
const MACRO = 0x7700;
/** The key code of a macro slot, and the slot of a key code (null if it isn't a macro). */
export const macroCode = (slot: number) => MACRO + slot;
export const macroSlot = (code: number) => (code >= MACRO && code < MACRO + MACRO_SLOTS ? code - MACRO : null);

/** The board's own copies of the light functions do the same as QMK's. */
const plain = (code: number) => (code >= 0x7e06 && code <= 0x7e10 ? code - 0x7e06 + 0x7842 : code);

/** Which list a code belongs to; 'other' is anything this app doesn't know. */
export type Kind = 'key' | 'media' | 'board' | 'macro' | 'same' | 'off' | 'other';
/** What a stored code does, taken apart. */
export interface Meaning {
  kind: Kind;
  /** The code to look up in the kind's list; for keys without the modifiers held with it. */
  code: number;
  /** Modifiers held with it, as MODS counts them. */
  mods: number;
}
/** Takes a stored code apart. The menus and the names both build on this. */
export function meaning(stored: number): Meaning {
  const code = plain(stored);
  if (code === OFF) return { kind: 'off', code, mods: 0 };
  if (code === SAME) return { kind: 'same', code, mods: 0 };
  if (MEDIA_KEYS.some(([c]) => c === code)) return { kind: 'media', code, mods: 0 };
  if (BOARD_KEYS.some(([c]) => c === code)) return { kind: 'board', code, mods: 0 };
  if (macroSlot(code) !== null) return { kind: 'macro', code, mods: 0 };
  // Bit 12 would mean the right-hand modifiers, which the page doesn't offer.
  if (code < 0x1000 && TYPING.has(code & 0xff)) return { kind: 'key', code: code & 0xff, mods: code >> 8 };
  return { kind: 'other', code, mods: 0 };
}
/** A key with modifiers held, as QMK stores it. */
export const keyCode = (mods: number, code: number) => (mods << 8) | code;

/** The modifiers as symbols, such as ⇧⌘. */
const modSymbols = (mods: number) => MODS.filter((m) => mods & m.bit).map((m) => m.symbol).join('');
/** The function in full, for sentences and lists. */
export function longName(stored: number, t: (key: TextKey) => string): string {
  const { kind, code, mods } = meaning(stored);
  if (kind === 'off') return t('actOff');
  if (kind === 'same') return t('actSame');
  if (kind === 'key') return modSymbols(mods) + TYPING.get(code)!;
  if (kind === 'macro') return `${t('actMacro')} ${macroSlot(code)! + 1}`;
  const named = [...MEDIA_KEYS, ...BOARD_KEYS].find(([c]) => c === code);
  if (named) return t(named[1]);
  return isFnCode(code) ? 'Fn' : `0x${code.toString(16).toUpperCase()}`;
}
/** Short enough for a keycap. Null for a function the page has no name for. */
export function shortName(stored: number): string | null {
  const { kind, code, mods } = meaning(stored);
  if (kind === 'off') return '✕';
  if (kind === 'key') return modSymbols(mods) + (code >= 0xe0 && code <= 0xe7 ? MODS.find((m) => m.code === (code & ~4))!.symbol : (KEY_NAMES.get(code) ?? TYPING.get(code)!));
  if (kind === 'macro') return `M${macroSlot(code)! + 1}`;
  return [...MEDIA_KEYS, ...BOARD_KEYS].find(([c]) => c === code)?.[2] ?? (isFnCode(code) ? 'Fn' : null);
}

/* Fixes for what the firmware ships differently from what most people expect */

/** The matrix place of a key by the name printed on it. */
const place = (label: string) => MATRIX.get(KEYS.find((key) => key.label === label)!.index)!;
/** The four keys on the right: what is printed on them, and what the firmware ships instead. */
const RIGHT: readonly [at: number, printed: number, shipped: number][] = [
  [place('Del'), 0x4c, 0xae], [place('Home'), 0x4a, 0x4a], [place('PgUp'), 0x4b, 0x4c], [place('PgDn'), 0x4e, 0x4d],
];
/** The layers without Fn of both sides of the switch. */
const WINDOWS = 0;
const MAC = 2;

/** The right-hand keys as printed, on both sides. Empty unless they are still as the firmware ships them. */
export const rightKeysFix = (wiring: Wiring): KeyChange[] =>
  [WINDOWS, MAC]
    .filter((layer) => RIGHT.every(([at, , shipped]) => codeAt(wiring, layer, at) === shipped))
    .flatMap((layer) => RIGHT.filter(([, printed, shipped]) => printed !== shipped).map(([at, code]) => ({ layer, at, code })));

/** Full volume steps for the knob on the Mac side, and fine ones with Fn. Empty unless it is the other way round. */
export function knobFix(wiring: Wiring): KeyChange[] {
  const [alone, withFn] = [wiring.knob[MAC]!, wiring.knob[MAC + 1]!];
  const swapped = alone.left === (FINE | VOLUME_DOWN) && alone.right === (FINE | VOLUME_UP) && withFn.left === VOLUME_DOWN && withFn.right === VOLUME_UP;
  if (!swapped) return [];
  return [
    { layer: MAC, at: 'left', code: withFn.left }, { layer: MAC, at: 'right', code: withFn.right },
    { layer: MAC + 1, at: 'left', code: alone.left }, { layer: MAC + 1, at: 'right', code: alone.right },
  ];
}

/** Why a key can't be changed, or null. */
export function lockedBecause(wiring: Wiring, layer: number, key: number, at: KeyChange['at']): 'lockedFn' | 'lockedMenu' | null {
  if (isLockedCode(codeAt(wiring, layer, at))) return 'lockedFn';
  // Fn with the knob pressed opens the menu before the firmware looks at the key's function.
  return key === KNOB && typeof at === 'number' && layer % 2 === 1 ? 'lockedMenu' : null;
}
