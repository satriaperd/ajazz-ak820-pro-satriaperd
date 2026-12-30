#!/bin/zsh
# Pengirim lagu (lagu.mjs) menyala sendiri setiap login ke Mac.
#   zsh otomatis.sh pasang   salin program ke Application Support, lalu nyalakan sekarang dan tiap login
#   zsh otomatis.sh lepas    matikan dan hapus salinannya
#   zsh otomatis.sh status
# Setelah lagu.mjs, lagu-paket.mjs, dongle.mjs, atau lagu-macos.js diubah, jalankan "pasang" lagi.
set -eu
here=${0:A:h}
name=local.ak820.lagu
app="$HOME/Library/Application Support/AK820 Lagu"
plist="$HOME/Library/LaunchAgents/$name.plist"
log="$HOME/Library/Logs/AK820 Lagu.log"
job="gui/$(id -u)/$name"

stop() {
  launchctl print "$job" >/dev/null 2>&1 || return 0
  launchctl bootout "$job" || true
  for i in {1..50}; do launchctl print "$job" >/dev/null 2>&1 || return 0; sleep 0.1; done
  echo "Program lama belum berhenti." >&2; return 1
}

case ${1:-} in
  pasang)
    # Jalur Homebrew tetap sama setelah Node diperbarui.
    node=""
    for n in /opt/homebrew/bin/node /usr/local/bin/node; do [[ -x $n ]] && { node=$n; break; }; done
    [[ -n $node ]] || { echo "Node tidak ditemukan." >&2; exit 1; }
    stop
    mkdir -p "$app/node_modules" "${plist:h}" "${log:h}"
    cp "$here"/{lagu.mjs,lagu-paket.mjs,dongle.mjs,lagu-macos.js,package.json} "$app/"
    for m in node-hid pkg-prebuilds; do ditto "$here/node_modules/$m" "$app/node_modules/$m"; done
    cat > "$plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$name</string>
  <key>ProgramArguments</key><array><string>$node</string><string>$app/lagu.mjs</string></array>
  <key>WorkingDirectory</key><string>$app</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$log</string>
  <key>StandardErrorPath</key><string>$log</string>
</dict></plist>
P
    plutil -lint -s "$plist"
    : > "$log"
    launchctl bootstrap "gui/$(id -u)" "$plist"
    echo "Terpasang dan menyala." ;;
  lepas)
    stop
    rm -f "$plist" "$log"
    rm -rf "$HOME/Library/Application Support/AK820 Lagu"
    echo "Dilepas." ;;
  status)
    if launchctl print "$job" 2>/dev/null | grep -E '^\s(state|pid|runs|last exit code) ='; then tail -3 "$log"; else echo "Tidak terpasang."; fi ;;
  *) echo "Pakai: zsh otomatis.sh pasang | lepas | status" >&2; exit 2 ;;
esac
