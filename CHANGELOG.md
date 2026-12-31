# Changelog

What changed in Orange Leaf, newest first.

## How versions work

- The web app and the firmware share **one number**, `major.minor.patch`. It is kept in one place, `version` in [package.json](package.json), and each [Release](https://github.com/satriaperd/ajazz-ak820-pro-satriaperd/releases) is tagged with it, such as `v1.0.0`.
  - **patch:** a fix. **minor:** something new. **major:** something that worked before needs attention, such as settings that are lost.
- The keyboard itself doesn't know this number. It identifies its firmware with a **build code**, which the web app shows under Specifications, and the installer prints a **checksum**. The [table of builds](#firmware-builds) connects them.
- A version doesn't always bring new firmware. Each one says which firmware and which screen assets belong to it, so you know whether there is something to install.
- Before 1.0.0 there were no numbers, only dates. Those versions are listed by date.

## 1.0.0 (not released yet)

The project is now called **Orange Leaf**. It was "AK820 Setup" before.

| | |
|---|---|
| Firmware | checksum `0xf535`, build code `91735be9`. The same as in the release `firmware-2026-12-31-2` |
| Screen assets | CRC32 `0xd37dc312`. **New:** send them once, step 5 of the [install guide](README.md#5-send-the-screens-icons-and-letters) |

- A new boot picture in place of Jackrabbit's. It is part of the screen assets, so it needs no new firmware
- The code of the web app, the firmware and the tools is explained in English comments, and the documents are in English
- File names, names in the code and the messages of the tools are in English too. **If you use the song sender:** run `zsh firmware/tools/send-assets/autostart.sh install` once. It replaces the old one, which had an Indonesian name
- One version number for everything, and this changelog

## 2026-12-31, second release

Release [`firmware-2026-12-31-2`](https://github.com/satriaperd/ajazz-ak820-pro-satriaperd/releases/tag/firmware-2026-12-31-2), firmware `0xf535`.

- 20 lighting effects, each with its own colors (RGB, one color or a gradient of up to five), direction and brightness, stored in the keyboard
- Two Colors has five groups of keys, each with a primary and a secondary color
- The web app shows a virtual keyboard that plays the chosen effect
- Seven more languages, nine in total
- The dots beside a macro's steps drag them into order; more everyday examples

## 2026-12-31, first release

Release [`firmware-2026-12-31`](https://github.com/satriaperd/ajazz-ak820-pro-satriaperd/releases/tag/firmware-2026-12-31), firmware `0x9517`.

- Up to 16 macros, stored in the keyboard
- A GIF can be the home screen in place of the clock, and the keyboard shows the progress of an upload
- An FAQ page that works without a keyboard, and an install guide for beginners

## 2026-12-30

No release; firmware up to `0xa94b`.

- The first public version: the web app for the original firmware and for Jackrabbit, the redesigned home screen and menu, and the song sender for the Mac
- Up to three images or GIFs on the keyboard, with a choice of Fit, Fill or Stretch
- On this project's firmware and Jackrabbit, changes wait for **Save**
- The battery level is remembered when the keyboard restarts

## Firmware builds

Every build that has been on the owner's keyboard. All are based on Jackrabbit 0.7.0, commit `ebabf5f4`. The build in **bold** is the one to install.

| Built | Checksum | Build code | What was new | SHA-256 |
|---|---|---|---|---|
| **2026-12-31 16:02** | **`0xf535`** | `91735be9` | Two Colors with groups of keys | `52199d77545cb2c9e6d7d1f74e1a35348ce7a44514126683e054dfbb18979328` |
| 2026-12-31 15:16 | `0xe211` | `76957d41` | Choices per effect; 20 effects | `f4f1902475864af34093346b2d20bd7d683ede0e98794efa3b5e70985159d029` |
| 2026-12-31 11:47 | `0xd33a` | `414613d7` | 22 lighting effects | `b6b7014eb6cc5bcb8e314d4fc81e73764e9895ffb54ea74c2fd55e34ca9abcb3` |
| 2026-12-31 10:37 | `0x9517` | `7d17abf2` | Macros | `05da4f38b589cb49cf3c7117f64dea1ae03197acb9cfea6cbd50708897b2d6c3` |
| 2026-12-30 14:43 | `0xa94b` | `2a596735` | A GIF as the home screen; the upload screen | `80ceee19103db32f7f471ec8ccecde652abf652703e7b2e2e4580ef7364dd4b4` |
| 2026-12-30 13:45 | `0x9b9f` | `4782cb03` | Show GIF | `4125802d95db865d3e0bcde3b36ffb7c4c1fab183a5d538474dd2712c3480fd5` |
| 2026-12-30 12:13 | `0x696b` | | Remembering the battery level | `69feb3bf596250ec421579809cc19e22b173459e32bd925978c4bcd563e00a6d` |
| 2026-12-30 08:27 | `0x7a9e` | | Song titles through the dongle | `0e93a20fe17126687b636586e7b801f4b2da52cb0520aeb77d049926a6bacf84` |
| 2026-12-30 07:27 | `0x3d00` | | The new menu | `c44259909c53605d39fe704979c69913cabab6b0a4947876be1e50c9876db996` |
| 2026-12-29 22:38 | `0x1927` | | The new home screen | `4ab94be4563398a26f6a0a957f1d11fee5a1857cf4033b2750d3843467baf3c2` |

Build `0xf535` leaves 11,704 bytes of flash and 696 bytes of RAM free.

## Screen assets

`firmware/theme/flash_assets-theme.bin`: the icons, letters and boot picture in the screen's memory.

| Since | CRC32 | What was new |
|---|---|---|
| 1.0.0 | `0xd37dc312` | The new boot picture |
| 2026-12-29 | `0xe0c25f0e` | The home screen's icons and letters |

Both work with every build above.
