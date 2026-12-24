"""Read-only preflight for STORY_RANKER_PROFILES (ops/deploy/story-ranker/deploy.sh).

Standard library only: deploy.sh runs this with the host's `python3 -I`, where the service package is
not installed. Validates, before any container change, that

- the profiles file parses and has no duplicate ids,
- every id in STORY_RANKER_PROFILES exists in the file, with no duplicates in the list,
- STORY_RANKER_DEFAULT_PROFILE (when set) names an active id,
- every LiteLLM spec of an active profile resolves its model alias (a literal `model_alias` in the
  file, or the value of its `model_alias_env` variable in this environment) and names its key file
  through a `STORY_RANKER_<SECTION>_API_KEY_FILE` variable (never a path),

and prints the backends the active profiles need plus one line per key file, so the deploy can wire
Ollama and every LiteLLM key at once:

    ACTIVE_PROFILES=id1,id2
    NEEDED_BACKENDS=litellm,ollama
    NEEDED_LITELLM_RERANKER=0|1
    NEEDED_LOCAL_RERANKER=0|1
    NEEDED_LITELLM_KEY_FILE_ENVS=STORY_RANKER_LITELLM_API_KEY_FILE,STORY_RANKER_HOMEBRAIN_API_KEY_FILE
    LITELLM_GATEWAY=key_file_env=...|embed_aliases=a,b|rerank_aliases=a,b|alias_envs=ENV=value,...

`alias_envs` lists the environment variables the sidecar container must receive (the env-referenced
aliases, as ENV=value pairs; literal aliases need no variable). On failure prints one CODE= line and
exits 1; the caller turns it into PREFLIGHT=BLOCKED.
"""

from __future__ import annotations

import json
import os
import re
import sys

ALIAS_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}")
API_KEY_FILE_ENV_RE = re.compile(r"^STORY_RANKER_[A-Z0-9]+(?:_[A-Z0-9]+)*_API_KEY_FILE$")
DEFAULT_KEY_FILE_ENV = "STORY_RANKER_LITELLM_API_KEY_FILE"
EMBEDDING_ALIAS_ENV = "STORY_RANKER_EMBEDDING_MODEL_ALIAS"
RERANKER_ALIAS_ENV = "STORY_RANKER_RERANKER_MODEL_ALIAS"


def block(code: str) -> None:
    print(f"CODE={code}")
    sys.exit(1)


def code_for_id(prefix: str, profile_id: str) -> str:
    return f"{prefix}_{profile_id.upper().replace('-', '_')}"


def split_csv(raw: object) -> list[str]:
    return [item.strip() for item in str(raw).split(",") if item.strip()]


def litellm_spec(raw: object, profile_id: str, kind: str) -> dict | None:
    if not isinstance(raw, dict) or raw.get("backend") != "litellm":
        return None
    spec = raw
    literal = spec.get("model_alias")
    alias_env = spec.get("model_alias_env")
    has_literal = isinstance(literal, str) and bool(literal)
    has_env = isinstance(alias_env, str) and bool(alias_env)
    if has_literal == has_env:
        block("PROFILES_FILE_INVALID")
    if has_literal:
        if ALIAS_RE.fullmatch(literal) is None:
            block("PROFILES_FILE_INVALID")
        alias, env_name = literal, None
    else:
        env_name = str(alias_env)
        alias = os.environ.get(env_name, "").strip()
        if not alias or ALIAS_RE.fullmatch(alias) is None:
            block("LITELLM_MODEL_ALIAS_INVALID" if kind == "embedding" else "LITELLM_RERANKER_ALIAS_INVALID")
    key_file_env = spec.get("api_key_file_env", DEFAULT_KEY_FILE_ENV)
    if not isinstance(key_file_env, str) or API_KEY_FILE_ENV_RE.fullmatch(key_file_env) is None:
        block("PROFILES_FILE_INVALID")
    timeout = spec.get("timeout_seconds")
    if timeout is not None and (
        isinstance(timeout, bool) or not isinstance(timeout, (int, float)) or not 0 < float(timeout) <= 3600
    ):
        block("PROFILES_FILE_INVALID")
    workers = spec.get("workers")
    if workers is not None and (
        isinstance(workers, bool) or not isinstance(workers, int) or not 1 <= workers <= 8
    ):
        block("PROFILES_FILE_INVALID")
    return {"key_file_env": key_file_env, "kind": kind, "alias": alias, "env_name": env_name}


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        block("USAGE")
    profiles_file, raw_active, raw_default = argv[1], argv[2], argv[3]
    try:
        with open(profiles_file, encoding="utf-8") as handle:
            document = json.load(handle)
    except (OSError, ValueError):
        block("PROFILES_FILE_INVALID")
    raw_profiles = document.get("profiles") if isinstance(document, dict) else None
    if not isinstance(raw_profiles, list) or not raw_profiles:
        block("PROFILES_FILE_INVALID")
    known: dict[str, dict] = {}
    for raw in raw_profiles:
        if not isinstance(raw, dict):
            block("PROFILES_FILE_INVALID")
        profile_id = raw.get("id")
        if not isinstance(profile_id, str) or not profile_id:
            block("PROFILES_FILE_INVALID")
        if profile_id in known:
            block(code_for_id("PROFILE_ID_DUPLICATE", profile_id))
        known[profile_id] = raw

    active = split_csv(raw_active)
    if not active:
        block("PROFILES_EMPTY")
    seen: set[str] = set()
    for profile_id in active:
        if profile_id in seen:
            block(code_for_id("PROFILE_ID_DUPLICATE", profile_id))
        seen.add(profile_id)
        if profile_id not in known:
            block(code_for_id("PROFILE_ID_UNKNOWN", profile_id))
    default = raw_default.strip()
    if default and default not in seen:
        block(code_for_id("DEFAULT_PROFILE_NOT_ACTIVE", default))

    backends: set[str] = set()
    litellm_reranker = 0
    local_reranker = 0
    gateways: dict[str, dict] = {}  # key_file_env -> {"embed": [], "rerank": [], "alias_envs": []}
    for profile_id in active:
        raw = known[profile_id]
        embedding_raw = raw.get("embedding")
        reranker_raw = raw.get("reranker")
        if isinstance(embedding_raw, dict) and embedding_raw.get("backend") in ("ollama", "litellm"):
            backends.add(str(embedding_raw["backend"]))
        if isinstance(reranker_raw, dict) and reranker_raw.get("backend") == "litellm":
            backends.add("litellm")
            litellm_reranker = 1
        if isinstance(reranker_raw, dict) and reranker_raw.get("backend") == "qwen":
            local_reranker = 1
        embedding = litellm_spec(embedding_raw, profile_id, "embedding")
        reranker = litellm_spec(reranker_raw, profile_id, "reranker")
        for spec in (embedding, reranker):
            if spec is None:
                continue
            group = gateways.setdefault(spec["key_file_env"], {"embed": [], "rerank": [], "alias_envs": []})
            group["embed" if spec["kind"] == "embedding" else "rerank"].append(spec["alias"])
            if spec["env_name"]:
                group["alias_envs"].append(f'{spec["env_name"]}={spec["alias"]}')

    print("ACTIVE_PROFILES=" + ",".join(active))
    print("NEEDED_BACKENDS=" + ",".join(sorted(backends)))
    print(f"NEEDED_LITELLM_RERANKER={litellm_reranker}")
    print(f"NEEDED_LOCAL_RERANKER={local_reranker}")
    if gateways:
        key_file_envs = list(gateways)
        print("NEEDED_LITELLM_KEY_FILE_ENVS=" + ",".join(key_file_envs))
        for key_file_env, group in gateways.items():
            alias_envs = ",".join(dict.fromkeys(group["alias_envs"]))
            print(
                "LITELLM_GATEWAY="
                + f"key_file_env={key_file_env}"
                + f'|embed_aliases={",".join(group["embed"])}'
                + f'|rerank_aliases={",".join(group["rerank"])}'
                + f"|alias_envs={alias_envs}"
            )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
