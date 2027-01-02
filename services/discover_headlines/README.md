# Discover headlines sidecar

Stateless sidecar behind `GET /api/discover/v1/headlines` (ADR 0004). It serves the latest Google News
headlines by region and topic, with the publisher's name and homepage for each item, and never writes to
Miniflux: it only reads `/v1/me` to authenticate the caller's Miniflux API key.

- `editions.py`: closed enums (regions, topics, editions) and the only place upstream URLs are built.
- `parser.py`: pure RSS parser (declared encoding honoured, DTDs refused, 50 items).
- `provider.py`: `HeadlineProvider` interface, `GoogleNewsProvider`, and the `news.google.com` allowlist resolver
  for the pinned-DNS client.
- `service.py`: 30-minute in-memory cache, single-flight per (edition, topic), stale on failure, World merge.
- `server.py`: HTTP API (`/healthz`, `/v1/headlines?region=BR|WORLD&topic=<TOPIC>[&editions=US,PT]`).

Environment: `NEWSFLUX_AI_MINIFLUX_BASE_URL`, `NEWSFLUX_AI_ALLOWED_WEB_ORIGINS`, `DISCOVER_TRUSTED_PROXY_IPS`;
optional `NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS` (bases the same Miniflux had before it moved, still accepted
from clients), `DISCOVER_PORT` (8796) and `DISCOVER_CACHE_TTL_SECONDS` (1800).

Tests: `python -m unittest discover -s services/discover_headlines/tests -p 'test_*.py'`. They never contact
the upstream; every fixture is invented. Deploy: `ops/deploy/discover/deploy.sh`.

`/healthz` speaks only of this sidecar, never of `news.google.com` or Miniflux. Keep it so: a failed health check undoes the deploy.

If `deploy.sh apply` fails once it has replaced the container, the former version comes back by itself (`AUTO_ROLLBACK=PASS`) and the apply still ends in failure. That includes the one real fetch from `news.google.com` it makes after health, so a deploy during an outage there is undone too. The last 200 log lines of the failed container stay in `<release dir>/failed-container.log`. The version that was already running is never removed (`AUTO_ROLLBACK=NOT_POSSIBLE`), a change in the protected containers is left for a person, and `AUTO_ROLLBACK=0` keeps the failed container.
