# News MCP Connector ("Notícias")

Read-only MCP server (Portuguese of Brazil UI/outputs) that lets an AI assistant answer questions about one reader's Miniflux news without ever modifying state (never marks as read, saves, mutes, or deletes).

## Architecture

Two processes built from the same Docker image (`Dockerfile`):

1. **`connector.py` + `door.py`** (`news-mcp` container):
   - Runs with `network_mode: none` and has no Miniflux key.
   - `Door` verifies the caller's access key in constant time (`Authorization: Bearer ...` or `X-Api-Key`), enforces `POST /mcp`, per-minute rate limiting (`NEWS_MCP_RATE_LIMIT`, default 60), 64 KiB body cap, and 15 s body read timeout.
   - Exposes six read-only FastMCP tools (`stateless_http=True`, `json_response=True`, `structured_output=False`):
     `panorama`, `temas`, `buscar`, `ler`, `fontes`, `salvas`.
   - Forwards requests to the gatekeeper over a Unix domain socket.

2. **`gatekeeper.py`** (`news-mcp-gatekeeper` container):
   - Python standard library only. Holds the Miniflux API key and listens only on a `0660` Unix domain socket.
   - Accepts only `/panorama`, `/temas`, `/buscar`, `/ler`, `/fontes`, `/salvas` with strict query parameter validation (`400` otherwise).
   - Outgoing calls are restricted by construction to typed destination functions: `GET` against `NEWS_MCP_MINIFLUX_URL` (`/v1/categories`, `/v1/feeds`, `/v1/entries`, `/v1/categories/{id}/entries`, `/v1/feeds/{id}/entries`, `/v1/entries/{id}`) and two read-only `POST`s against `NEWS_MCP_READER_URL` (`/api/story-candidates/v1/same-story` and `/api/reading-signals/v1/choices/sync`).
   - Enforces HTTPS with verified certificates, no redirects, bounded response sizes, and a 25 s deadline per question.
   - Caches reduced stories (without raw bodies, bounded to 3,000 stories), sources, same-story links, and mutes in memory for 5 minutes. Fails open with explicit notices when `same-story` or `choices` services are unavailable.

3. **`text.py`**:
   - Standard-library pure functions for HTML stripping, invisible/control/bidi character removal, third-party text quoting (`«...»`), mute matching (port of `src/utils/mutes.js`), same-story connected-component grouping (<=12 stories), and 40 KB UTF-8 response capping.

## Configuration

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

## Tests

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -W error::ResourceWarning -m unittest discover -s services/news_mcp/tests -p 'test_*.py' -v
```
