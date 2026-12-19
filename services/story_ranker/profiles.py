"""Embedding/similarity profiles for the story ranker sidecar.

A profile is a calibrated, server-approved package: embedding backend + model/alias, reranker
backend + model/alias, locality ("local" | "hosted"), thresholds and a calibration block. Profiles
live in the versioned `profiles.json` next to this module and contain no secrets: a LiteLLM model
alias is either literal in the file (a home-local alias such as homebrain-qwen-m4) or referenced
through an environment variable name (a hosted profile), and the key file is always referenced
through an environment variable name, never through a path.

Which profiles are active in a deployment is decided by the environment:
- `STORY_RANKER_PROFILES` unset: exactly one synthesized `server-default` profile is built from the
  current environment (backends, aliases and models from the legacy `STORY_RANKER_EMBEDDING_BACKEND` /
  `STORY_RANKER_RERANKER_BACKEND` variables, the pre-profile thresholds, provisional calibration), so a
  legacy deployment keeps exactly its current behavior. The ids in `profiles.json` are inert then.
- `STORY_RANKER_PROFILES` set: a comma-separated list of ids that must exist in `profiles.json`, without
  duplicates; `STORY_RANKER_DEFAULT_PROFILE` (default: the active profile whose backends match the legacy
  backend variables) must name one of them.

The client never picks a model freely: it can only choose among the profiles the server declares in
`GET /v1/profiles`. Unavailability is reported as a machine-readable `reason_code`, never as text: the
client maps the code to its own localized string, so no server text ever reaches the UI.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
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

# Machine-readable reason codes sent when a profile cannot run on this server. The client maps each
# code to a localized string (src/locales/en-US.json); the raw code or any server text never reaches the UI.
REASON_OLLAMA_UNREACHABLE = "OLLAMA_UNREACHABLE"
REASON_LITELLM_NOT_CONFIGURED = "LITELLM_NOT_CONFIGURED"
REASON_LITELLM_KEY_MISSING = "LITELLM_KEY_MISSING"
REASON_GATEWAY_UNREACHABLE = "GATEWAY_UNREACHABLE"
REASON_GATEWAY_KEY_REJECTED = "GATEWAY_KEY_REJECTED"
REASON_LOCAL_RERANKER_MISSING = "LOCAL_RERANKER_MISSING"
REASON_INFERENCE_FAILED = "INFERENCE_FAILED"
REASON_UNKNOWN_PROFILE = "UNKNOWN_PROFILE"
REASON_UNAVAILABLE = "UNAVAILABLE"

# The profile synthesized for a deployment that sets no STORY_RANKER_PROFILES: exactly the legacy
# environment's backends/aliases/models, the pre-profile thresholds and a provisional calibration.
SERVER_DEFAULT_PROFILE_ID = "server-default"
SERVER_DEFAULT_LABEL = "Server default"
# The thresholds the server used before profiles existed (the client's fallback constants live in
# src/utils/story-candidate-request.js; keep them in sync).
LEGACY_THRESHOLDS = {
    "min_score": 2.125,
    "max_rank": 10,
    "min_local_similarity": 0.2,
    "near_dup_min_cosine": 0.92,
}

PROBE_TIMEOUT_SECONDS = 2.0

_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
# A LiteLLM model alias, literal in the file (same rule as gateway.valid_alias).
_ALIAS_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}")
# A key file env name: STORY_RANKER_<SECTION>_API_KEY_FILE, so ops/deploy/story-ranker/deploy.sh can
# derive the host-side variable (STORY_RANKER_<SECTION>_KEY_FILE) and the in-container secret path.
_API_KEY_FILE_ENV_RE = re.compile(r"^STORY_RANKER_[A-Z0-9]+(?:_[A-Z0-9]+)*_API_KEY_FILE$")

DEFAULT_LITELLM_API_KEY_FILE_ENV = "STORY_RANKER_LITELLM_API_KEY_FILE"
EMBEDDING_ALIAS_ENV = "STORY_RANKER_EMBEDDING_MODEL_ALIAS"
RERANKER_ALIAS_ENV = "STORY_RANKER_RERANKER_MODEL_ALIAS"

MAX_SPEC_TIMEOUT_SECONDS = 3600.0
MAX_SPEC_WORKERS = 8


def _valid_env_name(value: object) -> bool:
    return isinstance(value, str) and bool(value) and value.isupper() and value.replace("_", "").isalnum()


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
    if backend in (EMBEDDING_BACKEND_LITELLM, RERANKER_BACKEND_LITELLM):
        # The alias is either literal in the file (homebrain-qwen-m4) or referenced through an
        # environment variable name (the hosted profiles); exactly one of the two.
        literal = raw.get("model_alias")
        alias_env = raw.get("model_alias_env")
        has_literal = isinstance(literal, str) and bool(literal)
        has_env = isinstance(alias_env, str) and bool(alias_env)
        _require(
            has_literal != has_env,
            f"profile {profile_id!r}: {kind} needs exactly one of model_alias or model_alias_env",
        )
        if has_literal:
            _require(
                _ALIAS_RE.fullmatch(literal) is not None,
                f"profile {profile_id!r}: {kind}.model_alias must match {_ALIAS_RE.pattern}",
            )
        else:
            _require(
                _valid_env_name(alias_env),
                f"profile {profile_id!r}: {kind}.model_alias_env must name an environment variable",
            )
        # The key file is always referenced by an environment variable name, never by a path: the name
        # must let deploy.sh derive the host variable and the in-container secret path.
        key_file_env = raw.get("api_key_file_env", DEFAULT_LITELLM_API_KEY_FILE_ENV)
        _require(
            isinstance(key_file_env, str) and _API_KEY_FILE_ENV_RE.fullmatch(key_file_env) is not None,
            f"profile {profile_id!r}: {kind}.api_key_file_env must match {_API_KEY_FILE_ENV_RE.pattern}",
        )
        timeout = raw.get("timeout_seconds")
        if timeout is not None:
            _require(
                isinstance(timeout, (int, float)) and not isinstance(timeout, bool)
                and 0 < float(timeout) <= MAX_SPEC_TIMEOUT_SECONDS,
                f"profile {profile_id!r}: {kind}.timeout_seconds must be within 0..{MAX_SPEC_TIMEOUT_SECONDS:g}",
            )
        workers = raw.get("workers")
        if workers is not None:
            _require(
                isinstance(workers, int) and not isinstance(workers, bool) and 1 <= workers <= MAX_SPEC_WORKERS,
                f"profile {profile_id!r}: {kind}.workers must be an integer within 1..{MAX_SPEC_WORKERS}",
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


def synthesize_server_default_profile(values: Mapping[str, str]) -> Profile:
    """The single profile of a legacy deployment (no STORY_RANKER_PROFILES): built from the current
    environment exactly like the pre-profile `build_embedder` / `build_reranker` did — same backends,
    same alias env names, same models — with the pre-profile thresholds and a provisional calibration."""
    embedding_backend = (values.get("STORY_RANKER_EMBEDDING_BACKEND") or EMBEDDING_BACKEND_OLLAMA).strip()
    reranker_backend = (values.get("STORY_RANKER_RERANKER_BACKEND") or RERANKER_BACKEND_QWEN).strip()
    if embedding_backend not in (EMBEDDING_BACKEND_OLLAMA, EMBEDDING_BACKEND_LITELLM):
        raise ValueError(
            f"STORY_RANKER_EMBEDDING_BACKEND must be one of {(EMBEDDING_BACKEND_OLLAMA, EMBEDDING_BACKEND_LITELLM)}"
        )
    if reranker_backend not in (RERANKER_BACKEND_QWEN, RERANKER_BACKEND_LITELLM):
        raise ValueError(f"STORY_RANKER_RERANKER_BACKEND must be one of {(RERANKER_BACKEND_QWEN, RERANKER_BACKEND_LITELLM)}")
    embedding: dict = {"backend": embedding_backend}
    if embedding_backend == EMBEDDING_BACKEND_LITELLM:
        embedding["model_alias_env"] = "STORY_RANKER_EMBEDDING_MODEL_ALIAS"
    reranker: dict = {"backend": reranker_backend}
    if reranker_backend == RERANKER_BACKEND_LITELLM:
        reranker["model_alias_env"] = "STORY_RANKER_RERANKER_MODEL_ALIAS"
    locality = (
        LOCALITY_HOSTED
        if EMBEDDING_BACKEND_LITELLM in (embedding_backend, reranker_backend)
        else LOCALITY_LOCAL
    )
    return Profile(
        id=SERVER_DEFAULT_PROFILE_ID,
        label=SERVER_DEFAULT_LABEL,
        locality=locality,
        embedding=embedding,
        reranker=reranker,
        thresholds=dict(LEGACY_THRESHOLDS),
        calibration={
            "status": "provisional",
            "dataset": "legacy environment variables",
            "date": "unspecified",
            "precision_at_10": None,
            "precision_at_20": None,
        },
    )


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

        raw_active = values.get("STORY_RANKER_PROFILES", "").strip()
        if not raw_active:
            # Legacy deployment: no STORY_RANKER_PROFILES, so the ids in profiles.json are inert and the
            # server runs exactly one synthesized profile built from the current environment.
            profile = synthesize_server_default_profile(values)
            raw_default = values.get("STORY_RANKER_DEFAULT_PROFILE", "").strip()
            if raw_default and raw_default != profile.id:
                raise ValueError("STORY_RANKER_DEFAULT_PROFILE must name an active profile")
            return cls([profile], [profile.id], profile.id)

        profiles = load_profiles(profiles_path or values.get("STORY_RANKER_PROFILES_FILE") or None)
        by_id = {profile.id: profile for profile in profiles}
        active_ids = [item.strip() for item in raw_active.split(",") if item.strip()]
        if not active_ids:
            raise ValueError(f"STORY_RANKER_PROFILES names unknown profiles: {raw_active!r}")
        seen: set[str] = set()
        for profile_id in active_ids:
            if profile_id in seen:
                raise ValueError(f"STORY_RANKER_PROFILES has duplicate profile id {profile_id!r}")
            seen.add(profile_id)
        unknown = [profile_id for profile_id in active_ids if profile_id not in by_id]
        if unknown:
            raise ValueError(f"STORY_RANKER_PROFILES names unknown profiles: {unknown}")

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
        """The GET /v1/profiles payload: no backends' internals, no secrets, no model aliases, and only
        machine-readable reason codes (the client localizes them; server text never reaches the UI)."""
        profiles_payload = []
        for profile in self.active:
            available, reason_code = availability.get(profile.id, (False, None))
            entry = {
                "id": profile.id,
                "label": profile.label,
                "locality": profile.locality,
                "available": bool(available),
                "calibration": dict(profile.calibration),
                "thresholds": dict(profile.thresholds),
            }
            if not available:
                entry["reason_code"] = reason_code or REASON_UNAVAILABLE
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


class GatewayProbe:
    """The light gateway probe behind a LiteLLM profile's `available` flag: one GET /v1/models per
    probe, with the adapters' FailureCooldown in front, so a gateway that just failed is not asked
    again until the cooldown expires (and a success resets it). One probe per (base URL, key file,
    peer), shared by all profiles that use the same gateway."""

    def __init__(self, clock=time.monotonic) -> None:
        from services.story_ranker.adapters import FailureCooldown

        self._clock = clock
        self._cooldowns: dict[tuple, object] = {}
        self._lock = threading.Lock()
        self._failure_cooldown = FailureCooldown

    def probe(
        self,
        *,
        base_url: str,
        api_key: str,
        private_peer: str | None,
        aliases: Sequence[str],
        timeout: float = PROBE_TIMEOUT_SECONDS,
        connection_factory=None,
    ) -> str | None:
        """None when the gateway answers and lists every alias for this key, else a reason code."""
        from services.story_ranker.gateway import GatewayClient, GatewayError

        # One cooldown per (gateway, key): two profiles may share a base URL with different keys
        # (mistral-hosted and homebrain-local), and a failure of one key must not cool down the other.
        key = (base_url, private_peer, hashlib.sha256(api_key.encode("ascii")).hexdigest())
        with self._lock:
            cooldown = self._cooldowns.get(key)
            if cooldown is None:
                cooldown = self._failure_cooldown(self._clock)
                self._cooldowns[key] = cooldown
        try:
            cooldown.check("LiteLLM gateway probe")
        except RuntimeError:
            return REASON_GATEWAY_UNREACHABLE
        try:
            client = GatewayClient(
                base_url,
                api_key,
                private_peer=private_peer,
                timeout_seconds=timeout,
                **({"connection_factory": connection_factory} if connection_factory is not None else {}),
            )
            models = client.list_models()
        except GatewayError as error:
            cooldown.failure()
            return REASON_GATEWAY_KEY_REJECTED if error.code == "GATEWAY_KEY_REJECTED" else REASON_GATEWAY_UNREACHABLE
        except Exception:
            cooldown.failure()
            return REASON_GATEWAY_UNREACHABLE
        if any(alias not in models for alias in aliases):
            cooldown.success()
            return REASON_LITELLM_NOT_CONFIGURED
        cooldown.success()
        return None


_GATEWAY_PROBE: GatewayProbe | None = None
_GATEWAY_PROBE_LOCK = threading.Lock()


def _gateway_probe() -> GatewayProbe:
    global _GATEWAY_PROBE
    with _GATEWAY_PROBE_LOCK:
        if _GATEWAY_PROBE is None:
            _GATEWAY_PROBE = GatewayProbe()
        return _GATEWAY_PROBE


def _resolve_alias(spec: Mapping[str, object], values: Mapping[str, str], default_env: str) -> str:
    """The spec's model alias: the literal `model_alias` when present, else the value of the
    `model_alias_env` variable in the environment."""
    literal = spec.get("model_alias")
    if isinstance(literal, str) and literal:
        return literal
    env_name = str(spec.get("model_alias_env", default_env))
    return (values.get(env_name) or "").strip()


def _litellm_gateway_check(
    values: Mapping[str, str],
    *,
    key_file_env: str,
    aliases: Sequence[str],
    gateway_probe: GatewayProbe | None = None,
) -> str | None:
    """The LiteLLM side of a profile: configured (base URL + aliases), the key file named by
    `key_file_env` present and readable, and the gateway answering the probe. Returns None when
    usable, else a reason code."""
    from services.story_ranker.gateway import read_private_key_file, valid_base_url

    base_url = values.get("STORY_RANKER_LITELLM_BASE_URL", "").strip()
    peer = values.get("STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER", "").strip() or None
    if not base_url or not valid_base_url(base_url) or any(not alias for alias in aliases):
        return REASON_LITELLM_NOT_CONFIGURED
    key = read_private_key_file(values.get(key_file_env, ""))
    if key is None:
        return REASON_LITELLM_KEY_MISSING
    probe = gateway_probe if gateway_probe is not None else _gateway_probe()
    return probe.probe(base_url=base_url, api_key=key, private_peer=peer, aliases=aliases)


def check_profile_availability(
    profile: Profile,
    environ: Mapping[str, str] | None = None,
    *,
    gateway_probe: GatewayProbe | None = None,
) -> tuple[bool, str | None]:
    """Whether `profile`'s backends are really available on this server.

    Returns (available, reason_code). A LiteLLM backend is available only when its key file exists and
    is readable and the gateway answers a light probe (probed at startup and re-probed on the service's
    periodic refresh, with the FailureCooldown in front). Several LiteLLM specs may share one gateway
    with different keys (mistral-hosted and homebrain-local): they are grouped by key file env, and each
    group is checked on its own. Never raises: an unavailable profile is a normal state, not an error.
    """
    values = os.environ if environ is None else environ

    embedding = profile.embedding
    if embedding.get("backend") == EMBEDDING_BACKEND_OLLAMA:
        base_url = values.get("OLLAMA_BASE_URL") or "http://127.0.0.1:11434"
        if not _ollama_reachable(base_url):
            return False, REASON_OLLAMA_UNREACHABLE

    reranker = profile.reranker
    if reranker.get("backend") == RERANKER_BACKEND_QWEN:
        if not _local_reranker_snapshot_present():
            return False, REASON_LOCAL_RERANKER_MISSING

    # Every LiteLLM spec of the profile (embedding and/or reranker), grouped by the key file env:
    # each group needs the shared gateway configured, its key file readable, and the probe to pass.
    groups: dict[str, list[str]] = {}
    for spec, default_env in (
        (embedding, EMBEDDING_ALIAS_ENV),
        (reranker, RERANKER_ALIAS_ENV),
    ):
        if spec.get("backend") not in (EMBEDDING_BACKEND_LITELLM, RERANKER_BACKEND_LITELLM):
            continue
        alias = _resolve_alias(spec, values, default_env)
        key_file_env = str(spec.get("api_key_file_env", DEFAULT_LITELLM_API_KEY_FILE_ENV))
        groups.setdefault(key_file_env, []).append(alias)
    for key_file_env, aliases in groups.items():
        reason_code = _litellm_gateway_check(
            values, key_file_env=key_file_env, aliases=aliases, gateway_probe=gateway_probe
        )
        if reason_code is not None:
            return False, reason_code

    return True, None
