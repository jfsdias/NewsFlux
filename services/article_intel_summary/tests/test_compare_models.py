"""The model comparison an operator runs in the live container: real service code, synthetic gateway, no network."""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from unittest import mock

import httpx

from services.article_intel_summary import compare_models
from services.article_intel_summary.tests import test_litellm_key_authority as key_authority
from services.article_intel_summary.tests.test_dynamic_catalog import FakeGateway, model_info

KEY = key_authority.KEY

ANSWER = {
    "summary": "A tarifa zero ficou para março; a passagem segue em R$ 4,80.",
    "summary_paragraph_ids": ["p1"],
    "key_points": [{"text": "O programa custa R$ 62 milhões por ano.", "paragraph_ids": ["p3"]}],
    "facts": [],
    "implications": [],
    "action_points": [],
    "open_questions": [],
}


def gateway_answer(_client, request, **_kwargs):
    model = json.loads(request.content)["model"]
    if model.endswith("limited"):
        return httpx.Response(429, text=f"free-models-per-day for {KEY} at upstream.internal", request=request)
    if model.endswith("unpaid"):
        return httpx.Response(402, text="MistralException - no active subscription for org 1234", request=request)
    content = "not json" if model.endswith("prose") else json.dumps(ANSWER)
    return httpx.Response(200, request=request, json={
        "model": model,
        "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 900, "completion_tokens": 200, "total_tokens": 1100},
    })


class CompareModelsTests(unittest.TestCase):
    setUp = key_authority.KeyAuthorityCatalogTests.setUp
    write_evidence = key_authority.KeyAuthorityCatalogTests.write_evidence

    def compare(self, *prefixes):
        names = ("or-free/a/good", "or-free/a/limited", "or-free/a/prose", "or-free/~a/latest", "or-free/a/embed", "or-free/a/unstated",
                 "or-free/a/unpaid", "local-7b")
        modes = {"or-free/a/embed": "embedding", "or-free/a/unstated": None}
        infos = [model_info(name, mode=modes.get(name, "chat")) for name in names]
        lines = []
        with mock.patch.object(httpx.Client, "send", gateway_answer):
            answered = compare_models.compare(
                prefixes, environ=key_authority.with_pinned_evidence(self.env), out=lines.append,
                discovery_getter=FakeGateway(listed=names, infos=infos))
        return answered, "\n".join(lines)

    def test_only_the_asked_models_are_called_and_each_result_is_told_apart(self) -> None:
        answered, text = self.compare("or-free/")
        self.assertEqual(answered, 1)
        self.assertRegex(text, r"== or-free/a/good \[gw-[0-9a-f]{12}\] OK=0s OK=0s")
        self.assertIn("facts 3/8 | A tarifa zero ficou para março", text)
        self.assertIn("• O programa custa R$ 62 milhões por ano.", text)
        self.assertRegex(text, r"== or-free/a/limited \S+ FAILED=0s FAILED=0s\n   reason: HTTP_429 per-day RATE_LIMITED")
        self.assertRegex(text, r"== or-free/a/prose \S+ FAILED=0s FAILED=0s\n   reason: \S+")
        self.assertRegex(text, r"== or-free/a/unpaid .*\n   reason: HTTP_402 subscription,MistralException UPSTREAM_UNAVAILABLE")
        self.assertIn("NOT_USABLE or-free/a/embed NOT_COMPATIBLE\n", text)
        self.assertRegex(text, r"NOT_USABLE or-free/a/unstated COMPATIBILITY_UNVERIFIED \(.*model_info.mode")
        self.assertNotIn("latest", text)
        self.assertNotIn("local-7b", text)

    def test_neither_the_key_nor_a_gateway_answer_is_printed(self) -> None:
        _, text = self.compare("or-free/")
        self.assertNotIn(KEY, text)
        self.assertNotIn("upstream.internal", text)

    def test_the_article_is_long_enough_for_the_service_to_summarize(self) -> None:
        self.assertGreater(sum(len(paragraph.split()) for paragraph in compare_models.PARAGRAPHS), 180)

    def test_the_service_ledger_is_not_touched(self) -> None:
        self.compare("or-free/")
        self.assertFalse(Path(self.env["NEWSFLUX_AI_USAGE_DATABASE_PATH"]).exists())


if __name__ == "__main__":
    unittest.main()
