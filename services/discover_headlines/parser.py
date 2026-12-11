"""Pure parser for Google News topic RSS. No I/O.

Safety: the document is decoded with the encoding its XML declaration names (or its BOM), and any DTD or
entity declaration is refused before parsing, so there is no entity expansion and no external entity. Only
the five predefined XML entities and character references are understood.
"""

from __future__ import annotations

import codecs
import hashlib
import html
import re
import xml.etree.ElementTree as ET
from datetime import timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit

MAX_ITEMS = 50
MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
MAX_TITLE_CHARS = 500
MAX_SOURCE_NAME_CHARS = 120
MAX_URL_CHARS = 2048
LINK_HOST = "news.google.com"

_DECLARATION = re.compile(rb"^\s*<\?xml\s[^>]*?encoding\s*=\s*[\"']([A-Za-z][A-Za-z0-9._-]{0,39})[\"']")
_DECLARATION_TEXT = re.compile(r"^\s*<\?xml\s.*?\?>", re.DOTALL)
_DTD = re.compile(r"<!\s*(DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)", re.IGNORECASE)
_TAG = re.compile(r"<[^>]*>")
_SPACE = re.compile(r"\s+")


class FeedParseError(ValueError):
    """The upstream document is not a feed this parser accepts. Messages are codes, never content."""


def detect_encoding(body: bytes) -> str:
    if body.startswith(codecs.BOM_UTF8):
        return "utf-8-sig"
    if body.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return "utf-16"
    match = _DECLARATION.match(body[:256])
    if not match:
        return "utf-8"
    name = match.group(1).decode("ascii")
    try:
        return codecs.lookup(name).name
    except LookupError:
        raise FeedParseError("unknown_encoding") from None


def decode_document(body: bytes) -> str:
    if not isinstance(body, (bytes, bytearray)):
        raise FeedParseError("not_bytes")
    if len(body) > MAX_DOCUMENT_BYTES:
        raise FeedParseError("too_large")
    try:
        text = bytes(body).decode(detect_encoding(bytes(body)), errors="strict")
    except UnicodeDecodeError:
        raise FeedParseError("invalid_encoding") from None
    # The text is already decoded: drop the declaration so expat does not re-interpret the encoding.
    text = _DECLARATION_TEXT.sub("", text.lstrip("﻿"), count=1)
    if _DTD.search(text):
        raise FeedParseError("dtd_refused")
    return text


def clean_text(value: str | None, limit: int) -> str:
    """Decode entities (also double-escaped ones), strip HTML tags and collapse whitespace."""
    if not value:
        return ""
    text = html.unescape(html.unescape(value))
    text = _TAG.sub(" ", text)
    text = _SPACE.sub(" ", text).strip()
    return text[:limit].strip()


def strip_source_suffix(title: str, source_name: str) -> str:
    if source_name:
        suffix = f" - {source_name}"
        if title.endswith(suffix) and len(title) > len(suffix):
            return title[: -len(suffix)].rstrip()
    return title


def normalize_host(host: str) -> str:
    host = host.casefold().rstrip(".")
    return host[4:] if host.startswith("www.") else host


def safe_http_url(value: str | None, *, require_host: str | None = None) -> tuple[str, str] | None:
    """(url, normalized host) for an absolute http(s) URL without credentials, else None."""
    if not value:
        return None
    url = value.strip()
    if len(url) > MAX_URL_CHARS or any(ch in url for ch in "\r\n\t\x00 "):
        return None
    try:
        parts = urlsplit(url)
        hostname = parts.hostname
        parts.port  # noqa: B018 - raises on an invalid port
    except ValueError:
        return None
    if parts.scheme.casefold() not in {"http", "https"} or not hostname:
        return None
    if parts.username is not None or parts.password is not None:
        return None
    if require_host is not None and (parts.scheme.casefold() != "https" or hostname.casefold() != require_host):
        return None
    return url, normalize_host(hostname)


def parse_pub_date(value: str | None) -> str | None:
    if not value:
        return None
    try:
        parsed = parsedate_to_datetime(value.strip())
    except (TypeError, ValueError, IndexError):
        return None
    if parsed is None:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _item_id(guid: str, link: str) -> str:
    return hashlib.sha256((guid or link).encode("utf-8")).hexdigest()[:24]


def parse_feed(body: bytes, *, topic: str, region: str, lang: str, limit: int = MAX_ITEMS) -> list[dict]:
    text = decode_document(body)
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        raise FeedParseError("malformed_xml") from None
    if root.tag != "rss":
        raise FeedParseError("not_rss")
    channel = root.find("channel")
    if channel is None:
        raise FeedParseError("no_channel")

    items: list[dict] = []
    for element in channel.findall("item"):
        if len(items) >= limit:
            break
        source = element.find("source")
        source_name = clean_text(source.text if source is not None else "", MAX_SOURCE_NAME_CHARS)
        source = safe_http_url(source.get("url") if source is not None else None)
        link = safe_http_url(element.findtext("link"), require_host=LINK_HOST)
        raw_title = clean_text(element.findtext("title"), MAX_TITLE_CHARS + MAX_SOURCE_NAME_CHARS + 3)
        if source is None or link is None or not raw_title:
            continue
        source_url, source_host = source
        if not source_name:
            source_name = source_host
        title = strip_source_suffix(raw_title, source_name)[:MAX_TITLE_CHARS].strip()
        if not title:
            continue
        items.append(
            {
                "id": _item_id((element.findtext("guid") or "").strip(), link[0]),
                "title": title,
                "source_name": source_name,
                "source_url": source_url,
                "source_host": source_host,
                "link": link[0],
                "published_at": parse_pub_date(element.findtext("pubDate")),
                "topic": topic,
                "region": region,
                "lang": lang,
            }
        )
    return items
