#!/usr/bin/env bash
# Openstar kiosk installer for systemd Linux (apt, dnf, pacman, zypper).
# Without --apply it only shows what it would do and changes nothing.
#
#   ./install.sh                       preview
#   sudo ./install.sh --apply          back up, install and start (not at boot yet)
#   sudo ./install.sh --boot           start at boot too, after you have checked the screen
#   sudo ./install.sh --update         copy a newer build over an existing install
#   sudo ./install.sh --configure      (re)enter the model API settings and restart the brain
# Options:
#   --conflicts=NAME.service   a service that owns the same screen or speaker; it is
#                              disabled, and starting it later stops Openstar
#   --force                    install even though a desktop login screen is running
#   --no-brain                 kiosk only: skip OpenClaw lite, Node 24 and the voice brain
# The brain needs x86_64 Linux and about 3 GB of disk. It asks for the model API settings;
# for an unattended install set OPENSTAR_BASE_URL, OPENSTAR_MODEL and OPENSTAR_API_KEY
# (OPENSTAR_PROVIDER, default 9router; with sudo, pass them as "sudo VAR=value bash ...").
# Nothing secret is ever stored in the repository.
# Environment: OPENSTAR_PORT (8791), OPENSTAR_REPO, OPENSTAR_REF (main)
set -euo pipefail
export LC_ALL=C

REPO=${OPENSTAR_REPO:-seemiing/qair-assistant}
REF=${OPENSTAR_REF:-main}
PORT=${OPENSTAR_PORT:-8791}
DEST=${OPENSTAR_DEST:-/opt/openstar}
CONF=/etc/openstar.conf
STATE=${OPENSTAR_STATE:-/var/lib/openstar}
BRAIN_PORT=${OPENSTAR_BRAIN_PORT:-8792}
# OpenClaw lite: a trimmed build published as a release asset of seemiing/openclaw-lite.
LITE_REPO=seemiing/openclaw-lite
LITE_TAG=openstar-lite-v1
LITE_FILE=openclaw-lite-linux-x64.tar.gz
LITE_SHA256=9b949db35a2fc67d2a6374e113ef744d635ab2a8cee4b980ba6a5f5950121575
# Node 24 for the brain, kept apart from the system Node that serves the UI.
NODE_VERSION=24.21.0
NODE_SHA256=fd8e59d5a511510f6a298afb548f18c7d2b1be404d8b4a27d94fbe49f56cb2d6
mode=preview force=0 conflicts='' work='' brain=1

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
  if [ "$brain" = 1 ]; then
    have xz || { [ "$pm" = apt ] && packages+=(xz-utils) || packages+=(xz); }
    have tar || packages+=(tar)
  fi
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
  if [ "$brain" = 1 ]; then
    [ "$arch" = x86_64 ] || die "the brain (OpenClaw lite) is built for x86_64 only; use --no-brain on $arch"
    if have ss && [ -n "$(ss -tlnH "sport = :$BRAIN_PORT")" ]; then die "port $BRAIN_PORT is in use; set OPENSTAR_BRAIN_PORT"; fi
    local free
    free=$(df -Pm "$(dirname "$DEST")" | awk 'NR==2 {print $4}')
    [ "${free:-0}" -ge 3500 ] || die "the brain needs about 3 GB free in $(dirname "$DEST") (have ${free:-?} MB)"
  fi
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

# Downloads a file and checks its SHA-256 against a value pinned in this script.
fetch_checked() { # url file sha256
  run curl -fL --retry 3 --retry-delay 5 -o "$2" "$1"
  [ "$mode" = preview ] || echo "$3  $2" | sha256sum -c --status - || die "checksum mismatch for $1"
}

install_brain() {
  local stamp="$LITE_TAG $LITE_SHA256 $NODE_VERSION"
  say "Brain: OpenClaw lite $LITE_TAG + Node $NODE_VERSION (own copy, system Node is untouched)"
  [ -n "$work" ] || work=$(mktemp -d)
  if [ "$mode" = update ] && [ "$(cat "$DEST/brain-version" 2>/dev/null)" = "$stamp" ]; then
    echo "Node and OpenClaw lite are up to date."
  else
    fetch_checked "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz" "$work/node.tar.xz" "$NODE_SHA256"
    run rm -rf "$DEST/node"
    run install -d -m 755 "$DEST/node"
    run tar -xJf "$work/node.tar.xz" -C "$DEST/node" --strip-components=1
    fetch_checked "https://github.com/$LITE_REPO/releases/download/$LITE_TAG/$LITE_FILE" "$work/lite.tar.gz" "$LITE_SHA256"
    run rm -rf "$DEST/openclaw-lite"
    run install -d -m 755 "$DEST/openclaw-lite"
    run tar -xzf "$work/lite.tar.gz" -C "$DEST/openclaw-lite"
    [ "$mode" = preview ] || printf '%s\n' "$stamp" >"$DEST/brain-version"
  fi
  run rm -rf "$DEST/brain"
  run install -d -m 755 "$DEST/brain"
  run cp "$src"/brain/brain.mjs "$src"/brain/speech.mjs "$src"/brain/make-config.mjs "$src"/brain/package.json "$src"/brain/package-lock.json "$DEST/brain/"
  run "$DEST/node/bin/node" "$DEST/node/lib/node_modules/npm/bin/npm-cli.js" ci --omit=dev --ignore-scripts --no-audit --no-fund --prefix "$DEST/brain"
  run chmod -R a+rX "$DEST"
  run install -d -m 700 -o openstar -g openstar "$STATE"
  run install -m 644 "$src/deploy/openstar-brain.service" /etc/systemd/system/
}

# Asks for the model API settings, or takes them from the environment or from an
# existing OpenClaw config (read only). The config is written for the brain alone.
configure_brain() {
  local cfg=$STATE/openclaw.json ans='' oc=''
  if [ "$mode" != configure ] && [ -s "$cfg" ]; then echo "Keeping the existing $cfg"; return 0; fi
  if [ "$mode" = preview ]; then echo "+ ask for the model API base URL, model and key (or reuse ~/.openclaw), write $cfg (mode 600)"; return 0; fi
  local env_vars=(OPENSTAR_PROVIDER="${OPENSTAR_PROVIDER:-9router}")
  if [ -z "${OPENSTAR_API_KEY:-}" ]; then
    oc=$(getent passwd "${SUDO_USER:-root}" | cut -d: -f6)/.openclaw/openclaw.json
    if [ -r "$oc" ] && [ -r /dev/tty ] && [ -z "${OPENSTAR_BASE_URL:-}" ]; then
      read -rp "Reuse the ${OPENSTAR_PROVIDER:-9router} settings from $oc (read only)? [Y/n] " ans </dev/tty || ans=n
      case "$ans" in [nN]*) oc='' ;; *) env_vars+=(OPENSTAR_FROM_OPENCLAW="$oc") ;; esac
    else oc=''; fi
  fi
  if [ -z "$oc" ] && [ -z "${OPENSTAR_API_KEY:-}" ]; then
    if [ ! -r /dev/tty ]; then
      echo "No terminal to ask on. Set OPENSTAR_BASE_URL, OPENSTAR_MODEL and OPENSTAR_API_KEY, or run: sudo ./install.sh --configure"
      return 1
    fi
    local url model key
    read -rp "Model API base URL (OpenAI compatible, e.g. http://127.0.0.1:20128/v1): " url </dev/tty || return 1
    read -rp "Model id: " model </dev/tty || return 1
    read -rsp "API key (not shown): " key </dev/tty || return 1
    echo
    env_vars+=(OPENSTAR_BASE_URL="$url" OPENSTAR_MODEL="$model" OPENSTAR_API_KEY="$key")
  fi
  env "${env_vars[@]}" "$DEST/node/bin/node" "$DEST/brain/make-config.mjs" "$STATE" || return 1
  chown -R openstar:openstar "$STATE"
}

start_brain() {
  run systemctl daemon-reload
  if [ "$mode" != preview ] && [ ! -s "$STATE/openclaw.json" ]; then
    echo "Brain not started: no model settings yet. Run: sudo ./install.sh --configure"
    return 0
  fi
  run systemctl restart openstar-brain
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
  if [ "$brain" = 1 ]; then
    install_brain
    configure_brain || echo "Continuing without model settings; the brain stays stopped."
    start_brain
  fi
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
      --configure) mode=configure ;;
      --no-brain) brain=0 ;;
      --force) force=1 ;;
      --conflicts=*.service) conflicts=${arg#*=} ;;
      *) die "unknown option: $arg" ;;
    esac
  done
  [ "$mode" = preview ] || [ "$(id -u)" = 0 ] || die "needs sudo"
  [[ $PORT =~ ^[0-9]+$ ]] || die "OPENSTAR_PORT must be a number"
  if [ "$mode" = boot ]; then
    run systemctl enable openstar-ui openstar-kiosk
    [ ! -e /etc/systemd/system/openstar-brain.service ] || run systemctl enable openstar-brain
    return
  fi
  if [ "$mode" = configure ]; then
    [ -x "$DEST/node/bin/node" ] || die "the brain is not installed"
    configure_brain && run systemctl restart openstar-brain
    return
  fi
  trap cleanup EXIT
  detect_system
  source_dir
  if [ "$mode" = update ]; then
    [ -e "$DEST/install-state" ] || die "not installed yet; use --apply"
    copy_files
    [ ! -e /etc/systemd/system/openstar-brain.service ] || { install_brain; start_brain; }
    run systemctl restart openstar-ui openstar-kiosk
    return
  fi
  [ "$mode" != preview ] || say "PREVIEW: nothing will be changed"
  do_install
}

# Everything is inside functions, so a half-downloaded script runs nothing.
main "$@"
