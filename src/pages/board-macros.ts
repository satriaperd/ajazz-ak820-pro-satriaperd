/**
 * The macro page for our own firmware: make, record and edit macros, and put them on keys.
 *
 * Macros are stored in the keyboard (protocol/board-macros.ts) and wait for Save like everything else. Which key runs
 * a macro is part of the key functions, so putting one on a key goes through the draft of pages/remap.ts.
 */
import type { App, Draft, PageView } from '../app.ts';
import {
  type Action, bankUsed, type BoardMacro, duration, fromRecording, isMacroKey, MACRO_NAME, MACRO_ROOM, MACRO_SLOTS, macroName, MAX_WAIT,
  PACES, type Play, type Pressed, TIMES, typable,
} from '../protocol/board-macros.ts';
import { BoardError, codeAt, type Jackrabbit, type KeyChange, KNOB, MATRIX, type Wiring } from '../protocol/jackrabbit.ts';
import { KEYS, type KeySpec } from '../protocol/layout.ts';
import { lockedBecause, longName, macroCode, macroSlot, MEDIA_KEYS, SAME, TYPING_KEYS } from '../ui/board-keys.ts';
import { setButton } from '../ui/button.ts';
import { $, all, check, checked } from '../ui/dom.ts';
import type { TextKey } from '../ui/i18n.ts';
import { MODS, usageFromCode } from '../ui/key-names.ts';
import { KeyboardMap } from '../ui/keyboard-map.ts';
import { play, shake } from '../ui/motion.ts';
import { isMac } from '../ui/platform.ts';
import { draggable } from '../ui/reorder.ts';
import { load } from '../ui/storage.ts';
import { icon } from '../ui/toast.ts';
import type { KeyDraft, MacroNames } from './remap.ts';

/** HID usages this file needs by name. */
const CAPS_LOCK = 0x39;
const ENTER = 0x28;
const SPACE = 0x2c;
/** What each way of running does, and the icon of each kind of step. */
const HINTS = { once: 'playOnceHint', times: 'playTimesHint', toggle: 'playToggleHint', hold: 'playHoldHint' } as const satisfies Record<Play, TextKey>;
const ICONS = { text: 'keys', tap: 'press', down: 'press', up: 'release', wait: 'clock' } as const satisfies Record<Action['do'], string>;

/** The ready-made macros on the "New macro" page. */
type Start = 'empty' | 'text' | 'copy' | 'shot' | 'app' | 'site' | 'emoji' | 'lock' | 'repeat';
/** A whole number within limits; anything that isn't a number becomes the lowest. */
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, Math.round(value) || low));
/** A copy that can be edited without touching what the keyboard has. */
const copy = (macros: readonly BoardMacro[]) => structuredClone(macros) as BoardMacro[];
/** What is worth storing: a text nobody typed yet is nothing. */
const tidy = (macros: readonly BoardMacro[]) => copy(macros).map((m) => ({ ...m, name: macroName(m.name.trim()), actions: m.actions.filter((a) => a.do !== 'text' || a.text) }));
/** Whether two sets would be stored alike. The order of the list doesn't matter, slots do. */
const sameMacros = (a: readonly BoardMacro[], b: readonly BoardMacro[]) => {
  const plain = (list: readonly BoardMacro[]) => JSON.stringify(tidy(list).sort((x, y) => x.slot - y.slot)
    .map((m) => [m.slot, m.name, m.play, m.times, m.pace, m.pause, m.actions.map((x) => [x.do, 'text' in x ? x.text : '', 'mods' in x ? x.mods : 0, 'key' in x ? x.key : 0, 'ms' in x ? x.ms : 0])]));
  return plain(a) === plain(b);
};

/** Macros that live in the keyboard's own memory: only the owner's firmware has them. */
export function boardMacrosPage(app: App, keys: () => KeyDraft): { view: PageView; draft: Draft; names: MacroNames } {
  let owner: Jackrabbit | null = null;
  /** What the keyboard has; null when its firmware has no macros. */
  let stored: BoardMacro[] | null = null;
  let macros: BoardMacro[] = [];
  let current: BoardMacro | null = null;
  /** Whether the ready-made macros are shown instead of the editor. */
  let choosing = false;
  let recording: { events: Pressed[] } | null = null;
  /** Changes with every look and save, so a late answer is dropped. */
  let round = 0;
  /** Grows when steps come, go or move; typing in one doesn't rebuild the list under the user's fingers. */
  let shape = 0;

  const editor = $('bm-editor');
  const list = $('bm-list');
  const stepList = $('bm-steps');
  const name = $<HTMLInputElement>('bm-name');
  const record = $<HTMLButtonElement>('bm-record');
  const times = $<HTMLInputElement>('bm-times');
  const pause = $<HTMLInputElement>('bm-pause');
  const about = $<HTMLDetailsElement>('bm-about');
  name.maxLength = MACRO_NAME;

  /** Whether the macros of the connected keyboard are here. */
  const ready = () => stored !== null && owner !== null && owner === app.board;
  const changed = () => stored !== null && !sameMacros(stored, macros);
  const nameOf = (macro: BoardMacro) => macro.name.trim() || app.t('macroUnnamed');
  /** Milliseconds as seconds, written the way the language does. */
  const seconds = (ms: number) => (ms / 1000).toLocaleString(document.documentElement.lang, { maximumFractionDigits: ms < 1000 ? 2 : 1 });

  /* Reading */

  /** Reads the macros from the keyboard. Unsaved changes stay. */
  async function read() {
    const board = app.board;
    const mine = ++round;
    if (!board) return;
    try {
      const answer = await board.macros();
      if (mine !== round || app.board !== board) return;
      // Changes that wait for Save outlive a pulled cable; everything else follows the keyboard.
      const keep = changed();
      const first = owner !== board;
      owner = board;
      stored = answer;
      if (!keep) {
        macros = copy(answer ?? []);
        current = macros.find((m) => m.slot === current?.slot) ?? macros[0] ?? null;
        shape++;
      }
      if (first) about.open = macros.length === 0;
    } catch (error) {
      if (mine !== round || app.board !== board) return;
      console.error(error);
      app.notify('bad', 'errBoardRead', undefined, { key: 'retry', run: () => void read() });
    }
    app.render();
  }

  /* Keys */

  /** A place a macro can sit: a key or the knob, on one layer. */
  interface Spot { layer: number; at: KeyChange['at']; label: string }
  /** The first layer of the side the keyboard's switch is on, the layer the page shows, and a place in words. */
  const side = () => (app.board?.system === 'windows' ? 0 : 2);
  const layer = () => side() + (checked('bm-layer') === 'base' ? 0 : 1);
  const label = (key: string, on: number) => (on % 2 ? `Fn + ${key}` : key) + (on - (on % 2) === side() ? '' : ` (${on < 2 ? 'Windows' : 'Mac'})`);

  /** Everywhere a macro sits, on both sides of the keyboard's switch. */
  function spotsOf(slot: number): Spot[] {
    const wiring = keys().wiring();
    if (!wiring) return [];
    const all4 = [side(), side() + 1, (side() + 2) % 4, (side() + 3) % 4];
    return all4.flatMap((on) => [
      ...KEYS.map((key) => ({ layer: on, at: MATRIX.get(key.index)!, label: label(key.label, on) })),
      ...([[MATRIX.get(KNOB)!, 'knobPress'], ['left', 'knobLeft'], ['right', 'knobRight']] as const).map(([at, text]) => ({ layer: on, at, label: label(app.t(text), on) })),
    ].filter((spot) => macroSlot(codeAt(wiring, spot.layer, spot.at)) === slot));
  }

  /** Where the browser remembers what a key did before. */
  const memoryOf = (spot: KeyChange | Spot) => `macroBefore:${spot.layer}:${spot.at}`;
  /** What the key did before it got a macro; as printed when this browser doesn't know. */
  function before(spot: Spot): number {
    const kept = Number(load(memoryOf(spot)) ?? NaN);
    if (Number.isInteger(kept) && kept >= 0 && kept <= 0xffff && macroSlot(kept) === null) return kept;
    return spot.layer % 2 ? SAME : (KEYS.find((key) => MATRIX.get(key.index) === spot.at)?.usage ?? 0);
  }
  /** Takes the macro off these places. */
  const release = (spots: readonly Spot[]) => keys().change(spots.map((spot) => ({ layer: spot.layer, at: spot.at, code: before(spot) })));

  /** Clicking a key puts the macro on it, or takes it off again. */
  const map = new KeyboardMap($('bm-keys'), (key) => {
    const wiring = keys().wiring();
    if (!wiring || !current) return;
    const spot = { layer: layer(), at: MATRIX.get(key.index)!, label: label(key.label, layer()) };
    const locked = lockedBecause(wiring, spot.layer, key.index, spot.at);
    if (locked) {
      app.notify('info', locked);
      return;
    }
    const code = codeAt(wiring, spot.layer, spot.at);
    if (macroSlot(code) === current.slot) {
      release([spot]);
      return;
    }
    if (macroSlot(code) === null) app.remember(memoryOf(spot), String(code));
    keys().change([{ layer: spot.layer, at: spot.at, code: macroCode(current.slot) }]);
    if (isBusyKey(wiring, key)) {
      app.notify('info', 'macroTook', { key: spot.label, what: longName(code, app.t) }, { key: 'restore', run: () => keys().change([{ layer: spot.layer, at: spot.at, code }]) });
    }
  });
  /** With Fn: whether the key already does something of its own there. */
  function isBusyKey(wiring: Wiring, key: KeySpec) {
    const code = codeAt(wiring, layer(), MATRIX.get(key.index)!);
    return layer() % 2 === 1 && code > SAME && code !== key.usage;
  }

  /* Macros */

  /** Shows a macro in the editor. */
  function open(macro: BoardMacro | null) {
    stopRecording();
    current = macro;
    choosing = false;
    shape++;
    app.render();
  }

  /** Runs an edit, or puts everything back when it doesn't fit any more. */
  function edit(change: (macro: BoardMacro) => void, reshape = true): boolean {
    if (!current) return false;
    const was = structuredClone(current);
    change(current);
    if (bankUsed(tidy(macros)) > MACRO_ROOM) {
      Object.assign(current, was);
      app.notify('warn', 'macroFull');
      shake(editor);
      shape++;
      app.render();
      return false;
    }
    app.dismiss('macroFull');
    if (reshape) shape++;
    app.render();
    return true;
  }
  const add = (...actions: Action[]) => edit((macro) => macro.actions.push(...actions));

  /** The name and steps of a ready-made macro, with the shortcuts of the system in use. */
  function starter(kind: Start): Pick<BoardMacro, 'name' | 'actions'> & Partial<BoardMacro> {
    const mac = side() === 2;
    /** Command on a Mac, Control elsewhere. */
    const main = mac ? 0x08 : 0x01;
    switch (kind) {
      case 'text': return { name: app.t('startTextName'), actions: [{ do: 'text', text: app.t('startTextSample') }] };
      case 'copy': return { name: app.t('startCopy'), actions: [{ do: 'tap', mods: main, key: 0x04 }, { do: 'wait', ms: 100 }, { do: 'tap', mods: main, key: 0x06 }] };
      // Command, Shift, 4 on a Mac; Windows, Shift, S elsewhere.
      case 'shot': return { name: app.t('startShot'), actions: [{ do: 'tap', mods: 0x0a, key: mac ? 0x21 : 0x16 }] };
      case 'app': return {
        name: app.t('startApp'),
        actions: [mac ? { do: 'tap', mods: 0x08, key: SPACE } : { do: 'tap', mods: 0, key: 0xe3 }, { do: 'wait', ms: 500 }, { do: 'text', text: mac ? 'Safari' : 'Edge' }, { do: 'wait', ms: 500 }, { do: 'tap', mods: 0, key: ENTER }],
      };
      // A new tab in the browser that is in front.
      case 'site': return { name: app.t('startSite'), actions: [{ do: 'tap', mods: main, key: 0x17 }, { do: 'wait', ms: 300 }, { do: 'text', text: 'google.com' }, { do: 'tap', mods: 0, key: ENTER }] };
      case 'emoji': return { name: app.t('startEmoji'), actions: [mac ? { do: 'tap', mods: 0x09, key: SPACE } : { do: 'tap', mods: 0x08, key: 0x37 }] };
      case 'lock': return { name: app.t('startLock'), actions: [mac ? { do: 'tap', mods: 0x09, key: 0x14 } : { do: 'tap', mods: 0x08, key: 0x0f }] };
      case 'repeat': return { name: app.t('startRepeat'), actions: [{ do: 'tap', mods: 0, key: SPACE }], play: 'toggle', pause: 1000 };
      case 'empty': {
        let number = macros.length + 1;
        while (macros.some((m) => m.name === app.t('macroNew', { number }))) number++;
        return { name: app.t('macroNew', { number }), actions: [] };
      }
    }
  }

  /** Adds a macro in the first free slot. */
  function create(kind: Start) {
    const slot = Array.from({ length: MACRO_SLOTS }, (_, i) => i).find((i) => !macros.some((m) => m.slot === i));
    if (slot === undefined) {
      app.notify('warn', 'boardMacroTooMany', { count: MACRO_SLOTS });
      return;
    }
    const macro: BoardMacro = { slot, play: 'once', times: TIMES.min, pace: PACES.normal, pause: 0, ...starter(kind) };
    macros.push(macro);
    if (bankUsed(tidy(macros)) > MACRO_ROOM) {
      macros.pop();
      app.notify('warn', 'macroFull');
      return;
    }
    about.open = false;
    open(macro);
    play(editor, [{ opacity: 0.3, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 220);
    editor.scrollIntoView({ block: 'nearest' });
    name.focus({ preventScroll: true });
    name.select();
  }

  /** Deletes the macro and frees its keys, with a way to undo both. */
  function remove() {
    if (!current) return;
    const removed = current;
    const at = macros.indexOf(removed);
    const spots = spotsOf(removed.slot);
    macros.splice(at, 1);
    if (spots.length) release(spots);
    open(macros[at] ?? macros[at - 1] ?? null);
    app.notify('info', 'macroDeleted', { name: nameOf(removed) }, {
      key: 'restore',
      run: () => {
        if (macros.some((m) => m.slot === removed.slot) || bankUsed(tidy([...macros, removed])) > MACRO_ROOM) {
          app.notify('warn', 'macroFull');
          return;
        }
        macros.splice(at, 0, removed);
        if (spots.length) keys().change(spots.map((spot) => ({ layer: spot.layer, at: spot.at, code: macroCode(removed.slot) })));
        open(removed);
      },
    });
  }

  /* Recording */

  const keepsTiming = () => $<HTMLInputElement>('bm-timing').checked;

  /** Ends the recording and adds what was typed to the macro. */
  function stopRecording() {
    if (!recording) return;
    const { events } = recording;
    recording = null;
    app.dismiss('macroKeyUnknown');
    const actions = current ? fromRecording(events, keepsTiming(), current.pace) : [];
    if (actions.length) {
      add(...actions);
      stepList.scrollTop = stepList.scrollHeight;
    }
    app.render();
  }

  /** Takes key presses while recording. */
  function onKey(event: KeyboardEvent) {
    if (!recording) return;
    // Everything typed belongs to the macro, not to the page.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    const { events } = recording;
    const down = event.type === 'keydown';
    const key = usageFromCode(event.code);
    if (key === undefined || !isMacroKey(key)) {
      if (down) app.notify('warn', 'macroKeyUnknown');
      return;
    }
    const at = event.timeStamp;
    const held = (k: number) => events.findLast((e) => e.key === k)?.down ?? false;
    if (key === CAPS_LOCK && isMac) {
      // A Mac reports Caps Lock once per press: down when it turns on, up when it turns off.
      events.push({ key, down: true, at }, { key, down: false, at });
    } else {
      if (down === held(key)) return;
      if (!down && event.key === 'Meta') {
        // A Mac never reports the release of keys pressed while Command was held.
        for (const k of new Set(events.map((e) => e.key))) if (k < 0xe0 && held(k)) events.push({ key: k, down: false, at });
      }
      events.push({ key, down, at });
    }
    drawRecording();
  }
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onKey, true);
  addEventListener('blur', stopRecording);

  /** Shows what was recorded so far. */
  function drawRecording() {
    if (!recording) return;
    const actions = fromRecording(recording.events, false, PACES.normal);
    $('bm-live').textContent = actions.length ? actions.map(inWords).join('  ') : app.t('recordWaiting');
  }

  /* Drawing */


  /** The name of a key in a step. */
  function keyLabel(key: number) {
    const media = MEDIA_KEYS.find(([code]) => code === key);
    if (media) return app.t(media[1]);
    return TYPING_KEYS.flatMap((group) => group.keys).find(([code]) => code === key)?.[1] ?? `#${key}`;
  }
  const symbols = (mods: number) => MODS.filter((m) => (mods | (mods >> 4)) & m.bit).map((m) => m.symbol).join('');
  /** A step as a short text, for the recording and for screen readers. */
  function inWords(action: Action): string {
    switch (action.do) {
      case 'text': return `“${action.text}”`;
      case 'tap': return symbols(action.mods) + keyLabel(action.key);
      case 'down': return app.t('macroPress', { key: keyLabel(action.key) });
      case 'up': return app.t('macroRelease', { key: keyLabel(action.key) });
      case 'wait': return app.t('stepWaitFor', { time: seconds(action.ms) });
    }
  }

  /** The list of macros on the left. */
  function drawList() {
    list.replaceChildren(...macros.map((macro) => {
      const item = document.createElement('button');
      item.type = 'button';
      if (macro === current && !choosing) item.setAttribute('aria-current', 'true');
      const title = document.createElement('b');
      title.textContent = nameOf(macro);
      const spots = spotsOf(macro.slot);
      const note = document.createElement('small');
      note.textContent = spots.length ? spots.map((spot) => spot.label).join(', ') : app.t('macroOnNone');
      item.append(title, note);
      item.addEventListener('click', () => (macro !== current || choosing) && open(macro));
      return item;
    }));
  }

  /** The keys a macro can press, built once per language and cloned for each step. */
  let keyList: HTMLOptGroupElement[] = [];
  let keyListLanguage = '';
  /** The menu of keys, built once per language. */
  function options() {
    const now = app.t('grpLetters') + app.t('mPlay');
    if (keyListLanguage !== now) {
      keyListLanguage = now;
      const group = (title: TextKey, entries: (readonly [number, string])[]) => {
        const el = document.createElement('optgroup');
        el.label = app.t(title);
        el.append(...entries.filter(([code]) => isMacroKey(code)).map(([code, text]) => new Option(text, String(code))));
        return el;
      };
      keyList = [...TYPING_KEYS.map(({ title, keys: entries }) => group(title, entries)), group('actMedia', MEDIA_KEYS.map(([code, text]) => [code, app.t(text)] as const))];
    }
    return keyList.map((el) => el.cloneNode(true));
  }

  /** A small button with only an icon; its text is for screen readers and the tooltip. */
  const small = (symbol: string, text: string, run: () => void, disabled = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(icon(symbol));
    button.setAttribute('aria-label', text);
    button.title = text;
    button.disabled = disabled;
    button.addEventListener('click', run);
    return button;
  };

  /** The controls for editing one step. */
  function control(action: Action): HTMLElement[] {
    switch (action.do) {
      case 'text': {
        const area = document.createElement('textarea');
        area.rows = Math.min(6, action.text.split('\n').length);
        area.value = action.text;
        area.spellcheck = false;
        area.placeholder = app.t('stepTextHere');
        area.setAttribute('aria-label', app.t('macroText'));
        const problem = document.createElement('p');
        problem.className = 'step-problem';
        problem.setAttribute('role', 'status');
        area.addEventListener('input', () => {
          const { text, unknown } = typable(area.value);
          problem.textContent = unknown.length ? app.t('stepTextUnknown', { chars: unknown.slice(0, 8).join(' ') }) : '';
          edit(() => (action.text = [...text].filter((c) => !unknown.includes(c)).join('')), false);
        });
        const box = document.createElement('div');
        box.className = 'step-text';
        box.append(area, problem);
        return [box];
      }
      case 'tap': {
        const mods = document.createElement('span');
        mods.className = 'mods';
        mods.append(...MODS.map((mod) => {
          const box = document.createElement('label');
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.checked = ((action.mods | (action.mods >> 4)) & mod.bit) !== 0;
          input.setAttribute('aria-label', mod.name);
          input.addEventListener('change', () => edit(() => {
            const both = mod.bit | (mod.bit << 4);
            action.mods = input.checked ? action.mods | mod.bit : action.mods & ~both;
          }, false));
          const face = document.createElement('span');
          face.textContent = mod.symbol;
          box.title = mod.name;
          box.append(input, face);
          return box;
        }));
        const select = document.createElement('select');
        select.append(...options());
        select.value = String(action.key);
        select.setAttribute('aria-label', app.t('pickKey'));
        select.addEventListener('change', () => edit(() => (action.key = Number(select.value)), false));
        return [mods, select];
      }
      case 'wait': {
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0.01';
        input.max = String(MAX_WAIT / 1000);
        input.step = 'any';
        input.value = String(action.ms / 1000);
        input.setAttribute('aria-label', app.t('stepWaitLabel'));
        input.addEventListener('change', () => {
          edit(() => (action.ms = clamp(Number(input.value) * 1000, 10, MAX_WAIT)), false);
          input.value = String(action.ms / 1000);
        });
        const unit = document.createElement('span');
        unit.textContent = app.t('secondsUnit');
        return [input, unit];
      }
      default: {
        const text = document.createElement('span');
        text.textContent = keyLabel(action.key);
        return [text];
      }
    }
  }

  const NAMES = { text: 'stepText', tap: 'stepTap', wait: 'stepWait', down: 'stepDown', up: 'stepUp' } as const satisfies Record<Action['do'], TextKey>;
  let drawn = '';
  /** The list of steps. Only built again when `shape` or the language changed. */
  function drawSteps() {
    const actions = current?.actions ?? [];
    const now = `${shape}|${document.documentElement.lang}`;
    $('bm-none').hidden = actions.length > 0 || recording !== null;
    stepList.hidden = actions.length === 0;
    if (now === drawn) return;
    drawn = now;
    const scrolled = stepList.scrollTop;
    stepList.replaceChildren(...actions.map((action, index) => {
      const row = document.createElement('li');
      row.className = action.do;
      const kind = document.createElement('b');
      kind.textContent = app.t(NAMES[action.do]);
      const body = document.createElement('div');
      body.className = 'step-body';
      body.append(...control(action));
      const step = app.t('stepNumber', { number: index + 1 });
      const grip = small('grip', app.t('stepMove', { step }), () => {}, actions.length < 2);
      grip.className = 'grip';
      draggable(stepList, grip, index, (from, to) => edit((macro) => macro.actions.splice(to, 0, ...macro.actions.splice(from, 1))));
      const tools = document.createElement('span');
      tools.className = 'step-tools';
      tools.append(small('close', app.t('stepRemove', { step }), () => edit((macro) => macro.actions.splice(index, 1))));
      row.append(grip, icon(ICONS[action.do]), kind, body, tools);
      return row;
    }));
    stepList.scrollTop = scrolled;
  }

  /** Colours the keys that run this macro on the drawn keyboard. */
  function drawKeys(busy: boolean) {
    const wiring = keys().wiring();
    const withFn = layer() % 2 === 1;
    map.interactive = !busy && wiring !== null;
    $('bm-keys-hint').textContent = app.t(withFn ? 'macroKeyFnHint' : 'macroKeyBaseHint');
    $('bm-side').textContent = app.t('macroSide', { side: side() === 0 ? 'Windows' : 'Mac' });
    map.each((key, button) => {
      const code = wiring && codeAt(wiring, layer(), MATRIX.get(key.index)!);
      const slot = code === null ? null : macroSlot(code);
      const mine = slot !== null && slot === current?.slot;
      const other = slot === null ? undefined : macros.find((m) => m.slot === slot);
      const busyKey = wiring !== null && isBusyKey(wiring, key);
      button.classList.toggle('changed', mine);
      button.classList.toggle('faint', !mine && busyKey);
      button.setAttribute('aria-pressed', String(mine));
      const does = other ? nameOf(other) : code !== null && busyKey ? longName(code, app.t) : '';
      button.title = does;
      button.setAttribute('aria-label', does ? `${label(key.label, layer())}: ${does}` : label(key.label, layer()));
    });
    const spots = current ? spotsOf(current.slot) : [];
    $('bm-on').replaceChildren(...spots.map((spot) => {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.append(spot.label, small('close', app.t('macroTakeOff', { key: spot.label }), () => release([spot])));
      return tag;
    }));
    $('bm-on-none').hidden = spots.length > 0;
  }

  /* Events */

  $('bm-create').addEventListener('click', () => {
    stopRecording();
    choosing = true;
    app.render();
    $('bm-start').scrollIntoView({ block: 'nearest' });
  });
  $('bm-start-close').addEventListener('click', () => open(current));
  for (const button of all<HTMLButtonElement>('[data-start]')) button.addEventListener('click', () => create(button.dataset.start as Start));
  name.addEventListener('input', () => edit((macro) => (macro.name = name.value), false));
  record.addEventListener('click', () => {
    if (recording) stopRecording();
    else if (current && !app.job) {
      recording = { events: [] };
      app.render();
      drawRecording();
    }
  });
  const focusLast = (selector: string) => stepList.querySelector<HTMLElement>(`li:last-child ${selector}`)?.focus();
  $('bm-add-text').addEventListener('click', () => { if (add({ do: 'text', text: '' })) focusLast('textarea'); });
  $('bm-add-tap').addEventListener('click', () => { if (add({ do: 'tap', mods: 0, key: ENTER })) focusLast('select'); });
  $('bm-add-wait').addEventListener('click', () => { if (add({ do: 'wait', ms: 500 })) focusLast('input'); });
  for (const input of all<HTMLInputElement>("input[name='bm-play']")) input.addEventListener('change', () => edit((macro) => (macro.play = input.value as Play), false));
  for (const input of all<HTMLInputElement>("input[name='bm-pace']")) input.addEventListener('change', () => edit((macro) => (macro.pace = PACES[input.value as keyof typeof PACES]), false));
  for (const input of all<HTMLInputElement>("input[name='bm-layer']")) input.addEventListener('change', () => app.render());
  times.min = String(TIMES.min);
  times.max = String(TIMES.max);
  times.addEventListener('change', () => edit((macro) => (macro.times = clamp(Number(times.value), TIMES.min, TIMES.max)), false));
  pause.max = String(MAX_WAIT / 1000);
  pause.addEventListener('change', () => edit((macro) => (macro.pause = clamp(Number(pause.value) * 1000, 0, MAX_WAIT)), false));
  $('bm-delete').addEventListener('click', remove);

  const draft: Draft = {
    waiting: () => (changed() ? [app.t('navMacros')] : []),
    async save(board) {
      const wanted = tidy(macros);
      round++;
      await board.saveMacros(wanted);
      stored = wanted;
    },
    problem: (error) => (error instanceof BoardError && error.problem === 'damaged' ? 'errMacroDamaged' : 'errMacro'),
    cancel: () => {
      stopRecording();
      macros = copy(stored ?? []);
      open(macros.find((m) => m.slot === current?.slot) ?? macros[0] ?? null);
    },
  };

  /** The page as main.ts sees it. */
  const view: PageView = {
    render() {
      const known = ready();
      const busy = app.job !== null || !known;
      const old = owner !== null && owner === app.board && stored === null;
      $('bm-old').hidden = !old;
      $('bm-reading').hidden = known || old;
      about.hidden = old;
      const asking = known && (choosing || macros.length === 0);
      $('bm-start').hidden = !asking;
      $('bm-start-close').hidden = macros.length === 0;
      $('bm-work').hidden = !known || macros.length === 0;
      editor.hidden = choosing || !current;
      $<HTMLFieldSetElement>('bm-form').disabled = busy;
      $<HTMLFieldSetElement>('bm-start-form').disabled = busy;
      if (!known) return;
      drawList();
      $('bm-room').textContent = app.t('macroRoom', { count: macros.length, max: MACRO_SLOTS, percent: Math.ceil((bankUsed(tidy(macros)) / MACRO_ROOM) * 100) });
      if (!current || choosing) return;

      if (document.activeElement !== name || name.value !== current.name) name.value = current.name;
      record.classList.toggle('recording', recording !== null);
      record.setAttribute('aria-pressed', String(recording !== null));
      setButton(record, app.t(recording ? 'macroStop' : 'macroRecord'));
      $('bm-live-box').hidden = recording === null;
      $('bm-adding').hidden = recording !== null;
      for (const id of ['bm-create', 'bm-delete']) $<HTMLButtonElement>(id).disabled = recording !== null;
      drawSteps();
      $('bm-length').textContent = current.actions.length ? app.t('macroLength', { time: seconds(duration(current)) }) : '';

      check('bm-play', current.play);
      $('bm-play-hint').textContent = app.t(HINTS[current.play]);
      $('bm-times-row').hidden = current.play !== 'times';
      $('bm-pause-row').hidden = current.play === 'once';
      if (document.activeElement !== times) times.value = String(current.times);
      if (document.activeElement !== pause) pause.value = String(current.pause / 1000);
      check('bm-pace', Object.entries(PACES).find(([, pace]) => pace === current!.pace)?.[0] ?? '');
      drawKeys(busy);
      $('bm-try-hint').textContent = app.t(app.waiting ? 'macroTrySave' : spotsOf(current.slot).length ? 'macroTryNow' : 'macroTryKey');
    },
    show(on) {
      if (!on) {
        stopRecording();
        choosing = false;
        round++;
        return;
      }
      void read();
      void keys().read();
    },
  };
  return { view, draft, names: { list: () => (ready() ? macros : []).map((m) => ({ slot: m.slot, name: m.name })), read } };
}
