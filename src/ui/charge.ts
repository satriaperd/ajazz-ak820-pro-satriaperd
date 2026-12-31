/** Estimates how full the battery is while it charges, and how long it still takes. */
import type { Battery } from '../protocol/jackrabbit.ts';
import { load, save } from './storage.ts';

/*
 * How full the battery is while it charges. The firmware leaves that open after every restart, and
 * switching to the cable is one: charging lifts the voltage, so its usual curve doesn't hold.
 * Two recorded charges from empty (jdlien/ak820-pro, history/battery-2026-09-25 and -10-01) agree
 * within minutes on how the voltage climbs, and the firmware's own charging model says what follows.
 */

/** The radio chip's voltage reading while charging, and the minutes a charge from empty takes to get there. */
const CLIMB = [
  [0, 0], [34, 12], [52, 25], [59, 35], [65, 46], [71, 57], [76, 66], [81, 79], [84, 90], [87, 101], [90, 124],
  [92, 146], [93, 165], [94, 178], [95, 192], [96, 208], [98, 226], [100, 241],
] as const;
/** From here on the reading stays at 100 and says nothing more. */
const TOP = 100;

/* The firmware's model (battery_tail.h), in percent and minutes: even at first, slowing down from the knee. */
const PER_MINUTE = 13.3 / 60;
/** Where the even part ends, and the curve of the slower part after it. */
const KNEE = 53.3;
const TAIL_MINUTES = 313;
const TAIL_END = 130.18;
const TAIL_TAU = 5.78047 * 60;
const KNEE_MINUTES = KNEE / PER_MINUTE;
const TOTAL_MINUTES = KNEE_MINUTES + TAIL_MINUTES;
/** The recorded charges started a little below what the firmware calls 0%. */
const BELOW_ZERO = 3;
/** Only the keyboard itself can tell that it is full. */
const MOST = 99;

/** How long a charge from 0% takes to reach a level, and the other way round. */
const minutesAt = (level: number) =>
  level < KNEE ? Math.max(level, 0) / PER_MINUTE : KNEE_MINUTES - TAIL_TAU * Math.log((TAIL_END - level) / (TAIL_END - KNEE));
/** The level after this many minutes of charging from 0%. */
const levelAt = (minutes: number) =>
  minutes < KNEE_MINUTES ? minutes * PER_MINUTE
  : Math.min(MOST, TAIL_END - (TAIL_END - KNEE) * Math.exp(-(minutes - KNEE_MINUTES) / TAIL_TAU));

/** The level that belongs to a voltage reading, by drawing straight lines between the recorded points. */
function levelFrom(reading: number): number {
  const next = Math.max(1, CLIMB.findIndex(([r]) => r >= reading));
  const [[r0, m0], [r1, m1]] = [CLIMB[next - 1]!, CLIMB[next]!];
  return Math.max(0, (m0 + ((reading - r0) / (r1 - r0)) * (m1 - m0)) * PER_MINUTE - BELOW_ZERO);
}
/** Reached by the time the reading stops climbing. */
const AT_TOP = levelFrom(TOP);

/** What the page shows while charging. */
export interface Charge {
  percent: number;
  /** The percentage is the least it can be, and the minutes are the most it can take. */
  atLeast: boolean;
  /** Until the battery is full. */
  minutes: number;
}

/** The last estimate, so it can go on after the reading has reached its top. */
interface Mark { bootAt: number; at: number; level: number; atLeast: boolean }
/** Where the last estimate is kept; the tests use a variable instead of the browser's storage. */
export interface MarkStore { load(): string | null; save(mark: string): unknown }

/** Start times this close together are the same start of the keyboard. */
const SAME_BOOT_MS = 60_000;

/** Follows one charge from look to look. */
export class ChargeWatch {
  readonly #store: MarkStore;
  constructor(store: MarkStore) {
    this.#store = store;
  }

  /** Null unless the battery is charging and something is known about it. */
  look(battery: Battery, now: number): Charge | null {
    if (battery.supply !== 'charging') return null;
    if (battery.level !== null) return this.#charge(Math.min(battery.level, MOST), false);
    const bootAt = now - battery.uptimeMs;
    const last = this.#last(bootAt, now);
    const { reading } = battery;
    let level: number;
    let atLeast: boolean;
    if (reading !== null && reading < TOP) {
      level = levelFrom(reading);
      atLeast = false;
      // The reading only comes in whole steps and wavers between them; a charge doesn't go back.
      if (last && !last.atLeast && last.level > level && last.level - level < 5) level = last.level;
    } else if (last) {
      ({ level, atLeast } = last);
      if (reading !== null && level < AT_TOP) level = AT_TOP;
    } else if (reading !== null) {
      [level, atLeast] = [AT_TOP, true];
    } else return null;
    this.#store.save(JSON.stringify({ bootAt, at: now, level, atLeast } satisfies Mark));
    return this.#charge(level, atLeast);
  }

  /** The estimate for a level. */
  #charge(level: number, atLeast: boolean): Charge {
    return { percent: Math.floor(level), atLeast, minutes: Math.max(0, Math.round(TOTAL_MINUTES - minutesAt(level))) };
  }

  /** Where the last estimate would be by now, if the keyboard has not restarted since. */
  #last(bootAt: number, now: number): Mark | null {
    try {
      const mark = JSON.parse(this.#store.load() ?? 'null') as Mark | null;
      if (!mark || ![mark.bootAt, mark.at, mark.level].every(Number.isFinite)) return null;
      if (Math.abs(mark.bootAt - bootAt) > SAME_BOOT_MS || mark.at > now) return null;
      return { ...mark, level: Math.max(mark.level, levelAt(minutesAt(mark.level) + (now - mark.at) / 60_000)) };
    } catch {
      return null;
    }
  }
}

/** The app's own watch, which survives closing the page. */
const watch = new ChargeWatch({ load: () => load('charge'), save: (mark) => save('charge', mark) });
export const chargeOf = (battery: Battery): Charge | null => watch.look(battery, Date.now());
