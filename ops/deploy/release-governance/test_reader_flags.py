"""Reader build flags of ai-functional-release.sh: story candidate ranking (READER_STORY_RANKING) and Discover
(READER_DISCOVER).

Runs the real operator script (bundle-flags, preflight-reader, build-reader) against a fake `docker` on PATH that
serves a synthetic live bundle and candidate bundle. No Docker daemon, network or host path is used. The
end-to-end Docker rehearsal of the Reader-only release is rehearse-operator-script.sh.
"""
from __future__ import annotations

import os
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = HERE / "ai-functional-release.sh"

# Minified shapes as Vite emits them (see rehearse-operator-script.sh mk_image).
BASE = "const a=(e=`1`)=>e===`1`,b=(e=`true`)=>e===`true`;"
STORY_ON = "const s=(e=`1`,t=`/api/story-candidates/v1/rank`)=>e===`1`?t:null;"
STORY_OFF = "const s=(e=``,t=`/api/story-candidates/v1/rank`)=>e===`1`?t:null;"
# discoverHeadlinesEndpoint (src/utils/discover-api.js): the literal endpoint first, then the flag.
DISCOVER_ON = "const d=(e=`/api/discover/v1/headlines`,t=`1`)=>t===`1`?e:null;"
DISCOVER_OFF = "const d=(e=`/api/discover/v1/headlines`,t=``)=>t===`1`?e:null;"

FAKE_DOCKER = textwrap.dedent(r'''
    #!/usr/bin/env bash
    set -u
    echo "$*" >>"$FAKE_LOG"
    args="$*"
    case "$1" in
      ps) echo summary-cid; exit 0 ;;
      build) exit 0 ;;
      run)
        [[ "$args" == *"--network none --entrypoint sh"* ]] || exit 1
        cat "$FAKE_CANDIDATE_BUNDLE"; exit 0 ;;
      exec)
        if [[ "$args" == *"/healthz"* && "$args" == *"8787"* ]]; then
          [[ -n "${FAKE_RANKER_DOWN:-}" ]] && exit 1
          echo '{"status":"ok","model":{},"persistent_state":false}'; exit 0
        fi
        if [[ "$args" == *"/healthz"* && "$args" == *"8796"* ]]; then
          [[ -n "${FAKE_DISCOVER_DOWN:-}" ]] && exit 1
          echo '{"status":"ok","provider":"google_news","persistent_state":false}'; exit 0
        fi
        if [[ "$args" == *"find /srv"* ]]; then cat "$FAKE_LIVE_BUNDLE"; exit 0; fi
        if [[ "$args" == *"id=.root."* ]]; then exit 0; fi
        exit 1 ;;
      image)
        if [[ "$args" == *"image.revision"* ]]; then echo "$APPROVED_SHA"; exit 0; fi
        if [[ "$args" == *"{{.Id}}"* ]]; then echo sha256:candidate; exit 0; fi
        exit 1 ;;
      inspect)
        case "$args" in
          *com.docker.compose.project\"*) echo newsflux ;;
          *com.docker.compose.service\"*) echo newsflux ;;
          *State.Health.Status*) echo healthy ;;
          *State.Running*) echo true ;;
          *Config.Env*) printf 'REACTFLUX_BASE_PATH=/\n' ;;
          *.Mounts*) printf '%s\n' "$FAKE_CADDY" ;;
          *"{{.Id}} {{.Image}}"*) echo "summary-id sha256:summary" ;;
          *"{{.Name}}"*) echo /newsflux-summary-api-1 ;;
          *"{{.Image}}"*) echo sha256:reader ;;
          *) exit 1 ;;
        esac
        exit 0 ;;
    esac
    exit 1
''').lstrip()


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


class ReaderStoryRankingFlagTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        # Exact source the release script requires: a clean checkout at APPROVED_SHA with the policy file.
        origin = root / "origin"
        (origin / "ops/deploy/release-governance").mkdir(parents=True)
        (origin / "ops/deploy/release-governance/policy.json").write_text((HERE / "policy.json").read_text())
        git("init", "-q", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "add", "-A", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "source", cwd=origin)
        self.sha = git("rev-parse", "HEAD", cwd=origin)
        self.release_dir = root / "releases" / f"ai-functional-{self.sha[:12]}"
        self.release_dir.mkdir(parents=True, mode=0o700)
        git("clone", "-q", str(origin), str(self.release_dir / "source"), cwd=root)
        self.live = root / "live.js"
        self.candidate = root / "candidate.js"
        self.live.write_text(BASE + "\n")  # a bundle from before the story ranking build argument
        self.candidate.write_text(BASE + STORY_OFF + "\n")
        self.caddy = root / "Caddyfile"
        self.caddy.write_text(
            ":2000\n@storyRank {\n    path /api/story-candidates/v1/rank\n}\nhandle /api/story-candidates/* {\n    respond 403\n}\n"
            "@discoverHeadlines {\n    path /api/discover/v1/headlines\n}\nhandle /api/discover/* {\n    respond 403\n}\n")
        bindir = root / "bin"
        bindir.mkdir()
        (bindir / "docker").write_text(FAKE_DOCKER)
        (bindir / "docker").chmod(0o755)
        self.log = root / "docker.log"
        self.env = {
            **os.environ,
            "PATH": f"{bindir}:{os.environ['PATH']}",
            "APPROVED_SHA": self.sha,
            "NEWSFLUX_RELEASE_ROOT": str(root / "releases"),
            "NEWSFLUX_RELEASE_LOCK": str(root / "release.lock"),
            "FAKE_LOG": str(self.log),
            "FAKE_LIVE_BUNDLE": str(self.live),
            "FAKE_CANDIDATE_BUNDLE": str(self.candidate),
            "FAKE_CADDY": str(self.caddy),
        }
        for name in ("READER_SET_AI_ENABLED", "READER_SET_WALLHOP_EXTERNAL_OPEN", "READER_SET_STORY_RANKING",
                     "READER_STORY_RANKING", "READER_SET_DISCOVER", "READER_DISCOVER"):
            self.env.pop(name, None)

    def op(self, command, stdin=None, **env):
        result = subprocess.run(["bash", str(SCRIPT), command], env={**self.env, **env}, input=stdin,
                                capture_output=True, text=True, timeout=60)
        return result.returncode, result.stdout + result.stderr

    def build_args(self):
        builds = [line for line in self.log.read_text().splitlines() if line.startswith("build ")]
        self.assertEqual(len(builds), 1)
        return builds[0]

    # --- bundle detection -----------------------------------------------------------------------

    def test_bundle_flags_reads_story_ranking_and_old_bundles_as_off(self):
        cases = {
            BASE: "",
            BASE + STORY_OFF: "",
            BASE + STORY_ON: "1",
            # Identifier default (endpoint not inlined) and an unset flag (no literal default).
            BASE + "const s=(e=`1`,t=n)=>e===`1`?t:null;": "1",
            BASE + "const s=(e,t=n)=>e===`1`?t:null;": "",
            BASE + "const s=(e=`0`,t=n)=>e===`1`?t:null;": "",
        }
        for bundle, expected in cases.items():
            with self.subTest(bundle):
                code, out = self.op("bundle-flags", stdin=bundle + "\n")
                self.assertEqual(code, 0, out)
                self.assertIn(f"READER_STORY_RANKING={expected}\n", out)
                self.assertIn("READER_AI_ENABLED=1\n", out)
                self.assertIn("READER_WALLHOP_EXTERNAL_OPEN=true\n", out)

    def test_bundle_flags_blocks_on_two_ranking_helpers(self):
        code, out = self.op("bundle-flags", stdin=BASE + STORY_ON + STORY_OFF.replace("const s", "const r") + "\n")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=FLAGS_UNDETECTABLE", out)

    def test_invalid_story_ranking_values_are_refused(self):
        for env in ({"READER_SET_STORY_RANKING": "yes"}, {"READER_SET_STORY_RANKING": ""},
                    {"READER_STORY_RANKING": "true"}):
            with self.subTest(env):
                code, out = self.op("preflight-reader", **env)
                self.assertNotEqual(code, 0)
                self.assertIn(f"CODE={next(iter(env))}_INVALID", out)

    # --- reproduce live, change only on request -------------------------------------------------

    def test_live_flag_is_reproduced_without_an_explicit_change(self):
        code, out = self.op("preflight-reader")
        self.assertEqual(code, 0, out)
        self.assertIn("READER_FLAG_CHANGES=none\n", out)
        self.assertIn("READER_STORY_RANKING=\n", out)
        self.assertNotIn("STORY_RANKER_READY", out)
        self.live.write_text(BASE + STORY_ON + "\n")
        self.candidate.write_text(BASE + STORY_ON + "\n")
        code, out = self.op("build-reader")
        self.assertEqual(code, 0, out)
        self.assertIn("--build-arg VITE_STORY_CANDIDATE_RANKING=1 ", self.build_args())
        self.assertIn("READER_FLAG_CHANGES=none\n", out)
        self.assertIn("READER_STORY_RANKING=1", (self.release_dir / "reader-only.env").read_text().splitlines())

    def test_explicit_enable_needs_the_route_and_a_healthy_sidecar(self):
        code, out = self.op("preflight-reader", READER_SET_STORY_RANKING="1")
        self.assertEqual(code, 0, out)
        self.assertIn("READER_FLAG_CHANGES=READER_STORY_RANKING:->1\n", out)
        self.assertIn("STORY_RANKER_READY=PASS\n", out)
        code, out = self.op("preflight-reader", READER_SET_STORY_RANKING="1", FAKE_RANKER_DOWN="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=STORY_RANKER_NOT_READY", out)
        self.caddy.write_text(":2000\nhandle_path /api/story-candidates/* {\n}\n")  # the route before this change
        code, out = self.op("preflight-reader", READER_SET_STORY_RANKING="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=STORY_RANKER_ROUTE_MISSING_RUN_UPDATE_CADDY", out)

    def test_explicit_enable_builds_and_verifies_the_candidate(self):
        self.candidate.write_text(BASE + STORY_ON + "\n")
        code, out = self.op("build-reader", READER_SET_STORY_RANKING="1")
        self.assertEqual(code, 0, out)
        self.assertIn("--build-arg VITE_STORY_CANDIDATE_RANKING=1 ", self.build_args())
        self.assertIn("BUILD_READER=PASS", out)
        state = (self.release_dir / "reader-only.env").read_text().splitlines()
        self.assertIn("READER_STORY_RANKING=1", state)
        self.assertIn("READER_FLAG_CHANGES=READER_STORY_RANKING:->1", state)

    def test_candidate_without_the_requested_flag_is_refused(self):
        code, out = self.op("build-reader", READER_SET_STORY_RANKING="1")  # candidate bundle is off
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=CANDIDATE_FLAGS_DIFFER", out)
        self.assertFalse((self.release_dir / "reader-only.env").exists())

    def test_explicit_disable_needs_no_sidecar(self):
        self.live.write_text(BASE + STORY_ON + "\n")
        code, out = self.op("build-reader", READER_SET_STORY_RANKING="0", FAKE_RANKER_DOWN="1")
        self.assertEqual(code, 0, out)
        self.assertIn("--build-arg VITE_STORY_CANDIDATE_RANKING= ", self.build_args())
        self.assertIn("READER_FLAG_CHANGES=READER_STORY_RANKING:1->\n", out)


class ReaderDiscoverFlagTests(ReaderStoryRankingFlagTests):
    """READER_DISCOVER follows the same rules: reproduced from the live bundle, changed only on request."""

    # The inherited story tests run again here unchanged; they must also hold with a Discover helper present.
    def setUp(self):
        super().setUp()
        self.candidate.write_text(BASE + STORY_OFF + DISCOVER_OFF + "\n")

    def test_bundle_flags_reads_discover_and_old_bundles_as_off(self):
        cases = {
            BASE: "",
            BASE + STORY_ON: "",
            BASE + DISCOVER_OFF: "",
            BASE + DISCOVER_ON: "1",
            BASE + STORY_ON + DISCOVER_ON: "1",
            # Unset flag (no literal default) and an explicit "0".
            BASE + "const d=(e=`/api/discover/v1/headlines`,t)=>t===`1`?e:null;": "",
            BASE + "const d=(e=`/api/discover/v1/headlines`,t=`0`)=>t===`1`?e:null;": "",
        }
        for bundle, expected in cases.items():
            with self.subTest(bundle):
                code, out = self.op("bundle-flags", stdin=bundle + "\n")
                self.assertEqual(code, 0, out)
                self.assertIn(f"READER_DISCOVER={expected}\n", out)
                self.assertIn("READER_AI_ENABLED=1\n", out)
        # The Discover helper never reads as story ranking, and vice versa.
        code, out = self.op("bundle-flags", stdin=BASE + STORY_OFF + DISCOVER_ON + "\n")
        self.assertIn("READER_STORY_RANKING=\n", out)
        self.assertIn("READER_DISCOVER=1\n", out)

    def test_bundle_flags_blocks_on_two_discover_helpers(self):
        code, out = self.op("bundle-flags", stdin=BASE + DISCOVER_ON + DISCOVER_OFF.replace("const d", "const r") + "\n")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=FLAGS_UNDETECTABLE", out)

    def test_invalid_discover_values_are_refused(self):
        for env in ({"READER_SET_DISCOVER": "yes"}, {"READER_SET_DISCOVER": ""}, {"READER_DISCOVER": "true"}):
            with self.subTest(env):
                code, out = self.op("preflight-reader", **env)
                self.assertNotEqual(code, 0)
                self.assertIn(f"CODE={next(iter(env))}_INVALID", out)

    def test_explicit_discover_enable_needs_the_route_and_a_healthy_sidecar(self):
        code, out = self.op("preflight-reader", READER_SET_DISCOVER="1")
        self.assertEqual(code, 0, out)
        self.assertIn("READER_FLAG_CHANGES=READER_DISCOVER:->1\n", out)
        self.assertIn("DISCOVER_READY=PASS\n", out)
        self.assertNotIn("STORY_RANKER_READY", out)
        code, out = self.op("preflight-reader", READER_SET_DISCOVER="1", FAKE_DISCOVER_DOWN="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=DISCOVER_NOT_READY", out)
        self.caddy.write_text(":2000\n@storyRank {\n}\n")
        code, out = self.op("preflight-reader", READER_SET_DISCOVER="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=DISCOVER_ROUTE_MISSING_RUN_UPDATE_CADDY", out)

    def test_explicit_discover_enable_builds_and_verifies_the_candidate(self):
        self.candidate.write_text(BASE + STORY_OFF + DISCOVER_ON + "\n")
        code, out = self.op("build-reader", READER_SET_DISCOVER="1")
        self.assertEqual(code, 0, out)
        self.assertIn("--build-arg VITE_DISCOVER=1 ", self.build_args())
        state = (self.release_dir / "reader-only.env").read_text().splitlines()
        self.assertIn("READER_DISCOVER=1", state)
        self.assertIn("READER_FLAG_CHANGES=READER_DISCOVER:->1", state)

    def test_discover_candidate_without_the_requested_flag_is_refused(self):
        code, out = self.op("build-reader", READER_SET_DISCOVER="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=CANDIDATE_FLAGS_DIFFER", out)

    def test_explicit_discover_disable_needs_no_sidecar(self):
        self.live.write_text(BASE + DISCOVER_ON + "\n")
        code, out = self.op("build-reader", READER_SET_DISCOVER="0", FAKE_DISCOVER_DOWN="1")
        self.assertEqual(code, 0, out)
        self.assertIn("--build-arg VITE_DISCOVER= ", self.build_args())
        self.assertIn("READER_FLAG_CHANGES=READER_DISCOVER:1->\n", out)


if __name__ == "__main__":
    unittest.main()
