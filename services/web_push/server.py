import ipaddress
import json
import logging
import os
import threading
import time
from contextlib import suppress
from datetime import datetime, timezone
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError

from cryptography.hazmat.primitives.serialization import load_pem_private_key

from services.article_intel_auth.auth import MinifluxAuthService
from services.article_intel_auth.config import AuthSettings
from services.article_intel_auth.errors import AuthError
from services.reading_signals.logfmt import JsonFormatter
from services.reading_signals.maintenance import backup_database, list_backups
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


BACKUP_PREFIX = "web-push"
BACKUP_INTERVAL_SECONDS = 24 * 60 * 60
# How often the worker looks: a restart or a failure must not put off the next copy by a whole day.
BACKUP_TICK_SECONDS = 60 * 60
DEFAULT_BACKUP_KEEP = 7


def backup_keep(environ) -> int:
    """WEB_PUSH_BACKUP_KEEP: how many backups are kept; 0 turns the scheduled backup off."""
    raw = environ.get("WEB_PUSH_BACKUP_KEEP")
    if raw is None or not raw.strip():
        return DEFAULT_BACKUP_KEEP
    try:
        keep = float(raw)
    except ValueError:
        raise ValueError("WEB_PUSH_BACKUP_KEEP must be a number") from None
    if not 0 <= keep < float("inf"):
        raise ValueError("WEB_PUSH_BACKUP_KEEP must be at least 0")
    return int(keep)


def _private_database_file(path) -> None:
    """A database file an older release left with a wider mode becomes 0600; new files get it from the umask."""
    try:
        mode = os.stat(path).st_mode & 0o777
    except FileNotFoundError:
        return
    if mode & 0o077:
        with suppress(OSError):  # such as a file of another user: no reason to keep the service down
            os.chmod(path, 0o600)


class BackupWorker:
    """The daily verified backup of the web push database, on its own daemon thread.

    Reuses services.reading_signals.maintenance, the same online backup the reading-signals sidecar
    uses: a consistent snapshot, verified with quick_check, self-contained, mode 0600. The start does
    not wait for it; it looks every hour and skips while the newest backup is younger than the
    interval; a failing backup is logged in one line (no path, no endpoint) and tried again at the next look.
    """

    def __init__(self, database_path, *, keep, directory=None, interval=BACKUP_INTERVAL_SECONDS, now=None):
        self._database_path = str(database_path)
        self._directory = Path(directory) if directory is not None else Path(self._database_path).parent / "backups"
        self._keep = keep
        self._interval = interval
        self._now = now or (lambda: datetime.now(timezone.utc))
        self._stop = threading.Event()
        self._thread = None

    def run_once(self) -> None:
        """One tick: back up only when there is no backup or the newest is older than the interval."""
        if self._keep <= 0:
            return
        try:
            existing = list_backups(self._directory, BACKUP_PREFIX)
            if existing and self._now().timestamp() - existing[-1].stat().st_mtime < self._interval:
                return
            backup_database(
                self._database_path, self._directory, prefix=BACKUP_PREFIX, keep=self._keep, now=self._now()
            )
        except Exception as error:
            # One line, and never a path or an endpoint: the log must not name where the database lives.
            LOG.warning("Web push backup failed (%s); the next attempt stays scheduled", type(error).__name__)

    def start(self) -> None:
        if self._thread is not None:
            return
        self._thread = threading.Thread(target=self._loop, name="web-push-backup", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)

    def _loop(self) -> None:
        while not self._stop.is_set():
            self.run_once()
            self._stop.wait(min(self._interval, BACKUP_TICK_SECONDS))


# The waits between two questions to a Miniflux that does not answer; the last one repeats.
OWNER_WAITS = (1, 2, 5, 10, 20, 30)


def wait_for_owner(client, sleep=time.sleep) -> int:
    """The user id of the Miniflux key. When the server boots, Miniflux may come up after this service:
    no answer, a 429 or a 5xx is asked again, for as long as it takes. A refusal (wrong key or address)
    stops the start at once."""
    attempt = 0
    while True:
        try:
            uid = client.get("me")["id"]
            break
        except (OSError, HTTPException) as error:
            if isinstance(error, HTTPError):
                cause = error.code
                if cause != 429 and cause < 500:
                    raise
                error.close()
            else:
                cause = type(getattr(error, "reason", error)).__name__
            wait = OWNER_WAITS[min(attempt, len(OWNER_WAITS) - 1)]
            attempt += 1
            # Never the address: the log must not name the server.
            LOG.warning("Miniflux does not answer yet (%s); asking again in %d s", cause, wait)
            sleep(wait)
    if type(uid) is not int or uid <= 0:
        raise ValueError
    return uid


def main():
    os.umask(0o077)  # the database and its backups are the owner's alone from the first byte
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=logging.INFO, handlers=[handler])
    env = os.environ
    keep = backup_keep(env)
    settings = AuthSettings.from_env({**env, "NEWSFLUX_AI_MINIFLUX_BASE_URL": env["WEB_PUSH_MINIFLUX_URL"]})
    proxies = {str(ipaddress.ip_address(ip.strip())) for ip in env["WEB_PUSH_TRUSTED_PROXY_IPS"].split(",")}
    key = load_pem_private_key(Path(env["WEB_PUSH_VAPID_PRIVATE_KEY_FILE"]).read_bytes(), password=None)
    sender = Sender(key, env["WEB_PUSH_VAPID_SUBJECT"])
    url = settings.miniflux_base_url
    client = Miniflux(url, Path(env["WEB_PUSH_MINIFLUX_API_KEY_FILE"]).read_text().strip())
    uid = wait_for_owner(client)
    owner = account_digest(url, uid)
    store = Store(env.get("WEB_PUSH_DB_PATH", "/data/web-push.sqlite3"))
    _private_database_file(store.path)
    moved = store.adopt([account_digest(former, uid) for former in settings.former_miniflux_base_urls], owner)
    LOG.info("subscriptions adopted", extra={"count": moved})
    api = make_handler(store, MinifluxAuthService(settings), owner, proxies, sender)
    with ThreadingHTTPServer(("0.0.0.0", 8790), api) as server:
        threading.Thread(target=Poller(store, owner, client, sender).run, daemon=True).start()
        BackupWorker(store.path, keep=keep).start()
        server.serve_forever()


if __name__ == "__main__":
    main()
