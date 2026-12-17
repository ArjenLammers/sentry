#!/bin/bash
# All WSL2 distros share one network namespace. Give this distro's Docker its own subnets, so its bridges don't
# overlap with those the sentry-test (23.5.2) daemon created. Run as root.
set -e
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{
  "bip": "10.210.0.1/24",
  "default-address-pools": [{ "base": "10.211.0.0/16", "size": 24 }]
}
JSON
systemctl restart docker
docker network inspect bridge --format '{{(index .IPAM.Config 0).Subnet}}'
