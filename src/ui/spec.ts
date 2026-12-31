/** The "Specifications" window: what is known about the keyboard, read again every two seconds while it is open. */
import { type Battery, type BoardInfo, type Jackrabbit } from '../protocol/jackrabbit.ts';
import { KEYS } from '../protocol/layout.ts';
import { chargeOf } from './charge.ts';
import { $ } from './dom.ts';
import type { TextKey, Values } from './i18n.ts';

/** Shorthands for this file: the translation function, and a line of the table. */
type Translate = (key: TextKey, values?: Values) => string;
type Row = [label: TextKey, value: string];

/** How often the values are read again. */
const REFRESH_MS = 2000;

/** The text for each power source and each reason of the last restart. */
const SUPPLY = {
  unknown: 'supplyUnknown', battery: 'supplyBattery', charging: 'supplyCharging', full: 'supplyFull', usb: 'supplyUsb',
} as const satisfies Record<Battery['supply'], TextKey>;
const RESET = {
  power: 'resetPower', external: 'resetExternal', brownout: 'resetBrownout', watchdog: 'resetWatchdog', software: 'resetSoftware', unknown: 'resetUnknown',
} as const satisfies Record<BoardInfo['lastReset'], TextKey>;

/** The battery in one line, such as "80%, charging". */
export function batteryText(battery: Battery, t: Translate): string {
  const supply = t(SUPPLY[battery.supply]);
  const charge = chargeOf(battery);
  const level = charge ? t(charge.atLeast ? 'chargeAtLeast' : 'chargeAbout', { percent: charge.percent }) : battery.level === null ? null : `${Math.round(battery.level)}%`;
  const parts = [level === null ? supply : `${level}, ${supply.toLowerCase()}`];
  if (battery.minutesLeft !== null) parts.push(t('batteryLeft', { hours: Math.floor(battery.minutesLeft / 60), minutes: battery.minutesLeft % 60 }));
  return parts.join('. ');
}

/** A length of time by its two largest units. */
export function duration(ms: number, t: Translate): string {
  const minutes = Math.floor(ms / 60000);
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24];
  return days ? t('spanDays', { days, hours }) : hours ? t('spanHours', { hours, minutes: minutes % 60 }) : t('spanMinutes', { minutes });
}

/** The keyboard the window is about. */
export interface SpecSource {
  name: string;
  usbId: string;
  /** Null for the stock firmware, which can't report about itself. */
  board: Jackrabbit | null;
}

/** The window with everything known about the connected keyboard. */
export class SpecSheet {
  readonly #t: Translate;
  readonly #source: () => SpecSource | null;
  readonly #failed: (error: unknown) => void;
  readonly #dialog = $<HTMLDialogElement>('spec');
  #timer: ReturnType<typeof setInterval> | undefined;
  #info: BoardInfo | null = null;
  #reading = false;
  #complained = false;

  constructor(t: Translate, source: () => SpecSource | null, failed: (error: unknown) => void) {
    this.#t = t;
    this.#source = source;
    this.#failed = failed;
    $('spec-close').addEventListener('click', () => this.close());
    this.#dialog.addEventListener('close', () => clearInterval(this.#timer));
    // A click on the backdrop lands on the dialog itself.
    this.#dialog.addEventListener('click', (event) => event.target === this.#dialog && this.close());
  }

  /** Shows the window and starts reading. */
  open() {
    this.#info = null;
    this.#complained = false;
    this.render();
    this.#dialog.showModal();
    void this.#read();
    this.#timer = setInterval(() => document.hidden || void this.#read(), REFRESH_MS);
  }

  close() {
    this.#dialog.close();
  }

  /** The sheet as plain text, for a forum post or a bug report. */
  text(): string {
    return this.#groups().map(([title, rows]) => [this.#t(title), ...rows.map(([label, value]) => `- ${this.#t(label)}: ${value}`)].join('\n')).join('\n\n');
  }

  /** Reads the values once. The first failure is reported, later ones only try again. */
  async #read() {
    const board = this.#source()?.board;
    if (!board || this.#reading) return;
    this.#reading = true;
    try {
      const info = await board.info();
      if (this.#source()?.board === board) this.#info = info;
    } catch (error) {
      // One message is enough; the numbers on screen simply stop moving.
      if (!this.#complained && this.#dialog.open && this.#source()?.board === board) this.#failed(error);
      this.#complained = true;
    }
    this.#reading = false;
    if (this.#dialog.open) this.render();
  }

  /** Writes the table, also after a change of language. */
  render() {
    if (!this.#source()) {
      if (this.#dialog.open) this.close();
      return;
    }
    $('spec-body').replaceChildren(...this.#groups().map(([title, rows, note]) => {
      const section = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = this.#t(title);
      section.append(heading);
      if (note) {
        const text = document.createElement('p');
        text.className = 'hint';
        text.textContent = this.#t(note);
        section.append(text);
      }
      const list = document.createElement('dl');
      for (const [label, value] of rows) {
        const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
        dt.textContent = this.#t(label);
        dd.textContent = value;
        list.append(dt, dd);
      }
      section.append(list);
      return section;
    }));
  }

  /** The table: groups of lines, each with a title and sometimes a note. */
  #groups(): [title: TextKey, rows: Row[], note?: TextKey][] {
    const source = this.#source();
    if (!source) return [];
    const t = this.#t;
    const info = this.#info;
    const wait = t('readingBoard');
    const from = (read: (info: BoardInfo) => string) => (info ? read(info) : wait);
    const jackrabbit = source.board !== null;

    const firmware: Row[] = jackrabbit
      ? [
          ['specFirmware', from((i) => (i.version ? `Jackrabbit ${i.version}` : t('specOwnBuild')))],
          ['specPanel', from((i) => (i.panel ? t(i.panel === 'fpb' ? 'panelFpb' : 'panelDaily') : t('specUnknown')))],
          ['specBuild', from((i) => i.build)],
        ]
      : [['specFirmware', t('firmwareStock')], ['specVersion', t('versionStock')]];
    firmware.push(['specName', source.name], ['specUsb', source.usbId]);

    const model: Row[] = [
      ['specMcu', 'SN32F290 (HFD80CP100), Cortex-M0'],
      ['specMemory', '256 KB flash, 32 KB RAM'],
      ['specWireless', 'CH582F, Bluetooth + 2.4G'],
      ['specScreen', 'GC9107, 128×128'],
      ['specLayout', t('layoutValue', { keys: KEYS.length })],
    ];
    if (jackrabbit) model.push(['specPolling', '1000 Hz'], ['specDebounce', t('debounceValue')]);

    if (!jackrabbit) return [['specGroupFirmware', firmware], ['specGroupModel', model, 'specModelNote']];
    return [
      ['specGroupFirmware', firmware],
      ['specGroupLive', [
        ['specScan', from((i) => t('scanValue', { rate: i.scanRate }))],
        ['specSystem', from((i) => (i.system === 'mac' ? 'Mac' : i.system === 'windows' ? 'Windows' : t('specUnknown')))],
        ['specUptime', from((i) => duration(i.uptimeMs, t))],
        ['specReset', from((i) => t(RESET[i.lastReset]))],
        ['specWatchdog', from((i) => String(i.watchdogResets))],
      ]],
      ['specGroupPower', [
        ['specBattery', from((i) => batteryText(i.battery, t))],
        ['specPack', from((i) => (i.battery.packMv ? t('packValue', { volts: (i.battery.packMv / 1000).toFixed(2) }) : t('specUnknown')))],
        ['specSupply', from((i) => `${(i.supplyMv / 1000).toFixed(2)} V`)],
        ['specFlash', from((i) => `${i.screenFlash.megabytes} MB (${i.screenFlash.id})`)],
      ]],
      ['specGroupModel', model, 'specModelNote'],
    ];
  }
}
