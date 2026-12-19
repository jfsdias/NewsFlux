"""OpenAI-compatible embeddings gateway (LiteLLM) and the deploy preflight's headroom decision.

Standard library only: `ops/deploy/story-ranker/deploy.sh` also runs this file as a script, piped into a disposable
probe container (`python -I - probe-litellm`) and with the host's python3 (`headroom`), where the service package is
not installed.

Gateway convention (the same as the Summary API, services/article_intel_summary/litellm_adapter.py): an HTTPS base
URL whose host name is the gateway's public name, reached either directly or through a private Docker peer on the
egress network (`npm`); with a peer, the TCP connection goes to the peer while TLS SNI, certificate validation and the
Host header stay those of the base URL.

Direct alternative: `http://<docker container name>:<port>` (one label, no dots, an explicit port, no peer) reaches
the LiteLLM container itself on the egress network, for hosts where the proxy route is limited to another service's
address. The key then crosses only that Docker network.
"""

from __future__ import annotations

import argparse
import http.client
import json
import math
import os
import re
import socket
import ssl
import stat
import sys
import time
from typing import Callable, Mapping, Optional, Sequence
from urllib.parse import urlsplit

EMBEDDING_DIMENSION = 1024  # services/story_ranker/adapters.py QWEN_EMBEDDING_DIMENSION; R3C baseline
MAX_RESPONSE_BYTES = 16 * 1024 * 1024
MAX_KEY_BYTES = 4096
ALIAS_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}")
PEER_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,62}")
DOCKER_NAME_RE = re.compile(r"[a-z0-9][a-z0-9_-]{0,62}")  # one label: a container name or alias on a Docker network

# Headroom for running the embedding model on this host's Ollama (deploy.sh preflight).
EMBEDDING_MODEL_RESERVE_MB = 1024  # qwen3-embedding:0.6b loaded in Ollama, with its runtime
HOST_RESERVE_MB = 1024  # left for the host and the other services after the ranker and the embedding model
MAX_LOAD5_PER_CPU = 0.7  # sustained load above this share of the CPUs: the host is already busy
MAX_LOAD1_PER_CPU = 1.0  # more runnable work than CPUs right now
EMBEDDING_CPU_RESERVE = 1.0  # one CPU for Ollama while it embeds a request
SWAP_ACTIVE_KB_S = 1024  # swap-in plus swap-out above this rate: the host is paging now and has no memory to spare
SWAP_SAMPLE_SECONDS = 5.0  # how long the preflight watches the swap counters
PAGE_KB = 4  # /proc/vmstat counts pages; Linux swap pages are 4 KiB


class GatewayError(RuntimeError):
    """A gateway call failed. The message never contains the key or a response body."""

    def __init__(self, code: str, status: int | None = None) -> None:
        super().__init__(code if status is None else f"{code} (HTTP {status})")
        self.code = code
        self.status = status


def valid_base_url(value: object) -> bool:
    if not isinstance(value, str) or len(value) > 512 or any(char in value for char in "\r\n\x00\\ "):
        return False
    try:
        parsed = urlsplit(value)
        _ = parsed.port
    except ValueError:
        return False
    if parsed.scheme == "http":
        # Only a container on the egress Docker network, by name and explicit port; never a public or dotted host.
        if parsed.hostname is None or DOCKER_NAME_RE.fullmatch(parsed.hostname) is None or parsed.port is None:
            return False
    elif parsed.scheme != "https":
        return False
    return (
        bool(parsed.hostname)
        and not parsed.username
        and not parsed.password
        and not parsed.query
        and not parsed.fragment
    )


def valid_alias(value: object) -> bool:
    return isinstance(value, str) and ALIAS_RE.fullmatch(value) is not None


def valid_peer(value: object) -> bool:
    return isinstance(value, str) and PEER_RE.fullmatch(value) is not None


def read_private_key_file(path: str | None) -> str | None:
    """The key in `path`, or None unless it is a regular file of this user, private (no group or other bits), 1-4096
    printable ASCII bytes with no whitespace (one trailing newline allowed). Symlinks are refused."""
    if not isinstance(path, str) or not os.path.isabs(path):
        return None
    descriptor: int | None = None
    try:
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        info = os.fstat(descriptor)
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_uid != os.geteuid()
            or stat.S_IMODE(info.st_mode) & 0o077
            or not 0 < info.st_size <= MAX_KEY_BYTES + 1
        ):
            return None
        value = os.read(descriptor, MAX_KEY_BYTES + 2).decode("ascii", errors="strict")
    except (OSError, UnicodeError):
        return None
    finally:
        if descriptor is not None:
            os.close(descriptor)
    if value.endswith("\n"):
        value = value[:-1]
    if not 0 < len(value) <= MAX_KEY_BYTES or not all(0x21 <= ord(char) <= 0x7E for char in value):
        return None
    return value


class _PeerHTTPSConnection(http.client.HTTPSConnection):
    """Connects to `peer` while TLS (SNI and certificate) is checked against the gateway host name."""

    def __init__(self, gateway_host: str, port: int, *, peer: str | None, timeout: float) -> None:
        super().__init__(gateway_host, port, timeout=timeout, context=ssl.create_default_context())
        self._peer = peer

    def connect(self) -> None:
        if self._peer is None:
            super().connect()
            return
        sock = socket.create_connection((self._peer, self.port), self.timeout)
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


ConnectionFactory = Callable[[str, int, Optional[str], float], http.client.HTTPConnection]  # runs on the host python3 too


def _default_connection(host: str, port: int, peer: str | None, timeout: float) -> http.client.HTTPConnection:
    return _PeerHTTPSConnection(host, port, peer=peer, timeout=timeout)


def _docker_http_connection(host: str, port: int, peer: str | None, timeout: float) -> http.client.HTTPConnection:
    return http.client.HTTPConnection(host, port, timeout=timeout)


class GatewayClient:
    """Minimal OpenAI-compatible client: GET /v1/models, POST /v1/embeddings and /v1/chat/completions with a Bearer
    key. Every request opens its own connection, so one client can be shared by threads."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        *,
        private_peer: str | None = None,
        timeout_seconds: float = 60.0,
        connection_factory: ConnectionFactory = _default_connection,
    ) -> None:
        if not valid_base_url(base_url):
            raise GatewayError("GATEWAY_BASE_URL_INVALID")
        if private_peer is not None and not valid_peer(private_peer):
            raise GatewayError("GATEWAY_PEER_INVALID")
        parsed = urlsplit(base_url)
        if parsed.scheme == "http":
            if private_peer is not None:
                raise GatewayError("GATEWAY_PEER_INVALID")
            if connection_factory is _default_connection:
                connection_factory = _docker_http_connection
        self._host = parsed.hostname or ""
        self._tls = parsed.scheme == "https"
        self._port = parsed.port or 443
        self._prefix = parsed.path.rstrip("/")
        self._api_key = api_key
        self._peer = private_peer
        self._timeout = timeout_seconds
        self._connection_factory = connection_factory

    def _request(self, method: str, path: str, payload: dict | None = None) -> object:
        body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Accept": "application/json",
            "Host": self._host if self._port == 443 and self._tls else f"{self._host}:{self._port}",
        }
        if body is not None:
            headers["Content-Type"] = "application/json"
        try:
            connection = self._connection_factory(self._host, self._port, self._peer, self._timeout)
        except Exception:
            raise GatewayError("GATEWAY_UNREACHABLE") from None
        try:
            try:
                connection.request(method, f"{self._prefix}{path}", body=body, headers=headers)
                response = connection.getresponse()
                raw = response.read(MAX_RESPONSE_BYTES + 1)
            except (OSError, http.client.HTTPException, ssl.SSLError):
                raise GatewayError("GATEWAY_UNREACHABLE") from None
            if response.status in (401, 403):
                raise GatewayError("GATEWAY_KEY_REJECTED", response.status)
            if response.status != 200:
                raise GatewayError("GATEWAY_STATUS", response.status)
            if len(raw) > MAX_RESPONSE_BYTES:
                raise GatewayError("GATEWAY_RESPONSE_TOO_LARGE")
            try:
                return json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                raise GatewayError("GATEWAY_RESPONSE_INVALID") from None
        finally:
            connection.close()

    def list_models(self) -> list[str]:
        document = self._request("GET", "/v1/models")
        data = document.get("data") if isinstance(document, dict) else None
        if not isinstance(data, list):
            raise GatewayError("GATEWAY_RESPONSE_INVALID")
        return [item["id"] for item in data if isinstance(item, dict) and isinstance(item.get("id"), str)]

    def embed(self, model: str, texts: Sequence[str]) -> list[list[float]]:
        document = self._request(
            "POST", "/v1/embeddings", {"model": model, "input": list(texts), "encoding_format": "float"}
        )
        data = document.get("data") if isinstance(document, dict) else None
        if not isinstance(data, list) or len(data) != len(texts):
            raise GatewayError("GATEWAY_EMBEDDING_COUNT_MISMATCH")
        try:
            ordered = sorted(data, key=lambda item: int(item["index"]))
            vectors = [[float(value) for value in item["embedding"]] for item in ordered]
        except (KeyError, TypeError, ValueError):
            raise GatewayError("GATEWAY_RESPONSE_INVALID") from None
        if [int(item["index"]) for item in ordered] != list(range(len(texts))):
            raise GatewayError("GATEWAY_RESPONSE_INVALID")
        if not all(math.isfinite(value) for vector in vectors for value in vector):
            raise GatewayError("GATEWAY_RESPONSE_INVALID")
        return vectors


    def _chat_completion_document(self, model: str, messages: Sequence[dict], *, max_tokens: int) -> dict:
        """The raw /v1/chat/completions response document (reply plus, when the gateway sends it, `usage`)."""
        document = self._request(
            "POST",
            "/v1/chat/completions",
            {
                "model": model,
                "messages": list(messages),
                "temperature": 0,
                "max_tokens": max_tokens,
                "response_format": {"type": "json_object"},
            },
        )
        if not isinstance(document, dict):
            raise GatewayError("GATEWAY_RESPONSE_INVALID")
        return document

    @staticmethod
    def _reply_from_document(document: dict) -> dict:
        try:
            content = document["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            raise GatewayError("GATEWAY_RESPONSE_INVALID") from None
        if not isinstance(content, str):
            raise GatewayError("GATEWAY_RESPONSE_INVALID")
        text = content.strip()
        if text.startswith("```"):  # some models fence JSON even in JSON mode
            text = text.strip("`").removeprefix("json").strip()
        try:
            reply = json.loads(text)
        except json.JSONDecodeError:
            raise GatewayError("GATEWAY_RESPONSE_INVALID") from None
        if not isinstance(reply, dict):
            raise GatewayError("GATEWAY_RESPONSE_INVALID")
        return reply

    def chat_json(self, model: str, messages: Sequence[dict], *, max_tokens: int) -> dict:
        """One deterministic chat completion whose reply must be a JSON object; returns that object."""
        return self._reply_from_document(self._chat_completion_document(model, messages, max_tokens=max_tokens))

    def chat_json_with_usage(
        self, model: str, messages: Sequence[dict], *, max_tokens: int
    ) -> tuple[dict, dict | None]:
        """chat_json plus the response's `usage` object (None when the gateway does not send one).

        Callers that need to bill REAL tokens (the triage review's monthly hosted cap) read
        `usage.prompt_tokens` / `usage.completion_tokens` from here and fall back to a
        conservative estimate only when `usage` is absent.
        """
        document = self._chat_completion_document(model, messages, max_tokens=max_tokens)
        usage = document.get("usage")
        return self._reply_from_document(document), usage if isinstance(usage, dict) else None


def probe_litellm(environ: Mapping[str, str], *, connection_factory: ConnectionFactory = _default_connection) -> list[str]:
    """Deploy preflight for the LiteLLM backend: reachable, key accepted, every alias listed, a one-text
    embedding of dimension 1024 (when an embedding alias is given), and a chat reply from the first
    reranker alias (when reranker aliases are given). A gateway that serves only reranker aliases
    (a profile whose embedding is local Ollama, e.g. homebrain-local) is probed without the embedding
    check. Alias variables accept comma-separated lists. Returns gate lines; raises GatewayError with
    the blocking code. Never prints the key."""
    base_url = environ.get("STORY_RANKER_LITELLM_BASE_URL", "")
    peer = environ.get("STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER") or None
    embed_aliases = [item.strip() for item in environ.get("STORY_RANKER_EMBEDDING_MODEL_ALIAS", "").split(",") if item.strip()]
    rerank_aliases = [item.strip() for item in environ.get("STORY_RANKER_RERANKER_MODEL_ALIAS", "").split(",") if item.strip()]
    if not valid_base_url(base_url):
        raise GatewayError("LITELLM_BASE_URL_INVALID")
    if peer is not None and (not valid_peer(peer) or urlsplit(base_url).scheme == "http"):
        raise GatewayError("LITELLM_PEER_INVALID")
    if not embed_aliases and not rerank_aliases:
        raise GatewayError("LITELLM_MODEL_ALIAS_INVALID")
    if any(not valid_alias(alias) for alias in embed_aliases):
        raise GatewayError("LITELLM_MODEL_ALIAS_INVALID")
    if any(not valid_alias(alias) for alias in rerank_aliases):
        raise GatewayError("LITELLM_RERANKER_ALIAS_INVALID")
    key = read_private_key_file(environ.get("STORY_RANKER_LITELLM_API_KEY_FILE"))
    if key is None:
        raise GatewayError("LITELLM_KEY_FILE_UNREADABLE")
    client = GatewayClient(base_url, key, private_peer=peer, timeout_seconds=30, connection_factory=connection_factory)
    try:
        models = client.list_models()
    except GatewayError as error:
        raise GatewayError(
            "LITELLM_KEY_REJECTED" if error.code == "GATEWAY_KEY_REJECTED" else "LITELLM_UNREACHABLE"
        ) from None
    lines = ["LITELLM_REACHABLE=PASS"]
    for alias in embed_aliases:
        if alias not in models:
            raise GatewayError("LITELLM_MODEL_ALIAS_NOT_LISTED")
        lines.append(f"LITELLM_MODEL_LISTED={alias}")
    if embed_aliases:
        try:
            vectors = client.embed(embed_aliases[0], ["NewsFlux story ranker preflight"])
        except GatewayError:
            raise GatewayError("LITELLM_EMBEDDING_FAILED") from None
        if len(vectors[0]) != EMBEDDING_DIMENSION:
            raise GatewayError(f"LITELLM_EMBEDDING_DIMENSION_{len(vectors[0])}_NOT_{EMBEDDING_DIMENSION}")
        lines.append(f"LITELLM_EMBEDDING_DIMENSION={EMBEDDING_DIMENSION}")
    for alias in rerank_aliases:
        if alias not in models:
            raise GatewayError("LITELLM_RERANKER_ALIAS_NOT_LISTED")
        lines.append(f"LITELLM_RERANKER_LISTED={alias}")
    if rerank_aliases:
        try:
            reply = client.chat_json(
                rerank_aliases[0],
                [{"role": "user", "content": 'Reply with only the JSON object {"p": [1]}.'}],
                max_tokens=24,
            )
        except GatewayError:
            raise GatewayError("LITELLM_RERANKER_CHAT_FAILED") from None
        if not isinstance(reply.get("p"), list):
            raise GatewayError("LITELLM_RERANKER_CHAT_FAILED")
        lines.append("LITELLM_RERANKER_CHAT=PASS")
    return lines


def parse_meminfo(text: str) -> dict[str, int]:
    """MiB values of /proc/meminfo lines (kB)."""
    values: dict[str, int] = {}
    for line in text.splitlines():
        match = re.fullmatch(r"(\w+):\s+(\d+)\s*kB", line.strip())
        if match:
            values[match.group(1)] = int(match.group(2)) // 1024
    return values


def parse_loadavg(text: str) -> tuple[float, float] | None:
    parts = text.split()
    try:
        return float(parts[0]), float(parts[1])
    except (IndexError, ValueError):
        return None


def parse_swap_pages(text: str) -> int | None:
    """pswpin + pswpout of /proc/vmstat: pages swapped in and out since boot."""
    counters: dict[str, int] = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0] in ("pswpin", "pswpout") and parts[1].isdigit():
            counters[parts[0]] = int(parts[1])
    return counters["pswpin"] + counters["pswpout"] if len(counters) == 2 else None


def sample_swap_activity(
    path: str, seconds: float, sleep: Callable[[float], None] = time.sleep
) -> float | None:
    """KiB/s swapped in and out while watching /proc/vmstat for `seconds`; None when it cannot be read."""
    try:
        with open(path, encoding="ascii") as handle:
            before = parse_swap_pages(handle.read())
        sleep(seconds)
        with open(path, encoding="ascii") as handle:
            after = parse_swap_pages(handle.read())
    except OSError:
        return None
    if before is None or after is None or after < before:
        return None
    return (after - before) * PAGE_KB / max(seconds, 1.0)


def decide_backend(
    *,
    mem_available_mb: int | None,
    ranker_memory_mb: int,
    load: tuple[float, float] | None,
    host_cpus: int,
    ranker_cpus: float,
    swap_activity_kb_s: float | None,
) -> tuple[str, list[str]]:
    """("ollama", []) when this host can also run the embedding model, else ("litellm", reasons).

    Ollama on the host needs, beyond the ranker's own limits: memory for the embedding model plus a reserve for
    everything else, a host that is not already busy, one CPU for the embedding while the ranker uses its share, and
    no paging right now. Swap that is merely occupied (pages parked long ago and never read back) is not paging: only
    the swap-in/swap-out rate counts."""
    reasons: list[str] = []
    if mem_available_mb is None:
        reasons.append("MEMORY_UNKNOWN")
    else:
        spare = mem_available_mb - ranker_memory_mb - EMBEDDING_MODEL_RESERVE_MB
        if spare < HOST_RESERVE_MB:
            reasons.append(f"MEMORY_AFTER_RANKER_AND_EMBEDDING_{spare}MB_BELOW_{HOST_RESERVE_MB}MB")
    if load is None or host_cpus < 1:
        reasons.append("LOAD_UNKNOWN")
    else:
        load1, load5 = load
        if load5 > MAX_LOAD5_PER_CPU * host_cpus:
            reasons.append(f"LOAD5_{load5:.2f}_ABOVE_{MAX_LOAD5_PER_CPU * host_cpus:.2f}")
        if load1 > MAX_LOAD1_PER_CPU * host_cpus:
            reasons.append(f"LOAD1_{load1:.2f}_ABOVE_{MAX_LOAD1_PER_CPU * host_cpus:.2f}")
        if load5 + ranker_cpus + EMBEDDING_CPU_RESERVE > host_cpus:
            reasons.append(f"CPUS_{host_cpus}_BELOW_LOAD5_PLUS_RANKER_PLUS_EMBEDDING")
    if swap_activity_kb_s is None:
        reasons.append("SWAP_UNKNOWN")
    elif swap_activity_kb_s > SWAP_ACTIVE_KB_S:
        reasons.append(f"SWAP_ACTIVE_{swap_activity_kb_s:.0f}KBPS_ABOVE_{SWAP_ACTIVE_KB_S}KBPS")
    return ("ollama", []) if not reasons else ("litellm", reasons)


def _headroom(args: argparse.Namespace) -> int:
    try:
        with open(args.meminfo, encoding="ascii") as handle:
            memory = parse_meminfo(handle.read())
    except OSError:
        memory = {}
    try:
        with open(args.loadavg, encoding="ascii") as handle:
            load = parse_loadavg(handle.read())
    except OSError:
        load = None
    available = memory.get("MemAvailable")
    activity = sample_swap_activity(args.vmstat, args.swap_sample_seconds)
    backend, reasons = decide_backend(
        mem_available_mb=available,
        ranker_memory_mb=args.ranker_memory_mb,
        load=load,
        host_cpus=args.host_cpus,
        ranker_cpus=args.ranker_cpus,
        swap_activity_kb_s=activity,
    )
    spare = "unknown" if available is None else available - args.ranker_memory_mb - EMBEDDING_MODEL_RESERVE_MB
    print(f"HOST_MEM_AFTER_RANKER_AND_EMBEDDING_MB={spare}")
    print("HOST_LOAD_1_5=" + ("unknown" if load is None else f"{load[0]:.2f}/{load[1]:.2f}"))
    swap = memory.get("SwapTotal"), memory.get("SwapFree")
    print("HOST_SWAP_USED_MB=" + ("unknown" if None in swap else str(swap[0] - swap[1])))
    print("HOST_SWAP_ACTIVITY_KBPS=" + ("unknown" if activity is None else f"{activity:.0f}"))
    print(f"RECOMMENDED_BACKEND={backend}")
    print("RECOMMENDED_BACKEND_REASONS=" + (",".join(reasons) if reasons else "HEADROOM_OK"))
    return 0


def _probe(_: argparse.Namespace) -> int:
    try:
        for line in probe_litellm(os.environ):
            print(line)
    except GatewayError as error:
        print(f"CODE={error.code}")
        return 1
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="gateway.py")
    commands = parser.add_subparsers(dest="command", required=True)
    headroom = commands.add_parser("headroom")
    headroom.add_argument("--meminfo", required=True)
    headroom.add_argument("--loadavg", required=True)
    headroom.add_argument("--host-cpus", type=int, required=True)
    headroom.add_argument("--ranker-memory-mb", type=int, required=True)
    headroom.add_argument("--ranker-cpus", type=float, required=True)
    headroom.add_argument("--vmstat", default="/proc/vmstat")
    headroom.add_argument("--swap-sample-seconds", type=float, default=SWAP_SAMPLE_SECONDS)
    headroom.set_defaults(handler=_headroom)
    probe = commands.add_parser("probe-litellm")
    probe.set_defaults(handler=_probe)
    args = parser.parse_args(argv)
    return args.handler(args)


if __name__ == "__main__":
    sys.exit(main())
