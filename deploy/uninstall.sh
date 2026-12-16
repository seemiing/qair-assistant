#!/bin/bash
# Remove the Openstar kiosk. Without --apply it only prints the commands.
#   uninstall.sh                          preview
#   sudo uninstall.sh --apply             remove services, files and the openstar user
#   sudo uninstall.sh --apply --packages  also remove the packages install.sh added
# Backups in ~/openstar-backups are kept.
set -euo pipefail
apply=0 packages=0
for a in "$@"; do
  case "$a" in --apply) apply=1 ;; --packages) packages=1 ;; *) echo "Unknown option: $a" >&2; exit 2 ;; esac
done
[ "$apply" = 0 ] || [ "$(id -u)" = 0 ] || { echo "Needs sudo." >&2; exit 1; }
run() { echo "+ $*"; [ "$apply" = 0 ] || "$@"; }
dir=/opt/openstar
added=$(cat "$dir/packages.added" 2>/dev/null || true)
uxplay=$(sed -n 's/^uxplay=//p' "$dir/install-state" 2>/dev/null || true)

for s in openstar-kiosk openstar-ui; do
  [ ! -e "/etc/systemd/system/$s.service" ] || run systemctl disable --now "$s"
done
run rm -f /etc/systemd/system/openstar-kiosk.service /etc/systemd/system/openstar-ui.service /etc/pam.d/openstar-kiosk
run rm -rf /etc/systemd/system/openstar-kiosk.service.d
run systemctl daemon-reload
if id openstar >/dev/null 2>&1; then
  run loginctl terminate-user openstar || true
  run userdel --remove openstar
fi
if [ "$packages" = 1 ] && [ -n "$added" ]; then
  # shellcheck disable=SC2086
  run apt-get purge -y $added
  run rm -f /etc/apt/sources.list.d/google-chrome.list /etc/apt/sources.list.d/google-chrome.sources
fi
[ "$uxplay" != enabled ] || run systemctl enable uxplay
if [ "$packages" = 1 ] || [ -z "$added" ]; then
  run rm -rf "$dir"
else
  echo "Keeping $dir/packages.added so --packages can still be used later."
  run rm -rf "$dir/dist" "$dir/server" "$dir/kiosk-start.sh" "$dir/install-state" "$dir/packages.before"
fi
