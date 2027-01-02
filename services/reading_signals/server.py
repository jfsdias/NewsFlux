"""HTTP API of the NewsFlux reading-signals sidecar (NF-0902, ADR 0002) and of the reader's choices (ADR 0006).

Routes: GET /healthz, POST /v1/signals, GET /v1/affinity[?feeds=1,2], GET /v1/export,
POST /v1/signals/reset, POST /v1/choices/sync, POST /v1/choices/reset. Every /v1 route authenticates the
caller's existing Miniflux API key, after a per-client-IP and per-API-key rate limit (in memory) that keeps
a flood from costing a Miniflux call each.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import logging
import math
import os
import socket
import ssl
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from services.article_intel_auth.auth import MinifluxAuthService
from services.article_intel_auth.config import AuthSettings
from services.article_intel_auth.errors import AuthError
from services.reading_signals.choices import ChoicesEnvelopeError, ChoicesError, ChoicesStore, parse_sync_request
from services.reading_signals.logfmt import JsonFormatter
from services.reading_signals.maintenance import MaintenanceSettings, MaintenanceWorker
from services.reading_signals.payload import MAX_FEED_ID, PayloadError, parse_signals_batch
from services.reading_signals.store import SignalStore

LOGGER = logging.getLogger("newsflux.reading_signals")
MAX_BODY_BYTES = 64 * 1024
MAX_CHOICES_BODY_BYTES = 512 * 1024
MAX_FEED_FILTER = 5000
DEFAULT_SOCKET_TIMEOUT_SECONDS = 10.0  # per read or write on a connection
DEFAULT_REQUEST_DEADLINE_SECONDS = 30.0  # wall clock for the whole request, whatever the client trickles
DEFAULT_RATE_LIMIT_PER_MINUTE = 120
MAX_RATE_LIMIT_PER_MINUTE = 10_000
RATE_LIMIT_WINDOW_SECONDS = 60.0
MAX_RATE_LIMIT_KEYS = 10_000
MAX_VERIFIED_KEYS = 1_024
_JSON_HEADERS = {"Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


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
    trusted_proxy_ips: frozenset[str] = field(default_factory=frozenset)
    host: str = "0.0.0.0"
    port: int = 8791
    database_path: str = "/data/reading-signals.sqlite3"
    choices_database_path: str = "/data/reader-choices.sqlite3"
    socket_timeout_seconds: float = DEFAULT_SOCKET_TIMEOUT_SECONDS
    request_deadline_seconds: float = DEFAULT_REQUEST_DEADLINE_SECONDS
    rate_limit_per_minute: int = DEFAULT_RATE_LIMIT_PER_MINUTE

    @classmethod
    def from_env(cls, environ: dict[str, str] | None = None) -> ServerSettings:
        values = os.environ if environ is None else environ
        raw_ips = [item.strip() for item in values.get("READING_SIGNALS_TRUSTED_PROXY_IPS", "").split(",") if item.strip()]
        if not raw_ips:
            raise ValueError("READING_SIGNALS_TRUSTED_PROXY_IPS must contain at least one IP")
        try:
            ips = frozenset(ipaddress.ip_address(item).compressed for item in raw_ips)
        except ValueError:
            raise ValueError("READING_SIGNALS_TRUSTED_PROXY_IPS must contain IP addresses") from None
        limit = int(values.get("READING_SIGNALS_RATE_LIMIT_PER_MINUTE", str(cls.rate_limit_per_minute)))
        if not 1 <= limit <= MAX_RATE_LIMIT_PER_MINUTE:
            raise ValueError("READING_SIGNALS_RATE_LIMIT_PER_MINUTE must be between 1 and 10000")
        try:
            socket_timeout = float(values.get("READING_SIGNALS_SOCKET_TIMEOUT_SECONDS", cls.socket_timeout_seconds))
            deadline = float(values.get("READING_SIGNALS_REQUEST_DEADLINE_SECONDS", cls.request_deadline_seconds))
        except ValueError:
            raise ValueError("READING_SIGNALS_SOCKET_TIMEOUT_SECONDS and READING_SIGNALS_REQUEST_DEADLINE_SECONDS must be numbers") from None
        if not 0 < socket_timeout <= deadline <= 300:
            raise ValueError("the socket timeout must be positive and at most the request deadline (at most 300 seconds)")
        database_path = values.get("READING_SIGNALS_DB_PATH", cls.database_path)
        return cls(
            trusted_proxy_ips=ips,
            host=values.get("READING_SIGNALS_HOST", cls.host),
            port=int(values.get("READING_SIGNALS_PORT", str(cls.port))),
            database_path=database_path,
            # the choices database lives beside the signals one unless told otherwise
            choices_database_path=values.get("READER_CHOICES_DB_PATH")
            or str(Path(database_path).with_name("reader-choices.sqlite3")),
            socket_timeout_seconds=socket_timeout,
            request_deadline_seconds=deadline,
            rate_limit_per_minute=limit,
        )


def account_digest(miniflux_base_url: str, user_id: int) -> str:
    return hashlib.sha256(f"{miniflux_base_url}\n{user_id}".encode()).hexdigest()


def _unique_object(pairs: list[tuple[str, object]]) -> dict:
    result: dict = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def _reject_constant(name: str) -> float:
    raise ValueError(f"non-finite JSON constant {name}")  # NaN and Infinity are not JSON


def _reject_float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError("non-finite JSON number")  # e.g. 1e999
    return value


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


def _now_ms() -> int:
    return int(time.time() * 1000)


def make_handler(
    *,
    store: SignalStore,
    choices: ChoicesStore,
    auth,
    settings: ServerSettings,
    today: Callable[[], date] = _utc_today,
    former_miniflux_base_urls: frozenset[str] = frozenset(),
    now_ms: Callable[[], int] = _now_ms,
):
    limiter = RateLimiter(settings.rate_limit_per_minute)
    verified_keys = VerifiedKeys()
    adopted: set[str] = set()  # accounts whose rows from a former Miniflux address were already moved
    adoption_lock = threading.Lock()

    def account_of(principal) -> str:
        account = account_digest(principal.miniflux_base_url, principal.user_id)
        if former_miniflux_base_urls and account not in adopted:  # one account's move does not hold the others
            with adoption_lock:
                if account not in adopted:
                    former = [account_digest(url, principal.user_id) for url in former_miniflux_base_urls]
                    moved = store.adopt(former, account)
                    choice_rows = choices.adopt(former, account)
                    adopted.add(account)
                    LOGGER.info("Rows of a former Miniflux address adopted", extra={"rows": moved, "choice_rows": choice_rows})
        return account

    class ReadingSignalsHandler(BaseHTTPRequestHandler):
        server_version = "NewsFluxReadingSignals/1"
        sys_version = ""
        timeout = settings.socket_timeout_seconds  # StreamRequestHandler applies it to the connection socket

        def setup(self) -> None:
            super().setup()
            # Total deadline: closing the socket wakes any blocked read or write, so a client that sends one
            # byte at a time, or never reads the answer, cannot hold a thread past it. One request per connection
            # (HTTP/1.0), so the timer is cancelled in finish().
            self._deadline = threading.Timer(settings.request_deadline_seconds, self._expire)
            self._deadline.daemon = True
            self._deadline.start()

        def _expire(self) -> None:
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

        def finish(self) -> None:
            self._deadline.cancel()
            super().finish()

        def do_OPTIONS(self) -> None:  # noqa: N802
            try:
                headers = auth.origin_policy.preflight_headers(
                    self.headers.get("Origin"),
                    self.headers.get("Access-Control-Request-Method", ""),
                    self.headers.get("Access-Control-Request-Headers", ""),
                )
            except AuthError as exc:
                self._write(HTTPStatus(exc.status_code), {"error": exc.code})
                return
            self._write(HTTPStatus.NO_CONTENT, None, headers)

        def do_GET(self) -> None:  # noqa: N802
            path, query = self._route()
            if path == "/healthz":
                try:
                    store.ping()
                    choices.ping()
                except Exception:
                    LOGGER.exception("Reading signals health check failed")
                    self._write(HTTPStatus.SERVICE_UNAVAILABLE, {"status": "unavailable"})
                    return
                self._write(HTTPStatus.OK, {"status": "ok"})
            elif path == "/v1/affinity":
                self._authenticated(lambda account: self._affinity(account, query))
            elif path == "/v1/export":
                self._authenticated(lambda account: (HTTPStatus.OK, store.export(account)))
            else:
                self._write(HTTPStatus.NOT_FOUND, {"error": "not_found"})

        def do_POST(self) -> None:  # noqa: N802
            path, _ = self._route()
            if path == "/v1/signals":
                self._authenticated(self._signals)
            elif path == "/v1/signals/reset":
                self._authenticated(lambda account: (HTTPStatus.OK, {"deleted": store.reset(account)}))
            elif path == "/v1/choices/sync":
                # the body says whether this request may move rows, so the account is resolved after reading it
                self._authenticated(self._choices_sync, resolve=lambda principal: principal)
            elif path == "/v1/choices/reset":
                self._authenticated(lambda account: (HTTPStatus.OK, {"deleted": choices.reset(account)}))
            else:
                self._write(HTTPStatus.NOT_FOUND, {"error": "not_found"})

        def _method_not_allowed(self) -> None:
            self._write(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "method_not_allowed"})

        do_PUT = do_DELETE = do_PATCH = _method_not_allowed  # noqa: N815

        def _route(self) -> tuple[str, dict[str, list[str]]]:
            parts = urlsplit(self.path)
            return parts.path, parse_qs(parts.query, keep_blank_values=True)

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
            self._write(HTTPStatus.TOO_MANY_REQUESTS, {"error": "rate_limited"}, {**cors, "Retry-After": str(wait)})
            return True

        def _authenticated(self, action, resolve=account_of) -> None:
            cors: dict[str, str] = {}
            try:
                cors = auth.origin_policy.cors_headers(self.headers.get("Origin"))
                if self._throttled(cors):
                    return
                principal = auth.authenticate(
                    api_key=self.headers.get("X-Miniflux-API-Key"),
                    claimed_miniflux_base_url=self.headers.get("X-NewsFlux-Miniflux-Server"),
                    request_origin=self.headers.get("Origin"),
                    request_is_secure=self._request_is_secure(),
                )
                if digest := key_digest(self.headers.get("X-Miniflux-API-Key")):
                    verified_keys.add(digest)
                status, body = action(resolve(principal))
            except AuthError as exc:
                # Only a definitive credential rejection revokes; a transient Miniflux failure (502) must not
                # push the owner back onto the shared IP bucket.
                if exc.code == "unauthenticated" and (digest := key_digest(self.headers.get("X-Miniflux-API-Key"))):
                    verified_keys.discard(digest)
                self._write(HTTPStatus(exc.status_code), {"error": exc.code}, cors)
                return
            except Exception:  # never leak internals or client data
                LOGGER.exception("Reading signals request failed")
                self._write(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "internal_error"}, cors)
                return
            self._write(status, body, cors)

        def _read_json_body(self, max_bytes: int, *, invalid_code: str):
            """Shared by every JSON POST route: content type, length limit, timeout on a short or stalled body,
            duplicate keys and strict JSON (NaN/Infinity are refused). Returns the parsed payload, or an
            error (status, body) tuple. The body itself is never logged."""
            content_type = self.headers.get("Content-Type", "").split(";", 1)[0].strip().casefold()
            if content_type != "application/json":
                return HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": "json_required"}
            raw_length = self.headers.get("Content-Length", "")
            if self.headers.get("Transfer-Encoding") or not raw_length.isdecimal():
                return HTTPStatus.LENGTH_REQUIRED, {"error": "length_required"}
            length = int(raw_length)
            if length > max_bytes:
                return HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "payload_too_large"}
            try:
                body = self.rfile.read(length)
                if len(body) != length:
                    raise ValueError("truncated body")
            except (OSError, ValueError):  # timeout, reset, or a short body: no partial request is ever answered
                return HTTPStatus.REQUEST_TIMEOUT, {"error": "request_timeout"}
            try:
                return json.loads(body.decode("utf-8"), object_pairs_hook=_unique_object,
                                  parse_constant=_reject_constant, parse_float=_reject_float)
            except (UnicodeDecodeError, ValueError, RecursionError):  # RecursionError: nested without end
                return HTTPStatus.BAD_REQUEST, {"error": invalid_code}

        def _signals(self, account: str):
            parsed = self._read_json_body(MAX_BODY_BYTES, invalid_code="invalid_signals")
            if isinstance(parsed, tuple):
                return parsed
            try:
                batch = parse_signals_batch(parsed, today=today())
            except PayloadError:
                return HTTPStatus.BAD_REQUEST, {"error": "invalid_signals"}
            # Rows that fail validation were skipped; a repeated batch_id succeeds without counting again.
            stored = store.add(account, batch.rows, batch.batch_id)
            result: dict[str, object] = {"accepted": len(batch.rows), "rejected": batch.rejected}
            if batch.rejected:
                result["rejected_reasons"] = batch.rejected_reasons  # counts per reason code, never row content
            if not stored:
                result["duplicate"] = True
            return HTTPStatus.OK, result

        def _choices_sync(self, principal):
            parsed = self._read_json_body(MAX_CHOICES_BODY_BYTES, invalid_code="invalid_choices")
            # A read-only request moves nothing, not even the rows of a former Miniflux address.
            if isinstance(parsed, dict) and parsed.get("read_only") is True:
                account = account_digest(principal.miniflux_base_url, principal.user_id)
            else:
                account = account_of(principal)
            if isinstance(parsed, tuple):
                return parsed
            try:
                request = parse_sync_request(parsed)
                answer = choices.sync(
                    account,
                    request.epoch,
                    request.since,
                    request.changes,
                    now_ms(),
                    joined=request.joined,
                    read_only=request.read_only,
                )
            except ChoicesEnvelopeError:
                return HTTPStatus.BAD_REQUEST, {"error": "invalid_choices"}
            except ChoicesError as exc:
                return HTTPStatus.CONFLICT, {"error": exc.reason}
            return HTTPStatus.OK, answer

        def _affinity(self, account: str, query: dict[str, list[str]]):
            raw_feeds = query.get("feeds")
            if raw_feeds is not None:
                try:
                    items = [item for value in raw_feeds for item in value.split(",") if item]
                    feed_ids = {int(item) for item in items if item.isdecimal()}
                    # An empty list would purge every row; it is rejected, never read as "no feeds".
                    if not feed_ids or len(feed_ids) != len(set(items)) or len(feed_ids) > MAX_FEED_FILTER:
                        raise ValueError("invalid feeds")
                    if any(not 1 <= feed_id <= MAX_FEED_ID for feed_id in feed_ids):
                        raise ValueError("invalid feeds")
                except ValueError:
                    return HTTPStatus.BAD_REQUEST, {"error": "invalid_feeds"}
                store.purge_unsubscribed(account, feed_ids)
            return HTTPStatus.OK, store.affinity(account, today())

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

        def _write(self, status: HTTPStatus, body: object, headers: dict[str, str] | None = None) -> None:
            self._last_status = int(status)
            data = b"" if body is None else json.dumps(body, separators=(",", ":")).encode()
            self.send_response(status)
            for name, value in {**_JSON_HEADERS, **(headers or {})}.items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if data:
                self.wfile.write(data)

        def log_message(self, _format: str, *_args: object) -> None:
            # Route and status only: never query strings, headers or bodies.
            LOGGER.info(
                "Reading signals HTTP request",
                extra={
                    # A connection can time out before a request line was parsed: no method or path yet.
                    "method": getattr(self, "command", None),
                    "path": getattr(self, "path", "").split("?", 1)[0],
                    "status": getattr(self, "_last_status", None),
                },
            )

    return ReadingSignalsHandler


def main() -> None:
    os.umask(0o077)  # the databases and their backups are the owner's alone from the first byte
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO").upper(), handlers=[handler])
    if os.environ.get("READING_SIGNALS_ENABLED", "false").strip().casefold() != "true":
        raise SystemExit("Reading signals are disabled. Set READING_SIGNALS_ENABLED=true to start the service.")
    settings = ServerSettings.from_env()
    auth_settings = AuthSettings.from_env()
    auth = MinifluxAuthService(auth_settings)
    maintenance = MaintenanceSettings.from_env()
    store = SignalStore(settings.database_path, backup_dir=maintenance.resolved_backup_dir)
    choices = ChoicesStore(settings.choices_database_path, backup_dir=maintenance.resolved_backup_dir)
    MaintenanceWorker(store, choices, maintenance, today=_utc_today).start()
    handler_class = make_handler(
        store=store,
        choices=choices,
        auth=auth,
        settings=settings,
        former_miniflux_base_urls=auth_settings.former_miniflux_base_urls,
    )
    server = ThreadingHTTPServer((settings.host, settings.port), handler_class)
    server.daemon_threads = True
    LOGGER.info("NewsFlux reading signals listening", extra={"host": settings.host, "port": settings.port})
    server.serve_forever()


if __name__ == "__main__":
    main()
