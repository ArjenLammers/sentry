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
| `setup-sentry.sh` + `setup-sentry.py` | sentry | Creates the superuser `admin@sentry.local` (random password in `~/sentry-admin-password` inside the distro), team `mendix`, projects `mendix-runtime` / `mendix-web` / `mendix-native`, and an API token. Writes `~/sentry-23.5.2-setup.json` with the DSNs and token |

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
