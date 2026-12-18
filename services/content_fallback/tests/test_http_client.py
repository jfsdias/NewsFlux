from __future__ import annotations

import ipaddress
import socket
import unittest
from unittest.mock import patch

from services.content_fallback.http_client import (
    ConnectError,
    FetchError,
    HTTPResponse,
    PinnedHTTPClient,
    UnsafeURL,
    _send_pinned_request,
    resolve_host,
    resolve_host_all,
)


def address_info(address: str, port: int):
    parsed = ipaddress.ip_address(address)
    family = socket.AF_INET if parsed.version == 4 else socket.AF_INET6
    sockaddr = (address, port) if parsed.version == 4 else (address, port, 0, 0)
    return family, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", sockaddr


class ResolveHostTests(unittest.TestCase):
    def test_public_ipv4_is_accepted_and_returned_for_pinning(self) -> None:
        answer = address_info("93.184.216.34", 443)
        with patch("socket.getaddrinfo", return_value=[answer]) as getaddrinfo:
            result = resolve_host("public.example", 443)

        self.assertEqual(result, "93.184.216.34")
        getaddrinfo.assert_called_once_with("public.example", 443, type=socket.SOCK_STREAM)

    def test_private_ipv4_loopback_link_local_and_cloud_metadata_are_blocked(self) -> None:
        addresses = {
            "private": "10.20.30.40",
            "loopback": "127.0.0.1",
            "link-local": "169.254.12.34",
            "cloud metadata": "169.254.169.254",
        }
        for label, address in addresses.items():
            with self.subTest(label=label), patch(
                "socket.getaddrinfo", return_value=[address_info(address, 443)]
            ):
                with self.assertRaises(UnsafeURL):
                    resolve_host("probe.example", 443)

    def test_public_ipv6_is_accepted(self) -> None:
        answer = address_info("2606:4700:4700::1111", 443)
        with patch("socket.getaddrinfo", return_value=[answer]):
            self.assertEqual(resolve_host("public.example", 443), "2606:4700:4700::1111")

    def test_ipv6_ula_and_loopback_are_blocked(self) -> None:
        for address in ("fd00::1", "::1"):
            with self.subTest(address=address), patch(
                "socket.getaddrinfo", return_value=[address_info(address, 443)]
            ):
                with self.assertRaises(UnsafeURL):
                    resolve_host("probe.example", 443)

    def test_ipv4_mapped_ipv6_uses_the_mapped_ipv4_classification(self) -> None:
        public_mapped = address_info("::ffff:93.184.216.34", 443)
        private_mapped = address_info("::ffff:10.20.30.40", 443)
        with patch("socket.getaddrinfo", return_value=[public_mapped]):
            self.assertEqual(resolve_host("public.example", 443), "::ffff:93.184.216.34")
        with patch("socket.getaddrinfo", return_value=[private_mapped]):
            with self.assertRaises(UnsafeURL):
                resolve_host("probe.example", 443)

    def test_mixed_public_and_private_dns_answers_are_rejected(self) -> None:
        answers = [
            address_info("2606:4700:4700::1111", 443),
            address_info("10.20.30.40", 443),
        ]
        with patch("socket.getaddrinfo", return_value=answers):
            with self.assertRaises(UnsafeURL):
                resolve_host("mixed.example", 443)

    def test_resolve_host_all_returns_all_validated_addresses_in_order(self) -> None:
        answers = [
            address_info("2606:4700:4700::1111", 443),
            address_info("1.1.1.1", 443),
            address_info("1.1.1.1", 443),
        ]
        with patch("socket.getaddrinfo", return_value=answers):
            self.assertEqual(
                resolve_host_all("dualstack.example", 443),
                ("2606:4700:4700::1111", "1.1.1.1"),
            )

    def test_invalid_address_and_dns_errors_fail_with_controlled_errors(self) -> None:
        invalid_answer = (
            socket.AF_INET,
            socket.SOCK_STREAM,
            socket.IPPROTO_TCP,
            "",
            ("not-an-ip", 443),
        )
        with patch("socket.getaddrinfo", return_value=[invalid_answer]):
            with self.assertRaises(UnsafeURL):
                resolve_host("invalid.example", 443)

        with patch("socket.getaddrinfo", side_effect=socket.gaierror("no answer")):
            with self.assertRaises(FetchError):
                resolve_host("missing.example", 443)

        with patch("socket.getaddrinfo", return_value=[]):
            with self.assertRaises(FetchError):
                resolve_host("empty.example", 443)


class PinnedHTTPClientTests(unittest.TestCase):
    def test_private_post_pins_the_configured_origin_and_never_follows_redirects(self) -> None:
        requests = []

        def resolver(host, port, allow_private):
            self.assertEqual((host, port, allow_private), ("content-fallback", 8790, True))
            return "10.0.0.8"

        def post_requester(url, pinned_ip, port, headers, timeout, max_bytes, body):
            requests.append((url, pinned_ip, port, headers, timeout, max_bytes, body))
            return HTTPResponse(200, {"content-type": "application/json"}, b"{}", url)

        client = PinnedHTTPClient(resolver=resolver, post_requester=post_requester)
        response = client.post(
            "http://content-fallback:8790/v1/entries/42/recover",
            b"",
            headers={"Authorization": "Bearer internal-only"},
            same_origin="http://content-fallback:8790",
            allow_private_origin=True,
        )
        self.assertEqual(response.body, b"{}")
        self.assertEqual(requests[0][1], "10.0.0.8")
        self.assertEqual(requests[0][-1], b"")
        self.assertEqual(requests[0][3]["Authorization"], "Bearer internal-only")

    def test_private_post_rejects_another_origin_before_network_access(self) -> None:
        calls = []
        client = PinnedHTTPClient(
            resolver=lambda *_args: "10.0.0.8",
            post_requester=lambda *args: calls.append(args),
        )
        with self.assertRaises(UnsafeURL):
            client.post(
                "http://attacker.example/v1/entries/42/recover",
                b"",
                same_origin="http://content-fallback:8790",
                allow_private_origin=True,
            )
        self.assertEqual(calls, [])

    def test_http_client_uses_default_dns_resolver_with_mocked_transport(self) -> None:
        requests: list[tuple[str, str]] = []
        answer = address_info("93.184.216.34", 443)

        def requester(url, pinned_ip, _port, _headers, _timeout, _max_bytes):
            requests.append((url, pinned_ip))
            return HTTPResponse(200, {"content-type": "text/html"}, b"ok", url)

        with patch("socket.getaddrinfo", return_value=[answer]) as getaddrinfo:
            client = PinnedHTTPClient(requester=requester)
            result = client.get("https://wallhop.io/raw/encoded")

        self.assertEqual(result.body, b"ok")
        self.assertEqual(requests, [("https://wallhop.io/raw/encoded", "93.184.216.34")])
        getaddrinfo.assert_called_once_with("wallhop.io", 443, type=socket.SOCK_STREAM)

    def test_raw_wallhop_url_query_and_percent_escapes_reach_http_request_unchanged(self) -> None:
        request_targets: list[tuple[str, str]] = []

        class FakeSocket:
            def settimeout(self, _timeout):
                pass

            def dup(self):
                return self

            def shutdown(self, _how):
                pass

            def close(self):
                pass

        class FakeResponse:
            status = 200
            _body = b"ok"

            def read(self, limit):
                # Like a real response: the body once, then end of stream.
                chunk, self._body = self._body[:limit], self._body[limit:]
                return chunk

            def close(self):
                pass

            def getheaders(self):
                return [("content-type", "text/plain")]

        class FakeConnection:
            def __init__(self, _host, *, port, timeout):
                self.port = port
                self.timeout = timeout
                self.sock = None

            def request(self, method, target, *, headers):
                request_targets.append((method, target))

            def getresponse(self):
                return FakeResponse()

            def close(self):
                pass

        class FakeSSLContext:
            def wrap_socket(self, sock, *, server_hostname):
                self.server_hostname = server_hostname
                return sock

        source = "https://example.com/a%2Fb?next=%3Fpage%3D2&label=a%26b"
        url = "https://wallhop.io/raw/" + source
        with (
            patch("socket.getaddrinfo", return_value=[address_info("93.184.216.34", 443)]),
            patch("socket.create_connection", return_value=FakeSocket()),
            patch("ssl.create_default_context", return_value=FakeSSLContext()),
            patch("http.client.HTTPSConnection", FakeConnection),
        ):
            response = PinnedHTTPClient().get(url, max_redirects=0)

        self.assertEqual(response.body, b"ok")
        self.assertEqual(
            request_targets,
            [("GET", "/raw/https://example.com/a%2Fb?next=%3Fpage%3D2&label=a%26b")],
        )

    def test_default_dns_resolver_repins_each_redirect_with_mocked_transport(self) -> None:
        requests: list[tuple[str, str]] = []
        responses = [
            HTTPResponse(302, {"location": "https://cdn.example.test/article"}, b"", ""),
            HTTPResponse(200, {"content-type": "text/html"}, b"ok", ""),
        ]
        answers = [
            [address_info("93.184.216.34", 443)],
            [address_info("1.1.1.1", 443)],
        ]

        def requester(url, pinned_ip, _port, _headers, _timeout, _max_bytes):
            requests.append((url, pinned_ip))
            return responses.pop(0)

        with patch("socket.getaddrinfo", side_effect=answers) as getaddrinfo:
            client = PinnedHTTPClient(requester=requester)
            result = client.get("https://wallhop.io/raw/encoded", max_redirects=1)

        self.assertEqual(result.body, b"ok")
        self.assertEqual(
            requests,
            [
                ("https://wallhop.io/raw/encoded", "93.184.216.34"),
                ("https://cdn.example.test/article", "1.1.1.1"),
            ],
        )
        self.assertEqual(getaddrinfo.call_count, 2)

    def test_each_redirect_is_resolved_and_pinned(self) -> None:
        calls: list[tuple[str, str]] = []
        responses = [
            HTTPResponse(302, {"location": "https://cdn.example.test/article"}, b"", ""),
            HTTPResponse(200, {"content-type": "text/html"}, b"ok", ""),
        ]

        def resolver(host: str, _port: int, _allow_private: bool) -> str:
            return {"wallhop.io": "203.0.113.10", "cdn.example.test": "203.0.113.11"}[host]

        def requester(url, ip, _port, _headers, _timeout, _max_bytes):
            calls.append((url, ip))
            return responses.pop(0)

        client = PinnedHTTPClient(resolver=resolver, requester=requester)
        result = client.get("https://wallhop.io/raw/encoded", max_redirects=1)
        self.assertEqual(result.body, b"ok")
        self.assertEqual(calls[0][1], "203.0.113.10")
        self.assertEqual(calls[1][1], "203.0.113.11")

    def test_private_redirect_is_rejected_before_request(self) -> None:
        requested: list[str] = []

        def requester(url, _ip, _port, _headers, _timeout, _max_bytes):
            requested.append(url)
            return HTTPResponse(302, {"location": "http://10.20.30.40/admin"}, b"", url)

        answers = [[address_info("93.184.216.34", 443)], [address_info("10.20.30.40", 80)]]
        with patch("socket.getaddrinfo", side_effect=answers):
            client = PinnedHTTPClient(requester=requester)
            with self.assertRaises(UnsafeURL):
                client.get("https://wallhop.io/raw/encoded")
        self.assertEqual(len(requested), 1)

    def test_private_miniflux_origin_requires_the_trusted_same_origin_path(self) -> None:
        requests: list[tuple[str, str]] = []
        url = "http://miniflux:8080/v1/entries/42"
        origin = "http://miniflux:8080"
        answer = address_info("10.0.0.4", 8080)

        def requester(request_url, pinned_ip, _port, _headers, _timeout, _max_bytes):
            requests.append((request_url, pinned_ip))
            return HTTPResponse(200, {"content-type": "application/json"}, b"{}", request_url)

        with patch("socket.getaddrinfo", return_value=[answer]):
            client = PinnedHTTPClient(requester=requester)
            with self.assertRaises(UnsafeURL):
                client.get(url, same_origin=origin)
            with self.assertRaises(UnsafeURL):
                client.get(url, allow_private_origin=True)
            result = client.get(url, same_origin=origin, allow_private_origin=True)

        self.assertEqual(result.body, b"{}")
        self.assertEqual(requests, [(url, "10.0.0.4")])

    def test_miniflux_service_redirect_must_stay_on_configured_origin(self) -> None:
        calls: list[str] = []

        def requester(url, _ip, _port, _headers, _timeout, _max_bytes):
            calls.append(url)
            return HTTPResponse(302, {"location": "http://127.0.0.1/private"}, b"", url)

        client = PinnedHTTPClient(
            resolver=lambda *_args: "10.0.0.4",
            requester=requester,
        )
        with self.assertRaises(UnsafeURL):
            client.get(
                "http://miniflux:8080/v1/entries/42",
                headers={"X-Auth-Token": "token"},
                max_redirects=0,
                same_origin="http://miniflux:8080",
                allow_private_origin=True,
            )
        self.assertEqual(len(calls), 1)

    def test_response_size_is_checked_even_for_injected_transport(self) -> None:
        client = PinnedHTTPClient(
            resolver=lambda *_args: "203.0.113.10",
            requester=lambda url, *_args: HTTPResponse(200, {}, b"12345", url),
        )
        with self.assertRaisesRegex(Exception, "size limit"):
            client.get("https://wallhop.io/raw/x", max_bytes=4)

    def test_dual_stack_fallback_connects_to_second_validated_ip(self) -> None:
        attempted_ips: list[str] = []
        answers = [
            address_info("2606:4700:4700::1111", 443),
            address_info("93.184.216.34", 443),
        ]

        class FakeSocket:
            def settimeout(self, _timeout):
                pass

            def dup(self):
                return self

            def shutdown(self, _how):
                pass

            def close(self):
                pass

        class FakeResponse:
            status = 200
            _body = b"ok-v4"

            def read(self, limit):
                # Like a real response: the body once, then end of stream.
                chunk, self._body = self._body[:limit], self._body[limit:]
                return chunk

            def close(self):
                pass

            def getheaders(self):
                return [("content-type", "text/plain")]

        class FakeConnection:
            def __init__(self, _host, *, port, timeout):
                self.port = port
                self.timeout = timeout
                self.sock = None

            def request(self, _method, _target, *, headers):
                del headers

            def getresponse(self):
                return FakeResponse()

            def close(self):
                pass

        class FakeSSLContext:
            def wrap_socket(self, sock, *, server_hostname):
                del server_hostname
                return sock

        def create_connection(addr, timeout=None):
            del timeout
            attempted_ips.append(addr[0])
            if addr[0] == "2606:4700:4700::1111":
                raise OSError("network unreachable")
            return FakeSocket()

        with (
            patch("socket.getaddrinfo", return_value=answers),
            patch("socket.create_connection", side_effect=create_connection),
            patch("ssl.create_default_context", return_value=FakeSSLContext()),
            patch("http.client.HTTPSConnection", FakeConnection),
        ):
            response = PinnedHTTPClient().get("https://dualstack.example/article", max_redirects=0)

        self.assertEqual(response.body, b"ok-v4")
        self.assertEqual(attempted_ips, ["2606:4700:4700::1111", "93.184.216.34"])

    def test_post_falls_back_to_second_validated_ip_and_does_not_retry_policy_errors(self) -> None:
        attempted: list[str] = []
        answers = [
            address_info("2606:4700:4700::1111", 8790),
            address_info("93.184.216.34", 8790),
        ]

        def post_requester(url, pinned_ip, _port, _headers, _timeout, _max_bytes, body):
            attempted.append(pinned_ip)
            if pinned_ip == "2606:4700:4700::1111":
                # What the real transport raises when the pinned address cannot be reached before
                # the request is written: safe to retry on the next IP.
                raise ConnectError("could not connect to the pinned address")
            return HTTPResponse(200, {"content-type": "application/json"}, body, url)

        with patch("socket.getaddrinfo", return_value=answers):
            response = PinnedHTTPClient(post_requester=post_requester).post(
                "https://relay.example:8790/v1/recover",
                b"{}",
                same_origin="https://relay.example:8790",
            )

        self.assertEqual(response.body, b"{}")
        self.assertEqual(attempted, ["2606:4700:4700::1111", "93.184.216.34"])

        # Oversized responses fail immediately on the first IP instead of retrying the second.
        policy_attempts: list[str] = []
        with patch("socket.getaddrinfo", return_value=answers):
            client = PinnedHTTPClient(
                requester=lambda url, ip, *_args: (
                    policy_attempts.append(ip) or HTTPResponse(200, {}, b"12345", url)
                ),
            )
            with self.assertRaisesRegex(FetchError, "size limit"):
                client.get("https://dualstack.example/x", max_bytes=4, max_redirects=0)
        self.assertEqual(policy_attempts, ["2606:4700:4700::1111"])

    def test_https_redirect_cannot_downgrade_to_http(self) -> None:
        client = PinnedHTTPClient(
            resolver=lambda *_args: "203.0.113.10",
            requester=lambda url, *_args: HTTPResponse(302, {"location": "http://wallhop.io/x"}, b"", url),
        )
        with self.assertRaisesRegex(UnsafeURL, "downgrade"):
            client.get("https://wallhop.io/raw/x")

    def test_post_failure_after_the_request_was_written_is_never_retried(self) -> None:
        # A read timeout after the POST body was sent surfaces as a plain FetchError: resending
        # it to another pinned IP could run the side effect twice, so it must fail immediately.
        attempted: list[str] = []
        answers = [
            address_info("2606:4700:4700::1111", 8790),
            address_info("93.184.216.34", 8790),
        ]

        def post_requester(url, pinned_ip, _port, _headers, _timeout, _max_bytes, body):
            attempted.append(pinned_ip)
            raise FetchError("upstream request failed")

        with patch("socket.getaddrinfo", return_value=answers):
            client = PinnedHTTPClient(post_requester=post_requester)
            with self.assertRaisesRegex(FetchError, "upstream request failed"):
                client.post(
                    "https://relay.example:8790/v1/recover",
                    b"{}",
                    same_origin="https://relay.example:8790",
                )
        self.assertEqual(attempted, ["2606:4700:4700::1111"])

    def test_raw_oserror_from_the_transport_is_not_retried_either(self) -> None:
        attempted: list[str] = []
        answers = [
            address_info("93.184.216.34", 443),
            address_info("1.1.1.1", 443),
        ]

        def requester(url, pinned_ip, _port, _headers, _timeout, _max_bytes):
            attempted.append(pinned_ip)
            raise OSError("timed out while reading the response")

        with patch("socket.getaddrinfo", return_value=answers):
            client = PinnedHTTPClient(requester=requester)
            with self.assertRaisesRegex(FetchError, "upstream request failed"):
                client.get("https://dualstack.example/x", max_redirects=0)
        self.assertEqual(attempted, ["93.184.216.34"])

    def test_connect_failures_on_every_ip_raise_the_connect_error(self) -> None:
        answers = [
            address_info("93.184.216.34", 443),
            address_info("1.1.1.1", 443),
        ]
        with (
            patch("socket.getaddrinfo", return_value=answers),
            patch("socket.create_connection", side_effect=OSError("network unreachable")),
        ):
            client = PinnedHTTPClient()
            with self.assertRaises(ConnectError):
                client.get("https://dualstack.example/x", max_redirects=0, timeout=1)

    def test_fallback_shares_one_time_budget_across_attempts(self) -> None:
        # timeout=10 on a fake clock: the first attempt gets the full 10s, the second whatever is
        # left (4s), and the third IP is never tried once the budget is spent.
        attempts: list[tuple[str, float]] = []
        answers = [
            address_info("93.184.216.34", 443),
            address_info("1.1.1.1", 443),
            address_info("8.8.8.8", 443),
        ]

        def requester(url, pinned_ip, _port, _headers, attempt_timeout, _max_bytes):
            attempts.append((pinned_ip, attempt_timeout))
            raise ConnectError("could not connect to the pinned address")

        with (
            patch("socket.getaddrinfo", return_value=answers),
            patch("time.monotonic", side_effect=[0, 0, 6, 10]),
        ):
            client = PinnedHTTPClient(requester=requester)
            with self.assertRaises(ConnectError):
                client.get("https://dualstack.example/x", max_redirects=0, timeout=10)

        self.assertEqual(
            attempts,
            [("93.184.216.34", 10), ("1.1.1.1", 4)],
        )


    # --- Real sockets: one deadline for the whole exchange, over HTTP and HTTPS --------------------

    @classmethod
    def _tls_material(cls):
        """A throwaway self-signed certificate for 127.0.0.1 (None when openssl is unavailable)."""
        if hasattr(cls, "_tls_dir"):
            return cls._tls_dir
        import shutil
        import subprocess
        import tempfile

        cls._tls_dir = None
        if shutil.which("openssl"):
            directory = tempfile.mkdtemp(prefix="nf-fallback-tls-")
            result = subprocess.run(
                ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                 "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
                 "-keyout", f"{directory}/key.pem", "-out", f"{directory}/cert.pem"],
                capture_output=True, check=False,
            )
            if result.returncode == 0:
                cls._tls_dir = directory
        return cls._tls_dir

    def _serve_once(self, script, *, tls: bool = False):
        """Run `script(conn)` for one local connection; record when the client hung up."""
        import ssl
        import threading
        import time as real_time

        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        seen: dict[str, float] = {}
        server_context = None
        if tls:
            server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            directory = self._tls_material()
            server_context.load_cert_chain(f"{directory}/cert.pem", f"{directory}/key.pem")

        def serve() -> None:
            raw, _ = listener.accept()
            raw.settimeout(3)
            try:
                conn = server_context.wrap_socket(raw, server_side=True) if server_context else raw
            except OSError:
                raw.close()
                seen["closed"] = real_time.monotonic()
                return
            with conn:
                try:
                    request = b""
                    while not request.endswith(b"\r\n\r\n{}"):  # the whole POST, or closing resets it
                        chunk = conn.recv(65_536)
                        if not chunk:
                            seen["closed"] = real_time.monotonic()
                            return
                        request += chunk
                    script(conn)
                    if conn.recv(1) == b"":
                        seen["closed"] = real_time.monotonic()
                except OSError:
                    seen["closed"] = real_time.monotonic()

        server = threading.Thread(target=serve, daemon=True)
        server.start()
        return listener, listener.getsockname()[1], server, seen

    def _post(self, port: int, timeout: float, *, tls: bool = False):
        import ssl

        scheme = "https" if tls else "http"
        if not tls:
            return _send_pinned_request(
                "POST", f"{scheme}://127.0.0.1:{port}/x", "127.0.0.1", port, {}, timeout, 1024, body=b"{}"
            )
        trusted = ssl.create_default_context(cafile=f"{self._tls_material()}/cert.pem")
        with patch("ssl.create_default_context", return_value=trusted):
            return _send_pinned_request(
                "POST", f"{scheme}://127.0.0.1:{port}/x", "127.0.0.1", port, {}, timeout, 1024, body=b"{}"
            )

    def _modes(self):
        return (False, True) if self._tls_material() else (False,)

    def test_real_responses_with_length_or_chunked_body_still_succeed(self) -> None:
        cases = (
            (b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nzzzzzz", b"zzzzzz"),
            (
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n"
                b"2\r\nok\r\n0\r\n\r\n",
                b"ok",
            ),
            (b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nok", b"ok"),
        )
        for tls in self._modes():
            for raw, expected in cases:
                with self.subTest(tls=tls, expected=expected):
                    def script(conn, raw=raw):
                        conn.sendall(raw)
                        if b"Content-Length" not in raw and b"chunked" not in raw:
                            if hasattr(conn, "unwrap"):
                                conn.unwrap()
                            else:
                                conn.shutdown(socket.SHUT_WR)

                    listener, port, server, _ = self._serve_once(script, tls=tls)
                    try:
                        response = self._post(port, 2.0, tls=tls)
                    finally:
                        server.join(timeout=3)
                        listener.close()
                    self.assertEqual((response.status, response.body), (200, expected))

    @staticmethod
    def _open_descriptors() -> int:
        import os

        return len(os.listdir("/proc/self/fd" if os.path.isdir("/proc/self/fd") else "/dev/fd"))

    def _assert_refused_within_budget(self, script, *, tls: bool, budget: float = 0.3) -> None:
        import time as real_time

        before = self._open_descriptors()
        listener, port, server, seen = self._serve_once(script, tls=tls)
        started = real_time.monotonic()
        held = None
        try:
            try:
                self._post(port, budget, tls=tls)
            except FetchError as exc:  # keep the traceback alive, unlike assertRaises
                held = exc
            elapsed = real_time.monotonic() - started
            server.join(timeout=3)
        finally:
            listener.close()
        self.assertIsNotNone(held, "a late exchange must fail")
        self.assertIsNotNone(held.__traceback__)
        self.assertNotIsInstance(held, ConnectError)  # sent: never retried elsewhere
        self.assertLess(elapsed, budget + 0.2)
        self.assertIn("closed", seen)
        # With the exception and its frames still alive, no client descriptor is left open.
        self.assertLessEqual(self._open_descriptors(), before)
        del held

    def test_a_trickled_body_is_cut_at_the_budget(self) -> None:
        import time as real_time

        def script(conn):
            conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\nConnection: close\r\n\r\n")
            for byte in b"0123456789":
                real_time.sleep(0.1)
                conn.sendall(bytes([byte]))

        for tls in self._modes():
            with self.subTest(tls=tls):
                self._assert_refused_within_budget(script, tls=tls)

    def test_trickled_headers_are_cut_at_the_budget(self) -> None:
        import time as real_time

        def script(conn):
            for line in (b"HTTP/1.1 200 OK\r\n", b"X-A: 1\r\n", b"X-B: 2\r\n", b"X-C: 3\r\n", b"X-D: 4\r\n", b"\r\n"):
                real_time.sleep(0.1)
                conn.sendall(line)

        for tls in self._modes():
            with self.subTest(tls=tls):
                self._assert_refused_within_budget(script, tls=tls)

    def test_a_stalled_tls_handshake_is_cut_at_the_budget_as_a_connect_failure(self) -> None:
        import threading
        import time as real_time

        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        port = listener.getsockname()[1]
        release = threading.Event()

        def serve() -> None:  # accepts TCP but never answers the TLS ClientHello
            conn, _ = listener.accept()
            with conn:
                release.wait(3)

        server = threading.Thread(target=serve, daemon=True)
        server.start()
        started = real_time.monotonic()
        try:
            with self.assertRaises(ConnectError):  # nothing was sent: may be retried elsewhere
                _send_pinned_request(
                    "GET", f"https://127.0.0.1:{port}/x", "127.0.0.1", port, {}, 0.3, 1024
                )
            elapsed = real_time.monotonic() - started
        finally:
            release.set()
            server.join(timeout=3)
            listener.close()
        self.assertLess(elapsed, 0.3 + 0.2)

if __name__ == "__main__":
    unittest.main()
