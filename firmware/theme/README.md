# Layar utama buatan pemilik

Turunan Jackrabbit 0.7.0 (`fpb`). **Terpasang di keyboard pemilik:** layar utama 29 Desember 2026, 23:02 WIB; menu baru 30 Desember 2026, sekitar 08:03; ingatan isi baterai 30 Desember 2026, siang; Show GIF 30 Desember 2026, sore; macro 31 Desember 2026.

| File | Isi |
|---|---|
| `aset/` | Salinan ikon dan referensi dari pemilik |
| `buat-aset.py` | Membuat `flash_assets-tema.bin` dan `theme_assets.h` dari ikon dan font |
| `buat-web.py` | Membuat gambar untuk preview di web app dari `flash_assets-tema.bin`. Jalankan lagi setiap kali asetnya berubah |
| `buat-menu.py` | Membuat `menu_theme_assets.h` (huruf dan ikon menu, 10 KB di flash) dari font dan `aset/menu/` |
| `flash_assets-tema.bin` | 12 aset asli Jackrabbit tanpa perubahan, ditambah 8 aset tema (237.016 byte, CRC32 `0xe0c25f0e`) |
| `jackrabbit-tema.patch` | Semua perubahan terhadap kode Jackrabbit (commit `ebabf5f4`) |
| `simulasi-menu.c` | Menjalankan kode menu yang asli dengan layar tiruan: 54 contoh layar, 4 x 25.000 langkah acak |
| `simulasi.c`, `tes_pengaturan.py`, `tes.sh` | Menjalankan kode firmware di komputer: gambar contoh, judul berjalan, penyimpanan pengaturan, 60.000 perubahan acak |
| `tes_gif.mjs` | Pengirim GIF, macro, dan pilihan warna efek dari web app lawan perintah memori, pemutar, dan kenop dari kode firmware yang asli, dengan chip memori tiruan. Dijalankan juga oleh `tes.sh` |
| `tes_led.mjs` | Efek lampu di web app lawan kode efek firmware yang asli, gambar demi gambar. Dijalankan juga oleh `tes.sh` |
| `simulasi-baterai.c`, `tes-baterai.sh` | Menjalankan kode baterai yang asli dengan keyboard tiruan: dipakai, diisi, dan nyala ulang di tengahnya. Dijalankan juga oleh `tes.sh` |
| `hasil-simulasi.png`, `hasil-menu.png` | Contoh layar utama dan menu |

Rakit: `zsh firmware/build/rakit.sh`.

- **Terpasang sekarang (Dua warna dengan tab, checksum `0xf535`, kode rakitan `91735be9`):** `via-fpb-ebabf5f4-dirty-20261231-160242.bin`, SHA-256 `52199d77545cb2c9e6d7d1f74e1a35348ce7a44514126683e054dfbb18979328`. Sisa flash 11.704 byte, sisa RAM 696 byte. Aset layar tidak berubah.
- **Sebelumnya (pilihan warna per efek, 20 efek, checksum `0xe211`, kode rakitan `76957d41`):** `via-fpb-ebabf5f4-dirty-20261231-151622.bin`, SHA-256 `f4f1902475864af34093346b2d20bd7d683ede0e98794efa3b5e70985159d029`. Sisa flash 11.452 byte, sisa RAM 728 byte. Aset layar tidak berubah.
- **Sebelumnya (22 efek lampu, checksum `0xd33a`, kode rakitan `414613d7`):** `via-fpb-ebabf5f4-dirty-20261231-114750.bin`, SHA-256 `b6b7014eb6cc5bcb8e314d4fc81e73764e9895ffb54ea74c2fd55e34ca9abcb3`. Sisa flash 12.512 byte, sisa RAM 896 byte. Aset layar tidak berubah, jadi langkah 1 di urutan pasang dilewati dan nama file serta checksum di langkah 3 diganti dengan yang ini.
- **Sebelumnya (macro, checksum `0x9517`):** `via-fpb-ebabf5f4-dirty-20261231-103716.bin`, SHA-256 `05da4f38b589cb49cf3c7117f64dea1ae03197acb9cfea6cbd50708897b2d6c3`. Sisa flash 20.704 byte, sisa RAM 1.344 byte. Aset layar tidak berubah, jadi langkah 1 di urutan pasang dilewati dan nama file serta checksum di langkah 3 diganti dengan yang ini.
- **Sebelumnya (GIF sebagai layar utama dan layar upload, checksum `0xa94b`):** `via-fpb-ebabf5f4-dirty-20261230-144332.bin`, SHA-256 `80ceee19103db32f7f471ec8ccecde652abf652703e7b2e2e4580ef7364dd4b4`. Sisa flash 23.092 byte, sisa RAM 1.456 byte. Aset layar tidak berubah, jadi langkah 1 di urutan pasang dilewati dan nama file serta checksum di langkah 3 diganti dengan yang ini.
- **Sebelumnya (Show GIF, checksum `0x9b9f`):** `via-fpb-ebabf5f4-dirty-20261230-134540.bin`, SHA-256 `4125802d95db865d3e0bcde3b36ffb7c4c1fab183a5d538474dd2712c3480fd5`. Sisa flash 25.404 byte, sisa RAM 1.472 byte. Aset layar tidak berubah, jadi langkah 1 di urutan pasang dilewati dan nama file serta checksum di langkah 3 diganti dengan yang ini.
- **Versi sebelumnya (ingatan isi baterai, checksum `0x696b`):** `via-fpb-ebabf5f4-dirty-20261230-121306.bin`, SHA-256 `69feb3bf596250ec421579809cc19e22b173459e32bd925978c4bcd563e00a6d`. Sisa flash 27.608 byte, sisa RAM 1.496 byte. Aset layar tidak berubah, jadi langkah 1 di urutan pasang dilewati dan nama file serta checksum di langkah 3 diganti dengan yang ini.
- **Versi sebelumnya (tanpa menu baru, checksum `0x1927`):** `via-fpb-ebabf5f4-dirty-20261229-223822.bin`, SHA-256 `4ab94be4563398a26f6a0a957f1d11fee5a1857cf4033b2750d3843467baf3c2`.
- **Versi sebelumnya (menu baru dan judul lewat dongle, checksum `0x7a9e`):** `via-fpb-ebabf5f4-dirty-20261230-082756.bin`, SHA-256 `0e93a20fe17126687b636586e7b801f4b2da52cb0520aeb77d049926a6bacf84`. Sisa flash 28.048 byte, sisa RAM 1.504 byte.
- **Versi sebelumnya (menu baru, checksum `0x3d00`):** `via-fpb-ebabf5f4-dirty-20261230-072742.bin`, SHA-256 `c44259909c53605d39fe704979c69913cabab6b0a4947876be1e50c9876db996`. Sisa flash 28.076 byte, sisa RAM 1.504 byte. Aset layar tidak berubah, jadi langkah 1 di urutan pasang dilewati dan hanya firmware yang ditulis (ganti nama file di langkah 3).

## Cara kerja

- Layar dibagi menjadi kotak tetap. Setiap kali ada perubahan, hanya kotak yang berbeda yang digambar, satu per putaran, supaya pembacaan tombol tidak terganggu.
- Kalau aset tema tidak ada, tampilan Jackrabbit yang lama dipakai. Halaman Fn+D tidak diubah.
- Tidak tampil lagi di layar utama: lampu mode daya, sisa jam baterai, tulisan "Low"/"USB"/"No Batt", Scroll Lock.
- Disetujui pemilik: persen kosong kalau isi baterai belum terbaca; jam bergeser 5 px ke tengah tanpa AM/PM; AM/PM di kanan jam besar; ikon terputus juga muncul kalau mode nirkabel tidak sedang mencoba tersambung.

## Ingatan isi baterai

Pindah dari nirkabel ke posisi kabel menyalakan ulang keyboard, dan Jackrabbit hanya menyimpan isi baterai di atas 90%. Perubahan di `battery.c`:

- Isi baterai disimpan tiap 2,5% (dibulatkan ke bawah), saat dipakai dan saat diisi. Sekitar 40 tulisan sekali pakai habis dan 40 sekali isi penuh. Tiap tulisan membuat lampu berkedip beberapa milidetik, paling sering sekitar 11 menit sekali saat diisi.
- Kalau keyboard menyala sudah dalam keadaan diisi, hitungannya diteruskan dari simpanan itu, di layar keyboard dan di web app (web app tidak perlu diubah).
- Simpanan ditolak kalau jauh di atas batas dari tegangan, dan dibuang kalau hitungannya terbukti salah. Tampilannya lalu seperti sebelumnya: persen kosong. Baterai yang terbaca kosong mulai dari 0.
- Dicabut sebelum satu menit: isinya dibaca lagi dari tegangan.
- Memasang firmware menghapus simpanan. Persen pertama muncul setelah keyboard sempat dipakai dengan baterai atau terisi penuh.
- Angkanya tetap perkiraan. Kecepatan mengisi mengikuti rekaman Jackrabbit, belum dibandingkan dengan keyboard pemilik.

Di rakitan yang sama, bawaan empat tombol kanan dan kenop sisi Mac disamakan dengan perbaikan dari web app. 30 Desember 2026: semua tombol dan kenop di keyboard pemilik sama persis dengan bawaan baru ini.

## Menu konfigurasi

Desain pemilik, 13 baris, 4 per halaman: Show GIF, Lighting, Screen, Connection | Power, Indicators, Clock, Battery | Profiles, Music, Reset, Diagnostics | Exit. Help ada di dalam Diagnostics.

- Digambar prosesor dari huruf dan ikon di flash firmware, maksimal 512 byte per putaran. Tidak memakai memori layar.
- Halaman yang desainnya tidak dibuat pemilik (konfirmasi, pairing, info, bantuan) memakai gaya layar pengatur nilai.
- Battery: Percent atau Icon only. Pilihan lama Hours/Both dianggap Percent.
- Music: Elapsed, Remaining, Off. Music+clock (Fn+M, web app) dianggap Off karena hasilnya sama di layar utama.
- Clock: Off tidak ditawarkan di menu, tapi Fn+C dan web app masih bisa; klik Format mengembalikan jam.
- Setelan Font tidak ada lagi di menu dan disembunyikan di web app.

## Show GIF

- Ada tiga layar: jam, GIF, dan Configuration. `Fn`+kenop berpindah berurutan, lalu kembali ke jam. Tanpa GIF tersimpan, jam langsung ke Configuration.
- Jam atau GIF yang didiamkan 5 detik setelah dipilih menjadi layar utama. Configuration yang didiamkan kembali ke layar utama itu; yang ditutup sendiri (`Fn`+kenop atau Exit) kembali ke jam. Layar utama dan GIF pilihan diingat setelah dimatikan (bit 4-6 di bita mode daya).
- Selama GIF tampil, kenop tetap mengatur volume dan mute. Teks status (koneksi, Caps Lock, lagu) tidak tampil di atas GIF.
- Show GIF, baris paling atas di menu, berisi daftar GIF yang tersimpan (GIF 1 sampai GIF 3), dengan centang di yang terakhir dipakai. Memilih satu langsung menampilkannya.
- Layar mati menurut mode daya, sama seperti jam; GIF berhenti di tempat dan lanjut saat layar menyala. Di Lights out, layar menyala 4 detik setelah berpindah. Saat baterai masuk cadangan terakhir, GIF minggir supaya "Charge now" terlihat, lalu kembali.
- Belum ada GIF: judul menu menjadi "No GIF yet". Memori sedang ditulis: "Busy, try again". GIF yang tampil berhenti selama web app menulis, lalu kembali.
- Selama web app mengirim gambar, layar menampilkan "Downloading..." dengan persen, bar, dan GIF keberapa; sesudahnya "Saved" sebentar. Hurufnya ada di firmware, jadi layar ini tidak membaca memori yang sedang ditulis.
- Format dan perintahnya di [docs/JACKRABBIT.md](../../docs/JACKRABBIT.md). Menulis dan mencocokkan memori sekarang 32 sampai 256 byte sekali jalan, bukan satu per satu.

## Macro

- Sampai 16 macro, dibuat di web app, disimpan di memori layar, dan jalan di komputer mana pun lewat kabel, dongle, atau Bluetooth. Format dan aturannya di [docs/JACKRABBIT.md](../../docs/JACKRABBIT.md).
- Layar menampilkan "Macro on", "Macro off", atau "No macro". Keyboard tidak tidur selama macro jalan; pengulangan berhenti saat baterai masuk cadangan terakhir.
- Dua kesalahan ditemukan lewat simulasi dan sudah dibetulkan: GIF di layar utama membuat penyimpanan ditolak, dan `Esc` tidak membatalkan macro yang sedang antre.

## Tanggal

Tanggal adalah pilihan on/off (bawaan: on), tampil di bawah jam di semua format, dan tidak pernah sendirian. Diubah lewat menu keyboard (Clock, Show date) atau web app. Fn+C tidak lagi melewati "Date". Disimpan di bit 5-6 pengaturan jam; nomor pengaturan untuk web app: 16.

## Lagu

- Selama lagu main, jam dan tanggal diganti judul dan sisa waktu di bawahnya. Judul lebih dari 16 huruf bergeser 1 px tiap 40 ms, diam 2 detik di kedua ujung. Maksimal 48 huruf.
- Durasi tidak diketahui (siaran langsung): yang tampil waktu berjalan. Pilihan Music di menu tetap berlaku: Time, Left (bawaan sekarang), Music+clock dan Off menampilkan jam.
- Keyboard tidak tahu lagu sendiri. `node firmware/tools/send-assets/lagu.mjs` membacanya dari macOS dan mengirimnya lewat kabel. Berlaku untuk aplikasi yang muncul di "Now Playing" macOS. Yang sudah terbukti: YouTube Music di Safari. Spotify dan Apple Music belum dicoba.
- Program itu memakai MediaRemote, bagian macOS yang tidak didokumentasikan Apple, jadi pembaruan macOS bisa merusaknya. Huruf non-Latin tidak ada di layar dan dilewati.
- Dengan Jackrabbit 0.7.0 yang terpasang sekarang, program mengirim dua baris pendek ke tampilan lama. Dites 29 Desember 2026 ke keyboard asli dengan judul contoh: baris, waktu, dan hapus diterima; perintah judul utuh ditolak seperti seharusnya. Setelah itu lagu YouTube Music di Safari juga terkirim dan diterima keyboard. macOS cuma melaporkan satu media; media lain yang dijeda bisa merebutnya sebentar, jadi pengirim menahan lagu 5 detik.
- Perintah baru: `07 12 05 <mulai> <panjang> <maks. 27 huruf>`. Lewat dongle maksimal 21 huruf per potong, sisanya nol, dibungkus amplop `raw81` (lihat `dongle.mjs`).

## Tombol

- Caps Lock menjadi Caps Lock biasa, dan baris F sisi Mac menjadi fungsi media, langsung dari firmware.
- F5 = Dikte (`MAC_DICT`, consumer `0xCF`). F6 = Fokus (`MAC_FOCUS`, system `0x9B`), hanya lewat kabel. Keduanya terbukti jalan di macOS (30 Desember 2026).

## Urutan pasang (butuh izin baru dari pemilik)

Sudah dijalankan sekali persis seperti ini dan berhasil.

Persiapan: keyboard lain untuk mengetik, AK820 langsung ke Mac tanpa hub, switch `cable`, Mac dicolok charger, tab web app ditutup. Pengirim lagu sekarang menyala otomatis: matikan dulu dengan `launchctl bootout gui/$(id -u)/local.ak820.lagu`, dan nyalakan lagi sesudahnya dengan `zsh firmware/tools/send-assets/otomatis.sh pasang`.

1. Paket gambar: `cd firmware/tools/send-assets && node send.mjs --theme --write`. Harus berakhir `written and verified 0xe0c25f0e`. Firmware sekarang tetap jalan dengannya. Matikan total sesudahnya (cabut USB 10 detik).
2. Masuk mode instalasi: tekan `Fn`+`Esc`. ID USB harus menjadi `0C45:7140`. Cek tanpa menulis: `./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --info`.
3. **Menghapus lalu menulis firmware. Kabel tidak boleh dicabut:** `./firmware/tools/sonixflasher-3.1.0/sonixflasher --vid-pid 0c45/7140 --file firmware/build/out/via-fpb-ebabf5f4-dirty-20261229-223822.bin`. Checksum yang benar: `0x1927`.
4. Matikan total, lalu setel jam dan kembalikan pengaturan lama: `cadangan.mjs` sebelum langkah 1, `pulihkan.mjs` sesudahnya (keduanya di `firmware/tools/send-assets/`).

Kalau gagal di langkah 3: jangan cabut, ulangi perintah yang sama. Kembali ke Jackrabbit resmi: langkah 2, lalu langkah 3 dengan `firmware/jackrabbit-0.7.0/ak820pro-via-fpb.bin` (checksum `0x46be`). Aset tema boleh dibiarkan.
