# Protokol Jackrabbit yang dipakai web app

Berlaku untuk Jackrabbit **0.7.0**. Sumbernya `hid_protocol.c` dan `menu/profiles.c` di kode firmware, lalu dicocokkan dengan keyboard asli pada 29 Desember 2026. Kodenya di `src/protocol/jackrabbit.ts`.

## Cara mengenali

ID USB sama dengan stock (`0C45:8009`), tapi halaman HID-nya beda:

| Firmware | Halaman HID |
|---|---|
| Stock | `0xFF13` (pengaturan) dan `0xFF68` (layar) |
| Jackrabbit | `0xFF60`, usage `0x61`, laporan 32 byte, report ID 0 |

Halaman `0xFF60` dipakai semua firmware QMK. Karena itu web app bertanya dulu lewat `07 13 10 07`. Firmware dianggap cocok kalau byte 5 = 27, byte 8 = `0xA4`, dan bit `0x38` di byte 10 menyala. Selain itu ditolak sebelum ada yang diubah.

Balasan mengulang byte awal perintah. Byte 0 = `0xFF` berarti perintah tidak dikenal.

## Perintah

| Byte | Fungsi | Balasan |
|---|---|---|
| `07 10 03 yy mm dd wd hh mi ss msLo msHi 00 FF 7F` | Atur jam | [3]: 0 atau 1 diterima, `0xFE` ulangi |
| `07 11 01` | Memori layar | [3] status, [4..6] ID chip |
| `07 13 01` | Kesehatan | [24..27] jeda terlama (ms), [28..29] kecepatan scan, [30] restart karena macet |
| `07 13 02` | Daya dan koneksi | [3] koneksi (0 diam, 1 menyambung, 2 pairing, 3 terhubung, 4 ditolak), [6] bit 2 = lewat kabel, [7] penyebab nyala, [12..13] tegangan masuk (mV), [21] pembacaan tegangan 0-100 (`5C`, `0xFF` tidak ada), [26..27] baterai (mV), [30] sumber daya |
| `07 13 04` | Penghitung lain | [8..11] jeda 25 ms atau lebih, [28..29] jumlah tombol ditekan (kembali ke 0 setelah 65535) |
| `07 13 05` | Nolkan penghitung | restart karena macet tidak ikut |
| `12 alamat(2) n` | Fungsi tombol | [4..] kode tombol, 2 byte per tombol, 180 byte per lapisan, maksimal 28 byte sekali baca |
| `07 13 09` | Umur dan build | [4..7] lama menyala (ms), [8..11] kode build |
| `07 13 0F` | Baterai | [7..8] isi per mil, [19..20] sisa menit (`0xFFFF` tidak diketahui) |
| `07 13 10 07` | Bentuk profil | [9] 1 Windows, 2 Mac; [11] orientasi |
| `07 13 10 04 01` | Pengaturan sekarang | [4..30] satu record |
| `07 13 10 00 p` | Halaman blok profil (0 sampai 8) | [6..31] |
| `07 13 10 09 f v` | Ubah satu pengaturan | [6] status |
| `07 13 10 0A slot sisi` | Pakai profil | [5] status |
| `07 13 10 0B op slot sisi nama…` | 1 simpan, 2 ganti nama, 3 hapus, 4 pengaturan awal | [30] slot, [31] status |
| `04 lapisan baris kolom` / `05 …` | Baca / tulis fungsi tombol (VIA) | [4..5] kode tombol |
| `14 lapisan 0 arah` / `15 …` | Baca / tulis putaran kenop; arah 1 = kanan | [4..5] kode tombol |

| `07 11 08 1/0` | Buka / tutup kunci memori GIF | [3] status memori |
| `07 11 02 alamat(3)` | Hapus 4 KB | [3] status memori |
| `07 11 03 alamat(3)` lalu `04 n data…` dan `05` | Tulis: mulai, isi, selesai | [3] status memori |
| `07 11 06 alamat(3) panjang(3)`, lalu `09` selama [3] = 4 | CRC32 isi memori | [4..7] |
| `07 11 0A urutan data(28)` | Tulis cepat, setelah `03`. **Hanya firmware kita** | [3] status memori, [4] urutan yang ditunggu |
| `07 11 0B alamat(3)` | Hapus 32 KB. **Hanya firmware kita** | [3] status memori |
| `07 11 0C` | GIF tersimpan. **Hanya firmware kita** | [4] jumlah tempat, [5] frame maksimal, [6] sedang tampil, lalu dari [8] per tempat: jumlah frame dan ID (4) |
| `07 11 0D persen tempat` | Layar upload di keyboard: 0 sampai 100, tempat 0 sampai 2. **Hanya firmware kita, mulai `0xa94b`** | [3] status memori |
| `07 11 0E` | Info macro. **Hanya firmware kita, mulai `0x9517`** | [3] status memori, [4] versi 1, [5] 16 tempat, [6] bank yang dipakai (`0xFF` kosong), [7] macro yang sedang jalan (`0xFF` tidak ada), [8..11] urutan, [12..13] panjang |
| `07 11 0F geser(2)` | Isi bank macro yang dipakai. **Hanya firmware kita, mulai `0x9517`** | [3] status memori, [4..31] 28 byte |
| `07 11 10` | Efek lampu yang ada di firmware ini. **Hanya firmware kita, mulai rakitan `20261231-114750`** | [3] 0, [4] jumlah, [5..] nomor efek, urut seperti di menu |
| `07 11 11 geser` | Pilihan warna per efek yang sedang dipakai. **Hanya firmware kita, mulai rakitan `20261231-160242`** | [3] status memori (1 selagi dibaca dari memori), [4..31] 28 byte isi, mulai dari `geser` |

Status memori: 0 berhasil, 1 sibuk (ulangi), 2 ditolak, 3 tidak valid, 4 belum selesai.

Status pengaturan: 0 berhasil, 1 dan 2 isi sudah berubah, 3 sibuk, 4 tidak valid atau penuh, 8 berhasil tanpa efek lampunya.

Pengaturan (`f`): 1 lampu, 2 efek, 3 rona, 4 kepekatan, 5 kecerahan, 6 kecepatan, 7 layar, 8 penanda Caps Lock, 9 penanda isi daya, 10 jam, 11 musik, 12 info baterai, 13 font, 14 mode daya, 15 orientasi. Nilai yang boleh ada di `MIN` dan `MAX`.

Tidak dipakai dari web app: perintah pemulihan profil (sub 1, 2, 3, 5).

## Efek lampu

Nomor efek tetap selamanya dan hanya boleh ditambah (`check_effect_ids.py` menjaganya), jadi profil lama tetap cocok. Nomor 1 sampai 13 kecuali 3, 7, dan 8 ada sejak Jackrabbit; web app memakai daftar itu kalau `07 11 10` dijawab `0xFF`. Namanya di web: `effect<nomor>` di `src/ui/locales/`.

Gambar keyboard di halaman LED menghitung efeknya sendiri di `src/ui/board-effects.ts`, salinan persis hitungan firmware. `firmware/theme/tes_led.mjs` membandingkan 20 efek itu, dengan dan tanpa pilihan di bawah, dengan kode firmware yang asli: 30.800 gambar sama persis. Yang hanya perkiraan: warna dan terang di layar komputer, dan letak kedip pada efek acak.

**Efek yang digabung.** Ripple (18) sekarang sama dengan Splash (17), dan Rain RGB (11) sama dengan Rain (13). Nomor lama tidak dipakai ulang: profil dan setelan lama yang memakainya otomatis memuat penggantinya.

**Pilihan per efek** disimpan di memori layar, di `0x547000` (satu sektor 4 KB), dan berlaku untuk semua profil. Web app menulisnya lewat perintah memori yang sama dengan macro. Kalau CRC atau isinya salah, keyboard memakai bawaannya.

| Byte | Isi |
|---|---|
| 0 | `AKL1` |
| 4 | Panjang isi = 206 (1), tiga nol |
| 8 | Tombol yang memakai warna kedua, 1 bit per lampu (11) |
| 19 | Jumlah efek = 10 (1) |
| 20 | 10 × 16 byte, urut efek 5, 6, 7, 8, 14, 10, 17, 20, 13, 12: nomor efek, warna (0 RGB, 1 satu warna, 2 gradasi), balik arah, jumlah warna gradasi (2 sampai 5), terang (hanya Drift), nol, lalu 5 × rona dan kepekatan |
| 180 | Dua warna: jumlah tab = 5, tab yang dipakai (0 huruf dan angka, 1 WASD dan panah, 2 angka, 3 selang-seling baris, 4 custom) |
| 182 | Tab custom: tombol yang memakai warna utama, 1 bit per lampu (11), nol |
| 194 | 5 tab × rona dan kepekatan warna utama, lalu warna kedua (20) |
| 214 | CRC32 byte 0 sampai 213 |

**Dua warna** (2) memakai warna dari tab yang dipakai, bukan rona, kepekatan, atau kecepatan di setelan. Firmware hanya membaca tombol di byte 8; web app yang mengisinya dari tab. Di Jackrabbit dan firmware kita sebelumnya, warna kedua adalah rona pertama ditambah kecepatan, jadi keduanya sama kalau kecepatannya 0 atau 255. Rakitan `20261231-151622` (hanya pernah ada di keyboard pemilik) memakai isi 172 byte tanpa tab; web app menganggapnya tidak punya pilihan.

Yang bisa diatur: gradasi dan balik arah untuk 5, 6, 7, 8, 14; RGB, satu warna, atau gradasi untuk 10, 17, 20, 12; RGB atau satu warna untuk 13; terang untuk 12. Kodenya `rgb_options.c` di firmware dan `src/protocol/light-options.ts` di web.

## Gambar dan GIF

Web app hanya menulis di `0x540000` sampai `0xCE0000`. Isinya tiga tempat, masing-masing sampai 81 gambar 128×128 RGB565 little-endian (32.768 byte):

- Kepala tempat ke-`n`: `0x540000 + n × 0x1000`, 100 byte. `AKG1`, jumlah gambar, tiga nol, ID (4), lama tiap gambar dalam 10 ms (minimal 4), nol sampai byte 95, lalu CRC32 byte 0 sampai 95.
- Gambar ke-`f`: `0x540000 + 0x8000 × (1 + n × 81 + f)`.

Urutan menyimpan: buka kunci, hapus kepala, lalu tiap gambar dihapus, ditulis, dan dicocokkan CRC-nya, terakhir kepala ditulis. Kalau terputus di tengah, tempat itu kosong dan dua lainnya tetap utuh. Tulis cepat mengirim sampai 8 paket sekaligus; paket yang bukan gilirannya dijawab sibuk dengan nomor yang ditunggu, lalu dikirim ulang dari situ.

Di keyboard asli: 1,95 detik per frame, CRC cocok (`firmware/tools/send-assets/cek-gif.mjs`); pemilik melaporkan Show GIF normal.

Layar upload muncul pada `0D` pertama dan menutup menu kalau sedang terbuka. Setelah 100 dan kunci ditutup, "Saved" tampil 1,5 detik. Kalau kunci ditutup sebelum 100, layar utama langsung kembali. Membuka kunci memori menghentikan GIF yang tampil; sesudahnya GIF itu kembali sendiri. Tanpa kabar 6 detik (kabel tercabut, halaman ditutup), layarnya menutup sendiri. Firmware GIF yang pertama (`0x9b9f`) menjawab `0xFF`, dan web app mengabaikannya.

Format dan urutannya ada di `src/protocol/screen-memory.ts`. `firmware/theme/tes_gif.mjs` menguji pengirim ini lawan kode firmware yang asli dengan chip memori tiruan.

## Macro

Firmware kita menyimpan sampai 16 macro di memori layar, bukan di EEPROM: tempat macro VIA di Jackrabbit cuma 18 byte. Ada dua bank 8 KB, `0x543000` dan `0x545000`, di sela antara kepala GIF dan gambar pertama. Web app menulis bank yang sedang tidak dipakai, lalu keyboard memilih yang CRC-nya benar dan urutannya paling baru. Kalau penyimpanan terputus, macro lama tetap jalan.

| Byte | Isi |
|---|---|
| 0 | `AKM1` |
| 4 | Urutan (4) |
| 8 | Panjang tanpa CRC (2), jumlah tempat = 16 (1), nol |
| 12 | 16 × 12 byte: letak langkah (2), panjangnya (2), letak nama (2), panjangnya (1), cara jalan (1), jumlah ulang (1), jarak antar tombol dalam ms, minimal 5 (1), jeda antar ulangan (2) |
| 204 | Langkah dan nama |
| panjang | CRC32 |

- Cara jalan: 0 sekali, 1 beberapa kali, 2 nyala/mati, 3 selama ditahan.
- Langkah: `1 mod tombol` tekan lalu lepas, `2 tombol` tekan, `3 tombol` lepas, `4 ms(2)` tunggu, `5 n huruf` teks ASCII dengan susunan US.
- Tombol keyboard memanggil macro lewat keycode `0x7700 + nomor`, ditulis seperti fungsi tombol lain.
- Berhenti: tekan tombolnya lagi, `Esc`, atau jalankan macro lain. Tombol yang ditahan macro selalu dilepas. Macro juga berhenti kalau komputer tidur atau web app menulis memori.
- Tidak bisa: menggerakkan atau mengklik mouse, dan huruf di luar ASCII.

Kode: `macro.c` (di patch), `src/protocol/board-macros.ts`. `firmware/theme/tes_gif.mjs` menguji keduanya bersama-sama. Dicoba pemilik di keyboard asli 31 Desember 2026: normal.

## Caps Lock

Bawaan Jackrabbit memakai Caps Lock (baris 3, kolom 0) sebagai Fn kedua: `0x5221` di lapisan Windows (0) dan `0x5223` di lapisan Mac (2). Caps Lock biasa adalah `0x0039`. Pengaturan ini hilang kalau firmware dipasang ulang.

## Fungsi tombol

Tombol dan kenop tersimpan di EEPROM keyboard, jadi diganti lewat `05` dan `15` tanpa memasang firmware. Lapisan: 0 Windows, 1 Windows+Fn, 2 Mac, 3 Mac+Fn. Setiap tulisan dibaca ulang. Halamannya `src/pages/remap.ts`, daftar fungsinya `src/ui/board-keys.ts`.

- **Dikunci:** tombol Fn, `Fn`+`Esc` (mode instalasi), dan `Fn`+tekan kenop (firmware memakainya untuk membuka menu).
- **Perbaikan sekali klik** hanya ditawarkan kalau isinya masih persis bawaan firmware: empat tombol kanan (bawaan Play, Home, Delete, End; tulisannya Delete, Home, Page Up, Page Down) dan volume kenop di sisi Mac (bawaan `06AA`/`06A9` = Shift+Option, seperempat langkah; yang normal ada di Fn).
- **Bawaan firmware sudah dibetulkan** di rakitan `0x696b` (terpasang), jadi tetap benar kalau EEPROM di-reset. Perbaikan sekali klik hanya untuk rakitan lama.
- **`§` dan `±` di Mac** bukan salah keyboard: tombolnya mengirim `0x35` yang benar, tapi macOS mencatat keyboard ini sebagai ISO (`com.apple.keyboardtype` bernilai 41; ANSI = 40), terpisah untuk kabel dan dongle. Gantinya di System Settings > Keyboard > Change Keyboard Type. Kalau kabel dan dongle sama-sama tercolok, pilihannya bisa tercatat untuk yang salah (kejadian 30 Desember 2026: dongle jadi 40, kabel tetap 41), jadi cabut dongle dulu.

## Baterai saat diisi

Firmware mengosongkan persennya (`0xFFFF`) kalau keyboard menyala sudah dalam keadaan diisi, dan pindah ke posisi kabel selalu menyalakan ulang keyboard. Web app menghitung perkiraan sendiri di `src/ui/charge.ts`:

- Di bawah angka 100, `5C` diubah ke persen memakai dua rekaman pengisian dari kosong di repo jdlien/ak820-pro (`history/battery-2026-09-25`, `history/battery-2026-10-01-charge`). Sisa waktunya cocok dengan rekaman dalam 30 menit.
- Mulai sekitar 50%, `5C` mentok di 100. Kalau sebelumnya pernah terbaca di bawah itu dan keyboard belum menyala ulang, hitungannya dilanjutkan dengan model waktu firmware (`battery_tail.h`; kosong ke penuh sekitar 9,2 jam). Kalau tidak, web app cuma menyebut batasnya: "di atas 50%" dan "paling lambat jam sekian".
- Belum dibandingkan dengan pengisian utuh di keyboard pemilik. Kecepatannya tergantung port USB.
- Rakitan `0x696b` (terpasang 30 Desember 2026) menyimpan isi baterai dan meneruskannya setelah keyboard menyala ulang, jadi persennya juga muncul di layar keyboard. Web app langsung memakai angka itu. Lihat "Ingatan isi baterai" di [firmware/theme/README.md](../firmware/theme/README.md).

## Tes tombol

Firmware tidak mau menyebut tombol mana yang ditekan (`VIA_INSECURE` mati), jadi web app memakai dua sumber:

- **Browser** menyebut tombolnya. Kode dari browser dicocokkan dengan isi keymap sisi yang aktif, karena sisi Mac dan Windows berbeda.
- **Penghitung keyboard** (`07 13 04`) naik setiap tombol ditekan, termasuk Fn, tombol media, dan kenop yang tidak terlihat browser. Untuk tombol itu, user mengklik gambarnya dulu lalu menekan tombolnya. Penghitung hanya membuktikan ada tombol yang ditekan, bukan tombol yang mana.

Tombol yang mengirim kombinasi (F4 di sisi Mac mengirim Cmd+Spasi) tidak boleh menandai Cmd dan Spasi. Logikanya di `src/ui/key-test.ts`.

## Yang tidak bisa dari web

- **Masuk mode instalasi.** Perintahnya (`07 13 79`) sengaja tidak ada di varian firmware yang terpasang. Caranya `Fn`+`Esc`.
- **Pindah koneksi.** Web app cuma jalan lewat kabel, dan pemindahan dilakukan dari keyboard.

## Yang belum dites

- Macro lewat Bluetooth dan dongle.
- Web app lewat Chrome di keyboard asli. Kode protokolnya sudah jalan ke keyboard itu lewat Node.
- Menyimpan, memakai, dan menghapus profil di keyboard asli. Baru lewat keyboard tiruan (`tests/fake-jackrabbit.ts`).
