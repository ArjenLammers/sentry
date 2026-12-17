#!/bin/bash
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
cd ~/sentry-23.5.2
PWFILE=~/sentry-admin-password
[ -f "$PWFILE" ] || (head -c 18 /dev/urandom | base64 | tr -d '/+=' > "$PWFILE"; chmod 600 "$PWFILE")
docker compose exec -T web sentry createuser --email admin@sentry.local --password "$(cat $PWFILE)" --superuser --no-input 2>&1 | tail -2 | grep -v "exists, use --force-update" || true
docker compose exec -T -e SENTRY_URL="${SENTRY_URL:-http://localhost:9100}" web sentry shell < "$HERE/setup-sentry.py" 2>/dev/null | grep '^SETUP_JSON=' | sed 's/^SETUP_JSON=//' > ~/sentry-23.5.2-setup.json
cat ~/sentry-23.5.2-setup.json
