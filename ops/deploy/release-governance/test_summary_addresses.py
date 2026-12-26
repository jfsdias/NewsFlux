"""Address change of the running Summary (ai-functional-release.sh summary-addresses).

Runs the real operator script against a fake `docker`, a fake `curl` and a fake release.py that keep the state of one
Summary container in files. The probe the script sends into the container runs for real, with stub client modules.
No Docker daemon, network or host path is used.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = HERE / "ai-functional-release.sh"
OLD = {
    "NEWSFLUX_AI_MINIFLUX_BASE_URL": "https://miniflux.old.test",
    "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS": "https://news.old.test",
    "NEWSFLUX_AI_LITELLM_BASE_URL": "https://litellm.old.test",
    "NEWSFLUX_AI_LITELLM_PRIVATE_DOCKER_PEER": "npm",
    "NEWSFLUX_AI_INFERENCE_ENABLED": "true",
}
MOVE = {
    "SUMMARY_SET_MINIFLUX_BASE_URL": "https://miniflux.new.test",
    "SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS": "https://miniflux.old.test",
    "SUMMARY_SET_ALLOWED_WEB_ORIGINS": "https://news.new.test,https://news.old.test",
    "SUMMARY_SET_LITELLM_BASE_URL": "https://litellm.new.test",
}
MOVED = {
    **OLD,
    "NEWSFLUX_AI_MINIFLUX_BASE_URL": "https://miniflux.new.test",
    "NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS": "https://miniflux.old.test",
    "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS": "https://news.new.test,https://news.old.test",
    "NEWSFLUX_AI_LITELLM_BASE_URL": "https://litellm.new.test",
}
SECRET = "sk-synthetic-secret"

FAKE_DOCKER = textwrap.dedent(r'''
    #!/usr/bin/env bash
    set -u
    args="$*"
    case "$1" in
      ps) python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$FAKE_STATE"; exit 0 ;;
      image) echo "${FAKE_REVISION:-$APPROVED_SHA}"; exit 0 ;;
      exec)
        shift; vars=()
        while [[ "$1" == -* ]]; do
          if [[ "$1" == -e ]]; then vars+=("$2"); shift 2; else shift; fi
        done
        shift 2 # container, python
        # As in the container: the probe sees what it needs of the service's own environment, the default model included.
        default="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["env"].get("NEWSFLUX_AI_DEFAULT_MODEL_ID", ""))' "$FAKE_STATE")"
        cd "$FAKE_STUBS" && exec env NEWSFLUX_AI_LITELLM_PRIVATE_DOCKER_PEER=npm \
          NEWSFLUX_AI_LITELLM_BASE_URL=https://litellm.old.test NEWSFLUX_AI_DEFAULT_MODEL_ID="$default" "${vars[@]}" "$FAKE_PYTHON" "$@" ;;
      inspect)
        case "$args" in
          *State.Health.Status*) echo healthy ;;
          *Config.Env*) python3 -c 'import json,sys; [print(f"{k}={v}") for k,v in json.load(open(sys.argv[1]))["env"].items()]' "$FAKE_STATE" ;;
          *"{{.Id}}"*) python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$FAKE_STATE" ;;
          *"{{.Image}}"*) echo sha256:summary ;;
          *) exit 1 ;;
        esac
        exit 0 ;;
    esac
    exit 1
''').lstrip()

# The Summary's own rules: unknown host 400, unknown Miniflux address 403, then the missing key 401.
FAKE_CURL = textwrap.dedent('''
    #!/usr/bin/env python3
    import json, os, sys
    args = sys.argv[1:]
    env = json.load(open(os.environ["FAKE_STATE"]))["env"]
    headers = dict(args[i + 1].split(": ", 1) for i, a in enumerate(args) if a == "-H")
    origin, server = headers["Origin"], headers.get("X-NewsFlux-Miniflux-Server")
    assert args[-1] == origin + "/api/ai/v1/models"
    accepted = [env["NEWSFLUX_AI_MINIFLUX_BASE_URL"], *env.get("NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS", "").split(",")]
    if origin == os.environ.get("FAKE_ORIGIN_ELSEWHERE"):
        status, code = 502, "BAD_GATEWAY"
    elif origin not in env["NEWSFLUX_AI_ALLOWED_WEB_ORIGINS"].split(","):
        status, code = 400, "HOST_NOT_AUTHORIZED"
    elif server in accepted and not os.environ.get("FAKE_IGNORES_FORMER") or server == accepted[0]:
        status, code = 401, "UNAUTHENTICATED"
    else:
        status, code = 403, "NOT_AUTHORIZED"
    open(args[args.index("-o") + 1], "w").write(json.dumps({"schema_version": "1", "error": {"code": code}}))
    print(status, end="")
''').lstrip()

FAKE_RELEASE = textwrap.dedent('''
    import json, os, pathlib, sys
    args = sys.argv[1:]
    value = lambda name: args[args.index(name) + 1]
    state_file = pathlib.Path(os.environ["FAKE_STATE"])
    state = json.loads(state_file.read_text())
    if "plan" in args:
        folder = pathlib.Path(value("--release-dir"))
        folder.mkdir(mode=0o700)
        assert value("--candidate-image") == "sha256:summary" and value("--service") == "summary-api"
        assert "miniflux" in args and "miniflux-db" in args
        override = json.loads(pathlib.Path(value("--extra-override")).read_text())
        (folder / "manifest.json").write_text(json.dumps({"previous": state, "override": override}))
        print("PLAN=PASS")
        sys.exit(0)
    manifest = json.loads(pathlib.Path(value("--manifest")).read_text())
    if "promote" in args:
        if os.environ.get("FAKE_LOCK_BUSY"):
            sys.exit(1)
        environment = manifest["override"]["services"]["summary-api"]["environment"]
        state = {"id": state["id"] + "+", "env": {**state["env"], **environment}}
        print("PROMOTE=CANDIDATE")
    else:
        environment = manifest["override"]["services"]["summary-api"]["environment"]
        live = state["env"] == {**manifest["previous"]["env"], **environment}
        if os.environ.get("FAKE_ROLLBACK_BLOCKED") or not live:
            sys.exit(1)
        state = {"id": state["id"] + "-", "env": manifest["previous"]["env"]}
        print("ROLLBACK=PREVIOUS")
    state_file.write_text(json.dumps(state))
''').lstrip()

STUBS = {
    "services/article_intel_summary/catalog.py": f'''
def gateway_getter(base, peer, key):
    assert (peer, key) == ("npm", "{SECRET}")
    def get(path):
        import os
        if base == os.environ.get("FAKE_LITELLM_REFUSES"):
            raise RuntimeError(f"HTTP_403 {{key}}")
        if path == "/model/info":
            if os.environ.get("FAKE_MODEL_INFO_TIMES_OUT"):
                raise TimeoutError
            return MODELS
        assert path == "/v1/models"
        return {{"data": [{{"id": name}} for name in MODELS]}}
    return get

from types import SimpleNamespace as Model
MODELS = {{
    "model": Model(mode="chat", provider_identity="mistral"),
    "embedder": Model(mode="embedding", provider_identity="mistral"),
    "backup": Model(mode="chat", provider_identity="openrouter"),
    "unknown": Model(mode="chat", provider_identity=None),
    "spare": Model(mode="chat", provider_identity="nvidia"),
    **{{f"extra-{{n}}": Model(mode="chat", provider_identity="nvidia") for n in (1, 2, 3)}},
}}

def _parse_model_info(document):
    return document

def discovered_model_id(alias):
    return "gw-00000000000" + "abdef123"[list(MODELS).index(alias)]
''',
    "services/article_intel_summary/cost_authority.py": f'''
def effective_virtual_key(values):
    assert values["NEWSFLUX_AI_LITELLM_PRIVATE_DOCKER_PEER"] == "npm"
    return "{SECRET}"
''',
    "services/content_fallback/http_client.py": '''
import os, socket
from types import SimpleNamespace
socket.getaddrinfo = lambda host, port, type: [(2, 1, 6, "", ("10.0.0.7" if host == "npm" else "10.0.0.9", port))]
class PinnedHTTPClient:
    def get(self, url, **options):
        assert options["max_redirects"] == 0 and "X-Auth-Token" not in options["headers"]
        if url.startswith(os.environ.get("FAKE_LOGIN_PAGE", "none")):
            return SimpleNamespace(status=200, body=b"<html>sign in</html>")
        return SimpleNamespace(status=401, body=b'{"error_message":"Access Unauthorized"}')
''',
}


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


class SummaryAddressesTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        origin = root / "origin"
        tools = origin / "ops/deploy/release-governance"
        tools.mkdir(parents=True)
        (tools / "policy.json").write_text((HERE / "policy.json").read_text())
        (tools / "release.py").write_text(FAKE_RELEASE)
        git("init", "-q", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "add", "-A", cwd=origin)
        git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "source", cwd=origin)
        sha = git("rev-parse", "HEAD", cwd=origin)
        self.release_dir = root / "releases" / f"ai-functional-{sha[:12]}"
        self.release_dir.mkdir(parents=True, mode=0o700)
        git("clone", "-q", str(origin), str(self.release_dir / "source"), cwd=root)
        bindir = root / "bin"
        bindir.mkdir()
        for name, text in (("docker", FAKE_DOCKER), ("curl", FAKE_CURL)):
            (bindir / name).write_text(text)
            (bindir / name).chmod(0o755)
        stubs = root / "stubs"
        for name, text in STUBS.items():
            (stubs / name).parent.mkdir(parents=True, exist_ok=True)
            (stubs / name).write_text(text)
        self.state = root / "state.json"
        self.state.write_text(json.dumps({"id": "container", "env": OLD}))
        self.env = {
            **{key: value for key, value in os.environ.items() if not key.startswith("SUMMARY_SET_")},
            "PATH": f"{bindir}:{os.environ['PATH']}",
            "APPROVED_SHA": sha,
            "NEWSFLUX_RELEASE_ROOT": str(root / "releases"),
            "NEWSFLUX_RELEASE_LOCK": str(root / "release.lock"),
            "FAKE_STATE": str(self.state),
            "FAKE_STUBS": str(stubs),
            "FAKE_PYTHON": sys.executable,
        }

    def op(self, command, **env):
        result = subprocess.run(["bash", str(SCRIPT), command], env={**self.env, **env}, capture_output=True, text=True, timeout=60)
        output = result.stdout + result.stderr
        self.assertNotIn(SECRET, output)
        return result.returncode, output

    def live(self):
        return json.loads(self.state.read_text())["env"]

    def test_preflight_proves_the_new_addresses_and_changes_nothing(self):
        code, out = self.op("preflight-summary-addresses", **MOVE)
        self.assertEqual(code, 0, out)
        for line in ("SUMMARY_TO_MINIFLUX=PASS address=10.0.0.9", "SUMMARY_TO_LITELLM=PASS peer=npm address=10.0.0.7",
                     "ORIGIN_REACHES_SUMMARY=news.new.test", "ORIGIN_REACHES_SUMMARY=news.old.test",
                     "CHANGES=NEWSFLUX_AI_LITELLM_BASE_URL", "SUMMARY_ADDRESSES_PREFLIGHT=PASS"):
            self.assertIn(line, out)
        self.assertEqual(self.live(), OLD)
        self.assertEqual([item.name for item in self.release_dir.iterdir()], ["source"])

    def test_move_repeat_and_move_back(self):
        code, out = self.op("summary-addresses", **MOVE)
        self.assertEqual(code, 0, out)
        self.assertIn("SUMMARY_ADDRESSES=PASS", out)
        self.assertEqual(self.live(), MOVED)

        code, out = self.op("summary-addresses", **MOVE)
        self.assertEqual(code, 0, out)
        self.assertIn("SUMMARY_ADDRESSES=ALREADY_APPLIED", out)
        self.assertNotIn("PROMOTE", out)

        # The end of the transition: only the new origin, no former address, everything else untouched.
        code, out = self.op("summary-addresses", SUMMARY_SET_ALLOWED_WEB_ORIGINS="https://news.new.test",
                            SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS="")
        self.assertEqual(code, 0, out)
        self.assertNotIn("old.test", json.dumps(self.live()))
        self.assertEqual(self.live()["NEWSFLUX_AI_LITELLM_BASE_URL"], "https://litellm.new.test")

        # Undone one change at a time, the most recent first.
        for expected in (MOVED, OLD):
            code, out = self.op("rollback-summary-addresses")
            self.assertEqual(code, 0, out)
            self.assertEqual(self.live(), expected)
        self.assertIn("CODE=NOTHING_TO_ROLL_BACK", self.op("rollback-summary-addresses")[1])

    def test_the_time_limit_and_the_default_model_change_the_same_way(self):
        change = {"SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS": "40", "SUMMARY_SET_DEFAULT_MODEL_ID": "gw-00000000000a"}
        code, out = self.op("summary-addresses", **change)
        self.assertEqual(code, 0, out)
        self.assertIn("SUMMARY_DEFAULT_MODEL=PASS mode=chat", out)
        self.assertEqual(self.live(), {**OLD, "NEWSFLUX_AI_INFERENCE_TIMEOUT_SECONDS": "40",
                                       "NEWSFLUX_AI_DEFAULT_MODEL_ID": "gw-00000000000a"})
        code, out = self.op("rollback-summary-addresses")
        self.assertEqual((code, self.live()), (0, OLD), out)

        for name, value, reason in (
            ("SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS", "4", "INPUT_INVALID"),
            ("SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS", "46", "INPUT_INVALID"),
            ("SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS", "", "INPUT_INVALID"),
            ("SUMMARY_SET_DEFAULT_MODEL_ID", "a/model:free", "INPUT_INVALID"),
            ("SUMMARY_SET_DEFAULT_MODEL_ID", "gw-00000000000c", "NEW_ADDRESS_OR_MODEL_DOES_NOT_ANSWER"),
            ("SUMMARY_SET_DEFAULT_MODEL_ID", "gw-00000000000b", "NEW_ADDRESS_OR_MODEL_DOES_NOT_ANSWER"),
            ("SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID", "b/model:free", "INPUT_INVALID"),
            # A backup without a default model to back up.
            ("SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID", "gw-00000000000d", "NEW_ADDRESS_OR_MODEL_DOES_NOT_ANSWER"),
        ):
            with self.subTest(name=name, value=value):
                code, out = self.op("summary-addresses", **{name: value})
                self.assertIn(f"CODE={reason}", out)
                self.assertEqual((code, self.live()), (1, OLD))

    def test_the_backup_of_the_default_model_is_set_checked_and_removed(self):
        default = {"SUMMARY_SET_DEFAULT_MODEL_ID": "gw-00000000000a"}
        for refused in ("gw-00000000000a", "gw-00000000000b", "gw-00000000000c", "gw-00000000000e"):
            with self.subTest(refused=refused):  # the same model, an embedder, not listed, provider unknown
                code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID=refused, **default)
                self.assertIn("SUMMARY_FALLBACK_MODEL=FAIL", out)
                self.assertEqual((code, self.live()), (1, OLD))

        code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID="gw-00000000000d", **default)
        self.assertEqual(code, 0, out)
        self.assertIn("SUMMARY_FALLBACK_MODEL=PASS mode=chat providers=known", out)
        expected = {**OLD, "NEWSFLUX_AI_DEFAULT_MODEL_ID": "gw-00000000000a",
                    "NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID": "gw-00000000000d"}
        self.assertEqual(self.live(), expected)

        # A new default that the running backup cannot back up is refused until the backup is named too.
        code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_MODEL_ID="gw-00000000000d")
        self.assertIn("SUMMARY_FALLBACK_MODEL=FAIL", out)
        self.assertEqual((code, self.live()), (1, expected))

        code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID="")
        self.assertEqual(code, 0, out)
        self.assertEqual(self.live(), {**expected, "NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID": ""})

    def test_more_than_one_backup_is_checked_one_by_one(self):
        default = {"SUMMARY_SET_DEFAULT_MODEL_ID": "gw-00000000000a"}
        good, spare = "gw-00000000000d", "gw-00000000000f"
        for refused, reason in (
            # One that cannot back up refuses the whole list, wherever it stands: the default, an embedder, not
            # listed, provider unknown.
            *((f"{good},gw-00000000000{end}", f"SUMMARY_FALLBACK_MODEL_REFUSED=gw-00000000000{end}\n") for end in "abce"),
            (f"gw-00000000000c,{good}", "SUMMARY_FALLBACK_MODEL_REFUSED=gw-00000000000c\n"),
            (f"{good},{good}", "CODE=INPUT_INVALID"),
            (f"{good},", "CODE=INPUT_INVALID"),
            (f"{good}, {spare}", "CODE=INPUT_INVALID"),
            (",".join(f"gw-00000000000{end}" for end in "df1234"), "CODE=INPUT_INVALID"),
        ):
            with self.subTest(refused=refused):
                code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID=refused, **default)
                self.assertIn(reason, out)
                self.assertEqual((code, self.live()), (1, OLD))

        code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID=f"{good},{spare}", **default)
        self.assertEqual(code, 0, out)
        self.assertIn("SUMMARY_FALLBACK_MODEL=PASS mode=chat providers=known models=2", out)
        self.assertEqual(self.live()["NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID"], f"{good},{spare}")

        # Only the backups change: they are checked against the default already running.
        five = ",".join(f"gw-00000000000{end}" for end in "df123")
        code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID=five)
        self.assertEqual((code, self.live()["NEWSFLUX_AI_DEFAULT_FALLBACK_MODEL_ID"]), (0, five), out)

        # The running list is also checked when only the default changes.
        code, out = self.op("summary-addresses", SUMMARY_SET_DEFAULT_MODEL_ID=spare)
        self.assertIn(f"SUMMARY_FALLBACK_MODEL_REFUSED={spare}\nSUMMARY_FALLBACK_MODEL=FAIL", out)
        self.assertEqual(code, 1)

    def test_a_refusal_tells_the_backup_from_the_default_and_from_a_silent_gateway(self):
        backup = {"SUMMARY_SET_DEFAULT_FALLBACK_MODEL_ID": "gw-00000000000d"}
        for running, named in ((None, "NONE"), ("gw-00000000000c", "gw-00000000000c"), ("gw-00000000000e", "gw-00000000000e")):
            env = {**OLD, "NEWSFLUX_AI_DEFAULT_MODEL_ID": running} if running else OLD
            self.state.write_text(json.dumps({"id": "container", "env": env}))
            with self.subTest(running=running):
                code, out = self.op("preflight-summary-addresses", **backup)
                self.assertEqual(code, 1, out)
                self.assertIn(f"SUMMARY_DEFAULT_MODEL_REFUSED={named}\nSUMMARY_FALLBACK_MODEL=FAIL", out)
                self.assertNotIn("SUMMARY_FALLBACK_MODEL_REFUSED", out)
        with self.subTest("the gateway does not answer"):
            code, out = self.op("preflight-summary-addresses", SUMMARY_SET_DEFAULT_MODEL_ID="gw-00000000000a",
                                FAKE_MODEL_INFO_TIMES_OUT="1", **backup)
            self.assertEqual(code, 1, out)
            self.assertIn("SUMMARY_FALLBACK_MODEL=FAIL TimeoutError", out)
            self.assertNotIn("REFUSED", out)

    def test_a_limit_that_would_switch_off_the_free_legacy_model_is_refused(self):
        for authority, value, expected in (("", "26", 1), ("", "25", 0), ("litellm_key", "40", 0)):
            env = {**OLD, "NEWSFLUX_AI_LITELLM_MODEL_CHOICE": "s5-free", "NEWSFLUX_AI_MODEL_AUTHORITY": authority}
            self.state.write_text(json.dumps({"id": "container", "env": env}))
            with self.subTest(authority=authority, value=value):
                code, out = self.op("preflight-summary-addresses", SUMMARY_SET_INFERENCE_TIMEOUT_SECONDS=value)
                self.assertEqual(code, expected, out)
                self.assertEqual("CODE=S5_FREE_ACCEPTS_AT_MOST_25_SECONDS" in out, expected == 1, out)

    def test_a_failed_recheck_restores_the_previous_addresses(self):
        code, out = self.op("summary-addresses", FAKE_IGNORES_FORMER="1", **MOVE)
        self.assertEqual(code, 1, out)
        self.assertIn("ROLLBACK=PREVIOUS", out)
        self.assertIn("CODE=LIVE_RECHECK_FAILED_ROLLED_BACK", out)
        self.assertEqual(self.live(), OLD)
        self.assertIn("CODE=NOTHING_TO_ROLL_BACK", self.op("rollback-summary-addresses")[1])

    def test_an_interrupted_change_can_still_be_undone(self):
        code, out = self.op("summary-addresses", FAKE_IGNORES_FORMER="1", FAKE_ROLLBACK_BLOCKED="1", **MOVE)
        self.assertEqual(code, 1, out)
        self.assertEqual(self.live(), MOVED)
        code, out = self.op("rollback-summary-addresses")
        self.assertEqual(code, 0, out)
        self.assertEqual(self.live(), OLD)

    def test_a_blocked_attempt_never_becomes_the_change_to_undo(self):
        other = {"SUMMARY_SET_ALLOWED_WEB_ORIGINS": MOVE["SUMMARY_SET_ALLOWED_WEB_ORIGINS"]}
        for change in (MOVE, other):
            code, out = self.op("summary-addresses", FAKE_LOCK_BUSY="1", **change)
            self.assertIn("CODE=PROMOTE_FAILED", out)
            self.assertEqual((code, self.live()), (1, OLD))
        self.assertIn("CODE=NOTHING_TO_ROLL_BACK", self.op("rollback-summary-addresses")[1])
        code, out = self.op("summary-addresses", FAKE_IGNORES_FORMER="1", **MOVE)
        self.assertIn("CODE=LIVE_RECHECK_FAILED_ROLLED_BACK", out)
        self.assertEqual(self.live(), OLD)

    def test_a_trailing_slash_in_the_live_address_is_the_same_address(self):
        slash = {**OLD, "NEWSFLUX_AI_MINIFLUX_BASE_URL": "https://miniflux.old.test/"}
        self.state.write_text(json.dumps({"id": "container", "env": slash}))
        code, out = self.op("preflight-summary-addresses", SUMMARY_SET_LITELLM_BASE_URL="https://litellm.new.test")
        self.assertEqual(code, 0, out)

    def test_blockers_change_nothing(self):
        cases = (
            ({"FAKE_LOGIN_PAGE": "https://miniflux.new.test"}, "NEW_ADDRESS_OR_MODEL_DOES_NOT_ANSWER"),
            ({"FAKE_LITELLM_REFUSES": "https://litellm.new.test"}, "NEW_ADDRESS_OR_MODEL_DOES_NOT_ANSWER"),
            ({"FAKE_ORIGIN_ELSEWHERE": "https://news.new.test"}, "ORIGIN_DOES_NOT_REACH_SUMMARY"),
            ({"FAKE_REVISION": "0" * 40}, "SUMMARY_NOT_ON_APPROVED_SHA"),
            ({"SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS": ""}, "ADDRESS_IN_USE_MISSING_FROM_FORMER_LIST"),
            ({"SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS": "https://other.old.test"}, "ADDRESS_IN_USE_MISSING_FROM_FORMER_LIST"),
            ({"SUMMARY_SET_MINIFLUX_BASE_URL": "http://miniflux.new.test"}, "INPUT_INVALID"),
            ({"SUMMARY_SET_MINIFLUX_BASE_URL": ""}, "INPUT_INVALID"),
            ({"SUMMARY_SET_ALLOWED_WEB_ORIGINS": ""}, "INPUT_INVALID"),
            ({"SUMMARY_SET_ALLOWED_WEB_ORIGINS": "https://news.new.test, https://news.old.test"}, "INPUT_INVALID"),
            ({"SUMMARY_SET_LITELLM_BASE_URL": 'https://litellm.new.test"}'}, "INPUT_INVALID"),
        )
        for change, reason in cases:
            with self.subTest(change=change):
                code, out = self.op("summary-addresses", **{**MOVE, **change})
                self.assertEqual(code, 1, out)
                self.assertIn(f"CODE={reason}", out)
                self.assertEqual(self.live(), OLD)
        code, out = self.op("summary-addresses")
        self.assertIn("CODE=INPUT_INVALID", out)
        self.assertEqual(self.op("rollback-summary-addresses")[0], 1)


if __name__ == "__main__":
    unittest.main()
