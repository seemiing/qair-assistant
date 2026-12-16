#!/bin/sh
# Runs inside the logind session on tty7.
set -eu
# Radeon card that drives the TV (the card number can change between boots).
WLR_DRM_DEVICES=$(readlink -f /dev/dri/by-path/pci-0000:01:00.0-card)
export WLR_DRM_DEVICES
url=http://127.0.0.1:8791
for _ in $(seq 30); do curl -fs "$url/healthz" >/dev/null && break; sleep 1; done
# shellcheck disable=SC2086
exec /usr/bin/cage -s -d -- /usr/bin/google-chrome-stable \
  --kiosk --ozone-platform=wayland --autoplay-policy=no-user-gesture-required \
  --alsa-output-device="${OPENSTAR_ALSA:-hdmi:CARD=HDMI,DEV=0}" \
  --noerrdialogs --no-first-run --no-default-browser-check --password-store=basic \
  --disable-features=Translate --user-data-dir="$HOME/profile" \
  ${OPENSTAR_EXTRA_FLAGS:-} "$url"
