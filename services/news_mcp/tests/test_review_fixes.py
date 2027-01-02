"""Tests for review 1 of the news-mcp connector (partial answers, honest states, bounded caches)."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from services.news_mcp import text as text_module
from services.news_mcp.gatekeeper import (
    CACHE_TTL_SECONDS,
    MAX_CACHED_WINDOWS,
    SAVED_LINKS_FEED_URL,
    GatekeeperService,
    UpstreamError,
)
from services.news_mcp.text import (
    ReducedStory,
    format_story_block,
    normalize_mute_text,
)
from services.news_mcp.tests.test_gatekeeper import SpyTransport

NOW = 1_800_014_400.0  # 2027-01-15T12:00:00Z


def _entry(i: int, feed_id: int = 10, title: str | None = None, content: str = "texto", status: str = "unread", starred: bool = False) -> dict:
    return {
        "id": i,
        "feed_id": feed_id,
        "title": title or f"História {i}",
        "status": status,
        "starred": starred,
        "url": f"https://example.invalid/{i}",
        "published_at": "2027-01-15T11:00:00Z",
        "content": content,
        "feed": {"id": feed_id, "title": f"Fonte {feed_id}", "category": {"id": 1, "title": "Brasil"}},
    }


def _mute_item() -> dict:
    return {"kind": "mute", "key": "source:40", "rev": 1, "at": 1, "value": {"id": "m1", "kind": "source", "feedId": 40, "title": "Blog Silenciado", "createdAt": 1, "expiresAt": None}}


class PagedTransport(SpyTransport):
    """Period pages come from a big list with a fake Miniflux total; later pages can fail."""

    def __init__(self, *, total: int = 9800, n_entries: int = 250, fail_from_offset: int | None = None) -> None:
        super().__init__()
        self.fake_total = total
        self.big_entries = [_entry(1000 + i, feed_id=10 + (i % 5)) for i in range(n_entries)]
        self.fail_from_offset = fail_from_offset

    def get_entries(self, deadline: float, **kwargs) -> dict:
        self.calls.append(("GET:/v1/entries", kwargs))
        is_period = (
            kwargs.get("published_after") is not None
            and kwargs.get("published_before") is None
            and kwargs.get("search") is None
            and kwargs.get("starred") is None
            and kwargs.get("feed_id") is None
        )
        if not is_period:
            return super().get_entries(deadline, **kwargs)
        offset = kwargs.get("offset", 0)
        if self.fail_from_offset is not None and offset >= self.fail_from_offset:
            raise UpstreamError("page failed")
        limit = kwargs.get("limit", 100)
        return {"total": self.fake_total, "entries": self.big_entries[offset : offset + limit]}


class BuscarTransport(SpyTransport):
    """Many search hits; 25 of them in two similarly named sources; later search pages can fail."""

    def __init__(self, *, fail_search_from_offset: int | None = None) -> None:
        super().__init__()
        self.fail_search_from_offset = fail_search_from_offset
        self.feeds = self.feeds + [
            {"id": 60, "title": "Dupla Um", "category": {"id": 1, "title": "Brasil"}, "parsing_error_count": 0, "disabled": False},
            {"id": 61, "title": "Dupla Dois", "category": {"id": 1, "title": "Brasil"}, "parsing_error_count": 0, "disabled": False},
        ]
        dupla = [_entry(3000 + i, feed_id=60 + (i % 2), title=f"Reforma na dupla {i}") for i in range(25)]
        outras = [_entry(2000 + i, feed_id=10, title=f"Reforma verslag {i}") for i in range(135)]
        self.entries = dupla + outras + self.entries

    def get_entries(self, deadline: float, **kwargs) -> dict:
        if kwargs.get("search") and self.fail_search_from_offset is not None and kwargs.get("offset", 0) >= self.fail_search_from_offset:
            raise UpstreamError("search page failed")
        return super().get_entries(deadline, **kwargs)


class SalvasFailTransport(SpyTransport):
    """Starred page 1 is full (100 scanned) but yields only 30 valid stories, so page 2 is requested and fails."""

    def __init__(self) -> None:
        super().__init__()
        invalid = {"feed_id": 10, "title": "sem id", "status": "unread", "starred": True, "url": "https://example.invalid/x", "published_at": "2027-01-15T11:00:00Z", "content": "x", "feed": {"id": 10, "title": "Jornal A", "category": {"id": 1, "title": "Brasil"}}}
        self.entries = [invalid] * 70 + [_entry(4000 + i, feed_id=20, starred=True, title=f"Salva {i}" if i else "Salva válida") for i in range(30)]

    def get_entries(self, deadline: float, **kwargs) -> dict:
        if kwargs.get("starred") is True and kwargs.get("offset", 0) > 0:
            raise UpstreamError("saved page failed")
        return super().get_entries(deadline, **kwargs)


class LerFailTransport(SpyTransport):
    def get_entry(self, deadline: float, entry_id: int) -> dict | None:
        if entry_id == 999:
            raise UpstreamError("entry read failed")
        return super().get_entry(deadline, entry_id)


class ProbeFailTransport(SpyTransport):
    def __init__(self, fail_feed_id: int = 50) -> None:
        super().__init__()
        self.fail_feed_id = fail_feed_id

    def get_entries(self, deadline: float, **kwargs) -> dict:
        if kwargs.get("feed_id") == self.fail_feed_id and kwargs.get("limit") == 1:
            self.calls.append(("GET:/v1/entries", kwargs))
            raise UpstreamError("probe failed")
        return super().get_entries(deadline, **kwargs)


class StalledCursorTransport(SpyTransport):
    """choices/sync answers more=True with a cursor that never advances."""

    def post_choices_sync(self, deadline: float, epoch: str | None, since: int) -> dict:
        self.calls.append(("POST:/api/reading-signals/v1/choices/sync", {"epoch": epoch, "since": since}))
        if self.choices_down:
            raise UpstreamError("choices unavailable")
        return {"schema": 1, "epoch": "ep1", "cursor": since, "more": True, "items": [_mute_item()], "conflicts": [], "refused": []}


class EpochChangeTransport(SpyTransport):
    """choices/sync changes the epoch between pages."""

    def __init__(self) -> None:
        super().__init__()
        self._page = 0

    def post_choices_sync(self, deadline: float, epoch: str | None, since: int) -> dict:
        self.calls.append(("POST:/api/reading-signals/v1/choices/sync", {"epoch": epoch, "since": since}))
        self._page += 1
        return {
            "schema": 1,
            "epoch": "ep1" if self._page == 1 else "ep2",
            "cursor": self._page,
            "more": True,
            "items": [_mute_item()],
            "conflicts": [],
            "refused": [],
        }


class BuscarPartialScanTransport(SpyTransport):
    """Search page 0 is full (100 entries) but every one is invalid, so page 1 (offset 100) is requested and fails."""

    def __init__(self) -> None:
        super().__init__()
        invalid = {
            "feed_id": 10,
            "title": "reforma sem id",
            "status": "unread",
            "starred": False,
            "url": "https://example.invalid/x",
            "published_at": "2027-01-15T11:00:00Z",
            "content": "reforma",
            "feed": {"id": 10, "title": "Jornal A", "category": {"id": 1, "title": "Brasil"}},
        }
        self.entries = [invalid] * 100 + [_entry(5000 + i, feed_id=20, title=f"Reforma certa {i}") for i in range(60)]

    def get_entries(self, deadline: float, **kwargs) -> dict:
        if kwargs.get("search") and kwargs.get("offset", 0) >= 100:
            raise UpstreamError("search page failed")
        return super().get_entries(deadline, **kwargs)


class PartialAnswersTests(unittest.TestCase):
    def test_panorama_partial_when_a_later_page_fails_and_window_not_cached(self) -> None:
        transport = PagedTransport(total=9800, n_entries=250, fail_from_offset=100)
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.panorama()
        first_line = out.splitlines()[0]
        self.assertIn("lidas 100 de 9.800 histórias; peça um período menor ou uma pasta", first_line)
        self.assertIn("100 histórias", first_line)
        self.assertEqual(len(svc._windows), 0)  # an incomplete window is not kept in the cache

    def test_panorama_partial_when_the_page_budget_ends(self) -> None:
        transport = PagedTransport(total=250, n_entries=250)
        state = {"t": 100.0}

        def mono() -> float:
            state["t"] += 10.0
            return state["t"]

        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=mono)
        out = svc.panorama()
        first_line = out.splitlines()[0]
        self.assertIn("lidas 100 de 250 histórias; peça um período menor ou uma pasta", first_line)
        self.assertEqual(len(svc._windows), 0)

    def test_panorama_fails_only_when_not_even_the_first_page_came(self) -> None:
        transport = PagedTransport(total=9800, n_entries=250, fail_from_offset=0)
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        with self.assertRaises(UpstreamError):
            svc.panorama()

    def test_buscar_partial_when_a_later_page_fails_and_counts_say_what_was_examined(self) -> None:
        transport = BuscarPartialScanTransport()
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.buscar(texto="reforma")
        header = out.splitlines()[0]
        self.assertIn("leitura parcial: 100 examinadas", header)
        self.assertIn("0 não lidas entre as 100 examinadas", header)  # unread and muted counts say what was examined
        self.assertIn("0 silenciadas entre as 100 examinadas", header)

    def test_buscar_multisource_without_failure_says_only_what_is_known(self) -> None:
        transport = BuscarTransport()
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.buscar(texto="reforma", fonte="dupla")
        header = out.splitlines()[0]
        self.assertIn("de 25 encontradas nas 2 fontes pedidas", header)
        self.assertNotIn("de 163 encontradas", header)

    def test_buscar_fails_only_when_the_first_page_fails(self) -> None:
        transport = BuscarTransport(fail_search_from_offset=0)
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        with self.assertRaises(UpstreamError):
            svc.buscar(texto="reforma")

    def test_salvas_partial_when_a_later_page_fails(self) -> None:
        transport = SalvasFailTransport()
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.salvas(limite=50)
        header = out.splitlines()[0]
        self.assertIn("leitura parcial: 100 de 100 examinadas", header)
        self.assertIn("Salva válida", out)

    def test_ler_one_story_failing_says_so_and_the_others_come(self) -> None:
        transport = LerFailTransport()
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.ler(ids=[101, 999])
        self.assertIn("id 999: não foi possível ler agora", out)
        self.assertIn("1 não pôde ser lida agora", out.splitlines()[0])
        self.assertIn("Reforma aprovada", out)  # the other story still comes
        self.assertIn("INÍCIO DO TEXTO DE TERCEIROS", out)


class HonestStatesTests(unittest.TestCase):
    def test_fontes_failed_probe_is_unknown_not_cached_and_never_silent(self) -> None:
        transport = ProbeFailTransport(fail_feed_id=50)
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.fontes()
        header = out.splitlines()[0]
        self.assertIn("1 sem resposta agora", header)
        line = next(l for l in out.splitlines() if "Feed Quebrado" in l)
        self.assertIn("última história: sem resposta agora", line)
        self.assertNotIn("silenciosa", line)
        self.assertNotIn("nunca publicou", line)
        self.assertNotIn(50, svc._last_story_cache)  # unknown is never cached
        probes_before = sum(1 for name, kw in transport.calls if name == "GET:/v1/entries" and kw.get("feed_id") == 50)
        svc.fontes()
        probes_after = sum(1 for name, kw in transport.calls if name == "GET:/v1/entries" and kw.get("feed_id") == 50)
        self.assertGreater(probes_after, probes_before)  # the failed probe is retried, not served from cache

    def test_fontes_the_paused_holder_of_saved_links_is_not_a_problem(self) -> None:
        transport = SpyTransport()
        category = {"id": 1, "title": "Brasil"}
        transport.feeds += [
            {"id": 61, "title": "Saved links", "category": category, "disabled": True, "feed_url": SAVED_LINKS_FEED_URL},
            {"id": 62, "title": "Fonte Parada", "category": category, "disabled": True, "feed_url": "https://example.invalid/rss"},
        ]
        out = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0).fontes()
        self.assertIn("2 com erro", out.splitlines()[0])  # Feed Quebrado and Fonte Parada
        self.assertNotIn("desativada", next(l for l in out.splitlines() if "Saved links" in l))
        self.assertIn("desativada", next(l for l in out.splitlines() if "Fonte Parada" in l))

    def test_temas_counts_the_whole_folder_muted_included(self) -> None:
        transport = SpyTransport()
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        temas_out = svc.temas()
        # entry 104 is muted (source mute on feed 40) but still counts in its folder, like the 7d average does
        self.assertIn("## Tecnologia — 1 história", temas_out)
        panorama_out = svc.panorama()
        self.assertIn("3 histórias em 1 grupo", panorama_out)
        self.assertIn("1 silenciada", panorama_out.splitlines()[0])

    def test_temas_says_comparison_unavailable_when_the_period_is_incomplete(self) -> None:
        transport = PagedTransport(total=250, n_entries=250, fail_from_offset=100)
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.temas()
        self.assertIn("comparação indisponível", out)
        self.assertNotIn("média 7d:", out)

    def test_mutes_not_applied_when_the_cursor_does_not_advance(self) -> None:
        transport = StalledCursorTransport()
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.panorama()
        self.assertIn("filtros de silêncio indisponíveis — não aplicados", out.splitlines()[0])
        self.assertNotIn("silenciada", out.splitlines()[0])
        svc.panorama()
        choices_calls = sum(1 for name, _ in transport.calls if name == "POST:/api/reading-signals/v1/choices/sync")
        self.assertEqual(choices_calls, 2)  # an incomplete mute list is not cached

    def test_mutes_not_applied_when_the_epoch_changes_mid_sync(self) -> None:
        transport = EpochChangeTransport()
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: 100.0)
        out = svc.panorama()
        self.assertIn("filtros de silêncio indisponíveis — não aplicados", out.splitlines()[0])
        self.assertNotIn("silenciada", out.splitlines()[0])


class BoundedCachesTests(unittest.TestCase):
    def test_windows_cache_keeps_at_most_16_and_drops_expired(self) -> None:
        transport = SpyTransport()
        now = [100.0]
        svc = GatekeeperService(transport, clock=lambda: NOW, monotonic=lambda: now[0])
        for horas in range(1, 25):
            svc.panorama(horas=horas)
        self.assertLessEqual(len(svc._windows), MAX_CACHED_WINDOWS)
        now[0] += CACHE_TTL_SECONDS + 1.0
        svc.panorama(horas=48)
        self.assertLessEqual(len(svc._windows), MAX_CACHED_WINDOWS)
        for _key, (ts, _ids, _total) in svc._windows.items():
            self.assertLessEqual(now[0] - ts, CACHE_TTL_SECONDS)


class TextFixTests(unittest.TestCase):
    def test_plus_n_fontes_counts_distinct_sources_not_stories(self) -> None:
        def story(sid: int, feed_id: int, source: str) -> ReducedStory:
            return ReducedStory(
                id=sid,
                feed_id=feed_id,
                title=f"Story {sid}",
                source=source,
                folder="Geral",
                published_at="2027-01-01T12:00:00Z",
                published_ts=1_800_000_000.0,
                read=False,
                saved=False,
                link=f"https://example.invalid/{sid}",
                excerpt="Resumo",
                completo=True,
                body_len=900,
                mute_text=f"story {sid}",
            )

        face = story(1, 10, "Fonte A")
        others = [story(2, 20, "Fonte B"), story(3, 21, "Fonte B"), story(4, 30, "Fonte C")]
        lines = format_story_block(1, face, others=others)
        self.assertEqual(lines[1], "   +2 fontes: Fonte B, Fonte C (+1 história)")

        same_source = format_story_block(1, face, others=[story(5, 11, "Fonte A")])
        self.assertEqual(same_source[1], "   +1 história da mesma fonte")

    def test_no_precomputed_combining_marks_table(self) -> None:
        # The old module walked 1.1M code points at import (the health check imports it every minute).
        self.assertFalse(hasattr(text_module, "_COMBINING_MARKS_TABLE"))
        self.assertEqual(normalize_mute_text("Café Society ÀÉîõü"), "cafe society aeiou")


class PackagingTests(unittest.TestCase):
    def test_requirements_hash_pinned_dockerfile_and_ci_step(self) -> None:
        pkg = Path(text_module.__file__).resolve().parent
        root = pkg.parent.parent
        req = (pkg / "requirements.txt").read_text(encoding="utf-8")
        dockerfile = (pkg / "Dockerfile").read_text(encoding="utf-8")
        workflow = (root / ".github" / "workflows" / "quality.yaml").read_text(encoding="utf-8")

        headers = re.findall(r"(?m)^([A-Za-z0-9_.\-]+)==[^\s]+", req)
        self.assertGreaterEqual(len(headers), 5)  # direct deps plus the whole transitive tree
        blocks: list[list[str]] = []
        for line in req.splitlines():
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            if not line[0].isspace():
                blocks.append([line])
            elif blocks:
                blocks[-1].append(line)
        self.assertEqual(len(blocks), len(headers))
        for block in blocks:
            self.assertRegex(block[0], r"^[A-Za-z0-9_.\-]+==[^\s]+ ?\\?$")
            self.assertTrue(any("--hash=sha256:" in l for l in block), f"no hash in {block[0]}")

        self.assertTrue(dockerfile.startswith("FROM python:3.12-slim@sha256:"))
        install_lines = [l for l in dockerfile.splitlines() if "pip install" in l]
        self.assertTrue(install_lines)
        self.assertIn("--require-hashes", install_lines[0])
        self.assertIn("--only-binary=:all:", install_lines[0])

        self.assertIn("--require-hashes --requirement services/news_mcp/requirements.txt", workflow)


if __name__ == "__main__":
    unittest.main()
