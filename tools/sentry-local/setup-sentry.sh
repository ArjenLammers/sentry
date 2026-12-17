#!/bin/bash
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
# SENTRY_DIR: checkout (default ~/sentry-23.5.2); SENTRY_URL: public URL; output ~/<checkout>-setup.json
SENTRY_DIR=${SENTRY_DIR:-~/sentry-23.5.2}
cd "$SENTRY_DIR"
OUT=~/$(basename "$SENTRY_DIR")-setup.json
PWFILE=~/sentry-admin-password
[ -f "$PWFILE" ] || (head -c 18 /dev/urandom | base64 | tr -d '/+=' > "$PWFILE"; chmod 600 "$PWFILE")
docker compose exec -T web sentry createuser --email admin@sentry.local --password "$(cat $PWFILE)" --superuser --no-input 2>&1 | tail -2 | grep -v "exists, use --force-update" || true
docker compose exec -T -e SENTRY_URL="${SENTRY_URL:-http://localhost:9100}" web sentry shell < "$HERE/setup-sentry.py" 2>/dev/null | grep '^SETUP_JSON=' | sed 's/^SETUP_JSON=//' > "$OUT"
sed -E 's/("api_token": ")[^"]+/\1***/' "$OUT"
