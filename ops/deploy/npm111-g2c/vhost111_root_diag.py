#!/usr/bin/env python3
"""Root-focused, READ-ONLY diagnostic for the EFFECTIVE NPM proxy host 111.

Why this exists: `nginx -T` prints files on disk (not the configuration loaded in
worker memory), and included files such as proxy.conf appear as separate
`# configuration file ...` sections. A raw grep of the dump therefore does not
prove what vhost 111 effectively does with X-Forwarded-For. This tool resolves
the include chain and nginx `proxy_set_header` inheritance for vhost 111
(http level vs server level), classifies the effective mode, and cross-checks
the proxy_host row in SQLite (readable by root where the operator account
cannot).

Hard rules:
- Read-only: no writes to the host or containers. SQLite is opened with mode=ro
  (the tool never writes; no journal recovery is requested); docker is used only
  with `ps`/`inspect`-style reads and `exec ... cat` / `exec ... nginx -T`; no
  restart, reload or mutation.
- Exact container identity: names must match EXACTLY and uniquely. Substring or
  first-match selection is refused (a previous inspection matched
  "lifeos-sync-caddy" instead of the NewsFlux container).
- Sanitized output only: `KEY=VALUE` lines with `[A-Z0-9_]+` values. Never prints
  raw config, headers, IP addresses, file contents or DB rows.
- Fail-closed: any ambiguity or missing evidence yields UNVERIFIED and a
  non-zero exit. A PASS is evidence for the Caddy XFF-trust gate only; it is not
  a deployment authorization and does not prove the loaded worker config.

Intended run (on the OMV host, as root):  sudo python3 vhost111_root_diag.py
"""

from __future__ import annotations

import fnmatch
import os
import re
import sqlite3
import subprocess
import sys

NPM_CONTAINER = os.environ.get("NPM_CONTAINER", "npm")
LEGACY_CONTAINER = os.environ.get("LEGACY_CONTAINER", "newsflux-pr188-content-fallback")
HOST_111_CONF = os.environ.get("HOST_111_CONF", "/data/nginx/proxy_host/111.conf")
NPM_DB = os.environ.get("NPM_DB", "/data/database.sqlite")
MAX_BYTES = 16 * 1024 * 1024
MAX_INCLUDE_DEPTH = 8
MAX_INCLUDE_FILES = 64
CONFIG_HEADER = re.compile(r"(?m)^# configuration file ([^:\r\n]+):[ \t]*$")
INCLUDE = re.compile(r"(?m)^[ \t]*include[ \t]+([^;\r\n]+);")
PROXY_SET_HEADER = re.compile(r"(?m)^[ \t]*proxy_set_header[ \t]+([A-Za-z-]+)[ \t]+([^;\r\n]*);")
XFF_HEADER = "x-forwarded-for"

# Effective X-Forwarded-For modes.
APPEND = "APPEND"  # $proxy_add_x_forwarded_for: edge appends the true client address
REPLACE = "REPLACE"  # $remote_addr: edge replaces the header with the true client address
CLEARED = "CLEARED"  # empty value: edge strips the client-supplied header
PASSTHROUGH = "CLIENT_PASSTHROUGH"  # client-supplied header reaches the next hop unchanged
ABSENT = "ABSENT"  # no proxy_set_header in effect anywhere: client header passes through
SAFE_MODES = {APPEND, REPLACE}


def output(cmd: list[str]) -> tuple[int, str]:
    proc = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
    if len(proc.stdout) + len(proc.stderr) > MAX_BYTES:
        raise ValueError("OUTPUT_LIMIT")
    return proc.returncode, (proc.stdout + b"\n" + proc.stderr).decode("utf-8", "replace")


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

def parse_sections(dump: str) -> dict[str, list[str]]:
    headers = list(CONFIG_HEADER.finditer(dump))
    sections: dict[str, list[str]] = {}
    for i, marker in enumerate(headers):
        end = headers[i + 1].start() if i + 1 < len(headers) else len(dump)
        sections.setdefault(marker.group(1), []).append(dump[marker.end() : end])
    return sections


def host111_section(sections: dict[str, list[str]]) -> tuple[str, str]:
    found = [(path, body) for path, bodies in sections.items() if path.endswith("/proxy_host/111.conf") for body in bodies]
    if len(found) != 1:
        raise ValueError("HOST111_SECTION_AMBIGUOUS")
    return found[0]


def resolve_include(target: str, including_file: str) -> str:
    target = target.strip().strip('"').strip("'")
    if target.startswith("/"):
        return target
    base = including_file.rsplit("/", 1)[0] if "/" in including_file else "."
    return base + "/" + target


def _include_targets(target: str, sections: dict[str, list[str]]) -> list[tuple[str, str]]:
    """Resolve one include to (path, body) pairs; globs match dump section paths."""
    if any(ch in target for ch in "*?["):
        matches = sorted(p for p in sections if fnmatch.fnmatch(p, target))
        if not matches:
            raise ValueError("INCLUDE_MISSING")
        pairs = [(p, b) for p in matches for b in sections[p]]
    else:
        if target not in sections:
            raise ValueError("INCLUDE_MISSING")
        if len(sections[target]) != 1:
            raise ValueError("INCLUDE_AMBIGUOUS")
        pairs = [(target, sections[target][0])]
    return pairs


def expand_config(body: str, path: str, sections: dict[str, list[str]], skip_vhost_includes: bool = False,
                  depth: int = 0, seen: frozenset[str] = frozenset()) -> list[tuple[str, str]]:
    """Return (directive_line, source_path) with includes expanded inline."""
    if depth > MAX_INCLUDE_DEPTH or len(seen) > MAX_INCLUDE_FILES:
        raise ValueError("INCLUDE_LIMIT")
    out: list[tuple[str, str]] = []
    for line in body.splitlines():
        inc = INCLUDE.match(line)
        if inc:
            target = resolve_include(inc.group(1), path)
            pairs = _include_targets(target, sections)
            if skip_vhost_includes and pairs and all("/proxy_host/" in p for p, _ in pairs):
                continue  # other vhosts are irrelevant for the http-level view
            for p, b in pairs:
                if p in seen:
                    raise ValueError("INCLUDE_CYCLE")
                out.extend(expand_config(b, p, sections, skip_vhost_includes, depth + 1, seen | {p}))
        else:
            stripped = line.strip()
            if stripped and not stripped.startswith("#"):
                out.append((stripped, path))
    return out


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


def effective_xff(http_parsed: list[tuple[tuple[str, ...], str, str]],
                  server_parsed: list[tuple[tuple[str, ...], str, str]]) -> str:
    """nginx inheritance: proxy_set_header is inherited from the outer level only
    when the current level defines none. The server block of vhost 111 is the
    innermost level; the http level (nginx.conf + its non-vhost includes, e.g.
    proxy.conf) is the parent."""
    server_headers = headers_at(server_parsed, ("server",))
    if server_headers:
        for name, value in server_headers:
            if name == XFF_HEADER:
                return classify_xff_value(value)
        return PASSTHROUGH  # server level defines headers but not XFF: cut inheritance, client header passes
    http_headers = headers_at(http_parsed, ())
    if http_headers:
        for name, value in http_headers:
            if name == XFF_HEADER:
                return classify_xff_value(value)
        return PASSTHROUGH
    return ABSENT


def count_server_blocks(server_parsed: list[tuple[tuple[str, ...], str, str]]) -> int:
    return sum(1 for ctx, directive, _ in server_parsed if ctx == () and directive.startswith("server"))


# --- read-only SQLite cross-check ----------------------------------------------

def classify_db(db_path: str) -> dict[str, str]:
    result = {"DB_READ": "UNVERIFIED", "DB_ROW_111": "UNVERIFIED", "DB_ENABLED": "UNVERIFIED",
              "DB_DELETED": "UNVERIFIED", "DB_ADVANCED_LEN": "0", "DB_XFF_MODE": "UNVERIFIED"}
    if not os.path.exists(db_path):
        return result
    try:
        con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        try:
            cols = {row[1] for row in con.execute("PRAGMA table_info(proxy_host)")}
            if not {"id", "advanced_config"} <= cols:
                return result
            row = con.execute(
                "SELECT advanced_config, enabled, is_deleted FROM proxy_host WHERE id = 111"
            ).fetchone()
        finally:
            con.close()
    except sqlite3.Error:
        return result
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


# --- sanitized report ------------------------------------------------------------

def emit(report: dict[str, str]) -> None:
    for key in sorted(report):
        value = str(report[key])
        if not re.fullmatch(r"[A-Z0-9_]+", value):
            value = "UNVERIFIED"
        print(f"{key}={value}")


def main() -> int:
    report: dict[str, str] = {"HOST_WRITES": "NONE", "SECRETS_PRINTED": "NO"}
    try:
        npm_id = exact_container_id(docker_ps(), NPM_CONTAINER)
        legacy_id = exact_container_id(docker_ps(), LEGACY_CONTAINER)
        report["CONTAINER_IDENTITY"] = "EXACT_UNIQUE"

        rc, _host_conf = output(["docker", "exec", npm_id, "cat", HOST_111_CONF])
        if rc != 0:
            raise ValueError("HOST111_ON_DISK_MISSING")
        report["HOST111_ON_DISK"] = "READ"

        rc, dump = output(["docker", "exec", npm_id, "nginx", "-T"])
        report["NGINX_T_RETURN_CODE"] = "OK" if rc == 0 else "UNVERIFIED"
        if rc != 0:
            raise ValueError("NGINX_T_NOT_VALID")

        sections = parse_sections(dump)
        host_path, host_body = host111_section(sections)
        server_directives = expand_config(host_body, host_path, sections)
        server_parsed = parse_contexts(server_directives)
        if count_server_blocks(server_parsed) != 1:
            raise ValueError("HOST111_SERVER_COUNT")
        http_directives: list[tuple[str, str]] = []
        for path, bodies in sections.items():
            if "/proxy_host/" in path:
                continue
            if len(bodies) != 1:
                raise ValueError("HTTP_SECTION_AMBIGUOUS")
            http_directives.extend(expand_config(bodies[0], path, sections, skip_vhost_includes=True))
        http_parsed = parse_contexts(http_directives)

        mode = effective_xff(http_parsed, server_parsed)
        report["VHOST111_XFF_MODE"] = mode
        report["VHOST111_INCLUDE_FILES"] = str(min(len({s for _, s in server_directives}), 99))
        report["NGINX_LOADED_PROCESS_CONFIG"] = "UNVERIFIED"
        report.update(classify_db(NPM_DB))

        after = {exact_container_id(docker_ps(), NPM_CONTAINER), exact_container_id(docker_ps(), LEGACY_CONTAINER)}
        report["DOCKER_IDENTITY_UNCHANGED"] = "TRUE" if after == {npm_id, legacy_id} else "FALSE"

        safe = mode in SAFE_MODES
        report["CADDY_XFF_TRUST_GATE"] = "SAFE_TO_ENABLE" if safe else "KEEP_FAIL_CLOSED"
        report["VHOST111_ROOT_DIAG"] = "PASS" if safe and report["DOCKER_IDENTITY_UNCHANGED"] == "TRUE" else "BLOCKED"
        emit(report)
        return 0 if report["VHOST111_ROOT_DIAG"] == "PASS" else 2
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as exc:
        reason = str(exc) if isinstance(exc, ValueError) else "UNVERIFIED"
        if not re.fullmatch(r"[A-Z_]+", reason):
            reason = "UNVERIFIED"
        report["VHOST111_ROOT_DIAG"] = "BLOCKED"
        report["CODE"] = reason
        report["CADDY_XFF_TRUST_GATE"] = "KEEP_FAIL_CLOSED"
        emit(report)
        return 2


if __name__ == "__main__":
    sys.exit(main())
