/**
 * The "Images & GIFs" page for our own firmware: three slots in the keyboard's screen memory.
 *
 * A chosen file is decoded and planned in the browser and waits for Save. The keyboard doesn't send pictures back,
 * so a small first frame and the file's name are kept in the browser to show what is stored.
 */
import type { App, Draft, PageView, Progress } from '../app.ts';
import { ACCEPTED_TYPES, type DecodedFrame, decodeImage, MAX_SOURCE_FRAMES, MediaError } from '../media/decode.ts';
import type { Fit } from '../media/fit.ts';
import { planFrames, type PlannedFrame } from '../media/timeline.ts';
import { BoardError, type Jackrabbit } from '../protocol/jackrabbit.ts';
import { type Bytes, FRAME_BYTES, rgbaToRgb565, SCREEN_SIDE } from '../protocol/packets.ts';
import { GIF_DELAY, GIF_FRAMES, GIF_SLOTS, type StoredGif } from '../protocol/screen-memory.ts';
import { setButton } from '../ui/button.ts';
import { $, checked } from '../ui/dom.ts';
import { renderFit } from '../ui/fit.ts';
import { pop, shake } from '../ui/motion.ts';
import { spanText } from '../ui/span.ts';
import { forget, load } from '../ui/storage.ts';

/** What the user can choose; the first is the quickest to save. */
const FRAME_CHOICES = [30, 50, GIF_FRAMES] as const;
/** Until this browser saved one: measured on a real keyboard, erasing and comparing included. */
const SECONDS_PER_FRAME = 2;
/** Where the measured upload speed is remembered, for the estimate next time. */
const SPEED_KEY = 'gifSeconds';
/** The keyboard can't send pictures back, so the browser remembers what each saved GIF looks like. */
const LOOK_KEY = 'gif-';

/** An image that waits for Save: the file, its own size, its frames, and which of them are sent. */
interface Chosen { file: File; width: number; height: number; source: DecodedFrame[]; plan: PlannedFrame[] }
/** One of the three places, with its card on the page. */
interface Slot {
  stored: StoredGif | null;
  /** Not saved yet: something else, or null to empty the slot. */
  change: Chosen | null | undefined;
  reading: boolean;
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  input: HTMLInputElement;
  timer?: ReturnType<typeof setTimeout>;
  /** What the canvas shows now, so drawing again doesn't restart it. */
  playing: unknown;
}

/** A part of a slot's card, by the end of its class name. */
const part = <T extends HTMLElement>(slot: Slot, name: string) => slot.el.querySelector<T>(`.gif-${name}`)!;

/** Pixels as text and back, because the browser's storage only takes text. */
function pack(pixels: Bytes): string {
  let text = '';
  for (const byte of pixels) text += String.fromCharCode(byte);
  return btoa(text);
}
function unpack(text: string): ImageData | null {
  let bytes: string;
  try {
    bytes = atob(text);
  } catch {
    return null;
  }
  if (bytes.length !== FRAME_BYTES) return null;
  const image = new ImageData(SCREEN_SIDE, SCREEN_SIDE);
  for (let i = 0; i < SCREEN_SIDE * SCREEN_SIDE; i++) {
    const value = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
    image.data.set([(value >> 11) * 255 / 31, ((value >> 5) & 63) * 255 / 63, (value & 31) * 255 / 31, 255], i * 4);
  }
  return image;
}

/** Builds the page. `take` is for files dropped anywhere on the window. */
export function gifPage(app: App): { view: PageView; draft: Draft; take: (files: File[], target: EventTarget | null) => void } {
  let owner: Jackrabbit | null = null;
  /** Null until the keyboard answered; false when its firmware has no GIFs. */
  let supported: boolean | null = null;
  let visible = false;

  /** The three slots, each with a card from the template in index.html. */
  const slots = Array.from({ length: GIF_SLOTS }, (_, index): Slot => {
    const el = $<HTMLTemplateElement>('gif-card').content.firstElementChild!.cloneNode(true) as HTMLElement;
    el.dataset.slot = String(index);
    const slot: Slot = {
      stored: null, change: undefined, reading: false, el, playing: undefined,
      canvas: el.querySelector('canvas')!, input: el.querySelector<HTMLInputElement>("input[type='file']")!,
    };
    slot.input.accept = ACCEPTED_TYPES.join();
    for (const radio of el.querySelectorAll<HTMLInputElement>("input[type='radio']")) {
      radio.name += `-${index}`;
      radio.addEventListener('change', () => {
        if (!slot.change) return;
        if (radio.name.startsWith('gif-fit')) void read(slot, slot.change.file, false);
        else replan(slot);
      });
    }
    part(slot, 'pick').addEventListener('click', () => slot.input.click());
    part(slot, 'screen').addEventListener('click', () => { if (isEmpty(slot) && !app.job && !slot.reading) slot.input.click(); });
    slot.input.addEventListener('change', () => {
      const file = slot.input.files?.[0];
      slot.input.value = '';
      if (file) void read(slot, file);
    });
    part(slot, 'remove').addEventListener('click', () => {
      // What was only chosen here goes first; a second click then removes what the keyboard has.
      slot.change = slot.change ? undefined : slot.change === null ? undefined : null;
      app.render();
    });
    $('gif-slots').append(el);
    return slot;
  });

  const numberOf = (slot: Slot) => slots.indexOf(slot) + 1;
  const nameOf = (slot: Slot) => app.t('gifSlot', { number: numberOf(slot) });
  const isEmpty = (slot: Slot) => slot.change === null || (slot.change === undefined && !slot.stored);
  /** How long one picture takes to send, as measured last time. */
  const secondsPerFrame = () => {
    const known = Number(load(SPEED_KEY));
    return known > 0.1 && known < 30 ? known : SECONDS_PER_FRAME;
  };

  /** What the browser remembers of a GIF in the keyboard. */
  interface Look { name: string; pixels: string }
  /** The name and first frame of a stored GIF, if this browser sent it. */
  function lookOf({ id }: StoredGif): { name: string; image: ImageData | null } | null {
    try {
      const { name, pixels } = JSON.parse(load(LOOK_KEY + id) ?? '') as Look;
      return { name, image: unpack(pixels) };
    } catch {
      return null;
    }
  }

  /** Asks the keyboard what its slots hold. */
  async function look() {
    const { board } = app;
    if (!board) return;
    try {
      const answer = await board.gifs();
      if (app.board !== board) return;
      supported = answer !== null;
      slots.forEach((slot, i) => {
        slot.stored = answer?.[i] ?? null;
        // Nothing is left to remove.
        if (slot.change === null && !slot.stored) slot.change = undefined;
      });
      app.dismiss('errBoardRead');
    } catch (error) {
      if (!visible || app.board !== board) return;
      console.error(error);
      app.notify('bad', 'errBoardRead', undefined, { key: 'retry', run: () => void look() });
    }
    app.render();
  }

  /** Reads a file for a slot. `isNew` is false when the same file is only placed differently. */
  async function read(slot: Slot, file: File, isNew = true) {
    if (slot.reading || app.job) {
      app.notify('warn', 'warnBusyDrop');
      return;
    }
    slot.reading = true;
    app.render();
    try {
      const { frames: source, width, height } = await decodeImage(file, checked(`gif-fit-${numberOf(slot) - 1}`) as Fit);
      slot.change = { file, width, height, source, plan: [] };
      if (isNew && source.length === MAX_SOURCE_FRAMES) app.notify('warn', 'warnLongFile', { count: MAX_SOURCE_FRAMES });
      if (isNew) pop(part(slot, 'screen'));
    } catch (error) {
      console.error(error);
      const problem = error instanceof MediaError ? error.problem : 'unreadable';
      app.notify('bad', problem === 'type' ? 'errType' : problem === 'size' ? 'errSize' : 'errUnreadable', { file: file.name }, {
        key: 'pickOther', run: () => slot.input.click(),
      });
      shake(part(slot, 'screen'));
    }
    slot.reading = false;
    replan(slot);
  }

  /** Works out again which frames are sent, after another choice of length. */
  function replan(slot: Slot) {
    if (slot.change) {
      const most = Number(checked(`gif-frames-${numberOf(slot) - 1}`)) || FRAME_CHOICES[0];
      slot.change = { ...slot.change, plan: planFrames(slot.change.source.map((f) => f.durationMs), most, GIF_DELAY) };
    }
    app.render();
  }

  /** Puts files into slots: the one they were dropped on first, then the empty ones. */
  function take(files: File[], target: EventTarget | null) {
    const on = target instanceof Element ? target.closest<HTMLElement>('[data-slot]') : null;
    const order = on ? [slots[Number(on.dataset.slot)]!] : [];
    order.push(...slots.filter((slot) => !order.includes(slot) && isEmpty(slot)));
    if (supported === false) return;
    if (order.length === 0) return app.notify('warn', 'gifNoRoom');
    files.slice(0, order.length).forEach((file, i) => void read(order[i]!, file));
    if (files.length > order.length) app.notify('warn', 'gifTooMany', { count: order.length });
  }

  /* The small screens: they play exactly what will be sent. */

  /** Plays a slot's image on its card, or shows the remembered first frame. */
  function play(slot: Slot) {
    const { change, stored } = slot;
    const wanted = !visible ? undefined : change ? change.plan : change === null ? null : stored?.id ?? null;
    if (slot.playing === wanted) return;
    slot.playing = wanted;
    clearTimeout(slot.timer);
    const context = slot.canvas.getContext('2d')!;
    context.clearRect(0, 0, SCREEN_SIDE, SCREEN_SIDE);
    if (!visible) return;
    if (!change) {
      const image = change === undefined && stored ? lookOf(stored)?.image : null;
      if (image) context.putImageData(image, 0, 0);
      return;
    }
    let i = 0;
    const step = () => {
      const { source, delayMs } = change.plan[i]!;
      context.putImageData(change.source[source]!.image, 0, 0);
      if (change.plan.length < 2) return;
      i = (i + 1) % change.plan.length;
      slot.timer = setTimeout(step, delayMs);
    };
    if (change.plan.length) step();
  }

  /** Length and number of frames in words. */
  function facts(slot: Slot): string {
    const { change, stored } = slot;
    if (change === null) return app.t('gifWillGo');
    if (!change) return stored ? app.t(stored.frames === 1 ? 'gifStill' : 'gifFrames', { count: stored.frames }) : app.t('gifEmptyHint');
    const time = spanText(change.plan.length * secondsPerFrame(), app.t);
    if (change.source.length < 2) return app.t('gifStillTime', { time });
    return app.t('gifSummary', {
      used: new Set(change.plan.map((f) => f.source)).size, source: change.source.length,
      length: spanText(change.plan.reduce((sum, f) => sum + f.delayMs, 0) / 1000, app.t), time,
    });
  }

  /** Draws one card. */
  function renderSlot(slot: Slot) {
    const { change, stored } = slot;
    const known = change === undefined && stored ? lookOf(stored) : null;
    const locked = app.job !== null || supported === null || slot.reading;
    part(slot, 'title').textContent = nameOf(slot);
    slot.canvas.setAttribute('aria-label', app.t('gifPreview', { number: numberOf(slot) }));
    part(slot, 'badge').hidden = change === undefined;
    const empty = part(slot, 'empty');
    empty.hidden = !isEmpty(slot) && (change !== undefined || Boolean(known?.image));
    empty.textContent = app.t(!isEmpty(slot) ? 'gifNoPreview' : change === null ? 'gifEmptied' : 'dropHere');
    const screen = part(slot, 'screen');
    screen.classList.toggle('pickable', isEmpty(slot) && !locked);
    screen.classList.toggle('reading', slot.reading);
    part(slot, 'name').textContent = change ? change.file.name : known?.name ?? (isEmpty(slot) ? app.t('gifEmpty') : app.t('gifOnBoard'));
    part(slot, 'facts').textContent = facts(slot);
    const pick = part<HTMLButtonElement>(slot, 'pick');
    setButton(pick, app.t(slot.reading ? 'reading' : isEmpty(slot) ? 'pick' : 'pickOther'), slot.reading ? 'working' : 'idle');
    pick.disabled = locked;
    const remove = part<HTMLButtonElement>(slot, 'remove');
    remove.textContent = app.t(change !== undefined && (stored || change === null) ? 'gifKeep' : 'gifRemove');
    remove.hidden = change === undefined && !stored;
    remove.disabled = locked;
    part(slot, 'options').hidden = !change;
    if (change) renderFit(part(slot, 'fit'), change, app.t);
    part(slot, 'length').hidden = !change || change.source.length < 2;
    for (const radio of slot.el.querySelectorAll<HTMLInputElement>("input[type='radio']")) radio.disabled = locked;
    play(slot);
  }

  /* Saving */

  /** Sends one slot, or empties it. */
  async function send(board: Jackrabbit, slot: Slot, tell: (progress: Progress) => void, stop: AbortSignal) {
    const { change } = slot;
    if (!change) {
      await board.saveGif(slots.indexOf(slot), null);
      slot.stored = null;
      slot.change = undefined;
      return;
    }
    const packed = new Map<number, Bytes>();
    const pictures = change.plan.map(({ source }) => {
      let pixels = packed.get(source);
      if (!pixels) packed.set(source, (pixels = rgbaToRgb565(change.source[source]!.image.data)));
      return pixels;
    });
    const label = nameOf(slot);
    const started = performance.now();
    const passed = () => (performance.now() - started) / 1000;
    tell({ label, percent: 0, secondsLeft: Math.ceil(pictures.length * secondsPerFrame()) });
    const id = await board.saveGif(slots.indexOf(slot), { pictures, delays: change.plan.map((f) => f.delayMs) }, (done, total) => {
      const left = done >= 1 ? (passed() / done) * (total - done) : (total - done) * secondsPerFrame();
      tell({ label, percent: Math.floor((done / total) * 100), secondsLeft: Math.ceil(left) });
    }, stop);
    app.remember(SPEED_KEY, (passed() / pictures.length).toFixed(2));
    app.remember(LOOK_KEY + id, JSON.stringify({ name: change.file.name, pixels: pack(pictures[0]!) } satisfies Look));
    slot.stored = { frames: pictures.length, id: id! };
    slot.change = undefined;
    // Two slots may hold the same GIF, and unsaved ones still show the old one.
    forget(LOOK_KEY, slots.flatMap(({ stored }) => (stored ? [LOOK_KEY + stored.id] : [])));
  }

  /** What waits for Save on this page. */
  const draft: Draft = {
    uploads: () => slots.some((slot) => slot.change && !slot.reading),
    waiting: () => slots.filter((slot) => slot.change !== undefined && !slot.reading).map(nameOf),
    async save(board, tell, stop) {
      try {
        for (const slot of slots) if (slot.change !== undefined) await send(board, slot, tell, stop);
      } catch (error) {
        // An interrupted slot is empty now.
        void look();
        throw error;
      }
    },
    problem: (error) =>
      !(error instanceof BoardError) ? 'errBoard' : error.problem === 'damaged' ? 'errGifDamaged' : error.problem === 'silent' ? 'errBoard' : 'errGif',
    cancel: () => { for (const slot of slots) slot.change = undefined; },
  };

  const view: PageView = {
    render() {
      $('gif-old').hidden = supported !== false;
      $('gif-work').hidden = supported === false;
      for (const slot of slots) renderSlot(slot);
    },
    show(on) {
      visible = on && app.board !== null;
      if (owner !== app.board) {
        owner = app.board;
        supported = null;
        for (const slot of slots) slot.stored = null;
      }
      for (const slot of slots) play(slot);
      if (visible) void look();
    },
  };
  return { view, draft, take };
}
