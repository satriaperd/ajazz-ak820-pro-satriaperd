/** Decides which frames of an animation are sent and how long each stays. */
import { MAX_DELAY_MS, MIN_DELAY_MS } from '../protocol/packets.ts';

/** One picture as the keyboard will show it. */
export interface PlannedFrame {
  /** Index of the frame in the source file. */
  source: number;
  delayMs: number;
}

/** Browsers play GIF frames declared as 0–10 ms at 100 ms; do the same. */
const normalize = (ms: number) => (Number.isFinite(ms) && ms > 10 ? ms : 100);

/** How long one frame can stay on the screen. */
export interface DelayRange { min: number; max: number }

/**
 * Fits a source animation into what the keyboard can hold: at most `maxFrames`
 * frames within `range` (Ajazz's own firmware: 30–500 ms). Keeps the playing time whenever it can.
 */
export function planFrames(
  sourceDelays: readonly number[], maxFrames: number, range: DelayRange = { min: MIN_DELAY_MS, max: MAX_DELAY_MS },
): PlannedFrame[] {
  if (sourceDelays.length <= 1) return sourceDelays.length ? [{ source: 0, delayMs: 0 }] : [];
  const delays = sourceDelays.map(normalize);

  if (delays.every((d) => d >= range.min)) {
    // A long pause becomes the same picture shown several times.
    const repeats = delays.map((d) => Math.ceil(d / range.max));
    if (repeats.reduce((a, b) => a + b, 0) <= maxFrames) {
      return delays.flatMap((d, source) =>
        Array.from({ length: repeats[source]! }, () => ({ source, delayMs: d / repeats[source]! })),
      );
    }
  }

  // Too many or too short frames: sample the timeline at even steps.
  const total = delays.reduce((a, b) => a + b, 0);
  const count = Math.max(1, Math.min(maxFrames, Math.floor(total / range.min)));
  const step = total / count;
  const planned: PlannedFrame[] = [];
  let source = 0;
  let end = delays[0]!;
  for (let i = 0; i < count; i++) {
    const at = (i + 0.5) * step;
    while (at >= end && source < delays.length - 1) end += delays[++source]!;
    planned.push({ source, delayMs: Math.min(range.max, step) });
  }
  return planned;
}
