from __future__ import annotations

import unittest
from array import array
from heapq import heappush
from types import SimpleNamespace
from unittest.mock import patch

from services.story_ranker import background, server
from services.story_ranker.core import AffinityValidationError
from services.story_ranker.follow import MAX_CHAPTERS, Week, title_words, validate_follow
from services.story_ranker.tests import test_same_story as index_fixtures

DAY = index_fixtures.DAY
NOW = index_fixtures.NOW
entry = index_fixtures.entry
ALIKE, CLOSE, FAR = (1.0, 0.0), (0.56, 0.8285), (0.54, 0.8417)


def piece(number, title, hours=0.0, vector=ALIKE, feed=None):
    return SimpleNamespace(slot=number, vector=vector and array("f", vector), row={
        "id": number, "feed_id": feed or number, "published_ts": NOW + hours * 3600, "published_at": "", "title": title})


def chapters(first, *others, links=()):
    """The ids gathered. Each link is (slot, slot, score) and is stored on both sides, as the index does."""
    sides = {}
    for left, right, score in links:
        sides.setdefault(left, []).append((right, score, 0.7))
        sides.setdefault(right, []).append((left, score, 0.7))
    week = Week([*others, first], lambda slot: sides.get(slot, ()))
    return [row["id"] for row in week.chapters(first)]


class RuleTests(unittest.TestCase):
    def setUp(self):
        self.first = piece(1, "Gol informa vazamento de dados de clientes")

    def test_two_rare_words_in_common_bring_a_piece_of_any_source(self):
        self.assertEqual(chapters(
            self.first,
            piece(2, "Procon cobra a Gol pelo vazamento", 2),
            piece(3, "GOL: novo VAZAMENTO é investigado", 1, feed=1),
            piece(4, "Gol abre rota para Lisboa", 3)), [3, 2])

    def test_words_of_every_day_are_not_rare(self):
        noise = [piece(100 + i, f"Gol e vazamento no texto {i}", -5) for i in range(4)]
        late = piece(2, "Procon cobra a Gol pelo vazamento", 2)
        self.assertEqual(chapters(self.first, late), [2])
        # Six titles have both words now, and a small week calls rare what five have.
        self.assertEqual(chapters(self.first, late, *noise[1:]), [2])
        self.assertEqual(chapters(self.first, late, *noise), [])
        # In a week of 900, six titles are still few.
        filler = [piece(1000 + i, f"Assunto{i}", -5) for i in range(900)]
        self.assertEqual(chapters(self.first, late, *noise, *filler), [2])

    def test_the_same_words_about_something_else_stay_out(self):
        title = "Procon cobra a Gol pelo vazamento"
        self.assertEqual(chapters(self.first, piece(2, title, 1, CLOSE)), [2])
        self.assertEqual(chapters(self.first, piece(2, title, 1, FAR)), [])
        self.assertEqual(chapters(self.first, piece(2, title, 1, vector=None)), [])
        self.assertEqual(chapters(piece(1, self.first.row["title"], vector=None), piece(2, title, 1)), [])

    def test_a_strong_link_to_any_piece_gathered_brings_the_next(self):
        others = [piece(2, "Anac pede explicações", 1, FAR), piece(3, "Companhia se defende", 2, FAR),
                  piece(4, "Multa milionária", 3, FAR)]
        self.assertEqual(chapters(self.first, *others, links=[(1, 2, 3.0), (2, 3, 6.0), (3, 4, 2.99)]), [2, 3])

    def test_nothing_older_and_no_way_back_in_time(self):
        others = [piece(2, "Antes de tudo", -1, FAR), piece(3, "Depois", 5, FAR), piece(4, "No meio", 2, FAR)]
        # 4 is only linked to 3, which came later: on the day of 4 nothing said that it belonged.
        self.assertEqual(chapters(self.first, *others, links=[(1, 2, 9), (1, 3, 9), (3, 4, 9)]), [3])
        self.assertEqual(chapters(piece(5, "Gol e vazamento", 0.1), self.first), [])

    def test_pieces_of_the_same_minute_belong_whatever_their_ids(self):
        first = piece(20, "Anúncio")
        others = [piece(10, "Outra fonte", 0, FAR), piece(30, "Depois", 1, FAR)]
        self.assertEqual(chapters(first, *others, links=[(20, 10, 5), (10, 30, 5)]), [10, 30])

    def test_a_named_piece_brings_its_links_but_not_its_own_names(self):
        others = [piece(2, "Gol: vazamento atinge Smiles e Delta", 1), piece(3, "Anac se pronuncia", 2, FAR),
                  piece(4, "Smiles e Delta mudam regras", 3)]
        self.assertEqual(chapters(self.first, *others, links=[(2, 3, 3.0)]), [2, 3])

    def test_a_dense_story_queues_each_piece_once(self):
        others = [piece(i, f"Capítulo {i}", i, FAR) for i in range(2, 32)]
        slots = [1, *(other.slot for other in others)]
        links = [(left, right, 5) for left in slots for right in slots if left < right]
        with patch("services.story_ranker.follow.heappush", wraps=heappush) as push:
            self.assertEqual(chapters(self.first, *others, links=links), slots[1:])
        self.assertEqual(push.call_count, 30)

    def test_a_link_to_a_piece_that_left_the_week_is_ignored(self):
        self.assertEqual(chapters(self.first, links=[(1, 9, 9)]), [])

    def test_a_crowded_story_keeps_the_newest(self):
        others = [piece(i, f"Capítulo {i}", i, FAR) for i in range(2, MAX_CHAPTERS + 12)]
        found = chapters(self.first, *others, links=[(1, other.slot, 5) for other in others])
        self.assertEqual(found, [other.slot for other in others][-MAX_CHAPTERS:])

    def test_words(self):
        self.assertEqual(title_words("Érika’s R$ 1,91 bi em 2026: GTA6, ação_x é já"), {"erika", "gta6", "acao"})


class RequestTests(unittest.TestCase):
    def test_validation(self):
        self.assertEqual(validate_follow({"follow": [3, 1]}), [3, 1])
        for payload, code in (({"follow": []}, "FOLLOW_COUNT"), ({"follow": list(range(1, 12))}, "FOLLOW_COUNT"),
                              ({"follow": [1, 1]}, "FOLLOW_DUPLICATE"), ({"follow": {}}, "FOLLOW_INVALID"), ({}, "FOLLOW_INVALID"), ([], "FOLLOW_INVALID"),
                              ({"follow": [1], "ids": [1]}, "FOLLOW_INVALID"),
                              *(({"follow": [value]}, "ID_INVALID") for value in (None, True, "1", 1.0, 0, -1, []))):
            with self.subTest(payload=payload), self.assertRaises(AffinityValidationError) as caught:
                validate_follow(payload)
            self.assertEqual(caught.exception.reason_code, code)

    def test_answers_of_the_index(self):
        source = index_fixtures.Source()
        home = background.HomeList(index_fixtures.fixtures.BASE, "fixture", http=source)
        index = index_fixtures.SameStoryIndex(home)
        self.assertEqual(index.follow(1, [1]), {"available": False, "reason_code": "INDEX_STARTING"})
        # Launch 1 and Launch 2 are one story; the third is linked to neither; the fourth came before.
        source.pages = [[entry(1, 9000), entry(2, 5000), entry(3, 4000), entry(4, 9001)]]
        models = index_fixtures.Models()
        models.vectors = {"Launch 3": [0, 1]}
        with patch.object(background, "read_private_key_file", return_value=index_fixtures.KEY):
            list(index.refresh(NOW))
        self.assertEqual(index.follow(2, [1]), {"available": False, "reason_code": "OTHER_ACCOUNT"})
        started = index.follow(1, [1, 99])
        self.assertEqual(started, {"available": True, "complete": False, "persistent_state": False,
                                   "stories": {"1": {"chapters": []}}})
        gate = server.InferenceGate(max_waiting=2, wait_seconds=3)
        while index.pending:
            index.step(models, gate)
        before = len(models.pairs), len(models.batches)
        answer = index.follow(1, [1, 2, 99])
        self.assertTrue(answer["complete"])
        self.assertEqual(answer["stories"], {
            "1": {"chapters": [{"id": 2, "feed_id": 2, "title": "Launch 2", "published_at": entry(2, 5000)["published_at"]}]},
            "2": {"chapters": []}})
        self.assertEqual((len(models.pairs), len(models.batches)), before)
        self.assertEqual(index.follow(1, [99])["stories"], {})


class EndpointTests(index_fixtures.EndpointTests):
    """The same address as the copies, told apart by the body: the proxy's rules stay as they are."""

    def test_off_and_auth_before_json(self):
        self.assertEqual(self.request({"follow": [1]}), (200, {"available": False, "reason_code": "INDEX_OFF"}))
        self.assertEqual(self.request({"follow": [1]}, key=None)[0], 401)

    def test_bad_requests_have_codes(self):
        self.assertEqual(self.request({"follow": []}), (400, {"reason_code": "FOLLOW_COUNT"}))
        self.assertEqual(self.request({"follow": [1], "ids": [1]}), (400, {"reason_code": "FOLLOW_INVALID"}))

    def test_live_snapshot_owner_only_during_inference(self):
        source = index_fixtures.Source()
        source.pages = [[entry(987654, 50), entry(2), entry(3)]]
        with patch.object(background, "PinnedHTTPClient", return_value=source), \
                patch.object(background, "read_private_key_file", return_value=index_fixtures.KEY):
            work = background.build(self.http.service, self.http.gate, index_fixtures.fixtures.BASE,
                                    {background.KEY_FILE_ENV: "key"})
            list(work.index.refresh(NOW))
        self.http.server.RequestHandlerClass = server.make_handler(
            auth=self.http.auth, settings=self.http.settings, service=self.http.service, gate=self.http.gate,
            background=work)
        models = index_fixtures.Models()
        while work.index.pending:
            work.index.step(models, self.http.gate)
        self.assertTrue(self.http.gate.acquire_idle())
        self.addCleanup(self.http.gate.release_idle)
        with self.assertLogs(server._LOGGER, "INFO") as logs:
            status, answer = self.request({"follow": [987654]})
            self.assertEqual(self.request({"follow": [987654]}, key="key-user-2"),
                             (200, {"available": False, "reason_code": "OTHER_ACCOUNT"}))
        self.assertEqual(status, 200)
        self.assertEqual([row["id"] for row in answer["stories"]["987654"]["chapters"]], [2, 3])
        for secret in ("987654", "Launch", index_fixtures.KEY, "key-user-1"):
            self.assertNotIn(secret, str(logs.output))


if __name__ == "__main__":
    unittest.main()
