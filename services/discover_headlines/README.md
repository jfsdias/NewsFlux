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

`/healthz` reports only this sidecar's own readiness (never `news.google.com` or Miniflux), so an external outage cannot make an automatic rollback undo a good version. If `deploy.sh apply` fails after touching the container (except `PROTECTED_CONTAINER_CHANGED`), it saves the last 200 log lines to `<release dir>/failed-container.log` (0600) and runs `rollback` automatically (leaving a re-applied same image running; `AUTO_ROLLBACK=0` keeps the failed container in place).
