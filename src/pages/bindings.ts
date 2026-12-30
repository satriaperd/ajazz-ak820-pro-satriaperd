/**
 * Key functions and macros, shared by both pages: keys refer to macros by slot, so the
 * two are always sent together. The keyboard can't be read back, so what was sent is
 * remembered in the browser.
 */
import type { App } from '../app.ts';
import type { Keyboard } from '../protocol/keyboard.ts';
import { KEYS } from '../protocol/layout.ts';
import { isMacroStep, MACRO_MEMORY, type MacroStep, memoryUsed } from '../protocol/macros.ts';
import { canChange, isKeyAction, type KeyAction, type Layer, MAX_MACROS } from '../protocol/tables.ts';
import { load } from '../ui/storage.ts';

export const LAYERS: Layer[] = ['base', 'fn'];
export const MAX_NAME = 24;

type Layers = Record<Layer, Map<number, KeyAction>>;

export interface Macro {
  /** Fixed for the life of the macro, so keys keep pointing at the right one. */
  readonly slot: number;
  name: string;
  steps: MacroStep[];
}

const text = (action: KeyAction | undefined) => JSON.stringify(action);
const copy = (layers: Layers): Layers => ({ base: new Map(layers.base), fn: new Map(layers.fn) });
const NO_MACROS = '[]';

function parseLayer(raw: unknown, layer: Layer): Map<number, KeyAction> {
  if (typeof raw !== 'object' || raw === null) return new Map();
  return new Map(
    Object.entries(raw)
      .map(([key, action]) => [Number(key), action] as const)
      .filter((entry): entry is [number, KeyAction] => canChange(entry[0], layer) && isKeyAction(entry[1])),
  );
}

function parseMacros(raw: unknown): Macro[] {
  const macros: Macro[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const { slot, name, steps } = item ?? {};
    const valid = Number.isInteger(slot) && slot >= 0 && slot < MAX_MACROS && !macros.some((m) => m.slot === slot)
      && typeof name === 'string' && Array.isArray(steps) && steps.every(isMacroStep);
    if (valid) macros.push({ slot, name: name.slice(0, MAX_NAME), steps });
  }
  return macros;
}

function read(key: string): any {
  try {
    return JSON.parse(load(key) ?? 'null');
  } catch {
    return null; // Damaged data: start clean.
  }
}

export class Bindings {
  readonly #app: App;
  draft: Layers;
  #sent: Layers;
  macros: Macro[];
  #sentMacros: string;
  /** Parts whose last transfer did not finish, so their content is unknown. */
  readonly #unsure: Set<Layer | 'macros'>;
  /** Layers to send although nothing differs, because the user asked for a reset. */
  #force = new Set<Layer>();

  constructor(app: App) {
    this.#app = app;
    const keys = read('keys');
    const macros = read('macros');
    const layers = (from: any): Layers => ({ base: parseLayer(from?.base, 'base'), fn: parseLayer(from?.fn, 'fn') });
    this.draft = layers(keys?.draft);
    this.#sent = layers(keys?.sent);
    this.macros = parseMacros(macros?.draft);
    this.#sentMacros = typeof macros?.sent === 'string' ? macros.sent : NO_MACROS;
    const unsure: unknown[] = Array.isArray(keys?.unsure) ? keys.unsure : [];
    this.#unsure = new Set(([...LAYERS, 'macros'] as const).filter((part) => unsure.includes(part)));
    this.#dropMissingMacros();
  }

  macro(slot: number) {
    return this.macros.find((m) => m.slot === slot);
  }

  /** Keys that play a macro, in both layers. */
  keysOf(slot: number) {
    return LAYERS.flatMap((layer) =>
      KEYS.filter(({ index }) => {
        const action = this.draft[layer].get(index);
        return action?.type === 'macro' && action.slot === slot;
      }).map((key) => ({ key, layer })),
    );
  }

  differs(layer: Layer, index: number) {
    return text(this.draft[layer].get(index)) !== text(this.#sent[layer].get(index));
  }

  get changedKeys() {
    return LAYERS.reduce((sum, layer) => sum + KEYS.filter((key) => this.differs(layer, key.index)).length, 0);
  }
  get macrosChanged() { return this.#macroData() !== this.#sentMacros; }
  get unsure() { return this.#unsure.size > 0; }
  get resetPending() { return this.#force.size > 0 && LAYERS.every((layer) => this.draft[layer].size === 0); }
  get keysWaiting() { return this.#layersToSend().length > 0; }
  get waiting() { return this.keysWaiting || this.macrosChanged || this.#unsure.has('macros'); }

  get memoryPercent() {
    return Math.ceil((memoryUsed(this.#stepsBySlot()) / MACRO_MEMORY) * 100);
  }

  assign(layer: Layer, index: number, action: KeyAction | null) {
    if (action) this.draft[layer].set(index, action);
    else this.draft[layer].delete(index);
    this.save();
  }

  undoKeys() {
    this.draft = copy(this.#sent);
    this.#force.clear();
    this.#dropMissingMacros();
    this.save();
  }

  resetKeys() {
    this.draft = { base: new Map(), fn: new Map() };
    this.#force = new Set(LAYERS);
    this.save();
  }

  /** Null when all slots are taken. */
  addMacro(name: string): Macro | null {
    const slot = Array.from({ length: MAX_MACROS }, (_, i) => i).find((i) => !this.macro(i));
    if (slot === undefined) return null;
    const macro = { slot, name, steps: [] };
    this.macros.push(macro);
    this.save();
    return macro;
  }

  /** Whether the keyboard has room for these steps next to the other macros. */
  fits(macro: Macro, steps: MacroStep[]): boolean {
    return memoryUsed(this.#stepsBySlot().set(macro.slot, steps)) <= MACRO_MEMORY;
  }

  /** Returns false, and changes nothing, if the steps do not fit. */
  setSteps(macro: Macro, steps: MacroStep[]): boolean {
    if (!this.fits(macro, steps)) return false;
    macro.steps = steps;
    this.save();
    return true;
  }

  /** Keys that played the macro go back to their factory function. Returns a way to undo it. */
  removeMacro(macro: Macro): () => Macro | null {
    this.macros = this.macros.filter((m) => m !== macro);
    const dropped = this.#dropMissingMacros();
    this.save();
    return () => {
      const restored = this.addMacro(macro.name);
      if (!restored || !this.setSteps(restored, macro.steps)) {
        if (restored) this.removeMacro(restored);
        return null;
      }
      for (const { layer, index, action } of dropped) {
        if (!this.draft[layer].has(index)) this.draft[layer].set(index, { ...action, slot: restored.slot });
      }
      this.save();
      return restored;
    };
  }

  save() {
    const plain = (layers: Layers) => ({ base: Object.fromEntries(layers.base), fn: Object.fromEntries(layers.fn) });
    this.#app.remember('keys', JSON.stringify({ draft: plain(this.draft), sent: plain(this.#sent), unsure: [...this.#unsure] }));
    this.#app.remember('macros', JSON.stringify({ draft: this.macros, sent: this.#sentMacros }));
  }

  /** Sends whatever is waiting, from either page. */
  send(stage: HTMLElement): Promise<void> {
    const app = this.#app;
    return app.run('keys', stage, async (keyboard) => {
      const confirmed = await this.#transfer(keyboard);
      app.notify('good', confirmed ? 'okKeys' : 'okKeysUnconfirmed');
    }, () => app.notify('bad', 'errKeys', undefined, { key: 'retry', run: () => void this.send(stage) }));
  }

  async #transfer(keyboard: Keyboard): Promise<boolean> {
    const layers = this.#layersToSend().map((layer) => [layer, new Map(this.draft[layer])] as const);
    let confirmed = true;
    // Macros go first, so no key ever points at one that isn't there yet.
    if (this.macrosChanged || this.#unsure.has('macros')) {
      const data = this.#macroData();
      const steps = this.#stepsBySlot();
      this.#mark('macros', true);
      confirmed = await keyboard.setMacros(steps);
      this.#sentMacros = data;
      this.#mark('macros', false);
    }
    for (const [layer, actions] of layers) {
      this.#mark(layer, true);
      confirmed = (await keyboard.setKeys(layer, actions)) && confirmed;
      this.#sent = { ...this.#sent, [layer]: actions };
      this.#force.delete(layer);
      this.#mark(layer, false);
    }
    return confirmed;
  }

  #mark(part: Layer | 'macros', unsure: boolean) {
    if (unsure) this.#unsure.add(part);
    else this.#unsure.delete(part);
    this.save();
  }

  #layersToSend() {
    return LAYERS.filter((layer) =>
      this.#force.has(layer) || this.#unsure.has(layer) || KEYS.some((key) => this.differs(layer, key.index)));
  }

  #stepsBySlot(): Map<number, MacroStep[]> {
    return new Map(this.macros.map((m) => [m.slot, m.steps]));
  }

  /** What the keyboard would hold. Names and empty macros stay in the browser. */
  #macroData() {
    return JSON.stringify(this.macros.filter((m) => m.steps.length).map((m) => [m.slot, m.steps]).sort((a, b) => Number(a[0]) - Number(b[0])));
  }

  #dropMissingMacros() {
    const dropped: { layer: Layer; index: number; action: KeyAction & { type: 'macro' } }[] = [];
    for (const layer of LAYERS) {
      for (const [index, action] of this.draft[layer]) {
        if (action.type !== 'macro' || this.macro(action.slot)) continue;
        this.draft[layer].delete(index);
        dropped.push({ layer, index, action });
      }
    }
    return dropped;
  }
}
