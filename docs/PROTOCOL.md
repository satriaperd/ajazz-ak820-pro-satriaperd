# Catatan protokol AK820 Pro

Unit yang diuji: USB `0C45:8009`, produk `AK820`, `bcdDevice` 1.14.

## Interface

| Usage page | Report | Fungsi |
|---|---|---|
| `0xFF13` | feature report 64 byte, ID 0 | perintah |
| `0xFF68` | output 4096 byte, input 64 byte, ID 0 | data layar |

Keyboard dengan usage page `0xFF67` memakai protokol lain dan ditolak oleh aplikasi.

## Perintah

Format: `04 <perintah> <sub>`, nilai little-endian di byte 8–9. Tunggu 35 ms sebelum mengirim, 50 ms sebelum membaca balasan. Diterima kalau byte 3 balasan bernilai `01`.

| Perintah | Fungsi |
|---|---|
| `04 18` | mulai |
| `04 28` (nilai 1) | jam |
| `04 72 01` (nilai = jumlah blok) | layar, slot 1 |
| `04 13` (nilai 1) | lampu |
| `04 23` (nilai 9) | warna per tombol |
| `04 11` / `04 27` (nilai 9) | fungsi tombol: biasa / bersama Fn |
| `04 19`, lalu `04 15` (nilai = jumlah paket) | macro |
| `04 02` | simpan |
| `04 F0` | penutup untuk lampu dan tabel tombol |

### Jam: `18`, `28`, data, `02`

`00 01 5A <tahun-2000> <bulan> <tanggal> <jam> <menit> <detik> 00 <hari, Minggu=0>`, lalu `AA 55` di byte 62–63.

### Layar: `18`, `72`, blok 4096 byte, `02`

Setiap blok menunggu balasan `01 5A`. Jangan kirim `04 F0`; proyek lain melaporkan gambar jadi rusak.

Isi: header 256 byte (`[0]` jumlah frame, maksimal 140; `[1+i]` durasi dalam satuan 2 ms; sisanya `FF`), lalu frame 128×128 RGB565 little-endian, diisi `FF` sampai kelipatan 4096.

### Lampu: `18`, `13`, data, `02`, `F0`

`[0]` efek (0 mati, 1–19 efek bawaan, `80` warna per tombol), `[1..3]` RGB, `[8]` pelangi, `[9]` kecerahan 0–5, `[10]` kecepatan 0–5, `[11]` arah (0 kiri, 1 bawah, 2 atas, 3 kanan), `AA 55` di byte 14–15.

Sumber berbeda pendapat soal efek 1 (statis): dua proyek memakainya langsung, dua lainnya mengirim efek 7 dengan kecepatan 0. Aplikasi ini memakai efek 1.

### Tabel tombol: `18`, perintah, 576 byte, `02`, `F0`

144 slot × 4 byte, `AA 55` di dua byte terakhir. Nomor slot tiap tombol ada di `src/protocol/layout.ts`. Sembilan paket data dikirim tanpa membaca balasan.

- Warna: `<slot> R G B`. Sebelumnya efek harus diubah ke `80`.
- Fungsi: `00 00 00 00` bawaan, `02 <modifier> <usage> 00` tombol, `03 <lo> <hi> 00` media, `01 01 <1|2|4> 00` klik mouse, `01 03 <01|FF> 00` scroll, `06 <slot macro> <cara> <ulangan>` macro (cara: 0 sekali, 1 sebanyak ulangan, 2 sampai ditekan lagi, 3 selama ditahan), `05 03 00 00` mati.

Setiap pengiriman mengganti satu lapisan penuh, dan isinya tidak bisa dibaca kembali. Di lapisan Fn, keyboard mengabaikan Esc, Backspace, Home, `\`, Win, dan Delete.

Menurut proyek lain, balasan `04 02` memuat jumlah byte data di byte 4–5. Di unit ini nilainya 0 setelah sync jam, jadi 0 dianggap "tidak dilaporkan" dan aplikasi memberi tahu pengguna. Nilai lain yang tidak cocok dikirim ulang, maksimal 3 kali.

### Macro: `19`, `15`, data, `02`

Tanpa `04 18` dan `04 F0`, dengan jeda 30 ms sebelum dan sesudah data. Satu blok berisi semua macro untuk kedua lapisan, jadi selalu diganti seluruhnya. Kirim macro sebelum tabel tombol. Proyek lain melaporkan kiriman pertama kadang hilang, jadi kiriman yang tidak dilaporkan diulang sekali.

- Byte 0–399: 100 slot × 4 byte, posisi macro (little-endian) atau `FF FF FF FF` kalau kosong.
- Mulai byte 400, per macro: jumlah event (2 byte), 6 byte nol, lalu event 4 byte: `00 00 <usage> B0` tekan, `00 00 <usage> 30` lepas, `00 00 <1|2|4> 90` / `10` tombol mouse, `<ms lo> <ms hi> 00 50` jeda (minimal 10 ms).
- Total maksimal 3584 byte, diakhiri `AA 55`.

### Tema jam

Tidak ada perintah yang diketahui di firmware bawaan untuk mengganti tampilan jam. Perintah jam hanya mengirim waktu, dan perintah layar hanya mengganti gambar. Firmware QMK buatan komunitas bisa, tetapi itu mengganti firmware.

## Status pengujian di unit ini

- 2026-12-29: sync jam diterima di semua langkah (lewat node-hid).
- 2026-12-29: LED dikirim dari aplikasi lewat WebHID dan berhasil (laporan pemilik).
- Upload layar, fungsi tombol, dan macro: belum ada laporan pengujian di unit ini.

## Sumber

- [Spesifikasi TheJenos](https://gist.github.com/TheJenos/9d5116a1dd6896388b4fb6f5fbf66ce7)
- [gha-projects/ak820-mac](https://github.com/gha-projects/ak820-mac)
- [Twyx22/ak820-center](https://github.com/Twyx22/ak820-center)
- [wsclx/ak820pro-modder](https://github.com/wsclx/ak820pro-modder)
- [usharik/ak820-studio](https://github.com/usharik/ak820-studio) (juga sumber letak tombol)
- [Beattrey/ajazz-ak820-config](https://github.com/Beattrey/ajazz-ak820-config)
