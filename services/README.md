# Services

Product backends that ship with the NewsFlux reader. They are owned by the product, versioned with
`src/`, and gated by the product CI (`quality.yaml`, `ai-settings-tests.yaml`,
`article-intel-fallback-tests.yaml`, `story-candidate-ranking.yml`, `discover-headlines.yml`).

| Package                 | Role                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `article_intel_auth`    | Shared authentication and origin checks for the AI services.                               |
| `article_intel_summary` | Article summary API, admin settings, budget and cost ledgers.                              |
| `content_fallback`      | Retired service; only the shared pinned-DNS HTTP client and content assessor remain.       |
| `discover_headlines`    | Discover headlines by topic (Google News RSS), stateless; never writes to Miniflux.        |
| `story_ranker`          | Story candidate ranking.                                                                   |
| `reading_signals`       | Learned source affinity: opt-in daily aggregates per feed (ADR 0002), SQLite, stdlib only. |
| `web_push`              | Owner-only Web Push for priority sources (ADR 0003), SQLite, VAPID.                        |
| `news_mcp`              | Read-only MCP connector and gatekeeper for querying one reader's Miniflux news.            |

Rules:

- Each package keeps its own `tests/`; run them the way CI does (`python -m unittest discover -s
services/<package>/tests -p 'test_*.py'`).
- Services must not import from `ops/`, `research/`, `tests/aux/` or `archive/`.
- Operator tooling that deploys or audits these services lives in `ops/deploy/`, not here. A service
  may name an `ops/` path in documentation or in a frozen contract string, never in an import.
- Every requirements file of a package that ships (a folder with a `Dockerfile`) is audited weekly
  by the `audit-python` job of `.github/workflows/library-audit.yaml`, and
  `scripts/quality-workflow.test.js` fails when one is missing from that job. A hash-locked file
  (like `story_ranker/requirements.lock`) is installed with `--require-hashes`.
