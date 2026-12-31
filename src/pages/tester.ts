/**
 * The key test: press every key once and see that it arrives.
 *
 * The browser reports most keys. Fn, media keys and the like never reach it; for those the keyboard's own count of
 * presses is compared with what the browser saw (ui/key-test.ts).
 */
import type { App, PageView } from '../app.ts';
import { type Jackrabbit, type Keymap, KNOB, MATRIX } from '../protocol/jackrabbit.ts';
import type { KeySpec } from '../protocol/layout.ts';
import { setButton } from '../ui/button.ts';
import { $ } from '../ui/dom.ts';
import type { TextKey } from '../ui/i18n.ts';
import { KEY_NAMES, usageFromCode } from '../ui/key-names.ts';
import { HiddenPresses, testPlan } from '../ui/key-test.ts';
import { KeyboardMap, KNOB_KEY } from '../ui/keyboard-map.ts';
import { isMac } from '../ui/platform.ts';
import { pop } from '../ui/motion.ts';

/** How often the keyboard is asked for its count of presses. */
const LOOK_MS = 250;
/** Every so many looks, check whether the Win/Mac switch moved: the keys send other codes then. */
const SWITCH_LOOKS = 8;
/** Holding Esc this long ends the test. */
const STOP_MS = 2000;
/** How long a key stays lit when nobody reports it going up: Caps Lock on a Mac, and keys only the keyboard sees. */
const TAP_MS = 220;
/** Codes this file needs by name. */
const PLAY = 0xae;
const F1 = 0x3a;

/** Builds the page. */
export function testPage(app: App): PageView {
  /** The keyboard these results belong to. */
  let owner: Jackrabbit | null | undefined;
  let keymap: Keymap | null = null;
  let plan = testPlan(null);
  let ready = false;
  let visible = false;
  let running = false;
  /** The sentence above the keyboard, and the key it names. */
  let said: { key: TextKey; name?: number } = { key: 'testStart' };
  /** A key the user clicked to say "I press this one next", for keys that can't be told apart. */
  let picked: number | null = null;
  /** Presses the browser saw, to compare with the keyboard's own count. */
  let seen = 0;
  /** A modifier that is down but may belong to a key that sends a combination. It counts when let go alone. */
  let waiting: number | null = null;
  /** The rest of a combination whose key is already settled. */
  let ignored: number[] = [];
  /** Changes with every start, so an answer to an earlier one is dropped. */
  let round = 0;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  /** Keys that are down now, and keys that passed. */
  const held = new Set<number>();
  const passed = new Set<number>();

  const progress = $<HTMLProgressElement>('test-progress');
  const map = new KeyboardMap($('test-keys'), (key) => pick(key.index), { extra: [KNOB_KEY] });

  /** What the keyboard sends for a key. */
  const codeOf = (key: number) => keymap?.base[MATRIX.get(key)!];
  /** The name on the drawn key. */
  function nameOf(key: KeySpec) {
    if (key.index === KNOB) return app.t('testKnob');
    const code = codeOf(key.index);
    // F keys keep the name printed on them, whatever they do without Fn.
    if (key.usage >= F1 && key.usage < F1 + 12) return key.label;
    if (code === PLAY) return '⏯';
    // The picture says what the key does here, except for modifiers: those swap sides with the Win/Mac switch.
    return code !== undefined && code !== key.usage ? (KEY_NAMES.get(code) ?? key.label) : key.label;
  }

  /** Treats every key as let go. */
  function release() {
    held.clear();
    waiting = null;
    ignored = [];
  }

  /** Marks a key as working. */
  function pass(key: number) {
    const fresh = !passed.has(key);
    passed.add(key);
    if (fresh && passed.size === plan.keys.length) app.notify('good', 'okTest');
  }

  /** The user clicked a key on the picture. */
  function pick(key: number) {
    if (!plan.keys.includes(key)) return;
    if (!app.board) {
      // Nothing can confirm these on the stock firmware, so the owner decides.
      if (passed.has(key)) passed.delete(key);
      else pass(key);
    } else {
      picked = picked === key ? null : key;
      said = picked === null ? { key: 'testStart' } : { key: 'testPress', name: key };
    }
    app.render();
  }

  /* Keys the browser sees */

  /** The page's own controls keep working while a window is open or a list is in use. */
  const isElsewhere = (event: KeyboardEvent) =>
    !running || document.querySelector('dialog[open], :popover-open') !== null || (event.target instanceof Element && event.target.matches('select, input, textarea'));

  /** A key went down or up in the browser. */
  function press(code: string, down: boolean) {
    const usage = usageFromCode(code);
    if (usage === undefined) return;
    const found = plan.seen.get(usage);
    const twins = plan.twins.get(usage);
    const key = found?.key ?? (picked !== null && twins?.includes(picked) ? picked : undefined);
    const chord = plan.chords.find((c) => c.key === picked && (c.mods.includes(usage) || c.usage === usage));
    if (down && chord) {
      settle(chord.key);
      ignored = [...chord.mods, chord.usage];
      return;
    }
    if (ignored.includes(usage)) {
      if (!down) ignored = [];
      return;
    }
    if (down && waiting !== null && plan.chords.some((c) => c.mods.includes(waiting!) && c.usage === usage)) {
      // One key may have sent both, so neither is proven.
      release();
      said = { key: 'testUnseen' };
      return;
    }
    if (!down) {
      if (waiting === usage && key !== undefined) {
        waiting = null;
        settle(key);
      }
      for (const k of [...(key === undefined ? (twins ?? []) : [key]), ...(found?.fn && plan.fnKey !== null ? [plan.fnKey] : [])]) held.delete(k);
      return;
    }
    if (key === undefined) {
      for (const twin of twins ?? []) held.add(twin);
      said = { key: twins ? 'testTwins' : 'testUnknown' };
      return;
    }
    if (plan.chords.some((c) => c.mods.includes(usage))) {
      waiting = usage;
      held.add(key);
      return;
    }
    // The keyboard counted Fn as a press of its own.
    if (found?.fn && plan.fnKey !== null && !held.has(plan.fnKey)) seen++;
    for (const k of found?.fn && plan.fnKey !== null ? [key, plan.fnKey] : [key]) {
      held.add(k);
      pass(k);
    }
    settle(key);
  }

  /** A press is explained: the key works, and the sentence says so. */
  function settle(key: number) {
    pass(key);
    if (picked === key) picked = null;
    said = picked === null ? { key: 'testLast', name: key } : { key: 'testPress', name: picked };
  }

  /** Takes every key press while the page is open, so none of them does anything else. */
  function onKey(event: KeyboardEvent) {
    if (isElsewhere(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const down = event.type === 'keydown';
    if (event.code === 'Escape') {
      clearTimeout(stopTimer);
      if (down) stopTimer = setTimeout(stop, STOP_MS);
    }
    // macOS reports Caps Lock once per press: down when it turns on, up when it turns off.
    if (event.code === 'CapsLock' && isMac) {
      seen++;
      press(event.code, true);
      setTimeout(() => { press('CapsLock', false); app.render(); }, TAP_MS);
    } else {
      if (down) seen++;
      // A Mac that takes this for a European keyboard gives the key beside 1 another name and symbol.
      press(event.code === 'IntlBackslash' ? 'Backquote' : event.code, down);
      if (down && isMac && (event.key === '§' || event.key === '±')) said = { key: 'testIso' };
      // macOS doesn't report other keys going up while Command is held.
      if (!down && event.code.startsWith('Meta')) release();
    }
    app.render();
  }

  /* Keys only the keyboard sees */

  /** Compares the counts until another start. */
  async function watch(board: Jackrabbit, mine: number) {
    const hidden = new HiddenPresses();
    const side = board.system;
    try {
      for (let looks = 1; mine === round; looks++) {
        if (!document.hidden) {
          if (looks % SWITCH_LOOKS === 0) await board.settings();
          if (board.system !== side) return void start();
          const unseen = hidden.look(await board.keyPresses(), seen);
          if (mine !== round) return;
          if (unseen) {
            if (picked !== null && plan.hidden.has(picked)) {
              const key = picked;
              picked = null;
              said = { key: 'testLast', name: key };
              pass(key);
              held.add(key);
              setTimeout(() => { held.delete(key); app.render(); }, TAP_MS);
            } else {
              said = { key: 'testUnseen' };
            }
            app.render();
          }
        }
        await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
      }
    } catch (error) {
      fail(error, board);
    }
  }

  /** The keyboard stopped answering. */
  function fail(error: unknown, board: Jackrabbit) {
    // A keyboard that was unplugged is reported by the app itself.
    if (!visible || app.board !== board) return;
    console.error(error);
    app.notify('bad', 'errBoardRead', undefined, { key: 'retry', run: () => void start() });
    stop();
  }

  /** Starts from the beginning, with what the connected keyboard says its keys do. */
  async function start() {
    const board = app.board;
    const mine = ++round;
    release();
    picked = null;
    said = { key: 'testStart' };
    running = true;
    ready = board === null;
    if (owner !== board) passed.clear();
    owner = board;
    if (board) {
      app.render();
      try {
        const answer = await board.keymap();
        if (mine !== round) return;
        keymap = answer;
      } catch (error) {
        if (mine === round) fail(error, board);
        return;
      }
      ready = true;
      void watch(board, mine);
    } else {
      keymap = null;
    }
    plan = testPlan(keymap);
    app.render();
  }

  /** Ends the test but keeps the result. */
  function stop() {
    round++;
    clearTimeout(stopTimer);
    running = false;
    release();
    picked = null;
    said = { key: 'testStopped' };
    app.render();
  }

  $('test-toggle').addEventListener('click', () => (running ? stop() : void start()));
  $('test-reset').addEventListener('click', () => {
    passed.clear();
    app.render();
  });
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onKey, true);
  // Keys let go in another window are never reported here.
  addEventListener('blur', () => {
    clearTimeout(stopTimer);
    release();
    if (visible) app.render();
  });

  let shownPassed = 0;
  /** Draws the keyboard, the progress and the sentence. */
  function render() {
    const names = new Map<number, string>();
    map.each((key, button) => {
      const name = nameOf(key);
      names.set(key.index, name);
      const state: TextKey = held.has(key.index) ? 'testHeld' : passed.has(key.index) ? 'testPassed' : 'testWaiting';
      button.hidden = !plan.keys.includes(key.index);
      button.firstElementChild!.textContent = name;
      button.classList.toggle('small', name.length > key.w * 4.5);
      button.classList.toggle('held', held.has(key.index));
      button.classList.toggle('passed', passed.has(key.index));
      button.setAttribute('aria-pressed', String(picked === key.index));
      button.setAttribute('aria-label', `${name}, ${app.t(state)}`);
    });
    const all = plan.keys.length;
    $('test-count').textContent = app.t('testCount', { count: passed.size, all });
    progress.max = all;
    progress.value = passed.size;
    if (passed.size === all && shownPassed < all) pop($('test-board'));
    shownPassed = passed.size;
    $<HTMLButtonElement>('test-reset').disabled = passed.size === 0;
    setButton($<HTMLButtonElement>('test-toggle'), app.t(running ? 'testStop' : 'testGo'), running && !ready ? 'working' : 'idle');
    $('test-board').classList.toggle('off', !running);
    const say = running && !ready ? app.t('readingBoard') : app.t(said.key, { key: names.get(said.name ?? 0) ?? '' });
    if ($('test-say').textContent !== say) $('test-say').textContent = say;
    const hidden = [...plan.hidden].map((key) => names.get(key)).join(', ');
    $('test-hidden').textContent = app.board ? app.t('testHidden', { keys: hidden }) : app.t('testHiddenStock');
  }

  return {
    render,
    show(on) {
      visible = on;
      if (on) void start();
      else {
        stop();
        said = { key: 'testStart' };
      }
    },
  };
}
