/** The notices in the corner, and the icons they share with the rest of the page. */
import type { TextKey, Values } from './i18n.ts';
import { play } from './motion.ts';

/** How a notice looks, and how long it stays. */
export type Tone = 'good' | 'info' | 'warn' | 'bad';

/** A notice as the app asks for it. The text is a key, so it follows a change of language. */
export interface Notice {
  tone: Tone;
  key: TextKey;
  values?: Values;
  action?: { key: TextKey; run: () => void };
}

/** The icon of each tone. */
const ICONS: Record<Tone, string> = { good: 'check', info: 'info', warn: 'alert', bad: 'alert' };
/** Problems stay until closed; confirmations leave on their own. */
const LIFETIME_MS: Record<Tone, number> = { good: 5000, info: 6000, warn: 12000, bad: Infinity };
/** More than this would cover the page, so the oldest goes. */
const MAX_VISIBLE = 3;

/** An icon from the sprite at the top of index.html. */
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

/** A notice on the page, and what is needed to rewrite or close it. */
interface Entry { notice: Notice; el: HTMLElement; write: () => void; stop: () => void }

/** All notices on the page. */
export class Toasts {
  readonly #host: HTMLElement;
  readonly #t: (key: TextKey, values?: Values) => string;
  #entries: Entry[] = [];

  constructor(host: HTMLElement, t: (key: TextKey, values?: Values) => string) {
    this.#host = host;
    this.#t = t;
  }

  /** Adds a notice. */
  show(notice: Notice) {
    // The same message again replaces the old one instead of piling up.
    this.close(notice.key);
    // Only the latest confirmation matters; problems may stand side by side.
    if (notice.tone === 'good') {
      for (const e of this.#entries.filter((x) => x.notice.tone === 'good')) this.#remove(e);
    }
    while (this.#entries.length >= MAX_VISIBLE) this.#remove(this.#entries[0]!);

    const el = document.createElement('div');
    el.className = `toast ${notice.tone}`;
    el.setAttribute('role', notice.tone === 'bad' ? 'alert' : 'status');
    const text = document.createElement('p');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.append(icon('close'));
    el.append(icon(ICONS[notice.tone]), text);
    let action: HTMLButtonElement | undefined;
    if (notice.action) {
      action = document.createElement('button');
      action.type = 'button';
      action.className = 'toast-action';
      el.append(action);
    }
    el.append(close);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => clearTimeout(timer);
    const start = () => {
      stop();
      const life = LIFETIME_MS[notice.tone];
      if (Number.isFinite(life)) timer = setTimeout(() => this.#remove(entry), life);
    };
    const entry: Entry = {
      notice,
      el,
      stop,
      write: () => {
        text.textContent = this.#t(notice.key, notice.values);
        close.setAttribute('aria-label', this.#t('dismiss'));
        if (action) action.textContent = this.#t(notice.action!.key);
      },
    };
    entry.write();
    close.addEventListener('click', () => this.#remove(entry));
    action?.addEventListener('click', () => {
      this.#remove(entry);
      notice.action!.run();
    });
    // Give people time to read and reach the buttons.
    el.addEventListener('pointerenter', stop);
    el.addEventListener('pointerleave', start);
    el.addEventListener('focusin', stop);
    el.addEventListener('focusout', start);

    this.#entries.push(entry);
    this.#host.append(el);
    play(el, [{ opacity: 0, transform: 'translateY(16px) scale(.97)' }, { opacity: 1, transform: 'none' }], 260);
    start();
  }

  /** Closes the notice with this text, if there is one. */
  close(key: TextKey) {
    for (const entry of this.#entries.filter((e) => e.notice.key === key)) this.#remove(entry);
  }

  /** Old results would contradict whatever starts now. */
  clear() {
    for (const entry of [...this.#entries]) this.#remove(entry);
  }

  /** Writes every open notice in the language now chosen. */
  translate() {
    for (const entry of this.#entries) entry.write();
  }

  /** Lets a notice slide out. */
  #remove(entry: Entry) {
    if (!this.#entries.includes(entry)) return;
    this.#entries = this.#entries.filter((e) => e !== entry);
    entry.stop();
    const leaving = play(entry.el, [{ opacity: 1 }, { opacity: 0, transform: 'translateX(24px)' }], 160, 'ease-in');
    if (leaving) leaving.finished.finally(() => entry.el.remove());
    else entry.el.remove();
  }
}
