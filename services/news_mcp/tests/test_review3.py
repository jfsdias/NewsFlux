"""Tests for review 3 of the news-mcp connector: counts that say how much was examined, a deadline
that starts when the connection is accepted, no single story that can empty an answer, and the log of
the real start-up."""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from services.news_mcp.gatekeeper import MAX_BUSY_ANSWERS, GatekeeperServer, GatekeeperService, make_handler
from services.news_mcp.text import clean_inline_text, html_to_plain_text, reduce_entry
from services.news_mcp.tests.test_gatekeeper import SpyTransport
from services.news_mcp.tests.test_review_fixes import NOW

_REPO = Path(__file__).resolve().parents[3]


def _story(i: int, *, title: str | None = None, content: str = "texto", url: str | None = None) -> dict:
    return {
        "id": i,
        "feed_id": 10,
        "title": title or f"Reforma {i}",
        "status": "unread",
        "starred": True,
        "url": url or f"https://example.invalid/{i}",
        "published_at": "2027-01-15T11:00:00Z",
        "content": content,
        "feed": {"id": 10, "title": "Jornal A", "category": {"id": 1, "title": "Brasil"}},
    }


class ListTransport(SpyTransport):
    """`total` matches, the newest `muted` of them hidden by a word mute, served page by page."""

    def __init__(self, total: int, *, muted: int = 0) -> None:
        super().__init__()
        self.entries = [_story(i, title=f"Ocultar {i}" if i <= muted else None) for i in range(1, total + 1)]
        self.offsets: list[int] = []

    def get_entries(self, deadline: float, **kwargs) -> dict:
        offset, limit = kwargs.get("offset", 0), kwargs.get("limit", 100)
        self.offsets.append(offset)
        return {"total": len(self.entries), "entries": self.entries[offset : offset + limit]}

    def post_same_story(self, deadline: float, ids: list[int]) -> dict:
        return {"available": True, "stories": {}}

    def post_choices_sync(self, deadline: float, epoch: str | None, since: int) -> dict:
        value = {"id": "m", "kind": "word", "term": "ocultar", "createdAt": 1, "expiresAt": None}
        return {"schema": 1, "epoch": "e", "cursor": 1, "more": False, "items": [{"kind": "mute", "key": "word:ocultar", "value": value}]}


def _service(transport: SpyTransport, **kwargs) -> GatekeeperService:
    kwargs.setdefault("monotonic", lambda: 100.0)
    return GatekeeperService(transport, clock=lambda: NOW, **kwargs)


class HonestListsTests(unittest.TestCase):
    def test_500_unread_matches_are_never_counted_as_the_whole(self) -> None:
        svc = _service(ListTransport(500))
        for out in (svc.buscar(texto="reforma"), svc.salvas()):
            header = out.splitlines()[0]
            self.assertIn("de 500", header)
            self.assertIn("100 não lidas entre as 100 examinadas", header)
            self.assertIn("0 silenciadas entre as 100 examinadas", header)

    def test_nothing_visible_in_300_of_500_says_so(self) -> None:
        t = ListTransport(500, muted=300)
        out = _service(t).buscar(texto="reforma")
        self.assertEqual(t.offsets, [0, 100, 200])  # the cap of 300 examined
        self.assertIn("Nenhuma história visível entre as 300 examinadas, de 500; peça um termo mais específico.", out)
        self.assertIn("300 silenciadas entre as 300 examinadas", out)

        saved = _service(ListTransport(500, muted=300)).salvas()
        self.assertIn("Nenhuma história salva visível entre as 300 examinadas, de 500.", saved)
        self.assertIn("0 não lidas entre as 300 examinadas", saved)

    def test_the_visible_ones_behind_120_muted_come(self) -> None:
        for name, kwargs in (("buscar", {"texto": "reforma", "limite": 30}), ("salvas", {"limite": 30})):
            with self.subTest(name):
                out = getattr(_service(ListTransport(150, muted=120)), name)(**kwargs)
                header = out.splitlines()[0]
                self.assertIn("30 mostradas de 150", header)
                self.assertIn("120 silenciadas", header)
                self.assertIn("30 não lidas", header)
                self.assertNotIn("examinadas", header)  # all 150 were looked at: the counts are whole

    def test_paging_stops_when_the_time_budget_ends(self) -> None:
        now = [100.0]

        class Slow(ListTransport):
            def get_entries(self, deadline: float, **kwargs) -> dict:
                now[0] += 20.0
                return super().get_entries(deadline, **kwargs)

        for name, kwargs in (("buscar", {"texto": "reforma"}), ("salvas", {})):
            with self.subTest(name):
                t = Slow(500, muted=300)
                out = getattr(_service(t, monotonic=lambda: now[0]), name)(**kwargs)
                self.assertEqual(t.offsets, [0, 100])
                self.assertIn("entre as 200 examinadas, de 500", out)

    def test_every_unread_story_muted_is_said_to_be_muted(self) -> None:
        out = _service(ListTransport(5, muted=5)).panorama(so_nao_lidas=True)
        self.assertNotIn("Nenhuma história não lida", out)
        self.assertIn("As histórias não lidas deste período estão silenciadas.", out)


class SleepingTransport(SpyTransport):
    """Every saved-stories page takes `work` seconds and, like the real transport, not past its deadline."""

    def __init__(self, work: float) -> None:
        super().__init__()
        self.work = work

    def get_entries(self, deadline: float, **kwargs) -> dict:
        left = deadline - time.monotonic()
        time.sleep(max(0.0, min(self.work, left)))
        if left < self.work:
            raise TimeoutError("question deadline exceeded")
        return super().get_entries(deadline, **kwargs)


class ServerDeadlineTests(unittest.TestCase):
    def _serve(self, transport: SpyTransport, *, deadline: float, min_run: float, max_waiting: int = 12) -> str:
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        path = os.path.join(tmp, "gk.sock")
        svc = GatekeeperService(transport, clock=lambda: NOW, deadline_seconds=deadline)
        server = GatekeeperServer(path, make_handler(svc), max_workers=1)
        server.question_seconds, server.min_run_seconds, server.max_waiting = deadline, min_run, max_waiting
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return path

    @staticmethod
    def _ask(path: str, results: list, *, timeout: float = 10.0) -> None:
        started = time.monotonic()
        with socket.socket(socket.AF_UNIX) as sock:
            sock.settimeout(timeout)
            sock.connect(path)
            sock.sendall(b"GET /salvas HTTP/1.0\r\n\r\n")
            answer = b""
            while piece := sock.recv(65536):
                answer += piece
        results.append((int(answer.split()[1]), time.monotonic() - started))

    def _at_once(self, path: str, count: int) -> list[tuple[int, float]]:
        results: list[tuple[int, float]] = []
        threads = [threading.Thread(target=self._ask, args=(path, results)) for _ in range(count)]
        for thread in threads:
            thread.start()
            time.sleep(0.02)  # keep the order of arrival
        for thread in threads:
            thread.join(timeout=20)
        return results

    def test_five_questions_at_once_none_ends_after_its_deadline(self) -> None:
        path = self._serve(SleepingTransport(0.8), deadline=3.0, min_run=0.8)
        results = self._at_once(path, 5)
        self.assertEqual(len(results), 5)
        for status, elapsed in results:
            self.assertLess(elapsed, 3.5, results)
        self.assertEqual(sorted(status for status, _ in results), [200, 200, 200, 503, 503], results)
        later: list = []
        self._ask(path, later)
        self.assertEqual(later[0][0], 200)

    def test_a_question_that_gets_its_slot_has_only_what_remains(self) -> None:
        path = self._serve(SleepingTransport(1.2), deadline=3.0, min_run=0.1)
        results = self._at_once(path, 3)
        self.assertEqual(sorted(status for status, _ in results), [200, 200, 502], results)
        for _status, elapsed in results:
            self.assertLess(elapsed, 3.5, results)

    def test_a_full_server_answers_busy_at_once_and_the_accept_loop_never_waits(self) -> None:
        release = threading.Event()
        self.addCleanup(release.set)

        class Held(SpyTransport):
            def get_entries(self, deadline: float, **kwargs) -> dict:
                release.wait(10)
                return super().get_entries(deadline, **kwargs)

        path = self._serve(Held(), deadline=20.0, min_run=0.5, max_waiting=1)
        held: list = []
        first_two = [threading.Thread(target=self._ask, args=(path, held)) for _ in range(2)]
        for thread in first_two:  # one takes the slot, one waits for it
            thread.start()
            time.sleep(0.1)
        silent = socket.socket(socket.AF_UNIX)  # connects and asks nothing
        self.addCleanup(silent.close)
        silent.connect(path)
        busy: list = []
        self._ask(path, busy, timeout=3)
        self.assertEqual(busy[0][0], 503)
        self.assertLess(busy[0][1], 0.5)
        release.set()
        for thread in first_two:
            thread.join(timeout=10)
        self.assertEqual([status for status, _ in held], [200, 200])

    def test_a_burst_of_silent_connections_cannot_pile_up_threads(self) -> None:
        path = self._serve(SpyTransport(), deadline=20.0, min_run=0.5, max_waiting=1)
        before = threading.active_count()
        peak = 0
        silent = []
        for _ in range(100):  # each asks nothing: two are let in, the others wait for the busy answer
            sock = socket.socket(socket.AF_UNIX)
            self.addCleanup(sock.close)
            sock.connect(path)
            silent.append(sock)
            time.sleep(0.002)
            peak = max(peak, threading.active_count() - before)
        self.assertGreater(peak, 10)
        self.assertLessEqual(peak, 2 + MAX_BUSY_ANSWERS)
        for sock in silent:
            sock.close()
        time.sleep(0.2)
        later: list = []
        self._ask(path, later)
        self.assertEqual(later[0][0], 200)

    def test_a_question_with_5_s_left_still_reads_its_first_page(self) -> None:
        class Strict(SpyTransport):
            def get_entries(self, deadline: float, **kwargs) -> dict:
                if deadline <= time.monotonic():
                    raise TimeoutError("question deadline exceeded")
                return super().get_entries(deadline, **kwargs)

        svc = GatekeeperService(Strict(), clock=lambda: NOW, deadline_seconds=5.0)
        self.assertIn("Panorama", svc.panorama())


class OneStoryCannotEmptyAnAnswerTests(unittest.TestCase):
    def test_a_45000_character_title_and_the_other_18_stories_still_come(self) -> None:
        t = ListTransport(19)
        t.entries[0]["title"] = "Título " + "x" * 45_000
        out = _service(t).panorama()
        self.assertEqual(sum(1 for line in out.splitlines() if "— Jornal A" in line), 19)
        self.assertIn("x…»", out)
        self.assertLess(max(len(line) for line in out.splitlines()), 500)

    def test_long_source_folder_names_and_links_are_cut(self) -> None:
        entry = _story(1, url="https://example.invalid/" + "é" * 4000)
        entry["feed"] = {"id": 10, "title": "F" * 50_000, "category": {"id": 1, "title": "P" * 50_000}}
        story = reduce_entry(entry)
        self.assertEqual((len(story.source), len(story.folder)), (120, 120))
        self.assertEqual(story.link, "")  # a link that long is dropped, never cut into another address

    def test_hostile_markup_is_cleaned_in_linear_time(self) -> None:
        for piece in ("<a", "<p", "<!--", "<script", "<script>", "</a"):
            with self.subTest(piece):
                hostile = piece * (200_000 // len(piece))
                for clean in (
                    lambda: clean_inline_text(hostile),
                    lambda: html_to_plain_text(hostile, keep_paragraphs=True),
                    lambda: reduce_entry(_story(1, title=hostile)),
                    lambda: reduce_entry(_story(1, content=hostile)),
                ):
                    started = time.monotonic()
                    clean()
                    self.assertLess(time.monotonic() - started, 0.5)

    def test_markup_still_comes_out_as_before(self) -> None:
        self.assertEqual(clean_inline_text('a<script x="1">no</SCRIPT>b<style>c</style>d'), "a b d")
        self.assertEqual(clean_inline_text("a<!-- x > y -->b<!-->c-->d"), "a b d")
        self.assertEqual(clean_inline_text('<a title="x<y">link</a> <script> solto'), "link solto")

    def test_a_numeric_reference_of_thousands_of_digits_does_not_fail_the_question(self) -> None:
        body = "antes &#" + "1" * 5000 + "; depois &#" + "0" * 5000 + "65;"
        self.assertEqual(clean_inline_text(body), "antes \ufffd depois A")
        self.assertIsNotNone(reduce_entry(_story(1, content=body)))


_START = """
import logging
from services.news_mcp import connector
import uvicorn

def run(self, sockets=None):  # the real start-up up to the moment the server would serve
    self.started = True
    logging.getLogger("mcp.server.lowlevel").error("pergunta %s", "segredo")
    logging.getLogger().warning("raiz segredo", stack_info=True)
    try:
        raise RuntimeError("segredo no traceback")
    except RuntimeError:
        logging.getLogger("uvicorn.error").exception("uvicorn segredo")

uvicorn.Server.run = run
connector.main([])
"""


class ManySourcesTests(unittest.TestCase):
    def test_a_folder_too_long_for_the_answer_still_lists_its_first_sources(self) -> None:
        transport = SpyTransport()
        model = transport.feeds[0]
        transport.feeds = [
            {**model, "id": 1000 + i, "title": f"Fonte {i:04d} " + "x" * 100, "parsing_error_count": 9 if i == 777 else 0}
            for i in range(900)
        ]
        for out in (_service(transport).fontes(), _service(transport).fontes(pasta=model["category"]["title"])):
            self.assertLessEqual(len(out.encode("utf-8")), 40 * 1024)
            listed = [line for line in out.splitlines() if line.startswith("- ")]
            self.assertGreater(len(listed), 100)
            self.assertIn("Fonte 0777", listed[0])  # the one with an error comes first
            self.assertIn(f"mostrando {len(listed)} de 900", out)


class RealStartUpLogTests(unittest.TestCase):
    def test_a_foreign_record_prints_level_and_logger_name_only(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            key = Path(tmp) / "key"
            key.write_text("K" * 48, encoding="ascii")
            env = {**os.environ, "NEWS_MCP_KEY_FILE": str(key), "PYTHONPATH": str(_REPO), "PYTHONDONTWRITEBYTECODE": "1"}
            env.pop("NEWS_MCP_SOCKET", None)
            done = subprocess.run(
                [sys.executable, "-c", _START], cwd=tmp, env=env, capture_output=True, text=True, timeout=60
            )
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(
            [line.strip() for line in (done.stdout + done.stderr).splitlines()],
            ["ERROR mcp.server.lowlevel", "WARNING root", "ERROR uvicorn.error"],
        )


if __name__ == "__main__":
    unittest.main()
