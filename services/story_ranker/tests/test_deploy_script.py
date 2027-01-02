"""Owner-run deploy script for the story ranker sidecar (ops/deploy/story-ranker/deploy.sh).

Runs the real script against a fake `docker` on PATH and a local git origin. No Docker daemon, network or host
path is used.
"""
from __future__ import annotations

import json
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
SCRIPT = REPO / "ops/deploy/story-ranker/deploy.sh"
IMAGE = "sha256:" + "ab" * 32
OLD_IMAGE = "sha256:" + "cd" * 32
DIGEST = "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d"
CONTAINER = "newsflux-story-ranker"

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
      ps)
        [[ "$args" == *"com.docker.compose.service=summary-api"* ]] || exit 1
        [[ -n "${FAKE_SUMMARY_ID:-}" ]] && printf '%s\n' "$FAKE_SUMMARY_ID"
        exit 0 ;;
      run)
        if [[ "$args" == *"--rm"* && "$args" == *"probe-litellm"* ]]; then
          cat >"$FAKE_PROBE_STDIN"
          printf '%s\n' "$FAKE_PROBE_OUTPUT"
          exit "${FAKE_PROBE_EXIT:-0}"
        fi
        [[ "$args" == *"--rm"* && "$args" == *"/api/tags"* ]] || exit 1
        [[ -n "${FAKE_OLLAMA_DOWN:-}" ]] && exit 1
        printf '%s\n' "$FAKE_TAGS"; exit 0 ;;
      create) printf '%s\n' "$last" >"$FAKE_CREATED"; exit 0 ;;
      start) mv "$FAKE_CREATED" "$FAKE_RUNNING"; exit 0 ;;
      rm) rm -f "$FAKE_RUNNING"; exit 0 ;;
      image) [[ "$last" == "${FAKE_MISSING_IMAGE:-}" ]] && exit 1; exit 0 ;;
      logs)
        [[ -n "${FAKE_LOGS_FAIL:-}" ]] && exit 1
        printf 'startup ok\nSENTINEL_CONTAINER_LOG\n'
        exit 0 ;;
      exec)
        if [[ "$2" == newsflux ]]; then echo '{"status":"ok","persistent_state":false}'; exit 0; fi
        if [[ "$args" == *"story_ranker.background"* ]]; then
          [[ -z "${FAKE_BACKGROUND_ERROR:-}" ]] && exit 0
          printf 'Traceback (most recent call last):\n%s\n' "$FAKE_BACKGROUND_ERROR" >&2; exit 1
        fi
        [[ -n "${FAKE_SIDECAR_OLLAMA_FAILS:-}" ]] && exit 1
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
          summary-id) echo sha256:summary; exit 0 ;;
          newsflux-story-ranker)
            state="$FAKE_RUNNING"
            [[ -f "$state" ]] || state="$FAKE_CREATED"
            [[ -f "$state" ]] || exit 1
            if [[ "$args" == *"managed-by"* ]]; then printf '%s\n' "${FAKE_LABEL-story-ranker-deploy}"; exit 0; fi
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


MEMINFO = "MemTotal:       16000000 kB\nMemAvailable:    {available} kB\nSwapTotal:       2097148 kB\nSwapFree:        2097148 kB\n"
PROBE_PASS = "LITELLM_REACHABLE=PASS\nLITELLM_MODEL_LISTED=story-embed\nLITELLM_EMBEDDING_DIMENSION=1024"
KEY = "sk-fixture-not-a-secret"


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def tags(digest=DIGEST, name="qwen3-embedding:0.6b"):
    return json.dumps({"models": [{"name": "other:latest", "digest": "00"}, {"name": name, "digest": digest}]})


class StoryRankerDeployScriptTests(SidecarIPCases, unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        origin = root / "origin"
        dockerfile = origin / "services/story_ranker/Dockerfile"
        dockerfile.parent.mkdir(parents=True)
        dockerfile.write_text("FROM scratch\n")
        # The applied source ships the real profiles.json (the apply re-validates STORY_RANKER_PROFILES
        # against the exact file the image builds from).
        (origin / "services/story_ranker/profiles.json").write_text(
            (REPO / "services/story_ranker/profiles.json").read_text(encoding="utf-8"), encoding="utf-8"
        )
        git("init", "-q", "-b", "main", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "add", "-A", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "source", cwd=origin)
        self.sha = git("rev-parse", "HEAD", cwd=origin)
        bindir = root / "bin"
        bindir.mkdir()
        (bindir / "docker").write_text(FAKE_DOCKER.replace('case "$1" in', NETWORK_COMMANDS + 'case "$1" in'))
        (bindir / "docker").chmod(0o755)
        meminfo = root / "meminfo"
        meminfo.write_text(MEMINFO.format(available=8192000))
        self.meminfo = meminfo
        loadavg = root / "loadavg"
        loadavg.write_text("0.50 0.40 0.30 2/300 4242\n")
        self.loadavg = loadavg
        vmstat = root / "vmstat"
        vmstat.write_text("pswpin 100\npswpout 200\n")
        self.vmstat = vmstat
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
            "STORY_RANKER_STATE_ROOT": str(self.state),
            "STORY_RANKER_HEALTH_TIMEOUT": "4",
            "STORY_RANKER_MEMINFO": str(meminfo),
            "STORY_RANKER_LOADAVG": str(loadavg),
            "STORY_RANKER_VMSTAT": str(vmstat),
            "STORY_RANKER_SWAP_SAMPLE_SECONDS": "0",
            "STORY_RANKER_HOST_CPUS": "8",
            "STORY_RANKER_READER_NETWORK": "newsflux_pilot_summary_private",
            "STORY_RANKER_EGRESS_NETWORK": "ai_internal",
            "STORY_RANKER_MINIFLUX_BASE_URL": "https://miniflux.example.test",
            "STORY_RANKER_ALLOWED_WEB_ORIGINS": "https://news.example.test",
            "OLLAMA_BASE_URL": "http://ollama.example.test:11434",
            "STORY_RANKER_CPUS": "1",
            "FAKE_LOG": str(self.log),
            "FAKE_RUNNING": str(self.running),
            "FAKE_CREATED": str(root / "created"),
            "FAKE_IMAGE": IMAGE,
            "FAKE_READER_IP": "10.254.254.18",
            "FAKE_TAGS": tags(),
            "FAKE_SUMMARY_ID": "summary-id",
            "FAKE_PROBE_STDIN": str(root / "probe-stdin"),
            "FAKE_PROBE_OUTPUT": PROBE_PASS,
        }
        for name in ("STORY_RANKER_OLLAMA_NETWORK", "STORY_RANKER_MEMORY", "STORY_RANKER_PIDS",
                     "STORY_RANKER_EMBEDDING_BACKEND", "STORY_RANKER_LITELLM_BASE_URL",
                     "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER", "STORY_RANKER_EMBEDDING_MODEL_ALIAS",
                     "STORY_RANKER_LITELLM_KEY_FILE", "STORY_RANKER_PROBE_IMAGE", "STORY_RANKER_KEY_FILE_UID",
                     "STORY_RANKER_MINIFLUX_KEY_FILE"):
            self.env.pop(name, None)

        self.setup_network("STORY_RANKER", "newsflux-story-ranker", "10.254.254.29")

    def run_script(self, command, **env):
        result = subprocess.run(["bash", str(SCRIPT), command], env={**self.env, **env},
                                capture_output=True, text=True, timeout=60)
        return result.returncode, result.stdout + result.stderr

    def docker_calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def writes(self):
        return [c for c in self.docker_calls() if c.startswith(("build", "create", "start", "rm", "network connect"))]

    # --- preflight ----------------------------------------------------------------------------------------

    def test_preflight_passes_read_only_and_prints_resources(self):
        code, out = self.run_script("preflight", APPROVED_SHA="")
        self.assertEqual(code, 0, out)
        for line in ("TRUSTED_PROXY_IP=10.254.254.18", "OLLAMA_REACHABLE=PASS",
                     f"OLLAMA_EMBEDDING_MODEL=qwen3-embedding:0.6b@{DIGEST[:12]}", "HOST_MEM_AVAILABLE_MB=8000",
                     "LIMIT_MEMORY=4g", "LIMIT_CPUS=1", "LIMIT_PIDS=256", "CURRENT_SIDECAR_IMAGE=none",
                     "HOST_CPUS=8", "HOST_LOADAVG=0.50 0.40 0.30", "HOST_MEM_AFTER_RANKER_AND_EMBEDDING_MB=2880",
                     "HOST_LOAD_1_5=0.50/0.40", "HOST_SWAP_USED_MB=0", "HOST_SWAP_ACTIVITY_KBPS=0", "RECOMMENDED_BACKEND=ollama",
                     "RECOMMENDED_BACKEND_REASONS=HEADROOM_OK", "EMBEDDING_BACKEND=ollama", "PREFLIGHT=PASS"):
            self.assertIn(line + "\n", out)
        self.assertEqual(self.writes(), [])
        self.assertFalse(self.state.exists())
        probe = next(c for c in self.docker_calls() if c.startswith("run "))
        for part in ("--rm", "--network ai_internal", "--read-only", "--cap-drop ALL",
                     "http://ollama.example.test:11434/api/tags", "sha256:reader"):
            self.assertIn(part, probe)

    def test_preflight_probes_ollama_from_its_own_network_when_given(self):
        code, out = self.run_script("preflight", STORY_RANKER_OLLAMA_NETWORK="llm_net")
        self.assertEqual(code, 0, out)
        probe = next(c for c in self.docker_calls() if c.startswith("run "))
        self.assertIn("--network llm_net", probe)

    def test_preflight_blockers(self):
        Path(self.running).unlink(missing_ok=True)
        cases = {
            "OLLAMA_UNREACHABLE": {"FAKE_OLLAMA_DOWN": "1"},
            "OLLAMA_MODEL_MISSING_PULL_qwen3-embedding:0.6b": {"FAKE_TAGS": tags(name="qwen3-embedding:4b")},
            "OLLAMA_MODEL_DIGEST_MISMATCH": {"FAKE_TAGS": tags(digest="sha256:" + "ee" * 32)},
            "OLLAMA_TAGS_INVALID": {"FAKE_TAGS": "<html>"},
            "OLLAMA_BASE_URL_INVALID": {"OLLAMA_BASE_URL": "ollama:11434"},
            "MINIFLUX_URL_INVALID": {"STORY_RANKER_MINIFLUX_BASE_URL": "http://miniflux.example.test"},
            "FORMER_MINIFLUX_URLS_INVALID": {"STORY_RANKER_FORMER_MINIFLUX_BASE_URLS": "former.example.test"},
            "ORIGINS_INVALID": {"STORY_RANKER_ALLOWED_WEB_ORIGINS": "https://news.example.test/path"},
            "NETWORKS_MUST_DIFFER": {"STORY_RANKER_EGRESS_NETWORK": "newsflux_pilot_summary_private"},
            "NETWORK_MISSING_ai_internal": {"FAKE_MISSING_NETWORK": "ai_internal"},
            "READER_IP_NOT_FIXED": {"FAKE_READER_IP": ""},
            "MEMORY_INVALID": {"STORY_RANKER_MEMORY": "4"},
            "CPUS_INVALID": {"STORY_RANKER_CPUS": "0"},
            "CPUS_EXCEED_HOST": {"STORY_RANKER_CPUS": "4096"},
            "INSUFFICIENT_FREE_MEMORY": {"STORY_RANKER_MEMORY": "16g"},
        }
        for code_name, env in cases.items():
            with self.subTest(code_name):
                code, out = self.run_script("preflight", **env)
                self.assertNotEqual(code, 0)
                self.assertIn("PREFLIGHT=BLOCKED\n", out)
                self.assertIn(f"CODE={code_name}\n", out)
                self.assertEqual(self.writes(), [])

    def test_a_container_with_the_name_that_this_script_does_not_manage_is_never_touched(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply", FAKE_LABEL="")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=CONTAINER_NAME_TAKEN_BY_UNMANAGED_CONTAINER", out)
        self.assertEqual(self.writes(), [])

    def test_apply_refuses_unless_preflight_passes(self):
        code, out = self.run_script("apply", FAKE_OLLAMA_DOWN="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=OLLAMA_UNREACHABLE", out)
        self.assertNotIn("PREFLIGHT=PASS", out)
        self.assertEqual(self.writes(), [])
        self.assertFalse(self.state.exists())

    def test_ollama_without_headroom_is_refused_with_the_litellm_advice(self):
        cases = {
            "MEMORY_AFTER_RANKER_AND_EMBEDDING_": MEMINFO.format(available=5500 * 1024),
            "LOAD5_": None,
            "SWAP_UNKNOWN": "unreadable vmstat",
        }
        for reason, meminfo in cases.items():
            with self.subTest(reason):
                self.vmstat.write_text("" if reason == "SWAP_UNKNOWN" else "pswpin 100\npswpout 200\n")
                if reason == "SWAP_UNKNOWN":
                    meminfo = MEMINFO.format(available=8192000)
                self.meminfo.write_text(meminfo or MEMINFO.format(available=8192000))
                self.loadavg.write_text("7.0 6.5 6.0 1/1 1\n" if meminfo is None else "0.50 0.40 0.30 2/300 4242\n")
                code, out = self.run_script("preflight")
                self.assertNotEqual(code, 0)
                self.assertIn("RECOMMENDED_BACKEND=litellm\n", out)
                self.assertRegex(out, f"RECOMMENDED_BACKEND_REASONS=[^\\n]*{reason}")
                self.assertIn("PREFLIGHT=BLOCKED\nCODE=SERVER_HEADROOM_LOW_USE_LITELLM\n", out)
                self.assertFalse(any(c.startswith("run ") for c in self.docker_calls()), "no Ollama probe")
                self.assertEqual(self.writes(), [])
                self.log.unlink(missing_ok=True)

    # --- LiteLLM backend ----------------------------------------------------------------------------------

    def litellm_env(self, mode=0o600, **overrides):
        key_file = self.root / "story-ranker-litellm.key"
        key_file.write_text(KEY + "\n")
        key_file.chmod(mode)
        return {
            "STORY_RANKER_EMBEDDING_BACKEND": "litellm",
            "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
            "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER": "npm",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_LITELLM_KEY_FILE": str(key_file),
            "STORY_RANKER_KEY_FILE_UID": str(os.getuid()),
            "OLLAMA_BASE_URL": "",
            **overrides,
        }

    def test_litellm_preflight_probes_the_gateway_from_the_egress_network(self):
        # Low headroom only changes the advice: the LiteLLM backend does not run the embedding model here.
        self.meminfo.write_text(MEMINFO.format(available=5500 * 1024))
        code, out = self.run_script("preflight", **self.litellm_env())
        self.assertEqual(code, 0, out)
        for line in ("RECOMMENDED_BACKEND=litellm", "EMBEDDING_BACKEND=litellm", "LITELLM_KEY_FILE=PRESENT",
                     "LITELLM_REACHABLE=PASS", "LITELLM_MODEL_LISTED=story-embed", "LITELLM_EMBEDDING_DIMENSION=1024",
                     "PREFLIGHT=PASS"):
            self.assertIn(line + "\n", out)
        probe = next(c for c in self.docker_calls() if c.startswith("run "))
        for part in ("--rm", "-i", "--network ai_internal", "--read-only", "--cap-drop ALL",
                     f"--user {os.getuid()}:{os.getuid()}",
                     f"type=bind,src={self.root}/story-ranker-litellm.key,dst=/run/secrets/story-ranker-litellm-key,readonly",
                     "STORY_RANKER_LITELLM_BASE_URL=https://llm.example.test",
                     "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=npm", "STORY_RANKER_EMBEDDING_MODEL_ALIAS=story-embed",
                     "STORY_RANKER_LITELLM_API_KEY_FILE=/run/secrets/story-ranker-litellm-key",
                     "--entrypoint python3 sha256:summary -I - probe-litellm"):
            self.assertIn(part, probe)
        self.assertNotIn("/api/tags", "\n".join(self.docker_calls()))
        self.assertIn("def probe_litellm", Path(self.env["FAKE_PROBE_STDIN"]).read_text())
        self.assertNotIn(KEY, out + self.log.read_text())
        self.assertEqual(self.writes(), [])

    def test_litellm_preflight_accepts_the_container_on_the_egress_network(self):
        code, out = self.run_script("preflight", **self.litellm_env(
            STORY_RANKER_LITELLM_BASE_URL="http://litellm:4000", STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=""))
        self.assertEqual(code, 0, out)
        self.assertIn("PREFLIGHT=PASS\n", out)
        probe = next(c for c in self.docker_calls() if c.startswith("run "))
        self.assertIn("STORY_RANKER_LITELLM_BASE_URL=http://litellm:4000", probe)
        for url, peer in (("http://litellm:4000", "npm"), ("http://litellm", ""), ("http://litellm.example.test:4000", "")):
            with self.subTest(url=url, peer=peer):
                code, out = self.run_script("preflight", **self.litellm_env(
                    STORY_RANKER_LITELLM_BASE_URL=url, STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=peer))
                self.assertNotEqual(code, 0)
                self.assertIn("PREFLIGHT=BLOCKED\nCODE=LITELLM_" + ("PEER_INVALID" if peer else "BASE_URL_INVALID") + "\n", out)

    def test_litellm_preflight_blockers(self):
        cases = {
            "LITELLM_KEY_FILE_MISSING": lambda: self.litellm_env(STORY_RANKER_LITELLM_KEY_FILE=str(self.root / "absent")),
            "LITELLM_KEY_FILE_PERMISSIONS_TOO_OPEN": lambda: self.litellm_env(mode=0o640),
            "LITELLM_KEY_FILE_OWNER_MUST_BE_10001": lambda: self.litellm_env(STORY_RANKER_KEY_FILE_UID="10001"),
            "LITELLM_BASE_URL_INVALID": lambda: self.litellm_env(STORY_RANKER_LITELLM_BASE_URL="http://llm.example.test"),
            "LITELLM_MODEL_ALIAS_INVALID": lambda: self.litellm_env(STORY_RANKER_EMBEDDING_MODEL_ALIAS=""),
            "LITELLM_PEER_INVALID": lambda: self.litellm_env(STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER="npm;id"),
            "PROBE_IMAGE_NOT_FOUND_SET_STORY_RANKER_PROBE_IMAGE": lambda: self.litellm_env(FAKE_SUMMARY_ID=""),
            "LITELLM_MODEL_ALIAS_NOT_LISTED": lambda: self.litellm_env(
                FAKE_PROBE_OUTPUT="LITELLM_REACHABLE=PASS\nCODE=LITELLM_MODEL_ALIAS_NOT_LISTED", FAKE_PROBE_EXIT="1"),
            "LITELLM_EMBEDDING_DIMENSION_768_NOT_1024": lambda: self.litellm_env(
                FAKE_PROBE_OUTPUT="CODE=LITELLM_EMBEDDING_DIMENSION_768_NOT_1024", FAKE_PROBE_EXIT="1"),
            "LITELLM_PROBE_FAILED": lambda: self.litellm_env(FAKE_PROBE_OUTPUT="", FAKE_PROBE_EXIT="125"),
            "EMBEDDING_BACKEND_INVALID": lambda: self.litellm_env(STORY_RANKER_EMBEDDING_BACKEND="openai"),
            "RERANKER_BACKEND_INVALID": lambda: self.litellm_env(STORY_RANKER_RERANKER_BACKEND="cohere"),
            "LITELLM_EMBED_WORKERS_INVALID": lambda: self.litellm_env(STORY_RANKER_LITELLM_EMBED_WORKERS="9"),
            "RERANKER_LITELLM_NEEDS_LITELLM_EMBEDDING": lambda: self.litellm_env(
                STORY_RANKER_RERANKER_BACKEND="litellm", STORY_RANKER_EMBEDDING_BACKEND="ollama"),
            "RERANKER_LITELLM_PEER_UNSUPPORTED": lambda: self.litellm_env(
                STORY_RANKER_RERANKER_BACKEND="litellm", STORY_RANKER_RERANKER_MODEL_ALIAS="story-rerank"),
            "RERANKER_MODEL_ALIAS_INVALID": lambda: self.litellm_env(
                STORY_RANKER_RERANKER_BACKEND="litellm", STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER="",
                STORY_RANKER_LITELLM_BASE_URL="http://litellm:4000"),
            "LITELLM_PROBE_FAILED": lambda: self.litellm_env(
                STORY_RANKER_RERANKER_BACKEND="litellm", STORY_RANKER_RERANKER_MODEL_ALIAS="story-rerank",
                STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER="", STORY_RANKER_LITELLM_BASE_URL="http://litellm:4000"),
        }
        for code_name, env in cases.items():
            with self.subTest(code_name):
                code, out = self.run_script("preflight", **env())
                self.assertNotEqual(code, 0)
                self.assertIn(f"PREFLIGHT=BLOCKED\nCODE={code_name}\n", out)
                self.assertNotIn(KEY, out)
                self.assertEqual(self.writes(), [])

    def test_litellm_apply_mounts_the_key_file_and_verifies_from_the_sidecar(self):
        code, out = self.run_script("apply", **self.litellm_env())
        self.assertEqual(code, 0, out)
        for line in ("PREFLIGHT=PASS", "LITELLM_FROM_SIDECAR=PASS", "EMBEDDING_BACKEND=litellm",
                     "LITELLM_EMBEDDING_ALIAS=story-embed dimension=1024", "APPLY=PASS"):
            self.assertIn(line + "\n", out)
        self.assertEqual((self.release / "story-ranker.env").read_text().splitlines(), [
            "STORY_RANKER_EMBEDDING_BACKEND=litellm",
            "STORY_RANKER_LITELLM_BASE_URL=https://llm.example.test",
            "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=npm",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS=story-embed",
            "STORY_RANKER_LITELLM_API_KEY_FILE=/run/secrets/story-ranker-litellm-key",
            "STORY_RANKER_LITELLM_EMBED_WORKERS=1",
            "STORY_RANKER_RERANKER_BACKEND=qwen",
            "STORY_RANKER_RERANKER_THREADS=1",
            "NEWSFLUX_AI_MINIFLUX_BASE_URL=https://miniflux.example.test",
            "NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS=",
            "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS=https://news.example.test",
            "STORY_RANKER_TRUSTED_PROXY_IPS=10.254.254.18",
        ])
        settings = (self.release / "story-ranker.settings").read_text().splitlines()
        self.assertIn("BACKEND=litellm", settings)
        self.assertIn(f"KEY_FILE={self.root}/story-ranker-litellm.key", settings)
        self.assertIn("OLLAMA_NETWORK=ai_internal", settings)
        for path in (self.release / "story-ranker.env", self.release / "story-ranker.settings",
                     self.release / "receipt.txt"):
            self.assertNotIn(KEY, path.read_text())
        calls = self.docker_calls()
        create = next(c for c in calls if c.startswith("create "))
        self.assertIn(f"--mount type=bind,src={self.root}/story-ranker-litellm.key,"
                      "dst=/run/secrets/story-ranker-litellm-key,readonly", create)
        self.assertIn("build_embedder().verify_model()", next(c for c in calls if c.startswith("exec newsflux-story-ranker")))
        self.assertEqual([c for c in calls if c.startswith("network connect")], [f"network connect ai_internal {CONTAINER}"])
        # Rollback recreates with the same mount.
        self.log.unlink()
        self.running.write_text(IMAGE + "\n")
        (self.release / "previous-image").write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertIn("/run/secrets/story-ranker-litellm-key,readonly", next(c for c in self.docker_calls() if c.startswith("create ")))

    def test_litellm_reranker_apply_writes_the_alias_and_verifies_it_from_the_sidecar(self):
        code, out = self.run_script("apply", **self.litellm_env(
            STORY_RANKER_RERANKER_BACKEND="litellm", STORY_RANKER_RERANKER_MODEL_ALIAS="story-rerank",
            STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER="", STORY_RANKER_LITELLM_BASE_URL="http://litellm:4000",
            FAKE_PROBE_OUTPUT=PROBE_PASS + "\nLITELLM_RERANKER_LISTED=story-rerank\nLITELLM_RERANKER_CHAT=PASS"))
        self.assertEqual(code, 0, out)
        env = (self.release / "story-ranker.env").read_text().splitlines()
        self.assertIn("STORY_RANKER_RERANKER_BACKEND=litellm", env)
        self.assertIn("STORY_RANKER_RERANKER_MODEL_ALIAS=story-rerank", env)
        self.assertIn("RERANKER_LITELLM_FROM_SIDECAR=PASS", out)
        self.assertIn("RERANKER=litellm story-rerank", out)
        self.assertNotIn(KEY, out)

    def test_litellm_apply_writes_the_embedding_workers_one_by_default(self):
        code, out = self.run_script("apply", **self.litellm_env(FAKE_PROBE_OUTPUT=PROBE_PASS))
        self.assertEqual(code, 0, out)
        env = (self.release / "story-ranker.env").read_text().splitlines()
        self.assertIn("STORY_RANKER_LITELLM_EMBED_WORKERS=1", env)
        code, out = self.run_script("apply", **self.litellm_env(FAKE_PROBE_OUTPUT=PROBE_PASS, STORY_RANKER_LITELLM_EMBED_WORKERS="4"))
        self.assertEqual(code, 0, out)
        env = (self.release / "story-ranker.env").read_text().splitlines()
        self.assertIn("STORY_RANKER_LITELLM_EMBED_WORKERS=4", env)
        self.assertNotIn("STORY_RANKER_LITELLM_EMBED_WORKERS=1", env)

    def test_litellm_sidecar_that_cannot_verify_blocks_and_prints_the_rollback(self):
        code, out = self.run_script("apply", **self.litellm_env(FAKE_SIDECAR_OLLAMA_FAILS="1"))
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=LITELLM_NOT_VERIFIED_FROM_SIDECAR", out)
        self.assertIn("ROLLBACK=", out)

    # --- similarity profiles (STORY_RANKER_PROFILES) ---------------------------------------------------

    def profiles_dual_env(self, **overrides):
        """Both backends wired: an Ollama network for qwen-local and the LiteLLM route for mistral-hosted."""
        key_file = self.root / "story-ranker-litellm.key"
        key_file.write_text(KEY + "\n")
        key_file.chmod(0o600)
        return {
            "STORY_RANKER_EMBEDDING_BACKEND": "ollama",
            "STORY_RANKER_RERANKER_BACKEND": "qwen",
            "OLLAMA_BASE_URL": "http://ollama.example.test:11434",
            "STORY_RANKER_OLLAMA_NETWORK": "llm_net",
            "STORY_RANKER_LITELLM_BASE_URL": "http://litellm:4000",
            "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER": "",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_LITELLM_KEY_FILE": str(key_file),
            "STORY_RANKER_KEY_FILE_UID": str(os.getuid()),
            "STORY_RANKER_RERANKER_MODEL_ALIAS": "story-rerank",
            "STORY_RANKER_PROFILES": "qwen-local,mistral-hosted",
            "STORY_RANKER_DEFAULT_PROFILE": "qwen-local",
            "FAKE_PROBE_OUTPUT": PROBE_PASS + "\nLITELLM_RERANKER_LISTED=story-rerank\nLITELLM_RERANKER_CHAT=PASS",
            **overrides,
        }

    def test_profiles_preflight_blockers(self):
        cases = {
            "PROFILE_ID_UNKNOWN_NOPE": {"STORY_RANKER_PROFILES": "nope"},
            "PROFILE_ID_DUPLICATE_QWEN_LOCAL": {"STORY_RANKER_PROFILES": "qwen-local,qwen-local"},
            "DEFAULT_PROFILE_NOT_ACTIVE_MISTRAL_HOSTED": {
                "STORY_RANKER_PROFILES": "qwen-local",
                "STORY_RANKER_DEFAULT_PROFILE": "mistral-hosted",
            },
            "PROFILES_EMPTY": {"STORY_RANKER_PROFILES": " , "},
        }
        for code_name, env in cases.items():
            with self.subTest(code_name):
                code, out = self.run_script("preflight", **env)
                self.assertNotEqual(code, 0)
                self.assertIn("PREFLIGHT=BLOCKED\n", out)
                self.assertIn(f"CODE={code_name}\n", out)
                self.assertEqual(self.writes(), [])
                self.assertFalse(any(c.startswith("run ") for c in self.docker_calls()), "no probe runs")

    def test_profiles_spanning_backends_preflight_validates_and_probes_each_backend(self):
        code, out = self.run_script("preflight", **self.profiles_dual_env())
        self.assertEqual(code, 0, out)
        for line in ("ACTIVE_PROFILES=qwen-local,mistral-hosted", "NEEDED_BACKENDS=litellm,ollama",
                     "NEEDED_LITELLM_RERANKER=1", "PROFILES=qwen-local,mistral-hosted",
                     "OLLAMA_REACHABLE=PASS", "OLLAMA_EMBEDDING_MODEL=qwen3-embedding:0.6b@" + DIGEST[:12],
                     "LITELLM_KEY_FILE=PRESENT", "LITELLM_REACHABLE=PASS", "LITELLM_MODEL_LISTED=story-embed",
                     "LITELLM_EMBEDDING_DIMENSION=1024", "LITELLM_RERANKER_CHAT=PASS", "PREFLIGHT=PASS"):
            self.assertIn(line + "\n", out)
        probes = [c for c in self.docker_calls() if c.startswith("run ")]
        ollama_probe = next(c for c in probes if "/api/tags" in c)
        litellm_probe = next(c for c in probes if "probe-litellm" in c)
        self.assertIn("--network llm_net", ollama_probe)
        self.assertIn("--network ai_internal", litellm_probe)
        self.assertIn(f"type=bind,src={self.root}/story-ranker-litellm.key,dst=/run/secrets/story-ranker-litellm-key,readonly", litellm_probe)
        self.assertNotIn(KEY, out + self.log.read_text())
        self.assertEqual(self.writes(), [])

    def test_profiles_spanning_backends_apply_wires_the_ollama_network_and_litellm(self):
        code, out = self.run_script("apply", **self.profiles_dual_env())
        self.assertEqual(code, 0, out)
        for line in ("SOURCE_PROFILES=PASS", "PROFILES_FROM_SIDECAR=PASS", "PREFLIGHT=PASS", "APPLY=PASS"):
            self.assertIn(line + "\n", out)
        env_lines = (self.release / "story-ranker.env").read_text().splitlines()
        for line in ("STORY_RANKER_EMBEDDING_BACKEND=ollama", "STORY_RANKER_RERANKER_BACKEND=qwen",
                     "OLLAMA_BASE_URL=http://ollama.example.test:11434",
                     "STORY_RANKER_LITELLM_BASE_URL=http://litellm:4000", "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER=",
                     "STORY_RANKER_EMBEDDING_MODEL_ALIAS=story-embed",
                     "STORY_RANKER_LITELLM_API_KEY_FILE=/run/secrets/story-ranker-litellm-key",
                     "STORY_RANKER_LITELLM_EMBED_WORKERS=1", "STORY_RANKER_RERANKER_MODEL_ALIAS=story-rerank",
                     "STORY_RANKER_PROFILES=qwen-local,mistral-hosted", "STORY_RANKER_DEFAULT_PROFILE=qwen-local"):
            self.assertIn(line, env_lines)
        settings = (self.release / "story-ranker.settings").read_text().splitlines()
        self.assertIn(f"KEY_FILE={self.root}/story-ranker-litellm.key", settings)
        self.assertIn("OLLAMA_NETWORK=llm_net", settings)
        self.assertIn("BACKEND=ollama", settings)
        calls = self.docker_calls()
        create = next(c for c in calls if c.startswith("create "))
        self.assertIn(f"--mount type=bind,src={self.root}/story-ranker-litellm.key,dst=/run/secrets/story-ranker-litellm-key,readonly", create)
        self.assertIn(f"network connect ai_internal {CONTAINER}", calls)
        self.assertIn(f"network connect llm_net {CONTAINER}", calls)
        verify = next(c for c in calls if c.startswith("exec newsflux-story-ranker"))
        self.assertIn("python -c", verify)
        self.assertIn("ProfileRegistry.from_env()", self.log.read_text(), "the profiles verify runs in the sidecar")
        receipt = (self.release / "receipt.txt").read_text()
        self.assertIn("PROFILES=qwen-local,mistral-hosted DEFAULT_PROFILE=qwen-local NEEDED_BACKENDS=litellm,ollama", receipt)
        for path in (self.release / "story-ranker.env", self.release / "story-ranker.settings", self.release / "receipt.txt"):
            self.assertNotIn(KEY, path.read_text())
        self.assertNotIn(KEY, out)

    def test_profiles_with_one_backend_stay_single_backend(self):
        # Only qwen-local active: no LiteLLM probe, no key file, no extra network — just the profiles env.
        code, out = self.run_script("apply", STORY_RANKER_PROFILES="qwen-local")
        self.assertEqual(code, 0, out)
        self.assertIn("NEEDED_BACKENDS=ollama\n", out)
        self.assertIn("PROFILES_FROM_SIDECAR=PASS\n", out)
        self.assertNotIn("LITELLM_REACHABLE", out)
        self.assertNotIn("LITELLM_KEY_FILE", out)
        probes = [c for c in self.docker_calls() if c.startswith("run ")]
        self.assertEqual(len(probes), 1)
        self.assertIn("/api/tags", probes[0])
        env_lines = (self.release / "story-ranker.env").read_text().splitlines()
        self.assertIn("OLLAMA_BASE_URL=http://ollama.example.test:11434", env_lines)
        self.assertIn("STORY_RANKER_PROFILES=qwen-local", env_lines)
        self.assertFalse(any("LITELLM" in line for line in env_lines), env_lines)
        settings = (self.release / "story-ranker.settings").read_text().splitlines()
        self.assertFalse(any(line.startswith("KEY_FILE=") for line in settings))
        create = next(c for c in self.docker_calls() if c.startswith("create "))
        self.assertNotIn("--mount", create)
        self.assertEqual([c for c in self.docker_calls() if c.startswith("network connect")],
                         [f"network connect ai_internal {CONTAINER}"])

    # --- homebrain-local: its own key file env (STORY_RANKER_HOMEBRAIN_API_KEY_FILE) ----------------------

    def homebrain_env(self, **overrides):
        """qwen-local + homebrain-local: the Ollama network plus the LiteLLM route with the HomeBrain key."""
        key_file = self.root / "story-ranker-homebrain.key"
        key_file.write_text(KEY + "\n")
        key_file.chmod(0o600)
        return {
            "STORY_RANKER_EMBEDDING_BACKEND": "ollama",
            "STORY_RANKER_RERANKER_BACKEND": "qwen",
            "OLLAMA_BASE_URL": "http://ollama.example.test:11434",
            "STORY_RANKER_OLLAMA_NETWORK": "llm_net",
            "STORY_RANKER_LITELLM_BASE_URL": "http://litellm:4000",
            "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER": "",
            "STORY_RANKER_HOMEBRAIN_KEY_FILE": str(key_file),
            "STORY_RANKER_KEY_FILE_UID": str(os.getuid()),
            "STORY_RANKER_PROFILES": "qwen-local,homebrain-local",
            "STORY_RANKER_DEFAULT_PROFILE": "qwen-local",
            "FAKE_PROBE_OUTPUT": "LITELLM_REACHABLE=PASS\nLITELLM_RERANKER_LISTED=homebrain-qwen-m4\nLITELLM_RERANKER_CHAT=PASS",
            **overrides,
        }

    def test_profiles_with_homebrain_check_probe_and_wire_its_own_key_file(self):
        code, out = self.run_script("preflight", **self.homebrain_env())
        self.assertEqual(code, 0, out)
        for line in (
            "NEEDED_LITELLM_KEY_FILE_ENVS=STORY_RANKER_HOMEBRAIN_API_KEY_FILE",
            "LITELLM_GATEWAY=key_file_env=STORY_RANKER_HOMEBRAIN_API_KEY_FILE|embed_aliases=|rerank_aliases=homebrain-qwen-m4|alias_envs=",
            "HOMEBRAIN_KEY_FILE=PRESENT",
            "LITELLM_RERANKER_LISTED=homebrain-qwen-m4",
            "LITELLM_RERANKER_CHAT=PASS",
            "PREFLIGHT=PASS",
        ):
            self.assertIn(line + "\n", out)
        probes = [c for c in self.docker_calls() if c.startswith("run ") and "probe-litellm" in c]
        self.assertEqual(len(probes), 1, "the reranker-only gateway is probed once, without an embedding alias")
        self.assertIn(
            f"type=bind,src={self.root}/story-ranker-homebrain.key,dst=/run/secrets/story-ranker-homebrain-key,readonly",
            probes[0],
        )
        self.assertIn("STORY_RANKER_RERANKER_MODEL_ALIAS=homebrain-qwen-m4", probes[0])
        self.assertIn("STORY_RANKER_LITELLM_API_KEY_FILE=/run/secrets/story-ranker-homebrain-key", probes[0])
        self.assertIn("STORY_RANKER_EMBEDDING_MODEL_ALIAS= ", probes[0] + " ")
        self.assertNotIn(KEY, out + self.log.read_text(), "the key is never printed")
        self.assertEqual(self.writes(), [])

    def test_profiles_with_homebrain_block_when_its_key_file_is_missing(self):
        env = self.homebrain_env()
        env.pop("STORY_RANKER_HOMEBRAIN_KEY_FILE")
        code, out = self.run_script("preflight", **env)
        self.assertNotEqual(code, 0)
        self.assertIn("PREFLIGHT=BLOCKED\n", out)
        self.assertIn("CODE=HOMEBRAIN_KEY_FILE_MISSING\n", out)
        self.assertEqual(self.writes(), [])
        self.assertFalse(
            any(c.startswith("run ") and "probe-litellm" in c for c in self.docker_calls()),
            "no gateway probe runs",
        )

    def test_profiles_with_homebrain_apply_mounts_the_key_and_wires_the_env(self):
        code, out = self.run_script("apply", **self.homebrain_env())
        self.assertEqual(code, 0, out)
        env_lines = (self.release / "story-ranker.env").read_text().splitlines()
        self.assertIn("STORY_RANKER_HOMEBRAIN_API_KEY_FILE=/run/secrets/story-ranker-homebrain-key", env_lines)
        self.assertFalse(any(line.startswith("STORY_RANKER_LITELLM_API_KEY_FILE=") for line in env_lines), env_lines)
        self.assertIn("STORY_RANKER_PROFILES=qwen-local,homebrain-local", env_lines)
        settings = (self.release / "story-ranker.settings").read_text().splitlines()
        self.assertIn(f"KEY_FILE={self.root}/story-ranker-homebrain.key", settings)
        self.assertIn(
            f"KEY_MOUNTS=STORY_RANKER_HOMEBRAIN_API_KEY_FILE={self.root}/story-ranker-homebrain.key", settings
        )
        create = next(c for c in self.docker_calls() if c.startswith("create "))
        self.assertIn(
            f"--mount type=bind,src={self.root}/story-ranker-homebrain.key,dst=/run/secrets/story-ranker-homebrain-key,readonly",
            create,
        )
        receipt = (self.release / "receipt.txt").read_text()
        self.assertIn("LITELLM_KEY_FILE_ENVS=STORY_RANKER_HOMEBRAIN_API_KEY_FILE", receipt)
        for path in (self.release / "story-ranker.env", self.release / "story-ranker.settings", self.release / "receipt.txt"):
            self.assertNotIn(KEY, path.read_text())
        self.assertNotIn(KEY, out)

    def test_profiles_with_two_litellm_keys_probe_mount_and_wire_both(self):
        homebrain_key = self.root / "story-ranker-homebrain.key"
        homebrain_key.write_text(KEY + "\n")
        homebrain_key.chmod(0o600)
        env = self.profiles_dual_env(
            STORY_RANKER_PROFILES="mistral-hosted,homebrain-local",
            STORY_RANKER_DEFAULT_PROFILE="mistral-hosted",
            STORY_RANKER_HOMEBRAIN_KEY_FILE=str(homebrain_key),
            FAKE_PROBE_OUTPUT=PROBE_PASS
            + "\nLITELLM_RERANKER_LISTED=story-rerank\nLITELLM_RERANKER_LISTED=homebrain-qwen-m4\nLITELLM_RERANKER_CHAT=PASS",
        )
        code, out = self.run_script("apply", **env)
        self.assertEqual(code, 0, out)
        self.assertIn(
            "NEEDED_LITELLM_KEY_FILE_ENVS=STORY_RANKER_LITELLM_API_KEY_FILE,STORY_RANKER_HOMEBRAIN_API_KEY_FILE\n", out
        )
        probes = [c for c in self.docker_calls() if c.startswith("run ") and "probe-litellm" in c]
        self.assertEqual(len(probes), 2, "one probe per key file")
        self.assertIn(
            f"type=bind,src={self.root}/story-ranker-litellm.key,dst=/run/secrets/story-ranker-litellm-key,readonly",
            probes[0],
        )
        self.assertIn(
            f"type=bind,src={homebrain_key},dst=/run/secrets/story-ranker-homebrain-key,readonly", probes[1]
        )
        env_lines = (self.release / "story-ranker.env").read_text().splitlines()
        self.assertIn("STORY_RANKER_LITELLM_API_KEY_FILE=/run/secrets/story-ranker-litellm-key", env_lines)
        self.assertIn("STORY_RANKER_HOMEBRAIN_API_KEY_FILE=/run/secrets/story-ranker-homebrain-key", env_lines)
        self.assertIn("STORY_RANKER_EMBEDDING_MODEL_ALIAS=story-embed", env_lines)
        self.assertIn("STORY_RANKER_RERANKER_MODEL_ALIAS=story-rerank", env_lines)
        settings = (self.release / "story-ranker.settings").read_text().splitlines()
        self.assertIn(f"KEY_FILE={self.root}/story-ranker-litellm.key", settings)
        self.assertIn(
            f"KEY_MOUNTS=STORY_RANKER_LITELLM_API_KEY_FILE={self.root}/story-ranker-litellm.key,"
            f"STORY_RANKER_HOMEBRAIN_API_KEY_FILE={homebrain_key}",
            settings,
        )
        create = next(c for c in self.docker_calls() if c.startswith("create "))
        self.assertIn(
            f"--mount type=bind,src={self.root}/story-ranker-litellm.key,dst=/run/secrets/story-ranker-litellm-key,readonly",
            create,
        )
        self.assertIn(
            f"--mount type=bind,src={homebrain_key},dst=/run/secrets/story-ranker-homebrain-key,readonly", create
        )
        self.assertNotIn(KEY, out + self.log.read_text())

    # --- apply ----------------------------------------------------------------------------------------------

    def test_apply_builds_the_approved_commit_and_runs_a_limited_stateless_sidecar(self):
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        for line in ("PREFLIGHT=PASS", "SOURCE=PASS", "BUILD=PASS", f"IMAGE={IMAGE}", "OLLAMA_FROM_SIDECAR=PASS",
                     "READER_REACHES_SIDECAR=PASS", "PREVIOUS_IMAGE=none", "APPLY=PASS"):
            self.assertIn(line + "\n", out)
        self.assertIn(f"ROLLBACK=sudo -E APPROVED_SHA={self.sha} bash", out)
        self.assertEqual(stat.S_IMODE(self.release.stat().st_mode), 0o700)
        for name in ("story-ranker.settings", "story-ranker.env"):
            self.assertEqual(stat.S_IMODE((self.release / name).stat().st_mode), 0o600, name)
        self.assertEqual((self.release / "story-ranker.env").read_text().splitlines(), [
            "OLLAMA_BASE_URL=http://ollama.example.test:11434",
            "STORY_RANKER_RERANKER_BACKEND=qwen",
            "STORY_RANKER_RERANKER_THREADS=1",
            "NEWSFLUX_AI_MINIFLUX_BASE_URL=https://miniflux.example.test",
            "NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS=",
            "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS=https://news.example.test",
            "STORY_RANKER_TRUSTED_PROXY_IPS=10.254.254.18",
        ])
        self.assertIn(f"IMAGE={IMAGE}", (self.release / "story-ranker.settings").read_text().splitlines())
        self.assertEqual(git("rev-parse", "HEAD", cwd=self.release / "source"), self.sha)
        calls = self.docker_calls()
        build = next(c for c in calls if c.startswith("build "))
        self.assertIn(f"org.opencontainers.image.revision={self.sha}", build)
        self.assertIn("services/story_ranker/Dockerfile", build)
        create = next(c for c in calls if c.startswith("create "))
        for part in (f"--name {CONTAINER}", "--network newsflux_pilot_summary_private", "--network-alias story-ranker",
                     "--user 10001:10001", "--read-only", "--cap-drop ALL", "--cpus 1", "--memory 4g",
                     "--memory-swap 4g", "--pids-limit 256", "--restart unless-stopped", IMAGE):
            self.assertIn(part, create)
        for part in (" -v ", "--volume", "--mount", "-p ", "--publish"):
            self.assertNotIn(part, create)
        self.assertIn(f"network connect ai_internal {CONTAINER}", calls)
        self.assertLess(calls.index(build), calls.index(create))
        self.assertEqual((self.state / "CURRENT").read_text().strip(), self.sha)
        receipt = (self.release / "receipt.txt").read_text()
        self.assertIn("PROTECTED=miniflux id-miniflux", receipt)
        # Only the sidecar is ever created, started, connected or removed; protected containers are only inspected.
        for call in calls:
            if "miniflux" in call.split()[-1]:
                self.assertTrue(call.startswith("inspect "), call)
            if call.startswith(("create", "start", "rm", "network connect")):
                self.assertIn(CONTAINER, call)

    def test_apply_runs_the_local_reranker_on_the_whole_cpus_of_the_limit(self):
        for cpus, threads in (("1", "1"), ("0.5", "1"), ("3.5", "3")):
            with self.subTest(cpus=cpus):
                code, out = self.run_script("apply", STORY_RANKER_CPUS=cpus)
                self.assertEqual(code, 0, out)
                env = (self.release / "story-ranker.env").read_text().splitlines()
                self.assertIn(f"STORY_RANKER_RERANKER_THREADS={threads}", env)
                self.assertFalse([line for line in env if "DTYPE" in line], env)

    def test_apply_passes_the_local_reranker_settings_through(self):
        settings = {"STORY_RANKER_RERANKER_DTYPE": "bfloat16", "STORY_RANKER_RERANKER_THREADS": "2"}
        code, out = self.run_script("apply", STORY_RANKER_PROFILES="qwen-local", **settings)
        self.assertEqual(code, 0, out)
        env = (self.release / "story-ranker.env").read_text().splitlines()
        for name, value in settings.items():
            self.assertIn(f"{name}={value}", env)
        self.assertIn("RERANKER_RUNTIME=dtype=bfloat16 threads=2\n", out)

    def test_invalid_local_reranker_settings_block_the_preflight(self):
        for name, value, reason in (
            ("STORY_RANKER_RERANKER_DTYPE", "float16", "RERANKER_DTYPE_INVALID"),
            ("STORY_RANKER_RERANKER_THREADS", "0", "RERANKER_THREADS_INVALID"),
            ("STORY_RANKER_RERANKER_THREADS", "65", "RERANKER_THREADS_INVALID"),
            ("STORY_RANKER_RERANKER_DTYPE", "float32\nEVIL=1", "RERANKER_DTYPE_INVALID"),
        ):
            with self.subTest(name=name, value=value):
                code, out = self.run_script("preflight", **{name: value})
                self.assertNotEqual(code, 0, out)
                self.assertIn(f"CODE={reason}\n", out)

    def test_preflight_refuses_less_memory_than_the_local_reranker_needs_in_float32(self):
        low = {"STORY_RANKER_MEMORY": "3g"}
        hosted = self.homebrain_env(STORY_RANKER_PROFILES="homebrain-local", STORY_RANKER_DEFAULT_PROFILE="homebrain-local")
        for name, env, blocked in (
            ("server default", low, True),
            ("qwen-local profile", {**low, "STORY_RANKER_PROFILES": "qwen-local"}, True),
            ("just below 4 GB", {"STORY_RANKER_MEMORY": "4095m"}, True),
            ("exactly 4 GB", {"STORY_RANKER_MEMORY": "4096m"}, False),
            ("bfloat16 weights are half as big", {**low, "STORY_RANKER_RERANKER_DTYPE": "bfloat16"}, False),
            ("no profile reranks locally", {**hosted, **low}, False),
        ):
            with self.subTest(name):
                code, out = self.run_script("preflight", **env)
                self.assertEqual("CODE=RERANKER_MEMORY_BELOW_4G\n" in out, blocked, out)
                self.assertEqual(code != 0, blocked, out)

    # --- ranking ahead of time (STORY_RANKER_MINIFLUX_KEY_FILE) -------------------------------------------

    MINIFLUX_KEY_LINE = "STORY_RANKER_MINIFLUX_API_KEY_FILE=/run/secrets/story-ranker-miniflux-key"

    def background_env(self, mode=0o400, **overrides):
        key_file = self.root / "miniflux.key"
        key_file.unlink(missing_ok=True)
        key_file.write_text(KEY + "\n")
        key_file.chmod(mode)
        return {
            "STORY_RANKER_PROFILES": "qwen-local", "STORY_RANKER_MINIFLUX_KEY_FILE": str(key_file),
            "STORY_RANKER_KEY_FILE_UID": str(os.getuid()), **overrides,
        }

    def assert_miniflux_key_mounted(self):
        create = next(c for c in self.docker_calls() if c.startswith("create "))
        self.assertIn(f"--mount type=bind,src={self.root}/miniflux.key,"
                      "dst=/run/secrets/story-ranker-miniflux-key,readonly", create)

    def test_a_miniflux_key_turns_the_background_work_on(self):
        code, out = self.run_script("apply", **self.background_env())
        self.assertEqual(code, 0, out)
        for line in ("MINIFLUX_KEY_FILE=PRESENT", "BACKGROUND_FROM_SIDECAR=PASS", "BACKGROUND_RANKING=on", "APPLY=PASS"):
            self.assertIn(line + "\n", out)
        self.assertIn(self.MINIFLUX_KEY_LINE, (self.release / "story-ranker.env").read_text().splitlines())
        settings = (self.release / "story-ranker.settings").read_text().splitlines()
        self.assertFalse(any(line.startswith("KEY_FILE=") for line in settings))
        self.assert_miniflux_key_mounted()
        for path in self.release.glob("*.*"):
            if path.is_file():
                self.assertNotIn(KEY, path.read_text(), path.name)
        self.assertNotIn(KEY, out + self.log.read_text())
        # Rollback recreates with the same mount; the image before this one ignores it.
        self.log.unlink()
        (self.release / "previous-image").write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assert_miniflux_key_mounted()

    def test_without_a_miniflux_key_the_background_work_is_off(self):
        code, out = self.run_script("apply", STORY_RANKER_PROFILES="qwen-local")
        self.assertEqual(code, 0, out)
        self.assertIn("BACKGROUND_RANKING=off\n", out)
        self.assertNotIn("BACKGROUND_FROM_SIDECAR", out)
        self.assertNotIn("MINIFLUX_API_KEY", (self.release / "story-ranker.env").read_text())
        self.assertNotIn("KEY_MOUNTS", (self.release / "story-ranker.settings").read_text())

    def test_the_miniflux_key_is_mounted_beside_the_litellm_key(self):
        code, out = self.run_script("apply", **{**self.background_env(), **self.litellm_env(), "STORY_RANKER_PROFILES": ""})
        self.assertEqual(code, 0, out)
        settings = (self.release / "story-ranker.settings").read_text().splitlines()
        self.assertIn(f"KEY_FILE={self.root}/story-ranker-litellm.key", settings)
        self.assertIn(f"KEY_MOUNTS=STORY_RANKER_LITELLM_API_KEY_FILE={self.root}/story-ranker-litellm.key,"
                      f"STORY_RANKER_MINIFLUX_API_KEY_FILE={self.root}/miniflux.key", settings)
        self.assert_miniflux_key_mounted()
        self.assertIn("dst=/run/secrets/story-ranker-litellm-key,readonly",
                      next(c for c in self.docker_calls() if c.startswith("create ")))

    def test_a_miniflux_key_the_sidecar_cannot_use_blocks_the_preflight(self):
        for code_name, arrange in {
            "MINIFLUX_KEY_FILE_MISSING": lambda: self.background_env(STORY_RANKER_MINIFLUX_KEY_FILE=str(self.root / "absent")),
            "MINIFLUX_KEY_FILE_PATH_INVALID": lambda: self.background_env(STORY_RANKER_MINIFLUX_KEY_FILE="keys/miniflux.key"),
            "MINIFLUX_KEY_FILE_PERMISSIONS_TOO_OPEN": lambda: self.background_env(mode=0o440),
            "MINIFLUX_KEY_FILE_OWNER_MUST_BE_10001": lambda: self.background_env(STORY_RANKER_KEY_FILE_UID="10001"),
        }.items():
            with self.subTest(code_name):
                code, out = self.run_script("preflight", **arrange())
                self.assertNotEqual(code, 0)
                self.assertIn(f"PREFLIGHT=BLOCKED\nCODE={code_name}\n", out)
                self.assertEqual(self.writes(), [])

    def test_a_home_list_the_sidecar_cannot_read_blocks_with_the_reason_and_the_rollback(self):
        for error, suffix in (
            ("RuntimeError: MINIFLUX_HTTP_401", "_MINIFLUX_HTTP_401"),
            (f"FetchError: {KEY}", ""),
        ):
            with self.subTest(error):
                code, out = self.run_script("apply", **self.background_env(FAKE_BACKGROUND_ERROR=error))
                self.assertNotEqual(code, 0)
                self.assertIn(f"CODE=BACKGROUND_NOT_VERIFIED_FROM_SIDECAR{suffix}\n", out)
                self.assertIn("ROLLBACK=", out)
                self.assertNotIn("APPLY=PASS", out)
                self.assertNotIn(KEY, out)

    def test_apply_joins_a_separate_ollama_network(self):
        code, out = self.run_script("apply", STORY_RANKER_OLLAMA_NETWORK="llm_net")
        self.assertEqual(code, 0, out)
        calls = self.docker_calls()
        self.assertIn(f"network connect ai_internal {CONTAINER}", calls)
        self.assertIn(f"network connect llm_net {CONTAINER}", calls)

    def test_unhealthy_sidecar_blocks_and_prints_the_rollback(self):
        code, out = self.run_script("apply", FAKE_HEALTH="unhealthy")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=HEALTH_unhealthy", out)
        self.assertIn("ROLLBACK=", out)
        self.assertFalse((self.state / "CURRENT").exists())

    def test_sidecar_that_cannot_verify_ollama_blocks_and_prints_the_rollback(self):
        code, out = self.run_script("apply", FAKE_SIDECAR_OLLAMA_FAILS="1")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=OLLAMA_NOT_VERIFIED_FROM_SIDECAR", out)
        self.assertIn("ROLLBACK=", out)
        self.assertFalse((self.state / "CURRENT").exists())

    # --- rollback and status --------------------------------------------------------------------------------

    def test_rollback_removes_a_first_sidecar(self):
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertIn("SIDECAR=absent\n", out)
        self.assertIn("ROLLBACK=PASS\n", out)
        self.assertFalse(self.running.exists())
        self.assertFalse((self.state / "CURRENT").exists())
        code, out = self.run_script("status", APPROVED_SHA="")
        self.assertEqual(code, 0, out)
        self.assertIn("STATE=absent", out)

    def test_rollback_restores_the_previous_image_with_the_same_settings(self):
        self.running.write_text(OLD_IMAGE + "\n")
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        self.assertIn(f"PREVIOUS_IMAGE={OLD_IMAGE}", out)
        self.assertEqual(self.running.read_text().strip(), IMAGE)
        self.log.unlink()
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assertIn(f"IMAGE={OLD_IMAGE}\n", out)
        self.assertEqual(self.running.read_text().strip(), OLD_IMAGE)
        create = next(c for c in self.docker_calls() if c.startswith("create "))
        self.assertIn("--network-alias story-ranker", create)
        self.assertTrue(create.endswith(OLD_IMAGE))

    def test_reapplying_the_running_release_keeps_the_rollback_target(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        self.assertIn("REAPPLY=ROLLBACK_TARGET_KEPT", out)
        self.assertEqual((self.release / "previous-image").read_text().strip(), OLD_IMAGE)
        self.assertEqual(self.run_script("rollback")[0], 0)
        self.assertEqual(self.running.read_text().strip(), OLD_IMAGE)

    def test_rollback_refuses_a_previous_image_that_is_gone(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        code, out = self.run_script("rollback", FAKE_MISSING_IMAGE=OLD_IMAGE)
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=PREVIOUS_IMAGE_MISSING", out)
        self.assertEqual(self.running.read_text().strip(), IMAGE)

    def test_rollback_without_an_applied_release_is_refused(self):
        code, out = self.run_script("rollback")
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=RELEASE_NOT_APPLIED", out)

    def test_invalid_sha_and_command_are_refused(self):
        code, out = self.run_script("apply", APPROVED_SHA="main")
        self.assertIn("CODE=APPROVED_SHA_INVALID", out)
        self.assertNotEqual(code, 0)
        code, out = self.run_script("deploy")
        self.assertIn("CODE=COMMAND_REQUIRED", out)
        self.assertNotEqual(code, 0)

    def test_limits_and_log_options_are_passed_on_apply_and_rollback(self):
        self.running.write_text(OLD_IMAGE + "\n")
        self.assertEqual(self.run_script("apply")[0], 0)
        self.log.unlink()
        self.assertEqual(self.run_script("rollback")[0], 0)
        create = next(c for c in self.docker_calls() if c.startswith("create "))
        for part in ("--cpus 1", "--memory 4g", "--memory-swap 4g", "--pids-limit 256",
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
        code, out = self.run_script("apply", FAKE_SIDECAR_OLLAMA_FAILS="1", FAKE_LOGS_FAIL="1")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=PASS\n", out)
        self.assertIn("APPLY=BLOCKED\nCODE=OLLAMA_NOT_VERIFIED_FROM_SIDECAR\n", out)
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
        code, out = self.run_script("apply", STORY_RANKER_MEMORY="4")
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
        code, out = self.run_script("apply", FAKE_SIDECAR_OLLAMA_FAILS="1")
        self.assertEqual(code, 1, out)
        self.assertIn("AUTO_ROLLBACK=NOT_POSSIBLE\n", out)
        self.assertIn("APPLY=BLOCKED\nCODE=OLLAMA_NOT_VERIFIED_FROM_SIDECAR\n", out)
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
