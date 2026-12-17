# Sentry envelope recorder

A tiny stand-in for a Sentry server, used by the e2e tests (tier 1 in `docs/MIGRATION_PLAN.md`). It accepts what the Sentry SDKs send and stores every item, grouped by the event tag `e2e.run`. Tests can then assert on exactly what the SDK sent, without a full Sentry stack and without depending on Sentry's version-specific REST API.

Python 3.8+, standard library only. Nothing to install.

## Run

```sh
python -I tools/envelope-recorder/recorder.py                  # http://127.0.0.1:9001
python -I tools/envelope-recorder/recorder.py --host 0.0.0.0   # reachable from physical devices
python -I tools/envelope-recorder/recorder.py --forward http://localhost:9000   # record AND pass through to a real Sentry
```

Point the module's DSN at it. Any key and any project id work:

| Client | DSN |
|---|---|
| Mendix runtime, web (browser on the same PC) | `http://public@localhost:9001/1` |
| Android emulator | `http://public@10.0.2.2:9001/3` |
| Physical device | `http://public@<PC LAN IP>:9001/3` (start with `--host 0.0.0.0`) |

Use a different project id per platform (e.g. 1 = runtime, 2 = web, 3 = native). It's recorded as `project`.

## Query

| Request | Returns |
|---|---|
| `GET /runs` | `{run_id: item_count}` |
| `GET /runs/<run_id>` | list of recorded items |
| `DELETE /runs/<run_id>` | forget a run (the JSONL file is kept) |
| `GET /health` | `ok` |

Events without an `e2e.run` tag go to run `_untagged`. Items without tags, such as client reports, inherit the run of the envelope they came in.

Each recorded item has these fields:
- `received`, `project`, `endpoint` (`envelope` / `store`), `user_agent`
- `run`, `item_type` (`event`, `transaction`, `client_report`, `session`, …), `event_id`, `sdk`
- `envelope_header`, `item_header`
- `payload`: the parsed JSON (level, message, exception, breadcrumbs, tags, user, …)
- `summary`: a one-line description

Everything is also appended to `recordings/<run_id>.jsonl` next to the script (ignored by git).

## Supported input
- `POST /api/<project>/envelope/`: envelope format, items with or without `length`. Used by JS 7+, React Native 5+ and Java 4+.
- `POST /api/<project>/store/`: legacy JSON, also base64 + zlib.
- `Content-Encoding: gzip` / `deflate`. The Java SDK sends gzip.
- CORS preflight, so the browser SDK can post cross-origin.

Responses are `200 {"id": "<event_id>"}`, or `400` with the parse error.

## Test

```sh
python -I tools/envelope-recorder/test_recorder.py
```

Also verified by hand against the module's real `userlib/sentry-4.3.0.jar`: the message, exception, breadcrumb, environment and tag were all recorded.
