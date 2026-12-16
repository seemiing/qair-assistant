#!/bin/sh
# Runs inside the logind session on tty7. Settings: /etc/openstar.conf.
#   kiosk-start.sh --detect   only print the chosen screen, speaker and browser
set -eu

# First graphics card that has a screen plugged in (card numbers change between boots).
drm=${OPENSTAR_DRM:-}
if [ -z "$drm" ]; then
  for c in /sys/class/drm/card*-*; do
    [ -e "$c/status" ] && [ "$(cat "$c/status")" = connected ] || continue
    name=${c##*/}
    drm=/dev/dri/${name%%-*}
    break
  done
fi

# First HDMI output whose screen reports audio support; otherwise the system default.
alsa=${OPENSTAR_ALSA:-}
if [ -z "$alsa" ]; then
  for card in /proc/asound/card[0-9]*; do
    n=0
    for eld in "$card"/eld*; do
      [ -e "$eld" ] || continue
      if grep -q 'eld_valid[[:space:]]*1' "$eld"; then
        alsa="hdmi:CARD=$(cat "$card/id"),DEV=$n"
        break 2
      fi
      n=$((n + 1))
    done
  done
fi

browser=''
for name in google-chrome-stable google-chrome chromium chromium-browser; do
  path=$(command -v "$name" 2>/dev/null) || continue
  case "$(readlink -f "$path")" in */snap*) continue ;; esac
  if head -c 2 "$path" | grep -q '#!' && grep -q '/snap/' "$path"; then continue; fi
  browser=$path
  break
done

if [ "${1:-}" = --detect ]; then
  echo "screen=${drm:-none found} speaker=${alsa:-system default} browser=${browser:-none yet}"
  exit 0
fi
[ -n "$browser" ] || { echo "No Chrome or Chromium found." >&2; exit 1; }
[ -z "$drm" ] || export WLR_DRM_DEVICES="$drm"

url=http://127.0.0.1:${OPENSTAR_PORT:-8791}
for _ in $(seq 30); do curl -fs "$url/healthz" >/dev/null && break; sleep 1; done
# shellcheck disable=SC2086
exec cage -s -d -- "$browser" \
  --kiosk --ozone-platform=wayland --autoplay-policy=no-user-gesture-required \
  ${alsa:+--alsa-output-device="$alsa"} \
  --noerrdialogs --no-first-run --no-default-browser-check --password-store=basic \
  --disable-features=Translate --user-data-dir="$HOME/profile" \
  ${OPENSTAR_EXTRA_FLAGS:-} "$url"
