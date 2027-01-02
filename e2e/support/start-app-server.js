import { createReadStream, existsSync, statSync } from "node:fs"
import { createServer, request as httpRequest } from "node:http"
import path from "node:path"
import process from "node:process"

// eslint-disable-next-line import/no-relative-parent-imports -- the E2E server must independently verify the exact shared build helper before serving.
import { writeServerProvenance } from "#scripts/e2e-provenance.js"

import keepConnections from "./keep-connections.js"
import { appSecurityHeaders } from "./security-headers.js"

/**
 * Serves the production build the way the live Caddyfile does: SPA fallback for navigation paths, a
 * real 404 for missing build assets, no CORS headers, and its security headers on every answer, so
 * a scenario fails when the policy would block something. `vite preview` is not used: it
 * answers with `Vary: Origin`, and with it the offline reload scenario (F13-1) failed because the
 * service worker's cached assets were not served. The repository Caddyfile sends no such header, so
 * the PWA scenarios would otherwise test the preview server instead of the application.
 */

const root = path.resolve(process.env.E2E_BUILD_DIR ?? "build")
const port = Number(process.env.E2E_APP_PORT ?? 4173)
const provenanceRequired = process.env.NEWSFLUX_E2E_PROVENANCE_REQUIRED === "1"

if (provenanceRequired) {
  try {
    writeServerProvenance({
      cwd: process.cwd(),
      buildDir: root,
      runId: process.env.E2E_RUN_ID,
      serverReceiptPath: process.env.E2E_SERVER_PROVENANCE_PATH,
      expected: {
        sourceSha: process.env.E2E_EXPECTED_BUILD_SOURCE_SHA,
        buildIntegrityDigest: process.env.E2E_EXPECTED_BUILD_INTEGRITY_DIGEST,
        buildFileCount: Number(process.env.E2E_EXPECTED_BUILD_FILE_COUNT),
      },
    })
  } catch {
    throw new Error("E2E provenance gate blocked app server")
  }
}

const MIME_TYPES = {
  ".css": "text/css",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
}

const provenanceHeaders = provenanceRequired
  ? {
      "X-NewsFlux-E2E-Run-ID": process.env.E2E_RUN_ID,
      "X-NewsFlux-E2E-Source-SHA": process.env.E2E_EXPECTED_BUILD_SOURCE_SHA,
      "X-NewsFlux-E2E-Build-Digest": process.env.E2E_EXPECTED_BUILD_INTEGRITY_DIGEST,
    }
  : {}

const apiPort = Number(process.env.E2E_API_PORT ?? 8081)
const siteHeaders = {
  ...appSecurityHeaders(`http://127.0.0.1:${apiPort}`),
  ...provenanceHeaders,
}

const resolveFile = (pathname) => {
  const candidate = path.join(root, decodeURIComponent(pathname))
  if (!candidate.startsWith(root)) {
    return null
  }
  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate
  }
  // Missing files with an extension are real misses (hashed build assets); other paths are routes.
  return path.extname(pathname) ? null : path.join(root, "index.html")
}

const DISCOVER_HEADLINES_PATH = "/api/discover/v1/headlines"
const STORY_RANK_PATH = "/api/story-candidates/v1/rank"
const STORY_PROFILES_PATH = "/api/story-candidates/v1/profiles"
const STORY_NEAR_DUP_PATH = "/api/story-candidates/v1/near-duplicates"
const STORY_SAME_STORY_PATH = "/api/story-candidates/v1/same-story"
const STORY_AFFINITY_PATH = "/api/story-candidates/v1/affinity"
const STORY_TRIAGE_REVIEW_PATH = "/api/story-candidates/v1/triage-review"

// The repository Caddyfile's Discover route: only GET of the exact headlines path with a Miniflux
// key reaches the sidecar (here the mock server's stand-in); anything else under /api/discover/ is
// refused.
const proxyDiscover = (request, response, pathname) => {
  if (
    pathname !== DISCOVER_HEADLINES_PATH ||
    request.method !== "GET" ||
    !request.headers["x-miniflux-api-key"]
  ) {
    response.writeHead(403, siteHeaders)
    response.end()
    return
  }
  const upstream = httpRequest(
    {
      host: "127.0.0.1",
      port: apiPort,
      path: request.url,
      method: "GET",
      headers: { "x-miniflux-api-key": request.headers["x-miniflux-api-key"] },
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, {
        "Content-Type": upstreamResponse.headers["content-type"] ?? "application/json",
        ...siteHeaders,
      })
      upstreamResponse.pipe(response)
    },
  )
  upstream.on("error", () => {
    response.writeHead(502, siteHeaders)
    response.end()
  })
  upstream.end()
}

// The repository Caddyfile's story-candidates routes: only POST of the rank, near-duplicates,
// affinity, same-story and triage-review paths and GET of the profiles path with a Miniflux key reach the
// sidecar (here the mock server's stand-in); anything else under the prefix is refused.
const proxyStoryCandidates = (request, response, pathname) => {
  const allowed =
    (pathname === STORY_RANK_PATH && request.method === "POST") ||
    (pathname === STORY_NEAR_DUP_PATH && request.method === "POST") ||
    (pathname === STORY_SAME_STORY_PATH && request.method === "POST") ||
    (pathname === STORY_AFFINITY_PATH && request.method === "POST") ||
    (pathname === STORY_TRIAGE_REVIEW_PATH && request.method === "POST") ||
    (pathname === STORY_PROFILES_PATH && request.method === "GET")
  if (!allowed || !request.headers["x-miniflux-api-key"]) {
    response.writeHead(403, siteHeaders)
    response.end()
    return
  }
  const upstream = httpRequest(
    {
      host: "127.0.0.1",
      port: apiPort,
      path: request.url,
      method: request.method,
      headers: {
        "x-miniflux-api-key": request.headers["x-miniflux-api-key"],
        "content-type": request.headers["content-type"] ?? "application/json",
        // Prominence's phase-2a near-duplicates calls are marked with this header (see
        // src/utils/prominence/server-pairs.js); its phase-2b affinity calls with this one (see
        // src/utils/prominence/server-affinity.js); Caddy's reverse_proxy forwards them, so the
        // stand-in must too for the mock to tell the callers apart.
        ...(request.headers["x-newsflux-prominence-pairs"]
          ? { "x-newsflux-prominence-pairs": request.headers["x-newsflux-prominence-pairs"] }
          : {}),
        ...(request.headers["x-newsflux-prominence-affinity"]
          ? { "x-newsflux-prominence-affinity": request.headers["x-newsflux-prominence-affinity"] }
          : {}),
      },
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, {
        "Content-Type": upstreamResponse.headers["content-type"] ?? "application/json",
        ...siteHeaders,
      })
      upstreamResponse.pipe(response)
    },
  )
  upstream.on("error", () => {
    response.writeHead(502, siteHeaders)
    response.end()
  })
  request.on("error", () => upstream.destroy()) // aborted client: drop the upstream call
  request.pipe(upstream)
}

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://app")
  if (pathname.startsWith("/api/discover/")) {
    proxyDiscover(request, response, pathname)
    return
  }
  if (pathname.startsWith("/api/story-candidates/")) {
    proxyStoryCandidates(request, response, pathname)
    return
  }
  const file = resolveFile(pathname)

  if (!file) {
    response.writeHead(404, siteHeaders)
    response.end()
    return
  }

  response.writeHead(200, {
    "Content-Type": MIME_TYPES[path.extname(file)] ?? "application/octet-stream",
    ...siteHeaders,
  })
  createReadStream(file).pipe(response)
})

keepConnections(server).listen(port, "127.0.0.1", () => {
  console.log(`Serving ${root} on http://127.0.0.1:${port}`)
})
