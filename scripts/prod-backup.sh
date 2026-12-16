#!/usr/bin/env bash
# Dumps the production database to a timestamped, compressed file.
# Usage: scripts/prod-backup.sh [output-dir] [env-file]
# Restore: gunzip -c <file> | docker exec -i sentinel-cve-db psql -U <user> -d <db>
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:-./backups}"
ENV_FILE="${2:-.env.production}"
set -a; . "$ENV_FILE"; set +a
mkdir -p "$OUT"
FILE="$OUT/sentinel_cve_$(date +%Y%m%d_%H%M%S).sql.gz"
docker exec sentinel-cve-db pg_dump -U "${POSTGRES_USER:-sentinel}" "${POSTGRES_DB:-sentinel_cve}" | gzip > "$FILE"
echo "Backup written: $FILE"
