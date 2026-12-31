"""Makes src/ui/home/tiles.png and tiles.ts, the letters and icons the web app draws its home screen preview with.

    python3 firmware/theme/make-web.py

They come from flash_assets-theme.bin, the very file the keyboard uses, so run this again after make-assets.py.
Doesn't touch the keyboard.
"""
import pathlib, re, struct
from PIL import Image
here = pathlib.Path(__file__).resolve().parent
res = here.parent / "build/qmk_firmware-ak820pro/keyboards/a_jazz/ak820pro/graphics/res"
out = here.parent.parent / "src/ui/home"
data = (here / "flash_assets-theme.bin").read_bytes()
FONTS = {"icon": 12, "clockS": 13, "clockL": 14, "percent": 16, "ampm": 17, "date": 18, "month": 19}
rows, info, y = [], {}, 0
for name, aid in FONTS.items():
    i, a0, a1, a2, fmt, _, _, w, h, first, n = struct.unpack_from("<H3BBHHBBBB", data, 8 + aid * 16)
    assert i == aid and fmt == 1 and first == 32, name
    at = a0 | a1 << 8 | a2 << 16
    im = Image.new("RGB", (w * n, h))
    for t in range(n):
        px = struct.unpack_from(f"<{w * h}H", data, at + t * w * h * 2)
        tile = Image.new("RGB", (w, h))
        tile.putdata([((p >> 11) * 255 // 31, (p >> 5 & 63) * 255 // 63, (p & 31) * 255 // 31) for p in px])
        im.paste(tile, (t * w, 0))
    rows.append(im); info[name] = (y, w, h); y += h
# The song title: 2 bits per pixel, from '!' to '~'.
src = (res / "theme_title_font.h").read_text()
glyphs = [[int(v, 16) for v in re.findall(r"0x([0-9A-F]{4})", line)] for line in src.splitlines() if line.startswith("    {0x")]
assert len(glyphs) == 94 and all(len(g) == 15 for g in glyphs)
im = Image.new("RGB", (7 * 95, 15))
for t, g in enumerate(glyphs):
    for r, bits in enumerate(g):
        for c in range(7):
            v = (bits >> 2 * (6 - c) & 3) * 85
            im.putpixel(((t + 1) * 7 + c, r), (v, v, v))
rows.append(im); info["title"] = (y, 7, 15); y += 15
atlas = Image.new("RGB", (max(r.width for r in rows), y))
for r, (top, _, _) in zip(rows, info.values()): atlas.paste(r, (0, top))
out.mkdir(exist_ok=True)
atlas.save(out / "tiles.png", optimize=True)
widths = re.search(r"THEME_MONTH_WIDTHS \{ (.+?) \}", (res / "theme_assets.h").read_text())[1]
lines = "\n".join(f"  {k}: {{ y: {t}, w: {w}, h: {h} }}," for k, (t, w, h) in info.items())
(out / "tiles.ts").write_text(f"""/** Made by firmware/theme/make-web.py. Don't edit by hand. */
export const FONTS = {{
{lines}
}} as const;
/** Width of each month's name with the space after it. The tile is right-aligned. */
export const MONTH_WIDTHS = [{widths}] as const;
""")
print(atlas.size, (out / "tiles.png").stat().st_size, "bytes")
