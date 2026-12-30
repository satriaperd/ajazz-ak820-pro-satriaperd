/** Lighting, key colour and key function data. Pure functions, like packets.ts. */
import { type Bytes, PACKET_SIZE } from './packets.ts';
import { FN_INDEX, KEYS } from './layout.ts';

export type Rgb = readonly [r: number, g: number, b: number];

/* Lights */

export const MAX_LEVEL = 5;
export const PER_KEY_MODE = 0x80;
export const OFF_MODE = 0;
export const LAST_EFFECT = 19;

export interface Lighting {
  /** 0 is off, 1–19 are the keyboard's effects, 0x80 shows the key colour table. */
  mode: number;
  color: Rgb;
  rainbow: boolean;
  /** 0–5 */
  brightness: number;
  /** 0–5 */
  speed: number;
  /** 0 left, 1 down, 2 up, 3 right */
  direction: number;
}

const isWithin = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max;
export const isRgb = (value: unknown): value is Rgb =>
  Array.isArray(value) && value.length === 3 && value.every((v) => isWithin(v, 255));

export function lightingPacket({ mode, color, rainbow, brightness, speed, direction }: Lighting): Bytes {
  if (!(isWithin(mode, LAST_EFFECT) || mode === PER_KEY_MODE)) throw new RangeError(`Unknown effect: ${mode}`);
  if (!isRgb(color) || !isWithin(brightness, MAX_LEVEL) || !isWithin(speed, MAX_LEVEL) || !isWithin(direction, 3)) {
    throw new RangeError('Lighting value out of range');
  }
  const packet = new Uint8Array(PACKET_SIZE);
  packet[0] = mode;
  if (mode !== OFF_MODE) {
    packet.set(color, 1);
    packet[8] = rainbow ? 1 : 0;
    packet[9] = brightness;
    packet[10] = speed;
    packet[11] = direction;
  }
  packet[14] = 0xaa;
  packet[15] = 0x55;
  return packet;
}

/* Tables: 144 slots of 4 bytes, ending in AA 55 */

const TABLE_SIZE = 9 * PACKET_SIZE;
const known = new Map(KEYS.map((key) => [key.index, key]));

function table(entries: Iterable<[index: number, bytes: readonly number[]]>): Bytes {
  const out = new Uint8Array(TABLE_SIZE);
  for (const [index, bytes] of entries) {
    if (!known.has(index)) throw new RangeError(`Unknown key: ${index}`);
    out.set(bytes, index * 4);
  }
  out[TABLE_SIZE - 2] = 0xaa;
  out[TABLE_SIZE - 1] = 0x55;
  return out;
}

export const byteSum = (data: Uint8Array) => data.reduce((sum, b) => sum + b, 0) & 0xffff;

export type KeyColors = ReadonlyMap<number, Rgb>;

export function keyColorTable(colors: KeyColors): Bytes {
  return table([...colors].map(([index, color]) => {
    if (!isRgb(color)) throw new RangeError(`Invalid colour for key ${index}`);
    return [index, [index, ...color]];
  }));
}

/* Key functions */

export type Layer = 'base' | 'fn';

export const MAX_MACROS = 100;
/** 0 once, 1 `count` times, 2 until pressed again, 3 while held */
export type MacroMode = 0 | 1 | 2 | 3;

export type KeyAction =
  /** A key with modifiers. `usage` 0 sends the modifiers alone. */
  | { type: 'key'; mods: number; usage: number }
  | { type: 'media'; usage: number }
  | { type: 'mouse'; button: 1 | 2 | 4 }
  | { type: 'wheel'; up: boolean }
  | { type: 'macro'; slot: number; mode: MacroMode; count: number }
  | { type: 'off' };

export type KeyActions = ReadonlyMap<number, KeyAction>;

export function isKeyAction(value: unknown): value is KeyAction {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  switch (a.type) {
    case 'key':
      // 0xE0 and up are modifiers, which belong in `mods`.
      return isWithin(a.mods as number, 0xff) && isWithin(a.usage as number, 0xdf) && (a.mods !== 0 || a.usage !== 0);
    case 'media': return isWithin(a.usage as number, 0x3ff) && a.usage !== 0;
    case 'mouse': return a.button === 1 || a.button === 2 || a.button === 4;
    case 'wheel': return typeof a.up === 'boolean';
    case 'macro':
      return isWithin(a.slot as number, MAX_MACROS - 1) && isWithin(a.mode as number, 3) && isWithin(a.count as number, 0xff) && a.count !== 0;
    case 'off': return true;
    default: return false;
  }
}

function actionBytes(action: KeyAction): number[] {
  switch (action.type) {
    case 'key': return [0x02, action.mods, action.usage, 0];
    case 'media': return [0x03, action.usage & 0xff, action.usage >> 8, 0];
    case 'mouse': return [0x01, 0x01, action.button, 0];
    case 'wheel': return [0x01, 0x03, action.up ? 0x01 : 0xff, 0];
    case 'macro': return [0x06, action.slot, action.mode, action.count];
    case 'off': return [0x05, 0x03, 0, 0];
  }
}

export const canChange = (index: number, layer: Layer) => {
  const key = known.get(index);
  return key !== undefined && index !== FN_INDEX && !(layer === 'fn' && key.fnLocked);
};

export function keyTable(actions: KeyActions): Bytes {
  return table([...actions].map(([index, action]) => {
    if (!isKeyAction(action) || index === FN_INDEX) throw new RangeError(`Invalid function for key ${index}`);
    return [index, actionBytes(action)];
  }));
}
