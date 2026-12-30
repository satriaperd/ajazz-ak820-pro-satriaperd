import type { App, PageView } from '../app.ts';
import { BoardError, CAPS_LOCK, capsRoleOf, codeAt, type Jackrabbit, type KeyChange, KNOB, MATRIX, type Wiring } from '../protocol/jackrabbit.ts';
import type { KeySpec } from '../protocol/layout.ts';
import {
  BOARD_KEYS, keyCode, type Kind, knobFix, lockedBecause, longName, meaning, MEDIA_KEYS, OFF, rightKeysFix, SAME, shortName, TYPING_KEYS,
} from '../ui/board-keys.ts';
import { $, all, check, checked } from '../ui/dom.ts';
import type { TextKey } from '../ui/i18n.ts';
import { KEY_NAMES } from '../ui/key-names.ts';
import { KeyboardMap, KNOB_KEY } from '../ui/keyboard-map.ts';
import { isMac } from '../ui/platform.ts';
import { play } from '../ui/motion.ts';

type Part = 'press' | 'left' | 'right';
const PARTS = { press: 'knobPress', left: 'knobLeft', right: 'knobRight' } as const satisfies Record<Part, TextKey>;

export function remapPage(app: App): PageView {
  let owner: Jackrabbit | null = null;
  let wiring: Wiring | null = null;
  let selected: KeySpec | null = null;
  let visible = false;
  /** Changes with every look, so a late answer is dropped. */
  let round = 0;
  /** Earlier functions of what was changed since the page was opened, newest last. */
  let history: KeyChange[][] = [];

  const stage = $('remap-board');
  const keySelect = $<HTMLSelectElement>('remap-key');
  const mediaSelect = $<HTMLSelectElement>('remap-media');
  const boardSelect = $<HTMLSelectElement>('remap-function');
  const mods = all<HTMLInputElement>("input[name='remap-mod']");

  const withFn = () => checked('remap-layer') === 'fn';
  const layer = () => (checked('remap-side') === 'windows' ? 0 : 2) + (withFn() ? 1 : 0);
  const place = (key: KeySpec): KeyChange['at'] => {
    const part = checked('remap-part') as Part;
    return key.index === KNOB && part !== 'press' ? part : MATRIX.get(key.index)!;
  };

  const map = new KeyboardMap($('remap-keys'), (key) => {
    selected = key;
    app.render();
    play($('remap-editor'), [{ opacity: 0.3, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 220);
  }, { extra: [KNOB_KEY] });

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
        history = [];
        selected = null;
        owner = board;
      }
      wiring = answer;
    } catch (error) {
      // A keyboard that was unplugged is reported by the app itself.
      if (mine !== round || !visible || app.board !== board) return;
      console.error(error);
      app.notify('bad', 'errBoardRead', undefined, { key: 'retry', run: () => void look() });
    }
    app.render();
  }

  async function store(changes: KeyChange[], undoing: boolean, done: () => void) {
    if (!wiring || changes.length === 0) return;
    const before = wiring;
    round++;
    await app.runBoard('board', stage, async (board) => {
      await board.changeKeys(changes);
      wiring = {
        layers: before.layers.map((codes) => [...codes]),
        knob: before.knob.map((turn) => ({ ...turn })),
      };
      for (const { layer: l, at, code } of changes) {
        if (typeof at === 'number') wiring.layers[l]![at] = code;
        else wiring.knob[l]![at] = code;
      }
      if (undoing) history.pop();
      else history.push(changes.map(({ layer: l, at }) => ({ layer: l, at, code: codeAt(before, l, at) })));
      done();
    }, (error) => {
      app.notify('bad', error instanceof BoardError && error.problem === 'refused' ? 'errKeyRefused' : 'errBoard');
      // Part of it may have arrived, so show what the keyboard has now.
      void look();
    });
  }

  function assign(code: number) {
    if (!selected || !wiring) return;
    const at = place(selected);
    if (codeAt(wiring, layer(), at) === code) return;
    const key = nameOf(selected);
    void store([{ layer: layer(), at, code }], false, () => app.notify('good', 'okKey', { key, action: longName(code, app.t) }));
  }

  function nameOf(key: KeySpec) {
    const name = key.index === KNOB ? app.t(PARTS[checked('remap-part') as Part]) : key.label;
    return withFn() ? `Fn + ${name}` : name;
  }

  const capsBox = $<HTMLFieldSetElement>('caps-box');
  for (const input of all<HTMLInputElement>("input[name='caps-role']")) {
    input.addEventListener('change', () => {
      const role = input.value as 'caps' | 'fn';
      round++;
      void app.runBoard('board', capsBox, async (board) => {
        await board.setCapsRole(role);
        // Undoing an older change of this key would now meet a locked one.
        history = history.filter((changes) => changes.every(({ at }) => at !== CAPS_LOCK));
        app.notify('good', role === 'caps' ? 'okCaps' : 'okCapsFn');
      }, (error) => {
        console.error(error);
        app.notify('bad', 'errBoard');
      }).then(look);
    });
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
        assign(kind === 'media' ? MEDIA_KEYS[0]![0] : kind === 'board' ? BOARD_KEYS[0]![0] : kind === 'same' ? SAME : OFF);
      }
    });
  }
  for (const el of [keySelect, ...mods]) el.addEventListener('change', () => assign(chosenKey()));
  mediaSelect.addEventListener('change', () => assign(Number(mediaSelect.value)));
  boardSelect.addEventListener('change', () => assign(Number(boardSelect.value)));

  $('fix-right-apply').addEventListener('click', () => void store(rightKeysFix(wiring!), false, () => app.notify('good', 'okFixRight')));
  $('fix-knob-apply').addEventListener('click', () => void store(knobFix(wiring!), false, () => app.notify('good', 'okFixKnob')));
  $('remap-undo').addEventListener('click', () => {
    const last = history.at(-1);
    if (last) void store(last, true, () => app.notify('good', 'okUndone'));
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
    $<HTMLFieldSetElement>('remap-change').disabled = busy;
  }

  return {
    render() {
      const busy = app.job !== null || wiring === null || owner !== app.board;
      fillLists();
      $('remap-fixes').hidden = owner !== app.board || !wiring || (rightKeysFix(wiring).length === 0 && knobFix(wiring).length === 0);
      $('fix-right').hidden = !wiring || rightKeysFix(wiring).length === 0;
      $('fix-knob').hidden = !wiring || knobFix(wiring).length === 0;
      for (const id of ['fix-right-apply', 'fix-knob-apply', 'remap-undo']) $<HTMLButtonElement>(id).disabled = busy;
      if (history.length === 0) $<HTMLButtonElement>('remap-undo').disabled = true;
      $('remap-reading').hidden = wiring !== null && owner === app.board;
      const caps = wiring && capsRoleOf((l) => codeAt(wiring!, l, CAPS_LOCK));
      check('caps-role', caps ?? '');
      $('caps-other').hidden = caps !== 'other';
      capsBox.disabled = busy;
      $('iso-help').hidden = !isMac;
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
        button.setAttribute('aria-label', code === null ? own : `${own}: ${longName(code, app.t)}`);
      });
      renderEditor(busy);
    },
    show(on) {
      visible = on;
      if (on) void look();
      else round++;
    },
  };
}
