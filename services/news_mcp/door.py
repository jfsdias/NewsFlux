"""HTTP entry door for the news-mcp connector (port of Porta from servidor-mcp).

Validates the access key in constant time, enforces POST /mcp only, per-minute rate limiting,
and strict body size and read-timeout bounds before handing off to FastMCP.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import os
import socket
import sys
import time
from collections import deque

DEFAULT_RATE_LIMIT = 60
MAX_BODY_BYTES = 64 * 1024
DEFAULT_BODY_TIMEOUT_SECONDS = 15
DEFAULT_KEY_FILE = "/run/secrets/news_mcp_key"
MIN_KEY_LENGTH = 43

log = logging.getLogger("news_mcp.connector")


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.environ.get(name, default).split(",") if item.strip()]


def rate_limit_per_minute() -> int:
    raw = os.environ.get("NEWS_MCP_RATE_LIMIT", str(DEFAULT_RATE_LIMIT)).strip()
    if not raw.isdecimal() or not 1 <= int(raw) <= 10_000:
        raise ValueError("NEWS_MCP_RATE_LIMIT must be 1 to 10000")
    return int(raw)


def body_timeout_seconds() -> int:
    raw = os.environ.get("NEWS_MCP_BODY_TIMEOUT_SECONDS", str(DEFAULT_BODY_TIMEOUT_SECONDS)).strip()
    if not raw.isdecimal() or not 1 <= int(raw) <= 120:
        raise ValueError("NEWS_MCP_BODY_TIMEOUT_SECONDS must be 1 to 120")
    return int(raw)


class Door:
    """Checks the access key before anything else, limits request rate, and bounds body size/time."""

    def __init__(
        self,
        app,
        key: bytes,
        *,
        rate_limit: int | None = None,
        body_timeout: int | None = None,
        max_body_bytes: int = MAX_BODY_BYTES,
    ) -> None:
        self.app = app
        self.key = key
        self.rate_limit = rate_limit if rate_limit is not None else rate_limit_per_minute()
        self.body_timeout = body_timeout if body_timeout is not None else body_timeout_seconds()
        self.max_body_bytes = max_body_bytes
        self.allowed: deque[float] = deque()
        self.rejected: deque[float] = deque()

    @staticmethod
    def is_full(queue: deque[float], limit: int) -> bool:
        now = time.monotonic()
        while queue and now - queue[0] > 60.0:
            queue.popleft()
        if len(queue) >= limit:
            return True
        queue.append(now)
        return False

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        if scope["path"] == "/healthz":
            return await self.respond(send, 200, b"ok")

        headers = dict(scope["headers"])
        auth = headers.get(b"authorization", b"").strip()
        if auth[:7].lower() == b"bearer ":
            auth = auth[7:].strip()
        api_key = headers.get(b"x-api-key", b"").strip()

        # Bitwise OR (never short-circuit `or`) so both digests are always compared in constant time.
        if not (hmac.compare_digest(auth, self.key) | hmac.compare_digest(api_key, self.key)):
            if not self.is_full(self.rejected, 30):
                log.warning("%s 401", time.strftime("%F %T"))
            return await self.respond(send, 401, b"unauthorized", [(b"www-authenticate", b"Bearer")])

        if scope["path"] != "/mcp":
            return await self.respond(send, 404, b"not found")
        if scope["method"] != "POST":
            return await self.respond(send, 405, b"use POST", [(b"allow", b"POST")])
        if self.is_full(self.allowed, self.rate_limit):
            return await self.respond(send, 429, b"too many requests", [(b"retry-after", b"30")])

        body = b""
        more = True
        try:
            async with asyncio.timeout(self.body_timeout):
                while more:
                    message = await receive()
                    if message["type"] == "http.disconnect":
                        return
                    body += message.get("body", b"")
                    more = message.get("more_body", False)
                    if len(body) > self.max_body_bytes:
                        break
        except TimeoutError:
            return await self.respond(send, 408, b"request timeout", [(b"connection", b"close")])

        if len(body) > self.max_body_bytes:
            return await self.respond(send, 413, b"payload too large", [(b"connection", b"close")])

        delivered = False

        async def replay_receive():
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}

        return await self.app(scope, replay_receive, send)

    @staticmethod
    async def respond(send, status: int, body: bytes, extra: list[tuple[bytes, bytes]] | tuple = ()):
        await send(
            {
                "type": "http.response.start",
                "status": status,
                "headers": [
                    (b"content-type", b"text/plain"),
                    (b"content-length", str(len(body)).encode("ascii")),
                    (b"cache-control", b"no-store"),
                    *extra,
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})


def read_key(path: str | None = None) -> bytes:
    key_path = path or os.environ.get("NEWS_MCP_KEY_FILE", DEFAULT_KEY_FILE)
    try:
        with open(key_path, encoding="ascii") as handle:
            key = handle.read().strip()
    except OSError:
        sys.exit("access key file missing or unreadable")
    if len(key) < MIN_KEY_LENGTH:
        sys.exit("access key missing or too short")
    return key.encode("ascii")


def healthcheck(socket_path: str | None = None) -> int:
    sock_path = socket_path or os.environ.get("NEWS_MCP_SOCKET", "")
    if sock_path:
        with socket.socket(socket.AF_UNIX) as sock:
            sock.settimeout(3)
            sock.connect(sock_path)
            sock.sendall(b"GET /healthz HTTP/1.0\r\n\r\n")
            return 0 if b" 200 " in sock.recv(64) else 1
    host = os.environ.get("NEWS_MCP_HOST", "127.0.0.1")
    port = int(os.environ.get("NEWS_MCP_PORT", "8000"))
    with socket.create_connection((host, port), timeout=3) as sock:
        sock.sendall(b"GET /healthz HTTP/1.0\r\n\r\n")
        return 0 if b" 200 " in sock.recv(64) else 1
