"""Unit tests for label_with_llm.py against a MOCKED HTTP server. Never a real gateway."""

from __future__ import annotations

import http.client
import json
import os
import stat
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
for entry in (str(REPO), str(HERE)):
    if entry not in sys.path:
        sys.path.insert(0, entry)

import label_with_llm  # noqa: E402

KEY = "sk-mocked-test-key"


class MockLiteLLMHandler(BaseHTTPRequestHandler):
    """Records requests; answers /v1/chat/completions with scripted strict JSON."""

    requests: list[dict] = []
    scripted: dict = {}
    fail_batches: set[int] = set()

    def log_message(self, *_args):  # silence
        pass

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("content-length", "0"))
        body = json.loads(self.rfile.read(length).decode("utf-8"))
        type(self).requests.append({"path": self.path, "headers": dict(self.headers), "body": body})
        if self.path != "/v1/chat/completions":
            self.send_response(404)
            self.end_headers()
            return
        if self.headers.get("Authorization") != f"Bearer {KEY}":
            self.send_response(401)
            self.end_headers()
            self.rfile.read(0)
            return
        user = body["messages"][-1]["content"]
        batch = json.loads(user.split("\n", 1)[1])
        first_id = batch[0]["id"]
        if first_id in MockLiteLLMHandler.fail_batches:
            # not strict JSON for this batch
            content = json.dumps({"results": [{"id": -1}]})
        else:
            results = []
            for entry in batch:
                scripted = MockLiteLLMHandler.scripted.get(entry["id"])
                results.append(
                    scripted
                    if scripted is not None
                    else {"id": entry["id"], "clickbait": 1, "signals": ["curiosity_gap"]}
                )
            content = json.dumps({"results": results})
        raw = json.dumps({"choices": [{"message": {"content": content}}]}).encode("utf-8")
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


class LabelWithLLMTests(unittest.TestCase):
    def setUp(self) -> None:
        MockLiteLLMHandler.requests = []
        MockLiteLLMHandler.scripted = {}
        MockLiteLLMHandler.fail_batches = set()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), MockLiteLLMHandler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.port = self.server.server_address[1]
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.key_file = Path(self.tmp.name) / "key.txt"
        self.key_file.write_text(KEY + "\n", encoding="ascii")
        os.chmod(self.key_file, stat.S_IRUSR | stat.S_IWUSR)

    def connection_factory(self, host, port, peer, timeout):
        return http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)

    def make_client(self):
        return label_with_llm.build_client(
            {"STORY_RANKER_LITELLM_BASE_URL": "https://gateway.test"},
            key_file=str(self.key_file),
            connection_factory=self.connection_factory,
        )

    def write_input(self, rows) -> Path:
        path = Path(self.tmp.name) / "titles.jsonl"
        with path.open("w", encoding="utf-8") as handle:
            for row in rows:
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        return path

    def test_batches_of_20_titles_only_temperature_0_non_streaming(self):
        rows = [
            {"title": f"Title number {i}", "lead": "SECRET BODY " + str(i), "url": "https://x.example/a"}
            for i in range(1, 46)
        ]
        path = self.write_input(rows)
        client = self.make_client()
        titles = label_with_llm.read_titles(path)
        labels, unlabeled = label_with_llm.label_titles(titles, client=client, model="homebrain-qwen-m4")
        self.assertEqual(unlabeled, 0)
        self.assertEqual(len(labels), 45)
        requests = MockLiteLLMHandler.requests
        self.assertEqual(len(requests), 3, "45 titles -> batches of 20/20/5")
        for request in requests:
            body = request["body"]
            self.assertEqual(body["temperature"], 0)
            self.assertNotIn("stream", body, "non-streaming")
            self.assertEqual(body["response_format"], {"type": "json_object"})
            self.assertEqual(body["model"], "homebrain-qwen-m4")
            user = body["messages"][-1]["content"]
            batch = json.loads(user.split("\n", 1)[1])
            for entry in batch:
                self.assertEqual(set(entry), {"id", "title"}, "titles only: no bodies, no URLs")
                self.assertNotIn("SECRET BODY", user)
        self.assertEqual([len(json.loads(r["body"]["messages"][-1]["content"].split("\n", 1)[1])) for r in requests], [20, 20, 5])
        self.assertEqual([label["id"] for label in labels], list(range(1, 46)))
        for label in labels:
            self.assertEqual(set(label), {"id", "clickbait", "signals"})
            self.assertIn(label["clickbait"], (0, 1))

    def test_ids_come_from_the_row_when_present(self):
        rows = [{"id": 900, "title": "A"}, {"id": 901, "title": "B"}, {"title": "C"}]
        path = self.write_input(rows)
        titles = label_with_llm.read_titles(path)
        self.assertEqual([t["id"] for t in titles], [900, 901, 3])

    def test_invalid_json_batch_yields_no_labels_and_is_not_guessed(self):
        rows = [{"title": f"T{i}"} for i in range(1, 26)]
        path = self.write_input(rows)
        MockLiteLLMHandler.fail_batches = {21}  # second batch (21..25)
        labels, unlabeled = label_with_llm.label_titles(
            label_with_llm.read_titles(path), client=self.make_client(), model="homebrain-qwen-m4"
        )
        self.assertEqual([label["id"] for label in labels], list(range(1, 21)))
        self.assertEqual(unlabeled, 5)

    def test_scripted_labels_and_signals_pass_through(self):
        MockLiteLLMHandler.scripted = {1: {"id": 1, "clickbait": 0, "signals": ["substantive"]}}
        rows = [{"title": "Central bank holds rate"}]
        path = self.write_input(rows)
        out = Path(self.tmp.name) / "labels.llm.jsonl"
        code = label_with_llm.main(
            ["--input", str(path), "--output", str(out), "--key-file", str(self.key_file), "--model", "homebrain-qwen-m4"],
            {},
            client=self.make_client(),
        )
        self.assertEqual(code, 0)
        lines = [json.loads(line) for line in out.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(lines, [{"id": 1, "clickbait": 0, "signals": ["substantive"]}])

    def test_main_writes_labels_file_and_never_echoes_the_key(self):
        rows = [{"title": f"T{i}"} for i in range(1, 4)]
        path = self.write_input(rows)
        out = Path(self.tmp.name) / "labels.llm.jsonl"
        code = label_with_llm.main(
            ["--input", str(path), "--output", str(out), "--key-file", str(self.key_file)],
            {"STORY_RANKER_LITELLM_BASE_URL": "https://gateway.test"},
            connection_factory=self.connection_factory,
        )
        self.assertEqual(code, 0)
        content = out.read_text(encoding="utf-8")
        self.assertNotIn(KEY, content)
        self.assertEqual(len(content.splitlines()), 3)
        # the key reached the server as a Bearer header, and only there
        for request in MockLiteLLMHandler.requests:
            self.assertEqual(request["headers"].get("Authorization"), f"Bearer {KEY}")

    def test_key_file_missing_fails_without_leaking(self):
        path = self.write_input([{"title": "T1"}])
        out = Path(self.tmp.name) / "labels.llm.jsonl"
        code = label_with_llm.main(
            ["--input", str(path), "--output", str(out), "--key-file", "/nonexistent/key"],
            {"STORY_RANKER_LITELLM_BASE_URL": "https://gateway.test"},
            connection_factory=self.connection_factory,
        )
        self.assertEqual(code, 1)
        self.assertFalse(out.exists())

    def test_gateway_error_marks_batch_unlabeled(self):
        class FailingClient:
            def chat_json(self, *args, **kwargs):
                raise label_with_llm.GatewayError("GATEWAY_UNREACHABLE")

        labels, unlabeled = label_with_llm.label_titles([{"id": 1, "title": "A"}, {"id": 2, "title": "B"}], client=FailingClient(), model="m")
        self.assertEqual(labels, [])
        self.assertEqual(unlabeled, 2)

    def test_parse_reply_is_strict(self):
        batch = [{"id": 1, "title": "A"}, {"id": 2, "title": "B"}]
        self.assertIsNone(label_with_llm.parse_reply({"results": [{"id": 1, "clickbait": 1}]}, batch))
        self.assertIsNone(label_with_llm.parse_reply({"results": [{"id": 1, "clickbait": 2}, {"id": 2, "clickbait": 1}]}, batch))
        self.assertIsNone(label_with_llm.parse_reply({"results": [{"id": 2, "clickbait": 1}, {"id": 1, "clickbait": 1}]}, batch))
        parsed = label_with_llm.parse_reply(
            {"results": [{"id": 1, "clickbait": 1, "signals": ["x"]}, {"id": 2, "clickbait": 0, "signals": "no"}]},
            batch,
        )
        self.assertEqual(parsed[1]["signals"], [])
        self.assertEqual(parsed[0]["signals"], ["x"])


if __name__ == "__main__":
    unittest.main()
