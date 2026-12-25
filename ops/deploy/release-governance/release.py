#!/usr/bin/env python3
"""Governed, service-scoped Docker Compose release tool.

Subcommands (all print only gate names, identifiers and hashes; never environment
values, secrets or file contents):

  inspect   read-only evidence for one Compose project
  plan      build a durable release manifest for an exact candidate image
  promote   verify the manifest against live state, then recreate only the
            selected service with the exact candidate image ID
  rollback  restore the manifest's previous image when, and only when, the live
            state still corresponds to that release
  candidate-run  run one read-only command in a one-off container of the
            manifest's TARGET configuration (`compose run --rm --no-deps -T`),
            before promotion; the running service is not touched (D1-R7-02)

Safety properties:
  * a closed policy decides which (project, service) pairs may ever be touched;
    Miniflux, its database and NPM are always forbidden;
  * Compose files are taken from the running container's own labels, in order,
    and must hash to the manifest values (configuration drift blocks);
  * the candidate image is an immutable image ID whose OCI revision label must
    equal the approved commit SHA;
  * protected containers must keep their exact container ID, image and config
    hash before and after the operation;
  * a host-wide exclusive lock (flock) serializes release operations;
  * only `docker compose up -d --no-deps --no-build --pull never <service>` is
    ever executed to change the service, with a release-owned override that
    pins the image ID; candidate-run adds `compose run --rm --no-deps -T`;
  * an override may add networks and read-only bind mounts only when declared
    (--network-added / --mount-added), so the shape check stays exact;
  * a failed promotion is rolled back automatically; rollback is idempotent and
    refuses when the live state is neither the candidate nor the previous image.
"""
from __future__ import annotations

import argparse
import contextlib
import fcntl
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Sequence

MANIFEST_VERSION = "newsflux-release-manifest-v1"
IMAGE_ID_RE = re.compile(r"^sha256:[a-f0-9]{64}$")
SHA_RE = re.compile(r"^[a-f0-9]{40}$")
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]{0,62}$")
REVISION_LABELS = ("org.opencontainers.image.revision", "org.newsflux.source-revision")
ALWAYS_FORBIDDEN_SERVICES = frozenset({"miniflux", "miniflux-db", "db", "postgres", "npm", "nginx-proxy-manager", "app"})
ALWAYS_FORBIDDEN_PROJECTS = frozenset({"miniflux", "npm", "npm-proxyyml"})
DEFAULT_LOCK = "/run/lock/newsflux-release.lock"
DEFAULT_POLICY = Path(__file__).with_name("policy.json")


class GateError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code
        # Set by _transition when the gate refused before the service was touched.
        self.before_change = False


def require(condition: object, code: str) -> None:
    if not condition:
        raise GateError(code)


Runner = Callable[[Sequence[str]], str]


def run_docker(args: Sequence[str]) -> str:
    """Run a docker CLI command; output stays in memory and is never echoed."""
    completed = subprocess.run(
        ["docker", *args], check=False, capture_output=True, text=True, timeout=300
    )
    if completed.returncode != 0:
        raise GateError("DOCKER_COMMAND_FAILED")
    return completed.stdout


def sha256_file(path: Path) -> str:
    require(path.is_absolute() and path.is_file() and not path.is_symlink(), "COMPOSE_FILE_INVALID")
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_policy(path: Path) -> set[tuple[str, str]]:
    document = json.loads(path.read_text(encoding="utf-8"))
    require(document.get("version") == "newsflux-release-policy-v1", "POLICY_INVALID")
    allowed = set()
    for item in document["allowed"]:
        project, service = item["project"], item["service"]
        require(NAME_RE.fullmatch(project) and NAME_RE.fullmatch(service), "POLICY_INVALID")
        require(service not in ALWAYS_FORBIDDEN_SERVICES and project not in ALWAYS_FORBIDDEN_PROJECTS, "POLICY_FORBIDDEN_TARGET")
        allowed.add((project, service))
    return allowed


@dataclass(frozen=True)
class ContainerIdentity:
    container_id: str
    name: str
    project: str
    service: str
    image_id: str
    config_hash: str
    config_files: tuple[str, ...]
    working_dir: str
    env_files: tuple[str, ...]
    networks: tuple[str, ...]
    mounts: tuple[tuple[str, str, str, bool], ...]
    published_ports: int
    health: str | None
    running: bool

    def protected_fingerprint(self) -> dict[str, str]:
        return {"container_id": self.container_id, "image_id": self.image_id, "config_hash": self.config_hash}


def _parse_container(document: dict) -> ContainerIdentity:
    labels = document.get("Config", {}).get("Labels") or {}
    files = tuple(item for item in labels.get("com.docker.compose.project.config_files", "").split(",") if item)
    env_files = tuple(item for item in labels.get("com.docker.compose.project.environment_file", "").split(",") if item)
    mounts = tuple(
        sorted(
            (
                str(mount.get("Type", "")),
                str(mount.get("Name") or mount.get("Source") or ""),
                str(mount.get("Destination", "")),
                bool(mount.get("RW", False)),
            )
            for mount in document.get("Mounts") or []
        )
    )
    ports = document.get("HostConfig", {}).get("PortBindings") or {}
    state = document.get("State", {})
    health = (state.get("Health") or {}).get("Status")
    return ContainerIdentity(
        container_id=document["Id"],
        name=document.get("Name", "").lstrip("/"),
        project=labels.get("com.docker.compose.project", ""),
        service=labels.get("com.docker.compose.service", ""),
        image_id=document["Image"],
        config_hash=labels.get("com.docker.compose.config-hash", ""),
        config_files=files,
        working_dir=labels.get("com.docker.compose.project.working_dir", ""),
        env_files=env_files,
        networks=tuple(sorted((document.get("NetworkSettings", {}).get("Networks") or {}).keys())),
        mounts=mounts,
        published_ports=sum(len(bindings or []) for bindings in ports.values()),
        health=health,
        running=bool(state.get("Running")),
    )


class Docker:
    def __init__(self, runner: Runner = run_docker) -> None:
        self.run = runner

    def containers(self, *, project: str | None = None) -> list[ContainerIdentity]:
        args = ["ps", "-aq", "--no-trunc"]
        if project:
            args += ["--filter", f"label=com.docker.compose.project={project}"]
        ids = [line for line in self.run(args).split() if line]
        if not ids:
            return []
        return [_parse_container(item) for item in json.loads(self.run(["inspect", *ids]))]

    def container_by_name(self, name: str) -> ContainerIdentity:
        found = [c for c in self.containers() if c.name == name]
        require(len(found) == 1, "PROTECTED_CONTAINER_MISSING")
        return found[0]

    def service_container(self, project: str, service: str) -> ContainerIdentity:
        found = [c for c in self.containers(project=project) if c.service == service]
        require(len(found) == 1, "SERVICE_CONTAINER_NOT_UNIQUE")
        return found[0]

    def image_labels(self, image_id: str) -> dict[str, str]:
        document = json.loads(self.run(["image", "inspect", image_id]))
        require(len(document) == 1 and document[0]["Id"] == image_id, "IMAGE_NOT_FOUND")
        return document[0].get("Config", {}).get("Labels") or {}

    def compose_args(self, identity: ContainerIdentity, files: Sequence[str]) -> list[str]:
        args = ["compose", "-p", identity.project, "--project-directory", identity.working_dir]
        for env_file in identity.env_files:
            args += ["--env-file", env_file]
        for item in files:
            args += ["-f", item]
        return args

    def compose_up(self, identity: ContainerIdentity, files: Sequence[str], service: str) -> None:
        self.run([*self.compose_args(identity, files), "up", "-d", "--no-deps", "--no-build", "--pull", "never", service])

    def compose_run(self, identity: ContainerIdentity, files: Sequence[str], service: str, argv: Sequence[str]) -> tuple[int, str]:
        """One-off container of the given Compose sequence; never touches the running service container."""
        completed = subprocess.run(
            ["docker", *self.compose_args(identity, files), "run", "--rm", "--no-deps", "-T", service, *argv],
            check=False, capture_output=True, text=True, timeout=300,
        )
        return completed.returncode, completed.stdout

    def service_network_keys(self, identity: ContainerIdentity, files: Sequence[str], service: str) -> list[str]:
        """Compose-level network keys of the service in the given sequence (config output stays in memory)."""
        try:
            document = json.loads(self.run([*self.compose_args(identity, files), "config", "--format", "json"]))
            networks = document["services"][service].get("networks") or {}
        except (KeyError, TypeError, AttributeError, json.JSONDecodeError):
            raise GateError("CANDIDATE_RUN_CONFIG_UNREADABLE") from None
        return sorted(networks if isinstance(networks, dict) else list(networks))

    def resolved_service_image(self, identity: ContainerIdentity, files: Sequence[str], service: str) -> str | None:
        """Image ID the given Compose sequence resolves to. Config output stays in memory (it may hold secrets)."""
        try:
            document = json.loads(self.run([*self.compose_args(identity, files), "config", "--format", "json"]))
            reference = document["services"][service]["image"]
            return json.loads(self.run(["image", "inspect", reference]))[0]["Id"]
        except (GateError, KeyError, IndexError, TypeError, json.JSONDecodeError):
            return None

    def service_section(self, identity: ContainerIdentity, files: Sequence[str], service: str) -> dict | None:
        """The service's section of the resolved Compose model for the given sequence, or None when unreadable.

        Used only for in-memory comparison: config output may hold secrets and is never printed or stored."""
        try:
            section = json.loads(self.run([*self.compose_args(identity, files), "config", "--format", "json"]))["services"][service]
        except (GateError, KeyError, TypeError, json.JSONDecodeError):
            return None
        return section if isinstance(section, dict) else None

    def exec_probe(self, container_id: str, argv: Sequence[str]) -> bool:
        try:
            self.run(["exec", container_id, *argv])
            return True
        except GateError:
            return False


@contextlib.contextmanager
def release_lock(path: str):
    lock_path = Path(path)
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+") as handle:
        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise GateError("CONCURRENT_RELEASE_BLOCKED") from None
        try:
            yield
        finally:
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def _atomic_write(path: Path, text: str, mode: int = 0o600) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".release-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def _manifest_digest(manifest: dict) -> str:
    body = {key: value for key, value in manifest.items() if key != "manifest_sha256"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def candidate_mounts(current: list[list], added: list[list]) -> list[list]:
    """Mounts after an override adds read-only binds. Compose merges service volumes by target path, so an added
    bind replaces a current mount with the same destination (e.g. a re-run of D1 over an earlier D1 release)."""
    replaced = {item[2] for item in added}
    return sorted([item for item in current if item[2] not in replaced] + added)


COMPACTABLE_SERVICE_KEYS = frozenset({"image", "pull_policy"})


def droppable_override(path: str, service: str) -> bool:
    """True for an old release-owned override that the appended candidate override fully supersedes.

    Only a JSON object whose top-level keys are `services` and `x-*`, whose `services` holds exactly the released
    service, and whose service body sets nothing but `image` and (optionally) `pull_policy: never`. Anything else
    (YAML, unparsable, other services, environment/volumes/networks, ...) is kept."""
    try:
        file = Path(path)
        if not file.is_file() or file.is_symlink():
            return False
        document = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if not isinstance(document, dict):
        return False
    if any(key != "services" and not (isinstance(key, str) and key.startswith("x-")) for key in document):
        return False
    services = document.get("services")
    if not isinstance(services, dict) or list(services) != [service]:
        return False
    body = services[service]
    if not isinstance(body, dict) or not set(body) <= COMPACTABLE_SERVICE_KEYS:
        return False
    return "pull_policy" not in body or body["pull_policy"] == "never"


def compact_base(base_files: Sequence[str], service: str) -> list[str]:
    """Base sequence without the droppable overrides; the first file is always kept. Order is preserved."""
    return [item for index, item in enumerate(base_files) if index == 0 or not droppable_override(item, service)]


def proven_candidate_base(
    docker: Docker, target: ContainerIdentity, base_files: Sequence[str], extras: Sequence[str],
    service: str, candidate_image: str, release_dir: Path,
) -> list[str]:
    """Compacted base when the resolved target service is identical with and without the dropped files.

    The proof input is the candidate override document written to a temporary file (it may not exist yet);
    the Compose output stays in memory. Any doubt falls back to the full base."""
    compacted = compact_base(base_files, service)
    if len(compacted) == len(base_files):
        return list(base_files)
    proof = release_dir / f"compact-proof.{os.getpid()}.{os.urandom(4).hex()}.override.json"
    try:
        _atomic_write(proof, _override_document({"service": service}, candidate_image), 0o600)
        full = docker.service_section(target, [*base_files, *extras, str(proof)], service)
        reduced = docker.service_section(target, [*compacted, *extras, str(proof)], service)
    except OSError:
        return list(base_files)
    finally:
        with contextlib.suppress(OSError):
            proof.unlink()
    return compacted if full is not None and full == reduced else list(base_files)


def build_manifest(
    docker: Docker,
    *,
    project: str,
    service: str,
    candidate_image: str,
    approved_sha: str,
    protected: Sequence[str],
    policy: set[tuple[str, str]],
    release_dir: Path,
    ready_probe: Sequence[str] | None = None,
    extra_overrides: Sequence[str] = (),
    networks_added: Sequence[str] = (),
    mounts_added: Sequence[str] = (),
    compact: bool = True,
) -> dict:
    require((project, service) in policy, "SERVICE_NOT_AUTHORIZED")
    require(IMAGE_ID_RE.fullmatch(candidate_image), "CANDIDATE_IMAGE_NOT_IMMUTABLE")
    require(SHA_RE.fullmatch(approved_sha), "APPROVED_SHA_INVALID")
    require(release_dir.is_absolute(), "RELEASE_DIR_INVALID")
    require(protected, "PROTECTED_SET_EMPTY")
    target = docker.service_container(project, service)
    require(target.name not in protected, "TARGET_IS_PROTECTED")
    require(target.config_files and target.working_dir, "COMPOSE_LABELS_MISSING")
    require(target.running, "TARGET_NOT_RUNNING")
    # A pure configuration change (e.g. a policy override) may keep the image; otherwise the image must change.
    require(target.image_id != candidate_image or extra_overrides, "CANDIDATE_EQUALS_CURRENT")
    labels = docker.image_labels(candidate_image)
    require(any(labels.get(label) == approved_sha for label in REVISION_LABELS), "CANDIDATE_REVISION_MISMATCH")
    # Readiness must be provable: a Docker healthcheck or an explicit in-container probe.
    require(target.health is not None or ready_probe, "READINESS_UNDEFINED")
    if ready_probe:
        require(all(isinstance(item, str) and item for item in ready_probe), "READINESS_PROBE_INVALID")
        require(docker.exec_probe(target.container_id, ready_probe), "READINESS_PROBE_FAILS_ON_CURRENT")
    base_files = list(target.config_files)
    compose = [{"path": item, "sha256": sha256_file(Path(item))} for item in base_files]
    extras = [{"path": str(Path(item)), "sha256": sha256_file(Path(item))} for item in extra_overrides]
    require(not {item["path"] for item in extras} & set(base_files), "EXTRA_OVERRIDE_IN_BASE")
    require(not networks_added or extras, "NETWORK_CHANGE_REQUIRES_OVERRIDE")
    require(not mounts_added or extras, "MOUNT_CHANGE_REQUIRES_OVERRIDE")
    added_mounts = []
    for item in mounts_added:
        source, _, destination = item.partition(":")
        path = Path(source)
        require(path.is_absolute() and Path(destination).is_absolute() and destination != "/", "MOUNT_ADDED_INVALID")
        require(path.is_file() and not path.is_symlink(), "MOUNT_ADDED_SOURCE_INVALID")
        added_mounts.append(["bind", source, destination, False])   # read-only only
    env_files = [{"path": item, "sha256": sha256_file(Path(item))} for item in target.env_files]
    protected_state = {name: docker.container_by_name(name).protected_fingerprint() for name in protected}
    # Exact restoration: when the approved base sequence alone resolves to the current image,
    # rollback re-applies that sequence unchanged and must reproduce the original config hash.
    base_resolves = docker.resolved_service_image(target, base_files, service) == target.image_id
    # Only the CANDIDATE sequence is compacted (and only with a runtime proof); `compose_files` stays the full
    # current list, which PREVIOUS / rollback keep using unchanged.
    candidate_base = (
        proven_candidate_base(docker, target, base_files, [item["path"] for item in extras], service, candidate_image, release_dir)
        if compact else list(base_files)
    )
    manifest = {
        "version": MANIFEST_VERSION,
        "created_at": int(time.time()),
        "project": project,
        "service": service,
        "approved_sha": approved_sha,
        "candidate_image": candidate_image,
        "previous_image": target.image_id,
        "previous_container_id": target.container_id,
        "previous_config_hash": target.config_hash,
        "base_resolves_to_previous": base_resolves,
        "working_dir": target.working_dir,
        "compose_files": compose,
        "candidate_base": candidate_base,
        "extra_overrides": extras,
        "env_files": env_files,
        "networks": list(target.networks),
        # Networks the approved configuration override adds (and rollback removes again).
        "candidate_networks": sorted(set(target.networks) | set(networks_added)),
        "mounts": [list(item) for item in target.mounts],
        # Read-only bind mounts the approved override adds (and rollback removes again).
        "candidate_mounts": candidate_mounts([list(item) for item in target.mounts], added_mounts),
        "published_ports": target.published_ports,
        "ready_probe": list(ready_probe) if ready_probe else None,
        "protected": protected_state,
        "release_dir": str(release_dir),
    }
    manifest["manifest_sha256"] = _manifest_digest(manifest)
    return manifest


def verify_manifest(manifest: dict, policy: set[tuple[str, str]]) -> None:
    require(manifest.get("version") == MANIFEST_VERSION, "MANIFEST_INVALID")
    require(manifest.get("manifest_sha256") == _manifest_digest(manifest), "MANIFEST_TAMPERED")
    require((manifest["project"], manifest["service"]) in policy, "SERVICE_NOT_AUTHORIZED")
    for key in ("candidate_image", "previous_image"):
        require(IMAGE_ID_RE.fullmatch(manifest[key]), "MANIFEST_INVALID")
    if "candidate_base" in manifest:
        base, kept = _base(manifest), manifest["candidate_base"]
        require(isinstance(kept, list) and kept[:1] == base[:1], "MANIFEST_INVALID")
        remaining = iter(base)
        require(all(isinstance(item, str) and item in remaining for item in kept), "MANIFEST_INVALID")


def _override_document(manifest: dict, image: str) -> str:
    return json.dumps({"services": {manifest["service"]: {"image": image, "pull_policy": "never"}}}, indent=2) + "\n"


def _base(manifest: dict) -> list[str]:
    return [item["path"] for item in manifest["compose_files"]]


def _candidate_base(manifest: dict) -> list[str]:
    """Base files of the CANDIDATE sequence; manifests without `candidate_base` use the full base, as before."""
    return list(manifest.get("candidate_base", _base(manifest)))


def _candidate_override(manifest: dict) -> str:
    return str(Path(manifest["release_dir"]) / "candidate.override.json")


def _rollback_override(manifest: dict) -> str:
    return str(Path(manifest["release_dir"]) / "rollback.override.json")


def _candidate_files(manifest: dict) -> list[str]:
    return _candidate_base(manifest) + [item["path"] for item in manifest["extra_overrides"]] + [_candidate_override(manifest)]


def _state(manifest: dict, identity: ContainerIdentity) -> str:
    """CANDIDATE, PREVIOUS or FOREIGN, from image ID *and* the recorded Compose sequence."""
    files = list(identity.config_files)
    if identity.image_id == manifest["candidate_image"] and files == _candidate_files(manifest):
        return "CANDIDATE"
    if identity.image_id == manifest["previous_image"] and files in (_base(manifest), _base(manifest) + [_rollback_override(manifest)]):
        return "PREVIOUS"
    return "FOREIGN"


def _check_configuration(manifest: dict, identity: ContainerIdentity) -> None:
    require(_state(manifest, identity) != "FOREIGN", "LIVE_STATE_DOES_NOT_MATCH_RELEASE")
    for item in manifest["compose_files"] + manifest["env_files"] + manifest["extra_overrides"]:
        require(sha256_file(Path(item["path"])) == item["sha256"], "CONFIGURATION_DRIFT")
    # Release-owned overrides must be byte-identical to what this manifest generates.
    expected = {
        _candidate_override(manifest): _override_document(manifest, manifest["candidate_image"]),
        _rollback_override(manifest): _override_document(manifest, manifest["previous_image"]),
    }
    for item in identity.config_files:
        if item in expected:
            path = Path(item)
            require(path.is_file() and not path.is_symlink(), "CONFIGURATION_DRIFT")
            require(path.read_text(encoding="utf-8") == expected[item], "CONFIGURATION_DRIFT")
    require(identity.working_dir == manifest["working_dir"], "CONFIGURATION_DRIFT")
    require(list(identity.env_files) == [item["path"] for item in manifest["env_files"]], "CONFIGURATION_DRIFT")


def _check_shape(manifest: dict, identity: ContainerIdentity, state: str | None = None) -> None:
    expected = manifest["candidate_networks"] if (state or _state(manifest, identity)) == "CANDIDATE" else manifest["networks"]
    require(list(identity.networks) == expected, "NETWORK_DRIFT")
    mounts = manifest.get("candidate_mounts", manifest["mounts"]) if (state or _state(manifest, identity)) == "CANDIDATE" else manifest["mounts"]
    require([list(item) for item in identity.mounts] == mounts, "VOLUME_DRIFT")
    require(identity.published_ports == manifest["published_ports"], "PORT_DRIFT")


def _check_protected(docker: Docker, manifest: dict) -> None:
    for name, expected in manifest["protected"].items():
        require(docker.container_by_name(name).protected_fingerprint() == expected, "PROTECTED_SERVICE_DRIFT")


READY_CONSECUTIVE_PROBES = 3


def _wait_ready(docker: Docker, manifest: dict, image: str, timeout: float) -> ContainerIdentity:
    """Healthy Docker healthcheck (when defined) AND consecutive successful probes (when defined).

    Absence of a healthcheck is never accepted as readiness on its own."""
    deadline = time.monotonic() + timeout
    probe = manifest.get("ready_probe")
    successes = 0
    while True:
        identity = docker.service_container(manifest["project"], manifest["service"])
        require(identity.health is not None or probe, "READINESS_UNDEFINED")
        if identity.health == "unhealthy" or (identity.image_id == image and not identity.running and time.monotonic() > deadline - timeout + 5):
            raise GateError("READINESS_FAILED")
        health_ok = identity.health in (None, "healthy")
        if identity.running and identity.image_id == image and health_ok:
            if not probe:
                return identity
            successes = successes + 1 if docker.exec_probe(identity.container_id, probe) else 0
            if successes >= READY_CONSECUTIVE_PROBES:
                return identity
        if time.monotonic() > deadline:
            raise GateError("READINESS_FAILED")
        time.sleep(1)


ALREADY_LIVE_READY_SECONDS = 15


def _serving(docker: Docker, manifest: dict) -> bool:
    """The candidate is ready by the same rule as a promotion (`_wait_ready`), within a short wait.

    A healthcheck still starting or one failed probe gets that wait; a failing healthcheck, a probe that keeps
    failing or hangs, and a container with neither a healthcheck nor a probe are not serving."""
    try:
        _wait_ready(docker, manifest, manifest["candidate_image"], ALREADY_LIVE_READY_SECONDS)
    except (GateError, OSError, subprocess.SubprocessError):
        return False
    return True


_SECRET_PATTERNS = (
    re.compile(r"(?i)(authorization|x-auth-token|x-miniflux-api-key|api[_-]?key|token|secret|password)\s*[:=]\s*\S+"),
    re.compile(r"(?i)bearer\s+[A-Za-z0-9._~+/=-]+"),
    re.compile(r"\bsk-[A-Za-z0-9_-]{8,}"),
    re.compile(r"https?://[^\s\"']+"),
)
MAX_DIAGNOSTIC_LOG_LINES = 40


CRASH_LOOP_SETTLE_POLLS = 20
CRASH_LOOP_SETTLE_SECONDS = 0.25


def _settle_sleep(seconds: float) -> None:
    time.sleep(seconds)


def _sanitize(line: str) -> str:
    for pattern in _SECRET_PATTERNS:
        line = pattern.sub("[REDACTED]", line)
    return line[:300]


def _capture_failure(docker: Docker, manifest: dict, identity: ContainerIdentity, code: str) -> dict:
    """Record why a candidate failed BEFORE rollback removes it (R12F-09 forensics). Best effort only.

    Never raises: any inspection, log or storage error (including ENOSPC) degrades the result to
    `forensic_capture` = PARTIAL or UNAVAILABLE so that the rollback is always attempted. The file
    (mode 0600) holds container state, exit code, OOM flag, health codes and a log tail with
    credentials and URLs redacted. Never environment values. Nothing raw is printed."""
    diagnostic: dict[str, object] = {"code": code, "container_id": identity.container_id, "image_id": identity.image_id}
    complete = True
    try:
        document = json.loads(docker.run(["inspect", identity.container_id]))[0]
        state = document.get("State", {})
        if state.get("Status") == "running" and (document.get("RestartCount") or 0) > 0:
            # Crash loop under a restart policy: a `running` snapshot has ExitCode reset to 0.
            # Wait (bounded) for the real exited/restarting state so the exit code is not lost.
            diagnostic["crash_loop_observed"] = True
            for _ in range(CRASH_LOOP_SETTLE_POLLS):
                _settle_sleep(CRASH_LOOP_SETTLE_SECONDS)
                document = json.loads(docker.run(["inspect", identity.container_id]))[0]
                state = document.get("State", {})
                if state.get("Status") in {"exited", "restarting", "dead"}:
                    break
        health = state.get("Health") or {}
        diagnostic.update(
            {
                "status": state.get("Status"),
                "exit_code": state.get("ExitCode"),
                "oom_killed": state.get("OOMKilled"),
                "error": _sanitize(str(state.get("Error") or "")),
                "started_at": state.get("StartedAt"),
                "finished_at": state.get("FinishedAt"),
                "restart_count": document.get("RestartCount"),
                "health_status": health.get("Status"),
                "health_exit_codes": [item.get("ExitCode") for item in (health.get("Log") or [])][-5:],
            }
        )
    except Exception:  # noqa: BLE001 - forensics must never block the rollback
        diagnostic["inspect"] = "UNAVAILABLE"
        complete = False
    try:
        completed = subprocess.run(
            ["docker", "logs", "--tail", str(MAX_DIAGNOSTIC_LOG_LINES), identity.container_id],
            check=False, capture_output=True, text=True, timeout=30,
        )
        lines = (str(completed.stdout) + str(completed.stderr)).splitlines()[-MAX_DIAGNOSTIC_LOG_LINES:]
        diagnostic["log_tail"] = [_sanitize(line) for line in lines]
    except Exception:  # noqa: BLE001
        diagnostic["log_tail"] = "UNAVAILABLE"
        complete = False
    try:
        path = Path(manifest["release_dir"]) / f"failure-{int(time.time())}.json"
        _atomic_write(path, json.dumps(diagnostic, indent=2) + "\n", 0o600)
        diagnostic["forensic_capture"] = "CAPTURED" if complete else "PARTIAL"
    except Exception:  # noqa: BLE001 - e.g. ENOSPC, read-only release dir
        diagnostic["forensic_capture"] = "UNAVAILABLE"
    return diagnostic


def _safe_journal(manifest: dict, event: str, **details: object) -> bool:
    """Journal without ever blocking a safety action; returns False when storage is unavailable."""
    try:
        _journal(manifest, event, **details)
        return True
    except Exception:  # noqa: BLE001
        return False


def _write_override(manifest: dict, path: str, image: str) -> None:
    _atomic_write(Path(path), _override_document(manifest, image), 0o644)


def _journal(manifest: dict, event: str, **details: object) -> None:
    path = Path(manifest["release_dir"]) / "journal.jsonl"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as output:
        output.write(json.dumps({"at": int(time.time()), "event": event, "manifest": manifest["manifest_sha256"], **details}) + "\n")
        output.flush()
        os.fsync(output.fileno())


def _apply(docker: Docker, manifest: dict, identity: ContainerIdentity, target: str, timeout: float) -> None:
    if target == "CANDIDATE":
        _write_override(manifest, _candidate_override(manifest), manifest["candidate_image"])
        files, image = _candidate_files(manifest), manifest["candidate_image"]
    else:
        # Re-check now: a moved tag in the base must never bring up a different image.
        use_base = manifest["base_resolves_to_previous"] and (
            docker.resolved_service_image(identity, _base(manifest), manifest["service"]) == manifest["previous_image"]
        )
        if use_base:
            files = _base(manifest)
        else:
            _write_override(manifest, _rollback_override(manifest), manifest["previous_image"])
            files = _base(manifest) + [_rollback_override(manifest)]
        image = manifest["previous_image"]
    docker.compose_up(identity, files, manifest["service"])
    after = _wait_ready(docker, manifest, image, timeout)
    require(_state(manifest, after) == target, "POST_TRANSITION_STATE_MISMATCH")
    if target == "PREVIOUS" and list(after.config_files) == _base(manifest):
        require(after.config_hash == manifest["previous_config_hash"], "PREVIOUS_CONFIG_NOT_RESTORED")


def _transition(docker: Docker, manifest: dict, *, target: str, timeout: float) -> str:
    try:
        identity = docker.service_container(manifest["project"], manifest["service"])
        state = _state(manifest, identity)
        _check_configuration(manifest, identity)
        _check_protected(docker, manifest)
        if state == target:
            return "ALREADY_APPLIED"
        _check_shape(manifest, identity)
    except GateError as error:
        error.before_change = True
        raise
    _apply(docker, manifest, identity, target, timeout)
    _check_shape(manifest, docker.service_container(manifest["project"], manifest["service"]))
    _check_protected(docker, manifest)
    return "APPLIED"


SAFE_OUTPUT_LINE = re.compile(r"^[A-Z][A-Z0-9_]{0,63}=[A-Za-z0-9_.,:-]{0,200}$")
STATIC_ADDRESS_FIELDS = ("ipv4_address", "ipv6_address", "mac_address")


def _run_override_document(service: str, network_keys: Sequence[str]) -> str:
    """Run-only Compose override: the one-off container must not claim the running service's fixed addresses
    (the daemon refuses "Address already in use"). `!reset` drops each static field per network; everything
    else (networks, aliases, env, mounts, image) is the target configuration unchanged. JSON-quoted keys are
    valid YAML scalars."""
    lines = ["services:", f"  {json.dumps(service)}:"]
    if network_keys:
        lines.append("    networks:")
        for key in network_keys:
            lines.append(f"      {json.dumps(key)}:")
            lines.extend(f"        {field}: !reset null" for field in STATIC_ADDRESS_FIELDS)
    return "\n".join(lines) + "\n"


def candidate_run(docker: Docker, manifest: dict, policy: set, argv: Sequence[str], *, lock: str) -> tuple[int, list[str]]:
    """Run `argv` in the manifest's target configuration before promotion (e.g. the D1 preflight).

    Same verification as promote (manifest, configuration hashes, protected services, live state = PREVIOUS);
    only gate-shaped output lines (NAME=VALUE, no spaces) are returned, anything else is dropped."""
    verify_manifest(manifest, policy)
    require(argv and all(isinstance(item, str) and item for item in argv), "CANDIDATE_RUN_ARGV_INVALID")
    with release_lock(lock):
        identity = docker.service_container(manifest["project"], manifest["service"])
        require(_state(manifest, identity) == "PREVIOUS", "CANDIDATE_RUN_REQUIRES_PREVIOUS_STATE")
        _check_configuration(manifest, identity)
        _check_protected(docker, manifest)
        _write_override(manifest, _candidate_override(manifest), manifest["candidate_image"])
        files = _candidate_files(manifest)
        # Outside the manifest, its hashes and promote/rollback: written here, removed in `finally`.
        run_override = Path(manifest["release_dir"]) / f"candidate-run.{os.getpid()}.{os.urandom(4).hex()}.override.yaml"
        try:
            keys = docker.service_network_keys(identity, files, manifest["service"])
            _atomic_write(run_override, _run_override_document(manifest["service"], keys), 0o600)
            code, output = docker.compose_run(identity, [*files, str(run_override)], manifest["service"], argv)
        finally:
            with contextlib.suppress(FileNotFoundError):
                run_override.unlink()
        after = docker.service_container(manifest["project"], manifest["service"])
        require(after.container_id == identity.container_id and after.config_hash == identity.config_hash, "CANDIDATE_RUN_TOUCHED_SERVICE")
        _check_protected(docker, manifest)
    return code, [line for line in output.splitlines() if SAFE_OUTPUT_LINE.match(line)]


def promote(docker: Docker, manifest: dict, policy: set, *, lock: str, timeout: float = 120) -> str:
    verify_manifest(manifest, policy)
    with release_lock(lock):
        # Before any change the journal must be writable; afterwards it can never block safety actions.
        if not _safe_journal(manifest, "promote_started"):
            raise GateError("JOURNAL_UNAVAILABLE_BEFORE_CHANGE")
        try:
            result = _transition(docker, manifest, target="CANDIDATE", timeout=timeout)
        except GateError as error:
            identity = docker.service_container(manifest["project"], manifest["service"])
            # Raised only before the change: a later release of this service is live with the same image, for example a
            # configuration-only one. Going back to this release's previous image would undo both.
            superseded = error.code == "LIVE_STATE_DOES_NOT_MATCH_RELEASE" and identity.image_id == manifest["candidate_image"]
            # This release is live and serving, and this call refused before touching it, for example because another
            # release has since replaced a protected service. Going back to the previous image would undo a healthy
            # release. A candidate that is not serving (an earlier promote died half-way) still goes back.
            already_live = (
                error.before_change and identity.image_id == manifest["candidate_image"] and _serving(docker, manifest)
            )
            if superseded or already_live or (identity.image_id == manifest["previous_image"] and list(identity.config_files) in (
                _base(manifest), _base(manifest) + [_rollback_override(manifest)]
            )):
                # Blocked before any change (drift, concurrency, protected services): nothing to undo.
                _safe_journal(manifest, "promote_blocked", code=error.code)
                raise
            if identity.image_id != manifest["candidate_image"]:
                _safe_journal(manifest, "promote_unknown_state", code=error.code)
                raise GateError("UNKNOWN_STATE_MANUAL_DECISION_REQUIRED") from None
            diagnostic = _capture_failure(docker, manifest, identity, error.code)
            journal_ok = _safe_journal(
                manifest, "promote_failed_auto_rollback", code=error.code,
                candidate_status=diagnostic.get("status"), candidate_exit_code=diagnostic.get("exit_code"),
                candidate_oom_killed=diagnostic.get("oom_killed"), candidate_health=diagnostic.get("health_status"),
                forensic_capture=diagnostic.get("forensic_capture"),
            )
            # Safe codes only: never application log content on the operator terminal.
            print(
                f"FORENSIC_CAPTURE={diagnostic.get('forensic_capture')} JOURNAL={'WRITTEN' if journal_ok else 'UNAVAILABLE'} "
                f"CANDIDATE_STATUS={diagnostic.get('status')} CANDIDATE_EXIT_CODE={diagnostic.get('exit_code')} "
                f"CANDIDATE_OOM_KILLED={diagnostic.get('oom_killed')}",
                file=sys.stderr,
            )
            try:
                _apply(docker, manifest, identity, "PREVIOUS", timeout)
                _check_protected(docker, manifest)
            except GateError as rollback_error:
                _safe_journal(manifest, "auto_rollback_failed", code=rollback_error.code, after=error.code)
                raise GateError(f"ROLLBACK_FAILED:{rollback_error.code}:AFTER:{error.code}") from None
            except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
                _safe_journal(manifest, "auto_rollback_failed", code="IO_ERROR", after=error.code)
                raise GateError(f"ROLLBACK_FAILED:IO_ERROR:AFTER:{error.code}") from None
            if not _safe_journal(manifest, "auto_rollback_completed"):
                print("JOURNAL=UNAVAILABLE", file=sys.stderr)
            raise GateError(f"PROMOTION_FAILED_ROLLED_BACK:{error.code}") from None
        if not _safe_journal(manifest, "promote_completed", result=result):
            print("JOURNAL=UNAVAILABLE", file=sys.stderr)
        return result


def rollback(docker: Docker, manifest: dict, policy: set, *, lock: str, timeout: float = 120) -> str:
    verify_manifest(manifest, policy)
    with release_lock(lock):
        result = _transition(docker, manifest, target="PREVIOUS", timeout=timeout)
        if not _safe_journal(manifest, "rollback_completed", result=result):
            print("JOURNAL=UNAVAILABLE", file=sys.stderr)
        return result


def inspect_project(docker: Docker, project: str) -> dict:
    containers = docker.containers(project=project)
    return {
        "project": project,
        "containers": [
            {
                "name": c.name,
                "service": c.service,
                "container_id": c.container_id,
                "image_id": c.image_id,
                "config_hash": c.config_hash,
                "compose_files": [{"path": item, "sha256": sha256_file(Path(item)) if Path(item).is_file() else None} for item in c.config_files],
                "env_files": list(c.env_files),
                "working_dir": c.working_dir,
                "networks": list(c.networks),
                "mounts": [{"type": m[0], "source": m[1], "target": m[2], "rw": m[3]} for m in c.mounts],
                "published_ports": c.published_ports,
                "health": c.health,
            }
            for c in containers
        ],
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--policy", default=str(DEFAULT_POLICY))
    parser.add_argument("--lock", default=DEFAULT_LOCK)
    sub = parser.add_subparsers(dest="command", required=True)
    p_inspect = sub.add_parser("inspect")
    p_inspect.add_argument("--project", required=True)
    p_plan = sub.add_parser("plan")
    p_plan.add_argument("--project", required=True)
    p_plan.add_argument("--service", required=True)
    p_plan.add_argument("--candidate-image", required=True)
    p_plan.add_argument("--approved-sha", required=True)
    p_plan.add_argument("--protected", action="append", default=[])
    p_plan.add_argument("--release-dir", required=True)
    p_plan.add_argument("--ready-probe", help="JSON argv run with docker exec; required when no healthcheck exists")
    p_plan.add_argument("--extra-override", action="append", default=[], help="Approved configuration-only Compose override")
    p_plan.add_argument("--network-added", action="append", default=[], help="Network the extra override adds")
    p_plan.add_argument("--mount-added", action="append", default=[], help="SOURCE:TARGET read-only bind the extra override adds")
    p_plan.add_argument("--no-compact", action="store_true", help="Keep the full current Compose file list in the candidate sequence")
    p_run = sub.add_parser("candidate-run")
    p_run.add_argument("--manifest", required=True)
    p_run.add_argument("argv", nargs=argparse.REMAINDER)
    for name in ("promote", "rollback"):
        p = sub.add_parser(name)
        p.add_argument("--manifest", required=True)
        p.add_argument("--timeout", type=float, default=120)
    args = parser.parse_args(argv)
    docker = Docker()
    try:
        if args.command == "inspect":
            print(json.dumps(inspect_project(docker, args.project), indent=2))
            return 0
        policy = load_policy(Path(args.policy))
        if args.command == "plan":
            release_dir = Path(args.release_dir)
            manifest = build_manifest(
                docker, project=args.project, service=args.service, candidate_image=args.candidate_image,
                approved_sha=args.approved_sha, protected=args.protected, policy=policy, release_dir=release_dir,
                ready_probe=json.loads(args.ready_probe) if args.ready_probe else None,
                extra_overrides=args.extra_override,
                networks_added=args.network_added,
                mounts_added=args.mount_added,
                compact=not args.no_compact,
            )
            path = release_dir / "manifest.json"
            require(not path.exists(), "MANIFEST_ALREADY_EXISTS")
            _atomic_write(path, json.dumps(manifest, indent=2, sort_keys=True) + "\n", 0o444)
            total = len(manifest["compose_files"])
            dropped = total - len(manifest["candidate_base"])
            _safe_journal(manifest, "plan_created", compacted_dropped=dropped, compacted_total=total)
            print(f"PLAN=PASS MANIFEST={path} MANIFEST_SHA256={manifest['manifest_sha256']} COMPACTED={dropped}/{total}")
            return 0
        manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
        if args.command == "candidate-run":
            argv = args.argv[1:] if args.argv[:1] == ["--"] else args.argv
            code, lines = candidate_run(docker, manifest, policy, argv, lock=args.lock)
            for line in lines:
                print(line)
            print(f"CANDIDATE_RUN=EXIT_{code} SERVICE={manifest['project']}/{manifest['service']}")
            return 0 if code == 0 else 3
        action = promote if args.command == "promote" else rollback
        result = action(docker, manifest, policy, lock=args.lock, timeout=args.timeout)
        print(f"{args.command.upper()}={result} SERVICE={manifest['project']}/{manifest['service']}")
        return 0
    except GateError as error:
        print(f"{args.command.upper()}=BLOCKED CODE={error.code}")
        return 1
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError, subprocess.TimeoutExpired):
        print(f"{args.command.upper()}=BLOCKED CODE=INVALID_INPUT")
        return 1


if __name__ == "__main__":
    sys.exit(main())
