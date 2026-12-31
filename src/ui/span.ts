/** Lengths of time in words. */
import type { TextKey, Values } from './i18n.ts';

/** A rough length of time as people say it. */
export function spanText(seconds: number, t: (key: TextKey, values?: Values) => string): string {
  return seconds < 90 ? t('spanSeconds', { count: Math.max(1, Math.round(seconds)) }) : t('spanMinutesOnly', { count: Math.round(seconds / 60) });
}
