"""Runtime LLM review for feed triage (POST /v1/triage-review).

The sidecar asks a LiteLLM chat alias to confirm or clear the *uncertain* triage marks: clickbait
scores inside the uncertain band and near-duplicate pairs just below the cosine floor. Only titles
are ever sent — never bodies, never URLs. The key comes from a file named by
STORY_RANKER_TRIAGE_LLM_API_KEY_FILE (fallback: STORY_RANKER_LITELLM_API_KEY_FILE), never from argv
or logs.

Fail-soft contract (never a 500):
- key file or gateway not configured -> the caller answers {available: false, reason_code};
- a gateway call fails mid-way -> the verdicts obtained so far plus a reason_code;
- a batch whose reply is not strict JSON -> no verdict for those items (never a guessed one).

Verdicts are cached in an in-memory LRU keyed by sha256(kind + normalized titles); the cache stores
only the verdict content (never item ids), and every cache hit is mapped back onto the CURRENT
request's ids, so the same title under a different id can never receive another item's verdict.
Nothing is persisted.

Cost bound (the hosted budget is capped, so the bound is explicit and provable): at most one LLM
call in flight and at most one waiting — anything beyond answers 200 {available: false,
reason_code: "BUSY"} immediately; concurrent cache misses on the same key share one call
(single-flight); and STORY_RANKER_TRIAGE_LLM_MAX_CALLS_PER_DAY (default 300, in memory, reset at
UTC midnight) caps the upstream calls per day, answering {available: false, reason_code:
"DAILY_CAP"} when exceeded. Calls run with concurrency 1, a 30 s timeout, temperature 0 and a JSON
response format.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Mapping, Sequence

from services.story_ranker.gateway import (
    GatewayClient,
    GatewayError,
    read_private_key_file,
    valid_alias,
    valid_base_url,
)

TRIAGE_REVIEW_MAX_ITEMS = 40
TRIAGE_REVIEW_BATCH_SIZE = 20
TRIAGE_REVIEW_TIMEOUT_SECONDS = 30.0
TRIAGE_REVIEW_CACHE_SIZE = 512
# Cost bound: at most one LLM call in flight and at most one waiting; beyond that the request is
# answered {available: false, reason_code: "BUSY"} immediately (200, never a 500).
TRIAGE_REVIEW_MAX_IN_FLIGHT = 1
TRIAGE_REVIEW_MAX_WAITING = 1
# Daily cap on upstream LLM calls, in memory, reset at UTC midnight.
TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV = "STORY_RANKER_TRIAGE_LLM_MAX_CALLS_PER_DAY"
DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY = 300

TRIAGE_LLM_MODEL_ENV = "STORY_RANKER_TRIAGE_LLM_MODEL"
DEFAULT_TRIAGE_LLM_MODEL = "homebrain-qwen-m4"
TRIAGE_LLM_API_KEY_FILE_ENV = "STORY_RANKER_TRIAGE_LLM_API_KEY_FILE"
# Fallback when the triage-specific key file env is unset: the ranker's LiteLLM key file.
LITELLM_API_KEY_FILE_ENV = "STORY_RANKER_LITELLM_API_KEY_FILE"
LITELLM_BASE_URL_ENV = "STORY_RANKER_LITELLM_BASE_URL"
LITELLM_PRIVATE_PEER_ENV = "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER"

KIND_CLICKBAIT = "clickbait"
KIND_DUP_PAIR = "dup_pair"
KINDS = (KIND_CLICKBAIT, KIND_DUP_PAIR)

# dup_pair items carry a deterministic string id (`pair:<min entry id>:<max entry id>`) so that one
# entry in two pairs yields two distinct items instead of colliding on the entry id.
PAIR_ID_PATTERN = re.compile(r"^pair:(\d+):(\d+)$")

# Machine-readable reason codes (the client maps them, server text never reaches the UI).
REASON_NOT_CONFIGURED = "TRIAGE_LLM_NOT_CONFIGURED"
REASON_KEY_FILE_UNREADABLE = "TRIAGE_LLM_KEY_FILE_UNREADABLE"
REASON_MODEL_ALIAS_INVALID = "TRIAGE_LLM_MODEL_ALIAS_INVALID"
# Cost-bound reason codes: the queue is full (BUSY) or the daily LLM call cap is spent (DAILY_CAP).
REASON_BUSY = "BUSY"
REASON_DAILY_CAP = "DAILY_CAP"

SYSTEM_PROMPT = (
    "You are a news-triage reviewer. You receive a JSON batch of items and answer with ONE JSON "
    "object, no prose. Items are either clickbait candidates (kind \"clickbait\") or near-duplicate "
    "pairs of titles (kind \"dup_pair\"). For a clickbait item answer "
    '{"id": <id>, "clickbait": 0|1, "signals": [<short lowercase reason strings>]}; clickbait means '
    "SEO/engagement bait (curiosity gaps, 'you won't believe', listicles, emotional superlatives), "
    "not merely an opinion or a sensational-but-substantive headline. For a dup_pair item compare "
    'the two titles and answer {"id": <id>, "dup": 0|1, "signals": [...]}; dup=1 only when both titles '
    "report the same event. Answer {\"results\": [<one entry per item, same ids, same order>]}."
)


class TriageReviewUnavailable(Exception):
    """The key file or the gateway is missing: the endpoint answers {available: false, reason_code}."""

    def __init__(self, reason_code: str) -> None:
        super().__init__(reason_code)
        self.reason_code = reason_code


def normalize_title(title: object) -> str:
    """Whitespace-collapsed, casefolded title: the cache-key form of a title (never logged)."""
    if not isinstance(title, str):
        return ""
    return " ".join(title.casefold().split())


def valid_item_id(item_id: object, kind: object) -> bool:
    """A positive int id, or — for dup_pair items only — a deterministic `pair:<min>:<max>` id."""
    if isinstance(item_id, bool):
        return False
    if isinstance(item_id, int):
        return item_id > 0
    if isinstance(item_id, str) and kind == KIND_DUP_PAIR:
        match = PAIR_ID_PATTERN.match(item_id)
        if match:
            left, right = int(match.group(1)), int(match.group(2))
            return left > 0 and right > 0 and left != right
    return False


class TriageReviewLRU:
    """In-memory LRU keyed by sha256(kind + normalized titles). No persistence, no disk, no logs of titles.

    Entries hold verdict content only (no item ids): a hit is mapped back onto the current
    request's ids by the caller, positionally, because the key fixes the (kind, titles) sequence.
    """

    def __init__(self, max_size: int = TRIAGE_REVIEW_CACHE_SIZE) -> None:
        self._max_size = max_size
        self._lock = threading.Lock()
        self._entries: OrderedDict[str, list[dict]] = OrderedDict()

    @staticmethod
    def key_for(items: Sequence[dict]) -> str:
        material = json.dumps(
            [
                [
                    item.get("kind"),
                    normalize_title(item.get("title")),
                    normalize_title(item.get("pair_title")),
                ]
                for item in items
            ],
            ensure_ascii=False,
            separators=(",", ":"),
        )
        return hashlib.sha256(material.encode("utf-8")).hexdigest()

    def get(self, key: str) -> list[dict] | None:
        with self._lock:
            entries = self._entries.get(key)
            if entries is not None:
                self._entries.move_to_end(key)
                return [dict(entry) for entry in entries]
            return None

    def put(self, key: str, verdicts: Sequence[dict]) -> None:
        with self._lock:
            self._entries[key] = [dict(entry) for entry in verdicts]
            self._entries.move_to_end(key)
            while len(self._entries) > self._max_size:
                self._entries.popitem(last=False)

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)


def normalize_items(payload: object) -> list[dict]:
    """Validate the request body's items: <= 40, titles only, whitelisted fields.

    Raises ValueError with a machine-readable code; the handler maps it to a 400.
    """
    if not isinstance(payload, dict):
        raise ValueError("invalid_body")
    items = payload.get("items")
    if not isinstance(items, list) or not items:
        raise ValueError("invalid_items")
    if len(items) > TRIAGE_REVIEW_MAX_ITEMS:
        raise ValueError("too_many_items")
    normalized: list[dict] = []
    seen_ids: set[tuple[object, object]] = set()
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("invalid_item")
        item_id = item.get("id")
        title = item.get("title")
        feed_id = item.get("feed_id")
        kind = item.get("kind")
        if kind not in KINDS:
            raise ValueError("invalid_item_kind")
        if not valid_item_id(item_id, kind):
            raise ValueError("invalid_item_id")
        if not isinstance(title, str) or not title.strip() or len(title) > 2000:
            raise ValueError("invalid_item_title")
        if not isinstance(feed_id, int) or isinstance(feed_id, bool) or feed_id <= 0:
            raise ValueError("invalid_item_feed_id")
        pair_title = item.get("pair_title")
        if kind == KIND_DUP_PAIR and (not isinstance(pair_title, str) or not pair_title.strip()):
            raise ValueError("invalid_item_pair_title")
        if kind == KIND_CLICKBAIT and pair_title is not None:
            raise ValueError("invalid_item_pair_title")
        key = (kind, item_id)
        if key in seen_ids:
            raise ValueError("duplicate_item")
        seen_ids.add(key)
        # Whitelist: only these fields exist downstream, so no body/URL can leak into the LLM call.
        normalized.append(
            {
                "id": item_id,
                "feed_id": feed_id,
                "kind": kind,
                "title": title,
                **({"pair_title": pair_title} if kind == KIND_DUP_PAIR else {}),
            }
        )
    return normalized


def triage_llm_model(environ: Mapping[str, str]) -> str:
    model = (environ.get(TRIAGE_LLM_MODEL_ENV) or "").strip() or DEFAULT_TRIAGE_LLM_MODEL
    if not valid_alias(model):
        raise TriageReviewUnavailable(REASON_MODEL_ALIAS_INVALID)
    return model


def triage_llm_key(environ: Mapping[str, str]) -> str:
    """The API key from the triage key file, falling back to the ranker LiteLLM key file."""
    key_file = environ.get(TRIAGE_LLM_API_KEY_FILE_ENV) or environ.get(LITELLM_API_KEY_FILE_ENV)
    key = read_private_key_file(key_file)
    if key is None:
        raise TriageReviewUnavailable(REASON_KEY_FILE_UNREADABLE)
    return key


def triage_llm_max_calls_per_day(environ: Mapping[str, str]) -> int:
    """The daily cap on upstream LLM calls (default 300); an invalid value falls back to the default."""
    raw = (environ.get(TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV) or "").strip()
    if not raw:
        return DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY
    try:
        value = int(raw)
    except ValueError:
        return DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY
    return value if value >= 0 else DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY


def build_gateway_client(environ: Mapping[str, str], *, timeout_seconds: float = TRIAGE_REVIEW_TIMEOUT_SECONDS) -> GatewayClient:
    """The existing LiteLLM gateway client, or TriageReviewUnavailable when it is not configured."""
    base_url = environ.get(LITELLM_BASE_URL_ENV, "")
    if not valid_base_url(base_url):
        raise TriageReviewUnavailable(REASON_NOT_CONFIGURED)
    peer = environ.get(LITELLM_PRIVATE_PEER_ENV) or None
    key = triage_llm_key(environ)
    try:
        return GatewayClient(base_url, key, private_peer=peer, timeout_seconds=timeout_seconds)
    except GatewayError as error:
        raise TriageReviewUnavailable(error.code) from None


def _user_prompt(batch: Sequence[dict]) -> str:
    lines = [json.dumps(
        [
            {
                "id": item["id"],
                "kind": item["kind"],
                "title": item["title"],
                **({"pair_title": item["pair_title"]} if item["kind"] == KIND_DUP_PAIR else {}),
            }
            for item in batch
        ],
        ensure_ascii=False,
    )]
    return "Items (titles only):\n" + "\n".join(lines)


def _parse_batch_reply(reply: object, batch: Sequence[dict]) -> list[dict] | None:
    """Strict JSON parse of one batch's verdicts; None (no verdicts, never guesses) when invalid."""
    if not isinstance(reply, dict):
        return None
    results = reply.get("results")
    if not isinstance(results, list) or len(results) != len(batch):
        return None
    verdicts: list[dict] = []
    expected_ids = [item["id"] for item in batch]
    for entry, item in zip(results, batch):
        if not isinstance(entry, dict) or entry.get("id") != item["id"]:
            return None
        if item["kind"] == KIND_CLICKBAIT:
            value = entry.get("clickbait")
            if value not in (0, 1):
                return None
            signals = entry.get("signals")
            verdicts.append(
                {
                    "id": item["id"],
                    "kind": item["kind"],
                    "verdict": "confirm" if value == 1 else "clear",
                    "signals": [str(s) for s in signals if isinstance(s, str)][:8] if isinstance(signals, list) else [],
                }
            )
        else:
            value = entry.get("dup")
            if value not in (0, 1):
                return None
            signals = entry.get("signals")
            verdicts.append(
                {
                    "id": item["id"],
                    "kind": item["kind"],
                    "verdict": "confirm" if value == 1 else "clear",
                    "signals": [str(s) for s in signals if isinstance(s, str)][:8] if isinstance(signals, list) else [],
                }
            )
    if [v["id"] for v in verdicts] != expected_ids:
        return None
    return verdicts


def _strip_ids(verdicts: Sequence[dict]) -> list[dict]:
    """Verdict content without item ids: what the cache and the single-flight store hold."""
    return [{key: value for key, value in verdict.items() if key != "id"} for verdict in verdicts]


class _Flight:
    """One in-flight LLM call for a cache key; concurrent misses on the same key share it."""

    def __init__(self) -> None:
        self.event = threading.Event()
        self.verdicts: list[dict] | None = None  # verdict content without ids, or None (invalid JSON)
        self.reason_code: str | None = None  # gateway failure, or BUSY/DAILY_CAP for the bound


class TriageReviewer:
    """Batches items (20 per call) through the gateway with a bounded, single-flight call pipeline.

    Cost bound: at most TRIAGE_REVIEW_MAX_IN_FLIGHT calls in flight and TRIAGE_REVIEW_MAX_WAITING
    waiting; beyond that the request raises TriageReviewUnavailable("BUSY") immediately. Concurrent
    misses on the same cache key share one upstream call (single-flight). At most
    `max_calls_per_day` upstream calls per UTC day (in memory); beyond that the request raises
    TriageReviewUnavailable("DAILY_CAP"). Verdicts are cached id-less and mapped back onto the
    current request's ids.
    """

    def __init__(
        self,
        environ: Mapping[str, str] | None = None,
        *,
        client: GatewayClient | None = None,
        cache: TriageReviewLRU | None = None,
    ) -> None:
        self._environ = os.environ if environ is None else environ
        self._client = client
        self._cache = cache if cache is not None else TriageReviewLRU()
        self._call_lock = threading.Lock()  # at most TRIAGE_REVIEW_MAX_IN_FLIGHT calls at a time
        # Total concurrent requests allowed: 1 in flight + 1 waiting. A non-blocking acquire that
        # fails means the bound is hit -> BUSY immediately.
        self._slots = threading.BoundedSemaphore(TRIAGE_REVIEW_MAX_IN_FLIGHT + TRIAGE_REVIEW_MAX_WAITING)
        self._flights_lock = threading.Lock()
        self._flights: dict[str, _Flight] = {}
        self._cap_lock = threading.Lock()
        self._cap_day: object | None = None
        self._cap_calls = 0
        self._max_calls_per_day = triage_llm_max_calls_per_day(self._environ)

    @property
    def cache(self) -> TriageReviewLRU:
        return self._cache

    def _gateway(self) -> GatewayClient:
        if self._client is None:
            self._client = build_gateway_client(self._environ)
        return self._client

    def _charge_daily_call(self) -> bool:
        """Counts one upstream call against the daily cap; False when the cap is spent.

        In memory only, reset at UTC midnight.
        """
        today = datetime.now(timezone.utc).date()
        with self._cap_lock:
            if self._cap_day != today:
                self._cap_day = today
                self._cap_calls = 0
            if self._cap_calls >= self._max_calls_per_day:
                return False
            self._cap_calls += 1
            return True

    def _review_batch(
        self,
        model: str,
        client: GatewayClient,
        cache_key: str,
        batch: Sequence[dict],
    ) -> tuple[list[dict] | None, str | None]:
        """One batch's verdict content (ids stripped) plus a gateway failure code, if any.

        Single-flight per cache key; the owner is bounded to 1 in flight + 1 waiting and to the
        daily call cap. Raises TriageReviewUnavailable for BUSY/DAILY_CAP.
        """
        with self._flights_lock:
            flight = self._flights.get(cache_key)
            if flight is None:
                flight = _Flight()
                self._flights[cache_key] = flight
                owner = True
            else:
                owner = False
        if not owner:
            flight.event.wait()
            if flight.reason_code in (REASON_BUSY, REASON_DAILY_CAP):
                raise TriageReviewUnavailable(flight.reason_code)
            return flight.verdicts, flight.reason_code
        try:
            if not self._slots.acquire(blocking=False):
                flight.reason_code = REASON_BUSY
                raise TriageReviewUnavailable(REASON_BUSY)
            try:
                with self._call_lock:
                    if not self._charge_daily_call():
                        flight.reason_code = REASON_DAILY_CAP
                        raise TriageReviewUnavailable(REASON_DAILY_CAP)
                    try:
                        reply = client.chat_json(
                            model,
                            [
                                {"role": "system", "content": SYSTEM_PROMPT},
                                {"role": "user", "content": _user_prompt(batch)},
                            ],
                            max_tokens=64 * len(batch) + 256,
                        )
                    except GatewayError as error:
                        flight.reason_code = error.code
                        return None, error.code
                    except Exception:
                        flight.reason_code = "GATEWAY_UNREACHABLE"
                        return None, "GATEWAY_UNREACHABLE"
                    batch_verdicts = _parse_batch_reply(reply, batch)
                    flight.verdicts = None if batch_verdicts is None else _strip_ids(batch_verdicts)
                    return flight.verdicts, None
            finally:
                self._slots.release()
        finally:
            with self._flights_lock:
                self._flights.pop(cache_key, None)
            flight.event.set()

    def available(self) -> tuple[bool, str | None]:
        """(True, None) when the key file and gateway are configured; else (False, reason_code)."""
        try:
            self._gateway()
            triage_llm_model(self._environ)
        except TriageReviewUnavailable as exc:
            return False, exc.reason_code
        except Exception:
            return False, REASON_NOT_CONFIGURED
        return True, None

    def review(self, items: Sequence[dict]) -> tuple[list[dict], str | None]:
        """Verdicts for `items` (normalized), plus a reason_code when a gateway call failed mid-way.

        Every verdict carries the CURRENT request's item id, even on a cache hit. Raises
        TriageReviewUnavailable when the key file or gateway is missing entirely, or when the
        cost bound is hit (BUSY / DAILY_CAP). Items whose batch returns invalid JSON simply get
        no verdict.
        """
        model = triage_llm_model(self._environ)
        client = self._gateway()
        verdicts: list[dict] = []
        reason_code: str | None = None
        for start in range(0, len(items), TRIAGE_REVIEW_BATCH_SIZE):
            batch = list(items[start : start + TRIAGE_REVIEW_BATCH_SIZE])
            cache_key = TriageReviewLRU.key_for(batch)
            cached = self._cache.get(cache_key)
            if cached is not None:
                # The cache holds verdict content only: map it back onto THIS batch's ids.
                verdicts.extend(
                    {"id": item["id"], **entry} for entry, item in zip(cached, batch)
                )
                continue
            batch_verdicts, failure_code = self._review_batch(model, client, cache_key, batch)
            if failure_code is not None:
                # Fail soft: keep the verdicts already obtained and report the code. Never a 500.
                reason_code = failure_code
                break
            if batch_verdicts is None:
                # Invalid JSON: no verdict for these items, continue with the next batch.
                continue
            self._cache.put(cache_key, batch_verdicts)
            verdicts.extend({"id": item["id"], **verdict} for verdict, item in zip(batch_verdicts, batch))
        return verdicts, reason_code
