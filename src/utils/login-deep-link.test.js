/* eslint-disable unicorn/prefer-https -- Plain-HTTP servers are the inputs under test. */
import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Native node:test requires the module extension.
import { getLoginServerTarget, readLoginDeepLink } from "./login-deep-link.js"

const APP = "https://reader.example.com"

test("returns null when the login URL carries no credentials", () => {
  assert.equal(readLoginDeepLink(`${APP}/login`), null)
  assert.equal(readLoginDeepLink(`${APP}/login?from=feed`), null)
})

test("prefills an HTTPS server and token and strips every credential from the URL", () => {
  const link = readLoginDeepLink(
    `${APP}/login?server=https://miniflux.example.com&token=secret-token&password=hunter2&from=x#top`,
  )

  assert.deepEqual(link, {
    cleanUrl: "/login?from=x#top",
    fields: { server: "https://miniflux.example.com", token: "secret-token", username: "" },
    target: { status: "ok", host: "miniflux.example.com" },
  })
  assert.doesNotMatch(link.cleanUrl, /secret-token|hunter2|server=/)
})

test("never takes a password from the URL", () => {
  const link = readLoginDeepLink(
    `${APP}/login?server=https://miniflux.example.com&username=alex&password=hunter2`,
  )

  assert.equal(link.cleanUrl, "/login")
  assert.equal("password" in link.fields, false)
  assert.equal(link.fields.username, "alex")
})

test("refuses plain HTTP except on this device", () => {
  const remote = readLoginDeepLink(`${APP}/login?server=http://miniflux.example.com&token=t`)
  assert.deepEqual(remote.target, { status: "insecure", host: "miniflux.example.com" })
  assert.deepEqual(remote.fields, { username: "" })
  assert.equal(remote.cleanUrl, "/login")

  for (const server of ["http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080"]) {
    assert.equal(getLoginServerTarget(server).status, "ok", server)
  }
  assert.equal(getLoginServerTarget("http://192.168.1.10").status, "insecure")
  assert.equal(getLoginServerTarget("http://localhost.attacker.example").status, "insecure")
})

test("rejects non-web schemes, malformed servers and embedded credentials", () => {
  for (const server of [
    "javascript:alert(1)",
    "ftp://miniflux.example.com",
    "not a url",
    "https://trusted.example.com@attacker.example",
  ]) {
    assert.equal(getLoginServerTarget(server).status, "invalid", server)
  }

  const link = readLoginDeepLink(`${APP}/login?server=javascript:alert(1)&token=t`)
  assert.equal(link.target.status, "invalid")
  assert.equal("token" in link.fields, false)
})

test("reports the host with its port for confirmation", () => {
  assert.equal(
    getLoginServerTarget("https://miniflux.example.com:8443/path").host,
    "miniflux.example.com:8443",
  )
})
