import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

// eslint-disable-next-line import/no-relative-parent-imports -- the headers of the E2E server are read through the package import map.
import { appSecurityHeaders, readCaddyHeaders } from "#e2e/support/security-headers.js"

const STAND_IN = "http://127.0.0.1:8081"
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
const live = read("ops/deploy/article-intel-pilot/Caddyfile")
const site = (lines) => `:2000\n\nheader {\n${lines.map((line) => `\t${line}\n`).join("")}}\n`

test("the scenarios run under the headers of the live site, and the root Caddyfile sends the same", () => {
  const headers = readCaddyHeaders(live)

  assert.deepEqual(readCaddyHeaders(read("Caddyfile")), headers)
  assert.match(headers["Content-Security-Policy"], /script-src 'self';/u)
  assert.match(headers["Content-Security-Policy"], /connect-src 'self' https:;/u)
  assert.equal(headers["Cross-Origin-Opener-Policy"], "same-origin")
  assert.match(headers["Permissions-Policy"], /camera=\(\)/u)
})

test("only the Miniflux stand-in is let in, where any https address already is", () => {
  const policy = appSecurityHeaders(STAND_IN)["Content-Security-Policy"]
  const letIn = [...policy.matchAll(/([a-z-]+) [^;]*http:\/\/127\.0\.0\.1:8081/gu)].map(
    ([, directive]) => directive,
  )

  assert.deepEqual(letIn, ["img-src", "media-src", "connect-src"])
  assert.equal(
    policy.replaceAll(` ${STAND_IN}`, ""),
    readCaddyHeaders(live)["Content-Security-Policy"],
  )
})

test("a header block that cannot be read whole stops the run", () => {
  const policy = `Content-Security-Policy "default-src 'self'"`

  assert.throws(() => readCaddyHeaders(":2000\n"), /one site-wide header block/u)
  assert.throws(
    () => readCaddyHeaders(`${site([policy])}header X-Frame-Options DENY\n`),
    /one site-wide header block/u,
  )
  assert.throws(() => readCaddyHeaders(site(["X-Frame-Options DENY"])), /no Content-Security/u)
  assert.throws(() => readCaddyHeaders(site([policy, "-Server"])), /Unknown line/u)
  assert.throws(
    () => readCaddyHeaders(site([`Content-Security-Policy "connect-src {$CONNECT}"`])),
    /without a default value/u,
  )
})
