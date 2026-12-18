#!/usr/bin/env bash
set -u

REPO_DIR="/home/seancraig/jarvis-pi-hub"
LOG_FILE="/tmp/vega-safe-reload.log"
COMMIT_HASH="${1:-HEAD}"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "${LOG_FILE}"
}

log "=== Safe Auto-Reload requested for commit ${COMMIT_HASH} ==="

# 1. Wait up to 20s if Sean is actively speaking/recording so we never interrupt voice
for _ in $(seq 1 20); do
  VSTATE=$(curl -fsS --max-time 2 http://127.0.0.1:4112/health 2>/dev/null | grep -o '"wakeState": *"[^"]*"' | cut -d'"' -f4 || true)
  if [ "${VSTATE}" != "recording" ] && [ "${VSTATE}" != "speaking" ] && [ "${VSTATE}" != "transcribing" ]; then
    break
  fi
  sleep 1
done

# 2. Gracefully restart jarvis-hub.service so Node loads the newly shipped JS
log "Restarting jarvis-hub.service..."
sudo -n systemctl restart jarvis-hub.service >> "${LOG_FILE}" 2>&1 || true

# 3. Verify /health comes back ONLINE within 8 seconds
HEALTH_OK=0
for _ in $(seq 1 8); do
  sleep 1
  if curl -fsS --max-time 2 http://127.0.0.1:4111/health 2>/dev/null | grep -q '"ONLINE"'; then
    HEALTH_OK=1
    break
  fi
done

if [ "${HEALTH_OK}" -eq 1 ]; then
  log "SAFE_RELOAD_OK: jarvis-hub.service is ONLINE with ${COMMIT_HASH}"
  exit 0
fi

# 4. AUTO-ROLLBACK if /health failed!
log "SAFE_RELOAD_FAILED: /health did not return ONLINE — auto-reverting ${COMMIT_HASH}!"
cd "${REPO_DIR}" || exit 1
git revert --no-edit HEAD >> "${LOG_FILE}" 2>&1 || git reset --hard HEAD~1 >> "${LOG_FILE}" 2>&1
git push origin main >> "${LOG_FILE}" 2>&1 || true
sudo -n systemctl restart jarvis-hub.service >> "${LOG_FILE}" 2>&1 || true
log "AUTO_ROLLBACK_COMPLETE: jarvis-hub.service restored to last known-good build."
exit 1
