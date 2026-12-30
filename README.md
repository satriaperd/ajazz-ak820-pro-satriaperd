<p align="center"><img src="public/icon.svg" alt="" width="72"></p>

<h1 align="center">AK820 Setup</h1>

<p align="center">
  A friendly web app for the <b>AJAZZ AK820 Pro</b> keyboard, plus an optional custom firmware<br>
  with a cleaner home screen and an on-screen menu.
</p>

<p align="center">
  <a href="#start-the-web-app">Start the web app</a> ·
  <a href="#what-you-can-change">What you can change</a> ·
  <a href="#the-custom-firmware">Custom firmware</a> ·
  <a href="#common-questions">Common questions</a> ·
  <a href="#credits">Credits</a>
</p>

<p align="center"><img src="docs/images/web-home.png" alt="The home screen settings, with a live preview of the keyboard's screen" width="820"></p>

## What is this?

The keyboard's official software is made for Windows. This project gives you a settings page that runs in your browser instead, and it was built and tested on a Mac.

There are two separate parts, and **you can use the web app without touching your keyboard's firmware**:

| | What it does | Who it is for |
|---|---|---|
| **Web app** | Changes your keyboard's settings from Chrome or Edge | Anyone with an AK820 Pro |
| **Custom firmware** | Replaces the software inside the keyboard | People who are comfortable building and flashing firmware |

> [!NOTE]
> This is a hobby project, tested on **one** keyboard: an AK820 Pro with USB ID `0C45:8009`, on macOS. It is not made or supported by AJAZZ.

## Start the web app

**You need:**

- [Node.js](https://nodejs.org) 22.18 or newer
- Chrome or Edge (Safari and Firefox can't talk to USB keyboards)
- The keyboard's USB cable. The web app does not work over Bluetooth or the 2.4G dongle

**1. Download this project** with the green **Code** button above, then **Download ZIP**, and unzip it. Or use git:

```bash
git clone https://github.com/satriaperd/ajazz-ak820-pro-satriaperd.git
```

**2. Open a terminal in that folder**, then install and start it:

```bash
npm install
npm start
```

**3. Connect your keyboard:**

1. Plug in the USB cable and slide the keyboard's switch to the **cable** position.
2. Your browser opens <http://localhost:5820>. If it isn't Chrome or Edge, open that address there.
3. Click **Connect keyboard** and choose **AK820**.

The app may open in Indonesian first. Choose **English** at the top right and it will remember. Next time, you only need `npm start`.

## What you can change

The menu adapts to the firmware in your keyboard. If you never changed it, you have the original one.

| | Original AJAZZ firmware | Jackrabbit or this project's firmware |
|---|:---:|:---:|
| Sync the clock | ✅ | ✅ |
| Key lighting | ✅ | ✅ |
| Key functions | 🧪 | ✅ |
| Knob functions | — | ✅ |
| Images and GIFs on the screen | 🧪 | ✅ This project's firmware only |
| Macros | 🧪 | — |
| Clock format, music display, screen brightness | — | ✅ |
| Power mode, battery level and charging estimate | — | ✅ |
| Profiles | — | 🧪 |
| Key tester | 🧪 | 🧪 |
| Diagnostics | — | ✅ |

✅ available  ·  🧪 built, but only tested with a simulated keyboard so far  ·  — not available

<p align="center">
  <img src="docs/images/web-keys.png" alt="Choosing what each key does" width="410">
  <img src="docs/images/web-test.png" alt="Testing every key" width="410">
</p>

### Is it safe?

- **It stays on your computer.** The app has no account and no tracking, and the version you start with `npm start` blocks connections to other servers.
- **It can't replace your firmware.** The web app contains no command that erases or installs firmware.
- **Nothing is sent by surprise.** With Jackrabbit or this project's firmware, your changes wait until you click **Save**, and **Cancel** throws them away. With the original firmware, each page has its own send button. The one exception is automatic clock sync, which you turn on yourself.
- **Don't put passwords in macros.** They are stored unencrypted in your browser and in the keyboard.

## The custom firmware

This firmware is a modified version of **[Jackrabbit](https://github.com/jdlien/ak820-pro) by JD Lien**. Jackrabbit does the hard work: it is what makes the keyboard, wireless, screen and power saving run on open firmware. This project changes how it looks and adds a few things on top.

<p align="center"><img src="docs/images/keyboard-home.png" alt="The home screen: large clock, seconds and date, a song title, and the Windows side" width="820"></p>
<p align="center"><img src="docs/images/keyboard-menu.png" alt="The menu: main list, brightness, hue and clock" width="820"></p>

**What is different from Jackrabbit:**

- A new home screen with a clock, an optional date, the connection, battery, Fn and Caps Lock
- A redesigned settings menu, controlled with the knob
- Up to three images or GIFs, shown full screen from the menu's **Show GIF**
- Full song titles that scroll, over the cable or the 2.4G dongle
- The battery level is remembered when the keyboard restarts, so the percentage can stay visible while charging
- Caps Lock is a normal Caps Lock, and the Mac F keys work like the ones on an Apple keyboard

### Before you decide to install it

> [!WARNING]
> Installing firmware erases the one in your keyboard. If something goes wrong, the keyboard may stop working, and you do this at your own risk.
>
> - **You can't back up your original firmware first.** The way back is a public copy of the original version 1.13, and that route has not been tested by this project.
> - **Your lighting, key functions and macros are erased.**
> - **Check your USB ID.** Only `0C45:8009` has been tested. Other versions of this keyboard exist.

**There is no ready-made download here.** You build it yourself from Jackrabbit's source and the [patch](firmware/theme/jackrabbit-tema.patch) in this repository. The build has only been done on a Mac with Apple Silicon. If you want something ready to install, with an installer and support for more computers, use [Jackrabbit](https://github.com/jdlien/ak820-pro) itself. This web app works with it too.

The instructions are written in Indonesian for now:

1. [Get the source, build it, and recover a keyboard](firmware/README.md)
2. [What was changed and how to install it](firmware/theme/README.md)

### Show the song that is playing (Mac only)

The keyboard can't know what you are listening to, so a small program on your Mac tells it. It needs this project's firmware or Jackrabbit, and works over the cable or the dongle, not Bluetooth.

Install its one dependency, then turn it on. It starts again each time you log in:

```bash
npm install --prefix firmware/tools/send-assets
```

```bash
zsh firmware/tools/send-assets/otomatis.sh pasang
```

To turn it off and remove it:

```bash
zsh firmware/tools/send-assets/otomatis.sh lepas
```

It has been confirmed with YouTube Music in Safari. Other apps that appear in your Mac's **Now Playing** should work, but haven't been tried. Jackrabbit's own firmware shows shorter titles.

## Common questions

<details>
<summary><b>My keyboard isn't in the list</b></summary>

Check that the switch is on **cable**, and that the USB cable can carry data (some only charge). Unplug it, plug it back in, and try again. Close other keyboard software and other tabs with this app, because only one can use the keyboard at a time.
</details>

<details>
<summary><b>The browser asks for the keyboard again after it restarts</b></summary>

That is normal. The keyboard has no serial number, so the browser can't be sure it is the same one.
</details>

<details>
<summary><b>The key next to 1 types § or ± on my Mac</b></summary>

Your Mac thinks the keyboard has a European layout. Open **System Settings > Keyboard > Change Keyboard Type** and choose **ANSI**. The cable and the dongle are remembered separately. Unplug the dongle while you set the cable, then do the dongle.
</details>

<details>
<summary><b>The battery shows no percentage, or only an estimate, while charging</b></summary>

While it charges, the keyboard can't measure its level accurately. The web app shows its best estimate and says so. With this project's firmware, the count continues from the last level it saved.
</details>

<details>
<summary><b>Can I change the clock's design?</b></summary>

Not with the original firmware: no command for it was found. This project's firmware has its own design, and custom themes are an idea for later.
</details>

## For developers

```bash
npm run dev     # development server
npm test        # tests with a simulated keyboard, no hardware needed
npm run build   # production build in dist/
```

The web app is plain TypeScript and Vite, with no framework.

| Folder | Contents |
|---|---|
| [`src/`](src) and [`tests/`](tests) | The web app and its tests |
| [`firmware/theme/`](firmware/theme) | The firmware patch, artwork, and simulations that run on a computer |
| [`firmware/build/`](firmware/build) | Build scripts |
| [`firmware/tools/send-assets/`](firmware/tools/send-assets) | Song sender, screen asset sender, and settings backup |
| [`docs/`](docs) | How the web app talks to the [original firmware](docs/PROTOCOL.md) and to [Jackrabbit](docs/JACKRABBIT.md) (in Indonesian) |

To add a language, copy a file in [`src/ui/locales/`](src/ui/locales), translate it, and register it in [`src/ui/i18n.ts`](src/ui/i18n.ts).

Found a problem? [Open an issue](https://github.com/satriaperd/ajazz-ak820-pro-satriaperd/issues) and include your firmware, computer and browser.

## Made with AI

I'm not very experienced at coding, so this project was made with a lot of help from **[Claude Code](https://claude.com/claude-code)**, Anthropic's AI coding tool. I decided what it should do, designed the keyboard's screens and tested it on my own keyboard. Claude Code wrote most of the code and documentation.

Please keep that in mind before relying on it, especially the firmware. Corrections and advice are very welcome.

## Credits

This project stands on other people's work. Thank you to:

- **[Jackrabbit](https://github.com/jdlien/ak820-pro) by JD Lien**: the firmware this one is based on, including its build scripts and screen assets
- **[fpb](https://github.com/fpb/ajazz-ak820-pro)**: the QMK port for this keyboard that Jackrabbit grew from, and research on its hardware and original firmware
- **[QMK](https://qmk.fm)** and **[SonixQMK](https://github.com/SonixQMK)**: the open keyboard firmware, and the tool that installs it on this chip
- **[Geist Mono](https://github.com/vercel/geist-font)**, **[Roboto Condensed](https://fonts.google.com/specimen/Roboto+Condensed)** and **[Rubik](https://fonts.google.com/specimen/Rubik)**: the typefaces

AJAZZ and AK820 are names of their owner. This project is not affiliated with AJAZZ, JD Lien, fpb or Anthropic.

## License

[GPL-3.0](LICENSE). You can use, change and share this project, as long as versions you share stay open under the same license. Parts that come from other projects keep their own copyright notices.
