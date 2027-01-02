#!/usr/bin/env bash
# NF-E08 reading-signals sidecar (ADR 0002): owner-run apply / rollback / status on the OMV.
#
#   sudo -E APPROVED_SHA=<40-hex> \
#     [READING_SIGNALS_READER_IP=10.254.254.30] \
#     READING_SIGNALS_READER_NETWORK=<private network shared by the Reader Caddy and the Summary API> \
#     READING_SIGNALS_EGRESS_NETWORK=<network the Summary API uses to reach Miniflux> \
#     READING_SIGNALS_MINIFLUX_BASE_URL=https://<miniflux host> \
#     [READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS=https://<host Miniflux moved from>] \
#     READING_SIGNALS_ALLOWED_WEB_ORIGINS=https://<newsflux host> \
#     bash deploy.sh preflight | apply | rollback | status | backup
#
# apply: clone the approved commit, build the sidecar image from it, take the one trusted proxy IP from the
# Reader's fixed address on the private network, write a 0600 env file, start the "reading-signals" profile
# and wait until the container is healthy. Nothing else on the host changes; the Caddy route ships with
# ai-functional-release.sh update-caddy.
# rollback: redeploy the image that ran before this apply (saved in previous-image) with the previous IP policy and
# wait until it is healthy. When nothing ran before (previous-image is "none"), stop and remove the sidecar
# container instead. The data volume is kept; deleting it is a separate, explicit
# `docker volume rm newsflux-reading-signals_reading_signals_data`.
# backup: take an online SQLite backup of both databases now (no downtime, no APPROVED_SHA needed) into the data
# volume under /data/backups, keeping the newest READING_SIGNALS_BACKUP_KEEP (default 7) of each; the CLI prints one
# path per line and this script answers one BACKUP_FILE= line per file. The sidecar also takes one daily by itself.
# A release that upgrades a database schema first saves a pre-migration-v<N>-<time>.sqlite3 snapshot there.
# Schema upgrades only add objects and the sidecar records the version in `PRAGMA user_version`, which older
# images ignore, so `rollback` keeps working across a migration. See services/reading_signals/README.md (Backups).
set -euo pipefail
umask 077

STATE_ROOT="${READING_SIGNALS_STATE_ROOT:-/dockerdata/compose/newsflux-reading-signals}"
REPO_URL="${NEWSFLUX_REPO_URL:-https://github.com/jfsdias/NewsFlux.git}"
READER_CONTAINER="${NEWSFLUX_READER_CONTAINER:-newsflux}"
HEALTH_TIMEOUT="${READING_SIGNALS_HEALTH_TIMEOUT:-90}"
PROJECT=newsflux-reading-signals
CONTAINER=newsflux-reading-signals
COMMAND="${1:-}"
SIDECAR_IP="${READING_SIGNALS_READER_IP:-10.254.254.30}"

die() { echo "GATE=BLOCKED STEP=$1 CODE=$2"; exit 1; }
gate() { echo "$1=$2"; }

check_sidecar_ip() {
  PREVIOUS_IP="$(python3 -I "$(dirname "${BASH_SOURCE[0]}")/../sidecar_ip.py" \
    "$READER_NETWORK" "$CONTAINER" "$SIDECAR_IP" "$1")" || die "$1" "${PREVIOUS_IP:-SIDECAR_IP_CHECK_FAILED}"
}

[[ "$COMMAND" =~ ^(preflight|apply|rollback|status|backup)$ ]] || die USAGE COMMAND_REQUIRED
if [[ "$COMMAND" == backup ]]; then
  docker inspect "$CONTAINER" >/dev/null 2>&1 || die BACKUP SIDECAR_NOT_RUNNING
  BACKUP_FILES="$(docker exec "$CONTAINER" python -m services.reading_signals.maintenance backup)" || die BACKUP BACKUP_FAILED
  gate BACKUP PASS
  while IFS= read -r file; do
    [[ -n "$file" ]] && gate BACKUP_FILE "$file"
  done <<< "$BACKUP_FILES"
  exit 0
fi
if [[ "$COMMAND" == status ]]; then
  if docker inspect "$CONTAINER" >/dev/null 2>&1; then
    docker inspect -f 'STATE={{.State.Status}} HEALTH={{if .State.Health}}{{.State.Health.Status}}{{end}} IMAGE={{.Image}} REVISION={{index .Config.Labels "org.opencontainers.image.revision"}}' "$CONTAINER"
  else
    echo "STATE=absent"
  fi
  exit 0
fi

APPROVED_SHA="${APPROVED_SHA:-}"
[[ "$COMMAND" == preflight || "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]] || die PREFLIGHT APPROVED_SHA_INVALID
RELEASE_DIR="$STATE_ROOT/${APPROVED_SHA:0:12}"
SRC="$RELEASE_DIR/source"
ENV_FILE="$RELEASE_DIR/reading-signals.env"
COMPOSE_ENV_FILE="$ENV_FILE"
compose() (
  # The release file must win over caller overrides, especially during rollback.
  unset READING_SIGNALS_READER_IP READING_SIGNALS_IMAGE READING_SIGNALS_READER_NETWORK READING_SIGNALS_TRUSTED_PROXY_IPS
  docker compose -p "$PROJECT" -f "$SRC/ops/deploy/reading-signals/compose.yaml" \
    --env-file "$COMPOSE_ENV_FILE" --profile reading-signals "$@"
)
# Validate the rendered config, since an older checkout can silently ignore the IP.
check_compose_ip() {
  compose config --format json | python3 -I -c '
import json, sys
config = json.load(sys.stdin)
endpoint = config["services"]["reading-signals"]["networks"]["reader_private"]
sys.exit(not (config["networks"]["reader_private"]["name"] == sys.argv[1]
              and endpoint.get("ipv4_address", "") == sys.argv[2]
              and "reading-signals" in endpoint["aliases"]))
' "$READER_NETWORK" "$SIDECAR_IP" 2>/dev/null || die "$1" COMPOSE_READER_ENDPOINT_MISMATCH
}
wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  health=""
  while (( SECONDS < deadline )); do
    health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$CONTAINER" 2>/dev/null || true)"
    [[ "$health" == healthy || "$health" == unhealthy ]] && break
    sleep 2
  done
}

do_rollback() {
  [[ -f "$ENV_FILE" && -d "$SRC" ]] || die ROLLBACK RELEASE_NOT_APPLIED
  PREVIOUS_IMAGE="none"
  [[ -f "$RELEASE_DIR/previous-image" ]] && PREVIOUS_IMAGE="$(head -n 1 "$RELEASE_DIR/previous-image")"
  if [[ "$PREVIOUS_IMAGE" == none || -z "$PREVIOUS_IMAGE" ]]; then
    # Nothing ran before this release: stop the sidecar. The data volume is kept.
    compose down --remove-orphans >/dev/null || die ROLLBACK COMPOSE_DOWN_FAILED
    docker inspect "$CONTAINER" >/dev/null 2>&1 && die ROLLBACK CONTAINER_STILL_PRESENT
    rm -f "$STATE_ROOT/CURRENT"
    gate ROLLBACK PASS
    gate DATA_VOLUME KEPT
    return 0
  fi
  [[ "$PREVIOUS_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]] || die ROLLBACK PREVIOUS_IMAGE_INVALID
  docker image inspect "$PREVIOUS_IMAGE" >/dev/null 2>&1 || die ROLLBACK PREVIOUS_IMAGE_MISSING
  READER_NETWORK="$(sed -n 's/^READING_SIGNALS_READER_NETWORK=//p' "$ENV_FILE")"
  SIDECAR_IP="$(head -n 1 "$RELEASE_DIR/previous-ip")" || die ROLLBACK PREVIOUS_IP_MISSING
  check_sidecar_ip ROLLBACK
  # Explicitly empty means legacy automatic allocation in Compose.
  [[ "$SIDECAR_IP" != dynamic ]] || SIDECAR_IP=""
  ROLLBACK_ENV="$RELEASE_DIR/reading-signals.rollback.env"
  {
    printf 'READING_SIGNALS_IMAGE=%s\n' "$PREVIOUS_IMAGE"
    printf 'READING_SIGNALS_READER_IP=%s\n' "$SIDECAR_IP"
    grep -Ev '^READING_SIGNALS_(IMAGE|READER_IP)=' "$ENV_FILE"
  } >"$ROLLBACK_ENV"
  chmod 0600 "$ROLLBACK_ENV"
  COMPOSE_ENV_FILE="$ROLLBACK_ENV"
  check_compose_ip ROLLBACK
  compose up -d --no-build >/dev/null || die ROLLBACK COMPOSE_UP_FAILED
  wait_healthy
  [[ "$health" == healthy ]] || die ROLLBACK "HEALTH_${health:-TIMEOUT}"
  [[ "$(docker inspect -f '{{.Image}}' "$CONTAINER")" == "$PREVIOUS_IMAGE" ]] || die ROLLBACK RUNNING_IMAGE_MISMATCH
  rm -f "$STATE_ROOT/CURRENT"
  gate ROLLBACK PASS
  gate IMAGE "$PREVIOUS_IMAGE"
  gate DATA_VOLUME KEPT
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

# --- apply: validate every input before any write ---------------------------------------------------------
READER_NETWORK="${READING_SIGNALS_READER_NETWORK:-}"
EGRESS_NETWORK="${READING_SIGNALS_EGRESS_NETWORK:-}"
MINIFLUX_URL="${READING_SIGNALS_MINIFLUX_BASE_URL:-}"
FORMER_URLS="${READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS:-}"
ORIGINS="${READING_SIGNALS_ALLOWED_WEB_ORIGINS:-}"
NETWORK_RE='^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$'
HTTPS_HOST_RE='^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'
[[ "$READER_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT READER_NETWORK_INVALID
[[ "$EGRESS_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT EGRESS_NETWORK_INVALID
[[ "$READER_NETWORK" != "$EGRESS_NETWORK" ]] || die PREFLIGHT NETWORKS_MUST_DIFFER
[[ "${MINIFLUX_URL%/}" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT MINIFLUX_URL_INVALID
IFS=',' read -r -a former_list <<<"$FORMER_URLS"
for former in ${former_list[@]+"${former_list[@]}"}; do
  [[ "$former" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT FORMER_MINIFLUX_URLS_INVALID
done
IFS=',' read -r -a origin_list <<<"$ORIGINS"
(( ${#origin_list[@]} > 0 )) || die PREFLIGHT ORIGINS_INVALID
for origin in "${origin_list[@]}"; do
  [[ "$origin" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT ORIGINS_INVALID
done
docker network inspect "$READER_NETWORK" >/dev/null 2>&1 || die PREFLIGHT READER_NETWORK_MISSING
docker network inspect "$EGRESS_NETWORK" >/dev/null 2>&1 || die PREFLIGHT EGRESS_NETWORK_MISSING
# The Reader Caddy is the only peer allowed to assert HTTPS. Its address must be fixed (IPAM-configured),
# or a Reader release could hand the trusted IP to another container.
TRUSTED_IP="$(docker inspect -f "{{with index .NetworkSettings.Networks \"$READER_NETWORK\"}}{{if .IPAMConfig}}{{.IPAMConfig.IPv4Address}}{{end}}{{end}}" "$READER_CONTAINER" 2>/dev/null || true)"
[[ "$TRUSTED_IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die PREFLIGHT READER_IP_NOT_FIXED
if docker inspect "$CONTAINER" >/dev/null 2>&1; then
  owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}/{{index .Config.Labels "com.docker.compose.service"}}' "$CONTAINER")"
  [[ "$owner" == "$PROJECT/reading-signals" ]] || die PREFLIGHT CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER
fi
check_sidecar_ip PREFLIGHT
gate SIDECAR_IP "$SIDECAR_IP"
gate PREFLIGHT PASS
gate TRUSTED_PROXY_IP "$TRUSTED_IP"
if [[ "$COMMAND" == preflight ]]; then exit 0; fi

# --- source at the approved commit -----------------------------------------------------------------------
mkdir -p "$RELEASE_DIR"
chmod 0700 "$STATE_ROOT" "$RELEASE_DIR"
if [[ ! -d "$SRC/.git" ]]; then
  git clone -q --no-checkout "$REPO_URL" "$SRC" || die SOURCE CLONE_FAILED
  git -C "$SRC" checkout -q --detach "$APPROVED_SHA" || die SOURCE CHECKOUT_FAILED
fi
[[ "$(git -C "$SRC" rev-parse HEAD)" == "$APPROVED_SHA" ]] || die SOURCE HEAD_MISMATCH
[[ -z "$(git -C "$SRC" status --porcelain)" ]] || die SOURCE NOT_CLEAN
gate SOURCE PASS

# --- image built from that commit only -------------------------------------------------------------------
IMAGE_ID="$(docker build -q -f "$SRC/services/reading_signals/Dockerfile" \
  --label "org.opencontainers.image.revision=$APPROVED_SHA" \
  -t "$PROJECT:${APPROVED_SHA:0:12}" "$SRC")" || die BUILD BUILD_FAILED
[[ "$IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || die BUILD IMAGE_ID_INVALID
gate BUILD PASS
gate IMAGE "$IMAGE_ID"

# --- env file (no secrets: URLs, origins, network names, the image id and the trusted IP) ----------------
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
  printf 'READING_SIGNALS_IMAGE=%s\n' "$IMAGE_ID"
  printf 'READING_SIGNALS_ENABLED=true\n'
  printf 'READING_SIGNALS_TRUSTED_PROXY_IPS=%s\n' "$TRUSTED_IP"
  printf 'READING_SIGNALS_MINIFLUX_BASE_URL=%s\n' "${MINIFLUX_URL%/}"
  printf 'READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS=%s\n' "$FORMER_URLS"
  printf 'READING_SIGNALS_ALLOWED_WEB_ORIGINS=%s\n' "$ORIGINS"
  printf 'READING_SIGNALS_READER_NETWORK=%s\n' "$READER_NETWORK"
  printf 'READING_SIGNALS_READER_IP=%s\n' "$SIDECAR_IP"
  printf 'READING_SIGNALS_EGRESS_NETWORK=%s\n' "$EGRESS_NETWORK"
} >"$ENV_FILE"
chmod 0600 "$ENV_FILE"
printf '%s\n' "${PREVIOUS_IMAGE:-none}" >"$RELEASE_DIR/previous-image"
ROLLBACK_HINT="ROLLBACK=sudo -E APPROVED_SHA=$APPROVED_SHA bash $SRC/ops/deploy/reading-signals/deploy.sh rollback"

# --- start and wait for health ---------------------------------------------------------------------------
check_compose_ip APPLY
compose up -d --no-build >/dev/null || fail_after_touch APPLY COMPOSE_UP_FAILED
wait_healthy
[[ "$health" == healthy ]] || fail_after_touch APPLY "HEALTH_${health:-TIMEOUT}"
[[ "$(docker inspect -f '{{.Image}}' "$CONTAINER")" == "$IMAGE_ID" ]] || fail_after_touch APPLY RUNNING_IMAGE_MISMATCH
printf '%s\n' "$APPROVED_SHA" >"$STATE_ROOT/CURRENT"
gate APPLY PASS
gate PREVIOUS_IMAGE "${PREVIOUS_IMAGE:-none}"
echo "$ROLLBACK_HINT"
