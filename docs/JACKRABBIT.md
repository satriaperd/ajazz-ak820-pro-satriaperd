# How Jackrabbit and Orange Leaf's firmware are controlled

What the web app sends to a keyboard with Jackrabbit **0.7.0** or this project's firmware, which is based on it. It comes from `hid_protocol.c` and `menu/profiles.c` in the firmware's source, and was compared with a real keyboard on 29 December 2026. The code is `src/protocol/jackrabbit.ts`.

"Our firmware only" means that Jackrabbit doesn't know the command. Builds are named by their checksum or build date; [CHANGELOG.md](../CHANGELOG.md) lists them.

## Recognizing it

The USB ID is the same as the original firmware's (`0C45:8009`), but the HID page differs:

| Firmware | HID page |
|---|---|
| Original | `0xFF13` (settings) and `0xFF68` (screen) |
| Jackrabbit | `0xFF60`, usage `0x61`, reports of 32 bytes, report ID 0 |

All QMK firmware uses page `0xFF60`, so the web app first asks with `07 13 10 07`. The firmware fits when byte 5 = 27, byte 8 = `0xA4`, and the bits `0x38` of byte 10 are set. Anything else is refused before something is changed.

An answer repeats the first bytes of the command. Byte 0 = `0xFF` means that the command isn't known.

## Commands

| Bytes | Purpose | Answer |
|---|---|---|
| `07 10 03 yy mm dd wd hh mi ss msLo msHi 00 FF 7F` | Set the clock | [3]: 0 or 1 accepted, `0xFE` try again |
| `07 11 01` | Screen memory | [3] status, [4..6] chip ID |
| `07 13 01` | Health | [24..27] longest pause (ms), [28..29] scan rate, [30] restarts after getting stuck |
| `07 13 02` | Power and connection | [3] connection (0 idle, 1 connecting, 2 pairing, 3 connected, 4 refused), [6] bit 2 = over the cable, [7] why it started, [12..13] input voltage (mV), [21] voltage reading 0-100 (`5C`, `0xFF` none), [26..27] battery (mV), [30] power source |
| `07 13 04` | Other counters | [8..11] pauses of 25 ms or more, [28..29] keys pressed (back to 0 after 65535) |
| `07 13 05` | Reset the counters | restarts after getting stuck stay |
| `12 address(2) n` | Key functions | [4..] keycodes, 2 bytes a key, 180 bytes a layer, 28 bytes a read at most |
| `07 13 09` | Uptime and build | [4..7] uptime (ms), [8..11] build code |
| `07 13 0F` | Battery | [7..8] level in per mille, [19..20] minutes left (`0xFFFF` unknown) |
| `07 13 10 07` | Shape of the profiles | [9] 1 Windows, 2 Mac; [11] orientation |
| `07 13 10 04 01` | Settings in use | [4..30] one record |
| `07 13 10 00 p` | Page of the profiles' block (0 to 8) | [6..31] |
| `07 13 10 09 f v` | Change one setting | [6] status |
| `07 13 10 0A slot side` | Use a profile | [5] status |
| `07 13 10 0B op slot side name…` | 1 save, 2 rename, 3 delete, 4 default settings | [30] slot, [31] status |
| `04 layer row column` / `05 …` | Read / write a key's function (VIA) | [4..5] keycode |
| `14 layer 0 direction` / `15 …` | Read / write a turn of the knob; direction 1 = right | [4..5] keycode |
| `07 11 08 1/0` | Unlock / lock the memory for GIFs | [3] memory status |
| `07 11 02 address(3)` | Erase 4 KB | [3] memory status |
| `07 11 03 address(3)`, then `04 n data…` and `05` | Write: begin, data, end | [3] memory status |
| `07 11 06 address(3) length(3)`, then `09` while [3] = 4 | CRC32 of the memory | [4..7] |
| `07 11 0A number data(28)` | Fast write, after `03`. **Our firmware only** | [3] memory status, [4] the number it waits for |
| `07 11 0B address(3)` | Erase 32 KB. **Our firmware only** | [3] memory status |
| `07 11 0C` | Saved GIFs. **Our firmware only** | [4] places, [5] frames at most, [6] showing now, then from [8] for each place: number of frames and ID (4) |
| `07 11 0D percent place` | The keyboard's upload screen: 0 to 100, place 0 to 2. **Our firmware only, from `0xa94b`** | [3] memory status |
| `07 11 0E` | About the macros. **Our firmware only, from `0x9517`** | [3] memory status, [4] version 1, [5] 16 places, [6] bank in use (`0xFF` empty), [7] macro running (`0xFF` none), [8..11] sequence, [12..13] length |
| `07 11 0F offset(2)` | Contents of the macro bank in use. **Our firmware only, from `0x9517`** | [3] memory status, [4..31] 28 bytes |
| `07 11 10` | The lighting effects this firmware has. **Our firmware only, from build `20261231-114750`** | [3] 0, [4] how many, [5..] effect numbers, in the menu's order |
| `07 11 11 offset` | The choices per effect in use. **Our firmware only, from build `20261231-160242`** | [3] memory status (1 while they are being read), [4..31] 28 bytes from `offset` |

Memory status: 0 done, 1 busy (try again), 2 refused, 3 not valid, 4 not finished.

Settings status: 0 done, 1 and 2 the contents have changed meanwhile, 3 busy, 4 not valid or full, 8 done, but without its lighting effect.

Settings (`f`): 1 lights, 2 effect, 3 hue, 4 saturation, 5 brightness, 6 speed, 7 screen, 8 Caps Lock light, 9 charging light, 10 clock, 11 music, 12 battery display, 13 font, 14 power mode, 15 orientation, 16 date (our firmware only). Allowed values are in `MIN` and `MAX`.

Not used by the web app: the commands that restore profiles (subs 1, 2, 3, 5).

## Lighting effects

An effect's number is forever, and numbers are only ever added (`check_effect_ids.py` guards this), so old profiles keep working. Numbers 1 to 13 except 3, 7 and 8 have existed since Jackrabbit; the web app uses that list when `07 11 10` is answered with `0xFF`. Their names in the app are `effect<number>` in `src/ui/locales/`.

The keyboard drawn on the LED page works out its effects by itself in `src/ui/board-effects.ts`, an exact copy of the firmware's arithmetic. `firmware/theme/test_led.mjs` compares the 20 effects, with and without the choices below, with the firmware's real code: 30,800 pictures are exactly alike. Only an approximation: color and brightness on a computer screen, and where the random effects blink.

**Merged effects.** Ripple (18) is now the same as Splash (17), and Rain RGB (11) the same as Rain (13). Old numbers aren't used again: old profiles and settings that hold one load its replacement by themselves.

**The choices per effect** live in the screen's memory at `0x547000` (one sector of 4 KB) and count for all profiles. The web app writes them with the same memory commands as macros. When the CRC or the contents are wrong, the keyboard uses its defaults.

| Byte | Contents |
|---|---|
| 0 | `AKL1` |
| 4 | Length of the body = 206 (1), three zeros |
| 8 | Keys that use the second color, 1 bit per light (11) |
| 19 | Number of effects = 10 (1) |
| 20 | 10 × 16 bytes, for effects 5, 6, 7, 8, 14, 10, 17, 20, 13, 12: effect number, colors (0 RGB, 1 one color, 2 gradient), reversed, number of gradient colors (2 to 5), light (Drift only), zero, then 5 × hue and saturation |
| 180 | Two Colors: number of tabs = 5, tab in use (0 letters and digits, 1 WASD and arrows, 2 digits, 3 every other row, 4 custom) |
| 182 | The custom tab: keys that use the main color, 1 bit per light (11), zero |
| 194 | 5 tabs × hue and saturation of the main color, then of the second (20) |
| 214 | CRC32 of bytes 0 to 213 |

**Two Colors** (2) takes its colors from the tab in use, not from the hue, saturation or speed settings. The firmware only reads the keys in byte 8; the web app fills them in from the tab. In Jackrabbit and our earlier firmware the second color was the first hue plus the speed, so both were the same at speed 0 or 255. Build `20261231-151622` (it was only ever on the owner's keyboard) uses a body of 172 bytes without tabs; the web app treats it as having no choices.

What can be chosen: gradient and direction for 5, 6, 7, 8, 14; RGB, one color or a gradient for 10, 17, 20, 12; RGB or one color for 13; light for 12. The code is `rgb_options.c` in the firmware and `src/protocol/light-options.ts` in the web app.

## Images and GIFs

The web app only writes from `0x540000` to `0xCE0000`. That holds three places, each with up to 81 pictures of 128×128 RGB565 little-endian (32,768 bytes):

- Header of place `n`: `0x540000 + n × 0x1000`, 100 bytes. `AKG1`, number of pictures, three zeros, ID (4), each picture's time in 10 ms (at least 4), zeros up to byte 95, then the CRC32 of bytes 0 to 95.
- Picture `f`: `0x540000 + 0x8000 × (1 + n × 81 + f)`.

The order of saving: unlock, erase the header, then erase, write and check the CRC of each picture, and write the header last. When it is cut short, that place is empty and the other two are intact. Fast writing has up to 8 packets on their way; a packet out of turn is answered with busy and the number the keyboard waits for, and sending goes on from there.

On the real keyboard: 1.95 seconds per frame, CRC correct (`firmware/tools/send-assets/check-gif.mjs`); the owner reported that Show GIF works.

The upload screen appears at the first `0D` and closes the menu if that is open. After 100 and the lock, "Saved" shows for 1.5 seconds. Locked before 100, the home screen comes back at once. Unlocking the memory stops a GIF that shows; it comes back by itself afterwards. After 6 seconds of silence (cable pulled, page closed) the screen closes by itself. The first firmware with GIFs (`0x9b9f`) answers `0xFF`, which the web app ignores.

The format and the order are in `src/protocol/screen-memory.ts`. `firmware/theme/test_gif.mjs` tests this sender against the firmware's real code with a made-up memory chip.

## Macros

Our firmware keeps up to 16 macros in the screen's memory instead of the EEPROM, where Jackrabbit has only 18 bytes for VIA macros. There are two banks of 8 KB, `0x543000` and `0x545000`, between the GIFs' headers and the first picture. The web app writes the bank that isn't in use, and the keyboard takes the one with a correct CRC and the newest sequence. When saving is cut short, the old macros still work.

| Byte | Contents |
|---|---|
| 0 | `AKM1` |
| 4 | Sequence (4) |
| 8 | Length without the CRC (2), number of places = 16 (1), zero |
| 12 | 16 × 12 bytes: offset of the steps (2) and their length (2), offset of the name (2) and its length (1), how it runs (1), repeats (1), time between keys in ms, at least 5 (1), pause between rounds (2) |
| 204 | Steps and names |
| length | CRC32 |

- How it runs: 0 once, 1 several times, 2 on/off, 3 while held.
- Steps: `1 mods key` tap, `2 key` press, `3 key` release, `4 ms(2)` wait, `5 n characters` ASCII text on a US layout.
- A key calls a macro with keycode `0x7700 + number`, written like any other key function.
- To stop one: press its key again, press `Esc`, or run another macro. Keys that a macro holds are always released. Macros also stop when the computer sleeps or the web app writes to the memory.
- Not possible: moving or clicking the mouse, and characters outside ASCII.

The code: `macro.c` (in the patch) and `src/protocol/board-macros.ts`. `firmware/theme/test_gif.mjs` tests both together. Tried by the owner on the real keyboard on 31 December 2026: works.

## Caps Lock

Jackrabbit uses Caps Lock (row 3, column 0) as a second Fn: `0x5221` in the Windows layer (0) and `0x5223` in the Mac layer (2). A normal Caps Lock is `0x0039`. Installing firmware again resets this setting.

## Key functions

Keys and knob are stored in the keyboard's EEPROM, so `05` and `15` change them without installing firmware. Layers: 0 Windows, 1 Windows+Fn, 2 Mac, 3 Mac+Fn. Every write is read back. The page is `src/pages/remap.ts`, the list of functions `src/ui/board-keys.ts`.

- **Locked:** the Fn key, `Fn`+`Esc` (install mode), and `Fn`+pressing the knob (the firmware opens the menu with it).
- **One-click fixes** are only offered while a key still holds exactly the firmware's default: the four keys at the right (default Play, Home, Delete, End; printed Delete, Home, Page Up, Page Down) and the knob's volume on the Mac side (default `06AA`/`06A9` = Shift+Option, a quarter step; the normal one is under Fn).
- **The firmware's defaults are fixed** since build `0x696b`, so they stay right when the EEPROM is reset. The one-click fixes are only for older builds.
- **`§` and `±` on a Mac** aren't the keyboard's fault: the key sends the correct `0x35`, but macOS has this keyboard down as ISO (`com.apple.keyboardtype` is 41; ANSI = 40), separately for the cable and the dongle. Change it in System Settings > Keyboard > Change Keyboard Type. With cable and dongle both plugged in, the choice can be stored for the wrong one (it happened on 30 December 2026: the dongle became 40, the cable stayed 41), so unplug the dongle first.

## The battery while charging

The firmware leaves the percentage empty (`0xFFFF`) when the keyboard starts while already charging, and moving the switch to the cable position always restarts it. The web app makes an estimate of its own in `src/ui/charge.ts`:

- Below a reading of 100, `5C` is turned into a percentage with two recordings of a charge from empty in the repository jdlien/ak820-pro (`history/battery-2026-09-25`, `history/battery-2026-10-01-charge`). The time left agrees with the recordings within 30 minutes.
- From about 50%, `5C` is stuck at 100. If it was seen below that before and the keyboard hasn't restarted, the count goes on with the firmware's model of time (`battery_tail.h`; empty to full takes about 9.2 hours). Otherwise the web app only names the limits: "above 50%" and "at the latest by this time".
- It hasn't been compared with a whole charge on the owner's keyboard. The speed depends on the USB port.
- Builds from `0x696b` store the level and go on from it after a restart, so the percentage also shows on the keyboard's screen, and the web app uses that number. See "Remembering the battery level" in [firmware/theme/README.md](../firmware/theme/README.md).

## Key test

The firmware refuses to say which key is pressed (`VIA_INSECURE` is off), so the web app uses two sources:

- **The browser** names the key. Its code is matched with the keymap of the side in use, because the Mac and Windows sides differ.
- **The keyboard's counter** (`07 13 04`) goes up with every key pressed, including Fn, media keys and the knob, which the browser can't see. For those the user first clicks the key's picture and then presses the key. The counter only proves that some key was pressed, not which one.

Keys that send a combination (F4 on the Mac side sends Cmd+Space) must not mark Cmd and Space. The logic is in `src/ui/key-test.ts`.

## What the web app can't do

- **Enter install mode.** The command for it (`07 13 79`) is deliberately missing from the kind of firmware that is installed. Use `Fn`+`Esc`.
- **Switch the connection.** The web app only works over the cable, and switching happens on the keyboard.

## Not tested yet

- Macros over Bluetooth and the dongle.
- Saving, using and deleting profiles on a real keyboard. So far only with a simulated one (`tests/fake-jackrabbit.ts`).
