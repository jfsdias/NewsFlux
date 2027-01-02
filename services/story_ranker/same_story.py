"""One writer in the Home thread. Readers take a snapshot, never the inference slot."""

from __future__ import annotations

import hashlib
import math
import threading
from array import array
from collections import deque
from dataclasses import dataclass
from heapq import nsmallest
from itertools import islice
from struct import Struct

from services.story_ranker.core import (
    AFFINITY_TITLE_MAX_CHARS, NEAR_DUP_WINDOW_HOURS, AffinityValidationError, RankingStopped,
    _affinity_id, _norm, _validate_vectors, score_both,
)
from services.story_ranker.follow import Week

WEEK = 7 * 86400  # Keep recent coverage, including stories already read.
FUTURE = 86400  # Tolerate a publisher's clock being a day ahead.
RELOAD = 6 * 3600  # Reconcile edits and deletions missed by the id cursor.
LIMIT = 6000  # Bound the memory of vectors and pair history.
PAGE = 100  # Miniflux sends whole bodies with each page.
EMBED_BATCH = 32  # Yield to readers between small Ollama requests.
PAIR_BATCH = 8  # Sixteen directions at a time, interruptible by a waiting reader.
MIN_COSINE = 0.65  # Screen out unrelated titles before the expensive reranker.
MIN_COSINE_F32 = array("f", [MIN_COSINE])[0]  # Include an exact 0.65 stored at vector precision.
NEAR_COSINE = 0.75  # Count crowded topics separately from the reranking shortlist.
CANDIDATES = 40  # Bound the cost of a crowded subject per new headline.
MIN_REPORTED_SCORE = 2.0  # Storage floor only. The app decides what is the same story.
OTHERS = 20  # Bound each story's share of the reply.
MAX_IDS = 500  # One lookup covers several pages of the reader.
LINK = Struct("=Hdf")  # Compact slot, score and cosine, even at 240,000 undirected links.


def validate_ids(payload: object) -> list[int]:
    if not isinstance(payload, dict) or payload.keys() != {"ids"} or not isinstance(payload["ids"], list):
        raise AffinityValidationError("IDS_INVALID", "expected an ids list")
    ids = payload["ids"]
    if not 1 <= len(ids) <= MAX_IDS:
        raise AffinityValidationError("IDS_COUNT", "expected 1 to 500 ids")
    for value in ids:
        _affinity_id(value, "ids")
    if len(set(ids)) != len(ids):
        raise AffinityValidationError("IDS_DUPLICATE", "ids must be unique")
    return ids


def _newest(row):
    return -row["published_ts"], row["id"]


@dataclass(slots=True)
class Story:
    row: dict
    slot: int
    vector: array | None = None
    near: int = 0  # Bit sets by slot, so deletions need neither vectors nor a second comparison.
    counted: bool = False
    scored: int = 0
    links: bytes = b""
    done: bool = False
    todo: list | None = None


class SameStoryIndex:
    def __init__(self, source):
        self.source = source
        self._lock = threading.Lock()
        self._owner = self._key_digest = None
        self._highest = self._reload_at = 0
        self._stories: dict[int, Story] = {}
        self.pending = deque()
        self._missing = deque()
        self._uncounted = deque()

    def retry(self):
        self._key_digest = None  # Recheck the account even if the file has not changed.

    def expire(self, now):
        """Enforce the retention window even while a failed refresh is backing off."""
        rows = [s.row for s in self._stories.values() if now - WEEK <= s.row["published_ts"] <= now + FUTURE]
        if len(rows) != len(self._stories):
            self._replace(rows)

    def refresh(self, now):
        """Yield between pages. A failed reload never replaces good data with a partial list."""
        key = self.source.key()
        digest = hashlib.sha256(key.encode()).digest()
        if digest != self._key_digest:
            owner = _affinity_id(self.source.get("/v1/me", key).get("id"), "owner")
            if owner != self._owner:
                with self._lock:
                    self._stories.clear()
                    self.pending.clear()
                    self._missing.clear()
                    self._uncounted.clear()
                    self._owner = owner
                    self._highest = self._reload_at = 0
            self._key_digest = digest
            yield
        full = now >= self._reload_at
        rows = {} if full else {i: story.row for i, story in self._stories.items()}
        # Pages by date do not follow the ids. An entry that arrives behind a page already read has a higher id than
        # this one, so the next turn finds it.
        highest = self.source.page("/v1/entries?status=read&status=unread&limit=1&order=id&direction=desc", key)[2] \
            if full else self._highest
        offset = 0
        while True:
            path = f"/v1/entries?status=read&status=unread&limit={PAGE}"
            if full:
                path += f"&order=published_at&direction=desc&published_after={int(now - WEEK)}&offset={offset}"
            else:
                path += f"&after_entry_id={highest}&order=id&direction=asc"
            page, count, last = self.source.page(path, key)
            if not full:
                if count and last <= highest:
                    raise RuntimeError("INDEX_CURSOR_STALLED")
                highest = max(highest, last)
            for row in page:
                row["title"] = row["title"][:AFFINITY_TITLE_MAX_CHARS]
                if now - WEEK <= row["published_ts"] <= now + FUTURE:
                    rows[row["id"]] = row
            if len(rows) > LIMIT + PAGE:
                rows = {r["id"]: r for r in sorted(rows.values(), key=_newest)[:LIMIT]}
            offset += count
            yield
            if count < PAGE or (full and offset >= LIMIT):
                break
        rows = [row for row in rows.values() if now - WEEK <= row["published_ts"] <= now + FUTURE]
        rows.sort(key=_newest)
        self._replace(rows[:LIMIT])
        self._highest = highest
        if full:
            self._reload_at = now + RELOAD

    def _replace(self, rows):
        # Keep stable slot numbers across turns. Clear both ends of old pairs before reusing any slot.
        kept = {row["id"]: old for row in rows
                if (old := self._stories.get(row["id"])) is not None and old.row == row}
        if len(kept) == len(rows) == len(self._stories):
            return
        removed = {story.slot for i, story in self._stories.items() if i not in kept}
        mask = ~sum(1 << slot for slot in removed)
        free = iter(sorted(set(range(LIMIT)) - {story.slot for story in kept.values()}))
        stories = {}
        for row in rows:
            i = row["id"]
            stories[i] = kept[i] if i in kept else Story(row, next(free))
        # Filtering a dense graph can take longer than the snapshot lock should ever be held.
        pruned = {}
        if removed:
            for story in kept.values():
                if story.links:
                    pruned[story.slot] = b"".join(LINK.pack(*link) for link in LINK.iter_unpack(story.links)
                                                  if link[0] not in removed)
        with self._lock:
            if removed:
                for story in kept.values():
                    story.near &= mask
                    story.scored &= mask
                    story.links = pruned.get(story.slot, b"")
                    if story.todo:
                        story.todo = [(c, other) for c, other in story.todo if other.slot not in removed]
            self._stories = stories
            self.pending = deque(s for s in stories.values() if not s.done)
            self._missing = deque(s for s in self.pending if s.vector is None)
            self._uncounted = deque(s for s in self.pending if not s.counted)

    def _embed(self, embedder):
        batch = list(islice(self._missing, EMBED_BATCH))
        vectors = embedder.embed_uncached([s.row["title"] for s in batch])
        for vector in _validate_vectors(vectors, len(batch)):
            norm = _norm(vector)
            self._missing.popleft().vector = array("f", [x / norm for x in vector])

    @staticmethod
    def _cosines(story, others):
        for other in others:
            if story.row["feed_id"] == other.row["feed_id"]:
                continue
            if abs(story.row["published_ts"] - other.row["published_ts"]) > NEAR_DUP_WINDOW_HOURS * 3600:
                continue
            yield min(1.0, math.sumprod(story.vector, other.vector)), other

    def _count(self):
        """Before any score, so that no story of a crowded subject is ever reported as a lonely one."""
        story = self._uncounted[0]
        near = [other for cosine, other in self._cosines(story, (s for s in self._stories.values() if s.counted))
                if cosine >= NEAR_COSINE]
        with self._lock:
            for other in near:
                story.near |= 1 << other.slot
                other.near |= 1 << story.slot
            story.counted = True
            self._uncounted.popleft()

    def _compare(self, story):
        candidates = [(-cosine, other.row["id"], other) for cosine, other in self._cosines(story, self._stories.values())
                      if cosine >= MIN_COSINE_F32]
        story.todo = [(-negative, other) for negative, _, other in nsmallest(CANDIDATES, candidates)
                      if not story.scored & (1 << other.slot)]

    def _score(self, story, reranker, gate):
        batch = [(c, other) for c, other in story.todo if not story.scored & (1 << other.slot)][:PAIR_BATCH]
        if batch:
            pairs = [(story.row["title"], other.row["title"]) for _, other in batch]
            scored, means = score_both(batch, pairs, reranker.score_interruptible, lambda _: gate.wanted())
            with self._lock:
                for (cosine, other), mean in zip(scored, means, strict=True):
                    story.scored |= 1 << other.slot
                    other.scored |= 1 << story.slot
                    if mean >= MIN_REPORTED_SCORE:
                        story.links += LINK.pack(other.slot, mean, cosine)
                        other.links += LINK.pack(story.slot, mean, cosine)
        story.todo = [(c, other) for c, other in story.todo if not story.scored & (1 << other.slot)]
        if not story.todo:
            with self._lock:
                story.todo = None
                story.done = True
                self.pending.popleft()

    def step(self, runtime, gate):
        """One idle slot. Preserve progress even if the reader arrives in the middle of a batch."""
        if not gate.acquire_idle():
            return False
        try:
            if self._missing:
                self._embed(runtime.embedder)
            elif self._uncounted:
                self._count()
            else:
                story = self.pending[0]
                if story.todo is None:
                    self._compare(story)
                self._score(story, runtime.reranker, gate)
            return not gate.wanted()
        except RankingStopped:
            return False
        finally:
            gate.release_idle()

    def _refusal(self, user_id):
        if self._owner is None:
            return {"available": False, "reason_code": "INDEX_STARTING"}
        if self._owner != user_id:
            return {"available": False, "reason_code": "OTHER_ACCOUNT"}
        return None

    def answer(self, user_id, ids):
        with self._lock:
            if refusal := self._refusal(user_id):
                return refusal
            requested = [self._stories[i] for i in ids if i in self._stories]
            pending = [s.row["id"] for s in requested if not s.done]
            complete = bool(self._reload_at) and not self.pending
            links = [(s.slot, s.links) for s in requested if s.links]
            # Rows and link buffers are immutable once published. Sort and format outside the lock.
            snapshot = {s.slot: (s.row, s.near.bit_count()) for s in self._stories.values()} if links else {}
        stories = {}
        for slot, data in links:
            row, near = snapshot[slot]
            others = []
            for target, score, cosine in nsmallest(OTHERS, LINK.iter_unpack(data),
                                                   key=lambda link: (-link[1], snapshot[link[0]][0]["id"])):
                other, count = snapshot[target]
                others.append({k: other[k] for k in ("id", "feed_id", "published_at", "title")}
                              | {"score": score, "cosine": round(cosine, 7), "near": count})
            stories[str(row["id"])] = {k: row[k] for k in ("feed_id", "published_at", "title")} | {
                "near": near, "others": others}
        return {"available": True, "complete": complete, "stories": stories, "pending": pending,
                "persistent_state": False}

    def follow(self, user_id, ids):
        """What came after each of these stories. One that left the week is absent from the answer."""
        with self._lock:
            if refusal := self._refusal(user_id):
                return refusal
            complete = bool(self._reload_at) and not self.pending
            firsts = [self._stories[i] for i in ids if i in self._stories]
            stories = list(self._stories.values()) if firsts else []
            links = {s.slot: s.links for s in stories}
        # Titles, vectors and link buffers are immutable once published, so the week is read outside the lock.
        week = Week(stories, lambda slot: LINK.iter_unpack(links[slot]))
        return {"available": True, "complete": complete, "persistent_state": False, "stories": {
            str(first.row["id"]): {"chapters": [{k: row[k] for k in ("id", "feed_id", "published_at", "title")}
                                                for row in week.chapters(first)]} for first in firsts}}
