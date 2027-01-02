"""Owner-run deploy script for the Discover sidecar (ops/deploy/discover/deploy.sh).

Runs the real script against a fake `docker` on PATH and a local git origin. No Docker daemon, network, upstream
or host path is used.
"""
from __future__ import annotations

import os
import re
import stat
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

from ops.deploy.sidecar_ip_cases import NETWORK_COMMANDS, SidecarIPCases

REPO = Path(__file__).resolve().parents[3]
SCRIPT = REPO / "ops/deploy/discover/deploy.sh"
IMAGE = "sha256:" + "ab" * 32
OLD_IMAGE = "sha256:" + "cd" * 32
CONTAINER = "newsflux-discover-headlines"

FAKE_DOCKER = textwrap.dedent(r'''
    #!/usr/bin/env bash
    set -u
    echo "$*" >>"$FAKE_LOG"
    args="$*"
    last="${!#}"
    case "$1" in
      network)
        [[ "$2" == connect ]] && exit 0
        [[ "$3" == "${FAKE_MISSING_NETWORK:-}" ]] && exit 1
        exit 0 ;;
      build) echo "$FAKE_IMAGE"; exit 0 ;;
      run) exit 1 ;;
      create) printf '%s\n' "$last" >"$FAKE_CREATED"; exit 0 ;;
      start) mv "$FAKE_CREATED" "$FAKE_RUNNING"; exit 0 ;;
      rm) rm -f "$FAKE_RUNNING"; exit 0 ;;
      image) [[ "$last" == "${FAKE_MISSING_IMAGE:-}" ]] && exit 1; exit 0 ;;
      logs)
        [[ -n "${FAKE_LOGS_FAIL:-}" ]] && exit 1
        printf 'startup ok\nSENTINEL_CONTAINER_LOG\n'
        exit 0 ;;
      exec)
        if [[ "$2" == newsflux ]]; then
          [[ -n "${FAKE_READER_CANNOT_REACH:-}" ]] && exit 1
          echo '{"status":"ok","provider":"google_news","persistent_state":false}'; exit 0
        fi
        [[ -n "${FAKE_UPSTREAM_DOWN:-}" ]] && exit 1
        exit 0 ;;
      inspect)
        case "$last" in
          newsflux)
            if [[ "$args" == *"NetworkSettings.Networks"* ]]; then printf '%s\n' "${FAKE_READER_IP:-}"; exit 0; fi
            echo sha256:reader; exit 0 ;;
          miniflux|miniflux-db)
            if [[ -n "${FAKE_PROTECTED_CHANGED:-}" ]] && grep -q '^exec newsflux ' "$FAKE_LOG"; then
              echo "id-$last changed-$last 2026-12-01T00:00:00Z"
            else
              echo "id-$last img-$last 2026-12-01T00:00:00Z"
            fi
            exit 0 ;;
          newsflux-discover-headlines)
            state="$FAKE_RUNNING"
            [[ -f "$state" ]] || state="$FAKE_CREATED"
            [[ -f "$state" ]] || exit 1
            if [[ "$args" == *"managed-by"* ]]; then printf '%s\n' "${FAKE_LABEL-discover-deploy}"; exit 0; fi
            if [[ "$args" == *"NetworkSettings.Networks"* ]]; then echo; exit 0; fi
            if [[ "$args" == *"State.Health"* ]]; then
              img="$(cat "$state" 2>/dev/null || true)"
              if [[ -n "${FAKE_UNHEALTHY_IMAGE:-}" ]]; then
                [[ "$img" == "$FAKE_UNHEALTHY_IMAGE" ]] && echo unhealthy || echo healthy
              else
                printf '%s\n' "${FAKE_HEALTH:-healthy}"
              fi
              exit 0
            fi
            if [[ "$args" == *"{{.Image}}"* ]]; then cat "$state"; exit 0; fi
            exit 0 ;;
        esac
        exit 1 ;;
    esac
    exit 1
''').lstrip()


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


class DiscoverDeployScriptTests(SidecarIPCases, unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        origin = root / "origin"
        dockerfile = origin / "services/discover_headlines/Dockerfile"
        dockerfile.parent.mkdir(parents=True)
        dockerfile.write_text("FROM scratch\n")
        git("init", "-q", "-b", "main", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "add", "-A", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "source", cwd=origin)
        self.sha = git("rev-parse", "HEAD", cwd=origin)
        bindir = root / "bin"
        bindir.mkdir()
        (bindir / "docker").write_text(FAKE_DOCKER.replace('case "$1" in', NETWORK_COMMANDS + 'case "$1" in'))
        (bindir / "docker").chmod(0o755)
        self.root = root
        self.log = root / "docker.log"
        self.running = root / "running"
        self.state = root / "state"
        self.release = self.state / self.sha[:12]
        self.env = {
            **os.environ,
            "PATH": f"{bindir}:{os.environ['PATH']}",
            "APPROVED_SHA": self.sha,
            "NEWSFLUX_REPO_URL": str(origin),
            "DISCOVER_STATE_ROOT": str(self.state),
            "DISCOVER_HEALTH_TIMEOUT": "4",
            "DISCOVER_READER_NETWORK": "newsflux_pilot_summary_private",
            "DISCOVER_EGRESS_NETWORK": "ai_internal",
            "DISCOVER_MINIFLUX_BASE_URL": "https://miniflux.example.test",
            "DISCOVER_FORMER_MINIFLUX_BASE_URLS": "https://former.example.test",
            "DISCOVER_ALLOWED_WEB_ORIGINS": "https://news.example.test",
            "FAKE_LOG": str(self.log),
            "FAKE_RUNNING": str(self.running),
            "FAKE_CREATED": str(root / "created"),
            "FAKE_IMAGE": IMAGE,
            "FAKE_READER_IP": "10.254.254.18",
        }
        for name in ("DISCOVER_NEWS_NETWORK", "DISCOVER_CPUS", "DISCOVER_MEMORY", "DISCOVER_PIDS"):
            self.env.pop(name, None)

        self.setup_network("DISCOVER", "newsflux-discover-headlines", "10.254.254.28")

    def run_script(self, command, **env):
        result = subprocess.run(["bash", str(SCRIPT), command], env={**self.env, **env},
                                capture_output=True, text=True, timeout=60)
        return result.returncode, result.stdout + result.stderr

    def docker_calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def writes(self):
        return [c for c in self.docker_calls() if c.startswith(("build", "create", "start", "rm", "network connect", "run"))]

    # --- preflight ----------------------------------------------------------------------------------------

    def test_preflight_is_read_only_and_passes(self):
        code, out = self.run_script("preflight", APPROVED_SHA="")
        self.assertEqual(code, 0, out)
        for line in ("TRUSTED_PROXY_IP=10.254.254.18", "LIMIT_CPUS=0.5", "LIMIT_MEMORY=256m", "LIMIT_PIDS=64",
                     "NEWS_NETWORK=ai_internal", "CURRENT_SIDECAR_IMAGE=none", "PREFLIGHT=PASS"):
            self.assertIn(line + "\n", out)
        self.assertEqual(self.writes(), [])
        self.assertFalse(self.state.exists())

    def test_preflight_blockers(self):
        cases = {
            "READER_NETWORK_INVALID": {"DISCOVER_READER_NETWORK": "bad net"},
            "EGRESS_NETWORK_INVALID": {"DISCOVER_EGRESS_NETWORK": ""},
            "NEWS_NETWORK_INVALID": {"DISCOVER_NEWS_NETWORK": "-x"},
            "NETWORKS_MUST_DIFFER": {"DISCOVER_EGRESS_NETWORK": "newsflux_pilot_summary_private"},
            "MINIFLUX_URL_INVALID": {"DISCOVER_MINIFLUX_BASE_URL": "http://miniflux.example.test"},
            "FORMER_MINIFLUX_URLS_INVALID": {"DISCOVER_FORMER_MINIFLUX_BASE_URLS": "https://former.example.test,http://b"},
            "ORIGINS_INVALID": {"DISCOVER_ALLOWED_WEB_ORIGINS": "https://news.example.test/path"},
            "CPUS_INVALID": {"DISCOVER_CPUS": "8"},
            "MEMORY_INVALID": {"DISCOVER_MEMORY": "lots"},
            "PIDS_INVALID": {"DISCOVER_PIDS": "0"},
            "NETWORK_MISSING_ai_internal": {"FAKE_MISSING_NETWORK": "ai_internal"},
            "READER_IP_NOT_FIXED": {"FAKE_READER_IP": ""},
        }
        for code_name, env in cases.items():
            with self.subTest(code_name):
                code, out = self.run_script("preflight", **env)
                self.assertNotEqual(code, 0)
                self.assertIn(f"PREFLIGHT=BLOCKED\nCODE={code_name}\n", out)
                self.assertEqual(self.writes(), [])

    def test_a_container_with_the_name_that_this_script_does_not_manage_is_never_touched(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply", FAKE_LABEL="someone-else")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER", out)
        self.assertEqual(self.writes(), [])

    def test_apply_refuses_unless_preflight_passes(self):
        code, out = self.run_script("apply", FAKE_READER_IP="")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=READER_IP_NOT_FIXED", out)
        self.assertEqual(self.writes(), [])
        self.assertFalse(self.state.exists())

    # --- apply ---------------------------------------------------------------------------------------------

    def test_apply_builds_the_approved_commit_and_runs_a_limited_stateless_sidecar(self):
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        for line in ("SOURCE=PASS", "BUILD=PASS", f"IMAGE={IMAGE}", "NEWS_UPSTREAM_FROM_SIDECAR=PASS",
                     "READER_REACHES_SIDECAR=PASS", "PERSISTENT_STATE=none", "APPLY=PASS"):
            self.assertIn(line + "\n", out)
        self.assertIn(f"ROLLBACK=sudo -E APPROVED_SHA={self.sha} bash", out)
        self.assertEqual(stat.S_IMODE(self.release.stat().st_mode), 0o700)
        for name in ("discover.settings", "discover.env"):
            self.assertEqual(stat.S_IMODE((self.release / name).stat().st_mode), 0o600, name)
        self.assertEqual((self.release / "discover.env").read_text().splitlines(), [
            "NEWSFLUX_AI_MINIFLUX_BASE_URL=https://miniflux.example.test",
            "NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS=https://former.example.test",
            "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS=https://news.example.test",
            "DISCOVER_TRUSTED_PROXY_IPS=10.254.254.18",
        ])
        self.assertEqual(git("rev-parse", "HEAD", cwd=self.release / "source"), self.sha)
        calls = self.docker_calls()
        build = next(c for c in calls if c.startswith("build "))
        self.assertIn(f"org.opencontainers.image.revision={self.sha}", build)
        self.assertIn("services/discover_headlines/Dockerfile", build)
        create = next(c for c in calls if c.startswith("create "))
        for part in ("--name newsflux-discover-headlines", "--network newsflux_pilot_summary_private",
                     "--network-alias discover-headlines", "--user 10001:10001", "--read-only", "--cap-drop ALL",
                     "no-new-privileges:true", "--cpus 0.5", "--memory 256m", "--memory-swap 256m", "--pids-limit 64",
                     "org.newsflux.managed-by=discover-deploy"):
            self.assertIn(part, create)
        self.assertNotIn("-v ", create)
        self.assertNotIn("--mount", create)
        self.assertEqual([c for c in calls if c.startswith("network connect")], [f"network connect ai_internal {CONTAINER}"])
        upstream = next(c for c in calls if c.startswith(f"exec {CONTAINER}"))
        self.assertIn("GoogleNewsProvider().fetch", upstream)
        self.assertIn("http://discover-headlines:8796/healthz", next(c for c in calls if c.startswith("exec newsflux ")))
        self.assertEqual((self.state / "CURRENT").read_text().strip(), self.sha)
        self.assertEqual((self.release / "previous-image").read_text().strip(), "none")

    def test_apply_joins_a_separate_news_network_when_given(self):
        code, out = self.run_script("apply", DISCOVER_NEWS_NETWORK="internet_egress")
        self.assertEqual(code, 0, out)
        self.assertEqual([c for c in self.docker_calls() if c.startswith("network connect")],
                         [f"network connect ai_internal {CONTAINER}", f"network connect internet_egress {CONTAINER}"])

    def test_apply_blocks_with_the_rollback_hint_when_the_upstream_or_reader_fails(self):
        for env, code_name in (({"FAKE_UPSTREAM_DOWN": "1"}, "NEWS_UPSTREAM_NOT_REACHABLE_FROM_SIDECAR"),
                               ({"FAKE_READER_CANNOT_REACH": "1"}, "READER_CANNOT_REACH_SIDECAR"),
                               ({"FAKE_HEALTH": "unhealthy"}, "HEALTH_unhealthy")):
            with self.subTest(code_name):
                self.running.unlink(missing_ok=True)
                code, out = self.run_script("apply", **env)
                self.assertNotEqual(code, 0)
                self.assertIn(f"CODE={code_name}", out)
                self.assertIn("ROLLBACK=", out)

    def test_apply_refuses_a_commit_that_is_not_on_main(self):
        code, out = self.run_script("apply", APPROVED_SHA="f" * 40)
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=APPROVED_SHA_NOT_ON_MAIN", out)
        code, out = self.run_script("apply", APPROVED_SHA="main")
        self.assertIn("CODE=APPROVED_SHA_INVALID", out)

    # --- rollback / status -----------------------------------------------------------------------------------

    def test_rollback_without_a_previous_sidecar_removes_it(self):
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertIn("SIDECAR=absent\n", out)
        self.assertIn("ROLLBACK=PASS\n", out)
        self.assertFalse(self.running.exists())
        self.assertFalse((self.state / "CURRENT").exists())

    def test_rollback_restores_the_previous_image(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        self.assertEqual((self.release / "previous-image").read_text().strip(), OLD_IMAGE)
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertIn(f"IMAGE={OLD_IMAGE}\n", out)
        self.assertEqual(self.running.read_text().strip(), OLD_IMAGE)
        code, out = self.run_script("rollback", FAKE_MISSING_IMAGE=OLD_IMAGE)
        self.assertIn("CODE=PREVIOUS_IMAGE_MISSING", out)

    def test_reapply_keeps_the_original_rollback_target(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        self.assertIn("REAPPLY=ROLLBACK_TARGET_KEPT", out)
        self.assertEqual((self.release / "previous-image").read_text().strip(), OLD_IMAGE)

    def test_rollback_before_apply_and_status(self):
        code, out = self.run_script("rollback")
        self.assertIn("CODE=RELEASE_NOT_APPLIED", out)
        code, out = self.run_script("status")
        self.assertEqual((code, out), (0, "STATE=absent\n"))
        code, out = self.run_script("nonsense")
        self.assertIn("CODE=COMMAND_REQUIRED", out)

    def test_limits_and_log_options_are_passed_on_apply_and_rollback(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        self.log.unlink()
        self.assertEqual(self.run_script("rollback")[0], 0)
        create = next(c for c in self.docker_calls() if c.startswith("create "))
        for part in ("--cpus 0.5", "--memory 256m", "--memory-swap 256m", "--pids-limit 64",
                     "--log-driver json-file", "--log-opt max-size=2m", "--log-opt max-file=3"):
            self.assertIn(part, create)

    def test_unhealthy_new_version_auto_rolls_back_to_former_image(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.state.mkdir(parents=True)
        (self.state / "CURRENT").write_text("0" * 40 + "\n")
        code, out = self.run_script("apply", FAKE_UNHEALTHY_IMAGE=IMAGE)
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=PASS\n", out)
        self.assertIn("APPLY=BLOCKED\nCODE=HEALTH_unhealthy\n", out)
        self.assertLess(out.index("AUTO_ROLLBACK=PASS"), out.index("APPLY=BLOCKED"))
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)
        self.assertEqual(self.running.read_text().strip(), OLD_IMAGE)
        self.assertFalse((self.state / "CURRENT").exists())
        log_file = self.release / "failed-container.log"
        self.assertEqual(stat.S_IMODE(log_file.stat().st_mode), 0o600)
        self.assertIn("SENTINEL_CONTAINER_LOG", log_file.read_text())
        self.assertNotIn("SENTINEL_CONTAINER_LOG", out)

    def test_post_health_failure_auto_rolls_back_even_when_logs_fail(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply", FAKE_UPSTREAM_DOWN="1", FAKE_LOGS_FAIL="1")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=PASS\n", out)
        self.assertIn("APPLY=BLOCKED\nCODE=NEWS_UPSTREAM_NOT_REACHABLE_FROM_SIDECAR\n", out)
        self.assertEqual(self.running.read_text().strip(), OLD_IMAGE)
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)

    def test_protected_container_changed_does_not_auto_rollback(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply", FAKE_PROTECTED_CHANGED="1")
        self.assertEqual(code, 1, out)
        self.assertNotIn("AUTO_ROLLBACK=", out)
        self.assertIsNotNone(re.search(r"^ROLLBACK=", out, re.M), out)
        self.assertIn("APPLY=BLOCKED\nCODE=PROTECTED_CONTAINER_CHANGED\n", out)
        self.assertEqual(self.running.read_text().strip(), IMAGE)

    def test_failed_auto_rollback_prints_manual_rollback_hint(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply", FAKE_UNHEALTHY_IMAGE=IMAGE, FAKE_MISSING_IMAGE=OLD_IMAGE)
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=RUNNING\nAUTO_ROLLBACK=FAILED\nAUTO_ROLLBACK_CODE=PREVIOUS_IMAGE_MISSING\n", out)
        self.assertIsNotNone(re.search(r"^ROLLBACK=sudo -E APPROVED_SHA=", out, re.M), out)
        self.assertIn("APPLY=BLOCKED\nCODE=HEALTH_unhealthy\n", out)
        self.assertLess(out.index("AUTO_ROLLBACK=FAILED"), out.index("APPLY=BLOCKED"))

    def test_failure_before_swap_never_touches_container_or_rolls_back(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply", DISCOVER_MEMORY="lots")
        self.assertEqual(code, 1, out)
        self.assertNotIn("AUTO_ROLLBACK=", out)
        self.assertFalse((self.release / "failed-container.log").exists())
        self.assertEqual(self.running.read_text().strip(), OLD_IMAGE)
        self.assertEqual(self.writes(), [])

    def test_auto_rollback_zero_leaves_failed_container_for_inspection(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply", FAKE_UNHEALTHY_IMAGE=IMAGE, AUTO_ROLLBACK="0")
        self.assertEqual(code, 1, out)
        self.assertNotIn("AUTO_ROLLBACK=PASS", out)
        self.assertNotIn("AUTO_ROLLBACK=FAILED", out)
        self.assertIsNotNone(re.search(r"^ROLLBACK=sudo -E APPROVED_SHA=", out, re.M), out)
        self.assertIn("APPLY=BLOCKED\nCODE=HEALTH_unhealthy\n", out)
        self.assertEqual(self.running.read_text().strip(), IMAGE)
        self.assertTrue((self.release / "failed-container.log").exists())

    def test_reapplying_same_image_that_fails_leaves_it_running(self):
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("apply", FAKE_UPSTREAM_DOWN="1")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=NOT_POSSIBLE\n", out)
        self.assertIn("APPLY=BLOCKED\nCODE=NEWS_UPSTREAM_NOT_REACHABLE_FROM_SIDECAR\n", out)
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)
        self.assertEqual(self.running.read_text().strip(), IMAGE)

    def test_reapplying_same_image_never_goes_back_to_an_older_version(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("apply", FAKE_HEALTH="unhealthy")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=NOT_POSSIBLE\n", out)
        self.assertRegex(out, r"(?m)^ROLLBACK=sudo -E APPROVED_SHA=")
        self.assertEqual(self.running.read_text().strip(), IMAGE)

    def test_unhealthy_first_apply_removes_container_and_clears_current(self):
        code, out = self.run_script("apply", FAKE_HEALTH="unhealthy")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=PASS\n", out)
        self.assertIn("APPLY=BLOCKED\nCODE=HEALTH_unhealthy\n", out)
        self.assertIsNone(re.search(r"^ROLLBACK=", out, re.M), out)
        self.assertFalse(self.running.exists())
        self.assertFalse((self.state / "CURRENT").exists())


if __name__ == "__main__":
    unittest.main()
