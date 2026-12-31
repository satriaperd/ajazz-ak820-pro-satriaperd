/** The drawn keyboard that several pages use: one button per key, for mouse, touch and arrow keys. */
import { KNOB } from '../protocol/jackrabbit.ts';
import { KEYS, type KeySpec } from '../protocol/layout.ts';

/** The knob, for the pages that treat pressing it as a key. */
export const KNOB_KEY: KeySpec = { index: KNOB, label: '', usage: 0, x: 15.397, y: 0, w: 1.005, fnLocked: true };

/** The picture of the keyboard. Each key is a button; arrow keys move between them. */
export class KeyboardMap {
  readonly #host: HTMLElement;
  readonly #keys: readonly KeySpec[];
  readonly #buttons = new Map<number, HTMLButtonElement>();

  constructor(host: HTMLElement, onPick: (key: KeySpec) => void, options: { drag?: boolean; extra?: readonly KeySpec[] } = {}) {
    this.#host = host;
    this.#keys = [...KEYS, ...(options.extra ?? [])];
    host.classList.add('keys');
    for (const key of this.#keys) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'key';
      button.tabIndex = key === KEYS[0] ? 0 : -1;
      button.style.setProperty('--x', String(key.x));
      button.style.setProperty('--y', String(key.y));
      button.style.setProperty('--w', String(key.w));
      const label = document.createElement('span');
      label.textContent = key.label;
      button.append(label);
      if (options.drag) {
        // Enter and Space arrive as clicks without a pointer.
        button.addEventListener('click', (event) => event.detail === 0 && onPick(key));
      } else {
        button.addEventListener('click', () => onPick(key));
      }
      button.addEventListener('focus', () => this.#rove(button));
      this.#buttons.set(key.index, button);
      host.append(button);
    }
    host.addEventListener('keydown', (event) => this.#move(event));
    if (options.drag) this.#paintOnDrag(onPick);
  }

  /** Whether the keys can be clicked. */
  set interactive(on: boolean) {
    this.#host.inert = !on;
  }

  /** Calls `draw` for every key, so a page can set colours and labels. */
  each(draw: (key: KeySpec, button: HTMLButtonElement) => void) {
    for (const key of this.#keys) draw(key, this.#buttons.get(key.index)!);
  }

  /** Lets the user draw over several keys in one stroke, for colouring keys. */
  #paintOnDrag(onPick: (key: KeySpec) => void) {
    let last: { x: number; y: number; key?: KeySpec } | null = null;
    const pickAt = (x: number, y: number) => {
      const button = document.elementFromPoint(x, y)?.closest('button');
      const key = this.#keys.find((k) => this.#buttons.get(k.index) === button);
      if (key && key !== last?.key) onPick(key);
      last = { x, y, key };
    };
    this.#host.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      last = null;
      pickAt(event.clientX, event.clientY);
    });
    addEventListener('pointermove', (event) => {
      if (!last) return;
      if (!(event.buttons & 1)) {
        last = null;
        return;
      }
      // A quick stroke reports few points, so walk the line between them.
      const from = last;
      const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 8));
      for (let i = 1; i <= steps; i++) pickAt(from.x + (dx * i) / steps, from.y + (dy * i) / steps);
    });
    for (const end of ['pointerup', 'pointercancel', 'blur']) addEventListener(end, () => (last = null));
  }

  /** Only one key at a time can be reached with Tab; the arrow keys go on from there. */
  #rove(current: HTMLButtonElement) {
    for (const button of this.#buttons.values()) button.tabIndex = button === current ? 0 : -1;
  }

  /** Moves to the nearest key in the direction of the arrow. */
  #move(event: KeyboardEvent) {
    const from = this.#keys.find((key) => this.#buttons.get(key.index) === document.activeElement);
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!from || !step) return;
    event.preventDefault();
    const [dx, dy] = step as [number, number];
    const middle = (key: KeySpec) => key.x + key.w / 2;
    const distance = (key: KeySpec) => {
      const x = middle(key) - middle(from);
      const y = key.y - from.y;
      const ahead = dx ? x * dx : y * dy;
      if (ahead <= 0.3) return Infinity;
      return dx ? ahead + Math.abs(y) * 20 : ahead * 5 + Math.abs(x);
    };
    const next = this.#keys.reduce((best, key) => (distance(key) < distance(best) ? key : best), from);
    if (distance(next) < Infinity) this.#buttons.get(next.index)!.focus();
  }
}

/** Shows a light colour on a key, keeping its label readable. Null is an unlit key. */
export function lightKey(button: HTMLElement, color: readonly number[] | null) {
  button.classList.toggle('lit', color !== null);
  if (!color) return;
  const [r, g, b] = color as [number, number, number];
  button.style.setProperty('--led', `rgb(${r} ${g} ${b})`);
  button.classList.toggle('pale', r * 0.299 + g * 0.587 + b * 0.114 > 140);
}
