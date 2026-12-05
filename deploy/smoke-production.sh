#!/usr/bin/env bash
set -euo pipefail

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
fixture=$(mktemp -d)
project="vergissmich-check-$(basename "$fixture" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')"
compose=(docker compose --project-name "$project" --file "$repo/compose.production.yaml" --profile broker-mail)
mkdir "$fixture/secrets"
chmod 700 "$fixture"

export PRIVACY_CENTRAL_ENV_FILE="$fixture/central.env"
export PRIVACY_SCHEDULER_ENV_FILE="$fixture/scheduler.env"
export PRIVACY_ACCOUNT_ENV_FILE="$fixture/account.env"
export PRIVACY_API_ENV_FILE="$fixture/unused-api.env"
export PRIVACY_BROKER_ENV_FILE="$fixture/broker.env"
export PRIVACY_DISPATCH_ENV_FILE="$fixture/dispatch.env"
export PRIVACY_DRP_ENV_FILE="$fixture/unused-drp.env"
export PRIVACY_REPLY_ENV_FILE="$fixture/unused-reply.env"
export PRIVACY_ACCOUNT_RESEND_KEY_SOURCE="$fixture/secrets/account.key"
export PRIVACY_DISPATCH_KEYS_SOURCE="$fixture/secrets/dispatch.json"
export PRIVACY_RESEND_INBOUND_KEY_SOURCE="$fixture/secrets/unused-inbound.key"
export PRIVACY_API_HOST_PORT=0 PRIVACY_DISPATCH_HOST_PORT=0
export PRIVACY_APPLICATION_IMAGE="vergissmich-application:$project"

cleanup() {
  if (( $? != 0 )); then "${compose[@]}" logs --tail=20 >&2 || true; fi
  "${compose[@]}" down --volumes --remove-orphans >/dev/null 2>&1 || true
  docker image rm "$PRIVACY_APPLICATION_IMAGE" >/dev/null 2>&1 || true
  rm -rf -- "$fixture"
}
trap cleanup EXIT

cat > "$PRIVACY_CENTRAL_ENV_FILE" <<'EOF'
PRIVACY_PUBLIC_ORIGIN=https://product.example.invalid
PRIVACY_MANDATE_AGENT=Isolated Compose Check
EOF
printf '%s\n' 'PRIVACY_MAIL_COPY_RETENTION_DAYS=30' > "$PRIVACY_SCHEDULER_ENV_FILE"
printf '%s\n' 'PRIVACY_ACCOUNT_FROM=login@example.invalid' > "$PRIVACY_ACCOUNT_ENV_FILE"
cat > "$PRIVACY_BROKER_ENV_FILE" <<'EOF'
PRIVACY_DISPATCH_ENABLED=1
PRIVACY_FROM=service@example.invalid
PRIVACY_REPLY_TO=replies@example.invalid
EOF
printf '%s\n' 'isolated-check-account-credential' > "$PRIVACY_ACCOUNT_RESEND_KEY_SOURCE"
worker_token=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
printf '{"fixture":"%s"}\n' "$worker_token" > "$PRIVACY_DISPATCH_KEYS_SOURCE"
provider_fingerprint=$(node -p 'require("node:crypto").createHash("sha256").update("isolated-check-broker-credential").digest("hex")')
printf 'PRIVACY_DISPATCH_RESEND_SHA256=%s\n' "$provider_fingerprint" > "$PRIVACY_DISPATCH_ENV_FILE"
chmod 644 "$PRIVACY_ACCOUNT_RESEND_KEY_SOURCE" "$PRIVACY_DISPATCH_KEYS_SOURCE"

"${compose[@]}" up --build --wait --wait-timeout 75
api=$("${compose[@]}" port api 4387)
dispatch=$("${compose[@]}" port dispatch-api 4389)
[[ $api == 127.0.0.1:* && $dispatch == 127.0.0.1:* ]]

status() {
  curl --silent --show-error --max-time 4 --output /dev/null --write-out '%{http_code}' "$@"
}
host='Host: product.example.invalid'
[[ $(status --header "$host" "http://$api/healthz") == 204 ]]
[[ $(status --header "$host" "http://$api/") == 200 ]]
[[ $(status --header "$host" "http://$api/api/catalog") == 200 ]]
for path in /build/account.js /app.js /landing-motion.js /icons.js; do
  [[ $(status --header "$host" "http://$api$path") == 200 ]]
done
[[ $(status --header "$host" "http://$api/demo") == 404 ]]
[[ $(status --header "$host" "http://$api/api/state") == 401 ]]
[[ $(status "http://$dispatch/healthz") == 204 ]]
[[ $(status --header "Authorization: Bearer $worker_token" --header 'X-Dispatch-Worker: fixture' \
  --header 'Content-Type: application/json' --data "{\"providerKey\":\"$provider_fingerprint\"}" \
  "http://$dispatch/claim") == 204 ]]
"${compose[@]}" exec -T scheduler node -e 'if (process.env.PRIVACY_MAIL_COPY_RETENTION_DAYS !== "30") process.exit(1)'

"${compose[@]}" exec -T api node --input-type=module -e '
  import { DatabaseSync } from "node:sqlite";
  import assert from "node:assert/strict";
  const db = new DatabaseSync(process.env.PRIVACY_DATA + "/workspace.sqlite", { readOnly: true });
  const row = db.prepare("SELECT (SELECT COUNT(*) FROM spaces) AS profiles, (SELECT COUNT(*) FROM cases) AS cases, (SELECT COUNT(*) FROM jobs) AS jobs").get();
  assert.deepEqual(Object.values(row), [0, 0, 0]);
  db.close();
'
printf '%s\n' 'Produktions-Compose geprüft: Dienste bereit, frischer Datenträger leer, Demo gesperrt, Versandwarteschlange leer.'
