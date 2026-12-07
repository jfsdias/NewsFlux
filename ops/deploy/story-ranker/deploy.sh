#!/usr/bin/env bash
# Story candidate ranker sidecar (services/story_ranker): owner-run preflight / apply / rollback / status on the OMV.
#
#   sudo -E \
#     STORY_RANKER_READER_NETWORK=<private network shared by the Reader Caddy and the Summary API> \
#     STORY_RANKER_EGRESS_NETWORK=<network the Summary API uses to reach Miniflux> \
#     STORY_RANKER_MINIFLUX_BASE_URL=https://<miniflux host> \
#     STORY_RANKER_ALLOWED_WEB_ORIGINS=https://<newsflux host> \
#     OLLAMA_BASE_URL=http://<ollama host>:11434 \
#     [STORY_RANKER_OLLAMA_NETWORK=<network from which Ollama is reachable; default: the egress network>] \
#     [STORY_RANKER_CPUS=2] [STORY_RANKER_MEMORY=4g] [STORY_RANKER_PIDS=256] \
#     bash deploy.sh preflight
#   sudo -E APPROVED_SHA=<40-hex commit on main> <same variables> bash deploy.sh apply
#   sudo -E APPROVED_SHA=<the applied commit> bash deploy.sh rollback
#   sudo bash deploy.sh status
#
# preflight: read-only. Checks the inputs, the networks, the Reader's fixed IP (the one trusted proxy), that Ollama
# answers at OLLAMA_BASE_URL from the Ollama network with the frozen embedding model digest (one disposable --rm probe
# container from the running Reader image, no other container, image, network or file is created), and prints free
# memory and CPUs against the limits. Ends with PREFLIGHT=PASS, or PREFLIGHT=BLOCKED and CODE=<reason>.
# apply: runs the same preflight and refuses unless it passes; clones the approved commit, builds the image from it
# (the reranker is downloaded at build; the host needs registry and Hugging Face access for this step), replaces the
# sidecar container, waits until it is healthy, then proves from inside the sidecar that Ollama serves the frozen
# model and that the Reader reaches the sidecar. Writes a receipt. Nothing else on the host changes; the Caddy route
# ships with ai-functional-release.sh update-caddy and the client flag with READER_SET_STORY_RANKING=1.
# rollback: recreates the sidecar from the image that ran before this apply with this apply's settings, or removes
# the sidecar when nothing ran before. No volume exists, so nothing else is left behind.
# status: state, health, image, revision and limits of the sidecar.
#
# The sidecar is stateless (no volume, read-only root filesystem). Only the container named below is ever created,
# replaced or removed; Miniflux, its database, NPM, WallHop and the NewsFlux containers are never changed.
set -euo pipefail
umask 077

STATE_ROOT="${STORY_RANKER_STATE_ROOT:-/dockerdata/compose/newsflux-story-ranker}"
REPO_URL="${NEWSFLUX_REPO_URL:-https://github.com/jfsdias/NewsFlux.git}"
READER_CONTAINER="${NEWSFLUX_READER_CONTAINER:-newsflux}"
read -r -a PROTECTED_NAMES <<<"${NEWSFLUX_PROTECTED_CONTAINERS:-miniflux miniflux-db}"
HEALTH_TIMEOUT="${STORY_RANKER_HEALTH_TIMEOUT:-300}"
MEMINFO="${STORY_RANKER_MEMINFO:-/proc/meminfo}" # test hook; the host's /proc/meminfo in production
CONTAINER=newsflux-story-ranker
ALIAS=story-ranker # the Caddy default upstream is story-ranker:8787
MANAGED_LABEL=org.newsflux.managed-by=story-ranker-deploy
IMAGE_REPO=newsflux-story-ranker
EMBEDDING_MODEL="qwen3-embedding:0.6b"
EMBEDDING_DIGEST=ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d # services/story_ranker/adapters.py
COMMAND="${1:-}"

die() { echo "$1=BLOCKED"; echo "CODE=$2"; exit 1; }
gate() { echo "$1=$2"; }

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
READER_NETWORK="${STORY_RANKER_READER_NETWORK:-}"
EGRESS_NETWORK="${STORY_RANKER_EGRESS_NETWORK:-}"
OLLAMA_NETWORK="${STORY_RANKER_OLLAMA_NETWORK:-$EGRESS_NETWORK}"
MINIFLUX_URL="${STORY_RANKER_MINIFLUX_BASE_URL:-}"
ORIGINS="${STORY_RANKER_ALLOWED_WEB_ORIGINS:-}"
OLLAMA_URL="${OLLAMA_BASE_URL:-}"
# Conservative defaults for a 0.6B CPU reranker (float32 weights ~2.4 GB) plus the Python/torch runtime; override per host.
CPUS="${STORY_RANKER_CPUS:-2}"
MEMORY="${STORY_RANKER_MEMORY:-4g}"
PIDS="${STORY_RANKER_PIDS:-256}"
NETWORK_RE='^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$'
HTTPS_HOST_RE='^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'
OLLAMA_RE='^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'

memory_mb() { # 4g | 4096m -> MiB
  local value="${1%[gGmM]}" unit="${1: -1}"
  case "$unit" in g | G) echo $((value * 1024)) ;; *) echo "$value" ;; esac
}

# Read-only. Prints gates and the host's resources; exits non-zero with CODE=<reason> on the first blocker.
preflight() {
  [[ "$READER_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT READER_NETWORK_INVALID
  [[ "$EGRESS_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT EGRESS_NETWORK_INVALID
  [[ "$OLLAMA_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT OLLAMA_NETWORK_INVALID
  [[ "$READER_NETWORK" != "$EGRESS_NETWORK" ]] || die PREFLIGHT NETWORKS_MUST_DIFFER
  [[ "${MINIFLUX_URL%/}" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT MINIFLUX_URL_INVALID
  [[ "${OLLAMA_URL%/}" =~ $OLLAMA_RE ]] || die PREFLIGHT OLLAMA_BASE_URL_INVALID
  local origin origin_list
  IFS=',' read -r -a origin_list <<<"$ORIGINS"
  (( ${#origin_list[@]} > 0 )) || die PREFLIGHT ORIGINS_INVALID
  for origin in "${origin_list[@]}"; do
    [[ "$origin" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT ORIGINS_INVALID
  done
  [[ "$CPUS" =~ ^[0-9]+(\.[0-9]+)?$ ]] || die PREFLIGHT CPUS_INVALID
  awk -v c="$CPUS" 'BEGIN { exit !(c > 0) }' || die PREFLIGHT CPUS_INVALID
  [[ "$MEMORY" =~ ^[1-9][0-9]*[mMgG]$ ]] || die PREFLIGHT MEMORY_INVALID
  [[ "$PIDS" =~ ^[1-9][0-9]*$ ]] || die PREFLIGHT PIDS_INVALID
  local network
  for network in "$READER_NETWORK" "$EGRESS_NETWORK" "$OLLAMA_NETWORK"; do
    docker network inspect "$network" >/dev/null 2>&1 || die PREFLIGHT "NETWORK_MISSING_$network"
  done
  # The Reader Caddy is the only peer allowed to assert HTTPS. Its address must be fixed (IPAM-configured),
  # or a Reader release could hand the trusted IP to another container.
  TRUSTED_IP="$(docker inspect -f "{{with index .NetworkSettings.Networks \"$READER_NETWORK\"}}{{if .IPAMConfig}}{{.IPAMConfig.IPv4Address}}{{end}}{{end}}" "$READER_CONTAINER" 2>/dev/null || true)"
  [[ "$TRUSTED_IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die PREFLIGHT READER_IP_NOT_FIXED
  if container_exists && [[ "$(container_label)" != "${MANAGED_LABEL#*=}" ]]; then
    die PREFLIGHT CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER
  fi
  gate TRUSTED_PROXY_IP "$TRUSTED_IP"

  # Ollama, from the network the sidecar will use, with the exact model the service verifies at runtime.
  local reader_image tags
  reader_image="$(docker inspect -f '{{.Image}}' "$READER_CONTAINER" 2>/dev/null || true)"
  [[ -n "$reader_image" ]] || die PREFLIGHT READER_NOT_FOUND
  tags="$(docker run --rm --network "$OLLAMA_NETWORK" --user 65534:65534 --read-only --cap-drop ALL \
    --security-opt no-new-privileges:true --entrypoint wget "$reader_image" -qO- -T 10 "${OLLAMA_URL%/}/api/tags" 2>/dev/null)" \
    || die PREFLIGHT OLLAMA_UNREACHABLE
  gate OLLAMA_REACHABLE PASS
  local model
  model="$(python3 -c '
import json, sys
model, digest = sys.argv[1], sys.argv[2]
try:
    tags = json.loads(sys.stdin.read())
except ValueError:
    print("TAGS_INVALID"); sys.exit()
for item in tags.get("models", []) if isinstance(tags, dict) else []:
    if (item.get("name") or item.get("model")) == model:
        found = str(item.get("digest") or "").strip().lower().removeprefix("sha256:")
        print("PASS" if found.startswith(digest) else "DIGEST_MISMATCH"); sys.exit()
print("MODEL_MISSING")
' "$EMBEDDING_MODEL" "$EMBEDDING_DIGEST" <<<"$tags")"
  case "$model" in
    PASS) gate OLLAMA_EMBEDDING_MODEL "$EMBEDDING_MODEL@${EMBEDDING_DIGEST:0:12}" ;;
    MODEL_MISSING) die PREFLIGHT "OLLAMA_MODEL_MISSING_PULL_${EMBEDDING_MODEL}" ;;
    DIGEST_MISMATCH) die PREFLIGHT OLLAMA_MODEL_DIGEST_MISMATCH ;;
    *) die PREFLIGHT OLLAMA_TAGS_INVALID ;;
  esac

  # Resources: the limits must fit what the host has free now.
  local available_mb host_cpus limit_mb
  available_mb="$(awk '/^MemAvailable:/ { printf "%d", $2 / 1024 }' "$MEMINFO")"
  host_cpus="$(getconf _NPROCESSORS_ONLN)"
  limit_mb="$(memory_mb "$MEMORY")"
  gate HOST_MEM_AVAILABLE_MB "${available_mb:-unknown}"
  gate HOST_CPUS "$host_cpus"
  gate HOST_LOADAVG "$(cut -d' ' -f1-3 /proc/loadavg 2>/dev/null || echo unknown)"
  gate LIMIT_MEMORY "$MEMORY"
  gate LIMIT_CPUS "$CPUS"
  gate LIMIT_PIDS "$PIDS"
  [[ "$available_mb" =~ ^[0-9]+$ ]] || die PREFLIGHT HOST_MEMORY_UNKNOWN
  (( available_mb >= limit_mb )) || die PREFLIGHT INSUFFICIENT_FREE_MEMORY
  awk -v c="$CPUS" -v h="$host_cpus" 'BEGIN { exit !(c <= h) }' || die PREFLIGHT CPUS_EXCEED_HOST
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
SETTINGS="$RELEASE_DIR/story-ranker.settings"   # deploy settings (networks, limits, image), no secrets
CONTAINER_ENV="$RELEASE_DIR/story-ranker.env"   # container environment, no secrets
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
  [[ "$(container_label)" == "${MANAGED_LABEL#*=}" ]] || die "$1" CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER
  docker rm -f "$CONTAINER" >/dev/null || die "$1" REMOVE_FAILED
}

start_sidecar() { # gate image -> the sidecar runs that image with this release's settings
  local network
  remove_sidecar "$1"
  docker create --name "$CONTAINER" --label "$MANAGED_LABEL" \
    --network "$(setting READER_NETWORK)" --network-alias "$ALIAS" \
    --user 10001:10001 --read-only --tmpfs /tmp:rw,noexec,nosuid,size=256m \
    --cap-drop ALL --security-opt no-new-privileges:true \
    --cpus "$(setting CPUS)" --memory "$(setting MEMORY)" --memory-swap "$(setting MEMORY)" --pids-limit "$(setting PIDS)" \
    --restart unless-stopped --env-file "$CONTAINER_ENV" "$2" >/dev/null || die "$1" CREATE_FAILED
  for network in "$(setting EGRESS_NETWORK)" "$(setting OLLAMA_NETWORK)"; do
    [[ "$network" == "$(setting READER_NETWORK)" ]] && continue
    docker inspect -f "{{if index .NetworkSettings.Networks \"$network\"}}yes{{end}}" "$CONTAINER" | grep -qx yes && continue
    docker network connect "$network" "$CONTAINER" || die "$1" NETWORK_CONNECT_FAILED
  done
  docker start "$CONTAINER" >/dev/null || die "$1" START_FAILED
  wait_healthy
  [[ "$health" == healthy ]] || die "$1" "HEALTH_${health:-TIMEOUT}"
  [[ "$(docker inspect -f '{{.Image}}' "$CONTAINER")" == "$2" ]] || die "$1" RUNNING_IMAGE_MISMATCH
}

if [[ "$COMMAND" == rollback ]]; then
  [[ -f "$SETTINGS" && -f "$CONTAINER_ENV" ]] || die ROLLBACK RELEASE_NOT_APPLIED
  protected_before="$(protected_identity)"
  PREVIOUS_IMAGE="none"
  [[ -f "$RELEASE_DIR/previous-image" ]] && PREVIOUS_IMAGE="$(head -n 1 "$RELEASE_DIR/previous-image")"
  if [[ "$PREVIOUS_IMAGE" == none || -z "$PREVIOUS_IMAGE" ]]; then
    # Nothing ran before this release: remove the sidecar. It has no volume.
    remove_sidecar ROLLBACK
    container_exists && die ROLLBACK CONTAINER_STILL_PRESENT
    gate SIDECAR absent
  else
    [[ "$PREVIOUS_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]] || die ROLLBACK PREVIOUS_IMAGE_INVALID
    docker image inspect "$PREVIOUS_IMAGE" >/dev/null 2>&1 || die ROLLBACK PREVIOUS_IMAGE_MISSING
    start_sidecar ROLLBACK "$PREVIOUS_IMAGE"
    gate IMAGE "$PREVIOUS_IMAGE"
  fi
  [[ "$(protected_identity)" == "$protected_before" ]] || die ROLLBACK PROTECTED_CONTAINER_CHANGED
  rm -f "$STATE_ROOT/CURRENT"
  gate ROLLBACK PASS
  echo "NEXT=if a Reader with READER_STORY_RANKING=1 is live, Home keeps working (fail-open); to stop the requests too, release the Reader with READER_SET_STORY_RANKING=0 or roll the Reader back."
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

IMAGE_ID="$(docker build -q -f "$SRC/services/story_ranker/Dockerfile" \
  --label "org.opencontainers.image.revision=$APPROVED_SHA" \
  -t "$IMAGE_REPO:${APPROVED_SHA:0:12}" "$SRC")" || die BUILD BUILD_FAILED
[[ "$IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || die BUILD IMAGE_ID_INVALID
gate BUILD PASS
gate IMAGE "$IMAGE_ID"

PREVIOUS_IMAGE="$(docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"
# Re-applying the release that is already running must not make it its own rollback target.
if [[ "$PREVIOUS_IMAGE" == "$IMAGE_ID" && -s "$RELEASE_DIR/previous-image" ]]; then
  PREVIOUS_IMAGE="$(head -n 1 "$RELEASE_DIR/previous-image")"
  gate REAPPLY ROLLBACK_TARGET_KEPT
fi
{
  printf 'READER_NETWORK=%s\n' "$READER_NETWORK"
  printf 'EGRESS_NETWORK=%s\n' "$EGRESS_NETWORK"
  printf 'OLLAMA_NETWORK=%s\n' "$OLLAMA_NETWORK"
  printf 'CPUS=%s\n' "$CPUS"
  printf 'MEMORY=%s\n' "$MEMORY"
  printf 'PIDS=%s\n' "$PIDS"
  printf 'IMAGE=%s\n' "$IMAGE_ID"
} >"$SETTINGS"
{
  printf 'OLLAMA_BASE_URL=%s\n' "${OLLAMA_URL%/}"
  printf 'NEWSFLUX_AI_MINIFLUX_BASE_URL=%s\n' "${MINIFLUX_URL%/}"
  printf 'NEWSFLUX_AI_ALLOWED_WEB_ORIGINS=%s\n' "$ORIGINS"
  printf 'STORY_RANKER_TRUSTED_PROXY_IPS=%s\n' "$TRUSTED_IP"
} >"$CONTAINER_ENV"
chmod 0600 "$SETTINGS" "$CONTAINER_ENV"
printf '%s\n' "${PREVIOUS_IMAGE:-none}" >"$RELEASE_DIR/previous-image"
ROLLBACK_HINT="ROLLBACK=sudo -E APPROVED_SHA=$APPROVED_SHA bash $SRC/ops/deploy/story-ranker/deploy.sh rollback"

( start_sidecar APPLY "$IMAGE_ID" ) || { echo "$ROLLBACK_HINT"; exit 1; }
# Health does not touch Ollama: prove the embedding model with the service's own digest check, from the sidecar.
docker exec "$CONTAINER" python -c 'from services.story_ranker.adapters import OllamaEmbedder; OllamaEmbedder().verify_model()' \
  >/dev/null 2>&1 || { echo "$ROLLBACK_HINT"; die APPLY OLLAMA_NOT_VERIFIED_FROM_SIDECAR; }
gate OLLAMA_FROM_SIDECAR PASS
docker exec "$READER_CONTAINER" wget -qO- -T 5 "http://$ALIAS:8787/healthz" 2>/dev/null | grep -q '"status":"ok"' \
  || { echo "$ROLLBACK_HINT"; die APPLY READER_CANNOT_REACH_SIDECAR; }
gate READER_REACHES_SIDECAR PASS
[[ "$(protected_identity)" == "$protected_before" ]] || { echo "$ROLLBACK_HINT"; die APPLY PROTECTED_CONTAINER_CHANGED; }
printf '%s\n' "$APPROVED_SHA" >"$STATE_ROOT/CURRENT"
{
  echo "APPROVED_SHA=$APPROVED_SHA"
  echo "SIDECAR=$CONTAINER $(docker inspect -f '{{.Image}} {{.State.Health.Status}}' "$CONTAINER")"
  echo "PREVIOUS_IMAGE=${PREVIOUS_IMAGE:-none}"
  echo "TRUSTED_PROXY_IP=$TRUSTED_IP"
  echo "LIMITS=cpus=$CPUS memory=$MEMORY pids=$PIDS"
  echo "OLLAMA_EMBEDDING_MODEL=$EMBEDDING_MODEL@$EMBEDDING_DIGEST"
  while IFS= read -r line; do echo "PROTECTED=$line"; done <<<"$protected_before"
} >"$RELEASE_DIR/receipt.txt"
cat "$RELEASE_DIR/receipt.txt"
gate APPLY PASS
echo "$ROLLBACK_HINT"
