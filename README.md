> [!IMPORTANT]
> **This project was made with a lot of help from AI.** I'm not very experienced at coding. I decided what it should do, designed the keyboard's screens and tested it on my own keyboard. [Claude Code](https://claude.com/claude-code), Anthropic's AI coding tool, wrote most of the code and documentation. Mistakes are possible, so please keep that in mind before relying on it, **especially before installing the firmware**. Corrections and advice are very welcome.

<p align="center"><img src="public/icon.svg" alt="" width="72"></p>

<h1 align="center">Orange Leaf</h1>

<p align="center">
  A friendly web app for the <b>AJAZZ AK820 Pro</b> keyboard, plus an optional custom firmware<br>
  with a cleaner home screen and an on-screen menu. It was called "AK820 Setup" before version 1.0.0.
</p>

<p align="center">
  <a href="#start-the-web-app">Start the web app</a> ·
  <a href="#what-you-can-change">What you can change</a> ·
  <a href="#the-custom-firmware">Custom firmware</a> ·
  <a href="#install-the-firmware-step-by-step">Install it</a> ·
  <a href="#common-questions">Common questions</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="#credits">Credits</a>
</p>

<p align="center"><img src="docs/images/web-home.png" alt="The home screen settings, with a live preview of the keyboard's screen" width="820"></p>

## What is this?

The keyboard's official software is made for Windows. This project gives you a settings page that runs in your browser instead, and it was built and tested on a Mac.

There are two separate parts, and **you can use the web app without touching your keyboard's firmware**:

| | What it does | Who it is for |
|---|---|---|
| **Web app** | Changes your keyboard's settings from Chrome or Edge | Anyone with an AK820 Pro |
| **Custom firmware** | Replaces the software inside the keyboard | People who want more from the screen and accept the [risks](#before-you-decide-to-install-it) |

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

The app may open in Indonesian first. Choose your language at the top right and it will remember: English, Indonesian, Malay, Tagalog, Vietnamese, Thai, Japanese, Simplified Chinese or Russian. Next time, you only need `npm start`.

## What you can change

The menu adapts to the firmware in your keyboard. If you never changed it, you have the original one.

| | Original AJAZZ firmware | Jackrabbit or this project's firmware |
|---|:---:|:---:|
| Sync the clock | ✅ | ✅ |
| Key lighting | ✅ | ✅ |
| A virtual keyboard that lights up like the real one while you choose | — | 🧪 |
| Key functions | 🧪 | ✅ |
| Knob functions | — | ✅ |
| Images and GIFs on the screen | 🧪 | ✅ This project's firmware only |
| Macros: one key types text or runs shortcuts | 🧪 | ✅ This project's firmware only |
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

- Its own boot picture, and a new home screen with a clock, an optional date, the connection, battery, Fn and Caps Lock
- A redesigned settings menu, controlled with the knob
- Up to three images or GIFs, one of them as the home screen in place of the clock (Fn + knob switches), with the upload's progress on the keyboard
- 10 more lighting effects, 20 in total, close to the ones the original firmware had. Many can use RGB, one color or your own gradient of up to five colors, and the moving ones can run the other way. Two Colors lights a group of keys, such as WASD or keys of your choice, in a second color
- Up to 16 macros, stored in the keyboard and made in the web app: record them, or build them from text, keys and waits
- Full song titles that scroll, over the cable or the 2.4G dongle
- The battery level is remembered when the keyboard restarts, so the percentage can stay visible while charging
- Caps Lock is a normal Caps Lock, and the Mac F keys work like the ones on an Apple keyboard

### Before you decide to install it

> [!WARNING]
> Installing firmware erases the one in your keyboard. If something goes wrong, the keyboard may stop working, and you do this at your own risk. It may also void your warranty.
>
> - **You can't back up your original firmware first.** The way back is a public copy of the original version 1.13, and this project hasn't tested that route.
> - **Your lighting, key functions, macros and profiles are erased.** If you already use this project's firmware, your GIFs and macros stay, but you have to choose the macros' keys again.
> - **Check your USB ID** (step 2). Only `0C45:8009` has been tested. Other versions of this keyboard exist, and even the same version was sold with different screens and circuit boards.
> - **What has been tested:** Jackrabbit over the original version 1.14 (route A in step 3), and then this project's firmware over Jackrabbit (route B). Going straight from the original firmware to this one uses the same route A, but hasn't been tried.
> - **Only macOS on Apple Silicon has been tested.** The installer tool also exists for Windows and Linux, but nobody has tried this guide there. On those computers, [Jackrabbit](https://github.com/jdlien/ak820-pro) has its own instructions, and this web app works with it too.

You can leave now and lose nothing: the web app works with your original firmware.

## Install the firmware, step by step

Take about half an hour, and read all the steps once before you start. Text in a grey box is a command: copy it, paste it into **Terminal** and press Enter.

**You need:**

- An AK820 Pro and a USB cable that can carry data, plugged straight into the Mac, not into a hub
- **A second keyboard**, or your Mac's built-in one. The AK820 can't type while it is being installed
- A Mac on its charger, so it doesn't fall asleep halfway

### 1. Get everything ready

1. Do [Start the web app](#start-the-web-app) first if you haven't. It downloads this project and Node.js, which the steps below use too.
2. Install [Homebrew](https://brew.sh), then the USB library the installer needs:

   ```bash
   brew install libusb
   ```
3. Open Terminal **in this project's folder**: type `cd` and a space, drag the folder into the window, and press Enter. Then run these two commands. The first prepares the tool that sends the screen's icons, the second makes a folder for the files you download:

   ```bash
   npm install --prefix firmware/tools/send-assets
   ```

   ```bash
   mkdir -p install
   ```
4. Download these two files and put them in the new `install` folder:
   - **The firmware:** `ak820pro-firmware.bin`, from [this project's latest release](https://github.com/satriaperd/ajazz-ak820-pro-satriaperd/releases/latest)
   - **The installer:** `sonixflasher-macos-universal.zip`, from [SonixFlasherC 3.1.0](https://github.com/SonixQMK/SonixFlasherC/releases/tag/3.1.0). Double-click the zip, so that `sonixflasher` is in the `install` folder as well
5. Also download the way back now, while you don't need it: `AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin` from [fpb's `StockFWBinaries` folder](https://github.com/fpb/ajazz-ak820-pro/tree/main/StockFWBinaries), and put it in the same folder. Don't take the V1.14 file, because it changes your keyboard's USB ID.

### 2. Check before you erase anything

1. **Is it the right keyboard?** Slide its switch to **cable** and plug it in. Hold Option, open the Apple menu, choose **System Information**, then **USB**, and click the AK820. It must say **Product ID 0x8009** and **Vendor ID 0x0c45**. If it says anything else, stop here.
2. **Did the files arrive undamaged?** This prints a long code for each file:

   ```bash
   shasum -a 256 install/ak820pro-firmware.bin install/sonixflasher
   ```

   The first code must match the one on the release page. The second must be `1714987658707d3b373d10bb8a0bbfd0db64e057f5d1497da6c1b64a0f9bbd55`. If a code differs, download that file again.
3. **Does the installer start?** This only prints its version:

   ```bash
   chmod +x install/sonixflasher && ./install/sonixflasher --version
   ```

   If macOS blocks it, open **System Settings > Privacy & Security**, scroll down, click **Open Anyway**, and run the command again.
4. **Write down what you want to keep**, such as key functions you changed. You will set them again afterwards.
5. **Close the web app's tab** and any other keyboard software. If you use the [song sender](#show-the-song-that-is-playing-mac-only), turn it off for now:

   ```bash
   launchctl bootout gui/$(id -u)/local.ak820.song
   ```

### 3. Install the firmware

> [!CAUTION]
> From here until you see `FLASHING COMPLETED SUCCESSFULLY`, **don't unplug the cable, don't move the switch, and don't let the Mac sleep.** It takes about a minute.

Use the one that matches your keyboard now.

**A. It still has the original AJAZZ firmware.** This command restarts the keyboard into install mode and installs the firmware:

```bash
./install/sonixflasher --vid-pid 0c45/8009 --reboot hfd --file install/ak820pro-firmware.bin
```

**B. It already has Jackrabbit or this project's firmware.** Press `Fn`+`Esc` on the keyboard. The screen goes dark and typing stops, which is normal: it is now in install mode. Then run:

```bash
./install/sonixflasher --vid-pid 0c45/7140 --file install/ak820pro-firmware.bin
```

If macOS asks whether the accessory may connect, click **Allow**.

At the end you should see `Checksum verified successfully` and `FLASHING COMPLETED SUCCESSFULLY`. If you see an error instead, **leave the cable in** and go to [If something goes wrong](#if-something-goes-wrong).

### 4. Turn it fully off once

Leave the switch on **cable**, unplug the USB cable, wait **10 seconds**, and plug it back in. The keyboard types again. The screen may still miss its icons or show odd shapes, because they come next.

### 5. Send the screen's icons and letters

```bash
node firmware/tools/send-assets/send.mjs --theme --write
```

It must end with `written and verified 0xd37dc312`. Then turn the keyboard fully off once more: unplug it, wait 10 seconds, plug it back in.

### 6. Set it up

1. Start the web app with `npm start`, click **Connect keyboard**, and choose **AK820**.
2. On **Home screen**, click **Sync clock**.
3. Open **Key test** and press every key once.
4. If the screen is upside down or its colours look inverted, nothing is broken: your keyboard has the other kind of screen. Hold `Fn` and press the knob until **Configuration** opens, then go to **Diagnostics > Rotation**.
5. If you turned the song sender off, turn it on again with `zsh firmware/tools/send-assets/autostart.sh install`.

**Updating later** is the same: download the new file and repeat from step 2 with option B. Step 5 is only needed when the [changelog](CHANGELOG.md) lists new screen assets.

### If something goes wrong

<details>
<summary><b>The installer stopped with an error, or the keyboard looks dead</b></summary>

A dark screen and no typing usually means that it is waiting in install mode. That mode is built into the chip, so a failed installation doesn't remove it. Don't unplug it. Check whether the installer can see it. These two commands change nothing. The first is for route A, because a keyboard that came from the original firmware keeps its ID in install mode. The second is for route B:

```bash
./install/sonixflasher --vid-pid 0c45/8009 --info
```

```bash
./install/sonixflasher --vid-pid 0c45/7140 --info
```

If one of them prints the chip's name (`SN32F29X`), install again **with the same ID, and without `--reboot hfd`**, because the keyboard is already in install mode. For example, for route A:

```bash
./install/sonixflasher --vid-pid 0c45/8009 --file install/ak820pro-firmware.bin
```
</details>

<details>
<summary><b>The installer can't find the keyboard</b></summary>

- With the original firmware, use the command under **A**. With Jackrabbit or this project's firmware, press `Fn`+`Esc` first and use **B**.
- Check that the switch is on **cable**, use a port on the Mac itself, and try another cable.
- Close the web app's tab and other keyboard software.
- If the original firmware won't go into install mode this way, the only other way is by hand, as described below. An owner of version 1.14 has reported this. It did work on the keyboard used for this project, which also had 1.14.
</details>

<details>
<summary><b>It doesn't react to anything any more</b></summary>

There is a manual way into install mode, and you need to reach the keyboard's circuit board for it. This project hasn't had to try it. In short: slide the switch to **cable**, unplug the USB cable, connect two small pins under the space bar with each other, plug the USB cable in, and let go of the pins. [fpb's page](https://github.com/fpb/ajazz-ak820-pro#bootloader-mode) has a photo of the pins. Then run the command under **B** in step 3.
</details>

<details>
<summary><b>The screen shows no icons, or odd shapes</b></summary>

Repeat step 5, and turn the keyboard fully off afterwards. The keyboard itself works without them.
</details>

<details>
<summary><b>I want the original firmware back</b></summary>

This project hasn't tested this route. Press `Fn`+`Esc`, then install the copy you downloaded in step 1:

```bash
./install/sonixflasher --vid-pid 0c45/7140 --file install/AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin
```

You get version 1.13, even if your keyboard came with a newer one. The original firmware doesn't know `Fn`+`Esc`, so to leave it again, use the command under **A**.
</details>

### Build it yourself instead

The firmware is Jackrabbit's source plus the [patch](firmware/theme/jackrabbit-theme.patch) in this repository. Building has only been done on a Mac with Apple Silicon:

1. [Get the source, build it, and recover a keyboard](firmware/README.md)
2. [What was changed and how it is installed](firmware/theme/README.md)

### Show the song that is playing (Mac only)

The keyboard can't know what you are listening to, so a small program on your Mac tells it. It needs this project's firmware or Jackrabbit, and works over the cable or the dongle, not Bluetooth.

Install its one dependency, then turn it on. It starts again each time you log in:

```bash
npm install --prefix firmware/tools/send-assets
```

```bash
zsh firmware/tools/send-assets/autostart.sh install
```

To turn it off and remove it:

```bash
zsh firmware/tools/send-assets/autostart.sh remove
```

It has been confirmed with YouTube Music in Safari. Other apps that appear in your Mac's **Now Playing** should work, but haven't been tried. Jackrabbit's own firmware shows shorter titles.

## Common questions

The web app has more of these on its **FAQ** page, which opens without a keyboard.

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
<summary><b>What is a macro, and how do I make one?</b></summary>

One key that plays a series of keystrokes: a sentence you type often, an awkward shortcut, or several steps in a row. In the web app, open **Macros**, start from an example or record your own, click the key that should run it, and click **Save**. The macro is stored in the keyboard, so it works on any computer. Press its key again or `Esc` to stop it. Text is typed with the US key layout, and macros can't move or click the mouse.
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

**New to the code?** Start with the [code guide](docs/CODE-GUIDE.md): what each file does, and how a click ends up in the keyboard. Every file also begins with a comment about its purpose.

| Folder | Contents |
|---|---|
| [`src/`](src) and [`tests/`](tests) | The web app and its tests |
| [`firmware/theme/`](firmware/theme) | The firmware patch, artwork, and simulations that run on a computer |
| [`firmware/build/`](firmware/build) | Build scripts |
| [`firmware/tools/send-assets/`](firmware/tools/send-assets) | Song sender, screen asset sender, and settings backup |
| [`docs/`](docs) | The [code guide](docs/CODE-GUIDE.md), and how the web app talks to the [original firmware](docs/PROTOCOL.md) and to [Jackrabbit](docs/JACKRABBIT.md) |
| [`CHANGELOG.md`](CHANGELOG.md) | What each version changed, how versions work, and which firmware build is which |

To add a language, copy a file in [`src/ui/locales/`](src/ui/locales), translate it, and register it in [`src/ui/i18n.ts`](src/ui/i18n.ts).

The translations were written with AI and haven't been checked by native speakers. If something sounds odd in your language, please [tell me](https://github.com/satriaperd/ajazz-ak820-pro-satriaperd/issues) or send a correction.

Found a problem? [Open an issue](https://github.com/satriaperd/ajazz-ak820-pro-satriaperd/issues) and include the app's version (under its name at the top left), your firmware, computer and browser.

## Credits

This project stands on other people's work. Thank you to:

- **[Jackrabbit](https://github.com/jdlien/ak820-pro) by JD Lien**: the firmware this one is based on, including its build scripts and screen assets
- **[fpb](https://github.com/fpb/ajazz-ak820-pro)**: the QMK port for this keyboard that Jackrabbit grew from, and research on its hardware and original firmware
- **[QMK](https://qmk.fm)** and **[SonixQMK](https://github.com/SonixQMK)**: the open keyboard firmware, and the tool that installs it on this chip
- **[Geist Mono](https://github.com/vercel/geist-font)**, **[Roboto Condensed](https://fonts.google.com/specimen/Roboto+Condensed)** and **[Rubik](https://fonts.google.com/specimen/Rubik)**: the typefaces

AJAZZ and AK820 are names of their owner. This project is not affiliated with AJAZZ, JD Lien, fpb or Anthropic.

## License

[GPL-3.0](LICENSE). You can use, change and share this project, as long as versions you share stay open under the same license. Parts that come from other projects keep their own copyright notices.
