# What Orange Leaf's firmware changes

It is Jackrabbit 0.7.0 (the `fpb` variant) plus [one patch](jackrabbit-theme.patch). The design of the home screen, the menu and the boot picture is the owner's. Which build is which: [CHANGELOG.md](../../CHANGELOG.md#firmware-builds).

| File | Contents |
|---|---|
| `assets/` | The owner's icons, menu designs and boot picture (`boot_img.png`, 128×128) |
| `make-assets.py` | Makes `flash_assets-theme.bin` and `theme_assets.h` from the icons, the boot picture and fonts |
| `make-web.py` | Makes the pictures for the web app's preview from `flash_assets-theme.bin`. Run it again whenever the assets change |
| `make-menu.py` | Makes `menu_theme_assets.h`, the menu's letters and icons (10 KB inside the firmware), from fonts and `assets/menu/` |
| `flash_assets-theme.bin` | What the screen's memory holds: Jackrabbit's 12 assets with our boot picture in place of its own, plus 8 of ours (237,016 bytes, CRC32 `0xd37dc312`) |
| `jackrabbit-theme.patch` | Every change to Jackrabbit's code (commit `ebabf5f4`) |
| `test.sh` | Runs everything below on a computer, without a keyboard |
| `simulate-home.c`, `test_settings.py` | The home screen: sample pictures, scrolling titles, stored settings, 60,000 random changes |
| `simulate-menu.c` | The real menu code with a made-up screen: 54 sample screens, 4 × 25,000 random steps |
| `simulate-battery.c`, `test-battery.sh` | The real battery code with a made-up keyboard: used, charged, and restarted in between |
| `test_gif.mjs` | The web app's sender for GIFs, macros and choices per effect, against the firmware's real memory commands, player and knob, with a made-up memory chip |
| `test_dongle.mjs` | The song sender against the firmware's real receiver for the dongle |
| `test_led.mjs` | The web app's lighting effects against the firmware's real ones, picture by picture |
| `result-home.png`, `result-menu.png` | Sample pictures of the home screen and the menu, made by `test.sh` |

Build it with `zsh firmware/build/make.sh`; what that needs is in [firmware/README.md](../README.md#building-it-on-a-mac).

## Where to find it in the code

After applying the patch, everything is in `keyboards/a_jazz/ak820pro/` of the QMK source. Jackrabbit's own comments mention its plans (P1b, C6, "codex", dates); those are Jackrabbit's history, not this project's.

| File | What is ours |
|---|---|
| `graphics/theme.c` | The home screen. New |
| `menu/menu.c` | The menu's rows, words and drawing. Its scheduler, editing and profiles are mostly Jackrabbit's |
| `graphics/display.c` | Feeds the home screen, switches between clock, GIF and menu, shows an upload |
| `graphics/lcd_bus.c` | Stores and plays GIFs |
| `macro.c` | Macros. New |
| `rgb_options.c` | The choices per lighting effect. New |
| `rgb_effects.c`, `rgb_matrix_kb.inc`, `power.c`, `quantum/rgb_matrix/` | More effects, their order in the menu, and their colors |
| `battery.c` | Remembers the battery level |
| `hid_protocol.c` | The new commands for the web app, described in [docs/JACKRABBIT.md](../../docs/JACKRABBIT.md) |
| `kb_eeconfig.c`, `menu/profiles.c` | Storing the date setting and the home screen |
| `keymaps/via/keymap.c` | The default keys and knob |
| `graphics/res/*.h` | Letters and icons, made by the `make-*.py` scripts. Don't edit by hand |

## The home screen

- The screen is divided into fixed cells. After a change only the cells that differ are painted, one a pass, so reading the keys is never held up.
- Without our assets in the screen's memory, Jackrabbit's own screen is used. The Fn+D page hasn't changed.
- No longer on the home screen: the power mode light, the battery's hours left, the words "Low"/"USB"/"No Batt", and Scroll Lock.
- The percentage is empty while the battery level is unknown. Without AM/PM the clock moves 5 px to the middle; beside the large clock, AM/PM is at the right. The "disconnected" icon also shows when a wireless mode isn't trying to connect.

## The boot picture

The picture shown for a moment after switching on is asset 10 in `flash_assets-theme.bin`, so it is in the screen's memory and not in the firmware. To change it: replace `assets/boot_img.png` (128×128; transparent becomes black), run `make-assets.py`, and send the file as in step 1 of [Installing](#installing). The firmware stays as it is.

## Remembering the battery level

Moving the switch from wireless to cable restarts the keyboard, and Jackrabbit only stores the level above 90%. What `battery.c` does now:

- The level is stored every 2.5% (rounded down), in use and while charging. That is about 40 writes per discharge and 40 per charge. Each makes the lights blink for a few milliseconds, about every 11 minutes at most while charging.
- A keyboard that starts while already charging goes on from the stored level, on its screen and in the web app.
- A stored level far above what the voltage allows is refused, and it is thrown away when the count turns out wrong. The percentage is then empty, as before. A battery that reads as empty starts from 0.
- Unplugged within a minute: the level is read from the voltage again.
- Installing firmware erases the stored level. The first percentage appears after the keyboard has run on its battery or has been charged fully.
- The number is still an estimate. The speed of charging follows Jackrabbit's recordings and hasn't been compared with the owner's keyboard.

## The menu

The owner's design: 13 rows, 4 to a page: Show GIF, Lighting, Screen, Connection | Power, Indicators, Clock, Battery | Profiles, Music, Reset, Diagnostics | Exit. Help is inside Diagnostics.

- The processor draws it from letters and icons inside the firmware, 512 bytes a pass at most. It doesn't use the screen's memory.
- Pages that the design doesn't have (confirming, pairing, information, help) look like the page that sets a value.
- Battery: Percent or Icon only. The older choices Hours and Both count as Percent.
- Music: Elapsed, Remaining, Off. Music+clock (Fn+M, web app) counts as Off, because both look the same on this home screen.
- Clock: the menu doesn't offer Off, but Fn+C and the web app do; clicking Format brings the clock back.
- The Font setting is gone from the menu and hidden in the web app.

## Show GIF

- There are three screens: clock, GIF and Configuration. `Fn`+knob goes through them in that order and back to the clock. Without a stored GIF, the clock leads straight to Configuration.
- A clock or GIF left alone for 5 seconds becomes the home screen. Configuration left alone returns to that home screen; closed by hand (`Fn`+knob or Exit), it returns to the clock. The home screen and the chosen GIF are remembered after switching off (bits 4-6 of the power mode's byte).
- While a GIF shows, the knob is still volume and mute. Status texts (connection, Caps Lock, songs) don't appear over a GIF.
- Show GIF, the menu's first row, lists the stored GIFs (GIF 1 to GIF 3), with a check mark at the last one used. Choosing one shows it at once.
- The screen goes dark according to the power mode, as with the clock; the GIF stops where it is and goes on when the screen is lit. In Lights out the screen is lit for 4 seconds after switching. At the battery's last reserve the GIF makes way for "Charge now", and comes back afterwards.
- No GIF yet: the menu's title says "No GIF yet". The memory is being written: "Busy, try again". A GIF that shows stops while the web app writes, then comes back.
- While the web app sends a picture, the screen shows "Downloading..." with a percentage, a bar and the GIF's number, and afterwards "Saved" for a moment. Its letters are in the firmware, so this screen doesn't read the memory that is being written.
- The format and commands are in [docs/JACKRABBIT.md](../../docs/JACKRABBIT.md#images-and-gifs).

## Macros

- Up to 16, made in the web app and stored in the screen's memory. The format and rules are in [docs/JACKRABBIT.md](../../docs/JACKRABBIT.md#macros).
- The screen says "Macro on", "Macro off" or "No macro". The keyboard doesn't fall asleep while one runs; repeating stops at the battery's last reserve.

## The date

The date is on or off (on by default), appears under the clock in every format, and never alone. Change it in the menu (Clock, Show date) or in the web app. Fn+C no longer passes "Date". It is stored in bits 5-6 of the clock setting.

## Songs

- While a song plays, its title and the time below it take the place of the clock and date. A title longer than 16 letters moves 1 px every 40 ms and rests 2 seconds at both ends. 48 letters at most.
- With an unknown length (a live stream) the time elapsed is shown. The Music setting still counts: Time, Left (the default); Music+clock and Off show the clock.
- The keyboard can't know the song by itself. `firmware/tools/send-assets/song.mjs` reads it from macOS and sends it over the cable or the dongle. It works for apps that appear in macOS's Now Playing. Confirmed: YouTube Music in Safari. Spotify and Apple Music haven't been tried.
- That program uses MediaRemote, a part of macOS that Apple doesn't document, so an update of macOS can break it. The screen has no letters outside basic Latin; they are left out.
- macOS only reports one player. Another, paused one can take over for a moment, so the sender holds on to a song for 5 seconds.
- With plain Jackrabbit 0.7.0 the program sends two short lines instead.
- The command: `07 12 05 <offset> <length> <27 characters at most>`. Through the dongle 21 characters a part, the rest zero, inside a `raw81` envelope (see `dongle.mjs`).

## Keys

- Caps Lock is a normal Caps Lock. The four keys at the right do what is printed on them. The Mac side's F keys are media keys, and its knob makes full volume steps.
- F5 = Dictation (`MAC_DICT`, consumer `0xCF`). F6 = Focus (`MAC_FOCUS`, system `0x9B`), only over the cable. Both were seen to work in macOS (30 December 2026).

## Installing

These are the commands used on the owner's keyboard. For a guide with checks and help, use [the main README](../../README.md#install-the-firmware-step-by-step).

Before you start: another keyboard to type on, the AK820 plugged straight into the Mac, its switch on `cable`, the Mac on its charger, and the web app's tab closed. If the song sender is on, turn it off with `launchctl bootout gui/$(id -u)/local.ak820.song`, and on again afterwards with `zsh firmware/tools/send-assets/autostart.sh install`. Save the settings with `backup.mjs` first and put them back with `restore.mjs` at the end (both in `firmware/tools/send-assets/`).

1. The assets, only when they changed: `cd firmware/tools/send-assets && node send.mjs --theme --write`. It must end with `written and verified 0xd37dc312`. Then switch the keyboard fully off (unplug USB for 10 seconds).
2. Install mode: press `Fn`+`Esc`. The USB ID must become `0C45:7140`. Look without writing: `./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --info`.
3. **Erases and writes the firmware. Don't unplug the cable:** `./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --file firmware/build/out/<build>.bin`. Compare the checksum with the one `make.sh` printed.
4. Switch it fully off, then set the clock and put the settings back.

If step 3 fails: don't unplug it, repeat the same command. Back to plain Jackrabbit: step 2, then step 3 with `firmware/jackrabbit-0.7.0/ak820pro-via-fpb.bin` (checksum `0x46be`). Our assets can stay.
