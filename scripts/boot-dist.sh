#!/usr/bin/env bash
# boot-dist (LESSONS section 2): the built server starts from dist/ with production settings and
# answers a health query through the real HTTP stack (CSRF guard included). Catches what tests
# cannot: a path that only resolves under tsx, a missing file in dist, an env check at boot.
# Usage: npm run build && bash scripts/boot-dist.sh   (needs MongoDB at MONGO_URI)
set -euo pipefail
PORT="${BOOT_PORT:-4399}"
LOG="$(mktemp)"
export NODE_ENV=production
export PORT HOST=127.0.0.1
export MONGO_URI="${MONGO_URI:-mongodb://127.0.0.1:27017/crm_boot_dist?replicaSet=rs0}"
export APP_ORIGIN="http://127.0.0.1:${PORT}"
export COOKIE_SECURE=false
TOTP_ENC_KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64"))')"
export TOTP_ENC_KEY

node dist/server.js >"$LOG" 2>&1 &
PID=$!
trap 'kill "$PID" 2>/dev/null || true; rm -f "$LOG"' EXIT

for _ in $(seq 1 30); do
  BODY="$(curl -s -X POST "http://127.0.0.1:${PORT}/graphql" \
    -H 'Content-Type: application/json' -H 'x-crm-client: web' \
    -H "Origin: ${APP_ORIGIN}" -d '{"query":"{ health }"}' || true)"
  if [ "$BODY" = '{"data":{"health":"ok"}}' ]; then
    echo "boot-dist: dist/server.js answered { health } = ok"
    # Production hides the schema (graft 6).
    INTRO="$(curl -s -X POST "http://127.0.0.1:${PORT}/graphql" \
      -H 'Content-Type: application/json' -H 'x-crm-client: web' \
      -d '{"query":"{ __schema { types { name } } }"}')"
    if echo "$INTRO" | grep -q '"__schema"'; then
      echo "boot-dist: introspection answered in production" >&2
      exit 1
    fi
    exit 0
  fi
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 1
done
echo "boot-dist: no health answer. Server output:" >&2
cat "$LOG" >&2
exit 1
