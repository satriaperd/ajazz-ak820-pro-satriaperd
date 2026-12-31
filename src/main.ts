/**
 * Starts the app and holds it together: the connection, the menu, the Save card and the jobs that talk to the keyboard.
 *
 * How it works: everything the page shows follows from `state`. Whatever changes `state` calls `render()`,
 * which writes the whole visible part again. Each page draws itself (src/pages); this file decides which one is
 * open, passes it the `App` object and runs its jobs one at a time. Only the clock and image pages of the stock
 * firmware live here.
 */
import type { App, Draft, Job, PageView, Progress } from './app.ts';
import { type DecodedFrame, decodeImage, MAX_SOURCE_FRAMES, MediaError } from './media/decode.ts';
import type { Fit } from './media/fit.ts';
import { planFrames, type PlannedFrame } from './media/timeline.ts';
import { boardPages } from './pages/board.ts';
import { boardMacrosPage } from './pages/board-macros.ts';
import { Bindings } from './pages/bindings.ts';
import { faqPage } from './pages/faq.ts';
import { gifPage } from './pages/gif.ts';
import { keysPage } from './pages/keys.ts';
import { lightingPage } from './pages/lighting.ts';
import { macrosPage } from './pages/macros.ts';
import { remapPage } from './pages/remap.ts';
import { testPage } from './pages/tester.ts';
import { BoardError, Jackrabbit, NotJackrabbit } from './protocol/jackrabbit.ts';
import { Keyboard } from './protocol/keyboard.ts';
import { animationPayload, rgbaToRgb565 } from './protocol/packets.ts';
import {
  ConnectError, type Connection, isWebHidSupported, knownKeyboards, RawHidTransport, reopenKeyboard, requestKeyboard,
} from './protocol/webhid.ts';
import { setButton } from './ui/button.ts';
import { $, all, checked } from './ui/dom.ts';
import { DEFAULT_LANG, isLang, type Lang, languages, type TextKey, translate, type Values } from './ui/i18n.ts';
import { play, pop, shake } from './ui/motion.ts';
import { renderFit } from './ui/fit.ts';
import { spanText } from './ui/span.ts';
import { SpecSheet } from './ui/spec.ts';
import { load, save } from './ui/storage.ts';
import { icon, type Notice, Toasts } from './ui/toast.ts';

/** The app's version, put in by vite.config.ts from package.json. */
declare const APP_VERSION: string;
$('version').textContent = APP_VERSION;

/** Elements of index.html that are used more than once. */
const canvas = $<HTMLCanvasElement>('preview');
const screen2d = canvas.getContext('2d')!;
const bezel = $('drop');
const fileInput = $<HTMLInputElement>('file');
/** One preference, shown on the clock page of either firmware. */
const autoSync = all<HTMLInputElement>('[data-auto-sync]');
const langSelect = $<HTMLSelectElement>('lang');
const send = $<HTMLButtonElement>('send');

/** Which firmware the keyboard runs. The two have different menus and speak different protocols. */
type Firmware = 'stock' | 'jackrabbit';
/** The connected keyboard; exactly one of `keyboard` and `board` is set. */
type Link = { transport: Connection } & ({ keyboard: Keyboard; board: null } | { keyboard: null; board: Jackrabbit });

/**
 * Every menu item. `ready` pages have controls; the others only say what will come.
 * `free` pages need no keyboard.
 * `only` limits a page to one firmware; index.html marks the menu items the same way.
 */
const pages = {
  clock: { title: 'clockTitle', lead: 'clockLead', ready: true, only: 'stock' },
  image: { title: 'imageTitle', lead: 'imageLead', ready: true, only: 'stock' },
  themes: { title: 'navThemes', lead: 'themesLead', ready: false, only: 'stock' },
  lighting: { title: 'lightingTitle', lead: 'lightingLead', ready: true, only: 'stock' },
  keys: { title: 'keysTitle', lead: 'keysLead', ready: true, only: 'stock' },
  macros: { title: 'navMacros', lead: 'macrosLead', ready: true, only: 'stock' },
  home: { title: 'homeTitle', lead: 'screenLead', ready: true, only: 'jackrabbit' },
  gif: { title: 'gifTitle', lead: 'gifLead', ready: true, only: 'jackrabbit' },
  lights: { title: 'lightingTitle', lead: 'lightsLead', ready: true, only: 'jackrabbit' },
  remap: { title: 'keysTitle', lead: 'remapLead', ready: true, only: 'jackrabbit' },
  macro: { title: 'navMacros', lead: 'macroLead', ready: true, only: 'jackrabbit' },
  power: { title: 'powerTitle', lead: 'powerLead', ready: true, only: 'jackrabbit' },
  link: { title: 'linkTitle', lead: 'linkLead', ready: true, only: 'jackrabbit' },
  diagnostics: { title: 'navDiagnostics', lead: 'diagnosticsLead', ready: true, only: 'jackrabbit' },
  test: { title: 'testTitle', lead: 'testLead', ready: true },
  profiles: { title: 'profilesTitle', lead: 'profilesLead', ready: true, only: 'jackrabbit' },
  faq: { title: 'faqTitle', lead: 'faqLead', ready: true, free: true },
} satisfies Record<string, { title: TextKey; lead: TextKey; ready: boolean; only?: Firmware; free?: boolean }>;
type Page = keyof typeof pages;

/** The page named after the # in the address. */
const pageFromUrl = (): Page => {
  const name = location.hash.slice(1);
  return Object.hasOwn(pages, name) ? (name as Page) : 'clock';
};
/** Whether a page is of use with this firmware. */
const fits = (page: Page, firmware: Firmware) => {
  const entry = pages[page];
  return !('only' in entry) || entry.only === firmware;
};

/** Where each firmware starts, and where a page it doesn't have leads. */
const START = { stock: '#clock', jackrabbit: '#home' } as const satisfies Record<Firmware, `#${Page}`>;

/** Reported by other owners: about 40 ms per 4096-byte block, 8 blocks per frame. */
const SECONDS_PER_FRAME = 0.33;
/** How long a button keeps its check mark, and after how long a job without a sign of life gets a warning. */
const DONE_MS = 2200;
const SLOW_MS: Record<Job, number> = { clock: 6000, upload: 5000, lighting: 8000, keys: 14000, board: 6000, save: 6000 };

/** What that warning says. */
const SLOW_TEXT = {
  clock: 'warnSlowClock', upload: 'warnSlowUpload', lighting: 'warnSlowSave', keys: 'warnSlowSave', board: 'warnSlowSave', save: 'warnSlowSave',
} as const satisfies Record<Job, TextKey>;

/** Everything the page shows follows from this. */
const savedLang = load('lang');
const state = {
  lang: (isLang(savedLang) ? savedLang : DEFAULT_LANG) as Lang,
  page: pageFromUrl(),
  link: null as Link | null,
  /** Decides the menu. Kept while nothing is connected, so the menu doesn't jump. */
  firmware: (load('firmware') === 'jackrabbit' ? 'jackrabbit' : 'stock') as Firmware,
  connecting: false,
  job: null as Job | null,
  /** The job that just succeeded, while its button shows the check mark. */
  done: null as Job | null,
  percent: 0,
  secondsLeft: null as number | null,
  /** The part of a save that takes long, while it runs. */
  saving: null as Progress | null,
  lastSync: null as Date | null,
  lastUpload: null as string | null,
  file: null as File | null,
  reading: false,
  dragging: false,
  frames: [] as DecodedFrame[],
  /** The file's own size in pixels. */
  size: { width: 1, height: 1 },
  plan: [] as PlannedFrame[],
};

/** Shorthands for texts, notices, numbers and times in the chosen language. */
const t = (key: TextKey, values?: Values) => translate(state.lang, key, values);
const toasts = new Toasts($('toasts'), t);
const notify = (tone: Notice['tone'], key: TextKey, values?: Values, action?: Notice['action']) =>
  toasts.show({ tone, key, values, action });

const locale = () => languages[state.lang].locale;
const number = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });
const clockText = (date: Date) => date.toLocaleTimeString(locale(), { hour12: false });

/* Drawing */

function render() {
  const { link, job, done, page, file, reading, connecting } = state;
  const { title, ready } = pages[page];
  const busy = job !== null;

  document.documentElement.lang = locale();
  document.title = `${t(title)} | ${t('appTitle')}`;
  for (const el of all('[data-t]')) el.textContent = t(el.dataset.t as TextKey);
  for (const el of all('[data-t-label]')) {
    el.setAttribute('aria-label', t(el.dataset.tLabel as TextKey));
    if (el instanceof HTMLInputElement && el.type === 'radio') el.parentElement!.title = t(el.dataset.tLabel as TextKey);
  }
  for (const item of all('#nav [data-for]')) item.hidden = item.dataset.for !== state.firmware;
  for (const a of all<HTMLAnchorElement>('#nav a')) {
    if (a.hash === `#${page}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }

  $('title').textContent = t(title);
  $('lead').textContent = t(pages[page].lead);
  // Without a keyboard there is nothing to set, so the page explains how to connect one.
  const free = 'free' in pages[page];
  $('blank').hidden = !ready || link !== null || free;
  $('faq-page').hidden = page !== 'faq';
  $('work').hidden = !link || (page !== 'clock' && page !== 'image');
  $('lighting-page').hidden = !link || page !== 'lighting';
  $('keys-page').hidden = !link || page !== 'keys';
  $('macros-page').hidden = !link || page !== 'macros';
  for (const name of ['home', 'gif', 'lights', 'remap', 'macro', 'power', 'link', 'profiles', 'test', 'diagnostics'] as const) $(`${name}-page`).hidden = !link || page !== name;
  $('later').hidden = ready;
  $('spec-open').hidden = link === null;
  if (link) spec.render();

  const status = $('status');
  status.className = `status ${busy ? 'busy' : link ? 'on' : connecting ? 'waiting' : ''}`;
  $('status-text').textContent =
    job === 'clock' ? t('statusSyncing')
    : job === 'upload' ? t('statusUploading', { percent: state.percent })
    : state.saving ? t('statusUploading', { percent: state.saving.percent })
    : job ? t('statusSaving')
    : link ? t('statusOn', { name: link.transport.name })
    : connecting ? t('statusConnecting')
    : t('statusOff');

  $('device-name').textContent = link ? link.transport.name : t('deviceNone');
  $('device-sub').textContent = t(link ? (link.board ? 'deviceJackrabbit' : 'deviceStock') : connecting ? 'statusConnecting' : 'statusOff');
  $<HTMLButtonElement>('device').disabled = busy || connecting || !isWebHidSupported();

  const supported = isWebHidSupported();
  $('blank').classList.toggle('waiting', connecting);
  $('blank-title').textContent = t(supported ? 'emptyTitle' : 'browserTitle');
  $('blank-body').textContent = t(supported ? 'emptyBody' : 'browserBody');
  $('connect-steps').hidden = !supported;
  $('connect').hidden = !supported;
  $<HTMLButtonElement>('connect').disabled = connecting;
  setButton($<HTMLButtonElement>('connect'), t(connecting ? 'connecting' : 'connect'), connecting ? 'working' : 'idle');

  const onClock = page === 'clock';
  $('auto-row').hidden = !onClock;
  $('image-options').hidden = onClock;

  const mine: Job = onClock ? 'clock' : 'upload';
  send.disabled = busy || (!onClock && (reading || state.plan.length === 0));
  if (job === mine) setButton(send, t(onClock ? 'syncing' : 'uploading'), 'working');
  else if (done === mine) setButton(send, t(onClock ? 'syncDone' : 'uploadDone'), 'done');
  else setButton(send, t(onClock ? 'sync' : 'upload'));
  $('send-note').textContent =
    busy && job !== mine ? t('waitForJob')
    : onClock ? syncedText()
    : state.lastUpload ? `${t('lastUpload', { file: state.lastUpload })}. ${t('replaces')}`
    : t('replaces');

  setButton($<HTMLButtonElement>('pick'), t(reading ? 'reading' : file ? 'pickOther' : 'pick'), reading ? 'working' : 'idle');
  $<HTMLButtonElement>('pick').disabled = busy || reading;
  $('file-name').textContent = file?.name ?? '';
  $('options').hidden = state.plan.length === 0;
  $('frames-field').hidden = state.frames.length < 2;
  renderFit($('fit-field'), state.size, t);
  for (const el of all<HTMLInputElement>('#options input')) el.disabled = busy || reading;
  const time = Math.max(1, Math.round(state.plan.length * SECONDS_PER_FRAME));
  $('summary').textContent = state.frames.length < 2
    ? t('summaryStill', { time })
    : t('summary', {
        used: new Set(state.plan.map((f) => f.source)).size,
        source: state.frames.length,
        length: number(state.plan.reduce((sum, f) => sum + f.delayMs, 0) / 1000),
        time,
      });

  $('progress-box').hidden = onClock || job !== 'upload';
  $<HTMLProgressElement>('progress').value = state.percent;
  $('progress-text').textContent = state.secondsLeft === null
    ? t('progress', { percent: state.percent })
    : t('progressLeft', { percent: state.percent, time: state.secondsLeft });

  $('face').hidden = !onClock;
  $('empty').hidden = onClock || (file !== null && !state.dragging);
  $('empty').textContent = t(state.dragging ? 'dropNow' : 'dropHere');
  canvas.setAttribute('aria-label', t(onClock ? 'previewClock' : 'previewImage'));
  bezel.classList.toggle('pickable', !onClock && !file && !busy && !reading);
  bezel.classList.toggle('reading', reading);
  bezel.classList.toggle('over', state.dragging);

  views[page]?.render();
  renderSaveCard();
  drawClock();
  moveMarker();
}

/* The Save card: a keyboard with Jackrabbit gets changes only when the user says so. */

/** The card that appears at the bottom when something isn't saved yet. */
const saveCard = $('save-card');
const saveYes = $<HTMLButtonElement>('save-yes');
const saveNo = $<HTMLButtonElement>('save-no');
let stopSaving: AbortController | null = null;

let uploading = false;

/** Everything that waits for Save, in words. */
const waiting = () => drafts.flatMap((draft) => draft.waiting());

/** Draws the Save card: what waits, how far a save is, or that it worked. */
function renderSaveCard() {
  const names = waiting();
  const { job, done, saving } = state;
  const working = job === 'save';
  const finished = done === 'save' && names.length === 0;
  // What arrived isn't waiting any more, so the button keeps its words until the card goes.
  if (!working && !finished) uploading = drafts.some((draft) => draft.uploads?.());
  const show = Boolean(state.link?.board) && (names.length > 0 || working || finished);
  if (show !== !saveCard.hidden) {
    saveCard.hidden = !show;
    document.body.classList.toggle('unsaved', show);
    if (show) play(saveCard, [{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'none' }], 280);
  }
  if (!show) return;
  $('save-title').textContent = t(finished ? 'okSaved' : saving ? 'savingWhat' : working ? 'savingAll' : 'unsaved', saving ? { what: saving.label } : {});
  $('save-list').textContent = finished ? '' : saving
    ? saving.secondsLeft === null ? t('progress', { percent: saving.percent }) : t('savingLeft', { percent: saving.percent, time: spanText(saving.secondsLeft, t) })
    : names.join(', ');
  const bar = $<HTMLProgressElement>('save-progress');
  bar.hidden = !saving;
  bar.value = saving?.percent ?? 0;
  setButton(saveYes, t(uploading ? (working ? 'uploading' : finished ? 'uploaded' : 'upload') : working ? 'saving' : finished ? 'saved' : 'save'), working ? 'working' : finished ? 'done' : 'idle');
  saveYes.disabled = job !== null || finished;
  saveNo.textContent = t(working ? 'stop' : 'cancel');
  saveNo.hidden = finished || (working && !saving);
  saveNo.disabled = working ? stopSaving === null || stopSaving.signal.aborted : job !== null;
}

/** Saves page after page and stops at the first failure. What did not arrive keeps waiting, so "Try again" sends only the rest. */
async function saveAll() {
  let at: Draft | undefined;
  await runBoard(
    'save',
    saveCard,
    async (board) => {
      const control = (stopSaving = new AbortController());
      try {
        for (at of drafts) {
          if (at.waiting().length === 0) continue;
          await at.save(board, (progress) => {
            watchForSilence('save');
            const same = state.saving?.percent === progress.percent && state.saving.label === progress.label;
            state.saving = progress;
            if (!same) render();
          }, control.signal);
          state.saving = null;
          render();
        }
      } finally {
        state.saving = null;
        stopSaving = null;
      }
    },
    (error) => {
      if (error instanceof BoardError && error.problem === 'stopped') notify('warn', 'warnStopped');
      else notify('bad', at?.problem(error) ?? 'errBoard', undefined, { key: 'retry', run: () => void saveAll() });
    },
  );
}

saveYes.addEventListener('click', () => void saveAll());
saveNo.addEventListener('click', () => {
  if (state.job === 'save') {
    stopSaving?.abort();
    render();
    return;
  }
  for (const draft of drafts) draft.cancel();
  notify('info', 'okCancelled');
  render();
});

/** When the clock was last sent; empty if it wasn't. */
const syncedText = () => (state.lastSync ? t('lastSync', { time: clockText(state.lastSync) }) : '');

/** The large clock. Only digits that changed are written, so each can slide in. */
function drawClock() {
  const now = new Date();
  const digits = [now.getHours(), now.getMinutes()].map((n) => String(n).padStart(2, '0')).join('');
  all('.time span').forEach((el, i) => {
    if (el.textContent === digits[i]) return;
    el.textContent = digits[i]!;
    play(el, [{ opacity: 0, transform: 'translateY(-30%)' }, { opacity: 1, transform: 'none' }], 320);
  });
  $('date').textContent = now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Slides the highlight in the menu to the open page. */
function moveMarker() {
  const link = document.querySelector<HTMLElement>('#nav a[aria-current]');
  if (!link) return;
  const marker = $('marker');
  marker.style.setProperty('--y', `${link.offsetTop}px`);
  marker.style.setProperty('--h', `${link.offsetHeight}px`);
  // The first position is set without sliding in from the top.
  requestAnimationFrame(() => marker.classList.add('ready'));
}

/* Preview: plays exactly the frames and delays that will be sent. */

let previewTimer: ReturnType<typeof setTimeout> | undefined;

/** Plays the chosen image on the drawn screen, with the times the keyboard will use. */
function startPreview() {
  clearTimeout(previewTimer);
  screen2d.clearRect(0, 0, canvas.width, canvas.height);
  if (state.page !== 'image' || state.plan.length === 0) return;
  let i = 0;
  const step = () => {
    const planned = state.plan[i]!;
    screen2d.putImageData(state.frames[planned.source]!.image, 0, 0);
    if (state.plan.length < 2) return;
    i = (i + 1) % state.plan.length;
    previewTimer = setTimeout(step, planned.delayMs);
  };
  step();
}

/* Navigation */

/** Shows the page in the address, or the first one if it doesn't fit the firmware. */
function openPage() {
  const next = pageFromUrl();
  if (!fits(next, state.firmware)) {
    location.replace(START[state.firmware]);
    return;
  }
  if (next === state.page) return;
  views[state.page]?.show(false);
  state.page = next;
  state.done = null;
  render();
  startPreview();
  views[next]?.show(state.link !== null);
  const page = $('page');
  page.classList.remove('enter');
  void page.offsetWidth; // Restarts the entry animation.
  page.classList.add('enter');
  document.querySelector('#nav a[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  scrollTo({ top: 0 });
  $('title').focus({ preventScroll: true });
}

/* Connection */

/** Finds out what an open keyboard runs. Closes it again if this app can't talk to it. */
async function identify(transport: Connection): Promise<Link> {
  if (!(transport instanceof RawHidTransport)) return { transport, keyboard: new Keyboard(transport), board: null };
  try {
    return { transport, keyboard: null, board: await Jackrabbit.open(transport) };
  } catch (error) {
    await transport.close();
    throw error instanceof NotJackrabbit ? new ConnectError('unsupported', error) : error;
  }
}

/** Switches the menu to the pages of this firmware and remembers it for the next visit. */
function useFirmware(firmware: Firmware) {
  if (state.firmware !== firmware) {
    state.firmware = firmware;
    save('firmware', firmware);
  }
  if (!fits(state.page, firmware)) location.replace(START[firmware]);
}

/** Also used to switch: the current keyboard stays until the new one is open. */
async function connect(open: () => Promise<Connection | null>) {
  if (state.connecting || state.job) return;
  const previous = state.link;
  toasts.clear();
  state.connecting = true;
  render();
  let changed = false;
  try {
    const transport = await open();
    changed = transport !== null && !(previous && transport.isSame(previous.transport));
    if (transport && changed) {
      changed = false;
      const link = await identify(transport);
      changed = true;
      if (previous) await previous.transport.close();
      state.link = link;
      useFirmware(link.board ? 'jackrabbit' : 'stock');
      state.lastSync = null;
      state.lastUpload = null;
      toasts.clear();
      notify('good', previous ? 'okSwitched' : 'okConnected', { name: transport.name });
    }
  } catch (error) {
    console.error(error);
    const problem = error instanceof ConnectError ? error.problem : error instanceof BoardError ? 'silent' : 'busy';
    const retry = { key: 'retry', run: chooseKeyboard } as const;
    if (problem === 'not-chosen') {
      // Closing the picker while a keyboard is in use simply keeps it.
      if (!state.link) notify('warn', 'warnNotChosen', undefined, retry);
    } else if (problem === 'unsupported') notify('bad', 'errUnsupported');
    else notify('bad', problem === 'incomplete' ? 'errIncomplete' : problem === 'silent' ? 'errSilent' : 'errBusy', undefined, retry);
    if (!state.link) shake($('blank'));
  }
  state.connecting = false;
  render();
  if (!changed) return;
  views[state.page]?.show(true);
  if (autoSync[0]!.checked) await syncClock();
}

/** Opens the browser's own list of keyboards. */
const chooseKeyboard = () => connect(requestKeyboard);

/** Forgets the connection and shows the page without a keyboard. */
function unlink() {
  state.link = null;
  spec.close();
  views[state.page]?.show(false);
  render();
}

/** Lets go of the keyboard when the user asks for it. */
async function disconnect() {
  const link = state.link;
  if (!link || state.job) return;
  unlink();
  toasts.clear();
  await link.transport.close();
  notify('info', waiting().length ? 'okDisconnectedKept' : 'okDisconnected', { name: link.transport.name });
}

const deviceMenu = $('device-menu');

/** The list of keyboards the browser already knows, for switching between them. */
async function fillDeviceMenu() {
  let known: Connection[] = [];
  try {
    known = await knownKeyboards();
  } catch (error) {
    console.error(error);
  }
  const { link } = state;
  if (link && !known.some((k) => k.isSame(link.transport))) known.unshift(link.transport);
  const items = known.map((keyboard) => {
    const current = link !== null && keyboard.isSame(link.transport);
    const item = document.createElement('button');
    item.type = 'button';
    item.append(icon(current ? 'check' : 'keys'), keyboard.name);
    if (current) {
      const note = document.createElement('small');
      note.textContent = t('deviceCurrent');
      item.append(note);
      item.setAttribute('aria-current', 'true');
    }
    item.addEventListener('click', () => {
      deviceMenu.hidePopover();
      if (!current) void connect(() => keyboard.open());
    });
    return item;
  });
  const none = document.createElement('p');
  none.textContent = t('deviceNoneKnown');
  $('known').replaceChildren(...(items.length ? items : [none]));
  $('device-off').hidden = link === null;
}

deviceMenu.addEventListener('beforetoggle', (event) => {
  if (event.newState !== 'open') return;
  const box = $('device').getBoundingClientRect();
  deviceMenu.style.setProperty('--left', `${box.left}px`);
  deviceMenu.style.setProperty('--top', `${box.bottom + 6}px`);
  void fillDeviceMenu();
});
$('device-search').addEventListener('click', () => {
  deviceMenu.hidePopover();
  void chooseKeyboard();
});
$('device-off').addEventListener('click', () => {
  deviceMenu.hidePopover();
  void disconnect();
});

/* Jobs */

let slowTimer: ReturnType<typeof setTimeout> | undefined;
let doneTimer: ReturnType<typeof setTimeout> | undefined;

/** Speaks up when the keyboard goes quiet, instead of leaving a spinner turning. */
function watchForSilence(job: Job) {
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => notify('warn', SLOW_TEXT[job]), SLOW_MS[job]);
}

/** Runs one job: locks the page, warns when the keyboard goes quiet, and shows how it ended. */
async function runJob(job: Job, stage: HTMLElement, work: (link: Link) => Promise<void>, onFailure: (error: unknown) => void) {
  const link = state.link;
  if (!link || state.job) return;
  toasts.clear();
  state.job = job;
  state.done = null;
  clearTimeout(doneTimer);
  for (const el of all('.ok')) el.classList.remove('ok');
  render();
  watchForSilence(job);
  let ok = false;
  try {
    await work(link);
    ok = true;
  } catch (error) {
    console.error(error);
    // When the cable was pulled, the disconnect handler has already said so.
    if (state.link === link) onFailure(error);
    shake(stage);
  }
  clearTimeout(slowTimer);
  toasts.close(SLOW_TEXT[job]);
  state.job = null;
  if (ok) {
    state.done = job;
    stage.classList.add('ok');
    pop(stage);
    clearTimeout(doneTimer);
    doneTimer = setTimeout(() => {
      state.done = null;
      stage.classList.remove('ok');
      render();
    }, DONE_MS);
  }
  render();
}

/** The same for one kind of firmware; with the other one connected, nothing happens. */
const run: App['run'] = async (job, stage, work, onFailure) => {
  if (state.link?.keyboard) await runJob(job, stage, ({ keyboard }) => work(keyboard!), onFailure);
};
const runBoard: App['runBoard'] = async (job, stage, work, onFailure) => {
  if (state.link?.board) await runJob(job, stage, ({ board }) => work(board!), onFailure);
};

/** Sends the computer's time to the keyboard, whichever firmware it has. */
const syncClock = () =>
  runJob(
    'clock',
    state.firmware === 'jackrabbit' ? $('home-bezel') : bezel,
    async ({ keyboard, board }) => {
      state.lastSync = await (board ?? keyboard).syncClock();
      notify('good', 'okSynced', { time: clockText(state.lastSync) });
    },
    () => notify('bad', 'errClock', undefined, { key: 'retry', run: syncClock }),
  );

/** Sends the chosen image to the screen of the stock firmware. */
const upload = () =>
  run(
    'upload',
    bezel,
    async (keyboard) => {
      const file = state.file!.name;
      state.percent = 0;
      state.secondsLeft = null;
      render();
      const pixels = new Map<number, Uint8Array>();
      const payload = animationPayload(
        state.plan.map(({ source, delayMs }) => {
          let data = pixels.get(source);
          if (!data) pixels.set(source, (data = rgbaToRgb565(state.frames[source]!.image.data)));
          return { pixels: data, delayMs };
        }),
      );
      const started = performance.now();
      await keyboard.uploadScreen(payload, (sent, total) => {
        watchForSilence('upload');
        const percent = Math.floor((sent / total) * 100);
        if (percent === state.percent) return;
        state.percent = percent;
        // The first blocks are slower, so wait before estimating.
        const elapsed = (performance.now() - started) / 1000;
        state.secondsLeft = sent >= 12 && sent < total ? Math.ceil((elapsed / sent) * (total - sent)) : null;
        render();
      });
      state.lastUpload = file;
      notify('good', 'okUploaded');
    },
    () => notify('bad', 'errUpload', undefined, { key: 'openClock', run: () => (location.hash = 'clock') }),
  );

/* Image */

/** Works out again which frames to send, after a new image or a different limit. */
function replan() {
  state.plan = planFrames(state.frames.map((f) => f.durationMs), Number(checked('frames')));
  render();
  startPreview();
}

/** Reads an image. `isNew` is false when the same one is only placed differently. */
async function loadFile(file: File, isNew = true) {
  if (state.reading || state.job) {
    notify('warn', 'warnBusyDrop');
    return;
  }
  state.reading = true;
  if (isNew) toasts.clear();
  render();
  try {
    const { frames, width, height } = await decodeImage(file, checked('fit') as Fit);
    state.frames = frames;
    state.size = { width, height };
    state.file = file;
    state.done = null;
    if (isNew) {
      notify('good', 'okFile', { file: file.name });
      pop(bezel);
      if (frames.length === MAX_SOURCE_FRAMES) notify('warn', 'warnLongFile', { count: MAX_SOURCE_FRAMES });
    }
  } catch (error) {
    console.error(error);
    const problem = error instanceof MediaError ? error.problem : 'unreadable';
    notify('bad', problem === 'type' ? 'errType' : problem === 'size' ? 'errSize' : 'errUnreadable', { file: file.name }, {
      key: 'pickOther',
      run: () => fileInput.click(),
    });
    shake(bezel);
  }
  state.reading = false;
  replan();
}

/* Preferences */

/** Stores a choice, and says so when the browser doesn't allow it. */
const remember = (key: string, value: string) => {
  if (!save(key, value)) notify('warn', 'warnStorage');
};

for (const [code, { name }] of Object.entries(languages)) langSelect.add(new Option(name, code));
langSelect.value = state.lang;
langSelect.addEventListener('change', () => {
  if (!isLang(langSelect.value)) return;
  state.lang = langSelect.value;
  render();
  toasts.translate();
  remember('lang', state.lang);
});

/** Light, dark, or whatever the system uses. public/theme.js sets it before the first paint. */
const theme = document.documentElement.dataset.theme ?? 'system';
for (const input of all<HTMLInputElement>("input[name='theme']")) {
  input.checked = input.value === theme;
  input.addEventListener('change', () => {
    if (input.value === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = input.value;
    remember('theme', input.value);
  });
}

for (const input of autoSync) {
  input.checked = load('autoSync') === '1';
  input.addEventListener('change', () => {
    for (const other of autoSync) other.checked = input.checked;
    remember('autoSync', input.checked ? '1' : '0');
  });
}

/* Pages with their own file */

/** What the pages get to see of all this. */
const app: App = {
  get job() { return state.job; },
  get done() { return state.done; },
  get board() { return state.link?.board ?? null; },
  get lastSync() { return syncedText(); },
  get waiting() { return waiting().length > 0; },
  t, clock: (time) => time.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false }), notify, dismiss: (key) => toasts.close(key), render, run, runBoard, remember,
  syncClock: () => syncClock(), openSpec: () => spec.open(),
};
/** The pages. Some need each other: macros need to know which keys run them, and keys the macros' names. */
const bindings = new Bindings(app);
const macros = macrosPage(app, bindings);
const board = boardPages(app);
const boardMacros = boardMacrosPage(app, () => remap.keys);
const remap = remapPage(app, boardMacros.names);
const gif = gifPage(app);
/** Saved in this order: the quick ones first, so a long GIF doesn't hold them up, and macros before the keys that run them. */
const drafts: Draft[] = [board.draft, boardMacros.draft, remap.draft, gif.draft];
/** The page behind each entry of the menu. */
const views: Partial<Record<Page, PageView>> = {
  ...board.views, macro: boardMacros.view, remap: remap.view, gif: gif.view, test: testPage(app), faq: faqPage(app),
  lighting: lightingPage(app), keys: keysPage(app, bindings, macros.latest), macros,
};

/** The window with the keyboard's specifications. */
const spec = new SpecSheet(
  t,
  () => state.link && { name: state.link.transport.name, usbId: state.link.transport.usbId, board: state.link.board },
  (error) => {
    console.error(error);
    notify('bad', 'errBoardRead');
  },
);
$('spec-open').addEventListener('click', () => spec.open());
const copySpec = $<HTMLButtonElement>('spec-copy');
copySpec.addEventListener('click', async () => {
  // The window covers the notices, so the button itself answers.
  const ok = await navigator.clipboard.writeText(spec.text()).then(() => true, () => false);
  $('spec-copied').textContent = t(ok ? 'okCopied' : 'errCopy');
  if (ok) pop(copySpec);
});

/* Events */

addEventListener('hashchange', openPage);
addEventListener('resize', moveMarker);
// Fonts change the height of the menu items.
void document.fonts.ready.then(moveMarker);

$('connect').addEventListener('click', chooseKeyboard);
send.addEventListener('click', () => (state.page === 'clock' ? syncClock() : upload()));
$('pick').addEventListener('click', () => fileInput.click());
bezel.addEventListener('click', () => bezel.classList.contains('pickable') && fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (file) void loadFile(file);
});
for (const el of all("input[name='frames']")) el.addEventListener('change', replan);
for (const el of all("input[name='fit']")) el.addEventListener('change', () => state.file && loadFile(state.file, false));

/** Highlights the places that take a file while one is dragged over the window. */
const setDragging = (on: boolean) => {
  if (state.dragging === on) return;
  state.dragging = on;
  document.body.classList.toggle('dragging', on);
  render();
};
// Handled on the whole page so a missed drop doesn't navigate away to the file.
addEventListener('dragover', (event) => {
  event.preventDefault();
  const target = state.link?.board ? 'gif' : 'image';
  if (state.link && state.page !== target && event.dataTransfer?.types.includes('Files')) location.hash = target;
  setDragging(true);
});
addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) setDragging(false);
});
addEventListener('drop', (event) => {
  event.preventDefault();
  setDragging(false);
  const files = event.dataTransfer?.files;
  const file = files?.[0];
  if (!file) {
    notify('warn', 'warnNoFile');
    return;
  }
  if (!state.link) {
    toasts.clear();
    notify('warn', 'warnConnectFirst');
    return;
  }
  if (state.link.board) {
    location.hash = 'gif';
    gif.take([...files], event.target);
    return;
  }
  location.hash = 'image';
  void loadFile(file).then(() => {
    if (files.length > 1 && state.file === file) notify('warn', 'warnManyFiles', { file: file.name });
  });
});
addEventListener('beforeunload', (event) => {
  if (state.job || waiting().length > 0) event.preventDefault();
});

// Last resort: nothing may fail without the user hearing about it.
const reload = { key: 'errUnexpected', tone: 'bad' } as const;
addEventListener('error', () => toasts.show(reload));
addEventListener('unhandledrejection', () => toasts.show(reload));

if (isWebHidSupported()) {
  navigator.hid.addEventListener('disconnect', ({ device }) => {
    if (!state.link?.transport.uses(device)) return;
    unlink();
    toasts.clear();
    notify('bad', waiting().length ? 'errUnpluggedKept' : 'errUnplugged');
  });
  // Each interface announces itself separately; give the others a moment to appear.
  let replug: ReturnType<typeof setTimeout> | undefined;
  navigator.hid.addEventListener('connect', () => {
    clearTimeout(replug);
    replug = setTimeout(() => state.link || connect(reopenKeyboard), 600);
  });
  void connect(reopenKeyboard);
}
if (!fits(state.page, state.firmware)) location.replace(START[state.firmware]);
if (state.page !== 'clock') startPreview();
setInterval(drawClock, 1000);
render();
