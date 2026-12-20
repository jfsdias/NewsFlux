import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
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
