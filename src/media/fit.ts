/** Places a picture of any shape on the square screen. */
import { SCREEN_SIDE } from '../protocol/packets.ts';

/** Fill cuts the edges off, fit leaves black bars, stretch changes the shape. */
export type Fit = 'cover' | 'contain' | 'stretch';

/** Where a picture of this size goes on the square screen. */
export function placement(width: number, height: number, fit: Fit): { x: number; y: number; width: number; height: number } {
  if (fit === 'stretch') return { x: 0, y: 0, width: SCREEN_SIDE, height: SCREEN_SIDE };
  const scale = (fit === 'cover' ? Math.max : Math.min)(SCREEN_SIDE / width, SCREEN_SIDE / height);
  const [w, h] = [width * scale, height * scale];
  return { x: (SCREEN_SIDE - w) / 2, y: (SCREEN_SIDE - h) / 2, width: w, height: h };
}

/** Whether the choice makes a difference: less than one pixel on the screen doesn't. */
export const isSquare = (width: number, height: number) =>
  Math.abs(width - height) / Math.max(width, height) < 1 / SCREEN_SIDE;
