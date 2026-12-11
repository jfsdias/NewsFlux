from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from services.article_intel_auth.auth import AuthenticatedPrincipal, MinifluxAuthService
from services.article_intel_auth.config import AuthSettings
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.content_fallback.http_client import HTTPResponse, PinnedHTTPClient
from services.discover_headlines import server as discover_server
from services.discover_headlines.provider import UpstreamUnavailable
from services.discover_headlines.server import ServerSettings, make_handler, parse_query, InvalidQuery
from services.discover_headlines.service import HeadlineCache

ORIGIN = "https://newsflux.example"
BASE = "https://miniflux.example"


def headline(title, host="example-news.test"):
    return {"id": title, "title": title, "source_name": "Example Daily", "source_url": f"https://{host}",
            "source_host": host, "link": f"https://news.google.com/rss/articles/{title}",
            "published_at": "2026-12-11T02:00:00Z", "topic": "TOP", "region": "WORLD", "lang": "en-US"}


class FakeAuth:
    def __init__(self) -> None:
        self.origin_policy = OriginPolicy([ORIGIN])
        self.calls = 0

    def authenticate(self, *, api_key, claimed_miniflux_base_url, request_origin, request_is_secure, **_):
        self.calls += 1
        if request_is_secure is not True:
            raise AuthError("https_required", 400)
        self.origin_policy.validate_origin(request_origin)
        if claimed_miniflux_base_url != BASE:
            raise AuthError("miniflux_origin_not_authorized", 403)
        if api_key != "key-user-1":
            raise AuthError("unauthenticated", 401)
        return AuthenticatedPrincipal(miniflux_base_url=BASE, user_id=1, username="u", is_admin=False)


class FakeProvider:
    name = "fake"

    def __init__(self):
        self.calls = []
        self.error = None

    def fetch(self, edition, topic, *, region):
        self.calls.append((edition.code, topic, region))
        if self.error:
            raise self.error
        return [headline(f"{edition.code}-{topic}"), headline(f"{edition.code}-br", host="jornal-exemplo.com.br")]


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.start(FakeAuth())

    def start(self, auth):
        self.auth = auth
        self.provider = FakeProvider()
        handler = make_handler(auth=auth, settings=ServerSettings(trusted_proxy_ips=frozenset({"127.0.0.1"})),
                               cache=HeadlineCache(self.provider))
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def request(self, path, key="key-user-1", headers=None, method="GET"):
        all_headers = {"Origin": ORIGIN, "X-Forwarded-Proto": "https", "X-NewsFlux-Miniflux-Server": BASE,
                       **({"X-Miniflux-API-Key": key} if key else {}), **(headers or {})}
        all_headers = {k: v for k, v in all_headers.items() if v is not None}
        request = urllib.request.Request(self.base + path, method=method, headers=all_headers,
                                         data=b"{}" if method == "POST" else None)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read()), response.headers
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read()), error.headers

    def test_healthz_is_public_and_stateless(self):
        status, body, _ = self.request("/healthz", key=None)
        self.assertEqual((status, body), (200, {"status": "ok", "provider": "google_news", "persistent_state": False}))

    def test_brazil_headlines(self):
        status, body, headers = self.request("/v1/headlines?region=BR&topic=TECHNOLOGY")
        self.assertEqual(status, 200, body)
        self.assertEqual(self.provider.calls, [("BR", "TECHNOLOGY", "BR")])
        self.assertEqual(len(body["items"]), 2)
        self.assertEqual(set(body), {"items", "fetched_at", "stale"})
        self.assertFalse(body["stale"])
        self.assertEqual(headers["cache-control"], "no-store")
        self.assertEqual(headers["access-control-allow-origin"], ORIGIN)

    def test_world_merges_editions_and_drops_br_hosts(self):
        status, body, _ = self.request("/v1/headlines?region=WORLD&topic=TOP&editions=US,PT")
        self.assertEqual(status, 200, body)
        self.assertEqual([c[0] for c in self.provider.calls], ["US", "PT"])
        self.assertEqual(sorted(i["title"] for i in body["items"]), ["PT-TOP", "US-TOP"])
        status, body, _ = self.request("/v1/headlines?region=WORLD&topic=WORLD")
        self.assertEqual(self.provider.calls[-1], ("US", "WORLD", "WORLD"), "US is the default World edition")

    def test_headlines_require_a_valid_miniflux_key_before_any_upstream_call(self):
        for key in (None, "wrong"):
            with self.subTest(key=key):
                status, body, _ = self.request("/v1/headlines?region=BR&topic=TOP", key=key)
                self.assertEqual((status, body), (401, {"error": "unauthenticated"}))
        status, body, _ = self.request("/v1/headlines?region=XX&topic=TOP", key=None)
        self.assertEqual(status, 401, "auth is checked before the query")
        self.assertEqual(self.provider.calls, [])

    def test_origin_server_and_https_are_enforced(self):
        cases = [
            ({"Origin": "https://evil.example"}, 403, "request_origin_not_allowed"),
            ({"X-NewsFlux-Miniflux-Server": "https://other.example"}, 403, "miniflux_origin_not_authorized"),
            ({"X-Forwarded-Proto": "http"}, 400, "https_required"),
        ]
        for headers, code, error in cases:
            with self.subTest(error):
                status, body, _ = self.request("/v1/headlines?region=BR&topic=TOP", headers=headers)
                self.assertEqual((status, body["error"]), (code, error))
        self.assertEqual(self.provider.calls, [])
        # Same-origin GETs carry no Origin header; that is allowed, like the other sidecars.
        status, _, _ = self.request("/v1/headlines?region=BR&topic=TOP", headers={"Origin": None})
        self.assertEqual(status, 200)

    def test_query_is_validated_against_the_enums(self):
        bad = {
            "region=BR&topic=WORLD": "invalid_topic",
            "region=WORLD&topic=NATION": "invalid_topic",
            "region=BR&topic=top": "invalid_topic",
            "region=US&topic=TOP": "invalid_region",
            "topic=TOP": "invalid_region",
            "region=BR&topic=TOP&editions=US": "invalid_editions",
            "region=WORLD&topic=TOP&editions=US,PT,GB,ES,FR,DE": "invalid_editions",
            "region=WORLD&topic=TOP&editions=BR": "invalid_editions",
            "region=WORLD&topic=TOP&editions=": "invalid_editions",
            "region=BR&topic=TOP&url=https://example-news.test": "invalid_query",
            "region=BR&region=WORLD&topic=TOP": "invalid_query",
            "region=BR&topic=TOP&" + "x" * 300: "invalid_query",
        }
        for query, error in bad.items():
            with self.subTest(query[:60]):
                status, body, _ = self.request("/v1/headlines?" + query)
                self.assertEqual((status, body), (400, {"error": error}))
        self.assertEqual(self.provider.calls, [])
        self.assertEqual(parse_query("region=WORLD&topic=SPORTS&editions=MX,AR"), ("WORLD", "SPORTS", ("MX", "AR")))
        with self.assertRaises(InvalidQuery):
            parse_query("")

    def test_upstream_failure_is_200_stale_never_5xx(self):
        self.provider.error = UpstreamUnavailable("fetch_failed")
        status, body, _ = self.request("/v1/headlines?region=BR&topic=TOP")
        self.assertEqual((status, body), (200, {"items": [], "fetched_at": None, "stale": True}))

    def test_other_methods_and_paths(self):
        status, body, _ = self.request("/v1/headlines?region=BR&topic=TOP", method="POST")
        self.assertEqual(status, 405)
        status, body, _ = self.request("/v1/other")
        self.assertEqual(status, 404)

    def test_logs_carry_the_route_but_never_the_query_or_key(self):
        with self.assertLogs(discover_server._LOGGER, level="INFO") as logs:
            self.request("/v1/headlines?region=BR&topic=SPORTS")
        output = "\n".join(logs.output) + "".join(str(getattr(r, "path", "")) for r in logs.records)
        self.assertNotIn("SPORTS", output)
        self.assertNotIn("key-user-1", output)

    def test_real_auth_service_calls_miniflux_me_with_the_key(self):
        seen = []

        def requester(url, ip, port, headers, timeout, max_bytes):
            seen.append((url, headers.get("X-Auth-Token")))
            ok = headers.get("X-Auth-Token") == "real-key"
            body = json.dumps({"id": 7, "username": "reader", "is_admin": False}).encode() if ok else b"{}"
            return HTTPResponse(200 if ok else 401, {"content-type": "application/json"}, body, url)

        auth = MinifluxAuthService(
            AuthSettings(miniflux_base_url=BASE, allowed_web_origins=frozenset({ORIGIN}),
                         admin_user_ids=frozenset(), admin_allowlist_state="missing"),
            http=PinnedHTTPClient(resolver=lambda h, p, private: "203.0.113.20", requester=requester))
        self.server.shutdown()
        self.start(auth)
        self.assertEqual(self.request("/v1/headlines?region=BR&topic=TOP", key="real-key")[0], 200)
        self.assertEqual(self.request("/v1/headlines?region=BR&topic=TOP", key="stolen")[0], 401)
        self.assertEqual(seen, [(f"{BASE}/v1/me", "real-key"), (f"{BASE}/v1/me", "stolen")])
        self.assertEqual(len(self.provider.calls), 1)


class SettingsTests(unittest.TestCase):
    def test_settings_from_env(self):
        settings = ServerSettings.from_env({"DISCOVER_TRUSTED_PROXY_IPS": "10.0.0.2"})
        self.assertEqual((settings.port, settings.cache_ttl_seconds), (8796, 1800))
        for env in ({}, {"DISCOVER_TRUSTED_PROXY_IPS": "proxy"},
                    {"DISCOVER_TRUSTED_PROXY_IPS": "10.0.0.2", "DISCOVER_CACHE_TTL_SECONDS": "5"}):
            with self.subTest(env):
                with self.assertRaises(ValueError):
                    ServerSettings.from_env(env)


if __name__ == "__main__":
    unittest.main()
