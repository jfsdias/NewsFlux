"""Owner-run deploy script for the reading-signals sidecar (ops/deploy/reading-signals/deploy.sh).

Runs the real script against a fake `docker` on PATH and a local git origin. No Docker daemon, network or host
path is used.
"""
from __future__ import annotations

import re
import os
import stat
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

from ops.deploy.sidecar_ip_cases import NETWORK_COMMANDS, SidecarIPCases

REPO = Path(__file__).resolve().parents[3]
SCRIPT = REPO / "ops/deploy/reading-signals/deploy.sh"
IMAGE = "sha256:" + "ab" * 32

FAKE_DOCKER = textwrap.dedent(r'''
    #!/usr/bin/env bash
    set -u
    echo "$*" >>"$FAKE_LOG"
    case "$1" in
      network)
        [[ "$3" == "${FAKE_MISSING_NETWORK:-}" ]] && exit 1
        exit 0 ;;
      build) echo "$FAKE_IMAGE"; exit 0 ;;
      exec)
        [[ "$*" == *"services.reading_signals.maintenance backup"* ]] || exit 1
        [[ -n "${FAKE_BACKUP_FAILS:-}" ]] && exit 1
        echo /data/backups/reading-signals-20261128T000000Z.sqlite3
        echo /data/backups/reader-choices-20261128T000000Z.sqlite3; exit 0 ;;
      image) [[ "$3" == "${FAKE_MISSING_IMAGE:-}" ]] && exit 1; exit 0 ;;
      logs)
        [[ -n "${FAKE_LOGS_FAIL:-}" ]] && exit 1
        printf 'startup ok\nSENTINEL_CONTAINER_LOG\n'
        exit 0 ;;
      compose)
        env_file=""; prev=""
        for arg in "$@"; do [[ "$prev" == "--env-file" ]] && env_file="$arg"; prev="$arg"; done
        if [[ "$*" == *" config --format json" ]]; then
          ip="$(sed -n 's/^READING_SIGNALS_READER_IP=//p' "$env_file")"
          [[ -n "${FAKE_OLD_COMPOSE:-}" ]] && ip=""
          printf '{"networks":{"reader_private":{"name":"newsflux_pilot_summary_private"}},"services":{"reading-signals":{"networks":{"reader_private":{"aliases":["reading-signals"],"ipv4_address":"%s"}}}}}\n' "${READING_SIGNALS_READER_IP-$ip}"
        fi
        if [[ "$*" == *" up "* ]]; then
          grep '^READING_SIGNALS_IMAGE=' "$env_file" | cut -d= -f2 >"$FAKE_RUNNING"
        fi
        [[ "$*" == *" down "* || "$*" == *" down" ]] && rm -f "$FAKE_RUNNING"
        exit 0 ;;
      inspect)
        if [[ "$*" == *"NetworkSettings.Networks"* ]]; then
          [[ -n "${FAKE_READER_IP:-}" ]] || exit 0
          printf '%s\n' "$FAKE_READER_IP"; exit 0
        fi
        [[ "$*" == *"newsflux-reading-signals"* ]] || exit 1
        [[ -f "$FAKE_RUNNING" ]] || exit 1
        if [[ "$*" == *"com.docker.compose.project"* ]]; then echo newsflux-reading-signals/reading-signals; exit 0; fi
        if [[ "$*" == *"State.Health"* ]]; then
          img="$(cat "$FAKE_RUNNING" 2>/dev/null || true)"
          if [[ -n "${FAKE_UNHEALTHY_IMAGE:-}" ]]; then
            [[ "$img" == "$FAKE_UNHEALTHY_IMAGE" ]] && echo unhealthy || echo healthy
          else
            printf '%s\n' "${FAKE_HEALTH:-healthy}"
          fi
          exit 0
        fi
        if [[ "$*" == *"{{.Image}}"* ]]; then
          if [[ -n "${FAKE_RUNNING_IMAGE_MISMATCH:-}" && "$(cat "$FAKE_RUNNING")" == "$FAKE_IMAGE" ]]; then
            echo "sha256:badbad"
          else
            cat "$FAKE_RUNNING"
          fi
          exit 0
        fi
        exit 0 ;;
    esac
    exit 1
''').lstrip()


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


class DeployScriptTests(SidecarIPCases, unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        origin = root / "origin"
        compose = origin / "ops/deploy/reading-signals/compose.yaml"
        compose.parent.mkdir(parents=True)
        compose.write_text((REPO / "ops/deploy/reading-signals/compose.yaml").read_text())
        dockerfile = origin / "services/reading_signals/Dockerfile"
        dockerfile.parent.mkdir(parents=True)
        dockerfile.write_text("FROM scratch\n")
        git("init", "-q", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "add", "-A", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "source", cwd=origin)
        self.sha = git("rev-parse", "HEAD", cwd=origin)
        bindir = root / "bin"
        bindir.mkdir()
        (bindir / "docker").write_text(FAKE_DOCKER.replace('case "$1" in', NETWORK_COMMANDS + 'case "$1" in'))
        (bindir / "docker").chmod(0o755)
        self.log = root / "docker.log"
        self.state = root / "state"
        self.release = self.state / self.sha[:12]
        self.env = {
            **os.environ,
            "PATH": f"{bindir}:{os.environ['PATH']}",
            "APPROVED_SHA": self.sha,
            "NEWSFLUX_REPO_URL": str(origin),
            "READING_SIGNALS_STATE_ROOT": str(self.state),
            "READING_SIGNALS_HEALTH_TIMEOUT": "4",
            "READING_SIGNALS_READER_NETWORK": "newsflux_pilot_summary_private",
            "READING_SIGNALS_EGRESS_NETWORK": "ai_internal",
            "READING_SIGNALS_MINIFLUX_BASE_URL": "https://miniflux.example.test",
            "READING_SIGNALS_ALLOWED_WEB_ORIGINS": "https://news.example.test",
            "FAKE_LOG": str(self.log),
            "FAKE_RUNNING": str(root / "running"),
            "FAKE_IMAGE": IMAGE,
            "FAKE_READER_IP": "10.254.254.18",
        }

        self.setup_network("READING_SIGNALS", "newsflux-reading-signals", "10.254.254.30")

    def run_script(self, command, **env):
        result = subprocess.run(["bash", str(SCRIPT), command], env={**self.env, **env},
                                capture_output=True, text=True, timeout=60)
        return result.returncode, result.stdout + result.stderr

    def docker_calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def test_apply_builds_the_approved_commit_and_trusts_only_the_fixed_reader_ip(self):
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        for line in ("PREFLIGHT=PASS", "TRUSTED_PROXY_IP=10.254.254.18", "SOURCE=PASS", "BUILD=PASS",
                     f"IMAGE={IMAGE}", "APPLY=PASS", "PREVIOUS_IMAGE=none"):
            self.assertIn(line, out)
        self.assertIn(f"ROLLBACK=sudo -E APPROVED_SHA={self.sha} bash", out)
        env_file = self.release / "reading-signals.env"
        self.assertEqual(stat.S_IMODE(env_file.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(self.release.stat().st_mode), 0o700)
        self.assertEqual(env_file.read_text().splitlines(), [
            f"READING_SIGNALS_IMAGE={IMAGE}",
            "READING_SIGNALS_ENABLED=true",
            "READING_SIGNALS_TRUSTED_PROXY_IPS=10.254.254.18",
            "READING_SIGNALS_MINIFLUX_BASE_URL=https://miniflux.example.test",
            "READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS=",
            "READING_SIGNALS_ALLOWED_WEB_ORIGINS=https://news.example.test",
            "READING_SIGNALS_READER_NETWORK=newsflux_pilot_summary_private",
            "READING_SIGNALS_READER_IP=10.254.254.30",
            "READING_SIGNALS_EGRESS_NETWORK=ai_internal",
        ])
        self.assertEqual(git("rev-parse", "HEAD", cwd=self.release / "source"), self.sha)
        calls = self.docker_calls()
        build = next(c for c in calls if c.startswith("build "))
        self.assertIn(f"org.opencontainers.image.revision={self.sha}", build)
        compose = (self.release / "source/ops/deploy/reading-signals/compose.yaml").read_text()
        self.assertIn('ipv4_address: "${READING_SIGNALS_READER_IP-10.254.254.30}"', compose)
        self.assertIn('aliases: ["reading-signals"]', compose)
        up = next(c for c in calls if c.startswith("compose ") and " up " in c)
        self.assertIn("-p newsflux-reading-signals", up)
        self.assertIn("--profile reading-signals", up)
        self.assertIn("--no-build", up)
        self.assertLess(calls.index(build), calls.index(up))
        self.assertEqual((self.state / "CURRENT").read_text().strip(), self.sha)

    def test_backup_runs_the_online_backup_inside_the_running_sidecar(self):
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("backup", APPROVED_SHA="")
        self.assertEqual(code, 0, out)
        self.assertIn("BACKUP=PASS", out)
        # one BACKUP_FILE= line per database file: the CLI prints one path per line
        self.assertIn("BACKUP_FILE=/data/backups/reading-signals-20261128T000000Z.sqlite3", out)
        self.assertIn("BACKUP_FILE=/data/backups/reader-choices-20261128T000000Z.sqlite3", out)
        self.assertIn("exec newsflux-reading-signals python -m services.reading_signals.maintenance backup", self.docker_calls())

    def test_backup_blocks_when_the_sidecar_is_not_running_or_the_backup_fails(self):
        code, out = self.run_script("backup")
        self.assertEqual((code, "SIDECAR_NOT_RUNNING" in out), (1, True))
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("backup", FAKE_BACKUP_FAILS="1")
        self.assertEqual((code, "BACKUP_FAILED" in out), (1, True))

    def test_compose_ignoring_fixed_ip_is_blocked_before_up(self):
        code, out = self.run_script("apply", FAKE_OLD_COMPOSE="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=COMPOSE_READER_ENDPOINT_MISMATCH", out)
        self.assertFalse(any(" up " in c for c in self.docker_calls()))

    def test_invalid_inputs_block_before_any_write(self):
        cases = {
            "APPROVED_SHA_INVALID": {"APPROVED_SHA": "main"},
            "MINIFLUX_URL_INVALID": {"READING_SIGNALS_MINIFLUX_BASE_URL": "http://miniflux.example.test"},
            "FORMER_MINIFLUX_URLS_INVALID": {"READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS": "former.example.test"},
            "ORIGINS_INVALID": {"READING_SIGNALS_ALLOWED_WEB_ORIGINS": "https://news.example.test/path"},
            "READER_NETWORK_INVALID": {"READING_SIGNALS_READER_NETWORK": "bad name"},
            "NETWORKS_MUST_DIFFER": {"READING_SIGNALS_EGRESS_NETWORK": "newsflux_pilot_summary_private"},
            "EGRESS_NETWORK_MISSING": {"FAKE_MISSING_NETWORK": "ai_internal"},
            "READER_IP_NOT_FIXED": {"FAKE_READER_IP": ""},
        }
        for code_name, env in cases.items():
            with self.subTest(code_name):
                code, out = self.run_script("apply", **env)
                self.assertNotEqual(code, 0)
                self.assertIn(f"CODE={code_name}", out)
                self.assertFalse(self.state.exists())
                self.assertFalse(any(c.startswith(("build", "compose")) for c in self.docker_calls()))

    def test_unhealthy_container_blocks_and_prints_the_rollback(self):
        code, out = self.run_script("apply", FAKE_HEALTH="unhealthy")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=HEALTH_unhealthy", out)
        self.assertIn("ROLLBACK=", out)
        self.assertFalse((self.state / "CURRENT").exists())

    def test_rollback_stops_the_sidecar_and_keeps_the_data_volume(self):
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertIn("ROLLBACK=PASS", out)
        self.assertIn("DATA_VOLUME=KEPT", out)
        down = next(c for c in self.docker_calls() if c.startswith("compose ") and " down" in c)
        self.assertNotIn(" -v", down)
        self.assertNotIn("--volumes", down)
        code, out = self.run_script("status")
        self.assertEqual(code, 0, out)
        self.assertIn("STATE=absent", out)

    def test_rollback_redeploys_the_saved_previous_image_with_the_same_settings(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        self.assertIn(f"PREVIOUS_IMAGE={old_image}", out)
        self.assertEqual((self.release / "previous-image").read_text().strip(), old_image)
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), IMAGE)
        self.log.unlink()
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertIn("ROLLBACK=PASS", out)
        self.assertIn(f"IMAGE={old_image}", out)
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), old_image)
        calls = self.docker_calls()
        up = next(c for c in calls if c.startswith("compose ") and " up " in c)
        self.assertIn("--no-build", up)
        self.assertFalse(any(" down" in c for c in calls if c.startswith("compose ")))
        rollback_env = self.release / "reading-signals.rollback.env"
        self.assertEqual(stat.S_IMODE(rollback_env.stat().st_mode), 0o600)
        lines = rollback_env.read_text().splitlines()
        self.assertEqual(lines[0], f"READING_SIGNALS_IMAGE={old_image}")
        self.assertIn("READING_SIGNALS_TRUSTED_PROXY_IPS=10.254.254.18", lines)
        self.assertEqual(sum(line.startswith("READING_SIGNALS_IMAGE=") for line in lines), 1)

    def test_reapplying_the_running_release_keeps_the_rollback_target(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        self.assertNotIn("REAPPLY=", out)
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        self.assertIn("REAPPLY=ROLLBACK_TARGET_KEPT", out)
        self.assertIn(f"PREVIOUS_IMAGE={old_image}", out)
        self.assertEqual((self.release / "previous-image").read_text().strip(), old_image)
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), old_image)

    def test_rollback_refuses_a_previous_image_that_is_gone(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("rollback", FAKE_MISSING_IMAGE=old_image)
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=PREVIOUS_IMAGE_MISSING", out)

    def test_rollback_without_an_applied_release_is_refused(self):
        code, out = self.run_script("rollback")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=RELEASE_NOT_APPLIED", out)

    def test_compose_sets_resource_and_log_limits_for_apply_and_rollback(self):
        compose_text = (REPO / "ops/deploy/reading-signals/compose.yaml").read_text()
        for expected in (
            "    mem_limit: 256m",
            "    memswap_limit: 256m",
            "    cpus: 1.0",
            "    pids_limit: 128",
            "    logging:",
            "      driver: json-file",
            '        max-size: "2m"',
            '        max-file: "3"',
        ):
            self.assertIn(expected, compose_text)
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        self.log.unlink()
        self.assertEqual(self.run_script("rollback")[0], 0)
        up = next(c for c in self.docker_calls() if c.startswith("compose ") and " up " in c)
        self.assertIn("ops/deploy/reading-signals/compose.yaml", up)
        self.assertFalse((self.state / "CURRENT").exists())

    def test_unhealthy_new_version_auto_rolls_back_to_former_image(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        self.state.mkdir(parents=True)
        (self.state / "CURRENT").write_text("0" * 40 + "\n")
        code, out = self.run_script("apply", FAKE_UNHEALTHY_IMAGE=IMAGE)
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=PASS\n", out)
        self.assertIn("GATE=BLOCKED STEP=APPLY CODE=HEALTH_unhealthy\n", out)
        self.assertLess(out.index("AUTO_ROLLBACK=PASS"), out.index("GATE=BLOCKED"))
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), old_image)
        self.assertFalse((self.state / "CURRENT").exists())
        log_file = self.release / "failed-container.log"
        self.assertEqual(stat.S_IMODE(log_file.stat().st_mode), 0o600)
        self.assertIn("SENTINEL_CONTAINER_LOG", log_file.read_text())
        self.assertNotIn("SENTINEL_CONTAINER_LOG", out)

    def test_post_health_failure_auto_rolls_back_even_when_logs_fail(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        code, out = self.run_script("apply", FAKE_RUNNING_IMAGE_MISMATCH="1", FAKE_LOGS_FAIL="1")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=PASS\n", out)
        self.assertIn("GATE=BLOCKED STEP=APPLY CODE=RUNNING_IMAGE_MISMATCH\n", out)
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), old_image)
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)

    def test_failed_auto_rollback_prints_manual_rollback_hint(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        code, out = self.run_script("apply", FAKE_UNHEALTHY_IMAGE=IMAGE, FAKE_MISSING_IMAGE=old_image)
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=RUNNING\nAUTO_ROLLBACK=FAILED\nAUTO_ROLLBACK_CODE=PREVIOUS_IMAGE_MISSING\n", out)
        self.assertIsNotNone(re.search(r"^ROLLBACK=sudo -E APPROVED_SHA=", out, re.M), out)
        self.assertIn("GATE=BLOCKED STEP=APPLY CODE=HEALTH_unhealthy\n", out)
        self.assertLess(out.index("AUTO_ROLLBACK=FAILED"), out.index("GATE=BLOCKED"))

    def test_failure_before_swap_never_runs_compose_or_auto_rollback(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        code, out = self.run_script("apply", FAKE_OLD_COMPOSE="1")
        self.assertEqual(code, 1, out)
        self.assertIn("CODE=COMPOSE_READER_ENDPOINT_MISMATCH", out)
        self.assertNotIn("AUTO_ROLLBACK=", out)
        self.assertFalse((self.release / "failed-container.log").exists())
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), old_image)
        self.assertFalse(any(" up " in c or " down" in c for c in self.docker_calls()))

    def test_auto_rollback_zero_leaves_failed_container_for_inspection(self):
        old_image = "sha256:" + "cd" * 32
        Path(self.env["FAKE_RUNNING"]).write_text(old_image + "\n")
        code, out = self.run_script("apply", FAKE_UNHEALTHY_IMAGE=IMAGE, AUTO_ROLLBACK="0")
        self.assertEqual(code, 1, out)
        self.assertNotIn("AUTO_ROLLBACK=PASS", out)
        self.assertNotIn("AUTO_ROLLBACK=FAILED", out)
        self.assertIsNotNone(re.search(r"^ROLLBACK=sudo -E APPROVED_SHA=", out, re.M), out)
        self.assertIn("GATE=BLOCKED STEP=APPLY CODE=HEALTH_unhealthy\n", out)
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), IMAGE)
        self.assertTrue((self.release / "failed-container.log").exists())

    def test_reapplying_same_image_that_fails_leaves_it_running(self):
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("apply", FAKE_HEALTH="unhealthy")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=NOT_POSSIBLE\n", out)
        self.assertIn("GATE=BLOCKED STEP=APPLY CODE=HEALTH_unhealthy\n", out)
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), IMAGE)

    def test_reapplying_same_image_never_goes_back_to_an_older_version(self):
        Path(self.env["FAKE_RUNNING"]).write_text("sha256:" + "cd" * 32 + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("apply", FAKE_HEALTH="unhealthy")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=NOT_POSSIBLE\n", out)
        self.assertRegex(out, r"(?m)^ROLLBACK=sudo -E APPROVED_SHA=")
        self.assertEqual(Path(self.env["FAKE_RUNNING"]).read_text().strip(), IMAGE)

    def test_unhealthy_first_apply_removes_container_and_clears_current(self):
        code, out = self.run_script("apply", FAKE_HEALTH="unhealthy")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=PASS\n", out)
        self.assertIn("GATE=BLOCKED STEP=APPLY CODE=HEALTH_unhealthy\n", out)
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)
        self.assertFalse(Path(self.env["FAKE_RUNNING"]).exists())
        self.assertFalse((self.state / "CURRENT").exists())


if __name__ == "__main__":
    unittest.main()
