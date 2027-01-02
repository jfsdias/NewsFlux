"""Rate limiting and API-key digests shared by the NewsFlux sidecars.

One copy of the gate helpers lives here: services/article_intel_auth ships in every sidecar image, and
the discover-headlines and reading-signals servers import them from this module. Limits, timings and
header parsing must not differ between the sidecars.
"""

from __future__ import annotations

import hashlib
import ipaddress
import math
import threading
import time
from collections import OrderedDict
from collections.abc import Callable

MAX_RATE_LIMIT_PER_MINUTE = 10_000
RATE_LIMIT_WINDOW_SECONDS = 60.0
MAX_RATE_LIMIT_KEYS = 10_000
MAX_VERIFIED_KEYS = 1_024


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
