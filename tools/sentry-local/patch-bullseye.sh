#!/bin/bash
# Debian 11 (bullseye) is EOL: packages moved to archive.debian.org.
# Patch the self-hosted helper Dockerfiles (jq, cron) to use the archive. Idempotent.
set -e
cd "${1:-$HOME/sentry-23.5.2}"
FIX='RUN if grep -qs bullseye /etc/os-release; then for f in /etc/apt/sources.list /etc/apt/sources.list.d/*.list; do [ -f "$f" ] \&\& sed -i -e "s|deb.debian.org/debian-security|archive.debian.org/debian-security|g" -e "s|security.debian.org/debian-security|archive.debian.org/debian-security|g" -e "s|deb.debian.org/debian|archive.debian.org/debian|g" "$f"; done; echo "Acquire::Check-Valid-Until \\"false\\";" > /etc/apt/apt.conf.d/99archive; fi # bullseye-archive-fix'
for df in jq/Dockerfile cron/Dockerfile; do
  grep -q 'bullseye-archive-fix' "$df" && { echo "already patched: $df"; continue; }
  # insert before the first RUN that uses apt-get
  line=$(grep -n 'apt-get' "$df" | head -1 | cut -d: -f1)
  # walk back to the RUN that starts that instruction
  start=$(head -n "$line" "$df" | grep -n '^RUN' | tail -1 | cut -d: -f1)
  sed -i "${start}i ${FIX}" "$df"
  echo "patched: $df (before line $start)"
done
grep -n 'bullseye-archive-fix' jq/Dockerfile cron/Dockerfile | cut -c1-120
