#!/bin/bash
# Start self-hosted Sentry 23.5.2 with all services, including the transaction consumers
# (needed to verify the performance actions, 2.0.2/3.0.1). install.sh created every Kafka topic and
# Snuba migration, so starting the services up-trimmed.sh leaves out is enough. Lighter: up-trimmed.sh.
set -e
cd ~/sentry-23.5.2
docker compose up -d
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
