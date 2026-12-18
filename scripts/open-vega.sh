#!/usr/bin/env bash
set -u
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/1000}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"
export DISPLAY="${DISPLAY:-:0}"

URL="http://127.0.0.1:4111"

# Ensure backend service is up
if ! curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
  sudo -n systemctl start jarvis-hub.service >/dev/null 2>&1 || true
  for _ in $(seq 1 15); do
    curl -fsS "${URL}/api/health" >/dev/null 2>&1 && break
    sleep 1
  done
fi

# Close any stale chromium app window so reopening is always clean
pkill -f "chromium.*127.0.0.1:4111" >/dev/null 2>&1 || true
pkill -f "chromium.*localhost:4111" >/dev/null 2>&1 || true
sleep 0.4

BROWSER=$(command -v chromium || command -v chromium-browser)
exec "${BROWSER}" \
  --kiosk \
  --app="${URL}" \
  --window-size=800,480 \
  --window-position=0,0 \
  --touch-events=enabled \
  --disable-pinch \
  --overscroll-history-navigation=0 \
  --noerrdialogs \
  --disable-infobars \
  --autoplay-policy=no-user-gesture-required \
  --renderer-process-limit=1 \
  --disable-background-networking \
  --js-flags="--max-old-space-size=256" \
  --check-for-update-interval=31536000 >/tmp/vega-app.log 2>&1
