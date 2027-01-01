#!/usr/bin/env bash
# NewsFlux AI functional release — single operator procedure for the OMV host.
#
#   export APPROVED_SHA=<40-hex commit on main>
#   sudo -E bash ai-functional-release.sh prepare          # creates the release dir + exact source (no Docker change)
#   sudo -E bash ai-functional-release.sh preflight        # strictly read-only: writes nothing, changes nothing
#   sudo -E bash ai-functional-release.sh build            # exact-SHA images, revision labels verified
#   sudo -E bash ai-functional-release.sh promote-summary  # new Summary image, inference still disabled
#   sudo -E bash ai-functional-release.sh update-caddy     # Caddyfile -> this SHA (closed prior-state list, backup, in-place, validated, rollback)
#   sudo -E bash ai-functional-release.sh promote-reader   # new Reader image, readiness proven by HTTP probe
#   sudo -E bash ai-functional-release.sh smoke            # fail-closed production checks + receipt
#
# Reader-only release (frontend change only; Summary, Caddy and protected services stay identical):
#   sudo -E bash ai-functional-release.sh reader           # prepare, preflight-reader, build-reader,
#                                                          # promote-reader-only, smoke-reader; stops at the first failed gate
#   steps: preflight-reader (read-only) | build-reader (live build flags reproduced and verified)
#          | promote-reader-only | smoke-reader | rollback-reader
#   Owner-approved flag change (otherwise every flag is copied from the live Reader):
#   READER_SET_AI_ENABLED=0|1  READER_SET_WALLHOP_EXTERNAL_OPEN=|true  READER_SET_STORY_RANKING=0|1
#   READER_SET_DISCOVER=0|1
#   (set = change, unset = keep live). Story ranking on needs the story-ranker sidecar healthy and the
#   pilot Caddyfile story route live first (ops/deploy/story-ranker/deploy.sh apply, then update-caddy).
#   Discover on likewise needs the discover sidecar and the pilot discover route (ops/deploy/discover/deploy.sh).
#   sudo -E bash ai-functional-release.sh bundle-flags <bundle.js   # read-only: flags of a minified bundle
#   sudo -E bash ai-functional-release.sh s5-attestation-path   # prints $RELEASE_DIR/s5-key-attestation.json
#   sudo python3 s5_key_audit.py ... --out "$(sudo -E bash ai-functional-release.sh s5-attestation-path)"
#   sudo -E bash ai-functional-release.sh s5-preflight     # read-only LiteLLM key/model/price/budget/logging gates
#   sudo -E bash ai-functional-release.sh enable-s5        # only after s5-preflight PASS (re-run internally)
#
# Addresses of the running Summary (Miniflux, LiteLLM or the web origin moved to another host). Configuration only:
# the image stays. Set only what changes; the first web origin is the one the public checks use.
#   export SUMMARY_SET_MINIFLUX_BASE_URL=https://<host>  SUMMARY_SET_LITELLM_BASE_URL=https://<host> \
#          SUMMARY_SET_ALLOWED_WEB_ORIGINS=https://<new host>[,https://<former host>] \
#          SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS=[https://<former host>]   # empty = no longer accepted
#   The same steps change how the Summary uses the gateway's models:
#   export SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS=5..45   # for each model call
#          SUMMARY_SET_DEFAULT_MODEL_ID=gw-<12 hex>      # "Automatic"; must be a chat model of the service's key
#          SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID=[gw-<12 hex>[,gw-<12 hex>...]]   # up to 5, best first: the first one
#                                                        # that can be used is tried once when that one is unavailable;
#                                                        # empty = none
#   sudo -E bash ai-functional-release.sh preflight-summary-addresses   # read-only: proves the new addresses answer
#   sudo -E bash ai-functional-release.sh summary-addresses             # same checks, change, re-check or roll back
#   sudo -E bash ai-functional-release.sh rollback-summary-addresses    # undoes the last summary-addresses
#
# D1 mode (LiteLLM governs models and cost; D1-R7-02). Explicit, never inferred:
#   export RELEASE_MODE=d1 D1_COST_AUTHORITY=gateway_budget_enforced|explicit_unlimited \
#          D1_EVIDENCE_FILE=/root/newsflux-d1.XXXXXXXX/evidence.json D1_EVIDENCE_SHA256=<64 hex, from the ledger> \
#          D1_EXTERNAL_TRANSFER_CONSENT=GRANTED   # the owner's external-transfer consent, recorded in the ledger
#   [D1_OWNER_LEDGER_REPO=<homeserver checkout>]   # required for explicit_unlimited
#   sudo -E bash ai-functional-release.sh d1-preflight     # plan + D1 preflight in the TARGET configuration (no change)
#   sudo -E bash ai-functional-release.sh enable-s5        # d1-preflight PASS -> promote -> live re-check
#   sudo -E bash ai-functional-release.sh disable-s5       # exact rollback to the dark configuration
#   sudo -E bash ai-functional-release.sh all              # prepare..smoke, stops at the first failed gate
#   rollbacks: disable-s5 | rollback-reader | rollback-caddy | rollback-summary
#
# Scope: only `summary-api` and the Reader service are recreated, via release.py (exact image ID,
# drift checks, host lock, readiness, automatic rollback). Miniflux, miniflux-db, NPM, LiteLLM and the
# content-fallback sidecar are never touched. Output is gate names, identifiers and hashes only.
set -Eeuo pipefail
umask 077
# No bytecode in the exact source checkout: a __pycache__ left by any python3 run makes require_source DIRTY_SOURCE.
export PYTHONDONTWRITEBYTECODE=1

: "${APPROVED_SHA:?APPROVED_SHA (40-hex commit on main) is required}"
[[ "$APPROVED_SHA" =~ ^[a-f0-9]{40}$ ]] || { echo "GATE=BLOCKED CODE=APPROVED_SHA_INVALID"; exit 1; }
PROJECT="${NEWSFLUX_PROJECT:-newsflux}"
SUMMARY_SERVICE="${NEWSFLUX_SUMMARY_SERVICE:-summary-api}"
READER_CONTAINER="${NEWSFLUX_READER_CONTAINER:-newsflux}"
read -r -a PROTECTED_NAMES <<<"${NEWSFLUX_PROTECTED_CONTAINERS:-miniflux miniflux-db}"
REPO_URL="${NEWSFLUX_REPO_URL:-https://github.com/jfsdias/NewsFlux.git}"
RELEASE_ROOT="${NEWSFLUX_RELEASE_ROOT:-/dockerdata/compose/newsflux/.releases}"
RELEASE_DIR="$RELEASE_ROOT/ai-functional-${APPROVED_SHA:0:12}"
SRC="$RELEASE_DIR/source"
LOCK="${NEWSFLUX_RELEASE_LOCK:-/run/lock/newsflux-release.lock}"
# Closed list of Reader Caddyfile states a release may migrate FROM (sha256 of the exact bytes). Not
# configurable from the environment: an unknown live state is drift and blocks. Extend only by review.
#   6970ee… pilot Caddyfile before Stage 1 (R12F-09 validated rollback state)
#   56d434b… Stage 1 Caddyfile (main 57f1c6a…d54eda2: summary + GET-only catalog route)
#   201d453… AI settings Caddyfile (c7e40fc5, #264: scoped admin routes; live through 193b3ae1)
#   5df9e39… reading-signals Caddyfile (44c03c88, NF-0903: sidecar route; before the security headers)
#   2b2a82f… security-headers Caddyfile (b961d7f9, #366: CSP + HSTS; live since 54c5459b)
#   9f1aba1… story-ranker Caddyfile (1058a721, #395: edge-owned HSTS + trusted story rank route)
#   555694f… discover Caddyfile (82d9e6c8: discover headlines route; main before #445)
#   31804ed… content-fallback Caddyfile (6e3fcf2b, #445; live through 223c53db, before the profiles route)
#   92f804e… profiles Caddyfile (7e5dd501, #457; live through 7d4a6413, before the feed triage routes)
#   48ac44b… feed-triage Caddyfile (7d4a6413, #456; live through 0f44e78d, before the frame-src and web push routes)
#   3281808… web-push Caddyfile (f7dff1bf, #470; live through 8c385dc3, before the affinity route)
#   a2054bc… affinity Caddyfile (f7bab82d, #491; main through 035b17aa, before the same-story route)
#   c9e0597… main Caddyfile (1e2809f2, origin/main today; live state before the choices routes of ADR 0006)
ACCEPTED_PRIOR_CADDY_SHAS=(
  6970ee2b48b3c2e904a3a7fb5460afcb2fcad6e3647b55b812b68a1c1fdc9108
  56d434b9c81e66d9e03a827be3bd42f48dd68636c83a0ea9baa70322f30f95d6
  201d453332bd2cbc82f645471a9386b6a39acb9c26a63f607df41f7539346371
  5df9e3948217e90af03b17244a6d713041c12d70703a0cf38ef13f7c36e9d9d7
  2b2a82fe899f155809de0ba7bb4f6c32fec99f9d795d21e447d9453a9f836bd6
  9f1aba16eec7c07413601aaa9824e05d26312508a77d3a45a194b84058b9b970
  555694f91846f33be0c04e9e0e2bee0add56e8400e517895da72977888efabb9
  31804ede15e6eed50606259f3019f8fd7098d7891e338706d74f8950bafd55a6
  92f804e2296458eea98f6645043c22d7bd9f95f3684d479666aed2b24aad9261
  48ac44b79c3fee0ee73cba1ed07e1810ca316ebcab33873c59c983d7122ba781
  3281808286a02447ede3c998bb9a33124e2a52f0ebd4ed377df8748e0c234cba
  a2054bca9dbddaa2aa80203107c2b9ea550a6413c2dc5308a569662307db6fb8
  c9e05976efb09872ad40ebaeaf4b739492c38bc6786ab47f9abe913e2eb73800
)
CADDY_STATE_DIR="$RELEASE_DIR/caddy"
# Test-only fault injection for the disposable rehearsals; ignored for the production release root.
REHEARSAL_FAULT="${NEWSFLUX_REHEARSAL_FAULT:-}"
[[ "$RELEASE_ROOT" == /dockerdata/compose/newsflux/.releases ]] && REHEARSAL_FAULT=""
READER_PORT="${NEWSFLUX_READER_PORT:-2000}"
# Reader build flags. WallHop recovery stays hidden until its sidecar route passes its own gates.
READER_BASE_PATH="${READER_BASE_PATH:-/}"
READER_AI_ENABLED="${READER_AI_ENABLED:-1}"
READER_RECOVERY_BASE_PATH="${READER_RECOVERY_BASE_PATH:-}"
# WallHop path A (user's browser opens the article on WallHop after a per-click consent). Off unless exactly "true".
READER_WALLHOP_EXTERNAL_OPEN="${READER_WALLHOP_EXTERNAL_OPEN:-}"
[[ -z "$READER_WALLHOP_EXTERNAL_OPEN" || "$READER_WALLHOP_EXTERNAL_OPEN" == true ]] || { echo "GATE=BLOCKED CODE=READER_WALLHOP_EXTERNAL_OPEN_INVALID"; exit 1; }
# Story candidate ranking on Home Recent (fail-open; needs the story-ranker sidecar). Off unless exactly "1".
READER_STORY_RANKING="${READER_STORY_RANKING:-}"
[[ -z "$READER_STORY_RANKING" || "$READER_STORY_RANKING" == 1 ]] || { echo "GATE=BLOCKED CODE=READER_STORY_RANKING_INVALID"; exit 1; }
# Discover headlines page (needs the discover sidecar; the page shows an error state without it). Off unless exactly "1".
READER_DISCOVER="${READER_DISCOVER:-}"
[[ -z "$READER_DISCOVER" || "$READER_DISCOVER" == 1 ]] || { echo "GATE=BLOCKED CODE=READER_DISCOVER_INVALID"; exit 1; }
# Reader-only release: explicit, owner-approved flag changes. Unset keeps the live value.
[[ -z "${READER_SET_AI_ENABLED+x}" || "$READER_SET_AI_ENABLED" =~ ^[01]$ ]] || { echo "GATE=BLOCKED CODE=READER_SET_AI_ENABLED_INVALID"; exit 1; }
[[ -z "${READER_SET_WALLHOP_EXTERNAL_OPEN+x}" || -z "$READER_SET_WALLHOP_EXTERNAL_OPEN" || "$READER_SET_WALLHOP_EXTERNAL_OPEN" == true ]] \
  || { echo "GATE=BLOCKED CODE=READER_SET_WALLHOP_EXTERNAL_OPEN_INVALID"; exit 1; }
[[ -z "${READER_SET_STORY_RANKING+x}" || "$READER_SET_STORY_RANKING" =~ ^[01]$ ]] || { echo "GATE=BLOCKED CODE=READER_SET_STORY_RANKING_INVALID"; exit 1; }
[[ -z "${READER_SET_DISCOVER+x}" || "$READER_SET_DISCOVER" =~ ^[01]$ ]] || { echo "GATE=BLOCKED CODE=READER_SET_DISCOVER_INVALID"; exit 1; }
PUBLIC_CURL_RESOLVE="${NEWSFLUX_PUBLIC_CURL_RESOLVE:-}" # optional "host:443:ip" when hairpin DNS is unavailable
PUBLIC_CURL_CACERT="${NEWSFLUX_PUBLIC_CURL_CACERT:-}"   # optional CA bundle (disposable rehearsal only)

gate() { printf '%s=%s\n' "$1" "$2"; }
die() { gate "$1" BLOCKED; echo "CODE=$2"; exit 1; }
# Release tooling lives under ops/deploy/ since 2026-11-26 and under deploy/ in older sources; operating on
# (or rolling back to) a release from before the move must keep working, so resolve against the checkout.
src_deploy() { if [[ -e "$SRC/ops/deploy/$1" ]]; then printf '%s\n' "$SRC/ops/deploy/$1"; else printf '%s\n' "$SRC/deploy/$1"; fi; }
release_tool() { python3 -B "$(src_deploy release-governance/release.py)" --policy "$(src_deploy release-governance/policy.json)" --lock "$LOCK" "$@"; }
summary_container() { docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$SUMMARY_SERVICE"; }
container_name() { docker inspect -f '{{.Name}}' "$1" | sed 's#^/##'; }
reader_service() { docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$READER_CONTAINER"; }
caddy_source() { docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}' "$READER_CONTAINER"; }
container_env() { docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n "s/^$2=//p" | head -1; }
image_id() { docker image inspect -f '{{.Id}}' "$1"; }
image_revision() { docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1"; }
protected_args() { local name; for name in "${PROTECTED_NAMES[@]}" "$@"; do printf -- '--protected\n%s\n' "$name"; done; }
READER_PROBE='["sh","-c","wget -qO- http://127.0.0.1:'"$READER_PORT"'/ | grep -q \"id=.root.\""]'

require_source() {
  [[ -d "$SRC/.git" ]] || die SOURCE_GATE NOT_PREPARED_RUN_PREPARE
  [[ "$(git -C "$SRC" rev-parse HEAD)" == "$APPROVED_SHA" ]] || die SOURCE_GATE HEAD_MISMATCH
  # --no-optional-locks: checking cleanliness must not rewrite .git/index (preflight is read-only).
  [[ -z "$(git --no-optional-locks -C "$SRC" status --porcelain)" ]] || die SOURCE_GATE DIRTY_SOURCE
}

prepare() {
  mkdir -p "$RELEASE_DIR"
  local filter=()
  [[ "$REPO_URL" == https://* ]] && filter=(--filter=blob:none)
  # R12F-09: source is not secret. Check it out with umask 022 so build-context modes are
  # readable by non-root image users (the Dockerfiles also normalize modes defensively).
  (
    umask 022
    [[ -d "$SRC/.git" ]] || git clone --quiet "${filter[@]}" --no-checkout "$REPO_URL" "$SRC"
    git -C "$SRC" fetch --quiet origin main
    git -C "$SRC" merge-base --is-ancestor "$APPROVED_SHA" origin/main || exit 3
    git -C "$SRC" -c advice.detachedHead=false checkout --quiet --force "$APPROVED_SHA"
    # Bytecode is never source: drop __pycache__ left by an earlier run (untracked; tracked files stay untouched).
    git -C "$SRC" ls-files --others --exclude-standard --directory | { grep -E '(^|/)__pycache__/$' || true; } \
      | while read -r dir; do rm -rf -- "${SRC:?}/$dir"; done
  ) || die SOURCE_GATE APPROVED_SHA_NOT_ON_MAIN_OR_CHECKOUT_FAILED
  require_source
  gate RELEASE_DIR "$RELEASE_DIR"
  gate PREPARE PASS
}

# Strictly read-only: no file, network attachment, container or image is created or changed.
preflight() {
  require_source
  local summary reader_svc caddy active
  summary="$(summary_container)"
  [[ -n "$summary" && "$(wc -l <<<"$summary")" -eq 1 ]] || die PREFLIGHT SUMMARY_CONTAINER_NOT_UNIQUE
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$summary")" == healthy ]] || die PREFLIGHT SUMMARY_NOT_HEALTHY
  [[ "$(docker inspect -f '{{len .HostConfig.PortBindings}}' "$summary")" == 0 ]] || die PREFLIGHT SUMMARY_PUBLISHES_PORT
  [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$READER_CONTAINER")" == "$PROJECT" ]] || die PREFLIGHT READER_PROJECT_MISMATCH
  reader_svc="$(reader_service)"
  python3 - "$(src_deploy release-governance/policy.json)" "$PROJECT" "$reader_svc" "$SUMMARY_SERVICE" <<'PY' || die PREFLIGHT SERVICE_NOT_IN_POLICY
import json, sys
allowed = {(i["project"], i["service"]) for i in json.load(open(sys.argv[1]))["allowed"]}
sys.exit(0 if {(sys.argv[2], sys.argv[3]), (sys.argv[2], sys.argv[4])} <= allowed else 1)
PY
  docker exec "$READER_CONTAINER" sh -c "wget -qO- http://127.0.0.1:$READER_PORT/ | grep -q 'id=.root.'" || die PREFLIGHT READER_PROBE_FAILS_ON_CURRENT
  caddy="$(caddy_source)"
  [[ -n "$caddy" && -f "$caddy" ]] || die PREFLIGHT CADDYFILE_NOT_BIND_MOUNTED
  [[ ! -L "$caddy" ]] || die PREFLIGHT CADDYFILE_IS_SYMLINK
  active="$(sha256sum "$caddy" | cut -d' ' -f1)"
  accepted_prior_caddy "$active" || [[ "$active" == "$(sha256sum "$(src_deploy article-intel-pilot/Caddyfile)" | cut -d' ' -f1)" ]] \
    || die PREFLIGHT ACTIVE_CADDY_DRIFT
  local name
  for name in "${PROTECTED_NAMES[@]}"; do
    docker inspect -f '{{.State.Running}}' "$name" | grep -qx true || die PREFLIGHT "PROTECTED_${name}_NOT_RUNNING"
  done
  [[ -n "$(container_env "$summary" NEWSFLUX_AI_ALLOWED_WEB_ORIGINS)" ]] || die PREFLIGHT PUBLIC_ORIGIN_UNKNOWN
  release_tool inspect --project "$PROJECT" | sha256sum | cut -d' ' -f1 | sed 's/^/INSPECT_SHA256=/'
  gate SUMMARY_CONTAINER "$(container_name "$summary") $(docker inspect -f '{{.Image}}' "$summary")"
  gate SUMMARY_COMPOSE_FILES "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$summary" | tr ',' '\n' | grep -c .)"
  gate READER_SERVICE "$reader_svc"
  gate READER_IMAGE "$(docker inspect -f '{{.Image}}' "$READER_CONTAINER")"
  gate ACTIVE_CADDY_SHA256 "$active"
  gate PREFLIGHT PASS
}

build() {
  require_source
  docker build --quiet -f "$SRC/services/article_intel_summary/Dockerfile" \
    --build-arg SOURCE_COMMIT="$APPROVED_SHA" -t "newsflux-summary:$APPROVED_SHA" "$SRC" >/dev/null
  docker build --quiet -f "$SRC/Dockerfile" \
    --build-arg SOURCE_COMMIT="$APPROVED_SHA" \
    --build-arg SOURCE_COMMIT_DATE="$(git -C "$SRC" show -s --format=%cI "$APPROVED_SHA")" \
    --build-arg VITE_BASE_PATH="$READER_BASE_PATH" \
    --build-arg VITE_ARTICLE_INTELLIGENCE_ENABLED="$READER_AI_ENABLED" \
    --build-arg VITE_CONTENT_FALLBACK_READER_BASE_PATH="$READER_RECOVERY_BASE_PATH" \
    --build-arg VITE_WALLHOP_EXTERNAL_OPEN_ENABLED="$READER_WALLHOP_EXTERNAL_OPEN" \
    --build-arg VITE_STORY_CANDIDATE_RANKING="$READER_STORY_RANKING" \
    --build-arg VITE_DISCOVER="$READER_DISCOVER" \
    -t "newsflux-reader:$APPROVED_SHA" "$SRC" >/dev/null
  local kind
  for kind in summary reader; do
    [[ "$(image_revision "newsflux-$kind:$APPROVED_SHA")" == "$APPROVED_SHA" ]] || die BUILD "${kind^^}_REVISION_LABEL_MISMATCH"
    gate "${kind^^}_IMAGE_ID" "$(image_id "newsflux-$kind:$APPROVED_SHA")"
  done
  candidate_start_gate
  gate BUILD PASS
}

# R12F-09: prove the candidate Summary image starts and serves /healthz as its own non-root user,
# isolated (no network, synthetic non-secret settings), BEFORE any production container is touched.
candidate_start_gate() {
  local image="newsflux-summary:$APPROVED_SHA" cid ok=0 i
  cid="$(docker run -d --network none \
    -e NEWSFLUX_AI_MINIFLUX_BASE_URL=https://miniflux.invalid -e NEWSFLUX_AI_ALLOWED_WEB_ORIGINS=https://newsflux.invalid \
    "$image")"
  for i in $(seq 1 30); do
    if docker exec "$cid" python -c "import json,urllib.request; r=urllib.request.urlopen('http://127.0.0.1:8788/healthz', timeout=2); assert json.load(r)['status']=='ok'" >/dev/null 2>&1; then ok=1; break; fi
    [[ "$(docker inspect -f '{{.State.Running}}' "$cid")" == true ]] || break
    sleep 1
  done
  if [[ "$ok" != 1 ]]; then
    gate CANDIDATE_START "FAIL status=$(docker inspect -f '{{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}' "$cid")"
    # Sanitized log tail goes to a private file (best effort); never to the operator terminal.
    if ( umask 077; docker logs --tail 40 "$cid" 2>&1 \
      | sed -E 's#https?://[^ ]+#[URL]#g; s#(authorization|bearer|token|key|secret|password)[^ ]*#[REDACTED]#Ig' \
      >"$RELEASE_DIR/candidate-start-failure.log" ) 2>/dev/null; then
      gate FORENSIC_CAPTURE CAPTURED
    else
      gate FORENSIC_CAPTURE UNAVAILABLE
    fi
    docker rm -f "$cid" >/dev/null
    die BUILD CANDIDATE_DOES_NOT_START
  fi
  docker rm -f "$cid" >/dev/null
  gate CANDIDATE_START PASS
}

promote() { # service kind [extra plan args...]
  local service=$1 kind=$2 dir="$RELEASE_DIR/$1"; shift 2
  local image
  image="$(image_id "newsflux-$kind:$APPROVED_SHA")"
  # Protected = services outside this release. The Summary/Reader pair is released (and rolled back)
  # independently, so neither pins the other's container identity.
  mapfile -t prot < <(protected_args)
  [[ -f "$dir/manifest.json" ]] || release_tool plan --project "$PROJECT" --service "$service" \
    --candidate-image "$image" --approved-sha "$APPROVED_SHA" "${prot[@]}" --release-dir "$dir" "$@"
  release_tool promote --manifest "$dir/manifest.json" --timeout 180
}

sha_of() { sha256sum "$1" | cut -d' ' -f1; }
accepted_prior_caddy() { local h; for h in "${ACCEPTED_PRIOR_CADDY_SHAS[@]}"; do [[ "$1" == "$h" ]] && return 0; done; return 1; }
in_container_caddy_sha() { docker exec "$READER_CONTAINER" sha256sum /etc/caddy/Caddyfile | cut -d' ' -f1; }
caddy_reload() { docker exec "$READER_CONTAINER" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; }
fault() { [[ -n "$REHEARSAL_FAULT" && "$REHEARSAL_FAULT" == "$1" ]]; }

# Caddy state transitions share the host release lock with release.py (same flock file), in a
# subshell so the lock is released before any later release.py call in the same process.
with_release_lock() { # gate function
  local gate_name=$1; shift
  (
    mkdir -p "$(dirname "$LOCK")"
    exec 9>>"$LOCK"
    flock -n 9 || die "$gate_name" RELEASE_LOCKED
    "$@"
  )
}

live_caddy() { # sets LIVE_CADDY to the bind-mounted host path of the Reader Caddyfile, or blocks
  LIVE_CADDY="$(caddy_source)"
  [[ -n "$LIVE_CADDY" ]] || die "$1" CADDYFILE_NOT_BIND_MOUNTED
  [[ ! -L "$LIVE_CADDY" ]] || die "$1" CADDYFILE_IS_SYMLINK
  [[ -f "$LIVE_CADDY" ]] || die "$1" CADDYFILE_NOT_REGULAR_FILE
}

restore_from_backup() { # caddy expected_sha -> restore bytes in place (same inode), reload, verify
  cat "$CADDY_STATE_DIR/before.Caddyfile" >"$1"
  [[ "$(sha_of "$1")" == "$2" ]] || return 1
  caddy_reload || return 1
  [[ "$(in_container_caddy_sha)" == "$2" ]]
}

# Stage 1 (or pre-Stage 1) -> this release's Caddyfile. Evidence lives in $RELEASE_DIR/caddy (0700):
#   before.Caddyfile (exact prior bytes, 0600), before.sha256, target.sha256, before.stat, transition.log
update_caddy_locked() {
  local caddy new active target inode
  live_caddy CADDY_UPDATE
  caddy="$LIVE_CADDY"
  new="$(src_deploy article-intel-pilot/Caddyfile)"
  active="$(sha_of "$caddy")"
  target="$(sha_of "$new")"
  if [[ "$active" == "$target" ]]; then
    if [[ -f "$CADDY_STATE_DIR/target.sha256" && "$(cat "$CADDY_STATE_DIR/target.sha256")" == "$target" ]]; then
      gate CADDY_UPDATE ALREADY_APPLIED_BY_THIS_RELEASE   # idempotent re-run
    else
      # This release does not change Caddy. Record the hash so rollback-caddy is a verified no-op.
      sha_of "$caddy" >"$RELEASE_DIR/caddy-unchanged.sha256"
      gate CADDY_UPDATE ALREADY_APPLIED
    fi
    [[ "$(in_container_caddy_sha)" == "$target" ]] || die CADDY_UPDATE READBACK_MISMATCH
    return
  fi
  accepted_prior_caddy "$active" || die CADDY_UPDATE ACTIVE_CADDY_DRIFT
  [[ "$(in_container_caddy_sha)" == "$active" ]] || die CADDY_UPDATE MOUNT_READBACK_MISMATCH
  # Validate the new file with the running Reader image, isolated, before anything is written.
  docker run --rm --network none -e NEWSFLUX_PILOT_TRUSTED_PROXY_IP=127.0.0.1 -v "$new:/etc/caddy/Caddyfile:ro" \
    "$(docker inspect -f '{{.Image}}' "$READER_CONTAINER")" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
    || die CADDY_UPDATE NEW_CADDYFILE_INVALID
  mkdir -p -m 0700 "$CADDY_STATE_DIR"
  chmod 0700 "$CADDY_STATE_DIR"
  if [[ -f "$CADDY_STATE_DIR/before.sha256" ]]; then
    # A previous attempt of this release kept a backup: it must be of the state we see now.
    [[ "$(cat "$CADDY_STATE_DIR/before.sha256")" == "$active" ]] || die CADDY_UPDATE BACKUP_OF_OTHER_STATE
    [[ "$(sha_of "$CADDY_STATE_DIR/before.Caddyfile")" == "$active" ]] || die CADDY_UPDATE BACKUP_CORRUPT
  else
    ( umask 077; cat "$caddy" >"$CADDY_STATE_DIR/before.Caddyfile" )
    [[ "$(sha_of "$CADDY_STATE_DIR/before.Caddyfile")" == "$active" ]] || die CADDY_UPDATE BACKUP_VERIFY_FAILED
    ( umask 077
      printf '%s\n' "$active" >"$CADDY_STATE_DIR/before.sha256"
      stat -c 'mode=%a uid=%u gid=%g inode=%i' "$caddy" >"$CADDY_STATE_DIR/before.stat" )
  fi
  ( umask 077; printf '%s\n' "$target" >"$CADDY_STATE_DIR/target.sha256" )
  inode="$(stat -c %i "$caddy")"
  fault caddy-before-write && die CADDY_UPDATE REHEARSAL_FAULT_BEFORE_WRITE
  # Single-file bind mount: rewrite in place so the container keeps seeing the same inode.
  if fault caddy-during-write; then
    head -c 64 "$new" >"$caddy"
    restore_from_backup "$caddy" "$active" || die CADDY_UPDATE WRITE_FAILED_RESTORE_UNVERIFIED
    die CADDY_UPDATE WRITE_FAILED_RESTORED
  fi
  if ! cat "$new" >"$caddy" || [[ "$(sha_of "$caddy")" != "$target" ]]; then
    restore_from_backup "$caddy" "$active" || die CADDY_UPDATE WRITE_FAILED_RESTORE_UNVERIFIED
    die CADDY_UPDATE WRITE_FAILED_RESTORED
  fi
  if fault caddy-reload || ! caddy_reload; then
    restore_from_backup "$caddy" "$active" || die CADDY_UPDATE RELOAD_FAILED_RESTORE_UNVERIFIED
    die CADDY_UPDATE RELOAD_FAILED_RESTORED
  fi
  [[ "$(stat -c %i "$caddy")" == "$inode" ]] || die CADDY_UPDATE INODE_CHANGED
  [[ "$(in_container_caddy_sha)" == "$target" ]] || die CADDY_UPDATE READBACK_MISMATCH
  ( umask 077; printf 'UPDATED from=%s to=%s\n' "$active" "$target" >>"$CADDY_STATE_DIR/transition.log" )
  gate CADDY_FROM_SHA256 "$active"
  gate ACTIVE_CADDY_SHA256 "$target"
  gate CADDY_UPDATE PASS
}

update_caddy() {
  require_source
  with_release_lock CADDY_UPDATE update_caddy_locked
}

rollback_caddy_locked() {
  local caddy unchanged="$RELEASE_DIR/caddy-unchanged.sha256" before target active inode
  live_caddy CADDY_ROLLBACK
  caddy="$LIVE_CADDY"
  active="$(sha_of "$caddy")"
  if [[ ! -f "$CADDY_STATE_DIR/before.sha256" ]]; then
    [[ -f "$unchanged" ]] || die CADDY_ROLLBACK BACKUP_MISSING
    # This release found the route already installed and changed nothing: nothing to restore, but
    # the active file must still be exactly what it found.
    [[ "$active" == "$(cat "$unchanged")" ]] || die CADDY_ROLLBACK DRIFT_SINCE_RELEASE
    gate CADDY_ROLLBACK NOT_APPLICABLE_UNCHANGED_BY_THIS_RELEASE
    return
  fi
  before="$(cat "$CADDY_STATE_DIR/before.sha256")"
  target="$(cat "$CADDY_STATE_DIR/target.sha256")"
  accepted_prior_caddy "$before" || die CADDY_ROLLBACK BACKUP_STATE_NOT_ACCEPTED
  [[ "$(sha_of "$CADDY_STATE_DIR/before.Caddyfile")" == "$before" ]] || die CADDY_ROLLBACK BACKUP_CORRUPT
  if [[ "$active" == "$before" ]]; then
    [[ "$(in_container_caddy_sha)" == "$before" ]] || die CADDY_ROLLBACK READBACK_MISMATCH
    gate CADDY_ROLLBACK ALREADY_RESTORED   # idempotent re-run
    return
  fi
  # Only the exact state this release installed may be replaced; anything else is a concurrent change.
  [[ "$active" == "$target" ]] || die CADDY_ROLLBACK DRIFT_SINCE_RELEASE
  inode="$(stat -c %i "$caddy")"
  restore_from_backup "$caddy" "$before" || die CADDY_ROLLBACK RESTORE_UNVERIFIED
  [[ "$(stat -c %i "$caddy")" == "$inode" ]] || die CADDY_ROLLBACK INODE_CHANGED
  ( umask 077; printf 'ROLLED_BACK from=%s to=%s\n' "$target" "$before" >>"$CADDY_STATE_DIR/transition.log" )
  gate ACTIVE_CADDY_SHA256 "$before"
  gate CADDY_ROLLBACK PASS
}

rollback_caddy() {
  with_release_lock CADDY_ROLLBACK rollback_caddy_locked
}

# Fail-closed public catalog check: the request must traverse NPM -> Caddy -> Summary API and be
# refused by the Summary API's own authentication (JSON, schema_version 1, exact code).
catalog_probe() { # expected_status expected_code [send_miniflux_header [origin [miniflux]]]; both default to the live ones
  local summary origin="${4:-}" miniflux="${5:-}" host body status resolve=()
  summary="$(summary_container)"
  [[ -n "$origin" ]] || origin="$(container_env "$summary" NEWSFLUX_AI_ALLOWED_WEB_ORIGINS | cut -d, -f1)"
  [[ -n "$miniflux" ]] || miniflux="$(container_env "$summary" NEWSFLUX_AI_MINIFLUX_BASE_URL)"
  host="${origin#https://}"; host="${host%%/*}"
  [[ "$origin" == https://* && -n "$host" ]] || die CATALOG_SMOKE PUBLIC_ORIGIN_UNKNOWN
  [[ -n "$PUBLIC_CURL_RESOLVE" ]] && resolve=(--resolve "$PUBLIC_CURL_RESOLVE")
  [[ -n "$PUBLIC_CURL_CACERT" ]] && resolve+=(--cacert "$PUBLIC_CURL_CACERT")
  local headers=(-H "Origin: $origin")
  [[ "${3:-}" == with-server ]] && headers+=(-H "X-NewsFlux-Miniflux-Server: $miniflux")
  body="$(mktemp)"
  status="$(curl -sS --noproxy '*' --max-time 15 "${resolve[@]}" -o "$body" -w '%{http_code}' "${headers[@]}" "$origin/api/ai/v1/models")" || { rm -f "$body"; die CATALOG_SMOKE CURL_FAILED; }
  [[ "$status" == "$1" ]] || { rm -f "$body"; die CATALOG_SMOKE "UNEXPECTED_STATUS_$status"; }
  python3 - "$body" "$2" <<'PY' || { rm -f "$body"; die CATALOG_SMOKE NOT_SUMMARY_API_RESPONSE; }
import json, sys
d = json.load(open(sys.argv[1]))
sys.exit(0 if d.get("schema_version") == "1" and d.get("error", {}).get("code") == sys.argv[2] else 1)
PY
  rm -f "$body"
}

smoke() {
  require_source
  local summary reader_svc
  summary="$(summary_container)"
  reader_svc="$(reader_service)"
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$summary")" == healthy ]] || die SMOKE SUMMARY_NOT_HEALTHY
  [[ "$(image_revision "$(docker inspect -f '{{.Image}}' "$summary")")" == "$APPROVED_SHA" ]] || die SMOKE SUMMARY_REVISION
  [[ "$(image_revision "$(docker inspect -f '{{.Image}}' "$READER_CONTAINER")")" == "$APPROVED_SHA" ]] || die SMOKE READER_REVISION
  docker exec "$READER_CONTAINER" sh -c "wget -qO- http://127.0.0.1:$READER_PORT/ | grep -q 'id=.root.'" || die SMOKE READER_NOT_SERVING_APP
  docker exec "$READER_CONTAINER" wget -qO- http://summary-api:8788/healthz | grep -q '"ok"' || die SMOKE SUMMARY_UNREACHABLE_FROM_READER
  catalog_probe 401 UNAUTHENTICATED with-server
  catalog_probe 403 NOT_AUTHORIZED
  gate CATALOG_SMOKE PASS
  local name
  for name in "${PROTECTED_NAMES[@]}"; do
    docker inspect -f '{{.State.Running}}' "$name" | grep -qx true || die SMOKE "PROTECTED_${name}_DOWN"
  done
  {
    echo "APPROVED_SHA=$APPROVED_SHA"
    echo "SUMMARY=$(container_name "$summary") $(docker inspect -f '{{.Image}} {{.State.Health.Status}}' "$summary")"
    echo "READER=$READER_CONTAINER $(docker inspect -f '{{.Image}} {{.State.Status}}' "$READER_CONTAINER")"
    echo "ACTIVE_CADDY_SHA256=$(sha256sum "$(caddy_source)" | cut -d' ' -f1)"
    for name in "${PROTECTED_NAMES[@]}"; do echo "PROTECTED=$name $(docker inspect -f '{{.Id}} {{.Image}}' "$name")"; done
    echo "INFERENCE_ENABLED=$(container_env "$summary" NEWSFLUX_AI_INFERENCE_ENABLED)"
    echo "SUMMARY_MANIFEST_SHA256=$(sha256sum "$RELEASE_DIR/$SUMMARY_SERVICE/manifest.json" 2>/dev/null | cut -d' ' -f1)"
    echo "READER_MANIFEST_SHA256=$(sha256sum "$RELEASE_DIR/$reader_svc/manifest.json" 2>/dev/null | cut -d' ' -f1)"
  } >"$RELEASE_DIR/receipt.txt"
  cat "$RELEASE_DIR/receipt.txt"
  gate SMOKE PASS
  echo "NEXT=open NewsFlux over HTTPS > Settings > AI & summaries > Article intelligence (catalog must list S5)."
}

S5_KEY_ATTESTATION="$RELEASE_DIR/s5-key-attestation.json"

s5_preflight() {
  # The attestation (written by s5_key_audit.py on the host with a read-only admin credential) goes in on
  # stdin; the admin credential itself never enters the Summary container.
  if [[ -f "$S5_KEY_ATTESTATION" && ! -L "$S5_KEY_ATTESTATION" ]]; then
    docker exec -i "$(summary_container)" python -m services.article_intel_summary.s5_preflight --attestation-stdin <"$S5_KEY_ATTESTATION"
  else
    docker exec "$(summary_container)" python -m services.article_intel_summary.s5_preflight
  fi
}

RELEASE_MODE="${RELEASE_MODE:-legacy}"
[[ "$RELEASE_MODE" == legacy || "$RELEASE_MODE" == d1 ]] || { echo "GATE=BLOCKED CODE=RELEASE_MODE_INVALID"; exit 1; }
D1_DIR="$RELEASE_DIR/d1-enable"
D1_EVIDENCE_TARGET=/run/newsflux-d1/evidence.json
D1_PREFLIGHT_ARGV=(python -B -m services.article_intel_summary.cost_authority preflight)
# The one-off candidate container gets no fixed address (candidate-run resets them), and the gateway path (NPM access
# list) may admit only the service's fixed addresses: there, only the gates that need no network run; the live gates
# (real catalog, callbacks) run in the promoted container, which rolls back automatically if they fail.
D1_CANDIDATE_ARGV=("${D1_PREFLIGHT_ARGV[@]}" --offline)

d1_inputs() {
  [[ "$RELEASE_MODE" == d1 ]] || die D1 RELEASE_MODE_NOT_D1
  [[ "${D1_COST_AUTHORITY:-}" == gateway_budget_enforced || "${D1_COST_AUTHORITY:-}" == explicit_unlimited ]] || die D1 DECLARATION_MISSING
  [[ "${D1_EVIDENCE_SHA256:-}" =~ ^[0-9a-f]{64}$ ]] || die D1 EVIDENCE_DIGEST_NOT_PINNED
  [[ "${D1_EXTERNAL_TRANSFER_CONSENT:-}" == GRANTED ]] || die D1 EXTERNAL_TRANSFER_CONSENT_MISSING
  local src="${D1_EVIDENCE_FILE:-}"
  [[ "$src" == /* && -f "$src" && ! -L "$src" ]] || die D1 EVIDENCE_FILE_INVALID
  [[ "$(stat -c '%u %a' "$src")" == "0 644" ]] || die D1 EVIDENCE_FILE_NOT_ROOT_0644
  [[ "$(sha_of "$src")" == "$D1_EVIDENCE_SHA256" ]] || die D1 EVIDENCE_DIGEST_MISMATCH
  if [[ "$D1_COST_AUTHORITY" == explicit_unlimited ]]; then
    # The embedded owner decision must be the file at the pinned commit of the homeserver ledger's main line.
    [[ -d "${D1_OWNER_LEDGER_REPO:-}/.git" ]] || die D1 OWNER_LEDGER_REPO_MISSING
    python3 -I -B - "$SRC/services/article_intel_summary" "$src" "$D1_OWNER_LEDGER_REPO" <<'PY' || die D1 OWNER_DECISION_NOT_IN_LEDGER
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("d1_evidence", sys.argv[1] + "/d1_evidence.py")
lib = importlib.util.module_from_spec(spec); spec.loader.exec_module(lib)
document = json.load(open(sys.argv[2], encoding="utf-8"))
problem = lib.verify_owner_decision_in_ledger(document.get("owner_decision") or {}, sys.argv[3])
print(f"D1_OWNER_DECISION_LEDGER={problem or 'PASS'}")
sys.exit(1 if problem else 0)
PY
  fi
}

# Release-owned copy of the pinned evidence (root, 0644, in the root-only release dir) and the D1 override:
# LiteLLM governs models and cost, NewsFlux money controls are blanked, consent and every non-financial gate stay.
d1_prepare() {
  local evidence="$D1_DIR/evidence.json" policy="$RELEASE_DIR/d1-enable.policy.json"
  mkdir -p "$D1_DIR"
  if [[ ! -f "$evidence" ]]; then
    install -m 0644 -o 0 -g 0 "$D1_EVIDENCE_FILE" "$evidence"
  fi
  [[ "$(sha_of "$evidence")" == "$D1_EVIDENCE_SHA256" ]] || die D1 RELEASE_EVIDENCE_COPY_DRIFT
  if [[ ! -f "$policy" ]]; then
    # Local NewsFlux limits for D1 (inference safety, not cost: LiteLLM governs cost). The input estimate is
    # conservative (1 token per UTF-8 byte, prompt framing ~2.7k), so the legacy 2048 refused every article.
    local lim
    for lim in "${D1_MAX_INPUT_TOKENS:=32000}" "${D1_MAX_OUTPUT_TOKENS:=1024}" "${D1_MAX_REQUESTS_PER_MINUTE:=10}" \
               "${D1_MAX_TOKENS_PER_MINUTE:=100000}" "${D1_INFERENCE_TIMEOUT_SECONDS:=30}"; do
      [[ "$lim" =~ ^[1-9][0-9]{0,6}$ ]] || die D1 LIMIT_INVALID
    done
    python3 -I -B - "$SUMMARY_SERVICE" "$evidence" "$D1_EVIDENCE_TARGET" "$D1_COST_AUTHORITY" "$D1_EVIDENCE_SHA256" \
      "$D1_MAX_INPUT_TOKENS" "$D1_MAX_OUTPUT_TOKENS" "$D1_MAX_REQUESTS_PER_MINUTE" "$D1_MAX_TOKENS_PER_MINUTE" \
      "$D1_INFERENCE_TIMEOUT_SECONDS" >"$policy" <<'PY'
import json, sys
service, source, target, declaration, digest, max_in, max_out, rpm, tpm, timeout = sys.argv[1:]
environment = {
    "NEWSFLUX_AI_INFERENCE_ENABLED": "true",
    "NEWSFLUX_AI_ALLOW_EXTERNAL_ARTICLE_TRANSFER": "true",
    "NEWSFLUX_AI_MODEL_DISCOVERY_ENABLED": "true",
    "NEWSFLUX_AI_MODEL_AUTHORITY": "litellm_key",
    "NEWSFLUX_AI_LITELLM_COST_AUTHORITY": declaration,
    "NEWSFLUX_AI_LITELLM_COST_AUTHORITY_EVIDENCE_FILE": target,
    "NEWSFLUX_AI_LITELLM_COST_AUTHORITY_EVIDENCE_SHA256": digest,
    "NEWSFLUX_AI_ALLOW_PAID_INFERENCE": "false",
    "NEWSFLUX_AI_MAX_INPUT_TOKENS": max_in,
    "NEWSFLUX_AI_MAX_OUTPUT_TOKENS": max_out,
    "NEWSFLUX_AI_MAX_REQUESTS_PER_MINUTE": rpm,
    "NEWSFLUX_AI_MAX_TOKENS_PER_MINUTE": tpm,
    "NEWSFLUX_AI_INFERENCE_TIMEOUT_SECONDS": timeout,
}
# No duplicated cost control: NewsFlux budget and prices are blanked (LiteLLM is the cost authority).
for name in ("NEWSFLUX_AI_MONTHLY_BUDGET_USD", "NEWSFLUX_AI_LITELLM_S5_FREE_INPUT_USD_PER_MILLION",
             "NEWSFLUX_AI_LITELLM_S5_FREE_OUTPUT_USD_PER_MILLION", "NEWSFLUX_AI_LITELLM_MISTRAL_SMALL_INPUT_USD_PER_MILLION",
             "NEWSFLUX_AI_LITELLM_MISTRAL_SMALL_OUTPUT_USD_PER_MILLION"):
    environment[name] = ""
print(json.dumps({"services": {service: {"environment": environment, "volumes": [
    {"type": "bind", "source": source, "target": target, "read_only": True}]}}}, indent=2, sort_keys=True))
PY
    chmod 0444 "$policy"
  fi
  if [[ ! -f "$D1_DIR/manifest.json" ]]; then
    local summary
    summary="$(summary_container)"
    [[ "$(image_revision "$(docker inspect -f '{{.Image}}' "$summary")")" == "$APPROVED_SHA" ]] || die D1 SUMMARY_NOT_ON_APPROVED_SHA
    mapfile -t prot < <(protected_args)
    release_tool plan --project "$PROJECT" --service "$SUMMARY_SERVICE" \
      --candidate-image "$(docker inspect -f '{{.Image}}' "$summary")" --approved-sha "$APPROVED_SHA" "${prot[@]}" \
      --release-dir "$D1_DIR" --extra-override "$policy" --mount-added "$evidence:$D1_EVIDENCE_TARGET" >/dev/null \
      || die D1 PLAN_FAILED
  fi
}

# The D1 preflight runs in a one-off container of the TARGET configuration (override env + read-only evidence
# mount, candidate image), never in the running dark container: NOT_APPLICABLE there is not an admission.
d1_preflight() {
  require_source
  d1_inputs
  d1_prepare
  local out
  out="$(release_tool candidate-run --manifest "$D1_DIR/manifest.json" -- "${D1_CANDIDATE_ARGV[@]}")" || true
  printf '%s\n' "$out"
  grep -qx 'D1_PREFLIGHT=PASS_OFFLINE_ONLY' <<<"$out" || die D1_PREFLIGHT TARGET_CONFIGURATION_NOT_PASS
  gate D1_TARGET_PREFLIGHT PASS_OFFLINE_GATES
}

enable_d1() {
  d1_preflight
  release_tool promote --manifest "$D1_DIR/manifest.json" --timeout 180
  # Live re-check in the promoted container: same evidence, real catalog, live callbacks.
  local out
  out="$(docker exec "$(summary_container)" "${D1_PREFLIGHT_ARGV[@]}")" || true
  printf '%s\n' "$out" | sed 's/^/LIVE_/'
  if ! grep -qx 'D1_PREFLIGHT=PASS' <<<"$out"; then
    release_tool rollback --manifest "$D1_DIR/manifest.json" --timeout 180
    die ENABLE_D1 LIVE_RECHECK_FAILED_ROLLED_BACK
  fi
  gate D1_ENABLED PASS
  echo "NEXT=in the Reader: Settings lists the key's models; summarize one public article once."
}

enable_s5() {
  require_source
  [[ "$RELEASE_MODE" == d1 ]] && { enable_d1; return; }
  s5_preflight || die ENABLE_S5 S5_PREFLIGHT_NOT_PASS
  local summary policy dir="$RELEASE_DIR/s5-enable"
  summary="$(summary_container)"
  [[ "$(image_revision "$(docker inspect -f '{{.Image}}' "$summary")")" == "$APPROVED_SHA" ]] || die ENABLE_S5 SUMMARY_NOT_ON_APPROVED_SHA
  policy="$RELEASE_DIR/s5-enable.policy.json"
  if [[ ! -f "$policy" ]]; then
    cat >"$policy" <<JSON
{"services":{"$SUMMARY_SERVICE":{"environment":{"NEWSFLUX_AI_INFERENCE_ENABLED":"true","NEWSFLUX_AI_ALLOW_EXTERNAL_ARTICLE_TRANSFER":"true","NEWSFLUX_AI_LITELLM_MODEL_CHOICE":"s5-free","NEWSFLUX_AI_ALLOW_PAID_INFERENCE":"false","NEWSFLUX_AI_ENABLE_S5_MISTRAL_FALLBACK":"false","NEWSFLUX_AI_MODEL_DISCOVERY_ENABLED":"true"}}}}
JSON
    chmod 0444 "$policy"
  fi
  mapfile -t prot < <(protected_args)
  [[ -f "$dir/manifest.json" ]] || release_tool plan --project "$PROJECT" --service "$SUMMARY_SERVICE" \
    --candidate-image "$(docker inspect -f '{{.Image}}' "$summary")" --approved-sha "$APPROVED_SHA" "${prot[@]}" \
    --release-dir "$dir" --extra-override "$policy"
  release_tool promote --manifest "$dir/manifest.json" --timeout 180
  catalog_probe 401 UNAUTHENTICATED with-server
  gate S5_ENABLED PASS
  echo "NEXT=in the Reader: Settings shows S5 available; open one public article and click 'Summarize with AI' once."
}

# ---- Addresses of the running Summary --------------------------------------------------------
# The key, the private Docker peer and every other setting stay as they are. Prints variable names and hosts only.
summary_addresses_policy() { # -> compose override (JSON) with the variables the operator set
  python3 -I -B - "$SUMMARY_SERVICE" <<'PY'
import json, os, re, sys
HOST = re.compile(r"https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?")
environment = {}
for source, name, many, may_be_empty in (
    ("SUMMARY_SET_MINIFLUX_BASE_URL", "NEWSFLUX_AI_MINIFLUX_BASE_URL", False, False),
    ("SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS", "NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS", True, True),
    ("SUMMARY_SET_ALLOWED_WEB_ORIGINS", "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS", True, False),
    ("SUMMARY_SET_LITELLM_BASE_URL", "NEWSFLUX_AI_LITELLM_BASE_URL", False, False),
):
    value = os.environ.get(source)
    if value is None or (value == "" and may_be_empty):
        if value is not None:
            environment[name] = ""
        continue
    if not all(HOST.fullmatch(item) for item in (value.split(",") if many else [value])):
        sys.exit(1)
    environment[name] = value
for source, name, accepted in (
    ("SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS", "NEWSFLUX_AI_INFERENCE_TIMEOUT_SECONDS", r"[5-9]|[1-3][0-9]|4[0-5]"),
    ("SUMMARY_SET_DEFAULT_MODEL_ID", "NEWSFLUX_AI_DEFAULT_MODEL_ID", r"gw-[0-9a-f]{12}"),
    ("SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID", "NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID", r"(gw-[0-9a-f]{12}(,gw-[0-9a-f]{12}){0,4})?"),
):
    value = os.environ.get(source)
    if value is None:
        continue
    if not re.fullmatch(accepted, value) or len(set(value.split(","))) != len(value.split(",")):
        sys.exit(1)
    environment[name] = value
if not environment:
    sys.exit(1)
print(json.dumps({"services": {sys.argv[1]: {"environment": environment}}}, indent=2, sort_keys=True))
PY
}

policy_names() { python3 -I -B -c 'import json,sys; print(*next(iter(json.load(open(sys.argv[1]))["services"].values()))["environment"])' "$1"; }
policy_value() { python3 -I -B -c 'import json,sys; print(next(iter(json.load(open(sys.argv[1]))["services"].values()))["environment"].get(sys.argv[2], ""))' "$1" "$2"; }

# From inside the live Summary, with its own clients, private peer and key (the one saved in the AI settings when there is one): the new Miniflux address must be
# answered by Miniflux itself (a login page in front of it redirects or answers HTML), and the new LiteLLM address
# must accept the service's key on the read-only model list. The key and the response bodies are never printed.
# A new default model must be one the key can use for chat; so must each of its backups, and their providers must be known,
# or the Summary would refuse the backup at the moment it is needed.
summary_addresses_probe() { # miniflux litellm [default model] [its backups, separated by commas]
  docker exec -i -e PROBE_MINIFLUX="$1" -e PROBE_LITELLM="$2" -e PROBE_DEFAULT_MODEL="${3:-}" -e PROBE_FALLBACK_MODEL="${4:-}" \
    "$(summary_container)" python -B - <<'PY'
import json, os, socket, sys
from urllib.parse import urlsplit
from services.article_intel_summary.catalog import _parse_model_info, discovered_model_id, gateway_getter
from services.article_intel_summary.cost_authority import effective_virtual_key
from services.content_fallback.http_client import PinnedHTTPClient

def addresses(host):
    return ",".join(sorted({answer[4][0] for answer in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}))

def check(name, action):
    try:
        print(f"{name}=PASS {action()}")
        return True
    except Exception as error:  # the class only: a message could carry a URL or a header
        print(f"{name}=FAIL {type(error).__name__}")
        return False

def miniflux(base):
    response = PinnedHTTPClient().get(f"{base}/v1/me", headers={"Accept": "application/json"}, timeout=10,
                                      max_bytes=65536, max_redirects=0, same_origin=base, allow_private_origin=True)
    if response.status != 401 or "error_message" not in json.loads(response.body):
        raise RuntimeError
    return f"address={addresses(urlsplit(base).hostname)}"

def litellm(base):
    peer = os.environ.get("NEWSFLUX_AI_LITELLM_PRIVATE_DOCKER_PEER") or None
    if not gateway_getter(base, peer, effective_virtual_key(os.environ))("/v1/models")["data"]:
        raise RuntimeError
    return f"peer={peer or 'none'} address={addresses(peer or urlsplit(base).hostname)}"

def chat_models():
    """Read once: a gateway that does not answer is reported as such, never as a refused model."""
    base = os.environ["PROBE_LITELLM"] or os.environ["NEWSFLUX_AI_LITELLM_BASE_URL"]
    get = gateway_getter(base, os.environ.get("NEWSFLUX_AI_LITELLM_PRIVATE_DOCKER_PEER") or None, effective_virtual_key(os.environ))
    listed, info = [item["id"] for item in get("/v1/models")["data"]], _parse_model_info(get("/model/info"))
    return {discovered_model_id(alias): info[alias] for alias in listed if alias in info and info[alias].mode == "chat"}

def default_model(model_id):
    if model_id not in chat_models():
        raise RuntimeError
    return "mode=chat"

def fallback_model(model_ids):
    primary_id = os.environ["PROBE_DEFAULT_MODEL"] or os.environ.get("NEWSFLUX_AI_DEFAULT_MODEL_ID") or "NONE"
    backups = model_ids.split(",")
    known = {model_id for model_id, model in chat_models().items() if model.provider_identity}
    refused = [item for item in backups if item not in known or item == primary_id]
    if primary_id not in known:
        print(f"SUMMARY_DEFAULT_MODEL_REFUSED={primary_id}")
    if refused:
        print(f"SUMMARY_FALLBACK_MODEL_REFUSED={','.join(refused)}")
    if refused or primary_id not in known:
        raise RuntimeError
    return f"mode=chat providers=known models={len(backups)}"

passed = [check(name, lambda: probe(value)) for name, probe, value in (
    ("SUMMARY_TO_MINIFLUX", miniflux, os.environ["PROBE_MINIFLUX"]), ("SUMMARY_TO_LITELLM", litellm, os.environ["PROBE_LITELLM"]),
    ("SUMMARY_DEFAULT_MODEL", default_model, os.environ["PROBE_DEFAULT_MODEL"]),
    ("SUMMARY_FALLBACK_MODEL", fallback_model, os.environ["PROBE_FALLBACK_MODEL"]),
) if value]
sys.exit(0 if all(passed) else 1)
PY
}

# One release directory per line, the live one last. A line is written before its promotion, so an interrupted run
# can always be undone, and removed when that change is undone.
SUMMARY_ADDRESSES_UNDO="$RELEASE_DIR/summary-addresses.undo"
undo_without() { [[ ! -f "$SUMMARY_ADDRESSES_UNDO" ]] || grep -vxF "$1" "$SUMMARY_ADDRESSES_UNDO" || true; }
undo_add() { { undo_without "$1"; printf '%s\n' "$1"; } >"$SUMMARY_ADDRESSES_UNDO.new"; mv "$SUMMARY_ADDRESSES_UNDO.new" "$SUMMARY_ADDRESSES_UNDO"; }
undo_drop() { undo_without "$1" >"$SUMMARY_ADDRESSES_UNDO.new"; mv "$SUMMARY_ADDRESSES_UNDO.new" "$SUMMARY_ADDRESSES_UNDO"; }

preflight_summary_addresses() { # sets ADDRESSES_POLICY (a private temporary file) and ADDRESSES_CHANGES; writes nothing else
  require_source
  local summary origin origins live expected name current former backup
  summary="$(summary_container)"
  [[ -n "$summary" && "$(wc -l <<<"$summary")" -eq 1 ]] || die SUMMARY_ADDRESSES SUMMARY_CONTAINER_NOT_UNIQUE
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$summary")" == healthy ]] || die SUMMARY_ADDRESSES SUMMARY_NOT_HEALTHY
  [[ "$(image_revision "$(docker inspect -f '{{.Image}}' "$summary")")" == "$APPROVED_SHA" ]] || die SUMMARY_ADDRESSES SUMMARY_NOT_ON_APPROVED_SHA
  ADDRESSES_POLICY="$(mktemp)"
  trap 'rm -f "$ADDRESSES_POLICY"' EXIT
  summary_addresses_policy >"$ADDRESSES_POLICY" || die SUMMARY_ADDRESSES INPUT_INVALID
  # The free legacy model is switched off by a longer limit (LiteLLMSettings.is_ready).
  if [[ "$(policy_value "$ADDRESSES_POLICY" NEWSFLUX_AI_INFERENCE_TIMEOUT_SECONDS)" -gt 25 ]] \
    && [[ "$(container_env "$summary" NEWSFLUX_AI_MODEL_AUTHORITY)" != litellm_key ]] \
    && [[ "$(container_env "$summary" NEWSFLUX_AI_LITELLM_MODEL_CHOICE)" == s5-free ]]; then
    die SUMMARY_ADDRESSES S5_FREE_ACCEPTS_AT_MOST_25_SECONDS
  fi
  # Without the address in use today in the list, every device that still sends it would be refused.
  current="$(container_env "$summary" NEWSFLUX_AI_MINIFLUX_BASE_URL)"
  former="$(container_env "$summary" NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS)"
  [[ -z "${SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS+set}" ]] || former="$SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS"
  [[ ",${SUMMARY_SET_MINIFLUX_BASE_URL:-${current%/}},$former," == *",${current%/},"* ]] \
    || die SUMMARY_ADDRESSES ADDRESS_IN_USE_MISSING_FROM_FORMER_LIST
  # A new default is also checked against the backups already running, which the catalog would silently stop announcing.
  backup="$(policy_value "$ADDRESSES_POLICY" NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID)"
  [[ -z "${SUMMARY_SET_DEFAULT_MODEL_ID+set}" || -n "${SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID+set}" ]] \
    || backup="$(container_env "$summary" NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID)"
  summary_addresses_probe "$(policy_value "$ADDRESSES_POLICY" NEWSFLUX_AI_MINIFLUX_BASE_URL)" \
    "$(policy_value "$ADDRESSES_POLICY" NEWSFLUX_AI_LITELLM_BASE_URL)" \
    "$(policy_value "$ADDRESSES_POLICY" NEWSFLUX_AI_DEFAULT_MODEL_ID)" "$backup" || die SUMMARY_ADDRESSES NEW_ADDRESS_OR_MODEL_DOES_NOT_ANSWER
  # Every origin must already reach this Summary, which refuses a host it does not know yet with its own error.
  live=",$(container_env "$summary" NEWSFLUX_AI_ALLOWED_WEB_ORIGINS),"
  IFS=',' read -r -a origins <<<"$(policy_value "$ADDRESSES_POLICY" NEWSFLUX_AI_ALLOWED_WEB_ORIGINS)"
  for origin in ${origins[@]+"${origins[@]}"}; do
    if [[ "$live" == *",$origin,"* ]]; then expected=(403 NOT_AUTHORIZED); else expected=(400 HOST_NOT_AUTHORIZED); fi
    ( catalog_probe "${expected[@]}" "" "$origin" ) || die SUMMARY_ADDRESSES ORIGIN_DOES_NOT_REACH_SUMMARY
    gate ORIGIN_REACHES_SUMMARY "${origin#https://}"
  done
  ADDRESSES_CHANGES=0
  for name in $(policy_names "$ADDRESSES_POLICY"); do
    [[ "$(container_env "$summary" "$name")" != "$(policy_value "$ADDRESSES_POLICY" "$name")" ]] || continue
    ADDRESSES_CHANGES=$((ADDRESSES_CHANGES + 1))
    gate CHANGES "$name"
  done
  gate SUMMARY_ADDRESSES_PREFLIGHT PASS
}

# Every origin with every Miniflux address a device may still send is refused for the missing key only.
summary_addresses_recheck() {
  local summary origin base origins bases former
  summary="$(summary_container)"
  summary_addresses_probe "$(container_env "$summary" NEWSFLUX_AI_MINIFLUX_BASE_URL)" \
    "$(container_env "$summary" NEWSFLUX_AI_LITELLM_BASE_URL)" || return 1
  IFS=',' read -r -a origins <<<"$(container_env "$summary" NEWSFLUX_AI_ALLOWED_WEB_ORIGINS)"
  bases=("$(container_env "$summary" NEWSFLUX_AI_MINIFLUX_BASE_URL)")
  former="$(container_env "$summary" NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS)"
  [[ -z "$former" ]] || IFS=',' read -r -a bases <<<"${bases[0]},$former"
  for origin in "${origins[@]}"; do
    for base in "${bases[@]}"; do ( catalog_probe 401 UNAUTHENTICATED with-server "$origin" "$base" ) || return 1; done
  done
}

summary_addresses() {
  preflight_summary_addresses
  local summary dir policy
  if [[ "$ADDRESSES_CHANGES" == 0 ]]; then
    summary_addresses_recheck || die SUMMARY_ADDRESSES LIVE_RECHECK_FAILED
    gate SUMMARY_ADDRESSES ALREADY_APPLIED
    return
  fi
  summary="$(summary_container)"
  # The previous container is part of the name, so changing the addresses back is a new release, never a stale one.
  dir="$RELEASE_DIR/summary-addresses-$({ cat "$ADDRESSES_POLICY"; docker inspect -f '{{.Id}}' "$summary"; } | sha256sum | cut -c1-12)"
  policy="$dir.policy.json"
  if [[ ! -f "$dir/manifest.json" ]]; then
    install -m 0444 "$ADDRESSES_POLICY" "$policy"
    mapfile -t prot < <(protected_args)
    release_tool plan --project "$PROJECT" --service "$SUMMARY_SERVICE" \
      --candidate-image "$(docker inspect -f '{{.Image}}' "$summary")" --approved-sha "$APPROVED_SHA" "${prot[@]}" \
      --release-dir "$dir" --extra-override "$policy"
  fi
  undo_add "$dir"
  if ! release_tool promote --manifest "$dir/manifest.json" --timeout 180; then
    [[ "$(summary_container)" != "$summary" ]] || undo_drop "$dir" # blocked before any change
    die SUMMARY_ADDRESSES PROMOTE_FAILED
  fi
  if ! summary_addresses_recheck; then
    rollback_summary_addresses
    die SUMMARY_ADDRESSES LIVE_RECHECK_FAILED_ROLLED_BACK
  fi
  gate SUMMARY_ADDRESSES PASS
}

rollback_summary_addresses() { # one change per run, the most recent first
  require_source
  [[ -s "$SUMMARY_ADDRESSES_UNDO" ]] || die SUMMARY_ADDRESSES NOTHING_TO_ROLL_BACK
  local dir
  dir="$(tail -n 1 "$SUMMARY_ADDRESSES_UNDO")"
  release_tool rollback --manifest "$dir/manifest.json" --timeout 180
  undo_drop "$dir"
}

# ---- Reader-only release ---------------------------------------------------------------------
# Ships a new frontend build and nothing else: Summary, Caddy, Miniflux and its database are protected and
# must be identical afterwards. Reader build flags are baked into the JS bundle, so they are read from the
# LIVE Reader bundle and reproduced exactly; a missing or ambiguous flag blocks instead of guessing. The
# candidate image must carry the same flags before anything is promoted.
READER_ONLY_STATE="$RELEASE_DIR/reader-only.env"
# Test-only: the disposable rehearsal supplies a prebuilt candidate image. Ignored for the production root.
SKIP_READER_BUILD="${NEWSFLUX_REHEARSAL_SKIP_READER_BUILD:-}"
[[ "$RELEASE_ROOT" == /dockerdata/compose/newsflux/.releases ]] && SKIP_READER_BUILD=""

reader_bundle() { # container|image -> concatenated JS of the served bundle on stdout
  local cmd='find /srv -path "*/assets/*.js" -type f -exec cat {} +'
  if [[ "$1" == container ]]; then docker exec "$READER_CONTAINER" sh -c "$cmd"
  else docker run --rm --network none --entrypoint sh "$2" -c "$cmd"; fi
}

bundle_flags() { # minified JS on stdin -> READER_AI_ENABLED / READER_WALLHOP_EXTERNAL_OPEN / READER_RECOVERY_BASE_PATH / READER_STORY_RANKING / READER_DISCOVER
  local js id ai wallhop recovery story discover
  js="$(cat)"
  id='[A-Za-z_$][A-Za-z0-9_$]*'
  # isArticleIntelligenceEnabled, isWallhopExternalOpenEnabled and getContentFallbackReaderBasePath after minification.
  ai="$(grep -oE '[(]'"$id"'=`[01]?`[)]=>'"$id"'===`1`' <<<"$js" | sort -u || true)"
  wallhop="$(grep -oE '[(]'"$id"'=`(true)?`[)]=>'"$id"'===`true`' <<<"$js" | sort -u || true)"
  recovery="$(grep -oE '[(]'"$id"'=(void 0|`[^`]*`)[)]=>typeof '"$id"'!=`string`[|][|]!'"$id"'[?]null' <<<"$js" | sort -u || true)"
  # storyCandidateRankingEndpoint (src/utils/story-candidate-api.js): (flag, endpoint) => flag === "1" ? endpoint : null.
  story="$(grep -oE '[(]'"$id"'(=`[^`]*`|=void 0)?,'"$id"'=(`/api/story-candidates/v1/rank`|'"$id"')[)]=>'"$id"'===`1`[?]'"$id"':null' <<<"$js" | sort -u || true)"
  # discoverHeadlinesEndpoint (src/utils/discover-api.js): (endpoint = literal, flag) => flag === "1" ? endpoint : null.
  # The literal endpoint comes first so the shape cannot be mistaken for the story or AI helpers.
  discover="$(grep -oE '[(]'"$id"'=`/api/discover/v1/headlines`,'"$id"'(=`[^`]*`|=void 0)?[)]=>'"$id"'===`1`[?]'"$id"':null' <<<"$js" | sort -u || true)"
  # Builds after the content-fallback retirement (#331) no longer contain the recovery helper at all;
  # its absence means recovery is off, exactly like an unset build argument.
  # Builds before the story ranking build argument have no ranking helper either: absent means off.
  [[ "$(grep -c . <<<"$ai")" -eq 1 && "$(grep -c . <<<"$wallhop")" -eq 1 && "$(grep -c . <<<"$recovery")" -le 1 \
    && "$(grep -c . <<<"$story")" -le 1 && "$(grep -c . <<<"$discover")" -le 1 ]] || return 1
  printf 'READER_AI_ENABLED=%s\n' "$(sed -E 's/^[(][^=]*=`([01]?)`.*$/\1/' <<<"$ai")"
  printf 'READER_WALLHOP_EXTERNAL_OPEN=%s\n' "$(sed -E 's/^[(][^=]*=`(true)?`.*$/\1/' <<<"$wallhop")"
  if [[ -z "$recovery" || "$recovery" == *"=void 0)"* ]]; then printf 'READER_RECOVERY_BASE_PATH=\n'
  else printf 'READER_RECOVERY_BASE_PATH=%s\n' "$(sed -E 's/^[(][^=]*=`([^`]*)`.*$/\1/' <<<"$recovery")"; fi
  if [[ "$story" == '('*'=`1`,'* ]]; then printf 'READER_STORY_RANKING=1\n'; else printf 'READER_STORY_RANKING=\n'; fi
  # Builds before the Discover build argument have no Discover helper: absent means off.
  if [[ "$discover" == *','*'=`1`)=>'* ]]; then printf 'READER_DISCOVER=1\n'; else printf 'READER_DISCOVER=\n'; fi
}

state_value() { sed -n "s/^$1=//p" "$READER_ONLY_STATE" | head -1; }
recorded_flags() { grep -E '^READER_(AI_ENABLED|WALLHOP_EXTERNAL_OPEN|RECOVERY_BASE_PATH|STORY_RANKING|DISCOVER)=' "$READER_ONLY_STATE"; }

target_flags() { # live flags on stdin -> the flags this release ships (live, plus explicit owner changes)
  local line key
  while IFS= read -r line; do
    key="${line%%=*}"
    case "$key" in
      READER_AI_ENABLED) [[ -n "${READER_SET_AI_ENABLED+x}" ]] && line="$key=$READER_SET_AI_ENABLED" ;;
      READER_WALLHOP_EXTERNAL_OPEN) [[ -n "${READER_SET_WALLHOP_EXTERNAL_OPEN+x}" ]] && line="$key=$READER_SET_WALLHOP_EXTERNAL_OPEN" ;;
      READER_STORY_RANKING) [[ -n "${READER_SET_STORY_RANKING+x}" ]] && line="$key=${READER_SET_STORY_RANKING/#0/}" ;;
      READER_DISCOVER) [[ -n "${READER_SET_DISCOVER+x}" ]] && line="$key=${READER_SET_DISCOVER/#0/}" ;;
    esac
    printf '%s\n' "$line"
  done
}

flag_changes() { # live and target flag blocks -> "KEY:old->new" list, or "none"
  local changes
  changes="$(diff <(printf '%s\n' "$1") <(printf '%s\n' "$2") | sed -n 's/^> //p' | while IFS= read -r line; do
    printf '%s:%s->%s,' "${line%%=*}" "$(sed -n "s/^${line%%=*}=//p" <<<"$1")" "${line#*=}"
  done)"
  printf '%s\n' "${changes:-none}" | sed 's/,$//'
}

# A build with story ranking on is shipped only when the Reader can serve it: the live (bind-mounted) Caddyfile
# has the trusted story route and the sidecar answers /healthz from inside the Reader. Read-only.
story_ranking_ready() { # gate flags
  [[ "$(sed -n 's/^READER_STORY_RANKING=//p' <<<"$2")" == 1 ]] || return 0
  local upstream
  upstream="$(container_env "$READER_CONTAINER" STORY_RANKER_UPSTREAM)"
  grep -q '^@storyRank {$' "$(caddy_source)" || die "$1" STORY_RANKER_ROUTE_MISSING_RUN_UPDATE_CADDY
  docker exec "$READER_CONTAINER" wget -qO- -T 5 "http://${upstream:-story-ranker:8787}/healthz" 2>/dev/null | grep -q '"status":"ok"' \
    || die "$1" STORY_RANKER_NOT_READY
  gate STORY_RANKER_READY PASS
}

# Same for Discover: the live Caddyfile has the trusted discover route and the sidecar answers /healthz from inside
# the Reader. Read-only.
discover_ready() { # gate flags
  [[ "$(sed -n 's/^READER_DISCOVER=//p' <<<"$2")" == 1 ]] || return 0
  local upstream
  upstream="$(container_env "$READER_CONTAINER" DISCOVER_UPSTREAM)"
  grep -q '^@discoverHeadlines {$' "$(caddy_source)" || die "$1" DISCOVER_ROUTE_MISSING_RUN_UPDATE_CADDY
  docker exec "$READER_CONTAINER" wget -qO- -T 5 "http://${upstream:-discover-headlines:8796}/healthz" 2>/dev/null | grep -q '"status":"ok"' \
    || die "$1" DISCOVER_NOT_READY
  gate DISCOVER_READY PASS
}

# Strictly read-only.
preflight_reader() {
  require_source
  local summary reader_svc flags
  [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$READER_CONTAINER")" == "$PROJECT" ]] || die PREFLIGHT_READER READER_PROJECT_MISMATCH
  reader_svc="$(reader_service)"
  python3 - "$(src_deploy release-governance/policy.json)" "$PROJECT" "$reader_svc" <<'PY' || die PREFLIGHT_READER SERVICE_NOT_IN_POLICY
import json, sys
allowed = {(i["project"], i["service"]) for i in json.load(open(sys.argv[1]))["allowed"]}
sys.exit(0 if (sys.argv[2], sys.argv[3]) in allowed else 1)
PY
  docker exec "$READER_CONTAINER" sh -c "wget -qO- http://127.0.0.1:$READER_PORT/ | grep -q 'id=.root.'" || die PREFLIGHT_READER READER_PROBE_FAILS_ON_CURRENT
  summary="$(summary_container)"
  [[ -n "$summary" && "$(wc -l <<<"$summary")" -eq 1 ]] || die PREFLIGHT_READER SUMMARY_CONTAINER_NOT_UNIQUE
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$summary")" == healthy ]] || die PREFLIGHT_READER SUMMARY_NOT_HEALTHY
  local name
  for name in "${PROTECTED_NAMES[@]}"; do
    docker inspect -f '{{.State.Running}}' "$name" | grep -qx true || die PREFLIGHT_READER "PROTECTED_${name}_NOT_RUNNING"
  done
  [[ -n "$(container_env "$READER_CONTAINER" REACTFLUX_BASE_PATH)" ]] || die PREFLIGHT_READER READER_BASE_PATH_UNKNOWN
  flags="$(reader_bundle container | bundle_flags)" || die PREFLIGHT_READER READER_FLAGS_UNDETECTABLE
  gate READER_FLAG_CHANGES "$(flag_changes "$flags" "$(target_flags <<<"$flags")")"
  story_ranking_ready PREFLIGHT_READER "$(target_flags <<<"$flags")"
  discover_ready PREFLIGHT_READER "$(target_flags <<<"$flags")"
  gate READER_SERVICE "$reader_svc"
  gate READER_IMAGE "$(docker inspect -f '{{.Image}}' "$READER_CONTAINER")"
  gate READER_REVISION "$(image_revision "$(docker inspect -f '{{.Image}}' "$READER_CONTAINER")")"
  gate READER_BASE_PATH "$(container_env "$READER_CONTAINER" REACTFLUX_BASE_PATH)"
  echo "$flags"
  gate SUMMARY_IMAGE "$(docker inspect -f '{{.Image}}' "$summary")"
  gate PREFLIGHT_READER PASS
}

build_reader() {
  require_source
  local live flags base summary candidate_flags
  live="$(reader_bundle container | bundle_flags)" || die BUILD_READER READER_FLAGS_UNDETECTABLE
  flags="$(target_flags <<<"$live")"
  base="$(container_env "$READER_CONTAINER" REACTFLUX_BASE_PATH)"
  [[ -n "$base" ]] || die BUILD_READER READER_BASE_PATH_UNKNOWN
  summary="$(summary_container)"
  [[ -n "$summary" && "$(wc -l <<<"$summary")" -eq 1 ]] || die BUILD_READER SUMMARY_CONTAINER_NOT_UNIQUE
  story_ranking_ready BUILD_READER "$flags"
  discover_ready BUILD_READER "$flags"
  if [[ -z "$SKIP_READER_BUILD" ]]; then
    docker build --quiet -f "$SRC/Dockerfile" \
      --build-arg SOURCE_COMMIT="$APPROVED_SHA" \
      --build-arg SOURCE_COMMIT_DATE="$(git -C "$SRC" show -s --format=%cI "$APPROVED_SHA")" \
      --build-arg VITE_BASE_PATH="$base" \
      --build-arg VITE_ARTICLE_INTELLIGENCE_ENABLED="$(sed -n 's/^READER_AI_ENABLED=//p' <<<"$flags")" \
      --build-arg VITE_CONTENT_FALLBACK_READER_BASE_PATH="$(sed -n 's/^READER_RECOVERY_BASE_PATH=//p' <<<"$flags")" \
      --build-arg VITE_WALLHOP_EXTERNAL_OPEN_ENABLED="$(sed -n 's/^READER_WALLHOP_EXTERNAL_OPEN=//p' <<<"$flags")" \
      --build-arg VITE_STORY_CANDIDATE_RANKING="$(sed -n 's/^READER_STORY_RANKING=//p' <<<"$flags")" \
      --build-arg VITE_DISCOVER="$(sed -n 's/^READER_DISCOVER=//p' <<<"$flags")" \
      -t "newsflux-reader:$APPROVED_SHA" "$SRC" >/dev/null
  fi
  [[ "$(image_revision "newsflux-reader:$APPROVED_SHA")" == "$APPROVED_SHA" ]] || die BUILD_READER READER_REVISION_LABEL_MISMATCH
  candidate_flags="$(reader_bundle image "newsflux-reader:$APPROVED_SHA" | bundle_flags)" || die BUILD_READER CANDIDATE_FLAGS_UNDETECTABLE
  [[ "$candidate_flags" == "$flags" ]] || die BUILD_READER CANDIDATE_FLAGS_DIFFER
  {
    echo "$flags"
    echo "READER_FLAG_CHANGES=$(flag_changes "$live" "$flags")"
    echo "READER_BASE_PATH=$base"
    echo "READER_PREVIOUS_IMAGE=$(docker inspect -f '{{.Image}}' "$READER_CONTAINER")"
    echo "READER_CANDIDATE_IMAGE=$(image_id "newsflux-reader:$APPROVED_SHA")"
    echo "SUMMARY_CONTAINER=$(container_name "$summary")"
    echo "SUMMARY_IDENTITY=$(docker inspect -f '{{.Id}} {{.Image}}' "$summary")"
  } >"$READER_ONLY_STATE"
  echo "$flags"
  gate READER_FLAG_CHANGES "$(flag_changes "$live" "$flags")"
  gate READER_IMAGE_ID "$(image_id "newsflux-reader:$APPROVED_SHA")"
  gate BUILD_READER PASS
}

promote_reader_only() {
  require_source
  [[ -f "$READER_ONLY_STATE" ]] || die PROMOTE_READER READER_ONLY_NOT_BUILT
  [[ "$(image_id "newsflux-reader:$APPROVED_SHA")" == "$(state_value READER_CANDIDATE_IMAGE)" ]] || die PROMOTE_READER CANDIDATE_IMAGE_CHANGED
  local candidate_flags
  candidate_flags="$(reader_bundle image "newsflux-reader:$APPROVED_SHA" | bundle_flags)" || die PROMOTE_READER CANDIDATE_FLAGS_UNDETECTABLE
  [[ "$candidate_flags" == "$(recorded_flags)" ]] || die PROMOTE_READER CANDIDATE_FLAGS_DIFFER
  # The Summary is pinned as protected too: a Reader-only release must leave it byte-for-byte identical.
  promote "$(reader_service)" reader --ready-probe "$READER_PROBE" --protected "$(state_value SUMMARY_CONTAINER)"
  gate PROMOTE_READER PASS
}

smoke_reader() {
  require_source
  [[ -f "$READER_ONLY_STATE" ]] || die SMOKE_READER READER_ONLY_NOT_BUILT
  local summary live_flags name reader_svc
  reader_svc="$(reader_service)"
  [[ "$(image_revision "$(docker inspect -f '{{.Image}}' "$READER_CONTAINER")")" == "$APPROVED_SHA" ]] || die SMOKE_READER READER_REVISION
  docker exec "$READER_CONTAINER" sh -c "wget -qO- http://127.0.0.1:$READER_PORT/ | grep -q 'id=.root.'" || die SMOKE_READER READER_NOT_SERVING_APP
  live_flags="$(reader_bundle container | bundle_flags)" || die SMOKE_READER READER_FLAGS_UNDETECTABLE
  [[ "$live_flags" == "$(recorded_flags)" ]] || die SMOKE_READER READER_FLAGS_CHANGED
  story_ranking_ready SMOKE_READER "$live_flags"
  discover_ready SMOKE_READER "$live_flags"
  summary="$(summary_container)"
  [[ "$(docker inspect -f '{{.Id}} {{.Image}}' "$summary")" == "$(state_value SUMMARY_IDENTITY)" ]] || die SMOKE_READER SUMMARY_CHANGED
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$summary")" == healthy ]] || die SMOKE_READER SUMMARY_NOT_HEALTHY
  docker exec "$READER_CONTAINER" wget -qO- http://summary-api:8788/healthz | grep -q '"ok"' || die SMOKE_READER SUMMARY_UNREACHABLE_FROM_READER
  for name in "${PROTECTED_NAMES[@]}"; do
    docker inspect -f '{{.State.Running}}' "$name" | grep -qx true || die SMOKE_READER "PROTECTED_${name}_DOWN"
  done
  {
    echo "APPROVED_SHA=$APPROVED_SHA"
    echo "READER=$READER_CONTAINER $(docker inspect -f '{{.Image}} {{.State.Status}}' "$READER_CONTAINER")"
    echo "READER_PREVIOUS_IMAGE=$(state_value READER_PREVIOUS_IMAGE)"
    echo "$live_flags"
    echo "READER_FLAG_CHANGES=$(state_value READER_FLAG_CHANGES)"
    echo "SUMMARY_UNCHANGED=$(container_name "$summary") $(docker inspect -f '{{.Image}} {{.State.Health.Status}}' "$summary")"
    for name in "${PROTECTED_NAMES[@]}"; do echo "PROTECTED=$name $(docker inspect -f '{{.Id}} {{.Image}}' "$name")"; done
    echo "READER_MANIFEST_SHA256=$(sha256sum "$RELEASE_DIR/$reader_svc/manifest.json" | cut -d' ' -f1)"
  } >"$RELEASE_DIR/receipt-reader.txt"
  cat "$RELEASE_DIR/receipt-reader.txt"
  gate SMOKE_READER PASS
  echo "ROLLBACK=sudo -E APPROVED_SHA=$APPROVED_SHA bash $(src_deploy release-governance/ai-functional-release.sh) rollback-reader"
}

case "${1:-}" in
  prepare) prepare ;;
  bundle-flags) bundle_flags || die BUNDLE_FLAGS FLAGS_UNDETECTABLE ;;
  preflight-reader) preflight_reader ;;
  build-reader) build_reader ;;
  promote-reader-only) promote_reader_only ;;
  smoke-reader) smoke_reader ;;
  reader)
    prepare; preflight_reader; build_reader
    promote_reader_only || { gate READER "STOPPED_AT_PROMOTE_READER"; exit 1; }
    smoke_reader ;;
  preflight) preflight ;;
  build) build ;;
  promote-summary) require_source; promote "$SUMMARY_SERVICE" summary ;;
  update-caddy) update_caddy ;;
  promote-reader) require_source; promote "$(reader_service)" reader --ready-probe "$READER_PROBE" ;;
  smoke) smoke ;;
  s5-attestation-path) require_source; echo "$S5_KEY_ATTESTATION" ;;
  s5-preflight) s5_preflight ;;
  d1-preflight) d1_preflight ;;
  enable-s5) enable_s5 ;;
  disable-s5) require_source
    if [[ "$RELEASE_MODE" == d1 ]]; then release_tool rollback --manifest "$D1_DIR/manifest.json"
    else release_tool rollback --manifest "$RELEASE_DIR/s5-enable/manifest.json"; fi ;;
  preflight-summary-addresses) preflight_summary_addresses ;;
  summary-addresses) summary_addresses ;;
  rollback-summary-addresses) rollback_summary_addresses ;;
  rollback-summary) require_source; release_tool rollback --manifest "$RELEASE_DIR/$SUMMARY_SERVICE/manifest.json" ;;
  rollback-reader) require_source; release_tool rollback --manifest "$RELEASE_DIR/$(reader_service)/manifest.json" ;;
  rollback-caddy) rollback_caddy ;;
  all)
    prepare; preflight; build
    promote "$SUMMARY_SERVICE" summary || { gate ALL "STOPPED_AT_PROMOTE_SUMMARY"; exit 1; }
    update_caddy
    promote "$(reader_service)" reader --ready-probe "$READER_PROBE" || { gate ALL "STOPPED_AT_PROMOTE_READER"; exit 1; }
    smoke ;;
  *) sed -n '2,/^# Scope:/p' "$0" | sed '$d'; exit 2 ;;
esac
