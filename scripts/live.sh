#!/usr/bin/env bash
# Live run of the CRM on this Mac, reachable only over Tailscale (BRIEF.md, DECISIONS row 6).
#   scripts/live.sh build   build the client and the server
#   scripts/live.sh seed    add the demo accounts to the live database (idempotent, never drops);
#                           otpauth URIs go to a mode-600 file
#   scripts/live.sh start   serve API + client as one site on http://<tailscale-ip>:${LIVE_PORT:-4100}
#   scripts/live.sh super-admin <email> "<Given>" "<Family>"   add a Super Admin to the live database;
#                           the temporary password is printed once, in this terminal only
# Settings come from .env (TOTP_ENC_KEY, SEED_DEMO_PASSWORD); this script overrides the network ones.
#   CRM_CLIENT_DIR  client checkout (default ../crm-client)
#   LIVE_MONGO_URI  live database (default mongodb://127.0.0.1:27017/crm_live?replicaSet=rs0)
set -euo pipefail
cd "$(dirname "$0")/.."
CLIENT_DIR="${CRM_CLIENT_DIR:-../crm-client}"
TS_IP="$(tailscale ip -4 | head -1)"
PORT="${LIVE_PORT:-4100}"
DIST="$(cd "$CLIENT_DIR" && pwd)/dist"
export NODE_ENV=production HOST="$TS_IP" PORT APP_ORIGIN="http://$TS_IP:$PORT" COOKIE_SECURE=false \
  TRUST_PROXY=0 MONGO_URI="${LIVE_MONGO_URI:-mongodb://127.0.0.1:27017/crm_live?replicaSet=rs0}" \
  CLIENT_DIST="$DIST"

case "${1:-}" in
  build)
    (cd "$CLIENT_DIR" && npm run -s build)
    npm run -s build
    ;;
  seed)
    out="${LIVE_SEED_OUT:-$HOME/.local/share/crm-live-seed.txt}"
    mkdir -p "$(dirname "$out")"
    umask 077
    # Demo data is refused in production; seed as development against the live database.
    NODE_ENV=development SEED_SECRETS_FILE="$out" npm run -s seed
    echo "otpauth URIs of new accounts appended to $out (mode 600)"
    ;;
  start)
    exec node dist/server.js
    ;;
  super-admin)
    shift
    NODE_ENV=development npm run -s account:super-admin -- "$@"
    ;;
  *)
    echo "usage: scripts/live.sh build|seed|start|super-admin" >&2
    exit 2
    ;;
esac
