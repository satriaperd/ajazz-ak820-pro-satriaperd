/** What the pages hold back until Save, worked out without the page itself. */
import { type CapsRole, CAPS_LOCK, codeAt, type Field, isFnCode, type KeyChange, LAYERS, MATRIX, type Settings, type Wiring } from '../protocol/jackrabbit.ts';

/* What the pages hold back until Save, worked out without the page itself. */

/** Effects and colours first: the keyboard may adjust the rest when they change. */
const ORDER: readonly Field[] = ['lights', 'effect', 'hue', 'saturation', 'brightness', 'speed'];

/** Settings that were changed but not saved. */
export type SettingsDraft = Partial<Settings>;

/** The draft with `values` added, without what the keyboard has anyway. */
export function editSettings(draft: SettingsDraft, values: SettingsDraft, stored: Settings | null): SettingsDraft {
  const entries = Object.entries({ ...draft, ...values }) as [Field, number][];
  return Object.fromEntries(entries.filter(([field, value]) => stored?.[field] !== value));
}
/** The changes in the order they should be sent. */
export function inOrder(draft: SettingsDraft): [Field, number][] {
  const entries = Object.entries(draft) as [Field, number][];
  const rank = ([field]: [Field, number]) => (ORDER.includes(field) ? ORDER.indexOf(field) : ORDER.length);
  return entries.sort((a, b) => rank(a) - rank(b));
}

/** What the keys would do with these steps applied. The original stays as it is. */
export function withChanges(wiring: Wiring, steps: readonly (readonly KeyChange[])[]): Wiring {
  const next: Wiring = { layers: wiring.layers.map((codes) => [...codes]), knob: wiring.knob.map((turn) => ({ ...turn })) };
  for (const { layer, at, code } of steps.flat()) {
    if (typeof at === 'number') next.layers[layer]![at] = code;
    else next.knob[layer]![at] = code;
  }
  return next;
}

/** Everything that can get another function: all keys and both directions of the knob. */
const SPOTS: readonly KeyChange['at'][] = [...MATRIX.values(), 'left', 'right'];
/** What has to be sent to get from one state to the other. */
export function keyDifferences(stored: Wiring, wanted: Wiring): KeyChange[] {
  return Array.from({ length: LAYERS }, (_, layer) => layer).flatMap((layer) =>
    SPOTS.filter((at) => codeAt(stored, layer, at) !== codeAt(wanted, layer, at)).map((at) => ({ layer, at, code: codeAt(wanted, layer, at) })));
}

/** Caps Lock may be a locked Fn key, which only its own command can change; everything else goes key by key. */
export function keyPlan(stored: Wiring, wanted: Wiring): { caps: Exclude<CapsRole, 'other'> | null; keys: KeyChange[] } {
  const changes = keyDifferences(stored, wanted);
  const isCaps = ({ layer, at }: KeyChange) => at === CAPS_LOCK && layer % 2 === 0;
  if (changes.some((change) => isCaps(change) && isFnCode(change.code))) return { caps: 'fn', keys: changes.filter((change) => !isCaps(change)) };
  const locked = changes.some((change) => isCaps(change) && isFnCode(codeAt(stored, change.layer, change.at)));
  return { caps: locked ? 'caps' : null, keys: changes.filter((change) => !(locked && isCaps(change) && change.code === CAPS_CODE)) };
}
/** The code of a normal Caps Lock, and the changes that give Caps Lock one of its two roles on both sides of the switch. */
export const CAPS_CODE = 0x39;
export const capsChanges = (role: Exclude<CapsRole, 'other'>): KeyChange[] =>
  [0, 2].map((layer) => ({ layer, at: CAPS_LOCK, code: role === 'caps' ? CAPS_CODE : 0x5220 | (layer + 1) }));
