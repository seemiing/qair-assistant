#!/bin/bash
# Install the Openstar kiosk. Without --apply it only prints the commands.
#   install.sh                 preview
#   sudo install.sh --apply    back up, install and start (not at boot yet)
#   sudo install.sh --boot     also start at boot, after you have checked the TV
set -euo pipefail
# uutils sort and comm disagree on locale order; force byte order.
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
repo=$(dirname "$here")
mode=${1:-preview}
state=/opt/openstar/install-state
run() { echo "+ $*"; [ "$mode" = preview ] || "$@"; }

case "$mode" in preview|--apply|--boot) ;; *) echo "Unknown option: $mode" >&2; exit 2 ;; esac
[ "$mode" = preview ] || [ "$(id -u)" = 0 ] || { echo "Needs sudo." >&2; exit 1; }

if [ "$mode" = --boot ]; then
  run systemctl enable openstar-ui openstar-kiosk
  exit 0
fi

[ -f "$repo/dist/index.html" ] || { echo "No build: run 'npm run build' first." >&2; exit 1; }
if [ "$mode" = --apply ]; then
  [ -n "${SUDO_USER:-}" ] || { echo "Run with sudo from your own user." >&2; exit 1; }
  if [ -e "$state" ]; then echo "Already installed. Run uninstall.sh first." >&2; exit 1; fi
fi

echo "== 1. Backup to ~/openstar-backups"
run sudo -u "${SUDO_USER:-$USER}" -H "$here/backup.sh"

echo "== 2. Packages: cage, and Google Chrome from dl.google.com (adds Google's apt source)"
tmp=/var/tmp/openstar-install
deb=$tmp/google-chrome-stable_current_amd64.deb
run install -d -m 755 "$tmp"
run curl -fsSL -o "$deb" https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
if [ "$mode" = --apply ]; then
  [ "$(dpkg-deb -f "$deb" Package)" = google-chrome-stable ] || { echo "Unexpected package." >&2; exit 1; }
  plan=$(apt-get -s install --no-install-recommends cage "$deb")
  # An upgrade shows as "Inst name [old] (new ...)". Stop on any removal or upgrade.
  if grep -E '^Remv |^Inst [^ ]+ \[' <<<"$plan"; then
    echo "Stopped: apt would remove or upgrade the packages above. Nothing was installed." >&2; exit 1
  fi
fi
run install -d -m 755 /opt/openstar
if [ "$mode" = --apply ]; then
  dpkg-query -W -f '${binary:Package}\n' | sort > /opt/openstar/packages.before
  echo "uxplay=$(systemctl is-enabled uxplay 2>/dev/null || true)" > "$state"
fi
# Record added packages even if apt fails halfway.
record() { dpkg-query -W -f '${binary:Package}\n' | sort | comm -13 /opt/openstar/packages.before - > /opt/openstar/packages.added; }
[ "$mode" != --apply ] || trap record EXIT
run apt-get install -y --no-install-recommends cage "$deb"

echo "== 3. User, files, services"
run useradd --create-home --home-dir /home/openstar --shell /usr/sbin/nologin --groups video,render,audio openstar
run cp -r "$repo/dist" "$repo/server" /opt/openstar/
run install -m 755 "$here/kiosk-start.sh" "$here/uninstall.sh" /opt/openstar/
run chmod -R a+rX /opt/openstar
run install -m 644 "$here/openstar-kiosk.pam" /etc/pam.d/openstar-kiosk
run install -m 644 "$here/openstar-ui.service" "$here/openstar-kiosk.service" /etc/systemd/system/
run systemctl daemon-reload

echo "== 4. Stop AirPlay and keep it off at boot (start it yourself when needed)"
run systemctl disable --now uxplay

echo "== 5. Start now (not enabled at boot yet)"
run systemctl start openstar-ui openstar-kiosk
run rm -rf "$tmp"
