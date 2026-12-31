/**
 * Talks to the stock Ajazz firmware: clock, screen pictures, lighting, key functions and macros.
 *
 * Every change follows the same pattern: a start command, an announcement, the data, then "save",
 * and the keyboard's answer is checked after each step. packets.ts and tables.ts build the bytes;
 * docs/PROTOCOL.md describes them.
 */
import {
  BLOCK_SIZE,
  type Bytes,
  clockPacket,
  Command,
  controlPacket,
  MAX_FRAMES,
  ANIMATION_HEADER_SIZE,
  FRAME_BYTES,
  SCREEN_SLOT,
  PACKET_SIZE,
} from './packets.ts';
import { macroBlock, type Macros } from './macros.ts';
import { byteSum, type KeyActions, type KeyColors, keyColorTable, keyTable, type Layer, type Lighting, lightingPacket, PER_KEY_MODE } from './tables.ts';

/** What the protocol needs from a USB connection. WebHID implements it in the app. */
export interface Transport {
  /** Sends a 64-byte feature report on the control interface. */
  sendControl(packet: Bytes): Promise<void>;
  /** Reads the 64-byte feature report back, without a report ID. */
  readControl(): Promise<Uint8Array>;
  /**
   * Sends one 4096-byte block on the screen interface and waits for its
   * confirmation. Resolves to null if none arrives in time.
   */
  sendBlock(block: Bytes, timeoutMs: number): Promise<Uint8Array | null>;
}

/** The step that failed. The page uses it to say what to do next. */
export type FailureStage = 'start' | 'clock' | 'screen' | 'block' | 'lighting' | 'table' | 'macros' | 'checksum' | 'save';

/** The keyboard answered, but did not accept a step. */
export class KeyboardRejected extends Error {
  readonly stage: FailureStage;
  constructor(stage: FailureStage, detail = '') {
    super(`Keyboard did not accept "${stage}"${detail && `: ${detail}`}`);
    this.name = 'KeyboardRejected';
    this.stage = stage;
  }
}

/** The official driver waits this long before every control report; without it the final save is ignored. */
const COMMAND_PAUSE_MS = 35;
/** How long the keyboard needs before its answer can be read back. */
const REPLY_PAUSE_MS = 50;
/** How long one block of a picture may take to be confirmed. */
const BLOCK_TIMEOUT_MS = 3000;
/** The pause between the blocks of the macro memory. */
const MACRO_PAUSE_MS = 30;
/** How often a table is sent before giving up on a matching checksum. */
const MAX_TRANSFERS = 3;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A connected keyboard with the stock firmware. Changes run one after another, also when several are started at once. */
export class Keyboard {
  readonly #transport: Transport;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  /** `now` is read right before the time is sent, so queueing does not add drift. */
  syncClock(now: () => Date = () => new Date()): Promise<Date> {
    return this.#exclusive(async () => {
      await this.#command(controlPacket(Command.start), 'start');
      await this.#command(controlPacket(Command.clock, 0, 1), 'clock');
      await wait(COMMAND_PAUSE_MS);
      const sent = now();
      await this.#transport.sendControl(clockPacket(sent));
      await this.#command(controlPacket(Command.save), 'save');
      return sent;
    });
  }

  /** Replaces the picture or animation stored in the keyboard. */
  uploadScreen(payload: Bytes, onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
    const blocks = payload.length / BLOCK_SIZE;
    const maxBlocks = Math.ceil((ANIMATION_HEADER_SIZE + MAX_FRAMES * FRAME_BYTES) / BLOCK_SIZE);
    if (!Number.isInteger(blocks) || blocks < 1 || blocks > maxBlocks) {
      return Promise.reject(new RangeError(`Invalid screen payload: ${payload.length} bytes`));
    }
    return this.#exclusive(async () => {
      await this.#command(controlPacket(Command.start), 'start');
      await this.#command(controlPacket(Command.screen, SCREEN_SLOT, blocks), 'screen');
      onProgress(0, blocks);
      for (let i = 0; i < blocks; i++) {
        const block = payload.slice(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE);
        const reply = await this.#transport.sendBlock(block, BLOCK_TIMEOUT_MS);
        // Stop without saving: a half-received animation must not be committed.
        if (!reply) throw new KeyboardRejected('block', `${i + 1}/${blocks}`);
        onProgress(i + 1, blocks);
      }
      await this.#command(controlPacket(Command.save), 'save');
    });
  }

  /** Switches the lights to one of the keyboard's own effects. */
  async setLighting(lighting: Lighting): Promise<void> {
    const data = lightingPacket(lighting);
    await this.#exclusive(() => this.#store(controlPacket(Command.lighting, 0, 1), data, 'lighting'));
  }

  /** Gives every key its own colour. Keys that are not listed stay dark. */
  async setKeyColors(colors: KeyColors, brightness: number): Promise<void> {
    const mode = lightingPacket({ mode: PER_KEY_MODE, color: [0, 0, 0], rainbow: false, brightness, speed: 0, direction: 0 });
    const table = keyColorTable(colors);
    await this.#exclusive(async () => {
      await this.#store(controlPacket(Command.lighting, 0, 1), mode, 'lighting');
      await this.#store(controlPacket(Command.keyColors, 0, table.length / PACKET_SIZE), table, 'table');
    });
  }

  /**
   * Replaces a whole layer. Keys that are not listed go back to their factory function.
   * Resolves to whether the keyboard reported receiving exactly this data.
   */
  async setKeys(layer: Layer, actions: KeyActions): Promise<boolean> {
    const table = keyTable(actions);
    const command = layer === 'fn' ? Command.keysFn : Command.keysBase;
    return this.#exclusive(() => this.#store(controlPacket(command, 0, table.length / PACKET_SIZE), table, 'table'));
  }

  /** Replaces all macros. Send them before the keys that use them. Resolves like `setKeys`. */
  async setMacros(macros: Macros): Promise<boolean> {
    const block = macroBlock(macros);
    return this.#exclusive(() =>
      // Other owners saw the first upload get lost, so an unreported one is sent once more.
      this.#untilReceived(block, 2, async () => {
        await this.#command(controlPacket(Command.macroStart), 'start');
        await this.#command(controlPacket(Command.macroData, 0, block.length / PACKET_SIZE), 'macros');
        await wait(MACRO_PAUSE_MS);
        await this.#sendData(block);
        await wait(MACRO_PAUSE_MS);
        return this.#command(controlPacket(Command.save), 'save');
      }),
    );
  }

  /** start, announce, data, save, end: the official driver's order for lights and key tables. */
  async #store(announce: Bytes, data: Bytes, stage: FailureStage): Promise<boolean> {
    const reported = await this.#untilReceived(data, 1, async () => {
      await this.#command(controlPacket(Command.start), 'start');
      await this.#command(announce, stage);
      await this.#sendData(data);
      return this.#command(controlPacket(Command.save), 'save');
    });
    await wait(COMMAND_PAUSE_MS);
    await this.#transport.sendControl(controlPacket(Command.end));
    await wait(COMMAND_PAUSE_MS);
    return reported;
  }

  /** Sends a table in packets of 64 bytes, with the pause the keyboard needs before each. */
  async #sendData(data: Bytes): Promise<void> {
    for (let i = 0; i < data.length; i += PACKET_SIZE) {
      await wait(COMMAND_PAUSE_MS);
      await this.#transport.sendControl(data.slice(i, i + PACKET_SIZE));
    }
  }

  /**
   * The save reply carries the sum of the bytes received, or zero where that is not
   * reported. Repeats the transfer when the sum is wrong; accepts zero after `zeroTries`.
   */
  async #untilReceived(data: Bytes, zeroTries: number, transfer: () => Promise<Uint8Array>): Promise<boolean> {
    let received = 0;
    for (let attempt = 1; attempt <= MAX_TRANSFERS; attempt++) {
      const reply = await transfer();
      received = reply[4]! | (reply[5]! << 8);
      if (received === byteSum(data)) return true;
      if (received === 0 && attempt >= zeroTries) return false;
    }
    throw new KeyboardRejected('checksum', `${received} instead of ${byteSum(data)}`);
  }

  /** Sends one command, reads the answer back and makes sure the keyboard took it. */
  async #command(packet: Bytes, stage: FailureStage): Promise<Uint8Array> {
    await wait(COMMAND_PAUSE_MS);
    await this.#transport.sendControl(packet);
    await wait(REPLY_PAUSE_MS);
    const reply = await this.#transport.readControl();
    const accepted = reply[0] === packet[0] && reply[1] === packet[1] && reply[3] === 0x01;
    if (!accepted) {
      const seen = Array.from(reply.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join(' ');
      throw new KeyboardRejected(stage, seen || 'empty reply');
    }
    return reply;
  }

  /** Two transactions must never interleave their packets. */
  #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => {});
    return run;
  }
}
