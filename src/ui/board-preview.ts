/** The picture of the keyboard on the lights page: it lights up as the settings on the page say. */
import { KEYS } from '../protocol/layout.ts';
import { BoardLights, type BoardLight, FRAME, onScreen } from './board-effects.ts';
import { FOLLOWS_TYPING } from './choices.ts';
import { usageFromCode } from './key-names.ts';
import { KeyboardMap, lightKey } from './keyboard-map.ts';

/** A key without light, as the picture draws it. */
const DARK = 38;
/** Longest wait between pictures, and the most catching up after a pause. */
const [DRAW_MS, CATCH_UP] = [30, 12];
/** Without typing for this long, the picture types by itself. */
const [ALONE_MS, TYPE_MS] = [2500, 260];
/** What stands in for the movement when less of it is wanted. */
const STILL_STEPS = 90;

/** Where each letter's light is; the picture types only letters. */
const LETTERS = KEYS.flatMap((key, led) => (/^[A-Z]$/.test(key.label) ? [led] : []));

/** The drawn keyboard on the lighting page. */
export class BoardPreview {
  readonly #map: KeyboardMap;
  readonly #still = matchMedia('(prefers-reduced-motion: reduce)');
  #lights = new BoardLights();
  #light: BoardLight | null = null;
  #on = false;
  #visible = false;
  #frame = 0;
  #last = 0;
  #owed = 0;
  #drawn = 0;
  #typed = -Infinity;
  #pretend = 0;

  /** `onPick` hears clicks on keys; when it answers true, the click was no key press. */
  constructor(host: HTMLElement, onPick: (led: number) => boolean) {
    this.#map = new KeyboardMap(host, (key) => {
      const led = KEYS.indexOf(key);
      if (!onPick(led)) this.#press(led);
    });
    this.#still.addEventListener('change', () => this.#run());
    addEventListener('keydown', (event) => {
      if (!this.#visible || event.repeat || (event.target instanceof HTMLInputElement && event.target.type === 'text')) return;
      const usage = usageFromCode(event.code);
      const led = KEYS.findIndex((key) => key.usage === usage);
      if (led >= 0) this.#press(led);
    });
  }

  /** Whether the user asked for less motion; then a single picture stands in for the effect. */
  get still() {
    return this.#still.matches;
  }

  /** What to show; null while the lights are off. */
  set(light: BoardLight | null) {
    const same = JSON.stringify(light) === JSON.stringify(this.#light);
    this.#light = light;
    if (!same || !light) this.#run();
  }
  /** Says which keys are chosen, for those who can't see their colour; null when none can be. */
  mark(chosen: readonly number[] | null) {
    this.#map.each((key, button) => {
      if (chosen) button.setAttribute('aria-pressed', String(chosen.includes(KEYS.indexOf(key))));
      else button.removeAttribute('aria-pressed');
    });
  }
  /** Runs only while the page is open. */
  show(visible: boolean) {
    this.#visible = visible;
    this.#run();
  }

  /** Lets the effect react to a key, clicked or typed. */
  #press(led: number) {
    this.#typed = performance.now();
    if (!this.#light) return;
    this.#lights.press(led, this.#light.effect);
    if (this.#still.matches) {
      for (let i = 0; i < 6; i++) this.#lights.step(this.#light);
      this.#draw();
    }
  }

  /** Starts or stops the animation, whichever the page and the settings ask for. */
  #run() {
    const moving = this.#visible && this.#light !== null && !this.#still.matches;
    if (!moving) {
      cancelAnimationFrame(this.#frame);
      this.#on = false;
      if (!this.#visible) return;
      if (this.#light) this.#pose(this.#light);
      return this.#draw();
    }
    if (this.#on) return;
    this.#on = true;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame((now) => this.#tick(now));
  }

  /** One browser frame: catches up with the firmware's steps, then draws. */
  #tick(now: number) {
    const light = this.#light!;
    this.#frame = requestAnimationFrame((next) => this.#tick(next));
    this.#owed = Math.min(CATCH_UP, this.#owed + Math.max(0, now - this.#last) / FRAME);
    this.#last = now;
    if (now - this.#drawn < DRAW_MS) return;
    this.#drawn = now;
    if (FOLLOWS_TYPING.has(light.effect) && now - this.#typed > ALONE_MS && now - this.#pretend > TYPE_MS) {
      this.#pretend = now;
      this.#lights.press(LETTERS[Math.floor(Math.random() * LETTERS.length)]!, light.effect);
    }
    for (; this.#owed >= 1; this.#owed--) this.#lights.step(light);
    this.#draw();
  }

  /** One moment of the effect, always the same. */
  #pose(light: BoardLight) {
    this.#lights = new BoardLights(1);
    for (let i = 0; i < STILL_STEPS; i++) {
      if (FOLLOWS_TYPING.has(light.effect) && i % 12 === 0) this.#lights.press(LETTERS[(i * 5) % LETTERS.length]!, light.effect);
      this.#lights.step(light);
    }
  }

  /** Puts the colours on the drawn keys. */
  #draw() {
    const { rgb } = this.#lights;
    this.#map.each((key, button) => {
      const at = KEYS.indexOf(key) * 3;
      if (!this.#light || !(rgb[at]! | rgb[at + 1]! | rgb[at + 2]!)) return lightKey(button, null);
      const color = onScreen([rgb[at]!, rgb[at + 1]!, rgb[at + 2]!], this.#light.brightness);
      // The key itself stays visible under a weak light.
      const own = DARK * (1 - Math.max(...color) / 255);
      lightKey(button, color.map((part) => Math.round(part + own)));
    });
  }
}
