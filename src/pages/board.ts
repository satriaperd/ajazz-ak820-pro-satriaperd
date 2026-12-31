/**
 * The settings pages for Jackrabbit and our own firmware: home screen, lighting, power, connection, profiles and
 * diagnostics. They share one file because they share one set of settings.
 *
 * The pages show `stored` (read from the keyboard every two seconds) with `draft` (unsaved changes) on top.
 * Controls in index.html carry `data-field` or `data-choice` with the setting's name and are wired up here in one loop,
 * so a new setting needs no code of its own. What can be chosen for single effects is a record of its own, `options`.
 */
import type { App, Draft, PageView } from '../app.ts';
import {
  type Battery, BoardError, type Field, FIRST_EFFECTS, type Health, isField, type Jackrabbit, type Link, type Profile, PROFILE_SLOTS, type Settings,
} from '../protocol/jackrabbit.ts';
import {
  type Coloring, COLORS_OF, DEFAULT_OPTIONS, type EffectOptions, GOES_ROUND, HAS_LEVEL, type LightOptions, MAX_STOPS, MIN_STOPS, REVERSIBLE, sameOptions,
} from '../protocol/light-options.ts';
import { KEYS } from '../protocol/layout.ts';
import { setButton } from '../ui/button.ts';
import { CHOICES, type ClockFormat, clockMode, clockParts, degrees, FIXED_COLORS, FOLLOWS_TYPING, NO_SPEED, percent, shownAs, TWO_COLORS, USES_HUE } from '../ui/choices.ts';
import { $, all, check, checked } from '../ui/dom.ts';
import { editSettings, inOrder, type SettingsDraft } from '../ui/draft.ts';
import { blend, light, onScreen } from '../ui/board-effects.ts';
import { MATRIX_AT } from '../ui/board-effects-tables.ts';
import { BoardPreview } from '../ui/board-preview.ts';
import { drawHome } from '../ui/home/draw.ts';
import type { HomeScreen } from '../ui/home/layout.ts';
import type { TextKey } from '../ui/i18n.ts';
import { batteryText, duration } from '../ui/spec.ts';
import { type Charge, chargeOf } from '../ui/charge.ts';

/** The keyboard's own menu can change things too, so an open page keeps looking. */
const LOOK_MS = 2000;

/** Hue and saturation of the ready-made colours. */
const COLORS = [[18, 255], [0, 255], [36, 255], [85, 255], [120, 255], [160, 255], [195, 255], [230, 255], [0, 0]] as const;

/** Its speed can be set since it can wear any colour. */
const DIGITAL_RAIN = 20;

/** All lights that aren't in the list. */
const others = (leds: readonly number[]) => KEYS.flatMap((_, led) => (leds.includes(led) ? [] : [led]));
/** The tabs of "Two colours": the keys that get the first colour. The user picks the last tab's. */
const TABS = [
  ['pickAlphas', () => others(DEFAULT_OPTIONS.second)],
  ['pickWasd', () => named('W', 'A', 'S', 'D', '↑', '←', '↓', '→')],
  ['pickNumbers', () => named(...'1234567890')],
  ['pickRows', () => MATRIX_AT.flatMap((at, led) => (Math.floor(at / 15) % 2 ? [led] : []))],
  ['pickCustom', (all: LightOptions) => all.own],
] as const satisfies readonly (readonly [TextKey, (all: LightOptions) => readonly number[]])[];
/** The place of the user's own tab. */
const CUSTOM = TABS.length - 1;
/** The lights of the keys with these names. */
const named = (...labels: string[]) => KEYS.flatMap((key, led) => (labels.includes(key.label) ? [led] : []));

/** What the preview pretends is playing. */
const SONG = { elapsed: '1:05/3:52', remaining: '-2:47' };

/** What each state of the wireless link is called. */
const LINK_TEXT = {
  idle: 'linkIdle', linking: 'linkLinking', pairing: 'linkPairing', linked: 'linkLinked', rejected: 'linkRejected',
} as const satisfies Record<Link['state'], TextKey>;

/** The colour the keyboard's lights give, which leans more to yellow and white than the same numbers on a screen. */
const css = (hue: number, saturation: number) => `rgb(${onScreen(light(hue, saturation)).join(' ')})`;
/** The rainbow behind the hue sliders. */
const HUES = `linear-gradient(to right, ${Array.from({ length: 33 }, (_, i) => css(Math.min(255, i * 8), 255)).join()})`;

/** The time as Jackrabbit's own home screen writes it. */
function boardClock(mode: number, now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  if (mode === 2) return '';
  if (mode === 3) return now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const twelve = mode === 1 || mode === 5;
  const hours = twelve ? String(now.getHours() % 12 || 12) : two(now.getHours());
  const seconds = mode < 2 ? `:${two(now.getSeconds())}` : '';
  return `${hours}:${two(now.getMinutes())}${seconds}${twelve ? (now.getHours() < 12 ? ' AM' : ' PM') : ''}`;
}

/** The page a setting is on, for the list of what isn't saved yet. */
const PAGE_OF = (field: Field): TextKey =>
  field === 'power' ? 'navPower'
  : ['lights', 'effect', 'hue', 'saturation', 'brightness', 'speed', 'locks', 'charging'].includes(field) ? 'navLighting'
  : 'navHome';

/** Builds the six pages and the draft they share. */
export function boardPages(app: App): { views: Record<'home' | 'lights' | 'power' | 'link' | 'profiles' | 'diagnostics', PageView>; draft: Draft } {
  let owner: Jackrabbit | null = null;
  /** What the keyboard has, and on top of it what the user changed but didn't save. */
  let stored: Settings | null = null;
  let draft: SettingsDraft = {};
  /** The settings as the page shows them. */
  const shown = (): Settings | null => stored && { ...stored, ...draft };
  /** The same for single effects; null when the firmware has no such choices, undefined until it was asked. */
  let options: LightOptions | null | undefined;
  let optionsDraft: LightOptions | null = null;
  const shownOptions = () => (options ? (optionsDraft ?? options) : null);
  /** The gradient's colour that the sliders change. */
  let stop = 0;
  /** Which of the two colours they change. */
  let side: 0 | 1 = 0;
  let profiles: Profile[] | null = null;
  let battery: Battery | null = null;
  let link: Link | null = null;
  let health: Health | null = null;
  let effects: readonly number[] | null = null;
  /** Which of the six pages is open, and the timers that run meanwhile: looking at the keyboard, and the clock. */
  let page: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let ticking: ReturnType<typeof setInterval> | undefined;
  /** The keyboard forgets this while its clock is off. */
  let seconds = true;
  /** Counts changes, so a look that started before one can't put the old value back. */
  let changes = 0;
  let looking = false;
  /** Another look was asked for during one, perhaps for another page. */
  let again = false;
  /** What the confirmation dialog is about. */
  let asking: { profile: Profile; what: 'rename' | 'delete' | 'overwrite' } | 'reset' | 'health' | null = null;

  /* Controls that are built once */

  for (const host of all('[data-choice]')) {
    const field = host.dataset.choice as keyof typeof CHOICES;
    for (const value of CHOICES[field]) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = `board-${field}`;
      input.value = String(value);
      input.dataset.field = field;
      const text = document.createElement('span');
      if (field === 'power') {
        const [title, more] = [document.createElement('b'), document.createElement('small')];
        title.dataset.t = `power${value}`;
        more.dataset.t = `power${value}Hint`;
        text.append(title, more);
      } else text.dataset.t = `${field}${value}`;
      label.append(input, text);
      host.append(label);
    }
  }
  /** The effects stand in one row; it follows the chosen one and fades where more is hidden. */
  const strip = $('effect-strip');
  const nudges = [$<HTMLButtonElement>('effect-back'), $<HTMLButtonElement>('effect-next')] as const;
  let stripAt: number | null = null;
  /** Shows the arrows and the fading edge only where there is more to scroll to. */
  function edges() {
    const left = strip.scrollLeft > 1;
    const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
    strip.classList.toggle('before', left);
    strip.classList.toggle('after', right);
    nudges[0].disabled = !left;
    nudges[1].disabled = !right;
  }
  /** Scrolls the row of effects; `calm` without any movement. */
  const glide = (left: number, calm = false) =>
    strip.scrollTo({ left, behavior: calm || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  /** Brings the chosen effect into the middle of the row. */
  function centerEffect(calm: boolean) {
    const chip = strip.querySelector<HTMLElement>('label:has(:checked)');
    if (chip) glide(chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2, calm);
    edges();
  }
  strip.addEventListener('scroll', edges, { passive: true });
  nudges.forEach((button, i) => button.addEventListener('click', () => glide(strip.scrollLeft + (i ? 0.75 : -0.75) * strip.clientWidth)));
  // Also runs when the page is opened: until then the row has no width.
  new ResizeObserver(() => centerEffect(true)).observe(strip);

  /** The ready-made colours. */
  const swatches = COLORS.map(([hue, saturation]) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'swatch';
    el.style.setProperty('--c', css(hue, saturation));
    el.setAttribute('aria-label', css(hue, saturation));
    el.addEventListener('click', () => tint({ hue, saturation }));
    $('board-colors').append(el);
    return { el, hue, saturation };
  });

  /** Every control that stands for one setting, by its `data-field`. */
  const inputs = all<HTMLInputElement>('input[data-field]').flatMap((input) =>
    isField(input.dataset.field!) ? [{ input, field: input.dataset.field as Field }] : []);
  const valueOf = (input: HTMLInputElement) => (input.type === 'checkbox' ? Number(input.checked) : Number(input.value));
  for (const { input, field } of inputs) {
    input.addEventListener(input.type === 'range' ? 'input' : 'change', () => (field === 'hue' || field === 'saturation' ? tint : edit)({ [field]: valueOf(input) }));
    // Whatever was just changed should be what the preview shows.
    if (field === 'music' || field === 'date') input.addEventListener('change', () => lookAt(field === 'music' ? 'song' : 'clock'));
  }

  /* The clock: one setting in the keyboard, two questions on the page */

  const secondsSwitch = $<HTMLInputElement>('clock-seconds');
  /** Puts the format and the seconds together again. */
  const pickClock = () => {
    seconds = secondsSwitch.checked;
    lookAt('clock');
    edit({ clock: clockMode(checked('clock-format') as ClockFormat, seconds) });
  };
  for (const input of all("input[name='clock-format']")) input.addEventListener('change', pickClock);
  secondsSwitch.addEventListener('change', pickClock);

  /* The second colour is stored as its distance from the first */

  const second = $<HTMLInputElement>('second-hue');
  second.addEventListener('input', () => {
    const settings = shown();
    if (settings) edit({ speed: (Number(second.value) - settings.hue) & 255 });
  });

  /* The picture of the keyboard */

  const lit = new BoardPreview($('led-keys'), (led) => {
    if (app.job || shownPair()?.tab !== CUSTOM) return false;
    editOptions((all) => {
      all.own = all.own.includes(led) ? all.own.filter((i) => i !== led) : [...all.own, led];
      all.second = others(all.own);
    });
    return true;
  });

  /* Choices for single effects */

  const optionsOf = (effect = shown()?.effect): EffectOptions | undefined => shownOptions()?.of[effect ?? 0];
  /** The options while they hold the two colours that are shown. */
  const shownPair = () => (shown()?.lights === 1 && shown()?.effect === TWO_COLORS ? shownOptions() : null);
  /** Changes a copy of the options; the draft goes away when nothing differs any more. */
  function editOptions(change: (options: LightOptions) => void) {
    const now = shownOptions();
    if (!options || !now) return;
    const next = structuredClone(now);
    change(next);
    optionsDraft = sameOptions(next, options) ? null : next;
    app.render();
  }
  /** The same for the options of the chosen effect only. */
  const editEffect = (change: (own: EffectOptions) => void) => {
    const effect = shown()?.effect;
    if (effect !== undefined && optionsOf(effect)) editOptions((all) => change(all.of[effect]!));
  };
  /** The palette and the sliders colour the whole effect, one of its two colours, or one of its gradient. */
  function tint(values: Partial<Record<'hue' | 'saturation', number>>) {
    if (shownPair()) {
      return editOptions(({ pairs, tab }) => {
        const [hue, saturation] = pairs[tab]![side];
        pairs[tab]![side] = [values.hue ?? hue, values.saturation ?? saturation];
      });
    }
    const settings = shown();
    // In older firmware the second colour is a distance from the first. It should stay when the first one moves.
    if (settings?.effect === TWO_COLORS && values.hue !== undefined) return edit({ ...values, speed: (settings.hue + settings.speed - values.hue) & 255 });
    if (optionsOf()?.colors !== 'gradient') return edit(values);
    editEffect(({ stops }) => {
      const [hue, saturation] = stops[stop]!;
      stops[stop] = [values.hue ?? hue, values.saturation ?? saturation];
    });
  }
  for (const input of all<HTMLInputElement>("input[name='fx-colors']")) input.addEventListener('change', () => editEffect((own) => (own.colors = input.value as Coloring)));
  const reverse = $<HTMLInputElement>('reverse');
  reverse.addEventListener('change', () => editEffect((own) => (own.reverse = reverse.checked)));
  const ownLight = $<HTMLInputElement>('effect-light');
  ownLight.addEventListener('input', () => editEffect((own) => (own.level = Number(ownLight.value))));
  $('gradient-add').addEventListener('click', () => editEffect(({ stops }) => {
    // The new one stands after the chosen one, in a colour of the palette the gradient doesn't have yet.
    const [hue, saturation] = COLORS.find(([h]) => !stops.some((s) => s[0] === h)) ?? COLORS[0];
    stops.splice(++stop, 0, [hue, saturation]);
  }));
  $('gradient-remove').addEventListener('click', () => editEffect(({ stops }) => {
    stops.splice(stop, 1);
    stop = Math.max(0, stop - 1);
  }));
  /** One button per colour of the gradient. All exist from the start; render() hides the ones not in use. */
  const stopButtons = Array.from({ length: MAX_STOPS }, (_, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'swatch';
    el.addEventListener('click', () => { stop = i; app.render(); });
    $('gradient-stops').append(el);
    return el;
  });
  TABS.forEach(([key, keysOf], i) => {
    const [label, input, text] = [document.createElement('label'), document.createElement('input'), document.createElement('span')];
    input.type = 'radio';
    input.name = 'fx-tab';
    input.value = String(i);
    text.dataset.t = key;
    input.addEventListener('change', () => editOptions((all) => {
      all.tab = i;
      all.second = others(keysOf(all));
    }));
    label.append(input, text);
    $('fx-tabs').append(label);
  });
  const sides = [$('fx-first'), $('fx-second')] as const;
  sides.forEach((el, i) => el.addEventListener('click', () => { side = i as 0 | 1; app.render(); }));
  $('fx-swap').addEventListener('click', () => editOptions(({ pairs, tab }) => pairs[tab]!.reverse()));
  for (const row of ['hue-row', 'second-row']) $(row).style.setProperty('--hues', HUES);

  /* The preview of the home screen */

  const canvas = $<HTMLCanvasElement>('home-preview');
  /** Chooses whether the preview shows the clock or a song. */
  const lookAt = (what: 'clock' | 'song') => check('home-view', what);
  for (const input of all("input[name='home-view']")) input.addEventListener('change', () => drawPreview());

  /** The home screen with the settings now on the page. */
  function homeScreen(): HomeScreen | null {
    const settings = shown();
    if (!settings) return null;
    const music = shownAs('music', settings.music, true);
    const playing = checked('home-view') === 'song' && music !== 3;
    return {
      now: new Date(),
      mac: app.board?.system !== 'windows',
      clock: shownAs('clock', settings.clock, true),
      date: settings.date === 1,
      battery: battery?.level == null ? null : Math.round(battery.level),
      charging: battery?.supply === 'charging',
      batteryIconOnly: shownAs('readout', settings.readout, true) === 4,
      song: playing ? { title: app.t('previewTitle'), time: music === 1 ? SONG.remaining : SONG.elapsed } : null,
    };
  }

  /** So a failing preview is reported once, not every second. */
  let drawFailed = false;
  /** Draws the preview of the home screen, if that page is open. */
  function drawPreview() {
    if (page !== 'home') return;
    const settings = shown();
    const own = settings !== null && settings.date >= 0;
    // Jackrabbit's own home screen looks different, so only its time is shown.
    $('home-face').hidden = own;
    $('home-view').hidden = !own;
    $('home-text').textContent = settings && !own ? boardClock(settings.clock, new Date()) : '';
    canvas.style.setProperty('--level', String(settings ? 0.25 + (settings.screen / 100) * 0.75 : 1));
    drawHome(canvas, () => (own ? homeScreen() : null)).catch((error) => {
      if (!drawFailed) app.notify('warn', 'warnPreview');
      drawFailed = true;
      console.error(error);
    });
  }

  $('home-sync').addEventListener('click', () => void app.syncClock());

  /** What to tell the user about a failure. */
  const reason = (error: unknown): TextKey =>
    !(error instanceof BoardError) ? 'errBoard'
    : error.problem === 'changed' ? 'errBoardChanged'
    : error.problem === 'full' ? 'errProfilesFull'
    : error.problem === 'busy' ? 'errBoardBusy'
    : 'errBoard';

  /** Changes settings in the draft. */
  function edit(values: SettingsDraft) {
    draft = editSettings(draft, values, stored);
    app.render();
  }

  /** What waits for Save on these pages. */
  const unsaved: Draft = {
    waiting: () => [...new Set([...inOrder(draft).map(([field]) => PAGE_OF(field)), ...(optionsDraft ? ['navLighting' as const] : [])])].map((key) => app.t(key)),
    async save(board) {
      changes++;
      for (const [field, value] of inOrder(draft)) {
        await board.set(field, value);
        if (stored) stored = { ...stored, [field]: value };
        delete draft[field];
      }
      if (optionsDraft) {
        await board.saveLightOptions(optionsDraft);
        [options, optionsDraft] = [optionsDraft, null];
      }
      changes++;
    },
    problem: reason,
    cancel: () => { draft = {}; optionsDraft = null; },
  };

  /** Reads what the open page shows. Quiet by default: the next look tries again. */
  async function look(loud = false) {
    const { board } = app;
    if (!board || !page || app.job) return;
    if (looking) {
      again = true;
      return;
    }
    looking = true;
    again = false;
    const before = changes;
    const open = page;
    try {
      const fresh = await board.settings();
      const list = open === 'profiles' ? await board.profiles() : profiles;
      const cell = open === 'power' || open === 'home' ? await board.battery() : battery;
      const wire = open === 'link' ? await board.link() : link;
      const counters = open === 'diagnostics' ? await board.health() : health;
      const known = open === 'lights' ? (effects ?? (await board.effects())) : effects;
      const chosen = open === 'lights' && options === undefined ? await board.lightOptions() : options;
      if (app.board === board && before === changes) {
        options = chosen;
        if (optionsDraft && options !== undefined && (!options || sameOptions(optionsDraft, options))) optionsDraft = null;
        stored = fresh;
        draft = editSettings(draft, {}, stored);
        [profiles, battery, link, health, effects] = [list, cell, wire, counters, known];
        app.dismiss('errBoardRead');
        app.render();
      }
    } catch (error) {
      console.error(error);
      if (loud && app.board === board) app.notify('bad', 'errBoardRead', undefined, { key: 'retry', run: () => void look(true) });
    }
    looking = false;
    if (again || before !== changes) void look();
  }

  /** Opens or closes one of the pages. With another keyboard, everything read so far is forgotten. */
  function show(name: string, visible: boolean) {
    clearInterval(timer);
    clearInterval(ticking);
    if (owner !== app.board) {
      owner = app.board;
      stored = profiles = battery = link = health = effects = null;
      options = undefined;
    }
    page = visible && app.board ? name : null;
    lit.show(page === 'lights');
    if (!page) return;
    void look(true);
    timer = setInterval(() => document.hidden || void look(), LOOK_MS);
    if (name === 'home') ticking = setInterval(drawPreview, 1000);
  }

  /* Battery */

  /** When the battery will be full, in steps of ten minutes: the estimate is no better than that. */
  function fullText({ minutes, atLeast }: Charge) {
    const rounded = Math.ceil(minutes / 10) * 10;
    if (rounded <= 10) return app.t('fullSoon');
    const time = new Date(Date.now() + rounded * 60_000);
    time.setMinutes(Math.round(time.getMinutes() / 10) * 10);
    return app.t(atLeast ? 'fullBefore' : 'fullAround', { time: app.clock(time), span: duration(rounded * 60_000, app.t) });
  }

  /* Profiles */

  /** Runs a job that changes the profiles, then reads profiles and settings again. */
  const work = (task: (board: Jackrabbit) => Promise<void>, done: TextKey, values?: Record<string, string>) =>
    app.runBoard('board', $('profile-list'), async (board) => {
      changes++;
      await task(board);
      profiles = await board.profiles();
      stored = await board.settings();
      app.notify('good', done, values);
    }, (error) => app.notify('bad', reason(error)));

  const nameOf = (profile: Profile) => profile.name || app.t('profileUnnamed', { number: profile.slot + 1 });

  const dialog = $<HTMLDialogElement>('ask');
  const askName = $<HTMLInputElement>('ask-name');
  /** Opens the confirmation dialog. */
  function ask(next: NonNullable<typeof asking>) {
    asking = next;
    askName.value = typeof next === 'object' && next.what === 'rename' ? next.profile.name : '';
    renderAsk();
    dialog.showModal();
  }
  /** Writes the dialog's question. */
  function renderAsk() {
    if (!asking) return;
    const what = typeof asking === 'string' ? asking : asking.what;
    const name = typeof asking === 'string' ? '' : nameOf(asking.profile);
    const TEXT = {
      reset: ['askReset', 'askResetBody', 'resetSettings'],
      health: ['askHealth', 'askHealthBody', 'healthReset'],
      delete: ['askDelete', 'askDeleteBody', 'profileDelete'],
      overwrite: ['askOverwrite', 'askOverwriteBody', 'profileOverwrite'],
      rename: ['askRename', 'askRenameBody', 'profileRename'],
    } as const satisfies Record<string, readonly [TextKey, TextKey, TextKey]>;
    const [title, body, action] = TEXT[what];
    $('ask-title').textContent = app.t(title, { name });
    $('ask-body').textContent = app.t(body);
    $('ask-name-row').hidden = what !== 'rename';
    const yes = $('ask-yes');
    yes.textContent = app.t(action);
    yes.classList.toggle('danger', what === 'delete' || what === 'reset');
  }
  $('ask-no').addEventListener('click', () => dialog.close());
  $<HTMLFormElement>('ask-form').addEventListener('submit', (event) => {
    event.preventDefault();
    dialog.close();
    const now = asking;
    if (!now) return;
    if (now === 'health') return void clearHealth();
    if (now === 'reset') return void work(async (board) => {
      await board.resetSettings();
      // They are the lights' settings too, though the keyboard keeps them elsewhere.
      const now = await board.lightOptions();
      if (now && !sameOptions(now, DEFAULT_OPTIONS)) await board.saveLightOptions(DEFAULT_OPTIONS);
      options = now && DEFAULT_OPTIONS;
    }, 'okReset');
    const { profile, what } = now;
    const name = nameOf(profile);
    if (what === 'rename') {
      const wanted = askName.value;
      void work((board) => board.renameProfile(profile, wanted), 'okRenamed');
    } else if (what === 'delete') void work((board) => board.deleteProfile(profile), 'okDeleted', { name });
    else void work((board) => board.overwriteProfile(profile), 'okOverwritten', { name });
  });
  /** Sets the counters back to zero. */
  const clearHealth = () =>
    app.runBoard('board', $('health-list'), async (board) => {
      changes++;
      await board.resetHealth();
      health = await board.health();
      app.notify('good', 'okHealth');
    }, (error) => app.notify('bad', reason(error)));
  $('health-reset').addEventListener('click', () => ask('health'));
  $('diagnostics-spec').addEventListener('click', () => app.openSpec());
  $('reset-settings').addEventListener('click', () => ask('reset'));
  $<HTMLFormElement>('profile-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $<HTMLInputElement>('profile-name');
    void work(async (board) => {
      await board.addProfile(input.value);
      input.value = '';
    }, 'okProfileSaved');
  });

  let listed = '';
  /** Draws the list of profiles with the buttons for each. */
  function renderProfiles() {
    const list = profiles ?? [];
    $('profile-none').hidden = profiles === null || list.length > 0;
    $('profile-wait').hidden = !app.waiting;
    $<HTMLButtonElement>('reset-settings').disabled = app.waiting;
    $<HTMLButtonElement>('profile-save').disabled = app.job !== null || app.waiting || profiles === null || list.length >= PROFILE_SLOTS;
    $('profile-room').textContent = profiles === null ? '' : app.t('profileRoom', { used: list.length, all: PROFILE_SLOTS });
    // Rebuilding on every look would take the focus away from its buttons.
    const signature = JSON.stringify([list, app.t('profileUse'), app.waiting]);
    if (signature === listed) return;
    listed = signature;
    $('profile-list').replaceChildren(...list.map((profile) => {
      const row = document.createElement('li');
      const title = document.createElement('b');
      title.textContent = nameOf(profile);
      row.append(title);
      if (profile.active) {
        const badge = document.createElement('small');
        badge.textContent = app.t('profileActive');
        row.append(badge);
        row.setAttribute('aria-current', 'true');
      }
      const button = (key: TextKey, run: () => void, look = '') => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `cap ${look}`;
        el.textContent = app.t(key);
        // These replace settings, so what isn't saved yet would silently end up on top of them.
        el.disabled = app.waiting;
        el.addEventListener('click', run);
        row.append(el);
      };
      button('profileUse', () => void work((board) => board.loadProfile(profile), 'okProfile', { name: nameOf(profile) }));
      button('profileOverwrite', () => ask({ profile, what: 'overwrite' }));
      button('profileRename', () => ask({ profile, what: 'rename' }));
      button('profileDelete', () => ask({ profile, what: 'delete' }), 'danger');
      return row;
    }));
  }

  /* Drawing */

  /** Shows the clock's format and seconds. */
  function renderClock(mode: number, own: boolean) {
    const { format, seconds: withSeconds } = clockParts(shownAs('clock', mode, own));
    const ticks = format === '24' || format === '12';
    if (ticks) seconds = withSeconds;
    check('clock-format', format);
    secondsSwitch.checked = ticks && withSeconds;
    secondsSwitch.disabled = !ticks;
    // The date only ever stands under the time.
    for (const input of all<HTMLInputElement>("#board-date input")) input.disabled = !ticks;
  }

  /** Shows the lighting settings; only the controls the chosen effect listens to are visible. */
  function renderLights({ lights, effect, hue, saturation, brightness, speed }: Settings) {
    const on = lights === 1;
    const two = effect === TWO_COLORS;
    const chosen = shownOptions();
    const own = chosen?.of[effect];
    const mixed = own?.colors === 'gradient';
    const ownHue = own ? own.colors !== 'rainbow' : USES_HUE.has(effect);
    const fixed = !chosen && FIXED_COLORS.has(effect);
    const pair = on && two && chosen ? chosen.pairs[chosen.tab]! : null;
    for (const el of all('[data-lit]')) el.hidden = !on;
    $('board-dark').hidden = on;
    $('hue-row').hidden = $('board-colors').hidden = !ownHue;
    $('second-row').hidden = !two || !!chosen;
    $('board-speed').hidden = two || (NO_SPEED.has(effect) && !(chosen && effect === DIGITAL_RAIN));
    $('saturation-row').hidden = fixed;
    $('color-hint').textContent = app.t(two ? (!chosen ? 'colorTwo' : chosen.tab === CUSTOM ? 'pickCustomHint' : 'pickHint') : mixed ? 'colorGradient' : ownHue ? 'colorAny' : fixed ? 'colorFixed' : 'colorOwn');
    $('led-caption').textContent = app.t(!on ? 'lightsOffHint' : lit.still ? 'ledStill' : FOLLOWS_TYPING.has(effect) ? 'ledTyping' : 'ledLive');
    $('led-note').hidden = !on;
    lit.set(on ? { effect, hue, saturation, brightness, speed, ...(chosen && { options: chosen }) } : null);
    // Marked are the keys whose colour the sliders change.
    lit.mark(pair && (side ? chosen!.second : others(chosen!.second)));

    $('fx-colors').hidden = !own;
    $('gradient').hidden = !mixed;
    $('fx-keys').hidden = !two || !chosen;
    $('fx-reverse').hidden = !own || !REVERSIBLE.has(effect);
    $('fx-level').hidden = !own || effect !== HAS_LEVEL;
    $('fx-shared').hidden = !own && !(two && chosen);
    if (pair) {
      check('fx-tab', String(chosen!.tab));
      sides.forEach((el, i) => {
        el.style.setProperty('--c', css(...pair[i]!));
        el.setAttribute('aria-pressed', String(i === side));
      });
    }
    if (own) {
      check('fx-colors', own.colors);
      for (const input of all<HTMLInputElement>("input[name='fx-colors']")) input.closest('label')!.hidden = !COLORS_OF.get(effect)!.includes(input.value as Coloring);
      reverse.checked = own.reverse;
      ownLight.value = String(own.level);
      $('effect-light-value').textContent = `${percent(own.level, 255)}%`;
      renderGradient(own, GOES_ROUND.has(effect));
    }

    const other = (hue + speed) & 255;
    second.value = String(other);
    $('second-value').textContent = `+${degrees(speed)}°`;
    const [h, s] = sliders(hue, saturation);
    for (const swatch of swatches) {
      swatch.el.setAttribute('aria-pressed', String(swatch.saturation === s && (swatch.hue === h || s === 0)));
    }
    const now = $('board-now');
    now.hidden = !ownHue || mixed;
    now.style.setProperty('--c', pair ? css(...pair[0]) : css(hue, saturation));
    now.style.setProperty('--c2', pair ? css(...pair[1]) : css(two ? other : hue, saturation));
    now.style.setProperty('--level', String(0.25 + (brightness / 255) * 0.75));
  }

  /** What the hue and saturation sliders stand for now. */
  function sliders(hue: number, saturation: number): readonly [hue: number, saturation: number] {
    const [two, own] = [shownPair(), optionsOf()];
    if (two) return two.pairs[two.tab]![side];
    if (own?.colors !== 'gradient') return [hue, saturation];
    stop = Math.min(stop, own.stops.length - 1);
    return own.stops[stop]!;
  }

  /** Draws the gradient and the colours it is made of. */
  function renderGradient({ stops }: EffectOptions, round: boolean) {
    const colors = Array.from({ length: 33 }, (_, i) => `rgb(${onScreen(blend(stops, round, Math.min(255, i * 8))).join(' ')})`);
    $('gradient-bar').style.background = `linear-gradient(to right, ${colors.join()})`;
    stopButtons.forEach((el, i) => {
      el.hidden = i >= stops.length;
      if (el.hidden) return;
      el.style.setProperty('--c', css(...stops[i]!));
      el.setAttribute('aria-pressed', String(i === stop));
      el.setAttribute('aria-label', app.t('gradientStop', { number: i + 1 }));
    });
    $<HTMLButtonElement>('gradient-add').hidden = stops.length >= MAX_STOPS;
    $<HTMLButtonElement>('gradient-remove').hidden = stops.length <= MIN_STOPS;
  }

  /** Draws the counters of the diagnostics page. */
  function renderHealth() {
    const rows: [TextKey, string][] = health
      ? [
          ['specScan', app.t('scanValue', { rate: health.scanRate })],
          ['specUptime', duration(health.uptimeMs, app.t)],
          ['specWatchdog', String(health.watchdogResets)],
          ['healthPresses', String(health.keyPresses)],
          ['healthPause', `${health.longestPauseMs} ms`],
          ['healthPauses', String(health.longPauses)],
        ]
      : [['specScan', app.t('readingBoard')]];
    $('health-list').replaceChildren(...rows.flatMap(([label, value]) => {
      const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
      dt.textContent = app.t(label);
      dd.textContent = value;
      return [dt, dd];
    }));
    $<HTMLButtonElement>('health-reset').disabled = app.job !== null || health === null;
  }

  /** Draws the open page, and the parts all six have in common. */
  function render() {
    const settings = shown();
    const busy = app.job !== null || settings === null;
    for (const form of all<HTMLFieldSetElement>('fieldset[data-board]')) form.disabled = busy;
    if (settings) {
      // Only our own firmware has the date as a switch; it also has one font and fewer ways to show things.
      const own = settings.date >= 0;
      const [hue, saturation] = sliders(settings.hue, settings.saturation);
      const seen: Settings = { ...settings, hue, saturation };
      for (const { input, field } of inputs) {
        const value = shownAs(field, seen[field], own);
        if (input.type === 'checkbox') input.checked = value === 1;
        else if (input.type === 'radio') {
          input.checked = Number(input.value) === value;
          input.closest('label')!.hidden = field === 'effect'
            ? !(effects ?? FIRST_EFFECTS).includes(Number(input.value))
            : shownAs(field, Number(input.value), own) !== Number(input.value);
        }
        else if (Number(input.value) !== value) input.value = String(value);
      }
      for (const out of all<HTMLOutputElement>('output[data-of]')) {
        const field = out.dataset.of as Field;
        const top = field === 'screen' || field === 'locks' || field === 'charging' ? 100 : 255;
        out.textContent = field === 'hue' ? `${degrees(hue)}°` : `${percent(seen[field], top)}%`;
      }
      $('board-date').hidden = !own;
      $('format-date').hidden = own;
      $('board-font').hidden = own;
      renderClock(settings.clock, own);
      renderLights(settings);
      if (settings.effect !== stripAt) {
        centerEffect(stripAt === null);
        stripAt = settings.effect;
      } else edges();
    }
    $('board-battery').textContent = battery ? batteryText(battery, app.t) : app.t('readingBoard');
    const charge = battery && chargeOf(battery);
    const level = charge?.percent ?? battery?.level ?? null;
    const meter = $<HTMLMeterElement>('board-meter');
    meter.hidden = level === null;
    meter.value = level ?? 0;
    $('board-full').hidden = $('board-charge-hint').hidden = !charge;
    if (charge) {
      $('board-full').textContent = fullText(charge);
      $('board-charge-hint').textContent = app.t(charge.atLeast ? 'chargeAtLeastHint' : 'chargeHint');
    }
    $('readout-unknown').hidden = battery === null || battery.level !== null;
    $('usb-now').hidden = link?.via !== 'usb';
    $('way-usb').classList.toggle('current', link?.via === 'usb');
    $('link-wireless').hidden = link?.via !== 'wireless';
    if (link?.via === 'wireless') $('link-wireless').textContent = app.t('linkWireless', { state: app.t(LINK_TEXT[link.state]) });
    renderHealth();
    renderProfiles();
    renderAsk();
    const syncing = app.job === 'clock';
    $<HTMLButtonElement>('home-sync').disabled = app.job !== null;
    setButton($<HTMLButtonElement>('home-sync'), app.t(syncing ? 'syncing' : app.done === 'clock' ? 'syncDone' : 'sync'), syncing ? 'working' : app.done === 'clock' ? 'done' : 'idle');
    $('home-synced').textContent = app.lastSync;
    drawPreview();
    setButton($<HTMLButtonElement>('profile-save'), app.t('profileSave'), app.job === 'board' ? 'working' : 'idle');
  }

  const view = (name: string): PageView => ({ render, show: (visible) => show(name, visible) });
  return {
    views: {
      home: view('home'), lights: view('lights'), power: view('power'),
      link: view('link'), profiles: view('profiles'), diagnostics: view('diagnostics'),
    },
    draft: unsaved,
  };
}
