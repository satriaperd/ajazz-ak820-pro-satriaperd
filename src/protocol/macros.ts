/** Macro data. Pure functions, like packets.ts and tables.ts. */
import { type Bytes, PACKET_SIZE } from './packets.ts';
import { MAX_MACROS } from './tables.ts';

/** One press or release in a macro for the stock firmware. */
export interface MacroStep {
  /** HID usage of a key, or the button bit (1, 2, 4) of a mouse. */
  code: number;
  mouse: boolean;
  down: boolean;
  /** Milliseconds before the next step. */
  wait: number;
}

/** The pauses the stock firmware can keep between two steps. */
export const MIN_WAIT_MS = 10;
export const MAX_WAIT_MS = 10_000;
/** Typing speed another owner confirmed on this keyboard. */
export const TYPING_WAIT_MS = 15;

/** Steps per slot. Keys refer to a macro by its slot number. */
export type Macros = ReadonlyMap<number, readonly MacroStep[]>;

/** The macro memory starts with 100 offsets of four bytes, and every macro with a header of eight. */
const INDEX_SIZE = 400;
const HEADER_SIZE = 8;
/** An action and its wait take four bytes each. */
const STEP_SIZE = 8;
/** 3584 bytes in all, of which the closing packet can be only padding. */
export const MACRO_MEMORY = 3520 - INDEX_SIZE;

/** Whether something read back from storage is a step this app could have made. */
export function isMacroStep(value: unknown): value is MacroStep {
  if (typeof value !== 'object' || value === null) return false;
  const { code, mouse, down, wait } = value as Record<string, unknown>;
  const codeOk = mouse === true ? code === 1 || code === 2 || code === 4
    : mouse === false && Number.isInteger(code) && (code as number) >= 0x04 && (code as number) <= 0xe7;
  return codeOk && typeof down === 'boolean' && Number.isInteger(wait) && (wait as number) >= MIN_WAIT_MS && (wait as number) <= MAX_WAIT_MS;
}

/** Whether two steps are about the same key or button. */
const same = (a: MacroStep, b: MacroStep) => a.code === b.code && a.mouse === b.mouse;

/** Adds the missing releases at the end, so no macro can leave a key held. */
export function releaseHeld(steps: readonly MacroStep[]): MacroStep[] {
  const held: MacroStep[] = [];
  for (const step of steps) {
    const at = held.findIndex((h) => same(h, step));
    if (step.down && at < 0) held.push(step);
    else if (!step.down && at >= 0) held.splice(at, 1);
  }
  return [...steps, ...held.reverse().map((step) => ({ ...step, down: false, wait: MIN_WAIT_MS }))];
}

/** Removes a step together with the press or release that belongs to it. */
export function removeStep(steps: readonly MacroStep[], index: number): MacroStep[] {
  const step = steps[index];
  if (!step) return [...steps];
  const pair = step.down
    ? steps.findIndex((s, i) => i > index && same(s, step) && !s.down)
    : steps.findLastIndex((s, i) => i < index && same(s, step) && s.down);
  return steps.filter((_, i) => i !== index && i !== pair);
}

/** Holds the modifiers, taps the key or button, and lets go in reverse order. */
export function tapSteps(modifiers: readonly number[], target: { code: number; mouse: boolean } | null, wait = TYPING_WAIT_MS): MacroStep[] {
  const parts = [...modifiers.map((code) => ({ code, mouse: false })), ...(target ? [target] : [])];
  return [
    ...parts.map((part) => ({ ...part, down: true, wait })),
    ...parts.toReversed().map((part) => ({ ...part, down: false, wait })),
  ];
}

/** HID usage of the left Shift key, and the characters a US layout types without and with it. */
const LEFT_SHIFT = 0xe1;
const plain = new Map<string, number>([
  ...[...'abcdefghijklmnopqrstuvwxyz'].map((c, i) => [c, 0x04 + i] as const),
  ...[...'1234567890'].map((c, i) => [c, 0x1e + i] as const),
  ['\n', 0x28], ['\t', 0x2b], [' ', 0x2c],
  ...[...'-=[]\\'].map((c, i) => [c, 0x2d + i] as const),
  ...[...";'`,./"].map((c, i) => [c, 0x33 + i] as const),
]);
const shifted = new Map<string, number>([
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, 0x04 + i] as const),
  ...[...'!@#$%^&*()_+{}|:"~<>?'].map((c, i) => [c, plain.get("1234567890-=[]\\;'`,./"[i]!)!] as const),
]);

/** Types a text on a US layout. `unknown` lists the characters that have no key there. */
export function textSteps(text: string): { steps: MacroStep[]; unknown: string[] } {
  const steps: MacroStep[] = [];
  const unknown = new Set<string>();
  for (const char of text.replace(/\r\n?/g, '\n').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')) {
    const code = plain.get(char) ?? shifted.get(char);
    if (code === undefined) unknown.add(char);
    else steps.push(...tapSteps(plain.has(char) ? [] : [LEFT_SHIFT], { code, mouse: false }));
  }
  return { steps, unknown: [...unknown] };
}

/** Bytes a macro takes, and all of them together. An empty one takes none. */
export const macroSize = (steps: readonly MacroStep[]) =>
  steps.length === 0 ? 0 : HEADER_SIZE + releaseHeld(steps).length * STEP_SIZE;
export const memoryUsed = (macros: Macros) => [...macros.values()].reduce((sum, steps) => sum + macroSize(steps), 0);

/**
 * An index of 100 offsets, then every macro: its event count, six zeros and four bytes
 * per event. The keyboard holds a single block, so it always carries all macros.
 */
export function macroBlock(macros: Macros): Bytes {
  if (memoryUsed(macros) > MACRO_MEMORY) throw new RangeError('Macros do not fit in the keyboard');
  const end = INDEX_SIZE + memoryUsed(macros);
  const packets = Math.floor(end / PACKET_SIZE) + (end % PACKET_SIZE ? 2 : 1);
  const out = new Uint8Array(packets * PACKET_SIZE);
  const view = new DataView(out.buffer);
  out.fill(0xff, 0, INDEX_SIZE);
  let offset = INDEX_SIZE;
  for (const [slot, raw] of [...macros].sort(([a], [b]) => a - b)) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_MACROS) throw new RangeError(`Invalid macro slot: ${slot}`);
    if (!raw.every(isMacroStep)) throw new RangeError(`Invalid step in macro ${slot}`);
    if (raw.length === 0) continue;
    const steps = releaseHeld(raw);
    view.setUint32(slot * 4, offset, true);
    view.setUint16(offset, steps.length * 2, true);
    offset += HEADER_SIZE;
    for (const { code, mouse, down, wait } of steps) {
      out[offset + 2] = code;
      out[offset + 3] = mouse ? (down ? 0x90 : 0x10) : down ? 0xb0 : 0x30;
      view.setUint16(offset + 4, wait, true);
      out[offset + 7] = 0x50;
      offset += STEP_SIZE;
    }
  }
  out[out.length - 2] = 0xaa;
  out[out.length - 1] = 0x55;
  return out;
}
