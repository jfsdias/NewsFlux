"""Closed enums for regions, topics and Google News editions.

Every upstream URL is built from these constants only; the client never supplies a URL, host or query.
Edition codes (hl / gl / ceid) were checked against the live Google News RSS channels, which echo them back.
"""

from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlencode

GOOGLE_NEWS_ORIGIN = "https://news.google.com"
GOOGLE_NEWS_HOST = "news.google.com"

REGION_BRAZIL = "BR"
REGION_WORLD = "WORLD"
REGIONS = (REGION_BRAZIL, REGION_WORLD)

TOPICS = ("TOP", "WORLD", "NATION", "BUSINESS", "TECHNOLOGY", "SCIENCE", "ENTERTAINMENT", "SPORTS", "HEALTH")
# "World" is a region, so Brazil has no WORLD topic. The World region is not a nation, so it has no NATION topic.
REGION_TOPICS = {
    REGION_BRAZIL: ("TOP", "NATION", "BUSINESS", "TECHNOLOGY", "SCIENCE", "ENTERTAINMENT", "SPORTS", "HEALTH"),
    REGION_WORLD: ("TOP", "WORLD", "BUSINESS", "TECHNOLOGY", "SCIENCE", "ENTERTAINMENT", "SPORTS", "HEALTH"),
}

MAX_WORLD_EDITIONS = 5
DEFAULT_WORLD_EDITIONS = ("US",)


@dataclass(frozen=True)
class Edition:
    code: str
    hl: str
    gl: str
    ceid: str

    def feed_url(self, topic: str) -> str:
        if topic not in TOPICS:
            raise ValueError("unknown topic")
        query = urlencode({"hl": self.hl, "gl": self.gl, "ceid": self.ceid}, safe=":")
        if topic == "TOP":
            return f"{GOOGLE_NEWS_ORIGIN}/rss?{query}"
        return f"{GOOGLE_NEWS_ORIGIN}/rss/headlines/section/topic/{topic}?{query}"


BRAZIL_EDITION = Edition("BR", "pt-BR", "BR", "BR:pt-419")

# The international editions a user may merge into "World" (everything that is not Brazil).
WORLD_EDITIONS = {
    "US": Edition("US", "en-US", "US", "US:en"),
    "PT": Edition("PT", "pt-PT", "PT", "PT:pt-150"),
    "GB": Edition("GB", "en-GB", "GB", "GB:en"),
    "ES": Edition("ES", "es", "ES", "ES:es"),
    "FR": Edition("FR", "fr", "FR", "FR:fr"),
    "DE": Edition("DE", "de", "DE", "DE:de"),
    "AR": Edition("AR", "es-419", "AR", "AR:es-419"),
    "MX": Edition("MX", "es-419", "MX", "MX:es-419"),
}


def topics_for(region: str) -> tuple[str, ...]:
    return REGION_TOPICS[region]


def parse_world_editions(raw: str | None) -> tuple[str, ...]:
    """`US,PT` -> ("US", "PT"). Unknown codes, duplicates collapsed, more than five or an empty list raise."""
    if raw is None:
        return DEFAULT_WORLD_EDITIONS
    codes: list[str] = []
    for part in raw.split(","):
        code = part.strip()
        if code not in WORLD_EDITIONS:
            raise ValueError("unknown edition")
        if code not in codes:
            codes.append(code)
    if not codes or len(codes) > MAX_WORLD_EDITIONS:
        raise ValueError("edition count")
    return tuple(codes)
