/**
 * The "Key functions" page for the stock firmware. bindings.ts keeps the choices and sends them;
 * pages/remap.ts is the same page for our own firmware.
 */
import type { App, PageView } from '../app.ts';
import type { KeySpec } from '../protocol/layout.ts';
import { canChange, isKeyAction, type KeyAction, type Layer, type MacroMode } from '../protocol/tables.ts';
import { setButton } from '../ui/button.ts';
import { $, all, check } from '../ui/dom.ts';
import type { TextKey } from '../ui/i18n.ts';
import { KEY_NAMES, keyOptions, MODS } from '../ui/key-names.ts';
import { KeyboardMap } from '../ui/keyboard-map.ts';
import { play } from '../ui/motion.ts';
import type { Bindings } from './bindings.ts';

/** Only the controls other owners confirmed on a Mac. */
const MEDIA: [usage: number, name: TextKey, short: string][] = [
  [0xcd, 'mPlay', '⏯'], [0xb5, 'mNext', '⏭'], [0xb6, 'mPrev', '⏮'], [0xb7, 'mStop', '⏹'], [0xe2, 'mMute', 'Mute'],
  [0xe9, 'mVolUp', 'Vol+'], [0xea, 'mVolDown', 'Vol−'], [0x6f, 'mBriUp', 'Bri+'], [0x70, 'mBriDown', 'Bri−'],
];
/** What a key can do as a mouse: id, name, short name, action. */
const MOUSE: [id: string, name: TextKey, short: string, action: KeyAction][] = [
  ['left', 'msLeft', 'Click', { type: 'mouse', button: 1 }],
  ['right', 'msRight', 'R-click', { type: 'mouse', button: 2 }],
  ['middle', 'msMiddle', 'M-click', { type: 'mouse', button: 4 }],
  ['up', 'msUp', 'Scroll↑', { type: 'wheel', up: true }],
  ['down', 'msDown', 'Scroll↓', { type: 'wheel', up: false }],
];

/** Actions are plain data, so their JSON is enough to compare them. */
const text = (action: KeyAction | undefined) => JSON.stringify(action);

/** Short enough for a keycap. */
function shortName(action: KeyAction, bindings: Bindings): string {
  switch (action.type) {
    case 'key':
      return MODS.filter((m) => action.mods & m.bit).map((m) => m.symbol).join('') + (KEY_NAMES.get(action.usage) ?? '');
    case 'media': return MEDIA.find(([usage]) => usage === action.usage)?.[2] ?? 'Media';
    case 'macro': return bindings.macro(action.slot)?.name || 'Macro';
    case 'off': return '✕';
    default: return MOUSE.find(([, , , a]) => text(a) === text(action))?.[2] ?? 'Mouse';
  }
}

/** What pressing "send" will do, for both pages. */
export function sendNote(app: App, bindings: Bindings): string {
  if (app.job !== null && app.job !== 'keys') return app.t('waitForJob');
  const count = bindings.changedKeys;
  const notes = [
    bindings.macrosChanged && app.t('macrosPending'),
    bindings.resetPending ? app.t('keysResetPending') : count > 0 && app.t('keysPending', { count }),
  ].filter((note) => note !== false);
  return notes.join(' ') || app.t(bindings.unsure ? 'keysUnsure' : 'keysNone');
}

/** Builds the page. `latestMacro` gives the macro last edited, which is offered first. */
export function keysPage(app: App, bindings: Bindings, latestMacro: () => number | null): PageView {
  let layer: Layer = 'base';
  let selected: KeySpec | null = null;

  const button = $<HTMLButtonElement>('keys-send');
  const board = $('keys-board');
  const keySelect = $<HTMLSelectElement>('act-key');
  const mediaSelect = $<HTMLSelectElement>('act-media');
  const mouseSelect = $<HTMLSelectElement>('act-mouse');
  const macroSelect = $<HTMLSelectElement>('act-macro');
  const macroCount = $<HTMLInputElement>('macro-count');

  /** Clicking a key opens it in the editor. */
  const map = new KeyboardMap($('keys-keys'), (key) => {
    if (!canChange(key.index, layer)) return;
    selected = key;
    app.render();
    play($('key-editor'), [{ opacity: 0.3, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 220);
  });

  /** Gives the selected key another function. */
  function assign(action: KeyAction | null) {
    if (!selected) return;
    bindings.assign(layer, selected.index, action);
    app.render();
  }

  /** The action the controls describe now. */
  function chosen(type: string): KeyAction | null {
    if (type === 'key') {
      const mods = all<HTMLInputElement>("input[name='mod']").reduce((sum, el) => sum | (el.checked ? Number(el.value) : 0), 0);
      return { type: 'key', mods, usage: Number(keySelect.value) };
    }
    if (type === 'media') return { type: 'media', usage: Number(mediaSelect.value) };
    if (type === 'mouse') return MOUSE.find(([id]) => id === mouseSelect.value)![3];
    if (type === 'macro') {
      const count = Math.min(255, Math.max(1, Math.round(Number(macroCount.value)) || 1));
      const mode = Number(all<HTMLInputElement>("input[name='macro-mode']").find((el) => el.checked)?.value ?? 0) as MacroMode;
      return { type: 'macro', slot: Number(macroSelect.value), mode, count: mode === 1 ? count : 1 };
    }
    return type === 'off' ? { type: 'off' } : null;
  }

  for (const input of all<HTMLInputElement>("input[name='layer']")) {
    input.addEventListener('change', () => {
      layer = input.value === 'fn' ? 'fn' : 'base';
      if (selected && !canChange(selected.index, layer)) selected = null;
      app.render();
    });
  }
  for (const input of all<HTMLInputElement>("input[name='act']")) {
    input.addEventListener('change', () => {
      if (input.value === 'key') {
        // Start from the key itself, without anything held.
        for (const mod of all<HTMLInputElement>("input[name='mod']")) mod.checked = false;
        keySelect.value = String(KEY_NAMES.has(selected!.usage) ? selected!.usage : 0x04);
      }
      if (input.value === 'macro') {
        if (bindings.macros.length === 0) {
          app.notify('info', 'macroNoneYet', undefined, { key: 'openMacros', run: () => (location.hash = 'macros') });
          app.render();
          return;
        }
        app.dismiss('macroAssignHint');
        const latest = latestMacro();
        if (latest !== null) macroSelect.value = String(latest);
        check('macro-mode', '0');
      }
      assign(chosen(input.value));
    });
  }
  for (const input of all<HTMLInputElement>("input[name='mod']")) {
    input.addEventListener('change', () => {
      const action = chosen('key');
      // "Modifiers only" with nothing held would do nothing: keep one held.
      if (!isKeyAction(action)) input.checked = true;
      assign(chosen('key'));
    });
  }
  keySelect.addEventListener('change', () => {
    const mods = all<HTMLInputElement>("input[name='mod']");
    if (keySelect.value === '0' && !mods.some((el) => el.checked)) mods[0]!.checked = true;
    assign(chosen('key'));
  });
  mediaSelect.addEventListener('change', () => assign(chosen('media')));
  mouseSelect.addEventListener('change', () => assign(chosen('mouse')));
  for (const el of [macroSelect, macroCount, ...all("input[name='macro-mode']")]) {
    el.addEventListener('change', () => assign(chosen('macro')));
  }

  $('keys-undo').addEventListener('click', () => {
    bindings.undoKeys();
    app.render();
  });
  $('keys-reset').addEventListener('click', () => {
    bindings.resetKeys();
    app.render();
  });
  button.addEventListener('click', () => void bindings.send(board));

  let language = '';
  /** Rebuilds the lists only when the language changed. */
  function fillLists() {
    const now = app.t('grpLetters') + app.t('mPlay');
    if (now === language) return;
    language = now;
    const keep = [keySelect.value, mediaSelect.value, mouseSelect.value];
    keySelect.replaceChildren(new Option(app.t('modsOnly'), '0'), ...keyOptions(app.t));
    mediaSelect.replaceChildren(...MEDIA.map(([usage, name]) => new Option(app.t(name), String(usage))));
    mouseSelect.replaceChildren(...MOUSE.map(([id, name]) => new Option(app.t(name), id)));
    if (keep[0]) [keySelect.value, mediaSelect.value, mouseSelect.value] = keep as [string, string, string];
  }

  /** The menu of macros, which changes with them. */
  function fillMacros() {
    const keep = macroSelect.value;
    macroSelect.replaceChildren(...bindings.macros.map((m) => new Option(m.name || app.t('macroUnnamed'), String(m.slot))));
    if (bindings.macros.some((m) => String(m.slot) === keep)) macroSelect.value = keep;
  }

  /** Shows what the selected key does. */
  function renderEditor() {
    $('key-prompt').hidden = selected !== null;
    $('key-form').hidden = selected === null;
    if (!selected) return;
    const action = bindings.draft[layer].get(selected.index);
    $('key-title').textContent = app.t(layer === 'fn' ? 'keyEditFn' : 'keyEdit', { key: selected.label });
    const kind = !action ? 'default' : action.type === 'wheel' ? 'mouse' : action.type;
    check('act', kind);
    for (const box of all<HTMLElement>('[data-act]')) box.hidden = box.dataset.act !== kind;
    if (action?.type === 'key') {
      for (const el of all<HTMLInputElement>("input[name='mod']")) el.checked = (action.mods & Number(el.value)) !== 0;
      keySelect.value = String(action.usage);
    } else if (action?.type === 'media') {
      mediaSelect.value = String(action.usage);
    } else if (action?.type === 'macro') {
      macroSelect.value = String(action.slot);
      check('macro-mode', String(action.mode));
      if (action.mode === 1) macroCount.value = String(action.count);
      $('macro-count-row').hidden = action.mode !== 1;
    } else if (kind === 'mouse') {
      mouseSelect.value = MOUSE.find(([, , , a]) => text(a) === text(action))![0];
    }
  }

  return {
    render() {
      const busy = app.job !== null;
      fillLists();
      fillMacros();
      check('layer', layer);
      map.each((key, el) => {
        const action = bindings.draft[layer].get(key.index);
        const label = el.firstElementChild!;
        const name = action ? shortName(action, bindings) : key.label;
        if (label.textContent !== name) {
          label.textContent = name;
          if (action) play(el, [{ transform: 'scale(.9)' }, { transform: 'none' }], 200);
        }
        el.classList.toggle('changed', action !== undefined);
        el.classList.toggle('waiting', bindings.differs(layer, key.index));
        el.classList.toggle('small', name.length > 4 * key.w);
        el.setAttribute('aria-pressed', String(key === selected));
        el.setAttribute('aria-label', action ? `${key.label}: ${name}` : key.label);
        el.setAttribute('aria-disabled', String(!canChange(key.index, layer)));
      });
      map.interactive = !busy;
      $<HTMLFieldSetElement>('keys-form').disabled = busy;
      renderEditor();

      button.disabled = busy || !bindings.waiting;
      if (app.job === 'keys') setButton(button, app.t('sendingKeys'), 'working');
      else if (app.done === 'keys') setButton(button, app.t('keysDone'), 'done');
      else setButton(button, app.t('sendKeys'));
      $<HTMLButtonElement>('keys-undo').disabled = busy || !bindings.keysWaiting;
      $<HTMLButtonElement>('keys-reset').disabled = busy;
      $('keys-note').textContent = sendNote(app, bindings);
    },
    show() {},
  };
}
