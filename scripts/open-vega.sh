#!/usr/bin/env bash
set -u
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/1000}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"
export DISPLAY="${DISPLAY:-:0}"
export MOZ_ENABLE_WAYLAND=1

# Single-instance guard so labwc + XDG autostart never double-launch
exec 9>/tmp/vega-kiosk.lock
flock -n 9 || exit 0

URL="http://127.0.0.1:4111/"

# Wait up to 30s for jarvis-hub.service on cold boot
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:4111/health" >/dev/null 2>&1; then
    break
  fi
  sudo -n systemctl start jarvis-hub.service >/dev/null 2>&1 || true
  sleep 1
done

pkill -9 -f chromium >/dev/null 2>&1 || true
pkill -9 -f "firefox.*4111" >/dev/null 2>&1 || true
sleep 0.5

# Auto-respawn loop: V.E.G.A. stays fullscreen on the Pi 5 display permanently
while true; do
  /usr/bin/firefox --kiosk "${URL}" >/tmp/vega-app.log 2>&1 || true
  sleep 2
done
