#!/usr/bin/env bash
# Production init/deploy: pull images, start the stack with an empty database
# (tables are created automatically by the backend), wait until healthy.
# Usage: scripts/prod-init.sh [env-file]   (default: .env.production)
# Set SKIP_PULL=1 to use images already present locally.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${1:-.env.production}"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f docker-compose.prod.yml)

[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE (copy from .env.production.example)"; exit 1; }
set -a; . "$ENV_FILE"; set +a
for v in REGISTRY IMAGE_TAG POSTGRES_PASSWORD APP_URL JWT_SECRET; do
  [ -n "${!v:-}" ] || { echo "$v is not set in $ENV_FILE"; exit 1; }
done
case "$POSTGRES_PASSWORD" in
  CHANGE_ME*|sentinel) echo "POSTGRES_PASSWORD must be changed from the example/default value"; exit 1;;
esac
case "$JWT_SECRET" in
  CHANGE_ME*) echo "JWT_SECRET must be changed from the example value"; exit 1;;
esac
[ "${#JWT_SECRET}" -ge 32 ] || { echo "JWT_SECRET must be at least 32 characters"; exit 1; }

[ "${SKIP_PULL:-0}" = "1" ] || "${COMPOSE[@]}" pull
"${COMPOSE[@]}" up -d

PORT="${HTTP_PORT:-80}"
echo "Waiting for the stack to become healthy ..."
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    echo "OK: ${APP_URL} (local http://127.0.0.1:${PORT}) is up with an empty, initialised database."
    exit 0
  fi
  sleep 5
done
echo "Timed out waiting for /api/health; check: ${COMPOSE[*]} logs"
exit 1
