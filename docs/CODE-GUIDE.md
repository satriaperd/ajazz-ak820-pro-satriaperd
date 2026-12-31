# Code guide

Where everything is, and how the parts work together. For people who want to read or change the code. Every file also begins with a comment about its purpose, and functions that aren't obvious have one of their own.

## The three parts

| Part | Where | Runs on |
|---|---|---|
| Web app | `src/`, `index.html`, `public/` | Chrome or Edge. Plain TypeScript, no framework |
| Firmware | `firmware/theme/jackrabbit-theme.patch`, on top of Jackrabbit | the keyboard. C, with QMK |
| Mac tools | `firmware/tools/send-assets/` | the Mac, with Node.js |

They meet at one place, the commands sent over USB: [PROTOCOL.md](PROTOCOL.md) for AJAZZ's original firmware, [JACKRABBIT.md](JACKRABBIT.md) for Jackrabbit and ours.

## From a click to the keyboard

This is what happens when someone changes the lighting on our firmware:

1. **`index.html`** has the control. `data-t="…"` attributes name its text, which `src/ui/i18n.ts` fills in from `src/ui/locales/`.
2. **`src/pages/board.ts`** hears the change and puts it into a draft (`src/ui/draft.ts`). Nothing is sent yet; the Save card appears.
3. **`src/main.ts`** starts a job when **Save** is clicked. Jobs run one at a time, so two pages never talk to the keyboard at once.
4. **`src/protocol/jackrabbit.ts`** turns the change into commands of 32 bytes and checks each answer.
5. **`src/protocol/webhid.ts`** hands the bytes to the browser, which sends them over USB.
6. In the keyboard, **`hid_protocol.c`** receives the command and changes the setting.
7. The result comes back the same way. `main.ts` shows it as a message, whether it worked or not.

Everything visible follows from one object, `state` in `main.ts`. Whatever changes it calls `render()`, which draws the page again.

## The web app, file by file

**`src/`**

| File | Purpose |
|---|---|
| `main.ts` | Starts the app: connection, menu, Save card, jobs, and the original firmware's clock and image pages |
| `app.ts` | What a page gets from `main.ts` and what it has to provide |

**`src/pages/`**: one file per page. "Original" pages are for AJAZZ's firmware, "board" pages for Jackrabbit and ours.

| File | Page |
|---|---|
| `board.ts` | Home screen, LED, power, connection, diagnostics and profiles (board) |
| `remap.ts` | Key and knob functions (board) |
| `board-macros.ts` | Macros (board) |
| `gif.ts` | Images and GIFs (board) |
| `lighting.ts`, `keys.ts`, `macros.ts` | The same for the original firmware |
| `bindings.ts` | Which key does what, shared by `keys.ts` and `macros.ts` |
| `tester.ts`, `faq.ts` | Key test and FAQ, for both |

**`src/protocol/`**: everything that knows bytes. It never touches the page, so the tests can run it without a browser.

| File | Purpose |
|---|---|
| `webhid.ts` | Finding, opening and closing the keyboard |
| `jackrabbit.ts` | All commands of Jackrabbit and our firmware |
| `screen-memory.ts` | Storing GIFs |
| `board-macros.ts`, `light-options.ts` | How macros and the choices per effect are stored |
| `keyboard.ts`, `packets.ts`, `tables.ts`, `macros.ts` | The original firmware's commands and data |
| `layout.ts` | Where each key is, and its numbers in either firmware |

**`src/ui/`**: parts that pages share.

| File | Purpose |
|---|---|
| `board-effects.ts` | The lighting effects, calculated exactly as in the firmware |
| `board-preview.ts`, `keyboard-map.ts` | The keyboards drawn on the page |
| `home/` | The preview of the keyboard's screen |
| `draft.ts` | Changes that wait for Save |
| `charge.ts` | The battery estimate |
| `key-test.ts`, `key-names.ts`, `board-keys.ts` | Key names, key functions, and the logic of the key test |
| `i18n.ts`, `locales/` | The nine languages. `id.ts` defines which texts exist; the others must have the same ones |
| `spec.ts`, `toast.ts`, `button.ts`, `choices.ts`, `motion.ts`, … | The Specifications window, messages, buttons and small helpers |

`src/media/` reads images and GIFs and fits them to the screen's 128×128 pixels.

## The firmware

Our changes to Jackrabbit are one patch. What they do and which file holds what is in [firmware/theme/README.md](../firmware/theme/README.md#where-to-find-it-in-the-code); how to build it is in [firmware/README.md](../firmware/README.md).

Three rules explain much of that code:

- **Never hold up the keys.** The main loop runs all the time, and everything (painting, reading memory, playing a macro) is done in small pieces, one a pass. That is why there are so many `…_task()` and `…_step()` functions.
- **There is almost no memory left**, a few hundred bytes. So nothing keeps a picture of the screen; rows of pixels are calculated just before they are sent.
- **What is stored is never trusted.** GIFs, macros and choices carry a checksum. After an interrupted save the keyboard uses the older copy, the defaults, or nothing, but never half of something.

## The Mac tools

In `firmware/tools/send-assets/`.

| File | Purpose |
|---|---|
| `song.mjs` | Shows the song that is playing on the keyboard |
| `song-macos.js`, `song-packets.mjs`, `dongle.mjs` | Its parts: reading the song from macOS, the packets, the envelope for the dongle |
| `autostart.sh` | Starts the song sender at every login: `install` turns that on, `remove` turns it off |
| `send.mjs`, `protocol.mjs` | Send the screen's icons, letters and boot picture |
| `backup.mjs`, `restore.mjs` | Save the keyboard's settings to a file and put them back |
| `check-gif.mjs` | Tries GIF storage on a real keyboard. It overwrites GIF 3 |

## Tests

None of these need a keyboard.

| Command | What it checks |
|---|---|
| `npm test` | The web app, with a simulated keyboard (`tests/fake-jackrabbit.ts`) |
| `npm test --prefix firmware/tools/send-assets` | The Mac tools |
| `zsh firmware/theme/test.sh` | The firmware's real C code on your computer, together with the web app's real code. It needs the firmware's source, see [firmware/README.md](../firmware/README.md#building-it-on-a-mac) |

## Making a new version

1. Change `version` in `package.json`, then run `npm install --package-lock-only`.
2. Describe the version in [CHANGELOG.md](../CHANGELOG.md): which firmware and which screen assets belong to it.
3. Run the tests above.
4. Tag the commit `v` + the version and publish the Release. The firmware's file must be called `ak820pro-firmware.bin`, because the README links to it.
