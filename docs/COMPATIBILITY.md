# Compatibility and test results

All runs: Mendix 10.24.1 (React client) on a local runtime, web in Chrome (Playwright), native in the Native Template 14.1.21 developer app on an Android emulator. Sentry self-hosted in WSL2 (23.5.2 trimmed; 26.11.0 `errors-only`). Each run was recorded with screenshots and the stored events; that evidence is kept outside this repository. Run ids are listed below.

## Compatibility matrix: Sentry module × Sentry server

| Module (SDKs) | Self-hosted **23.5.2** | Self-hosted **26.11.0** |
|---|---|---|
| **2.0.0** (browser 7.52.0, RN 5.5.0, Java 4.3.0) | ✅ web + runtime, native (Phase 4)<br>log levels: default (WARNING) only | ✅ web + runtime, native (Phase 6)<br>log levels: default (WARNING) only |
| **2.0.1** (2.0.0 + gson 2.15.0, fixes CVE-2022-25647) | not tested (same SDKs as 2.0.0) | ✅ web + runtime (run `p201-88adb632`, 12 events)<br>native not rerun: unchanged, gson is runtime-only |
| **3.0.0** (browser 10.78.0, RN 8.39.0, Java 8.69.0) | ✅ web + runtime, native (probe)<br>✅ log levels default + TRACE (log levels)<br>⚠️ works, but below the SDKs' supported minimum (25.11.1) | ✅ web + runtime, native (Phase 8)<br>✅ log levels default + TRACE (log levels) |

Runs per cell:

| Module | Server | Web + runtime | Native | Log levels (web default / web levels / native default / native levels) |
|---|---|---|---|---|
| 2.0.0 | 23.5.2 | `p4-2385f15a` (12 events) | `n4-c7f8a9d6` (5) | – |
| 2.0.0 | 26.11.0 | `p6-c9a4ed0d` (12) | `n6-9ffeccde` (5) | – |
| 2.0.1 | 26.11.0 | `p201-88adb632` (12) | – | – |
| 3.0.0 | 23.5.2 | `p8b-70caca28` (12) | `n8b-8e10f11b` (5) | `lw-9cdb2dcd` / `lw-096b2993` / `ln-1e5a00c1` / `ln-f0106d3b` |
| 3.0.0 | 26.11.0 | `p8-00903581` (12) | `n8-1073c692` (5) | `lw-e31e827f` / `lw-4f881dd1` / `ln-3fd438de` / `ln-d5475525` |

Notes:
- "2.0.0" runs used the module code that was released as 2.0.0 (`releases/Sentry-2.0.0.mpk`); the Phase 4 runs were made just before the package was exported, with the same code.
- "3.0.0" is the `migration/10.24` code with the newest SDKs, released as `releases/Sentry-3.0.0.mpk` (Phase 9: smoke test, upgrade test from 2.0.0 and final run `lw-3414c6bf`, see release-3.0.0-26.11).
- Java dependencies: since 2.0.1 / 3.0.0 the module declares its jars as managed dependencies (`vendorlib/`) instead of `userlib`. Verified with clean classpaths: 2.0.1 run `p201m-355431ec`, 3.0.0 run `lw-8eb34c0b` (managed-deps-3.0.0-26.11, 10/10 present, 9/9 absent). The earlier 3.0.0 runs in the main checkout had stale 4.3.0/gson jars left in `deployment/model/lib/userlib` by previous builds; the Mendix runtime evicts the older of two versions of the same artifact ("Evicted sentry-4.3.0.jar by sentry-8.69.0.jar" in the runtime log), so those runs used 8.69.0 only and the results stand.
- Not tested: module 1.x (the 9.24 reference run was skipped), sentry.io (SaaS), other self-hosted versions. Supported server ranges per SDK are in [MIGRATION_PLAN.md §3](MIGRATION_PLAN.md).
- Covered per web + runtime run: runtime log redirection (WARNING threshold), runtime exception, web breadcrumb, Capture Message, uncaught client error, user, tags, flush. Per native run: log redirection, Capture Message, crash, breadcrumb before init, anonymous user, tags.
