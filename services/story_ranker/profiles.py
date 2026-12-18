"""Embedding/similarity profiles for the story ranker sidecar.

A profile is a calibrated, server-approved package: embedding backend + model/alias, reranker
backend + model/alias, locality ("local" | "hosted"), thresholds and a calibration block. Profiles
live in the versioned `profiles.json` next to this module and contain no secrets: a hosted profile
references the alias through an environment variable name, never through the key file.

Which profiles are active in a deployment is decided by the environment:
`STORY_RANKER_PROFILES` (comma-separated ids, default: every id in the file) and
`STORY_RANKER_DEFAULT_PROFILE` (default: the active profile whose backends match the legacy
`STORY_RANKER_EMBEDDING_BACKEND` / `STORY_RANKER_RERANKER_BACKEND` variables, so an unconfigured
deployment keeps exactly its current behavior). The client never picks a model freely: it can only
choose among the profiles the server declares in `GET /v1/profiles`.
"""

from __future__ import annotations

import json
import os
import re
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, Sequence

PROFILES_FILENAME = "profiles.json"
PROFILES_PATH = Path(__file__).with_name(PROFILES_FILENAME)

LOCALITY_LOCAL = "local"
LOCALITY_HOSTED = "hosted"
LOCALITIES = (LOCALITY_LOCAL, LOCALITY_HOSTED)

THRESHOLD_FIELDS = ("min_score", "max_rank", "min_local_similarity", "near_dup_min_cosine")
CALIBRATION_STATUSES = ("calibrated", "provisional")

EMBEDDING_BACKEND_OLLAMA = "ollama"
EMBEDDING_BACKEND_LITELLM = "litellm"
RERANKER_BACKEND_QWEN = "qwen"
RERANKER_BACKEND_LITELLM = "litellm"

# Human-readable reasons (Portuguese, as specified) sent when a profile cannot run on this server.
REASON_OLLAMA_UNREACHABLE = "Ollama não configurado ou não alcançável neste servidor"
REASON_LITELLM_NOT_CONFIGURED = "LiteLLM não configurado neste servidor"
REASON_LOCAL_RERANKER_MISSING = "O modelo local do reranker não está instalado neste servidor"

PROBE_TIMEOUT_SECONDS = 2.0

_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


@dataclass(frozen=True)
class Profile:
    id: str
    label: str
    locality: str
    embedding: dict
    reranker: dict
    thresholds: dict[str, float]
    calibration: dict

    @property
    def embedding_backend(self) -> str:
        return str(self.embedding.get("backend", ""))

    @property
    def reranker_backend(self) -> str:
        return str(self.reranker.get("backend", ""))


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(f"profiles.json: {message}")


def _validate_thresholds(raw: object, profile_id: str) -> dict[str, float]:
    _require(isinstance(raw, dict), f"profile {profile_id!r} needs a thresholds object")
    thresholds: dict[str, float] = {}
    for field in THRESHOLD_FIELDS:
        value = raw.get(field)
        _require(
            isinstance(value, (int, float)) and not isinstance(value, bool) and value == value,
            f"profile {profile_id!r}: thresholds.{field} must be a number",
        )
        thresholds[field] = float(value)
    _require(thresholds["min_score"] > 0, f"profile {profile_id!r}: thresholds.min_score must be positive")
    _require(thresholds["max_rank"] >= 1, f"profile {profile_id!r}: thresholds.max_rank must be at least 1")
    _require(
        0 <= thresholds["min_local_similarity"] <= 1,
        f"profile {profile_id!r}: thresholds.min_local_similarity must be within 0..1",
    )
    _require(
        0 <= thresholds["near_dup_min_cosine"] <= 1,
        f"profile {profile_id!r}: thresholds.near_dup_min_cosine must be within 0..1",
    )
    return thresholds


def _validate_backend_spec(raw: object, profile_id: str, kind: str, allowed: Sequence[str]) -> dict:
    _require(isinstance(raw, dict), f"profile {profile_id!r} needs a {kind} object")
    backend = raw.get("backend")
    _require(backend in allowed, f"profile {profile_id!r}: {kind}.backend must be one of {allowed}")
    if backend == EMBEDDING_BACKEND_LITELLM or (kind == "reranker" and backend == RERANKER_BACKEND_LITELLM):
        alias_env = raw.get("model_alias_env")
        _require(
            isinstance(alias_env, str) and alias_env.isupper() and alias_env.replace("_", "").isalnum(),
            f"profile {profile_id!r}: {kind}.model_alias_env must name an environment variable",
        )
    return dict(raw)


def _validate_calibration(raw: object, profile_id: str) -> dict:
    _require(isinstance(raw, dict), f"profile {profile_id!r} needs a calibration object")
    status = raw.get("status")
    _require(status in CALIBRATION_STATUSES, f"profile {profile_id!r}: calibration.status must be one of {CALIBRATION_STATUSES}")
    dataset = raw.get("dataset")
    _require(isinstance(dataset, str) and dataset.strip(), f"profile {profile_id!r}: calibration.dataset must be a non-empty string")
    date = raw.get("date")
    _require(isinstance(date, str) and date.strip(), f"profile {profile_id!r}: calibration.date must be a non-empty string")
    calibration = dict(raw)
    for field in ("precision_at_10", "precision_at_20"):
        value = calibration.get(field)
        _require(
            value is None or (isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 1),
            f"profile {profile_id!r}: calibration.{field} must be null or within 0..1",
        )
    return calibration


def parse_profiles(document: object, *, source: str = PROFILES_FILENAME) -> list[Profile]:
    """Validate a decoded profiles.json document and return its profiles, in file order."""
    _require(isinstance(document, dict), f"{source}: top level must be an object")
    raw_profiles = document.get("profiles")
    _require(isinstance(raw_profiles, list) and raw_profiles, f"{source}: profiles must be a non-empty list")
    profiles: list[Profile] = []
    seen: set[str] = set()
    for raw in raw_profiles:
        _require(isinstance(raw, dict), f"{source}: every profile must be an object")
        profile_id = raw.get("id")
        _require(isinstance(profile_id, str) and _ID_RE.match(profile_id), f"{source}: profile id must match {_ID_RE.pattern}")
        _require(profile_id not in seen, f"{source}: duplicate profile id {profile_id!r}")
        seen.add(profile_id)
        label = raw.get("label")
        _require(isinstance(label, str) and label.strip(), f"profile {profile_id!r}: label must be a non-empty string")
        locality = raw.get("locality")
        _require(locality in LOCALITIES, f"profile {profile_id!r}: locality must be one of {LOCALITIES}")
        profiles.append(
            Profile(
                id=profile_id,
                label=label.strip(),
                locality=locality,
                embedding=_validate_backend_spec(raw.get("embedding"), profile_id, "embedding", (EMBEDDING_BACKEND_OLLAMA, EMBEDDING_BACKEND_LITELLM)),
                reranker=_validate_backend_spec(raw.get("reranker"), profile_id, "reranker", (RERANKER_BACKEND_QWEN, RERANKER_BACKEND_LITELLM)),
                thresholds=_validate_thresholds(raw.get("thresholds"), profile_id),
                calibration=_validate_calibration(raw.get("calibration"), profile_id),
            )
        )
    return profiles


def load_profiles(path: str | Path | None = None) -> list[Profile]:
    resolved = Path(path) if path is not None else PROFILES_PATH
    document = json.loads(resolved.read_text(encoding="utf-8"))
    return parse_profiles(document, source=str(resolved))


class ProfileRegistry:
    """The versioned profiles, filtered to the active ids, with the deployment's default resolved."""

    def __init__(self, profiles: Sequence[Profile], active_ids: Sequence[str], default_id: str) -> None:
        self._profiles = {profile.id: profile for profile in profiles}
        self._active_ids = list(active_ids)
        self._default_id = default_id

    @classmethod
    def from_env(
        cls,
        environ: Mapping[str, str] | None = None,
        profiles_path: str | Path | None = None,
    ) -> "ProfileRegistry":
        values = os.environ if environ is None else environ
        profiles = load_profiles(profiles_path or values.get("STORY_RANKER_PROFILES_FILE") or None)
        by_id = {profile.id: profile for profile in profiles}

        raw_active = values.get("STORY_RANKER_PROFILES", "").strip()
        if raw_active:
            active_ids = [item.strip() for item in raw_active.split(",") if item.strip()]
            unknown = [profile_id for profile_id in active_ids if profile_id not in by_id]
            if unknown or not active_ids:
                raise ValueError(f"STORY_RANKER_PROFILES names unknown profiles: {unknown or raw_active!r}")
        else:
            active_ids = [profile.id for profile in profiles]

        default_id = cls._resolve_default(values, profiles, active_ids)
        return cls(profiles, active_ids, default_id)

    @staticmethod
    def _resolve_default(
        values: Mapping[str, str],
        profiles: Sequence[Profile],
        active_ids: Sequence[str],
    ) -> str:
        raw_default = values.get("STORY_RANKER_DEFAULT_PROFILE", "").strip()
        if raw_default:
            if raw_default not in active_ids:
                raise ValueError("STORY_RANKER_DEFAULT_PROFILE must name an active profile")
            return raw_default
        # No explicit default: keep the current behavior, i.e. the active profile whose backends
        # match the legacy STORY_RANKER_EMBEDDING_BACKEND / STORY_RANKER_RERANKER_BACKEND variables.
        embedding_backend = (values.get("STORY_RANKER_EMBEDDING_BACKEND") or EMBEDDING_BACKEND_OLLAMA).strip()
        reranker_backend = (values.get("STORY_RANKER_RERANKER_BACKEND") or RERANKER_BACKEND_QWEN).strip()
        for profile_id in active_ids:
            profile = next(item for item in profiles if item.id == profile_id)
            if profile.embedding_backend == embedding_backend and profile.reranker_backend == reranker_backend:
                return profile_id
        return active_ids[0]

    @property
    def default_id(self) -> str:
        return self._default_id

    @property
    def active(self) -> list[Profile]:
        return [self._profiles[profile_id] for profile_id in self._active_ids]

    def get(self, profile_id: str) -> Profile | None:
        if profile_id not in self._active_ids:
            return None
        return self._profiles[profile_id]

    def public_document(self, availability: Mapping[str, tuple[bool, str | None]]) -> dict:
        """The GET /v1/profiles payload: no backends' internals, no secrets, no model aliases."""
        profiles_payload = []
        for profile in self.active:
            available, reason = availability.get(profile.id, (False, None))
            entry = {
                "id": profile.id,
                "label": profile.label,
                "locality": profile.locality,
                "available": bool(available),
                "calibration": dict(profile.calibration),
                "thresholds": dict(profile.thresholds),
            }
            if not available:
                entry["reason"] = reason or "Perfil indisponível neste servidor"
            profiles_payload.append(entry)
        return {"default": self._default_id, "profiles": profiles_payload}


def _ollama_reachable(base_url: str, timeout: float = PROBE_TIMEOUT_SECONDS) -> bool:
    try:
        request = urllib.request.Request(f"{base_url.rstrip('/')}/api/tags", method="GET")
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status == 200
    except Exception:
        return False


def _local_reranker_snapshot_present() -> bool:
    # Cheap check only (no file hashing): the frozen HF snapshot directory must exist. Full
    # verification happens when the model is actually loaded.
    from services.story_ranker.adapters import _resolve_hf_snapshot_dir

    return _resolve_hf_snapshot_dir().is_dir()


def check_profile_availability(profile: Profile, environ: Mapping[str, str] | None = None) -> tuple[bool, str | None]:
    """Whether `profile`'s backends are configured (and lightly reachable) on this server.

    Returns (available, reason). Reasons are the readable Portuguese strings the client shows.
    Never raises: an unavailable profile is a normal state, not an error.
    """
    values = os.environ if environ is None else environ

    embedding = profile.embedding
    if embedding.get("backend") == EMBEDDING_BACKEND_OLLAMA:
        base_url = values.get("OLLAMA_BASE_URL") or "http://127.0.0.1:11434"
        if not _ollama_reachable(base_url):
            return False, REASON_OLLAMA_UNREACHABLE
    elif embedding.get("backend") == EMBEDDING_BACKEND_LITELLM:
        alias_env = str(embedding.get("model_alias_env", "STORY_RANKER_EMBEDDING_MODEL_ALIAS"))
        if (
            not values.get("STORY_RANKER_LITELLM_BASE_URL", "").strip()
            or not values.get(alias_env, "").strip()
            or not values.get("STORY_RANKER_LITELLM_API_KEY_FILE", "").strip()
        ):
            return False, REASON_LITELLM_NOT_CONFIGURED

    reranker = profile.reranker
    if reranker.get("backend") == RERANKER_BACKEND_QWEN:
        if not _local_reranker_snapshot_present():
            return False, REASON_LOCAL_RERANKER_MISSING
    elif reranker.get("backend") == RERANKER_BACKEND_LITELLM:
        alias_env = str(reranker.get("model_alias_env", "STORY_RANKER_RERANKER_MODEL_ALIAS"))
        if (
            not values.get("STORY_RANKER_LITELLM_BASE_URL", "").strip()
            or not values.get(alias_env, "").strip()
            or not values.get("STORY_RANKER_LITELLM_API_KEY_FILE", "").strip()
        ):
            return False, REASON_LITELLM_NOT_CONFIGURED

    return True, None
