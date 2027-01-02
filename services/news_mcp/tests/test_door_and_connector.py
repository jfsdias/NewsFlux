from __future__ import annotations

import asyncio
import json
import os
import socket
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler
from socketserver import UnixStreamServer

from services.news_mcp import connector, door


class DoorSecurityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.key = b"K" * 48

        async def ok_app(scope, receive, send):
            body = b""
            more = True
            while more:
                msg = await receive()
                body += msg.get("body", b"")
                more = msg.get("more_body", False)
            await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", b"application/json")]})
            await send({"type": "http.response.body", "body": body})

        self.ok_app = ok_app

    def _call(self, app, *, method="POST", path="/mcp", headers=(), chunks=(b'{"ok":true}',), delay=0.0):
        sent = []
        idx = 0

        async def receive():
            nonlocal idx
            if delay:
                await asyncio.sleep(delay)
            if idx < len(chunks):
                chunk = chunks[idx]
                idx += 1
                return {"type": "http.request", "body": chunk, "more_body": idx < len(chunks)}
            return {"type": "http.disconnect"}

        async def send(msg):
            sent.append(msg)

        scope = {"type": "http", "method": method, "path": path, "headers": list(headers)}
        asyncio.run(app(scope, receive, send))
        status = next(m["status"] for m in sent if m["type"] == "http.response.start")
        body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
        return status, body

    def test_auth_methods_paths_rate_limit_size_and_timeout(self) -> None:
        d = door.Door(self.ok_app, self.key, rate_limit=2, body_timeout=1, max_body_bytes=16)

        self.assertEqual(self._call(d, method="GET", path="/healthz")[0], 200)
        self.assertEqual(self._call(d, headers=[])[0], 401)
        self.assertEqual(self._call(d, headers=[(b"authorization", b"Bearer wrong")])[0], 401)

        # Valid bearer & X-Api-Key
        status, body = self._call(d, headers=[(b"authorization", b"Bearer " + self.key)])
        self.assertEqual((status, body), (200, b'{"ok":true}'))

        status2, _ = self._call(d, path="/other", headers=[(b"x-api-key", self.key)])
        self.assertEqual(status2, 404)

        status3, _ = self._call(d, method="GET", headers=[(b"x-api-key", self.key)])
        self.assertEqual(status3, 405)

        # Rate limit (limit=2)
        self.assertEqual(self._call(d, headers=[(b"x-api-key", self.key)])[0], 200)
        self.assertEqual(self._call(d, headers=[(b"x-api-key", self.key)])[0], 429)

        # Oversized body -> 413
        d2 = door.Door(self.ok_app, self.key, rate_limit=10, body_timeout=1, max_body_bytes=10)
        self.assertEqual(self._call(d2, headers=[(b"x-api-key", self.key)], chunks=(b"12345678901",))[0], 413)

        # Slow-drip timeout -> 408
        d3 = door.Door(self.ok_app, self.key, rate_limit=10, body_timeout=0.05, max_body_bytes=100)
        self.assertEqual(self._call(d3, headers=[(b"x-api-key", self.key)], chunks=(b"a", b"b"), delay=0.1)[0], 408)


class ConnectorMcpProtocolTests(unittest.TestCase):
    def test_mcp_initialize_tools_list_and_calls_over_unix_socket_with_minimal_logs(self) -> None:
        seen_paths: list[str] = []

        class FakeGatekeeperHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                seen_paths.append(self.path)
                payload = json.dumps({"text": f"OK:{self.path.split('?')[0]}"}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *args):
                pass

        with tempfile.TemporaryDirectory() as tmpdir:
            gk_sock = os.path.join(tmpdir, "gk.sock")
            srv = UnixStreamServer(gk_sock, FakeGatekeeperHandler)
            thread = threading.Thread(target=srv.serve_forever, daemon=True)
            thread.start()

            prev_sock = os.environ.get("NEWS_MCP_GATEKEEPER_SOCKET")
            os.environ["NEWS_MCP_GATEKEEPER_SOCKET"] = gk_sock
            try:
                mcp_instance = connector.create_mcp()
                app = door.Door(mcp_instance.streamable_http_app(), b"Z" * 48)
                headers = [
                    (b"host", b"localhost"),
                    (b"content-type", b"application/json"),
                    (b"accept", b"application/json, text/event-stream"),
                    (b"authorization", b"Bearer " + b"Z" * 48),
                ]

                async def run_rpc(payload: dict) -> tuple[int, dict]:
                    raw = json.dumps(payload).encode("utf-8")
                    delivered = False
                    sent = []

                    async def receive():
                        nonlocal delivered
                        if not delivered:
                            delivered = True
                            return {"type": "http.request", "body": raw, "more_body": False}
                        return {"type": "http.disconnect"}

                    async def send(msg):
                        sent.append(msg)

                    scope = {
                        "type": "http",
                        "method": "POST",
                        "path": "/mcp",
                        "headers": headers,
                        "client": ("127.0.0.1", 0),
                    }
                    await app(scope, receive, send)
                    status = next(m["status"] for m in sent if m["type"] == "http.response.start")
                    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
                    return status, json.loads(body.decode("utf-8"))

                async def run_all():
                    async with mcp_instance.session_manager.run():
                        st, init_resp = await run_rpc(
                            {
                                "jsonrpc": "2.0",
                                "id": 1,
                                "method": "initialize",
                                "params": {
                                    "protocolVersion": "2025-03-26",
                                    "capabilities": {},
                                    "clientInfo": {"name": "test", "version": "1"},
                                },
                            }
                        )
                        st2, list_resp = await run_rpc({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
                        with self.assertLogs("news_mcp.connector", level="INFO") as logs:
                            st3, call_resp = await run_rpc(
                                {
                                    "jsonrpc": "2.0",
                                    "id": 3,
                                    "method": "tools/call",
                                    "params": {"name": "buscar", "arguments": {"texto": "segredo_consulta"}},
                                }
                            )
                        return st, init_resp, st2, list_resp, st3, call_resp, logs

                st, init_resp, st2, list_resp, st3, call_resp, logs = asyncio.run(run_all())
                self.assertEqual(st, 200)
                instructions = init_resp["result"]["instructions"]
                self.assertIn("panorama", instructions)
                self.assertIn("terceiros", instructions)

                self.assertEqual(st2, 200)
                tools = {t["name"]: t for t in list_resp["result"]["tools"]}
                self.assertEqual(set(tools), {"panorama", "temas", "buscar", "ler", "fontes", "salvas"})
                for tool in tools.values():
                    ann = tool["annotations"]
                    self.assertTrue(ann["readOnlyHint"])
                    self.assertFalse(ann["destructiveHint"])
                    self.assertTrue(ann["idempotentHint"])
                    self.assertTrue(ann["openWorldHint"])

                self.assertEqual(st3, 200)
                self.assertEqual(call_resp["result"]["content"][0]["text"], "OK:/buscar")
                self.assertNotIn("structuredContent", call_resp["result"])
                log_output = "\n".join(logs.output)
                self.assertIn("buscar ok", log_output)
                self.assertNotIn("segredo_consulta", log_output)
            finally:
                if prev_sock is None:
                    os.environ.pop("NEWS_MCP_GATEKEEPER_SOCKET", None)
                else:
                    os.environ["NEWS_MCP_GATEKEEPER_SOCKET"] = prev_sock
                srv.shutdown()
                srv.server_close()


if __name__ == "__main__":
    unittest.main()
