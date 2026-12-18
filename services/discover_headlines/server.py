"""HTTP API of the NewsFlux Discover headlines sidecar (ADR 0004).

Routes: GET /healthz, GET /v1/headlines?region=BR|WORLD&topic=<TOPIC>[&editions=US,PT].
Headlines authenticate the caller's existing Miniflux API key and Origin (the same gate as the other
sidecars). The sidecar never writes to Miniflux and keeps no persistent state, except the in-memory
rate limit: each request is throttled per client IP and per API key before it can cost a Miniflux call.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import logging
import math
import os
import ssl
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from services.article_intel_auth.auth import MinifluxAuthService
from services.article_intel_auth.config import AuthSettings
from services.article_intel_auth.errors import AuthError
from services.discover_headlines.editions import (
    REGION_WORLD,
    REGIONS,
    parse_world_editions,
    topics_for,
)
from services.discover_headlines.provider import GoogleNewsProvider
from services.discover_headlines.service import CACHE_TTL_SECONDS, HeadlineCache, headlines

REQUEST_READ_TIMEOUT_SECONDS = 15
MAX_QUERY_CHARS = 256
DEFAULT_RATE_LIMIT_PER_MINUTE = 60
MAX_RATE_LIMIT_PER_MINUTE = 10_000
RATE_LIMIT_WINDOW_SECONDS = 60.0
MAX_RATE_LIMIT_KEYS = 10_000
MAX_VERIFIED_KEYS = 1_024
_QUERY_KEYS = frozenset({"region", "topic", "editions"})
_LOGGER = logging.getLogger("newsflux.discover_headlines")


class VerifiedKeys:
    """Digests of API keys that Miniflux accepted recently, least recently used first.

    A verified key is throttled by its own bucket only, never by the client-IP bucket: behind a proxy that
    is not trusted every client shares one IP, and anyone could otherwise drain it with unauthenticated
    requests and lock the owner out. An unknown key still pays the IP bucket, so guessing keys stays bounded.
    """

    def __init__(self, max_keys: int = MAX_VERIFIED_KEYS) -> None:
        self._max_keys = max_keys
        self._lock = threading.Lock()
        self._digests: OrderedDict[str, None] = OrderedDict()

    def __contains__(self, digest: str) -> bool:
        with self._lock:
            if digest not in self._digests:
                return False
            self._digests.move_to_end(digest)
            return True

    def add(self, digest: str) -> None:
        with self._lock:
            self._digests[digest] = None
            self._digests.move_to_end(digest)
            while len(self._digests) > self._max_keys:
                self._digests.popitem(last=False)

    def discard(self, digest: str) -> None:
        with self._lock:
            self._digests.pop(digest, None)


def key_digest(api_key: str | None) -> str | None:
    return hashlib.sha256(api_key.encode("utf-8")).hexdigest() if api_key else None


class RateLimiter:
    """In-memory token bucket per key: `limit_per_minute` requests a minute, with bursts up to that many.

    Thread-safe. Keys are opaque strings (a client IP or a hash of an API key). A bucket that has fully
    refilled is forgotten. At capacity, new identities are refused until an idle bucket expires;
    active limits are never evicted. Saturation can temporarily deny new clients.
    """

    def __init__(
        self,
        limit_per_minute: int,
        *,
        clock: Callable[[], float] = time.monotonic,
        max_keys: int = MAX_RATE_LIMIT_KEYS,
    ) -> None:
        if not 1 <= limit_per_minute <= MAX_RATE_LIMIT_PER_MINUTE:
            raise ValueError("limit_per_minute is out of range")
        if max_keys < 1:
            raise ValueError("max_keys must be positive")
        self._capacity = float(limit_per_minute)
        self._refill_per_second = limit_per_minute / RATE_LIMIT_WINDOW_SECONDS
        self._clock = clock
        self._max_keys = max_keys
        self._lock = threading.Lock()
        # key -> (tokens, last update), least recently used first: the oldest bucket is always at the front.
        self._buckets: OrderedDict[str, tuple[float, float]] = OrderedDict()

    def retry_after(self, key: str) -> int:
        """Spends one token of `key`. Returns 0 when the request may proceed, else whole seconds to wait."""
        with self._lock:
            now = self._clock()
            self._forget_full_buckets(now)
            if key not in self._buckets and len(self._buckets) >= self._max_keys:
                _, (_, oldest) = next(iter(self._buckets.items()))
                return max(1, math.ceil(RATE_LIMIT_WINDOW_SECONDS - (now - oldest)))
            tokens, updated = self._buckets.pop(key, (self._capacity, now))
            tokens = min(self._capacity, tokens + (now - updated) * self._refill_per_second)
            if tokens >= 1.0:
                tokens -= 1.0
                retry = 0
            else:
                retry = max(1, math.ceil((1.0 - tokens) / self._refill_per_second))
            self._buckets[key] = (tokens, now)
            return retry

    def _forget_full_buckets(self, now: float) -> None:
        # A bucket untouched for a whole window has refilled to capacity, so dropping it changes nothing.
        while self._buckets:
            _, (_, updated) = next(iter(self._buckets.items()))
            if now - updated < RATE_LIMIT_WINDOW_SECONDS:
                return
            self._buckets.popitem(last=False)


def client_ip(peer: str, forwarded_for: str | None, trusted_proxy_ips: frozenset[str]) -> str:
    """The client behind the trusted proxies: the rightmost X-Forwarded-For hop that is not a trusted proxy.

    Only a trusted peer's header is read; from any other peer the peer itself is the client.
    """
    try:
        peer = ipaddress.ip_address(peer).compressed
    except ValueError:
        return peer
    if peer not in trusted_proxy_ips:
        return peer
    for item in reversed((forwarded_for or "").split(",")):
        try:
            hop = ipaddress.ip_address(item.strip()).compressed
        except ValueError:
            break
        if hop not in trusted_proxy_ips:
            return hop
    return peer


@dataclass(frozen=True)
class ServerSettings:
    trusted_proxy_ips: frozenset[str]
    host: str = "0.0.0.0"
    port: int = 8796
    cache_ttl_seconds: int = CACHE_TTL_SECONDS
    rate_limit_per_minute: int = DEFAULT_RATE_LIMIT_PER_MINUTE

    @classmethod
    def from_env(cls, environ: dict[str, str] | None = None) -> ServerSettings:
        values = os.environ if environ is None else environ
        raw_ips = [item.strip() for item in values.get("DISCOVER_TRUSTED_PROXY_IPS", "").split(",") if item.strip()]
        if not raw_ips:
            raise ValueError("DISCOVER_TRUSTED_PROXY_IPS must contain at least one IP")
        try:
            ips = frozenset(ipaddress.ip_address(item).compressed for item in raw_ips)
        except ValueError:
            raise ValueError("DISCOVER_TRUSTED_PROXY_IPS must contain IP addresses") from None
        ttl = int(values.get("DISCOVER_CACHE_TTL_SECONDS", str(cls.cache_ttl_seconds)))
        if not 60 <= ttl <= 6 * 3600:
            raise ValueError("DISCOVER_CACHE_TTL_SECONDS must be between 60 and 21600")
        limit = int(values.get("DISCOVER_RATE_LIMIT_PER_MINUTE", str(cls.rate_limit_per_minute)))
        if not 1 <= limit <= MAX_RATE_LIMIT_PER_MINUTE:
            raise ValueError("DISCOVER_RATE_LIMIT_PER_MINUTE must be between 1 and 10000")
        return cls(
            trusted_proxy_ips=ips,
            host=values.get("DISCOVER_HOST", cls.host),
            port=int(values.get("DISCOVER_PORT", str(cls.port))),
            cache_ttl_seconds=ttl,
            rate_limit_per_minute=limit,
        )


class InvalidQuery(ValueError):
    pass


def parse_query(raw_query: str) -> tuple[str, str, tuple[str, ...]]:
    """Validate the query against the closed enums. Raises InvalidQuery with an error code."""
    if len(raw_query) > MAX_QUERY_CHARS:
        raise InvalidQuery("invalid_query")
    try:
        params = parse_qs(raw_query, keep_blank_values=True, strict_parsing=bool(raw_query), max_num_fields=3)
    except ValueError:
        raise InvalidQuery("invalid_query") from None
    if not set(params) <= _QUERY_KEYS or any(len(values) != 1 for values in params.values()):
        raise InvalidQuery("invalid_query")
    region = params.get("region", [""])[0]
    if region not in REGIONS:
        raise InvalidQuery("invalid_region")
    topic = params.get("topic", [""])[0]
    if topic not in topics_for(region):
        raise InvalidQuery("invalid_topic")
    raw_editions = params.get("editions", [None])[0]
    if region != REGION_WORLD:
        if raw_editions is not None:
            raise InvalidQuery("invalid_editions")
        return region, topic, ()
    try:
        editions = parse_world_editions(raw_editions)
    except ValueError:
        raise InvalidQuery("invalid_editions") from None
    return region, topic, editions


def make_handler(*, auth, settings: ServerSettings, cache: HeadlineCache):
    limiter = RateLimiter(settings.rate_limit_per_minute)
    verified_keys = VerifiedKeys()

    class DiscoverHandler(BaseHTTPRequestHandler):
        server_version = "NewsFluxDiscover/1"
        sys_version = ""
        timeout = REQUEST_READ_TIMEOUT_SECONDS

        def _write_json(self, status: HTTPStatus, payload: dict, headers: dict[str, str] | None = None) -> None:
            self._last_status = int(status)
            body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            self.send_response(status.value)
            self.send_header("content-type", "application/json; charset=utf-8")
            self.send_header("cache-control", "no-store")
            self.send_header("x-content-type-options", "nosniff")
            self.send_header("content-length", str(len(body)))
            for name, value in (headers or {}).items():
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(body)

        def _throttled(self, cors: dict[str, str]) -> bool:
            """Answers 429 when this client or this API key has used up its minute. Runs before authentication,
            because authenticating costs a Miniflux call. A rejected IP does not consume a key bucket. A key Miniflux
            already accepted skips the IP bucket (see VerifiedKeys)."""
            digest = key_digest(self.headers.get("X-Miniflux-API-Key"))
            if digest and digest in verified_keys:
                wait = limiter.retry_after("key:" + digest)
            else:
                wait = limiter.retry_after("ip:" + client_ip(
                    str(self.client_address[0]), self.headers.get("X-Forwarded-For"), settings.trusted_proxy_ips))
                if digest and not wait:
                    wait = limiter.retry_after("key:" + digest)
            if not wait:
                return False
            self._write_json(HTTPStatus.TOO_MANY_REQUESTS, {"error": "rate_limited"}, {**cors, "Retry-After": str(wait)})
            return True

        def do_GET(self) -> None:  # noqa: N802
            target = urlsplit(self.path)
            if target.path == "/healthz" and not target.query:
                self._write_json(
                    HTTPStatus.OK, {"status": "ok", "provider": GoogleNewsProvider.name, "persistent_state": False}
                )
                return
            if target.path != "/v1/headlines":
                self._write_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})
                return

            cors: dict[str, str] = {}
            # Authenticate before the query is looked at or any upstream request is made.
            try:
                cors = auth.origin_policy.cors_headers(self.headers.get("Origin"))
                if self._throttled(cors):
                    return
                auth.authenticate(
                    api_key=self.headers.get("X-Miniflux-API-Key"),
                    claimed_miniflux_base_url=self.headers.get("X-NewsFlux-Miniflux-Server"),
                    request_origin=self.headers.get("Origin"),
                    request_is_secure=self._request_is_secure(),
                )
                if digest := key_digest(self.headers.get("X-Miniflux-API-Key")):
                    verified_keys.add(digest)
            except AuthError as exc:
                # Only a definitive credential rejection revokes; a transient Miniflux failure (502) must not
                # push the owner back onto the shared IP bucket.
                if exc.code == "unauthenticated" and (digest := key_digest(self.headers.get("X-Miniflux-API-Key"))):
                    verified_keys.discard(digest)
                self._write_json(HTTPStatus(exc.status_code), {"error": exc.code}, cors)
                return
            except Exception:  # never leak internals
                _LOGGER.exception("discover authentication failed unexpectedly")
                self._write_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "internal_error"}, cors)
                return

            try:
                region, topic, editions = parse_query(target.query)
            except InvalidQuery as exc:
                self._write_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)}, cors)
                return

            try:
                payload = headlines(cache, region=region, topic=topic, editions=editions)
            except Exception:
                # The cache already turns upstream failures into stale answers; this is a bug guard only.
                _LOGGER.exception("discover headlines failed unexpectedly")
                payload = {"items": [], "fetched_at": None, "stale": True}
            self._write_json(HTTPStatus.OK, payload, cors)

        def do_POST(self) -> None:  # noqa: N802
            self._write_json(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "method_not_allowed"}, {"allow": "GET"})

        do_PUT = do_DELETE = do_PATCH = do_POST  # noqa: N815

        def _request_is_secure(self) -> bool:
            if isinstance(self.connection, ssl.SSLSocket):
                return True
            try:
                peer = ipaddress.ip_address(str(self.client_address[0])).compressed
            except ValueError:
                return False
            return peer in settings.trusted_proxy_ips and (
                self.headers.get("X-Forwarded-Proto", "").strip().casefold() == "https"
            )

        def log_message(self, _format: str, *_args: object) -> None:
            # Route and status only: never query strings, headers or bodies.
            _LOGGER.info(
                "Discover HTTP request",
                extra={"method": self.command, "path": self.path.split("?", 1)[0], "status": getattr(self, "_last_status", None)},
            )

    return DiscoverHandler


def main() -> None:
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO").upper(), format="%(message)s")
    settings = ServerSettings.from_env()
    auth = MinifluxAuthService(AuthSettings.from_env())
    cache = HeadlineCache(GoogleNewsProvider(), ttl_seconds=settings.cache_ttl_seconds)
    server = ThreadingHTTPServer((settings.host, settings.port), make_handler(auth=auth, settings=settings, cache=cache))
    server.daemon_threads = True
    print(f"NewsFlux discover headlines listening on {settings.host}:{settings.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
