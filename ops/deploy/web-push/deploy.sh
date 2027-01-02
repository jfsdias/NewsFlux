#!/usr/bin/env bash
# Owner-run only. Export the four READING_SIGNALS network/URL/origin settings,
# WEB_PUSH_VAPID_SUBJECT and APPROVED_SHA. Run secrets, preflight, deploy, smoke.
# After Miniflux moved, also export READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS: subscriptions made at the former
# address follow the owner, and devices that still send it keep working.
set +x
set -euo pipefail
umask 077

STATE_ROOT="${WEB_PUSH_STATE_ROOT:-/dockerdata/compose/newsflux-web-push}"
SECRET_DIR=/root/.newsflux-secrets/web-push
REPO_URL="${NEWSFLUX_REPO_URL:-https://github.com/jfsdias/NewsFlux.git}"
READER_CONTAINER="${NEWSFLUX_READER_CONTAINER:-newsflux}"
HEALTH_TIMEOUT="${WEB_PUSH_HEALTH_TIMEOUT:-90}"
PROJECT=newsflux-web-push
CONTAINER="$PROJECT"
COMMAND="${1:-}"
SIDECAR_IP="${WEB_PUSH_READER_IP:-10.254.254.27}"

die() { echo "GATE=BLOCKED STEP=$1 CODE=$2"; exit 1; }
gate() { echo "$1=$2"; }

[[ "$COMMAND" =~ ^(secrets|preflight|deploy|smoke|rollback|status)$ ]] || die USAGE COMMAND_REQUIRED
[[ "$EUID" == 0 ]] || die PREFLIGHT ROOT_REQUIRED
mkdir -p "$STATE_ROOT"
chmod 0700 "$STATE_ROOT"
exec 9>"$STATE_ROOT/deploy.lock"
flock -n 9 || die PREFLIGHT LOCK_BUSY

if [[ "$COMMAND" == secrets ]]; then
  install -d -m 0700 -o root -g root "$SECRET_DIR" "$SECRET_DIR/runtime"
  temp="$(mktemp "$SECRET_DIR/.new.XXXXXXXX")"
  trap 'rm -f "$temp"' EXIT
  pem="$SECRET_DIR/vapid_private_key.pem"
  token="$SECRET_DIR/miniflux_api_key"
  if [[ ! -e "$pem" ]]; then
    openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null |
      openssl pkcs8 -topk8 -nocrypt >"$temp" 2>/dev/null || die SECRETS GENERATION_FAILED
    mv "$temp" "$pem"
    gate VAPID_KEY CREATED
  else
    gate VAPID_KEY PRESENT
  fi
  if [[ ! -e "$token" ]]; then
    key=''
    IFS= read -rs key || [[ -n "$key" ]] || die SECRETS MINIFLUX_KEY_EMPTY
    [[ "$key" =~ ^[[:graph:]]+$ ]] || die SECRETS MINIFLUX_KEY_EMPTY_OR_INVALID
    printf '%s\n' "$key" >"$temp"
    unset key
    mv "$temp" "$token"
    gate MINIFLUX_KEY CREATED
  else
    gate MINIFLUX_KEY PRESENT
  fi
  for file in "$pem" "$token"; do
    [[ -f "$file" && -s "$file" && ! -L "$file" ]] || die SECRETS INVALID_FILE
    chown root:root "$file"
    chmod 0600 "$file"
    # Never truncate a bind mount used by a running container.
    install -m 0400 -o 10001 -g 10001 "$file" "$temp"
    mv "$temp" "$SECRET_DIR/runtime/${file##*/}"
  done
  exit 0
fi

docker info >/dev/null 2>&1 || die PREFLIGHT DOCKER_UNAVAILABLE
check_owner() {
  local owner
  owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}/{{index .Config.Labels "com.docker.compose.service"}}' "$CONTAINER" 2>/dev/null)" || die PREFLIGHT CONTAINER_MISSING
  [[ "$owner" == "$PROJECT/web-push" ]] || die PREFLIGHT UNMANAGED_CONTAINER
}

if [[ "$COMMAND" == status ]]; then
  if docker inspect "$CONTAINER" >/dev/null 2>&1; then
    check_owner
    docker inspect -f 'STATE={{.State.Status}} HEALTH={{.State.Health.Status}} IMAGE={{.Image}} REVISION={{index .Config.Labels "org.opencontainers.image.revision"}}' "$CONTAINER"
  else
    echo STATE=absent
  fi
  exit 0
fi

APPROVED_SHA="${APPROVED_SHA:-}"
[[ "$COMMAND" == preflight || "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]] || die PREFLIGHT APPROVED_SHA_INVALID

RELEASE_DIR="$STATE_ROOT/${APPROVED_SHA:0:12}"
SRC="$RELEASE_DIR/source"
compose() {
  docker compose -p "$PROJECT" -f "$SRC/ops/deploy/web-push/compose.yaml" \
    --env-file /dev/null --profile web-push "$@" 2>/dev/null
}
check_sidecar_ip() {
  PREVIOUS_IP="$(python3 -I "$(dirname "${BASH_SOURCE[0]}")/../sidecar_ip.py" \
    "$READER_NETWORK" "$CONTAINER" "$SIDECAR_IP" "$1")" || die "$1" "${PREVIOUS_IP:-SIDECAR_IP_CHECK_FAILED}"
}
# Validate the rendered config, since an older checkout can silently ignore the IP.
check_compose_ip() {
  compose config --format json | python3 -I -c '
import json, sys
config = json.load(sys.stdin)
endpoint = config["services"]["web-push"]["networks"]["reader_private"]
sys.exit(not (config["networks"]["reader_private"]["name"] == sys.argv[1]
              and endpoint.get("ipv4_address", "") == sys.argv[2]
              and "web-push" in endpoint["aliases"]))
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
validate_settings() {
  local step="$1"
  READER_NETWORK="${READING_SIGNALS_READER_NETWORK:-}"
  EGRESS_NETWORK="${READING_SIGNALS_EGRESS_NETWORK:-}"
  MINIFLUX_URL="${READING_SIGNALS_MINIFLUX_BASE_URL:-}"
  FORMER_URLS="${READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS:-}"
  ORIGINS="${READING_SIGNALS_ALLOWED_WEB_ORIGINS:-}"
  NETWORK_RE='^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$'
  HTTPS_HOST_RE='^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'
  [[ "$READER_NETWORK" =~ $NETWORK_RE ]] || die "$step" READER_NETWORK_INVALID
  [[ "$EGRESS_NETWORK" =~ $NETWORK_RE ]] || die "$step" EGRESS_NETWORK_INVALID
  [[ "$READER_NETWORK" != "$EGRESS_NETWORK" ]] || die "$step" NETWORKS_MUST_DIFFER
  [[ "${MINIFLUX_URL%/}" =~ $HTTPS_HOST_RE ]] || die "$step" MINIFLUX_URL_INVALID
  IFS=',' read -r -a former_list <<<"$FORMER_URLS"
  for former in ${former_list[@]+"${former_list[@]}"}; do
    [[ "$former" =~ $HTTPS_HOST_RE ]] || die "$step" FORMER_MINIFLUX_URLS_INVALID
  done
  IFS=',' read -r -a origin_list <<<"$ORIGINS"
  (( ${#origin_list[@]} > 0 )) || die "$step" ORIGINS_INVALID
  for origin in "${origin_list[@]}"; do
    [[ "$origin" =~ $HTTPS_HOST_RE ]] || die "$step" ORIGINS_INVALID
  done
  docker network inspect "$READER_NETWORK" >/dev/null 2>&1 || die "$step" READER_NETWORK_MISSING
  docker network inspect "$EGRESS_NETWORK" >/dev/null 2>&1 || die "$step" EGRESS_NETWORK_MISSING
  # The Reader Caddy is the only peer allowed to assert HTTPS. Its address must be fixed (IPAM-configured),
  # or a Reader release could hand the trusted IP to another container.
  TRUSTED_IP="$(docker inspect -f "{{with index .NetworkSettings.Networks \"$READER_NETWORK\"}}{{if .IPAMConfig}}{{.IPAMConfig.IPv4Address}}{{end}}{{end}}" "$READER_CONTAINER" 2>/dev/null || true)"
  [[ "$TRUSTED_IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die "$step" READER_IP_NOT_FIXED
  if docker inspect "$CONTAINER" >/dev/null 2>&1; then check_owner; fi
  [[ "${WEB_PUSH_VAPID_SUBJECT:-}" =~ ^(mailto:[^@[:space:]]+@[^@[:space:]]+|https://[^[:space:]]+)$ ]] || die "$step" SUBJECT_INVALID
  for name in vapid_private_key.pem miniflux_api_key; do
    cmp -s "$SECRET_DIR/$name" "$SECRET_DIR/runtime/$name" || die "$step" RUN_SECRETS
  done
}
do_rollback() {
  local mode="${1:-manual}" var
  PREVIOUS_IMAGE="none"
  [[ -f "$RELEASE_DIR/previous-image" ]] && PREVIOUS_IMAGE="$(head -n 1 "$RELEASE_DIR/previous-image")"
  if [[ "$PREVIOUS_IMAGE" == none || -z "$PREVIOUS_IMAGE" ]]; then
    if [[ "$mode" == manual ]] || docker inspect "$CONTAINER" >/dev/null 2>&1; then
      check_owner
      [[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$CONTAINER")" == "$APPROVED_SHA" ]] || die PREFLIGHT REVISION_MISMATCH
      docker stop "$CONTAINER" >/dev/null || die ROLLBACK STOP_FAILED
      docker rm "$CONTAINER" >/dev/null || die ROLLBACK REMOVE_FAILED
    fi
    rm -f "$STATE_ROOT/CURRENT"
    gate ROLLBACK_WEB_PUSH PASS
    return 0
  fi
  [[ -d "$SRC" ]] || die ROLLBACK RELEASE_NOT_APPLIED
  [[ "$PREVIOUS_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]] || die ROLLBACK PREVIOUS_IMAGE_INVALID
  docker image inspect "$PREVIOUS_IMAGE" >/dev/null 2>&1 || die ROLLBACK PREVIOUS_IMAGE_MISSING
  for var in READING_SIGNALS_READER_NETWORK READING_SIGNALS_EGRESS_NETWORK \
    READING_SIGNALS_MINIFLUX_BASE_URL READING_SIGNALS_ALLOWED_WEB_ORIGINS WEB_PUSH_VAPID_SUBJECT; do
    [[ -n "${!var:-}" ]] || die ROLLBACK "MISSING_${var}"
  done
  validate_settings ROLLBACK
  SIDECAR_IP="$(head -n 1 "$RELEASE_DIR/previous-ip")" || die ROLLBACK PREVIOUS_IP_MISSING
  [[ -n "$SIDECAR_IP" ]] || die ROLLBACK PREVIOUS_IP_MISSING
  if [[ "$SIDECAR_IP" == dynamic ]]; then SIDECAR_IP="${WEB_PUSH_READER_IP:-10.254.254.27}"; fi
  check_sidecar_ip ROLLBACK
  export WEB_PUSH_IMAGE="$PREVIOUS_IMAGE" WEB_PUSH_READER_IP="$SIDECAR_IP" WEB_PUSH_TRUSTED_PROXY_IPS="$TRUSTED_IP"
  export READING_SIGNALS_MINIFLUX_BASE_URL="${MINIFLUX_URL%/}" READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS="$FORMER_URLS"
  check_compose_ip ROLLBACK
  compose up -d --no-build web-push >/dev/null || die ROLLBACK COMPOSE_UP_FAILED
  wait_healthy
  [[ "$health" == healthy ]] || die ROLLBACK "HEALTH_${health:-TIMEOUT}"
  [[ "$(docker inspect -f '{{.Image}}' "$CONTAINER")" == "$PREVIOUS_IMAGE" ]] || die ROLLBACK RUNNING_IMAGE_MISMATCH
  rm -f "$STATE_ROOT/CURRENT"
  gate ROLLBACK_WEB_PUSH PASS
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
  rollback_output="$(set -e; do_rollback auto 2>&1)"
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
  do_rollback manual
  exit 0
fi
if [[ "$COMMAND" == smoke ]]; then
  check_owner
  [[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$CONTAINER")" == "$APPROVED_SHA" ]] || die PREFLIGHT REVISION_MISMATCH
  # Share Caddy's network namespace for trusted HTTPS. Mount only
  # the read-only Miniflux token, never passing credentials in argv or stdout.
  image="$(docker inspect -f '{{.Image}}' "$CONTAINER")"
  network="${READING_SIGNALS_READER_NETWORK:-}"
  [[ "$network" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$ ]] || die SMOKE NETWORK_INVALID
  ip="$(docker inspect -f "{{with index .NetworkSettings.Networks \"$network\"}}{{.IPAddress}}{{end}}" "$CONTAINER")"
  [[ "$ip" == "$SIDECAR_IP" ]] || die SMOKE ENDPOINT_MISMATCH
  reader_ip="$(docker inspect -f "{{with index .NetworkSettings.Networks \"$network\"}}{{.IPAddress}}{{end}}" "$READER_CONTAINER")"
  [[ -n "$reader_ip" ]] || die SMOKE READER_NETWORK_MISSING
  docker exec "$CONTAINER" python -c '
import json, os, sys
env = os.environ
if env["WEB_PUSH_TRUSTED_PROXY_IPS"] != sys.argv[1]:
    sys.exit(1)
print(json.dumps([env["WEB_PUSH_MINIFLUX_URL"], env["NEWSFLUX_AI_ALLOWED_WEB_ORIGINS"].split(",")[0]]))
' "$reader_ip" 2>/dev/null | docker run --rm -i --network "container:$READER_CONTAINER" --read-only --cap-drop ALL \
    --mount "type=bind,src=$SECRET_DIR/runtime/miniflux_api_key,dst=/run/token,readonly" \
    --security-opt no-new-privileges "$image" python -c '
import http.client, json, re, sys
url, origin = json.load(sys.stdin)
with open("/run/token") as secret:
    token = secret.read().strip()
headers = {"Origin": origin, "X-Forwarded-Proto": "https", "X-NewsFlux-Miniflux-Server": url}
def probe(method, path, extra):
    conn = http.client.HTTPConnection(sys.argv[1], 8790, timeout=10)
    conn.request(method, path, headers=headers | extra)
    return conn.getresponse()
response = probe("GET", "/v1/key", {"X-Miniflux-API-Key": token})
if response.status != 200 or not re.fullmatch(r"[A-Za-z0-9_-]{87}", json.load(response)["publicKey"]):
    sys.exit(1)
sys.exit(probe("PUT", "/v1/subscription", {}).status not in (401, 403))
' "$ip" >/dev/null 2>&1 || die SMOKE PROBE_FAILED
  gate SMOKE_WEB_PUSH PASS
  exit 0
fi

validate_settings PREFLIGHT
check_sidecar_ip PREFLIGHT
gate SIDECAR_IP "$SIDECAR_IP"
gate PREFLIGHT PASS
gate TRUSTED_PROXY_IP "$TRUSTED_IP"
if [[ "$COMMAND" == preflight ]]; then exit 0; fi

# --- source at the approved commit -----------------------------------------------------------------------
mkdir -p "$RELEASE_DIR"
chmod 0700 "$STATE_ROOT" "$RELEASE_DIR"
if [[ ! -d "$SRC/.git" ]]; then
  git clone -q --no-checkout "$REPO_URL" "$SRC" 2>/dev/null || die SOURCE CLONE_FAILED
  git -C "$SRC" checkout -q --detach "$APPROVED_SHA" || die SOURCE CHECKOUT_FAILED
fi
[[ "$(git -C "$SRC" rev-parse HEAD)" == "$APPROVED_SHA" ]] || die SOURCE HEAD_MISMATCH
changes="$(git -C "$SRC" status --porcelain --ignored)" || die SOURCE STATUS_FAILED
[[ -z "$changes" ]] || die SOURCE NOT_CLEAN
gate SOURCE PASS

# --- image built from that commit only -------------------------------------------------------------------
IMAGE_ID="$(docker build -q -f "$SRC/services/web_push/Dockerfile" \
  --label "org.opencontainers.image.revision=$APPROVED_SHA" \
  -t "$PROJECT:${APPROVED_SHA:0:12}" "$SRC")" || die BUILD BUILD_FAILED
[[ "$IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || die BUILD IMAGE_ID_INVALID
gate BUILD PASS
gate IMAGE "$IMAGE_ID"

export WEB_PUSH_IMAGE="$IMAGE_ID" WEB_PUSH_READER_IP="$SIDECAR_IP" WEB_PUSH_TRUSTED_PROXY_IPS="$TRUSTED_IP"
export READING_SIGNALS_MINIFLUX_BASE_URL="${MINIFLUX_URL%/}" READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS="$FORMER_URLS"
check_sidecar_ip DEPLOY
RUNNING_BEFORE="$(docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"
PREVIOUS_IMAGE="$RUNNING_BEFORE"
if [[ "$PREVIOUS_IMAGE" == "$IMAGE_ID" && -s "$RELEASE_DIR/previous-image" ]]; then
  PREVIOUS_IMAGE="$(head -n 1 "$RELEASE_DIR/previous-image")"
  gate REAPPLY ROLLBACK_TARGET_KEPT
else
  printf '%s\n' "$PREVIOUS_IP" >"$RELEASE_DIR/previous-ip"
fi
printf '%s\n' "${PREVIOUS_IMAGE:-none}" >"$RELEASE_DIR/previous-image"
ROLLBACK_HINT="ROLLBACK=sudo -E APPROVED_SHA=$APPROVED_SHA bash $SRC/ops/deploy/web-push/deploy.sh rollback"

check_compose_ip DEPLOY
compose up -d --no-build web-push >/dev/null || fail_after_touch DEPLOY COMPOSE_UP_FAILED
wait_healthy
[[ "$health" == healthy ]] || fail_after_touch DEPLOY HEALTH_FAILED
[[ "$(docker inspect -f '{{.Image}}' "$CONTAINER")" == "$IMAGE_ID" ]] || fail_after_touch DEPLOY RUNNING_IMAGE_MISMATCH
printf '%s\n' "$APPROVED_SHA" >"$STATE_ROOT/CURRENT"
gate DEPLOY_WEB_PUSH PASS
