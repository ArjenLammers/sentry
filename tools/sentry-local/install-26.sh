#!/bin/bash
# Install (or re-install with another profile) of self-hosted Sentry 26.11.0, profile feature-complete by default (run as user sentry in the
# sentry-test-26 distro; see README). It must NOT share a Docker daemon with 23.5.2: self-hosted uses fixed,
# global volume names (sentry-postgres, sentry-data, ...) and its install would migrate 23.5.2's database.
#   - checkout:      ~/sentry-26.11
#   - port:          9200 (23.5.2 uses 9100; port 9000 is taken by a local proxy on this PC)
set -e
VERSION=${VERSION:-26.11.0}
# feature-complete: transactions/spans are stored (needed to verify the performance actions, 2.0.2/3.0.1).
# errors-only: lighter, was used up to 3.0.0. Re-running with another PROFILE keeps the data.
PROFILE=${PROFILE:-feature-complete}
DIR=~/sentry-26.11

other_install=no
[ -d ~/sentry-23.5.2 ] && other_install=yes
if docker volume inspect sentry-postgres >/dev/null 2>&1 && [ ! -d "$DIR" ]; then other_install=yes; fi
if [ "$other_install" = yes ]; then
  echo "refusing: this Docker daemon already has a Sentry install (shared volume names); use the sentry-test-26 distro" >&2
  exit 1
fi

if [ ! -d "$DIR" ]; then
  git clone --depth 1 -b "$VERSION" https://github.com/getsentry/self-hosted "$DIR"
fi
cd "$DIR"

set_env() { # key value: replace or append in .env
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi
}
set_env COMPOSE_PROFILES "$PROFILE"
set_env SENTRY_BIND 9200
grep -E "^(COMPOSE_PROFILES|COMPOSE_PROJECT_NAME|SENTRY_BIND|SENTRY_IMAGE)=" .env
# Sentry 24+ checks the Origin of browser logins (Django 4); without this the UI login fails with a 403.
grep -q '^CSRF_TRUSTED_ORIGINS' sentry/sentry.conf.py ||
  echo 'CSRF_TRUSTED_ORIGINS = ["http://localhost:9200", "http://127.0.0.1:9200"]' >> sentry/sentry.conf.py

./install.sh --skip-user-creation --skip-commit-check --no-report-self-hosted-issues
docker compose up -d
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
