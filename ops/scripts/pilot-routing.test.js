import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"

const read = (file) => readFile(new URL(`../../${file}`, import.meta.url), "utf8")

test("pilot AI route requires the trusted TLS proxy and fails closed for other AI paths", async () => {
  const config = await read("ops/deploy/article-intel-pilot/Caddyfile")
  assert.match(config, /remote_ip \{\$NEWSFLUX_PILOT_TRUSTED_PROXY_IP\}/u)
  assert.match(config, /header X-Forwarded-Proto https/u)
  assert.match(config, /path \/api\/ai\/v1\/entries\/\*\/summary/u)
  assert.match(config, /reverse_proxy summary-api:8788/u)
  assert.match(config, /header_up X-Forwarded-Proto https/u)
  assert.match(config, /handle \/api\/ai\/\*\s*\{\s*respond 403/u)
})

test("image build retains default-off and explicitly exposes the pilot build flag", async () => {
  const dockerfile = await read("Dockerfile")
  assert.match(dockerfile, /ARG VITE_ARTICLE_INTELLIGENCE_ENABLED=0/u)
  assert.match(dockerfile, /VITE_ARTICLE_INTELLIGENCE_ENABLED=\$VITE_ARTICLE_INTELLIGENCE_ENABLED/u)
})

// The fail-closed default must be an EMPTY trusted_proxies list — "no trusted proxies at
// all" — never an address literal. A documentation/reserved range (e.g. RFC 5737 TEST-NET)
// is not proof of non-coincidence with a configured peer: a private network can assign it,
// and 192.0.0.0/24 is IETF Protocol Assignments with the routable PCP anycast 192.0.0.9/32
// (RFC 7723). Verified with the official Caddy 2.11.7 binary: an empty static list makes
// client_ip the socket peer for IPv4 and IPv6 regardless of claimed X-Forwarded-For.
const IPV4_LITERAL = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/u
const IPV6_LITERAL = /\b[0-9a-fA-F:]*:[0-9a-fA-F:]*:[0-9a-fA-F:]*\b/u

const caddyDefault = (config) => {
  const match = config.match(
    /trusted_proxies static \{\$NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES:([^}]*)\}/u,
  )
  assert.ok(match, "servers block must declare a static trusted_proxies with an inline default")
  return match[1]
}

const composeDefault = (compose) => {
  const match = compose.match(
    /NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES: \$\{NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES:-([^}]*)\}/u,
  )
  assert.ok(match, "compose must declare the same default")
  return match[1]
}

test("fail-closed trusted_proxies default is empty (no trusted proxies) in Caddyfile and compose", async () => {
  const config = await read("ops/deploy/article-intel-pilot/Caddyfile")
  const compose = await read("ops/deploy/article-intel-pilot/compose.yaml")
  for (const value of [caddyDefault(config), composeDefault(compose)]) {
    assert.equal(value, "", "default must be empty: no address is a provably non-coincident peer")
    assert.ok(!IPV4_LITERAL.test(value), `default ${value} contains an IPv4 literal`)
    assert.ok(!IPV6_LITERAL.test(value), `default ${value} contains an IPv6 literal`)
  }
  assert.equal(
    caddyDefault(config),
    composeDefault(compose),
    "Caddyfile and compose defaults must match",
  )
  assert.match(config, /trusted_proxies_strict/u)
})

test("sidecar routes replace X-Forwarded-For with the single Caddy-validated client IP", async () => {
  const config = await read("ops/deploy/article-intel-pilot/Caddyfile")
  const routes = config.match(/header_up X-Forwarded-For \{client_ip\}/gu) ?? []
  assert.equal(
    routes.length,
    11,
    "storyRank, storyProfiles, storyNearDup, storyAffinity, storySameStory, storyTriageReview, discoverHeadlines, readingSignals and the three web push routes (key, subscription, test) must each replace XFF",
  )
  assert.ok(
    !/header_up X-Forwarded-For \{.*append/iu.test(config),
    "XFF must be replaced, never appended",
  )
})
