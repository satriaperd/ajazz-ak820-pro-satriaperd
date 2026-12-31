/** Buttons that show their own progress. */
import { icon } from './toast.ts';

/** Ready to be pressed, at work, or just finished. */
export type Look = 'idle' | 'working' | 'done';

/** Sets a button's text and shows a spinner or check mark, redrawing only when something changed. */
export function setButton(button: HTMLButtonElement, label: string, look: Look = 'idle') {
  button.classList.toggle('working', look === 'working');
  button.classList.toggle('done', look === 'done');
  const signature = `${look}|${label}`;
  if (button.dataset.now === signature) return;
  button.dataset.now = signature;
  const spinner = document.createElement('span');
  spinner.className = 'spinner';
  const before = look === 'working' ? [spinner] : look === 'done' ? [icon('check')] : [];
  button.replaceChildren(...before, label);
}
