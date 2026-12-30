import type { App, Draft, PageView } from '../app.ts';
import {
  type Battery, BoardError, type Field, type Health, isField, type Jackrabbit, type Link, type Profile, PROFILE_SLOTS, type Settings,
} from '../protocol/jackrabbit.ts';
import { setButton } from '../ui/button.ts';
import { CHOICES, type ClockFormat, clockMode, clockParts, degrees, NO_SPEED, percent, shownAs, TWO_COLORS, USES_HUE } from '../ui/choices.ts';
import { $, all, check, checked } from '../ui/dom.ts';
import { editSettings, inOrder, type SettingsDraft } from '../ui/draft.ts';
import { drawHome } from '../ui/home/draw.ts';
import type { HomeScreen } from '../ui/home/layout.ts';
import type { TextKey } from '../ui/i18n.ts';
import { batteryText, duration } from '../ui/spec.ts';
import { type Charge, chargeOf } from '../ui/charge.ts';

/** The keyboard's own menu can change things too, so an open page keeps looking. */
const LOOK_MS = 2000;

/** Hue and saturation of the ready-made colours. */
const COLORS = [[18, 255], [0, 255], [36, 255], [85, 255], [120, 255], [160, 255], [195, 255], [230, 255], [0, 0]] as const;

/** What the preview pretends is playing. */
const SONG = { elapsed: '1:05/3:52', remaining: '-2:47' };

const LINK_TEXT = {
  idle: 'linkIdle', linking: 'linkLinking', pairing: 'linkPairing', linked: 'linkLinked', rejected: 'linkRejected',
} as const satisfies Record<Link['state'], TextKey>;

const css = (hue: number, saturation: number) => {
  // QMK mixes towards white; CSS wants lightness.
  const s = saturation / 255;
  return `hsl(${Math.round((hue / 256) * 360)} 100% ${Math.round(100 - s * 50)}%)`;
};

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

export function boardPages(app: App): { views: Record<'home' | 'lights' | 'power' | 'link' | 'profiles' | 'diagnostics', PageView>; draft: Draft } {
  let owner: Jackrabbit | null = null;
  /** What the keyboard has, and on top of it what the user changed but didn't save. */
  let stored: Settings | null = null;
  let draft: SettingsDraft = {};
  const shown = (): Settings | null => stored && { ...stored, ...draft };
  let profiles: Profile[] | null = null;
  let battery: Battery | null = null;
  let link: Link | null = null;
  let health: Health | null = null;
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
  const swatches = COLORS.map(([hue, saturation]) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'swatch';
    el.style.setProperty('--c', css(hue, saturation));
    el.setAttribute('aria-label', css(hue, saturation));
    el.addEventListener('click', () => edit({ hue, saturation }));
    $('board-colors').append(el);
    return { el, hue, saturation };
  });

  const inputs = all<HTMLInputElement>('input[data-field]').flatMap((input) =>
    isField(input.dataset.field!) ? [{ input, field: input.dataset.field as Field }] : []);
  const valueOf = (input: HTMLInputElement) => (input.type === 'checkbox' ? Number(input.checked) : Number(input.value));
  for (const { input, field } of inputs) {
    input.addEventListener(input.type === 'range' ? 'input' : 'change', () => edit({ [field]: valueOf(input) }));
    // Whatever was just changed should be what the preview shows.
    if (field === 'music' || field === 'date') input.addEventListener('change', () => lookAt(field === 'music' ? 'song' : 'clock'));
  }

  /* The clock: one setting in the keyboard, two questions on the page */

  const secondsSwitch = $<HTMLInputElement>('clock-seconds');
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

  /* The preview of the home screen */

  const canvas = $<HTMLCanvasElement>('home-preview');
  const lookAt = (what: 'clock' | 'song') => check('home-view', what);
  for (const input of all("input[name='home-view']")) input.addEventListener('change', () => drawPreview());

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

  let drawFailed = false;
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

  const reason = (error: unknown): TextKey =>
    !(error instanceof BoardError) ? 'errBoard'
    : error.problem === 'changed' ? 'errBoardChanged'
    : error.problem === 'full' ? 'errProfilesFull'
    : error.problem === 'busy' ? 'errBoardBusy'
    : 'errBoard';

  function edit(values: SettingsDraft) {
    draft = editSettings(draft, values, stored);
    app.render();
  }

  const unsaved: Draft = {
    waiting: () => [...new Set(inOrder(draft).map(([field]) => PAGE_OF(field)))].map((key) => app.t(key)),
    async save(board) {
      changes++;
      for (const [field, value] of inOrder(draft)) {
        await board.set(field, value);
        if (stored) stored = { ...stored, [field]: value };
        delete draft[field];
      }
      changes++;
    },
    problem: reason,
    cancel: () => { draft = {}; },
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
      if (app.board === board && before === changes) {
        stored = fresh;
        draft = editSettings(draft, {}, stored);
        [profiles, battery, link, health] = [list, cell, wire, counters];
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

  function show(name: string, visible: boolean) {
    clearInterval(timer);
    clearInterval(ticking);
    if (owner !== app.board) {
      owner = app.board;
      stored = profiles = battery = link = health = null;
    }
    page = visible && app.board ? name : null;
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
  function ask(next: NonNullable<typeof asking>) {
    asking = next;
    askName.value = typeof next === 'object' && next.what === 'rename' ? next.profile.name : '';
    renderAsk();
    dialog.showModal();
  }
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
    if (now === 'reset') return void work((board) => board.resetSettings(), 'okReset');
    const { profile, what } = now;
    const name = nameOf(profile);
    if (what === 'rename') {
      const wanted = askName.value;
      void work((board) => board.renameProfile(profile, wanted), 'okRenamed');
    } else if (what === 'delete') void work((board) => board.deleteProfile(profile), 'okDeleted', { name });
    else void work((board) => board.overwriteProfile(profile), 'okOverwritten', { name });
  });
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

  function renderLights({ lights, effect, hue, saturation, brightness, speed }: Settings) {
    const on = lights === 1;
    const two = effect === TWO_COLORS;
    const ownHue = USES_HUE.has(effect);
    for (const el of all('[data-lit]')) el.hidden = !on;
    $('board-dark').hidden = on;
    $('hue-row').hidden = $('board-colors').hidden = !ownHue;
    $('second-row').hidden = !two;
    $('board-speed').hidden = two || NO_SPEED.has(effect);
    $('color-hint').textContent = app.t(ownHue ? (two ? 'colorTwo' : 'colorAny') : 'colorOwn');
    const other = (hue + speed) & 255;
    second.value = String(other);
    $('second-value').textContent = `+${degrees(speed)}°`;
    for (const s of swatches) {
      s.el.setAttribute('aria-pressed', String(s.saturation === saturation && (s.hue === hue || saturation === 0)));
    }
    const now = $('board-now');
    now.hidden = !ownHue;
    now.style.setProperty('--c', css(hue, saturation));
    now.style.setProperty('--c2', css(two ? other : hue, saturation));
    now.style.setProperty('--level', String(0.25 + (brightness / 255) * 0.75));
  }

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

  function render() {
    const settings = shown();
    const busy = app.job !== null || settings === null;
    for (const form of all<HTMLFieldSetElement>('fieldset[data-board]')) form.disabled = busy;
    if (settings) {
      // Only our own firmware has the date as a switch; it also has one font and fewer ways to show things.
      const own = settings.date >= 0;
      for (const { input, field } of inputs) {
        const value = shownAs(field, settings[field], own);
        if (input.type === 'checkbox') input.checked = value === 1;
        else if (input.type === 'radio') {
          input.checked = Number(input.value) === value;
          input.closest('label')!.hidden = shownAs(field, Number(input.value), own) !== Number(input.value);
        }
        else if (Number(input.value) !== value) input.value = String(value);
      }
      for (const out of all<HTMLOutputElement>('output[data-of]')) {
        const field = out.dataset.of as Field;
        const top = field === 'screen' || field === 'locks' || field === 'charging' ? 100 : 255;
        out.textContent = field === 'hue' ? `${degrees(settings.hue)}°` : `${percent(settings[field], top)}%`;
      }
      $('board-date').hidden = !own;
      $('format-date').hidden = own;
      $('board-font').hidden = own;
      renderClock(settings.clock, own);
      renderLights(settings);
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
