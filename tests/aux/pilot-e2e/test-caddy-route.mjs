/* global fetch, console */
/* eslint-disable unicorn/no-await-expression-member, unicorn/prevent-abbreviations -- Local-only test harness. */
import process from "node:process"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

const binary = process.env.PILOT_CADDY_BINARY
if (!binary) throw new Error("PILOT_CADDY_BINARY is required")
const dir = await mkdtemp(path.join(os.tmpdir(), "newsflux-caddy-test-"))
const upstream = http.createServer((request, res) => {
  res.writeHead(200, { "content-type": "application/json" })
  if (request.url.startsWith("/v1/headlines")) {
    res.end(JSON.stringify({ forwardedFor: request.headers["x-forwarded-for"] }))
    return
  }
  res.end(JSON.stringify({ path: request.url, protocol: request.headers["x-forwarded-proto"] }))
})
await new Promise((resolve) => upstream.listen(18_889, "127.0.0.1", resolve))
const base = (await readFile("ops/deploy/article-intel-pilot/Caddyfile", "utf8"))
  .replaceAll("summary-api:8788", "127.0.0.1:18889")
  .replaceAll("story-ranker:8787", "127.0.0.1:18889")
// The site address and the `servers :2000` global option both carry the port.
const configFor = (port) => base.replaceAll(":2000", `:${port}`)
await writeFile(path.join(dir, "Caddyfile.default"), configFor(18_890))
await writeFile(path.join(dir, "Caddyfile.empty"), configFor(18_892))
await writeFile(path.join(dir, "Caddyfile.trusted"), configFor(18_891))
await writeFile(path.join(dir, "Caddyfile.trusted-dual"), configFor(18_893))
const spawnCaddy = (configPath, extraEnv) =>
  spawn(binary, ["run", "--config", configPath, "--adapter", "caddyfile"], {
    env: {
      ...process.env,
      NEWSFLUX_PILOT_TRUSTED_PROXY_IP: "127.0.0.1",
      DISCOVER_UPSTREAM: "127.0.0.1:18889",
      ...extraEnv,
    },
    stdio: "ignore",
  })
// Default instance: NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES unset -> empty trusted list.
const proc = spawnCaddy(path.join(dir, "Caddyfile.default"), {})
// Compose parity: the variable is set but EMPTY -> still an empty trusted list.
const emptyProc = spawnCaddy(path.join(dir, "Caddyfile.empty"), {
  NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES: "",
})
// Opt-in: the TLS edge explicitly trusted for X-Forwarded-For (IPv4 only).
const trustedProc = spawnCaddy(path.join(dir, "Caddyfile.trusted"), {
  NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES: "127.0.0.1",
})
// Opt-in dual-stack: IPv4 + IPv6 edge trusted; the socket-peer matcher also allows ::1.
const dualProc = spawnCaddy(path.join(dir, "Caddyfile.trusted-dual"), {
  NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES: "127.0.0.1 ::1",
  NEWSFLUX_PILOT_TRUSTED_PROXY_IP: "127.0.0.1 ::1",
})
try {
  let ready = false
  for (let index = 0; index < 100 && !ready; index += 1) {
    try {
      await fetch("http://127.0.0.1:18890/api/ai/other")
      await fetch("http://127.0.0.1:18891/api/ai/other")
      await fetch("http://127.0.0.1:18892/api/ai/other")
      await fetch("http://127.0.0.1:18893/api/ai/other")
      ready = true
    } catch {
      await sleep(50)
    }
  }
  assert.ok(ready)
  const route = "http://127.0.0.1:18890/api/ai/v1/entries/501/summary"
  const untrustedResponse = await fetch("http://[::1]:18890/api/ai/v1/entries/501/summary", {
    method: "POST",
    headers: { "X-Forwarded-Proto": "https" },
  })
  assert.equal(untrustedResponse.status, 403)
  assert.equal((await fetch(route, { method: "POST" })).status, 403)
  const response = await fetch(route, { method: "POST", headers: { "X-Forwarded-Proto": "https" } })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    path: "/api/ai/v1/entries/501/summary",
    protocol: "https",
  })
  assert.equal(
    (
      await fetch("http://127.0.0.1:18890/api/ai/admin", {
        headers: { "X-Forwarded-Proto": "https" },
      })
    ).status,
    403,
  )
  const adminBase = "http://127.0.0.1:18890/api/ai/v1/admin/litellm"
  for (const [action, method] of [
    ["status", "GET"],
    ["models", "GET"],
    ["policy", "GET"],
    ["test-key", "POST"],
    ["save-key", "POST"],
    ["save-policy", "POST"],
    ["approve-model", "POST"],
    ["remove-model", "POST"],
  ]) {
    const allowed = await fetch(`${adminBase}/${action}`, {
      method,
      headers: { "X-Forwarded-Proto": "https" },
    })
    assert.equal(allowed.status, 200)
    assert.deepEqual(await allowed.json(), {
      path: `/api/ai/v1/admin/litellm/${action}`,
      protocol: "https",
    })
    const noProto = await fetch(`${adminBase}/${action}`, { method })
    assert.equal(noProto.status, 403)
    const noTrust = await fetch(`http://[::1]:18890/api/ai/v1/admin/litellm/${action}`, {
      method,
      headers: { "X-Forwarded-Proto": "https" },
    })
    assert.equal(noTrust.status, 403)
  }
  // Wrong method per action never reaches the Summary API.
  for (const [action, method] of [
    ["status", "POST"],
    ["policy", "DELETE"],
    ["save-key", "GET"],
    ["approve-model", "PUT"],
    ["remove-model", "DELETE"],
  ]) {
    const wrong = await fetch(`${adminBase}/${action}`, {
      method,
      headers: { "X-Forwarded-Proto": "https" },
    })
    assert.equal(wrong.status, 403, `${method} ${action}`)
  }
  for (const denied of [
    "/api/ai/v1/admin/litellm",
    "/api/ai/v1/admin/litellm/",
    "/api/ai/v1/admin/litellm/delete-key",
    "/api/ai/v1/admin/litellm/save-key/extra",
    "/api/ai/v1/admin/litellm/key",
    "/api/ai/v1/admin/other",
    "/api/ai/v1/keys",
  ]) {
    const response = await fetch("http://127.0.0.1:18890" + denied, {
      method: "POST",
      headers: { "X-Forwarded-Proto": "https" },
    })
    assert.equal(response.status, 403)
  }
  const adminPreflight = await fetch(`${adminBase}/save-key`, {
    method: "OPTIONS",
    headers: { "X-Forwarded-Proto": "https" },
  })
  assert.equal(adminPreflight.status, 200)
  const unknownPreflight = await fetch(`${adminBase}/delete-key`, {
    method: "OPTIONS",
    headers: { "X-Forwarded-Proto": "https" },
  })
  assert.equal(unknownPreflight.status, 403)
  // Security headers apply on every route, including proxied ones.
  const secured = await fetch(route, { method: "POST", headers: { "X-Forwarded-Proto": "https" } })
  const csp = secured.headers.get("content-security-policy") ?? ""
  for (const directive of [
    "default-src 'self'",
    "script-src 'self';",
    "connect-src 'self' https:;",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ]) {
    assert.ok(csp.includes(directive), `CSP is missing ${directive}: ${csp}`)
  }
  assert.equal(secured.headers.get("cross-origin-opener-policy"), "same-origin")
  assert.equal(secured.headers.get("x-content-type-options"), "nosniff")
  assert.equal(secured.headers.get("x-frame-options"), "DENY")
  assert.match(secured.headers.get("permissions-policy") ?? "", /camera=\(\)/)
  assert.equal(secured.headers.get("referrer-policy"), "strict-origin-when-cross-origin")
  // HSTS belongs to the TLS edge only; this plain-HTTP layer must not send a second copy.
  assert.equal(secured.headers.has("strict-transport-security"), false)
  // Story ranking: only POST /v1/rank with a Miniflux key from the trusted edge, prefix stripped, HTTPS asserted.
  const rank = "http://127.0.0.1:18890/api/story-candidates/v1/rank"
  const rankHeaders = { "X-Forwarded-Proto": "https", "X-Miniflux-API-Key": "synthetic-key" }
  const ranked = await fetch(rank, { method: "POST", headers: rankHeaders, body: "{}" })
  assert.equal(ranked.status, 200)
  assert.deepEqual(await ranked.json(), { path: "/v1/rank", protocol: "https" })
  assert.equal(ranked.headers.has("strict-transport-security"), false)
  // Feed triage near-duplicates: same block as /v1/rank, only the path differs.
  const nearDup = "http://127.0.0.1:18890/api/story-candidates/v1/near-duplicates"
  const nearDupped = await fetch(nearDup, { method: "POST", headers: rankHeaders, body: "{}" })
  assert.equal(nearDupped.status, 200)
  assert.deepEqual(await nearDupped.json(), { path: "/v1/near-duplicates", protocol: "https" })
  // Prominence affinity (phase 2b): same block as /v1/rank, only the path differs.
  const affinity = "http://127.0.0.1:18890/api/story-candidates/v1/affinity"
  const affinityAnswered = await fetch(affinity, {
    method: "POST",
    headers: rankHeaders,
    body: "{}",
  })
  assert.equal(affinityAnswered.status, 200)
  assert.deepEqual(await affinityAnswered.json(), { path: "/v1/affinity", protocol: "https" })
  const sameStory = "http://127.0.0.1:18890/api/story-candidates/v1/same-story"
  const sameStoryAnswered = await fetch(sameStory, {
    method: "POST",
    headers: rankHeaders,
    body: "{}",
  })
  assert.equal(sameStoryAnswered.status, 200)
  assert.deepEqual(await sameStoryAnswered.json(), { path: "/v1/same-story", protocol: "https" })
  // Feed triage LLM review: same block as /v1/rank, only the path differs.
  const triageReview = "http://127.0.0.1:18890/api/story-candidates/v1/triage-review"
  const reviewed = await fetch(triageReview, { method: "POST", headers: rankHeaders, body: "{}" })
  assert.equal(reviewed.status, 200)
  assert.deepEqual(await reviewed.json(), { path: "/v1/triage-review", protocol: "https" })
  // Default mode (empty trusted_proxies list): Caddy trusts no proxy at all, so it replaces
  // the incoming XFF with the socket peer and client-supplied values never pass through.
  // Two purported clients reach Discover as the same peer — fail-closed against spoofing,
  // at the cost of one shared rate-limit bucket. No reserved address is relied on: the
  // default is structurally "trust no one".
  for (const claimedClient of ["198.51.100.1", "198.51.100.2", "203.0.113.9, 198.51.100.7"]) {
    const discover = await fetch("http://127.0.0.1:18890/api/discover/v1/headlines", {
      headers: { ...rankHeaders, "X-Forwarded-For": claimedClient },
    })
    assert.equal(discover.status, 200)
    assert.deepEqual(await discover.json(), { forwardedFor: "127.0.0.1" })
  }
  // Compose parity: an explicitly EMPTY trusted-proxies variable behaves exactly like unset.
  const emptyDiscover = "http://127.0.0.1:18892/api/discover/v1/headlines"
  for (const claimedClient of ["198.51.100.1", "203.0.113.9, 198.51.100.7"]) {
    const discover = await fetch(emptyDiscover, {
      headers: { ...rankHeaders, "X-Forwarded-For": claimedClient },
    })
    assert.equal(discover.status, 200)
    assert.deepEqual(await discover.json(), { forwardedFor: "127.0.0.1" })
  }
  // In default mode an IPv6 peer that is not the configured proxy IP is refused outright.
  const emptyV6 = await fetch("http://[::1]:18892/api/discover/v1/headlines", {
    headers: { ...rankHeaders, "X-Forwarded-For": "198.51.100.7" },
  })
  assert.equal(emptyV6.status, 403)
  // Trusted mode: with the edge in trusted_proxies, Caddy validates the chain itself and
  // forwards exactly the rightmost untrusted hop — never the client-supplied list. The route
  // still matches on the socket peer (remote_ip), so this 200 also pins that semantics.
  const trustedDiscover = "http://127.0.0.1:18891/api/discover/v1/headlines"
  const edgeChain = await fetch(trustedDiscover, {
    headers: { ...rankHeaders, "X-Forwarded-For": "203.0.113.9, 198.51.100.7" },
  })
  assert.equal(edgeChain.status, 200)
  assert.deepEqual(await edgeChain.json(), { forwardedFor: "198.51.100.7" })
  const singleHop = await fetch(trustedDiscover, {
    headers: { ...rankHeaders, "X-Forwarded-For": "198.51.100.8" },
  })
  assert.equal(singleHop.status, 200)
  assert.deepEqual(await singleHop.json(), { forwardedFor: "198.51.100.8" })
  // An untrusted peer cannot impersonate the edge even by claiming its address in XFF.
  const spoofedEdge = await fetch("http://[::1]:18891/api/discover/v1/headlines", {
    headers: { ...rankHeaders, "X-Forwarded-For": "127.0.0.1" },
  })
  assert.equal(spoofedEdge.status, 403)
  // Dual-stack opt-in (IPv4 + IPv6 edge trusted): strict parsing still forwards the rightmost
  // untrusted hop for both peer families, and an all-trusted chain fails closed to the peer.
  const dualV4 = "http://127.0.0.1:18893/api/discover/v1/headlines"
  const dualV6 = "http://[::1]:18893/api/discover/v1/headlines"
  for (const url of [dualV4, dualV6]) {
    const chain = await fetch(url, {
      headers: { ...rankHeaders, "X-Forwarded-For": "203.0.113.9, 198.51.100.7" },
    })
    assert.equal(chain.status, 200)
    assert.deepEqual(await chain.json(), { forwardedFor: "198.51.100.7" })
  }
  const allTrusted = await fetch(dualV6, {
    headers: { ...rankHeaders, "X-Forwarded-For": "127.0.0.1, ::1" },
  })
  assert.equal(allTrusted.status, 200)
  assert.deepEqual(await allTrusted.json(), { forwardedFor: "::1" })
  for (const [url, init] of [
    [rank, { method: "POST", headers: { "X-Forwarded-Proto": "https" } }],
    [rank, { method: "POST", headers: { "X-Miniflux-API-Key": "synthetic-key" } }],
    [rank, { method: "GET", headers: rankHeaders }],
    ["http://[::1]:18890/api/story-candidates/v1/rank", { method: "POST", headers: rankHeaders }],
    [nearDup, { method: "POST", headers: { "X-Forwarded-Proto": "https" } }],
    [nearDup, { method: "POST", headers: { "X-Miniflux-API-Key": "synthetic-key" } }],
    [nearDup, { method: "GET", headers: rankHeaders }],
    [
      "http://[::1]:18890/api/story-candidates/v1/near-duplicates",
      { method: "POST", headers: rankHeaders },
    ],
    [affinity, { method: "POST", headers: { "X-Forwarded-Proto": "https" } }],
    [affinity, { method: "POST", headers: { "X-Miniflux-API-Key": "synthetic-key" } }],
    [affinity, { method: "GET", headers: rankHeaders }],
    [
      "http://[::1]:18890/api/story-candidates/v1/affinity",
      { method: "POST", headers: rankHeaders },
    ],
    [sameStory, { method: "POST", headers: { "X-Forwarded-Proto": "https" } }],
    [sameStory, { method: "POST", headers: { "X-Miniflux-API-Key": "synthetic-key" } }],
    [sameStory, { method: "GET", headers: rankHeaders }],
    [
      "http://[::1]:18890/api/story-candidates/v1/same-story",
      { method: "POST", headers: rankHeaders },
    ],
    [triageReview, { method: "POST", headers: { "X-Forwarded-Proto": "https" } }],
    [triageReview, { method: "POST", headers: { "X-Miniflux-API-Key": "synthetic-key" } }],
    [triageReview, { method: "GET", headers: rankHeaders }],
    [
      "http://[::1]:18890/api/story-candidates/v1/triage-review",
      { method: "POST", headers: rankHeaders },
    ],
    ["http://127.0.0.1:18890/api/story-candidates/healthz", { headers: rankHeaders }],
  ]) {
    assert.equal((await fetch(url, init)).status, 403, `${init.method ?? "GET"} ${url}`)
  }
  // Existing catchall preserved: non-API static paths are still served by the SPA handlers.
  assert.notEqual((await fetch("http://127.0.0.1:18890/")).status, 403)
  console.log("CADDY_ROUTE=PASS")
} finally {
  proc.kill("SIGTERM")
  emptyProc.kill("SIGTERM")
  trustedProc.kill("SIGTERM")
  dualProc.kill("SIGTERM")
  upstream.close()
  await rm(dir, { recursive: true, force: true })
}
