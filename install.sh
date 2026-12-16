#!/usr/bin/env bash
# Openstar kiosk installer for systemd Linux (apt, dnf, pacman, zypper).
# Without --apply it only shows what it would do and changes nothing.
#
#   ./install.sh                       preview
#   sudo ./install.sh --apply          back up, install and start (not at boot yet)
#   sudo ./install.sh --boot           start at boot too, after you have checked the screen
#   sudo ./install.sh --update         copy a newer build over an existing install
# Options:
#   --conflicts=NAME.service   a service that owns the same screen or speaker; it is
#                              disabled, and starting it later stops Openstar
#   --force                    install even though a desktop login screen is running
# Environment: OPENSTAR_PORT (8791), OPENSTAR_REPO, OPENSTAR_REF (main)
set -euo pipefail
export LC_ALL=C

REPO=${OPENSTAR_REPO:-__OWNER__/qair-assistant}
REF=${OPENSTAR_REF:-main}
PORT=${OPENSTAR_PORT:-8791}
DEST=${OPENSTAR_DEST:-/opt/openstar}
CONF=/etc/openstar.conf
mode=preview force=0 conflicts='' work=''

say() { echo "== $*"; }
die() { echo "openstar: $*" >&2; exit 1; }
run() { echo "+ $*"; [ "$mode" = preview ] || "$@"; }
have() { command -v "$1" >/dev/null 2>&1; }

source_dir() {
  local here=''
  [ ! -f "${BASH_SOURCE[0]:-}" ] || here=$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd) || here=''
  if [ -f "$here/dist/index.html" ]; then src=$here; return; fi
  # Piped from curl: fetch the repository into a temporary folder (removed on exit).
  [ "${REPO#__}" = "$REPO" ] || die "set OPENSTAR_REPO=owner/name"
  work=$(mktemp -d)
  curl -fsSL "https://github.com/$REPO/archive/$REF.tar.gz" | tar -xz -C "$work" --strip-components=1
  src=$work
}

detect_system() {
  [ -d /run/systemd/system ] || die "this installer needs systemd"
  # shellcheck disable=SC1091
  . "${OPENSTAR_OS_RELEASE:-/etc/os-release}"
  distro=${ID:-unknown}
  arch=$(uname -m)
  if have apt-get; then pm=apt
  elif have dnf; then pm=dnf
  elif have pacman; then pm=pacman
  elif have zypper; then pm=zypper
  else die "no supported package manager (apt, dnf, pacman, zypper)"; fi
}

# A Chrome or Chromium that is not a snap: the snap has no way to reach ALSA.
find_browser() {
  local name path
  for name in google-chrome-stable google-chrome chromium chromium-browser; do
    path=$(command -v "$name" 2>/dev/null) || continue
    case "$(readlink -f "$path")" in */snap*) continue ;; esac
    if head -c 2 "$path" | grep -q '#!' && grep -q '/snap/' "$path"; then continue; fi
    echo "$path"; return 0
  done
  return 1
}

plan_packages() {
  packages=() chrome_deb=0
  have cage || packages+=(cage)
  have curl || packages+=(curl)
  have node || packages+=(nodejs)
  have chvt || packages+=(kbd)
  if ! find_browser >/dev/null; then
    if [ "$distro" = ubuntu ]; then
      # Ubuntu only ships Chromium as a snap.
      [ "$arch" = x86_64 ] || die "Ubuntu on $arch: install a non-snap Chrome/Chromium first"
      chrome_deb=1
    else
      packages+=(chromium)
    fi
  fi
}

installed_packages() {
  case $pm in
    apt) dpkg-query -W -f '${binary:Package}\n' ;;
    dnf | zypper) rpm -qa --qf '%{NAME}\n' ;;
    pacman) pacman -Qq ;;
  esac | sort -u
}

# Stop before touching anything if the package manager wants to remove or upgrade.
check_packages() {
  local plan='' p
  [ $# -gt 0 ] || return 0
  case $pm in
    apt)
      plan=$(apt-get -s install --no-install-recommends "$@") || die "apt cannot plan: $*"
      ! grep -E '^Remv |^Inst [^ ]+ \[' <<<"$plan" || die "apt would remove or upgrade the packages above" ;;
    dnf)
      plan=$(dnf install --assumeno --setopt=install_weak_deps=False "$@" 2>&1 || true)
      ! grep -E '^(Upgrading|Removing|Downgrading|Replacing)' <<<"$plan" || die "dnf would change installed packages" ;;
    zypper)
      plan=$(zypper --non-interactive install --dry-run --no-recommends "$@") || die "zypper cannot plan: $*"
      ! grep -E 'going to be (REMOVED|upgraded|downgraded)' <<<"$plan" || die "zypper would change installed packages" ;;
    pacman)
      plan=$(pacman -S --needed --print --print-format '%n' "$@") || die "pacman cannot plan: $*"
      for p in $plan; do ! pacman -Qq "$p" >/dev/null 2>&1 || die "pacman would upgrade $p; update the system yourself first"; done ;;
  esac
}

install_packages() {
  [ $# -gt 0 ] || return 0
  case $pm in
    apt) run apt-get install -y --no-install-recommends "$@" ;;
    dnf) run dnf install -y --setopt=install_weak_deps=False "$@" ;;
    zypper) run zypper --non-interactive install --no-recommends "$@" ;;
    pacman) run pacman -S --needed --noconfirm "$@" ;;
  esac
}

preflight() {
  if [ "$force" = 0 ] && systemctl is-active --quiet display-manager 2>/dev/null; then
    die "a desktop login screen is running; Openstar is meant for machines without one (--force to override)"
  fi
  if have ss && [ -n "$(ss -tlnH "sport = :$PORT")" ]; then die "port $PORT is in use; set OPENSTAR_PORT"; fi
  [ -e /dev/tty7 ] || die "/dev/tty7 does not exist (container or no console)"
  if [ -z "$conflicts" ] && systemctl is-active --quiet uxplay 2>/dev/null; then
    echo "Note: uxplay is running and uses the screen; consider --conflicts=uxplay.service"
  fi
}

# Copies only. Nothing that is read here is changed.
backup() {
  local out home
  out=/var/backups/openstar/$(date +%Y%m%d-%H%M%S)
  say "Backup to $out"
  [ "$mode" != preview ] || return 0
  install -d -m 700 "$out"
  installed_packages >"$out/packages.txt"
  systemctl list-unit-files --no-pager >"$out/unit-files.txt"
  cp /etc/passwd /etc/group /etc/fstab "$out/"
  tar -czf "$out/etc-systemd.tar.gz" -C /etc systemd/system
  home=$(getent passwd "${SUDO_USER:-root}" | cut -d: -f6)
  if [ -d "$home/.openclaw" ]; then
    local rc=0
    tar -czf "$out/openclaw.tar.gz" -C "$home" .openclaw || rc=$?
    [ "$rc" -le 1 ] || die "OpenClaw backup failed"
  fi
  (cd "$out" && sha256sum ./* >SHA256SUMS)
}

copy_files() {
  run install -d -m 755 "$DEST"
  run rm -rf "$DEST/dist" "$DEST/server"
  run cp -r "$src/dist" "$src/server" "$DEST/"
  run install -m 755 "$src/deploy/kiosk-start.sh" "$src/deploy/uninstall.sh" "$DEST/"
  run chmod -R a+rX "$DEST"
}

write_units() {
  local node
  node=$(command -v node || echo /usr/bin/node)
  case "$node" in /home/*) die "node at $node is private to a user; install a system-wide node" ;; esac
  run install -m 644 "$src/deploy/openstar-kiosk.pam" /etc/pam.d/openstar-kiosk
  run install -m 644 "$src/deploy/openstar-ui.service" "$src/deploy/openstar-kiosk.service" /etc/systemd/system/
  run sed -i "s#/usr/bin/node#$node#" /etc/systemd/system/openstar-ui.service
  if [ "$mode" = preview ]; then
    echo "+ write $CONF (OPENSTAR_PORT=$PORT)"
  else
    [ -e "$CONF" ] || printf 'OPENSTAR_PORT=%s\n# OPENSTAR_ALSA=hdmi:CARD=HDMI,DEV=0\n# OPENSTAR_DRM=/dev/dri/card0\n' "$PORT" >"$CONF"
  fi
  if [ -n "$conflicts" ]; then
    run install -d /etc/systemd/system/openstar-kiosk.service.d
    if [ "$mode" = preview ]; then echo "+ add Conflicts=$conflicts"; else
      printf '[Unit]\nConflicts=%s\n' "$conflicts" >/etc/systemd/system/openstar-kiosk.service.d/conflicts.conf
    fi
  fi
  run systemctl daemon-reload
}

add_user() {
  local groups='' g
  if id openstar >/dev/null 2>&1; then return 0; fi
  for g in video render audio; do getent group "$g" >/dev/null && groups+=${groups:+,}$g; done
  run useradd --create-home --home-dir /home/openstar --shell "$(command -v nologin || echo /usr/sbin/nologin)" \
    ${groups:+--groups "$groups"} openstar
}

do_install() {
  local state=$DEST/install-state enabled=''
  [ ! -e "$state" ] || die "already installed; use --update, or $DEST/uninstall.sh first"
  preflight
  plan_packages
  say "System: $distro ($arch), package manager $pm"
  say "Packages to add: ${packages[*]:-none}$([ "$chrome_deb" = 0 ] || echo ' + Google Chrome from dl.google.com (adds its apt source)')"
  check_packages ${packages[@]+"${packages[@]}"}
  backup
  if [ "$chrome_deb" = 1 ]; then
    [ -n "$work" ] || work=$(mktemp -d)
    chmod 755 "$work"
    run curl -fsSL -o "$work/chrome.deb" https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
    if [ "$mode" != preview ]; then
      [ "$(dpkg-deb -f "$work/chrome.deb" Package)" = google-chrome-stable ] || die "unexpected package"
      check_packages "$work/chrome.deb"
    fi
    packages+=("$work/chrome.deb")
  fi
  run install -d -m 755 "$DEST"
  [ -z "$conflicts" ] || enabled=$(systemctl is-enabled "$conflicts" 2>/dev/null || true)
  if [ "$mode" != preview ]; then
    installed_packages >"$DEST/packages.before"
    printf 'pm=%s\nconflicts=%s\nconflicts_enabled=%s\n' "$pm" "$conflicts" "$enabled" >"$state"
    # Record what was added even if the package manager fails halfway.
    trap 'installed_packages | comm -13 "$DEST/packages.before" - >"$DEST/packages.added"; cleanup' EXIT
  fi
  install_packages ${packages[@]+"${packages[@]}"}
  [ "$mode" = preview ] || find_browser >/dev/null || die "no usable browser after installing packages"
  add_user
  copy_files
  write_units
  [ -z "$conflicts" ] || run systemctl disable --now "$conflicts"
  run systemctl start openstar-ui openstar-kiosk
  say "Screen and speaker the kiosk will pick:"
  bash "$src/deploy/kiosk-start.sh" --detect
  say "Check the screen, then: sudo ./install.sh --boot"
}

cleanup() { [ -z "$work" ] || rm -rf "$work"; }

main() {
  local arg
  for arg in "$@"; do
    case "$arg" in
      --apply) mode=apply ;;
      --boot) mode=boot ;;
      --update) mode=update ;;
      --force) force=1 ;;
      --conflicts=*.service) conflicts=${arg#*=} ;;
      *) die "unknown option: $arg" ;;
    esac
  done
  [ "$mode" = preview ] || [ "$(id -u)" = 0 ] || die "needs sudo"
  [[ $PORT =~ ^[0-9]+$ ]] || die "OPENSTAR_PORT must be a number"
  if [ "$mode" = boot ]; then run systemctl enable openstar-ui openstar-kiosk; return; fi
  trap cleanup EXIT
  detect_system
  source_dir
  if [ "$mode" = update ]; then
    [ -e "$DEST/install-state" ] || die "not installed yet; use --apply"
    copy_files
    run systemctl restart openstar-ui openstar-kiosk
    return
  fi
  [ "$mode" != preview ] || say "PREVIEW: nothing will be changed"
  do_install
}

# Everything is inside functions, so a half-downloaded script runs nothing.
main "$@"
