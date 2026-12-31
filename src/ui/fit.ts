/** The "fill, fit or stretch" choice for pictures that aren't square. media/fit.ts does the arithmetic. */
import { type Fit, isSquare } from '../media/fit.ts';
import type { TextKey, Values } from './i18n.ts';

/** What each choice does, in a sentence. */
const HINTS: Record<Fit, TextKey> = { cover: 'fitCoverHint', contain: 'fitContainHint', stretch: 'fitStretchHint' };

/** Says when a picture isn't square like the screen, and what each way of placing it does. */
export function renderFit(field: HTMLElement, size: { width: number; height: number }, t: (key: TextKey, values?: Values) => string): void {
  field.hidden = isSquare(size.width, size.height);
  const chosen = field.querySelector<HTMLInputElement>('input:checked')!.value as Fit;
  field.querySelector('.fit-note')!.textContent = t('fitNote', { width: size.width, height: size.height });
  field.querySelector('.hint')!.textContent = t(HINTS[chosen]);
}
