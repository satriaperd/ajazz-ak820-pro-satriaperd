#!/bin/zsh
# Starts the song sender (song.mjs) by itself at every login to the Mac.
#   zsh autostart.sh install   copy the program to Application Support, start it now and at every login
#   zsh autostart.sh remove    stop it and delete the copy
#   zsh autostart.sh status
# After a change to song.mjs, song-packets.mjs, dongle.mjs or song-macos.js, run "install" again.
set -eu
here=${0:A:h}
name=local.ak820.song
app="$HOME/Library/Application Support/AK820 Song"
plist="$HOME/Library/LaunchAgents/$name.plist"
log="$HOME/Library/Logs/AK820 Song.log"
job="gui/$(id -u)/$name"

stop() {   # stop <job>
  launchctl print "$1" >/dev/null 2>&1 || return 0
  launchctl bootout "$1" || true
  for i in {1..50}; do launchctl print "$1" >/dev/null 2>&1 || return 0; sleep 0.1; done
  echo "The running program has not stopped." >&2; return 1
}
# Before version 1.0.0 the sender had an Indonesian name. It has to go, or two senders would talk to the keyboard at once.
remove_old() {
  stop "gui/$(id -u)/local.ak820.lagu"
  rm -f "$HOME/Library/LaunchAgents/local.ak820.lagu.plist" "$HOME/Library/Logs/AK820 Lagu.log"
  rm -rf "$HOME/Library/Application Support/AK820 Lagu"
}

case ${1:-} in
  install)
    # Homebrew's path stays the same when Node is updated.
    node=""
    for n in /opt/homebrew/bin/node /usr/local/bin/node; do [[ -x $n ]] && { node=$n; break; }; done
    [[ -n $node ]] || { echo "Node was not found." >&2; exit 1; }
    stop "$job"; remove_old
    mkdir -p "$app/node_modules" "${plist:h}" "${log:h}"
    cp "$here"/{song.mjs,song-packets.mjs,dongle.mjs,song-macos.js,package.json} "$app/"
    for m in node-hid pkg-prebuilds; do ditto "$here/node_modules/$m" "$app/node_modules/$m"; done
    cat > "$plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$name</string>
  <key>ProgramArguments</key><array><string>$node</string><string>$app/song.mjs</string></array>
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
    echo "Installed and running." ;;
  remove)
    stop "$job"; remove_old
    rm -f "$plist" "$log"
    rm -rf "$HOME/Library/Application Support/AK820 Song"
    echo "Removed." ;;
  status)
    if launchctl print "$job" 2>/dev/null | grep -E '^\s(state|pid|runs|last exit code) ='; then tail -3 "$log"; else echo "Not installed."; fi ;;
  *) echo "usage: zsh autostart.sh install | remove | status" >&2; exit 2 ;;
esac
