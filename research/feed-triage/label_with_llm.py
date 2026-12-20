#!/usr/bin/env python3
"""Distillation labeling: asks a LiteLLM chat alias to label titles as clickbait or not.

Reads a JSONL file whose rows carry at least a "title" (the default is the hand-written
clickbait-labeled.jsonl), sends ONLY titles to the gateway — never bodies, never URLs — in
batches of 20 per request, and writes one JSON line per labeled title to labels.llm.jsonl:

    {"id": <id>, "clickbait": 0|1, "signals": [<short reason strings>]}

The id is the row's own "id" when present, else its 1-based line number. Every request is
temperature 0, non-streaming, JSON-mode (response_format json_object) via the existing
GatewayClient. The API key is read from the file given by --key-file and is never taken from
argv, never echoed, never logged. A batch whose reply is not strict JSON yields no labels for
those titles — nothing is guessed.

Usage (from the repo root):
    python3 research/feed-triage/label_with_llm.py \
        --key-file /path/to/litellm-key --model homebrain-qwen-m4

Never run this against a real gateway from tests: the unit tests inject a mocked HTTP server.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Mapping, Sequence

REPO = Path(__file__).resolve().parents[2]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from services.story_ranker.gateway import (  # noqa: E402
    GatewayClient,
    GatewayError,
    read_private_key_file,
    valid_alias,
)

HERE = Path(__file__).resolve().parent
DEFAULT_INPUT = HERE / "clickbait-labeled.jsonl"
DEFAULT_OUTPUT = HERE / "labels.llm.jsonl"
DEFAULT_MODEL = "homebrain-qwen-m4"
BATCH_SIZE = 20
BASE_URL_ENV = "STORY_RANKER_LITELLM_BASE_URL"
PEER_ENV = "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER"

SYSTEM_PROMPT = (
    "You label news headlines as clickbait (1) or not (0). Clickbait is SEO/engagement bait: "
    "curiosity gaps ('you won't believe'), listicles, emotional superlatives, deictic address "
    "without a referent. A sensational but substantive report of a real event is NOT clickbait. "
    "Answer with ONE JSON object and no prose: "
    '{"results": [{"id": <id>, "clickbait": 0|1, "signals": [<short lowercase reason strings>]}]} '
    "with exactly one entry per input item, same ids, same order."
)


def read_titles(path: Path) -> list[dict]:
    """Rows of the input file, reduced to {id, title}: titles only ever leave this function."""
    rows: list[dict] = []
    with path.open(encoding="utf-8") as handle:
        for line_number, line in enumerate(handle, start=1):
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            title = row.get("title") if isinstance(row, dict) else None
            if not isinstance(title, str) or not title.strip():
                raise ValueError(f"{path}:{line_number}: row has no title")
            row_id = row.get("id")
            if row_id is not None and (not isinstance(row_id, int) or isinstance(row_id, bool) or row_id <= 0):
                raise ValueError(f"{path}:{line_number}: id must be a positive integer")
            rows.append({"id": row_id if row_id is not None else line_number, "title": title})
    return rows


def user_prompt(batch: Sequence[dict]) -> str:
    return "Titles (JSON array, ids included):\n" + json.dumps(
        [{"id": item["id"], "title": item["title"]} for item in batch],
        ensure_ascii=False,
    )


def parse_reply(reply: object, batch: Sequence[dict]) -> list[dict] | None:
    """Strict parse of one batch's labels; None when the reply is not the expected JSON."""
    if not isinstance(reply, dict):
        return None
    results = reply.get("results")
    if not isinstance(results, list) or len(results) != len(batch):
        return None
    labels: list[dict] = []
    for entry, item in zip(results, batch):
        if not isinstance(entry, dict) or entry.get("id") != item["id"]:
            return None
        value = entry.get("clickbait")
        if value not in (0, 1):
            return None
        signals = entry.get("signals")
        labels.append(
            {
                "id": item["id"],
                "clickbait": value,
                "signals": [str(s) for s in signals if isinstance(s, str)][:8] if isinstance(signals, list) else [],
            }
        )
    if [label["id"] for label in labels] != [item["id"] for item in batch]:
        return None
    return labels


def label_titles(
    titles: Sequence[dict],
    *,
    client: GatewayClient,
    model: str,
    batch_size: int = BATCH_SIZE,
) -> tuple[list[dict], int]:
    """Labels `titles` in batches; returns (labels, unlabeled_count). Never guesses a label."""
    labels: list[dict] = []
    unlabeled = 0
    for start in range(0, len(titles), batch_size):
        batch = list(titles[start : start + batch_size])
        try:
            reply = client.chat_json(
                model,
                [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": user_prompt(batch)},
                ],
                max_tokens=48 * len(batch) + 128,
            )
        except GatewayError:
            unlabeled += len(batch)
            continue
        parsed = parse_reply(reply, batch)
        if parsed is None:
            unlabeled += len(batch)
            continue
        labels.extend(parsed)
    return labels, unlabeled


def build_client(
    environ: Mapping[str, str],
    *,
    base_url: str | None = None,
    key_file: str | None = None,
    connection_factory=None,
    timeout_seconds: float = 30.0,
) -> GatewayClient:
    """The gateway client from --base-url/--key-file (or their env equivalents). No key on argv."""
    url = base_url or environ.get(BASE_URL_ENV, "")
    if not url:
        raise GatewayError("LITELLM_BASE_URL_INVALID")
    key_path = key_file or environ.get("STORY_RANKER_TRIAGE_LLM_API_KEY_FILE") or environ.get(
        "STORY_RANKER_LITELLM_API_KEY_FILE"
    )
    if not key_path:
        raise GatewayError("LITELLM_KEY_FILE_UNREADABLE")
    key = read_private_key_file(key_path)
    if key is None:
        raise GatewayError("LITELLM_KEY_FILE_UNREADABLE")
    peer = environ.get(PEER_ENV) or None
    kwargs = {}
    if connection_factory is not None:
        kwargs["connection_factory"] = connection_factory
    return GatewayClient(url, key, private_peer=peer, timeout_seconds=timeout_seconds, **kwargs)


def main(
    argv: Sequence[str] | None = None,
    environ: Mapping[str, str] | None = None,
    *,
    client: GatewayClient | None = None,
    connection_factory=None,
    out=None,
) -> int:
    values = os.environ if environ is None else environ
    parser = argparse.ArgumentParser(
        prog="label_with_llm.py",
        description="Label titles as clickbait (0/1) through a LiteLLM alias; titles only, key from a file.",
    )
    parser.add_argument("--input", default=str(DEFAULT_INPUT), help="JSONL rows with at least a title")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT), help="default: labels.llm.jsonl next to this script")
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"LiteLLM alias (default {DEFAULT_MODEL})")
    parser.add_argument("--key-file", default=None, help="file with the gateway API key (required unless the env names one)")
    parser.add_argument("--base-url", default=None, help="gateway base URL (default: STORY_RANKER_LITELLM_BASE_URL)")
    args = parser.parse_args(argv)

    if not valid_alias(args.model):
        print(f"CODE=MODEL_ALIAS_INVALID model={args.model!r}", file=sys.stderr)
        return 1
    try:
        titles = read_titles(Path(args.input))
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"CODE=INPUT_INVALID detail={error}", file=sys.stderr)
        return 1
    if not titles:
        print("CODE=INPUT_EMPTY", file=sys.stderr)
        return 1

    gateway = client
    if gateway is None:
        try:
            gateway = build_client(values, base_url=args.base_url, key_file=args.key_file, connection_factory=connection_factory)
        except GatewayError as error:
            print(f"CODE={error.code}", file=sys.stderr)
            return 1

    labels, unlabeled = label_titles(titles, client=gateway, model=args.model)
    output = out if out is not None else Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8") as handle:
        for label in labels:
            handle.write(json.dumps(label, ensure_ascii=False, separators=(",", ":")) + "\n")
    # The key is never printed; only counts and codes.
    print(f"LABELED={len(labels)} UNLABELED={unlabeled} TOTAL={len(titles)} OUT={output.name}")
    return 0 if labels else 1


if __name__ == "__main__":
    raise SystemExit(main())
