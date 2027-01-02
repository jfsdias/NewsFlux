import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

import { parse } from "yaml"

const read = (file) => readFileSync(new URL(`../deploy/web-push/${file}`, import.meta.url), "utf8")
const script = read("deploy.sh")

test("web-push pins the private endpoint and mounts both file secrets without publishing ports", () => {
  const config = parse(read("compose.yaml"))
  const service = config.services["web-push"]
  assert.equal(service.networks.reader_private.ipv4_address, "${WEB_PUSH_READER_IP:-10.254.254.27}")
  assert.ok(script.includes(service.networks.reader_private.ipv4_address))
  assert.equal(service.user, "10001:10001")
  assert.equal(service.read_only, true)
  assert.equal(service.ports, undefined)
  assert.deepEqual(service.cap_drop, ["ALL"])
  for (const name of ["vapid_private_key.pem", "miniflux_api_key"]) {
    assert.ok(service.secrets.includes(name))
    assert.equal(config.secrets[name].file, `/root/.newsflux-secrets/web-push/runtime/${name}`)
    assert.ok(Object.values(service.environment).includes(`/run/secrets/${name}`))
  }
})

test("secrets fail closed on EOF, preserve the first key and never echo input", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "push-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // Substitute host-only permissions and lock, keeping real openssl, read and file operations.
  const local = script
    .replace("SECRET_DIR=/root/.newsflux-secrets/web-push", 'SECRET_DIR="$STATE_ROOT/secret"')
    .replace('[[ "$EUID" == 0 ]]', "true")
    .replace("flock -n 9", "true")
    .replace("chown root:root", "true")
    .replaceAll(/-o (root|10001) -g (root|10001)/gu, "")
  assert.ok(!local.includes("/root/"))
  const run = (input) =>
    spawnSync("bash", ["-c", local, "deploy.sh", "secrets"], {
      input,
      encoding: "utf8",
      env: { PATH: process.env.PATH, WEB_PUSH_STATE_ROOT: dir },
    })
  const empty = run("")
  assert.equal(empty.status, 1, empty.stderr)
  assert.match(
    empty.stdout,
    /^VAPID_KEY=CREATED\nGATE=BLOCKED STEP=SECRETS CODE=MINIFLUX_KEY_EMPTY\n$/u,
  )
  const pem = path.join(dir, "secret/vapid_private_key.pem")
  const original = readFileSync(pem)
  assert.match(original.toString(), /^-----BEGIN PRIVATE KEY-----/u)
  for (const [input, state] of [
    ["dummy-token\n", "CREATED"],
    ["replacement\n", "PRESENT"],
  ]) {
    const result = run(input)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout + result.stderr, `VAPID_KEY=PRESENT\nMINIFLUX_KEY=${state}\n`)
    assert.deepEqual(readFileSync(pem), original)
    assert.equal(statSync(pem).mode & 0o777, 0o600)
    assert.equal(
      readFileSync(path.join(dir, "secret/runtime/miniflux_api_key"), "utf8"),
      "dummy-token\n",
    )
  }
})

test("rollback checks ownership and revision before stopping only web-push", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "push-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = `
docker() {
  case "$1" in
    info) return 0 ;;
    inspect)
      case "$3" in
        *compose.project*) echo "$OWNER" ;;
        *image.revision*) echo "$REVISION" ;;
        *) return 1 ;;
      esac ;;
    stop|rm) echo "$*" >> "$WEB_PUSH_STATE_ROOT/actions" ;;
    *) return 1 ;;
  esac
}
`
  const local = script.replace('[[ "$EUID" == 0 ]]', "true").replace("flock -n 9", "true")
  const sha = "a".repeat(40)
  const owner = "newsflux-web-push/web-push"
  const run = (project, revision) =>
    spawnSync("bash", ["-c", fake + local, "deploy.sh", "rollback"], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        WEB_PUSH_STATE_ROOT: dir,
        APPROVED_SHA: sha,
        OWNER: project,
        REVISION: revision,
      },
    })
  assert.match(run("other", sha).stdout, /CODE=UNMANAGED_CONTAINER/u)
  assert.match(run(owner, "old").stdout, /CODE=REVISION_MISMATCH/u)
  assert.equal(run(owner, sha).stdout, "ROLLBACK_WEB_PUSH=PASS\n")
  assert.equal(
    readFileSync(path.join(dir, "actions"), "utf8"),
    "stop newsflux-web-push\nrm newsflux-web-push\n",
  )
})

const IMAGE = `sha256:${"ab".repeat(32)}`
const OLD_IMAGE = `sha256:${"cd".repeat(32)}`

function setupWebPushFixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "push-deploy-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const origin = path.join(dir, "origin")
  mkdirSync(path.join(origin, "ops/deploy/web-push"), { recursive: true })
  mkdirSync(path.join(origin, "services/web_push"), { recursive: true })
  writeFileSync(path.join(origin, "ops/deploy/web-push/compose.yaml"), read("compose.yaml"))
  writeFileSync(path.join(origin, "services/web_push/Dockerfile"), "FROM scratch\n")
  for (const args of [
    ["init", "-q", "-b", "main"],
    ["-c", "user.email=t@t", "-c", "user.name=t", "add", "-A"],
    ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "source"],
  ]) {
    const res = spawnSync("git", args, { cwd: origin, encoding: "utf8" })
    assert.equal(res.status, 0, res.stderr)
  }
  const sha = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: origin,
    encoding: "utf8",
  }).stdout.trim()
  const secretDir = path.join(dir, "secret")
  mkdirSync(path.join(secretDir, "runtime"), { recursive: true })
  for (const name of ["vapid_private_key.pem", "miniflux_api_key"]) {
    writeFileSync(path.join(secretDir, name), `${name}-value\n`)
    writeFileSync(path.join(secretDir, "runtime", name), `${name}-value\n`)
  }
  const stateDir = path.join(dir, "state")
  const bindir = path.join(dir, "bin")
  mkdirSync(bindir)
  const fakeDocker = `#!/usr/bin/env bash
set -u
echo "$*" >>"$FAKE_LOG"
args="$*"
case "$1" in
  info) exit 0 ;;
  network)
    if [[ "$*" == "network inspect newsflux_pilot_summary_private" ]]; then
      printf '[{"Name":"newsflux_pilot_summary_private","IPAM":{"Config":[{"Subnet":"10.254.254.16/28","Gateway":"10.254.254.17"}]},"Containers":{"reader":{"Name":"newsflux","IPv4Address":"10.254.254.18/28"},"summary":{"Name":"summary-api","IPv4Address":"10.254.254.19/28"}}}]\\n'
      exit 0
    fi
    [[ "$3" == "\${FAKE_MISSING_NETWORK:-}" ]] && exit 1
    exit 0 ;;
  ps)
    echo reader-id
    [[ -f "$FAKE_RUNNING" ]] && echo sidecar-id
    exit 0 ;;
  build) echo "$FAKE_IMAGE"; exit 0 ;;
  image) [[ "$3" == "\${FAKE_MISSING_IMAGE:-}" ]] && exit 1; exit 0 ;;
  logs)
    [[ -n "\${FAKE_LOGS_FAIL:-}" ]] && exit 1
    printf 'startup ok\\nSENTINEL_CONTAINER_LOG\\n'
    exit 0 ;;
  stop|rm) rm -f "$FAKE_RUNNING"; exit 0 ;;
  compose)
    if [[ "$*" == *" config --format json" ]]; then
      ip="\${WEB_PUSH_READER_IP:-10.254.254.27}"
      [[ -n "\${FAKE_BAD_COMPOSE:-}" ]] && ip=""
      printf '{"networks":{"reader_private":{"name":"%s"}},"services":{"web-push":{"networks":{"reader_private":{"aliases":["web-push"],"ipv4_address":"%s"}}}}}\\n' "\${READING_SIGNALS_READER_NETWORK:-}" "$ip"
    fi
    if [[ "$*" == *" up "* ]]; then
      printf '%s\\n' "\${WEB_PUSH_IMAGE}" >"$FAKE_RUNNING"
    fi
    exit 0 ;;
  inspect)
    if [[ "$*" == *"--type container"* ]]; then
      echo "/newsflux|$FAKE_READER_IP"
      [[ -f "$FAKE_RUNNING" ]] && echo "/newsflux-web-push|\${FAKE_SELF_IP:-10.254.254.27}"
      exit 0
    fi
    if [[ "$*" == *"NetworkSettings.Networks"* ]]; then
      printf '%s\\n' "\${FAKE_READER_IP:-}"
      exit 0
    fi
    [[ "$*" == *"newsflux-web-push"* ]] || exit 1
    [[ -f "$FAKE_RUNNING" ]] || exit 1
    if [[ "$*" == *"compose.project"* ]]; then echo newsflux-web-push/web-push; exit 0; fi
    if [[ "$*" == *"image.revision"* ]]; then echo "$APPROVED_SHA"; exit 0; fi
    if [[ "$*" == *"State.Health"* ]]; then
      img="$(cat "$FAKE_RUNNING" 2>/dev/null || true)"
      if [[ -n "\${FAKE_UNHEALTHY_IMAGE:-}" ]]; then
        [[ "$img" == "$FAKE_UNHEALTHY_IMAGE" ]] && echo unhealthy || echo healthy
      else
        printf '%s\\n' "\${FAKE_HEALTH:-healthy}"
      fi
      exit 0
    fi
    if [[ "$*" == *"{{.Image}}"* ]]; then
      if [[ -n "\${FAKE_RUNNING_IMAGE_MISMATCH:-}" && "$(cat "$FAKE_RUNNING")" == "$FAKE_IMAGE" ]]; then
        echo "sha256:badbad"
      else
        cat "$FAKE_RUNNING"
      fi
      exit 0
    fi
    exit 0 ;;
esac
exit 1
`
  writeFileSync(path.join(bindir, "docker"), fakeDocker)
  chmodSync(path.join(bindir, "docker"), 0o755)

  const sidecarIp = readFileSync(new URL("../deploy/sidecar_ip.py", import.meta.url), "utf8")
  const sidecarHelper = path.join(dir, "sidecar_ip.py")
  writeFileSync(sidecarHelper, sidecarIp)
  const local = script
    .replace("SECRET_DIR=/root/.newsflux-secrets/web-push", `SECRET_DIR=${secretDir}`)
    .replace('[[ "$EUID" == 0 ]]', "true")
    .replace("flock -n 9", "true")
    .replace('$(dirname "${BASH_SOURCE[0]}")/../sidecar_ip.py', sidecarHelper)
  const baseEnv = {
    PATH: `${bindir}:${process.env.PATH}`,
    APPROVED_SHA: sha,
    NEWSFLUX_REPO_URL: origin,
    WEB_PUSH_STATE_ROOT: stateDir,
    WEB_PUSH_HEALTH_TIMEOUT: "4",
    READING_SIGNALS_READER_NETWORK: "newsflux_pilot_summary_private",
    READING_SIGNALS_EGRESS_NETWORK: "ai_internal",
    READING_SIGNALS_MINIFLUX_BASE_URL: "https://miniflux.example.test",
    READING_SIGNALS_ALLOWED_WEB_ORIGINS: "https://news.example.test",
    WEB_PUSH_VAPID_SUBJECT: "mailto:ops@example.test",
    FAKE_LOG: path.join(dir, "docker.log"),
    FAKE_RUNNING: path.join(dir, "running"),
    FAKE_IMAGE: IMAGE,
    FAKE_READER_IP: "10.254.254.18",
  }
  const run = (command, extraEnv = {}) =>
    spawnSync("bash", ["-c", local, "deploy.sh", command], {
      encoding: "utf8",
      env: { ...baseEnv, ...extraEnv },
    })
  const calls = () => {
    const logPath = path.join(dir, "docker.log")
    try {
      return readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean)
    } catch {
      return []
    }
  }
  return {
    dir,
    stateDir,
    releaseDir: path.join(stateDir, sha.slice(0, 12)),
    secretDir,
    sha,
    baseEnv,
    run,
    calls,
  }
}

test("web-push compose sets memory, swap, cpu, pids and log limits for both deploy and rollback", () => {
  const config = parse(read("compose.yaml"))
  const service = config.services["web-push"]
  assert.equal(service.mem_limit, "256m")
  assert.equal(service.memswap_limit, "256m")
  assert.equal(service.cpus, 1)
  assert.equal(service.pids_limit, 128)
  assert.deepEqual(service.logging, {
    driver: "json-file",
    options: { "max-size": "2m", "max-file": "3" },
  })
})

test("web-push deploy saves former image/ip and manual rollback restores it or names missing env var", (t) => {
  const fx = setupWebPushFixture(t)
  writeFileSync(fx.baseEnv.FAKE_RUNNING, `${OLD_IMAGE}\n`)
  const deployed = fx.run("deploy", {
    WEB_PUSH_READER_IP: "10.254.254.25",
    FAKE_SELF_IP: "10.254.254.24",
  })
  assert.equal(deployed.status, 0, deployed.stdout + deployed.stderr)
  assert.equal(readFileSync(path.join(fx.releaseDir, "previous-image"), "utf8").trim(), OLD_IMAGE)
  assert.equal(
    readFileSync(path.join(fx.releaseDir, "previous-ip"), "utf8").trim(),
    "10.254.254.24",
  )
  assert.equal(readFileSync(path.join(fx.stateDir, "CURRENT"), "utf8").trim(), fx.sha)

  const missingVar = fx.run("rollback", { WEB_PUSH_VAPID_SUBJECT: "" })
  assert.equal(missingVar.status, 1)
  assert.match(missingVar.stdout, /CODE=MISSING_WEB_PUSH_VAPID_SUBJECT/u)

  writeFileSync(fx.baseEnv.FAKE_LOG, "")
  const rolled = fx.run("rollback", { WEB_PUSH_READER_IP: "10.254.254.25" })
  assert.equal(rolled.status, 0, rolled.stdout + rolled.stderr)
  assert.match(rolled.stdout, /ROLLBACK_WEB_PUSH=PASS/u)
  assert.equal(readFileSync(fx.baseEnv.FAKE_RUNNING, "utf8").trim(), OLD_IMAGE)
  assert.equal(statSync(path.join(fx.stateDir, "CURRENT"), { throwIfNoEntry: false }), undefined)
  const calls = fx.calls()
  assert.ok(calls.some((c) => c.startsWith("compose ") && c.includes(" config --format json")))
  assert.ok(calls.some((c) => c.startsWith("compose ") && c.includes(" up ")))
  assert.ok(!calls.some((c) => c.includes(" down") || c.includes(" -v") || c.includes("--volumes")))
})

test("web-push auto-rolls back unhealthy new version and post-health failures", (t) => {
  const fx = setupWebPushFixture(t)
  mkdirSync(fx.stateDir, { recursive: true })
  writeFileSync(fx.baseEnv.FAKE_RUNNING, `${OLD_IMAGE}\n`)
  writeFileSync(path.join(fx.stateDir, "CURRENT"), `${"0".repeat(40)}\n`)
  const unhealthy = fx.run("deploy", { FAKE_UNHEALTHY_IMAGE: IMAGE })
  assert.equal(unhealthy.status, 1)
  assert.match(unhealthy.stdout, /AUTO_ROLLBACK=PASS/u)
  assert.match(unhealthy.stdout, /GATE=BLOCKED STEP=DEPLOY CODE=HEALTH_FAILED/u)
  assert.ok(
    unhealthy.stdout.indexOf("AUTO_ROLLBACK=PASS") < unhealthy.stdout.indexOf("GATE=BLOCKED"),
  )
  assert.doesNotMatch(unhealthy.stdout, /^ROLLBACK=/mu)
  assert.equal(readFileSync(fx.baseEnv.FAKE_RUNNING, "utf8").trim(), OLD_IMAGE)
  assert.equal(statSync(path.join(fx.stateDir, "CURRENT"), { throwIfNoEntry: false }), undefined)
  const logFile = path.join(fx.releaseDir, "failed-container.log")
  assert.equal(statSync(logFile).mode & 0o777, 0o600)
  assert.match(readFileSync(logFile, "utf8"), /SENTINEL_CONTAINER_LOG/u)
  assert.doesNotMatch(unhealthy.stdout + unhealthy.stderr, /SENTINEL_CONTAINER_LOG/u)

  const mismatch = fx.run("deploy", { FAKE_RUNNING_IMAGE_MISMATCH: "1", FAKE_LOGS_FAIL: "1" })
  assert.equal(mismatch.status, 1)
  assert.match(mismatch.stdout, /AUTO_ROLLBACK=PASS/u)
  assert.match(mismatch.stdout, /GATE=BLOCKED STEP=DEPLOY CODE=RUNNING_IMAGE_MISMATCH/u)
  assert.equal(readFileSync(fx.baseEnv.FAKE_RUNNING, "utf8").trim(), OLD_IMAGE)
})

test("web-push handles failed rollback, pre-swap failure, AUTO_ROLLBACK=0, same image, and first deploy failure", (t) => {
  // 1. Rollback fails -> AUTO_ROLLBACK=FAILED + manual hint
  {
    const fx = setupWebPushFixture(t)
    writeFileSync(fx.baseEnv.FAKE_RUNNING, `${OLD_IMAGE}\n`)
    const res = fx.run("deploy", { FAKE_UNHEALTHY_IMAGE: IMAGE, FAKE_MISSING_IMAGE: OLD_IMAGE })
    assert.equal(res.status, 1)
    assert.match(
      res.stdout,
      /AUTO_ROLLBACK=RUNNING\nAUTO_ROLLBACK=FAILED\nAUTO_ROLLBACK_CODE=PREVIOUS_IMAGE_MISSING\n/u,
    )
    assert.match(res.stdout, /^ROLLBACK=sudo -E APPROVED_SHA=/mu)
    assert.match(res.stdout, /GATE=BLOCKED STEP=DEPLOY CODE=HEALTH_FAILED/u)
  }
  // 2. Failure before swap -> no compose up/stop/rm, no AUTO_ROLLBACK
  {
    const fx = setupWebPushFixture(t)
    writeFileSync(fx.baseEnv.FAKE_RUNNING, `${OLD_IMAGE}\n`)
    const res = fx.run("deploy", { FAKE_BAD_COMPOSE: "1" })
    assert.equal(res.status, 1)
    assert.match(res.stdout, /CODE=COMPOSE_READER_ENDPOINT_MISMATCH/u)
    assert.doesNotMatch(res.stdout, /AUTO_ROLLBACK=/u)
    assert.equal(readFileSync(fx.baseEnv.FAKE_RUNNING, "utf8").trim(), OLD_IMAGE)
    assert.ok(
      !fx.calls().some((c) => c.includes(" up ") || c.startsWith("stop ") || c.startsWith("rm ")),
    )
  }
  // 3. AUTO_ROLLBACK=0 -> keeps failed container
  {
    const fx = setupWebPushFixture(t)
    writeFileSync(fx.baseEnv.FAKE_RUNNING, `${OLD_IMAGE}\n`)
    const res = fx.run("deploy", { FAKE_UNHEALTHY_IMAGE: IMAGE, AUTO_ROLLBACK: "0" })
    assert.equal(res.status, 1)
    assert.doesNotMatch(res.stdout, /AUTO_ROLLBACK=(PASS|FAILED)/u)
    assert.match(res.stdout, /^ROLLBACK=sudo -E APPROVED_SHA=/mu)
    assert.equal(readFileSync(fx.baseEnv.FAKE_RUNNING, "utf8").trim(), IMAGE)
    assert.ok(statSync(path.join(fx.releaseDir, "failed-container.log")))
  }
  // 4. Same image re-applied -> left running, AUTO_ROLLBACK=NOT_POSSIBLE
  {
    const fx = setupWebPushFixture(t)
    assert.equal(fx.run("deploy").status, 0)
    const res = fx.run("deploy", { FAKE_HEALTH: "unhealthy" })
    assert.equal(res.status, 1)
    assert.match(res.stdout, /AUTO_ROLLBACK=NOT_POSSIBLE/u)
    assert.match(res.stdout, /GATE=BLOCKED STEP=DEPLOY CODE=HEALTH_FAILED/u)
    assert.doesNotMatch(res.stdout, /^ROLLBACK=/mu)
    assert.equal(readFileSync(fx.baseEnv.FAKE_RUNNING, "utf8").trim(), IMAGE)
  }
  // The same image again never goes back to an older version by itself: that is one command away
  {
    const fx = setupWebPushFixture(t)
    writeFileSync(fx.baseEnv.FAKE_RUNNING, `${OLD_IMAGE}\n`)
    assert.equal(fx.run("deploy").status, 0)
    const res = fx.run("deploy", { FAKE_HEALTH: "unhealthy" })
    assert.equal(res.status, 1)
    assert.match(res.stdout, /AUTO_ROLLBACK=NOT_POSSIBLE/u)
    assert.match(res.stdout, /^ROLLBACK=sudo -E APPROVED_SHA=/mu)
    assert.equal(readFileSync(fx.baseEnv.FAKE_RUNNING, "utf8").trim(), IMAGE)
  }
  // 5. Nothing ran before -> stops & removes container, clears CURRENT
  {
    const fx = setupWebPushFixture(t)
    const res = fx.run("deploy", { FAKE_HEALTH: "unhealthy" })
    assert.equal(res.status, 1)
    assert.match(res.stdout, /AUTO_ROLLBACK=PASS/u)
    assert.match(res.stdout, /GATE=BLOCKED STEP=DEPLOY CODE=HEALTH_FAILED/u)
    assert.doesNotMatch(res.stdout, /^ROLLBACK=/mu)
    assert.equal(statSync(fx.baseEnv.FAKE_RUNNING, { throwIfNoEntry: false }), undefined)
    assert.equal(statSync(path.join(fx.stateDir, "CURRENT"), { throwIfNoEntry: false }), undefined)
  }
})
