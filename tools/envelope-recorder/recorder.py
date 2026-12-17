#!/usr/bin/env python3
"""Sentry envelope recorder: a tiny stand-in for a Sentry server, for e2e tests.

Accepts what Sentry SDKs send and stores every item, grouped by the event tag
`e2e.run`, so tests can assert on exactly what the SDK sent.

  Ingest (what SDKs call; point the DSN at this server):
    POST /api/<project>/envelope/     envelope format (JS 7+, RN 5+, Java 4+)
    POST /api/<project>/store/        legacy single-event JSON
  Query (for test assertions):
    GET    /runs                      {run_id: item_count}
    GET    /runs/<run_id>             list of recorded items
    DELETE /runs/<run_id>             forget a run
    GET    /health                    "ok"

DSN example: http://public@localhost:9001/1   (any key, any project id)

Options:
  --port 9001 --host 127.0.0.1        127.0.0.1 is enough for the Mendix runtime,
                                      the browser and the Android emulator (10.0.2.2).
                                      Use 0.0.0.0 for physical devices.
  --data DIR                          JSONL per run is appended here
                                      (default: recordings/ next to this script)
  --forward http://localhost:9000     also forward every ingest request to a real
                                      Sentry and return its response (record + pass through)

Stdlib only; Python 3.8+.
"""
import argparse
import base64
import gzip
import json
import re
import sys
import threading
import time
import urllib.error
import urllib.request
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

UNTAGGED = "_untagged"
INGEST_RE = re.compile(r"^/api/(?P<project>[^/]+)/(?P<endpoint>envelope|store)/?$")


def decompress(body, encoding):
    encoding = (encoding or "").lower().strip()
    if encoding == "gzip":
        return gzip.decompress(body)
    if encoding == "deflate":
        try:
            return zlib.decompress(body)
        except zlib.error:
            return zlib.decompress(body, -zlib.MAX_WBITS)
    if encoding in ("", "identity"):
        return body
    raise ValueError("unsupported Content-Encoding: " + encoding)


def parse_json(raw):
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None


def parse_envelope(body):
    """Return (envelope_header, [(item_header, payload_bytes), ...])."""
    pos = 0

    def read_line():
        nonlocal pos
        end = body.find(b"\n", pos)
        if end == -1:
            end = len(body)
        line, pos = body[pos:end], end + 1
        return line

    header = parse_json(read_line()) or {}
    items = []
    while pos < len(body):
        line = read_line()
        if not line.strip():
            continue
        item_header = parse_json(line)
        if item_header is None:
            raise ValueError("invalid item header: %r" % line[:200])
        length = item_header.get("length")
        if length is not None:
            payload = body[pos:pos + length]
            pos += length
            if body[pos:pos + 1] == b"\n":
                pos += 1
        else:
            payload = read_line()
        items.append((item_header, payload))
    return header, items


def parse_store(body):
    """Legacy /store/: plain JSON, or base64(zlib(JSON)) from very old SDKs."""
    event = parse_json(body)
    if event is None:
        event = parse_json(zlib.decompress(base64.b64decode(body)))
    return event


def run_id_of(payload):
    if not isinstance(payload, dict):
        return None
    tags = payload.get("tags")
    if isinstance(tags, dict):
        return tags.get("e2e.run")
    if isinstance(tags, list):  # [[key, value], ...]
        for pair in tags:
            if isinstance(pair, (list, tuple)) and len(pair) == 2 and pair[0] == "e2e.run":
                return pair[1]
    return None


class Store:
    def __init__(self, data_dir):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.runs = {}

    def add(self, record):
        run = record["run"]
        with self.lock:
            self.runs.setdefault(run, []).append(record)
            safe = re.sub(r"[^A-Za-z0-9._-]", "_", run)
            with open(self.data_dir / (safe + ".jsonl"), "a", encoding="utf-8") as f:
                f.write(json.dumps(record) + "\n")

    def summary(self):
        with self.lock:
            return {run: len(items) for run, items in self.runs.items()}

    def get(self, run):
        with self.lock:
            return list(self.runs.get(run, []))

    def delete(self, run):
        with self.lock:
            return self.runs.pop(run, None) is not None


class Handler(BaseHTTPRequestHandler):
    server_version = "SentryEnvelopeRecorder/1.0"
    store = None
    forward = None
    quiet = False

    # --- helpers -----------------------------------------------------------
    def send(self, status, body=b"", content_type="application/json", extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, indent=1).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Expose-Headers", "x-sentry-rate-limits, retry-after")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        if not self.quiet:
            sys.stderr.write("[recorder] %s %s\n" % (self.address_string(), fmt % args))

    # --- HTTP verbs --------------------------------------------------------
    def do_OPTIONS(self):  # CORS preflight from browsers
        self.send(200, b"", "text/plain", {
            "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": self.headers.get("Access-Control-Request-Headers", "*"),
            "Access-Control-Max-Age": "86400",
        })

    def do_GET(self):
        path = self.path.split("?", 1)[0].rstrip("/")
        if path == "/health":
            return self.send(200, "ok", "text/plain")
        if path == "/runs":
            return self.send(200, self.store.summary())
        if path.startswith("/runs/"):
            return self.send(200, self.store.get(path[len("/runs/"):]))
        self.send(404, {"detail": "not found"})

    def do_DELETE(self):
        path = self.path.split("?", 1)[0].rstrip("/")
        if path.startswith("/runs/"):
            found = self.store.delete(path[len("/runs/"):])
            return self.send(200 if found else 404, {"deleted": found})
        self.send(404, {"detail": "not found"})

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        m = INGEST_RE.match(path)
        if not m:
            return self.send(404, {"detail": "not found"})
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        try:
            body = decompress(raw, self.headers.get("Content-Encoding"))
            records = self.to_records(m.group("project"), m.group("endpoint"), body)
        except Exception as e:  # report, but don't crash the server
            self.log_message("could not parse %s: %s", path, e)
            return self.send(400, {"detail": str(e)})
        for r in records:
            self.store.add(r)
            if not self.quiet:
                sys.stderr.write("[recorder] run=%s project=%s %s %s\n" % (
                    r["run"], r["project"], r["item_type"], r.get("summary", "")))
        if self.forward:
            return self.forward_request(raw)
        event_id = next((r["event_id"] for r in records if r.get("event_id")), None)
        self.send(200, {"id": event_id})

    # --- ingest ------------------------------------------------------------
    def to_records(self, project, endpoint, body):
        now = time.time()
        base = {"received": now, "project": project, "endpoint": endpoint,
                "user_agent": self.headers.get("User-Agent")}
        if endpoint == "store":
            event = parse_store(body)
            return [dict(base, run=run_id_of(event) or UNTAGGED, item_type="event",
                         event_id=(event or {}).get("event_id"),
                         sdk=(event or {}).get("sdk"), envelope_header=None,
                         item_header=None, payload=event, summary=summarize(event))]
        header, items = parse_envelope(body)
        envelope_run = None
        parsed = []
        for item_header, payload in items:
            data = parse_json(payload)
            if data is None:  # attachments etc.: keep size only
                data = {"_binary_length": len(payload)}
            parsed.append((item_header, data))
            envelope_run = envelope_run or run_id_of(data)
        records = []
        for item_header, data in parsed:
            records.append(dict(
                base,
                run=run_id_of(data) or envelope_run or UNTAGGED,
                item_type=item_header.get("type"),
                event_id=header.get("event_id") or (data.get("event_id") if isinstance(data, dict) else None),
                sdk=header.get("sdk") or (data.get("sdk") if isinstance(data, dict) else None),
                envelope_header=header, item_header=item_header,
                payload=data, summary=summarize(data)))
        return records

    def forward_request(self, raw):
        url = self.forward.rstrip("/") + self.path
        headers = {k: v for k, v in self.headers.items()
                   if k.lower() not in ("host", "content-length", "connection")}
        req = urllib.request.Request(url, data=raw, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                status, body = resp.status, resp.read()
                ctype = resp.headers.get("Content-Type", "application/json")
        except urllib.error.HTTPError as e:
            status, body = e.code, e.read()
            ctype = e.headers.get("Content-Type", "application/json")
        except OSError as e:
            self.log_message("forward to %s failed: %s", url, e)
            return self.send(502, {"detail": "forward failed: %s" % e})
        self.send(status, body, ctype)


def summarize(data):
    if not isinstance(data, dict):
        return ""
    level = data.get("level")
    msg = data.get("message")
    if isinstance(msg, dict):
        msg = msg.get("formatted") or msg.get("message")
    if not msg:
        values = (data.get("exception") or {}).get("values") or []
        if values:
            msg = "%s: %s" % (values[-1].get("type"), values[-1].get("value"))
    parts = [p for p in (level and "[%s]" % level, msg and str(msg)[:120]) if p]
    return " ".join(parts)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=9001)
    ap.add_argument("--data", default=str(Path(__file__).resolve().parent / "recordings"))
    ap.add_argument("--forward", default=None, help="base URL of a real Sentry, e.g. http://localhost:9000")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    Handler.store = Store(args.data)
    Handler.forward = args.forward
    Handler.quiet = args.quiet
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    sys.stderr.write("[recorder] listening on http://%s:%d  data=%s  forward=%s\n" % (
        args.host, args.port, Path(args.data).resolve(), args.forward or "-"))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
