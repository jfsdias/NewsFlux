"""Read-only preflight for STORY_RANKER_PROFILES (ops/deploy/story-ranker/deploy.sh).

Standard library only: deploy.sh runs this with the host's `python3 -I`, where the service package is
not installed. Validates, before any container change, that

- the profiles file parses and has no duplicate ids,
- every id in STORY_RANKER_PROFILES exists in the file, with no duplicates in the list,
- STORY_RANKER_DEFAULT_PROFILE (when set) names an active id,

and prints the backends the active profiles need, so the deploy can wire Ollama and LiteLLM at once:

    ACTIVE_PROFILES=id1,id2
    NEEDED_BACKENDS=litellm,ollama
    NEEDED_LITELLM_RERANKER=0|1

On failure prints one CODE= line and exits 1; the caller turns it into PREFLIGHT=BLOCKED.
"""

from __future__ import annotations

import json
import sys


def block(code: str) -> None:
    print(f"CODE={code}")
    sys.exit(1)


def code_for_id(prefix: str, profile_id: str) -> str:
    return f"{prefix}_{profile_id.upper().replace('-', '_')}"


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

    active = [item.strip() for item in raw_active.split(",") if item.strip()]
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
    for profile_id in active:
        raw = known[profile_id]
        embedding = raw.get("embedding")
        reranker = raw.get("reranker")
        if isinstance(embedding, dict):
            backend = embedding.get("backend")
            if backend in ("ollama", "litellm"):
                backends.add(str(backend))
        if isinstance(reranker, dict) and reranker.get("backend") == "litellm":
            backends.add("litellm")
            litellm_reranker = 1
    print("ACTIVE_PROFILES=" + ",".join(active))
    print("NEEDED_BACKENDS=" + ",".join(sorted(backends)))
    print(f"NEEDED_LITELLM_RERANKER={litellm_reranker}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
