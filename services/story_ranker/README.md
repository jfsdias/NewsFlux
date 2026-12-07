# NewsFlux local story candidate ranker

This sidecar implements only the validated candidate-ranking stage of STORY01:

`Qwen3-Embedding-0.6B Top-250 -> Qwen3-Reranker-0.6B -> ranked pairs`

It does **not** decide whether two entries are the same story, cluster entries, merge entries, or persist story state.

## Frozen model contract

- embedding model: `qwen3-embedding:0.6b`
- embedding digest: `ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d`
- embedding dimension: 1024
- pair scope: cross-feed only
- pair window: 24 hours (aligned with the Home story window in `src/utils/home-story-window.js`; R3C used 168 hours, and pairs further apart than 24 hours can never become one Home story)
- embedding candidate K: 250
- reranker: `Qwen/Qwen3-Reranker-0.6B`
- reranker revision: `e61197ed45024b0ed8a2d74b80b4d909f1255473`
- scoring: mean of raw A->B and B->A logits

The service refuses an Ollama embedding model whose digest does not match the frozen R3C baseline. The reranker checkpoint is downloaded at image build and runtime model loading defaults to offline mode.

## Runtime

The service listens on port `8787` and exposes:

- `GET /healthz`: liveness plus the model provenance receipt, built once at startup and not on every call.
- `POST /v1/rank`: authenticated ranking.

`POST /v1/rank` is CPU-heavy, so it is gated like the reading-signals sidecar. The caller must send its own Miniflux API key (`X-Miniflux-API-Key`) and the Miniflux server (`X-NewsFlux-Miniflux-Server`); the service validates them with Miniflux through `services/article_intel_auth`, requires an allowed web `Origin`, and treats the request as HTTPS only when it comes from a trusted proxy IP that sent `X-Forwarded-Proto: https`. Required environment:

- `NEWSFLUX_AI_MINIFLUX_BASE_URL`: the HTTPS Miniflux API base.
- `NEWSFLUX_AI_ALLOWED_WEB_ORIGINS`: the exact NewsFlux web origin(s).
- `STORY_RANKER_TRUSTED_PROXY_IPS`: the reverse proxy IP(s) allowed to vouch for HTTPS.

Limits: bodies over 256 KiB or without `Content-Length` are refused before authentication; each socket read times out after 15 s; one request ranks at a time, at most `STORY_RANKER_MAX_WAITING` (default 2) wait for up to `STORY_RANKER_QUEUE_WAIT_SECONDS` (default 20), and one account holds at most one place. Everything else gets `429` with `Retry-After` (`STORY_RANKER_RETRY_AFTER_SECONDS`, default 10) instead of holding a connection. The image runs as the non-root user `10001` and has a `HEALTHCHECK` on `/healthz`.

`POST /v1/rank` accepts at most 200 entries containing only:

- `id`
- `feed_id`
- `published_at`
- `title`

The response contains only ranked entry pairs and model provenance. It deliberately contains no `SAME`, cluster, merge, or story-identity decision.

`OLLAMA_BASE_URL` must point to the approved Ollama runtime. No database or persistent volume is used by this service.

The Caddy frontend route accepts only `POST /api/story-candidates/v1/rank` with an `X-Miniflux-API-Key` header and a body of at most 256 KB, refuses the rest of the prefix with `403`, and proxies to `{$STORY_RANKER_UPSTREAM}`; the default upstream is `story-ranker:8787`. If the sidecar is unavailable, Home fails open and keeps its existing projection.

The frontend runtime is disabled by default. A deployment must explicitly build NewsFlux with `VITE_STORY_CANDIDATE_RANKING=1` after the sidecar/upstream has passed its deployment gates. This PR does not enable or deploy the runtime.

## Research boundary

R3C validated this component as a candidate ranker, not an auto-merge rule. Corpus-wide recall was not measured. Any later clustering or identity-decision stage requires a separate authorization and PR.
