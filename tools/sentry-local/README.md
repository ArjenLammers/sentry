# Local self-hosted Sentry (test target)

Scripts to run self-hosted Sentry in a dedicated, disposable WSL2 distro `sentry-test`. Background and decisions are in `docs/MIGRATION_PLAN.md` (§4 "Host" and Phase 1).

Everything (Docker, images, volumes, Sentry checkouts, admin password) lives inside the distro's virtual disk at `D:\wsl\sentry-test`. Nothing on Windows is changed.

## Scripts

| Script | Runs as | What it does |
|---|---|---|
| `install-docker.sh` | root | Docker Engine + Compose plugin from Docker's apt repo; adds user `sentry` to the `docker` group |
| `patch-bullseye.sh [dir]` | sentry | Debian 11 (bullseye) is EOL and its packages moved to `archive.debian.org`. Patches the self-hosted `jq` and `cron` Dockerfiles to use the archive. Idempotent. Required for 23.5.2 |
| `start-sentry.cmd` / `stop-sentry.cmd` | Windows | **Use these day to day.** Start: hidden keep-alive process + `up-trimmed.sh`. Stop: end the keep-alive and terminate the distro (data is kept). See "Why a keep-alive" below |
| `up-trimmed.sh` | sentry | Starts 23.5.2 **without** the transaction, session, replay and GeoIP services (23 of 32 services), with `--no-deps` in dependency order. Fallback for the full stack: `docker compose up -d` |
| `init-distro.sh` | root | Base setup of a fresh distro: user `sentry` (passwordless sudo), systemd on, no Windows PATH |
| `setup-sentry.sh` + `setup-sentry.py` | sentry | Creates the superuser `admin@sentry.local` (random password in `~/sentry-admin-password` inside the distro), team `mendix`, projects `mendix-runtime` / `mendix-web` / `mendix-native`, and an API token. Writes `~/<checkout>-setup.json` with the DSNs and token. For 26.11: `SENTRY_DIR=~/sentry-26.11 SENTRY_URL=http://localhost:9200` |

Run them from Windows. `MSYS_NO_PATHCONV=1` stops Git Bash from rewriting `/mnt/...` paths:

```sh
R=/mnt/d/projects/SentryTest-main/tools/sentry-local
MSYS_NO_PATHCONV=1 wsl.exe -d sentry-test -u root -- bash $R/install-docker.sh
MSYS_NO_PATHCONV=1 wsl.exe -d sentry-test -- bash $R/up-trimmed.sh
```

Pass a script file rather than an inline `bash -c '...'`: quoting through `wsl.exe` loses `$variables`.

## From scratch

```powershell
wsl --install Ubuntu-24.04 --name sentry-test --location D:\wsl\sentry-test --no-launch
```
Then, as root in the distro:
- create user `sentry`, with passwordless sudo
- write `/etc/wsl.conf`: `[boot] systemd=true`, `[user] default=sentry`, `[interop] appendWindowsPath=false`
- `wsl --terminate sentry-test`
- run `install-docker.sh`

As `sentry`:
```sh
git clone --depth 1 -b 23.5.2 https://github.com/getsentry/self-hosted ~/sentry-23.5.2
bash $R/patch-bullseye.sh ~/sentry-23.5.2
sed -i 's/^SENTRY_BIND=.*/SENTRY_BIND=9100/' ~/sentry-23.5.2/.env   # port 9000 is taken by a local proxy
cd ~/sentry-23.5.2 && ./install.sh --skip-user-creation --skip-commit-check --no-report-self-hosted-issues
bash $R/up-trimmed.sh       # from Windows, use start-sentry.cmd instead (keeps the distro alive)
bash $R/setup-sentry.sh
```

**Port 9000 is taken by a local proxy** on this PC, on all interfaces, so Sentry binds to 9100.

Sentry UI: http://localhost:9100 (WSL forwards localhost), user `admin@sentry.local`. The password is in `~/sentry-admin-password` inside the distro. Android emulator: `10.0.2.2:9100`.

## Why a keep-alive
WSL shuts a distro down about 15 s after the last `wsl.exe` process exits (`instanceIdleTimeout` in the **global** `.wslconfig`). Docker running under systemd doesn't count as activity, so Sentry would keep restarting, and Kafka then trips over its stale ZooKeeper registration for about 30 s. Changing the global setting would touch all WSL distros, so instead `start-sentry.cmd` starts a hidden `wsl -d sentry-test --exec sleep infinity`. `stop-sentry.cmd` ends it.

## Gotchas found during setup
- Debian 11 (bullseye) is EOL, so the stock 23.5.2 install fails on `apt-get` (404). Run `patch-bullseye.sh` first.
- Don't use `docker compose run` against the trimmed stack: it starts the trimmed services as dependencies. Use `docker compose exec` (as `setup-sentry.sh` does).
- `setup-sentry.py` marks the first-run setup wizard as completed (`sentry:version-configured`). Without that, every UI page shows "Welcome to Sentry".

## Pause, resume, teardown

| | Command |
|---|---|
| Start / resume | `tools\sentry-local\start-sentry.cmd` |
| Pause (frees RAM, keeps data) | `tools\sentry-local\stop-sentry.cmd` |
| Remove everything | `wsl --unregister sentry-test`, then delete `D:\wsl\sentry-test` if it's left behind |

## Second instance: Sentry 26.11 (`errors-only`) in its own distro `sentry-test-26`

**Never install a second self-hosted Sentry next to another one on the same Docker daemon.** Self-hosted uses fixed, global volume names (`sentry-postgres`, `sentry-data`, `sentry-redis`, `sentry-kafka`, `sentry-clickhouse`, all `external: true`), whatever `COMPOSE_PROJECT_NAME` says. The 26.11 installer would reuse 23.5.2's volumes, upgrade its Postgres (`install/upgrade-postgres.sh`) and migrate its database. (Found on 2026-12-16: a first attempt in `sentry-test` was stopped at the image build, before any migration; 23.5.2 is intact.) `install-26.sh` refuses to run on a daemon that already has a Sentry install.

| Script | Runs as | What it does |
|---|---|---|
| `docker-pools-26.sh` | root | All WSL2 distros share one network namespace. Gives this distro's Docker its own subnets (`10.210.0.0/24`, pools `10.211.0.0/16`) so its bridges can't overlap with those of `sentry-test` |
| `install-26.sh` | sentry | Clones 26.11.0 into `~/sentry-26.11`, sets `COMPOSE_PROFILES=errors-only` and `SENTRY_BIND=9200` in `.env`, runs `install.sh` |
| `up-26.sh` | sentry | `docker compose up -d` (profile from `.env`) |
| `start-sentry-26.cmd` / `stop-sentry-26.cmd` | Windows | As `start-sentry.cmd` / `stop-sentry.cmd`, for `sentry-test-26`. **Run only one instance at a time**: stop the other first |

From scratch:
```powershell
wsl --install Ubuntu-24.04 --name sentry-test-26 --location D:\wsl\sentry-test-26 --no-launch
```
```sh
R=/mnt/d/projects/SentryTest-main/tools/sentry-local
MSYS_NO_PATHCONV=1 wsl.exe -d sentry-test-26 -u root -- bash $R/init-distro.sh
wsl.exe --terminate sentry-test-26
MSYS_NO_PATHCONV=1 wsl.exe -d sentry-test-26 -u root -- bash $R/install-docker.sh
MSYS_NO_PATHCONV=1 wsl.exe -d sentry-test-26 -u root -- bash $R/docker-pools-26.sh
tools\sentry-local\stop-sentry.cmd          # stop 23.5.2
tools\sentry-local\start-sentry-26.cmd      # keep-alive (the first `up` fails until installed)
MSYS_NO_PATHCONV=1 wsl.exe -d sentry-test-26 -- bash $R/install-26.sh
MSYS_NO_PATHCONV=1 wsl.exe -d sentry-test-26 -- env SENTRY_DIR=/home/sentry/sentry-26.11 SENTRY_URL=http://localhost:9200 bash $R/setup-sentry.sh
```
Sentry UI: http://localhost:9200 (Android emulator: `10.0.2.2:9200`). Remove: `wsl --unregister sentry-test-26`.
