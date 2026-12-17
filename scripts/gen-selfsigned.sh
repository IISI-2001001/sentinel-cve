#!/usr/bin/env bash
# Generate a self-signed certificate for the frontend Nginx into ./certs (git-ignored).
# Usage: scripts/gen-selfsigned.sh <host-or-ip> [more hosts/IPs ...]
#   e.g. scripts/gen-selfsigned.sh cve.example.com 203.0.113.10
# Env: DAYS (default 365), OUT_DIR (default ./certs), FORCE=1 to overwrite.
# To use a real certificate instead, just place server.crt / server.key in the same directory.
set -euo pipefail
cd "$(dirname "$0")/.."

[ $# -ge 1 ] || { echo "Usage: $0 <host-or-ip> [more ...]"; exit 1; }
OUT_DIR="${OUT_DIR:-certs}"
DAYS="${DAYS:-365}"
mkdir -p "$OUT_DIR"
if [ -f "$OUT_DIR/server.crt" ] && [ "${FORCE:-0}" != "1" ]; then
  echo "$OUT_DIR/server.crt already exists (set FORCE=1 to overwrite)"; exit 1
fi

SAN="DNS:localhost,IP:127.0.0.1"
for h in "$@"; do
  if [[ "$h" =~ ^[0-9.]+$ ]]; then SAN="$SAN,IP:$h"; else SAN="$SAN,DNS:$h"; fi
done

openssl req -x509 -nodes -newkey rsa:2048 -days "$DAYS" \
  -keyout "$OUT_DIR/server.key" -out "$OUT_DIR/server.crt" \
  -subj "/CN=$1" -addext "subjectAltName=$SAN"
# The nginx worker image reads the key as root; keep it private on the host.
chmod 600 "$OUT_DIR/server.key"
chmod 644 "$OUT_DIR/server.crt"
echo "Created $OUT_DIR/server.crt and $OUT_DIR/server.key (SAN: $SAN, valid $DAYS days)"
