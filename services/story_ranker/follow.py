"""What came after a story the reader follows: a rule over the index's own titles, links and vectors. No model runs."""

from __future__ import annotations

import math
import re
import unicodedata
from array import array
from collections import Counter
from collections.abc import Iterable
from heapq import heapify, heappop, heappush

from services.story_ranker.core import AffinityValidationError, _affinity_id

MAX_FOLLOWED = 10  # As many as the reader can follow at once.
MAX_CHAPTERS = 50  # The newest ones. Bound one crowded subject's share of the reply.
MIN_SCORE = 3.0  # A link this strong to any piece already gathered brings the next one in.
MIN_COSINE = 0.55  # Below the floor of the links: two rare words in common have already spoken.
MIN_RARE_WORDS = 2
RARE = 150  # A word is rare when at most one title of the week in 150 has it,
RARE_TITLES = 5  # or this many in a small week, where one story alone is a large share.
WORD = re.compile(r"[^\W_]{3,}")


def validate_follow(payload: dict) -> list[int]:
    ids = payload["follow"]
    if len(payload) != 1 or not isinstance(ids, list):
        raise AffinityValidationError("FOLLOW_INVALID", "expected a follow list")
    if not 1 <= len(ids) <= MAX_FOLLOWED:
        raise AffinityValidationError("FOLLOW_COUNT", f"expected 1 to {MAX_FOLLOWED} ids")
    for value in ids:
        _affinity_id(value, "follow")
    if len(set(ids)) != len(ids):
        raise AffinityValidationError("FOLLOW_DUPLICATE", "ids must be unique")
    return ids


def title_words(title: str) -> set[str]:
    letters = unicodedata.normalize("NFKD", title.casefold())
    return {word for word in WORD.findall("".join(c for c in letters if not unicodedata.combining(c)))
            if not word.isdigit()}


class Week:
    """The titles of the index as they stand. `stories` have `slot`, `row` and `vector`; `links` gives, for a slot,
    (slot of the other, score, cosine)."""

    def __init__(self, stories: Iterable, links):
        self.stories = {story.slot: story for story in stories}
        self._links = links
        self._words = {slot: title_words(story.row["title"]) for slot, story in self.stories.items()}
        self._titles_with = Counter(word for words in self._words.values() for word in words)

    def _rare_words(self, slot):
        limit = max(RARE_TITLES, len(self.stories) // RARE)
        return {word for word in self._words[slot] if self._titles_with[word] <= limit}

    def _named_alike(self, first):
        """Stories that share two rare words with the first title, of its own source too: names, places, numbers."""
        rare = self._rare_words(first.slot)
        if len(rare) < MIN_RARE_WORDS or first.vector is None:
            return
        for slot, words in self._words.items():
            vector: array | None = self.stories[slot].vector
            if vector is not None and len(rare & words) >= MIN_RARE_WORDS \
                    and math.sumprod(first.vector, vector) >= MIN_COSINE:
                yield slot

    def _when(self, slot):
        row = self.stories[slot].row
        return row["published_ts"], row["id"], slot

    def chapters(self, first) -> list[dict]:
        """In order of time, each piece that is named like the first, or has a strong link to one gathered before it.
        Never one older than the first."""
        start = self._when(first.slot)
        waiting = [when for slot in self._named_alike(first) if (when := self._when(slot)) > start]
        heapify(waiting)
        gathered = {first.slot}
        found = []
        newest = start
        while True:
            for other, score, _ in self._links(newest[2]):
                if score >= MIN_SCORE and other in self.stories and (when := self._when(other)) > newest:
                    heappush(waiting, when)
            while waiting and waiting[0][2] in gathered:
                heappop(waiting)
            if not waiting:
                return found[-MAX_CHAPTERS:]
            newest = heappop(waiting)
            gathered.add(newest[2])
            found.append(self.stories[newest[2]].row)
