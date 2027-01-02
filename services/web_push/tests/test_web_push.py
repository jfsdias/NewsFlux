import json
import os
import shutil
import sqlite3
import tempfile
import threading
import time
import unittest
from contextlib import closing
from datetime import datetime, timedelta, timezone
from http.client import HTTPConnection, RemoteDisconnected
from pathlib import Path
from http.server import ThreadingHTTPServer
from unittest.mock import MagicMock, Mock, patch
from urllib.error import HTTPError, URLError

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

from services.article_intel_auth.auth import MinifluxAuthService
from services.article_intel_auth.config import AuthSettings
from services.reading_signals.maintenance import list_backups
from services.web_push import server as server_module
from services.web_push.poller import Miniflux, Poller, notification
from services.web_push.push import Sender, audience, compact, decode, encode, encrypt, subscription_keys
from services.web_push.server import OWNER_WAITS, TEST, account_digest, make_handler, wait_for_owner
from services.web_push.store import Store

POINT = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
ENDPOINT = "https://web.push.apple.com/token"
SUB = {"endpoint": ENDPOINT, "keys": {"p256dh": POINT, "auth": AUTH}}
BASE = "https://rss.example.org"
ORIGIN = "https://reader.example.org"
OWNER = account_digest(BASE, 7)


def run_main(root, **overrides):
    """Runs server.main() against a synthetic environment in `root`; the HTTP server and the Poller are mocked."""
    (root / "vapid").write_bytes(ec.generate_private_key(ec.SECP256R1()).private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    (root / "token").write_text("synthetic")
    env = {"WEB_PUSH_MINIFLUX_URL": BASE, "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS": ORIGIN,
           "WEB_PUSH_TRUSTED_PROXY_IPS": "10.0.0.1", "WEB_PUSH_VAPID_PRIVATE_KEY_FILE": str(root / "vapid"),
           "WEB_PUSH_VAPID_SUBJECT": "mailto:push@example.org", "WEB_PUSH_MINIFLUX_API_KEY_FILE": str(root / "token"),
           "WEB_PUSH_DB_PATH": str(root / "db"), **overrides}
    with patch.dict(server_module.os.environ, env, clear=True), \
            patch.object(server_module.Miniflux, "get", return_value={"id": 7}), \
            patch.object(server_module, "ThreadingHTTPServer", return_value=MagicMock()), \
            patch.object(server_module, "Poller"), patch.object(server_module.logging, "basicConfig"):
        server_module.main()
    return env


class Routes(unittest.TestCase):
    def test_caddy_allowlist(self):
        config = (Path(__file__).resolve().parents[3] / "ops/deploy/article-intel-pilot/Caddyfile").read_text()
        self.assertEqual(config.count("reverse_proxy {$WEB_PUSH_UPSTREAM:web-push:8790}"), 3)
        for name, path, methods in (("Key", "key", "GET"), ("Subscription", "subscription", "PUT DELETE"),
                                    ("Test", "test", "POST")):
            block = config.split("@push" + name + " {", 1)[1].split("\n}", 1)[0]
            self.assertEqual(block.strip().splitlines(), [
                f"path /api/push/v1/{path}", f"    method {methods}",
                "    remote_ip {$NEWSFLUX_PILOT_TRUSTED_PROXY_IP}", "    header X-Forwarded-Proto https"])
            self.assertIn(f"handle @push{name} {{\n    uri strip_prefix /api/push", config)
        self.assertIn("@pushDenied path /api/push /api/push/*\nhandle @pushDenied {\n    respond 403", config)


class Crypto(unittest.TestCase):
    def test_rfc8291_appendix_a(self):
        private = decode("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")
        encrypted = encrypt(b"When I grow up, I want to be a watermelon", *subscription_keys(POINT, AUTH),
                            ephemeral=ec.derive_private_key(int.from_bytes(private, "big"), ec.SECP256R1()),
                            salt=decode("DGv6ra1nlYgDCS1FRnbzlw"))
        self.assertEqual(encode(encrypted[:86]), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml"
                         "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8")
        self.assertEqual(encode(encrypted[86:]), "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ")

    def test_transport_and_vapid(self):
        key = ec.generate_private_key(ec.SECP256R1())
        sender = Sender(key, "mailto:push@example.org")
        sender.http = Mock()
        sender.http.open.return_value = MagicMock()
        sender((ENDPOINT, POINT, AUTH), TEST)
        req = sender.http.open.call_args.args[0]
        self.assertEqual(req.get_header("Ttl"), "3600")
        self.assertEqual(req.get_header("Urgency"), "normal")
        self.assertNotIn(b"Test notification", req.data)
        token, public = req.get_header("Authorization").split(",k=")
        self.assertEqual(public, sender.public_key)
        signed, signature = token.removeprefix("vapid t=").rsplit(".", 1)
        self.assertEqual(json.loads(decode(signed.split(".")[1]))["aud"], "https://web.push.apple.com")
        raw = decode(signature)
        der = utils.encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
        key.public_key().verify(der, signed.encode(), ec.ECDSA(hashes.SHA256()))

    def test_allowlist(self):
        for host in ("fcm.googleapis.com", "updates.push.services.mozilla.com", "a.b.notify.windows.com"):
            self.assertEqual(audience(f"https://{host}/path"), f"https://{host}")
        for url in ("http://web.push.apple.com/a", ENDPOINT + "#frag", "https://web.push.apple.com@localhost/x",
                    "https://web.push.apple.com.evil/x", "https://notify.windows.com/a", "https://127.0.0.1/x",
                    "https://evil@a.notify.windows.com/a", "https://web.push.apple.com:8080/x"):
            with self.assertRaises(ValueError):
                audience(url)


class Fixture(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.store = Store(directory.name + "/db")
        self.send = Mock(return_value=201, public_key=POINT)
        self.now = 0


class Start(unittest.TestCase):
    """Starting the service: the former addresses are adopted, and the daily backup starts on its own thread."""

    def test_compose_passes_the_former_addresses(self):
        compose = (Path(__file__).resolve().parents[3] / "ops/deploy/web-push/compose.yaml").read_text()
        self.assertIn('NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS: "${READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS:-}"', compose)

    def test_main_adopts_the_subscriptions_of_the_former_address(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "vapid").write_bytes(ec.generate_private_key(ec.SECP256R1()).private_bytes(
                serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
            (root / "token").write_text("synthetic")
            Store(root / "db").put(account_digest("https://former.example.org", 7), ENDPOINT, POINT, AUTH)
            env = {"WEB_PUSH_MINIFLUX_URL": BASE, "NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS": "https://former.example.org",
                   "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS": ORIGIN, "WEB_PUSH_TRUSTED_PROXY_IPS": "10.0.0.1",
                   "WEB_PUSH_VAPID_PRIVATE_KEY_FILE": str(root / "vapid"), "WEB_PUSH_VAPID_SUBJECT": "mailto:push@example.org",
                   "WEB_PUSH_MINIFLUX_API_KEY_FILE": str(root / "token"), "WEB_PUSH_DB_PATH": str(root / "db"),
                   "WEB_PUSH_BACKUP_KEEP": "0"}  # about adoption only: the backup thread stays out of this folder
            with patch.dict(server_module.os.environ, env, clear=True), \
                    patch.object(server_module.Miniflux, "get", return_value={"id": 7}), \
                    patch.object(server_module, "ThreadingHTTPServer", return_value=MagicMock()), \
                    patch.object(server_module, "Poller"), patch.object(server_module.logging, "basicConfig"):
                server_module.main()
            self.assertEqual([row[0] for row in Store(root / "db").subscriptions(OWNER)], [ENDPOINT])

    def test_main_starts_the_daily_backup_on_its_own_thread(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            Store(str(root / "db")).put(OWNER, ENDPOINT, POINT, AUTH)
            run_main(root)
            found = []
            for _ in range(100):  # the start does not wait for the backup: the daemon thread makes it
                found = list_backups(root / "backups", "web-push")
                if found:
                    break
                time.sleep(0.05)
            self.assertEqual(len(found), 1)
            self.assertTrue(found[0].name.startswith("web-push-"))
            with closing(sqlite3.connect(found[0])) as conn:
                self.assertEqual(conn.execute("PRAGMA quick_check").fetchone()[0], "ok")
                self.assertEqual(conn.execute("SELECT endpoint FROM subscriptions").fetchall(), [(ENDPOINT,)])


class OwnerAtStart(unittest.TestCase):
    """The server boots: Miniflux may answer only after this service has started."""

    @staticmethod
    def refused(code):
        return HTTPError(BASE, code, "synthetic", None, None)

    def test_waits_until_miniflux_answers(self):
        failures = [URLError(ConnectionRefusedError()), TimeoutError(), RemoteDisconnected(), self.refused(502), self.refused(429)]
        client, waits = Mock(), []
        client.get.side_effect = [*failures, {"id": 7}]
        with self.assertLogs(server_module.LOG, "WARNING") as logs:
            self.assertEqual(wait_for_owner(client, sleep=waits.append), 7)
        self.assertEqual(waits, list(OWNER_WAITS[: len(failures)]))
        self.assertEqual(len(logs.output), len(failures))
        self.assertIn("(ConnectionRefusedError)", logs.output[0])
        self.assertIn("(502)", logs.output[3])
        self.assertNotIn("example.org", "".join(logs.output))

    def test_the_longest_wait_repeats(self):
        client, waits = Mock(), []
        client.get.side_effect = [URLError("refused")] * (len(OWNER_WAITS) + 2) + [{"id": 7}]
        with self.assertLogs(server_module.LOG, "WARNING"):
            wait_for_owner(client, sleep=waits.append)
        self.assertEqual(waits[-3:], [OWNER_WAITS[-1]] * 3)

    def test_a_refusal_or_a_strange_answer_stops_the_start(self):
        for outcome in (self.refused(401), self.refused(404), self.refused(302), {"id": 0}, {"id": "7"}, {}):
            with self.subTest(outcome=outcome):
                client = Mock()
                client.get.side_effect = [outcome]
                with self.assertRaises((HTTPError, ValueError, KeyError)):
                    wait_for_owner(client, sleep=self.fail)


class BackupSettings(unittest.TestCase):
    def test_keep_defaults_to_seven_and_zero_turns_the_backup_off(self):
        self.assertEqual(server_module.backup_keep({}), 7)
        self.assertEqual(server_module.backup_keep({"WEB_PUSH_BACKUP_KEEP": ""}), 7)
        self.assertEqual(server_module.backup_keep({"WEB_PUSH_BACKUP_KEEP": "0"}), 0)
        self.assertEqual(server_module.backup_keep({"WEB_PUSH_BACKUP_KEEP": "3"}), 3)

    def test_an_invalid_keep_is_refused_with_a_clear_message(self):
        for raw, message in (("x", "WEB_PUSH_BACKUP_KEEP must be a number"),
                             ("-1", "WEB_PUSH_BACKUP_KEEP must be at least 0"),
                             ("nan", "WEB_PUSH_BACKUP_KEEP must be at least 0"),
                             ("inf", "WEB_PUSH_BACKUP_KEEP must be at least 0")):
            with self.subTest(raw=raw), self.assertRaises(ValueError) as raised:
                server_module.backup_keep({"WEB_PUSH_BACKUP_KEEP": raw})
            self.assertEqual(str(raised.exception), message)

    def test_main_refuses_an_invalid_keep_before_binding(self):
        with patch.dict(server_module.os.environ, {"WEB_PUSH_BACKUP_KEEP": "x"}, clear=True), \
                patch.object(server_module, "ThreadingHTTPServer") as http, \
                patch.object(server_module.logging, "basicConfig"):
            with self.assertRaises(ValueError) as raised:
                server_module.main()
        self.assertEqual(str(raised.exception), "WEB_PUSH_BACKUP_KEEP must be a number")
        http.assert_not_called()


class BackupWorkerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.db = self.dir / "web-push.sqlite3"
        Store(str(self.db)).put(OWNER, ENDPOINT, POINT, AUTH)
        self.now = [datetime.now(timezone.utc)]

    def worker(self, **kwargs):
        return server_module.BackupWorker(str(self.db), now=lambda: self.now[0], **kwargs)

    def backups(self):
        return list_backups(self.dir / "backups", "web-push")

    def test_backs_up_when_none_is_recent_and_skips_a_restart_right_after(self):
        worker = self.worker(keep=7)
        worker.run_once()
        self.assertEqual(len(self.backups()), 1)
        self.assertTrue(self.backups()[0].name.startswith("web-push-"))
        worker.run_once()  # a start right after another one piles up no copies
        self.assertEqual(len(self.backups()), 1)
        self.now[0] += timedelta(hours=25)
        worker.run_once()
        self.assertEqual(len(self.backups()), 2)

    def test_zero_keep_turns_the_backup_off(self):
        self.worker(keep=0).run_once()
        self.assertEqual(self.backups(), [])

    def test_keep_prunes_the_oldest_backups(self):
        worker = self.worker(keep=2)
        for _ in range(3):
            worker.run_once()
            self.now[0] += timedelta(hours=25)
        self.assertEqual(len(self.backups()), 2)

    def test_a_failing_backup_is_logged_in_one_line_and_never_stops_the_next_attempt(self):
        worker = self.worker(keep=7)
        with patch.object(server_module, "backup_database", side_effect=OSError("disk full")) as mocked, \
                self.assertLogs("newsflux.web_push", level="WARNING") as logs:
            worker.run_once()
            worker.run_once()
        self.assertEqual(mocked.call_count, 2)
        self.assertEqual(len(logs.output), 2)
        for line in logs.output:
            self.assertEqual(len(line.splitlines()), 1)
            for secret in (str(self.db), ENDPOINT, "disk full"):
                self.assertNotIn(secret, line)

    def test_a_restart_late_in_the_day_does_not_put_off_the_next_copy(self):
        self.worker(keep=7).run_once()
        self.now[0] += timedelta(hours=23)  # the service starts again when the copy is 23 h old
        worker = self.worker(keep=7)
        waits = []

        def wait(seconds):
            waits.append(seconds)
            self.now[0] += timedelta(seconds=seconds)

        with patch.object(worker, "_stop") as stop:
            stop.wait.side_effect = wait
            stop.is_set.side_effect = lambda: len(waits) >= 3  # looks at 23 h, 24 h and 25 h
            worker._loop()
        self.assertEqual(waits, [3600] * 3)
        self.assertEqual(len(self.backups()), 2)

    def test_a_folder_that_cannot_be_read_does_not_end_the_worker(self):
        with patch.object(server_module, "list_backups", side_effect=OSError("no folder")), \
                self.assertLogs("newsflux.web_push", level="WARNING") as logs:
            self.worker(keep=7).run_once()
        self.assertEqual(len(logs.output), 1)

    def test_start_returns_without_waiting_and_the_thread_is_a_daemon(self):
        entered = threading.Event()
        release = threading.Event()
        real = server_module.backup_database

        def slow(*args, **kwargs):
            entered.set()
            release.wait(10)
            return real(*args, **kwargs)

        worker = self.worker(keep=7)
        with patch.object(server_module, "backup_database", slow):
            began = time.monotonic()
            worker.start()
            self.assertLess(time.monotonic() - began, 5)  # the backup holds for 10 s; the start did not wait
            self.assertTrue(entered.wait(5))
            self.assertTrue(worker._thread.daemon)
            release.set()
            worker.stop()
        self.assertEqual(len(self.backups()), 1)


class FileModes(unittest.TestCase):
    def setUp(self):
        self._umask = os.umask(0o022)
        self.addCleanup(os.umask, self._umask)

    def test_main_sets_the_umask_before_creating_anything(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            run_main(root, WEB_PUSH_BACKUP_KEEP="0")
            # umask 022 was in force: only the umask main() sets can make a new database 0600
            self.assertEqual(os.stat(root / "db").st_mode & 0o777, 0o600)
            seen = os.umask(0o022)
            os.umask(seen)
            self.assertEqual(seen, 0o077)

    def test_main_makes_an_existing_wider_database_file_private(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            db = root / "db"
            Store(str(db)).put(OWNER, ENDPOINT, POINT, AUTH)
            os.chmod(db, 0o644)  # an older release left it wider
            run_main(root, WEB_PUSH_BACKUP_KEEP="0")
            self.assertEqual(os.stat(db).st_mode & 0o777, 0o600)

    def test_a_mode_that_cannot_be_changed_does_not_stop_the_start(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            db = root / "db"
            Store(str(db)).put(OWNER, ENDPOINT, POINT, AUTH)
            os.chmod(db, 0o644)
            with patch.object(server_module.os, "chmod", side_effect=OSError("read-only")) as chmod:
                run_main(root, WEB_PUSH_BACKUP_KEEP="0")
            chmod.assert_called_once()


class Restore(unittest.TestCase):
    def test_a_backup_restores_into_a_fresh_folder_with_the_same_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            old = root / "old"
            old.mkdir()
            db = old / "web-push.sqlite3"
            store = Store(str(db))
            store.put(OWNER, ENDPOINT, POINT, AUTH)
            store.record(4, 5, None)
            at_backup = (store.subscriptions(OWNER), store.state(4))
            server_module.BackupWorker(str(db), keep=7).run_once()  # the service's own backup
            (copy,) = list_backups(old / "backups", "web-push")
            store.put(OWNER, ENDPOINT + "2", POINT, AUTH)
            store.record(4, 6, 900)
            # The service is killed in the middle of a write: its journal stays next to the database.
            with closing(sqlite3.connect(db, isolation_level=None)) as killed:
                killed.execute("PRAGMA cache_size=1")  # the pages and the journal reach the disk at once
                killed.execute("BEGIN IMMEDIATE")
                for _ in range(20):
                    killed.execute("UPDATE subscriptions SET auth = auth || ?", ("x" * 3000,))
                leftover = Path(f"{db}-journal").read_bytes()
            # The backup takes the database's place in a new folder.
            (root / "kept").mkdir()
            (root / "restored").mkdir()
            kept = shutil.copy(copy, root / "kept" / db.name)
            restored = shutil.copy(copy, root / "restored" / db.name)
            # With the old journal next to it, the later write comes back: the README says to remove it.
            Path(f"{kept}-journal").write_bytes(leftover)
            self.assertIn(ENDPOINT + "2", [row[0] for row in Store(str(kept)).subscriptions(OWNER)])
            again = Store(str(restored))
            self.assertEqual((again.subscriptions(OWNER), again.state(4)), at_backup)


class Polling(Fixture):
    def setUp(self):
        super().setUp()
        self.client = Miniflux(BASE, "test")
        self.feed = {"id": 4, "title": "Source", "category": {"title": "pRiOrItY"}}
        self.client.get = Mock(return_value=[self.feed, {"category": {"title": "Other"}}])
        self.client.newest = Mock(return_value=(1, {"id": 5}))
        self.poll = Poller(self.store, OWNER, self.client, self.send, lambda: self.now)
        self.store.put(OWNER, ENDPOINT, POINT, AUTH)
        self.poll.cycle()
        self.send.assert_not_called()
        self.assertEqual(self.store.state(4), (5, None))

    def test_grouping_and_removal(self):
        self.client.newest.return_value = (1, {"id": 6, "title": "Story"})
        self.poll.cycle()
        self.assertEqual(self.send.call_args.args[1], {"title": "Source", "body": "Story",
                                                       "url": "/feed/4/entry/6", "tag": "feed-4"})
        self.client.newest.return_value = (3, {"id": 9})
        self.now = 899
        self.poll.cycle()
        self.assertEqual(self.send.call_count, 1)
        self.now = 900
        self.poll.cycle()
        self.client.newest.assert_called_with(4, 6)
        self.assertEqual(self.send.call_args.args[1]["body"], "3 new stories")
        self.assertEqual(self.send.call_args.args[1]["url"], "/feed/4")
        self.client.get.return_value = []
        self.poll.cycle()
        self.assertEqual(self.store.state(4), (None, None))

    def test_retry_and_gone(self):
        self.client.newest.return_value = (2, {"id": 7})
        self.send.return_value = 503
        self.poll.cycle()
        self.assertEqual(self.store.state(4), (5, 0))
        self.now = 900
        self.send.return_value = 410
        self.poll.cycle()
        self.assertEqual(self.store.state(4), (7, 900))
        self.assertFalse(self.store.subscriptions(OWNER))

    def test_partial_failure_and_no_sensitive_logs(self):
        self.store.put(OWNER, ENDPOINT + "2", POINT, AUTH)
        self.client.newest.return_value = (1, {"id": 9, "title": "Secret title"})
        self.send.side_effect = [TimeoutError(ENDPOINT), 201]
        with self.assertLogs("newsflux.web_push") as logs:
            self.poll.cycle()
        self.assertEqual(self.send.call_count, 2)
        self.assertEqual(self.store.state(4), (5, 0))
        for value in (ENDPOINT, "Secret title", POINT, AUTH):
            self.assertNotIn(value, str(logs.output))

    def test_bounds(self):
        self.feed["title"] = "\x00" * 10000
        self.assertLess(len(compact(notification(self.feed, {"id": 1, "title": "\x01" * 10000}, 1))), 3000)
        for i in range(19):
            self.assertTrue(self.store.put(OWNER, ENDPOINT + str(i), POINT, AUTH))
        self.assertFalse(self.store.put(OWNER, ENDPOINT + "full", POINT, AUTH))
        self.assertTrue(self.store.put(OWNER, ENDPOINT, POINT, AUTH))
        self.client.get.return_value = [dict(self.feed, id=i) for i in range(220)]
        self.client.newest.reset_mock()
        self.poll.cycle()
        self.assertEqual(self.client.newest.call_count, 200)


class Adoption(Fixture):
    def test_subscriptions_follow_the_owner_to_a_new_address(self):
        former = account_digest("https://former.example.org", 7)
        stranger = account_digest("https://former.example.org", 9)
        self.store.put(former, ENDPOINT, POINT, AUTH)
        self.store.put(stranger, ENDPOINT + "2", POINT, AUTH)
        self.assertEqual(self.store.adopt([former, OWNER], OWNER), 1)
        self.assertEqual(self.store.subscriptions(OWNER), [(ENDPOINT, POINT, AUTH)])
        self.assertEqual(len(self.store.subscriptions(stranger)), 1)
        self.assertEqual(self.store.adopt([former], OWNER), 0)


class API(Fixture):
    def setUp(self):
        super().setUp()
        self.auth = MinifluxAuthService(AuthSettings(BASE, frozenset([ORIGIN]), frozenset(), "missing"))
        self.auth._get_json = Mock(return_value={"id": 7, "username": "owner", "is_admin": False})
        handler = make_handler(self.store, self.auth, OWNER, {"127.0.0.1"}, self.send, lambda: self.now)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.addCleanup(self.server.server_close)
        threading.Thread(target=self.server.serve_forever, args=(0.01,), daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def request(self, method, data=None, **override):
        headers = {"X-Miniflux-API-Key": "test", "X-NewsFlux-Miniflux-Server": BASE,
                   "Origin": ORIGIN, "X-Forwarded-Proto": "https", **override}
        conn = HTTPConnection(*self.server.server_address, timeout=3)
        try:
            path = {"GET": "key", "POST": "test"}.get(method, "subscription")
            conn.request(method, "/v1/" + path, json.dumps(data) if data else None, headers)
            response = conn.getresponse()
            self.body = response.read()
            return response.status
        finally:
            conn.close()

    def test_contract(self):
        self.assertEqual(self.request("GET"), 200)
        self.assertEqual(json.loads(self.body), {"publicKey": POINT})
        endpoint = {"endpoint": ENDPOINT}
        self.assertEqual(self.request("POST", endpoint), 404)
        for _ in range(2):
            self.assertEqual(self.request("PUT", SUB), 204)
        self.assertEqual(self.request("POST", endpoint), 202)
        self.send.assert_called_once_with((ENDPOINT, POINT, AUTH), TEST)
        self.assertEqual(self.request("POST", endpoint), 429)
        self.now = 60
        self.send.return_value = 404
        self.assertEqual(self.request("POST", endpoint), 202)
        self.assertFalse(self.store.subscriptions(OWNER))
        for _ in range(2):
            self.assertEqual(self.request("DELETE", endpoint), 204)

    def test_denials(self):
        for method in ("GET", "PUT", "POST", "DELETE"):
            self.assertEqual(self.request(method, **{"X-Miniflux-API-Key": ""}), 401)
            self.assertEqual(self.request(method, Origin="https://other.example.org"), 403)
            self.assertEqual(self.request(method, **{"X-Forwarded-Proto": "http"}), 400)
        self.assertEqual(self.request("PUT", dict(SUB, extra=True)), 400)
        self.assertEqual(self.request("PUT", dict(SUB, keys=dict(SUB["keys"], extra=True))), 400)
        self.assertEqual(self.request("PUT", dict(SUB, endpoint="x" * 4096)), 413)
        self.assertEqual(self.request("PUT", dict(SUB, endpoint="https://localhost/a")), 400)
        self.auth._get_json.return_value["id"] = 9
        self.assertEqual(self.request("PUT", SUB), 403)
        self.send.assert_not_called()
