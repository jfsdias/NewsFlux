"""Invented feed fixtures. Every headline, outlet and host here is fictional (example-style hosts only)."""
from __future__ import annotations

from services.content_fallback.http_client import HTTPResponse


def item(title, source="Example Daily", url="https://www.example-news.test", link=None, pub="Fri, 11 Dec 2026 02:28:54 GMT",
         guid=None):
    link = link or f"https://news.google.com/rss/articles/{abs(hash((title, source))) % 10**12}?oc=5"
    source_xml = "" if source is None else f'<source url="{url}">{source}</source>'
    pub_xml = "" if pub is None else f"<pubDate>{pub}</pubDate>"
    guid_xml = "" if guid is None else f'<guid isPermaLink="false">{guid}</guid>'
    return (f"<item><title>{title}</title><link>{link}</link>{guid_xml}{pub_xml}"
            f"<description>&lt;ol&gt;&lt;li&gt;related&lt;/li&gt;&lt;/ol&gt;</description>{source_xml}</item>")


def feed(*items, encoding="UTF-8", declaration=True):
    head = f'<?xml version="1.0" encoding="{encoding}" standalone="yes"?>' if declaration else ""
    return (head + '<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>'
            "<title>Invented edition</title><link>https://news.google.com/?hl=en-US</link>"
            + "".join(items) + "</channel></rss>")


def response(body: bytes, status=200, headers=None, url="https://news.google.com/rss"):
    return HTTPResponse(status, {"content-type": "application/xml; charset=utf-8", **(headers or {})}, body, url)
