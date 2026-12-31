# Building the firmware, and the way back

- What this project's firmware changes and how it is installed: [theme/README.md](theme/README.md)
- Installing a ready-made version: [the main README](../README.md#install-the-firmware-step-by-step)
- All builds so far: [CHANGELOG.md](../CHANGELOG.md#firmware-builds)

## The original firmware

This is the way back to AJAZZ's own firmware. This project has never installed this file.

| | |
|---|---|
| File | `stock/AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin` |
| For | AK820 Pro, USB `0C45:8009`, chip SN32F290 |
| Version | 1.13 |
| Size | 262,144 bytes |
| SHA-256 | `cd0b01e30cb727d658a540922d1fb153bcfaa3da2ac97902ba547af9e97012ab` |
| The chip's checksum | `0x4BAD` |
| Source | https://github.com/fpb/ajazz-ak820-pro (`StockFWBinaries/`) |

- The keyboard used for this project came with version 1.14 (checksum `0x6162`, erased on 29 December 2026). There is no exact copy of it, and it can't be read from the keyboard, so going back means going down to 1.13.
- Don't use the file `PID_8099_V1.14`: it changes the keyboard's USB ID to `8099`.
- Check size and SHA-256 before you erase anything in the keyboard.
- The file belongs to AJAZZ. Don't publish it together with this project without permission.

## Files that aren't in git

These five files belong to others, so they aren't stored in git. After cloning, download them yourself, put them in these places, and compare their SHA-256 before you use them (`shasum -a 256 <file>`).

| File | Source | SHA-256 |
|---|---|---|
| `stock/AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin` | [fpb/ajazz-ak820-pro](https://github.com/fpb/ajazz-ak820-pro), `StockFWBinaries/` | `cd0b01e30cb727d658a540922d1fb153bcfaa3da2ac97902ba547af9e97012ab` |
| `jackrabbit-0.7.0/ak820pro-via-fpb.bin` | [Jackrabbit v0.7.0](https://github.com/jdlien/ak820-pro/releases/tag/v0.7.0) | `de9600ee53d0dd51efce665b74d1de5561646f85258d6edf65ea46f110278eae` |
| `jackrabbit-0.7.0/ak820pro-via.bin` | the same | `0f78928337e0727f6480c93fd57da10c2739245792a9743797b670465c873c9b` |
| `tools/sonixflasher-3.1.0/sonixflasher-macos-universal.zip` | [SonixFlasherC 3.1.0](https://github.com/SonixQMK/SonixFlasherC/releases/tag/3.1.0) | `2db7e69c918038913f6619b09a2d44ec14ce950b4b33f02c395ab044d54749fc` |
| `tools/sonixflasher-3.1.0/sonixflasher` | inside the zip above | `1714987658707d3b373d10bb8a0bbfd0db64e057f5d1497da6c1b64a0f9bbd55` |

## Building it on a Mac

Our own builds (`build/out/`) aren't in git either. To build one, prepare these in `build/` (nobody has tried this from nothing on another computer yet):

1. `qmk_firmware-ak820pro/`: clone https://github.com/jdlien/qmk_firmware, check out commit `ebabf5f4cfa9db1b344f0204f985c93a2288df76`, get the submodules `lib/chibios`, `lib/chibios-contrib`, `lib/lufa`, `lib/printf` and `lib/vusb`, then run `git apply ../../theme/jackrabbit-theme.patch`.
2. `xpack-arm-none-eabi-gcc-13.3.1-1.1/`: the compiler, xPack GNU Arm Embedded GCC 13.3.1-1.1.
3. `venv/`: a Python virtualenv with `qmk` and the packages in `qmk_firmware-ak820pro/requirements.txt`.
4. Build it. The result is in `build/out/`:

   ```bash
   zsh firmware/build/make.sh
   ```

The checksum is different each time, because the build date is stored inside. `build.sh`, `env.sh`, `deps.lock` and `scripts/` come from Jackrabbit; `make.sh` is ours and runs them.

## Recovery from a Mac

Only for when an installation was cut short and the keyboard no longer answers. **The tool runs on this project's Mac, but the steps below have never been tried on a real keyboard.**

It needs `libusb` (`brew install libusb`) and SonixFlasherC 3.1.0 (GPL-3.0) in `tools/sonixflasher-3.1.0/`; see the table above.

1. Slide the switch to `cable` and unplug USB. Connect the two pins under the space bar, plug USB in, then let go of the pins. The keyboard's USB ID must become `0C45:7140`. There is a photo of the pins at https://github.com/fpb/ajazz-ak820-pro#bootloader-mode.
2. Read the chip's details first. This command writes nothing:

   ```bash
   ./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --info
   ```
3. Install the original 1.13. **This command erases the firmware that is there:**

   ```bash
   ./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --file firmware/stock/AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin
   ```
