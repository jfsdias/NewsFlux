#!/usr/bin/env bash
# Story candidate ranker sidecar (services/story_ranker): owner-run preflight / apply / rollback / status on the OMV.
#
#   sudo -E \
#     [STORY_RANKER_READER_IP=10.254.254.29] \
#     STORY_RANKER_READER_NETWORK=<private network shared by the Reader Caddy and the Summary API> \
#     STORY_RANKER_EGRESS_NETWORK=<network the Summary API uses to reach Miniflux> \
#     STORY_RANKER_MINIFLUX_BASE_URL=https://<miniflux host> \
#     [STORY_RANKER_FORMER_MINIFLUX_BASE_URLS=https://<host Miniflux moved from>; devices that still send it keep working] \
#     STORY_RANKER_ALLOWED_WEB_ORIGINS=https://<newsflux host> \
#     [STORY_RANKER_MINIFLUX_KEY_FILE=<host path of a file with a Miniflux API key: owner 10001, mode 0400 or 0600>;
#      with it the sidecar ranks that account's Home list by itself when it changes, so that opening the app finds it
#      ready. Only when both models of the default profile run on this host. Unset: it ranks only when asked] \
#     [STORY_RANKER_EMBEDDING_BACKEND=ollama|litellm; default ollama] \
#     ollama:  OLLAMA_BASE_URL=http://<ollama host>:11434 \
#              [STORY_RANKER_OLLAMA_NETWORK=<network from which Ollama is reachable; default: the egress network>] \
#     litellm: STORY_RANKER_LITELLM_BASE_URL=https://<LiteLLM gateway host> | http://<LiteLLM container>:<port> \
#              [STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=npm  (the Summary API's convention, reached on the egress network;
#               not with the http://<container>:<port> form, which reaches the LiteLLM container on the egress network)] \
#              STORY_RANKER_EMBEDDING_MODEL_ALIAS=<embedding alias in LiteLLM> \
#              STORY_RANKER_LITELLM_KEY_FILE=<host path of the key file: owner 10001, mode 0400 or 0600> \
#              [STORY_RANKER_LITELLM_EMBED_WORKERS=1..8; embedding batches in flight at once. Default 1, for a gateway
#               that serves one request at a time (the Mac); a hosted model such as mistral-embed takes 4] \
#              [A profiles.json litellm spec may name its own key file through an api_key_file_env variable of the
#               form STORY_RANKER_<SECTION>_API_KEY_FILE (e.g. STORY_RANKER_HOMEBRAIN_API_KEY_FILE for homebrain-local).
#               The preflight then also requires the host variable STORY_RANKER_<SECTION>_KEY_FILE, checks that file
#               exactly like STORY_RANKER_LITELLM_KEY_FILE (never printed), mounts it read-only at
#               /run/secrets/story-ranker-<section>-key and wires the api_key_file_env variable to that path] \
#     [STORY_RANKER_RERANKER_BACKEND=qwen|litellm; default qwen (local CPU). litellm needs the litellm embedding
#      backend, whose gateway and key it shares, and STORY_RANKER_RERANKER_MODEL_ALIAS=<chat model alias in LiteLLM>] \
#     [STORY_RANKER_PROFILES=<comma-separated profile ids from services/story_ranker/profiles.json>.
#      Unset: the sidecar synthesizes one server-default profile from the backend variables above, so a
#      deployment that sets nothing behaves exactly as before. Set: only the listed ids are active (they
#      must exist in profiles.json, without duplicates, and STORY_RANKER_DEFAULT_PROFILE must name one
#      of them); when the listed profiles span backends, the preflight validates each of them and the
#      deploy wires them all: the Ollama network AND the egress network with the LiteLLM key file] \
#     [STORY_RANKER_DEFAULT_PROFILE=<profile id>; default: the active profile matching the backend
#      variables above, so a deployment that sets nothing behaves exactly as before] \
#     [STORY_RANKER_CPUS=2] [STORY_RANKER_MEMORY=4g; the least the local Qwen reranker takes in float32] [STORY_RANKER_PIDS=256] \
#     [STORY_RANKER_RERANKER_THREADS=1..64; threads of the local Qwen reranker. Default: the whole CPUs of STORY_RANKER_CPUS] \
#     [STORY_RANKER_RERANKER_DTYPE=float32|bfloat16; default float32. bfloat16 only on a CPU with avx512_bf16 or amx_bf16] \
#     bash deploy.sh preflight
#   sudo -E APPROVED_SHA=<40-hex commit on main> <same variables> bash deploy.sh apply
#   sudo -E APPROVED_SHA=<the applied commit> bash deploy.sh rollback
#   sudo bash deploy.sh status
#
# preflight: read-only. Checks the inputs, the networks and the Reader's fixed IP (the one trusted proxy); measures the
# host's headroom (free memory after STORY_RANKER_MEMORY and ~1 GiB for the embedding model, 1- and 5-minute load
# against the CPUs, swap-in/out rate over 5 s; occupied but idle swap does not count) and prints RECOMMENDED_BACKEND=ollama|litellm with the reasons. Then the backend:
# - ollama: refused with SERVER_HEADROOM_LOW_USE_LITELLM when the host has no headroom; otherwise Ollama must answer
#   at OLLAMA_BASE_URL from the Ollama network with the frozen embedding model digest (one disposable --rm probe
#   container from the running Reader image);
# - litellm: the key file must exist with the sidecar's owner and no group/other access (never printed); one
#   disposable --rm probe container from the running Summary API image (it has Python), on the egress network with
#   the key file mounted read-only, checks that LiteLLM answers, lists the alias for this key and returns a
#   1024-dimension embedding for one text (services/story_ranker/gateway.py probe-litellm).
# With STORY_RANKER_PROFILES set, the listed ids are validated against profiles.json first (unknown or duplicate
# ids, or a default outside the active set, block with a CODE= line before anything changes), every backend the
# active profiles need is validated as above, and the sidecar joins the Ollama network AND the egress network with
# the LiteLLM key file mounted when the profiles span backends.
# No other container, image, network or file is created. Ends with PREFLIGHT=PASS, or PREFLIGHT=BLOCKED and
# CODE=<reason>.
# apply: runs the same preflight and refuses unless it passes; clones the approved commit, builds the image from it
# (the reranker is downloaded at build; the host needs registry and Hugging Face access for this step), replaces the
# sidecar container, waits until it is healthy, then proves from inside the sidecar that Ollama serves the frozen
# model and that the Reader reaches the sidecar. Writes a receipt. Nothing else on the host changes; the Caddy route
# ships with ai-functional-release.sh update-caddy and the client flag with READER_SET_STORY_RANKING=1.
# rollback: recreates the sidecar from the image that ran before this apply with its previous IP policy and this apply's other settings, or removes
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
LOADAVG="${STORY_RANKER_LOADAVG:-/proc/loadavg}" # test hook; the host's /proc/loadavg in production
VMSTAT="${STORY_RANKER_VMSTAT:-/proc/vmstat}" # test hook; the host's /proc/vmstat in production
SWAP_SAMPLE_SECONDS="${STORY_RANKER_SWAP_SAMPLE_SECONDS:-5}" # test hook; how long the swap counters are watched
HOST_CPUS="${STORY_RANKER_HOST_CPUS:-$(getconf _NPROCESSORS_ONLN)}" # test hook; the host's online CPUs in production
SIDECAR_UID="${STORY_RANKER_KEY_FILE_UID:-10001}" # test hook; the sidecar's user (Dockerfile USER 10001:10001)
SUMMARY_SERVICE="${NEWSFLUX_SUMMARY_SERVICE:-summary-api}"
GATEWAY_PY="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../services/story_ranker" 2>/dev/null && pwd)/gateway.py"
PROFILES_PREFLIGHT_PY="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd)/profiles_preflight.py"
PROFILES_FILE="$(dirname "$GATEWAY_PY")/profiles.json"
KEY_IN_CONTAINER=/run/secrets/story-ranker-litellm-key
MINIFLUX_KEY_FILE_ENV=STORY_RANKER_MINIFLUX_API_KEY_FILE # services/story_ranker/background.py
# A profiles.json litellm spec names its key file through an api_key_file_env variable of the form
# STORY_RANKER_<SECTION>_API_KEY_FILE. From it we derive the host-side variable
# (STORY_RANKER_<SECTION>_KEY_FILE) and the fixed in-container secret path
# (/run/secrets/story-ranker-<section>-key), so several keys (mistral + HomeBrain) can be mounted at once.
key_file_section() { local middle="${1#STORY_RANKER_}"; echo "${middle%_API_KEY_FILE}"; }
key_file_host_var() { echo "STORY_RANKER_$(key_file_section "$1")_KEY_FILE"; }
key_file_container_path() { echo "/run/secrets/story-ranker-$(tr '[:upper:]' '[:lower:]' <<<"$(key_file_section "$1")")-key"; }
# One field of a LITELLM_GATEWAY= line (key_file_env=...|embed_aliases=...|rerank_aliases=...|alias_envs=...).
gateway_field() {
  local line="$1" field="$2" part
  local IFS='|'
  for part in $line; do
    [[ "$part" == "$field="* ]] && { echo "${part#*=}"; return 0; }
  done
  echo ""
}
CONTAINER=newsflux-story-ranker
ALIAS=story-ranker # the Caddy default upstream is story-ranker:8787
MANAGED_LABEL=org.newsflux.managed-by=story-ranker-deploy
IMAGE_REPO=newsflux-story-ranker
EMBEDDING_MODEL="qwen3-embedding:0.6b"
EMBEDDING_DIGEST=ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d # services/story_ranker/adapters.py
COMMAND="${1:-}"
SIDECAR_IP="${STORY_RANKER_READER_IP:-10.254.254.29}"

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
READER_NETWORK="${STORY_RANKER_READER_NETWORK:-}"
EGRESS_NETWORK="${STORY_RANKER_EGRESS_NETWORK:-}"
OLLAMA_NETWORK="${STORY_RANKER_OLLAMA_NETWORK:-$EGRESS_NETWORK}"
MINIFLUX_URL="${STORY_RANKER_MINIFLUX_BASE_URL:-}"
FORMER_URLS="${STORY_RANKER_FORMER_MINIFLUX_BASE_URLS:-}"
MINIFLUX_KEY_FILE="${STORY_RANKER_MINIFLUX_KEY_FILE:-}" # empty: no ranking ahead of time
ORIGINS="${STORY_RANKER_ALLOWED_WEB_ORIGINS:-}"
OLLAMA_URL="${OLLAMA_BASE_URL:-}"
BACKEND="${STORY_RANKER_EMBEDDING_BACKEND:-ollama}"
LITELLM_URL="${STORY_RANKER_LITELLM_BASE_URL:-}"
LITELLM_PEER="${STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER:-}"
EMBEDDING_ALIAS="${STORY_RANKER_EMBEDDING_MODEL_ALIAS:-}"
EMBED_WORKERS="${STORY_RANKER_LITELLM_EMBED_WORKERS:-1}"
RERANKER_BACKEND="${STORY_RANKER_RERANKER_BACKEND:-qwen}"
RERANKER_ALIAS="${STORY_RANKER_RERANKER_MODEL_ALIAS:-}"
# Similarity profiles (services/story_ranker/profiles.json). Empty means the sidecar synthesizes one
# server-default profile from the backend variables above, which keeps the current behavior unchanged.
# Set, it lists the active profile ids; the preflight validates them against the file (unknown or
# duplicate ids, and a default outside the active set, block before any container change) and the deploy
# wires every backend those profiles need.
PROFILES="${STORY_RANKER_PROFILES:-}"
DEFAULT_PROFILE="${STORY_RANKER_DEFAULT_PROFILE:-}"
# Conservative defaults for a 0.6B CPU reranker (float32 weights ~2.4 GB) plus the Python/torch runtime; override per host.
CPUS="${STORY_RANKER_CPUS:-2}"
MEMORY="${STORY_RANKER_MEMORY:-4g}"
PIDS="${STORY_RANKER_PIDS:-256}"
# The local Qwen reranker (services/story_ranker/adapters.py has the defaults). Empty threads means the whole CPUs of
# STORY_RANKER_CPUS, set by the preflight; the format reaches the sidecar only when it is given.
RERANKER_DTYPE="${STORY_RANKER_RERANKER_DTYPE:-}"
RERANKER_THREADS="${STORY_RANKER_RERANKER_THREADS:-}"
NETWORK_RE='^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$'
HTTPS_HOST_RE='^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'
DOCKER_HTTP_RE='^http://[a-z0-9][a-z0-9_-]{0,62}:[0-9]{1,5}$' # a container on the egress network, by name
OLLAMA_RE='^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'
PEER_RE='^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$'
ALIAS_RE='^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$'

memory_mb() { # 4g | 4096m -> MiB
  local value="${1%[gGmM]}" unit="${1: -1}"
  case "$unit" in g | G) echo $((value * 1024)) ;; *) echo "$value" ;; esac
}

# Read-only. Prints gates and the host's resources; exits non-zero with CODE=<reason> on the first blocker.
preflight() {
  [[ "$BACKEND" =~ ^(ollama|litellm)$ ]] || die PREFLIGHT EMBEDDING_BACKEND_INVALID
  [[ "$RERANKER_BACKEND" =~ ^(qwen|litellm)$ ]] || die PREFLIGHT RERANKER_BACKEND_INVALID
  [[ "$EMBED_WORKERS" =~ ^[1-8]$ ]] || die PREFLIGHT LITELLM_EMBED_WORKERS_INVALID
  # Which backends the deployment needs. Without STORY_RANKER_PROFILES that is exactly the legacy
  # STORY_RANKER_EMBEDDING_BACKEND (unchanged behavior); with it, the backends of the active profiles,
  # validated against profiles.json first — unknown/duplicate ids or a default outside the active set
  # block here, before any container change. (Globals, not local: apply reuses them after preflight.)
  local profile_gates profile_code
  NEEDS_OLLAMA=0 NEEDS_LITELLM=0 NEEDED_LITELLM_RERANKER=0 NEEDED_LOCAL_RERANKER=0 NEEDED_BACKENDS=""
  NEEDED_KEY_FILE_ENVS=""
  LITELLM_GATEWAYS=() # global: apply reuses the parsed gateway lines
  if [[ -n "$PROFILES" ]]; then
    [[ -f "$PROFILES_PREFLIGHT_PY" && -f "$PROFILES_FILE" ]] || die PREFLIGHT PROFILES_HELPER_MISSING
    if ! profile_gates="$(python3 -I "$PROFILES_PREFLIGHT_PY" "$PROFILES_FILE" "$PROFILES" "$DEFAULT_PROFILE")"; then
      profile_code="$(sed -n 's/^CODE=//p' <<<"$profile_gates" | head -n 1)"
      die PREFLIGHT "${profile_code:-PROFILES_INVALID}"
    fi
    printf '%s\n' "$profile_gates"
    NEEDED_BACKENDS="$(sed -n 's/^NEEDED_BACKENDS=//p' <<<"$profile_gates")"
    NEEDED_LITELLM_RERANKER="$(sed -n 's/^NEEDED_LITELLM_RERANKER=//p' <<<"$profile_gates")"
    NEEDED_LOCAL_RERANKER="$(sed -n 's/^NEEDED_LOCAL_RERANKER=//p' <<<"$profile_gates")"
    NEEDED_KEY_FILE_ENVS="$(sed -n 's/^NEEDED_LITELLM_KEY_FILE_ENVS=//p' <<<"$profile_gates")"
    mapfile -t LITELLM_GATEWAYS < <(sed -n 's/^LITELLM_GATEWAY=//p' <<<"$profile_gates")
    case ",$NEEDED_BACKENDS," in *",ollama,"*) NEEDS_OLLAMA=1 ;; esac
    case ",$NEEDED_BACKENDS," in *",litellm,"*) NEEDS_LITELLM=1 ;; esac
    gate PROFILES "$PROFILES"
  else
    [[ "$BACKEND" == ollama ]] && NEEDS_OLLAMA=1
    [[ "$BACKEND" == litellm ]] && NEEDS_LITELLM=1
    [[ "$RERANKER_BACKEND" == litellm ]] && NEEDED_LITELLM_RERANKER=1
    [[ "$RERANKER_BACKEND" == qwen ]] && NEEDED_LOCAL_RERANKER=1
    [[ "$NEEDS_LITELLM" == 1 ]] && NEEDED_KEY_FILE_ENVS="STORY_RANKER_LITELLM_API_KEY_FILE"
  fi
  if [[ "$RERANKER_BACKEND" == litellm || "$NEEDED_LITELLM_RERANKER" == 1 ]]; then
    [[ "$NEEDS_LITELLM" == 1 ]] || die PREFLIGHT RERANKER_LITELLM_NEEDS_LITELLM_EMBEDDING
    [[ -z "$LITELLM_PEER" ]] || die PREFLIGHT RERANKER_LITELLM_PEER_UNSUPPORTED
    # In profiles mode the reranker aliases come from the profiles file (LITELLM_GATEWAY lines) and are
    # validated per key file in preflight_litellm_gateway; the legacy variable only applies otherwise.
    if [[ -z "$PROFILES" ]]; then
      [[ "$RERANKER_ALIAS" =~ $ALIAS_RE ]] || die PREFLIGHT RERANKER_MODEL_ALIAS_INVALID
    fi
  else
    RERANKER_ALIAS=""
  fi
  [[ "$READER_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT READER_NETWORK_INVALID
  [[ "$EGRESS_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT EGRESS_NETWORK_INVALID
  [[ "$READER_NETWORK" != "$EGRESS_NETWORK" ]] || die PREFLIGHT NETWORKS_MUST_DIFFER
  [[ "${MINIFLUX_URL%/}" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT MINIFLUX_URL_INVALID
  local former former_list
  IFS=',' read -r -a former_list <<<"$FORMER_URLS"
  for former in ${former_list[@]+"${former_list[@]}"}; do
    [[ "$former" =~ $HTTPS_HOST_RE ]] || die PREFLIGHT FORMER_MINIFLUX_URLS_INVALID
  done
  if [[ "$NEEDS_OLLAMA" == 1 ]]; then
    [[ "$OLLAMA_NETWORK" != "$READER_NETWORK" ]] || die PREFLIGHT NETWORKS_MUST_DIFFER
    [[ "$OLLAMA_NETWORK" =~ $NETWORK_RE ]] || die PREFLIGHT OLLAMA_NETWORK_INVALID
    [[ "${OLLAMA_URL%/}" =~ $OLLAMA_RE ]] || die PREFLIGHT OLLAMA_BASE_URL_INVALID
  else
    OLLAMA_NETWORK="$EGRESS_NETWORK" # the sidecar joins only the reader and egress networks
  fi
  if [[ "$NEEDS_LITELLM" == 1 ]]; then
    [[ "${LITELLM_URL%/}" =~ $HTTPS_HOST_RE || "${LITELLM_URL%/}" =~ $DOCKER_HTTP_RE ]] || die PREFLIGHT LITELLM_BASE_URL_INVALID
    [[ -z "$LITELLM_PEER" || "$LITELLM_PEER" =~ $PEER_RE ]] || die PREFLIGHT LITELLM_PEER_INVALID
    [[ -z "$LITELLM_PEER" || ! "${LITELLM_URL%/}" =~ $DOCKER_HTTP_RE ]] || die PREFLIGHT LITELLM_PEER_INVALID
    # In profiles mode the embedding alias is whatever the active profiles' specs resolve to (checked
    # per key file below); the legacy variable is required only in the legacy mode.
    if [[ -z "$PROFILES" ]]; then
      [[ "$EMBEDDING_ALIAS" =~ $ALIAS_RE ]] || die PREFLIGHT LITELLM_MODEL_ALIAS_INVALID
    fi
  fi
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
  [[ "$RERANKER_DTYPE" =~ ^(float32|bfloat16)?$ ]] || die PREFLIGHT RERANKER_DTYPE_INVALID
  # Nothing else would notice: the model loads at the first ranking, long after the health check.
  if [[ "$NEEDED_LOCAL_RERANKER" == 1 && "$RERANKER_DTYPE" != bfloat16 ]]; then
    (( $(memory_mb "$MEMORY") >= 4096 )) || die PREFLIGHT RERANKER_MEMORY_BELOW_4G
  fi
  if [[ -z "$RERANKER_THREADS" ]]; then
    RERANKER_THREADS="$(awk -v c="$CPUS" 'BEGIN { n = int(c); print (n < 1 ? 1 : n > 64 ? 64 : n) }')"
  fi
  [[ "$RERANKER_THREADS" =~ ^([1-9]|[1-5][0-9]|6[0-4])$ ]] || die PREFLIGHT RERANKER_THREADS_INVALID
  [[ -f "$GATEWAY_PY" ]] || die PREFLIGHT GATEWAY_HELPER_MISSING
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
  check_sidecar_ip PREFLIGHT
  gate SIDECAR_IP "$SIDECAR_IP"
  gate TRUSTED_PROXY_IP "$TRUSTED_IP"

  # Resources: the limits must fit what the host has free now, and running the embedding model on this host's
  # Ollama needs headroom beyond them (services/story_ranker/gateway.py decide_backend).
  local available_mb limit_mb headroom recommended
  available_mb="$(awk '/^MemAvailable:/ { printf "%d", $2 / 1024 }' "$MEMINFO")"
  limit_mb="$(memory_mb "$MEMORY")"
  gate HOST_MEM_AVAILABLE_MB "${available_mb:-unknown}"
  gate HOST_CPUS "$HOST_CPUS"
  gate HOST_LOADAVG "$(cut -d' ' -f1-3 "$LOADAVG" 2>/dev/null || echo unknown)"
  gate LIMIT_MEMORY "$MEMORY"
  gate LIMIT_CPUS "$CPUS"
  gate LIMIT_PIDS "$PIDS"
  [[ "$available_mb" =~ ^[0-9]+$ ]] || die PREFLIGHT HOST_MEMORY_UNKNOWN
  (( available_mb >= limit_mb )) || die PREFLIGHT INSUFFICIENT_FREE_MEMORY
  awk -v c="$CPUS" -v h="$HOST_CPUS" 'BEGIN { exit !(c <= h) }' || die PREFLIGHT CPUS_EXCEED_HOST
  headroom="$(python3 -I "$GATEWAY_PY" headroom --meminfo "$MEMINFO" --loadavg "$LOADAVG" --host-cpus "$HOST_CPUS" \
    --ranker-memory-mb "$limit_mb" --ranker-cpus "$CPUS" --vmstat "$VMSTAT" \
    --swap-sample-seconds "$SWAP_SAMPLE_SECONDS")" || die PREFLIGHT HEADROOM_CHECK_FAILED
  printf '%s\n' "$headroom"
  recommended="$(sed -n 's/^RECOMMENDED_BACKEND=//p' <<<"$headroom")"
  gate EMBEDDING_BACKEND "$BACKEND"
  [[ -n "$PROFILES" ]] && gate NEEDED_BACKENDS "$NEEDED_BACKENDS"
  if [[ "$NEEDS_OLLAMA" == 1 && "$recommended" != ollama ]]; then
    die PREFLIGHT SERVER_HEADROOM_LOW_USE_LITELLM
  fi

  # Every backend the deployment needs is validated, each from the network the sidecar will use for it.
  if [[ "$NEEDS_OLLAMA" == 1 ]]; then
    preflight_ollama
  fi
  if [[ "$NEEDS_LITELLM" == 1 ]]; then
    preflight_litellm
  fi
  [[ -z "$MINIFLUX_KEY_FILE" ]] || check_key_file MINIFLUX "$MINIFLUX_KEY_FILE"
  build_key_mounts
  if container_exists; then gate CURRENT_SIDECAR_IMAGE "$(docker inspect -f '{{.Image}}' "$CONTAINER")"
  else gate CURRENT_SIDECAR_IMAGE none; fi
  gate PREFLIGHT PASS
}

# Ollama, from the network the sidecar will use, with the exact model the service verifies at runtime.
preflight_ollama() {
  local reader_image tags model
  reader_image="$(docker inspect -f '{{.Image}}' "$READER_CONTAINER" 2>/dev/null || true)"
  [[ -n "$reader_image" ]] || die PREFLIGHT READER_NOT_FOUND
  tags="$(docker run --rm --network "$OLLAMA_NETWORK" --user 65534:65534 --read-only --cap-drop ALL \
    --security-opt no-new-privileges:true --entrypoint wget "$reader_image" -qO- -T 10 "${OLLAMA_URL%/}/api/tags" 2>/dev/null)" \
    || die PREFLIGHT OLLAMA_UNREACHABLE
  gate OLLAMA_REACHABLE PASS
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
}

# A key file the sidecar can read and nobody else can. Prints <section>_KEY_FILE=PRESENT, never the key.
check_key_file() { # section host-path
  local section="$1" key_file="$2" key_check
  # A relative path, a space or a comma would fail only in start_sidecar, after the running sidecar was removed.
  [[ -z "$key_file" || "$key_file" =~ ^/[A-Za-z0-9._/-]+$ ]] || die PREFLIGHT "${section}_KEY_FILE_PATH_INVALID"
  [[ -f "$key_file" && ! -L "$key_file" ]] || die PREFLIGHT "${section}_KEY_FILE_MISSING"
  key_check="$(python3 -I -c '
import os, stat, sys
info = os.lstat(sys.argv[1])
if info.st_uid != int(sys.argv[2]):
    print("NOT_OWNED")
elif stat.S_IMODE(info.st_mode) & 0o077:
    print("TOO_OPEN")
elif not 0 < info.st_size <= 4097:
    print("SIZE")
else:
    print("PASS")
' "$key_file" "$SIDECAR_UID")" || die PREFLIGHT "${section}_KEY_FILE_MISSING"
  case "$key_check" in
    PASS) gate "${section}_KEY_FILE" PRESENT ;;
    NOT_OWNED) die PREFLIGHT "${section}_KEY_FILE_OWNER_MUST_BE_$SIDECAR_UID" ;;
    TOO_OPEN) die PREFLIGHT "${section}_KEY_FILE_PERMISSIONS_TOO_OPEN" ;;
    *) die PREFLIGHT "${section}_KEY_FILE_SIZE_INVALID" ;;
  esac
}

# Resolve every needed key file env (NEEDED_KEY_FILE_ENVS) to its host path; sets the globals
# KEY_MOUNTS (env=path,... for the settings file, with the Miniflux key when given) and FIRST_KEY_FILE (the
# legacy KEY_FILE line).
build_key_mounts() {
  local env_name host_var host_path
  KEY_MOUNTS=""
  FIRST_KEY_FILE=""
  for env_name in ${NEEDED_KEY_FILE_ENVS//,/ }; do
    host_var="$(key_file_host_var "$env_name")"
    host_path="${!host_var:-}"
    [[ -n "$host_path" ]] || die PREFLIGHT "$(key_file_section "$env_name")_KEY_FILE_MISSING"
    [[ -n "$KEY_MOUNTS" ]] && KEY_MOUNTS+=","
    KEY_MOUNTS+="$env_name=$host_path"
    [[ -z "$FIRST_KEY_FILE" ]] && FIRST_KEY_FILE="$host_path"
  done
  if [[ -n "$MINIFLUX_KEY_FILE" ]]; then
    KEY_MOUNTS+="${KEY_MOUNTS:+,}$MINIFLUX_KEY_FILE_ENV=$MINIFLUX_KEY_FILE"
  fi
}

# LiteLLM through the egress network (the Summary API's route to the gateway), once per needed key file.
# In profiles mode the aliases and key file envs come from the LITELLM_GATEWAY lines; in the legacy
# mode from the backend variables. Every key is never printed or passed on a command line: the probe
# reads the mounted file.
preflight_litellm() {
  if [[ -n "$PROFILES" ]]; then
    local line
    for line in "${LITELLM_GATEWAYS[@]}"; do
      preflight_litellm_gateway "$line"
    done
  else
    preflight_litellm_gateway "key_file_env=STORY_RANKER_LITELLM_API_KEY_FILE|embed_aliases=$EMBEDDING_ALIAS|rerank_aliases=$RERANKER_ALIAS"
  fi
}

preflight_litellm_gateway() {
  local line="$1"
  local key_file_env embed_aliases rerank_aliases section host_var key_file container_path
  local summary probe_image output probe_code alias
  key_file_env="$(gateway_field "$line" key_file_env)"
  embed_aliases="$(gateway_field "$line" embed_aliases)"
  rerank_aliases="$(gateway_field "$line" rerank_aliases)"
  [[ "$key_file_env" =~ ^STORY_RANKER_[A-Z0-9_]+_API_KEY_FILE$ ]] || die PREFLIGHT PROFILES_INVALID
  for alias in ${embed_aliases//,/ } ${rerank_aliases//,/ }; do
    [[ "$alias" =~ $ALIAS_RE ]] || die PREFLIGHT LITELLM_MODEL_ALIAS_INVALID
  done
  section="$(key_file_section "$key_file_env")"
  host_var="$(key_file_host_var "$key_file_env")"
  key_file="${!host_var:-}"
  container_path="$(key_file_container_path "$key_file_env")"
  check_key_file "$section" "$key_file"
  probe_image="${STORY_RANKER_PROBE_IMAGE:-}"
  if [[ -z "$probe_image" ]]; then
    summary="$(docker ps -q --no-trunc --filter "label=com.docker.compose.service=$SUMMARY_SERVICE" 2>/dev/null || true)"
    [[ -n "$summary" && "$(wc -l <<<"$summary")" -eq 1 ]] || die PREFLIGHT PROBE_IMAGE_NOT_FOUND_SET_STORY_RANKER_PROBE_IMAGE
    probe_image="$(docker inspect -f '{{.Image}}' "$summary" 2>/dev/null || true)"
  fi
  [[ "$probe_image" =~ ^(sha256:[0-9a-f]{64}|[A-Za-z0-9][A-Za-z0-9_./:@-]*)$ ]] || die PREFLIGHT PROBE_IMAGE_INVALID
  output="$(docker run --rm -i --network "$EGRESS_NETWORK" --user "$SIDECAR_UID:$SIDECAR_UID" --read-only \
    --cap-drop ALL --security-opt no-new-privileges:true \
    --mount "type=bind,src=$key_file,dst=$container_path,readonly" \
    -e "STORY_RANKER_LITELLM_BASE_URL=${LITELLM_URL%/}" -e "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=$LITELLM_PEER" \
    -e "STORY_RANKER_EMBEDDING_MODEL_ALIAS=$embed_aliases" -e "STORY_RANKER_LITELLM_API_KEY_FILE=$container_path" \
    -e "STORY_RANKER_RERANKER_MODEL_ALIAS=$rerank_aliases" \
    --entrypoint python3 "$probe_image" -I - probe-litellm <"$GATEWAY_PY" 2>/dev/null)" || {
    probe_code="$(sed -n 's/^CODE=//p' <<<"$output" | head -n 1)"
    [[ "$probe_code" =~ ^[A-Z0-9_]+$ ]] || probe_code=LITELLM_PROBE_FAILED
    die PREFLIGHT "$probe_code"
  }
  grep -E '^LITELLM_[A-Z_]+=[A-Za-z0-9._:/-]+$' <<<"$output" || true
  # A gateway that serves an embedding alias must return the baseline dimension; one that serves
  # reranker aliases must list each of them and answer a chat (a reranker-only gateway, e.g.
  # homebrain-local, has no embedding alias and skips the dimension check).
  if [[ -n "$embed_aliases" ]]; then
    grep -qx "LITELLM_EMBEDDING_DIMENSION=1024" <<<"$output" || die PREFLIGHT LITELLM_PROBE_FAILED
  fi
  if [[ -n "$rerank_aliases" ]]; then
    for alias in ${rerank_aliases//,/ }; do
      grep -qx "LITELLM_RERANKER_LISTED=$alias" <<<"$output" || die PREFLIGHT LITELLM_PROBE_FAILED
    done
    grep -qx "LITELLM_RERANKER_CHAT=PASS" <<<"$output" || die PREFLIGHT LITELLM_PROBE_FAILED
  fi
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
  if [[ "$(container_label)" != "${MANAGED_LABEL#*=}" ]]; then
    FAIL_CODE=CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER
    return 2
  fi
  docker rm -f "$CONTAINER" >/dev/null || { FAIL_CODE=REMOVE_FAILED; return 1; }
}

start_sidecar() { # gate image -> the sidecar runs that image with this release's settings
  local network key_file mounts pair env_name host_path
  local -a secret=()
  # Every needed key file, read-only, at its fixed in-container path (KEY_MOUNTS from this release, or the single
  # legacy KEY_FILE). Never copied, printed or put in the environment.
  mounts="$(setting KEY_MOUNTS)"
  if [[ -n "$mounts" ]]; then
    for pair in ${mounts//,/ }; do
      [[ "$pair" == *=* ]] || continue
      env_name="${pair%%=*}"
      host_path="${pair#*=}"
      secret+=(--mount "type=bind,src=$host_path,dst=$(key_file_container_path "$env_name"),readonly")
    done
  else
    key_file="$(setting KEY_FILE)"
    [[ -n "$key_file" ]] && secret=(--mount "type=bind,src=$key_file,dst=$KEY_IN_CONTAINER,readonly")
  fi
  local -a ip_args=()
  [[ "$SIDECAR_IP" == dynamic ]] || ip_args=(--ip "$SIDECAR_IP")
  remove_sidecar || return $?
  docker create --name "$CONTAINER" --label "$MANAGED_LABEL" \
    --network "$(setting READER_NETWORK)" --network-alias "$ALIAS" ${ip_args[@]+"${ip_args[@]}"} \
    --user 10001:10001 --read-only --tmpfs /tmp:rw,noexec,nosuid,size=256m \
    --cap-drop ALL --security-opt no-new-privileges:true \
    --cpus "$(setting CPUS)" --memory "$(setting MEMORY)" --memory-swap "$(setting MEMORY)" --pids-limit "$(setting PIDS)" \
    --log-driver json-file --log-opt max-size=2m --log-opt max-file=3 \
    ${secret[@]+"${secret[@]}"} --restart unless-stopped --env-file "$CONTAINER_ENV" "$2" >/dev/null || { FAIL_CODE=CREATE_FAILED; return 1; }
  local -a networks=("$(setting EGRESS_NETWORK)")
  [[ "$(setting OLLAMA_NETWORK)" != "$(setting EGRESS_NETWORK)" ]] && networks+=("$(setting OLLAMA_NETWORK)")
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
  echo "NEXT=if a Reader with READER_STORY_RANKING=1 is live, Home keeps working (fail-open); to stop the requests too, release the Reader with READER_SET_STORY_RANKING=0 or roll the Reader back."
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
if [[ -n "$PROFILES" ]]; then
  # The image ships this checkout's profiles.json: validate the ids against the exact file being deployed.
  if ! source_profile_gates="$(python3 -I "$PROFILES_PREFLIGHT_PY" "$SRC/services/story_ranker/profiles.json" "$PROFILES" "$DEFAULT_PROFILE")"; then
    source_profile_code="$(sed -n 's/^CODE=//p' <<<"$source_profile_gates" | head -n 1)"
    die SOURCE "${source_profile_code:-PROFILES_INVALID}"
  fi
  gate SOURCE_PROFILES PASS
fi

IMAGE_ID="$(docker build -q -f "$SRC/services/story_ranker/Dockerfile" \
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
  printf 'OLLAMA_NETWORK=%s\n' "$OLLAMA_NETWORK"
  printf 'CPUS=%s\n' "$CPUS"
  printf 'MEMORY=%s\n' "$MEMORY"
  printf 'PIDS=%s\n' "$PIDS"
  printf 'IMAGE=%s\n' "$IMAGE_ID"
  printf 'BACKEND=%s\n' "$BACKEND"
  if [[ "$NEEDS_LITELLM" == 1 ]]; then
    printf 'KEY_FILE=%s\n' "$FIRST_KEY_FILE"
  fi
  [[ -z "$KEY_MOUNTS" ]] || printf 'KEY_MOUNTS=%s\n' "$KEY_MOUNTS"
} >"$SETTINGS"
{
  if [[ -n "$PROFILES" ]]; then
    # Profiles mode: wire every backend the active profiles need (Ollama network and/or the LiteLLM
    # egress route with every key file the active profiles name), and keep the legacy backend
    # variables, which pick the default profile when STORY_RANKER_DEFAULT_PROFILE is unset.
    printf 'STORY_RANKER_EMBEDDING_BACKEND=%s\n' "$BACKEND"
    printf 'STORY_RANKER_RERANKER_BACKEND=%s\n' "$RERANKER_BACKEND"
    if [[ "$NEEDS_OLLAMA" == 1 ]]; then
      printf 'OLLAMA_BASE_URL=%s\n' "${OLLAMA_URL%/}"
    fi
    if [[ "$NEEDS_LITELLM" == 1 ]]; then
      printf 'STORY_RANKER_LITELLM_BASE_URL=%s\n' "${LITELLM_URL%/}"
      printf 'STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=%s\n' "$LITELLM_PEER"
      printf 'STORY_RANKER_LITELLM_EMBED_WORKERS=%s\n' "$EMBED_WORKERS"
      # Every key file env the active profiles name, pointing at its mounted in-container path.
      for env_name in ${NEEDED_KEY_FILE_ENVS//,/ }; do
        printf '%s=%s\n' "$env_name" "$(key_file_container_path "$env_name")"
      done
      # The env-referenced model aliases the sidecar must see (literal aliases need no variable).
      for line in "${LITELLM_GATEWAYS[@]}"; do
        alias_envs="$(gateway_field "$line" alias_envs)"
        for pair in ${alias_envs//,/ }; do
          [[ "$pair" == *=* ]] || continue
          printf '%s=%s\n' "${pair%%=*}" "${pair#*=}"
        done
      done
    fi
    printf 'STORY_RANKER_PROFILES=%s\n' "$PROFILES"
    [[ -n "$DEFAULT_PROFILE" ]] && printf 'STORY_RANKER_DEFAULT_PROFILE=%s\n' "$DEFAULT_PROFILE"
  else
    if [[ "$BACKEND" == ollama ]]; then
      printf 'OLLAMA_BASE_URL=%s\n' "${OLLAMA_URL%/}"
    else
      printf 'STORY_RANKER_EMBEDDING_BACKEND=litellm\n'
      printf 'STORY_RANKER_LITELLM_BASE_URL=%s\n' "${LITELLM_URL%/}"
      printf 'STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=%s\n' "$LITELLM_PEER"
      printf 'STORY_RANKER_EMBEDDING_MODEL_ALIAS=%s\n' "$EMBEDDING_ALIAS"
      printf 'STORY_RANKER_LITELLM_API_KEY_FILE=%s\n' "$KEY_IN_CONTAINER"
      printf 'STORY_RANKER_LITELLM_EMBED_WORKERS=%s\n' "$EMBED_WORKERS"
    fi
    printf 'STORY_RANKER_RERANKER_BACKEND=%s\n' "$RERANKER_BACKEND"
    if [[ "$RERANKER_BACKEND" == litellm ]]; then printf 'STORY_RANKER_RERANKER_MODEL_ALIAS=%s\n' "$RERANKER_ALIAS"; fi
  fi
  printf 'STORY_RANKER_RERANKER_THREADS=%s\n' "$RERANKER_THREADS"
  [[ -n "$RERANKER_DTYPE" ]] && printf 'STORY_RANKER_RERANKER_DTYPE=%s\n' "$RERANKER_DTYPE"
  [[ -z "$MINIFLUX_KEY_FILE" ]] || printf '%s=%s\n' "$MINIFLUX_KEY_FILE_ENV" "$(key_file_container_path "$MINIFLUX_KEY_FILE_ENV")"
  printf 'NEWSFLUX_AI_MINIFLUX_BASE_URL=%s\n' "${MINIFLUX_URL%/}"
  printf 'NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS=%s\n' "$FORMER_URLS"
  printf 'NEWSFLUX_AI_ALLOWED_WEB_ORIGINS=%s\n' "$ORIGINS"
  printf 'STORY_RANKER_TRUSTED_PROXY_IPS=%s\n' "$TRUSTED_IP"
} >"$CONTAINER_ENV"
chmod 0600 "$SETTINGS" "$CONTAINER_ENV"
printf '%s\n' "${PREVIOUS_IMAGE:-none}" >"$RELEASE_DIR/previous-image"
ROLLBACK_HINT="ROLLBACK=sudo -E APPROVED_SHA=$APPROVED_SHA bash $SRC/ops/deploy/story-ranker/deploy.sh rollback"

set +e; start_sidecar APPLY "$IMAGE_ID"; start_rc=$?; set -e
if [[ "$start_rc" -eq 2 ]]; then
  die APPLY "$FAIL_CODE"
elif [[ "$start_rc" -ne 0 ]]; then
  fail_after_touch APPLY "$FAIL_CODE"
fi
# Health does not touch the embedding backend: prove it with the service's own check, from the sidecar (Ollama: the
# frozen digest; LiteLLM: the alias is listed for the key and returns 1024 dimensions).
if [[ -n "$PROFILES" ]]; then
  # Profiles mode: every active profile's embedder and reranker must verify inside the sidecar.
  docker exec "$CONTAINER" python -c '
import os
from services.story_ranker.profiles import ProfileRegistry
from services.story_ranker.adapters import build_embedder_for_spec, build_reranker_for_spec
registry = ProfileRegistry.from_env()
for profile in registry.active:
    build_embedder_for_spec(profile.embedding, os.environ).verify_model()
    reranker = build_reranker_for_spec(profile.reranker, os.environ)
    if hasattr(reranker, "verify_model"):
        reranker.verify_model()
    else:
        reranker.verify_offline_snapshot()
' >/dev/null 2>&1 || fail_after_touch APPLY PROFILES_NOT_VERIFIED_FROM_SIDECAR
  gate PROFILES_FROM_SIDECAR PASS
else
  BACKEND_GATE="$(tr '[:lower:]' '[:upper:]' <<<"$BACKEND")"
  docker exec "$CONTAINER" python -c 'from services.story_ranker.adapters import build_embedder; build_embedder().verify_model()' \
    >/dev/null 2>&1 || fail_after_touch APPLY "${BACKEND_GATE}_NOT_VERIFIED_FROM_SIDECAR"
  gate "${BACKEND_GATE}_FROM_SIDECAR" PASS
  if [[ "$RERANKER_BACKEND" == litellm ]]; then
    docker exec "$CONTAINER" python -c 'from services.story_ranker.adapters import build_reranker; build_reranker().verify_model()' \
      >/dev/null 2>&1 || fail_after_touch APPLY RERANKER_LITELLM_NOT_VERIFIED_FROM_SIDECAR
    gate RERANKER_LITELLM_FROM_SIDECAR PASS
  fi
fi
if [[ -n "$MINIFLUX_KEY_FILE" ]]; then
  # The error of the check is a code (services/story_ranker/background.py), never the key.
  if ! background_error="$(docker exec "$CONTAINER" python -c 'from services.story_ranker.background import check; check()' 2>&1 >/dev/null)"; then
    background_code="$(sed -n 's/^RuntimeError: \([A-Z0-9_]\{1,64\}\)$/\1/p' <<<"$background_error" | head -n 1)"
    fail_after_touch APPLY "BACKGROUND_NOT_VERIFIED_FROM_SIDECAR${background_code:+_$background_code}"
  fi
  gate BACKGROUND_FROM_SIDECAR PASS
fi
docker exec "$READER_CONTAINER" wget -qO- -T 5 "http://$ALIAS:8787/healthz" 2>/dev/null | grep '"status":"ok"' >/dev/null \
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
  echo "LIMITS=cpus=$CPUS memory=$MEMORY pids=$PIDS"
  echo "EMBEDDING_BACKEND=$BACKEND"
  if [[ "$BACKEND" == ollama ]]; then echo "OLLAMA_EMBEDDING_MODEL=$EMBEDDING_MODEL@$EMBEDDING_DIGEST"
  else echo "LITELLM_EMBEDDING_ALIAS=$EMBEDDING_ALIAS dimension=1024"; fi
  if [[ "$RERANKER_BACKEND" == litellm ]]; then echo "RERANKER=litellm $RERANKER_ALIAS"
  else echo "RERANKER=qwen local CPU"; fi
  echo "RERANKER_RUNTIME=dtype=${RERANKER_DTYPE:-default} threads=$RERANKER_THREADS"
  if [[ -n "$PROFILES" ]]; then echo "PROFILES=$PROFILES DEFAULT_PROFILE=${DEFAULT_PROFILE:-auto} NEEDED_BACKENDS=$NEEDED_BACKENDS"; fi
  if [[ "$NEEDS_LITELLM" == 1 ]]; then echo "LITELLM_KEY_FILE_ENVS=$NEEDED_KEY_FILE_ENVS"; fi
  echo "BACKGROUND_RANKING=$([[ -n "$MINIFLUX_KEY_FILE" ]] && echo on || echo off)"
  while IFS= read -r line; do echo "PROTECTED=$line"; done <<<"$protected_before"
} >"$RELEASE_DIR/receipt.txt"
cat "$RELEASE_DIR/receipt.txt"
gate APPLY PASS
echo "$ROLLBACK_HINT"
