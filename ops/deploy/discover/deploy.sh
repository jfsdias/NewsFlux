#!/usr/bin/env bash
# Discover headlines sidecar (services/discover_headlines, ADR 0004): owner-run preflight / apply / rollback / status.
#
#   sudo -E \
#     [DISCOVER_READER_IP=10.254.254.28] \
#     DISCOVER_READER_NETWORK=<private network shared by the Reader Caddy and the Summary API> \
#     DISCOVER_EGRESS_NETWORK=<network the Summary API uses to reach Miniflux> \
#     [DISCOVER_NEWS_NETWORK=<network with outbound HTTPS to news.google.com; default: the egress network>] \
#     DISCOVER_MINIFLUX_BASE_URL=https://<miniflux host> \
#     [DISCOVER_FORMER_MINIFLUX_BASE_URLS=https://<host Miniflux moved from>; devices that still send it keep working] \
#     DISCOVER_ALLOWED_WEB_ORIGINS=https://<newsflux host> \
#     [DISCOVER_CPUS=0.5] [DISCOVER_MEMORY=256m] [DISCOVER_PIDS=64] \
#     bash deploy.sh preflight
#   sudo -E APPROVED_SHA=<40-hex commit on main> <same variables> bash deploy.sh apply
#   sudo -E APPROVED_SHA=<the applied commit> bash deploy.sh rollback
#   sudo bash deploy.sh status
#
# preflight: read-only. Checks the inputs, the networks, the Reader's fixed IP (the one trusted proxy) and that the
# container name is free or managed by this script. Creates nothing. Ends with PREFLIGHT=PASS, or PREFLIGHT=BLOCKED
# and CODE=<reason>.
# apply: runs the same preflight and refuses unless it passes; clones the approved commit, builds the image from it
# (Python standard library only), replaces the sidecar container, waits until it is healthy, then proves from
# inside the sidecar that news.google.com answers through the pinned, allowlisted client, and that the Reader
# reaches the sidecar. Writes a receipt. The Caddy route ships with ai-functional-release.sh update-caddy and the
# client flag with READER_SET_DISCOVER=1.
# rollback: recreates the sidecar from the image that ran before this apply with its previous IP policy and this apply's other settings, or removes
# the sidecar when nothing ran before. There is no volume, so nothing else is left behind.
# status: state, health, image, revision and limits of the sidecar.
#
# The sidecar is stateless (no volume, read-only root filesystem, in-memory cache only). Only the container named
# below is ever created, replaced or removed; Miniflux, its database, its webhooks, NPM and the NewsFlux containers
# are never changed. The sidecar never writes to Miniflux: it only reads /v1/me to authenticate the caller.
set -euo pipefail
umask 077

STATE_ROOT="${DISCOVER_STATE_ROOT:-/dockerdata/compose/newsflux-discover}"
REPO_URL="${NEWSFLUX_REPO_URL:-https://github.com/jfsdias/NewsFlux.git}"
READER_CONTAINER="${NEWSFLUX_READER_CONTAINER:-newsflux}"
read -r -a PROTECTED_NAMES <<<"${NEWSFLUX_PROTECTED_CONTAINERS:-miniflux miniflux-db}"
HEALTH_TIMEOUT="${DISCOVER_HEALTH_TIMEOUT:-120}"
CONTAINER=newsflux-discover-headlines
ALIAS=discover-headlines # the Caddy default upstream is discover-headlines:8796
PORT=8796
MANAGED_LABEL=org.newsflux.managed-by=discover-deploy
IMAGE_REPO=newsflux-discover-headlines
COMMAND="${1:-}"
SIDECAR_IP="${DISCOVER_READER_IP:-10.254.254.28}"

die() { echo "$1=BLOCKED"; echo "CODE=$2"; exit 1; }
gate() { echo "$1=$2"; }

check_sidecar_ip() {
  PREVIOUS_IP="$(python3 -I "$(dirname "${BASH_SOURCE[0]}")/../sidecar_ip.py" \
    "$READER_NETWORK" "$CONTAINER" "$SIDECAR_IP" "$1")" || die "$1" "${PREVIOUS_IP:-SIDECAR_IP_CHECK_FAILED}"
}

[[ "$COMMAND" =~ ^(preflight|apply|rollback|status)$ ]] || die USAGE COMMAND_REQUIRED

container_label() { docker inspect -f '{{index .Config.Labels "org.newsflux.managed-by"}}' "$CONTAINER" 2>/dev/null || true; }
container_exists() { docker inspect "$CONTAINER" >/dev/null 2>&1; }
protected_identity() {
  local name
  for name in "${PROTECTED_NAMES[@]}"; do
    printf '%s %s\n' "$name" "$(docker inspect -f '{{.Id}} {{.Image}} {{.State.StartedAt}}' "$name" 2>/dev/null || echo absent)"
  done
}

if [[ "$COMMAND" == status ]]; then
  if container_exists; then
    docker inspect -f 'STATE={{.State.Status}} HEALTH={{if .State.Health}}{{.State.Health.Status}}{{end}} IMAGE={{.Image}} REVISION={{index .Config.Labels "org.opencontainers.image.revision"}} NANO_CPUS={{.HostConfig.NanoCpus}} MEMORY_BYTES={{.HostConfig.Memory}}' "$CONTAINER"
  else
    echo "STATE=absent"
  fi
  [[ -f "$STATE_ROOT/CURRENT" ]] && echo "CURRENT_RELEASE=$(head -n 1 "$STATE_ROOT/CURRENT")"
  exit 0
fi

# --- settings shared by preflight and apply ------------------------------------------------------------------
READER_NETWORK="${DISCOVER_READER_NETWORK:-}"
EGRESS_NETWORK="${DISCOVER_EGRESS_NETWORK:-}"
NEWS_NETWORK="${DISCOVER_NEWS_NETWORK:-$EGRESS_NETWORK}"
MINIFLUX_URL="${DISCOVER_MINIFLUX_BASE_URL:-}"
FORMER_URLS="${DISCOVER_FORMER_MINIFLUX_BASE_URLS:-}"
ORIGINS="${DISCOVER_ALLOWED_WEB_ORIGINS:-}"
# A stdlib HTTP server with an in-memory cache of at most 81 small feeds.
CPUS="${DISCOVER_CPUS:-0.5}"
MEMORY="${DISCOVER_MEMORY:-256m}"
PIDS="${DISCOVER_PIDS:-64}"
NETWORK_RE='^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$'
HTTPS_HOST_RE='^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'

# Read-only. Prints gates; exits non-zero with CODE=<reason> on the first blocker.
preflight() {
  [[ "$READER_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT READER_NETWORK_INVALID
  [[ "$EGRESS_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT EGRESS_NETWORK_INVALID
  [[ "$NEWS_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT NEWS_NETWORK_INVALID
  [[ "$READER_NETWORK" != "$EGRESS_NETWORK" ]] || die PREFLIGHT NETWORKS_MUST_DIFFER
  [[ "$READER_NETWORK" != "$NEWS_NETWORK" ]] || die PREFLIGHT NETWORKS_MUST_DIFFER
  [[ "${MINIFLUX_URL%/}" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT MINIFLUX_URL_INVALID
  local former former_list
  IFS=',' read -r -a former_list <<<"$FORMER_URLS"
  for former in ${former_list[@]+"${former_list[@]}"}; do
    [[ "$former" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT FORMER_MINIFLUX_URLS_INVALID
  done
  local origin origin_list
  IFS=',' read -r -a origin_list <<<"$ORIGINS"
  (( ${#origin_list[@]} > 0 )) || die PREFLIGHT ORIGINS_INVALID
  for origin in "${origin_list[@]}"; do
    [[ "$origin" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT ORIGINS_INVALID
  done
  [[ "$CPUS" =~ ^[0-9]+(\.[0-9]+)?$ ]] || die PREFLIGHT CPUS_INVALID
  awk -v c="$CPUS" 'BEGIN { exit !(c > 0 && c <= 2) }' || die PREFLIGHT CPUS_INVALID
  [[ "$MEMORY" =~ ^[1-9][0-9]*[mMgG]$ ]] || die PREFLIGHT MEMORY_INVALID
  [[ "$PIDS" =~ ^[1-9][0-9]*$ ]] || die PREFLIGHT PIDS_INVALID
  local network
  for network in "$READER_NETWORK" "$EGRESS_NETWORK" "$NEWS_NETWORK"; do
    docker network inspect "$network" >/dev/null 2>&1 || die PREFLIGHT "NETWORK_MISSING_$network"
  done
  # The Reader Caddy is the only peer allowed to assert HTTPS. Its address must be fixed (IPAM-configured),
  # or a Reader release could hand the trusted IP to another container.
  TRUSTED_IP="$(docker inspect -f "{{with index .NetworkSettings.Networks \"$READER_NETWORK\"}}{{if .IPAMConfig}}{{.IPAMConfig.IPv4Address}}{{end}}{{end}}" "$READER_CONTAINER" 2>/dev/null || true)"
  [[ "$TRUSTED_IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die PREFLIGHT READER_IP_NOT_FIXED
  if container_exists && [[ "$(container_label)" != "${MANAGED_LABEL#*=}" ]]; then
    die PREFLIGHT CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER
  fi
  check_sidecar_ip PREFLIGHT
  gate SIDECAR_IP "$SIDECAR_IP"
  gate TRUSTED_PROXY_IP "$TRUSTED_IP"
  gate LIMIT_CPUS "$CPUS"
  gate LIMIT_MEMORY "$MEMORY"
  gate LIMIT_PIDS "$PIDS"
  gate NEWS_NETWORK "$NEWS_NETWORK"
  if container_exists; then gate CURRENT_SIDECAR_IMAGE "$(docker inspect -f '{{.Image}}' "$CONTAINER")"
  else gate CURRENT_SIDECAR_IMAGE none; fi
  gate PREFLIGHT PASS
}

if [[ "$COMMAND" == preflight ]]; then
  preflight
  exit 0
fi

APPROVED_SHA="${APPROVED_SHA:-}"
[[ "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]] || die RELEASE APPROVED_SHA_INVALID
RELEASE_DIR="$STATE_ROOT/${APPROVED_SHA:0:12}"
SRC="$RELEASE_DIR/source"
SETTINGS="$RELEASE_DIR/discover.settings"   # deploy settings (networks, limits, image), no secrets
CONTAINER_ENV="$RELEASE_DIR/discover.env"   # container environment, no secrets
setting() { sed -n "s/^$1=//p" "$SETTINGS" | head -n 1; }

wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  health=""
  while (( SECONDS < deadline )); do
    health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$CONTAINER" 2>/dev/null || true)"
    [[ "$health" == healthy || "$health" == unhealthy ]] && break
    sleep 2
  done
}

remove_sidecar() { # only ever the managed sidecar
  container_exists || return 0
  if [[ "$(container_label)" != "${MANAGED_LABEL#*=}" ]]; then
    FAIL_CODE=CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER
    return 2
  fi
  docker rm -f "$CONTAINER" >/dev/null || { FAIL_CODE=REMOVE_FAILED; return 1; }
}

start_sidecar() { # gate image -> the sidecar runs that image with this release's settings
  local network
  local -a ip_args=()
  [[ "$SIDECAR_IP" == dynamic ]] || ip_args=(--ip "$SIDECAR_IP")
  remove_sidecar || return $?
  docker create --name "$CONTAINER" --label "$MANAGED_LABEL" \
    --network "$(setting READER_NETWORK)" --network-alias "$ALIAS" ${ip_args[@]+"${ip_args[@]}"} \
    --user 10001:10001 --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
    --cap-drop ALL --security-opt no-new-privileges:true \
    --cpus "$(setting CPUS)" --memory "$(setting MEMORY)" --memory-swap "$(setting MEMORY)" --pids-limit "$(setting PIDS)" \
    --log-driver json-file --log-opt max-size=2m --log-opt max-file=3 \
    --restart unless-stopped --env-file "$CONTAINER_ENV" "$2" >/dev/null || { FAIL_CODE=CREATE_FAILED; return 1; }
  local -a networks=("$(setting EGRESS_NETWORK)")
  [[ "$(setting NEWS_NETWORK)" != "$(setting EGRESS_NETWORK)" ]] && networks+=("$(setting NEWS_NETWORK)")
  for network in "${networks[@]}"; do
    [[ "$network" == "$(setting READER_NETWORK)" ]] && continue
    docker inspect -f "{{if index .NetworkSettings.Networks \"$network\"}}yes{{end}}" "$CONTAINER" | grep -x yes >/dev/null && continue
    docker network connect "$network" "$CONTAINER" || { FAIL_CODE=NETWORK_CONNECT_FAILED; return 1; }
  done
  docker start "$CONTAINER" >/dev/null || { FAIL_CODE=START_FAILED; return 1; }
  wait_healthy
  [[ "$health" == healthy ]] || { FAIL_CODE="HEALTH_${health:-TIMEOUT}"; return 1; }
  [[ "$(docker inspect -f '{{.Image}}' "$CONTAINER")" == "$2" ]] || { FAIL_CODE=RUNNING_IMAGE_MISMATCH; return 1; }
}

do_rollback() {
  local rc=0
  [[ -f "$SETTINGS" && -f "$CONTAINER_ENV" ]] || die ROLLBACK RELEASE_NOT_APPLIED
  protected_before="$(protected_identity)"
  PREVIOUS_IMAGE="none"
  [[ -f "$RELEASE_DIR/previous-image" ]] && PREVIOUS_IMAGE="$(head -n 1 "$RELEASE_DIR/previous-image")"
  if [[ "$PREVIOUS_IMAGE" == none || -z "$PREVIOUS_IMAGE" ]]; then
    # Nothing ran before this release: remove the sidecar. It has no volume.
    set +e; remove_sidecar; rc=$?; set -e
    [[ "$rc" -eq 0 ]] || die ROLLBACK "$FAIL_CODE"
    container_exists && die ROLLBACK CONTAINER_STILL_PRESENT
    gate SIDECAR absent
  else
    [[ "$PREVIOUS_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]] || die ROLLBACK PREVIOUS_IMAGE_INVALID
    docker image inspect "$PREVIOUS_IMAGE" >/dev/null 2>&1 || die ROLLBACK PREVIOUS_IMAGE_MISSING
    READER_NETWORK="$(setting READER_NETWORK)"
    SIDECAR_IP="$(head -n 1 "$RELEASE_DIR/previous-ip")" || die ROLLBACK PREVIOUS_IP_MISSING
    check_sidecar_ip ROLLBACK
    set +e; start_sidecar ROLLBACK "$PREVIOUS_IMAGE"; rc=$?; set -e
    [[ "$rc" -eq 0 ]] || die ROLLBACK "$FAIL_CODE"
    gate IMAGE "$PREVIOUS_IMAGE"
  fi
  [[ "$(protected_identity)" == "$protected_before" ]] || die ROLLBACK PROTECTED_CONTAINER_CHANGED
  rm -f "$STATE_ROOT/CURRENT"
  gate ROLLBACK PASS
  echo "NEXT=a Reader with READER_DISCOVER=1 now shows Discover as unavailable; to hide it, release the Reader with READER_SET_DISCOVER=0 or roll the Reader back."
}

fail_after_touch() {
  local step="$1" code="$2" rollback_rc=0 rollback_output=""
  local log_file="$RELEASE_DIR/failed-container.log"
  docker logs --tail 200 "$CONTAINER" >"$log_file" 2>&1 || true
  chmod 0600 "$log_file" 2>/dev/null || true
  if [[ "${AUTO_ROLLBACK:-1}" == 0 ]]; then
    rm -f "$STATE_ROOT/CURRENT"
    echo "$ROLLBACK_HINT"
    die "$step" "$code"
  fi
  if [[ "$RUNNING_BEFORE" == "$IMAGE_ID" ]]; then
    # This very version was running: it stays, and going further back is for the owner to decide.
    gate AUTO_ROLLBACK NOT_POSSIBLE
    [[ "${PREVIOUS_IMAGE:-none}" == none || "$PREVIOUS_IMAGE" == "$IMAGE_ID" ]] || echo "$ROLLBACK_HINT"
    die "$step" "$code"
  fi
  gate AUTO_ROLLBACK RUNNING # it can take minutes: nobody should interrupt it
  set +e
  rollback_output="$(set -e; do_rollback 2>&1)"
  rollback_rc=$?
  set -e
  if [[ "$rollback_rc" -eq 0 ]]; then
    gate AUTO_ROLLBACK PASS
  else
    rm -f "$STATE_ROOT/CURRENT"
    gate AUTO_ROLLBACK FAILED
    gate AUTO_ROLLBACK_CODE "$(sed -n 's/^\(.* \)\{0,1\}CODE=\([A-Za-z0-9_]*\)$/\2/p' <<<"$rollback_output" | tail -n 1)"
    echo "$ROLLBACK_HINT"
  fi
  die "$step" "$code"
}

if [[ "$COMMAND" == rollback ]]; then
  do_rollback
  exit 0
fi

# --- apply -----------------------------------------------------------------------------------------------------
preflight
protected_before="$(protected_identity)"

mkdir -p "$RELEASE_DIR"
chmod 0700 "$STATE_ROOT" "$RELEASE_DIR"
if [[ ! -d "$SRC/.git" ]]; then
  ( umask 022; git clone -q --no-checkout "$REPO_URL" "$SRC" ) || die SOURCE CLONE_FAILED
fi
git -C "$SRC" fetch -q origin main || die SOURCE FETCH_FAILED
git -C "$SRC" merge-base --is-ancestor "$APPROVED_SHA" origin/main || die SOURCE APPROVED_SHA_NOT_ON_MAIN
( umask 022; git -C "$SRC" -c advice.detachedHead=false checkout -q --force "$APPROVED_SHA" ) || die SOURCE CHECKOUT_FAILED
[[ "$(git -C "$SRC" rev-parse HEAD)" == "$APPROVED_SHA" ]] || die SOURCE HEAD_MISMATCH
[[ -z "$(git -C "$SRC" status --porcelain)" ]] || die SOURCE NOT_CLEAN
gate SOURCE PASS

IMAGE_ID="$(docker build -q -f "$SRC/services/discover_headlines/Dockerfile" \
  --label "org.opencontainers.image.revision=$APPROVED_SHA" \
  -t "$IMAGE_REPO:${APPROVED_SHA:0:12}" "$SRC")" || die BUILD BUILD_FAILED
[[ "$IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || die BUILD IMAGE_ID_INVALID
gate BUILD PASS
gate IMAGE "$IMAGE_ID"

# Recheck after the build, before replacing the running sidecar.
check_sidecar_ip APPLY
RUNNING_BEFORE="$(docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"
PREVIOUS_IMAGE="$RUNNING_BEFORE"
# Re-applying the release that is already running must not make it its own rollback target.
if [[ "$PREVIOUS_IMAGE" == "$IMAGE_ID" && -s "$RELEASE_DIR/previous-image" ]]; then
  PREVIOUS_IMAGE="$(head -n 1 "$RELEASE_DIR/previous-image")"
  gate REAPPLY ROLLBACK_TARGET_KEPT
else
  printf '%s\n' "$PREVIOUS_IP" >"$RELEASE_DIR/previous-ip"
fi
{
  printf 'SIDECAR_IP=%s\n' "$SIDECAR_IP"
  printf 'READER_NETWORK=%s\n' "$READER_NETWORK"
  printf 'EGRESS_NETWORK=%s\n' "$EGRESS_NETWORK"
  printf 'NEWS_NETWORK=%s\n' "$NEWS_NETWORK"
  printf 'CPUS=%s\n' "$CPUS"
  printf 'MEMORY=%s\n' "$MEMORY"
  printf 'PIDS=%s\n' "$PIDS"
  printf 'IMAGE=%s\n' "$IMAGE_ID"
} >"$SETTINGS"
{
  printf 'NEWSFLUX_AI_MINIFLUX_BASE_URL=%s\n' "${MINIFLUX_URL%/}"
  printf 'NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS=%s\n' "$FORMER_URLS"
  printf 'NEWSFLUX_AI_ALLOWED_WEB_ORIGINS=%s\n' "$ORIGINS"
  printf 'DISCOVER_TRUSTED_PROXY_IPS=%s\n' "$TRUSTED_IP"
} >"$CONTAINER_ENV"
chmod 0600 "$SETTINGS" "$CONTAINER_ENV"
printf '%s\n' "${PREVIOUS_IMAGE:-none}" >"$RELEASE_DIR/previous-image"
ROLLBACK_HINT="ROLLBACK=sudo -E APPROVED_SHA=$APPROVED_SHA bash $SRC/ops/deploy/discover/deploy.sh rollback"

set +e; start_sidecar APPLY "$IMAGE_ID"; start_rc=$?; set -e
if [[ "$start_rc" -eq 2 ]]; then
  die APPLY "$FAIL_CODE"
elif [[ "$start_rc" -ne 0 ]]; then
  fail_after_touch APPLY "$FAIL_CODE"
fi
# Health does not touch the upstream: prove one real fetch through the allowlisted, pinned client from the sidecar.
docker exec "$CONTAINER" python -c 'from services.discover_headlines.editions import WORLD_EDITIONS; from services.discover_headlines.provider import GoogleNewsProvider; assert GoogleNewsProvider().fetch(WORLD_EDITIONS["US"], "TOP", region="WORLD")' \
  >/dev/null 2>&1 || fail_after_touch APPLY NEWS_UPSTREAM_NOT_REACHABLE_FROM_SIDECAR
gate NEWS_UPSTREAM_FROM_SIDECAR PASS
docker exec "$READER_CONTAINER" wget -qO- -T 5 "http://$ALIAS:$PORT/healthz" 2>/dev/null | grep '"status":"ok"' >/dev/null \
  || fail_after_touch APPLY READER_CANNOT_REACH_SIDECAR
gate READER_REACHES_SIDECAR PASS
[[ "$(protected_identity)" == "$protected_before" ]] || { echo "$ROLLBACK_HINT"; die APPLY PROTECTED_CONTAINER_CHANGED; }
printf '%s\n' "$APPROVED_SHA" >"$STATE_ROOT/CURRENT"
{
  echo "APPROVED_SHA=$APPROVED_SHA"
  echo "SIDECAR=$CONTAINER $(docker inspect -f '{{.Image}} {{.State.Health.Status}}' "$CONTAINER")"
  echo "PREVIOUS_IMAGE=${PREVIOUS_IMAGE:-none}"
  echo "SIDECAR_IP=$SIDECAR_IP"
  echo "TRUSTED_PROXY_IP=$TRUSTED_IP"
  echo "NETWORKS=reader:$READER_NETWORK egress:$EGRESS_NETWORK news:$NEWS_NETWORK"
  echo "LIMITS=cpus=$CPUS memory=$MEMORY pids=$PIDS"
  echo "PERSISTENT_STATE=none"
  while IFS= read -r line; do echo "PROTECTED=$line"; done <<<"$protected_before"
} >"$RELEASE_DIR/receipt.txt"
cat "$RELEASE_DIR/receipt.txt"
gate APPLY PASS
echo "$ROLLBACK_HINT"
