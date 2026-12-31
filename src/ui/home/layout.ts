/**
 * Lays out the owner's home screen the way the firmware does (firmware/theme, graphics/theme.c):
 * the same tiles at the same places, so the preview matches the keyboard pixel for pixel.
 */
import { FONTS, MONTH_WIDTHS } from './tiles.ts';

/** The rows of tiles in tiles.png. */
type Font = keyof typeof FONTS;
/** Tile 0 of every font is blank. */
export type Tile = [font: Font, tile: number, x: number, y: number];

/** Everything the home screen shows. */
export interface HomeScreen {
  now: Date;
  mac: boolean;
  /** Clock mode as the keyboard stores it; 2 is off. */
  clock: number;
  date: boolean;
  /** Percent, or null while the keyboard can't tell. */
  battery: number | null;
  charging: boolean;
  batteryIconOnly: boolean;
  /** A song takes the place of the clock. */
  song: { title: string; time: string } | null;
}

/** Places of single tiles in their font: the icons, and the colon among the clock's digits. */
const MODE_MAC = 1;
const MODE_WINDOWS = 2;
const WIRED = 3;
const BATTERY = 12;
const BATTERY_CHARGING = 17;
const COLON = 11;
/** A longer song title is cut off here, in pixels. */
const TITLE_WIDTH = 112;

/** The tile of a number's last digit. */
const digit = (value: number) => (Math.floor(value) % 10) + 1;

/** Every tile of the screen, in the order they are drawn. */
export function homeTiles(s: HomeScreen): Tile[] {
  const tiles: Tile[] = [['icon', s.mac ? MODE_MAC : MODE_WINDOWS, 8, 8], ['icon', WIRED, 28, 8]];

  const step = s.battery === null ? 0 : Math.floor((s.battery + 12) / 25);
  tiles.push(['icon', (s.charging ? BATTERY_CHARGING : BATTERY) + step, 104, 8]);
  if (s.battery !== null && !s.batteryIconOnly) {
    const text = `${s.battery}%`;
    [...text].forEach((char, i) => tiles.push(['percent', char === '%' ? 11 : digit(Number(char)), 78 + (4 - text.length + i) * 6, 12]));
  }

  if (s.song) {
    const { title, time } = s.song;
    // A title that fits is centred; a longer one starts at the left and scrolls.
    const left = title.length * 7 < TITLE_WIDTH ? 8 + Math.trunc((TITLE_WIDTH - title.length * 7) / 2) : 8;
    [...title.slice(0, TITLE_WIDTH / 7)].forEach((char, i) => tiles.push(['title', char.charCodeAt(0) - 32, left + i * 7, 48]));
    [...time].forEach((char, i) =>
      tiles.push(['percent', { '-': 12, ':': 13, '/': 14 }[char] ?? digit(Number(char)), 64 - time.length * 3 + i * 6, 70]));
    return tiles;
  }

  if (s.clock === 2 || s.clock === 3) return tiles;
  const seconds = s.clock < 2;
  const twelve = s.clock === 1 || s.clock === 5;
  const [h, m, sec] = [s.now.getHours(), s.now.getMinutes(), s.now.getSeconds()];
  const hour = twelve ? h % 12 || 12 : h;
  const lead = hour >= 10 || !twelve;
  const cells = [...(lead ? [digit(hour / 10)] : seconds ? [0] : []), digit(hour), COLON, digit(m / 10), digit(m)];
  if (seconds) cells.push(COLON, digit(sec / 10), digit(sec));
  const [am, pm] = h < 12 ? [2, 3] : [1, 4];
  const shift = twelve ? 0 : 5;

  if (seconds) {
    const y = s.date ? 49 : 57;
    cells.forEach((cell, i) => tiles.push(['clockS', cell, 15 + shift + i * 11, y]));
    if (twelve) tiles.push(['ampm', am, 107, y], ['ampm', pm, 107, y + 9]);
  } else {
    const y = s.date ? 44 : 52;
    const left = 64 - Math.trunc((cells.length * 18 + (twelve ? 14 : 0)) / 2);
    cells.forEach((cell, i) => tiles.push(['clockL', cell, left + i * 18, y]));
    const beside = left + cells.length * 18 + 2;
    if (twelve) tiles.push(['ampm', am, beside, y + 4], ['ampm', pm, beside, y + 15]);
  }

  if (s.date) {
    const month = s.now.getMonth();
    const day = String(s.now.getDate());
    const right = seconds ? 104 + shift : 64 + Math.trunc((MONTH_WIDTHS[month]! + (day.length + 5) * 5) / 2);
    const y = seconds ? 70 : 71;
    [...day, ',', ...String(s.now.getFullYear())].forEach((char, i, text) =>
      tiles.push(['date', char === ',' ? 11 : digit(Number(char)), right - (text.length - i) * 5, y]));
    tiles.push(['month', month + 1, right - (5 + day.length) * 5 - FONTS.month.w, y]);
  }
  return tiles;
}
