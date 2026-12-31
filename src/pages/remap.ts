/**
 * The "Key functions" page for Jackrabbit and our own firmware: what every key and the knob do, with and without Fn,
 * for Windows and for Mac.
 *
 * Changes are kept as `steps` on top of what the keyboard has. That way each can be undone on its own, and Save only
 * sends what is really different. pages/keys.ts is the same page for the stock firmware.
 */
import type { App, Draft, PageView } from '../app.ts';
import { BoardError, CAPS_LOCK, capsRoleOf, codeAt, type Jackrabbit, type KeyChange, KNOB, MATRIX, type Wiring } from '../protocol/jackrabbit.ts';
import type { KeySpec } from '../protocol/layout.ts';
import {
  BOARD_KEYS, keyCode, type Kind, knobFix, lockedBecause, longName, macroCode, macroSlot, meaning, MEDIA_KEYS, OFF, rightKeysFix, SAME, shortName, TYPING_KEYS,
} from '../ui/board-keys.ts';
import { $, all, check, checked } from '../ui/dom.ts';
import { capsChanges, keyDifferences, keyPlan, withChanges } from '../ui/draft.ts';
import type { TextKey } from '../ui/i18n.ts';
import { KEY_NAMES } from '../ui/key-names.ts';
import { KeyboardMap, KNOB_KEY } from '../ui/keyboard-map.ts';
import { play } from '../ui/motion.ts';

/** What can be done with the knob, each with a function of its own. */
type Part = 'press' | 'left' | 'right';
const PARTS = { press: 'knobPress', left: 'knobLeft', right: 'knobRight' } as const satisfies Record<Part, TextKey>;

/** The key functions with their unsaved changes, for the page that puts macros on keys. */
export interface KeyDraft {
  /** Null while they haven't been read. */
  wiring(): Wiring | null;
  read(): Promise<void>;
  change(changes: KeyChange[]): void;
}
/** The macros in the keyboard, unsaved ones included. */
export interface MacroNames {
  list(): readonly { slot: number; name: string }[];
  read(): Promise<void>;
}

/** Builds the page. `keys` lets the macro page read and change the same draft. */
export function remapPage(app: App, macros: MacroNames): { view: PageView; draft: Draft; keys: KeyDraft } {
  let owner: Jackrabbit | null = null;
  /** What the keyboard has, and the same with the unsaved steps on top: the page shows that. */
  let stored: Wiring | null = null;
  let wiring: Wiring | null = null;
  let steps: KeyChange[][] = [];
  let selected: KeySpec | null = null;
  let visible = false;
  /** Changes with every look, so a late answer is dropped. */
  let round = 0;

  const keySelect = $<HTMLSelectElement>('remap-key');
  const mediaSelect = $<HTMLSelectElement>('remap-media');
  const boardSelect = $<HTMLSelectElement>('remap-function');
  const macroSelect = $<HTMLSelectElement>('remap-macro');
  const mods = all<HTMLInputElement>("input[name='remap-mod']");

  /** Which of the four layers is shown: Windows or Mac, without or with Fn. */
  const withFn = () => checked('remap-layer') === 'fn';
  const layer = () => (checked('remap-side') === 'windows' ? 0 : 2) + (withFn() ? 1 : 0);
  /** The place of a key in the wiring; for the knob, the chosen part of it. */
  const place = (key: KeySpec): KeyChange['at'] => {
    const part = checked('remap-part') as Part;
    return key.index === KNOB && part !== 'press' ? part : MATRIX.get(key.index)!;
  };

  /** Clicking a key opens it in the editor. */
  const map = new KeyboardMap($('remap-keys'), (key) => {
    selected = key;
    app.render();
    play($('remap-editor'), [{ opacity: 0.3, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 220);
  }, { extra: [KNOB_KEY] });

  /** Reads all layers from the keyboard. */
  async function look() {
    const board = app.board;
    const mine = ++round;
    if (!board) return;
    try {
      const answer = await board.wiring();
      if (mine !== round) return;
      if (owner !== board) {
        // Start on the side the keyboard's own switch is on.
        check('remap-side', board.system === 'windows' ? 'windows' : 'mac');
        selected = null;
        owner = board;
      }
      stored = answer;
      draw();
    } catch (error) {
      // A keyboard that was unplugged is reported by the app itself.
      if (mine !== round || app.board !== board) return;
      console.error(error);
      app.notify('bad', 'errBoardRead', undefined, { key: 'retry', run: () => void look() });
    }
    app.render();
  }

  /** Applies the steps to what the keyboard has. */
  function draw() {
    wiring = stored && withChanges(stored, steps);
  }
  /** Adds one change, which Undo takes back as a whole. */
  function step(changes: KeyChange[]) {
    if (!wiring || changes.length === 0) return;
    steps.push(changes);
    draw();
    app.render();
  }
  /** Whether the shown layer has something unsaved on this key; the knob also counts being turned. */
  function isUnsaved(key: KeySpec) {
    if (!stored || !wiring) return false;
    const spots: KeyChange['at'][] = key.index === KNOB ? [MATRIX.get(KNOB)!, 'left', 'right'] : [MATRIX.get(key.index)!];
    return spots.some((at) => codeAt(stored!, layer(), at) !== codeAt(wiring!, layer(), at));
  }

  /** Gives the selected key another function. */
  function assign(code: number) {
    if (!selected || !wiring) return;
    const at = place(selected);
    if (codeAt(wiring, layer(), at) === code) return;
    step([{ layer: layer(), at, code }]);
  }

  /** A key in words, such as "Fn + A". */
  function nameOf(key: KeySpec) {
    const name = key.index === KNOB ? app.t(PARTS[checked('remap-part') as Part]) : key.label;
    return withFn() ? `Fn + ${name}` : name;
  }

  const capsBox = $<HTMLFieldSetElement>('caps-box');
  for (const input of all<HTMLInputElement>("input[name='caps-role']")) {
    input.addEventListener('change', () => step(capsChanges(input.value as 'caps' | 'fn')));
  }

  const chosenKey = () => keyCode(mods.reduce((sum, el) => sum | (el.checked ? Number(el.value) : 0), 0), Number(keySelect.value));

  for (const input of all("input[name='remap-layer'], input[name='remap-side'], input[name='remap-part']")) {
    input.addEventListener('change', () => app.render());
  }
  for (const input of all<HTMLInputElement>("input[name='remap-kind']")) {
    input.addEventListener('change', () => {
      const kind = input.value as Kind;
      if (kind === 'key') {
        // Start from what is printed on the key, without anything held.
        for (const mod of mods) mod.checked = false;
        keySelect.value = String(selected && KEY_NAMES.has(selected.usage) ? selected.usage : 0x04);
        assign(chosenKey());
      } else {
        assign(kind === 'macro' ? macroCode(macros.list()[0]!.slot) : kind === 'media' ? MEDIA_KEYS[0]![0] : kind === 'board' ? BOARD_KEYS[0]![0] : kind === 'same' ? SAME : OFF);
      }
    });
  }
  for (const el of [keySelect, ...mods]) el.addEventListener('change', () => assign(chosenKey()));
  mediaSelect.addEventListener('change', () => assign(Number(mediaSelect.value)));
  boardSelect.addEventListener('change', () => assign(Number(boardSelect.value)));
  macroSelect.addEventListener('change', () => assign(Number(macroSelect.value)));

  $('fix-right-apply').addEventListener('click', () => step(rightKeysFix(wiring!)));
  $('fix-knob-apply').addEventListener('click', () => step(knobFix(wiring!)));
  $('remap-undo').addEventListener('click', () => {
    steps.pop();
    draw();
    app.render();
  });

  let language = '';
  /** Rebuilds the lists only when the language changed. */
  function fillLists() {
    const now = app.t('grpLetters') + app.t('mPlay');
    if (now === language) return;
    language = now;
    keySelect.replaceChildren(...TYPING_KEYS.map(({ title, keys }) => {
      const group = document.createElement('optgroup');
      group.label = app.t(title);
      group.append(...keys.map(([code, name]) => new Option(name, String(code))));
      return group;
    }));
    mediaSelect.replaceChildren(...MEDIA_KEYS.map(([code, name]) => new Option(app.t(name), String(code))));
    boardSelect.replaceChildren(...BOARD_KEYS.map(([code, name]) => new Option(app.t(name), String(code))));
  }

  /** Shows what the selected key does. */
  function renderEditor(busy: boolean) {
    $('remap-prompt').hidden = selected !== null;
    $('remap-form').hidden = selected === null || !wiring;
    if (!selected || !wiring) return;
    const at = place(selected);
    const code = codeAt(wiring, layer(), at);
    const locked = lockedBecause(wiring, layer(), selected.index, at);
    const { kind, code: listed, mods: heldMods } = meaning(code);
    $('remap-title').textContent = app.t('keyEdit', { key: nameOf(selected) });
    $('remap-part').hidden = selected.index !== KNOB;
    $('remap-locked').hidden = locked === null;
    if (locked) $('remap-locked').textContent = app.t(at === CAPS_LOCK ? 'lockedCaps' : locked);
    $('remap-change').hidden = locked !== null;
    $('remap-same').hidden = !withFn();
    check('remap-kind', kind);
    $('remap-other').hidden = kind !== 'other';
    $('remap-other').textContent = app.t('actOther', { code: longName(code, app.t) });
    for (const box of all<HTMLElement>('[data-kind]')) box.hidden = box.dataset.kind !== kind;
    if (kind === 'key') {
      for (const el of mods) el.checked = (heldMods & Number(el.value)) !== 0;
      keySelect.value = String(listed);
    } else if (kind === 'media') mediaSelect.value = String(listed);
    else if (kind === 'board') boardSelect.value = String(listed);
    const known = macros.list();
    $('remap-macros').hidden = known.length === 0 && kind !== 'macro';
    if (kind === 'macro') {
      const options = known.map(({ slot, name }) => new Option(name || app.t('macroUnnamed'), String(macroCode(slot))));
      // The key may still point at a macro that is gone.
      if (!known.some(({ slot }) => slot === macroSlot(code))) options.unshift(new Option(longName(code, app.t), String(code)));
      macroSelect.replaceChildren(...options);
      macroSelect.value = String(code);
    }
    $<HTMLFieldSetElement>('remap-change').disabled = busy;
  }

  /** What waits for Save on this page. */
  const draft: Draft = {
    // Without a keyboard the steps wait for it to come back; then the comparison decides what is left of them.
    waiting: () => (stored && wiring ? keyDifferences(stored, wiring).length : steps.length) > 0 ? [app.t('navKeys')] : [],
    async save(board) {
      const from = await board.wiring();
      const wanted = withChanges(from, steps);
      const { caps, keys } = keyPlan(from, wanted);
      round++;
      if (caps) await board.setCapsRole(caps);
      if (keys.length) await board.changeKeys(keys);
      stored = wanted;
      steps = [];
      draw();
    },
    problem: (error) => {
      // Part of it may have arrived, so show what the keyboard has now.
      if (visible) void look();
      return error instanceof BoardError && error.problem === 'refused' ? 'errKeyRefused' : 'errBoard';
    },
    cancel: () => {
      steps = [];
      draw();
    },
  };

  /** The page as main.ts sees it. */
  const view: PageView = {
    render() {
      const busy = app.job !== null || wiring === null || owner !== app.board;
      fillLists();
      $('remap-fixes').hidden = owner !== app.board || !wiring || (rightKeysFix(wiring).length === 0 && knobFix(wiring).length === 0);
      $('fix-right').hidden = !wiring || rightKeysFix(wiring).length === 0;
      $('fix-knob').hidden = !wiring || knobFix(wiring).length === 0;
      for (const id of ['fix-right-apply', 'fix-knob-apply', 'remap-undo']) $<HTMLButtonElement>(id).disabled = busy;
      if (steps.length === 0) $<HTMLButtonElement>('remap-undo').disabled = true;
      $('remap-reading').hidden = wiring !== null && owner === app.board;
      const caps = wiring && capsRoleOf((l) => codeAt(wiring!, l, CAPS_LOCK));
      check('caps-role', caps ?? '');
      $('caps-other').hidden = caps !== 'other';
      capsBox.disabled = busy;
      map.interactive = !busy;
      map.each((key, button) => {
        const at = MATRIX.get(key.index)!;
        const code = wiring && codeAt(wiring, layer(), at);
        const own = key.index === KNOB ? app.t('testKnob') : key.label;
        const does = code === null ? null : shortName(code);
        // Without Fn a key that does what is printed on it keeps its label; modifiers swap by design.
        const usual = code === key.usage || (!withFn() && key.usage >= 0xe0 && key.usage <= 0xe7);
        const name = key.index === KNOB || does === null || usual ? own : does;
        const label = button.firstElementChild!;
        if (label.textContent !== name) label.textContent = name;
        button.classList.toggle('small', name.length > key.w * 4.5);
        button.classList.toggle('faint', code === SAME);
        button.setAttribute('aria-pressed', String(key === selected));
        const unsaved = isUnsaved(key);
        button.classList.toggle('waiting', unsaved);
        button.setAttribute('aria-label', code === null ? own : `${own}: ${longName(code, app.t)}${unsaved ? `, ${app.t('unsavedKey')}` : ''}`);
      });
      renderEditor(busy);
    },
    show(on) {
      visible = on;
      if (on) {
        void look();
        void macros.read();
      } else round++;
    },
  };
  return { view, draft, keys: { wiring: () => (owner === app.board ? wiring : null), read: look, change: step } };
}
