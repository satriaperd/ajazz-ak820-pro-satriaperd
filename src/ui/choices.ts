/** The values people can choose for each setting, and how the page writes them. */
import { EFFECTS, type Field } from '../protocol/jackrabbit.ts';

/** Values in the order they are shown. Each has a text named field + value, such as `music1`. */
export const CHOICES = {
  effect: EFFECTS,
  music: [0, 1, 2, 3],
  readout: [1, 2, 3, 4],
  font: [0, 2, 1],
  power: [0, 1, 2, 3],
  orientation: [1, 2],
} as const satisfies Partial<Record<Field, readonly number[]>>;

/**
 * What our own firmware shows for a value it treats the same as another one: the clock's old
 * Date format is 24h, Music and clock looks like Off, and hours of battery use read as the percentage.
 */
const SAME: Partial<Record<Field, Readonly<Record<number, number>>>> = { clock: { 3: 0 }, music: { 2: 3 }, readout: { 2: 1, 3: 1 } };
/** The choice that stands for a stored value. */
export const shownAs = (field: Field, value: number, ownFirmware: boolean): number =>
  (ownFirmware ? SAME[field]?.[value] : undefined) ?? value;

/** How the clock is written: 24 hours, 12 hours, with the date (Jackrabbit only), or not at all. */
export type ClockFormat = '24' | '12' | 'date' | 'off';

/** The keyboard keeps format and seconds in one number; people choose them apart, as in its menu. */
export function clockParts(mode: number): { format: ClockFormat; seconds: boolean } {
  return { format: mode === 2 ? 'off' : mode === 3 ? 'date' : mode === 1 || mode === 5 ? '12' : '24', seconds: mode < 2 };
}
/** The way back: the number the keyboard stores. */
export const clockMode = (format: ClockFormat, seconds: boolean): number =>
  format === 'off' ? 2 : format === 'date' ? 3 : format === '12' ? (seconds ? 1 : 5) : seconds ? 0 : 4;

/** Numbers as the keyboard's menu writes them, so both always agree. */
export const degrees = (hue: number) => Math.floor((hue * 360) / 256);
export const percent = (value: number, top: number) => Math.floor((value * 100 + Math.floor(top / 2)) / top);

/** Effects that use the chosen hue in firmware without choices per effect (`light-options.ts`), or that have none; the others bring their own colours. From the firmware's effect code. */
export const USES_HUE: ReadonlySet<number> = new Set([1, 2, 3, 22, 19, 15, 16, 17, 18, 13, 12]);
/** Effects that stand still, or that only follow typing. */
export const NO_SPEED: ReadonlySet<number> = new Set([1, 10, 20]);
/** Effects whose colours can't be changed at all. */
export const FIXED_COLORS: ReadonlySet<number> = new Set([20, 21]);
/** Effects that answer key presses. */
export const FOLLOWS_TYPING: ReadonlySet<number> = new Set([10, 15, 16, 17, 18]);
/** This one keeps its second colour, as a distance from the first, in the speed setting. */
export const TWO_COLORS = 2;
