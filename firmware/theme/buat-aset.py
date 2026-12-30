# Membuat flash_assets-tema.bin (12 aset asli Jackrabbit + aset tema) dan theme_assets.h. Tidak menyentuh keyboard.
# python3 buat-aset.py <folder GeistMono static> <RobotoCondensed-VariableFont_wght.ttf>
import pathlib, struct, sys, zlib
from PIL import Image, ImageDraw, ImageFont
here = pathlib.Path(__file__).resolve().parent
GEIST, ROBOTO = pathlib.Path(sys.argv[1]), sys.argv[2]
KB = here.parent / "build/qmk_firmware-ak820pro/keyboards/a_jazz/ak820pro/graphics/res"
K = 16
def font(name, size, wght=None):
    f = ImageFont.truetype(str(name), size)
    if wght: f.set_variation_by_axes([wght])
    return f
geist = lambda w, s: font(GEIST / f"GeistMono-{w}.ttf", s)
def smooth(f16, text, w, h, x, base, anchor="ls"):       # seperti Figma: tanpa hinting
    im = Image.new("L", (w * K, h * K)); ImageDraw.Draw(im).text((x * K, base * K), text, font=f16, fill=255, anchor=anchor)
    return im.resize((w, h), Image.BOX)
def crisp(f, text, w, h, base, x=0):                       # huruf kecil: hinting supaya tajam
    im = Image.new("L", (w, h)); ImageDraw.Draw(im).text((x, base), text, font=f, fill=255, anchor="ls"); return im
def tint(im, o=1.0): return Image.merge("RGB", [im.point(lambda v: round(v * o))] * 3)
def icon(name):
    im = Image.open(here / "aset" / f"{name}.png").convert("RGBA"); assert im.size == (16, 16), name
    b = Image.new("RGBA", (16, 16), (0, 0, 0, 255)); b.alpha_composite(im); return b.convert("RGB")
def raw(im):
    return b"".join(struct.pack("<H", round(r * 31 / 255) << 11 | round(g * 63 / 255) << 5 | round(b * 31 / 255)) for r, g, b in im.getdata())
blank = lambda w, h: Image.new("RGB", (w, h))
levels = (0, 25, 50, 75, 100)
ICONS = ["mode_mac", "mode_win", "connection_wired", "connection_bt1", "connection_bt2", "connection_bt3", "connection_dongle",
         "connection_lost", "winlock", "FN_pressed", "capslock_on"] + [f"battery_{n}" for n in levels] + [f"battery_{n}_charge" for n in levels]
b20, b31, date, r10, s10 = geist("Bold", 20 * K), geist("Bold", 31 * K), font(ROBOTO, 10 * K, 400), geist("Regular", 10), geist("SemiBold", 10)
MONTHS = "January February March April May June July August September October November December".split()
mw = [round(date.getlength(m + " ") / K) for m in MONTHS]; MW = max(mw)
clock = "0123456789:"
fonts = [  # nama, lebar, tinggi, gambar; gambar ke-0 selalu kosong
    ("ICON", 16, 16, [icon(n) for n in ICONS]),
    ("CLOCK_S", 11, 17, [tint(smooth(b20, c, 11, 17, -0.0, 16)) for c in clock]),
    ("CLOCK_L", 18, 26, [tint(smooth(b31, c, 18, 26, 9, 24, "ms")) for c in clock]),
    ("STATUS", 6, 12, [tint(crisp(r10, chr(c), 6, 12, 9), .6) for c in range(33, 127)]),
    ("PCT", 6, 10, [tint(crisp(r10, c, 6, 10, 8)) for c in "0123456789%-:/"]),
    ("AMPM", 12, 8, [tint(crisp(s10, t, 12, 8, 8), o) for t in ("AM", "PM") for o in (.4, 1)]),
    ("DATE", 5, 12, [tint(smooth(date, c, 5, 12, 2.5, 9, "ms")) for c in "0123456789"] + [tint(smooth(date, ",", 5, 12, 0, 9))]),
    ("MONTH", MW, 12, [tint(smooth(date, m, MW, 12, MW - w, 9)) for m, w in zip(MONTHS, mw)]),
]
old = (here.parent / "jackrabbit-0.7.0/flash_assets.bin").read_bytes()
magic, ver, n = struct.unpack_from("<IBB", old); assert magic == 0x53414B41 and ver == 1 and n == 12, (magic, ver, n)
out = bytearray(old); first = 12; lines = []
for i, (name, w, h, tiles) in enumerate(fonts):
    tiles = [blank(w, h)] + tiles; assert all(t.size == (w, h) for t in tiles) and len(tiles) <= 95
    while len(out) % 256: out.append(0xFF)
    aid = first + i; at = 8 + aid * 16
    assert out[at:at + 16] in (b"\xff" * 16, b"\0" * 16), "indeks terisi"
    out[at:at + 16] = struct.pack("<H", aid) + len(out).to_bytes(3, "little") + bytes([1]) + struct.pack("<HH", w, h) + bytes([w, h, 32, len(tiles)]) + old[at + 14:at + 16]
    out += b"".join(raw(t) for t in tiles)
    lines.append(f"    THEME_{name + '_ID':<12} = {aid},  THEME_{name}_W = {w}, THEME_{name}_H = {h}, THEME_{name}_N = {len(tiles)},")
out[5] = first + len(fonts)
assert out[4096:len(old)] == old[4096:] and out[8:8 + 12 * 16] == old[8:8 + 12 * 16]
(here / "flash_assets-tema.bin").write_bytes(out)
enum = ",\n    ".join("TI_" + s.upper() for s in ["none"] + ICONS)
(KB / "theme_assets.h").write_text(f"""// Dibuat oleh firmware/theme/buat-aset.py. Jangan diedit manual.
#pragma once
enum {{
{chr(10).join(lines)}
}};
enum {{
    {enum},
}};
_Static_assert(TI_CAPSLOCK_ON + 11 == THEME_ICON_N, "the icon tiles are the enum's");
/* Each month's width with its space, px. The tile is right-aligned. */
#define THEME_MONTH_WIDTHS {{ {', '.join(map(str, mw))} }}
""")
# Judul lagu digambar firmware sendiri (bisa bergeser per piksel): 2 bit per piksel, satu baris huruf = satu angka 16 bit.
TW, TH, t12 = 7, 15, geist("SemiBold", 12)
rows = []
for c in range(33, 127):
    p = crisp(t12, chr(c), TW, TH, 11).load()
    rows.append("    {" + ", ".join(f"0x{sum(round(p[x, y] / 85) << 2 * (TW - 1 - x) for x in range(TW)):04X}" for y in range(TH)) + "},")
(KB / "theme_title_font.h").write_text(f"""// Dibuat oleh firmware/theme/buat-aset.py. Jangan diedit manual.
// Geist Mono SemiBold 12 px, '!' sampai '~', 2 bit per piksel.
#pragma once
#include <stdint.h>
#define TITLE_CELL_W {TW}
#define TITLE_CELL_H {TH}
static const uint16_t title_font[94][TITLE_CELL_H] = {{
{chr(10).join(rows)}
}};
""")
print("ukuran", len(old), "->", len(out), "crc32", hex(zlib.crc32(out))); print(*lines, sep="\n"); print("bulan", mw)
prev = Image.new("RGB", (128 * 6, 40 * len(fonts)), (60, 60, 60))
for r, (_, w, h, tiles) in enumerate(fonts):
    for c, t in enumerate(tiles[: 128 * 6 // (w + 1)]): prev.paste(t, (c * (w + 1), r * 40))
prev.resize((prev.width * 2, prev.height * 2), Image.NEAREST).save(here / "pratinjau-aset.png")
