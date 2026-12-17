"""Self-test for recorder.py. Run: python -I tools/envelope-recorder/test_recorder.py"""
import base64
import gzip
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.request
import zlib
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import recorder  # noqa: E402


def start(forward=None):
    tmp = tempfile.mkdtemp(prefix="recorder-test-")
    handler = type("H", (recorder.Handler,), {
        "store": recorder.Store(tmp), "forward": forward, "quiet": True})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, "http://127.0.0.1:%d" % server.server_address[1], tmp


def request(url, data=None, headers=None, method=None):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    with urllib.request.urlopen(req, timeout=10) as resp:
        body = resp.read()
        return resp.status, dict(resp.headers), (json.loads(body) if body and body[:1] in b"[{" else body)


def envelope(event, with_length, extra_items=()):
    header = json.dumps({"event_id": event["event_id"], "sent_at": "2026-12-16T00:00:00Z",
                         "sdk": {"name": "sentry.javascript.browser", "version": "7.52.0"}}).encode()
    payload = json.dumps(event).encode()
    item = {"type": "event"}
    if with_length:
        item["length"] = len(payload)
    parts = [header, json.dumps(item).encode(), payload]
    for item_type, data in extra_items:
        parts += [json.dumps({"type": item_type}).encode(), json.dumps(data).encode()]
    return b"\n".join(parts) + b"\n"


EVENT = {"event_id": "a" * 32, "level": "error", "message": "boom",
         "tags": {"e2e.run": "run-1"}, "breadcrumbs": {"values": [{"message": "crumb"}]}}


class RecorderTest(unittest.TestCase):
    def setUp(self):
        self.server, self.url, self.tmp = start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def items(self, run):
        return request(self.url + "/runs/" + run)[2]

    def test_envelope_with_length_and_client_report(self):
        body = envelope(EVENT, True, [("client_report", {"discarded_events": []})])
        status, headers, resp = request(self.url + "/api/1/envelope/?sentry_key=x&sentry_version=7",
                                        body, {"Content-Type": "text/plain;charset=UTF-8"})
        self.assertEqual(status, 200)
        self.assertEqual(resp, {"id": "a" * 32})
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "*")
        items = self.items("run-1")
        # the client report has no tags, but inherits the run from its envelope
        self.assertEqual([i["item_type"] for i in items], ["event", "client_report"])
        self.assertEqual(items[0]["payload"]["breadcrumbs"]["values"][0]["message"], "crumb")
        self.assertEqual(items[0]["sdk"]["version"], "7.52.0")
        self.assertEqual(items[0]["summary"], "[error] boom")

    def test_envelope_without_length_gzip_and_tag_list(self):
        event = dict(EVENT, event_id="b" * 32, tags=[["e2e.run", "run-2"], ["x", "y"]])
        body = gzip.compress(envelope(event, False))
        request(self.url + "/api/7/envelope/", body, {"Content-Encoding": "gzip"})
        items = self.items("run-2")
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["project"], "7")

    def test_store_plain_and_legacy_base64_zlib(self):
        request(self.url + "/api/1/store/", json.dumps(dict(EVENT, tags={"e2e.run": "run-3"})).encode())
        legacy = base64.b64encode(zlib.compress(json.dumps(dict(EVENT, tags={"e2e.run": "run-3"})).encode()))
        request(self.url + "/api/1/store/", legacy)
        self.assertEqual(len(self.items("run-3")), 2)

    def test_untagged_runs_api_and_delete(self):
        request(self.url + "/api/1/envelope/", envelope(dict(EVENT, tags={}), True))
        self.assertEqual(request(self.url + "/runs")[2], {recorder.UNTAGGED: 1})
        self.assertTrue(os.path.exists(os.path.join(self.tmp, recorder.UNTAGGED + ".jsonl")))
        self.assertEqual(request(self.url + "/runs/" + recorder.UNTAGGED, method="DELETE")[2], {"deleted": True})
        self.assertEqual(request(self.url + "/runs")[2], {})

    def test_exception_summary_and_cors_preflight(self):
        event = {"event_id": "c" * 32, "level": "fatal", "tags": {"e2e.run": "run-4"},
                 "exception": {"values": [{"type": "TypeError", "value": "x is undefined"}]}}
        request(self.url + "/api/1/envelope/", envelope(event, True))
        self.assertEqual(self.items("run-4")[0]["summary"], "[fatal] TypeError: x is undefined")
        status, headers, _ = request(self.url + "/api/1/envelope/", method="OPTIONS",
                                     headers={"Access-Control-Request-Headers": "content-type"})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("Access-Control-Allow-Headers"), "content-type")

    def test_bad_payload_returns_400(self):
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            request(self.url + "/api/1/envelope/", b"{}\nnot-json\n")
        self.assertEqual(ctx.exception.code, 400)

    def test_forward_records_and_passes_through(self):
        upstream, upstream_url, _ = start()
        try:
            front, front_url, _ = start(forward=upstream_url)
            try:
                status, _, resp = request(front_url + "/api/1/envelope/?sentry_key=x", envelope(EVENT, True))
                self.assertEqual((status, resp), (200, {"id": "a" * 32}))
                self.assertEqual(len(request(front_url + "/runs/run-1")[2]), 1)
                self.assertEqual(len(request(upstream_url + "/runs/run-1")[2]), 1)
            finally:
                front.shutdown()
                front.server_close()
        finally:
            upstream.shutdown()
            upstream.server_close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
