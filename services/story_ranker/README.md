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

The Caddy frontend route accepts only `POST /api/story-candidates/v1/rank` with an `X-Miniflux-API-Key` header and a body of at most 256 KB, refuses the rest of the prefix with `403`, and proxies to `{$STORY_RANKER_UPSTREAM}`; the default upstream is `story-ranker:8787`. In production (the pilot Caddyfile, `ops/deploy/article-intel-pilot/Caddyfile`) the route also requires the trusted TLS edge (`remote_ip {$NEWSFLUX_PILOT_TRUSTED_PROXY_IP}` and `X-Forwarded-Proto: https`) and forwards `X-Forwarded-Proto: https`, like the Summary API and reading-signals routes; without that the sidecar would see plain HTTP from Caddy and refuse every request. If the sidecar is unavailable, Home fails open and keeps its existing projection.

The frontend runtime is disabled by default. A deployment must explicitly build NewsFlux with `VITE_STORY_CANDIDATE_RANKING=1` (Dockerfile build argument, set by the release script as `READER_STORY_RANKING`) after the sidecar has passed its deployment gates. The flag is read through `storyCandidateRankingEndpoint` in `src/utils/story-candidate-api.js`; the release script reads that helper back from the served bundle, so a bundle without it (every build before this flag existed) reads as off.

## Operating it (OMV host, root)

`ops/deploy/story-ranker/deploy.sh` is the owner-run path; it builds the image from an approved commit and runs one container, `newsflux-story-ranker`, with the network alias `story-ranker` on the private network the Reader Caddy shares with the Summary API, plus the egress network used for Miniflux key checks (and, if different, the network from which Ollama is reachable). It has no volume and a read-only root filesystem, runs as `10001:10001` with all capabilities dropped, and is limited to `STORY_RANKER_CPUS` (default `2`), `STORY_RANKER_MEMORY` (default `4g`, no swap) and `STORY_RANKER_PIDS` (default `256`); override them per host. The only trusted proxy is the Reader's fixed IP on the private network. It never changes Miniflux, its database, NPM, WallHop or the NewsFlux containers.

| Command     | What it does                                                                                                                                                                                                                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preflight` | Read-only. Validates inputs and networks, reads the Reader's fixed IP, asks Ollama at `OLLAMA_BASE_URL` for `/api/tags` from the Ollama network (one disposable `--rm` probe from the running Reader image) and checks `qwen3-embedding:0.6b` with the frozen digest, prints free memory, CPUs and load against the limits. Ends `PREFLIGHT=PASS` or `PREFLIGHT=BLOCKED` with `CODE=`. |
| `apply`     | Runs the preflight and refuses unless it passes; builds from `APPROVED_SHA` (must be on `main`; the build downloads torch and the reranker, so it needs registry and Hugging Face access and takes a while), replaces the sidecar, waits for health, verifies the embedding model from inside the sidecar and that the Reader reaches `story-ranker:8787`. Writes a receipt.           |
| `rollback`  | Recreates the sidecar from the image that ran before this apply, or removes it when there was none.                                                                                                                                                                                                                                                                                    |
| `status`    | State, health, image, revision and limits.                                                                                                                                                                                                                                                                                                                                             |

If the host's Ollama is unknown, `preflight` is how to find out: `OLLAMA_UNREACHABLE` (nothing answers from that network; set `STORY_RANKER_OLLAMA_NETWORK` or `OLLAMA_BASE_URL`), `OLLAMA_MODEL_MISSING_PULL_qwen3-embedding:0.6b` (run `ollama pull qwen3-embedding:0.6b` on the Ollama host), `OLLAMA_MODEL_DIGEST_MISMATCH` (a different build of the model; the service refuses it), `INSUFFICIENT_FREE_MEMORY` or `CPUS_EXCEED_HOST` (lower the limits or free the host). Ollama itself also needs memory for the embedding model; it is not counted in these limits.

### Deploy order

1. **Sidecar.** `deploy.sh preflight`, then `APPROVED_SHA=<sha> deploy.sh apply`, then `deploy.sh status` shows `HEALTH=healthy`.
2. **Caddy route.** `ai-functional-release.sh prepare` and `update-caddy` with the same `APPROVED_SHA` (only if the live Caddyfile is older than this route; `update-caddy` reports `ALREADY_APPLIED` otherwise).
3. **Reader.** `READER_SET_STORY_RANKING=1 ai-functional-release.sh reader`. The release refuses to build a ranking Reader unless the live Caddyfile has the `@storyRank` route and the sidecar answers `/healthz` from inside the Reader (`STORY_RANKER_ROUTE_MISSING_RUN_UPDATE_CADDY`, `STORY_RANKER_NOT_READY`), and later Reader releases reproduce the flag from the live bundle.

### Rollback order

1. **Reader first**, to stop the requests: `ai-functional-release.sh rollback-reader` for the release that enabled it, or a new Reader release with `READER_SET_STORY_RANKING=0`.
2. **Sidecar:** `APPROVED_SHA=<the applied sha> deploy.sh rollback`.
3. **Caddy**, only if wanted: `ai-functional-release.sh rollback-caddy` restores the previous Caddyfile byte for byte (the route is harmless without the sidecar: Home fails open).

Rolling back the sidecar alone is safe too: the client fails open and Home keeps its projection.

## Tests

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s services/story_ranker/tests -p 'test_*.py' -v
```

`tests/test_deploy_script.py` runs `deploy.sh` against a fake `docker` and a local git origin.

## Research boundary

R3C validated this component as a candidate ranker, not an auto-merge rule. Corpus-wide recall was not measured. Any later clustering or identity-decision stage requires a separate authorization and PR.
