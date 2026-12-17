#!/bin/bash
# Start self-hosted Sentry 26.11 (errors-only profile, set in .env) in the sentry-test-26 distro.
set -e
cd ~/sentry-26.11
docker compose up -d
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
