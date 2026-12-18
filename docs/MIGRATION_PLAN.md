# Sentry module – migration plan (Mendix 9.24 → 10.24.1 React client → newest Sentry)

> The test evidence folders referred to below (`docs/e2e-results/...`: screenshots, event dumps, run logs) are kept outside this public repository. The compatibility matrix and run ids are in [COMPATIBILITY.md](COMPATIBILITY.md).

_Drafted 2026-12-16, revised the same day: the performance (tracing) functionality is dropped, and the local Sentry setup is slimmed down. Versions and dates were checked against npm, Maven Central, GitHub (getsentry/self-hosted, mendix/native-template) and the SDK changelogs on that date._

---

## 1. Baseline: what ships today

| Component | Where | Version | Released |
|---|---|---|---|
| Mendix | `Sentry.mpr` | 9.24.0 (classic/Dojo web client) | – |
| Web SDK | `javascriptsource/sentry/actions/node_modules/@sentry/browser` | **7.52.0** | 2023-05-15 |
| Native SDK | `widgets.src/js` + Native Template + `javascriptsource/.../@sentry/react-native` | **@sentry/react-native 5.5.0** (JS core 7.52.0) | 2023-05-16 |
| Runtime (Java) SDK | `userlib/sentry-4.3.0.jar` (+ `gson-2.8.5.jar`) | **io.sentry:sentry 4.3.0** | 2021-03-05 |
| Native Template (9.24) | – | 7.x (React Native 0.70.7) | – |
| Last release | `releases/Sentry-1.4.mpk` | 1.4 | 2023-05-30 |
| Widget | `widgets/mendix.Sentry.mpk` (source `widgets.src/js`, `package.json` says 2.0.0) | – | 2023-05-31 |

Note: the README says the runtime uses "Sentry 5.5.0", but the jar is 4.3.0. Fix this in the next release's README.

**Release structure to keep:** the module package `Sentry-<ver>.mpk` holds:
- the `Sentry` module
- `javasource/sentry/**`
- `javascriptsource/sentry/actions/**`, including a vendored `node_modules`
- `userlib/*.RequiredLib.Sentry` jars

It is accompanied by the native widget `mendix.Sentry.mpk`, built with `npm run release` in `widgets.src/js`, and the README's Native Template install instructions (`npm install @sentry/react-native@x` + wizard).

### 1.1 Scope decision: performance functionality is removed

> **Reversed on 2026-12-18** (user): the performance actions come back in **2.0.2** and **3.0.1**, see [Phase 10](#phase-10-performance-actions-back-202-and-301). The text below is the 2.0.0 decision as it was made.

The module's performance (tracing) features are **dropped in release 2.0.0**. 2.0.0 is already a breaking release (Mendix 10.24 minimum, React client widgets), so apps have to touch their model anyway.

What is removed:

| Layer | Items |
|---|---|
| JS actions (`javascriptsource/sentry/actions`) | `StartTransaction`, `StartChild`, `FinishChild`, `FinishTransaction`, `Runtime_StartTransaction` |
| Java actions (`javasource/sentry/actions`) | `Runtime_StartTransaction`, `Runtime_StartChild`, `Runtime_FinishChild`, `Runtime_FinishTransaction`, plus the static transaction maps / ThreadLocal handling they use (see commit 7aaaa3c) |
| Domain model | `RuntimeConfiguration.TracesSampleRate` (and the matching Web/Native attribute, if present). Remove the `setTracesSampleRate` call in `InitializeSentry.java` |
| Administration UI | the TracesSampleRate inputs |
| Test harness (MyFirstModule) | `IVK_PerformanceTest`, `IVK_PerformanceError`, `IVK_WebPerformance`, `IVK_SynchPerformance` and their buttons |
| SDK init | Web: no `BrowserTracing` / `browserTracingIntegration`. Native: no `tracesSampleRate`, so `@sentry/react-native` does no automatic app-start / navigation tracing. Java: no `tracesSampleRate` |

What remains in scope:
- error capture
- log redirection with level threshold (runtime, web and native)
- breadcrumbs, tags, user, flush
- server-side and user-specific configuration

Release notes for 2.0.0 must list the removed actions. Apps calling them will get model errors after importing 2.0.0, and must delete those calls.

---

## 2. Targets

| Component | Phase 3–5 (release **2.0.0**) | Phase 7–9 (release **3.0.0**) |
|---|---|---|
| Mendix | 10.24.1, React client = **Yes** | same |
| Native Template | 14.x (≥ 14.1.3; React Native 0.77.3), as required for Mendix ≥ 10.24.0 | same |
| Web SDK | 7.52.0 (unchanged) | **@sentry/browser 10.78.x**, same version as RN's `@sentry/core` (decided; see §3.3) |
| Native SDK | 5.5.0 (unchanged, if it builds on RN 0.77, see risks) | **@sentry/react-native 8.39.0** (core 10.78.0) |
| Java SDK | 4.3.0 (unchanged) | **io.sentry:sentry 8.68.0** (9.0 is alpha; 9.x needs Java 11+, fine on Java 21) |
| Performance features | **removed** (§1.1) | – |
| Local Sentry (reference) | **self-hosted 23.5.2, trimmed** (2023-05-31, matches the 7.52 / 5.5.0 SDKs and release 1.4). See §4 Phase 1 | – |
| Local Sentry (newest) | – | **self-hosted 26.11.0, `errors-only` profile**, fresh install |

Studio Pro **10.24.1.74050** is installed in `D:\apps\Mendix\10.24.1.74050` (`modeler\studiopro.exe`, `mx.exe`, `mxbuild.exe`). It's the same build as the MxBuild used for the dry-run conversion (also cached in `~/.mxcli/mxbuild/10.24.1.74050`). The 9.24 project is not run (Phase 2 skipped); the reference result comes from Phase 4.

**Sentry server upgrades are out of scope.** Customers run and upgrade their own Sentry (or use sentry.io). This plan only uses two fixed server versions as **test targets**, to show which module releases work against which servers. It doesn't test or document server upgrade paths.

---

## 3. Client ↔ server compatibility

Because performance is dropped, compatibility only concerns **error and message events, breadcrumbs, tags, user, and client reports/outcomes**. Old and new SDKs send all of these through the same envelope endpoint. Transactions and spans, where the protocol and the UI changed the most, are out of scope.

### 3.1 Documented minimum self-hosted versions per SDK line (newer SDK → older server)

| SDK line | Min. self-hosted | Source |
|---|---|---|
| Java `sentry` ≥ 6.0 | 21.9.0 (client reports; otherwise set `sendClientReports=false`) | sentry-java CHANGELOG |
| Java `sentry` 7.x / **8.x** | **22.12.0** | sentry-java CHANGELOG 7.0.0 / 8.0.0 |
| JS `@sentry/browser` 8.x, 9.x, **10.x** | **24.4.2** | JS migration guides v7→v8, v8→v9, v9→v10 |
| JS `@sentry/browser` **11.x** | **26.4.2** | JS MIGRATION.md (v11) |
| `@sentry/react-native` ≥ 4.6 | 21.9.0 | RN CHANGELOG |
| `@sentry/react-native` 6.x | 24.4.2 | RN CHANGELOG 7.0.0 |
| `@sentry/react-native` 7.x | 25.2.0 | RN CHANGELOG 7.0.0 |
| `@sentry/react-native` **8.x** | **25.11.1** (Sentry CLI v3, used for source-map / debug-file upload) | RN CHANGELOG 8.0.0 |

Sentry's wording is "lower versions may continue to work but are not supported". In practice basic error/message ingestion usually still works. Newer envelope item types and features (feedback screenshots, span-first data, logs, replays, CLI uploads) are what break. None of those are used by this module.

### 3.2 Matrix for this module

| SDKs ↓ / Server → | self-hosted 23.5.2 | self-hosted 26.11.0 (`errors-only`) |
|---|---|---|
| **Current** (browser 7.52, RN 5.5.0, Java 4.3.0) | ✅ matching era | ✅ expected (low risk, errors only); **verified** in Phase 6 |
| **Newest** (browser 10.x, RN 8.39, Java 8.68) | Java ✅ (≥ 22.12.0). Browser 10 / RN 8: officially unsupported (< 24.4.2 / < 25.11.1). Errors probably arrive; RN source-map upload via CLI v3 won't. Probed in Phase 8 | ✅ supported |

**Old SDK → new server (backward compatibility).** Sentry publishes no minimum *SDK* version for self-hosted. Relay keeps accepting the legacy `/store/` endpoint and the envelope endpoint the old SDKs use, and sentry.io still takes error traffic from SDKs this old. Java 4.3.0 predates client reports; that's harmless, the server just gets none. Now that transactions are out of scope, this direction is low risk.

**New SDK → old server (forward compatibility).** Only Java 8.x is officially supported on 23.5.2. For release 3.0.0, document the minimum server as **25.11.1** (browser 10 / RN 8; driven by RN 8's CLI v3).

**Where users actually report to:** most users of a Marketplace module probably use **sentry.io (SaaS)**, which always runs the newest version. For them only "module → newest server" matters, and the 26.11 runs cover it. 23.5.2 matters only for users on an old self-hosted install (see the open decision in §6).

### 3.3 Keep the web and native JS SDK lines aligned
`javascriptsource/sentry/actions/node_modules` is shared by the web actions (`@sentry/browser`) and the native actions (`@sentry/react-native`). `@sentry/react-native` 8.39.0 pins `@sentry/core` **10.78.0**, but the newest `@sentry/browser` is **11.27.0** (core 11.x). Mixing them gives two copies of `@sentry/core`, duplicated scope/hub state, and a larger bundle.
**Recommendation:** pin `@sentry/browser` to the 10.x version that matches RN's core (10.78.0). Move to browser 11 only when a React Native SDK on core 11 ships. As a side effect, the minimum server drops from 26.4.2 to 25.11.1.

---

## 4. Plan

Each phase has an **exit criterion**. The e2e checklist in §5 is the yardstick for "works".

### Local Sentry: why it's big, and how to keep it small

Self-hosted Sentry is the sentry.io SaaS architecture packaged for one machine. Each process gets its own container, so it can be scaled separately; most containers run the same three images (sentry, snuba, relay) with different commands. Data flow:

- **Relay** (ingest) → **Kafka** → **ingest consumers** (Python)
- **Postgres** holds metadata.
- **Snuba consumers**, one per dataset (errors, transactions, sessions, replays, outcomes, metrics, profiles, spans), write to **ClickHouse**. The **Snuba API** queries it.
- Supporting services: post-process forwarders (grouping, alerts), subscription consumers (metric alerts), replacer (merges/deletes), symbolicator (stack traces), task workers, cron, cleanup, nginx, redis, memcached.

Measured from the release compose files:

| | Services | Min. RAM (install check) |
|---|---|---|
| 23.5.2 (no profiles) | 32 | 3.8 GB hard, 7.8 GB recommended |
| 23.5.2 **trimmed** (this plan) | 23 | measured: ~1.6 GB containers idle (2.7 GB distro) |
| 26.11.0 `feature-complete` (default) | 53 | 14 GB |
| 26.11.0 **`errors-only`** (`COMPOSE_PROFILES=errors-only`, available since 24.8.0) | 28 | **7 GB** |

The core can't be cut: Kafka (+ ZooKeeper on 23.5), ClickHouse, Postgres, Redis, Sentry web/worker, Relay, Snuba API and the errors consumer. Those set the floor of about 5 GB.

**Approach (three tiers):**
1. **Daily dev and e2e iterations: a lightweight event sink** (tens of MB). Either a small **envelope recorder** of our own that stores every envelope the SDKs send, as JSON per run, or **Bugsink** (single container, accepts Sentry SDK events). The recorder has an extra advantage: e2e assertions check exactly what the SDK sent, and don't depend on Sentry's REST API, which differs between 23.5 and 26.x. This tier does **not** prove compatibility with real Sentry.
2. **Compatibility runs: real Sentry**, 23.5.2 trimmed and 26.11 `errors-only`. Run them **one at a time** (`docker compose stop` the other), never in parallel.
3. Because they run one at a time, the host needs about **8 GB** for the Linux VM instead of 16 GB.

### Host: a dedicated, disposable WSL2 distro

**Decision:** Sentry runs in its **own WSL2 distro `sentry-test`** with Docker Engine. Everything (Docker, images, volumes, Sentry checkouts) lives inside that distro's virtual disk, so a single command removes all of it.

Facts on this machine (checked 2026-12-16):
- WSL 2.6.3, which supports `--name` / `--location` on install.
- All WSL distros share one VM, which already has **15 GB RAM** (the default: 50 % of 31.6 GB). That's enough for one Sentry stack at a time, so **no global `.wslconfig` change is needed**. Nothing outside the distro needs reverting at teardown.
- `podman-machine-default` is a WSL distro in the same VM. Stop it (`podman machine stop`) during Sentry runs to free memory.
- Disk: 407 GB free on D:. Expect the distro to grow to about 30–50 GB (images + ClickHouse/Kafka data for both versions).

**Setup:**
```powershell
wsl --install Ubuntu-24.04 --name sentry-test --location D:\wsl\sentry-test --no-launch
wsl -d sentry-test          # first start: create the Linux user
```
Inside the distro:
- Enable systemd in `/etc/wsl.conf` (`[boot] systemd=true`). This is per-distro config.
- Install Docker Engine + the Compose plugin from Docker's apt repo (not Docker Desktop).
- Add the user to the `docker` group.
- Clone the self-hosted checkouts into the Linux filesystem (`~/sentry-23.5.2`, `~/sentry-26.11`), not under `/mnt/d`. That's much faster, and it means they disappear with the distro.

**Networking:**
- WSL forwards `localhost` ports to Windows, so `http://localhost:9000` works for the Mendix runtime and the browser.
- The Android emulator reaches it via `10.0.2.2:9000`.
- A physical device needs the Windows LAN IP plus `netsh interface portproxy` (or `networkingMode=mirrored`, which is a global `.wslconfig` setting; avoid it unless needed).

**Pause / resume:** `wsl --terminate sentry-test` stops the distro and frees its RAM. The data stays. The next `wsl -d sentry-test` brings it back, and Docker restarts the stack (`restart: unless-stopped`).

**Teardown (complete):**
```powershell
wsl --terminate sentry-test
wsl --unregister sentry-test        # deletes the distro and its ext4.vhdx (all images, volumes, data)
Remove-Item D:\wsl\sentry-test -Recurse -Force   # if the empty folder remains
```
Also remove any `netsh interface portproxy` rules that were added for physical devices. Nothing else on Windows is touched.

### Phase 0: Preparation
1. ✅ done: branch `migration/10.24`, tag `baseline-9.24`. Commit or branch the current working tree. There are many uncommitted changes: the `@sentry/*` 7.52 upgrade, `Flush.js`, `Sentry.mpr`, untracked `releases/*.mpk`. Tag it `baseline-9.24`.
2. Fix the known file-level bugs (no Studio Pro needed):
   - `InitWebSentryAPI.js` uses `window.MENDIMENDIXLOGLEVEL`; it should be `window.MENDIXLOGLEVEL`. As written, the web log-level filter never applies. ✅ fixed
   - `InitWebSentryAPI.js` used `SentryAPI.Severity.*`. That enum no longer exists in `@sentry/browser` 7.x (it did in the previously committed 6.2.1), so every redirected web log threw a TypeError. Now uses string levels, like the native widget: `critical` → `'fatal'`, `trace` → `'debug'`. ✅ fixed
   - README: the runtime SDK version is 4.3.0, and the `Sentry.Web_Configuration` snippet mentioned there is actually `Sentry.Administration`. ✅ fixed
3. Build the **envelope recorder** (tier 1): a small HTTP service accepting `POST /api/<project>/envelope/` and `/store/`. It decompresses gzip, stores the items per `e2e.run` tag and returns 200. The DSN points at it during development. ✅ done: `tools/envelope-recorder/` (Python stdlib, self-tests, verified with the real Java SDK 4.3.0).

The 9.24 project is **not run** (decision 2026-12-16: no 9.24 reference). Model changes, such as the test triggers and the run id, happen after the conversion, in Phase 3.

**Exit:** the baseline is tagged, and the recorder accepts a `curl`-posted envelope. ✅ Phase 0 complete (2026-12-16).

### Phase 1: Local Sentry matching the shipped SDKs (self-hosted **23.5.2**, trimmed)
- `git clone -b 23.5.2 https://github.com/getsentry/self-hosted`, then `./install.sh --skip-user-creation` (create the admin user afterwards).
- **Trim with a `docker-compose.override.yml`.** Drop these 9 services, which only serve transactions, sessions, replays or GeoIP:
  - `snuba-transactions-consumer`, `snuba-subscription-consumer-transactions`, `post-process-forwarder-transactions`, `subscription-consumer-transactions`
  - `snuba-sessions-consumer`, `snuba-subscription-consumer-sessions`
  - `snuba-replays-consumer`, `ingest-replay-recordings`
  - `geoipupdate`
  - The shared `x-sentry-defaults` block lists the transaction and session consumers under `depends_on`. The override has to redefine `depends_on` for the Sentry services with `!reset` (needs Compose ≥ 2.24), then start the remaining services explicitly: `docker compose up -d nginx relay web worker cron ingest-consumer post-process-forwarder-errors subscription-consumer-events snuba-api snuba-consumer snuba-outcomes-consumer snuba-replacer snuba-subscription-consumer-events symbolicator symbolicator-cleanup sentry-cleanup` (+ infra pulled in via `depends_on`).
  - Keep `symbolicator`: it's cheap, and React Native events may route through it.
  - Measure RAM with `docker stats` and record it here.
  - Fallback if trimming causes errors in the web UI or worker logs: run the full 23.5.2 stack (7.8 GB recommended). It fits the 15 GB WSL VM, since it never runs at the same time as 26.11.
- Everything runs inside the `sentry-test` WSL distro (see "Host" above).
- Create the org, then projects `mendix-runtime` (Java), `mendix-web` (Browser JS) and `mendix-native` (React Native), and note the DSNs.
- Networking:
  - DSN host for the runtime and web: `localhost:9000`.
  - Android emulator: `10.0.2.2:9000`. Physical device: the host's LAN IP.
  - Android blocks cleartext HTTP in release builds. Either allow it via `network_security_config` in the template, or put a TLS reverse proxy (e.g. Caddy) in front.
- Create an **auth token** (scopes: `project:read`, `event:read`, `org:read`) for the e2e assertions.

**Exit:** a test event sent via `curl` to the store endpoint shows up in each project, and memory use is recorded.

**✅ Phase 1 done (2026-12-16).** Evidence: docs/e2e-results/phase1-smoke/summary.md. Scripts and how-to: `tools/sentry-local/`. Findings that changed the setup:
- **Port 9100 instead of 9000.** a local proxy listens on 9000 on all interfaces. DSN hosts: `localhost:9100` (runtime, web), `10.0.2.2:9100` (Android emulator).
- **Debian 11 is EOL:** the stock 23.5.2 installer fails on `apt-get` (404). Fixed by `patch-bullseye.sh`, which points the `jq` and `cron` helper images at `archive.debian.org`.
- **Trimming** is done with `docker compose up -d --no-deps <23 services>` in dependency order (`up-trimmed.sh`) instead of a `depends_on: !reset` override. The stock compose file stays untouched; `docker compose up -d` still starts the full stack.
- **WSL idle shutdown:** WSL stops the distro about 15 s after the last `wsl.exe` exits. Instead of changing the global `instanceIdleTimeout`, `start-sentry.cmd` runs a hidden keep-alive; `stop-sentry.cmd` pauses everything.
- **Memory** (idle, trimmed): about **1.6 GB** for all containers, 2.7 GB for the distro; disk 8 GB. Far below the 5 GB estimate.
- Evidence tooling: `e2e/sentry-evidence.mjs` (Playwright via the installed Chrome, no browser download). It verifies each screenshot actually shows the event id and run tag, and fails otherwise.

### Phase 2: ~~Current project (9.24) against local Sentry~~ (skipped)
Skipped by decision (2026-12-16). The 9.24 project isn't run, and Studio Pro 9.24.0 isn't installed. The **reference result** is now the Phase 4 run: Mendix 10.24.1 with the **unchanged SDKs** (7.52 / 5.5.0 / 4.3.0) against 23.5.2. Release 1.4 is assumed to have behaved like that; regressions that only the 9.24 → 10.24 conversion introduced can't be told apart from pre-existing ones.

### Phase 3: Upgrade to Mendix 10.24.1 + React client, fix errors, remove performance
Dry run already done (mxcli + MxBuild 10.24.1, see `D:\projects\SentryTest-10.24.1-reports`):
- conversion succeeded
- classic client: 0 errors after Java 11 → 21
- **React client = Yes: 63 errors**
- Migration mode: 0 errors, 130 deprecations

Work items:
1. Convert in Studio Pro 10.24.1 (or `mx convert`). Set **Java 21** (CE2513 otherwise).
2. **Remove the performance functionality** (§1.1): the JS and Java actions, the transaction maps, `TracesSampleRate` (model, Administration UI, `InitializeSentry`), and the MyFirstModule performance tests. Search the model for remaining calls to the removed actions (`mxcli` / `mx check`).
3. **Marketplace modules:**
   - CommunityCommons 8.3.1 **does not compile** on Mendix 10 (`IContext.rollbackTransAction()` was removed); upgrade it.
   - Upgrade Administration, Encryption, Atlas Core / Atlas_UI_Resources (Atlas ≥ 3.11), Data Widgets and Native Mobile Resources. Remove the unused Atlas_UI_Resources building blocks (most of the 63 errors) and the legacy `widgets/*.mpk` (Charts, ListViewControls, Maps, StarRating, Switch, Pusher, ProgressBar/Circle, MicroflowTimer, SprintrFeedbackWidget).
4. **Sentry module, 12 React-client errors:**
   - `Sentry.Administration`: drop-downs (`LogLevel`, `DiagnosticLevel`) → Combo box; legacy data grid → Data grid 2; static images → Image.
   - `Sentry.NativeConfiguration_NewEdit`: reference selector + drop-down → Combo box. Also stop using `Encryption.PopupLayout`, which is internal to the Encryption module; use an Atlas popup layout.
   - Fix entity access along the way, so `User` can't open a snippet that shows the DSN.
5. **MyFirstModule `Home_Web`** (5 errors): these follow from item 4, plus any remaining legacy widgets.
6. **Client API under the React client:** `mx check` doesn't inspect JavaScript, so this needs a runtime test.
   - `InitWebSentryAPI.js` overrides `mx.logger.addHandler` and `mx.onError`. Check both still exist; if not, use the `mendix/logging` `addLogListener` the native widget already uses, and a `window.onerror` / `unhandledrejection` handler (or Sentry's own global handlers, already active by default).
   - `GetCurrentUser.js` uses `mx.session.getUserObject()`. Consider dropping it and passing `$currentUser/Name` from the `SetCurrentUser` nanoflow instead.
7. **Native:**
   - Move to Native Template 14.x (RN 0.77.3) and rebuild the widget with `@mendix/pluggable-widgets-tools` 10.x. React was 18.2, now 18.3.1.
   - Check whether `@sentry/react-native` 5.5.0 still builds on RN 0.77 (Gradle / CocoaPods). If not, pull the Phase 7 SDK upgrade forward for native only, at least to 5.36.x.
   - Check whether the README's `promise` patch (sentry-react-native #2147) is still needed.
8. Java deprecations: `Configuration.RUNTIME_VERSION` and `new URL(String)` in `InitializeSentry.java` (warnings only).
9. **Test harness (moved from Phase 0):**
   - Wire up the missing test triggers (see §5 gaps): `AddTag`, a web "Crash" button, `IVK_TestAddBreadCrumb`, `Flush` on web, and a runtime "Throw error" microflow (new R3).
   - Give every e2e test message a **run id**, e.g. a tag `e2e.run=<uuid>` set via `AddTag` at init. This lets the assertions find exactly that run's events.

**Exit:** `mx check` shows 0 errors with React client = Yes, no references to removed actions remain, the Java code compiles, and the native dev app builds.

**Phase 3 progress (2026-12-16), done with mxcli (scripts in `tools/mdl/`):**
- ✅ Converted to 10.24.1.74050, Java 21.
- ✅ Performance removed (§1.1), plus the example nanoflow `Sentry.Synchronization`, which only demonstrated tracing.
- ✅ CommunityCommons and Encryption dropped (not needed); NativeMobileResources dropped (old unused copy); Atlas_UI_Resources replaced by **Atlas Core 3.22.1**; **Administration 4.5.0**, **Data Widgets 3.11.11**, **Events 1.3.1** installed; 45 unused widget packages removed.
- ✅ React client = Yes. Sentry widgets replaced (Combo box ×6, Data grid 2, Events); the login widgets on `Home_Web` were removed.
- ✅ `mx check`: **0 errors** (18 routine warnings). `mxbuild --target=deploy` with JDK 21: **BUILD SUCCEEDED**.
- ✅ Test harness (item 9, `tools/mdl/07-test-harness.mdl`): Home_Web box *E2E run* (run id → tag `e2e.run` on web **and** runtime), buttons *Throw error* (R3), *Add breadcrumb* (W4), *Crash* (W3), *Flush* (W8). The runtime tag is set on the shared `SentryOptions` default tags (test-only Java action `MyFirstModule.SetRuntimeTag`): the Java SDK keeps a scope per thread, so `Sentry.setTag()` in a request thread doesn't reach events captured by the log subscriber.
- ✅ **Theme folder migrated to Atlas 3.** `theme/` was still the Atlas 2 / Mendix 8 layout; its `index.html` and `components.json` loaded the Dojo `mxui.js`, so the React client app never started (404 on `metamodel.json`). Replaced by the Atlas 3 starter files (`theme/web`, `theme/native`, from mendix/atlas tag `atlas-core-v3.22.1`, native JS from release `atlasui-theme-files-2024-05-13`); the old custom variables were stock Atlas 2 defaults. Design properties fixed with `mxcli fix design-properties` + `tools/mdl/09-native-design-properties.mdl`.
- ✅ Module fixes found while running: `Flush.js` never called `flush()`; `InitializeSentry` built `new URL(ApplicationRootUrl)` before checking `Enabled` (NPE when no root URL is set, e.g. local runs); configuration defaults still had `tracesSampleRate` and the old test-server DSN (`tools/mdl/08-config-defaults.mdl`); leftover TracesSampleRate help text dropped.
- ✅ **Web init under the React client** (item 6): `mx.logger.addHandler` and `mx.onError` don't exist in the React client (`mx.logger` is an undocumented plain object with `trace…critical`; the internal log manager that has `addHandler` isn't exposed). `InitWebSentryAPI` now keeps `addHandler`/`onError` for the Dojo client and wraps the `mx.logger` methods in the React client. See Phase 4 findings for what that does and doesn't capture.
- ✅ **Native (item 7):** widget rebuilt with `@mendix/pluggable-widgets-tools` 10.24.1 (needs Node 22; portable `D:\apps\node-v22.24.0-win-x64`), `@sentry/react-native` pinned to exactly 5.5.0. **Native Template 14.1.21 (RN 0.77.3) + @sentry/react-native 5.5.0 builds** (`assembleDevDebug`, JDK 17, NDK 27.3, 14 min). The promise patch from the README wasn't needed for the build. **Native Mobile Resources 10.1.17** installed: the old AppEvents widget pulled in netinfo 5.9.7; now 11.4.1. Template checkout outside the repo: `D:\projects\sentry-native-template`.
- ✅ Breadcrumbs added before `Sentry.init` were lost (pre-existing race: `IVK_HomepageLoaded` runs before the native widget has loaded its offline configuration). `AddBreadcrumb` now queues them (max 100) and both init paths replay the queue.
- ✅ Java deprecations (item 8): `Core.getRuntimeVersion()` instead of `Configuration.RUNTIME_VERSION`, `URI.create(...)` instead of `new URL(String)`. R1 re-verified (`runtime.version` 10.24.1.74050).
- Tooling notes: Studio Pro is in `D:\apps\Mendix`, so mxcli's cache `~/.mxcli/mxbuild/10.24.1.74050` is a junction to it. The Marketplace PAT is read from `MENDIX_PAT` (a thread-local env file), never stored in the repo. `marketplace diff/update` can't baseline Administration 1.2.1 (a Mendix 8 package), so the update used `--no-baseline`.

### Phase 4: Run 10.24.1 (React client) against local Sentry 23.5.2
Run the §5 suites for web, runtime and native, against the recorder and against 23.5.2.

**Exit:** a filled-in §5 checklist for 10.24.1 / old SDKs / 23.5.2, with the recorder payloads saved. This is the **reference result** every later phase is compared with. The issues fixed in Phase 0 now pass.

**Run setup:** `mxcli run --local --db-type hsqldb --mxbuild-path <Studio Pro>\modeler\mxbuild.exe` (JAVA_HOME = JDK 21), app on http://127.0.0.1:8080. `e2e/mendix-web.mjs configure --setup <setup.json>` writes the runtime + web configuration through the Administration snippet (restart for the runtime part); `e2e/mendix-web.mjs run --run <id>` clicks the triggers (trigger screenshots, console log, browser→Sentry requests); `e2e/sentry-evidence.mjs` collects what Sentry stored. Login: `demo_administrator`, password from `MENDIX_DEMO_PASSWORD` (thread-local env file; demo passwords were reset because mxcli masks them).

**Web + runtime result, run `p4-2385f15a` (2026-12-16), evidence in `docs/e2e-results/phase4-23.5.2-old-sdks/`:** 12 events, all screenshots verified.

| # | Result |
|---|---|
| R1 | ✅ tags `runtime.version` 10.24.1.74050, `environment` e2e, `server_name` set |
| R2 | ✅ threshold WARNING: Warning, Error, Critical (→ fatal) arrive; Info/Debug/Trace don't |
| R3 | ✅ `IllegalStateException: E2E runtime exception` with 133 frames, wrapped in MicroflowException → WebUIException |
| W1 | ✅ init from configuration (after the React client fix) |
| W2 | ⚠️ nanoflow log activities are **not** captured in the browser under the React client (they bypass `mx.logger`). In this run they also arrive through the runtime (log node `Client_Nanoflow`), but **only because the local run is in developer mode**: the client forwards its log over the Studio Pro dev tools websocket (`mxdevtools`), which it opens only when `isDevModeEnabled` (verified in the 10.24.1 client bundle). In production nanoflow log messages never leave the browser |
| W9 | ✅ `Sentry.CaptureMessage` (new in 2.0.0): `E2E captured message`, level warning, in mendix-web with user, tag and breadcrumbs |
| W3 | ✅ failed client action (Crash) → error event in mendix-web with user and breadcrumbs (via the `mx.logger.error` wrapper) |
| W4 | ✅ breadcrumb `Web breadcrumb button clicked` on the next event |
| W5 | ✅ `user.username` demo_administrator |
| W6 | ✅ `e2e.run` tag on web and runtime events |
| W8 | ✅ Flush called without error (no separate observable) |

**Native result, run `n4-c7f8a9d6` (Native Template 14.1.21 developer app, Android emulator, dev mode off):** 5 events in mendix-native, `sentry.javascript.react-native` 5.5.0, all screenshots verified.

| # | Result |
|---|---|
| N1 | ✅ init from the offline generic configuration |
| N2 | ✅ Crash → error event |
| N3 | ✅ nanoflow logs Warnink, Erroah, Crietiecal (→ fatal), threshold WARNING. The native client still supports `mendix/logging` `addLogListener`, so log redirection works on native, unlike the React web client |
| N5 | ✅ `Homepage loaded` breadcrumb on every event (after the queue fix; it was lost before) |
| N6 | ✅ user (anonymous guest id) |
| N7 | ✅ Flush |
| N10 | ✅ `Sentry.CaptureMessage` |
| W6 | ✅ `e2e.run` tag on native events |

Native run setup: Metro is started like Studio Pro does (`modeler\tools\node\win-x64\node.exe modeler\tools\node\node_modules\react-native\cli.js start --port 8083 --config deployment\native\metro.config.js`); **restart it (`--reset-cache`) after every app rebuild**, because MxBuild rewrites `deployment/native` and Metro's file map goes stale (`Unable to resolve module @sentry/utils`). `e2e/mendix-native.mjs` clears the app data per run: relaunching the developer app with old data crashed natively in RN's `ReactNativeFeatureFlags` (SIGSEGV, not Sentry related).

**Findings:**
- **Grouping:** with `AttachStacktrace` on, every redirected runtime log message carries the same thread stack (the log subscriber's), so Sentry groups *all* log messages into one issue (8 events in `MENDIX-RUNTIME-2`, titled after the first). Recommendation for 2.0.0: set a fingerprint `[logger, message]` for log events without an exception.
- Client action errors arrive twice: in mendix-web (browser SDK) and in mendix-runtime (the client log is forwarded to the runtime). Expected with both redirects on; document it.
- Decision (user, 2026-12-16): add the JS action **`Sentry.CaptureMessage(message, level)`** (`tools/mdl/10-capture-message.mdl`) for messages that must reach Sentry from the client in production; documented in the README (React client note + 2.0.0 upgrade notes).

### Phase 5: Release **2.0.0** (Mendix 10.24.1, unchanged SDKs, no performance)
- Bump the module and widget versions to **2.0.0**. Rebuild `mendix.Sentry.mpk` with `npm run release`.
- Export the module package: Studio Pro "Export module package", or `mx create-module-package`. Check it contains `javascriptsource/sentry/actions/node_modules`, `userlib/*.RequiredLib.Sentry` and the widget, and **no longer** contains the removed actions. Store it as `releases/Sentry-2.0.0.mpk`.
- README:
  - minimum Mendix 10.24
  - Native Template 14.x install command, still `@sentry/react-native@5.5.0` (or the version Phase 3 forced)
  - **breaking changes**: performance actions and `TracesSampleRate` removed; widgets replaced; Java 21; CommunityCommons dependency
  - server compatibility: ≥ 21.9.0
- Smoke test: import the mpk into a **fresh 10.24.1 app** and run the runtime + web init tests. Also import it over an app that uses release 1.4 with performance actions, and check the upgrade path the release notes describe.

**Exit:** the mpk imports cleanly into an empty app, and the 1.4 → 2.0.0 upgrade notes are verified.

**Phase 5 progress (2026-12-16):**
- ✅ Module version 2.0.0 (`tools/mdl/12-release-2.0.0.mdl`; `mx set-module-version` only works for versioned modules), widget package 2.0.0.
- ✅ `releases/Sentry-2.0.0.mpk` exported with `mx create-module-package -e 'com\.mendix\.widget\.web\..*\.mpk'`. Same layout as 1.4: userlib jars with `RequiredLib.Sentry`, `widgets/mendix.Sentry.mpk`, the JS SDK `node_modules`; no performance actions. The Data Widgets mpks (Combo box, Data grid 2, filters) are excluded on purpose, so the import can't downgrade an app's Data Widgets; Data Widgets is a documented dependency. (`-l` leaves out the userlibs and the widget, so it isn't used.)
- ✅ **Fresh 10.24.1 app** (default template: Atlas Core 3.17.0, Data Widgets 2.31.0): import → 7 × CE0463 (widget definitions, fixed by *Update all widgets*) + 1 Data grid 2 error: older Data Widgets need an attribute on every filterable column. Fixed in the module (`tools/mdl/13-datagrid-compat.mdl`, the Actions column gets an attribute). After that: **0 errors, MxBuild BUILD SUCCEEDED**.
- ✅ **Upgrade test** (project at commit `97fd942`: 10.24.1 with module 1.4 and the performance test flows; replace simulated with drop + import, because `mx module-import` won't replace a module): 46 errors, all in two documented groups. (1) Calls to the removed performance actions and `Sentry.Synchronization`. (2) Atlas Core missing (that app still uses Atlas 2). Nothing else. The README's "From 1.x to 2.0.0" notes cover both, plus *Update all widgets* and the Native Template 14 install.
- Runtime behaviour of the released code = the Phase 4 runs (web 12 events, native 5 events), made with the same module code.
- ⏳ Open: publish (Marketplace / GitHub release); not done without your go-ahead.

### Phase 6: Second test target, Sentry **26.11.0** (`errors-only`) + backward-compatibility test
- **A separate, fresh install, not an upgrade** of the 23.5.2 instance. Server upgrades are the customer's responsibility (§2), so we don't test them.
  - Use a separate checkout: `git clone -b 26.11.0 https://github.com/getsentry/self-hosted sentry-26.11`.
  - Set `COMPOSE_PROFILES=errors-only` in `.env` (or `.env.custom`) **before** `./install.sh`.
  - ~~Use a different `COMPOSE_PROJECT_NAME`~~: that doesn't separate the data. Self-hosted uses fixed, global volume names (`sentry-postgres`, `sentry-data`, ...), so a second install on the same Docker daemon would migrate 23.5.2's database. Use a separate WSL2 distro (own Docker daemon) instead. Stop 23.5.2 first.
  - 28 services, 7 GB minimum.
  - Re-create the org, the projects, the DSNs and the auth token.
- **Compatibility run:** run the §5 suites with **release 2.0.0 (old SDKs)** against 26.11. This answers "current version against the newest server". Record any deviation from the reference.
- Keep the 23.5.2 checkout and volumes (stopped) for the Phase 8 forward-compatibility probe.

**Exit:** 26.11 is up and the old-SDK results are recorded.

**Phase 6 progress (2026-12-16):**
- ✅ **Sentry 26.11.0 `errors-only`**: 28 services, about 8 GB RAM in use, in its own WSL2 distro `sentry-test-26` (Docker bridge 10.210.0.1/24, pools 10.211.0.0/16), port **9200**. Scripts in `tools/sentry-local/`: `init-distro.sh`, `docker-pools-26.sh`, `install-26.sh` (refuses to run on a daemon that already has a Sentry install), `up-26.sh`, `start-sentry-26.cmd` / `stop-sentry-26.cmd`. The two instances can't run at the same time on this PC (RAM, and WSL2 distros share one network namespace): `stop-sentry.cmd` before `start-sentry-26.cmd`, and vice versa.
- First attempt in the 23.5.2 distro (separate `COMPOSE_PROJECT_NAME`) was stopped before its migrations ran, because it picked up 23.5.2's global volumes; the 23.5.2 data is unchanged.
- Setup: `setup-sentry.sh` with `SENTRY_DIR=~/sentry-26.11 SENTRY_URL=http://localhost:9200` → `~/sentry-26.11-setup.json` (org, 3 projects, DSNs, API token). `setup-sentry.py` needed imports that also work on 24.x+ (`sentry.users.models.user`, ...).
- 26.x differences found by the e2e scripts, none in the module: the UI login form needs `CSRF_TRUSTED_ORIGINS` (Django 4 origin check; added by `install-26.sh`), and is rendered client-side with an `email` field (`e2e/sentry-evidence.mjs` handles both). The ingestion and the REST API endpoints the scripts use are unchanged.
- ✅ **Compatibility run, release 2.0.0 code (old SDKs: browser 7.52.0, RN 5.5.0, Java 4.3.0) → 26.11:** web + runtime run `p6-c9a4ed0d`, 12 events; native run `n6-9ffeccde`, 5 events. All screenshots verified. **Same events, levels, tags, users and breadcrumbs as on 23.5.2; no deviations.** Evidence: `docs/e2e-results/phase6-26.11-old-sdks/`.

### Phase 7: Upgrade the project to the newest Sentry SDKs
Version choice in §2/§3.3: browser 10.78.x, RN 8.39.0, Java 8.68.0. Without performance, this phase is mostly a dependency bump plus a few API changes.

**Native Template** (14.x):
- `npm i @sentry/react-native@8.39.0` + wizard. The wizard may enable tracing by default; turn it off (no `tracesSampleRate`).
- RN SDK 8 requires iOS ≥ 15, Android Gradle Plugin ≥ 7.4, Kotlin ≥ 1.8 and Sentry Android Gradle Plugin 6. Check these against Native Template 14.

**Widget** (`widgets.src/js`): bump `@sentry/react-native`, rebuild, re-check the `mx.data.getOffline` init path.

**`javascriptsource` node_modules:** replace with the matching `@sentry/browser` / `@sentry/react-native` / `@sentry/core` set, a single core version. Don't include `@sentry-internal/tracing` / replay packages.

**JS API changes** (v7 → v8+; affects InitWebSentryAPI, AddBreadcrumb, AddTag, SetUser, Flush and the log handlers):
- The `Severity` enum is gone; use string levels (`'fatal'|'error'|'warning'|'log'|'info'|'debug'`). The Mendix enum `Sentry.Severity` has `critical`; map it to `'fatal'`. Keep the enum value so models aren't broken.
- `Hub` / `getCurrentHub()` are removed; use the top-level functions (`Sentry.setTag`, `Sentry.setUser`, `Sentry.addBreadcrumb`, `Sentry.captureMessage`, `Sentry.flush`).
- Init: `integrations` is now function-based (`Sentry.xxxIntegration()`). Check the `Configuration` JSON users can pass in, and ignore or strip tracing options.
- IP / PII: from v9/RN 7 the IP is only inferred with `sendDefaultPii: true`. Document this for `SetUser`.

**Java:**
- Replace `sentry-4.3.0.jar` (and `gson-2.8.5.jar` if nothing else needs it) with `sentry-8.68.0.jar`, and update `*.RequiredLib.Sentry`.
- Check the APIs in `InitializeSentry`, `SentryLogSubscriber` and `SentryLogger`: `SentryOptions.setLogger`, `setEnableExternalConfiguration`, `captureEvent`, `setDiagnosticLevel`, `setAttachStacktrace`, `setSampleRate`. These all still exist in 8.x.

**Exit:** everything compiles and builds, and `mx check` shows 0 errors.

**Phase 7 progress (2026-12-16):** ✅ done.
- Versions: `@sentry/browser` **10.78.0** (matches RN's core; browser 11.27.0 exists but would mean a second `@sentry/core`), `@sentry/react-native` **8.39.0**, Java **8.69.0** (newer than the planned 8.68.0; checksum verified against Maven Central). Java 9 is still alpha.
- `javascriptsource/sentry/actions/node_modules`: `@sentry/{browser,browser-utils,core,conventions,feedback,react,react-native,replay,replay-canvas}` 10.78.0/8.39.0 plus `promise`. The replay/feedback packages can't be left out: `@sentry/browser` imports them (the bundler drops unused code). Removed: `@sentry/{hub,utils,types,integrations,cli}`, `@sentry-internal`, `localforage`, `hoist-non-react-statics`, `tslib`.
- Widget 3.0.0: `.npmrc` with `legacy-peer-deps` (the SDK's optional Expo peers conflict with RN 0.77). The widget mpk grows to 24.5 MB, because the widget tools copy the SDK's full dependency tree, including build-time packages (`@sentry/bundler-plugins`, babel, rollup). Metro only bundles reachable code, so the app isn't affected. Trimming is a possible follow-up.
- Code: `AddBreadcrumb` checks init with `getClient()`; `captureException(e)` without the old boolean; `mx.onError` wrapped once; both inits drop `integrations` and tracing options from the Configuration JSON; native init defaults to `attachStacktrace: false` (see Phase 8).
- Java: `sentry-8.69.0.jar` replaces `sentry-4.3.0.jar` + `gson-2.8.5.jar`. No API changes needed. Tags `runtime.version`/`instance` moved to `options.setTag`, because in 8.x `Sentry.setTag` only sets the calling thread's scope. The test harness uses `Sentry.getGlobalScope()`.
- Native Template 14.1.21 with `@sentry/react-native` 8.39.0 (autolinking, no wizard) builds (`assembleDevDebug`, incremental 1.5 min).
- `mx check`: 0 errors; MxBuild builds.

### Phase 8: Run the upgraded project against Sentry 26.11 (+ forward-compatibility probe)
- Full §5 suites for web, runtime and native against the recorder and 26.11. Compare with the reference payloads: same events, levels, tags, breadcrumbs, user.
- Short probe of the same build against 23.5.2 (stop 26.11, start 23.5.2) to document what still arrives, and so the minimum server for 3.0.0.

**Exit:** all §5 checks pass on 26.11, and the minimum supported server version is documented.

**Phase 8 progress (2026-12-16):** ✅ done.
- **26.11:** web + runtime `p8-00903581` (12 events), native `n8-1073c692` (5 events), all verified. Same events, levels, tags, user and breadcrumbs as the 2.0.0 reference. Evidence: `docs/e2e-results/phase8-26.11-new-sdks/`.
- Found and fixed during the runs: (1) the RN SDK's default `attachStacktrace: true` made Sentry title native messages by the minified top frame and group them into one issue; the widget now defaults to `false`, and each message gets its own issue titled by the message (better than 2.0.0). (2) The RN SDK doesn't export `isInitialized`, so the pre-init breadcrumb was lost; fixed with `getClient()`.
- **Forward-compatibility probe, 23.5.2:** web + runtime `p8b-70caca28` (12 events), native `n8b-8e10f11b` (5 events), all verified, identical to 26.11. Evidence: `docs/e2e-results/phase8-23.5.2-probe-new-sdks/`. The README states 25.11.1 as the supported minimum (SDK support, RN source map upload), and mentions that events also arrived on 23.5.2.

**Log-level coverage (added 2026-12-17, user request):** ✅ all levels tested on both servers with the 3.0.0 code. New harness: JS action `MyFirstModule.LogViaMxLogger` + button *Log via mx.logger* (W10, `tools/mdl/14-log-levels.mdl`). `mendix-web.mjs configure --log-level/--runtime-log-level`. `sentry-evidence.mjs --expect` with [`e2e/expect/`](../e2e/expect/) (present with level / absent). Scenarios: default (WARNING) and levels (web/native TRACE, runtime INFO + nodes `Test`, `Client_Nanoflow` at TRACE). 8 runs, all verified: `docs/e2e-results/phase8-log-levels/`. Findings (documented in the README): the runtime threshold applies to every log node (don't use TRACE/DEBUG globally); web at TRACE adds nothing beyond `mx.logger` messages; native at TRACE adds the client's own sync/database logs. Compatibility matrix: `docs/e2e-results/README.md`.

**Java dependencies and version folder (2026-12-17, user request):** ✅ both 2.0.1 and 3.0.0 now declare their jars as Mendix managed dependencies (module settings → `vendorlib/`, resolved with `mxcli sync-java-deps`; `tools/mdl/16-jar-dependencies*.mdl`) instead of `userlib` + `.RequiredLib.Sentry`. 2.0.1: `io.sentry:sentry:4.3.0` excluding gson + `com.google.code.gson:gson:2.15.0`. 3.0.0: `io.sentry:sentry:8.69.0`. Both verified on 26.11 with clean classpaths. The module's `__Version 1.4` folder had never been updated (2.0.0 shipped with it): fixed in 2.0.1 (`__Version 2.0.1`); for 3.0.0 `tools/mdl/17-release-3.0.0.mdl` sets version and folder at release. Empty folder `_USE_ME/Client/Performance` dropped. **Release checklist addition:** version folder, `mxcli sync-java-deps`, check that the package contains `vendorlib/` and no `userlib/` jars.

### Phase 9: Release **3.0.0** (newest SDKs)
- Same packaging as Phase 5.
- README:
  - SDK versions
  - minimum self-hosted **25.11.1**
  - Native Template install command with `@sentry/react-native@8.39.0`
  - breaking changes: `critical` → `fatal`, PII/IP behaviour, Java 11+ if Java SDK 9 is chosen later
- Smoke test in a fresh 10.24.1 app.

**Exit:** `releases/Sentry-3.0.0.mpk` and the widget mpk are published.

**Phase 9 progress (2026-12-17):**
- ✅ Module version 3.0.0 and folder `__Version 3.0.0` (`tools/mdl/17-release-3.0.0.mdl`), widget 3.0.0, managed dependency `io.sentry:sentry:8.69.0`.
- ✅ `releases/Sentry-3.0.0.mpk` exported (`mx create-module-package -e 'com\.mendix\.widget\.web\..*\.mpk'`): `vendorlib/sentry-8.69.0.jar`, no `userlib` jars, new JS SDK set, no performance actions.
- ✅ Smoke test in a fresh 10.24.1 app: 7 × CE0463 → *Update all widgets* → 0 errors, BUILD SUCCEEDED, only `sentry-8.69.0.jar` deployed.
- ✅ Upgrade test 2.0.0 → 3.0.0: 0 errors, builds; old `userlib` jars stay behind (runtime evicts the old Sentry jar, `gson-2.8.5.jar` stays) → README step to delete them.
- ✅ Final run on 26.11 `lw-3414c6bf`: 10/10 present, 9/9 absent. Evidence: `docs/e2e-results/release-3.0.0-26.11/`.
- ⏳ Open: publishing (Marketplace / GitHub release) is done by the user. Possible follow-up: trim the widget mpk (build-time packages of `@sentry/react-native`).

### Phase 10: Performance actions back (2.0.2 and 3.0.1)

**Decisions (2026-12-18, user):**
1. **Bring the 1.4 performance actions back, in 2.0.2 (branch `release/2.0.x`) and 3.0.1 (`migration/10.24`).**
   - Reason (user): "When inspecting one of the projects this module must be present, I do see that the performance actions are still required."
   - Consequences: same names, folders, parameters and toolbox captions as 1.4 (reference: commit `08ae23f`), so existing calls resolve again without model changes. `RuntimeConfiguration.TracesSampleRate` comes back as a new column: the 1.x value was dropped by the 2.0.0 upgrade and must be entered again. Reverses §1.1. Benefit: apps on 1.x can upgrade to 2.0.2/3.0.1 without rewriting their monitoring.
2. **Test against Sentry servers that store transactions: both 23.5.2 and 26.11 feature-complete.**
   - Reason (user): "use the feature-complete set for both versions, so we will have a reliable test."
   - Consequences: 26.11 reinstalled with `COMPOSE_PROFILES=feature-complete` (`install-26.sh`, `PROFILE`, default now feature-complete; data kept). 23.5.2 starts with all services (`up-full.sh`, used by `start-sentry.cmd`; `up-trimmed.sh` stays as the light option). More memory: 26.11 uses about 13 of the 15 GB WSL memory; still one instance at a time. Benefit: transactions are proven stored (API + screenshots), not just sent.
3. **No access to the real consumer project; prove compatibility within this test project.**
   - Reason (user): "I can't hand over the real project, we have to do with this."
   - Consequences: the stand-in is the 1.4 app itself (`08ae23f`, it calls all performance actions), converted 9.21 → 9.24 → 10.24.1, with the module replaced by each release. Not covered: models that call the actions in ways the 1.4 test flows don't.

**Implementation choices (agent, open for review):**
- Java (`Runtime_*`): same code on both branches (Java SDK 4.3.0 and 8.69.0 both have `Sentry.startTransaction`/`startChild`/`finish(SpanStatus)`); stacks in `IContext.getData()` as in 1.4. A *Finish*/*Start Child* without a matching start logs a warning (1.4: `CoreException` / `EmptyStackException`).
- JavaScript: registry on `globalThis` by id. 2.0.2 (SDK 7.52): `addTracingExtensions()` + `startTransaction`/`startChild`/`finish`. 3.0.1 (SDK 10): `startInactiveSpan({ parentSpan: null, forceTransaction: true })` for the transaction, `startInactiveSpan({ name: description, parentSpan })` for children, `end()`. No status on client transactions (`unknown`), as in 1.4.
- `Sentry.Synchronization` gets execute rights for `Sentry.User`/`Sentry.Administrator` (1.4 had none; CE0106 once a page or nanoflow calls it).
- 3.0.0 dropped `tracesSampleRate` from the Web/Native configuration JSON; 3.0.1 allows it again (InitWebSentryAPI, widget rebuilt as **3.0.1**). Found by the first 26.11 run. 2.0.x never filtered it; its widget stays 2.0.0.
- Scripts: `tools/mdl/18-performance-actions.mdl` (module; per branch, JS bodies differ), `19-performance-test-harness.mdl` (MyFirstModule: Performance / Performance error / web Performance / native Performance), `20-release-2.0.2.mdl` / `20-release-3.0.1.mdl`.
- e2e: `mendix-web.mjs configure --traces-sample-rate`, steps R5, R6, W11, N11; `e2e/sentry-transactions.mjs` with `e2e/expect/transactions-{web,native}.json`; `web-default-2.0.x.json` (without W10, a 3.0.0 button). `mendix-native.mjs` revokes the camera permission per run (QR scanner preview blocks `uiautomator`).

**Phase 10 progress (2026-12-18):**
- ✅ All four combinations verified (web + runtime, native, transactions, regression): 2.0.2 × 23.5.2 / 26.11, 3.0.1 × 23.5.2 / 26.11. Evidence: `docs/e2e-results/release-3.0.1-*` (this branch), `release-2.0.2-*` (branch `release/2.0.x`); matrix in [COMPATIBILITY.md](COMPATIBILITY.md).
- ✅ Upgrade test, 1.4 app converted to 10.24.1 (module replaced by drop + import): 2.0.1 → 46 errors, 42 on the performance calls; **2.0.2 → 4, none on the performance calls**; 3.0.0 → 46 / 42; **3.0.1 → 4 / 0**. The 4 are Atlas Core layouts (2.0 prerequisite: Atlas 3).
- ✅ Packages: `releases/Sentry-2.0.2.mpk` (branch `release/2.0.x`; 2.0.1 + 8 action files, `vendorlib` sentry 4.3.0 / gson 2.15.0) and `releases/Sentry-3.0.1.mpk` (3.0.0 + 8 action files, widget 3.0.1, `vendorlib/sentry-8.69.0.jar`).
- ✅ Upgrade + build: fresh 10.24.1 app with 3.0.0 → 3.0.1: 0 errors after *Update all widgets* (`mxcli fix widgets`; `mx update-widgets` crashed), BUILD SUCCEEDED, deployed `sentry-8.69.0.jar` only. Fresh app with 2.0.0 → 2.0.2: 0 errors, BUILD SUCCEEDED; the 2.0.0 `userlib` jars (`sentry-4.3.0`, `gson-2.8.5`) stay behind, as documented for 2.0.1 (README: delete them).
- ⏳ Open: publishing (GitHub on request, Marketplace by the user).

---

## 5. E2E test overview: what proves the integration works

**Today there are no automated tests.** "Tests" are manual buttons on `MyFirstModule.Home_Web` (tabs *Runtime tests* / *Web tests*) and `MyFirstModule.Home_Native`, checked by eye in the Sentry UI.

| # | Feature (README) | Platform | Existing trigger | Expected in Sentry | Status |
|---|---|---|---|---|---|
| R1 | Init at startup | Runtime | `Sentry.AfterStartup` → `InitializeSentry` | Event tags `runtime.version` (+ `instance` on CF), release/environment/server name set | ✅ implicit |
| R2 | Mendix log redirection + level threshold | Runtime | `IVK_LogMessages` ("Generate log messages") | Only levels ≥ configured `LogLevel` arrive, with lognode `Test` | ✅ |
| R3 | Exception capture with stack trace | Runtime | `IVK_ThrowRuntimeError` ("Throw error") | Error event with the Java exception + stack trace (`AttachStacktrace`) | ✅ |
| R5 | Config toggles: `Enabled`, `RedirectMendixLog`, `SampleRate`, `AttachStacktrace`, `DiagnosticLevel`, `Environment` | Runtime | Administration snippet + restart | Behaviour follows each setting | ❌ no test |
| W1 | Web init from configuration | Web | `MyFirstModule.OnLoad` → `InitWebSentry` | SDK initialised (console `[Sentry] Initialized..`); disabled config → no init | ✅ |
| W2 | Client log redirection + level threshold | Web | `IVK_CreateLogMessages` ("Create log messages") | Messages ≥ configured level. React client: nanoflow logs only via the runtime (see Phase 4) | ⚠️ partial (React) |
| W3 | Uncaught errors | Web | `IVK_CrashMe` ("Crash", Web tests tab) | Issue with user (React client: failed action logged via `mx.logger.error`) | ✅ |
| W4 | Breadcrumbs | Web | `IVK_TestAddBreadCrumb` ("Add breadcrumb") | Breadcrumb on the next event | ✅ |
| W5 | User correlation | Web | `SetCurrentUser` in `OnLoad` | `user.username` on events | ✅ implicit |
| W6 | Tags | Web + Native | `IVK_SetRunTag` ("Set run tag", `e2e.run`) | Tag on events | ✅ web; native open |
| W8 | Flush | Web | `IVK_Flush` ("Flush") | Queued events sent immediately | ✅ |
| W9 | Capture message (2.0.0) | Web + Native | `IVK_CaptureMessage` ("Capture message") | Message event at the chosen level, regardless of the log level threshold | ✅ web; native open |
| N1 | Native init via widget + offline `NativeConfiguration` | Native | `sentry1` widget on `Home_Native` | Init with server-side config; falls back to `NativeDefaultConfig` | ✅ implicit |
| N2 | Uncaught JS error | Native | `IVK_CrashMe` ("Crash") | Issue `Uncatched error!` with breadcrumbs | ✅ |
| N3 | Log redirection | Native | `IVK_CreateLogMessages` | as W2 | ✅ |
| N5 | Breadcrumbs (navigation) | Native | `IVK_HomepageLoaded`, `IVK_OpenForm`, `IVK_CloseForm` | Breadcrumbs `Homepage loaded`, `Open form…`, `Complaint submitted.` on the next event | ✅ |
| N6 | User correlation | Native | `IVK_HomepageLoaded` → `SetCurrentUser` | `user.username` | ✅ |
| N7 | Flush | Native | `IVK_Flush` | Queued events sent | ✅ |
| N8 | User-specific configuration (`Scope = USER`) | Native | `IVK_NewUserNativeConfiguration` in Administration | User's config overrides the generic one after sync | ❌ no scripted test |
| N9 | Native (Java/ObjC) crash | Native | none | Native crash issue | ❌ out of scope today |
| A1 | Administration screens save config | Web | Administration snippet | Config persisted; access restricted to `Sentry.Administrator` | ⚠️ the `User` role can reach the snippet today |
| X1 | No performance data sent (2.0.0+) | All | any suite run | No `transaction` / `span` envelope items arrive (check in the recorder) | new (from Phase 4) |

Removed with the performance scope: R3/R4 (runtime transaction + failed transaction), W7 (web performance), N4 (sync performance). Runtime exception capture, previously covered as a side effect of R4, is now the new R3.

### Proposed automation (run in Phases 4, 6, 8)
- **Run marker:** a unique `e2e.run` tag per run, set via `AddTag`. This also makes W6 testable.
- **Web + runtime:** Playwright (`mxcli playwright` / playwright-cli) drives `Home_Web`: log in, click each test button, and trigger a crash and breadcrumb (new buttons).
- **Native:** Maestro (or Detox) flow on an Android emulator taps the buttons on `Home_Native`, including the Crash button (the app restarts after it).
- **Assertions, two layers:**
  1. **Payload layer (recorder):** the envelopes for `e2e.run` contain the expected events, levels, exception, breadcrumbs, user and tags, and no transactions. Fast and version-independent, so it runs on every change.
  2. **Server layer (real Sentry):** poll the Sentry REST API with the auth token, filtering on `e2e.run`, and check that the same events are stored and searchable. Keep this client small and version-aware: event search endpoints differ between 23.5 and 26.x.
- **Output:** one result table per (SDK set × server) combination. That table is also the compatibility evidence for §3.

### Evidence: proof per test case that Sentry received the event
Every run against a real Sentry (Phases 4, 6, 8) produces an **evidence report**. A test case passes only when it has all of the following:

| # | Evidence | How it's captured |
|---|---|---|
| 1 | **Trigger screenshot**: the Mendix page right after the test button was clicked | Playwright `page.screenshot()` (web); `maestro takeScreenshot` (native) |
| 2 | **What the SDK sent**: the raw item from the recorder (level, message, exception, breadcrumbs, tags, user, SDK name/version) | Recorder in `--forward` mode in front of the real Sentry, `GET /runs/<e2e.run>` |
| 3 | **What Sentry stored**: the event JSON as returned by the Sentry API, with server-side fields (`groupID`, `dateReceived`, processed stack trace, tags) | `GET /api/0/projects/<org>/<project>/events/<event_id>/` with the auth token; `event_id` comes from (2) |
| 4 | **Sentry UI screenshots** | Playwright, logged in to the local Sentry (stored session): (a) the issue list filtered on the run, `/organizations/<org>/issues/?query=e2e.run:<id>`; (b) the event detail page, `/organizations/<org>/issues/<groupID>/events/<event_id>/`, full page, showing message/exception, tags, user and breadcrumbs |
| 5 | **Negative cases** (below-threshold log levels, disabled config, no transactions = X1) | Recorder item count = 0 for the expected item, and Sentry API search returns 0 results; screenshot of the empty filtered issue list |

**Report layout** per run: `e2e/reports/<date>_<sdk-set>_<server>/`, containing
- `index.html`: one section per test case (§5 id), with pass/fail, the screenshots side by side, and collapsible JSON for (2) and (3)
- `screenshots/<case>-{trigger,issues,event}.png`
- `events/<case>-{sent,stored}.json`
- `summary.md`: the result table

Raw report folders are **not committed** (git-ignored, they get large). After each phase, the `summary.md` plus the event-detail screenshot per test case go into `docs/e2e-results/<phase>/` and are committed. Those form the record of each release.

Notes:
- The same URLs and API endpoints exist in 23.5.2 and 26.11, though the UI looks different. Screenshot steps wait for the event detail to render, and fall back to the API JSON when a page layout changes.
- Ingestion is asynchronous: poll the API (e.g. every 2 s, up to 60 s) before taking the Sentry screenshots.
- Sentry runs locally with test data only; the screenshots contain local DSNs and test users and are safe to commit.

---

## 6. Risks and open decisions
1. ~~Studio Pro 10.24.1~~: resolved, 10.24.1.74050 is installed in `D:\apps\Mendix`. ~~9.24 reference run~~: skipped by decision; the reference is Phase 4.
2. ~~Keep 23.5.2?~~ Decided: **kept**. It's the server matching the SDKs 2.0.0 still ships, and the fallback for checking odd behaviour seen in later tests. Keep the stopped stack in the `sentry-test` distro until 3.0.0 is released.
3. **Trimmed 23.5.2** is not an official configuration. If it misbehaves, run the full stack. It fits in the 15 GB WSL VM, as long as only one stack runs at a time.
4. **`@sentry/react-native` 5.5.0 on RN 0.77 / Native Template 14** may not build. If so, upgrade the native SDK in Phase 3 rather than Phase 7.
5. **React client and the global `mx` API:** `mx.logger.addHandler`, `mx.onError` and `mx.session` need to be verified at runtime.
6. **Removing performance is breaking** for apps that call those actions. It's covered by the 2.0.0 major bump and the release notes.
7. ~~Host~~: decided. A dedicated WSL2 distro `sentry-test` with Docker Engine, removable with `wsl --unregister` (see "Host" in §4). The shared WSL VM already has 15 GB; stop the podman machine during Sentry runs.
8. ~~Browser 10 vs 11~~: decided, **browser 10.78.x** (single `@sentry/core` with RN 8.39; minimum server 25.11.1). Revisit when a React Native SDK on core 11 ships.
9. **Marketplace upgrades** (CommunityCommons, Atlas, Data Widgets, NMR, Encryption, Administration) may bring their own migration work. Removing unused modules and building blocks reduces scope.
