#!/bin/bash
# Start self-hosted Sentry 26.11 (profile from .env, see install-26.sh) in the sentry-test-26 distro.
set -e
cd ~/sentry-26.11
docker compose up -d
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
