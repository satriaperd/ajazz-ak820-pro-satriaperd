/**
 * The only file that touches the browser's WebHID: finds the keyboard, opens it and moves reports.
 *
 * Stock firmware shows two HID interfaces (commands and screen pictures), QMK firmware one raw channel.
 * keyboard.ts and jackrabbit.ts say what the bytes mean; they only know the Transport interfaces, so
 * the tests can run them against a fake keyboard.
 */
import { type Bytes, BLOCK_SIZE, PACKET_SIZE } from './packets.ts';
import { type RawTransport, RAW_REPORT_SIZE } from './jackrabbit.ts';
import type { Transport } from './keyboard.ts';

/** The USB numbers the AK820 Pro goes by. */
const VENDOR_ID = 0x0c45;
const PRODUCT_IDS = [0x8009, 0x800a];
/** Usage pages tell a keyboard's HID interfaces apart. These two belong to the stock firmware. */
const CONTROL_PAGE = 0xff13;
const SCREEN_PAGE = 0xff68;
/** Only present on the other firmware family, which speaks a different protocol. */
const OTHER_FAMILY_PAGE = 0xff67;
/** QMK firmware, Jackrabbit included. The stock firmware doesn't have it. */
const RAW_PAGE = 0xff60;

/** Nothing picked, an interface missing, another keyboard family, or in use by another program. */
export type ConnectProblem = 'not-chosen' | 'incomplete' | 'unsupported' | 'busy';

/** A keyboard that couldn't be connected, with the reason for the page. */
export class ConnectError extends Error {
  readonly problem: ConnectProblem;
  constructor(problem: ConnectProblem, cause?: unknown) {
    super(`Could not connect: ${problem}`, { cause });
    this.name = 'ConnectError';
    this.problem = problem;
  }
}

/** Whether a HID device has an interface of this kind, and whether it is an AK820 Pro at all. */
const hasPage = (device: HIDDevice, page: number) => device.collections.some((c) => c.usagePage === page);
const isOurs = (device: HIDDevice) =>
  device.vendorId === VENDOR_ID && PRODUCT_IDS.includes(device.productId);

/** Only Chrome, Edge and other Chromium browsers have WebHID. */
export const isWebHidSupported = () => 'hid' in navigator;

/** Shows the browser's device picker. Must be called from a click. */
export async function requestKeyboard(): Promise<Connection> {
  const chosen = await navigator.hid.requestDevice({
    filters: PRODUCT_IDS.flatMap((productId) =>
      [CONTROL_PAGE, SCREEN_PAGE, OTHER_FAMILY_PAGE, RAW_PAGE].map((usagePage) => ({
        vendorId: VENDOR_ID,
        productId,
        usagePage,
      })),
    ),
  });
  if (chosen.length === 0) throw new ConnectError('not-chosen');
  const ours = chosen.filter(isOurs);
  if (ours.some((d) => hasPage(d, OTHER_FAMILY_PAGE))) throw new ConnectError('unsupported');

  const raw = ours.find((d) => hasPage(d, RAW_PAGE));
  if (raw) return new RawHidTransport(raw).open();

  // The picker normally returns both interfaces of one keyboard. If one is missing, only take
  // it from the known devices when there is a single candidate, so two keyboards never mix.
  const permitted = (await navigator.hid.getDevices()).filter(isOurs);
  const find = (page: number) => {
    const direct = ours.find((d) => hasPage(d, page));
    if (direct) return direct;
    const others = permitted.filter((d) => d.productId === ours[0]?.productId && hasPage(d, page));
    return others.length === 1 ? others[0] : undefined;
  };
  const control = find(CONTROL_PAGE);
  const screen = find(SCREEN_PAGE);
  if (!control || !screen) throw new ConnectError('incomplete');
  return new WebHidTransport(control, screen).open();
}

/** Keyboards the user allowed before and that are plugged in now. */
export async function knownKeyboards(): Promise<Connection[]> {
  const permitted = (await navigator.hid.getDevices()).filter(isOurs);
  return PRODUCT_IDS.flatMap((productId) => {
    const of = (page: number) => permitted.filter((d) => d.productId === productId && hasPage(d, page));
    const [controls, screens] = [of(CONTROL_PAGE), of(SCREEN_PAGE)];
    // Identical keyboards can't be told apart here; the picker has to decide.
    const stock = controls.length === 1 && screens.length === 1 ? [new WebHidTransport(controls[0]!, screens[0]!)] : [];
    return [...stock, ...of(RAW_PAGE).map((d) => new RawHidTransport(d))];
  });
}

/** Reopens a keyboard the user already allowed, or returns null if there is none. */
export async function reopenKeyboard(): Promise<Connection | null> {
  const [first] = await knownKeyboards();
  return first ? first.open() : null;
}

/** One keyboard, made of one or more of the browser's HID devices. */
abstract class Devices {
  readonly #devices: [HIDDevice, ...HIDDevice[]];

  constructor(...devices: [HIDDevice, ...HIDDevice[]]) {
    this.#devices = devices;
  }

  get name(): string {
    return this.#devices[0].productName;
  }

  /** USB vendor and product number, as people write them. */
  get usbId(): string {
    const { vendorId, productId } = this.#devices[0];
    return [vendorId, productId].map((n) => n.toString(16).padStart(4, '0').toUpperCase()).join(':');
  }

  /** Whether this HID device is part of the keyboard, for noticing when it is unplugged. */
  uses(device: HIDDevice): boolean {
    return this.#devices.includes(device);
  }

  /** Whether two connections are the same keyboard. */
  isSame(other: Devices): boolean {
    return other.uses(this.#devices[0]);
  }

  /** Opens every interface. Fails with 'busy' when another program holds one. */
  async open(): Promise<this> {
    try {
      for (const device of this.#devices) if (!device.opened) await device.open();
    } catch (cause) {
      throw new ConnectError('busy', cause);
    }
    return this;
  }

  async close(): Promise<void> {
    await Promise.allSettled(this.#devices.map((device) => device.close()));
  }
}

/** Resolves to the first input report `accept` takes, or null when none arrives in time. */
async function reportAfter(
  device: HIDDevice, send: () => Promise<void>, accept: (bytes: Uint8Array) => boolean, timeoutMs: number,
): Promise<Uint8Array | null> {
  let onReport: ((event: HIDInputReportEvent) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Listen first: the answer can arrive before sendReport resolves.
    const reply = new Promise<Uint8Array | null>((resolve) => {
      onReport = ({ data }) => {
        const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (accept(bytes)) resolve(bytes.slice());
      };
      device.addEventListener('inputreport', onReport);
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    return await Promise.race([send().then(() => reply), reply]);
  } finally {
    clearTimeout(timer);
    if (onReport) device.removeEventListener('inputreport', onReport);
  }
}

/** A keyboard with QMK firmware: one channel for everything. */
export class RawHidTransport extends Devices implements RawTransport {
  readonly #raw: HIDDevice;

  constructor(raw: HIDDevice) {
    super(raw);
    this.#raw = raw;
  }

  exchange(report: Bytes, isReply: (reply: Uint8Array) => boolean, timeoutMs: number): Promise<Uint8Array | null> {
    if (report.length !== RAW_REPORT_SIZE) throw new RangeError(`Raw report is ${report.length} bytes`);
    return reportAfter(this.#raw, () => this.#raw.sendReport(0, report), isReply, timeoutMs);
  }

  send(report: Bytes): Promise<void> {
    if (report.length !== RAW_REPORT_SIZE) throw new RangeError(`Raw report is ${report.length} bytes`);
    return this.#raw.sendReport(0, report);
  }

  listen(hear: (report: Uint8Array) => void): () => void {
    const onReport = ({ data }: HIDInputReportEvent) => hear(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    this.#raw.addEventListener('inputreport', onReport);
    return () => this.#raw.removeEventListener('inputreport', onReport);
  }
}

/** A keyboard with either kind of firmware. */
export type Connection = WebHidTransport | RawHidTransport;

/** A keyboard with Ajazz's own firmware. */
export class WebHidTransport extends Devices implements Transport {
  readonly #control: HIDDevice;
  readonly #screen: HIDDevice;

  constructor(control: HIDDevice, screen: HIDDevice) {
    super(control, screen);
    this.#control = control;
    this.#screen = screen;
  }

  async sendControl(packet: Bytes): Promise<void> {
    if (packet.length !== PACKET_SIZE) throw new RangeError(`Control packet is ${packet.length} bytes`);
    await this.#control.sendFeatureReport(0, packet);
  }

  async readControl(): Promise<Uint8Array> {
    const view = await this.#control.receiveFeatureReport(0);
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    // Some platforms keep the (zero) report ID in front of the 64 data bytes.
    return bytes.length === PACKET_SIZE + 1 ? bytes.subarray(1) : bytes;
  }

  async sendBlock(block: Bytes, timeoutMs: number): Promise<Uint8Array | null> {
    if (block.length !== BLOCK_SIZE) throw new RangeError(`Screen block is ${block.length} bytes`);
    return reportAfter(
      this.#screen,
      () => this.#screen.sendReport(0, block),
      (bytes) => bytes[0] === 0x01 && bytes[1] === 0x5a,
      timeoutMs,
    );
  }
}
