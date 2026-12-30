# Firmware stock AK820 Pro

Jalan balik ke firmware bawaan. File stock ini belum pernah dipasang dari proyek ini. Yang terpasang di keyboard sekarang: firmware kita sendiri, lihat [theme/README.md](theme/README.md).

| | |
|---|---|
| File | `stock/AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin` |
| Untuk | AK820 Pro, USB `0C45:8009`, chip SN32F290 |
| Versi | 1.13 |
| Ukuran | 262.144 byte |
| SHA-256 | `cd0b01e30cb727d658a540922d1fb153bcfaa3da2ac97902ba547af9e97012ab` |
| Checksum chip | `0x4BAD` |
| Sumber | https://github.com/fpb/ajazz-ak820-pro (`StockFWBinaries/`) |

- Keyboard yang dipakai di proyek ini aslinya versi 1.14 (checksum `0x6162`, terhapus 29 Desember 2026). Salinan persisnya tidak ada dan tidak bisa dibaca dari keyboard, jadi balik ke stock berarti turun ke 1.13.
- Jangan pakai file `PID_8099_V1.14`: file itu mengubah ID USB keyboard menjadi `8099`.
- Cek ukuran dan SHA-256 sebelum menghapus apa pun di keyboard.
- File ini milik Ajazz. Jangan ikut dipublikasikan bersama website tanpa izin.

## File yang tidak ada di git

Lima file ini milik pihak lain, jadi tidak ikut disimpan di git. Setelah clone, unduh sendiri, taruh di lokasi ini, dan cocokkan SHA-256-nya sebelum dipakai (`shasum -a 256 <file>`).

| File | Sumber | SHA-256 |
|---|---|---|
| `stock/AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin` | [fpb/ajazz-ak820-pro](https://github.com/fpb/ajazz-ak820-pro), `StockFWBinaries/` | `cd0b01e30cb727d658a540922d1fb153bcfaa3da2ac97902ba547af9e97012ab` |
| `jackrabbit-0.7.0/ak820pro-via-fpb.bin` | [Jackrabbit v0.7.0](https://github.com/jdlien/ak820-pro/releases/tag/v0.7.0) | `de9600ee53d0dd51efce665b74d1de5561646f85258d6edf65ea46f110278eae` |
| `jackrabbit-0.7.0/ak820pro-via.bin` | sama | `0f78928337e0727f6480c93fd57da10c2739245792a9743797b670465c873c9b` |
| `tools/sonixflasher-3.1.0/sonixflasher-macos-universal.zip` | [SonixFlasherC 3.1.0](https://github.com/SonixQMK/SonixFlasherC/releases/tag/3.1.0) | `2db7e69c918038913f6619b09a2d44ec14ce950b4b33f02c395ab044d54749fc` |
| `tools/sonixflasher-3.1.0/sonixflasher` | isi zip di atas | `1714987658707d3b373d10bb8a0bbfd0db64e057f5d1497da6c1b64a0f9bbd55` |

Firmware kita sendiri (`build/out/`) juga tidak ada di git. Untuk merakit ulang di Mac, siapkan ini di `build/` (urutan ini belum pernah dites dari nol di komputer lain):

1. `qmk_firmware-ak820pro/`: clone https://github.com/jdlien/qmk_firmware, pindah ke commit `ebabf5f4cfa9db1b344f0204f985c93a2288df76`, ambil submodule `lib/chibios`, `lib/chibios-contrib`, `lib/lufa`, `lib/printf`, dan `lib/vusb`, lalu `git apply ../../theme/jackrabbit-tema.patch`.
2. `xpack-arm-none-eabi-gcc-13.3.1-1.1/`: compiler xPack GNU Arm Embedded GCC 13.3.1-1.1.
3. `venv/`: virtualenv Python berisi `qmk` dan paket di `qmk_firmware-ak820pro/requirements.txt`.
4. `zsh firmware/build/rakit.sh`. Checksum hasilnya selalu berbeda karena tanggal rakitan ikut disimpan.

## Pemulihan dari Mac

Dipakai hanya kalau pemasangan firmware putus dan Chrome tidak bisa menemukan keyboard. **Status: alatnya sudah bisa jalan di Mac ini, tapi langkah di bawah belum pernah dites di keyboard asli.**

Butuh `libusb` (`brew install libusb`).

Alat: SonixFlasherC 3.1.0 di `tools/sonixflasher-3.1.0/`, dari https://github.com/SonixQMK/SonixFlasherC/releases/tag/3.1.0 (GPL-3.0). SHA-256 zip: `2db7e69c918038913f6619b09a2d44ec14ce950b4b33f02c395ab044d54749fc`.

1. Geser switch ke `cable` dan cabut USB. Hubungkan dua pin di bawah spasi, colok USB, lalu lepas penghubung pinnya. ID USB keyboard harus menjadi `0C45:7140`. Foto letak pinnya ada di https://github.com/fpb/ajazz-ak820-pro#bootloader-mode.
2. Baca info chip dulu. Perintah ini tidak menulis apa pun:

   ```bash
   ./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --info
   ```
3. Pasang stock 1.13. **Perintah ini menghapus firmware yang ada:**

   ```bash
   ./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --file firmware/stock/AJAZZ_AK820PRO_PID_8009_V1.13_SN32F290.bin
   ```
