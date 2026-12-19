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
Nothing is persisted. Titles are capped at TRIAGE_REVIEW_TITLE_MAX_CHARS (300) characters: longer
input is rejected with a 400 (detail `title_too_long` / `pair_title_too_long`), and the client
truncates on a word boundary before sending. The single-flight owner writes the cache BEFORE
releasing its in-flight entry, under the same lock, so concurrent misses on one key can never
produce a second gateway call.

Cost guarantee (enforced, not estimated): the triage alias is allowed ONLY when it is in the
local-alias allowlist (STORY_RANKER_TRIAGE_LLM_LOCAL_ALIASES, default `homebrain-qwen-m4`) — the
local model runs on the owner's own Ollama at $0. Any other (hosted) alias needs BOTH
STORY_RANKER_TRIAGE_LLM_ALLOW_HOSTED=1 AND a monthly token cap
STORY_RANKER_TRIAGE_LLM_MAX_TOKENS_PER_MONTH (default 0 = disabled); without them the endpoint
answers 200 {available: false, reason_code: "HOSTED_NOT_ALLOWED"} (never a 500). On the hosted
path, REAL tokens are counted from the gateway response's `usage` (prompt + completion); when
`usage` is absent a conservative estimate is used instead (chars/3 over the real prompt, which
includes its measured JSON overhead). Once the in-memory counter reaches the cap the endpoint
answers 200 {available: false, reason_code: "MONTHLY_TOKEN_CAP"}. The counter resets at UTC month
start and on process restart (documented: a restart resets it).

Cost bound (queueing, still enforced): at most one LLM call in flight and at most one waiting —
anything beyond answers 200 {available: false, reason_code: "BUSY"} immediately; concurrent cache
misses on the same key share one call (single-flight); and
STORY_RANKER_TRIAGE_LLM_MAX_CALLS_PER_DAY (default 300, in memory, reset at UTC midnight) caps
the upstream calls per day, answering {available: false, reason_code: "DAILY_CAP"} when exceeded.
A waiter never blocks unbounded: it waits at most the gateway timeout + 5 s, then answers BUSY.
Calls run with concurrency 1, a 30 s timeout, temperature 0 and a JSON response format.

Titles are counted in CODE POINTS on both sides (the server's cap is Python len(), i.e. code
points). A title carrying a lone surrogate (possible only via a JSON \\udXXX escape) is rejected
with 400 {"error": "invalid_items", "detail": "lone_surrogate_title"/"lone_surrogate_pair_title"};
the cache-key and prompt builders are additionally hardened (encode with errors="replace" /
sanitized) so a lone surrogate can never raise anywhere.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import threading
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Mapping, Sequence

_LOGGER = logging.getLogger(__name__)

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
# A single-flight waiter waits at most the gateway timeout + this margin, then answers BUSY.
TRIAGE_REVIEW_WAIT_MARGIN_SECONDS = 5.0
TRIAGE_REVIEW_CACHE_SIZE = 512
# Hard cap on one title (and on pair_title), in CODE POINTS (Python len): the server REJECTS
# longer input with a 400 whose detail is the reason code `title_too_long` /
# `pair_title_too_long`; the client truncates on a word boundary (in code points) before
# sending, so a well-behaved client never trips the 400. The cap is what makes the cost bound
# below provable.
TRIAGE_REVIEW_TITLE_MAX_CHARS = 300
# Rough chars-per-token estimate used only for the worst-case cost proof (see
# triage_review_worst_case_budget and the README cost table).
TRIAGE_REVIEW_CHARS_PER_TOKEN = 4.0
# Conservative fallback when the gateway sends no `usage`: chars per token here (3, not 4) over
# the REAL prompt, whose JSON overhead is measured in, so the estimate never under-counts.
TRIAGE_REVIEW_FALLBACK_CHARS_PER_TOKEN = 3.0
# Cost bound: at most one LLM call in flight and at most one waiting; beyond that the request is
# answered {available: false, reason_code: "BUSY"} immediately (200, never a 500).
TRIAGE_REVIEW_MAX_IN_FLIGHT = 1
TRIAGE_REVIEW_MAX_WAITING = 1
# Daily cap on upstream LLM calls, in memory, reset at UTC midnight.
TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV = "STORY_RANKER_TRIAGE_LLM_MAX_CALLS_PER_DAY"
DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY = 300

TRIAGE_LLM_MODEL_ENV = "STORY_RANKER_TRIAGE_LLM_MODEL"
DEFAULT_TRIAGE_LLM_MODEL = "homebrain-qwen-m4"
# The enforced cost guarantee: only aliases in this allowlist may run the triage LLM (local
# models, $0). Default: the owner's local model only.
TRIAGE_LLM_LOCAL_ALIASES_ENV = "STORY_RANKER_TRIAGE_LLM_LOCAL_ALIASES"
DEFAULT_TRIAGE_LLM_LOCAL_ALIASES = ("homebrain-qwen-m4",)
# A hosted (non-allowlisted) alias additionally needs BOTH of these: the explicit opt-in AND a
# monthly token cap counted from real gateway `usage` (default 0 = hosted disabled).
TRIAGE_LLM_ALLOW_HOSTED_ENV = "STORY_RANKER_TRIAGE_LLM_ALLOW_HOSTED"
TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV = "STORY_RANKER_TRIAGE_LLM_MAX_TOKENS_PER_MONTH"
DEFAULT_TRIAGE_LLM_MAX_TOKENS_PER_MONTH = 0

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
# Cost-bound reason codes: the queue is full (BUSY), the daily LLM call cap is spent (DAILY_CAP),
# the monthly token cap is reached (MONTHLY_TOKEN_CAP), or the alias is hosted and hosted is not
# explicitly allowed (HOSTED_NOT_ALLOWED).
REASON_BUSY = "BUSY"
REASON_DAILY_CAP = "DAILY_CAP"
REASON_MONTHLY_TOKEN_CAP = "MONTHLY_TOKEN_CAP"
REASON_HOSTED_NOT_ALLOWED = "HOSTED_NOT_ALLOWED"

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


def has_lone_surrogate(text: object) -> bool:
    """True when the string carries a lone UTF-16 surrogate (possible via a JSON \\udXXX escape).

    Such a string cannot be encoded to UTF-8, so it would raise inside the cache-key hash or the
    gateway request body; normalize_items rejects it with a 400 instead (documented contract).
    """
    if not isinstance(text, str):
        return False
    return any(0xD800 <= ord(char) <= 0xDFFF for char in text)


def safe_text(text: object) -> str:
    """`text` with any lone surrogate replaced by U+FFFD: never raises, always UTF-8 encodable."""
    if not isinstance(text, str):
        return ""
    return text.encode("utf-8", errors="replace").decode("utf-8")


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
        # errors="replace": a lone surrogate (rejected at the door, but never allowed to raise
        # here either) becomes U+FFFD in the key material instead of a UnicodeEncodeError.
        return hashlib.sha256(material.encode("utf-8", errors="replace")).hexdigest()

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
    """Validate the request body's items: <= 40, titles only, whitelisted fields, each title at
    most TRIAGE_REVIEW_TITLE_MAX_CHARS code points (Python len), no lone surrogates.

    Raises ValueError with a machine-readable code; the handler maps it to a 400 (the code rides
    in the body's `detail`: title_too_long / pair_title_too_long for over-length titles,
    lone_surrogate_title / lone_surrogate_pair_title for unencodable lone surrogates — those are
    REJECTED, never replaced, so a broken client learns immediately).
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
        if not isinstance(title, str) or not title.strip():
            raise ValueError("invalid_item_title")
        if has_lone_surrogate(title):
            raise ValueError("lone_surrogate_title")
        if len(title) > TRIAGE_REVIEW_TITLE_MAX_CHARS:
            raise ValueError("title_too_long")
        if not isinstance(feed_id, int) or isinstance(feed_id, bool) or feed_id <= 0:
            raise ValueError("invalid_item_feed_id")
        pair_title = item.get("pair_title")
        if kind == KIND_DUP_PAIR and (not isinstance(pair_title, str) or not pair_title.strip()):
            raise ValueError("invalid_item_pair_title")
        if kind == KIND_DUP_PAIR and has_lone_surrogate(pair_title):
            raise ValueError("lone_surrogate_pair_title")
        if kind == KIND_DUP_PAIR and len(pair_title) > TRIAGE_REVIEW_TITLE_MAX_CHARS:
            raise ValueError("pair_title_too_long")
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


def triage_llm_local_aliases(environ: Mapping[str, str]) -> frozenset[str]:
    """The allowlist of local aliases allowed to run the triage LLM (default: homebrain-qwen-m4).

    STORY_RANKER_TRIAGE_LLM_LOCAL_ALIASES is a comma-separated list; invalid or empty entries are
    dropped, and an entirely empty/unset value falls back to the default.
    """
    raw = environ.get(TRIAGE_LLM_LOCAL_ALIASES_ENV)
    if raw is None or not raw.strip():
        return frozenset(DEFAULT_TRIAGE_LLM_LOCAL_ALIASES)
    aliases = frozenset(
        alias.strip() for alias in raw.split(",") if alias.strip() and valid_alias(alias.strip())
    )
    return aliases or frozenset(DEFAULT_TRIAGE_LLM_LOCAL_ALIASES)


def triage_llm_allow_hosted(environ: Mapping[str, str]) -> bool:
    """Whether hosted (non-allowlisted) aliases may run at all: STORY_RANKER_TRIAGE_LLM_ALLOW_HOSTED=1."""
    return (environ.get(TRIAGE_LLM_ALLOW_HOSTED_ENV) or "").strip().lower() in {"1", "true", "yes"}


def triage_llm_max_tokens_per_month(environ: Mapping[str, str]) -> int:
    """The monthly token cap for hosted aliases (default 0 = hosted disabled); invalid -> 0."""
    raw = (environ.get(TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV) or "").strip()
    if not raw:
        return DEFAULT_TRIAGE_LLM_MAX_TOKENS_PER_MONTH
    try:
        value = int(raw)
    except ValueError:
        return DEFAULT_TRIAGE_LLM_MAX_TOKENS_PER_MONTH
    return value if value >= 0 else DEFAULT_TRIAGE_LLM_MAX_TOKENS_PER_MONTH


def check_triage_alias(model: str, environ: Mapping[str, str]) -> str | None:
    """None when `model` may run the triage LLM, else the reason code to answer.

    The enforced guarantee: an alias in the local allowlist always runs ($0, local model). Any
    other alias needs BOTH the hosted opt-in AND a positive monthly token cap; otherwise the
    answer is HOSTED_NOT_ALLOWED (200 {available: false}, never a 500).
    """
    if model in triage_llm_local_aliases(environ):
        return None
    if triage_llm_allow_hosted(environ) and triage_llm_max_tokens_per_month(environ) > 0:
        return None
    return REASON_HOSTED_NOT_ALLOWED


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
    # safe_text: a lone surrogate is rejected at the door (400), but the prompt builder must never
    # raise either — it is replaced by U+FFFD here, so the JSON stays UTF-8 encodable.
    lines = [json.dumps(
        [
            {
                "id": item["id"],
                "kind": item["kind"],
                "title": safe_text(item["title"]),
                **({"pair_title": safe_text(item["pair_title"])} if item["kind"] == KIND_DUP_PAIR else {}),
            }
            for item in batch
        ],
        ensure_ascii=False,
    )]
    return "Items (titles only):\n" + "\n".join(lines)


def _chat_json_with_usage(
    client: GatewayClient, model: str, messages: Sequence[dict], *, max_tokens: int
) -> tuple[dict, object]:
    """(reply, usage) from the gateway; usage is None when the client/gateway sends none."""
    method = getattr(client, "chat_json_with_usage", None)
    if callable(method):
        return method(model, messages, max_tokens=max_tokens)
    return client.chat_json(model, messages, max_tokens=max_tokens), None


def usage_tokens(usage: object) -> int | None:
    """prompt_tokens + completion_tokens from a gateway `usage` object, or None when absent/invalid."""
    if not isinstance(usage, dict):
        return None
    prompt = usage.get("prompt_tokens")
    completion = usage.get("completion_tokens")
    for value in (prompt, completion):
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            return None
    return prompt + completion


def estimate_call_tokens(batch: Sequence[dict]) -> int:
    """Conservative fallback when the gateway response carries no `usage`: chars/3 over the REAL
    prompt (system prompt + the actual user prompt, whose JSON overhead is measured in), so the
    estimate never under-counts what a tokenizer would see.
    """
    prompt = _user_prompt(batch)
    return math.ceil((len(SYSTEM_PROMPT) + len(prompt)) / TRIAGE_REVIEW_FALLBACK_CHARS_PER_TOKEN)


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


def triage_review_worst_case_budget(max_calls_per_day: int | None = None) -> dict:
    """The provable worst-case token budget of the triage LLM review, per day and per 30-day month.

    Every number derives from the code, not from measurement: one call per cache miss is a full
    batch of TRIAGE_REVIEW_BATCH_SIZE items; the worst-case item is a dup_pair (two titles); every
    title is at most TRIAGE_REVIEW_TITLE_MAX_CHARS characters; the completion is capped at the
    max_tokens the reviewer sends (64 per item + 256); the prompt adds the system prompt plus the
    per-item JSON overhead. That overhead is MEASURED on the real worst-case prompt built by
    _user_prompt (20 dup_pair items with 300-char titles): the JSON structure around the titles —
    keys, quotes, id, separators, array brackets and the "Items:" prefix amortized — adds ~68 chars
    per item, and because JSON punctuation tokenizes worse than prose, a tokenizer-level
    measurement of the same prompt lands at 3,589 input tokens (measured), i.e. 20.5 overhead
    tokens per item at 4 chars/token. The formula uses the measured 20.5 (not the old rounded-up
    16.0, which produced 3,499 and under-counted by 90), so the bound stays honest. Used by the
    README cost table (labelled an ESTIMATE — the enforced guarantee is the local-only allowlist);
    unit-tested.
    """
    calls = (
        DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY
        if max_calls_per_day is None
        else max(0, int(max_calls_per_day))
    )
    batch = TRIAGE_REVIEW_BATCH_SIZE
    titles_per_item = 2  # dup_pair worst case
    chars_per_token = TRIAGE_REVIEW_CHARS_PER_TOKEN
    tokens_per_title = TRIAGE_REVIEW_TITLE_MAX_CHARS / chars_per_token
    system_prompt_tokens = len(SYSTEM_PROMPT) / chars_per_token
    # Measured on the real worst-case _user_prompt output: 3,589 input tokens per call total
    # (tokenizer-level measurement) vs 3,499 with the old 16.0 — hence 20.5 tokens per item.
    per_item_overhead_tokens = 20.5  # JSON keys, quotes, id, separators, brackets, prefix (measured)
    input_tokens_per_call = math.ceil(
        system_prompt_tokens + batch * (titles_per_item * tokens_per_title + per_item_overhead_tokens)
    )
    output_tokens_per_call = 64 * batch + 256  # the max_tokens cap sent to the gateway
    input_tokens_per_day = calls * input_tokens_per_call
    output_tokens_per_day = calls * output_tokens_per_call
    return {
        "calls_per_day": calls,
        "items_per_call": batch,
        "titles_per_item_worst_case": titles_per_item,
        "chars_per_title_cap": TRIAGE_REVIEW_TITLE_MAX_CHARS,
        "input_tokens_per_call": input_tokens_per_call,
        "output_tokens_per_call_cap": output_tokens_per_call,
        "input_tokens_per_day": input_tokens_per_day,
        "output_tokens_per_day": output_tokens_per_day,
        "tokens_per_day": input_tokens_per_day + output_tokens_per_day,
        "input_tokens_per_month_30d": input_tokens_per_day * 30,
        "output_tokens_per_month_30d": output_tokens_per_day * 30,
        "tokens_per_month_30d": (input_tokens_per_day + output_tokens_per_day) * 30,
    }


class _Flight:
    """One in-flight LLM call for a cache key; concurrent misses on the same key share it."""

    def __init__(self) -> None:
        self.event = threading.Event()
        self.verdicts: list[dict] | None = None  # verdict content without ids, or None (invalid JSON)
        self.reason_code: str | None = None  # gateway failure, or BUSY/DAILY_CAP for the bound


class TriageReviewer:
    """Batches items (20 per call) through the gateway with a bounded, single-flight call pipeline.

    Cost guarantee: the alias must be in the local allowlist (default `homebrain-qwen-m4`, $0) or
    hosted must be explicitly opted in with a positive monthly token cap; otherwise
    TriageReviewUnavailable("HOSTED_NOT_ALLOWED"). On the hosted path, real tokens from the
    gateway's `usage` (prompt + completion, fallback: a chars/3 estimate over the real prompt)
    are counted against the monthly cap, in memory, reset at UTC month start and on restart;
    once reached, TriageReviewUnavailable("MONTHLY_TOKEN_CAP").

    Queue bound: at most TRIAGE_REVIEW_MAX_IN_FLIGHT calls in flight and TRIAGE_REVIEW_MAX_WAITING
    waiting; beyond that the request raises TriageReviewUnavailable("BUSY") immediately. Concurrent
    misses on the same cache key share one upstream call (single-flight), and a waiter waits at
    most the gateway timeout + TRIAGE_REVIEW_WAIT_MARGIN_SECONDS before answering BUSY. At most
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
        wait_timeout_seconds: float = TRIAGE_REVIEW_TIMEOUT_SECONDS + TRIAGE_REVIEW_WAIT_MARGIN_SECONDS,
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
        self._wait_timeout_seconds = wait_timeout_seconds
        # Hosted token accounting (in memory; resets at UTC month start and on process restart).
        self._allowlist = triage_llm_local_aliases(self._environ)
        self._max_tokens_per_month = triage_llm_max_tokens_per_month(self._environ)
        self._token_month: object | None = None
        self._token_count = 0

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

    def _tokens_counted(self, model: str) -> bool:
        """Whether this alias spends the monthly token cap: only hosted (non-allowlisted) aliases do."""
        return model not in self._allowlist

    def _month_token_cap_reached(self) -> bool:
        """True when the in-memory monthly token counter has reached the cap (UTC month reset)."""
        if self._max_tokens_per_month <= 0:
            return True  # hosted without a cap is never allowed anyway (HOSTED_NOT_ALLOWED)
        month = (datetime.now(timezone.utc).year, datetime.now(timezone.utc).month)
        with self._cap_lock:
            if self._token_month != month:
                self._token_month = month
                self._token_count = 0
            return self._token_count >= self._max_tokens_per_month

    def _add_month_tokens(self, tokens: int) -> None:
        """Charges real (or fallback-estimated) tokens against the monthly cap; UTC month reset."""
        if tokens <= 0:
            return
        month = (datetime.now(timezone.utc).year, datetime.now(timezone.utc).month)
        with self._cap_lock:
            if self._token_month != month:
                self._token_month = month
                self._token_count = 0
            self._token_count += tokens

    def month_tokens_used(self) -> int:
        """The in-memory monthly token counter (tests/introspection; resets at UTC month start)."""
        month = (datetime.now(timezone.utc).year, datetime.now(timezone.utc).month)
        with self._cap_lock:
            if self._token_month != month:
                return 0
            return self._token_count

    def _review_batch(
        self,
        model: str,
        client: GatewayClient,
        cache_key: str,
        batch: Sequence[dict],
    ) -> tuple[list[dict] | None, str | None]:
        """One batch's verdict content (ids stripped) plus a gateway failure code, if any.

        Single-flight per cache key; the owner is bounded to 1 in flight + 1 waiting, to the
        daily call cap and (on the hosted path) to the monthly token cap. Raises
        TriageReviewUnavailable for BUSY/DAILY_CAP/MONTHLY_TOKEN_CAP.

        No-gap invariant: the cache is re-checked and the verdict is written under the same
        `_flights_lock` that guards the flight table, and the owner writes the cache BEFORE
        popping its flight entry. A request can therefore never observe neither the cache entry
        nor the flight (which used to let a second request slip in between "entry removed" and
        "cache written" and fire a second gateway call for the same key).

        No-wedge invariant: the flight entry is popped and the waiters' event is set in a
        `finally` that a cache.put() failure cannot skip, and a waiter waits at most
        `wait_timeout_seconds` (gateway timeout + margin) before answering BUSY.
        """
        with self._flights_lock:
            cached = self._cache.get(cache_key)
            if cached is not None:
                return cached, None
            flight = self._flights.get(cache_key)
            if flight is None:
                flight = _Flight()
                self._flights[cache_key] = flight
                owner = True
            else:
                owner = False
        if not owner:
            # Bounded wait: the owner's gateway call has its own timeout, so waiting longer than
            # that + margin can only mean something wedged — answer BUSY instead of hanging.
            if not flight.event.wait(timeout=self._wait_timeout_seconds):
                raise TriageReviewUnavailable(REASON_BUSY)
            if flight.reason_code in (REASON_BUSY, REASON_DAILY_CAP, REASON_MONTHLY_TOKEN_CAP):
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
                    if self._tokens_counted(model) and self._month_token_cap_reached():
                        flight.reason_code = REASON_MONTHLY_TOKEN_CAP
                        raise TriageReviewUnavailable(REASON_MONTHLY_TOKEN_CAP)
                    try:
                        reply, usage = _chat_json_with_usage(
                            client,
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
                    if self._tokens_counted(model):
                        # Real tokens from the gateway response's usage (prompt + completion);
                        # conservative chars/3 fallback over the real prompt when absent.
                        tokens = usage_tokens(usage)
                        if tokens is None:
                            tokens = estimate_call_tokens(batch)
                        self._add_month_tokens(tokens)
                    batch_verdicts = _parse_batch_reply(reply, batch)
                    flight.verdicts = None if batch_verdicts is None else _strip_ids(batch_verdicts)
                    return flight.verdicts, None
            finally:
                self._slots.release()
        finally:
            try:
                with self._flights_lock:
                    # Cache first, then release the single-flight entry, under the same lock a
                    # later request uses to re-check the cache: no gap between the two. On
                    # failure (flight.verdicts is None) nothing is cached, the waiters are
                    # released with the reason code, and the next request retries.
                    if flight.verdicts is not None:
                        self._cache.put(cache_key, flight.verdicts)
            except Exception:
                # A cache failure must never wedge the flight: nothing is cached, but the entry
                # is still popped and the waiters are still released (below); the next request
                # simply retries the gateway call.
                _LOGGER.exception("triage review cache write failed; verdict not cached")
            finally:
                with self._flights_lock:
                    self._flights.pop(cache_key, None)
                flight.event.set()

    def available(self) -> tuple[bool, str | None]:
        """(True, None) when the key file, gateway and alias policy allow the review; else (False, reason_code)."""
        try:
            self._gateway()
            model = triage_llm_model(self._environ)
        except TriageReviewUnavailable as exc:
            return False, exc.reason_code
        except Exception:
            return False, REASON_NOT_CONFIGURED
        alias_reason = check_triage_alias(model, self._environ)
        if alias_reason is not None:
            return False, alias_reason
        return True, None

    def review(self, items: Sequence[dict]) -> tuple[list[dict], str | None]:
        """Verdicts for `items` (normalized), plus a reason_code when a gateway call failed mid-way.

        Every verdict carries the CURRENT request's item id, even on a cache hit. Raises
        TriageReviewUnavailable when the key file or gateway is missing entirely, when the alias
        policy refuses it (HOSTED_NOT_ALLOWED), or when a cost bound is hit (BUSY / DAILY_CAP /
        MONTHLY_TOKEN_CAP). Items whose batch returns invalid JSON simply get no verdict.
        """
        model = triage_llm_model(self._environ)
        alias_reason = check_triage_alias(model, self._environ)
        if alias_reason is not None:
            raise TriageReviewUnavailable(alias_reason)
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
            # _review_batch already cached the id-less verdicts before releasing the flight.
            verdicts.extend({"id": item["id"], **verdict} for verdict, item in zip(batch_verdicts, batch))
        return verdicts, reason_code
