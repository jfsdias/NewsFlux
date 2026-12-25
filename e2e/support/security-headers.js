import { readFileSync } from "node:fs"

// The file the live reader is served with. The repository root Caddyfile sends the same headers
// (scripts/e2e-security-headers.test.js keeps the two equal).
const LIVE_CADDYFILE = new URL("../../ops/deploy/article-intel-pilot/Caddyfile", import.meta.url)

const PLACEHOLDER = /\{\$[A-Z_]+:([^{}]*)\}/gu

/**
 * The headers of the site-wide `header { ... }` block of a Caddyfile, with every `{$NAME:default}`
 * at its default. Anything the reading does not understand is an error: a policy that is dropped in
 * silence would make every scenario pass for nothing.
 */
export const readCaddyHeaders = (caddyfile) => {
  const block = /^header \{\n([\s\S]*?)^\}/mu.exec(caddyfile)?.[1]
  if (!block || caddyfile.match(/^header\b/gmu).length !== 1) {
    throw new Error("The Caddyfile must have one site-wide header block, and nothing beside it")
  }

  const headers = {}
  for (const line of block.split("\n").map((text) => text.trim())) {
    if (line === "" || line.startsWith("#")) {
      continue
    }
    const directive = /^([A-Za-z][A-Za-z-]*) (?:"([^"]*)"|([^\s"]+))$/u.exec(line)
    if (!directive) {
      throw new Error(`Unknown line in the header block of the Caddyfile: ${line}`)
    }
    const value = (directive[2] ?? directive[3]).replaceAll(PLACEHOLDER, "$1")
    if (value.includes("{")) {
      throw new Error(`Header without a default value in the Caddyfile: ${line}`)
    }
    headers[directive[1]] = value
  }

  if (!headers["Content-Security-Policy"]) {
    throw new Error("The Caddyfile sends no Content-Security-Policy")
  }
  return headers
}

/**
 * The live headers for the app under test. Its Miniflux is a stand-in that speaks plain HTTP, so
 * that one address is let in wherever the policy lets in any `https:` address, and nowhere else.
 */
export const appSecurityHeaders = (standInOrigin) => {
  const headers = readCaddyHeaders(readFileSync(LIVE_CADDYFILE, "utf8"))
  return {
    ...headers,
    "Content-Security-Policy": headers["Content-Security-Policy"].replaceAll(
      /(?<= )https:(?=[ ;]|$)/gu,
      `https: ${standInOrigin}`,
    ),
  }
}
