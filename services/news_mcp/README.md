# News MCP Connector ("Notícias")

Read-only MCP server (Portuguese of Brazil UI/outputs) that lets an AI assistant answer questions about one reader's Miniflux news without ever modifying state (never marks as read, saves, mutes, or deletes).

## Architecture

Two processes built from the same Docker image (`Dockerfile`):

1. **`connector.py` + `door.py`** (`news-mcp` container):
   - Runs with `network_mode: none` and has no Miniflux key.
   - `Door` verifies the caller's access key in constant time (`Authorization: Bearer ...` or `X-Api-Key`), enforces `POST /mcp`, per-minute rate limiting (`NEWS_MCP_RATE_LIMIT`, default 60), 64 KiB body cap, and 15 s body read timeout.
   - In the log, records of other libraries keep only level and logger name — no message, no traceback (a malformed `tools/call` makes the MCP library write the arguments through the root logger); the connector's own records stay as they are.
   - Exposes six read-only FastMCP tools (`stateless_http=True`, `json_response=True`, `structured_output=False`):
     `panorama`, `temas`, `buscar`, `ler`, `fontes`, `salvas`.
   - Forwards requests to the gatekeeper over a Unix domain socket.

2. **`gatekeeper.py`** (`news-mcp-gatekeeper` container):
   - Python standard library only. Holds the Miniflux API key and listens only on a `0660` Unix domain socket.
   - Accepts only `/panorama`, `/temas`, `/buscar`, `/ler`, `/fontes`, `/salvas` with strict query parameter validation (`400` otherwise).
   - Outgoing calls are restricted by construction to typed destination functions: `GET` against `NEWS_MCP_MINIFLUX_URL` (`/v1/categories`, `/v1/feeds`, `/v1/entries`, `/v1/categories/{id}/entries`, `/v1/feeds/{id}/entries`, `/v1/entries/{id}`) and two read-only `POST`s against `NEWS_MCP_READER_URL` (`/api/story-candidates/v1/same-story` and `/api/reading-signals/v1/choices/sync` with `read_only: true`).
   - Enforces HTTPS with verified certificates, no redirects, bounded response sizes (read with `read1`, deadline checked between pieces), and a 25 s deadline per question.
   - Mutes are loaded first; listing pages get a budget that leaves at least 6 s of the deadline for grouping. When the budget ends or a page after the first fails, the answer is partial and says so in the first line (`lidas 1.400 de 9.800 histórias; peça um período menor ou uma pasta`); only a failed first page fails the question. In `ler`, one story that fails says so and the others still come. Incomplete windows are never cached. `buscar` and `salvas` page until `limite` visible stories (after mutes) are in hand, the list ends, 300 stories were examined or the deadline came. Whenever fewer were examined than `total`, the unread and muted counts say so (`12 não lidas entre as 100 examinadas`), and so does the line for nothing found.
   - Caches reduced stories (without raw bodies, bounded to 3,000 stories), period windows (bounded to 16, expired ones dropped), sources, same-story links, and mutes in memory for 5 minutes. A mute sync whose cursor does not advance or whose epoch changes mid-way is treated as not applied. Fails open with explicit notices when `same-story` or `choices` services are unavailable.
   - The choices sync is sent with `"read_only": true`: no account is created on the server and no row is ever written; an answer with `epoch: null` makes the headers say `nenhum filtro de silêncio compartilhado pelo aplicativo` instead of `0 silenciadas`.
   - `fontes` treats a failed last-story probe as its own state (`última história: sem resposta agora`): counted in the header, never cached, never reported as "nunca publicou" or "silenciosa". A source's last story is learned only from the `fontes` probe itself and from an unfiltered newest-first period window — never from `salvas`, `buscar` or unread-only lists.
   - `temas` counts and compares the whole folder (muted stories included) on both sides of the 7-day average, and writes `comparação indisponível` when the period was not read whole.
   - `buscar` with a source name that matches several sources asks each matched source by itself (`/v1/feeds/{id}/entries` with the same search, up to 8 sources, at most 4 requests at a time), merges newest first and adds up their totals, so the count is exact; more than 8 matches are named and a more specific source is asked for; a source that does not answer is named in the header while the others come.
   - Sources and folders hidden in Miniflux (`hide_globally`) stay out of every question about everything: `panorama`, `temas` (the 7-day side too) and `buscar` send `globally_visible=true`. A question that names a hidden folder or source reads it whole (no `globally_visible`, never from the cached general window); `fontes` lists it marked `oculta`; `salvas` and `ler` do not filter.
   - Third-party text cannot break out: links are percent-encoded outside printable ASCII (valid `%XX` kept), every line of a `ler` body is prefixed with `> `, invisible characters are removed by Unicode category (Cf, Cc, Cs, Co, Cn) plus the filler/selector ranges, and source/folder names get `·`, `«`, `»` turned into `-` so a name cannot imitate `· id 7`.
   - The 25 s of a question start when its connection is accepted, and the accept loop never waits. Six questions run and at most 12 more wait, each only while 5 s of its deadline remain; a question beyond that gets `503 {"error":"busy"}` and the connector says the reader is busy.

3. **`text.py`**:
   - Standard-library pure functions for HTML stripping, invisible/control/bidi character removal, third-party text quoting (`«...»`), mute matching (port of `src/utils/mutes.js`; combining marks are stripped per character of non-ASCII text, so importing the module never walks the Unicode range), same-story connected-component grouping (<=12 stories; `+N fontes` counts distinct sources), and 40 KB UTF-8 response capping. So that one story cannot take an answer, titles are cut to 1,000 characters before cleaning and 300 after, source and folder names to 120, and a link over 4,096 characters is left out; the cleaning takes linear time on unclosed markup.

4. **Image**: `Dockerfile` uses the same pinned `python:3.12-slim` digest as `services/web_push` and installs `requirements.txt` (hash-locked with `uv pip compile --generate-hashes`) with `--only-binary=:all: --require-hashes`; the CI `python` job installs the same file with `--require-hashes` on Python 3.12.

## Configuration

- `TZ`: time zone of the reader, required by `ops/deploy/news-mcp/compose.yaml` in both containers (`${TZ:?time zone required}`); every time in the answers uses it.

Connector environment:

- `NEWS_MCP_SOCKET`: Unix socket path to listen on (if unset, listens on `NEWS_MCP_HOST`:`NEWS_MCP_PORT`, default `127.0.0.1:8000`).
- `NEWS_MCP_GATEKEEPER_SOCKET`: Unix socket path of the gatekeeper (default `/gatekeeper/gatekeeper.sock`).
- `NEWS_MCP_KEY_FILE`: File with the MCP access key, >=43 chars (default `/run/secrets/news_mcp_key`).
- `ALLOWED_HOSTS`, `ALLOWED_ORIGINS`: Comma-separated DNS rebinding allowlists for FastMCP.
- `NEWS_MCP_RATE_LIMIT`, `NEWS_MCP_BODY_TIMEOUT_SECONDS`: Defaults `60` and `15`.

Gatekeeper environment:

- `NEWS_MCP_GATEKEEPER_SOCKET`: Unix socket path to bind (default `/gatekeeper/gatekeeper.sock`).
- `NEWS_MCP_MINIFLUX_URL`: Required HTTPS Miniflux base URL.
- `NEWS_MCP_MINIFLUX_KEY_FILE`: File with the reader's Miniflux API key (default `/run/secrets/miniflux_api_key`).
- `NEWS_MCP_READER_URL`: Optional HTTPS base URL for `same-story` and `choices/sync`.
- `NEWS_MCP_READER_ORIGIN`: Optional `Origin` header for reader sidecars (defaults to `NEWS_MCP_READER_URL`'s origin).

## Publishing

The door has no time limit for unfinished headers, so it must stand behind a reverse proxy that passes a request on only after its headers are complete (nginx does).

## Tests

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -W error::ResourceWarning -m unittest discover -s services/news_mcp/tests -p 'test_*.py' -v
```
