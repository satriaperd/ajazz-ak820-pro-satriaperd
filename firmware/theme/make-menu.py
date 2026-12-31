"""Makes menu_theme_assets.h, the letters and icons of the keyboard's own menu. Doesn't touch the keyboard.

    python3 make-menu.py <folder with the static GeistMono fonts> <RobotoCondensed-VariableFont_wght.ttf>

They are part of the firmware (about 10 KB), so the menu also works while the screen's memory is being written.
Only brightness is stored; the firmware adds the colour. The icons are cut out of the menu designs in assets/menu.
"""
import pathlib, sys
from PIL import Image, ImageDraw, ImageFont
here = pathlib.Path(__file__).resolve().parent; A = here / "assets"
RES = here.parent / "build/qmk_firmware-ak820pro/keyboards/a_jazz/ak820pro/graphics/res"
K = 16                                             # letters are drawn this many times larger, then shrunk
geist = lambda w, s: ImageFont.truetype(f"{sys.argv[1]}/GeistMono-{w}.ttf", s)
def roboto(s, w):
    f = ImageFont.truetype(sys.argv[2], s); f.set_variation_by_axes([w]); return f
H, BASE = 12, 9                                    # a menu letter's box: 12 rows, baseline on row 9
g10, r10, g24 = geist("Regular", 10), roboto(10 * K, 400), geist("Regular", 24 * K)
def crisp(f, c, w): im = Image.new("L", (w, H)); ImageDraw.Draw(im).text((0, BASE), c, font=f, fill=255, anchor="ls"); return im
def smooth(f, c, w, h, base, x=0):
    im = Image.new("L", (w * K, h * K)); ImageDraw.Draw(im).text((x * K, base * K), c, font=f, fill=255, anchor="ls"); return im.resize((w, h), Image.BOX)
def nib(im):                                       # 4 bits per pixel, every row starts on a new byte
    p, (w, h), out = im.load(), im.size, []
    for y in range(h):
        v = [round(p[x, y] / 17) for x in range(w)] + [0] * (w % 2)
        out += [v[i] << 4 | v[i + 1] for i in range(0, len(v), 2)]
    return out
# Icons: 12x12 cut-outs of the designs. (file, x, y, the colour they have there)
W60, OR, RD, WH = (153,) * 3, (255, 186, 58), (249, 142, 142), (255,) * 3
RD60 = tuple(round(v * .6) for v in RD)
ICONS = dict(LIGHTING=("lighting-1", 5, 5, WH), SCREEN=("config-1", 5, 49, W60), POWER=("Power", 5, 5, WH), INDICATORS=("Indicators", 5, 5, WH),
    CLOCK=("Clock", 5, 5, WH), BATTERY=("config-2", 5, 49, W60), PROFILES=("config-2", 5, 71, W60), MUSIC=("config-2", 5, 93, W60),
    RESET=("config-3", 5, 27, OR), DIAG=("config-3", 5, 49, W60), HELP=("config-3", 5, 71, W60), EXIT=("config-3", 5, 93, RD60),
    CONNECTION=("Connection-1", 5, 5, WH), BACK=("Connection-2", 5, 27, W60), NEXT=("config-1", 111, 93, W60),
    ALWAYS=("Power", 5, 49, W60), BALANCED=("Power", 5, 71, W60), SAVER=("Power", 5, 93, W60), OUT=("Power-1", 5, 27, OR),
    CHECK=("Power", 111, 71, OR), FAILED=("Connection-2", 5, 71, RD), BOX_ON=("Clock", 111, 71, OR))
def icon(f, x, y, col):
    im = Image.open(A / "menu" / f"{f}.png").convert("RGB").crop((x, y, x + 12, y + 12)); out = Image.new("L", (12, 12))
    bg = Image.open(A / "menu" / f"{f}.png").convert("RGB").getpixel((60, y))   # the row's background: black, or orange at 10%
    n = max(range(3), key=lambda i: abs(col[i] - bg[i]))
    for j in range(12):
        for i in range(12): out.putpixel((i, j), max(0, min(255, round((im.getpixel((i, j))[n] - bg[n]) * 255 / (col[n] - bg[n])))))
    return out
icons = {n: icon(*a) for n, a in ICONS.items()}
box = Image.new("L", (12, 12)); d = ImageDraw.Draw(box); d.rectangle((1, 0, 10, 9), outline=255); [box.putpixel(p, 90) for p in ((1, 0), (10, 0), (1, 9), (10, 9))]
icons["GIF"] = Image.open(A / "menu/show-gif.png").convert("RGBA").getchannel("A")   # already 12x12, its shape is in the transparency
icons["BOX_OFF"] = box                             # the empty box: the same shape without the filling
chars = [chr(c) for c in range(32, 127)]; big = "0123456789%+"
rw = [max(1, round(r10.getlength(c) / K)) for c in chars]
fonts = {"geist": [crisp(g10, c, 6) for c in chars], "roboto": [smooth(r10, c, w, H, BASE) for c, w in zip(chars, rw)], "big": [smooth(g24, c, 15, 19, 18, .3) for c in big]}
def corner(r, hole):                               # how much of each pixel a bar's top left corner covers, 4x4
    im = Image.new("L", (8 * K, 8 * K)); d = ImageDraw.Draw(im); d.ellipse((0, 0, 8 * K - 1, 8 * K - 1), fill=255)
    if hole: d.ellipse((K, K, 7 * K - 1, 7 * K - 1), fill=0)
    return [round(v / 17) for v in im.resize((8, 8), Image.BOX).crop((0, 0, 4, 4)).getdata()]
arr = lambda v: "{" + ", ".join(map(str, v)) + "}"
off, data = [], []
for g in fonts["roboto"]: off.append(len(data)); data += nib(g)
L = ["// Made by firmware/theme/make-menu.py. Don't edit by hand.", "// Letters and icons of the menu: 4 bits per pixel, every row starts on a new byte.", "#pragma once", "#include <stdint.h>",
     f"enum {{ MF_H = {H}, MF_GEIST_W = 6, MF_BIG_W = 15, MF_BIG_H = 19, MI_ICON = 12 }};",
     "enum { MIC_NONE, " + ", ".join(f"MIC_{n}" for n in icons) + ", MIC_N };",
     f'static const char mf_big_chars[] = "{big}";']
def table(name, rows): L.append(f"static const uint8_t {name}[{len(rows)}][{len(rows[0])}] = {{"); L.extend("    " + arr(r) + "," for r in rows); L.append("};")
table("mf_geist", [nib(g) for g in fonts["geist"]]); table("mf_big", [nib(g) for g in fonts["big"]]); table("mf_icon", [nib(i) for i in icons.values()])
L += [f"static const uint8_t mf_roboto_w[{len(rw)}] = {arr(rw)};", f"static const uint16_t mf_roboto_off[{len(off)}] = {arr(off)};", f"static const uint8_t mf_roboto[{len(data)}] = {arr(data)};",
      f"static const uint8_t mf_bar_fill[16] = {arr(corner(4, 0))};   /* a bar's top left corner, 0-15 */", f"static const uint8_t mf_bar_ring[16] = {arr(corner(4, 1))};"]
(RES / "menu_theme_assets.h").write_text("\n".join(L) + "\n")
n = 95 * 36 + len(data) + 95 * 3 + len(big) * 8 * 19 + len(icons) * 72 + 32
print("bytes of flash:", n, "icons:", len(icons))
z, rows = 6, [list(icons.values()), fonts["geist"][1:60], fonts["geist"][60:], fonts["roboto"][1:60], fonts["roboto"][60:], fonts["big"]]
prev = Image.new("L", (440, 22 * len(rows)), 40)
for r, row in enumerate(rows):
    x = 2
    for g in row: prev.paste(g, (x, 2 + r * 22)); x += g.width + 1
prev.resize((prev.width * 3, prev.height * 3), 0).save(here / "preview-menu.png")
