# Dynamic AI model catalog (Track A)

The Summary API no longer limits the catalog to the two hard-coded models (`s5-free`,
`mistral-small`). The catalog is built from three independent inputs. None of them grants anything
on its own.

| Input                    | Owner                                      | What it decides                                                                                                                                         |
| ------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model policy             | Operator (`NEWSFLUX_AI_MODEL_POLICY_JSON`) | Which gateway aliases may be used for article summaries, their catalog ID, label, declared price, and whether paid use and article transfer are allowed |
| Read-only discovery      | Summary API, virtual key                   | Which aliases the key may call (`GET /v1/models`), their mode, limits and the price the gateway charges (`GET /model/info`)                             |
| Global switches / budget | Operator (existing variables)              | Inference on/off, external transfer, paid inference, ledger, rate and token limits                                                                      |

**Discovery is not authorization.** A model is `AVAILABLE` only when all of these hold:

1. **Approved:** the model is listed in the policy.
2. **Discovered:** the virtual key can call it.
3. **Compatible:** the gateway reports `mode: chat` and the policy says `compatible_for_summary: true`.
4. **Price verified:** the gateway publishes exactly the operator-declared input and output price.
5. **Authorized:** both the global and per-model flags allow it, which includes paid use for a paid model.
6. **Configured:** the gateway, key, budget, limits and ledger are all valid.

## States shown in Settings

| `status`                      | Typical `unavailable_reason`                                                                                                                   | Meaning                                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `AVAILABLE`                   | —                                                                                                                                              | Selectable                                                                                                   |
| `DISABLED`                    | `INFERENCE_DISABLED`, `EXTERNAL_TRANSFER_NOT_AUTHORIZED`, `TRANSFER_NOT_AUTHORIZED`, `NOT_CONFIGURED`, `RUNTIME_UNAVAILABLE`, `POLICY_INVALID` | Switched off or misconfigured                                                                                |
| `UNVERIFIED`                  | `DISCOVERY_DISABLED`, `GATEWAY_UNAVAILABLE`, `COMPATIBILITY_UNVERIFIED`, `PRICE_NOT_VERIFIED`, `PRICE_MISMATCH`                                | Not enough evidence; never a presumed price or capability                                                    |
| `NOT_DISCOVERED`              | `NOT_DISCOVERED`                                                                                                                               | Approved, but the gateway no longer offers it. It is not replaced.                                           |
| `OPERATOR_APPROVAL_REQUIRED`  | `OPERATOR_APPROVAL_REQUIRED`                                                                                                                   | Discovered with the key but not in the policy. Listed under an opaque ID `gw-<12 hex>` and never selectable. |
| `PAID_AUTHORIZATION_REQUIRED` | `PAID_NOT_AUTHORIZED`                                                                                                                          | Paid, and paid use is not authorized (globally or per model)                                                 |
| `UNSUPPORTED`                 | `NOT_COMPATIBLE`                                                                                                                               | Not a chat model, or the operator marked it unsuitable                                                       |

Each model also carries `checks` (`discovered`, `compatible`, `operator_approved`,
`pricing_verified`, `paid_authorized`, `transfer_authorized`). `null` means unknown.

## Policy format

```json
{
  "version": 1,
  "models": [
    {
      "id": "s5-free",
      "alias": "newsflux-s5-free",
      "label": "S5",
      "provider": "LiteLLM",
      "compatible_for_summary": true,
      "input_usd_per_million": "0",
      "output_usd_per_million": "0",
      "paid_authorized": false,
      "transfer_authorized": true,
      "max_output_tokens": 2048
    }
  ]
}
```

**Validation rules:**

- IDs match `^[a-z0-9][a-z0-9._-]{0,63}$`.
- Aliases are gateway model names.
- Prices are decimal strings in USD per million tokens.
- At most 32 models; IDs and aliases must be unique.
- Unknown keys are rejected.
- `provider` is a **display label only**. It never decides anything.
- Optional `provider_identity` (for example `"mistral"` or `"openai@api.example.net"`): the provider
  identity the operator expects the gateway to report for this alias (see
  [Provider identity](#provider-identity-sec-249-02)). If the gateway reports another identity, the
  model can still be used as a primary, but it is never used as a fallback (`PROVIDER_UNVERIFIED`).

**Fail-closed behavior:** an invalid policy disables every model (`POLICY_INVALID`). It never falls
back to the legacy pair.

**Legacy mode:** if `NEWSFLUX_AI_MODEL_POLICY_JSON` is absent, the two legacy IDs are synthesized
from the existing `NEWSFLUX_AI_LITELLM_S5_FREE_*` / `NEWSFLUX_AI_LITELLM_MISTRAL_SMALL_*`
variables with their exact previous semantics. Stored user choices (`s5-free`, `mistral-small`,
`auto`) keep working.

**Adding or removing a model** is a gateway and policy change, never a code change:

- **Adding:** approve the alias in the policy.
- **Removing:** take it off the gateway or the policy. The catalog reports `NOT_DISCOVERED` or drops it.
- **Saved user choices:** a choice that becomes unavailable stays saved and produces a clear error.
  It is never swapped for another model.

## Discovery

| Variable                                  | Default                                   | Notes                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEWSFLUX_AI_MODEL_DISCOVERY_ENABLED`     | `false`                                   | When `false`, no gateway call is made and every model is `UNVERIFIED / DISCOVERY_DISABLED`                                                                                                                                                                                                                                                                                                                            |
| `NEWSFLUX_AI_MODEL_DISCOVERY_TTL_SECONDS` | `300`                                     | Cache lifetime (max 3600). A failed discovery is retried after at most 30 s                                                                                                                                                                                                                                                                                                                                           |
| `NEWSFLUX_AI_DEFAULT_MODEL_ID`            | legacy `NEWSFLUX_AI_LITELLM_MODEL_CHOICE` | Advertised only if that model is `AVAILABLE`                                                                                                                                                                                                                                                                                                                                                                          |
| `NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID`   | none                                      | Key authority only. Backup of the default for "Automatic", advertised only if it is `AVAILABLE`, is another model and both providers are verified. May be a list separated by commas, best first: the first one that meets this is advertised, so a model that leaves the gateway gives its place to the next. The Reader names it in Settings and sends it as the fallback; the server revalidates it at the attempt |

How discovery requests are made:

- **Routes and method:** only `GET /v1/models` and `GET /model/info`, both inside `llm_api_routes`.
  The virtual key's `allowed_routes` are not widened. A real LiteLLM confirmed both return 200 for
  a key restricted to `["llm_api_routes"]` (`rehearse-s5-key-gate.sh`).
- **Connection:** HTTPS gateway only; no redirects; no retries; 5 s timeout; 1 MiB response cap.
  Responses are strictly parsed, and a malformed listing fails closed (`GATEWAY_UNAVAILABLE`).
- **Run-time revalidation:** the catalog is rebuilt from the cached discovery for each catalog
  request and each summary request.
- **Data exposure:** only whitelisted fields are kept. The browser never receives the gateway URL,
  the key, `litellm_params` or provider endpoints.

`enable-s5` now also sets `NEWSFLUX_AI_MODEL_DISCOVERY_ENABLED=true`. Without discovery, S5 would
stay `UNVERIFIED` because its price could not be checked against the gateway.

## Separate gates (not changed here)

- **`MODEL_SCOPE_EXPANSION`:** the live virtual key is meant to list only the S5 alias, and
  `s5_preflight` enforces `KEY_SCOPE_GATE = exactly [S5 alias]`. Offering more models needs two
  things:
  1. An operator change to the key's `models` list (never its routes) in LiteLLM.
  2. A matching preflight change that requires `key models ⊆ approved policy aliases`.

  Neither is done automatically.

- **Paid models:** require `NEWSFLUX_AI_ALLOW_PAID_INFERENCE=true` plus per-model
  `paid_authorized: true`, and a separate authorization.
- **Primary/fallback selection:** Track B.

## Rollback

Unset `NEWSFLUX_AI_MODEL_POLICY_JSON` to return to legacy mode. Set
`NEWSFLUX_AI_MODEL_DISCOVERY_ENABLED=false` to make no gateway calls; every model then becomes
unavailable. Both are configuration-only changes applied with the governed `release.py` override.

## Primary and fallback (Track B, request/response v3)

The user picks a **primary** model and an optional **fallback** in Settings → AI & summaries → Article
intelligence. The fallback is off by default and must be a different model. Preferences stay
where the existing Reader settings already live (this browser's local settings, identifiers only);
no new server-side or Miniflux state is created. Miniflux remains the source of truth for feeds,
categories, read and starred.

- Without a fallback, the Reader keeps using the unchanged v2 contract, which never falls back.
- With a fallback, it sends v3: `primary_model_id`, `fallback_model_id`, `fallback_consent`
  (`paid`, `cross_provider`), and the profile.
- The on-tap tasks (v4: Essentials briefing, translation) take the same pair as optional fields, when the
  catalog says `task_fallback: true`. The policy below is the same code for summaries and tasks. In a long
  translation, once the fallback answered one part, the Reader asks it first for the next ones, with the
  primary behind it, so a primary that is down is not waited for at every part. "Continue" and "Try again"
  start with the primary again, and a paid fallback is never asked first.

### Policy (server-enforced)

1. **One primary attempt, then at most one fallback attempt.** There is no third attempt, and
   gateway retries and gateway fallbacks are disabled per request (`num_retries: 0`,
   `disable_fallbacks: true`, `x-litellm-num-retries: 0`).
2. **Transient failures only.** The fallback runs only after the primary failed with
   `TIMEOUT`, `RATE_LIMITED` (HTTP 429) or `UPSTREAM_UNAVAILABLE` (HTTP 500/502/503/504). A provider
   that refuses the gateway's account counts as `UPSTREAM_UNAVAILABLE`, because it processed nothing:
   402 (no credit or active plan), and 401 when the gateway's text says the provider refused its key.
3. **No fallback for anything else.** The reader's or NewsFlux's own authentication (a 401 about the
   NewsFlux key itself), authorization, budget/rate refusal, policy, invalid or ungrounded output, stale session or content, cancellation and deadline
   never trigger a fallback.
4. **Revalidated at the moment of the attempt:**
   - **Model:** the fallback must be `AVAILABLE` in the current catalog (approved, discovered,
     priced, authorized).
   - **Paid:** **every** paid fallback needs `fallback_consent.paid`, whatever the primary costs
     (free→paid and paid→paid alike; SEC-249-01). The global paid gate, the model's
     `paid_authorized`, verified prices and the budget still apply on top.
   - **Provider:** both models need a verified provider identity, the same one they had when the
     request started. A fallback whose identity differs from the primary's needs
     `fallback_consent.cross_provider` (SEC-249-02).
   - **Session and content:** the same user must still be authorized for the same entry, with
     the same content fingerprint. Otherwise the request ends with 401 or `STALE_SNAPSHOT`.
5. **Same budget ledger.** Both attempts reserve in the one budget ledger, which enforces the
   monthly budget, rate and token limits. A timeout keeps its worst-case reservation
   (`uncertain`), and nothing is deleted to free budget.
6. **Checked twice.** Model, price, consent and provider identity are checked before the session
   revalidation and again right after it, immediately before the fallback call. Each check reads
   one consistent catalog state.
7. **Time split.** With a fallback configured, the primary gets 65 % of the summary timeout and
   the fallback the remainder (at least 1 s, otherwise `DEADLINE`).

### Provider identity (SEC-249-02)

The cross-provider decision never uses the operator's `provider` label. It uses an identity built
only from the gateway's own `/model/info` inventory, which the NewsFlux virtual key can already
read (`llm_api_routes`; no key change):

- `model_info.litellm_provider`: the LiteLLM provider adapter, for example `mistral`;
- it must agree with the `litellm_params.model` prefix when there is one (`mistral/...`);
- the `litellm_params.api_base` host is added when the deployment exposes it, for example
  `openai@api.example.net`. Two endpoints of the same dialect are two providers.

**Fails closed** (`PROVIDER_UNVERIFIED`; no fallback call and no reservation, even with consent) when:

- `litellm_provider` is missing or malformed;
- the model prefix contradicts it;
- `api_base` is malformed;
- a generic dialect has no visible endpoint (OpenAI-compatible, vLLM, Ollama, ...). The real
  upstream behind it is unknown.
- the deployments of one alias disagree (mixed providers, or load balancing across providers);
- the policy's `provider_identity` differs from the gateway's;
- discovery is off or unavailable;
- either model's identity changed between the start of the request and the attempt (drift).

The identity is internal. It is not in the catalog document, the response or the logs.

**Known limit:** identity granularity is what the gateway states. A deployment that hides its
endpoint behind a provider-specific adapter (for example a proxied `mistral` with no visible
`api_base`) is trusted at the adapter level. Settings still shows the cross-provider checkbox by
display label. When two labels are equal but the verified identities differ, the user cannot
consent, so that fallback stays blocked (safe default). Give different providers different labels.

### Provenance (response v3)

| Field                                                         | Meaning                                                                                                                                                                    |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requested_model_id`, `primary_model_id`, `fallback_model_id` | Exactly what was requested                                                                                                                                                 |
| `effective_model_id` / `effective_model_alias`                | Catalog ID / gateway alias that produced the result (`null` if none)                                                                                                       |
| `fallback_used`, `fallback_reason`                            | Whether the fallback produced the result; the primary's transient failure class                                                                                            |
| `fallback_outcome`                                            | `NOT_NEEDED`, `NOT_CONFIGURED`, `NOT_ELIGIBLE`, `NOT_AVAILABLE`, `PAID_NOT_CONSENTED`, `CROSS_PROVIDER_NOT_CONSENTED`, `PROVIDER_UNVERIFIED`, `DEADLINE`, `USED`, `FAILED` |
| `attempts`                                                    | 0–2                                                                                                                                                                        |
| `pricing_class`                                               | `free` / `paid` of the effective model                                                                                                                                     |

**Why the account could not answer.** When the main model's account is the reason, the response also
carries the header `X-NewsFlux-Account-Failure`: `NO_CREDIT` (402) or `KEY_REFUSED` (401 from the
provider). It is a header because v2 to v4 are closed documents: an installed app refuses a document
with a value it does not know, and would lose a good answer. An older page ignores the header; a newer
page without it says what it said before. The Reader then says that trying again will not help and
offers another model, or, when the fallback answered, names the reason. For that same reason a request
without an answer does not carry it when the fallback ran out of time or failed for a reason of its
own: the next try may reach it. The service log names the account in every case.

The Reader cross-checks every field against its own request. It rejects responses where:

- the effective model is not the primary or the fallback;
- `fallback_used` is set but `attempts` is not 2;
- the requested IDs differ from what was sent;
- the content origin is not the original Miniflux text.

The result shows a plain sentence when the fallback answered, and why, or why it was not used.
Nothing about prompts, article text or keys is recorded.

### LiteLLM native fallbacks: not used

LiteLLM can fall back between model groups on the gateway. We do not use that for article
summaries, because the gateway cannot enforce NewsFlux's per-request rules:

- the user's choice and explicit paid / cross-provider consent;
- one shared budget ledger with conservative accounting;
- "transient failures only, at most one extra attempt";
- revalidation of the session and content before the second call.

Failover therefore stays explicit in the Summary API, and gateway fallbacks and retries are
disabled per request.

The legacy env-driven S5 → Mistral fallback (`NEWSFLUX_AI_ENABLE_S5_MISTRAL_FALLBACK`, v1
endpoint only) is unchanged and stays off by default.

## D1 successor mode: LiteLLM key and cost authority (default off)

Contract: `docs/ops/NEWSFLUX_D1_LITELLM_AUTHORITY_CONTRACT.md` (#273). Implemented and tested in the summary service: `NEWSFLUX_AI_MODEL_AUTHORITY="litellm_key"` (`services/article_intel_summary/catalog.py`, `KEY_AUTHORITY`).

| Variable                                             | Meaning                                                                                                                                                              |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEWSFLUX_AI_MODEL_AUTHORITY=litellm_key`            | the virtual key's own model listing is the catalog; no NewsFlux allowlist, no admin approval or policy writes (`MODEL_AUTHORITY_IS_LITELLM_KEY`), no prices anywhere |
| `NEWSFLUX_AI_LITELLM_COST_AUTHORITY`                 | `gateway_budget_enforced` or `explicit_unlimited`; anything else is unknown                                                                                          |
| `NEWSFLUX_AI_LITELLM_COST_AUTHORITY_EVIDENCE_FILE`   | `/run/newsflux-d1/evidence.json`: evidence (schema v3) from one root capture on the OMV, bind-mounted **read-only**, root 0644                                       |
| `NEWSFLUX_AI_LITELLM_COST_AUTHORITY_EVIDENCE_SHA256` | the evidence digest recorded in the private ledger at capture time; no pin or another digest is `UNPROVEN`                                                           |

The catalog holds at most 32 models. When the key lists more, the default comes first, then the chat
models, then the rest.

### Cost-authority evidence (D1-R7-01)

The declaration alone proves nothing. One root invocation on the OMV (`ops/deploy/release-governance/d1_capture.py`,
own authorization; see `docs/ops/NEWSFLUX_D1_CAPTURE.md`) produces the evidence; the catalog (every build) and the
release preflight judge it with the same code (`services/article_intel_summary/d1_evidence.py`):

| Binding                           | How                                                                                                                                                                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key                               | the admitted auditor (57c536f, sha256 pinned) reads the Summary key fingerprint, matches it in the LiteLLM DB and, with `--private-prestate`, writes that same fingerprint into a root-only prestate whose sha256 it prints in its own receipt; no later `docker exec` |
| Time                              | the auditor's read time inside the hashed prestate, inside the capture window recorded by the same process; file mtime is never used                                                                                                                                   |
| Receipt / exit                    | the auditor's stdout kept whole and judged by the verbatim admitted contract (`d1_receipt_contract.py`, sha256 checked), including exit-code coherence; exit code stored and must be 0                                                                                 |
| Summary / gateway                 | identity lines (ID, image, start, restarts, state, compose labels) read before and after, byte-identical; LiteLLM image ID and repo digest pinned                                                                                                                      |
| Policy                            | budget facts plus the non-financial gates from the same receipt: key identity and validity, explicit model scope, LLM routes only, not a management key, JWT auth off, no indirection, no object permissions, no fallback rules, callbacks within the allowed set      |
| External witness                  | the evidence sha256, recorded in the private ledger and pinned in the deployment config; re-dating or rebuilding changes the digest                                                                                                                                    |
| Owner (`explicit_unlimited` only) | embedded decision with digest and a key-bound, expiring marker; byte-identical to the file at the pinned commit on the private ledger's main line (checked with git at capture and in `d1-preflight`)                                                                  |
| File / mount                      | root-owned, not group/other-writable, `O_NOFOLLOW`, checked on the descriptor; in the container on a read-only mount (`/proc/self/mountinfo`)                                                                                                                          |

Classifications: `GATEWAY_ENFORCEMENT_EVIDENCE` only for a key-level budget on a LiteLLM image whose enforcement was
proven in the lab with a positive control (`rehearse-d1-budget-enforcement.sh`, production pin litellm-database
1.110.0, config `95017a67…`: over-budget refused before routing, under-budget admitted and routed to a local mock);
`EXPLICIT_UNLIMITED_AUTHORIZED`. A budget from a budget table or on another image is `GATEWAY_POLICY_OBSERVED_ONLY`.
Everything else is `COST_AUTHORITY_UNPROVEN`.

Validity: the release preflight requires a capture at most 7 days old (auditor's read time). The running service
has no age limit: admitted evidence stays valid while it is pinned and bound to the key in use (owner decision
2026-11-21; a runtime window switched every model off on its own one week after the capture). A key changed after
the capture is `KEY_MISMATCH` at once. A policy change on the same key (budget removed or raised, routes widened) is
not visible until the next capture, so any LiteLLM edit of the key requires a new capture and a release. A revoked key fails discovery and authentication, so nothing is offered; there is no faster revocation
signal. Root on the OMV is the operational authority; the ledger record of the digest is the external witness.

### Release transition (D1-R7-02)

`ai-functional-release.sh` is mode-aware and the mode is explicit (`RELEASE_MODE=legacy` by default):

- **legacy**: unchanged (`s5-preflight` with zero price, NewsFlux budget and attestation, then the legacy override).
- **d1**: `d1-preflight` writes the D1 override (key authority, cost authority, pinned evidence, inference, discovery,
  external transfer only with `D1_EXTERNAL_TRANSFER_CONSENT=GRANTED`, NewsFlux budget and prices blanked), plans it with
  the read-only evidence mount declared (`release.py plan --mount-added`), and runs the D1 preflight in a one-off
  container of that **target configuration** (`release.py candidate-run`). The running service is not touched.
  `NOT_APPLICABLE` in the current container is never an admission. `enable-s5` then promotes and re-checks live,
  rolling back on failure; `disable-s5` restores the exact dark configuration (same Compose config hash).
- The D1 preflight checks: flags, no duplicated cost control, evidence (pin, file, mount, key, freshness,
  non-financial gates), the real catalog (at least one available model, GET-only discovery) and live callbacks.

Rehearsed end to end in a disposable lab (`rehearse-d1-transition.sh`): dark baseline, capture with the real auditor,
target preflight, activation, catalog, one synthetic canary through LiteLLM to a local mock, rollback, dark baseline.

### Local-only consent in key mode

Local-only consent (`NEWSFLUX_AI_ALLOW_LOCAL_ARTICLE_PROCESSING`, PR #260) admits nothing in key mode (fail-closed):
the alias, the provider string or a price is not identity, and the key's view does not show fallbacks, callbacks or
indirect routes. Proposal for a verifiable local route proof: `docs/ops/NEWSFLUX_LOCAL_CONSENT_ROUTE_PROOF.md`.

Rollback: `disable-s5` (D1 mode) restores the dark configuration exactly; removing `NEWSFLUX_AI_MODEL_AUTHORITY` returns
to the operator-policy contract; turning inference or external transfer off stops everything. All are
configuration-only.
