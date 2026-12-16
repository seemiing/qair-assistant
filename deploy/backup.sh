#!/bin/bash
# Copy-only backup before the kiosk install. Run as your own user (no sudo).
set -euo pipefail
umask 077
[ "$(id -u)" != 0 ] || { echo "Run backup.sh without sudo." >&2; exit 1; }
out="$HOME/openstar-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"
cd "$out"
dpkg --get-selections > dpkg-selections.txt
apt-mark showmanual > apt-manual.txt
systemctl list-units --type=service --all --no-pager > units.txt
systemctl list-unit-files --no-pager > unit-files.txt
ss -tuln > ports.txt
cp /etc/passwd /etc/group /etc/fstab .
df -h > df.txt
ip address > network.txt
snap list > snaps.txt 2>/dev/null || true
tar -czf etc-systemd.tar.gz -C /etc systemd/system
# OpenClaw is only read. Exit code 1 means a file changed while being read.
rc=0; tar -czf openclaw.tar.gz -C "$HOME" .openclaw || rc=$?
[ "$rc" -le 1 ] || { echo "OpenClaw backup failed (tar $rc)." >&2; exit 1; }
tar -tzf openclaw.tar.gz >/dev/null
sha256sum ./* > SHA256SUMS
sha256sum --quiet -c SHA256SUMS
echo "Backup OK: $out ($(du -sh . | cut -f1))"
