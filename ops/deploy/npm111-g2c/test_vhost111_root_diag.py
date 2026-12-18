"""Offline tests for the fail-closed root vhost-111 diagnostic.

Everything here runs without Docker, without the OMV host and without network:
synthetic `nginx -T` dumps, synthetic `docker ps` output and a temporary SQLite DB.

Adversarial coverage: optional includes / empty globs (valid nginx), relative
includes resolved against the nginx conf prefix (not the including file's
directory), duplicate sections and diamonds, include cycles, path
normalization, proxy_set_header inheritance across http/server/location,
sanitized focal include categories, and output that never leaks paths/secrets.
"""

import contextlib
import io
import os
import sqlite3
import tempfile
import unittest
import unittest.mock

import vhost111_root_diag as diag


def dump(sections: dict[str, str]) -> str:
    return "".join(f"# configuration file {path}:\n{body}" for path, body in sections.items())


BASE = {
    "/etc/nginx/nginx.conf": (
        "events {}\nhttp {\n"
        "    include /data/nginx/proxy.conf;\n"
        "    include /data/nginx/proxy_host/*.conf;\n"
        "}\n"
    ),
    "/data/nginx/proxy.conf": (
        "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n"
        "proxy_set_header X-Real-IP $remote_addr;\n"
    ),
    "/data/nginx/proxy_host/111.conf": (
        "server {\n    listen 80;\n    location / {\n"
        "        proxy_pass http://newsflux:8080;\n"
        "    }\n}\n"
    ),
}


def tree_pair(sections: dict[str, str]):
    """Expand the full tree from the root (first dump section) and return
    (parsed, server_ctx) for vhost 111."""
    d = dump(sections)
    ordered = diag.parse_sections_ordered(d)
    s = diag.parse_sections(d)
    root_path, root_body = ordered[0]
    parsed = diag.parse_contexts(diag.expand_config(root_body, root_path, s))
    host_path, _ = diag.host111_section(ordered)
    return parsed, diag.server_block(parsed, host_path)


class ExactIdentityTests(unittest.TestCase):
    # Current inventory: npm + newsflux exactly; the retired fallback container
    # (ledger 2026-11-29) is absent and must not be required.
    PS = "abc123\tnpm\ndef456\tlifeos-sync-caddy\nghi789\tnewsflux\n"

    def test_exact_unique_match(self):
        self.assertEqual(diag.exact_container_id(self.PS, "npm"), "abc123")
        self.assertEqual(diag.exact_container_id(self.PS, diag.NEWSFLUX_CONTAINER), "ghi789")

    def test_substring_or_partial_never_matches(self):
        for want in ("caddy", "newsflux-caddy", "sync-caddy", "pr188", "news", "flux"):
            with self.assertRaises(ValueError):
                diag.exact_container_id(self.PS, want)

    def test_retired_fallback_absent_is_not_an_error_for_identity(self):
        # Absence of the retired container raises only in the exact-match helper;
        # main() treats that as informational (RETIRED_FALLBACK_CONTAINER=ABSENT).
        with self.assertRaises(ValueError):
            diag.exact_container_id(self.PS, diag.RETIRED_FALLBACK_CONTAINER)

    def test_duplicate_exact_name_is_ambiguous(self):
        with self.assertRaises(ValueError):
            diag.exact_container_id("a1\tnpm\nb2\tnpm\n", "npm")


class DumpParsingTests(unittest.TestCase):
    def test_http_level_append_is_inherited_by_vhost111(self):
        parsed, sctx = tree_pair(BASE)
        self.assertEqual(diag.count_server_blocks(parsed, diag.host111_section(diag.parse_sections_ordered(dump(BASE)))[0]), 1)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)

    def test_server_level_include_of_proxy_conf_wins(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    include /data/nginx/proxy.conf;\n"
            "    location / { proxy_pass http://newsflux:8080; }\n}\n"
        )
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)

    def test_location_level_include_of_proxy_conf_wins(self):
        # NPM-style: proxy.conf included inside `location /`; the location's own
        # proxy_set_header set cuts inheritance from server/http for its requests.
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/proxy_host/*.conf;\n}\n",
            "/data/nginx/proxy.conf": (
                "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n"
                "proxy_set_header X-Real-IP $remote_addr;\n"
            ),
            "/data/nginx/proxy_host/111.conf": (
                "server {\n    listen 80;\n    location / {\n"
                "        proxy_pass http://newsflux:8080;\n"
                "        include /data/nginx/proxy.conf;\n"
                "    }\n}\n"
            ),
        }
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)

    def test_server_headers_cut_inheritance_even_without_xff(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    proxy_set_header X-Real-IP $remote_addr;\n"
            "    location / { proxy_pass http://x:1; }\n}\n"
        )
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.PASSTHROUGH)

    def test_location_headers_cut_inheritance_even_without_xff(self):
        # http has APPEND, but the location defines its own header set without
        # XFF: the client-supplied header passes through at that location.
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    location / {\n        proxy_pass http://x:1;\n"
            "        proxy_set_header X-Real-IP $remote_addr;\n    }\n}\n"
        )
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.PASSTHROUGH)

    def test_server_cut_but_location_include_restores_append(self):
        # server sets X-Real-IP only (cuts http inheritance), location / includes
        # proxy.conf with XFF APPEND: effective mode at location / is APPEND.
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    proxy_set_header X-Real-IP $remote_addr;\n"
            "    location / {\n        proxy_pass http://newsflux:8080;\n"
            "        include /data/nginx/proxy.conf;\n    }\n}\n"
        )
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)

    def test_conflicting_locations_are_unverified(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n"
            "    location / {\n        proxy_pass http://x:1;\n"
            "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    }\n"
            "    location /api {\n        proxy_pass http://x:2;\n"
            "        proxy_set_header X-Forwarded-For $http_x_forwarded_for;\n    }\n}\n"
        )
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), "UNVERIFIED")

    def test_replace_mode(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    proxy_set_header X-Forwarded-For $remote_addr;\n}\n"
        )
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.REPLACE)

    def test_client_passthrough_value(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    proxy_set_header X-Forwarded-For $http_x_forwarded_for;\n}\n"
        )
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.PASSTHROUGH)

    def test_cleared_header(self):
        self.assertEqual(diag.classify_xff_value('""'), diag.CLEARED)
        self.assertEqual(diag.classify_xff_value(""), diag.CLEARED)

    def test_unknown_value_is_unverified(self):
        self.assertEqual(diag.classify_xff_value("$some_custom_thing"), "UNVERIFIED")

    def test_no_headers_anywhere_is_absent(self):
        sections = {
            "/etc/nginx/nginx.conf": "http { include /data/nginx/proxy_host/*.conf; }\n",
            "/data/nginx/proxy_host/111.conf": "server {\n    location / { proxy_pass http://x:1; }\n}\n",
        }
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.ABSENT)

    def test_multiple_server_blocks_flagged(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = "server {}\nserver {}\n"
        d = dump(sections)
        ordered = diag.parse_sections_ordered(d)
        s = diag.parse_sections(d)
        root_path, root_body = ordered[0]
        parsed = diag.parse_contexts(diag.expand_config(root_body, root_path, s))
        host_path, _ = diag.host111_section(ordered)
        self.assertEqual(diag.count_server_blocks(parsed, host_path), 2)
        with self.assertRaises(ValueError):
            diag.server_block(parsed, host_path)

    def test_duplicate_111_section_identical_is_not_ambiguous(self):
        # nginx -T prints one section per inclusion: the same file twice with
        # identical bodies is valid and must not fail.
        ordered = diag.parse_sections_ordered(dump(BASE) + dump({"/data/nginx/proxy_host/111.conf": BASE["/data/nginx/proxy_host/111.conf"]}))
        path, body = diag.host111_section(ordered)
        self.assertTrue(path.endswith("/proxy_host/111.conf"))
        self.assertEqual(body.strip(), BASE["/data/nginx/proxy_host/111.conf"].strip())

    def test_duplicate_111_section_differing_is_ambiguous(self):
        ordered = diag.parse_sections_ordered(dump(BASE) + dump({"/data/nginx/proxy_host/111.conf": "server {}\n"}))
        with self.assertRaises(ValueError):
            diag.host111_section(ordered)

    def test_missing_include_fails_closed(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = "server {\n    include /data/nginx/nope.conf;\n}\n"
        with self.assertRaises(ValueError):
            tree_pair(sections)

    def test_include_cycle_fails_closed(self):
        sections = {
            "/data/nginx/a.conf": "include /data/nginx/b.conf;\n",
            "/data/nginx/b.conf": "include /data/nginx/a.conf;\n",
        }
        with self.assertRaises(ValueError):
            diag.expand_config("include /data/nginx/a.conf;\n", "/etc/nginx/nginx.conf", diag.parse_sections(dump(sections)))

    def test_glob_include_resolves(self):
        sections = {
            "/etc/nginx/nginx.conf": "http { include /data/nginx/conf.d/*.conf; include /data/nginx/proxy_host/*.conf; }\n",
            "/data/nginx/conf.d/00-proxy.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
            "/data/nginx/proxy_host/111.conf": "server {\n    location / { proxy_pass http://x:1; }\n}\n",
        }
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)


class IncludeSemanticsTests(unittest.TestCase):
    """Adversarial include semantics: optional/empty globs, relative includes,
    duplicates/diamonds, normalization, and sanitized failure categories."""

    def expand_root(self, sections, conf_prefix="/etc/nginx", stats=None):
        d = dump(sections)
        ordered = diag.parse_sections_ordered(d)
        s = diag.parse_sections(d)
        root_path, root_body = ordered[0]
        return diag.expand_config(root_body, root_path, s, conf_prefix=conf_prefix, stats=stats)

    def test_empty_glob_is_valid_not_missing(self):
        # `include /etc/nginx/conf.d/*.conf;` with an empty conf.d is valid
        # nginx (optional include): must resolve to nothing, never INCLUDE_MISSING.
        sections = {
            "/etc/nginx/nginx.conf": (
                "events {}\nhttp {\n"
                "    include /etc/nginx/conf.d/*.conf;\n"
                "    include /data/nginx/proxy.conf;\n"
                "    include /data/nginx/proxy_host/*.conf;\n}\n"
            ),
            "/data/nginx/proxy.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
            "/data/nginx/proxy_host/111.conf": "server {\n    location / { proxy_pass http://x:1; }\n}\n",
        }
        stats: dict[str, int] = {}
        expanded = self.expand_root(sections, stats=stats)
        self.assertEqual(stats.get("EMPTY_GLOB"), 1)
        self.assertEqual(stats.get("GLOB"), 2)
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)

    def test_glob_matching_multiple_files(self):
        sections = {
            "/etc/nginx/nginx.conf": "http { include /data/nginx/conf.d/*.conf; include /data/nginx/proxy_host/*.conf; }\n",
            "/data/nginx/conf.d/00-a.conf": "proxy_set_header X-Real-IP $remote_addr;\n",
            "/data/nginx/conf.d/01-b.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
            "/data/nginx/proxy_host/111.conf": "server {\n    location / { proxy_pass http://x:1; }\n}\n",
        }
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)

    def test_relative_include_resolves_against_conf_prefix(self):
        # nginx resolves `include snippets/proxy.conf;` against the CONF PREFIX
        # (/etc/nginx — dir of the main config), NOT against /data/nginx (dir of
        # the including file).
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/proxy_host/*.conf;\n}\n",
            "/etc/nginx/snippets/proxy.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
            "/data/nginx/proxy_host/111.conf": (
                "server {\n    location / {\n        proxy_pass http://x:1;\n"
                "        include snippets/proxy.conf;\n    }\n}\n"
            ),
        }
        parsed, sctx = tree_pair(sections)
        self.assertEqual(diag.effective_xff(parsed, sctx), diag.APPEND)

    def test_relative_include_conf_prefix_override(self):
        sections = {
            "/opt/npm/nginx.conf": "http {\n    include /data/nginx/proxy_host/*.conf;\n}\n",
            "/opt/npm/snippets/proxy.conf": "proxy_set_header X-Forwarded-For $remote_addr;\n",
            "/data/nginx/proxy_host/111.conf": (
                "server {\n    location / {\n        proxy_pass http://x:1;\n"
                "        include snippets/proxy.conf;\n    }\n}\n"
            ),
        }
        d = dump(sections)
        ordered = diag.parse_sections_ordered(d)
        s = diag.parse_sections(d)
        root_path, root_body = ordered[0]
        # derived conf prefix = dirname of the root section
        expanded = diag.expand_config(root_body, root_path, s, conf_prefix="/opt/npm")
        parsed = diag.parse_contexts(expanded)
        host_path, _ = diag.host111_section(ordered)
        self.assertEqual(diag.effective_xff(parsed, diag.server_block(parsed, host_path)), diag.REPLACE)

    def test_relative_include_missing_reports_category_and_kind(self):
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/proxy_host/*.conf;\n}\n",
            "/data/nginx/proxy_host/111.conf": "server {\n    include snippets/nope.conf;\n}\n",
        }
        d = dump(sections)
        ordered = diag.parse_sections_ordered(d)
        s = diag.parse_sections(d)
        root_path, root_body = ordered[0]
        with self.assertRaises(diag.IncludeFailure) as cm:
            diag.expand_config(root_body, root_path, s, conf_prefix="/etc/nginx")
        self.assertEqual(str(cm.exception), "INCLUDE_MISSING")
        self.assertEqual(cm.exception.category, diag.CAT_ABSENT_LITERAL)
        self.assertEqual(cm.exception.kind, diag.KIND_RELATIVE)
        # the raw path must never be carried by the failure
        self.assertNotIn("nope", str(cm.exception.__dict__))

    def test_absolute_include_missing_reports_category_and_kind(self):
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/proxy_host/*.conf;\n}\n",
            "/data/nginx/proxy_host/111.conf": "server {\n    include /data/nginx/nope.conf;\n}\n",
        }
        d = dump(sections)
        ordered = diag.parse_sections_ordered(d)
        s = diag.parse_sections(d)
        root_path, root_body = ordered[0]
        with self.assertRaises(diag.IncludeFailure) as cm:
            diag.expand_config(root_body, root_path, s)
        self.assertEqual(cm.exception.category, diag.CAT_ABSENT_LITERAL)
        self.assertEqual(cm.exception.kind, diag.KIND_ABSOLUTE)

    def test_duplicate_identical_sections_deduplicated(self):
        # proxy.conf included at http level AND inside the vhost: the dump prints
        # it twice; both inclusions must work (no false ambiguity/cycle).
        proxy_conf = "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n"
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/proxy.conf;\n    include /data/nginx/proxy_host/*.conf;\n}\n",
            "/data/nginx/proxy.conf": proxy_conf,
            "/data/nginx/proxy_host/111.conf": (
                "server {\n    include /data/nginx/proxy.conf;\n"
                "    location / {\n        proxy_pass http://x:1;\n"
                "        include /data/nginx/proxy.conf;\n    }\n}\n"
            ),
        }
        d = dump(sections) + dump({"/data/nginx/proxy.conf": proxy_conf})
        ordered = diag.parse_sections_ordered(d)
        s = diag.parse_sections(d)
        root_path, root_body = ordered[0]
        expanded = diag.expand_config(root_body, root_path, s)
        parsed = diag.parse_contexts(expanded)
        host_path, _ = diag.host111_section(ordered)
        self.assertEqual(diag.effective_xff(parsed, diag.server_block(parsed, host_path)), diag.APPEND)

    def test_differing_bodies_for_one_path_fail_closed(self):
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/c.conf;\n}\n",
            "/data/nginx/c.conf": "proxy_set_header X-Real-IP $remote_addr;\n",
        }
        d = dump(sections) + dump({"/data/nginx/c.conf": "proxy_set_header X-Forwarded-For $remote_addr;\n"})
        s = diag.parse_sections(d)
        with self.assertRaises(diag.IncludeFailure) as cm:
            diag.expand_config(s["/etc/nginx/nginx.conf"][0], "/etc/nginx/nginx.conf", s)
        self.assertEqual(str(cm.exception), "INCLUDE_AMBIGUOUS")
        self.assertEqual(cm.exception.category, diag.CAT_AMBIGUOUS_BODY)

    def test_diamond_include_is_not_a_cycle(self):
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/a.conf;\n    include /data/nginx/b.conf;\n}\n",
            "/data/nginx/a.conf": "include /data/nginx/c.conf;\n",
            "/data/nginx/b.conf": "include /data/nginx/c.conf;\n",
            "/data/nginx/c.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
        }
        expanded = self.expand_root(sections)
        bodies = [d for d, _ in expanded]
        self.assertEqual(bodies.count("proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for"), 2)

    def test_path_normalization_matches(self):
        # include target spelled with `..` must match the dump section path.
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/proxy_host/../proxy.conf;\n}\n",
            "/data/nginx/proxy.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
        }
        expanded = self.expand_root(sections)
        self.assertIn("proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for", [d for d, _ in expanded])

    def test_true_cycle_still_fails_closed(self):
        sections = {
            "/etc/nginx/nginx.conf": "http {\n    include /data/nginx/a.conf;\n}\n",
            "/data/nginx/a.conf": "include /data/nginx/b.conf;\n",
            "/data/nginx/b.conf": "include /data/nginx/a.conf;\n",
        }
        with self.assertRaises(diag.IncludeFailure) as cm:
            self.expand_root(sections)
        self.assertEqual(str(cm.exception), "INCLUDE_CYCLE")
        self.assertEqual(cm.exception.category, diag.CAT_CYCLE)

    def test_quoted_include_target(self):
        sections = {
            "/etc/nginx/nginx.conf": 'http {\n    include "/data/nginx/proxy.conf";\n}\n',
            "/data/nginx/proxy.conf": "proxy_set_header X-Forwarded-For $remote_addr;\n",
        }
        expanded = self.expand_root(sections)
        self.assertIn("proxy_set_header X-Forwarded-For $remote_addr", [d for d, _ in expanded])


class SqliteCrossCheckTests(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix=".sqlite3")
        os.close(fd)
        con = sqlite3.connect(self.path)
        con.execute("CREATE TABLE proxy_host (id INTEGER, advanced_config TEXT, enabled INTEGER, is_deleted INTEGER)")
        con.execute(
            "INSERT INTO proxy_host VALUES (111, ?, 1, 0)",
            ("server { proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }",),
        )
        con.commit()
        con.close()

    def tearDown(self):
        for suffix in ("", "-wal", "-shm", "-journal"):
            try:
                os.remove(self.path + suffix)
            except FileNotFoundError:
                pass

    def test_row_111_classified(self):
        r = diag.classify_db(self.path)
        self.assertEqual(r["DB_READ"], "OK")
        self.assertEqual(r["DB_SOURCE"], "HOST")
        self.assertEqual(r["DB_ROW_111"], "PRESENT")
        self.assertEqual(r["DB_ENABLED"], "TRUE")
        self.assertEqual(r["DB_DELETED"], "FALSE")
        self.assertEqual(r["DB_XFF_MODE"], diag.APPEND)
        self.assertGreater(int(r["DB_ADVANCED_LEN"]), 0)

    def test_read_only_open_creates_no_journal(self):
        diag.classify_db(self.path)
        self.assertFalse(os.path.exists(self.path + "-wal"))
        self.assertFalse(os.path.exists(self.path + "-shm"))
        self.assertFalse(os.path.exists(self.path + "-journal"))

    def test_missing_db_is_unverified(self):
        r = diag.classify_db(self.path + ".does-not-exist")
        self.assertEqual(r["DB_READ"], "UNVERIFIED")
        self.assertEqual(r["DB_SOURCE"], "UNVERIFIED")
        self.assertEqual(r["DB_XFF_MODE"], "UNVERIFIED")

    def test_unexpected_schema_is_unverified(self):
        fd, path = tempfile.mkstemp(suffix=".sqlite3")
        os.close(fd)
        try:
            con = sqlite3.connect(path)
            con.execute("CREATE TABLE other (id INTEGER)")
            con.commit()
            con.close()
            r = diag.classify_db(path)
            self.assertEqual(r["DB_READ"], "UNVERIFIED")
        finally:
            os.remove(path)

    def test_container_db_classified_from_bytes_in_memory(self):
        # The DB may live only inside the NPM container: `docker exec cat` streams it
        # out and classify_db_bytes loads it into a :memory: connection (no temp file).
        with open(self.path, "rb") as fh:
            data = fh.read()
        r = diag.classify_db_bytes(data)
        self.assertEqual(r["DB_READ"], "OK")
        self.assertEqual(r["DB_ROW_111"], "PRESENT")
        self.assertEqual(r["DB_XFF_MODE"], diag.APPEND)

    def test_classify_db_falls_back_to_container_read(self):
        with open(self.path, "rb") as fh:
            data = fh.read()
        missing = self.path + ".inside-container-only"
        with unittest.mock.patch.object(diag, "output_bytes", return_value=(0, data)) as m:
            r = diag.classify_db(missing, npm_id="abc123")
        m.assert_called_once()
        self.assertEqual(r["DB_SOURCE"], "CONTAINER")
        self.assertEqual(r["DB_READ"], "OK")
        self.assertEqual(r["DB_XFF_MODE"], diag.APPEND)

    def test_classify_db_container_failure_is_unverified(self):
        missing = self.path + ".inside-container-only"
        with unittest.mock.patch.object(diag, "output_bytes", return_value=(1, b"")):
            r = diag.classify_db(missing, npm_id="abc123")
        self.assertEqual(r["DB_READ"], "UNVERIFIED")
        self.assertEqual(r["DB_SOURCE"], "UNVERIFIED")

    def test_classify_db_garbage_bytes_is_unverified(self):
        self.assertEqual(diag.classify_db_bytes(b"not a sqlite db")["DB_READ"], "UNVERIFIED")


class ReportSanitizerTests(unittest.TestCase):
    def test_emit_only_prints_sanitized_key_values(self):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            diag.emit({"B": "PASS", "A": "raw value with spaces", "C": "x-forwarded-for $remote_addr"})
        lines = buf.getvalue().splitlines()
        for line in lines:
            self.assertRegex(line, r"^[A-Z0-9_]+=[A-Z0-9_]+$")
        self.assertIn("A=UNVERIFIED", lines)
        self.assertIn("C=UNVERIFIED", lines)
        self.assertNotIn("remote_addr", buf.getvalue())

    def test_emit_never_leaks_paths(self):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            diag.emit({"INCLUDE_MISSING_PATH": "/data/nginx/nope.conf", "X": "/etc/nginx/snippets/a.conf"})
        out = buf.getvalue()
        for line in out.splitlines():
            self.assertRegex(line, r"^[A-Z0-9_]+=[A-Z0-9_]+$")
        self.assertNotIn("/data", out)
        self.assertNotIn("/etc", out)
        self.assertNotIn("nope", out)
        self.assertIn("INCLUDE_MISSING_PATH=UNVERIFIED", out.splitlines())

    def test_include_failure_tokens_are_sanitized(self):
        for category in (diag.CAT_ABSENT_LITERAL, diag.CAT_AMBIGUOUS_BODY, diag.CAT_CYCLE, diag.CAT_LIMIT):
            self.assertRegex(category, r"^[A-Z0-9_]+$")
        for kind in (diag.KIND_ABSOLUTE, diag.KIND_RELATIVE, diag.KIND_GLOB):
            self.assertRegex(kind, r"^[A-Z0-9_]+$")

    def test_safe_modes(self):
        self.assertEqual(diag.SAFE_MODES, {diag.APPEND, diag.REPLACE})


class GateTests(unittest.TestCase):
    def test_clean_run_is_partial_with_hold_gate(self):
        # Disk mode (even APPEND/REPLACE) never yields SAFE_TO_ENABLE/PASS:
        # worker config, additional edge (real_ip/fixed IP) and network stay UNVERIFIED.
        fields = diag.gate_fields(identity_unchanged=True)
        self.assertEqual(fields["VHOST111_ROOT_DIAG"], "PARTIAL_DISK_ONLY")
        self.assertEqual(fields["CADDY_XFF_TRUST_GATE"], "HOLD")
        self.assertNotIn("SAFE_TO_ENABLE", fields.values())
        self.assertNotIn("PASS", fields.values())

    def test_identity_drift_is_blocked(self):
        fields = diag.gate_fields(identity_unchanged=False)
        self.assertEqual(fields["VHOST111_ROOT_DIAG"], "BLOCKED")
        self.assertEqual(fields["CADDY_XFF_TRUST_GATE"], "HOLD")

    def test_sanitized_gate_values_pass_emit(self):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            diag.emit(diag.gate_fields(True))
        for line in buf.getvalue().splitlines():
            self.assertRegex(line, r"^[A-Z0-9_]+=[A-Z0-9_]+$")


class MainIntegrationTests(unittest.TestCase):
    """End-to-end main() with mocked docker: clean focal run, and BLOCKED runs
    that identify the missing include by sanitized category/cause only."""

    PS = "abc123\tnpm\nghi789\tnewsflux\n"

    CLEAN_DUMP_SECTIONS = {
        # empty glob (valid) + relative include (conf prefix) + location-level
        # proxy.conf include (NPM style)
        "/etc/nginx/nginx.conf": (
            "events {}\nhttp {\n"
            "    include /etc/nginx/conf.d/*.conf;\n"
            "    include snippets/extra.conf;\n"
            "    include /data/nginx/proxy_host/*.conf;\n"
            "}\n"
        ),
        "/etc/nginx/snippets/extra.conf": "proxy_set_header X-Real-IP $remote_addr;\n",
        "/data/nginx/proxy.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
        "/data/nginx/proxy_host/111.conf": (
            "server {\n    listen 80;\n    location / {\n"
            "        proxy_pass http://newsflux:8080;\n"
            "        include /data/nginx/proxy.conf;\n"
            "    }\n}\n"
        ),
    }

    def _run_main(self, dump_text: str, focal: bool):
        def fake_output(cmd):
            if "ps" in cmd:
                return 0, self.PS
            if "nginx" in cmd:
                return 0, dump_text
            if "cat" in cmd:
                return 0, "server {}\n"
            raise AssertionError(f"unexpected cmd: {cmd}")

        buf = io.StringIO()
        with unittest.mock.patch.object(diag, "output", side_effect=fake_output), \
             unittest.mock.patch.object(diag, "classify_db", return_value=diag._db_defaults()), \
             unittest.mock.patch.dict(os.environ, {"VHOST111_FOCAL": "1" if focal else ""}):
            with contextlib.redirect_stdout(buf):
                rc = diag.main()
        lines = buf.getvalue().splitlines()
        report = dict(line.split("=", 1) for line in lines)
        return rc, report, buf.getvalue()

    def test_clean_focal_run_is_partial_hold_with_stats_and_no_paths(self):
        rc, report, raw = self._run_main(dump(self.CLEAN_DUMP_SECTIONS), focal=True)
        self.assertEqual(rc, 0)
        for line in raw.splitlines():
            self.assertRegex(line, r"^[A-Z0-9_]+=[A-Z0-9_]+$")
        self.assertEqual(report["VHOST111_ROOT_DIAG"], "PARTIAL_DISK_ONLY")
        self.assertEqual(report["CADDY_XFF_TRUST_GATE"], "HOLD")
        self.assertEqual(report["VHOST111_XFF_MODE"], diag.APPEND)
        self.assertEqual(report["VHOST111_XFF_MODE_SAFE"], "TRUE")
        self.assertEqual(report["NGINX_T_RETURN_CODE"], "OK")
        self.assertEqual(report["CONTAINER_IDENTITY"], "EXACT_UNIQUE")
        self.assertEqual(report["RETIRED_FALLBACK_CONTAINER"], "ABSENT")
        self.assertEqual(report["HOST111_ON_DISK"], "READ")
        self.assertEqual(report["HOST_WRITES"], "NONE")
        self.assertEqual(report["SECRETS_PRINTED"], "NO")
        self.assertEqual(report["DOCKER_IDENTITY_UNCHANGED"], "TRUE")
        self.assertEqual(report["NGINX_LOADED_PROCESS_CONFIG"], "UNVERIFIED")
        # focal sanitized counters
        self.assertEqual(report["INCLUDE_FOCAL"], "ON")
        self.assertEqual(report["INCLUDE_PREFIX_SOURCE"], "DERIVED")
        self.assertEqual(report["INCLUDE_EMPTY_GLOB_COUNT"], "1")
        self.assertEqual(report["INCLUDE_RELATIVE_COUNT"], "1")
        # security: no paths or config fragments leak
        self.assertNotIn("/data", raw)
        self.assertNotIn("/etc", raw)
        self.assertNotIn("proxy_add_x_forwarded_for", raw)
        self.assertNotIn("newsflux:8080", raw)

    def test_clean_non_focal_run_has_no_focal_fields(self):
        rc, report, _raw = self._run_main(dump(self.CLEAN_DUMP_SECTIONS), focal=False)
        self.assertEqual(rc, 0)
        self.assertEqual(report["VHOST111_ROOT_DIAG"], "PARTIAL_DISK_ONLY")
        self.assertEqual(report["CADDY_XFF_TRUST_GATE"], "HOLD")
        self.assertNotIn("INCLUDE_FOCAL", report)
        self.assertNotIn("INCLUDE_EMPTY_GLOB_COUNT", report)

    def test_blocked_absolute_missing_include_reports_category(self):
        sections = dict(self.CLEAN_DUMP_SECTIONS)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    location / {\n        proxy_pass http://x:1;\n"
            "        include /data/nginx/nope.conf;\n    }\n}\n"
        )
        rc, report, raw = self._run_main(dump(sections), focal=True)
        self.assertEqual(rc, 2)
        self.assertEqual(report["VHOST111_ROOT_DIAG"], "BLOCKED")
        self.assertEqual(report["CODE"], "INCLUDE_MISSING")
        self.assertEqual(report["CADDY_XFF_TRUST_GATE"], "KEEP_FAIL_CLOSED")
        self.assertEqual(report["INCLUDE_MISSING_CATEGORY"], diag.CAT_ABSENT_LITERAL)
        self.assertEqual(report["INCLUDE_MISSING_KIND"], diag.KIND_ABSOLUTE)
        self.assertEqual(report["INCLUDE_FOCAL"], "ON")
        for line in raw.splitlines():
            self.assertRegex(line, r"^[A-Z0-9_]+=[A-Z0-9_]+$")
        self.assertNotIn("nope", raw)
        self.assertNotIn("/data", raw)

    def test_blocked_relative_missing_include_reports_relative_kind(self):
        sections = dict(self.CLEAN_DUMP_SECTIONS)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    location / {\n        proxy_pass http://x:1;\n"
            "        include snippets/nope.conf;\n    }\n}\n"
        )
        rc, report, raw = self._run_main(dump(sections), focal=True)
        self.assertEqual(rc, 2)
        self.assertEqual(report["CODE"], "INCLUDE_MISSING")
        self.assertEqual(report["INCLUDE_MISSING_CATEGORY"], diag.CAT_ABSENT_LITERAL)
        self.assertEqual(report["INCLUDE_MISSING_KIND"], diag.KIND_RELATIVE)
        self.assertEqual(report["CADDY_XFF_TRUST_GATE"], "KEEP_FAIL_CLOSED")
        self.assertNotIn("nope", raw)

    def test_blocked_category_present_even_without_focal(self):
        sections = dict(self.CLEAN_DUMP_SECTIONS)
        sections["/data/nginx/proxy_host/111.conf"] = "server {\n    include /data/nginx/nope.conf;\n}\n"
        rc, report, _raw = self._run_main(dump(sections), focal=False)
        self.assertEqual(rc, 2)
        self.assertEqual(report["CODE"], "INCLUDE_MISSING")
        self.assertEqual(report["INCLUDE_MISSING_CATEGORY"], diag.CAT_ABSENT_LITERAL)
        self.assertNotIn("INCLUDE_FOCAL", report)

    def test_empty_glob_alone_does_not_block(self):
        # Regression for the operator BLOCKED/INCLUDE_MISSING return: a valid
        # nginx config with an empty optional glob must run to PARTIAL+HOLD.
        sections = {
            "/etc/nginx/nginx.conf": (
                "events {}\nhttp {\n"
                "    include /etc/nginx/conf.d/*.conf;\n"
                "    include /data/nginx/proxy_host/*.conf;\n}\n"
            ),
            "/data/nginx/proxy_host/111.conf": (
                "server {\n    location / {\n        proxy_pass http://newsflux:8080;\n"
                "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    }\n}\n"
            ),
        }
        rc, report, raw = self._run_main(dump(sections), focal=True)
        self.assertEqual(rc, 0)
        self.assertEqual(report["VHOST111_ROOT_DIAG"], "PARTIAL_DISK_ONLY")
        self.assertEqual(report["CADDY_XFF_TRUST_GATE"], "HOLD")
        self.assertEqual(report["VHOST111_XFF_MODE"], diag.APPEND)
        self.assertEqual(report["INCLUDE_EMPTY_GLOB_COUNT"], "1")
        self.assertNotIn("CODE", report)


if __name__ == "__main__":
    unittest.main()
