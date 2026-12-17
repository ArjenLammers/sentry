#!/bin/bash
set -e
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release
echo "OS: $PRETTY_NAME ($VERSION_CODENAME)"
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
cat /etc/apt/sources.list.d/docker.list
apt-get update -qq
apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
usermod -aG docker sentry
systemctl enable --now docker >/dev/null 2>&1
docker version --format "docker {{.Server.Version}}"
docker compose version
