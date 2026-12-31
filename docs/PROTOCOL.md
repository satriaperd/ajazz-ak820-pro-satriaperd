# How the original firmware is controlled

What the web app sends to a keyboard that still has AJAZZ's own firmware. The code is `src/protocol/keyboard.ts`, `packets.ts`, `tables.ts` and `macros.ts`.

Unit tested: USB `0C45:8009`, product `AK820`, `bcdDevice` 1.14.

## Interfaces

| Usage page | Reports | Purpose |
|---|---|---|
| `0xFF13` | feature report of 64 bytes, ID 0 | commands |
| `0xFF68` | output of 4096 bytes, input of 64 bytes, ID 0 | screen data |

Keyboards with usage page `0xFF67` speak another protocol, and the app refuses them.

## Commands

Format: `04 <command> <sub>`, with a little-endian value in bytes 8–9. Wait 35 ms before sending and 50 ms before reading the answer. A command was accepted when byte 3 of the answer is `01`.

| Command | Purpose |
|---|---|
| `04 18` | begin |
| `04 28` (value 1) | clock |
| `04 72 01` (value = number of blocks) | screen, slot 1 |
| `04 13` (value 1) | lighting |
| `04 23` (value 9) | a color per key |
| `04 11` / `04 27` (value 9) | key functions: normal / together with Fn |
| `04 19`, then `04 15` (value = number of packets) | macros |
| `04 02` | save |
| `04 F0` | end, for lighting and key tables |

### Clock: `18`, `28`, data, `02`

`00 01 5A <year-2000> <month> <day> <hour> <minute> <second> 00 <weekday, Sunday=0>`, then `AA 55` in bytes 62–63.

### Screen: `18`, `72`, blocks of 4096 bytes, `02`

Every block waits for the answer `01 5A`. Don't send `04 F0`: other projects report that it damages the picture.

Contents: a header of 256 bytes (`[0]` number of frames, 140 at most; `[1+i]` duration in steps of 2 ms; the rest `FF`), then frames of 128×128 RGB565 little-endian, filled with `FF` up to a multiple of 4096.

### Lighting: `18`, `13`, data, `02`, `F0`

`[0]` effect (0 off, 1–19 built-in effects, `80` a color per key), `[1..3]` RGB, `[8]` rainbow, `[9]` brightness 0–5, `[10]` speed 0–5, `[11]` direction (0 left, 1 down, 2 up, 3 right), `AA 55` in bytes 14–15.

Sources disagree about effect 1 (static): two projects use it directly, two others send effect 7 at speed 0. This app uses effect 1.

### Key tables: `18`, command, 576 bytes, `02`, `F0`

144 slots of 4 bytes, with `AA 55` in the last two bytes. Each key's slot number is in `src/protocol/layout.ts`. The nine data packets are sent without reading an answer.

- Colors: `<slot> R G B`. The effect must be changed to `80` first.
- Functions: `00 00 00 00` default, `02 <modifier> <usage> 00` a key, `03 <lo> <hi> 00` media, `01 01 <1|2|4> 00` mouse click, `01 03 <01|FF> 00` scroll, `06 <macro slot> <how> <repeats>` macro (how: 0 once, 1 as often as `repeats`, 2 until pressed again, 3 while held), `05 03 00 00` nothing.

Every transfer replaces a whole layer, and its contents can't be read back. In the Fn layer the keyboard ignores Esc, Backspace, Home, `\`, Win and Delete.

According to other projects, the answer to `04 02` holds the number of data bytes in bytes 4–5. On this unit it is 0 after a clock sync, so 0 counts as "not reported", and the app tells the user. Any other value that doesn't match is sent again, 3 times at most.

### Macros: `19`, `15`, data, `02`

Without `04 18` and `04 F0`, and with a pause of 30 ms before and after the data. One block holds all macros of both layers, so it is always replaced as a whole. Send macros before the key tables. Other projects report that the first transfer sometimes gets lost, so a transfer that isn't reported is repeated once.

- Bytes 0–399: 100 slots of 4 bytes, the macro's position (little-endian), or `FF FF FF FF` when empty.
- From byte 400, for each macro: the number of events (2 bytes), 6 zero bytes, then events of 4 bytes: `00 00 <usage> B0` press, `00 00 <usage> 30` release, `00 00 <1|2|4> 90` / `10` mouse button, `<ms lo> <ms hi> 00 50` wait (10 ms at least).
- 3584 bytes in total at most, ending in `AA 55`.

### Clock themes

No command is known that changes how the original firmware draws its clock. The clock command only sends the time, and the screen command only replaces the picture. Community firmware based on QMK can do it, but that means replacing the firmware.

## What has been tested on this unit

- 2026-12-29: clock sync accepted at every step (through node-hid).
- 2026-12-29: lighting sent from the app over WebHID, and it worked (reported by the owner).
- Screen upload, key functions and macros: no test on this unit has been reported.

## Sources

- [Specification by TheJenos](https://gist.github.com/TheJenos/9d5116a1dd6896388b4fb6f5fbf66ce7)
- [gha-projects/ak820-mac](https://github.com/gha-projects/ak820-mac)
- [Twyx22/ak820-center](https://github.com/Twyx22/ak820-center)
- [wsclx/ak820pro-modder](https://github.com/wsclx/ak820pro-modder)
- [usharik/ak820-studio](https://github.com/usharik/ak820-studio) (also the source of the key positions)
- [Beattrey/ajazz-ak820-config](https://github.com/Beattrey/ajazz-ak820-config)
