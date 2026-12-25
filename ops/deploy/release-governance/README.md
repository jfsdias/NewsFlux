# Summary release evidence and transition rehearsal

The offline validator below is **not a deployment tool**; the executable tool is `release.py` (see the last section). It validates an operator-supplied offline snapshot and exercises an in-memory transition model. It does not authenticate the evidence, inspect Docker, acquire a cross-process lock, verify image revision labels, validate volume sources/permissions or network ACLs, or prove rollback against a real Compose runtime. Those gates remain blocked. In particular, existence of a rollback file is not proof it can be executed.

An evidence bundle contains a manifest JSON, a separately collected `docker compose config --format json` document, and a protected-container identity map. Never publish the effective configuration: it can contain secrets. An operator may validate a private bundle locally with:

```sh
python3 ops/deploy/release-governance/governance.py /private/manifest.json /private/effective.json /private/identities.json
```

The validator checks the approved SHA shape, immutable image IDs, exact ordered list and hashes of at least two Compose files, disabled inference and external transfer, no published Summary port, expected Summary network names and mount targets, the rollback file's existence and expected hash, and equality of supplied protected identities. These checks do not authenticate input or check live state. Full, verified Compose file ordering is operator-provided; no current release path or number of layers is hardcoded.

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ops/deploy/release-governance -p 'test*.py'
```

The tests simulate promotion and idempotent rollback in memory and in a disposable file, including drift rejection and concurrent cooperative writers sharing a file lock. They do not run Docker, touch real articles, or prove concurrency protection for real deployments. Before a future executable release tool is authorized, add authenticated live inspection, revision label and previous-image checks, file/volume permission and ACL verification, a durable manifest binding rollback files and configuration, cross-process locking and concurrent-change checks, service-scoped execution, and an isolated Docker Compose promotion/rollback rehearsal. Reconcile the resulting rollback with the actual production runtime separately before any intervention.

A separate CI-only Docker rehearsal builds two synthetic images, promotes and restores only the synthetic Summary container, checks the unchanged synthetic Reader container, rejects stale guards, and repeats rollback. It does not run the production release tool (which does not exist), validate the current OMV state, or test host-wide concurrency against non-cooperating writers.

## Executable release tool (`release.py`)

`release.py` is the governed release mechanism for the real runtime. It never runs a generic `docker compose up`:
the only mutation it performs is `docker compose ... up -d --no-deps --no-build --pull never <service>` for one
(project, service) pair listed in `policy.json` (Miniflux, its database and NPM are rejected in code).

```sh
# 1. Read-only evidence (no secrets: environment values are never read or printed)
sudo python3 ops/deploy/release-governance/release.py inspect --project newsflux
# 2. Durable, hashed manifest for an exact image ID whose OCI revision label equals the approved SHA
sudo python3 ops/deploy/release-governance/release.py plan --project newsflux --service summary-api \
  --candidate-image sha256:<64-hex> --approved-sha <40-hex> \
  --protected newsflux --protected miniflux --protected miniflux-db \
  --release-dir /dockerdata/compose/newsflux/.releases/<release-id>
# 3. Promote (auto-rollback on health failure) / 4. Roll back (idempotent, refuses foreign state)
sudo python3 ops/deploy/release-governance/release.py promote --manifest <release-dir>/manifest.json
sudo python3 ops/deploy/release-governance/release.py rollback --manifest <release-dir>/manifest.json
```

- **Compose sequence**: taken from the running container's `com.docker.compose.project.config_files` label, in
  order, and hashed into the manifest. Nothing about R12F-06 (or any release path) is hard-coded. Compose records
  every `-f` file, so after a release the live sequence is "approved base + one release-owned override"; the tool
  accepts that only when the override is byte-identical to what the manifest generates. Recreating the service
  without that last override would silently revert the image — keep it, exactly as with R12F-06.
- **Override-chain compaction (candidate sequence only)**: every release used to append one more
  `candidate.override.json` to the label list, which therefore grew forever and had to be kept on disk forever
  (`sha256_file` hashes the whole list). `plan` now builds the CANDIDATE sequence from `candidate_base` instead of the
  full current list. A base file is dropped only when it is not the first file, parses as a JSON object, has only
  `services` and `x-*` top-level keys, `services` holds exactly the released service, and that service sets nothing
  but `image` and (optionally) `pull_policy: never`: the appended candidate override sets exactly those keys for the
  same service, so such a file cannot affect the merged result. YAML, unparsable files, other services and anything
  touching environment/volumes/networks (e.g. the D1 policy override) are always kept. Before recording the compacted
  list, `plan` proves it at runtime: the target service section of `docker compose config --format json` must be
  identical for (full base + extras + candidate override) and (compacted base + extras + candidate override); the
  output stays in memory and the candidate override used as proof input is a temporary file removed afterwards. Any
  mismatch or unreadable output falls back to the full base. `plan --no-compact` disables it, and `plan` prints
  `COMPACTED=<dropped>/<total>` (and journals `plan_created`) without ever showing file contents.
  `compose_files` stays the full current list with hashes, so PREVIOUS and rollback restore the exact full previous
  sequence, and every file in it is still hashed (`CONFIGURATION_DRIFT`) while that manifest is live. The benefit is
  that the _next_ release plans from the already-compacted live label list, so the chain stops growing and old
  release directories become prunable once the release that listed them is superseded. A manifest written before
  this change has no `candidate_base` and uses the full base exactly as before (an in-flight release rolls back
  unchanged). Tests: `test_compact_chain.py` (rule, proof, compatibility, state, rollback, second promotion) and a
  real-Compose second-promotion test in `test_release_docker.py`.
- **Drift**: Compose/env file hashes, working directory, networks, mounts, published ports and the identity
  (container ID, image ID, config hash) of every `--protected` container are checked before and after.
- **A release that is already live is never undone by a refused re-run.** Promoting the same manifest again is
  `ALREADY_APPLIED` when nothing moved. When a check refuses before the service is touched (for example
  `PROTECTED_SERVICE_DRIFT` because a later release replaced the Summary service, or `CONFIGURATION_DRIFT`) and the
  candidate image is the one running and ready, `promote` journals `promote_blocked` and returns that code: no
  forensic capture, no return to the previous image. Ready is the rule of a promotion (healthcheck `healthy` when
  one exists, three consecutive readiness probes when one is defined, never neither) within 15 seconds. The
  automatic rollback is kept for a failure after the change started, and for a candidate that is up but not ready
  (an earlier `promote` died half-way).
  A manifest is planned once per release directory, so to release the Reader again after another service changed,
  use a new approved SHA (a new release directory) and do not repeat the Reader steps of the old one.
  Tests: `test_promote_already_live.py`.
- **Concurrency**: a host-wide non-blocking `flock` (`/run/lock/newsflux-release.lock`); a second operation fails
  with `CONCURRENT_RELEASE_BLOCKED`.
- **Journal**: `<release-dir>/journal.jsonl` (append-only, fsync'd) plus the read-only `manifest.json`.

`test_release_docker.py` exercises the real tool against a disposable Compose project (`RELEASE_DOCKER_TESTS=1`):
exact-image promotion, forced health failure with automatic restoration, configuration drift, concurrency,
protected-service drift, revision mismatch, unauthorized service, manifest tampering, idempotent rollback and refusal
when the live state no longer matches the release. It never touches a production host. The earlier offline validator
(`governance.py`) is kept for evidence bundles.

## Closeout changes (state model, readiness, exact restoration)

- **State = image ID + recorded Compose sequence.** `CANDIDATE` is `base + approved extra overrides +
candidate.override.json` with the candidate image; `PREVIOUS` is the previous image with the base
  sequence (or base + `rollback.override.json`). Anything else is `FOREIGN` and is never touched.
- **Exact restoration.** At plan time the tool records whether the approved base sequence alone resolves
  to the current image. Rollback re-checks this at execution time (a moved tag never brings up another
  image) and, when true, re-applies the base sequence unchanged and requires the original Compose
  `config-hash` (`PREVIOUS_CONFIG_NOT_RESTORED` otherwise). The Summary API's seven Compose files,
  including the R12F-06 override, are therefore restored byte-for-byte as the live sequence.
- **Readiness.** A missing Docker healthcheck is never readiness. Services without one (the Reader)
  require `--ready-probe` (JSON argv run with `docker exec`, 3 consecutive successes); otherwise
  `READINESS_UNDEFINED` at plan time.
- **Configuration-only releases.** `--extra-override` (hash-pinned) supports policy changes with the same
  image, e.g. enabling S5; `--network-added` declares networks such an override adds. Undeclared network
  changes fail with `NETWORK_DRIFT` and roll back.

`ai-functional-release.sh summary-addresses` uses it when Miniflux, LiteLLM or the web origin moves to another host:
see [`docs/operations/2026-12-24-service-address-move.md`](../../../docs/operations/2026-12-24-service-address-move.md).
The same step sets the time each model call may take (`SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS`, 5 to 45) and the model
behind "Automatic" (`SUMMARY_SET_DEFAULT_MODEL_ID`, refused unless the service's key can use it for chat) with its
backup (`SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID`, tried once when that model is unavailable; empty for none). The backup
may be a list of up to five, separated by commas, best first: the Summary uses the first one that can be used, so a free
model that is withdrawn gives its place to the next. All of them must pass the checks when the list is set, and the one
that does not is named. A new
default is refused when a backup already running cannot back it up: name the new backup, or an empty one, with it. With
a backup, the default gets about two thirds of the request's time. To choose them,
`python -m services.article_intel_summary.compare_models <name prefix>...` inside the Summary container makes each of
the key's models summarize the same invented article.

`ai-functional-release.sh` separates `prepare` (creates the release dir and exact source) from
`preflight` (strictly read-only, proven by the rehearsal), checks the public catalog fail-closed
(exact status + Summary-API JSON error code through NPM → Caddy → Summary), proves Reader readiness with
an HTTP probe, and offers `s5-preflight` / `enable-s5` / `disable-s5`.

`rehearse-operator-script.sh` runs the operator procedure end to end in a disposable stack with the
production names (`newsflux`, `summary-api`, `miniflux`, `miniflux-db`), two Summary Compose layers, the
old pilot Caddyfile (`6970ee…`) and a TLS front standing in for NPM: 21 gates, including read-only
preflight, preserved layers, fail-closed catalog smoke before the Caddy route exists, exact
image/config-hash restoration, Caddy restoration, idempotent rollback and automatic rollback of a Reader
that does not serve the app.
