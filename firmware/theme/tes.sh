#!/bin/zsh
# Tes tampilan tema di komputer. Tidak menyentuh keyboard.
set -euo pipefail
here="${0:A:h}"; kb="$here/../build/qmk_firmware-ak820pro/keyboards/a_jazz/ak820pro"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/ak820-tema.XXXXXX")"; trap 'rm -rf "${tmp:?}"' EXIT
echo "#include <stdint.h>
uint32_t timer_read32(void);" > "$tmp/timer.h"
cc -I"$tmp" -std=gnu11 -O1 -g -Wall -Wextra -fsanitize=address,undefined -I"$kb" -I"$kb/graphics" "$here/simulasi.c" "$kb/graphics/theme.c" -o "$tmp/sim"
# Bagian yang tidak saling bergantung berjalan bersamaan, masing-masing dengan folder dan catatannya sendiri.
bagian=()
mulai() { local n=$1; shift; mkdir -p "$tmp/$n"; cp "$tmp/timer.h" "$tmp/$n/"; ( "$@" ) > "$tmp/$n.log" 2>&1 & bagian+=("$n:$!") }
mulai pengaturan python3 "$here/tes_pengaturan.py" "$kb" "$tmp/pengaturan"
mulai dongle node "$here/tes_dongle.mjs" "$kb" "$tmp/dongle"
mulai gif node "$here/tes_gif.mjs" "$kb" "$tmp/gif"
mulai led node "$here/tes_led.mjs" "$kb" "$tmp/led"
mulai baterai zsh "$here/tes-baterai.sh"
cc -std=gnu11 -O2 -g -Wall -Wextra -Wno-misleading-indentation -DMENU_HOST_TEST -fsanitize=address,undefined -fno-sanitize-recover=all -I"$kb" -I"$kb/menu" -I"$kb/graphics" "$here/simulasi-menu.c" "$kb"/menu/{menu,menu_slots,menu_edit,profiles}.c -o "$tmp/menu"
jobs=(); for s in 1 2 3 4; do mkdir -p "$tmp/menu$s"; "$tmp/menu" "$tmp/menu$s" $s 25000 & jobs+=($!); done
for j in $jobs; do wait $j; done
mkdir -p "$tmp/out"; "$tmp/sim" "$here/flash_assets-tema.bin" "$tmp/out"
python3 - "$tmp/out" "$here" "$tmp/menu1" <<'P'
import glob, sys
from PIL import Image
fs = sorted(glob.glob(sys.argv[1] + "/[0-9]*.ppm")); k, g = 3, 18; s = 128 * k + g
out = Image.new("RGB", (3 * s + g, 3 * s + g), (70, 70, 70))
for i, f in enumerate(fs): out.paste(Image.open(f).resize((128 * k,) * 2, Image.NEAREST), (g + i % 3 * s, g + i // 3 * s))
out.save(sys.argv[2] + "/hasil-simulasi.png")
fs = sorted(glob.glob(sys.argv[3] + "/[0-9]*.ppm")); k, g, c = 2, 12, 9; s = 128 * k + g
out = Image.new("RGB", (c * s + g, -(-len(fs) // c) * s + g), (70, 70, 70))
for i, f in enumerate(fs): out.paste(Image.open(f).resize((128 * k,) * 2, Image.NEAREST), (g + i % c * s, g + i // c * s))
out.save(sys.argv[2] + "/hasil-menu.png")
P
gagal=0
for b in $bagian; do wait ${b##*:} || { gagal=1; echo "GAGAL: ${b%%:*}"; }; cat "$tmp/${b%%:*}.log"; done
exit $gagal
