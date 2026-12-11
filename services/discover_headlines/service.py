"""In-memory headline cache and the region merge. No persistent state.

The cache is keyed by (edition, topic): for Brazil and for the default World edition that is exactly
(region, topic). Each key is single-flight: concurrent requests wait for the one upstream fetch in progress.
After an upstream failure the last good items are served with `stale: true` (or none, also stale), and the
key is not retried until a short backoff, or the upstream's Retry-After on a 429, has passed.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone

from services.discover_headlines.editions import (
    BRAZIL_EDITION,
    REGION_BRAZIL,
    REGION_WORLD,
    WORLD_EDITIONS,
    Edition,
)
from services.discover_headlines.parser import MAX_ITEMS
from services.discover_headlines.provider import HeadlineProvider, UpstreamRateLimited, UpstreamUnavailable

CACHE_TTL_SECONDS = 30 * 60
FAILURE_BACKOFF_SECONDS = 60


@dataclass
class _Slot:
    lock: threading.Lock = field(default_factory=threading.Lock)
    items: list[dict] | None = None
    fetched_at: float | None = None
    expires: float = 0.0
    retry_not_before: float = 0.0


@dataclass(frozen=True)
class CachedResult:
    items: list[dict]
    fetched_at: float | None
    stale: bool


class HeadlineCache:
    def __init__(
        self,
        provider: HeadlineProvider,
        *,
        ttl_seconds: float = CACHE_TTL_SECONDS,
        failure_backoff_seconds: float = FAILURE_BACKOFF_SECONDS,
        clock=time.monotonic,
        wall_clock=time.time,
    ) -> None:
        self._provider = provider
        self._ttl = ttl_seconds
        self._backoff = failure_backoff_seconds
        self._clock = clock
        self._wall = wall_clock
        self._lock = threading.Lock()
        self._slots: dict[tuple[str, str], _Slot] = {}

    def get(self, edition: Edition, topic: str, *, region: str) -> CachedResult:
        with self._lock:
            slot = self._slots.setdefault((edition.code, topic), _Slot())
        with slot.lock:  # single-flight per key
            now = self._clock()
            if slot.items is not None and now < slot.expires:
                return CachedResult(slot.items, slot.fetched_at, False)
            if now < slot.retry_not_before:
                return self._stale(slot)
            try:
                items = self._provider.fetch(edition, topic, region=region)
            except UpstreamRateLimited as exc:
                slot.retry_not_before = now + exc.retry_after_seconds
                return self._stale(slot)
            except UpstreamUnavailable:
                slot.retry_not_before = now + self._backoff
                return self._stale(slot)
            slot.items = items
            slot.fetched_at = self._wall()
            slot.expires = now + self._ttl
            slot.retry_not_before = 0.0
            return CachedResult(items, slot.fetched_at, False)

    @staticmethod
    def _stale(slot: _Slot) -> CachedResult:
        return CachedResult(slot.items or [], slot.fetched_at, True)


def is_brazilian_host(host: str) -> bool:
    host = host.casefold().rstrip(".")
    return host == "br" or host.endswith(".br")


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def merge_items(parts: list[list[dict]], *, exclude_brazil: bool, limit: int = MAX_ITEMS) -> list[dict]:
    seen: set[object] = set()
    merged: list[dict] = []
    for items in parts:
        for item in items:
            if exclude_brazil and is_brazilian_host(item["source_host"]):
                continue
            keys = (("link", item["link"]), ("story", item["source_host"], item["title"].casefold()))
            if any(key in seen for key in keys):
                continue
            seen.update(keys)
            merged.append(item)
    # Newest first; undated items last, in feed order (sort is stable).
    merged.sort(key=lambda item: item["published_at"] or "", reverse=True)
    return merged[:limit]


def headlines(cache: HeadlineCache, *, region: str, topic: str, editions: tuple[str, ...]) -> dict:
    if region == REGION_BRAZIL:
        chosen = [BRAZIL_EDITION]
    elif region == REGION_WORLD:
        chosen = [WORLD_EDITIONS[code] for code in editions]
    else:
        raise ValueError("unknown region")
    # Each edition belongs to exactly one region, so a cached item's region is always this region.
    results = [cache.get(edition, topic, region=region) for edition in chosen]
    fetched = [result.fetched_at for result in results if result.fetched_at is not None]
    return {
        "items": merge_items([result.items for result in results], exclude_brazil=region == REGION_WORLD),
        "fetched_at": _iso(min(fetched)) if fetched else None,
        "stale": any(result.stale for result in results),
    }
