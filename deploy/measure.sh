#!/bin/bash
# sudo measure.sh — restart the kiosk with a local debug port, measure 60 s, restore.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Needs sudo." >&2; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
d=/etc/systemd/system/openstar-kiosk.service.d
restore() { rm -rf "$d"; systemctl daemon-reload; systemctl restart openstar-kiosk; }
trap restore EXIT
mkdir -p "$d"
printf '[Service]\nEnvironment=OPENSTAR_EXTRA_FLAGS=--remote-debugging-port=9222\n' > "$d/measure.conf"
systemctl daemon-reload
systemctl restart openstar-kiosk
sleep 20
node "$here/measure-fps.mjs"
ps -u openstar -o %cpu=,rss= | awk '{c+=$1; r+=$2} END {printf "kiosk CPU %.0f%% of one core, RSS sum %.0f MB (shared memory counted twice)\n", c, r/1024}'
