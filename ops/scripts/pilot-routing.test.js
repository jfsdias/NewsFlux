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

// RFC 5737 documentation ranges (TEST-NET-1/2/3) are the only acceptable "trust no one"
// defaults. 192.0.0.0/24 is IETF Protocol Assignments and 192.0.0.9/32 is the routable PCP
// anycast (RFC 7723): a real peer could hold it, so it must never be the fail-closed default.
const RFC5737 = [/^192\.0\.2\.\d{1,3}$/u, /^198\.51\.100\.\d{1,3}$/u, /^203\.0\.113\.\d{1,3}$/u]
const IETF_ASSIGNMENTS_192_0_0 = /^192\.0\.0\.\d{1,3}$/u

const caddyDefault = (config) => {
  const match = config.match(
    /trusted_proxies static \{\$NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES:([^}]+)\}/u,
  )
  assert.ok(match, "servers block must declare a static trusted_proxies default")
  return match[1]
}

const composeDefault = (compose) => {
  const match = compose.match(
    /NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES: \$\{NEWSFLUX_PILOT_CADDY_TRUSTED_PROXIES:-([^}]+)\}/u,
  )
  assert.ok(match, "compose must declare the same default")
  return match[1]
}

test("fail-closed trusted_proxies default is an unroutable RFC 5737 address in Caddyfile and compose", async () => {
  const config = await read("ops/deploy/article-intel-pilot/Caddyfile")
  const compose = await read("ops/deploy/article-intel-pilot/compose.yaml")
  for (const value of [caddyDefault(config), composeDefault(compose)]) {
    assert.ok(
      RFC5737.some((re) => re.test(value)),
      `default ${value} is not an RFC 5737 documentation address`,
    )
    assert.ok(!IETF_ASSIGNMENTS_192_0_0.test(value), `default ${value} is in routable 192.0.0.0/24`)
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
    3,
    "storyRank, discoverHeadlines and readingSignals routes must each replace XFF",
  )
  assert.ok(
    !/header_up X-Forwarded-For \{.*append/iu.test(config),
    "XFF must be replaced, never appended",
  )
})
