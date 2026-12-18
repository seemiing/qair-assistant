#!/usr/bin/env bash
# Remove the Openstar kiosk. Without --apply it only prints the commands.
#   uninstall.sh                          preview
#   sudo uninstall.sh --apply             remove services, files and the openstar user
#   sudo uninstall.sh --apply --packages  also remove the packages install.sh added
#   sudo uninstall.sh --apply --purge-data also delete the brain's model settings, memory and sessions
# Backups are kept. The brain's data (/var/lib/openstar) is kept unless --purge-data is given.
set -euo pipefail
apply=0 packages=0 purge=0
for a in "$@"; do
  case "$a" in --apply) apply=1 ;; --packages) packages=1 ;; --purge-data) purge=1 ;; *) echo "Unknown option: $a" >&2; exit 2 ;; esac
done
[ "$apply" = 0 ] || [ "$(id -u)" = 0 ] || { echo "Needs sudo." >&2; exit 1; }
run() { echo "+ $*"; [ "$apply" = 0 ] || "$@"; }
dir=/opt/openstar
get() { sed -n "s/^$1=//p" "$dir/install-state" 2>/dev/null || true; }
added=$(cat "$dir/packages.added" 2>/dev/null || true)
pm=$(get pm)
conflicts=$(get conflicts)
enabled=$(get conflicts_enabled)
# Installs made by the first installer recorded only "uxplay=<state>".
if [ -z "$conflicts" ] && [ -n "$(get uxplay)" ]; then conflicts=uxplay.service enabled=$(get uxplay); fi

for s in openstar-kiosk openstar-ui openstar-brain; do
  [ ! -e "/etc/systemd/system/$s.service" ] || run systemctl disable --now "$s"
done
run rm -f /etc/systemd/system/openstar-kiosk.service /etc/systemd/system/openstar-ui.service /etc/systemd/system/openstar-brain.service /etc/pam.d/openstar-kiosk /etc/openstar.conf
run rm -rf /etc/systemd/system/openstar-kiosk.service.d
run systemctl daemon-reload
state=/var/lib/openstar
if [ "$purge" = 1 ]; then run rm -rf "$state"; elif [ -d "$state" ]; then echo "Keeping $state (model settings, memory); add --purge-data to delete it."; fi
if id openstar >/dev/null 2>&1; then
  run loginctl terminate-user openstar || true
  run userdel --remove openstar
fi
if [ "$packages" = 1 ] && [ -n "$added" ]; then
  # shellcheck disable=SC2086
  case ${pm:-apt} in
    apt)
      run apt-get purge -y $added
      run rm -f /etc/apt/sources.list.d/google-chrome.list /etc/apt/sources.list.d/google-chrome.sources ;;
    dnf) run dnf remove -y $added ;;
    zypper) run zypper --non-interactive remove $added ;;
    pacman) run pacman -R --noconfirm $added ;;
  esac
fi
[ "$enabled" != enabled ] || run systemctl enable "$conflicts"
if [ "$packages" = 1 ] || [ -z "$added" ]; then
  run rm -rf "$dir"
else
  echo "Keeping $dir/packages.added so --packages can still be used later."
  run rm -rf "$dir/dist" "$dir/server" "$dir/node" "$dir/openclaw-lite" "$dir/brain" "$dir/brain-version" "$dir/kiosk-start.sh" "$dir/install-state" "$dir/packages.before"
fi
