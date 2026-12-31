#!/usr/bin/env bash
# End-to-end stack, server half: drop the e2e database, seed the demo data and serve the API on
# E2E_PORT (default 4204) for a client at E2E_CLIENT_ORIGIN (default http://localhost:5304).
# Used by `npm run e2e` in crm-client.
#
#   SEED_DEMO_PASSWORD  password of every demo account; generated when unset
#   E2E_DB              database to drop and seed (default crm_e2e); must contain "e2e"
#   E2E_MONGO           replica set base URI (default mongodb://127.0.0.1:27017) and E2E_RS
#                       its replica set name (default rs0)
#   E2E_SEED_OUT        file that receives the seed output and otpauth URIs, mode 600
#
# Secrets go to that file only, never to the terminal. TOTP_ENC_KEY comes from the environment or
# the local .env; one is generated when neither has it (the database is dropped on every run).
set -euo pipefail
cd "$(dirname "$0")/.."

node_bin=$(ls -d "$HOME"/.local/opt/node-v22.*/bin 2>/dev/null | tail -n 1 || true)
if [ -n "$node_bin" ]; then export PATH="$node_bin:$PATH"; fi

E2E_DB="${E2E_DB:-crm_e2e}"
case "$E2E_DB" in
  *e2e*) ;;
  *) echo "e2e-server: E2E_DB must contain 'e2e' (got $E2E_DB)" >&2; exit 2 ;;
esac
export NODE_ENV=development
export PORT="${E2E_PORT:-4204}"
export APP_ORIGIN="${E2E_CLIENT_ORIGIN:-http://localhost:5304}"
export MONGO_URI="${E2E_MONGO:-mongodb://127.0.0.1:27017}/${E2E_DB}?replicaSet=${E2E_RS:-rs0}"
export COOKIE_SECURE=false
export CLIENT_DIST=

random() { node -e "console.log(require('crypto').randomBytes($1).toString('$2'))"; }

if [ -z "${SEED_DEMO_PASSWORD:-}" ]; then
  SEED_DEMO_PASSWORD="Mabuhay $(random 9 base64url) benta"
fi
export SEED_DEMO_PASSWORD
if [ -z "${TOTP_ENC_KEY:-}" ] && ! grep -q '^TOTP_ENC_KEY=.' .env 2>/dev/null; then
  TOTP_ENC_KEY=$(random 32 base64)
  export TOTP_ENC_KEY
fi

seed_out="${E2E_SEED_OUT:-$(mktemp -t crm-e2e-seed.XXXXXX)}"
umask 077
mkdir -p "$(dirname "$seed_out")"
: >"$seed_out"
chmod 600 "$seed_out"
export SEED_SECRETS_FILE="$seed_out"

npm run -s gen
# Only ever this one database: the name is checked above and again inside the script.
node --input-type=module -e "
  import mongoose from 'mongoose';
  const conn = await mongoose.createConnection(process.env.MONGO_URI).asPromise();
  if (conn.name !== '${E2E_DB}') throw new Error('refusing to drop ' + conn.name);
  await conn.dropDatabase();
  await conn.close();
"
if ! npx tsx src/seed/run.ts >>"$seed_out" 2>&1; then
  echo "e2e-server: seed failed; see $seed_out" >&2
  exit 1
fi
echo "e2e-server: ${E2E_DB} seeded; seed output in $seed_out"

exec npx tsx src/server.ts
