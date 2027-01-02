"""Pure text sanitization, mute matching, grouping, and response formatting for news_mcp.

Standard library only so both the gatekeeper and the connector can import it.
"""

from __future__ import annotations

import html
import os
import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

EXCERPT_MAX_CHARS = 200
COMPLETE_BODY_MIN_CHARS = 800
READ_BODY_MAX_CHARS = 6000
MAX_RESPONSE_BYTES = 40 * 1024
# One story must fit many times over in an answer: titles, names and links have a length.
RAW_FIELD_MAX_CHARS = 1000  # cut before cleaning
TITLE_MAX_CHARS = 300
NAME_MAX_CHARS = 120  # source and folder
LINK_MAX_CHARS = 4096
MUTE_MAX_COUNT = 200
MUTE_MAX_TERM_LEN = 80
MUTE_CONTENT_SNIPPET_LEN = 600
MAX_GROUP_SIZE = 12
SAME_STORY_MIN_SCORE = 5.0
SAME_STORY_MIN_COSINE = 0.75
SAME_STORY_MAX_NEAR = 10
SAME_STORY_WINDOW_SECONDS = 24 * 3600

# Opening and closing marks are searched one after the other (_drop_blocks): one pattern for the
# whole block would rescan the text from every opening mark that is never closed.
_SCRIPT_OPEN_RE = re.compile(r"<(?:script|style|noscript)\b", re.IGNORECASE)
_SCRIPT_CLOSE_RE = re.compile(r"</(?:script|style|noscript)>", re.IGNORECASE)
_COMMENT_OPEN_RE = re.compile(r"<!--")
_COMMENT_CLOSE_RE = re.compile(r"-->")
# html.unescape raises on a decimal reference with thousands of digits.
_LONG_CHARREF_RE = re.compile(r"&#([0-9]{8,});?")
_BLOCK_TAG_RE = re.compile(r"</?(?:p|div|br|li|ul|ol|h[1-6]|blockquote|pre|tr|td|th|section|article|header|footer|hr)\b[^>]*>", re.IGNORECASE)
# A tag starts with "<" followed by a letter, "/" or "!"; anything else is text ("Ações < R$ 10 e > R$ 5").
_ANY_TAG_RE = re.compile(r"<[A-Za-z/!][^>]*>")
_HTML_TAG_STRIP_MUTE_RE = re.compile(r"<[^>]*>")
_INLINE_WS_RE = re.compile(r"\s+")
_HORIZ_WS_RE = re.compile(r"[ \t\f\v]+")
_MULTI_NL_RE = re.compile(r"\n{3,}")
_QUOTE_EDGES_RE = re.compile(r'^["\u201c\u201d]+|["\u201c\u201d]+$')
_STRIP_DISALLOWED_RE = re.compile(
    "["
    "\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f"
    "\u00ad\u034f\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u180e"
    "\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f"
    "\ud800-\uf8ff\ufeff\ufff9-\ufffb"
    "\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a"
    "\U000e0001\U000e0020-\U000e007f"
    "\U000f0000-\U000ffffd\U00100000-\U0010fffd"
    "]"
)
_ASCII_DISALLOWED_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_LINE_SEP_RE = re.compile(r"[\u2028\u2029\r\n]+")
_ASCII_LINE_SEP_RE = re.compile(r"[\r\n]+")
# Invisible by range even though their category is not Cf/Cc/Cs/Co/Cn (fillers, variation selectors).
_INVISIBLE_RANGES = (
    (0x115F, 0x1160),
    (0x180B, 0x180F),
    (0x3164, 0x3164),
    (0xFE00, 0xFE0F),
    (0xFFA0, 0xFFA0),
    (0xE0100, 0xE01EF),
)
_INVISIBLE_CATEGORIES = frozenset({"Cf", "Cc", "Cs", "Co", "Cn"})
_NON_ASCII_RUN_RE = re.compile(r"[^\x00-\x7f]+")
_NAME_DASH_CHARS = str.maketrans({"\u00b7": "-", "\u00ab": "-", "\u00bb": "-"})  # · « » -> -
_HEX_PAIR_RE = re.compile(r"[0-9A-Fa-f]{2}")


def _is_invisible_nonascii(ch: str) -> bool:
    """Invisible by Unicode category (Cf, Cc, Cs, Co, Cn) or by the filler/selector ranges above."""
    code = ord(ch)
    if code < 0x80:
        return False  # ASCII is handled by _ASCII_DISALLOWED_RE
    if any(lo <= code <= hi for lo, hi in _INVISIBLE_RANGES):
        return True
    return unicodedata.category(ch) in _INVISIBLE_CATEGORIES


def _strip_invisible_nonascii(text: str) -> str:
    """Drop invisible non-ASCII characters, looked up by category per character of non-ASCII runs only."""
    if text.isascii():
        return text

    def _drop(match: re.Match[str]) -> str:
        return "".join(ch for ch in match.group() if not _is_invisible_nonascii(ch))

    return _NON_ASCII_RUN_RE.sub(_drop, text)


def _strip_combining_marks(text: str) -> str:
    """Drop combining marks (Unicode category M*) one character at a time.

    Only called for non-ASCII text, so the cost is proportional to the input,
    not to the whole Unicode range (the health check imports this module).
    """
    return "".join(ch for ch in text if not unicodedata.category(ch).startswith("M"))


def _plural(n: int, singular: str, plural: str) -> str:
    return f"{n} {singular if n == 1 else plural}"


def _strip_invisible_and_control(text: str, *, keep_newlines: bool = False) -> str:
    """Remove control, zero-width, bidirectional, private-use, surrogate, tag and unassigned characters."""
    if text.isascii():
        cleaned = _ASCII_DISALLOWED_RE.sub("", text).replace("\t", " ")
        return (_ASCII_LINE_SEP_RE.sub("\n", cleaned) if keep_newlines else _ASCII_LINE_SEP_RE.sub(" ", cleaned))
    normalized = unicodedata.normalize("NFC", text)
    cleaned = _STRIP_DISALLOWED_RE.sub("", normalized).replace("\t", " ")
    cleaned = _strip_invisible_nonascii(cleaned)
    if keep_newlines:
        return _LINE_SEP_RE.sub("\n", cleaned)
    return _LINE_SEP_RE.sub(" ", cleaned)


def _drop_blocks(text: str, open_re: re.Pattern[str], close_re: re.Pattern[str], *, open_end: str = "") -> str:
    """Replace each block from an opening mark to its closing mark by a space, in linear time.
    `open_end` is what still ends the opening mark (the ">" of a tag)."""
    out: list[str] = []
    pos = 0
    while opening := open_re.search(text, pos):
        inside = opening.end()
        if open_end:
            found = text.find(open_end, inside)
            if found < 0:
                break
            inside = found + len(open_end)
        closing = close_re.search(text, inside)
        if closing is None:
            break  # a later opening mark could not be closed either
        out.append(text[pos : opening.start()])
        out.append(" ")
        pos = closing.end()
    out.append(text[pos:])
    return "".join(out)


def _sub_tags(pattern: re.Pattern[str], repl: str, text: str) -> str:
    """Apply a tag pattern only up to the last ">": after it nothing can match, and every "<a" there
    would scan to the end of the text."""
    end = text.rfind(">") + 1
    return pattern.sub(repl, text[:end]) + text[end:]


def _short_charref(match: re.Match[str]) -> str:
    digits = match.group(1).lstrip("0")
    return "\ufffd" if len(digits) > 7 else f"&#{digits or 0};"


def html_to_plain_text(raw_html: str, *, keep_paragraphs: bool = False) -> str:
    """Convert third-party HTML into clean text without control or invisible characters."""
    if not isinstance(raw_html, str) or not raw_html:
        return ""
    text = raw_html
    lower = text.lower() if "<" in text else ""
    if "<script" in lower or "<style" in lower or "<noscript" in lower:
        text = _drop_blocks(text, _SCRIPT_OPEN_RE, _SCRIPT_CLOSE_RE, open_end=">")
    if "<!--" in text:
        text = _drop_blocks(text, _COMMENT_OPEN_RE, _COMMENT_CLOSE_RE)
    if "<" in text:
        if keep_paragraphs:
            text = _sub_tags(_BLOCK_TAG_RE, "\n", text)
        text = _sub_tags(_ANY_TAG_RE, " ", text)
    if "&" in text:
        text = html.unescape(_LONG_CHARREF_RE.sub(_short_charref, text))
    cleaned = _strip_invisible_and_control(text, keep_newlines=keep_paragraphs)
    if not keep_paragraphs:
        return _INLINE_WS_RE.sub(" ", cleaned).strip()
    lines = [_HORIZ_WS_RE.sub(" ", line).strip() for line in cleaned.split("\n")]
    joined = "\n".join(lines)
    return _MULTI_NL_RE.sub("\n\n", joined).strip()


def clean_inline_text(raw_text: str) -> str:
    """Strip HTML, control/invisible characters, and fold line breaks for titles and labels."""
    return html_to_plain_text(raw_text, keep_paragraphs=False)


def clean_title_text(raw_text: str) -> str:
    """A title, cleaned and cut: one endless title must not take the whole answer."""
    return truncate_chars(clean_inline_text(raw_text[:RAW_FIELD_MAX_CHARS]), TITLE_MAX_CHARS)[0]


def clean_name_text(raw_text: str) -> str:
    """Clean and cut a source or folder name, and turn · « » into '-' so a name cannot
    imitate one of our own separators ("· id 7")."""
    cleaned = clean_inline_text(raw_text[:RAW_FIELD_MAX_CHARS]).translate(_NAME_DASH_CHARS)
    return truncate_chars(cleaned, NAME_MAX_CHARS)[0]


def quote_body_lines(body: str) -> str:
    """Prefix every line of third-party body text with '> ' so no line of it can look like one of ours."""
    return "\n".join("> " + line for line in body.split("\n"))


def quote_third_party(text: str) -> str:
    """Wrap sanitized third-party inline text in guillemets, escaping any inner closing guillemet."""
    safe = text.replace("\u00bb", '"')
    return f"\u00ab{safe}\u00bb"


def truncate_chars(text: str, limit: int) -> tuple[str, bool]:
    """Truncate text to at most `limit` characters, adding an ellipsis when truncated."""
    if len(text) <= limit:
        return text, False
    if limit <= 1:
        return text[:limit], True
    return text[: limit - 1].rstrip() + "\u2026", True


def _percent_encode_link(url: str) -> str:
    """Percent-encode every character outside printable ASCII, and the space, quotes and angle
    brackets (so no invisible character can come out); valid %XX escapes are kept as they are."""
    out: list[str] = []
    i = 0
    n = len(url)
    while i < n:
        ch = url[i]
        if ch == "%" and i + 2 < n and _HEX_PAIR_RE.fullmatch(url[i + 1 : i + 3]):
            out.append(url[i : i + 3])
            i += 3
            continue
        code = ord(ch)
        if 0x21 <= code <= 0x7E and ch not in ('"', "<", ">", "%"):
            out.append(ch)
        else:
            out.extend(f"%{byte:02X}" for byte in ch.encode("utf-8", errors="ignore"))
        i += 1
    return "".join(out)


def sanitize_http_url(raw_url: object) -> str:
    """Allow only http/https URLs without control chars or embedded credentials, percent-encoded
    so that no invisible or markup character can come out of a third-party link."""
    if not isinstance(raw_url, str):
        return ""
    candidate = raw_url.strip()
    if not candidate or len(candidate) > 4096 or any(ord(c) < 0x20 or ord(c) == 0x7F for c in candidate):
        return ""
    try:
        parts = urlsplit(candidate)
    except ValueError:
        return ""
    if parts.scheme.casefold() not in ("http", "https") or not parts.netloc or not parts.hostname:
        return ""
    if parts.username is not None or parts.password is not None:
        return ""
    encoded = _percent_encode_link(candidate)
    # A cut link would be another address, so a link too long for an answer is left out.
    return encoded if len(encoded) <= LINK_MAX_CHARS else ""


def parse_timestamp(raw_ts: object) -> float:
    """Parse an ISO-8601 timestamp into UTC epoch seconds; returns 0.0 if missing/invalid."""
    if not isinstance(raw_ts, str) or not raw_ts.strip():
        return 0.0
    try:
        dt = datetime.fromisoformat(raw_ts.strip().replace("Z", "+00:00"))
    except ValueError:
        return 0.0
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def get_tzinfo():
    """Return the configured TZ timezone (falling back to local system timezone)."""
    tz_name = os.environ.get("TZ", "").strip()
    if tz_name:
        try:
            return ZoneInfo(tz_name)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now().astimezone().tzinfo


def format_story_time(ts: float, now_ts: float | None = None) -> str:
    """Format a timestamp in the TZ timezone (HH:MM if today, DD/MM HH:MM otherwise)."""
    if ts <= 0:
        return "sem data"
    tz = get_tzinfo()
    dt = datetime.fromtimestamp(ts, tz=timezone.utc).astimezone(tz)
    ref = datetime.fromtimestamp(now_ts if now_ts is not None else datetime.now(timezone.utc).timestamp(), tz=timezone.utc).astimezone(tz)
    if dt.date() == ref.date():
        return dt.strftime("%H:%M")
    if dt.year == ref.year:
        return dt.strftime("%d/%m %H:%M")
    return dt.strftime("%Y-%m-%d %H:%M")


# --- Mutes port (from src/utils/mutes.js) ---

def normalize_mute_text(value: object) -> str:
    """Lowercase, strip combining marks (accents), and fold whitespace."""
    if value is None:
        return ""
    text = str(value)
    if text.isascii():
        return _INLINE_WS_RE.sub(" ", text.lower()).strip()
    stripped = _strip_combining_marks(unicodedata.normalize("NFD", text))
    return _INLINE_WS_RE.sub(" ", stripped.lower()).strip()


def parse_mute_term(raw_input: object) -> str:
    """Strip surrounding quotes and normalize a mute keyword or phrase."""
    if raw_input is None:
        return ""
    unquoted = _QUOTE_EDGES_RE.sub("", str(raw_input).strip())
    return normalize_mute_text(unquoted)[:MUTE_MAX_TERM_LEN]


def _is_letter_or_digit(ch: str) -> bool:
    return unicodedata.category(ch)[:1] in ("L", "N")


def _compile_term_pattern(term: str) -> re.Pattern[str]:
    parts = [re.escape(part) for part in term.split(" ") if part]
    return re.compile(r"\s+".join(parts))


def normalized_text_matches_term(normalized_text: str, term: str, pattern: re.Pattern[str] | None = None) -> bool:
    """Whole-word/phrase match with Unicode letter/digit boundaries."""
    if not term or not normalized_text:
        return False
    compiled = pattern or _compile_term_pattern(term)
    pos = 0
    length = len(normalized_text)
    while pos <= length:
        match = compiled.search(normalized_text, pos)
        if match is None:
            return False
        start, end = match.span()
        before_ok = start == 0 or not _is_letter_or_digit(normalized_text[start - 1])
        after_ok = end == length or not _is_letter_or_digit(normalized_text[end])
        if before_ok and after_ok:
            return True
        pos = start + 1
    return False


def text_matches_mute_term(text: str, term: str) -> bool:
    """Port of textMatchesMuteTerm from src/utils/mutes.js."""
    return normalized_text_matches_term(normalize_mute_text(text), term)


def compute_entry_mute_text(title: str, raw_content: str) -> str:
    """Port of getEntryText from src/utils/mutes.js (title + first 600 chars of stripped content)."""
    snippet = _HTML_TAG_STRIP_MUTE_RE.sub(" ", raw_content[: MUTE_CONTENT_SNIPPET_LEN * 2])[:MUTE_CONTENT_SNIPPET_LEN]
    return normalize_mute_text(f"{title} {snippet}")


@dataclass(frozen=True, slots=True)
class MuteRule:
    kind: str  # "word", "source", "source-word"
    term: str = ""
    feed_id: int | None = None
    expires_at: float | None = None  # epoch ms, or None for forever
    scope: str | None = None
    pattern: re.Pattern[str] | None = None


def parse_mute_rule(raw: object) -> MuteRule | None:
    """Validate and normalize a mute record from Reader choices sync."""
    if not isinstance(raw, dict):
        return None
    kind = raw.get("kind")
    if kind not in ("word", "source", "source-word"):
        return None
    expires_raw = raw.get("expiresAt")
    expires_at: float | None
    if expires_raw is None:
        expires_at = None
    elif isinstance(expires_raw, (int, float)) and not isinstance(expires_raw, bool):
        expires_at = float(expires_raw)
    else:
        return None

    term = ""
    pattern = None
    if kind != "source":
        term = parse_mute_term(raw.get("term"))
        if not term:
            return None
        pattern = _compile_term_pattern(term)

    feed_id = None
    if kind != "word":
        raw_fid = raw.get("feedId")
        if isinstance(raw_fid, bool) or not isinstance(raw_fid, int) or raw_fid <= 0:
            return None
        feed_id = raw_fid

    scope = raw.get("scope") if isinstance(raw.get("scope"), str) and raw.get("scope") else None
    return MuteRule(kind=kind, term=term, feed_id=feed_id, expires_at=expires_at, scope=scope, pattern=pattern)


def is_mute_active(mute: MuteRule, now_ms: float) -> bool:
    return mute.expires_at is None or mute.expires_at > now_ms


def mute_matches_story(
    mute: MuteRule,
    *,
    feed_id: int,
    mute_text: str,
    scope: str | None = None,
) -> bool:
    """Port of muteMatchesEntry from src/utils/mutes.js."""
    if mute.kind != "word":
        if mute.feed_id != feed_id:
            return False
        if scope is not None and mute.scope is not None and mute.scope != scope:
            return False
    if mute.kind != "source":
        return normalized_text_matches_term(mute_text, mute.term, mute.pattern)
    return True


@dataclass(frozen=True, slots=True)
class ReducedStory:
    """Compact story representation cached without the raw HTML body."""

    id: int
    feed_id: int
    title: str
    source: str
    folder: str
    published_at: str
    published_ts: float
    read: bool
    saved: bool
    link: str
    excerpt: str
    completo: bool
    body_len: int
    mute_text: str


def reduce_entry(entry: dict, feeds_by_id: dict[int, tuple[str, str]] | None = None) -> ReducedStory | None:
    """Reduce a Miniflux entry dict into a compact ReducedStory, discarding the body."""
    if not isinstance(entry, dict):
        return None
    entry_id = entry.get("id")
    if isinstance(entry_id, bool) or not isinstance(entry_id, int) or entry_id <= 0:
        return None

    feed = entry.get("feed") if isinstance(entry.get("feed"), dict) else {}
    feed_id = entry.get("feed_id") or feed.get("id")
    if isinstance(feed_id, bool) or not isinstance(feed_id, int) or feed_id <= 0:
        return None

    raw_title = entry.get("title")[:RAW_FIELD_MAX_CHARS] if isinstance(entry.get("title"), str) else ""
    title = clean_title_text(raw_title) or "(sem título)"

    source_raw = feed.get("title") if isinstance(feed.get("title"), str) else ""
    cat = feed.get("category") if isinstance(feed.get("category"), dict) else {}
    folder_raw = cat.get("title") if isinstance(cat.get("title"), str) else ""
    if (not source_raw or not folder_raw) and feeds_by_id and feed_id in feeds_by_id:
        cached_source, cached_folder = feeds_by_id[feed_id]
        source_raw = source_raw or cached_source
        folder_raw = folder_raw or cached_folder
    source = clean_name_text(source_raw) or "Fonte desconhecida"
    folder = clean_name_text(folder_raw) or "Sem pasta"

    published_at = entry.get("published_at") if isinstance(entry.get("published_at"), str) else ""
    published_ts = parse_timestamp(published_at)
    read = entry.get("status") == "read"
    saved = bool(entry.get("starred"))
    link = sanitize_http_url(entry.get("url"))

    raw_content = entry.get("content") if isinstance(entry.get("content"), str) else ""
    plain_body = html_to_plain_text(raw_content, keep_paragraphs=False)
    body_len = len(plain_body)
    completo = body_len >= COMPLETE_BODY_MIN_CHARS
    excerpt, _ = truncate_chars(plain_body, EXCERPT_MAX_CHARS)
    mute_text = compute_entry_mute_text(raw_title, raw_content)

    return ReducedStory(
        id=entry_id,
        feed_id=feed_id,
        title=title,
        source=source,
        folder=folder,
        published_at=published_at,
        published_ts=published_ts,
        read=read,
        saved=saved,
        link=link,
        excerpt=excerpt,
        completo=completo,
        body_len=body_len,
        mute_text=mute_text,
    )


def filter_muted_stories(
    stories: list[ReducedStory],
    mutes: list[MuteRule],
    *,
    now_ms: float | None = None,
) -> tuple[list[ReducedStory], int]:
    """Filter out stories matching any active mute; return (visible, muted_count)."""
    if not mutes or not stories:
        return stories, 0
    current_ms = now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000.0
    active = [m for m in mutes if is_mute_active(m, current_ms)]
    if not active:
        return stories, 0
    visible: list[ReducedStory] = []
    muted_count = 0
    for story in stories:
        if any(mute_matches_story(m, feed_id=story.feed_id, mute_text=story.mute_text) for m in active):
            muted_count += 1
        else:
            visible.append(story)
    return visible, muted_count


def group_stories(
    stories: list[ReducedStory],
    same_story_map: dict[int, dict],
) -> list[list[ReducedStory]]:
    """Group stories into connected components (<=12 stories) from same-story links.

    Two stories are linked when score >= 5, cosine >= 0.75, near <= 10 for both,
    published at most 24 h apart, and from different sources.
    Each group is ordered with its face first (longest body, then oldest).
    """
    if not stories:
        return []
    by_id = {s.id: s for s in stories}
    if not same_story_map:
        return [[s] for s in stories]

    edges: list[tuple[float, float, int, int]] = []
    seen_pairs: set[tuple[int, int]] = set()
    for story in stories:
        record = same_story_map.get(story.id)
        if not isinstance(record, dict):
            continue
        near_a = record.get("near")
        if isinstance(near_a, bool) or not isinstance(near_a, int) or not 0 <= near_a <= SAME_STORY_MAX_NEAR:
            continue
        for other in record.get("others") or ():
            if not isinstance(other, dict):
                continue
            other_id = other.get("id")
            if isinstance(other_id, bool) or not isinstance(other_id, int) or other_id not in by_id or other_id == story.id:
                continue
            other_story = by_id[other_id]
            if story.feed_id == other_story.feed_id:
                continue
            if abs(story.published_ts - other_story.published_ts) > SAME_STORY_WINDOW_SECONDS:
                continue
            near_b = other.get("near")
            other_rec = same_story_map.get(other_id)
            if isinstance(other_rec, dict) and isinstance(other_rec.get("near"), int):
                near_b_rec = other_rec["near"]
                if near_b_rec > SAME_STORY_MAX_NEAR:
                    continue
            if isinstance(near_b, bool) or not isinstance(near_b, int) or not 0 <= near_b <= SAME_STORY_MAX_NEAR:
                continue
            score = other.get("score")
            cosine = other.get("cosine")
            if not isinstance(score, (int, float)) or isinstance(score, bool) or score < SAME_STORY_MIN_SCORE:
                continue
            if not isinstance(cosine, (int, float)) or isinstance(cosine, bool) or cosine < SAME_STORY_MIN_COSINE:
                continue
            pair = (story.id, other_id) if story.id < other_id else (other_id, story.id)
            if pair not in seen_pairs:
                seen_pairs.add(pair)
                edges.append((-float(score), -float(cosine), pair[0], pair[1]))

    parent = {s.id: s.id for s in stories}
    size = {s.id: 1 for s in stories}

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    edges.sort()
    for _, _, u, v in edges:
        ru, rv = find(u), find(v)
        if ru != rv and size[ru] + size[rv] <= MAX_GROUP_SIZE:
            if size[ru] < size[rv]:
                ru, rv = rv, ru
            parent[rv] = ru
            size[ru] += size[rv]

    components: dict[int, list[ReducedStory]] = {}
    for story in stories:
        components.setdefault(find(story.id), []).append(story)

    groups: list[list[ReducedStory]] = []
    for members in components.values():
        face = max(members, key=lambda s: (s.body_len, -s.published_ts, -s.id))
        others = sorted((m for m in members if m.id != face.id), key=lambda s: (-s.published_ts, s.id))
        groups.append([face, *others])
    return groups


def format_story_block(
    index: int,
    story: ReducedStory,
    *,
    others: list[ReducedStory] | None = None,
    now_ts: float | None = None,
) -> list[str]:
    """Format a single story (or group face) as 2-4 compact plain-text lines."""
    when = format_story_time(story.published_ts, now_ts)
    flags = [f"pasta {story.folder}", "lida" if story.read else "não lida"]
    if story.saved:
        flags.append("salva")
    if not story.completo:
        flags.append("só trecho")
    flags.append(f"id {story.id}")
    lines = [f"{index}. {quote_third_party(story.title)} — {story.source}, {when} · {' · '.join(flags)}"]
    if others:
        # Count distinct sources, not stories; mention extra stories only when they add information.
        unique_sources = list(dict.fromkeys(o.source for o in others if o.source != story.source))
        if unique_sources:
            shown = ", ".join(unique_sources[:5])
            extra = f" e mais {len(unique_sources) - 5}" if len(unique_sources) > 5 else ""
            more_stories = len(others) - len(unique_sources)
            tail = f" (+{_plural(more_stories, 'história', 'histórias')})" if more_stories > 0 else ""
            lines.append(f"   +{_plural(len(unique_sources), 'fonte', 'fontes')}: {shown}{extra}{tail}")
        else:
            lines.append(f"   +{_plural(len(others), 'história da mesma fonte', 'histórias da mesma fonte')}")
    if story.excerpt:
        lines.append(f"   {quote_third_party(story.excerpt)}")
    if story.link:
        lines.append(f"   {story.link}")
    return lines


def cap_response_bytes(
    header_lines: list[str],
    blocks: list[list[str]],
    *,
    total_available: int | None = None,
    cut_hint: str = "Peça um limite menor, filtre por pasta ou use ler com os ids.",
    max_bytes: int = MAX_RESPONSE_BYTES,
) -> str:
    """Assemble blocks into a UTF-8 string strictly within `max_bytes`, noting any truncation."""
    total_blocks = total_available if total_available is not None else len(blocks)
    head_text = "\n".join(header_lines)
    if not blocks:
        return _hard_trim_utf8(head_text, max_bytes)

    def build_notice(shown: int) -> str:
        return f"\n[Resposta cortada no limite de 40 KB: mostrando {shown} de {total_blocks}. {cut_hint}]"

    # Reserve worst-case notice space only if needed when appending blocks.
    parts = [head_text] if head_text else []
    current_bytes = len(("\n".join(parts)).encode("utf-8"))
    shown = 0
    cut = False
    for block in blocks:
        block_text = "\n".join(block)
        sep = "\n" if parts else ""
        candidate_len = current_bytes + len((sep + block_text).encode("utf-8"))
        notice = build_notice(shown + 1)
        # Ensure we always leave room for a cut notice if more blocks remain.
        reserve = len(notice.encode("utf-8")) if shown + 1 < len(blocks) else 0
        if candidate_len + reserve > max_bytes:
            cut = True
            break
        if sep:
            parts.append(block_text)
        else:
            parts = [block_text]
        current_bytes = candidate_len
        shown += 1

    if cut:
        notice = build_notice(shown).lstrip("\n")
        base = "\n".join(parts)
        if base:
            full = f"{base}\n{notice}"
        else:
            full = notice
        if len(full.encode("utf-8")) <= max_bytes:
            return full
        return _hard_trim_utf8(full, max_bytes)

    text = "\n".join(parts)
    if len(text.encode("utf-8")) <= max_bytes:
        return text
    return _hard_trim_utf8(text, max_bytes)


def _hard_trim_utf8(text: str, max_bytes: int) -> str:
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text
    suffix = "\n[Texto cortado no limite de 40 KB.]"
    suffix_bytes = len(suffix.encode("utf-8"))
    budget = max(0, max_bytes - suffix_bytes)
    trimmed = encoded[:budget].decode("utf-8", errors="ignore").rstrip()
    return f"{trimmed}{suffix}" if budget > 0 else encoded[:max_bytes].decode("utf-8", errors="ignore")
