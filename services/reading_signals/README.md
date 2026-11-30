# NewsFlux reading-signals sidecar

NF-0902 of [NF-E08 Learned source affinity](../../docs/NF-E08_LEARNED_SOURCE_AFFINITY.md), as decided in [ADR 0002](../../docs/adr/0002-reading-signals-service.md).

The service stores **per-source daily counters only** (impressions, opens, read to end, stars) and computes a per-source affinity on request. It never stores entry IDs, titles, URLs, content, finer timestamps, device identifiers or credentials, and it never calls a Miniflux write endpoint. Miniflux is used only to validate the caller's existing API key (`services/article_intel_auth`).

## API

All `/v1` routes require the NewsFlux headers `X-Miniflux-API-Key` and `X-NewsFlux-Miniflux-Server`, an allowed `Origin` when present, and HTTPS (direct TLS, or `X-Forwarded-Proto: https` from a trusted proxy IP). The account is the SHA-256 of the configured Miniflux base URL and the authenticated user ID.

| Route                              | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /healthz`                     | Liveness, no authentication; runs `SELECT 1` on the database and answers `503 {"status":"unavailable"}` when it fails                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST /v1/signals`                 | Add `{"schema": 1, "rows": [{"feed_id", "day", "impressions", "opens", "read_to_end", "stars"}]}`; at most 200 rows, days from 7 days ago to tomorrow (UTC), counts 0 to 100000. Optional `batch_id` (8 to 64 chars of `A-Za-z0-9_-`, e.g. a UUID) makes the post idempotent. Rows that fail validation are skipped, not fatal. Responds `{"accepted": n, "rejected": m}` (plus `"duplicate": true` when the `batch_id` was already processed and nothing was counted again). `400` only for a malformed envelope (wrong schema, `rows` not a list or over 200, bad `batch_id`, duplicate keys) |
| `GET /v1/affinity[?feeds=1,2,...]` | Per-source decayed counts, `affinity` (the posterior mean open rate), `open_rate_low` / `open_rate_high` (90% credible interval, `null` while the account has no opens), state (`learning`, `neutral`, `preferred`, `rarely_opened`), Home weight within 0.7 to 1.3, and the reason text. When `feeds` is given, rows for other feed IDs are deleted (unsubscribed feeds)                                                                                                                                                                                                                       |
| `GET /v1/export`                   | All daily rows of the account as JSON (`schema: 1`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST /v1/signals/reset`           | Deletes every row of the account                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Rows older than 180 days are pruned. Processed `batch_id`s are kept per account in `processed_batches` (created automatically, additive) for 8 days, one day longer than the 7-day window in which a client may still resend a row, and are pruned with the rows. Pruning runs at most once per 24 hours (per process, on the first `GET /v1/affinity` after start and then daily); affinity reads take no write lock (SQLite WAL) and use a per-account cache of the daily counts with a 5-second TTL that any write for that account invalidates. The `affinity_states` table (created automatically, additive) holds the last reported state per account and feed; it is written only when a state changes, and deleted with `reset` and for unsubscribed feeds.

## Affinity model

- **Posterior.** Counts are decayed with a 30-day half-life. Each source's open rate has a Beta(a, b) posterior with `a = K·p + opens` and `b = K·(1-p) + (impressions - opens)`, where `K = 20` pseudo-impressions and `p` is the account-wide decayed open rate. `affinity` is its mean.
- **Credible interval.** `open_rate_low` and `open_rate_high` are the 5th and 95th percentiles, from a regularized incomplete beta (continued fraction) and bisection, in the standard library only. `r_lo` and `r_hi` are those bounds divided by `p`.
- **Labels.** `preferred` when `r_lo >= 1.25`; `rarely_opened` when `r_hi <= 0.5`; otherwise `learning` below 20 decayed impressions and `neutral` from there. An account without opens (`p = 0`) is all `learning`.
- **Hysteresis.** A source whose last reported state was `preferred` stays so while `r_lo >= 1.10`; `rarely_opened` stays while `r_hi <= 0.60`. `compute_affinity` stays pure: the previous states are passed in by the server.
- **Weight.** `1 + clamp(0.3·log2(r_eff), -0.3, 0.3)` with `r_eff = r_lo` when `r_lo > 1`, `r_hi` when `r_hi < 1`, else 1. It is continuous (no step at a threshold), independent of the label, and 1.0 while `learning`.
- **Calibration.** In a seeded simulation of 300 sources with the same true open rate (3%, 3 impressions a day, 30 days) the previous point-estimate rule labelled about 41% of them; this model labels under 1%. A source that is really opened 3 times as often as the rest is labelled `preferred` within 30 days in about 92% of cases at 8 impressions a day, but only in about 42% at 3 a day (about 65% after 60 days): at low volume the interval cannot yet exclude the 1.25x threshold. This is the intended trade-off for few false labels.

## Client counting and a known limit

Each device counts an entry at most once per signal kind within a rolling 7-day window (it keeps the entry IDs and the day they were last counted in browser storage only, up to 5000 per kind, and drops them after 7 days). The server never receives entry IDs (ADR 0002), so the same entry seen on two devices still counts once on each; this inflates impressions of busy sources slightly and cannot be removed without sending item IDs. The stored shape changed from `{day, seen: {kind: [ids]}}` to `{seen: {kind: {id: day}}}`; the client reads both, and a former list is taken as counted on its stored day.

## Configuration

| Variable                                                                  | Requirement                                                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `READING_SIGNALS_ENABLED`                                                 | Must be `true`; otherwise the process exits at start                           |
| `READING_SIGNALS_TRUSTED_PROXY_IPS`                                       | Comma-separated reverse-proxy IPs allowed to assert `X-Forwarded-Proto: https` |
| `NEWSFLUX_AI_MINIFLUX_BASE_URL`                                           | The one HTTPS Miniflux API base                                                |
| `NEWSFLUX_AI_ALLOWED_WEB_ORIGINS`                                         | Exact HTTPS NewsFlux origins                                                   |
| `READING_SIGNALS_HOST`, `READING_SIGNALS_PORT`, `READING_SIGNALS_DB_PATH` | Defaults `0.0.0.0`, `8791`, `/data/reading-signals.sqlite3`                    |

`ops/deploy/reading-signals/compose.yaml` runs the image only under the `reading-signals` profile. It is not part of release governance; enabling it is a separate owner decision.

## Production wiring

- **Route.** The pilot Caddyfile (`ops/deploy/article-intel-pilot/Caddyfile`) forwards only the five routes above, under `/api/reading-signals/`, from the trusted TLS edge with `X-Forwarded-Proto: https`, to `reading-signals:8791`; every other `/api/reading-signals/*` request gets 403. It ships with `ai-functional-release.sh update-caddy` and rolls back with `rollback-caddy`. If the sidecar is not running, the route fails and the client keeps learning off.
- **Networks.** The sidecar joins the existing private network that the Reader Caddy shares with the Summary API, under the alias `reading-signals`, and one egress network with a route to Miniflux (the one the Summary API uses for key checks).
- **Trust.** The only trusted proxy is the Reader Caddy's fixed IP on that private network; `deploy.sh` reads it from the running Reader and refuses to continue if the address is not IPAM-fixed.
- **Apply and rollback.** `ops/deploy/reading-signals/deploy.sh apply` (run by the owner as root) clones the approved commit, builds the image from it, writes a 0600 env file without secrets, starts the profile and waits for a healthy container. `rollback` stops and removes the container and keeps the data volume. `status` prints state, health, image and revision.

## Tests

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s services/reading_signals/tests -p 'test_*.py' -v
```

`tests/test_deploy_script.py` runs `deploy.sh` against a fake `docker` and a local git origin.
