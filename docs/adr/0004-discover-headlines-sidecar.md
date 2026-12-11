# ADR 0004: Discover headlines sidecar

- Status: ACCEPTED (owner decision, 2026-12-11)
- Date: 2026-12-11
- Decision owners: NewsFlux maintainers; provider, privacy and region model decided by the owner

## Context

The owner wants a Discover page: the latest headlines by topic, for Brazil and for "World", each with its
source, and a **Follow** action that subscribes to that source in Miniflux, into a folder the user picks, so its
articles reach the Inbox from then on.

Constraints:

- Discover headlines must never touch Miniflux, the Inbox, unread counts or the owner's Miniflux webhook
  automation. Only an explicit **Follow** writes to Miniflux, and only `POST /v1/feeds` from the browser, exactly
  like Add Feed.
- No persistent server state, no volume, no background fetch.
- Each headline must carry the publisher (name and homepage) so that Follow can discover the publisher's own feed.

## Decision

A stateless Python sidecar, `services/discover_headlines`, modelled on `services/story_ranker` (standard library
only, its own Dockerfile and tests, the shared `article_intel_auth` gate, the pinned-DNS client from
`services/content_fallback/http_client.py`). One route, `GET /v1/headlines?region=BR|WORLD&topic=<TOPIC>`
(`&editions=US,PT` under World), behind an exact-path Caddy route `/api/discover/v1/headlines`.

### Provider: Google News topic RSS (best effort)

- Upstream: `https://news.google.com/rss/headlines/section/topic/{TOPIC}?hl=&gl=&ceid=`, and
  `https://news.google.com/rss?hl=&gl=&ceid=` for TOP. Each item carries `<source url="publisher homepage">Name`,
  which is what Follow needs. No key and no account.
- URLs are built only from closed enums (region, topic, edition). The client never supplies a URL, host or query
  string; unknown parameters are refused with 400.
- Egress goes through `PinnedHTTPClient` with an allowlist resolver of exactly `news.google.com` on port 443:
  public addresses only, DNS pinned per hop, at most 2 redirects and all of them within the same origin, 2 MiB,
  8 s. A redirect anywhere else fails before a connection opens.
- Item `link` is kept as-is: it is a Google redirect, and it is never decoded or followed server-side. The client
  opens it in a new tab with `rel="noopener noreferrer"`; the page says that links open via Google News.
- **Accepted risks (owner):** this is an unofficial, best-effort use of a public feed. Google may change the
  format, rate-limit or block it, and its terms do not grant a service level. Opening a headline tells Google
  which headline the user chose (the redirect). The sidecar itself sends no user data upstream: no cookies, no
  key, no user agent of the reader, the same request for every user.
- Resilience: an in-memory cache, 30 minutes per (edition, topic), single-flight. On any upstream failure the
  last good items are served with `stale: true` (or none, also `stale: true`); a 429 honours `Retry-After`
  (delta-seconds; capped at 6 h) and keeps serving stale. The route never answers 5xx because the upstream
  failed.
- Parsing is a pure module: the XML declaration's encoding (or BOM) is honoured, any DTD or entity declaration
  is refused before parsing (no entity expansion, no external entities), HTML is stripped and entities decoded,
  the `" - Source Name"` title suffix removed, `pubDate` normalised to UTC ISO 8601, at most 50 items.

### Why not Miniflux hidden categories

The obvious alternative is to subscribe to the Google News feeds in Miniflux inside a hidden category. Rejected:

1. **The source is lost.** Miniflux's RSS adapter does not keep the item `<source url>` element, so an entry
   would only carry the Google redirect link and the "- Source" title suffix. Follow could not find the publisher.
2. **The webhook would flood.** The owner's Miniflux webhook automation fires on new entries; dozens of topic
   feeds refreshing every few minutes would send hundreds of irrelevant events a day.
3. **Hidden is not hidden enough.** With `showHiddenFeeds` (an existing NewsFlux setting) or any API client
   that lists all entries, the headlines would leak into the Inbox and its unread counts.
4. Headlines would become persistent state in Miniflux's database, which the requirements exclude.

### Region model (owner decision)

- **Brazil** is the `pt-BR / BR / BR:pt-419` edition. Topics: TOP, NATION, BUSINESS, TECHNOLOGY, SCIENCE,
  ENTERTAINMENT, SPORTS, HEALTH. There is no WORLD topic under Brazil: "World" is a region.
- **World** is everything that is not Brazil. It maps to international editions, by default the US English
  edition (`en-US / US / US:en`). A setting adds up to five editions from a closed enum. Topics: TOP, WORLD,
  BUSINESS, TECHNOLOGY, SCIENCE, ENTERTAINMENT, SPORTS, HEALTH (no NATION: World is not a nation).
- Under World, items whose source host ends in `.br` are dropped; the chosen editions are merged per topic,
  de-duplicated (same link, or same host and title) and sorted newest first.

Editions (hl / gl / ceid), checked on 2026-12-11 against the live channels, which echo them back:

| Code | hl     | gl  | ceid      |
| ---- | ------ | --- | --------- |
| BR   | pt-BR  | BR  | BR:pt-419 |
| US   | en-US  | US  | US:en     |
| PT   | pt-PT  | PT  | PT:pt-150 |
| GB   | en-GB  | GB  | GB:en     |
| ES   | es     | ES  | ES:es     |
| FR   | fr     | FR  | FR:fr     |
| DE   | de     | DE  | DE:de     |
| AR   | es-419 | AR  | AR:es-419 |
| MX   | es-419 | MX  | MX:es-419 |

### Fallback: curated catalog behind a provider interface

`services/discover_headlines/provider.py` defines `HeadlineProvider`:

```python
class HeadlineProvider(Protocol):
    name: str
    def fetch(self, edition: Edition, topic: str, *, region: str) -> list[dict]: ...
```

A provider returns parsed items in the response shape, or raises `UpstreamRateLimited(retry_after)` /
`UpstreamUnavailable(code)`; the cache and merge do not know which provider ran. Only `GoogleNewsProvider` is
implemented. If Google News becomes unusable, a `CuratedCatalogProvider` can replace it without any client
change: a reviewed, versioned file in the repo mapping (edition, topic) to a few publishers' own RSS feeds
(`source_name`, `source_url`, `feed_url`), fetched through the same pinned client with the allowlist widened to
exactly those hosts. Its items would link to the publishers directly. It is not built now.

### Client

- `/discover` is a standalone page behind the build flag `VITE_DISCOVER="1"` (read back from the bundle by the
  release tool as `READER_DISCOVER`) and the device setting `discoverEnabled`.
- Headlines from sources already followed (host matched against every feed's `site_url` and `feed_url`, and the
  `url=` / `home_page=` parameters of RSS-Bridge feeds) are hidden. Blocked sources are a device-local list in
  the settings backup.
- Follow uses `POST /v1/discover` then `POST /v1/feeds {feed_url, category_id}` from the browser, after an exact
  `feed_url` duplicate check. Nothing else writes to Miniflux.
- Auto refresh runs only while the app is visible; an iOS Home Screen web app has no background fetch.

## Consequences

- One more small container (0.5 CPU, 256 MiB, no volume) on the Reader network plus an egress network that
  reaches news.google.com and Miniflux (for `/v1/me`).
- `ai-functional-release.sh` gains `READER_SET_DISCOVER`, so its sha256 changes.
- If the upstream fails, Discover shows the last headlines with their time, or an empty state; nothing else in
  NewsFlux is affected.
- Rollback: `ops/deploy/discover/deploy.sh rollback` removes the sidecar (nothing to clean up), and a Reader
  release with `READER_SET_DISCOVER=0` removes every entry point.
