"""Offline tests for the fail-closed root vhost-111 diagnostic.

Everything here runs without Docker, without the OMV host and without network:
synthetic `nginx -T` dumps, synthetic `docker ps` output and a temporary SQLite DB.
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


def parsed_pair(sections: dict[str, str]):
    d = dump(sections)
    s = diag.parse_sections(d)
    host_path, host_body = diag.host111_section(s)
    server_parsed = diag.parse_contexts(diag.expand_config(host_body, host_path, s))
    http_directives = []
    for path, bodies in s.items():
        if "/proxy_host/" in path:
            continue
        http_directives.extend(diag.expand_config(bodies[0], path, s, skip_vhost_includes=True))
    http_parsed = diag.parse_contexts(http_directives)
    return http_parsed, server_parsed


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
        http_parsed, server_parsed = parsed_pair(BASE)
        self.assertEqual(diag.count_server_blocks(server_parsed), 1)
        self.assertEqual(diag.effective_xff(http_parsed, server_parsed), diag.APPEND)

    def test_server_level_include_of_proxy_conf_wins(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    include /data/nginx/proxy.conf;\n"
            "    location / { proxy_pass http://newsflux:8080; }\n}\n"
        )
        http_parsed, server_parsed = parsed_pair(sections)
        self.assertEqual(diag.effective_xff(http_parsed, server_parsed), diag.APPEND)

    def test_server_headers_cut_inheritance_even_without_xff(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    proxy_set_header X-Real-IP $remote_addr;\n"
            "    location / { proxy_pass http://x:1; }\n}\n"
        )
        http_parsed, server_parsed = parsed_pair(sections)
        self.assertEqual(diag.effective_xff(http_parsed, server_parsed), diag.PASSTHROUGH)

    def test_replace_mode(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    proxy_set_header X-Forwarded-For $remote_addr;\n}\n"
        )
        http_parsed, server_parsed = parsed_pair(sections)
        self.assertEqual(diag.effective_xff(http_parsed, server_parsed), diag.REPLACE)

    def test_client_passthrough_value(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = (
            "server {\n    proxy_set_header X-Forwarded-For $http_x_forwarded_for;\n}\n"
        )
        http_parsed, server_parsed = parsed_pair(sections)
        self.assertEqual(diag.effective_xff(http_parsed, server_parsed), diag.PASSTHROUGH)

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
        http_parsed, server_parsed = parsed_pair(sections)
        self.assertEqual(diag.effective_xff(http_parsed, server_parsed), diag.ABSENT)

    def test_multiple_server_blocks_flagged(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = "server {}\nserver {}\n"
        _, server_parsed = parsed_pair(sections)
        self.assertEqual(diag.count_server_blocks(server_parsed), 2)

    def test_duplicate_111_section_is_ambiguous(self):
        s = diag.parse_sections(dump(BASE) + dump({"/data/nginx/proxy_host/111.conf": "server {}\n"}))
        with self.assertRaises(ValueError):
            diag.host111_section(s)

    def test_missing_include_fails_closed(self):
        sections = dict(BASE)
        sections["/data/nginx/proxy_host/111.conf"] = "server {\n    include /data/nginx/nope.conf;\n}\n"
        with self.assertRaises(ValueError):
            parsed_pair(sections)

    def test_include_cycle_fails_closed(self):
        sections = {
            "/data/nginx/a.conf": "include /data/nginx/b.conf;\n",
            "/data/nginx/b.conf": "include /data/nginx/a.conf;\n",
        }
        with self.assertRaises(ValueError):
            diag.expand_config("include /data/nginx/a.conf;\n", "/etc/nginx/nginx.conf", diag.parse_sections(dump(sections)))

    def test_glob_include_resolves(self):
        sections = {
            "/etc/nginx/nginx.conf": "http { include /data/nginx/conf.d/*.conf; }\n",
            "/data/nginx/conf.d/00-proxy.conf": "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n",
            "/data/nginx/proxy_host/111.conf": "server {\n    location / { proxy_pass http://x:1; }\n}\n",
        }
        http_parsed, server_parsed = parsed_pair(sections)
        self.assertEqual(diag.effective_xff(http_parsed, server_parsed), diag.APPEND)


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


if __name__ == "__main__":
    unittest.main()
