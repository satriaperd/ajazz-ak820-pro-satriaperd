/**
 * The contracts between main.ts and the pages. A page only gets an `App`, never the app's state itself,
 * and hands back a `PageView` to be drawn and, if it holds changes back until Save, a `Draft`.
 */
import type { Jackrabbit } from './protocol/jackrabbit.ts';
import type { Keyboard } from './protocol/keyboard.ts';
import type { TextKey, Values } from './ui/i18n.ts';
import type { Notice } from './ui/toast.ts';

/** What the keyboard can be busy with. Only one job runs at a time. */
export type Job = 'clock' | 'upload' | 'lighting' | 'keys' | 'board' | 'save';

/** What a page needs from the rest of the app. */
export interface App {
  readonly job: Job | null;
  /** The job that just succeeded, while its button shows the check mark. */
  readonly done: Job | null;
  /** The connected keyboard if it runs Jackrabbit. */
  readonly board: Jackrabbit | null;
  /** Whether something waits for the Save button. */
  readonly waiting: boolean;
  /** When the clock was last sent, as a sentence; empty if it wasn't. */
  readonly lastSync: string;
  t(key: TextKey, values?: Values): string;
  /** A time of day in the chosen language, without seconds. */
  clock(time: Date): string;
  notify(tone: Notice['tone'], key: TextKey, values?: Values, action?: Notice['action']): void;
  /** Closes a notice whose problem is solved. */
  dismiss(key: TextKey): void;
  render(): void;
  /** Runs one job on the connected keyboard, with progress, silence warnings and error handling. */
  run(job: Job, stage: HTMLElement, work: (keyboard: Keyboard) => Promise<void>, onFailure: () => void): Promise<void>;
  /** The same for a keyboard with Jackrabbit. */
  runBoard(job: Job, stage: HTMLElement, work: (board: Jackrabbit) => Promise<void>, onFailure: (error: unknown) => void): Promise<void>;
  syncClock(): Promise<void>;
  /** Opens the window with everything known about the keyboard. */
  openSpec(): void;
  /** Stores a value in the browser and says so if that isn't allowed. */
  remember(key: string, value: string): void;
}

/** How far a long save is. `label` says what is being sent. */
export interface Progress {
  label: string;
  percent: number;
  secondsLeft: number | null;
}

/** Changes a page holds back until the user saves them. */
export interface Draft {
  /** What waits, in words for the card; empty when nothing does. */
  waiting(): string[];
  /** Whether images are among them: the button then says that it uploads. */
  uploads?(): boolean;
  /** Sends everything. What arrived leaves the draft, so a second try only sends the rest. */
  save(board: Jackrabbit, tell: (progress: Progress) => void, stop: AbortSignal): Promise<void>;
  /** What to tell the user about an error of save(). */
  problem(error: unknown): TextKey;
  cancel(): void;
}

/** One page of the app. */
export interface PageView {
  render(): void;
  /** Called when the page is shown or hidden. */
  show(visible: boolean): void;
}
