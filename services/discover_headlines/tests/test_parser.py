from __future__ import annotations

import unittest

from services.discover_headlines.parser import FeedParseError, MAX_DOCUMENT_BYTES, parse_feed
from services.discover_headlines.tests.support import feed, item


def parse(text_or_bytes, **kwargs):
    body = text_or_bytes.encode("utf-8") if isinstance(text_or_bytes, str) else text_or_bytes
    return parse_feed(body, topic=kwargs.pop("topic", "TOP"), region=kwargs.pop("region", "WORLD"),
                      lang=kwargs.pop("lang", "en-US"), **kwargs)


class ParserTests(unittest.TestCase):
    def test_extracts_source_strips_suffix_and_keeps_the_google_link(self):
        link = "https://news.google.com/rss/articles/CBMiInvented123?oc=5"
        items = parse(feed(item("Harbor bridge reopens after repairs - Example Daily", link=link, guid="CBMiInvented123")))
        self.assertEqual(len(items), 1)
        got = items[0]
        self.assertEqual(got["title"], "Harbor bridge reopens after repairs")
        self.assertEqual(got["source_name"], "Example Daily")
        self.assertEqual(got["source_url"], "https://www.example-news.test")
        self.assertEqual(got["source_host"], "example-news.test")
        self.assertEqual(got["link"], link)
        self.assertEqual(got["published_at"], "2026-12-11T02:28:54Z")
        self.assertEqual((got["topic"], got["region"], got["lang"]), ("TOP", "WORLD", "en-US"))
        self.assertRegex(got["id"], r"^[0-9a-f]{24}$")
        self.assertEqual(set(got), {"id", "title", "source_name", "source_url", "source_host", "link",
                                    "published_at", "topic", "region", "lang"})

    def test_title_without_the_suffix_is_kept_whole(self):
        self.assertEqual(parse(feed(item("A - B headline")))[0]["title"], "A - B headline")

    def test_html_is_stripped_and_entities_decoded(self):
        items = parse(feed(item("Caf&amp;eacute; &lt;b&gt;opens&lt;/b&gt; &amp;amp; grows - Ex &amp;amp; Co",
                                source="Ex &amp;amp; Co")))
        self.assertEqual(items[0]["title"], "Café opens & grows")
        self.assertEqual(items[0]["source_name"], "Ex & Co")

    def test_xml_declaration_encoding_is_honoured(self):
        for encoding in ("ISO-8859-1", "windows-1252"):
            with self.subTest(encoding):
                body = feed(item("Ação no porto - Jornal Exemplo", source="Jornal Exemplo"), encoding=encoding)
                items = parse(body.encode(encoding))
                self.assertEqual(items[0]["title"], "Ação no porto")

    def test_bom_and_missing_declaration_default_to_utf8(self):
        self.assertEqual(len(parse(b"\xef\xbb\xbf" + feed(item("One - Example Daily")).encode())), 1)
        self.assertEqual(len(parse(feed(item("One - Example Daily"), declaration=False))), 1)

    def test_unknown_or_wrong_encoding_is_refused(self):
        with self.assertRaises(FeedParseError):
            parse(feed(item("x")).replace("UTF-8", "x-invented-charset"))
        with self.assertRaises(FeedParseError):
            parse("<?xml version='1.0' encoding='UTF-8'?>".encode() + b"<rss>\xff\xfe</rss>")

    def test_dtds_and_entity_expansion_are_refused(self):
        laughs = ('<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]>'
                  '<rss><channel><item><title>&lol2;</title></item></channel></rss>')
        external = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss>&x;</rss>'
        for body in (laughs, external, feed(item("x")).replace("<rss", "<!doctype rss><rss", 1)):
            with self.subTest(body[:40]):
                with self.assertRaises(FeedParseError) as ctx:
                    parse(body)
                self.assertEqual(str(ctx.exception), "dtd_refused")
        with self.assertRaises(FeedParseError):
            parse(feed(item("Undefined &invented; entity")))

    def test_items_are_capped_at_fifty(self):
        items = parse(feed(*[item(f"Story {n} - Example Daily") for n in range(80)]))
        self.assertEqual(len(items), 50)
        self.assertEqual(len(parse(feed(*[item(f"S{n}") for n in range(10)]), limit=3)), 3)

    def test_unsafe_or_incomplete_items_are_skipped(self):
        items = parse(feed(
            item("Script link", link="javascript:alert(1)"),
            item("Other host link", link="https://news.example-redirect.test/rss/articles/x"),
            item("Plain http link", link="http://news.google.com/rss/articles/x"),
            item("No source", source=None),
            item("Credentials", url="https://user:pass@example-news.test"),
            item("Bad scheme", url="ftp://example-news.test"),
            item(""),
            item("Kept - Example Daily"),
        ))
        self.assertEqual([i["title"] for i in items], ["Kept"])

    def test_missing_or_invalid_dates_are_null(self):
        items = parse(feed(item("No date", pub=None), item("Bad date", pub="yesterday")))
        self.assertEqual([i["published_at"] for i in items], [None, None])

    def test_non_rss_documents_are_refused(self):
        for body in ("<html><body>hi</body></html>", "<rss></rss>", "not xml at all", ""):
            with self.subTest(body):
                with self.assertRaises(FeedParseError):
                    parse(body)
        with self.assertRaises(FeedParseError):
            parse(b" " * (MAX_DOCUMENT_BYTES + 1))


if __name__ == "__main__":
    unittest.main()
