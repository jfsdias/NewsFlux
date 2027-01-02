"""HTTP API of the NewsFlux story-candidate ranker sidecar.

Routes: GET /healthz, GET /v1/profiles, POST /v1/rank, POST /v1/near-duplicates, POST
/v1/affinity, POST /v1/same-story, POST /v1/triage-review. Ranking, near-duplicate detection and affinity authenticate
the caller's existing Miniflux API key (the same gate as the reading-signals sidecar) and run
through a bounded, per-account fair queue, because one inference request keeps the CPU busy for a
long time. Near-duplicates and affinity only compare title vectors, so they have a queue of their
own and do not need the ranking's place. /v1/triage-review uses the same auth and Origin checks, but talks to the LiteLLM gateway
(concurrency 1, 30 s timeout) instead of the queue. /v1/same-story reads the authenticated
owner's in-memory links without inference: the copies of `ids`, or what came after the stories of `follow`.

Ranking runs on a similarity profile: the client may pass a `profile` id in the request body, but only
one the server declares in GET /v1/profiles; without one it gets the deployment's default. When
STORY_RANKER_PROFILES is unset the server synthesizes a single `server-default` profile from the legacy
environment variables, so a pre-profile deployment behaves exactly as before. Each profile has its own
embedder/reranker pair, model contract and LRU caches.
Unavailability and inference failures answer with code PROFILE_UNAVAILABLE and a machine-readable
`reason_code` (never server text in the UI).

/v1/near-duplicates answers raw title-embedding cosine pairs (same feed included, 72 h window, no
rerank) for the client's feed triage; the cosine floor is the active profile's `near_dup_min_cosine`
when present, else STORY_RANKER_NEAR_DUP_MIN_COSINE. /v1/affinity answers, for each of the client's
`candidates`, the max cosine of its title embedding to any `history` title (history rows with the
candidate's own id excluded, empty history -> 0; titles only, no rerank, no LLM) for the prominence
score's affinity term; candidates <= 200, history <= 100, title <= 300 chars, violations answer 400
with a `reason_code`. `id` is required for candidates; for history rows the key is either absent
(id-less row, never excluded) or a positive int used for the same-id exclusion — an explicit
`"id": null` is rejected like any other non-integer. /v1/triage-review asks the triage LLM alias
(STORY_RANKER_TRIAGE_LLM_MODEL) to confirm or clear uncertain marks — titles only — and fails soft:
{available: false, reason_code} when the key file or gateway is missing, partial verdicts plus a
reason_code when a call fails. /v1/rank is unchanged.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import math
import os
import select
import socket
import ssl
import threading
import time
from collections import Counter, deque
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from services.article_intel_auth.auth import AuthenticatedPrincipal, MinifluxAuthService
from services.article_intel_auth.config import AuthSettings
from services.article_intel_auth.errors import AuthError
from services.story_ranker.adapters import (
    QWEN_RERANKER_MODEL,
    QWEN_RERANKER_REVISION,
    RERANKER_BACKEND_LITELLM,
    RERANKER_BACKEND_QWEN,
    LiteLLMEmbedder,
    LiteLLMReranker,
    OllamaEmbedder,
    QwenReranker,
    build_embedder_for_spec,
    build_reranker_for_spec,
    build_runtime_provenance_receipt,
    configure_deterministic_cpu_runtime,
    reranker_dtype,
    reranker_threads,
)
from services.story_ranker.background import BackgroundRanker, build as build_background
from services.story_ranker.core import (
    AffinityValidationError,
    RankingStopped,
    CANDIDATE_K,
    NEAR_DUP_REVIEW_FLOOR,
    NEAR_DUP_TOP_K,
    NEAR_DUP_WINDOW_HOURS,
    PAIR_WINDOW_HOURS,
    affinity_scores,
    find_near_duplicates,
    near_duplicate_min_cosine,
    rank_story_candidates,
)
from services.story_ranker.follow import validate_follow
from services.story_ranker.same_story import validate_ids
from services.story_ranker.profiles import (
    REASON_INFERENCE_FAILED,
    REASON_UNAVAILABLE,
    REASON_UNKNOWN_PROFILE,
    Profile,
    ProfileRegistry,
    check_profile_availability,
)
from services.story_ranker.triage_review import (
    TriageReviewUnavailable,
    TriageReviewer,
    normalize_items as normalize_triage_review_items,
)

MAX_ENTRIES = 200
MAX_REQUEST_BYTES = 256 * 1024
# Socket timeout for every read of a request (headers and body): a client that drips bytes is dropped.
REQUEST_READ_TIMEOUT_SECONDS = 15
# The queue of the requests that only compare title vectors. One Home load sends up to three together, and the Reader waits
# 1.5 seconds for each.
TITLES_MAX_WAITING = 8
TITLES_PER_ACCOUNT = 4
_LOGGER = logging.getLogger("newsflux.story_ranker")


@dataclass(frozen=True)
class ServerSettings:
    trusted_proxy_ips: frozenset[str]
    host: str = "0.0.0.0"
    port: int = 8787
    # Requests allowed to wait for the single inference slot, and how long each may wait.
    max_waiting: int = 2
    queue_wait_seconds: float = 20.0
    retry_after_seconds: int = 10

    @classmethod
    def from_env(cls, environ: dict[str, str] | None = None) -> ServerSettings:
        values = os.environ if environ is None else environ
        raw_ips = [item.strip() for item in values.get("STORY_RANKER_TRUSTED_PROXY_IPS", "").split(",") if item.strip()]
        if not raw_ips:
            raise ValueError("STORY_RANKER_TRUSTED_PROXY_IPS must contain at least one IP")
        try:
            ips = frozenset(ipaddress.ip_address(item).compressed for item in raw_ips)
        except ValueError:
            raise ValueError("STORY_RANKER_TRUSTED_PROXY_IPS must contain IP addresses") from None
        return cls(
            trusted_proxy_ips=ips,
            host=values.get("STORY_RANKER_HOST", cls.host),
            port=int(values.get("STORY_RANKER_PORT", str(cls.port))),
            max_waiting=int(values.get("STORY_RANKER_MAX_WAITING", str(cls.max_waiting))),
            queue_wait_seconds=float(values.get("STORY_RANKER_QUEUE_WAIT_SECONDS", str(cls.queue_wait_seconds))),
            retry_after_seconds=int(values.get("STORY_RANKER_RETRY_AFTER_SECONDS", str(cls.retry_after_seconds))),
        )


class InferenceGate:
    """One inference slot, a short FIFO waiting room and at most `per_account` requests per account.

    Callers never hold a lock while waiting: a full room, an account with no place left or a wait that exceeds
    `wait_seconds` is refused at once so the HTTP layer can answer 429 with Retry-After.
    """

    def __init__(self, *, max_waiting: int, wait_seconds: float, per_account: int = 1) -> None:
        self._max_waiting = max_waiting
        self._per_account = per_account
        self._wait_seconds = wait_seconds
        self._condition = threading.Condition()
        self._queue: deque[object] = deque()
        self._accounts: Counter[str] = Counter()
        self._active = False

    def acquire(self, account: str) -> bool:
        with self._condition:
            if self._accounts[account] >= self._per_account or len(self._queue) >= self._max_waiting:
                return False
            ticket = object()
            self._queue.append(ticket)
            self._accounts[account] += 1
            deadline = time.monotonic() + self._wait_seconds
            while self._active or self._queue[0] is not ticket:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    self._queue.remove(ticket)
                    self._accounts -= Counter({account: 1})
                    self._condition.notify_all()
                    return False
                self._condition.wait(remaining)
            self._queue.popleft()
            self._active = True
            return True

    def release(self, account: str) -> None:
        with self._condition:
            self._active = False
            self._accounts -= Counter({account: 1})
            self._condition.notify_all()

    def acquire_idle(self) -> bool:
        """The slot for background work: only when no request has it or waits for it, and never by waiting."""
        with self._condition:
            if self._active or self._queue:
                return False
            self._active = True
            return True

    def wanted(self) -> bool:
        """Whether a request waits for the slot; background work then stops at the next batch."""
        with self._condition:
            return bool(self._queue)

    def release_idle(self) -> None:
        with self._condition:
            self._active = False
            self._condition.notify_all()


def _model_contract(
    *,
    embedder: OllamaEmbedder | LiteLLMEmbedder | None = None,
    reranker: QwenReranker | LiteLLMReranker | None = None,
) -> dict:
    provenance = build_runtime_provenance_receipt(embedder=embedder, reranker=reranker)
    if provenance["reranker_backend"] == RERANKER_BACKEND_LITELLM:
        # A chat model behind LiteLLM: the alias, no revision; scores are logit(p same event), symmetric.
        reranker_fields = {
            "reranker_backend": RERANKER_BACKEND_LITELLM,
            "reranker": provenance["reranker_model"],
            "reranker_revision": None,
            "scoring": "logit(p_same_event),symmetric",
        }
    else:
        reranker_fields = {
            "reranker_backend": RERANKER_BACKEND_QWEN,
            "reranker": QWEN_RERANKER_MODEL,
            "reranker_revision": QWEN_RERANKER_REVISION,
            "scoring": "mean(raw_logit_A_B,raw_logit_B_A)",
        }
    return {
        # Ollama: the frozen model and digest. LiteLLM: the gateway alias, no digest, dimension 1024 (checked).
        "candidate_generator": provenance["embedding_model"],
        "embedding_backend": provenance["embedding_backend"],
        "embedding_digest": provenance["embedding_digest"],
        "embedding_dimension": provenance["embedding_dimension"],
        "candidate_k": CANDIDATE_K,
        "pair_window_hours": PAIR_WINDOW_HOURS,
        **reranker_fields,
        "runtime_provenance": provenance,
    }


class ModelContract:
    """Provenance receipt built once, not per request (it hashes the reranker snapshot and probes torch).

    The receipt changes only while the models are still unverified: a successful ranking verifies both
    lazily, so `settle()` rebuilds it until both flags are true and is free afterwards.
    """

    def __init__(self, *, embedder: OllamaEmbedder | LiteLLMEmbedder, reranker: QwenReranker | LiteLLMReranker) -> None:
        self._embedder = embedder
        self._reranker = reranker
        self._lock = threading.Lock()
        self._value: dict | None = None

    def get(self) -> dict:
        with self._lock:
            if self._value is None:
                self._value = _model_contract(embedder=self._embedder, reranker=self._reranker)
            return self._value

    def settle(self) -> None:
        with self._lock:
            provenance = (self._value or {}).get("runtime_provenance", {})
            embedding_verified = provenance.get("embedding_verified", provenance.get("embedding_digest_verified"))
            reranker_verified = provenance.get("reranker_verified", provenance.get("reranker_offline_snapshot_verified"))
            if not (embedding_verified and reranker_verified):
                self._value = _model_contract(embedder=self._embedder, reranker=self._reranker)


def _reject_duplicate_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


class ProfileUnavailable(Exception):
    """The requested profile is unknown or its backends are not available on this server."""

    def __init__(self, profile_id: str, reason_code: str | None) -> None:
        super().__init__(f"profile {profile_id!r} is not available")
        self.profile_id = profile_id
        self.reason_code = reason_code


class ProfileRuntime:
    """One profile's embedder, reranker and provenance contract. Adapters (and with them the vector
    and pair LRU caches) are built per profile, with the profile id as cache namespace."""

    def __init__(self, profile: Profile, embedder, reranker) -> None:
        self.profile = profile
        self.embedder = embedder
        self.reranker = reranker
        self.contract = ModelContract(embedder=embedder, reranker=reranker)


def build_profile_runtime(profile: Profile, environ: dict[str, str], *, cache_namespace: str) -> ProfileRuntime:
    embedder = build_embedder_for_spec(profile.embedding, environ, cache_namespace=cache_namespace)
    reranker = build_reranker_for_spec(profile.reranker, environ, cache_namespace=cache_namespace)
    return ProfileRuntime(profile, embedder, reranker)


class ProfileService:
    """Active profiles, their availability and their lazily built runtimes.

    Availability is probed (Ollama reachability, LiteLLM configuration, local snapshot presence) and
    cached for `availability_ttl_seconds`, so /v1/profiles and /v1/rank do not probe on every request.
    """

    def __init__(
        self,
        registry: ProfileRegistry,
        environ: dict[str, str] | None = None,
        *,
        runtime_factory=build_profile_runtime,
        availability_probe=None,
        availability_ttl_seconds: float = 30.0,
        clock=time.monotonic,
    ) -> None:
        self.registry = registry
        self._environ = os.environ if environ is None else environ
        self._runtime_factory = runtime_factory
        self._availability_probe = availability_probe
        self._availability_ttl_seconds = availability_ttl_seconds
        self._clock = clock
        self._runtimes: dict[str, ProfileRuntime] = {}
        self._availability: dict[str, tuple[bool, str | None]] | None = None
        self._availability_at = 0.0
        self._lock = threading.Lock()

    @property
    def environ(self) -> dict[str, str]:
        return self._environ

    def availability(self, *, refresh: bool = False) -> dict[str, tuple[bool, str | None]]:
        with self._lock:
            if (
                refresh
                or self._availability is None
                or self._clock() - self._availability_at > self._availability_ttl_seconds
            ):
                probe = self._availability_probe or (
                    lambda profile: check_profile_availability(profile, self._environ)
                )
                self._availability = {profile.id: probe(profile) for profile in self.registry.active}
                self._availability_at = self._clock()
            return dict(self._availability)

    def document(self) -> dict:
        """The GET /v1/profiles payload."""
        return self.registry.public_document(self.availability())

    def mark_unavailable(self, profile_id: str, reason_code: str) -> None:
        """Record a runtime failure (for example an inference error) so /v1/profiles and /v1/rank report
        the profile as unavailable until the periodic refresh probes it again."""
        with self._lock:
            if self._availability is not None:
                self._availability[profile_id] = (False, reason_code)

    def runtime_for(self, profile_id: str) -> ProfileRuntime:
        with self._lock:
            runtime = self._runtimes.get(profile_id)
            if runtime is None:
                profile = self.registry.get(profile_id)
                if profile is None:
                    raise ProfileUnavailable(profile_id, REASON_UNKNOWN_PROFILE)
                runtime = self._runtime_factory(profile, self._environ, cache_namespace=profile.id)
                self._runtimes[profile_id] = runtime
            return runtime

    def default_runtime(self) -> ProfileRuntime:
        return self.runtime_for(self.registry.default_id)

    def resolve(self, profile_id: str | None) -> tuple[Profile, ProfileRuntime]:
        """Map the client's optional profile field to a runnable profile; absent means the default."""
        requested = (profile_id or "").strip() or self.registry.default_id
        profile = self.registry.get(requested)
        if profile is None:
            raise ProfileUnavailable(requested, REASON_UNKNOWN_PROFILE)
        available, reason_code = self.availability().get(profile.id, (False, None))
        if not available:
            raise ProfileUnavailable(profile.id, reason_code or REASON_UNAVAILABLE)
        return profile, self.runtime_for(profile.id)


def _client_gone(connection: socket.socket) -> bool:
    if isinstance(connection, ssl.SSLSocket):
        return False
    try:
        # Timeout-mode sockets can wait even with MSG_DONTWAIT. There is only one reader.
        readable, _, _ = select.select([connection], [], [], 0)
        return bool(readable) and connection.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT) == b""
    except ConnectionError:
        return True
    except OSError:
        return False


# Nginx Proxy Manager, in front of the Reader, closes a request that has sent nothing for 90 s by default. The deadline is
# checked before each batch, so the answer needs room for the batch that is running when it ends.
MAX_COMPUTE_SECONDS = 75.0
# With ranking ahead of time, a reader waits only this long once this many pairs have their scores: the background work
# finishes the others. It is half of CANDIDATE_K, and more than MAX_COMPUTE_SECONDS gives on a list nobody prepared
# (about 70 to 85).
ANSWER_SECONDS = 15.0
READY_PAIRS = 125


def _max_compute_seconds(environ) -> float:
    """STORY_RANKER_MAX_COMPUTE_SECONDS; a missing, malformed or non-positive value means MAX_COMPUTE_SECONDS."""
    try:
        value = float(environ.get("STORY_RANKER_MAX_COMPUTE_SECONDS", MAX_COMPUTE_SECONDS))
    except (TypeError, ValueError):
        return MAX_COMPUTE_SECONDS
    return value if math.isfinite(value) and value > 0 else MAX_COMPUTE_SECONDS


def make_handler(
    *,
    auth,
    settings: ServerSettings,
    service: ProfileService,
    gate: InferenceGate,
    triage_reviewer: TriageReviewer | None = None,
    background: BackgroundRanker | None = None,
):
    titles_gate = InferenceGate(
        max_waiting=TITLES_MAX_WAITING, wait_seconds=settings.queue_wait_seconds, per_account=TITLES_PER_ACCOUNT
    )

    class StoryRankerHandler(BaseHTTPRequestHandler):
        server_version = "NewsFluxStoryRanker/1"
        sys_version = ""
        timeout = REQUEST_READ_TIMEOUT_SECONDS

        def _write_json(self, status: HTTPStatus, payload: dict, headers: dict[str, str] | None = None) -> None:
            self._last_status = int(status)
            body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            self.send_response(status.value)
            self.send_header("content-type", "application/json; charset=utf-8")
            self.send_header("cache-control", "no-store")
            self.send_header("x-content-type-options", "nosniff")
            self.send_header("content-length", str(len(body)))
            for name, value in (headers or {}).items():
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(body)

        def _authenticate(self) -> AuthenticatedPrincipal | None:
            """Authenticate like /v1/rank does; on failure the response is already written."""
            try:
                return auth.authenticate(
                    api_key=self.headers.get("X-Miniflux-API-Key"),
                    claimed_miniflux_base_url=self.headers.get("X-NewsFlux-Miniflux-Server"),
                    request_origin=self.headers.get("Origin"),
                    request_is_secure=self._request_is_secure(),
                )
            except AuthError as exc:
                self._write_json(HTTPStatus(exc.status_code), {"error": exc.code})
            except Exception:  # never leak internals
                _LOGGER.exception("story ranker authentication failed unexpectedly")
                self._write_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "internal_error"})
            return None

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/healthz":
                try:
                    model = service.default_runtime().contract.get()
                except Exception:  # a misconfigured default profile must not take the service down
                    _LOGGER.exception("story ranker default profile contract failed")
                    model = None
                self._write_json(
                    HTTPStatus.OK,
                    {"status": "ok", "model": model, "persistent_state": False},
                )
                return
            if self.path == "/v1/profiles":
                # Same authentication as /v1/rank: the profile list is per deployment, not public.
                if self._authenticate() is None:
                    return
                self._write_json(HTTPStatus.OK, service.document())
                return
            self._write_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

        def do_POST(self) -> None:  # noqa: N802
            if self.path not in ("/v1/rank", "/v1/near-duplicates", "/v1/affinity", "/v1/same-story", "/v1/triage-review"):
                self._write_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})
                return

            content_type = self.headers.get("content-type", "").split(";", 1)[0].strip().casefold()
            if content_type != "application/json":
                self._write_json(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": "json_required"})
                return
            raw_length = self.headers.get("content-length", "")
            if self.headers.get("transfer-encoding") or not raw_length.isdecimal():
                self._write_json(HTTPStatus.LENGTH_REQUIRED, {"error": "length_required"})
                return
            content_length = int(raw_length)
            if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
                self._write_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "invalid_body_size"})
                return

            # Authenticate before the body is read or any CPU is spent.
            principal = self._authenticate()
            if principal is None:
                return

            try:
                raw_body = self.rfile.read(content_length).decode("utf-8", errors="strict")
                payload = json.loads(raw_body, object_pairs_hook=_reject_duplicate_keys)
            except (json.JSONDecodeError, UnicodeDecodeError, ValueError):
                error = {"error": "invalid_json"}
                if self.path == "/v1/same-story":
                    error["reason_code"] = "INVALID_JSON"
                self._write_json(HTTPStatus.BAD_REQUEST, error)
                return

            if self.path == "/v1/same-story":
                following = isinstance(payload, dict) and "follow" in payload
                try:
                    ids = validate_follow(payload) if following else validate_ids(payload)
                except AffinityValidationError as exc:
                    self._write_json(HTTPStatus.BAD_REQUEST, {"reason_code": exc.reason_code})
                    return
                index = background.index if background else None
                if index is None:
                    answer = {"available": False, "reason_code": "INDEX_OFF"}
                else:
                    answer = (index.follow if following else index.answer)(principal.user_id, ids)
                self._write_json(HTTPStatus.OK, answer)
                return

            if self.path == "/v1/triage-review":
                self._handle_triage_review(payload)
                return

            if self.path == "/v1/affinity":
                self._handle_affinity(payload, principal)
                return

            entries = payload.get("entries") if isinstance(payload, dict) else None
            if not isinstance(entries, list) or len(entries) > MAX_ENTRIES:
                self._write_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_entries"})
                return

            # Optional profile selection: absent means the deployment default; unknown or unavailable
            # ids are refused before any CPU is spent, so an old client is unaffected.
            profile_field = payload.get("profile") if isinstance(payload, dict) else None
            if profile_field is not None and (not isinstance(profile_field, str) or not profile_field.strip()):
                self._write_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_profile"})
                return
            try:
                profile, runtime = service.resolve(profile_field)
            except ProfileUnavailable as exc:
                self._write_json(
                    HTTPStatus.BAD_REQUEST,
                    {
                        "error": "profile_unavailable",
                        "code": "PROFILE_UNAVAILABLE",
                        "profile": exc.profile_id,
                        "reason_code": exc.reason_code or REASON_UNAVAILABLE,
                    },
                )
                return

            warmed = background is not None and self.path == "/v1/rank" and profile.id == background.profile_id
            disconnected = partial = False
            started = time.monotonic()  # the wait for the slot counts: the proxy's 90 s do not stop meanwhile
            account = f"{principal.miniflux_base_url}\n{principal.user_id}"
            queue = gate if self.path == "/v1/rank" else titles_gate
            if not queue.acquire(account):
                self._write_json(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    {"error": "ranker_busy"},
                    {"retry-after": str(settings.retry_after_seconds)},
                )
                return

            try:
                # Inside the try so a malformed threshold can never leak the inference slot.
                # The near-duplicate cosine floor comes from the active similarity profile when it
                # declares one; STORY_RANKER_NEAR_DUP_MIN_COSINE is the fallback.
                profile_min_cosine = profile.thresholds.get("near_dup_min_cosine")
                min_cosine = (
                    float(profile_min_cosine)
                    if profile_min_cosine is not None
                    else near_duplicate_min_cosine(service.environ)
                )
                if self.path == "/v1/rank":
                    limit = _max_compute_seconds(service.environ)

                    def should_stop(ready: int) -> bool:
                        nonlocal disconnected, partial
                        disconnected = _client_gone(self.connection)
                        waited = time.monotonic() - started
                        partial = waited >= limit or (warmed and ready >= READY_PAIRS and waited >= ANSWER_SECONDS)
                        return disconnected or partial

                    candidates = rank_story_candidates(
                        entries,
                        should_stop=should_stop,
                        embedder=runtime.embedder,
                        reranker=runtime.reranker,
                        candidate_k=CANDIDATE_K,
                        window_hours=PAIR_WINDOW_HOURS,
                    )
                    if disconnected:
                        raise RankingStopped
                    if partial:
                        # The time ended first. What was scored stays cached, so the next request goes further.
                        _LOGGER.info("/v1/rank PARTIAL pairs=%d", len(candidates))
                else:
                    # Raw pairs are reported down to the review floor (0.85), so the client can
                    # send the [0.85, near_dup_min_cosine) band to the triage LLM review; the
                    # response still echoes the grouping threshold the client must apply.
                    pairs = find_near_duplicates(
                        entries,
                        embedder=runtime.embedder,
                        min_cosine=min(min_cosine, NEAR_DUP_REVIEW_FLOOR),
                        window_hours=NEAR_DUP_WINDOW_HOURS,
                        top_k=NEAR_DUP_TOP_K,
                    )
            except RankingStopped:
                if disconnected:
                    self.close_connection = True
                    _LOGGER.info("/v1/rank CLIENT_GONE")
                else:
                    try:
                        self._write_json(
                            HTTPStatus.SERVICE_UNAVAILABLE,
                            {"error": "ranking_timeout"},
                            {"retry-after": str(settings.retry_after_seconds)},
                        )
                    except OSError:
                        self.close_connection = True
                return
            except ValueError as exc:
                self._write_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "invalid_entries", "detail": str(exc)},
                )
                return
            except RuntimeError as exc:
                # The adapters' messages carry error codes only, never titles or keys. An inference
                # failure of a profile is a PROFILE_UNAVAILABLE (not a generic 503), so a client that
                # chose the profile falls back to the server default exactly once; the profile is also
                # marked unavailable until the periodic availability refresh probes it again.
                _LOGGER.warning("story ranker profile %s inference failed: %s", profile.id, exc)
                service.mark_unavailable(profile.id, REASON_INFERENCE_FAILED)
                self._write_json(
                    HTTPStatus.BAD_REQUEST,
                    {
                        "error": "profile_unavailable",
                        "code": "PROFILE_UNAVAILABLE",
                        "profile": profile.id,
                        "reason_code": REASON_INFERENCE_FAILED,
                    },
                )
                return
            except Exception:
                _LOGGER.exception("unexpected story ranking failure")
                self._write_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "ranking_failed"})
                return
            finally:
                queue.release(account)
                if warmed and (disconnected or partial):
                    background.nudge()

            runtime.contract.settle()
            if self.path == "/v1/rank":
                response = {
                    "candidates": candidates,
                    "model": runtime.contract.get(),
                    "profile": profile.id,
                    "thresholds": profile.thresholds,
                    "partial": partial,
                    "persistent_state": False,
                }
            else:
                response = {
                    "pairs": pairs,
                    "model": runtime.contract.get(),
                    "profile": profile.id,
                    "thresholds": profile.thresholds,
                    "near_dup_min_cosine": min_cosine,
                    "persistent_state": False,
                }
            try:
                self._write_json(HTTPStatus.OK, response)
            except ConnectionError:
                self.close_connection = True

        def _handle_affinity(self, payload: object, principal: AuthenticatedPrincipal) -> None:
            """POST /v1/affinity: per-candidate max title-embedding cosine to the reading history.

            Same auth and Origin checks as /v1/near-duplicates (done above), same profile
            resolution, same queue, same embedder + LRU cache, no rerank, no LLM.
            Titles only: {candidates: [{id, title}], history: [{id?, title}]} — the history `id`
            is present only for real entry ids (starred entries); read-to-end titles carry no id.
            Shape violations answer 400 with a machine-readable reason_code. An inference failure
            is a PROFILE_UNAVAILABLE with reason_code INFERENCE_FAILED, exactly like the other
            routes.
            """
            profile_field = payload.get("profile") if isinstance(payload, dict) else None
            if profile_field is not None and (not isinstance(profile_field, str) or not profile_field.strip()):
                self._write_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_profile"})
                return
            try:
                profile, runtime = service.resolve(profile_field)
            except ProfileUnavailable as exc:
                self._write_json(
                    HTTPStatus.BAD_REQUEST,
                    {
                        "error": "profile_unavailable",
                        "code": "PROFILE_UNAVAILABLE",
                        "profile": exc.profile_id,
                        "reason_code": exc.reason_code or REASON_UNAVAILABLE,
                    },
                )
                return

            account = f"{principal.miniflux_base_url}\n{principal.user_id}"
            if not titles_gate.acquire(account):
                self._write_json(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    {"error": "ranker_busy"},
                    {"retry-after": str(settings.retry_after_seconds)},
                )
                return
            try:
                candidates = payload.get("candidates") if isinstance(payload, dict) else None
                history = payload.get("history") if isinstance(payload, dict) else None
                scores = affinity_scores(candidates, history, embedder=runtime.embedder)
            except AffinityValidationError as exc:
                self._write_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "invalid_request", "reason_code": exc.reason_code, "detail": str(exc)},
                )
                return
            except RuntimeError as exc:
                # The adapters' messages carry error codes only, never titles or keys.
                _LOGGER.warning("story ranker profile %s affinity inference failed: %s", profile.id, exc)
                service.mark_unavailable(profile.id, REASON_INFERENCE_FAILED)
                self._write_json(
                    HTTPStatus.BAD_REQUEST,
                    {
                        "error": "profile_unavailable",
                        "code": "PROFILE_UNAVAILABLE",
                        "profile": profile.id,
                        "reason_code": REASON_INFERENCE_FAILED,
                    },
                )
                return
            except Exception:
                _LOGGER.exception("unexpected story affinity failure")
                self._write_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "affinity_failed"})
                return
            finally:
                titles_gate.release(account)

            runtime.contract.settle()
            response = {
                "scores": scores,
                "model": runtime.contract.get(),
                "profile": profile.id,
                "persistent_state": False,
            }
            try:
                self._write_json(HTTPStatus.OK, response)
            except ConnectionError:
                self.close_connection = True

        def _handle_triage_review(self, payload: object) -> None:
            """POST /v1/triage-review: LLM review of the uncertain triage band. Titles only.

            Same auth and Origin checks as /v1/near-duplicates (done above). Fail-soft, never a
            500: no key file / no gateway -> {available: false, reason_code}; a gateway failure
            mid-way -> the verdicts obtained so far plus a reason_code; over 40 items -> 400.
            """
            reviewer = triage_reviewer if triage_reviewer is not None else TriageReviewer()
            try:
                items = normalize_triage_review_items(payload)
            except ValueError as exc:
                self._write_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "invalid_items", "detail": str(exc)},
                )
                return
            try:
                available, reason_code = reviewer.available()
            except Exception:  # never leak internals
                _LOGGER.exception("triage review availability check failed unexpectedly")
                available, reason_code = False, "TRIAGE_LLM_NOT_CONFIGURED"
            if not available:
                self._write_json(
                    HTTPStatus.OK,
                    {"available": False, "reason_code": reason_code, "verdicts": [], "persistent_state": False},
                )
                return
            try:
                verdicts, failure_code = reviewer.review(items)
            except TriageReviewUnavailable as exc:
                self._write_json(
                    HTTPStatus.OK,
                    {"available": False, "reason_code": exc.reason_code, "verdicts": [], "persistent_state": False},
                )
                return
            except Exception:
                _LOGGER.exception("unexpected triage review failure")
                self._write_json(
                    HTTPStatus.OK,
                    {
                        "available": False,
                        "reason_code": "TRIAGE_LLM_NOT_CONFIGURED",
                        "verdicts": [],
                        "persistent_state": False,
                    },
                )
                return
            self._write_json(
                HTTPStatus.OK,
                {
                    "available": True,
                    "verdicts": verdicts,
                    "reason_code": failure_code,
                    "persistent_state": False,
                },
            )

        def _request_is_secure(self) -> bool:
            if isinstance(self.connection, ssl.SSLSocket):
                return True
            try:
                peer = ipaddress.ip_address(str(self.client_address[0])).compressed
            except ValueError:
                return False
            return peer in settings.trusted_proxy_ips and (
                self.headers.get("X-Forwarded-Proto", "").strip().casefold() == "https"
            )

        def log_message(self, _format: str, *_args: object) -> None:
            # Route and status only: never query strings, headers or bodies.
            _LOGGER.info(
                "Story ranker HTTP request",
                extra={"method": self.command, "path": self.path.split("?", 1)[0], "status": getattr(self, "_last_status", None)},
            )

    return StoryRankerHandler


def main() -> None:
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO").upper(), format="%(message)s")
    settings = ServerSettings.from_env()
    auth_settings = AuthSettings.from_env()
    auth = MinifluxAuthService(auth_settings)
    configure_deterministic_cpu_runtime(reranker_threads())
    reranker_dtype()  # an invalid value must stop the start, not every ranking
    # Profiles come from the versioned profiles.json; the active set and the default come from the
    # environment (STORY_RANKER_PROFILES / STORY_RANKER_DEFAULT_PROFILE) and default to exactly the
    # behavior the legacy backend variables describe.
    registry = ProfileRegistry.from_env()
    service = ProfileService(registry)
    try:
        service.availability()  # the gateway/Ollama probes run once at startup, then refresh periodically
    except Exception:
        _LOGGER.exception("story ranker availability probe failed at startup")
    try:
        service.default_runtime().contract.get()  # provenance is computed once here, so /healthz never does the work
    except Exception:
        _LOGGER.exception("story ranker default profile could not be built at startup")
    gate = InferenceGate(max_waiting=settings.max_waiting, wait_seconds=settings.queue_wait_seconds)
    background = build_background(service, gate, auth_settings.miniflux_base_url, os.environ)
    handler = make_handler(
        auth=auth,
        settings=settings,
        service=service,
        gate=gate,
        triage_reviewer=TriageReviewer(),
        background=background,
    )
    server = ThreadingHTTPServer((settings.host, settings.port), handler)
    server.daemon_threads = True
    if background is not None:
        threading.Thread(target=background.run, name="background-ranking", daemon=True).start()
    print(f"NewsFlux story ranker listening on {settings.host}:{settings.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
