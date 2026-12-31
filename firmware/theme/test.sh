#!/bin/zsh
# Tests our part of the firmware on this computer, without a keyboard: its real C code is compiled with a made-up
# screen, memory chip and radio around it. Needs the source in firmware/build. Doesn't touch the keyboard.
#   zsh firmware/theme/test.sh   (about a minute; also redraws result-home.png and result-menu.png)
set -euo pipefail
here="${0:A:h}"; kb="$here/../build/qmk_firmware-ak820pro/keyboards/a_jazz/ak820pro"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/ak820-theme.XXXXXX")"; trap 'rm -rf "${tmp:?}"' EXIT
echo "#include <stdint.h>
uint32_t timer_read32(void);" > "$tmp/timer.h"
cc -I"$tmp" -std=gnu11 -O1 -g -Wall -Wextra -fsanitize=address,undefined -I"$kb" -I"$kb/graphics" "$here/simulate-home.c" "$kb/graphics/theme.c" -o "$tmp/sim"
# Parts that don't need each other run at the same time, each with a folder and a log of its own.
parts=()
start() { local n=$1; shift; mkdir -p "$tmp/$n"; cp "$tmp/timer.h" "$tmp/$n/"; ( "$@" ) > "$tmp/$n.log" 2>&1 & parts+=("$n:$!") }
start settings python3 "$here/test_settings.py" "$kb" "$tmp/settings"
start dongle node "$here/test_dongle.mjs" "$kb" "$tmp/dongle"
start gif node "$here/test_gif.mjs" "$kb" "$tmp/gif"
start led node "$here/test_led.mjs" "$kb" "$tmp/led"
start battery zsh "$here/test-battery.sh"
cc -std=gnu11 -O2 -g -Wall -Wextra -Wno-misleading-indentation -DMENU_HOST_TEST -fsanitize=address,undefined -fno-sanitize-recover=all -I"$kb" -I"$kb/menu" -I"$kb/graphics" "$here/simulate-menu.c" "$kb"/menu/{menu,menu_slots,menu_edit,profiles}.c -o "$tmp/menu"
# The menu takes random input from four different starting numbers.
jobs=(); for s in 1 2 3 4; do mkdir -p "$tmp/menu$s"; "$tmp/menu" "$tmp/menu$s" $s 25000 & jobs+=($!); done
for j in $jobs; do wait $j; done
# The home screen, and then both sheets of sample pictures.
mkdir -p "$tmp/out"; "$tmp/sim" "$here/flash_assets-theme.bin" "$tmp/out"
python3 - "$tmp/out" "$here" "$tmp/menu1" <<'P'
import glob, sys
from PIL import Image
fs = sorted(glob.glob(sys.argv[1] + "/[0-9]*.ppm")); k, g = 3, 18; s = 128 * k + g
out = Image.new("RGB", (3 * s + g, 3 * s + g), (70, 70, 70))
for i, f in enumerate(fs): out.paste(Image.open(f).resize((128 * k,) * 2, Image.NEAREST), (g + i % 3 * s, g + i // 3 * s))
out.save(sys.argv[2] + "/result-home.png")
fs = sorted(glob.glob(sys.argv[3] + "/[0-9]*.ppm")); k, g, c = 2, 12, 9; s = 128 * k + g
out = Image.new("RGB", (c * s + g, -(-len(fs) // c) * s + g), (70, 70, 70))
for i, f in enumerate(fs): out.paste(Image.open(f).resize((128 * k,) * 2, Image.NEAREST), (g + i % c * s, g + i // c * s))
out.save(sys.argv[2] + "/result-menu.png")
P
# Shows every log and fails if one part did.
failed=0
for b in $parts; do wait ${b##*:} || { failed=1; echo "FAILED: ${b%%:*}"; }; cat "$tmp/${b%%:*}.log"; done
exit $failed
