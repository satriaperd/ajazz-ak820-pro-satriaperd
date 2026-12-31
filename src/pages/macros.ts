/**
 * The macro page for the stock firmware: record or type steps, and send them together with the key functions.
 * pages/board-macros.ts is the same for our own firmware.
 */
import type { App, PageView } from '../app.ts';
import { MAX_WAIT_MS, type MacroStep, MIN_WAIT_MS, releaseHeld, removeStep, tapSteps, textSteps } from '../protocol/macros.ts';
import { setButton } from '../ui/button.ts';
import { $, all, check, checked } from '../ui/dom.ts';
import type { TextKey } from '../ui/i18n.ts';
import { keyName, keyOptions, MODS, usageFromCode } from '../ui/key-names.ts';
import { play, shake } from '../ui/motion.ts';
import { icon } from '../ui/toast.ts';
import { type Bindings, type Macro, MAX_NAME } from './bindings.ts';
import { sendNote } from './keys.ts';

/** Names of the mouse buttons, by their bit. */
const MOUSE: Record<number, TextKey> = { 1: 'msLeft', 2: 'msRight', 4: 'msMiddle' };
const CAPS_LOCK = 0x39;
/** macOS reports Caps Lock differently, which matters while recording. */
const isMac = navigator.platform.startsWith('Mac');
/** A pause the keyboard can keep. */
const clampWait = (ms: number) => Math.min(MAX_WAIT_MS, Math.max(MIN_WAIT_MS, Math.round(ms) || MIN_WAIT_MS));

/** Builds the page. `latest` is the slot of the macro last open, for the key page. */
export function macrosPage(app: App, bindings: Bindings): PageView & { latest(): number | null } {
  buildModifierBoxes($('macro-mods'));
  let current: Macro | null = bindings.macros[0] ?? null;
  let recording: { steps: MacroStep[]; last: number } | null = null;

  const editor = $('macro-editor');
  const list = $('macro-list');
  const stepList = $('macro-steps');
  const name = $<HTMLInputElement>('macro-name');
  const record = $<HTMLButtonElement>('macro-record');
  const typed = $<HTMLTextAreaElement>('macro-text');
  const keySelect = $<HTMLSelectElement>('macro-key');
  const send = $<HTMLButtonElement>('macros-send');
  name.maxLength = MAX_NAME;

  /** Shows a macro in the editor. */
  function open(macro: Macro | null) {
    stopRecording();
    current = macro;
    app.render();
  }

  /** Adds an empty macro with a name that isn't taken. */
  function create() {
    let number = bindings.macros.length + 1;
    while (bindings.macros.some((m) => m.name === app.t('macroNew', { number }))) number++;
    const macro = bindings.addMacro(app.t('macroNew', { number }));
    if (!macro) {
      app.notify('warn', 'macroTooMany');
      return;
    }
    app.dismiss('macroNoneYet');
    open(macro);
    play(editor, [{ opacity: 0.3, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 220);
    name.focus();
    name.select();
  }

  /** Replaces the steps, unless they don't fit in the keyboard's memory. */
  function setSteps(steps: MacroStep[]): boolean {
    if (!current) return false;
    if (!bindings.setSteps(current, steps)) {
      app.notify('warn', 'macroFull');
      shake(editor);
      return false;
    }
    app.dismiss('macroFull');
    app.dismiss('macroTextUnknown');
    app.render();
    return true;
  }

  /** Adds steps at the end. */
  function append(steps: MacroStep[]) {
    if (!current || !setSteps([...current.steps, ...steps])) return false;
    stepList.scrollTop = stepList.scrollHeight;
    return true;
  }

  /* Recording */

  /** Listens to the keyboard from now on. */
  function startRecording() {
    if (!current || app.job) return;
    recording = { steps: [], last: performance.now() };
    app.render();
  }

  /** Ends the recording and adds what was typed to the macro. */
  function stopRecording() {
    if (!recording) return;
    const { steps } = recording;
    recording = null;
    app.dismiss('macroKeyUnknown');
    // The end of the recording is not a pause worth keeping.
    const last = steps.at(-1);
    if (last) steps[steps.length - 1] = { ...last, wait: MIN_WAIT_MS };
    append(releaseHeld(steps));
    app.render();
  }

  /** Adds a press or release, with the time since the last one. */
  function addRecorded(code: number, down: boolean) {
    if (!recording) return;
    if (!current || !bindings.fits(current, [...current.steps, ...releaseHeld([...recording.steps, { code, mouse: false, down, wait: MIN_WAIT_MS }])])) {
      stopRecording();
      app.notify('warn', 'macroFull');
      return;
    }
    const now = performance.now();
    const last = recording.steps.at(-1);
    if (last) recording.steps[recording.steps.length - 1] = { ...last, wait: clampWait(now - recording.last) };
    recording.steps.push({ code, mouse: false, down, wait: MIN_WAIT_MS });
    recording.last = now;
    drawSteps();
    stepList.scrollTop = stepList.scrollHeight;
  }

  /** Takes key presses while recording. */
  function onKey(event: KeyboardEvent) {
    if (!recording) return;
    // Everything typed belongs to the macro, not to the page.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    const code = usageFromCode(event.code);
    if (code === undefined) {
      if (event.type === 'keydown') app.notify('warn', 'macroKeyUnknown');
      return;
    }
    if (code === CAPS_LOCK && isMac) {
      // A Mac reports Caps Lock once per press: down when it turns on, up when it turns off.
      addRecorded(code, true);
      addRecorded(code, false);
      return;
    }
    const down = event.type === 'keydown';
    const held = recording.steps.findLast((s) => s.code === code)?.down ?? false;
    if (down === held) return;
    addRecorded(code, down);
    if (!down && event.key === 'Meta') {
      // A Mac never reports the release of keys pressed while Command was held.
      for (const step of releaseHeld(recording.steps).slice(recording.steps.length)) {
        if (step.code < 0xe0) addRecorded(step.code, false);
      }
    }
  }
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onKey, true);
  addEventListener('blur', stopRecording);

  /* Events */

  $('macro-create').addEventListener('click', create);
  $('macro-first').addEventListener('click', create);
  record.addEventListener('click', () => (recording ? stopRecording() : startRecording()));
  name.addEventListener('input', () => {
    if (!current) return;
    current.name = name.value;
    bindings.save();
    drawList();
  });
  for (const input of all("input[name='macro-add']")) {
    input.addEventListener('change', () => {
      stopRecording();
      app.render();
    });
  }
  $('macro-type').addEventListener('click', () => {
    const { steps, unknown } = textSteps(typed.value);
    if (unknown.length) {
      app.notify('warn', 'macroTextUnknown', { chars: unknown.slice(0, 8).join(' ') });
      shake(typed);
      return;
    }
    if (steps.length === 0) {
      typed.focus();
      return;
    }
    if (append(steps)) typed.value = '';
  });
  $('macro-tap').addEventListener('click', () => {
    const mods = all<HTMLInputElement>("input[name='macro-mod']").filter((el) => el.checked).map((el) => Number(el.value));
    const [kind, code] = keySelect.value.split(':');
    append(tapSteps(mods, { code: Number(code), mouse: kind === 'mouse' }));
  });
  $('macro-same').addEventListener('click', () => {
    const wait = clampWait(Number($<HTMLInputElement>('macro-wait').value));
    $<HTMLInputElement>('macro-wait').value = String(wait);
    if (current) setSteps(current.steps.map((step) => ({ ...step, wait })));
  });
  $('macro-clear').addEventListener('click', () => setSteps([]));
  $('macro-delete').addEventListener('click', () => {
    if (!current) return;
    const removed = current;
    const at = bindings.macros.indexOf(removed);
    const restore = bindings.removeMacro(removed);
    open(bindings.macros[at] ?? bindings.macros[at - 1] ?? null);
    app.notify('info', 'macroDeleted', { name: removed.name || app.t('macroUnnamed') }, {
      key: 'restore',
      run: () => {
        const restored = restore();
        if (restored) open(restored);
        else app.notify('warn', 'macroFull');
      },
    });
  });
  $('macro-assign').addEventListener('click', () => {
    location.hash = 'keys';
    app.notify('info', 'macroAssignHint');
  });
  send.addEventListener('click', () => void bindings.send(editor));

  /* Drawing */

  /** The list of macros on the left. */
  function drawList() {
    list.replaceChildren(...bindings.macros.map((macro) => {
      const item = document.createElement('button');
      item.type = 'button';
      if (macro === current) item.setAttribute('aria-current', 'true');
      const title = document.createElement('b');
      title.textContent = macro.name || app.t('macroUnnamed');
      const keys = bindings.keysOf(macro.slot).map(({ key, layer }) => (layer === 'fn' ? `Fn + ${key.label}` : key.label));
      const note = document.createElement('small');
      note.textContent = keys.length ? app.t('macroOn', { keys: keys.join(', ') }) : app.t('macroOnNone');
      item.append(title, note);
      item.addEventListener('click', () => macro !== current && open(macro));
      return item;
    }));
  }

  let drawn: unknown;
  let drawnLanguage = '';
  /** The list of steps, with those being recorded at the end. */
  function drawSteps(language = drawnLanguage) {
    const saved = current?.steps ?? [];
    const steps = recording ? [...saved, ...recording.steps] : saved;
    $('macro-steps-box').hidden = steps.length === 0;
    $('macro-steps-none').hidden = steps.length > 0;
    $('macro-count-label').textContent = app.t('macroSteps', { count: steps.length });
    if (drawn === steps && drawnLanguage === language) return;
    drawn = steps;
    drawnLanguage = language;
    stepList.replaceChildren(...steps.map((step, index) => {
      const row = document.createElement('li');
      const label = step.mouse ? app.t(MOUSE[step.code]!) : keyName(step.code);
      const action = app.t(step.down ? 'macroPress' : 'macroRelease', { key: label });
      const arrow = icon(step.down ? 'press' : 'release');
      const title = document.createElement('span');
      title.textContent = action;
      const wait = document.createElement('input');
      wait.type = 'number';
      wait.min = String(MIN_WAIT_MS);
      wait.max = String(MAX_WAIT_MS);
      wait.value = String(step.wait);
      wait.setAttribute('aria-label', app.t('macroWaitAfter', { step: action }));
      wait.addEventListener('change', () => {
        wait.value = String(clampWait(Number(wait.value)));
        if (!current) return;
        current.steps[index] = { ...step, wait: Number(wait.value) };
        bindings.save();
        renderSend();
      });
      const unit = document.createElement('small');
      unit.textContent = 'ms';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.append(icon('close'));
      remove.setAttribute('aria-label', app.t('macroRemoveStep', { step: action }));
      remove.addEventListener('click', () => current && setSteps(removeStep(current.steps, index)));
      row.className = step.down ? 'down' : 'up';
      row.append(arrow, title, wait, unit, remove);
      return row;
    }));
  }

  /** The button that sends keys and macros. */
  function renderSend() {
    send.disabled = app.job !== null || recording !== null || !bindings.waiting;
    if (app.job === 'keys') setButton(send, app.t('sendingKeys'), 'working');
    else if (app.done === 'keys') setButton(send, app.t('macrosDone'), 'done');
    else setButton(send, app.t('sendKeys'));
    $('macros-note').textContent = sendNote(app, bindings);
  }

  let filled = '';
  /** The menu of keys, built once per language. */
  function fillKeys() {
    const now = app.t('grpLetters') + app.t('msLeft');
    if (filled === now) return;
    filled = now;
    const keep = keySelect.value;
    const groups = keyOptions(app.t);
    for (const option of groups.flatMap((g) => [...g.querySelectorAll('option')])) option.value = `key:${option.value}`;
    const mouse = document.createElement('optgroup');
    mouse.label = app.t('actMouse');
    mouse.append(...Object.entries(MOUSE).map(([code, key]) => new Option(app.t(key), `mouse:${code}`)));
    keySelect.replaceChildren(...groups, mouse);
    if (keep) keySelect.value = keep;
  }

  return {
    latest: () => current?.slot ?? null,
    render() {
      const busy = app.job !== null;
      const empty = bindings.macros.length === 0;
      $('macro-none').hidden = !empty;
      $('macro-work').hidden = empty;
      $('macros-bar').hidden = empty && !bindings.waiting;
      $<HTMLFieldSetElement>('macros-form').disabled = busy;
      fillKeys();
      drawList();

      if (document.activeElement !== name || name.value !== current?.name) name.value = current?.name ?? '';
      const way = checked('macro-add') || 'record';
      check('macro-add', way);
      for (const box of all('[data-add]')) box.hidden = box.dataset.add !== way;
      record.classList.toggle('recording', recording !== null);
      record.setAttribute('aria-pressed', String(recording !== null));
      setButton(record, app.t(recording ? 'macroStop' : 'macroRecord'));
      $('macro-record-hint').textContent = app.t(recording ? 'macroRecordingHint' : 'macroRecordHint');
      for (const id of ['macro-same', 'macro-clear', 'macro-delete', 'macro-assign', 'macro-create']) {
        $<HTMLButtonElement>(id).disabled = recording !== null;
      }
      $<HTMLButtonElement>('macro-assign').disabled = recording !== null || !current?.steps.length;
      stepList.inert = recording !== null;
      drawSteps(document.documentElement.lang);

      const percent = bindings.memoryPercent;
      $<HTMLMeterElement>('macro-memory').value = percent;
      $('macro-memory-text').textContent = app.t('macroMemory', { percent });
      renderSend();
    },
    show(visible) {
      if (!visible) stopRecording();
    },
  };
}

/** Modifier check boxes for "add a key", in the order a Mac shows them. */
function buildModifierBoxes(host: HTMLElement) {
  host.append(...MODS.map(({ code, symbol, name }) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'macro-mod';
    input.value = String(code);
    const text = document.createElement('span');
    text.textContent = `${symbol} ${name}`;
    label.append(input, text);
    return label;
  }));
}
