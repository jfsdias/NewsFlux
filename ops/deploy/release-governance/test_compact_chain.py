"""Compose override chain compaction (candidate sequence only).

Every release appends one `candidate.override.json`; the live label list used to grow forever. plan now drops the
old release-owned overrides that the appended candidate override fully supersedes, but only the CANDIDATE
sequence: `compose_files` (PREVIOUS / rollback) stays the full current list, and manifests written before this
change have no `candidate_base` and behave exactly as before. No Docker is needed: a fake client simulates the
Compose merge for the one released service.
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import release

PREVIOUS = "sha256:" + "a" * 64
CANDIDATE = "sha256:" + "c" * 64
SECOND = "sha256:" + "d" * 64
SHA = "b" * 40
SERVICE = "summary-api"
POLICY = {("newsflux", SERVICE)}


def old_override(image: str = PREVIOUS, service: str = SERVICE) -> dict:
    return {"services": {service: {"image": image, "pull_policy": "never"}}}


class FakeDocker:
    """Just enough of release.Docker; `service_section` merges the JSON files for the service (YAML is ignored,
    which is fine because the tests keep YAML files identical on both sides of every comparison)."""

    def __init__(self, files: list[str], image: str = PREVIOUS) -> None:
        self.config_files = tuple(files)
        self.image = image
        self.sections: list[list[str]] = []
        self.proof_seen: list[bool] = []
        self.force_section: dict | None = None
        self.up_calls: list[list[str]] = []

    def identity(self) -> release.ContainerIdentity:
        return release.ContainerIdentity(
            container_id="c" * 64, name="newsflux-summary-api-1", project="newsflux", service=SERVICE,
            image_id=self.image, config_hash="h", config_files=self.config_files, working_dir="/w", env_files=(),
            networks=("n",), mounts=(), published_ports=0, health="healthy", running=True,
        )

    def service_container(self, project, service):
        return self.identity()

    def container_by_name(self, name):
        # A stable protected peer: its fingerprint must not change with the released service.
        return release.ContainerIdentity(
            container_id="p" * 64, name=name, project="newsflux", service="miniflux", image_id=PREVIOUS, config_hash="p",
            config_files=(), working_dir="/w", env_files=(), networks=(), mounts=(), published_ports=0, health=None, running=True,
        )

    def image_labels(self, image_id):
        return {"org.opencontainers.image.revision": SHA}

    def exec_probe(self, container_id, argv):
        return True

    def resolved_service_image(self, identity, files, service):
        merged = self.merge(files)
        return merged.get("image")

    @staticmethod
    def merge(files):
        merged: dict = {}
        for item in files:
            try:
                document = json.loads(Path(item).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            merged.update(document.get("services", {}).get(SERVICE, {}))
        return merged

    def service_section(self, identity, files, service):
        self.sections.append(list(files))
        self.proof_seen.append(Path(files[-1]).is_file())
        return self.force_section if self.force_section is not None else self.merge(files)

    def compose_up(self, identity, files, service):
        self.up_calls.append(list(files))
        self.config_files = tuple(files)
        self.image = self.merge(files)["image"]


class Workspace(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.release_dir = self.dir / "releases" / "r2"

    def write(self, name: str, content) -> str:
        path = self.dir / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")
        return str(path)

    def chain(self) -> list[str]:
        """compose.yaml, a YAML layer, two old release overrides, a placeholder and a D1-like policy file."""
        return [
            self.write("stack/compose.yaml", "services:\n  summary-api:\n    image: x\n"),
            self.write("stack/layer.yaml", "services:\n  summary-api:\n    environment:\n      A: '1'\n"),
            self.write("releases/r0/candidate.override.json", old_override("sha256:" + "1" * 64)),
            self.write("releases/r1/candidate.override.json", old_override()),
            self.write("restored/candidate.override.json", {"x-newsflux-reconstructed": "operator", "services": {SERVICE: {"pull_policy": "never"}}}),
            self.write("d1/d1-enable.policy.json", {"services": {SERVICE: {"environment": {"D1": "on"}}}}),
        ]

    def plan(self, docker: FakeDocker, **kwargs) -> dict:
        return release.build_manifest(
            docker, project="newsflux", service=SERVICE, candidate_image=kwargs.pop("image", CANDIDATE), approved_sha=SHA,
            protected=["miniflux"], policy=POLICY, release_dir=self.release_dir, ready_probe=None, **kwargs,
        )


class DroppableRuleTests(Workspace):
    def check(self, content, expected: bool, service: str = SERVICE) -> None:
        path = self.write("f.json", content)
        self.assertIs(release.droppable_override(path, service), expected, content)

    def test_candidate_override_document_is_droppable(self):
        self.check(old_override(), True)

    def test_placeholder_with_x_key_is_droppable(self):
        self.check({"x-newsflux-reconstructed": "operator", "services": {SERVICE: {"pull_policy": "never"}}}, True)

    def test_service_with_only_image_is_droppable(self):
        self.check({"services": {SERVICE: {"image": PREVIOUS}}}, True)

    def test_d1_policy_touching_environment_is_kept(self):
        self.check({"services": {SERVICE: {"environment": {"D1": "on"}}}}, False)
        self.check({"services": {SERVICE: {"image": PREVIOUS, "volumes": ["/a:/b:ro"]}}}, False)
        self.check({"services": {SERVICE: {"networks": ["n"]}}}, False)

    def test_other_service_or_extra_service_is_kept(self):
        self.check(old_override(service="reader"), False)
        document = old_override()
        document["services"]["reader"] = {"image": PREVIOUS}
        self.check(document, False)

    def test_other_top_level_keys_are_kept(self):
        document = old_override()
        document["networks"] = {"n": {}}
        self.check(document, False)
        self.check({"x-only": 1}, False)                      # no services at all

    def test_pull_policy_other_than_never_is_kept(self):
        self.check({"services": {SERVICE: {"image": PREVIOUS, "pull_policy": "always"}}}, False)

    def test_yaml_unparsable_missing_and_non_object_are_kept(self):
        self.assertFalse(release.droppable_override(self.write("a.yaml", "services:\n  summary-api:\n    image: x\n"), SERVICE))
        self.assertFalse(release.droppable_override(self.write("b.json", "{not json"), SERVICE))
        self.assertFalse(release.droppable_override(self.write("c.json", "[1]"), SERVICE))
        self.assertFalse(release.droppable_override(str(self.dir / "missing.json"), SERVICE))

    def test_symlink_is_kept(self):
        target = self.write("t.json", old_override())
        link = self.dir / "link.json"
        link.symlink_to(target)
        self.assertFalse(release.droppable_override(str(link), SERVICE))

    def test_first_file_is_never_dropped(self):
        first = self.write("first.json", old_override())
        second = self.write("second.json", old_override())
        self.assertEqual(release.compact_base([first, second], SERVICE), [first])

    def test_compact_base_preserves_order_of_kept_files(self):
        files = self.chain()
        self.assertEqual(release.compact_base(files, SERVICE), [files[0], files[1], files[5]])


class PlanCompactionTests(Workspace):
    def test_plan_compacts_candidate_only_and_keeps_full_compose_files(self):
        files = self.chain()
        manifest = self.plan(FakeDocker(files))
        self.assertEqual([item["path"] for item in manifest["compose_files"]], files)
        self.assertTrue(all(len(item["sha256"]) == 64 for item in manifest["compose_files"]))
        self.assertEqual(manifest["candidate_base"], [files[0], files[1], files[5]])
        self.assertEqual(release._candidate_files(manifest), [files[0], files[1], files[5], str(self.release_dir / "candidate.override.json")])
        self.assertEqual(release._base(manifest), files)
        self.assertTrue(manifest["base_resolves_to_previous"])
        release.verify_manifest(manifest, POLICY)

    def test_runtime_proof_compares_with_candidate_override_and_cleans_up(self):
        files = self.chain()
        docker = FakeDocker(files)
        self.plan(docker, extra_overrides=[self.write("extra.json", {"services": {SERVICE: {"environment": {"E": "1"}}}})])
        self.assertEqual(len(docker.sections), 2)
        self.assertEqual(docker.proof_seen, [True, True])                      # proof input existed during the comparison
        full, reduced = docker.sections
        self.assertEqual(full[:len(files)], files)
        self.assertEqual(full[-2], str(self.dir / "extra.json"))              # extras stay between base and candidate
        self.assertEqual(reduced[-2], str(self.dir / "extra.json"))
        self.assertLess(len(reduced), len(full))
        self.assertEqual(sorted(p.name for p in self.release_dir.iterdir()), [])  # temp proof file removed

    def test_proof_mismatch_falls_back_to_full_base(self):
        files = self.chain()
        docker = FakeDocker(files)
        outputs = iter([{"image": CANDIDATE, "x": 1}, {"image": CANDIDATE, "x": 2}])
        docker.service_section = lambda identity, fs, service: next(outputs)
        manifest = self.plan(docker)
        self.assertEqual(manifest["candidate_base"], files)
        self.assertEqual(release._candidate_files(manifest)[:-1], files)

    def test_unreadable_config_falls_back_to_full_base(self):
        files = self.chain()
        docker = FakeDocker(files)
        docker.service_section = lambda identity, fs, service: None
        self.assertEqual(self.plan(docker)["candidate_base"], files)

    def test_no_droppable_files_means_no_proof_and_full_base(self):
        files = [self.chain()[0], self.chain()[1], self.chain()[5]]
        docker = FakeDocker(files)
        manifest = self.plan(docker)
        self.assertEqual((manifest["candidate_base"], docker.sections), (files, []))

    def test_no_compact_option_keeps_full_base(self):
        files = self.chain()
        docker = FakeDocker(files)
        manifest = self.plan(docker, compact=False)
        self.assertEqual((manifest["candidate_base"], docker.sections), (files, []))

    def test_cli_reports_dropped_count_only(self):
        files = self.chain()
        docker = FakeDocker(files)
        policy = self.write("policy.json", {"version": "newsflux-release-policy-v1", "allowed": [{"project": "newsflux", "service": SERVICE}]})
        base = ["--policy", policy, "--lock", str(self.dir / "l.lock"), "plan", "--project", "newsflux", "--service", SERVICE,
                "--candidate-image", CANDIDATE, "--approved-sha", SHA, "--protected", "miniflux"]
        for flag, expected in (([], "COMPACTED=3/6"), (["--no-compact"], "COMPACTED=0/6")):
            release_dir = self.dir / f"rel{len(flag)}"
            out = io.StringIO()
            with mock.patch.object(release, "Docker", lambda: docker), contextlib.redirect_stdout(out):
                self.assertEqual(release.main([*base, "--release-dir", str(release_dir), *flag]), 0)
            self.assertIn(expected, out.getvalue())
            self.assertNotIn("candidate.override", out.getvalue().replace(str(release_dir), ""))
            journal = (release_dir / "journal.jsonl").read_text(encoding="utf-8")
            self.assertIn("plan_created", journal)
            self.assertIn(f'"compacted_total": 6', journal)


class ManifestCompatibilityTests(Workspace):
    def test_manifest_without_candidate_base_behaves_as_before(self):
        files = self.chain()
        manifest = self.plan(FakeDocker(files))
        legacy = {key: value for key, value in manifest.items() if key != "candidate_base"}
        legacy["manifest_sha256"] = release._manifest_digest(legacy)
        release.verify_manifest(legacy, POLICY)
        self.assertEqual(release._candidate_files(legacy), files + [str(self.release_dir / "candidate.override.json")])
        identity = FakeDocker(files + [str(self.release_dir / "candidate.override.json")], CANDIDATE).identity()
        self.assertEqual(release._state(legacy, identity), "CANDIDATE")

    def test_invalid_candidate_base_is_rejected(self):
        files = self.chain()
        manifest = self.plan(FakeDocker(files))
        for bad in ([files[1], files[0]], [files[1]], [files[0], "/not/in/base"], [files[0], files[5], files[1]], "x", [files[0], files[1], files[1]]):
            broken = copy.deepcopy(manifest)
            broken["candidate_base"] = bad
            broken["manifest_sha256"] = release._manifest_digest(broken)
            with self.assertRaises(release.GateError, msg=bad) as raised:
                release.verify_manifest(broken, POLICY)
            self.assertEqual(raised.exception.code, "MANIFEST_INVALID")

    def test_tampering_with_candidate_base_is_detected(self):
        manifest = self.plan(FakeDocker(self.chain()))
        manifest["candidate_base"] = [manifest["candidate_base"][0]]
        with self.assertRaises(release.GateError) as raised:
            release.verify_manifest(manifest, POLICY)
        self.assertEqual(raised.exception.code, "MANIFEST_TAMPERED")


class StateAndRollbackTests(Workspace):
    def test_state_recognises_compacted_candidate_and_full_previous(self):
        files = self.chain()
        manifest = self.plan(FakeDocker(files))
        candidate_override = str(self.release_dir / "candidate.override.json")
        compacted = manifest["candidate_base"] + [candidate_override]
        self.assertEqual(release._state(manifest, FakeDocker(compacted, CANDIDATE).identity()), "CANDIDATE")
        self.assertEqual(release._state(manifest, FakeDocker(files, PREVIOUS).identity()), "PREVIOUS")
        # The un-compacted sequence is not what this manifest would have applied.
        self.assertEqual(release._state(manifest, FakeDocker(files + [candidate_override], CANDIDATE).identity()), "FOREIGN")
        self.assertEqual(release._state(manifest, FakeDocker(compacted, PREVIOUS).identity()), "FOREIGN")

    def test_promote_shrinks_chain_and_rollback_restores_full_previous_sequence(self):
        files = self.chain()
        docker = FakeDocker(files)
        manifest = self.plan(docker)
        lock = str(self.dir / "r.lock")
        with mock.patch.object(release, "_wait_ready", lambda d, m, image, timeout: d.service_container("newsflux", SERVICE)):
            self.assertEqual(release.promote(docker, manifest, POLICY, lock=lock), "APPLIED")
            self.assertEqual(list(docker.config_files), manifest["candidate_base"] + [str(self.release_dir / "candidate.override.json")])
            self.assertEqual(docker.image, CANDIDATE)
            self.assertEqual(release.promote(docker, manifest, POLICY, lock=lock), "ALREADY_APPLIED")
            self.assertEqual(release.rollback(docker, manifest, POLICY, lock=lock), "APPLIED")
        self.assertEqual(list(docker.config_files), files)                      # the full previous sequence, not the compacted one
        self.assertEqual(docker.image, PREVIOUS)
        self.assertEqual(release.rollback(docker, manifest, POLICY, lock=lock), "ALREADY_APPLIED")

    def test_promoting_a_superseded_release_changes_nothing(self):
        """A configuration-only release (same image, one more file) went live after this one."""
        docker = FakeDocker(self.chain())
        manifest = self.plan(docker)
        lock = str(self.dir / "r.lock")
        with mock.patch.object(release, "_wait_ready", lambda d, m, image, timeout: d.service_container("newsflux", SERVICE)):
            release.promote(docker, manifest, POLICY, lock=lock)
            live = docker.config_files = (*docker.config_files, str(self.dir / "later.json"))
            applied = len(docker.up_calls)
            with self.assertRaises(release.GateError) as raised:
                release.promote(docker, manifest, POLICY, lock=lock)
        self.assertEqual(raised.exception.code, "LIVE_STATE_DOES_NOT_MATCH_RELEASE")
        self.assertEqual((docker.config_files, docker.image, len(docker.up_calls)), (live, CANDIDATE, applied))
        journal = [json.loads(line)["event"] for line in (self.release_dir / "journal.jsonl").read_text().splitlines()]
        self.assertEqual(journal[-1], "promote_blocked")

    def test_second_promotion_does_not_grow_the_chain(self):
        files = self.chain()
        docker = FakeDocker(files)
        first = self.plan(docker)
        lock = str(self.dir / "r.lock")
        with mock.patch.object(release, "_wait_ready", lambda d, m, image, timeout: d.service_container("newsflux", SERVICE)):
            release.promote(docker, first, POLICY, lock=lock)
            after_first = list(docker.config_files)
            self.release_dir = self.dir / "releases" / "r3"
            second = self.plan(docker, image=SECOND)
            self.assertEqual(second["candidate_base"], after_first[:-1])              # r2's override dropped again
            release.promote(docker, second, POLICY, lock=lock)
        self.assertEqual(len(docker.config_files), len(after_first))               # constant, not +1
        self.assertEqual(docker.config_files[-1], str(self.release_dir / "candidate.override.json"))
        # Rolling the second release back returns to the exact sequence it started from (full previous list).
        with mock.patch.object(release, "_wait_ready", lambda d, m, image, timeout: d.service_container("newsflux", SERVICE)):
            release.rollback(docker, second, POLICY, lock=lock)
        self.assertEqual(list(docker.config_files), after_first)
        self.assertEqual(docker.image, CANDIDATE)

    def test_configuration_check_still_hashes_dropped_files(self):
        files = self.chain()
        manifest = self.plan(FakeDocker(files))
        compacted = manifest["candidate_base"] + [str(self.release_dir / "candidate.override.json")]
        release._write_override(manifest, compacted[-1], CANDIDATE)
        identity = FakeDocker(compacted, CANDIDATE).identity()
        release._check_configuration(manifest, identity)
        Path(files[2]).write_text("{}", encoding="utf-8")                           # a dropped file changes: still drift
        with self.assertRaises(release.GateError) as raised:
            release._check_configuration(manifest, identity)
        self.assertEqual(raised.exception.code, "CONFIGURATION_DRIFT")


if __name__ == "__main__":
    unittest.main()
