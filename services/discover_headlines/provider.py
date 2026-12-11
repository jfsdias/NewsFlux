"""Headline providers.

`HeadlineProvider` is the seam for a fallback (for example a curated catalog of publisher feeds, ADR 0004).
Only `GoogleNewsProvider` is implemented. A provider returns parsed items for one edition and topic, or raises
`UpstreamRateLimited` / `UpstreamUnavailable`; the service turns both into stale responses, never into 5xx.
"""

from __future__ import annotations

from typing import Protocol

from services.content_fallback.http_client import FetchError, PinnedHTTPClient, UnsafeURL, resolve_host
from services.discover_headlines.editions import GOOGLE_NEWS_HOST, GOOGLE_NEWS_ORIGIN, Edition
from services.discover_headlines.parser import MAX_DOCUMENT_BYTES, FeedParseError, parse_feed

UPSTREAM_TIMEOUT_SECONDS = 8.0
UPSTREAM_MAX_REDIRECTS = 2
DEFAULT_RETRY_AFTER_SECONDS = 600
MAX_RETRY_AFTER_SECONDS = 6 * 3600
_USER_AGENT = "NewsFlux-Discover/0.1"


class UpstreamUnavailable(RuntimeError):
    """The provider could not deliver a usable feed. The message is a code, safe to log."""


class UpstreamRateLimited(UpstreamUnavailable):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__("rate_limited")
        self.retry_after_seconds = retry_after_seconds


class HeadlineProvider(Protocol):
    name: str

    def fetch(self, edition: Edition, topic: str, *, region: str) -> list[dict]: ...


class AllowlistResolver:
    """Pin outbound requests to public addresses of an exact host allowlist on port 443.

    Any other host, IP literal or port, and therefore any redirect to one, fails before a connection opens.
    """

    def __init__(self, allowed_hosts: frozenset[str], *, resolver=resolve_host) -> None:
        normalized = frozenset(host.strip().casefold().rstrip(".") for host in allowed_hosts)
        if not normalized or any(not host or "/" in host or ":" in host for host in normalized):
            raise ValueError("allowlist entries must be bare hostnames")
        self.allowed_hosts = normalized
        self._resolver = resolver

    def __call__(self, host: str, port: int, allow_private: bool = False) -> str:
        del allow_private  # never: the allowlisted host must resolve to public addresses only
        candidate = (host or "").casefold().rstrip(".")
        if port != 443 or candidate not in self.allowed_hosts:
            raise UnsafeURL("destination is outside the allowlist")
        return self._resolver(candidate, port, False)


def parse_retry_after(value: str | None) -> int:
    """Seconds from a Retry-After header (delta-seconds only; an HTTP date falls back to the default)."""
    if value and value.strip().isdecimal():
        return max(1, min(int(value.strip()), MAX_RETRY_AFTER_SECONDS))
    return DEFAULT_RETRY_AFTER_SECONDS


def google_news_client(*, resolver=resolve_host) -> PinnedHTTPClient:
    return PinnedHTTPClient(resolver=AllowlistResolver(frozenset({GOOGLE_NEWS_HOST}), resolver=resolver))


class GoogleNewsProvider:
    name = "google_news"

    def __init__(self, http: PinnedHTTPClient | None = None) -> None:
        self._http = http or google_news_client()

    def fetch(self, edition: Edition, topic: str, *, region: str) -> list[dict]:
        url = edition.feed_url(topic)
        try:
            response = self._http.get(
                url,
                headers={"Accept": "application/rss+xml, application/xml;q=0.9", "User-Agent": _USER_AGENT},
                timeout=UPSTREAM_TIMEOUT_SECONDS,
                max_bytes=MAX_DOCUMENT_BYTES,
                max_redirects=UPSTREAM_MAX_REDIRECTS,
                same_origin=GOOGLE_NEWS_ORIGIN,
            )
        except (FetchError, OSError, TimeoutError):
            raise UpstreamUnavailable("fetch_failed") from None
        if response.status == 429:
            raise UpstreamRateLimited(parse_retry_after(response.headers.get("retry-after")))
        if response.status != 200:
            raise UpstreamUnavailable(f"http_{int(response.status)}")
        content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().casefold()
        if "xml" not in content_type:
            raise UpstreamUnavailable("not_xml")
        try:
            return parse_feed(response.body, topic=topic, region=region, lang=edition.hl)
        except FeedParseError as exc:
            raise UpstreamUnavailable(f"parse_{exc}") from None
