"""Scores the Home list ahead of time, so that opening the app finds the ranking ready.

The local reranker needs minutes for a whole list on a CPU, and it used to run only while a reader waited for it. This
thread asks Miniflux for the unread list Home asks for and runs the same ranking. The answer itself is dropped: the pair
scores and title vectors stay in the memory of the default profile, where the next POST /v1/rank finds them.

It works only while no request holds or waits for the inference slot, and only when both models of the default profile
run on this host: a hosted or remote model is never called without a reader asking.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from typing import Callable, Mapping

from services.article_intel_auth.config import AuthSettings
from services.content_fallback.http_client import PinnedHTTPClient
from services.story_ranker.adapters import EMBEDDING_BACKEND_OLLAMA, RERANKER_BACKEND_QWEN
from services.story_ranker.core import RankingStopped, normalize_entries, rank_story_candidates
from services.story_ranker.gateway import read_private_key_file
from services.story_ranker.profiles import Profile, ProfileRegistry
from services.story_ranker.same_story import SameStoryIndex

KEY_FILE_ENV = "STORY_RANKER_MINIFLUX_API_KEY_FILE"
# The first page of src/utils/home-entry-request.js buildHomeEntryRequest, as long as one ranking may be.
HOME_PATH = "/v1/entries?status=unread&order=published_at&direction=desc&limit=200&globally_visible=true"
# A reader sends whole Home pages, 200 entries at most. The candidates are the closest pairs of the list sent, so the
# first page (100 by default) has pairs that the longer list leaves out: both are prepared, the first page first.
LIST_SIZES = (100, 200)
# Miniflux fetches the feeds in rounds, an hour apart by default: the list stays the same for a long time, then changes
# at once. Reading it costs little next to ranking it, so that is done often and the ranking only when it changed.
CHECK_SECONDS = 60.0
PAUSE_SECONDS = 600.0  # after a failure; also when an unchanged list is ranked again, long before its scores expire
RESUME_SECONDS = 15.0  # after giving the slot to a request, or finding it taken
FETCH_TIMEOUT_SECONDS = 30.0
MAX_LIST_BYTES = 16 * 1024 * 1024  # Miniflux sends the article bodies too; only four fields are kept
_LOGGER = logging.getLogger("newsflux.story_ranker.background")


class HomeList:
    """The newest unread entries, as the rows a reader sends to POST /v1/rank. Errors carry a code, never the key."""

    def __init__(self, miniflux_base_url: str, key_file: str, *, http: PinnedHTTPClient | None = None) -> None:
        self._base_url = miniflux_base_url
        self._key_file = key_file
        self._http = http or PinnedHTTPClient()

    def key(self) -> str:
        key = read_private_key_file(self._key_file)
        if key is None:
            raise RuntimeError("MINIFLUX_KEY_FILE_UNUSABLE")
        return key

    def get(self, path: str, key: str) -> dict:
        response = self._http.get(
            f"{self._base_url}{path}",
            headers={"X-Auth-Token": key, "Accept": "application/json", "User-Agent": "NewsFlux-Story-Ranker/1"},
            timeout=FETCH_TIMEOUT_SECONDS,
            max_bytes=MAX_LIST_BYTES,
            max_redirects=0,
            same_origin=self._base_url,
            allow_private_origin=True,
        )
        if response.status != 200:
            raise RuntimeError(f"MINIFLUX_HTTP_{response.status}")
        try:
            payload = json.loads(response.body)
        except ValueError:
            payload = None
        if not isinstance(payload, dict):
            raise RuntimeError("MINIFLUX_RESPONSE_INVALID")
        return payload

    def page(self, path: str, key: str) -> tuple[list[dict], int, int]:
        entries = self.get(path, key).get("entries")
        if not isinstance(entries, list):
            raise RuntimeError("MINIFLUX_RESPONSE_INVALID")
        rows: dict[int, dict] = {}
        for entry in entries:
            row = _row(entry)
            if row is not None:
                rows.setdefault(row["id"], row)
        # Advance past unusable titles too, even when every row of a page was skipped.
        highest = max((item["id"] for item in entries if isinstance(item, dict) and type(item.get("id")) is int),
                      default=0)
        return list(rows.values()), len(entries), highest

    def __call__(self) -> list[dict]:
        rows, _, _ = self.page(HOME_PATH, self.key())
        # The order of src/utils/story-candidate-request.js, so that the first page is cut at the same entry.
        ordered = sorted(rows, key=lambda row: (-row["published_ts"], row["id"]))
        return [{name: row[name] for name in ("id", "feed_id", "published_at", "title")} for row in ordered]


def _row(entry: object) -> dict | None:
    if not isinstance(entry, dict) or not isinstance(entry.get("feed"), dict):
        return None
    row = {"feed_id": entry["feed"].get("id"), **{name: entry.get(name) for name in ("id", "published_at", "title")}}
    try:
        return normalize_entries([row])[0]
    except ValueError:
        return None


def _reason(error: Exception) -> object:
    """RuntimeError is how the adapters and the HTTP client report, with codes only. Any other text could hold a title."""
    return getattr(error, "reason_code", None) or (error if isinstance(error, RuntimeError) else type(error).__name__)


class BackgroundRanker:
    def __init__(self, *, service, gate, home_list: Callable[[], list[dict]],
                 index: SameStoryIndex | None = None) -> None:
        self.profile_id = service.registry.default_id
        self._service = service
        self._gate = gate
        self._home_list = home_list
        self.index = index
        self._index_retry = self._home_retry = 0.0
        self._pages = None
        self._wake = threading.Event()
        self._ready: list[dict] | None = None  # the list ranked to the end, and until when that is enough
        self._ready_until = 0.0

    def nudge(self) -> None:
        """A reader got less than the whole ranking: go on now instead of at the next turn."""
        self._ready = None  # even if the list is the same: its scores may have left the cache
        self._home_retry = 0.0
        self._wake.set()

    def run(self) -> None:
        while True:
            self._wake.wait(self.cycle())
            self._wake.clear()

    def cycle(self) -> float:
        """Home goes first. Between index pages and model batches, check the clock and reader nudges."""
        if self.index is None:
            return self._home_cycle()
        now = time.monotonic()
        if now >= self._home_retry:
            delay = self._home_cycle()
            if delay < CHECK_SECONDS:
                return delay
            if delay == PAUSE_SECONDS and not self._wake.is_set():
                self._home_retry = time.monotonic() + PAUSE_SECONDS
        deadline = time.monotonic() + CHECK_SECONDS
        try:
            self.index.expire(time.time())
            if now < self._index_retry:
                return max(0.0, min(deadline, self._index_retry) - time.monotonic())
            if self._wake.is_set() or time.monotonic() >= deadline:
                return 0.0
            if self._pages is None:
                self._pages = self.index.refresh(time.time())
            for _ in self._pages:
                if self._wake.is_set() or time.monotonic() >= deadline:
                    return 0.0
            self._pages = None
            if self.index.pending:
                _, runtime = self._service.resolve(self.profile_id)
            while self.index.pending:
                if self._wake.is_set() or time.monotonic() >= deadline:
                    return 0.0
                if not self.index.step(runtime, self._gate):
                    return min(RESUME_SECONDS, max(0.0, deadline - time.monotonic()))
        except Exception as error:
            self._pages = None
            self.index.retry()
            self._index_retry = time.monotonic() + PAUSE_SECONDS
            _LOGGER.warning("background index FAILED %s", _reason(error))
        return max(0.0, deadline - time.monotonic())

    def _home_cycle(self) -> float:
        started = time.monotonic()
        try:
            _, runtime = self._service.resolve(self.profile_id)
            entries = self._home_list()
            if entries == self._ready and started < self._ready_until:
                return CHECK_SECONDS
            for size in sorted({min(size, len(entries)) for size in LIST_SIZES}):
                if not self._rank(entries[:size], runtime):
                    return RESUME_SECONDS
                if size < len(entries) and self._home_list()[:size] != entries[:size]:
                    return 0.0  # the first page is another one by now, and it goes before the longer list
        except Exception as error:
            # The profile stays available: readers judge it by their own requests.
            _LOGGER.warning("background ranking FAILED %s", _reason(error))
            return PAUSE_SECONDS
        self._ready, self._ready_until = entries, started + PAUSE_SECONDS
        _LOGGER.info("background ranking READY entries=%d seconds=%.0f", len(entries), time.monotonic() - started)
        return CHECK_SECONDS

    def _rank(self, entries: list[dict], runtime) -> bool:
        """Whether the list was ranked to the end; False when a request has or wants the slot."""
        if not self._gate.acquire_idle():
            return False
        stopped = False

        def should_stop(ready: int) -> bool:
            nonlocal stopped
            stopped = self._gate.wanted()
            return stopped

        try:
            rank_story_candidates(
                entries, embedder=runtime.embedder, reranker=runtime.reranker, should_stop=should_stop
            )
        except RankingStopped:
            pass
        finally:
            self._gate.release_idle()
        return not stopped


def runs_on_this_host(profile: Profile) -> bool:
    return (profile.embedding_backend, profile.reranker_backend) == (EMBEDDING_BACKEND_OLLAMA, RERANKER_BACKEND_QWEN)


def build(service, gate, miniflux_base_url: str, environ: Mapping[str, str]) -> BackgroundRanker | None:
    """The background work, or None: it is off without a Miniflux key file."""
    key_file = environ.get(KEY_FILE_ENV)
    if not key_file:
        return None
    default_id = service.registry.default_id
    if not runs_on_this_host(service.registry.get(default_id)):
        _LOGGER.warning("background ranking OFF: profile %s does not run on this host", default_id)
        return None
    home = HomeList(miniflux_base_url, key_file)
    return BackgroundRanker(service=service, gate=gate, home_list=home, index=SameStoryIndex(home))


def check() -> None:
    """For deploy.sh, inside the new sidecar: raises unless the background work can start and read the Home list."""
    registry = ProfileRegistry.from_env()
    if not runs_on_this_host(registry.get(registry.default_id)):
        raise RuntimeError("DEFAULT_PROFILE_NOT_LOCAL")
    HomeList(AuthSettings.from_env().miniflux_base_url, os.environ.get(KEY_FILE_ENV, ""))()
