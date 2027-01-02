# NewsFlux local story candidate ranker

This sidecar implements only the validated candidate-ranking stage of STORY01:

`Qwen3-Embedding-0.6B Top-250 -> Qwen3-Reranker-0.6B -> ranked pairs`

It does **not** decide whether two entries are the same story, cluster entries, merge entries, or persist story state. That decision is made in the Reader, conservatively (see [How Home uses the ranking](#how-home-uses-the-ranking)).

## Frozen model contract

- embedding model: `qwen3-embedding:0.6b`
- embedding digest: `ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d`
- embedding dimension: 1024
- pair scope: cross-feed only
- pair window: 24 hours (aligned with the Home story window in `src/utils/home-story-window.js`; R3C used 168 hours, and pairs further apart than 24 hours can never become one Home story)
- embedding candidate K: 250 (the local reranker may answer with fewer when its time ends; see [Local reranking](#local-reranking-and-request-lifetime))
- reranker: `Qwen/Qwen3-Reranker-0.6B`
- reranker revision: `e61197ed45024b0ed8a2d74b80b4d909f1255473`
- scoring: mean of raw A->B and B->A logits

The service refuses an Ollama embedding model whose digest does not match the frozen R3C baseline. The reranker checkpoint is downloaded at image build and runtime model loading defaults to offline mode.

## Embedding backend

The reranker runs in this container by default (Qwen3-Reranker-0.6B, CPU, within `STORY_RANKER_CPUS` / `STORY_RANKER_MEMORY`). On a CPU it needs three or four requests to score 250 new pairs, and answers with the closest ones meanwhile ([Local reranking](#local-reranking-and-request-lifetime)). To score them all at once, `STORY_RANKER_RERANKER_BACKEND=litellm` sends the pairs to a chat model behind the same LiteLLM gateway and key as the embeddings (`STORY_RANKER_RERANKER_MODEL_ALIAS`, for example a small hosted model). It asks for the probability that both headlines report the same event, in batches of 50 pairs with up to 4 requests at once, and returns its logit, so the Reader's threshold (mean logit 2.125, p ≈ 0.89) keeps its meaning. A→B and B→A share one answer, and scored pairs are cached in memory (20,000 pairs, lost on restart), so a Home reload pays only for new pairs. The model contract then reports `reranker_backend: litellm`, the alias and no revision. Cap spending on the LiteLLM key (`max_budget`); when the gateway refuses, ranking fails open. The embedding model that picks the Top-250 candidates runs on one of two backends, chosen with `STORY_RANKER_EMBEDDING_BACKEND`:

| Backend            | Where the embedding runs                                                                                                       | Provenance checked by the service                                                                                                                                | Settings                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ollama` (default) | The server's own Ollama (`OLLAMA_BASE_URL`).                                                                                   | `qwen3-embedding:0.6b` with the frozen digest, dimension 1024.                                                                                                   | `OLLAMA_BASE_URL`                                                                                                                                                                                                                    |
| `litellm`          | Another machine (the Mac Mini's Ollama) behind the LiteLLM gateway, through its OpenAI-compatible `POST {base}/v1/embeddings`. | The alias must be listed by `GET /v1/models` for the key, and every embedding must have dimension 1024; anything else is refused. The gateway exposes no digest. | `STORY_RANKER_LITELLM_BASE_URL` (HTTPS, or `http://<container>:<port>`), `STORY_RANKER_EMBEDDING_MODEL_ALIAS`, `STORY_RANKER_LITELLM_API_KEY_FILE` (Bearer key, private file), `STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER` (optional) |

The LiteLLM route follows the Summary API's convention (`services/article_intel_summary/litellm_adapter.py`): the base URL is the gateway's public HTTPS name and, with `STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=npm`, the connection goes to the `npm` peer on the egress network while TLS (SNI, certificate) and the `Host` header stay the gateway's. When the proxy route only admits another service's address (an access list on the proxy host), use the direct form instead: `STORY_RANKER_LITELLM_BASE_URL=http://<LiteLLM container name>:<port>` with no peer, on an egress network that has both the LiteLLM container and the route to Miniflux. Only a one-label container name with an explicit port is accepted over plain HTTP (no dotted host, no IP, no peer), so the key never leaves that Docker network. Titles go to the gateway in batches of `STORY_RANKER_LITELLM_BATCH_SIZE` (default 32, at most 64, the Mac gateway's per-request input limit). The key is read from a file owned by the sidecar user (`10001`) with no group or other access; it is never put in the environment or printed. `GET /healthz` and every rank response report `embedding_backend`, `candidate_generator` (model or alias), `embedding_digest` (`null` for LiteLLM) and `embedding_dimension`; the Reader accepts `ollama` only with the frozen digest and `litellm` only with dimension 1024 and no digest. The code is `services/story_ranker/gateway.py` (standard library only) and `LiteLLMEmbedder` in `adapters.py`.

The owner's rule: run the embedding on the server's Ollama when the server has room for it, otherwise on the Mac Mini through LiteLLM. `deploy.sh preflight` measures this and prints `RECOMMENDED_BACKEND` (below).

## Similarity profiles

A similarity profile is a calibrated, server-approved package of embedding backend + model/alias, reranker backend + model/alias, `locality` (`local` | `hosted`), `thresholds` (`min_score`, `max_rank`, `min_local_similarity`, `near_dup_min_cosine`) and a `calibration` block. Profiles live in the versioned `profiles.json` next to the code and contain no secrets (a hosted profile references its alias through an environment variable name). The client never picks a model freely: `GET /v1/profiles` (same Miniflux-key authentication as `/v1/rank`) lists the active profiles with `available` and, when a backend is not really usable here, a machine-readable `reason_code` (the client maps it to its own en-US string; server text never reaches the UI), and `POST /v1/rank` accepts an optional `profile` id — absent means the deployment default, unknown or unavailable answers `400` with code `PROFILE_UNAVAILABLE` and a `reason_code` (an inference failure of a profile answers the same code, not a generic 503, so the client falls back to the default exactly once), and the response reports the `profile` and `thresholds` actually used. Each profile gets its own embedder/reranker pair and its own LRU caches (the profile id is part of every cache key).

Availability is probed, not assumed: Ollama answers `/api/tags`, the LiteLLM key file must exist and be readable, and a light `GET /v1/models` against the gateway must answer (probed at startup, refreshed periodically, with the adapters' `FailureCooldown` in front so a failing gateway is not asked again until the cooldown expires).

Which profiles are active: with `STORY_RANKER_PROFILES` **unset**, exactly one synthesized `server-default` profile is built from the current environment (backends, aliases and models from `STORY_RANKER_EMBEDDING_BACKEND` / `STORY_RANKER_RERANKER_BACKEND`, the pre-profile thresholds 2.125 / 10 / 0.2 / 0.92, calibration `provisional`, label "Server default"), so a legacy deployment behaves exactly as before and the ids in `profiles.json` are inert. With `STORY_RANKER_PROFILES` set to a comma-separated id list, only those profiles are active: each id must exist in `profiles.json`, the list must have no duplicates, and `STORY_RANKER_DEFAULT_PROFILE` (default: the active profile matching the legacy backend variables) must name an active id. Initial profiles: `mistral-hosted` (LiteLLM aliases from the environment, hosted, calibration `provisional`) and `qwen-local` (Ollama `qwen3-embedding:0.6b` with the frozen digest + the local Qwen reranker, local, calibration `calibrated` on the R3C holdout, P@10 90 %, P@20 60 %). Both start with the current thresholds (2.125 / 10 / 0.2, near-dup cosine 0.92).

Recalibrating a profile is an operator action, never part of a PR: `python -m services.story_ranker.calibrate_profile --profile <id> [--labels r3c_pairs.json] [--write]` re-ranks the labeled set (default: the golden pairs in `eval_reranker.py`) with the profile's own backends, prints P@k and suggested thresholds and, with `--write`, stores the calibration block in `profiles.json`. Run against a hosted provider only deliberately: every pair is a paid call.

## Runtime

The service listens on port `8787` and exposes:

- `GET /healthz`: liveness plus the model provenance receipt, built once at startup and not on every call.
- `POST /v1/rank`: authenticated ranking.
- `GET /v1/profiles`: the server-approved similarity profiles.
- `POST /v1/near-duplicates`: raw title-embedding cosine pairs for feed triage (72 h window).
- `POST /v1/affinity`: per-candidate max title-embedding cosine to the caller's history titles
  (prominence phase 2b; titles only, candidates ≤ 200 with required positive `id`, history ≤ 100
  with an `id` that is either ABSENT (id-less row, never excluded) or a positive integer — an
  explicit `"id": null` is rejected with `ID_INVALID`, like `true`/`1.0`; title ≤ 300 chars).
- `POST /v1/same-story`: for up to 500 entry ids, the stories of other sources close enough to be the same news,
  from the index below. It runs no model.
- `POST /v1/triage-review`: LLM confirmation of uncertain triage marks, titles only.

`POST /v1/rank` is CPU-heavy, so it is gated like the reading-signals sidecar. The caller must send its own Miniflux API key (`X-Miniflux-API-Key`) and the Miniflux server (`X-NewsFlux-Miniflux-Server`); the service validates them with Miniflux through `services/article_intel_auth`, requires an allowed web `Origin`, and treats the request as HTTPS only when it comes from a trusted proxy IP that sent `X-Forwarded-Proto: https`. Required environment:

- `NEWSFLUX_AI_MINIFLUX_BASE_URL`: the HTTPS Miniflux API base.
- `NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS` (optional): bases the same Miniflux had before it moved, still accepted from clients.
- `NEWSFLUX_AI_ALLOWED_WEB_ORIGINS`: the exact NewsFlux web origin(s).
- `STORY_RANKER_TRUSTED_PROXY_IPS`: the reverse proxy IP(s) allowed to vouch for HTTPS.

Limits: bodies over 256 KiB or without `Content-Length` are refused before authentication; each socket read times out after 15 s; one request ranks at a time, at most `STORY_RANKER_MAX_WAITING` (default 2) wait for up to `STORY_RANKER_QUEUE_WAIT_SECONDS` (default 20), and one account holds at most one place. `/v1/near-duplicates` and `/v1/affinity` only compare title vectors: they have a queue of their own (8 wait, 4 per account) and do not need the ranking's place. Titles whose vectors are not in memory are computed by one request at a time, a ranking's included. Everything else gets `429` with `Retry-After` (`STORY_RANKER_RETRY_AFTER_SECONDS`, default 10) instead of holding a connection. The image runs as the non-root user `10001` and has a `HEALTHCHECK` on `/healthz`.

`POST /v1/rank` accepts at most 200 entries containing only:

- `id`
- `feed_id`
- `published_at`
- `title`

The response contains only ranked entry pairs and model provenance. It deliberately contains no `SAME`, cluster, merge, or story-identity decision.

With the `ollama` backend `OLLAMA_BASE_URL` must point to the approved Ollama runtime; with `litellm`, see [Embedding backend](#embedding-backend). No database or persistent volume is used by this service.

The Caddy frontend route accepts only `POST /api/story-candidates/v1/rank` with an `X-Miniflux-API-Key` header and a body of at most 256 KB, refuses the rest of the prefix with `403`, and proxies to `{$STORY_RANKER_UPSTREAM}`; the default upstream is `story-ranker:8787`. In production (the pilot Caddyfile, `ops/deploy/article-intel-pilot/Caddyfile`) the route also requires the trusted TLS edge (`remote_ip {$NEWSFLUX_PILOT_TRUSTED_PROXY_IP}` and `X-Forwarded-Proto: https`) and forwards `X-Forwarded-Proto: https`, like the Summary API and reading-signals routes; without that the sidecar would see plain HTTP from Caddy and refuse every request. If the sidecar is unavailable, Home fails open and keeps its existing projection.

The frontend runtime is disabled by default. A deployment must explicitly build NewsFlux with `VITE_STORY_CANDIDATE_RANKING=1` (Dockerfile build argument, set by the release script as `READER_STORY_RANKING`) after the sidecar has passed its deployment gates. The flag is read through `storyCandidateRankingEndpoint` in `src/utils/story-candidate-api.js`; the release script reads that helper back from the served bundle, so a bundle without it (every build before this flag existed) reads as off.

## Feed triage LLM review (`POST /v1/triage-review`)

`/v1/triage-review` asks the triage LLM alias (`STORY_RANKER_TRIAGE_LLM_MODEL`, default `homebrain-qwen-m4`) to confirm or clear the client's _uncertain_ triage marks, in batches of at most 20 titles (`TRIAGE_REVIEW_BATCH_SIZE`, at most 40 items per request), with concurrency 1, a 30 s timeout, temperature 0 and a JSON response format. Only titles ever go to the gateway — the request whitelist is `id`/`feed_id`/`kind`/`title`/`pair_title`, and `dup_pair` items carry a deterministic `pair:<min entry id>:<max entry id>` id so one entry in two pairs cannot collide. **Each `title` and `pair_title` is capped at 300 code points** (`TRIAGE_REVIEW_TITLE_MAX_CHARS`, counted like Python's `len`): longer input is rejected with `400` (`{"error": "invalid_items", "detail": "title_too_long"}` or `"pair_title_too_long"` — the client truncates on a word boundary in code points before sending, see `truncateTitleForReview` in `src/utils/feed-triage/review.js`, so a well-behaved client never trips the 400 and never splits an emoji's surrogate pair). A title carrying a lone surrogate (only possible via a JSON `\udXXX` escape) is rejected with `400` `lone_surrogate_title` / `lone_surrogate_pair_title`. The key comes from `STORY_RANKER_TRIAGE_LLM_API_KEY_FILE` (fallback `STORY_RANKER_LITELLM_API_KEY_FILE`), a file only, never logged. Verdicts are cached in an in-memory LRU keyed by sha256 of the kind plus the normalized titles; the cache stores verdict content only (never ids) and every hit is mapped back onto the current request's ids. The single-flight owner writes the cache **before** releasing its in-flight entry, under the same lock a later request uses to re-check the cache, so concurrent misses on one key can never produce a second gateway call.

**The enforced cost guarantee is local-only, at zero API cost.** The triage alias may run only when it is in the code-level local allowlist `TRIAGE_LOCAL_ALIASES` (`homebrain-qwen-m4`, in `triage_review.py`) — the owner's local model on their own Ollama, at $0. The configured allowlist `STORY_RANKER_TRIAGE_LLM_LOCAL_ALIASES` (comma-separated, default `homebrain-qwen-m4`) is intersected with `TRIAGE_LOCAL_ALIASES`, so config can narrow it but never widen it. Any other alias — hosted or not, whatever the environment says — is refused with HTTP 200 `{available: false, reason_code: "HOSTED_NOT_ALLOWED", ...}` (never a 500) and never reaches the gateway. There is deliberately no hosted path and no token accounting: a monthly token cap cannot guarantee a ceiling (the cap was checked before a call and the usage charged after it, so one call could blow past it, and a response with invalid JSON was never counted at all), so the hosted opt-in was removed rather than fixed.

Around that guarantee, the queueing bound is explicit and provable:

- **Single-flight per cache key**: concurrent requests with the same cache miss share one upstream LLM call. The owner caches the verdict before releasing the flight entry (no gap, under one lock), so the shared call happens exactly once; on failure — including a `cache.put()` that raises — nothing is cached, the flight entry is still popped and the waiters are still released (a `finally`), and the next request retries.
- **Bounded queue**: at most 1 call in flight and at most 1 waiting. A request beyond that is answered immediately with HTTP 200 `{available: false, reason_code: "BUSY", verdicts: [], persistent_state: false}` (never a 500, never queued); a waiter parked on a shared flight waits at most the gateway timeout + 5 s and then answers `BUSY` too. The client keeps its L1–L3 marks either way.
- **Daily cap**: `STORY_RANKER_TRIAGE_LLM_MAX_CALLS_PER_DAY` (default 300, in memory, reset at UTC midnight) bounds the upstream calls per day. When it is exceeded the endpoint answers HTTP 200 `{available: false, reason_code: "DAILY_CAP", ...}`. Cache hits are free and never spend the cap.

**Worst-case ESTIMATE (not a guarantee — the guarantee above is the local-only allowlist, $0)** — every figure derives from the code via `triage_review_worst_case_budget()` in `triage_review.py` (unit-tested in `tests/test_triage_review.py`): one call per cache miss is a full batch of 20 items; the worst-case item is a `dup_pair` (2 titles); every title is at most 300 chars (the 400 cap above); ≈ 4 chars/token; the completion is capped at the `max_tokens` the reviewer sends (`64 × 20 + 256`); the prompt adds the 715-char system prompt plus the per-item JSON overhead, which is MEASURED on the real worst-case prompt (`_user_prompt` of 20 `dup_pair` items with 300-char titles) at 20.5 tokens per item — a tokenizer-level measurement of that same prompt lands at 3 589 input tokens per call, against 3 499 for the old rounded 16-token overhead, so the estimate now includes the actual JSON overhead.

| Quantity                             | Value          | Derivation                                                                                                                         |
| ------------------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Upstream calls per day (cap)         | 300            | `STORY_RANKER_TRIAGE_LLM_MAX_CALLS_PER_DAY` default                                                                                |
| Items per call                       | 20             | `TRIAGE_REVIEW_BATCH_SIZE`                                                                                                         |
| Titles per item, worst case          | 2              | `dup_pair` items                                                                                                                   |
| Characters per title, cap            | 300            | `TRIAGE_REVIEW_TITLE_MAX_CHARS` (code points, like the server's `len`); longer input is a 400                                      |
| Input tokens per call (estimate)     | 3 589          | system prompt (≈ 179 tokens) + 20 × (2 × 75 title tokens + 20.5 measured JSON overhead)                                            |
| Output tokens per call, cap          | 1 536          | `64 × 20 + 256` `max_tokens`                                                                                                       |
| Input tokens per day (estimate)      | 1 076 700      | 300 × 3 589                                                                                                                        |
| Output tokens per day                | 460 800        | 300 × 1 536                                                                                                                        |
| **Tokens per day (estimate)**        | **1 537 500**  | sum                                                                                                                                |
| Input tokens per month (estimate)    | 32 301 000     | 30 × input/day                                                                                                                     |
| Output tokens per month              | 13 824 000     | 30 × output/day                                                                                                                    |
| **Tokens per month (estimate)**      | **46 125 000** | ≈ 4 chars/token                                                                                                                    |
| USD/month, local `homebrain-qwen-m4` | **$0.00**      | the only allowed alias: local model on the owner's own Ollama, zero API cost; every other alias is refused before any gateway call |

**Verdict: the triage LLM layer is local-only at zero API cost.** The default (and only) alias `homebrain-qwen-m4` runs on the owner's own Ollama for $0.00; any other alias is refused with `HOSTED_NOT_ALLOWED` before any gateway call, whatever the environment says — there is no hosted opt-in to set. The table above is only an estimate of the local model's worst-case token volume at the default daily call cap. Set `STORY_RANKER_TRIAGE_LLM_MAX_CALLS_PER_DAY` lower to shrink it linearly (each call removed saves ≈ 5 125 tokens/day).

Fail-soft, never a 500: no key file / no gateway → `{available: false, reason_code}`; a non-local alias → `HOSTED_NOT_ALLOWED`; a gateway failure mid-way → the verdicts obtained so far plus a `reason_code`; a batch whose reply is not strict JSON → no verdict for those items; a lone surrogate in a title → `400 {"error": "invalid_items", "detail": "lone_surrogate_title"/"lone_surrogate_pair_title"}` (titles are counted in code points on both sides, so an emoji never trips the 300-char cap and is never split by the client's truncation).

## Operating it (OMV host, root)

`ops/deploy/story-ranker/deploy.sh` is the owner-run path; it builds the image from an approved commit and runs one container, `newsflux-story-ranker`, with the network alias `story-ranker` on the private network the Reader Caddy shares with the Summary API, plus the egress network used for Miniflux key checks (and, if different, the network from which Ollama is reachable). It has no volume and a read-only root filesystem, runs as `10001:10001` with all capabilities dropped, and is limited to `STORY_RANKER_CPUS` (default `2`), `STORY_RANKER_MEMORY` (default `4g`, no swap) and `STORY_RANKER_PIDS` (default `256`); override them per host. The local reranker uses one thread per whole CPU of `STORY_RANKER_CPUS`, and needs the `4g`: about 3.2 GB at its peak in float32. `STORY_RANKER_RERANKER_DTYPE` and `STORY_RANKER_RERANKER_THREADS` override how it runs; the preflight refuses an invalid value (`RERANKER_DTYPE_INVALID`, `RERANKER_THREADS_INVALID`) and less than `4g` for the local reranker in float32 (`RERANKER_MEMORY_BELOW_4G`) and the receipt records them as `RERANKER_RUNTIME`. The only trusted proxy is the Reader's fixed IP on the private network. It never changes Miniflux, its database, NPM, WallHop or the NewsFlux containers.

| Command     | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preflight` | Read-only. Validates inputs and networks, reads the Reader's fixed IP, prints free memory, CPUs and load against the limits and the embedding headroom with `RECOMMENDED_BACKEND=ollama\|litellm` and its reasons. With `STORY_RANKER_PROFILES` set, the ids are validated against `profiles.json` first (`ops/deploy/story-ranker/profiles_preflight.py`: unknown or duplicate ids, or a default outside the active set, block with a `CODE=` line before anything changes), and every backend the active profiles need is checked. Then checks the chosen backend: Ollama's `/api/tags` from the Ollama network (one disposable `--rm` probe from the running Reader image) with `qwen3-embedding:0.6b` at the frozen digest, and/or LiteLLM from the egress network (one disposable `--rm` probe from the running Summary API image, the key file mounted read-only): reachable, the alias listed for the key, one embedding of dimension 1024. Ends `PREFLIGHT=PASS` or `PREFLIGHT=BLOCKED` with `CODE=`. |
| `apply`     | Runs the preflight and refuses unless it passes; builds from `APPROVED_SHA` (must be on `main`; the build downloads torch and the reranker, so it needs registry and Hugging Face access and takes a while; with `STORY_RANKER_PROFILES` the ids are re-validated against the exact `profiles.json` being built), replaces the sidecar — wired to every backend the active profiles need (the Ollama network and/or the egress network with the LiteLLM key file mounted read-only) — waits for health, verifies the backends from inside the sidecar (each active profile's embedder and reranker) and that the Reader reaches `story-ranker:8787`. Writes a receipt.                                                                                                                                                                                                                                                                                                                                        |
| `rollback`  | Recreates the sidecar from the image that ran before this apply, or removes it when there was none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `status`    | State, health, image, revision and limits.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**A failed apply undoes itself.** Once `apply` has replaced the container, any failure brings the former version back (`AUTO_ROLLBACK=PASS`) and `apply` still ends in failure. That includes the checks it makes from the sidecar after health (models, Miniflux, the Reader), so a deploy while one of them is off is undone too. The last 200 log lines of the failed container stay in `<release dir>/failed-container.log`. The version that was already running is never removed (`AUTO_ROLLBACK=NOT_POSSIBLE`), a change in the protected containers is left for a person, and `AUTO_ROLLBACK=0` keeps the failed container. `/healthz` speaks only of the sidecar, never of Ollama, LiteLLM or Miniflux: keep it so, because a failed health check undoes the deploy.

**Headroom.** Running the embedding model on the server's Ollama needs, beyond the ranker's own limits: `MemAvailable - STORY_RANKER_MEMORY - 1 GiB` (the embedding model) of at least 1 GiB for everything else, a 5-minute load at most 0.7 × CPUs and a 1-minute load at most the CPU count, the 5-minute load plus `STORY_RANKER_CPUS` plus one CPU for the embedding within the CPU count, and less than max(256 MiB, 10 % of swap) of swap in use. The preflight prints `HOST_MEM_AFTER_RANKER_AND_EMBEDDING_MB`, `HOST_LOAD_1_5`, `HOST_SWAP_USED_MB`, `RECOMMENDED_BACKEND` and `RECOMMENDED_BACKEND_REASONS` (`HEADROOM_OK`, or for example `LOAD5_3.10_ABOVE_2.80`). With `STORY_RANKER_EMBEDDING_BACKEND=ollama` on a host without headroom it stops with `CODE=SERVER_HEADROOM_LOW_USE_LITELLM`; with `litellm` the recommendation is informational. The thresholds are in `services/story_ranker/gateway.py` (`decide_backend`).

If the host's Ollama is unknown, `preflight` is how to find out: `OLLAMA_UNREACHABLE` (nothing answers from that network; set `STORY_RANKER_OLLAMA_NETWORK` or `OLLAMA_BASE_URL`), `OLLAMA_MODEL_MISSING_PULL_qwen3-embedding:0.6b` (run `ollama pull qwen3-embedding:0.6b` on the Ollama host), `OLLAMA_MODEL_DIGEST_MISMATCH` (a different build of the model; the service refuses it), `INSUFFICIENT_FREE_MEMORY` or `CPUS_EXCEED_HOST` (lower the limits or free the host). Ollama itself also needs memory for the embedding model; it is not counted in these limits.

LiteLLM codes: `LITELLM_BASE_URL_INVALID`, `LITELLM_PEER_INVALID`, `LITELLM_MODEL_ALIAS_INVALID`, `LITELLM_KEY_FILE_MISSING`, `LITELLM_KEY_FILE_OWNER_MUST_BE_10001`, `LITELLM_KEY_FILE_PERMISSIONS_TOO_OPEN`, `PROBE_IMAGE_NOT_FOUND_SET_STORY_RANKER_PROBE_IMAGE` (no single running `summary-api` container; set `STORY_RANKER_PROBE_IMAGE` to an image with `python3`), `LITELLM_UNREACHABLE`, `LITELLM_KEY_REJECTED`, `LITELLM_MODEL_ALIAS_NOT_LISTED`, `LITELLM_EMBEDDING_FAILED`, `LITELLM_EMBEDDING_DIMENSION_<n>_NOT_1024`. After `apply` the same check runs inside the sidecar (`LITELLM_NOT_VERIFIED_FROM_SIDECAR` / `OLLAMA_NOT_VERIFIED_FROM_SIDECAR`).

### LiteLLM backend: owner steps (once)

1. On the Mac Mini: `ollama pull qwen3-embedding:0.6b`.
2. In LiteLLM, register that model as an **embedding** model under an alias, for example `newsflux-story-embedding` with `litellm_params.model: ollama/qwen3-embedding:0.6b`, `api_base` the Mac Mini's Ollama URL, and `model_info.mode: embedding`.
3. Create a LiteLLM virtual key whose `models` list is **only** that alias (no chat models, no budget needed for a local model); optionally limit rpm. Do not reuse the Summary API's key.
4. On the server, write the key to a file only the sidecar user can read, for example `install -o 10001 -g 10001 -m 0400 /dev/stdin /root/newsflux-secrets/story-ranker-litellm.key` and paste the key, then Ctrl-D. Never put the key in an environment variable or on a command line.
5. Run the preflight with `STORY_RANKER_EMBEDDING_BACKEND=litellm`, `STORY_RANKER_LITELLM_BASE_URL=https://<gateway host>`, `STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=npm` (as the Summary API uses), `STORY_RANKER_EMBEDDING_MODEL_ALIAS=<alias>`, `STORY_RANKER_LITELLM_KEY_FILE=<that file>` and the egress network the Summary API uses to reach the gateway.

### Deploy order

1. **Sidecar.** `deploy.sh preflight`, then `APPROVED_SHA=<sha> deploy.sh apply`, then `deploy.sh status` shows `HEALTH=healthy`.
2. **Caddy route.** `ai-functional-release.sh prepare` and `update-caddy` with the same `APPROVED_SHA` (only if the live Caddyfile is older than this route; `update-caddy` reports `ALREADY_APPLIED` otherwise).
3. **Reader.** `READER_SET_STORY_RANKING=1 ai-functional-release.sh reader`. The release refuses to build a ranking Reader unless the live Caddyfile has the `@storyRank` route and the sidecar answers `/healthz` from inside the Reader (`STORY_RANKER_ROUTE_MISSING_RUN_UPDATE_CADDY`, `STORY_RANKER_NOT_READY`), and later Reader releases reproduce the flag from the live bundle.

### Rollback order

1. **Reader first**, to stop the requests: `ai-functional-release.sh rollback-reader` for the release that enabled it, or a new Reader release with `READER_SET_STORY_RANKING=0`.
2. **Sidecar:** `APPROVED_SHA=<the applied sha> deploy.sh rollback`.
3. **Caddy**, only if wanted: `ai-functional-release.sh rollback-caddy` restores the previous Caddyfile byte for byte (the route is harmless without the sidecar: Home fails open).

Rolling back the sidecar alone is safe too: the client fails open and Home keeps its projection. A rollback recreates the previous image with this release's settings; after a switch between backends, an image from before the LiteLLM backend ignores the LiteLLM settings and its ranking fails until it is applied again (Home fails open).

To undo only the local reranker's float32 runtime, `deploy.sh rollback` is enough: the previous image ignores its settings. To keep the image and go back to the old format, apply again with `STORY_RANKER_RERANKER_DTYPE=bfloat16 STORY_RANKER_RERANKER_THREADS=1`.

## How Home uses the ranking

With ranking built in (`READER_STORY_RANKING=1`) and the "Group stories" setting on, Home's Recent section groups the entries the ranker pairs as one story into one row with the existing "+N more" list (`src/utils/story-identity/ranker-score-provider.js`, clustered by the conservative P3 engine in the story worker). A ranked pair is used only when both entries are on Home, from different feeds and at most 24 h apart, the local headline matcher has no "never link" veto for them (opposite outcomes, a negation in one only, swapped winner and loser, different names, numbers or qualifiers; `headlineConflict` in `src/utils/story-headline-match.js`), and:

- its score (mean of the A->B and B->A logits) is at least `STORY_RANKER_MIN_SCORE` = 2.125: the R3C rank-50 boundary (1.875-1.9375, where precision was 30 %) plus the largest CPU/MPS score difference (0.1875);
- and either the headlines share local evidence (similarity at least `STORY_RANKER_LOCAL_FLOOR` = 0.2), or the pair is in the ranker's top `STORY_RANKER_UNSUPPORTED_MAX_RANK` = 10 (R3C P@10 90 %), which is how paraphrases and other languages group.

Every entry a story row hides is listed under it. No answer, a `429`, an error or a contract mismatch gives no pairs, and Recent stays as it was.

## Tests

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s services/story_ranker/tests -p 'test_*.py' -v
```

`tests/test_deploy_script.py` runs `deploy.sh` against a fake `docker` and a local git origin.

## Research boundary

R3C validated this component as a candidate ranker, not an auto-merge rule. Corpus-wide recall was not measured. The Reader's use above was authorized by the owner as a separate stage; it keeps the sidecar's answer a ranking and puts the decision, with the local vetoes, in the Reader. The thresholds come from the R3C holdout only; a labelled set of ranker scores from this deployment would be needed to tune them further.

### Local reranking and request lifetime

The Qwen reranker that runs in this container (the `qwen-local` profile) aims at all 250 pairs, and time is its limit:

- The closest pairs go first, both directions together. When `STORY_RANKER_MAX_COMPUTE_SECONDS` ends, the answer ranks
  the pairs scored so far, with `"partial": true`, and the log says `/v1/rank PARTIAL pairs=<n>`.
- Scored pairs stay cached, so the next request goes on from there, and a later one pays only for new headlines. The Reader
  does not ask again because an answer is partial: it does when its headlines or the profile change, or on a reload.
  [Ranking ahead of time](#ranking-ahead-of-time) is what finishes the rest.
- The instruction at the start of every prompt (86 of about 137 tokens) is computed once, not once per pair.

Two settings, passed on by `deploy.sh`, change how it runs; an invalid value is an error, never a guess.

| Setting                         | Default                                                | Meaning                                                                                           |
| ------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `STORY_RANKER_RERANKER_DTYPE`   | `float32`                                              | `bfloat16` is the checkpoint's own format; use it only on a CPU with `avx512_bf16` or `amx_bf16`. |
| `STORY_RANKER_RERANKER_THREADS` | `1`; with `deploy.sh`, the whole CPUs of the limit (2) | CPU threads, 1 to 64. More threads than the container's CPUs only make it slower.                 |

Measured on 2026-12-24 on the production host (Ryzen 5 7430U, AVX2 only), with the pinned packages and this code,
outside Docker, at the lowest priority and next to the host's normal load. One pair costs two inferences (A→B, B→A).

| How it runs                                                | Per inference |
| ---------------------------------------------------------- | ------------- |
| bfloat16, 1 thread (before)                                | 11.8 s        |
| float32, 2 threads                                         | 1.2 to 1.3 s  |
| float32, 2 threads, shared instruction computed once (now) | 0.45 s        |

| Consecutive requests, with a limit of 120 s | Time      | Pairs in the answer |
| ------------------------------------------- | --------- | ------------------- |
| First, model load included                  | 123 s     | 124                 |
| Second                                      | 110 s     | 250                 |
| Third                                       | under 1 s | 250                 |

That is about 15 s to load the model and 0.9 s per pair. With the default limit of 75 s it gives about 69 pairs in the
first answer and 86 more in each one after it (calculated, not measured).

The title embedding on Ollama was not measured. It counts against the limit, so it leaves less time for pairs.

- **Memory:** about 3.2 GB of its own at the peak (weights 2.4 GB); the highest resident size was 3.74 GiB, while
  loading, part of it file pages the kernel can reclaim. The preflight refuses less than `4g`.
- **Order:** the same request gave bit-identical scores on this host, also across 1, 2 and 4 threads (torch does not promise it). Scoring a pair next to other
  pairs moves its score by up to 0.00006, so only pairs that close to each other could swap between different requests.
- **What a partial answer misses:** in the R3C holdout the 69 closest pairs hold 9 of the top 10 and 33 of the 44 pairs
  above 2.125 (120 pairs: 9 and 39; 155 pairs: 10 and 43). Ranks count only the scored pairs, so the Reader's top 10 may
  let in a pair from just below it: rank 11 with 69 pairs, rank 15 with 40.
- **Calibration in float32:** the thresholds stay as they are. Against the stored R3C reference (250 pairs,
  bfloat16-era scores), the top 10 and the top 50 hold the same pairs, Spearman is 0.9998 and no mean score moves more
  than 0.19. One pair sitting exactly on 2.125 falls below it (44 pairs instead of 45), and ranks 19 and 21, one 1/32
  step apart, trade places. So the top 20 matches in 19 of 20, one short of the 100 % that Policy C of
  `docs/STORY01_LINUX_CPU_RUNTIME_CONTRACT.md` asks for; the Reader uses only the top 10 and the 2.125 cut. On the 60
  golden pairs P@10 is 100 % and P@20 is 95 %; the 8 pairs closest to the cut get the same decision in both formats.
  Computing the instruction once changes no rank. `profiles.json` was not recalibrated.

Each Qwen reranker keeps an in-memory LRU of directional pair scores.
`STORY_RANKER_RERANK_CACHE_SIZE` defaults to 20000 pairs (0 disables caching).
`STORY_RANKER_RERANK_CACHE_TTL_SECONDS` defaults to 21600 (6 hours from the last use).
Entries contain a SHA-256 digest of the model, revision and ordered titles, a score
and expiry metadata. Completed batches survive cancellation. Restarting clears them.
The vectors of the last 4000 titles are kept the same way, so Ollama and LiteLLM embed only new titles.

`STORY_RANKER_MAX_COMPUTE_SECONDS` defaults to 75 for POST /v1/rank, the wait for the
inference slot included, because Nginx Proxy Manager closes a request that has sent nothing for 90 s (its default
`proxy_read_timeout`). When it ends, the local reranker answers with the pairs it has (above); with none, and for a hosted
reranker, the answer is HTTP 503 with `{"error":"ranking_timeout"}` and `Retry-After`. Checks occur before each
Qwen batch, or between the two directions of a hosted reranker; a ranking that finishes is always answered. A missing or malformed value means 75. Ongoing inference can overrun the deadline. A detected
plain-socket disconnect stops work without a response. TLS sockets skip this probe.

### Ranking ahead of time

With `STORY_RANKER_MINIFLUX_KEY_FILE` given to `deploy.sh`, the sidecar does not wait for the app to open. A thread
(`background.py`) asks Miniflux for the unread list Home asks for, with that key, and ranks it: the first page of 100
headlines, then all 200 a request may have. The answer is dropped. What stays is in the two caches above, so a request
from the app finds its pairs scored, and only new headlines cost anything.

It reads the list every minute and ranks it when it changed, or after 10 minutes. Miniflux fetches the feeds in rounds, an
hour apart by default, so the headlines arrive together: a first page that changed again goes before the longer list.

- **The app goes first.** The work starts only while no request holds or waits for the inference slot. When one arrives, it
  stops after the running batch (8 inferences) and tries again 15 seconds later. Near-duplicates and affinity requests do
  not use that slot: they run beside it.
- **Short answers.** After 15 seconds, a request is answered as soon as 125 pairs, half of the 250, have their scores, with
  `"partial": true` if others are missing. With fewer (after a restart, or for a list that was not prepared) it goes on, for
  75 seconds at most, as without this work. On a list nobody prepared, 75 seconds give fewer than 125. A partial answer, or a reader who left,
  starts the next turn at once.
- **Only on this host.** It runs only when the default profile uses Ollama and the local Qwen reranker. With a hosted or
  remote default the log says `background ranking OFF`, and no model is called without a reader asking.
- **One account.** The list is the one of the key's account. Other accounts are ranked when they ask, as before.
- **The key** is mounted read-only at `/run/secrets/story-ranker-miniflux-key` and read again at every turn. It is used only
  for that `GET /v1/entries`, never logged. The Web Push key file fits (same owner and mode). A container keeps the file it
  was created with, so after replacing the file, apply again.

### Same story in other sources

After the Home list, the same thread keeps an index (`same_story.py`) of the last 7 days of that account, read and unread,
at most 6,000 entries: id, feed, date, title, title vector and links. It lives in memory only and is built again after a
restart. Nothing is written to Miniflux.

- **What it reads.** `GET /v1/me`, then `GET /v1/entries` by pages of 100; each minute only entries newer than the last id
  seen, and the whole week again every 6 hours, which drops deleted entries and compares changed titles again.
- **What it compares.** Titles of different feeds, at most 72 hours apart, with a cosine of at least 0.65: the 40 closest of
  each new entry go to the reranker, both directions, and a score of at least 2.0 is kept. A pair is scored once.
- **Who goes first.** A reader's request, then the Home list, then this. It works in small steps (32 titles, or 8 pairs) and
  looks at the Home list again every minute, also while the index is being built. A failure of one does not stop the other;
  the log says `background index FAILED <reason>` and the next try comes in 10 minutes.
- **What it answers.** `{"ids": [1, 2]}` gives
  `{"available", "complete", "stories": {"<id>": {"feed_id", "published_at", "title", "near", "others": [{"id", "feed_id", "published_at", "title", "score", "cosine", "near"}]}}, "pending", "persistent_state": false}`.
  `stories` has only the ids with a link, 20 others at most. A caller may ask about entries it never loaded (the whole
  source it marked as read), so each story says its own feed and date too. Links are direct: A–B and B–C do not make A–C. `near` is how
  many entries of other feeds have a cosine of at least 0.75 with that title: on a subject that dozens of headlines repeat,
  a high score says little; it is counted for every entry before the first score. `pending` are ids not compared yet, `complete` says that none is left. The caller decides what
  counts as the same story.
- **What came after a story.** `{"follow": [1]}` at the same address (1 to 10 ids) gives
  `{"available", "complete", "stories": {"<id>": {"chapters": [{"id", "feed_id", "published_at", "title"}]}}, "persistent_state": false}`:
  the later pieces of each story, oldest first, the newest 50. No model runs and nothing is kept: the answer is worked out
  from the week as it stands (`follow.py`; about 0.1 s for 6,000 real titles). A piece joins when it has a link of at least 3.0 to
  one gathered before it, or, in any feed, when it shares two rare words with the first title (a word that at most 1 title in
  150 has, or 5 in a small week) and a cosine of at least 0.55. Copies of the same news are in it too. A story whose first
  piece left the week is absent from `stories`. Measured on two sets judged by hand (15 stories
  each, some in both), in weeks of 700 to 4,300 real headlines: 199 of 287 later pieces found, 5 wrong. What it misses most is
  a wide subject whose first title has one name only; titles without spaces between words join by their links alone.
- **Whose.** Only the key's account gets an answer; another one gets `{"available": false, "reason_code": "OTHER_ACCOUNT"}`.
  Without the key file, or with a default profile that is not local, the code is `INDEX_OFF`; until the first turn after a
  start has read the account, `INDEX_STARTING`.
- **Cost.** About 19 MB for 4,000 entries. In 2,570 real headlines of 12 days, 7,768 pairs passed the cosine floor: about
  630 a day, two inferences each. The first build therefore takes hours of idle CPU, newest stories first.

The log has one line per ranked list: `background ranking READY entries=<n> seconds=<n>`, or `background ranking FAILED <reason>`
(for example `MINIFLUX_HTTP_401`), after which the next turn comes in 10 minutes. The preflight checks the file
(`MINIFLUX_KEY_FILE_PATH_INVALID`, `MINIFLUX_KEY_FILE_MISSING`, `MINIFLUX_KEY_FILE_OWNER_MUST_BE_10001`, `MINIFLUX_KEY_FILE_PERMISSIONS_TOO_OPEN`), and `apply`
reads the list once from inside the sidecar (`BACKGROUND_FROM_SIDECAR=PASS`, or
`BACKGROUND_NOT_VERIFIED_FROM_SIDECAR_<reason>`). To turn it off, apply again without the variable.
