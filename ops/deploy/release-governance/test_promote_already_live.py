"""A promote call that changed nothing must never undo a release that is live.

Seen in production: a Reader release was live and healthy; another release then replaced a protected
service (the Summary), as it may. Promoting the same Reader release again found the protected service
different from the manifest, before any change, and the tool rolled the live Reader back to the
previous image. Unit level (no Docker): the checks before the change fail with the candidate live.
"""
from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import release

CANDIDATE = "sha256:" + "c" * 64
PREVIOUS = "sha256:" + "a" * 64
RECORDED = {"container_id": "summary-1", "image_id": "sha256:" + "1" * 64, "config_hash": "h1"}
REPLACED = {"container_id": "summary-2", "image_id": "sha256:" + "2" * 64, "config_hash": "h2"}


class FakeDocker:
    """The released service's image, and the protected service's identity at each look."""

    def __init__(self, image: str, protected: list[dict]) -> None:
        self.image = image
        self.protected = protected

    def service_container(self, project, service):
        return release.ContainerIdentity(
            container_id=f"reader-{self.image[7:9]}", name="newsflux", project=project, service=service,
            image_id=self.image, config_hash="x", config_files=("/c/1.yaml",), working_dir="/c",
            env_files=(), networks=("n",), mounts=(), published_ports=0, health="healthy", running=True,
        )

    def container_by_name(self, name):
        fingerprint = self.protected.pop(0) if len(self.protected) > 1 else self.protected[0]
        return mock.Mock(protected_fingerprint=lambda: fingerprint)

    def run(self, args):
        if args[:1] == ["inspect"]:
            return '[{"State": {"Status": "running", "ExitCode": 0, "OOMKilled": false}, "RestartCount": 0}]'
        return ""


class PromoteAlreadyLiveTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.manifest = {
            "project": "newsflux", "service": "newsflux", "candidate_image": CANDIDATE,
            "previous_image": PREVIOUS, "release_dir": self.tmp.name, "manifest_sha256": "m",
            "compose_files": [{"path": "/c/1.yaml"}], "base_resolves_to_previous": True,
            "protected": {"newsflux-summary-api-1": RECORDED},
        }
        self.applied: list[str] = []
        self.configuration = mock.Mock()

        def apply(docker, _manifest, _identity, target, _timeout):
            self.applied.append(target)
            docker.image = CANDIDATE if target == "CANDIDATE" else PREVIOUS

        patches = [
            mock.patch.object(release, "verify_manifest", lambda *_a: None),
            mock.patch.object(release, "_state", lambda _m, identity: "CANDIDATE" if identity.image_id == CANDIDATE else "PREVIOUS"),
            mock.patch.object(release, "_check_configuration", self.configuration),
            mock.patch.object(release, "_check_shape", lambda *_a, **_k: None),
            mock.patch.object(release, "_apply", side_effect=apply),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def promote(self, docker):
        with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(release.GateError) as raised:
                release.promote(docker, self.manifest, set(), lock=str(Path(self.tmp.name) / "lock"))
        return raised.exception.code

    def journal(self) -> list[str]:
        lines = (Path(self.tmp.name) / "journal.jsonl").read_text().splitlines()
        return [json.loads(line)["event"] for line in lines]

    def test_a_protected_service_replaced_since_the_plan_blocks_and_keeps_the_live_release(self) -> None:
        docker = FakeDocker(CANDIDATE, [REPLACED])
        code = self.promote(docker)
        self.assertEqual(code, "PROTECTED_SERVICE_DRIFT")
        self.assertEqual(self.applied, [])
        self.assertEqual(docker.image, CANDIDATE)
        self.assertEqual(self.journal(), ["promote_started", "promote_blocked"])

    def test_changed_configuration_blocks_and_keeps_the_live_release(self) -> None:
        self.configuration.side_effect = release.GateError("CONFIGURATION_DRIFT")
        docker = FakeDocker(CANDIDATE, [RECORDED])
        code = self.promote(docker)
        self.assertEqual(code, "CONFIGURATION_DRIFT")
        self.assertEqual(self.applied, [])
        self.assertEqual(docker.image, CANDIDATE)
        self.assertEqual(self.journal(), ["promote_started", "promote_blocked"])

    def test_a_protected_service_replaced_during_the_change_is_still_rolled_back(self) -> None:
        # Same before the change, different right after it, same again once rolled back.
        docker = FakeDocker(PREVIOUS, [RECORDED, REPLACED, RECORDED])
        code = self.promote(docker)
        self.assertEqual(code, "PROMOTION_FAILED_ROLLED_BACK:PROTECTED_SERVICE_DRIFT")
        self.assertEqual(self.applied, ["CANDIDATE", "PREVIOUS"])
        self.assertEqual(docker.image, PREVIOUS)

    def test_the_same_release_promoted_again_with_nothing_changed_is_already_applied(self) -> None:
        docker = FakeDocker(CANDIDATE, [RECORDED])
        with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
            result = release.promote(docker, self.manifest, set(), lock=str(Path(self.tmp.name) / "lock"))
        self.assertEqual(result, "ALREADY_APPLIED")
        self.assertEqual(self.applied, [])


if __name__ == "__main__":
    unittest.main()
