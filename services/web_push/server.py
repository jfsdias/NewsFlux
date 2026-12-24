import ipaddress
import json
import logging
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cryptography.hazmat.primitives.serialization import load_pem_private_key

from services.article_intel_auth.auth import MinifluxAuthService
from services.article_intel_auth.config import AuthSettings
from services.article_intel_auth.errors import AuthError
from services.reading_signals.logfmt import JsonFormatter
from services.reading_signals.server import account_digest

from .poller import LOG, Miniflux, Poller, deliver
from .push import Sender, audience, compact, subscription_keys
from .store import Store

TEST = {"title": "NewsFlux", "body": "Test notification", "url": "/", "tag": "newsflux-test"}
ROUTES = {("GET", "/v1/key"), ("PUT", "/v1/subscription"), ("DELETE", "/v1/subscription"), ("POST", "/v1/test")}


def make_handler(store, auth, owner, proxies, send, clock=time.monotonic):
    lock = threading.Lock()
    last_test = float("-inf")  # One owner per service.

    class Handler(BaseHTTPRequestHandler):
        timeout = 12

        def log_message(self, *args):
            pass

        def dispatch(self):
            self.close_connection = True
            try:
                status, body = self.action()
            except AuthError as error:
                status, body = error.status_code, {"error": error.code}
            except (ValueError, RecursionError):
                status, body = 400, None
            except Exception:
                LOG.warning("request failed")
                status, body = 502, None
            raw = compact(body) if body is not None else b""
            self.send_response(status)
            self.send_header("Cache-Control", "no-store")
            if status != 204:
                self.send_header("Content-Length", str(len(raw)))
            if raw:
                self.send_header("Content-Type", "application/json")
            self.end_headers()
            if raw:
                self.wfile.write(raw)
            LOG.info("request", extra={"status": status})

        do_GET = do_POST = do_PUT = do_DELETE = dispatch

        def action(self):
            nonlocal last_test
            if (self.command, self.path) not in ROUTES:
                return 404, None
            headers = self.headers
            if any(len(headers.get_all(h, [])) > 1 for h in (
                "Origin", "X-Forwarded-Proto", "X-Miniflux-API-Key", "X-NewsFlux-Miniflux-Server", "Content-Length"
            )) or "Transfer-Encoding" in headers:
                return 400, None
            if self.command != "GET" and not headers.get("Origin"):
                return 403, None
            principal = auth.authenticate(
                api_key=headers.get("X-Miniflux-API-Key"),
                claimed_miniflux_base_url=headers.get("X-NewsFlux-Miniflux-Server"),
                request_origin=headers.get("Origin"),
                request_is_secure=self.client_address[0] in proxies and headers.get("X-Forwarded-Proto") == "https",
            )
            account = account_digest(principal.miniflux_base_url, principal.user_id)
            if account != owner:
                return 403, None
            length = int(headers.get("Content-Length", "0"))
            if length > 4096:
                return 413, None
            if length < 0:
                return 400, None
            if self.command == "GET":
                return (400, None) if length else (200, {"publicKey": send.public_key})
            data = json.loads(self.rfile.read(length).decode())
            expected = {"endpoint", "keys"} if self.command == "PUT" else {"endpoint"}
            if not isinstance(data, dict) or data.keys() != expected:
                return 400, None
            endpoint = data["endpoint"]
            audience(endpoint)
            if self.command == "PUT":
                keys = data["keys"]
                if not isinstance(keys, dict) or keys.keys() != {"auth", "p256dh"}:
                    return 400, None
                subscription_keys(keys["p256dh"], keys["auth"])
                return (204 if store.put(account, endpoint, keys["p256dh"], keys["auth"]) else 409), None
            if self.command == "DELETE":
                store.delete(account, endpoint)
                return 204, None
            sub = next((s for s in store.subscriptions(account) if s[0] == endpoint), None)
            if sub is None:
                return 404, None
            with lock:
                now = clock()
                if now - last_test < 60:
                    return 429, None
                last_test = now
            return (202 if deliver(store, account, send, sub, TEST) else 502), None

    return Handler


def main():
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=logging.INFO, handlers=[handler])
    env = os.environ
    settings = AuthSettings.from_env({**env, "NEWSFLUX_AI_MINIFLUX_BASE_URL": env["WEB_PUSH_MINIFLUX_URL"]})
    proxies = {str(ipaddress.ip_address(ip.strip())) for ip in env["WEB_PUSH_TRUSTED_PROXY_IPS"].split(",")}
    key = load_pem_private_key(Path(env["WEB_PUSH_VAPID_PRIVATE_KEY_FILE"]).read_bytes(), password=None)
    sender = Sender(key, env["WEB_PUSH_VAPID_SUBJECT"])
    url = settings.miniflux_base_url
    client = Miniflux(url, Path(env["WEB_PUSH_MINIFLUX_API_KEY_FILE"]).read_text().strip())
    uid = client.get("me")["id"]
    if type(uid) is not int or uid <= 0:
        raise ValueError
    owner = account_digest(url, uid)
    store = Store(env.get("WEB_PUSH_DB_PATH", "/data/web-push.sqlite3"))
    moved = store.adopt([account_digest(former, uid) for former in settings.former_miniflux_base_urls], owner)
    LOG.info("subscriptions adopted", extra={"count": moved})
    api = make_handler(store, MinifluxAuthService(settings), owner, proxies, sender)
    with ThreadingHTTPServer(("0.0.0.0", 8790), api) as server:
        threading.Thread(target=Poller(store, owner, client, sender).run, daemon=True).start()
        server.serve_forever()


if __name__ == "__main__":
    main()
