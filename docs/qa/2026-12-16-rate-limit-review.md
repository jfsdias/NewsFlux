# Rate-limit review: PR 445

The in-memory limiters in Discover and Reading Signals previously evicted active buckets when their shared identity table filled. An unauthenticated client could churn arbitrary keys, including after its IP limit was exhausted, and remove another identity's limit before it refilled.

The limiters now reject new identities with a retry interval when the table is full, retain active buckets, and avoid consuming key buckets after an IP refusal. Clock sampling and table operations occur under the same lock. Tests cover saturation, concurrent admission, recovery after idle expiry, and the HTTP refusal path.

This bounds memory and protects existing buckets, but a sustained cardinality flood can temporarily deny admission to new identities. Both IP and key identities currently share the same capacity, and state is local to a process and is reset on restart. The actual client IP observed through the production proxy chain remains unverified; do not infer per-client isolation from the unit tests.

An isolated test of the pilot Caddyfile with Caddy 2.11.7 confirms that different incoming `X-Forwarded-For` values both reach Discover as the immediate proxy address. If production has the same topology and configuration, clients share an IP bucket. The deployed NPM configuration and headers remain unverified. Do not trust arbitrary forwarded headers: any correction requires a validated edge which replaces client-supplied addresses, narrowly scoped Caddy proxy trust, and a separate sidecar trust boundary for forwarded IPs versus HTTPS assertions. Keep promotion gated on this verification.

Tracking: `2026-12-16 / NEWSFLUX / AUDIT-PR445-REVIEW`. This change is a candidate in PR #445 and has not been deployed.
