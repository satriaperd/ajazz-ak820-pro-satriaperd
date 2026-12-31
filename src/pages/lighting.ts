/**
 * The lighting page for the stock firmware: an effect for the whole keyboard, or a colour for every key.
 * pages/board.ts has the lighting page for our own firmware.
 */
import type { App, PageView } from '../app.ts';
import { KEYS } from '../protocol/layout.ts';
import { isRgb, LAST_EFFECT, type Lighting, MAX_LEVEL, OFF_MODE, type Rgb } from '../protocol/tables.ts';
import { setButton } from '../ui/button.ts';
import { $, all, check, checked } from '../ui/dom.ts';
import { DIRECTED, effectColor } from '../ui/effects.ts';
import type { TextKey } from '../ui/i18n.ts';
import { KeyboardMap, lightKey } from '../ui/keyboard-map.ts';
import { load } from '../ui/storage.ts';

/** The ready-made colours; the first is the start colour of an effect, the last that of the keys. */
const SWATCHES: Rgb[] = [
  [255, 90, 0], [255, 0, 0], [255, 200, 0], [0, 255, 0], [0, 255, 200], [0, 80, 255], [160, 0, 255], [255, 0, 130], [255, 255, 255],
];
/** The effect that is one steady colour, and how often the preview is drawn. */
const STATIC_MODE = 1;
const FRAME_MS = 45;

/** Everything chosen on this page. The stock firmware can't be asked, so the browser remembers it. */
interface Settings {
  tab: 'effect' | 'keys';
  light: Lighting;
  keyBrightness: number;
  /** Colour per key index; keys that are missing stay dark. */
  colors: Record<string, Rgb>;
}

/** What a first visit starts with. */
const initial = (): Settings => ({
  tab: 'effect',
  light: { mode: 11, color: SWATCHES[0]!, rainbow: true, brightness: 5, speed: 3, direction: 0 },
  keyBrightness: 5,
  colors: Object.fromEntries(KEYS.map((key) => [key.index, SWATCHES[8]!])),
});

/** A whole number within limits, or the fallback. */
const whole = (value: unknown, min: number, max: number, fallback: number) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : fallback;

/** Stored data may be old or edited; anything invalid falls back. */
function parse(text: string | null): Settings {
  const base = initial();
  if (!text) return base;
  try {
    const raw = JSON.parse(text);
    const light = raw.light ?? {};
    return {
      tab: raw.tab === 'keys' ? 'keys' : 'effect',
      light: {
        mode: whole(light.mode, 0, LAST_EFFECT, base.light.mode),
        color: isRgb(light.color) ? light.color : base.light.color,
        rainbow: light.rainbow === true,
        brightness: whole(light.brightness, 1, MAX_LEVEL, 5),
        speed: whole(light.speed, 1, MAX_LEVEL, 3),
        direction: whole(light.direction, 0, 3, 0),
      },
      keyBrightness: whole(raw.keyBrightness, 1, MAX_LEVEL, 5),
      colors: Object.fromEntries(
        KEYS.flatMap(({ index }) => (isRgb(raw.colors?.[index]) ? [[index, raw.colors[index] as Rgb]] : [])),
      ),
    };
  } catch {
    return base;
  }
}

/** Colours for the browser's colour picker, which speaks #rrggbb, and back. */
const toHex = (color: Rgb) => `#${color.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const fromHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
/** Whether two colours are equal; null stands for "off". */
const same = (a: Rgb | null, b: Rgb | null) => String(a) === String(b);

/** Builds the page. */
export function lightingPage(app: App): PageView {
  const settings = parse(load('lighting'));
  /** What the keyboard was last given, to tell whether anything is waiting to be sent. */
  let sent = load('lightingSent') || null;
  let paint: Rgb | null = settings.light.color;
  let timer: ReturnType<typeof setInterval> | undefined;
  let visible = false;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const button = $<HTMLButtonElement>('light-send');
  const board = $('light-board');
  /** Clicking or drawing over keys colours them. */
  const map = new KeyboardMap($('light-keys'), (key) => {
    if (settings.tab !== 'keys' || app.job) return;
    if (paint) settings.colors[key.index] = paint;
    else delete settings.colors[key.index];
    changed();
  }, { drag: true });

  /** What would be sent now, to compare with what was sent last. */
  const payload = () =>
    JSON.stringify(settings.tab === 'effect' ? settings.light : [settings.keyBrightness, settings.colors]);

  /** Keeps the choice and draws the page again. */
  function changed() {
    app.remember('lighting', JSON.stringify(settings));
    render();
  }

  /* Controls that are built once */

  for (let mode = 0; mode <= LAST_EFFECT; mode++) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'effect';
    input.value = String(mode);
    const text = document.createElement('span');
    text.dataset.t = `fx${mode}`;
    label.append(input, text);
    $('effects').append(label);
    input.addEventListener('change', () => {
      settings.light = { ...settings.light, mode };
      changed();
    });
  }

  /** Swatches, a free colour and, for painting, "off". */
  function palette(host: HTMLElement, pick: (color: Rgb | null) => void, withOff: boolean) {
    const swatches = SWATCHES.map((color) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'swatch';
      el.style.setProperty('--c', toHex(color));
      el.setAttribute('aria-label', toHex(color));
      el.addEventListener('click', () => pick(color));
      return { el, color: color as Rgb | null };
    });
    if (withOff) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'swatch none';
      el.dataset.tLabel = 'colorOff';
      el.addEventListener('click', () => pick(null));
      swatches.push({ el, color: null });
    }
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.dataset.tLabel = 'colorCustom';
    custom.addEventListener('input', () => pick(fromHex(custom.value)));
    host.append(...swatches.map((s) => s.el), custom);
    return (current: Rgb | null) => {
      for (const { el, color } of swatches) el.setAttribute('aria-pressed', String(same(color, current)));
      if (current) custom.value = toHex(current);
    };
  }
  /** The palette for an effect's colour, and the one for colouring keys. */
  const showEffectColor = palette($('light-colors'), (color) => {
    settings.light = { ...settings.light, color: color!, rainbow: false };
    changed();
  }, false);
  const showPaint = palette($('paint-colors'), (color) => {
    paint = color;
    render();
  }, true);

  for (const input of all<HTMLInputElement>("input[name='light-tab']")) {
    input.addEventListener('change', () => {
      settings.tab = input.value === 'keys' ? 'keys' : 'effect';
      changed();
      animate();
    });
  }
  for (const input of all("input[name='rainbow']")) {
    input.addEventListener('change', () => {
      settings.light = { ...settings.light, rainbow: checked('rainbow') === '1' };
      changed();
    });
  }
  for (const input of all("input[name='direction']")) {
    input.addEventListener('change', () => {
      settings.light = { ...settings.light, direction: Number(checked('direction')) };
      changed();
    });
  }
  const brightness = $<HTMLInputElement>('brightness');
  brightness.addEventListener('input', () => {
    const value = Number(brightness.value);
    if (settings.tab === 'effect') settings.light = { ...settings.light, brightness: value };
    else settings.keyBrightness = value;
    changed();
  });
  const speed = $<HTMLInputElement>('speed');
  speed.addEventListener('input', () => {
    settings.light = { ...settings.light, speed: Number(speed.value) };
    changed();
  });
  $('paint-all').addEventListener('click', () => {
    settings.colors = paint ? Object.fromEntries(KEYS.map((key) => [key.index, paint!])) : {};
    changed();
  });

  /** Sends the lighting to the keyboard. */
  const send = () =>
    app.run('lighting', board, async (keyboard) => {
      const sending = payload();
      // Until this is confirmed, what the keyboard holds is uncertain.
      sent = null;
      app.remember('lightingSent', '');
      if (settings.tab === 'effect') await keyboard.setLighting(settings.light);
      else {
        const colors = new Map(Object.entries(settings.colors).map(([index, color]) => [Number(index), color]));
        await keyboard.setKeyColors(colors, settings.keyBrightness);
      }
      sent = sending;
      app.remember('lightingSent', sending);
      app.notify('good', 'okLights');
    }, () => app.notify('bad', 'errLights', undefined, { key: 'retry', run: send }));
  button.addEventListener('click', send);

  /* Drawing */

  /** Colours the drawn keyboard: a moment of the effect, or the chosen colours. */
  function drawBoard() {
    if (settings.tab === 'effect') {
      // A fixed moment stands in for the movement when less motion is wanted.
      const seconds = still.matches ? 1.3 : performance.now() / 1000;
      map.each((key, el) => lightKey(el, settings.light.mode === OFF_MODE ? null : effectColor(settings.light, key, seconds)));
    } else {
      map.each((key, el) => lightKey(el, settings.colors[key.index] ?? null));
    }
  }

  /** Starts or stops the moving preview. */
  function animate() {
    clearInterval(timer);
    drawBoard();
    if (visible && settings.tab === 'effect' && !still.matches) timer = setInterval(drawBoard, FRAME_MS);
  }
  still.addEventListener('change', animate);

  /** Draws the page. */
  function render() {
    const { tab, light } = settings;
    const effect = tab === 'effect';
    const busy = app.job !== null;
    check('light-tab', tab);
    check('effect', String(light.mode));
    check('rainbow', light.rainbow ? '1' : '0');
    check('direction', String(light.direction));
    showEffectColor(light.rainbow ? null : light.color);
    showPaint(paint);

    const off = effect && light.mode === OFF_MODE;
    $('effect-box').hidden = !effect;
    $('paint-box').hidden = effect;
    $('color-box').hidden = !effect || off;
    $('light-colors').hidden = light.rainbow;
    $('levels').hidden = off;
    $('speed-row').hidden = !effect || light.mode === STATIC_MODE;
    $('direction-box').hidden = !effect || !DIRECTED.has(light.mode);
    brightness.value = String(effect ? light.brightness : settings.keyBrightness);
    speed.value = String(light.speed);
    $('brightness-value').textContent = brightness.value;
    $('speed-value').textContent = speed.value;
    $('light-caption').textContent = app.t(effect ? 'previewEffect' : 'paintHint');

    $<HTMLFieldSetElement>('light-form').disabled = busy;
    map.interactive = !effect && !busy;
    drawBoard();

    button.disabled = busy;
    const label = (idle: TextKey, working: TextKey, done: TextKey) =>
      app.job === 'lighting' ? setButton(button, app.t(working), 'working')
      : app.done === 'lighting' ? setButton(button, app.t(done), 'done')
      : setButton(button, app.t(idle));
    label('sendLights', 'sendingLights', 'lightsDone');
    $('light-note').textContent =
      busy && app.job !== 'lighting' ? app.t('waitForJob') : app.t(sent === payload() ? 'lightsSent' : 'lightsUnsent');
  }

  return {
    render,
    show(on) {
      visible = on;
      animate();
    },
  };
}
