# ADR 0002: Reading-signals service for learned source affinity

- Status: accepted by the owner on 2026-11-27 (NF-0901)
- Date: 2026-11-27
- Decision owners: NewsFlux maintainers; owner direction recorded on 2026-11-27 (server-side, on the owner's OMV host, own service)
- Epic: [NF-E08 Learned source affinity](../NF-E08_LEARNED_SOURCE_AFFINITY.md)

## Context

NF-E08 needs exposure, opens and reading depth per source. Miniflux stores read state and `changed_at` but not exposure, and the 2026-11-27 measurement showed that its timestamps alone cannot separate preference from navigation order or volume. The roadmap (§6) requires an architecture decision before any first-party persistent state, and §3.14 keeps `NEW_PERSISTENCE=NOT_AUTHORIZED` until then. This ADR answers the seven §6 questions for this state only.

## Options considered

### A. Browser-local storage only

Same pattern as Smart Views and reading continuity. No server, but learning is per browser: the owner reads on phone, foldable and desktop, so each device would learn a third of the behavior, and clearing site data would erase it.

### B. Miniflux as storage

Miniflux has no field for per-source behavioral data. Encoding it in feed titles, categories, rules or entry fields would mutate the source of truth and break the Miniflux-authority invariant. Rejected.

### C. Dedicated `reading_signals` sidecar on the owner's host (chosen)

A small stdlib Python service, in the same layout as `services/content_fallback` and `services/story_ranker`, with a SQLite volume. It reuses `services/article_intel_auth` to validate the user's existing Miniflux API key per request, so it adds no second login and stores no credential.

## Decision

Choose **C**. The service stores per-source daily aggregates only and computes affinity on request. It is disabled by default in release governance and in the client setting.

### Data stored

One table, primary key `(account_digest, feed_id, day)`:

| Column                                         | Type    | Note                                                               |
| ---------------------------------------------- | ------- | ------------------------------------------------------------------ |
| `account_digest`                               | text    | SHA-256 of normalized Miniflux server + user ID, as in Smart Views |
| `feed_id`                                      | integer | Miniflux feed ID                                                   |
| `day`                                          | date    | UTC day                                                            |
| `impressions`, `opens`, `read_to_end`, `stars` | integer | Bounded non-negative counters                                      |

Not accepted or stored: entry IDs, titles, URLs, content, search text, timestamps finer than a day, device identifiers, IP addresses in application logs.

### API

- `POST /v1/signals`: increments counters for up to 200 `(feed_id, day, counts)` rows; rejects any other field.
- `GET /v1/affinity`: per-source decayed counts, affinity, state and window.
- `GET /v1/export`: all aggregates for the account as JSON.
- `POST /v1/signals/reset`: reset; deletes every row for the account. (A POST route, because the shared Miniflux-key CORS policy allows only GET, POST and OPTIONS.)
- `GET /healthz`. Needs no key; the reader sends it anyway, because a proxy in front of the server may refuse `/api` calls without one.

## Answers to the §6 questions

1. **Source of truth:** the sidecar is canonical for behavioral aggregates only. Miniflux stays canonical for feeds, categories, entries, read and starred state.
2. **Devices and conflicts:** multi-device by design. Clients send increments, which commute, so there are no write conflicts. Each device deduplicates every signal kind per entry within a rolling 7-day window locally, keeping the entry IDs and the day they were last counted in browser storage only and discarding them after 7 days; the same entry seen on two devices counts once on each, a bounded inflation documented in the epic (removing it would need entry IDs on the server, which this ADR forbids).
3. **Privacy:** opt-in, off by default; aggregates per source per day only; runs on the owner's private network; no third parties, no remote model. Reset deletes server rows; export returns them.
4. **Referential identity:** keyed by account digest and Miniflux feed ID. On each affinity request the client sends the current feed ID set; rows for feed IDs no longer subscribed are purged. A different Miniflux server or user produces a different digest and starts empty.
5. **Export/portability:** `GET /v1/export` JSON with a schema version. Import is out of scope.
6. **Partial failure:** the client keeps unsent increments locally (bounded, at most 7 days) and retries; on rejection or timeout Home falls back to V1 personalization with no learned weight. Learning never blocks reading.
7. **Relationship to Miniflux:** read-only. The service never calls a Miniflux write endpoint; it uses Miniflux only to validate the API key. Learned output affects Home presentation only.

## Retention

Daily rows older than 180 days are deleted. Affinity uses a 30-day half-life decay, so older rows have negligible weight before deletion.

## Operations addendum (2026-12)

- **Schema:** versioned with `PRAGMA user_version`; the first versioned release adopts an existing database in place and saves a `pre-migration-v<N>` snapshot first. Older images ignore the version, so rolling back an additive upgrade is safe.
- **Maintenance:** pruning, WAL checkpoints and an online SQLite backup (daily, newest 7 kept) run on a background thread, never inside a request. See the service README.
- **Prior:** the Beta prior of a source is the open rate of the account's other sources (leave-one-out), so a source's own opens no longer pull its verdict toward "average".
- **Account digest:** stays an unsalted SHA-256, as in Smart Views. A keyed HMAC would protect the stored digests if the database leaked, but the stored values cannot be re-derived from a key (only re-wrapped), a rollback would then lose every account's history, and it adds a secret the owner must provision and never lose. The exposure is low: the database holds counters only, and the digest input (the owner's Miniflux URL and a small user ID) is not secret. Revisit if the database ever leaves the owner's host.

## Consequences

- One more service, volume and release-governance entry on the owner's host, following the existing sidecar pattern.
- Learning follows the owner across devices and survives browser data clears.
- Roadmap constraint `NEW_PERSISTENCE=NOT_AUTHORIZED` gains one scoped exception for this store (recorded in the roadmap constraints); `ALL_UNREAD_HIDDEN_RANKING=PROHIBITED` and `MINIFLUX_SOURCE_OF_TRUTH=PRESERVED` are unchanged.
- If the owner turns learning off, nothing is collected; existing rows stay until reset.
