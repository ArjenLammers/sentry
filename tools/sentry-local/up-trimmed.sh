#!/bin/bash
# Start self-hosted Sentry 23.5.2 without transaction/session/replay/geoip services.
# Full stack fallback: docker compose up -d
set -e
cd ~/sentry-23.5.2
INFRA="smtp memcached redis postgres zookeeper kafka clickhouse"
SNUBA="snuba-api snuba-consumer snuba-outcomes-consumer snuba-replacer snuba-subscription-consumer-events symbolicator symbolicator-cleanup"
SENTRY="web cron worker ingest-consumer post-process-forwarder-errors subscription-consumer-events sentry-cleanup relay nginx"
# Not started: snuba-transactions-consumer snuba-subscription-consumer-transactions
#   post-process-forwarder-transactions subscription-consumer-transactions
#   snuba-sessions-consumer snuba-subscription-consumer-sessions
#   snuba-replays-consumer ingest-replay-recordings geoipupdate
docker compose up -d --no-deps $INFRA
echo "waiting for infra health..."
for i in $(seq 1 60); do
  unhealthy=$(docker compose ps --format '{{.Service}} {{.Health}}' $INFRA | grep -v -E ' (healthy|)$' || true)
  [ -z "$unhealthy" ] && break
  sleep 5
done
docker compose ps --format '{{.Service}} {{.Health}}' $INFRA
docker compose up -d --no-deps $SNUBA
sleep 10
docker compose up -d --no-deps $SENTRY
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
