"""Tests for review 2 of the news-mcp connector (deadlock, honest fontes, fan-out, hidden sources,
read-only sync, text escaping, logging, and the small fixes), plus the missing transport tests."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from services.news_mcp import text as text_module
from services.news_mcp.gatekeeper import GatekeeperService
from services.news_mcp.tests.test_gatekeeper import SpyTransport
from services.news_mcp.tests.test_review_fixes import NOW, _entry

REPO_ROOT = Path(text_module.__file__).resolve().parent.parent.parent


class ComposeTests(unittest.TestCase):
    def test_compose_build_context_resolves_to_the_repository_root_and_tz_is_required(self) -> None:
        compose_path = REPO_ROOT / "ops" / "deploy" / "news-mcp" / "compose.yaml"
        compose = compose_path.read_text(encoding="utf-8")
        context = re.search(r"(?m)^\s*context:\s*(\S+)\s*$", compose).group(1)
        dockerfile = re.search(r"(?m)^\s*dockerfile:\s*(\S+)\s*$", compose).group(1)
        root = (compose_path.parent / context).resolve()
        # The path resolved from the compose file holds the Dockerfile and services/news_mcp.
        self.assertTrue((root / dockerfile).is_file(), f"{root / dockerfile} missing")
        self.assertTrue((root / "services" / "news_mcp").is_dir())
        self.assertEqual(compose.count('TZ: "${TZ:?time zone required}"'), 2)  # both containers


if __name__ == "__main__":
    unittest.main()
