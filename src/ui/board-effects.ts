/**
 * The light effects of our own firmware, computed the way the keyboard computes them: a port of QMK's and
 * Jackrabbit's effect code (GPL-2.0-or-later), with their 8-bit arithmetic and their random numbers.
 */
import { DEFAULT_OPTIONS, type EffectOptions, GOES_ROUND, type LightOptions, type Stop } from '../protocol/light-options.ts';
import { CIE, EASE, LED_X, LED_Y, LEVELS, MATRIX_AT, NOISE } from './board-effects-tables.ts';

/** The settings an effect is drawn with. */
export interface BoardLight {
  effect: number;
  hue: number;
  saturation: number;
  brightness: number;
  speed: number;
  /** What is chosen for single effects; firmware without these choices has none. */
  options?: LightOptions;
}

/** How many lights there are. */
const COUNT = LED_X.length;
/** The keyboard draws about this often. */
export const FRAME = 16;
/** How many key presses the firmware remembers at once. */
const HITS = 8;
/** The middle of the keyboard in QMK's light coordinates, and the size of the key matrix. */
const [CENTER_X, CENTER_Y] = [112, 32];
const [COLS, ROWS] = [15, 6];
/** Light by place in the matrix; the matrix has places without a key. */
const LED_AT = Array.from({ length: COLS * ROWS }, (_, at) => MATRIX_AT.indexOf(at));

/** The firmware counts in 8 bits: wrap around, scale by n/256, and add or subtract without leaving 0–255. */
const u8 = (n: number) => n & 0xff;
const scale8 = (n: number, by: number) => (n * by) >> 8;
const add = (a: number, b: number) => Math.min(255, a + b);
const sub = (a: number, b: number) => Math.max(0, a - b);
const root = (n: number) => Math.floor(Math.sqrt(n));

/** FastLED's sin8: a sine from 0 to 255 for an angle of 0 to 255, by four straight lines per quarter. */
const WAVE = [0, 49, 49, 41, 90, 27, 117, 10] as const;
function sin8(theta: number): number {
  let offset = theta & 0x40 ? 255 - theta : theta;
  offset &= 0x3f;
  const part = (offset & 0x0f) + (theta & 0x40 ? 1 : 0);
  const section = (offset >> 4) * 2;
  const y = ((WAVE[section + 1]! * part) >> 4) + WAVE[section]!;
  return u8((theta & 0x80 ? -y : y) + 128);
}
/** Up and down again once while `time` goes round. */
const breath = (time: number) => u8(Math.abs(sin8(time >> 1) - 128) * 2);

/** FastLED's atan2_8: the direction of a point, 0 to 255 for a full turn. */
function angle(dy: number, dx: number): number {
  if (dy === 0) return dx >= 0 ? 0 : 128;
  const up = Math.abs(dy);
  const a = dx >= 0 ? 32 - Math.trunc((32 * (dx - up)) / (dx + up)) : 96 - Math.trunc((32 * (dx + up)) / (up - dx));
  return u8(dy < 0 ? -a : a);
}

/** Red, green and blue. */
type Rgb = readonly [number, number, number];

/** QMK's colour from hue, saturation and brightness: amounts of light. */
export function light(hue: number, saturation: number, value = 255): Rgb {
  const v = CIE[value]!;
  if (saturation === 0) return [v, v, v];
  const region = Math.trunc((hue * 6) / 255);
  const rest = (hue * 2 - region * 85) * 3;
  const p = (v * (255 - saturation)) >> 8;
  const q = (v * (255 - ((saturation * rest) >> 8))) >> 8;
  const t = (v * (255 - ((saturation * (255 - rest)) >> 8))) >> 8;
  switch (region) {
    case 0: case 6: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

/** A gradient at a place, 0 to 255; one that goes round ends where it began. */
export function blend(stops: readonly Stop[], round: boolean, at: number, value = 255): Rgb {
  const place = at * (round ? stops.length : stops.length - 1);
  const [i, f, v] = [place >> 8, place & 255, CIE[value]!];
  const [a, b] = [light(...stops[i]!), light(...stops[(i + 1) % stops.length]!)];
  return a.map((part, c) => scale8(u8(part + (((b[c]! - part) * f) >> 8)), v)) as unknown as Rgb;
}

/** An amount of light, 0 to 1, as the number a screen wants. */
const screen = (amount: number) => 255 * (amount <= 0.0031308 ? 12.92 * amount : 1.055 * amount ** (1 / 2.4) - 0.055);
/** Light at a brightness setting, as a screen colour. */
export const onScreen = (color: Rgb, brightness = 255): Rgb => {
  const level = LEVELS[brightness]! / LEVELS[255]!;
  return color.map((part) => Math.round(screen((part / 255) * level))) as unknown as Rgb;
};

/** How fast the colours go round: each step of the speed setting is the same step for the eye. */
const EXP = [65536, 68438, 71468, 74632, 77936, 81386, 84990, 88752, 92682, 96785, 101070, 105545, 110218, 115098, 120194, 125515, 131072] as const;
/** The speed setting (0–255) as a factor on the slowest speed, in the firmware's fixed-point numbers. */
function rate(slowest: number, speed: number): number {
  const e = (speed * 1512 * 257 + 32768) >>> 16;
  const [f, k] = [e & 0xff, (e & 0xff) >> 4];
  const v = (EXP[k]! + (((EXP[k + 1]! - EXP[k]!) * (f & 15)) >> 4)) * 2 ** (e >> 8);
  return Math.floor((slowest * v) / 65536) % 2 ** 32;
}
/** The slowest speeds of three groups of effects. */
const CYCLE_ALL = 7158;
const CYCLE_SWEEP = 35791;
const JELLYBEAN = 8389;

/** Drift's colours before they could be chosen. */
const RAMP: readonly Rgb[] = [
  [168, 255, 0], [170, 255, 7], [173, 250, 18], [177, 245, 36], [181, 235, 60], [186, 215, 88], [192, 185, 118], [200, 150, 150], [200, 150, 150],
];

/** A key press the effects still react to, and how many milliseconds ago it was. */
interface Hit { led: number; tick: number }

/** The lights of the whole keyboard. Call step() for every picture and press() for every key. */
export class BoardLights {
  /** Red, green and blue of every light, before the brightness setting. */
  readonly rgb = new Uint8Array(COUNT * 3);
  #now = 0;
  #effect = -1;
  #saturation = -1;
  /** What single effects remember from one picture to the next. */
  #hits: Hit[] = [];
  #seed: number;
  #rand = 1;
  #phase = 0;
  #clockAt = 0;
  #lastDrop = 0;
  #index = COUNT + 1;
  readonly #stars = new Uint8Array(COUNT);
  readonly #flow = new Uint8Array(COUNT * 3);
  #flowAt = 0;
  /** Heat, or falling light, by place in the matrix. */
  readonly #field = new Uint8Array(COLS * ROWS);
  #coolAt = 0;
  #fall = 0;
  readonly #drops = new Uint8Array(COUNT);
  readonly #dropHues = new Uint8Array(COUNT);
  #countdown = 0;
  #decay = 0;
  #tail = 0;
  #driftX = 0;
  #driftY = 0;

  /** A fixed `seed` always gives the same pictures, for the tests. */
  constructor(seed = Math.floor(Math.random() * 65536)) {
    this.#seed = seed;
  }

  /** A key goes down. */
  press(led: number, effect = this.#effect) {
    if (this.#hits.length === HITS) this.#hits.shift();
    this.#hits.push({ led, tick: 0 });
    if (effect !== 10) return;
    for (let i = 0; i < COUNT; i++) {
      const at = MATRIX_AT[i]!;
      const far = root((LED_X[led]! - LED_X[i]!) ** 2 + (LED_Y[led]! - LED_Y[i]!) ** 2);
      if (i === led) this.#field[at] = add(this.#field[at]!, 32);
      else if (far <= 40) this.#field[at] = add(this.#field[at]!, Math.min(16, 40 - far));
    }
  }

  /** The next picture, `FRAME` milliseconds after the last. */
  step(set: BoardLight): Uint8Array {
    this.#now += FRAME;
    this.#hits = this.#hits.map((hit) => ({ ...hit, tick: hit.tick + FRAME })).filter((hit) => hit.tick <= 65535);
    // A new saturation repaints these at once, instead of key by key.
    const init = set.effect !== this.#effect || ((set.effect === 9 || set.effect === 21) && set.saturation !== this.#saturation);
    this.#effect = set.effect;
    this.#saturation = set.saturation;
    this.#draw(set, init);
    return this.rgb;
  }

  /** Colours one light. */
  #set(led: number, [r, g, b]: Rgb) {
    this.rgb[led * 3] = r;
    this.rgb[led * 3 + 1] = g;
    this.rgb[led * 3 + 2] = b;
  }
  /** Colours every light by the same rule. */
  #each(color: (led: number) => Rgb) {
    for (let led = 0; led < COUNT; led++) this.#set(led, color(led));
  }
  /** FastLED's random8, which most effects use. */
  #random(): number {
    this.#seed = (this.#seed * 2053 + 13849) & 0xffff;
    return u8((this.#seed & 0xff) + (this.#seed >> 8));
  }
  /** A random number below `limit`. */
  #randomUnder(limit: number) {
    return (this.#random() * limit) >> 8;
  }
  /** The other generator, which only Digital rain uses. */
  #randomLong(): number {
    this.#rand = (Math.imul(this.#rand, 1103515245) + 12345) & 0x7fffffff;
    return this.#rand;
  }
  /** Milliseconds times a speed, as the keyboard's 16 bits keep it. */
  #time(by: number) {
    return Math.floor(((this.#now & 0xffff) * by) / 256);
  }
  /** A clock that keeps its place when the speed changes. */
  #cycle(slowest: number, speed: number): number {
    this.#phase = Number((BigInt(this.#phase) + BigInt(this.#now - this.#clockAt) * BigInt(rate(slowest, speed))) & 0xffffffffn);
    this.#clockAt = this.#now;
    return this.#phase >>> 24;
  }

  /** Draws one picture. The numbers of the effects are the firmware's stable ids. */
  #draw({ effect, hue, saturation: s, speed, options }: BoardLight, init: boolean) {
    const own: EffectOptions | undefined = options?.of[effect];
    // The rainbow twins of these two were effects of their own before.
    const colors = own?.colors ?? (effect === 13 || effect === 18 ? 'one' : 'rainbow');
    /** In a gradient, a hue is a place in it. */
    const paint = (h: number, v = 255) => (own?.colors === 'gradient' ? blend(own.stops, GOES_ROUND.has(effect), h, v) : light(h, s, v));
    const way = (t: number) => (own?.reverse ? u8(-t) : t);
    const time = way(u8(this.#time(add(speed >> 2, 1))));
    const slow = way(u8(this.#time(speed >> 1)));
    switch (effect) {
      case 1: return this.#each(() => light(hue, s));
      case 2: {
        const second = new Set((options ?? DEFAULT_OPTIONS).second);
        // Older firmware keeps the second colour as a distance from the first, in place of the speed.
        const [a, b] = options ? options.pairs[options.tab]! : [[hue, s], [u8(hue + speed), s]] as const;
        return this.#each((i) => light(...(second.has(i) ? b : a)));
      }
      case 3: return this.#each(() => light(hue, s, scale8(breath(time), 255)));
      case 22: return this.#each((i) => {
        const v = 255 - Math.abs(scale8(LED_X[i]!, 228) + 28 - time) * 8;
        return light(hue, s, scale8(Math.max(0, v), 255));
      });
      case 4: { const h = this.#cycle(CYCLE_ALL, speed); return this.#each(() => light(h, s)); }
      case 5: { const h = way(this.#cycle(CYCLE_SWEEP, speed)); return this.#each((i) => paint(u8(LED_X[i]! - h))); }
      case 6: { const h = way(this.#cycle(CYCLE_SWEEP, speed)); return this.#each((i) => paint(u8(LED_Y[i]! - h))); }
      case 7: return this.#each((i) => paint(u8(hue + Math.abs(LED_Y[i]! - CENTER_Y) + LED_X[i]! - time)));
      case 8: return this.#each((i) => paint(u8(angle(LED_Y[i]! - CENTER_Y, LED_X[i]! - CENTER_X) + slow)));
      case 14: return this.#each((i) => {
        const far = root((LED_X[i]! - CENTER_X) ** 2 + (LED_Y[i]! - CENTER_Y) ** 2);
        return paint(u8(((3 * far) >> 1) + slow));
      });
      case 9: return this.#jellybean(s, speed, init);
      case 19:
        return this.#each((i) => {
          // The keyboard draws in parts of 17 lights, and its first picture starts over at each of them.
          if (init && i % 17 === 0) this.#stars.fill(0);
          if (this.#stars[i] === 0) this.#stars[i] = this.#random();
          return light(hue, s, scale8(breath(time + this.#stars[i]!), 255));
        });
      case 21: return this.#pixelFlow(options ? s : 255, speed, init);
      case 10: return this.#heatmap(colors, hue, paint, init);
      case 15: return this.#each((i) => {
        const hit = this.#hits.findLast((h) => h.led === i);
        const old = Math.floor((Math.min(hit?.tick ?? 65535, Math.floor(65535 / add(speed, 1))) * add(speed, 1)) / 256);
        return light(hue, s, scale8(255 - Math.min(255, old), 255));
      });
      case 16: return this.#ripples(hue, speed, (dx, dy, far, tick) => {
        const cross = Math.min(255, Math.abs(dx) * 16, Math.abs(dy) * 16);
        return [0, tick + far + cross];
      }, (h, v) => light(h, s, v));
      case 17: case 18: return this.#ripples(hue, speed, (_dx, _dy, far, tick) => {
        // Before the wave arrives this wraps around, which counts as long gone.
        const gone = tick < far ? 255 : Math.min(255, tick - far);
        return [colors === 'gradient' ? 'place' : colors === 'one' ? 0 : gone, gone];
      }, paint);
      case 20: {
        // Without choices it is green, at one speed.
        const column = (h: number) => (options ? paint(h) : light(85, 255));
        return this.#digitalRain(options ? speed : 128, (col) => column(colors === 'one' ? hue : col * 18), init);
      }
      case 13: case 11:
        this.#rainStep(speed, init);
        return this.#each((i) => light(colors === 'one' ? hue : this.#dropHues[i]!, s, this.#drops[i]));
      case 12: {
        const field = this.#noise(speed, init);
        if (!own) return this.#dusk(field, hue, s);
        const lift = own.level - (own.level >> 2);
        return this.#each((i) => {
          const n = field(i);
          const dark = scale8(n, n);
          const at = n < 64 ? 0 : n >= 192 ? 255 : (n - 64) * 2;
          return paint(colors === 'one' ? hue : at, dark + scale8(255 - dark, lift));
        });
      }
      default: return void this.rgb.fill(0);
    }
  }

  /** Jellybean: every light has a colour of its own, and one after another gets a new one. */
  #jellybean(s: number, speed: number, init: boolean) {
    const paint = (led: number) => this.#set(led, light(this.#random(), (s >> 1) + this.#randomUnder(s - (s >> 1))));
    const drops = Number((BigInt(this.#now) * BigInt(rate(JELLYBEAN, speed))) >> 24n) & 0xff;
    if (drops !== this.#lastDrop) {
      this.#lastDrop = drops;
      this.#index = this.#randomUnder(COUNT);
    }
    if (init) for (let led = 0; led < COUNT; led++) paint(led);
    else if (this.#index < COUNT) {
      paint(this.#index);
      this.#index = COUNT + 1;
    }
  }

  /** Pixel flow: random colours that move along the lights one place at a time. */
  #pixelFlow(s: number, speed: number, init: boolean) {
    if (!init && this.#flowAt > this.#now) return;
    const next = (): Rgb => (this.#random() & 2 ? [0, 0, 0] : light(this.#random(), (s >> 1) + this.#randomUnder(s - (s >> 1))));
    // The first picture is drawn in five parts, each with new lights; only the last part stays.
    if (init) for (let i = 0; i < COUNT * 5; i++) this.#flow.set(next(), (i % COUNT) * 3);
    if (init) this.rgb.fill(0).set(this.#flow.subarray(68 * 3), 68 * 3);
    else this.rgb.set(this.#flow);
    this.#flow.copyWithin(0, 3);
    this.#flow.set(next(), (COUNT - 1) * 3);
    this.#flowAt = this.#now + Math.floor(3000 / ((add(speed, 16) * 16) >> 8));
  }

  /** Heatmap: keys warm up when pressed, spread to their neighbours and cool down. */
  #heatmap(colors: EffectOptions['colors'], hue: number, paint: (h: number, v: number) => Rgb, init: boolean) {
    if (init) this.#field.fill(0);
    const cool = this.#now - this.#coolAt >= 25;
    if (cool) this.#coolAt = this.#now;
    this.#each((i) => {
      const at = MATRIX_AT[i]!;
      const heat = this.#field[at]!;
      if (cool) this.#field[at] = sub(heat, 1);
      const hot = sub(heat, 85);
      // In one colour heat is brightness alone, so it goes on past the first presses.
      if (colors === 'one') return paint(hue, heat < 64 ? heat * 3 : 192 + Math.floor((heat - 64) / 3));
      return paint(colors === 'gradient' ? (hot * 3) >> 1 : 170 - hot, scale8((add(170, heat) - 170) * 3, 255));
    });
  }

  /** What spreads from the last presses; every press adds its turn of the hue and its brightness, or has its place in a gradient. */
  #ripples(
    hue: number, speed: number,
    wave: (dx: number, dy: number, far: number, tick: number) => [turn: number | 'place', gone: number],
    paint: (h: number, v: number) => Rgb,
  ) {
    const hits = this.#hits.map((hit) => ({ ...hit, tick: Math.floor((hit.tick * add(speed, 1)) / 256) }));
    this.#each((i) => {
      let [h, v] = [hue, 0];
      for (const hit of hits) {
        const [dx, dy] = [LED_X[i]! - LED_X[hit.led]!, LED_Y[i]! - LED_Y[hit.led]!];
        const [turn, gone] = wave(dx, dy, root(dx * dx + dy * dy), hit.tick);
        // The nearest wave decides.
        h = turn !== 'place' ? u8(h + turn) : v === 0 || gone < h ? gone : h;
        v = add(v, 255 - Math.min(255, gone));
      }
      return paint(h, scale8(v, 255));
    });
  }

  /** Digital rain: drops that fall down the columns of the key matrix. */
  #digitalRain(speed: number, color: (col: number) => Rgb, init: boolean) {
    const [full, high] = [255, 191];
    const field = this.#field;
    if (init) {
      field.fill(0);
      this.#fall = 0;
    }
    const ticks = 4 + Math.floor(((255 - speed) * 49) / 255);
    this.#tail += Math.floor(448 / ticks);
    const fade = this.#tail >> 4;
    this.#tail &= 15;
    for (let col = 0; col < COLS; col++) {
      const base = color(col);
      for (let row = 0; row < ROWS; row++) {
        const at = row * COLS + col;
        if (row === 0 && this.#fall === 0 && this.#randomLong() < Math.floor(0x7fffffff / 24)) field[at] = full;
        else if (field[at]! < full) field[at] = sub(field[at]!, fade);
        const led = LED_AT[at]!;
        if (led < 0) continue;
        const now = field[at]!;
        const white = now > high ? Math.floor((high * (now - high)) / (full - high)) : 0;
        const level = Math.floor((full * now) / high);
        this.#set(led, base.map((part) => (now > high ? part + scale8(255 - part, white) : scale8(part, level))) as unknown as Rgb);
      }
    }
    if (++this.#fall <= ticks) return;
    this.#fall = 0;
    for (let row = ROWS - 1; row > 0; row--) {
      for (let col = 0; col < COLS; col++) {
        const at = row * COLS + col;
        if (row === ROWS - 1 && field[at] === full) field[at] = full - 1;
        if (field[at - COLS] === full) {
          field[at - COLS] = full - 1;
          field[at] = full;
        }
      }
    }
  }

  /** Rain: moves the drops on and lets the old ones fade. */
  #rainStep(speed: number, init: boolean) {
    if (init) {
      this.#drops.fill(0);
      this.#countdown = 0;
    }
    this.#decay += 36;
    const less = this.#decay >> 4;
    this.#decay &= 15;
    for (let i = 0; i < COUNT; i++) this.#drops[i] = sub(this.#drops[i]!, less);
    if (this.#countdown) this.#countdown--;
    if (this.#countdown) return;
    const led = this.#randomUnder(COUNT);
    this.#drops[led] = 96 + this.#randomUnder(160);
    this.#dropHues[led] = this.#random();
    this.#countdown = 1 + Math.floor(((255 - speed) * 24) / 255);
  }

  /** Drift's field one picture on, by light. */
  #noise(speed: number, init: boolean) {
    if (init) this.#driftX = this.#driftY = 0;
    const step = 8 + (speed >> 1);
    this.#driftX = (this.#driftX + step) >>> 0;
    this.#driftY = (this.#driftY + ((step * 5) >> 3)) >>> 0;
    const lerp = (a: number, b: number, f: number) => u8(a + (((b - a) * f) >> 8));
    return (i: number) => {
      const x = ((LED_X[i]! >> 2) << 10) + this.#driftX;
      const y = (LED_Y[i]! << 10) + this.#driftY;
      const [gx, gy, fx, fy] = [(x >>> 14) & 15, (y >>> 14) & 15, EASE[(x >>> 6) & 255]!, EASE[(y >>> 6) & 255]!];
      const [right, below] = [(gx + 1) & 15, (gy + 1) & 15];
      const at = (row: number, col: number) => NOISE[(row << 4) | col]!;
      return lerp(lerp(at(gy, gx), at(gy, right), fx), lerp(at(below, gx), at(below, right), fx), fy);
    };
  }

  /** How it looked before its colours and light could be chosen. */
  #dusk(field: (led: number) => number, hue: number, s: number) {
    const ramp = RAMP.map(([h, rs, v]) => light(u8(h + hue), scale8(rs, s), v));
    this.#each((i) => {
      const n = field(i);
      const dark = scale8(n, n);
      const [a, b, f] = [ramp[dark >> 5]!, ramp[(dark >> 5) + 1]!, dark & 31];
      return [0, 1, 2].map((c) => u8(a[c]! + (((b[c]! - a[c]!) * f) >> 5))) as unknown as Rgb;
    });
  }
}
