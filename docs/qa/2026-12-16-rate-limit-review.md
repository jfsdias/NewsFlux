# Rate-limit review: PR 445

The in-memory limiters in Discover and Reading Signals previously evicted active buckets when their shared identity table filled. An unauthenticated client could churn arbitrary keys, including after its IP limit was exhausted, and remove another identity's limit before it refilled.

The limiters now reject new identities with a retry interval when the table is full, retain active buckets, and avoid consuming key buckets after an IP refusal. Clock sampling and table operations occur under the same lock. Tests cover saturation, concurrent admission, recovery after idle expiry, and the HTTP refusal path.

This bounds memory and protects existing buckets, but a sustained cardinality flood can temporarily deny admission to new identities. Both IP and key identities currently share the same capacity, and state is local to a process and is reset on restart. The actual client IP observed through the production proxy chain remains unverified; do not infer per-client isolation from the unit tests.

An isolated test of the pilot Caddyfile with Caddy 2.11.7 confirms that different incoming `X-Forwarded-For` values both reach Discover as the immediate proxy address. If production has the same topology and configuration, clients share an IP bucket. The deployed NPM configuration and headers remain unverified. Do not trust arbitrary forwarded headers: any correction requires a validated edge which replaces client-supplied addresses, narrowly scoped Caddy proxy trust, and a separate sidecar trust boundary for forwarded IPs versus HTTPS assertions. Keep promotion gated on this verification.

## Correction (fail-closed by default, per-client buckets only after edge verification)

`ops/deploy/article-intel-pilot/Caddyfile` now declares, in the `servers :2000` global block:

- `trusted_proxies static {$NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES:192.0.0.9}` — the default `192.0.0.9` is TEST-NET-1 and can never be a real peer, so an unset variable means "trust no one". The socket peer (the TLS edge) is then the only client address Caddy knows.
- `trusted_proxies_strict` — with Caddy 2.11, strict parsing takes the **rightmost** `X-Forwarded-For` hop that is not itself a trusted proxy. Without strict, Caddy takes the **leftmost** entry, which is client-controlled when the edge appends (`$proxy_add_x_forwarded_for`) and would be spoofable. Strict fails closed: if every hop is trusted, the socket peer is used.

Each sidecar route (`@storyRank`, `@discoverHeadlines`, `@readingSignals`) now does `header_up X-Forwarded-For {client_ip}`, which **replaces** (never appends) the forwarded header, so the sidecar receives exactly one address validated by Caddy. The `remote_ip {$NEWSFLUX_PILOT_TRUSTED_PROXY_IP}` matchers still pin the **socket peer**, so an untrusted client cannot reach the sidecar routes even by claiming the edge's address in `X-Forwarded-For`. `X-Forwarded-Proto` remains asserted by Caddy itself (`header_up X-Forwarded-Proto https`), and the sidecars keep their own trust boundary (`*_TRUSTED_PROXY_IPS` = the Caddy container IP only).

`ops/deploy/article-intel-pilot/compose.yaml` passes `NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES` through with the same `192.0.0.9` default. `tests/aux/pilot-e2e/test-caddy-route.mjs` (Caddy 2.11.7, the CI-pinned version) now runs the Caddyfile in both modes: default mode forwards only the socket peer for any claimed `X-Forwarded-For` (no spoofing, shared bucket); trusted mode forwards the rightmost untrusted hop (`203.0.113.9, 198.51.100.7` → `198.51.100.7`) and still 403s an untrusted peer claiming the edge address.

**Remaining operator verification before enabling per-client buckets:** confirm that the active NPM proxy host for the NewsFlux vhosts sets `X-Forwarded-For` with `$proxy_add_x_forwarded_for` (append) or `$remote_addr` (replace) — never a raw pass-through of the client-supplied header — then set `NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES` to the NPM container IP. With append + strict parsing, the rightmost hop is the true client and left-side spoofing is ignored; with replace, the single entry is the true client. A read-only root inspection command for this is recorded in the PR description/review ledger. Until then the deployed default keeps all clients in one shared bucket: no spoofing, but one abusive client can exhaust the collective IP limit (the per-API-key bucket still bounds each authenticated user).

Tracking: `2026-12-16 / NEWSFLUX / AUDIT-PR445-REVIEW`. This change is a candidate in PR #445 and has not been deployed.
