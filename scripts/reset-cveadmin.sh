#!/usr/bin/env bash
# Reset the built-in cveadmin password from the server (no web login needed).
# Run from the project directory (where docker-compose.yml lives):
#   ./scripts/reset-cveadmin.sh
# The request goes through `docker compose exec` to the backend's loopback-only
# endpoint, so it is never reachable from the network. No restart required.
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
SERVICE="${BACKEND_SERVICE:-backend}"

read -r -s -p "新密碼 (至少 8 字元,含大小寫與符號): " PW1; echo
read -r -s -p "再次輸入新密碼: " PW2; echo

if [ "$PW1" != "$PW2" ]; then
  echo "兩次輸入不一致,已取消。" >&2
  exit 1
fi

# Password is sent on stdin, so it never appears in the process list or shell history.
if printf '%s' "$PW1" | docker compose -f "$COMPOSE_FILE" exec -T "$SERVICE" \
     wget -q -O- --header='Content-Type: text/plain; charset=UTF-8' --post-file=/dev/stdin \
     http://127.0.0.1:5173/internal/reset-cveadmin >/dev/null; then
  echo "cveadmin 密碼已重設,既有登入已失效,請以新密碼登入。"
else
  echo "重設失敗:請確認密碼至少 8 字元且含大小寫與符號,且 backend 容器正在執行。" >&2
  exit 1
fi
