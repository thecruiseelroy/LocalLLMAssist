#!/usr/bin/env bash
set -u
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/1000}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"
export DISPLAY="${DISPLAY:-:0}"
export MOZ_ENABLE_WAYLAND=1

URL="http://127.0.0.1:4111/"

if ! curl -fsS "http://127.0.0.1:4111/api/health" >/dev/null 2>&1; then
  sudo -n systemctl start jarvis-hub.service >/dev/null 2>&1 || true
  for _ in $(seq 1 15); do
    curl -fsS "http://127.0.0.1:4111/api/health" >/dev/null 2>&1 && break
    sleep 1
  done
fi

pkill -9 -f chromium >/dev/null 2>&1 || true
pkill -9 -f "firefox.*4111" >/dev/null 2>&1 || true
sleep 0.5

exec /usr/bin/firefox --kiosk "${URL}" >/tmp/vega-app.log 2>&1
