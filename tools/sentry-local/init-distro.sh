#!/bin/bash
# Base setup of a fresh Ubuntu distro for a Sentry test instance (run as root, once):
# user `sentry` with passwordless sudo, systemd on, no Windows PATH. Then: wsl --terminate <distro>; install-docker.sh.
set -e
id sentry >/dev/null 2>&1 || useradd -m -s /bin/bash sentry
echo 'sentry ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/sentry
chmod 440 /etc/sudoers.d/sentry
cat > /etc/wsl.conf <<'CONF'
[boot]
systemd=true
[user]
default=sentry
[interop]
appendWindowsPath=false
CONF
echo "initialized; now: wsl --terminate <distro>"
