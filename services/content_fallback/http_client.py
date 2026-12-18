from __future__ import annotations

import http.client
import ipaddress
import socket
import ssl
import threading
import time
from dataclasses import dataclass
from typing import Callable
from urllib.parse import urljoin, urlsplit, urlunsplit

MAX_RESPONSE_BYTES = 4 * 1024 * 1024
MAX_REDIRECTS = 3
DEFAULT_TIMEOUT_SECONDS = 8


class FetchError(RuntimeError):
    """A bounded, safe-to-log outbound request failure."""


class UnsafeURL(FetchError):
    pass


class ConnectError(FetchError):
    """The pinned address was unreachable before anything was written to the wire.

    Only this failure is safe to retry on another pinned address: the request was never sent,
    so resending it cannot duplicate a POST or a side effect.
    """


class _ResponsePolicyError(FetchError):
    """Response violated policy (size/encoding); never retry across alternate IPs."""


@dataclass(frozen=True)
class HTTPResponse:
    status: int
    headers: dict[str, str]
    body: bytes
    url: str


Resolver = Callable[[str, int, bool], str]
Requester = Callable[[str, str, int, dict[str, str], float, int], HTTPResponse]
PostRequester = Callable[[str, str, int, dict[str, str], float, int, bytes], HTTPResponse]


def _origin(url: str) -> tuple[str, str, int]:
    parts = urlsplit(url)
    scheme = parts.scheme.casefold()
    host = (parts.hostname or "").casefold()
    try:
        port = parts.port or (443 if scheme == "https" else 80)
    except ValueError as exc:
        raise UnsafeURL("invalid port") from exc
    return scheme, host, port


def _validate_url(url: str) -> str:
    if not isinstance(url, str) or not url or len(url) > 8192:
        raise UnsafeURL("invalid URL")
    parts = urlsplit(url)
    if parts.scheme.casefold() not in {"http", "https"} or not parts.hostname:
        raise UnsafeURL("only absolute HTTP and HTTPS URLs are allowed")
    if parts.username is not None or parts.password is not None:
        raise UnsafeURL("URLs containing credentials are not allowed")
    if any(char in url for char in "\r\n\x00"):
        raise UnsafeURL("URL contains invalid characters")
    if parts.fragment:
        parts = parts._replace(fragment="")
    return urlunsplit(parts)


def resolve_host_all(host: str, port: int, allow_private: bool = False) -> tuple[str, ...]:
    """Resolve all answers, validate every IP, and return them in DNS order."""

    if not host:
        raise UnsafeURL("hostname is missing")
    try:
        answers = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (OSError, socket.gaierror) as exc:
        raise FetchError("DNS resolution failed") from exc
    if not answers:
        raise FetchError("DNS returned no addresses")
    addresses: list[str] = []
    for answer in answers:
        raw_address = answer[4][0].split("%", 1)[0]
        try:
            address = ipaddress.ip_address(raw_address)
        except ValueError as exc:
            raise UnsafeURL("DNS returned an invalid address") from exc
        classified = address
        if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
            classified = address.ipv4_mapped
        if not allow_private and (not classified.is_global or classified.is_multicast):
            raise UnsafeURL("URL resolves to a non-public address")
        addresses.append(str(address))
    return tuple(dict.fromkeys(addresses))


def resolve_host(host: str, port: int, allow_private: bool = False) -> str:
    """Resolve all answers and pin the request to one validated address."""
    return resolve_host_all(host, port, allow_private)[0]


def _send_pinned_request(
    method: str,
    url: str,
    pinned_ip: str,
    port: int,
    headers: dict[str, str],
    timeout: float,
    max_bytes: int,
    *,
    body: bytes | None = None,
) -> HTTPResponse:
    parts = urlsplit(url)
    host = parts.hostname or ""
    target = parts.path or "/"
    if parts.query:
        target += "?" + parts.query
    if target.startswith("//") or "\r" in target or "\n" in target:
        raise UnsafeURL("invalid request path")

    scheme = parts.scheme.casefold()
    request_headers = {
        "Host": host
        if (scheme == "http" and port == 80) or (scheme == "https" and port == 443)
        else f"{host}:{port}",
        "Connection": "close",
        "Accept-Encoding": "identity",
        "User-Agent": "NewsFlux-ContentFallback/0.1",
    }
    if body is not None:
        request_headers["Content-Length"] = str(len(body))
    request_headers.update(headers)

    # One deadline for the whole exchange: connect, TLS, request, headers and body. Socket timeouts
    # are per operation (and http.client loops several recv() calls inside one read), so a watchdog
    # shuts the connection down when the deadline passes: whatever is blocked on it fails at once.
    # It shuts down a duplicate descriptor of the TCP socket, which stays valid after TLS wraps
    # (and detaches) the original, and it never acts once the call has finished (`state["done"]`).
    deadline = time.monotonic() + timeout
    guard = threading.Lock()
    state = {"done": False}
    killer: socket.socket | None = None

    def time_left() -> float:
        return deadline - time.monotonic()

    def budget_or_raise(make_error) -> float:
        # One clock read per use: a value checked positive is the value used (no negative timeout).
        remaining = time_left()
        if remaining <= 0:
            raise make_error("upstream request exceeded the time limit")
        return remaining

    def expire() -> None:
        with guard:
            if state["done"] or killer is None:
                return
            try:
                killer.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    plain: socket.socket | None = None
    sock: socket.socket | None = None
    connection: http.client.HTTPConnection | None = None
    response: http.client.HTTPResponse | None = None
    watchdog: threading.Timer | None = None
    try:
        # Connect phase: nothing has been written to the wire yet, so a failure here (including the
        # deadline) is reported as ConnectError and may be retried on another pinned address.
        # Everything after it can have sent the request: those failures are never retried.
        try:
            plain = socket.create_connection((pinned_ip, port), timeout=budget_or_raise(TimeoutError))
            killer = plain.dup()
            watchdog = threading.Timer(max(0.0, time_left()), expire)
            watchdog.daemon = True
            watchdog.start()
            sock = plain
            if scheme == "https":
                plain.settimeout(budget_or_raise(TimeoutError))
                context = ssl.create_default_context()
                sock = context.wrap_socket(plain, server_hostname=host)
            budget_or_raise(TimeoutError)
        except (OSError, TimeoutError) as exc:
            raise ConnectError("could not connect to the pinned address") from exc
        sock.settimeout(budget_or_raise(FetchError))
        connection_type = http.client.HTTPSConnection if scheme == "https" else http.client.HTTPConnection
        connection = connection_type(host, port=port, timeout=timeout)
        connection.sock = sock
        # Never start sending once the deadline has passed. (Precision is the scheduler's: the
        # watchdog shuts the socket down at the deadline, so a send that loses that race fails.)
        budget_or_raise(FetchError)
        if body is None:
            connection.request(method, target, headers=request_headers)
        else:
            connection.request(method, target, body=body, headers=request_headers)
        response = connection.getresponse()
        response_body = response.read(max_bytes + 1)
        # Decide on when the body finished arriving, not on when this line runs: a response that
        # completed in time is not turned into an error by scheduling, and one the watchdog cut
        # short (it can end early at EOF) finished at or after the deadline.
        finished_at = time.monotonic()
        if finished_at >= deadline:
            raise FetchError("upstream request exceeded the time limit")
        if len(response_body) > max_bytes:
            raise _ResponsePolicyError("response exceeds the configured size limit")
        response_headers = {key.casefold(): value for key, value in response.getheaders()}
        if response_headers.get("content-encoding", "identity").casefold() not in {"", "identity"}:
            raise _ResponsePolicyError("compressed responses are not accepted")
        return HTTPResponse(response.status, response_headers, response_body, url)
    except (UnsafeURL, _ResponsePolicyError, ConnectError, FetchError):
        raise
    except (OSError, http.client.HTTPException, ssl.SSLError, TimeoutError) as exc:
        raise FetchError("upstream request failed") from exc
    finally:
        with guard:  # after this, the watchdog never touches the descriptor
            state["done"] = True
        if watchdog is not None:
            watchdog.cancel()
        # The response owns the socket once headers arrive (its file holds a reference): close it
        # too, so no descriptor outlives the call, even while an exception is still held.
        for item in (response, connection, sock, plain, killer):
            if item is not None:
                item.close()


def _request_pinned(
    url: str,
    pinned_ip: str,
    port: int,
    headers: dict[str, str],
    timeout: float,
    max_bytes: int,
) -> HTTPResponse:
    return _send_pinned_request("GET", url, pinned_ip, port, headers, timeout, max_bytes)


def _request_pinned_post(
    url: str,
    pinned_ip: str,
    port: int,
    headers: dict[str, str],
    timeout: float,
    max_bytes: int,
    body: bytes,
) -> HTTPResponse:
    return _send_pinned_request("POST", url, pinned_ip, port, headers, timeout, max_bytes, body=body)


class PinnedHTTPClient:
    """GET-only client with DNS pinning and validation at every redirect hop."""

    def __init__(
        self,
        *,
        resolver: Resolver = resolve_host,
        requester: Requester = _request_pinned,
        post_requester: PostRequester = _request_pinned_post,
    ) -> None:
        self._resolver = resolver
        self._requester = requester
        self._post_requester = post_requester

    def validate_public_destination(self, host: str, port: int) -> str:
        """Validate a third-party destination without routing it (public addresses only)."""
        validate = getattr(self._resolver, "validate_public", None)
        if validate is not None:
            return validate(host, port)
        return self._resolver(host, port, False)

    def _resolve_addresses(self, host: str, port: int, allow_private: bool) -> tuple[str, ...]:
        if self._resolver is resolve_host:
            return resolve_host_all(host, port, allow_private)
        resolve_all = getattr(self._resolver, "resolve_all", None)
        resolved = resolve_all(host, port, allow_private) if resolve_all is not None else self._resolver(host, port, allow_private)
        if isinstance(resolved, str):
            return (resolved,)
        addresses = tuple(resolved)
        if not addresses:
            raise FetchError("DNS returned no addresses")
        return addresses

    def _send_with_fallback(
        self,
        pinned_ips: tuple[str, ...],
        sender: Callable[[str, float], HTTPResponse],
        max_bytes: int,
        timeout: float,
    ) -> HTTPResponse:
        # Only connect-phase failures (nothing was written to the wire) are retried on the next
        # pinned address — a POST that already went out must never be sent twice. The whole
        # fallback chain shares one `timeout` budget: each attempt gets whatever time is left.
        deadline = time.monotonic() + timeout
        last_error: Exception | None = None
        for pinned_ip in pinned_ips:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            try:
                response = sender(pinned_ip, min(timeout, remaining))
            except (UnsafeURL, _ResponsePolicyError):
                raise
            except ConnectError as exc:
                last_error = exc
                continue
            except (FetchError, OSError, TimeoutError) as exc:
                # The request may already have been written (e.g. a read timeout after a POST was
                # sent): fail instead of resending it to another address.
                if isinstance(exc, FetchError):
                    raise
                raise FetchError("upstream request failed") from exc
            if len(response.body) > max_bytes:
                raise _ResponsePolicyError("response exceeds the configured size limit")
            if response.headers.get("content-encoding", "identity").casefold() not in {"", "identity"}:
                raise _ResponsePolicyError("compressed responses are not accepted")
            return response
        if isinstance(last_error, FetchError):
            raise last_error
        raise FetchError("upstream request failed") from last_error

    def get(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        max_bytes: int = MAX_RESPONSE_BYTES,
        max_redirects: int = MAX_REDIRECTS,
        same_origin: str | None = None,
        allow_private_origin: bool = False,
    ) -> HTTPResponse:
        initial_url = _validate_url(url)
        current_url = initial_url
        allowed_origin = _origin(same_origin) if same_origin else None
        initial_origin = _origin(initial_url)
        if allowed_origin is not None and initial_origin != allowed_origin:
            raise UnsafeURL("request is outside the configured service origin")
        current_headers = dict(headers or {})

        for redirect_count in range(max_redirects + 1):
            current_url = _validate_url(current_url)
            scheme, host, port = _origin(current_url)
            if allowed_origin is not None and _origin(current_url) != allowed_origin:
                raise UnsafeURL("redirect is outside the configured service origin")
            pinned_ips = self._resolve_addresses(host, port, allow_private_origin and allowed_origin is not None)
            response = self._send_with_fallback(
                pinned_ips,
                lambda pinned_ip, attempt_timeout: self._requester(
                    current_url, pinned_ip, port, current_headers, attempt_timeout, max_bytes
                ),
                max_bytes,
                timeout,
            )
            if response.status not in {301, 302, 303, 307, 308}:
                return response
            location = response.headers.get("location")
            if not location:
                raise FetchError("redirect has no destination")
            next_url = _validate_url(urljoin(current_url, location))
            next_origin = _origin(next_url)
            if initial_origin[0] == "https" and next_origin[0] != "https":
                raise UnsafeURL("HTTPS redirects may not downgrade to HTTP")
            if allowed_origin is not None and next_origin != allowed_origin:
                raise UnsafeURL("redirect is outside the configured service origin")
            if redirect_count >= max_redirects:
                raise FetchError("too many redirects")
            if next_origin != _origin(current_url):
                # Never carry credentials or caller headers across origins.
                current_headers = {}
            current_url = next_url
        raise FetchError("too many redirects")

    def post(
        self,
        url: str,
        body: bytes,
        *,
        headers: dict[str, str] | None = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        max_bytes: int = MAX_RESPONSE_BYTES,
        same_origin: str,
        allow_private_origin: bool = False,
    ) -> HTTPResponse:
        if not isinstance(body, bytes):
            raise UnsafeURL("request body must be bytes")
        initial_url = _validate_url(url)
        allowed_origin = _origin(same_origin)
        if _origin(initial_url) != allowed_origin:
            raise UnsafeURL("request is outside the configured service origin")
        _, host, port = _origin(initial_url)
        pinned_ips = self._resolve_addresses(host, port, allow_private_origin)
        request_headers = dict(headers or {})
        return self._send_with_fallback(
            pinned_ips,
            lambda pinned_ip, attempt_timeout: self._post_requester(
                initial_url,
                pinned_ip,
                port,
                request_headers,
                attempt_timeout,
                max_bytes,
                body,
            ),
            max_bytes,
            timeout,
        )


class EgressRelayResolver:
    """Route only allowlisted HTTPS destinations through the private egress relay.

    The sidecar has no direct route to the Internet or to Miniflux. Each allowlisted
    (host, 443) pair is pinned to the relay's private address; TLS still validates the
    original hostname end-to-end, and the relay forwards by SNI only for the same
    allowlist. Any other host, any IP literal, any other port, and therefore any redirect
    to such a destination, fails closed before a connection is opened.
    """

    def __init__(self, relay_host: str, allowed_hosts: frozenset[str], *, resolver: Resolver = resolve_host) -> None:
        if not relay_host or not allowed_hosts:
            raise ValueError("egress relay host and allowlist are required")
        normalized = set()
        for host in allowed_hosts:
            candidate = host.strip().casefold().rstrip(".")
            try:
                ipaddress.ip_address(candidate)
            except ValueError:
                pass
            else:
                raise ValueError("egress allowlist must contain hostnames, not IP literals")
            if not candidate or "/" in candidate or ":" in candidate:
                raise ValueError("egress allowlist entries must be bare hostnames")
            normalized.add(candidate)
        self.relay_host = relay_host
        self.allowed_hosts = frozenset(normalized)
        self._resolver = resolver

    def validate_public(self, host: str, port: int) -> str:
        """SSRF check for a destination the sidecar never contacts itself (e.g. the publisher that
        WallHop will fetch): public DNS, every answer must be a global address."""
        return self._resolver(host, port, False)

    def resolve_all(self, host: str, port: int, allow_private: bool = False) -> tuple[str, ...]:
        del allow_private
        candidate = (host or "").casefold().rstrip(".")
        if port != 443 or candidate not in self.allowed_hosts:
            raise UnsafeURL("destination is outside the egress allowlist")
        # The relay is a private service on an internal network; nothing else may be private.
        if self._resolver is resolve_host:
            return resolve_host_all(self.relay_host, 443, True)
        resolved = self._resolver(self.relay_host, 443, True)
        return (resolved,) if isinstance(resolved, str) else tuple(resolved)

    def __call__(self, host: str, port: int, allow_private: bool = False) -> str:
        return self.resolve_all(host, port, allow_private)[0]
