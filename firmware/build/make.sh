#!/bin/zsh
# Builds the firmware for keyboards with the "fpb" screen, and puts it in firmware/build/out. Doesn't touch the keyboard.
# QMK can't be built in a folder with a space in its name, so this works in a temporary copy (macOS, APFS).
# firmware/README.md says how to get the source and the compiler.
set -euo pipefail
here="${0:A:h}"
work="$(mktemp -d "${TMPDIR:-/tmp}/ak820-build.XXXXXX")"
[[ "$work" != *" "* ]] || { echo "The temporary folder has a space in its name: $work" >&2; exit 1; }
trap 'rm -rf "${work:?}"' EXIT
for x in qmk_firmware-ak820pro xpack-arm-none-eabi-gcc-13.3.1-1.1 scripts build.sh env.sh deps.lock; do cp -cR "$here/$x" "$work/"; done
mkdir -p "$here/out"
export PATH="$here/venv/bin:$PATH" MAKEFLAGS=-j8
(cd "$work" && zsh ./build.sh fpb) > "$here/out/build.log" 2>&1 || { tail -40 "$here/out/build.log"; echo "FAILED" >&2; exit 1; }
cp "$work"/ak820pro-builds/out/* "$here/out/"
grep -aE '^(RAM:|flash: the image)' "$here/out/build.log"
ls -t "$here/out"/*.bin | head -1
