"""Makes the pictures and letters our home screen needs. Doesn't touch the keyboard.

    python3 make-assets.py <folder with the static GeistMono fonts> <RobotoCondensed-VariableFont_wght.ttf>

Writes flash_assets-theme.bin (Jackrabbit's own assets with ours after them, for the screen's memory; send.mjs --theme
sends it), theme_assets.h (the numbers the firmware finds them by) and theme_title_font.h (the song title's letters,
which are part of the firmware). Run make-web.py afterwards, so the web app's preview uses the same pictures.

The file starts with an index: "AKAS", a version, the number of assets, then 16 bytes for each asset (id, address,
picture or font, size, and for fonts the first character and how many there are). Pixels are RGB565, low byte first.
"""
import pathlib, struct, sys, zlib
from PIL import Image, ImageDraw, ImageFont
here = pathlib.Path(__file__).resolve().parent
GEIST, ROBOTO = pathlib.Path(sys.argv[1]), sys.argv[2]
KB = here.parent / "build/qmk_firmware-ak820pro/keyboards/a_jazz/ak820pro/graphics/res"
K = 16         # letters are drawn this many times larger, then shrunk
BOOT_ID = 10   # ASSET_SONIXQMK in Jackrabbit's flash_assets.h: the picture of the first second and a half
def font(name, size, wght=None):
    f = ImageFont.truetype(str(name), size)
    if wght: f.set_variation_by_axes([wght])
    return f
geist = lambda w, s: font(GEIST / f"GeistMono-{w}.ttf", s)
def smooth(f16, text, w, h, x, base, anchor="ls"):       # like Figma: without hinting
    im = Image.new("L", (w * K, h * K)); ImageDraw.Draw(im).text((x * K, base * K), text, font=f16, fill=255, anchor=anchor)
    return im.resize((w, h), Image.BOX)
def crisp(f, text, w, h, base, x=0):                       # small letters: hinting keeps them sharp
    im = Image.new("L", (w, h)); ImageDraw.Draw(im).text((x, base), text, font=f, fill=255, anchor="ls"); return im
def tint(im, o=1.0): return Image.merge("RGB", [im.point(lambda v: round(v * o))] * 3)
def picture(name, side):                                   # see-through parts become black, like the screen
    im = Image.open(here / "assets" / f"{name}.png").convert("RGBA"); assert im.size == (side, side), name
    b = Image.new("RGBA", im.size, (0, 0, 0, 255)); b.alpha_composite(im); return b.convert("RGB")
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
fonts = [  # name, width, height, tiles; tile 0 is always blank
    ("ICON", 16, 16, [picture(n, 16) for n in ICONS]),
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
    assert out[at:at + 16] in (b"\xff" * 16, b"\0" * 16), "index entry already in use"
    out[at:at + 16] = struct.pack("<H", aid) + len(out).to_bytes(3, "little") + bytes([1]) + struct.pack("<HH", w, h) + bytes([w, h, 32, len(tiles)]) + old[at + 14:at + 16]
    out += b"".join(raw(t) for t in tiles)
    lines.append(f"    THEME_{name + '_ID':<12} = {aid},  THEME_{name}_W = {w}, THEME_{name}_H = {h}, THEME_{name}_N = {len(tiles)},")
out[5] = first + len(fonts)
assert out[4096:len(old)] == old[4096:] and out[8:8 + 12 * 16] == old[8:8 + 12 * 16]
# The picture shown while the keyboard starts takes the place of Jackrabbit's logo: same id, same size, nothing else moves.
aid, a0, a1, a2, fmt, w, h = struct.unpack_from("<H3BBHH", old, 8 + BOOT_ID * 16)
assert (aid, fmt, w, h) == (BOOT_ID, 0, 128, 128)
at, boot = a0 | a1 << 8 | a2 << 16, raw(picture("boot_img", 128))
out[at:at + len(boot)] = boot
(here / "flash_assets-theme.bin").write_bytes(out)
enum = ",\n    ".join("TI_" + s.upper() for s in ["none"] + ICONS)
(KB / "theme_assets.h").write_text(f"""// Made by firmware/theme/make-assets.py. Don't edit by hand.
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
# The firmware draws the song title itself, so it can scroll by single pixels: 2 bits per pixel, one 16-bit number per row.
TW, TH, t12 = 7, 15, geist("SemiBold", 12)
rows = []
for c in range(33, 127):
    p = crisp(t12, chr(c), TW, TH, 11).load()
    rows.append("    {" + ", ".join(f"0x{sum(round(p[x, y] / 85) << 2 * (TW - 1 - x) for x in range(TW)):04X}" for y in range(TH)) + "},")
(KB / "theme_title_font.h").write_text(f"""// Made by firmware/theme/make-assets.py. Don't edit by hand.
// Geist Mono SemiBold 12 px, '!' to '~', 2 bits per pixel.
#pragma once
#include <stdint.h>
#define TITLE_CELL_W {TW}
#define TITLE_CELL_H {TH}
static const uint16_t title_font[94][TITLE_CELL_H] = {{
{chr(10).join(rows)}
}};
""")
print("size", len(old), "->", len(out), "crc32", hex(zlib.crc32(out))); print(*lines, sep="\n"); print("months", mw)
prev = Image.new("RGB", (128 * 6, 40 * len(fonts)), (60, 60, 60))
for r, (_, w, h, tiles) in enumerate(fonts):
    for c, t in enumerate(tiles[: 128 * 6 // (w + 1)]): prev.paste(t, (c * (w + 1), r * 40))
prev.resize((prev.width * 2, prev.height * 2), Image.NEAREST).save(here / "preview-assets.png")
