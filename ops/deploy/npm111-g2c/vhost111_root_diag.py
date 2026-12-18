#!/usr/bin/env python3
"""Root-focused, READ-ONLY diagnostic for the EFFECTIVE NPM proxy host 111.

Why this exists: `nginx -T` prints files on disk (not the configuration loaded in
worker memory), and included files such as proxy.conf appear as separate
`# configuration file ...` sections. A raw grep of the dump therefore does not
prove what vhost 111 effectively does with X-Forwarded-For. This tool resolves
the include chain from the root config and nginx `proxy_set_header` inheritance
(http vs server vs location) for vhost 111, classifies the on-disk mode, and
cross-checks the proxy_host row in SQLite (readable by root where the operator
account cannot).

nginx include semantics implemented here (matched against the `nginx -T` dump,
which prints every file nginx actually opened, under its resolved path):
- an ABSOLUTE include target is used as-is;
- a RELATIVE target (no leading `/`) is resolved by nginx against the CONF
  PREFIX — the directory of the main configuration file (default
  `/etc/nginx`, i.e. `/etc/nginx/nginx.conf` for a plain `nginx -T`), NOT
  against the directory of the including file; override with
  `NGINX_CONF_PREFIX` when the main config lives elsewhere;
- a GLOB target that matches ZERO files is VALID nginx (an optional include)
  and resolves to nothing — it is never an error;
- the same file may be included several times (dump prints one section per
  inclusion); identical duplicate sections are deduplicated, differing
  bodies for one path are AMBIGUOUS and fail closed;
- paths are compared normalized (`..`, `//`, `./`), because the dump may
  spell a path differently from the include target;
- a real include cycle (a file reachable from itself) fails closed.

Focal sanitized mode (`--focal` argv or `VHOST111_FOCAL=1`): adds
`INCLUDE_FOCAL=ON`, `INCLUDE_PREFIX_SOURCE=ENV|DERIVED` and sanitized counters
(`INCLUDE_LITERAL_COUNT`, `INCLUDE_GLOB_COUNT`, `INCLUDE_RELATIVE_COUNT`,
`INCLUDE_EMPTY_GLOB_COUNT`, `INCLUDE_EXPANSIONS_COUNT`) on success, and on any
include failure additionally `INCLUDE_MISSING_CATEGORY` + `INCLUDE_MISSING_KIND`:
- `ABSENT_LITERAL` / kind `ABSOLUTE|RELATIVE` — literal target not among the
  dump sections (anomalous when `nginx -T` returned 0);
- `AMBIGUOUS_BODY` — one path printed with differing bodies;
- `CYCLE` / `LIMIT` — include cycle / expansion limit.
The category and cause are sanitized TOKENS ONLY: the missing path itself is
never printed, so the focal mode identifies the missing include by
category/cause without expanding access.

Hard rules:
- Read-only: no writes to the host or containers, ever. SQLite is read either
  from the host path with mode=ro (no journal recovery is requested) or, when
  the DB lives inside the NPM container, via `docker exec <npm> cat` streamed
  into memory and loaded with `sqlite3.deserialize` (in-memory, no temp files,
  no journal). docker is used only with `ps` and `exec ... cat` /
  `exec ... nginx -T`; no restart, reload or mutation.
- Exact container identity: names must match EXACTLY and uniquely, tested
  BEFORE and AFTER the inspection. Substring or first-match selection is
  refused (a previous inspection matched "lifeos-sync-caddy" instead of the
  NewsFlux container). The current inventory is `npm` + `newsflux`; the
  retired `newsflux-pr188-content-fallback` (ledger 2026-11-29) is reported
  informationally only and its absence NEVER blocks.
- Sanitized output only: `KEY=VALUE` lines with `[A-Z0-9_]+` values. Never prints
  raw config, headers, IP addresses, file paths or DB rows.
- Fail-closed with PARTIAL status: disk configuration does not prove what the
  workers have loaded, nor any additional edge (real_ip / fixed IP) or network
  topology. Therefore this tool NEVER emits SAFE_TO_ENABLE or PASS: a clean run
  yields VHOST111_ROOT_DIAG=PARTIAL_DISK_ONLY with CADDY_XFF_TRUST_GATE=HOLD
  (exit 0); any ambiguity yields BLOCKED with KEEP_FAIL_CLOSED (exit 2). The
  gate stays HOLD until worker config, the additional edge and the network are
  verified by other means. Nothing here is a deployment authorization.

Intended run (on the OMV host, as root):  sudo python3 vhost111_root_diag.py
Focal run:                             sudo python3 vhost111_root_diag.py --focal
"""

from __future__ import annotations

import fnmatch
import os
import re
import sqlite3
import subprocess
import sys

NPM_CONTAINER = os.environ.get("NPM_CONTAINER", "npm")
NEWSFLUX_CONTAINER = os.environ.get("NEWSFLUX_CONTAINER", "newsflux")
# Retired 2026-11-29 (ledger); absent from the current inventory. Reported
# informationally only — its presence or absence NEVER blocks the diagnostic.
RETIRED_FALLBACK_CONTAINER = os.environ.get("RETIRED_FALLBACK_CONTAINER", "newsflux-pr188-content-fallback")
HOST_111_CONF = os.environ.get("HOST_111_CONF", "/data/nginx/proxy_host/111.conf")
NPM_DB = os.environ.get("NPM_DB", "/data/database.sqlite")
# nginx resolves RELATIVE include targets against the conf prefix: the
# directory of the main configuration file (default /etc/nginx/nginx.conf for
# a plain `nginx -T`). Overridable via env when the main config lives elsewhere.
NGINX_CONF_PREFIX_DEFAULT = "/etc/nginx"
MAX_BYTES = 16 * 1024 * 1024
MAX_INCLUDE_DEPTH = 8
MAX_EXPANSIONS = 512
CONFIG_HEADER = re.compile(r"(?m)^# configuration file ([^:\r\n]+):[ \t\r]*$")
# `include <target>;` anywhere in a statement (also on a one-line block such as
# `http { include x.conf; }`); the lookbehind avoids matching inside identifiers
# or quoted strings. Comment lines are skipped before matching.
INCLUDE_ANYWHERE = re.compile(r"(?<![\w.\-\"'])include[ \t]+([^;\r\n]+);")
# split remaining text into statements at `;` and block opens at `{` (the `{`
# stays with the opener so parse_contexts can track the block stack)
SEGMENT_SPLIT = re.compile(r"(?:;|(?<=\{))")
PROXY_SET_HEADER = re.compile(r"(?m)^[ \t]*proxy_set_header[ \t]+([A-Za-z-]+)[ \t]+([^;\r\n]*?);?[ \t]*$")
XFF_HEADER = "x-forwarded-for"

# Effective X-Forwarded-For modes.
APPEND = "APPEND"  # $proxy_add_x_forwarded_for: edge appends the true client address
REPLACE = "REPLACE"  # $remote_addr: edge replaces the header with the true client address
CLEARED = "CLEARED"  # empty value: edge strips the client-supplied header
PASSTHROUGH = "CLIENT_PASSTHROUGH"  # client-supplied header reaches the next hop unchanged
ABSENT = "ABSENT"  # no proxy_set_header in effect anywhere: client header passes through
SAFE_MODES = {APPEND, REPLACE}

# Sanitized include-failure categories (tokens only, never raw paths).
CAT_ABSENT_LITERAL = "ABSENT_LITERAL"
CAT_AMBIGUOUS_BODY = "AMBIGUOUS_BODY"
CAT_CYCLE = "CYCLE"
CAT_LIMIT = "LIMIT"
KIND_ABSOLUTE = "ABSOLUTE"
KIND_RELATIVE = "RELATIVE"
KIND_GLOB = "GLOB"


class IncludeFailure(ValueError):
    """Include failure carrying a sanitized category/cause. The raw target path
    is deliberately NOT stored: only KEY-safe tokens leave this module."""

    def __init__(self, code: str, category: str, kind: str = "UNKNOWN"):
        super().__init__(code)
        self.code = code
        self.category = category
        self.kind = kind


def focal_mode() -> bool:
    """Focal sanitized diagnostic mode: `--focal` argv or VHOST111_FOCAL=1."""
    if os.environ.get("VHOST111_FOCAL", "").upper() in ("1", "ON", "TRUE", "YES"):
        return True
    return "--focal" in sys.argv[1:]


def _norm(path: str) -> str:
    return os.path.normpath(path)


def output(cmd: list[str]) -> tuple[int, str]:
    proc = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
    if len(proc.stdout) + len(proc.stderr) > MAX_BYTES:
        raise ValueError("OUTPUT_LIMIT")
    return proc.returncode, (proc.stdout + b"\n" + proc.stderr).decode("utf-8", "replace")


def output_bytes(cmd: list[str]) -> tuple[int, bytes]:
    proc = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
    if len(proc.stdout) + len(proc.stderr) > MAX_BYTES:
        raise ValueError("OUTPUT_LIMIT")
    return proc.returncode, proc.stdout


# --- exact container identity (never substring, never first match) ------------

def exact_container_id(ps_output: str, want: str) -> str:
    matches = []
    for line in ps_output.splitlines():
        parts = line.split("\t")
        if len(parts) == 2 and parts[1] == want:
            matches.append(parts[0])
    if len(matches) != 1:
        raise ValueError("CONTAINER_IDENTITY")
    return matches[0]


def docker_ps() -> str:
    rc, raw = output(["docker", "ps", "-a", "--format", "{{.ID}}\t{{.Names}}"])
    if rc != 0:
        raise ValueError("DOCKER_PS")
    return raw


# --- nginx -T dump parsing, include and glob resolution -------------------------

def parse_sections_ordered(dump: str) -> list[tuple[str, str]]:
    """Sections in dump order; the FIRST section is the main config (root)."""
    headers = list(CONFIG_HEADER.finditer(dump))
    ordered: list[tuple[str, str]] = []
    for i, marker in enumerate(headers):
        end = headers[i + 1].start() if i + 1 < len(headers) else len(dump)
        ordered.append((marker.group(1), dump[marker.end() : end]))
    return ordered


def parse_sections(dump: str) -> dict[str, list[str]]:
    sections: dict[str, list[str]] = {}
    for path, body in parse_sections_ordered(dump):
        sections.setdefault(path, []).append(body)
    return sections


def _body_key(body: str) -> str:
    return body.strip()


def host111_section(ordered: list[tuple[str, str]]) -> tuple[str, str]:
    """The vhost-111 section. The same file may be printed once per inclusion:
    duplicate sections are fine when the bodies are identical, ambiguous when
    they differ (fail closed)."""
    found = [(p, b) for p, b in ordered if _norm(p).endswith("/proxy_host/111.conf")]
    if not found:
        raise ValueError("HOST111_SECTION_AMBIGUOUS")
    if len({_norm(p) for p, _ in found}) != 1:
        raise ValueError("HOST111_SECTION_AMBIGUOUS")
    if len({_body_key(b) for _, b in found}) != 1:
        raise ValueError("HOST111_SECTION_AMBIGUOUS")
    return found[0]


def resolve_include(target: str, conf_prefix: str = NGINX_CONF_PREFIX_DEFAULT) -> str:
    """nginx semantics: absolute targets are used as-is; RELATIVE targets are
    resolved against the conf prefix (directory of the MAIN config file), not
    against the directory of the including file."""
    t = target.strip().strip('"').strip("'")
    if t.startswith("/"):
        return t
    return conf_prefix.rstrip("/") + "/" + t


def _include_targets(target: str, sections: dict[str, list[str]], kind: str = "UNKNOWN") -> list[tuple[str, str]]:
    """Resolve one include to (path, body) pairs; globs match dump section paths.
    A glob matching zero files returns [] — that is VALID nginx (optional
    include), never an error. Paths are compared normalized."""
    t = _norm(target)
    if any(ch in t for ch in "*?["):
        matches = sorted(p for p in sections if fnmatch.fnmatch(_norm(p), t))
        pairs: list[tuple[str, str]] = []
        for p in matches:
            bodies = sections[p]
            if len({_body_key(b) for b in bodies}) != 1:
                raise IncludeFailure("INCLUDE_AMBIGUOUS", CAT_AMBIGUOUS_BODY, kind)
            pairs.append((p, bodies[0]))
        return pairs
    by_norm = {_norm(p): p for p in sections}
    if t not in by_norm:
        raise IncludeFailure("INCLUDE_MISSING", CAT_ABSENT_LITERAL, kind)
    p = by_norm[t]
    bodies = sections[p]
    if len({_body_key(b) for b in bodies}) != 1:
        raise IncludeFailure("INCLUDE_AMBIGUOUS", CAT_AMBIGUOUS_BODY, kind)
    return [(p, bodies[0])]


def expand_config(body: str, path: str, sections: dict[str, list[str]],
                  conf_prefix: str = NGINX_CONF_PREFIX_DEFAULT, depth: int = 0,
                  stack: frozenset[str] = frozenset(), stats: dict[str, int] | None = None) -> list[tuple[str, str]]:
    """Return (directive_line, source_path) with includes expanded inline.
    `stack` holds the normalized paths of the files currently being expanded
    (ancestors only), so a file included twice at different levels — a diamond
    — is fine, while a true cycle (file reachable from itself) fails closed."""
    if depth > MAX_INCLUDE_DEPTH:
        raise IncludeFailure("INCLUDE_LIMIT", CAT_LIMIT, "DEPTH")
    if stats is not None:
        stats["EXPANSIONS"] = int(stats.get("EXPANSIONS", 0)) + 1
        if stats["EXPANSIONS"] > MAX_EXPANSIONS:
            raise IncludeFailure("INCLUDE_LIMIT", CAT_LIMIT, "COUNT")
    out: list[tuple[str, str]] = []
    for line in body.splitlines():
        stripped_line = line.strip()
        if not stripped_line or stripped_line.startswith("#"):
            continue
        pos = 0
        for m in INCLUDE_ANYWHERE.finditer(line):
            _emit_text(line[pos : m.start()], path, out)
            raw = m.group(1)
            stripped_target = raw.strip().strip('"').strip("'")
            kind = KIND_GLOB if any(ch in stripped_target for ch in "*?[") else (
                KIND_RELATIVE if not stripped_target.startswith("/") else KIND_ABSOLUTE)
            if stats is not None:
                stats[kind] = int(stats.get(kind, 0)) + 1
            target = resolve_include(raw, conf_prefix)
            pairs = _include_targets(target, sections, kind)
            if not pairs and stats is not None:
                stats["EMPTY_GLOB"] = int(stats.get("EMPTY_GLOB", 0)) + 1
            for p, b in pairs:
                np = _norm(p)
                if np in stack:
                    raise IncludeFailure("INCLUDE_CYCLE", CAT_CYCLE, kind)
                out.extend(expand_config(b, p, sections, conf_prefix, depth + 1, stack | {np}, stats))
            pos = m.end()
        _emit_text(line[pos:], path, out)
    return out


def _emit_text(text: str, path: str, out: list[tuple[str, str]]) -> None:
    """Emit the non-include text of a line as directive statements (split at
    `;` and at block opens `{`), so one-line blocks keep a correct context."""
    for seg in SEGMENT_SPLIT.split(text):
        s = seg.strip()
        if s:
            out.append((s, path))


def parse_contexts(directives: list[tuple[str, str]]) -> list[tuple[tuple[str, ...], str, str]]:
    """Track the nginx block stack; returns (context_path, directive, source_path)."""
    stack: list[str] = []
    result: list[tuple[tuple[str, ...], str, str]] = []
    for directive, source in directives:
        opens = directive.count("{")
        closes = directive.count("}")
        result.append((tuple(stack), directive, source))
        if opens and not closes:
            stack.append(directive.split("{", 1)[0].strip())
        for _ in range(closes):
            if stack:
                stack.pop()
    return result


def classify_xff_value(value: str) -> str:
    v = value.strip().strip('"').strip("'")
    if v == "$proxy_add_x_forwarded_for":
        return APPEND
    if v == "$remote_addr":
        return REPLACE
    if v == "":
        return CLEARED
    if "$http_x_forwarded_for" in v:
        return PASSTHROUGH
    if "$proxy_add_x_forwarded_for" in v:
        return APPEND
    return "UNVERIFIED"


def headers_at(parsed: list[tuple[tuple[str, ...], str, str]], context: tuple[str, ...]) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for ctx, directive, _ in parsed:
        if ctx == context:
            m = PROXY_SET_HEADER.match(directive)
            if m:
                found.append((m.group(1).lower(), m.group(2).strip()))
    return found


def _under(ctx: tuple[str, ...], prefix: tuple[str, ...]) -> bool:
    return len(ctx) >= len(prefix) and ctx[: len(prefix)] == prefix


def _ancestors(ctx: tuple[str, ...]) -> list[tuple[str, ...]]:
    return [ctx[:i] for i in range(len(ctx), -1, -1)]


def server_openers(parsed: list[tuple[tuple[str, ...], str, str]], host_path: str) -> list[tuple[tuple[str, ...], str]]:
    return [(ctx, d) for ctx, d, src in parsed
            if src == host_path and "{" in d and d.split("{", 1)[0].strip() == "server"]


def count_server_blocks(parsed: list[tuple[tuple[str, ...], str, str]], host_path: str) -> int:
    return len(server_openers(parsed, host_path))


def server_block(parsed: list[tuple[tuple[str, ...], str, str]], host_path: str) -> tuple[str, ...]:
    openers = server_openers(parsed, host_path)
    if len(openers) != 1:
        raise ValueError("HOST111_SERVER_COUNT")
    ctx, _ = openers[0]
    return ctx + ("server",)


def proxying_leaves(parsed: list[tuple[tuple[str, ...], str, str]], server_ctx: tuple[str, ...]) -> set[tuple[str, ...]]:
    """Maximal contexts inside the vhost-111 server block that actually proxy
    (contain proxy_pass); if none do, all maximal contexts (incl. the server
    level itself) are considered."""
    ctxs = {ctx for ctx, _, _ in parsed if _under(ctx, server_ctx)}
    maximal = {c for c in ctxs if not any(c != d and _under(d, c) for d in ctxs)}
    proxying = {ctx for ctx, d, _ in parsed if d.startswith("proxy_pass")}
    leaves = {c for c in maximal if c in proxying}
    return leaves or maximal


def effective_xff(parsed: list[tuple[tuple[str, ...], str, str]], server_ctx: tuple[str, ...]) -> str:
    """nginx inheritance: proxy_set_header is inherited from the outer level only
    when the current level defines none. For each proxying location of vhost
    111, walk its context chain from the innermost level outward and classify
    X-Forwarded-For at the first level that defines any proxy_set_header; with
    no XFF there, the client-supplied header passes through. If the proxying
    leaves disagree, the vhost mode is UNVERIFIED (fail closed)."""
    modes: set[str] = set()
    for leaf in sorted(proxying_leaves(parsed, server_ctx)):
        mode = ABSENT
        for ctx in _ancestors(leaf):
            found = headers_at(parsed, ctx)
            if found:
                xff = {classify_xff_value(v) for name, v in found if name == XFF_HEADER}
                if len(xff) > 1:
                    mode = "UNVERIFIED"
                elif xff:
                    mode = xff.pop()
                else:
                    mode = PASSTHROUGH
                break
        modes.add(mode)
    if len(modes) == 1:
        return modes.pop()
    return "UNVERIFIED"


# --- read-only SQLite cross-check ----------------------------------------------

def _db_defaults() -> dict[str, str]:
    return {"DB_READ": "UNVERIFIED", "DB_SOURCE": "UNVERIFIED", "DB_ROW_111": "UNVERIFIED",
            "DB_ENABLED": "UNVERIFIED", "DB_DELETED": "UNVERIFIED", "DB_ADVANCED_LEN": "0",
            "DB_XFF_MODE": "UNVERIFIED"}


def _classify_db_connection(con: sqlite3.Connection) -> dict[str, str]:
    result = _db_defaults()
    cols = {row[1] for row in con.execute("PRAGMA table_info(proxy_host)")}
    if not {"id", "advanced_config"} <= cols:
        return result
    row = con.execute(
        "SELECT advanced_config, enabled, is_deleted FROM proxy_host WHERE id = 111"
    ).fetchone()
    result["DB_READ"] = "OK"
    if row is None:
        return result
    advanced, enabled, deleted = row
    result["DB_ROW_111"] = "PRESENT"
    result["DB_ENABLED"] = "TRUE" if enabled else "FALSE"
    result["DB_DELETED"] = "TRUE" if deleted else "FALSE"
    text = advanced or ""
    result["DB_ADVANCED_LEN"] = str(len(text))
    inline = re.compile(r"proxy_set_header[ \t]+([A-Za-z-]+)[ \t]+([^;\r\n]*)")
    modes = {classify_xff_value(m.group(2)) for m in inline.finditer(text) if m.group(1).lower() == XFF_HEADER}
    if len(modes) == 1:
        result["DB_XFF_MODE"] = modes.pop()
    return result


def classify_db_bytes(data: bytes) -> dict[str, str]:
    """Classify a DB image held in memory. Read-only: `deserialize` loads the bytes
    into a :memory: connection — no temp file, no journal, no write to the source.
    Requires Python >= 3.11; older hosts yield UNVERIFIED rather than writing a temp file."""
    if not hasattr(sqlite3.Connection, "deserialize"):
        return _db_defaults()
    try:
        con = sqlite3.connect(":memory:")
        try:
            con.deserialize(data)
            return _classify_db_connection(con)
        finally:
            con.close()
    except sqlite3.Error:
        return _db_defaults()


def classify_db(db_path: str, npm_id: str | None = None) -> dict[str, str]:
    """Read-only cross-check of the NPM SQLite DB. The file may exist on the host
    (opened with mode=ro, no journal recovery) or only inside the NPM container
    (streamed out with `docker exec <npm> cat`, bounded, classified in memory).
    Neither path writes anywhere; the result is informational and never gates."""
    if os.path.exists(db_path):
        try:
            con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
            try:
                result = _classify_db_connection(con)
            finally:
                con.close()
        except sqlite3.Error:
            result = _db_defaults()
        result["DB_SOURCE"] = "HOST"
        return result
    if npm_id:
        try:
            rc, data = output_bytes(["docker", "exec", npm_id, "cat", db_path])
        except (OSError, subprocess.SubprocessError, ValueError):
            return _db_defaults()
        if rc != 0 or not data:
            return _db_defaults()
        result = classify_db_bytes(data)
        result["DB_SOURCE"] = "CONTAINER"
        return result
    return _db_defaults()


# --- sanitized report ------------------------------------------------------------

def gate_fields(identity_unchanged: bool) -> dict[str, str]:
    """Disk evidence alone never authorizes XFF trust: the vhost mode from
    `nginx -T` does not prove the loaded worker config, an additional edge
    (real_ip / fixed IP) or the network. A clean run is PARTIAL_DISK_ONLY with a
    HOLD gate; SAFE_TO_ENABLE / PASS are never emitted by this tool."""
    return {
        "CADDY_XFF_TRUST_GATE": "HOLD",
        "VHOST111_ROOT_DIAG": "PARTIAL_DISK_ONLY" if identity_unchanged else "BLOCKED",
    }


def emit(report: dict[str, str]) -> None:
    for key in sorted(report):
        value = str(report[key])
        if not re.fullmatch(r"[A-Z0-9_]+", value):
            value = "UNVERIFIED"
        print(f"{key}={value}")


def _emit_include_stats(report: dict[str, str], stats: dict[str, int]) -> None:
    for key, value in sorted(stats.items()):
        report[f"INCLUDE_{key}_COUNT"] = str(min(int(value), 9999))


def main() -> int:
    report: dict[str, str] = {"HOST_WRITES": "NONE", "SECRETS_PRINTED": "NO"}
    focal = focal_mode()
    stats: dict[str, int] = {}
    try:
        ps_before = docker_ps()
        npm_id = exact_container_id(ps_before, NPM_CONTAINER)
        newsflux_id = exact_container_id(ps_before, NEWSFLUX_CONTAINER)
        report["CONTAINER_IDENTITY"] = "EXACT_UNIQUE"
        # The retired fallback container (ledger 2026-11-29) is informational only:
        # absent from the current inventory, and its absence must NEVER block.
        try:
            exact_container_id(ps_before, RETIRED_FALLBACK_CONTAINER)
            report["RETIRED_FALLBACK_CONTAINER"] = "PRESENT"
        except ValueError:
            report["RETIRED_FALLBACK_CONTAINER"] = "ABSENT"

        rc, _host_conf = output(["docker", "exec", npm_id, "cat", HOST_111_CONF])
        if rc != 0:
            raise ValueError("HOST111_ON_DISK_MISSING")
        report["HOST111_ON_DISK"] = "READ"

        rc, dump = output(["docker", "exec", npm_id, "nginx", "-T"])
        report["NGINX_T_RETURN_CODE"] = "OK" if rc == 0 else "UNVERIFIED"
        if rc != 0:
            raise ValueError("NGINX_T_NOT_VALID")

        # Expand the whole tree from the ROOT (first dump section = main config),
        # resolving includes with nginx semantics and tracking the real block
        # context (http / server / location), so inheritance is classified where
        # nginx actually applies it.
        ordered = parse_sections_ordered(dump)
        if not ordered:
            raise ValueError("NGINX_T_NO_SECTIONS")
        sections = parse_sections(dump)
        root_path, root_body = ordered[0]
        env_prefix = os.environ.get("NGINX_CONF_PREFIX")
        if env_prefix:
            conf_prefix = env_prefix
            report["INCLUDE_PREFIX_SOURCE"] = "ENV"
        else:
            conf_prefix = root_path.rsplit("/", 1)[0] if "/" in root_path else NGINX_CONF_PREFIX_DEFAULT
            report["INCLUDE_PREFIX_SOURCE"] = "DERIVED"
        host_path, _host_body = host111_section(ordered)
        expanded = expand_config(root_body, root_path, sections, conf_prefix=conf_prefix,
                                 stack=frozenset({_norm(root_path)}), stats=stats)
        parsed = parse_contexts(expanded)
        server_ctx = server_block(parsed, host_path)

        mode = effective_xff(parsed, server_ctx)
        report["VHOST111_XFF_MODE"] = mode
        report["VHOST111_XFF_MODE_SAFE"] = "TRUE" if mode in SAFE_MODES else "FALSE"
        report["VHOST111_INCLUDE_FILES"] = str(min(len({src for ctx, _, src in parsed if _under(ctx, server_ctx)}), 99))
        if focal:
            report["INCLUDE_FOCAL"] = "ON"
            _emit_include_stats(report, stats)
        # Disk evidence only: `nginx -T` reads files, not worker memory, and says
        # nothing about an additional edge (real_ip / fixed IP) or the network.
        # Those stay UNVERIFIED; the DB cross-check is informational and never gates.
        report["NGINX_LOADED_PROCESS_CONFIG"] = "UNVERIFIED"
        report["ADDITIONAL_EDGE_REAL_IP"] = "UNVERIFIED"
        report["EDGE_FIXED_IP"] = "UNVERIFIED"
        report["NETWORK_TOPOLOGY"] = "UNVERIFIED"
        report.update(classify_db(NPM_DB, npm_id))

        ps_after = docker_ps()
        after = {exact_container_id(ps_after, NPM_CONTAINER), exact_container_id(ps_after, NEWSFLUX_CONTAINER)}
        unchanged = after == {npm_id, newsflux_id}
        report["DOCKER_IDENTITY_UNCHANGED"] = "TRUE" if unchanged else "FALSE"

        # Never SAFE_TO_ENABLE/PASS from the vhost mode alone: partial status + HOLD gate.
        report.update(gate_fields(unchanged))
        emit(report)
        return 0 if unchanged else 2
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as exc:
        reason = str(exc) if isinstance(exc, ValueError) else "UNVERIFIED"
        if not re.fullmatch(r"[A-Z_]+", reason):
            reason = "UNVERIFIED"
        report["VHOST111_ROOT_DIAG"] = "BLOCKED"
        report["CODE"] = reason
        if isinstance(exc, IncludeFailure):
            # Sanitized category/cause of the missing include — never the raw path.
            report["INCLUDE_MISSING_CATEGORY"] = exc.category
            report["INCLUDE_MISSING_KIND"] = exc.kind
        if focal:
            report["INCLUDE_FOCAL"] = "ON"
            _emit_include_stats(report, stats)
        report["CADDY_XFF_TRUST_GATE"] = "KEEP_FAIL_CLOSED"
        emit(report)
        return 2


if __name__ == "__main__":
    sys.exit(main())
